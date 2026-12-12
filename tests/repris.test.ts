// Code repris du module OTF (src/repris/) : tables de Kc et logique de stade, chiffres vérifiés à la main.
import { describe, expect, it } from 'vitest';
import { CULTURES_REFERENCE } from '../src/repris/cultures-reference.ts';
import { addDaysToDateKey, daysFromTo, weekEndDateKeyFromWeekKey, weekStartDateKeyFromWeekKey, type CultivationDates } from '../src/repris/dates.ts';
import { stageKc } from '../src/repris/kc.ts';
import { referenceCropProblems, type ReferenceCrop } from '../src/repris/reference.ts';
import { stageOfDay } from '../src/repris/stage.ts';

const culture = (id: string): ReferenceCrop => {
  const c = CULTURES_REFERENCE.find((x) => x.id === id);
  if (!c) throw new Error(id);
  return c;
};

function dates(dayZero: string, premiere: string | null, derniere: string | null, mi: string | null = null): CultivationDates {
  return {
    seriesId: '1', seriesName: 's', cultivationId: '1', plantId: '1', plantName: 'p',
    implantationKind: 'planting', dayZero, presenceStart: dayZero, firstHarvest: premiere, lastHarvest: derniere, midHarvest: mi,
  };
}

function kcDu(id: string, d: CultivationDates, jour: string): number | null | 'absent' {
  const crop = culture(id);
  const st = stageOfDay({ crop, dates: d, declarations: [], bedId: 'b', date: jour });
  if (st.status === 'absent') return 'absent';
  if (st.status !== 'staged') return null;
  const k = stageKc(crop, st.position, [], jour);
  return k === null ? null : Math.round(k.kc * 1000) / 1000;
}

describe('tables de Kc reprises (SQL 0023 du module OTF)', () => {
  it('32 cultures de référence (19 CRIIAM, 13 FAO-56), toutes valides, chacune avec sa source', () => {
    expect(CULTURES_REFERENCE).toHaveLength(32);
    expect(CULTURES_REFERENCE.filter((c) => c.source === 'criiam')).toHaveLength(19);
    expect(CULTURES_REFERENCE.filter((c) => c.source === 'fao56')).toHaveLength(13);
    for (const c of CULTURES_REFERENCE) {
      expect(referenceCropProblems(c), c.id).toEqual([]);
      expect(c.sourceUrl).toMatch(/^https:\/\//);
    }
  });

  it('valeurs recopiées : tomate CRIIAM 0,2 / 0,6 / 0,9 / 0,7 ; potiron FAO-56 0,5 / 1 / 0,8', () => {
    const tomate = culture('criiam-tomate').curve;
    expect(tomate.shape === 'steps' && tomate.stages.map((s) => s.kc)).toEqual([0.2, 0.6, 0.9, 0.7]);
    const potiron = culture('fao-potiron').curve;
    expect(potiron).toMatchObject({ shape: 'trapezoid', kcInitial: 0.5, kcMid: 1, kcEnd: 0.8, abatement: 1 });
  });
});

describe('dates reprises', () => {
  it('semaines ISO : lundi et dimanche', () => {
    expect(weekStartDateKeyFromWeekKey('2027-W14')).toBe('2027-04-05');
    expect(weekStartDateKeyFromWeekKey('2027-W01')).toBe('2027-01-04');
    expect(weekEndDateKeyFromWeekKey('2027-W36')).toBe('2027-09-12');
    expect(weekStartDateKeyFromWeekKey('2027-W60')).toBeNull();
    expect(daysFromTo('2027-04-05', '2027-04-20')).toBe(15);
    expect(addDaysToDateKey('2027-02-27', 2)).toBe('2027-03-01');
  });
});

describe('stade et Kc du jour (logique reprise)', () => {
  // Tomate plantée le lundi 5 avril 2027, récolte des semaines 24 à 36 : mi-récolte au 29 juillet (14/06 + ⌊91/2⌋ j).
  const tomate = dates('2027-04-05', '2027-06-14', '2027-09-12', '2027-07-29');

  it('tomate CRIIAM, un Kc par stade (escalier) et changement de stade à J15 et J30', () => {
    expect(kcDu('criiam-tomate', tomate, '2027-04-04')).toBe('absent'); // avant la plantation
    expect(kcDu('criiam-tomate', tomate, '2027-04-05')).toBe(0.2); // jour 0
    expect(kcDu('criiam-tomate', tomate, '2027-04-19')).toBe(0.2); // J14 : encore la reprise
    expect(kcDu('criiam-tomate', tomate, '2027-04-20')).toBe(0.6); // J15 : changement de stade
    expect(kcDu('criiam-tomate', tomate, '2027-05-05')).toBe(0.9); // J30
    expect(kcDu('criiam-tomate', tomate, '2027-07-29')).toBe(0.7); // mi-récolte
    expect(kcDu('criiam-tomate', tomate, '2027-09-13')).toBe('absent'); // après la dernière récolte
  });

  it('potiron FAO-56, trapèze 20/30/30/20 j : 0,5 → 1 → 0,8 en ligne droite', () => {
    const potiron = dates('2027-05-24', '2027-09-06', '2027-10-17');
    expect(kcDu('fao-potiron', potiron, '2027-06-03')).toBe(0.5); // J10, début
    expect(kcDu('fao-potiron', potiron, '2027-06-28')).toBe(0.75); // J35 : 0,5 + 0,5 × 15/30
    expect(kcDu('fao-potiron', potiron, '2027-07-23')).toBe(1); // J60, pleine saison
    expect(kcDu('fao-potiron', potiron, '2027-08-22')).toBe(0.9); // J90 : 1 − 0,2 × 10/20
    expect(kcDu('fao-potiron', potiron, '2027-09-30')).toBe(0.8); // après la fin : Kc fin
  });

  it('poireau CRIIAM : un seul stade, Kc 0,7 jusqu\'à la récolte ; sans récolte connue, la culture court', () => {
    expect(kcDu('criiam-poireau', dates('2027-05-17', null, null), '2027-12-31')).toBe(0.7);
  });
});
