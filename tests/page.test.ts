// Session 9b : la page « Réglages » en lecture seule, ses deux portes, et l'application Home Assistant d'essai.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parse, parseDocument } from 'yaml';
import { preparerDepot } from '../scripts/application-ha.ts';
import { chargerPlan } from '../src/otf/charger.ts';
import { importerDepose, lireOptions } from '../src/page/application.ts';
import { e, rendre, type NomPage } from '../src/page/ecrans.ts';
import { lireReglages } from '../src/page/lire.ts';
import { creerPage, refus, SUPERVISEUR } from '../src/page/serveur.ts';
import { dossierDepot, versions } from '../src/reglages/depot.ts';
import { exporter, migrer } from '../src/reglages/migration.ts';

const RACINE = path.join(import.meta.dirname, '..');
const ENV = { PONT_ENV: 'dev', SOURCE_OTF: 'faux', OTF_SAISON: '2027' };
const JEUDI = new Date('2027-06-17T10:00:00Z');
const PAGES: Array<NomPage | 'accueil'> = ['accueil', 'semaine', 'vannes', 'programmes', 'types', 'sol', 'cultures', 'saison', 'ha', 'versions'];
const dossiers: string[] = [];
const serveurs: Server[] = [];
afterAll(() => { for (const s of serveurs) s.close(); for (const d of dossiers) rmSync(d, { recursive: true, force: true }); });
function racine(): string {
  const d = mkdtempSync(path.join(tmpdir(), 'pont-otf-page-'));
  dossiers.push(d);
  cpSync(path.join(RACINE, 'exemples'), path.join(d, 'exemples'), { recursive: true });
  cpSync(path.join(RACINE, 'config'), path.join(d, 'config'), { recursive: true, filter: (f) => !f.endsWith('.yaml') || f.endsWith('.exemple.yaml') });
  return d;
}
const changer = (d: string, n: string, chemin: Array<string | number>, v: unknown) => {
  const f = path.join(d, 'config', `${n}.exemple.yaml`);
  const doc = parseDocument(readFileSync(f, 'utf8'));
  doc.setIn(chemin, v);
  writeFileSync(f, doc.toString());
};
async function demander(d: string, chemin: string, o: { env?: Record<string, string>; method?: string; host?: string } = {}) {
  const s = creerPage('essai', { racine: d, env: o.env ?? ENV, ecrire: () => {} });
  serveurs.push(s);
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const { port } = s.address() as AddressInfo;
  return new Promise<{ code: number; texte: string; entetes: Record<string, unknown> }>((ok, ko) => {
    const q = request({ host: '127.0.0.1', port, path: chemin, method: o.method ?? 'GET', headers: { host: o.host ?? `127.0.0.1:${port}` } }, (r) => {
      let texte = '';
      r.on('data', (x) => { texte += x; }).on('end', () => ok({ code: r.statusCode!, texte, entetes: r.headers }));
    });
    q.on('error', ko);
    q.end();
  });
}

describe('les portes', () => {
  it('Home Assistant : le Supervisor seulement, et un utilisateur connecté', () => {
    const u = { 'x-remote-user-id': 'abc' };
    expect(refus('ha', SUPERVISEUR, u)).toBeNull();
    expect(refus('ha', `::ffff:${SUPERVISEUR}`, u)).toBeNull();
    for (const ip of ['127.0.0.1', `${SUPERVISEUR}0`, '', undefined]) expect(refus('ha', ip, u)).toBe('adresse refusée');
    for (const h of [{}, { 'x-remote-user-id': ' ' }]) expect(refus('ha', SUPERVISEUR, h)).toBe('aucun utilisateur connecté');
  });
  it('essai : ce PC seulement, sous son propre nom, jamais en prod', async () => {
    expect(refus('essai', '127.0.0.1', { host: 'localhost:8099' })).toBeNull();
    expect(refus('essai', SUPERVISEUR, { host: 'localhost:8099' })).toBe('adresse refusée');
    for (const host of ['site.example', 'localhost.site.example', undefined]) expect(refus('essai', '127.0.0.1', { host })).toBe('nom de machine refusé');
    expect(() => creerPage('essai', { racine: RACINE, env: { PONT_ENV: 'prod' }, ecrire: () => {} })).toThrow('prod');
    expect((await demander(racine(), '/', { host: 'site.example' })).code).toBe(403);
  });
  it('GET et HEAD, et POST sur quatre écrans seulement ; page inconnue ou chemin tordu : 404', async () => {
    const d = racine();
    for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) expect((await demander(d, '/', { method })).code).toBe(405);
    expect(await demander(d, '/', { method: 'HEAD' })).toMatchObject({ code: 200, texte: '' });
    for (const c of ['/../.env', '/%2e%2e/.env', '/constructor', '/__proto__', '/vannes/x', '/config/zones.yaml']) expect([c, (await demander(d, c)).code]).toEqual([c, 404]);
  });
});

describe('les écrans', () => {
  it('tous s’affichent avec le faux plan : liens relatifs, ni script, ni adresse extérieure', async () => {
    const d = racine();
    await chargerPlan(ENV, d);
    for (const p of PAGES) {
      const r = await demander(d, p === 'accueil' ? '/' : `/${p}`);
      expect([p, r.code]).toEqual([p, 200]);
      expect(r.texte).not.toMatch(/<script|https?:|undefined|NaN|\[object|\son\w+=/i);
      for (const [, lien] of r.texte.matchAll(/href="([^"]*)"/g)) expect(lien).toMatch(/^\.\/[a-z]*(\?v=[0-9a-z]+)?$/);
      expect(r.entetes['content-security-policy']).toMatch(/default-src 'none'.*form-action 'self'/);
    }
    expect(readdirSync(path.join(d, 'donnees'))).toEqual(['plan-otf-faux.json']);
  });
  it('les chiffres viennent des réglages en service', async () => {
    const d = racine();
    await chargerPlan(ENV, d);
    const l = lireReglages(d, ENV);
    expect(rendre(l, 'types')).toMatch(/pendulaire<\/b>.*?14 mm\/h/);
    expect(rendre(l, 'sol')).toContain('44 mm');
    expect(rendre(l, 'vannes')).toContain('Érable 1');
    expect(l.sansReference).toEqual(['Plante-sans-Kc (fictive)']);
    expect(rendre(l, 'accueil')).toContain('1 culture(s) sans Kc');
  });
  it('débit inconnu : « inconnu », jamais 0, et dit sur l’accueil', () => {
    const d = racine();
    changer(d, 'zones', ['systemes', 'aspersion'], null);
    const l = lireReglages(d, ENV);
    expect(rendre(l, 'types')).toMatch(/aspersion<\/b>(<small>[^<]*<\/small>)?<\/div><span>inconnu/);
    expect(rendre(l, 'accueil')).toContain('Débit inconnu pour');
  });
  it('un nom piégé est affiché comme du texte', () => {
    const d = racine();
    changer(d, 'zones', ['vannes', 0, 'jardins_otf', 0], '<img src=x onerror="a()">');
    expect(rendre(lireReglages(d, ENV), 'vannes')).not.toContain('<img');
    expect(e(`<a href='x'>&"`)).toBe('&#60;a href=&#39;x&#39;&#62;&#38;&#34;');
  });
  it('un fichier en erreur : les autres écrans marchent, l’erreur est dite sans chemin de la machine', async () => {
    const d = racine();
    writeFileSync(path.join(d, 'config', 'solem.exemple.yaml'), 'programmes: [');
    const r = await demander(d, '/');
    expect([r.code, r.texte.includes('YAML illisible'), r.texte.includes(e(d))]).toEqual([200, true, false]);
    expect((await demander(d, '/sol')).texte).toContain('44 mm');
    expect((await demander(d, '/programmes')).texte).toContain('Pas lisible');
  });
  it('« ferme » sans fichier de la ferme : jamais les exemples à la place', () => {
    const l = lireReglages(racine(), { ...ENV, SOURCE_OTF: 'vrai', PAGE_COPIE: 'oui' });
    expect([l.zones, l.solem, l.sol, l.especes]).toEqual([null, null, null, null]);
    expect(l.aVerifier.join()).toContain('zones.yaml de la ferme manque');
    expect(rendre(l, 'accueil')).toContain('Aucune copie des réglages de la ferme');
    for (const p of ['semaine', 'vannes', 'programmes', 'types', 'sol', 'cultures', 'saison'] as const) expect([p, rendre(l, p).includes('Pas lisible')]).toEqual([p, true]);
  });
  it('réglages de HA abîmés : aucun « aucun », une interdiction pouvait être dedans ; un avertissement est dit', () => {
    const d = racine();
    mkdirSync(path.join(d, 'donnees'));
    writeFileSync(path.join(d, 'donnees', 'reglages-dev.json'), '{');
    const l = lireReglages(d, ENV);
    expect(l.aVerifier.join()).toContain('abîmé');
    for (const p of ['semaine', 'vannes', 'programmes', 'types', 'saison'] as const) expect([p, rendre(l, p).includes('Pas lisible'), /Aucun|pas d’enchaînement/i.test(rendre(l, p))]).toEqual([p, true, false]);
    const autre = racine();
    changer(autre, 'solem', ['enchainement', 'marge_min'], 'beaucoup');
    expect(lireReglages(autre, ENV).aVerifier.join()).toMatch(/Enchaînement/);
  });
  it('rangement abîmé : rien de config/ n’est montré à la place', () => {
    const d = racine();
    migrer({ racine: d, env: ENV, environnement: 'dev', source: 'faux', maintenant: JEUDI }, false);
    expect(rendre(lireReglages(d, ENV), 'versions')).toContain('Copie de config/');
    writeFileSync(path.join(dossierDepot(d), 'actuelle.json'), '{');
    const l = lireReglages(d, ENV);
    expect([l.zones, l.solem, l.aVerifier.join().includes('abîmé')]).toEqual([null, null, true]);
  });
  it('un mot de passe recopié dans un réglage bloque la page', async () => {
    const d = racine();
    changer(d, 'zones', ['vannes', 0, 'jardins_otf', 0], 'mot-invente');
    const r = await demander(d, '/vannes', { env: { ...ENV, MQTT_MOT_DE_PASSE: 'mot-invente' } });
    expect([r.code, r.texte.includes('mot-invente')]).toEqual([500, false]);
    changer(d, 'zones', ['vannes', 0, 'jardins_otf', 0], 'a&b<c>d');
    expect((await demander(d, '/vannes', { env: { ...ENV, MQTT_MOT_DE_PASSE: 'a&b<c>d' } })).code).toBe(500);
  });
});

describe("l'application Home Assistant d'essai", () => {
  const app = parse(readFileSync(path.join(RACINE, 'deploiement', 'application-ha', 'config.yaml'), 'utf8'));
  it('aucun pouvoir : ni port, ni API, ni MQTT, ni jeton ; administrateurs seulement ; même version que le pont', () => {
    expect(app).toMatchObject({ ingress: true, ingress_port: 8099, panel_admin: true, homeassistant_api: false, hassio_api: false, boot: 'manual', backup: 'cold' });
    for (const cle of ['ports', 'host_network', 'privileged', 'full_access', 'services', 'hassio_role', 'auth_api', 'docker_api', 'devices']) expect(app).not.toHaveProperty(cle);
    expect(app.map).toEqual([{ type: 'app_config', read_only: false, path: '/config' }]);
    expect(Object.keys(app.schema)).toEqual(['reglages', 'saison', 'personnes_autorisees']);
    expect(app.options.personnes_autorisees).toEqual([]);
    expect(app.version).toBe(JSON.parse(readFileSync(path.join(RACINE, 'package.json'), 'utf8')).version);
    // Condition de Domotique : chaque version a son paragraphe, la plus récente en premier.
    expect(/^## (\S+)/m.exec(readFileSync(path.join(RACINE, 'deploiement', 'application-ha', 'CHANGELOG.md'), 'utf8'))![1]).toBe(app.version);
  });
  it('même image Node que le conteneur ; compose.yaml et Dockerfile du NAS ne lancent pas la page', () => {
    const from = (f: string) => /^FROM (\S+)/m.exec(readFileSync(path.join(RACINE, f), 'utf8'))![1];
    expect(from('deploiement/application-ha/Dockerfile')).toBe(from('Dockerfile'));
    for (const f of ['Dockerfile', 'compose.yaml', 'src/index.ts', 'src/publication/commande.ts']) expect(readFileSync(path.join(RACINE, f), 'utf8')).not.toContain('page/');
  });
  it('le dossier préparé ne contient aucun vrai fichier de la ferme', () => {
    const d = racine();
    for (const f of ['package.json', 'package-lock.json', 'LICENSE', 'NOTICE', 'deploiement', 'src', 'docs']) cpSync(path.join(RACINE, f), path.join(d, f), { recursive: true });
    writeFileSync(path.join(d, 'config', 'zones.yaml'), 'secret');
    writeFileSync(path.join(d, '.env'), 'secret');
    mkdirSync(path.join(d, 'prive'));
    preparerDepot(d, path.join(d, 'dist'));
    expect(readdirSync(path.join(d, 'dist')).sort()).toEqual(['pont_otf_ha', 'repository.yaml']);
    const s = path.join(d, 'dist', 'pont_otf_ha');
    expect(readdirSync(s).sort()).toEqual(['CHANGELOG.md', 'Dockerfile', 'LICENSE', 'NOTICE', 'config', 'config.yaml', 'docs', 'exemples', 'package-lock.json', 'package.json', 'src']);
    expect(readdirSync(path.join(s, 'docs', 'ha')).sort()).toEqual(['carte_irrigation.exemple.yaml', 'plan_semaine.exemple.yaml']);
    expect(readdirSync(path.join(s, 'config')).every((f) => f.endsWith('.exemple.yaml'))).toBe(true);
  });
  it('formulaire lu strictement ; export déposé : importé une fois, puis renommé ; refusé : laissé en place', () => {
    const d = racine();
    const f = path.join(d, 'options.json');
    writeFileSync(f, '{"reglages":"exemple","saison":2027,"autre":"x"}');
    const env = lireOptions(f);
    expect(env).toEqual({ SOURCE_OTF: 'faux', OTF_SAISON: '2027', PONT_ENV: 'dev', PAGE_COPIE: 'oui', PAGE_AUTORISES: '' });
    writeFileSync(f, '{"reglages":"exemple","saison":2027,"personnes_autorisees":["marai","abc"]}');
    expect(lireOptions(f).PAGE_AUTORISES).toBe('marai\nabc');
    for (const x of ['"marai"', '[1]', '["a\\nb"]']) {
      writeFileSync(f, `{"reglages":"exemple","saison":2027,"personnes_autorisees":${x}}`);
      expect(() => lireOptions(f)).toThrow('personnes_autorisees');
    }
    writeFileSync(f, '{"reglages":"exemple"}');
    expect(() => lireOptions(f)).toThrow('illisible');
    const depose = path.join(d, 'a-importer.json');
    cpSync(exporter({ racine: d, env, environnement: 'dev', source: 'faux', maintenant: JEUDI }).fichier, depose);
    const lignes: string[] = [];
    importerDepose(d, depose, { ...env, SOURCE_OTF: 'vrai' }, JEUDI, (l) => lignes.push(l));
    expect([lignes.at(-1)!.includes('Import refusé'), existsSync(depose), existsSync(dossierDepot(d))]).toEqual([true, true, false]);
    importerDepose(d, depose, env, JEUDI, (l) => lignes.push(l));
    importerDepose(d, depose, env, JEUDI, (l) => lignes.push(l));
    expect([existsSync(depose), versions(d).length, readdirSync(d).some((x) => x.startsWith('a-importer.importe-'))]).toEqual([false, 1, true]);
  });
});
