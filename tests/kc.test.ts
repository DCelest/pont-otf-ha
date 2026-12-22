// Kc du jour par planche et par vanne, sur le faux plan (chiffres vérifiés à la main, voir les commentaires).
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { calculerKc, type Zones } from '../src/kc/calcul.ts';
import { cheminConfig } from '../src/kc/commande.ts';
import { CULTURES_PROJET } from '../src/kc/cultures-projet.ts';
import { seriesDatees } from '../src/kc/cultures.ts';
import { lireEspeces, type Especes } from '../src/kc/especes.ts';
import { lireMethodes, type TableMethodes } from '../src/kc/methodes.ts';
import { lirePlan, type PlanOtf } from '../src/otf/lecture.ts';
import { addDaysToDateKey } from '../src/repris/dates.ts';
import { stageKc } from '../src/repris/kc.ts';
import { referenceCropProblems } from '../src/repris/reference.ts';
import { stageOfDay } from '../src/repris/stage.ts';
import { creerClient } from '../src/otf/source.ts';
import { lireYaml } from '../src/zones/commun.ts';

const RACINE = path.join(import.meta.dirname, '..');
let plan: PlanOtf;
let zones: Zones;
let especes: Especes;
let methodes: TableMethodes;

beforeAll(async () => {
  plan = await lirePlan(creerClient('faux', {}, RACINE), 2027);
  // Option allumée ici : ce fichier vérifie la règle des engrais verts arrosés ; l'option éteinte a son propre test.
  zones = { ...lireYaml(path.join(RACINE, 'config', 'zones.exemple.yaml')).toJS() as Zones, arroser_engrais_verts: true };
  especes = lireEspeces(lireYaml(path.join(RACINE, 'config', 'especes.exemple.yaml')).toJS(), 'especes.exemple.yaml');
  methodes = lireMethodes(lireYaml(path.join(RACINE, 'config', 'methodes.exemple.yaml')).toJS(), 'methodes.exemple.yaml', Object.keys(zones.systemes));
});

const copie = <T>(x: T): T => structuredClone(x);
const vanne = (r: ReturnType<typeof calculerKc>, entite: string) => {
  const v = r.vannes.find((x) => x.entite === entite);
  if (!v) throw new Error(entite);
  return v;
};
const SERRE = 'valve.exemple_serre_1';
const CHAMP = 'valve.exemple_champ_1';

describe('Kc par vanne, faux plan, 15 juin 2027 (3 cas vérifiés à la main)', () => {
  it('cas 1, serre : 16 planches de tomate (0,9 ; × 0,9 sous bâche d\'ensilage pour 8 d\'entre elles), 2 de salade (0,4), une fève sur jardin entier (0,63)', () => {
    const v = vanne(calculerKc(plan, zones, especes, methodes, '2027-06-15'), SERRE);
    // (8 × 22,5 × 0,81 + 8 × 22,5 × 0,9 + 2 × 22,5 × 0,4 + 200 × 0,63) / (18 × 22,5 + 200) = 451,8 / 605
    // (la toile tissée d'« Érable 2 » n'a pas de facteur sourcé : aucune réduction)
    expect(v.kc).toBeCloseTo(451.8 / 605, 10);
    expect(v.surfaceCultiveeM2).toBe(605);
    // 8 jardins × 16 planches × 22,5 m² + 200 m² de jardin entier = 3 080 m²
    expect(v.partCultivee).toBeCloseTo(605 / 3080, 10);
    expect(v.culturePrincipale).toBe('Tomate');
    expect(v.kAbri).toBe(0.8); // à part : n'entre pas dans le Kc
  });

  it('cas 2, culture sur jardin entier : fève FAO-56 au jour 99, développement 9/45 → 0,5 + 0,65 × 0,2 = 0,63', () => {
    const v = vanne(calculerKc(plan, zones, especes, methodes, '2027-06-15'), SERRE);
    const feve = v.planches.find((p) => p.planche === null);
    expect(feve).toMatchObject({ jardin: 'Frêne 2', surfaceM2: 200 });
    expect(feve!.kc).toBeCloseTo(0.63, 10);
  });

  it('cas 3, espèce sans Kc : Kc de la vanne inconnu ; surface connue et part inconnue données à côté', () => {
    const r = calculerKc(plan, zones, especes, methodes, '2027-06-15');
    const v = vanne(r, CHAMP);
    expect(v.kc).toBeNull();
    // carotte 6 × 30 × 1 + poireau 8 × 30 × 0,7 + courge 10 × 30 × (0,5 + 0,5 × 2/30) = 508, sur 720 m²
    expect(v.kcSurfaceConnue).toBeCloseTo(508 / 720, 10);
    expect(v.partInconnue).toBeCloseTo(90 / 810, 10);
    expect(v.partCultivee).toBeCloseTo(810 / 3840, 10);
    expect(v.culturePrincipale).toBe('Courge');
    expect(r.aTraiter.some((s) => s.includes('Plante-sans-Kc') && s.includes('Kc inconnu'))).toBe(true);
  });

  it('verger : Kc fixe de zones.yaml', () => {
    expect(vanne(calculerKc(plan, zones, especes, methodes, '2027-06-15'), 'valve.exemple_verger_1').kc).toBe(0.7);
  });
});

describe('cas pièges', () => {
  it('aucune culture (planches vides) : Kc inconnu, jamais 0 ; part cultivée 0', () => {
    const r = calculerKc(plan, zones, especes, methodes, '2027-01-15');
    const v = vanne(r, SERRE);
    expect(v.kc).toBeNull();
    expect(v.partCultivee).toBe(0);
    expect(v.aucuneCulture).toBe(true);
    expect(r.informations).toContain(`Aucune culture à arroser ce jour : 3 vanne(s) (${SERRE}, ${CHAMP}, valve.exemple_champ_2).`);
  });

  it('planche vide à côté de planches cultivées : non comptée dans le Kc (Q2)', () => {
    const v = vanne(calculerKc(plan, zones, especes, methodes, '2027-06-15'), SERRE);
    expect(v.planches.filter((p) => p.cultures.length === 0).every((p) => p.kc === null)).toBe(true);
    expect(v.kc).toBeCloseTo(451.8 / 605, 10); // les planches vides ne baissent pas le Kc
  });

  it('changement de stade : tomate plantée le 5 avril, Kc 0,2 jusqu\'au 19 avril, 0,6 dès le 20 (J15), × 0,9 (bâche)', () => {
    const kcPlanche = (date: string) =>
      vanne(calculerKc(plan, zones, especes, methodes, date), SERRE).planches.find((p) => p.jardin === 'Érable 1' && p.planche === '1')!.kc;
    expect(kcPlanche('2027-04-19')).toBeCloseTo(0.18, 10);
    expect(kcPlanche('2027-04-20')).toBeCloseTo(0.54, 10);
  });

  it('deux cultures le même jour sur une planche : le plus grand Kc, signalé', () => {
    const p = copie(plan);
    // La salade d'été (série 4) avancée en semaine 15 : elle chevauche la salade de printemps (série 3).
    const tache = p.taches.find((t) => t.series === 4 && t.action === 2)!;
    tache.plannedWeek = '2027-W15';
    const r = calculerKc(p, zones, especes, methodes, '2027-04-20');
    const planche = vanne(r, SERRE).planches.find((x) => x.jardin === 'Érable 3' && x.planche === '3')!;
    expect(planche.cultures).toHaveLength(2);
    // printemps : J43 (plantée le 8 mars) → 0,7 ; été : J8 (plantée le 12 avril) → 0,4. Le plus grand : 0,7.
    expect(planche.cultures.map((c) => c.kc).sort()).toEqual([0.4, 0.7]);
    expect(planche.kc).toBe(0.7);
    expect(r.informations.some((s) => s.startsWith('Plusieurs cultures le même jour'))).toBe(true);
  });

  it('deux cultures dont une sans Kc sur une planche : Kc de la planche inconnu', () => {
    const p = copie(plan);
    // La culture sans Kc (série 8) posée aussi sur la planche 1 de « Sureau 1 » (carotte).
    const planche = p.planches.find((b) => b.plot === 9 && b.name === '1')!;
    p.emplacements.push({ id: 99001, series: 8, bed: planche.id, length: 30 });
    const v = vanne(calculerKc(p, zones, especes, methodes, '2027-06-15'), CHAMP);
    expect(v.planches.find((x) => x.jardin === 'Sureau 1' && x.planche === '1')!.kc).toBeNull();
  });

  // La phacélie (faux plan) est semée sur les 4 planches de « Sureau 3 » ; jour 0 = lundi de la semaine de semis.
  const jourZero = () => [...seriesDatees(plan).values()].flatMap((serie) => serie.cultures)
    .flatMap((c) => (c.ok && c.dates.plantName === 'Phacélie' ? [c.dates.dayZero] : []))[0]!;
  const sureau3 = (r: ReturnType<typeof calculerKc>) =>
    vanne(r, CHAMP).planches.filter((x) => x.jardin === 'Sureau 3' && (x.cultures.length > 0 || x.engraisVertHorsCalcul));

  it.each([0, 20])('engrais vert, jour %i après semis : Kc 0,7 (coefficient de ferme), planche comptée', (j) => {
    const r = calculerKc(plan, zones, especes, methodes, addDaysToDateKey(jourZero(), j));
    expect(sureau3(r)).toHaveLength(4);
    expect(sureau3(r).every((x) => x.kc === 0.7 && !x.engraisVertHorsCalcul)).toBe(true);
    expect(vanne(r, CHAMP).engraisVertHorsCalcul).toEqual({ planches: 0, surfaceM2: 0 });
  });

  it.each([21, 22])('engrais vert, jour %i : planches hors calcul comme des planches vides, comptées à part', (j) => {
    const date = addDaysToDateKey(jourZero(), j);
    const r = calculerKc(plan, zones, especes, methodes, date);
    const sorties = sureau3(r);
    expect(sorties).toHaveLength(4);
    expect(sorties.every((x) => x.engraisVertHorsCalcul && x.kc === null && x.cultures.length === 0 && x.systeme === null)).toBe(true);
    const v = vanne(r, CHAMP);
    expect(v.engraisVertHorsCalcul).toEqual({ planches: 4, surfaceM2: 120 }); // 4 × 30 m²
    // Même résultat que si la phacélie n'était pas au plan.
    const sans = copie(plan);
    sans.series = sans.series.filter((x) => x.id !== 9); // série « Phacélie d'automne »
    const temoin = vanne(calculerKc(sans, zones, especes, methodes, date), CHAMP);
    expect(temoin.engraisVertHorsCalcul.planches).toBe(0);
    expect(v.kc).toBe(temoin.kc);
    expect(v.kcSurfaceConnue).toBe(temoin.kcSurfaceConnue);
    expect(v.surfaceCultiveeM2).toBe(temoin.surfaceCultiveeM2);
    expect(v.partCultivee).toBe(temoin.partCultivee);
    expect(r.informations).toContain('Engrais vert hors calcul : 1 vanne(s), 4 planche(s).');
  });

  it.each([0, 20])('option « arroser les engrais verts » éteinte ou absente, jour %i : planches hors calcul dès le semis, sans alerte même sans coefficient', (j) => {
    for (const choix of [false, undefined]) {
      const r = calculerKc(plan, { ...zones, arroser_engrais_verts: choix } as Zones, { ...especes, kcEngraisVert: null }, methodes, addDaysToDateKey(jourZero(), j));
      expect(sureau3(r)).toHaveLength(4);
      expect(sureau3(r).every((x) => x.engraisVertHorsCalcul && x.kc === null)).toBe(true);
      expect(vanne(r, CHAMP).engraisVertHorsCalcul).toEqual({ planches: 4, surfaceM2: 120 }); // 4 × 30 m²
      expect(vanne(r, CHAMP).kc).not.toBeNull();
      expect(r.aTraiter.some((x) => x.includes('Phacélie'))).toBe(false);
      expect(r.informations).toContain('Engrais vert hors calcul : 1 vanne(s), 4 planche(s) (option « arroser les engrais verts » éteinte).');
    }
  });

  it('engrais vert sorti avec une autre culture sur la même planche : la planche reste comptée avec l\'autre culture', () => {
    const p = copie(plan);
    const planche = p.planches.find((b) => p.jardins.find((j) => j.id === b.plot)!.name === 'Sureau 3' && b.name === '1')!;
    p.emplacements.push({ id: 99002, series: 6, bed: planche.id, length: 30 }); // poireau d'automne
    const v = vanne(calculerKc(p, zones, especes, methodes, addDaysToDateKey(jourZero(), 21)), CHAMP);
    const mixte = v.planches.find((x) => x.jardin === 'Sureau 3' && x.planche === '1')!;
    expect(mixte.cultures.map((c) => c.espece)).toEqual(['Poireau']);
    expect(mixte.kc).toBeCloseTo(0.7, 10); // poireau CRIIAM, reprise → récolte
    expect(mixte.engraisVertHorsCalcul).toBe(false);
    expect(v.engraisVertHorsCalcul).toEqual({ planches: 3, surfaceM2: 90 });
  });

  it('planche d\'engrais vert sortie de surface inconnue : surface comptée à part inconnue, jamais 0', () => {
    const p = copie(plan);
    const planche = p.planches.find((b) => p.jardins.find((j) => j.id === b.plot)!.name === 'Sureau 3' && b.name === '1')!;
    planche.area = null;
    planche.length = null;
    const v = vanne(calculerKc(p, zones, especes, methodes, addDaysToDateKey(jourZero(), 21)), CHAMP);
    expect(v.engraisVertHorsCalcul).toEqual({ planches: 4, surfaceM2: null });
  });

  it('engrais vert : Kc inconnu si l\'un des deux coefficients est null', () => {
    for (const incomplet of [{ kcEngraisVert: null }, { joursEngraisVert: null }]) {
      const r = calculerKc(plan, zones, { ...especes, ...incomplet }, methodes, jourZero());
      expect(sureau3(r)).toHaveLength(4);
      expect(sureau3(r).every((x) => x.kc === null)).toBe(true);
      expect(r.aTraiter.some((x) => x.includes('Engrais vert « Phacélie »'))).toBe(true);
    }
  });

  it('surface de planche inconnue : Kc de la vanne et part cultivée inconnus', () => {
    const p = copie(plan);
    const b = p.planches.find((x) => x.plot === 1 && x.name === '1')!;
    b.area = null;
    b.length = null;
    const v = vanne(calculerKc(p, zones, especes, methodes, '2027-06-15'), SERRE);
    expect(v.kc).toBeNull();
    expect(v.partCultivee).toBeNull();
  });

  it('série sans semis ni plantation ni date prévue : ignorée et signalée', () => {
    const p = copie(plan);
    delete p.series.find((s) => s.id === 6)!.bedStartCalculated;
    p.taches = p.taches.filter((t) => !(t.series === 6 && (t.action === 1 || t.action === 2)));
    const r = calculerKc(p, zones, especes, methodes, '2027-06-15');
    expect(r.aTraiter.some((s) => s.includes('Poireau d\'automne') && s.includes('ignorée'))).toBe(true);
  });
});

describe('basilic et persil (Pereira et al. 2021, tableau 9)', () => {
  // Trapèze : 0,7 jusqu'au jour 25, montée jusqu'au jour 65, plein jusqu'au jour 110, descente jusqu'au jour 125.
  const kcAu = (id: string, jour: number) => {
    const crop = CULTURES_PROJET.find((c) => c.id === id)!;
    const dates = {
      seriesId: 's', seriesName: 's', cultivationId: 'c', plantId: 'p', plantName: 'p', implantationKind: 'planting' as const,
      dayZero: '2027-05-03', presenceStart: '2027-05-03', firstHarvest: null, lastHarvest: null, midHarvest: null,
    };
    const date = addDaysToDateKey('2027-05-03', jour);
    const st = stageOfDay({ crop, dates, declarations: [], bedId: 'b', date });
    if (st.status !== 'staged') throw new Error(st.status);
    return stageKc(crop, st.position, [], date)!.kc;
  };

  // Jours 0 (départ), 45 (mi-montée), 80 (pleine saison), 130 (fin).
  it.each([
    ['pereira-basilic-recolte-unique', [0.7, 0.85, 1.0, 0.95]],
    ['pereira-basilic-recoltes-multiples', [0.7, 0.85, 1.0, 0.5]],
    ['pereira-persil', [0.7, 0.85, 1.0, 0.9]],
  ])('%s', (id, attendus) => {
    [0, 45, 80, 130].forEach((jour, i) => expect(kcAu(id, jour)).toBeCloseTo(attendus[i]!, 10));
  });

  it('milieu de descente, jour 117 : 1,0 − 0,5 × 7/15 pour les récoltes multiples', () => {
    expect(kcAu('pereira-basilic-recoltes-multiples', 117)).toBeCloseTo(1 - (0.5 * 7) / 15, 10);
  });

  it('les trois références sont utilisables et rattachables dans especes.yaml', () => {
    expect(CULTURES_PROJET.flatMap((c) => referenceCropProblems(c))).toEqual([]);
    const e = lireEspeces({ especes: { Basilic: 'pereira-basilic-recoltes-multiples', Persil: 'pereira-persil' } }, 'f');
    expect(e.parNom.size).toBe(2);
  });
});

describe('fichiers de config', () => {
  it('faux plan : toujours les modèles suivis, jamais les vrais fichiers', () => {
    expect(cheminConfig(RACINE, undefined, 'zones', 'faux')).toBe(path.join(RACINE, 'config', 'zones.exemple.yaml'));
    expect(cheminConfig(RACINE, undefined, 'especes', 'faux')).toBe(path.join(RACINE, 'config', 'especes.exemple.yaml'));
  });

  it('vrai plan : le vrai fichier s\'il existe, sinon le modèle ; l\'option prime toujours', () => {
    const dossier = mkdtempSync(path.join(tmpdir(), 'pont-kc-'));
    mkdirSync(path.join(dossier, 'config'));
    expect(cheminConfig(dossier, undefined, 'especes', 'vrai')).toBe(path.join(dossier, 'config', 'especes.exemple.yaml'));
    writeFileSync(path.join(dossier, 'config', 'especes.yaml'), 'especes: {}', 'utf8');
    expect(cheminConfig(dossier, undefined, 'especes', 'vrai')).toBe(path.join(dossier, 'config', 'especes.yaml'));
    expect(cheminConfig(dossier, undefined, 'especes', 'faux')).toBe(path.join(dossier, 'config', 'especes.exemple.yaml'));
    expect(cheminConfig(dossier, 'autre.yaml', 'especes', 'faux')).toBe(path.join(dossier, 'autre.yaml'));
  });

  it('especes.yaml : référence inconnue refusée, kc_engrais_vert hors bornes refusé', () => {
    expect(() => lireEspeces({ especes: { Tomate: 'inconnue' } }, 'f')).toThrow(/culture de référence inconnue/);
    expect(() => lireEspeces({ kc_engrais_vert: 0, especes: {} }, 'f')).not.toThrow();
    expect(() => lireEspeces({ kc_engrais_vert: 2, especes: {} }, 'f')).toThrow(/entre 0 et 1.3/);
    expect(() => lireEspeces({ jours_engrais_vert: 2.5, especes: {} }, 'f')).toThrow(/nombre entier de jours/);
    expect(especes).toMatchObject({ kcEngraisVert: 0.7, joursEngraisVert: 21 });
  });
});
