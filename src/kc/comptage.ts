// Mesure du lot 17 (DA) : combien de séries sont concernées par les écarts E1, E2, E3 et E12 de
// docs/PROPOSITION-API-OTF.md. Des comptes seulement, sur le plan déjà lu : aucun appel de plus, rien n'est corrigé.
import { idRelation, saisonsLues, type PlanOtf } from '../otf/lecture.ts';
import { seriesDatees, seriesSurfaceLibre } from './cultures.ts';

type Brut = Record<string, unknown>;

export type Comptage = {
  saisons: number[];
  saisonsAbsentes: number[];
  /** E1 : pour chaque saison voisine lue, ses séries et celles qui ont des emplacements. */
  voisines: { saison: number; series: number; avecEmplacements: number }[];
  /** E1 : séries d'une saison passée dont on ne sait pas si elles sont finies. */
  passeesSansFin: number;
  /** E2 : séries « surface libre » (toutes saisons lues), et celles qui ont des emplacements. */
  surfaceLibre: { series: number; avecEmplacements: number; noms: string[] };
  /** E3 : planches dont au moins un emplacement est plus court que la planche. */
  partielles: { planches: number; emplacements: number; plusieursSeries: number; sansLongueur: number };
  /** E12 : cultures sans semaine de récolte, mais avec des mois de récolte prévus ; et sans aucune récolte prévue. */
  recoltes: { parMois: number; aucune: number };
};

const nombre = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
const listeNonVide = (v: unknown) => Array.isArray(v) && v.length > 0;

export function compter(plan: PlanOtf): Comptage {
  const lues = saisonsLues(plan);
  const avecEmplacements = new Set<string | null>();
  for (const p of plan.emplacements) if (p.series !== null && p.series !== undefined) avecEmplacements.add(idRelation(p.series));
  const dansLues = plan.series.filter((s) => lues.includes(s.season as number));

  const voisines = lues
    .filter((s) => s !== plan.saison)
    .map((saison) => {
      const dela = dansLues.filter((s) => s.season === saison);
      return { saison, series: dela.length, avecEmplacements: dela.filter((s) => avecEmplacements.has(idRelation(s.id))).length };
    });

  let passeesSansFin = 0;
  for (const s of seriesDatees(plan).values()) {
    if (s.cultures.some((c) => !c.ok && c.raison.startsWith('série de la saison'))) passeesSansFin += 1;
  }

  const libres = seriesSurfaceLibre(plan);
  const surfaceLibre = {
    series: libres.size,
    avecEmplacements: [...libres.keys()].filter((id) => avecEmplacements.has(id)).length,
    noms: [...libres.values()].map((l) => `${l.nom} (${l.espece})`),
  };

  // E3 : un emplacement plus court que sa planche (longueurs en mètres, les deux connues).
  const planches = new Map(plan.planches.map((b) => [idRelation(b.id), b]));
  const ordinaires = new Set(dansLues.filter((s) => s.use !== 'block').map((s) => idRelation(s.id)));
  const courtesParPlanche = new Map<string, Set<string>>();
  let emplacementsCourts = 0;
  let sansLongueur = 0;
  for (const p of plan.emplacements) {
    const serie = p.series === null || p.series === undefined ? null : idRelation(p.series);
    const bed = p.bed === null || p.bed === undefined ? null : idRelation(p.bed);
    if (serie === null || bed === null || !ordinaires.has(serie)) continue;
    const planche = planches.get(bed) as Brut | undefined;
    if (!planche) continue; // culture sur jardin entier : autre cas
    const occupee = nombre(p.length);
    const entiere = nombre(planche.length);
    if (occupee === null || entiere === null) { sansLongueur += 1; continue; }
    if (occupee < entiere - 0.005) {
      emplacementsCourts += 1;
      courtesParPlanche.set(bed, (courtesParPlanche.get(bed) ?? new Set<string>()).add(serie));
    }
  }

  const recoltes = { parMois: 0, aucune: 0 };
  for (const s of dansLues) {
    for (const c of Array.isArray(s.cultivations) ? (s.cultivations as Brut[]) : []) {
      if (listeNonVide(c.harvestWeeks) || listeNonVide(c.harvestWeeksExpected)) continue;
      if (listeNonVide(c.harvestMonthsExpected)) recoltes.parMois += 1;
      else recoltes.aucune += 1;
    }
  }

  return {
    saisons: lues,
    saisonsAbsentes: plan.saisonsAbsentes ?? [],
    voisines,
    passeesSansFin,
    surfaceLibre,
    partielles: {
      planches: courtesParPlanche.size,
      emplacements: emplacementsCourts,
      plusieursSeries: [...courtesParPlanche.values()].filter((l) => l.size > 1).length,
      sansLongueur,
    },
    recoltes,
  };
}

/** Les lignes affichées par `npm run otf:verifier` (aucun nom de jardin ni de planche, seulement des comptes). */
export function lignesComptage(c: Comptage): string[] {
  const l: string[] = [];
  l.push(`Saisons lues : ${c.saisons.join(', ')}${c.saisonsAbsentes.length ? ` (absentes d'OTF, non lues : ${c.saisonsAbsentes.join(', ')})` : ''}.`);
  for (const v of c.voisines) l.push(`Saison voisine ${v.saison} : ${v.series} série(s), dont ${v.avecEmplacements} avec des emplacements.`);
  l.push(`Séries d'une saison passée sans fin connue : ${c.passeesSansFin}.`);
  l.push(`Séries en surface libre : ${c.surfaceLibre.series}, dont ${c.surfaceLibre.avecEmplacements} avec des emplacements.`);
  for (const n of c.surfaceLibre.noms.slice(0, 10)) l.push(`Série en surface libre : ${n}`);
  if (c.surfaceLibre.noms.length > 10) l.push(`… et ${c.surfaceLibre.noms.length - 10} autres.`);
  const p = c.partielles;
  l.push(`Planches partiellement occupées : ${p.planches} planche(s), ${p.emplacements} emplacement(s) plus court(s) que la planche, dont ${p.plusieursSeries} planche(s) avec plusieurs séries.`);
  l.push(`Emplacements de planche sans longueur connue : ${p.sansLongueur}.`);
  l.push(`Cultures dont les récoltes ne sont prévues que par mois : ${c.recoltes.parMois}.`);
  l.push(`Cultures sans aucune récolte prévue : ${c.recoltes.aucune}.`);
  return l;
}
