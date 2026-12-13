// Ce qui protège le quota d'OTF quand le pont redémarre (lot 14, AD) : le plan lu récemment est réutilisé
// au démarrage, et les appels faits sont comptés dans donnees/ (un plantage en boucle ne vide pas le quota).
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { lireCache, type PlanOtf } from './lecture.ts';

/** Au démarrage, un plan plus jeune que cela n'est pas relu dans OTF. */
export const AGE_CACHE_MAX_MS = 20 * 3600_000;
/** Appels à OTF permis sur 23 h par la boucle : sous le quota du jour le plus bas connu (100). */
export const PLAFOND_APPELS = 100;
export const FENETRE_APPELS_MS = 23 * 3600_000;
/** Ce qu'une lecture complète est supposée coûter avant d'être faite (environ 20). */
export const APPELS_PREVUS = 25;

export function cacheRecent(fichier: string, saison: number, maintenant: Date): PlanOtf | null {
  const plan = lireCache(fichier);
  if (!plan || plan.saison !== saison) return null;
  const age = maintenant.getTime() - Date.parse(plan.lueLe);
  // Une date illisible (NaN) ou dans le futur ne prouve rien : on relit.
  return age >= 0 && age < AGE_CACHE_MAX_MS ? plan : null;
}

type Lecture = { quand: string; appels: number };

function lireCompteur(fichier: string, maintenant: Date): Lecture[] {
  try {
    const brut = JSON.parse(readFileSync(fichier, 'utf8')) as unknown;
    if (!Array.isArray(brut)) return [];
    return (brut as Lecture[]).filter((l) => {
      const age = maintenant.getTime() - Date.parse(l?.quand);
      // Une note un peu dans le futur (horloge qui recule) compte aussi : on ne sous-estime jamais.
      return Number.isFinite(l?.appels) && Math.abs(age) < FENETRE_APPELS_MS;
    });
  } catch {
    return [];
  }
}

function ecrire(fichier: string, lectures: Lecture[]): void {
  mkdirSync(path.dirname(fichier), { recursive: true });
  writeFileSync(`${fichier}.tmp`, JSON.stringify(lectures), 'utf8');
  renameSync(`${fichier}.tmp`, fichier);
}

/** Appels notés par la boucle sur les dernières 23 h ; `null` si le compteur manque ou est illisible. */
export function appelsRecents(fichier: string, maintenant: Date): number | null {
  try {
    if (!Array.isArray(JSON.parse(readFileSync(fichier, 'utf8')))) return null;
  } catch {
    return null;
  }
  return lireCompteur(fichier, maintenant).reduce((n, l) => n + l.appels, 0);
}

export type Reservation = { terminer(appelsFaits: number): void };

/**
 * Note la lecture **avant** de la faire : si le pont s'arrête au milieu, elle reste comptée. `null` : plafond
 * atteint. Si la note ne peut pas être écrite, l'erreur remonte : on ne lit pas sans pouvoir compter.
 */
export function reserverLecture(fichier: string, maintenant: Date): Reservation | null {
  const lectures = lireCompteur(fichier, maintenant);
  const deja = lectures.reduce((n, l) => n + l.appels, 0);
  if (deja + APPELS_PREVUS > PLAFOND_APPELS) return null;
  const note = { quand: maintenant.toISOString(), appels: APPELS_PREVUS };
  ecrire(fichier, [...lectures, note]);
  return {
    terminer(appelsFaits) {
      ecrire(fichier, [...lectures, { ...note, appels: appelsFaits }]);
    },
  };
}
