// Jours d'arrosage choisis par le pont (lot 27b, docs/PROPOSITION-7.md § 2) : combien de jours, puis lesquels.
// Fonctions pures : rien n'est lu, envoyé ni commandé. Une valeur inconnue reste `null`, jamais 0.
//
// Règle (§ 2.1), par station dont le besoin n'est pas nul :
// - jours pour la dose = besoin / dose max par arrosage ; jours pour le sol = consommation de la période / (RAW − cible) ;
//   jours pour l'écart = longueur de la période / écart max entre deux arrosages ; tous arrondis au-dessus ;
// - le plus grand des trois ; si les arrosages deviennent plus petits que la dose mini, moins de jours, jamais sous les
//   jours pour la dose.
// Le programme prend le nombre de jours de sa station la plus exigeante (un programme Solem a un seul calendrier).
import { jourSemaine, JOURS_SEMAINE, type JourSemaine } from './departs.ts';

/** Réglages de fréquence d'un système d'arrosage (`frequence.systemes` de solem.yaml). */
export type FrequenceSysteme = {
  /** Écart max entre deux arrosages (jours). */
  ecart_max_jours: number;
  /** En dessous, un arrosage est trop petit : moins de jours. */
  dose_min_mm: number;
  /** Dose max par arrosage réglée à la main (essai des flaques) ; `null` : calculée (`doseMaxSol`). */
  dose_max_mm: number | null;
};
export type ReglagesFrequence = {
  jours_interdits: JourSemaine[];
  /** Vitesse d'infiltration de base du sol (mm/h) : FAO, Training Manual 5, annexe 2, tableau 7. */
  infiltration_mm_h: number;
  /** Eau tolérée en surface avant ruissellement (mm) : hypothèse sans source, à régler par un essai. */
  eau_en_surface_mm: number;
  systemes: Record<string, FrequenceSysteme>;
};

/** Arrondi au-dessus, sans compter un reste de calcul de la machine (3,0000000001 → 3). */
const auDessus = (x: number) => Math.ceil(x - 1e-9);
const auDessous = (x: number) => Math.floor(x + 1e-9);

/**
 * Dose max par arrosage = eau tolérée en surface / (1 − infiltration / intensité) (§ 2.2). Intensité au plus égale à
 * l'infiltration : le sol absorbe tout, pas de limite (`null`).
 */
export function doseMaxSol(intensite_mm_h: number, infiltration_mm_h: number, eau_en_surface_mm: number): number | null {
  if (!(intensite_mm_h > 0)) throw new RangeError("l'intensité doit être positive");
  if (intensite_mm_h <= infiltration_mm_h) return null;
  return eau_en_surface_mm / (1 - infiltration_mm_h / intensite_mm_h);
}

/**
 * Durée max d'un arrosage (min) : la plus petite entre le garde-fou du programme (`minutes_max`) et ce que le sol
 * absorbe. `sol` : vrai si c'est le sol qui limite. Au moins 1 min.
 */
export function plafondStation(intensite_mm_h: number, minutes_max: number, f: ReglagesFrequence, systeme: FrequenceSysteme): { minutes: number; sol: boolean } {
  const dose = systeme.dose_max_mm ?? doseMaxSol(intensite_mm_h, f.infiltration_mm_h, f.eau_en_surface_mm);
  if (dose === null) return { minutes: minutes_max, sol: false };
  const duSol = Math.max(1, auDessous((dose / intensite_mm_h) * 60));
  return duSol < minutes_max ? { minutes: duSol, sol: true } : { minutes: minutes_max, sol: false };
}

export type RegleJours = 'dose' | 'sol' | 'ecart' | 'dose_min';
export type JoursStation = {
  /** Jours demandés par chaque règle ; `sol` : `null` sans bilan du sol. */
  dose: number;
  sol: number | null;
  ecart: number;
  /** Nombre de jours retenu pour la station, et la règle qui l'a fixé. */
  retenu: number;
  regle: RegleJours;
};

export type EntreeJours = {
  /** Besoin de la période (mm), plus grand que 0. */
  besoin_mm: number;
  /** Eau apportée par un arrosage à la durée max (mm). */
  dose_max_mm: number;
  /** Consommation (ETM) de toute la période (mm). */
  etm_mm: number;
  /** Eau entre la cible et la limite de l'eau facile (RAW − cible, mm) ; `null` sans bilan. */
  marge_sol_mm: number | null;
  /** Longueur de la période (jours). */
  jours: number;
  systeme: FrequenceSysteme;
};

/** § 2.1, points 1 à 4. Peut dépasser le nombre de jours de la période : l'appelant coupe (et le dit : besoin non couvert). */
export function joursStation(e: EntreeJours): JoursStation {
  if (!(e.besoin_mm > 0) || !(e.dose_max_mm > 0) || !(e.jours >= 1)) throw new RangeError('besoin, dose max et période doivent être positifs');
  const dose = Math.max(1, auDessus(e.besoin_mm / e.dose_max_mm));
  // Marge nulle ou négative (cible au-delà de la RAW) : tous les jours.
  const sol = e.marge_sol_mm === null ? null : e.marge_sol_mm > 0 ? Math.max(1, auDessus(e.etm_mm / e.marge_sol_mm)) : e.jours;
  const ecart = Math.max(1, auDessus(e.jours / e.systeme.ecart_max_jours));
  let retenu = Math.max(dose, sol ?? 0, ecart);
  let regle: RegleJours = retenu === dose ? 'dose' : retenu === sol ? 'sol' : 'ecart';
  if (e.besoin_mm / retenu < e.systeme.dose_min_mm - 1e-9) {
    const moins = Math.max(dose, 1, auDessous(e.besoin_mm / e.systeme.dose_min_mm));
    if (moins < retenu) {
      retenu = moins;
      regle = moins === dose ? 'dose' : 'dose_min';
    }
  }
  return { dose, sol, ecart, retenu, regle };
}

/** Ordre d'ajout des jours (§ 2.4) : chaque nombre de jours contient le précédent (1 : lundi ; 2 : + jeudi ; 3 : + samedi…). */
export const ORDRE_JOURS: readonly JourSemaine[] = ['lundi', 'jeudi', 'samedi', 'mardi', 'vendredi', 'mercredi', 'dimanche'];

const rang = (j: JourSemaine) => (JOURS_SEMAINE.indexOf(j) + 6) % 7;
/** Du lundi au dimanche. */
export const trierJours = (jours: Iterable<JourSemaine>): JourSemaine[] => [...new Set(jours)].sort((a, b) => rang(a) - rang(b));

/** Le plus grand nombre de jours entre deux arrosages, d'une semaine à la suivante (lun, jeu → 4). */
export function plusLongEcart(jours: JourSemaine[]): number {
  const r = trierJours(jours).map(rang);
  return Math.max(...r.map((x, i) => (i + 1 < r.length ? r[i + 1]! : r[0]! + 7) - x));
}

/** Les jours de la période où l'on peut arroser, dans l'ordre d'ajout. */
export function joursPermis(dates: string[], interdits: JourSemaine[]): JourSemaine[] {
  const presents = new Set(dates.map(jourSemaine));
  return ORDRE_JOURS.filter((j) => presents.has(j) && !interdits.includes(j));
}

const CODES: Record<JourSemaine, string> = { lundi: 'mon', mardi: 'tue', mercredi: 'wed', jeudi: 'thu', vendredi: 'fri', samedi: 'sat', dimanche: 'sun' };
/** Forme attendue par `set_program_schedule` (`weekdays`). */
export const codesJours = (jours: JourSemaine[]) => trierJours(jours).map((j) => CODES[j]);
/** « lun, jeu, sam » ; « tous les jours ». */
export const joursLisibles = (jours: JourSemaine[]) => (new Set(jours).size === 7 ? 'tous les jours' : trierJours(jours).map((j) => j.slice(0, 3)).join(', '));
