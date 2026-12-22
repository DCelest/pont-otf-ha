// Réglages de l'arrosage depuis Home Assistant (docs/PROPOSITION-8.md) : lesquels existent, leurs bornes, et où chacun
// s'écrit dans la config. Fonctions pures. Seuls les réglages utilisés sont montrés ; la valeur du fichier est le départ.
// Ce qui dit OÙ va l'eau (interrupteurs, programmes, stations, intensités) n'est jamais réglable ici.
// Identifiants fixés au lot 29 : ne plus les changer (HA garde les entités par `unique_id`).
import type { Zones } from '../kc/calcul.ts';
import type { Solem } from '../plan/solem.ts';

export type Genre = 'time' | 'switch' | 'number' | 'select';
export type Valeur = string | number | boolean;
/** Réglages qui se contrôlent entre eux : acceptés un par un, le dernier ensemble complet sert tant que le nouveau ne l'est pas. */
export type Groupe = 'heures' | 'ordre_jour' | 'ordre_nuit';
/** La config où les réglages sont posés : solem.yaml tel que lu, et les zones déjà vérifiées. */
export type Cible = { solem: Record<string, unknown>; zones: Zones };

export type Definition = {
  id: string;
  genre: Genre;
  nom: string;
  icone: string;
  /** Valeur du fichier ; `null` : pas réglée. */
  fichier: Valeur | null;
  groupe?: Groupe;
  min?: number;
  max?: number;
  pas?: number;
  unite?: string;
  /** `select` : ce qui est gardé et ce que HA montre. */
  options?: Array<{ valeur: string; libelle: string }>;
  /** Pourquoi le maximum est celui-là (dit dans un refus). */
  raison_max?: string;
  poser(c: Cible, v: Valeur): void;
};

const enchainement = (c: Cible) => c.solem.enchainement as Record<string, unknown>;

/** `solem` : le fichier seul, déjà vérifié. */
export function definitions(solem: Solem, _zones: Zones): Definition[] {
  const sortie: Definition[] = [];
  const e = solem.enchainement;
  if (e) {
    sortie.push({ id: 'heure_limite', genre: 'time', nom: 'Heure limite du jour', icone: 'mdi:clock-end', fichier: e.heure_limite, groupe: 'heures', poser: (c, v) => { enchainement(c).heure_limite = v; } });
  }
  return sortie;
}

/** Ce que HA montre et ce que les messages disent. */
export function lisible(d: Definition, v: Valeur | null): string {
  if (v === null) return 'pas réglé';
  if (typeof v === 'boolean') return v ? 'oui' : 'non';
  if (d.genre === 'select') return d.options?.find((o) => o.valeur === v)?.libelle ?? 'programme inconnu';
  return `${String(v).replace('.', ',')}${d.unite ? ` ${d.unite}` : ''}`;
}

/** L'état MQTT. Heure pas réglée : 00:00 (HA n'a pas d'heure « inconnue ») ; le reste : « None », inconnu dans HA. */
export function etatMqtt(d: Definition, v: Valeur | null): string {
  if (d.genre === 'time') return `${v ?? '00:00'}:00`;
  if (v === null) return 'None';
  if (typeof v === 'boolean') return v ? 'ON' : 'OFF';
  return d.genre === 'select' ? lisible(d, v) : String(v);
}

/** Lit ce que HA envoie et contrôle la valeur seule. Jamais une valeur corrigée ou devinée. */
export function lireValeur(d: Definition, charge: string): { valeur: Valeur } | { raison: string } {
  const texte = charge.trim();
  if (d.genre === 'time') {
    const m = /^((?:[01]\d|2[0-3]):[0-5]\d)(?::00(?:\.0+)?)?$/.exec(texte);
    return m ? { valeur: m[1]! } : { raison: 'une heure HH:MM est attendue' };
  }
  if (d.genre === 'switch') return texte === 'ON' ? { valeur: true } : texte === 'OFF' ? { valeur: false } : { raison: 'ON ou OFF est attendu' };
  if (d.genre === 'select') {
    const o = d.options?.filter((x) => x.libelle === texte) ?? [];
    return o.length === 1 ? { valeur: o[0]!.valeur } : { raison: 'programme inconnu' };
  }
  const n = /^-?\d+(\.\d+)?$/.test(texte) ? Number(texte) : NaN;
  const { min = -Infinity, max = Infinity, pas = 1 } = d;
  if (!Number.isFinite(n)) return { raison: 'un nombre est attendu' };
  if (n < min || n > max) return { raison: `de ${min} à ${max}${d.unite ? ` ${d.unite}` : ''} seulement${n > max && d.raison_max ? ` (${d.raison_max})` : ''}` };
  if (Math.abs(n / pas - Math.round(n / pas)) > 1e-6) return { raison: `par pas de ${String(pas).replace('.', ',')}` };
  return { valeur: n };
}
