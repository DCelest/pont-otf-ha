// L'écran « Sol » d'une vanne (0.16.0) : dire quelle réserve d'eau a la terre, de trois façons, avec une explication pour chaque
// case. Fonctions pures. Les calculs et leurs sources sont dans sol/reserve.ts. Une case remplie qui ne compterait pas est refusée.
import { isDeepStrictEqual } from 'node:util';
import type { VanneZones } from '../kc/calcul.ts';
import { BORNES, erreursDuSol, reserveCommune, reserveDeVanne, RU_MAX_MM, RU_MIN_MM, TEXTURES, type Reserve, type SolVanne } from '../sol/reserve.ts';
import { choix, nombre, virgule, type Champ, type EnService, type Liste } from './champs.ts';

export const nomDuSol = (v: Pick<VanneZones, 'entite' | 'jardins_otf'>) => v.jardins_otf.join(', ') || v.entite.replace(/^valve\./, '').replaceAll('_', ' ');
/** « 80 mm (réglage commun des jardins) ». */
export const reserveLisible = (r: Reserve) => `${virgule(Math.round(r.ru_mm))} mm (${r.source})`;

const VOIE = 'Comment décrire ce sol ?';
const TOUCHER = '1 · Au toucher, sans analyse';
const ANALYSE = '2 · Avec une analyse de laboratoire';
const CONNUE = '3 · Réserve déjà connue';
const RACINES = 'Racines et cailloux (pour 1 et 2)';

/** Sous le titre de chaque partie, pour quelqu'un qui n'a jamais entendu parler de réserve utile. */
export const AIDES_SOL: Record<string, string[]> = {
  [VOIE]: [
    'La réserve, c’est l’eau que la terre garde et que les racines peuvent prendre, comme la taille d’un réservoir. Elle se compte en mm : 1 mm, c’est 1 litre par m².',
    'Petit réservoir (sable, terre peu profonde) : arroser peu et souvent. Grand réservoir (limon profond) : arroser plus, moins souvent.',
    'Choisis une façon, remplis seulement sa partie, puis « Vérifier ». Tu ne sais pas ? Garde le réglage commun, sauf si ta terre est très sableuse : décris-la, le réglage commun peut être trop grand pour elle.',
  ],
  [TOUCHER]: [
    'Prends une poignée de terre humide, sous la surface, et presse-la. C’est un repère simple, pas une mesure.',
    'Sable : gratte, ne tient pas en boule. Limon sableux : la boule tient mal, on sent les grains. Limon : la boule tient, doux avec quelques grains. Limon fin : doux comme de la farine. Limon argileux : se roule en boudin, qui casse si on le plie. Argile : colle, le boudin se plie en anneau.',
    'Tu hésites entre deux ? Essaie les deux avec « Vérifier » et garde la plus petite réserve : c’est plus prudent.',
  ],
  [ANALYSE]: [
    'Les nombres sont sur la feuille du laboratoire, partie « granulométrie » ou « texture ». Une analyse de fertilité seule (pH, phosphore, potasse) ne suffit pas.',
    'Si la feuille est en g/kg (ou ‰), divise par 10 : 180 g/kg d’argile = 18 %. Argile + limon + sable doivent faire environ 100.',
  ],
  [CONNUE]: ['Si un conseiller ou une carte des sols t’a donné la « réserve utile » (RU) en mm. Attention, pas la RFU (réserve facile), qui est plus petite. Exemple : 80.'],
  [RACINES]: ['Plus les racines vont profond, plus le réservoir est grand. Les cailloux ne gardent pas d’eau : ils le rendent plus petit.'],
};

const VOIES = [
  { valeur: 'commun', libelle: 'comme le réglage commun' }, { valeur: 'texture', libelle: '1 · au toucher' },
  { valeur: 'analyse', libelle: '2 · analyse de sol' }, { valeur: 'mm', libelle: '3 · réserve connue' },
];
const RIEN: Champ['poser'] = () => {};
const enTexte = (v: number | undefined) => (v === undefined ? '' : virgule(v));

export function champsSolDeVanne(s: EnService, i: number): Liste {
  const v = s.zones.vannes[i]!;
  const ancien = v.sol ?? null;
  const commune = reserveCommune(s.sol, v.type);
  const textures = [{ valeur: '', libelle: 'pas choisie' }, ...Object.entries(TEXTURES).map(([valeur, t]) => ({ valeur, libelle: t.nom }))];
  const verger = v.type === 'verger';
  const case_ = (id: string, section: string, nom: string, texte: string, [min, max]: readonly [number, number], unite: string, note: string, vide?: string): Champ =>
    ({ id, section, genre: 'number', nom, texte, unite, note, ...(vide ? { vide } : {}), muet: true, lire: nombre({ min, max, vide: true }), poser: RIEN });
  const a = ancien?.analyse;
  const champs: Champ[] = [
    { id: 'voie', section: VOIE, genre: 'select', nom: 'Façon', texte: !ancien ? 'commun' : ancien.texture ? 'texture' : a ? 'analyse' : 'mm', options: VOIES, note: `réglage commun : ${reserveLisible(commune)}`, muet: true, lire: choix(VOIES), poser: RIEN },
    { id: 'texture', section: TOUCHER, genre: 'select', nom: 'Texture de la terre', texte: ancien?.texture ?? '', options: textures, note: 'remplis aussi la profondeur des racines, plus bas', muet: true, lire: choix(textures), poser: RIEN },
    case_('argile', ANALYSE, 'Argile', enTexte(a?.argile_pct), BORNES.argile_pct, '%', 'exemple : 18 ; au-delà de 60, la formule n’est plus sûre : utilise la façon 1'),
    case_('limon', ANALYSE, 'Limon', enTexte(a?.limon_pct), BORNES.limon_pct, '%', 'limons fins + limons grossiers ; exemple : 25 + 20 = 45'),
    case_('sable', ANALYSE, 'Sable', enTexte(a?.sable_pct), BORNES.sable_pct, '%', 'sables fins + sables grossiers ; exemple : 22 + 15 = 37'),
    case_('matiere_organique', ANALYSE, 'Matière organique', enTexte(a?.matiere_organique_pct), BORNES.matiere_organique_pct, '%', 'souvent notée MO ; exemple : 2,5. Seulement le carbone organique ? Multiplie-le par 1,72. Plus de 8 : écris 8'),
    case_('reserve', CONNUE, 'Réserve utile (RU)', enTexte(ancien?.reserve_utile_mm), [RU_MIN_MM, RU_MAX_MM], 'mm', 'pour toute la profondeur des racines, cailloux déjà déduits'),
    case_('profondeur', RACINES, 'Profondeur des racines', enTexte(ancien?.profondeur_cm), BORNES.profondeur_cm, 'cm',
      verger ? 'pommiers, poiriers, cerisiers : 100 à 200 (FAO-56) ; prudent : 80. Roche ou eau plus haut ? Mets cette profondeur-là'
        : 'laitue 30 à 50, carotte 50 à 100, tomate 70 à 150 (FAO-56). Prends la culture aux racines les plus courtes ; prudent : 40. Roche ou terre tassée plus haut ? Mets cette profondeur-là'),
    case_('cailloux', RACINES, 'Cailloux', enTexte(ancien?.cailloux_pct), BORNES.cailloux_pct, '%', 'part du volume de terre, à l’œil sur un trou : 10 = quelques-uns, 30 = un tiers du trou', 'pas de cailloux comptés'),
  ];
  const pour: Record<string, string[]> = { commun: [], texture: ['texture', 'profondeur', 'cailloux'], analyse: ['argile', 'limon', 'sable', 'matiere_organique', 'profondeur', 'cailloux'], mm: ['reserve'] };
  return {
    champs,
    finir(c, valeurs) {
      const refus: Record<string, string> = {};
      const { voie } = valeurs as { voie: string };
      const compte = pour[voie]!;
      for (const x of champs.slice(1)) {
        const t = valeurs[x.id]!.trim();
        // Remplie ou changée pour rien : dit, jamais ignoré en silence. Une ancienne valeur laissée telle quelle s'efface avec son ancienne façon.
        if (!compte.includes(x.id) && t !== '' && t !== x.texte) refus[x.id] = `cette case ne compte pas avec « ${VOIES.find((o) => o.valeur === voie)!.libelle} » : la vider, ou changer la façon en haut`;
        else if (compte.includes(x.id) && t === '' && x.id !== 'cailloux') refus[x.id] = 'à remplir pour cette façon';
      }
      if (Object.keys(refus).length) return { changes: [], refus };
      const n = (id: string) => { const r = champs.find((x) => x.id === id)!.lire(valeurs[id]!); return 'valeur' in r && typeof r.valeur === 'number' ? r.valeur : undefined; };
      const racines = () => { const cailloux = n('cailloux'); return { profondeur_cm: n('profondeur')!, ...(cailloux === undefined ? {} : { cailloux_pct: cailloux }) }; };
      const nouveau: SolVanne | null = voie === 'texture' ? { texture: valeurs.texture as SolVanne['texture'] & string, ...racines() }
        : voie === 'analyse' ? { analyse: { argile_pct: n('argile')!, limon_pct: n('limon')!, sable_pct: n('sable')!, matiere_organique_pct: n('matiere_organique')! }, ...racines() }
          : voie === 'mm' ? { reserve_utile_mm: n('reserve')! } : null;
      if (isDeepStrictEqual(nouveau, ancien)) return { changes: [], refus };
      const erreurs = nouveau ? erreursDuSol(nouveau) : [];
      if (erreurs.length) return { changes: [], refus: { [voie === 'analyse' ? 'argile' : compte[0]!]: erreurs.map((x) => x.replace(/^sol : /, '')).join(' ') } };
      const w = c.zones.vannes[i]!;
      if (nouveau) w.sol = nouveau;
      else delete w.sol;
      return { changes: [{ id: 'voie', texte: `${nomDuSol(v)}, réserve d’eau du sol : ${reserveLisible(reserveDeVanne(s.sol, v))} → ${reserveLisible(reserveDeVanne(s.sol, w))}`, consequence: 'le manque d’eau du sol est recalculé depuis le début du suivi : au premier plan, une durée peut changer d’un coup' }], refus };
    },
  };
}
