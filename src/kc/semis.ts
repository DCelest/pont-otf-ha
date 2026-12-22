// Lot 28 : micro-aspersion pendant la levée des semis directs (réponse F5 du maraîcher, 22/12/2026 : le type d'arrosage
// dépend de la culture en place, pas du jardin). Fonction pure, en lecture seule sur ce que le pont a déjà lu d'OTF.
//
// Une vanne n'a qu'une durée : une planche en levée, et la station suit la fréquence de ce système. L'intensité, elle, tient
// compte des planches hors levée (melange.ts). Réglage à la main : toute la station est dans ce système.
// Ordre : 1. réglage manuel de la vanne (oui, non, ou des dates) ; 2. semis direct lu dans OTF depuis moins de « jours »
// jours (lundi de la semaine de semis = jour 0), pour les types de vannes choisis. Ne comptent pas : les engrais verts,
// une planche dont la série a un système noté dans OTF (« Irrigation » : il prime), une série sans tâche de semis.
import { addDaysToDateKey } from '../repris/dates.ts';
import type { PlancheJour, VanneZones } from './calcul.ts';

/** Durée de la levée si « jours » n'est pas écrit : réponse du maraîcher, 22/12/2026 (avant : 21, une hypothèse). */
export const JOURS_LEVEE_DEFAUT = 14;
/** Bloc `semis_direct` de zones.yaml ; absent : rien n'est déduit. `jours` : réglable aussi depuis Home Assistant. */
export type ReglagesSemis = { systeme: string; jours?: number; types: Array<'serre' | 'plein_champ'>;
  /** Suite du lot 29, station en partie en levée : excès permis sur la planche la plus arrosée (%) ; absent : 20. */
  exces_max_pct?: number;
};
/** `semis_direct` d'une vanne : le secours à la main. Hors des dates, ou absent : automatique. */
export type SemisManuel = 'auto' | 'oui' | 'non' | { du: string; au: string };
/** Pourquoi la vanne est comptée dans le système des semis ; `jusqu_au` : dernier jour compris, `null` sans fin. */
export type SemisVanne = { origine: 'otf' | 'manuel'; planches: string[]; jusqu_au: string | null };

/** Dernier jour de levée de cette planche ; `null` : pas en levée ce jour. */
export function finDeLevee(p: PlancheJour, reglages: ReglagesSemis, date: string): string | null {
  if (p.origineSysteme === 'serie' || p.origineSysteme === 'reprise') return null;
  const fins = p.cultures.flatMap((c) => (c.semisLe && c.reference !== 'engrais_vert' ? [addDaysToDateKey(c.semisLe, (reglages.jours ?? JOURS_LEVEE_DEFAUT) - 1)] : [])).filter((f) => date <= f);
  return fins.sort().at(-1) ?? null;
}

export function semisDeLaVanne(v: VanneZones, planches: PlancheJour[], reglages: ReglagesSemis | null | undefined, date: string): SemisVanne | null {
  if (!reglages) return null;
  const main = v.semis_direct ?? 'auto';
  if (main === 'non') return null;
  if (main === 'oui') return { origine: 'manuel', planches: [], jusqu_au: null };
  if (main !== 'auto' && main.du <= date && date <= main.au) return { origine: 'manuel', planches: [], jusqu_au: main.au };
  if (v.type === 'verger' || !reglages.types.includes(v.type)) return null;
  const noms: string[] = [];
  let fin: string | null = null;
  for (const p of planches) {
    const f = finDeLevee(p, reglages, date);
    if (f === null) continue;
    noms.push(p.planche === null ? `${p.jardin} (jardin entier)` : `${p.jardin} planche ${p.planche}`);
    if (fin === null || f > fin) fin = f;
  }
  return noms.length ? { origine: 'otf', planches: noms, jusqu_au: fin } : null;
}

/** « semis direct dans OTF : Sureau 1 planche 1 et 5 autres, jusqu'au 2027-05-09 ». */
export function semisLisible(s: SemisVanne): string {
  const fin = s.jusqu_au === null ? 'sans date de fin' : `jusqu'au ${s.jusqu_au}`;
  if (s.origine === 'manuel') return `réglé à la main dans zones.yaml, ${fin}`;
  return `semis direct dans OTF : ${s.planches[0]}${s.planches.length > 1 ? ` et ${s.planches.length - 1} autre(s)` : ''}, ${fin}`;
}
