// Ce que le pont écoute, et rien d'autre. Connexion gardée ouverte par la boucle, reprise seule après une coupure.
// 1. Le bouton « Recalculer le plan » de Home Assistant (lot 20, HC ; décision FA) : un appui relance le CALCUL du
//    plan de la semaine et sa publication. Il n'arrose rien, n'envoie rien à Solem et n'appelle pas OTF.
// 2. « online » de Home Assistant (lot 21, IB) : il a redémarré et a perdu les états non retenus ; le pont les republie.
import mqtt from 'mqtt';
import { erreurPropre, type ReglagesMqtt } from './mqtt.ts';
import type { Message } from './messages.ts';
import { SUJET_STATUT_HA, sujetBoutonPlan, sujetDiscoveryBouton, sujetPermis, type Environnement } from './sujets.ts';

export const APPUI = 'PRESS';
const REPRISE_MS = 60_000;

export function discoveryBoutonPlan(env: Environnement): Message {
  const id = `${env.noeud}_recalculer_plan`;
  const config = {
    name: 'Recalculer le plan',
    unique_id: id,
    default_entity_id: `button.${id}`,
    command_topic: sujetBoutonPlan(env),
    payload_press: APPUI,
    retain: false,
    icon: 'mdi:calculator-variant-outline',
    device: { identifiers: [env.noeud], name: env.appareil, manufacturer: 'pont-otf-ha', model: 'Capteurs seulement' },
    origin: { name: 'pont-otf-ha' },
  };
  return { sujet: sujetDiscoveryBouton(env), charge: JSON.stringify(config), retain: true };
}

/** Un message retenu (vieil appui rejoué à la connexion), un autre sujet ou une autre charge ne compte pas. */
export function estAppui(env: Environnement, sujet: string, charge: string, retenu: boolean): boolean {
  return sujet === sujetBoutonPlan(env) && charge === APPUI && !retenu;
}

/** Home Assistant vient de démarrer. Un « online » retenu (rejoué à la connexion) ne dit rien de neuf. */
export function estRetourDeHa(sujet: string, charge: string, retenu: boolean): boolean {
  return sujet === SUJET_STATUT_HA && charge === 'online' && !retenu;
}

export type Ecoute = { fermer(): Promise<void> };

/** `retour` : HA a redémarré, ou la connexion au broker est revenue (un « online » a pu passer pendant la coupure). */
export type Reactions = { appui(): void; retour(): void };

/** S'abonne au sujet du bouton, puis publie sa discovery : le bouton n'apparaît dans HA que si quelqu'un l'écoute. */
export function ecouter(reglages: ReglagesMqtt, env: Environnement, sur: Reactions, ecrire: (l: string) => void, repriseMs = REPRISE_MS): Ecoute {
  const client = mqtt.connect(reglages.url, {
    clientId: `${env.racine}-bouton-${Math.random().toString(16).slice(2, 10)}`,
    reconnectPeriod: repriseMs,
    resubscribe: false,
    ...(reglages.utilisateur ? { username: reglages.utilisateur } : {}),
    ...(reglages.motDePasse ? { password: reglages.motDePasse } : {}),
  });
  // Une ligne par coupure, pas une par essai.
  let signale = false;
  const signaler = (e: unknown) => {
    if (signale) return;
    signale = true;
    ecrire(`Bouton « Recalculer le plan » : ${erreurPropre(e).message} Nouvel essai chaque minute.`);
  };
  client.on('error', signaler);
  let coupure = false;
  client.on('close', () => { coupure = true; });
  client.on('connect', () => {
    signale = false;
    if (coupure) sur.retour();
    coupure = false;
    // Abonnement à part : refusé par le broker, il n'empêche pas le bouton.
    client.subscribeAsync(SUJET_STATUT_HA, { qos: 1 }).catch(() => ecrire("Abonnement au démarrage de Home Assistant impossible : après un redémarrage, ses capteurs attendront le passage suivant."));
    const bouton = discoveryBoutonPlan(env);
    if (!sujetPermis(env, bouton.sujet)) return;
    client.subscribeAsync(sujetBoutonPlan(env), { qos: 1 }).then(() => client.publishAsync(bouton.sujet, bouton.charge, { qos: 1, retain: true })).catch(signaler);
  });
  client.on('message', (sujet, charge, paquet) => {
    if (estAppui(env, sujet, charge.toString(), paquet.retain)) sur.appui();
    if (estRetourDeHa(sujet, charge.toString(), paquet.retain)) sur.retour();
  });
  return { fermer: async () => void (await client.endAsync(true)) };
}
