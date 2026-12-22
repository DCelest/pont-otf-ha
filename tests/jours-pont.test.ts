// Lot 27b : jours d'arrosage choisis par le pont (docs/PROPOSITION-7.md § 2, § 4.3, § 4.5). Vannes, programmes et valeurs
// INVENTÉS. Aucun appel à OTF, à Open-Meteo, à HA, à Solem ni à un broker.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import type { ResultatKc, VanneJour, Zones } from '../src/kc/calcul.ts';
import type { Meteo } from '../src/meteo/client.ts';
import type { BilanSol } from '../src/sol/calcul.ts';
import { calculerPlan, joursDeLaSemaine, type EntreePlan, type PlanSemaine } from '../src/plan/calcul.ts';
import { commandePlan, lignesPlan } from '../src/plan/commande.ts';
import { codesJours, doseMaxSol, joursLisibles, joursPermis, joursStation, plafondStation, trierJours, type ReglagesFrequence } from '../src/plan/frequence.ts';
import { choisirJours, type EntreeChoix, type ProgrammePont, type StationPont } from '../src/plan/jours-pont.ts';
import { messagesPlan } from '../src/plan/messages.ts';
import { validerSolem, type Solem } from '../src/plan/solem.ts';
import { lireEnvironnement } from '../src/publication/sujets.ts';

const RACINE = path.join(import.meta.dirname, '..');
const dossiers: string[] = [];
afterAll(() => {
  for (const d of dossiers) rmSync(d, { recursive: true, force: true });
});

const SEMAINE = ['2027-06-14', '2027-06-15', '2027-06-16', '2027-06-17', '2027-06-18', '2027-06-19', '2027-06-20'];
const FREQUENCE: ReglagesFrequence = {
  jours_interdits: [], infiltration_mm_h: 7.5, eau_en_surface_mm: 5,
  systemes: {
    pendulaire: { ecart_max_jours: 2, dose_min_mm: 3, dose_max_mm: null },
    aspersion: { ecart_max_jours: 3, dose_min_mm: 5, dose_max_mm: null },
    micro_aspersion: { ecart_max_jours: 3, dose_min_mm: 3, dose_max_mm: null },
  },
};
const ASPERSION = FREQUENCE.systemes.aspersion!;
const PENDULAIRE = FREQUENCE.systemes.pendulaire!;

describe('dose et durée max par arrosage (§ 2.2 : 7,5 mm/h absorbés, 5 mm en surface)', () => {
  it.each([[10, 20], [12, 13.333], [18, 8.571], [34, 6.415]])('%d mm/h → %d mm', (intensite, dose) => {
    expect(doseMaxSol(intensite, 7.5, 5)).toBeCloseTo(dose, 3);
  });
  it('intensité au plus égale à l\'infiltration : pas de limite, jamais une division par 0', () => {
    expect([doseMaxSol(7.5, 7.5, 5), doseMaxSol(3, 7.5, 5)]).toEqual([null, null]);
  });
  it('micro-aspersion 34 mm/h : le sol limite à 11 min ; aspersion 10 mm/h (120 min pour le sol) : le garde-fou de 40 min', () => {
    expect(plafondStation(34, 40, FREQUENCE, FREQUENCE.systemes.micro_aspersion!)).toEqual({ minutes: 11, sol: true });
    expect(plafondStation(10, 40, FREQUENCE, ASPERSION)).toEqual({ minutes: 40, sol: false });
  });
  it('garde-fou relevé à 240 min : c\'est alors le sol (120 min) ; dose réglée à la main (8 mm à 10 mm/h) : 48 min', () => {
    expect(plafondStation(10, 240, FREQUENCE, ASPERSION)).toEqual({ minutes: 120, sol: true });
    expect(plafondStation(10, 240, FREQUENCE, { ...ASPERSION, dose_max_mm: 8 })).toEqual({ minutes: 48, sol: true });
  });
});

describe('nombre de jours d\'une station (§ 2.1)', () => {
  const calcul = (plus: Partial<Parameters<typeof joursStation>[0]>) => joursStation({ besoin_mm: 26.5, dose_max_mm: 40 / 6, etm_mm: 31.5, marge_sol_mm: 20, jours: 7, systeme: ASPERSION, ...plus });
  it('exemple du § 2.5 : 26,5 mm, 6,7 mm par arrosage → dose 4, sol 2, écart 3 : 4 jours', () => {
    expect(calcul({})).toEqual({ dose: 4, sol: 2, ecart: 3, retenu: 4, regle: 'dose' });
  });
  it('l\'écart max décide : 16,8 mm sous serre, 6 mm par arrosage → 3, 2 et 4 : 4 jours', () => {
    expect(calcul({ besoin_mm: 16.8, dose_max_mm: 6, etm_mm: 21, systeme: PENDULAIRE })).toEqual({ dose: 3, sol: 2, ecart: 4, retenu: 4, regle: 'ecart' });
  });
  it('le sol décide : 35 mm consommés, 7 mm entre la cible et la RAW → 5 jours', () => {
    expect(calcul({ besoin_mm: 30, dose_max_mm: 20, etm_mm: 35, marge_sol_mm: 7 })).toMatchObject({ dose: 2, sol: 5, retenu: 5, regle: 'sol' });
  });
  it('arrosages trop petits : 8,4 mm en 4 jours = 2,1 mm (moins de 3) → 2 jours ; 4,5 mm (moins que la dose mini de 5) → 1 jour', () => {
    expect(calcul({ besoin_mm: 8.4, dose_max_mm: 6, etm_mm: 8.4, systeme: PENDULAIRE })).toMatchObject({ ecart: 4, retenu: 2 });
    expect(calcul({ besoin_mm: 4.5 })).toMatchObject({ ecart: 3, retenu: 1 });
  });
  it('la dose mini n\'enlève jamais un jour demandé par la dose max : 13,9 mm → 3 jours (2 seraient trop longs)', () => {
    expect(calcul({ besoin_mm: 13.9, etm_mm: 18.9 })).toMatchObject({ dose: 3, retenu: 3 });
  });
  it('sans bilan : règle du sol inconnue (null), les deux autres décident ; cible au-delà de la RAW : tous les jours', () => {
    expect(calcul({ besoin_mm: 20, marge_sol_mm: null })).toMatchObject({ sol: null, retenu: 3 });
    expect(calcul({ besoin_mm: 60, dose_max_mm: 20, marge_sol_mm: 0 })).toMatchObject({ sol: 7, retenu: 7 });
  });
  it('un reste de calcul n\'ajoute pas un jour : 0,3 mm par arrosage, 0,1 + 0,2 à couvrir', () => {
    expect(calcul({ besoin_mm: 0.1 + 0.2, dose_max_mm: 0.3 }).dose).toBe(1);
  });
});

describe('quels jours (§ 2.4)', () => {
  it('table fixe, chaque ligne contient la précédente', () => {
    const ordre = joursPermis(SEMAINE, []);
    expect([1, 2, 3, 4, 5, 6, 7].map((n) => joursLisibles(ordre.slice(0, n)))).toEqual([
      'lun', 'lun, jeu', 'lun, jeu, sam', 'lun, mar, jeu, sam', 'lun, mar, jeu, ven, sam', 'lun, mar, mer, jeu, ven, sam', 'tous les jours',
    ]);
  });
  it('jour interdit ou hors de la période : jamais choisi', () => {
    expect(joursPermis(SEMAINE, ['jeudi'])).toEqual(['lundi', 'samedi', 'mardi', 'vendredi', 'mercredi', 'dimanche']);
    expect(joursPermis(SEMAINE.slice(4), [])).toEqual(['samedi', 'vendredi', 'dimanche']);
  });
  it('codes de Solem, du lundi au dimanche, sans doublon', () => {
    expect(codesJours(['dimanche', 'jeudi', 'lundi', 'jeudi'])).toEqual(['mon', 'thu', 'sun']);
  });
});

// ---------- choix pour toute la chaîne ----------

const st = (station: number, besoin_mm: number | null, plus: Partial<StationPont> = {}): StationPont => ({ station, besoin_mm, intensite_mm_h: 10, systeme: 'aspersion', etm_mm: (besoin_mm ?? 0) + 5, marge_sol_mm: 20, ...plus });
const serre = (station: number, besoin_mm: number | null): StationPont => st(station, besoin_mm, { intensite_mm_h: 12, systeme: 'pendulaire', etm_mm: besoin_mm ?? 0 });
const prog = (cle: string, stations: StationPont[], plus: Partial<ProgrammePont> = {}): ProgrammePont => ({ cle, nom: cle, serre: false, minutes_min: 2, minutes_max: 40, stations, jours_gardes: null, ...plus });
const TUNNEL = (besoin: number, n = 6) => prog('Tunnel', Array.from({ length: n }, (_, i) => serre(i + 1, besoin)), { serre: true, minutes_max: 30 });
const PRE = (besoin: number, n = 10) => prog('Pré', Array.from({ length: n }, (_, i) => st(i + 1, besoin)));
const choisir = (programmes: ProgrammePont[], plus: Partial<EntreeChoix> = {}) => choisirJours({
  programmes, dates: SEMAINE, frequence: FREQUENCE, debut: '09:00', marge_min: 0, heure_limite: '20:00', joursAuDela: () => 0, ...plus,
});
const nb = (r: ReturnType<typeof choisir>, cle: string) => r.etats.get(cle)!.jours.length;

describe('jours d\'un programme', () => {
  it('la station la plus exigeante décide : 26,5 mm (4 jours) et 13 mm → 4 jours, et la raison est dite', () => {
    const e = choisir([prog('Pré', [st(1, 13), st(2, 26.5)])]).etats.get('Pré')!;
    expect(e.jours).toEqual(['lundi', 'mardi', 'jeudi', 'samedi']);
    expect(e.pourquoi).toBe('dose max par arrosage (st. 2)');
  });
  it('une station sans besoin ne compte pas ; aucune n\'a de besoin : 0 min, jours inchangés', () => {
    expect(nb(choisir([prog('Pré', [st(1, 0), st(2, 4.5)])]), 'Pré')).toBe(1);
    expect(choisir([prog('Pré', [st(1, 0), st(2, 0)])]).etats.get('Pré')).toMatchObject({ statut: 'a_zero', jours: [] });
  });
  it('complet ou rien : besoin inconnu, intensité inconnue ou système sans réglage → programme incomplet, les autres restent', () => {
    for (const s of [st(2, null), st(2, 10, { intensite_mm_h: null }), st(2, 10, { systeme: 'autre' })]) {
      const r = choisir([prog('Pré', [st(1, 26.5), s]), prog('Coteau', [st(1, 26.5)])]);
      expect(r.etats.get('Pré')).toMatchObject({ statut: 'incomplet', jours: [] });
      expect(r.etats.get('Coteau')!.statut).toBe('propose');
    }
  });
  it('tous les jours de la période interdits : aucun départ', () => {
    expect(choisir([prog('Pré', [st(1, 26.5)])], { dates: ['2027-06-20'], frequence: { ...FREQUENCE, jours_interdits: ['dimanche'] } }).etats.get('Pré')!.statut).toBe('sans_depart');
  });
});

describe('la journée doit suffire (point 5)', () => {
  it('6 × 28 min de serre + 13 × 40 min = 688 min (limite 660) → le plein champ passe à 5 jours (13 × 32), la serre ne change pas', () => {
    const r = choisir([TUNNEL(28), PRE(26.5, 13)]);
    expect([nb(r, 'Tunnel'), nb(r, 'Pré')]).toEqual([5, 5]);
    expect(r.etats.get('Pré')!.pourquoi).toContain('journée trop courte');
    expect(r.etats.get('Tunnel')!.pourquoi).toBe('dose max par arrosage (st. 1)');
  });
  it('660 min pile : accepté, aucun jour ajouté ; 1 min de marge en trop : un jour de plus', () => {
    // 5 × 28 = 140 min ; 13 × 40 = 520 min : 660 min.
    expect(nb(choisir([TUNNEL(28, 5), PRE(26.5, 13)]), 'Pré')).toBe(4);
    expect(nb(choisir([TUNNEL(28, 5), PRE(26.5, 13)], { marge_min: 1 }), 'Pré')).toBe(5);
  });
  it('tous les jours pris et toujours trop long : aucun jour proposé pour toute la chaîne, dit', () => {
    // 7 jours : 6 × 28 + 15 × 39 = 753 min.
    const r = choisir([TUNNEL(39), PRE(46, 15)]);
    expect(r.refus).toBe("la chaîne de jour finirait à 21:33, après l'heure limite 20:00, même en arrosant tous les jours permis");
    expect([...r.etats.values()].map((e) => [e.statut, e.jours])).toEqual([['refuse', []], ['refuse', []]]);
    expect(r.alertes).toHaveLength(1);
  });
  it('sans heure limite : minuit est toujours refusé', () => {
    expect(choisir([PRE(46, 30)], { heure_limite: null }).refus).toContain('après minuit');
  });
});

describe('vérification du sol (point 6)', () => {
  it('un jour de plus gardé s\'il enlève des jours au-delà de l\'eau facile ; sinon on n\'y touche pas', () => {
    const utile = choisir([prog('Pré', [st(1, 26.5)])], { joursAuDela: (_c, jours) => (jours.length < 5 ? 2 : 0) }).etats.get('Pré')!;
    expect([utile.jours.length, utile.pourquoi]).toEqual([5, "un jour de plus pour rester dans l'eau facile du sol"]);
    expect(nb(choisir([prog('Pré', [st(1, 26.5)])], { joursAuDela: () => 2 }), 'Pré')).toBe(4);
  });
});

describe('en cours de semaine (§ 4.5)', () => {
  const RESTE = SEMAINE.slice(2); // mercredi → dimanche
  it('mêmes jours : même si la règle en demanderait d\'autres, rien n\'est ajouté ni retiré', () => {
    const r = choisir([prog('Pré', [st(1, 6)], { jours_gardes: ['lundi', 'jeudi', 'samedi'] })], { dates: RESTE });
    expect(r.etats.get('Pré')).toMatchObject({ jours: ['lundi', 'jeudi', 'samedi'], pourquoi: 'jours du plan de la semaine' });
    expect(r.alertes).toEqual([]);
  });
  it('durée au plafond et besoin non couvert : un seul jour ajouté, dit (30 mm, 2 départs de 6,7 mm)', () => {
    const r = choisir([prog('Pré', [st(1, 30)], { jours_gardes: ['lundi', 'jeudi', 'samedi'] })], { dates: RESTE });
    expect(r.etats.get('Pré')!.jours).toEqual(['lundi', 'jeudi', 'vendredi', 'samedi']);
    expect(r.alertes).toEqual([expect.stringContaining('vendredi ajouté')]);
  });
  it('tous ses jours sont passés et il reste un besoin : un jour ajouté, dit ; un jour déjà ajouté cette semaine : pas un second', () => {
    const p = prog('Pré', [st(1, 6)], { jours_gardes: ['lundi', 'mardi'] });
    const r = choisir([p], { dates: RESTE });
    expect(r.etats.get('Pré')!.jours).toEqual(['lundi', 'mardi', 'jeudi']);
    expect(r.alertes).toEqual([expect.stringContaining('ses jours sont passés')]);
    expect(choisir([{ ...p, jour_deja_ajoute: true }], { dates: RESTE }).etats.get('Pré')!.statut).toBe('sans_depart');
    const plein = choisir([prog('Pré', [st(1, 30)], { jours_gardes: ['lundi', 'jeudi', 'samedi'], jour_deja_ajoute: true })], { dates: RESTE });
    expect(plein.etats.get('Pré')!.jours).toEqual(['lundi', 'jeudi', 'samedi']);
  });
  it('un jour gardé devenu interdit : retiré et dit', () => {
    const r = choisir([prog('Pré', [st(1, 6)], { jours_gardes: ['lundi', 'jeudi', 'samedi'] })], { dates: RESTE, frequence: { ...FREQUENCE, jours_interdits: ['jeudi'] } });
    expect(r.etats.get('Pré')!.jours).toEqual(['lundi', 'samedi']);
    expect(r.alertes).toEqual([expect.stringContaining('devenu interdit')]);
  });
  it('chaîne trop longue avec les jours gardés : refusée, pas de jour ajouté', () => {
    const jours_gardes = ['lundi', 'jeudi', 'samedi'] as ProgrammePont['jours_gardes'];
    const r = choisir([{ ...PRE(13, 18), jours_gardes }], { dates: RESTE });
    expect(r.refus).toContain('avec les jours déjà choisis pour la semaine');
  });
});

it('jours interdits : écart max plus tenu (lun, mar, ven : 3 jours, 2 demandés) → dit ; sans jour interdit : rien', () => {
  const p = prog('Tunnel', [serre(1, 28)], { serre: true, minutes_max: 60 });
  const r = choisir([p], { frequence: { ...FREQUENCE, jours_interdits: ['jeudi', 'samedi', 'dimanche', 'mercredi'] } });
  expect(r.etats.get('Tunnel')!.jours).toEqual(['lundi', 'mardi', 'vendredi']);
  expect(r.alertes).toEqual([expect.stringContaining('3 jours entre deux arrosages')]);
  expect(choisir([p]).alertes).toEqual([]);
});

it('plancher du programme au-dessus de la limite du sol (15 min, sol 11 min en micro-aspersion) : jamais plus que le sol', () => {
  const vu: number[] = [];
  choisir([prog('Pré', [st(1, 4, { intensite_mm_h: 34, systeme: 'micro_aspersion' })], { minutes_min: 15 })], { joursAuDela: (_c, _j, d) => (vu.push(d.get(1)!), 0) });
  // 4 mm = 7 min : relevé au plancher, mais au plancher coupé par le sol (11), pas à 15.
  expect(vu).toEqual([11]);
  choisir([prog('Pré', [st(1, 0.5, { intensite_mm_h: 34, systeme: 'micro_aspersion' })], { minutes_min: 15 })], { joursAuDela: (_c, _j, d) => (vu.push(d.get(1)!), 0) });
  expect(vu).toEqual([11, 11]);
});

it('trou de la pompe : un programme arrose plus souvent que celui placé avant lui → information, pas un refus', () => {
  const r = choisir([prog('Pré', [st(1, 4.5)]), prog('Coteau', [st(1, 26.5)])]);
  expect(r.refus).toBeNull();
  expect(r.alertes).toEqual([expect.stringContaining('Coteau arrose sans Pré')]);
  expect(choisir([prog('Coteau', [st(1, 26.5)]), prog('Pré', [st(1, 4.5)])]).alertes).toEqual([]);
});

// ---------- le plan entier ----------

const zones: Zones = {
  coefficients: { k_abri: 0.8, paillage_plastique: 0.9 },
  systemes: { pendulaire: 12, aspersion: 10, goutte_verger: 3 },
  vannes: [
    { entite: 'valve.tunnel', type: 'serre', jardins_otf: ['A'], systeme: 'pendulaire' },
    { entite: 'valve.pre_1', type: 'plein_champ', jardins_otf: ['B'], systeme: 'aspersion' },
    { entite: 'valve.pre_2', type: 'plein_champ', jardins_otf: ['C'], systeme: 'aspersion' },
    { entite: 'valve.haie', type: 'plein_champ', jardins_otf: ['D'], systeme: 'aspersion' },
    { entite: 'valve.pommiers', type: 'verger', jardins_otf: [], systeme: 'goutte_verger', kc_fixe: 0.85, surface_m2: 100 },
  ],
};
const vanneJour = (entite: string, type: VanneJour['type'], kc: number | null, plus: Partial<VanneJour> = {}): VanneJour => ({
  entite, type, kc, kcSurfaceConnue: null, partInconnue: null, partCultivee: null, surfaceCultiveeM2: null, culturePrincipale: null, cultureKcMax: null,
  aucuneCulture: false, engraisVertHorsCalcul: { planches: 0, surfaceM2: 0 }, kAbri: type === 'serre' ? 0.8 : 1,
  systeme: type === 'serre' ? 'pendulaire' : type === 'verger' ? 'goutte_verger' : 'aspersion', systemes: {}, enReprise: false, planches: [], ...plus,
});
const kc = (date: string, pre2: number | null = 0.9): ResultatKc => ({
  date, aTraiter: [], informations: [], methodesInconnues: [],
  vannes: [vanneJour('valve.tunnel', 'serre', 1), vanneJour('valve.pre_1', 'plein_champ', 0.9), vanneJour('valve.pre_2', 'plein_champ', pre2), vanneJour('valve.haie', 'plein_champ', 0.9), vanneJour('valve.pommiers', 'verger', 0.85)],
});
/** ET0 5 mm/j, 10 mm de pluie le mercredi. */
const meteo = (et0 = 5): Meteo => ({ source: 'faux', lue_le: '2027-06-13T16:00:00.000Z', jours: Object.fromEntries(['2027-06-13', ...SEMAINE].map((d) => [d, { et0_mm: et0, pluie_mm: d === '2027-06-16' ? 10 : 0 }])) });
const TUNNEL_P = { interrupteur: 'switch.tunnel_arrosage_active', programme: 'Tunnel' };
const PRE_P = { interrupteur: 'switch.pre_arrosage_active', programme: 'Pré' };
const HAIE_P = { interrupteur: 'switch.haie_arrosage_active', programme: 'Haie' };
const VERGER_P = { interrupteur: 'switch.pre_arrosage_active', programme: 'Nuit' };
type Brut = Record<string, unknown> & { programmes: Array<Record<string, unknown>>; enchainement: Record<string, unknown>; frequence: Record<string, unknown> };
const brut = (): Brut => ({
  reglages: { part_pluie_prevue: 0.5, mercredi: { ecart_pct: 20, ecart_mm: 3 } },
  choix_jours: 'pont',
  programmes: [
    { ...TUNNEL_P, minutes_min: 2, minutes_max: 30, stations: [{ vanne: 'valve.tunnel', station: 1 }] },
    { ...PRE_P, departs: { heures: ['11:00'], jours: ['mardi'] }, minutes_min: 2, minutes_max: 40, stations: [{ vanne: 'valve.pre_1', station: 1 }, { vanne: 'valve.pre_2', station: 2 }] },
    { ...HAIE_P, departs: { heures: ['15:00'], jours: 'tous' }, minutes_min: 2, minutes_max: 40, stations: [{ vanne: 'valve.haie', station: 1 }] },
    { ...VERGER_P, departs: { heures: ['22:00'], jours: ['dimanche'] }, minutes_max: 240, observation_seulement: true, stations: [{ vanne: 'valve.pommiers', station: 5 }] },
  ],
  enchainement: { ordre: [TUNNEL_P, PRE_P], exclus: [HAIE_P, VERGER_P], debut: '09:00', marge_min: 0, heure_limite: '20:00' },
  frequence: structuredClone(FREQUENCE) as unknown as Record<string, unknown>,
});
const valider = (modifier: (b: Brut) => void = () => {}) => {
  const b = brut();
  modifier(b);
  return validerSolem(b, zones.vannes.map((v) => v.entite));
};
const solem = (modifier?: (b: Brut) => void): Solem => {
  const v = valider(modifier);
  if (!v.solem) throw new Error(v.erreurs.join(' ; '));
  return v.solem;
};
const plan = (plus: Partial<EntreePlan> = {}) => calculerPlan({
  type: 'dimanche', date: '2027-06-13', calculeLe: new Date('2027-06-13T16:00:00Z'), zones, solem: solem(), meteo: meteo(), kcDuJour: (d) => kc(d), sources: { otf: 'faux', environnement: 'dev' }, ...plus,
});
const vanne = (p: PlanSemaine, e: string) => p.vannes.find((v) => v.vanne === e)!;

describe('plan entier, jours choisis par le pont', () => {
  it('serre 28 mm → 5 jours × 28 min ; champ 26,5 mm → 4 jours × 40 min ; heures enchaînées ; les « departs » déclarés ne comptent plus', () => {
    const p = plan();
    expect(p.choix_jours).toBe('pont');
    expect(p.envois.map((x) => [x.programme, x.weekdays, x.jours_texte, x.durations, x.start_times])).toEqual([
      ['Tunnel', ['mon', 'tue', 'thu', 'fri', 'sat'], 'lun, mar, jeu, ven, sam', { 1: 28 }, ['09:00']],
      ['Pré', ['mon', 'tue', 'thu', 'sat'], 'lun, mar, jeu, sam', { 1: 40, 2: 40 }, ['09:28']],
    ]);
    expect(vanne(p, 'valve.pre_1')).toMatchObject({ departs: 4, plafond_min: 40, plafond_du_sol: false, frequence: { dose: 4, sol: null, ecart: 3, retenu: 4 } });
    expect(p.resume).toContain('Tunnel « Tunnel » : lun, mar, jeu, ven, sam : st. 1 28 min (28 mm)');
  });
  it('lot 28, semis direct sur une station : 34 mm/h, 11 min au plus (sol), dit dans le plan ; sa voisine reste en aspersion', () => {
    const z = { ...zones, systemes: { ...zones.systemes, micro_aspersion: 34 } };
    const semisDirect = { origine: 'otf' as const, planches: ['B planche 1'], jusqu_au: '2027-06-27' };
    const p = plan({ zones: z, kcDuJour: (d) => ({ ...kc(d), vannes: kc(d).vannes.map((v) => (v.entite === 'valve.pre_1' ? { ...v, systeme: 'micro_aspersion', semisDirect } : v)) }) });
    expect(vanne(p, 'valve.pre_1')).toMatchObject({ systeme: 'micro_aspersion', intensite_mm_h: 34, plafond_min: 11, plafond_du_sol: true, semis_direct: semisDirect });
    // 26,5 mm : 5 jours × 6,2 mm au plus ; 26,5 / 5 = 5,3 mm = 9 min. La voisine : 26,5 / 5 = 32 min.
    expect(p.envois.find((x) => x.programme === 'Pré')!.durations).toEqual({ 1: 9, 2: 32 });
    expect(p.alertes).toContainEqual(expect.stringContaining("valve.pre_1 calculée en micro_aspersion (semis direct dans OTF : B planche 1, jusqu'au 2027-06-27) : 34 mm/h"));
    expect(lignesPlan(p, true).join('\n')).toContain('semis direct dans OTF : B planche 1');
  });
  it('programme exclu : jamais touché ; verger : toujours en observation (27c)', () => {
    const p = plan();
    expect(vanne(p, 'valve.haie')).toMatchObject({ situation: 'sans_proposition', raison: 'exclu_de_la_chaine', duree_min: null });
    expect(vanne(p, 'valve.pommiers')).toMatchObject({ situation: 'observation', duree_min: null });
  });
  it('culture sans Kc connu : la station dit pourquoi, sa voisine est retenue avec elle, aucune heure pour toute la chaîne', () => {
    const p = plan({ kcDuJour: (d) => kc(d, null) });
    expect(vanne(p, 'valve.pre_2')).toMatchObject({ besoin_mm: null, raison: 'kc_inconnu' });
    expect(vanne(p, 'valve.pre_1')).toMatchObject({ situation: 'sans_proposition', raison: 'programme_incomplet', duree_min: null });
    expect(p.envois.map((x) => [x.programme, x.start_times])).toEqual([['Tunnel', []]]);
    expect(p.enchainement!.refus).toContain('Pre n\'est pas proposé (durée inconnue pour les stations 1, 2');
  });
  it('ET0 manquante un jour : rien n\'est proposé, jamais un besoin de 0', () => {
    const m = meteo();
    m.jours['2027-06-17']!.et0_mm = null;
    const p = plan({ meteo: m });
    expect(p.envois).toEqual([]);
    expect(p.vannes.filter((v) => v.vanne !== 'valve.haie' && v.type !== 'verger').map((v) => [v.besoin_mm, v.raison])).toEqual([[null, 'et0_inconnue'], [null, 'et0_inconnue'], [null, 'et0_inconnue']]);
  });
  it('besoin nul partout (ET0 0) : 0 min envoyable, aucun jour (Solem refuse une liste vide), aucune heure', () => {
    const p = plan({ meteo: meteo(0) });
    expect(p.envois.map((x) => [x.durations, x.weekdays, x.start_times])).toEqual([[{ 1: 0 }, [], []], [{ 1: 0, 2: 0 }, [], []]]);
    expect(vanne(p, 'valve.pre_1')).toMatchObject({ situation: 'proposee', duree_min: 0, departs: 0 });
  });
  it('chaîne trop longue : aucun envoi, la raison dans le résumé', () => {
    const p = plan({ solem: solem((b) => (b.enchainement.heure_limite = '09:30')) });
    expect(p.envois).toEqual([]);
    expect(p.a_proposer).toBe(false);
    expect(p.resume).toContain("après l'heure limite 09:30");
    expect(vanne(p, 'valve.tunnel').raison).toBe('chaine_trop_longue');
  });
  it('lot 29, plage interdite : le plan entier la respecte, ou ne propose rien', () => {
    // Sans plage : 09:00 → 10:48. À partir de 10:30 : des jours de plus, fin avant.
    const avec = (de: string) => plan({ solem: solem((b) => (b.enchainement.plage_interdite = { de, a: '18:00', active: true })) });
    const p = avec('10:30');
    expect(p.enchainement!.programmes.at(-1)!.fins[0]! <= '10:30').toBe(true);
    expect(p.envois).toHaveLength(2);
    expect(avec('09:20')).toMatchObject({ envois: [], a_proposer: false, resume: expect.stringContaining('plage interdite (09:20 → 18:00)') });
  });
  it('publié dans « envois_pont », avec « envois » vide : un package HA d\'avant ce lot ne peut rien envoyer', () => {
    const etat = (p: PlanSemaine) => JSON.parse(messagesPlan(lireEnvironnement('dev'), p).etats.at(-1)!.charge) as Record<string, unknown>;
    const p = plan();
    expect(etat(p).envois).toEqual([]);
    expect(etat(p).envois_pont).toEqual([expect.objectContaining({ programme: 'Tunnel', weekdays: ['mon', 'tue', 'thu', 'fri', 'sat'] }), expect.objectContaining({ programme: 'Pré' })]);
    // Jours déclarés : rien ne change.
    const d = etat(plan({ solem: solem((b) => { b.choix_jours = 'declare'; b.programmes[0]!.departs = { heures: ['09:00'], jours: 'tous' }; }) }));
    expect(d).not.toHaveProperty('envois_pont');
    expect((d.envois as unknown[]).length).toBeGreaterThan(0);
  });
  it('journal : les jours et la raison', () => {
    const l = lignesPlan(plan(), true).join('\n');
    expect(l).toContain('switch.pre_arrosage_active « Pré » : lun, mar, jeu, sam (dose max par arrosage (st. 1))');
    expect(l).toContain('jours demandés : dose 4, sol ?, écart 3 → 4 ; 40 min au plus par arrosage');
  });
});

/** Bilan inventé : RU 80, RAW 40, cible 20 ; le même manque partout, au soir de la veille. */
const bilan = (date: string, soir: string, manque: number | null): BilanSol => ({
  date_du_calcul: date, calcule_le: `${date}T16:00:00.000Z`, debut_suivi: '2027-06-01', relus: null, historique: null, source_meteo: 'faux', methode: 'moteur-hydrique-commun 0.3.0, jeu OTF', alertes: [], erreur: null,
  vannes: zones.vannes.map((v) => ({
    vanne: v.entite, type: v.type, manque_mm: manque, remplissage_pct: manque === null ? null : 100 * (1 - manque / 80), soir_du: manque === null ? null : soir,
    ru_mm: 80, raw_mm: 40, cible_mm: 20, source_pluie: null, jours_inconnus: 0, raison_inconnu: null, hypothese_depart: '', drainage_7j_mm: null, eau_perdue_7j_mm: null,
    arrosage_7j_mm: null, pluie_7j_mm: null, etm_7j_mm: null, jours: [], erreur: null,
  })),
});

describe('avec le bilan du sol', () => {
  it('sol à la cible : règle du sol calculée (31,5 mm / 20 mm → 2 jours), champ 4 jours, aucun jour au-delà de la RAW', () => {
    // Manque 15,5 samedi soir + 4,5 mm dimanche = 20 mm (la cible) : besoin 26,5 mm.
    const p = plan({ bilan: bilan('2027-06-13', '2027-06-12', 15.5) });
    expect(vanne(p, 'valve.pre_1')).toMatchObject({ methode: 'bilan', besoin_mm: expect.closeTo(26.5, 6), frequence: { dose: 4, sol: 2, ecart: 3, retenu: 4 }, plan_juste: false });
  });
  it('sol très sec : besoin 47,5 mm, tous les jours × 40 min = 46,7 mm : le reste est dit non couvert, jamais un arrosage plus long que le garde-fou', () => {
    // 36,5 + 4,5 = 41 mm au départ ; 41 + 31,5 − 5 − 20 = 47,5 mm ; 47,5 / 6,67 = 7,1 jours, 7 possibles.
    const p = plan({ bilan: bilan('2027-06-13', '2027-06-12', 36.5) });
    expect(p.envois.find((x) => x.programme === 'Pré')!.jours_texte).toBe('tous les jours');
    expect(vanne(p, 'valve.pre_1').duree_min).toBe(40);
    expect(vanne(p, 'valve.pre_1').non_couvert_mm).toBeCloseTo(47.5 - 280 / 6, 6);
  });
  it('manque du sol inconnu : aucune proposition, programme complet ou rien', () => {
    const p = plan({ bilan: bilan('2027-06-13', '2027-06-12', null) });
    expect(p.envois).toEqual([]);
    expect(vanne(p, 'valve.pre_1').raison).toBe('manque_inconnu');
  });
  it('mercredi : comparé à ce que les jours du dimanche apportent encore (2 départs × 40 min à 10 mm/h = 13,3 mm)', () => {
    const dimanche = plan({ bilan: bilan('2027-06-13', '2027-06-12', 15.5) });
    const p = plan({ type: 'mercredi', date: '2027-06-16', heure: '07:00', reference: dimanche, plansDeLaSemaine: [dimanche], bilan: bilan('2027-06-16', '2027-06-15', 16) });
    expect(vanne(p, 'valve.pre_1').besoin_dimanche_mm).toBeCloseTo(80 / 6, 10);
  });
});

describe('mercredi et recalcul', () => {
  const mercredi = (plus: Partial<EntreePlan> = {}) => {
    const dimanche = plan();
    return plan({ type: 'mercredi', date: '2027-06-16', heure: '07:00', reference: dimanche, plansDeLaSemaine: [dimanche], ...plus });
  };
  it('mercredi 7 h, ET0 tombée à 3 : mêmes jours ; serre 12 mm sur 3 départs = 20 min, champ 8,5 mm sur 2 = 26 min', () => {
    const p = mercredi({ meteo: meteo(3) });
    expect(p.envois.map((x) => [x.jours_texte, x.durations])).toEqual([['lun, mar, jeu, ven, sam', { 1: 20 }], ['lun, mar, jeu, sam', { 1: 26, 2: 26 }]]);
  });
  it('mercredi 7 h, ET0 5 : plafond atteint (20 mm pour 18, 17,5 mm pour 13,3) → un jour de plus chacun, dit et proposé', () => {
    const p = mercredi();
    expect(p.envois.map((x) => [x.jours_texte, x.durations])).toEqual([['lun, mar, mer, jeu, ven, sam', { 1: 25 }], ['lun, mar, jeu, ven, sam', { 1: 35, 2: 35 }]]);
    expect(p.a_proposer).toBe(true);
    expect(p.alertes.filter((a) => a.includes('ajouté aux jours'))).toHaveLength(2);
  });
  it('un jour ajouté le mercredi reste au recalcul du jeudi ; un plan d\'une autre semaine ou à jours déclarés ne compte pas', () => {
    const base = plan();
    const ajoute = { ...base, envois: base.envois.map((x) => (x.programme === 'Pré' ? { ...x, jours: [...x.jours!, 'vendredi' as const] } : x)) };
    const cle = `${PRE_P.interrupteur}|${PRE_P.programme}`;
    const tard = { ...ajoute, calcule_le: '2027-06-16T05:00:00.000Z' };
    expect(joursDeLaSemaine([tard, base], '2027-06-14').get(cle)).toEqual({ jours: ['lundi', 'mardi', 'jeudi', 'vendredi', 'samedi'], ajoute: true });
    expect(joursDeLaSemaine([base], '2027-06-14').get(cle)).toMatchObject({ ajoute: false });
    expect(joursDeLaSemaine([base], '2027-06-21').size).toBe(0);
    expect(joursDeLaSemaine([{ ...base, choix_jours: 'declare' }, { ...base, erreur: 'panne' }], '2027-06-14').size).toBe(0);
  });
  it('lot 28 : sans plan du dimanche, un recalcul écrasé avait déjà ajouté un jour : le suivant n\'en ajoute pas un second', () => {
    const cle = `${PRE_P.interrupteur}|${PRE_P.programme}`;
    const recalcul = (date: string, avant: PlanSemaine[], plus: Partial<EntreePlan> = {}) => plan({ type: 'recalcul', date, calculeLe: new Date(`${date}T05:00:00Z`), heure: '07:00', plansDeLaSemaine: avant, ...plus });
    const jours = (p: PlanSemaine) => p.envois.find((x) => x.programme === 'Pré')?.jours;
    // Lundi, peu de besoin : premier choix de la semaine. Mardi, ET0 plus forte : un jour de plus. Seul ce plan reste dans donnees/.
    const lundi = recalcul('2027-06-14', [], { meteo: meteo(3) });
    const mardi = recalcul('2027-06-15', [lundi], { meteo: meteo(8) });
    expect(jours(mardi)!.length).toBe(jours(lundi)!.length + 1);
    expect(joursDeLaSemaine([mardi], '2027-06-14').get(cle)).toEqual({ jours: jours(mardi), ajoute: true });
    const jeudi = recalcul('2027-06-17', [mardi], { meteo: meteo(8) });
    expect(jours(jeudi)).toEqual(jours(mardi));
    // Un recalcul où ce programme n'est pas proposé ne fait pas oublier ses jours.
    const troue = recalcul('2027-06-17', [mardi], { kcDuJour: (d) => kc(d, null) });
    expect(jours(troue)).toBeUndefined();
    expect(joursDeLaSemaine([troue], '2027-06-14').get(cle)).toEqual({ jours: jours(mardi), ajoute: true });
    // Gardé dans donnees/ seulement.
    expect(messagesPlan(lireEnvironnement('dev'), mardi).etats.at(-1)!.charge).not.toContain('jours_semaine');
  });
  it('recalcul avant le début de la chaîne : le jour même compte ; à 09:00 et après : à partir du lendemain', () => {
    const p = (heure: string) => plan({ type: 'recalcul', date: '2027-06-17', heure, plansDeLaSemaine: [plan()] }).debut;
    expect([p('08:59'), p('09:00'), p('15:00')]).toEqual(['2027-06-17', '2027-06-18', '2027-06-18']);
  });
  it('dimanche en jours déclarés, mercredi en « pont » : les jours changent, donc proposé même sans écart de besoin', () => {
    const declare = plan({ solem: solem((b) => { b.choix_jours = 'declare'; b.programmes[0]!.departs = { heures: ['09:00'], jours: 'tous' }; }) });
    const p = mercredi({ reference: declare, plansDeLaSemaine: [declare] });
    expect(p.a_proposer).toBe(true);
    expect(vanne(p, 'valve.tunnel').depasse).toBe(true);
  });
  it('dimanche en « pont », mercredi revenu aux jours déclarés : le dimanche ne sert pas de comparaison', () => {
    const s = solem((b) => { b.choix_jours = 'declare'; b.programmes[0]!.departs = { heures: ['09:00'], jours: 'tous' }; });
    expect(mercredi({ solem: s }).reference).toBeNull();
  });
  it('trierJours : du lundi au dimanche', () => {
    expect(trierJours(['dimanche', 'samedi', 'lundi'])).toEqual(['lundi', 'samedi', 'dimanche']);
  });
});

describe('solem.yaml : choix_jours et frequence', () => {
  it('« departs » facultatif en « pont », obligatoire en « declare » ; ligne absente = declare', () => {
    expect(valider().solem!.programmes[0]).toMatchObject({ departs_absents: true });
    expect(valider((b) => (b.choix_jours = 'declare')).erreurs.join()).toContain('« departs');
    const sansLigne = valider((b) => { delete b.choix_jours; b.programmes[0]!.departs = { heures: ['09:00'], jours: 'tous' }; });
    expect(sansLigne.solem).toMatchObject({ choix_jours: 'declare', frequence: null });
  });
  it.each<[string, (b: Brut) => void, string]>([
    ['valeur inconnue', (b) => (b.choix_jours = 'auto'), 'vaut pont ou declare'],
    ['sans enchaînement', (b) => (b.enchainement.actif = false), 'demande un bloc « enchainement » actif'],
    ['sans heure de début', (b) => (b.enchainement.debut = null), 'debut'],
    ['deux vagues', (b) => (b.enchainement.debut = ['09:00', '13:00']), 'une seule heure'],
    ['programme oublié', (b) => (b.enchainement.exclus = [VERGER_P]), 'ni dans « ordre » ni dans « exclus »'],
    ['sans fréquence', (b) => delete (b as Record<string, unknown>).frequence, 'demande un bloc « frequence »'],
    ['écart de 0 jour', (b) => ((b.frequence.systemes as Record<string, Record<string, unknown>>).aspersion!.ecart_max_jours = 0), 'ecart_max_jours (1 à 7)'],
    ['dose max sous la dose mini', (b) => ((b.frequence.systemes as Record<string, Record<string, unknown>>).aspersion!.dose_max_mm = 2), 'au moins la dose mini'],
    ['réglage inconnu', (b) => ((b.frequence.systemes as Record<string, Record<string, unknown>>).aspersion!.dose_max = 8), 'réglage inconnu'],
    ['jour interdit mal écrit', (b) => (b.frequence.jours_interdits = ['dim']), 'jours_interdits'],
    ['tous les jours interdits', (b) => (b.frequence.jours_interdits = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche']), 'au moins un jour'],
  ])('%s : pas de plan, l\'erreur dite (jamais un retour muet aux jours déclarés)', (_nom, modifier, texte) => {
    const v = valider(modifier);
    expect(v.solem).toBeNull();
    expect(v.erreurs.join(' ')).toContain(texte);
  });
});

it('essai à blanc sur le faux plan, modèle de config passé en « pont » : jours et raisons affichés, rien écrit', async () => {
  const racine = mkdtempSync(path.join(tmpdir(), 'pont-otf-jours-'));
  dossiers.push(racine);
  cpSync(path.join(RACINE, 'exemples'), path.join(racine, 'exemples'), { recursive: true });
  cpSync(path.join(RACINE, 'config'), path.join(racine, 'config'), { recursive: true, filter: (f) => !f.endsWith('.yaml') || f.endsWith('.exemple.yaml') });
  const fichier = path.join(racine, 'config', 'solem.exemple.yaml');
  const texte = readFileSync(fichier, 'utf8').replace('choix_jours: declare', 'choix_jours: pont').replace(/^ {2}debut:.*$/m, '  debut: "09:00"');
  expect(parse(texte)).toMatchObject({ choix_jours: 'pont', enchainement: { debut: '09:00' } });
  writeFileSync(fichier, texte);
  const lignes: string[] = [];
  const code = await commandePlan({ racine, args: ['--a-blanc', '--date=2027-06-13'], env: { PONT_ENV: 'dev', SOURCE_OTF: 'faux', SOURCE_METEO: 'faux', SOURCE_HA_HISTORIQUE: 'faux', OTF_SAISON: '2027' }, ecrire: (l: string) => lignes.push(l) });
  const sortie = lignes.join('\n');
  expect(code).toBe(0);
  expect(sortie).toContain('Jours choisis par le pont');
  expect(sortie).toContain('rien n\'a été envoyé');
});
