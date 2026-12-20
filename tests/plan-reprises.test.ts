// Lot 22, IE : nouvelles tentatives du calcul du plan quand Open-Meteo est en panne. Faux plan, réponses météo
// simulées, faux broker, horloge simulée : aucun .env lu, aucun appel à OTF, à Open-Meteo, à HA ni à un vrai broker.
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { ErreurMeteo, lireRetryAfter, pannePassagere, type RequeteMeteo } from '../src/meteo/client.ts';
import type { PlanSemaine } from '../src/plan/calcul.ts';
import { preparerPlan, prochaineTentative, tachePlan } from '../src/plan/commande.ts';
import { lireReglagesMqtt } from '../src/publication/mqtt.ts';
import { lireEnvironnement } from '../src/publication/sujets.ts';
import { demarrerFauxBroker } from './faux-broker.ts';

const RACINE = path.join(import.meta.dirname, '..');
const dossiers: string[] = [];
afterAll(() => {
  for (const d of dossiers) rmSync(d, { recursive: true, force: true });
});

/** Copie jetable : faux plan, fausse météo, modèles de config seulement. */
function racine(): string {
  const d = mkdtempSync(path.join(tmpdir(), 'pont-otf-reprises-'));
  dossiers.push(d);
  cpSync(path.join(RACINE, 'exemples'), path.join(d, 'exemples'), { recursive: true });
  cpSync(path.join(RACINE, 'config'), path.join(d, 'config'), { recursive: true, filter: (f) => !f.endsWith('.yaml') || f.endsWith('.exemple.yaml') });
  return d;
}
// Coordonnées inventées (0, 0) : elles ne servent qu'à fabriquer l'adresse, jamais appelée (réseau simulé).
const ENV = { PONT_ENV: 'dev', SOURCE_OTF: 'faux', SOURCE_METEO: 'faux', OTF_SAISON: '2027', METEO_LATITUDE: '0', METEO_LONGITUDE: '0' };
/** Dimanche 13 juin 2027 18 h 00 et mercredi 16 juin 7 h 00, heure de Paris (été, UTC+2). */
const DIMANCHE_18H = new Date('2027-06-13T16:00:00Z');
const MERCREDI_7H = new Date('2027-06-16T05:00:00Z');
const MIN = 60_000;
const FORECAST = JSON.parse(readFileSync(path.join(RACINE, 'exemples', 'meteo-faux', 'forecast.json'), 'utf8')) as unknown;

/** Une réponse simulée par appel ; chaque appel note l'heure (minutes après le rendez-vous). */
function reseau(reponses: Array<number | 'reseau' | { status: number; retryAfter: string }>, horloge: () => number, debut: Date) {
  const appels: number[] = [];
  const fetchMeteo: RequeteMeteo = async () => {
    appels.push((horloge() - debut.getTime()) / MIN);
    const r = reponses[Math.min(appels.length - 1, reponses.length - 1)]!;
    if (r === 'reseau') throw new TypeError('fetch failed');
    const status = typeof r === 'number' ? r : r.status;
    const entetes = typeof r === 'number' ? {} : { 'retry-after': r.retryAfter };
    return { ok: status === 200, status, json: async () => FORECAST, headers: { get: (n: string) => entetes[n as 'retry-after'] ?? null } };
  };
  return { appels, fetchMeteo };
}

describe('Open-Meteo : panne passagère ou refus', () => {
  it('réseau, délai, 500 à 599 : nouvelle tentative ; 4xx (dont 429), coordonnées, réponse illisible : non', () => {
    expect(pannePassagere(new ErreurMeteo('reseau', ''))).toBe(true);
    expect(pannePassagere(new ErreurMeteo('delai', ''))).toBe(true);
    for (const status of [500, 502, 503, 504]) expect(pannePassagere(new ErreurMeteo('statut', '', { status }))).toBe(true);
    for (const status of [400, 404, 429]) expect(pannePassagere(new ErreurMeteo('statut', '', { status }))).toBe(false);
    expect(pannePassagere(new ErreurMeteo('coordonnees', ''))).toBe(false);
    expect(pannePassagere(new ErreurMeteo('forme', ''))).toBe(false);
    expect(pannePassagere(new Error('Open-Meteo a répondu 503.'))).toBe(false);
  });

  it('Retry-After : secondes, ou date HTTP (90 s plus tard → 90) ; absent, illisible ou passé : null', () => {
    const t = new Date('2027-06-13T16:00:00Z');
    expect(lireRetryAfter('120', t)).toBe(120);
    expect(lireRetryAfter('Sun, 13 Jun 2027 16:01:30 GMT', t)).toBe(90);
    expect(lireRetryAfter('Sun, 13 Jun 2027 15:59:00 GMT', t)).toBeNull();
    expect(lireRetryAfter('bientôt', t)).toBeNull();
    expect(lireRetryAfter('-5', t)).toBeNull();
    expect(lireRetryAfter(null, t)).toBeNull();
  });

  it('le 503 donne le code et l\'attente demandée, sans l\'adresse (elle contient les coordonnées)', async () => {
    const d = racine();
    const { fetchMeteo } = reseau([{ status: 503, retryAfter: '600' }], () => DIMANCHE_18H.getTime(), DIMANCHE_18H);
    const plan = await preparerPlan({ racine: d, env: ENV, type: 'dimanche', date: '2027-06-13', lecture: 'charger', fetchMeteo, maintenant: DIMANCHE_18H });
    expect(plan.erreur).toBe('Open-Meteo a répondu 503.');
  });
});

describe('heures des nouvelles tentatives (+10, +20, +40, +60 min ; 19 h 45 le dimanche, 9 h le mercredi)', () => {
  const apres = (rdv: Date, type: 'dimanche' | 'mercredi', min: number, attenteS: number | null = null) => {
    const t = prochaineTentative(rdv, type, rdv.getTime() + min * MIN, attenteS);
    return t === null ? null : (t.getTime() - rdv.getTime()) / MIN;
  };

  it('dimanche : 18 h 10, 18 h 20, 18 h 40, 19 h 00, puis plus rien', () => {
    expect([0.02, 10.02, 20.02, 40.02, 60.02].map((m) => apres(DIMANCHE_18H, 'dimanche', m))).toEqual([10, 20, 40, 60, null]);
    expect(prochaineTentative(DIMANCHE_18H, 'dimanche', DIMANCHE_18H.getTime(), null)?.toISOString()).toBe('2027-06-13T16:10:00.000Z');
  });

  it('tâche partie en retard (PC sorti de veille à 18 h 35) : 18 h 40 puis 19 h 00 ; à 19 h 50 : aucune', () => {
    expect(apres(DIMANCHE_18H, 'dimanche', 35)).toBe(40);
    expect(apres(DIMANCHE_18H, 'dimanche', 110)).toBeNull();
  });

  it('Retry-After : 1 500 s à 18 h 00 → 18 h 25 (la tentative de 18 h 10 est sautée) ; 100 s → 18 h 10 inchangé', () => {
    expect(apres(DIMANCHE_18H, 'dimanche', 0, 1500)).toBe(25);
    expect(apres(DIMANCHE_18H, 'dimanche', 0, 100)).toBe(10);
  });

  it('Retry-After au-delà de la limite : 6 600 s (110 min) → rien le dimanche (19 h 50), 8 h 50 le mercredi', () => {
    expect(apres(DIMANCHE_18H, 'dimanche', 0, 6600)).toBeNull();
    expect(apres(MERCREDI_7H, 'mercredi', 0, 6600)).toBe(110);
    expect(apres(DIMANCHE_18H, 'dimanche', 0, 6300)).toBe(105); // 19 h 45 pile : permis
  });
});

describe('tâche du plan avec nouvelles tentatives', () => {
  async function lancer(reponses: Parameters<typeof reseau>[0], options: { reprises?: boolean; rdv?: Date } = {}) {
    const d = racine();
    // Plan OTF gardé, comme après le passage de 02 h 30 (faux plan seulement).
    await preparerPlan({ racine: d, env: ENV, type: 'dimanche', date: '2027-06-13', lecture: 'charger' });
    const broker = await demarrerFauxBroker();
    const rdv = options.rdv ?? DIMANCHE_18H;
    let t = rdv.getTime();
    const sommeils: number[] = [];
    const { appels, fetchMeteo } = reseau(reponses, () => t, rdv);
    const lignes: string[] = [];
    const env = { ...ENV, MQTT_URL: broker.url };
    const plansPublies = () => broker.recus.filter((m) => m.sujet === 'pont-otf-dev/plan_semaine').map((m) => JSON.parse(m.charge) as PlanSemaine);
    try {
      await tachePlan(
        { racine: d, env, args: [], ecrire: (l) => lignes.push(l) },
        lireEnvironnement('dev'), lireReglagesMqtt(env), rdv,
        { delaiMs: 0, fetchMeteo, reprises: options.reprises ?? true, horloge: { maintenant: () => t, dormir: async (ms) => { sommeils.push(ms / MIN); t += ms; } } },
      );
    } finally {
      await broker.fermer();
    }
    return { appels, lignes, sommeils, publies: plansPublies(), retenu: JSON.parse(broker.retenus.get('pont-otf-dev/plan_semaine')!) as PlanSemaine };
  }

  it('503 puis 200 : erreur publiée à 18 h 00, plan calculé et publié à 18 h 10', async () => {
    const r = await lancer([503, 200]);
    expect(r.appels).toEqual([0, 10]);
    expect(r.publies.map((p) => p.erreur)).toEqual(['Open-Meteo a répondu 503.', null]);
    expect(r.retenu).toMatchObject({ erreur: null, type: 'dimanche', semaine: '2027-06-14', calcule_le: '2027-06-13T16:10:00.000Z', stations: 2 });
    expect(r.lignes).toContain('Open-Meteo a répondu 503. Nouvelle tentative du calcul à 18:10 (heure de Paris).');
    expect(r.lignes).toContain('Calcul réussi à la 2ᵉ tentative.');
  });

  it('5 échecs (réseau, 502, 503, 504, 500) : 5 appels à 18 h 00, 10, 20, 40, 19 h 00 ; le capteur reste en erreur', async () => {
    const r = await lancer(['reseau', 502, 503, 504, 500]);
    expect(r.appels).toEqual([0, 10, 20, 40, 60]);
    expect(r.sommeils).toEqual([10, 10, 20, 20]);
    expect(r.retenu.erreur).toBe('Open-Meteo a répondu 500.');
    expect(r.retenu.envois).toEqual([]);
    expect(r.lignes[0]).toBe('Open-Meteo injoignable. Nouvelle tentative du calcul à 18:10 (heure de Paris).');
    expect(r.lignes).toContain('Plan toujours non calculé après 5 tentatives : le capteur reste en erreur.');
    // L'erreur n'est publiée que deux fois : tout de suite, puis à la fin.
    expect(r.publies.map((p) => p.erreur)).toEqual(['Open-Meteo injoignable.', 'Open-Meteo a répondu 500.']);
  });

  it('mercredi : mêmes heures (7 h 10 … 8 h 00), dernière avant 9 h', async () => {
    const r = await lancer([503, 503, 503, 503, 503], { rdv: MERCREDI_7H });
    expect(r.appels).toEqual([0, 10, 20, 40, 60]);
    expect(r.retenu).toMatchObject({ type: 'mercredi', erreur: 'Open-Meteo a répondu 503.' });
  });

  it('Retry-After respecté : 503 « 1500 » → nouvelle tentative à 18 h 25, puis 200', async () => {
    const r = await lancer([{ status: 503, retryAfter: '1500' }, 200]);
    expect(r.appels).toEqual([0, 25]);
    expect(r.lignes).toContain("Open-Meteo a répondu 503. Nouvelle tentative du calcul à 18:25 (heure de Paris) (Open-Meteo demande d'attendre 1500 s).");
    expect(r.retenu.erreur).toBeNull();
  });

  it('4xx (404, 429) : aucune nouvelle tentative, erreur publiée une fois', async () => {
    for (const status of [404, 429]) {
      const r = await lancer([status, 200]);
      expect(r.appels).toEqual([0]);
      expect(r.sommeils).toEqual([]);
      expect(r.publies.map((p) => p.erreur)).toEqual([`Open-Meteo a répondu ${status}.`]);
    }
  });

  it('PC sorti de veille après 19 h 45 pendant l\'attente : pas de tentative en retard, erreur gardée', async () => {
    const d = racine();
    await preparerPlan({ racine: d, env: ENV, type: 'dimanche', date: '2027-06-13', lecture: 'charger' });
    let t = DIMANCHE_18H.getTime();
    const { appels, fetchMeteo } = reseau([503, 200], () => t, DIMANCHE_18H);
    const lignes: string[] = [];
    await tachePlan(
      { racine: d, env: ENV, args: [], ecrire: (l) => lignes.push(l) }, lireEnvironnement('dev'), null, DIMANCHE_18H,
      { fetchMeteo, reprises: true, horloge: { maintenant: () => t, dormir: async () => { t = DIMANCHE_18H.getTime() + 120 * MIN; } } },
    );
    expect(appels).toEqual([0]);
    expect(lignes).toContain('Réveil après 19:45 : pas de nouvelle tentative, le capteur reste en erreur.');
  });

  it('bouton « Recalculer » (sans reprises) : un seul appel, même en panne', async () => {
    const r = await lancer([503, 200], { reprises: false });
    expect(r.appels).toEqual([0]);
    expect(r.retenu.erreur).toBe('Open-Meteo a répondu 503.');
  });
});
