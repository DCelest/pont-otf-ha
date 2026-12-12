// Kc du jour par planche et par vanne, sur le faux plan (chiffres vérifiés à la main, voir les commentaires).
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { calculerKc, type Zones } from '../src/kc/calcul.ts';
import { cheminConfig } from '../src/kc/commande.ts';
import { lireEspeces, type Especes } from '../src/kc/especes.ts';
import { lireMethodes, type TableMethodes } from '../src/kc/methodes.ts';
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
    expect(r.signalements.some((s) => s.includes('Plante-sans-Kc') && s.includes('Kc inconnu'))).toBe(true);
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
    expect(r.signalements).toContain(`${SERRE} : aucune culture ce jour, Kc inconnu.`);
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
    expect(r.signalements.some((s) => s.includes('plusieurs cultures le même jour'))).toBe(true);
  });

  it('deux cultures dont une sans Kc sur une planche : Kc de la planche inconnu', () => {
    const p = copie(plan);
    // La culture sans Kc (série 8) posée aussi sur la planche 1 de « Sureau 1 » (carotte).
    const planche = p.planches.find((b) => b.plot === 9 && b.name === '1')!;
    p.emplacements.push({ id: 99001, series: 8, bed: planche.id, length: 30 });
    const v = vanne(calculerKc(p, zones, especes, methodes, '2027-06-15'), CHAMP);
    expect(v.planches.find((x) => x.jardin === 'Sureau 1' && x.planche === '1')!.kc).toBeNull();
  });

  it('engrais vert : Kc inconnu tant que kc_engrais_vert est null ; sinon le coefficient de ferme', () => {
    const r = calculerKc(plan, zones, especes, methodes, '2027-10-01');
    const sureau3 = vanne(r, CHAMP).planches.filter((x) => x.jardin === 'Sureau 3' && x.cultures.length > 0);
    expect(sureau3).toHaveLength(4);
    expect(sureau3.every((x) => x.kc === null)).toBe(true);
    expect(r.signalements.some((s) => s.includes('Engrais vert « Phacélie »'))).toBe(true);
    const avec = calculerKc(plan, zones, { ...especes, kcEngraisVert: 0.5 }, methodes, '2027-10-01');
    expect(vanne(avec, CHAMP).planches.find((x) => x.jardin === 'Sureau 3' && x.planche === '1')!.kc).toBe(0.5);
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

  it('série sans semis ni plantation : ignorée et signalée', () => {
    const p = copie(plan);
    p.taches = p.taches.filter((t) => !(t.series === 6 && (t.action === 1 || t.action === 2)));
    const r = calculerKc(p, zones, especes, methodes, '2027-06-15');
    expect(r.signalements.some((s) => s.includes('Poireau d\'automne') && s.includes('ignorée'))).toBe(true);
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
  });
});
