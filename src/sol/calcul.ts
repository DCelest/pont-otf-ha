// Bilan du sol par vanne avec le moteur hydrique commun (lot 23, session 6d ; docs/PROPOSITION-6.md § 2).
// Fonction pure : à partir du journal (donnees/bilan/), bâtit les jours du moteur (ETM hors moteur, MC-18 ; pluie ;
// arrosages ; sol en RU fixe) du début du suivi à la veille, appelle `suivre()` et rend le manque et le remplissage.
// Une valeur inconnue reste `null` (« inconnu » dans HA), jamais 0. Rien n'est lu, envoyé ni commandé ici.
// Le plan de la semaine reste en version 1 (`methode: brut`) : il n'utilise pas encore ce bilan (session 7).
import { addDaysToDateKey } from '../repris/dates.ts';
import {
  bornesDuJour, JEU_OTF, suivre, verifierJeu,
  type ArrosageDuJour, type CodeInconnu, type JeuDeReglages, type JourDonnees, type JourSortie,
} from '../repris/moteur/moteur-hydrique.mjs';
import { etmDuJour, ETM_ALERTE_MM, type RaisonJour } from '../plan/besoin.ts';
import type { ConfigSol } from './config.ts';
import { reserveDeVanne, type SolVanne } from './reserve.ts';
import type { JourJournal } from './journal.ts';

/**
 * Le jeu de réglages du pont (§ 2.8) : une copie du jeu OTF (journalier, jour inconnu = inconnu, % du plein conservé),
 * seule la part de la pluie prévue change (celle de config/solem.yaml, 0,5 par défaut : jeu de Jardins Pentus).
 * La pluie prévue ne sert qu'à la projection (session 7).
 */
export function jeuDuSol(partPrevue: number): JeuDeReglages {
  const jeu: JeuDeReglages = { ...JEU_OTF, nom: `pont-otf-ha (jeu OTF, pluie prévue ${Math.round(partPrevue * 100)} %)`, pluie: { ...JEU_OTF.pluie, part_prevue: partPrevue } };
  verifierJeu(jeu);
  return jeu;
}

/** Jours comptés dans les attributs « sur 7 jours ». */
export const JOURS_RESUME = 7;

const RAISONS_ETM: Record<RaisonJour, string> = {
  kc_inconnu: 'Kc inconnu',
  et0_inconnue: 'ET0 inconnue',
  et0_hors_bornes: 'ET0 hors bornes (0 à 15 mm/j)',
  pluie_inconnue: 'pluie inconnue',
};

export const TEXTE_CODE: Record<CodeInconnu, string> = {
  pas_commence: 'suivi pas commencé',
  etc_inconnue: 'consommation (ETM) inconnue',
  pluie_inconnue: 'pluie inconnue',
  sol_inconnu: 'sol inconnu',
  apport_inconnu: 'arrosage inconnu',
  duree_bassinage_inconnue: 'durée de bassinage inconnue',
};

export type JourBilan = {
  date: string;
  connu: boolean;
  manque_mm: number | null;
  etm_mm: number | null;
  pluie_mm: number | null;
  arrosage_mm: number;
};

/**
 * Lot 27c-bis : l'eau déjà coulée le jour du calcul, de minuit à `jusqu_a` (le manque du bilan s'arrête au soir de la veille).
 * `mm` `null` : pas connue, avec la raison.
 */
export type EauDuJour = { mm: number | null; raison: string | null; jusqu_a: string; ouvertures: Array<{ debut: string; fin: string; mm: number }>;
  /** Lot 28 : la vanne est ouverte au moment du calcul, depuis cet instant ; absent : fermée. */
  ouverte_depuis?: string;
};

export type BilanVanne = {
  vanne: string;
  type: 'serre' | 'plein_champ' | 'verger';
  /** Manque (Dr, mm, 0 = sol plein) au soir de la veille du calcul ; `null` : inconnu. */
  manque_mm: number | null;
  /** 100 × (1 − Dr / Dmax) ; `null` : inconnu. */
  remplissage_pct: number | null;
  /** Le soir auquel se rapporte le manque (la veille du calcul), ou le début du suivi s'il commence aujourd'hui. */
  soir_du: string | null;
  ru_mm: number | null;
  /** 0.16.0 : d'où vient la réserve, en clair ; absent : bilan d'avant, ou en erreur. */
  ru_source?: string;
  raw_mm: number | null;
  cible_mm: number | null;
  /** Pluie : la source des jours lus (plein champ) ; `null` sous serre (la pluie n'y est pas lue). */
  source_pluie: string | null;
  /** Jours inconnus parmi les 7 derniers jours du suivi. */
  jours_inconnus: number;
  raison_inconnu: { code: CodeInconnu; texte: string; date: string | null; detail: string | null } | null;
  hypothese_depart: string;
  /** Sommes des 7 derniers jours (mm) ; `null` si un jour est inconnu. */
  drainage_7j_mm: number | null;
  eau_perdue_7j_mm: number | null;
  arrosage_7j_mm: number | null;
  pluie_7j_mm: number | null;
  etm_7j_mm: number | null;
  jours: JourBilan[];
  /** Lot 27c-bis ; absent : pas lue (jour du calcul à venir, bilan d'avant la 0.7.1). */
  eau_du_jour?: EauDuJour;
  /** Erreur de calcul de cette vanne (entrée refusée par le moteur) ; les autres vannes continuent. */
  erreur: string | null;
};

export type HistoriqueBilan = { source: string; statut: string; message: string | null };

export type BilanSol = {
  /** Jour du calcul (`AAAA-MM-JJ`, heure de Paris). */
  date_du_calcul: string;
  calcule_le: string;
  debut_suivi: string | null;
  /** Les jours relus ce calcul (les 7 jours d'avant). */
  relus: { debut: string; fin: string } | null;
  historique: HistoriqueBilan | null;
  source_meteo: string | null;
  methode: 'moteur-hydrique-commun 0.3.0, jeu OTF';
  vannes: BilanVanne[];
  alertes: string[];
  erreur: string | null;
};

export type EntreeBilan = {
  date: string;
  calculeLe: Date;
  debutSuivi: string;
  sol: ConfigSol;
  vannes: Array<{ entite: string; type: 'serre' | 'plein_champ' | 'verger'; sol?: SolVanne | null }>;
  /** Le journal : un jour absent est inconnu. */
  journal: (date: string) => JourJournal | null;
  jeu: JeuDeReglages;
  relus: { debut: string; fin: string } | null;
  historique: HistoriqueBilan | null;
  source_meteo: string | null;
};

const somme = (v: Array<number | null>) => v.reduce<number | null>((s, x) => (s === null || x === null ? null : s + x), 0);
const arrondi = (v: number | null, c = 2) => (v === null ? null : Math.round(v * 10 ** c) / 10 ** c);
/** Midi du jour (instant ISO) : la place d'un apport inconnu. */
const midi = (date: string) => new Date(bornesDuJour(date).debut + 12 * 3_600_000).toISOString();

/** Les jours du moteur et les arrosages d'une vanne, depuis le journal. */
export function entreesDuMoteur(e: EntreeBilan, v: EntreeBilan['vannes'][number], jours: string[]): { jours: JourDonnees[]; arrosages: ArrosageDuJour[]; alertes: string[] } {
  const ru = reserveDeVanne(e.sol, v).ru_mm;
  const sol = { theta_u_mm_m: ru, zr_m: 1, p_tableau: e.sol.part_facile, plancher_mm: ru };
  const abri = v.type === 'serre';
  const arrosages: ArrosageDuJour[] = [];
  const alertes: string[] = [];
  const donnees = jours.map((date): JourDonnees => {
    const j = e.journal(date);
    const vj = j?.vannes[v.entite];
    if (!j || !vj) {
      arrosages.push({ debut: midi(date), fin: null, mm: null, nature: 'inconnu' });
      return { date, etc_mm: null, etc_raison: j ? 'vanne absente du journal ce jour' : 'jour non relu', sol, abri, pluie: null };
    }
    const { etm_mm, raison } = etmDuJour({ et0_mm: j.meteo.et0_mm, k_abri: vj.k_abri, kc: vj.kc, aucune_culture: vj.aucune_culture });
    if (etm_mm !== null && etm_mm > ETM_ALERTE_MM) alertes.push(`${v.entite} : ETM de ${etm_mm.toFixed(1)} mm le ${date} (au-delà de ${ETM_ALERTE_MM} mm/j).`);
    for (const o of vj.arrosages.ouvertures) arrosages.push({ debut: o.debut, fin: o.fin, mm: o.mm, nature: 'realise' });
    if (!vj.arrosages.connus) arrosages.push({ debut: midi(date), fin: null, mm: null, nature: 'inconnu' });
    return {
      date, etc_mm: etm_mm, etc_raison: raison === null ? null : RAISONS_ETM[raison], sol, abri,
      pluie: j.meteo.pluie_mm === null ? null : { type: 'jour', mm: j.meteo.pluie_mm, source: j.meteo.source ?? 'inconnue' },
    };
  });
  return { jours: donnees, arrosages, alertes };
}

/** La raison d'un jour inconnu, en clair : le code du moteur, et le détail du pont (jour non relu, arrosage figé…). */
function raisonEnClair(s: JourSortie, e: EntreeBilan, entite: string): BilanVanne['raison_inconnu'] {
  const r = s.raison_inconnu;
  if (!r) return null;
  let detail = r.detail ?? null;
  const j = r.date ? e.journal(r.date) : null;
  const vj = j?.vannes[entite];
  if (r.code === 'apport_inconnu' && r.date) {
    detail = !j ? 'jour non relu' : !vj ? 'vanne absente du journal ce jour' : (vj.arrosages.raison ?? detail);
  }
  return { code: r.code, texte: TEXTE_CODE[r.code], date: r.date, detail };
}

export function calculerBilanSol(e: EntreeBilan): BilanSol {
  const veille = addDaysToDateKey(e.date, -1);
  const jours: string[] = [];
  for (let d = e.debutSuivi; d <= veille; d = addDaysToDateKey(d, 1)) jours.push(d);
  const alertes: string[] = [];
  const hypothese = `sol plein le ${e.debutSuivi} au matin (début du suivi, hypothèse)`;
  const vannes = e.vannes.map((v): BilanVanne => {
    const { ru_mm: ru, source } = reserveDeVanne(e.sol, v);
    const raw = e.sol.part_facile * ru;
    const base: BilanVanne = {
      vanne: v.entite, type: v.type, manque_mm: null, remplissage_pct: null, soir_du: null,
      ru_mm: ru, ru_source: source, raw_mm: raw, cible_mm: e.sol.cible_part_raw * raw, source_pluie: null, jours_inconnus: 0, raison_inconnu: null,
      hypothese_depart: hypothese, drainage_7j_mm: null, eau_perdue_7j_mm: null, arrosage_7j_mm: null, pluie_7j_mm: null, etm_7j_mm: null,
      jours: [], erreur: null,
    };
    if (e.debutSuivi > e.date) {
      return { ...base, raison_inconnu: { code: 'pas_commence', texte: TEXTE_CODE.pas_commence, date: e.debutSuivi, detail: `le suivi commence le ${e.debutSuivi}` } };
    }
    // Le suivi commence aujourd'hui : rien encore à calculer, l'hypothèse de départ seule.
    if (!jours.length) return { ...base, manque_mm: 0, remplissage_pct: 100, soir_du: e.debutSuivi, drainage_7j_mm: 0, eau_perdue_7j_mm: 0, arrosage_7j_mm: 0, pluie_7j_mm: 0, etm_7j_mm: 0 };
    const entrees = entreesDuMoteur(e, v, jours);
    alertes.push(...entrees.alertes);
    let sorties: JourSortie[];
    try {
      sorties = suivre({ aujourdhui: e.date, jours: entrees.jours, arrosages: entrees.arrosages, etat_initial: { dr_mm: 0, dmax_mm: ru } }, e.jeu);
    } catch (err) {
      // Entrée hors bornes : un bogue du pont, pas une donnée de la ferme. Les autres vannes continuent.
      const message = err instanceof Error ? err.message : 'erreur inconnue';
      alertes.push(`${v.entite} : bilan refusé par le moteur (${message}).`);
      return { ...base, erreur: `bilan refusé par le moteur : ${message}` };
    }
    const dernier = sorties.at(-1)!;
    const derniers = sorties.slice(-JOURS_RESUME);
    const sources = [...new Set(jours.slice(-JOURS_RESUME).map((d) => e.journal(d)?.meteo.source).filter((s): s is string => typeof s === 'string'))];
    return {
      ...base,
      manque_mm: dernier.dr_mm,
      remplissage_pct: dernier.pct_plein,
      soir_du: dernier.date,
      source_pluie: v.type === 'serre' ? null : (sources.join(', ') || null),
      jours_inconnus: derniers.filter((s) => !s.connu).length,
      raison_inconnu: dernier.connu ? null : raisonEnClair(dernier, e, v.entite),
      drainage_7j_mm: somme(derniers.map((s) => s.drainage_mm)),
      eau_perdue_7j_mm: somme(derniers.map((s) => s.eau_perdue_mm)),
      arrosage_7j_mm: derniers.every((s) => s.connu) ? derniers.reduce((t, s) => t + s.arrosage_mm, 0) : null,
      pluie_7j_mm: somme(derniers.map((s) => (v.type === 'serre' ? 0 : s.pluie_mm))),
      etm_7j_mm: somme(derniers.map((s) => s.etc_mm)),
      jours: derniers.map((s) => ({ date: s.date, connu: s.connu, manque_mm: arrondi(s.dr_mm), etm_mm: arrondi(s.etc_mm), pluie_mm: arrondi(s.pluie_mm), arrosage_mm: arrondi(s.arrosage_mm) ?? 0 })),
    };
  });
  return {
    date_du_calcul: e.date, calcule_le: e.calculeLe.toISOString(), debut_suivi: e.debutSuivi, relus: e.relus, historique: e.historique,
    source_meteo: e.source_meteo, methode: 'moteur-hydrique-commun 0.3.0, jeu OTF', vannes, alertes, erreur: null,
  };
}

/** Un bilan qui n'a pas pu être calculé : les vannes connues « inconnu », l'erreur dite. */
export function bilanEnErreur(date: string, calculeLe: Date, message: string, vannes: Array<{ entite: string; type: 'serre' | 'plein_champ' | 'verger' }> = []): BilanSol {
  return {
    date_du_calcul: date, calcule_le: calculeLe.toISOString(), debut_suivi: null, relus: null, historique: null, source_meteo: null,
    methode: 'moteur-hydrique-commun 0.3.0, jeu OTF', alertes: [], erreur: message,
    vannes: vannes.map((v) => ({
      vanne: v.entite, type: v.type, manque_mm: null, remplissage_pct: null, soir_du: null, ru_mm: null, raw_mm: null, cible_mm: null, source_pluie: null,
      jours_inconnus: 0, raison_inconnu: null, hypothese_depart: '', drainage_7j_mm: null, eau_perdue_7j_mm: null, arrosage_7j_mm: null,
      pluie_7j_mm: null, etm_7j_mm: null, jours: [], erreur: message,
    })),
  };
}
