// Les vannes dont le pont a publié les capteurs (lot 14, AF) : retenues dans donnees/, une liste par
// environnement. Une vanne retirée ou renommée dans zones.yaml voit sa discovery vidée.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Environnement } from './sujets.ts';

export const fichierVannes = (racine: string, env: Environnement) => path.join(racine, 'donnees', `vannes-publiees-${env.nom}.json`);

export function lireVannesPubliees(fichier: string): string[] {
  try {
    const brut = JSON.parse(readFileSync(fichier, 'utf8')) as unknown;
    return Array.isArray(brut) ? brut.filter((v): v is string => typeof v === 'string' && /^[a-z0-9_]+$/.test(v)) : [];
  } catch {
    return [];
  }
}

export function ecrireVannesPubliees(fichier: string, vannes: string[]): void {
  mkdirSync(path.dirname(fichier), { recursive: true });
  writeFileSync(`${fichier}.tmp`, JSON.stringify([...new Set(vannes)].sort()), 'utf8');
  renameSync(`${fichier}.tmp`, fichier);
}
