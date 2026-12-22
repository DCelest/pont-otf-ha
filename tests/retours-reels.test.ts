// Retours du premier passage réel (alertes, vanne sans culture, séries sans tâche, futurs jardins), sur le faux plan.
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { calculerKc, cultureAuKcMax, type PlancheJour, type Zones } from '../src/kc/calcul.ts';
import { semainePrevue, seriesDatees } from '../src/kc/cultures.ts';
import { lireEspeces, type Especes } from '../src/kc/especes.ts';
import { lireMethodes, type TableMethodes } from '../src/kc/methodes.ts';
import { lirePlan, type PlanOtf } from '../src/otf/lecture.ts';
import { creerClient } from '../src/otf/source.ts';
import { construireAlertes } from '../src/publication/alertes.ts';
import { etatAlertes, etatVanne } from '../src/publication/messages.ts';
import { lireEnvironnement } from '../src/publication/sujets.ts';
import { lireYaml } from '../src/zones/commun.ts';

const RACINE = path.join(import.meta.dirname, '..');
const DEV = lireEnvironnement(undefined);
const SERRE = 'valve.exemple_serre_1';
const VIDE = 'valve.exemple_champ_2'; // « Bruyère 4 » : aucune culture
let plan: PlanOtf;
let zones: Zones & { jardins_sans_vanne: string[] };
let especes: Especes;
let methodes: TableMethodes;

beforeAll(async () => {
  plan = await lirePlan(creerClient('faux', {}, RACINE), 2027);
  const yaml = (n: string) => lireYaml(path.join(RACINE, 'config', `${n}.exemple.yaml`)).toJS();
  zones = { ...yaml('zones'), arroser_engrais_verts: true }; // option allumée : la règle de levée des engrais verts est vérifiée ici
  especes = lireEspeces(yaml('especes'), 'especes.exemple.yaml');
  methodes = lireMethodes(yaml('methodes'), 'methodes.exemple.yaml', Object.keys(zones.systemes));
});

const copie = <T>(x: T): T => structuredClone(x);
const calcul = (p: PlanOtf, date: string) => calculerKc(p, zones, especes, methodes, date);
const alertes = (p: PlanOtf, date = '2027-06-15', z = zones) =>
  construireAlertes({ date, messages: [], saison: 2027, plan: p, zones: z, especes, resultat: calculerKc(p, z, especes, methodes, date) });
const etat = (p: PlanOtf, date: string, entite: string) =>
  JSON.parse(etatVanne(DEV, calcul(p, date).vannes.find((v) => v.entite === entite)!, date).charge);
/** La « Salade sans tâche » (série 11) : planches 1 et 2 de « Frêne 1 », semaines prévues 40 à 45. */
const sansTache = (p: PlanOtf) => p.series.find((s) => s.id === 11)!;
const planchesSansTache = (p: PlanOtf, date: string) =>
  calcul(p, date).vannes.find((v) => v.entite === SERRE)!.planches.filter((x) => x.jardin === 'Frêne 1' && x.cultures.length > 0);

describe('Y1 : « à traiter » séparé de « pour information »', () => {
  it('15 juin : 3 lignes à traiter (espèce sans Kc, méthode inconnue, intervention ignorée), le reste en information', () => {
    const a = alertes(plan);
    expect(a.a_traiter).toEqual([
      'Série « Tomate tardive » : intervention à plusieurs systèmes (goutte_planche, aspersion), ignorée.',
      'Série « Salade d\'été » : méthode « Arrosage manuel » absente de methodes.yaml, ignorée.',
      'Espèce « Plante-sans-Kc (fictive) » sans Kc (à ajouter dans especes.yaml) : Kc inconnu.',
    ]);
    expect(a.nombre).toBe(3);
    expect(JSON.parse(etatAlertes(DEV, a)[0]!.charge).nombre).toBe(3);
    expect(a.informations).toContain('Kc pris par analogie (à valider) : Courge → fao-potiron.');
    expect(a.informations).toContain('Aucune culture à arroser ce jour : 1 vanne(s) (valve.exemple_champ_2).');
    expect(a.informations).toContain('Dates prévues (pas de tâche de semis ni de plantation) : 1 série(s) (Salade sans tâche).');
    expect(a.informations).toContain('Kc inconnu : 1 vanne(s) (valve.exemple_champ_1).');
    // 8 planches de tomate tardive sous toile tissée : une seule ligne.
    expect(a.informations).toContain('Paillage « toile_tissee » : aucun facteur sourcé, aucune réduction du Kc : 8 planche(s).');
  });

  it('erreur de lecture et saison : à traiter', () => {
    const a = construireAlertes({ date: '2028-06-15', messages: ['Lecture OTF échouée : essai'], saison: 2027 });
    expect(a.nombre).toBe(2);
    expect(a.informations).toEqual([]);
  });
});

describe('Y2 : vanne sans culture ce jour', () => {
  it('Kc publié 0 (un nombre), situation « aucune_culture », part 0 ; le calcul garde `null`', () => {
    expect(etat(plan, '2027-06-15', VIDE)).toMatchObject({ kc: 0, situation: 'aucune_culture', part_cultivee: 0, surface_cultivee_m2: 0, culture_principale: 'aucune' });
    expect(calcul(plan, '2027-06-15').vannes.find((v) => v.entite === VIDE)!.kc).toBeNull();
  });

  it('vide à cause d\'une série qu\'on ne sait pas dater : Kc inconnu, jamais 0', () => {
    const p = copie(plan);
    delete sansTache(p).bedStartCalculated;
    // En janvier la serre n'a aucune culture datée, mais la série sans date est posée chez elle.
    expect(etat(p, '2027-01-15', SERRE)).toMatchObject({ kc: null, situation: 'kc_inconnu', part_cultivee: null, surface_cultivee_m2: null, culture_principale: null });
    expect(etat(p, '2027-01-15', VIDE)).toMatchObject({ kc: 0, situation: 'aucune_culture' });
  });

  it('jour hors de la saison lue (OTF_SAISON en retard) : Kc inconnu, jamais 0', () => {
    expect(etat(plan, '2028-01-15', VIDE)).toMatchObject({ kc: null, situation: 'kc_inconnu', part_cultivee: null });
  });

  it('série inconnue posée chez la vanne : à traiter, Kc inconnu, jamais 0', () => {
    const p = copie(plan);
    const jardin = p.jardins.find((j) => j.name === 'Bruyère 4')!;
    const planche = p.planches.find((b) => b.plot === jardin.id)!;
    p.emplacements.push({ id: 99200, series: 9999, bed: planche.id, length: 30 });
    expect(etat(p, '2027-06-15', VIDE)).toMatchObject({ kc: null, situation: 'kc_inconnu', part_cultivee: null });
    expect(calcul(p, '2027-06-15').aTraiter).toContain(`${VIDE} : 1 emplacement(s) d'une série inconnue ou d'une autre saison (culture non comptée).`);
  });

  it('emplacement au jardin introuvable : aucune vanne vide n\'est publiée à 0', () => {
    const p = copie(plan);
    p.emplacements.push({ id: 99201, series: 1, bed: 88888, plot: 88888, area: 10 });
    expect(etat(p, '2027-06-15', VIDE)).toMatchObject({ kc: null, situation: 'kc_inconnu' });
    expect(alertes(p).a_traiter.filter((l) => l.includes('introuvable'))).toEqual(['Emplacements au jardin introuvable : 1 (culture non comptée).']);
  });

  it('verger sans kc_fixe ni culture : Kc inconnu, avec sa cause à traiter', () => {
    const z = copie(zones);
    z.vannes.find((v) => v.entite === VIDE)!.type = 'verger';
    const r = calculerKc(plan, z, especes, methodes, '2027-06-15');
    expect(r.vannes.find((v) => v.entite === VIDE)).toMatchObject({ kc: null, aucuneCulture: false });
    expect(r.aTraiter).toContain(`${VIDE} : verger sans « kc_fixe » ni culture, Kc inconnu.`);
  });

  it('seulement de l\'engrais vert sorti du calcul : rien à arroser, 0', () => {
    const z = copie(zones);
    z.vannes.find((v) => v.entite === VIDE)!.jardins_otf = ['Sureau 3'];
    const v = calculerKc(plan, z, especes, methodes, '2027-09-27').vannes.find((x) => x.entite === VIDE)!; // jour 21
    expect(v).toMatchObject({ aucuneCulture: true, partCultivee: 0, engraisVertHorsCalcul: { planches: 4, surfaceM2: 120 } });
  });

  it('série sans aucune mise en culture lisible : à traiter, et pas de 0', () => {
    const p = copie(plan);
    sansTache(p).cultivations = [];
    expect(calcul(p, '2027-01-15').aTraiter.join()).toContain('aucune mise en culture lisible');
    expect(etat(p, '2027-01-15', SERRE)).toMatchObject({ kc: null, situation: 'kc_inconnu' });
  });
});

describe('Z2 : culture au Kc le plus haut', () => {
  const planche = (surfaceM2: number | null, cultures: [string, number | null][], facteurPaillage: number | null = 1) =>
    ({ surfaceM2, facteurPaillage, cultures: cultures.map(([espece, kc]) => ({ espece, kc })) }) as PlancheJour;

  it('le plus grand Kc gagne, même sur une petite surface ; sa surface est toute celle de l\'espèce', () => {
    const planches = [planche(300, [['Courge', 1]]), planche(20, [['Chou', 1.05]]), planche(20, [['Chou', 0.7]])];
    expect(cultureAuKcMax(planches)).toEqual({ culture: 'Chou', kc: 1.05, surfaceM2: 40 });
  });

  it('égalité : la plus grande surface, puis l\'ordre alphabétique', () => {
    expect(cultureAuKcMax([planche(10, [['Ail', 1]]), planche(30, [['Poireau', 1]])])?.culture).toBe('Poireau');
    expect(cultureAuKcMax([planche(10, [['Poireau', 1]]), planche(10, [['Ail', 1]])])?.culture).toBe('Ail');
  });

  it('paillage compris : 1,0 × 0,9 = 0,9 passe derrière 0,95', () => {
    const planches = [planche(50, [['Melon', 1]], 0.9), planche(10, [['Céleri', 0.95]])];
    expect(cultureAuKcMax(planches)).toEqual({ culture: 'Céleri', kc: 0.95, surfaceM2: 10 });
  });

  it('deux cultures sur une planche : la plus haute des deux', () => {
    expect(cultureAuKcMax([planche(30, [['Salade', 0.4], ['Tomate', 0.9]])])).toEqual({ culture: 'Tomate', kc: 0.9, surfaceM2: 30 });
  });

  it('surface inconnue : `null`, jamais 0 ; un Kc inconnu ou aucune culture : rien', () => {
    expect(cultureAuKcMax([planche(null, [['Tomate', 0.9]])])).toEqual({ culture: 'Tomate', kc: 0.9, surfaceM2: null });
    expect(cultureAuKcMax([planche(30, [['Tomate', 0.9]]), planche(5, [['Inconnue', null]])])).toBeNull();
    expect(cultureAuKcMax([])).toBeNull();
  });

  it('faux plan, plein champ, 15 juin : un engrais vert à 1,15 sur 90 m² passe devant la courge, culture principale', () => {
    const e: Especes = { ...especes, parNom: new Map(especes.parNom), kcEngraisVert: 1.15, joursEngraisVert: 999 };
    e.parNom.set('Plante-sans-Kc (fictive)', { kind: 'engrais_vert' });
    const v = calculerKc(plan, zones, e, methodes, '2027-06-15').vannes.find((x) => x.entite === 'valve.exemple_champ_1')!;
    expect(v.culturePrincipale).toBe('Courge');
    expect(v.cultureKcMax).toEqual({ culture: 'Plante-sans-Kc (fictive)', kc: 1.15, surfaceM2: 90 });
  });
});

describe('Y3 : série sans tâche, dates prévues de la série', () => {
  it('semaine + (année − saison) × 100', () => {
    expect(semainePrevue(2027, 40)).toBe('2027-W40');
    expect(semainePrevue(2027, -55)).toBe('2026-W45');
    expect(semainePrevue(2027, 105)).toBe('2028-W05');
    for (const v of [0, 60, 40.5, '40', null, undefined]) expect(semainePrevue(2027, v), String(v)).toBeNull();
  });

  it('présente du lundi de la semaine 40 (4 octobre) au dimanche de la semaine 45 (14 novembre)', () => {
    expect(planchesSansTache(plan, '2027-10-03')).toHaveLength(0);
    expect(planchesSansTache(plan, '2027-10-04')).toHaveLength(2);
    expect(planchesSansTache(plan, '2027-11-14')).toHaveLength(2);
    expect(planchesSansTache(plan, '2027-11-15')).toHaveLength(0);
    // Salade CRIIAM, jour 0 : Kc 0,4 (× aucune bâche).
    expect(planchesSansTache(plan, '2027-10-04')[0]!.kc).toBeCloseTo(0.4, 10);
  });

  it('une tâche réalisée ou prévue prime sur les dates de la série', () => {
    const p = copie(plan);
    p.series.find((s) => s.id === 6)!.bedStartCalculated = 2; // poireau : planté en semaine 20
    const culture = seriesDatees(p).get('6')!.cultures[0]!;
    expect(culture).toMatchObject({ ok: true, datesPrevues: false, dates: { dayZero: '2027-05-17' } });
  });

  it('fin prévue avant le début : ignorée, la culture court', () => {
    const p = copie(plan);
    sansTache(p).bedStopCalculated = 39;
    expect(seriesDatees(p).get('11')!.cultures[0]).toMatchObject({ ok: true, dates: { lastHarvest: null } });
  });

  it('engrais vert sans tâche : 21 jours à partir de la semaine prévue', () => {
    const p = copie(plan);
    p.taches = p.taches.filter((t) => t.series !== 9); // phacélie, semaine 36 (6 septembre)
    const phacelie = (date: string) => calcul(p, date).vannes.find((v) => v.entite === 'valve.exemple_champ_1')!;
    expect(phacelie('2027-09-26').engraisVertHorsCalcul.planches).toBe(0); // jour 20
    expect(phacelie('2027-09-27').engraisVertHorsCalcul.planches).toBe(4); // jour 21
  });
});

describe('Z3 : série sans date de début, fin prévue passée', () => {
  /** La série 11 sans semaine de début, posée aussi sur la vanne vide ; fin prévue : dimanche 14 novembre (semaine 45). */
  const sansDebut = () => {
    const p = copie(plan);
    delete sansTache(p).bedStartCalculated;
    const jardin = p.jardins.find((j) => j.name === 'Bruyère 4')!;
    const planche = p.planches.find((b) => b.plot === jardin.id)!;
    p.emplacements.push({ id: 99300, series: 11, bed: planche.id, length: 30 });
    return p;
  };
  const aTraiter = (p: PlanOtf, date: string) => calcul(p, date).aTraiter.filter((l) => l.includes('Salade sans tâche'));
  const INFO = 'Séries terminées sans date de début (fin prévue passée) : 1 série(s) (Salade sans tâche).';

  it('dernier jour prévu (14 novembre) : encore à traiter, et pas de 0', () => {
    const p = sansDebut();
    expect(aTraiter(p, '2027-11-14')).toHaveLength(1);
    expect(calcul(p, '2027-11-14').informations).not.toContain(INFO);
    expect(etat(p, '2027-11-14', VIDE)).toMatchObject({ kc: null, situation: 'kc_inconnu' });
  });

  it('le lendemain (15 novembre) : en information, et la vanne sans autre culture passe à 0', () => {
    const p = sansDebut();
    expect(aTraiter(p, '2027-11-15')).toHaveLength(0);
    expect(calcul(p, '2027-11-15').informations).toContain(INFO);
    expect(etat(p, '2027-11-15', VIDE)).toMatchObject({ kc: 0, situation: 'aucune_culture', part_cultivee: 0 });
  });

  it('fin inconnue : reste à traiter', () => {
    const p = sansDebut();
    delete sansTache(p).bedStopCalculated;
    expect(aTraiter(p, '2027-12-20')).toHaveLength(1);
    expect(etat(p, '2027-12-20', VIDE)).toMatchObject({ kc: null, situation: 'kc_inconnu' });
  });

  it('une récolte notée après la fin prévue repousse la fin', () => {
    const p = sansDebut();
    (sansTache(p).cultivations as Record<string, unknown>[])[0]!.harvestWeeksExpected = ['2027-W48']; // jusqu'au 5 décembre
    expect(aTraiter(p, '2027-12-05')).toHaveLength(1);
    expect(aTraiter(p, '2027-12-06')).toHaveLength(0);
  });
});

describe('Y4 : futurs jardins sans vanne', () => {
  const sansDeclaration = () => ({ ...zones, jardins_sans_vanne: ['Bruyère 2', 'Bruyère 3'] });
  const orphelines = (a: ReturnType<typeof alertes>) => JSON.parse(etatAlertes(DEV, a)[1]!.charge);

  it('aucune culture posée : information, pas d\'alerte, 0 planche orpheline', () => {
    const a = alertes(plan, '2027-06-15', sansDeclaration());
    expect(a.nombre).toBe(3); // les mêmes 3 lignes que sans futur jardin
    expect(a.informations).toContain('Jardins sans vanne ni culture : Bruyère 1 (16 planches).');
    expect(orphelines(a)).toEqual({ nombre: 0, jardins: [] });
  });

  it('une culture y est posée (même plus tard dans la saison) : alerte, 16 planches orphelines', () => {
    const p = copie(plan);
    const jardin = p.jardins.find((j) => j.name === 'Bruyère 1')!;
    const planche = p.planches.find((b) => b.plot === jardin.id)!;
    p.emplacements.push({ id: 99100, series: 11, bed: planche.id, length: 30 });
    const a = alertes(p, '2027-06-15', sansDeclaration());
    expect(a.nombre).toBe(4);
    expect(a.a_traiter).toContain('Jardin cultivé sans vanne : « Bruyère 1 » (à rattacher dans zones.yaml).');
    expect(orphelines(a)).toMatchObject({ nombre: 16, jardins: [{ jardin: 'Bruyère 1', planches: 16, cultive: true }] });
  });
});
