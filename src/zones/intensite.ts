// Intensité d'arrosage d'une vanne (mm/h). Fonctions pures. Une valeur inconnue reste `null`, jamais 0.
import type { VanneJour, VanneZones } from '../kc/calcul.ts';

/**
 * Intensité d'un système sur une vanne (mm/h) : celle mesurée sur cette vanne (`intensites` de la vanne), sinon celle de
 * `systemes`. Inconnue : `null`.
 */
export const intensiteSysteme = (v: Pick<VanneZones, 'intensites'>, systemes: Record<string, number | null>, systeme: string): number | null => v.intensites?.[systeme] ?? systemes[systeme] ?? null;

/** Vrai si la surface des lignes d'arbres d'un verger est connue (et la surface totale, à laquelle se rapporte l'intensité). */
export const lignesConnues = (v: VanneZones): boolean => v.type === 'verger' && typeof v.surface_lignes_m2 === 'number' && typeof v.surface_m2 === 'number';

/**
 * Lot 27c (décision du maraîcher, 22/12) : un verger nourrit les lignes d'arbres, pas la prairie. L'intensité de
 * `systemes` est donnée sur toute la bande (`surface_m2`) ; la même eau tombe sur `surface_lignes_m2` seulement :
 * intensité sur les lignes = intensité × surface_m2 / surface_lignes_m2. Le besoin en mm ne change pas, la durée baisse
 * d'autant. Surface des lignes absente : l'intensité de la bande (le plan refuse alors une durée de nuit).
 */
export function intensiteVanne(v: VanneZones, intensite_mm_h: number | null): number | null {
  if (intensite_mm_h === null || !lignesConnues(v)) return intensite_mm_h;
  return (intensite_mm_h * v.surface_m2!) / v.surface_lignes_m2!;
}

/** L'intensité d'une vanne un jour donné, la même pour le plan et le bilan du sol : celle du calcul du jour (station en partie en levée comprise), sinon celle de son système. */
export function intensiteDeCeJour(v: VanneZones, vj: VanneJour | undefined, systemes: Record<string, number | null>): number | null {
  return vj?.intensiteMmH !== undefined ? vj.intensiteMmH : intensiteVanne(v, intensiteSysteme(v, systemes, vj?.systeme ?? v.systeme));
}
