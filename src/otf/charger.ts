// Plan de la source choisie (SOURCE_OTF) : le cache donnees/ s'il est utilisable, sinon une lecture complète.
import path from 'node:path';
import { lireCache, lireEtRanger, type PlanOtf } from './lecture.ts';
import { creerClient, lireSource, type Source } from './source.ts';

export type PlanCharge = { plan: PlanOtf; source: Source; depuisCache: boolean };

export async function chargerPlan(
  env: Record<string, string | undefined>,
  racine: string,
  options: { relire?: boolean } = {},
): Promise<PlanCharge> {
  const source = lireSource(env.SOURCE_OTF);
  const saison = Number(env.OTF_SAISON || '2027');
  if (!Number.isInteger(saison)) throw new Error('OTF_SAISON doit être une année, par exemple 2027.');
  const fichier = path.join(racine, 'donnees', `plan-otf-${source}.json`);
  if (!options.relire) {
    const cache = lireCache(fichier);
    if (cache && cache.saison === saison) return { plan: cache, source, depuisCache: true };
  }
  const plan = await lireEtRanger(creerClient(source, env, racine), saison, fichier);
  return { plan, source, depuisCache: false };
}
