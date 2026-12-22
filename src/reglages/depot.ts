// Le rangement des réglages (docs/PROPOSITION-9.md § 5, session 9a) : donnees/config/, un dossier par version, avec les mêmes
// fichiers YAML que config/. `actuelle.json` dit quelle version sert : on en change d'un seul coup (renommage), jamais à moitié.
// Pas de donnees/config/ (migration pas faite) : rien ne change, config/ sert comme avant.
// Rangement abîmé : une erreur, jamais un retour silencieux à config/ (une interdiction d'arroser serait perdue).
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { isCollection, isSeq, parse, parseDocument, stringify, type Document, type Node, type YAMLSeq } from 'yaml';
import type { Source } from '../otf/source.ts';
import { ErreurZones, estObjet } from '../zones/commun.ts';

export const NOMS_CONFIG = ['zones', 'especes', 'methodes', 'solem', 'sol'] as const;
export type NomConfig = (typeof NOMS_CONFIG)[number];
export type Textes = Record<NomConfig, string>;
/** Empreinte de chaque fichier de config/ le jour de la migration ; `null` : le modèle a servi. */
export type Origine = Partial<Record<NomConfig, string | null>>;

/** Versions gardées, en plus de la première (celle de la migration). */
export const VERSIONS_GARDEES = 50;
/** Le même réglage changé plusieurs fois de suite dans HA : une seule version (sinon une automatisation en boucle viderait l'historique). */
export const REGROUPER_MS = 10 * 60_000;

export type QuiVersion = 'migration' | 'import' | 'Home Assistant' | 'retour' | 'page' | 'assistant';
export type InfoVersion = {
  numero: number;
  /** Quand (ISO). */
  le: string;
  qui: QuiVersion;
  quoi: string[];
  /** Session 9c, `page` : l'utilisateur de Home Assistant qui a enregistré. */
  par?: string;
  /** Changements de HA : identifiants des réglages, et heure du premier (regroupement). */
  reglages?: string[];
  debut?: string;
  /** Annulation seulement (pas un numéro choisi) : la version retrouvée, d'où part l'annulation suivante. */
  restaure?: number;
  /** Migration, import : le fichier de donnees/ où les réglages de HA d'avant ont été mis de côté. */
  reglages_mis_de_cote?: string | null;
};
export type NouvelleVersion = Omit<InfoVersion, 'numero' | 'le'>;
type Pointeur = { format: 1; source: Source; version: string; origine: Origine };

export class ErreurDepot extends ErreurZones {}

export const dossierDepot = (racine: string) => path.join(racine, 'donnees', 'config');
export const empreinte = (texte: string) => createHash('sha256').update(texte).digest('hex');
const RE_VERSION = /^(\d{4,})-\d{8}T\d{6}Z$/;
const abime = (quoi: string) => new ErreurDepot(`donnees/config/ est abîmé (${quoi}) : rien n'est calculé, une interdiction d'arroser était peut-être dedans. Importer une sauvegarde, ou « npm run reglages -- quitter » pour revenir à config/.`);

function ecrireFichier(fichier: string, texte: string): void {
  writeFileSync(`${fichier}.tmp`, texte, { encoding: 'utf8', flush: true });
  renameSync(`${fichier}.tmp`, fichier);
}

export function lirePointeur(dossier: string): Pointeur | null {
  if (!existsSync(dossier)) return null;
  try {
    const p = JSON.parse(readFileSync(path.join(dossier, 'actuelle.json'), 'utf8')) as unknown;
    if (estObjet(p) && p.format === 1 && (p.source === 'vrai' || p.source === 'faux') && typeof p.version === 'string' && RE_VERSION.test(p.version) && estObjet(p.origine)) return p as Pointeur;
  } catch {
    // dit ci-dessous
  }
  throw abime('actuelle.json');
}

/**
 * Le dossier de la version qui sert ; `null` : la migration n'est pas faite, ou elle porte sur l'autre source (le faux plan ne
 * lit jamais les réglages de la vraie ferme, ni l'inverse).
 */
export function dossierActif(racine: string, source: Source): string | null {
  const p = lirePointeur(dossierDepot(racine));
  return p && p.source === source ? path.join(dossierDepot(racine), p.version) : null;
}

/** Le fichier de la ferme existe (jamais le modèle à sa place). */
export function configPresente(racine: string, nom: NomConfig, source: Source): boolean {
  return existsSync(path.join(dossierActif(racine, source) ?? path.join(racine, 'config'), `${nom}.yaml`));
}

function lireInfo(dossier: string, version: string): InfoVersion | null {
  try {
    const i = JSON.parse(readFileSync(path.join(dossier, version, 'version.json'), 'utf8')) as InfoVersion;
    return i.numero === Number(RE_VERSION.exec(version)?.[1]) && Array.isArray(i.quoi) ? i : null;
  } catch {
    return null;
  }
}
const nomsVersions = (dossier: string) => readdirSync(dossier).filter((n) => RE_VERSION.test(n)).sort((a, b) => parseInt(a, 10) - parseInt(b, 10));

/** Les versions lisibles, de la plus ancienne à la plus récente. */
export function versions(racine: string): Array<InfoVersion & { nom: string; actuelle: boolean }> {
  const dossier = dossierDepot(racine);
  const p = lirePointeur(dossier);
  if (!p) return [];
  return nomsVersions(dossier).flatMap((nom) => {
    const i = lireInfo(dossier, nom);
    return i ? [{ ...i, nom, actuelle: nom === p.version }] : [];
  });
}

/** La première version, même si `actuelle.json` est abîmé (« quitter » en a besoin). */
export function premiereVersion(racine: string): InfoVersion | null {
  const dossier = dossierDepot(racine);
  const nom = existsSync(dossier) ? nomsVersions(dossier)[0] : undefined;
  return nom ? lireInfo(dossier, nom) : null;
}

export function lireVersion(racine: string, nom: string): Textes {
  try {
    return Object.fromEntries(NOMS_CONFIG.map((n) => [n, readFileSync(path.join(dossierDepot(racine), nom, `${n}.yaml`), 'utf8')])) as Textes;
  } catch {
    throw abime(`version ${parseInt(nom, 10)}`);
  }
}
export function lireActuelle(racine: string): Textes {
  const p = lirePointeur(dossierDepot(racine));
  if (!p) throw new ErreurDepot("Les réglages sont encore dans config/ : la migration n'est pas faite.");
  return lireVersion(racine, p.version);
}

/** Écrit une version entière dans son dossier, puis la rend actuelle. Une coupure avant la dernière ligne ne change rien. */
export function ecrireVersion(dossier: string, tete: Omit<Pointeur, 'format' | 'version'>, textes: Textes, info: NouvelleVersion, maintenant: Date): InfoVersion {
  mkdirSync(dossier, { recursive: true });
  // Un reste de coupure : jamais devenu une version.
  const enService = (() => { try { return parseInt(lirePointeur(dossier)!.version, 10); } catch { return Infinity; } })();
  for (const n of readdirSync(dossier)) if (n.startsWith('en-cours-') || (RE_VERSION.test(n) && parseInt(n, 10) > enService)) rmSync(path.join(dossier, n), { recursive: true, force: true });
  const numero = nomsVersions(dossier).reduce((m, n) => Math.max(m, parseInt(n, 10)), 0) + 1;
  const complet: InfoVersion = { numero, le: maintenant.toISOString(), ...info };
  const nom = `${String(numero).padStart(4, '0')}-${maintenant.toISOString().replace(/\.\d+Z$/, 'Z').replace(/[-:]/g, '')}`;
  const brouillon = path.join(dossier, `en-cours-${numero}`);
  mkdirSync(brouillon);
  for (const n of NOMS_CONFIG) writeFileSync(path.join(brouillon, `${n}.yaml`), textes[n], { encoding: 'utf8', flush: true });
  writeFileSync(path.join(brouillon, 'version.json'), `${JSON.stringify(complet, null, 2)}\n`, { encoding: 'utf8', flush: true });
  renameSync(brouillon, path.join(dossier, nom));
  const pointeur: Pointeur = { format: 1, source: tete.source, version: nom, origine: tete.origine };
  ecrireFichier(path.join(dossier, 'actuelle.json'), `${JSON.stringify(pointeur, null, 2)}\n`);
  return complet;
}

/** Une nouvelle version dans donnees/config/, puis le ménage. Les textes sont déjà contrôlés par l'appelant. */
export function enregistrer(racine: string, textes: Textes, info: NouvelleVersion, maintenant: Date): InfoVersion {
  const dossier = dossierDepot(racine);
  const p = lirePointeur(dossier);
  if (!p) throw new ErreurDepot("La migration n'est pas faite.");
  const avant = lireInfo(dossier, p.version);
  const debut = Date.parse(avant?.debut ?? '');
  const suite = info.qui === 'Home Assistant' && avant?.qui === 'Home Assistant' && isDeepStrictEqual(avant.reglages, info.reglages)
    && maintenant.getTime() >= debut && maintenant.getTime() - debut < REGROUPER_MS;
  const v = ecrireVersion(dossier, p, textes, info.qui === 'Home Assistant' ? { ...info, debut: suite ? avant.debut! : maintenant.toISOString() } : info, maintenant);
  // Le ménage ne fait jamais échouer un réglage déjà enregistré.
  try {
    const noms = nomsVersions(dossier);
    const actuelle = noms.at(-1);
    const aRetirer = new Set([...(suite ? [p.version] : []), ...noms.slice(1, -VERSIONS_GARDEES)]);
    for (const n of aRetirer) if (n !== actuelle && n !== noms[0]) rmSync(path.join(dossier, n), { recursive: true, force: true });
  } catch {
    // La prochaine fois.
  }
  return v;
}

/** La version que « revenir en arrière » reprendrait : celle d'avant la dernière, puis celle d'avant encore. */
export function versionDAvant(racine: string): (InfoVersion & { nom: string }) | null {
  const l = versions(racine);
  const actuelle = l.find((v) => v.actuelle);
  if (!actuelle) return null;
  const repere = actuelle.restaure ?? actuelle.numero;
  return l.filter((v) => v.numero < repere).at(-1) ?? null;
}

/** Reprend une version : elle devient une version de plus, rien n'est effacé. */
export function reprendre(racine: string, numero: number, maintenant: Date, annulation = false): InfoVersion {
  const v = versions(racine).find((x) => x.numero === numero);
  if (!v) throw new ErreurDepot(`La version ${numero} n'existe pas (ou plus).`);
  return enregistrer(racine, lireVersion(racine, v.nom), { qui: 'retour', quoi: [`Retour à la version ${numero} (${v.le})`], ...(annulation ? { restaure: v.restaure ?? v.numero } : {}) }, maintenant);
}

/** Annule le dernier changement ; une fois de plus : celui d'avant. */
export function annuler(racine: string, maintenant: Date): { reprise: number; nouvelle: InfoVersion } {
  const v = versionDAvant(racine);
  if (!v) throw new ErreurDepot("il n'y a pas de version d'avant");
  return { reprise: v.numero, nouvelle: reprendre(racine, v.numero, maintenant, true) };
}

/** Les fichiers de config/ changés depuis la migration : ils ne sont plus lus, il faut le dire. */
export function origineChangee(racine: string, source: Source): string[] {
  if (!dossierActif(racine, source)) return [];
  const { origine } = lirePointeur(dossierDepot(racine))!;
  return NOMS_CONFIG.filter((n) => {
    if (origine[n] === undefined) return false;
    const f = path.join(racine, 'config', `${n}.yaml`);
    // Fichier retiré après la migration : sans conséquence.
    return existsSync(f) && empreinte(readFileSync(f, 'utf8')) !== origine[n];
  });
}
export function alerteOrigine(racine: string, source: Source): string | null {
  const l = origineChangee(racine, source);
  return l.length ? `${l.map((n) => `config/${n}.yaml`).join(', ')} : changé depuis la migration, mais plus lu. Les réglages sont dans donnees/config/.` : null;
}

function poserEcarts(doc: Document, chemin: Array<string | number>, avant: unknown, apres: unknown): void {
  if (isDeepStrictEqual(avant, apres)) return;
  if (estObjet(avant) && estObjet(apres)) {
    for (const k of Object.keys(avant)) if (!(k in apres)) doc.deleteIn([...chemin, k]);
    for (const k of Object.keys(apres)) poserEcarts(doc, [...chemin, k], avant[k], apres[k]);
  } else if (Array.isArray(avant) && Array.isArray(apres) && avant.length === apres.length) {
    for (const i of apres.keys()) poserEcarts(doc, [...chemin, i], avant[i], apres[i]);
  } else if (Array.isArray(avant) && Array.isArray(apres) && isSeq(doc.getIn(chemin, true)) && avant.length && apres.length) {
    // Un élément de plus ou de moins : les autres gardent leurs commentaires.
    let debut = 0;
    while (debut < Math.min(avant.length, apres.length) && isDeepStrictEqual(avant[debut], apres[debut])) debut += 1;
    let fin = 0;
    while (fin < Math.min(avant.length, apres.length) - debut && isDeepStrictEqual(avant.at(-1 - fin), apres.at(-1 - fin))) fin += 1;
    (doc.getIn(chemin, true) as YAMLSeq).items.splice(debut, avant.length - fin - debut, ...apres.slice(debut, apres.length - fin).map((x) => doc.createNode(x)));
  } else if (apres === null || typeof apres !== 'object') doc.setIn(chemin, apres);
  else {
    const ancien = doc.getIn(chemin, true) as Partial<Node> | undefined;
    const nouveau = doc.createNode(apres) as Node;
    if (ancien?.comment) nouveau.comment = ancien.comment;
    if (ancien?.commentBefore) nouveau.commentBefore = ancien.commentBefore;
    // Une liste écrite sur une ligne le reste, sinon son commentaire de fin de ligne partirait ailleurs.
    if (isCollection(ancien) && isCollection(nouveau) && ancien.flow) nouveau.flow = true;
    doc.setIn(chemin, nouveau);
  }
}

/** Le texte YAML avec ce nouveau contenu : seules les valeurs changées bougent, les commentaires restent. Relu avant d'être rendu. */
export function modifierYaml(texte: string, apres: unknown): string {
  if (isDeepStrictEqual(parse(texte), apres)) return texte;
  try {
    const doc = parseDocument(texte);
    poserEcarts(doc, [], doc.toJS(), apres);
    const sortie = doc.toString({ lineWidth: 0 });
    if (isDeepStrictEqual(parse(sortie), apres)) return sortie;
  } catch {
    // Forme rare (ancre YAML) : le fichier entier est réécrit, sans ses commentaires.
  }
  const sortie = stringify(apres, { lineWidth: 0 });
  if (!isDeepStrictEqual(parse(sortie), apres)) throw new ErreurDepot("Le réglage ne s'écrit pas en YAML sans perte.");
  return sortie;
}
