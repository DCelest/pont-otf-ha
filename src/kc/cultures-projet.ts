// Cultures de référence ajoutées par le pont, absentes des 32 cultures du module OTF (code du projet, pas repris).
//
// Kc pleine saison (mid) et Kc fin (end) : Pereira L.S., Paredes P., López-Urrea R., Hunsaker D.J., Mota M.,
// Mohammadi Shad Z. (2021), « Standard single and basal crop coefficients for vegetable crops, an update of
// FAO56 crop water requirements approach », Agricultural Water Management 243:106196, tableau 9
// (colonne « Updated standard Kc »). Lu le 12/12/2026.
//
// DEUX VALEURS NE VIENNENT PAS DE CET ARTICLE, À CONFIRMER :
// - Kc de départ 0,7 : l'article n'en propose pas (il renvoie à la méthode de calcul FAO-56). 0,7 est la valeur
//   générale du groupe « petits légumes » de la FAO-56 (tableau 12), celle des légumes de ce groupe dans le
//   module OTF ; la FAO-56 ne cite ni le basilic ni le persil.
// - Durées des stades 25 / 40 / 45 / 15 jours : ni l'article ni la FAO-56 (tableau 11) n'en donnent pour ces
//   plantes. Ce sont celles du céleri (`fao-celeri`), par analogie.
import type { CultureReference } from '../repris/cultures-reference.ts';

const URL_SOURCE = 'https://repositorio.ulisboa.pt/server/api/core/bitstreams/07265115-53eb-4424-b2ba-856186406908/content';

function herbe(id: string, name: string, kcMid: number, kcEnd: number): CultureReference {
  return {
    id,
    name,
    source: 'local',
    curve: {
      shape: 'trapezoid',
      kcInitial: 0.7,
      kcMid,
      kcEnd,
      abatement: 1,
      sets: [{ months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], value: { initial: 25, development: 40, mid: 45, late: 15 } }],
    },
    emergenceDelayDays: { 'direct-sowing': 0, planting: 0 },
    sourceUrl: URL_SOURCE,
    surveyedOn: '2026-12-12',
    datesSource: 'Durées du céleri (fao-celeri), par analogie : aucune source pour cette plante. À confirmer.',
  };
}

export const CULTURES_PROJET: readonly CultureReference[] = [
  herbe('pereira-basilic-recolte-unique', 'Basilic, récolte unique', 1.0, 0.95),
  herbe('pereira-basilic-recoltes-multiples', 'Basilic, récoltes multiples', 1.0, 0.5),
  herbe('pereira-persil', 'Persil', 1.0, 0.9),
];
