// Le serveur de la page « Réglages » (session 9b) : module HTTP de Node, lecture seule (GET et HEAD), aucun script, rien
// d'Internet. Deux portes seulement :
// - `ha` : dans l'application Home Assistant ; seul le Supervisor est accepté, et seulement avec un utilisateur connecté ;
// - `essai` : sur ce PC seulement (127.0.0.1), jamais en prod.
// Le pont du NAS (compose.yaml) ne lance pas ce serveur : il n'ouvre toujours aucun port.
import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { contientSecret, masquer } from '../publication/suivi.ts';
import { e, estPage, rendre, STYLE } from './ecrans.ts';
import { lireReglages } from './lire.ts';

export type Porte = 'ha' | 'essai';
/** L'adresse du Supervisor, fixée par Home Assistant (contributors.home-assistant.io, « ingress », lu le 22/12/2026). */
export const SUPERVISEUR = '172.30.32.2';
export const PORT_PAGE = 8099;

const ENTETES = {
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy': `default-src 'none'; style-src 'sha256-${createHash('sha256').update(STYLE).digest('base64')}'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'`,
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store',
};

/** `null` : la demande peut entrer ; sinon pourquoi elle est refusée. */
export function refus(porte: Porte, adresse: string | undefined, entetes: IncomingMessage['headers']): string | null {
  const ip = (adresse ?? '').replace(/^::ffff:/, '');
  if (porte === 'ha') {
    if (ip !== SUPERVISEUR) return 'adresse refusée';
    return typeof entetes['x-remote-user-id'] === 'string' && entetes['x-remote-user-id'].trim() ? null : 'aucun utilisateur connecté';
  }
  if (ip !== '127.0.0.1' && ip !== '::1') return 'adresse refusée';
  // Un site ouvert dans le même navigateur ne doit pas atteindre la page en se faisant passer pour ce PC.
  return /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(entetes.host ?? '') ? null : 'nom de machine refusé';
}

type Contexte = { racine: string; env: Record<string, string | undefined>; ecrire: (l: string) => void };

export function creerPage(porte: Porte, c: Contexte): Server {
  if (porte === 'essai' && (c.env.PONT_ENV ?? '').trim() === 'prod') throw new Error("La page d'essai ne se lance pas avec PONT_ENV=prod.");
  // Les secrets tels qu'ils seraient écrits dans la page.
  const echappe = Object.fromEntries(Object.entries(c.env).map(([k, v]) => [k, v === undefined ? v : e(v.trim())]));
  const serveur = createServer({ requestTimeout: 10_000, headersTimeout: 5_000, connectionsCheckingInterval: 1_000, maxHeaderSize: 16_384 }, (req, res) => {
    const repondre = (code: number, texte: string) => {
      res.writeHead(code, { ...ENTETES, 'Content-Length': Buffer.byteLength(texte) });
      res.end(req.method === 'HEAD' ? undefined : texte);
    };
    const simple = (code: number, texte: string) => repondre(code, `<!DOCTYPE html><html lang="fr"><meta charset="utf-8"><title>Pont OTF</title><p>${texte}</p></html>\n`);
    try {
      if (refus(porte, req.socket.remoteAddress, req.headers)) return simple(403, 'Accès refusé.');
      if (req.method !== 'GET' && req.method !== 'HEAD') return simple(405, 'Lecture seule.');
      const nom = (req.url ?? '/').split('?')[0]!.replace(/^\/+/, '');
      if (nom !== '' && !estPage(nom)) return simple(404, 'Page inconnue.');
      const html = rendre(lireReglages(c.racine, c.env), nom === '' ? 'accueil' : nom);
      // Dernier filet : un mot de passe recopié dans un réglage ne sort pas.
      if (contientSecret(html, c.env) || contientSecret(html, echappe)) return simple(500, 'Un mot de passe se trouve dans les réglages : page bloquée.');
      return repondre(200, html);
    } catch (x) {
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
