// L'assistant de départ (session 9g, docs/PROPOSITION-9.md § 4.8) : une ferme qui n'a encore aucun réglage répond écran par écran.
// Les réponses vont dans un brouillon (donnees/assistant-<source>.json), que le pont ne lit jamais : on s'arrête et on reprend.
// À la fin seulement, les cinq fichiers sont construits, contrôlés comme des fichiers, puis mis en service d'un coup.
// Aucun débit, aucune heure, aucune durée n'est inventé : pas répondu = inconnu, et dit. Les coefficients viennent des modèles de config/.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parse, stringify } from 'yaml';
import type { VanneZones } from '../kc/calcul.ts';
import type { PlanOtf } from '../otf/lecture.ts';
import { lireSource, type Source } from '../otf/source.ts';
import { nomLisible } from '../plan/calcul.ts';
import { MINUTES_MAX_PERMIS } from '../plan/solem.ts';
import { nomVanne } from '../publication/messages.ts';
import { MARGE_OUVERTURE_MIN } from '../reglages/definitions.ts';
import { dossierDepot, ErreurDepot, lirePointeur, NOMS_CONFIG, type NomConfig, type Textes } from '../reglages/depot.ts';
import { BORNES, erreursDuSol, TEXTURES, type SolVanne } from '../sol/reserve.ts';
import { estObjet, jardinsDuPlan, SYSTEMES_CONNUS } from '../zones/commun.ts';
import { duPlan, INTERDIT, noteDuNom, OPTIONS } from './champs-cultures.ts';
import { cle, idJardin, nomDEntite } from './champs-vannes.ts';
import { choix, nombre, nomSysteme, ouiNon, virgule, type Champ } from './champs.ts';

export const ETAPES = {
  depart: 'Avant de commencer', boitiers: 'Les programmateurs', vannes: 'Les vannes', jardins: 'Qui arrose quoi ?', debits: 'Les débits', programmes: 'Les programmes Solem',
  heures: 'Les jours et les heures', sol: 'La terre', cultures: 'Les cultures', relecture: 'Relire et terminer',
} as const;
export type Etape = keyof typeof ETAPES;
export const LISTE_ETAPES = Object.keys(ETAPES) as Etape[];
export const estEtape = (x: string): x is Etape => Object.hasOwn(ETAPES, x);
export const suivante = (e: Etape): Etape => LISTE_ETAPES[LISTE_ETAPES.indexOf(e) + 1] ?? 'relecture';
/** Les étapes où l'on ajoute des lignes, une par une. */
export const COLLECTIONS = ['boitiers', 'vannes', 'programmes'] as const;
export type Collection = (typeof COLLECTIONS)[number];
export const estCollection = (e: Etape): e is Collection => (COLLECTIONS as readonly string[]).includes(e);

export type Boitier = { id: number; interrupteur: string };
export type Vanne = { id: number; entite: string; boitier: number; station: number; lieu: VanneZones['type']; systeme: string; kc_fixe: number | null; surface_m2: number | null; surface_lignes_m2: number | null };
export type Programme = { id: number; boitier: number; nom: string; place: 'jour' | 'nuit' | 'jamais'; minutes_min: number | null; minutes_max: number | null; vannes: number[] };
export type Heures = { choix_jours: 'pont' | 'declare'; debut: string | null; heure_limite: string | null; debut_nuit: string | null; fin_nuit: string | null };
export type Terre = { texture: string; profondeur_cm: number } | null;
export type Brouillon = {
  format: 1;
  boitiers: Boitier[];
  vannes: Vanne[];
  programmes: Programme[];
  /** Jardin d'OTF → vanne ; 0 : aucune vanne ne l'arrose. Absent : pas encore répondu. */
  jardins: Record<string, number>;
  /** Pas encore répondu : `null`. Un débit `null` dedans : « je ne sais pas ». */
  debits: Record<string, number | null> | null;
  heures: Heures | null;
  sol: { jardin: Terre; verger: Terre } | null;
  /** Espèce d'OTF → culture de référence, ou `engrais_vert`. `null` : étape pas encore vue. */
  cultures: Record<string, string> | null;
};
export const brouillonVide = (): Brouillon => ({ format: 1, boitiers: [], vannes: [], programmes: [], jardins: {}, debits: null, heures: null, sol: null, cultures: null });

const fichierBrouillon = (racine: string, source: Source) => path.join(racine, 'donnees', `assistant-${source}.json`);

function estBrouillon(b: unknown): b is Brouillon {
  if (!estObjet(b) || b.format !== 1 || !estObjet(b.jardins)) return false;
  const nul = (v: unknown, t: string) => v === null || typeof v === t;
  const liste = (v: unknown, f: (x: Record<string, unknown>) => boolean) => Array.isArray(v) && v.every((x: unknown) => estObjet(x) && Number.isInteger(x.id) && f(x));
  const table = (v: unknown, f: (x: unknown) => boolean) => v === null || (estObjet(v) && Object.values(v).every(f));
  const terre = (v: unknown) => v === null || (estObjet(v) && typeof v.texture === 'string' && typeof v.profondeur_cm === 'number');
  return liste(b.boitiers, (x) => typeof x.interrupteur === 'string')
    && liste(b.vannes, (x) => typeof x.entite === 'string' && typeof x.boitier === 'number' && typeof x.station === 'number' && typeof x.lieu === 'string' && typeof x.systeme === 'string' && nul(x.kc_fixe, 'number') && nul(x.surface_m2, 'number') && nul(x.surface_lignes_m2, 'number'))
    && liste(b.programmes, (x) => typeof x.nom === 'string' && typeof x.boitier === 'number' && typeof x.place === 'string' && nul(x.minutes_min, 'number') && nul(x.minutes_max, 'number') && Array.isArray(x.vannes))
    && table(b.jardins, (x) => typeof x === 'number') && table(b.debits, (x) => nul(x, 'number')) && table(b.cultures, (x) => typeof x === 'string')
    && (b.heures === null || (estObjet(b.heures) && ['debut', 'heure_limite', 'debut_nuit', 'fin_nuit'].every((k) => nul((b.heures as Record<string, unknown>)[k], 'string'))))
    && (b.sol === null || (estObjet(b.sol) && terre(b.sol.jardin) && terre(b.sol.verger)));
}
/** `commence` faux : aucun brouillon. Illisible : exception, jamais un brouillon vide à la place. */
export function lireBrouillon(racine: string, source: Source): { b: Brouillon; commence: boolean } {
  const f = fichierBrouillon(racine, source);
  if (!existsSync(f)) return { b: brouillonVide(), commence: false };
  try {
    const b = JSON.parse(readFileSync(f, 'utf8')) as unknown;
    if (estBrouillon(b)) return { b, commence: true };
  } catch {
    // dit ci-dessous
  }
  throw new ErreurDepot(`le brouillon de l’assistant (donnees/${path.basename(f)}) est illisible`);
}
export function ecrireBrouillon(racine: string, source: Source, b: Brouillon): void {
  const f = fichierBrouillon(racine, source);
  try {
    mkdirSync(path.dirname(f), { recursive: true });
    writeFileSync(`${f}.tmp`, `${JSON.stringify(b, null, 1)}\n`, { encoding: 'utf8', flush: true });
    renameSync(`${f}.tmp`, f);
  } catch {
    throw new ErreurDepot("donnees/ n'est pas modifiable, rien n'est gardé");
  }
}
/** Recommencer, ou fini : le brouillon est mis de côté, jamais effacé. */
export function rangerBrouillon(racine: string, source: Source, maintenant: Date): void {
  const f = fichierBrouillon(racine, source);
  if (existsSync(f)) renameSync(f, f.replace(/\.json$/, `.avant-${maintenant.toISOString().replace(/[:.]/g, '-')}.json`));
}

/**
 * L'assistant sert-il ici ? `entrainement` : faux plan, tout se fait mais rien n'est mis en service. `ouvert` : ferme sans aucun
 * réglage. `ferme` : des réglages existent déjà ; l'assistant n'y touche jamais.
 */
export type Acces = { etat: 'entrainement' | 'ouvert' } | { etat: 'ferme'; pourquoi: string; /** Réglages en service, faits ici ou ailleurs. */ enService: boolean };
export function acces(racine: string, env: Record<string, string | undefined>): Acces {
  const source = lireSource(env.SOURCE_OTF);
  if (source === 'faux') return { etat: 'entrainement' };
  let p: ReturnType<typeof lirePointeur>;
  try {
    p = lirePointeur(dossierDepot(racine));
  } catch (x) {
    return { etat: 'ferme', enService: false, pourquoi: x instanceof Error ? x.message : 'réglages illisibles' };
  }
  if (p?.source === 'vrai') return { etat: 'ferme', enService: true, pourquoi: 'Les réglages de la ferme sont déjà en service. Ils se changent dans les écrans de l’accueil.' };
  if (p) return { etat: 'ferme', enService: false, pourquoi: 'donnees/config/ contient les réglages du faux plan. Les mettre de côté d’abord : « npm run reglages -- quitter », avec SOURCE_OTF=faux.' };
  const presents = NOMS_CONFIG.filter((n) => existsSync(path.join(racine, 'config', `${n}.yaml`)));
  return presents.length ? { etat: 'ferme', enService: false, pourquoi: `La ferme a déjà des réglages dans des fichiers (${presents.map((n) => `config/${n}.yaml`).join(', ')}). L’assistant ne les remplace pas : ils passent dans la page avec « npm run reglages -- migrer ».` } : { etat: 'ouvert' };
}

export type Modeles = Record<NomConfig, Record<string, unknown>>;
/** Les modèles suivis de config/ : coefficients et fréquences de départ. Leurs vannes, débits et programmes, inventés, ne servent jamais. */
export function lireModeles(racine: string): Modeles {
  return Object.fromEntries(NOMS_CONFIG.map((n) => [n, parse(readFileSync(path.join(racine, 'config', `${n}.exemple.yaml`), 'utf8')) as unknown])) as Modeles;
}
/** Une vanne ouverte plus longtemps est crue bloquée : « au plus » reste dessous. */
export const minutesMaxPermises = (m: Modeles): number => Math.min(MINUTES_MAX_PERMIS, Number(m.sol.ouverture_max_min) - MARGE_OUVERTURE_MIN);

/** Les jardins d'OTF qui ont des planches ou une culture ; `null` : aucun plan gardé ici. */
export const jardinsAPlacer = (plan: PlanOtf | null): string[] | null => (plan ? [...new Set(jardinsDuPlan(plan).jardins.filter((j) => j.planches.length || j.culturesEntieres).map((j) => j.nom))].sort((a, b) => a.localeCompare(b, 'fr', { numeric: true })) : null);
export const especesAPlacer = (plan: PlanOtf | null): string[] | null => duPlan(plan)?.filter((n) => n !== INTERDIT) ?? null;

const RIEN: Champ['poser'] = () => {};
type Case = Omit<Champ, 'poser'>;
const case_ = (c: Case): Champ => ({ ...c, poser: RIEN });
const enTexte = (v: number | null | undefined) => (v === null || v === undefined ? '' : virgule(v));
const LIEUX = [{ valeur: 'plein_champ', libelle: 'plein champ' }, { valeur: 'serre', libelle: 'serre' }, { valeur: 'verger', libelle: 'verger' }];
const PLACES = [{ valeur: 'jour', libelle: 'le jour' }, { valeur: 'nuit', libelle: 'la nuit' }, { valeur: 'jamais', libelle: 'jamais touché' }];
export const placeLisible = (p: Programme['place']) => PLACES.find((x) => x.valeur === p)!.libelle;
const TYPES: Record<string, string> = {
  goutte_planche: 'goutte-à-goutte des planches', goutte_verger: 'goutte-à-goutte du verger', aspersion: 'aspersion (grands arroseurs)', micro_aspersion: 'micro-aspersion (petits arroseurs)', pendulaire: 'pendulaire (arroseurs suspendus)',
};
export const typeLisible = (s: string) => TYPES[s] ?? nomSysteme(s);
const heure = (t: string) => (t.trim() === '' ? { valeur: null } : /^([01]\d|2[0-3]):[0-5]\d$/.test(t.trim()) ? { valeur: t.trim() } : { raison: 'une heure est attendue, comme 09:00' });
const entite = (domaine: 'valve' | 'switch', exemple: string) => (t: string) => (new RegExp(`^${domaine}\\.[a-z0-9_]{1,80}$`).test(t.trim()) ? { valeur: t.trim() } : { raison: `le nom exact dans Home Assistant est attendu, par exemple ${exemple}` });

export const nomBoitier = (b: Brouillon, id: number) => { const x = b.boitiers.find((y) => y.id === id); return x ? nomLisible(x.interrupteur) : 'programmateur inconnu'; };
export const nomDeLaVanne = (v: Vanne) => nomDEntite(v.entite);
const systemesUtilises = (b: Brouillon) => SYSTEMES_CONNUS.filter((s) => b.vannes.some((v) => v.systeme === s));

/** Les cases d'un écran. `id` : la ligne ouverte ; `null` : une ligne de plus, ou une étape sans lignes. */
export function champsEtape(e: Etape, b: Brouillon, plan: PlanOtf | null, m: Modeles, id: number | null): Champ[] {
  const boitiers = b.boitiers.map((x) => ({ valeur: String(x.id), libelle: nomLisible(x.interrupteur) }));
  switch (e) {
    case 'boitiers': {
      const x = b.boitiers.find((y) => y.id === id);
      return [case_({ id: 'interrupteur', section: 'Un programmateur', genre: 'text', nom: 'Son interrupteur dans Home Assistant', texte: x?.interrupteur ?? '', note: 'celui qui s’appelle « arrosage activé ». Exemple : switch.programmateur_a_arrosage_active', lire: entite('switch', 'switch.programmateur_a_arrosage_active') })];
    }
    case 'vannes': {
      const v = b.vannes.find((y) => y.id === id);
      const types = SYSTEMES_CONNUS.map((s) => ({ valeur: s, libelle: typeLisible(s) }));
      const [vanne, verger] = ['La vanne', 'Seulement pour un verger'];
      return [
        case_({ id: 'entite', section: vanne, genre: 'text', nom: 'Son nom dans Home Assistant', texte: v?.entite ?? '', note: 'il commence par « valve. ». Exemple : valve.champ_1', lire: entite('valve', 'valve.champ_1') }),
        case_({ id: 'boitier', section: vanne, genre: 'select', nom: 'Son programmateur', texte: String(v?.boitier ?? b.vannes.at(-1)?.boitier ?? b.boitiers[0]?.id ?? ''), options: boitiers, note: 'le boîtier où son fil est branché', lire: choix(boitiers) }),
        case_({ id: 'station', section: vanne, genre: 'number', nom: 'Numéro de sortie', texte: enTexte(v?.station), note: 'Solem l’appelle « station » ; son application montre ce numéro', lire: nombre({ min: 1, max: 99, pas: 1 }) }),
        case_({ id: 'lieu', section: vanne, genre: 'select', nom: 'Où est-elle ?', texte: v?.lieu ?? 'plein_champ', options: LIEUX, note: 'sous serre, la pluie ne compte pas', lire: choix(LIEUX) }),
        case_({ id: 'systeme', section: vanne, genre: 'select', nom: 'Comment arrose-t-elle ?', texte: v?.systeme ?? 'aspersion', options: types, note: 'le plus courant sur cette vanne ; une planche arrosée autrement se note plus tard', lire: choix(types) }),
        case_({ id: 'surface_m2', section: verger, genre: 'number', nom: 'Surface de toute la bande', texte: enTexte(v?.surface_m2), unite: 'm²', note: 'arbres et herbe', vide: 'inconnue', lire: nombre({ min: 1, max: 100_000, vide: true }) }),
        case_({ id: 'surface_lignes_m2', section: verger, genre: 'number', nom: 'Surface des lignes d’arbres', texte: enTexte(v?.surface_lignes_m2), unite: 'm²', note: 'sans l’herbe : longueur × largeur de chaque ligne', vide: 'inconnue : pas de durée proposée la nuit', lire: nombre({ min: 1, max: 100_000, vide: true }) }),
        case_({ id: 'kc_fixe', section: verger, genre: 'number', nom: 'Coefficient des arbres (Kc)', texte: enTexte(v?.kc_fixe), note: 'ce que boivent les arbres, comparé à un gazon bien arrosé : 1, autant ; 0,5, moitié moins. À demander à un conseiller. Obligatoire si le verger n’est pas dans OTF', vide: 'calculé d’après OTF', lire: nombre({ min: 0.05, max: 1.5, vide: true }) }),
      ];
    }
    case 'jardins': {
      const options = [{ valeur: '', libelle: 'à choisir' }, { valeur: '0', libelle: 'aucune vanne' }, ...b.vannes.map((v) => ({ valeur: String(v.id), libelle: `${nomDeLaVanne(v)} (${nomBoitier(b, v.boitier)}, sortie ${v.station})` }))];
      return (jardinsAPlacer(plan) ?? []).map((nom) => case_({ id: idJardin(nom), section: 'Un jardin par ligne', genre: 'select', nom, texte: b.jardins[nom] === undefined ? '' : String(b.jardins[nom]), options, lire: choix(options) }));
    }
    case 'debits':
      return systemesUtilises(b).map((s) => case_({ id: `debit_${s}`, section: 'Un débit par façon d’arroser', genre: 'number', nom: typeLisible(s), texte: enTexte(b.debits?.[s]), unite: 'mm/h', vide: 'je ne sais pas : pas de durée proposée pour l’instant', note: s === 'goutte_verger' ? 'compté sur toute la bande, herbe comprise' : '', lire: nombre({ min: 0.5, max: 150, vide: true }) }));
    case 'programmes': {
      const p = b.programmes.find((y) => y.id === id);
      const max = minutesMaxPermises(m);
      const minutes = nombre({ min: 1, max, pas: 1, vide: true });
      return [
        case_({ id: 'nom', section: 'Le programme', genre: 'text', nom: 'Son nom', texte: p?.nom ?? '', note: 'exactement comme dans l’application Solem, majuscules comprises. Exemple : Programme A', lire: (t) => (t.trim() === '' ? { raison: 'le nom du programme est attendu' } : t !== t.trim() ? { raison: 'il y a un espace avant ou après le nom : l’enlever' } : /^[\d\s]+$/.test(t) ? { raison: 'seulement des chiffres : Solem le prendrait pour un numéro. Lui donner un nom avec des lettres' } : { valeur: t }) }),
        case_({ id: 'boitier', section: 'Le programme', genre: 'select', nom: 'Son programmateur', texte: String(p?.boitier ?? b.boitiers[0]?.id ?? ''), options: boitiers, lire: choix(boitiers) }),
        case_({ id: 'place', section: 'Le programme', genre: 'select', nom: 'Quand ?', texte: p?.place ?? 'jour', options: PLACES, note: '« jamais touché » : le pont ne propose rien, Solem garde ses réglages', lire: choix(PLACES) }),
        ...b.vannes.map((v) => {
          const autre = b.programmes.find((x) => x !== p && x.vannes.includes(v.id));
          return case_({ id: `vanne_${v.id}`, section: 'Les vannes qu’il ouvre', genre: 'switch', nom: nomDeLaVanne(v), texte: p?.vannes.includes(v.id) ? 'oui' : 'non', note: `${nomBoitier(b, v.boitier)}, sortie ${v.station}${autre ? ` ; déjà dans « ${autre.nom} »` : ''}`, lire: ouiNon });
        }),
        case_({ id: 'minutes_min', section: 'Durées permises, pour chaque vanne', genre: 'number', nom: 'Au moins', texte: p ? enTexte(p.minutes_min) : '', unite: 'min', note: 'plus court, l’eau remplit seulement les tuyaux. Exemple : 2', vide: 'permis seulement pour un programme jamais touché', lire: minutes }),
        case_({ id: 'minutes_max', section: 'Durées permises, pour chaque vanne', genre: 'number', nom: 'Au plus', texte: p ? enTexte(p.minutes_max) : '', unite: 'min', note: `une sécurité contre un arrosage bien trop long. Exemples : 40 pour des jardins, 150 pour un verger au goutte-à-goutte ; jamais plus de ${max}`, vide: 'permis seulement pour un programme jamais touché', lire: minutes }),
      ];
    }
    case 'heures': {
      const h = b.heures;
      const qui = [{ valeur: 'pont', libelle: 'le pont' }, { valeur: 'declare', libelle: 'moi, dans Solem' }];
      const nuit = b.programmes.some((p) => p.place === 'nuit');
      return [
        case_({ id: 'choix_jours', section: 'Qui choisit les jours ?', genre: 'select', nom: 'Les jours sont choisis par', texte: h?.choix_jours ?? 'pont', options: qui, lire: choix(qui) }),
        case_({ id: 'debut', section: 'Le jour', genre: 'time', nom: 'Premier départ', texte: h?.debut ?? '', note: 'par exemple 09:00', vide: 'seulement si tu choisis les jours', lire: heure }),
        case_({ id: 'heure_limite', section: 'Le jour', genre: 'time', nom: 'Tout doit être fini à', texte: h?.heure_limite ?? '', note: 'par exemple 20:00', vide: 'pas de limite, sauf minuit', lire: heure }),
        ...(nuit ? [
          case_({ id: 'debut_nuit', section: 'La nuit', genre: 'time', nom: 'Premier départ, le soir', texte: h?.debut_nuit ?? '', note: 'par exemple 22:00 ; après la fin du jour', vide: 'seulement si tu choisis les jours', lire: heure }),
          case_({ id: 'fin_nuit', section: 'La nuit', genre: 'time', nom: 'Tout doit être fini, le matin, à', texte: h?.fin_nuit ?? '', note: 'par exemple 05:30 ; avant le premier départ du jour', vide: 'seulement si tu choisis les jours', lire: heure }),
        ] : []),
      ];
    }
    case 'sol': {
      const textures = [{ valeur: '', libelle: 'je ne sais pas' }, ...Object.entries(TEXTURES).map(([valeur, t]) => ({ valeur, libelle: t.nom }))];
      const [min, max] = BORNES.profondeur_cm;
      const terre = (k: 'jardin' | 'verger', section: string, note: string) => [
        case_({ id: `texture_${k}`, section, genre: 'select', nom: 'Au toucher, c’est plutôt', texte: b.sol?.[k]?.texture ?? '', options: textures, lire: choix(textures) }),
        case_({ id: `profondeur_${k}`, section, genre: 'number', nom: 'Profondeur des racines', texte: enTexte(b.sol?.[k]?.profondeur_cm), unite: 'cm', note, vide: 'seulement avec « je ne sais pas »', lire: nombre({ min, max, vide: true }) }),
      ];
      return [
        ...(b.vannes.some((v) => v.lieu !== 'verger') ? terre('jardin', 'La terre des jardins', 'prudent : 40. Laitue 30 à 50, tomate 70 à 150 (FAO-56). Roche ou terre tassée plus haut ? Mets cette profondeur-là') : []),
        ...(b.vannes.some((v) => v.lieu === 'verger') ? terre('verger', 'La terre des vergers', 'prudent : 80. Pommiers, poiriers, cerisiers : 100 à 200 (FAO-56)') : []),
      ];
    }
    case 'cultures': {
      const options = [{ valeur: '', libelle: 'plus tard' }, ...OPTIONS];
      return (especesAPlacer(plan) ?? []).map((nom) => case_({ id: `culture_${cle(nom)}`, section: 'Elle boit comme…', genre: 'select', nom, texte: b.cultures?.[nom] ?? '', options, note: noteDuNom(nom), lire: choix(options) }));
    }
    default:
      return [];
  }
}

/** Ce qui ne va pas dans les heures ; vide : bon. Relu à la fin : un programme de nuit a pu s'ajouter entre-temps. */
export function erreursHeures(b: Brouillon, h: Heures): Record<string, string> {
  const r: Record<string, string> = {};
  const nuit = b.programmes.some((p) => p.place === 'nuit');
  const { debut, heure_limite: limite, debut_nuit: soir, fin_nuit: matin } = h;
  if (h.choix_jours === 'declare') {
    for (const [k, v] of Object.entries({ debut, heure_limite: limite, debut_nuit: soir, fin_nuit: matin })) if (v !== null) r[k] = 'cette heure ne sert que si le pont choisit les jours : la vider';
    return r;
  }
  if (debut === null) r.debut = 'à remplir quand le pont choisit les jours';
  else if (limite !== null && limite <= debut) r.heure_limite = `doit venir après le premier départ (${debut})`;
  if (!nuit) return r;
  if (limite === null) r.heure_limite = 'à remplir : la nuit commence après la fin du jour';
  if (soir === null) r.debut_nuit = 'à remplir : un programme est placé la nuit';
  else if (limite !== null && soir < limite) r.debut_nuit = `la nuit doit commencer après la fin du jour (${limite})`;
  if (matin === null) r.fin_nuit = 'à remplir : un programme est placé la nuit';
  else if (matin === soir) r.fin_nuit = 'le début et la fin de la nuit sont les mêmes';
  else if (soir !== null && debut !== null && matin < soir && matin > debut) r.fin_nuit = `la nuit doit finir avant le premier départ du jour (${debut})`;
  return r;
}

const suivant = (l: Array<{ id: number }>) => l.reduce((x, y) => Math.max(x, y.id), 0) + 1;
const poserLigne = <T extends { id: number }>(l: T[], x: T): T[] => (l.some((y) => y.id === x.id) ? l.map((y) => (y.id === x.id ? x : y)) : [...l, x]);
const memeNom = (a: string, b: string) => a.trim().replace(/\s+/g, ' ').toLowerCase() === b.trim().replace(/\s+/g, ' ').toLowerCase();

/** Lit un écran. Une seule case refusée : rien n'est gardé. */
export function repondre(e: Etape, b0: Brouillon, plan: PlanOtf | null, m: Modeles, id: number | null, valeurs: Record<string, string>): { b: Brouillon; refus: Record<string, string> } {
  const b = structuredClone(b0);
  const refus: Record<string, string> = {};
  const lu: Record<string, unknown> = {};
  const champs = champsEtape(e, b0, plan, m, id);
  for (const c of champs) {
    const t = valeurs[c.id];
    const r = t === undefined ? { raison: 'case absente du formulaire' } : c.lire(t);
    if ('raison' in r) refus[c.id] = r.raison;
    else lu[c.id] = r.valeur;
  }
  if (Object.keys(refus).length) return { b: b0, refus };
  switch (e) {
    case 'boitiers': {
      const interrupteur = lu.interrupteur as string;
      if (b.boitiers.some((x) => x.id !== id && x.interrupteur === interrupteur)) refus.interrupteur = 'ce programmateur est déjà dans la liste';
      b.boitiers = poserLigne(b.boitiers, { id: id ?? suivant(b.boitiers), interrupteur });
      break;
    }
    case 'vannes': {
      const v: Vanne = { id: id ?? suivant(b.vannes), entite: lu.entite as string, boitier: Number(lu.boitier), station: lu.station as number, lieu: lu.lieu as Vanne['lieu'], systeme: lu.systeme as string, kc_fixe: lu.kc_fixe as number | null, surface_m2: lu.surface_m2 as number | null, surface_lignes_m2: lu.surface_lignes_m2 as number | null };
      const autres = b.vannes.filter((x) => x.id !== v.id);
      if (autres.some((x) => nomVanne(x.entite) === nomVanne(v.entite))) refus.entite = 'cette vanne est déjà dans la liste';
      const prise = autres.find((x) => x.boitier === v.boitier && x.station === v.station);
      if (prise) refus.station = `la sortie ${v.station} de ce programmateur ouvre déjà ${nomDeLaVanne(prise)}`;
      if (v.lieu !== 'verger') {
        for (const k of ['kc_fixe', 'surface_m2', 'surface_lignes_m2'] as const) if (v[k] !== null) refus[k] = 'seulement pour un verger : vider cette case, ou choisir « verger » plus haut';
        if (v.systeme === 'goutte_verger') refus.systeme = 'pour un jardin, choisir « goutte-à-goutte des planches »';
      } else if (v.surface_lignes_m2 !== null) {
        if (v.surface_m2 === null) refus.surface_m2 = 'à remplir aussi, avec la surface des lignes';
        else if (v.surface_lignes_m2 > v.surface_m2) refus.surface_lignes_m2 = 'plus grande que toute la bande';
      }
      const p = b.programmes.find((x) => x.vannes.includes(v.id));
      if (p && p.boitier !== v.boitier) refus.boitier = `cette vanne est dans le programme « ${p.nom} » d’un autre programmateur : l’enlever de là d’abord`;
      b.vannes = poserLigne(b.vannes, v);
      break;
    }
    case 'jardins':
      b.jardins = Object.fromEntries((jardinsAPlacer(plan) ?? []).flatMap((nom) => { const x = lu[idJardin(nom)] as string; return x === '' ? [] : [[nom, Number(x)]]; }));
      break;
    case 'debits':
      b.debits = Object.fromEntries(systemesUtilises(b).map((s) => [s, lu[`debit_${s}`] as number | null]));
      break;
    case 'programmes': {
      const p: Programme = { id: id ?? suivant(b.programmes), boitier: Number(lu.boitier), nom: lu.nom as string, place: lu.place as Programme['place'], minutes_min: lu.minutes_min as number | null, minutes_max: lu.minutes_max as number | null, vannes: b.vannes.filter((v) => lu[`vanne_${v.id}`] === true).map((v) => v.id) };
      const autres = b.programmes.filter((x) => x.id !== p.id);
      if (autres.some((x) => x.boitier === p.boitier && memeNom(x.nom, p.nom))) refus.nom = 'ce programmateur a déjà un programme de ce nom (majuscules et espaces ne comptent pas)';
      if (!p.vannes.length) refus[b.vannes[0] ? `vanne_${b.vannes[0].id}` : 'nom'] = 'cocher au moins une vanne';
      for (const v of b.vannes.filter((x) => p.vannes.includes(x.id))) {
        const autre = autres.find((x) => x.vannes.includes(v.id));
        if (v.boitier !== p.boitier) refus[`vanne_${v.id}`] = `cette vanne est branchée sur ${nomBoitier(b, v.boitier)}, pas sur ce programmateur`;
        else if (autre) refus[`vanne_${v.id}`] = `déjà dans « ${autre.nom} » : une vanne n’a qu’un programme`;
      }
      if (p.place !== 'jamais') for (const k of ['minutes_min', 'minutes_max'] as const) if (p[k] === null) refus[k] = 'à remplir';
      if (p.minutes_min !== null && p.minutes_max !== null && p.minutes_min > p.minutes_max) refus.minutes_max = `plus petit que « Au moins » (${p.minutes_min} min)`;
      b.programmes = poserLigne(b.programmes, p);
      break;
    }
    case 'heures': {
      b.heures = { choix_jours: lu.choix_jours as Heures['choix_jours'], debut: lu.debut as string | null, heure_limite: lu.heure_limite as string | null, debut_nuit: (lu.debut_nuit ?? null) as string | null, fin_nuit: (lu.fin_nuit ?? null) as string | null };
      Object.assign(refus, erreursHeures(b, b.heures));
      break;
    }
    case 'sol': {
      const terre = (k: 'jardin' | 'verger'): Terre => {
        const [texture, cm] = [lu[`texture_${k}`] as string | undefined, lu[`profondeur_${k}`] as number | null | undefined];
        if (!texture) { if (typeof cm === 'number') refus[`profondeur_${k}`] = 'cette case ne compte pas avec « je ne sais pas » : la vider, ou choisir une terre'; return null; }
        if (typeof cm !== 'number') { refus[`profondeur_${k}`] = 'à remplir quand la terre est choisie'; return null; }
        const x = erreursDuSol({ texture, profondeur_cm: cm });
        if (x.length) refus[`profondeur_${k}`] = x.join(' ').replace(/^sol : /, '');
        return { texture, profondeur_cm: cm };
      };
      b.sol = { jardin: terre('jardin'), verger: terre('verger') };
      break;
    }
    case 'cultures':
      b.cultures = Object.fromEntries((especesAPlacer(plan) ?? []).flatMap((nom) => { const x = lu[`culture_${cle(nom)}`] as string; return x === '' ? [] : [[nom, x]]; }));
      break;
    default:
  }
  return Object.keys(refus).length ? { b: b0, refus } : { b, refus };
}

/** Retire une ligne. Ce qui en dépend encore : refusé, avec la raison. */
export function retirer(e: Collection, b0: Brouillon, id: number): { b: Brouillon } | { raison: string } {
  const b = structuredClone(b0);
  if (e === 'boitiers') {
    const v = b.vannes.find((x) => x.boitier === id);
    const p = b.programmes.find((x) => x.boitier === id);
    if (v || p) return { raison: `${v ? `la vanne ${nomDeLaVanne(v)} y est branchée` : `le programme « ${p!.nom} » est dedans`} : la changer ou la retirer d’abord` };
    b.boitiers = b.boitiers.filter((x) => x.id !== id);
  } else if (e === 'vannes') {
    const p = b.programmes.find((x) => x.vannes.includes(id));
    if (p) return { raison: `cette vanne est dans le programme « ${p.nom} » : l’enlever de là d’abord` };
    b.vannes = b.vannes.filter((x) => x.id !== id);
    // Ses jardins redeviennent « à choisir » : jamais « aucune vanne » sans le demander.
    b.jardins = Object.fromEntries(Object.entries(b.jardins).filter(([, x]) => x !== id));
  } else b.programmes = b.programmes.filter((x) => x.id !== id);
  return { b };
}

export type Manque = { etape: Etape; texte: string };
const siens = (b: Brouillon, v: Vanne, noms: string[]) => noms.filter((j) => b.jardins[j] === v.id);
/** Ce qui empêche de terminer, étape par étape. */
export function manques(b: Brouillon, plan: PlanOtf | null): Manque[] {
  const l: Manque[] = [];
  const dire = (etape: Etape, texte: string) => { l.push({ etape, texte }); };
  const jardins = jardinsAPlacer(plan);
  if (!jardins) dire('depart', 'Le plan OTF n’a pas encore été lu : les jardins ne sont pas connus.');
  if (!b.boitiers.length) dire('boitiers', 'Aucun programmateur.');
  if (!b.vannes.length) dire('vannes', 'Aucune vanne.');
  if (jardins) {
    const sans = jardins.filter((j) => b.jardins[j] === undefined);
    if (sans.length) dire('jardins', `Jardins sans réponse : ${sans.join(', ')}.`);
    for (const v of b.vannes) {
      if (siens(b, v, jardins).length) continue;
      if (v.lieu !== 'verger') dire('jardins', `La vanne ${nomDeLaVanne(v)} n’arrose aucun jardin : lui en donner un, ou la retirer.`);
      else if (v.kc_fixe === null) dire('vannes', `Le verger ${nomDeLaVanne(v)} n’est pas dans OTF : il lui faut un coefficient (Kc).`);
    }
  }
  if (b.vannes.length && (!b.debits || systemesUtilises(b).some((s) => b.debits![s] === undefined))) dire('debits', 'Débits pas encore vus. « Je ne sais pas » est permis.');
  if (!b.programmes.length) dire('programmes', 'Aucun programme.');
  if (!b.heures) dire('heures', 'Jours et heures pas encore choisis.');
  else {
    if (Object.keys(erreursHeures(b, b.heures)).length) dire('heures', 'Les heures ne vont plus avec les programmes : les revoir.');
    if (b.heures.choix_jours === 'pont' && b.programmes.length && !b.programmes.some((p) => p.place === 'jour')) dire('programmes', 'Quand le pont choisit les jours, il faut au moins un programme le jour.');
  }
  return l;
}
/** Permis, mais sans durée proposée ou avec une valeur de départ : à savoir avant de terminer. */
export function aSavoir(b: Brouillon, plan: PlanOtf | null): Manque[] {
  const l: Manque[] = [];
  const dire = (etape: Etape, texte: string) => { l.push({ etape, texte }); };
  const inconnus = systemesUtilises(b).filter((s) => b.debits?.[s] === null);
  if (inconnus.length) dire('debits', `Débit inconnu : ${inconnus.map(typeLisible).join(', ')}. Pas de durée proposée tant qu’il n’est pas mesuré.`);
  const seules = b.vannes.filter((v) => !b.programmes.some((p) => p.vannes.includes(v.id)));
  if (seules.length) dire('programmes', `Dans aucun programme, donc sans durée : ${seules.map(nomDeLaVanne).join(', ')}.`);
  const lignes = b.vannes.filter((v) => v.lieu === 'verger' && v.surface_lignes_m2 === null && b.programmes.some((p) => p.place === 'nuit' && p.vannes.includes(v.id)));
  if (lignes.length) dire('vannes', `Surface des lignes d’arbres inconnue, donc pas de durée la nuit : ${lignes.map(nomDeLaVanne).join(', ')}.`);
  if (b.heures?.choix_jours === 'declare') {
    dire('heures', 'Tu choisis les jours : après la fin, noter les heures et les jours de chaque programme dans « Programmes et ordre ». Sans cela, pas de durée proposée.');
    if (b.programmes.some((p) => p.place === 'nuit')) dire('programmes', 'La nuit n’est conduite par le pont que s’il choisit les jours : ces programmes seront seulement observés.');
  }
  if (b.vannes.some((v) => !b.sol?.[v.lieu === 'verger' ? 'verger' : 'jardin'])) dire('sol', 'Terre pas décrite : une valeur prudente sert. Elle fait arroser un peu plus souvent.');
  const especes = especesAPlacer(plan);
  const sans = especes?.filter((n) => !b.cultures?.[n]) ?? [];
  if (!especes && plan) dire('cultures', 'Une espèce du plan OTF n’a pas de nom : les cultures ne sont pas listées.');
  if (sans.length) dire('cultures', `Cultures sans réponse : ${sans.join(', ')}. La vanne qui les arrose n’a pas de durée tant qu’elles sont en place.`);
  return l;
}

const EN_TETE = '# Créé par l’assistant de départ de la page « Réglages ». Se change dans la page ; explications dans le modèle config/';
/** Les cinq fichiers. À n'appeler que sans `manques`. */
export function construire(b: Brouillon, plan: PlanOtf, m: Modeles): Textes {
  const h = b.heures!;
  const pont = h.choix_jours === 'pont';
  const jardins = jardinsAPlacer(plan)!;
  const interrupteur = (id: number) => b.boitiers.find((x) => x.id === id)!.interrupteur;
  const zones = {
    coefficients: m.zones.coefficients,
    systemes: Object.fromEntries(SYSTEMES_CONNUS.map((s) => [s, b.debits?.[s] ?? null])),
    arroser_engrais_verts: false,
    vannes: b.vannes.map((v) => {
      const terre = b.sol?.[v.lieu === 'verger' ? 'verger' : 'jardin'];
      return {
        entite: v.entite, programmateur: nomLisible(interrupteur(v.boitier)), type: v.lieu, jardins_otf: siens(b, v, jardins), systeme: v.systeme,
        ...(v.lieu === 'verger' ? { ...(v.kc_fixe === null ? {} : { kc_fixe: v.kc_fixe }), surface_m2: v.surface_m2, surface_lignes_m2: v.surface_lignes_m2 } : {}),
        ...(terre ? { sol: { texture: terre.texture, profondeur_cm: terre.profondeur_cm } as SolVanne } : {}),
      };
    }),
    jardins_sans_vanne: jardins.filter((j) => b.jardins[j] === 0),
  };
  const observe = (p: Programme) => (pont ? p.place === 'jamais' && (p.minutes_min === null || p.minutes_max === null) : p.place !== 'jour');
  const refs = (place: Programme['place']) => b.programmes.filter((p) => p.place === place).map((p) => ({ interrupteur: interrupteur(p.boitier), programme: p.nom }));
  const chaine = m.solem.enchainement as Record<string, unknown>;
  const solem = {
    reglages: m.solem.reglages,
    choix_jours: h.choix_jours,
    programmes: b.programmes.map((p) => ({
      interrupteur: interrupteur(p.boitier), programme: p.nom,
      // Jours déclarés sans heure : le pont ne propose rien, et le dit, tant que le maraîcher ne les a pas notés.
      ...(pont ? {} : { departs: { heures: [], jours: 'tous' } }),
      ...(p.minutes_min === null ? {} : { minutes_min: p.minutes_min }), ...(p.minutes_max === null ? {} : { minutes_max: p.minutes_max }), ...(observe(p) ? { observation_seulement: true } : {}),
      stations: b.vannes.filter((v) => p.vannes.includes(v.id)).sort((x, y) => x.station - y.station).map((v) => ({ vanne: v.entite, station: v.station })),
    })),
    ...(pont ? {
      enchainement: {
        actif: true, ordre: refs('jour'), exclus: refs('jamais'), debut: h.debut, marge_min: chaine.marge_min, heure_limite: h.heure_limite,
        ...(refs('nuit').length ? { nuit: { debut: h.debut_nuit, fin: h.fin_nuit, marge_min: chaine.marge_min, ordre: refs('nuit') } } : {}),
      },
    } : {}),
    frequence: { ...(m.solem.frequence as Record<string, unknown>), jours_interdits: [] },
  };
  const especes = { kc_engrais_vert: m.especes.kc_engrais_vert, jours_engrais_vert: m.especes.jours_engrais_vert, especes: { ...b.cultures } };
  // Le sol du modèle commence à une date inventée : ici, à la date du premier calcul.
  const sol = { ...m.sol, reserve_utile_mm: { jardin: null, verger: null }, debut_suivi: null };
  const contenu: Record<NomConfig, unknown> = { zones, solem, especes, sol, methodes: m.methodes };
  return Object.fromEntries(NOMS_CONFIG.map((n) => [n, `${EN_TETE}${n}.exemple.yaml.\n${stringify(contenu[n], { lineWidth: 0, aliasDuplicateObjects: false })}`])) as Textes;
}
