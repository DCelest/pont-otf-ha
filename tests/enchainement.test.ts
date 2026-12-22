// Lot 26 (GE) : enchaînement des programmateurs (docs/PROPOSITION-6.md § 10). Programmes et durées INVENTÉS.
// Fonction pure : aucun appel à HA, à Solem ni au broker.
import { describe, expect, it } from 'vitest';
import { enchainer, heure, minutes, type EntreeEnchainement } from '../src/plan/enchainement.ts';
import { validerSolem, type Solem } from '../src/plan/solem.ts';

const VANNES = ['valve.n1', 'valve.n2', 'valve.s1', 'valve.s2', 'valve.d1a', 'valve.d1b', 'valve.d1c', 'valve.d2a', 'valve.verger'];
const NORD = { interrupteur: 'switch.nord_arrosage_active', programme: 'Nord' };
const SUD = { interrupteur: 'switch.sud_arrosage_active', programme: 'Sud' };
const D1 = { interrupteur: 'switch.champ_1_arrosage_active', programme: 'A' };
const D2 = { interrupteur: 'switch.champ_2_arrosage_active', programme: 'A' };
const VERGER = { interrupteur: 'switch.champ_1_arrosage_active', programme: 'Verger' };

type Brut = { reglages: unknown; programmes: Array<Record<string, unknown>>; enchainement?: Record<string, unknown> };
function brut(): Brut {
  return {
    reglages: { part_pluie_prevue: 0.5, mercredi: { ecart_pct: 20, ecart_mm: 3 } },
    programmes: [
      { ...NORD, departs: { heures: ['09:00'], jours: 'tous' }, minutes_min: 2, minutes_max: 30, stations: [{ vanne: 'valve.n1', station: 1 }, { vanne: 'valve.n2', station: 2 }] },
      { ...SUD, departs: { heures: ['10:00'], jours: 'tous' }, minutes_min: 2, minutes_max: 30, stations: [{ vanne: 'valve.s1', station: 1 }, { vanne: 'valve.s2', station: 2 }] },
      { ...D1, departs: { heures: ['09:00'], jours: { tous_les: 3, depuis: '2027-06-14' } }, minutes_min: 2, minutes_max: 30, stations: [{ vanne: 'valve.d1a', station: 1 }, { vanne: 'valve.d1b', station: 2 }, { vanne: 'valve.d1c', station: 3 }] },
      { ...D2, departs: { heures: ['09:30'], jours: 'tous' }, minutes_min: 2, minutes_max: 30, stations: [{ vanne: 'valve.d2a', station: 1 }] },
      { ...VERGER, departs: { heures: ['22:00'], jours: ['dimanche'] }, minutes_max: 240, observation_seulement: true, stations: [{ vanne: 'valve.verger', station: 4 }] },
    ],
    enchainement: { actif: true, ordre: [NORD, SUD, D1, D2], exclus: [VERGER], marge_min: 2, heure_limite: null },
  };
}
function solem(modifier: (b: Brut) => void = () => {}): Solem {
  const b = brut();
  modifier(b);
  const v = validerSolem(b, VANNES);
  if (!v.solem) throw new Error(v.erreurs.join(' ; '));
  const coupe = v.avertissements.filter((a) => a.startsWith('Enchaînement'));
  if (coupe.length) throw new Error(coupe.join(' ; '));
  return v.solem;
}
const prog = (b: Brut, r: { interrupteur: string; programme: string }) => b.programmes.find((p) => p.interrupteur === r.interrupteur && p.programme === r.programme)!;

/** Durées : Nord 10 + 15 = 25 min ; Sud 20 + 5 = 25 ; Champ 1 3 × 10 = 30 ; Champ 2 12. */
const ENVOIS: EntreeEnchainement['envois'] = [
  { ...NORD, durations: { 1: 10, 2: 15 } },
  { ...SUD, durations: { 1: 20, 2: 5 } },
  { ...D1, durations: { 1: 10, 2: 10, 3: 10 } },
  { ...D2, durations: { 1: 12 } },
];
/** Lundi 14/06/2027 (Champ 1 arrose ce jour-là). */
const JOURS = ['2027-06-14', '2027-06-15', '2027-06-16'];
const calcul = (s = solem(), envois = ENVOIS, jours = JOURS) => enchainer({ solem: s, envois, jours, depuis: null });
const heuresDe = (r: ReturnType<typeof calcul>) => Object.fromEntries(r.startTimes);

describe('heures', () => {
  it('09:05 ↔ 545', () => {
    expect([minutes('09:05'), minutes('00:00'), minutes('23:59')]).toEqual([545, 0, 1439]);
    expect([heure(545), heure(0), heure(1439)]).toEqual(['09:05', '00:00', '23:59']);
  });
});

describe('enchaînement (réponses par défaut : ordre, marge 2 min, toujours enchaîné)', () => {
  it('Nord 09:00–09:25, Sud 09:27–09:52, Champ 1 09:54–10:24, Champ 2 10:26–10:38', () => {
    const r = calcul();
    expect(heuresDe(r)).toEqual({
      'switch.nord_arrosage_active|Nord': ['09:00'],
      'switch.sud_arrosage_active|Sud': ['09:27'],
      'switch.champ_1_arrosage_active|A': ['09:54'],
      'switch.champ_2_arrosage_active|A': ['10:26'],
    });
    expect(r.plan!.programmes.map((p) => [p.statut, p.duree_min, p.departs, p.fins])).toEqual([
      ['enchaine', 25, ['09:00'], ['09:25']], ['enchaine', 25, ['09:27'], ['09:52']], ['enchaine', 30, ['09:54'], ['10:24']], ['enchaine', 12, ['10:26'], ['10:38']],
    ]);
    expect(r.plan!.ligne).toBe('Heures : Nord 09:00, Sud 09:27, Champ 1 09:54, Champ 2 10:26 → fin 10:38');
    expect(r.plan!.refus).toBeNull();
    expect(r.alertes).toEqual([]);
  });

  it('aucun chevauchement : chaque départ ≥ fin du précédent + marge, pour plusieurs marges', () => {
    for (const marge of [0, 2, 5, 15]) {
      const r = calcul(solem((b) => (b.enchainement!.marge_min = marge)));
      const p = r.plan!.programmes;
      for (let i = 1; i < p.length; i++) expect(minutes(p[i]!.departs[0]!) - minutes(p[i - 1]!.fins[0]!)).toBe(marge);
    }
  });

  it('marge 5 : Sud 09:30, Champ 1 10:00, Champ 2 10:35, fin 10:47', () => {
    const r = calcul(solem((b) => (b.enchainement!.marge_min = 5)));
    expect(r.plan!.programmes.map((p) => p.departs[0])).toEqual(['09:00', '09:30', '10:00', '10:35']);
    expect(r.plan!.ligne).toContain('→ fin 10:47');
  });

  it('marge absente : 2 min ; début réglé à 06:30 : la chaîne part à 06:30', () => {
    const r = calcul(solem((b) => {
      delete b.enchainement!.marge_min;
      b.enchainement!.debut = '06:30';
    }));
    expect(r.plan!.marge_min).toBe(2);
    expect(r.plan!.programmes.map((p) => p.departs[0])).toEqual(['06:30', '06:57', '07:24', '07:56']);
  });

  it('plage où HA n\'envoie pas les heures : de la plus tôt des heures (anciennes ou nouvelles) à la plus tardive des fins', () => {
    // 15 min avant la première heure : l'envoi après « Valider » doit finir avant le premier départ.
    expect(calcul().plan!.fenetre).toEqual({ debut: '08:45', fin: '10:38' });
    // Début avancé à 06:30 : l'ancienne heure de Sud (10:00) reste dans la plage.
    expect(calcul(solem((b) => (b.enchainement!.debut = '06:30'))).plan!.fenetre).toEqual({ debut: '06:15', fin: '10:00' });
    // Jamais avant minuit.
    expect(calcul(solem((b) => (b.enchainement!.debut = '00:05'))).plan!.fenetre!.debut).toBe('00:00');
  });
});

describe('programmes sautés', () => {
  it('programme dont toutes les durées valent 0 : ne compte pas, Champ 1 part à 09:27', () => {
    const envois = ENVOIS.map((e) => (e.programme === 'Sud' ? { ...e, durations: { 1: 0, 2: 0 } } : e));
    const r = calcul(solem(), envois);
    expect(r.plan!.programmes.map((p) => [p.statut, p.departs[0] ?? null])).toEqual([
      ['enchaine', '09:00'], ['a_zero', null], ['enchaine', '09:27'], ['enchaine', '09:59'],
    ]);
    expect(r.startTimes.has('switch.sud_arrosage_active|Sud')).toBe(false);
  });

  it('une station à 0 compte pour 0 min, pas plus', () => {
    const envois = ENVOIS.map((e) => (e.programme === 'Sud' ? { ...e, durations: { 1: 0, 2: 5 } } : e));
    expect(calcul(solem(), envois).plan!.programmes[2]!.departs).toEqual(['09:34']);
  });

  it('programme inactif (aucun départ dans la période) : sauté sans casser la chaîne', () => {
    // Champ 1 arrose tous les 3 jours depuis le 14/06 : pas le 15 ni le 16.
    const r = calcul(solem(), ENVOIS.filter((e) => e.interrupteur !== D1.interrupteur), ['2027-06-15', '2027-06-16']);
    expect(r.plan!.programmes.map((p) => [p.statut, p.departs[0] ?? null])).toEqual([
      ['enchaine', '09:00'], ['enchaine', '09:27'], ['sans_depart', null], ['enchaine', '09:54'],
    ]);
    expect(r.alertes).toEqual([]);
  });

  it('départs du jour déjà passés (recalcul le jour même à 09:40) : Nord, Champ 1 et Champ 2 sautés ; Sud à 09:00, déjà passé, mais son heure ne part pas (09:40 dans la plage)', () => {
    const r = enchainer({ solem: solem(), envois: ENVOIS, jours: ['2027-06-14'], depuis: { date: '2027-06-14', heure: '09:40' } });
    expect(r.plan!.programmes.map((p) => [p.statut, p.departs[0] ?? null])).toEqual([
      ['sans_depart', null], ['enchaine', '09:00'], ['sans_depart', null], ['sans_depart', null],
    ]);
    expect(r.plan!.fenetre).toEqual({ debut: '08:45', fin: '10:00' });
  });

  it('programme sans heure déclarée : sauté', () => {
    const s = solem((b) => {
      (prog(b, D1).departs as Record<string, unknown>).heures = [];
    });
    expect(calcul(s).plan!.programmes.map((p) => p.statut)).toEqual(['enchaine', 'enchaine', 'sans_depart', 'enchaine']);
  });

  it('station sans proposition (durée inconnue) : la chaîne s\'arrête avant ce programme, dit', () => {
    const envois = ENVOIS.map((e) => (e.interrupteur === D1.interrupteur ? { ...e, durations: { 1: 10, 2: 10 } } : e));
    const r = calcul(solem(), envois);
    expect(r.plan!.programmes.map((p) => p.statut)).toEqual(['enchaine', 'enchaine', 'arret', 'apres_arret']);
    expect(Object.keys(heuresDe(r))).toEqual(['switch.nord_arrosage_active|Nord', 'switch.sud_arrosage_active|Sud']);
    expect(r.alertes).toEqual([expect.stringContaining('Enchaînement arrêté avant Champ 1 : durée inconnue pour la station 3')]);
    expect(r.plan!.ligne).toBe('Heures : Nord 09:00, Sud 09:27 → fin 09:52 ; Champ 1 et suivants inchangés');
  });

  it('programme sans envoi mais qui arrose (jours connus, aucune proposition) : arrêt aussi', () => {
    const r = calcul(solem(), ENVOIS.filter((e) => e.programme !== 'Sud'));
    expect(r.plan!.programmes.map((p) => p.statut)).toEqual(['enchaine', 'arret', 'apres_arret', 'apres_arret']);
    expect(Object.keys(heuresDe(r))).toEqual(['switch.nord_arrosage_active|Nord']);
  });

  it('tout sauté : aucune heure, aucune alerte', () => {
    const r = calcul(solem(), ENVOIS.map((e) => ({ ...e, durations: Object.fromEntries(Object.keys(e.durations).map((k) => [k, 0])) })));
    expect(r.startTimes.size).toBe(0);
    expect(r.plan!.fenetre).toBeNull();
    expect(r.plan!.ligne).toBe('Heures inchangées : aucun programme à enchaîner');
  });
});

describe('refus : aucune heure proposée', () => {
  it('passage de minuit refusé (départ 23:00, 25 + 2 + 25 min : fin 23:52 ; avec Champ 1, après minuit)', () => {
    const r = calcul(solem((b) => (b.enchainement!.debut = '23:00')));
    expect(r.startTimes.size).toBe(0);
    expect(r.plan!.refus).toBe('la chaîne finirait après minuit (départ 23:00, 98 min en tout)');
    expect(r.plan!.programmes.every((p) => p.departs.length === 0)).toBe(true);
    expect(r.plan!.fenetre).toBeNull();
    expect(r.alertes).toEqual([expect.stringContaining('Heures de départ non proposées (enchaînement) : la chaîne finirait après minuit')]);
    expect(r.plan!.ligne).toMatch(/^Heures inchangées : /);
  });

  it('fin exactement à 23:59 : permise ; une minute de plus : refusée', () => {
    // 98 min en tout : départ 22:21 → fin 23:59.
    expect(calcul(solem((b) => (b.enchainement!.debut = '22:21'))).plan!.refus).toBeNull();
    expect(calcul(solem((b) => (b.enchainement!.debut = '22:22'))).plan!.refus).toContain('après minuit');
  });

  it('heure limite : fin 20:38 refusée avec une limite à 20:00 ; permise à 20:38 pile', () => {
    const r = calcul(solem((b) => Object.assign(b.enchainement!, { debut: '19:00', heure_limite: '20:00' })));
    expect(r.plan!.refus).toBe("la chaîne finirait à 20:38, après l'heure limite 20:00");
    expect(r.startTimes.size).toBe(0);
    expect(calcul(solem((b) => Object.assign(b.enchainement!, { debut: '19:00', heure_limite: '20:38' }))).plan!.refus).toBeNull();
  });

  it('deux vagues qui se chevauchent : refusé', () => {
    const r = calcul(solem((b) => {
      b.enchainement!.debut = ['09:00', '10:00'];
      (prog(b, NORD).departs as Record<string, unknown>).heures = ['09:00', '10:00'];
    }));
    expect(r.plan!.refus).toBe('la vague de 09:00 finirait à 10:38, trop tard pour celle de 10:00 (marge 2 min)');
  });

  it('un programme avec plus de départs que de vagues : refusé', () => {
    const r = calcul(solem((b) => ((prog(b, D2).departs as Record<string, unknown>).heures = ['09:30', '15:00'])));
    expect(r.plan!.refus).toBe('Champ 2 a 2 départs par jour, la chaîne 1 vague (« debut »)');
    expect(r.startTimes.size).toBe(0);
  });
});

describe('deux départs par jour : chaque vague enchaînée à part (Q-GE6)', () => {
  it('vagues 09:00 et 13:00 (heures de Nord) ; Champ 2 à 2 départs dans les deux, les autres dans la première', () => {
    const r = calcul(solem((b) => {
      (prog(b, NORD).departs as Record<string, unknown>).heures = ['09:00', '13:00'];
      (prog(b, D2).departs as Record<string, unknown>).heures = ['09:30', '14:00'];
    }));
    expect(r.plan!.vagues).toEqual(['09:00', '13:00']);
    expect(heuresDe(r)).toEqual({
      'switch.nord_arrosage_active|Nord': ['09:00', '13:00'],
      'switch.sud_arrosage_active|Sud': ['09:27'],
      'switch.champ_1_arrosage_active|A': ['09:54'],
      'switch.champ_2_arrosage_active|A': ['10:26', '13:27'],
    });
    expect(r.plan!.ligne).toBe('Heures : Nord 09:00 et 13:00, Sud 09:27, Champ 1 09:54, Champ 2 10:26 et 13:27 → fins 10:38 et 13:39');
    expect(r.plan!.fenetre).toEqual({ debut: '08:45', fin: '14:00' });
  });
});

describe('programmes exclus', () => {
  it('jamais d\'heure pour un exclu ; un exclu qui part pendant la chaîne est signalé', () => {
    expect(calcul().startTimes.has('switch.champ_1_arrosage_active|Verger')).toBe(false);
    const r = calcul(solem((b) => ((prog(b, VERGER).departs as Record<string, unknown>).heures = ['10:00'])));
    expect(r.alertes).toEqual(['switch.champ_1_arrosage_active « Verger » (exclu de l\'enchaînement) part à 10:00, pendant la chaîne : deux programmes en même temps sur la pompe.']);
    expect(r.startTimes.size).toBe(4);
  });

  it('même programmateur deux fois dans la chaîne : le programme est nommé', () => {
    const r = calcul(solem((b) => {
      b.enchainement!.ordre = [NORD, SUD, D1, D2, VERGER];
      b.enchainement!.exclus = [];
      prog(b, VERGER).observation_seulement = false;
      Object.assign(prog(b, VERGER), { minutes_min: 2, minutes_max: 30, departs: { heures: ['09:00'], jours: 'tous' } });
    }), [...ENVOIS, { ...VERGER, durations: { 4: 20 } }]);
    expect(r.plan!.ligne).toContain('Champ 1 « A » 09:54');
    expect(r.plan!.ligne).toContain('Champ 1 « Verger » 10:40');
  });
});

describe('config/solem.yaml : bloc enchainement', () => {
  const avec = (modifier: (b: Brut) => void) => {
    const b = brut();
    modifier(b);
    return validerSolem(b, VANNES);
  };
  it('lu tel quel ; absent ou actif: false : pas d\'enchaînement, sans avertissement', () => {
    expect(solem().enchainement).toEqual({ ordre: [NORD, SUD, D1, D2], exclus: [VERGER], marge_min: 2, debut: null, heure_limite: null });
    for (const m of [(b: Brut) => delete b.enchainement, (b: Brut) => (b.enchainement!.actif = false)]) {
      const r = avec(m);
      expect(r.solem!.enchainement).toBeNull();
      expect(r.avertissements).toEqual([]);
      expect(enchainer({ solem: r.solem!, envois: ENVOIS, jours: JOURS, depuis: null })).toEqual({ plan: null, startTimes: new Map(), alertes: [] });
    }
  });

  it.each([
    ['programme oublié (ni ordre ni exclus)', (b: Brut) => (b.enchainement!.exclus = []), "n'est ni dans « ordre » ni dans « exclus »"],
    ['programme en observation dans l\'ordre', (b: Brut) => (b.enchainement!.ordre = [NORD, SUD, D1, D2, VERGER]), 'est en observation'],
    ['programme inconnu', (b: Brut) => (b.enchainement!.ordre = [NORD, SUD, D1, D2, { interrupteur: 'switch.x_arrosage_active', programme: 'X' }]), "n'est pas un programme de ce fichier"],
    ['programme cité deux fois', (b: Brut) => (b.enchainement!.exclus = [VERGER, D2]), 'cité deux fois'],
    ['ordre vide', (b: Brut) => (b.enchainement!.ordre = []), '« ordre » doit nommer au moins un programme'],
    ['marge négative', (b: Brut) => (b.enchainement!.marge_min = -1), '« marge_min »'],
    ['marge non entière', (b: Brut) => (b.enchainement!.marge_min = 1.5), '« marge_min »'],
    ['début mal écrit', (b: Brut) => (b.enchainement!.debut = '9h'), '« debut »'],
    ['heure limite mal écrite', (b: Brut) => (b.enchainement!.heure_limite = '24:00'), '« heure_limite »'],
    ['actif mal écrit', (b: Brut) => (b.enchainement!.actif = 'oui'), '« actif »'],
  ])('%s : enchaînement coupé, avertissement, le plan des durées reste', (_nom, modifier, texte) => {
    const r = avec(modifier);
    expect(r.erreurs).toEqual([]);
    expect(r.solem!.enchainement).toBeNull();
    expect(r.solem!.programmes).toHaveLength(5);
    expect(r.avertissements).toEqual([expect.stringMatching(/^Enchaînement des programmateurs désactivé, heures de départ non proposées : /)]);
    expect(r.avertissements[0]).toContain(texte);
  });

  it('premier programme sans heure et début vide : il faut donner « debut »', () => {
    const r = avec((b) => ((prog(b, NORD).departs as Record<string, unknown>).heures = []));
    expect(r.avertissements.join(' ')).toContain('donner « debut »');
    const ok = avec((b) => {
      (prog(b, NORD).departs as Record<string, unknown>).heures = [];
      b.enchainement!.debut = ['08:00'];
    });
    expect(ok.solem!.enchainement!.debut).toEqual(['08:00']);
  });
});
