// Formules du plan de la semaine, version 1 sans bilan du sol (docs/PROPOSITION-6.md § 2.3, § 3.2, § 3.3 ; lot 19, GB).
// Fonctions pures. Une valeur inconnue reste `null`, jamais 0. Rien n'est envoyé ni commandé ici.

/** Bornes de l'ET0 du moteur commun (MC-37, vendor/moteur) : 0 à 15 mm/j compris. */
export const ET0_MIN_MM = 0;
export const ET0_MAX_MM = 15;
/** Garde-fou du module OTF : une ETM au-delà de 8 mm/j donne une alerte (pas de blocage). */
export const ETM_ALERTE_MM = 8;

export type RaisonJour = 'kc_inconnu' | 'et0_inconnue' | 'et0_hors_bornes' | 'pluie_inconnue';

export type EntreeEtm = {
  et0_mm: number | null;
  /** K_abri (serre), 1 ailleurs. */
  k_abri: number;
  /** Kc de la vanne ce jour (paillage compris) ; `null` si inconnu ou sans culture. */
  kc: number | null;
  /** Rien à arroser ce jour, et c'est certain (étape 4). */
  aucune_culture: boolean;
};

/**
 * ETM = ET0 × K_abri × Kc (formule du module OTF, sans ombrage ; le paillage est déjà dans le Kc).
 * « Aucune culture » certain : 0. Kc inconnu, ET0 absente ou hors bornes : `null` et la raison.
 */
export function etmDuJour(e: EntreeEtm): { etm_mm: number | null; raison: RaisonJour | null } {
  if (e.et0_mm === null) return { etm_mm: null, raison: 'et0_inconnue' };
  if (e.et0_mm < ET0_MIN_MM || e.et0_mm > ET0_MAX_MM) return { etm_mm: null, raison: 'et0_hors_bornes' };
  if (e.aucune_culture) return { etm_mm: 0, raison: null };
  if (e.kc === null) return { etm_mm: null, raison: 'kc_inconnu' };
  return { etm_mm: e.et0_mm * e.k_abri * e.kc, raison: null };
}

/**
 * Pluie utile prévue = max(0 ; pluie prévue × part prévue − interception), formule du moteur commun
 * (`pluieUtilePrevue`, vendor/moteur/src/pluie.ts § 5.2), avec le jeu OTF : aucune interception. Sous serre : 0
 * (la pluie n'y entre pas). Pluie inconnue hors serre : `null`.
 */
export function pluieUtilePrevue(pluie_mm: number | null, part_prevue: number, sous_abri: boolean): number | null {
  if (sous_abri) return 0;
  if (pluie_mm === null) return null;
  return Math.max(0, pluie_mm * part_prevue);
}

/** Besoin version 1 (sans bilan) : max(0 ; Σ ETM − Σ pluie utile prévue) sur les jours visés. Un jour inconnu : `null`. */
export function besoinBrut(jours: Array<{ etm_mm: number | null; pluie_utile_mm: number | null }>): number | null {
  let etm = 0;
  let pluie = 0;
  for (const j of jours) {
    if (j.etm_mm === null || j.pluie_utile_mm === null) return null;
    etm += j.etm_mm;
    pluie += j.pluie_utile_mm;
  }
  return Math.max(0, etm - pluie);
}

/** En dessous, un besoin est un reste d'arrondi de la machine, pas de l'eau. */
export const BESOIN_NUL_MM = 1e-9;

export type EntreeDuree = {
  besoin_mm: number;
  intensite_mm_h: number;
  /** Départs du programme dans la période visée (au moins 1). */
  departs: number;
  minutes_min: number;
  minutes_max: number;
  /** Vrai seulement si la vanne n'a aucune culture, de façon certaine, tous les jours visés. */
  aucune_culture: boolean;
};

/**
 * Durée par départ = besoin / (intensité × départs) × 60, arrondie à la minute (§ 3.3).
 * 0 si le besoin est nul (pluie prévue suffisante, ETM nulle), même avec des cultures, ou si la vanne n'a aucune
 * culture, de façon certaine (Q-F modifiée, lot 20 HA). Besoin strictement positif : au moins `minutes_min`, au
 * plus `minutes_max`, et alors le besoin non couvert (mm) est donné.
 */
export function dureeParDepart(e: EntreeDuree): { minutes: number; non_couvert_mm: number | null } {
  if (e.aucune_culture) return { minutes: 0, non_couvert_mm: null };
  if (!(e.intensite_mm_h > 0) || !(e.departs >= 1)) throw new RangeError('intensité et nombre de départs doivent être positifs');
  if (!Number.isFinite(e.besoin_mm)) throw new RangeError('besoin inconnu : aucune durée à calculer');
  // Un résidu de calcul (0,1 + 0,2 − 0,3) n'est pas un besoin.
  if (e.besoin_mm <= BESOIN_NUL_MM) return { minutes: 0, non_couvert_mm: null };
  const brut = (e.besoin_mm / (e.intensite_mm_h * e.departs)) * 60;
  if (brut > e.minutes_max) {
    const apporte = (e.minutes_max * e.intensite_mm_h * e.departs) / 60;
    return { minutes: e.minutes_max, non_couvert_mm: e.besoin_mm - apporte };
  }
  return { minutes: Math.max(e.minutes_min, Math.round(brut)), non_couvert_mm: null };
}

/** Écart du mercredi (FB) : |nouveau − ancien| ≥ seuil en mm ET > seuil en % de l'ancien (ancien 0 : le seuil en mm seul). */
export function ecartDepasse(ancien_mm: number, nouveau_mm: number, seuil_pct: number, seuil_mm: number): boolean {
  const ecart = Math.abs(nouveau_mm - ancien_mm);
  if (ecart < seuil_mm) return false;
  if (ancien_mm === 0) return true;
  return (ecart / ancien_mm) * 100 > seuil_pct;
}
