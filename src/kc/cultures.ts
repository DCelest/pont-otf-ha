// Les cultures du plan OTF et leurs dates (jour 0, récolte), puis leur place (planche ou jardin entier).
//
// Origine : la règle des dates suit lechampdelaurore-boop/module-irrigation-otf-public, commit 3982748,
// lib/domain/series/occupation.ts (implantationOfSeries, resolveSeriesOccupation) et
// lib/domain/crop-water/crop-calendar.ts (cultivationDates), licence PolyForm Shield 1.0.0. Code réécrit,
// simplifié (le plan brut d'OTF au lieu du modèle du module) ; les fonctions de dates viennent de ../repris/dates.ts.
import { idRelation, saisonsLues, surfaceEmplacement, type PlanOtf } from '../otf/lecture.ts';
import {
  addDaysToDateKey,
  daysFromTo,
  isWeekKey,
  weekEndDateKeyFromWeekKey,
  weekStartDateKeyFromWeekKey,
  type CultivationDates,
  type ImplantationKind,
} from '../repris/dates.ts';

type Brut = Record<string, unknown>;

/** Une culture d'une série, datée ; ou la raison pour laquelle on ne peut pas la placer dans le temps. */
export type CultureDatee =
  /** `datesPrevues` : aucune tâche de semis ni de plantation, dates prévues par OTF sur la série. */
  | { ok: true; dates: CultivationDates; datesPrevues: boolean }
  /** `fin` : dernier jour prévu d'une série sans date de début ; absente si la fin est inconnue. */
  | { ok: false; serie: string; espece: string; raison: string; fin?: string };

export type Serie = { id: string; nom: string; cultures: CultureDatee[] };

const texte = (v: unknown, defaut: string) => (typeof v === 'string' ? v : defaut);

function semaines(v: unknown): string[] {
  return Array.isArray(v) ? v.filter(isWeekKey) : [];
}

/**
 * La semaine de `bedStartCalculated` / `bedStopCalculated` : deux entiers qu'OTF calcule sur la série,
 * semaine + (année − saison) × 100 (module-irrigation-otf-public, docs/ETAT_DU_PROJET.md, lecture du code d'OTF ;
 * le module ne les lit pas, ils ne sont pas dans la documentation de l'API). `null` : absent ou illisible.
 */
export function semainePrevue(saison: number, v: unknown): string | null {
  if (typeof v !== 'number' || !Number.isInteger(v)) return null;
  const decalage = Math.floor((v - 1) / 100);
  const cle = `${saison + decalage}-W${String(v - decalage * 100).padStart(2, '0')}`;
  return isWeekKey(cle) ? cle : null;
}

/** Une série « sur surface libre » (usage « bloc » d'OTF) : sa surface n'est pas prise en compte (lot 17, E2 a). */
export type SerieSurfaceLibre = {
  id: string;
  nom: string;
  espece: string;
  /** Premier et dernier jour prévus de présence ; `null` : inconnu. */
  debut: string | null;
  fin: string | null;
};

/** Les séries en surface libre des saisons lues. Elles n'entrent pas dans le calcul : le dire, jamais le taire. */
export function seriesSurfaceLibre(plan: PlanOtf): Map<string, SerieSurfaceLibre> {
  const lues = saisonsLues(plan);
  const plantes = new Map(plan.plantes.map((p) => [idRelation(p.id), texte(p.name, `Espèce ${String(p.id)}`)]));
  const resultat = new Map<string, SerieSurfaceLibre>();
  for (const s of plan.series) {
    if (s.use !== 'block' || !lues.includes(s.season as number)) continue;
    const id = idRelation(s.id);
    if (id === null) continue;
    const cultures = Array.isArray(s.cultivations) ? (s.cultivations as Brut[]) : [];
    const noms = [...new Set(cultures.map((c) => plantes.get(idRelation(c.plant)) ?? 'espèce inconnue'))];
    const debut = semainePrevue(s.season as number, s.bedStartCalculated);
    const fin = semainePrevue(s.season as number, s.bedStopCalculated);
    resultat.set(id, {
      id,
      nom: texte(s.name, `Série ${id}`),
      espece: noms.join(', ') || 'espèce inconnue',
      debut: debut === null ? null : weekStartDateKeyFromWeekKey(debut),
      fin: fin === null ? null : weekEndDateKeyFromWeekKey(fin),
    });
  }
  return resultat;
}

/** Les séries des saisons lues (la demandée et ses voisines), chaque culture avec ses dates (semaines OTF → jours). */
export function seriesDatees(plan: PlanOtf): Map<string, Serie> {
  const lues = saisonsLues(plan);
  const plantes = new Map(plan.plantes.map((p) => [idRelation(p.id), texte(p.name, `Espèce ${String(p.id)}`)]));
  const genres = new Map<string | null, ImplantationKind>();
  for (const a of plan.actions) {
    if (a.fqn === 'semis-direct') genres.set(idRelation(a.id), 'direct-sowing');
    else if (a.fqn === 'plantation') genres.set(idRelation(a.id), 'planting');
  }
  // Espèces d'une série de la saison demandée ou d'une suivante : une vivace passée qui s'y retrouve a été recopiée.
  const espècesSuivantes = new Set<string | null>();
  for (const s of plan.series) {
    if ((s.season as number) >= plan.saison && lues.includes(s.season as number) && s.use !== 'block') {
      for (const c of Array.isArray(s.cultivations) ? (s.cultivations as Brut[]) : []) espècesSuivantes.add(idRelation(c.plant));
    }
  }
  const series = new Map<string, Serie>();
  for (const s of plan.series) {
    // Une série en bloc (surface libre) est comptée à part : seriesSurfaceLibre.
    if (!lues.includes(s.season as number) || s.use === 'block') continue;
    // Les deux bornes de la série (bedStartCalculated, bedStopCalculated) se lisent par rapport à SA saison.
    const saisonSerie = s.season as number;
    const id = idRelation(s.id);
    if (id === null) continue;
    const nom = texte(s.name, `Série ${id}`);
    const taches = plan.taches.filter((t) => idRelation(t.series) === id && genres.has(idRelation(t.action)));
    const cultures = (Array.isArray(s.cultivations) ? (s.cultivations as Brut[]) : []).map((c): CultureDatee => {
      const idCulture = idRelation(c.id) ?? '';
      const espece = plantes.get(idRelation(c.plant)) ?? 'espèce inconnue';
      // Implantation : la plus précoce des tâches de semis direct ou de plantation, les siennes et celles
      // de toute la série ; semaine réalisée si la tâche est faite, prévue sinon.
      let implantation: { semaine: string; genre: ImplantationKind } | null = null;
      for (const t of taches) {
        const culture = t.cultivation === null || t.cultivation === undefined ? null : idRelation(t.cultivation);
        if (culture !== null && culture !== idCulture) continue;
        const semaine = t.status === 'done' ? (t.doneWeek ?? t.plannedWeek) : t.plannedWeek;
        if (!isWeekKey(semaine)) continue;
        if (implantation === null || semaine < implantation.semaine) {
          implantation = { semaine, genre: genres.get(idRelation(t.action)) as ImplantationKind };
        }
      }
      // Sans tâche : la semaine prévue d'occupation de la planche. Semis ou plantation inconnu : « plantation »
      // retenue (pas de délai de levée, le Kc ne monte pas plus tard qu'il ne faut).
      const datesPrevues = implantation === null;
      if (datesPrevues) {
        const semaine = semainePrevue(saisonSerie, s.bedStartCalculated);
        if (semaine !== null) implantation = { semaine, genre: 'planting' };
      }
      const jourZero = implantation === null ? null : weekStartDateKeyFromWeekKey(implantation.semaine);
      const realisees = semaines(c.harvestWeeks);
      const toutes = [...realisees, ...semaines(c.harvestWeeksExpected)].sort();
      const premiere = (realisees.length > 0 ? [...realisees].sort() : toutes)[0];
      if (implantation === null || jourZero === null) {
        // Fin prévue de la planche, repoussée à la dernière semaine de récolte notée si elle est plus tardive.
        const stop = semainePrevue(saisonSerie, s.bedStopCalculated);
        const fin = stop === null ? null : weekEndDateKeyFromWeekKey([stop, ...toutes].sort().at(-1) as string);
        const raison = 'aucune tâche de semis direct ni de plantation, aucune date de début prévue';
        return { ok: false, serie: nom, espece, raison, ...(fin === null ? {} : { fin }) };
      }
      // Dates prévues et aucune récolte notée : la série finit avec l'occupation prévue de la planche.
      // (Une série d'une saison passée, sans récolte notée, finit aussi avec l'occupation prévue de la planche.)
      const finPrevue = datesPrevues || saisonSerie < plan.saison ? semainePrevue(saisonSerie, s.bedStopCalculated) : null;
      const derniere = toutes.at(-1) ?? (finPrevue !== null && finPrevue >= implantation.semaine ? finPrevue : undefined);
      const debutRecolte = premiere === undefined ? null : weekStartDateKeyFromWeekKey(premiere);
      let finRecolte = derniere === undefined ? null : weekEndDateKeyFromWeekKey(derniere);
      // Série d'une saison passée sans aucune fin connue : on ne peut pas dire qu'elle est finie (0 seulement si
      // certain). Exception, une vivace : OTF en recopie une série à chaque saison ; elle n'est dite finie que si
      // la même espèce se retrouve dans une série de la saison demandée ou d'une suivante (le relais est vu).
      if (finRecolte === null && saisonSerie < plan.saison) {
        if (s.cycle === 'perennial' && espècesSuivantes.has(idRelation(c.plant))) finRecolte = `${saisonSerie}-12-31`;
        else return { ok: false, serie: nom, espece, raison: `série de la saison ${saisonSerie} sans fin prévue ni récolte notée (on ne sait pas si elle est finie)` };
      }
      const miRecolte = debutRecolte !== null && finRecolte !== null && debutRecolte <= finRecolte
        ? addDaysToDateKey(debutRecolte, Math.floor((daysFromTo(debutRecolte, finRecolte) + 1) / 2))
        : null;
      // Une pérenne en place avant la saison y est présente dès le 1er janvier.
      const debutSaison = `${saisonSerie}-01-01`;
      const presence = s.cycle === 'perennial' && jourZero < debutSaison ? debutSaison : jourZero;
      return {
        ok: true,
        datesPrevues,
        dates: {
          seriesId: id,
          seriesName: nom,
          cultivationId: idCulture,
          plantId: idRelation(c.plant) ?? '',
          plantName: espece,
          implantationKind: implantation.genre,
          dayZero: jourZero,
          presenceStart: presence,
          firstHarvest: debutRecolte,
          lastHarvest: finRecolte,
          midHarvest: miRecolte,
        },
      };
    });
    // Une série sans mise en culture lisible ne doit pas passer pour « rien à arroser ».
    if (cultures.length === 0) cultures.push({ ok: false, serie: nom, espece: 'espèce inconnue', raison: 'aucune mise en culture lisible' });
    series.set(id, { id, nom, cultures });
  }
  return series;
}

/** Une surface cultivable : une planche de /bedList, ou une culture posée sur un jardin entier. */
export type Place = {
  cle: string;
  idJardin: string;
  jardin: string;
  /** Nom de la planche ; `null` pour une culture sur jardin entier. */
  planche: string | null;
  surfaceM2: number | null;
  /** Séries posées sur cette place (identifiants). */
  series: string[];
};

function surfacePlanche(b: Brut): number | null {
  return surfaceEmplacement(b);
}

/** Toutes les planches du plan, avec les séries posées dessus, et les cultures sur jardin entier. */
export function placesDuPlan(plan: PlanOtf, series: Map<string, Serie>): Map<string, Place> {
  const jardins = new Map(plan.jardins.map((j) => [idRelation(j.id), texte(j.name, `Jardin ${String(j.id)}`)]));
  const places = new Map<string, Place>();
  for (const b of plan.planches) {
    const idJardin = idRelation(b.plot ?? b.plotId);
    const jardin = idJardin === null ? undefined : jardins.get(idJardin);
    if (idJardin === null || jardin === undefined) continue; // compté par zones:valider
    const cle = `planche:${idRelation(b.id)}`;
    places.set(cle, { cle, idJardin, jardin, planche: texte(b.name, `#${String(b.id)}`), surfaceM2: surfacePlanche(b), series: [] });
  }
  for (const p of plan.emplacements) {
    const idSerie = p.series === null || p.series === undefined ? null : idRelation(p.series);
    if (idSerie === null || !series.has(idSerie)) continue; // sans série ou série inconnue : comptés par otf:verifier
    const bed = p.bed === null || p.bed === undefined ? null : idRelation(p.bed);
    const planche = bed === null ? undefined : places.get(`planche:${bed}`);
    if (planche) {
      if (!planche.series.includes(idSerie)) planche.series.push(idSerie);
      continue;
    }
    const idJardin = p.plot === null || p.plot === undefined ? null : idRelation(p.plot);
    const jardin = idJardin === null ? undefined : jardins.get(idJardin);
    if (idJardin === null || jardin === undefined) continue; // jardin inconnu : compté par otf:verifier
    const cle = `jardin:${idJardin}:${idSerie}`;
    const surf = surfaceEmplacement(p);
    const prec = places.get(cle);
    // Plusieurs emplacements de la même série sur un jardin : surfaces additionnées ; une inconnue rend le total inconnu.
    if (prec) prec.surfaceM2 = prec.surfaceM2 === null || surf === null ? null : prec.surfaceM2 + surf;
    else places.set(cle, { cle, idJardin, jardin, planche: null, surfaceM2: surf, series: [idSerie] });
  }
  return places;
}
