// Fichiers de config du calcul du Kc (zones, espèces, méthodes), lus et vérifiés comme pour un passage.
// Commun au passage de 02 h 30 et au plan de la semaine (lot 19). Ne publie rien.
import path from 'node:path';
import type { PlanOtf } from '../otf/lecture.ts';
import type { Source } from '../otf/source.ts';
import { estObjet, jardinsDuPlan, lireYaml } from '../zones/commun.ts';
import { validerZones } from '../zones/valider.ts';
import { nomVanne } from '../publication/messages.ts';
import type { Zones } from './calcul.ts';
import { cheminConfig } from './commande.ts';
import { lireEspeces, type Especes } from './especes.ts';
import { lireMethodes, type TableMethodes } from './methodes.ts';

export type ConfigKc = { zones: Zones; especes: Especes; methodes: TableMethodes };

/**
 * Lit et vérifie zones.yaml (bloquant sauf jardin sans vanne), espèces et méthodes. Avec le faux plan, toujours
 * les modèles suivis. Les erreurs bloquantes de zones.yaml passent par `signaler` avant l'exception.
 */
export function chargerConfigKc(racine: string, source: Source, plan: PlanOtf, signaler: (m: string) => void = () => {}): ConfigKc {
  const fichier = (n: string) => cheminConfig(racine, undefined, n, source);
  const nom = (f: string) => path.relative(racine, f).replaceAll('\\', '/');
  const contenu = (n: string) => lireYaml(fichier(n)).toJS() as unknown;
  const brut = contenu('zones');
  const entites = estObjet(brut) && Array.isArray(brut.vannes)
    ? brut.vannes.flatMap((v: unknown) => (estObjet(v) && typeof v.entite === 'string' ? [v.entite] : []))
    : [];
  const bilan = validerZones(brut, { plan: jardinsDuPlan(plan), entitesConnues: entites });
  // Un jardin sans vanne (futur jardin) n'empêche pas de calculer : il part dans les alertes.
  const bloquantes = bilan.erreurs.filter((e) => !bilan.orphelins.includes(e));
  if (bloquantes.length) {
    for (const e of bloquantes) signaler(`zones.yaml : ${e}`);
    throw new Error(`${nom(fichier('zones'))} a ${bloquantes.length} erreur(s) (voir npm run zones:valider).`);
  }
  const zones = brut as Zones;
  const noms = zones.vannes.map((v) => nomVanne(v.entite));
  if (new Set(noms).size !== noms.length) throw new Error('Deux vannes de zones.yaml donneraient le même capteur.');
  const especes = lireEspeces(contenu('especes'), nom(fichier('especes')));
  const methodes = lireMethodes(contenu('methodes'), nom(fichier('methodes')), Object.keys(zones.systemes));
  return { zones, especes, methodes };
}
