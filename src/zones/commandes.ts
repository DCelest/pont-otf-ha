// Les deux commandes zones:brouillon et zones:valider. Lisent le plan, ne publient et ne commandent rien.
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { chargerPlan } from '../otf/charger.ts';
import { ErreurOtf } from '../otf/erreurs.ts';
import { lireSource } from '../otf/source.ts';
import { dossierActif } from '../reglages/depot.ts';
import { construireBrouillon, ecrireSansEcraser } from './brouillon.ts';
import { ErreurZones, cheminListeVannes, estObjet, jardinsDuPlan, lireYaml } from './commun.ts';
import { lireListeVannes } from './liste-vannes.ts';
import { validerZones } from './valider.ts';

export type Appel = {
  racine: string;
  env: Record<string, string | undefined>;
  args: string[];
  ecrire: (ligne: string) => void;
};

async function preparer({ racine, env, ecrire }: Appel, options: { vannes?: string | undefined; relire?: boolean | undefined }) {
  const fichierListe = cheminListeVannes(racine, options.vannes);
  const liste = lireListeVannes(fichierListe);
  const charge = await chargerPlan(env, racine, { relire: options.relire ?? false });
  const nomListe = path.relative(racine, fichierListe).replaceAll('\\', '/');
  ecrire(`Source : ${charge.source}. Saison : ${charge.plan.saison}. Plan ${charge.depuisCache ? 'du cache, ' : ''}lu le ${charge.plan.lueLe}.`);
  ecrire(`Liste des vannes : ${nomListe} (${liste.vannes.length} vannes).`);
  return { liste, nomListe, ...charge };
}

export async function commandeBrouillon(appel: Appel): Promise<number> {
  const { values } = parseArgs({ args: appel.args, options: { vannes: { type: 'string' }, relire: { type: 'boolean' } } });
  const { liste, nomListe, plan, source } = await preparer(appel, values);
  const { texte, alertes } = construireBrouillon(liste, jardinsDuPlan(plan), {
    source,
    saison: plan.saison,
    lueLe: plan.lueLe,
    liste: nomListe,
  });
  const dossier = path.join(appel.racine, 'config');
  mkdirSync(dossier, { recursive: true });
  const fichier = ecrireSansEcraser(dossier, texte);
  appel.ecrire(`Brouillon écrit : ${path.relative(appel.racine, fichier).replaceAll('\\', '/')}`);
  if (path.basename(fichier) !== 'zones.yaml') appel.ecrire("config/zones.yaml existait déjà : il n'a pas été touché.");
  appel.ecrire(`Alertes : ${alertes.length}`);
  for (const a of alertes) appel.ecrire(`  - ${a}`);
  return 0;
}

export async function commandeValider(appel: Appel): Promise<number> {
  const { values } = parseArgs({
    args: appel.args,
    options: { vannes: { type: 'string' }, fichier: { type: 'string' }, relire: { type: 'boolean' } },
  });
  const depot = values.fichier ? null : dossierActif(appel.racine, lireSource(appel.env.SOURCE_OTF));
  const fichier = path.resolve(appel.racine, values.fichier ?? path.join(depot ?? 'config', 'zones.yaml'));
  if (!existsSync(fichier)) throw new ErreurZones(`${fichier} n'existe pas : lancer d'abord zones:brouillon.`);
  const zones = lireYaml(fichier).toJS() as unknown;
  const { liste, plan, source } = await preparer(appel, values);
  const { erreurs, avertissements } = validerZones(zones, {
    plan: jardinsDuPlan(plan),
    entitesConnues: liste.vannes.map((v) => v.entite),
  });
  if (estObjet(zones) && typeof zones.source_plan === 'string' && zones.source_plan !== source) {
    avertissements.unshift(`Ce fichier vient de la source « ${zones.source_plan} » mais SOURCE_OTF vaut « ${source} ».`);
  }
  appel.ecrire(`Fichier : ${path.relative(appel.racine, fichier).replaceAll('\\', '/')}`);
  for (const a of avertissements) appel.ecrire(`Avertissement : ${a}`);
  for (const e of erreurs) appel.ecrire(`Erreur : ${e}`);
  appel.ecrire(erreurs.length ? `Validation refusée : ${erreurs.length} erreur(s).` : 'Validation sans erreur.');
  return erreurs.length ? 1 : 0;
}

/** Point d'entrée commun : charge .env, affiche les échecs en français, fixe le code de sortie. */
export async function lancer(commande: (appel: Appel) => Promise<number>): Promise<void> {
  const racine = path.join(import.meta.dirname, '..', '..');
  const fichierEnv = path.join(racine, '.env');
  if (existsSync(fichierEnv)) process.loadEnvFile(fichierEnv);
  try {
    process.exitCode = await commande({ racine, env: process.env, args: process.argv.slice(2), ecrire: (l) => console.log(l) });
  } catch (e) {
    if (e instanceof ErreurOtf) console.error(`Échec (${e.code}) : ${e.message}`);
    else console.error(`Échec : ${e instanceof Error ? e.message : 'erreur inconnue'}`);
    process.exitCode = 1;
  }
}
