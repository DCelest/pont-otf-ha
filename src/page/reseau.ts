// Session 9i : la porte « reseau » de la page, pour une ferme sans Home Assistant OS (docs/PROPOSITION-9.md § 5). Éteinte par
// défaut : seul compose.page.yaml la lance. Mot de passe obligatoire, essais limités, réseau local seulement. Connexion HTTP
// simple (« Basic ») : le mot de passe passe en clair sur le réseau local, le guide le dit. Aucun script, aucun cookie.
import { createHash, timingSafeEqual } from 'node:crypto';

export const MOT_DE_PASSE_MIN = 12;
export const ESSAIS_MAX = 5;
export const ATTENTE_MS = 15 * 60_000;
/** Au-delà, les adresses les plus anciennes sont oubliées : la mémoire reste petite. */
const ADRESSES_MAX = 500;

const nue = (adresse: string | undefined) => (adresse ?? '').replace(/^::ffff:/i, '').replace(/^\[|\]$/g, '').toLowerCase();

/** Une adresse de la maison : jamais une adresse d'Internet. */
export function adresseLocale(adresse: string | undefined): boolean {
  const ip = nue(adresse);
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (m) {
    const [a, b, c, d] = m.slice(1).map(Number) as [number, number, number, number];
    if ([a, b, c, d].some((x) => x > 255)) return false;
    return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }
  return ip === '::1' || /^f[cd][0-9a-f]{2}:[0-9a-f:]+$/.test(ip) || /^fe[89ab][0-9a-f]:[0-9a-f:]+(%\w+)?$/.test(ip);
}

/**
 * Le nom tapé dans le navigateur : une adresse de la maison, ou un nom de machine local. Un nom de domaine d'Internet, ou l'adresse
 * publique de la box, est refusé : la page n'est pas faite pour être ouverte sur Internet.
 */
export function hoteLocal(hote: string | undefined): boolean {
  const m = /^(\[[0-9a-f:.]+\]|[^:]+)(:\d{1,5})?$/i.exec((hote ?? '').trim());
  if (!m) return false;
  const nom = nue(m[1]);
  if (/^[\d.]+$/.test(nom) || nom.includes(':')) return adresseLocale(nom);
  return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.(local|lan|home|internal|home\.arpa))?$/.test(nom);
}

export type Entree = { nom: string } | { code: 401 | 429; message: string };
export type Gardien = (adresse: string | undefined, autorisation: string | undefined, maintenant: number) => Entree;

const empreinte = (t: string) => createHash('sha256').update(t, 'utf8').digest();
/** `Basic …` : le nom sert à dire qui a changé quoi ; seul le mot de passe ouvre. */
function lire(autorisation: string | undefined): { nom: string; mot: string } | null {
  const m = /^Basic ([A-Za-z0-9+/]+=*)$/i.exec(autorisation ?? '');
  if (!m) return null;
  const t = Buffer.from(m[1]!, 'base64').toString('utf8');
  const i = t.indexOf(':');
  return i < 0 ? null : { nom: t.slice(0, i).trim(), mot: t.slice(i + 1) };
}

export function creerGardien(motDePasse: string | undefined): Gardien {
  const attendu = (motDePasse ?? '').trim();
  if (attendu.length < MOT_DE_PASSE_MIN) throw new Error(`PAGE_MOT_DE_PASSE manque ou est trop court : ${MOT_DE_PASSE_MIN} signes au moins. La page ne s'ouvre pas.`);
  const bon = empreinte(attendu);
  const echecs = new Map<string, { n: number; jusque: number }>();
  return (adresse, autorisation, maintenant) => {
    const ip = nue(adresse);
    const e = echecs.get(ip);
    if (e && e.n >= ESSAIS_MAX) {
      // Même le bon mot de passe attend : sinon, essayer encore dirait s'il est bon.
      if (maintenant < e.jusque) return { code: 429, message: 'Trop d’essais. Attendre 15 minutes, puis recommencer.' };
      echecs.delete(ip);
    }
    const lu = lire(autorisation);
    if (!lu) return { code: 401, message: 'Mot de passe demandé.' };
    if (!timingSafeEqual(empreinte(lu.mot), bon)) {
      const n = (echecs.get(ip)?.n ?? 0) + 1;
      echecs.delete(ip);
      echecs.set(ip, { n, jusque: maintenant + ATTENTE_MS });
      if (echecs.size > ADRESSES_MAX) echecs.delete(echecs.keys().next().value!);
      return { code: 401, message: 'Mot de passe refusé.' };
    }
    echecs.delete(ip);
    // Le bon mot de passe sans nom lisible : demandé de nouveau, sans compter un échec.
    return /^[\p{L}\p{N}][\p{L}\p{N} ._'-]{0,39}$/u.test(lu.nom) ? { nom: lu.nom } : { code: 401, message: 'Écrire aussi ton prénom, à la place du nom d’utilisateur.' };
  };
}
