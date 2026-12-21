// Lot 25, NB : période d'un recalcul (décision du maraîcher, 21/12) et plan valide jamais remplacé par un plan sans
// proposition. Faux plan, réponses météo simulées, faux broker, horloge simulée : aucun .env lu, aucun appel à OTF, à
// Open-Meteo, à HA ni à un vrai broker.
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { RequeteMeteo } from '../src/meteo/client.ts';
import { joursVises, typeDuJour, type PlanSemaine } from '../src/plan/calcul.ts';
import {
  commandePlan, ecrirePlan, fichierPlan, fichierPlanPublie, heureDuCalcul, motifSansProposition, preparerPlan, tachePlan, typeDuCalcul, type OptionsPlan,
} from '../src/plan/commande.ts';
import { lireReglagesMqtt } from '../src/publication/mqtt.ts';
import { lireEnvironnement } from '../src/publication/sujets.ts';
import { demarrerFauxBroker } from './faux-broker.ts';

const RACINE = path.join(import.meta.dirname, '..');
const dossiers: string[] = [];
afterAll(() => {
  for (const d of dossiers) rmSync(d, { recursive: true, force: true });
});

function racine(): string {
  const d = mkdtempSync(path.join(tmpdir(), 'pont-otf-recalcul-'));
  dossiers.push(d);
  cpSync(path.join(RACINE, 'exemples'), path.join(d, 'exemples'), { recursive: true });
  cpSync(path.join(RACINE, 'config'), path.join(d, 'config'), { recursive: true, filter: (f) => !f.endsWith('.yaml') || f.endsWith('.exemple.yaml') });
  return d;
}
// Coordonnées inventées (0, 0) : elles ne servent qu'à fabriquer l'adresse, jamais appelée (réseau simulé).
const ENV = { PONT_ENV: 'dev', SOURCE_OTF: 'faux', SOURCE_METEO: 'faux', OTF_SAISON: '2027', METEO_LATITUDE: '0', METEO_LONGITUDE: '0' };
const dev = lireEnvironnement('dev');
/** Heure de Paris en été (UTC+2) → instant. */
const paris = (jour: string, heure: string) => new Date(Date.parse(`${jour}T${heure}:00Z`) - 2 * 3_600_000);
const FORECAST = JSON.parse(readFileSync(path.join(RACINE, 'exemples', 'meteo-faux', 'forecast.json'), 'utf8')) as { daily: { time: string[]; et0_fao_evapotranspiration: Array<number | null> } };

/** Réponse météo simulée : 200 avec le faux fichier, ET0 effacée à partir d'un jour (prévision trop courte), ou un code. */
function meteo(r: { et0JusquAu?: string } | number = {}): RequeteMeteo {
  return async () => {
    if (typeof r === 'number') return { ok: false, status: r, json: async () => ({}), headers: { get: () => null } };
    const json = structuredClone(FORECAST);
    if (r.et0JusquAu) json.daily.et0_fao_evapotranspiration = json.daily.time.map((d, i) => (d <= r.et0JusquAu! ? FORECAST.daily.et0_fao_evapotranspiration[i]! : null));
    return { ok: true, status: 200, json: async () => json, headers: { get: () => null } };
  };
}

describe('lot 25 : type et période d\'un calcul selon le jour', () => {
  it('dimanche → semaine suivante ; mercredi → mercredi ; lundi, mardi, jeudi, vendredi, samedi → recalcul', () => {
    expect(['2027-06-13', '2027-06-14', '2027-06-15', '2027-06-16', '2027-06-17', '2027-06-18', '2027-06-19'].map(typeDuJour))
      .toEqual(['dimanche', 'recalcul', 'recalcul', 'mercredi', 'recalcul', 'recalcul', 'recalcul']);
    // Dimanche après minuit = lundi : la semaine en cours. Dimanche 00 h 30 : déjà dimanche, la semaine suivante.
    expect(typeDuCalcul(paris('2027-06-14', '00:05'))).toBe('recalcul');
    expect(typeDuCalcul(paris('2027-06-13', '00:30'))).toBe('dimanche');
    // Samedi 23 h 59 : encore samedi.
    expect(typeDuCalcul(paris('2027-06-19', '23:59'))).toBe('recalcul');
    // Hiver (UTC+1) : lundi 00 h 30 à Paris = dimanche 23 h 30 UTC.
    expect(typeDuCalcul(new Date('2027-01-10T23:30:00Z'))).toBe('recalcul');
  });

  it('jours visés : recalcul du jour au dimanche de la semaine en cours, ou du lendemain ; jamais au-delà du dimanche', () => {
    expect(joursVises('recalcul', '2027-06-14')).toEqual({ semaine: '2027-06-14', jours: ['2027-06-14', '2027-06-15', '2027-06-16', '2027-06-17', '2027-06-18', '2027-06-19', '2027-06-20'] });
    expect(joursVises('recalcul', '2027-06-15', true).jours).toEqual(['2027-06-16', '2027-06-17', '2027-06-18', '2027-06-19', '2027-06-20']);
    expect(joursVises('recalcul', '2027-06-19', true).jours).toEqual(['2027-06-20']);
    expect(joursVises('mercredi', '2027-06-20', true).jours).toEqual(['2027-06-20']);
    expect(joursVises('dimanche', '2027-06-13', true).jours[0]).toBe('2027-06-14');
  });

  it('heure du calcul : celle de Paris le jour même, 24:00 si le jour est passé, rien pour un jour à venir', () => {
    expect(heureDuCalcul('2027-06-16', paris('2027-06-16', '07:00'))).toBe('07:00');
    expect(heureDuCalcul('2027-06-16', paris('2027-06-17', '01:00'))).toBe('24:00');
    expect(heureDuCalcul('2027-06-16', paris('2027-06-15', '23:00'))).toBeNull();
  });

  // Faux plan : « Programme A » (serre) part à 09 h 00 et 13 h 00 chaque jour, « Programme B » à 09 h 30 un jour sur
  // deux depuis le 14/06, le verger (observation) le dimanche 22 h.
  const calcul = (date: string, heure: string, type = typeDuJour(date)) => preparerPlan({ racine: racine(), env: ENV, type, date, maintenant: paris(date, heure), lecture: 'charger' });

  it('lundi 01 h 00 (le cas du 21/12) : lundi → dimanche de la semaine en cours, pas la semaine suivante', async () => {
    const p = await calcul('2027-06-14', '01:00');
    expect([p.type, p.semaine, p.debut, p.fin, p.erreur]).toEqual(['recalcul', '2027-06-14', '2027-06-14', '2027-06-20', null]);
    expect(p.a_proposer).toBe(true);
    expect(p.envois.length).toBeGreaterThan(0);
  });

  it('mardi 14 h : départs du jour tous passés → du mercredi au dimanche ; les départs comptés sont ceux à venir', async () => {
    const p = await calcul('2027-06-15', '14:00');
    expect([p.type, p.debut, p.fin]).toEqual(['recalcul', '2027-06-16', '2027-06-20']);
    const serre = p.vannes.find((v) => v.programme === 'Programme A')!;
    expect(serre.departs).toBe(10); // 5 jours × 2 heures
  });

  it('mardi 10 h : le départ de 13 h 00 reste → le jour même compte, avec ce seul départ', async () => {
    const p = await calcul('2027-06-15', '10:00');
    expect([p.debut, p.fin]).toEqual(['2027-06-15', '2027-06-20']);
    expect(p.vannes.find((v) => v.programme === 'Programme A')!.departs).toBe(11); // 1 aujourd'hui + 5 × 2
  });

  it('samedi 23 h 59 : seulement le dimanche', async () => {
    const p = await calcul('2027-06-19', '23:59');
    expect([p.type, p.debut, p.fin]).toEqual(['recalcul', '2027-06-20', '2027-06-20']);
  });

  it('dimanche après minuit (lundi 00 h 05) : la semaine en cours ; dimanche 19 h : la semaine suivante', async () => {
    const lundi = await calcul('2027-06-14', '00:05');
    expect([lundi.type, lundi.debut, lundi.fin]).toEqual(['recalcul', '2027-06-14', '2027-06-20']);
    const dimanche = await calcul('2027-06-13', '19:00');
    expect([dimanche.type, dimanche.debut, dimanche.fin]).toEqual(['dimanche', '2027-06-14', '2027-06-20']);
  });

  it('motif d\'un plan sans proposition : l\'erreur, ou le nombre de vannes par raison', () => {
    const base = { erreur: null, sans_proposition: [{ vanne: 'a', raison: 'et0_inconnue' }, { vanne: 'b', raison: 'et0_inconnue' }, { vanne: 'c', raison: 'kc_inconnu' }] } as unknown as PlanSemaine;
    expect(motifSansProposition(base)).toBe('aucune station proposée (et0_inconnue : 2, kc_inconnu : 1)');
    expect(motifSansProposition({ ...base, erreur: 'Open-Meteo a répondu 503.' })).toBe('plan non calculé : Open-Meteo a répondu 503.');
  });
});

describe('lot 25 : boucle, bouton et commande', () => {
  /** Une tâche du plan (rendez-vous ou bouton) à un instant donné, sur la même racine ; rend le plan retenu par le broker. */
  async function tache(d: string, instant: Date, options: OptionsPlan = {}) {
    const broker = await demarrerFauxBroker();
    const lignes: string[] = [];
    const env = { ...ENV, MQTT_URL: broker.url };
    try {
      await tachePlan({ racine: d, env, args: [], ecrire: (l) => lignes.push(l) }, dev, lireReglagesMqtt(env), instant, {
        delaiMs: 0, fetchMeteo: meteo(), horloge: { maintenant: () => instant.getTime(), dormir: async () => {} }, ...options,
      });
    } finally {
      await broker.fermer();
    }
    const retenu = broker.retenus.get('pont-otf-dev/plan_semaine');
    return { lignes, retenu: retenu ? JSON.parse(retenu) as PlanSemaine : null };
  }
  /** Le plan OTF gardé (comme après le passage de 02 h 30), puis le plan du dimanche 18 h publié. */
  async function avecPlanDuDimanche() {
    const d = racine();
    await preparerPlan({ racine: d, env: ENV, type: 'dimanche', date: '2027-06-13', lecture: 'charger' });
    const r = await tache(d, paris('2027-06-13', '18:00'));
    expect(r.retenu).toMatchObject({ type: 'dimanche', erreur: null, origine: 'rendez_vous' });
    expect(r.lignes[0]).toContain('demandé par : rendez-vous de la boucle');
    return { d, dimanche: r.retenu! };
  }

  it('mercredi 7 h automatique : du mercredi au dimanche de la semaine en cours, comparé au plan du dimanche', async () => {
    const { d, dimanche } = await avecPlanDuDimanche();
    const r = await tache(d, paris('2027-06-16', '07:00'));
    expect(r.retenu).toMatchObject({ type: 'mercredi', semaine: '2027-06-14', debut: '2027-06-16', fin: '2027-06-20', origine: 'rendez_vous', reference: { calcule_le: dimanche.calcule_le } });
  });

  it('bouton le mercredi à 10 h : mercredi → dimanche, comparé au plan du dimanche ; à 20 h (départs passés) : jeudi → dimanche', async () => {
    const { d, dimanche } = await avecPlanDuDimanche();
    const matin = await tache(d, paris('2027-06-16', '10:00'), { bilan: true, origine: 'bouton' });
    expect(matin.retenu).toMatchObject({ type: 'mercredi', debut: '2027-06-16', fin: '2027-06-20', origine: 'bouton', reference: { calcule_le: dimanche.calcule_le } });
    const soir = await tache(d, paris('2027-06-16', '20:00'), { bilan: true, origine: 'bouton' });
    expect(soir.retenu).toMatchObject({ type: 'mercredi', debut: '2027-06-17', fin: '2027-06-20' });
    // La référence du mercredi n'est jamais remplacée par un recalcul en semaine.
    expect((JSON.parse(readFileSync(fichierPlan(d, 'dimanche'), 'utf8')) as PlanSemaine).calcule_le).toBe(dimanche.calcule_le);
  });

  it('bouton le lundi 01 h, prévision trop courte (le cas du 21/12) : la semaine en cours est calculée et proposée', async () => {
    const { d } = await avecPlanDuDimanche();
    const r = await tache(d, paris('2027-06-14', '01:00'), { bilan: true, origine: 'bouton', fetchMeteo: meteo({ et0JusquAu: '2027-06-27' }) });
    expect(r.retenu).toMatchObject({ type: 'recalcul', semaine: '2027-06-14', debut: '2027-06-14', fin: '2027-06-20', erreur: null, a_proposer: true, origine: 'bouton' });
    expect(existsSync(fichierPlan(d, 'recalcul'))).toBe(true);
  });

  it('bouton sans proposition (ET0 inconnue) : le plan valide du dimanche est gardé, republié avec le motif ; rien n\'est écrit à sa place', async () => {
    const { d, dimanche } = await avecPlanDuDimanche();
    const r = await tache(d, paris('2027-06-14', '01:00'), { bilan: true, origine: 'bouton', fetchMeteo: meteo({ et0JusquAu: '2027-06-10' }) });
    expect(r.retenu).toMatchObject({ type: 'dimanche', calcule_le: dimanche.calcule_le, envois: dimanche.envois });
    expect(r.retenu!.recalcul_sans_proposition).toMatchObject({ type: 'recalcul', debut: '2027-06-14', fin: '2027-06-20', origine: 'bouton', calcule_le: paris('2027-06-14', '01:00').toISOString() });
    expect(r.retenu!.recalcul_sans_proposition!.motif).toMatch(/^aucune station proposée \(et0_inconnue : \d+/);
    expect(r.lignes.some((l) => l.startsWith('Recalcul sans proposition (aucune station proposée') && l.endsWith('est gardé et republié.'))).toBe(true);
    expect(existsSync(fichierPlan(d, 'recalcul'))).toBe(false);
    expect((JSON.parse(readFileSync(fichierPlanPublie(d, dev), 'utf8')) as PlanSemaine).calcule_le).toBe(dimanche.calcule_le);
  });

  it('bouton avec Open-Meteo en panne : plan valide gardé ; le rendez-vous du mercredi 7 h, lui, publie son erreur (HA l\'attend)', async () => {
    const { d, dimanche } = await avecPlanDuDimanche();
    const bouton = await tache(d, paris('2027-06-15', '10:00'), { origine: 'bouton', fetchMeteo: meteo(503) });
    expect(bouton.retenu).toMatchObject({ calcule_le: dimanche.calcule_le, recalcul_sans_proposition: { motif: 'plan non calculé : Open-Meteo a répondu 503.' } });
    const rdv = await tache(d, paris('2027-06-16', '07:00'), { fetchMeteo: meteo(503) });
    expect(rdv.retenu).toMatchObject({ type: 'mercredi', erreur: 'Open-Meteo a répondu 503.', origine: 'rendez_vous' });
  });

  it('plan publié plus valide (période finie, ou en erreur) : le recalcul sans proposition est publié tel quel', async () => {
    const { d, dimanche } = await avecPlanDuDimanche();
    // Le lundi suivant (21/06), le plan du 13/06 (14 → 20/06) est fini.
    const apres = await tache(d, paris('2027-06-21', '10:00'), { origine: 'bouton', fetchMeteo: meteo(503) });
    expect(apres.retenu).toMatchObject({ type: 'recalcul', erreur: 'Open-Meteo a répondu 503.' });
    expect(apres.retenu!.calcule_le).not.toBe(dimanche.calcule_le);
    // Le plan publié est maintenant en erreur : un nouveau recalcul en erreur le remplace.
    const encore = await tache(d, paris('2027-06-21', '11:00'), { origine: 'bouton', fetchMeteo: meteo(503) });
    expect(encore.retenu!.calcule_le).toBe(paris('2027-06-21', '11:00').toISOString());
  });

  it('bouton le dimanche soir en erreur : le plan de la semaine qui finit ce jour ne couvre pas la suivante, l\'erreur est publiée', async () => {
    const { d, dimanche } = await avecPlanDuDimanche();
    const r = await tache(d, paris('2027-06-20', '19:00'), { origine: 'bouton', fetchMeteo: meteo(503) });
    expect(r.retenu).toMatchObject({ type: 'dimanche', debut: '2027-06-21', erreur: 'Open-Meteo a répondu 503.', origine: 'bouton' });
    expect(r.retenu!.calcule_le).not.toBe(dimanche.calcule_le);
    expect(r.lignes.join('\n')).not.toContain('est gardé et republié');
  });

  it('un recalcul qui propose remplace le plan et efface le motif d\'un recalcul refusé', async () => {
    const { d } = await avecPlanDuDimanche();
    await tache(d, paris('2027-06-15', '10:00'), { origine: 'bouton', fetchMeteo: meteo(503) });
    const r = await tache(d, paris('2027-06-15', '11:00'), { origine: 'bouton' });
    expect(r.retenu).toMatchObject({ type: 'recalcul', debut: '2027-06-15', erreur: null });
    expect(r.retenu!.recalcul_sans_proposition).toBeUndefined();
  });

  it('npm run plan un jeudi : recalcul de la semaine en cours, demandé par la commande ; à blanc, le plan gardé est seulement annoncé', async () => {
    const { d, dimanche } = await avecPlanDuDimanche();
    const lignes: string[] = [];
    const t = paris('2027-06-17', '10:00').getTime();
    await commandePlan({ racine: d, env: ENV, args: ['--a-blanc'], ecrire: (l) => lignes.push(l) }, { fetchMeteo: meteo(503), horloge: { maintenant: () => t, dormir: async () => {} } });
    expect(lignes.some((l) => l.startsWith('Plan de la semaine (recalcul, 2027-06-17 → 2027-06-20, demandé par : commande npm run plan'))).toBe(true);
    expect(lignes.some((l) => l.endsWith('serait gardé (à blanc).') && l.includes(dimanche.calcule_le))).toBe(true);
    expect(existsSync(fichierPlan(d, 'recalcul'))).toBe(false);
  });

  it('plan gardé republié tel quel : même calcule_le, mêmes états de vannes (HA ne le prend pas pour un nouveau plan)', async () => {
    const { d, dimanche } = await avecPlanDuDimanche();
    ecrirePlan(d, dimanche); // inchangé
    const r = await tache(d, paris('2027-06-18', '09:00'), { origine: 'bouton', fetchMeteo: meteo(503) });
    expect(r.retenu!.calcule_le).toBe(dimanche.calcule_le);
    expect(r.retenu!.type).toBe('dimanche');
  });
});
