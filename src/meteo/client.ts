// Météo d'Open-Meteo en LECTURE SEULE (docs/PROPOSITION-6.md § 9, lot 19 GA).
// Garanties :
// - une seule adresse permise (liste blanche), méthode GET codée en dur, aucune redirection suivie ;
// - aucune clé, aucun compte ; un appel par calcul du plan (deux par semaine), cinq au plus quand Open-Meteo est en
//   panne (lot 22, IE : nouvelles tentatives de la boucle ; très loin du quota gratuit d'Open-Meteo) ;
// - les coordonnées viennent de .env, arrondies à 0,01° ; ni elles ni l'adresse ne sont jamais affichées ;
// - SOURCE_METEO=faux (défaut) lit exemples/meteo-faux/forecast.json, sans réseau.
// Une valeur absente reste `null` (jamais 0).
import { readFileSync } from 'node:fs';
import path from 'node:path';

/** La seule adresse appelée. */
export const ADRESSE_OPEN_METEO = 'https://api.open-meteo.com/v1/forecast';
export const VARIABLES_JOUR = ['et0_fao_evapotranspiration', 'precipitation_sum'] as const;
/** 7 jours passés, aujourd'hui et 7 jours à venir (le dimanche, toute la semaine suivante). */
export const JOURS_PASSES = 7;
export const JOURS_PREVUS = 8;
export const DELAI_METEO_MS = 20_000;

export type SourceMeteo = 'faux' | 'vrai';
export type JourMeteo = { et0_mm: number | null; pluie_mm: number | null };
export type Meteo = { source: SourceMeteo; lue_le: string; jours: Record<string, JourMeteo> };

export type CodeErreurMeteo = 'coordonnees' | 'adresse-interdite' | 'statut' | 'reseau' | 'delai' | 'forme' | 'fichier';

export class ErreurMeteo extends Error {
  readonly code: CodeErreurMeteo;
  /** Code HTTP, pour `statut` seulement. */
  readonly status: number | null;
  /** Attente demandée par Open-Meteo (`Retry-After`), en secondes ; `null` si absente ou illisible. */
  readonly attenteS: number | null;
  constructor(code: CodeErreurMeteo, message: string, plus: { status?: number; attenteS?: number | null } = {}) {
    super(message);
    this.name = 'ErreurMeteo';
    this.code = code;
    this.status = plus.status ?? null;
    this.attenteS = plus.attenteS ?? null;
  }
}

/**
 * Lot 22, IE : vrai pour une panne passagère d'Open-Meteo (réseau, délai, réponse 5xx), qui mérite une nouvelle
 * tentative. Jamais pour une réponse 4xx (requête refusée, quota dépassé : réessayer n'y changerait rien), ni pour
 * des coordonnées absentes ou une réponse illisible.
 */
export function pannePassagere(e: unknown): e is ErreurMeteo {
  if (!(e instanceof ErreurMeteo)) return false;
  return e.code === 'reseau' || e.code === 'delai' || (e.code === 'statut' && e.status !== null && e.status >= 500 && e.status <= 599);
}

/** L'en-tête `Retry-After` en secondes : un nombre de secondes, ou une date HTTP. Absent, illisible ou passé : `null`. */
export function lireRetryAfter(valeur: string | null | undefined, maintenant: Date): number | null {
  const v = (valeur ?? '').trim();
  if (!v) return null;
  if (/^\d+$/.test(v)) return Number(v);
  const date = Date.parse(v);
  if (!Number.isFinite(date)) return null;
  const s = Math.ceil((date - maintenant.getTime()) / 1000);
  return s >= 0 ? s : null;
}

export type ReponseMeteo = { ok: boolean; status: number; json(): Promise<unknown>; headers?: { get(nom: string): string | null } };
export type RequeteMeteo = (url: URL, init: { method: 'GET'; headers: Record<string, string>; signal: AbortSignal; redirect: 'error' }) => Promise<ReponseMeteo>;

export function lireSourceMeteo(valeur: string | undefined): SourceMeteo {
  const v = (valeur ?? '').trim() || 'faux';
  if (v === 'faux' || v === 'vrai') return v;
  throw new ErreurMeteo('coordonnees', 'SOURCE_METEO doit valoir « faux » ou « vrai ».');
}

export type Coordonnees = { latitude: number; longitude: number };

const arrondi2 = (v: number) => Math.round(v * 100) / 100;

/** METEO_LATITUDE et METEO_LONGITUDE de .env, arrondies à 0,01° (environ 1 km). Absentes : erreur claire. */
export function lireCoordonnees(env: Record<string, string | undefined>): Coordonnees {
  const lat = (env.METEO_LATITUDE ?? '').trim();
  const lon = (env.METEO_LONGITUDE ?? '').trim();
  if (!lat || !lon) throw new ErreurMeteo('coordonnees', 'METEO_LATITUDE ou METEO_LONGITUDE est vide dans .env : pas de plan (à remplir par le maraîcher).');
  const latitude = Number(lat.replace(',', '.'));
  const longitude = Number(lon.replace(',', '.'));
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    throw new ErreurMeteo('coordonnees', 'METEO_LATITUDE ou METEO_LONGITUDE illisible dans .env (écrire par exemple 45.12, avec un point).');
  }
  return { latitude: arrondi2(latitude), longitude: arrondi2(longitude) };
}

/** L'adresse de la requête (jamais affichée : elle contient les coordonnées). */
export function adresseMeteo(c: Coordonnees): URL {
  const url = new URL(ADRESSE_OPEN_METEO);
  url.searchParams.set('latitude', c.latitude.toFixed(2));
  url.searchParams.set('longitude', c.longitude.toFixed(2));
  url.searchParams.set('daily', VARIABLES_JOUR.join(','));
  url.searchParams.set('timezone', 'Europe/Paris');
  url.searchParams.set('past_days', String(JOURS_PASSES));
  url.searchParams.set('forecast_days', String(JOURS_PREVUS));
  return url;
}

/** Vrai seulement pour l'adresse de la liste blanche, en https, sans nom ni mot de passe. */
export function adressePermise(url: URL): boolean {
  return url.protocol === 'https:' && `${url.origin}${url.pathname}` === ADRESSE_OPEN_METEO && !url.username && !url.password && !url.hash;
}

const estDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const nombreOuNull = (v: unknown, min: number): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= min ? v : null);

/**
 * Lit la partie `daily` d'une réponse d'Open-Meteo. L'ET0 et la pluie absentes ou non numériques restent `null` ;
 * une pluie négative aussi. Une ET0 négative est gardée telle quelle : le plan la refuse (bornes du moteur).
 */
export function lireReponseMeteo(json: unknown): Record<string, JourMeteo> {
  const daily = (json as { daily?: Record<string, unknown> } | null)?.daily;
  const dates = daily?.time;
  if (!daily || !Array.isArray(dates) || !dates.every(estDate)) throw new ErreurMeteo('forme', 'Réponse météo illisible (pas de liste de jours).');
  const et0 = daily[VARIABLES_JOUR[0]];
  const pluie = daily[VARIABLES_JOUR[1]];
  const liste = (v: unknown) => (Array.isArray(v) && v.length === dates.length ? v : null);
  const e = liste(et0);
  const p = liste(pluie);
  if (!e || !p) throw new ErreurMeteo('forme', 'Réponse météo illisible (ET0 ou pluie manquante).');
  const jours: Record<string, JourMeteo> = {};
  dates.forEach((d, i) => {
    jours[d] = { et0_mm: nombreOuNull(e[i], -Infinity), pluie_mm: nombreOuNull(p[i], 0) };
  });
  return jours;
}

export const fichierMeteoFaux = (racine: string) => path.join(racine, 'exemples', 'meteo-faux', 'forecast.json');

export type DemandeMeteo = {
  source: SourceMeteo;
  env: Record<string, string | undefined>;
  racine: string;
  maintenant?: Date;
  /** Tests seulement : remplace le réseau. */
  fetchImpl?: RequeteMeteo;
};

/** Une lecture : le faux fichier (dev) ou un GET à Open-Meteo. */
export async function lireMeteo(d: DemandeMeteo): Promise<Meteo> {
  const lue_le = (d.maintenant ?? new Date()).toISOString();
  if (d.source === 'faux' && !d.fetchImpl) {
    let json: unknown;
    try {
      json = JSON.parse(readFileSync(fichierMeteoFaux(d.racine), 'utf8'));
    } catch {
      throw new ErreurMeteo('fichier', 'exemples/meteo-faux/forecast.json illisible.');
    }
    return { source: 'faux', lue_le, jours: lireReponseMeteo(json) };
  }
  const url = adresseMeteo(lireCoordonnees(d.env));
  if (!adressePermise(url)) throw new ErreurMeteo('adresse-interdite', 'Adresse météo hors liste blanche : refusée.');
  const requete: RequeteMeteo = d.fetchImpl ?? ((u, init) => fetch(u, init));
  const controleur = new AbortController();
  const minuteur = setTimeout(() => controleur.abort(), DELAI_METEO_MS);
  let reponse: ReponseMeteo;
  try {
    reponse = await requete(url, { method: 'GET', headers: { Accept: 'application/json' }, signal: controleur.signal, redirect: 'error' });
  } catch {
    clearTimeout(minuteur);
    // Message sans l'adresse (elle contient les coordonnées).
    throw new ErreurMeteo(controleur.signal.aborted ? 'delai' : 'reseau', controleur.signal.aborted ? 'Open-Meteo : délai dépassé.' : 'Open-Meteo injoignable.');
  }
  let json: unknown;
  try {
    if (!reponse.ok) {
      const attenteS = lireRetryAfter(reponse.headers?.get('retry-after'), d.maintenant ?? new Date());
      throw new ErreurMeteo('statut', `Open-Meteo a répondu ${reponse.status}.`, { status: reponse.status, attenteS });
    }
    try {
      json = await reponse.json();
    } catch {
      throw new ErreurMeteo(controleur.signal.aborted ? 'delai' : 'forme', controleur.signal.aborted ? 'Open-Meteo : délai dépassé.' : 'Réponse météo illisible (pas du JSON).');
    }
  } finally {
    // Le délai couvre aussi la lecture de la réponse.
    clearTimeout(minuteur);
  }
  return { source: d.source, lue_le, jours: lireReponseMeteo(json) };
}
