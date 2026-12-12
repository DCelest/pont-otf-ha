// Ce que le brouillon et la validation de zones.yaml ont en commun.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseDocument, type Document } from 'yaml';
import { diagnostiquerEmplacements, idRelation, type PlanOtf } from '../otf/lecture.ts';

/** Systèmes d'arrosage de SPEC § 4. D'autres peuvent être ajoutés dans `systemes`. */
export const SYSTEMES_CONNUS = ['goutte_planche', 'goutte_verger', 'aspersion', 'micro_aspersion', 'pendulaire'];
export const TYPES = ['serre', 'plein_champ', 'verger'] as const;
export type TypeVanne = (typeof TYPES)[number];

/** Erreur dont le message (en français) se suffit à lui-même. */
export class ErreurZones extends Error {}

export function lireYaml(fichier: string): Document.Parsed {
  let texte: string;
  try {
    texte = readFileSync(fichier, 'utf8');
  } catch {
    throw new ErreurZones(`Fichier introuvable ou illisible : ${fichier}`);
  }
  const doc = parseDocument(texte);
  const erreur = doc.errors[0];
  if (erreur) {
    const ligne = erreur.linePos?.[0].line;
    throw new ErreurZones(`${fichier} : YAML illisible${ligne ? ` à la ligne ${ligne}` : ''} (vérifier les espaces en début de ligne et les guillemets).`);
  }
  return doc;
}

export function estObjet(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** Chemin de la liste des vannes : l'option, sinon la liste privée, sinon l'exemple. */
export function cheminListeVannes(racine: string, option: string | undefined): string {
  if (option) return path.resolve(racine, option);
  const prive = path.join(racine, 'prive', 'vannes.yaml');
  return existsSync(prive) ? prive : path.join(racine, 'config', 'vannes.exemple.yaml');
}

export type JardinPlan = { nom: string; planches: string[]; culturesEntieres: number };

/**
 * Jardins du plan avec leurs planches. Un jardin « de remplissage » (zoneFill) n'est gardé que s'il porte
 * des planches ou une culture. `planchesSansJardin` compte les planches dont le jardin n'est pas dans le plan.
 */
export function jardinsDuPlan(plan: PlanOtf): { jardins: JardinPlan[]; planchesSansJardin: number } {
  const parId = new Map(
    plan.jardins.map((j) => [
      idRelation(j.id),
      {
        nom: typeof j.name === 'string' ? j.name : `Jardin ${String(j.id)}`,
        remplissage: j.zoneFill === true,
        planches: [] as string[],
        culturesEntieres: 0,
      },
    ]),
  );
  let planchesSansJardin = 0;
  for (const b of plan.planches) {
    const jardin = parId.get(idRelation(b.plot ?? b.plotId));
    if (jardin) jardin.planches.push(typeof b.name === 'string' ? b.name : `#${String(b.id)}`);
    else planchesSansJardin += 1;
  }
  for (const c of diagnostiquerEmplacements(plan).cultures) {
    const jardin = [...parId.values()].find((j) => j.nom === c.jardin);
    if (jardin) jardin.culturesEntieres += 1;
  }
  const jardins = [...parId.values()]
    .filter((j) => !j.remplissage || j.planches.length > 0 || j.culturesEntieres > 0)
    .map(({ nom, planches, culturesEntieres }) => ({
      nom,
      planches: planches.sort((a, b) => a.localeCompare(b, 'fr', { numeric: true })),
      culturesEntieres,
    }));
  return { jardins, planchesSansJardin };
}

/** Forme d'un nom sans espaces, casse ni accents : sert à proposer un « nom proche », jamais à rattacher sans le dire. */
export function formeSimple(nom: string): string {
  return nom.normalize('NFD').replace(/[\p{M}\s]/gu, '').toLowerCase();
}

export function nomsProches(nom: string, noms: string[]): string[] {
  const forme = formeSimple(nom);
  return noms.filter((n) => n !== nom && formeSimple(n) === forme);
}
