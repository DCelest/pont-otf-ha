// Chaîne de nuit des vergers (lot 27c, docs/PROPOSITION-7.md § 3.2 et § 3.3). Fonctions pures : elles proposent, rien
// n'est lu, envoyé ni commandé.
//
// Vocabulaire : une « nuit » porte le nom et la date de son SOIR (« nuit de lundi » = de lundi soir à mardi matin). Les
// heures sont comptées en minutes depuis le minuit d'avant ce soir : 22:00 = 1320, 00:08 = 1448.
//
// - Tous les programmes de la chaîne prennent les mêmes nuits : la station la plus exigeante décide. À la suite, sans pause
//   (marge réglable), dans l'ordre déclaré.
// - Chaîne complète ou rien : jours et heures vont ensemble (une durée inconnue décale les suivants, parfois de l'autre
//   côté de minuit). Une station inconnue et toute la chaîne de nuit est sans proposition.
// - Minuit : Solem compte le jour de l'heure de DÉPART. Un départ à 00:08 pour la nuit de lundi s'écrit donc « mardi ».
// - Jamais la nuit de dimanche à lundi (le plan change) ; ni une nuit qui touche un jour interdit ; ni une nuit de
//   changement d'heure (départ sauté, ou deux programmes en même temps).
// - Trop longue pour la nuit : une nuit de plus pour tous ; toutes les nuits prises et toujours trop longue : rien.
// - En cours de semaine : mêmes nuits, une seule ajoutée au plus, comme pour la chaîne de jour : nuits passées, durée au
//   plafond, ou chaîne devenue trop longue pour la nuit (lot 27c-bis).
import { addDaysToDateKey } from '../repris/dates.ts';
import type { ArrosageDuJour } from '../repris/moteur/moteur-hydrique.mjs';
import { bornesDuJour } from '../repris/moteur/moteur-hydrique.mjs';
import { instantParis } from '../sol/arrosages.ts';
import { jourSemaine, JOURS_SEMAINE, type JourSemaine } from './departs.ts';
import { AVANCE_PLAGE_MIN, heure, minutes } from './enchainement.ts';
import { debutQuiIrait, minutesDansPlage, plageLisible, type Plage } from './plage.ts';
import { codesJours, ORDRE_JOURS, plusLongEcart, trierJours, type ReglagesFrequence } from './frequence.ts';
import { dureesDuProgramme, evaluerProgramme, REGLES, type EtatProgramme, type ProgrammePont } from './jours-pont.ts';

const MINUIT = 24 * 60;

/** Le jour d'après (dimanche → lundi). */
export const lendemain = (j: JourSemaine): JourSemaine => JOURS_SEMAINE[(JOURS_SEMAINE.indexOf(j) + 1) % 7]!;

/** Vrai si l'heure change pendant la nuit qui commence ce soir-là (la journée suivante n'a pas 24 h). */
export function nuitDeChangementHeure(soir: string): boolean {
  const { debut, fin } = bornesDuJour(addDaysToDateKey(soir, 1));
  return fin - debut !== MINUIT * 60_000;
}

/**
 * Les nuits jamais proposées : dimanche ; celles dont le soir ou le matin est un jour interdit ; celles de changement
 * d'heure parmi `soirs`.
 */
export function nuitsInterdites(interdits: JourSemaine[], soirs: string[]): JourSemaine[] {
  const changement = new Set(soirs.filter(nuitDeChangementHeure).map(jourSemaine));
  return JOURS_SEMAINE.filter((j) => j === 'dimanche' || interdits.includes(j) || interdits.includes(lendemain(j)) || changement.has(j));
}

/** Longueur de la nuit (min) : « 22:00 » → « 05:30 » = 450. */
export const dureeNuit = (debut: string, fin: string): number => (minutes(fin) - minutes(debut) + MINUIT) % MINUIT;

/** Les jours à écrire dans Solem pour ces nuits : le lendemain si le départ tombe à minuit ou après. */
export const joursSolem = (nuits: JourSemaine[], depart: number): JourSemaine[] => trierJours(depart >= MINUIT ? nuits.map(lendemain) : nuits);

/** « nuits du lun, jeu à 22:00 » ; « nuits du lun, jeu à 00:08 (dans Solem : mar, ven) ». */
export function nuitsLisibles(nuits: JourSemaine[], depart: number): string {
  const court = (l: JourSemaine[]) => l.map((j) => j.slice(0, 3)).join(', ');
  return `nuit${nuits.length > 1 ? 's' : ''} du ${court(trierJours(nuits))} à ${heure(depart % MINUIT)}${depart >= MINUIT ? ` (dans Solem : ${court(joursSolem(nuits, depart))})` : ''}`;
}

/** Les arrosages proposés d'une station : une fois par nuit, `minutes` à `intensite`, à partir de `depart`. */
export function arrosagesDeNuit(soirs: string[], depart: number, duree_min: number, intensite_mm_h: number): ArrosageDuJour[] {
  if (!(duree_min > 0)) return [];
  return soirs.map((soir) => {
    const debut = instantParis(addDaysToDateKey(soir, Math.floor(depart / MINUIT)), heure(depart % MINUIT));
    return { debut: new Date(debut).toISOString(), fin: new Date(debut + duree_min * 60_000).toISOString(), mm: (duree_min * intensite_mm_h) / 60, nature: 'proposed' };
  });
}

export type EntreeNuits = {
  /** Dans l'ordre de la chaîne. `jours_gardes` : les nuits déjà choisies pour la semaine. */
  programmes: ProgrammePont[];
  /** Les soirs encore à venir de la période (`AAAA-MM-JJ`), permis ou non. */
  soirs: string[];
  /** Voir `nuitsInterdites`. */
  interdites: JourSemaine[];
  /** Longueur de la période du besoin (jours). */
  longueur: number;
  frequence: ReglagesFrequence;
  debut: string;
  fin: string;
  marge_min: number;
  /** Lot 29 : plage interdite en vigueur ; absente ou `null` : aucune. */
  plage?: Plage | null;
  /** Lot 29 : début le plus tôt permis (heure limite du jour), pour dire l'heure qui irait ; absent : `debut`. */
  debut_min?: string;
  /** Nombre de jours où les stations du programme passeraient au-delà de l'eau facile. `depart` : minutes, voir en tête. */
  joursAuDela: (cle: string, nuits: JourSemaine[], durees: Map<number, number>, depart: number) => number;
};

export type ResultatNuits = {
  etats: Map<string, EtatProgramme>;
  /** Départ de chaque programme qui arrose (minutes, voir en tête) ; vide si rien n'est proposé. */
  departs: Map<string, number>;
  durees: Map<string, Map<number, number>>;
  refus: string | null;
  alertes: string[];
};

export function choisirNuits(e: EntreeNuits): ResultatNuits {
  const etats = new Map<string, EtatProgramme>();
  const alertes: string[] = [];
  const rien = (refus: string | null): ResultatNuits => ({ etats, departs: new Map(), durees: new Map(), refus, alertes });
  const etatDe = (p: ProgrammePont) => etats.get(p.cle)!;
  for (const p of e.programmes) etats.set(p.cle, evaluerProgramme(p, e.frequence, e.longueur));

  const incomplets = e.programmes.filter((p) => etatDe(p).statut === 'incomplet');
  if (incomplets.length) {
    for (const etat of etats.values()) if (etat.statut !== 'incomplet') etat.statut = 'chaine_incomplete';
    const refus = `chaîne de nuit incomplète (${incomplets.map((p) => p.nom).join(', ')} : une station inconnue)`;
    alertes.push(`Nuits et heures non proposées : ${refus}. Solem garde ses programmes de nuit.`);
    return rien(refus);
  }

  const permises = ORDRE_JOURS.filter((j) => !e.interdites.includes(j) && e.soirs.some((d) => jourSemaine(d) === j));
  const nbNuits = (nuits: JourSemaine[]) => e.soirs.filter((d) => nuits.includes(jourSemaine(d))).length;
  const dejaChoisies = trierJours(e.programmes.flatMap((p) => p.jours_gardes ?? []));
  const gardees = dejaChoisies.filter((j) => !e.interdites.includes(j));
  if (gardees.length < dejaChoisies.length) alertes.push('Chaîne de nuit : nuit devenue interdite, retirée des nuits de la semaine.');
  const actifs = e.programmes.filter((p) => etatDe(p).plafonds.size > 0);
  for (const p of e.programmes) if (!actifs.includes(p)) Object.assign(etatDe(p), { statut: 'a_zero', jours: gardees });
  if (!actifs.length) return rien(null);

  let nuits: JourSemaine[];
  let pourquoi: string;
  /** En semaine : la nuit qui peut encore être ajoutée (une seule par semaine). */
  let ajoutee: string | null = null;
  let ajout = e.programmes.some((p) => p.jour_deja_ajoute) ? undefined : permises.find((j) => !gardees.includes(j));
  const calculer = (n: JourSemaine[]) => new Map(actifs.map((p) => [p.cle, dureesDuProgramme(p, etatDe(p), nbNuits(n))]));
  const sansDepart = (): ResultatNuits => {
    for (const p of actifs) Object.assign(etatDe(p), { statut: 'sans_depart', jours: gardees });
    const refus = "plus de nuit disponible d'ici dimanche, besoin non couvert";
    alertes.push(`Chaîne de nuit : ${refus}.`);
    return rien(refus);
  };
  if (gardees.length) {
    nuits = gardees;
    pourquoi = 'nuits du plan de la semaine';
    const passees = nbNuits(nuits) === 0;
    if (ajout && (passees || [...calculer(nuits).values()].some((d) => d.nonCouvert))) {
      const raison = passees ? 'ses nuits sont passées, besoin non couvert' : 'durée au plafond, besoin non couvert';
      nuits = trierJours([...nuits, ajout]);
      pourquoi = `nuits du plan de la semaine, plus ${ajout} (${raison})`;
      ajoutee = `Chaîne de nuit : nuit de ${ajout} ajoutée à celles de la semaine (${raison}).`;
      ajout = undefined;
    } else if (passees) return sansDepart();
  } else {
    if (!permises.length) return sansDepart();
    // La station la plus exigeante de toute la chaîne décide pour tous.
    const [p, station, f] = actifs.flatMap((q) => [...etatDe(q).frequences].map(([s, x]) => [q, s, x] as const)).reduce((a, b) => (b[2].retenu > a[2].retenu ? b : a));
    nuits = trierJours(permises.slice(0, f.retenu));
    pourquoi = `${REGLES[f.regle]} (${p.nom}, st. ${station})`;
  }

  const total = (n: JourSemaine[]) => [...calculer(n).values()].reduce((s, d) => s + d.total, 0) + e.marge_min * (actifs.length - 1);
  const permis = dureeNuit(e.debut, e.fin);
  const uneDePlus = (n: JourSemaine[]) => {
    const ajout = permises.find((j) => !n.includes(j));
    return !gardees.length && ajout ? trierJours([...n, ajout]) : null;
  };
  const dansPlage = (n: JourSemaine[]) => minutesDansPlage(e.plage ?? null, minutes(e.debut), minutes(e.debut) + total(n));
  /** Trop longue pour la nuit, ou dans la plage interdite. */
  const refusee = (n: JourSemaine[]) => total(n) > permis || dansPlage(n) > 0;
  for (let plus = uneDePlus(nuits); refusee(nuits) && plus; plus = uneDePlus(nuits)) {
    nuits = plus;
    pourquoi = 'nuit trop courte avec moins de nuits';
  }
  // En semaine, trop longue (durées plus grandes que le dimanche) : une nuit de plus, si elle suffit.
  if (gardees.length && ajout && refusee(nuits) && !refusee([...nuits, ajout])) {
    const raison = 'chaîne trop longue pour la nuit';
    nuits = trierJours([...nuits, ajout]);
    pourquoi = `nuits du plan de la semaine, plus ${ajout} (${raison})`;
    ajoutee = `Chaîne de nuit : nuit de ${ajout} ajoutée à celles de la semaine (${raison}).`;
  }
  if (refusee(nuits)) {
    const ou = total(nuits) > permis ? `${permis} au plus de ${e.debut} à ${e.fin}` : `dont ${dansPlage(nuits)} dans la plage interdite (${plageLisible(e.plage!)})`;
    const refus = `la chaîne de nuit durerait ${total(nuits)} min, ${ou}, ${gardees.length ? (ajout || ajoutee ? 'même avec une nuit de plus que celles de la semaine' : 'avec les nuits déjà choisies pour la semaine') : 'même en arrosant toutes les nuits permises'}`;
    for (const etat of etats.values()) Object.assign(etat, { statut: 'refuse', jours: [], pourquoi: null });
    const conseil = debutQuiIrait(e.plage ?? null, minutes(e.debut), total(nuits), minutes(e.debut_min ?? e.debut), minutes(e.debut) + permis);
    alertes.push(`Nuits et heures non proposées : ${refus}. ${conseil}. Solem garde ses programmes de nuit.`);
    return rien(refus);
  }
  // Dite seulement si la chaîne est proposée.
  if (ajoutee) alertes.push(ajoutee);

  /** Départ de chaque programme : à la fin du précédent, plus la marge. */
  const enchainer = (n: JourSemaine[]) => {
    const departs = new Map<string, number>();
    let t = minutes(e.debut);
    for (const [cle, d] of calculer(n)) {
      departs.set(cle, t);
      t += d.total + e.marge_min;
    }
    return departs;
  };
  const auDela = (n: JourSemaine[]) => {
    const durees = calculer(n);
    return [...enchainer(n)].reduce((s, [cle, depart]) => s + e.joursAuDela(cle, n, durees.get(cle)!.durees, depart), 0);
  };
  // Vérification du sol : une nuit de plus, gardée si elle enlève des jours au-delà de l'eau facile.
  const plus = uneDePlus(nuits);
  if (plus && !refusee(plus)) {
    const avant = auDela(nuits);
    if (avant > 0 && auDela(plus) < avant) {
      nuits = plus;
      pourquoi = "une nuit de plus pour rester dans l'eau facile du sol";
    }
  }

  // Écart max plus tenu (nuits interdites) : dit, pas corrigé (semaine entière seulement).
  if (!gardees.length && e.longueur === 7) {
    const demandes = actifs.flatMap((p) => p.stations.filter((s) => {
      const f = etatDe(p).frequences.get(s.station);
      return f !== undefined && f.retenu >= f.ecart;
    }).map((s) => e.frequence.systemes[s.systeme]!.ecart_max_jours));
    const trou = plusLongEcart(nuits);
    if (trou > Math.min(...demandes)) alertes.push(`Chaîne de nuit : ${trou} jours entre deux arrosages à cause des nuits interdites (${Math.min(...demandes)} au plus demandés).`);
  }

  for (const p of actifs) Object.assign(etatDe(p), { jours: nuits, pourquoi });
  return { etats, departs: enchainer(nuits), durees: new Map([...calculer(nuits)].map(([cle, d]) => [cle, d.durees])), refus: null, alertes };
}

export type ProgrammeNuit = {
  interrupteur: string;
  programme: string;
  statut: EtatProgramme['statut'];
  /** Somme des durées des stations (min) ; `null` si rien n'est proposé. */
  duree_min: number | null;
  /** `HH:MM` ; `null` si rien n'est proposé ou 0 min. */
  depart: string | null;
  fin: string | null;
  /** Vrai si le départ tombe à minuit ou après : Solem compte le lendemain du soir. */
  apres_minuit: boolean;
  /** Les soirs. */
  nuits: JourSemaine[];
  /** Les jours à écrire dans Solem (`mon` … `sun`). */
  weekdays: string[];
};
/** La chaîne de nuit dans le plan publié. */
export type ChaineNuitPlan = {
  debut: string;
  fin_max: string;
  marge_min: number;
  refus: string | null;
  /** Une ligne courte. */
  ligne: string;
  /** Du premier départ (moins `AVANCE_PLAGE_MIN`) à la dernière fin : ne rien envoyer pendant ce temps. `null` : aucun départ. */
  fenetre: { debut: string; fin: string } | null;
  programmes: ProgrammeNuit[];
};

export function chaineNuitPlan(reglages: { debut: string; fin: string; marge_min: number }, programmes: Array<{ cle: string; nom: string; interrupteur: string; programme: string }>, r: ResultatNuits): ChaineNuitPlan {
  const lignes: string[] = [];
  let derniere: number | null = null;
  const sortie = programmes.map((p): ProgrammeNuit => {
    const etat = r.etats.get(p.cle)!;
    const depart = r.departs.get(p.cle);
    const base = { interrupteur: p.interrupteur, programme: p.programme, statut: etat.statut, nuits: etat.jours };
    if (depart === undefined) return { ...base, duree_min: etat.statut === 'a_zero' ? 0 : null, depart: null, fin: null, apres_minuit: false, weekdays: [] };
    const duree = [...r.durees.get(p.cle)!.values()].reduce((a, b) => a + b, 0);
    derniere = depart + duree;
    lignes.push(`${p.nom} ${heure(depart % MINUIT)}`);
    return { ...base, duree_min: duree, depart: heure(depart % MINUIT), fin: heure((depart + duree) % MINUIT), apres_minuit: depart >= MINUIT, weekdays: codesJours(joursSolem(etat.jours, depart)) };
  });
  const nuits = sortie.find((p) => p.depart !== null)?.nuits ?? [];
  const ligne = derniere === null
    ? `Nuit inchangée : ${r.refus ?? 'aucun programme à arroser'}`
    : `Nuit${nuits.length > 1 ? 's' : ''} du ${nuits.map((j) => j.slice(0, 3)).join(', ')} : ${lignes.join(', ')} → fin ${heure(derniere % MINUIT)}`;
  return {
    debut: reglages.debut, fin_max: reglages.fin, marge_min: reglages.marge_min, refus: r.refus, ligne,
    fenetre: derniere === null ? null : { debut: heure(minutes(reglages.debut) - AVANCE_PLAGE_MIN), fin: heure(derniere % MINUIT) }, programmes: sortie,
  };
}
