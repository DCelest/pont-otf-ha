// Les réglages faits dans Home Assistant (docs/PROPOSITION-8.md § 4) : gardés dans donnees/reglages-<env>.json, posés
// par-dessus les fichiers de config, puis contrôlés comme eux. Le plan ne fait que lire ; seule la boucle écrit (gestion.ts).
// Fichier abîmé : jamais « aucun réglage », car une interdiction d'arroser était peut-être dedans.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Zones } from '../kc/calcul.ts';
import { trierJours } from '../plan/frequence.ts';
import { plageActive, plageLisible } from '../plan/plage.ts';
import { validerSolem, type Solem } from '../plan/solem.ts';
import type { NomEnv } from '../publication/sujets.ts';
import { estObjet } from '../zones/commun.ts';
import { repereVannes } from '../zones/destination.ts';
import { definitions, lireValeur, nonMontres, lisible, type Cible, type Definition, type Groupe, type Valeur } from './definitions.ts';

export type Entree = {
  valeur: Valeur;
  /** Quand (ISO). */
  le: string;
  /** Ce que disait le fichier ce jour-là : s'il change ensuite, c'est dit. */
  fichier: Valeur | null;
};
export type Memoire = {
  version: 1;
  /** Ce que HA montre. */
  valeurs: Record<string, Entree>;
  /** Présent : les valeurs de ce groupe ne vont pas ensemble ; ce dernier ensemble complet sert à leur place. */
  complets: Partial<Record<Groupe, Record<string, Valeur>>>;
};
export const memoireVide = (): Memoire => ({ version: 1, valeurs: {}, complets: {} });

export class ReglagesAbimes extends Error {}

export const fichierReglages = (racine: string, env: NomEnv) => path.join(racine, 'donnees', `reglages-${env}.json`);

const estValeur = (v: unknown): v is Valeur => typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v));

export const estMemoire = (m: unknown): m is Memoire => estObjet(m) && m.version === 1 && estObjet(m.valeurs) && estObjet(m.complets)
  && Object.values(m.valeurs).every((e) => estObjet(e) && estValeur(e.valeur) && typeof e.le === 'string' && (e.fichier === null || estValeur(e.fichier)))
  && Object.values(m.complets).every((g) => estObjet(g) && Object.values(g).every(estValeur));

/** Le bouton de HA qui efface les réglages (fichiers) ou annule le dernier (donnees/config/). */
export const nomRevenir = (depot: boolean) => (depot ? 'Annuler le dernier changement' : 'Revenir au fichier');

/** Absent : aucun réglage. Illisible ou de forme inconnue : `ReglagesAbimes`. */
export function lireMemoire(racine: string, env: NomEnv, depot = false): Memoire {
  const fichier = fichierReglages(racine, env);
  if (!existsSync(fichier)) return memoireVide();
  try {
    const m = JSON.parse(readFileSync(fichier, 'utf8')) as unknown;
    if (estMemoire(m)) return m;
  } catch {
    // dit plus bas
  }
  throw new ReglagesAbimes(`donnees/${path.basename(fichier)} est abîmé : une interdiction d'arroser était peut-être dedans, donc pas de plan. Toucher « ${nomRevenir(depot)} » dans Home Assistant, puis refaire les réglages.`);
}

/** Écriture atomique. Lève une erreur si donnees/ refuse : l'appelant doit alors refuser le réglage. */
export function ecrireMemoire(racine: string, env: NomEnv, m: Memoire): void {
  const fichier = fichierReglages(racine, env);
  mkdirSync(path.dirname(fichier), { recursive: true });
  writeFileSync(`${fichier}.tmp`, `${JSON.stringify(m, null, 2)}\n`, 'utf8');
  renameSync(`${fichier}.tmp`, fichier);
}

/** Où `mettreDeCote` les range. */
export const fichierDeCote = (racine: string, env: NomEnv, maintenant: Date) => fichierReglages(racine, env).replace(/\.json$/, `.avant-${maintenant.toISOString().replace(/[:.]/g, '-')}.json`);
/** « Revenir au fichier » : les réglages (même abîmés) sont mis de côté, pas effacés. */
export function mettreDeCote(racine: string, env: NomEnv, maintenant: Date): void {
  const fichier = fichierReglages(racine, env);
  if (existsSync(fichier)) renameSync(fichier, fichierDeCote(racine, env, maintenant));
}

const deGroupe = (defs: Definition[], g: Groupe) => defs.filter((d) => d.groupe === g);
const NOMS_GROUPES: Record<Groupe, string> = { heures: 'heures', ordre_jour: 'ordre du jour', ordre_nuit: 'ordre de la nuit' };

/** Un ordre réglé dans HA ne colle plus à la chaîne du fichier (programme ajouté, retiré ou renommé) : mis de côté. */
function ordreDepasse(m: Memoire, defs: Definition[], g: Groupe): boolean {
  if (g === 'heures') return false;
  const ids = Object.keys(m.valeurs).filter((id) => id.startsWith(`${g}_`));
  if (!ids.length) return false;
  const rangs = deGroupe(defs, g);
  return ids.length !== rangs.length || rangs.some((d) => !d.options!.some((o) => o.valeur === m.valeurs[d.id]?.valeur));
}

/** Un choix de HA qui n'existe plus dans les fichiers (système retiré) : ignoré et dit, jamais posé. */
const choixDisparu = (d: Definition, v: Valeur | undefined) => d.genre === 'select' && !d.groupe && v !== undefined && !d.options!.some((o) => o.valeur === v);

/** Ce que HA montre pour ce réglage : la valeur réglée, même incomplète, sinon celle du fichier. */
export function valeurMontree(m: Memoire, defs: Definition[], d: Definition): Valeur | null {
  if ((d.groupe && ordreDepasse(m, defs, d.groupe)) || choixDisparu(d, m.valeurs[d.id]?.valeur)) return d.fichier;
  return m.valeurs[d.id]?.valeur ?? d.fichier;
}

/** Les réglages qui comptent vraiment (identifiant → valeur). */
function retenus(m: Memoire, defs: Definition[]): Map<string, Valeur> {
  const sortie = new Map<string, Valeur>();
  for (const d of defs) {
    if (d.groupe && ordreDepasse(m, defs, d.groupe)) continue;
    const complet = d.groupe ? m.complets[d.groupe] : undefined;
    const v = complet ? complet[d.id] : m.valeurs[d.id]?.valeur;
    if (v !== undefined && !choixDisparu(d, v)) sortie.set(d.id, v);
  }
  return sortie;
}

function poser(base: Cible, defs: Definition[], valeurs: Map<string, Valeur>): Cible {
  const c = structuredClone(base);
  for (const d of defs) if (valeurs.has(d.id)) d.poser(c, valeurs.get(d.id)!);
  return c;
}
/**
 * Le contrôle du fichier. En jours déclarés, un enchaînement mal réglé n'y est qu'un avertissement (il est coupé) : ici
 * c'est une erreur, un réglage ne doit pas couper en silence une chaîne qui marchait (`chaine`).
 */
function controler(c: Cible, chaine: boolean): ReturnType<typeof validerSolem> {
  const v = validerSolem(c.solem, c.zones.vannes.map((x) => x.entite));
  return v.solem && chaine && !v.solem.enchainement ? { ...v, solem: null, erreurs: v.avertissements.filter((a) => a.startsWith('Enchaînement')) } : v;
}
const aUneChaine = (c: Cible) => validerSolem(c.solem, c.zones.vannes.map((x) => x.entite)).solem?.enchainement != null;

/**
 * Session 9a, une seule valeur par réglage : ce qui compte est posé dans la config elle-même (`cible`), et la mémoire ne garde
 * (`reste`) que les groupes en cours de changement, qui ne vont pas encore ensemble.
 */
export function verser(m: Memoire, defs: Definition[], base: Cible): { cible: Cible; reste: Memoire; changes: Array<{ id: string; texte: string }> } {
  const valeurs = retenus(m, defs);
  const changes = defs.flatMap((d) => (valeurs.has(d.id) && valeurs.get(d.id) !== d.fichier ? [{ id: d.id, texte: `${d.nom} : ${lisible(d, d.fichier)} → ${lisible(d, valeurs.get(d.id)!)}` }] : []));
  const reste = memoireVide();
  for (const g of Object.keys(m.complets) as Groupe[]) {
    if (ordreDepasse(m, defs, g)) continue;
    reste.complets[g] = {};
    for (const d of deGroupe(defs, g)) if (m.valeurs[d.id]) reste.valeurs[d.id] = { ...m.valeurs[d.id]!, fichier: valeurs.get(d.id) ?? d.fichier };
  }
  return { cible: poser(base, defs, valeurs), reste, changes };
}

export type Reception = { memoire: Memoire; /** Pourquoi c'est refusé ; `null` : accepté. */ refus: string | null; incomplet: boolean };

/** Un réglage reçu de HA : contrôlé seul, puis avec les autres (mêmes contrôles que le fichier). */
export function recevoir(m: Memoire, defs: Definition[], base: Cible, d: Definition, charge: string, maintenant: Date): Reception {
  const refuser = (refus: string): Reception => ({ memoire: m, refus, incomplet: false });
  const lu = lireValeur(d, charge);
  if ('raison' in lu) return refuser(lu.raison);
  const n = structuredClone(m);
  const g = d.groupe;
  // Un ordre se garde entier : un changement du fichier ne se mélange pas avec lui.
  if (g && g !== 'heures') {
    const depasse = ordreDepasse(m, defs, g);
    if (depasse) {
      delete n.complets[g];
      for (const id of Object.keys(n.valeurs)) if (id.startsWith(`${g}_`)) delete n.valeurs[id];
    }
    for (const x of deGroupe(defs, g)) n.valeurs[x.id] ??= { valeur: x.fichier!, le: maintenant.toISOString(), fichier: x.fichier };
  }
  n.valeurs[d.id] = { valeur: lu.valeur, le: maintenant.toISOString(), fichier: d.fichier };
  if (g) delete n.complets[g];
  const chaine = aUneChaine(base);
  const v = controler(poser(base, defs, retenus(n, defs)), chaine);
  if (v.solem) return { memoire: n, refus: null, incomplet: false };
  if (!g) return refuser(v.erreurs.join(' ; '));
  // Le groupe ne va pas (encore) ensemble : gardé comme brouillon, l'ancien ensemble sert.
  const avant = retenus(m, defs);
  n.complets[g] = Object.fromEntries(deGroupe(defs, g).flatMap((x) => (avant.has(x.id) ? [[x.id, avant.get(x.id)!]] : [])));
  const encore = controler(poser(base, defs, retenus(n, defs)), chaine);
  return encore.solem ? { memoire: n, refus: null, incomplet: true } : refuser(encore.erreurs.join(' ; '));
}

export type Application = {
  /** `null` : pas de plan (les erreurs disent pourquoi). */
  solem: Solem | null;
  zones: Zones;
  erreurs: string[];
  avertissements: string[];
  /** À dire dans les alertes du plan et du capteur « Réglages ». */
  alertes: string[];
  definitions: Definition[];
  /** Ce que le pont interdit, en clair (`texteInterdictions`) ; `null` : pas connu (config en erreur). */
  interdictions: string | null;
  /** Session 9d : empreinte de « quelle station arrose quels jardins » (zones/destination.ts) ; `null` : pas connue. */
  repere: string | null;
  /** Chaque réglage tel qu'il compte vraiment (HA ou fichier) : comparé d'un plan au suivant. */
  effectifs: ReglageEffectif[];
};

export type ReglageEffectif = { id: string; nom: string; valeur: string };

/** « Heure limite du jour : 20:00 → 19:00 ». Sans plan d'avant, ou réglage apparu depuis : rien. */
export function reglagesChanges(avant: ReglageEffectif[] | undefined, maintenant: ReglageEffectif[], definitions: Definition[] = []): string[] {
  return maintenant.flatMap((r) => {
    const a = avant?.find((x) => x.id === r.id);
    const note = definitions.find((d) => d.id === r.id)?.note;
    return a && a.valeur !== r.valeur ? [`${r.nom} : ${a.valeur} → ${r.valeur}${note ? ` (${note})` : ''}`] : [];
  });
}

/**
 * Ce que le pont interdit maintenant : heure limite, nuit, jours, plage, et les heures en attente (brouillon). Le plan porte le
 * texte du moment de son calcul ; Home Assistant n'envoie que si le capteur « Réglages » dit encore exactement le même.
 */
function texteInterdictions(solem: Solem, attente: string[]): string {
  const e = solem.enchainement;
  const plage = plageActive(solem);
  const jours = trierJours(solem.frequence?.jours_interdits ?? []);
  const morceaux = [
    ...(e ? [`heure limite ${e.heure_limite ?? 'aucune'}`] : []),
    ...(e?.nuit ? [`nuit ${e.nuit.debut} → ${e.nuit.fin}`] : []),
    ...(solem.choix_jours === 'pont' ? [`jours interdits : ${jours.join(', ') || 'aucun'}`, `plage interdite : ${plage ? plageLisible(plage) : 'aucune'}`] : []),
    ...(attente.length ? [`en attente : ${attente.join(', ')}`] : []),
  ];
  return morceaux.join(' ; ') || 'aucune';
}

/** Fichier, puis réglages de HA par-dessus, puis contrôle complet. Une erreur : pas de plan, jamais une valeur devinée. */
export function appliquerReglages(m: Memoire, solemBrut: unknown, zones: Zones, depot = false): Application {
  const seul = validerSolem(solemBrut, zones.vannes.map((v) => v.entite));
  if (!seul.solem) return { ...seul, zones, alertes: [], definitions: [], interdictions: null, repere: null, effectifs: [] };
  const defs = definitions(seul.solem, zones, depot);
  const enVigueur = retenus(m, defs);
  const cible = poser({ solem: solemBrut as Record<string, unknown>, zones }, defs, enVigueur);
  const v = controler(cible, seul.solem.enchainement !== null);
  const alertes: string[] = [];
  const caches = nonMontres(seul.solem, zones);
  if (caches.length) alertes.push(`Réglages pas montrés dans Home Assistant (deux noms trop proches) : ${caches.join(', ')}. Les régler dans le fichier.`);
  for (const g of ['heures', 'ordre_jour', 'ordre_nuit'] as const) {
    if (ordreDepasse(m, defs, g)) alertes.push(`Réglage de Home Assistant mis de côté (${NOMS_GROUPES[g]}) : les programmes de config/solem.yaml ont changé, l'ordre du fichier sert.`);
    else if (m.complets[g]) alertes.push(`Réglages de Home Assistant incomplets (${NOMS_GROUPES[g]}) : ils ne vont pas ensemble, les derniers réglages complets servent. Finir le changement.`);
  }
  for (const d of defs) {
    const e = m.valeurs[d.id];
    if (e && choixDisparu(d, e.valeur)) {
      alertes.push(`${d.nom} : « ${String(e.valeur)} », choisi dans Home Assistant, n'est plus possible dans la config ; le fichier sert.`);
      continue;
    }
    if (!e || d.fichier === null || (d.groupe && ordreDepasse(m, defs, d.groupe))) continue;
    if (e.fichier !== d.fichier && e.valeur !== d.fichier) alertes.push(`${d.nom} : le fichier dit ${lisible(d, d.fichier)}, Home Assistant dit ${lisible(d, e.valeur)} (Home Assistant passe devant).`);
  }
  const orphelins = Object.keys(m.valeurs).filter((id) => !defs.some((d) => d.id === id) && !/^ordre_(jour|nuit)_/.test(id));
  if (orphelins.length) alertes.push(`Réglages de Home Assistant sans objet dans la config, ignorés : ${orphelins.join(', ')}.`);
  const erreurs = v.erreurs.map((x) => `avec les réglages de Home Assistant (« ${nomRevenir(depot)} » les efface), ${x}`);
  const effectifs = defs.filter((d) => !d.sans_effet).map((d) => ({ id: d.id, nom: d.nom, valeur: lisible(d, enVigueur.get(d.id) ?? d.fichier) }));
  const attente = m.complets.heures ? deGroupe(defs, 'heures').filter((d) => valeurMontree(m, defs, d) !== (enVigueur.get(d.id) ?? d.fichier)).map((d) => `${d.nom} ${lisible(d, valeurMontree(m, defs, d))}`) : [];
  return { solem: v.solem, zones: cible.zones, erreurs, avertissements: v.avertissements, alertes, definitions: defs, interdictions: v.solem ? texteInterdictions(v.solem, attente) : null, repere: v.solem ? repereVannes(v.solem, cible.zones) : null, effectifs };
}
