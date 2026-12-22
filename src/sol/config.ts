// config/sol.yaml : la réserve du sol suivie par le bilan (lot 23, session 6d ; docs/PROPOSITION-6.md § 2.6, § 2.7).
// Le vrai fichier est privé (non suivi) ; le modèle suivi est config/sol.exemple.yaml (valeurs génériques).
// Une réserve utile (RU) commune par type de vanne ; une vanne peut avoir la sienne (zones.yaml, « sol » : reserve.ts).
import { isValidDateKey } from '../repris/dates.ts';
import { estObjet } from '../zones/commun.ts';

export type ConfigSol = {
  /** RU (mm) : jardin pour les serres et le plein champ, verger pour les vergers (QUESTIONS Q9). `null` (vide) : valeur prudente (reserve.ts). */
  reserve_utile_mm: { jardin: number | null; verger: number | null };
  /** Part facile p (FAO-56) : RAW = p × RU. */
  part_facile: number;
  /** Cible du plan (session 7) : manque visé = cible_part_raw × RAW. */
  cible_part_raw: number;
  /** Ouverture plus longue (min) : état figé probable, eau de l'arrosage inconnue. Pour une vanne absente de solem.yaml. */
  ouverture_max_min: number;
  /**
   * Vanne indisponible (`unavailable`/`unknown`) plus longtemps (min, cumulé sur la journée), même hors départ :
   * le jour est inconnu (un arrosage à la main pendant la coupure ne serait pas compté). Décision du 20/12 (lot 24, MA).
   * Absent du fichier : 120 min (2 h), la valeur décidée.
   */
  indisponible_max_min: number;
  /** Début du suivi, sol plein ce jour-là ; `null` : la date du premier calcul (retenue dans donnees/bilan/). */
  debut_suivi: string | null;
};

/** Seuil d'indisponibilité par défaut (min) : 2 h cumulées dans la journée (décision du 20/12, lot 24, MA). */
export const INDISPONIBLE_MAX_MIN_DEFAUT = 120;

export type ValidationSol = { sol: ConfigSol | null; erreurs: string[] };

const nombre = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

/** Vérifie config/sol.yaml. Aucune valeur par défaut cachée : une valeur absente est une erreur (pas de bilan), sauf une réserve laissée vide : valeur prudente, toujours dite. */
export function validerSol(brut: unknown): ValidationSol {
  const erreurs: string[] = [];
  if (!estObjet(brut)) return { sol: null, erreurs: ['le fichier doit contenir des réglages (clé: valeur).'] };
  const ru = brut.reserve_utile_mm;
  let jardin: number | null = null;
  let verger: number | null = null;
  if (!estObjet(ru)) erreurs.push('« reserve_utile_mm » manque (jardin et verger, en mm).');
  else {
    if (nombre(ru.jardin, 5, 500)) jardin = ru.jardin;
    else if (ru.jardin !== null) erreurs.push('« reserve_utile_mm.jardin » doit être un nombre de mm entre 5 et 500 (ou vide : valeur prudente).');
    if (nombre(ru.verger, 5, 500)) verger = ru.verger;
    else if (ru.verger !== null) erreurs.push('« reserve_utile_mm.verger » doit être un nombre de mm entre 5 et 500 (ou vide : valeur prudente).');
  }
  if (!nombre(brut.part_facile, 0.1, 0.8)) erreurs.push('« part_facile » doit être un nombre entre 0,1 et 0,8 (FAO-56).');
  if (!nombre(brut.cible_part_raw, 0, 1)) erreurs.push('« cible_part_raw » doit être un nombre entre 0 et 1.');
  const ouverture = brut.ouverture_max_min;
  if (!(typeof ouverture === 'number' && Number.isInteger(ouverture) && ouverture >= 1 && ouverture <= 24 * 60)) {
    erreurs.push('« ouverture_max_min » doit être un nombre de minutes entier (1 à 1440).');
  }
  // Optionnel (ajouté au lot 24) : absent, la valeur décidée (2 h), pour ne pas casser un fichier d'avant.
  const indispo = brut.indisponible_max_min ?? INDISPONIBLE_MAX_MIN_DEFAUT;
  if (!(typeof indispo === 'number' && Number.isInteger(indispo) && indispo >= 0 && indispo <= 24 * 60)) {
    erreurs.push('« indisponible_max_min » doit être un nombre de minutes entier (0 à 1440), ou absent (120).');
  }
  let debut: string | null = null;
  const d = brut.debut_suivi;
  // YAML lit 2027-03-01 comme une date : on l'accepte aussi.
  const texte = d instanceof Date ? d.toISOString().slice(0, 10) : d;
  if (texte === null || texte === undefined) debut = null;
  else if (typeof texte === 'string' && isValidDateKey(texte)) debut = texte;
  else erreurs.push('« debut_suivi » doit être une date AAAA-MM-JJ, ou vide (date du premier calcul).');
  if (erreurs.length) return { sol: null, erreurs };
  return {
    sol: {
      reserve_utile_mm: { jardin, verger }, part_facile: brut.part_facile as number, cible_part_raw: brut.cible_part_raw as number,
      ouverture_max_min: ouverture as number, indisponible_max_min: indispo as number, debut_suivi: debut,
    },
    erreurs,
  };
}
