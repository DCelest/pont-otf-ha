// Session 9h : quand le pont calcule, quand Home Assistant propose. Les heures se tiennent, elles sont donc réglées ensemble dans
// solem.yaml (« reglages: heures_plan »). Le pont les publie dans son capteur « Réglages » ; le package les suit.
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { cheminConfig } from '../kc/commande.ts';
import { lireSource } from '../otf/source.ts';
import { estObjet } from '../zones/commun.ts';

export type HeuresPlan = {
  /** Dimanche : le pont calcule la semaine suivante. */
  calcul_dimanche: string;
  /** Dimanche : Home Assistant propose ce plan. */
  proposition_dimanche: string;
  /** Mercredi : une seule heure, Home Assistant attend le calcul du pont (2 h 05 au plus). */
  mercredi: string;
};
export const HEURES_PLAN: Readonly<HeuresPlan> = { calcul_dimanche: '18:00', proposition_dimanche: '20:00', mercredi: '07:00' };

const HEURE = /^([01]\d|2[0-3]):[0-5]\d$/;
export const enMinutes = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3));
/**
 * Bornes. Dimanche : même jour pour les deux, 1 h d'écart au moins (nouvelles tentatives si la météo est en panne), 5 h au plus
 * (Home Assistant refuse un plan de 6 h). Mercredi : loin du passage de 02 h 30, et réponse possible jusqu'à 20 h.
 */
export const BORNES_HEURES: Record<keyof HeuresPlan, [string, string]> = { calcul_dimanche: ['14:00', '21:00'], proposition_dimanche: ['15:00', '22:00'], mercredi: ['05:00', '11:00'] };
export const ECART_DIMANCHE_MIN = { min: 60, max: 300 };

/** Pourquoi cette heure est refusée ; `null` : bonne. */
export function refusHeure(cle: keyof HeuresPlan, v: unknown): string | null {
  if (typeof v !== 'string' || !HEURE.test(v)) return 'une heure est attendue, comme 18:00';
  const [de, a] = BORNES_HEURES[cle];
  return enMinutes(v) < enMinutes(de) || enMinutes(v) > enMinutes(a) ? `de ${de} à ${a} seulement` : null;
}
export function refusEcart(h: Pick<HeuresPlan, 'calcul_dimanche' | 'proposition_dimanche'>): string | null {
  const ecart = enMinutes(h.proposition_dimanche) - enMinutes(h.calcul_dimanche);
  return ecart < ECART_DIMANCHE_MIN.min || ecart > ECART_DIMANCHE_MIN.max ? 'la proposition vient au moins 1 h après le calcul, et au plus 5 h après' : null;
}

/** Le bloc de solem.yaml. Absent : les heures d'origine. Mal écrit : elles aussi, toutes ensemble, et `raison` le dit. */
export function lireHeuresPlan(solem: unknown): { heures: HeuresPlan; raison: string | null } {
  const r = estObjet(solem) && estObjet(solem.reglages) ? solem.reglages.heures_plan : undefined;
  if (r === undefined || r === null) return { heures: { ...HEURES_PLAN }, raison: null };
  const defaut = (raison: string) => ({ heures: { ...HEURES_PLAN }, raison });
  if (!estObjet(r)) return defaut('forme inconnue');
  const inconnue = Object.keys(r).find((k) => !Object.hasOwn(HEURES_PLAN, k));
  if (inconnue) return defaut(`réglage inconnu « ${inconnue} »`);
  const heures = { ...HEURES_PLAN, ...r } as HeuresPlan;
  for (const k of Object.keys(HEURES_PLAN) as Array<keyof HeuresPlan>) {
    const refus = refusHeure(k, heures[k]);
    if (refus) return defaut(`« ${k} » : ${refus}`);
  }
  const ecart = refusEcart(heures);
  return ecart ? defaut(ecart) : { heures, raison: null };
}

/**
 * Les heures en service. Réglages illisibles : celles d'origine, pour que l'erreur du plan soit quand même dite à temps.
 * Relu chaque minute par la boucle : le YAML n'est analysé que si le texte a changé.
 */
let vu: { texte: string; heures: HeuresPlan } | null = null;
export function heuresEnService(racine: string, env: Record<string, string | undefined>): HeuresPlan {
  try {
    const texte = readFileSync(cheminConfig(racine, undefined, 'solem', lireSource(env.SOURCE_OTF)), 'utf8');
    if (vu?.texte !== texte) vu = { texte, heures: lireHeuresPlan(parse(texte)).heures };
    return { ...vu.heures };
  } catch {
    return { ...HEURES_PLAN };
  }
}

/** Dernière nouvelle tentative du dimanche, en minutes après le calcul : un quart d'heure avant la proposition (105 avec les heures d'origine). */
export const limiteDimancheMin = (h: HeuresPlan) => enMinutes(h.proposition_dimanche) - enMinutes(h.calcul_dimanche) - 15;

/** Le téléphone que Home Assistant prévient : seule l'application mobile donne les boutons « Valider » et « Refuser ». */
export const estTelephone = (v: unknown): v is string => typeof v === 'string' && /^notify\.mobile_app_[a-z0-9_]+$/.test(v);
