// Choix des jours d'arrosage de toute la chaîne de jour (lot 27b, docs/PROPOSITION-7.md § 2.1, § 4.3 et § 4.5).
// La règle par station est dans frequence.ts ; ici : le nombre de jours du programme, la journée qui doit suffire, la
// vérification du sol, et les jours gardés en cours de semaine. Fonction pure : elle propose, elle n'envoie rien.
//
// - Programme complet ou rien : une station inconnue et tout le programme est « incomplet » (§ 4.3).
// - Journée trop courte : un jour de plus au plein champ, puis aux serres, et on recalcule. Tous les jours permis déjà
//   pris et toujours trop long : aucun jour ni heure proposé.
// - Sol : s'il reste des jours au-delà de l'eau facile, un jour de plus est essayé, gardé seulement s'il en enlève.
// - En cours de semaine (mercredi, recalcul) : mêmes jours ; un seul jour ajouté, seulement si une durée est au plafond
//   et le besoin non couvert, ou si ses jours sont tous passés alors qu'il a encore un besoin. Jamais un jour retiré, sauf
//   s'il est devenu interdit.
import { BESOIN_NUL_MM, dureeParDepart } from './besoin.ts';
import { jourSemaine, type JourSemaine } from './departs.ts';
import { heure, minutes } from './enchainement.ts';
import { debutQuiIrait, minutesDansPlage, plageLisible, type Plage } from './plage.ts';
import { joursPermis, joursStation, plafondStation, plusLongEcart, trierJours, type JoursStation, type ReglagesFrequence, type RegleJours } from './frequence.ts';

export type StationPont = {
  station: number;
  /** `null` : inconnu, le programme entier est bloqué. */
  besoin_mm: number | null;
  intensite_mm_h: number | null;
  /** Suite du lot 29 : la planche la plus arrosée d'une station en partie en levée : les flaques commencent là. Absente : la même. */
  intensite_max_mm_h?: number | null;
  systeme: string;
  /** Consommation de la période (mm). */
  etm_mm: number;
  /** RAW − cible (mm) ; `null` sans bilan. */
  marge_sol_mm: number | null;
};
export type ProgrammePont = {
  cle: string;
  nom: string;
  /** Toutes ses vannes sont sous serre (l'ordre d'ajout des jours en dépend). */
  serre: boolean;
  minutes_min: number;
  minutes_max: number;
  stations: StationPont[];
  /** Jours déjà choisis pour cette semaine (mercredi, recalcul) ; `null` : à choisir. */
  jours_gardes: JourSemaine[] | null;
  /** Un jour a déjà été ajouté cette semaine : pas un second. */
  jour_deja_ajoute?: boolean;
};

export type StatutJours =
  | 'propose'
  /** Aucun besoin : 0 min partout, les jours ne changent pas. */
  | 'a_zero'
  /** Une station au moins est inconnue : rien pour ce programme. */
  | 'incomplet'
  /** Chaîne de nuit (lot 27c) : un autre programme de la chaîne est incomplet, rien pour toute la chaîne. */
  | 'chaine_incomplete'
  /** Plus aucun jour d'arrosage dans la période. */
  | 'sans_depart'
  /** La chaîne ne tient pas dans la journée. */
  | 'refuse';

export type EtatProgramme = {
  statut: StatutJours;
  /** Du lundi au dimanche ; vide : jours de Solem inchangés. Chaîne de nuit : le jour du SOIR (nuit.ts). */
  jours: JourSemaine[];
  /** Durée max d'un arrosage par station (min), et vrai si c'est le sol qui limite. */
  plafonds: Map<number, { minutes: number; sol: boolean }>;
  frequences: Map<number, JoursStation>;
  /** Pourquoi ce nombre de jours, en quelques mots. */
  pourquoi: string | null;
};

export type EntreeChoix = {
  /** Dans l'ordre de la chaîne. */
  programmes: ProgrammePont[];
  dates: string[];
  frequence: ReglagesFrequence;
  debut: string;
  marge_min: number;
  heure_limite: string | null;
  /** Lot 29 : plage interdite en vigueur ; absente ou `null` : aucune. */
  plage?: Plage | null;
  /** Lot 29 : début le plus tôt permis (fin de la nuit), pour dire l'heure qui irait ; absent : minuit. */
  debut_min?: string;
  /** Nombre de jours où une station du programme passerait au-delà de l'eau facile avec ces jours et ces durées. */
  joursAuDela: (cle: string, jours: JourSemaine[], durees: Map<number, number>) => number;
};
export type ResultatChoix = { etats: Map<string, EtatProgramme>; refus: string | null; alertes: string[] };

export const REGLES: Record<RegleJours, string> = { dose: 'dose max par arrosage', sol: 'réserve du sol', ecart: 'écart max entre deux arrosages', dose_min: 'dose mini par arrosage' };

/** Ce qu'on sait d'un programme avant de choisir ses jours : complet ou non, durée max et jours demandés par station. `longueur` : jours de la période. */
export function evaluerProgramme(p: ProgrammePont, frequence: ReglagesFrequence, longueur: number): EtatProgramme {
  const etat: EtatProgramme = { statut: 'propose', jours: [], plafonds: new Map(), frequences: new Map(), pourquoi: null };
  const actives = p.stations.filter((s) => s.besoin_mm === null || s.besoin_mm > BESOIN_NUL_MM);
  if (actives.some((s) => s.besoin_mm === null || s.intensite_mm_h === null || !frequence.systemes[s.systeme])) return { ...etat, statut: 'incomplet' };
  for (const s of actives) {
    const f = frequence.systemes[s.systeme]!;
    const plafond = plafondStation(s.intensite_max_mm_h ?? s.intensite_mm_h!, p.minutes_max, frequence, f);
    etat.plafonds.set(s.station, plafond);
    etat.frequences.set(s.station, joursStation({
      besoin_mm: s.besoin_mm!, dose_max_mm: (plafond.minutes * s.intensite_mm_h!) / 60, etm_mm: s.etm_mm, marge_sol_mm: s.marge_sol_mm, jours: longueur, systeme: f,
    }));
  }
  return etat;
}

/** Durées par station pour ce nombre de départs (au moins 1) ; `nonCouvert` : au moins une au plafond sans couvrir le besoin. */
export function dureesDuProgramme(p: ProgrammePont, etat: EtatProgramme, departs: number): { durees: Map<number, number>; nonCouvert: boolean; total: number } {
  const durees = new Map<number, number>();
  let nonCouvert = false;
  for (const s of p.stations) {
    const plafond = etat.plafonds.get(s.station);
    if (!plafond) {
      durees.set(s.station, 0);
      continue;
    }
    const d = dureeParDepart({ besoin_mm: s.besoin_mm!, intensite_mm_h: s.intensite_mm_h!, departs, minutes_min: Math.min(p.minutes_min, plafond.minutes), minutes_max: plafond.minutes, aucune_culture: false });
    durees.set(s.station, d.minutes);
    nonCouvert ||= d.non_couvert_mm !== null;
  }
  return { durees, nonCouvert, total: [...durees.values()].reduce((a, b) => a + b, 0) };
}

export function choisirJours(e: EntreeChoix): ResultatChoix {
  const permis = joursPermis(e.dates, e.frequence.jours_interdits);
  const etats = new Map<string, EtatProgramme>();
  const alertes: string[] = [];
  const nbDeparts = (jours: JourSemaine[]) => e.dates.filter((d) => jours.includes(jourSemaine(d))).length;

  const calculer = (p: ProgrammePont, etat: EtatProgramme, jours: JourSemaine[]) => dureesDuProgramme(p, etat, nbDeparts(jours));

  const enCours = new Set<string>();
  for (const p of e.programmes) {
    const etat = evaluerProgramme(p, e.frequence, e.dates.length);
    etats.set(p.cle, etat);
    if (etat.statut === 'incomplet') continue;
    const actives = [...etat.plafonds.keys()];
    const gardes = (p.jours_gardes ?? []).filter((j) => !e.frequence.jours_interdits.includes(j));
    if (p.jours_gardes && gardes.length < p.jours_gardes.length) alertes.push(`${p.nom} : jour devenu interdit, retiré des jours de la semaine.`);
    if (gardes.length) {
      etat.jours = trierJours(gardes);
      etat.pourquoi = 'jours du plan de la semaine';
      if (!actives.length) etat.statut = 'a_zero';
      else {
        const passes = nbDeparts(etat.jours) === 0;
        const ajout = p.jour_deja_ajoute ? undefined : permis.find((j) => !etat.jours.includes(j));
        if (ajout && (passes || calculer(p, etat, etat.jours).nonCouvert)) {
          const raison = passes ? 'ses jours sont passés, besoin non couvert' : 'durée au plafond, besoin non couvert';
          etat.jours = trierJours([...etat.jours, ajout]);
          etat.pourquoi = `jours du plan de la semaine, plus ${ajout} (${raison})`;
          alertes.push(`${p.nom} : ${ajout} ajouté aux jours de la semaine (${raison}).`);
        } else if (passes) etat.statut = 'sans_depart';
      }
      continue;
    }
    if (!actives.length) {
      etat.statut = 'a_zero';
      continue;
    }
    if (!permis.length) {
      etat.statut = 'sans_depart';
      continue;
    }
    // La station la plus exigeante décide.
    const [station, f] = [...etat.frequences].reduce((a, b) => (b[1].retenu > a[1].retenu ? b : a));
    etat.jours = trierJours(permis.slice(0, f.retenu));
    etat.pourquoi = `${REGLES[f.regle]} (st. ${station})`;
    enCours.add(p.cle);
  }

  const proposes = () => e.programmes.filter((p) => etats.get(p.cle)!.statut === 'propose');
  /** Fin de la chaîne (minutes depuis minuit) : chaque programme garde la même heure toute la semaine. */
  const fin = () => {
    const totaux = proposes().map((p) => calculer(p, etats.get(p.cle)!, etats.get(p.cle)!.jours).total).filter((t) => t > 0);
    return minutes(e.debut) + totaux.reduce((a, b) => a + b, 0) + e.marge_min * Math.max(0, totaux.length - 1);
  };
  const dansPlage = (f: number) => minutesDansPlage(e.plage ?? null, minutes(e.debut), f);
  const tropLong = () => {
    const f = fin();
    return f >= 24 * 60 || (e.heure_limite !== null && f > minutes(e.heure_limite)) || dansPlage(f) > 0;
  };
  const unDePlus = (p: ProgrammePont): JourSemaine[] | null => {
    const { jours } = etats.get(p.cle)!;
    const ajout = permis.find((j) => !jours.includes(j));
    return ajout ? trierJours([...jours, ajout]) : null;
  };

  // La journée doit suffire (point 5) : plein champ, puis serres, en alternant.
  let serre = false;
  while (tropLong()) {
    const groupe = (s: boolean) => proposes().filter((p) => enCours.has(p.cle) && p.serre === s && unDePlus(p) !== null);
    let choisis = groupe(serre);
    if (!choisis.length) {
      serre = !serre;
      choisis = groupe(serre);
    }
    if (!choisis.length) break;
    for (const p of choisis) {
      const etat = etats.get(p.cle)!;
      etat.jours = unDePlus(p)!;
      etat.pourquoi = "journée trop courte avec moins de jours";
    }
    serre = !serre;
  }
  if (tropLong()) {
    const f = fin();
    const horsJournee = f >= 24 * 60 || (e.heure_limite !== null && f > minutes(e.heure_limite));
    const quand = f >= 24 * 60 ? 'après minuit' : horsJournee ? `à ${heure(f)}, après l'heure limite ${e.heure_limite}` : `à ${heure(f)}, avec ${dansPlage(f)} min dans la plage interdite (${plageLisible(e.plage!)})`;
    const refus = `la chaîne de jour finirait ${quand}, ${enCours.size ? 'même en arrosant tous les jours permis' : 'avec les jours déjà choisis pour la semaine'}`;
    for (const etat of etats.values()) if (etat.statut === 'propose' || etat.statut === 'a_zero') Object.assign(etat, { statut: 'refuse', jours: [], pourquoi: null });
    const conseil = debutQuiIrait(e.plage ?? null, minutes(e.debut), f - minutes(e.debut), minutes(e.debut_min ?? '00:00'), e.heure_limite === null ? 24 * 60 - 1 : minutes(e.heure_limite));
    alertes.push(`Jours et heures non proposés : ${refus}. ${conseil}. Solem garde ses programmes.`);
    return { etats, refus, alertes };
  }

  // Vérification du sol (point 6) : un jour de plus, gardé s'il enlève des jours au-delà de l'eau facile.
  for (const p of proposes()) {
    if (!enCours.has(p.cle)) continue;
    const etat = etats.get(p.cle)!;
    const avant = e.joursAuDela(p.cle, etat.jours, calculer(p, etat, etat.jours).durees);
    const plus = avant > 0 ? unDePlus(p) : null;
    if (!plus) continue;
    const anciens = etat.jours;
    etat.jours = plus;
    if (!tropLong() && e.joursAuDela(p.cle, plus, calculer(p, etat, plus).durees) < avant) etat.pourquoi = "un jour de plus pour rester dans l'eau facile du sol";
    else etat.jours = anciens;
  }

  // Jours interdits : l'écart max demandé peut ne plus être tenu. Dit, pas corrigé (semaine entière seulement).
  if (e.frequence.jours_interdits.length && e.dates.length === 7) {
    for (const p of proposes()) {
      const etat = etats.get(p.cle)!;
      const trou = plusLongEcart(etat.jours);
      const demande = Math.min(...p.stations.filter((s) => (etat.frequences.get(s.station)?.retenu ?? 0) >= (etat.frequences.get(s.station)?.ecart ?? Infinity)).map((s) => e.frequence.systemes[s.systeme]!.ecart_max_jours));
      if (enCours.has(p.cle) && trou > demande) alertes.push(`${p.nom} : ${trou} jours entre deux arrosages à cause des jours interdits (${demande} au plus demandés).`);
    }
  }

  // Un programme qui arrose un jour où un programme placé avant lui n'arrose pas : la pompe s'arrête (jamais de chevauchement).
  const chaine = proposes();
  for (const [i, p] of chaine.entries()) {
    const jours = etats.get(p.cle)!.jours;
    const avant = chaine.slice(0, i).find((q) => jours.some((j) => !etats.get(q.cle)!.jours.includes(j)));
    if (avant) alertes.push(`Pour information : certains jours, ${p.nom} arrose sans ${avant.nom}, placé avant lui : la pompe s'arrête ou part plus tard ces jours-là (jamais deux programmes ensemble).`);
  }
  return { etats, refus: null, alertes };
}
