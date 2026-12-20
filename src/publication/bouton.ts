// Le bouton « Recalculer le plan » de Home Assistant (lot 20, HC ; décision FA). Seul sujet écouté par le pont :
// un appui relance le CALCUL du plan de la semaine et sa publication. Il n'arrose rien, n'envoie rien à Solem
// et n'appelle pas OTF. Connexion gardée ouverte par la boucle, reprise toute seule après une coupure.
import mqtt from 'mqtt';
import { erreurPropre, type ReglagesMqtt } from './mqtt.ts';
import type { Message } from './messages.ts';
import { sujetBoutonPlan, sujetDiscoveryBouton, sujetPermis, type Environnement } from './sujets.ts';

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

export type Ecoute = { fermer(): Promise<void> };

/** S'abonne au sujet du bouton, puis publie sa discovery : le bouton n'apparaît dans HA que si quelqu'un l'écoute. */
export function ecouterBouton(reglages: ReglagesMqtt, env: Environnement, surAppui: () => void, ecrire: (l: string) => void, repriseMs = REPRISE_MS): Ecoute {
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
  client.on('connect', () => {
    signale = false;
    const bouton = discoveryBoutonPlan(env);
    if (!sujetPermis(env, bouton.sujet)) return;
    client.subscribeAsync(sujetBoutonPlan(env), { qos: 1 }).then(() => client.publishAsync(bouton.sujet, bouton.charge, { qos: 1, retain: true })).catch(signaler);
  });
  client.on('message', (sujet, charge, paquet) => {
    if (estAppui(env, sujet, charge.toString(), paquet.retain)) surAppui();
  });
  return { fermer: async () => void (await client.endAsync(true)) };
}
