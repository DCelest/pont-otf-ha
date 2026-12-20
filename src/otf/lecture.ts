// Lecture atomique du plan OTF (SPEC § 3) : tout est lu et vérifié, ou rien n'est rangé.
// Le cache n'est remplacé qu'après une lecture complète et valide.
//
// Origine : le classement des emplacements (diagnostiquerEmplacements) s'inspire de
// lechampdelaurore-boop/module-irrigation-otf-public, commit 3982748,
// lib/domain/otf/crop-plan-mapper.ts (licence PolyForm Shield 1.0.0). Code réécrit.
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { ClientOtf } from './client.ts';
import { ErreurOtf } from './erreurs.ts';

type Liste = Record<string, unknown>[];

export type PlanOtf = {
  lueLe: string;
  /** La saison demandée (OTF_SAISON). */
  saison: number;
  /** Saisons lues dans OTF : la demandée et ses voisines (S−1, S+1) quand OTF les connaît (E1, lot 17). */
  saisons: number[];
  /** Saisons voisines que /configuration ne connaît pas : non lues, signalées. */
  saisonsAbsentes: number[];
  ferme: unknown;
  configuration: { seasonFirst: number; seasonLast: number };
  zones: Liste;
  jardins: Liste;
  planches: Liste;
  plantes: Liste;
  actions: Liste;
  /** Méthodes de travail (GET /actionMethodList) : leur nom dit le système d'arrosage ou le paillage. */
  methodes: Liste;
  series: Liste;
  emplacements: Liste;
  taches: Liste;
};

/** Les saisons lues d'un plan (la demandée seule pour un plan construit à la main, sans liste). */
export function saisonsLues(plan: Pick<PlanOtf, 'saison' | 'saisons'>): number[] {
  return Array.isArray(plan.saisons) && plan.saisons.length > 0 ? plan.saisons : [plan.saison];
}

/** Ajoute les éléments d'une lecture à la liste, sans doubler un identifiant déjà vu. */
function fusionner(tout: Liste, vus: Set<string | null>, ajout: Liste): void {
  for (const e of ajout) {
    const id = idRelation(e.id);
    // Un élément sans identifiant lisible est gardé (verifierElements du client le refuse déjà en amont).
    if (id !== null) {
      if (vus.has(id)) continue;
      vus.add(id);
    }
    tout.push(e);
  }
}

export async function lirePlan(client: ClientOtf, saison: number, maintenant: () => Date = () => new Date()): Promise<PlanOtf> {
  const ferme = verifierUneSeuleFerme(await client.me());
  const configuration = lireConfiguration(await client.configuration());
  if (!Number.isInteger(saison) || saison < configuration.seasonFirst || saison > configuration.seasonLast) {
    throw new ErreurOtf('saison-indisponible', `La saison ${saison} n'est pas disponible dans OTF.`);
  }
  const zones = await client.liste('/zoneList', { saison });
  const jardins = await client.liste('/plotList', { saison });
  const planches = await client.liste('/bedList', { saison });
  const actions = await client.liste('/actionList');
  const methodes = await client.liste('/actionMethodList');
  const plantes = await client.liste('/plantList');
  // Une série appartient à une saison mais peut commencer l'année d'avant et finir l'année d'après : on lit
  // aussi les saisons voisines que OTF connaît (E1). Une saison voisine inconnue d'OTF n'est pas une erreur.
  const saisons = [saison - 1, saison, saison + 1].filter((s) => s >= configuration.seasonFirst && s <= configuration.seasonLast);
  const saisonsAbsentes = [saison - 1, saison + 1].filter((s) => !saisons.includes(s));
  const series: Liste = [];
  const emplacements: Liste = [];
  const taches: Liste = [];
  const vus = { series: new Set<string | null>(), emplacements: new Set<string | null>(), taches: new Set<string | null>() };
  for (const s of saisons) {
    fusionner(series, vus.series, await client.liste('/seriesList', { saison: s, avecCultures: true }));
    fusionner(emplacements, vus.emplacements, await client.liste('/placeList', { saison: s }));
    // Filtré par saison (E4) : une intervention hors série n'a pas de saison et n'est pas lue (SPEC § 3).
    fusionner(taches, vus.taches, await client.liste('/taskList', { saison: s }));
  }

  const plan: PlanOtf = {
    lueLe: maintenant().toISOString(),
    saison,
    saisons,
    saisonsAbsentes,
    ferme,
    configuration,
    zones,
    jardins,
    planches,
    plantes,
    actions,
    methodes,
    series,
    emplacements,
    taches,
  };
  verifierRelations(plan);
  return plan;
}

/** /me doit désigner une seule ferme : plusieurs (ou aucune) = lecture refusée, rien n'est rangé. */
export function verifierUneSeuleFerme(charge: unknown): unknown {
  let liste: unknown[] | null = null;
  if (Array.isArray(charge)) liste = charge;
  else if (charge && typeof charge === 'object') {
    const m = (charge as Record<string, unknown>)['hydra:member'];
    if (Array.isArray(m)) liste = m;
  }
  if (liste === null) return charge;
  if (liste.length === 0) throw new ErreurOtf('ferme-ambigue', '/me : la clé ne donne accès à aucune ferme.');
  if (liste.length > 1) {
    throw new ErreurOtf('ferme-ambigue', `/me : la clé donne accès à ${liste.length} fermes. Utiliser une clé limitée à une seule ferme.`);
  }
  return liste[0];
}

function lireConfiguration(charge: unknown): { seasonFirst: number; seasonLast: number } {
  let brut: unknown = charge;
  if (Array.isArray(charge)) brut = charge[0];
  else if (charge && typeof charge === 'object') {
    const m = (charge as Record<string, unknown>)['hydra:member'];
    if (Array.isArray(m)) brut = m[0];
  }
  const o = brut as Record<string, unknown> | undefined;
  const premiere = o?.seasonFirst;
  const derniere = o?.seasonLast;
  if (!Number.isInteger(premiere) || !Number.isInteger(derniere) || (premiere as number) > (derniere as number)) {
    throw new ErreurOtf('forme', '/configuration : saisons illisibles.');
  }
  return { seasonFirst: premiere as number, seasonLast: derniere as number };
}

export function idRelation(v: unknown): string | null {
  const c = v && typeof v === 'object' ? ((v as Record<string, unknown>).id ?? (v as Record<string, unknown>)['@id']) : v;
  if (typeof c !== 'string' && typeof c !== 'number') return null;
  return String(c).trim().split('/').filter(Boolean).at(-1) ?? null;
}

/** Les liens entre listes doivent mener quelque part : sinon la lecture est refusée, rien n'est rangé. */
function verifierRelations(plan: PlanOtf): void {
  const ids = (l: Liste) => new Set(l.map((e) => idRelation(e.id)));
  const plantes = ids(plan.plantes);
  // Les emplacements (série, planche, jardin) ne sont pas refusés ici : ils sont classés et comptés
  // par diagnostiquerEmplacements (L-bis). Seul un emplacement illisible arrête la lecture.
  for (const p of plan.emplacements) {
    if (!p || typeof p !== 'object') throw new ErreurOtf('forme', '/placeList : emplacement illisible.');
  }
  for (const s of plan.series) {
    if (!Number.isInteger(s.season)) throw new ErreurOtf('forme', '/seriesList : saison illisible.');
    if (!Array.isArray(s.cultivations)) continue;
    for (const c of s.cultivations as Record<string, unknown>[]) {
      const pl = idRelation(c?.plant);
      if (pl === null || !plantes.has(pl)) throw new ErreurOtf('forme', '/seriesList : espèce inconnue.');
    }
  }
  for (const j of plan.jardins) {
    if (j.zoneFill !== true && idRelation(j.zoneId ?? j.zone) === null) throw new ErreurOtf('forme', '/plotList : zone illisible.');
  }
}

export type CultureJardinEntier = { jardin: string; especes: string[]; surfaceM2: number | null };

export type DiagnosticEmplacements = {
  sansSerie: number;
  serieInconnue: number;
  /** Série connue, planche absente de /bedList : culture posée sur un jardin entier (doc OTF « Planches »). */
  surJardinEntier: number;
  jardinInconnu: number;
  cultures: CultureJardinEntier[];
};

function nombreOuNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
}

/** Surface d'un emplacement : area, sinon length (m) × width (cm) / 100, sinon inconnue (jamais 0 par défaut). */
export function surfaceEmplacement(p: Record<string, unknown>): number | null {
  const area = nombreOuNull(p.area);
  if (area !== null) return area;
  const l = nombreOuNull(p.length);
  const w = nombreOuNull(p.width);
  return l !== null && w !== null ? (l * w) / 100 : null;
}

/**
 * Classe les emplacements comme le module de lechampdelaurore-boop (crop-plan-mapper.ts, readSummary) :
 * sans série, de série inconnue (ou d'une autre saison), puis, si la planche est absente de /bedList,
 * culture sur jardin entier rattachée à son jardin (`plot`), ou jardin inconnu. Rien n'est ignoré en silence.
 */
export function diagnostiquerEmplacements(plan: PlanOtf): DiagnosticEmplacements {
  const lues = saisonsLues(plan);
  const series = new Map(plan.series.filter((s) => lues.includes(s.season as number)).map((s) => [idRelation(s.id), s]));
  const planches = new Set(plan.planches.map((b) => idRelation(b.id)));
  const jardins = new Map(plan.jardins.map((j) => [idRelation(j.id), j]));
  const plantes = new Map(plan.plantes.map((p) => [idRelation(p.id), typeof p.name === 'string' ? p.name : `Espèce ${String(p.id)}`]));
  const d: DiagnosticEmplacements = { sansSerie: 0, serieInconnue: 0, surJardinEntier: 0, jardinInconnu: 0, cultures: [] };
  const regroupe = new Map<string, CultureJardinEntier>();
  for (const p of plan.emplacements) {
    if (p.series === null || p.series === undefined) { d.sansSerie += 1; continue; }
    const serie = series.get(idRelation(p.series));
    if (!serie) { d.serieInconnue += 1; continue; }
    const bed = p.bed === null || p.bed === undefined ? null : idRelation(p.bed);
    if (bed !== null && planches.has(bed)) continue;
    const idJardin = p.plot === null || p.plot === undefined ? null : idRelation(p.plot);
    const jardin = idJardin === null ? undefined : jardins.get(idJardin);
    if (!jardin) { d.jardinInconnu += 1; continue; }
    d.surJardinEntier += 1;
    const nom = typeof jardin.name === 'string' ? jardin.name : `Jardin ${String(jardin.id)}`;
    const cultures = Array.isArray(serie.cultivations) ? (serie.cultivations as Record<string, unknown>[]) : [];
    const especes = cultures.map((c) => plantes.get(idRelation(c?.plant)) ?? 'espèce inconnue');
    const cle = `${idJardin}|${idRelation(serie.id)}`;
    const surf = surfaceEmplacement(p);
    const prec = regroupe.get(cle);
    if (!prec) regroupe.set(cle, { jardin: nom, especes, surfaceM2: surf });
    // Une surface inconnue rend le total inconnu : jamais 0.
    else prec.surfaceM2 = prec.surfaceM2 === null || surf === null ? null : prec.surfaceM2 + surf;
  }
  d.cultures = [...regroupe.values()];
  return d;
}

export type Resume = { jardins: number; planches: number; series: number; nomsJardins: string[] };

export function resumer(plan: PlanOtf): Resume {
  const jardins = plan.jardins.filter((j) => j.zoneFill !== true);
  const ids = new Set(jardins.map((j) => idRelation(j.id)));
  const planches = plan.planches.filter((b) => ids.has(idRelation(b.plot ?? b.plotId)));
  return {
    jardins: jardins.length,
    planches: planches.length,
    series: plan.series.length,
    nomsJardins: jardins.map((j) => (typeof j.name === 'string' ? j.name : `Jardin ${String(j.id)}`)),
  };
}

/** Écriture atomique : fichier temporaire puis renommage. Appelée seulement après une lecture complète. */
export function ecrireCache(plan: PlanOtf, fichier: string): void {
  mkdirSync(path.dirname(fichier), { recursive: true });
  const temp = `${fichier}.tmp`;
  try {
    writeFileSync(temp, JSON.stringify(plan), 'utf8');
    renameSync(temp, fichier);
  } catch (e) {
    rmSync(temp, { force: true });
    throw e;
  }
}

/** Lit tout le plan puis, seulement si tout est valide, remplace le cache. Un échec laisse le cache intact. */
export async function lireEtRanger(client: ClientOtf, saison: number, fichier: string): Promise<PlanOtf> {
  const plan = await lirePlan(client, saison);
  ecrireCache(plan, fichier);
  return plan;
}

export function lireCache(fichier: string): PlanOtf | null {
  try {
    const p = JSON.parse(readFileSync(fichier, 'utf8')) as Record<string, unknown>;
    // Un cache d'avant l'étape 4 (sans « methodes ») est refusé : le plan est relu.
    const listes = ['zones', 'jardins', 'planches', 'plantes', 'actions', 'methodes', 'series', 'emplacements', 'taches'];
    // Un cache de la 0.1.1 (sans « saisons », une seule saison lue) est refusé aussi : le plan est relu.
    if (typeof p.lueLe !== 'string' || !Number.isInteger(p.saison) || !Array.isArray(p.saisons) || !Array.isArray(p.saisonsAbsentes) || !listes.every((l) => Array.isArray(p[l]))) return null;
    return p as unknown as PlanOtf;
  } catch {
    return null;
  }
}
