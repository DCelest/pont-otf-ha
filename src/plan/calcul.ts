// Plan de la semaine (docs/PROPOSITION-6.md § 3 et § 4.3 ; lot 19, GB et GD). Version 2 avec le bilan du sol
// (lot 24, session 7, `methode: bilan`) quand le bilan est donné ; sinon version 1 (`methode: brut`).
// Calculé le dimanche vers 18 h pour le lundi → dimanche suivants, et le mercredi vers 7 h pour les jours
// restants (mercredi → dimanche), comparé au plan du dimanche (FB). Lot 25 : un recalcul demandé un autre jour
// (lundi, mardi, jeudi, vendredi, samedi) porte sur les jours restants de la semaine en cours (type `recalcul`).
// Fonction pure : rien n'est lu, envoyé ni commandé.
import type { ResultatKc, VanneZones, Zones } from '../kc/calcul.ts';
import type { Meteo } from '../meteo/client.ts';
import { addDaysToDateKey } from '../repris/dates.ts';
import { BESOIN_NUL_MM, besoinBrut, dureeParDepart, ecartDepasse, ET0_MAX_MM, ET0_MIN_MM, ETM_ALERTE_MM, etmDuJour, pluieUtilePrevue, type RaisonJour } from './besoin.ts';
import { arroseLe, departsDansLaPeriode, heuresRestantes, jourSemaine, type Depuis, type JourSemaine } from './departs.ts';
import { arrosagesProposes, besoinBilan, manqueDeDepart, solDuBilan, verifier, type Depart, type JourProjete } from './bilan-v2.ts';
import { jeuDuSol, type BilanSol, type BilanVanne } from '../sol/calcul.ts';
import { capteurProgrammation, type ProgrammeSolem, type Solem } from './solem.ts';
import { KC_MAX_PART_MIN_PCT_DEFAUT, kcMaxAssoiffe, kcMaxDePeriode, intensiteDuKcMax, kcRetenu, partDuKcMax, partRecue, type KcMax, type PartKcMax } from './kc-max.ts';
import { codesJours, joursLisibles, trierJours, type JoursStation } from './frequence.ts';
import { choisirJours, type EtatProgramme, type ProgrammePont, type ResultatChoix } from './jours-pont.ts';
import { cleProgramme, enchainer, heure as heureLisible, minutes, type EnchainementPlan } from './enchainement.ts';
import { arrosagesDeNuit, chaineNuitPlan, choisirNuits, joursSolem, nuitDeChangementHeure, nuitsInterdites, nuitsLisibles, type ChaineNuitPlan, type ResultatNuits } from './nuit.ts';
import type { ReglageEffectif } from '../reglages/memoire.ts';
import { plageActive } from './plage.ts';
import { melangeLisible, type MelangeLevee } from '../kc/melange.ts';
import { semisLisible, type SemisVanne } from '../kc/semis.ts';
import { intensiteDeCeJour, lignesConnues } from '../zones/intensite.ts';
import type { ArrosageDuJour } from '../repris/moteur/moteur-hydrique.mjs';

/**
 * `dimanche` : la semaine suivante (lundi → dimanche). `mercredi` : du mercredi au dimanche, comparé au plan du
 * dimanche. `recalcul` (lot 25) : demandé un autre jour, les jours restants de la semaine en cours jusqu'au dimanche.
 */
export type TypePlan = 'dimanche' | 'mercredi' | 'recalcul';

/** Qui a demandé le calcul (lot 25) : le rendez-vous de la boucle, le bouton de HA, ou `npm run plan`. */
export type OrigineCalcul = 'rendez_vous' | 'bouton' | 'commande';

/** Lot 25 : le type d'un calcul fait ce jour-là (`AAAA-MM-JJ`) : dimanche, mercredi, sinon recalcul de la semaine en cours. */
export function typeDuJour(date: string): TypePlan {
  const jour = new Date(`${date}T12:00:00Z`).getUTCDay();
  return jour === 0 ? 'dimanche' : jour === 3 ? 'mercredi' : 'recalcul';
}

/** Version 2 : jours projetés sans arrosage au plus entre le bilan et la période (le dimanche du calcul de 18 h). */
export const ECART_MAX_JOURS = 1;

export type RaisonSansProposition =
  | RaisonJour
  | 'absente_de_solem'
  | 'programme_sans_depart'
  | 'jours_de_depart_inconnus'
  | 'aucun_depart_dans_la_periode'
  | 'intensite_inconnue'
  /** Version 2 : manque de départ inconnu (bilan inconnu, en erreur ou absent) ; le besoin version 1 est donné pour information. */
  | 'manque_inconnu'
  /** Lot 27b (jours choisis par le pont) : système sans réglage de fréquence dans solem.yaml. */
  | 'frequence_inconnue'
  /** Lot 27b : une autre station de ce programme est inconnue ; complet ou rien. */
  | 'programme_incomplet'
  /** Lot 27b : programme exclu de la chaîne, jamais touché. */
  | 'exclu_de_la_chaine'
  /** Lot 27b : la chaîne ne tient pas dans la journée (lot 27c : ou dans la nuit). */
  | 'chaine_trop_longue'
  /** Lot 27c : un autre verger de la chaîne de nuit est inconnu ; chaîne complète ou rien. */
  | 'chaine_de_nuit_incomplete'
  /** Lot 27c : verger sans `surface_lignes_m2` dans zones.yaml : durée impossible à calculer. */
  | 'surface_des_lignes_inconnue'
  | 'plan_en_erreur';

export type JourPlan = {
  date: string;
  et0_mm: number | null;
  kc: number | null;
  /** 0.16.0 : la culture au Kc le plus haut ce jour ; `null` inconnue ; absent : verger, ou plan d'avant. */
  kc_max?: KcMax | null;
  k_abri: number;
  aucune_culture: boolean;
  etm_mm: number | null;
  /** Pluie prévue brute (`null` sous serre : elle n'est pas lue). */
  pluie_mm: number | null;
  pluie_utile_mm: number | null;
  systeme: string;
  /** Lot 28 : comptée dans le système des semis directs ce jour ; absent : non. */
  semis_direct?: SemisVanne;
  /** Suite du lot 29 : intensité de calcul du jour, et celle de la planche la plus arrosée (absentes : plan d'avant). */
  intensite_mm_h?: number | null;
  intensite_max_mm_h?: number | null;
  melange?: MelangeLevee;
};

export type VannePlan = {
  vanne: string;
  type: VanneZones['type'];
  situation: 'proposee' | 'observation' | 'sans_proposition';
  /** Besoin des jours visés (mm sur la surface cultivée) ; `null` si un jour est inconnu. */
  besoin_mm: number | null;
  /** Durée proposée par départ (min) ; `null` sans proposition ou en observation. */
  duree_min: number | null;
  raison: RaisonSansProposition | null;
  programme: string | null;
  interrupteur: string | null;
  station: number | null;
  systeme: string | null;
  intensite_mm_h: number | null;
  departs: number | null;
  non_couvert_mm: number | null;
  /** Mercredi : besoin des mêmes jours d'après le plan du dimanche, et l'écart dépasse-t-il les seuils. */
  besoin_dimanche_mm: number | null;
  depasse: boolean | null;
  jours: JourPlan[];
  /** Lot 24 : méthode du besoin de cette vanne. */
  methode: 'brut' | 'bilan';
  /** Besoin version 1 (sans bilan), toujours calculé : pour comparer, ou pour information sans manque connu. */
  besoin_brut_mm: number | null;
  /** Version 2 : manque au soir de la veille du premier jour visé (mm) et remplissage (%) ; `null` : inconnu. */
  manque_depart_mm: number | null;
  remplissage_depart_pct: number | null;
  /** Pourquoi le manque de départ est inconnu. */
  raison_manque: string | null;
  /** Lot 27c-bis : eau déjà coulée le jour du calcul (mm), ôtée du manque de départ ; absent : pas lue. */
  eau_du_jour_mm?: number | null;
  ru_mm: number | null;
  /** 0.16.0 : d'où vient la réserve ; absent : inconnu. */
  ru_source?: string;
  raw_mm: number | null;
  cible_mm: number | null;
  /** Vérification par `suivre()` avec les arrosages proposés (vanne proposée seulement). */
  manque_prevu_mm: Array<number | null> | null;
  manque_max_prevu_mm: number | null;
  jours_au_dela_raw: string[] | null;
  drainage_prevu_mm: number | null;
  /** Le manque prévu dépasse la RAW au moins un jour : alerte « plan juste » (le plan ne change pas tout seul). */
  plan_juste: boolean | null;
  /** Lot 27b : durée max d'un arrosage (min) et si le sol la limite ; absent si les jours sont déclarés. */
  plafond_min?: number | null;
  plafond_du_sol?: boolean | null;
  /** Lot 27b : jours demandés par chaque règle (dose, sol, écart) pour cette station. */
  frequence?: JoursStation | null;
  /** Lot 27c, verger : surface des lignes d'arbres (m²) à laquelle se rapportent le besoin et l'intensité. */
  surface_lignes_m2?: number;
  /** Lot 28 : pourquoi la station est comptée dans le système des semis directs ; absent : non. */
  semis_direct?: SemisVanne;
  /** Suite du lot 29 : station en partie en levée, comment sa durée est calculée ; absent : non. */
  melange?: MelangeLevee;
  /** 0.16.0 : Kc moyen retenu sur la période, culture au Kc le plus haut, et ce qu'elle reçoit (vanne proposée). Absents : verger, ou plan d'avant. */
  kc_retenu?: number | null;
  kc_max?: KcMax | null;
  part_kc_max?: PartKcMax | null;
};

export type Envoi = {
  interrupteur: string;
  programme: string;
  /** Forme attendue par `solem_irrigation.set_program_schedule` : numéro de station → minutes. */
  durations: Record<string, number>;
  /** Besoin de la période par station (mm), mêmes clés que `durations` : il justifie la durée (lot 21, IA). */
  besoins_mm: Record<string, number>;
  /** Version 2 (lot 24) : remplissage du sol au départ par station (%), mêmes clés ; vide en version 1. */
  remplissages_pct: Record<string, number>;
  /** Version 2 : manque de départ par station (mm), mêmes clés ; vide en version 1. */
  manques_mm: Record<string, number>;
  /**
   * Lot 26 (GE) : heures de départ calculées par l'enchaînement des programmateurs (une par vague) ; vide : HA ne
   * change pas les heures de ce programme.
   */
  start_times: string[];
  /**
   * Lot 27b, seulement si le pont choisit les jours : du lundi au dimanche ; vide : jours de Solem inchangés (0 min partout).
   * Chaîne de nuit (lot 27c) : les SOIRS ; seuls `weekdays` et `start_times` vont dans Solem.
   */
  jours?: JourSemaine[];
  /** Lots 27c et 27d, jours choisis par le pont : la chaîne du programme (elle part entière ou pas du tout). */
  chaine?: 'jour' | 'nuit';
  /** Lot 27d : toutes les stations du programme (solem.yaml). HA n'envoie que si chacune a sa durée. */
  stations?: number[];
  /** Lot 27d : le capteur de programmation à relire avant et après l'envoi ; `null` : pas déductible, HA n'envoie pas. */
  capteur?: string | null;
  /** Lot 27d : les programmes de ce programmateur connus du pont. HA n'envoie pas si un autre y est actif. */
  programmes_connus?: string[];
  /** Lot 27d : le premier jour (nuit : le premier soir) où ce plan compte arroser. HA n'envoie pas si un jour d'avant changerait. */
  premier_jour?: string;
  /** Les mêmes (après minuit : le lendemain du soir), forme attendue par `set_program_schedule` (`mon` … `sun`). */
  weekdays?: string[];
  /** « lun, jeu, sam », pour la notification. */
  jours_texte?: string;
  /** Pourquoi ce nombre de jours. */
  pourquoi_jours?: string | null;
};

/** Météo de la période visée (lot 21, IA), en plein air ; `null` si un seul jour est inconnu. */
export type MeteoPlan = {
  /** ET0 cumulée (mm). */
  et0_mm: number | null;
  /** Pluie prévue cumulée (mm). */
  pluie_mm: number | null;
  /** Part de cette pluie comptée dans le besoin du plein champ (mm) ; sous serre, elle ne compte pas. */
  pluie_utile_mm: number | null;
};

export type PlanSemaine = {
  type: TypePlan;
  /** Lundi de la semaine visée. */
  semaine: string;
  debut: string;
  fin: string;
  calcule_le: string;
  /** Jour du calcul (`AAAA-MM-JJ`, heure de Paris ; en dev, `--date`). */
  date_du_calcul: string;
  methode: 'brut' | 'bilan';
  source_meteo: string | null;
  source_otf: string | null;
  environnement: string;
  /** Nombre de stations proposées (état du capteur) ; `null` si le plan est en erreur. */
  stations: number | null;
  /** `null` si le plan est en erreur. */
  meteo: MeteoPlan | null;
  envois: Envoi[];
  observation: Array<{ vanne: string; besoin_mm: number | null }>;
  sans_proposition: Array<{ vanne: string; raison: RaisonSansProposition }>;
  alertes: string[];
  resume: string;
  /** Dimanche : au moins un envoi. Mercredi : au moins une vanne proposée dont l'écart dépasse les seuils. */
  a_proposer: boolean;
  /** Mercredi : le plan du dimanche comparé (`null` s'il manque). */
  reference: { calcule_le: string } | null;
  erreur: string | null;
  /** Lot 25 : qui a demandé ce calcul (`null` : plan d'avant la 0.4.1). */
  origine: OrigineCalcul | null;
  /**
   * Lot 25 : le dernier recalcul (bouton ou `npm run plan`) n'a rien proposé ; ce plan valide est gardé à sa place.
   * Absent sinon.
   */
  recalcul_sans_proposition?: RecalculRefuse | null;
  /** Lot 26 : l'enchaînement des programmateurs (`null` : pas réglé dans solem.yaml, ou plan d'avant la 0.5.0). */
  enchainement?: EnchainementPlan | null;
  /** Lot 27b : `pont` : le pont a choisi les jours ; ce plan est publié à part (`envois_pont`), que seul un package à partir du lot 27d envoie. */
  choix_jours?: 'declare' | 'pont';
  /** Lot 27c : la chaîne de nuit des vergers (absente : pas réglée). */
  chaine_nuit?: ChaineNuitPlan;
  /**
   * Lot 28 : les jours (chaîne de nuit : les soirs) choisis depuis le début de la semaine, ce plan compris, et si un jour a
   * déjà été ajouté. Gardé dans donnees/ (pas publié) : un recalcul écrase le précédent, pas ce qu'il savait.
   */
  jours_semaine?: Array<{ interrupteur: string; programme: string } & JoursGardes>;
  /** Lot 29 : ce que le pont interdisait au moment du calcul, en clair. HA n'envoie pas ce plan si le texte a changé. */
  interdictions?: string | null;
  /** Lot 29 : réglages changés depuis le plan d'avant (« Heure limite du jour : 20:00 → 19:00 »). */
  reglages_changes?: string[];
  /** Lot 29 : les réglages de ce plan, gardés dans donnees/ (pas publiés) pour la comparaison suivante. */
  reglages?: ReglageEffectif[];
  vannes: VannePlan[];
};

export type RecalculRefuse = { calcule_le: string; type: TypePlan; debut: string; fin: string; origine: OrigineCalcul | null; motif: string; /** Lot 29 : alertes de ce calcul à dire quand même. */ alertes?: string[] };

/** Le lundi de la semaine d'une date (lundi → dimanche). */
export function lundiDe(date: string): string {
  const jour = new Date(`${date}T12:00:00Z`).getUTCDay();
  return addDaysToDateKey(date, -((jour + 6) % 7));
}

/**
 * Les jours visés : dimanche → toute la semaine suivante ; mercredi et recalcul → du jour du calcul au dimanche de la
 * semaine en cours, ou du lendemain avec `depuisDemain` (départs du jour tous passés ; jamais au-delà du dimanche).
 */
export function joursVises(type: TypePlan, date: string, depuisDemain = false): { semaine: string; jours: string[] } {
  const lundi = lundiDe(date);
  const semaine = type === 'dimanche' ? addDaysToDateKey(lundi, 7) : lundi;
  const fin = addDaysToDateKey(semaine, 6);
  const debut = type === 'dimanche' ? semaine : depuisDemain && date < fin ? addDaysToDateKey(date, 1) : date;
  const jours: string[] = [];
  for (let d = debut; d <= fin; d = addDaysToDateKey(d, 1)) jours.push(d);
  return { semaine, jours };
}

/**
 * Lot 25 : un plan du jour même (mercredi, recalcul) commence le lendemain si aucun programme proposable n'a encore
 * un départ aujourd'hui après `heure`. Des jours d'arrosage inconnus comptent comme « peut-être » (jour gardé).
 */
export function departsDuJourPasses(solem: Solem, date: string, heure: string): boolean {
  // Lot 27b : jours choisis par le pont : le jour compte encore si la chaîne n'a pas commencé (jamais un changement au milieu).
  if (solem.choix_jours === 'pont') return heure >= solem.enchainement!.debut![0]!;
  return !solem.programmes.some((p) => !p.observation_seulement && arroseLe(p.departs.jours, date) !== false && heuresRestantes(p.departs, date, { date, heure }).length > 0);
}

/** `switch.exemple_nord_arrosage_active` → « Exemple Nord ». */
export function nomLisible(interrupteur: string): string {
  const mots = interrupteur.replace(/^switch\./, '').replace(/_arrosage_active$/, '').split('_').filter(Boolean);
  return mots.map((m) => m.charAt(0).toUpperCase() + m.slice(1)).join(' ');
}

/** Heure de Paris (« 09:28 »). */
const heureParis = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** 2,7 (une décimale au plus, virgule). */
const mmLisible = (v: number) => String(Math.round(v * 10) / 10).replace('.', ',');

/** Une somme avec un jour inconnu est inconnue, pas plus petite. */
const somme = (valeurs: Array<number | null>) => valeurs.reduce<number | null>((s, v) => (s === null || v === null ? null : s + v), 0);

/** ET0 et pluie des jours visés. Une ET0 hors bornes est inconnue, comme pour les vannes. */
export function meteoDesJours(meteo: Meteo, jours: string[], part_prevue: number): MeteoPlan {
  const pluies = jours.map((d) => meteo.jours[d]?.pluie_mm ?? null);
  return {
    et0_mm: somme(jours.map((d) => {
      const et0 = meteo.jours[d]?.et0_mm ?? null;
      return et0 !== null && et0 >= ET0_MIN_MM && et0 <= ET0_MAX_MM ? et0 : null;
    })),
    pluie_mm: somme(pluies),
    pluie_utile_mm: somme(pluies.map((p) => pluieUtilePrevue(p, part_prevue, false))),
  };
}

export type JoursGardes = { jours: JourSemaine[]; ajoute: boolean };

/**
 * Lot 27b (docs/PROPOSITION-7.md § 4.5) : les jours déjà choisis par le pont pour cette semaine, par programme. Réunion
 * de tous les plans de la semaine : un jour ajouté le mercredi reste le jeudi, jamais un jour n'est retiré.
 * `ajoute` : il y a déjà un jour de plus que dans le premier plan de la semaine (un seul ajout permis).
 */
export function joursDeLaSemaine(plans: PlanSemaine[], semaine: string): Map<string, JoursGardes> {
  const sortie = new Map<string, JoursGardes>();
  for (const p of [...plans].sort((a, b) => Date.parse(a.calcule_le) - Date.parse(b.calcule_le))) {
    if (p.semaine !== semaine || p.erreur !== null || p.choix_jours !== 'pont') continue;
    // Lot 28 : ce que ce plan savait déjà de la semaine (un plan écrasé depuis compris) ; absent avant la 0.9.0.
    const connus = [...(p.jours_semaine ?? []), ...p.envois.map((x) => ({ interrupteur: x.interrupteur, programme: x.programme, jours: x.jours ?? [], ajoute: false }))];
    for (const x of connus) {
      if (!x.jours.length) continue;
      const avant = sortie.get(cleProgramme(x));
      const jours = trierJours([...(avant?.jours ?? []), ...x.jours]);
      sortie.set(cleProgramme(x), { jours, ajoute: x.ajoute || (avant !== undefined && (avant.ajoute || jours.length > avant.jours.length)) });
    }
  }
  return sortie;
}

export type EntreePlan = {
  type: TypePlan;
  date: string;
  calculeLe: Date;
  zones: Zones;
  solem: Solem;
  meteo: Meteo;
  /** Le calcul du Kc d'un jour (étape 4), sur le plan OTF gardé. */
  kcDuJour: (date: string) => ResultatKc;
  /** Mercredi : le plan du dimanche de la même semaine, mêmes sources ; `null` s'il manque. */
  reference?: PlanSemaine | null;
  /**
   * Lot 24 : le bilan du sol du même jour. Donné (même `null` ou en erreur) : version 2, une vanne sans manque connu
   * n'a pas de proposition. Absent : version 1.
   */
  bilan?: BilanSol | null;
  sources: { otf: string; environnement: string };
  /**
   * Lot 25 : heure du calcul (`HH:MM`, Paris ; `24:00` si le jour du calcul est passé). Mercredi et recalcul : les
   * départs du jour déjà passés ne comptent pas. Absente (ou plan du dimanche) : tous comptent.
   */
  heure?: string | null;
  /** Lot 27b, mercredi et recalcul : les autres plans de la même semaine, mêmes sources, pour garder leurs jours. */
  plansDeLaSemaine?: PlanSemaine[];
  /** Lot 29, mercredi : réglages changés depuis le plan du dimanche comparé : le plan corrigé est alors proposé. */
  changesDepuisDimanche?: string[];
};

export function calculerPlan(e: EntreePlan): PlanSemaine {
  const heure = e.type !== 'dimanche' && e.heure ? e.heure : null;
  const { semaine, jours } = joursVises(e.type, e.date, heure !== null && departsDuJourPasses(e.solem, e.date, heure));
  // Le jour du calcul, s'il est visé : seuls ses départs encore à venir comptent.
  const depuis: Depuis | null = heure !== null && jours[0] === e.date ? { date: e.date, heure } : null;
  const alertes: string[] = [];
  const parVanne = new Map<string, { p: ProgrammeSolem; station: number }>();
  for (const p of e.solem.programmes) for (const s of p.stations) parVanne.set(s.vanne, { p, station: s.station });
  const resultats = new Map(jours.map((d) => [d, e.kcDuJour(d)]));
  const part = e.solem.reglages.part_pluie_prevue;
  const seuils = e.solem.reglages.mercredi;
  // Lot 27b : un dimanche en jours « pont » n'est jamais parti vers Solem : sans valeur pour un mercredi en jours déclarés.
  const autreMode = e.reference?.choix_jours === 'pont' && e.solem.choix_jours !== 'pont';
  const reference = e.type === 'mercredi' && e.reference && !autreMode && e.reference.semaine === semaine && e.reference.erreur === null ? e.reference : null;
  if (e.type === 'mercredi' && !reference) alertes.push('Pas de plan du dimanche pour cette semaine : écart non calculé.');

  // Version 2 (lot 24) : le bilan du même jour, sans erreur. Donné mais inutilisable : aucune vanne n'a de manque connu.
  const v2 = e.bilan !== undefined;
  const bilanOk = e.bilan && e.bilan.erreur === null && e.bilan.date_du_calcul === e.date ? e.bilan : null;
  const jeu = v2 ? jeuDuSol(part) : null;
  const bilanDe = (entite: string) => {
    const b = bilanOk?.vannes.find((x) => x.vanne === entite);
    return b && b.erreur === null ? b : null;
  };
  const raisonBilan = (entite: string): string => {
    if (!e.bilan) return 'bilan du sol non calculé';
    if (e.bilan.erreur) return `bilan du sol en erreur : ${e.bilan.erreur}`;
    if (e.bilan.date_du_calcul !== e.date) return `bilan du sol d'un autre jour (${e.bilan.date_du_calcul})`;
    const b = e.bilan.vannes.find((x) => x.vanne === entite);
    if (!b) return 'vanne absente du bilan du sol';
    if (b.erreur) return `bilan de la vanne en erreur : ${b.erreur}`;
    const r = b.raison_inconnu;
    return r ? `manque inconnu : ${r.texte}${r.date ? ` le ${r.date}` : ''}${r.detail ? ` (${r.detail})` : ''}` : 'manque du sol inconnu';
  };
  /**
   * Les jours entre le soir du bilan et le premier jour visé (le dimanche du calcul de 18 h ; aucun le mercredi),
   * projetés avec l'eau déjà coulée ce jour-là. Le suivi qui commence aujourd'hui part du matin du jour du calcul. `null` : impossible.
   */
  const ecartDe = (v: VanneZones, b: BilanVanne): JourProjete[] | null => {
    if (b.soir_du === null || !jours.length) return null;
    const debut = b.soir_du === e.date ? e.date : addDaysToDateKey(b.soir_du, 1);
    if (debut > jours[0]!) return null;
    const sortie: JourProjete[] = [];
    for (let d = debut; d < jours[0]!; d = addDaysToDateKey(d, 1)) {
      let vj: ResultatKc['vannes'][number] | undefined;
      try {
        vj = e.kcDuJour(d).vannes.find((x) => x.entite === v.entite);
      } catch {
        vj = undefined;
      }
      const m = e.meteo.jours[d];
      const { etm_mm } = etmDuJour({ et0_mm: m?.et0_mm ?? null, k_abri: vj?.kAbri ?? 1, kc: vj?.kc ?? null, aucune_culture: vj?.aucuneCulture ?? false });
      sortie.push({ date: d, etm_mm: vj ? etm_mm : null, pluie_mm: m?.pluie_mm ?? null, abri: v.type === 'serre' });
    }
    return sortie;
  };

  const pontChoisit = e.solem.choix_jours === 'pont';
  /** Vanne d'un programme de la chaîne de nuit : la surface des lignes d'arbres y est exigée (pas dans la chaîne de jour). */
  const deLaNuit = (entite: string) => {
    const p = parVanne.get(entite)?.p;
    return pontChoisit && p !== undefined && (e.solem.enchainement!.nuit?.ordre ?? []).some((r) => cleProgramme(r) === cleProgramme(p));
  };
  // Mercredi : vannes proposées maintenant mais pas dans le plan du dimanche (lot 25, ND).
  const nouvelles: string[] = [];
  const deplacees: string[] = [];
  const preparations = e.zones.vannes.map((v) => {
    let raisonJour: RaisonJour | null = null;
    const js = jours.map((d): JourPlan => {
      const vj = resultats.get(d)?.vannes.find((x) => x.entite === v.entite);
      const m = e.meteo.jours[d];
      const sousAbri = v.type === 'serre';
      const kc = vj?.kc ?? null;
      const aucune = vj?.aucuneCulture ?? false;
      const kAbri = vj?.kAbri ?? 1;
      const { etm_mm, raison } = etmDuJour({ et0_mm: m?.et0_mm ?? null, k_abri: kAbri, kc, aucune_culture: aucune });
      const pluie = sousAbri ? null : (m?.pluie_mm ?? null);
      // Sans culture certaine ce jour (ETM 0), la pluie ne change rien : une pluie inconnue ne bloque pas le 0.
      const pluieUtile = aucune ? 0 : pluieUtilePrevue(pluie, part, sousAbri);
      raisonJour ??= raison ?? (pluieUtile === null ? 'pluie_inconnue' : null);
      if (etm_mm !== null && etm_mm > ETM_ALERTE_MM) alertes.push(`${v.entite} : ETM de ${etm_mm.toFixed(1)} mm le ${d} (au-delà de ${ETM_ALERTE_MM} mm/j).`);
      const max = vj?.cultureKcMax;
      return { date: d, et0_mm: m?.et0_mm ?? null, kc, ...(v.type === 'verger' ? {} : { kc_max: max ? { culture: max.culture, kc: max.kc, ...(vj!.intensiteKcMaxMmH === undefined ? {} : { intensite_mm_h: vj!.intensiteKcMaxMmH }) } : null }), k_abri: kAbri, aucune_culture: aucune, etm_mm, pluie_mm: pluie, pluie_utile_mm: pluieUtile, systeme: vj?.systeme ?? v.systeme, ...(vj?.semisDirect ? { semis_direct: vj.semisDirect } : {}),
        intensite_mm_h: intensiteDeCeJour(v, vj, e.zones.systemes), intensite_max_mm_h: vj?.intensiteMaxMmH ?? null, ...(vj?.melange ? { melange: vj.melange } : {}) };
    });
    const besoinV1 = besoinBrut(js);
    const aucuneCulture = js.every((j) => j.aucune_culture);
    // Version 2 (lot 24) : le manque de départ, puis le besoin pour revenir à la cible le dernier soir.
    const bv = v2 ? bilanDe(v.entite) : null;
    const sol = bv ? solDuBilan(bv) : null;
    const ecart = bv ? ecartDe(v, bv) : null;
    let depart: Depart | null = null;
    // Lot 27c-bis : l'eau coulée depuis minuit le jour du calcul (une nuit qui finit le matin, un arrosage à la main) n'est
    // pas dans le bilan, arrêté à la veille au soir. Pas connue : le manque de départ non plus, jamais 0.
    const eau = bv?.eau_du_jour ?? null;
    const coules: ArrosageDuJour[] = (eau?.ouvertures ?? []).map((o) => ({ ...o, nature: 'realise' as const }));
    if (v2) {
      if (!bv || bv.manque_mm === null || !sol || !ecart) depart = { dr_mm: null, remplissage_pct: null, raison: raisonBilan(v.entite) };
      // Relecture du lot 24 : plus d'un jour projeté sans arrosage surestimerait beaucoup le manque : pas de
      // proposition, plutôt qu'un besoin deviné. Depuis le lot 25, un recalcul en semaine vise la semaine en cours
      // (au plus 1 jour d'écart) ; ce cas reste pour un bilan d'un autre jour ou une date de dev.
      else if (ecart.length > ECART_MAX_JOURS) depart = { dr_mm: null, remplissage_pct: null, raison: `${ecart.length} jours sans arrosage connu avant la période (bilan trop ancien pour cette période)` };
      else if (eau && eau.mm === null) depart = { dr_mm: null, remplissage_pct: null, raison: `arrosage du jour inconnu (${eau.raison ?? 'pas lu'})` };
      else {
        try {
          depart = manqueDeDepart(bv.manque_mm, sol, ecart, jeu!, coules);
          // La période commence le jour du calcul : son eau est ôtée ici ; sinon elle vient d'être projetée avec l'écart.
          if (!ecart.length && eau?.mm && depart.dr_mm !== null) {
            const dr_mm = Math.max(0, depart.dr_mm - eau.mm);
            depart = { dr_mm, remplissage_pct: 100 * (1 - dr_mm / sol.ru_mm), raison: null };
          }
        } catch (err) {
          depart = { dr_mm: null, remplissage_pct: null, raison: `projection refusée par le moteur (${err instanceof Error ? err.message : 'erreur inconnue'})` };
        }
      }
    }
    let besoin = besoinV1;
    if (v2) {
      // « Aucune culture » certain toute la période : 0, quel que soit le sol (comme en version 1).
      if (aucuneCulture) besoin = besoinV1;
      else besoin = depart!.dr_mm === null || sol === null ? null : besoinBilan(depart!.dr_mm, sol.cible_mm, js);
    }
    const systemes = [...new Set(js.map((j) => j.systeme))];
    // Le premier jour fait la semaine. Une levée dans la semaine : le jour le plus intense, pour que la durée ne noie jamais un semis.
    const cultives = js.filter((j) => !j.aucune_culture);
    const force = (j: JourPlan) => j.intensite_mm_h ?? Infinity;
    const levee = cultives.some((j) => j.semis_direct);
    const retenu = levee ? cultives.reduce((a, b) => (force(b) > force(a) ? b : a)) : js[0];
    if (systemes.length > 1) alertes.push(`${v.entite} : système d'arrosage qui change dans la semaine (${systemes.join(', ')}) ; ${levee ? 'le plus intense est retenu, à cause des semis' : 'le premier est retenu'}.`);
    const systeme = retenu?.systeme ?? v.systeme;
    // Lot 27c : verger ramené à ses lignes d'arbres (même eau, moins de surface).
    const intensite = retenu ? retenu.intensite_mm_h ?? null : intensiteDeCeJour(v, undefined, e.zones.systemes);
    // Lot 28 : dit quand c'est le système retenu ; l'intensité et le plafond suivent `systeme`.
    const semis = retenu?.semis_direct;
    const melange = intensite === null ? undefined : retenu?.melange;
    if (semis && !aucuneCulture) alertes.push(`Pour information : ${v.entite} calculée en ${systeme} (${semisLisible(semis)}) : ${melange ? melangeLisible(melange, intensite!) : intensite === null ? 'intensité inconnue' : `${mmLisible(intensite)} mm/h`}.`);
    const lien = parVanne.get(v.entite);
    const base: VannePlan = {
      vanne: v.entite, type: v.type, situation: 'sans_proposition', besoin_mm: besoin, duree_min: null, raison: null,
      programme: lien?.p.programme ?? null, interrupteur: lien?.p.interrupteur ?? null, station: lien?.station ?? null,
      systeme, intensite_mm_h: intensite, departs: null, non_couvert_mm: null, besoin_dimanche_mm: null, depasse: null, jours: js,
      methode: v2 ? 'bilan' : 'brut', besoin_brut_mm: besoinV1,
      manque_depart_mm: depart?.dr_mm ?? null, remplissage_depart_pct: depart?.remplissage_pct ?? null, raison_manque: depart?.raison ?? null,
      ...(sol && bv?.ru_source ? { ru_source: bv.ru_source } : {}),
      ru_mm: sol?.ru_mm ?? null, raw_mm: sol?.raw_mm ?? null, cible_mm: sol?.cible_mm ?? null,
      manque_prevu_mm: null, manque_max_prevu_mm: null, jours_au_dela_raw: null, drainage_prevu_mm: null, plan_juste: null,
      kc_retenu: kcRetenu(js), ...(v.type === 'verger' ? {} : { kc_max: kcMaxDePeriode(js) }),
      ...(eau ? { eau_du_jour_mm: eau.mm } : {}),
      ...(semis ? { semis_direct: semis } : {}),
      ...(melange ? { melange } : {}),
      ...(lignesConnues(v) ? { surface_lignes_m2: v.surface_lignes_m2! } : {}),
    };
    // Raison d'un besoin inconnu : un jour de la période inconnu d'abord, sinon le manque de départ (version 2).
    const raisonBesoin = (): RaisonSansProposition => (besoinV1 === null ? (raisonJour ?? 'kc_inconnu') : 'manque_inconnu');
    /** Ce qui empêche de proposer cette station (`null` : rien). Lot 27b : bloque alors tout le programme. */
    const blocage: RaisonSansProposition | null = besoin === null ? raisonBesoin()
      : !aucuneCulture && intensite === null ? 'intensite_inconnue'
      : v.type === 'verger' && deLaNuit(v.entite) && besoin > BESOIN_NUL_MM && !lignesConnues(v) ? 'surface_des_lignes_inconnue'
      : pontChoisit && besoin > BESOIN_NUL_MM && !e.solem.frequence!.systemes[systeme] ? 'frequence_inconnue' : null;
    return { v, js, besoin, aucuneCulture, sol, ecart, coules, depart, bv, systeme, intensite, intensiteMax: retenu?.intensite_max_mm_h ?? intensite, lien, base, blocage };
  });
  type Preparation = (typeof preparations)[number];

  /** Vérification (version 2) : la période rejouée avec ces arrosages. `null` : sol inconnu. */
  const rejouer = (x: Preparation, arrosages: ArrosageDuJour[]) => {
    const drBilan = x.bv?.manque_mm ?? null;
    if (!v2 || !x.sol || !x.ecart || drBilan === null || x.depart?.dr_mm == null) return null;
    const semaineP: JourProjete[] = x.js.map((j) => ({ date: j.date, etm_mm: j.etm_mm, pluie_mm: j.pluie_mm, abri: x.v.type === 'serre' }));
    return verifier(drBilan, x.sol, x.ecart, semaineP, [...x.coules, ...arrosages], jeu!);
  };
  const arrosagesDeJour = (x: Preparation, departs: ProgrammeSolem['departs'], duree: number) => arrosagesProposes(departs, jours, duree, x.intensite ?? 0, depuis);

  // Lot 27b : le pont choisit les jours des programmes de la chaîne, puis chaque programme est calculé comme s'il les déclarait.
  let choix: ResultatChoix | null = null;
  let solemEffectif = e.solem;
  // Lot 27c : la chaîne de nuit. Les soirs encore à venir, du premier jour visé (ou de ce soir, même si la journée est
  // déjà commencée) au dimanche.
  const reglagesNuit = pontChoisit ? (e.solem.enchainement!.nuit ?? null) : null;
  const soirs: string[] = [];
  if (reglagesNuit) {
    const premier = e.type === 'dimanche' ? jours[0]! : heure !== null && heure >= reglagesNuit.debut ? addDaysToDateKey(e.date, 1) : e.date;
    for (let d = premier; d <= addDaysToDateKey(semaine, 6); d = addDaysToDateKey(d, 1)) soirs.push(d);
  }
  const soirsDe = (nuits: JourSemaine[]) => soirs.filter((d) => nuits.includes(jourSemaine(d)));
  let nuit: ResultatNuits | null = null;
  let gardes = new Map<string, JoursGardes>();
  const programmesDeNuit = (reglagesNuit?.ordre ?? []).map((r) => e.solem.programmes.find((p) => cleProgramme(p) === cleProgramme(r))!);
  const estDeNuit = (p: ProgrammeSolem) => programmesDeNuit.some((x) => cleProgramme(x) === cleProgramme(p));
  /** Départ d'une station de nuit : après celles de numéro plus petit (Solem les arrose par numéro). */
  const departStation = (p: ProgrammeSolem, station: number, departProgramme: number, durees: Map<number, number>) =>
    departProgramme + p.stations.reduce((t, s) => (s.station < station ? t + (durees.get(s.station) ?? 0) : t), 0);
  if (pontChoisit) {
    const { ordre, debut, marge_min, heure_limite } = e.solem.enchainement!;
    const heureDebut = debut![0]!;
    // Lot 29 : une seule plage interdite, pour le jour et la nuit.
    const plage = plageActive(e.solem);
    if (e.type !== 'dimanche') gardes = joursDeLaSemaine(e.plansDeLaSemaine ?? [], semaine);
    const prepDe = (entite: string) => preparations.find((x) => x.v.entite === entite)!;
    const programmePont = (r: { interrupteur: string; programme: string }): ProgrammePont => {
      const p = e.solem.programmes.find((x) => cleProgramme(x) === cleProgramme(r))!;
      const preps = p.stations.map((s) => ({ s, x: prepDe(s.vanne) }));
      return {
        cle: cleProgramme(p), nom: `${nomLisible(p.interrupteur)} « ${p.programme} »`, serre: preps.every(({ x }) => x.v.type === 'serre'),
        minutes_min: p.minutes_min!, minutes_max: p.minutes_max!, jours_gardes: gardes.get(cleProgramme(p))?.jours ?? null, jour_deja_ajoute: gardes.get(cleProgramme(p))?.ajoute ?? false,
        stations: preps.map(({ s, x }) => ({
          station: s.station, besoin_mm: x.blocage ? null : x.besoin, intensite_mm_h: x.intensite, intensite_max_mm_h: x.intensiteMax, systeme: x.systeme,
          // Besoin connu : tous les jours sont connus. Un besoin inconnu bloque le programme avant de s'en servir.
          etm_mm: somme(x.js.map((j) => j.etm_mm)) ?? Infinity, marge_sol_mm: x.sol ? x.sol.raw_mm - x.sol.cible_mm : null,
        })),
      };
    };
    choix = choisirJours({
      programmes: ordre.map(programmePont), dates: jours, frequence: e.solem.frequence!, debut: heureDebut, marge_min, heure_limite, plage,
      ...(reglagesNuit && reglagesNuit.fin < reglagesNuit.debut ? { debut_min: reglagesNuit.fin } : {}),
      joursAuDela: (cle, js, durees) => e.solem.programmes.find((p) => cleProgramme(p) === cle)!.stations.reduce((n, s) => {
        try {
          return n + (rejouer(prepDe(s.vanne), arrosagesDeJour(prepDe(s.vanne), { heures: [heureDebut], jours: js }, durees.get(s.station) ?? 0))?.jours_au_dela_raw?.length ?? 0);
        } catch {
          return n; // refus du moteur : dit plus bas, à la vérification du plan
        }
      }, 0),
    });
    alertes.push(...choix.alertes);
    if (reglagesNuit) {
      const interdits = e.solem.frequence!.jours_interdits;
      const interdites = nuitsInterdites(interdits, soirs);
      for (const d of soirs) if (nuitDeChangementHeure(d)) alertes.push(`Pour information : pas d'arrosage de verger la nuit du ${jourSemaine(d)} ${d}, l'heure change cette nuit-là.`);
      nuit = choisirNuits({
        programmes: programmesDeNuit.map(programmePont), soirs, interdites, longueur: jours.length, frequence: e.solem.frequence!,
        debut: reglagesNuit.debut, fin: reglagesNuit.fin, marge_min: reglagesNuit.marge_min, plage, ...(heure_limite ? { debut_min: heure_limite } : {}),
        joursAuDela: (cle, nuits, durees, departP) => {
          const p = programmesDeNuit.find((x) => cleProgramme(x) === cle)!;
          return p.stations.reduce((n, s) => {
            const x = prepDe(s.vanne);
            try {
              return n + (rejouer(x, arrosagesDeNuit(soirsDe(nuits), departStation(p, s.station, departP, durees), durees.get(s.station) ?? 0, x.intensite ?? 0))?.jours_au_dela_raw?.length ?? 0);
            } catch {
              return n; // refus du moteur : dit plus bas, à la vérification du plan
            }
          }, 0);
        },
      });
      alertes.push(...nuit.alertes);
    }
    solemEffectif = {
      ...e.solem,
      programmes: e.solem.programmes.map((p) => {
        const etat = choix!.etats.get(cleProgramme(p));
        // Plus aucun départ dans la période : sauté par la chaîne, pas une durée « inconnue ».
        return etat ? { ...p, departs: { heures: etat.statut === 'sans_depart' ? [] : [heureDebut], jours: etat.jours.length ? etat.jours : 'tous' as const } } : p;
      }),
    };
    for (const p of solemEffectif.programmes) for (const s of p.stations) parVanne.set(s.vanne, { p, station: s.station });
  }

  const vannes = preparations.map((x): VannePlan => {
    const { v, js, besoin, aucuneCulture, sol, intensite, base, blocage } = x;
    const lien = parVanne.get(v.entite);
    const sans = (raison: RaisonSansProposition): VannePlan => ({ ...base, raison });
    if (!lien) return sans('absente_de_solem');
    const deNuit = estDeNuit(lien.p);
    const etat: EtatProgramme | null = (deNuit ? nuit : choix)?.etats.get(cleProgramme(lien.p)) ?? null;
    if (choix && !lien.p.observation_seulement) {
      if (!etat) return sans('exclu_de_la_chaine');
      Object.assign(base, { plafond_min: etat.plafonds.get(lien.station)?.minutes ?? null, plafond_du_sol: etat.plafonds.get(lien.station)?.sol ?? null, frequence: etat.frequences.get(lien.station) ?? null });
      if (blocage) return sans(blocage);
      if (etat.statut === 'incomplet') return sans('programme_incomplet');
      if (etat.statut === 'chaine_incomplete') return sans('chaine_de_nuit_incomplete');
      if (etat.statut === 'refuse') return sans('chaine_trop_longue');
      if (etat.statut === 'sans_depart') return sans('aucun_depart_dans_la_periode');
    }
    // À 0 min sans jours choisis : aucun départ compté.
    const departs = etat && !etat.jours.length ? 0 : deNuit && etat ? soirsDe(etat.jours).length : departsDansLaPeriode(lien.p.departs, jours, depuis);
    base.departs = departs;
    if (lien.p.observation_seulement) return { ...base, situation: 'observation', raison: besoin === null ? blocage : null };
    if (besoin === null) return sans(blocage ?? 'kc_inconnu');
    if (!deNuit && lien.p.departs.heures.length === 0) return sans('programme_sans_depart');
    if (departs === null) return sans('jours_de_depart_inconnus');
    if (departs === 0 && etat?.statut !== 'a_zero') return sans('aucun_depart_dans_la_periode');
    if (!aucuneCulture && intensite === null) return sans('intensite_inconnue');
    const plafond = base.plafond_min ?? lien.p.minutes_max ?? 0;
    const d = dureeParDepart({
      besoin_mm: besoin, intensite_mm_h: intensite ?? 1, departs: Math.max(departs, 1),
      minutes_min: Math.min(lien.p.minutes_min ?? 0, plafond), minutes_max: plafond, aucune_culture: aucuneCulture,
    });
    if (d.non_couvert_mm !== null) {
      alertes.push(`${v.entite} : besoin non couvert, ${d.non_couvert_mm.toFixed(1)} mm (plafond de ${plafond} min par départ${base.plafond_du_sol ? ", au-delà l'eau resterait en surface" : ''}).`);
    }
    const proposee: VannePlan = { ...base, situation: 'proposee', duree_min: d.minutes, non_couvert_mm: d.non_couvert_mm };
    // 0.16.0 : la durée suit le Kc moyen ; ce que reçoit la culture la plus gourmande est dit, sans rien changer.
    if (v.type !== 'verger' && !aucuneCulture && intensite !== null) {
      const dr = x.depart?.dr_mm ?? null;
      proposee.part_kc_max = v2 && (dr === null || !sol) ? null : partDuKcMax({ jours: js, sol: v2 ? { depart_mm: dr!, cible_mm: sol!.cible_mm } : null, duree_min: d.minutes, departs, intensite_mm_h: intensite });
    }
    // Vérification (version 2) : la période rejouée avec les arrosages proposés.
    try {
      const departP = nuit?.departs.get(cleProgramme(lien.p));
      const ver = rejouer(x, !deNuit ? arrosagesDeJour(x, lien.p.departs, d.minutes)
        : departP === undefined ? [] : arrosagesDeNuit(soirsDe(etat!.jours), departStation(lien.p, lien.station, departP, nuit!.durees.get(cleProgramme(lien.p))!), d.minutes, intensite ?? 0));
      if (ver && sol) {
        Object.assign(proposee, ver, { plan_juste: ver.jours_au_dela_raw === null ? null : ver.jours_au_dela_raw.length > 0 });
        if (ver.jours_au_dela_raw?.length) {
          alertes.push(`${v.entite} : plan juste, manque prévu au-delà de la RAW (${mmLisible(sol.raw_mm)} mm) le ${ver.jours_au_dela_raw.join(', ')} (au plus ${mmLisible(ver.manque_max_prevu_mm ?? 0)} mm).`);
        }
      }
    } catch (err) {
      alertes.push(`${v.entite} : vérification refusée par le moteur (${err instanceof Error ? err.message : 'erreur inconnue'}).`);
    }
    if (reference) {
      const avant = reference.vannes.find((y) => y.vanne === v.entite);
      // Lot 27b : les jours du dimanche (`null` : jours déclarés, les mêmes départs qu'aujourd'hui).
      const joursAvant = etat && reference.choix_jours === 'pont' ? (reference.envois.find((y) => cleProgramme(y) === cleProgramme(lien.p))?.jours ?? []) : null;
      const departsAvant = joursAvant ? (deNuit ? soirs : jours).filter((d) => joursAvant.includes(jourSemaine(d))).length : departs;
      const memesJours = avant?.jours.filter((j) => jours.includes(j.date)) ?? [];
      // Version 2 : ce que les durées du dimanche apportent sur les jours restants, comparé au nouveau besoin.
      // Version 1 : le besoin brut des mêmes jours d'après la prévision du dimanche (inchangé).
      const ancien = v2
        ? (avant?.situation === 'proposee' && avant.duree_min !== null && avant.intensite_mm_h !== null ? (avant.duree_min * avant.intensite_mm_h * departsAvant) / 60 : null)
        : (memesJours.length === jours.length ? besoinBrut(memesJours) : null);
      proposee.besoin_dimanche_mm = ancien;
      proposee.depasse = ancien === null ? null : ecartDepasse(ancien, besoin, seuils.ecart_pct, seuils.ecart_mm);
      // Lot 25 (ND) : proposée ce mercredi, pas le dimanche (pas de durée de la semaine dans Solem) : à proposer, et dit.
      if (avant?.situation !== 'proposee') {
        proposee.depasse = true;
        nouvelles.push(v.entite);
      }
      // Session 9d : la vanne n'est plus sur la même station : ses minutes du dimanche sont dans Solem, mais pour une autre vanne.
      if (avant && (avant.interrupteur !== lien.p.interrupteur || avant.programme !== lien.p.programme || avant.station !== lien.station)) {
        proposee.depasse = true;
        if (avant.situation === 'proposee') deplacees.push(v.entite);
      }
      // Lot 27b : des jours différents de ceux du dimanche (jour ajouté, ou dimanche en jours déclarés) : à proposer.
      if (etat && trierJours(etat.jours).join() !== trierJours(joursAvant ?? []).join()) proposee.depasse = true;
    }
    return proposee;
  });

  // Envois : un par programme, dans l'ordre de solem.yaml, avec ses seules stations proposées.
  const envois: Envoi[] = [];
  for (const p of e.solem.programmes) {
    const durations: Record<string, number> = {};
    const besoins_mm: Record<string, number> = {};
    const remplissages_pct: Record<string, number> = {};
    const manques_mm: Record<string, number> = {};
    for (const s of [...p.stations].sort((a, b) => a.station - b.station)) {
      const v = vannes.find((x) => x.vanne === s.vanne);
      // Une vanne proposée a toujours un besoin connu.
      if (v?.situation === 'proposee' && v.duree_min !== null && v.besoin_mm !== null) {
        durations[String(s.station)] = v.duree_min;
        besoins_mm[String(s.station)] = v.besoin_mm;
        if (v.remplissage_depart_pct !== null) remplissages_pct[String(s.station)] = Math.round(v.remplissage_depart_pct);
        if (v.manque_depart_mm !== null) manques_mm[String(s.station)] = Math.round(v.manque_depart_mm * 10) / 10;
      }
    }
    if (Object.keys(durations).length) envois.push({ interrupteur: p.interrupteur, programme: p.programme, durations, besoins_mm, remplissages_pct, manques_mm, start_times: [] });
  }
  // Lot 27b : les jours choisis, avec chaque programme.
  if (choix) {
    for (const x of envois) {
      const p = e.solem.programmes.find((y) => cleProgramme(y) === cleProgramme(x))!;
      Object.assign(x, {
        chaine: 'jour', stations: p.stations.map((y) => y.station).sort((a, b) => a - b), capteur: capteurProgrammation(p),
        programmes_connus: e.solem.programmes.filter((y) => y.interrupteur === p.interrupteur).map((y) => y.programme),
        premier_jour: (nuit?.etats.has(cleProgramme(x)) ? soirs : jours)[0],
      });
      const deNuit = nuit?.etats.get(cleProgramme(x));
      if (deNuit) {
        // Lot 27c : jours et heure ensemble. Un départ à minuit ou après compte pour le lendemain du soir dans Solem.
        const depart = nuit!.departs.get(cleProgramme(x));
        Object.assign(x, {
          chaine: 'nuit', jours: deNuit.jours, pourquoi_jours: deNuit.pourquoi,
          ...(depart === undefined ? { weekdays: [], jours_texte: '' } : { weekdays: codesJours(joursSolem(deNuit.jours, depart)), jours_texte: nuitsLisibles(deNuit.jours, depart), start_times: [heureLisible(depart % 1440)] }),
        });
        continue;
      }
      const etat = choix.etats.get(cleProgramme(x))!;
      Object.assign(x, { jours: etat.jours, weekdays: codesJours(etat.jours), jours_texte: joursLisibles(etat.jours), pourquoi_jours: etat.pourquoi });
    }
  }
  // Lot 28 : la mémoire de la semaine. Un programme sans proposition cette fois garde ce qu'on savait de lui.
  const joursSemaine = e.solem.programmes.flatMap((p) => {
    const avant = gardes.get(cleProgramme(p));
    const choisis = envois.find((x) => cleProgramme(x) === cleProgramme(p))?.jours ?? [];
    const js = trierJours([...(avant?.jours ?? []), ...choisis]);
    if (!js.length) return [];
    return [{ interrupteur: p.interrupteur, programme: p.programme, jours: js, ajoute: avant !== undefined && (avant.ajoute || js.length > avant.jours.length) }];
  });
  // Lot 26 (GE) : heures de départ enchaînées, d'après les durées proposées. Chaîne refusée (lot 27b) : aucune heure, déjà dit.
  const ench = choix?.refus ? { plan: null, startTimes: new Map<string, string[]>(), alertes: [] } : enchainer({ solem: solemEffectif, envois, jours, depuis, toutOuRien: choix !== null });
  for (const x of envois) if (x.chaine !== 'nuit') x.start_times = ench.startTimes.get(cleProgramme(x)) ?? [];
  alertes.push(...ench.alertes);
  if (nuit) alertes.push(...chevauchements(e.solem, nuit, ench.plan));
  // Lot 28 : calcul pendant un arrosage. En tête : la fin d'une longue notification peut être coupée.
  const ouvertes = (bilanOk?.vannes ?? []).filter((v) => v.eau_du_jour?.ouverte_depuis);
  if (ouvertes.length) {
    const depuisQuand = (v: BilanVanne) => heureParis.format(new Date(v.eau_du_jour!.ouverte_depuis!));
    alertes.unshift(`Calcul fait pendant un arrosage (${ouvertes.map((v) => `${v.vanne}, ouverte depuis ${depuisQuand(v)}`).join(' ; ')}) : seule l'eau déjà coulée est comptée, les durées peuvent être trop longues. Recalculer quand l'arrosage est fini.`);
  }
  const stations = envois.reduce((n, x) => n + Object.keys(x.durations).length, 0);
  const resume = envois.length
    ? envois.map((x) => `${nomLisible(x.interrupteur)} « ${x.programme} » : ${x.jours_texte ? `${x.jours_texte} : ` : ''}${Object.entries(x.durations).map(([s, m]) => `st. ${s} ${m} min (${mmLisible(x.besoins_mm[s]!)} mm)`).join(', ')}`).join(' ; ')
    : (choix?.refus ?? nuit?.refus) ? `Aucune station proposée : ${[choix?.refus, nuit?.refus].filter(Boolean).join(' ; ')}.` : 'Aucune station proposée.';
  // 0 min reste dans Solem jusqu'au prochain plan validé : le maraîcher doit le voir avant de valider.
  const aZero = vannes.filter((v) => v.situation === 'proposee' && v.duree_min === 0 && !v.jours.every((j) => j.aucune_culture));
  if (aZero.length) alertes.push(`Besoin 0 mm, 0 min proposé malgré des cultures (plus d'arrosage par ce programme jusqu'au prochain plan validé) : ${aZero.map((v) => v.vanne).join(', ')}.`);
  const depassent = vannes.filter((v) => v.depasse === true);
  // Recalcul (lot 25) : demandé par le maraîcher, proposé dès qu'il a un envoi, comme le dimanche.
  const changes = e.changesDepuisDimanche ?? [];
  const a_proposer = e.type === 'mercredi' ? reference !== null && envois.length > 0 && (depassent.length > 0 || changes.length > 0) : envois.length > 0;
  // Mercredi, plan du dimanche gardé : Solem garde ses durées, la part se compte sur l'eau qu'elles apportent (version 2).
  if (e.type === 'mercredi' && reference && !a_proposer && v2) {
    for (const v of vannes) {
      if (!v.part_kc_max) continue;
      const sienne = v.besoin_dimanche_mm === null || v.intensite_mm_h === null ? null : intensiteDuKcMax(v.jours, v.intensite_mm_h);
      v.part_kc_max = sienne === null ? null : partRecue(v.part_kc_max.besoin_mm, (v.besoin_dimanche_mm! * sienne) / v.intensite_mm_h!);
    }
  }
  const seuilKcMax = e.solem.reglages.kc_max_part_min_pct ?? KC_MAX_PART_MIN_PCT_DEFAUT;
  const assoiffees = vannes.filter((v) => v.kc_max && v.part_kc_max && kcMaxAssoiffe(v.part_kc_max, seuilKcMax));
  if (assoiffees.length) {
    alertes.push(`Culture au Kc le plus haut : moins de ${seuilKcMax} % de son besoin (une vanne n'a qu'une durée, calculée sur son Kc moyen, dans les limites du programme) : ${assoiffees.map((v) => `${v.vanne}, ${v.kc_max!.culture} ${Math.floor(v.part_kc_max!.part_pct!)} % (${mmLisible(v.part_kc_max!.recu_mm)} mm sur ${mmLisible(v.part_kc_max!.besoin_mm)})`).join(' ; ')}.`);
  }
  if (e.type === 'mercredi' && reference) {
    const ecarts = depassent.filter((v) => !nouvelles.includes(v.vanne) && !deplacees.includes(v.vanne));
    if (ecarts.length) alertes.push(`Écart au plan du dimanche au-delà de ${seuils.ecart_pct} % et ${seuils.ecart_mm} mm : ${ecarts.map((v) => v.vanne).join(', ')}.`);
    if (nouvelles.length) alertes.push(`Proposée ce mercredi, pas dans le plan du dimanche : ${nouvelles.join(', ')}.`);
    if (deplacees.length) alertes.push(`Station changée depuis le plan du dimanche : ${deplacees.join(', ')}.`);
    // Lot 29 : les durées du dimanche ont été calculées avec d'autres réglages.
    if (changes.length) alertes.push(`Réglages changés depuis le plan du dimanche : ${changes.join(' ; ')}.`);
    if (!depassent.length && !changes.length) alertes.push('Plan du dimanche maintenu (aucun écart au-delà des seuils).');
  }
  return {
    type: e.type, semaine, debut: jours[0] ?? semaine, fin: jours.at(-1) ?? semaine, calcule_le: e.calculeLe.toISOString(), date_du_calcul: e.date,
    methode: v2 ? 'bilan' : 'brut', source_meteo: e.meteo.source, source_otf: e.sources.otf, environnement: e.sources.environnement,
    stations, meteo: meteoDesJours(e.meteo, jours, part), envois,
    observation: vannes.filter((v) => v.situation === 'observation').map((v) => ({ vanne: v.vanne, besoin_mm: v.besoin_mm })),
    sans_proposition: vannes.filter((v) => v.situation === 'sans_proposition').map((v) => ({ vanne: v.vanne, raison: v.raison ?? 'kc_inconnu' })),
    alertes, resume, a_proposer, reference: reference ? { calcule_le: reference.calcule_le } : null, erreur: null, origine: null,
    enchainement: ench.plan, choix_jours: e.solem.choix_jours, ...(choix ? { jours_semaine: joursSemaine } : {}),
    ...(nuit && reglagesNuit ? { chaine_nuit: chaineNuitPlan(reglagesNuit, programmesDeNuit.map((p) => ({ cle: cleProgramme(p), nom: nomLisible(p.interrupteur), interrupteur: p.interrupteur, programme: p.programme })), nuit) } : {}),
    vannes,
  };
}

/**
 * Lot 27c : la pompe est commune aux deux chaînes. Un programme de nuit non proposé garde ses heures déclarées : dit si
 * l'une tombe pendant la chaîne de jour. Un programme exclu qui part pendant la chaîne de nuit : dit aussi. Pas corrigé.
 */
function chevauchements(solem: Solem, nuit: ResultatNuits, jour: EnchainementPlan | null): string[] {
  const alertes: string[] = [];
  const { nuit: reglages, exclus } = solem.enchainement!;
  const heuresDe = (r: { interrupteur: string; programme: string }) => solem.programmes.find((p) => cleProgramme(p) === cleProgramme(r))!.departs.heures;
  const nom = (r: { interrupteur: string; programme: string }) => `${r.interrupteur} « ${r.programme} »`;
  const plage = jour?.fenetre ? jour.programmes.filter((p) => p.statut === 'enchaine') : [];
  if (nuit.refus && plage.length) {
    const debut = plage[0]!.departs[0]!;
    const fin = plage.at(-1)!.fins.at(-1)!;
    for (const r of reglages!.ordre) for (const h of heuresDe(r)) if (h >= debut && h < fin) alertes.push(`${nom(r)} garde son départ de ${h}, pendant la chaîne de jour (${debut} → ${fin}) : deux programmes en même temps sur la pompe.`);
  }
  if (nuit.departs.size) {
    const debut = minutes(reglages!.debut);
    const [cle, depart] = [...nuit.departs].at(-1)!;
    const fin = depart + [...nuit.durees.get(cle)!.values()].reduce((a, b) => a + b, 0);
    for (const r of exclus) for (const h of heuresDe(r)) {
      const m = minutes(h) < debut ? minutes(h) + 1440 : minutes(h);
      if (m < fin) alertes.push(`${nom(r)} (exclu) part à ${h}, pendant la chaîne de nuit : deux programmes en même temps sur la pompe.`);
    }
  }
  return alertes;
}

/** Un plan qui n'a pas pu être calculé : aucun envoi, l'erreur dite, les vannes connues sans proposition. */
export function planEnErreur(type: TypePlan, date: string, calculeLe: Date, message: string, contexte: {
  vannes?: Array<{ entite: string; type: VanneZones['type'] }>; source_meteo?: string | null; source_otf?: string | null; environnement: string;
}): PlanSemaine {
  const { semaine, jours } = joursVises(type, date);
  const vannes = (contexte.vannes ?? []).map((v): VannePlan => ({
    vanne: v.entite, type: v.type, situation: 'sans_proposition', besoin_mm: null, duree_min: null, raison: 'plan_en_erreur',
    programme: null, interrupteur: null, station: null, systeme: null, intensite_mm_h: null, departs: null, non_couvert_mm: null,
    besoin_dimanche_mm: null, depasse: null, jours: [], methode: 'brut', besoin_brut_mm: null, manque_depart_mm: null, remplissage_depart_pct: null,
    raison_manque: null, ru_mm: null, raw_mm: null, cible_mm: null, manque_prevu_mm: null, manque_max_prevu_mm: null, jours_au_dela_raw: null,
    drainage_prevu_mm: null, plan_juste: null,
  }));
  return {
    type, semaine, debut: jours[0] ?? semaine, fin: jours.at(-1) ?? semaine, calcule_le: calculeLe.toISOString(), date_du_calcul: date, methode: 'brut',
    source_meteo: contexte.source_meteo ?? null, source_otf: contexte.source_otf ?? null, environnement: contexte.environnement,
    stations: null, meteo: null, envois: [], observation: [], sans_proposition: vannes.map((v) => ({ vanne: v.vanne, raison: 'plan_en_erreur' as const })),
    alertes: [], resume: `Plan non calculé : ${message}`, a_proposer: false, reference: null, erreur: message, origine: null, enchainement: null, vannes,
  };
}
