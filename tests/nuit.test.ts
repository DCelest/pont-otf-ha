// Lot 27c : chaîne de nuit des vergers, passage de minuit, lignes d'arbres (docs/PROPOSITION-7.md § 3). Vannes, programmes et
// valeurs INVENTÉS. Aucun appel à OTF, à Open-Meteo, à HA, à Solem ni à un broker.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { ResultatKc, VanneJour, VanneZones, Zones } from '../src/kc/calcul.ts';
import type { Meteo } from '../src/meteo/client.ts';
import type { BilanSol } from '../src/sol/calcul.ts';
import { calculerPlan, type EntreePlan, type PlanSemaine } from '../src/plan/calcul.ts';
import { commandePlan, lignesPlan } from '../src/plan/commande.ts';
import type { ReglagesFrequence } from '../src/plan/frequence.ts';
import type { ProgrammePont } from '../src/plan/jours-pont.ts';
import { messagesPlan } from '../src/plan/messages.ts';
import { arrosagesDeNuit, choisirNuits, dureeNuit, joursSolem, nuitDeChangementHeure, nuitsInterdites, nuitsLisibles, type EntreeNuits } from '../src/plan/nuit.ts';
import { validerSolem, type Solem } from '../src/plan/solem.ts';
import { lireEnvironnement } from '../src/publication/sujets.ts';
import { intensiteVanne } from '../src/zones/intensite.ts';
import { validerZones } from '../src/zones/valider.ts';

const RACINE = path.join(import.meta.dirname, '..');
const dossiers: string[] = [];
afterAll(() => {
  for (const d of dossiers) rmSync(d, { recursive: true, force: true });
});

const SEMAINE = ['2027-06-14', '2027-06-15', '2027-06-16', '2027-06-17', '2027-06-18', '2027-06-19', '2027-06-20'];
const FREQUENCE: ReglagesFrequence = {
  jours_interdits: [], infiltration_mm_h: 7.5, eau_en_surface_mm: 5,
  systemes: { aspersion: { ecart_max_jours: 3, dose_min_mm: 5, dose_max_mm: null }, goutte_verger: { ecart_max_jours: 7, dose_min_mm: 5, dose_max_mm: null } },
};
const verger = (plus: Partial<VanneZones> = {}): VanneZones => ({ entite: 'valve.poiriers', type: 'verger', jardins_otf: [], systeme: 'goutte_verger', kc_fixe: 0.8, surface_m2: 300, surface_lignes_m2: 100, ...plus });

describe('lignes d\'arbres seulement', () => {
  it('3 mm/h sur 300 m² = 900 L/h ; sur 100 m² de lignes : 9 mm/h (trois fois moins de temps pour le même besoin en mm)', () => {
    expect(intensiteVanne(verger(), 3)).toBe(9);
  });
  it('surface des lignes ou surface totale absente, ou autre type de vanne : intensité inchangée ; intensité inconnue : null', () => {
    expect(intensiteVanne(verger({ surface_lignes_m2: null }), 3)).toBe(3);
    expect(intensiteVanne(verger({ surface_m2: null }), 3)).toBe(3);
    expect(intensiteVanne(verger({ type: 'plein_champ' }), 3)).toBe(3);
    expect(intensiteVanne(verger(), null)).toBeNull();
  });
  it.each<[string, Record<string, unknown>, string | null]>([
    ['correcte', { surface_lignes_m2: 100 }, null],
    ['vide', { surface_lignes_m2: null }, null],
    ['plus grande que la bande', { surface_lignes_m2: 301 }, 'plus grande que surface_m2'],
    ['nulle', { surface_lignes_m2: 0 }, 'plus grand que 0'],
    ['sans surface totale', { surface_m2: null, surface_lignes_m2: 100 }, 'demande aussi surface_m2'],
    ['hors verger', { type: 'plein_champ', kc_fixe: undefined, surface_m2: undefined, surface_lignes_m2: 100 }, 'réservés aux vergers'],
  ])('zones.yaml, surface des lignes %s', (_nom, plus, texte) => {
    const b = validerZones({ coefficients: { k_abri: 0.8, paillage_plastique: 0.9 }, systemes: { goutte_verger: 3 }, vannes: [{ ...verger(), programmateur: 'P', ...plus }] }, { plan: { jardins: [], planchesSansJardin: 0 }, entitesConnues: ['valve.poiriers'] });
    const erreurs = b.erreurs.filter((x) => x.includes('surface_lignes_m2')).join();
    if (texte === null) expect(b.erreurs).toEqual([]);
    else expect(erreurs).toContain(texte);
  });
});

describe('minuit et dates', () => {
  it('Solem compte le jour du départ : 23:59 → le soir même ; 00:00 pile et 00:08 → le lendemain ; samedi → dimanche', () => {
    expect(joursSolem(['lundi', 'jeudi'], 1439)).toEqual(['lundi', 'jeudi']);
    expect(joursSolem(['lundi', 'jeudi'], 1440)).toEqual(['mardi', 'vendredi']);
    expect(joursSolem(['lundi', 'samedi'], 1448)).toEqual(['mardi', 'dimanche']);
  });
  it('texte : les soirs, et les jours de Solem seulement s\'ils diffèrent', () => {
    expect(nuitsLisibles(['lundi', 'jeudi'], 1320)).toBe('nuits du lun, jeu à 22:00');
    expect(nuitsLisibles(['lundi'], 1448)).toBe('nuit du lun à 00:08 (dans Solem : mar)');
  });
  it('22:00 → 05:30 : 450 min ; 20:30 → 23:30 (sans minuit) : 180 min', () => {
    expect([dureeNuit('22:00', '05:30'), dureeNuit('20:30', '23:30')]).toEqual([450, 180]);
  });
  it('arrosage après minuit : daté du lendemain, heure de Paris (00:08 le 15 = 22:08 UTC le 14) ; 0 min : rien', () => {
    expect(arrosagesDeNuit(['2027-06-14'], 1448, 60, 9)).toEqual([{ debut: '2027-06-14T22:08:00.000Z', fin: '2027-06-14T23:08:00.000Z', mm: 9, nature: 'proposed' }]);
    expect(arrosagesDeNuit(['2027-06-14'], 1448, 0, 9)).toEqual([]);
  });
  it('changement d\'heure : nuits du samedi 27/03 et du samedi 30/10/2027, pas les autres', () => {
    expect(['2027-03-26', '2027-03-27', '2027-03-28', '2027-10-30', '2027-10-31', '2027-06-19'].map(nuitDeChangementHeure)).toEqual([false, true, false, true, false, false]);
  });
  it('nuits interdites : dimanche toujours ; un jour interdit prend sa nuit et celle de la veille ; changement d\'heure', () => {
    expect(nuitsInterdites([], SEMAINE)).toEqual(['dimanche']);
    expect(nuitsInterdites(['jeudi'], SEMAINE)).toEqual(['dimanche', 'mercredi', 'jeudi']);
    expect(nuitsInterdites([], ['2027-03-26', '2027-03-27'])).toEqual(['dimanche', 'samedi']);
  });
});

const prog = (cle: string, besoin: number | null, plus: Partial<ProgrammePont> = {}): ProgrammePont => ({
  cle, nom: cle, serre: false, minutes_min: 2, minutes_max: 150, jours_gardes: null,
  stations: [{ station: 5, besoin_mm: besoin, intensite_mm_h: 6, systeme: 'goutte_verger', etm_mm: besoin ?? 0, marge_sol_mm: 40 }], ...plus,
});
const choisir = (programmes: ProgrammePont[], plus: Partial<EntreeNuits> = {}) => choisirNuits({
  programmes, soirs: SEMAINE, interdites: ['dimanche'], longueur: 7, frequence: FREQUENCE, debut: '22:00', fin: '05:30', marge_min: 0, joursAuDela: () => 0, ...plus,
});
const nuitsDe = (r: ReturnType<typeof choisir>, cle: string) => r.etats.get(cle)!.jours;

describe('choix des nuits', () => {
  it('le plus exigeant décide pour tous : 25,6 mm (2 × 128 min à 6 mm/h) et 10 mm (2 × 50) → lun, jeu ; départs 22:00, 00:08, 00:58', () => {
    const r = choisir([prog('A', 25.6), prog('B', 10), prog('C', 10)]);
    expect(['A', 'B', 'C'].map((c) => nuitsDe(r, c))).toEqual([['lundi', 'jeudi'], ['lundi', 'jeudi'], ['lundi', 'jeudi']]);
    expect([...r.departs]).toEqual([['A', 1320], ['B', 1448], ['C', 1498]]);
    expect(r.etats.get('C')!.pourquoi).toBe('dose max par arrosage (A, st. 5)');
  });
  it('écart max de 7 jours : un petit besoin donne une nuit par semaine', () => {
    expect(nuitsDe(choisir([prog('A', 6)]), 'A')).toEqual(['lundi']);
  });
  it('450 min pile : accepté ; 1 min de marge en trop : une nuit de plus pour tous', () => {
    const trois = [prog('A', 15), prog('B', 15), prog('C', 15)]; // 3 × 150 min
    expect(nuitsDe(choisir(trois), 'A')).toEqual(['lundi']);
    expect(nuitsDe(choisir(trois, { marge_min: 1 }), 'C')).toEqual(['lundi', 'jeudi']);
  });
  it('toutes les nuits prises et toujours trop longue : rien, dit ; jamais la nuit de dimanche', () => {
    const r = choisir([prog('A', 90), prog('B', 90), prog('C', 90), prog('D', 90)]);
    expect(r.refus).toBe('la chaîne de nuit durerait 600 min, 450 au plus de 22:00 à 05:30, même en arrosant toutes les nuits permises');
    expect(r.etats.get('A')).toMatchObject({ statut: 'refuse', jours: [] });
    expect([r.departs.size, r.alertes.length]).toEqual([0, 1]);
    expect(nuitsDe(choisir([prog('A', 200)]), 'A')).toEqual(['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi']);
  });
  it('durée max = garde-fou : relevée de 150 à 240 min, le même besoin (24 mm) passe de 2 nuits à 1', () => {
    expect(nuitsDe(choisir([prog('A', 24)]), 'A')).toHaveLength(2);
    expect(nuitsDe(choisir([prog('A', 24, { minutes_max: 240 })]), 'A')).toHaveLength(1);
  });
  it('chaîne complète ou rien : une station inconnue et aucun verger n\'est proposé', () => {
    const r = choisir([prog('A', 20), prog('B', null)]);
    expect([r.etats.get('A')!.statut, r.etats.get('B')!.statut]).toEqual(['chaine_incomplete', 'incomplet']);
    expect(r.departs.size).toBe(0);
    expect(r.alertes).toEqual([expect.stringContaining('B : une station inconnue')]);
  });
  it('un verger sans besoin est sauté, les suivants avancent ; aucun besoin : rien à faire, pas un refus', () => {
    const r = choisir([prog('A', 0), prog('B', 6), prog('C', 6)]);
    expect([...r.departs]).toEqual([['B', 1320], ['C', 1380]]);
    expect(r.etats.get('A')!.statut).toBe('a_zero');
    expect(choisir([prog('A', 0)])).toMatchObject({ refus: null, alertes: [] });
  });
  it('sol : une nuit de plus gardée si elle enlève des jours au-delà de l\'eau facile, sinon non', () => {
    expect(nuitsDe(choisir([prog('A', 14)], { joursAuDela: (_c, n) => (n.length < 2 ? 1 : 0) }), 'A')).toEqual(['lundi', 'jeudi']);
    expect(nuitsDe(choisir([prog('A', 14)], { joursAuDela: () => 1 }), 'A')).toEqual(['lundi']);
  });
  it('écart plus tenu à cause des nuits interdites : dit', () => {
    const f = structuredClone(FREQUENCE);
    f.systemes.goutte_verger!.ecart_max_jours = 3;
    const r = choisir([prog('A', 40)], { frequence: f, interdites: ['dimanche', 'mercredi', 'jeudi', 'vendredi', 'samedi'] });
    expect(nuitsDe(r, 'A')).toEqual(['lundi', 'mardi']);
    expect(r.alertes).toEqual([expect.stringContaining('6 jours entre deux arrosages')]);
  });

  const RESTE = { soirs: SEMAINE.slice(2), longueur: 5 };
  it('mercredi : mêmes nuits ; durée au plafond : une seule nuit ajoutée, dite, jamais deux', () => {
    const garde = (besoin: number, plus: Partial<ProgrammePont> = {}) => prog('A', besoin, { jours_gardes: ['lundi', 'jeudi'], ...plus });
    expect(nuitsDe(choisir([garde(10)], RESTE), 'A')).toEqual(['lundi', 'jeudi']);
    const r = choisir([garde(40)], RESTE);
    expect(nuitsDe(r, 'A')).toEqual(['lundi', 'jeudi', 'samedi']);
    expect(r.alertes).toEqual([expect.stringContaining('nuit de samedi ajoutée')]);
    expect(nuitsDe(choisir([garde(40, { jour_deja_ajoute: true })], RESTE), 'A')).toEqual(['lundi', 'jeudi']);
  });
  it('nuits toutes passées et encore un besoin : une nuit ajoutée ; déjà ajoutée une fois : aucun départ', () => {
    const p = prog('A', 10, { jours_gardes: ['lundi'] });
    expect(nuitsDe(choisir([p], RESTE), 'A')).toEqual(['lundi', 'jeudi']);
    const r = choisir([{ ...p, jour_deja_ajoute: true }], RESTE);
    expect(r.etats.get('A')!.statut).toBe('sans_depart');
    expect(r.refus).toBe("plus de nuit disponible d'ici dimanche, besoin non couvert");
    expect(r.alertes).toEqual([expect.stringContaining('besoin non couvert')]);
  });
  // Lot 27c-bis : 4 programmes, une nuit à venir (jeudi) ; 13 mm à 6 mm/h = 130 min chacun, 520 min pour 450.
  const quatre = (besoin: number, plus: Partial<ProgrammePont> = {}) => ['A', 'B', 'C', 'D'].map((c) => prog(c, besoin, { jours_gardes: ['lundi', 'jeudi'], ...plus }));
  it('mercredi, chaîne trop longue pour la nuit : une nuit ajoutée pour tous (520 → 260 min), dite', () => {
    const r = choisir(quatre(13), RESTE);
    expect(['A', 'D'].map((c) => nuitsDe(r, c))).toEqual([['lundi', 'jeudi', 'samedi'], ['lundi', 'jeudi', 'samedi']]);
    expect([r.refus, r.durees.get('A')!.get(5), r.departs.get('D')]).toEqual([null, 65, 1320 + 3 * 65]);
    expect(r.etats.get('A')!.pourquoi).toBe('nuits du plan de la semaine, plus samedi (chaîne trop longue pour la nuit)');
    expect(r.alertes).toEqual([expect.stringContaining('nuit de samedi ajoutée')]);
  });
  it('450 min pile en semaine : aucune nuit ajoutée', () => {
    expect(nuitsDe(choisir(quatre(15).slice(0, 3), RESTE), 'A')).toEqual(['lundi', 'jeudi']);
  });
  it('nuit déjà ajoutée cette semaine, ou une nuit de plus qui ne suffit pas (2 × 600 min) : refus, rien d\'annoncé comme ajouté', () => {
    const deja = choisir(quatre(13, { jour_deja_ajoute: true }), RESTE);
    expect(deja.refus).toBe('la chaîne de nuit durerait 520 min, 450 au plus de 22:00 à 05:30, avec les nuits déjà choisies pour la semaine');
    const trop = choisir(quatre(24, { minutes_max: 240 }), RESTE);
    expect(trop.refus).toBe('la chaîne de nuit durerait 960 min, 450 au plus de 22:00 à 05:30, même avec une nuit de plus que celles de la semaine');
    for (const r of [deja, trop]) expect([r.departs.size, r.alertes.filter((a) => a.includes('ajoutée')).length]).toEqual([0, 0]);
  });
  it('nuit déjà ajoutée pour un besoin au plafond, et toujours trop longue : pas une seconde', () => {
    // 40 mm : 150 min au plafond × 4 = 600 min, même à 2 nuits.
    const r = choisir(quatre(40), RESTE);
    expect(r.refus).toBe('la chaîne de nuit durerait 600 min, 450 au plus de 22:00 à 05:30, même avec une nuit de plus que celles de la semaine');
    expect(r.alertes).toEqual([expect.stringContaining('non proposées')]);
  });
});

// ---------- le plan entier ----------

const vergers = ['poiriers', 'cerisiers', 'pruniers'] as const;
const zones = (plus: Partial<VanneZones> = {}): Zones => ({
  coefficients: { k_abri: 0.8, paillage_plastique: 0.9 }, systemes: { aspersion: 10, goutte_verger: 3 },
  vannes: [{ entite: 'valve.pre', type: 'plein_champ', jardins_otf: ['B'], systeme: 'aspersion' }, ...vergers.map((v) => verger({ entite: `valve.${v}`, ...plus }))],
});
const vanneJour = (entite: string, type: VanneJour['type'], kc: number | null): VanneJour => ({
  entite, type, kc, kcSurfaceConnue: null, partInconnue: null, partCultivee: null, surfaceCultiveeM2: null, culturePrincipale: null, cultureKcMax: null,
  aucuneCulture: false, engraisVertHorsCalcul: { planches: 0, surfaceM2: 0 }, kAbri: 1, systeme: type === 'verger' ? 'goutte_verger' : 'aspersion', systemes: {}, enReprise: false, planches: [],
});
const kc = (date: string, pruniers: number | null = 0.8): ResultatKc => ({
  date, aTraiter: [], informations: [], methodesInconnues: [],
  vannes: [vanneJour('valve.pre', 'plein_champ', 0.9), vanneJour('valve.poiriers', 'verger', 0.8), vanneJour('valve.cerisiers', 'verger', 0.8), vanneJour('valve.pruniers', 'verger', pruniers)],
});
/** ET0 5 mm/j, 10 mm de pluie le mercredi. */
const meteo = (jours = SEMAINE, et0 = 5): Meteo => ({ source: 'faux', lue_le: '2027-06-13T16:00:00.000Z', jours: Object.fromEntries(['2027-06-13', ...jours].map((d) => [d, { et0_mm: et0, pluie_mm: d === '2027-06-16' ? 10 : 0 }])) });
const JOUR_P = { interrupteur: 'switch.poiriers_arrosage_active', programme: 'Jour' };
const nuitP = (v: string) => ({ interrupteur: `switch.${v}_arrosage_active`, programme: 'Nuit' });
type Brut = Record<string, unknown> & { enchainement: Record<string, unknown> & { nuit: Record<string, unknown> }; frequence: Record<string, unknown>; programmes: Array<Record<string, unknown>> };
const brut = (): Brut => ({
  reglages: { part_pluie_prevue: 0.5, mercredi: { ecart_pct: 20, ecart_mm: 3 } },
  choix_jours: 'pont',
  programmes: [
    { ...JOUR_P, departs: { heures: ['09:00'], jours: 'tous' }, minutes_min: 2, minutes_max: 40, stations: [{ vanne: 'valve.pre', station: 1 }] },
    ...vergers.map((v) => ({ ...nuitP(v), departs: { heures: ['22:00'], jours: ['dimanche'] }, minutes_min: 2, minutes_max: 150, stations: [{ vanne: `valve.${v}`, station: 5 }] })),
  ],
  enchainement: { ordre: [JOUR_P], exclus: [], debut: '09:00', marge_min: 0, heure_limite: '20:00', nuit: { ordre: vergers.map(nuitP), debut: '22:00', fin: '05:30', marge_min: 0 } },
  frequence: structuredClone(FREQUENCE) as unknown as Record<string, unknown>,
});
const valider = (modifier: (b: Brut) => void = () => {}) => {
  const b = brut();
  modifier(b);
  return validerSolem(b, zones().vannes.map((v) => v.entite));
};
const solem = (modifier?: (b: Brut) => void): Solem => {
  const v = valider(modifier);
  if (!v.solem) throw new Error(v.erreurs.join(' ; '));
  return v.solem;
};
const plan = (plus: Partial<EntreePlan> = {}) => calculerPlan({
  type: 'dimanche', date: '2027-06-13', calculeLe: new Date('2027-06-13T16:00:00Z'), zones: zones(), solem: solem(), meteo: meteo(), kcDuJour: (d) => kc(d), sources: { otf: 'faux', environnement: 'dev' }, ...plus,
});
const vanne = (p: PlanSemaine, e: string) => p.vannes.find((v) => v.vanne === e)!;
const nuits = (p: PlanSemaine) => p.envois.filter((x) => x.chaine === 'nuit').map((x) => [x.jours, x.weekdays, x.start_times, x.durations]);

describe('plan entier avec la chaîne de nuit', () => {
  it('lot 29, plage interdite la nuit : la nuit est refusée, le jour reste proposé', () => {
    const p = plan({ solem: solem((b) => (b.enchainement.plage_interdite = { de: '21:00', a: '23:00', active: true })) });
    expect(p.envois.map((x) => x.chaine)).toEqual(['jour']);
    expect(p.chaine_nuit!.refus).toContain('plage interdite (21:00 → 23:00)');
    // Début au plus tôt à la fin de la plage, si la chaîne tient avant 05:30.
    expect(p.alertes.join()).toMatch(/Nuits et heures non proposées.*(au plus tard|au plus tôt|Aucune heure)/);
  });
  it('besoin 23 mm sur les lignes, 9 mm/h : 2 nuits × 77 min ; 22:00 et 23:17 le soir, 00:34 le lendemain dans Solem', () => {
    // 7 × 5 × 0,8 − 5 = 23 mm ; 150 min = 22,5 mm → 2 nuits ; 23 / 18 h = 76,7 min.
    const p = plan();
    expect(nuits(p)).toEqual([
      [['lundi', 'jeudi'], ['mon', 'thu'], ['22:00'], { 5: 77 }],
      [['lundi', 'jeudi'], ['mon', 'thu'], ['23:17'], { 5: 77 }],
      [['lundi', 'jeudi'], ['tue', 'fri'], ['00:34'], { 5: 77 }],
    ]);
    expect(p.chaine_nuit).toMatchObject({ refus: null, ligne: 'Nuits du lun, jeu : Poiriers 22:00, Cerisiers 23:17, Pruniers 00:34 → fin 01:51', fenetre: { debut: '21:45', fin: '01:51' } });
    expect(p.chaine_nuit!.programmes.map((x) => x.apres_minuit)).toEqual([false, false, true]);
    expect(vanne(p, 'valve.poiriers')).toMatchObject({ situation: 'proposee', besoin_mm: expect.closeTo(23, 6), intensite_mm_h: 9, surface_lignes_m2: 100, departs: 2 });
    expect(p.observation).toEqual([]);
    // La chaîne de jour ne change pas.
    expect(p.envois[0]).toMatchObject({ programme: 'Jour', start_times: ['09:00'] });
    expect(p.enchainement!.programmes).toHaveLength(1);
  });
  it('publié seulement dans « envois_pont », « envois » reste vide', () => {
    const etat = JSON.parse(messagesPlan(lireEnvironnement('dev'), plan()).etats.at(-1)!.charge) as { envois: unknown[]; envois_pont: Array<Record<string, unknown>>; chaine_nuit: { ligne: string } };
    expect(etat.envois).toEqual([]);
    // Lot 27d : ce qu'il faut à HA pour contrôler avant d'envoyer, dans les deux chaînes.
    expect(etat.envois_pont[0]).toMatchObject({ chaine: 'jour', stations: [1], capteur: 'sensor.poiriers_programmation', programmes_connus: ['Jour', 'Nuit'] });
    expect(etat.envois_pont.at(-1)).toMatchObject({ stations: [5], capteur: 'sensor.pruniers_programmation', programmes_connus: ['Nuit'] });
    expect(etat.envois_pont.at(-1)).toMatchObject({ chaine: 'nuit', weekdays: ['tue', 'fri'], jours_texte: 'nuits du lun, jeu à 00:34 (dans Solem : mar, ven)' });
    expect(etat.chaine_nuit.ligne).toContain('00:34');
  });
  it('journal : heures, jours dans Solem et surface des lignes', () => {
    const l = lignesPlan(plan(), true).join('\n');
    expect(l).toContain('77 min, 00:34 → 01:51, jours dans Solem : tue, fri (départ après minuit : le lendemain du soir)');
    expect(l).toContain("9 mm/h sur 100 m² de lignes d'arbres");
  });
  it('surface des lignes absente : aucun verger proposé, la raison dite, la chaîne de jour intacte', () => {
    const p = plan({ zones: zones({ surface_lignes_m2: null }) });
    expect(nuits(p)).toEqual([]);
    expect(vanne(p, 'valve.poiriers')).toMatchObject({ raison: 'surface_des_lignes_inconnue', duree_min: null });
    expect(p.envois.map((x) => [x.programme, x.start_times])).toEqual([['Jour', ['09:00']]]);
  });
  it('verger arrosé le jour, surface des lignes absente : proposé comme avant (3 mm/h), la chaîne de jour garde ses heures', () => {
    const p = plan({ zones: zones({ surface_lignes_m2: null }), solem: solem((b) => {
      b.enchainement.ordre = [JOUR_P, nuitP('poiriers')];
      b.enchainement.nuit.ordre = [nuitP('cerisiers'), nuitP('pruniers')];
    }) });
    expect(vanne(p, 'valve.poiriers')).toMatchObject({ situation: 'proposee', intensite_mm_h: 3 });
    expect(p.envois.map((x) => [x.programme, x.start_times.length])).toEqual([['Jour', 1], ['Nuit', 1]]);
    expect(vanne(p, 'valve.cerisiers').raison).toBe('surface_des_lignes_inconnue');
  });
  it('un verger au Kc inconnu : les deux autres sont retenus avec lui', () => {
    const p = plan({ kcDuJour: (d) => kc(d, null) });
    expect(vergers.map((v) => vanne(p, `valve.${v}`).raison)).toEqual(['chaine_de_nuit_incomplete', 'chaine_de_nuit_incomplete', 'kc_inconnu']);
    expect(p.chaine_nuit!.ligne).toContain('Nuit inchangée');
  });
  it('ET0 nulle : 0 min, aucun jour ni heure pour Solem', () => {
    expect(nuits(plan({ meteo: meteo(SEMAINE, 0) }))).toEqual(vergers.map(() => [[], [], [], { 5: 0 }]));
  });
  it('nuit trop courte (22:00 → 22:30) : refus, chaîne de jour gardée ; l\'ancien départ d\'un verger pendant la journée est dit', () => {
    const p = plan({ solem: solem((b) => { b.enchainement.nuit.fin = '22:30'; b.programmes[1]!.departs = { heures: ['09:10'], jours: 'tous' }; }) });
    expect(nuits(p)).toEqual([]);
    expect(vanne(p, 'valve.poiriers').raison).toBe('chaine_trop_longue');
    expect(p.alertes.filter((a) => a.includes('09:10, pendant la chaîne de jour'))).toHaveLength(1);
  });
  it('un programme exclu qui part pendant la nuit (00:30) : dit ; à 02:00, après la fin : rien', () => {
    const avec = (h: string) => plan({ solem: solem((b) => {
      b.enchainement.nuit.ordre = [nuitP('poiriers'), nuitP('cerisiers')];
      b.enchainement.exclus = [nuitP('pruniers')];
      b.programmes[3]!.departs = { heures: [h], jours: 'tous' };
    }) }).alertes.filter((a) => a.includes('pendant la chaîne de nuit'));
    expect([avec('00:30').length, avec('02:00').length]).toEqual([1, 0]);
  });
  it('semaine du changement d\'heure (28/03/2027) : pas de nuit du samedi, dit ; vendredi à la place', () => {
    const jours = ['2027-03-22', '2027-03-23', '2027-03-24', '2027-03-25', '2027-03-26', '2027-03-27', '2027-03-28'];
    const m = meteo(jours, 15);
    m.jours['2027-03-21'] = { et0_mm: 15, pluie_mm: 0 };
    const p = plan({ date: '2027-03-21', calculeLe: new Date('2027-03-21T17:00:00Z'), meteo: m });
    // 7 × 15 × 0,8 = 84 mm / 22,5 = 4 nuits : lun, jeu, (sam), mar, ven.
    expect(p.envois.find((x) => x.chaine === 'nuit')!.jours).toEqual(['lundi', 'mardi', 'jeudi', 'vendredi']);
    expect(p.alertes).toContainEqual(expect.stringContaining('la nuit du samedi 2027-03-27'));
  });
});

describe('mercredi et recalcul', () => {
  const suite = (plus: Partial<EntreePlan>) => {
    const dimanche = plan();
    return plan({ reference: dimanche, plansDeLaSemaine: [dimanche], ...plus });
  };
  it('mercredi, ET0 3 : mêmes nuits, une seule à venir ; 7 mm → 47 min : le 3ᵉ part à 23:34, donc le soir même dans Solem', () => {
    // 5 × 3 × 0,8 − 5 = 7 mm sur la nuit de jeudi : 46,7 min. Le dimanche, il partait à 00:34 (mar, ven).
    const p = suite({ type: 'mercredi', date: '2027-06-16', heure: '07:00', meteo: meteo(SEMAINE, 3) });
    expect(nuits(p).at(-1)).toEqual([['lundi', 'jeudi'], ['mon', 'thu'], ['23:34'], { 5: 47 }]);
  });
  it('recalcul du jeudi à 15 h : la nuit de ce soir compte encore, même si la journée est commencée ; à 22:00, non', () => {
    const recalcul = (heure: string) => suite({ type: 'recalcul', date: '2027-06-17', heure });
    const avant = recalcul('15:00');
    expect([avant.debut, vanne(avant, 'valve.poiriers').departs]).toEqual(['2027-06-18', 1]);
    expect(nuits(avant)[0]![0]).toEqual(['lundi', 'jeudi']);
    // Lot 27d : le premier jour de chaque chaîne, pour les contrôles de HA : demain le jour, ce soir la nuit.
    expect(avant.envois.map((x) => [x.chaine, x.premier_jour])).toEqual(expect.arrayContaining([['jour', '2027-06-18'], ['nuit', '2027-06-17']]));
    // Trop tard pour ce soir : une nuit est ajoutée.
    expect(nuits(recalcul('22:00'))[0]![0]).toEqual(['lundi', 'jeudi', 'samedi']);
  });
  it('recalcul à 00:30 dans la nuit de jeudi à vendredi : la nuit de jeudi est commencée, elle ne compte plus', () => {
    const p = suite({ type: 'recalcul', date: '2027-06-18', heure: '00:30' });
    expect([nuits(p)[0]![0], vanne(p, 'valve.poiriers').departs]).toEqual([['lundi', 'jeudi', 'samedi'], 1]);
  });
});

/** Bilan inventé : RU 160, RAW 80, cible 40. */
const bilan = (date: string, soir: string, manque: number): BilanSol => ({
  date_du_calcul: date, calcule_le: `${date}T16:00:00.000Z`, debut_suivi: '2027-06-01', relus: null, historique: null, source_meteo: 'faux', methode: 'moteur-hydrique-commun 0.3.0, jeu OTF', alertes: [], erreur: null,
  vannes: zones().vannes.map((v) => ({
    vanne: v.entite, type: v.type, manque_mm: manque, remplissage_pct: 100 * (1 - manque / 160), soir_du: soir, ru_mm: 160, raw_mm: 80, cible_mm: 40, source_pluie: null, jours_inconnus: 0,
    raison_inconnu: null, hypothese_depart: '', drainage_7j_mm: null, eau_perdue_7j_mm: null, arrosage_7j_mm: null, pluie_7j_mm: null, etm_7j_mm: null, jours: [], erreur: null,
  })),
});
describe('avec le bilan du sol', () => {
  const avecEau = (b: BilanSol, eau: Partial<NonNullable<BilanSol['vannes'][number]['eau_du_jour']>>): BilanSol => ({
    ...b, vannes: b.vannes.map((v) => ({ ...v, eau_du_jour: { mm: 0, raison: null, jusqu_a: b.calcule_le, ouvertures: [], ...eau } })),
  });
  it('lot 27c-bis, dimanche 18 h : la fin de la nuit de samedi a coulé après minuit (6 mm), ôtée du départ et du besoin', () => {
    const o = { debut: '2027-06-12T22:34:00.000Z', fin: '2027-06-12T23:14:00.000Z', mm: 6 }; // 00:34 → 01:14 le dimanche
    const sans = plan({ bilan: bilan('2027-06-13', '2027-06-12', 36) });
    const avec = plan({ bilan: avecEau(bilan('2027-06-13', '2027-06-12', 36), { mm: 6, ouvertures: [o] }) });
    expect([vanne(sans, 'valve.pruniers').manque_depart_mm, vanne(avec, 'valve.pruniers').manque_depart_mm]).toEqual([expect.closeTo(40, 6), expect.closeTo(34, 6)]);
    expect(vanne(sans, 'valve.pruniers').besoin_mm! - vanne(avec, 'valve.pruniers').besoin_mm!).toBeCloseTo(6, 6);
    // La vérification part du même manque : lundi soir, 34 + 4, pruniers arrosés après minuit.
    expect(vanne(avec, 'valve.pruniers').manque_prevu_mm![0]).toBeCloseTo(38, 6);
    expect(vanne(avec, 'valve.pruniers').eau_du_jour_mm).toBe(6);
  });
  it('lot 28 : calcul pendant un arrosage → alerte en tête, avec la vanne et l\'heure de Paris ; vanne fermée : rien', () => {
    const b = avecEau(bilan('2027-06-13', '2027-06-12', 36), {});
    expect(plan({ bilan: b }).alertes.some((a) => a.includes('pendant un arrosage'))).toBe(false);
    b.vannes.find((v) => v.vanne === 'valve.pruniers')!.eau_du_jour!.ouverte_depuis = '2027-06-13T15:40:00.000Z';
    expect(plan({ bilan: b }).alertes[0]).toMatch(/^Calcul fait pendant un arrosage \(valve\.pruniers, ouverte depuis 17:40\)/);
  });
  it('lot 27c-bis, recalcul du mercredi 7 h : la période commence ce jour, 6 mm coulés après minuit ôtés une seule fois', () => {
    const o = { debut: '2027-06-15T22:34:00.000Z', fin: '2027-06-15T23:14:00.000Z', mm: 6 };
    const faire = (b: BilanSol) => plan({ type: 'mercredi', date: '2027-06-16', heure: '07:00', plansDeLaSemaine: [plan()], bilan: b });
    const sans = vanne(faire(bilan('2027-06-16', '2027-06-15', 60)), 'valve.pruniers');
    const avec = vanne(faire(avecEau(bilan('2027-06-16', '2027-06-15', 60), { mm: 6, ouvertures: [o] })), 'valve.pruniers');
    expect([sans.manque_depart_mm, avec.manque_depart_mm]).toEqual([60, 54]);
    expect(sans.besoin_mm! - avec.besoin_mm!).toBeCloseTo(6, 6);
    // Mercredi soir : 60 + 4 (ETM) − 5 (pluie prévue × 0,5) − 6.
    expect(avec.manque_prevu_mm![0]).toBeCloseTo(53, 6);
  });
  it('lot 27c-bis : le suivi commence le jour du calcul (sol plein au matin), 6 mm coulés ce jour-là : 0 − 6 + 4 = 0 le soir', () => {
    const o = { debut: '2027-06-13T05:00:00.000Z', fin: '2027-06-13T05:40:00.000Z', mm: 6 };
    const depart = (b: BilanSol) => vanne(plan({ bilan: b }), 'valve.pruniers').manque_depart_mm;
    expect(depart(bilan('2027-06-13', '2027-06-13', 0))).toBeCloseTo(4, 6);
    expect(depart(avecEau(bilan('2027-06-13', '2027-06-13', 0), { mm: 6, ouvertures: [o] }))).toBeCloseTo(0, 6);
  });
  it('lot 27c-bis : eau du jour inconnue, manque de départ inconnu (jamais 0) ; plus d\'eau que de manque : 0, pas négatif', () => {
    const inconnue = vanne(plan({ bilan: avecEau(bilan('2027-06-13', '2027-06-12', 36), { mm: null, raison: 'indisponible au départ de 00:34' }) }), 'valve.pruniers');
    expect([inconnue.raison, inconnue.manque_depart_mm, inconnue.raison_manque]).toEqual(['manque_inconnu', null, 'arrosage du jour inconnu (indisponible au départ de 00:34)']);
    const o = { debut: '2027-06-15T22:34:00.000Z', fin: '2027-06-15T23:14:00.000Z', mm: 6 };
    const p = plan({ type: 'mercredi', date: '2027-06-16', heure: '07:00', plansDeLaSemaine: [plan()], bilan: avecEau(bilan('2027-06-16', '2027-06-15', 2), { mm: 6, ouvertures: [o] }) });
    expect(vanne(p, 'valve.pruniers').manque_depart_mm).toBe(0);
  });
  it('l\'eau est comptée le jour où elle coule : pour le départ de 00:34, le manque baisse mardi soir, pas lundi', () => {
    // 36 + 4 (dimanche) = 40 = cible : besoin 23 mm ; 77 min à 9 mm/h = 11,55 mm par nuit.
    const p = plan({ bilan: bilan('2027-06-13', '2027-06-12', 36) });
    expect(vanne(p, 'valve.poiriers').manque_prevu_mm![0]).toBeCloseTo(44 - 11.55, 6);
    expect(vanne(p, 'valve.pruniers').manque_prevu_mm!.slice(0, 2)).toEqual([expect.closeTo(44, 6), expect.closeTo(48 - 11.55, 6)]);
    // 23:17 : 43 min lundi, le reste mardi.
    expect(vanne(p, 'valve.cerisiers').manque_prevu_mm![0]).toBeCloseTo(44 - (11.55 * 43) / 77, 6);
  });
  it('un seul programme, trois stations : la 3ᵉ passe minuit (00:34), mais Solem garde le jour du départ du programme', () => {
    const p = plan({ bilan: bilan('2027-06-13', '2027-06-12', 36), solem: solem((b) => {
      b.programmes = b.programmes.slice(0, 2);
      b.programmes[1]!.stations = vergers.map((v, i) => ({ vanne: `valve.${v}`, station: 5 + i }));
      b.enchainement.nuit.ordre = [nuitP('poiriers')];
    }) });
    expect(nuits(p)).toEqual([[['lundi', 'jeudi'], ['mon', 'thu'], ['22:00'], { 5: 77, 6: 77, 7: 77 }]]);
    expect(vanne(p, 'valve.pruniers').manque_prevu_mm!.slice(0, 2)).toEqual([expect.closeTo(44, 6), expect.closeTo(48 - 11.55, 6)]);
  });
  it('mercredi : comparé à ce que la nuit qui reste (jeudi) apporterait avec les durées du dimanche : 77 min × 9 mm/h', () => {
    const dimanche = plan({ bilan: bilan('2027-06-13', '2027-06-12', 36) });
    const p = plan({ type: 'mercredi', date: '2027-06-16', heure: '07:00', reference: dimanche, plansDeLaSemaine: [dimanche], bilan: bilan('2027-06-16', '2027-06-15', 40) });
    expect(vanne(p, 'valve.pruniers').besoin_dimanche_mm).toBeCloseTo(11.55, 10);
  });
  it('recalcul du jeudi 15 h : l\'eau de ce soir est dans la vérification', () => {
    const dimanche = plan();
    const p = plan({ type: 'recalcul', date: '2027-06-17', heure: '15:00', plansDeLaSemaine: [dimanche], bilan: bilan('2027-06-17', '2027-06-16', 40) });
    const v = vanne(p, 'valve.poiriers');
    // Vendredi soir : 40 + 4 (jeudi) + 4 − l'arrosage de jeudi soir.
    expect(v.manque_prevu_mm![0]).toBeCloseTo(48 - (v.duree_min! * 9) / 60, 6);
  });
});

describe('solem.yaml : bloc « nuit »', () => {
  it.each<[string, (b: Brut) => void, string]>([
    ['commence avant la fin du jour', (b) => (b.enchainement.nuit.debut = '19:30'), 'doit venir après « heure_limite »'],
    ['finit après le début du jour', (b) => (b.enchainement.nuit.fin = '09:01'), 'doit venir avant « debut »'],
    ['jour sans heure limite', (b) => (b.enchainement.heure_limite = null), 'demande une « heure_limite »'],
    ['heure mal écrite', (b) => (b.enchainement.nuit.debut = '24:00'), '« nuit: debut » doit être une heure HH:MM'],
    ['réglage inconnu', (b) => (b.enchainement.nuit.heure_limite = '05:30'), 'réglage inconnu « heure_limite »'],
    ['programme dans deux listes', (b) => (b.enchainement.exclus = [nuitP('poiriers')]), 'cité deux fois'],
    ['programme en observation', (b) => (b.programmes[1]!.observation_seulement = true), 'est en observation'],
    ['programme inconnu', (b) => (b.enchainement.nuit.ordre = [nuitP('autre')]), "n'est pas un programme de ce fichier"],
    ['programme oublié', (b) => (b.enchainement.nuit.ordre = [nuitP('poiriers'), nuitP('cerisiers')]), 'ni dans « ordre » ni dans « exclus »'],
  ])('%s : pas de plan, l\'erreur dite', (_nom, modifier, texte) => {
    const v = valider(modifier);
    expect(v.solem).toBeNull();
    expect(v.erreurs.join(' ')).toContain(texte);
  });
  it('retour à « declare » en une ligne : vergers en observation, enchaînement de jour gardé, dit', () => {
    const v = valider((b) => (b.choix_jours = 'declare'));
    expect(v.solem!.programmes.map((p) => p.observation_seulement)).toEqual([false, true, true, true]);
    expect(v.solem!.enchainement).toMatchObject({ exclus: vergers.map(nuitP) });
    expect(v.solem!.enchainement!.nuit).toBeUndefined();
    expect(v.avertissements.join()).toContain('Chaîne de nuit ignorée');
    const p = plan({ solem: v.solem! });
    expect(p.chaine_nuit).toBeUndefined();
    expect(p.observation).toHaveLength(3);
  });
});

it('essai à blanc sur le faux plan, modèle passé en « pont » avec le bloc « nuit » : la nuit est affichée, rien n\'est écrit', async () => {
  const racine = mkdtempSync(path.join(tmpdir(), 'pont-otf-nuit-'));
  dossiers.push(racine);
  cpSync(path.join(RACINE, 'exemples'), path.join(racine, 'exemples'), { recursive: true });
  cpSync(path.join(RACINE, 'config'), path.join(racine, 'config'), { recursive: true, filter: (f) => !f.endsWith('.yaml') || f.endsWith('.exemple.yaml') });
  const fichier = path.join(racine, 'config', 'solem.exemple.yaml');
  // Comme le dit le modèle : pont, une heure de début, bloc nuit décommenté, verger sorti de « exclus » et de l'observation.
  const texte = readFileSync(fichier, 'utf8').replace('choix_jours: declare', 'choix_jours: pont').replace(/^ {2}debut:.*$/m, '  debut: "09:00"')
    .replace(/^ {2}exclus:\n.*\n/m, '  exclus: []\n').replace(/^ {2}#(nuit:|  (?:debut|fin|marge_min|ordre|  - ))/gm, '  $1')
    .replace('    observation_seulement: true\n', '    minutes_min: 2\n');
  writeFileSync(fichier, texte);
  const lignes: string[] = [];
  const code = await commandePlan({ racine, args: ['--a-blanc', '--date=2027-06-13'], env: { PONT_ENV: 'dev', SOURCE_OTF: 'faux', SOURCE_METEO: 'faux', SOURCE_HA_HISTORIQUE: 'faux', OTF_SAISON: '2027' }, ecrire: (l: string) => lignes.push(l) });
  const sortie = lignes.join('\n');
  expect(code).toBe(0);
  expect(sortie).toContain('Chaîne de nuit (22:00 à 05:30 au plus');
  expect(sortie).toContain("m² de lignes d'arbres");
  expect(sortie).toContain('rien n\'a été envoyé');
});
