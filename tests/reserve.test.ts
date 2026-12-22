// 0.16.0 : la réserve d'eau du sol, vanne par vanne. Valeurs calculées à la main ; données inventées.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parse, parseDocument } from 'yaml';
import { chargerPlan } from '../src/otf/charger.ts';
import { lireOuSol, type Ou } from '../src/page/champs-vannes.ts';
import { casesDe, garder, lireService, verifier } from '../src/page/modifier.ts';
import { creerPage } from '../src/page/serveur.ts';
import { lireActuelle, versions } from '../src/reglages/depot.ts';
import { migrer } from '../src/reglages/migration.ts';
import { calculerBilanSol, jeuDuSol } from '../src/sol/calcul.ts';
import { validerSol, type ConfigSol } from '../src/sol/config.ts';
import { messagesBilan } from '../src/sol/messages.ts';
import { lireEnvironnement } from '../src/publication/sujets.ts';
import { eauSaxtonRawls, erreursDuSol, reserveDeVanne, reservePrudente, TEXTURES, type SolVanne } from '../src/sol/reserve.ts';

const RACINE = path.join(import.meta.dirname, '..');
const COMMUN = { reserve_utile_mm: { jardin: 80, verger: 160 } };
const VIDE = { reserve_utile_mm: { jardin: null, verger: null } };
const ru = (sol: SolVanne) => reserveDeVanne(COMMUN, { type: 'plein_champ', sol });
const LIMON = { argile_pct: 20, limon_pct: 40, sable_pct: 40, matiere_organique_pct: 2.5 };

describe('calculs', () => {
  it('au toucher : limon (0,13 à 0,18), 40 cm → milieu 0,155 × 400 = 62 mm ; 20 % de cailloux → 49,6 mm', () => {
    expect(ru({ texture: 'limon', profondeur_cm: 40 })).toMatchObject({ ru_mm: expect.closeTo(62, 10), origine: 'texture', source: 'texture : limon équilibré (terre franche), 40 cm de racines ; milieu de 52 à 72 mm (FAO-56)' });
    const c = ru({ texture: 'limon', profondeur_cm: 40, cailloux_pct: 20 });
    expect(c.ru_mm).toBeCloseTo(49.6, 10);
    expect(c.source).toContain('20 % de cailloux ; milieu de 42 à 58 mm');
  });
  it('tableau 19 de FAO-56, recopié', () => {
    expect(Object.values(TEXTURES).map((t) => [t.bas, t.haut])).toEqual([[0.05, 0.11], [0.06, 0.12], [0.11, 0.15], [0.13, 0.18], [0.13, 0.19], [0.16, 0.2], [0.13, 0.18], [0.13, 0.19], [0.12, 0.2]]);
  });
  it('analyse : sable 40, argile 20, MO 2,5 → 13,70 % et 27,96 % d’eau (à la main), 40 cm → 57,0 mm ; dans la fourchette FAO du limon', () => {
    const e = eauSaxtonRawls(0.4, 0.2, 2.5);
    expect(e.fletrissement).toBeCloseTo(0.13702, 4);
    expect(e.capacite).toBeCloseTo(0.27961, 4);
    const r = ru({ analyse: LIMON, profondeur_cm: 40 });
    expect(r.ru_mm).toBeCloseTo(57.04, 1);
    expect(r.ru_mm).toBeGreaterThan(52);
    expect(r.ru_mm).toBeLessThan(72);
    expect(r.source).toContain('Saxton et Rawls 2006');
    expect(ru({ analyse: LIMON, profondeur_cm: 40, cailloux_pct: 50 }).ru_mm).toBeCloseTo(r.ru_mm / 2, 10);
  });
  it('somme arrondie par le laboratoire (98 %) : ramenée à 100', () => {
    const a = ru({ analyse: { ...LIMON, argile_pct: 19.6, limon_pct: 39.2, sable_pct: 39.2 }, profondeur_cm: 40 });
    expect(a.ru_mm).toBeCloseTo(ru({ analyse: LIMON, profondeur_cm: 40 }).ru_mm, 10);
  });
  it('en mm : tel quel ; rien : le réglage commun, sinon la valeur prudente (0,11 × 400 = 44, × 800 = 88), toujours dite', () => {
    expect(ru({ reserve_utile_mm: 73 })).toEqual({ ru_mm: 73, source: 'réserve donnée en mm', origine: 'mm' });
    expect(reserveDeVanne(COMMUN, { type: 'serre' })).toEqual({ ru_mm: 80, source: 'réglage commun des jardins', origine: 'commun' });
    expect(reserveDeVanne(COMMUN, { type: 'verger', sol: null }).ru_mm).toBe(160);
    expect([reservePrudente('serre'), reservePrudente('verger')]).toEqual([expect.closeTo(44, 10), expect.closeTo(88, 10)]);
    expect(reserveDeVanne(VIDE, { type: 'plein_champ' })).toMatchObject({ ru_mm: expect.closeTo(44, 10), origine: 'prudent', source: expect.stringContaining('valeur prudente') });
  });
  it.each<[string, unknown, string]>([
    ['deux façons', { texture: 'limon', reserve_utile_mm: 80 }, 'une seule'], ['aucune', { profondeur_cm: 40 }, 'une seule'], ['texte', 'limon', 's’écrit'],
    ['texture inconnue', { texture: 'terreau', profondeur_cm: 40 }, 'texture inconnue'], ['mot de JavaScript', { texture: 'constructor', profondeur_cm: 40 }, 'texture inconnue'],
    ['sans profondeur', { texture: 'limon' }, 'profondeur'], ['profondeur en mètres', { texture: 'limon', profondeur_cm: 0.4 }, 'de 10 à 200'],
    ['analyse en g/kg', { analyse: { argile_pct: 200, limon_pct: 400, sable_pct: 400, matiere_organique_pct: 2.5 }, profondeur_cm: 40 }, 'Diviser chaque nombre par 10'],
    ['somme de 80 %', { analyse: { ...LIMON, limon_pct: 20 }, profondeur_cm: 40 }, 'font 80 %'], ['matière organique absente', { analyse: { argile_pct: 20, limon_pct: 40, sable_pct: 40 }, profondeur_cm: 40 }, 'matière organique'],
    ['argile au-delà de la limite', { analyse: { argile_pct: 70, limon_pct: 20, sable_pct: 10, matiere_organique_pct: 2 }, profondeur_cm: 40 }, 'de 0 à 60'],
    ['mm hors bornes', { reserve_utile_mm: 0 }, 'de 5 à 500'], ['mm avec cailloux', { reserve_utile_mm: 80, cailloux_pct: 10 }, 'compte déjà'],
    ['réserve calculée trop petite', { texture: 'sable', profondeur_cm: 10, cailloux_pct: 50 }, 'sort de 5 à 500'], ['faute de frappe', { texture: 'limon', profondeur_cm: 40, caillou: 3 }, 'mot inconnu'],
  ])('refusé, jamais deviné : %s', (_n, sol, dit) => {
    expect(erreursDuSol(sol).join(' ')).toContain(dit);
    expect(() => reserveDeVanne(COMMUN, { type: 'serre', sol: sol as SolVanne })).toThrow();
  });
  it('sol.yaml : réserve vide permise, absente ou fausse refusée', () => {
    const y = { reserve_utile_mm: { jardin: null, verger: 160 }, part_facile: 0.5, cible_part_raw: 0.5, ouverture_max_min: 240 };
    expect(validerSol(y).sol!.reserve_utile_mm).toEqual({ jardin: null, verger: 160 });
    expect(validerSol({ ...y, reserve_utile_mm: { verger: 160 } }).sol).toBeNull();
    expect(validerSol({ ...y, reserve_utile_mm: { jardin: 0, verger: 160 } }).sol).toBeNull();
  });
});

describe('dans le bilan', () => {
  it('chaque vanne a sa réserve : le manque ne dépasse pas la petite ; source publiée', () => {
    const SOL: ConfigSol = { ...COMMUN, part_facile: 0.5, cible_part_raw: 0.5, ouverture_max_min: 240, indisponible_max_min: 120, debut_suivi: null };
    const v = { type: 'plein_champ' as const, kc: 1, k_abri: 1, aucune_culture: false, systeme: 'x', intensite_mm_h: 10, arrosages: { connus: true, raison: null, ouvertures: [] } };
    const journal = (date: string) => ({ date, lu_le: '', meteo: { et0_mm: 5, pluie_mm: 0, source: 'faux' }, historique: { source: 'faux', statut: 'lu' }, vannes: { 'valve.a': v, 'valve.b': v } }) as never;
    const b = calculerBilanSol({ date: '2027-06-13', calculeLe: new Date('2027-06-13T16:00:00Z'), debutSuivi: '2027-06-06', sol: SOL, vannes: [{ entite: 'valve.a', type: 'plein_champ' }, { entite: 'valve.b', type: 'plein_champ', sol: { reserve_utile_mm: 20 } }], journal, jeu: jeuDuSol(0.5), relus: null, historique: null, source_meteo: 'faux' });
    // 7 jours × 5 mm = 35 mm ; la réserve de 20 mm est vide avant.
    expect(b.vannes.map((x) => [x.ru_mm, x.raw_mm, x.cible_mm, x.manque_mm])).toEqual([[80, 40, 20, 35], [20, 10, 5, 20]]);
    expect(messagesBilan(lireEnvironnement('dev'), b).etats.map((x) => JSON.parse(x.charge).ru_source)).toEqual(['réglage commun des jardins', 'réserve donnée en mm']);
  });
});

// ---------- la page ----------
const ENV = { SOURCE_OTF: 'faux', SOURCE_METEO: 'faux', PONT_ENV: 'dev', OTF_SAISON: '2027' };
const JEUDI = new Date('2027-06-17T10:00:00Z');
const dossiers: string[] = [];
afterAll(() => { for (const d of dossiers) rmSync(d, { recursive: true, force: true }); });
async function ferme(jardin: number | null = 80): Promise<string> {
  const d = mkdtempSync(path.join(tmpdir(), 'pont-otf-sol-'));
  dossiers.push(d);
  for (const x of ['exemples', 'config']) cpSync(path.join(RACINE, x), path.join(d, x), { recursive: true, filter: (f) => !/config[\\/].*\.yaml$/.test(f) || f.endsWith('.exemple.yaml') });
  const f = path.join(d, 'config', 'sol.exemple.yaml');
  const doc = parseDocument(readFileSync(f, 'utf8'));
  doc.setIn(['reserve_utile_mm', 'jardin'], jardin);
  writeFileSync(f, doc.toString());
  await chargerPlan(ENV, d);
  migrer({ racine: d, env: ENV, environnement: 'dev', source: 'faux', maintenant: JEUDI }, false);
  return d;
}
const ctx = (racine: string) => ({ racine, env: ENV, maintenant: JEUDI });
const V: Ou = { sorte: 'sol', i: 1 };
const essayer = (d: string, changes: Record<string, string>) => {
  const s = lireService(ctx(d));
  return { s, v: verifier(ctx(d), s, 'sol', { ...Object.fromEntries(casesDe(s, 'sol', V).champs.map((c) => [c.id, c.texte])), ...changes }, V) };
};
const enregistrer = (d: string, changes: Record<string, string>) => {
  const { s, v } = essayer(d, changes);
  expect([v.saisie.refus, v.erreur]).toEqual([{}, null]);
  garder(ctx(d), s, v, 'x');
  return { v, sol: parse(lireActuelle(d).zones).vannes[1].sol };
};

describe('l’écran « Sol » d’une vanne', () => {
  it('les trois façons l’une après l’autre, puis retour au réglage commun ; seule cette vanne change', async () => {
    const d = await ferme();
    const un = enregistrer(d, { voie: 'texture', texture: 'limon', profondeur: '40', cailloux: '' });
    expect(un.sol).toEqual({ texture: 'limon', profondeur_cm: 40 });
    expect(un.v.saisie.changes[0]!.texte).toMatch(/réserve d’eau du sol : 80 mm \(réglage commun des jardins\) → 62 mm \(texture/);
    expect(un.v.apercu!.lignes.filter((l) => l.nom.includes('eau facile'))).toEqual([{ nom: expect.stringContaining('Sureau 1'), avant: '40 mm', apres: '31 mm' }]);
    expect(un.v.eau).toEqual([]);
    const deux = enregistrer(d, { voie: 'analyse', argile: '20', limon: '40', sable: '40', matiere_organique: '2,5' });
    expect(deux.sol).toEqual({ analyse: LIMON, profondeur_cm: 40 });
    expect(enregistrer(d, { voie: 'mm', reserve: '73' }).sol).toEqual({ reserve_utile_mm: 73 });
    expect(enregistrer(d, { voie: 'commun' }).sol).toBeUndefined();
    expect(versions(d)).toHaveLength(5);
  });
  it('une case remplie qui ne compterait pas, ou une case manquante : refusée et dite ; rien de changé : rien', async () => {
    const d = await ferme();
    expect(essayer(d, { texture: 'limon' }).v.saisie.refus.texture).toContain('ne compte pas');
    expect(Object.keys(essayer(d, { voie: 'analyse', argile: '20', profondeur: '40' }).v.saisie.refus)).toEqual(['limon', 'sable', 'matiere_organique']);
    expect(essayer(d, { voie: 'texture', texture: 'limon', profondeur: '40', reserve: '80' }).v.saisie.refus.reserve).toContain('ne compte pas');
    expect(essayer(d, { voie: 'analyse', argile: '20', limon: '20', sable: '20', matiere_organique: '2', profondeur: '40' }).v.saisie.refus.argile).toContain('font 60 %');
    expect(essayer(d, { voie: 'analyse', argile: '200', limon: '40', sable: '40', matiere_organique: '2', profondeur: '40' }).v.saisie.refus.argile).toContain('de 0 à 60');
    expect(essayer(d, {}).v.saisie).toMatchObject({ changes: [], refus: {} });
  });
  it('par le serveur : liste avec réserves et sources, explications, enregistrement ; adresses', async () => {
    expect([lireOuSol(null), lireOuSol('1'), lireOuSol('1p'), lireOuSol('x')]).toEqual([{ sorte: 'liste' }, V, null, null]);
    const d = await ferme(null);
    const serveur = creerPage('essai', { racine: d, env: ENV, ecrire: () => {}, maintenant: () => JEUDI });
    await new Promise<void>((r) => serveur.listen(0, '127.0.0.1', r));
    try {
      const { port } = serveur.address() as { port: number };
      const aller = (chemin: string, corps?: URLSearchParams) => fetch(`http://127.0.0.1:${port}${chemin}`, { redirect: 'manual', ...(corps ? { method: 'POST', body: corps } : {}) });
      const liste = await (await aller('/sol')).text();
      for (const t of ['href="./sol?v=1"', '44 mm', 'valeur prudente', 'comme un réservoir']) expect(liste).toContain(t);
      expect([(await aller('/sol?v=x')).status, (await aller('/sol?v=99')).status]).toEqual([404, 200]);
      const html = await (await aller('/sol?v=1')).text();
      for (const t of ['Au toucher', 'poignée de terre', 'divise par 10', 'RFU', 'laitue 30 à 50', 'action="./sol?v=1"']) expect(html).toContain(t);
      const s = lireService(ctx(d));
      const corps = new URLSearchParams({ jeton: /name="jeton" value="([^"]+)"/.exec(html)![1]!, version: s.version, action: 'enregistrer' });
      const saisie: Record<string, string> = { voie: 'mm', reserve: '73' };
      for (const c of casesDe(s, 'sol', V).champs) corps.append(`f.${c.id}`, saisie[c.id] ?? c.texte);
      const fin = await aller('/sol?v=1', corps);
      expect([fin.status, fin.headers.get('location')]).toEqual([303, './sol?fait=2']);
      expect(await (await aller('/sol')).text()).toContain('73 mm');
    } finally {
      serveur.close();
    }
  });
});
