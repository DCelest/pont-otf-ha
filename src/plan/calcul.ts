// Plan de la semaine (docs/PROPOSITION-6.md § 3 et § 4.3 ; lot 19, GB et GD). Version 2 avec le bilan du sol
// (lot 24, session 7, `methode: bilan`) quand le bilan est donné ; sinon version 1 (`methode: brut`).
// Calculé le dimanche vers 18 h pour le lundi → dimanche suivants, et le mercredi vers 7 h pour les jours
// restants (mercredi → dimanche), comparé au plan du dimanche (FB). Lot 25 : un recalcul demandé un autre jour
// (lundi, mardi, jeudi, vendredi, samedi) porte sur les jours restants de la semaine en cours (type `recalcul`).
// Fonction pure : rien n'est lu, envoyé ni commandé.
import type { ResultatKc, VanneZones, Zones } from '../kc/calcul.ts';
import type { Meteo } from '../meteo/client.ts';
import { addDaysToDateKey } from '../repris/dates.ts';
import { besoinBrut, dureeParDepart, ecartDepasse, ET0_MAX_MM, ET0_MIN_MM, ETM_ALERTE_MM, etmDuJour, pluieUtilePrevue, type RaisonJour } from './besoin.ts';
import { arroseLe, departsDansLaPeriode, heuresRestantes, type Depuis } from './departs.ts';
import { arrosagesProposes, besoinBilan, manqueDeDepart, solDuBilan, verifier, type Depart, type JourProjete } from './bilan-v2.ts';
import { jeuDuSol, type BilanSol, type BilanVanne } from '../sol/calcul.ts';
import type { ProgrammeSolem, Solem } from './solem.ts';
import { cleProgramme, enchainer, type EnchainementPlan } from './enchainement.ts';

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
  | 'plan_en_erreur';

export type JourPlan = {
  date: string;
  et0_mm: number | null;
  kc: number | null;
  k_abri: number;
  aucune_culture: boolean;
  etm_mm: number | null;
  /** Pluie prévue brute (`null` sous serre : elle n'est pas lue). */
  pluie_mm: number | null;
  pluie_utile_mm: number | null;
  systeme: string;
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
  ru_mm: number | null;
  raw_mm: number | null;
  cible_mm: number | null;
  /** Vérification par `suivre()` avec les arrosages proposés (vanne proposée seulement). */
  manque_prevu_mm: Array<number | null> | null;
  manque_max_prevu_mm: number | null;
  jours_au_dela_raw: string[] | null;
  drainage_prevu_mm: number | null;
  /** Le manque prévu dépasse la RAW au moins un jour : alerte « plan juste » (le plan ne change pas tout seul). */
  plan_juste: boolean | null;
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
  vannes: VannePlan[];
};

export type RecalculRefuse = { calcule_le: string; type: TypePlan; debut: string; fin: string; origine: OrigineCalcul | null; motif: string };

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
  return !solem.programmes.some((p) => !p.observation_seulement && arroseLe(p.departs.jours, date) !== false && heuresRestantes(p.departs, date, { date, heure }).length > 0);
}

/** `switch.exemple_nord_arrosage_active` → « Exemple Nord ». */
export function nomLisible(interrupteur: string): string {
  const mots = interrupteur.replace(/^switch\./, '').replace(/_arrosage_active$/, '').split('_').filter(Boolean);
  return mots.map((m) => m.charAt(0).toUpperCase() + m.slice(1)).join(' ');
}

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
  const reference = e.type === 'mercredi' && e.reference && e.reference.semaine === semaine && e.reference.erreur === null ? e.reference : null;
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
   * projetés sans arrosage. Le suivi qui commence aujourd'hui part du matin du jour du calcul. `null` : impossible.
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

  // Mercredi : vannes proposées maintenant mais pas dans le plan du dimanche (lot 25, ND).
  const nouvelles: string[] = [];
  const vannes = e.zones.vannes.map((v): VannePlan => {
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
      return { date: d, et0_mm: m?.et0_mm ?? null, kc, k_abri: kAbri, aucune_culture: aucune, etm_mm, pluie_mm: pluie, pluie_utile_mm: pluieUtile, systeme: vj?.systeme ?? v.systeme };
    });
    const besoinV1 = besoinBrut(js);
    const aucuneCulture = js.every((j) => j.aucune_culture);
    // Version 2 (lot 24) : le manque de départ, puis le besoin pour revenir à la cible le dernier soir.
    const bv = v2 ? bilanDe(v.entite) : null;
    const sol = bv ? solDuBilan(bv) : null;
    const ecart = bv ? ecartDe(v, bv) : null;
    let depart: Depart | null = null;
    if (v2) {
      if (!bv || bv.manque_mm === null || !sol || !ecart) depart = { dr_mm: null, remplissage_pct: null, raison: raisonBilan(v.entite) };
      // Relecture du lot 24 : plus d'un jour projeté sans arrosage surestimerait beaucoup le manque : pas de
      // proposition, plutôt qu'un besoin deviné. Depuis le lot 25, un recalcul en semaine vise la semaine en cours
      // (au plus 1 jour d'écart) ; ce cas reste pour un bilan d'un autre jour ou une date de dev.
      else if (ecart.length > ECART_MAX_JOURS) depart = { dr_mm: null, remplissage_pct: null, raison: `${ecart.length} jours sans arrosage connu avant la période (bilan trop ancien pour cette période)` };
      else {
        try {
          depart = manqueDeDepart(bv.manque_mm, sol, ecart, jeu!);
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
    if (systemes.length > 1) alertes.push(`${v.entite} : système d'arrosage qui change dans la semaine (${systemes.join(', ')}) ; le premier est retenu.`);
    const systeme = systemes[0] ?? v.systeme;
    const intensite = e.zones.systemes[systeme] ?? null;
    const lien = parVanne.get(v.entite);
    const base: VannePlan = {
      vanne: v.entite, type: v.type, situation: 'sans_proposition', besoin_mm: besoin, duree_min: null, raison: null,
      programme: lien?.p.programme ?? null, interrupteur: lien?.p.interrupteur ?? null, station: lien?.station ?? null,
      systeme, intensite_mm_h: intensite, departs: null, non_couvert_mm: null, besoin_dimanche_mm: null, depasse: null, jours: js,
      methode: v2 ? 'bilan' : 'brut', besoin_brut_mm: besoinV1,
      manque_depart_mm: depart?.dr_mm ?? null, remplissage_depart_pct: depart?.remplissage_pct ?? null, raison_manque: depart?.raison ?? null,
      ru_mm: sol?.ru_mm ?? null, raw_mm: sol?.raw_mm ?? null, cible_mm: sol?.cible_mm ?? null,
      manque_prevu_mm: null, manque_max_prevu_mm: null, jours_au_dela_raw: null, drainage_prevu_mm: null, plan_juste: null,
    };
    // Raison d'un besoin inconnu : un jour de la période inconnu d'abord, sinon le manque de départ (version 2).
    const raisonBesoin = (): RaisonSansProposition => (besoinV1 === null ? (raisonJour ?? 'kc_inconnu') : 'manque_inconnu');
    const sans = (raison: RaisonSansProposition): VannePlan => ({ ...base, raison });
    if (!lien) return sans('absente_de_solem');
    const departs = departsDansLaPeriode(lien.p.departs, jours, depuis);
    base.departs = departs;
    if (lien.p.observation_seulement) return { ...base, situation: 'observation', raison: besoin === null ? raisonBesoin() : null };
    if (besoin === null) return sans(raisonBesoin());
    if (lien.p.departs.heures.length === 0) return sans('programme_sans_depart');
    if (departs === null) return sans('jours_de_depart_inconnus');
    if (departs === 0) return sans('aucun_depart_dans_la_periode');
    if (!aucuneCulture && intensite === null) return sans('intensite_inconnue');
    const d = dureeParDepart({
      besoin_mm: besoin, intensite_mm_h: intensite ?? 1, departs,
      minutes_min: lien.p.minutes_min ?? 0, minutes_max: lien.p.minutes_max ?? 0, aucune_culture: aucuneCulture,
    });
    if (d.non_couvert_mm !== null) {
      alertes.push(`${v.entite} : besoin non couvert, ${d.non_couvert_mm.toFixed(1)} mm (plafond de ${lien.p.minutes_max} min par départ).`);
    }
    const proposee: VannePlan = { ...base, situation: 'proposee', duree_min: d.minutes, non_couvert_mm: d.non_couvert_mm };
    // Vérification (version 2) : la période rejouée avec les arrosages proposés.
    const drBilan = bv?.manque_mm ?? null;
    if (v2 && sol && ecart && drBilan !== null && depart?.dr_mm != null) {
      try {
        const semaineP: JourProjete[] = js.map((j) => ({ date: j.date, etm_mm: j.etm_mm, pluie_mm: j.pluie_mm, abri: v.type === 'serre' }));
        const ver = verifier(drBilan, sol, ecart, semaineP, arrosagesProposes(lien.p.departs, jours, d.minutes, intensite ?? 0, depuis), jeu!);
        Object.assign(proposee, ver, { plan_juste: ver.jours_au_dela_raw === null ? null : ver.jours_au_dela_raw.length > 0 });
        if (ver.jours_au_dela_raw?.length) {
          alertes.push(`${v.entite} : plan juste, manque prévu au-delà de la RAW (${mmLisible(sol.raw_mm)} mm) le ${ver.jours_au_dela_raw.join(', ')} (au plus ${mmLisible(ver.manque_max_prevu_mm ?? 0)} mm).`);
        }
      } catch (err) {
        alertes.push(`${v.entite} : vérification refusée par le moteur (${err instanceof Error ? err.message : 'erreur inconnue'}).`);
      }
    }
    if (reference) {
      const avant = reference.vannes.find((x) => x.vanne === v.entite);
      const memesJours = avant?.jours.filter((j) => jours.includes(j.date)) ?? [];
      // Version 2 : ce que les durées du dimanche apportent sur les jours restants, comparé au nouveau besoin.
      // Version 1 : le besoin brut des mêmes jours d'après la prévision du dimanche (inchangé).
      const ancien = v2
        ? (avant?.situation === 'proposee' && avant.duree_min !== null && avant.intensite_mm_h !== null ? (avant.duree_min * avant.intensite_mm_h * departs) / 60 : null)
        : (memesJours.length === jours.length ? besoinBrut(memesJours) : null);
      proposee.besoin_dimanche_mm = ancien;
      proposee.depasse = ancien === null ? null : ecartDepasse(ancien, besoin, seuils.ecart_pct, seuils.ecart_mm);
      // Lot 25 (ND) : proposée ce mercredi, pas le dimanche (pas de durée de la semaine dans Solem) : à proposer, et dit.
      if (avant?.situation !== 'proposee') {
        proposee.depasse = true;
        nouvelles.push(v.entite);
      }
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
  // Lot 26 (GE) : heures de départ enchaînées, d'après les durées proposées.
  const ench = enchainer({ solem: e.solem, envois, jours, depuis });
  for (const x of envois) x.start_times = ench.startTimes.get(cleProgramme(x)) ?? [];
  alertes.push(...ench.alertes);
  const stations = envois.reduce((n, x) => n + Object.keys(x.durations).length, 0);
  const resume = envois.length
    ? envois.map((x) => `${nomLisible(x.interrupteur)} « ${x.programme} » : ${Object.entries(x.durations).map(([s, m]) => `st. ${s} ${m} min (${mmLisible(x.besoins_mm[s]!)} mm)`).join(', ')}`).join(' ; ')
    : 'Aucune station proposée.';
  // 0 min reste dans Solem jusqu'au prochain plan validé : le maraîcher doit le voir avant de valider.
  const aZero = vannes.filter((v) => v.situation === 'proposee' && v.duree_min === 0 && !v.jours.every((j) => j.aucune_culture));
  if (aZero.length) alertes.push(`Besoin 0 mm, 0 min proposé malgré des cultures (plus d'arrosage par ce programme jusqu'au prochain plan validé) : ${aZero.map((v) => v.vanne).join(', ')}.`);
  const depassent = vannes.filter((v) => v.depasse === true);
  // Recalcul (lot 25) : demandé par le maraîcher, proposé dès qu'il a un envoi, comme le dimanche.
  const a_proposer = e.type === 'mercredi' ? reference !== null && envois.length > 0 && depassent.length > 0 : envois.length > 0;
  if (e.type === 'mercredi' && reference) {
    const ecarts = depassent.filter((v) => !nouvelles.includes(v.vanne));
    if (ecarts.length) alertes.push(`Écart au plan du dimanche au-delà de ${seuils.ecart_pct} % et ${seuils.ecart_mm} mm : ${ecarts.map((v) => v.vanne).join(', ')}.`);
    if (nouvelles.length) alertes.push(`Proposée ce mercredi, pas dans le plan du dimanche : ${nouvelles.join(', ')}.`);
    if (!depassent.length) alertes.push('Plan du dimanche maintenu (aucun écart au-delà des seuils).');
  }
  return {
    type: e.type, semaine, debut: jours[0] ?? semaine, fin: jours.at(-1) ?? semaine, calcule_le: e.calculeLe.toISOString(), date_du_calcul: e.date,
    methode: v2 ? 'bilan' : 'brut', source_meteo: e.meteo.source, source_otf: e.sources.otf, environnement: e.sources.environnement,
    stations, meteo: meteoDesJours(e.meteo, jours, part), envois,
    observation: vannes.filter((v) => v.situation === 'observation').map((v) => ({ vanne: v.vanne, besoin_mm: v.besoin_mm })),
    sans_proposition: vannes.filter((v) => v.situation === 'sans_proposition').map((v) => ({ vanne: v.vanne, raison: v.raison ?? 'kc_inconnu' })),
    alertes, resume, a_proposer, reference: reference ? { calcule_le: reference.calcule_le } : null, erreur: null, origine: null,
    enchainement: ench.plan, vannes,
  };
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
