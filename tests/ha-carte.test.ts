// Étape 5b : le tableau de bord HA. Lecture du YAML seulement : aucun appel à Home Assistant.
// La version privée de la ferme, si elle est là, est contrôlée de la même façon ; rien d'elle n'est affiché.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import type { Zones } from '../src/kc/calcul.ts';
import { appliquerReglages, memoireVide } from '../src/reglages/memoire.ts';

const RACINE = path.join(import.meta.dirname, '..');
type Objet = Record<string, any>;
const texte = (...f: string[]) => readFileSync(path.join(RACINE, ...f), 'utf8');
const lire = (...f: string[]) => parse(texte(...f)) as Objet;
const MODELE = ['docs', 'ha', 'carte_irrigation.exemple.yaml'];
const PRIVE = ['prive', 'ha', 'ferme_irrigation.yaml'];

function objets(v: unknown): Objet[] {
  if (Array.isArray(v)) return v.flatMap(objets);
  if (v === null || typeof v !== 'object') return [];
  return [v as Objet, ...Object.values(v).flatMap(objets)];
}
const entites = (v: unknown) => objets(v).flatMap((o) => (typeof o.entity === 'string' ? [o.entity as string] : []));
const cartes = (d: Objet) => (d.views as Objet[]).flatMap((x) => (x.sections ?? [x]) as Objet[]).flatMap((s) => s.cards as Objet[]);
const textes = (d: Objet) => cartes(d).filter((c) => c.type === 'markdown').map((c) => c.content as string);
/** Les tableaux de l'onglet Détail sont un seul texte ; seuls « zone » et « verger », en tête, changent. */
const sansZone = (t: string) => t.replace(/set zone = '\w*'/, 'set zone').replace(/set verger = (true|false)/, 'set verger');
const reglages = (d: Objet) => entites(d).filter((e) => /_reglage_/.test(e) && !e.startsWith('button.')).sort();
const attendus = (solem: Objet, zones: Zones) => appliquerReglages(memoireVide(), solem, zones).definitions.map((d) => `${d.genre}.pont_otf_reglage_${d.id}`).sort();

/** Le modèle de solem.yaml réglé comme le guide le demande : jours choisis par le pont, chaîne de nuit. */
function solemPont(): Objet {
  const s = lire('config', 'solem.exemple.yaml');
  s.choix_jours = 'pont';
  s.enchainement.debut = '09:00';
  Object.assign(s.programmes[2], { minutes_min: 2, observation_seulement: false });
  s.enchainement.exclus = [];
  s.enchainement.nuit = { debut: '22:00', fin: '05:30', marge_min: 0, ordre: [{ interrupteur: s.programmes[2].interrupteur, programme: s.programmes[2].programme }] };
  return s;
}

/** Le modèle de zones.yaml avec le bloc « semis_direct », en commentaire dans le modèle. */
const zonesSemis = () => ({ ...lire('config', 'zones.exemple.yaml'), semis_direct: { systeme: 'micro_aspersion', jours: 14, types: ['plein_champ'] } }) as unknown as Zones;

const versions: Array<[string, string[]]> = [['modèle', MODELE], ...(existsSync(path.join(RACINE, ...PRIVE)) ? [['version de la ferme', PRIVE] as [string, string[]]] : [])];

describe.each(versions)('tableau de bord : %s', (nom, fichier) => {
  const d = lire(...fichier);

  it('cartes natives seulement (la ferme a en plus son onglet Carte, posé à part)', () => {
    expect([...new Set(cartes(d).map((c) => c.type as string))].filter((x) => nom === 'modèle' || x !== 'custom:irrigation-card').sort()).toEqual(['button', 'entities', 'heading', 'markdown', 'tile']);
  });

  it('aucune vanne ni entité Solem ; les deux seules actions sont des boutons du pont, avec confirmation', () => {
    expect(entites(d).filter((e) => !/^(sensor|button|time|switch|number|select)\.pont_otf_|^input_boolean\.ferme_plan_a_blanc$/.test(e))).toEqual([]);
    const actions = objets(d).filter((o) => 'action' in o && o.action !== 'none');
    expect(actions.map((a) => [a.action, a.perform_action, a.target.entity_id, typeof a.confirmation.text])).toEqual([
      ['perform-action', 'button.press', 'button.pont_otf_recalculer_plan', 'string'],
      ['perform-action', 'button.press', 'button.pont_otf_reglage_revenir_au_fichier', 'string'],
    ]);
  });

  it('le mode à blanc est montré, jamais touché ; pas d\'interrupteur général sur une liste', () => {
    const blanc = cartes(d).filter((c) => c.entity === 'input_boolean.ferme_plan_a_blanc');
    expect(blanc).toHaveLength(1);
    for (const a of ['tap_action', 'hold_action', 'double_tap_action', 'icon_tap_action']) expect(blanc[0]![a]).toEqual({ action: 'none' });
    for (const c of cartes(d).filter((x) => x.type === 'entities')) expect(c.show_header_toggle).toBe(false);
  });
});

describe('onglet Détail du modèle', () => {
  const d = lire(...MODELE);
  it('un tableau des jardins, un des vergers, même texte ; les attributs lus sont publiés par le pont', () => {
    const tableaux = textes(d).filter((t) => t.includes('set zone'));
    expect(tableaux.map((t) => /set verger = (\w+)/.exec(t)![1])).toEqual(['false', 'true']);
    expect(new Set(tableaux.map(sansZone)).size).toBe(1);
    const publies = ['plan', 'publication'].map((x) => texte('src', x, 'messages.ts')).join() + texte('src', 'plan', 'commande.ts');
    const lus = new Set([...tableaux[0]!.matchAll(/ a\.get\('(\w+)'\)/g)].map((x) => x[1]!));
    expect([...lus]).toEqual(expect.arrayContaining(['kc_retenu', 'culture_kc_max', 'kc_max_part_pct', 'ru_mm', 'ru_source']));
    expect([...lus].filter((x) => !new RegExp(`\\b${x}\\b`).test(publies))).toEqual([]);
  });
  it('Jinja : blocs, parenthèses et accolades fermés dans chaque texte', () => {
    for (const t of textes(d)) {
      const n = (r: RegExp) => (t.match(r) ?? []).length;
      expect([n(/\{%/g), n(/\{\{/g)]).toEqual([n(/%\}/g), n(/\}\}/g)]);
      for (const b of ['for', 'macro']) expect(n(new RegExp(`\\{%-? ${b} `, 'g'))).toBe(n(new RegExp(`\\{%-? end${b} `, 'g')));
      expect(n(/\{%-? if /g)).toBe(n(/\{%-? endif /g));
      for (const [e] of t.matchAll(/\{[%{].*?[%}]\}/gs)) {
        const nu = e.slice(2, -2).replace(/'[^']*'/g, '');
        expect([nu, nu.split('(').length, nu.split('[').length, nu.split('{').length]).toEqual([nu, nu.split(')').length, nu.split(']').length, nu.split('}').length]);
      }
    }
  });
});

describe('réglages montrés', () => {
  it('modèle : exactement les entités que le pont publie avec les modèles de config', () => {
    expect(reglages(lire(...MODELE))).toEqual(attendus(solemPont(), zonesSemis()));
  });
  const la = [PRIVE, ['prive', 'solem.yaml'], ['prive', 'zones.yaml']].every((f) => existsSync(path.join(RACINE, ...f)));
  it.skipIf(!la)('version de la ferme : exactement ses entités, et les mêmes textes que le modèle', () => {
    const ferme = lire(...PRIVE);
    // Un booléen : un échec ne montre rien de privé.
    expect(JSON.stringify(reglages(ferme)) === JSON.stringify(attendus(lire('prive', 'solem.yaml'), lire('prive', 'zones.yaml') as Zones))).toBe(true);
    const md = (d: Objet) => [...new Set(textes(d).map(sansZone))];
    expect(JSON.stringify(md(ferme)) === JSON.stringify(md(lire(...MODELE)))).toBe(true);
  });
});
