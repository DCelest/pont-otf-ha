// Passer des fichiers de config/ à donnees/config/ sans perte (docs/PROPOSITION-9.md § 6, session 9a), exporter et importer.
// La config est calculée avant et après, puis comparée : une seule différence, et rien ne change. Les fichiers de config/ ne
// sont jamais modifiés ni effacés. Rien n'est publié, rien n'est lu sur le réseau.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { parseDocument } from 'yaml';
import type { Zones } from '../kc/calcul.ts';
import { lireEspeces } from '../kc/especes.ts';
import { lireMethodes } from '../kc/methodes.ts';
import { lireCache, type PlanOtf } from '../otf/lecture.ts';
import type { Source } from '../otf/source.ts';
import { nomVanne } from '../publication/messages.ts';
import { contientSecret } from '../publication/suivi.ts';
import type { NomEnv } from '../publication/sujets.ts';
import { validerSol } from '../sol/config.ts';
import { estObjet, jardinsDuPlan } from '../zones/commun.ts';
import { validerZones } from '../zones/valider.ts';
import { dossierActif, dossierDepot, ecrireVersion, empreinte, enregistrer, ErreurDepot, lireActuelle, lirePointeur, modifierYaml, NOMS_CONFIG, premiereVersion, type Origine, type Textes } from './depot.ts';
import { appliquerReglages, ecrireMemoire, estMemoire, fichierDeCote, fichierReglages, lireMemoire, memoireVide, mettreDeCote, verser, type Memoire, type ReglageEffectif } from './memoire.ts';

export type Lieu = { racine: string; env: Record<string, string | undefined>; environnement: NomEnv; source: Source; maintenant: Date };

export type Calculee = { solem: unknown; zones: unknown; especes: unknown; methodes: unknown; sol: unknown; interdictions: string | null };
type Controle = { calculee: Calculee; alertes: string[]; base: { solem: Record<string, unknown>; zones: Zones }; definitions: ReturnType<typeof appliquerReglages>['definitions']; effectifs: ReglageEffectif[] };

function lireTexte(nom: string, texte: string): unknown {
  const doc = parseDocument(texte);
  if (doc.errors.length) throw new ErreurDepot(`${nom}.yaml : YAML illisible (ligne ${doc.errors[0]!.linePos?.[0].line ?? '?'}).`);
  return doc.toJS() as unknown;
}

/** Tous les contrôles des fichiers d'aujourd'hui, et la config qui sert vraiment, réglages de HA compris. Une erreur : exception. */
function controler(t: Textes, memoire: Memoire, plan: PlanOtf | null, depot: boolean): Controle {
  const zones = lireTexte('zones', t.zones);
  const solem = lireTexte('solem', t.solem);
  if (!estObjet(zones) || !Array.isArray(zones.vannes) || !zones.vannes.every((v) => estObjet(v) && typeof v.entite === 'string') || !estObjet(zones.systemes)) throw new ErreurDepot('zones.yaml : forme inconnue.');
  if (!estObjet(solem)) throw new ErreurDepot('solem.yaml : forme inconnue.');
  const z = zones as unknown as Zones;
  if (new Set(z.vannes.map((v) => nomVanne(v.entite))).size !== z.vannes.length) throw new ErreurDepot('zones.yaml : deux vannes donneraient le même capteur.');
  const verifier = (x: unknown) => {
    if (!plan) return;
    const b = validerZones(x, { plan: jardinsDuPlan(plan), entitesConnues: z.vannes.map((v) => v.entite) });
    const erreurs = b.erreurs.filter((e) => !b.orphelins.includes(e));
    if (erreurs.length) throw new ErreurDepot(`zones.yaml : ${erreurs.join(' ; ')}`);
  };
  verifier(zones);
  const a = appliquerReglages(memoire, solem, z, depot);
  if (!a.solem) throw new ErreurDepot(`solem.yaml : ${a.erreurs.join(' ; ')}`);
  verifier(a.zones);
  const especes = lireEspeces(lireTexte('especes', t.especes), 'especes.yaml');
  const methodes = lireMethodes(lireTexte('methodes', t.methodes), 'methodes.yaml', Object.keys(z.systemes));
  const sol = validerSol(lireTexte('sol', t.sol));
  if (!sol.sol) throw new ErreurDepot(`sol.yaml : ${sol.erreurs.join(' ; ')}`);
  return { calculee: { solem: a.solem, zones: a.zones, especes, methodes, sol: sol.sol, interdictions: a.interdictions }, alertes: a.alertes, base: { solem, zones: z }, definitions: a.definitions, effectifs: a.effectifs };
}

/** Les fichiers qui servent sans donnees/config/. Vrai plan : rien n'est deviné, seul methodes.yaml peut venir du modèle. */
function lireFichiers(l: Lieu): { textes: Textes; origine: Origine } {
  const origine: Origine = {};
  const textes = {} as Textes;
  for (const n of NOMS_CONFIG) {
    const vrai = path.join(l.racine, 'config', `${n}.yaml`);
    const present = l.source === 'vrai' && existsSync(vrai);
    if (l.source === 'vrai' && !present && n !== 'methodes') throw new ErreurDepot(`config/${n}.yaml manque : migration refusée, rien n'est changé.`);
    textes[n] = readFileSync(present ? vrai : path.join(l.racine, 'config', `${n}.exemple.yaml`), 'utf8');
    if (l.source === 'vrai') origine[n] = present ? empreinte(textes[n]) : null;
  }
  return { textes, origine };
}

const planGarde = (l: Lieu) => lireCache(path.join(l.racine, 'donnees', `plan-otf-${l.source}.json`));

export type Prepare = { textes: Textes; reste: Memoire; changes: string[]; alertes: string[]; avant: Calculee; effectifs: ReglageEffectif[]; planVerifie: boolean };

/** Pose les réglages de HA dans les textes, relit le résultat et le compare. Une seule différence : exception. */
export function preparer(textes: Textes, memoire: Memoire, plan: PlanOtf | null, depot = false): Prepare {
  const avant = controler(textes, memoire, plan, depot);
  const { cible, reste, changes } = verser(memoire, avant.definitions, avant.base);
  const apres: Textes = { ...textes, solem: modifierYaml(textes.solem, cible.solem), zones: modifierYaml(textes.zones, cible.zones) };
  const relu = controler(apres, reste, plan, true);
  comparer(avant.calculee, relu.calculee);
  return { textes: apres, reste, changes: changes.map((c) => c.texte), alertes: avant.alertes, avant: avant.calculee, effectifs: relu.effectifs, planVerifie: plan !== null };
}
export function comparer(avant: Calculee, apres: Calculee): void {
  const differents = (Object.keys(avant) as Array<keyof Calculee>).filter((k) => !isDeepStrictEqual(avant[k], apres[k]));
  if (differents.length) throw new ErreurDepot(`La config ne serait pas la même après le changement (${differents.join(', ')}) : rien n'est changé.`);
}

/** Construit donnees/config/ à côté, le relit, le compare, puis le met en place d'un coup. */
function installer(l: Lieu, p: Prepare, origine: Origine, info: { qui: 'migration' | 'import' | 'assistant'; quoi: string[]; par?: string }, inchange: () => boolean): void {
  const dossier = dossierDepot(l.racine);
  const nouveau = `${dossier}.nouveau`;
  // Reste d'une installation coupée : il n'a jamais servi.
  rmSync(nouveau, { recursive: true, force: true });
  const deCote = existsSync(fichierReglages(l.racine, l.environnement)) ? path.basename(fichierDeCote(l.racine, l.environnement, l.maintenant)) : null;
  const v = ecrireVersion(nouveau, { source: l.source, origine }, p.textes, { ...info, reglages_mis_de_cote: deCote }, l.maintenant);
  const ecrits = readdirSync(nouveau).find((n) => parseInt(n, 10) === v.numero)!;
  const relus = Object.fromEntries(NOMS_CONFIG.map((n) => [n, readFileSync(path.join(nouveau, ecrits, `${n}.yaml`), 'utf8')])) as Textes;
  comparer(p.avant, controler(relus, p.reste, planGarde(l), true).calculee);
  if (!inchange()) {
    rmSync(nouveau, { recursive: true, force: true });
    throw new ErreurDepot("Un réglage a changé pendant l'opération : rien n'est changé. Recommencer.");
  }
  // L'ordre compte : coupé entre les deux, les réglages de HA restent posés par-dessus, avec les mêmes valeurs.
  renameSync(nouveau, dossier);
  rangerMemoire(l, p.reste);
}
function rangerMemoire(l: Lieu, reste: Memoire): void {
  mettreDeCote(l.racine, l.environnement, l.maintenant);
  if (Object.keys(reste.valeurs).length) ecrireMemoire(l.racine, l.environnement, reste);
}

const texteMemoire = (l: Lieu) => (existsSync(fichierReglages(l.racine, l.environnement)) ? readFileSync(fichierReglages(l.racine, l.environnement), 'utf8') : null);

/**
 * Session 9c : les réglages en service, prêts à être modifiés par la page. Ceux de HA sont posés dans les textes, comme si la
 * migration était faite ; `depot` dit si elle l'est vraiment (sinon la page ne peut pas enregistrer). N'écrit rien.
 */
export function pourModifier(l: Lieu): { textes: Textes; depot: boolean; enAttente: boolean; plan: PlanOtf | null; calculee: Calculee } {
  const depot = dossierActif(l.racine, l.source) !== null;
  const memoire = lireMemoire(l.racine, l.environnement, depot);
  const plan = planGarde(l);
  const p = preparer(depot ? lireActuelle(l.racine) : lireFichiers(l).textes, memoire, plan, depot);
  return { textes: p.textes, depot, enAttente: Object.keys((depot ? memoire : p.reste).valeurs).length > 0, plan, calculee: p.avant };
}

export function migrer(l: Lieu, aBlanc: boolean): Prepare {
  if (existsSync(dossierDepot(l.racine))) throw new ErreurDepot('donnees/config/ existe déjà : la migration est déjà faite.');
  const { textes, origine } = lireFichiers(l);
  const memoire = texteMemoire(l);
  const p = preparer(textes, lireMemoire(l.racine, l.environnement), planGarde(l));
  if (!aBlanc) installer(l, p, origine, { qui: 'migration', quoi: ['Copie de config/', ...p.changes] }, () => texteMemoire(l) === memoire && isDeepStrictEqual(lireFichiers(l).textes, textes));
  return p;
}

/**
 * Session 9g : la première mise en service, par l'assistant de départ. Seulement pour la vraie ferme, et seulement si elle n'a aucun
 * réglage : ni donnees/config/, ni fichier dans config/. Contrôlée, relue et comparée comme une migration.
 */
export function installerPremiers(l: Lieu, textes: Textes, par: string): void {
  if (l.source !== 'vrai') throw new ErreurDepot("L'assistant ne met rien en service avec le faux plan.");
  const vide = () => !existsSync(dossierDepot(l.racine)) && !NOMS_CONFIG.some((n) => existsSync(path.join(l.racine, 'config', `${n}.yaml`)));
  if (!vide()) throw new ErreurDepot("La ferme a déjà des réglages : l'assistant n'y touche pas.");
  const p = preparer(textes, memoireVide(), planGarde(l), true);
  installer(l, p, Object.fromEntries(NOMS_CONFIG.map((n) => [n, null])) as Origine, { qui: 'assistant', quoi: ['Première configuration, faite avec l’assistant'], par }, vide);
}

const horodatage = (d: Date) => d.toISOString().replace(/[:.]/g, '-');

function estAbime(racine: string): boolean {
  try {
    lirePointeur(dossierDepot(racine));
    return false;
  } catch {
    return true;
  }
}
/** Le rangement de la vraie ferme ne se touche pas avec le faux plan, ni l'inverse. */
export function verifierSource(l: Lieu): void {
  const p = lirePointeur(dossierDepot(l.racine));
  if (p && p.source !== l.source) throw new ErreurDepot(`donnees/config/ contient les réglages du ${p.source} plan, le pont lit le ${l.source} plan (SOURCE_OTF) : rien n'est changé.`);
}

/** Revenir à config/ : donnees/config/ est mis de côté et les réglages de HA d'avant la migration reviennent. */
export function quitter(l: Lieu): { misDeCote: string; reglagesRendus: boolean; /** Pas pu les rendre : pourquoi, et où chercher. */ aRefaire: string | null } {
  const dossier = dossierDepot(l.racine);
  if (!existsSync(dossier)) throw new ErreurDepot("donnees/config/ n'existe pas : config/ sert déjà.");
  if (!estAbime(l.racine)) verifierSource(l);
  if (l.source === 'vrai') lireFichiers(l);
  const premiere = premiereVersion(l.racine);
  const nom = premiere?.reglages_mis_de_cote;
  const avant = nom && /^reglages-[a-z]+\.avant-[\w-]+\.json$/.test(nom) ? path.join(l.racine, 'donnees', nom) : null;
  let retrouves: Memoire | null = null;
  if (avant) {
    try {
      const m = JSON.parse(readFileSync(avant, 'utf8')) as unknown;
      if (estMemoire(m)) retrouves = m;
    } catch {
      // dit par `aRefaire`
    }
  }
  const aRefaire = retrouves || (premiere && !nom) ? null
    : `Les réglages de Home Assistant d'avant la migration n'ont pas pu être rendus (${nom ? `donnees/${nom} absent ou illisible` : `première version illisible ; chercher donnees/reglages-${l.environnement}.avant-….json`}). Refaire à la main les jours et la plage interdits AVANT le prochain plan.`;
  // Les réglages d'avant reviennent AVANT le départ : une plage interdite ne manque à aucun moment.
  mettreDeCote(l.racine, l.environnement, l.maintenant);
  if (retrouves) ecrireMemoire(l.racine, l.environnement, retrouves);
  const cible = `${dossier}.avant-${horodatage(l.maintenant)}`;
  renameSync(dossier, cible);
  return { misDeCote: `donnees/${path.basename(cible)}`, reglagesRendus: retrouves !== null, aRefaire };
}

export type Export = {
  format: 'pont-otf-ha/reglages';
  version: 1;
  cree_le: string;
  source: Source;
  /** Les cinq fichiers, au format de config/. */
  config: Textes;
  /** Les réglages de HA pas encore posés dans les fichiers. */
  reglages: Memoire;
  /** Le journal du sol : chemin dans donnees/bilan/ → contenu. */
  bilan: Record<string, unknown>;
};
const RE_BILAN = /^otf-(faux|vrai)_meteo-(faux|vrai)_ha-(faux|vrai)\/(debut-suivi|jours\/\d{4}-\d{2}-\d{2})\.json$/;

function lireBilan(racine: string): { bilan: Record<string, unknown>; illisibles: string[] } {
  const base = path.join(racine, 'donnees', 'bilan');
  const bilan: Record<string, unknown> = {};
  const illisibles: string[] = [];
  if (!existsSync(base)) return { bilan, illisibles };
  for (const brut of (readdirSync(base, { recursive: true }) as string[]).sort()) {
    const n = brut.replaceAll('\\', '/');
    if (!RE_BILAN.test(n)) continue;
    try {
      bilan[n] = JSON.parse(readFileSync(path.join(base, brut), 'utf8')) as unknown;
    } catch {
      illisibles.push(n);
    }
  }
  return { bilan, illisibles };
}

/** Un seul fichier : réglages et journal du sol, sans aucun secret. */
export function exporter(l: Lieu): { fichier: string; jours: number; illisibles: string[] } {
  const depot = dossierActif(l.racine, l.source) !== null;
  const config = depot ? lireActuelle(l.racine) : lireFichiers(l).textes;
  const { bilan, illisibles } = lireBilan(l.racine);
  const e: Export = { format: 'pont-otf-ha/reglages', version: 1, cree_le: l.maintenant.toISOString(), source: l.source, config, reglages: lireMemoire(l.racine, l.environnement, depot), bilan };
  const texte = `${JSON.stringify(e, null, 1)}\n`;
  if (contientSecret(texte, l.env)) throw new ErreurDepot("Un mot de passe ou un jeton de .env se trouve dans les réglages (commentaire ?) : l'export est refusé. Le retirer du fichier, puis recommencer.");
  const fichier = path.join(l.racine, 'donnees', 'exports', `reglages-${horodatage(l.maintenant)}.json`);
  mkdirSync(path.dirname(fichier), { recursive: true });
  writeFileSync(fichier, texte, { encoding: 'utf8', flag: 'wx' });
  return { fichier, jours: Object.keys(bilan).filter((n) => n.includes('/jours/')).length, illisibles };
}

/** Lit un export et contrôle sa forme : rien n'est corrigé ni deviné. */
export function lireExport(fichier: string): Export {
  let e: unknown;
  try {
    e = JSON.parse(readFileSync(fichier, 'utf8')) as unknown;
  } catch {
    throw new ErreurDepot("Ce fichier n'existe pas, ou n'est pas un export du pont.");
  }
  if (!estObjet(e) || e.format !== 'pont-otf-ha/reglages') throw new ErreurDepot("Ce fichier n'est pas un export du pont.");
  if (e.version !== 1) throw new ErreurDepot('Cet export vient d’une version plus récente du pont.');
  const { config, bilan } = e;
  if ((e.source !== 'vrai' && e.source !== 'faux') || !estObjet(config) || !NOMS_CONFIG.every((n) => typeof config[n] === 'string') || !estMemoire(e.reglages)
    || !estObjet(bilan) || !Object.entries(bilan).every(([n, v]) => RE_BILAN.test(n) && estObjet(v))) throw new ErreurDepot('Export incomplet ou abîmé : rien n’est importé.');
  return { format: e.format, version: 1, cree_le: String(e.cree_le), source: e.source, config: Object.fromEntries(NOMS_CONFIG.map((n) => [n, config[n]])) as Textes, reglages: e.reglages, bilan };
}

/** Ce qui sert avant l'import, pour dire ce qu'il change ; `null` : illisible. */
function enService(l: Lieu): { effectifs: ReglageEffectif[]; interdictions: string | null; textes: Textes } | null {
  try {
    const depot = dossierActif(l.racine, l.source) !== null;
    const textes = depot ? lireActuelle(l.racine) : lireFichiers(l).textes;
    // Mêmes libellés des deux côtés : la config en service est présentée comme si elle était déjà rangée.
    const c = preparer(textes, lireMemoire(l.racine, l.environnement, depot), null, depot);
    return { effectifs: c.effectifs, interdictions: c.avant.interdictions, textes: c.textes };
  } catch {
    return null;
  }
}
/** Un import remplace tout : chaque réglage qui change est dit, les interdictions d'arroser d'abord. */
function ecartsImport(l: Lieu, p: Prepare): string[] {
  const a = enService(l);
  if (!a) return ["Les réglages en service sont illisibles ou absents : impossible de dire ce que l'import change. Vérifier les jours et la plage interdits."];
  const interdictions = a.interdictions === p.avant.interdictions ? [] : [`INTERDICTIONS D'ARROSER : « ${a.interdictions ?? 'inconnues'} » → « ${p.avant.interdictions ?? 'inconnues'} »`];
  const ids = [...new Set([...a.effectifs, ...p.effectifs].map((x) => x.id))];
  const reglages = ids.flatMap((id) => {
    const [x, y] = [a.effectifs.find((e) => e.id === id), p.effectifs.find((e) => e.id === id)];
    return x?.valeur === y?.valeur ? [] : [`${(x ?? y)!.nom} : ${x?.valeur ?? 'absent'} → ${y?.valeur ?? 'absent'}`];
  });
  const fichiers = NOMS_CONFIG.filter((n) => !isDeepStrictEqual(lireTexte(n, a.textes[n]), lireTexte(n, p.textes[n])));
  return [...interdictions, ...reglages, ...(fichiers.length ? [`Contenu différent : ${fichiers.map((n) => `${n}.yaml`).join(', ')}`] : [])];
}

export function importer(l: Lieu, fichier: string, aBlanc: boolean): Prepare & { jours: number; bilanDeCote: string | null; ecarts: string[] } {
  const e = lireExport(fichier);
  if (e.source !== l.source) throw new ErreurDepot(`Cet export vient du ${e.source} plan, le pont lit le ${l.source} plan (SOURCE_OTF) : rien n'est importé.`);
  const existe = existsSync(dossierDepot(l.racine));
  const abime = existe && estAbime(l.racine);
  if (existe && !abime) verifierSource(l);
  const p = preparer(e.config, e.reglages, planGarde(l));
  const ecarts = ecartsImport(l, p);
  const jours = Object.keys(e.bilan).length;
  if (aBlanc) return { ...p, jours, bilanDeCote: null, ecarts };
  const quoi = [`Import de l'export du ${e.cree_le}`];
  // Des fichiers dans config/ : ils ne seront plus lus, un changement doit se dire.
  const origine: Origine = {};
  for (const n of NOMS_CONFIG) {
    const f = path.join(l.racine, 'config', `${n}.yaml`);
    if (l.source === 'vrai') origine[n] = existsSync(f) ? empreinte(readFileSync(f, 'utf8')) : null;
  }
  if (existe) {
    // Rangement abîmé : réparé sur place, il n'y a aucun moment où config/ servirait à sa place.
    if (abime) ecrireVersion(dossierDepot(l.racine), { source: l.source, origine }, p.textes, { qui: 'import', quoi }, l.maintenant);
    else enregistrer(l.racine, p.textes, { qui: 'import', quoi }, l.maintenant);
    rangerMemoire(l, p.reste);
  } else {
    const memoire = texteMemoire(l);
    installer(l, p, origine, { qui: 'import', quoi }, () => texteMemoire(l) === memoire);
  }
  let bilanDeCote: string | null = null;
  if (jours) {
    const base = path.join(l.racine, 'donnees', 'bilan');
    const nouveau = `${base}.nouveau`;
    rmSync(nouveau, { recursive: true, force: true });
    for (const [n, contenu] of Object.entries(e.bilan)) {
      const f = path.join(nouveau, ...n.split('/'));
      mkdirSync(path.dirname(f), { recursive: true });
      writeFileSync(f, `${JSON.stringify(contenu, null, 1)}\n`, 'utf8');
    }
    if (existsSync(base)) {
      renameSync(base, `${base}.avant-${horodatage(l.maintenant)}`);
      bilanDeCote = `donnees/bilan.avant-${horodatage(l.maintenant)}`;
    }
    renameSync(nouveau, base);
  }
  return { ...p, jours, bilanDeCote, ecarts };
}

/** La porte de sortie : les YAML d'un export, prêts à remettre dans config/ (réglages de HA compris). */
export function extraire(l: Lieu, fichier: string): { dossier: string; enAttente: boolean } {
  const e = lireExport(fichier);
  const p = preparer(e.config, e.reglages, null);
  const dossier = path.join(l.racine, 'donnees', 'exports', `config-${horodatage(l.maintenant)}`);
  mkdirSync(path.dirname(dossier), { recursive: true });
  mkdirSync(dossier);
  for (const n of NOMS_CONFIG) writeFileSync(path.join(dossier, `${n}.yaml`), p.textes[n], 'utf8');
  return { dossier, enAttente: Object.keys(p.reste.valeurs).length > 0 };
}
