// L'écran « Vannes et zones » (session 9d, docs/PROPOSITION-9.md § 4.2) : une vanne, ses jardins, ses planches à part ; ajouter ou
// retirer une vanne ; jardins sans vanne. Fonctions pures. Stations et programmes : `champs-programmes.ts` (9e).
// Un jardin a toujours une seule place : le donner à une vanne l'enlève de l'autre ; l'enlever le met dans « jardins sans vanne ».
import { createHash } from 'node:crypto';
import type { ExceptionZones, VanneZones, Zones } from '../kc/calcul.ts';
import type { SemisManuel } from '../kc/semis.ts';
import { estObjet, type JardinPlan } from '../zones/commun.ts';
import { intensiteSysteme } from '../zones/intensite.ts';
import { choix, nombre, nomSysteme, typesPossibles, virgule, type Champ, type Cible, type EnService, type Liste } from './champs.ts';

/** Quel écran : la liste, une vanne, ses planches, ou une vanne de plus. */
export type Ou = { sorte: 'liste' } | { sorte: 'vanne' | 'planches'; i: number } | { sorte: 'nouvelle' | 'verger' } | /** 0.16.0, écran « Sol » : la réserve d'une vanne. */ { sorte: 'sol'; i: number }
  | /** 9e, écran « Programmes et ordre » : un programme, ou un de plus. */ { sorte: 'programme'; i: number } | { sorte: 'programme_neuf' }
  | /** 9f, écran « Cultures » : une espèce (clé tirée de son nom), une de plus, ou les méthodes d'OTF. */ { sorte: 'culture'; k: string } | { sorte: 'culture_neuve' | 'methodes' };
/** `?v=3`, `?v=3p`, `?v=nouvelle`, `?v=verger`, ou rien ; `null` : adresse inconnue. */
export function lireOu(v: string | null): Ou | null {
  if (v === null) return { sorte: 'liste' };
  if (v === 'nouvelle' || v === 'verger') return { sorte: v };
  const m = /^(\d{1,3})(p?)$/.exec(v);
  return m ? { sorte: m[2] ? 'planches' : 'vanne', i: Number(m[1]) } : null;
}
/** L'écran « Sol » : `?v=3`, ou rien. */
export const lireOuSol = (v: string | null): Ou | null => (v === null ? { sorte: 'liste' } : /^\d{1,3}$/.test(v) ? { sorte: 'sol', i: Number(v) } : null);
/** L'écran « Programmes et ordre » : `?v=3`, `?v=nouveau`, ou rien. */
export const lireOuProgramme = (v: string | null): Ou | null => (v === null ? { sorte: 'liste' } : v === 'nouveau' ? { sorte: 'programme_neuf' } : /^\d{1,3}$/.test(v) ? { sorte: 'programme', i: Number(v) } : null);
/** L'écran « Cultures » : `?v=<clé>`, `?v=nouvelle`, `?v=methodes`, ou rien. */
export const lireOuCulture = (v: string | null): Ou | null => (v === null ? { sorte: 'liste' } : v === 'nouvelle' ? { sorte: 'culture_neuve' } : v === 'methodes' ? { sorte: v } : /^[0-9a-f]{12}$/.test(v) ? { sorte: 'culture', k: v } : null);
export const adresse = (o: Ou): string => (o.sorte === 'culture' ? `./cultures?v=${o.k}` : o.sorte === 'culture_neuve' ? './cultures?v=nouvelle' : o.sorte === 'methodes' ? './cultures?v=methodes' : o.sorte === 'sol' ? `./sol?v=${o.i}` : o.sorte === 'programme' ? `./programmes?v=${o.i}` : o.sorte === 'programme_neuf' ? './programmes?v=nouveau' : o.sorte === 'liste' ? './vannes' : `./vannes?v=${'i' in o ? `${o.i}${o.sorte === 'planches' ? 'p' : ''}` : o.sorte}`);

type ZonesLues = Zones & { jardins_sans_vanne?: unknown };
/** L'identifiant vient du nom, pas du rang : un plan OTF relu entre-temps ne peut pas faire cocher un autre jardin. */
export const cle = (...noms: string[]) => createHash('sha256').update(JSON.stringify(noms)).digest('hex').slice(0, 12);
export const idJardin = (nom: string) => `jardin_${cle(nom)}`;
export const idPlanche = (jardin: string, planche: string) => `planche_${cle(jardin, planche)}`;
export const nomDEntite = (entite: string) => entite.replace(/^valve\./, '').replaceAll('_', ' ');

export const sansVanne = (z: ZonesLues): string[] => (Array.isArray(z.jardins_sans_vanne) ? z.jardins_sans_vanne.map(String) : []);
/** Jardins du plan OTF ni sur une vanne, ni déclarés sans vanne. */
export const oublies = (z: ZonesLues, jardins: JardinPlan[] | null): string[] =>
  [...new Set((jardins ?? []).filter((j) => j.planches.length || j.culturesEntieres).map((j) => j.nom))].filter((n) => !sansVanne(z).includes(n) && !z.vannes.some((v) => v.jardins_otf.includes(n)));

const jardinDe = (v: VanneZones, x: ExceptionZones) => x.jardin ?? (v.jardins_otf.length === 1 ? v.jardins_otf[0] : undefined);
/** Avant de toucher aux jardins d'une vanne : chaque planche à part dit son jardin. */
function nommer(v: VanneZones): void {
  for (const [k, x] of (v.exceptions ?? []).entries()) {
    const jardin = jardinDe(v, x);
    if (jardin !== undefined && x.jardin === undefined) v.exceptions![k] = { jardin, ...x };
  }
}
/** Met ce jardin sur cette vanne (`null` : sur aucune). Ses planches à part suivent ; sans vanne, elles n'ont plus d'objet. */
function placer(c: Cible, jardin: string, vanne: VanneZones | null): void {
  const z = c.zones as ZonesLues;
  const suivent: ExceptionZones[] = [];
  for (const v of z.vannes) {
    if (!v.jardins_otf.includes(jardin)) continue;
    nommer(v);
    suivent.push(...(v.exceptions ?? []).filter((x) => x.jardin === jardin));
    if (v.exceptions) v.exceptions = v.exceptions.filter((x) => x.jardin !== jardin);
    v.jardins_otf = v.jardins_otf.filter((j) => j !== jardin);
  }
  const reste = sansVanne(z).filter((j) => j !== jardin);
  if (vanne) {
    nommer(vanne);
    vanne.jardins_otf = [...vanne.jardins_otf, jardin];
    if (suivent.length) vanne.exceptions = [...(vanne.exceptions ?? []), ...suivent];
  } else reste.push(jardin);
  if (reste.length || Array.isArray(z.jardins_sans_vanne)) z.jardins_sans_vanne = reste;
}

const PLACE = 'l’eau ne va plus aux mêmes endroits : le relire en toutes lettres ci-dessus';
/** Une case par jardin connu : ceux de la vanne d'abord, puis ceux sans vanne, puis ceux des autres vannes. */
function casesJardins(z: ZonesLues, jardins: JardinPlan[] | null, i: number | null): Champ[] {
  const siens = i === null ? [] : z.vannes[i]!.jardins_otf;
  const libres = [...oublies(z, jardins), ...sansVanne(z)];
  const noms = [...new Set([...siens, ...libres, ...z.vannes.flatMap((v) => v.jardins_otf), ...(jardins ?? []).map((j) => j.nom)])];
  return noms.map((nom): Champ => {
    const autre = z.vannes.find((v, k) => k !== i && v.jardins_otf.includes(nom));
    const aSoi = siens.includes(nom);
    const ici = i === null ? 'cette vanne' : nomDEntite(z.vannes[i]!.entite);
    const avant = aSoi ? ici : autre ? nomDEntite(autre.entite) : 'aucune vanne';
    return {
      id: idJardin(nom), section: 'Jardins arrosés', genre: 'switch', nom, texte: aSoi ? 'oui' : 'non', ...(aSoi ? {} : { note: autre ? `aujourd’hui sur ${avant} : cocher l’enlève de là` : 'aujourd’hui sans vanne' }), ...(i === null ? { muet: true } : {}),
      consequence: (aSoi ? 'un jardin sans vanne n’est plus arrosé, et ses planches à part sont oubliées' : PLACE) + (i !== null && z.vannes[i]!.sol ? ' ; la réserve du sol décrite pour cette vanne ne change pas toute seule : la revoir dans l’écran « Sol »' : ''),
      dire: () => `${nom} : ${avant} → ${aSoi ? 'aucune vanne' : ici}`,
      lire: (t) => (t === 'oui' || t === 'non' ? { valeur: t === 'oui' } : { raison: 'oui ou non est attendu' }),
      poser: i === null ? () => {} : (c, v) => placer(c, nom, v ? c.zones.vannes[i]! : null),
    };
  });
}

const entite = (texte: string): { valeur: string } | { raison: string } => {
  const t = texte.trim();
  return /^valve\.[a-z0-9_]{1,80}$/.test(t) ? { valeur: t } : { raison: 'le nom exact de la vanne dans Home Assistant est attendu, par exemple valve.champ_1' };
};
const options = (l: string[]) => [...new Set(l)].map((x) => ({ valeur: x, libelle: x }));
const types = (l: string[]) => l.map((x) => ({ valeur: x, libelle: nomSysteme(x) }));
const LIEUX = [{ valeur: 'plein_champ', libelle: 'plein champ' }, { valeur: 'serre', libelle: 'serre' }];
const nombreOuRien = (v: number | null | undefined) => (typeof v === 'number' ? virgule(v) : '');
const enProgramme = (s: EnService, v: VanneZones) => s.solem.programmes.some((p) => p.stations.some((x) => x.vanne === v.entite));

const RIEN: Champ['poser'] = () => {};
function verger(v: VanneZones | null, i: number | null, avecJardin: boolean): Champ[] {
  const section = 'Verger';
  const poser = (k: 'kc_fixe' | 'surface_m2' | 'surface_lignes_m2'): Champ['poser'] => (i === null ? RIEN : (c, x) => {
    const w = c.zones.vannes[i]!;
    if (x === null && k === 'kc_fixe') delete w.kc_fixe;
    else w[k] = x as number | null;
  });
  return [
    { id: 'kc_fixe', section, genre: 'number', nom: 'Kc fixe', texte: nombreOuRien(v?.kc_fixe), note: 'de 0,05 à 1,5', ...(avecJardin ? { vide: 'calculé d’après OTF' } : {}), lire: nombre({ min: 0.05, max: 1.5, vide: avecJardin }), poser: poser('kc_fixe') },
    { id: 'surface_m2', section, genre: 'number', nom: 'Surface de toute la bande', texte: nombreOuRien(v?.surface_m2), unite: 'm²', note: 'prairie comprise', vide: 'inconnue', lire: nombre({ min: 1, max: 100_000, vide: true }), poser: poser('surface_m2') },
    { id: 'surface_lignes_m2', section, genre: 'number', nom: 'Surface des lignes d’arbres', texte: nombreOuRien(v?.surface_lignes_m2), unite: 'm²', vide: 'inconnue : pas de durée la nuit', lire: nombre({ min: 1, max: 100_000, vide: true }), poser: poser('surface_lignes_m2') },
  ];
}

function vanne(s: EnService, z: ZonesLues, jardins: JardinPlan[] | null, i: number): Champ[] {
  const v = z.vannes[i]!;
  const section = 'Vanne';
  const mesure = v.intensites?.[v.systeme];
  const possibles = types(typesPossibles(s, i));
  const semis = v.semis_direct ?? 'auto';
  const texteSemis = estObjet(semis) ? 'dates' : String(semis);
  const levee = [{ valeur: 'auto', libelle: 'automatique' }, { valeur: 'oui', libelle: 'oui, sans fin' }, { valeur: 'non', libelle: 'non' }, ...(estObjet(semis) ? [{ valeur: 'dates', libelle: `du ${String(semis.du)} au ${String(semis.au)}` }] : [])];
  return [
    {
      id: 'entite', section, genre: 'text', nom: 'Vanne dans Home Assistant', texte: v.entite, consequence: 'cette vanne change de nom : son capteur et son suivi du sol repartent de zéro, et l’eau ne va plus par la même vanne', lire: entite,
      poser: (c, x) => {
        // La station suit : sinon la vanne ne serait plus dans aucun programme.
        for (const p of c.solem.programmes as Array<{ stations: Array<{ vanne: string }> }>) for (const st of p.stations) if (st.vanne === v.entite) st.vanne = x as string;
        c.zones.vannes[i]!.entite = x as string;
      },
    },
    ...(v.type === 'verger' ? [] : [{ id: 'lieu', section, genre: 'select' as const, nom: 'Lieu', texte: v.type, options: LIEUX, consequence: 'sous serre, la pluie ne compte pas et le besoin est réduit : les durées changent', lire: choix(LIEUX), poser: (c: Cible, x: unknown) => { c.zones.vannes[i]!.type = x as VanneZones['type']; } }]),
    { id: 'type', section, genre: 'select', nom: "Type d'arrosage", texte: v.systeme, options: possibles, consequence: 'le bilan du sol relit aussi ses derniers jours avec cette valeur', lire: choix(possibles), poser: (c, x) => { c.zones.vannes[i]!.systeme = x as string; } },
    {
      id: 'debit', section, genre: 'number', nom: 'Débit mesuré ici', texte: nombreOuRien(mesure), unite: 'mm/h', note: `pour le type choisi ci-dessus${v.type === 'verger' ? ' ; sur toute la bande' : ''}`,
      vide: `comme le type${s.zones.systemes[v.systeme] === null ? ' : inconnu' : ` : ${virgule(s.zones.systemes[v.systeme]!)} mm/h pour ${nomSysteme(v.systeme)}`}`, consequence: 'le bilan du sol relit aussi ses derniers jours avec cette valeur',
      lire: nombre({ min: 0.5, max: 150, vide: true }),
      poser: (c, x) => {
        const w = c.zones.vannes[i]!;
        const { [w.systeme]: _, ...autres } = w.intensites ?? {};
        const toutes = x === null ? autres : { ...autres, [w.systeme]: x as number };
        if (Object.keys(toutes).length) w.intensites = toutes;
        else delete w.intensites;
      },
    },
    ...(v.type !== 'verger' && s.zones.semis_direct ? [{
      id: 'levee', section, genre: 'select' as const, nom: 'Levée des semis directs', texte: texteSemis, options: levee, lire: choix(levee),
      poser: (c: Cible, x: unknown) => {
        if (x === 'auto') delete c.zones.vannes[i]!.semis_direct;
        else if (x !== 'dates') c.zones.vannes[i]!.semis_direct = x as SemisManuel;
      },
    }] : []),
    ...casesJardins(z, jardins, i),
    ...(v.type === 'verger' ? verger(v, i, v.jardins_otf.length > 0) : []),
    ...(enProgramme(s, v) ? [] : [{
      id: 'retirer', section: 'Retirer', genre: 'switch' as const, nom: 'Retirer cette vanne', texte: 'non', note: 'ses jardins passent dans « Jardins sans vanne »', consequence: 'une vanne retirée n’est plus suivie ; ses planches à part sont oubliées', dire: () => `Vanne ${nomDEntite(v.entite)} retirée`,
      lire: (t: string) => (t === 'oui' || t === 'non' ? { valeur: t === 'oui' } : { raison: 'oui ou non est attendu' }),
      poser: (c: Cible, x: unknown) => {
        if (!x) return;
        for (const j of [...c.zones.vannes[i]!.jardins_otf]) placer(c, j, null);
        c.zones.vannes.splice(i, 1);
      },
    }]),
  ];
}

/** Une vanne de plus. Elle n'entre dans aucun programme : pas de durée proposée avant cela. */
function nouvelle(s: EnService, z: ZonesLues, jardins: JardinPlan[] | null, enVerger: boolean): Liste {
  const section = 'Vanne';
  const programmateurs = options(z.vannes.map((v) => (v as VanneZones & { programmateur?: string }).programmateur ?? '').filter(Boolean));
  const possibles = types(typesPossibles(s, null).filter((t) => enVerger || z.vannes.some((v) => v.type !== 'verger' && v.systeme === t) || !z.vannes.some((v) => v.type === 'verger' && v.systeme === t)));
  const base: Champ[] = [
    { id: 'entite', section, genre: 'text', nom: 'Vanne dans Home Assistant', texte: '', note: 'nom exact, par exemple valve.champ_1', lire: entite, poser: RIEN },
    { id: 'programmateur', section, genre: 'select', nom: 'Programmateur', texte: programmateurs[0]?.valeur ?? '', options: programmateurs, lire: choix(programmateurs), poser: RIEN },
    ...(enVerger ? [] : [{ id: 'lieu', section, genre: 'select' as const, nom: 'Lieu', texte: 'plein_champ', options: LIEUX, lire: choix(LIEUX), poser: RIEN }]),
    { id: 'type', section, genre: 'select', nom: "Type d'arrosage", texte: possibles[0]?.valeur ?? '', options: possibles, lire: choix(possibles), poser: RIEN },
    ...(enVerger ? verger(null, null, false) : []),
  ];
  const cases = enVerger ? [] : casesJardins(z, jardins, null);
  return {
    champs: [...base.map((c) => ({ ...c, muet: true })), ...cases],
    finir(c, valeurs) {
      const refus: Record<string, string> = {};
      const lu: Record<string, unknown> = {};
      for (const x of base) {
        const r = x.lire(valeurs[x.id] ?? '');
        if ('raison' in r) refus[x.id] = r.raison;
        else lu[x.id] = r.valeur;
      }
      const pris = cases.filter((x) => valeurs[x.id] === 'oui');
      if (!enVerger && !pris.length) refus[cases[0]?.id ?? 'entite'] = 'cocher au moins un jardin';
      if (Object.keys(refus).length) return { changes: [], refus };
      const v = {
        entite: lu.entite, programmateur: lu.programmateur, type: enVerger ? 'verger' : lu.lieu, jardins_otf: [], systeme: lu.type,
        ...(enVerger ? { kc_fixe: lu.kc_fixe, surface_m2: lu.surface_m2, surface_lignes_m2: lu.surface_lignes_m2 } : {}),
      } as unknown as VanneZones;
      c.zones.vannes.push(v);
      for (const x of pris) placer(c, x.nom, v);
      return {
        changes: [{ id: 'entite', texte: `Nouvelle vanne ${nomDEntite(v.entite)} : ${pris.map((x) => x.nom).join(', ') || 'verger'}, ${nomSysteme(v.systeme)}`, consequence: 'cette vanne n’est encore dans aucun programme, donc pas de durée proposée : la mettre ensuite dans un programme, écran « Programmes et ordre »' }, ...pris.map((x) => ({ id: x.id, texte: x.dire!(), consequence: PLACE }))],
        refus,
      };
    },
  };
}

const INCHANGE = { valeur: 'inchange', libelle: 'ne pas changer' };
/** Des cases à cocher, puis UN choix pour toutes les planches cochées. */
function planches(s: EnService, z: ZonesLues, jardins: JardinPlan[] | null, i: number): Liste {
  const v = z.vannes[i]!;
  const trouver = (w: VanneZones, jardin: string, planche: string) => (w.exceptions ?? []).find((x) => jardinDe(w, x) === jardin && String(x.planche) === planche);
  const toutes = v.jardins_otf.flatMap((jardin) => {
    const duPlan = (jardins ?? []).filter((j) => j.nom === jardin).flatMap((j) => j.planches);
    const aPart = (v.exceptions ?? []).filter((x) => jardinDe(v, x) === jardin).map((x) => String(x.planche));
    return [...new Set([...duPlan, ...aPart])].map((planche) => ({ jardin, planche, id: idPlanche(jardin, planche) }));
  });
  const possibles = [INCHANGE, { valeur: 'vanne', libelle: `comme la vanne (${nomSysteme(v.systeme)})` }, ...types(typesPossibles(s, i)).map((o) => ({ ...o, valeur: `t:${o.valeur}` }))];
  const paillages = [INCHANGE, { valeur: 'otf', libelle: 'comme noté dans OTF' }, { valeur: 'oui', libelle: 'paillée' }, { valeur: 'non', libelle: 'pas paillée' }];
  const etat = (x: ExceptionZones | undefined) => [x?.systeme ? nomSysteme(x.systeme) : '', x?.paillage === undefined ? '' : x.paillage ? 'paillée' : 'pas paillée', x?.debits_l_h ? 'débit mesuré' : ''].filter(Boolean).join(', ') || 'comme la vanne';
  const champs: Champ[] = [
    ...toutes.map((p): Champ => ({ id: p.id, section: p.jardin, genre: 'switch', nom: `Planche ${p.planche}`, texte: 'non', note: etat(trouver(v, p.jardin, p.planche)), muet: true, lire: (t) => (t === 'oui' || t === 'non' ? { valeur: t === 'oui' } : { raison: 'oui ou non est attendu' }), poser: RIEN })),
    ...(toutes.length ? [
      { id: 'type', section: 'Pour les planches cochées', genre: 'select' as const, nom: "Type d'arrosage", texte: 'inchange', options: possibles, muet: true, lire: choix(possibles), poser: RIEN },
      { id: 'paillage', section: 'Pour les planches cochées', genre: 'select' as const, nom: 'Paillage plastique', texte: 'inchange', options: paillages, muet: true, lire: choix(paillages), poser: RIEN },
    ] : []),
  ];
  if (!toutes.length) return { champs };
  return {
    champs,
    finir(c, valeurs) {
      const cochees = toutes.filter((p) => valeurs[p.id] === 'oui');
      const { type, paillage } = valeurs;
      const demande = type !== 'inchange' || paillage !== 'inchange';
      if (!cochees.length) return { changes: [], refus: demande ? { type: 'cocher au moins une planche' } : {} };
      if (!demande) return { changes: [], refus: { type: 'choisir un type ou un paillage pour les planches cochées' } };
      const w = c.zones.vannes[i]!;
      const changes = cochees.flatMap((p) => {
        const ancienne = trouver(w, p.jardin, p.planche);
        const x: ExceptionZones = { ...(ancienne ?? { ...(w.jardins_otf.length > 1 ? { jardin: p.jardin } : {}), planche: p.planche }) };
        if (type === 'vanne') delete x.systeme;
        else if (type !== 'inchange') x.systeme = type!.slice(2);
        if (paillage === 'otf') delete x.paillage;
        else if (paillage !== 'inchange') x.paillage = paillage === 'oui';
        const [avant, apres] = [etat(ancienne), etat(x)];
        if (avant === apres) return [];
        const utile = x.systeme !== undefined || x.paillage !== undefined || x.debits_l_h !== undefined;
        const l = w.exceptions ?? [];
        w.exceptions = ancienne ? l.flatMap((y) => (y === ancienne ? (utile ? [x] : []) : [y])) : [...l, x];
        return [{ id: p.id, texte: `${p.jardin}, planche ${p.planche} : ${avant} → ${apres}`, consequence: 'le bilan du sol relit aussi ses derniers jours avec cette valeur' }];
      });
      return { changes, refus: {} };
    },
  };
}

/** `jardins` : ceux du plan OTF gardé ; `null` : aucun plan, seulement les jardins et planches déjà déclarés. */
export function champsVannes(s: EnService, ou: Ou, jardins: JardinPlan[] | null): Liste {
  const z = s.cible.zones as ZonesLues;
  if (ou.sorte === 'nouvelle' || ou.sorte === 'verger') return nouvelle(s, z, jardins, ou.sorte === 'verger');
  if (ou.sorte === 'vanne') return { champs: vanne(s, z, jardins, ou.i) };
  if (ou.sorte === 'planches') return planches(s, z, jardins, ou.i);
  return {
    champs: oublies(z, jardins).map((nom): Champ => ({
      id: idJardin(nom), section: 'Jardins oubliés', genre: 'switch', nom, texte: 'non', note: 'cocher : aucune vanne ne l’arrose', dire: () => `${nom} : déclaré sans vanne`,
      lire: (t) => (t === 'oui' || t === 'non' ? { valeur: t === 'oui' } : { raison: 'oui ou non est attendu' }), poser: (c, v) => { if (v) placer(c, nom, null); },
    })),
  };
}
