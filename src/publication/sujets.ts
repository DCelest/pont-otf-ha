// Sujets MQTT du pont (SPEC § 7) et garde-fou de publication.
// Le pont ne publie que ses messages de discovery et ses états : jamais un sujet de commande (`…/set`, ni celui
// de son propre bouton), jamais `garden/#`, jamais les sujets de la station météo. Il ne commande jamais une vanne.

export type NomEnv = 'dev' | 'prod';

export type Environnement = {
  nom: NomEnv;
  /** Début des sujets d'état. */
  racine: string;
  /** Nœud des sujets de discovery et début des identifiants d'entités. */
  noeud: string;
  appareil: string;
};

export const PREFIXE_DISCOVERY = 'homeassistant';

const ENVIRONNEMENTS: Record<NomEnv, Environnement> = {
  dev: { nom: 'dev', racine: 'pont-otf-dev', noeud: 'pont_otf_dev', appareil: 'Pont OTF (dev)' },
  prod: { nom: 'prod', racine: 'pont-otf', noeud: 'pont_otf', appareil: 'Pont OTF' },
};

export function lireEnvironnement(valeur: string | undefined): Environnement {
  const v = (valeur ?? '').trim() || 'dev';
  if (v !== 'dev' && v !== 'prod') throw new Error('PONT_ENV doit valoir « dev » ou « prod ».');
  return ENVIRONNEMENTS[v];
}

export const sujetDiscovery = (env: Environnement, objet: string) => `${PREFIXE_DISCOVERY}/sensor/${env.noeud}/${objet}/config`;
export const sujetEtatPont = (env: Environnement) => `${env.racine}/etat`;
export const sujetAlertes = (env: Environnement) => `${env.racine}/alertes`;
export const sujetOrphelines = (env: Environnement) => `${env.racine}/planches_orphelines`;
export const sujetVanne = (env: Environnement, v: string) => `${env.racine}/vanne/${v}`;
/** Plan de la semaine (lot 19) : un sujet commun et un par vanne. */
export const sujetPlanSemaine = (env: Environnement) => `${env.racine}/plan_semaine`;
export const sujetPlanVanne = (env: Environnement, v: string) => `${env.racine}/plan/${v}`;
/** Bilan du sol (lot 23) : un sujet par vanne (manque et remplissage). */
export const sujetBilanVanne = (env: Environnement, v: string) => `${env.racine}/bilan/${v}`;

/** Bouton « Recalculer le plan » (lot 20, HC) : sa discovery, et le sujet des appuis, que le pont écoute (il n'y écrit jamais). */
export const sujetDiscoveryBouton = (env: Environnement) => `${PREFIXE_DISCOVERY}/button/${env.noeud}/recalculer_plan/config`;
export const sujetBoutonPlan = (env: Environnement) => `${env.racine}/recalculer_plan`;

/**
 * Réglages depuis HA (lot 29, PROPOSITION-8 § 4). Le pont publie `reglage/<id>` (la valeur) et ÉCOUTE `reglage/<id>/set`, où
 * il n'écrit jamais. `reglages` : le capteur commun. `reglages_ecoute` : « online » tant que le pont écoute.
 */
export type GenreEntite = 'time' | 'switch' | 'number' | 'select' | 'button';
export const sujetDiscoveryReglage = (env: Environnement, genre: GenreEntite, id: string) => `${PREFIXE_DISCOVERY}/${genre}/${env.noeud}/reglage_${id}/config`;
export const sujetReglage = (env: Environnement, id: string) => `${env.racine}/reglage/${id}`;
export const sujetReglageSet = (env: Environnement, id: string) => `${env.racine}/reglage/${id}/set`;
export const sujetReglages = (env: Environnement) => `${env.racine}/reglages`;
export const sujetEcouteReglages = (env: Environnement) => `${env.racine}/reglages_ecoute`;
/** Les seules entités réglables, une famille par ligne, avec leur genre. Rien d'autre ne se publie comme réglage. */
const REGLAGES_PERMIS: ReadonlyArray<[GenreEntite, string]> = [
  ['time', 'heure_limite|debut_jour|debut_nuit|fin_nuit|plage_de|plage_a'],
  ['switch', 'plage_active|arroser_engrais_verts|interdit_(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)'],
  ['number', 'ecart_max_[a-z0-9_]+|duree_max_[a-z0-9_]+|surface_lignes_[a-z0-9_]+|semis_jours|kc_max_part_min'],
  ['select', 'ordre_(?:jour|nuit)_[1-9][0-9]?|type_arrosage_[a-z0-9_]+'],
  ['button', 'revenir_au_fichier'],
];

/** Home Assistant y dit « online » quand il a (re)démarré (lot 21, IB). Écouté seulement, jamais écrit (`sujetPermis`). */
export const SUJET_STATUT_HA = `${PREFIXE_DISCOVERY}/status`;

/** Vrai seulement pour les sujets du pont, dans son environnement. */
export function sujetPermis(env: Environnement, sujet: string): boolean {
  const discovery = new RegExp(`^${PREFIXE_DISCOVERY}/sensor/${env.noeud}/[a-z0-9_]+/config$`);
  const etat = new RegExp(`^${env.racine}/(etat|alertes|planches_orphelines|plan_semaine|vanne/[a-z0-9_]+|plan/[a-z0-9_]+|bilan/[a-z0-9_]+)$`);
  if (discovery.test(sujet) || etat.test(sujet) || sujet === sujetDiscoveryBouton(env)) return true;
  if (sujet === sujetReglages(env) || sujet === sujetEcouteReglages(env)) return true;
  return REGLAGES_PERMIS.some(([genre, id]) => new RegExp(`^${PREFIXE_DISCOVERY}/${genre}/${env.noeud}/reglage_(${id})/config$`).test(sujet)
    || (genre !== 'button' && new RegExp(`^${env.racine}/reglage/(${id})$`).test(sujet)));
}
