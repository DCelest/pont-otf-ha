// npm run otf:verifier : lit le plan (source selon SOURCE_OTF) et affiche un résumé.
// Ne publie rien, ne commande rien. N'affiche jamais le jeton.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { diagnostiquerEmplacements, lireEtRanger, resumer } from './lecture.ts';
import { compter, lignesComptage } from '../kc/comptage.ts';
import { creerClient, lireSource } from './source.ts';
import { ErreurOtf } from './erreurs.ts';

const racine = path.join(import.meta.dirname, '..', '..');
const fichierEnv = path.join(racine, '.env');
if (existsSync(fichierEnv)) process.loadEnvFile(fichierEnv);

try {
  const source = lireSource(process.env.SOURCE_OTF);
  const saison = Number(process.env.OTF_SAISON || '2027');
  if (!Number.isInteger(saison)) throw new Error('OTF_SAISON doit être une année, par exemple 2027.');
  console.log(`Source : ${source}. Saison : ${saison}.`);
  const client = creerClient(source, process.env, racine);
  const plan = await lireEtRanger(client, saison, path.join(racine, 'donnees', `plan-otf-${source}.json`));
  const r = resumer(plan);
  console.log(`Jardins : ${r.jardins}`);
  console.log(`Planches : ${r.planches}`);
  console.log(`Séries : ${r.series}`);
  console.log(`Noms des jardins : ${r.nomsJardins.join(' ; ')}`);
  const d = diagnostiquerEmplacements(plan);
  console.log(`Emplacements sans série : ${d.sansSerie}`);
  console.log(`Emplacements de série inconnue : ${d.serieInconnue}`);
  console.log(`Emplacements sur jardin entier : ${d.surJardinEntier}`);
  console.log(`Emplacements de jardin inconnu : ${d.jardinInconnu}`);
  for (const c of d.cultures.slice(0, 10)) {
    console.log(`Culture sur jardin entier : ${c.jardin} / ${c.especes.join(', ') || 'espèce inconnue'} / ${c.surfaceM2 === null ? 'surface inconnue' : `${c.surfaceM2} m²`}`);
  }
  if (d.cultures.length > 10) console.log(`… et ${d.cultures.length - 10} autres.`);
  console.log(`Appels OTF de cette lecture : ${client.appels}.`);
  console.log('Mesure des écarts possibles (lot 17, comptes seulement, aucun appel de plus) :');
  for (const ligne of lignesComptage(compter(plan))) console.log(ligne);
  console.log('Lecture terminée. Rien n\'a été publié.');
} catch (e) {
  if (e instanceof ErreurOtf) console.error(`Échec (${e.code}) : ${e.message}`);
  else console.error(`Échec : ${e instanceof Error ? e.message : 'erreur inconnue'}`);
  process.exitCode = 1;
}
