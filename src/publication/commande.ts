// `npm start` (un passage ; en dev `-- --date=2027-06-15`), `npm run surveiller` (boucle quotidienne), `npm run ha:retirer` (dev seulement).
// Publie des capteurs, rien d'autre : aucune commande d'arrosage.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import type { RequeteFetch } from '../otf/client.ts';
import { appelsRecents } from '../otf/reprise.ts';
import { lireSource } from '../otf/source.ts';
import { isValidDateKey } from '../repris/dates.ts';
import type { Appel } from '../zones/commandes.ts';
import { estObjet, lireYaml } from '../zones/commun.ts';
import type { RequeteMeteo } from '../meteo/client.ts';
import { heuresEnService, limiteDimancheMin } from '../plan/heures-plan.ts';
import { discoveryPlanCommune, discoveryPlanVanne } from '../plan/messages.ts';
import { messagesPlanPublie, tachePlan } from '../plan/commande.ts';
import type { RequeteHa } from '../sol/historique-ha.ts';
import { discoveryBilanVanne, messagesBilanPublie } from '../sol/messages.ts';
import { creerGestion } from '../reglages/gestion.ts';
import { discoveryBoutonPlan, ecouter } from './bouton.ts';
import { ECART_MIN_MS, finDeNuit, prochainCalculPlan, prochainPassage, surveiller, type HorlogeBoucle } from './boucle.ts';
import { discoveryCommune, discoveryVanne, nomVanne } from './messages.ts';
import { lireReglagesMqtt, publier, retirer } from './mqtt.ts';
import { ecrireVannesPubliees, fichierVannes, lireVannesPubliees } from './memoire-vannes.ts';
import { preparerPassage, type Memoire, type Passage } from './passage.ts';
import { ecrireBilan, ecrireJournal, masquer, type Bilan } from './suivi.ts';
import { lireEnvironnement, sujetBilanVanne, sujetEtatPont, sujetPlanSemaine, sujetPlanVanne, type Environnement } from './sujets.ts';

export type OptionsEnvoi = {
  delaiMs?: number;
  /** Pour les tests : l'horloge et l'arrêt de la boucle. */
  horloge?: HorlogeBoucle;
  continuer?: () => boolean;
  /** Pour les tests : remplace la lecture OTF de la boucle. */
  fetchImpl?: RequeteFetch;
  /** Pour les tests : remplace Open-Meteo (plan de la semaine). */
  fetchMeteo?: RequeteMeteo;
  /** Pour les tests : remplace l'historique de Home Assistant (bilan du sol). */
  fetchHa?: RequeteHa;
};

/** Essais de lecture OTF d'un passage de la boucle : le premier et deux nouveaux. */
export const ESSAIS_LECTURE = 3;
export const PAUSE_LECTURE_MS = 30 * 60_000;
/** Broker injoignable en prod : nouvel envoi toutes les 15 min, pendant 90 min (02 h 30 → 04 h 00) au moins, et jusqu'à 04 h 00. */
export const PAUSE_ENVOI_MS = 15 * 60_000;
export const DUREE_ENVOI_MS = 90 * 60_000;
/** Republication après un redémarrage de HA : le dernier passage, s'il date de moins d'un jour (25 h : nuit du changement d'heure). */
export const AGE_REPUBLICATION_MS = 25 * 3_600_000;

const horlogeSysteme: HorlogeBoucle = { maintenant: () => Date.now(), dormir: (ms) => new Promise((r) => setTimeout(r, ms)) };

function verifierReglages(appel: Appel, aBlanc: boolean) {
  const environnement = lireEnvironnement(appel.env.PONT_ENV);
  if (environnement.nom === 'prod' && lireSource(appel.env.SOURCE_OTF) === 'faux') {
    throw new Error('PONT_ENV=prod avec SOURCE_OTF=faux : des données inventées partiraient en prod. Refusé.');
  }
  // Réglages lus avant OTF : un .env incomplet ne doit pas coûter d'appels à OTF.
  return { environnement, reglages: aBlanc ? null : lireReglagesMqtt(appel.env) };
}

function journal(appel: Appel, environnement: Environnement, p: Passage): void {
  appel.ecrire(`${new Date().toISOString()} · ${environnement.appareil} · état ${p.etat.etat} · Kc du ${p.etat.date_du_kc} · ${p.resultat?.vannes.length ?? 0} vannes`);
  if (p.depuisCache) appel.ecrire(`Plan du cache (lu le ${p.etat.derniere_lecture}, moins de 20 h) : OTF n'est pas relu au démarrage.`);
  if (p.etat.message) appel.ecrire(p.etat.message);
  if (p.vannes.retirees.length) appel.ecrire(`Vannes absentes de zones.yaml, capteurs retirés : ${p.vannes.retirees.join(', ')}.`);
}

type Reglages = ReturnType<typeof lireReglagesMqtt> | null;

async function envoyer(appel: Appel, environnement: Environnement, reglages: Reglages, p: Passage, options: OptionsEnvoi): Promise<void> {
  if (!reglages) {
    for (const m of [...p.discovery, ...p.etats]) appel.ecrire(`  ${m.sujet}${m.retain ? ' (retenu)' : ''} ${m.charge}`);
    appel.ecrire("À blanc : rien n'a été envoyé.");
    return;
  }
  const fichier = fichierVannes(appel.racine, environnement);
  const { actuelles } = p.vannes;
  // Avant l'envoi : anciennes et nouvelles, pour qu'un envoi interrompu n'oublie rien. Après : les actuelles.
  const retenir = (vannes: string[]) => {
    if (!actuelles.length) return;
    try {
      ecrireVannesPubliees(fichier, vannes);
    } catch {
      appel.ecrire("donnees/ non modifiable : la liste des vannes publiées n'est pas retenue.");
    }
  };
  retenir([...lireVannesPubliees(fichier), ...actuelles]);
  await publier(reglages, environnement, p, options.delaiMs);
  retenir(actuelles);
  appel.ecrire(`Envoyé : ${p.discovery.filter((m) => m.charge).length} messages de discovery, ${p.etats.length} états.`);
}

type Essais = Bilan['nouveaux_essais'] & { appels: number; envoyes: number | null; depuisCache: boolean };

const sansEssai = (): Essais => ({ lecture_otf: 0, envoi: 0, appels: 0, envoyes: null, depuisCache: false });

/** Les appels dont le bilan est déjà écrit : un échec ensuite ne l'efface pas. */
const bilanFait = new WeakSet<Appel>();

/** donnees/dernier-passage.json (lot 15, BC). Rien à blanc : ce n'est pas un passage. */
function noter(appel: Appel, aBlanc: boolean, maintenant: Date, environnement: Environnement, p: Passage | null, essais: Essais, erreur: string | null = null): void {
  if (aBlanc) return;
  bilanFait.add(appel);
  const propre = (t: string) => masquer(t, appel.env);
  const liste = (l: string[], nombre = l.length) => ({ nombre, texte: l.map(propre) });
  const message = erreur ?? p?.etat.message ?? null;
  const ecrit = ecrireBilan(appel.racine, {
    heure: maintenant.toISOString(),
    environnement: environnement.nom,
    // Envoi échoué : le fichier ne doit pas dire « ok » alors que HA n'a rien reçu.
    etat: erreur === null ? (p?.etat.etat ?? 'erreur') : 'erreur',
    calcule_le: p?.etat.calcule_le ?? null,
    date_du_kc: p?.etat.date_du_kc ?? null,
    derniere_lecture: p?.etat.derniere_lecture ?? null,
    plan_du_cache: p ? essais.depuisCache : null,
    vannes: p?.resultat?.vannes.length ?? null,
    messages_envoyes: essais.envoyes,
    a_traiter: p ? liste(p.alertes.a_traiter, p.alertes.nombre) : null,
    informations: p ? liste(p.alertes.informations) : null,
    nouveaux_essais: { lecture_otf: essais.lecture_otf, envoi: essais.envoi },
    appels_otf: {
      ce_passage: essais.appels,
      sur_23_h: appelsRecents(path.join(appel.racine, 'donnees', `lectures-otf-${p?.etat.source ?? 'vrai'}.json`), maintenant),
    },
    erreur: message === null ? null : propre(message),
  });
  if (!ecrit) appel.ecrire("donnees/ non modifiable : dernier-passage.json n'est pas écrit.");
}

const texteErreur = (e: unknown) => (e instanceof Error ? e.message : 'envoi impossible');

async function unPassage(appel: Appel, memoire: Memoire, aBlanc: boolean, options: OptionsEnvoi, date?: string): Promise<number> {
  const { environnement, reglages } = verifierReglages(appel, aBlanc);
  const p = await preparerPassage({ racine: appel.racine, env: appel.env, environnement, memoire, ...(date ? { date } : {}) });
  journal(appel, environnement, p);
  const essais = { ...sansEssai(), appels: p.appelsOtf, depuisCache: p.depuisCache };
  try {
    await envoyer(appel, environnement, reglages, p, options);
  } catch (e) {
    noter(appel, aBlanc, new Date(), environnement, p, essais, texteErreur(e));
    throw e;
  }
  noter(appel, aBlanc, new Date(), environnement, p, { ...essais, envoyes: reglages ? p.discovery.length + p.etats.length : null });
  return p.etat.etat === 'erreur' ? 1 : 0;
}

/**
 * Un passage de la boucle : jusqu'à deux nouveaux essais de lecture OTF, puis, en prod, de nouveaux envois
 * si le broker ne répond pas, sans relire OTF.
 */
async function passageDeBoucle(appel: Appel, memoire: Memoire, aBlanc: boolean, options: OptionsEnvoi, demarrage: boolean): Promise<void> {
  const horloge = options.horloge ?? horlogeSysteme;
  let reglagesLus: ReturnType<typeof verifierReglages>;
  try {
    reglagesLus = verifierReglages(appel, aBlanc);
  } catch (e) {
    noter(appel, aBlanc, new Date(horloge.maintenant()), lireEnvironnement(appel.env.PONT_ENV), null, sansEssai(), texteErreur(e));
    throw e;
  }
  const { environnement, reglages } = reglagesLus;
  const debut = horloge.maintenant();
  // Démarrage avant 02 h 30 : ses envois s'arrêtent avant, pour ne pas faire sauter la lecture de la nuit, qui
  // insistera elle-même jusqu'à 04 h 00. Sinon : 90 min au moins, et jusqu'à 04 h 00.
  const nuit = prochainPassage(new Date(debut + ECART_MIN_MS)).getTime();
  const finEnvois = nuit < finDeNuit(new Date(debut)).getTime() ? nuit - ECART_MIN_MS : Math.max(debut + DUREE_ENVOI_MS, finDeNuit(new Date(debut)).getTime());
  let p: Passage;
  const essais = sansEssai();
  const bilan = (erreur: string | null = null) => noter(appel, aBlanc, new Date(horloge.maintenant()), environnement, p, essais, erreur);
  for (let numero = 1; ; numero += 1) {
    try {
      p = await preparerPassage({
        racine: appel.racine,
        env: appel.env,
        environnement,
        memoire,
        maintenant: new Date(horloge.maintenant()),
        reutiliserCache: demarrage && numero === 1,
        essai: { numero, max: ESSAIS_LECTURE },
        limiterLectures: true,
        ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
      });
    } catch (e) {
      // Imprévu : le bilan de la veille ne doit pas rester en place.
      noter(appel, aBlanc, new Date(horloge.maintenant()), environnement, null, essais, texteErreur(e));
      throw e;
    }
    memoire.dernier = p;
    journal(appel, environnement, p);
    essais.lecture_otf = numero - 1;
    essais.appels += p.appelsOtf;
    essais.depuisCache = p.depuisCache;
    if (!p.reessayer) break;
    // En attendant, HA montre où on en est ; un échec d'envoi sera repris à la fin.
    let echec: string | null = null;
    try {
      if (reglages) {
        await envoyer(appel, environnement, reglages, p, options);
        essais.envoyes = p.discovery.length + p.etats.length;
      }
    } catch (e) {
      echec = texteErreur(e);
      essais.envoyes = null;
      appel.ecrire(echec);
    }
    bilan(echec);
    appel.ecrire(`Nouvel essai de lecture OTF dans 30 minutes (essai ${numero + 1} sur ${ESSAIS_LECTURE}).`);
    await horloge.dormir(PAUSE_LECTURE_MS);
  }
  for (;;) {
    try {
      await envoyer(appel, environnement, reglages, p, options);
      essais.envoyes = reglages ? p.discovery.length + p.etats.length : null;
      bilan();
      return;
    } catch (e) {
      essais.envoyes = null;
      bilan(texteErreur(e));
      if (environnement.nom !== 'prod' || horloge.maintenant() + PAUSE_ENVOI_MS > finEnvois) {
        appel.ecrire("Envoi abandonné jusqu'au prochain passage.");
        throw e;
      }
      appel.ecrire(`${e instanceof Error ? e.message : 'envoi impossible'} Nouvel envoi dans 15 minutes (OTF n'est pas relu).`);
      await horloge.dormir(PAUSE_ENVOI_MS);
      essais.envoi += 1;
    }
  }
}

/**
 * HA a redémarré, ou le broker est revenu (lot 21, IB) : les états des vannes ne sont pas retenus, HA les montrerait
 * « indisponibles » jusqu'à 02 h 30. Republie le dernier passage et le dernier plan, sans rien lire ni calculer. Un
 * passage de plus de 25 h n'est pas republié : republier relance les 36 h d'`expire_after`, un vieux Kc paraîtrait neuf.
 */
async function republier(appel: Appel, environnement: Environnement, reglages: NonNullable<Reglages>, memoire: Memoire, quoi: 'plan' | 'tout', options: OptionsEnvoi): Promise<void> {
  const maintenant = new Date((options.horloge ?? horlogeSysteme).maintenant());
  const duPlan = messagesPlanPublie(appel.racine, environnement, maintenant, memoire.dernier?.vannes.actuelles);
  // Lot 23 : le dernier bilan du sol (moins de 8 jours), avant les états du plan.
  const duBilan = messagesBilanPublie(appel.racine, environnement, maintenant, memoire.dernier?.vannes.actuelles);
  const plan = { discovery: [...duPlan.discovery, ...duBilan.discovery], etats: [...duBilan.etats, ...duPlan.etats] };
  const p = quoi === 'tout' ? memoire.dernier : undefined;
  if (!p || maintenant.getTime() - Date.parse(p.etat.calcule_le) >= AGE_REPUBLICATION_MS) {
    await publier(reglages, environnement, plan, options.delaiMs);
    appel.ecrire(`Plan de la semaine annoncé à Home Assistant : ${plan.discovery.length} messages de discovery, ${plan.etats.length} états.`);
    return;
  }
  appel.ecrire(`Home Assistant ou le broker a redémarré : capteurs republiés (calcul du ${p.etat.calcule_le}).`);
  // L'état du pont reste le dernier message.
  await envoyer(appel, environnement, reglages, { ...p, discovery: [...p.discovery, ...plan.discovery], etats: [...plan.etats, ...p.etats] }, options);
}

export async function commandePont(appel: Appel, options: OptionsEnvoi = {}): Promise<number> {
  const aBlanc = appel.args.includes('--a-blanc');
  const maintenant = () => new Date(options.horloge?.maintenant() ?? Date.now());
  const ecrire = (ligne: string) => {
    const propre = masquer(ligne, appel.env);
    appel.ecrire(propre);
    if (!aBlanc) ecrireJournal(appel.racine, propre, maintenant());
  };
  const suivi = { ...appel, ecrire };
  try {
    return await executer(suivi, options);
  } catch (e) {
    const message = e instanceof Error ? e.message : 'erreur inconnue';
    if (!aBlanc) {
      ecrireJournal(appel.racine, masquer(`Échec : ${message}`, appel.env), maintenant());
      // Un passage unique qui a déjà fait son bilan le garde ; sinon (réglage refusé), le dire dans le fichier.
      try {
        const environnement = lireEnvironnement(appel.env.PONT_ENV);
        if (!bilanFait.has(suivi)) noter(suivi, aBlanc, maintenant(), environnement, null, sansEssai(), message);
      } catch {
        // PONT_ENV illisible : le journal le dit.
      }
    }
    throw e;
  }
}

async function executer(appel: Appel, options: OptionsEnvoi): Promise<number> {
  const { values } = parseArgs({ args: appel.args, options: { 'a-blanc': { type: 'boolean' }, surveiller: { type: 'boolean' }, date: { type: 'string' } } });
  const memoire: Memoire = { jetonRefuse: false };
  const aBlanc = values['a-blanc'] ?? false;
  const { date } = values;
  if (date !== undefined) {
    // Essai en dev seulement : en prod et dans la boucle, le Kc est toujours celui du jour.
    if (lireEnvironnement(appel.env.PONT_ENV).nom !== 'dev' || values.surveiller) throw new Error('--date ne sert que pour un passage unique en dev.');
    if (!isValidDateKey(date)) throw new Error('Date invalide : écrire --date=AAAA-MM-JJ, par exemple --date=2027-06-15.');
  }
  if (!values.surveiller) return unPassage(appel, memoire, aBlanc, options, date);
  // Une faute dans .env s'affiche tout de suite, pas chaque nuit.
  const environnement = lireEnvironnement(appel.env.PONT_ENV);
  const reglages = aBlanc ? null : lireReglagesMqtt(appel.env);
  let demarrage = true;
  const optionsPlan = {
    ...(options.delaiMs === undefined ? {} : { delaiMs: options.delaiMs }),
    ...(options.horloge ? { horloge: options.horloge } : {}),
    ...(options.fetchMeteo ? { fetchMeteo: options.fetchMeteo } : {}),
    ...(options.fetchHa ? { fetchHa: options.fetchHa } : {}),
  };
  // Bouton de HA (lot 20, HC) : plusieurs appuis avant le prochain réveil = un seul calcul.
  let appui = false;
  // Au démarrage, après le premier passage : le plan seulement. Après un redémarrage de HA : tout (lot 21, IB).
  let aRepublier: 'plan' | 'tout' | null = reglages ? 'plan' : null;
  // Lot 29 : les réglages faits dans HA, reçus par la même connexion que le bouton, même pendant un calcul.
  const gestion = reglages ? creerGestion({ racine: appel.racine, env: appel.env, environnement, maintenant: () => new Date((options.horloge ?? horlogeSysteme).maintenant()), ecrire: appel.ecrire }) : null;
  /** Après un passage ou un calcul, la config a pu changer : les entités suivent. */
  const puisActualiser = async (travail: Promise<void>) => { try { await travail; } finally { gestion?.actualiser(); } };
  const ecoute = reglages ? ecouter(reglages, environnement, { appui: () => { appui = true; }, retour: () => { aRepublier = 'tout'; gestion?.actualiser(); } }, appel.ecrire, undefined, gestion) : null;
  const boucle = surveiller(
    () => {
      const premier = demarrage;
      demarrage = false;
      return puisActualiser(passageDeBoucle(appel, memoire, aBlanc, options, premier));
    },
    appel.ecrire,
    options.horloge,
    options.continuer,
    // Plan de la semaine (lot 19) : dimanche 18 h et mercredi 7 h, ou les heures réglées (9h) ; plan OTF gardé, aucun appel à OTF.
    [{
      nom: 'Calcul du plan',
      prochain: (apres) => prochainCalculPlan(apres, heuresEnService(appel.racine, appel.env)),
      horaire: () => { const h = heuresEnService(appel.racine, appel.env); return `${h.calcul_dimanche} ${h.mercredi}`; },
      // Lot 22, IE : Open-Meteo en panne → nouvelles tentatives (jusqu'à un quart d'heure avant la proposition le dimanche, 2 h le mercredi).
      // Lot 24 : le bilan du sol (7 jours relus) avant le plan, le dimanche ET le mercredi (besoin version 2).
      lancer: (instant) => puisActualiser(tachePlan(appel, environnement, reglages, instant, { ...optionsPlan, reprises: true, bilan: true, limiteDimancheMin: limiteDimancheMin(heuresEnService(appel.racine, appel.env)) })),
    }],
    [{
      nom: 'Calcul du plan à la main',
      enAttente: () => appui,
      lancer: () => {
        appui = false;
        appel.ecrire('Bouton « Recalculer le plan » : calcul demandé depuis Home Assistant.');
        // Lot 25 : le dimanche, la semaine suivante ; un autre jour, les jours restants de la semaine en cours
        // (mercredi : comparé au plan du dimanche), comme `npm run plan`. Sans proposition, un plan valide est gardé.
        // Sans nouvelle tentative si Open-Meteo est en panne : HA attend le résultat 5 min au plus (lot 22, IF).
        // Lot 23 : chaque appui relit aussi les 7 jours d'avant pour le bilan du sol.
        return puisActualiser(tachePlan(appel, environnement, reglages, new Date((options.horloge ?? horlogeSysteme).maintenant()), { ...optionsPlan, bilan: true, origine: 'bouton' }));
      },
    }, {
      nom: 'Envoi à Home Assistant',
      enAttente: () => aRepublier !== null,
      lancer: async () => {
        const quoi = aRepublier;
        aRepublier = null;
        if (reglages && quoi) await republier(appel, environnement, reglages, memoire, quoi, options);
      },
    }],
  );
  try {
    await boucle;
  } finally {
    await ecoute?.fermer();
  }
  return 0;
}

export async function commandeRetirer(appel: Appel, attenteMs?: number): Promise<number> {
  const environnement = lireEnvironnement(appel.env.PONT_ENV);
  if (environnement.nom !== 'dev') {
    appel.ecrire('Refusé : cette commande ne retire que les entités de développement (PONT_ENV=dev).');
    return 1;
  }
  const reglages = lireReglagesMqtt(appel.env);
  // Sans compter sur le broker (il peut ne rien rendre) : les vannes de zones.yaml, celles de l'exemple et celles
  // retenues dans donnees/, quelle que soit SOURCE_OTF. Vider un sujet qui n'existe pas est sans effet.
  const entites = new Set(lireVannesPubliees(fichierVannes(appel.racine, environnement)));
  for (const nom of ['zones.yaml', 'zones.exemple.yaml']) {
    const fichier = path.join(appel.racine, 'config', nom);
    if (!existsSync(fichier)) continue;
    try {
      const zones = lireYaml(fichier).toJS() as unknown;
      if (estObjet(zones) && Array.isArray(zones.vannes)) {
        for (const v of zones.vannes as unknown[]) if (estObjet(v) && typeof v.entite === 'string') entites.add(v.entite);
      }
    } catch {
      appel.ecrire(`config/${nom} illisible : ses capteurs ne sont retirés que si le broker les rend.`);
    }
  }
  const connus = [
    ...discoveryCommune(environnement).map((m) => m.sujet),
    ...discoveryPlanCommune(environnement).map((m) => m.sujet),
    discoveryBoutonPlan(environnement).sujet,
    ...[...entites].flatMap((e) => [...discoveryVanne(environnement, e), ...discoveryPlanVanne(environnement, e), ...discoveryBilanVanne(environnement, e)]).map((m) => m.sujet),
    sujetEtatPont(environnement),
    // États retenus du plan de la semaine.
    sujetPlanSemaine(environnement),
    ...[...entites].map((e) => sujetPlanVanne(environnement, nomVanne(e))),
    // États retenus du bilan du sol (lot 23).
    ...[...entites].map((e) => sujetBilanVanne(environnement, nomVanne(e))),
  ];
  const faits = await retirer(reglages, environnement, [...new Set(connus)], attenteMs);
  appel.ecrire(`${environnement.appareil} : ${faits.length} sujets vidés (capteurs retirés de Home Assistant).`);
  return 0;
}
