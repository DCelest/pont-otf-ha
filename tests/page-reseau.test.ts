// Session 9i : la porte « reseau » (conteneur à part, sans Home Assistant OS) : éteinte par défaut, mot de passe, essais limités, réseau local.
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { chargerPlan } from '../src/otf/charger.ts';
import { adresseLocale, ATTENTE_MS, creerGardien, ESSAIS_MAX, hoteLocal } from '../src/page/reseau.ts';
import { creerPage } from '../src/page/serveur.ts';
import { versions } from '../src/reglages/depot.ts';
import { migrer } from '../src/reglages/migration.ts';

const RACINE = path.join(import.meta.dirname, '..');
const MOT = 'grenouille-verte-12';
const ENV = { PONT_ENV: 'prod', SOURCE_OTF: 'faux', OTF_SAISON: '2027', PAGE_MOT_DE_PASSE: MOT };
const basic = (nom: string, mot: string) => `Basic ${Buffer.from(`${nom}:${mot}`).toString('base64')}`;
// Composées ici : aucune adresse privée n'est écrite dans un fichier suivi.
const ip = (...n: number[]) => n.join('.');
const dossiers: string[] = [];
const serveurs: Server[] = [];
afterAll(() => { for (const s of serveurs) s.close(); for (const d of dossiers) rmSync(d, { recursive: true, force: true }); });

describe('réseau local seulement', () => {
  it('adresses de la maison acceptées, Internet refusé', () => {
    for (const a of [ip(192, 168, 1, 20), `::ffff:${ip(10, 0, 0, 5)}`, ip(172, 17, 0, 1), ip(172, 31, 0, 1), '127.0.0.1', '::1', 'fd12:3456::1', 'fe80::1%eth0']) expect([a, adresseLocale(a)]).toEqual([a, true]);
    for (const a of [undefined, '', '8.8.8.8', ip(172, 32, 0, 1), ip(172, 15, 0, 1), ip(192, 169, 1, 1), ip(10, 0, 0, 999), '2001:db8::1', 'fd12', 'x']) expect([a, adresseLocale(a)]).toEqual([a, false]);
  });
  it('nom tapé : adresse ou machine de la maison, jamais un domaine d’Internet', () => {
    for (const h of [`${ip(192, 168, 1, 10)}:8099`, 'nas:8099', 'mon-nas.local:8099', 'nas.home.arpa', '[fd12:3456::1]:8099', 'localhost']) expect([h, hoteLocal(h)]).toEqual([h, true]);
    for (const h of [undefined, '', 'pont.example.com', 'exemple.fr:8099', '8.8.8.8:8099', 'nas.local.exemple.fr', 'a b', 'nas:abc']) expect([h, hoteLocal(h)]).toEqual([h, false]);
  });
});

describe('mot de passe', () => {
  it('absent ou court : la page ne s’ouvre pas', () => {
    for (const m of [undefined, '', '   ', 'court', 'onze-signes']) expect(() => creerGardien(m)).toThrow('PAGE_MOT_DE_PASSE');
    expect(() => creerPage('reseau', { racine: RACINE, env: { SOURCE_OTF: 'faux' }, ecrire: () => undefined })).toThrow('PAGE_MOT_DE_PASSE');
  });
  it('cinq erreurs : 15 minutes d’attente pour cette adresse, même avec le bon ; les autres entrent', () => {
    const g = creerGardien(MOT);
    const [a, b] = [ip(192, 168, 1, 20), ip(192, 168, 1, 21)];
    expect(g(a, undefined, 0)).toMatchObject({ code: 401 });
    for (let i = 0; i < ESSAIS_MAX; i += 1) expect(g(a, basic('Camille', 'faux'), i)).toMatchObject({ code: 401 });
    expect(g(a, basic('Camille', MOT), 10)).toMatchObject({ code: 429 });
    expect(g(`::ffff:${a}`, basic('Camille', MOT), 10)).toMatchObject({ code: 429 });
    expect(g(b, basic('Camille', MOT), 10)).toEqual({ nom: 'Camille' });
    expect(g(a, basic('Camille', MOT), ATTENTE_MS + 10)).toEqual({ nom: 'Camille' });
  });
  it('la page demandée sans mot de passe ne compte pas comme une erreur ; un bon mot de passe remet à zéro ; prénom exigé', () => {
    const g = creerGardien(MOT);
    for (let i = 0; i < 20; i += 1) expect(g('::1', undefined, i)).toMatchObject({ code: 401 });
    for (let k = 0; k < 3; k += 1) {
      for (let i = 0; i < ESSAIS_MAX - 1; i += 1) g('::1', basic('x', 'non'), 0);
      expect(g('::1', basic('Zoé', MOT), 0)).toEqual({ nom: 'Zoé' });
    }
    for (const n of ['', '<b>', 'a\nb', 'x'.repeat(41)]) expect(g('::1', basic(n, MOT), 0)).toMatchObject({ code: 401 });
    expect(g('::1', 'Bearer x', 0)).toMatchObject({ code: 401 });
  });
});

describe('la page par cette porte', () => {
  async function ouvrir() {
    const d = mkdtempSync(path.join(tmpdir(), 'pont-otf-ha-'));
    dossiers.push(d);
    cpSync(path.join(RACINE, 'exemples'), path.join(d, 'exemples'), { recursive: true });
    cpSync(path.join(RACINE, 'config'), path.join(d, 'config'), { recursive: true, filter: (f) => !f.endsWith('.yaml') || f.endsWith('.exemple.yaml') });
    await chargerPlan(ENV, d);
    migrer({ racine: d, env: ENV, environnement: 'prod', source: 'faux', maintenant: new Date('2027-06-17T10:00:00Z') }, false);
    const journal: string[] = [];
    const s = creerPage('reseau', { racine: d, env: ENV, ecrire: (l) => journal.push(l), maintenant: () => new Date('2027-06-17T10:00:00Z') });
    serveurs.push(s);
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
    const { port } = s.address() as AddressInfo;
    const demander = (chemin: string, entetes: Record<string, string> = {}, corps?: string) => new Promise<{ code: number; texte: string; entetes: Record<string, unknown> }>((ok, ko) => {
      const q = request({ host: '127.0.0.1', port, path: chemin, method: corps === undefined ? 'GET' : 'POST', headers: { ...entetes, ...(corps === undefined ? {} : { 'Content-Type': 'application/x-www-form-urlencoded' }) } }, (r) => {
        let texte = '';
        r.on('data', (x) => { texte += x; }).on('end', () => ok({ code: r.statusCode!, texte, entetes: r.headers }));
      }).on('error', ko);
      q.end(corps);
    });
    return { d, journal, demander };
  }
  it('sans mot de passe rien n’est montré ; avec, on lit et on enregistre à son nom ; le mot de passe n’est jamais écrit', async () => {
    const { d, journal, demander } = await ouvrir();
    const sans = await demander('/');
    expect([sans.code, sans.entetes['www-authenticate'], sans.texte.includes('Sureau')]).toEqual([401, 'Basic realm="Pont OTF", charset="UTF-8"', false]);
    expect((await demander('/ha?v=tableau')).code).toBe(401);
    expect((await demander('/saison', {}, 'action=enregistrer')).code).toBe(401);
    expect((await demander('/', { Authorization: basic('Camille', MOT), Host: 'pont.example.com' })).code).toBe(403);
    const moi = { Authorization: basic('Camille', MOT) };
    const page = await demander('/ha', moi);
    expect([page.code, page.texte.includes('Connecté : Camille.'), page.texte.includes(MOT)]).toEqual([200, true, false]);
    const cache = (n: string) => new RegExp(`name="${n}" value="([^"]*)"`).exec(page.texte)![1]!;
    const corps = new URLSearchParams({ jeton: cache('jeton'), version: cache('version'), action: 'enregistrer', 'f.calcul_dimanche': '18:00', 'f.proposition_dimanche': '20:00', 'f.mercredi': '06:00', 'f.telephone': '' });
    // Le formulaire d'une personne ne vaut pas pour une autre.
    expect((await demander('/ha', { Authorization: basic('Alix', MOT) }, String(corps))).code).toBe(409);
    const fait = await demander('/ha', moi, String(corps));
    expect([fait.code, versions(d).at(-1)!.par === 'Camille' || versions(d)[0]!.par === 'Camille']).toEqual([303, true]);
    await demander('/', { Authorization: basic('Camille', 'mauvais-mot-secret') });
    expect(journal.join('\n')).toContain('une connexion refusée');
    expect(journal.join('\n')).not.toMatch(new RegExp(`${MOT}|mauvais-mot`));
  });
});

describe('compose.page.yaml : à part, éteint par défaut, sans jeton', () => {
  const c = parse(readFileSync(path.join(RACINE, 'compose.page.yaml'), 'utf8')) as { name: string; services: Record<string, Record<string, any>> };
  it('un seul service, protégé comme le pont, un seul port sur l’adresse de la machine', () => {
    expect([c.name, Object.keys(c.services)]).toEqual(['pont-otf-ha-page', ['page']]);
    const p = c.services.page!;
    expect([p.env_file, p.read_only, p.cap_drop, p.mem_limit, p.security_opt]).toEqual([undefined, true, ['ALL'], '128m', ['no-new-privileges:true']]);
    expect(p.volumes).toEqual(['./donnees:/app/donnees', './config:/app/config:ro']);
    expect(p.ports).toHaveLength(1);
    expect(p.ports[0]).toMatch(/^\$\{PAGE_ADRESSE:\?[^}]+\}:8099:8099$/);
    expect(p.command).toEqual(['node', 'src/page/conteneur.ts']);
    // Les jetons ne passent jamais : seulement « oui » si la ligne est remplie.
    for (const n of ['OTF_API_TOKEN', 'MQTT_URL', 'HA_URL', 'HA_JETON']) expect(p.environment[n]).toBe(`\${${n}:+oui}`);
    expect(p.environment.PAGE_MOT_DE_PASSE).toMatch(/^\$\{PAGE_MOT_DE_PASSE:\?/);
    expect(p.environment).not.toHaveProperty('MQTT_MOT_DE_PASSE');
  });
});
