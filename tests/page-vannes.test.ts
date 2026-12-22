// Session 9d : vannes, jardins et planches dans la page ; une vanne qui change de place fait refuser l'ancien plan.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parse, parseDocument } from 'yaml';
import type { VanneZones, Zones } from '../src/kc/calcul.ts';
import { chargerPlan } from '../src/otf/charger.ts';
import { idJardin, idPlanche, lireOu, type Ou } from '../src/page/champs-vannes.ts';
import { casesDe, garder, lireService, verifier } from '../src/page/modifier.ts';
import { creerPage } from '../src/page/serveur.ts';
import { validerSolem } from '../src/plan/solem.ts';
import { lireEnvironnement } from '../src/publication/sujets.ts';
import { lireActuelle, modifierYaml, versions } from '../src/reglages/depot.ts';
import { creerGestion } from '../src/reglages/gestion.ts';
import { migrer } from '../src/reglages/migration.ts';
import { deplacements, destinations, repereVannes } from '../src/zones/destination.ts';

const RACINE = path.join(import.meta.dirname, '..');
const ENV = { PONT_ENV: 'dev', SOURCE_OTF: 'faux', OTF_SAISON: '2027' };
const JEUDI = new Date('2027-06-17T10:00:00Z');
const dossiers: string[] = [];
afterAll(() => { for (const d of dossiers) rmSync(d, { recursive: true, force: true }); });

/** Vannes de l'exemple : 0 serre 1, 1 champ 1 (Sureau, Genêt), 2 champ 2 (Bruyère 4), 3 verger 1. */
async function ferme(o: { plan?: boolean; zones?: (d: ReturnType<typeof parseDocument>) => void } = {}): Promise<string> {
  const d = mkdtempSync(path.join(tmpdir(), 'pont-otf-vannes-'));
  dossiers.push(d);
  cpSync(path.join(RACINE, 'exemples'), path.join(d, 'exemples'), { recursive: true });
  cpSync(path.join(RACINE, 'config'), path.join(d, 'config'), { recursive: true, filter: (f) => !f.endsWith('.yaml') || f.endsWith('.exemple.yaml') });
  if (o.zones) {
    const f = path.join(d, 'config', 'zones.exemple.yaml');
    const doc = parseDocument(readFileSync(f, 'utf8'));
    o.zones(doc);
    writeFileSync(f, doc.toString());
  }
  if (o.plan !== false) await chargerPlan(ENV, d);
  migrer({ racine: d, env: ENV, environnement: 'dev', source: 'faux', maintenant: JEUDI }, false);
  return d;
}
const ctx = (racine: string) => ({ racine, env: ENV, maintenant: JEUDI });
const essayer = (d: string, ou: Ou, changes: Record<string, string>) => {
  const s = lireService(ctx(d));
  const valeurs = { ...Object.fromEntries(casesDe(s, 'vannes', ou).champs.map((c) => [c.id, c.texte])), ...changes };
  return { s, v: verifier(ctx(d), s, 'vannes', valeurs, ou) };
};
const enregistrer = (d: string, ou: Ou, changes: Record<string, string>) => {
  const { s, v } = essayer(d, ou, changes);
  expect([v.saisie.refus, v.erreur]).toEqual([{}, null]);
  garder(ctx(d), s, v, 'essai');
  return { v, zones: parse(lireActuelle(d).zones) as Zones & { jardins_sans_vanne: string[] }, solem: parse(lireActuelle(d).solem) };
};
const VANNE = (i: number): Ou => ({ sorte: 'vanne', i });
const de = (z: Zones, entite: string): VanneZones => z.vannes.find((v) => v.entite === entite)!;

describe('où va l’eau', () => {
  it('le repère change avec la vanne, la station, le programme ou le jardin ; pas avec l’ordre, le type ni le débit', () => {
    const zones = parse(readFileSync(path.join(RACINE, 'config', 'zones.exemple.yaml'), 'utf8')) as Zones;
    const solem = validerSolem(parse(readFileSync(path.join(RACINE, 'config', 'solem.exemple.yaml'), 'utf8')), zones.vannes.map((v) => v.entite)).solem!;
    const base = repereVannes(solem, zones);
    expect(base).toMatch(/^v[0-9a-f]{12}$/);
    const avec = (f: (z: Zones, s: typeof solem) => void) => { const [z, s] = [structuredClone(zones), structuredClone(solem)]; f(z, s); return repereVannes(s, z) === base; };
    expect(avec((z) => { z.vannes.reverse(); z.vannes[2]!.jardins_otf.reverse(); z.vannes[2]!.systeme = 'micro_aspersion'; z.systemes.aspersion = 3; })).toBe(true);
    expect(avec((z) => { z.vannes[1]!.jardins_otf.pop(); })).toBe(false);
    expect(avec((_, s) => { s.programmes[1]!.stations[1]!.station = 3; })).toBe(false);
    expect(avec((_, s) => { s.programmes[1]!.programme = 'Autre'; })).toBe(false);
    expect(avec((_, s) => { s.programmes[1]!.stations.pop(); })).toBe(false);
    expect(deplacements(destinations(solem, zones), destinations(solem, zones))).toEqual([]);
  });
  it('le pont voit une version écrite par la page, et change le texte que Home Assistant compare', async () => {
    const d = await ferme();
    const messages: string[] = [];
    const g = creerGestion({ racine: d, env: ENV, environnement: lireEnvironnement('dev'), maintenant: () => JEUDI, ecrire: () => {}, veilleMs: 10 });
    const lire = (l: Array<{ sujet: string; charge: string }>) => JSON.parse(l.find((m) => m.sujet === 'pont-otf-dev/reglages')!.charge) as { interdictions: string; repere_vannes: string };
    const avant = lire(g.messages());
    expect(avant.interdictions).toBe(`heure limite 20:00 ; vannes : repère ${avant.repere_vannes}`);
    g.brancher((m) => messages.push(JSON.stringify(lire(m))));
    await new Promise((r) => setTimeout(r, 60));
    expect(messages).toEqual([]);
    enregistrer(d, VANNE(2), { [idJardin('Bruyère 1')]: 'oui' });
    await expect.poll(() => messages.length).toBe(1);
    g.fermer();
    const apres = JSON.parse(messages[0]!) as typeof avant;
    expect(apres.repere_vannes).not.toBe(avant.repere_vannes);
    expect(apres.interdictions).not.toBe(avant.interdictions);
  });
  it('un fichier changé à la main (sans la page, sans version) est vu aussi : l’ancien plan est refusé tout de suite', async () => {
    const d = await ferme();
    rmSync(path.join(d, 'donnees', 'config'), { recursive: true });
    const messages: string[] = [];
    const g = creerGestion({ racine: d, env: ENV, environnement: lireEnvironnement('dev'), maintenant: () => JEUDI, ecrire: () => {}, veilleMs: 10 });
    g.brancher((m) => messages.push((JSON.parse(m.find((x) => x.sujet === 'pont-otf-dev/reglages')!.charge) as { repere_vannes: string }).repere_vannes));
    await new Promise((r) => setTimeout(r, 60));
    expect(messages).toEqual([]);
    const f = path.join(d, 'config', 'solem.exemple.yaml');
    const doc = parseDocument(readFileSync(f, 'utf8'));
    doc.setIn(['programmes', 1, 'stations', 1, 'station'], 7);
    const avant = repereVannes(parse(readFileSync(f, 'utf8')), parse(readFileSync(path.join(d, 'config', 'zones.exemple.yaml'), 'utf8')));
    writeFileSync(f, doc.toString());
    await expect.poll(() => messages.length).toBeGreaterThan(0);
    g.fermer();
    expect(messages.at(-1)).toMatch(/^v/);
    expect(messages.at(-1)).not.toBe(avant);
  });
});

describe('une vanne', () => {
  it('chaque écran rendu tel quel : aucun changement, aucun identifiant en double', async () => {
    const s = lireService(ctx(await ferme({ zones: (x) => x.setIn(['semis_direct'], x.createNode({ systeme: 'micro_aspersion', jours: 14, types: ['plein_champ'] })) })));
    for (const ou of [{ sorte: 'liste' }, ...[0, 1, 2, 3].flatMap((i) => [VANNE(i), { sorte: 'planches', i }])] as Ou[]) {
      const { champs } = casesDe(s, 'vannes', ou);
      expect(new Set(champs.map((c) => c.id)).size).toBe(champs.length);
      const v = verifier(ctx(''), s, 'vannes', Object.fromEntries(champs.map((c) => [c.id, c.texte])), ou);
      expect([ou, v.saisie.changes, v.saisie.refus, v.saisie.cible]).toEqual([ou, [], {}, s.reglages.cible]);
    }
  });
  it('un jardin passe d’une vanne à l’autre : une seule place, sa planche à part le suit, et c’est dit en toutes lettres', async () => {
    const d = await ferme();
    const { v, zones } = enregistrer(d, VANNE(2), { [idJardin('Sureau 1')]: 'oui' });
    expect(de(zones, 'valve.exemple_champ_1').jardins_otf).toEqual(['Sureau 2', 'Sureau 3', 'Sureau 4', 'Genêt 1', 'Genêt 2', 'Genêt 3', 'Genêt 4']);
    expect(de(zones, 'valve.exemple_champ_1').exceptions).toEqual([]);
    expect(de(zones, 'valve.exemple_champ_2')).toMatchObject({ jardins_otf: ['Bruyère 4', 'Sureau 1'], exceptions: [{ jardin: 'Sureau 1', planche: '5', systeme: 'micro_aspersion' }] });
    expect(v.saisie.changes.map((c) => c.texte)).toEqual(['Sureau 1 : exemple champ 1 → exemple champ 2']);
    expect(v.eau.map((x) => x.apres)).toEqual([
      'La station 1 de Programmateur B, « Programme A », arrose Genêt 1, Genêt 2, Genêt 3, Genêt 4, Sureau 2, Sureau 3, Sureau 4.',
      'La station 2 de Programmateur B, « Programme A », arrose Bruyère 4, Sureau 1.',
    ].map((x) => expect.stringMatching(new RegExp(x.replace('Programmateur B', 'programmateur b').replace(/[.]/g, '\\.'), 'i'))));
  });
  it('décocher un jardin : déclaré sans vanne, planches à part oubliées ; décocher le dernier : refusé', async () => {
    const d = await ferme();
    const { zones } = enregistrer(d, VANNE(1), { [idJardin('Sureau 1')]: 'non' });
    expect(zones.jardins_sans_vanne).toEqual(['Bruyère 1', 'Bruyère 2', 'Bruyère 3', 'Sureau 1']);
    expect(de(zones, 'valve.exemple_champ_1').exceptions).toEqual([]);
    const { v } = essayer(d, VANNE(2), { [idJardin('Bruyère 4')]: 'non' });
    expect(v.erreur).toContain('vanne sans jardin OTF');
    expect(v.textes).toBeNull();
  });
  it('une vanne d’un seul jardin en reçoit un autre : ses planches à part disent leur jardin', async () => {
    const d = await ferme({ zones: (x) => x.setIn(['vannes', 2, 'exceptions'], x.createNode([{ planche: '2', paillage: true }])) });
    const { zones } = enregistrer(d, VANNE(2), { [idJardin('Bruyère 1')]: 'oui' });
    expect(de(zones, 'valve.exemple_champ_2').exceptions).toEqual([{ jardin: 'Bruyère 4', planche: '2', paillage: true }]);
  });
  it('débit mesuré ici : 16 mm/h au lieu de 8, deux fois moins de minutes ; vidé : comme le type ; l’eau ne change pas de place', async () => {
    const d = await ferme();
    const { v, zones } = enregistrer(d, VANNE(1), { debit: '16' });
    expect(de(zones, 'valve.exemple_champ_1').intensites).toEqual({ aspersion: 16 });
    expect(v.apercu!.lignes).toContainEqual(expect.objectContaining({ avant: '75 min', apres: '38 min' }));
    expect(v.eau).toEqual([]);
    expect(de(enregistrer(d, VANNE(1), { debit: '' }).zones, 'valve.exemple_champ_1')).not.toHaveProperty('intensites');
    expect(essayer(d, VANNE(1), { debit: '0' }).v.saisie.refus).toHaveProperty('debit');
  });
  it('changer de nom : la station suit dans solem.yaml ; un nom déjà pris ou mal écrit est refusé', async () => {
    const d = await ferme();
    const { zones, solem, v } = enregistrer(d, VANNE(2), { entite: 'valve.champ_deux' });
    expect(zones.vannes[2]!.entite).toBe('valve.champ_deux');
    expect(solem.programmes[1].stations[1]).toEqual({ vanne: 'valve.champ_deux', station: 2 });
    expect(v.eau).toHaveLength(2);
    expect(essayer(d, VANNE(2), { entite: 'valve.exemple_champ_1' }).v.erreur).toContain('deux fois');
    for (const x of ['', 'champ', 'switch.x', 'valve.A', 'valve.a b']) expect(essayer(d, VANNE(2), { entite: x }).v.saisie.refus).toHaveProperty('entite');
  });
  it('verger : Kc et surfaces ; lignes plus grandes que la bande : refusé', async () => {
    const d = await ferme();
    expect(de(enregistrer(d, VANNE(3), { kc_fixe: '0,8', surface_lignes_m2: '' }).zones, 'valve.exemple_verger_1')).toMatchObject({ kc_fixe: 0.8, surface_m2: 100, surface_lignes_m2: null });
    expect(essayer(d, VANNE(3), { surface_lignes_m2: '200' }).v.erreur).toContain('plus grande');
    expect(essayer(d, VANNE(3), { kc_fixe: '' }).v.saisie.refus).toHaveProperty('kc_fixe');
  });
});

describe('ajouter, retirer', () => {
  it('une vanne de plus : ses jardins quittent l’ancienne place, aucune durée avant un programme ; puis retirée', async () => {
    const d = await ferme();
    const { v, zones } = enregistrer(d, { sorte: 'nouvelle' }, { entite: 'valve.neuve', programmateur: 'Programmateur B', type: 'aspersion', [idJardin('Bruyère 1')]: 'oui' });
    expect(zones.vannes[4]).toEqual({ entite: 'valve.neuve', programmateur: 'Programmateur B', type: 'plein_champ', jardins_otf: ['Bruyère 1'], systeme: 'aspersion' });
    expect(zones.jardins_sans_vanne).toEqual(['Bruyère 2', 'Bruyère 3']);
    expect(v.eau).toEqual([{ nom: 'neuve', avant: 'Absente des réglages.', apres: 'Dans aucun programme : pas de durée proposée pour Bruyère 1.' }]);
    // Une vanne dans un programme ne se retire pas d'ici.
    expect(casesDe(lireService(ctx(d)), 'vannes', VANNE(2)).champs.some((c) => c.id === 'retirer')).toBe(false);
    const apres = enregistrer(d, VANNE(4), { retirer: 'oui' }).zones;
    expect(apres.vannes).toHaveLength(4);
    expect(apres.jardins_sans_vanne).toEqual(['Bruyère 2', 'Bruyère 3', 'Bruyère 1']);
  });
  it('sans nom ou sans jardin : refusée', async () => {
    const d = await ferme();
    expect(Object.keys(essayer(d, { sorte: 'nouvelle' }, { entite: 'valve.neuve' }).v.saisie.refus)).toHaveLength(1);
    expect(essayer(d, { sorte: 'nouvelle' }, { [idJardin('Bruyère 1')]: 'oui' }).v.saisie.refus).toHaveProperty('entite');
  });
  it('un verger de plus : le Kc est demandé, une surface inconnue reste inconnue', async () => {
    const d = await ferme();
    const r = { entite: 'valve.verger_2', type: 'goutte_verger' };
    expect(essayer(d, { sorte: 'verger' }, r).v.saisie.refus).toHaveProperty('kc_fixe');
    expect(enregistrer(d, { sorte: 'verger' }, { ...r, kc_fixe: '0,7' }).zones.vannes[4]).toMatchObject({ type: 'verger', jardins_otf: [], kc_fixe: 0.7, surface_m2: null, surface_lignes_m2: null });
  });
  it('un jardin oublié (ni vanne, ni déclaré) se déclare sans vanne', async () => {
    const d = await ferme({ zones: (x) => x.setIn(['jardins_sans_vanne'], x.createNode(['Bruyère 1', 'Bruyère 2'])) });
    const { champs } = casesDe(lireService(ctx(d)), 'vannes', { sorte: 'liste' });
    expect(champs.map((c) => c.nom)).toEqual(['Bruyère 3']);
    expect(enregistrer(d, { sorte: 'liste' }, { [idJardin('Bruyère 3')]: 'oui' }).zones.jardins_sans_vanne).toEqual(['Bruyère 1', 'Bruyère 2', 'Bruyère 3']);
  });
});

describe('planches à part', () => {
  const P = (i: number): Ou => ({ sorte: 'planches', i });
  it('un choix pour toutes les planches cochées ; « comme la vanne » enlève la ligne devenue inutile', async () => {
    const d = await ferme();
    const [a, b] = [idPlanche('Sureau 1', '1'), idPlanche('Sureau 1', '5')];
    const { v, zones } = enregistrer(d, P(1), { [a]: 'oui', [b]: 'oui', type: 't:goutte_planche', paillage: 'oui' });
    expect(de(zones, 'valve.exemple_champ_1').exceptions).toEqual([{ jardin: 'Sureau 1', planche: '5', systeme: 'goutte_planche', paillage: true }, { jardin: 'Sureau 1', planche: '1', systeme: 'goutte_planche', paillage: true }]);
    expect(v.saisie.changes.map((c) => c.texte)).toEqual(['Sureau 1, planche 1 : comme la vanne → goutte planche, paillée', 'Sureau 1, planche 5 : micro aspersion → goutte planche, paillée']);
    expect(v.eau).toEqual([]);
    expect(de(enregistrer(d, P(1), { [a]: 'oui', type: 'vanne', paillage: 'otf' }).zones, 'valve.exemple_champ_1').exceptions).toHaveLength(1);
  });
  it('un débit mesuré à la main sur une planche reste', async () => {
    const d = await ferme({ zones: (x) => x.setIn(['vannes', 1, 'exceptions', 0, 'debits_l_h'], x.createNode({ micro_aspersion: 750 })) });
    expect(de(enregistrer(d, P(1), { [idPlanche('Sureau 1', '5')]: 'oui', type: 'vanne' }).zones, 'valve.exemple_champ_1').exceptions).toEqual([{ jardin: 'Sureau 1', planche: '5', debits_l_h: { micro_aspersion: 750 } }]);
  });
  it('un choix sans planche, ou une planche sans choix : refusé', async () => {
    const d = await ferme();
    expect(essayer(d, P(1), { type: 'vanne' }).v.saisie.refus).toEqual({ type: 'cocher au moins une planche' });
    expect(essayer(d, P(1), { [idPlanche('Sureau 1', '1')]: 'oui' }).v.saisie.refus).toHaveProperty('type');
  });
  it('sans plan OTF : seulement les planches déjà déclarées', async () => {
    const s = lireService(ctx(await ferme({ plan: false })));
    expect(casesDe(s, 'vannes', P(1)).champs.filter((c) => c.genre === 'switch').map((c) => c.nom)).toEqual(['Planche 5']);
  });
});

describe('la page', () => {
  it('le parcours par le serveur : ouvrir, vérifier (rien d’écrit), enregistrer, revenir à la liste', async () => {
    const d = await ferme();
    const serveur = creerPage('essai', { racine: d, env: ENV, ecrire: () => {}, maintenant: () => JEUDI });
    await new Promise<void>((r) => serveur.listen(0, '127.0.0.1', r));
    try {
      const { port } = serveur.address() as { port: number };
      const aller = (chemin: string, corps?: URLSearchParams) => fetch(`http://127.0.0.1:${port}${chemin}`, { redirect: 'manual', ...(corps ? { method: 'POST', body: corps } : {}) });
      expect(await (await aller('/vannes')).text()).toContain('href="./vannes?v=2"');
      expect((await aller('/vannes?v=x')).status).toBe(404);
      expect((await aller('/vannes?v=99')).status).toBe(200);
      const html = await (await aller('/vannes?v=2')).text();
      const s = lireService(ctx(d));
      const corps = new URLSearchParams({ jeton: /name="jeton" value="([^"]+)"/.exec(html)![1]!, version: s.version, action: 'verifier' });
      for (const c of casesDe(s, 'vannes', VANNE(2)).champs) corps.append(`f.${c.id}`, c.id === idJardin('Bruyère 1') ? 'oui' : c.texte);
      const relu = await (await aller('/vannes?v=2', corps)).text();
      for (const t of ['Où va l’eau : à relire', 'arrose Bruyère 1, Bruyère 4', 'À BLANC', 'refuse de l’envoyer', 'action="./vannes?v=2"']) expect(relu).toContain(t);
      expect(versions(d)).toHaveLength(1);
      corps.set('action', 'enregistrer');
      const fin = await aller('/vannes?v=2', corps);
      expect([fin.status, fin.headers.get('location')]).toEqual([303, './vannes?fait=2']);
      // Le même formulaire une seconde fois : les réglages ont changé, refusé.
      expect((await aller('/vannes?v=2', corps)).status).toBe(409);
    } finally {
      serveur.close();
    }
  });
});

it('YAML : une vanne ou une planche de plus ou de moins, les commentaires des autres restent', () => {
  const texte = 'vannes:\n  # la première\n  - { a: 1 } # un\n  # la deuxième\n  - { a: 2 } # deux\n';
  expect(modifierYaml(texte, { vannes: [{ a: 1 }, { a: 2 }, { a: 3 }] })).toContain('# deux');
  expect(modifierYaml(texte, { vannes: [{ a: 2 }] })).toContain('# deux');
  expect(parse(modifierYaml(texte, { vannes: [{ a: 1 }, { a: 5 }, { a: 2 }] }))).toEqual({ vannes: [{ a: 1 }, { a: 5 }, { a: 2 }] });
});
