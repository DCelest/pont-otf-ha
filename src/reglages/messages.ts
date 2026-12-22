// Messages MQTT des réglages (docs/PROPOSITION-8.md § 4) : discovery et valeur de chaque entité, bouton « Revenir au
// fichier », capteur « Réglages » (interdictions et alertes). Le pont écoute `…/set`, il n'y écrit jamais.
import { discovery, APPAREIL_MODELE, type Message } from '../publication/messages.ts';
import { sujetDiscoveryReglage, sujetEcouteReglages, sujetReglage, sujetReglageSet, sujetReglages, type Environnement, type GenreEntite } from '../publication/sujets.ts';
import { etatMqtt, lisible, type Definition } from './definitions.ts';
import { nomRevenir, valeurMontree, type Memoire } from './memoire.ts';

export const ID_REVENIR = 'revenir_au_fichier';

function commun(env: Environnement, id: string, genre: GenreEntite, nom: string, icone: string) {
  const objet = `${env.noeud}_reglage_${id}`;
  return {
    name: nom, unique_id: objet, default_entity_id: `${genre}.${objet}`, command_topic: sujetReglageSet(env, id), retain: false, icon: icone, entity_category: 'config',
    // Pont arrêté : l'entité devient indisponible, un réglage ne se perd pas en silence.
    availability_topic: sujetEcouteReglages(env),
    device: { identifiers: [env.noeud], name: env.appareil, manufacturer: 'pont-otf-ha', model: APPAREIL_MODELE }, origin: { name: 'pont-otf-ha' },
  };
}

export function discoveryReglage(env: Environnement, d: Definition): Message {
  const config = {
    ...commun(env, d.id, d.genre, d.nom, d.icone), state_topic: sujetReglage(env, d.id),
    ...(d.genre === 'number' ? { min: d.min, max: d.max, step: d.pas ?? 1, mode: 'box', ...(d.unite ? { unit_of_measurement: d.unite } : {}) } : {}),
    ...(d.genre === 'select' ? { options: d.options!.map((o) => o.libelle) } : {}),
  };
  return { sujet: sujetDiscoveryReglage(env, d.genre, d.id), charge: JSON.stringify(config), retain: true };
}

export function discoveryRevenir(env: Environnement, depot = false): Message {
  return { sujet: sujetDiscoveryReglage(env, 'button', ID_REVENIR), charge: JSON.stringify({ ...commun(env, ID_REVENIR, 'button', depot ? `${nomRevenir(true)} des réglages` : 'Revenir au fichier (tous les réglages)', 'mdi:file-undo-outline'), payload_press: 'PRESS' }), retain: true };
}

export const discoveryReglages = (env: Environnement): Message =>
  // Sans expiration : « Valider » s'en sert, un vieux réglage vaut toujours.
  discovery(env, { objet: 'reglages', nom: 'Réglages faits dans Home Assistant', sujetEtat: sujetReglages(env), champ: 'nombre', icone: 'mdi:tune-variant', attributs: true, diagnostic: true, expire: null });

export const etatReglage = (env: Environnement, m: Memoire, defs: Definition[], d: Definition): Message => ({ sujet: sujetReglage(env, d.id), charge: etatMqtt(d, valeurMontree(m, defs, d)), retain: true });

export type EtatReglages = {
  nombre: number | null;
  /** Ce que le pont interdit maintenant, en clair, et le repère des vannes : comparé par HA à celui du plan avant tout envoi. */
  interdictions: string | null;
  /** Session 9d : quand il change, Home Assistant revient au mode à blanc jusqu'au premier plan validé. */
  repere_vannes: string | null;
  /** Session 9h : heures où Home Assistant propose le plan (HH:MM) ; le package les suit. `null` : pas lisibles, il garde les siennes. */
  heure_dimanche: string | null;
  heure_mercredi: string | null;
  reglages: Array<{ nom: string; valeur: string; fichier: string; le: string }>;
  alertes: string[];
  dernier_refus: { le: string; reglage: string; raison: string } | null;
};
export const messageReglages = (env: Environnement, e: EtatReglages): Message => ({ sujet: sujetReglages(env), charge: JSON.stringify(e), retain: true });

export const listeReglages = (m: Memoire, defs: Definition[]): EtatReglages['reglages'] =>
  defs.flatMap((d) => (m.valeurs[d.id] ? [{ nom: d.nom, valeur: lisible(d, m.valeurs[d.id]!.valeur), fichier: lisible(d, d.fichier), le: m.valeurs[d.id]!.le }] : []));
