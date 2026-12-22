// Arrosages lus dans l'historique de HA, jour par jour (lot 23 ; docs/PROPOSITION-6.md § 2.5).
// Un intervalle « ouverte » de la vanne → un arrosage { début, fin, mm }, mm = durée (h) × intensité (mm/h) du système
// de la vanne ce jour-là. Fonctions pures. L'eau reste INCONNUE (jamais 0) si :
// - la vanne reste ouverte plus de `ouverture_max_min` (état figé probable : liaison perdue) ;
// - elle devient indisponible (ou inconnue) pendant l'arrosage ;
// - elle est indisponible à l'heure d'un départ (le jour entier est alors inconnu) : l'heure réelle, lue dans les programmes de
//   Solem vus par HA (lot 27c-bis) ; pas lue ce jour-là : l'heure déclarée dans config/solem.yaml ;
// - elle est indisponible plus de `indisponible_max_min` cumulées dans la journée, même hors départ (lot 24, MA :
//   un arrosage à la main pendant la coupure ne serait pas compté ; le jour entier est alors inconnu) ;
// - l'intensité du système est inconnue (`null`) ;
// - l'historique n'a pas été lu (jeton absent ou refusé, HA éteint) ou ne contient pas la vanne.
import { bornesDuJour } from '../repris/moteur/moteur-hydrique.mjs';
import { arroseLe, type Departs } from '../plan/departs.ts';
import type { EtatHa, ProgrammesLus } from './historique-ha.ts';

/** États où l'eau coule (une vanne qui s'ouvre ou se ferme coule encore). */
export const ETATS_OUVERTS = new Set(['open', 'opening', 'closing']);
/** États qui ne disent rien de la vanne. */
export const ETATS_INCONNUS = new Set(['unavailable', 'unknown']);

/** Une part d'arrosage dans un jour (coupée à minuit, heure de Paris). `mm` `null` : eau inconnue, avec la raison. */
export type Ouverture = { debut: string; fin: string; mm: number | null; raison: string | null };
/** Les arrosages d'un jour : `connus` faux si on ne sait pas tout ce qui a coulé ce jour-là. */
export type ArrosagesJour = { connus: boolean; raison: string | null; ouvertures: Ouverture[] };

/** L'instant d'une heure locale de Paris (`HH:MM`) un jour donné ; une heure qui n'existe pas (changement d'heure) : une heure plus tard. */
export function instantParis(date: string, heure: string): number {
  const [h, m] = heure.split(':').map(Number) as [number, number];
  const [a, mo, j] = date.split('-').map(Number) as [number, number, number];
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  for (const decalage of [2, 1]) {
    const t = Date.UTC(a, mo - 1, j, h - decalage, m);
    const p = Object.fromEntries(fmt.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    if (`${p.year}-${p.month}-${p.day}` === date && Number(p.hour) === h && Number(p.minute) === m) return t;
  }
  return Date.UTC(a, mo - 1, j, h - 1, m);
}

const CODES_JOURS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

/**
 * Lot 27c-bis : les heures où un programme de Solem devait partir ce jour-là, d'après ce que HA en montrait à ce moment
 * (un programme changé à midi : ses anciennes heures le matin, les nouvelles l'après-midi). `null` : pas connu ce jour-là.
 * « Tous les N jours » : HA ne dit pas lesquels, chaque jour compte comme un départ possible (côté prudent).
 */
export function departsReels(lus: ProgrammesLus[] | undefined, programme: string, date: string): string[] | null {
  const { debut, fin } = bornesDuJour(date);
  if (!lus?.length || Date.parse(lus[0]!.instant) > debut) return null;
  const jour = new Date(`${date}T12:00:00Z`);
  const quantieme = jour.getUTCDate();
  const heures = new Set<string>();
  for (const [i, l] of lus.entries()) {
    const de = Date.parse(l.instant);
    const a = i + 1 < lus.length ? Date.parse(lus[i + 1]!.instant) : Infinity;
    if (a <= debut || de >= fin) continue;
    const trouves = l.programmes.filter((p) => p.nom === programme);
    if (trouves.length !== 1) return null;
    const p = trouves[0]!;
    const possible: Record<string, boolean> = { weekly: p.jours.includes(CODES_JOURS[jour.getUTCDay()]!), even_days: quantieme % 2 === 0, odd_days: quantieme % 2 === 1, odd_days_not_31: quantieme % 2 === 1 && quantieme !== 31, interval: true };
    if (possible[p.type] === undefined) return null;
    if (!p.actif || !possible[p.type]) continue;
    for (const h of p.heures) {
      const t = instantParis(date, h);
      if (t >= de && t < a) heures.add(h);
    }
  }
  return [...heures].sort();
}

const iso = (t: number) => new Date(t).toISOString();
const minutes = (ms: number) => Math.round(ms / 60_000);

/**
 * Lot 28 : depuis quand la vanne est ouverte à la fin de la lecture (instant ISO) ; `null` : fermée, ou état inconnu.
 * Un état figé (liaison perdue) compte aussi comme ouvert : c'est dit, le maraîcher vérifie.
 */
export function ouverteDepuis(etats: EtatHa[] | undefined, finLecture: number): string | null {
  const lus = (etats ?? []).filter((x) => Date.parse(x.instant) <= finLecture);
  let depuis: string | null = null;
  for (let i = lus.length - 1; i >= 0 && ETATS_OUVERTS.has(lus[i]!.etat); i -= 1) depuis = lus[i]!.instant;
  return depuis;
}

export type EntreeArrosages = {
  /** États de la vanne dans la fenêtre, triés ; `undefined` : la vanne n'est pas dans l'historique lu. */
  etats: EtatHa[] | undefined;
  /** Pourquoi l'historique n'est pas lu (`null` : il est lu). */
  nonLu: string | null;
  /** Jours de la fenêtre, consécutifs (`AAAA-MM-JJ`, heure de Paris). */
  jours: string[];
  ouvertureMaxMin: number;
  /** Indisponibilité cumulée tolérée dans une journée (min) ; au-delà, le jour est inconnu (lot 24, MA). */
  indisponibleMaxMin: number;
  /** Intensité du système de la vanne ce jour-là (mm/h) ; `null` : inconnue. */
  intensite: (date: string) => number | null;
  /** Départs déclarés du programme de la vanne ; `null` : vanne absente de solem.yaml. */
  departs: Departs | null;
  /** Lot 27c-bis : les heures de départ réelles d'un jour (`departsReels`) ; `null` : pas lues, `departs` sert. */
  reels?: (date: string) => string[] | null;
  /** Lot 27c-bis : fin de la lecture (ms) si le dernier jour n'est pas fini ; absent : la fin du dernier jour. */
  finLecture?: number;
};

/** Les arrosages de chaque jour de la fenêtre. */
export function arrosagesDesJours(e: EntreeArrosages): Record<string, ArrosagesJour> {
  const sortie: Record<string, ArrosagesJour> = {};
  const inconnu = (raison: string) => {
    for (const d of e.jours) sortie[d] = { connus: false, raison, ouvertures: [] };
    return sortie;
  };
  if (!e.jours.length) return sortie;
  if (e.nonLu !== null) return inconnu(e.nonLu);
  if (!e.etats || e.etats.length === 0) return inconnu("vanne absente de l'historique de Home Assistant");
  const debutFenetre = bornesDuJour(e.jours[0]!).debut;
  const finFenetre = Math.min(bornesDuJour(e.jours.at(-1)!).fin, e.finLecture ?? Infinity);
  const etats = e.etats.map((x) => ({ etat: x.etat, t: Math.max(debutFenetre, Date.parse(x.instant)) })).filter((x) => x.t < finFenetre);
  if (!etats.length) return inconnu("vanne absente de l'historique de Home Assistant");
  for (const d of e.jours) sortie[d] = { connus: true, raison: null, ouvertures: [] };

  // Avant le premier état connu, on ne sait rien.
  const premier = etats[0]!.t;
  for (const d of e.jours) if (bornesDuJour(d).debut < premier) sortie[d] = { connus: false, raison: "historique de Home Assistant incomplet (début de période)", ouvertures: [] };

  // Intervalles « ouverte » : états ouverts consécutifs ; la fin est l'état suivant (ou la fin de la fenêtre).
  type Intervalle = { a: number; b: number; raison: string | null };
  const intervalles: Intervalle[] = [];
  for (let i = 0; i < etats.length; i += 1) {
    if (!ETATS_OUVERTS.has(etats[i]!.etat)) continue;
    const a = etats[i]!.t;
    let j = i + 1;
    while (j < etats.length && ETATS_OUVERTS.has(etats[j]!.etat)) j += 1;
    const b = j < etats.length ? etats[j]!.t : finFenetre;
    let raison: string | null = null;
    if (b - a > e.ouvertureMaxMin * 60_000) raison = `ouverte ${minutes(b - a)} min (plus de ${e.ouvertureMaxMin} min : état figé probable)`;
    else if (j < etats.length && ETATS_INCONNUS.has(etats[j]!.etat)) raison = "indisponible pendant l'arrosage";
    intervalles.push({ a, b, raison });
    i = j - 1;
  }

  // Coupe à minuit ; mm au prorata, avec l'intensité de chaque jour.
  for (const d of e.jours) {
    const { debut, fin } = bornesDuJour(d);
    const jour = sortie[d]!;
    for (const x of intervalles) {
      const a = Math.max(x.a, debut);
      const b = Math.min(x.b, fin);
      if (b <= a) continue;
      const intensite = e.intensite(d);
      const raison = x.raison ?? (intensite === null ? 'intensité du système inconnue' : null);
      const mm = raison === null && intensite !== null ? ((b - a) / 3_600_000) * intensite : null;
      jour.ouvertures.push({ debut: iso(a), fin: iso(b), mm, raison });
      if (mm === null && jour.connus) {
        jour.connus = false;
        jour.raison = raison;
      }
    }
  }

  // Vanne indisponible à l'heure d'un départ (réel si on le connaît, sinon déclaré) : on ne sait pas si elle a arrosé.
  const heuresDe = (d: string): string[] | null => e.reels?.(d) ?? (e.departs ? (arroseLe(e.departs.jours, d) === false ? [] : e.departs.heures) : null);
  for (const d of e.jours) {
    for (const h of heuresDe(d) ?? []) {
      const t = instantParis(d, h);
      if (t >= finFenetre) continue; // pas encore parti
      const avant = etats.filter((x) => x.t <= t).at(-1);
      if (avant && ETATS_INCONNUS.has(avant.etat) && sortie[d]!.connus) {
        sortie[d] = { ...sortie[d]!, connus: false, raison: `indisponible au départ de ${h}` };
      }
    }
  }
  // Indisponible plus de `indisponibleMaxMin` cumulées dans la journée (même hors départ) : jour inconnu (lot 24, MA).
  // Au plus le seuil : 0 mm connu, comme avant. Strictement « plus de » : 2 h pile reste connu.
  for (const d of e.jours) {
    const { debut, fin } = bornesDuJour(d);
    let ms = 0;
    etats.forEach((x, k) => {
      if (!ETATS_INCONNUS.has(x.etat)) return;
      const a = Math.max(x.t, debut);
      const b = Math.min(etats[k + 1]?.t ?? finFenetre, fin);
      if (b > a) ms += b - a;
    });
    if (ms > e.indisponibleMaxMin * 60_000 && sortie[d]!.connus) {
      sortie[d] = { ...sortie[d]!, connus: false, raison: `indisponible ${minutes(ms)} min ce jour-là (plus de ${e.indisponibleMaxMin} min cumulées)` };
    }
  }
  // Sans aucun départ connu (vanne absente de solem.yaml, programme pas lu), on ne peut pas dire si une indisponibilité a
  // caché un arrosage : le jour est inconnu (relecture du lot 23).
  for (const d of e.jours) {
    if (heuresDe(d) !== null) continue;
    const { debut, fin } = bornesDuJour(d);
    const masque = etats.some((x, k) => ETATS_INCONNUS.has(x.etat) && x.t < fin && (etats[k + 1]?.t ?? finFenetre) > debut);
    if (masque && sortie[d]!.connus) sortie[d] = { ...sortie[d]!, connus: false, raison: 'indisponible ce jour-là (départs inconnus : pas déclarés dans solem.yaml)' };
  }
  return sortie;
}
