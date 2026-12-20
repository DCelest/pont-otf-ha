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
export type Solem = { reglages: ReglagesPlan; programmes: ProgrammeSolem[] };

export type ValidationSolem = { solem: Solem | null; erreurs: string[]; avertissements: string[] };

const entier = (v: unknown, min: number, max = Infinity): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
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
    if (!estObjet(d) || !Array.isArray(d.heures) || !d.heures.every((h) => typeof h === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(h))) {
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
  return { solem: { reglages, programmes }, erreurs, avertissements };
}
