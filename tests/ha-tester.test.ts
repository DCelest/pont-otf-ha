// Lot 25, NA : cause technique d'un échec vers Home Assistant, jeton illisible, et `npm run ha:tester`.
// Réseau simulé seulement : aucun appel à Home Assistant. Jeton et adresse inventés ; jamais affichés.
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { commandeTesterHa, testerHa } from '../src/sol/ha-tester.ts';
import { causeTechnique, defautJeton, lireHistorique, type RequeteHa } from '../src/sol/historique-ha.ts';

const RACINE = path.join(import.meta.dirname, '..');
const JETON = 'jeton.invente-pour-le-test_123';
const ENV = { SOURCE_HA_HISTORIQUE: 'vrai', HA_URL: 'http://ha-inventee.test:8123', HA_JETON: JETON };

/** Une erreur comme celles de fetch (undici) : TypeError « fetch failed », la vraie cause dans `cause`. */
function echecFetch(code: string, message = `connect ${code} ha-inventee.test:8123`): TypeError {
  return Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error(message), { code }) });
}
const sansSecret = (lignes: string[]) => lignes.every((l) => !l.includes(JETON) && !l.includes('ha-inventee'));

describe('lot 25 : cause technique, jamais l\'adresse ni le jeton', () => {
  it('codes connus expliqués, code redit ; code inconnu redit tel quel ; texte de l\'erreur jamais repris', () => {
    expect(causeTechnique(echecFetch('ECONNREFUSED'))).toBe("connexion refusée : rien n'écoute à cette adresse et à ce port (port 8123 ? Home Assistant arrêté ?) (ECONNREFUSED)");
    expect(causeTechnique(echecFetch('ENOTFOUND'))).toBe('nom de machine introuvable (adresse mal écrite ?) (ENOTFOUND)');
    expect(causeTechnique(echecFetch('ECONNRESET'))).toContain('(ECONNRESET)');
    expect(causeTechnique(echecFetch('UND_ERR_CONNECT_TIMEOUT'))).toContain('pas de réponse à la connexion');
    expect(causeTechnique(echecFetch('E_INCONNU_42'))).toBe('erreur réseau (E_INCONNU_42)');
    expect(causeTechnique(echecFetch('pas un code ha-inventee.test'))).toBe('cause inconnue');
    expect(causeTechnique(new Error('ha-inventee.test'))).toBe('cause inconnue');
    // Plusieurs adresses essayées (IPv4 et IPv6) : AggregateError dans `cause`.
    const agregee = Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new AggregateError([Object.assign(new Error('x'), { code: 'EHOSTUNREACH' })]), {}) });
    expect(causeTechnique(agregee)).toBe('machine injoignable sur le réseau (EHOSTUNREACH)');
  });

  it('redirection refusée, en-tête invalide (jeton), délai', () => {
    expect(causeTechnique(Object.assign(new TypeError('fetch failed'), { cause: new Error('unexpected redirect') }))).toContain('redirection refusée');
    expect(causeTechnique(new TypeError(`Headers.append: "Bearer ${JETON}\n" is an invalid header value.`))).toBe("jeton illisible (caractère interdit dans l'en-tête) (ERR_INVALID_CHAR)");
    expect(causeTechnique(Object.assign(new Error('x'), { name: 'AbortError' }))).toBe('délai dépassé');
    // Vu avec Node 26 sur ce PC (adresse locale fermée) : accent dans le jeton, port réservé.
    expect(causeTechnique(new TypeError('Cannot convert argument to a ByteString because the character at index 8 has a value of 8364 which is greater than 255.'))).toContain('jeton illisible');
    expect(causeTechnique(Object.assign(new TypeError('fetch failed'), { cause: new Error('bad port') }))).toContain('port refusé');
  });

  it('jeton illisible avant tout appel : guillemets, espace, retour à la ligne, accent', () => {
    expect(defautJeton(JETON)).toBeNull();
    expect(defautJeton(`"${JETON}"`)).toContain('entre guillemets');
    expect(defautJeton(`'${JETON}'`)).toContain('entre guillemets');
    expect(defautJeton(`${JETON} ${JETON}`)).toContain('une seule ligne');
    expect(defautJeton(`${JETON}\n${JETON}`)).toContain('une seule ligne');
    expect(defautJeton(`${JETON}é`)).toContain('caractère interdit');
  });

  it('historique : la cause va dans le message (sans adresse ni jeton) ; jeton illisible = aucun appel', async () => {
    const lire = (env: Record<string, string>, fetchImpl: RequeteHa) => lireHistorique({
      source: 'vrai', env, racine: RACINE, debut: new Date('2027-06-06T22:00:00Z'), fin: new Date('2027-06-13T22:00:00Z'), entites: ['valve.a'], fetchImpl,
    });
    const refuse = await lire(ENV, async () => { throw echecFetch('ECONNREFUSED'); });
    expect(refuse.statut).toBe('erreur');
    expect(refuse.message).toMatch(/^Home Assistant injoignable \(connexion refusée.*\(ECONNREFUSED\)\) : arrosages inconnus/);
    expect(sansSecret([refuse.message!])).toBe(true);
    let appels = 0;
    const guillemets = await lire({ ...ENV, HA_JETON: `"${JETON}"` }, async () => { appels += 1; return { ok: true, status: 200, json: async () => [] }; });
    expect([guillemets.statut, appels]).toEqual(['jeton_illisible', 0]);
    expect(sansSecret([guillemets.message!])).toBe(true);
    const non = await lire(ENV, async () => ({ ok: false, status: 401, json: async () => ({}) }));
    expect(non.message).toContain('une seule ligne HA_JETON');
  });
});

describe('lot 25 : npm run ha:tester', () => {
  it('un seul GET, sur <HA_URL>/api/, jeton en en-tête, sans redirection ; 200 = code 0', async () => {
    const appels: Array<{ url: string; init: Parameters<RequeteHa>[1] }> = [];
    const lignes: string[] = [];
    const code = await commandeTesterHa({ racine: RACINE, env: { ...ENV, HA_URL: 'http://ha-inventee.test:8123/chemin/' }, args: [], ecrire: (l) => lignes.push(l) }, async (url, init) => {
      appels.push({ url: url.toString(), init });
      return { ok: true, status: 200, json: async () => ({ message: 'API running.' }) };
    });
    expect(code).toBe(0);
    expect(appels).toHaveLength(1);
    expect(appels[0]!.url).toBe('http://ha-inventee.test:8123/api/');
    expect(appels[0]!.init).toMatchObject({ method: 'GET', redirect: 'error', headers: { Authorization: `Bearer ${JETON}` } });
    expect(lignes).toEqual([
      'SOURCE_HA_HISTORIQUE=vrai : le bilan lit Home Assistant.',
      'HA_URL : http, port 8123 (le chemin après le port est ignoré).',
      `HA_JETON : ${JETON.length} caractères, lisible (il n'est jamais affiché).`,
      "Home Assistant répond (200) et accepte le jeton : le bilan du sol pourra lire l'historique des vannes.",
    ]);
    expect(sansSecret(lignes)).toBe(true);
  });

  it('401, 500, connexion refusée, délai : code 1 et la raison ; jamais le jeton ni l\'adresse', async () => {
    const cas: Array<[RequeteHa, string]> = [
      [async () => ({ ok: false, status: 401, json: async () => ({}) }), 'refuse le jeton (401)'],
      [async () => ({ ok: false, status: 500, json: async () => ({}) }), 'Home Assistant a répondu 500'],
      [async () => { throw echecFetch('ECONNREFUSED'); }, 'Home Assistant injoignable : connexion refusée'],
      [async () => { throw Object.assign(new Error('x'), { name: 'AbortError' }); }, 'Home Assistant injoignable : délai dépassé'],
    ];
    for (const [fetchImpl, attendu] of cas) {
      const r = await testerHa(ENV, fetchImpl);
      expect(r.ok).toBe(false);
      expect(r.lignes.at(-1)).toContain(attendu);
      expect(sansSecret(r.lignes)).toBe(true);
    }
  });

  it('réglages absents ou illisibles : aucune requête', async () => {
    let appels = 0;
    const compter: RequeteHa = async () => { appels += 1; return { ok: true, status: 200, json: async () => ({}) }; };
    for (const env of [{ ...ENV, HA_URL: '' }, { ...ENV, HA_URL: 'ftp://x' }, { ...ENV, HA_URL: `http://nom:motdepasse${'@'}ha-inventee.test` }, { ...ENV, HA_JETON: '' }, { ...ENV, HA_JETON: `"${JETON}"` }]) {
      const r = await testerHa(env, compter);
      expect(r.ok).toBe(false);
      expect(sansSecret(r.lignes)).toBe(true);
    }
    expect(appels).toBe(0);
    expect((await testerHa({ ...ENV, SOURCE_HA_HISTORIQUE: '' }, compter)).lignes[0]).toContain('« faux »');
  });
});
