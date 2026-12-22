// 0.16.0 : Kc retenu, culture au Kc le plus haut, et ce qu'elle reçoit. Valeurs inventées ; aucun appel, aucun fichier privé.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import type { ResultatKc, VanneJour, Zones } from '../src/kc/calcul.ts';
import type { Meteo } from '../src/meteo/client.ts';
import { calculerPlan, type EntreePlan, type PlanSemaine } from '../src/plan/calcul.ts';
import { kcMaxAssoiffe, kcMaxDePeriode, kcRetenu, partDuKcMax } from '../src/plan/kc-max.ts';
import { messagesPlan } from '../src/plan/messages.ts';
import { validerSolem } from '../src/plan/solem.ts';
import { lireEnvironnement } from '../src/publication/sujets.ts';
import { appliquerReglages, memoireVide, recevoir, reglagesChanges } from '../src/reglages/memoire.ts';

const RACINE = path.join(import.meta.dirname, '..');
const jour = (kc: number | null, max: number | null, plus: object = {}) => ({ et0_mm: 5, k_abri: 1, aucune_culture: false, pluie_utile_mm: 0, kc, kc_max: max === null ? null : { culture: 'Tomate', kc: max }, ...plus });
const VIDE = { et0_mm: 5, k_abri: 1, aucune_culture: true, pluie_utile_mm: 0, kc: null, kc_max: null };

describe('formules', () => {
  it('Kc retenu : moyenne des jours cultivés ; un jour cultivé inconnu ou aucun jour : inconnu, jamais 0', () => {
    expect(kcRetenu([jour(0.6, 1), jour(0.8, 1), VIDE])).toBeCloseTo(0.7, 10);
    expect([kcRetenu([jour(0.6, 1), jour(null, 1)]), kcRetenu([VIDE]), kcRetenu([])]).toEqual([null, null, null]);
  });
  it('culture au Kc le plus haut de la période ; un jour inconnu : inconnue', () => {
    expect(kcMaxDePeriode([jour(0.6, 0.9), jour(0.6, 1.1, { kc_max: { culture: 'Chou', kc: 1.1 } }), VIDE])).toEqual({ culture: 'Chou', kc: 1.1 });
    expect([kcMaxDePeriode([jour(0.6, 0.9), jour(0.6, null)]), kcMaxDePeriode([VIDE])]).toEqual([null, null]);
  });
  it('sans bilan : 7 j × 5 mm × 1,2 = 42 mm voulus ; 12 min × 10 mm/h × 14 départs = 28 mm reçus : 66,7 %', () => {
    const p = partDuKcMax({ jours: Array.from({ length: 7 }, () => jour(0.8, 1.2)), sol: null, duree_min: 12, departs: 14, intensite_mm_h: 10 })!;
    expect(p.besoin_mm).toBeCloseTo(42, 10);
    expect(p.recu_mm).toBeCloseTo(28, 10);
    expect(p.part_pct).toBeCloseTo(66.667, 3);
    expect([kcMaxAssoiffe(p, 80), kcMaxAssoiffe(p, 60), kcMaxAssoiffe(p, 0)]).toEqual([true, false, false]);
  });
  it('avec bilan : manque de 10 au départ, cible 20 : 10 + 42 − 20 = 32 mm voulus ; pluie et abri comptés comme pour la vanne', () => {
    const jours = Array.from({ length: 7 }, () => jour(0.8, 1.2));
    expect(partDuKcMax({ jours, sol: { depart_mm: 10, cible_mm: 20 }, duree_min: 12, departs: 14, intensite_mm_h: 10 })!.besoin_mm).toBeCloseTo(32, 10);
    expect(partDuKcMax({ jours: [jour(0.8, 1.2, { k_abri: 0.8, pluie_utile_mm: 1 })], sol: null, duree_min: 1, departs: 1, intensite_mm_h: 10 })!.besoin_mm).toBeCloseTo(3.8, 10);
  });
  it('pièges : jour inconnu → rien ; besoin 0 → pas de part ; petit besoin d’hiver → pas d’alerte', () => {
    const e = { sol: null, duree_min: 2, departs: 1, intensite_mm_h: 10 };
    expect(partDuKcMax({ ...e, jours: [jour(0.8, null)] })).toBeNull();
    expect(partDuKcMax({ ...e, jours: [jour(0.8, 1, { et0_mm: null })] })).toBeNull();
    expect(partDuKcMax({ ...e, jours: [jour(0.8, 1, { pluie_utile_mm: null })] })).toBeNull();
    expect(partDuKcMax({ ...e, jours: [jour(0.8, 1, { pluie_utile_mm: 9 })] })).toMatchObject({ besoin_mm: 0, part_pct: null });
    const hiver = partDuKcMax({ ...e, jours: [jour(0.8, 1, { et0_mm: 1.5 })] })!;
    expect(hiver.part_pct).toBeCloseTo(22.2, 1);
    expect(kcMaxAssoiffe(hiver, 80)).toBe(false);
  });
});

const zones: Zones = {
  coefficients: { k_abri: 0.8, paillage_plastique: 0.9 }, systemes: { aspersion: 10, goutte: 3 },
  vannes: [
    { entite: 'valve.t_un', type: 'plein_champ', jardins_otf: ['A'], systeme: 'aspersion' },
    { entite: 'valve.t_verger', type: 'verger', jardins_otf: [], systeme: 'goutte', kc_fixe: 0.8 },
  ],
};
const vj = (entite: string, type: VanneJour['type'], kc: number, max: VanneJour['cultureKcMax']): VanneJour => ({
  entite, type, kc, kcSurfaceConnue: null, partInconnue: null, partCultivee: null, surfaceCultiveeM2: null, culturePrincipale: null, cultureKcMax: max, aucuneCulture: false,
  engraisVertHorsCalcul: { planches: 0, surfaceM2: 0 }, kAbri: 1, systeme: type === 'verger' ? 'goutte' : 'aspersion', systemes: {}, enReprise: false, planches: [],
});
const meteo = { source: 'faux', lue_le: '2027-06-13T16:00:00.000Z', jours: Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`2027-06-${13 + i}`, { et0_mm: 5, pluie_mm: 0 }])) } as Meteo;
const programme = (nom: string, vanne: string, station: number) => ({ interrupteur: 'switch.t_arrosage_active', programme: nom, departs: { heures: ['09:00', '12:00'], jours: 'tous' }, minutes_min: 1, minutes_max: 200, stations: [{ vanne, station }] });
function plan(max: VanneJour['cultureKcMax'], seuil?: number, plus: Partial<EntreePlan> = {}): PlanSemaine {
  const s = validerSolem({ reglages: { part_pluie_prevue: 0.5, mercredi: { ecart_pct: 20, ecart_mm: 3 }, ...(seuil === undefined ? {} : { kc_max_part_min_pct: seuil }) }, programmes: [programme('Un', 'valve.t_un', 1), programme('V', 'valve.t_verger', 2)] }, zones.vannes.map((v) => v.entite));
  const kcDuJour = (date: string): ResultatKc => ({ date, aTraiter: [], informations: [], methodesInconnues: [], vannes: [vj('valve.t_un', 'plein_champ', 0.8, max), vj('valve.t_verger', 'verger', 0.8, { culture: 'verger', kc: 0.8, surfaceM2: 1 })] });
  return calculerPlan({ type: 'dimanche', date: '2027-06-13', calculeLe: new Date('2027-06-13T16:00:00Z'), zones, solem: s.solem!, meteo, kcDuJour, sources: { otf: 'faux', environnement: 'dev' }, ...plus });
}
const TOMATE = { culture: 'Tomate', kc: 1.2, surfaceM2: 10 };
const alerte = (p: PlanSemaine) => p.alertes.filter((a) => a.startsWith('Culture au Kc le plus haut'));

describe('dans le plan', () => {
  it('28 mm donnés, 42 voulus par la tomate : dit, sans changer la durée ; attributs publiés', () => {
    const p = plan(TOMATE);
    expect(p.vannes[0]).toMatchObject({ duree_min: 12, departs: 14 });
    expect(alerte(p)).toEqual(['Culture au Kc le plus haut : moins de 80 % de son besoin, car la durée suit le Kc moyen de la vanne : valve.t_un, Tomate 66 % (28 mm sur 42).']);
    const etats = messagesPlan(lireEnvironnement('dev'), p).etats.map((x) => JSON.parse(x.charge));
    expect(etats[0]).toMatchObject({ kc_retenu: 0.8, culture_kc_max: 'Tomate', culture_kc_max_kc: 1.2, kc_max_part_pct: 67, kc_max_besoin_mm: 42, kc_max_recu_mm: 28 });
    expect(etats[1].kc_retenu).toBe(0.8);
    expect('culture_kc_max' in etats[1]).toBe(false);
  });
  it('seuil réglable ; culture à peine au-dessus de la moyenne : rien ; culture inconnue : rien, et inconnue publiée', () => {
    expect([alerte(plan(TOMATE, 60)), alerte(plan(TOMATE, 0)), alerte(plan({ ...TOMATE, kc: 0.9 })), alerte(plan(null))]).toEqual([[], [], [], []]);
    expect(alerte(plan({ ...TOMATE, kc: 0.9 }, 100))).toHaveLength(1);
    expect(plan(null).vannes[0]).toMatchObject({ kc_max: null, part_kc_max: null });
  });
  it('version 2 sans bilan connu : pas de proposition, donc pas de part devinée', () => {
    const p = plan(TOMATE, undefined, { bilan: null });
    expect([p.vannes[0]!.part_kc_max, alerte(p)]).toEqual([undefined, []]);
  });
});

describe('le seuil', () => {
  const lire = (f: string) => parse(readFileSync(path.join(RACINE, 'config', f), 'utf8'));
  it('contrôlé dans solem.yaml ; absent : 80 ; réglable dans HA ; ne fait jamais proposer un nouveau plan', () => {
    const [solem, z] = [lire('solem.exemple.yaml'), lire('zones.exemple.yaml') as Zones];
    for (const x of [-1, 101, 50.5, 'x', null]) expect([x, validerSolem({ ...solem, reglages: { ...solem.reglages, kc_max_part_min_pct: x } }, z.vannes.map((v) => v.entite)).solem]).toEqual([x, null]);
    delete solem.reglages.kc_max_part_min_pct;
    const a = appliquerReglages(memoireVide(), solem, z);
    const d = a.definitions.find((x) => x.id === 'kc_max_part_min')!;
    expect([a.solem!.reglages.kc_max_part_min_pct, d.fichier]).toEqual([undefined, 80]);
    const r = recevoir(memoireVide(), a.definitions, { solem, zones: z }, d, '60', new Date());
    expect(r.refus).toBeNull();
    const b = appliquerReglages(r.memoire, solem, z);
    expect(b.solem!.reglages.kc_max_part_min_pct).toBe(60);
    expect(reglagesChanges(a.effectifs, b.effectifs, b.definitions)).toEqual([]);
  });
});
