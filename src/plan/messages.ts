// Messages MQTT du plan de la semaine (lot 19, GD) : capteurs `plan_semaine`, et par vanne `besoin_semaine` et
// `duree_proposee`. Fonctions pures : rien n'est envoyé ici. Le pont publie, HA décide (session 6c) ; jamais
// de sujet de commande. Une valeur inconnue reste `null`.
import { discovery, nomVanne, type Message } from '../publication/messages.ts';
import { sujetPlanSemaine, sujetPlanVanne, type Environnement } from '../publication/sujets.ts';
import type { PlanSemaine, VannePlan } from './calcul.ts';

/**
 * Le plan est recalculé le dimanche et le mercredi (61 h et 107 h d'écart) : 5 jours avant « indisponible ».
 * HA refuse de toute façon un plan de plus de 6 h (`calcule_le`).
 */
export const EXPIRE_PLAN_S = 5 * 24 * 3600;

const arrondi = (v: number | null, chiffres: number) => (v === null ? null : Math.round(v * 10 ** chiffres) / 10 ** chiffres);

export function discoveryPlanCommune(env: Environnement): Message[] {
  return [discovery(env, { objet: 'plan_semaine', nom: 'Plan de la semaine', sujetEtat: sujetPlanSemaine(env), champ: 'stations', icone: 'mdi:calendar-week', attributs: true, expire: EXPIRE_PLAN_S })];
}

export function discoveryPlanVanne(env: Environnement, entite: string): Message[] {
  const v = nomVanne(entite);
  const sujetEtat = sujetPlanVanne(env, v);
  return [
    discovery(env, { objet: `${v}_besoin_semaine`, nom: `${v} besoin de la semaine`, sujetEtat, champ: 'besoin_mm', icone: 'mdi:water-outline', unite: 'mm', mesure: true, attributs: true, expire: EXPIRE_PLAN_S }),
    discovery(env, { objet: `${v}_duree_proposee`, nom: `${v} durée proposée`, sujetEtat, champ: 'duree_min', icone: 'mdi:timer-outline', unite: 'min', expire: EXPIRE_PLAN_S }),
  ];
}

function etatVannePlan(env: Environnement, plan: PlanSemaine, v: VannePlan): Message {
  const charge = {
    besoin_mm: arrondi(v.besoin_mm, 1),
    duree_min: v.duree_min,
    situation: v.situation,
    raison: v.raison,
    type: plan.type,
    semaine: plan.semaine,
    debut: plan.debut,
    fin: plan.fin,
    calcule_le: plan.calcule_le,
    methode: v.methode,
    // Lot 24 : version 2 (bilan). `besoin_brut_mm` : la version 1, pour comparer (ou seule, pour information).
    besoin_brut_mm: arrondi(v.besoin_brut_mm, 1),
    manque_depart_mm: arrondi(v.manque_depart_mm, 1),
    remplissage_depart_pct: arrondi(v.remplissage_depart_pct, 0),
    raison_manque: v.raison_manque,
    cible_mm: arrondi(v.cible_mm, 1),
    // 0.16.0 : la réserve du sol de cette vanne et d'où elle vient.
    ru_mm: arrondi(v.ru_mm, 1),
    ru_source: v.ru_source ?? null,
    raw_mm: arrondi(v.raw_mm, 1),
    manque_max_prevu_mm: arrondi(v.manque_max_prevu_mm, 1),
    jours_au_dela_raw: v.jours_au_dela_raw,
    drainage_prevu_mm: arrondi(v.drainage_prevu_mm, 1),
    plan_juste: v.plan_juste,
    // Lot 27b : jours choisis par le pont (absents si les jours sont déclarés).
    ...(v.frequence !== undefined ? { frequence: v.frequence, plafond_min: v.plafond_min ?? null, plafond_du_sol: v.plafond_du_sol ?? null } : {}),
    manque_prevu_mm: v.manque_prevu_mm?.map((m) => arrondi(m, 1)) ?? null,
    programme: v.programme,
    interrupteur: v.interrupteur,
    station: v.station,
    systeme: v.systeme,
    ...(v.semis_direct ? { semis_direct: v.semis_direct } : {}),
    intensite_mm_h: arrondi(v.intensite_mm_h, 2),
    // Suite du lot 29 : station en partie en levée (surfaces, débits, part du besoin reçue par chaque partie).
    ...(v.melange ? { melange: Object.fromEntries(Object.entries(v.melange).map(([c, x]) => [c, typeof x === 'number' ? arrondi(x, 1) : x])) } : {}),
    departs: v.departs,
    non_couvert_mm: arrondi(v.non_couvert_mm, 1),
    besoin_dimanche_mm: arrondi(v.besoin_dimanche_mm, 1),
    depasse: v.depasse,
    etm_mm: v.jours.map((j) => arrondi(j.etm_mm, 2)),
    pluie_utile_mm: v.jours.map((j) => arrondi(j.pluie_utile_mm, 1)),
    et0_mm: v.jours.map((j) => arrondi(j.et0_mm, 2)),
    kc: v.jours.map((j) => arrondi(j.kc, 3)),
    // 0.16.0 : le Kc moyen de la vanne (moyenne des jours cultivés ; la durée suit chaque jour), et la culture la plus gourmande (absente : verger).
    kc_retenu: arrondi(v.kc_retenu ?? null, 2),
    ...(v.type === 'verger' ? {} : {
      culture_kc_max: v.kc_max?.culture ?? null, culture_kc_max_kc: arrondi(v.kc_max?.kc ?? null, 2),
      kc_max_part_pct: arrondi(v.part_kc_max?.part_pct ?? null, 0), kc_max_besoin_mm: arrondi(v.part_kc_max?.besoin_mm ?? null, 1), kc_max_recu_mm: arrondi(v.part_kc_max?.recu_mm ?? null, 1),
    }),
  };
  // Retenu : un redémarrage de HA entre 18 h et 20 h ne perd pas le plan (HA vérifie `calcule_le`).
  return { sujet: sujetPlanVanne(env, nomVanne(v.vanne)), charge: JSON.stringify(charge), retain: true };
}

/**
 * Le capteur commun : tout le plan sauf le détail par vanne (déjà dans les capteurs de vanne).
 * Lot 27b : un plan dont le pont a choisi les jours est publié dans `envois_pont`, avec `envois` vide. Un package HA d'avant
 * ce lot n'y trouve « rien à proposer » : il ne peut pas envoyer des durées sans leurs jours (PROPOSITION-7 § 7).
 */
export function etatPlanSemaine(env: Environnement, plan: PlanSemaine): Message {
  const { vannes, jours_semaine: _memoire, reglages: _reglages, ...reste } = plan;
  const { meteo } = reste;
  const pont = plan.choix_jours === 'pont';
  const envois = reste.envois.map((x) => ({ ...x, besoins_mm: Object.fromEntries(Object.entries(x.besoins_mm).map(([s, v]) => [s, arrondi(v, 1)])) }));
  const charge = {
    ...reste,
    meteo: meteo && { et0_mm: arrondi(meteo.et0_mm, 1), pluie_mm: arrondi(meteo.pluie_mm, 1), pluie_utile_mm: arrondi(meteo.pluie_utile_mm, 1) },
    envois: pont ? [] : envois,
    ...(pont ? { envois_pont: envois } : {}),
    observation: reste.observation.map((o) => ({ ...o, besoin_mm: arrondi(o.besoin_mm, 1) })),
    vannes: vannes.length,
  };
  return { sujet: sujetPlanSemaine(env), charge: JSON.stringify(charge), retain: true };
}

/** Tant qu'aucun plan n'a été calculé : le capteur existe, son état est « inconnu » (jamais 0), rien à proposer. */
export function etatSansPlan(env: Environnement): Message {
  const charge = {
    type: null, semaine: null, debut: null, fin: null, calcule_le: null, stations: null, meteo: null, envois: [], observation: [],
    sans_proposition: [], alertes: [], resume: 'Aucun plan calculé pour le moment.', a_proposer: false, reference: null, erreur: null, enchainement: null,
  };
  return { sujet: sujetPlanSemaine(env), charge: JSON.stringify(charge), retain: true };
}

/** Discovery (capteurs de toutes les vannes connues) puis états ; le capteur commun en dernier. */
export function messagesPlan(env: Environnement, plan: PlanSemaine): { discovery: Message[]; etats: Message[] } {
  return {
    discovery: [...discoveryPlanCommune(env), ...plan.vannes.flatMap((v) => discoveryPlanVanne(env, v.vanne))],
    etats: [...plan.vannes.map((v) => etatVannePlan(env, plan, v)), etatPlanSemaine(env, plan)],
  };
}
