// Session 9h : heures du calcul et de la proposition réglées ensemble, téléphone, package et tableau de bord préparés par la page.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import type { Zones } from '../src/kc/calcul.ts';
import { chargerPlan } from '../src/otf/charger.ts';
import { heuresEnService, HEURES_PLAN, limiteDimancheMin, lireHeuresPlan } from '../src/plan/heures-plan.ts';
import { prochaineTentative } from '../src/plan/commande.ts';
import { validerSolem } from '../src/plan/solem.ts';
import { champsHa } from '../src/page/champs-ha.ts';
import { lireModele, packageHa, tableauHa } from '../src/page/fichiers-ha.ts';
import { garder, lireService, verifier } from '../src/page/modifier.ts';
import { creerPage } from '../src/page/serveur.ts';
import { prochainCalculPlan, surveiller } from '../src/publication/boucle.ts';
import { lireEnvironnement } from '../src/publication/sujets.ts';
import { lireActuelle } from '../src/reglages/depot.ts';
import { capteurReglages } from '../src/reglages/gestion.ts';
import { appliquerReglages, memoireVide } from '../src/reglages/memoire.ts';
import { migrer } from '../src/reglages/migration.ts';

const RACINE = path.join(import.meta.dirname, '..');
const ENV = { PONT_ENV: 'dev', SOURCE_OTF: 'faux', OTF_SAISON: '2027' };
const JEUDI = new Date('2027-06-17T10:00:00Z');
const dossiers: string[] = [];
const serveurs: Server[] = [];
afterAll(() => { for (const s of serveurs) s.close(); for (const d of dossiers) rmSync(d, { recursive: true, force: true }); });

async function ferme(migre = true): Promise<string> {
  const d = mkdtempSync(path.join(tmpdir(), 'pont-otf-ha-'));
  dossiers.push(d);
  cpSync(path.join(RACINE, 'exemples'), path.join(d, 'exemples'), { recursive: true });
  cpSync(path.join(RACINE, 'config'), path.join(d, 'config'), { recursive: true, filter: (f) => !f.endsWith('.yaml') || f.endsWith('.exemple.yaml') });
  await chargerPlan(ENV, d);
  if (migre) migrer({ racine: d, env: ENV, environnement: 'dev', source: 'faux', maintenant: JEUDI }, false);
  return d;
}
const ctx = (racine: string) => ({ racine, env: ENV, maintenant: JEUDI });
const essayer = (d: string, changes: Record<string, string>) => {
  const s = lireService(ctx(d));
  return { s, v: verifier(ctx(d), s, 'ha', { ...Object.fromEntries(champsHa(s.reglages).champs.map((c) => [c.id, c.texte])), ...changes }) };
};
async function ouvrir(d: string, env: Record<string, string> = ENV) {
  const s = creerPage('essai', { racine: d, env, ecrire: () => undefined, maintenant: () => JEUDI });
  serveurs.push(s);
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const { port } = s.address() as AddressInfo;
  return (chemin: string) => new Promise<{ code: number; texte: string; entetes: Record<string, unknown> }>((ok, ko) => {
    request({ host: '127.0.0.1', port, path: chemin }, (r) => {
      let texte = '';
      r.on('data', (x) => { texte += x; }).on('end', () => ok({ code: r.statusCode!, texte, entetes: r.headers }));
    }).on('error', ko).end();
  });
}
const avec = (h: Record<string, unknown> | unknown) => lireHeuresPlan({ reglages: { heures_plan: h } });

describe('les heures du plan', () => {
  it('absentes : dimanche 18 h et 20 h, mercredi 7 h, comme avant ; mal écrites : les mêmes, toutes ensemble, et dit', () => {
    expect(lireHeuresPlan({ reglages: {} })).toEqual({ heures: HEURES_PLAN, raison: null });
    expect(avec({ mercredi: '06:00' })).toEqual({ heures: { ...HEURES_PLAN, mercredi: '06:00' }, raison: null });
    for (const h of [{ calcul_dimanche: '17:00', proposition_dimanche: '17:30' }, { calcul_dimanche: '14:00' }, { mercredi: '02:30' }, { mercredi: 7 }, { calcul_dimanche: '1:00' }, { autre: '08:00' }, 'non', []]) {
      const r = avec(h);
      expect([JSON.stringify(h), r.heures, r.raison]).toEqual([JSON.stringify(h), HEURES_PLAN, expect.any(String)]);
    }
  });
  it('mal écrites, ou téléphone mal écrit : un avertissement, jamais un plan refusé', () => {
    const solem = parse(readFileSync(path.join(RACINE, 'config', 'solem.exemple.yaml'), 'utf8')) as Record<string, any>;
    const vannes = (solem.programmes as Array<{ stations: Array<{ vanne: string }> }>).flatMap((p) => p.stations.map((s) => s.vanne));
    Object.assign(solem.reglages, { heures_plan: { mercredi: '23:00' }, telephone: 'mon téléphone' });
    const v = validerSolem(solem, vannes);
    expect([v.erreurs, v.solem === null]).toEqual([[], false]);
    expect(v.avertissements.join()).toMatch(/heures_plan.*telephone/s);
  });
  it('le calcul suit les heures réglées ; la dernière tentative reste avant la proposition', () => {
    const h = { calcul_dimanche: '16:30', proposition_dimanche: '17:30', mercredi: '05:45' };
    expect(prochainCalculPlan(new Date('2027-06-15T10:00:00Z'), h).toISOString()).toBe('2027-06-16T03:45:00.000Z');
    expect(prochainCalculPlan(new Date('2027-06-16T03:45:00Z'), h).toISOString()).toBe('2027-06-20T14:30:00.000Z');
    expect([limiteDimancheMin(HEURES_PLAN), limiteDimancheMin(h)]).toEqual([105, 45]);
    const rdv = new Date('2027-06-20T14:30:00Z');
    const apres = (min: number) => prochaineTentative(rdv, 'dimanche', rdv.getTime() + min * 60_000, null, 45)?.toISOString() ?? null;
    expect([apres(0), apres(25), apres(41)]).toEqual(['2027-06-20T14:40:00.000Z', '2027-06-20T15:10:00.000Z', null]);
  });
  it('heure changée pendant l’attente : prise en compte dans la minute, jamais deux calculs, jamais un calcul dans le passé', async () => {
    const lancer = async (change: { a: string; h: Partial<typeof HEURES_PLAN> }, depart: string, fin: string) => {
      let t = Date.parse(depart);
      let h = { ...HEURES_PLAN };
      const faits: string[] = [];
      await surveiller(async () => { faits.push('passage'); }, () => undefined,
        { maintenant: () => t, dormir: async (ms) => { t += ms; if (t >= Date.parse(change.a)) h = { ...HEURES_PLAN, ...change.h }; } },
        () => t < Date.parse(fin),
        [{ nom: 'Calcul du plan', prochain: (a) => prochainCalculPlan(a, h), horaire: () => `${h.calcul_dimanche} ${h.mercredi}`, lancer: async (i) => { faits.push(i.toISOString()); } }]);
      return faits;
    };
    const jour = ['2027-06-20T10:00:00Z', '2027-06-21T00:00:00Z'] as const;
    // Dimanche : 18 h devient 16 h à 15 h, puis 19 h à 17 h.
    expect(await lancer({ a: '2027-06-20T13:00:00Z', h: { calcul_dimanche: '16:00' } }, ...jour)).toEqual(['passage', '2027-06-20T14:00:00.000Z']);
    expect(await lancer({ a: '2027-06-20T15:00:00Z', h: { calcul_dimanche: '19:00' } }, ...jour)).toEqual(['passage', '2027-06-20T17:00:00.000Z']);
    // 18 h devient 15 h à 17 h : trop tard pour aujourd'hui, pas de calcul en retard.
    expect(await lancer({ a: '2027-06-20T15:00:00Z', h: { calcul_dimanche: '15:00' } }, ...jour)).toEqual(['passage']);
  });
  it('le capteur « Réglages » donne à Home Assistant les heures de proposition', async () => {
    const d = await ferme();
    const lire = () => { const c = JSON.parse(capteurReglages({ racine: d, env: ENV, environnement: lireEnvironnement('dev') }).etat.charge) as Record<string, unknown>; return [c.heure_dimanche, c.heure_mercredi, c.interdictions]; };
    const avant = lire();
    expect(avant.slice(0, 2)).toEqual(['20:00', '07:00']);
    const { s, v } = essayer(d, { calcul_dimanche: '16:00', proposition_dimanche: '18:15', mercredi: '06:00' });
    garder(ctx(d), s, v, 'moi');
    // Les interdictions et le repère ne bougent pas : un plan déjà proposé reste valable.
    expect(lire()).toEqual(['18:15', '06:00', avant[2]]);
    expect(heuresEnService(d, ENV)).toEqual({ calcul_dimanche: '16:00', proposition_dimanche: '18:15', mercredi: '06:00' });
  });
});

describe('l’écran « Home Assistant »', () => {
  it('refuse des heures qui ne se tiennent pas et un faux téléphone ; rien ne change ailleurs', async () => {
    const d = await ferme();
    expect(essayer(d, { proposition_dimanche: '18:30' }).v.saisie.refus).toEqual({ proposition_dimanche: expect.stringContaining('au moins 1 h') });
    expect(essayer(d, { mercredi: '03:00' }).v.saisie.refus).toEqual({ mercredi: 'de 05:00 à 11:00 seulement' });
    for (const t of ['notify.notify', 'mobile_app_x', 'notify.mobile_app_X', 'notify.mobile_app_x\n- action: valve.open_valve', 'switch.x']) expect([t, Object.keys(essayer(d, { telephone: t }).v.saisie.refus)]).toEqual([t, ['telephone']]);
    const { s, v } = essayer(d, { telephone: 'notify.mobile_app_essai' });
    expect([v.erreur, v.repereChange, v.eau, v.interdictions]).toEqual([null, false, [], null]);
    garder(ctx(d), s, v, 'moi');
    const { reglages } = parse(lireActuelle(d).solem) as { reglages: Record<string, unknown> };
    expect([reglages.telephone, reglages.heures_plan]).toEqual(['notify.mobile_app_essai', undefined]);
    // Vidé : le réglage disparaît.
    const r = essayer(d, { telephone: '' });
    garder(ctx(d), r.s, r.v, 'moi');
    expect(parse(lireActuelle(d).solem).reglages).not.toHaveProperty('telephone');
  });
  it('un bloc mal écrit est remplacé en entier dès qu’une heure change', async () => {
    for (const abime of [{ mercedi: '06:00' }, { calcul_dimanche: '14:00' }, 'non']) {
      const d = await ferme(false);
      const f = path.join(d, 'config', 'solem.exemple.yaml');
      const y = parse(readFileSync(f, 'utf8')) as { reglages: Record<string, unknown> };
      y.reglages.heures_plan = abime;
      writeFileSync(f, JSON.stringify(y));
      migrer({ racine: d, env: ENV, environnement: 'dev', source: 'faux', maintenant: JEUDI }, false);
      const { s, v } = essayer(d, { mercredi: '06:00' });
      garder(ctx(d), s, v, 'moi');
      expect((parse(lireActuelle(d).solem) as typeof y).reglages.heures_plan).toEqual({ ...HEURES_PLAN, mercredi: '06:00' });
      expect(heuresEnService(d, ENV).mercredi).toBe('06:00');
    }
  });
  it('téléchargements : pas de package sans téléphone ; nom de fichier, contenu, et rien d’autre sous ce chemin', async () => {
    const d = await ferme();
    const demander = await ouvrir(d);
    expect((await demander('/ha')).texte).toContain('choisir d’abord le téléphone');
    expect((await demander('/ha?v=package')).code).toBe(409);
    for (const v of ['solem', '../.env', 'constructor', '']) expect([v, (await demander(`/ha?v=${encodeURIComponent(v)}`)).code]).toEqual([v, 404]);
    const { s, v } = essayer(d, { telephone: 'notify.mobile_app_essai' });
    garder(ctx(d), s, v, 'moi');
    const p = await demander('/ha?v=package');
    expect([p.code, p.entetes['content-disposition'], p.texte.includes('- action: notify.mobile_app_essai\n')]).toEqual([200, 'attachment; filename="ferme_plan_semaine.yaml"', true]);
    const t = await demander('/ha?v=tableau');
    expect([t.code, t.entetes['content-disposition'], parse(t.texte).title]).toEqual([200, 'attachment; filename="ferme_irrigation.yaml"', 'Irrigation']);
    // Un mot de passe recopié dans un réglage ne sort pas.
    const fuite = await ouvrir(d, { ...ENV, MQTT_MOT_DE_PASSE: 'notify.mobile_app_essai' });
    expect((await fuite('/ha?v=package')).code).toBe(500);
  });
});

describe('les fichiers préparés', () => {
  it('package : le modèle, au nom du téléphone près', () => {
    const modele = lireModele('package');
    const t = packageHa(modele, 'notify.mobile_app_essai', '9.9.9');
    expect(JSON.stringify(parse(t))).toBe(JSON.stringify(parse(modele)).replace('notify.mobile_app_exemple', 'notify.mobile_app_essai'));
    expect(t).not.toMatch(/À ADAPTER|mobile_app_exemple/);
    expect(() => packageHa(modele, 'notify.x', '1')).toThrow();
    expect(() => packageHa(modele.replace('# À ADAPTER', ''), 'notify.mobile_app_essai', '1')).toThrow('inattendu');
  });

  const lire = (n: string) => parse(readFileSync(path.join(RACINE, 'config', `${n}.exemple.yaml`), 'utf8')) as Record<string, any>;
  const entites = (v: unknown): string[] => (Array.isArray(v) ? v.flatMap(entites) : v !== null && typeof v === 'object' ? [...(typeof (v as { entity?: unknown }).entity === 'string' ? [(v as { entity: string }).entity] : []), ...Object.values(v).flatMap(entites)] : []);
  const reglages = (t: string) => entites(parse(t)).filter((x) => x.includes('_reglage_') && !x.startsWith('button.')).sort();
  const defsDe = (solem: Record<string, any>, zones: Record<string, any>) => appliquerReglages(memoireVide(), solem, zones as unknown as Zones).definitions;
  const attendues = (d: ReturnType<typeof defsDe>) => d.map((x) => `${x.genre}.pont_otf_reglage_${x.id}`).sort();

  it('tableau : exactement les réglages publiés, ferme en jours « pont » avec nuit, ou presque sans réglage ; le reste ne bouge pas', () => {
    const modele = lireModele('tableau');
    const solem = lire('solem');
    solem.choix_jours = 'pont';
    solem.enchainement.debut = '09:00';
    solem.programmes[2].programme = 'Nuit "é": #1';
    Object.assign(solem.programmes[2], { minutes_min: 2, observation_seulement: false });
    const ref = { interrupteur: solem.programmes[2].interrupteur, programme: solem.programmes[2].programme };
    Object.assign(solem.enchainement, { exclus: [], nuit: { debut: '22:00', fin: '05:30', marge_min: 0, ordre: [ref] } });
    const pleine = defsDe(solem, { ...lire('zones'), semis_direct: { systeme: 'micro_aspersion', jours: 14, types: ['plein_champ'] } });
    const { enchainement: _, ...sansChaine } = lire('solem');
    const petite = defsDe(sansChaine, lire('zones'));
    expect(pleine.length).toBeGreaterThan(petite.length);
    const onglets = (t: string) => JSON.stringify(parse(t).views.slice(0, 2));
    for (const d of [pleine, petite]) {
      const t = tableauHa(modele, d, false, '9.9.9');
      expect(reglages(t)).toEqual(attendues(d));
      expect(onglets(t)).toBe(onglets(modele));
      expect(t).not.toContain('À ADAPTER : une ligne');
      for (const s of parse(t).views[2].sections) expect(s.cards.length).toBeGreaterThan(0);
    }
    const noms = JSON.stringify(parse(tableauHa(modele, pleine, false, '1')));
    expect(noms).toContain('Programmateur B « Nuit \\"é\\": #1 »');
  });
  it('tableau, après la migration : « Annuler le dernier changement », plus « Revenir au fichier »', () => {
    const t = tableauHa(lireModele('tableau'), defsDe(lire('solem'), lire('zones')), true, '1');
    expect(t).toContain('name: Annuler le dernier changement');
    expect(t).toContain('entity: button.pont_otf_reglage_revenir_au_fichier');
    expect(t).not.toMatch(/Revenir au fichier|Effacer TOUS|\(fichier :/);
  });
  it('tableau : un réglage que le modèle ne sait pas ranger est une erreur, jamais un oubli', () => {
    const d = defsDe(lire('solem'), lire('zones'));
    expect(() => tableauHa(lireModele('tableau'), [...d, { ...d[0]!, id: 'tout_neuf' }], false, '1')).toThrow('tout_neuf');
  });
});
