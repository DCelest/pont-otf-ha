// L'effet d'un changement AVANT de l'enregistrer (session 9c, docs/PROPOSITION-9.md § 4.7). Fonctions pures : le vrai calcul du
// plan, fait deux fois sur la même semaine inventée (temps sec), avec les réglages d'avant puis d'après. Rien n'est écrit, publié
// ni envoyé, et ce n'est PAS le plan de la semaine : ni la météo, ni l'eau vraiment tombée n'y sont.
import { calculerKc, cultureAuKcMax, type VanneZones } from '../kc/calcul.ts';
import type { Especes } from '../kc/especes.ts';
import type { TableMethodes } from '../kc/methodes.ts';
import type { PlanOtf } from '../otf/lecture.ts';
import { calculerPlan, lundiDe, nomLisible, type PlanSemaine, type RaisonSansProposition, type VannePlan } from '../plan/calcul.ts';
import { addDaysToDateKey } from '../repris/dates.ts';
import type { BilanSol } from '../sol/calcul.ts';
import { reserveCommune, reserveDeVanne, type Reserve } from '../sol/reserve.ts';
import { intensiteDeCeJour } from '../zones/intensite.ts';
import type { EnService } from './champs.ts';

/** Semaine d'essai : ET0 de chaque jour (mm), sans pluie. Une hypothèse pour comparer, pas une prévision ni une valeur de la ferme. */
export const ET0_ESSAI_MM = 5;
/** Repère qui ne dépend ni des cultures ni du plan : la durée qu'il faut pour apporter cette eau (mm). */
export const EAU_REPERE_MM = 10;

export type Reglages = EnService & { especes: Especes; methodes: TableMethodes };
export type Apercu = {
  /** Ce qui est comparé, en clair. */
  contexte: string;
  lignes: Array<{ nom: string; avant: string; apres: string }>;
  /** Vannes sans durée dans cet essai, avant comme après : l'effet n'y est pas calculé, il ne faut pas le croire nul. */
  pasCalculees: string[];
  /** Alertes du calcul qui n'existaient pas avant, et celles qui partent. */
  nouvelles: string[];
  finies: string[];
};

const chiffre = (v: number) => String(Math.round(v * 10) / 10).replace('.', ',');
export const nomDeVanne = (v: Pick<VanneZones, 'entite' | 'jardins_otf'>) => v.jardins_otf.join(', ') || v.entite.replace(/^valve\./, '').replaceAll('_', ' ');

const RAISONS: Partial<Record<RaisonSansProposition, string>> = {
  kc_inconnu: 'Kc inconnu', absente_de_solem: 'dans aucun programme', intensite_inconnue: 'débit inconnu', programme_sans_depart: 'programme sans heure de départ',
  jours_de_depart_inconnus: 'jours de départ inconnus', aucun_depart_dans_la_periode: 'aucun départ dans la semaine', frequence_inconnue: 'fréquence pas réglée pour ce type',
  programme_incomplet: 'une autre station du programme est inconnue', exclu_de_la_chaine: 'programme jamais touché', chaine_trop_longue: 'les programmes ne tiennent pas dans les heures permises',
  chaine_de_nuit_incomplete: 'un autre verger est inconnu', surface_des_lignes_inconnue: 'surface des lignes inconnue',
};

function lireVanne(p: PlanSemaine, entite: string): string {
  const v: VannePlan | undefined = p.vannes.find((x) => x.vanne === entite);
  if (!v) return 'inconnu';
  if (v.situation === 'observation') return 'en observation, pas de durée proposée';
  if (v.situation !== 'proposee' || v.duree_min === null) return `pas de durée : ${RAISONS[v.raison!] ?? String(v.raison).replaceAll('_', ' ')}`;
  if (v.duree_min === 0) return v.jours.every((j) => j.aucune_culture) ? '0 min (aucune culture)' : '0 min';
  const jours = p.envois.find((x) => x.interrupteur === v.interrupteur && x.programme === v.programme)?.jours_texte;
  return `${v.duree_min} min par arrosage, ${jours || `${v.departs} arrosage(s) dans la semaine`}${v.non_couvert_mm === null ? '' : ` ; il manque ${chiffre(v.non_couvert_mm)} mm`}`;
}
function lireProgramme(p: PlanSemaine, interrupteur: string, programme: string): string {
  const n = p.chaine_nuit?.programmes.find((x) => x.interrupteur === interrupteur && x.programme === programme);
  if (n?.depart) return `${n.depart} → ${n.fin}`;
  const e = p.enchainement?.programmes.find((x) => x.interrupteur === interrupteur && x.programme === programme);
  return e?.departs.length ? e.departs.map((d, i) => `${d} → ${e.fins[i]}`).join(', ') : 'pas d’heure proposée';
}

/** 9e : du premier départ à la dernière fin, et si cela tient. */
function lireChaine(p: PlanSemaine, quand: 'jour' | 'nuit'): string {
  const c = quand === 'jour' ? p.enchainement : p.chaine_nuit;
  if (!c) return quand === 'jour' ? 'chaque programme garde ses heures' : 'aucun programme la nuit';
  if (c.refus) return `pas d’heures proposées : ${c.refus}`;
  const heures = quand === 'jour' ? (p.enchainement?.programmes ?? []).map((x) => [x.departs[0], x.fins.at(-1)]) : (p.chaine_nuit?.programmes ?? []).map((x) => [x.depart, x.fin]);
  const faits = heures.filter((x): x is [string, string] => typeof x[0] === 'string' && typeof x[1] === 'string');
  const limite = quand === 'jour' ? p.enchainement!.heure_limite : p.chaine_nuit!.fin_max;
  return faits.length ? `${faits[0]![0]} → ${faits.at(-1)![1]}${limite ? `, tient avant ${limite}` : ''}` : 'aucun arrosage';
}

/** Le lundi de la semaine d'essai : cette semaine si quelque chose pousse dans la saison lue, sinon celle du 15 juin. */
export function semaineDEssai(plan: PlanOtf, r: Reglages, aujourdhui: string): string {
  const lundi = lundiDe(aujourdhui);
  const dansLaSaison = [lundi, addDaysToDateKey(lundi, 6)].every((d) => Number(d.slice(0, 4)) === plan.saison);
  if (dansLaSaison && calculerKc(plan, r.zones, r.especes, r.methodes, aujourdhui).vannes.some((v) => v.type !== 'verger' && !v.aucuneCulture)) return lundi;
  return lundiDe(`${plan.saison}-06-15`);
}

function planDEssai(plan: PlanOtf, r: Reglages, lundi: string): PlanSemaine {
  const dimanche = addDaysToDateKey(lundi, -1);
  const instant = new Date(`${dimanche}T16:00:00Z`);
  const jours = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [addDaysToDateKey(dimanche, i), { et0_mm: ET0_ESSAI_MM, pluie_mm: 0 }]));
  // Chaque sol part de sa cible : seule la semaine d'essai compte, pas un passé inventé.
  const bilan: BilanSol = {
    date_du_calcul: dimanche, calcule_le: instant.toISOString(), debut_suivi: null, relus: null, historique: null, source_meteo: null, methode: 'moteur-hydrique-commun 0.3.0, jeu OTF', alertes: [], erreur: null,
    vannes: r.zones.vannes.map((v) => {
      const { ru_mm } = reserveDeVanne(r.sol, v);
      const raw_mm = r.sol.part_facile * ru_mm;
      const cible_mm = r.sol.cible_part_raw * raw_mm;
      return {
        vanne: v.entite, type: v.type, manque_mm: cible_mm, remplissage_pct: 100 * (1 - cible_mm / ru_mm), soir_du: addDaysToDateKey(dimanche, -1), ru_mm, raw_mm, cible_mm, source_pluie: null, jours_inconnus: 0, raison_inconnu: null,
        hypothese_depart: 'semaine d’essai', drainage_7j_mm: null, eau_perdue_7j_mm: null, arrosage_7j_mm: null, pluie_7j_mm: null, etm_7j_mm: null, jours: [], erreur: null,
      };
    }),
  };
  const kc = new Map<string, ReturnType<typeof calculerKc>>();
  return calculerPlan({
    type: 'dimanche', date: dimanche, calculeLe: instant, zones: r.zones, solem: r.solem, meteo: { source: 'faux', lue_le: instant.toISOString(), jours }, bilan,
    kcDuJour: (d) => kc.get(d) ?? kc.set(d, calculerKc(plan, r.zones, r.especes, r.methodes, d)).get(d)!,
    sources: { otf: 'essai', environnement: 'dev' },
  });
}

/** Le sol : l'eau facile et le manque visé. L'essai part d'un sol déjà à sa cible, donc ces changements n'y bougent pas les durées : ils sont dits ici. */
function lignesDuSol(avant: Reglages, apres: Reglages): Array<{ nom: string; avant: string; apres: string }> {
  const deux = (nom: string, reserve: (r: Reglages) => Reserve) => {
    const [x, y] = [avant, apres].map((r) => { const raw = r.sol.part_facile * reserve(r).ru_mm; return { raw, cible: r.sol.cible_part_raw * raw }; }) as [{ raw: number; cible: number }, { raw: number; cible: number }];
    const d = y.cible - x.cible;
    return [
      { nom: `${nom} : eau facile du sol`, avant: `${chiffre(x.raw)} mm`, apres: `${chiffre(y.raw)} mm` },
      { nom: `${nom} : manque d’eau visé`, avant: `${chiffre(x.cible)} mm`, apres: `${chiffre(y.cible)} mm${Math.abs(d) < 0.05 ? '' : ` ; au premier plan, une seule fois : environ ${chiffre(Math.abs(d))} mm d’eau ${d < 0 ? 'en plus' : 'en moins'}, si le sol est à sa cible`}` },
    ];
  };
  // Une vanne qui a (ou avait) sa propre réserve est dite à part ; les autres suivent le réglage commun de leur type.
  const vannes = apres.zones.vannes.flatMap((v) => {
    const w = avant.zones.vannes.find((x) => x.entite === v.entite);
    return w && (v.sol || w.sol) ? deux(nomDeVanne(v), (r) => reserveDeVanne(r.sol, r === avant ? w : v)) : [];
  });
  return [...deux('Jardins', (r) => reserveCommune(r.sol, 'plein_champ')), ...deux('Vergers', (r) => reserveCommune(r.sol, 'verger')), ...vannes];
}

/** Combien de minutes pour la même eau. */
function repere(r: Reglages, v: VanneZones): string {
  return minutesPour(intensiteDeCeJour(v, undefined, r.zones.systemes));
}
function minutesPour(i: number | null): string {
  return i === null ? 'débit inconnu, pas de durée' : `${Math.round((EAU_REPERE_MM / i) * 60)} min`;
}

export function comparer(plan: PlanOtf | null, avant: Reglages, apres: Reglages, aujourdhui: string): Apercu {
  const nouvellesEtFinies = (a: string[], b: string[]) => ({ nouvelles: b.filter((x) => !a.includes(x)), finies: a.filter((x) => !b.includes(x)) });
  const differentes = (l: Apercu['lignes']) => l.filter((x) => x.avant !== x.apres);
  /** Une vanne ajoutée ou retirée se voit aussi. */
  const vannes = [...new Map([...avant.zones.vannes, ...apres.zones.vannes].map((v) => [v.entite, v])).values()];
  const present = (r: Reglages, v: VanneZones, f: (x: VanneZones) => string) => {
    const x = r.zones.vannes.find((y) => y.entite === v.entite);
    return x ? f(x) : 'absente';
  };
  const reperes = differentes(vannes.map((v) => ({ nom: `${nomDeVanne(v)}, pour ${EAU_REPERE_MM} mm d’eau`, avant: present(avant, v, (x) => repere(avant, x)), apres: present(apres, v, (x) => repere(apres, x)) })));
  // Un type peut ne servir qu'à des planches à part ou à la levée : son débit changé se voit toujours.
  const types = differentes(Object.keys(apres.zones.systemes).map((t) => ({ nom: `Type ${t.replaceAll('_', ' ')}, pour ${EAU_REPERE_MM} mm d’eau`, avant: minutesPour(avant.zones.systemes[t] ?? null), apres: minutesPour(apres.zones.systemes[t] ?? null) })));
  const fixes = [...differentes(lignesDuSol(avant, apres)), ...types, ...reperes];
  if (!plan) return { contexte: 'Aucun plan OTF gardé ici : les jours, les heures et les cultures ne sont pas calculés, seulement la durée pour une même quantité d’eau.', lignes: fixes, pasCalculees: ['toutes les vannes : jours, heures et minutes de la semaine'], nouvelles: [], finies: [] };
  const lundi = semaineDEssai(plan, avant, aujourdhui);
  const [a, b] = [planDEssai(plan, avant, lundi), planDEssai(plan, apres, lundi)];
  const programmes = [...new Map([...avant.solem.programmes, ...apres.solem.programmes].map((p) => [`${p.interrupteur}|${p.programme}`, p])).values()];
  return {
    contexte: `Calcul d’essai avec tes cultures de la semaine du ${lundi}, sans pluie, ET0 de ${ET0_ESSAI_MM} mm par jour (hypothèse pour comparer, pas une prévision). Le sol part de son manque visé. Ce n’est pas le plan de la semaine.`,
    lignes: differentes([
      ...vannes.map((v) => ({ nom: nomDeVanne(v), avant: present(avant, v, (x) => lireVanne(a, x.entite)), apres: present(apres, v, (x) => lireVanne(b, x.entite)) })),
      ...programmes.map((p) => ({ nom: `Heures de ${nomLisible(p.interrupteur)} « ${p.programme} »`, avant: lireProgramme(a, p.interrupteur, p.programme), apres: lireProgramme(b, p.interrupteur, p.programme) })),
      ...(['jour', 'nuit'] as const).map((q) => ({ nom: q === 'jour' ? 'Tout le jour, du premier départ à la fin' : 'Toute la nuit, du premier départ à la fin', avant: lireChaine(a, q), apres: lireChaine(b, q) })),
    ]).concat(fixes),
    pasCalculees: apres.zones.vannes.flatMap((v) => {
      const [x, y] = [a, b].map((p) => p.vannes.find((z) => z.vanne === v.entite));
      const sans = (z: typeof x) => z?.situation === 'sans_proposition' || z?.situation === 'observation';
      return sans(x) && sans(y) ? [`${nomDeVanne(v)} : ${lireVanne(b, v.entite)}`] : [];
    }),
    ...nouvellesEtFinies(a.alertes, b.alertes),
  };
}

/** Session 9g : ce que donnerait un premier plan, sur la même semaine d'essai. Tout est dit, même ce qui n'a pas de durée. */
export function premierCalcul(plan: PlanOtf, r: Reglages, aujourdhui: string): { contexte: string; lignes: Array<{ nom: string; texte: string }>; alertes: string[] } {
  const lundi = semaineDEssai(plan, r, aujourdhui);
  const p = planDEssai(plan, r, lundi);
  return {
    contexte: `Calcul d’essai avec tes cultures de la semaine du ${lundi}, sans pluie, ET0 de ${ET0_ESSAI_MM} mm par jour (une hypothèse, pas une prévision). Ce n’est pas le plan de la semaine.`,
    lignes: [
      ...r.zones.vannes.map((v) => ({ nom: nomDeVanne(v), texte: lireVanne(p, v.entite) })),
      ...(r.solem.enchainement ? [{ nom: 'Tout le jour, du premier départ à la fin', texte: lireChaine(p, 'jour') }, ...(r.solem.enchainement.nuit ? [{ nom: 'Toute la nuit, du premier départ à la fin', texte: lireChaine(p, 'nuit') }] : [])] : []),
    ],
    alertes: p.alertes,
  };
}

export type CultureDuJardin = {
  /** La culture au Kc le plus haut de la saison, parmi celles dont le Kc est connu ; `null` : aucune. */
  max: { culture: string; kc: number; semaine: string } | null;
  /** Cultures du jardin au Kc inconnu : la plus haute est peut-être parmi elles. */
  sansKc: string[];
};

/**
 * Idée du maraîcher (22/12) : pour chaque jardin, la culture au Kc le plus haut de la saison (un calcul par semaine), pour l'aider à
 * choisir le type d'arrosage. Une aide à la saisie seulement : le plan compte toujours planche par planche.
 */
export function culturesDesJardins(plan: PlanOtf, r: Reglages): Map<string, CultureDuJardin> {
  const sortie = new Map<string, CultureDuJardin>(r.zones.vannes.flatMap((v) => v.jardins_otf.map((j) => [j, { max: null, sansKc: [] }])));
  for (let d = lundiDe(`${plan.saison}-01-07`); d <= `${plan.saison}-12-31`; d = addDaysToDateKey(d, 7)) {
    for (const p of calculerKc(plan, r.zones, r.especes, r.methodes, d).vannes.flatMap((v) => v.planches)) {
      const j = sortie.get(p.jardin);
      if (!j) continue;
      for (const c of p.cultures) if (c.kc === null && !j.sansKc.includes(c.espece)) j.sansKc.push(c.espece);
      const m = cultureAuKcMax([{ ...p, cultures: p.cultures.filter((c) => c.kc !== null) }]);
      if (m && (j.max === null || m.kc > j.max.kc + 1e-9)) j.max = { culture: m.culture, kc: m.kc, semaine: d };
    }
  }
  return sortie;
}
