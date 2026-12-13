// Le capteur d'alerte : ce que `npm run kc` signale, plus les compteurs du plan. Deux listes : « à traiter »
// (comptée dans l'état du capteur : une action du maraîcher) et « informations ». Rien n'est ignoré en silence (SPEC § 4).
import type { ResultatKc, Zones } from '../kc/calcul.ts';
import { placesDuPlan, seriesDatees } from '../kc/cultures.ts';
import type { Especes } from '../kc/especes.ts';
import { diagnostiquerEmplacements, type PlanOtf } from '../otf/lecture.ts';
import { jardinsDuPlan } from '../zones/commun.ts';

export type JardinSansVanne = {
  jardin: string;
  planches: number;
  cultures_sur_jardin_entier: number;
  /** Au moins une série de la saison y est posée. Sans culture : simple information (futur jardin). */
  cultive: boolean;
  /** Déclaré dans `jardins_sans_vanne` de zones.yaml : voulu. Sinon ses planches sont orphelines. */
  declare: boolean;
};

export type Alertes = {
  /** Nombre de lignes « à traiter ». */
  nombre: number;
  a_traiter: string[];
  informations: string[];
  /** `null` partout ci-dessous : pas calculé à ce passage (inconnu), à ne pas confondre avec « aucun ». */
  especes_sans_kc: string[] | null;
  analogies: string[] | null;
  paillages_sans_facteur: string[] | null;
  methodes_inconnues: string[] | null;
  jardins_sans_vanne: JardinSansVanne[] | null;
  planches_orphelines: JardinSansVanne[] | null;
  planches_hors_plan: number | null;
  saison_a_verifier: string | null;
  emplacements: { sans_serie: number; serie_inconnue: number; sur_jardin_entier: number; jardin_inconnu: number } | null;
};

/** Les attributs HA restent petits : au-delà, chaque liste est coupée et le dit. */
export const SIGNALEMENTS_MAX = 100;

const coupee = (l: string[]) =>
  l.length > SIGNALEMENTS_MAX ? [...l.slice(0, SIGNALEMENTS_MAX), `… et ${l.length - SIGNALEMENTS_MAX} autres (voir npm run kc).`] : l;

const tries = (l: Iterable<string>) => [...new Set(l)].sort((a, b) => a.localeCompare(b, 'fr'));

export function saisonAVerifier(saison: number | null, date: string): string | null {
  const annee = Number(date.slice(0, 4));
  if (saison === null || saison === annee) return null;
  return `OTF_SAISON vaut ${saison} mais l'année en cours est ${annee} : vérifier .env.`;
}

export type DonneesAlertes = {
  date: string;
  /** Messages à montrer en tête (échec de lecture, erreurs de zones.yaml…). */
  messages: string[];
  /** Informations propres à la publication (capteurs retirés…). */
  informations?: string[];
  /** Saison demandée (OTF_SAISON). */
  saison: number | null;
  plan?: PlanOtf;
  zones?: Zones & { jardins_sans_vanne?: string[] | null };
  especes?: Especes;
  resultat?: ResultatKc;
};

export function construireAlertes(d: DonneesAlertes): Alertes {
  const aTraiter = [...d.messages];
  const informations: string[] = [...(d.informations ?? [])];
  const saison = saisonAVerifier(d.saison, d.date);
  if (saison) aTraiter.push(saison);

  const planches = d.resultat?.vannes.flatMap((v) => v.planches) ?? [];
  const cultures = planches.flatMap((p) => p.cultures);
  const analogies = tries(
    cultures.flatMap((c) => {
      const r = d.especes?.parNom.get(c.espece);
      return r?.kind === 'reference' && r.analogie ? [`${c.espece} → ${r.culture.id}`] : [];
    }),
  );
  if (analogies.length) informations.push(`Kc pris par analogie (à valider) : ${analogies.join(', ')}.`);

  const tous: JardinSansVanne[] = [];
  let horsPlan: number | null = null;
  /** Il faut le plan et un zones.yaml valide pour savoir quels jardins n'ont pas de vanne. */
  const jardinsConnus = d.plan !== undefined && d.zones !== undefined;
  let emplacements: Alertes['emplacements'] = null;
  if (d.plan) {
    const jardins = jardinsDuPlan(d.plan);
    horsPlan = jardins.planchesSansJardin;
    if (horsPlan) informations.push(`Planches dont le jardin n'est pas dans le plan OTF : ${horsPlan}.`);
    const e = diagnostiquerEmplacements(d.plan);
    emplacements = { sans_serie: e.sansSerie, serie_inconnue: e.serieInconnue, sur_jardin_entier: e.surJardinEntier, jardin_inconnu: e.jardinInconnu };
    // Avec un résultat, le calcul le dit déjà.
    if (e.jardinInconnu && !d.resultat) aTraiter.push(`Emplacements dont le jardin est inconnu : ${e.jardinInconnu} (culture non comptée).`);
    if (e.serieInconnue) informations.push(`Emplacements dont la série est inconnue ou d'une autre saison : ${e.serieInconnue}.`);
    if (d.zones) {
      const rattaches = new Set(d.zones.vannes.flatMap((v) => v.jardins_otf));
      const declares = new Set(d.zones.jardins_sans_vanne ?? []);
      const cultives = new Set([...placesDuPlan(d.plan, seriesDatees(d.plan)).values()].filter((p) => p.series.length).map((p) => p.jardin));
      for (const j of jardins.jardins) {
        if (rattaches.has(j.nom) || (!j.planches.length && !j.culturesEntieres)) continue;
        tous.push({ jardin: j.nom, planches: j.planches.length, cultures_sur_jardin_entier: j.culturesEntieres, cultive: cultives.has(j.nom), declare: declares.has(j.nom) });
      }
    }
  }
  const orphelines = tous.filter((j) => !j.declare && j.cultive);
  for (const o of orphelines) aTraiter.push(`Jardin cultivé sans vanne : « ${o.jardin} » (à rattacher dans zones.yaml).`);
  const futurs = tous.filter((j) => !j.declare && !j.cultive);
  if (futurs.length) {
    const n = futurs.reduce((total, j) => total + j.planches, 0);
    informations.push(`Jardins sans vanne ni culture : ${futurs.map((j) => j.jardin).join(', ')} (${n} planches).`);
  }
  const voulus = tous.filter((j) => j.declare && j.cultive);
  if (voulus.length) informations.push(`Jardins cultivés, déclarés sans vanne : ${voulus.map((j) => j.jardin).join(', ')}.`);
  aTraiter.push(...(d.resultat?.aTraiter ?? []));
  informations.push(...(d.resultat?.informations ?? []));

  return {
    nombre: aTraiter.length,
    a_traiter: coupee(aTraiter),
    informations: coupee(informations),
    especes_sans_kc: d.resultat ? tries(cultures.filter((c) => c.reference === null).map((c) => c.espece)) : null,
    analogies: d.resultat ? analogies : null,
    paillages_sans_facteur: d.resultat ? tries(planches.flatMap((p) => (p.paillage !== null && p.facteurPaillage === null ? [p.paillage] : []))) : null,
    methodes_inconnues: d.resultat ? tries(d.resultat.methodesInconnues) : null,
    jardins_sans_vanne: jardinsConnus ? tous : null,
    planches_orphelines: jardinsConnus ? orphelines : null,
    planches_hors_plan: horsPlan,
    saison_a_verifier: saison,
    emplacements,
  };
}
