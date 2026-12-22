// Départs d'un programme Solem dans une période (lot 19, GB). Le plan ne lit ni les jours ni les heures
// des programmes : le maraîcher les déclare dans config/solem.yaml (docs/PROPOSITION-6.md § 3.3).
import { daysFromTo } from '../repris/dates.ts';

export const JOURS_SEMAINE = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'] as const;
export type JourSemaine = (typeof JOURS_SEMAINE)[number];

/**
 * `tous` : chaque jour. `{ tous_les: N, depuis }` : périodique, un jour sur N à compter d'un jour d'arrosage connu
 * (`depuis` `null` : on ne sait pas lesquels). Liste : ces jours de la semaine.
 */
export type JoursDepart = 'tous' | { tous_les: number; depuis: string | null } | JourSemaine[];
export type Departs = { heures: string[]; jours: JoursDepart };

/** Le jour de la semaine d'une date `AAAA-MM-JJ`. */
export function jourSemaine(date: string): JourSemaine {
  return JOURS_SEMAINE[new Date(`${date}T12:00:00Z`).getUTCDay()]!;
}

/** Vrai si le programme arrose ce jour-là ; `null` si on ne peut pas le savoir. */
export function arroseLe(jours: JoursDepart, date: string): boolean | null {
  if (jours === 'tous') return true;
  if (Array.isArray(jours)) return jours.includes(jourSemaine(date));
  if (jours.depuis === null) return null;
  const n = daysFromTo(jours.depuis, date);
  return ((n % jours.tous_les) + jours.tous_les) % jours.tous_les === 0;
}

/**
 * Lot 25 : le jour du calcul, seuls les départs après cette heure comptent (`HH:MM`, heure de Paris ; `24:00` : tous
 * passés). Les autres jours, tous.
 */
export type Depuis = { date: string; heure: string };

/** Les heures de départ encore à venir ce jour-là. */
export function heuresRestantes(d: Departs, date: string, depuis?: Depuis | null): string[] {
  return depuis && depuis.date === date ? d.heures.filter((h) => h > depuis.heure) : d.heures;
}

/** Nombre de départs sur ces jours (heures × jours arrosés) ; `null` si les jours d'arrosage sont inconnus. */
export function departsDansLaPeriode(d: Departs, dates: string[], depuis?: Depuis | null): number | null {
  let n = 0;
  for (const date of dates) {
    const oui = arroseLe(d.jours, date);
    if (oui === null) return null;
    if (oui) n += heuresRestantes(d, date, depuis).length;
  }
  return n;
}
