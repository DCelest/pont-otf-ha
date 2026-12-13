// Client OTF en LECTURE SEULE (docs/SPEC.md § 3).
// Logique inspirée de vendor/module-otf/lib/adapters/otf/read-client.ts, simplifiée :
// une seule ferme, pas de base de données, pas de compteur partagé. Code réécrit, rien de copié.
// Origine : lechampdelaurore-boop/module-irrigation-otf-public, commit 3982748 (PolyForm Shield 1.0.0).
//
// Garanties :
// - méthode GET codée en dur, chemin pris dans une liste blanche ;
// - au moins 250 ms entre deux départs de requêtes (4 appels par seconde au plus) ;
// - 30 appels au plus sur toute fenêtre de 60 s (limite d'OTF) : le 31ᵉ attend qu'une place se libère ;
// - 429 : pause d'une seconde, lecture abandonnée (aucun nouvel essai) ;
// - 401 : aucun nouvel essai ;
// - le jeton n'apparaît dans aucun message d'erreur.
import { ErreurOtf } from './erreurs.ts';

export const BASE_OTF = 'https://api.ouvretaferme.org/0.1beta/';
export const INTERVALLE_MIN_MS = 250;
export const PAUSE_429_MS = 1000;
export const APPELS_PAR_MINUTE = 30;
export const FENETRE_MS = 60_000;
export const MARGE_FENETRE_MS = 500; // marge contre l'écart d'horloge avec OTF
export const TAILLE_PAGE_MAX = 500;
// Valeur de `withCultivations` : OTF refuse `true` (400, code withCultivations.check). La doc officielle
// type le paramètre « boolean » sans donner la valeur écrite : `1` retenu, À CONFIRMER (docs/DECISIONS.md).
export const VALEUR_AVEC_CULTURES = '1';

export const ROUTES_AUTORISEES = [
  '/me',
  '/configuration',
  '/zoneList',
  '/plotList',
  '/bedList',
  '/plantList',
  '/seriesList',
  '/placeList',
  '/actionList',
  // Noms des méthodes de travail (système d'arrosage, paillage) : docs/PROPOSITION-SYSTEMES.md, page
  // https://ouvretaferme.gitbook.io/ouvretaferme/endpoints/production/actions-et-materiel/methodes-de-travail (12/12/2026).
  '/actionMethodList',
  '/taskList',
] as const;
export type RouteOtf = (typeof ROUTES_AUTORISEES)[number];

export type RequeteFetch = (url: URL, init: { method: 'GET'; headers: Record<string, string>; signal: AbortSignal; redirect: 'error' }) => Promise<ReponseOtf>;
export type ReponseOtf = {
  status: number;
  ok: boolean;
  json(): Promise<unknown>;
  text?(): Promise<string>;
  headers?: { get(nom: string): string | null };
};
export const CORPS_ERREUR_MAX = 300;

export type Horloge = { maintenant(): number; dormir(ms: number): Promise<void> };
export const horlogeReelle: Horloge = {
  maintenant: () => Date.now(),
  dormir: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

export type ParametresListe = { saison?: number; avecCultures?: boolean };

export type OptionsClient = {
  jeton: string;
  baseUrl?: string;
  fetchImpl?: RequeteFetch;
  horloge?: Horloge;
  taillePage?: number;
  pagesMax?: number;
  delaiMs?: number;
};

export class ClientOtf {
  private readonly jeton: string;
  private readonly base: URL;
  private readonly fetchImpl: RequeteFetch;
  private readonly horloge: Horloge;
  private readonly taillePage: number;
  private readonly pagesMax: number;
  private readonly delaiMs: number;
  private dernierDepart: number | null = null;
  private readonly departs: number[] = [];
  private jetonRefuse = false;
  private nombreAppels = 0;

  constructor(options: OptionsClient) {
    if (!options.jeton.trim()) throw new ErreurOtf('jeton-absent', 'Le jeton OTF est absent.');
    this.jeton = options.jeton;
    // Une autre adresse n'est permise qu'avec un faux `fetch` (tests, faux plan) : jamais vers un vrai réseau.
    if (options.baseUrl !== undefined && options.fetchImpl === undefined) {
      throw new ErreurOtf('route-interdite', "L'adresse de l'API OTF n'est pas modifiable.");
    }
    const base = new URL(options.baseUrl ?? BASE_OTF);
    this.base = new URL(base.href.endsWith('/') ? base.href : `${base.href}/`);
    this.fetchImpl = options.fetchImpl ?? ((url, init) => fetch(url, init));
    this.horloge = options.horloge ?? horlogeReelle;
    this.taillePage = Math.min(Math.max(options.taillePage ?? TAILLE_PAGE_MAX, 1), TAILLE_PAGE_MAX);
    this.pagesMax = Math.min(Math.max(options.pagesMax ?? 50, 1), 100);
    this.delaiMs = Math.min(Math.max(options.delaiMs ?? 8000, 500), 30000);
  }

  /** Appels partis vers OTF (réussis ou non), pour compter le quota. */
  get appels(): number {
    return this.nombreAppels;
  }

  async me(): Promise<unknown> {
    return this.obtenir('/me');
  }

  async configuration(): Promise<unknown> {
    return this.obtenir('/configuration');
  }

  /** Toutes les pages d'une liste. Une page manquante ou invalide fait échouer la lecture entière. */
  async liste(route: RouteOtf, parametres: ParametresListe = {}): Promise<Record<string, unknown>[]> {
    const tout: unknown[] = [];
    for (let page = 1; page <= this.pagesMax; page += 1) {
      const charge = await this.obtenir(route, parametres, page);
      const membres = extraireMembres(charge, route);
      tout.push(...membres);
      const total = lireTotal(charge);
      if (total !== null && tout.length >= total) return verifierElements(tout.slice(0, total), route);
      if (!aPageSuivante(charge) && membres.length < this.taillePage) {
        if (total !== null && tout.length < total) {
          throw new ErreurOtf('page-manquante', `${route} : page manquante (${tout.length} éléments reçus sur ${total}).`);
        }
        return verifierElements(tout, route);
      }
    }
    throw new ErreurOtf('trop-de-pages', `${route} : plus de ${this.pagesMax} pages.`);
  }

  private async obtenir(route: RouteOtf, parametres: ParametresListe = {}, page?: number): Promise<unknown> {
    if (!(ROUTES_AUTORISEES as readonly string[]).includes(route)) {
      throw new ErreurOtf('route-interdite', 'Route OTF non autorisée.');
    }
    if (this.jetonRefuse) {
      throw new ErreurOtf('jeton-refuse', 'Jeton OTF refusé (401) : aucun nouvel essai.', 401);
    }
    const url = new URL(route.slice(1), this.base);
    if (page !== undefined) {
      url.searchParams.set('start', String((page - 1) * this.taillePage + 1));
      url.searchParams.set('limit', String(this.taillePage));
    }
    if (parametres.saison !== undefined) {
      if (!Number.isInteger(parametres.saison) || parametres.saison < 1900 || parametres.saison > 2200) {
        throw new ErreurOtf('forme', 'Saison OTF invalide.');
      }
      url.searchParams.set('season', String(parametres.saison));
    }
    if (parametres.avecCultures) url.searchParams.set('withCultivations', VALEUR_AVEC_CULTURES);

    await this.attendreSonTour();

    const controleur = new AbortController();
    const minuteur = setTimeout(() => controleur.abort(), this.delaiMs);
    let reponse: ReponseOtf;
    try {
      reponse = await this.fetchImpl(url, {
        method: 'GET',
        headers: { Accept: 'application/json', Authorization: `Bearer ${this.jeton}` },
        signal: controleur.signal,
        redirect: 'error', // une redirection ne doit jamais mener hors de la liste blanche
      });
    } catch (e) {
      clearTimeout(minuteur);
      if (controleur.signal.aborted) throw new ErreurOtf('delai', `${route} : délai dépassé.`);
      throw new ErreurOtf('reseau', `${route} : OTF injoignable.`);
    }
    clearTimeout(minuteur);

    if (reponse.status === 401) {
      this.jetonRefuse = true;
      throw new ErreurOtf('jeton-refuse', 'Jeton OTF refusé (401) : aucun nouvel essai.', 401);
    }
    if (reponse.status === 429) {
      await this.horloge.dormir(PAUSE_429_MS);
      this.dernierDepart = this.horloge.maintenant();
      // Code de la limite (rate_limit_day…) et Retry-After (secondes) : affichés, jamais l'en-tête entier.
      const corps429 = await this.lireCorps(reponse);
      const attente = reponse.headers?.get('Retry-After')?.trim();
      const detail = [
        corps429.includes('rate_limit_day') ? 'quota du jour atteint (rate_limit_day)' : null,
        attente && /^\d{1,9}$/.test(attente) ? `Retry-After : ${attente} s` : null,
      ]
        .filter(Boolean)
        .join(', ');
      throw new ErreurOtf(
        'limite-atteinte',
        `${route} : limite OTF atteinte (429), lecture abandonnée.${detail ? ` ${detail}.` : ''}`,
        429,
      );
    }
    if (reponse.status >= 400 && reponse.status < 500) {
      // Diagnostic des 4xx : paramètres envoyés (jamais l'en-tête) + message d'OTF, 300 caractères au plus.
      const parametresEnvoyes = [...url.searchParams].map(([k, v]) => `${k}=${v}`).join(', ') || 'aucun';
      const corps = await this.lireCorps(reponse);
      throw new ErreurOtf(
        'statut',
        `${route} : lecture impossible (statut ${reponse.status}). Paramètres envoyés : ${parametresEnvoyes}. Message d'OTF : ${corps}`,
        reponse.status,
      );
    }
    if (!reponse.ok) {
      throw new ErreurOtf('statut', `${route} : lecture impossible (statut ${reponse.status}).`, reponse.status);
    }
    try {
      return await reponse.json();
    } catch {
      throw new ErreurOtf('forme', `${route} : réponse illisible.`);
    }
  }

  /** Corps d'une réponse d'erreur : sur une ligne, 300 caractères au plus, jeton masqué. */
  private async lireCorps(reponse: ReponseOtf): Promise<string> {
    let brut: string;
    try {
      if (reponse.text) brut = await reponse.text();
      else {
        const j = await reponse.json();
        brut = typeof j === 'string' ? j : JSON.stringify(j);
      }
    } catch {
      return '(corps illisible)';
    }
    const propre = String(brut ?? '').split(this.jeton).join('[jeton masqué]').replace(/\s+/g, ' ').trim();
    if (!propre) return '(vide)';
    return propre.length > CORPS_ERREUR_MAX ? `${propre.slice(0, CORPS_ERREUR_MAX)}…` : propre;
  }

  private async attendreSonTour(): Promise<void> {
    for (;;) {
      const maintenant = this.horloge.maintenant();
      // On oublie les départs sortis de la fenêtre de 60 s.
      while (this.departs.length > 0 && maintenant - (this.departs[0] as number) >= FENETRE_MS + MARGE_FENETRE_MS) this.departs.shift();
      let reste = 0;
      if (this.dernierDepart !== null) reste = Math.max(reste, this.dernierDepart + INTERVALLE_MIN_MS - maintenant);
      if (this.departs.length >= APPELS_PAR_MINUTE) {
        reste = Math.max(reste, (this.departs[0] as number) + FENETRE_MS + MARGE_FENETRE_MS - maintenant);
      }
      if (reste <= 0) break;
      await this.horloge.dormir(reste);
    }
    this.dernierDepart = this.horloge.maintenant();
    this.departs.push(this.dernierDepart);
    this.nombreAppels += 1;
  }
}

function estObjet(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function extraireMembres(charge: unknown, route: RouteOtf): unknown[] {
  if (Array.isArray(charge)) return charge;
  if (estObjet(charge)) {
    for (const cle of ['hydra:member', 'member', 'items', 'data', 'list']) {
      const v = charge[cle];
      if (Array.isArray(v)) return v;
    }
  }
  throw new ErreurOtf('forme', `${route} : liste attendue.`);
}

function lireTotal(charge: unknown): number | null {
  if (!estObjet(charge)) return null;
  const n = charge.count;
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 ? n : null;
}

function aPageSuivante(charge: unknown): boolean {
  if (!estObjet(charge)) return false;
  const vue = charge['hydra:view'];
  return estObjet(vue) && typeof vue['hydra:next'] === 'string';
}

function verifierElements(elements: unknown[], route: RouteOtf): Record<string, unknown>[] {
  return elements.map((e) => {
    if (!estObjet(e) || !(typeof e.id === 'number' || typeof e.id === 'string')) {
      throw new ErreurOtf('forme', `${route} : élément sans identifiant.`);
    }
    return e;
  });
}
