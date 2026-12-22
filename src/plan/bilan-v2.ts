// Besoin de la semaine, version 2 (avec le bilan du sol) : docs/PROPOSITION-6.md § 3.2 et § 5 (session 7, lot 24).
// besoin = max(0 ; Dr_départ + Σ ETM − Σ pluie utile prévue − cible_manque), puis vérification : la semaine est
// rejouée avec `suivre()` (moteur commun) et les arrosages proposés (`nature: 'proposed'`).
// Fonctions pures : rien n'est lu, envoyé ni commandé ici. Une valeur inconnue reste `null`, jamais 0.
import { suivre, type ArrosageDuJour, type JeuDeReglages, type JourDonnees, type JourSortie } from '../repris/moteur/moteur-hydrique.mjs';
import { instantParis } from '../sol/arrosages.ts';
import type { BilanVanne } from '../sol/calcul.ts';
import { arroseLe, heuresRestantes, type Departs, type Depuis } from './departs.ts';

/** Un jour projeté (à venir, ou le reste du jour du calcul) : ETM et pluie prévue brute (`null` : inconnue). */
export type JourProjete = { date: string; etm_mm: number | null; pluie_mm: number | null; abri: boolean };

/** Le sol suivi d'une vanne, tiré de son bilan (RU fixe, `zr_m` 1 : RU = θu, comme le bilan, PROPOSITION-6 § 2.6). */
export type SolSuivi = { ru_mm: number; raw_mm: number; cible_mm: number };

export function solDuBilan(b: BilanVanne): SolSuivi | null {
  if (b.ru_mm === null || b.raw_mm === null || b.cible_mm === null || !(b.ru_mm > 0)) return null;
  return { ru_mm: b.ru_mm, raw_mm: b.raw_mm, cible_mm: b.cible_mm };
}

function donnees(sol: SolSuivi, j: JourProjete): JourDonnees {
  const s = { theta_u_mm_m: sol.ru_mm, zr_m: 1, p_tableau: sol.raw_mm / sol.ru_mm, plancher_mm: sol.ru_mm };
  return {
    date: j.date, etc_mm: j.etm_mm, etc_raison: j.etm_mm === null ? 'ETM prévue inconnue' : null, sol: s, abri: j.abri,
    pluie: j.abri || j.pluie_mm === null ? null : { type: 'prevue', mm: j.pluie_mm, source: 'prévision' },
  };
}

/**
 * Projette le manque depuis `dr0` (au matin du premier jour) avec le moteur commun : tous les jours sont « prévu »
 * (pluie comptée avec la part prévue du jeu). Aucun jour : rien. Entrée refusée par le moteur : l'exception remonte.
 */
export function projeter(dr0: number, sol: SolSuivi, jours: JourProjete[], arrosages: ArrosageDuJour[], jeu: JeuDeReglages): JourSortie[] {
  if (!jours.length) return [];
  return suivre({ aujourdhui: jours[0]!.date, jours: jours.map((j) => donnees(sol, j)), arrosages, etat_initial: { dr_mm: dr0, dmax_mm: sol.ru_mm } }, jeu);
}

export type Depart = { dr_mm: number | null; remplissage_pct: number | null; raison: string | null };

/**
 * Manque de départ (Dr au soir de la veille du premier jour visé) : le manque du bilan, projeté sur les jours qui
 * séparent le bilan du plan (le dimanche du calcul de 18 h), avec les arrosages déjà coulés ce jour-là (lot 27c-bis ; pas
 * lus : aucun, petite surestimation, côté prudent, § 3.2). Manque du bilan inconnu ou jour de l'écart inconnu : `null` et la raison.
 */
export function manqueDeDepart(drBilan: number | null, sol: SolSuivi | null, ecart: JourProjete[], jeu: JeuDeReglages, arrosages: ArrosageDuJour[] = []): Depart {
  if (drBilan === null || sol === null) return { dr_mm: null, remplissage_pct: null, raison: 'manque du sol inconnu (bilan)' };
  if (!ecart.length) return { dr_mm: drBilan, remplissage_pct: 100 * (1 - drBilan / sol.ru_mm), raison: null };
  const s = projeter(drBilan, sol, ecart, arrosages, jeu).at(-1)!;
  if (!s.connu || s.dr_mm === null) return { dr_mm: null, remplissage_pct: null, raison: `manque inconnu le ${s.date} (${s.raison_inconnu?.detail ?? s.raison_inconnu?.code ?? 'jour inconnu'})` };
  return { dr_mm: s.dr_mm, remplissage_pct: s.pct_plein, raison: null };
}

/** Besoin version 2 : max(0 ; Dr_départ + Σ ETM − Σ pluie utile prévue − cible). Un jour inconnu : `null`. */
export function besoinBilan(drDepart: number, cible_mm: number, jours: Array<{ etm_mm: number | null; pluie_utile_mm: number | null }>): number | null {
  let etm = 0;
  let pluie = 0;
  for (const j of jours) {
    if (j.etm_mm === null || j.pluie_utile_mm === null) return null;
    etm += j.etm_mm;
    pluie += j.pluie_utile_mm;
  }
  return Math.max(0, drDepart + etm - pluie - cible_mm);
}

/** Les arrosages proposés d'une station : à chaque départ déclaré des jours visés, `minutes` à `intensite` (mm/h). */
export function arrosagesProposes(departs: Departs, jours: string[], minutes: number, intensite_mm_h: number, depuis?: Depuis | null): ArrosageDuJour[] {
  if (!(minutes > 0)) return [];
  const sortie: ArrosageDuJour[] = [];
  for (const d of jours) {
    if (arroseLe(departs.jours, d) !== true) continue;
    for (const h of heuresRestantes(departs, d, depuis)) {
      const debut = instantParis(d, h);
      sortie.push({ debut: new Date(debut).toISOString(), fin: new Date(debut + minutes * 60_000).toISOString(), mm: (minutes * intensite_mm_h) / 60, nature: 'proposed' });
    }
  }
  return sortie;
}

export type Verification = {
  /** Manque prévu au soir de chaque jour visé (mm) ; `null` : inconnu. */
  manque_prevu_mm: Array<number | null>;
  /** Le manque le plus haut prévu sur les jours visés ; `null` si un jour est inconnu. */
  manque_max_prevu_mm: number | null;
  /** Jours où le manque prévu dépasse la RAW ; `null` si un jour est inconnu. */
  jours_au_dela_raw: string[] | null;
  /** Drainage prévu (mm) sur les jours visés ; `null` si un jour est inconnu. */
  drainage_prevu_mm: number | null;
};

/**
 * Rejoue l'écart puis les jours visés avec les arrosages donnés (proposés, et déjà coulés le jour du calcul), depuis le
 * manque du bilan.
 * Le plan ne change pas tout seul : la vérification dit seulement si le manque dépasserait la RAW (« plan juste »).
 */
export function verifier(drBilan: number, sol: SolSuivi, ecart: JourProjete[], semaine: JourProjete[], arrosages: ArrosageDuJour[], jeu: JeuDeReglages): Verification {
  const sorties = projeter(drBilan, sol, [...ecart, ...semaine], arrosages, jeu).slice(ecart.length);
  const manques = sorties.map((s) => (s.connu ? s.dr_mm : null));
  const tousConnus = sorties.length > 0 && manques.every((m) => m !== null);
  return {
    manque_prevu_mm: manques,
    manque_max_prevu_mm: tousConnus ? Math.max(...(manques as number[])) : null,
    jours_au_dela_raw: tousConnus ? sorties.filter((s) => s.raw_mm !== null && (s.dr_mm as number) > s.raw_mm + 1e-9).map((s) => s.date) : null,
    drainage_prevu_mm: tousConnus && sorties.every((s) => s.drainage_mm !== null) ? sorties.reduce((t, s) => t + (s.drainage_mm as number), 0) : null,
  };
}
