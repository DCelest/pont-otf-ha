// Le capteur d'alerte : tout ce que `npm run kc` signale, rangé par genre, plus les compteurs du plan.
// Rien n'est ignoré en silence (SPEC § 4).
import type { ResultatKc, Zones } from '../kc/calcul.ts';
import type { Especes } from '../kc/especes.ts';
import { diagnostiquerEmplacements, type PlanOtf } from '../otf/lecture.ts';
import { jardinsDuPlan } from '../zones/commun.ts';

export type JardinSansVanne = {
  jardin: string;
  planches: number;
  cultures_sur_jardin_entier: number;
  /** Déclaré dans `jardins_sans_vanne` de zones.yaml : voulu. Sinon ses planches sont orphelines. */
  declare: boolean;
};

export type Alertes = {
  /** Nombre de signalements. */
  nombre: number;
  signalements: string[];
  especes_sans_kc: string[];
  analogies: string[];
  paillages_sans_facteur: string[];
  methodes_inconnues: string[];
  jardins_sans_vanne: JardinSansVanne[];
  planches_orphelines: JardinSansVanne[];
  planches_hors_plan: number;
  saison_a_verifier: string | null;
  emplacements: { sans_serie: number; serie_inconnue: number; sur_jardin_entier: number; jardin_inconnu: number } | null;
};

/** Les attributs HA restent petits : au-delà, la liste est coupée et le dit. */
export const SIGNALEMENTS_MAX = 100;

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
  /** Saison demandée (OTF_SAISON). */
  saison: number | null;
  plan?: PlanOtf;
  zones?: Zones & { jardins_sans_vanne?: string[] | null };
  especes?: Especes;
  resultat?: ResultatKc;
};

export function construireAlertes(d: DonneesAlertes): Alertes {
  const signalements = [...d.messages];
  const saison = saisonAVerifier(d.saison, d.date);
  if (saison) signalements.push(saison);

  const planches = d.resultat?.vannes.flatMap((v) => v.planches) ?? [];
  const cultures = planches.flatMap((p) => p.cultures);
  const analogies = tries(
    cultures.flatMap((c) => {
      const r = d.especes?.parNom.get(c.espece);
      return r?.kind === 'reference' && r.analogie ? [`${c.espece} → ${r.culture.id}`] : [];
    }),
  );
  if (analogies.length) signalements.push(`Kc pris par analogie (à valider) : ${analogies.join(', ')}.`);

  const tous: JardinSansVanne[] = [];
  let horsPlan = 0;
  let emplacements: Alertes['emplacements'] = null;
  if (d.plan) {
    const jardins = jardinsDuPlan(d.plan);
    horsPlan = jardins.planchesSansJardin;
    if (horsPlan) signalements.push(`Planches dont le jardin n'est pas dans le plan OTF : ${horsPlan}.`);
    const e = diagnostiquerEmplacements(d.plan);
    emplacements = { sans_serie: e.sansSerie, serie_inconnue: e.serieInconnue, sur_jardin_entier: e.surJardinEntier, jardin_inconnu: e.jardinInconnu };
    if (e.jardinInconnu) signalements.push(`Emplacements dont le jardin est inconnu : ${e.jardinInconnu} (culture non comptée).`);
    if (e.serieInconnue) signalements.push(`Emplacements dont la série est inconnue ou d'une autre saison : ${e.serieInconnue}.`);
    if (d.zones) {
      const rattaches = new Set(d.zones.vannes.flatMap((v) => v.jardins_otf));
      const declares = new Set(d.zones.jardins_sans_vanne ?? []);
      for (const j of jardins.jardins) {
        if (rattaches.has(j.nom) || (!j.planches.length && !j.culturesEntieres)) continue;
        tous.push({ jardin: j.nom, planches: j.planches.length, cultures_sur_jardin_entier: j.culturesEntieres, declare: declares.has(j.nom) });
      }
    }
  }
  const orphelines = tous.filter((j) => !j.declare);
  for (const o of orphelines) signalements.push(`Jardin sans vanne : « ${o.jardin} » (planches orphelines, à rattacher dans zones.yaml).`);
  signalements.push(...(d.resultat?.signalements ?? []));

  return {
    nombre: signalements.length,
    signalements: signalements.length > SIGNALEMENTS_MAX
      ? [...signalements.slice(0, SIGNALEMENTS_MAX), `… et ${signalements.length - SIGNALEMENTS_MAX} autres (voir npm run kc).`]
      : signalements,
    especes_sans_kc: tries(cultures.filter((c) => c.reference === null).map((c) => c.espece)),
    analogies,
    paillages_sans_facteur: tries(planches.flatMap((p) => (p.paillage !== null && p.facteurPaillage === null ? [p.paillage] : []))),
    methodes_inconnues: tries(d.resultat?.methodesInconnues ?? []),
    jardins_sans_vanne: tous,
    planches_orphelines: orphelines,
    planches_hors_plan: horsPlan,
    saison_a_verifier: saison,
    emplacements,
  };
}
