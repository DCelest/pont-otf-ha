// `npm run application-ha` : prépare dans dist/application-ha un dépôt d'applications Home Assistant (repository.yaml) avec
// l'application pont_otf_ha dedans. Le maraîcher le publie, ou le dossier pont_otf_ha seul se dépose à la main.
// Liste blanche : jamais .env, prive/, donnees/, ni un vrai fichier de config/.
import { cpSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';

const FICHIERS = ['package.json', 'package-lock.json', 'LICENSE', 'NOTICE'];
const MODELES_HA = ['plan_semaine.exemple.yaml', 'carte_irrigation.exemple.yaml'];
export function preparerApplication(racine: string, sortie: string): string {
  rmSync(sortie, { recursive: true, force: true });
  mkdirSync(path.join(sortie, 'config'), { recursive: true });
  const depuis = path.join(racine, 'deploiement', 'application-ha');
  for (const f of ['config.yaml', 'Dockerfile', 'CHANGELOG.md']) cpSync(path.join(depuis, f), path.join(sortie, f));
  for (const f of FICHIERS) cpSync(path.join(racine, f), path.join(sortie, f));
  for (const d of ['src', 'exemples']) cpSync(path.join(racine, d), path.join(sortie, d), { recursive: true });
  for (const f of readdirSync(path.join(racine, 'config')).filter((n) => n.endsWith('.exemple.yaml'))) cpSync(path.join(racine, 'config', f), path.join(sortie, 'config', f));
  // Les deux modèles que la page prépare pour Home Assistant (9h).
  for (const f of MODELES_HA) cpSync(path.join(racine, 'docs', 'ha', f), path.join(sortie, 'docs', 'ha', f));
  return sortie;
}
export function preparerDepot(racine: string, sortie: string): void {
  preparerApplication(racine, path.join(sortie, 'pont_otf_ha'));
  cpSync(path.join(racine, 'deploiement', 'application-ha', 'repository.yaml'), path.join(sortie, 'repository.yaml'));
}

if (import.meta.main) {
  const racine = path.join(import.meta.dirname, '..');
  preparerDepot(racine, path.join(racine, 'dist', 'application-ha'));
  console.log('Dépôt prêt : dist/application-ha, application dans pont_otf_ha (guide : docs/ha/PAGE-REGLAGES.md).');
}
