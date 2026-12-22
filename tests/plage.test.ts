// Lot 29 (8b, PROPOSITION-8 § 3) : plage interdite. Vannes, programmes et valeurs INVENTÉS ; aucun appel extérieur.
import { describe, expect, it } from 'vitest';
import type { ReglagesFrequence } from '../src/plan/frequence.ts';
import { choisirJours, type EntreeChoix, type ProgrammePont } from '../src/plan/jours-pont.ts';
import { choisirNuits, type EntreeNuits } from '../src/plan/nuit.ts';
import { enchainer } from '../src/plan/enchainement.ts';
import { alertesPlage, debutQuiIrait, minutesDansPlage } from '../src/plan/plage.ts';
import { validerSolem, type Solem } from '../src/plan/solem.ts';
import { lireReponseProgrammes, type ProgrammesLus } from '../src/sol/historique-ha.ts';

const JOURNEE = { de: '10:00', a: '18:00' };
const SEMAINE = ['2027-06-14', '2027-06-15', '2027-06-16', '2027-06-17', '2027-06-18', '2027-06-19', '2027-06-20'];
const FREQUENCE: ReglagesFrequence = { jours_interdits: [], infiltration_mm_h: 7.5, eau_en_surface_mm: 5, systemes: { goutte: { ecart_max_jours: 7, dose_min_mm: 1, dose_max_mm: null } } };
/** Besoin en minutes : 6 mm/h, donc 10 min par mm. */
const prog = (minutes: number, plus: Partial<ProgrammePont> = {}): ProgrammePont => ({
  cle: 'A', nom: 'A', serre: false, minutes_min: 1, minutes_max: 240, jours_gardes: null,
  stations: [{ station: 1, besoin_mm: minutes / 10, intensite_mm_h: 6, systeme: 'goutte', etm_mm: 1, marge_sol_mm: 40 }], ...plus,
});
const jour = (minutes: number, plus: Partial<EntreeChoix> = {}, p: Partial<ProgrammePont> = {}) => choisirJours({
  programmes: [prog(minutes, p)], dates: SEMAINE, frequence: FREQUENCE, debut: '09:00', marge_min: 0, heure_limite: '20:00', plage: JOURNEE, joursAuDela: () => 0, ...plus,
});

describe('minutes dans la plage', () => {
  it.each<[string, { de: string; a: string }, number, number, number]>([
    ['exemple du § 3 : 09:00 + 98 min, 38 min de trop', JOURNEE, 540, 638, 38],
    ['finit pile au début : permis', JOURNEE, 540, 600, 0],
    ['commence pile à la fin : permis', JOURNEE, 1080, 1100, 0],
    ['couvre toute la plage', JOURNEE, 540, 1140, 480],
    ['plage qui passe minuit, le soir', { de: '23:00', a: '02:00' }, 1320, 1400, 20],
    ['plage qui passe minuit, le matin (nuit : 24:00 + 1 h)', { de: '23:00', a: '02:00' }, 1500, 1600, 60],
    ['plage qui passe minuit, le matin du jour même', { de: '23:00', a: '02:00' }, 60, 200, 60],
    ['plage du matin, chaîne de nuit', { de: '04:00', a: '06:00' }, 1320, 1700, 20],
  ])('%s', (_n, p, debut, fin, attendu) => {
    expect(minutesDansPlage(p, debut, fin)).toBe(attendu);
    expect(minutesDansPlage(null, debut, fin)).toBe(0);
  });
  it('heure de début qui irait : avant, après, ou aucune', () => {
    expect(debutQuiIrait(JOURNEE, 540, 98, 0, 1200)).toBe('Pour 98 min : début à 08:22 au plus tard, ou à 18:00 au plus tôt');
    expect(debutQuiIrait(JOURNEE, 540, 98, 330, 1140)).toBe('Pour 98 min : début à 08:22 au plus tard');
    expect(debutQuiIrait(JOURNEE, 540, 400, 330, 1200)).toBe('Aucune heure de début ne convient pour 400 min');
    expect(debutQuiIrait(null, 540, 700, 0, 1200)).toBe('Pour 700 min : début à 08:20 au plus tard');
  });
});

describe('chaîne de jour', () => {
  it("tient avant la plage : rien ne change ; un jour de plus d'abord ; pas un jour de plus que nécessaire", () => {
    expect(jour(60).etats.get('A')!.jours).toEqual(['lundi']);
    // 98 min en un jour : 38 dans la plage. Deux jours de 49 min : tient.
    const r = jour(98);
    expect([r.refus, r.etats.get('A')!.jours]).toEqual([null, ['lundi', 'jeudi']]);
    expect(r.etats.get('A')!.pourquoi).toContain('journée trop courte');
  });
  it('ne tient pas : refusée, minutes en trop et heure qui irait', () => {
    const r = jour(98, { dates: ['2027-06-14'] });
    expect(r.refus).toBe('la chaîne de jour finirait à 10:38, avec 38 min dans la plage interdite (10:00 → 18:00), même en arrosant tous les jours permis');
    expect(r.alertes).toEqual([expect.stringContaining('Pour 98 min : début à 08:22 au plus tard, ou à 18:00 au plus tôt. Solem garde ses programmes.')]);
    expect(r.etats.get('A')).toMatchObject({ statut: 'refuse', jours: [] });
    expect(jour(98, { dates: ['2027-06-14'], debut_min: '08:30', heure_limite: '19:00' }).alertes[0]).toContain('Aucune heure de début ne convient');
  });
  it('début dans la plage : toujours refusée ; besoin nul : rien à refuser', () => {
    expect(jour(20, { debut: '12:00' }).refus).toContain('dans la plage interdite');
    expect(jour(0, { debut: '12:00' }).refus).toBeNull();
  });
  it("en semaine, jours gardés : pas de jour ajouté, refusée ; un jour de plus pour le sol n'est jamais pris dans la plage", () => {
    expect(jour(98, {}, { jours_gardes: ['lundi'] }).refus).toContain('avec les jours déjà choisis pour la semaine');
  });
});

describe('chaîne de nuit', () => {
  const nuit = (minutes: number, plus: Partial<EntreeNuits> = {}) => choisirNuits({
    programmes: [prog(minutes)], soirs: SEMAINE, interdites: ['dimanche'], longueur: 7, frequence: FREQUENCE, debut: '22:00', fin: '05:30', marge_min: 0, plage: { de: '23:00', a: '02:00' }, joursAuDela: () => 0, ...plus,
  });
  it('une nuit de plus pour tous, puis refusée avec les minutes en trop et l\'heure qui irait', () => {
    expect(nuit(60).etats.get('A')!.jours).toEqual(['lundi']);
    expect(nuit(110).etats.get('A')!.jours).toEqual(['lundi', 'jeudi']);
    const r = nuit(110, { soirs: ['2027-06-14'], debut_min: '20:00' });
    expect(r.refus).toContain('durerait 110 min, dont 50 dans la plage interdite (23:00 → 02:00)');
    expect(r.alertes[0]).toContain('Pour 110 min : début à 21:10 au plus tard');
    expect(r.departs.size).toBe(0);
  });
});

// ---------- réglages du fichier et programmes réels ----------

const A = { interrupteur: 'switch.nord_arrosage_active', programme: 'Jour' };
const B = { interrupteur: 'switch.sud_arrosage_active', programme: 'Haie' };
function valider(plage: unknown, choix = 'pont') {
  return validerSolem({
    reglages: { part_pluie_prevue: 0.5, mercredi: { ecart_pct: 20, ecart_mm: 3 } }, choix_jours: choix,
    programmes: [
      { ...A, departs: { heures: ['09:00'], jours: 'tous' }, minutes_min: 1, minutes_max: 60, stations: [{ vanne: 'valve.a', station: 1 }] },
      { ...B, departs: { heures: ['12:00'], jours: 'tous' }, minutes_min: 1, minutes_max: 60, stations: [{ vanne: 'valve.b', station: 1 }] },
    ],
    enchainement: { ordre: [A], exclus: [B], debut: '09:00', heure_limite: '20:00', plage_interdite: plage },
    frequence: structuredClone(FREQUENCE),
  }, ['valve.a', 'valve.b']);
}
const solem = (plage: unknown): Solem => valider(plage).solem!;
const ACTIVE = { ...JOURNEE, active: true };

describe('« plage_interdite » dans solem.yaml', () => {
  it.each<[string, unknown, string | null]>([
    ['active', ACTIVE, null], ['absente', undefined, null], ['pas active, heures vides', { active: false }, null], ['pas active, heures égales', { de: '10:00', a: '10:00', active: false }, null],
    ['active sans heures', { active: true }, "régler d'abord"], ['active, heures égales', { de: '10:00', a: '10:00', active: true }, 'égales'],
    ['sans « active »', JOURNEE, 'true ou false'], ['heure fausse', { ...ACTIVE, de: '10h' }, 'HH:MM'], ['réglage inconnu', { ...ACTIVE, jours: [] }, 'inconnu'],
  ])('%s', (_n, plage, erreur) => {
    const v = valider(plage);
    if (erreur === null) expect(v.erreurs).toEqual([]);
    else expect([v.solem, v.erreurs.join()]).toEqual([null, expect.stringContaining(erreur)]);
  });
  it('en jours déclarés : active ou mal écrite, pas de plan (jamais ignorée sans le dire) ; pas active : sans effet', () => {
    for (const p of [ACTIVE, JOURNEE, 'oui']) expect(valider(p, 'declare').erreurs.join()).toContain('choix_jours: pont');
    expect(valider({ active: false }, 'declare').solem).not.toBeNull();
  });
  it("second contrôle dans l'enchaînement : aucune heure si la chaîne touche la plage", () => {
    const jouer = (m: number) => enchainer({ solem: solem(ACTIVE), envois: [{ ...A, durations: { 1: m } }], jours: SEMAINE, depuis: null, toutOuRien: true });
    expect([...jouer(60).startTimes.values()]).toEqual([['09:00']]);
    expect(jouer(61).plan!.refus).toContain('toucherait la plage interdite');
    expect(jouer(61).startTimes.size).toBe(0);
  });
});

describe('« Solem arrose encore dans la plage interdite »', () => {
  const p = (nom: string, plus: Record<string, unknown> = {}) => ({ name: nom, enabled: true, type: 'weekly', days: ['mon'], start_times: ['09:00'], durations: { 1: 30 }, water_budget: 100, ...plus });
  const lire = (capteur: string, programs: unknown[]): Record<string, ProgrammesLus[]> => lireReponseProgrammes([[{ entity_id: capteur, state: 'x', last_updated: '2027-06-13T10:00:00+00:00', attributes: { programs } }]], [capteur]);
  const lus = (nord: unknown[], sud: unknown[] = [p('Haie')]) => ({ ...lire('sensor.nord_programmation', nord), ...lire('sensor.sud_programmation', sud) });
  it('programme réel qui touche la plage, même inconnu du pont : nommé ; budget eau compté', () => {
    expect(alertesPlage(solem(ACTIVE), lus([p('Jour')]))).toEqual([]);
    const a = alertesPlage(solem(ACTIVE), lus([p('Jour', { water_budget: 250 }), p('Ancien', { start_times: ['06:00', '17:59'] })]));
    expect(a).toHaveLength(1);
    expect(a[0]).toContain('Solem arrose encore dans la plage interdite (10:00 → 18:00) : switch.nord_arrosage_active « Jour » à 09:00 ; switch.nord_arrosage_active « Ancien » à 17:59.');
  });
  it('désactivé, sans jour ou à 0 min : rien ; plage pas active : rien', () => {
    expect(alertesPlage(solem(ACTIVE), lus([p('Jour', { enabled: false, start_times: ['12:00'] }), p('X', { days: [], start_times: ['12:00'] }), p('Y', { durations: { 1: 0 }, start_times: ['12:00'] })]))).toEqual([]);
    expect(alertesPlage(solem({ ...ACTIVE, active: false }), null)).toEqual([]);
  });
  it('pas lu, programme introuvable ou durée inconnue : dit, jamais « rien à signaler »', () => {
    const rien = alertesPlage(solem(ACTIVE), null);
    expect(rien[0]).toContain("switch.sud_arrosage_active « Haie » à 12:00 (d'après config/solem.yaml)");
    expect(rien[1]).toContain('pas tous lus');
    expect(alertesPlage(solem(ACTIVE), lus([p('Autre')]))).toEqual([expect.stringContaining('pas tous lus dans Home Assistant (switch.nord_arrosage_active)')]);
    expect(alertesPlage(solem(ACTIVE), lus([p('Jour', { durations: undefined })]))).toEqual([expect.stringContaining('durée inconnue')]);
  });
});
