// Lot 25, NA : `npm run ha:tester`, diagnostic de la liaison avec Home Assistant pour le bilan du sol.
// UNE seule requête : GET <HA_URL>/api/ avec le jeton HA_JETON (réponse attendue : « API running. »), méthode GET
// codée en dur, aucune redirection suivie, délai 20 s. Affiche le code HTTP ou la cause technique de l'échec ; jamais
// le jeton ni l'adresse (seulement le protocole et le port). N'appelle aucun service de HA, n'écrit rien.
import type { Appel } from '../zones/commandes.ts';
import { causeTechnique, DELAI_HA_MS, defautJeton, lireSourceHistorique, type RequeteHa } from './historique-ha.ts';

/** La seule route de ce diagnostic (liste blanche, docs/SPEC.md § 6). */
export const ROUTE_TEST_HA = '/api/';

/** L'adresse du test : la racine de HA_URL + /api/. `null` si HA_URL n'est pas une adresse http(s) sans nom ni mot de passe. */
export function adresseTestHa(haUrl: string): URL | null {
  let base: URL;
  try {
    base = new URL(haUrl.trim());
  } catch {
    return null;
  }
  if ((base.protocol !== 'http:' && base.protocol !== 'https:') || base.username || base.password) return null;
  return new URL(ROUTE_TEST_HA, base.origin);
}

/** Le résultat en lignes lisibles ; `ok` : HA répond 200 et accepte le jeton. Ne lève jamais. */
export async function testerHa(env: Record<string, string | undefined>, fetchImpl?: RequeteHa): Promise<{ ok: boolean; lignes: string[] }> {
  const lignes: string[] = [];
  try {
    const source = lireSourceHistorique(env.SOURCE_HA_HISTORIQUE);
    lignes.push(source === 'vrai' ? 'SOURCE_HA_HISTORIQUE=vrai : le bilan lit Home Assistant.' : 'SOURCE_HA_HISTORIQUE vaut « faux » (ou est vide) : le bilan ne lit pas Home Assistant ; test fait quand même.');
  } catch (e) {
    lignes.push(`${e instanceof Error ? e.message : 'SOURCE_HA_HISTORIQUE illisible'} Test fait quand même.`);
  }
  const haUrl = (env.HA_URL ?? '').trim();
  const jeton = (env.HA_JETON ?? '').trim();
  const url = haUrl ? adresseTestHa(haUrl) : null;
  if (!url) return { ok: false, lignes: [...lignes, 'HA_URL est vide ou illisible dans .env (attendu : http://adresse-de-ha:8123). Aucune requête faite.'] };
  lignes.push(`HA_URL : ${url.protocol.replace(':', '')}, port ${url.port || (url.protocol === 'https:' ? '443' : '80')}${new URL(haUrl).pathname.replace(/\/+$/, '') ? ' (le chemin après le port est ignoré)' : ''}.`);
  if (!jeton) return { ok: false, lignes: [...lignes, 'HA_JETON est vide dans .env. Aucune requête faite.'] };
  const defaut = defautJeton(jeton);
  if (defaut) return { ok: false, lignes: [...lignes, `${defaut}. Aucune requête faite.`] };
  lignes.push(`HA_JETON : ${jeton.length} caractères, lisible (il n'est jamais affiché).`);
  const requete: RequeteHa = fetchImpl ?? ((u, init) => fetch(u, init));
  const controleur = new AbortController();
  const minuteur = setTimeout(() => controleur.abort(), DELAI_HA_MS);
  try {
    const reponse = await requete(url, { method: 'GET', headers: { Authorization: `Bearer ${jeton}`, Accept: 'application/json' }, signal: controleur.signal, redirect: 'error' });
    if (reponse.status === 200) return { ok: true, lignes: [...lignes, 'Home Assistant répond (200) et accepte le jeton : le bilan du sol pourra lire l\'historique des vannes.'] };
    if (reponse.status === 401 || reponse.status === 403) {
      return { ok: false, lignes: [...lignes, `Home Assistant répond mais refuse le jeton (${reponse.status}) : recréer le jeton, et ne garder qu'une ligne HA_JETON dans .env.`] };
    }
    return { ok: false, lignes: [...lignes, `Home Assistant a répondu ${reponse.status} (attendu : 200).`] };
  } catch (err) {
    return { ok: false, lignes: [...lignes, controleur.signal.aborted ? `Pas de réponse de Home Assistant en ${DELAI_HA_MS / 1000} s.` : `Home Assistant injoignable : ${causeTechnique(err)}.`] };
  } finally {
    clearTimeout(minuteur);
  }
}

/** `npm run ha:tester` : code 0 si HA répond et accepte le jeton, 1 sinon. */
export async function commandeTesterHa(appel: Appel, fetchImpl?: RequeteHa): Promise<number> {
  const r = await testerHa(appel.env, fetchImpl);
  for (const l of r.lignes) appel.ecrire(l);
  return r.ok ? 0 : 1;
}
