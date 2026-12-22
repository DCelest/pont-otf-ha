// config/solem.yaml : correspondance vanne → (programmateur, programme, station) et départs déclarés (lot 19, GC ;
// docs/PROPOSITION-6.md § 4.2). Le pont lit ce fichier pour bâtir le plan ; il n'envoie rien à Solem.
// Le vrai fichier est privé (non suivi) ; le modèle suivi est config/solem.exemple.yaml (valeurs inventées).
import { estTelephone, lireHeuresPlan, type HeuresPlan } from './heures-plan.ts';
import { isValidDateKey } from '../repris/dates.ts';
import { estObjet } from '../zones/commun.ts';
import type { FrequenceSysteme, ReglagesFrequence } from './frequence.ts';
import { JOURS_SEMAINE, type Departs, type JourSemaine, type JoursDepart } from './departs.ts';

/** Contrôle de forme de HA (§ 4.4) : une durée entre 0 et 240 min. Le pont ne propose jamais plus. */
export const MINUTES_MAX_PERMIS = 240;

export type StationSolem = { vanne: string; station: number };
export type ProgrammeSolem = {
  interrupteur: string;
  programme: string;
  departs: Departs;
  /** Lot 27b : vrai si « departs » n'est pas écrit (permis seulement avec `choix_jours: pont`). */
  departs_absents?: boolean;
  /** `null` seulement pour un programme en observation. */
  minutes_min: number | null;
  minutes_max: number | null;
  ouverture_max_min: number | null;
  observation_seulement: boolean;
  stations: StationSolem[];
  /** Lot 27c-bis : le capteur de programmation du programmateur dans HA, s'il ne suit pas le nom de l'interrupteur. */
  capteur_programmation?: string;
};

/**
 * Lot 27c-bis : le capteur de HA qui montre les programmes de ce programmateur (jours, heures, durées) : celui de
 * solem.yaml, sinon le nom que l'intégration Solem donne en français. `null` : pas déductible.
 */
export function capteurProgrammation(p: { interrupteur: string; capteur_programmation?: string }): string | null {
  const nom = /^switch\.([a-z0-9_]+)_arrosage_active$/.exec(p.interrupteur)?.[1];
  return p.capteur_programmation ?? (nom ? `sensor.${nom}_programmation` : null);
}

export type ReglagesPlan = {
  /** Part de la pluie prévue comptée (Q-C : 0,5). */
  part_pluie_prevue: number;
  /** Seuils du recalcul du mercredi (FB) : écart > `ecart_pct` % ET ≥ `ecart_mm` mm. */
  mercredi: { ecart_pct: number; ecart_mm: number };
  /** 0.16.0 : alerte si la culture au Kc le plus haut reçoit moins que cette part de son besoin (%). Absent : 80. 0 : jamais d'alerte. */
  kc_max_part_min_pct?: number;
  /** Session 9h : heures du calcul et de la proposition (heures-plan.ts). Absent : dimanche 18 h et 20 h, mercredi 7 h. Lu à part, ne change aucune durée. */
  heures_plan?: Partial<HeuresPlan>;
  /** Session 9h : `notify.mobile_app_…`, seulement pour préparer le package Home Assistant. */
  telephone?: string;
};
/** Un programme désigné par son programmateur et son nom exact dans Solem. */
export type RefProgramme = { interrupteur: string; programme: string };
/**
 * Lot 26 (GE, docs/PROPOSITION-6.md § 10) : enchaînement des programmateurs pour que la pompe commune tourne d'une
 * traite. `ordre` : les programmes enchaînés, dans l'ordre ; `exclus` : ceux qui gardent leurs heures (vergers de nuit).
 */
export type ReglagesEnchainement = {
  ordre: RefProgramme[];
  exclus: RefProgramme[];
  /** Minutes entre la fin d'un programme et le départ du suivant (Q-GE2 : 2). */
  marge_min: number;
  /** Heure de départ de chaque vague (Q-GE6) ; `null` : les heures déclarées du premier programme de `ordre`. */
  debut: string[] | null;
  /** Fin d'arrosage au plus tard (Q-GE4) ; `null` : seul le passage de minuit est refusé. */
  heure_limite: string | null;
  /** Lot 27c : la chaîne de nuit des vergers (seulement avec `choix_jours: pont`) ; absente : pas de chaîne de nuit. */
  nuit?: ReglagesNuit;
  /** Lot 29 : restriction d'eau, la même tous les jours, pour toutes les chaînes (seulement avec `choix_jours: pont`). Absente : aucune. */
  plage_interdite?: PlageInterdite;
};
/** `de` et `a` peuvent rester vides tant que la plage n'est pas active. */
export type PlageInterdite = { de: string | null; a: string | null; active: boolean };
/** Lot 27c (docs/PROPOSITION-7.md § 3.2) : programmes de nuit, à la suite, entre `debut` (le soir) et `fin` (le matin). */
export type ReglagesNuit = { ordre: RefProgramme[]; debut: string; fin: string; marge_min: number };
export type Solem = {
  reglages: ReglagesPlan;
  programmes: ProgrammeSolem[];
  /** `null` : pas d'enchaînement (bloc absent, `actif: false`, ou mal écrit : avertissement), les heures ne changent pas. */
  enchainement: ReglagesEnchainement | null;
  /**
   * Lot 27b (docs/PROPOSITION-7.md § 4) : qui choisit les jours d'arrosage. `declare` (ou absent) : le maraîcher, dans
   * « departs », comme avant. `pont` : le pont, pour les programmes de la chaîne (`enchainement.ordre`).
   */
  choix_jours: 'declare' | 'pont';
  /** Réglages de fréquence ; `null` en `declare`. */
  frequence: ReglagesFrequence | null;
};

export type ValidationSolem = { solem: Solem | null; erreurs: string[]; avertissements: string[] };

const entier = (v: unknown, min: number, max = Infinity): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
const HEURE = /^([01]\d|2[0-3]):[0-5]\d$/;
const nombre = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

function lireJours(v: unknown, ou: string, erreurs: string[], avertissements: string[]): JoursDepart | null {
  if (v === 'tous') return 'tous';
  if (Array.isArray(v)) {
    if (v.length === 0 || !v.every((j) => typeof j === 'string' && (JOURS_SEMAINE as readonly string[]).includes(j))) {
      erreurs.push(`${ou} : « jours » en liste doit nommer des jours (lundi … dimanche).`);
      return null;
    }
    return [...new Set(v as JourSemaine[])];
  }
  if (estObjet(v)) {
    if (!entier(v.tous_les, 1, 31)) {
      erreurs.push(`${ou} : « tous_les » doit être un nombre de jours entier (1 à 31).`);
      return null;
    }
    const depuis = v.depuis ?? null;
    if (depuis !== null && !(typeof depuis === 'string' && isValidDateKey(depuis))) {
      erreurs.push(`${ou} : « depuis » doit être une date AAAA-MM-JJ (un jour où le programme arrose), ou null.`);
      return null;
    }
    if (depuis === null) avertissements.push(`${ou} : « depuis » inconnu, les jours d'arrosage ne sont pas connus (pas de proposition).`);
    return { tous_les: v.tous_les, depuis };
  }
  erreurs.push(`${ou} : « jours » doit valoir « tous », une liste de jours, ou { tous_les: N, depuis: AAAA-MM-JJ }.`);
  return null;
}

/**
 * Vérifie le contenu de solem.yaml. `vannesConnues` : les entités de zones.yaml. Une erreur : pas de plan
 * (le passage du Kc continue). Un avertissement ne bloque pas.
 */
export function validerSolem(brut: unknown, vannesConnues: string[]): ValidationSolem {
  const erreurs: string[] = [];
  const avertissements: string[] = [];
  if (!estObjet(brut)) return { solem: null, erreurs: ['solem.yaml est vide ou mal formé.'], avertissements };

  let reglages: ReglagesPlan | null = null;
  const r = brut.reglages;
  const m = estObjet(r) ? r.mercredi : undefined;
  if (!estObjet(r) || !nombre(r.part_pluie_prevue, 0, 1) || !estObjet(m) || !nombre(m.ecart_pct, 0, 1000) || !nombre(m.ecart_mm, 0, 1000)) {
    erreurs.push('« reglages » : part_pluie_prevue (0 à 1) et mercredi: { ecart_pct, ecart_mm } sont obligatoires.');
  } else {
    const part = r.kc_max_part_min_pct;
    if (part !== undefined && !entier(part, 0, 100)) erreurs.push('« reglages: kc_max_part_min_pct » : un nombre entier de 0 à 100 (absent : 80).');
    reglages = { part_pluie_prevue: r.part_pluie_prevue, mercredi: { ecart_pct: m.ecart_pct, ecart_mm: m.ecart_mm }, ...(entier(part, 0, 100) ? { kc_max_part_min_pct: part } : {}) };
    // Un horaire ou un téléphone mal écrit n'arrête pas le plan : il est dit, et les heures d'origine servent.
    const { raison } = lireHeuresPlan(brut);
    const bloc = r.heures_plan;
    if (!raison && estObjet(bloc)) reglages.heures_plan = bloc as Partial<HeuresPlan>;
    if (estTelephone(r.telephone)) reglages.telephone = r.telephone;
    if (raison) avertissements.push(`« reglages: heures_plan » : ${raison}. Les heures d'origine servent (dimanche 18:00 et 20:00, mercredi 07:00).`);
    if (r.telephone !== undefined && r.telephone !== null && !estTelephone(r.telephone)) avertissements.push('« reglages: telephone » : un nom comme notify.mobile_app_… est attendu.');
  }

  if (!Array.isArray(brut.programmes) || brut.programmes.length === 0) {
    erreurs.push('« programmes » doit être une liste non vide.');
    return { solem: null, erreurs, avertissements };
  }
  const choix = brut.choix_jours ?? 'declare';
  if (choix !== 'declare' && choix !== 'pont') erreurs.push('« choix_jours » vaut pont ou declare.');
  const pont = choix === 'pont';
  const programmes: ProgrammeSolem[] = [];
  const vuesVannes = new Set<string>();
  const vusProgrammes = new Set<string>();
  brut.programmes.forEach((p: unknown, i: number) => {
    const ou = `programme n° ${i + 1}`;
    if (!estObjet(p)) {
      erreurs.push(`${ou} : mal formé.`);
      return;
    }
    const nom = typeof p.programme === 'string' && p.programme.trim() ? p.programme : null;
    const lieu = nom ? `« ${nom} »` : ou;
    const interrupteur = typeof p.interrupteur === 'string' && /^switch\.[a-z0-9_]+$/.test(p.interrupteur) ? p.interrupteur : null;
    if (!nom) erreurs.push(`${ou} : « programme » (nom exact dans Solem) manque.`);
    if (!interrupteur) erreurs.push(`${lieu} : « interrupteur » doit être une entité switch.… (celle de l'arrosage du programmateur).`);
    if (nom && interrupteur) {
      const cle = `${interrupteur}|${nom}`;
      if (vusProgrammes.has(cle)) erreurs.push(`${lieu} : déclaré deux fois pour ${interrupteur}.`);
      vusProgrammes.add(cle);
    }
    const observation = p.observation_seulement === true;
    if (p.observation_seulement !== undefined && typeof p.observation_seulement !== 'boolean') erreurs.push(`${lieu} : « observation_seulement » vaut true ou false.`);

    const d = p.departs;
    let departs: Departs | null = null;
    const departsAbsents = pont && (d === undefined || d === null);
    if (departsAbsents) departs = { heures: [], jours: 'tous' };
    else if (!estObjet(d) || !Array.isArray(d.heures) || !d.heures.every((h) => typeof h === 'string' && HEURE.test(h))) {
      erreurs.push(`${lieu} : « departs: { heures: ["09:00", …], jours: … } » attendu (heures HH:MM, liste vide permise).`);
    } else {
      const jours = lireJours(d.jours, lieu, erreurs, avertissements);
      if (jours !== null) departs = { heures: [...new Set(d.heures as string[])].sort(), jours };
      if (d.heures.length === 0 && !pont) avertissements.push(`${lieu} : aucune heure de départ, pas de proposition (programme sans départ).`);
    }

    const min = p.minutes_min ?? null;
    const max = p.minutes_max ?? null;
    if (!observation && (min === null || max === null)) erreurs.push(`${lieu} : « minutes_min » et « minutes_max » sont obligatoires (sauf observation_seulement).`);
    // Au moins 1 : 0 min vient d'un besoin nul ou d'une vanne sans culture (Q-F, lot 20 HA), jamais d'un plancher.
    if (min !== null && !entier(min, 1, MINUTES_MAX_PERMIS)) erreurs.push(`${lieu} : « minutes_min » doit être un entier de 1 à ${MINUTES_MAX_PERMIS} (0 min vient seulement d'un besoin nul ou d'une vanne sans culture).`);
    if (max !== null && !entier(max, 1, MINUTES_MAX_PERMIS)) erreurs.push(`${lieu} : « minutes_max » doit être un entier de 1 à ${MINUTES_MAX_PERMIS}.`);
    if (entier(min, 1) && entier(max, 1) && min > max) erreurs.push(`${lieu} : « minutes_min » plus grand que « minutes_max ».`);
    const ouverture = p.ouverture_max_min ?? null;
    if (ouverture !== null && !entier(ouverture, 1, 24 * 60)) erreurs.push(`${lieu} : « ouverture_max_min » doit être un nombre de minutes entier.`);

    const capteur = p.capteur_programmation ?? null;
    if (capteur !== null && !(typeof capteur === 'string' && /^sensor\.[a-z0-9_]+$/.test(capteur))) erreurs.push(`${lieu} : « capteur_programmation » doit être une entité sensor.… (celle de la programmation du programmateur), ou absent.`);

    const stations: StationSolem[] = [];
    if (!Array.isArray(p.stations) || p.stations.length === 0) erreurs.push(`${lieu} : « stations » doit être une liste non vide.`);
    else {
      const numeros = new Set<number>();
      for (const s of p.stations as unknown[]) {
        if (!estObjet(s) || typeof s.vanne !== 'string' || !entier(s.station, 1, 99)) {
          erreurs.push(`${lieu} : chaque station s'écrit { vanne: valve.…, station: N }.`);
          continue;
        }
        if (!vannesConnues.includes(s.vanne)) erreurs.push(`${lieu} : ${s.vanne} n'est pas une vanne de zones.yaml.`);
        if (vuesVannes.has(s.vanne)) erreurs.push(`${lieu} : ${s.vanne} est déjà dans un autre programme (une seule station par vanne).`);
        if (numeros.has(s.station)) erreurs.push(`${lieu} : la station ${s.station} est citée deux fois.`);
        vuesVannes.add(s.vanne);
        numeros.add(s.station);
        stations.push({ vanne: s.vanne, station: s.station });
      }
    }
    if (nom && interrupteur && departs) {
      programmes.push({
        interrupteur, programme: nom, departs,
        minutes_min: typeof min === 'number' ? min : null, minutes_max: typeof max === 'number' ? max : null,
        ouverture_max_min: typeof ouverture === 'number' ? ouverture : null, observation_seulement: observation, stations,
        ...(departsAbsents ? { departs_absents: true } : {}), ...(typeof capteur === 'string' ? { capteur_programmation: capteur } : {}),
      });
    }
  });
  const absentes = vannesConnues.filter((v) => !vuesVannes.has(v));
  if (absentes.length) avertissements.push(`Vannes de zones.yaml absentes de solem.yaml (pas de proposition) : ${absentes.join(', ')}.`);
  if (erreurs.length || !reglages) return { solem: null, erreurs, avertissements };
  // Lot 27c : sans « choix_jours: pont », les programmes de nuit restent en observation, comme avant (retour en arrière en une ligne).
  let blocEnchainement: unknown = brut.enchainement;
  // Lot 29 : une restriction d'eau n'est jamais ignorée sans le dire. En jours déclarés, le pont ne tient pas la plage.
  const plage = estObjet(blocEnchainement) ? (blocEnchainement.plage_interdite ?? null) : null;
  if (!pont && plage !== null && !(estObjet(plage) && plage.active === false)) {
    return { solem: null, erreurs: ['« enchainement: plage_interdite » demande « choix_jours: pont » (ou « active: false »).'], avertissements };
  }
  if (!pont && refsDeNuit(blocEnchainement).length) {
    const { nuit: _nuit, exclus, ...reste } = blocEnchainement as Record<string, unknown>;
    blocEnchainement = { ...reste, exclus: [...(Array.isArray(exclus) ? (exclus as unknown[]) : []), ...refsDeNuit(brut.enchainement)] };
    const deNuit = new Set(refsDeNuit(brut.enchainement).map(cleRef));
    const touches = programmes.filter((p) => deNuit.has(cleRef(p)) && !p.observation_seulement);
    for (const p of touches) p.observation_seulement = true;
    if (touches.length) avertissements.push(`Chaîne de nuit ignorée sans « choix_jours: pont » : ${touches.map(nomRef).join(', ')} en observation.`);
  }
  // Lot 26 : un enchaînement mal écrit ne bloque pas le plan des durées ; il est coupé et dit (alerte du plan).
  const ench = lireEnchainement(blocEnchainement, programmes);
  // Lot 27b : quand le pont choisit les jours, les heures vont avec. Un réglage manquant ou faux bloque le plan : revenir
  // sans le dire aux jours déclarés serait pire.
  if (pont) {
    erreurs.push(...ench.erreurs.map((x) => `« enchainement » : ${x}.`));
    if (!ench.reglages && !ench.erreurs.length) erreurs.push('« choix_jours: pont » demande un bloc « enchainement » actif (ordre, debut, heure_limite).');
    if (ench.reglages) {
      const { ordre, exclus, debut, nuit } = ench.reglages;
      if (debut?.length !== 1) erreurs.push('« choix_jours: pont » demande une seule heure dans « enchainement: debut » (par exemple "09:00").');
      const cites = new Set([...ordre, ...exclus, ...(nuit?.ordre ?? [])].map(cleRef));
      for (const p of programmes) if (!p.observation_seulement && !cites.has(cleRef(p))) erreurs.push(`${nomRef(p)} n'est ni dans « ordre » ni dans « exclus » (ni dans « nuit: ordre »).`);
      const limite = ench.reglages.heure_limite;
      if (limite !== null && debut?.length === 1 && limite <= debut[0]!) erreurs.push(`« heure_limite » (${limite}) doit venir après « debut » (${debut[0]}).`);
      if (nuit && debut?.length === 1) erreurs.push(...controleCroise(nuit, debut[0]!, ench.reglages.heure_limite));
    }
    const f = lireFrequence(brut.frequence);
    erreurs.push(...f.erreurs);
    if (erreurs.length || !f.reglages) return { solem: null, erreurs, avertissements };
    return { solem: { reglages, programmes, enchainement: ench.reglages, choix_jours: 'pont', frequence: f.reglages }, erreurs, avertissements };
  }
  if (ench.erreurs.length) avertissements.push(`Enchaînement des programmateurs désactivé, heures de départ non proposées : ${ench.erreurs.join(' ; ')}.`);
  return { solem: { reglages, programmes, enchainement: ench.erreurs.length ? null : ench.reglages, choix_jours: 'declare', frequence: null }, erreurs, avertissements };
}

/** Le bloc `frequence` (lot 27b), obligatoire avec `choix_jours: pont`. */
export function lireFrequence(v: unknown): { reglages: ReglagesFrequence | null; erreurs: string[] } {
  const erreurs: string[] = [];
  if (!estObjet(v)) return { reglages: null, erreurs: ['« choix_jours: pont » demande un bloc « frequence » (voir config/solem.exemple.yaml).'] };
  const interdits: unknown = v.jours_interdits ?? [];
  if (!Array.isArray(interdits) || !interdits.every((j) => typeof j === 'string' && (JOURS_SEMAINE as readonly string[]).includes(j))) {
    erreurs.push('« frequence: jours_interdits » doit être une liste de jours (lundi … dimanche), vide si aucun.');
  } else if (new Set(interdits).size === 7) erreurs.push('« frequence: jours_interdits » : au moins un jour doit rester permis.');
  if (!nombre(v.infiltration_mm_h, 0, 100)) erreurs.push('« frequence: infiltration_mm_h » doit être un nombre de 0 à 100 (mm/h).');
  if (!nombre(v.eau_en_surface_mm, 0.1, 50)) erreurs.push('« frequence: eau_en_surface_mm » doit être un nombre de 0,1 à 50 (mm).');
  const systemes: Record<string, FrequenceSysteme> = {};
  if (!estObjet(v.systemes) || Object.keys(v.systemes).length === 0) erreurs.push('« frequence: systemes » doit donner au moins un système d\'arrosage.');
  else {
    for (const [nom, s] of Object.entries(v.systemes)) {
      const max = estObjet(s) ? (s.dose_max_mm ?? null) : null;
      if (!estObjet(s) || !entier(s.ecart_max_jours, 1, 7) || !nombre(s.dose_min_mm, 0, 40) || !(max === null || nombre(max, 1, 40)) || (max !== null && max < s.dose_min_mm)) {
        erreurs.push(`« frequence: systemes: ${nom} » : ecart_max_jours (1 à 7), dose_min_mm (0 à 40) et dose_max_mm (vide, ou 1 à 40, au moins la dose mini).`);
      } else if (Object.keys(s).some((k) => !['ecart_max_jours', 'dose_min_mm', 'dose_max_mm'].includes(k))) {
        erreurs.push(`« frequence: systemes: ${nom} » : réglage inconnu (permis : ecart_max_jours, dose_min_mm, dose_max_mm).`);
      } else systemes[nom] = { ecart_max_jours: s.ecart_max_jours, dose_min_mm: s.dose_min_mm, dose_max_mm: max as number | null };
    }
  }
  if (erreurs.length) return { reglages: null, erreurs };
  return { reglages: { jours_interdits: [...new Set(interdits as JourSemaine[])], infiltration_mm_h: v.infiltration_mm_h as number, eau_en_surface_mm: v.eau_en_surface_mm as number, systemes }, erreurs };
}

const nomRef = (r: RefProgramme) => `${r.interrupteur} « ${r.programme} »`;
const cleRef = (r: RefProgramme) => `${r.interrupteur}|${r.programme}`;

function lireRefs(v: unknown, quoi: string, programmes: ProgrammeSolem[], erreurs: string[]): RefProgramme[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) {
    erreurs.push(`« ${quoi} » doit être une liste de { interrupteur, programme }`);
    return [];
  }
  const refs: RefProgramme[] = [];
  for (const r of v as unknown[]) {
    if (!estObjet(r) || typeof r.interrupteur !== 'string' || typeof r.programme !== 'string') {
      erreurs.push(`« ${quoi} » : chaque ligne s'écrit { interrupteur: switch.…, programme: "nom exact" }`);
      continue;
    }
    const ref = { interrupteur: r.interrupteur, programme: r.programme };
    if (!programmes.some((p) => cleRef(p) === cleRef(ref))) erreurs.push(`« ${quoi} » : ${nomRef(ref)} n'est pas un programme de ce fichier`);
    else refs.push(ref);
  }
  return refs;
}

/** Le bloc `enchainement` (lot 26). Absent ou `actif: false` : pas d'enchaînement, sans erreur. */
export function lireEnchainement(v: unknown, programmes: ProgrammeSolem[]): { reglages: ReglagesEnchainement | null; erreurs: string[] } {
  const erreurs: string[] = [];
  if (v === undefined || v === null) return { reglages: null, erreurs };
  if (!estObjet(v)) return { reglages: null, erreurs: ['le bloc « enchainement » est mal formé'] };
  if (v.actif !== undefined && typeof v.actif !== 'boolean') return { reglages: null, erreurs: ['« actif » vaut true ou false'] };
  if (v.actif === false) return { reglages: null, erreurs };
  if (!Array.isArray(v.ordre) || v.ordre.length === 0) erreurs.push('« ordre » doit nommer au moins un programme');
  const ordre = lireRefs(v.ordre, 'ordre', programmes, erreurs);
  const exclus = lireRefs(v.exclus, 'exclus', programmes, erreurs);
  const nuit = lireNuit(v.nuit, programmes, erreurs);
  const plage = lirePlage(v.plage_interdite, erreurs);
  const vus = new Set<string>();
  for (const r of [...ordre, ...exclus, ...(nuit?.ordre ?? [])]) {
    if (vus.has(cleRef(r))) erreurs.push(`${nomRef(r)} est cité deux fois (ordre, exclus ou nuit)`);
    vus.add(cleRef(r));
  }
  for (const r of [...ordre, ...(nuit?.ordre ?? [])]) {
    if (programmes.find((p) => cleRef(p) === cleRef(r))!.observation_seulement) erreurs.push(`${nomRef(r)} est en observation (durées inconnues du pont) : le mettre dans « exclus »`);
  }
  // Un programme qui a des heures de départ et qu'on a oublié pourrait tomber au milieu de la chaîne : il faut choisir.
  for (const p of programmes) {
    if (p.departs.heures.length && !vus.has(cleRef(p))) erreurs.push(`${nomRef(p)} n'est ni dans « ordre » ni dans « exclus »`);
  }
  const marge = v.marge_min ?? 2;
  if (!entier(marge, 0, 60)) erreurs.push('« marge_min » doit être un nombre de minutes entier de 0 à 60');
  let debut: string[] | null = null;
  if (v.debut !== undefined && v.debut !== null) {
    const liste: unknown = typeof v.debut === 'string' ? [v.debut] : v.debut;
    if (!Array.isArray(liste) || liste.length === 0 || !liste.every((h) => typeof h === 'string' && HEURE.test(h))) erreurs.push("« debut » doit être une heure HH:MM, ou une liste d'heures (une par vague)");
    else debut = [...new Set(liste as string[])].sort();
  }
  const limite = v.heure_limite ?? null;
  if (limite !== null && !(typeof limite === 'string' && HEURE.test(limite))) erreurs.push('« heure_limite » doit être une heure HH:MM (ou vide)');
  if (debut === null && ordre.length && !programmes.find((p) => cleRef(p) === cleRef(ordre[0]!))!.departs.heures.length) {
    erreurs.push(`« debut » vide et ${nomRef(ordre[0]!)} n'a pas d'heure de départ : donner « debut »`);
  }
  if (erreurs.length) return { reglages: null, erreurs };
  return { reglages: { ordre, exclus, marge_min: marge as number, debut, heure_limite: limite as string | null, ...(nuit ? { nuit } : {}), ...(plage ? { plage_interdite: plage } : {}) }, erreurs };
}

/** Les programmes nommés dans « nuit: ordre », même si le reste du bloc est faux ou coupé (lecture tolérante). */
function refsDeNuit(v: unknown): RefProgramme[] {
  const nuit = estObjet(v) ? v.nuit : undefined;
  const ordre: unknown = estObjet(nuit) ? nuit.ordre : undefined;
  return Array.isArray(ordre) ? ordre.filter((r: unknown): r is RefProgramme => estObjet(r) && typeof r.interrupteur === 'string' && typeof r.programme === 'string') : [];
}

/** Le bloc `enchainement: plage_interdite` (lot 29). Absent : aucune plage. */
function lirePlage(v: unknown, erreurs: string[]): PlageInterdite | null {
  if (v === undefined || v === null) return null;
  if (!estObjet(v) || typeof v.active !== 'boolean') {
    erreurs.push('« plage_interdite » s\'écrit { de: "HH:MM", a: "HH:MM", active: true ou false }');
    return null;
  }
  const { de = null, a = null, active } = v;
  for (const k of Object.keys(v)) if (!['de', 'a', 'active'].includes(k)) erreurs.push(`« plage_interdite » : réglage inconnu « ${k} » (permis : de, a, active)`);
  const heureOuVide = (h: unknown): h is string | null => h === null || (typeof h === 'string' && HEURE.test(h));
  if (!heureOuVide(de) || !heureOuVide(a)) {
    erreurs.push('« plage_interdite » : « de » et « a » sont des heures HH:MM');
    return null;
  }
  if (active && (de === null || a === null)) erreurs.push('« plage_interdite » active : régler d\'abord les heures « de » et « à »');
  else if (active && de === a) erreurs.push(`« plage_interdite » active : « de » et « à » sont égales (${de})`);
  return { de, a, active };
}

/** Le bloc `enchainement: nuit` (lot 27c). Absent : pas de chaîne de nuit. */
function lireNuit(v: unknown, programmes: ProgrammeSolem[], erreurs: string[]): ReglagesNuit | null {
  if (v === undefined || v === null) return null;
  if (!estObjet(v)) {
    erreurs.push('« nuit » est mal formé');
    return null;
  }
  const avant = erreurs.length;
  for (const k of Object.keys(v)) if (!['ordre', 'debut', 'fin', 'marge_min'].includes(k)) erreurs.push(`« nuit » : réglage inconnu « ${k} » (permis : ordre, debut, fin, marge_min)`);
  if (!Array.isArray(v.ordre) || v.ordre.length === 0) erreurs.push('« nuit: ordre » doit nommer au moins un programme');
  const ordre = lireRefs(v.ordre, 'nuit: ordre', programmes, erreurs);
  for (const h of ['debut', 'fin'] as const) if (typeof v[h] !== 'string' || !HEURE.test(v[h])) erreurs.push(`« nuit: ${h} » doit être une heure HH:MM`);
  const marge = v.marge_min ?? 2;
  if (!entier(marge, 0, 60)) erreurs.push('« nuit: marge_min » doit être un nombre de minutes entier de 0 à 60');
  if (erreurs.length > avant) return null;
  return { ordre, debut: v.debut as string, fin: v.fin as string, marge_min: marge as number };
}

/**
 * Lot 27c (§ 3.2) : la nuit commence après la journée et finit avant elle. Pompe commune, et un même programmateur a un
 * programme dans chaque chaîne : jamais les deux ensemble. Les heures HH:MM se comparent comme du texte.
 */
function controleCroise(nuit: ReglagesNuit, debutJour: string, limiteJour: string | null): string[] {
  const erreurs: string[] = [];
  if (limiteJour === null) erreurs.push('« enchainement: nuit » demande une « heure_limite » pour la chaîne de jour.');
  else if (nuit.debut < limiteJour) erreurs.push(`« nuit: debut » (${nuit.debut}) doit venir après « heure_limite » de la chaîne de jour (${limiteJour}).`);
  // Fin plus tôt que le début : le lendemain matin. Sinon la nuit finit avant minuit, et rien ne touche la journée.
  if (nuit.fin === nuit.debut) erreurs.push('« nuit: fin » est égale à « nuit: debut ».');
  else if (nuit.fin < nuit.debut && nuit.fin > debutJour) erreurs.push(`« nuit: fin » (${nuit.fin}) doit venir avant « debut » de la chaîne de jour (${debutJour}).`);
  return erreurs;
}
