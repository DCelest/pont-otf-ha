// Étape 8 (lot 14) : ce qui protège le service sur le NAS. Faux plan et faux broker ; aucun .env n'est lu.
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { RequeteFetch } from '../src/otf/client.ts';
import { cacheRecent, reserverLecture } from '../src/otf/reprise.ts';
import { faussesReponses } from '../src/otf/source.ts';
import type { HorlogeBoucle } from '../src/publication/boucle.ts';
import { commandePont, type OptionsEnvoi } from '../src/publication/commande.ts';
import { preparerPassage, type DemandePassage } from '../src/publication/passage.ts';
import { lireEnvironnement } from '../src/publication/sujets.ts';
import { demarrerFauxBroker, type FauxBroker } from './faux-broker.ts';

const RACINE = path.join(import.meta.dirname, '..');
/** 15 juin 2027, 02 h 30 à Paris. */
const NUIT = Date.parse('2027-06-15T00:30:00Z');
const H = 3600_000;
const MIN = 60_000;
const SERRE = 'pont-otf/vanne/exemple_serre_1';
const dossiers: string[] = [];

/** Une copie jetable : faux plan, et de vrais noms de fichiers de config (inventés) pour la prod. */
function racine(): string {
  const d = mkdtempSync(path.join(tmpdir(), 'pont-otf-service-'));
  dossiers.push(d);
  cpSync(path.join(RACINE, 'exemples'), path.join(d, 'exemples'), { recursive: true });
  cpSync(path.join(RACINE, 'config'), path.join(d, 'config'), { recursive: true, filter: (f) => !f.endsWith('.yaml') || f.endsWith('.exemple.yaml') });
  for (const n of ['zones', 'especes']) cpSync(path.join(d, 'config', `${n}.exemple.yaml`), path.join(d, 'config', `${n}.yaml`));
  return d;
}
afterAll(() => {
  for (const d of dossiers) rmSync(d, { recursive: true, force: true });
});

/** Un OTF servi depuis le faux plan, qui compte ses appels ; `panne` remplace la réponse. */
function otf(d: string, panne?: () => number | undefined) {
  const vrai = faussesReponses(path.join(d, 'exemples', 'otf-faux'));
  const compte = { appels: 0 };
  const fetchImpl: RequeteFetch = async (url, init) => {
    compte.appels += 1;
    const status = panne?.();
    return status ? { status, ok: false, json: async () => ({}) } : vrai(url, init);
  };
  return { fetchImpl, compte };
}

const demande = (d: string, plus: Partial<DemandePassage> = {}): DemandePassage => ({
  racine: d, env: { SOURCE_OTF: 'faux', OTF_SAISON: '2027' }, environnement: lireEnvironnement('dev'), memoire: { jetonRefuse: false }, maintenant: new Date(NUIT), ...plus,
});

/** Change la date de lecture du cache, comme s'il avait été lu il y a `heures` heures avant NUIT. */
function vieillir(d: string, heures: number, source = 'faux') {
  const f = path.join(d, 'donnees', `plan-otf-${source}.json`);
  writeFileSync(f, JSON.stringify({ ...JSON.parse(readFileSync(f, 'utf8')), lueLe: new Date(NUIT - heures * H).toISOString() }));
  return f;
}

describe('AD : un redémarrage ne relit pas OTF', () => {
  it('cache réutilisé sous 20 h (19 h 59 oui, 20 h non), même saison, jamais daté du futur', async () => {
    const d = racine();
    await preparerPassage(demande(d));
    const f = vieillir(d, 19 + 59 / 60);
    expect(cacheRecent(f, 2027, new Date(NUIT))).not.toBeNull();
    expect(cacheRecent(f, 2026, new Date(NUIT))).toBeNull();
    vieillir(d, 20);
    expect(cacheRecent(f, 2027, new Date(NUIT))).toBeNull();
    vieillir(d, -1);
    expect(cacheRecent(f, 2027, new Date(NUIT))).toBeNull();
  });

  it('au démarrage : 0 appel avec un plan de 2 h ; relu s\'il a 21 h', async () => {
    const d = racine();
    await preparerPassage(demande(d));
    vieillir(d, 2);
    const a = otf(d);
    const p = await preparerPassage(demande(d, { reutiliserCache: true, fetchImpl: a.fetchImpl }));
    expect([a.compte.appels, p.depuisCache, p.etat.etat]).toEqual([0, true, 'ok']);
    vieillir(d, 21);
    const b = otf(d);
    const q = await preparerPassage(demande(d, { reutiliserCache: true, fetchImpl: b.fetchImpl }));
    expect(b.compte.appels).toBeGreaterThan(5);
    expect(q.depuisCache).toBe(false);
  });

  it('plantage en boucle : 4 lectures interrompues (4 × 25 = 100 appels), la 5ᵉ est refusée ; reprise 23 h après', () => {
    const f = path.join(racine(), 'donnees', 'lectures.json');
    for (let i = 0; i < 4; i += 1) expect(reserverLecture(f, new Date(NUIT + i * MIN))).not.toBeNull();
    expect(reserverLecture(f, new Date(NUIT + 5 * MIN))).toBeNull();
    // Horloge qui recule : les notes « futures » comptent encore.
    expect(reserverLecture(f, new Date(NUIT - MIN))).toBeNull();
    expect(reserverLecture(f, new Date(NUIT + 23 * H))).not.toBeNull();
  });

  it('lectures terminées : on compte les appels réels (20 + 20 + 20 + 20 = 80, puis refus)', () => {
    const f = path.join(racine(), 'donnees', 'lectures.json');
    for (let i = 0; i < 4; i += 1) reserverLecture(f, new Date(NUIT + i * MIN))!.terminer(20);
    expect(reserverLecture(f, new Date(NUIT + 5 * MIN))).toBeNull();
  });

  it('donnees/ non modifiable : OTF n\'est pas lu', async () => {
    const d = racine();
    writeFileSync(path.join(d, 'donnees'), 'un fichier à la place du dossier');
    const a = otf(d);
    const p = await preparerPassage(demande(d, { limiterLectures: true, fetchImpl: a.fetchImpl }));
    expect(a.compte.appels).toBe(0);
    expect(p.etat.message).toContain('pas modifiable');
  });
});

describe('AE : la boucle réessaie', () => {
  /** Une horloge qui avance d'un coup ; `auSommeil` voit chaque attente. */
  function boucle(broker: FauxBroker | string, d: string, plus: { env?: Record<string, string>; depart?: number; nombre?: number; fetchImpl: RequeteFetch; auSommeil?: (ms: number, n: number) => Promise<void> }) {
    let t = plus.depart ?? NUIT;
    let passages = 0;
    const attentes: number[] = [];
    const lignes: string[] = [];
    const horloge: HorlogeBoucle = {
      maintenant: () => t,
      dormir: async (ms) => {
        if (ms > MIN) {
          attentes.push(ms / MIN);
          await plus.auSommeil?.(ms, attentes.length);
        }
        t += ms;
      },
    };
    const options: OptionsEnvoi = { delaiMs: 0, horloge, continuer: () => passages++ < (plus.nombre ?? 1), fetchImpl: plus.fetchImpl };
    const lancer = () =>
      commandePont(
        {
          racine: d,
          args: ['--surveiller'],
          ecrire: (l) => lignes.push(l),
          env: { SOURCE_OTF: 'vrai', OTF_SAISON: '2027', PONT_ENV: 'prod', MQTT_URL: typeof broker === 'string' ? broker : broker.url, ...plus.env },
        },
        options,
      );
    return { lancer, attentes, lignes, heure: () => t };
  }
  const dernier = (b: FauxBroker, sujet: string) => JSON.parse(b.recus.filter((m) => m.sujet === sujet).at(-1)!.charge);

  it('OTF en panne : 3 essais à 30 min d\'écart, puis `erreur`, avec les Kc du dernier plan', async () => {
    const d = racine();
    await preparerPassage(demande(d, { env: { SOURCE_OTF: 'vrai', OTF_SAISON: '2027' }, fetchImpl: otf(d).fetchImpl }));
    vieillir(d, 26, 'vrai');
    const broker = await demarrerFauxBroker();
    const panne = otf(d, () => 500);
    const b = boucle(broker, d, { fetchImpl: panne.fetchImpl });
    await b.lancer();
    expect(panne.compte.appels).toBe(3); // /me refusé à chaque essai
    expect(b.attentes.slice(0, 2)).toEqual([30, 30]);
    expect(broker.recus.filter((m) => m.sujet === 'pont-otf/etat').map((m) => JSON.parse(m.charge).etat)).toEqual(['perime', 'perime', 'erreur']);
    expect(dernier(broker, SERRE).kc).toBe(0.747);
    await broker.fermer();
  });

  it('OTF revenu au 2ᵉ essai : `ok`', async () => {
    const d = racine();
    const broker = await demarrerFauxBroker();
    let n = 0;
    const a = otf(d, () => (n++ === 0 ? 503 : undefined));
    const b = boucle(broker, d, { fetchImpl: a.fetchImpl });
    await b.lancer();
    expect(b.attentes[0]).toBe(30);
    expect(dernier(broker, 'pont-otf/etat').etat).toBe('ok');
    await broker.fermer();
  });

  it.each([
    ['jeton refusé (401)', 401],
    ['route inconnue (404)', 404],
  ])('%s : un seul appel, `erreur` tout de suite', async (_nom, status) => {
    const d = racine();
    const broker = await demarrerFauxBroker();
    const a = otf(d, () => status);
    const b = boucle(broker, d, { fetchImpl: a.fetchImpl });
    await b.lancer();
    expect(a.compte.appels).toBe(1);
    expect(dernier(broker, 'pont-otf/etat').etat).toBe('erreur');
    await broker.fermer();
  });

  it.each([
    ['429 à la minute : 3 essais', 'rate_limit_minute', 3],
    ['429 du quota du jour : aucun nouvel essai', 'rate_limit_day', 1],
  ])('%s', async (_nom, code, attendus) => {
    const d = racine();
    const broker = await demarrerFauxBroker();
    let appels = 0;
    const fetchImpl: RequeteFetch = async () => {
      appels += 1;
      return { status: 429, ok: false, json: async () => ({ code }) };
    };
    await boucle(broker, d, { fetchImpl }).lancer();
    expect(appels).toBe(attendus);
    expect(dernier(broker, 'pont-otf/etat').etat).toBe('erreur');
    await broker.fermer();
  });

  it('démarrage à 01 h 00, broker éteint : 5 envois jusqu\'à 02 h 15, puis la nuit de 02 h 30 a bien lieu (6 envois)', async () => {
    const d = racine();
    const a = otf(d);
    const b = boucle((await brokerEteint()).url, d, { fetchImpl: a.fetchImpl, depart: Date.parse('2027-06-14T23:00:00Z'), nombre: 2 });
    await b.lancer();
    expect(b.lignes.filter((l) => l.includes('Nouvel envoi'))).toHaveLength(5 + 6);
    const lectures = JSON.parse(readFileSync(path.join(d, 'donnees', 'lectures-otf-vrai.json'), 'utf8')) as { quand: string }[];
    expect(lectures.map((l) => l.quand)).toEqual(['2027-06-14T23:00:00.000Z', '2027-06-15T00:30:00.000Z']);
  });

  /** Un port libre où rien n'écoute, pour un broker éteint qu'on pourra rallumer. */
  async function brokerEteint(): Promise<{ url: string; port: number }> {
    const b = await demarrerFauxBroker();
    await b.fermer();
    return { url: b.url, port: Number(new URL(b.url).port) };
  }

  it('broker éteint à 02 h 30, rallumé au 2ᵉ quart d\'heure : envoyé à 03 h 00, OTF lu une seule fois', async () => {
    const d = racine();
    const eteint = await brokerEteint();
    let broker: FauxBroker | undefined;
    const a = otf(d);
    const b = boucle(eteint.url, d, {
      fetchImpl: a.fetchImpl,
      auSommeil: async (_ms, n) => void (n === 2 && (broker = await demarrerFauxBroker({ port: eteint.port }))),
    });
    await b.lancer();
    const une = otf(racine());
    await preparerPassage(demande(racine(), { fetchImpl: une.fetchImpl }));
    expect(a.compte.appels).toBe(une.compte.appels); // une seule lecture complète
    expect(b.attentes.slice(0, 2)).toEqual([15, 15]);
    expect(dernier(broker!, SERRE).kc).toBe(0.747);
    await broker!.fermer();
  });

  it('broker éteint toute la nuit : 6 nouveaux envois (dernier à 04 h 00), puis abandon', async () => {
    const d = racine();
    const b = boucle((await brokerEteint()).url, d, { fetchImpl: otf(d).fetchImpl });
    await b.lancer();
    expect(b.attentes.slice(0, 6)).toEqual([15, 15, 15, 15, 15, 15]);
    expect(b.lignes.join('\n')).toContain('Envoi abandonné');
    expect(b.lignes.filter((l) => l.includes('Nouvel envoi'))).toHaveLength(6);
  });

  it('prod sans zones.yaml, ou sans OTF_SAISON : `erreur` sans appel à OTF', async () => {
    const d = racine();
    rmSync(path.join(d, 'config', 'zones.yaml'));
    const env = { SOURCE_OTF: 'vrai', OTF_SAISON: '2027' };
    const a = otf(d);
    const p = await preparerPassage(demande(d, { env, environnement: lireEnvironnement('prod'), fetchImpl: a.fetchImpl }));
    expect([p.etat.etat, a.compte.appels]).toEqual(['erreur', 0]);
    expect(p.etat.message).toContain('config/zones.yaml manque');
    const e = racine();
    const q = await preparerPassage(demande(e, { env: { SOURCE_OTF: 'vrai' }, environnement: lireEnvironnement('prod'), fetchImpl: a.fetchImpl }));
    expect([q.etat.message, a.compte.appels]).toEqual(['OTF_SAISON est vide dans .env.', 0]);
  });
});

describe('AF : vanne retirée ou renommée', () => {
  const sansChamp2 = (d: string) => {
    const f = path.join(d, 'config', 'zones.yaml');
    const t = readFileSync(f, 'utf8').replace(/ {2}- entite: valve\.exemple_champ_2[\s\S]*?(?= {2}- entite: valve\.exemple_verger_1)/, '');
    writeFileSync(f, t.replace('"Bruyère 3"]', '"Bruyère 3", "Bruyère 4"]'));
  };
  const passer = (d: string, broker: FauxBroker, lignes: string[] = []) => {
    const a = otf(d);
    let n = 0;
    let t = NUIT;
    return commandePont(
      { racine: d, args: ['--surveiller'], ecrire: (l) => lignes.push(l), env: { SOURCE_OTF: 'vrai', OTF_SAISON: '2027', PONT_ENV: 'prod', MQTT_URL: broker.url } },
      { delaiMs: 0, fetchImpl: a.fetchImpl, horloge: { maintenant: () => t, dormir: async (ms) => void (t += ms) }, continuer: () => n++ < 1 },
    );
  };
  const champ2 = (b: FauxBroker) => [...b.retenus.keys()].filter((s) => s.includes('champ_2'));

  it('les 4 discovery de la vanne disparue (et les 2 de son plan, et l\'état retenu du plan) sont vidées une fois, avec une ligne et une information', async () => {
    const d = racine();
    const broker = await demarrerFauxBroker();
    broker.retenus.set('homeassistant/sensor/pont_otf_dev/exemple_champ_2_kc/config', '{}');
    await passer(d, broker);
    expect(champ2(broker)).toHaveLength(5); // 4 en prod, 1 de dev
    sansChamp2(d);
    broker.recus.length = 0;
    const lignes: string[] = [];
    await passer(d, broker, lignes);
    expect(broker.recus.filter((m) => m.charge === '').map((m) => m.sujet)).toEqual([
      ...['kc', 'culture_principale', 'culture_kc_max', 'part_cultivee', 'besoin_semaine', 'duree_proposee'].map((o) => `homeassistant/sensor/pont_otf/exemple_champ_2_${o}/config`),
      'pont-otf/plan/exemple_champ_2',
    ]);
    // La prod ne touche jamais au dev.
    expect(champ2(broker)).toEqual(['homeassistant/sensor/pont_otf_dev/exemple_champ_2_kc/config']);
    expect(broker.recus.every((m) => !m.sujet.includes('pont_otf_dev') && !m.sujet.startsWith('pont-otf-dev/'))).toBe(true);
    expect(lignes.join('\n')).toContain('capteurs retirés : exemple_champ_2');
    expect(JSON.parse(broker.recus.find((m) => m.sujet === 'pont-otf/alertes')!.charge).informations.join()).toContain('exemple_champ_2');
    broker.recus.length = 0;
    await passer(d, broker);
    expect(broker.recus.filter((m) => m.charge === '')).toEqual([]);
    await broker.fermer();
  });

  it('zones.yaml en erreur : rien n\'est retiré', async () => {
    const d = racine();
    const broker = await demarrerFauxBroker();
    await passer(d, broker);
    writeFileSync(path.join(d, 'config', 'zones.yaml'), 'vannes: []\n');
    broker.recus.length = 0;
    await passer(d, broker);
    expect(broker.recus.filter((m) => m.charge === '')).toEqual([]);
    expect(champ2(broker)).toHaveLength(4);
    expect(existsSync(path.join(d, 'donnees', 'vannes-publiees-prod.json'))).toBe(true);
    await broker.fermer();
  });
});
