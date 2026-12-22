// Enchaînement des programmateurs (lot 26, GE ; docs/PROPOSITION-6.md § 10). La pompe de surface est commune à tous
// les programmateurs : pour qu'elle tourne d'une traite, chaque programme part à la fin du précédent, plus une marge.
// Fonction pure : elle calcule des heures de départ (`start_times`) ; HA ne les envoie qu'après « Valider ».
//
// Règles (réponses par défaut du § 10.4, réglables dans config/solem.yaml, bloc `enchainement`) :
// - ordre fixe ; toujours enchaînés, jamais deux programmes ensemble (Q-GE5) ; marge de 2 min (Q-GE2) ;
// - chaque vague (1ʳᵉ heure, 2ᵉ heure… de départ du jour) est enchaînée à part (Q-GE6) ;
// - durée d'un programme = somme des durées de ses stations (arrosées l'une après l'autre) ;
// - un programme sans départ dans la période, ou dont toutes les durées valent 0, ne compte pas : sauté, la chaîne
//   continue ;
// - un programme qui arrose dans la période mais dont une durée n'est pas connue (station sans proposition : Solem
//   garde l'ancienne ; jours d'arrosage inconnus) : la chaîne s'arrête avant lui (§ 10.3), lui et les suivants gardent
//   leurs heures ;
// - programmes périodiques : calculé comme si tous arrosaient le même jour. Un jour où l'un n'arrose pas, la pompe
//   s'arrête un moment ; deux programmes ne se chevauchent jamais ;
// - une chaîne qui passe minuit, dépasse l'heure limite, ou dont une vague déborde sur la suivante : aucune heure.
import { departsDansLaPeriode, type Depuis } from './departs.ts';
import { minutesDansPlage, plageActive, plageLisible } from './plage.ts';
import type { ProgrammeSolem, RefProgramme, Solem } from './solem.ts';

/** Ce que l'enchaînement a fait d'un programme de `ordre`. */
export type StatutEnchaine =
  /** Heures calculées. */
  | 'enchaine'
  /** Aucun départ dans la période (ou aucune heure déclarée) : sauté. */
  | 'sans_depart'
  /** Toutes ses durées valent 0 : n'arrose pas, sauté. */
  | 'a_zero'
  /** Arrose avec une durée inconnue : la chaîne s'arrête avant lui ; il garde ses heures. */
  | 'arret'
  /** Après un arrêt : garde ses heures. */
  | 'apres_arret';

export type ProgrammeEnchaine = {
  interrupteur: string;
  programme: string;
  statut: StatutEnchaine;
  /** Durée d'un départ (min) : somme des durées des stations ; `null` si inconnue ou non calculée. */
  duree_min: number | null;
  /** Heures de départ calculées (une par vague où il arrose) ; vide si non enchaîné. */
  departs: string[];
  /** Heures de fin correspondantes. */
  fins: string[];
  /** Pourquoi il n'est pas enchaîné (`null` si enchaîné). */
  motif: string | null;
};

export type EnchainementPlan = {
  marge_min: number;
  heure_limite: string | null;
  /** Heure de départ de chaque vague. */
  vagues: string[];
  /** Pourquoi aucune heure n'est proposée (`null` : heures proposées, ou rien à enchaîner). */
  refus: string | null;
  /**
   * Plage où un changement d'heures pourrait faire arroser deux fois le même jour (de la plus tôt des heures, anciennes
   * déclarées ou nouvelles, moins `AVANCE_PLAGE_MIN`, à la plus tardive des fins). HA n'envoie les heures que hors de cette plage. `null` : aucune heure.
   */
  fenetre: { debut: string; fin: string } | null;
  /** Une ligne courte pour la notification. */
  ligne: string;
  programmes: ProgrammeEnchaine[];
};

/** `09:05` → 545. */
export function minutes(h: string): number {
  return Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
}
/** 545 → `09:05` (seulement pour moins de 24 h). */
export function heure(m: number): string {
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/**
 * Relecture du lot 26 : la plage commence ce nombre de minutes avant la première heure. L'envoi après « Valider » peut
 * durer plusieurs minutes (sauvegarde, puis jusqu'à 2 min par programme) : il doit finir avant le premier départ.
 */
export const AVANCE_PLAGE_MIN = 15;

const memeProgramme = (a: RefProgramme, b: RefProgramme) => a.interrupteur === b.interrupteur && a.programme === b.programme;

/** `switch.exemple_nord_arrosage_active` → « Exemple Nord » (le programme en plus si le programmateur en a plusieurs dans la chaîne). */
function nomCourt(r: RefProgramme, tous: RefProgramme[]): string {
  const mots = r.interrupteur.replace(/^switch\./, '').replace(/_arrosage_active$/, '').split('_').filter(Boolean);
  const nom = mots.map((m) => m.charAt(0).toUpperCase() + m.slice(1)).join(' ');
  return tous.filter((x) => x.interrupteur === r.interrupteur).length > 1 ? `${nom} « ${r.programme} »` : nom;
}

export type EntreeEnchainement = {
  solem: Solem;
  /** Durées proposées par programme (forme de `set_program_schedule`). */
  envois: Array<RefProgramme & { durations: Record<string, number> }>;
  jours: string[];
  depuis: Depuis | null;
  /** Lot 27b (jours choisis par le pont) : une durée inconnue et aucune heure n'est proposée pour toute la chaîne (PROPOSITION-7 § 4.3). */
  toutOuRien?: boolean;
};

export type ResultatEnchainement = {
  plan: EnchainementPlan | null;
  /** Clé `interrupteur|programme` → heures de départ à envoyer (absent : rien à changer). */
  startTimes: Map<string, string[]>;
  alertes: string[];
};

export const cleProgramme = (r: RefProgramme) => `${r.interrupteur}|${r.programme}`;

export function enchainer(e: EntreeEnchainement): ResultatEnchainement {
  const reglages = e.solem.enchainement;
  const startTimes = new Map<string, string[]>();
  const alertes: string[] = [];
  if (!reglages) return { plan: null, startTimes, alertes };
  const trouver = (r: RefProgramme): ProgrammeSolem => e.solem.programmes.find((p) => memeProgramme(p, r))!;
  const vagues = reglages.debut ?? trouver(reglages.ordre[0]!).departs.heures;
  const marge = reglages.marge_min;
  // Prochain départ libre de chaque vague (en minutes depuis minuit ; peut dépasser 24 h, refusé plus bas).
  const curseur = vagues.map(minutes);
  const finVague: Array<number | null> = vagues.map(() => null);
  const programmes: ProgrammeEnchaine[] = [];
  let arret: { nom: string; motif: string } | null = null;
  let refus: string | null = null;

  for (const ref of reglages.ordre) {
    const p = trouver(ref);
    const base = { interrupteur: p.interrupteur, programme: p.programme, duree_min: null, departs: [], fins: [] };
    const nom = nomCourt(ref, reglages.ordre);
    if (arret) {
      programmes.push({ ...base, statut: 'apres_arret', motif: `chaîne arrêtée avant ${arret.nom}` });
      continue;
    }
    const n = p.departs.heures.length ? departsDansLaPeriode(p.departs, e.jours, e.depuis) : 0;
    if (n === 0) {
      programmes.push({ ...base, statut: 'sans_depart', motif: 'aucun départ dans la période' });
      continue;
    }
    const envoi = e.envois.find((x) => memeProgramme(x, p));
    const inconnues = n === null ? [] : p.stations.filter((s) => envoi?.durations[String(s.station)] === undefined).map((s) => s.station);
    if (n === null || inconnues.length) {
      const motif = n === null
        ? "jours d'arrosage inconnus"
        : `durée inconnue pour ${inconnues.length > 1 ? 'les stations' : 'la station'} ${inconnues.join(', ')} (pas de proposition : Solem garde l'ancienne)`;
      arret = { nom, motif };
      programmes.push({ ...base, statut: 'arret', motif });
      if (e.toutOuRien) {
        refus ??= `${nom} n'est pas proposé (${motif}), il garde ses anciens jours et heures`;
        continue;
      }
      const declarees = p.departs.heures.join(', ');
      alertes.push(`Enchaînement arrêté avant ${nom} : ${motif}. ${nom} et les suivants gardent leurs heures${declarees ? ` (${nom} déclaré à ${declarees})` : ''} : vérifier qu'elles ne tombent pas pendant la chaîne.`);
      continue;
    }
    const duree = p.stations.reduce((s, st) => s + envoi!.durations[String(st.station)]!, 0);
    if (duree === 0) {
      programmes.push({ ...base, duree_min: 0, statut: 'a_zero', motif: 'toutes ses durées valent 0' });
      continue;
    }
    if (p.departs.heures.length > vagues.length) {
      refus ??= `${nom} a ${p.departs.heures.length} départs par jour, la chaîne ${vagues.length} vague${vagues.length > 1 ? 's' : ''} (« debut »)`;
    }
    const departs: number[] = [];
    const fins: number[] = [];
    // Une heure de départ par vague, dans l'ordre : sa 1ʳᵉ heure dans la 1ʳᵉ vague, etc. (Q-GE6).
    for (let k = 0; k < Math.min(p.departs.heures.length, vagues.length); k++) {
      departs.push(curseur[k]!);
      fins.push(curseur[k]! + duree);
      finVague[k] = curseur[k]! + duree;
      curseur[k] = curseur[k]! + duree + marge;
    }
    programmes.push({ ...base, duree_min: duree, statut: 'enchaine', motif: null, departs: departs.map((m) => heure(m % 1440)), fins: fins.map((m) => heure(m % 1440)) });
    startTimes.set(cleProgramme(p), departs.map((m) => heure(m % 1440)));
  }

  // Contrôles de la chaîne entière : minuit, heure limite, plage interdite (lot 29, déjà vue au choix des jours), une vague qui déborde sur la suivante.
  const plage = plageActive(e.solem);
  for (let k = 0; k < vagues.length && !refus; k++) {
    const fin = finVague[k];
    if (fin === null || fin === undefined) continue;
    const quoi = k === 0 ? 'la chaîne' : `la vague de ${vagues[k]}`;
    if (fin >= 24 * 60) refus = `${quoi} finirait après minuit (départ ${vagues[k]}, ${fin - minutes(vagues[k]!)} min en tout)`;
    else if (reglages.heure_limite && fin > minutes(reglages.heure_limite)) refus = `${quoi} finirait à ${heure(fin)}, après l'heure limite ${reglages.heure_limite}`;
    else if (minutesDansPlage(plage, minutes(vagues[k]!), fin) > 0) refus = `${quoi} (${vagues[k]} → ${heure(fin)}) toucherait la plage interdite (${plageLisible(plage!)})`;
    else if (k + 1 < vagues.length && fin + marge > minutes(vagues[k + 1]!)) refus = `la vague de ${vagues[k]} finirait à ${heure(fin)}, trop tard pour celle de ${vagues[k + 1]} (marge ${marge} min)`;
  }

  const enchaines = programmes.filter((p) => p.statut === 'enchaine');
  let fenetre: EnchainementPlan['fenetre'] = null;
  let ligne: string;
  if (refus) {
    startTimes.clear();
    for (const p of enchaines) Object.assign(p, { departs: [], fins: [] });
    alertes.push(`Heures de départ non proposées (enchaînement) : ${refus}. Solem garde ses heures.`);
    ligne = `Heures inchangées : ${refus}`;
  } else if (!enchaines.length) {
    ligne = 'Heures inchangées : aucun programme à enchaîner';
  } else {
    // La plage à éviter pour envoyer : anciennes heures déclarées et nouvelles heures des programmes déplacés.
    const debuts = enchaines.flatMap((p) => [...p.departs, ...trouver(p).departs.heures]).map(minutes);
    const finsTout = finVague.filter((f): f is number => f !== null);
    const declarees = enchaines.flatMap((p) => trouver(p).departs.heures).map(minutes);
    fenetre = { debut: heure(Math.max(0, Math.min(...debuts) - AVANCE_PLAGE_MIN)), fin: heure(Math.max(...finsTout, ...declarees)) };
    const fin = finsTout.length === 1 ? `fin ${heure(finsTout[0]!)}` : `fins ${finsTout.map(heure).join(' et ')}`;
    ligne = `Heures : ${enchaines.map((p) => `${nomCourt(p, reglages.ordre)} ${p.departs.join(' et ')}`).join(', ')} → ${fin}`;
    if (arret) ligne += ` ; ${arret.nom} et suivants inchangés`;
    // Un programme exclu (verger de nuit…) qui part pendant la chaîne : dit, pas corrigé.
    for (const r of reglages.exclus) {
      const x = trouver(r);
      for (const h of x.departs.heures) {
        const m = minutes(h);
        const dedans = vagues.some((v, k) => finVague[k] !== null && m >= minutes(v) && m < finVague[k]!);
        if (dedans) alertes.push(`${r.interrupteur} « ${r.programme} » (exclu de l'enchaînement) part à ${h}, pendant la chaîne : deux programmes en même temps sur la pompe.`);
      }
    }
  }

  return {
    plan: { marge_min: marge, heure_limite: reglages.heure_limite, vagues, refus, fenetre, ligne, programmes },
    startTimes,
    alertes,
  };
}
