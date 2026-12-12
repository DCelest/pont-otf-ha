// Paillage par planche et système du jour, d'après les interventions de la série (docs/PROPOSITION-SYSTEMES.md).
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { calculerKc, type Zones } from '../src/kc/calcul.ts';
import { lireEspeces, type Especes } from '../src/kc/especes.ts';
import { dateIntervention, lireMethodes, type TableMethodes } from '../src/kc/methodes.ts';
import { lirePlan, type PlanOtf } from '../src/otf/lecture.ts';
import { creerClient } from '../src/otf/source.ts';
import { lireYaml } from '../src/zones/commun.ts';

const RACINE = path.join(import.meta.dirname, '..');
let plan: PlanOtf;
let zones: Zones;
let especes: Especes;
let methodes: TableMethodes;

beforeAll(async () => {
  plan = await lirePlan(creerClient('faux', {}, RACINE), 2027);
  zones = lireYaml(path.join(RACINE, 'config', 'zones.exemple.yaml')).toJS() as Zones;
  especes = lireEspeces(lireYaml(path.join(RACINE, 'config', 'especes.exemple.yaml')).toJS(), 'e');
  methodes = lireMethodes(lireYaml(path.join(RACINE, 'config', 'methodes.exemple.yaml')).toJS(), 'm', Object.keys(zones.systemes));
});

const copie = <T>(x: T): T => structuredClone(x);
const SERRE = 'valve.exemple_serre_1';
const CHAMP = 'valve.exemple_champ_1';
function planche(p: PlanOtf, z: Zones, date: string, entite: string, jardin: string, nom: string | null) {
  const r = calculerKc(p, z, especes, methodes, date);
  const v = r.vannes.find((x) => x.entite === entite)!;
  return { r, v, p: v.planches.find((x) => x.jardin === jardin && x.planche === nom)! };
}

describe('paillage par planche (facteur seulement s\'il est sourcé)', () => {
  it('bâche d\'ensilage = plastique : Kc × 0,9 (FAO-56 chap. 10, plus petite baisse de 10 à 30 %)', () => {
    const { p } = planche(plan, zones, '2027-06-15', SERRE, 'Érable 1', '1');
    expect(p).toMatchObject({ paillage: 'plastique', facteurPaillage: 0.9 });
    expect(p.kc).toBeCloseTo(0.81, 10);
  });

  it('toile tissée : aucun facteur sourcé, aucune réduction, signalé', () => {
    const { p, r } = planche(plan, zones, '2027-06-15', SERRE, 'Érable 2', '1');
    expect(p).toMatchObject({ paillage: 'toile_tissee', facteurPaillage: null, kc: 0.9 });
    expect(r.signalements.some((s) => s.startsWith('Paillage « toile_tissee » : aucun facteur sourcé'))).toBe(true);
  });

  it('paille (organique) : aucun facteur unique, aucune réduction ; retirée le lundi de la semaine 14 (5 avril)', () => {
    const avant = planche(plan, zones, '2027-03-20', SERRE, 'Érable 3', '1').p;
    expect(avant).toMatchObject({ paillage: 'organique', facteurPaillage: null, kc: 0.4 });
    const apres = planche(plan, zones, '2027-04-05', SERRE, 'Érable 3', '1').p;
    expect(apres).toMatchObject({ paillage: null, facteurPaillage: 1 });
  });

  it('exception de zones.yaml prioritaire : paillage: false sur une planche bâchée dans OTF', () => {
    const z = copie(zones);
    z.vannes[0]!.exceptions = [{ jardin: 'Érable 1', planche: '1', paillage: false }];
    const { p } = planche(plan, z, '2027-06-15', SERRE, 'Érable 1', '1');
    expect(p).toMatchObject({ paillage: null, kc: 0.9 });
  });

  it('deux séries paillées sur une planche : paillage le plus récent, signalé', () => {
    const p = copie(plan);
    p.taches.find((t) => t.series === 4 && t.action === 2)!.plannedWeek = '2027-W15'; // chevauchement
    p.taches = p.taches.filter((t) => !(t.series === 3 && Array.isArray(t.methods) && (t.methods as number[]).includes(9))); // pas de retrait
    p.taches.push({ id: 9003, action: 6, series: 4, plannedWeek: '2027-W16', doneWeek: null, status: 'todo', methods: [7] });
    const { p: pl, r } = planche(p, zones, '2027-04-20', SERRE, 'Érable 3', '3');
    // paille posée le 8 mars (série 3), bâche le 19 avril (série 4) : la bâche, plus récente. Kc max 0,7 × 0,9.
    expect(pl).toMatchObject({ paillage: 'plastique', facteurPaillage: 0.9 });
    expect(pl.kc).toBeCloseTo(0.63, 10);
    expect(r.signalements.some((x) => x.includes('plusieurs séries paillées sur une planche'))).toBe(true);
  });

  it('paillage_plastique de zones.yaml est bien le facteur appliqué', () => {
    const z = copie(zones);
    z.coefficients.paillage_plastique = 0.8;
    expect(planche(plan, z, '2027-06-15', SERRE, 'Érable 1', '1').p.kc).toBeCloseTo(0.72, 10);
  });
});

describe('système du jour', () => {
  it('reprise : aspersion du 5 au 11 avril, puis goutte-à-goutte dès le 12 (7 jours)', () => {
    expect(planche(plan, zones, '2027-04-11', SERRE, 'Érable 1', '2').p).toMatchObject({ systeme: 'aspersion', origineSysteme: 'reprise' });
    expect(planche(plan, zones, '2027-04-12', SERRE, 'Érable 1', '2').p).toMatchObject({ systeme: 'goutte_planche', origineSysteme: 'serie' });
  });

  it('intervention à deux systèmes : ignorée, signalée, système de la vanne', () => {
    const { p, r } = planche(plan, zones, '2027-06-15', SERRE, 'Érable 2', '1');
    expect(p).toMatchObject({ systeme: 'pendulaire', origineSysteme: 'vanne' });
    expect(r.signalements).toContain('Série « Tomate tardive » : intervention à plusieurs systèmes (goutte_planche, aspersion), ignorée.');
  });

  it('méthode absente de la table : ignorée et signalée', () => {
    const { p, r } = planche(plan, zones, '2027-06-15', SERRE, 'Érable 3', '3');
    expect(p.origineSysteme).toBe('vanne');
    expect(r.signalements).toContain('Série « Salade d\'été » : méthode « Arrosage manuel » absente de methodes.yaml, ignorée.');
  });

  it('date prévue : micro-aspersion à partir du 26 avril (semée le 19) ; avant, le système de la vanne', () => {
    expect(planche(plan, zones, '2027-04-25', CHAMP, 'Sureau 1', '1').p).toMatchObject({ systeme: 'aspersion', origineSysteme: 'vanne' });
    expect(planche(plan, zones, '2027-04-26', CHAMP, 'Sureau 1', '1').p).toMatchObject({ systeme: 'micro_aspersion', origineSysteme: 'serie' });
  });

  it('rien de noté sur la série : exception de planche de zones.yaml, sinon système de la vanne', () => {
    const p = copie(plan);
    p.taches = p.taches.filter((t) => !(t.series === 5 && Array.isArray(t.methods)));
    expect(planche(p, zones, '2027-06-15', CHAMP, 'Sureau 1', '5').p).toMatchObject({ systeme: 'micro_aspersion', origineSysteme: 'exception' });
    expect(planche(p, zones, '2027-06-15', CHAMP, 'Sureau 1', '1').p).toMatchObject({ systeme: 'aspersion', origineSysteme: 'vanne' });
  });

  it('vanne (Q3) : système de la plus grande surface cultivée, écart publié, « en reprise »', () => {
    const r = calculerKc(plan, zones, especes, methodes, '2027-06-15');
    const v = r.vannes.find((x) => x.entite === CHAMP)!;
    // poireau en reprise 240 + courge 300 + culture sans Kc 90 = 630 m² d'aspersion ; carotte 180 m² de micro-aspersion
    expect(v.systemes).toEqual({ aspersion: 630, micro_aspersion: 180 });
    expect(v.systeme).toBe('aspersion');
    expect(v.enReprise).toBe(true);
    const apres = calculerKc(plan, zones, especes, methodes, '2027-06-17').vannes.find((x) => x.entite === CHAMP)!;
    expect(apres.enReprise).toBe(false); // reprise du 10 au 16 juin
  });

  it('deux séries le même jour sur une planche, systèmes différents : intervention la plus récente, signalé', () => {
    const p = copie(plan);
    p.taches.find((t) => t.series === 4 && t.action === 2)!.plannedWeek = '2027-W15'; // chevauchement
    p.taches.push({ id: 9001, action: 5, series: 3, plannedWeek: '2027-W10', doneWeek: '2027-W10', status: 'done', methods: [1] });
    p.taches.push({ id: 9002, action: 5, series: 4, plannedWeek: '2027-W15', doneWeek: null, status: 'todo', methods: [2] });
    const { p: pl, r } = planche(p, zones, '2027-04-20', SERRE, 'Érable 3', '3');
    expect(pl).toMatchObject({ systeme: 'aspersion', origineSysteme: 'serie' });
    expect(r.signalements.some((s) => s.includes('séries à systèmes différents sur une planche'))).toBe(true);
  });

  it('méthodes données en objets { id } : acceptées (forme à confirmer à la première lecture réelle)', () => {
    const p = copie(plan);
    for (const t of p.taches) if (Array.isArray(t.methods)) t.methods = (t.methods as number[]).map((id) => ({ id }));
    expect(planche(p, zones, '2027-04-12', SERRE, 'Érable 1', '2').p.systeme).toBe('goutte_planche');
  });
});

describe('table des méthodes et dates', () => {
  it('date : réalisée, sinon prévue, sinon lundi de la semaine réalisée, sinon lundi de la semaine prévue', () => {
    expect(dateIntervention({ doneDate: '2027-04-07', plannedDate: '2027-04-01', doneWeek: '2027-W10', status: 'done' })).toBe('2027-04-07');
    expect(dateIntervention({ doneDate: null, plannedDate: '2027-04-01T00:00:00+02:00', plannedWeek: '2027-W10' })).toBe('2027-04-01');
    expect(dateIntervention({ doneWeek: '2027-W14', plannedWeek: '2027-W10', status: 'done' })).toBe('2027-04-05');
    expect(dateIntervention({ doneWeek: '2027-W14', plannedWeek: '2027-W10', status: 'todo' })).toBe('2027-03-08');
    expect(dateIntervention({})).toBeNull();
  });

  it('système absent de zones.yaml ou type de paillage inconnu : refusé', () => {
    expect(() => lireMethodes({ irrigation: { X: 'arrosoir' } }, 'm', ['aspersion'])).toThrow(/système inconnu/);
    expect(() => lireMethodes({ paillage: { X: 'carton' } }, 'm', [])).toThrow(/type inconnu/);
    expect(() => lireMethodes({ reprise: { X: { systeme: 'aspersion' } } }, 'm', ['aspersion'])).toThrow(/jours/);
  });
});
