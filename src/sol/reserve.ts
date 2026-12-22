// La réserve d'eau du sol (RU, mm) d'une vanne (0.16.0). Trois façons de la donner, dans zones.yaml, bloc « sol » de la vanne :
// 1. la texture et la profondeur des racines : tableau 19 de FAO-56 ; 2. une analyse de sol : formule de Saxton et Rawls (2006) ;
// 3. la réserve elle-même. Sans bloc : le réglage commun de sol.yaml, ou à défaut une valeur prudente. La source est toujours dite.
// Fonctions pures. Rien n'est deviné en silence : un bloc mal rempli est une erreur.
import { estObjet } from '../zones/commun.ts';
import type { ConfigSol } from './config.ts';

/**
 * Eau utile entre la capacité au champ et le point de flétrissement (m³/m³), le plus bas et le plus haut par texture :
 * FAO-56, tableau 19 (https://www.fao.org/4/x0490e/x0490e0c.htm, lu le 2026-12-22). Noms français : les nôtres.
 */
export const TEXTURES = {
  sable: { nom: 'sable', bas: 0.05, haut: 0.11 }, // Sand
  sable_limoneux: { nom: 'sable un peu limoneux', bas: 0.06, haut: 0.12 }, // Loamy sand
  limon_sableux: { nom: 'limon sableux', bas: 0.11, haut: 0.15 }, // Sandy loam
  limon: { nom: 'limon équilibré (terre franche)', bas: 0.13, haut: 0.18 }, // Loam
  limon_fin: { nom: 'limon fin', bas: 0.13, haut: 0.19 }, // Silt loam
  limon_tres_fin: { nom: 'limon très fin', bas: 0.16, haut: 0.2 }, // Silt
  limon_argileux: { nom: 'limon argileux fin', bas: 0.13, haut: 0.18 }, // Silty clay loam
  argile_limoneuse: { nom: 'argile limoneuse', bas: 0.13, haut: 0.19 }, // Silty clay
  argile: { nom: 'argile', bas: 0.12, haut: 0.2 }, // Clay
} as const;
export type Texture = keyof typeof TEXTURES;

export type Analyse = { argile_pct: number; limon_pct: number; sable_pct: number; matiere_organique_pct: number };
/** Une seule des trois façons : `texture`, `analyse` ou `reserve_utile_mm`. `cailloux_pct` : part du VOLUME de terre. */
export type SolVanne = { texture?: Texture; analyse?: Analyse; reserve_utile_mm?: number; profondeur_cm?: number; cailloux_pct?: number };
type TypeVanne = 'serre' | 'plein_champ' | 'verger';
export type VanneSol = { type: TypeVanne; sol?: SolVanne | null };

export const RU_MIN_MM = 5;
export const RU_MAX_MM = 500;
export const BORNES = {
  profondeur_cm: [10, 200], cailloux_pct: [0, 80], argile_pct: [0, 60], limon_pct: [0, 100], sable_pct: [0, 100], matiere_organique_pct: [0, 8],
} as const;
/** Argile, limon et sable font 100 % ; un laboratoire arrondit : de 95 à 105, ramené à 100. */
export const SOMME_MIN_PCT = 95;
export const SOMME_MAX_PCT = 105;

/**
 * Sans rien de réglé : un limon sableux au plus bas du tableau 19 (110 mm d'eau par mètre), sur 40 cm pour un jardin (laitue :
 * 30 à 50 cm, FAO-56, tableau 22) et 80 cm pour un verger (moins que les 1 à 2 m du tableau : choix prudent). Une réserve plus
 * petite que la vraie fait arroser plus souvent, par petites doses : l'erreur coûte des tours d'eau, pas une culture.
 */
export const PRUDENT = { texture: 'limon_sableux', jardin_cm: 40, verger_cm: 80 } as const;
export const reservePrudente = (type: TypeVanne): number => TEXTURES[PRUDENT.texture].bas * 10 * (type === 'verger' ? PRUDENT.verger_cm : PRUDENT.jardin_cm);

/**
 * Eau utile (m³/m³) d'une terre fine, d'après son analyse : Saxton et Rawls 2006, Soil Sci. Soc. Am. J. 70:1569-1578.
 * Coefficients relus dans deux codes indépendants (USDA-ARS, WEPP, saxpar.for ; dssatR, saxton_rawls_06.R), pas dans l'article.
 * Sable et argile en fraction (0 à 1), matière organique en %.
 */
export function eauSaxtonRawls(sable: number, argile: number, mo_pct: number): { fletrissement: number; capacite: number } {
  const [S, C, M] = [sable, argile, mo_pct];
  const t1500 = -0.024 * S + 0.487 * C + 0.006 * M + 0.005 * S * M - 0.013 * C * M + 0.068 * S * C + 0.031;
  const t33 = -0.251 * S + 0.195 * C + 0.011 * M + 0.006 * S * M - 0.027 * C * M + 0.452 * S * C + 0.299;
  return { fletrissement: Math.max(0, t1500 + 0.14 * t1500 - 0.02), capacite: Math.max(0, t33 + 1.283 * t33 ** 2 - 0.374 * t33 - 0.015) };
}

const virgule = (v: number, c = 1) => String(Math.round(v * 10 ** c) / 10 ** c).replace('.', ',');
const dans = (v: unknown, [min, max]: readonly [number, number]): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

/** Les erreurs d'un bloc « sol ». Vide : bon. */
export function erreursDuSol(brut: unknown): string[] {
  if (!estObjet(brut)) return ['« sol » s’écrit { texture: limon, profondeur_cm: 40 }, avec une analyse, ou { reserve_utile_mm: 80 }.'];
  const erreurs: string[] = [];
  const inconnus = (o: Record<string, unknown>, permis: string[]) => { for (const c of Object.keys(o)) if (!permis.includes(c)) erreurs.push(`sol : mot inconnu « ${c} » (faute de frappe ?).`); };
  inconnus(brut, ['texture', 'analyse', 'reserve_utile_mm', 'profondeur_cm', 'cailloux_pct']);
  if (['texture', 'analyse', 'reserve_utile_mm'].filter((c) => brut[c] !== undefined).length !== 1) {
    erreurs.push('sol : donner une seule chose parmi « texture », « analyse » et « reserve_utile_mm ».');
    return erreurs;
  }
  if (brut.reserve_utile_mm !== undefined) {
    if (!dans(brut.reserve_utile_mm, [RU_MIN_MM, RU_MAX_MM])) erreurs.push(`sol : « reserve_utile_mm » doit être un nombre de ${RU_MIN_MM} à ${RU_MAX_MM}.`);
    if (brut.profondeur_cm !== undefined || brut.cailloux_pct !== undefined) erreurs.push('sol : une réserve donnée en mm compte déjà la profondeur et les cailloux ; les enlever.');
    return erreurs;
  }
  const borne = (o: Record<string, unknown>, c: keyof typeof BORNES, quoi: string) => { if (!dans(o[c], BORNES[c])) erreurs.push(`sol : ${quoi} (« ${c} ») doit être un nombre de ${BORNES[c][0]} à ${BORNES[c][1]}.`); };
  borne(brut, 'profondeur_cm', 'la profondeur des racines');
  if (brut.cailloux_pct !== undefined) borne(brut, 'cailloux_pct', 'la part de cailloux');
  if (brut.texture !== undefined) {
    if (typeof brut.texture !== 'string' || !Object.hasOwn(TEXTURES, brut.texture)) erreurs.push(`sol : texture inconnue (permises : ${Object.keys(TEXTURES).join(', ')}).`);
  } else if (!estObjet(brut.analyse)) erreurs.push('sol : « analyse » s’écrit { argile_pct, limon_pct, sable_pct, matiere_organique_pct }.');
  else {
    const a = brut.analyse;
    inconnus(a, ['argile_pct', 'limon_pct', 'sable_pct', 'matiere_organique_pct']);
    const parts = [a.argile_pct, a.limon_pct, a.sable_pct];
    if (parts.some((x) => typeof x === 'number' && x > 100)) erreurs.push('sol : analyse en g/kg ? Diviser chaque nombre par 10 pour avoir des %.');
    else {
      borne(a, 'argile_pct', 'l’argile');
      borne(a, 'limon_pct', 'le limon');
      borne(a, 'sable_pct', 'le sable');
    }
    borne(a, 'matiere_organique_pct', 'la matière organique');
    const somme = parts.reduce<number>((t, x) => t + (typeof x === 'number' ? x : NaN), 0);
    if (!erreurs.length && !dans(somme, [SOMME_MIN_PCT, SOMME_MAX_PCT])) erreurs.push(`sol : argile + limon + sable font ${virgule(somme)} %, il faut environ 100 (relire l’analyse ; additionner limons fins et grossiers, sables fins et grossiers).`);
  }
  if (!erreurs.length) {
    const { ru_mm } = calculer(brut as SolVanne);
    if (!dans(ru_mm, [RU_MIN_MM, RU_MAX_MM])) erreurs.push(`sol : la réserve calculée (${virgule(ru_mm)} mm) sort de ${RU_MIN_MM} à ${RU_MAX_MM} mm : relire la profondeur et les cailloux.`);
  }
  return erreurs;
}

export type Reserve = {
  ru_mm: number;
  /** D'où vient le nombre, en clair : publié et montré partout avec lui. */
  source: string;
  /** Sans bloc « sol » : réglage commun, ou valeur prudente. */
  origine: 'texture' | 'analyse' | 'mm' | 'commun' | 'prudent';
};

/** Un bloc déjà contrôlé. */
function calculer(s: SolVanne): Reserve {
  if (s.reserve_utile_mm !== undefined) return { ru_mm: s.reserve_utile_mm, source: 'réserve donnée en mm', origine: 'mm' };
  const terre = s.profondeur_cm! * 10 * (1 - (s.cailloux_pct ?? 0) / 100);
  const ou = `${virgule(s.profondeur_cm!)} cm de racines${s.cailloux_pct ? `, ${virgule(s.cailloux_pct)} % de cailloux` : ''}`;
  if (s.texture !== undefined) {
    const t = TEXTURES[s.texture];
    return { ru_mm: ((t.bas + t.haut) / 2) * terre, source: `texture : ${t.nom}, ${ou} ; milieu de ${virgule(t.bas * terre, 0)} à ${virgule(t.haut * terre, 0)} mm (FAO-56)`, origine: 'texture' };
  }
  const a = s.analyse!;
  const somme = a.argile_pct + a.limon_pct + a.sable_pct;
  const e = eauSaxtonRawls(a.sable_pct / somme, a.argile_pct / somme, a.matiere_organique_pct);
  return { ru_mm: (e.capacite - e.fletrissement) * terre, source: `analyse de sol : argile ${virgule(a.argile_pct)} %, limon ${virgule(a.limon_pct)} %, sable ${virgule(a.sable_pct)} %, matière organique ${virgule(a.matiere_organique_pct)} %, ${ou} (Saxton et Rawls 2006)`, origine: 'analyse' };
}

/** La réserve commune d'un type de vanne : sol.yaml, sinon la valeur prudente. */
export function reserveCommune(sol: Pick<ConfigSol, 'reserve_utile_mm'>, type: TypeVanne): Reserve {
  const [mm, qui] = type === 'verger' ? [sol.reserve_utile_mm.verger, 'vergers'] : [sol.reserve_utile_mm.jardin, 'jardins'];
  if (mm !== null) return { ru_mm: mm, source: `réglage commun des ${qui}`, origine: 'commun' };
  return { ru_mm: reservePrudente(type), source: `valeur prudente, sol pas encore décrit (${TEXTURES[PRUDENT.texture].nom}, ${type === 'verger' ? PRUDENT.verger_cm : PRUDENT.jardin_cm} cm de racines, bas du tableau FAO-56)`, origine: 'prudent' };
}

/** La réserve d'une vanne et sa source. Bloc « sol » mal rempli : exception, jamais une valeur à la place. */
export function reserveDeVanne(sol: Pick<ConfigSol, 'reserve_utile_mm'>, v: VanneSol): Reserve {
  if (v.sol === undefined || v.sol === null) return reserveCommune(sol, v.type);
  const erreurs = erreursDuSol(v.sol);
  if (erreurs.length) throw new Error(erreurs.join(' '));
  return calculer(v.sol);
}
