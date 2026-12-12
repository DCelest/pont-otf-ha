// Système d'arrosage et paillage notés dans OTF sur la série (docs/PROPOSITION-SYSTEMES.md, SPEC § 4).
// Lit les interventions (/taskList) et le nom de leurs méthodes (/actionMethodList) ; ne devine rien d'après le nom :
// la table est config/methodes.yaml.
import { idRelation, type PlanOtf } from '../otf/lecture.ts';
import { addDaysToDateKey, isValidDateKey, weekStartDateKeyFromWeekKey } from '../repris/dates.ts';
import { ErreurZones, estObjet } from '../zones/commun.ts';

export const TYPES_PAILLAGE = ['plastique', 'organique', 'toile_tissee'] as const;
export type TypePaillage = (typeof TYPES_PAILLAGE)[number];

export type TableMethodes = {
  actions: string[];
  irrigation: Map<string, string>;
  reprise: Map<string, { systeme: string; jours: number }>;
  paillage: Map<string, TypePaillage>;
  retrait: Set<string>;
};

/** Lit config/methodes.yaml (déjà analysé). Les systèmes doivent exister dans la partie « systemes » de zones.yaml. */
export function lireMethodes(contenu: unknown, fichier: string, systemes: string[]): TableMethodes {
  if (!estObjet(contenu)) throw new ErreurZones(`${fichier} : fichier vide ou illisible.`);
  const permis = ['actions', 'irrigation', 'reprise', 'paillage', 'retrait_paillage'];
  for (const c of Object.keys(contenu)) if (!permis.includes(c)) throw new ErreurZones(`${fichier} : mot inconnu « ${c} ».`);
  const objet = (v: unknown, nom: string) => {
    if (v === null || v === undefined) return {};
    if (!estObjet(v)) throw new ErreurZones(`${fichier} : « ${nom} » doit être une liste « Méthode: valeur ».`);
    return v;
  };
  const liste = (v: unknown, nom: string): string[] => {
    if (v === null || v === undefined) return [];
    if (!Array.isArray(v) || !v.every((x) => typeof x === 'string')) throw new ErreurZones(`${fichier} : « ${nom} » doit être une liste de noms.`);
    return v;
  };
  const systeme = (s: unknown, ou: string): string => {
    if (typeof s !== 'string' || !systemes.includes(s)) {
      throw new ErreurZones(`${fichier} : ${ou} : système inconnu « ${String(s)} » (déclarés dans zones.yaml : ${systemes.join(', ')}).`);
    }
    return s;
  };
  const t: TableMethodes = {
    actions: liste(contenu.actions, 'actions'),
    irrigation: new Map(),
    reprise: new Map(),
    paillage: new Map(),
    retrait: new Set(liste(contenu.retrait_paillage, 'retrait_paillage')),
  };
  for (const [nom, s] of Object.entries(objet(contenu.irrigation, 'irrigation'))) t.irrigation.set(nom, systeme(s, nom));
  for (const [nom, r] of Object.entries(objet(contenu.reprise, 'reprise'))) {
    const jours = estObjet(r) ? r.jours : undefined;
    if (!estObjet(r) || typeof jours !== 'number' || !Number.isInteger(jours) || jours < 1) {
      throw new ErreurZones(`${fichier} : reprise « ${nom} » : écrire { systeme: aspersion, jours: 7 }.`);
    }
    t.reprise.set(nom, { systeme: systeme(r.systeme, nom), jours });
  }
  for (const [nom, p] of Object.entries(objet(contenu.paillage, 'paillage'))) {
    if (!TYPES_PAILLAGE.includes(p as TypePaillage)) {
      throw new ErreurZones(`${fichier} : paillage « ${nom} » : type inconnu « ${String(p)} » (${TYPES_PAILLAGE.join(', ')}).`);
    }
    t.paillage.set(nom, p as TypePaillage);
  }
  return t;
}

/**
 * Date d'une intervention : date de réalisation, sinon date prévue, sinon lundi de la semaine réalisée
 * (tâche faite), sinon lundi de la semaine prévue. Noms des champs de date précise à confirmer (SPEC § 3).
 */
export function dateIntervention(t: Record<string, unknown>): string | null {
  for (const champ of ['doneDate', 'plannedDate']) {
    const v = t[champ];
    if (typeof v === 'string' && isValidDateKey(v.slice(0, 10))) return v.slice(0, 10);
  }
  const semaine = t.status === 'done' && typeof t.doneWeek === 'string' ? t.doneWeek : t.plannedWeek;
  return typeof semaine === 'string' ? weekStartDateKeyFromWeekKey(semaine) : null;
}

type Evenement = { date: string; ordre: number };
export type InterventionsSerie = {
  irrigation: (Evenement & { systeme: string })[];
  reprise: (Evenement & { systeme: string; jours: number })[];
  pose: (Evenement & { type: TypePaillage })[];
  retrait: Evenement[];
};

/** Les interventions utiles de chaque série. Méthode inconnue ou intervention à deux systèmes : ignorée et signalée. */
export function interventionsParSerie(
  plan: PlanOtf,
  table: TableMethodes,
  signaler: (m: string) => void,
  methodeInconnue: (nom: string) => void = () => {},
): Map<string, InterventionsSerie> {
  const actions = new Map(plan.actions.map((a) => [idRelation(a.id), typeof a.name === 'string' ? a.name : '']));
  const methodes = new Map(
    plan.methodes.map((m) => [idRelation(m.id), { nom: typeof m.name === 'string' ? m.name : '', action: actions.get(idRelation(m.action)) ?? '' }]),
  );
  const series = new Map(plan.series.map((s) => [idRelation(s.id), typeof s.name === 'string' ? s.name : `Série ${String(s.id)}`]));
  const resultat = new Map<string, InterventionsSerie>();
  plan.taches.forEach((t, ordre) => {
    if (!Array.isArray(t.methods) || t.methods.length === 0) return; // intervention sans méthode : ignorée
    const idSerie = t.series === null || t.series === undefined ? null : idRelation(t.series);
    if (idSerie === null || !series.has(idSerie)) return;
    const nomSerie = series.get(idSerie) as string;
    const date = dateIntervention(t);
    // Forme de `methods` à confirmer : identifiants ou objets ; un objet peut porter son nom.
    const noms = (t.methods as unknown[]).map((m) => {
      const connue = methodes.get(idRelation(m));
      if (connue) return connue;
      const nom = estObjet(m) && typeof m.name === 'string' ? m.name : null;
      return nom === null ? null : { nom, action: actions.get(idRelation(t.action)) ?? '' };
    });
    const reconnues = noms.filter((m): m is { nom: string; action: string } => {
      if (m === null) return false;
      const dansTable = table.irrigation.has(m.nom) || table.reprise.has(m.nom) || table.paillage.has(m.nom) || table.retrait.has(m.nom);
      if (!dansTable && table.actions.includes(m.action)) {
        methodeInconnue(m.nom);
        signaler(`Série « ${nomSerie} » : méthode « ${m.nom} » absente de methodes.yaml, ignorée.`);
      }
      return dansTable;
    });
    if (reconnues.length === 0) return;
    if (date === null) {
      signaler(`Série « ${nomSerie} » : intervention sans date lisible, ignorée.`);
      return;
    }
    const systemes = new Set(reconnues.flatMap((m) => [table.irrigation.get(m.nom), table.reprise.get(m.nom)?.systeme]).filter(Boolean));
    if (systemes.size > 1) {
      signaler(`Série « ${nomSerie} » : intervention à plusieurs systèmes (${[...systemes].join(', ')}), ignorée.`);
      return;
    }
    const s = resultat.get(idSerie) ?? { irrigation: [], reprise: [], pose: [], retrait: [] };
    for (const { nom } of reconnues) {
      const irr = table.irrigation.get(nom);
      const rep = table.reprise.get(nom);
      const pai = table.paillage.get(nom);
      if (irr) s.irrigation.push({ date, ordre, systeme: irr });
      if (rep) s.reprise.push({ date, ordre, ...rep });
      if (pai) s.pose.push({ date, ordre, type: pai });
      if (table.retrait.has(nom)) s.retrait.push({ date, ordre });
    }
    resultat.set(idSerie, s);
  });
  return resultat;
}

const plusRecent = <T extends Evenement>(l: T[], jour: string): T | null =>
  l.filter((e) => e.date <= jour).sort((a, b) => (a.date === b.date ? a.ordre - b.ordre : a.date < b.date ? -1 : 1)).at(-1) ?? null;

/** Système d'une série ce jour (règle de la proposition) ; `null` : rien de noté, repli sur zones.yaml. */
export function systemeDuJour(i: InterventionsSerie | undefined, jour: string): { systeme: string; date: string; reprise: boolean } | null {
  if (!i) return null;
  const reprises = i.reprise.filter((r) => r.date <= jour && jour < addDaysToDateKey(r.date, r.jours));
  const reprise = plusRecent(reprises, jour);
  if (reprise) return { systeme: reprise.systeme, date: reprise.date, reprise: true };
  const habituel = plusRecent(i.irrigation, jour);
  return habituel ? { systeme: habituel.systeme, date: habituel.date, reprise: false } : null;
}

/** Paillage d'une série ce jour : la dernière pose, sauf un retrait daté d'après (ou du même jour, noté après). */
export function paillageDuJour(i: InterventionsSerie | undefined, jour: string): { type: TypePaillage; date: string } | null {
  if (!i) return null;
  const pose = plusRecent(i.pose, jour);
  if (!pose) return null;
  const retrait = plusRecent(i.retrait, jour);
  if (retrait && (retrait.date > pose.date || (retrait.date === pose.date && retrait.ordre > pose.ordre))) return null;
  return { type: pose.type, date: pose.date };
}

