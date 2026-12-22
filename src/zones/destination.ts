// Où va l'eau (session 9d, docs/PROPOSITION-9.md § 3) : quelle station de quel programmateur arrose quels jardins. Fonctions pures.
// Le « repère » en est l'empreinte : dès qu'une vanne, une station ou un jardin change de place, il change. Le plan et le capteur
// « Réglages » le portent tous les deux : Home Assistant refuse un plan d'avant, et revient au mode à blanc.
import { createHash } from 'node:crypto';
import type { Zones } from '../kc/calcul.ts';
import { nomLisible } from '../plan/calcul.ts';
import type { Solem } from '../plan/solem.ts';

export type Destination = { vanne: string; jardins: string[]; station: { interrupteur: string; programme: string; station: number } | null };

export function destinations(solem: Pick<Solem, 'programmes'>, zones: Pick<Zones, 'vannes'>): Destination[] {
  return zones.vannes.map((v) => {
    const p = solem.programmes.find((x) => x.stations.some((s) => s.vanne === v.entite));
    return { vanne: v.entite, jardins: v.jardins_otf, station: p ? { interrupteur: p.interrupteur, programme: p.programme, station: p.stations.find((s) => s.vanne === v.entite)!.station } : null };
  });
}

export type RoleProgramme = 'jour' | 'nuit' | 'exclu' | 'observation' | 'libre';
type AvecRoles = Pick<Solem, 'programmes'> & Partial<Pick<Solem, 'enchainement' | 'choix_jours'>>;
/** Session 9e : la place d'un programme : enchaîné le jour ou la nuit, jamais touché, en observation, ou à ses propres heures (`libre`). */
export function roleProgramme(solem: AvecRoles, p: { interrupteur: string; programme: string; observation_seulement?: boolean }): RoleProgramme {
  const dans = (l: Array<{ interrupteur: string; programme: string }> | undefined) => (l ?? []).some((r) => r.interrupteur === p.interrupteur && r.programme === p.programme);
  const e = solem.enchainement;
  if (p.observation_seulement) return 'observation';
  return dans(e?.nuit?.ordre) ? 'nuit' : dans(e?.exclus) ? 'exclu' : dans(e?.ordre) ? 'jour' : 'libre';
}

/**
 * Ni l'ordre des vannes, ni celui des jardins, ni celui des programmes ne compte. La lettre devant : Home Assistant ne doit jamais
 * le lire comme un nombre. Session 9e : la place des programmes compte aussi, mais n'est écrite que si elle sort de l'ordinaire
 * (le pont choisit les jours, jardins le jour, vergers la nuit) : une ferme déjà réglée ainsi garde son repère de la 0.15.0.
 */
export function repereVannes(solem: AvecRoles, zones: Pick<Zones, 'vannes'>): string {
  const l = destinations(solem, zones).map((d) => JSON.stringify([d.vanne, [...d.jardins].sort(), d.station && [d.station.interrupteur, d.station.programme, d.station.station]])).sort();
  const deVerger = (p: Solem['programmes'][number]) => p.stations.length > 0 && p.stations.every((s) => zones.vannes.find((v) => v.entite === s.vanne)?.type === 'verger');
  const places = solem.programmes.flatMap((p) => { const r = roleProgramme(solem, p); return r === (deVerger(p) ? 'nuit' : 'jour') ? [] : [JSON.stringify(['place', p.interrupteur, p.programme, r])]; });
  l.push(...places.sort(), ...(solem.choix_jours === 'pont' ? [] : [JSON.stringify(['jours', 'declare'])]));
  return `v${createHash('sha256').update(l.join('\n')).digest('hex').slice(0, 12)}`;
}

/** Le texte que Home Assistant compare avant tout envoi : les interdictions, puis le repère des vannes. Inconnu : `null`. */
export const texteCompare = (a: { interdictions: string | null; repere: string | null }): string | null => (a.interdictions === null || a.repere === null ? null : `${a.interdictions} ; vannes : repère ${a.repere}`);

const nomVanne = (entite: string) => entite.replace(/^valve\./, '').replaceAll('_', ' ');
/** En toutes lettres, pour la relecture. */
export function phraseDestination(d: Destination): string {
  const quoi = d.jardins.join(', ') || `${nomVanne(d.vanne)} (pas un jardin d'OTF)`;
  return d.station ? `La station ${d.station.station} de ${nomLisible(d.station.interrupteur)}, « ${d.station.programme} », arrose ${quoi}.` : `Dans aucun programme : pas de durée proposée pour ${quoi}.`;
}

/** Ce qui change de place, vanne par vanne ; vide : l'eau va aux mêmes endroits. */
export function deplacements(avant: Destination[], apres: Destination[]): Array<{ nom: string; avant: string; apres: string }> {
  const dire = (l: Destination[], vanne: string) => { const d = l.find((x) => x.vanne === vanne); return d ? phraseDestination({ ...d, jardins: [...d.jardins].sort((a, b) => a.localeCompare(b, 'fr', { numeric: true })) }) : 'Absente des réglages.'; };
  return [...new Set([...avant, ...apres].map((d) => d.vanne))].map((v) => ({ nom: nomVanne(v), avant: dire(avant, v), apres: dire(apres, v) })).filter((x) => x.avant !== x.apres);
}
