// Journal du bilan du sol : un fichier par jour relu, dans donnees/bilan/<sources>/jours/ (lot 23 ; PROPOSITION-6 § 2.5).
// HA ne garde l'historique que 10 jours : le pont garde chaque jour relu (ET0, pluie, Kc, arrosages, sources) et
// recalcule le bilan depuis ce journal, du début du suivi à la veille. Un jour absent du journal est INCONNU.
// Un dossier par jeu de sources (OTF, météo, historique) : des données inventées ne se mêlent jamais aux vraies.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { ArrosagesJour } from './arrosages.ts';
import type { StatutHistorique } from './historique-ha.ts';

export type VanneJournal = {
  type: 'serre' | 'plein_champ' | 'verger';
  kc: number | null;
  k_abri: number;
  aucune_culture: boolean;
  systeme: string | null;
  intensite_mm_h: number | null;
  arrosages: ArrosagesJour;
};

export type JourJournal = {
  date: string;
  /** Dernière relecture (ISO). */
  lu_le: string;
  meteo: { et0_mm: number | null; pluie_mm: number | null; source: string | null };
  historique: { source: string; statut: StatutHistorique };
  vannes: Record<string, VanneJournal>;
};

export type Sources = { otf: string; meteo: string; historique: string };

export const dossierBilan = (racine: string, s: Sources) => path.join(racine, 'donnees', 'bilan', `otf-${s.otf}_meteo-${s.meteo}_ha-${s.historique}`);
export const fichierJour = (racine: string, s: Sources, date: string) => path.join(dossierBilan(racine, s), 'jours', `${date}.json`);
export const fichierDebutSuivi = (racine: string, s: Sources) => path.join(dossierBilan(racine, s), 'debut-suivi.json');

function ecrireJson(fichier: string, contenu: unknown): boolean {
  try {
    mkdirSync(path.dirname(fichier), { recursive: true });
    writeFileSync(`${fichier}.tmp`, `${JSON.stringify(contenu, null, 1)}\n`, 'utf8');
    renameSync(`${fichier}.tmp`, fichier);
    return true;
  } catch {
    return false;
  }
}

export function lireJour(racine: string, s: Sources, date: string): JourJournal | null {
  try {
    const j = JSON.parse(readFileSync(fichierJour(racine, s, date), 'utf8')) as JourJournal;
    return j && j.date === date && typeof j.vannes === 'object' && j.vannes !== null ? j : null;
  } catch {
    return null; // absent ou abîmé : jour inconnu
  }
}

/** Les jours du journal (dates), triés. */
export function joursDuJournal(racine: string, s: Sources): string[] {
  const dossier = path.join(dossierBilan(racine, s), 'jours');
  if (!existsSync(dossier)) return [];
  return readdirSync(dossier).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).map((f) => f.slice(0, 10)).sort();
}

const connu = <T>(nouveau: T | null, ancien: T | null | undefined): T | null => (nouveau !== null ? nouveau : (ancien ?? null));

/**
 * Une relecture d'un jour déjà dans le journal : la nouvelle valeur l'emporte quand elle est connue ; une valeur
 * connue n'est jamais remplacée par une inconnue (jeton refusé cette fois, Open-Meteo en panne, Kc devenu inconnu).
 */
export function fusionner(ancien: JourJournal | null, nouveau: JourJournal): JourJournal {
  if (!ancien) return nouveau;
  const vannes: Record<string, VanneJournal> = { ...ancien.vannes };
  for (const [e, v] of Object.entries(nouveau.vannes)) {
    const a = ancien.vannes[e];
    if (!a) {
      vannes[e] = v;
      continue;
    }
    const kcConnu = v.kc !== null || v.aucune_culture;
    vannes[e] = {
      ...v,
      ...(kcConnu ? {} : { kc: a.kc, aucune_culture: a.aucune_culture, k_abri: a.k_abri }),
      intensite_mm_h: connu(v.intensite_mm_h, a.intensite_mm_h),
      arrosages: v.arrosages.connus || !a.arrosages.connus ? v.arrosages : a.arrosages,
    };
  }
  return {
    date: nouveau.date,
    lu_le: nouveau.lu_le,
    meteo: {
      et0_mm: connu(nouveau.meteo.et0_mm, ancien.meteo.et0_mm),
      pluie_mm: connu(nouveau.meteo.pluie_mm, ancien.meteo.pluie_mm),
      source: nouveau.meteo.et0_mm !== null || nouveau.meteo.pluie_mm !== null ? nouveau.meteo.source : ancien.meteo.source,
    },
    historique: nouveau.historique.statut === 'lu' || ancien.historique.statut !== 'lu' ? nouveau.historique : ancien.historique,
    vannes,
  };
}

/** Ajoute (ou fusionne) des jours relus au journal. Rend les jours tels qu'écrits ; `ecrits` faux si donnees/ refuse. */
export function ajouterAuJournal(racine: string, s: Sources, jours: JourJournal[]): { jours: JourJournal[]; ecrits: boolean } {
  let ecrits = true;
  const sortie = jours.map((j) => {
    const fusion = fusionner(lireJour(racine, s, j.date), j);
    if (!ecrireJson(fichierJour(racine, s, j.date), fusion)) ecrits = false;
    return fusion;
  });
  return { jours: sortie, ecrits };
}

/** Le début du suivi retenu au premier calcul (config/sol.yaml sans `debut_suivi`). */
export function lireDebutSuivi(racine: string, s: Sources): string | null {
  try {
    const j = JSON.parse(readFileSync(fichierDebutSuivi(racine, s), 'utf8')) as { debut_suivi?: unknown };
    return typeof j.debut_suivi === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(j.debut_suivi) ? j.debut_suivi : null;
  } catch {
    return null;
  }
}

export function retenirDebutSuivi(racine: string, s: Sources, date: string): boolean {
  return ecrireJson(fichierDebutSuivi(racine, s), { debut_suivi: date, note: 'Date du premier calcul du bilan : sol supposé plein ce jour-là.' });
}
