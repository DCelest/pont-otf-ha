// Session 9f : cultures, engrais verts et méthodes OTF dans la page. Aucun Kc n'est deviné : il vient de la culture choisie.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parse, parseDocument } from 'yaml';
import { chargerPlan } from '../src/otf/charger.ts';
import { AIDES_CULTURES, cultures, kcMax, kcParStade } from '../src/page/champs-cultures.ts';
import { cle, lireOuCulture, type Ou } from '../src/page/champs-vannes.ts';
import { casesDe, garder, lireService, ouConnu, verifier } from '../src/page/modifier.ts';
import { creerPage } from '../src/page/serveur.ts';
import { lireActuelle, versions } from '../src/reglages/depot.ts';
import { migrer } from '../src/reglages/migration.ts';

const RACINE = path.join(import.meta.dirname, '..');
const ENV = { PONT_ENV: 'dev', SOURCE_OTF: 'faux', OTF_SAISON: '2027' };
const JEUDI = new Date('2027-06-17T10:00:00Z');
const dossiers: string[] = [];
afterAll(() => { for (const d of dossiers) rmSync(d, { recursive: true, force: true }); });
type Doc = ReturnType<typeof parseDocument>;
async function ferme(o: { plan?: boolean; especes?: (d: Doc) => void; methodes?: (d: Doc) => void; zones?: (d: Doc) => void } = {}): Promise<string> {
  const d = mkdtempSync(path.join(tmpdir(), 'pont-otf-cult-'));
  dossiers.push(d);
  cpSync(path.join(RACINE, 'exemples'), path.join(d, 'exemples'), { recursive: true });
  cpSync(path.join(RACINE, 'config'), path.join(d, 'config'), { recursive: true, filter: (f) => !f.endsWith('.yaml') || f.endsWith('.exemple.yaml') });
  for (const n of ['especes', 'methodes', 'zones'] as const) {
    if (!o[n]) continue;
    const f = path.join(d, 'config', `${n}.exemple.yaml`);
    const x = parseDocument(readFileSync(f, 'utf8'));
    o[n](x);
    writeFileSync(f, x.toString());
  }
  if (o.plan !== false) await chargerPlan(ENV, d);
  migrer({ racine: d, env: ENV, environnement: 'dev', source: 'faux', maintenant: JEUDI }, false);
  return d;
}
const ctx = (racine: string) => ({ racine, env: ENV, maintenant: JEUDI });
const essayer = (d: string, ou: Ou, changes: Record<string, string>) => {
  const s = lireService(ctx(d));
  const cases = casesDe(s, 'cultures', ou).champs;
  for (const id of Object.keys(changes)) expect(cases.map((c) => c.id)).toContain(id);
  return { s, v: verifier(ctx(d), s, 'cultures', { ...Object.fromEntries(cases.map((c) => [c.id, c.texte])), ...changes }, ou) };
};
const refuse = (d: string, ou: Ou, changes: Record<string, string>) => { const { v } = essayer(d, ou, changes); expect(v.textes).toBeNull(); return v.saisie.refus; };
const enregistrer = (d: string, ou: Ou, changes: Record<string, string>) => {
  const { s, v } = essayer(d, ou, changes);
  expect([v.saisie.refus, v.erreur]).toEqual([{}, null]);
  garder(ctx(d), s, v, 'essai');
  const t = lireActuelle(d);
  return { v, textes: t, especes: parse(t.especes) as { kc_engrais_vert: number | null; jours_engrais_vert: number | null; especes: Record<string, unknown> }, methodes: parse(t.methodes) as { irrigation: Record<string, string>; reprise: Record<string, unknown>; paillage: Record<string, string>; retrait_paillage: string[] } };
};
const LISTE: Ou = { sorte: 'liste' };
const NEUVE: Ou = { sorte: 'culture_neuve' };
const METHODES: Ou = { sorte: 'methodes' };
const C = (nom: string): Ou => ({ sorte: 'culture', k: cle(nom) });
const SANS = 'Plante-sans-Kc (fictive)';
const m = (nom: string) => `methode_${cle(nom)}`;

describe('tout écran', () => {
  it('rendu tel quel : aucun changement, aucun identifiant en double, une explication par partie', async () => {
    for (const d of [await ferme(), await ferme({ plan: false })]) {
      const s = lireService(ctx(d));
      const ecrans: Ou[] = [LISTE, METHODES, NEUVE, C('Tomate'), C('Courge'), C('Phacélie')];
      for (const ou of ecrans) {
        const { champs } = casesDe(s, 'cultures', ou);
        expect(champs.length).toBeGreaterThan(0);
        expect(new Set(champs.map((c) => c.id)).size).toBe(champs.length);
        for (const c of champs) expect([c.section, (AIDES_CULTURES[c.section] ?? []).length > 0]).toEqual([c.section, true]);
        if (ou === NEUVE) continue;
        const v = verifier(ctx(d), s, 'cultures', Object.fromEntries(champs.map((c) => [c.id, c.texte])), ou);
        expect([v.saisie.changes, v.saisie.refus, v.saisie.cible]).toEqual([[], {}, s.reglages.cible]);
      }
      expect(ouConnu(s, C('inconnue'))).toEqual(LISTE);
    }
  });
  it('les adresses', () => {
    expect([lireOuCulture(null), lireOuCulture('nouvelle'), lireOuCulture('methodes'), lireOuCulture(cle('Tomate')), lireOuCulture('3'), lireOuCulture('<b>')]).toEqual([LISTE, NEUVE, METHODES, C('Tomate'), null, null]);
  });
  it('le Kc montré est celui de la culture de référence', () => {
    const de = (id: string) => cultures.find((c) => c.id === id)!;
    expect([kcMax(de('pereira-persil')), kcParStade(de('pereira-persil'))]).toEqual([1, '0,7 au début, 1 en pleine saison, 0,9 à la fin']);
    expect([kcMax(de('criiam-ail')), kcParStade(de('criiam-ail'))]).toEqual([0.9, expect.stringContaining('Formation bulbe → Grossissement maxi : 0,9')]);
    for (const c of cultures) expect(kcMax(c)).toBeGreaterThan(0);
  });
});

describe('les cultures', () => {
  it('sans Kc : rattachée dans la liste, l’alerte part, le repère et les interdictions ne bougent pas', async () => {
    const d = await ferme();
    const id = `culture_${cle(SANS)}`;
    expect(refuse(d, LISTE, { [id]: 'inventee' })).toEqual({ [id]: 'choix inconnu' });
    const { v, especes, textes } = enregistrer(d, LISTE, { [id]: 'fao-celeri' });
    expect(especes.especes[SANS]).toBe('fao-celeri');
    expect(especes.especes.Courge).toEqual({ reference: 'fao-potiron', analogie: true });
    expect(textes.especes).toContain('# Engrais vert');
    expect(v.saisie.changes.map((c) => c.texte)).toEqual([expect.stringMatching(/sans Kc → comme Céleri \(Kc [\d,]+, FAO-56\)$/)]);
    expect([v.interdictions, v.eau, v.repereChange]).toEqual([null, [], false]);
    expect(casesDe(lireService(ctx(d)), 'cultures', LISTE).champs.map((c) => c.id)).toEqual(['kc_engrais_vert', 'jours_engrais_vert']);
  });
  it('une autre référence change les durées de l’essai ; « aucune » enlève la ligne, et la conséquence est dite', async () => {
    const d = await ferme();
    const { v } = enregistrer(d, C('Tomate'), { reference: 'criiam-ail' });
    expect(v.apercu!.lignes.length).toBeGreaterThan(0);
    expect(v.saisie.changes[0]!.texte).toMatch(/^Tomate : Tomate \(Kc .*\) → Ail \(Kc .*\)$/);
    const sans = enregistrer(d, C('Tomate'), { reference: '' });
    expect(sans.especes.especes).not.toHaveProperty('Tomate');
    expect(sans.v.saisie.changes[0]!.consequence).toContain('pas de durée');
    expect(casesDe(lireService(ctx(d)), 'cultures', LISTE).champs.map((c) => c.id)).toContain(`culture_${cle('Tomate')}`);
  });
  it('une ressemblance se valide : même Kc, même eau ; elle peut rester à valider avec une autre culture', async () => {
    const d = await ferme();
    const autre = essayer(d, C('Courge'), { reference: 'fao-concombre' }).v;
    expect((autre.saisie.cible.especes.especes as Record<string, unknown>).Courge).toEqual({ reference: 'fao-concombre', analogie: true });
    expect(autre.saisie.changes[0]!.texte).toContain('encore à valider');
    const { v, especes } = enregistrer(d, C('Courge'), { a_valider: 'non' });
    expect(especes.especes.Courge).toBe('fao-potiron');
    expect(v.apercu!.lignes).toEqual([]);
    expect(v.saisie.changes[0]!.texte).toContain('ressemblance validée');
    expect(v.saisie.changes[0]).not.toHaveProperty('consequence');
    expect(enregistrer(d, C('Courge'), { a_valider: 'oui' }).especes.especes.Courge).toEqual({ reference: 'fao-potiron', analogie: true });
    expect(enregistrer(d, C('Courge'), { reference: 'engrais_vert' }).especes.especes.Courge).toBe('engrais_vert');
    expect(refuse(d, C('Phacélie'), { a_valider: 'oui' })).toHaveProperty('a_valider');
  });
  it('un engrais vert : jamais arrosé si l’option est éteinte, c’est dit', async () => {
    const eteint = await ferme({ zones: (x) => x.setIn(['arroser_engrais_verts'], false) });
    expect(essayer(eteint, C('Fève'), { reference: 'engrais_vert' }).v.saisie.changes[0]!.consequence).toContain('éteint');
    const allume = await ferme({ zones: (x) => x.setIn(['arroser_engrais_verts'], true) });
    expect(essayer(allume, C('Fève'), { reference: 'engrais_vert' }).v.saisie.changes[0]!.consequence).toContain('premiers jours');
  });
  it('une culture de plus : nom, choix, et jamais deux fois la même', async () => {
    const d = await ferme({ plan: false });
    expect(refuse(d, NEUVE, { reference: 'fao-radis' })).toEqual({ nom: expect.stringContaining('attendu') });
    expect(refuse(d, NEUVE, { nom: 'Panais' })).toEqual({ reference: 'à choisir' });
    expect(refuse(d, NEUVE, { nom: 'Tomate', reference: 'fao-radis' })).toEqual({ nom: expect.stringContaining('déjà') });
    for (const nom of [' Panais', '__proto__']) expect(refuse(d, NEUVE, { nom, reference: 'fao-radis' })).toHaveProperty('nom');
    expect(enregistrer(d, NEUVE, { nom: 'Panais', reference: 'criiam-carotte', a_valider: 'oui' }).especes.especes.Panais).toEqual({ reference: 'criiam-carotte', analogie: true });
    expect(enregistrer(d, NEUVE, { nom: 'constructor', reference: 'fao-radis' }).especes.especes.constructor).toBe('fao-radis');
  });
  it('fichier sans aucune espèce : la première s’ajoute', async () => {
    const d = await ferme({ especes: (x) => x.setIn(['especes'], null) });
    expect(enregistrer(d, LISTE, { [`culture_${cle('Tomate')}`]: 'criiam-tomate' }).especes.especes).toEqual({ Tomate: 'criiam-tomate' });
  });
  it('engrais verts : bornes, vide = inconnu', async () => {
    const d = await ferme();
    for (const x of ['1,4', '-1', 'a']) expect(refuse(d, LISTE, { kc_engrais_vert: x })).toHaveProperty('kc_engrais_vert');
    for (const x of ['0', '1,5']) expect(refuse(d, LISTE, { jours_engrais_vert: x })).toHaveProperty('jours_engrais_vert');
    expect(enregistrer(d, LISTE, { kc_engrais_vert: '0,8', jours_engrais_vert: '' }).especes).toMatchObject({ kc_engrais_vert: 0.8, jours_engrais_vert: null });
  });
});

describe('les méthodes', () => {
  it('chaque sens s’écrit à sa place, l’ancien s’en va', async () => {
    const d = await ferme();
    const a = enregistrer(d, METHODES, { [m('Paille')]: 'retrait', [m('Aspersion')]: 'reprise:aspersion' });
    expect(a.methodes.paillage).not.toHaveProperty('Paille');
    expect(a.methodes.retrait_paillage).toEqual(['Retrait paillage', 'Paille']);
    expect(a.methodes.irrigation).not.toHaveProperty('Aspersion');
    expect(a.methodes.reprise.Aspersion).toEqual({ systeme: 'aspersion', jours: 7 });
    expect(a.v.saisie.changes.map((c) => c.texte)).toContain('Aspersion : pendant 7 jours au départ. Se change ici après l’enregistrement');
    const b = enregistrer(d, METHODES, { [`jours_${cle('Aspersion')}`]: '10', [m('Retrait paillage')]: '', [m('Paille')]: 'paillage:plastique' });
    expect(b.methodes.reprise.Aspersion).toEqual({ systeme: 'aspersion', jours: 10 });
    expect([b.methodes.retrait_paillage, b.methodes.paillage.Paille]).toEqual([[], 'plastique']);
    // Plus une reprise : sa durée part avec elle, même changée en même temps.
    expect(enregistrer(d, METHODES, { [m('Aspersion')]: '', [`jours_${cle('Aspersion')}`]: '12' }).methodes.reprise).not.toHaveProperty('Aspersion');
    for (const x of ['0', '61', '']) expect(refuse(d, METHODES, { [`jours_${cle('Reprise aspersion')}`]: x })).toHaveProperty(`jours_${cle('Reprise aspersion')}`);
    expect(refuse(d, METHODES, { [m('Paille')]: 'irrigation:inconnu' })).toHaveProperty(m('Paille'));
  });
  it('une méthode à deux sens : pas de case, rien de perdu', async () => {
    const d = await ferme({ methodes: (x) => x.setIn(['paillage', 'Aspersion'], 'organique') });
    const s = lireService(ctx(d));
    expect(casesDe(s, 'cultures', METHODES).champs.map((c) => c.id)).not.toContain(m('Aspersion'));
    expect(enregistrer(d, METHODES, { [m('Paille')]: '' }).methodes).toMatchObject({ irrigation: { Aspersion: 'aspersion' }, paillage: { Aspersion: 'organique' } });
  });
});

describe('après la relecture', () => {
  it('engrais vert allumé, nombres vides : la vanne n’aura pas de durée, et c’est dit', async () => {
    const d = await ferme({ zones: (x) => x.setIn(['arroser_engrais_verts'], true), especes: (x) => x.setIn(['kc_engrais_vert'], null) });
    const { v } = essayer(d, C('Fève'), { reference: 'engrais_vert' });
    expect(v.saisie.changes[0]!.consequence).toContain('pas de durée tant que les deux nombres');
  });
  it('un âge à 0, une culture à dates fixes : dits avant d’enregistrer', async () => {
    const d = await ferme();
    const de = (reference: string) => essayer(d, C('Courge'), { reference }).v.saisie.changes[0]!.consequence;
    expect(de('criiam-ail')).toContain('ne donne pas d’eau');
    expect(de('fao-concombre')).not.toContain('Attention');
    expect(de('criiam-artichaut-remontant')).toContain('plusieurs années');
    const a = cultures.find((c) => c.id === 'criiam-artichaut-remontant')!;
    expect(a.curve.shape === 'calendar' && a.curve.establishment !== null && kcParStade(a).startsWith(a.curve.establishment.label)).toBe(true);
  });
  it('une méthode qui va quitter la liste : dit ; une que le plan montre y reste', async () => {
    const sans = await ferme({ plan: false });
    expect(enregistrer(sans, METHODES, { [m('Paille')]: '' }).v.saisie.changes.map((c) => c.texte)).toContainEqual(expect.stringContaining('ne sera plus dans cette liste'));
    expect(casesDe(lireService(ctx(sans)), 'cultures', METHODES).champs.map((c) => c.id)).not.toContain(m('Paille'));
    const avec = await ferme();
    expect(enregistrer(avec, METHODES, { [m('Aspersion')]: '' }).v.saisie.changes).toHaveLength(1);
    expect(casesDe(lireService(ctx(avec)), 'cultures', METHODES).champs.map((c) => c.id)).toContain(m('Aspersion'));
  });
  it('reprise : une ancre YAML ne fait pas changer sa voisine ; ses jours ne sont dits que si elle reste', async () => {
    const d = await ferme();
    const s = lireService(ctx(d));
    const r = s.reglages.cible.methodes.reprise as Record<string, unknown>;
    r['Reprise bis'] = r['Reprise aspersion'];
    const jours = `jours_${cle('Reprise aspersion')}`;
    const cases = casesDe(s, 'cultures', METHODES).champs;
    const v = verifier(ctx(d), s, 'cultures', { ...Object.fromEntries(cases.map((c) => [c.id, c.texte])), [jours]: '2' }, METHODES);
    expect(v.saisie.cible.methodes.reprise).toEqual({ 'Reprise aspersion': { systeme: 'aspersion', jours: 2 }, 'Reprise bis': { systeme: 'aspersion', jours: 7 } });
    expect(v.saisie.changes.map((c) => c.texte)).toEqual(['Reprise aspersion : pendant 7 jours → 2 jours']);
    expect(essayer(d, METHODES, { [jours]: '12', [m('Reprise aspersion')]: 'irrigation:aspersion' }).v.saisie.changes).toHaveLength(1);
  });
  it('tout le reste du fichier est gardé à l’identique, commentaires compris', async () => {
    const d = await ferme();
    const avant = lireActuelle(d);
    const { textes } = enregistrer(d, C('Tomate'), { reference: 'fao-radis' });
    // Seuls les espaces devant un commentaire peuvent changer.
    const net = (x: string) => x.replace(/ +#/g, ' #');
    expect(net(textes.especes)).toBe(net(avant.especes.replace('Tomate: criiam-tomate', 'Tomate: fao-radis')));
    expect({ ...textes, especes: '' }).toEqual({ ...avant, especes: '' });
    const fin = enregistrer(d, METHODES, { [m('Paille')]: 'paillage:plastique' }).textes;
    expect(fin.methodes).toMatch(/Table : nom exact d'une méthode/);
    expect(parse(fin.methodes)).toEqual({ ...parse(avant.methodes), paillage: { ...parse(avant.methodes).paillage, Paille: 'plastique' } });
  });
});

describe('la page', () => {
  it('le parcours par le serveur', async () => {
    const d = await ferme({ especes: (x) => x.setIn(['especes', '<b>Chou</b>'], 'fao-cruciferes') });
    const serveur = creerPage('essai', { racine: d, env: ENV, ecrire: () => {}, maintenant: () => JEUDI });
    await new Promise<void>((r) => serveur.listen(0, '127.0.0.1', r));
    try {
      const { port } = serveur.address() as { port: number };
      const aller = (chemin: string, corps?: URLSearchParams) => fetch(`http://127.0.0.1:${port}${chemin}`, { redirect: 'manual', ...(corps ? { method: 'POST', body: corps } : {}) });
      const html = await (await aller('/cultures')).text();
      for (const t of ['Ressemblances à valider (1)', `href="./cultures?v=${cle('Courge')}"`, 'à rattacher', 'gazon bien arrosé', 'href="./cultures?v=methodes"', 'action="./cultures"']) expect(html).toContain(t);
      expect(html).not.toContain('<b>Chou</b>');
      expect([(await aller('/cultures?v=x')).status, (await aller(`/cultures?v=${cle('partie')}`)).status, (await aller('/cultures?v=methodes')).status]).toEqual([404, 200, 200]);
      const s = lireService(ctx(d));
      const corps = new URLSearchParams({ jeton: /name="jeton" value="([^"]+)"/.exec(html)![1]!, version: s.version, action: 'verifier' });
      const ici = `/cultures?v=${cle('Tomate')}`;
      expect(await (await aller(ici)).text()).toContain('Kc selon l’âge');
      for (const c of casesDe(s, 'cultures', C('Tomate')).champs) corps.append(`f.${c.id}`, c.id === 'reference' ? 'fao-radis' : c.texte);
      const relu = await (await aller(ici, corps)).text();
      for (const t of ['Effet sur l’arrosage', `action="./cultures?v=${cle('Tomate')}"`, 'le recalculer avant de le valider']) expect(relu).toContain(t);
      expect(relu).not.toContain('À BLANC');
      expect(versions(d)).toHaveLength(1);
      corps.set('action', 'enregistrer');
      const fin = await aller(ici, corps);
      expect([fin.status, fin.headers.get('location')]).toEqual([303, './cultures?fait=2']);
    } finally {
      serveur.close();
    }
  });
});
