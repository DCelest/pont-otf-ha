// `npm run application-ha` : prépare dans dist/application-ha/pont_otf_ha le dossier à déposer dans Home Assistant.
// Liste blanche : jamais .env, prive/, donnees/, ni un vrai fichier de config/.
import { cpSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';

const FICHIERS = ['package.json', 'package-lock.json', 'LICENSE', 'NOTICE'];
export function preparerApplication(racine: string, sortie: string): string {
  rmSync(sortie, { recursive: true, force: true });
  mkdirSync(path.join(sortie, 'config'), { recursive: true });
  const depuis = path.join(racine, 'deploiement', 'application-ha');
  for (const f of ['config.yaml', 'Dockerfile']) cpSync(path.join(depuis, f), path.join(sortie, f));
  for (const f of FICHIERS) cpSync(path.join(racine, f), path.join(sortie, f));
  for (const d of ['src', 'exemples']) cpSync(path.join(racine, d), path.join(sortie, d), { recursive: true });
  for (const f of readdirSync(path.join(racine, 'config')).filter((n) => n.endsWith('.exemple.yaml'))) cpSync(path.join(racine, 'config', f), path.join(sortie, 'config', f));
  return sortie;
}

if (import.meta.main) {
  const racine = path.join(import.meta.dirname, '..');
  preparerApplication(racine, path.join(racine, 'dist', 'application-ha', 'pont_otf_ha'));
  console.log('Dossier prêt : dist/application-ha/pont_otf_ha (guide : docs/ha/PAGE-REGLAGES.md).');
}
