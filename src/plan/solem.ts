// config/solem.yaml : correspondance vanne → (programmateur, programme, station) et départs déclarés (lot 19, GC ;
// docs/PROPOSITION-6.md § 4.2). Le pont lit ce fichier pour bâtir le plan ; il n'envoie rien à Solem.
// Le vrai fichier est privé (non suivi) ; le modèle suivi est config/solem.exemple.yaml (valeurs inventées).
import { isValidDateKey } from '../repris/dates.ts';
import { estObjet } from '../zones/commun.ts';
import { JOURS_SEMAINE, type Departs, type JourSemaine, type JoursDepart } from './departs.ts';

/** Contrôle de forme de HA (§ 4.4) : une durée entre 0 et 240 min. Le pont ne propose jamais plus. */
export const MINUTES_MAX_PERMIS = 240;

export type StationSolem = { vanne: string; station: number };
export type ProgrammeSolem = {
  interrupteur: string;
  programme: string;
  departs: Departs;
  /** `null` seulement pour un programme en observation. */
  minutes_min: number | null;
  minutes_max: number | null;
  ouverture_max_min: number | null;
  observation_seulement: boolean;
  stations: StationSolem[];
};
export type ReglagesPlan = {
  /** Part de la pluie prévue comptée (Q-C : 0,5). */
  part_pluie_prevue: number;
  /** Seuils du recalcul du mercredi (FB) : écart > `ecart_pct` % ET ≥ `ecart_mm` mm. */
  mercredi: { ecart_pct: number; ecart_mm: number };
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
};
export type Solem = {
  reglages: ReglagesPlan;
  programmes: ProgrammeSolem[];
  /** `null` : pas d'enchaînement (bloc absent, `actif: false`, ou mal écrit : avertissement), les heures ne changent pas. */
  enchainement: ReglagesEnchainement | null;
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
    reglages = { part_pluie_prevue: r.part_pluie_prevue, mercredi: { ecart_pct: m.ecart_pct, ecart_mm: m.ecart_mm } };
  }

  if (!Array.isArray(brut.programmes) || brut.programmes.length === 0) {
    erreurs.push('« programmes » doit être une liste non vide.');
    return { solem: null, erreurs, avertissements };
  }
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
    if (!estObjet(d) || !Array.isArray(d.heures) || !d.heures.every((h) => typeof h === 'string' && HEURE.test(h))) {
      erreurs.push(`${lieu} : « departs: { heures: ["09:00", …], jours: … } » attendu (heures HH:MM, liste vide permise).`);
    } else {
      const jours = lireJours(d.jours, lieu, erreurs, avertissements);
      if (jours !== null) departs = { heures: [...new Set(d.heures as string[])].sort(), jours };
      if (d.heures.length === 0) avertissements.push(`${lieu} : aucune heure de départ, pas de proposition (programme sans départ).`);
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
      });
    }
  });
  const absentes = vannesConnues.filter((v) => !vuesVannes.has(v));
  if (absentes.length) avertissements.push(`Vannes de zones.yaml absentes de solem.yaml (pas de proposition) : ${absentes.join(', ')}.`);
  if (erreurs.length || !reglages) return { solem: null, erreurs, avertissements };
  // Lot 26 : un enchaînement mal écrit ne bloque pas le plan des durées ; il est coupé et dit (alerte du plan).
  const ench = lireEnchainement(brut.enchainement, programmes);
  if (ench.erreurs.length) avertissements.push(`Enchaînement des programmateurs désactivé, heures de départ non proposées : ${ench.erreurs.join(' ; ')}.`);
  return { solem: { reglages, programmes, enchainement: ench.erreurs.length ? null : ench.reglages }, erreurs, avertissements };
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
  const vus = new Set<string>();
  for (const r of [...ordre, ...exclus]) {
    if (vus.has(cleRef(r))) erreurs.push(`${nomRef(r)} est cité deux fois (ordre ou exclus)`);
    vus.add(cleRef(r));
  }
  for (const r of ordre) {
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
  return { reglages: { ordre, exclus, marge_min: marge as number, debut, heure_limite: limite as string | null }, erreurs };
}
