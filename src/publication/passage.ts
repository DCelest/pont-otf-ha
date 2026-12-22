// Un passage du pont : lire OTF, calculer le Kc du jour, préparer les messages. N'envoie rien lui-même.
// Si OTF ne répond pas, le dernier plan lu (donnees/) est republié et marqué `perime` ; quand la boucle abandonne
// après ses nouveaux essais, l'état passe à `erreur` (lot 14, AE).
import path from 'node:path';
import { calculerKc, type ResultatKc, type Zones } from '../kc/calcul.ts';
import { aujourdhui } from '../kc/commande.ts';
import { chargerConfigKc } from '../kc/config.ts';
import type { Especes } from '../kc/especes.ts';
import { alerteOrigine, configPresente } from '../reglages/depot.ts';
import { zonesReglees } from '../reglages/gestion.ts';
import type { RequeteFetch } from '../otf/client.ts';
import { ErreurOtf } from '../otf/erreurs.ts';
import { lireCache, lireEtRanger, type PlanOtf } from '../otf/lecture.ts';
import { cacheRecent, reserverLecture, type Reservation } from '../otf/reprise.ts';
import { creerClient, lireSource, type Source } from '../otf/source.ts';
import { construireAlertes, type Alertes } from './alertes.ts';
import { discoveryCommune, discoveryVanne, etatAlertes, etatPont, etatVanne, nomVanne, type EtatPont, type Message } from './messages.ts';
import { fichierVannes, lireVannesPubliees } from './memoire-vannes.ts';
import { discoveryPlanVanne } from '../plan/messages.ts';
import { sujetPlanVanne, type Environnement } from './sujets.ts';

/** Ce qui survit d'un passage à l'autre dans la boucle : après un 401, plus aucun essai. */
export type Memoire = {
  jetonRefuse: boolean;
  /** Le dernier passage préparé : republié si HA redémarre (lot 21, IB), sans relire OTF ni recalculer. */
  dernier?: Passage;
};

export type DemandePassage = {
  racine: string;
  env: Record<string, string | undefined>;
  environnement: Environnement;
  memoire: Memoire;
  maintenant?: Date;
  /** Jour du Kc (`AAAA-MM-JJ`), pour un essai en dev ; par défaut le jour à la ferme. */
  date?: string;
  /** Pour les tests : remplace la lecture OTF. */
  fetchImpl?: RequeteFetch;
  /** Démarrage de la boucle : un plan de moins de 20 h n'est pas relu dans OTF. */
  reutiliserCache?: boolean;
  /** Boucle : numéro de l'essai de lecture en cours, et nombre d'essais au plus. */
  essai?: { numero: number; max: number };
  /** Boucle : compter les appels à OTF dans donnees/ et s'arrêter au plafond. */
  limiterLectures?: boolean;
};

export type Passage = {
  discovery: Message[];
  etats: Message[];
  etat: EtatPont;
  resultat: ResultatKc | null;
  /** La lecture a échoué d'une façon qui peut passer, et il reste un essai. */
  reessayer: boolean;
  /** Plan repris du cache au démarrage, sans appel à OTF. */
  depuisCache: boolean;
  alertes: Alertes;
  /** Appels partis vers OTF à ce passage. */
  appelsOtf: number;
  /** Vannes dont les capteurs sont publiés à ce passage (vide : rien de calculé), et celles retirées. */
  vannes: { actuelles: string[]; retirees: string[] };
};

const MESSAGE_401 = 'Jeton OTF refusé (401) : aucun nouvel essai. Recréer la clé OTF, puis relancer le pont.';

type Lecture = { plan: PlanOtf | null; frais: boolean; message: string | null; reessayable: boolean; depuisCache: boolean; appels: number };

/** Une panne qui peut passer toute seule (réseau, 5xx, limite à la seconde ou à la minute) : nouvel essai utile. */
function peutPasser(e: unknown): boolean {
  if (!(e instanceof ErreurOtf)) return false;
  if (e.code === 'statut') return (e.statut ?? 0) >= 500;
  if (e.code === 'limite-atteinte') return !e.message.includes('rate_limit_day');
  return ['reseau', 'delai', 'forme', 'page-manquante'].includes(e.code);
}

async function lire(d: DemandePassage, source: Source, saison: number, instant: Date): Promise<Lecture> {
  const fichier = path.join(d.racine, 'donnees', `plan-otf-${source}.json`);
  if (d.reutiliserCache) {
    const recent = cacheRecent(fichier, saison, instant);
    if (recent) return { plan: recent, frais: true, message: null, reessayable: false, depuisCache: true, appels: 0 };
  }
  let message: string;
  let reessayable = false;
  let appels = 0;
  if (d.memoire.jetonRefuse) message = MESSAGE_401;
  else {
    let reservation: Reservation | null = null;
    let client: ReturnType<typeof creerClient> | undefined;
    try {
      client = creerClient(source, d.env, d.racine, d.fetchImpl);
      if (d.limiterLectures) {
        try {
          reservation = reserverLecture(path.join(d.racine, 'donnees', `lectures-otf-${source}.json`), instant);
        } catch {
          throw new Error("donnees/ n'est pas modifiable : OTF n'est pas lu (le quota ne serait plus compté). Vérifier les droits du dossier.");
        }
        if (!reservation) throw new Error("Trop d'appels à OTF sur les dernières 23 h : pas de lecture, pour garder le quota.");
      }
      const plan = await lireEtRanger(client, saison, fichier);
      return { plan, frais: true, message: null, reessayable: false, depuisCache: false, appels: client.appels };
    } catch (e) {
      if (e instanceof ErreurOtf && e.code === 'jeton-refuse') {
        d.memoire.jetonRefuse = true;
        message = MESSAGE_401;
      } else {
        reessayable = peutPasser(e);
        message = `Lecture OTF échouée : ${e instanceof Error ? e.message : 'erreur inattendue'}`;
      }
    } finally {
      appels = client?.appels ?? 0;
      try {
        reservation?.terminer(client?.appels ?? 0);
      } catch {
        // La note prévue reste en place : le compte est surestimé, jamais sous-estimé.
      }
    }
  }
  const cache = lireCache(fichier);
  return { plan: cache && cache.saison === saison ? cache : null, frais: false, message, reessayable, depuisCache: false, appels };
}

export async function preparerPassage(d: DemandePassage): Promise<Passage> {
  const instant = d.maintenant ?? new Date();
  const date = d.date ?? aujourdhui(instant);
  const env = d.environnement;
  const discovery = discoveryCommune(env);
  const etat: EtatPont = { etat: 'erreur', derniere_lecture: null, calcule_le: instant.toISOString(), date_du_kc: date, saison: null, source: null, message: null };
  const messages: string[] = [];
  const informations: string[] = [];
  let plan: PlanOtf | undefined;
  let zones: Zones | undefined;
  let especes: Especes | undefined;
  let resultat: ResultatKc | null = null;
  let reessayer = false;
  let depuisCache = false;
  let appelsOtf = 0;

  try {
    const source = lireSource(d.env.SOURCE_OTF);
    etat.source = source;
    // En prod avec le vrai plan, rien n'est deviné : ni la saison, ni les vannes et espèces de la ferme.
    const prodReelle = env.nom === 'prod' && source === 'vrai';
    if (prodReelle && !d.env.OTF_SAISON) throw new Error('OTF_SAISON est vide dans .env.');
    const saison = Number(d.env.OTF_SAISON || '2027');
    if (!Number.isInteger(saison)) throw new Error('OTF_SAISON doit être une année, par exemple 2027.');
    etat.saison = saison;
    if (prodReelle) {
      for (const n of ['zones', 'especes'] as const) {
        if (!configPresente(d.racine, n, source)) throw new Error(`config/${n}.yaml manque : rien n'est calculé.`);
      }
    }

    const lecture = await lire(d, source, saison, instant);
    etat.message = lecture.message;
    depuisCache = lecture.depuisCache;
    appelsOtf = lecture.appels;
    reessayer = lecture.reessayable && d.essai !== undefined && d.essai.numero < d.essai.max;
    if (lecture.message) messages.push(lecture.message);
    if (lecture.plan) {
      plan = lecture.plan;
      etat.derniere_lecture = plan.lueLe;

      // Un jardin sans vanne (futur jardin) n'empêche pas de publier : il part dans les alertes.
      const config = chargerConfigKc(d.racine, source, plan, (m) => messages.push(m));
      const reglees = zonesReglees({ racine: d.racine, environnement: env }, source, config.zones);
      zones = reglees.zones;
      if (reglees.message) informations.push(reglees.message);
      const origine = alerteOrigine(d.racine, source);
      if (origine) informations.push(origine);
      especes = config.especes;
      resultat = calculerKc(plan, zones, especes, config.methodes, date);
      // La boucle qui abandonne (plus d'essai) le dit : `erreur`, même si les Kc du dernier plan sont republiés.
      etat.etat = lecture.frais ? 'ok' : d.essai && !reessayer ? 'erreur' : 'perime';
    }
  } catch (e) {
    etat.message = e instanceof Error ? e.message : 'erreur inconnue';
    messages.push(etat.message);
    resultat = null;
  }

  // Une vanne retirée ou renommée : sa discovery est vidée. Sans calcul valide, on ne retire rien.
  const actuelles = resultat?.vannes.map((v) => nomVanne(v.entite)) ?? [];
  const retirees = actuelles.length ? lireVannesPubliees(fichierVannes(d.racine, env)).filter((v) => !actuelles.includes(v)) : [];

  if (retirees.length) informations.push(`Capteurs retirés de Home Assistant (vanne absente de zones.yaml) : ${retirees.join(', ')}.`);
  const alertes = construireAlertes({
    date,
    messages,
    ...(informations.length ? { informations } : {}),
    saison: etat.saison,
    ...(plan ? { plan } : {}),
    ...(zones ? { zones } : {}),
    ...(especes ? { especes } : {}),
    ...(resultat ? { resultat } : {}),
  });
  const etats = etatAlertes(env, alertes);
  for (const v of resultat?.vannes ?? []) {
    discovery.push(...discoveryVanne(env, v.entite));
    etats.push(etatVanne(env, v, date));
  }
  for (const v of retirees) {
    discovery.push(...[...discoveryVanne(env, v), ...discoveryPlanVanne(env, v)].map((m) => ({ ...m, charge: '' })));
    // L'état retenu de son plan de la semaine aussi.
    etats.push({ sujet: sujetPlanVanne(env, v), charge: '', retain: true });
  }
  // En dernier : si la connexion coupe au milieu, HA ne reçoit pas un « ok » trompeur.
  etats.push(etatPont(env, etat));
  return { discovery, etats, etat, resultat, reessayer, depuisCache, alertes, appelsOtf, vannes: { actuelles, retirees } };
}
