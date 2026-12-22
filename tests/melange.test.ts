// Suite du lot 29 : station en partie en levée, durée d'après les débits, sans noyer aucune planche. Faux plan, aucun appel réseau.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { intensiteStation, melangeLisible, type PlancheMelange } from '../src/kc/melange.ts';
import { plafondStation, type ReglagesFrequence } from '../src/plan/frequence.ts';
import { preparerPlan } from '../src/plan/commande.ts';
import { evaluerProgramme } from '../src/plan/jours-pont.ts';

const p = (surface_m2: number | null, intensite_mm_h: number | null, levee: boolean): PlancheMelange => ({ surface_m2, intensite_mm_h, levee, mesuree: false });

describe('intensité de calcul', () => {
  it('90 m² en levée à 25 mm/h, 150 m² à 8 : moyenne 14,375 ; plafond 120 % → 20,83 ; les autres reçoivent 38,4 %', () => {
    const s = intensiteStation([p(60, 25, true), p(30, 25, true), p(150, 8, false)], 20);
    expect(s.calcul).toBeCloseTo(25 / 1.2, 9);
    expect(s.max).toBe(25);
    expect(s.melange).toMatchObject({ debit_levee_l_h: 2250, debit_autres_l_h: 1200, intensite_moyenne_mm_h: 14.375, plafonnee: true, debits_mesures: false });
    expect(s.melange!.recu_levee_pct).toBeCloseTo(120, 9);
    expect(s.melange!.recu_autres_pct).toBeCloseTo(38.4, 9);
    expect(melangeLisible(s.melange!, s.calcul!)).toBe('station en partie en levée : 90 m² à 25 mm/h (2250 L/h) en levée, 150 m² à 8 mm/h (1200 L/h) hors levée, débits déduits de zones.yaml, pas mesurés. Moyenne 14,4 mm/h, durée calculée à 20,8 mm/h, pour que la planche la plus arrosée ne dépasse pas 120 % du besoin : la levée reçoit 120 % du besoin, les autres planches 38 % (à compléter à la main si elles ont soif)');
  });
  it('débits proches : la moyenne suffit, pas de plafond', () => {
    const s = intensiteStation([p(90, 10, true), p(150, 8, false)], 20);
    expect(s.calcul).toBe(8.75);
    expect(s.melange).toMatchObject({ plafonnee: false });
  });
  it('hors levée plus arrosé que la levée : il est protégé aussi', () => {
    const s = intensiteStation([p(150, 8, true), p(30, 24, false)], 20);
    expect(s.calcul).toBeCloseTo(20, 9);
    expect(s.melange!.recu_autres_pct).toBeCloseTo(120, 9);
  });
  it("excès 0 : l'intensité la plus forte", () => expect(intensiteStation([p(90, 25, true), p(150, 8, false)], 0).calcul).toBe(25));
  it('surface inconnue : la plus forte, dit ; intensité inconnue : null, jamais devinée', () => {
    const s = intensiteStation([p(null, 25, true), p(150, 8, false)], 20);
    expect(s.calcul).toBe(25);
    expect(melangeLisible(s.melange!, 25)).toContain("surface d'une planche inconnue");
    expect(intensiteStation([p(90, 25, true), p(150, null, false)], 20)).toEqual({ calcul: null, max: null });
  });
  it('toute la station en levée : pas de mélange, sa propre intensité', () => {
    expect(intensiteStation([p(90, 25, true), p(150, 25, true)], 20)).toEqual({ calcul: 25, max: 25 });
  });
});

it('durée max avant les flaques : celle de la planche la plus arrosée, pas de la moyenne', () => {
  const f: ReglagesFrequence = { jours_interdits: [], infiltration_mm_h: 7.5, eau_en_surface_mm: 5, systemes: { m: { ecart_max_jours: 3, dose_min_mm: 3, dose_max_mm: null } } };
  const etat = evaluerProgramme({
    cle: 'x', nom: 'x', serre: false, minutes_min: 2, minutes_max: 60, jours_gardes: null,
    stations: [{ station: 1, besoin_mm: 20, intensite_mm_h: 20, intensite_max_mm_h: 25, systeme: 'm', etm_mm: 20, marge_sol_mm: null }],
  }, f, 7);
  // 25 mm/h : 5 / (1 − 7,5 / 25) = 7,14 mm → 17 min.
  expect(etat.plafonds.get(1)).toEqual({ minutes: 17, sol: true });
  expect(plafondStation(20, 60, f, f.systemes.m!).minutes).toBeGreaterThan(17);
});

describe('dans le plan', () => {
  const RACINE = path.join(import.meta.dirname, '..');
  const dossiers: string[] = [];
  afterAll(() => { for (const d of dossiers) rmSync(d, { recursive: true, force: true }); });
  async function champ(semis: string, changer: (z: string) => string = (z) => z) {
    const d = mkdtempSync(path.join(tmpdir(), 'pont-otf-melange-'));
    dossiers.push(d);
    cpSync(path.join(RACINE, 'exemples'), path.join(d, 'exemples'), { recursive: true });
    cpSync(path.join(RACINE, 'config'), path.join(d, 'config'), { recursive: true, filter: (f) => !f.endsWith('.yaml') || f.endsWith('.exemple.yaml') });
    const f = path.join(d, 'config', 'zones.exemple.yaml');
    writeFileSync(f, changer(readFileSync(f, 'utf8').replace(/^#semis_direct:.*$/m, semis)));
    const plan = await preparerPlan({ racine: d, env: { PONT_ENV: 'dev', SOURCE_OTF: 'faux', SOURCE_METEO: 'faux', OTF_SAISON: '2027' }, type: 'dimanche', date: '2027-06-13', lecture: 'charger' });
    expect(plan.erreur).toBeNull();
    return { v: plan.vannes.find((x) => x.vanne === 'valve.exemple_champ_1')!, alerte: plan.alertes.find((a) => a.includes('exemple_champ_1') && a.includes('calculée en')) ?? '', alertes: plan.alertes.join('\n') };
  }
  const bloc = (jours: number, plus = '') => `semis_direct: { systeme: micro_aspersion, jours: ${jours}, types: [plein_champ]${plus} }`;

  it('courge en levée toute la semaine : durée entre celle de la moyenne et celle de la micro-aspersion seule, et expliquée', async () => {
    const { v, alerte } = await champ(bloc(28));
    const m = v.melange!;
    expect(v.systeme).toBe('micro_aspersion');
    expect(v.intensite_mm_h!).toBeCloseTo(Math.max(m.intensite_moyenne_mm_h!, 25 / 1.2), 9);
    expect(v.intensite_mm_h!).toBeLessThan(25);
    // Aucune planche au-dessus de 120 % du besoin (arrondi à la minute près).
    expect((v.duree_min! * v.departs! * 25) / 60).toBeLessThanOrEqual(v.besoin_mm! * 1.2 + (25 * v.departs!) / 120);
    expect(alerte).toContain('station en partie en levée');
    expect(alerte).toContain('120 % du besoin');
  });
  it('levée finie en milieu de semaine : le jour le plus intense fait la semaine', async () => {
    const { v, alertes } = await champ(bloc(24));
    expect([v.systeme, v.melange !== undefined]).toEqual(['micro_aspersion', true]);
    expect(alertes).toContain('le plus intense est retenu, à cause des semis');
  });
  it('à la main (« oui ») : toute la station en micro-aspersion, pas de mélange', async () => {
    const { v } = await champ(bloc(28), (z) => z.replace('  - entite: valve.exemple_champ_1\n', '  - entite: valve.exemple_champ_1\n    semis_direct: oui\n'));
    expect([v.intensite_mm_h, v.melange]).toEqual([25, undefined]);
  });
  it('débit mesuré sur une planche : il compte à la place de l\'intensité du système', async () => {
    const sans = await champ(bloc(28, ', exces_max_pct: 100'));
    const avec = await champ(bloc(28, ', exces_max_pct: 100'), (z) => z.replace('{ jardin: "Sureau 1", planche: "5", systeme: micro_aspersion }', '{ jardin: "Sureau 1", planche: "5", systeme: micro_aspersion, debits_l_h: { micro_aspersion: 3000 } }'));
    expect(avec.v.melange!.debit_autres_l_h! + avec.v.melange!.debit_levee_l_h!).toBeGreaterThan(sans.v.melange!.debit_autres_l_h! + sans.v.melange!.debit_levee_l_h!);
  });
  it('sans semis : rien ne change', async () => {
    const { v } = await champ('');
    expect([v.systeme, v.intensite_mm_h, v.melange]).toEqual(['aspersion', 8, undefined]);
  });
});
