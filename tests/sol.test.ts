// Lot 23 (session 6d) : bilan du sol. Config, historique de HA (liste blanche, jeton), arrosages, journal,
// calcul chiffré avec le moteur, capteurs, et le tout sur le faux plan (dev). Valeurs inventées.
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { preparerPlanDetail } from '../src/plan/commande.ts';
import { sujetPermis, lireEnvironnement } from '../src/publication/sujets.ts';
import { arrosagesDesJours, departsReels, instantParis, ouverteDepuis } from '../src/sol/arrosages.ts';
import { calculerBilanSol, jeuDuSol, type EntreeBilan } from '../src/sol/calcul.ts';
import { commandeBilan, lignesBilan, preparerBilanSol, retenirBilanPublie } from '../src/sol/commande.ts';
import { reserveUtile, validerSol, type ConfigSol } from '../src/sol/config.ts';
import {
  adresseHistorique, adresseHistoriquePermise, lireHistorique, lireProgrammes, lireReponseHistorique, lireReponseProgrammes, lireSourceHistorique, restreindre, type RequeteHa,
} from '../src/sol/historique-ha.ts';
import { ajouterAuJournal, dossierBilan, fusionner, lireJour, type JourJournal, type VanneJournal } from '../src/sol/journal.ts';
import { EXPIRE_BILAN_S, messagesBilan, messagesBilanPublie } from '../src/sol/messages.ts';
import { lireYaml } from '../src/zones/commun.ts';

const RACINE = path.join(import.meta.dirname, '..');
const dossiers: string[] = [];
afterAll(() => { for (const d of dossiers) rmSync(d, { recursive: true, force: true }); });
function racine(): string {
  const d = mkdtempSync(path.join(tmpdir(), 'pont-otf-sol-'));
  dossiers.push(d);
  cpSync(path.join(RACINE, 'exemples'), path.join(d, 'exemples'), { recursive: true });
  cpSync(path.join(RACINE, 'config'), path.join(d, 'config'), { recursive: true, filter: (f) => !f.endsWith('.yaml') || f.endsWith('.exemple.yaml') });
  return d;
}
const ENV_DEV = { PONT_ENV: 'dev', SOURCE_OTF: 'faux', SOURCE_METEO: 'faux', SOURCE_HA_HISTORIQUE: 'faux', OTF_SAISON: '2027' };
const JETON = 'jeton-invente-pour-les-tests-0123456789';
const HA = 'http://ha-inventee.test:8123';
const proche = (a: number | null | undefined, b: number, c = 2) => expect(a).toBeCloseTo(b, c);

// ---------- config/sol.yaml ----------

describe('config/sol.yaml', () => {
  it('le modèle suivi est valide (RU 80 / 160 mm, p 0,5, Q9)', () => {
    const v = validerSol(lireYaml(path.join(RACINE, 'config', 'sol.exemple.yaml')).toJS());
    expect(v.erreurs).toEqual([]);
    expect(v.sol).toEqual({ reserve_utile_mm: { jardin: 80, verger: 160 }, part_facile: 0.5, cible_part_raw: 0.5, ouverture_max_min: 240, indisponible_max_min: 120, debut_suivi: '2027-06-06' });
    expect(reserveUtile(v.sol!, 'serre')).toBe(80);
    expect(reserveUtile(v.sol!, 'plein_champ')).toBe(80);
    expect(reserveUtile(v.sol!, 'verger')).toBe(160);
  });

  it('debut_suivi vide : date du premier calcul ; valeurs absentes ou hors bornes : erreurs, pas de défaut caché', () => {
    expect(validerSol({ reserve_utile_mm: { jardin: 80, verger: 160 }, part_facile: 0.5, cible_part_raw: 0.5, ouverture_max_min: 240, debut_suivi: null }).sol?.debut_suivi).toBeNull();
    const v = validerSol({ reserve_utile_mm: { jardin: 0 }, part_facile: 0.9, ouverture_max_min: 2.5, debut_suivi: '2027-02-30' });
    expect(v.sol).toBeNull();
    expect(v.erreurs).toHaveLength(6);
    expect(validerSol('texte').sol).toBeNull();
  });

  it('indisponible_max_min (lot 24, MA) : absent = 120 min ; entier de 0 à 1440, sinon erreur', () => {
    const ok = { reserve_utile_mm: { jardin: 80, verger: 160 }, part_facile: 0.5, cible_part_raw: 0.5, ouverture_max_min: 240, debut_suivi: null };
    expect(validerSol(ok).sol?.indisponible_max_min).toBe(120);
    expect(validerSol({ ...ok, indisponible_max_min: 30 }).sol?.indisponible_max_min).toBe(30);
    expect(validerSol({ ...ok, indisponible_max_min: 0 }).sol?.indisponible_max_min).toBe(0);
    for (const mauvais of [-1, 1441, 90.5, '90']) expect(validerSol({ ...ok, indisponible_max_min: mauvais }).erreurs[0]).toContain('indisponible_max_min');
  });
});

// ---------- historique de HA : liste blanche, jeton ----------

const DEBUT = new Date('2027-06-05T22:00:00.000Z');
const FIN = new Date('2027-06-12T22:00:00.000Z');

describe('historique de HA : liste blanche et jeton', () => {
  it('adresse : GET /api/history/period/<début UTC>, paramètres permis seulement, entités valve.* seulement', () => {
    const url = adresseHistorique(HA, DEBUT, FIN, ['valve.a', 'valve.b'])!;
    expect(url.pathname).toBe('/api/history/period/2027-06-05T22:00:00.000Z');
    expect(url.searchParams.get('filter_entity_id')).toBe('valve.a,valve.b');
    expect(url.searchParams.get('end_time')).toBe('2027-06-12T22:00:00.000Z');
    expect(url.searchParams.has('minimal_response') && url.searchParams.has('no_attributes')).toBe(true);
    expect(adresseHistoriquePermise(url, HA)).toBe(true);
    const autre = (f: (u: URL) => void) => { const u = new URL(url); f(u); return adresseHistoriquePermise(u, HA); };
    expect(autre((u) => { u.pathname = '/api/services/valve/open_valve'; })).toBe(false);
    expect(autre((u) => { u.pathname = '/api/states'; })).toBe(false);
    expect(autre((u) => { u.searchParams.set('significant_changes_only', '1'); })).toBe(false);
    expect(autre((u) => { u.searchParams.set('filter_entity_id', 'switch.programmateur_a'); })).toBe(false);
    expect(autre((u) => { u.username = 'x'; })).toBe(false);
    expect(adresseHistoriquePermise(new URL(url.pathname + url.search, 'http://autre.test:8123'), HA)).toBe(false);
    expect(adresseHistorique('ftp://x', DEBUT, FIN, ['valve.a'])).toBeNull();
    expect(lireSourceHistorique(undefined)).toBe('faux');
    expect(() => lireSourceHistorique('oui')).toThrow();
  });

  it('réponse minimal_response : seul le premier état porte entity_id ; triée ; entités inconnues ignorées', () => {
    const r = lireReponseHistorique([
      [{ entity_id: 'valve.a', state: 'closed', last_changed: '2027-06-06T00:00:00+00:00' }, { state: 'open', last_changed: '2027-06-06T07:00:00+00:00' }, { state: 'closed', last_changed: '2027-06-06T07:10:00+00:00' }],
      [{ entity_id: 'valve.inconnue', state: 'open', last_changed: '2027-06-06T00:00:00+00:00' }],
      [{ entity_id: 'valve.b', state: 'open', last_changed: 'pas une date' }],
    ], ['valve.a', 'valve.b']);
    expect(r['valve.a']!.map((e) => e.etat)).toEqual(['closed', 'open', 'closed']);
    expect(r['valve.b']).toEqual([]);
    expect(r['valve.inconnue']).toBeUndefined();
    expect(() => lireReponseHistorique({}, ['valve.a'])).toThrow();
    // L'état en cours au début est ramené au début ; un état après la fin ne compte pas.
    expect(restreindre([{ etat: 'open', instant: '2027-06-01T00:00:00.000Z' }, { etat: 'closed', instant: '2027-06-13T00:00:00.000Z' }], DEBUT, FIN))
      .toEqual([{ etat: 'open', instant: DEBUT.toISOString() }]);
  });

  const appels: Array<{ url: URL; init: Parameters<RequeteHa>[1] }> = [];
  const repondre = (status: number, json: unknown = []): RequeteHa => async (url, init) => {
    appels.push({ url, init });
    return { ok: status >= 200 && status < 300, status, json: async () => json };
  };
  const demande = (env: Record<string, string>, fetchImpl: RequeteHa) => lireHistorique({ source: 'vrai', env, racine: RACINE, debut: DEBUT, fin: FIN, entites: ['valve.a'], fetchImpl });

  it('jeton absent : aucun appel, arrosages inconnus, et c\'est dit', async () => {
    appels.length = 0;
    const h = await demande({ HA_URL: HA }, repondre(200));
    expect(appels).toHaveLength(0);
    expect(h.statut).toBe('jeton_absent');
    expect(h.message).toContain('HA_JETON est vide');
    expect((await demande({ HA_JETON: JETON }, repondre(200))).statut).toBe('adresse_absente');
  });

  it('un seul GET, jeton en en-tête Bearer, aucune redirection ; 401 = refusé ; 500 = erreur ; réseau = erreur', async () => {
    appels.length = 0;
    const ok = await demande({ HA_URL: HA, HA_JETON: JETON }, repondre(200, [[{ entity_id: 'valve.a', state: 'closed', last_changed: '2027-06-06T00:00:00+00:00' }]]));
    expect(ok.statut).toBe('lu');
    expect(ok.vannes['valve.a']).toHaveLength(1);
    expect(appels).toHaveLength(1);
    expect(appels[0]!.init.method).toBe('GET');
    expect(appels[0]!.init.redirect).toBe('error');
    expect(appels[0]!.init.headers.Authorization).toBe(`Bearer ${JETON}`);
    for (const [status, statut] of [[401, 'refuse'], [403, 'refuse'], [500, 'erreur'], [404, 'erreur']] as const) {
      const h = await demande({ HA_URL: HA, HA_JETON: JETON }, repondre(status));
      expect(h.statut).toBe(statut);
      expect(h.vannes).toEqual({});
      // Jamais le jeton ni l'adresse dans le message (il part dans HA et le journal).
      expect(h.message).not.toContain(JETON);
      expect(h.message).not.toContain('ha-inventee');
    }
    const panne = await demande({ HA_URL: HA, HA_JETON: JETON }, async () => { throw new Error(`connexion refusée ${HA}`); });
    // Lot 25 : la cause technique est dite (ici aucune : texte libre jamais repris, il contient l'adresse).
    expect([panne.statut, panne.message]).toEqual(['erreur', 'Home Assistant injoignable (cause inconnue) : arrosages inconnus (npm run ha:tester pour vérifier).']);
  });

  it('SOURCE_HA_HISTORIQUE=faux : le faux fichier, sans réseau ni jeton', async () => {
    const h = await lireHistorique({ source: 'faux', env: {}, racine: RACINE, debut: DEBUT, fin: FIN, entites: ['valve.exemple_serre_1', 'valve.exemple_champ_2'] });
    expect(h.statut).toBe('lu');
    expect(h.vannes['valve.exemple_serre_1']!.filter((e) => e.etat === 'open')).toHaveLength(14);
    expect(h.vannes['valve.exemple_champ_2']!.map((e) => e.etat)).toEqual(['closed', 'unavailable', 'closed']);
  });
});

// ---------- arrosages : intervalles → mm, cas inconnus ----------

const SEMAINE = ['2027-06-06', '2027-06-07', '2027-06-08'];
const t = (jour: string, hhmm: string) => new Date(instantParis(jour, hhmm)).toISOString();
const base = { nonLu: null, jours: SEMAINE, ouvertureMaxMin: 60, indisponibleMaxMin: 120, intensite: () => 14 as number | null, departs: null };

describe('arrosages lus (mm = durée × intensité)', () => {
  it('heure de Paris : été UTC+2, hiver UTC+1, jour du changement d\'heure', () => {
    expect(new Date(instantParis('2027-06-06', '09:00')).toISOString()).toBe('2027-06-06T07:00:00.000Z');
    expect(new Date(instantParis('2027-01-10', '09:00')).toISOString()).toBe('2027-01-10T08:00:00.000Z');
    expect(new Date(instantParis('2027-03-28', '09:00')).toISOString()).toBe('2027-03-28T07:00:00.000Z');
    expect(new Date(instantParis('2027-03-28', '02:30')).toISOString()).toBe('2027-03-28T01:30:00.000Z');
  });

  it('2 × 6 min à 14 mm/h = 2,8 mm le jour ; aucun arrosage = 0 mm (connu)', () => {
    const r = arrosagesDesJours({ ...base, etats: [
      { etat: 'closed', instant: t('2027-06-06', '00:00') },
      { etat: 'open', instant: t('2027-06-06', '09:00') }, { etat: 'closed', instant: t('2027-06-06', '09:06') },
      { etat: 'open', instant: t('2027-06-06', '13:00') }, { etat: 'closed', instant: t('2027-06-06', '13:06') },
    ] });
    expect(r['2027-06-06']!.connus).toBe(true);
    proche(r['2027-06-06']!.ouvertures.reduce((s, o) => s + o.mm!, 0), 2.8);
    expect(r['2027-06-07']).toEqual({ connus: true, raison: null, ouvertures: [] });
  });

  it('à cheval sur minuit (23 h → 1 h à 8 mm/h) : 8 mm chaque jour', () => {
    const r = arrosagesDesJours({ ...base, ouvertureMaxMin: 180, intensite: () => 8, etats: [
      { etat: 'closed', instant: t('2027-06-06', '00:00') }, { etat: 'open', instant: t('2027-06-06', '23:00') }, { etat: 'closed', instant: t('2027-06-07', '01:00') },
    ] });
    proche(r['2027-06-06']!.ouvertures[0]!.mm, 8);
    proche(r['2027-06-07']!.ouvertures[0]!.mm, 8);
  });

  it('ouverte trop longtemps (5 h > 60 min) : état figé probable, eau inconnue, jour inconnu', () => {
    const r = arrosagesDesJours({ ...base, etats: [
      { etat: 'closed', instant: t('2027-06-06', '00:00') }, { etat: 'open', instant: t('2027-06-07', '09:00') }, { etat: 'closed', instant: t('2027-06-07', '14:00') },
    ] });
    expect(r['2027-06-07']!.connus).toBe(false);
    expect(r['2027-06-07']!.ouvertures[0]!.mm).toBeNull();
    expect(r['2027-06-07']!.raison).toBe('ouverte 300 min (plus de 60 min : état figé probable)');
    expect(r['2027-06-06']!.connus).toBe(true);
  });

  it('indisponible pendant l\'arrosage, ou à l\'heure d\'un départ déclaré : jour inconnu', () => {
    const pendant = arrosagesDesJours({ ...base, etats: [
      { etat: 'closed', instant: t('2027-06-06', '00:00') }, { etat: 'open', instant: t('2027-06-06', '09:00') }, { etat: 'unavailable', instant: t('2027-06-06', '09:05') }, { etat: 'closed', instant: t('2027-06-06', '11:00') },
    ] });
    expect([pendant['2027-06-06']!.connus, pendant['2027-06-06']!.raison]).toEqual([false, "indisponible pendant l'arrosage"]);
    const depart = arrosagesDesJours({ ...base, departs: { heures: ['09:30'], jours: 'tous' }, etats: [
      { etat: 'closed', instant: t('2027-06-06', '00:00') }, { etat: 'unavailable', instant: t('2027-06-07', '09:00') }, { etat: 'closed', instant: t('2027-06-07', '10:00') },
    ] });
    expect([depart['2027-06-07']!.connus, depart['2027-06-07']!.raison]).toEqual([false, 'indisponible au départ de 09:30']);
    expect(depart['2027-06-06']!.connus && depart['2027-06-08']!.connus).toBe(true);
    // Indisponible un jour sans départ (liste de jours) : rien à dire.
    const sansDepart = arrosagesDesJours({ ...base, departs: { heures: ['09:30'], jours: ['dimanche'] }, etats: [
      { etat: 'closed', instant: t('2027-06-06', '00:00') }, { etat: 'unavailable', instant: t('2027-06-07', '09:00') }, { etat: 'closed', instant: t('2027-06-07', '10:00') },
    ] });
    expect(sansDepart['2027-06-07']!.connus).toBe(true);
    // Vanne absente de solem.yaml (départs inconnus) : une indisponibilité rend le jour inconnu.
    const sansSolem = arrosagesDesJours({ ...base, departs: null, etats: [
      { etat: 'closed', instant: t('2027-06-06', '00:00') }, { etat: 'unavailable', instant: t('2027-06-07', '03:00') }, { etat: 'closed', instant: t('2027-06-07', '03:20') },
    ] });
    expect(SEMAINE.map((d) => sansSolem[d]!.connus)).toEqual([true, false, true]);
    expect(sansSolem['2027-06-07']!.raison).toContain('départs inconnus');
  });

  it('indisponible plus de 2 h cumulées hors départ (lot 24, MA) : jour inconnu ; 2 h pile ou moins : 0 mm connu', () => {
    const departs = { heures: ['09:30'], jours: 'tous' as const };
    // 1 h 30 + 40 min = 130 min cumulées le 07, hors du départ de 9 h 30 : inconnu.
    const plus = arrosagesDesJours({ ...base, departs, etats: [
      { etat: 'closed', instant: t('2027-06-06', '00:00') },
      { etat: 'unavailable', instant: t('2027-06-07', '02:00') }, { etat: 'closed', instant: t('2027-06-07', '03:30') },
      { etat: 'unknown', instant: t('2027-06-07', '14:00') }, { etat: 'closed', instant: t('2027-06-07', '14:40') },
    ] });
    expect(SEMAINE.map((d) => plus[d]!.connus)).toEqual([true, false, true]);
    expect(plus['2027-06-07']!.raison).toBe('indisponible 130 min ce jour-là (plus de 120 min cumulées)');
    // 2 h pile (10 h → 12 h) : connu, 0 mm.
    const pile = arrosagesDesJours({ ...base, departs, etats: [
      { etat: 'closed', instant: t('2027-06-06', '00:00') }, { etat: 'unavailable', instant: t('2027-06-07', '10:00') }, { etat: 'closed', instant: t('2027-06-07', '12:00') },
    ] });
    expect(pile['2027-06-07']).toEqual({ connus: true, raison: null, ouvertures: [] });
    // À cheval sur minuit (22 h → 1 h) : 2 h le 06, 1 h le 07 : les deux connus ; avec un seuil de 90 min, le 06 inconnu.
    const nuit = [{ etat: 'closed', instant: t('2027-06-06', '00:00') }, { etat: 'unavailable', instant: t('2027-06-06', '22:00') }, { etat: 'closed', instant: t('2027-06-07', '01:00') }];
    expect(SEMAINE.map((d) => arrosagesDesJours({ ...base, departs, etats: nuit })[d]!.connus)).toEqual([true, true, true]);
    expect(SEMAINE.map((d) => arrosagesDesJours({ ...base, departs, indisponibleMaxMin: 90, etats: nuit })[d]!.connus)).toEqual([false, true, true]);
    // Indisponible jusqu'à la fin de la fenêtre (depuis le 08 à 20 h) : 4 h le 08, inconnu.
    const fin = arrosagesDesJours({ ...base, departs, etats: [{ etat: 'closed', instant: t('2027-06-06', '00:00') }, { etat: 'unavailable', instant: t('2027-06-08', '20:00') }] });
    expect(fin['2027-06-08']!.raison).toBe('indisponible 240 min ce jour-là (plus de 120 min cumulées)');
  });

  it('intensité inconnue, historique non lu, vanne absente : inconnu, jamais 0', () => {
    const etats = [{ etat: 'closed', instant: t('2027-06-06', '00:00') }, { etat: 'open', instant: t('2027-06-06', '09:00') }, { etat: 'closed', instant: t('2027-06-06', '09:10') }];
    const sansIntensite = arrosagesDesJours({ ...base, intensite: () => null, etats });
    expect([sansIntensite['2027-06-06']!.connus, sansIntensite['2027-06-06']!.ouvertures[0]!.mm]).toEqual([false, null]);
    expect(sansIntensite['2027-06-07']!.connus).toBe(true); // rien n'a coulé ce jour-là
    const nonLu = arrosagesDesJours({ ...base, nonLu: 'HA_JETON est vide', etats });
    expect(SEMAINE.map((d) => nonLu[d]!.connus)).toEqual([false, false, false]);
    expect(nonLu['2027-06-06']!.raison).toBe('HA_JETON est vide');
    const absente = arrosagesDesJours({ ...base, etats: undefined });
    expect(absente['2027-06-08']!.raison).toBe("vanne absente de l'historique de Home Assistant");
    // Historique qui commence après le début : les jours d'avant sont inconnus.
    const tardif = arrosagesDesJours({ ...base, etats: [{ etat: 'closed', instant: t('2027-06-07', '12:00') }] });
    expect(SEMAINE.map((d) => tardif[d]!.connus)).toEqual([false, false, true]);
  });
});

// ---------- journal ----------

const vanneJ = (plus: Partial<VanneJournal> = {}): VanneJournal => ({
  type: 'plein_champ', kc: 1, k_abri: 1, aucune_culture: false, systeme: 'aspersion', intensite_mm_h: 8, arrosages: { connus: true, raison: null, ouvertures: [] }, ...plus,
});
const jourJ = (date: string, et0: number | null, pluie: number | null, vannes: Record<string, VanneJournal>, statut: JourJournal['historique']['statut'] = 'lu'): JourJournal => ({
  date, lu_le: '2027-06-13T16:00:00.000Z', meteo: { et0_mm: et0, pluie_mm: pluie, source: 'faux' }, historique: { source: 'faux', statut }, vannes,
});

describe('journal donnees/bilan/', () => {
  it('une valeur connue n\'est jamais remplacée par une inconnue ; une nouvelle valeur connue l\'emporte', () => {
    const ancien = jourJ('2027-06-06', 5, 0, { 'valve.a': vanneJ({ arrosages: { connus: true, raison: null, ouvertures: [{ debut: 'a', fin: 'b', mm: 3, raison: null }] } }) });
    const nouveau = jourJ('2027-06-06', null, 2, { 'valve.a': vanneJ({ kc: null, arrosages: { connus: false, raison: 'HA_JETON est vide', ouvertures: [] } }) }, 'jeton_absent');
    const f = fusionner(ancien, nouveau);
    expect(f.meteo).toEqual({ et0_mm: 5, pluie_mm: 2, source: 'faux' });
    expect(f.vannes['valve.a']!.kc).toBe(1);
    expect(f.vannes['valve.a']!.arrosages.ouvertures[0]!.mm).toBe(3);
    expect(f.historique.statut).toBe('lu');
    const mieux = fusionner(nouveau, ancien);
    expect(mieux.meteo.et0_mm).toBe(5);
    expect(mieux.vannes['valve.a']!.arrosages.connus).toBe(true);
  });

  it('un dossier par jeu de sources ; écrit puis relu', () => {
    const d = racine();
    const s = { otf: 'faux', meteo: 'faux', historique: 'faux' };
    expect(ajouterAuJournal(d, s, [jourJ('2027-06-06', 5, 0, { 'valve.a': vanneJ() })]).ecrits).toBe(true);
    expect(dossierBilan(d, s).endsWith(path.join('donnees', 'bilan', 'otf-faux_meteo-faux_ha-faux'))).toBe(true);
    expect(lireJour(d, s, '2027-06-06')?.meteo.et0_mm).toBe(5);
    expect(lireJour(d, { ...s, historique: 'vrai' }, '2027-06-06')).toBeNull();
  });
});

// ---------- calcul chiffré ----------

const SOL: ConfigSol = { reserve_utile_mm: { jardin: 80, verger: 160 }, part_facile: 0.5, cible_part_raw: 0.5, ouverture_max_min: 240, indisponible_max_min: 120, debut_suivi: null };
function entree(journal: JourJournal[], plus: Partial<EntreeBilan> = {}): EntreeBilan {
  const m = new Map(journal.map((j) => [j.date, j]));
  return {
    date: '2027-06-13', calculeLe: new Date('2027-06-13T16:00:00Z'), debutSuivi: '2027-06-06', sol: SOL,
    vannes: [{ entite: 'valve.a', type: 'plein_champ' }], journal: (d) => m.get(d) ?? null, jeu: jeuDuSol(0.5),
    relus: { debut: '2027-06-06', fin: '2027-06-12' }, historique: { source: 'faux', statut: 'lu', message: null }, source_meteo: 'faux', ...plus,
  };
}
const SEPT = ['2027-06-06', '2027-06-07', '2027-06-08', '2027-06-09', '2027-06-10', '2027-06-11', '2027-06-12'];
const arrosage = (jour: string, mm: number) => ({ connus: true, raison: null, ouvertures: [{ debut: t(jour, '09:00'), fin: t(jour, '09:30'), mm, raison: null }] });

describe('bilan chiffré (moteur commun, RU 80 mm, p 0,5)', () => {
  it('7 jours secs, ETM 5 mm/j, un arrosage de 6 mm le 2ᵉ jour : manque 29 mm, remplissage 63,75 %', () => {
    const journal = SEPT.map((d, i) => jourJ(d, 5, 0, { 'valve.a': vanneJ(i === 1 ? { arrosages: arrosage(d, 6) } : {}) }));
    const b = calculerBilanSol(entree(journal)).vannes[0]!;
    proche(b.manque_mm, 7 * 5 - 6);
    proche(b.remplissage_pct, 100 * (1 - 29 / 80));
    expect([b.ru_mm, b.raw_mm, b.cible_mm, b.soir_du, b.jours_inconnus]).toEqual([80, 40, 20, '2027-06-12', 0]);
    proche(b.etm_7j_mm, 35);
    proche(b.arrosage_7j_mm, 6);
    proche(b.pluie_7j_mm, 0);
    proche(b.drainage_7j_mm, 0);
    expect(b.raison_inconnu).toBeNull();
    expect(b.hypothese_depart).toContain('sol plein le 2027-06-06');
    expect(b.jours.map((j) => j.manque_mm)).toEqual([5, 4, 9, 14, 19, 24, 29]);
  });

  it('serre : ETM = ET0 × K_abri (0,8) × Kc ; la pluie n\'est pas lue (20 mm ignorés, pluie inconnue sans effet)', () => {
    const journal = SEPT.map((d, i) => jourJ(d, 5, i === 3 ? null : 20, { 'valve.s': vanneJ({ type: 'serre', k_abri: 0.8 }) }));
    const b = calculerBilanSol(entree(journal, { vannes: [{ entite: 'valve.s', type: 'serre' }] })).vannes[0]!;
    proche(b.manque_mm, 7 * 4);
    expect(b.source_pluie).toBeNull();
    expect(b.jours_inconnus).toBe(0);
  });

  it('pluie : 12 mm le 4ᵉ jour comptent en entier (jeu OTF : ni interception ni ruissellement)', () => {
    const journal = SEPT.map((d, i) => jourJ(d, 5, i === 3 ? 12 : 0, { 'valve.a': vanneJ() }));
    const b = calculerBilanSol(entree(journal)).vannes[0]!;
    proche(b.manque_mm, 35 - 12);
    proche(b.pluie_7j_mm, 12);
    expect(b.source_pluie).toBe('faux');
  });

  it('jour non relu : inconnu (jamais « aucun arrosage ») jusqu\'à un remplissage', () => {
    const journal = SEPT.filter((d) => d !== '2027-06-09').map((d) => jourJ(d, 5, 0, { 'valve.a': vanneJ() }));
    const b = calculerBilanSol(entree(journal)).vannes[0]!;
    expect(b.manque_mm).toBeNull();
    expect(b.remplissage_pct).toBeNull();
    expect(b.jours_inconnus).toBe(4);
    expect(b.raison_inconnu).toMatchObject({ code: 'etc_inconnue', date: '2027-06-09', detail: 'jour non relu' });
    expect(b.etm_7j_mm).toBeNull();
    expect(b.arrosage_7j_mm).toBeNull();
    const [m] = messagesBilan(lireEnvironnement('dev'), calculerBilanSol(entree(journal))).etats;
    expect(JSON.parse(m!.charge).manque_mm).toBeNull(); // « inconnu » dans HA, jamais 0
  });

  it('jour inconnu puis 90 mm de pluie (≥ Dmax 80) : le moteur repart plein le soir', () => {
    const journal = SEPT.map((d, i) => jourJ(d, 5, i === 2 ? null : i === 4 ? 90 : 0, { 'valve.a': vanneJ() }));
    const b = calculerBilanSol(entree(journal)).vannes[0]!;
    expect(b.jours.map((j) => j.connu)).toEqual([true, true, false, false, true, true, true]);
    proche(b.manque_mm, 10);
    expect(b.jours_inconnus).toBe(2);
  });

  it('arrosage inconnu (jeton absent) : apport inconnu, la raison du pont est dite', () => {
    const journal = SEPT.map((d) => jourJ(d, 5, 0, { 'valve.a': vanneJ({ arrosages: { connus: false, raison: 'HA_JETON est vide dans .env', ouvertures: [] } }) }, 'jeton_absent'));
    const b = calculerBilanSol(entree(journal)).vannes[0]!;
    expect(b.manque_mm).toBeNull();
    expect(b.raison_inconnu).toMatchObject({ code: 'apport_inconnu', date: '2027-06-06', detail: 'HA_JETON est vide dans .env' });
  });

  it('Kc inconnu, ET0 hors bornes (15,1) : ETM inconnue ; aucune culture certaine : ETM 0', () => {
    const kcInconnu = calculerBilanSol(entree(SEPT.map((d) => jourJ(d, 5, 0, { 'valve.a': vanneJ({ kc: null }) })))).vannes[0]!;
    expect(kcInconnu.raison_inconnu).toMatchObject({ code: 'etc_inconnue', detail: 'Kc inconnu' });
    const horsBornes = calculerBilanSol(entree(SEPT.map((d, i) => jourJ(d, i === 6 ? 15.1 : 15, 0, { 'valve.a': vanneJ() })))).vannes[0]!;
    expect(horsBornes.manque_mm).toBeNull();
    expect(horsBornes.raison_inconnu?.detail).toBe('ET0 hors bornes (0 à 15 mm/j)');
    expect(horsBornes.jours.slice(0, 6).every((j) => j.connu)).toBe(true);
    const sansCulture = calculerBilanSol(entree(SEPT.map((d, i) => jourJ(d, 5, i === 0 ? 3 : 0, { 'valve.a': vanneJ({ kc: null, aucune_culture: true }) })))).vannes[0]!;
    proche(sansCulture.manque_mm, 0);
    proche(sansCulture.etm_7j_mm, 0);
    proche(sansCulture.drainage_7j_mm, 3);
  });

  it('verger : RU 160 mm ; plancher atteint, rien n\'est retenu sous Dmax', () => {
    const journal = SEPT.map((d) => jourJ(d, 15, 0, { 'valve.v': vanneJ({ type: 'verger', kc: 2 }) }));
    const b = calculerBilanSol(entree(journal, { vannes: [{ entite: 'valve.v', type: 'verger' }] })).vannes[0]!;
    expect(b.manque_mm).toBe(160);
    expect(b.remplissage_pct).toBe(0);
    expect(b.raw_mm).toBe(80);
  });

  it('début du suivi aujourd\'hui : hypothèse seule (0 mm, 100 %) ; dans le futur : pas commencé', () => {
    const aujourdhui = calculerBilanSol(entree([], { debutSuivi: '2027-06-13' })).vannes[0]!;
    expect([aujourdhui.manque_mm, aujourdhui.remplissage_pct, aujourdhui.soir_du]).toEqual([0, 100, '2027-06-13']);
    const futur = calculerBilanSol(entree([], { debutSuivi: '2027-07-01' })).vannes[0]!;
    expect([futur.manque_mm, futur.raison_inconnu?.code]).toEqual([null, 'pas_commence']);
  });
});

// ---------- capteurs ----------

describe('capteurs manque et remplissage', () => {
  const env = lireEnvironnement('dev');
  const b = calculerBilanSol(entree(SEPT.map((d) => jourJ(d, 5, 0, { 'valve.a': vanneJ() }))));

  it('deux capteurs par vanne, unités mm et %, retenus, sujets permis, jamais de sujet de commande', () => {
    const m = messagesBilan(env, b);
    expect(m.discovery.map((x) => x.sujet)).toEqual(['homeassistant/sensor/pont_otf_dev/a_manque/config', 'homeassistant/sensor/pont_otf_dev/a_remplissage/config']);
    const [manque, remplissage] = m.discovery.map((x) => JSON.parse(x.charge));
    expect([manque.unit_of_measurement, manque.value_template, manque.expire_after]).toEqual(['mm', '{{ value_json.manque_mm }}', EXPIRE_BILAN_S]);
    expect([remplissage.unit_of_measurement, remplissage.value_template]).toEqual(['%', '{{ value_json.remplissage_pct }}']);
    expect(manque.command_topic).toBeUndefined();
    expect(m.etats[0]!.sujet).toBe('pont-otf-dev/bilan/a');
    expect(JSON.parse(m.etats[0]!.charge)).toMatchObject({ manque_mm: 35, remplissage_pct: 56, ru_mm: 80, raw_mm: 40, cible_mm: 20, jours_inconnus: 0, debut_suivi: '2027-06-06', historique_ha: 'lu (faux)' });
    expect([...m.discovery, ...m.etats].every((x) => x.retain && sujetPermis(env, x.sujet))).toBe(true);
    expect(sujetPermis(env, 'pont-otf-dev/bilan/a/set')).toBe(false);
  });

  it('republication : le dernier bilan s\'il a moins de 8 jours', () => {
    const d = racine();
    expect(retenirBilanPublie(d, env, b)).toBe(true);
    expect(messagesBilanPublie(d, env, new Date('2027-06-20T16:00:00Z')).etats).toHaveLength(1);
    expect(messagesBilanPublie(d, env, new Date('2027-06-21T16:00:01Z')).etats).toHaveLength(0);
    expect(messagesBilanPublie(d, env, new Date('2027-06-14T00:00:00Z'), ['autre']).etats).toHaveLength(0);
  });
});

// ---------- le tout, sur le faux plan ----------

async function entreesFaux(d: string, env: Record<string, string> = ENV_DEV) {
  return (await preparerPlanDetail({ racine: d, env, type: 'dimanche', lecture: 'charger', date: '2027-06-13', maintenant: new Date('2027-06-13T16:00:00Z') })).lu;
}

describe('bilan sur le faux plan (dev)', () => {
  it('relit les 7 jours d\'avant, écrit le journal, calcule chaque vanne ; vanne indisponible au départ : inconnue', async () => {
    const d = racine();
    const b = await preparerBilanSol({ racine: d, env: ENV_DEV, date: '2027-06-13', maintenant: new Date('2027-06-13T16:00:00Z'), entrees: await entreesFaux(d), aBlanc: false });
    expect(b.erreur).toBeNull();
    expect(b.relus).toEqual({ debut: '2027-06-06', fin: '2027-06-12' });
    expect(b.debut_suivi).toBe('2027-06-06');
    expect(readdirSync(path.join(dossierBilan(d, { otf: 'faux', meteo: 'faux', historique: 'faux' }), 'jours'))).toHaveLength(7);
    const par = Object.fromEntries(b.vannes.map((v) => [v.vanne, v]));
    expect(par['valve.exemple_serre_1']!.manque_mm).not.toBeNull();
    // Serre : 2 × 6 min par jour à 14 mm/h (pendulaire) = 2,8 mm/j sur 7 jours.
    proche(par['valve.exemple_serre_1']!.arrosage_7j_mm, 19.6);
    // Verger : 90 min à 4 mm/h sur 100 m², ramenés aux 40 m² de lignes d'arbres : 10 mm/h (lot 27c).
    proche(par['valve.exemple_verger_1']!.arrosage_7j_mm, 15);
    expect(par['valve.exemple_champ_2']!.manque_mm).toBeNull();
    expect(par['valve.exemple_champ_2']!.raison_inconnu).toMatchObject({ code: 'apport_inconnu', date: '2027-06-10', detail: 'indisponible au départ de 09:30' });
    expect(lignesBilan(b, true).some((l) => l.includes('valve.exemple_champ_2 : manque inconnu (arrosage inconnu le 2027-06-10, indisponible au départ de 09:30)'))).toBe(true);
  });

  it('à blanc : rien n\'est écrit dans donnees/', async () => {
    const d = racine();
    const b = await preparerBilanSol({ racine: d, env: ENV_DEV, date: '2027-06-13', maintenant: new Date('2027-06-13T16:00:00Z'), entrees: await entreesFaux(d), aBlanc: true });
    expect(b.erreur).toBeNull();
    expect(existsSync(path.join(d, 'donnees', 'bilan'))).toBe(false);
  });

  it('debut_suivi vide : date du premier calcul, retenue ; manque 0 et remplissage 100 % ce jour-là', async () => {
    const d = racine();
    const fichier = path.join(d, 'config', 'sol.exemple.yaml');
    writeFileSync(fichier, readFileSync(fichier, 'utf8').replace('debut_suivi: 2027-06-06', 'debut_suivi:'));
    const b = await preparerBilanSol({ racine: d, env: ENV_DEV, date: '2027-06-13', maintenant: new Date('2027-06-13T16:00:00Z'), entrees: await entreesFaux(d), aBlanc: false });
    expect(b.debut_suivi).toBe('2027-06-13');
    expect(b.vannes.every((v) => v.manque_mm === 0 && v.remplissage_pct === 100)).toBe(true);
    expect(JSON.parse(readFileSync(path.join(dossierBilan(d, { otf: 'faux', meteo: 'faux', historique: 'faux' }), 'debut-suivi.json'), 'utf8')).debut_suivi).toBe('2027-06-13');
  });

  it('historique vrai sans jeton : aucun appel, manques inconnus, et la raison le dit', async () => {
    const d = racine();
    const appels: URL[] = [];
    const env = { ...ENV_DEV, SOURCE_HA_HISTORIQUE: 'vrai', HA_URL: HA };
    const b = await preparerBilanSol({
      racine: d, env, date: '2027-06-13', maintenant: new Date('2027-06-13T16:00:00Z'), entrees: await entreesFaux(d), aBlanc: true,
      fetchHa: async (u) => { appels.push(u); return { ok: true, status: 200, json: async () => [] }; },
    });
    expect(appels).toHaveLength(0);
    expect(b.historique?.statut).toBe('jeton_absent');
    expect(b.vannes.every((v) => v.manque_mm === null)).toBe(true);
    expect(b.vannes[0]!.raison_inconnu?.detail).toContain('HA_JETON est vide');
    expect(b.alertes.some((a) => a.includes('HA_JETON est vide'))).toBe(true);
  });

  it('historique vrai avec jeton : un seul GET, sur la route permise, sans rien d\'autre', async () => {
    const d = racine();
    const appels: Array<{ u: URL; m: string }> = [];
    const env = { ...ENV_DEV, SOURCE_HA_HISTORIQUE: 'vrai', HA_URL: HA, HA_JETON: JETON };
    const b = await preparerBilanSol({
      racine: d, env, date: '2027-06-13', maintenant: new Date('2027-06-13T16:00:00Z'), entrees: await entreesFaux(d), aBlanc: true,
      fetchHa: async (u, init) => { appels.push({ u, m: init.method }); return { ok: true, status: 401, json: async () => [] }; },
    });
    expect(appels).toHaveLength(1);
    expect(appels[0]!.m).toBe('GET');
    expect(adresseHistoriquePermise(appels[0]!.u, HA)).toBe(true);
    expect(b.historique?.statut).toBe('refuse');
    expect(JSON.stringify(b)).not.toContain(JETON);
  });

  it('refus clairs : prod avec une source fausse ; vrai plan sans config/sol.yaml ; sol.yaml invalide', async () => {
    const d = racine();
    const lu = await entreesFaux(d);
    const prod = await preparerBilanSol({ racine: d, env: { ...ENV_DEV, PONT_ENV: 'prod', SOURCE_OTF: 'vrai', SOURCE_METEO: 'vrai' }, date: '2027-06-13', maintenant: new Date(), entrees: lu, aBlanc: true });
    expect(prod.erreur).toContain('SOURCE_HA_HISTORIQUE');
    expect(prod.vannes.every((v) => v.manque_mm === null && v.erreur !== null)).toBe(true);
    const vrai = await preparerBilanSol({ racine: d, env: { ...ENV_DEV, SOURCE_OTF: 'vrai' }, date: '2027-06-13', maintenant: new Date(), entrees: lu, aBlanc: true });
    expect(vrai.erreur).toBe('config/sol.yaml manque : pas de bilan du sol.');
    writeFileSync(path.join(d, 'config', 'sol.exemple.yaml'), 'part_facile: 2\n');
    const invalide = await preparerBilanSol({ racine: d, env: ENV_DEV, date: '2027-06-13', maintenant: new Date(), entrees: lu, aBlanc: true });
    expect(invalide.erreur).toMatch(/^config\/sol\.exemple\.yaml a \d erreur\(s\)/);
    const sansZones = await preparerBilanSol({ racine: d, env: ENV_DEV, date: '2027-06-13', maintenant: new Date(), entrees: { erreur: 'plan OTF illisible' }, aBlanc: true });
    expect(sansZones.erreur).toBe('plan OTF illisible');
  });

  it('npm run bilan --a-blanc --date (dev) : lignes par vanne, rien d\'écrit ; --date refusée hors faux', async () => {
    const d = racine();
    const lignes: string[] = [];
    expect(await commandeBilan({ racine: d, env: ENV_DEV, args: ['--a-blanc', '--date=2027-06-13'], ecrire: (l) => lignes.push(l) })).toBe(0);
    expect(lignes[0]).toMatch(/^Bilan du sol \(relu du 2027-06-06 au 2027-06-12, suivi depuis le 2027-06-06\) : 2 vanne\(s\) sur 4/);
    // Le faux plan a un Kc inconnu (champ 1) et une vanne indisponible au départ (champ 2).
    expect(lignes).toContain('  valve.exemple_champ_1 : manque inconnu (consommation (ETM) inconnue le 2027-06-06, Kc inconnu)');
    expect(lignes.at(-1)).toBe("À blanc : rien n'a été envoyé ni écrit dans donnees/.");
    expect(existsSync(path.join(d, 'donnees', 'bilan'))).toBe(false);
    await expect(commandeBilan({ racine: d, env: { ...ENV_DEV, SOURCE_HA_HISTORIQUE: 'vrai' }, args: ['--a-blanc', '--date=2027-06-13'], ecrire: () => {} })).rejects.toThrow('--date');
  });
});

// ---------- lot 27c-bis : programmes réels de Solem, eau du jour du calcul ----------

const P = (plus: Record<string, unknown> = {}) => ({ id: 1, name: 'Nuit', index: 0, enabled: true, type: 'weekly', days: ['mon', 'thu'], start_times: ['22:00'], durations: { 5: 77 }, ...plus });
const etatP = (instant: string, programs: unknown) => ({ entity_id: 'sensor.poiriers_programmation', state: 'x', last_changed: '2027-06-01T00:00:00+00:00', last_updated: instant, attributes: { programs } });
const lus = (...etats: unknown[]) => lireReponseProgrammes([etats], ['sensor.poiriers_programmation'])['sensor.poiriers_programmation'];

describe('programmes réels de Solem (lot 27c-bis)', () => {
  const AVANT = '2027-06-06T22:00:00+00:00'; // lundi 07/06 à minuit
  it('adresse : entités sensor.* seulement, attributs demandés, tous les changements ; les deux listes blanches ne se mélangent pas', () => {
    const u = adresseHistorique(HA, DEBUT, FIN, ['sensor.poiriers_programmation'], 'programmes')!;
    expect([...u.searchParams.keys()]).toEqual(['filter_entity_id', 'end_time', 'significant_changes_only']);
    expect(u.searchParams.get('significant_changes_only')).toBe('0');
    expect([adresseHistoriquePermise(u, HA, 'programmes'), adresseHistoriquePermise(u, HA)]).toEqual([true, false]);
    const vannes = adresseHistorique(HA, DEBUT, FIN, ['valve.a'])!;
    expect(adresseHistoriquePermise(vannes, HA, 'programmes')).toBe(false);
    expect(adresseHistoriquePermise(adresseHistorique(HA, DEBUT, FIN, ['person.x'], 'programmes')!, HA, 'programmes')).toBe(false);
  });
  it('jours de la semaine : 22:00 lundi et jeudi, rien mardi ; désactivé (ou tout à 0 min) : aucun départ', () => {
    expect(['2027-06-07', '2027-06-08', '2027-06-10'].map((d) => departsReels(lus(etatP(AVANT, [P()])), 'Nuit', d))).toEqual([['22:00'], [], ['22:00']]);
    expect(departsReels(lus(etatP(AVANT, [P({ enabled: false })])), 'Nuit', '2027-06-07')).toEqual([]);
    expect(departsReels(lus(etatP(AVANT, [P({ days: [] })])), 'Nuit', '2027-06-07')).toEqual([]);
  });
  it('jours pairs, impairs (31 compris ou non), tous les N jours (peut-être chaque jour)', () => {
    const vieux = '2027-05-01T00:00:00+00:00';
    const pour = (type: string, d: string) => departsReels(lus(etatP(vieux, [P({ type, days: undefined })])), 'Nuit', d);
    expect([pour('even_days', '2027-06-08'), pour('even_days', '2027-06-07'), pour('odd_days', '2027-05-31'), pour('odd_days_not_31', '2027-05-31')]).toEqual([['22:00'], [], ['22:00'], []]);
    expect(pour('interval', '2027-06-08')).toEqual(['22:00']);
    expect(pour('nouveau_type', '2027-06-08')).toBeNull();
  });
  it('heures changées à midi : l\'ancienne le matin, la nouvelle le soir ; une heure ajoutée après coup ne compte pas', () => {
    const l = lus(etatP(AVANT, [P({ start_times: ['06:00', '23:00'] })]), etatP('2027-06-07T10:00:00+00:00', [P({ start_times: ['07:00', '21:00'] })]));
    expect(departsReels(l, 'Nuit', '2027-06-07')).toEqual(['06:00', '21:00']);
  });
  it('pas connu : jour d\'avant la première lecture, programme introuvable, en double ou renommé', () => {
    const l = lus(etatP('2027-06-08T10:00:00+00:00', [P()]));
    expect([departsReels(l, 'Nuit', '2027-06-08'), departsReels(l, 'Nuit', '2027-06-10')]).toEqual([null, ['22:00']]);
    expect([departsReels(l, 'nuit', '2027-06-10'), departsReels(undefined, 'Nuit', '2027-06-10'), departsReels(lus(etatP(AVANT, [P(), P()])), 'Nuit', '2027-06-07')]).toEqual([null, null, null]);
  });
  it('capteur indisponible au milieu : les programmes lus avant valent toujours ; heure illisible : programme ignoré', () => {
    const l = lus(etatP(AVANT, [P()]), { ...etatP('2027-06-09T10:00:00+00:00', undefined), state: 'unavailable', attributes: {} });
    expect(departsReels(l, 'Nuit', '2027-06-10')).toEqual(['22:00']);
    expect(departsReels(lus(etatP(AVANT, [P({ start_times: ['25:00'] })])), 'Nuit', '2027-06-07')).toBeNull();
    // Jours absents ou écrits autrement : pas connu, jamais « aucun départ ».
    for (const days of [undefined, ['lundi'], [1]]) expect(departsReels(lus(etatP(AVANT, [P({ days })])), 'Nuit', '2027-06-07')).toBeNull();
  });
  it('lecture : 401, réseau ou réponse illisible → null (la config sert) ; faux fichier absent → null', async () => {
    const d = { source: 'vrai' as const, env: { HA_URL: HA, HA_JETON: JETON }, racine: racine(), entites: ['sensor.poiriers_programmation'], debut: DEBUT, fin: FIN };
    expect(await lireProgrammes({ ...d, fetchImpl: async () => ({ ok: false, status: 401, json: async () => [] }) })).toBeNull();
    expect(await lireProgrammes({ ...d, fetchImpl: async () => { throw new Error('non'); } })).toBeNull();
    expect(await lireProgrammes({ ...d, fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({}) }) })).toBeNull();
    expect(await lireProgrammes({ ...d, source: 'faux' })).toBeNull();
  });
});

describe('jour du calcul et départs réels dans les arrosages (lot 27c-bis)', () => {
  const base = { nonLu: null, ouvertureMaxMin: 240, indisponibleMaxMin: 120, intensite: () => 9, departs: { heures: ['09:00'], jours: 'tous' as const } };
  const ferme = { etat: 'closed', instant: '2027-06-11T22:00:00.000Z' };
  it('nuit à cheval sur minuit, calcul à 07:00 : 26 min samedi (3,9 mm), 74 min dimanche (11,1 mm), ouverture mesurée en entier', () => {
    const etats = [ferme, { etat: 'open', instant: '2027-06-12T21:34:00.000Z' }, { etat: 'closed', instant: '2027-06-12T23:14:00.000Z' }];
    const r = arrosagesDesJours({ ...base, etats, jours: ['2027-06-12', '2027-06-13'], finLecture: Date.parse('2027-06-13T05:00:00Z') });
    proche(r['2027-06-12']!.ouvertures[0]!.mm, 3.9);
    proche(r['2027-06-13']!.ouvertures[0]!.mm, 11.1);
  });
  it('départ de 09:00 pas encore passé à 07:00 : une vanne indisponible à l\'instant ne rend pas ce jour inconnu ; à 10:00, si', () => {
    const etats = [ferme, { etat: 'unavailable', instant: '2027-06-13T04:30:00.000Z' }];
    const a = (fin: string) => arrosagesDesJours({ ...base, etats, jours: ['2027-06-12', '2027-06-13'], finLecture: Date.parse(fin) })['2027-06-13']!;
    expect(a('2027-06-13T05:00:00Z')).toMatchObject({ connus: true, ouvertures: [] });
    expect(a('2027-06-13T08:00:00Z')).toMatchObject({ connus: false, raison: 'indisponible au départ de 09:00' });
  });
  it('vanne ouverte au moment du calcul : l\'eau coulée jusque-là', () => {
    const etats = [ferme, { etat: 'open', instant: '2027-06-13T04:40:00.000Z' }];
    const r = arrosagesDesJours({ ...base, etats, jours: ['2027-06-12', '2027-06-13'], finLecture: Date.parse('2027-06-13T05:00:00Z') });
    proche(r['2027-06-13']!.ouvertures[0]!.mm, 3);
  });
  it('indisponible 20 min à 09:00 (config) mais le vrai départ est à 11:00 : jour connu ; et l\'inverse : inconnu', () => {
    const jour = '2027-06-12';
    const coupure = (de: string, a: string) => [ferme, { etat: 'unavailable', instant: `${jour}T${de}:00.000Z` }, { etat: 'closed', instant: `${jour}T${a}:00.000Z` }];
    const lire = (etats: Array<{ etat: string; instant: string }>, reels: string[] | null) => arrosagesDesJours({ ...base, etats, jours: [jour], reels: () => reels })[jour]!;
    expect(lire(coupure('06:50', '07:10'), null).raison).toBe('indisponible au départ de 09:00');
    expect(lire(coupure('06:50', '07:10'), ['11:00']).connus).toBe(true);
    expect(lire(coupure('08:50', '09:10'), ['11:00']).raison).toBe('indisponible au départ de 11:00');
    expect(lire(coupure('06:50', '07:10'), []).connus).toBe(true);
  });
  it('bilan complet : deux GET permis (vannes, programmes) jusqu\'à l\'heure du calcul ; eau du jour hors du journal ; heure réelle utilisée', async () => {
    const d = racine();
    const appels: URL[] = [];
    const entrees = await entreesFaux(d);
    const champ2 = entrees.solem!.programmes.find((p) => p.stations.some((s) => s.vanne === 'valve.exemple_champ_2'))!;
    const capteur = champ2.interrupteur.replace('switch.', 'sensor.').replace('_arrosage_active', '_programmation');
    const reponse = (JSON.parse(readFileSync(path.join(d, 'exemples', 'ha-historique-faux', 'history.json'), 'utf8')) as { reponse: Array<Array<Record<string, string>>> }).reponse;
    reponse.find((l) => l[0]!.entity_id === 'valve.exemple_serre_1')!.push({ state: 'open', last_changed: '2027-06-13T01:00:00+00:00' }, { state: 'closed', last_changed: '2027-06-13T01:30:00+00:00' });
    const b = await preparerBilanSol({
      racine: d, env: { ...ENV_DEV, SOURCE_HA_HISTORIQUE: 'vrai', HA_URL: HA, HA_JETON: JETON }, date: '2027-06-13', maintenant: new Date('2027-06-13T05:00:00Z'), entrees, aBlanc: false,
      fetchHa: async (u) => {
        appels.push(u);
        const programmes = [[{ entity_id: capteur, state: 'x', last_updated: '2027-06-01T00:00:00+00:00', attributes: { programs: [P({ name: champ2.programme, days: ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'], start_times: ['20:00'] })] } }]];
        return { ok: true, status: 200, json: async () => (u.searchParams.get('filter_entity_id')!.startsWith('sensor.') ? programmes : reponse) };
      },
    });
    expect(appels.map((u) => u.searchParams.get('end_time'))).toEqual(['2027-06-13T05:00:00.000Z', '2027-06-13T05:00:00.000Z']);
    expect([adresseHistoriquePermise(appels[0]!, HA), adresseHistoriquePermise(appels[1]!, HA, 'programmes')]).toEqual([true, true]);
    // 30 min à 14 mm/h, le jour du calcul : pas dans le manque de la veille, dit à part.
    const serre = b.vannes.find((v) => v.vanne === 'valve.exemple_serre_1')!;
    proche(serre.eau_du_jour!.mm, 7);
    proche(serre.arrosage_7j_mm, 19.6);
    const sources = { otf: 'faux', meteo: 'faux', historique: 'vrai' } as const;
    expect(lireJour(d, sources, '2027-06-13')).toBeNull();
    // Champ 2 : indisponible à 09:30 (heure de la config), mais Solem partait à 20:00 : le jour est connu.
    expect(lireJour(d, sources, '2027-06-10')!.vannes['valve.exemple_champ_2']!.arrosages.connus).toBe(true);
    // Les autres programmes ne sont pas lus : la config sert, et c'est dit.
    expect(b.alertes.some((a) => a.startsWith('Pour information : départs réels de Solem pas lus') && !a.includes(`${capteur} « ${champ2.programme} »`))).toBe(true);
    const etat = JSON.parse(messagesBilan(lireEnvironnement('dev'), b).etats.find((m) => m.sujet.includes('exemple_serre_1'))!.charge) as Record<string, unknown>;
    expect(etat.arrosage_du_jour_mm).toBe(7);
  });
  it('lot 28 : vanne encore ouverte à la fin de la lecture, depuis son premier état ouvert ; fermée, indisponible ou pas lue : rien', () => {
    const e = (etat: string, h: string) => ({ etat, instant: `2027-06-13T${h}:00.000Z` });
    const fin = Date.parse('2027-06-13T05:00:00Z');
    expect(ouverteDepuis([e('closed', '01:00'), e('opening', '04:40'), e('open', '04:41')], fin)).toBe('2027-06-13T04:40:00.000Z');
    expect(ouverteDepuis([e('open', '04:40'), e('closed', '05:10')], fin)).toBe('2027-06-13T04:40:00.000Z');
    for (const l of [[e('open', '04:00'), e('closed', '04:40')], [e('open', '04:00'), e('unavailable', '04:40')], [], undefined]) expect(ouverteDepuis(l, fin)).toBeNull();
  });
  it('jour du calcul pas commencé (date de dev à venir) : rien lu de plus, pas d\'eau du jour', async () => {
    const d = racine();
    const b = await preparerBilanSol({ racine: d, env: ENV_DEV, date: '2027-06-13', maintenant: new Date('2026-12-22T08:00:00Z'), entrees: await entreesFaux(d), aBlanc: true });
    expect(b.vannes.every((v) => v.eau_du_jour === undefined)).toBe(true);
  });
});

describe('sécurité du bilan : lecture seule', () => {
  it('src/sol/ : aucune méthode autre que GET, aucun service de HA, aucun sujet hors du pont', () => {
    for (const f of readdirSync(path.join(RACINE, 'src', 'sol'))) {
      const texte = readFileSync(path.join(RACINE, 'src', 'sol', f), 'utf8');
      expect(texte, f).not.toMatch(/method:\s*'(POST|PUT|DELETE|PATCH)'/);
      expect(texte, f).not.toMatch(/\/api\/services|solem_irrigation\.|valve\.(open|close)|switch\.turn/);
      expect(texte, f).not.toMatch(/garden\//);
    }
  });
});
