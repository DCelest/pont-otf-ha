// Les messages MQTT du pont : discovery Home Assistant et états (SPEC § 7, entités de l'étape 5).
// Fonctions pures : rien n'est envoyé ici. Une valeur inconnue reste `null` (« unknown » dans HA), jamais 0.
import type { VanneJour } from '../kc/calcul.ts';
import type { Alertes } from './alertes.ts';
import { sujetAlertes, sujetDiscovery, sujetEtatPont, sujetOrphelines, sujetVanne, type Environnement } from './sujets.ts';

export type Message = { sujet: string; charge: string; retain: boolean };

/** Un capteur sans nouvelle valeur depuis 36 h devient indisponible dans HA : un pont arrêté se voit. */
export const EXPIRE_APRES_S = 36 * 3600;

/** Le « modèle » de l'appareil dans HA. */
export const APPAREIL_MODELE = 'Capteurs et réglages';

export type EtatPont = {
  etat: 'ok' | 'perime' | 'erreur';
  /** Date de la dernière lecture OTF réussie (ISO), `null` s'il n'y en a pas. */
  derniere_lecture: string | null;
  calcule_le: string;
  date_du_kc: string;
  saison: number | null;
  source: string | null;
  message: string | null;
};

/** `valve.exemple_serre_1` → `exemple_serre_1`. */
export function nomVanne(entite: string): string {
  return entite.replace(/^[a-z_]+\./, '').toLowerCase().replace(/[^a-z0-9_]/g, '_');
}

const arrondi = (v: number | null, chiffres: number) => (v === null ? null : Math.round(v * 10 ** chiffres) / 10 ** chiffres);
const enPourcent = (v: number | null) => (v === null ? null : arrondi(v * 100, 1));

export type Capteur = {
  objet: string;
  nom: string;
  sujetEtat: string;
  champ: string;
  icone: string;
  unite?: string;
  mesure?: boolean;
  attributs?: boolean;
  /** Attributs choisis dans le message d'état (sinon `attributs` : tout le message). */
  modeleAttributs?: string;
  diagnostic?: boolean;
  /** Secondes sans nouvelle valeur avant « indisponible » (défaut : EXPIRE_APRES_S) ; `null` : jamais. */
  expire?: number | null;
};

export function discovery(env: Environnement, c: Capteur): Message {
  const id = `${env.noeud}_${c.objet}`;
  const config = {
    name: c.nom,
    unique_id: id,
    default_entity_id: `sensor.${id}`,
    state_topic: c.sujetEtat,
    value_template: `{{ value_json.${c.champ} }}`,
    ...(c.expire === null ? {} : { expire_after: c.expire ?? EXPIRE_APRES_S }),
    icon: c.icone,
    ...(c.unite === undefined ? {} : { unit_of_measurement: c.unite }),
    ...(c.mesure ? { state_class: 'measurement' } : {}),
    ...(c.attributs ? { json_attributes_topic: c.sujetEtat } : {}),
    ...(c.modeleAttributs === undefined ? {} : { json_attributes_topic: c.sujetEtat, json_attributes_template: c.modeleAttributs }),
    ...(c.diagnostic ? { entity_category: 'diagnostic' } : {}),
    device: { identifiers: [env.noeud], name: env.appareil, manufacturer: 'pont-otf-ha', model: APPAREIL_MODELE },
    origin: { name: 'pont-otf-ha' },
  };
  return { sujet: sujetDiscovery(env, c.objet), charge: JSON.stringify(config), retain: true };
}

/** Les capteurs communs : état du pont, alertes, planches orphelines. */
export function discoveryCommune(env: Environnement): Message[] {
  return [
    discovery(env, { objet: 'etat', nom: 'État', sujetEtat: sujetEtatPont(env), champ: 'etat', icone: 'mdi:bridge', attributs: true }),
    discovery(env, { objet: 'alertes', nom: 'Alertes', sujetEtat: sujetAlertes(env), champ: 'nombre', icone: 'mdi:alert-circle-outline', attributs: true, diagnostic: true }),
    discovery(env, { objet: 'planches_orphelines', nom: 'Planches orphelines', sujetEtat: sujetOrphelines(env), champ: 'nombre', icone: 'mdi:help-circle-outline', attributs: true, diagnostic: true }),
  ];
}

export function discoveryVanne(env: Environnement, entite: string): Message[] {
  const v = nomVanne(entite);
  const sujetEtat = sujetVanne(env, v);
  return [
    discovery(env, { objet: `${v}_kc`, nom: `${v} Kc`, sujetEtat, champ: 'kc', icone: 'mdi:sprout', mesure: true, attributs: true }),
    discovery(env, { objet: `${v}_culture_principale`, nom: `${v} culture principale`, sujetEtat, champ: 'culture_principale', icone: 'mdi:carrot' }),
    discovery(env, {
      objet: `${v}_culture_kc_max`, nom: `${v} culture au Kc le plus haut`, sujetEtat, champ: 'culture_kc_max', icone: 'mdi:water-plus',
      modeleAttributs: "{{ {'kc': value_json.culture_kc_max_kc, 'surface_m2': value_json.culture_kc_max_surface_m2} | tojson }}",
    }),
    discovery(env, { objet: `${v}_part_cultivee`, nom: `${v} part cultivée`, sujetEtat, champ: 'part_cultivee', icone: 'mdi:grid', unite: '%', mesure: true }),
  ];
}

/** `aucune_culture` (rien à arroser) n'est pas `kc_inconnu` (une culture ou une série, mais un Kc manquant). */
export function situationVanne(v: VanneJour): 'ok' | 'aucune_culture' | 'kc_inconnu' {
  if (v.kc !== null) return 'ok';
  return v.aucuneCulture ? 'aucune_culture' : 'kc_inconnu';
}

export function etatVanne(env: Environnement, v: VanneJour, date: string): Message {
  const situation = situationVanne(v);
  const charge = {
    // Aucune culture : 0 publié (le capteur reste un nombre dans HA), dit par `situation`. Kc inconnu : `null`.
    kc: situation === 'aucune_culture' ? 0 : arrondi(v.kc, 3),
    culture_principale: v.culturePrincipale ?? (situation === 'aucune_culture' ? 'aucune' : null),
    part_cultivee: enPourcent(v.partCultivee),
    // Sans culture : « aucune », Kc 0 et 0 m², comme le Kc de la vanne. Kc d'une culture inconnu : tout `null`.
    culture_kc_max: v.cultureKcMax?.culture ?? (situation === 'aucune_culture' ? 'aucune' : null),
    culture_kc_max_kc: situation === 'aucune_culture' ? 0 : arrondi(v.cultureKcMax?.kc ?? null, 3),
    culture_kc_max_surface_m2: situation === 'aucune_culture' ? 0 : arrondi(v.cultureKcMax?.surfaceM2 ?? null, 1),
    date,
    vanne: v.entite,
    type: v.type,
    situation,
    kc_surface_connue: arrondi(v.kcSurfaceConnue, 3),
    part_inconnue: enPourcent(v.partInconnue),
    surface_cultivee_m2: arrondi(v.surfaceCultiveeM2, 1),
    engrais_vert_hors_calcul: { planches: v.engraisVertHorsCalcul.planches, surface_m2: arrondi(v.engraisVertHorsCalcul.surfaceM2, 1) },
    k_abri: v.kAbri,
    systeme: v.systeme,
    systemes_m2: v.systemes,
    en_reprise: v.enReprise,
    // Lot 28 : comptée dans le système des semis directs, et pourquoi.
    semis_direct: v.semisDirect ?? null,
    ...(v.melange ? { station_mixte: true } : {}),
  };
  return { sujet: sujetVanne(env, nomVanne(v.entite)), charge: JSON.stringify(charge), retain: false };
}

export function etatPont(env: Environnement, etat: EtatPont): Message {
  return { sujet: sujetEtatPont(env), charge: JSON.stringify(etat), retain: true };
}

export function etatAlertes(env: Environnement, a: Alertes): Message[] {
  const { planches_orphelines: orphelines, ...reste } = a;
  const nombre = orphelines === null ? null : orphelines.reduce((n, o) => n + o.planches + o.cultures_sur_jardin_entier, 0);
  return [
    { sujet: sujetAlertes(env), charge: JSON.stringify(reste), retain: false },
    { sujet: sujetOrphelines(env), charge: JSON.stringify({ nombre, jardins: orphelines }), retain: false },
  ];
}
