// Les cases que la page peut modifier (session 9c, docs/PROPOSITION-9.md § 4) : semaine, types d'arrosage, sol, saison.
// Fonctions pures. Ce que Home Assistant règle déjà garde sa définition, ses bornes et ses contrôles (reglages/definitions.ts).
// Vannes, zones et planches : `champs-vannes.ts` (9d). Programmes, stations, ordre et nuit : `champs-programmes.ts` (9e).
// Cultures et méthodes OTF : `champs-cultures.ts` (9f). Heures du plan et téléphone : `champs-ha.ts` (9h).
// Une case vide ne devient jamais 0.
import type { Zones } from '../kc/calcul.ts';
import type { Solem } from '../plan/solem.ts';
import { definitions, lireValeur, type Definition } from '../reglages/definitions.ts';
import type { ConfigSol } from '../sol/config.ts';
import { reservePrudente } from '../sol/reserve.ts';
import { estObjet } from '../zones/commun.ts';
import { intensiteSysteme } from '../zones/intensite.ts';

export const MODIFIABLES = ['semaine', 'types', 'sol', 'saison', 'vannes', 'programmes', 'cultures', 'ha'] as const;
export type PageModifiable = (typeof MODIFIABLES)[number];
/** Les écrans d'un seul formulaire ; « vannes », « programmes » et « cultures » en ont plusieurs (`Ou`). */
export type PageSimple = Exclude<PageModifiable, 'vannes' | 'programmes' | 'cultures' | 'ha'>;
export const estModifiable = (p: string): p is PageModifiable => (MODIFIABLES as readonly string[]).includes(p);

/** Les cinq fichiers, tels que lus. */
export type Cible = { solem: Record<string, unknown>; zones: Zones; sol: Record<string, unknown>; especes: Record<string, unknown>; methodes: Record<string, unknown> };
export type Valeur = string | number | boolean | null;
export type Champ = {
  id: string;
  section: string;
  genre: 'time' | 'number' | 'switch' | 'select' | 'text' | 'date';
  nom: string;
  /** Ce que la case montre au départ ; vide : pas réglé. */
  texte: string;
  unite?: string;
  /** Sous la case. */
  note?: string;
  /** Ce que veut dire une case vide ; absent : vide n'est pas permis. */
  vide?: string;
  /** Une conséquence à dire quand la case change. */
  consequence?: string;
  options?: Array<{ valeur: string; libelle: string }>;
  /** Session 9d : le changement en clair, à la place de « avant → après ». */
  dire?: () => string;
  /** Session 9d : le changement est dit par `finir`, avec toutes les cases ensemble. */
  muet?: boolean;
  lire(texte: string): { valeur: Valeur } | { raison: string };
  poser(c: Cible, v: Valeur): void;
};
/** Un formulaire. `finir` : ce qui se décide avec toutes les cases (planches cochées, vanne de plus), si aucune n'est refusée. */
export type Liste = { champs: Champ[]; finir?: (c: Cible, valeurs: Record<string, string>) => Pick<Saisie, 'changes' | 'refus'> };

export type EnService = { cible: Cible; solem: Solem; zones: Zones; sol: ConfigSol };

export const virgule = (n: number) => String(n).replace('.', ',');
export const nomSysteme = (s: string) => s.replaceAll('_', ' ');
const RELIT = 'le bilan du sol relit aussi ses derniers jours avec cette valeur';

export function nombre(o: { min: number; max: number; pas?: number; vide?: boolean }) {
  return (texte: string): { valeur: Valeur } | { raison: string } => {
    const t = texte.trim().replace(',', '.');
    if (t === '') return o.vide ? { valeur: null } : { raison: 'un nombre est attendu' };
    const n = /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
    if (!Number.isFinite(n)) return { raison: 'un nombre est attendu' };
    if (n < o.min || n > o.max) return { raison: `de ${virgule(o.min)} à ${virgule(o.max)} seulement` };
    if (o.pas && Math.abs(n / o.pas - Math.round(n / o.pas)) > 1e-6) return { raison: o.pas === 1 ? 'un nombre entier est attendu' : `par pas de ${virgule(o.pas)}` };
    return { valeur: n };
  };
}
export const choix = (options: Array<{ valeur: string; libelle: string }>) => (texte: string) => (options.some((o) => o.valeur === texte) ? { valeur: texte } : { raison: 'choix inconnu' });
export const ouiNon = (texte: string) => (texte === 'oui' || texte === 'non' ? { valeur: texte === 'oui' } : { raison: 'oui ou non est attendu' });

/** Un réglage que Home Assistant connaît déjà : même identifiant, mêmes bornes, même endroit. */
function depuisDefinition(d: Definition, section: string, nom = d.nom): Champ {
  const { fichier: v } = d;
  return {
    id: d.id, section, genre: d.genre, nom, texte: v === null ? '' : typeof v === 'boolean' ? (v ? 'oui' : 'non') : typeof v === 'number' ? virgule(v) : v,
    ...(d.unite ? { unite: d.unite } : {}), ...(d.genre === 'number' ? { note: `de ${virgule(d.min!)} à ${virgule(d.max!)}` } : {}), ...(d.note ? { consequence: d.note } : {}), ...(d.options ? { options: d.options } : {}),
    lire: (texte) => {
      if (d.genre === 'switch') return ouiNon(texte);
      if (d.genre === 'number') return lireValeur(d, texte.trim().replace(',', '.'));
      if (d.genre === 'time') return lireValeur(d, texte);
      return choix(d.options!)(texte);
    },
    poser: (c, x) => d.poser(c, x as string | number | boolean),
  };
}

/** Types qu'une vanne peut prendre : débit connu, et fréquence réglée si le pont choisit les jours. Le sien reste toujours. `null` : une vanne de plus. */
export function typesPossibles(s: EnService, i: number | null): string[] {
  const v = i === null ? null : s.zones.vannes[i]!;
  const jardins = s.zones.vannes.filter((x) => x.type !== 'verger');
  return Object.keys(s.zones.systemes).filter((t) => t === v?.systeme || (intensiteSysteme(v ?? {}, s.zones.systemes, t) !== null
    && (s.solem.choix_jours !== 'pont' || s.solem.frequence!.systemes[t] !== undefined)
    && (!v || v.type === 'verger' || jardins.some((x) => x.systeme === t) || !s.zones.vannes.some((x) => x.type === 'verger' && x.systeme === t))));
}

const PAGES: Record<PageSimple, (s: EnService, defs: Definition[]) => Champ[]> = {
  semaine: (_s, defs) => defs.flatMap((d) => {
    if (/^(debut|fin)_|^heure_limite$/.test(d.id)) return [depuisDefinition(d, 'Heures')];
    if (d.id.startsWith('plage_')) return [depuisDefinition(d, 'Plage interdite', d.nom.replace(/^Plage interdite : /, ''))];
    if (d.id.startsWith('interdit_')) return [depuisDefinition(d, 'Jours interdits', d.id.slice('interdit_'.length))];
    if (d.id === 'kc_max_part_min') return [{ ...depuisDefinition(d, 'Alerte', 'Prévenir si la culture la plus gourmande reçoit moins de'), note: 'de 0 à 100 % de son besoin ; 80 au départ ; 0 : jamais prévenir. La durée d’une vanne suit la moyenne de ses cultures, donc la plus gourmande reçoit moins que son besoin. Ce réglage prévient seulement : il ne change pas les durées.' }];
    return d.id.startsWith('duree_max_') ? [depuisDefinition(d, 'Durées max', d.nom.replace(/^Durée max : /, ''))] : [];
  }),

  types: (s) => Object.entries(s.zones.systemes).flatMap(([nom, mm], i): Champ[] => {
    const section = nomSysteme(nom);
    const mesurees = s.zones.vannes.filter((v) => v.intensites?.[nom] !== undefined).length;
    const f = s.solem.choix_jours === 'pont' ? s.solem.frequence?.systemes[nom] : undefined;
    const frequence = (c: Cible) => ((c.solem.frequence as Record<string, unknown>).systemes as Record<string, Record<string, unknown>>)[nom]!;
    return [
      {
        id: `debit_${i}`, section, genre: 'number', nom: 'Débit', texte: mm === null ? '' : virgule(mm), unite: 'mm/h', vide: 'inconnu : plus aucune durée proposée avec ce type',
        note: mesurees ? `sauf ${mesurees} vanne(s) mesurée(s) à part` : '', consequence: RELIT,
        lire: nombre({ min: 0.5, max: 150, vide: true }), poser: (c, v) => { c.zones.systemes[nom] = v as number | null; },
      },
      ...(f ? [
        { id: `ecart_${i}`, section, genre: 'number' as const, nom: 'Arroser au moins tous les', texte: virgule(f.ecart_max_jours), unite: 'jours', lire: nombre({ min: 1, max: 7, pas: 1 }), poser: (c: Cible, v: Valeur) => { frequence(c).ecart_max_jours = v; } },
        { id: `dose_min_${i}`, section, genre: 'number' as const, nom: 'Dose la plus petite', texte: virgule(f.dose_min_mm), unite: 'mm', note: 'en dessous : moins de jours, plus d’eau à chaque fois', lire: nombre({ min: 0, max: 40 }), poser: (c: Cible, v: Valeur) => { frequence(c).dose_min_mm = v; } },
        { id: `dose_max_${i}`, section, genre: 'number' as const, nom: 'Dose la plus grande', texte: f.dose_max_mm === null ? '' : virgule(f.dose_max_mm), unite: 'mm', vide: 'calculée d’après le sol', lire: nombre({ min: 1, max: 40, vide: true }), poser: (c: Cible, v: Valeur) => { frequence(c).dose_max_mm = v; } },
      ] : []),
    ];
  }),

  sol: (s) => {
    const enTexte = (v: number | null) => (v === null ? '' : virgule(v));
    const reserve = (c: Cible) => c.sol.reserve_utile_mm as Record<string, unknown>;
    const f = s.solem.choix_jours === 'pont' ? s.solem.frequence : null;
    const frequence = (c: Cible) => c.solem.frequence as Record<string, unknown>;
    const consequence = 'le manque d’eau du sol est recalculé depuis le début du suivi';
    return [
      { id: 'reserve_jardin', section: 'Réserve commune', genre: 'number', nom: 'Jardins', texte: enTexte(s.sol.reserve_utile_mm.jardin), unite: 'mm', note: 'pour tous les jardins sans réglage à part', vide: `valeur prudente, ${virgule(Math.round(reservePrudente('plein_champ')))} mm`, consequence, lire: nombre({ min: 5, max: 500, vide: true }), poser: (c, v) => { reserve(c).jardin = v; } },
      { id: 'reserve_verger', section: 'Réserve commune', genre: 'number', nom: 'Vergers', texte: enTexte(s.sol.reserve_utile_mm.verger), unite: 'mm', note: 'pour tous les vergers sans réglage à part', vide: `valeur prudente, ${virgule(Math.round(reservePrudente('verger')))} mm`, consequence, lire: nombre({ min: 5, max: 500, vide: true }), poser: (c, v) => { reserve(c).verger = v; } },
      ...(f ? [
        { id: 'infiltration', section: 'Flaques', genre: 'number' as const, nom: 'Vitesse d’absorption du sol', texte: virgule(f.infiltration_mm_h), unite: 'mm/h', note: 'limon argileux : 5 à 10 (FAO, Training Manual 5)', lire: nombre({ min: 0, max: 100 }), poser: (c: Cible, v: Valeur) => { frequence(c).infiltration_mm_h = v; } },
        { id: 'eau_en_surface', section: 'Flaques', genre: 'number' as const, nom: 'Eau tolérée en surface', texte: virgule(f.eau_en_surface_mm), unite: 'mm', note: 'à régler par un essai', lire: nombre({ min: 0.1, max: 50 }), poser: (c: Cible, v: Valeur) => { frequence(c).eau_en_surface_mm = v; } },
      ] : []),
      { id: 'part_facile', section: 'Expert : à ne changer que si tu sais pourquoi', genre: 'number', nom: 'Part facile à prendre', texte: virgule(s.sol.part_facile), note: 'part de la réserve que la plante prend sans souffrir ; de 0,1 à 0,8 (FAO-56)', consequence, lire: nombre({ min: 0.1, max: 0.8 }), poser: (c, v) => { c.sol.part_facile = v; } },
      { id: 'cible', section: 'Expert : à ne changer que si tu sais pourquoi', genre: 'number', nom: 'Cible', texte: virgule(s.sol.cible_part_raw), note: '0 : sol toujours plein ; 1 : toute l’eau facile utilisée', lire: nombre({ min: 0, max: 1 }), poser: (c, v) => { c.sol.cible_part_raw = v; } },
      { id: 'ouverture_max', section: 'Expert : à ne changer que si tu sais pourquoi', genre: 'number', nom: 'Vanne figée après', texte: virgule(s.sol.ouverture_max_min), unite: 'min', note: 'vannes sans programme', lire: nombre({ min: 1, max: 1440, pas: 1 }), poser: (c, v) => { c.sol.ouverture_max_min = v; } },
      { id: 'indisponible_max', section: 'Expert : à ne changer que si tu sais pourquoi', genre: 'number', nom: 'Jour inconnu si vanne injoignable plus de', texte: virgule(s.sol.indisponible_max_min), unite: 'min', lire: nombre({ min: 0, max: 1440, pas: 1 }), poser: (c, v) => { c.sol.indisponible_max_min = v; } },
    ];
  },

  saison: (s, defs) => {
    const semis = s.zones.semis_direct;
    const section = 'Levée des semis directs';
    const lieux = [['plein_champ', 'En plein champ'], ['serre', 'En serre']] as const;
    const systemes = Object.entries(s.zones.systemes).filter(([t, mm]) => t === semis?.systeme || (mm !== null && (s.solem.choix_jours !== 'pont' || s.solem.frequence!.systemes[t] !== undefined))).map(([t]) => ({ valeur: t, libelle: nomSysteme(t) }));
    return [
      ...s.zones.vannes.flatMap((v, i): Champ[] => {
        if (v.type === 'verger') return [];
        const options = typesPossibles(s, i).map((t) => ({ valeur: t, libelle: nomSysteme(t) }));
        return [{
          id: `type_${i}`, section: "Type d'arrosage par jardin", genre: 'select', nom: v.jardins_otf.join(', '), texte: v.systeme, options, consequence: RELIT,
          lire: choix(options), poser: (c, x) => { c.zones.vannes[i]!.systeme = x as string; },
        }];
      }),
      ...(semis ? [
        ...defs.filter((d) => d.id === 'semis_jours').map((d) => depuisDefinition(d, section, 'Durée')),
        { id: 'semis_systeme', section, genre: 'select' as const, nom: 'Type d’arrosage pendant la levée', texte: semis.systeme, options: systemes, consequence: RELIT, lire: choix(systemes), poser: (c: Cible, v: Valeur) => { c.zones.semis_direct!.systeme = v as string; } },
        ...lieux.map(([t, nom]): Champ => ({
          id: `semis_${t}`, section, genre: 'switch', nom, texte: semis.types.includes(t) ? 'oui' : 'non', consequence: RELIT, lire: ouiNon,
          poser: (c, v) => {
            const autres = c.zones.semis_direct!.types.filter((x) => x !== t);
            c.zones.semis_direct!.types = v ? [...autres, t] : autres;
          },
        })),
      ] : []),
      ...defs.filter((d) => d.id === 'arroser_engrais_verts').map((d) => depuisDefinition(d, 'Engrais verts et vergers')),
      ...defs.filter((d) => d.id.startsWith('surface_lignes_')).map((d) => depuisDefinition(d, 'Engrais verts et vergers')),
    ];
  },
};

export function champs(page: PageSimple, s: EnService): Champ[] {
  return PAGES[page](s, definitions(s.solem, s.zones, true));
}

/** Ce que l'on dit d'une case, avant et après. */
export function lisible(c: Champ, texte: string): string {
  if (texte.trim() === '') return c.vide ? `vide (${c.vide})` : 'pas réglé';
  if (c.options) return c.options.find((o) => o.valeur === texte)?.libelle ?? texte;
  return `${texte.trim().replace('.', ',')}${c.unite ? ` ${c.unite}` : ''}`;
}

export type Saisie = {
  cible: Cible;
  changes: Array<{ id: string; texte: string; consequence?: string }>;
  /** Case → pourquoi elle est refusée. */
  refus: Record<string, string>;
};

/** Lit le formulaire : chaque case doit être là, une case inchangée ne touche à rien. Aucune valeur n'est corrigée ni devinée. */
export function lireSaisie(liste: Champ[], valeurs: Record<string, string>, base: Cible, finir?: Liste['finir']): Saisie {
  const cible = structuredClone(base);
  const changes: Saisie['changes'] = [];
  const refus: Saisie['refus'] = {};
  for (const c of liste) {
    const texte = valeurs[c.id];
    if (texte === undefined) {
      refus[c.id] = 'case absente du formulaire';
      continue;
    }
    if (texte === c.texte) continue;
    const lu = c.lire(texte);
    if ('raison' in lu) {
      refus[c.id] = lu.raison;
      continue;
    }
    const avant = c.texte === '' ? null : c.lire(c.texte);
    if (avant && 'valeur' in avant && avant.valeur === lu.valeur) continue;
    if (c.texte === '' && lu.valeur === null) continue;
    c.poser(cible, lu.valeur);
    if (!c.muet) changes.push({ id: c.id, texte: c.dire?.() ?? `${c.section}, ${c.nom} : ${lisible(c, c.texte)} → ${lisible(c, texte)}`, ...(c.consequence ? { consequence: c.consequence } : {}) });
  }
  if (finir && !Object.keys(refus).length) {
    const f = finir(cible, valeurs);
    changes.push(...f.changes);
    Object.assign(refus, f.refus);
  }
  return { cible, changes, refus };
}

export const estCible = (c: { [k in keyof Cible]: unknown }): c is Cible => estObjet(c.solem) && estObjet(c.zones) && estObjet(c.sol) && estObjet(c.especes) && estObjet(c.methodes);
