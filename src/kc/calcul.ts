// Kc du jour par planche puis par vanne (docs/SPEC.md § 5). Ne publie rien, ne commande rien.
// Une valeur inconnue reste `null` (jamais 0) et chaque inconnue est signalée.
import type { PlanOtf } from '../otf/lecture.ts';
import { daysFromTo } from '../repris/dates.ts';
import { stageKc } from '../repris/kc.ts';
import { stageOfDay } from '../repris/stage.ts';
import { placesDuPlan, seriesDatees, type Place } from './cultures.ts';
import type { Especes } from './especes.ts';
import { interventionsParSerie, paillageDuJour, systemeDuJour, type TableMethodes, type TypePaillage } from './methodes.ts';

export type ExceptionZones = { jardin?: string; planche: string | number; systeme?: string; paillage?: boolean };
export type VanneZones = {
  entite: string;
  type: 'serre' | 'plein_champ' | 'verger';
  jardins_otf: string[];
  systeme: string;
  exceptions?: ExceptionZones[] | null;
  kc_fixe?: number | null;
  surface_m2?: number | null;
};
/** `config/zones.yaml`, déjà vérifié par validerZones. */
export type Zones = {
  coefficients: { k_abri: number; paillage_plastique: number };
  systemes: Record<string, number | null>;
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
  /** Seul un engrais vert passé sa période d'arrosage est là : planche non arrosée, hors calcul, comptée à part. */
  engraisVertHorsCalcul: boolean;
};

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
  /** Planches d'engrais vert sorties du calcul (surface `null` si l'une d'elles est inconnue). */
  engraisVertHorsCalcul: { planches: number; surfaceM2: number | null };
  /** K_abri (serre) : donné à côté, n'entre pas dans le Kc (il s'applique à l'ETM). 1 hors serre. */
  kAbri: number;
  /** Système du jour de la vanne : celui de la plus grande surface cultivée (Q3) ; sinon son système par défaut. */
  systeme: string;
  /** Surface cultivée (m², surfaces connues) par système ce jour : l'écart entre systèmes est publié. */
  systemes: Record<string, number>;
  /** Une planche cultivée de la vanne est en arrosage de reprise (aucun coefficient, voir SPEC § 5). */
  enReprise: boolean;
  planches: PlancheJour[];
};

export type ResultatKc = { date: string; vannes: VanneJour[]; signalements: string[]; methodesInconnues: string[] };

/** Signalements regroupés : une ligne par message, avec le nombre de fois. */
class Signalements {
  private readonly compte = new Map<string, number>();
  ajouter(m: string): void {
    this.compte.set(m, (this.compte.get(m) ?? 0) + 1);
  }
  liste(): string[] {
    return [...this.compte].map(([m, n]) => (n > 1 ? `${m} (× ${n})` : m));
  }
}

const somme = (l: number[]) => l.reduce((a, b) => a + b, 0);

/** L'exception de zones.yaml qui vise cette planche (`jardin` facultatif si la vanne n'arrose qu'un jardin). */
function exceptionDe(v: VanneZones, p: Place): ExceptionZones | undefined {
  if (p.planche === null) return undefined;
  return (v.exceptions ?? []).find((e) => (e.jardin ?? (v.jardins_otf.length === 1 ? v.jardins_otf[0] : undefined)) === p.jardin && String(e.planche) === p.planche);
}

export function calculerKc(plan: PlanOtf, zones: Zones, especes: Especes, methodes: TableMethodes, date: string): ResultatKc {
  const sig = new Signalements();
  const inconnues = new Set<string>();
  const interventions = interventionsParSerie(plan, methodes, (m) => sig.ajouter(m), (nom) => inconnues.add(nom));
  const series = seriesDatees(plan);
  for (const s of series.values()) {
    for (const c of s.cultures) if (!c.ok) sig.ajouter(`Série « ${c.serie} » (${c.espece}) : ${c.raison}, ignorée.`);
  }
  const places = [...placesDuPlan(plan, series).values()];

  /** Les cultures présentes ce jour sur une place, avec leur Kc. */
  const culturesDuJour = (place: Place): { cultures: CultureJour[]; engraisVertSorti: boolean } => {
    const resultat: CultureJour[] = [];
    let engraisVertSorti = false;
    for (const idSerie of place.series) {
      const serie = series.get(idSerie);
      for (const c of serie?.cultures ?? []) {
        if (!c.ok) continue;
        const d = c.dates;
        const rattachement = especes.parNom.get(d.plantName);
        if (rattachement?.kind === 'reference') {
          const crop = rattachement.culture;
          const st = stageOfDay({ crop, dates: d, declarations: [], bedId: place.cle, date });
          if (st.status === 'absent') continue;
          if (st.status !== 'staged') {
            sig.ajouter(`« ${d.plantName} » (${crop.id}) : stade introuvable ce jour (${st.status}), Kc inconnu.`);
            resultat.push({ idSerie: d.seriesId, serie: d.seriesName, espece: d.plantName, reference: crop.id, stade: null, kc: null });
            continue;
          }
          const k = stageKc(crop, st.position, [], date);
          if (k === null) sig.ajouter(`« ${d.plantName} » (${crop.id}) : Kc du stade introuvable, Kc inconnu.`);
          resultat.push({ idSerie: d.seriesId, serie: d.seriesName, espece: d.plantName, reference: crop.id, stade: st.label, kc: k?.kc ?? null });
          continue;
        }
        // Engrais vert ou espèce non rattachée : présence de la semaine d'implantation à la dernière récolte connue.
        if (date < d.presenceStart || (d.lastHarvest !== null && date > d.lastHarvest)) continue;
        if (rattachement?.kind === 'engrais_vert') {
          // Arrosé les premiers jours après semis (jour 0 compté), puis la planche sort du calcul. Coefficients de ferme.
          const { kcEngraisVert, joursEngraisVert } = especes;
          if (joursEngraisVert !== null && daysFromTo(d.dayZero, date) >= joursEngraisVert) {
            engraisVertSorti = true;
            continue;
          }
          const connu = kcEngraisVert !== null && joursEngraisVert !== null;
          if (!connu) sig.ajouter(`Engrais vert « ${d.plantName} » : Kc inconnu (kc_engrais_vert ou jours_engrais_vert non renseigné).`);
          resultat.push({ idSerie: d.seriesId, serie: d.seriesName, espece: d.plantName, reference: 'engrais_vert', stade: null, kc: connu ? kcEngraisVert : null });
        } else {
          sig.ajouter(`Espèce « ${d.plantName} » sans Kc (absente de especes.yaml) : Kc inconnu.`);
          resultat.push({ idSerie: d.seriesId, serie: d.seriesName, espece: d.plantName, reference: null, stade: null, kc: null });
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
        partCultivee: null, surfaceCultiveeM2: v.surface_m2 ?? null, culturePrincipale: 'verger', kAbri,
        engraisVertHorsCalcul: { planches: 0, surfaceM2: 0 },
        systeme: v.systeme, systemes: {}, enReprise: false, planches: [],
      };
    }
    const sesPlaces = places.filter((p) => v.jardins_otf.includes(p.jardin));
    const planches = sesPlaces.map((p): PlancheJour => {
      const { cultures, engraisVertSorti } = culturesDuJour(p);
      if (cultures.length > 1) sig.ajouter(`${v.entite} : plusieurs cultures le même jour sur une planche, plus grand Kc retenu.`);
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
        if (poses.length > 1) sig.ajouter(`${v.entite} : plusieurs séries paillées sur une planche, paillage le plus récent retenu.`);
        paillage = poses.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).at(-1)?.type ?? null;
      }
      // Facteur sur le Kc seulement s'il est sourcé (plastique : FAO-56 chap. 10) ; sinon aucune réduction, signalé.
      const facteurPaillage = paillage === null ? 1 : paillage === 'plastique' ? zones.coefficients.paillage_plastique : null;
      if (facteurPaillage === null) sig.ajouter(`Paillage « ${paillage} » : aucun facteur sourcé, aucune réduction du Kc.`);
      const kc = base === null ? null : base * (facteurPaillage ?? 1);

      // Système : intervention de la série (la plus récente si plusieurs séries), sinon exception, sinon vanne.
      const choix = presentes.flatMap((id) => systemeDuJour(interventions.get(id), date) ?? []);
      if (new Set(choix.map((c) => c.systeme)).size > 1) {
        sig.ajouter(`${v.entite} : séries à systèmes différents sur une planche, intervention la plus récente retenue.`);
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
    if (sorties.length > 0) sig.ajouter(`${v.entite} : ${sorties.length} planche(s) d'engrais vert hors calcul (non arrosée(s)).`);
    const surfaces = cultivees.map((p) => p.surfaceM2);
    const surfaceCultivee = surfaces.some((s) => s === null) ? null : somme(surfaces as number[]);
    const toutes = planches.map((p) => p.surfaceM2);
    const surfaceTotale = toutes.some((s) => s === null) ? null : somme(toutes as number[]);
    const partCultivee = surfaceCultivee === null || surfaceTotale === null || surfaceTotale === 0 ? null : surfaceCultivee / surfaceTotale;
    if (surfaceTotale === null) sig.ajouter(`${v.entite} : surface d'une planche inconnue.`);

    // Kc de la vanne : moyenne pondérée par la surface des planches cultivées (SPEC § 5, Q2).
    const connues = cultivees.filter((p) => p.kc !== null && p.surfaceM2 !== null);
    const surfaceConnue = somme(connues.map((p) => p.surfaceM2 as number));
    const kcSurfaceConnue = surfaceConnue > 0 ? somme(connues.map((p) => (p.kc as number) * (p.surfaceM2 as number))) / surfaceConnue : null;
    const complet = cultivees.length > 0 && connues.length === cultivees.length;
    const kc = complet ? kcSurfaceConnue : null;
    if (cultivees.length === 0) sig.ajouter(`${v.entite} : aucune culture à arroser ce jour, pas de Kc.`);
    else if (!complet) sig.ajouter(`${v.entite} : Kc d'une planche cultivée ou sa surface inconnu, Kc de la vanne inconnu.`);
    const partInconnue = complet || surfaceCultivee === null || surfaceCultivee === 0 ? null : 1 - surfaceConnue / surfaceCultivee;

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
    const systeme = Object.entries(systemes).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? v.systeme;
    const enReprise = cultivees.some((p) => p.origineSysteme === 'reprise');

    return {
      entite: v.entite, type: v.type, kc, kcSurfaceConnue: complet ? null : kcSurfaceConnue, partInconnue,
      partCultivee, surfaceCultiveeM2: surfaceCultivee, culturePrincipale, engraisVertHorsCalcul, kAbri, systeme, systemes, enReprise, planches,
    };
  });
  return { date, vannes, signalements: sig.liste(), methodesInconnues: [...inconnues] };
}
