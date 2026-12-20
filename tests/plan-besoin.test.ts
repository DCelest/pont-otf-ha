// Lot 19, GB : formules du plan (version 1, sans bilan). Chaque formule a un test chiffré (CLAUDE.md, « Calculs »).
import { describe, expect, it } from 'vitest';
import { besoinBrut, dureeParDepart, ecartDepasse, etmDuJour, pluieUtilePrevue } from '../src/plan/besoin.ts';
import { arroseLe, departsDansLaPeriode, jourSemaine } from '../src/plan/departs.ts';

const semaine = ['2027-06-14', '2027-06-15', '2027-06-16', '2027-06-17', '2027-06-18', '2027-06-19', '2027-06-20'];

describe('ETM = ET0 × K_abri × Kc', () => {
  it('plein champ : 5 × 1 × 0,9 = 4,5 mm', () => {
    expect(etmDuJour({ et0_mm: 5, k_abri: 1, kc: 0.9, aucune_culture: false }).etm_mm).toBeCloseTo(4.5, 10);
  });
  it('serre : 5 × 0,8 × 1,0 = 4 mm', () => {
    expect(etmDuJour({ et0_mm: 5, k_abri: 0.8, kc: 1, aucune_culture: false }).etm_mm).toBeCloseTo(4, 10);
  });
  it('aucune culture certaine : 0 (Kc absent)', () => {
    expect(etmDuJour({ et0_mm: 5, k_abri: 1, kc: null, aucune_culture: true })).toEqual({ etm_mm: 0, raison: null });
  });
  it('Kc inconnu : null, raison kc_inconnu (jamais 0)', () => {
    expect(etmDuJour({ et0_mm: 5, k_abri: 1, kc: null, aucune_culture: false })).toEqual({ etm_mm: null, raison: 'kc_inconnu' });
  });
  it('ET0 : 15 accepté, 15,1 et −0,1 refusés, absente = inconnue (même sans culture)', () => {
    expect(etmDuJour({ et0_mm: 15, k_abri: 1, kc: 1, aucune_culture: false }).etm_mm).toBe(15);
    expect(etmDuJour({ et0_mm: 0, k_abri: 1, kc: 1, aucune_culture: false }).etm_mm).toBe(0);
    expect(etmDuJour({ et0_mm: 15.1, k_abri: 1, kc: 1, aucune_culture: false })).toEqual({ etm_mm: null, raison: 'et0_hors_bornes' });
    expect(etmDuJour({ et0_mm: -0.1, k_abri: 1, kc: 1, aucune_culture: true })).toEqual({ etm_mm: null, raison: 'et0_hors_bornes' });
    expect(etmDuJour({ et0_mm: null, k_abri: 1, kc: null, aucune_culture: true })).toEqual({ etm_mm: null, raison: 'et0_inconnue' });
  });
});

describe('pluie utile prévue et besoin version 1', () => {
  it('pluie prévue 10 mm × 0,5 = 5 mm ; serre 0 ; inconnue = null', () => {
    expect(pluieUtilePrevue(10, 0.5, false)).toBe(5);
    expect(pluieUtilePrevue(10, 0.5, true)).toBe(0);
    expect(pluieUtilePrevue(null, 0.5, true)).toBe(0);
    expect(pluieUtilePrevue(null, 0.5, false)).toBeNull();
  });

  it('exemple de PROPOSITION-6 § 3.2 : Kc 0,9, ET0 5 mm/j × 7, pluie 10 mm → 31,5 − 5 = 26,5 mm', () => {
    const pluies = [0, 0, 6, 0, 4, 0, 0];
    const jours = pluies.map((p) => ({ etm_mm: etmDuJour({ et0_mm: 5, k_abri: 1, kc: 0.9, aucune_culture: false }).etm_mm, pluie_utile_mm: pluieUtilePrevue(p, 0.5, false) }));
    expect(besoinBrut(jours)).toBeCloseTo(26.5, 10);
  });

  it('pluie plus forte que l\'ETM : 0, pas négatif', () => {
    expect(besoinBrut([{ etm_mm: 2, pluie_utile_mm: 7.5 }])).toBe(0);
  });

  it('un seul jour inconnu (ETM ou pluie) : besoin inconnu', () => {
    expect(besoinBrut([{ etm_mm: 4, pluie_utile_mm: 0 }, { etm_mm: null, pluie_utile_mm: 0 }])).toBeNull();
    expect(besoinBrut([{ etm_mm: 4, pluie_utile_mm: null }])).toBeNull();
  });
});

describe('durée par départ', () => {
  const base = { intensite_mm_h: 8, departs: 14, minutes_min: 2, minutes_max: 40, aucune_culture: false };

  it('exemple § 3.3 : 26,5 / (8 × 14) × 60 = 14,2 → 14 min', () => {
    expect(dureeParDepart({ ...base, besoin_mm: 26.5 })).toEqual({ minutes: 14, non_couvert_mm: null });
  });

  it('arrondi à la minute la plus proche : 14,6 → 15', () => {
    // 27,25 / 112 × 60 = 14,598…
    expect(dureeParDepart({ ...base, besoin_mm: 27.25 }).minutes).toBe(15);
  });

  it('plafond : 80 mm demande 42,9 min → 40 min, 5,3 mm non couverts', () => {
    const d = dureeParDepart({ ...base, besoin_mm: 80 });
    expect(d.minutes).toBe(40);
    // 40 × 8 × 14 / 60 = 74,67 mm apportés
    expect(d.non_couvert_mm).toBeCloseTo(80 - 74.6667, 3);
  });

  it('plancher : besoin faible mais positif (1,5 mm → 0,8 min ; 0,1 mm → 0,05 min) → minutes_min', () => {
    expect(dureeParDepart({ ...base, besoin_mm: 1.5 }).minutes).toBe(2);
    expect(dureeParDepart({ ...base, besoin_mm: 0.1 })).toEqual({ minutes: 2, non_couvert_mm: null });
  });

  it('besoin 0 avec des cultures → 0 min, pas le plancher (lot 20, HA) ; un résidu de calcul aussi', () => {
    expect(dureeParDepart({ ...base, besoin_mm: 0 })).toEqual({ minutes: 0, non_couvert_mm: null });
    expect(dureeParDepart({ ...base, besoin_mm: 0.1 + 0.2 - 0.3 }).minutes).toBe(0);
  });

  it('besoin inconnu glissé dans la formule : refusé, jamais 0', () => {
    expect(() => dureeParDepart({ ...base, besoin_mm: Number.NaN })).toThrow(RangeError);
  });

  it('vanne sans culture certaine : 0', () => {
    expect(dureeParDepart({ ...base, besoin_mm: 0, aucune_culture: true })).toEqual({ minutes: 0, non_couvert_mm: null });
  });

  it('serre en hiver (inventé) : 2,8 mm / (12 × 14) × 60 = 1 min → plancher 2', () => {
    expect(dureeParDepart({ ...base, intensite_mm_h: 12, besoin_mm: 2.8 }).minutes).toBe(2);
  });

  it('intensité nulle ou aucun départ : refusé (le plan ne doit pas appeler la formule)', () => {
    expect(() => dureeParDepart({ ...base, besoin_mm: 5, intensite_mm_h: 0 })).toThrow(RangeError);
    expect(() => dureeParDepart({ ...base, besoin_mm: 5, departs: 0 })).toThrow(RangeError);
  });
});

describe('départs déclarés', () => {
  it('le 14/06/2027 est un lundi', () => {
    expect(jourSemaine('2027-06-14')).toBe('lundi');
    expect(jourSemaine('2027-06-13')).toBe('dimanche');
  });

  it('tous les jours à 2 heures : 14 départs par semaine, 10 du mercredi au dimanche', () => {
    expect(departsDansLaPeriode({ heures: ['09:00', '13:00'], jours: 'tous' }, semaine)).toBe(14);
    expect(departsDansLaPeriode({ heures: ['09:00', '13:00'], jours: 'tous' }, semaine.slice(2))).toBe(10);
  });

  it('tous les 3 jours depuis le 15/06 : 15 et 18 → 2 départs ; depuis une date d\'avant : même rythme', () => {
    expect(departsDansLaPeriode({ heures: ['09:30'], jours: { tous_les: 3, depuis: '2027-06-15' } }, semaine)).toBe(2);
    expect(departsDansLaPeriode({ heures: ['09:30'], jours: { tous_les: 3, depuis: '2027-06-03' } }, semaine)).toBe(2);
    expect(arroseLe({ tous_les: 3, depuis: '2027-06-21' }, '2027-06-18')).toBe(true);
  });

  it('jours de la semaine : lundi et jeudi → 2 départs', () => {
    expect(departsDansLaPeriode({ heures: ['22:00'], jours: ['lundi', 'jeudi'] }, semaine)).toBe(2);
  });

  it('périodique sans jour connu : inconnu ; sans heure : 0', () => {
    expect(departsDansLaPeriode({ heures: ['09:00'], jours: { tous_les: 3, depuis: null } }, semaine)).toBeNull();
    expect(departsDansLaPeriode({ heures: [], jours: 'tous' }, semaine)).toBe(0);
  });
});

describe('écart du mercredi (20 % et 3 mm)', () => {
  it('10 → 13 mm : 3 mm et 30 % → à proposer', () => expect(ecartDepasse(10, 13, 20, 3)).toBe(true));
  it('20 → 23 mm : 3 mm mais 15 % → maintenu', () => expect(ecartDepasse(20, 23, 20, 3)).toBe(false));
  it('2 → 4 mm : 100 % mais 2 mm → maintenu (besoin faible)', () => expect(ecartDepasse(2, 4, 20, 3)).toBe(false));
  it('0 → 3 mm : seuil en mm seul', () => expect(ecartDepasse(0, 3, 20, 3)).toBe(true));
  it('à la baisse aussi : 20 → 12 mm', () => expect(ecartDepasse(20, 12, 20, 3)).toBe(true));
});
