// Kc du jour par planche puis par vanne (docs/SPEC.md § 5). Ne publie rien, ne commande rien.
// Une valeur inconnue reste `null` (jamais 0) et chaque inconnue est signalée.
import { idRelation, type PlanOtf } from '../otf/lecture.ts';
import { daysFromTo } from '../repris/dates.ts';
import { stageKc } from '../repris/kc.ts';
import { stageOfDay } from '../repris/stage.ts';
import { placesDuPlan, seriesDatees, seriesSurfaceLibre, type CultureDatee, type Place } from './cultures.ts';
import type { Especes } from './especes.ts';
import type { SolVanne } from '../sol/reserve.ts';
import { intensiteSysteme } from '../zones/intensite.ts';
import { EXCES_MAX_PCT_DEFAUT, intensiteStation, type IntensiteStation, type MelangeLevee } from './melange.ts';
import { finDeLevee, semisDeLaVanne, semisLisible, type ReglagesSemis, type SemisManuel, type SemisVanne } from './semis.ts';
import { interventionsParSerie, paillageDuJour, systemeDuJour, type TableMethodes, type TypePaillage } from './methodes.ts';

export type ExceptionZones = { jardin?: string; planche: string | number; systeme?: string; paillage?: boolean;
  /** Suite du lot 29 : débit mesuré sur cette planche (système → L/h). */
  debits_l_h?: Record<string, number>;
};
export type VanneZones = {
  entite: string;
  type: 'serre' | 'plein_champ' | 'verger';
  jardins_otf: string[];
  systeme: string;
  exceptions?: ExceptionZones[] | null;
  kc_fixe?: number | null;
  surface_m2?: number | null;
  /** Lot 27c, verger : surface des lignes d'arbres (m²), sans la prairie ; `null` ou absente : inconnue. */
  surface_lignes_m2?: number | null;
  /** Lot 28 : micro-aspersion des semis, à la main (`auto` si absent). */
  semis_direct?: SemisManuel | null;
  /** Suite du lot 29 : intensités mesurées sur cette vanne (système → mm/h) ; elles passent devant `systemes`. */
  intensites?: Record<string, number> | null;
  /** 0.16.0 : la réserve d'eau de ce sol (sol/reserve.ts) ; absent : le réglage commun de sol.yaml. */
  sol?: SolVanne | null;
};
/** `config/zones.yaml`, déjà vérifié par validerZones. */
export type Zones = {
  coefficients: { k_abri: number; paillage_plastique: number };
  systemes: Record<string, number | null>;
  /** Lot 28 : système pendant la levée des semis directs ; absent : rien n'est déduit. */
  semis_direct?: ReglagesSemis | null;
  /** Suite du lot 29 : arroser les engrais verts pendant leur levée ; absent : non. Réglable aussi depuis Home Assistant. */
  arroser_engrais_verts?: boolean;
  vannes: VanneZones[];
};

export type CultureJour = {
  idSerie: string;
  serie: string;
  espece: string;
  /** Culture de référence retenue (id), `engrais_vert`, ou `null` si l'espèce n'est pas rattachée. */
  reference: string | null;
  stade: string | null;
  kc: number | null;
  /** Lot 28 : lundi de la semaine de semis, seulement pour un semis direct noté dans OTF. */
  semisLe?: string;
};

export type PlancheJour = {
  jardin: string;
  /** `null` : culture posée sur le jardin entier. */
  planche: string | null;
  surfaceM2: number | null;
  cultures: CultureJour[];
  /** Kc de la planche (plus grand Kc des cultures présentes, × facteur de paillage) ; `null` si vide ou inconnu. */
  kc: number | null;
  /** Paillage du jour (`null` : aucun) et son facteur sur le Kc ; facteur `null` = inconnu, aucune réduction appliquée. */
  paillage: TypePaillage | null;
  facteurPaillage: number | null;
  /** Système du jour (planche cultivée seulement) et d'où il vient. */
  systeme: string | null;
  origineSysteme: 'serie' | 'reprise' | 'exception' | 'vanne' | null;
  /** Seul un engrais vert passé sa période d'arrosage (ou option éteinte) est là : planche non arrosée, hors calcul, comptée à part. */
  engraisVertHorsCalcul: boolean;
};

/** La culture (espèce) au Kc le plus haut d'une vanne : son Kc (paillage compris) et toute sa surface. */
export type CultureKcMax = { culture: string; kc: number; surfaceM2: number | null };

export type VanneJour = {
  entite: string;
  type: VanneZones['type'];
  /** Kc pondéré par la surface des planches cultivées ; `null` si inconnu ou sans culture. */
  kc: number | null;
  /** Pour information quand `kc` est inconnu : Kc de la seule surface connue, et part de surface inconnue (0 à 1). */
  kcSurfaceConnue: number | null;
  partInconnue: number | null;
  /** Surface cultivée / surface des planches de la vanne (0 à 1) ; `null` si une surface manque. */
  partCultivee: number | null;
  surfaceCultiveeM2: number | null;
  culturePrincipale: string | null;
  /** `null` sans culture, ou si le Kc d'une culture présente est inconnu (on ne sait pas laquelle est la plus haute). */
  cultureKcMax: CultureKcMax | null;
  /** Rien à arroser ce jour, et on en est sûr (aucune culture, aucune série sans date, jour dans la saison lue).
   * `kc` reste `null` ici. */
  aucuneCulture: boolean;
  /** Planches d'engrais vert sorties du calcul (surface `null` si l'une d'elles est inconnue). */
  engraisVertHorsCalcul: { planches: number; surfaceM2: number | null };
  /** K_abri (serre) : donné à côté, n'entre pas dans le Kc (il s'applique à l'ETM). 1 hors serre. */
  kAbri: number;
  /** Système du jour de la vanne : celui de la plus grande surface cultivée (Q3) ; sinon son système par défaut. */
  systeme: string;
  /** Surface cultivée (m², surfaces connues) par système ce jour : l'écart entre systèmes est publié. */
  systemes: Record<string, number>;
  /** Lot 28 : la vanne est comptée dans le système des semis directs, et pourquoi ; absent : non. */
  semisDirect?: SemisVanne;
  /** Suite du lot 29 : intensité de calcul du jour (mm/h), `null` inconnue ; celle de la planche la plus arrosée. Absentes : verger. */
  intensiteMmH?: number | null;
  intensiteMaxMmH?: number | null;
  /** Ce que reçoit la planche de la culture au Kc le plus haut (la moins arrosée, s'il y en a plusieurs). Absente : verger ou sans culture. */
  intensiteKcMaxMmH?: number | null;
  /** Station en partie en levée : les deux parts et ce que chacune reçoit. */
  melange?: MelangeLevee;
  /** Une planche cultivée de la vanne est en arrosage de reprise (aucun coefficient, voir SPEC § 5). */
  enReprise: boolean;
  planches: PlancheJour[];
};

export type ResultatKc = {
  date: string;
  vannes: VanneJour[];
  /** Ce qui demande une action du maraîcher (compté par le capteur d'alerte). */
  aTraiter: string[];
  /** Le reste, regroupé : à lire, rien à faire. */
  informations: string[];
  methodesInconnues: string[];
};

/** Nombre de planches (ou de fois) par message d'information. */
class Comptes {
  private readonly compte = new Map<string, number>();
  ajouter(m: string): void {
    this.compte.set(m, (this.compte.get(m) ?? 0) + 1);
  }
  liste(): string[] {
    return [...this.compte].map(([m, n]) => `${m} : ${n} planche(s).`);
  }
}

const vannesEtNoms = (l: VanneJour[]) => `${l.length} vanne(s) (${l.map((v) => v.entite).join(', ')})`;

const somme = (l: number[]) => l.reduce((a, b) => a + b, 0);

/**
 * La culture au Kc le plus haut : c'est elle qui demande le plus d'eau. Le Kc d'une espèce est le plus grand de
 * ses planches, paillage compris. Égalité (au millième publié) : la plus grande surface, puis l'ordre alphabétique.
 */
export function cultureAuKcMax(cultivees: PlancheJour[]): CultureKcMax | null {
  const especes = new Map<string, { kc: number; connue: number; incomplete: boolean }>();
  for (const p of cultivees) {
    const kcParEspece = new Map<string, number>();
    for (const c of p.cultures) {
      if (c.kc === null) return null;
      kcParEspece.set(c.espece, Math.max(c.kc * (p.facteurPaillage ?? 1), kcParEspece.get(c.espece) ?? 0));
    }
    for (const [espece, kc] of kcParEspece) {
      const e = especes.get(espece) ?? { kc: 0, connue: 0, incomplete: false };
      especes.set(espece, { kc: Math.max(e.kc, kc), connue: e.connue + (p.surfaceM2 ?? 0), incomplete: e.incomplete || p.surfaceM2 === null });
    }
  }
  const millieme = (kc: number) => Math.round(kc * 1000);
  const premiere = [...especes].sort(
    (a, b) => millieme(b[1].kc) - millieme(a[1].kc) || b[1].connue - a[1].connue || a[0].localeCompare(b[0], 'fr'),
  )[0];
  if (!premiere) return null;
  const [culture, { kc, connue, incomplete }] = premiere;
  return { culture, kc, surfaceM2: incomplete ? null : connue };
}

/** L'exception de zones.yaml qui vise cette planche (`jardin` facultatif si la vanne n'arrose qu'un jardin). */
function exceptionDe(v: VanneZones, p: Pick<Place, 'jardin' | 'planche'>): ExceptionZones | undefined {
  if (p.planche === null) return undefined;
  return (v.exceptions ?? []).find((e) => (e.jardin ?? (v.jardins_otf.length === 1 ? v.jardins_otf[0] : undefined)) === p.jardin && String(e.planche) === p.planche);
}

/** Intensité de la vanne ce jour : son système ; station en levée : ses planches, chacune avec le sien (melange.ts). */
function intensiteDuJour(v: VanneZones, zones: Zones, cultivees: PlancheJour[], systeme: string, semis: SemisVanne | undefined, date: string): IntensiteStation & { /** Intensité propre à chaque planche cultivée. */ parPlanche: Map<PlancheJour, number | null> } {
  const debitDe = (p: PlancheJour, s: string) => exceptionDe(v, p)?.debits_l_h?.[s];
  const planche = (p: PlancheJour, s: string, levee: boolean) => {
    const debit = debitDe(p, s);
    const intensite_mm_h = debit === undefined ? intensiteSysteme(v, zones.systemes, s) : p.surfaceM2 ? debit / p.surfaceM2 : null;
    return { surface_m2: p.surfaceM2, intensite_mm_h, levee, mesuree: debit !== undefined };
  };
  const enLevee = (p: PlancheJour) => !!semis && (semis.origine === 'manuel' || finDeLevee(p, zones.semis_direct!, date) !== null);
  const chacune = cultivees.map((p) => (enLevee(p) ? planche(p, systeme, true) : planche(p, p.systeme!, false)));
  const parPlanche = new Map(cultivees.map((p, i) => [p, chacune[i]!.intensite_mm_h]));
  if (semis && cultivees.length) return { ...intensiteStation(chacune, zones.semis_direct!.exces_max_pct ?? EXCES_MAX_PCT_DEFAUT), parPlanche };
  // Débits mesurés : leur moyenne sur les planches du système de la vanne.
  const siennes = cultivees.filter((p) => p.systeme === systeme);
  if (siennes.some((p) => debitDe(p, systeme) !== undefined)) return { ...intensiteStation(siennes.map((p) => planche(p, systeme, false)), Infinity), parPlanche };
  const intensite = intensiteSysteme(v, zones.systemes, systeme);
  return { calcul: intensite, max: intensite, parPlanche };
}

/** L'intensité que reçoit la culture au Kc le plus haut, là où elle a ce Kc : la planche la moins arrosée. Une inconnue : `null`. */
function intensiteDuKcMax(max: CultureKcMax, parPlanche: Map<PlancheJour, number | null>): number | null {
  const siennes = [...parPlanche].filter(([p]) => p.cultures.some((c) => c.espece === max.culture && c.kc !== null && Math.round(c.kc * (p.facteurPaillage ?? 1) * 1000) >= Math.round(max.kc * 1000)));
  return !siennes.length || siennes.some(([, i]) => i === null) ? null : Math.min(...siennes.map(([, i]) => i!));
}

export function calculerKc(plan: PlanOtf, zones: Zones, especes: Especes, methodes: TableMethodes, date: string): ResultatKc {
  const aTraiter = new Set<string>();
  const comptes = new Comptes();
  const inconnues = new Set<string>();
  const interventions = interventionsParSerie(plan, methodes, (m) => aTraiter.add(m), (nom) => inconnues.add(nom));
  const series = seriesDatees(plan);
  const prevues = new Set<string>();
  const terminees = new Set<string>();
  /** Série sans date de début mais dont la fin prévue est passée : elle ne concerne pas le calcul du jour. */
  const terminee = (c: CultureDatee) => !c.ok && c.fin !== undefined && date > c.fin;
  for (const s of series.values()) {
    for (const c of s.cultures) {
      if (terminee(c)) terminees.add(s.nom);
      else if (!c.ok) aTraiter.add(`Série « ${c.serie} » (${c.espece}) : ${c.raison}, ignorée.`);
      else if (c.datesPrevues) prevues.add(s.nom);
    }
  }
  const places = [...placesDuPlan(plan, series).values()];

  // Cultures que le plan contient mais qu'on ne peut pas placer : série inconnue ou d'une autre saison, ou
  // jardin introuvable. La vanne touchée (toutes, si on ne sait pas laquelle) n'est pas « sans culture ».
  const nomsJardins = new Map(plan.jardins.map((j) => [idRelation(j.id), typeof j.name === 'string' ? j.name : `Jardin ${String(j.id)}`]));
  const jardinDesPlanches = new Map(plan.planches.map((b) => [idRelation(b.id), nomsJardins.get(idRelation(b.plot ?? b.plotId))]));
  const seriesInconnues = new Map<string, number>(); // nom du jardin → emplacements
  // Séries « surface libre » (E2 a) : leur surface n'est pas prise en compte. Ce jour-là, seules celles dont la
  // période (prévue par OTF) n'est pas finie ni à venir comptent ; les autres sont dites en information.
  const libres = seriesSurfaceLibre(plan);
  const libresActives = new Map([...libres].filter(([, l]) => !(l.fin !== null && date > l.fin) && !(l.debut !== null && date < l.debut)));
  for (const l of libresActives.values()) {
    aTraiter.add(`Série « ${l.nom} » (${l.espece}) en surface libre : sa surface n'est pas prise en compte, culture non comptée.`);
  }
  const libreParJardin = new Map<string, number>(); // nom du jardin → emplacements en surface libre
  let nonRattaches = 0;
  for (const p of plan.emplacements) {
    if (p.series === null || p.series === undefined) continue;
    const idSerie = idRelation(p.series) ?? '';
    const connue = series.has(idSerie);
    const jardin = (p.bed === null || p.bed === undefined ? undefined : jardinDesPlanches.get(idRelation(p.bed)))
      ?? (p.plot === null || p.plot === undefined ? undefined : nomsJardins.get(idRelation(p.plot)));
    if (jardin === undefined) nonRattaches += 1;
    else if (libres.has(idSerie)) {
      if (libresActives.has(idSerie)) libreParJardin.set(jardin, (libreParJardin.get(jardin) ?? 0) + 1);
    } else if (!connue) seriesInconnues.set(jardin, (seriesInconnues.get(jardin) ?? 0) + 1);
  }
  if (nonRattaches) aTraiter.add(`Emplacements au jardin introuvable : ${nonRattaches} (culture non comptée).`);

  /** Les cultures présentes ce jour sur une place, avec leur Kc. */
  const culturesDuJour = (place: Place): { cultures: CultureJour[]; engraisVertSorti: boolean } => {
    const resultat: CultureJour[] = [];
    let engraisVertSorti = false;
    for (const idSerie of place.series) {
      const serie = series.get(idSerie);
      for (const c of serie?.cultures ?? []) {
        if (!c.ok) continue;
        const d = c.dates;
        const semis = d.implantationKind === 'direct-sowing' && !c.datesPrevues ? { semisLe: d.dayZero } : {};
        const rattachement = especes.parNom.get(d.plantName);
        if (rattachement?.kind === 'reference') {
          const crop = rattachement.culture;
          const st = stageOfDay({ crop, dates: d, declarations: [], bedId: place.cle, date });
          if (st.status === 'absent') continue;
          if (st.status !== 'staged') {
            aTraiter.add(`« ${d.plantName} » (${crop.id}) : stade introuvable ce jour (${st.status}), Kc inconnu.`);
            resultat.push({ idSerie: d.seriesId, serie: d.seriesName, espece: d.plantName, reference: crop.id, stade: null, kc: null, ...semis });
            continue;
          }
          const k = stageKc(crop, st.position, [], date);
          if (k === null) aTraiter.add(`« ${d.plantName} » (${crop.id}) : Kc du stade introuvable, Kc inconnu.`);
          resultat.push({ idSerie: d.seriesId, serie: d.seriesName, espece: d.plantName, reference: crop.id, stade: st.label, kc: k?.kc ?? null, ...semis });
          continue;
        }
        // Engrais vert ou espèce non rattachée : présence de la semaine d'implantation à la dernière récolte connue.
        if (date < d.presenceStart || (d.lastHarvest !== null && date > d.lastHarvest)) continue;
        if (rattachement?.kind === 'engrais_vert') {
          // Arrosé les premiers jours après semis (jour 0 compté), puis la planche sort du calcul. Coefficients de ferme.
          // Option éteinte (par défaut) : jamais arrosé, la planche est hors calcul dès le semis.
          if (zones.arroser_engrais_verts !== true) {
            engraisVertSorti = true;
            continue;
          }
          const { kcEngraisVert, joursEngraisVert } = especes;
          if (joursEngraisVert !== null && daysFromTo(d.dayZero, date) >= joursEngraisVert) {
            engraisVertSorti = true;
            continue;
          }
          const connu = kcEngraisVert !== null && joursEngraisVert !== null;
          if (!connu) aTraiter.add(`Engrais vert « ${d.plantName} » : Kc inconnu (kc_engrais_vert ou jours_engrais_vert non renseigné).`);
          resultat.push({ idSerie: d.seriesId, serie: d.seriesName, espece: d.plantName, reference: 'engrais_vert', stade: null, kc: connu ? kcEngraisVert : null, ...semis });
        } else {
          aTraiter.add(`Espèce « ${d.plantName} » sans Kc (à ajouter dans especes.yaml) : Kc inconnu.`);
          resultat.push({ idSerie: d.seriesId, serie: d.seriesName, espece: d.plantName, reference: null, stade: null, kc: null, ...semis });
        }
      }
    }
    return { cultures: resultat, engraisVertSorti };
  };

  const vannes = zones.vannes.map((v): VanneJour => {
    const kAbri = v.type === 'serre' ? zones.coefficients.k_abri : 1;
    if (v.type === 'verger' && typeof v.kc_fixe === 'number') {
      // Verger : Kc fixe de zones.yaml (pas dans OTF, QUESTIONS Q6).
      return {
        entite: v.entite, type: v.type, kc: v.kc_fixe, kcSurfaceConnue: null, partInconnue: null,
        partCultivee: null, surfaceCultiveeM2: v.surface_m2 ?? null, culturePrincipale: 'verger', kAbri, aucuneCulture: false,
        cultureKcMax: { culture: 'verger', kc: v.kc_fixe, surfaceM2: v.surface_m2 ?? null },
        engraisVertHorsCalcul: { planches: 0, surfaceM2: 0 },
        systeme: v.systeme, systemes: {}, enReprise: false, planches: [],
      };
    }
    const sesPlaces = places.filter((p) => v.jardins_otf.includes(p.jardin));
    const planches = sesPlaces.map((p): PlancheJour => {
      const { cultures, engraisVertSorti } = culturesDuJour(p);
      if (cultures.length > 1) comptes.ajouter('Plusieurs cultures le même jour sur une planche (plus grand Kc retenu)');
      const connus = cultures.map((c) => c.kc);
      const base = cultures.length === 0 || connus.some((k) => k === null) ? null : Math.max(...(connus as number[]));
      if (cultures.length === 0) {
        return { jardin: p.jardin, planche: p.planche, surfaceM2: p.surfaceM2, cultures, kc: null, paillage: null, facteurPaillage: 1, systeme: null, origineSysteme: null, engraisVertHorsCalcul: engraisVertSorti };
      }
      const presentes = [...new Set(cultures.map((c) => c.idSerie))];
      const exception = exceptionDe(v, p);

      // Paillage : exception de planche de zones.yaml, sinon interventions de la série, sinon aucun (SPEC § 4).
      let paillage: TypePaillage | null;
      if (exception?.paillage !== undefined) paillage = exception.paillage ? 'plastique' : null;
      else {
        const poses = presentes.flatMap((id) => paillageDuJour(interventions.get(id), date) ?? []);
        if (poses.length > 1) comptes.ajouter('Paillage : plusieurs séries paillées sur une planche (le plus récent retenu)');
        paillage = poses.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).at(-1)?.type ?? null;
      }
      // Facteur sur le Kc seulement s'il est sourcé (plastique : FAO-56 chap. 10) ; sinon aucune réduction, signalé.
      const facteurPaillage = paillage === null ? 1 : paillage === 'plastique' ? zones.coefficients.paillage_plastique : null;
      if (facteurPaillage === null) comptes.ajouter(`Paillage « ${paillage} » : aucun facteur sourcé, aucune réduction du Kc`);
      const kc = base === null ? null : base * (facteurPaillage ?? 1);

      // Système : intervention de la série (la plus récente si plusieurs séries), sinon exception, sinon vanne.
      const choix = presentes.flatMap((id) => systemeDuJour(interventions.get(id), date) ?? []);
      if (new Set(choix.map((c) => c.systeme)).size > 1) {
        comptes.ajouter('Systèmes : séries à systèmes différents sur une planche (intervention la plus récente retenue)');
      }
      const retenu = choix.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).at(-1);
      const systeme = retenu?.systeme ?? exception?.systeme ?? v.systeme;
      const origineSysteme = retenu ? (retenu.reprise ? 'reprise' : 'serie') : exception?.systeme ? 'exception' : 'vanne';
      return { jardin: p.jardin, planche: p.planche, surfaceM2: p.surfaceM2, cultures, kc, paillage, facteurPaillage, systeme, origineSysteme, engraisVertHorsCalcul: false };
    });

    const cultivees = planches.filter((p) => p.cultures.length > 0);
    const sorties = planches.filter((p) => p.engraisVertHorsCalcul);
    const engraisVertHorsCalcul = {
      planches: sorties.length,
      surfaceM2: sorties.some((p) => p.surfaceM2 === null) ? null : somme(sorties.map((p) => p.surfaceM2 as number)),
    };
    const surfaces = cultivees.map((p) => p.surfaceM2);
    // Vide à cause d'une série qu'on ne sait pas dater, ou d'un jour hors de la saison lue (mauvais OTF_SAISON,
    // nouvelle saison pas encore réglée) : inconnu, pas « rien à arroser ».
    const horsSaison = Number(date.slice(0, 4)) !== plan.saison;
    const serieSansDate = sesPlaces.some((p) => p.series.some((id) => series.get(id)?.cultures.some((c) => !c.ok && !terminee(c))));
    const inconnus = somme(v.jardins_otf.map((j) => seriesInconnues.get(j) ?? 0));
    if (inconnus) aTraiter.add(`${v.entite} : ${inconnus} emplacement(s) d'une série inconnue ou d'une autre saison (culture non comptée).`);
    const enSurfaceLibre = somme(v.jardins_otf.map((j) => libreParJardin.get(j) ?? 0));
    if (enSurfaceLibre) aTraiter.add(`${v.entite} : ${enSurfaceLibre} emplacement(s) en surface libre (culture non comptée).`);
    const videIncertain = cultivees.length === 0 && (serieSansDate || horsSaison || inconnus > 0 || nonRattaches > 0 || enSurfaceLibre > 0);
    const aucuneCulture = cultivees.length === 0 && !videIncertain && v.type !== 'verger' && v.jardins_otf.length > 0;
    const surfaceCultivee = surfaces.some((s) => s === null) || videIncertain ? null : somme(surfaces as number[]);
    const toutes = planches.map((p) => p.surfaceM2);
    const surfaceTotale = toutes.some((s) => s === null) ? null : somme(toutes as number[]);
    const partCultivee = aucuneCulture
      ? 0
      : surfaceCultivee === null || surfaceTotale === null || surfaceTotale === 0 ? null : surfaceCultivee / surfaceTotale;
    if (surfaceTotale === null) aTraiter.add(`${v.entite} : surface d'une planche inconnue.`);

    // Kc de la vanne : moyenne pondérée par la surface des planches cultivées (SPEC § 5, Q2).
    const connues = cultivees.filter((p) => p.kc !== null && p.surfaceM2 !== null);
    const surfaceConnue = somme(connues.map((p) => p.surfaceM2 as number));
    const kcSurfaceConnue = surfaceConnue > 0 ? somme(connues.map((p) => (p.kc as number) * (p.surfaceM2 as number))) / surfaceConnue : null;
    const complet = cultivees.length > 0 && connues.length === cultivees.length;
    const kc = complet ? kcSurfaceConnue : null;
    const partInconnue = complet || surfaceCultivee === null || surfaceCultivee === 0 ? null : 1 - surfaceConnue / surfaceCultivee;

    // Deux causes d'un Kc inconnu qu'aucune autre ligne ne dit.
    if (complet && kcSurfaceConnue === null) aTraiter.add(`${v.entite} : surface cultivée nulle, Kc inconnu.`);
    if (v.type === 'verger' && cultivees.length === 0) aTraiter.add(`${v.entite} : verger sans « kc_fixe » ni culture, Kc inconnu.`);

    // Culture principale : l'espèce qui couvre la plus grande surface cultivée (une surface inconnue ne compte
    // pas dans ce classement ; elle a déjà rendu le Kc inconnu ci-dessus).
    const parEspece = new Map<string, number>();
    for (const p of cultivees) {
      for (const c of new Set(p.cultures.map((x) => x.espece))) if (p.surfaceM2 !== null) parEspece.set(c, (parEspece.get(c) ?? 0) + p.surfaceM2);
    }
    const culturePrincipale = [...parEspece].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'fr'))[0]?.[0] ?? null;

    // Système de la vanne (Q3) : celui de la plus grande surface cultivée connue ; sinon son système par défaut.
    const systemes: Record<string, number> = {};
    for (const p of cultivees) if (p.systeme !== null && p.surfaceM2 !== null) systemes[p.systeme] = (systemes[p.systeme] ?? 0) + p.surfaceM2;
    // Lot 28 : une planche en levée (ou un réglage à la main) met toute la station dans le système des semis.
    const semisDirect = semisDeLaVanne(v, planches, zones.semis_direct, date);
    const systeme = semisDirect ? zones.semis_direct!.systeme : Object.entries(systemes).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? v.systeme;
    const station = v.type === 'verger' ? null : intensiteDuJour(v, zones, cultivees, systeme, semisDirect ?? undefined, date);
    const kcMax = cultureAuKcMax(cultivees);
    const enReprise = cultivees.some((p) => p.origineSysteme === 'reprise');

    return {
      entite: v.entite, type: v.type, kc, kcSurfaceConnue: complet ? null : kcSurfaceConnue, partInconnue,
      partCultivee, surfaceCultiveeM2: surfaceCultivee, culturePrincipale, cultureKcMax: kcMax, aucuneCulture, engraisVertHorsCalcul, kAbri, systeme, systemes, enReprise, planches,
      ...(semisDirect ? { semisDirect } : {}),
      ...(station ? { intensiteMmH: station.calcul, intensiteMaxMmH: station.max, ...(kcMax ? { intensiteKcMaxMmH: intensiteDuKcMax(kcMax, station.parPlanche) } : {}) } : {}), ...(station?.melange ? { melange: station.melange } : {}),
    };
  });
  const informations: string[] = [];
  if (plan.saisonsAbsentes?.length) {
    informations.push(`Saison(s) voisine(s) absente(s) d'OTF, non lue(s) : ${plan.saisonsAbsentes.join(', ')}.`);
  }
  const libresHors = libres.size - libresActives.size;
  if (libresHors > 0) informations.push(`Séries en surface libre hors période ce jour : ${libresHors}.`);
  if (prevues.size) informations.push(`Dates prévues (pas de tâche de semis ni de plantation) : ${prevues.size} série(s) (${[...prevues].join(', ')}).`);
  if (terminees.size) informations.push(`Séries terminées sans date de début (fin prévue passée) : ${terminees.size} série(s) (${[...terminees].join(', ')}).`);
  const avecEngraisVert = vannes.filter((v) => v.engraisVertHorsCalcul.planches > 0);
  if (avecEngraisVert.length) {
    const n = somme(avecEngraisVert.map((v) => v.engraisVertHorsCalcul.planches));
    informations.push(`Engrais vert hors calcul : ${avecEngraisVert.length} vanne(s), ${n} planche(s)${zones.arroser_engrais_verts === true ? '' : ' (option « arroser les engrais verts » éteinte)'}.`);
  }
  const vides = vannes.filter((v) => v.aucuneCulture);
  if (vides.length) informations.push(`Aucune culture à arroser ce jour : ${vannesEtNoms(vides)}.`);
  const sansKc = vannes.filter((v) => v.kc === null && !v.aucuneCulture);
  if (sansKc.length) informations.push(`Kc inconnu : ${vannesEtNoms(sansKc)}.`);
  for (const v of vannes) if (v.semisDirect && !v.aucuneCulture) informations.push(`${v.entite} : comptée en ${v.systeme} (${semisLisible(v.semisDirect)}).`);
  informations.push(...comptes.liste());
  return { date, vannes, aTraiter: [...aTraiter], informations, methodesInconnues: [...inconnues] };
}
