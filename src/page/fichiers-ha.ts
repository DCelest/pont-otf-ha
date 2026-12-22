// Les deux fichiers à poser dans Home Assistant, préparés par la page (session 9h) : le package avec le bon téléphone, le tableau
// de bord avec les programmes, types et vergers de la ferme. Partent des modèles de docs/ha/, la même version que le pont. Fonctions
// pures, sauf la lecture des modèles : rien n'est écrit, rien n'est envoyé ; la personne télécharge et dépose.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { isMap, isSeq, parseDocument, type YAMLMap } from 'yaml';
import { estTelephone } from '../plan/heures-plan.ts';
import type { Definition } from '../reglages/definitions.ts';
import { nomRevenir } from '../reglages/memoire.ts';

export const FICHIERS_HA = { package: 'ferme_plan_semaine.yaml', tableau: 'ferme_irrigation.yaml' } as const;
export type FichierHa = keyof typeof FICHIERS_HA;
export const estFichierHa = (v: string | null): v is FichierHa => v !== null && Object.hasOwn(FICHIERS_HA, v);

const RACINE = path.join(import.meta.dirname, '..', '..');
export const lireModele = (f: FichierHa) => readFileSync(path.join(RACINE, 'docs', 'ha', f === 'package' ? 'plan_semaine.exemple.yaml' : 'carte_irrigation.exemple.yaml'), 'utf8').replaceAll('\r\n', '\n');

/** Un seul endroit, exactement : sinon le modèle a changé, et rien n'est donné plutôt qu'un fichier faux. */
function remplacer(texte: string, avant: string | RegExp, apres: string): string {
  const n = typeof avant === 'string' ? texte.split(avant).length - 1 : [...texte.matchAll(new RegExp(avant, 'g'))].length;
  if (n !== 1) throw new Error('modèle de fichier Home Assistant inattendu');
  return texte.replace(avant, () => apres);
}

/** Le package : le modèle, au nom du téléphone près. */
export function packageHa(modele: string, telephone: string, version: string): string {
  if (!estTelephone(telephone)) throw new Error('téléphone inconnu');
  const t = remplacer(modele, /notify\.mobile_app_exemple # À ADAPTER[^\n]*/, telephone);
  return remplacer(t, /# MODÈLE GÉNÉRIQUE[^\n]*\n/, `# Préparé par la page « Réglages » du pont ${version} : rien à adapter. Pose et essai : PLAN-SEMAINE.md.\n`);
}

const apresDeuxPoints = (nom: string) => nom.slice(nom.indexOf(' : ') + 3);
/** Les listes qui changent d'une ferme à l'autre : dans quelle carte, après quel titre, et comment dire chaque ligne. */
const FAMILLES: Array<{ carte: string; titre: string | null; ids: RegExp; nom: (d: Definition) => string }> = [
  { carte: 'Écarts et durées max', titre: 'Écart max entre deux arrosages', ids: /^ecart_max_/, nom: (d) => { const n = apresDeuxPoints(d.nom).replaceAll('_', ' '); return n.charAt(0).toUpperCase() + n.slice(1); } },
  { carte: 'Écarts et durées max', titre: "Durée max d'un arrosage", ids: /^duree_max_/, nom: (d) => apresDeuxPoints(d.nom) },
  { carte: "Cultures et types d'arrosage", titre: "Type d'arrosage", ids: /^type_arrosage_/, nom: (d) => apresDeuxPoints(d.nom) },
  { carte: 'Ordre et vergers', titre: null, ids: /^ordre_(jour|nuit)_\d+$/, nom: (d) => `${d.id.startsWith('ordre_jour') ? 'Jour' : 'Nuit'}, ${apresDeuxPoints(d.nom)}` },
  { carte: 'Ordre et vergers', titre: "Surface des lignes d'arbres", ids: /^surface_lignes_/, nom: (d) => apresDeuxPoints(d.nom).replaceAll('_', ' ') },
];
const entite = (d: Definition) => `${d.genre}.pont_otf_reglage_${d.id}`;

/**
 * Le tableau de bord : le modèle, avec dans l'onglet « Réglages » exactement les réglages que le pont publie (`defs`).
 * `depot` : réglages rangés dans donnees/config/ (9a) ; le bouton annule alors le dernier changement, au lieu de tout effacer.
 */
export function tableauHa(modele: string, defs: Definition[], depot: boolean, version: string): string {
  const doc = parseDocument(modele.replace(/^(#[^\n]*\n)+/, ''));
  const publiees = new Set(defs.map(entite));
  const ecrites = new Set<string>();
  const vues = doc.get('views');
  const vue = isSeq(vues) ? vues.items.find((v) => isMap(v) && v.get('path') === 'reglages') : undefined;
  const sections = isMap(vue) ? vue.get('sections') : undefined;
  if (!isSeq(sections)) throw new Error('modèle de fichier Home Assistant inattendu');
  for (const s of sections.items as YAMLMap[]) {
    const cartes = s.get('cards');
    if (!isSeq(cartes)) continue;
    cartes.items = cartes.items.filter((x) => {
      const c = x as YAMLMap;
      if (c.get('type') !== 'entities') return true;
      const lignes = (c.toJSON() as { entities: Array<{ entity?: string; type?: string; name?: string }> }).entities;
      const familles = FAMILLES.filter((f) => f.carte === c.get('title'));
      // Les lignes fixes du modèle que cette ferme a ; les titres de « Interdictions » restent s'il y a quelque chose dessous.
      const fixes = lignes.filter((l) => (l.entity ? publiees.has(l.entity) && !familles.some((f) => f.ids.test(l.entity!.replace(/^\w+\.pont_otf_reglage_/, ''))) : !familles.some((f) => f.titre === (l as { label?: string }).label)));
      const nouvelles = familles.flatMap((f) => {
        const siennes = defs.filter((d) => f.ids.test(d.id)).map((d) => ({ entity: entite(d), name: f.nom(d) }));
        return siennes.length ? [...(f.titre ? [{ type: 'section', label: f.titre }] : []), ...siennes] : [];
      });
      const toutes = [...fixes, ...nouvelles];
      const ici = toutes.flatMap((l) => ('entity' in l && l.entity ? [l.entity] : []));
      for (const n of ici) ecrites.add(n);
      if (!ici.length) return false;
      c.set('entities', doc.createNode(toutes));
      return true;
    });
  }
  sections.items = (sections.items as YAMLMap[]).filter((s) => { const c = s.get('cards'); return !isSeq(c) || c.items.length > 0; });
  // Un réglage que le modèle ne connaît pas encore : mieux vaut le dire que donner un tableau incomplet.
  const oubliees = [...publiees].filter((n) => !ecrites.has(n));
  if (oubliees.length) throw new Error(`réglages sans place dans le tableau : ${oubliees.join(', ')}`);
  const tete = `# Tableau de bord « Irrigation », préparé par la page « Réglages » du pont ${version}. Pose : CARTE-IRRIGATION.md.\n# AFFICHAGE : aucune vanne, aucun programme Solem, aucun envoi.\n`;
  let t = tete + doc.toString({ lineWidth: 0 });
  if (depot) {
    t = remplacer(t, 'name: Revenir au fichier', `name: ${nomRevenir(true)}`);
    t = remplacer(t, 'Effacer TOUS les réglages faits dans Home Assistant, plage interdite et jours interdits compris ?', 'Annuler le dernier changement des réglages ?');
    t = remplacer(t, '(fichier : {{ r.fichier }})', '(au départ : {{ r.fichier }})');
  }
  return t;
}
