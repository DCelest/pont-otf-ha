// Historique des vannes dans Home Assistant, en LECTURE SEULE (lot 23, session 6d ; docs/PROPOSITION-6.md § 2.5, § 9).
// Garanties :
// - une seule route permise (liste blanche) : GET /api/history/period/<début> sur l'adresse HA_URL de .env, avec les
//   seuls paramètres filter_entity_id, end_time, minimal_response et no_attributes ; méthode GET codée en dur, aucune
//   redirection suivie ; aucun autre appel à HA (aucun service, aucune écriture) ;
// - le jeton HA_JETON est lu dans .env (rempli par le maraîcher : utilisateur HA NON administrateur), jamais affiché,
//   jamais écrit ; absent ou refusé : les arrosages sont INCONNUS (jamais « aucun arrosage »), et c'est dit ;
// - lu le dimanche seulement (calcul de 18 h et bouton « Recalculer »), sur les 7 jours d'avant : un appel par calcul ;
// - SOURCE_HA_HISTORIQUE=faux (défaut) lit exemples/ha-historique-faux/history.json, sans réseau.
import { readFileSync } from 'node:fs';
import path from 'node:path';

/** La seule route appelée (suivie de l'instant de début, en UTC). */
export const ROUTE_HISTORIQUE = '/api/history/period/';
export const PARAMETRES_PERMIS = ['filter_entity_id', 'end_time', 'minimal_response', 'no_attributes'] as const;
export const DELAI_HA_MS = 20_000;

export type SourceHistorique = 'faux' | 'vrai';
/** `lu` : historique reçu ; sinon, tous les arrosages de la période sont inconnus. */
export type StatutHistorique = 'lu' | 'jeton_absent' | 'adresse_absente' | 'refuse' | 'erreur';
/** Un changement d'état d'une vanne : l'état et son instant (ISO, UTC). */
export type EtatHa = { etat: string; instant: string };
export type Historique = {
  source: SourceHistorique;
  statut: StatutHistorique;
  /** Pourquoi l'historique n'est pas lu (sans adresse ni jeton). */
  message: string | null;
  /** Par entité : ses états dans la période, triés. Une entité absente : HA ne l'a pas rendue. */
  vannes: Record<string, EtatHa[]>;
};

export type ReponseHa = { ok: boolean; status: number; json(): Promise<unknown> };
export type RequeteHa = (url: URL, init: { method: 'GET'; headers: Record<string, string>; signal: AbortSignal; redirect: 'error' }) => Promise<ReponseHa>;

export function lireSourceHistorique(valeur: string | undefined): SourceHistorique {
  const v = (valeur ?? '').trim() || 'faux';
  if (v === 'faux' || v === 'vrai') return v;
  throw new Error('SOURCE_HA_HISTORIQUE doit valoir « faux » ou « vrai ».');
}

const ENTITE = /^valve\.[a-z0-9_]+$/;

/** L'adresse de la requête (jamais affichée). `null` si HA_URL n'est pas une adresse http(s). */
export function adresseHistorique(haUrl: string, debut: Date, fin: Date, entites: string[]): URL | null {
  let base: URL;
  try {
    base = new URL(haUrl.trim());
  } catch {
    return null;
  }
  if (base.protocol !== 'http:' && base.protocol !== 'https:') return null;
  const url = new URL(`${ROUTE_HISTORIQUE}${debut.toISOString()}`, base.origin);
  url.searchParams.set('filter_entity_id', entites.join(','));
  url.searchParams.set('end_time', fin.toISOString());
  url.searchParams.set('minimal_response', '');
  url.searchParams.set('no_attributes', '');
  return url;
}

/**
 * Vrai seulement pour la route de la liste blanche, sur l'adresse de HA_URL : http(s), sans nom ni mot de passe,
 * chemin /api/history/period/<instant UTC>, paramètres permis seulement, entités `valve.*` seulement.
 */
export function adresseHistoriquePermise(url: URL, haUrl: string): boolean {
  let base: URL;
  try {
    base = new URL(haUrl.trim());
  } catch {
    return false;
  }
  if (url.origin !== base.origin || (url.protocol !== 'http:' && url.protocol !== 'https:')) return false;
  if (url.username || url.password || url.hash) return false;
  if (!/^\/api\/history\/period\/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(url.pathname)) return false;
  for (const cle of url.searchParams.keys()) if (!(PARAMETRES_PERMIS as readonly string[]).includes(cle)) return false;
  const entites = (url.searchParams.get('filter_entity_id') ?? '').split(',');
  return entites.length > 0 && entites.every((e) => ENTITE.test(e));
}

/**
 * Lit une réponse de HA : une liste par entité ; avec `minimal_response`, seul le premier état porte `entity_id`,
 * les suivants n'ont que `state` et `last_changed`. Un état mal formé est ignoré ; une forme inconnue : erreur.
 */
export function lireReponseHistorique(json: unknown, entites: string[]): Record<string, EtatHa[]> {
  if (!Array.isArray(json)) throw new Error('Réponse de HA illisible (pas une liste).');
  const vannes: Record<string, EtatHa[]> = {};
  for (const liste of json) {
    if (!Array.isArray(liste) || liste.length === 0) continue;
    const premier = liste[0] as { entity_id?: unknown };
    const entite = typeof premier?.entity_id === 'string' ? premier.entity_id : null;
    if (!entite || !entites.includes(entite)) continue;
    const etats: EtatHa[] = [];
    for (const e of liste as Array<{ state?: unknown; last_changed?: unknown; last_updated?: unknown }>) {
      const instant = typeof e?.last_changed === 'string' ? e.last_changed : typeof e?.last_updated === 'string' ? e.last_updated : null;
      if (typeof e?.state !== 'string' || instant === null || !Number.isFinite(Date.parse(instant))) continue;
      etats.push({ etat: e.state, instant: new Date(Date.parse(instant)).toISOString() });
    }
    etats.sort((a, b) => Date.parse(a.instant) - Date.parse(b.instant));
    vannes[entite] = etats;
  }
  return vannes;
}

/**
 * Garde les états de la période [debut ; fin[ ; l'état en cours au début (le dernier d'avant) est ramené au début,
 * comme HA le fait (`include_start_time_state`).
 */
export function restreindre(etats: EtatHa[], debut: Date, fin: Date): EtatHa[] {
  const d = debut.getTime();
  const f = fin.getTime();
  const avant = etats.filter((e) => Date.parse(e.instant) <= d).at(-1);
  const dedans = etats.filter((e) => Date.parse(e.instant) > d && Date.parse(e.instant) < f);
  return [...(avant ? [{ etat: avant.etat, instant: debut.toISOString() }] : []), ...dedans];
}

export const fichierHistoriqueFaux = (racine: string) => path.join(racine, 'exemples', 'ha-historique-faux', 'history.json');

export type DemandeHistorique = {
  source: SourceHistorique;
  env: Record<string, string | undefined>;
  racine: string;
  debut: Date;
  fin: Date;
  entites: string[];
  /** Tests seulement : remplace le réseau. */
  fetchImpl?: RequeteHa;
};

const sansLecture = (source: SourceHistorique, statut: Exclude<StatutHistorique, 'lu'>, message: string): Historique => ({ source, statut, message, vannes: {} });

/** Une lecture : le faux fichier (dev) ou un GET à HA. Ne lève jamais : un échec rend les arrosages inconnus. */
export async function lireHistorique(d: DemandeHistorique): Promise<Historique> {
  const entites = d.entites.filter((e) => ENTITE.test(e));
  const finir = (brut: Record<string, EtatHa[]>): Historique => ({
    source: d.source, statut: 'lu', message: null,
    vannes: Object.fromEntries(Object.entries(brut).map(([e, etats]) => [e, restreindre(etats, d.debut, d.fin)])),
  });
  if (d.source === 'faux' && !d.fetchImpl) {
    try {
      // Le faux fichier : { _lisez_moi, reponse } ; `reponse` a la forme de la réponse de HA.
      const json = JSON.parse(readFileSync(fichierHistoriqueFaux(d.racine), 'utf8')) as { reponse?: unknown };
      return finir(lireReponseHistorique(json.reponse, entites));
    } catch {
      return sansLecture('faux', 'erreur', 'exemples/ha-historique-faux/history.json illisible : arrosages inconnus.');
    }
  }
  const haUrl = (d.env.HA_URL ?? '').trim();
  const jeton = (d.env.HA_JETON ?? '').trim();
  if (!jeton) return sansLecture(d.source, 'jeton_absent', 'HA_JETON est vide dans .env : arrosages inconnus (jeton à créer par le maraîcher, utilisateur HA non administrateur).');
  const url = haUrl ? adresseHistorique(haUrl, d.debut, d.fin, entites) : null;
  if (!url) return sansLecture(d.source, 'adresse_absente', 'HA_URL est vide ou illisible dans .env : arrosages inconnus.');
  if (!entites.length || !adresseHistoriquePermise(url, haUrl)) return sansLecture(d.source, 'erreur', 'Adresse de HA hors liste blanche : refusée, arrosages inconnus.');
  const requete: RequeteHa = d.fetchImpl ?? ((u, init) => fetch(u, init));
  const controleur = new AbortController();
  const minuteur = setTimeout(() => controleur.abort(), DELAI_HA_MS);
  try {
    let reponse: ReponseHa;
    try {
      reponse = await requete(url, { method: 'GET', headers: { Authorization: `Bearer ${jeton}`, Accept: 'application/json' }, signal: controleur.signal, redirect: 'error' });
    } catch {
      // Sans l'adresse ni le jeton.
      return sansLecture(d.source, 'erreur', controleur.signal.aborted ? 'Home Assistant : délai dépassé, arrosages inconnus.' : 'Home Assistant injoignable : arrosages inconnus.');
    }
    if (reponse.status === 401 || reponse.status === 403) {
      return sansLecture(d.source, 'refuse', `Home Assistant a refusé le jeton (${reponse.status}) : arrosages inconnus. Vérifier HA_JETON dans .env.`);
    }
    if (!reponse.ok) return sansLecture(d.source, 'erreur', `Home Assistant a répondu ${reponse.status} : arrosages inconnus.`);
    try {
      return finir(lireReponseHistorique(await reponse.json(), entites));
    } catch {
      return sansLecture(d.source, 'erreur', controleur.signal.aborted ? 'Home Assistant : délai dépassé, arrosages inconnus.' : 'Réponse de Home Assistant illisible : arrosages inconnus.');
    }
  } finally {
    clearTimeout(minuteur);
  }
}
