// L'écran « Cultures » (session 9f, docs/PROPOSITION-9.md § 4.6) : à quelle culture de référence ressemble chaque espèce d'OTF, l'eau
// des engrais verts, et ce que veulent dire les méthodes notées dans OTF. Fonctions pures. Aucun Kc n'est deviné ni écrit ici :
// il vient toujours de la culture de référence choisie. Le nom d'une espèce ou d'une méthode est celui d'OTF, à la lettre.
import { idRelation, type PlanOtf } from '../otf/lecture.ts';
import { CULTURES_PROJET } from '../kc/cultures-projet.ts';
import type { Rattachement } from '../kc/especes.ts';
import { TYPES_PAILLAGE, type TypePaillage } from '../kc/methodes.ts';
import { CULTURES_REFERENCE, type CultureReference } from '../repris/cultures-reference.ts';
import { estObjet } from '../zones/commun.ts';
import type { Reglages } from './apercu.ts';
import { cle, type Ou } from './champs-vannes.ts';
import { choix, nombre, nomSysteme, ouiNon, virgule, type Champ, type Cible, type Liste } from './champs.ts';

const SANS_KC = 'Cultures sans Kc : à rattacher';
const ENGRAIS = 'Engrais verts';
const CULTURE = 'La culture qui lui ressemble';
const NOUVELLE = 'Une culture de plus';
const METHODES = 'Ce que veut dire chaque méthode';

const LE_KC = 'Le Kc dit combien une culture boit, comparée à un gazon bien arrosé : 1, autant ; 0,5, moitié moins. Il change avec l’âge de la plante : petit au début, le plus haut en pleine saison.';
const COMMENT = 'Choisis la culture la plus proche : même famille, même taille, même durée. Exemple : une courge butternut, comme « Potiron, courge d’hiver ». Le nombre entre parenthèses est son Kc le plus haut : plus il est grand, plus le pont donne d’eau.';

/** Sous le titre de chaque partie, sans mot technique. */
export const AIDES_CULTURES: Record<string, string[]> = {
  [SANS_KC]: ['Le pont ne sait pas combien boivent ces cultures. Tant que l’une d’elles est en place, la vanne qui l’arrose n’a pas de durée proposée. Règle-les avant la plantation : après des semaines sans Kc, le manque d’eau du sol peut rester inconnu quelque temps.', LE_KC, COMMENT],
  [CULTURE]: [LE_KC, COMMENT, '« Aucune » : le pont ne devine pas, et la vanne qui arrose cette culture n’a plus de durée proposée.'],
  [NOUVELLE]: ['Pour une culture qui n’est pas encore dans le plan OTF lu ici. Celles du plan sont déjà dans la liste.', LE_KC, COMMENT],
  [ENGRAIS]: [
    'Si « Arroser les engrais verts » est allumé (écran « Saison »), un engrais vert est arrosé au début, pour lever, puis plus du tout : sa planche sort alors du calcul. Aucune table ne donne son Kc : ces deux nombres sont une estimation de ferme, à ajuster en regardant tes levées.',
  ],
  [METHODES]: [
    'Dans OTF, une intervention peut porter une méthode, comme « Aspersion » ou « Paille ». Dis ici ce qu’elle change pour l’eau. Le pont ne devine rien d’après le nom.',
    '« Arrosage » : la planche est arrosée de cette façon à partir de la date notée. « Reprise » : seulement les premiers jours, après une plantation.',
    '« Paillage » : seule la bâche plastique baisse l’eau calculée. Pour la paille et la toile tissée, aucune source ne dit combien : l’eau ne baisse pas, et le pont le signale.',
  ],
};

export const cultures = [...CULTURES_REFERENCE, ...CULTURES_PROJET].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
export function kcMax({ curve: c }: CultureReference): number {
  if (c.shape === 'trapezoid') return Math.max(c.kcInitial, c.kcMid, c.kcEnd) * c.abatement;
  return Math.max(...c.stages.map((x) => x.kc), ...(c.shape === 'calendar' && c.establishment ? [c.establishment.kc] : []));
}
const deux = (n: number) => virgule(Math.round(n * 100) / 100);
const source = (c: CultureReference) => (c.source === 'criiam' ? 'CRIIAM Sud' : c.source === 'fao56' ? 'FAO-56' : 'Pereira 2021');
/** « Tomate (Kc 1,15, CRIIAM Sud) ». */
const nomDeCulture = (c: CultureReference) => `${c.name} (Kc ${deux(kcMax(c))}, ${source(c)})`;
/** Le Kc à chaque âge : « 0,7 au début, 1,05 en pleine saison, 0,95 à la fin ». */
export function kcParStade({ curve: c }: CultureReference): string {
  if (c.shape === 'trapezoid') return `${deux(c.kcInitial * c.abatement)} au début, ${deux(c.kcMid * c.abatement)} en pleine saison, ${deux(c.kcEnd * c.abatement)} à la fin`;
  const debut = c.shape === 'calendar' && c.establishment ? [`${c.establishment.label} (${c.establishment.months} premiers mois) : ${deux(c.establishment.kc)}`] : [];
  return [...debut, ...c.stages.map((x) => `${x.label} : ${deux(x.kc)}`)].join(' ; ');
}
/** Ce que le Kc le plus haut ne dit pas : un âge sans eau, ou des dates fixes. */
function aSavoir(c: CultureReference): string {
  const zero = c.curve.shape === 'trapezoid' ? [c.curve.kcInitial, c.curve.kcMid, c.curve.kcEnd].includes(0) : c.curve.stages.some((x) => x.kc === 0);
  return `Kc selon l’âge : ${kcParStade(c)}${zero ? '. Attention, quand il est à 0, le pont ne donne pas d’eau à cette culture' : ''}${c.curve.shape === 'calendar' ? '. Attention, c’est une culture qui reste plusieurs années : elle suit des dates fixes, pas l’âge. À éviter pour une culture d’une seule saison' : ''}`;
}
export const rattachementLisible = (r: Rattachement | undefined): string => (!r ? 'aucune, Kc inconnu' : r.kind === 'engrais_vert' ? 'engrais vert' : nomDeCulture(r.culture));

const ENGRAIS_VERT = 'engrais_vert';
export const OPTIONS = [{ valeur: ENGRAIS_VERT, libelle: 'un engrais vert' }, ...cultures.map((c) => ({ valeur: c.id, libelle: nomDeCulture(c) }))];
const plat = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** Une culture de référence du même nom : proposée en toutes lettres, jamais posée. */
const memeNom = (nom: string) => cultures.find((c) => plat(c.name) === plat(nom));

/** Les noms d'espèces cultivées dans le plan gardé. */
export function especesDuPlan(plan: PlanOtf): string[] {
  const parId = new Map(plan.plantes.map((p) => [idRelation(p.id), p.name]));
  const noms = new Set<string>();
  for (const s of plan.series as unknown[]) {
    if (!estObjet(s) || !Array.isArray(s.cultivations)) continue;
    for (const c of s.cultivations as unknown[]) {
      const p = estObjet(c) ? parId.get(idRelation(c.plant)) : undefined;
      // Une espèce qu'on ne sait pas nommer : la liste serait fausse, elle n'est pas donnée.
      if (typeof p !== 'string') throw new Error("espèce sans nom dans le plan gardé, liste des cultures sans Kc pas faite.");
      noms.add(p);
    }
  }
  return [...noms].sort((a, b) => a.localeCompare(b, 'fr'));
}
/** `null` : pas de plan, ou un plan où une espèce n'a pas de nom. */
export function duPlan(plan: PlanOtf | null): string[] | null {
  try {
    return plan && especesDuPlan(plan);
  } catch {
    return null;
  }
}
export const tousLesNoms = (s: Reglages, plan: PlanOtf | null): string[] => [...new Set([...s.especes.parNom.keys(), ...(duPlan(plan) ?? [])])].sort((a, b) => a.localeCompare(b, 'fr'));
export const nomDeLaCle = (s: Reglages, plan: PlanOtf | null, k: string): string | null => tousLesNoms(s, plan).find((n) => cle(n) === k) ?? null;

/** Un nom qui ne peut pas être une clé d'objet JavaScript ordinaire : jamais écrit. */
export const INTERDIT = '__proto__';
function rattacher(c: Cible, nom: string, reference: string | null, aValider: boolean): void {
  const e = c.especes as { especes?: Record<string, unknown> | null };
  const l = (e.especes ??= {});
  if (reference === null) delete l[nom];
  else l[nom] = reference !== ENGRAIS_VERT && aValider ? { reference, analogie: true } : reference;
}
const consequence = (s: Reglages, reference: string | null): string => (reference === null ? 'tant que cette culture est en place, la vanne qui l’arrose n’a pas de durée proposée'
  : reference === ENGRAIS_VERT ? (s.zones.arroser_engrais_verts === true ? (s.especes.kcEngraisVert === null || s.especes.joursEngraisVert === null) ? 'la vanne qui l’arrose n’a pas de durée tant que les deux nombres des engrais verts ne sont pas remplis (écran « Cultures »)' : 'un engrais vert n’est arrosé que les premiers jours après le semis' : 'ces planches ne sont plus arrosées du tout par le calcul : « Arroser les engrais verts » est éteint (écran « Saison »)')
    : `${aSavoir(cultures.find((c) => c.id === reference)!)}. Le bilan du sol relit aussi ses derniers jours avec ce Kc`);
const libelle = (v: string) => OPTIONS.find((o) => o.valeur === v)?.libelle ?? 'aucune, Kc inconnu';
export const noteDuNom = (nom: string) => { const m = memeNom(nom); return m ? `même nom dans la liste : ${nomDeCulture(m)}` : 'pas de culture du même nom : choisir la plus proche'; };

function liste(s: Reglages, plan: PlanOtf | null): Liste {
  const sans = (duPlan(plan) ?? []).filter((n) => !s.especes.parNom.has(n) && n !== INTERDIT);
  const options = [{ valeur: '', libelle: 'à choisir' }, ...OPTIONS];
  const eteint = s.zones.arroser_engrais_verts === true ? '' : '. Ne sert pas aujourd’hui : « Arroser les engrais verts » est éteint (écran « Saison »)';
  return {
    champs: [
      ...sans.map((nom): Champ => ({
        id: `culture_${cle(nom)}`, section: SANS_KC, genre: 'select', nom, texte: '', options, note: noteDuNom(nom), muet: true,
        lire: (t) => (t === '' ? { valeur: null } : choix(OPTIONS)(t)), poser: (c, v) => { if (v !== null) rattacher(c, nom, v as string, false); },
      })),
      {
        id: 'kc_engrais_vert', section: ENGRAIS, genre: 'number', nom: 'Kc pendant la levée', texte: s.especes.kcEngraisVert === null ? '' : virgule(s.especes.kcEngraisVert), note: `de 0 à 1,3 ; par exemple 0,7, comme beaucoup de jeunes légumes${eteint}`, vide: 'inconnu : pas de durée pour la vanne qui arrose un engrais vert',
        lire: nombre({ min: 0, max: 1.3, vide: true }), poser: (c, v) => { c.especes.kc_engrais_vert = v; },
      },
      {
        id: 'jours_engrais_vert', section: ENGRAIS, genre: 'number', nom: 'Arrosé pendant', texte: s.especes.joursEngraisVert === null ? '' : virgule(s.especes.joursEngraisVert), unite: 'jours', note: `après le semis ; par exemple 21, trois semaines${eteint}`, vide: 'inconnu : pas de durée pour la vanne qui arrose un engrais vert',
        lire: nombre({ min: 1, max: 365, pas: 1, vide: true }), poser: (c, v) => { c.especes.jours_engrais_vert = v; },
      },
    ],
    finir: (_c, valeurs) => ({
      refus: {},
      changes: sans.flatMap((nom) => { const v = valeurs[`culture_${cle(nom)}`]!; return v === '' ? [] : [{ id: `culture_${cle(nom)}`, texte: `${nom} : sans Kc → comme ${libelle(v)}`, consequence: consequence(s, v) }]; }),
    }),
  };
}

/** `nom` `null` : une culture de plus, son nom est tapé. */
function culture(s: Reglages, plan: PlanOtf | null, nom: string | null): Liste {
  const r = nom === null ? undefined : s.especes.parNom.get(nom);
  const [avant, douteux] = [!r ? '' : r.kind === 'engrais_vert' ? ENGRAIS_VERT : r.culture.id, r?.kind === 'reference' && r.analogie];
  const options = [{ valeur: '', libelle: nom === null ? 'à choisir' : 'aucune, Kc inconnu' }, ...OPTIONS];
  const section = nom === null ? NOUVELLE : CULTURE;
  const muet = { muet: true, poser: () => {} } as const;
  return {
    champs: [
      ...(nom === null ? [{
        id: 'nom', section, genre: 'text' as const, nom: 'Son nom dans OTF', texte: '', note: 'exactement comme dans OTF, accents et majuscules compris. Exemple : Chou kale', ...muet,
        lire: (t: string) => (t.trim() === '' ? { raison: 'le nom de la culture est attendu' } : t !== t.trim() ? { raison: 'il y a un espace avant ou après le nom : l’enlever' } : t === INTERDIT ? { raison: 'nom impossible' } : { valeur: t }),
      }] : []),
      { id: 'reference', section, genre: 'select', nom: 'Elle boit comme', texte: avant, options, note: nom === null ? 'la culture la plus proche' : noteDuNom(nom), ...muet, lire: choix(options) },
      { id: 'a_valider', section, genre: 'switch', nom: 'Encore à valider', texte: douteux ? 'oui' : 'non', note: 'un pense-bête : ce choix est un essai, à revoir. Il ne change pas l’eau. Tu es d’accord avec la ressemblance : décocher', ...muet, lire: ouiNon },
    ],
    finir(c, valeurs) {
      const { reference, a_valider: v } = valeurs as { reference: string; a_valider: string };
      const refuser = (id: string, raison: string) => ({ changes: [], refus: { [id]: raison } });
      const qui = nom ?? valeurs.nom!;
      if (nom === null) {
        // Une case jamais touchée n'est pas passée par `lire`.
        if (qui.trim() === '') return refuser('nom', 'le nom de la culture est attendu');
        if (tousLesNoms(s, plan).includes(qui)) return refuser('nom', 'cette culture est déjà dans la liste : l’ouvrir là-bas');
        if (reference === '') return refuser('reference', 'à choisir');
      }
      if (reference === avant && (v === 'oui') === douteux) return { changes: [], refus: {} };
      const vraie = reference !== '' && reference !== ENGRAIS_VERT;
      if (v === 'oui' && !vraie && !douteux) return refuser('a_valider', 'sert seulement avec une culture qui ressemble : décocher');
      const garde = v === 'oui' && vraie;
      rattacher(c, qui, reference === '' ? null : reference, garde);
      const suite = garde ? ', encore à valider' : douteux && vraie ? ', ressemblance validée' : '';
      return {
        refus: {},
        changes: [{ id: 'reference', texte: reference === avant ? `${qui} : comme ${libelle(reference)}${suite}` : `${nom === null ? 'Nouvelle culture, ' : ''}${qui} : ${nom === null ? '' : `${libelle(avant)} → `}${libelle(reference)}${suite}`, ...(reference === avant ? {} : { consequence: consequence(s, reference === '' ? null : reference) }) }],
      };
    },
  };
}

const PAILLAGES: Record<TypePaillage, string> = { plastique: 'bâche plastique', organique: 'paille, foin, broyat', toile_tissee: 'toile tissée' };
type Tables = { irrigation?: Record<string, unknown> | null; reprise?: Record<string, unknown> | null; paillage?: Record<string, unknown> | null; retrait_paillage?: string[] | null };
/** Tous les sens d'une méthode : un seul, d'ordinaire. */
function sensDe(s: Reglages, nom: string): string[] {
  const t = s.methodes;
  const [i, r, p] = [t.irrigation.get(nom), t.reprise.get(nom), t.paillage.get(nom)];
  return [...(i ? [`irrigation:${i}`] : []), ...(r ? [`reprise:${r.systeme}`] : []), ...(p ? [`paillage:${p}`] : []), ...(t.retrait.has(nom) ? ['retrait'] : [])];
}
/** Les méthodes réglées, et celles d'OTF dont l'action est suivie (`actions`). */
const suivies = (s: Reglages, plan: PlanOtf | null): string[] => {
  const actions = new Map((plan?.actions ?? []).map((a) => [idRelation(a.id), a.name]));
  return (plan?.methodes ?? []).flatMap((m) => (typeof m.name === 'string' && m.name !== '' && s.methodes.actions.includes(String(actions.get(idRelation(m.action)))) ? [m.name] : []));
};
export function nomsDesMethodes(s: Reglages, plan: PlanOtf | null): string[] {
  const t = s.methodes;
  return [...new Set([...t.irrigation.keys(), ...t.reprise.keys(), ...t.paillage.keys(), ...t.retrait, ...suivies(s, plan)])].filter((n) => n !== INTERDIT).sort((a, b) => a.localeCompare(b, 'fr'));
}
/** Une méthode à deux sens s'écrit dans le fichier seulement : la page n'en enlève aucun. */
export const methodesDoubles = (s: Reglages, plan: PlanOtf | null): string[] => nomsDesMethodes(s, plan).filter((n) => sensDe(s, n).length > 1);
const JOURS_REPRISE = 7;
const BILAN = 'le bilan du sol relit aussi ses derniers jours avec ce choix';

function methodes(s: Reglages, plan: PlanOtf | null): Liste {
  const doubles = methodesDoubles(s, plan);
  const connues = suivies(s, plan);
  const noms = nomsDesMethodes(s, plan).filter((n) => !doubles.includes(n));
  const utiles = (garde: string | undefined) => Object.entries(s.zones.systemes).filter(([t, mm]) => t === garde || (mm !== null && (s.solem.choix_jours !== 'pont' || s.solem.frequence?.systemes[t] !== undefined))).map(([t]) => t);
  return {
    champs: noms.flatMap((nom): Champ[] => {
      const avant = sensDe(s, nom)[0] ?? '';
      const systeme = /^(?:irrigation|reprise):(.+)$/.exec(avant)?.[1];
      const reprise = s.methodes.reprise.get(nom);
      const options = [
        { valeur: '', libelle: 'pas réglée' },
        ...utiles(systeme).map((t) => ({ valeur: `irrigation:${t}`, libelle: `arrosage : ${nomSysteme(t)}` })), ...utiles(systeme).map((t) => ({ valeur: `reprise:${t}`, libelle: `reprise : ${nomSysteme(t)}` })),
        ...TYPES_PAILLAGE.map((t) => ({ valeur: `paillage:${t}`, libelle: `paillage : ${PAILLAGES[t]}` })), { valeur: 'retrait', libelle: 'paillage enlevé' },
      ];
      return [
        {
          id: `methode_${cle(nom)}`, section: METHODES, genre: 'select', nom, texte: avant, options, consequence: BILAN, lire: choix(options), note: avant === '' ? 'le pont la signale et n’en tient pas compte' : '',
          poser: (c, v) => {
            const t = c.methodes as Tables;
            for (const k of ['irrigation', 'reprise', 'paillage'] as const) if (t[k]) delete t[k][nom];
            if (t.retrait_paillage?.includes(nom)) t.retrait_paillage = t.retrait_paillage.filter((x) => x !== nom);
            const [sorte, valeur] = String(v).split(':') as [string, string];
            if (sorte === 'irrigation' || sorte === 'paillage') (t[sorte] ??= {})[nom] = valeur;
            else if (sorte === 'reprise') (t.reprise ??= {})[nom] = { systeme: valeur, jours: reprise?.jours ?? JOURS_REPRISE };
            else if (sorte === 'retrait') t.retrait_paillage = [...(t.retrait_paillage ?? []), nom];
          },
        },
        ...(reprise ? [{
          id: `jours_${cle(nom)}`, section: METHODES, genre: 'number' as const, nom: `${nom} : pendant`, texte: String(reprise.jours), unite: 'jours', note: 'après la date de l’intervention', muet: true, lire: nombre({ min: 1, max: 60, pas: 1 }),
          poser: (c: Cible, v: string | number | boolean | null) => { const t = (c.methodes as Tables).reprise; const l = t?.[nom]; if (t && estObjet(l)) t[nom] = { ...l, jours: v }; },
        }] : []),
      ];
    }),
    finir: (_c, valeurs) => ({
      refus: {},
      changes: noms.flatMap((nom) => {
        const id = `methode_${cle(nom)}`;
        const [sens, reprise, jours] = [valeurs[id]!, s.methodes.reprise.get(nom), valeurs[`jours_${cle(nom)}`]];
        // Une reprise de plus : sa durée n'a pas encore de case, elle est dite.
        if (sens.startsWith('reprise:')) return !reprise ? [{ id, texte: `${nom} : pendant ${JOURS_REPRISE} jours au départ. Se change ici après l’enregistrement` }] : Number(jours) !== reprise.jours ? [{ id: `jours_${cle(nom)}`, texte: `${nom} : pendant ${reprise.jours} jours → ${Number(jours)} jours`, consequence: BILAN }] : [];
        // Ni réglée, ni suivie dans le plan : plus rien ne la montrerait.
        return sens === '' && sensDe(s, nom).length && !connues.includes(nom) ? [{ id, texte: `${nom} : ne sera plus dans cette liste, car le plan OTF lu ici ne la montre pas. Pour la remettre : une ancienne version, ou le fichier methodes.yaml` }] : [];
      }),
    }),
  };
}

export function champsCultures(s: Reglages, ou: Ou, plan: PlanOtf | null): Liste {
  if (ou.sorte === 'methodes') return methodes(s, plan);
  if (ou.sorte === 'culture_neuve') return culture(s, plan, null);
  const nom = ou.sorte === 'culture' ? nomDeLaCle(s, plan, ou.k) : null;
  return nom === null ? liste(s, plan) : culture(s, plan, nom);
}
