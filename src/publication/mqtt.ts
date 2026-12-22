// La connexion MQTT : une connexion courte par envoi. Seuls les sujets du pont passent (sujetPermis).
// L'adresse et le mot de passe ne sont jamais affichés.
import mqtt, { type MqttClient } from 'mqtt';
import type { Message } from './messages.ts';
import { PREFIXE_DISCOVERY, sujetPermis, type Environnement } from './sujets.ts';

export type ReglagesMqtt = { url: string; utilisateur: string | undefined; motDePasse: string | undefined };

/** HA s'abonne à l'état d'un capteur après avoir lu sa discovery : on lui laisse ce temps. */
export const DELAI_APRES_DISCOVERY_MS = 5000;
const DELAI_CONNEXION_MS = 10_000;
const DELAI_ENVOI_MS = 60_000;

export function lireReglagesMqtt(env: Record<string, string | undefined>): ReglagesMqtt {
  const url = (env.MQTT_URL ?? '').trim();
  if (!url || url.includes('adresse-du-broker')) throw new Error('MQTT_URL est vide dans .env (essai sans broker : ajouter --a-blanc).');
  if (!/^mqtts?:\/\/[^@\s]+$/.test(url)) {
    throw new Error('MQTT_URL doit avoir la forme mqtt://adresse:1883, sans nom ni mot de passe dedans.');
  }
  return { url, utilisateur: env.MQTT_UTILISATEUR || undefined, motDePasse: env.MQTT_MOT_DE_PASSE || undefined };
}

/** Une erreur MQTT sans adresse ni mot de passe. */
export function erreurPropre(e: unknown): Error {
  const code = (e as { code?: unknown } | null)?.code;
  if (code === 4 || code === 5 || code === 134 || code === 135) return new Error('Broker MQTT : connexion refusée (nom ou mot de passe).');
  return new Error(`Broker MQTT injoignable${typeof code === 'string' && /^[A-Z_]+$/.test(code) ? ` (${code})` : ''}.`);
}

async function avecConnexion<T>(reglages: ReglagesMqtt, env: Environnement, travail: (c: MqttClient) => Promise<T>): Promise<T> {
  let client: MqttClient;
  try {
    client = await mqtt.connectAsync(
      reglages.url,
      {
        clientId: `${env.racine}-${Math.random().toString(16).slice(2, 10)}`,
        reconnectPeriod: 0,
        connectTimeout: DELAI_CONNEXION_MS,
        ...(reglages.utilisateur ? { username: reglages.utilisateur } : {}),
        ...(reglages.motDePasse ? { password: reglages.motDePasse } : {}),
      },
      false,
    );
  } catch (e) {
    throw erreurPropre(e);
  }
  // Sans reconnexion, une coupure laisserait un envoi en attente pour toujours : on borne le tout.
  let echec: Error | null = null;
  let minuteur: NodeJS.Timeout | undefined;
  let surCoupure = () => {};
  const coupure = new Promise<never>((_, refuser) => {
    const abandonner = (e: Error) => {
      echec = e;
      refuser(e);
    };
    minuteur = setTimeout(() => abandonner(new Error('Broker MQTT : pas de réponse.')), DELAI_ENVOI_MS);
    client.on('error', (e) => abandonner(erreurPropre(e)));
    surCoupure = () => abandonner(new Error('Broker MQTT : connexion coupée.'));
    client.once('close', surCoupure);
  });
  coupure.catch(() => {});
  try {
    return await Promise.race([travail(client), coupure]);
  } finally {
    clearTimeout(minuteur);
    // Seulement notre écouteur : la bibliothèque a les siens.
    client.off('close', surCoupure);
    await client.endAsync(echec !== null);
  }
}

/** Tout est vérifié avant le premier envoi. */
function verifier(env: Environnement, messages: Message[]): void {
  for (const m of messages) if (!sujetPermis(env, m.sujet)) throw new Error(`Sujet MQTT interdit : ${m.sujet}`);
}

async function envoyer(client: MqttClient, messages: Message[]): Promise<void> {
  for (const m of messages) await client.publishAsync(m.sujet, m.charge, { qos: 1, retain: m.retain });
}

export async function publier(
  reglages: ReglagesMqtt,
  env: Environnement,
  groupes: { discovery: Message[]; etats: Message[] },
  delaiMs = DELAI_APRES_DISCOVERY_MS,
): Promise<void> {
  verifier(env, [...groupes.discovery, ...groupes.etats]);
  await avecConnexion(reglages, env, async (c) => {
    await envoyer(c, groupes.discovery);
    await new Promise((r) => setTimeout(r, delaiMs));
    await envoyer(c, groupes.etats);
  });
}

/**
 * Retire les entités de l'environnement : message vide retenu pour chaque sujet de discovery (ceux que
 * le broker a gardés et ceux passés en argument) et pour les états retenus (pont, plan de la semaine).
 */
export async function retirer(reglages: ReglagesMqtt, env: Environnement, connus: string[], attenteMs = 2000): Promise<string[]> {
  return avecConnexion(reglages, env, async (c) => {
    const sujets = new Set(connus);
    c.on('message', (sujet, charge) => {
      if (charge.length > 0 && sujetPermis(env, sujet)) sujets.add(sujet);
    });
    await c.subscribeAsync([`${PREFIXE_DISCOVERY}/sensor/${env.noeud}/+/config`, `${PREFIXE_DISCOVERY}/button/${env.noeud}/+/config`, `${env.racine}/etat`, `${env.racine}/plan_semaine`, `${env.racine}/plan/+`,
      // Réglages (lot 29). Jamais les `…/set` : le pont n'y écrit pas, et rien n'y est retenu.
      ...['time', 'switch', 'number', 'select'].map((g) => `${PREFIXE_DISCOVERY}/${g}/${env.noeud}/+/config`), `${env.racine}/reglage/+`, `${env.racine}/reglages`, `${env.racine}/reglages_ecoute`], { qos: 1 });
    await new Promise((r) => setTimeout(r, attenteMs));
    const liste = [...sujets].sort();
    const vides = liste.map((sujet) => ({ sujet, charge: '', retain: true }));
    verifier(env, vides);
    await envoyer(c, vides);
    return liste;
  });
}
