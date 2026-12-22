// Le serveur de la page « Réglages » (sessions 9b et 9c) : module HTTP de Node, aucun script, rien d'Internet. Lire : toute personne
// que la porte laisse entrer. Modifier (POST, huit écrans et l'assistant de départ) : les personnes de la liste seulement. Trois portes :
// - `ha` : dans l'application Home Assistant ; seul le Supervisor est accepté, et seulement avec un utilisateur connecté ;
// - `essai` : sur ce PC seulement (127.0.0.1), jamais en prod ;
// - `reseau` (9i) : conteneur à part, éteint par défaut, réseau local et mot de passe (`reseau.ts`). Qui l'a peut modifier.
// Le pont du NAS (compose.yaml) ne lance pas ce serveur : il n'ouvre toujours aucun port.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { contientSecret, masquer } from '../publication/suivi.ts';
import { ErreurDepot } from '../reglages/depot.ts';
import { agirAssistant, invitation, lireAssistant, type Reponse } from './assistant-ecrans.ts';
import { lireOu, lireOuCulture, lireOuProgramme, lireOuSol, type Ou } from './champs-vannes.ts';
import { estModifiable, type PageModifiable } from './champs.ts';
import { e, estPage, page as pageEntiere, rendre, STYLE, type Modification, type NomPage } from './ecrans.ts';
import { ecranVerifier, formulaire, PREFIXE, type Tete } from './formulaires.ts';
import { definitions } from '../reglages/definitions.ts';
import { estFichierHa, FICHIERS_HA, lireModele, packageHa, tableauHa, type FichierHa } from './fichiers-ha.ts';
import { telephoneDe } from './champs-ha.ts';
import { lireReglages } from './lire.ts';
import { adresseLocale, ATTENTE_MS, creerGardien, hoteLocal } from './reseau.ts';
import { casesDe, culturesGardees, garder, lireService, ouConnu, verifier, type Service } from './modifier.ts';

export type Porte = 'ha' | 'essai' | 'reseau';
/** L'adresse du Supervisor, fixée par Home Assistant (contributors.home-assistant.io, « ingress », lu le 22/12/2026). */
export const SUPERVISEUR = '172.30.32.2';
export const PORT_PAGE = 8099;
const { version: VERSION } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string };

const ENTETES = {
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy': `default-src 'none'; style-src 'sha256-${createHash('sha256').update(STYLE).digest('base64')}'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'`,
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store',
};

/** `null` : la demande peut entrer ; sinon pourquoi elle est refusée. */
export function refus(porte: Porte, adresse: string | undefined, entetes: IncomingMessage['headers']): string | null {
  const ip = (adresse ?? '').replace(/^::ffff:/, '');
  if (porte === 'ha') {
    if (ip !== SUPERVISEUR) return 'adresse refusée';
    return typeof entetes['x-remote-user-id'] === 'string' && entetes['x-remote-user-id'].trim() ? null : 'aucun utilisateur connecté';
  }
  // `reseau` : le mot de passe est demandé ensuite.
  if (porte === 'reseau') return !adresseLocale(ip) ? 'adresse refusée' : hoteLocal(entetes.host) ? null : 'nom de machine refusé';
  if (ip !== '127.0.0.1' && ip !== '::1') return 'adresse refusée';
  // Un site ouvert dans le même navigateur ne doit pas atteindre la page en se faisant passer pour ce PC.
  return /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(entetes.host ?? '') ? null : 'nom de machine refusé';
}

type Contexte = { racine: string; env: Record<string, string | undefined>; ecrire: (l: string) => void; /** Tests seulement. */ maintenant?: () => Date };

export type Personne = { id: string; nom: string; autorisee: boolean };
/** Node lit les en-têtes en latin1 : « é » y arrive en deux signes. */
const entete = (v: string | string[] | undefined) => (typeof v === 'string' ? Buffer.from(v, 'latin1').toString('utf8').trim() : '');
/**
 * Qui demande, et peut-il modifier ? Home Assistant ne dit pas qui est administrateur : la liste `personnes_autorisees` de
 * l'application décide, par nom d'utilisateur ou identifiant, jamais par le nom affiché (chacun peut changer le sien). Vide : personne.
 */
export function personne(porte: Exclude<Porte, 'reseau'>, entetes: IncomingMessage['headers'], env: Record<string, string | undefined>): Personne {
  if (porte === 'essai') return { id: 'ce-pc', nom: 'ce PC', autorisee: true };
  const [id, nom] = [entete(entetes['x-remote-user-id']), entete(entetes['x-remote-user-name'])];
  const liste = (env.PAGE_AUTORISES ?? '').split('\n').map((x) => x.trim().toLowerCase()).filter(Boolean);
  return { id, nom: nom || id, autorisee: [id, nom].some((x) => x !== '' && liste.includes(x.toLowerCase())) };
}

export const CORPS_MAX = 64 * 1024;
class Refus extends Error {
  readonly code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}
async function lireCorps(req: IncomingMessage): Promise<URLSearchParams> {
  if (!/^application\/x-www-form-urlencoded\s*(;|$)/i.test(req.headers['content-type'] ?? '')) throw new Refus(415, 'Formulaire attendu.');
  const morceaux: Buffer[] = [];
  let taille = 0;
  for await (const m of req as AsyncIterable<Buffer>) {
    taille += m.length;
    if (taille > CORPS_MAX) throw new Refus(413, 'Formulaire trop long.');
    morceaux.push(m);
  }
  return new URLSearchParams(Buffer.concat(morceaux).toString('utf8'));
}
/** Les cases envoyées. Une case en double n'est permise que pour une case cochée (« non » caché, puis « oui »). */
function lireCases(corps: URLSearchParams): Record<string, string> {
  const valeurs: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const cle of new Set(corps.keys())) {
    if (!cle.startsWith(PREFIXE)) continue;
    const l = corps.getAll(cle);
    if (l.length > 1 && !(l.length === 2 && l[0] === 'non' && l[1] === 'oui')) throw new Refus(400, 'Formulaire illisible.');
    valeurs[cle.slice(PREFIXE.length)] = l.at(-1)!;
  }
  return valeurs;
}

export function creerPage(porte: Porte, c: Contexte): Server {
  if (porte === 'essai' && (c.env.PONT_ENV ?? '').trim() === 'prod') throw new Error("La page d'essai ne se lance pas avec PONT_ENV=prod.");
  const gardien = porte === 'reseau' ? creerGardien(c.env.PAGE_MOT_DE_PASSE) : null;
  // Les secrets tels qu'ils seraient écrits dans la page.
  const echappe = Object.fromEntries(Object.entries(c.env).map(([k, v]) => [k, v === undefined ? v : e(v.trim())]));
  // Un formulaire ne vaut que pour la personne qui l'a ouvert, et jusqu'au redémarrage : un autre site ne peut pas en fabriquer un.
  const cle = randomBytes(32);
  const jetonDe = (p: Personne) => createHmac('sha256', cle).update(p.id).digest('hex');
  const maintenant = () => c.maintenant?.() ?? new Date();
  const contexte = () => ({ racine: c.racine, env: c.env, maintenant: maintenant() });
  const court = (x: unknown) => (x instanceof Error ? x.message : 'erreur inconnue').split(c.racine).join('');

  /** Ce que la personne peut faire sur cet écran, en lecture (GET). */
  function pourLire(nom: NomPage | 'accueil', p: Personne, fait: string | null, ou: Ou): Modification {
    const dit = `Connecté : ${p.nom}. Rien n’est envoyé à Solem depuis cette page.`;
    if (!p.autorisee) return { bas: `${dit} Lecture seule : pour modifier, ce nom d’utilisateur doit être dans « personnes_autorisees » (configuration de l’application).`, avant: '', contenu: null };
    const avant = fait && /^\d{1,9}$/.test(fait) ? `<section><h2>Enregistré</h2><p>C’est la version ${fait} des réglages.</p></section>` : '';
    if (nom === 'accueil' || !estModifiable(nom)) return { ...(nom === 'accueil' ? { avant: avant + invitation(contexte()) } : { avant }), contenu: null, bas: `${dit} Se modifient ici : semaine, vannes et zones, programmes et ordre, types d’arrosage, sol, cultures, saison, Home Assistant.` };
    try {
      const s = lireService(contexte());
      return { bas: dit, avant: avant + (s.blocage ? `<p class="note">Essai seulement, sans enregistrer : ${e(s.blocage)}.</p>` : ''), contenu: ecran(nom, ou, p, s, {}, {}, null) };
    } catch (x) {
      return { bas: dit, avant: `${avant}<section class="alerte"><h2>Modifier n’est pas possible</h2><p>${e(court(x))}</p></section>`, contenu: null };
    }
  }
  const teteDe = (page: PageModifiable, ou: Ou, p: Personne, s: Service): Tete => ({ page, jeton: jetonDe(p), version: s.version, ou: ouConnu(s, ou) });
  const ecran = (page: PageModifiable, ou: Ou, p: Personne, s: Service, valeurs: Record<string, string>, refuses: Record<string, string>, erreur: string | null) =>
    formulaire(teteDe(page, ou, p, s), s, casesDe(s, page, ou).champs, valeurs, refuses, erreur, page === 'saison' ? culturesGardees(s) : null);

  /** Le jeton du formulaire est celui de cette personne, depuis le démarrage. */
  function verifierJeton(corps: URLSearchParams, p: Personne): void {
    const jeton = Buffer.from(corps.get('jeton') ?? '');
    const attendu = Buffer.from(jetonDe(p));
    if (jeton.length !== attendu.length || !timingSafeEqual(jeton, attendu)) throw new Refus(409, 'Page trop vieille : la rouvrir, puis recommencer.');
  }
  /** Un fichier pour Home Assistant (9h), avec les réglages en service. */
  function fichierHa(f: FichierHa): string {
    const s = lireService(contexte());
    const { solem, zones, cible } = s.reglages;
    if (f === 'tableau') return tableauHa(lireModele(f), definitions(solem, zones, s.depot), s.depot, VERSION);
    const telephone = telephoneDe(cible.solem);
    if (!telephone) throw new Refus(409, 'Choisir d’abord le téléphone dans l’écran « Home Assistant », et enregistrer.');
    return packageHa(lireModele(f), telephone, VERSION);
  }
  /** L'assistant de départ (9g) : lire un écran, ou garder une réponse. */
  async function assistant(p: Personne, demande: URLSearchParams, req: IncomingMessage, lire: boolean): Promise<Reponse> {
    const q = { e: demande.get('e'), v: demande.get('v') };
    let r: Reponse | null;
    if (lire) r = lireAssistant(contexte(), q, p, jetonDe(p));
    else {
      const corps = await lireCorps(req);
      verifierJeton(corps, p);
      r = agirAssistant(contexte(), q, p, jetonDe(p), { action: corps.get('action'), version: corps.get('version'), valeurs: lireCases(corps) });
      if (r && 'aller' in r && corps.get('action') === 'creer') c.ecrire(masquer(`Page Réglages : première configuration mise en service par ${p.nom}.`, c.env));
    }
    if (!r) throw new Refus(lire ? 404 : 400, lire ? 'Page inconnue.' : 'Action inconnue.');
    return r;
  }

  /** Un formulaire reçu. Rend la page à montrer, ou l'adresse où aller après l'enregistrement. */
  async function modifier(page: PageModifiable, ou: Ou, p: Personne, req: IncomingMessage): Promise<{ code: number; contenu: string } | { aller: string }> {
    const corps = await lireCorps(req);
    verifierJeton(corps, p);
    const action = corps.get('action');
    if (action !== 'verifier' && action !== 'corriger' && action !== 'enregistrer') throw new Refus(400, 'Action inconnue.');
    const valeurs = lireCases(corps);
    // Tout ce qui suit est d'un trait : aucun autre changement ne peut se glisser entre le contrôle et l'écriture.
    const ctx = contexte();
    const s = lireService(ctx);
    if (corps.get('version') !== s.version) return { code: 409, contenu: ecran(page, ou, p, s, {}, {}, 'Un réglage ou le plan OTF a changé depuis l’ouverture de cette page. Voici les valeurs d’aujourd’hui : refaire le changement.') };
    if (action === 'corriger') return { code: 200, contenu: ecran(page, ou, p, s, valeurs, {}, null) };
    const v = verifier(ctx, s, page, valeurs, ou);
    if (Object.keys(v.saisie.refus).length || v.erreur) return { code: 422, contenu: ecran(page, ou, p, s, valeurs, v.saisie.refus, v.erreur) };
    if (!v.saisie.changes.length) return { code: 200, contenu: ecran(page, ou, p, s, valeurs, {}, 'Rien n’a changé.') };
    if (action === 'verifier') return { code: 200, contenu: ecranVerifier(teteDe(page, ou, p, s), s, v, valeurs, c.env.PAGE_COPIE === 'oui') };
    try {
      const info = garder(ctx, s, v, p.nom);
      c.ecrire(masquer(`Page Réglages : version ${info.numero} enregistrée par ${p.nom} (${info.quoi.join(' ; ')}).`, c.env));
      return { aller: `./${page}?fait=${info.numero}` };
    } catch (x) {
      if (!(x instanceof ErreurDepot)) throw x;
      return { code: 409, contenu: ecran(page, ou, p, s, valeurs, {}, x.message) };
    }
  }

  const serveur = createServer({ requestTimeout: 10_000, headersTimeout: 5_000, connectionsCheckingInterval: 1_000, maxHeaderSize: 16_384 }, async (req, res) => {
    const repondre = (code: number, texte: string, plus: Record<string, string> = {}) => {
      res.writeHead(code, { ...ENTETES, ...plus, 'Content-Length': Buffer.byteLength(texte) });
      res.end(req.method === 'HEAD' ? undefined : texte);
    };
    const simple = (code: number, texte: string, plus: Record<string, string> = {}) => repondre(code, `<!DOCTYPE html><html lang="fr"><meta charset="utf-8"><title>Pont OTF</title><p>${texte}</p></html>\n`, plus);
    try {
      if (refus(porte, req.socket.remoteAddress, req.headers)) return simple(403, 'Accès refusé.');
      let entree: string | null = null;
      if (gardien) {
        const g = gardien(req.socket.remoteAddress, req.headers.authorization, maintenant().getTime());
        if ('code' in g) {
          if (req.headers.authorization) c.ecrire(g.code === 429 ? 'Page Réglages : trop d’essais, attente de 15 minutes.' : 'Page Réglages : une connexion refusée.');
          return simple(g.code, g.message, g.code === 429 ? { 'Retry-After': String(ATTENTE_MS / 1000) } : { 'WWW-Authenticate': 'Basic realm="Pont OTF", charset="UTF-8"' });
        }
        entree = g.nom;
      }
      const [chemin, question] = (req.url ?? '/').split('?');
      const nom = chemin!.replace(/^\/+/, '');
      if (nom !== '' && nom !== 'assistant' && !estPage(nom)) return simple(404, 'Page inconnue.');
      const demande = new URLSearchParams(question ?? '');
      const ou = nom === 'vannes' ? lireOu(demande.get('v')) : nom === 'sol' ? lireOuSol(demande.get('v')) : nom === 'programmes' ? lireOuProgramme(demande.get('v')) : nom === 'cultures' ? lireOuCulture(demande.get('v')) : ({ sorte: 'liste' } as const);
      if (!ou) return simple(404, 'Page inconnue.');
      const p = porte === 'reseau' ? { id: entree!, nom: entree!, autorisee: true } : personne(porte, req.headers, c.env);
      const lire = req.method === 'GET' || req.method === 'HEAD';
      if (!lire && (req.method !== 'POST' || (nom !== 'assistant' && !estModifiable(nom)))) return simple(405, 'Lecture seule.');
      if (!lire && !p.autorisee) return simple(403, 'Tu peux lire cette page, pas la modifier.');
      let code = 200;
      let m: Modification;
      const bas = `Connecté : ${p.nom}. Rien n’est envoyé à Solem depuis cette page.`;
      const envoyer = (n: number, html: string) => {
        // Dernier filet : un mot de passe recopié dans un réglage ne sort pas.
        if (contientSecret(html, c.env) || contientSecret(html, echappe)) return simple(500, 'Un mot de passe se trouve dans les réglages : page bloquée.');
        return repondre(n, html);
      };
      if (nom === 'assistant') {
        const r = await assistant(p, demande, req, lire);
        return 'aller' in r ? repondre(303, '', { Location: r.aller }) : envoyer(r.code, pageEntiere(r.titre, `<a class="retour" href="./">‹ Accueil</a><h1>${e(r.titre)}</h1>${r.contenu}`, bas));
      }
      if (nom === 'ha' && lire && demande.has('v')) {
        const f = demande.get('v');
        if (!estFichierHa(f)) return simple(404, 'Page inconnue.');
        const texte = fichierHa(f);
        if (contientSecret(texte, c.env)) return simple(500, 'Un mot de passe se trouve dans les réglages : fichier bloqué.');
        return repondre(200, texte, { 'Content-Type': 'application/yaml; charset=utf-8', 'Content-Disposition': `attachment; filename="${FICHIERS_HA[f]}"` });
      }
      if (lire) m = pourLire(nom === '' ? 'accueil' : nom, p, demande.get('fait'), ou);
      else {
        const fait = await modifier(nom as PageModifiable, ou, p, req);
        if ('aller' in fait) return repondre(303, '', { Location: fait.aller });
        code = fait.code;
        m = { bas, avant: '', contenu: fait.contenu };
      }
      return envoyer(code, rendre(lireReglages(c.racine, c.env), nom === '' ? 'accueil' : nom, m));
    } catch (x) {
      if (x instanceof Refus) return simple(x.code, x.message);
      // `req.destroyed` est vrai dès que le formulaire est lu : c'est la réponse qui dit si la personne est partie.
      if (res.headersSent || res.destroyed) return;
      c.ecrire(masquer(`Page Réglages : ${x instanceof Error ? x.message : 'erreur inconnue'}`, c.env));
      return simple(500, 'La page n’a pas pu être faite. Voir le journal.');
    }
  });
  serveur.maxConnections = 20;
  return serveur;
}

export function ouvrirPage(porte: Porte, c: Contexte, port = PORT_PAGE): Promise<Server> {
  const serveur = creerPage(porte, c);
  return new Promise((resolve, reject) => {
    serveur.once('error', reject);
    serveur.listen(port, porte === 'essai' ? '127.0.0.1' : '0.0.0.0', () => {
      serveur.off('error', reject);
      serveur.on('error', () => c.ecrire('Page Réglages : erreur du serveur.'));
      resolve(serveur);
    });
  });
}
