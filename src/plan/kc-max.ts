// La culture au Kc le plus haut d'une vanne (0.16.0) : la durée suit le Kc moyen de la vanne, donc cette culture reçoit moins
// que son besoin. Ce module dit combien. Il ne change jamais une durée. Fonctions pures ; une valeur inconnue reste `null`.
import { besoinBrut, etmDuJour } from './besoin.ts';
import { besoinBilan } from './bilan-v2.ts';

/** Seuil d'alerte si solem.yaml ne le dit pas : 80 % du besoin (choix du maraîcher, 2026-12-22 ; pas une valeur publiée). */
export const KC_MAX_PART_MIN_PCT_DEFAUT = 80;
/** Sous 2 mm de manque, pas d'alerte : en hiver, un besoin de 1 mm arrondi à la minute donnerait une part sans intérêt. */
export const MANQUE_MIN_MM = 2;

export type KcMax = { culture: string; kc: number; /** Ce que reçoit sa planche ; absente : comme la station. */ intensite_mm_h?: number | null };
type Jour = { et0_mm: number | null; kc: number | null; k_abri: number; aucune_culture: boolean; pluie_utile_mm: number | null; /** Absent : verger, ou plan d'avant la 0.16.0. */ kc_max?: KcMax | null };

/** Le Kc qui compte sur la période : moyenne des jours avec culture. Un de ces jours inconnu, ou aucun jour cultivé : `null`. */
export function kcRetenu(jours: Jour[]): number | null {
  const cultives = jours.filter((j) => !j.aucune_culture);
  if (!cultives.length || cultives.some((j) => j.kc === null)) return null;
  return cultives.reduce((t, j) => t + j.kc!, 0) / cultives.length;
}

/** La culture au Kc le plus haut de la période (le premier jour où il est atteint). Un jour cultivé inconnu : `null`. */
export function kcMaxDePeriode(jours: Jour[]): KcMax | null {
  const cultives = jours.filter((j) => !j.aucune_culture);
  if (!cultives.length || cultives.some((j) => !j.kc_max)) return null;
  return cultives.map((j) => j.kc_max!).reduce((a, b) => (b.kc > a.kc ? b : a));
}

/**
 * L'intensité que reçoit cette culture : celle de sa planche, pas celle de la station (débit mesuré à part, autre système,
 * station en partie en levée). Moyenne des jours cultivés de la période ; un jour inconnu : `null`.
 */
export function intensiteDuKcMax(jours: Jour[], station_mm_h: number): number | null {
  const l = jours.filter((j) => !j.aucune_culture).map((j) => (j.kc_max?.intensite_mm_h === undefined ? station_mm_h : j.kc_max.intensite_mm_h));
  if (!l.length || l.some((i) => i === null)) return null;
  return l.every((i) => i === l[0]) ? l[0]! : l.reduce<number>((t, i) => t + i!, 0) / l.length;
}

/** L'eau reçue comparée au besoin. */
export const partRecue = (besoin_mm: number, recu_mm: number): PartKcMax => ({ besoin_mm, recu_mm, part_pct: besoin_mm > 0 ? (100 * recu_mm) / besoin_mm : null });

export type PartKcMax = { besoin_mm: number; recu_mm: number; /** `null` : aucun besoin, rien à comparer. */ part_pct: number | null };

/**
 * Ce que reçoit la culture au Kc le plus haut, comparé à son besoin : même calcul que la vanne (même manque de départ, même
 * pluie, même cible), avec le Kc le plus haut de chaque jour à la place du Kc moyen.
 * `sol` : manque de départ et cible (version 2) ; `null` : version 1, sans bilan. Un jour inconnu : `null`.
 */
export function partDuKcMax(e: { jours: Jour[]; sol: { depart_mm: number; cible_mm: number } | null; duree_min: number; departs: number; intensite_mm_h: number }): PartKcMax | null {
  if (e.jours.some((j) => !j.aucune_culture && !j.kc_max)) return null;
  const jours = e.jours.map((j) => ({ etm_mm: etmDuJour({ ...j, kc: j.kc_max?.kc ?? null }).etm_mm, pluie_utile_mm: j.pluie_utile_mm }));
  const besoin_mm = e.sol ? besoinBilan(e.sol.depart_mm, e.sol.cible_mm, jours) : besoinBrut(jours);
  if (besoin_mm === null) return null;
  const intensite = intensiteDuKcMax(e.jours, e.intensite_mm_h);
  return intensite === null ? null : partRecue(besoin_mm, (e.duree_min * intensite * e.departs) / 60);
}

/** À dire : sous le seuil, et au moins `MANQUE_MIN_MM` de manque. */
export const kcMaxAssoiffe = (p: PartKcMax, seuil_pct: number): boolean => p.part_pct !== null && p.part_pct < seuil_pct && p.besoin_mm - p.recu_mm >= MANQUE_MIN_MM;
