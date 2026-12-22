// Lot 28 : micro-aspersion pendant la levée des semis directs, lue dans le faux plan OTF, et réglage à la main. Aucun appel réseau.
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { calculerKc, type VanneZones, type Zones } from '../src/kc/calcul.ts';
import { lireEspeces, type Especes } from '../src/kc/especes.ts';
import { lireMethodes, type TableMethodes } from '../src/kc/methodes.ts';
import type { ReglagesSemis } from '../src/kc/semis.ts';
import { lirePlan, type PlanOtf } from '../src/otf/lecture.ts';
import { creerClient } from '../src/otf/source.ts';
import { jardinsDuPlan, lireYaml } from '../src/zones/commun.ts';
import { validerZones } from '../src/zones/valider.ts';

const RACINE = path.join(import.meta.dirname, '..');
const lire = (n: string) => lireYaml(path.join(RACINE, 'config', `${n}.exemple.yaml`)).toJS() as unknown;
const CHAMP = 'valve.exemple_champ_1';
const SERRE = 'valve.exemple_serre_1';
const SEMIS: ReglagesSemis = { systeme: 'micro_aspersion', jours: 21, types: ['plein_champ'] };
let plan: PlanOtf;
let especes: Especes;
let methodes: TableMethodes;
beforeAll(async () => {
  plan = await lirePlan(creerClient('faux', {}, RACINE), 2027);
  especes = lireEspeces(lire('especes'), 'e');
  methodes = lireMethodes(lire('methodes'), 'm', Object.keys((lire('zones') as Zones).systemes));
});
const zones = (semis: ReglagesSemis | null = SEMIS, vanne: Partial<VanneZones> = {}, entite = CHAMP): Zones => {
  const z = lire('zones') as Zones;
  if (semis) z.semis_direct = semis;
  Object.assign(z.vannes.find((v) => v.entite === entite)!, vanne);
  return z;
};
const vanne = (date: string, z = zones(), entite = CHAMP, p = plan) => calculerKc(p, z, especes, methodes, date).vannes.find((v) => v.entite === entite)!;

describe('semis direct lu dans OTF', () => {
  it('carotte semée la semaine du 19 avril : toute la station en micro-aspersion dès ce lundi, pas la veille', () => {
    expect(vanne('2027-04-18').semisDirect).toBeUndefined();
    const v = vanne('2027-04-19');
    expect(v.systeme).toBe('micro_aspersion');
    // 21 jours, jour 0 compté.
    expect(v.semisDirect).toMatchObject({ origine: 'otf', jusqu_au: '2027-05-09' });
    // Planche 5 : exception de zones.yaml, qui ne prime pas sur le semis. 6 planches semées.
    expect(v.semisDirect!.planches).toHaveLength(6);
  });
  it('courge semée la semaine du 24 mai : dernier jour de levée le 13 juin, plus rien le 14', () => {
    expect(vanne('2027-06-13').semisDirect).toMatchObject({ jusqu_au: '2027-06-13' });
    expect(vanne('2027-06-14').semisDirect).toBeUndefined();
    expect(vanne('2027-06-14').systeme).toBe('aspersion');
  });
  it('système noté dans OTF sur la série (micro-aspersion le 26 avril) : il prime, la série ne compte plus comme semis', () => {
    const v = vanne('2027-04-27');
    expect(v.planches.find((p) => p.jardin === 'Sureau 1' && p.planche === '1')!.origineSysteme).toBe('serie');
    expect(v.semisDirect).toBeUndefined();
  });
  it('plantation : rien ; engrais vert semé (phacélie, 6 septembre) : rien', () => {
    const sansSemis = structuredClone(plan);
    for (const t of sansSemis.taches) if (t.action === 1) t.action = 2;
    expect(vanne('2027-04-19', zones(), CHAMP, sansSemis).semisDirect).toBeUndefined();
    const v = vanne('2027-09-07', { ...zones(), arroser_engrais_verts: true });
    expect(v.planches.some((p) => p.cultures.some((c) => c.reference === 'engrais_vert' && c.semisLe === '2027-09-06'))).toBe(true);
    expect(v.semisDirect).toBeUndefined();
  });
  it('serre : seulement si « types » la cite (fève semée la semaine du 8 mars, jardin entier)', () => {
    expect(vanne('2027-03-10', zones(), SERRE).semisDirect).toBeUndefined();
    const v = vanne('2027-03-10', zones({ ...SEMIS, types: ['serre'] }), SERRE);
    expect([v.systeme, v.semisDirect!.planches]).toEqual(['micro_aspersion', [`${v.planches.find((p) => p.planche === null)!.jardin} (jardin entier)`]]);
  });
  it('« jours » absent : 14 jours, jour 0 compté', () => {
    const z = zones({ systeme: 'micro_aspersion', types: ['plein_champ'] });
    // Courge semée la semaine du 24 mai.
    expect(vanne('2027-06-06', z).semisDirect).toMatchObject({ jusqu_au: '2027-06-06' });
    expect(vanne('2027-06-07', z).semisDirect).toBeUndefined();
  });
  it('sans le bloc : rien ne change ; le Kc ne change jamais', () => {
    expect(vanne('2027-04-19', zones(null))).toMatchObject({ systeme: 'aspersion', kc: vanne('2027-04-19').kc });
  });
});

describe('réglage à la main', () => {
  it('non : jamais ; oui : toujours ; dates : bornes comprises, automatique en dehors', () => {
    expect(vanne('2027-04-19', zones(SEMIS, { semis_direct: 'non' })).systeme).toBe('aspersion');
    expect(vanne('2027-07-01', zones(SEMIS, { semis_direct: 'oui' })).semisDirect).toEqual({ origine: 'manuel', planches: [], jusqu_au: null });
    const z = zones(SEMIS, { semis_direct: { du: '2027-07-01', au: '2027-07-10' } });
    expect(['2027-06-30', '2027-07-01', '2027-07-10', '2027-07-11'].map((d) => vanne(d, z).systeme)).toEqual(['aspersion', 'micro_aspersion', 'micro_aspersion', 'aspersion']);
    expect(vanne('2027-04-19', z).semisDirect!.origine).toBe('otf');
  });
  it('à la main sur une serre, même si « types » ne la cite pas', () => {
    expect(vanne('2027-07-01', zones(SEMIS, { semis_direct: 'oui' }, SERRE), SERRE).systeme).toBe('micro_aspersion');
  });
});

describe('zones.yaml vérifié', () => {
  const erreurs = (z: unknown) => validerZones(z, { plan: jardinsDuPlan(plan), entitesConnues: (lire('zones') as Zones).vannes.map((v) => v.entite) }).erreurs.join(' ');
  it('juste : aucune erreur', () => {
    expect(erreurs(zones())).toBe('');
    expect(erreurs(zones(SEMIS, { semis_direct: { du: '2027-04-19', au: '2027-05-09' } }))).toBe('');
  });
  it.each<[string, () => unknown, string]>([
    ['système inconnu', () => zones({ ...SEMIS, systeme: 'brume' }), 'système inconnu'],
    ['0 jour', () => zones({ ...SEMIS, jours: 0 }), '1 à 90'],
    ['type verger', () => zones({ ...SEMIS, types: ['verger'] as never }), '« types »'],
    ['faute de frappe', () => zones(SEMIS, { semis_direct: 'ouii' as never }), 'vaut auto, oui, non'],
    ['dates à l\'envers', () => zones(SEMIS, { semis_direct: { du: '2027-05-09', au: '2027-04-19' } }), 'vaut auto, oui, non'],
    ['vanne réglée sans le bloc', () => zones(null, { semis_direct: 'oui' }), 'demande le bloc'],
    ['verger', () => zones(SEMIS, { semis_direct: 'oui' }, 'valve.exemple_verger_1'), 'verger'],
    ['excès de 150 %', () => zones({ ...SEMIS, exces_max_pct: 150 }), '0 à 100'],
    ['débit illisible', () => zones(null, { exceptions: [{ jardin: 'Sureau 1', planche: '5', debits_l_h: { aspersion: '3' as never } }] }), 'L/h'],
    ['intensité à 0', () => zones(null, { intensites: { aspersion: 0 } }), 'plus grand que 0'],
    ["intensité d'un système inconnu", () => zones(null, { intensites: { brume: 5 } }), 'système inconnu'],
  ])('%s : erreur dite', (_n, z, texte) => expect(erreurs(z())).toContain(texte));
});
