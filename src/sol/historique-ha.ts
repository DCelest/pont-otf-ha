// Historique des vannes dans Home Assistant, en LECTURE SEULE (lot 23, session 6d ; docs/PROPOSITION-6.md § 2.5, § 9).
// Garanties :
// - une seule route permise (liste blanche) : GET /api/history/period/<début> sur l'adresse HA_URL de .env, avec les
//   seuls paramètres filter_entity_id, end_time, minimal_response et no_attributes ; méthode GET codée en dur, aucune
//   redirection suivie ; aucun autre appel à HA (aucun service, aucune écriture) ;
// - le jeton HA_JETON est lu dans .env (rempli par le maraîcher : utilisateur HA NON administrateur), jamais affiché,
//   jamais écrit ; absent ou refusé : les arrosages sont INCONNUS (jamais « aucun arrosage »), et c'est dit ;
// - lu le dimanche seulement (calcul de 18 h et bouton « Recalculer »), sur les 7 jours d'avant : un appel par calcul ;
// - SOURCE_HA_HISTORIQUE=faux (défaut) lit exemples/ha-historique-faux/history.json, sans réseau ;
// - lot 25 : un échec dit sa cause technique (codes seulement) ; un jeton illisible est signalé sans appel. Le seul
//   autre GET permis est celui de `npm run ha:tester` (src/sol/ha-tester.ts, /api/).
import { readFileSync } from 'node:fs';
import path from 'node:path';

/** La seule route appelée (suivie de l'instant de début, en UTC). */
export const ROUTE_HISTORIQUE = '/api/history/period/';
export const PARAMETRES_PERMIS = ['filter_entity_id', 'end_time', 'minimal_response', 'no_attributes'] as const;
export const DELAI_HA_MS = 20_000;

export type SourceHistorique = 'faux' | 'vrai';
/** `lu` : historique reçu ; sinon, tous les arrosages de la période sont inconnus. */
export type StatutHistorique = 'lu' | 'jeton_absent' | 'jeton_illisible' | 'adresse_absente' | 'refuse' | 'erreur';

/**
 * Lot 25, NA : un jeton qui ne peut pas partir dans un en-tête HTTP (fetch échoue tout de suite, sans dire pourquoi).
 * Rend le défaut en clair, jamais le jeton ; `null` si le jeton est lisible.
 */
export function defautJeton(jeton: string): string | null {
  if (/^["']|["']$/.test(jeton)) return 'HA_JETON est entre guillemets dans .env : retirer les guillemets (Docker les garde tels quels)';
  if (/\s/.test(jeton)) return 'HA_JETON contient un espace ou un retour à la ligne : le recopier sur une seule ligne';
  if (!/^[\x21-\x7E]+$/.test(jeton)) return 'HA_JETON contient un caractère interdit (accent ou symbole) : le recopier depuis Home Assistant';
  return null;
}

/** Codes réseau connus → explication courte. Le code est toujours redit entre parenthèses. */
const CAUSES: Record<string, string> = {
  ECONNREFUSED: "connexion refusée : rien n'écoute à cette adresse et à ce port (port 8123 ? Home Assistant arrêté ?)",
  ENOTFOUND: 'nom de machine introuvable (adresse mal écrite ?)',
  EAI_AGAIN: 'nom de machine introuvable pour le moment (DNS)',
  ETIMEDOUT: 'pas de réponse à la connexion (adresse IP, pare-feu ?)',
  UND_ERR_CONNECT_TIMEOUT: 'pas de réponse à la connexion (adresse IP, pare-feu ?)',
  EHOSTUNREACH: 'machine injoignable sur le réseau',
  ENETUNREACH: 'réseau injoignable',
  ECONNRESET: "connexion coupée par l'autre côté (https vers un port http ?)",
  UND_ERR_SOCKET: "connexion coupée par l'autre côté",
  EPROTO: 'https vers un port http, ou l\'inverse',
  ERR_SSL_WRONG_VERSION_NUMBER: 'https vers un port http, ou l\'inverse',
  DEPTH_ZERO_SELF_SIGNED_CERT: 'certificat https refusé (certificat fait maison)',
  SELF_SIGNED_CERT_IN_CHAIN: 'certificat https refusé (certificat fait maison)',
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'certificat https refusé',
  CERT_HAS_EXPIRED: 'certificat https expiré',
  ERR_TLS_CERT_ALTNAME_INVALID: "certificat https d'un autre nom",
  UND_ERR_INVALID_ARG: 'requête refusée avant le départ (jeton ou adresse illisible)',
  ERR_INVALID_CHAR: 'jeton illisible (caractère interdit dans l\'en-tête)',
  ERR_INVALID_URL: 'adresse illisible',
};

/**
 * Lot 25, NA : la cause technique d'un échec de `fetch`, faite seulement de codes connus ou de la forme d'un code :
 * jamais le texte de l'erreur (il peut contenir l'adresse, voire le jeton).
 */
export function causeTechnique(err: unknown): string {
  const objet = (v: unknown): Record<string, unknown> | null => (v !== null && typeof v === 'object' ? v as Record<string, unknown> : null);
  const e = objet(err);
  if (e?.name === 'AbortError' || e?.name === 'TimeoutError') return 'délai dépassé';
  const message = typeof e?.message === 'string' ? e.message : '';
  if (err instanceof TypeError && /invalid header value|invalid character|ByteString/i.test(message)) return CAUSES.ERR_INVALID_CHAR!.concat(' (ERR_INVALID_CHAR)');
  // fetch : TypeError « fetch failed » ; la vraie cause est dans `cause` (parfois une AggregateError avec ses `errors`).
  const pile = [e, objet(e?.cause), objet(objet(e?.cause)?.cause), ...(Array.isArray(objet(e?.cause)?.errors) ? (objet(e?.cause)!.errors as unknown[]).map(objet) : [])];
  for (const x of pile) {
    if (x && x.message === 'unexpected redirect') return "redirection refusée (HA_URL doit être l'adresse directe de Home Assistant)";
    if (x && x.message === 'bad port') return 'port refusé par Node (port réservé : vérifier le port de HA_URL)';
    const code = typeof x?.code === 'string' ? x.code : null;
    if (code && /^[A-Z][A-Z0-9_]{1,40}$/.test(code)) return `${CAUSES[code] ?? 'erreur réseau'} (${code})`;
  }
  return 'cause inconnue';
}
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
  const defaut = defautJeton(jeton);
  if (defaut) return sansLecture(d.source, 'jeton_illisible', `${defaut} : arrosages inconnus (npm run ha:tester pour vérifier).`);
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
    } catch (err) {
      // Lot 25, NA : la cause technique (codes seulement), sans l'adresse ni le jeton.
      return sansLecture(d.source, 'erreur', controleur.signal.aborted ? 'Home Assistant : délai dépassé, arrosages inconnus.' : `Home Assistant injoignable (${causeTechnique(err)}) : arrosages inconnus (npm run ha:tester pour vérifier).`);
    }
    if (reponse.status === 401 || reponse.status === 403) {
      return sansLecture(d.source, 'refuse', `Home Assistant a refusé le jeton (${reponse.status}) : arrosages inconnus. Vérifier HA_JETON dans .env (une seule ligne HA_JETON).`);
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
