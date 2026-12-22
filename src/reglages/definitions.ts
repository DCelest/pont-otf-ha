// Réglages de l'arrosage depuis Home Assistant (docs/PROPOSITION-8.md) : lesquels existent, leurs bornes, et où chacun
// s'écrit dans la config. Fonctions pures. Seuls les réglages utilisés sont montrés ; la valeur du fichier est le départ.
// Ce qui dit OÙ va l'eau (interrupteurs, programmes, stations) et les intensités (mesures) ne sont jamais réglables ici.
// Identifiants fixés au lot 29 : ne plus les changer (HA garde les entités par `unique_id`).
import type { Zones } from '../kc/calcul.ts';
import { JOURS_LEVEE_DEFAUT } from '../kc/semis.ts';
import { ORDRE_JOURS, trierJours } from '../plan/frequence.ts';
import { KC_MAX_PART_MIN_PCT_DEFAUT } from '../plan/kc-max.ts';
import { MINUTES_MAX_PERMIS, type RefProgramme, type Solem } from '../plan/solem.ts';
import { intensiteSysteme } from '../zones/intensite.ts';
import { JOURS_LEVEE_MAX } from '../zones/valider.ts';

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
  /** Une conséquence à dire quand il change. */
  note?: string;
  /** Il ne change aucune durée (seuil d'une alerte) : il ne fait pas proposer un nouveau plan le mercredi. */
  sans_effet?: true;
  poser(c: Cible, v: Valeur): void;
};

const enchainement = (c: Cible) => c.solem.enchainement as Record<string, unknown>;
const sous = (o: Record<string, unknown>, cle: string) => (o[cle] ??= {}) as Record<string, unknown>;

/** Un programme dans un réglage d'ordre. */
const cle = (r: RefProgramme) => `${r.interrupteur}|${r.programme}`;
const programmateur = (interrupteur: string) => interrupteur.replace(/^switch\./, '').replace(/_arrosage_active$/, '');
const nomProgramme = (r: RefProgramme) => `${programmateur(r.interrupteur).split('_').filter(Boolean).map((m) => m.charAt(0).toUpperCase() + m.slice(1)).join(' ')} « ${r.programme} »`;
/** « Goutte à goutte » → « goutte_a_goutte ». */
const morceau = (texte: string) => texte.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

/** Marge avant `ouverture_max_min` : au-delà, le bilan du sol croirait la vanne bloquée ouverte et le jour serait inconnu. */
export const MARGE_OUVERTURE_MIN = 5;
/** Sans `ouverture_max_min` dans le programme, celle de sol.yaml sert : 240 dans son modèle. */
const OUVERTURE_DEFAUT_MIN = 240;

/** Type d'arrosage pas réglé dans HA : le « systeme » de chaque vanne de zones.yaml. */
const SELON_FICHIER = 'fichier';
const RELIT = 'le bilan du sol relit aussi ses derniers jours avec ce réglage';

/**
 * `solem` : le fichier seul, déjà vérifié. `depot` : réglages rangés dans donnees/config/ (session 9a) ; le fichier y est la
 * seule valeur, celle que HA change.
 */
export function definitions(solem: Solem, zones: Zones, depot = false): Definition[] {
  return toutes(solem, zones, depot).filter((d, _i, l) => l.filter((x) => x.id === d.id).length === 1);
}
/** Deux noms qui donnent le même identifiant : aucun des deux n'est montré, et c'est dit (jamais l'un à la place de l'autre). */
export function nonMontres(solem: Solem, zones: Zones): string[] {
  return toutes(solem, zones).filter((d, _i, l) => l.filter((x) => x.id === d.id).length > 1).map((d) => d.nom);
}

function toutes(solem: Solem, zones: Zones, depot = false): Definition[] {
  const sortie: Definition[] = [];
  const e = solem.enchainement;
  const pont = solem.choix_jours === 'pont';
  // Types d'arrosage qu'un programme de jardins peut prendre : intensité connue (et fréquence, en jours du pont) ; pas ceux des seuls vergers.
  const jardins = zones.vannes.filter((v) => v.type !== 'verger');
  const types = Object.keys(zones.systemes).filter((s) => jardins.every((v) => intensiteSysteme(v, zones.systemes, s) !== null)
    && (!pont || solem.frequence!.systemes[s]) && (jardins.some((v) => v.systeme === s) || !zones.vannes.some((v) => v.type === 'verger' && v.systeme === s)));
  if (e) {
    if (e.debut?.length === 1) {
      sortie.push({ id: 'debut_jour', genre: 'time', nom: 'Début de la chaîne de jour', icone: 'mdi:clock-start', fichier: e.debut[0]!, groupe: 'heures', poser: (c, v) => { enchainement(c).debut = v; } });
    }
    sortie.push({ id: 'heure_limite', genre: 'time', nom: 'Heure limite du jour', icone: 'mdi:clock-end', fichier: e.heure_limite, groupe: 'heures', poser: (c, v) => { enchainement(c).heure_limite = v; } });
    if (e.nuit) {
      sortie.push({ id: 'debut_nuit', genre: 'time', nom: 'Début de la nuit (vergers)', icone: 'mdi:weather-night', fichier: e.nuit.debut, groupe: 'heures', poser: (c, v) => { sous(enchainement(c), 'nuit').debut = v; } });
      sortie.push({ id: 'fin_nuit', genre: 'time', nom: 'Fin de la nuit (vergers)', icone: 'mdi:weather-sunset-up', fichier: e.nuit.fin, groupe: 'heures', poser: (c, v) => { sous(enchainement(c), 'nuit').fin = v; } });
    }
    if (pont) {
      // Pas de « brouillon » pour une interdiction : chaque réglage accepté compte tout de suite, sinon il est refusé.
      const p = e.plage_interdite ?? { de: null, a: null, active: false };
      const plage = (c: Cible) => { const x = sous(enchainement(c), 'plage_interdite'); x.active ??= false; return x; };
      sortie.push({ id: 'plage_de', genre: 'time', nom: 'Plage interdite : de', icone: 'mdi:water-off-outline', fichier: p.de, poser: (c, v) => { plage(c).de = v; } });
      sortie.push({ id: 'plage_a', genre: 'time', nom: 'Plage interdite : à', icone: 'mdi:water-off-outline', fichier: p.a, poser: (c, v) => { plage(c).a = v; } });
      sortie.push({ id: 'plage_active', genre: 'switch', nom: "Plage interdite dans le plan (n'arrête pas Solem)", icone: 'mdi:water-off', fichier: p.active, poser: (c, v) => { plage(c).active = v; } });
      for (const j of trierJours(ORDRE_JOURS)) {
        sortie.push({
          id: `interdit_${j}`, genre: 'switch', nom: `Jour interdit : ${j}`, icone: 'mdi:calendar-remove', fichier: solem.frequence!.jours_interdits.includes(j),
          poser: (c, v) => {
            const f = c.solem.frequence as Record<string, unknown>;
            const autres = ((f.jours_interdits ?? []) as string[]).filter((x) => x !== j);
            f.jours_interdits = v ? [...autres, j] : autres;
          },
        });
      }
    }
  }
  if (pont) {
    const utilises = new Set([...zones.vannes.flatMap((v) => [v.systeme, ...(v.exceptions ?? []).map((x) => x.systeme)]), zones.semis_direct?.systeme, ...types]);
    for (const [systeme, f] of Object.entries(solem.frequence!.systemes)) {
      if (!utilises.has(systeme)) continue;
      sortie.push({
        id: `ecart_max_${morceau(systeme)}`, genre: 'number', nom: `Écart max entre deux arrosages : ${systeme}`, icone: 'mdi:calendar-expand-horizontal', fichier: f.ecart_max_jours, min: 1, max: 7, unite: 'j',
        poser: (c, v) => { ((c.solem.frequence as Record<string, unknown>).systemes as Record<string, Record<string, unknown>>)[systeme]!.ecart_max_jours = v; },
      });
    }
  }
  const enChaine = new Set([...(e?.ordre ?? []), ...(e?.nuit?.ordre ?? [])].map(cle));
  for (const [i, p] of solem.programmes.entries()) {
    if (p.observation_seulement || p.minutes_min === null || p.minutes_max === null || (pont && !enChaine.has(cle(p)))) continue;
    sortie.push({
      id: `duree_max_${morceau(programmateur(p.interrupteur))}_${morceau(p.programme)}`, genre: 'number', nom: `Durée max : ${nomProgramme(p)}`, icone: 'mdi:timer-lock-outline', fichier: p.minutes_max, unite: 'min',
      min: p.minutes_min, max: Math.max(p.minutes_max, Math.min(MINUTES_MAX_PERMIS, (p.ouverture_max_min ?? OUVERTURE_DEFAUT_MIN) - MARGE_OUVERTURE_MIN)),
      raison_max: 'au-delà, le bilan du sol croirait la vanne bloquée : voir « ouverture_max_min »',
      // L'ordre des programmes validés est celui du fichier (une erreur aurait tout arrêté).
      poser: (c, v) => { (c.solem.programmes as Array<Record<string, unknown>>)[i]!.minutes_max = v; },
    });
  }
  // Type d'arrosage par programme (serres : pendulaires ou micro-aspersion selon la saison). Il remplace le « systeme » de ses
  // vannes ; une exception de planche et un système noté dans OTF passent toujours devant.
  for (const p of solem.programmes) {
    const siennes = p.stations.map((s) => s.vanne).filter((x) => jardins.some((v) => v.entite === x));
    if (!siennes.length || (pont && !enChaine.has(cle(p)) && !p.observation_seulement)) continue;
    // Une seule valeur : le type de ses vannes, s'il est commun. Vannes différentes : dit, et choisir un type les change toutes.
    const siens = [...new Set(siennes.map((x) => jardins.find((v) => v.entite === x)!.systeme))];
    const actuel = depot && siens.length === 1 && types.includes(siens[0]!) ? siens[0]! : SELON_FICHIER;
    sortie.push({
      id: `type_arrosage_${morceau(programmateur(p.interrupteur))}_${morceau(p.programme)}`, genre: 'select', nom: `Type d'arrosage : ${nomProgramme(p)}`, icone: 'mdi:sprinkler', fichier: actuel, note: RELIT,
      options: [...(actuel === SELON_FICHIER ? [{ valeur: SELON_FICHIER, libelle: depot ? 'Selon chaque vanne' : 'Selon le fichier' }] : []), ...types.map((s) => ({ valeur: s, libelle: s }))],
      poser: (c, v) => { if (v !== SELON_FICHIER) for (const x of c.zones.vannes) if (siennes.includes(x.entite)) x.systeme = v as string; },
    });
  }
  const ordre = (groupe: 'ordre_jour' | 'ordre_nuit', nom: string, refs: RefProgramme[], ou: (c: Cible) => Record<string, unknown>) => {
    if (refs.length < 2) return;
    const options = refs.map((r) => ({ valeur: cle(r), libelle: nomProgramme(r) }));
    // Dans l'ordre alphabétique : la liste ne bouge pas quand l'ordre du fichier change.
    options.sort((a, b) => a.libelle.localeCompare(b.libelle, 'fr'));
    for (const [i, r] of refs.entries()) {
      sortie.push({
        id: `${groupe}_${i + 1}`, genre: 'select', nom: `${nom} : n° ${i + 1}`, icone: 'mdi:order-numeric-ascending', fichier: cle(r), groupe, options,
        poser: (c, v) => {
          const ref = refs.find((x) => cle(x) === v)!;
          (ou(c).ordre as unknown[])[i] = { interrupteur: ref.interrupteur, programme: ref.programme };
        },
      });
    }
  };
  if (e) ordre('ordre_jour', 'Ordre du jour', e.ordre, enchainement);
  if (e?.nuit) ordre('ordre_nuit', 'Ordre de la nuit', e.nuit.ordre, (c) => sous(enchainement(c), 'nuit'));
  for (const v of zones.vannes) {
    if (v.type !== 'verger' || typeof v.surface_m2 !== 'number' || v.surface_m2 < 1) continue;
    const nom = v.entite.replace(/^valve\./, '');
    sortie.push({
      id: `surface_lignes_${morceau(nom)}`, genre: 'number', nom: `Surface des lignes : ${nom}`, icone: 'mdi:tree-outline', fichier: v.surface_lignes_m2 ?? null, min: 0.5, max: v.surface_m2, pas: 0.5, unite: 'm²',
      raison_max: 'toute la bande, prairie comprise : « surface_m2 » de zones.yaml', note: 'le bilan du sol relit aussi ses derniers jours avec cette surface',
      poser: (c, x) => { c.zones.vannes.find((y) => y.entite === v.entite)!.surface_lignes_m2 = x as number; },
    });
  }
  sortie.push({
    id: 'arroser_engrais_verts', genre: 'switch', nom: 'Arroser les engrais verts', icone: 'mdi:grass', fichier: zones.arroser_engrais_verts === true, note: RELIT,
    poser: (c, v) => { c.zones.arroser_engrais_verts = v as boolean; },
  });
  sortie.push({
    id: 'kc_max_part_min', genre: 'number', nom: 'Alerte si la culture la plus gourmande reçoit moins de', icone: 'mdi:water-alert-outline', fichier: solem.reglages.kc_max_part_min_pct ?? KC_MAX_PART_MIN_PCT_DEFAUT,
    min: 0, max: 100, unite: '%', sans_effet: true, poser: (c, v) => { sous(c.solem, 'reglages').kc_max_part_min_pct = v; },
  });
  if (zones.semis_direct) {
    sortie.push({
      id: 'semis_jours', genre: 'number', nom: 'Levée des semis directs : durée', icone: 'mdi:sprout', fichier: zones.semis_direct.jours ?? JOURS_LEVEE_DEFAUT, min: 1, max: JOURS_LEVEE_MAX, unite: 'j', note: RELIT,
      poser: (c, v) => { c.zones.semis_direct!.jours = v as number; },
    });
  }
  return sortie;
}

/** Ce que HA montre et ce que les messages disent. */
export function lisible(d: Definition, v: Valeur | null): string {
  if (v === null) return 'pas réglé';
  if (typeof v === 'boolean') return v ? 'oui' : 'non';
  if (d.genre === 'select') return d.options?.find((o) => o.valeur === v)?.libelle ?? (d.groupe ? 'programme inconnu' : `${v} (inconnu)`);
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
    return o.length === 1 ? { valeur: o[0]!.valeur } : { raison: d.groupe ? 'programme inconnu' : 'choix inconnu' };
  }
  const n = /^-?\d+(\.\d+)?$/.test(texte) ? Number(texte) : NaN;
  const { min = -Infinity, max = Infinity, pas = 1 } = d;
  if (!Number.isFinite(n)) return { raison: 'un nombre est attendu' };
  if (n < min || n > max) return { raison: `de ${min} à ${max}${d.unite ? ` ${d.unite}` : ''} seulement${n > max && d.raison_max ? ` (${d.raison_max})` : ''}` };
  if (Math.abs(n / pas - Math.round(n / pas)) > 1e-6) return { raison: `par pas de ${String(pas).replace('.', ',')}` };
  return { valeur: n };
}
