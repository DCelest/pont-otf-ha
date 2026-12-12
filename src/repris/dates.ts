// Origine : lechampdelaurore-boop/module-irrigation-otf-public, commit 3982748e3e7e8bf49321109040d91d2cdab23dbb,
// fonctions copiées de lib/domain/water-management.ts (addDaysToDateKey, isValidDateKey),
// lib/domain/crop-water/crop-calendar.ts (CultivationDates, daysFromTo, addMonthsToDateKey)
// et lib/domain/week-keys.ts (semaines ISO).
// Licence : PolyForm Shield 1.0.0 (voir LICENSE et NOTICE).
// Adaptations : réunies dans un seul fichier ; MILLISECONDS_PER_DAY écrit ici ; accès aux tableaux
// adaptés à `noUncheckedIndexedAccess` ; type `ImplantationKind` écrit ici (au lieu de ../domain.ts).

/** Une semaine ISO 8601, `AAAA-Wss` (unité du plan de culture d'Ouvre ta ferme). */
export type WeekKey = string;

/** Le mode d'implantation d'une culture : semis direct ou plantation. */
export type ImplantationKind = 'direct-sowing' | 'planting';

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;
const MONTHS_PER_YEAR = 12;

export function isValidDateKey(value: string): boolean {
  const timestamp = Date.parse(`${value}T12:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(timestamp)
    && new Date(timestamp).toISOString().slice(0, 10) === value;
}

export function addDaysToDateKey(dateKey: string, days: number): string {
  if (!isValidDateKey(dateKey)) throw new Error('Date civile invalide.');
  const date = new Date(`${dateKey}T12:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/**
 * Les dates d'une culture que le calcul du stade lit
 * (docs/crop-water-need-contract.md du module, « Les dates que le logiciel connaît »).
 */
export type CultivationDates = {
  seriesId: string;
  seriesName: string;
  cultivationId: string;
  plantId: string;
  plantName: string;
  implantationKind: ImplantationKind;
  /** Lundi de la semaine d'implantation de la culture. */
  dayZero: string;
  /** Premier jour sur la planche : le jour 0, ou le 1er janvier de la saison pour une pérenne en place avant. */
  presenceStart: string;
  /** Lundi de la première semaine de récolte, réalisée sinon attendue ; `null` : aucune récolte connue. */
  firstHarvest: string | null;
  /** Dimanche de la plus tardive des semaines de récolte, réalisées ou attendues (D-057) ; `null` : inconnue. */
  lastHarvest: string | null;
  /** Le lundi de la première récolte plus la moitié, arrondie au jour inférieur, des jours de récolte. */
  midHarvest: string | null;
};

/** Le nombre de jours de `from` à `to`, deux jours `AAAA-MM-JJ` ; négatif quand `to` précède `from`. */
export function daysFromTo(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T12:00:00.000Z`) - Date.parse(`${from}T12:00:00.000Z`)) / MILLISECONDS_PER_DAY);
}

/** Le même jour, `months` mois plus tard ; ramené au dernier jour d'un mois plus court. */
export function addMonthsToDateKey(dateKey: string, months: number): string {
  const [year = 0, month = 1, day = 1] = dateKey.split('-').map(Number);
  const index = year * MONTHS_PER_YEAR + (month - 1) + months;
  const targetYear = Math.floor(index / MONTHS_PER_YEAR);
  const targetMonth = (index % MONTHS_PER_YEAR) + 1;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  return `${targetYear}-${String(targetMonth).padStart(2, '0')}-${String(Math.min(day, lastDay)).padStart(2, '0')}`;
}

// Semaines ISO : lundi au dimanche ; la semaine 1 contient le 4 janvier ; l'année d'une semaine est celle de son jeudi.
const DAYS_PER_WEEK = 7;
const THURSDAY_OFFSET_FROM_MONDAY = 3;
const WEEK_KEY_PATTERN = /^(\d{4})-W(\d{2})$/;

export function isWeekKey(value: unknown): value is WeekKey {
  return typeof value === 'string' && WEEK_KEY_PATTERN.test(value) && weekStartDateKeyFromWeekKey(value) !== null;
}

/** La semaine ISO d'un jour `AAAA-MM-JJ`. */
export function weekKeyFromDateKey(dateKey: string): WeekKey {
  const date = new Date(`${dateKey}T12:00:00.000Z`);
  if (!Number.isFinite(date.getTime())) throw new Error('Date invalide.');
  const daysSinceMonday = (date.getUTCDay() + DAYS_PER_WEEK - 1) % DAYS_PER_WEEK;
  const thursday = new Date(date);
  thursday.setUTCDate(date.getUTCDate() - daysSinceMonday + THURSDAY_OFFSET_FROM_MONDAY);
  const year = thursday.getUTCFullYear();
  const firstThursday = thursdayOfFirstWeek(year);
  const week = 1 + Math.round((thursday.getTime() - firstThursday.getTime()) / (DAYS_PER_WEEK * MILLISECONDS_PER_DAY));
  return `${year}-W${String(week).padStart(2, '0')}`;
}

/** Le lundi d'une semaine ISO, en `AAAA-MM-JJ` ; `null` si la semaine n'existe pas. */
export function weekStartDateKeyFromWeekKey(weekKey: string): string | null {
  const match = WEEK_KEY_PATTERN.exec(weekKey);
  if (!match) return null;
  const year = Number(match[1]);
  const week = Number(match[2]);
  if (week < 1 || week > weeksInYear(year)) return null;
  const mondayOfFirstWeek = addDaysToDateKey(thursdayOfFirstWeek(year).toISOString().slice(0, 10), -THURSDAY_OFFSET_FROM_MONDAY);
  return addDaysToDateKey(mondayOfFirstWeek, (week - 1) * DAYS_PER_WEEK);
}

/** Le dimanche d'une semaine ISO. */
export function weekEndDateKeyFromWeekKey(weekKey: string): string | null {
  const monday = weekStartDateKeyFromWeekKey(weekKey);
  return monday === null ? null : addDaysToDateKey(monday, DAYS_PER_WEEK - 1);
}

/** Ordre chronologique de deux semaines ISO, négatif quand `a` précède `b`. */
export function compareWeekKeys(a: WeekKey, b: WeekKey): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function thursdayOfFirstWeek(year: number): Date {
  const january4 = new Date(Date.UTC(year, 0, 4, 12));
  const daysSinceMonday = (january4.getUTCDay() + DAYS_PER_WEEK - 1) % DAYS_PER_WEEK;
  january4.setUTCDate(january4.getUTCDate() - daysSinceMonday + THURSDAY_OFFSET_FROM_MONDAY);
  return january4;
}

function weeksInYear(year: number): number {
  return Number(weekKeyFromDateKey(`${year}-12-28`).slice(-2));
}
