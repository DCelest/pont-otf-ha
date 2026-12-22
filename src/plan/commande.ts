// Plan de la semaine (lot 19, GD) : `npm run plan` (à la main, `--a-blanc`, `--mercredi`, en dev `--date=`), et
// la tâche de la boucle (dimanche 18 h, mercredi 7 h, heure de Paris). Lit le plan OTF gardé, la config et la
// météo ; publie des capteurs. N'appelle aucun service de HA, n'envoie rien à Solem, ne commande aucune vanne.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { calculerKc } from '../kc/calcul.ts';
import { aujourdhui, cheminConfig } from '../kc/commande.ts';
import { chargerConfigKc } from '../kc/config.ts';
import { semisLisible } from '../kc/semis.ts';
import { lireMeteo, lireSourceMeteo, pannePassagere, type RequeteMeteo } from '../meteo/client.ts';
import type { RequeteHa } from '../sol/historique-ha.ts';
import { chargerPlan } from '../otf/charger.ts';
import { lireCache, type PlanOtf } from '../otf/lecture.ts';
import { lireSource } from '../otf/source.ts';
import { nomVanne, type Message } from '../publication/messages.ts';
import { lireReglagesMqtt, publier, type ReglagesMqtt } from '../publication/mqtt.ts';
import { ecrireJournal, masquer } from '../publication/suivi.ts';
import { lireEnvironnement, type Environnement } from '../publication/sujets.ts';
import { isValidDateKey } from '../repris/dates.ts';
import type { Appel } from '../zones/commandes.ts';
import { lireYaml } from '../zones/commun.ts';
import { calculerPlan, lundiDe, planEnErreur, typeDuJour, type OrigineCalcul, type PlanSemaine, type TypePlan } from './calcul.ts';
import { discoveryPlanCommune, etatSansPlan, EXPIRE_PLAN_S, messagesPlan } from './messages.ts';
import { alertesPlage } from './plage.ts';
import { configPresente, dossierActif } from '../reglages/depot.ts';
import { appliquerReglages, lireMemoire, reglagesChanges, type ReglageEffectif } from '../reglages/memoire.ts';
import { capteurReglages } from '../reglages/gestion.ts';
import { texteCompare } from '../zones/destination.ts';
import { lignesBilan, preparerBilanSol, retenirBilanPublie, type DemandeBilan, type EntreesBilan } from '../sol/commande.ts';
import type { BilanSol } from '../sol/calcul.ts';
import { messagesBilan } from '../sol/messages.ts';

/** Broker injoignable en prod : 3 nouveaux envois à 15 min (18 h 00 → 18 h 45), avant la notification de 20 h. */
export const ESSAIS_ENVOI_PLAN = 4;
export const PAUSE_ENVOI_PLAN_MS = 15 * 60_000;
/** Un plan OTF plus vieux que cela est signalé (le passage de 02 h 30 le relit chaque nuit). */
export const AGE_PLAN_OTF_ALERTE_H = 48;

export const fichierPlan = (racine: string, type: TypePlan) => path.join(racine, 'donnees', `plan-${type}.json`);

export type DemandePlan = {
  racine: string;
  env: Record<string, string | undefined>;
  type: TypePlan;
  maintenant?: Date;
  /** Dev seulement : jour du calcul (avec le faux fichier météo). */
  date?: string;
  /** Boucle : jour (heure de Paris) du rendez-vous, même si la tâche part en retard (PC sorti de veille). */
  jourDuRendezVous?: string;
  /** `cache` (boucle) : le plan OTF gardé par le passage de 02 h 30, aucun appel à OTF. `charger` (à la main) : comme `npm run kc`. */
  lecture: 'cache' | 'charger';
  /** Tests seulement. */
  fetchMeteo?: RequeteMeteo;
  /**
   * Lot 24 (session 7) : le bilan du sol, calculé avec ce que le plan a lu, AVANT le plan (besoin version 2).
   * Absent : plan en version 1 (`methode: brut`).
   */
  bilan?: (lu: EntreesBilan) => Promise<BilanSol>;
  /** Lot 25 : qui a demandé le calcul (écrit dans le plan et le journal). */
  origine?: OrigineCalcul;
};

/**
 * Lot 25 : l'heure du calcul (`HH:MM`, Paris) si `maintenant` tombe le jour du calcul ; `24:00` si ce jour est passé
 * (tâche partie en retard : tous ses départs sont passés) ; `null` si ce jour est à venir (date de dev).
 */
export function heureDuCalcul(date: string, maintenant: Date): string | null {
  const jour = aujourdhui(maintenant);
  if (jour > date) return '24:00';
  if (jour < date) return null;
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(maintenant);
}

const QUI: Record<OrigineCalcul, string> = {
  rendez_vous: 'rendez-vous de la boucle',
  bouton: 'bouton « Recalculer le plan » de Home Assistant',
  commande: 'commande npm run plan',
};

/** Lot 25 : un plan sans proposition (en erreur, ou sans aucun envoi). */
export const sansProposition = (p: PlanSemaine) => p.erreur !== null || p.envois.length === 0;

/** Pourquoi un plan n'a rien proposé, en une ligne (le nombre de vannes par raison). */
export function motifSansProposition(p: PlanSemaine): string {
  if (p.erreur) return `plan non calculé : ${p.erreur}`;
  const compte = new Map<string, number>();
  for (const s of p.sans_proposition) compte.set(s.raison, (compte.get(s.raison) ?? 0) + 1);
  const detail = [...compte].map(([r, n]) => `${r} : ${n}`).join(', ');
  return `aucune station proposée${detail ? ` (${detail})` : ''}`;
}

/**
 * Lot 25 : le dernier plan publié, s'il est encore valide le jour `date` : sans erreur, avec au moins un envoi, même
 * environnement, période pas finie. Un recalcul sans proposition ne le remplace pas.
 */
export function planValidePublie(racine: string, env: Environnement, date: string): PlanSemaine | null {
  try {
    const p = JSON.parse(readFileSync(fichierPlanPublie(racine, env), 'utf8')) as PlanSemaine;
    if (p.erreur !== null || !Array.isArray(p.envois) || p.envois.length === 0 || !Array.isArray(p.vannes)) return null;
    if (p.environnement !== env.nom || typeof p.fin !== 'string' || p.fin < date) return null;
    return p;
  } catch {
    return null;
  }
}

/** Le plan du dimanche gardé dans donnees/, s'il vient des mêmes sources (sinon il ne compte pas). */
function lireReference(racine: string, sources: { otf: string; meteo: string; environnement: string }): PlanSemaine | null {
  try {
    const p = JSON.parse(readFileSync(fichierPlan(racine, 'dimanche'), 'utf8')) as PlanSemaine;
    if (p.type !== 'dimanche' || !Array.isArray(p.vannes) || typeof p.semaine !== 'string') return null;
    if (p.source_otf !== sources.otf || p.source_meteo !== sources.meteo || p.environnement !== sources.environnement) return null;
    return p;
  } catch {
    return null;
  }
}

/**
 * Lot 27b : les plans gardés dans donnees/ (dimanche, mercredi, recalcul), mêmes sources : leurs jours d'arrosage sont
 * gardés jusqu'au dimanche (`joursDeLaSemaine` écarte ceux d'une autre semaine).
 */
function lirePlansGardes(racine: string, sources: { otf: string; meteo: string; environnement: string }): PlanSemaine[] {
  return (['dimanche', 'mercredi', 'recalcul'] as const).flatMap((t) => {
    try {
      const p = JSON.parse(readFileSync(fichierPlan(racine, t), 'utf8')) as PlanSemaine;
      return Array.isArray(p.envois) && p.source_otf === sources.otf && p.source_meteo === sources.meteo && p.environnement === sources.environnement ? [p] : [];
    } catch {
      return [];
    }
  });
}

/** Écriture atomique de donnees/plan-<type>.json (le mercredi relit celui du dimanche). Faux si impossible. */
export function ecrirePlan(racine: string, plan: PlanSemaine): boolean {
  return ecrireJson(fichierPlan(racine, plan.type), plan);
}

function ecrireJson(fichier: string, contenu: unknown): boolean {
  try {
    mkdirSync(path.dirname(fichier), { recursive: true });
    writeFileSync(`${fichier}.tmp`, `${JSON.stringify(contenu, null, 2)}\n`, 'utf8');
    renameSync(`${fichier}.tmp`, fichier);
    return true;
  } catch {
    return false;
  }
}

/**
 * Vrai si ce plan « dimanche », calculé à la main un lundi, mardi ou mercredi, remplacerait celui de la semaine en
 * cours : le recalcul du mercredi (FB) en a encore besoin.
 */
export function referenceAGarder(racine: string, plan: PlanSemaine): boolean {
  const jour = new Date(`${plan.date_du_calcul}T12:00:00Z`).getUTCDay();
  if (plan.type !== 'dimanche' || jour < 1 || jour > 3) return false;
  try {
    const p = JSON.parse(readFileSync(fichierPlan(racine, 'dimanche'), 'utf8')) as PlanSemaine;
    const memesSources = p.source_otf === plan.source_otf && p.source_meteo === plan.source_meteo;
    return p.erreur === null && p.environnement === plan.environnement && p.semaine === lundiDe(plan.date_du_calcul) && (memesSources || plan.erreur !== null);
  } catch {
    return false;
  }
}

function enregistrer(racine: string, plan: PlanSemaine, ecrire: (l: string) => void): void {
  if (referenceAGarder(racine, plan)) ecrire('donnees/plan-dimanche.json gardé : le recalcul du mercredi compare au plan de la semaine en cours.');
  else if (!ecrirePlan(racine, plan)) ecrire(`donnees/ non modifiable : plan-${plan.type}.json n'est pas écrit.`);
}

/**
 * Le dernier plan publié, par environnement (lot 21, IB). À part de plan-dimanche.json, qui reste la référence du
 * mercredi et peut être plus vieux que ce que HA montre (recalcul à la main du lundi au mercredi).
 */
export const fichierPlanPublie = (racine: string, env: Environnement) => path.join(racine, 'donnees', `plan-publie-${env.nom}.json`);

/** Lot 29 : les réglages du dernier plan publié. Un plan en erreur garde ceux d'avant : un changement n'est jamais oublié. */
function lireReglagesDAvant(racine: string, env: Environnement): ReglageEffectif[] | undefined {
  try {
    const r = (JSON.parse(readFileSync(fichierPlanPublie(racine, env), 'utf8')) as PlanSemaine).reglages;
    return Array.isArray(r) ? r : undefined;
  } catch {
    return undefined;
  }
}

function retenirPlanPublie(racine: string, env: Environnement, plan: PlanSemaine, ecrire: (l: string) => void): void {
  if (!ecrireJson(fichierPlanPublie(racine, env), plan)) ecrire("donnees/ non modifiable : le dernier plan publié n'est pas retenu.");
}

/**
 * Ce qu'il faut (re)publier du plan au démarrage du pont ou de HA, sans rien recalculer :
 * - le dernier plan publié, s'il a moins de 5 jours (`calcule_le` garde sa vraie date : HA refuse un vieux plan) ;
 * - jamais aucun plan calculé : le capteur est annoncé, « inconnu » ;
 * - sinon (plan trop vieux, ou publié par une version d'avant) : l'annonce seule, le broker garde l'état retenu.
 * `vannes` : celles de zones.yaml aujourd'hui (vide : inconnues) ; une vanne retirée ne revient pas.
 */
export function messagesPlanPublie(racine: string, env: Environnement, maintenant: Date, vannes: string[] = []): { discovery: Message[]; etats: Message[] } {
  const annonce = { discovery: discoveryPlanCommune(env), etats: [] as Message[] };
  const fichier = fichierPlanPublie(racine, env);
  if (!existsSync(fichier)) {
    const dejaCalcule = (['dimanche', 'mercredi', 'recalcul'] as const).some((t) => existsSync(fichierPlan(racine, t)));
    return dejaCalcule ? annonce : { ...annonce, etats: [etatSansPlan(env)] };
  }
  try {
    const plan = JSON.parse(readFileSync(fichier, 'utf8')) as PlanSemaine;
    const age = maintenant.getTime() - Date.parse(plan.calcule_le);
    if (!(age < EXPIRE_PLAN_S * 1000)) return annonce;
    return messagesPlan(env, { ...plan, vannes: plan.vannes.filter((v) => !vannes.length || vannes.includes(nomVanne(v.vanne))) });
  } catch {
    return annonce; // fichier abîmé
  }
}

/** Calcule le plan ; toute erreur donne un plan « en erreur » (aucun envoi, l'erreur dite), jamais une exception. */
export async function preparerPlan(d: DemandePlan): Promise<PlanSemaine> {
  return (await preparerPlanDetail(d)).plan;
}

/**
 * Comme `preparerPlan`, avec la cause d'un plan en erreur (lot 22, IE : la boucle réessaie si Open-Meteo est en panne)
 * et ce qui a été lu (lot 23 : le bilan du sol s'en sert, sans relire OTF ni Open-Meteo).
 */
export async function preparerPlanDetail(d: DemandePlan): Promise<{ plan: PlanSemaine; cause: unknown; lu: EntreesBilan; bilan: BilanSol | null }> {
  const lu: EntreesBilan = {};
  // Le bilan du sol, s'il a pu être calculé (après la lecture de la météo) ; `null` sinon.
  let bilan: BilanSol | null = null;
  const maintenant = d.maintenant ?? new Date();
  const date = d.date ?? d.jourDuRendezVous ?? aujourdhui(maintenant);
  let reglagesDAvant: ReglageEffectif[] | undefined;
  const contexte: Parameters<typeof planEnErreur>[4] = { environnement: (d.env.PONT_ENV ?? '').trim() || 'dev' };
  try {
    const environnement = lireEnvironnement(d.env.PONT_ENV);
    contexte.environnement = environnement.nom;
    reglagesDAvant = lireReglagesDAvant(d.racine, environnement);
    const source = lireSource(d.env.SOURCE_OTF);
    contexte.source_otf = source;
    const sourceMeteo = lireSourceMeteo(d.env.SOURCE_METEO);
    contexte.source_meteo = sourceMeteo;
    if (environnement.nom === 'prod' && (source === 'faux' || sourceMeteo === 'faux')) {
      throw new Error('PONT_ENV=prod avec SOURCE_OTF ou SOURCE_METEO à « faux » : des données inventées partiraient en prod. Refusé.');
    }
    if (d.date !== undefined && (environnement.nom !== 'dev' || sourceMeteo !== 'faux')) {
      throw new Error("--date ne sert qu'en dev avec SOURCE_METEO=faux (la prévision d'Open-Meteo part d'aujourd'hui).");
    }
    const prodReelle = environnement.nom === 'prod' && source === 'vrai';
    if (prodReelle) {
      if (!d.env.OTF_SAISON) throw new Error('OTF_SAISON est vide dans .env.');
      for (const n of ['zones', 'especes', 'solem'] as const) {
        if (!configPresente(d.racine, n, source)) throw new Error(`config/${n}.yaml manque : pas de plan.`);
      }
    }

    let plan: PlanOtf;
    if (d.lecture === 'cache') {
      const saison = Number(d.env.OTF_SAISON || '2027');
      const cache = lireCache(path.join(d.racine, 'donnees', `plan-otf-${source}.json`));
      if (!cache || cache.saison !== saison) throw new Error(`Aucun plan OTF gardé pour la saison ${saison} dans donnees/ : le plan n'appelle pas OTF, il attend le passage de 02 h 30.`);
      plan = cache;
    } else plan = (await chargerPlan(d.env, d.racine)).plan;

    const config = chargerConfigKc(d.racine, source, plan);
    contexte.vannes = config.zones.vannes;
    lu.zones = config.zones;
    lu.kcDuJour = (jour) => calculerKc(plan, config.zones, config.especes, config.methodes, jour);
    const fichierSolem = cheminConfig(d.racine, undefined, 'solem', source);
    const nomSolem = path.relative(d.racine, fichierSolem).replaceAll('\\', '/');
    if (!existsSync(fichierSolem)) throw new Error(`${nomSolem} manque : pas de plan.`);
    // Lot 29 : les réglages faits dans HA, par-dessus les fichiers. Abîmés : pas de plan.
    const depot = dossierActif(d.racine, source) !== null;
    const v = appliquerReglages(lireMemoire(d.racine, environnement.nom, depot), lireYaml(fichierSolem).toJS(), config.zones, depot);
    lu.solem = v.solem;
    lu.zones = v.zones;
    // La levée, le type d'arrosage et les engrais verts réglés dans HA changent aussi le calcul de chaque jour.
    lu.kcDuJour = (jour) => calculerKc(plan, v.zones, config.especes, config.methodes, jour);
    if (!v.solem) throw new Error(`${nomSolem} a ${v.erreurs.length} erreur(s) : ${v.erreurs.join(' ; ')}`);

    const meteo = await lireMeteo({ source: sourceMeteo, env: d.env, racine: d.racine, maintenant, ...(d.fetchMeteo ? { fetchImpl: d.fetchMeteo } : {}) }).catch((e: unknown) => {
      lu.meteo = null;
      throw e;
    });
    lu.meteo = meteo;
    // Lot 24 : le bilan d'abord (il ne lève jamais : en erreur, aucune vanne cultivée n'est proposée).
    if (d.bilan) bilan = await d.bilan(lu);
    const reference = d.type === 'mercredi' ? lireReference(d.racine, { otf: source, meteo: sourceMeteo, environnement: environnement.nom }) : null;
    const resultat = calculerPlan({
      type: d.type, date, calculeLe: maintenant, zones: v.zones, solem: v.solem, meteo, reference,
      heure: heureDuCalcul(date, maintenant),
      ...(d.type !== 'dimanche' ? { plansDeLaSemaine: lirePlansGardes(d.racine, { otf: source, meteo: sourceMeteo, environnement: environnement.nom }) } : {}),
      ...(d.bilan ? { bilan } : {}),
      ...(reference ? { changesDepuisDimanche: reglagesChanges(reference.reglages, v.effectifs) } : {}),
      kcDuJour: lu.kcDuJour,
      sources: { otf: source, environnement: environnement.nom },
    });
    const age = (maintenant.getTime() - Date.parse(plan.lueLe)) / 3_600_000;
    if (age > AGE_PLAN_OTF_ALERTE_H) resultat.alertes.unshift(`Plan OTF lu le ${plan.lueLe} (plus de ${AGE_PLAN_OTF_ALERTE_H} h) : les Kc peuvent être dépassés.`);
    // Lot 29 : la restriction d'eau d'abord (la fin d'une longue notification peut être coupée).
    resultat.alertes.unshift(...alertesPlage(v.solem, lu.programmesLus ?? null), ...v.alertes);
    Object.assign(resultat, { interdictions: texteCompare(v), reglages: v.effectifs, reglages_changes: reglagesChanges(reglagesDAvant, v.effectifs, v.definitions) });
    resultat.alertes.push(...v.avertissements.map((a) => `${nomSolem} : ${a}`));
    resultat.origine = d.origine ?? null;
    return { plan: resultat, cause: null, lu, bilan };
  } catch (e) {
    // Sans chemin du PC ni secret : le message part aussi dans HA.
    const brut = e instanceof Error ? e.message : 'erreur inconnue';
    const message = masquer(brut.split(d.racine + path.sep).join('').split(d.racine).join(''), d.env);
    if (!lu.zones) lu.erreur = message;
    return { plan: { ...planEnErreur(d.type, date, maintenant, message, contexte), origine: d.origine ?? null, ...(reglagesDAvant ? { reglages: reglagesDAvant } : {}) }, cause: e, lu, bilan };
  }
}

const mm = (v: number | null) => (v === null ? 'inconnu' : `${Math.round(v * 10) / 10} mm`);

/** Les lignes du journal : une synthèse, et le détail par vanne si demandé. */
export function lignesPlan(plan: PlanSemaine, detail: boolean): string[] {
  const lignes = [`Plan de la semaine (${plan.type}, ${plan.debut} → ${plan.fin}${plan.origine ? `, demandé par : ${QUI[plan.origine]}` : ''}, météo ${plan.source_meteo ?? '?'}, ${plan.methode === 'bilan' ? 'avec le bilan du sol' : 'sans bilan'}) : ${plan.erreur ? 'non calculé' : `${plan.stations} station(s) proposée(s), ${plan.sans_proposition.length} sans proposition, ${plan.observation.length} en observation`}.`];
  if (plan.erreur) lignes.push(`Plan non calculé : ${plan.erreur}`);
  else lignes.push(`Résumé : ${plan.resume}`);
  // Lot 27b : les jours choisis par le pont, avec la raison.
  if (!plan.erreur && plan.choix_jours === 'pont') {
    lignes.push("Jours choisis par le pont (proposés ; le pont n'envoie rien, HA seulement après « Valider ») :");
    for (const x of plan.envois) lignes.push(`  ${x.interrupteur} « ${x.programme} » : ${x.jours_texte || '0 min partout, jours inchangés'}${x.pourquoi_jours ? ` (${x.pourquoi_jours})` : ''}`);
    if (!plan.envois.length) lignes.push('  aucun programme proposé');
    // Lot 27c : la chaîne de nuit, avec les jours à écrire dans Solem (le lendemain du soir après minuit).
    if (plan.chaine_nuit) {
      const n = plan.chaine_nuit;
      lignes.push(`Chaîne de nuit (${n.debut} à ${n.fin_max} au plus, marge ${n.marge_min} min) : ${n.ligne}.`);
      for (const p of n.programmes) lignes.push(`  ${p.interrupteur} « ${p.programme} » : ${p.depart ? `${p.duree_min} min, ${p.depart} → ${p.fin}, jours dans Solem : ${p.weekdays.join(', ')}${p.apres_minuit ? ' (départ après minuit : le lendemain du soir)' : ''}` : p.statut}`);
    }
  }
  // Lot 26 (GE) : les heures de départ enchaînées, et ce qui n'est pas enchaîné (détail).
  if (!plan.erreur && plan.enchainement) {
    lignes.push(`Enchaînement (marge ${plan.enchainement.marge_min} min) : ${plan.enchainement.ligne}.`);
    if (detail) {
      for (const p of plan.enchainement.programmes) {
        lignes.push(`  ${p.interrupteur} « ${p.programme} » : ${p.statut === 'enchaine' ? `${p.duree_min} min par départ, ${p.departs.map((d, i) => `${d} → ${p.fins[i]}`).join(', ') || 'heures non proposées'}` : `${p.statut} (${p.motif})`}`);
      }
    }
  }
  if (plan.type === 'mercredi' && !plan.erreur) lignes.push(plan.a_proposer ? 'Mercredi : écart au-delà des seuils, nouvelle proposition.' : 'Mercredi : rien à proposer (plan maintenu ou pas de plan du dimanche).');
  if (detail) {
    for (const v of plan.vannes) {
      const ou = v.programme ? ` (« ${v.programme} », station ${v.station}, ${v.departs ?? '?'} départ(s), ${v.systeme} ${v.intensite_mm_h === null ? '?' : Math.round(v.intensite_mm_h * 100) / 100} mm/h${v.surface_lignes_m2 !== undefined ? ` sur ${v.surface_lignes_m2} m² de lignes d'arbres` : ''}${v.semis_direct ? `, ${semisLisible(v.semis_direct)}` : ''}${v.melange ? ', station en partie en levée' : ''})` : '';
      // Lot 24 : en version 2, le manque de départ, la cible et la version 1 (pour comparer), puis la vérification.
      const sol = v.methode === 'bilan' && v.manque_depart_mm !== null ? ` [bilan : manque de départ ${mm(v.manque_depart_mm)}, sol ${v.remplissage_depart_pct === null ? '?' : Math.round(v.remplissage_depart_pct)} %, cible ${mm(v.cible_mm)} ; version 1 : ${mm(v.besoin_brut_mm)}]` : '';
      const ver = v.manque_max_prevu_mm !== null ? ` ; manque prévu au plus ${mm(v.manque_max_prevu_mm)} (RAW ${mm(v.raw_mm)})${v.plan_juste ? ', plan juste' : ''}` : '';
      const freq = v.frequence ? ` ; jours demandés : dose ${v.frequence.dose}, sol ${v.frequence.sol ?? '?'}, écart ${v.frequence.ecart} → ${v.frequence.retenu} ; ${v.plafond_min} min au plus par arrosage${v.plafond_du_sol ? ' (sol)' : ''}` : '';
      if (v.situation === 'proposee') lignes.push(`  ${v.vanne} : besoin ${mm(v.besoin_mm)}${sol} → ${v.duree_min} min par départ${ou}${ver}${freq}${v.besoin_dimanche_mm !== null ? ` ; dimanche ${mm(v.besoin_dimanche_mm)}${v.depasse ? ', écart au-delà des seuils' : ''}` : ''}`);
      else if (v.situation === 'observation') lignes.push(`  ${v.vanne} : observation, besoin ${mm(v.besoin_mm)}${v.raison ? ` (${v.raison})` : ''}${ou}`);
      else if (v.raison === 'manque_inconnu') lignes.push(`  ${v.vanne} : sans proposition (${v.raison_manque ?? 'manque inconnu'}) ; version 1, pour information : ${mm(v.besoin_brut_mm)}`);
      else lignes.push(`  ${v.vanne} : sans proposition (${v.raison}), besoin ${mm(v.besoin_mm)}`);
    }
  }
  if (plan.reglages_changes?.length) lignes.push(`Réglages changés : ${plan.reglages_changes.join(' ; ')}`);
  for (const a of plan.alertes) lignes.push(`Alerte : ${a}`);
  return lignes;
}

export type OptionsPlan = {
  delaiMs?: number;
  fetchMeteo?: RequeteMeteo;
  horloge?: { maintenant(): number; dormir(ms: number): Promise<void> };
  /** Lot 22, IE : nouvelles tentatives si Open-Meteo est en panne (rendez-vous de la boucle seulement, pas le bouton). */
  reprises?: boolean;
  /** Lot 23 : relire les 7 jours d'avant et publier le bilan du sol (dimanche 18 h et bouton ; jamais le mercredi 7 h). */
  bilan?: boolean;
  /** Tests seulement : remplace Home Assistant (historique des vannes). */
  fetchHa?: RequeteHa;
  /** Session 9h : dernière tentative du dimanche, en minutes après le calcul ; absent : 105. */
  limiteDimancheMin?: number;
  /** Lot 25 : qui a demandé le calcul ; `rendez_vous` si absent. */
  origine?: OrigineCalcul;
};

/** Lot 29 : ce qu'il faut dire même quand aucun plan ne part : plage interdite, heures qui ne tiennent pas (et le début qui irait). */
const alertesARetenir = (plan: PlanSemaine) => plan.alertes.filter((a) => /plage interdite|heures non proposées|heures non proposés/i.test(a));

/**
 * Lot 25 : un recalcul (bouton ou `npm run plan`) sans proposition ne remplace jamais un plan valide encore en cours :
 * celui-ci est gardé (ni donnees/plan-<type>.json ni le plan publié ne changent) et republié avec le motif
 * (`recalcul_sans_proposition`), pour que HA le dise. Les rendez-vous (dimanche 18 h, mercredi 7 h) publient toujours :
 * HA attend leur plan, même en erreur ou maintenu.
 */
export function choisirPlanAPublier(racine: string, env: Environnement, plan: PlanSemaine, ecrire: (l: string) => void, aBlanc = false): { plan: PlanSemaine; garde: boolean } {
  if (plan.origine === null || plan.origine === 'rendez_vous' || !sansProposition(plan)) return { plan, garde: false };
  const valide = planValidePublie(racine, env, plan.date_du_calcul);
  // Le plan gardé doit couvrir toute la période demandée (dimanche soir : pas le plan de la semaine qui finit) et venir
  // de la même source OTF (faux ou vrai).
  if (!valide || valide.fin < plan.fin || valide.source_otf !== plan.source_otf) return { plan, garde: false };
  const motif = motifSansProposition(plan);
  ecrire(`Recalcul sans proposition (${motif}) : le plan valide calculé le ${valide.calcule_le} (${valide.type}, ${valide.debut} → ${valide.fin}) ${aBlanc ? 'serait gardé (à blanc)' : 'est gardé et republié'}.`);
  const refuse = { calcule_le: plan.calcule_le, type: plan.type, debut: plan.debut, fin: plan.fin, origine: plan.origine, motif, alertes: alertesARetenir(plan) };
  return { plan: { ...valide, recalcul_sans_proposition: refuse }, garde: true };
}

/** Lot 22, IE : nouvelles tentatives du calcul quand Open-Meteo est en panne, en minutes après le rendez-vous. */
export const REPRISES_METEO_MIN = [10, 20, 40, 60] as const;
/**
 * Dernière tentative permise, en minutes après le rendez-vous : dimanche 18 h + 105 = 19 h 45 (HA propose à 20 h),
 * mercredi 7 h + 120 = 9 h. Autres heures réglées (9h) : un quart d'heure avant la proposition du dimanche. Le changement d'heure tombe la nuit : jamais entre ces heures. Recalcul (lot 25) : jamais
 * de nouvelle tentative (il vient du bouton ou de la commande).
 */
export const LIMITE_REPRISES_MIN: Record<TypePlan, number> = { dimanche: 105, mercredi: 120, recalcul: 0 };

/**
 * La prochaine tentative après un échec à `maintenant` : la première heure prévue encore à venir, repoussée si
 * Open-Meteo demande d'attendre (`Retry-After`) ; `null` si elle tomberait après la limite (4 nouvelles tentatives au plus).
 */
export function prochaineTentative(rendezVous: Date, type: TypePlan, maintenant: number, attenteS: number | null, limiteMin = LIMITE_REPRISES_MIN[type]): Date | null {
  const prevue = REPRISES_METEO_MIN.map((m) => rendezVous.getTime() + m * 60_000).find((t) => t > maintenant);
  if (prevue === undefined) return null;
  const t = Math.max(prevue, attenteS === null ? 0 : maintenant + attenteS * 1000);
  return t <= rendezVous.getTime() + limiteMin * 60_000 ? new Date(t) : null;
}

const heureCourte = (d: Date) => d.toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' });

/**
 * Le type d'après le jour (heure de Paris) d'un instant de la boucle : dimanche → semaine suivante ; mercredi → du
 * mercredi au dimanche ; lot 25, un autre jour (bouton) → jours restants de la semaine en cours (`recalcul`).
 */
export function typeDuCalcul(instant: Date): TypePlan {
  return typeDuJour(aujourdhui(instant));
}

/**
 * La tâche de la boucle : plan OTF gardé (aucun appel à OTF), météo, calcul, donnees/, envoi.
 * Avec `reprises` (lot 22, IE) : Open-Meteo en panne (réseau, délai, 5xx ; jamais une 4xx) → le plan en erreur est
 * publié tout de suite (le capteur reste en erreur tant qu'aucune tentative n'a réussi), puis le calcul est refait
 * à +10, +20, +40 et +60 min, jamais après 19 h 45 le dimanche ni 9 h le mercredi.
 */
export async function tachePlan(appel: Appel, environnement: Environnement, reglages: ReglagesMqtt | null, rendezVous: Date, options: OptionsPlan = {}): Promise<void> {
  // Le type et les jours visés suivent le rendez-vous, pas l'heure où la tâche part vraiment.
  const type = typeDuCalcul(rendezVous);
  const limiteMin = type === 'dimanche' ? (options.limiteDimancheMin ?? LIMITE_REPRISES_MIN.dimanche) : LIMITE_REPRISES_MIN[type];
  const horloge = options.horloge ?? { maintenant: () => Date.now(), dormir: (ms: number) => new Promise<void>((r) => setTimeout(r, ms)) };
  // Lot 24 : le bilan du sol est calculé avant le plan, avec ce que le plan a lu (besoin version 2).
  const demandeBilan = (lu: EntreesBilan): DemandeBilan => ({
    racine: appel.racine, env: appel.env, date: aujourdhui(rendezVous), maintenant: new Date(horloge.maintenant()), entrees: lu, aBlanc: !reglages,
    ...(options.fetchHa ? { fetchHa: options.fetchHa } : {}), ...(options.fetchMeteo ? { fetchMeteo: options.fetchMeteo } : {}),
  });
  const calculer = () => preparerPlanDetail({
    racine: appel.racine, env: appel.env, type, maintenant: new Date(horloge.maintenant()), jourDuRendezVous: aujourdhui(rendezVous), lecture: 'cache',
    origine: options.origine ?? 'rendez_vous',
    ...(options.fetchMeteo ? { fetchMeteo: options.fetchMeteo } : {}), ...(options.bilan ? { bilan: (lu: EntreesBilan) => preparerBilanSol(demandeBilan(lu)) } : {}),
  });
  let { plan, cause, lu, bilan: bilanDuPlan } = await calculer();
  for (let tentative = 1; options.reprises && pannePassagere(cause); tentative += 1) {
    const suivante = prochaineTentative(rendezVous, type, horloge.maintenant(), cause.attenteS, limiteMin);
    if (!suivante) {
      if (tentative > 1) appel.ecrire(`Plan toujours non calculé après ${tentative} tentatives : le capteur reste en erreur.`);
      else appel.ecrire(`${cause.message} Pas de nouvelle tentative : trop tard (limite ${heureCourte(new Date(rendezVous.getTime() + limiteMin * 60_000))}).`);
      break;
    }
    const attente = cause.attenteS !== null ? ` (Open-Meteo demande d'attendre ${cause.attenteS} s)` : '';
    appel.ecrire(`${cause.message} Nouvelle tentative du calcul à ${heureCourte(suivante)} (heure de Paris)${attente}.`);
    if (tentative === 1 && reglages) {
      // Une seule fois, sans insister : HA voit l'erreur tout de suite. L'envoi final a ses propres essais.
      enregistrer(appel.racine, plan, appel.ecrire);
      retenirPlanPublie(appel.racine, environnement, plan, appel.ecrire);
      await publier(reglages, environnement, messagesPlan(environnement, plan), options.delaiMs).catch((e: unknown) => appel.ecrire(`${e instanceof Error ? e.message : 'envoi impossible'} Plan en erreur non envoyé.`));
    }
    const reste = suivante.getTime() - horloge.maintenant();
    if (reste > 0) await horloge.dormir(reste);
    // PC sorti de veille après la limite : pas de tentative en retard.
    const limite = rendezVous.getTime() + limiteMin * 60_000;
    if (horloge.maintenant() > limite) {
      appel.ecrire(`Réveil après ${heureCourte(new Date(limite))} : pas de nouvelle tentative, le capteur reste en erreur.`);
      break;
    }
    ({ plan, cause, lu, bilan: bilanDuPlan } = await calculer());
    if (!plan.erreur) appel.ecrire(`Calcul réussi à la ${tentative + 1}ᵉ tentative.`);
  }
  for (const l of lignesPlan(plan, false)) appel.ecrire(l);
  // Lot 24 : le bilan calculé avant le plan. Plan en erreur avant le bilan (météo en panne, config) : le bilan est fait
  // ici, comme au lot 23, avec ce que le plan a lu (aucune lecture d'OTF ; Open-Meteo relu seulement s'il n'est pas lu).
  const bilan = options.bilan ? (bilanDuPlan ?? await preparerBilanSol(demandeBilan(lu))) : null;
  if (bilan) for (const l of lignesBilan(bilan, false)) appel.ecrire(l);
  // Lot 25 : un recalcul sans proposition ne remplace pas un plan valide.
  const choix = choisirPlanAPublier(appel.racine, environnement, plan, appel.ecrire, !reglages);
  if (!reglages) {
    appel.ecrire("À blanc : le plan n'a pas été envoyé.");
    return;
  }
  if (!choix.garde) enregistrer(appel.racine, plan, appel.ecrire);
  retenirPlanPublie(appel.racine, environnement, choix.plan, appel.ecrire);
  // Un bilan en erreur ne remplace pas le dernier bon bilan (republié après un redémarrage de HA).
  if (bilan && bilan.erreur === null && !retenirBilanPublie(appel.racine, environnement, bilan)) appel.ecrire("donnees/ non modifiable : le dernier bilan publié n'est pas retenu.");
  const duPlan = messagesPlan(environnement, choix.plan);
  const duBilan = bilan ? messagesBilan(environnement, bilan) : { discovery: [], etats: [] };
  // Le capteur commun du plan reste le dernier état envoyé.
  const r = capteurReglages({ racine: appel.racine, env: appel.env, environnement });
  const messages = { discovery: [...duPlan.discovery, ...duBilan.discovery, r.discovery], etats: [r.etat, ...duBilan.etats, ...duPlan.etats] };
  for (let essai = 1; ; essai += 1) {
    try {
      await publier(reglages, environnement, messages, options.delaiMs);
      appel.ecrire(`${bilan ? 'Plan et bilan du sol envoyés' : 'Plan envoyé'} : ${messages.discovery.length} messages de discovery, ${messages.etats.length} états.`);
      return;
    } catch (e) {
      const texte = e instanceof Error ? e.message : 'envoi impossible';
      if (environnement.nom !== 'prod' || essai >= ESSAIS_ENVOI_PLAN) {
        appel.ecrire(`${texte} Envoi du plan abandonné.`);
        throw e;
      }
      appel.ecrire(`${texte} Nouvel envoi du plan dans 15 minutes.`);
      await horloge.dormir(PAUSE_ENVOI_PLAN_MS);
    }
  }
}

/** `npm run plan` : un calcul à la main, puis l'envoi (ou rien avec `--a-blanc`). Code 1 si le plan est en erreur. */
export async function commandePlan(appel: Appel, options: OptionsPlan = {}): Promise<number> {
  const { values } = parseArgs({ args: appel.args, options: { 'a-blanc': { type: 'boolean' }, mercredi: { type: 'boolean' }, date: { type: 'string' } } });
  const aBlanc = values['a-blanc'] ?? false;
  const ecrire = (ligne: string) => {
    const propre = masquer(ligne, appel.env);
    appel.ecrire(propre);
    if (!aBlanc) ecrireJournal(appel.racine, propre);
  };
  const environnement = lireEnvironnement(appel.env.PONT_ENV);
  if (values.date !== undefined && !isValidDateKey(values.date)) throw new Error('Date invalide : écrire --date=AAAA-MM-JJ, par exemple --date=2027-06-13.');
  // Réglages lus avant le calcul : un .env incomplet se voit tout de suite.
  const reglages = aBlanc ? null : lireReglagesMqtt(appel.env);
  const maintenant = options.horloge ? new Date(options.horloge.maintenant()) : new Date();
  const date = values.date ?? aujourdhui(maintenant);
  // Lot 25 : comme le bouton, le type suit le jour du calcul (dimanche, mercredi, sinon recalcul de la semaine en cours).
  const type: TypePlan = values.mercredi ? 'mercredi' : typeDuJour(date);
  // Lot 24 : le bilan du sol d'abord (besoin version 2), comme la boucle ; à blanc, rien n'est écrit dans donnees/.
  const { plan, lu, bilan: bilanDuPlan } = await preparerPlanDetail({
    racine: appel.racine, env: appel.env, type, lecture: 'charger', maintenant, origine: 'commande',
    ...(values.date !== undefined ? { date: values.date } : {}),
    ...(options.fetchMeteo ? { fetchMeteo: options.fetchMeteo } : {}),
    bilan: (entrees) => preparerBilanSol({
      racine: appel.racine, env: appel.env, date, maintenant, entrees, aBlanc,
      ...(options.fetchHa ? { fetchHa: options.fetchHa } : {}), ...(options.fetchMeteo ? { fetchMeteo: options.fetchMeteo } : {}),
    }),
  });
  const bilan = bilanDuPlan ?? await preparerBilanSol({
    racine: appel.racine, env: appel.env, date, maintenant, entrees: lu, aBlanc,
    ...(options.fetchHa ? { fetchHa: options.fetchHa } : {}), ...(options.fetchMeteo ? { fetchMeteo: options.fetchMeteo } : {}),
  });
  for (const l of lignesBilan(bilan, true)) ecrire(l);
  for (const l of lignesPlan(plan, true)) ecrire(l);
  const choix = choisirPlanAPublier(appel.racine, environnement, plan, ecrire, !reglages);
  if (!reglages) {
    ecrire("À blanc : rien n'a été envoyé ni écrit dans donnees/.");
    return plan.erreur ? 1 : 0;
  }
  if (!choix.garde) enregistrer(appel.racine, plan, ecrire);
  retenirPlanPublie(appel.racine, environnement, choix.plan, ecrire);
  if (bilan.erreur === null && !retenirBilanPublie(appel.racine, environnement, bilan)) ecrire("donnees/ non modifiable : le dernier bilan publié n'est pas retenu.");
  const duPlan = messagesPlan(environnement, choix.plan);
  const duBilan = messagesBilan(environnement, bilan);
  const r = capteurReglages({ racine: appel.racine, env: appel.env, environnement });
  const messages = { discovery: [...duPlan.discovery, ...duBilan.discovery, r.discovery], etats: [r.etat, ...duBilan.etats, ...duPlan.etats] };
  await publier(reglages, environnement, messages, options.delaiMs);
  ecrire(`Plan et bilan du sol envoyés : ${messages.discovery.length} messages de discovery, ${messages.etats.length} états.`);
  return plan.erreur ? 1 : 0;
}
