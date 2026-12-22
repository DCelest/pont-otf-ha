// Lot 19, GB et GD : plan de la semaine (version 1, sans bilan). Faux plan, fausse météo, faux broker :
// aucun .env lu, aucun appel à OTF, à Open-Meteo, à HA ni à un vrai broker.
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { ResultatKc, VanneJour, Zones } from '../src/kc/calcul.ts';
import type { Meteo, RequeteMeteo } from '../src/meteo/client.ts';
import { calculerPlan, joursVises, lundiDe, nomLisible, planEnErreur, type PlanSemaine } from '../src/plan/calcul.ts';
import { commandePlan, ecrirePlan, fichierPlan, lignesPlan, preparerPlan, typeDuCalcul } from '../src/plan/commande.ts';
import { EXPIRE_PLAN_S, messagesPlan } from '../src/plan/messages.ts';
import { validerSolem, type Solem } from '../src/plan/solem.ts';
import { arrosagesProposes, besoinBilan } from '../src/plan/bilan-v2.ts';
import { addDaysToDateKey } from '../src/repris/dates.ts';
import type { BilanSol } from '../src/sol/calcul.ts';
import { prochainCalculPlan, surveiller } from '../src/publication/boucle.ts';
import { commandePont } from '../src/publication/commande.ts';
import { lireEnvironnement, sujetPermis } from '../src/publication/sujets.ts';
import { demarrerFauxBroker } from './faux-broker.ts';

const RACINE = path.join(import.meta.dirname, '..');
const dossiers: string[] = [];
afterAll(() => {
  for (const d of dossiers) rmSync(d, { recursive: true, force: true });
});

/** Copie jetable : faux plan, fausse météo, modèles de config seulement. */
function racine(): string {
  const d = mkdtempSync(path.join(tmpdir(), 'pont-otf-plan-'));
  dossiers.push(d);
  cpSync(path.join(RACINE, 'exemples'), path.join(d, 'exemples'), { recursive: true });
  cpSync(path.join(RACINE, 'config'), path.join(d, 'config'), { recursive: true, filter: (f) => !f.endsWith('.yaml') || f.endsWith('.exemple.yaml') });
  return d;
}
const ENV_DEV = { PONT_ENV: 'dev', SOURCE_OTF: 'faux', SOURCE_METEO: 'faux', OTF_SAISON: '2027' };
/** Dimanche 13 juin 2027, 18 h 00 à Paris. */
const DIMANCHE_18H = new Date('2027-06-13T16:00:00Z');

// ---------- calcul pur, sur des vannes inventées ----------

const SEMAINE = ['2027-06-14', '2027-06-15', '2027-06-16', '2027-06-17', '2027-06-18', '2027-06-19', '2027-06-20'];

function vanneJour(entite: string, type: VanneJour['type'], kc: number | null, plus: Partial<VanneJour> = {}): VanneJour {
  return {
    entite, type, kc, kcSurfaceConnue: null, partInconnue: null, partCultivee: null, surfaceCultiveeM2: null, culturePrincipale: null,
    cultureKcMax: null, aucuneCulture: false, engraisVertHorsCalcul: { planches: 0, surfaceM2: 0 }, kAbri: type === 'serre' ? 0.8 : 1,
    systeme: type === 'serre' ? 'pendulaire' : 'aspersion', systemes: {}, enReprise: false, planches: [], ...plus,
  };
}
const zones: Zones = {
  coefficients: { k_abri: 0.8, paillage_plastique: 0.9 },
  systemes: { pendulaire: 12, aspersion: 8, goutte_verger: 3, inconnu: null },
  vannes: [
    { entite: 'valve.t_serre', type: 'serre', jardins_otf: ['A'], systeme: 'pendulaire' },
    { entite: 'valve.t_champ', type: 'plein_champ', jardins_otf: ['B'], systeme: 'aspersion' },
    { entite: 'valve.t_vide', type: 'plein_champ', jardins_otf: ['C'], systeme: 'aspersion' },
    { entite: 'valve.t_verger', type: 'verger', jardins_otf: [], systeme: 'goutte_verger', kc_fixe: 0.85, surface_m2: 400 },
    { entite: 'valve.t_seule', type: 'plein_champ', jardins_otf: ['D'], systeme: 'aspersion' },
  ],
};
const kcNormal = (date: string, change: Partial<Record<string, Partial<VanneJour>>> = {}): ResultatKc => ({
  date, aTraiter: [], informations: [], methodesInconnues: [],
  vannes: [
    vanneJour('valve.t_serre', 'serre', 1, change['valve.t_serre']),
    vanneJour('valve.t_champ', 'plein_champ', 0.9, change['valve.t_champ']),
    vanneJour('valve.t_vide', 'plein_champ', null, { aucuneCulture: true, ...change['valve.t_vide'] }),
    vanneJour('valve.t_verger', 'verger', 0.85, change['valve.t_verger']),
    vanneJour('valve.t_seule', 'plein_champ', 0.9, change['valve.t_seule']),
  ],
});
/** ET0 5 mm/j, pluie 10 mm sur la semaine (exemple de PROPOSITION-6 § 3.2). */
function meteo(modifier: (d: string) => Partial<{ et0_mm: number | null; pluie_mm: number | null }> = () => ({})): Meteo {
  const jours: Meteo['jours'] = {};
  for (let i = 0; i < 21; i += 1) {
    const d = new Date(Date.parse('2027-06-07T12:00:00Z') + i * 86_400_000).toISOString().slice(0, 10);
    jours[d] = { et0_mm: 5, pluie_mm: d === '2027-06-16' ? 6 : d === '2027-06-18' ? 4 : 0, ...modifier(d) };
  }
  return { source: 'faux', lue_le: '2027-06-13T16:00:00.000Z', jours };
}
function solem(modifier: (s: Record<string, unknown>) => void = () => {}): Solem {
  const brut: Record<string, unknown> = {
    reglages: { part_pluie_prevue: 0.5, mercredi: { ecart_pct: 20, ecart_mm: 3 } },
    programmes: [
      { interrupteur: 'switch.t_serre_arrosage_active', programme: 'Serre', departs: { heures: ['09:00', '13:00'], jours: 'tous' }, minutes_min: 2, minutes_max: 30, stations: [{ vanne: 'valve.t_serre', station: 1 }] },
      { interrupteur: 'switch.t_champ_arrosage_active', programme: 'Champ', departs: { heures: ['09:00', '12:00'], jours: 'tous' }, minutes_min: 2, minutes_max: 30, stations: [{ vanne: 'valve.t_champ', station: 2 }, { vanne: 'valve.t_vide', station: 1 }] },
      { interrupteur: 'switch.t_champ_arrosage_active', programme: 'Verger', departs: { heures: ['22:00'], jours: ['dimanche'] }, minutes_max: 240, observation_seulement: true, stations: [{ vanne: 'valve.t_verger', station: 5 }] },
    ],
  };
  modifier(brut);
  const v = validerSolem(brut, zones.vannes.map((x) => x.entite));
  if (!v.solem) throw new Error(v.erreurs.join(' ; '));
  return v.solem;
}
const plan = (plus: Partial<Parameters<typeof calculerPlan>[0]> = {}) => calculerPlan({
  type: 'dimanche', date: '2027-06-13', calculeLe: DIMANCHE_18H, zones, solem: solem(), meteo: meteo(), kcDuJour: (d) => kcNormal(d),
  sources: { otf: 'faux', environnement: 'dev' }, ...plus,
});
const vanne = (p: PlanSemaine, e: string) => p.vannes.find((v) => v.vanne === e)!;

describe('jours visés', () => {
  it('dimanche 13/06 → lundi 14 au dimanche 20 ; mercredi 16 → 16 au 20 ; lundi de la semaine', () => {
    expect(joursVises('dimanche', '2027-06-13')).toEqual({ semaine: '2027-06-14', jours: SEMAINE });
    expect(joursVises('mercredi', '2027-06-16')).toEqual({ semaine: '2027-06-14', jours: SEMAINE.slice(2) });
    expect([lundiDe('2027-06-14'), lundiDe('2027-06-20'), lundiDe('2027-06-13')]).toEqual(['2027-06-14', '2027-06-14', '2027-06-07']);
  });
});

describe('plan du dimanche (version 1)', () => {
  it('serre : 5 × 0,8 × 1 × 7 = 28 mm, pas de pluie ; 14 départs à 12 mm/h → 10 min', () => {
    const v = vanne(plan(), 'valve.t_serre');
    expect(v.besoin_mm).toBeCloseTo(28, 10);
    expect([v.situation, v.duree_min, v.departs, v.intensite_mm_h]).toEqual(['proposee', 10, 14, 12]);
    expect(v.jours.every((j) => j.pluie_mm === null && j.pluie_utile_mm === 0)).toBe(true);
  });

  it('plein champ : 31,5 − 5 = 26,5 mm ; 14 départs à 8 mm/h → 14 min', () => {
    const v = vanne(plan(), 'valve.t_champ');
    expect(v.besoin_mm).toBeCloseTo(26.5, 10);
    expect(v.duree_min).toBe(14);
  });

  it('vanne sans culture certaine : 0 min, citée dans l\'envoi', () => {
    const p = plan();
    expect(vanne(p, 'valve.t_vide')).toMatchObject({ situation: 'proposee', besoin_mm: 0, duree_min: 0 });
    expect(p.envois).toEqual([
      { interrupteur: 'switch.t_serre_arrosage_active', programme: 'Serre', durations: { 1: 10 }, besoins_mm: { 1: expect.closeTo(28, 10) }, remplissages_pct: {}, manques_mm: {}, start_times: [] },
      { interrupteur: 'switch.t_champ_arrosage_active', programme: 'Champ', durations: { 1: 0, 2: 14 }, besoins_mm: { 1: 0, 2: expect.closeTo(26.5, 10) }, remplissages_pct: {}, manques_mm: {}, start_times: [] },
    ]);
    expect(p.stations).toBe(3);
    expect(p.a_proposer).toBe(true);
    expect(p.resume).toBe('T Serre « Serre » : st. 1 10 min (28 mm) ; T Champ « Champ » : st. 1 0 min (0 mm), st. 2 14 min (26,5 mm)');
  });

  it('pluie suffisante (lot 20, HA) : champ cultivé à besoin 0 → 0 min cité dans l\'envoi, et dit en alerte ; serre inchangée', () => {
    // Champ : ETM 31,5 mm ; pluie 10 mm/j × 7 × 0,5 = 35 mm → besoin 0.
    const p = plan({ meteo: meteo(() => ({ pluie_mm: 10 })) });
    expect(vanne(p, 'valve.t_champ')).toMatchObject({ situation: 'proposee', besoin_mm: 0, duree_min: 0 });
    expect(p.envois.map((e) => e.durations)).toEqual([{ 1: 10 }, { 1: 0, 2: 0 }]);
    // La vanne sans culture n'est pas dans l'alerte.
    expect(p.alertes).toContain("Besoin 0 mm, 0 min proposé malgré des cultures (plus d'arrosage par ce programme jusqu'au prochain plan validé) : valve.t_champ.");
    expect(plan().alertes.some((a) => a.startsWith('Besoin 0 mm'))).toBe(false);
  });

  it('besoin à peine positif : plancher (pluie 8,98 mm/j → 31,5 − 31,43 = 0,07 mm → 2 min)', () => {
    const v = vanne(plan({ meteo: meteo(() => ({ pluie_mm: 8.98 })) }), 'valve.t_champ');
    expect(v.besoin_mm).toBeCloseTo(0.07, 10);
    expect(v.duree_min).toBe(2);
  });

  it('besoin 0 mais Kc inconnu un jour : toujours pas de proposition', () => {
    const p = plan({ meteo: meteo(() => ({ pluie_mm: 10 })), kcDuJour: (d) => kcNormal(d, d === '2027-06-17' ? { 'valve.t_champ': { kc: null } } : {}) });
    expect(vanne(p, 'valve.t_champ')).toMatchObject({ situation: 'sans_proposition', raison: 'kc_inconnu', duree_min: null });
  });

  it('verger en observation : besoin publié (0,85 × 5 × 7 − 5 = 24,75 mm), aucune durée, absent des envois', () => {
    const p = plan();
    const v = vanne(p, 'valve.t_verger');
    expect(v.situation).toBe('observation');
    expect(v.besoin_mm).toBeCloseTo(24.75, 10);
    expect(v.duree_min).toBeNull();
    expect(p.observation).toEqual([{ vanne: 'valve.t_verger', besoin_mm: v.besoin_mm }]);
  });

  it('vanne absente de solem.yaml : besoin publié, pas de proposition', () => {
    const p = plan();
    expect(vanne(p, 'valve.t_seule')).toMatchObject({ situation: 'sans_proposition', raison: 'absente_de_solem', duree_min: null });
    expect(vanne(p, 'valve.t_seule').besoin_mm).toBeCloseTo(26.5, 10);
  });
});

describe('cas pièges : pas de proposition, jamais un 0 deviné', () => {
  it('Kc inconnu un seul jour', () => {
    const p = plan({ kcDuJour: (d) => kcNormal(d, d === '2027-06-17' ? { 'valve.t_champ': { kc: null } } : {}) });
    expect(vanne(p, 'valve.t_champ')).toMatchObject({ situation: 'sans_proposition', raison: 'kc_inconnu', besoin_mm: null, duree_min: null });
    expect(p.envois.find((e) => e.programme === 'Champ')?.durations).toEqual({ 1: 0 });
  });

  it('ET0 absente ou hors bornes : toutes les vannes sans proposition', () => {
    const absente = plan({ meteo: meteo((d) => (d === '2027-06-19' ? { et0_mm: null } : {})) });
    expect(absente.stations).toBe(0);
    expect(absente.envois).toEqual([]);
    expect(absente.a_proposer).toBe(false);
    expect(vanne(absente, 'valve.t_serre').raison).toBe('et0_inconnue');
    expect(vanne(plan({ meteo: meteo((d) => (d === '2027-06-19' ? { et0_mm: 15.1 } : {})) }), 'valve.t_serre').raison).toBe('et0_hors_bornes');
  });

  it('pluie prévue inconnue : plein champ sans proposition, serre inchangée, vanne sans culture toujours 0 min', () => {
    const p = plan({ meteo: meteo((d) => (d === '2027-06-15' ? { pluie_mm: null } : {})) });
    expect(vanne(p, 'valve.t_champ').raison).toBe('pluie_inconnue');
    expect(vanne(p, 'valve.t_vide')).toMatchObject({ situation: 'proposee', besoin_mm: 0, duree_min: 0 });
    expect(vanne(p, 'valve.t_serre').duree_min).toBe(10);
  });

  it('deux cultures ou paillage : le Kc de la vanne vient de l\'étape 4, rien de plus ici (Kc 1,2 → ETM 6 mm/j)', () => {
    const p = plan({ kcDuJour: (d) => kcNormal(d, { 'valve.t_champ': { kc: 1.2 } }) });
    expect(vanne(p, 'valve.t_champ').besoin_mm).toBeCloseTo(6 * 7 - 5, 10);
  });

  it('programme sans heure de départ, jours inconnus, aucun départ dans la période', () => {
    const sansHeure = plan({ solem: solem((s) => ((s.programmes as Array<Record<string, unknown>>)[0]!.departs = { heures: [], jours: 'tous' })) });
    expect(vanne(sansHeure, 'valve.t_serre').raison).toBe('programme_sans_depart');
    const inconnus = plan({ solem: solem((s) => ((s.programmes as Array<Record<string, unknown>>)[0]!.departs = { heures: ['09:00'], jours: { tous_les: 3, depuis: null } })) });
    expect(vanne(inconnus, 'valve.t_serre').raison).toBe('jours_de_depart_inconnus');
    const aucun = plan({ type: 'mercredi', date: '2027-06-16', solem: solem((s) => ((s.programmes as Array<Record<string, unknown>>)[0]!.departs = { heures: ['09:00'], jours: ['lundi'] })) });
    expect(vanne(aucun, 'valve.t_serre').raison).toBe('aucun_depart_dans_la_periode');
  });

  it('intensité inconnue (null) : pas de proposition ; sans culture certaine : 0 quand même', () => {
    const p = plan({ kcDuJour: (d) => kcNormal(d, { 'valve.t_champ': { systeme: 'inconnu' }, 'valve.t_vide': { systeme: 'inconnu' } }) });
    expect(vanne(p, 'valve.t_champ').raison).toBe('intensite_inconnue');
    expect(vanne(p, 'valve.t_vide').duree_min).toBe(0);
  });

  it('plafond : alerte « besoin non couvert » ; ETM au-delà de 8 mm/j : alerte', () => {
    const p = plan({ meteo: meteo(() => ({ et0_mm: 12, pluie_mm: 0 })), kcDuJour: (d) => kcNormal(d, { 'valve.t_champ': { kc: 1 } }) });
    // 12 × 7 = 84 mm ; 30 min × 8 mm/h × 14 / 60 = 56 mm → 28 mm non couverts.
    expect(vanne(p, 'valve.t_champ')).toMatchObject({ duree_min: 30 });
    expect(vanne(p, 'valve.t_champ').non_couvert_mm).toBeCloseTo(28, 10);
    expect(p.alertes).toContain('valve.t_champ : besoin non couvert, 28.0 mm (plafond de 30 min par départ).');
    expect(p.alertes.some((a) => a.startsWith('valve.t_champ : ETM de 12.0 mm'))).toBe(true);
  });

  it('système qui change dans la semaine : le premier, et une alerte', () => {
    const p = plan({ kcDuJour: (d) => kcNormal(d, d >= '2027-06-18' ? { 'valve.t_champ': { systeme: 'pendulaire' } } : {}) });
    expect(vanne(p, 'valve.t_champ').systeme).toBe('aspersion');
    expect(p.alertes).toContain("valve.t_champ : système d'arrosage qui change dans la semaine (aspersion, pendulaire) ; le premier est retenu.");
  });
});

describe('recalcul du mercredi (FB : 20 % et 3 mm)', () => {
  const dimanche = plan();
  const mercredi = (m: Meteo, reference: PlanSemaine | null = dimanche) => calculerPlan({
    type: 'mercredi', date: '2027-06-16', calculeLe: new Date('2027-06-16T05:00:00Z'), zones, solem: solem(), meteo: m, reference,
    kcDuJour: (d) => kcNormal(d), sources: { otf: 'faux', environnement: 'dev' },
  });

  it('même prévision : rien à proposer, plan maintenu ; durées des jours restants (10 départs)', () => {
    const p = mercredi(meteo());
    expect(p.a_proposer).toBe(false);
    expect(p.reference).toEqual({ calcule_le: dimanche.calcule_le });
    expect(p.alertes).toContain('Plan du dimanche maintenu (aucun écart au-delà des seuils).');
    const serre = vanne(p, 'valve.t_serre');
    // 5 jours × 4 mm = 20 mm ; 10 départs à 12 mm/h → 10 min.
    expect([serre.besoin_mm, serre.besoin_dimanche_mm, serre.depasse, serre.departs, serre.duree_min]).toEqual([20, 20, false, 10, 10]);
  });

  it('prévision plus chaude : serre 20 → 28 mm (+40 %, 8 mm) → à proposer ; écart sous 3 mm : non', () => {
    const p = mercredi(meteo((d) => (d >= '2027-06-16' ? { et0_mm: 7 } : {})));
    const serre = vanne(p, 'valve.t_serre');
    expect(serre.besoin_mm).toBeCloseTo(28, 10);
    expect(serre.depasse).toBe(true);
    expect(p.a_proposer).toBe(true);
    // 5 × 7 × 0,8 = 28 mm sur 10 départs à 12 mm/h → 14 min.
    expect(serre.duree_min).toBe(14);
    const faible = mercredi(meteo((d) => (d === '2027-06-17' ? { et0_mm: 7 } : {})));
    // +1,6 mm sur la serre : maintenu.
    expect(vanne(faible, 'valve.t_serre').depasse).toBe(false);
  });

  it('session 9d : station changée depuis dimanche, mêmes minutes : à proposer, jamais « maintenu »', () => {
    const ref = { ...dimanche, vannes: dimanche.vannes.map((v) => (v.vanne === 'valve.t_serre' ? { ...v, station: 9 } : v)) };
    const p = mercredi(meteo(), ref);
    expect([p.a_proposer, vanne(p, 'valve.t_serre').depasse, vanne(p, 'valve.t_champ').depasse]).toEqual([true, true, false]);
    expect(p.alertes).toContain('Station changée depuis le plan du dimanche : valve.t_serre.');
    expect(p.alertes.join()).not.toContain('maintenu');
  });

  it('pas de plan du dimanche, ou celui d\'une autre semaine, ou en erreur : rien à proposer, alerte', () => {
    for (const ref of [null, { ...dimanche, semaine: '2027-06-07' }, { ...dimanche, erreur: 'x' }]) {
      const p = mercredi(meteo((d) => (d >= '2027-06-16' ? { et0_mm: 7 } : {})), ref);
      expect(p.a_proposer).toBe(false);
      expect(p.reference).toBeNull();
      expect(vanne(p, 'valve.t_serre').besoin_dimanche_mm).toBeNull();
      expect(p.alertes).toContain('Pas de plan du dimanche pour cette semaine : écart non calculé.');
    }
  });

  it('lot 25 (ND) : vanne sans proposition le dimanche, proposée le mercredi → à proposer, et dit', () => {
    const ref = { ...dimanche, vannes: dimanche.vannes.map((v) => (v.vanne === 'valve.t_serre' ? { ...v, situation: 'sans_proposition' as const, duree_min: null, raison: 'et0_inconnue' as const } : v)) };
    const p = mercredi(meteo(), ref);
    expect(vanne(p, 'valve.t_serre').depasse).toBe(true);
    expect(vanne(p, 'valve.t_champ').depasse).toBe(false);
    expect(p.a_proposer).toBe(true);
    expect(p.alertes).toContain('Proposée ce mercredi, pas dans le plan du dimanche : valve.t_serre.');
    expect(p.alertes.some((a) => a.startsWith('Écart au plan du dimanche') || a.startsWith('Plan du dimanche maintenu'))).toBe(false);
  });
});

// ---------- lot 24 (session 7) : besoin version 2, avec le bilan du sol ----------

/** Un bilan du sol inventé (RU 80, RAW 40, cible 20 mm : jardin ; verger 160/80/40). */
function bilanFaux(date: string, manques: Record<string, number | null>, plus: Partial<BilanSol> = {}, soir = addDaysToDateKey(date, -1)): BilanSol {
  return {
    date_du_calcul: date, calcule_le: `${date}T16:00:00.000Z`, debut_suivi: '2027-06-01', relus: null, historique: null, source_meteo: 'faux',
    methode: 'moteur-hydrique-commun 0.3.0, jeu OTF', alertes: [], erreur: null,
    vannes: zones.vannes.map((v) => {
      const ru = v.type === 'verger' ? 160 : 80;
      const m = v.entite in manques ? manques[v.entite]! : 20;
      return {
        vanne: v.entite, type: v.type, manque_mm: m, remplissage_pct: m === null ? null : 100 * (1 - m / ru), soir_du: m === null ? null : soir,
        ru_mm: ru, raw_mm: ru / 2, cible_mm: ru / 4, source_pluie: null, jours_inconnus: m === null ? 1 : 0,
        raison_inconnu: m === null ? { code: 'apport_inconnu' as const, texte: 'arrosage inconnu', date: '2027-06-10', detail: 'HA_JETON est vide' } : null,
        hypothese_depart: '', drainage_7j_mm: null, eau_perdue_7j_mm: null, arrosage_7j_mm: null, pluie_7j_mm: null, etm_7j_mm: null, jours: [], erreur: null,
      };
    }),
    ...plus,
  };
}

describe('besoin version 2 (lot 24, session 7 : avec le bilan du sol)', () => {
  it('formules : besoin = max(0 ; Dr + Σ ETM − Σ pluie utile − cible) ; arrosages proposés à chaque départ', () => {
    // Exemple de PROPOSITION-6 § 3.2 : 20 + 31,5 − 5 − 20 = 26,5 mm.
    expect(besoinBilan(20, 20, SEMAINE.map(() => ({ etm_mm: 4.5, pluie_utile_mm: 5 / 7 })))).toBeCloseTo(26.5, 10);
    expect(besoinBilan(5, 20, [{ etm_mm: 2, pluie_utile_mm: 0 }])).toBe(0);
    expect(besoinBilan(5, 20, [{ etm_mm: null, pluie_utile_mm: 0 }])).toBeNull();
    const a = arrosagesProposes({ heures: ['09:00', '12:00'], jours: ['lundi'] }, SEMAINE, 15, 8);
    expect(a).toEqual([
      { debut: '2027-06-14T07:00:00.000Z', fin: '2027-06-14T07:15:00.000Z', mm: 2, nature: 'proposed' },
      { debut: '2027-06-14T10:00:00.000Z', fin: '2027-06-14T10:15:00.000Z', mm: 2, nature: 'proposed' },
    ]);
    expect(arrosagesProposes({ heures: ['09:00'], jours: 'tous' }, SEMAINE, 0, 8)).toEqual([]);
  });

  it('exemple § 3.2 : manque 15,5 mm samedi soir + dimanche (ETM 4,5) = 20 mm au départ → 26,5 mm, 14 min ; vérification', () => {
    const p = plan({ bilan: bilanFaux('2027-06-13', { 'valve.t_champ': 15.5 }) });
    expect(p.methode).toBe('bilan');
    const v = vanne(p, 'valve.t_champ');
    expect(v.methode).toBe('bilan');
    expect(v.manque_depart_mm).toBeCloseTo(20, 10);
    expect(v.remplissage_depart_pct).toBeCloseTo(75, 10);
    expect(v.besoin_mm).toBeCloseTo(26.5, 10);
    expect(v.besoin_brut_mm).toBeCloseTo(26.5, 10);
    expect([v.situation, v.duree_min, v.cible_mm, v.raw_mm]).toEqual(['proposee', 14, 20, 40]);
    // 14 départs × 14 min × 8 mm/h = 26,13 mm : manque prévu 20,77 ; 21,53 ; 19,3 ; 20,07 ; 18,83 ; 19,6 ; 20,37 mm.
    const prevus = [20.767, 21.533, 19.3, 20.067, 18.833, 19.6, 20.367];
    v.manque_prevu_mm!.forEach((m, i) => expect(m).toBeCloseTo(prevus[i]!, 2));
    expect(v.manque_max_prevu_mm).toBeCloseTo(21.533, 2);
    expect([v.jours_au_dela_raw, v.drainage_prevu_mm, v.plan_juste]).toEqual([[], 0, false]);
    const envoi = p.envois.find((x) => x.programme === 'Champ')!;
    expect(envoi.remplissages_pct).toEqual({ 1: 75, 2: 75 });
    expect(envoi.manques_mm).toEqual({ 1: 20, 2: 20 });
  });

  it('serre en décembre : sol au-dessus de la cible → besoin 0, 0 min, dit en alerte ; version 1 donnée à côté', () => {
    // ET0 0,5 mm/j × 0,8 × Kc 1 = 0,4 mm/j ; manque 5 → 5,4 au départ ; 5,4 + 2,8 − 20 < 0.
    const p = plan({ meteo: meteo(() => ({ et0_mm: 0.5 })), bilan: bilanFaux('2027-06-13', { 'valve.t_serre': 5 }) });
    const v = vanne(p, 'valve.t_serre');
    expect(v.manque_depart_mm).toBeCloseTo(5.4, 10);
    expect([v.situation, v.besoin_mm, v.duree_min]).toEqual(['proposee', 0, 0]);
    expect(v.besoin_brut_mm).toBeCloseTo(2.8, 10);
    expect(p.alertes.some((a) => a.includes('0 min proposé malgré des cultures') && a.includes('valve.t_serre'))).toBe(true);
  });

  it('manque de départ inconnu : pas de proposition (manque_inconnu), la version 1 pour information ; « aucune culture » reste à 0', () => {
    const p = plan({ bilan: bilanFaux('2027-06-13', { 'valve.t_champ': null }) });
    const v = vanne(p, 'valve.t_champ');
    expect([v.situation, v.raison, v.besoin_mm, v.duree_min]).toEqual(['sans_proposition', 'manque_inconnu', null, null]);
    expect(v.besoin_brut_mm).toBeCloseTo(26.5, 10);
    expect(v.raison_manque).toBe('manque inconnu : arrosage inconnu le 2027-06-10 (HA_JETON est vide)');
    expect(p.envois.find((x) => x.programme === 'Champ')!.durations).toEqual({ 1: 0 });
    expect(p.sans_proposition).toContainEqual({ vanne: 'valve.t_champ', raison: 'manque_inconnu' });
  });

  it('bilan en erreur, d\'un autre jour ou absent (null) : aucune vanne cultivée proposée, la raison dite', () => {
    const enErreur = plan({ bilan: { ...bilanFaux('2027-06-13', {}), erreur: 'config/sol.yaml manque' } });
    expect(vanne(enErreur, 'valve.t_serre')).toMatchObject({ situation: 'sans_proposition', raison: 'manque_inconnu', raison_manque: 'bilan du sol en erreur : config/sol.yaml manque' });
    expect(vanne(enErreur, 'valve.t_verger')).toMatchObject({ situation: 'observation', besoin_mm: null, raison: 'manque_inconnu' });
    expect(vanne(enErreur, 'valve.t_vide')).toMatchObject({ situation: 'proposee', duree_min: 0 });
    expect(vanne(plan({ bilan: bilanFaux('2027-06-06', {}) }), 'valve.t_champ').raison_manque).toBe("bilan du sol d'un autre jour (2027-06-06)");
    const sansBilan = plan({ bilan: null });
    expect([sansBilan.methode, vanne(sansBilan, 'valve.t_champ').raison_manque]).toEqual(['bilan', 'bilan du sol non calculé']);
    // Sans bilan donné du tout : version 1, comme avant.
    expect([plan().methode, vanne(plan(), 'valve.t_champ').methode]).toEqual(['brut', 'brut']);
  });

  it('Kc inconnu un jour de la semaine : la raison du jour l\'emporte sur le manque', () => {
    const p = plan({ bilan: bilanFaux('2027-06-13', {}), kcDuJour: (d) => kcNormal(d, d === '2027-06-17' ? { 'valve.t_champ': { kc: null } } : {}) });
    expect(vanne(p, 'valve.t_champ')).toMatchObject({ situation: 'sans_proposition', raison: 'kc_inconnu', besoin_mm: null });
  });

  it('plan juste : plafond de 10 min, manque prévu au-delà de la RAW → alerte, le plan ne change pas tout seul', () => {
    const p = plan({
      bilan: bilanFaux('2027-06-13', { 'valve.t_champ': 35.5 }),
      solem: solem((s) => { ((s.programmes as Array<Record<string, unknown>>)[1]!).minutes_max = 10; }),
    });
    const v = vanne(p, 'valve.t_champ');
    // 40 + 31,5 − 5 − 20 = 46,5 mm → 25 min, plafonné à 10 (18,7 mm apportés).
    expect(v.besoin_mm).toBeCloseTo(46.5, 10);
    expect([v.duree_min, v.plan_juste]).toEqual([10, true]);
    expect(v.jours_au_dela_raw!.length).toBeGreaterThan(0);
    expect(v.jours_au_dela_raw![0]).toBe('2027-06-14');
    expect(p.alertes.some((a) => a.startsWith('valve.t_champ : plan juste, manque prévu au-delà de la RAW (40 mm) le 2027-06-14'))).toBe(true);
  });

  it('suivi qui commence aujourd\'hui : sol plein ce matin, le dimanche projeté (4,5 mm) → besoin 11 mm', () => {
    const p = plan({ bilan: bilanFaux('2027-06-13', { 'valve.t_champ': 0 }, {}, '2027-06-13') });
    const v = vanne(p, 'valve.t_champ');
    expect(v.manque_depart_mm).toBeCloseTo(4.5, 10);
    expect(v.besoin_mm).toBeCloseTo(11, 10);
  });

  it('mercredi : manque de mardi soir, aucun jour projeté ; comparé à ce que les durées du dimanche apportent', () => {
    const dimanche = plan({ bilan: bilanFaux('2027-06-13', { 'valve.t_champ': 15.5 }) });
    const mercredi = (manque: number) => plan({ type: 'mercredi', date: '2027-06-16', calculeLe: new Date('2027-06-16T05:00:00Z'), reference: dimanche, bilan: bilanFaux('2027-06-16', { 'valve.t_champ': manque }) });
    // Dimanche : 14 min × 8 mm/h × 10 départs (mercredi → dimanche) / 60 = 18,67 mm.
    // Mercredi : X + 22,5 − 5 − 20 = X − 2,5.
    const proche = vanne(mercredi(21.17), 'valve.t_champ');
    expect(proche.manque_depart_mm).toBe(21.17);
    expect(proche.besoin_mm).toBeCloseTo(18.67, 10);
    expect(proche.besoin_dimanche_mm).toBeCloseTo(18.667, 2);
    expect([proche.depasse, mercredi(21.17).a_proposer]).toEqual([false, false]);
    const loin = mercredi(30);
    expect(vanne(loin, 'valve.t_champ').besoin_mm).toBeCloseTo(27.5, 10);
    expect([vanne(loin, 'valve.t_champ').depasse, loin.a_proposer]).toEqual([true, true]);
  });

  it('relecture : jour projeté inconnu (ET0 du dimanche manquante) ou plus d\'un jour sans arrosage connu → manque inconnu', () => {
    const inconnu = plan({ meteo: meteo((d) => (d === '2027-06-13' ? { et0_mm: null } : {})), bilan: bilanFaux('2027-06-13', {}) });
    expect(vanne(inconnu, 'valve.t_champ')).toMatchObject({ situation: 'sans_proposition', raison: 'manque_inconnu', manque_depart_mm: null });
    expect(vanne(inconnu, 'valve.t_champ').raison_manque).toMatch(/^manque inconnu le 2027-06-13/);
    // Bouton un jeudi pour la semaine suivante : bilan de mercredi soir, 4 jours (jeudi → dimanche) sans arrosage.
    const jeudi = plan({ date: '2027-06-10', calculeLe: new Date('2027-06-10T10:00:00Z'), bilan: bilanFaux('2027-06-10', {}) });
    expect(vanne(jeudi, 'valve.t_champ')).toMatchObject({ situation: 'sans_proposition', raison: 'manque_inconnu', raison_manque: '4 jours sans arrosage connu avant la période (bilan trop ancien pour cette période)' });
  });

  it('messages : méthode, manque de départ, vérification dans les attributs de la vanne', () => {
    const p = plan({ bilan: bilanFaux('2027-06-13', { 'valve.t_champ': 15.5 }) });
    const m = messagesPlan(lireEnvironnement('dev'), p).etats.find((x) => x.sujet.includes('t_champ'))!;
    const c = JSON.parse(m.charge) as Record<string, unknown>;
    expect(c).toMatchObject({ methode: 'bilan', besoin_mm: 26.5, besoin_brut_mm: 26.5, manque_depart_mm: 20, remplissage_depart_pct: 75, cible_mm: 20, raw_mm: 40, manque_max_prevu_mm: 21.5, jours_au_dela_raw: [], plan_juste: false, drainage_prevu_mm: 0 });
  });
});

describe('météo de la période (lot 21, IA)', () => {
  it('dimanche : ET0 5 × 7 = 35 mm, pluie 6 + 4 = 10 mm, utile 10 × 0,5 = 5 mm ; mercredi : 5 jours, ET0 25 mm', () => {
    const attendu = { et0_mm: expect.closeTo(35, 10), pluie_mm: expect.closeTo(10, 10), pluie_utile_mm: expect.closeTo(5, 10) };
    expect(plan().meteo).toEqual(attendu);
    expect(plan({ type: 'mercredi', date: '2027-06-16' }).meteo).toEqual({ ...attendu, et0_mm: expect.closeTo(25, 10) });
  });

  it('un jour inconnu, ou une ET0 hors bornes : somme inconnue (null), jamais une somme partielle', () => {
    const un = (m: object) => plan({ meteo: meteo((d) => (d === '2027-06-17' ? m : {})) }).meteo;
    expect(un({ et0_mm: null })).toMatchObject({ et0_mm: null, pluie_mm: 10 });
    expect(un({ et0_mm: 40 })).toMatchObject({ et0_mm: null });
    expect(un({ pluie_mm: null })).toMatchObject({ et0_mm: 35, pluie_mm: null, pluie_utile_mm: null });
  });

  it('besoins_mm : mêmes stations que durations ; un Kc inconnu n\'est ni dans l\'un ni dans l\'autre', () => {
    const p = plan({ kcDuJour: (d) => kcNormal(d, { 'valve.t_champ': { kc: null } }) });
    for (const e of p.envois) expect(Object.keys(e.besoins_mm)).toEqual(Object.keys(e.durations));
    expect(p.envois[1]!.besoins_mm).toEqual({ 1: 0 });
  });

  it('publié arrondi au dixième ; plan en erreur : météo null', () => {
    const p = plan({ meteo: meteo(() => ({ et0_mm: 1.234, pluie_mm: 0.55 })) });
    const c = JSON.parse(messagesPlan(lireEnvironnement('dev'), p).etats.at(-1)!.charge) as PlanSemaine;
    // 1,234 × 7 = 8,638 ; 0,55 × 7 = 3,85, utile 1,925 ; serre : 8,638 × 0,8 = 6,91.
    expect(c.meteo).toEqual({ et0_mm: 8.6, pluie_mm: 3.9, pluie_utile_mm: 1.9 });
    expect(c.envois[0]!.besoins_mm).toEqual({ 1: 6.9 });
    expect(planEnErreur('dimanche', '2027-06-13', DIMANCHE_18H, 'x', { environnement: 'dev' }).meteo).toBeNull();
  });

  it('nom lisible du programmateur', () => {
    expect([nomLisible('switch.exemple_nord_arrosage_active'), nomLisible('switch.exemple_9_arrosage_active')]).toEqual(['Exemple Nord', 'Exemple 9']);
  });
});

describe('messages MQTT du plan', () => {
  const env = lireEnvironnement('dev');
  const m = messagesPlan(env, plan());

  it('seulement des sujets du pont, retenus ; plan_semaine en dernier, sans le détail des vannes', () => {
    expect([...m.discovery, ...m.etats].every((x) => sujetPermis(env, x.sujet))).toBe(true);
    expect(m.etats.every((x) => x.retain)).toBe(true);
    const commun = m.etats.at(-1)!;
    expect(commun.sujet).toBe('pont-otf-dev/plan_semaine');
    const charge = JSON.parse(commun.charge) as Record<string, unknown>;
    expect(charge).toMatchObject({ type: 'dimanche', semaine: '2027-06-14', stations: 3, a_proposer: true, methode: 'brut', vannes: 5, erreur: null });
    expect((charge.envois as Array<{ durations: unknown }>)[1]!.durations).toEqual({ 1: 0, 2: 14 });
  });

  it('par vanne : besoin (mm) et durée (min), inconnu = null ; capteurs indisponibles après 5 jours', () => {
    const champ = JSON.parse(m.etats.find((x) => x.sujet === 'pont-otf-dev/plan/t_champ')!.charge) as Record<string, unknown>;
    expect([champ.besoin_mm, champ.duree_min, champ.situation, champ.station, champ.calcule_le]).toEqual([26.5, 14, 'proposee', 2, DIMANCHE_18H.toISOString()]);
    expect(champ.etm_mm).toEqual([4.5, 4.5, 4.5, 4.5, 4.5, 4.5, 4.5]);
    const verger = JSON.parse(m.etats.find((x) => x.sujet === 'pont-otf-dev/plan/t_verger')!.charge) as Record<string, unknown>;
    expect(verger.duree_min).toBeNull();
    const config = JSON.parse(m.discovery.find((x) => x.sujet.endsWith('/t_champ_duree_proposee/config'))!.charge) as Record<string, unknown>;
    expect([config.unit_of_measurement, config.expire_after, config.state_topic]).toEqual(['min', EXPIRE_PLAN_S, 'pont-otf-dev/plan/t_champ']);
    expect(m.discovery).toHaveLength(1 + 5 * 2);
  });
});

// ---------- préparation : fichiers, sources, erreurs ----------

describe('preparerPlan sur le faux plan (dev)', () => {
  it('dimanche 13/06/2027 : chiffres de la serre, 0 min pour la vanne sans culture, verger en observation', async () => {
    const d = racine();
    const p = await preparerPlan({ racine: d, env: ENV_DEV, type: 'dimanche', date: '2027-06-13', maintenant: DIMANCHE_18H, lecture: 'charger' });
    expect(p.erreur).toBeNull();
    const serre = vanne(p, 'valve.exemple_serre_1');
    // Kc du 15/06 vérifié à la main à l'étape 4 : 0,747 → ETM = 5 × 0,8 × 0,747 = 2,99 mm.
    expect(serre.jours[1]!.etm_mm).toBeCloseTo(5 * 0.8 * 0.7468, 2);
    const somme = serre.jours.reduce((s, j) => s + j.etm_mm!, 0);
    expect(serre.besoin_mm).toBeCloseTo(somme, 10);
    expect(serre.duree_min).toBe(Math.round((somme / (14 * 14)) * 60));
    expect(vanne(p, 'valve.exemple_champ_1').raison).toBe('kc_inconnu');
    expect(vanne(p, 'valve.exemple_champ_2')).toMatchObject({ duree_min: 0, departs: 4 });
    expect(vanne(p, 'valve.exemple_verger_1').besoin_mm).toBeCloseTo(0.7 * 5 * 7 - 5, 10);
  });

  it('erreurs claires, aucun envoi : solem.yaml invalide, coordonnées absentes, prod avec météo fausse, --date avec météo vraie', async () => {
    const d = racine();
    writeFileSync(path.join(d, 'config', 'solem.exemple.yaml'), 'programmes: []\n');
    const invalide = await preparerPlan({ racine: d, env: ENV_DEV, type: 'dimanche', date: '2027-06-13', lecture: 'charger' });
    expect(invalide).toMatchObject({ stations: null, envois: [], a_proposer: false });
    expect(invalide.erreur).toContain('config/solem.exemple.yaml a 2 erreur(s)');
    expect(invalide.vannes.map((v) => v.raison)).toEqual(['plan_en_erreur', 'plan_en_erreur', 'plan_en_erreur', 'plan_en_erreur']);
    expect(invalide.erreur).not.toContain(d);

    const e = racine();
    let appels = 0;
    const fetchMeteo: RequeteMeteo = async () => (appels++, { ok: true, status: 200, json: async () => ({}) });
    const sansCoord = await preparerPlan({ racine: e, env: { ...ENV_DEV, SOURCE_METEO: 'vrai' }, type: 'dimanche', lecture: 'charger', fetchMeteo });
    expect(sansCoord.erreur).toContain('METEO_LATITUDE ou METEO_LONGITUDE est vide');
    expect(appels).toBe(0);
    const prod = await preparerPlan({ racine: e, env: { ...ENV_DEV, PONT_ENV: 'prod', SOURCE_OTF: 'vrai' }, type: 'dimanche', lecture: 'cache' });
    expect(prod.erreur).toContain('SOURCE_METEO à « faux »');
    const date = await preparerPlan({ racine: e, env: { ...ENV_DEV, SOURCE_METEO: 'vrai' }, type: 'dimanche', date: '2027-06-13', lecture: 'charger' });
    expect(date.erreur).toContain('--date');
  });

  it('boucle (lecture « cache ») : sans plan OTF gardé, aucun appel à OTF, erreur dite', async () => {
    const d = racine();
    const p = await preparerPlan({ racine: d, env: ENV_DEV, type: 'dimanche', lecture: 'cache' });
    expect(p.erreur).toContain('Aucun plan OTF gardé');
    expect(existsSync(path.join(d, 'donnees', 'plan-otf-faux.json'))).toBe(false);
  });

  it('mercredi : relit le plan du dimanche de donnees/ s\'il vient des mêmes sources', async () => {
    const d = racine();
    const dim = await preparerPlan({ racine: d, env: ENV_DEV, type: 'dimanche', date: '2027-06-13', lecture: 'charger' });
    expect(ecrirePlan(d, dim)).toBe(true);
    const mer = await preparerPlan({ racine: d, env: ENV_DEV, type: 'mercredi', date: '2027-06-16', lecture: 'charger' });
    expect(mer.reference).toEqual({ calcule_le: dim.calcule_le });
    expect(mer.a_proposer).toBe(false); // même faux fichier météo : aucun écart
    // Un plan du dimanche d'une autre source ne compte pas.
    writeFileSync(fichierPlan(d, 'dimanche'), JSON.stringify({ ...dim, source_meteo: 'vrai' }));
    expect((await preparerPlan({ racine: d, env: ENV_DEV, type: 'mercredi', date: '2027-06-16', lecture: 'charger' })).reference).toBeNull();
  });
});

describe('npm run plan', () => {
  it('--a-blanc : aucune connexion, rien écrit dans donnees/ ; sans --a-blanc : envoi au faux broker, plan-dimanche.json', async () => {
    const d = racine();
    const broker = await demarrerFauxBroker();
    const lignes: string[] = [];
    const appel = (args: string[], env: Record<string, string> = {}) => ({ racine: d, env: { ...ENV_DEV, MQTT_URL: broker.url, ...env }, args, ecrire: (l: string) => lignes.push(l) });
    expect(await commandePlan(appel(['--a-blanc', '--date=2027-06-13']), { delaiMs: 0 })).toBe(0);
    expect(broker.connexions).toHaveLength(0);
    expect(existsSync(fichierPlan(d, 'dimanche'))).toBe(false);
    expect(lignes.join('\n')).toContain('valve.exemple_champ_2 : besoin 0 mm → 0 min par départ');
    // Lot 24 : le bilan relu d'abord (faux historique), le plan en version 2 ; une vanne au manque inconnu sans proposition.
    expect(lignes[0]).toMatch(/^Bilan du sol \(relu du 2027-06-06 au 2027-06-12/);
    expect(lignes.join('\n')).toContain('météo faux, avec le bilan du sol)');
    expect(lignes.join('\n')).toMatch(/valve\.exemple_serre_1 : besoin 12\.9 mm \[bilan : manque de départ [\d.]+ mm, sol \d+ %, cible 11 mm ; version 1 : [\d.]+ mm\] → 4 min/);
    expect(await commandePlan(appel(['--date=2027-06-13']), { delaiMs: 0 })).toBe(0);
    expect(JSON.parse(readFileSync(fichierPlan(d, 'dimanche'), 'utf8')).semaine).toBe('2027-06-14');
    expect(JSON.parse(broker.retenus.get('pont-otf-dev/plan_semaine')!).stations).toBe(2);
    expect(broker.recus.every((m) => sujetPermis(lireEnvironnement('dev'), m.sujet))).toBe(true);
    // --date en prod : refusé, plan en erreur, code 1.
    lignes.length = 0;
    expect(await commandePlan(appel(['--a-blanc', '--date=2027-06-13'], { PONT_ENV: 'prod', SOURCE_OTF: 'vrai', SOURCE_METEO: 'vrai' }))).toBe(1);
    await broker.fermer();
  });
});

// ---------- boucle : dimanche 18 h, mercredi 7 h ----------

describe('boucle : calcul du plan le dimanche à 18 h et le mercredi à 7 h (heure de Paris)', () => {
  const suivant = (iso: string) => prochainCalculPlan(new Date(iso)).toISOString();

  it('été (UTC+2), hiver (UTC+1), jamais deux fois le même rendez-vous', () => {
    expect(suivant('2027-06-15T10:00:00Z')).toBe('2027-06-16T05:00:00.000Z'); // mercredi 7 h
    expect(suivant('2027-06-16T05:00:00Z')).toBe('2027-06-20T16:00:00.000Z'); // dimanche 18 h
    expect(suivant('2027-06-20T16:00:00Z')).toBe('2027-06-23T05:00:00.000Z');
    expect(suivant('2027-01-10T12:00:00Z')).toBe('2027-01-10T17:00:00.000Z');
    expect(suivant('2027-01-12T12:00:00Z')).toBe('2027-01-13T06:00:00.000Z');
  });

  it('tâche « dimanche » partie en retard le lundi (PC en veille) : vise quand même la semaine du rendez-vous', async () => {
    const d = racine();
    const broker = await demarrerFauxBroker();
    let t = Date.parse('2027-06-13T15:00:00Z');
    let n = 0;
    // Le passage de démarrage garde le plan OTF ; le rendez-vous de 18 h « s'exécute » le lundi 9 h.
    await commandePont(
      { racine: d, args: ['--surveiller'], ecrire: () => {}, env: { ...ENV_DEV, MQTT_URL: broker.url } },
      { delaiMs: 0, horloge: { maintenant: () => t, dormir: async (ms) => { t += ms; if (t === DIMANCHE_18H.getTime()) t = Date.parse('2027-06-14T07:00:00Z'); } }, continuer: () => n++ < 2 },
    );
    const p = JSON.parse(readFileSync(fichierPlan(d, 'dimanche'), 'utf8')) as PlanSemaine;
    expect([p.type, p.semaine, p.date_du_calcul]).toEqual(['dimanche', '2027-06-14', '2027-06-13']);
    await broker.fermer();
  });

  it('le type suit le jour à Paris', () => {
    expect(typeDuCalcul(new Date('2027-06-16T05:00:00Z'))).toBe('mercredi');
    expect(typeDuCalcul(new Date('2027-06-20T16:00:00Z'))).toBe('dimanche');
  });

  it('surveiller : passage, puis le rendez-vous le plus proche ; un échec du plan n\'arrête pas la boucle', async () => {
    let t = Date.parse('2027-06-15T10:00:00Z');
    const faits: string[] = [];
    const lignes: string[] = [];
    await surveiller(
      async () => void faits.push(`passage ${new Date(t).toISOString()}`),
      (l) => lignes.push(l),
      { maintenant: () => t, dormir: async (ms) => void (t += ms) },
      () => faits.length < 4,
      [{ nom: 'Calcul du plan', prochain: prochainCalculPlan, lancer: async (i) => { faits.push(`plan ${i.toISOString()}`); throw new Error('météo absente'); } }],
    );
    expect(faits).toEqual(['passage 2027-06-15T10:00:00.000Z', 'passage 2027-06-16T00:30:00.000Z', 'plan 2027-06-16T05:00:00.000Z', 'passage 2027-06-17T00:30:00.000Z']);
    expect(lignes).toContain('Calcul du plan échoué : météo absente');
    expect(lignes.some((l) => l.startsWith('Prochain calcul du plan : '))).toBe(true);
  });

  it('npm run surveiller en dev : passage au démarrage, plan du dimanche à 18 h depuis le plan OTF gardé, envoyé', async () => {
    const d = racine();
    const broker = await demarrerFauxBroker();
    let t = Date.parse('2027-06-13T15:00:00Z'); // dimanche 17 h à Paris
    let n = 0;
    const lignes: string[] = [];
    await commandePont(
      { racine: d, args: ['--surveiller'], ecrire: (l) => lignes.push(l), env: { ...ENV_DEV, MQTT_URL: broker.url } },
      { delaiMs: 0, horloge: { maintenant: () => t, dormir: async (ms) => void (t += ms) }, continuer: () => n++ < 2 },
    );
    expect(lignes).toContain('Prochain calcul du plan : 13/06/2027 18:00:00 (heure de Paris).');
    const p = JSON.parse(readFileSync(fichierPlan(d, 'dimanche'), 'utf8')) as PlanSemaine;
    expect([p.type, p.semaine, p.calcule_le, p.erreur]).toEqual(['dimanche', '2027-06-14', '2027-06-13T16:00:00.000Z', null]);
    expect(JSON.parse(broker.retenus.get('pont-otf-dev/plan_semaine')!).stations).toBe(2);
    // Lot 23 : le dimanche, le bilan du sol part avec le plan (faux historique, faux journal).
    expect(lignes.some((l) => l.startsWith('Plan et bilan du sol envoyés : '))).toBe(true);
    expect(JSON.parse(broker.retenus.get('pont-otf-dev/bilan/exemple_serre_1')!).manque_mm).not.toBeNull();
    await broker.fermer();
  });

  it('lot 24 : le mercredi à 7 h aussi, le bilan du sol relu avant le plan (besoin version 2)', async () => {
    const d = racine();
    const broker = await demarrerFauxBroker();
    let t = Date.parse('2027-06-16T04:00:00Z'); // mercredi 6 h à Paris
    let n = 0;
    const lignes: string[] = [];
    await commandePont(
      { racine: d, args: ['--surveiller'], ecrire: (l) => lignes.push(l), env: { ...ENV_DEV, MQTT_URL: broker.url } },
      { delaiMs: 0, horloge: { maintenant: () => t, dormir: async (ms) => void (t += ms) }, continuer: () => n++ < 2 },
    );
    expect(lignes).toContain('Prochain calcul du plan : 16/06/2027 07:00:00 (heure de Paris).');
    expect(lignes.some((l) => l.startsWith('Plan et bilan du sol envoyés : '))).toBe(true);
    expect(lignes.some((l) => l.startsWith('Bilan du sol (relu du 2027-06-09 au 2027-06-15'))).toBe(true);
    expect([...broker.retenus.keys()].some((s) => s.startsWith('pont-otf-dev/bilan/'))).toBe(true);
    expect(existsSync(path.join(d, 'donnees', 'bilan'))).toBe(true);
    const plan = JSON.parse(readFileSync(fichierPlan(d, 'mercredi'), 'utf8')) as PlanSemaine;
    expect(plan.methode).toBe('bilan');
    await broker.fermer();
  });
});

describe('lot 26 (GE) : heures de départ enchaînées dans le plan', () => {
  const enchaine = () => solem((s) => {
    s.enchainement = {
      ordre: [{ interrupteur: 'switch.t_serre_arrosage_active', programme: 'Serre' }, { interrupteur: 'switch.t_champ_arrosage_active', programme: 'Champ' }],
      exclus: [{ interrupteur: 'switch.t_champ_arrosage_active', programme: 'Verger' }],
      marge_min: 2, heure_limite: '20:00',
    };
  });

  it('Serre 10 min puis Champ 0 + 14 min, deux vagues (09:00 et 13:00) : start_times dans les envois, ligne et plage publiées', () => {
    const p = plan({ solem: enchaine() });
    expect(p.envois.map((x) => [x.programme, x.durations, x.start_times])).toEqual([
      ['Serre', { 1: 10 }, ['09:00', '13:00']],
      ['Champ', { 1: 0, 2: 14 }, ['09:12', '13:12']],
    ]);
    expect(p.enchainement).toMatchObject({
      marge_min: 2, refus: null, vagues: ['09:00', '13:00'], fenetre: { debut: '08:45', fin: '13:26' },
      ligne: 'Heures : T Serre 09:00 et 13:00, T Champ 09:12 et 13:12 → fins 09:26 et 13:26',
    });
    const charge = JSON.parse(messagesPlan(lireEnvironnement('dev'), p).etats.at(-1)!.charge) as PlanSemaine;
    expect(charge.envois[1]!.start_times).toEqual(['09:12', '13:12']);
    expect(charge.enchainement!.ligne).toBe(p.enchainement!.ligne);
    expect(lignesPlan(p, false)).toContain('Enchaînement (marge 2 min) : Heures : T Serre 09:00 et 13:00, T Champ 09:12 et 13:12 → fins 09:26 et 13:26.');
  });

  it('sans bloc enchainement : start_times vides, enchainement null (comme avant la 0.5.0)', () => {
    const p = plan();
    expect(p.envois.every((x) => x.start_times.length === 0)).toBe(true);
    expect(p.enchainement).toBeNull();
  });

  it('vanne de la serre sans proposition (Kc inconnu) : chaîne arrêtée avant Serre, aucune heure, alerte', () => {
    const p = plan({ solem: enchaine(), kcDuJour: (d) => kcNormal(d, { 'valve.t_serre': { kc: null } }) });
    expect(p.envois.every((x) => x.start_times.length === 0)).toBe(true);
    expect(p.alertes).toContainEqual(expect.stringContaining('Enchaînement arrêté avant T Serre'));
  });

  it('plan en erreur : aucun enchaînement', () => {
    expect(planEnErreur('dimanche', '2027-06-13', DIMANCHE_18H, 'panne', { environnement: 'dev' }).enchainement).toBeNull();
  });
});
