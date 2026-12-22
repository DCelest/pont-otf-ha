// Lot 15 : ha:retirer (BA), journal et dernier passage dans donnees/ (BB, BC). Faux plan et faux broker.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { RequeteFetch } from '../src/otf/client.ts';
import { faussesReponses } from '../src/otf/source.ts';
import { commandePont, commandeRetirer } from '../src/publication/commande.ts';
import { ecrireBilan, ecrireJournal, fichierBilan, fichierJournal, masquer, TAILLE_JOURNAL_MAX, type Bilan } from '../src/publication/suivi.ts';
import type { Appel } from '../src/zones/commandes.ts';
import { demarrerFauxBroker, type FauxBroker } from './faux-broker.ts';

const RACINE = path.join(import.meta.dirname, '..');
/** 15 juin 2027, 02 h 30 à Paris. */
const NUIT = Date.parse('2027-06-15T00:30:00Z');
const dossiers: string[] = [];
let broker: FauxBroker;

beforeEach(async () => void (broker = await demarrerFauxBroker()));
afterEach(async () => broker.fermer());
afterAll(() => {
  for (const d of dossiers) rmSync(d, { recursive: true, force: true });
});

function racine(): string {
  const d = mkdtempSync(path.join(tmpdir(), 'pont-otf-suivi-'));
  dossiers.push(d);
  cpSync(path.join(RACINE, 'exemples'), path.join(d, 'exemples'), { recursive: true });
  cpSync(path.join(RACINE, 'config'), path.join(d, 'config'), { recursive: true, filter: (f) => !f.endsWith('.yaml') || f.endsWith('.exemple.yaml') });
  for (const n of ['zones', 'especes']) cpSync(path.join(d, 'config', `${n}.exemple.yaml`), path.join(d, 'config', `${n}.yaml`));
  return d;
}

const lignes: string[] = [];
function appel(d: string, env: Record<string, string> = {}, args: string[] = []): Appel {
  return { racine: d, args, ecrire: (l) => lignes.push(l), env: { SOURCE_OTF: 'faux', OTF_SAISON: '2027', MQTT_URL: broker.url, ...env } };
}
const bilan = (d: string) => JSON.parse(readFileSync(fichierBilan(d), 'utf8')) as Bilan;
const journal = (d: string) => readFileSync(fichierJournal(d), 'utf8');

/** Un passage de la boucle en prod, à 02 h 30, avec une horloge qui avance d'un coup. */
function boucle(d: string, fetchImpl: RequeteFetch, env: Record<string, string> = {}, auSommeil?: () => void) {
  let t = NUIT;
  let n = 0;
  return commandePont(appel(d, { SOURCE_OTF: 'vrai', PONT_ENV: 'prod', ...env }, ['--surveiller']), {
    delaiMs: 0,
    fetchImpl,
    continuer: () => n++ < 1,
    horloge: { maintenant: () => t, dormir: async (ms) => { if (ms > 60_000) auSommeil?.(); t += ms; } },
  });
}
const otf = (d: string) => faussesReponses(path.join(d, 'exemples', 'otf-faux'));

describe('BA : ha:retirer avec le faux plan', () => {
  it('retire aussi les vraies vannes, même si le broker ne rend rien : 4 communs (plan compris) + 6 × 8 vannes + état + 7 états du plan + 6 du bilan = 66', async () => {
    const d = racine();
    // zones.yaml de la ferme : une vanne inconnue de l'exemple (inventée) ; une autre seulement dans donnees/.
    writeFileSync(path.join(d, 'config', 'zones.yaml'), 'vannes:\n  - entite: valve.invente_ferme\n');
    ecrireJournal(d, 'x'); // crée donnees/
    writeFileSync(path.join(d, 'donnees', 'vannes-publiees-dev.json'), '["invente_ancienne"]');
    lignes.length = 0;
    expect(await commandeRetirer(appel(d), 100)).toBe(0);
    const vides = broker.recus.map((m) => m.sujet);
    expect(vides).toContain('homeassistant/sensor/pont_otf_dev/invente_ferme_kc/config');
    expect(vides).toContain('homeassistant/sensor/pont_otf_dev/invente_ancienne_kc/config');
    expect(vides).toContain('homeassistant/sensor/pont_otf_dev/exemple_serre_1_kc/config');
    expect(vides).toContain('pont-otf-dev/etat');
    expect(broker.recus.every((m) => m.charge === '' && m.retain)).toBe(true);
    expect(vides).toContain('homeassistant/sensor/pont_otf_dev/plan_semaine/config');
    expect(vides).toContain('homeassistant/sensor/pont_otf_dev/invente_ferme_duree_proposee/config');
    expect(vides).toContain('pont-otf-dev/plan_semaine');
    expect(vides).toContain('homeassistant/button/pont_otf_dev/recalculer_plan/config');
    expect(vides).toContain('pont-otf-dev/plan/invente_ancienne');
    // Lot 23 : manque et remplissage par vanne, état retenu du bilan.
    expect(vides).toContain('homeassistant/sensor/pont_otf_dev/invente_ferme_manque/config');
    expect(vides).toContain('homeassistant/sensor/pont_otf_dev/exemple_serre_1_remplissage/config');
    expect(vides).toContain('pont-otf-dev/bilan/invente_ancienne');
    expect(vides).toHaveLength(4 + 6 * 8 + 1 + 1 + 6 + 1 + 6);
    expect(lignes.join()).toContain('67 sujets vidés');
  });
});

describe('BC : dernier-passage.json', () => {
  it('passage réussi : tous les champs, comptes identiques à ce qui est parti', async () => {
    const d = racine();
    await boucle(d, otf(d));
    const b = bilan(d);
    expect([b.environnement, b.etat, b.erreur, b.vannes, b.plan_du_cache]).toEqual(['prod', 'ok', null, 4, false]);
    expect(b.messages_envoyes).toBe(broker.recus.filter((m) => !m.sujet.includes('/reglage') && !m.sujet.includes('plan_semaine') && !m.sujet.startsWith('homeassistant/button/')).length);
    expect(b.calcule_le).toBe('2027-06-15T00:30:00.000Z');
    expect(b.nouveaux_essais).toEqual({ lecture_otf: 0, envoi: 0 });
    expect(b.appels_otf.ce_passage).toBeGreaterThan(5);
    expect(b.appels_otf.sur_23_h).toBe(b.appels_otf.ce_passage);
    expect(b.a_traiter!.texte).toHaveLength(b.a_traiter!.nombre);
    expect(b.informations!.texte).toHaveLength(b.informations!.nombre);
    expect(existsSync(`${fichierBilan(d)}.tmp`)).toBe(false);
  });

  it('OTF en panne : 2 nouveaux essais comptés, erreur dite', async () => {
    const d = racine();
    await boucle(d, async () => ({ status: 500, ok: false, json: async () => ({}) }));
    const b = bilan(d);
    expect([b.etat, b.vannes, b.nouveaux_essais.lecture_otf, b.appels_otf.ce_passage]).toEqual(['erreur', null, 2, 3]);
    expect(b.erreur).toContain('statut 500');
  });

  it('broker éteint : écrit pendant l\'attente puis à l\'abandon (6 nouveaux envois), sans secret ni adresse', async () => {
    const d = racine();
    const url = broker.url;
    await broker.fermer();
    const vus: (number | null)[] = [];
    await boucle(d, otf(d), { MQTT_URL: url, MQTT_MOT_DE_PASSE: 'mdp-invente', OTF_API_TOKEN: 'jeton-invente' }, () => vus.push(bilan(d).messages_envoyes));
    const b = bilan(d);
    expect(vus).toHaveLength(6);
    expect([b.etat, b.messages_envoyes, b.nouveaux_essais.envoi, b.vannes]).toEqual(['erreur', null, 6, 4]);
    expect(b.erreur).toContain('Broker MQTT injoignable');
    for (const texte of [journal(d), readFileSync(fichierBilan(d), 'utf8')]) {
      expect(texte).not.toMatch(/mdp-invente|jeton-invente|127\.0\.0\.1/);
    }
    expect(journal(d)).toContain('Envoi abandonné');
    broker = await demarrerFauxBroker();
  });

  it('réglage refusé avant tout passage : erreur dans le fichier et dans le journal', async () => {
    const d = racine();
    await expect(commandePont(appel(d, { MQTT_URL: '' }, ['--surveiller']))).rejects.toThrow('MQTT_URL');
    expect([bilan(d).etat, bilan(d).vannes]).toEqual(['erreur', null]);
    expect(bilan(d).erreur).toContain('MQTT_URL');
    expect(journal(d)).toContain('Échec : MQTT_URL');
  });

  it('à blanc : ni journal ni bilan', async () => {
    const d = racine();
    await commandePont(appel(d, {}, ['--a-blanc']));
    expect([existsSync(fichierBilan(d)), existsSync(fichierJournal(d))]).toEqual([false, false]);
  });

  it('journal et bilan impossibles à écrire : les messages partent quand même', async () => {
    const d = racine();
    // Des dossiers à la place des deux fichiers.
    mkdirSync(fichierJournal(d), { recursive: true });
    mkdirSync(fichierBilan(d));
    lignes.length = 0;
    await boucle(d, otf(d));
    expect(broker.recus.some((m) => m.sujet === 'pont-otf/vanne/exemple_serre_1')).toBe(true);
    expect(lignes.join()).toContain("dernier-passage.json n'est pas écrit");
  });

  it('donnees/ non modifiable : aucune erreur', () => {
    const d = racine();
    writeFileSync(path.join(d, 'donnees'), 'un fichier à la place du dossier');
    ecrireJournal(d, 'ligne');
    expect(ecrireBilan(d, {} as Bilan)).toBe(false);
  });
});

describe('BB : journal tournant', () => {
  it('les lignes de la console, datées à l\'heure de Paris', async () => {
    const d = racine();
    lignes.length = 0;
    await boucle(d, otf(d));
    const dans = journal(d).trimEnd().split('\n');
    expect(dans.map((l) => l.slice(21))).toEqual(lignes);
    expect(dans[0]).toMatch(/^2027-06-15 02:30:00 {2}/);
  });

  it('300 Ko au plus par fichier, 3 fichiers : les plus vieilles lignes partent', () => {
    const d = racine();
    const ligne = 'x'.repeat(100 * 1024);
    for (let i = 1; i <= 8; i += 1) ecrireJournal(d, `${i} ${ligne}`);
    // 2 lignes de 100 Ko par fichier : 7-8, 5-6, 3-4.
    const premieres = [0, 1, 2].map((n) => readFileSync(fichierJournal(d, n), 'utf8').slice(21, 22));
    expect(premieres).toEqual(['7', '5', '3']);
    for (const n of [0, 1, 2]) expect(statSync(fichierJournal(d, n)).size).toBeLessThanOrEqual(TAILLE_JOURNAL_MAX);
    expect(existsSync(fichierJournal(d, 3))).toBe(false);
  });

  it('masque : mot de passe, jeton, adresse du broker, IP ; laisse les sujets', () => {
    const env = { MQTT_URL: 'mqtt://broker.invente.lan:1883', MQTT_MOT_DE_PASSE: 'abcd1234' };
    expect(masquer('mqtt://broker.invente.lan:1883 broker.invente.lan abcd1234 8.8.8.8 pont-otf/etat', env)).toBe('[masqué] [masqué] [masqué] [masqué] pont-otf/etat');
  });
});
