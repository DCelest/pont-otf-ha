import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ClientOtf, type Horloge, type RequeteFetch, type ReponseOtf } from '../src/otf/client.ts';
import { ErreurOtf } from '../src/otf/erreurs.ts';
import { diagnostiquerEmplacements, ecrireCache, lireCache, lireEtRanger, lirePlan, resumer, surfaceEmplacement } from '../src/otf/lecture.ts';
import { creerClient, faussesReponses, horlogeVirtuelle, lireSource } from '../src/otf/source.ts';

const RACINE = path.join(import.meta.dirname, '..');
const FAUX = path.join(RACINE, 'exemples', 'otf-faux');
const JETON = 'jeton-secret-de-test-123';

function horloge(): Horloge & { t: () => number } {
  let t = 1000;
  return { maintenant: () => t, dormir: async (ms) => void (t += ms), t: () => t };
}
const rep = (status: number, corps: unknown = {}): ReponseOtf => ({ status, ok: status >= 200 && status < 300, json: async () => corps });

function client(fetchImpl: RequeteFetch, h: Horloge = horloge(), extra: Record<string, unknown> = {}) {
  return new ClientOtf({ jeton: JETON, baseUrl: 'https://faux.invalide/0.1beta/', fetchImpl, horloge: h, ...extra });
}

describe('client OTF : sécurité', () => {
  it('refuse une adresse autre que la vraie sans faux fetch', () => {
    expect(() => new ClientOtf({ jeton: JETON, baseUrl: 'https://autre.exemple/' })).toThrow(ErreurOtf);
  });

  it('refuse un jeton vide', () => {
    expect(() => new ClientOtf({ jeton: '  ' })).toThrowError(/absent/);
  });

  it('envoie GET seulement, avec le jeton en en-tête et jamais dans l\'URL', async () => {
    const vus: { url: string; method: string; auth: string }[] = [];
    const redirections: string[] = [];
    const c = client(async (url, init) => {
      redirections.push(init.redirect);
      vus.push({ url: url.href, method: init.method, auth: init.headers.Authorization ?? '' });
      return rep(200, { 'hydra:member': [], count: 0 });
    });
    await c.me();
    await c.liste('/bedList', { saison: 2027 });
    expect(vus.every((v) => v.method === 'GET')).toBe(true);
    expect(redirections.every((r) => r === 'error')).toBe(true);
    expect(vus.every((v) => v.auth === `Bearer ${JETON}`)).toBe(true);
    expect(vus.some((v) => v.url.includes(JETON))).toBe(false);
    expect(vus[1]?.url).toContain('season=2027');
  });

  it('refuse une route hors liste blanche sans rien envoyer', async () => {
    let appels = 0;
    const c = client(async () => (appels += 1, rep(200)));
    // @ts-expect-error route volontairement hors liste
    await expect(c.liste('/userDelete')).rejects.toMatchObject({ code: 'route-interdite' });
    expect(appels).toBe(0);
  });

  it('les messages d\'erreur ne contiennent jamais le jeton', async () => {
    for (const statut of [401, 429, 500]) {
      const c = client(async () => rep(statut));
      const e = await c.me().catch((x: unknown) => x);
      expect(String((e as Error).message)).not.toContain(JETON);
    }
    const c = client(async () => { throw new Error(`boom ${JETON}`); });
    const e = await c.me().catch((x: unknown) => x);
    expect(String((e as Error).message)).not.toContain(JETON);
  });
});

describe('client OTF : diagnostic des 4xx', () => {
  it("400 : affiche route, paramètres envoyés et message d'OTF", async () => {
    const c = client(async () => rep(400, { message: 'season invalide' }));
    const e = (await c.liste('/seriesList', { saison: 2026, avecCultures: true }).catch((x: unknown) => x)) as ErreurOtf;
    expect(e.code).toBe('statut');
    expect(e.statut).toBe(400);
    expect(e.message).toContain('/seriesList');
    expect(e.message).toContain('season=2026');
    expect(e.message).toContain('withCultivations=1');
    expect(e.message).not.toContain('withCultivations=true');
    expect(e.message).toContain('start=1');
    expect(e.message).toContain('limit=500');
    expect(e.message).toContain('season invalide');
  });

  it('corps coupé à 300 caractères, jeton masqué', async () => {
    const long = `${JETON} ${'x'.repeat(1000)}`;
    const c = client(async () => ({ status: 422, ok: false, json: async () => ({}), text: async () => long }));
    const e = (await c.me().catch((x: unknown) => x)) as ErreurOtf;
    expect(e.message).not.toContain(JETON);
    expect(e.message).toContain('[jeton masqué]');
    const corps = e.message.split("Message d'OTF : ")[1] as string;
    expect(corps.length).toBeLessThanOrEqual(301);
  });

  it('401 et 500 : aucun corps affiché', async () => {
    const e500 = (await client(async () => rep(500, { secret: 'zzz' })).me().catch((x: unknown) => x)) as ErreurOtf;
    expect(e500.message).not.toContain('zzz');
    const e401 = (await client(async () => rep(401, { secret: 'zzz' })).me().catch((x: unknown) => x)) as ErreurOtf;
    expect(e401.message).not.toContain('zzz');
  });
});

describe('client OTF : rythme et erreurs', () => {
  it('au moins 250 ms entre deux départs', async () => {
    const h = horloge();
    const departs: number[] = [];
    const c = client(async () => (departs.push(h.maintenant()), rep(200, { 'hydra:member': [], count: 0 })), h);
    await c.me();
    await c.configuration();
    await c.liste('/zoneList', { saison: 2027 });
    await c.liste('/plantList');
    expect(departs).toHaveLength(4);
    for (let i = 1; i < departs.length; i += 1) expect(departs[i]! - departs[i - 1]!).toBeGreaterThanOrEqual(250);
  });

  it('30 appels par minute : le 31e attend qu\'une place se libère (60 s après le 1er)', async () => {
    const h = horloge(); // départ à t = 1000 ms
    const departs: number[] = [];
    const c = client(async () => (departs.push(h.maintenant()), rep(200, {})), h);
    for (let i = 0; i < 32; i += 1) await c.me();
    expect(departs).toHaveLength(32);
    // Les 30 premiers partent toutes les 250 ms : 1000, 1250, … 8250.
    expect(departs[0]).toBe(1000);
    expect(departs[29]).toBe(1000 + 29 * 250);
    // Le 31e attend la sortie du 1er de la fenêtre : 1000 + 60 000 + 500 de marge.
    expect(departs[30]).toBe(61500);
    // Le 32e attend la sortie du 2e : 1250 + 60 000 + 500.
    expect(departs[31]).toBe(61750);
    // Sur toute fenêtre de 60 s (60 s exclu), jamais plus de 30 départs.
    for (let i = 30; i < departs.length; i += 1) expect(departs[i]! - departs[i - 30]!).toBeGreaterThanOrEqual(60500);
  });

  it('30 appels exactement : aucune attente longue', async () => {
    const h = horloge();
    const c = client(async () => rep(200, {}), h);
    for (let i = 0; i < 30; i += 1) await c.me();
    expect(h.t()).toBe(1000 + 29 * 250);
  });

  it('401 : une seule requête, aucun nouvel essai, même plus tard', async () => {
    let appels = 0;
    const c = client(async () => (appels += 1, rep(401)));
    await expect(c.me()).rejects.toMatchObject({ code: 'jeton-refuse', statut: 401 });
    await expect(c.configuration()).rejects.toMatchObject({ code: 'jeton-refuse' });
    expect(appels).toBe(1);
  });

  it('429 : pause d\'une seconde, lecture abandonnée, aucun nouvel essai', async () => {
    const h = horloge();
    let appels = 0;
    const c = client(async () => (appels += 1, rep(429)), h);
    const avant = h.t();
    await expect(c.me()).rejects.toMatchObject({ code: 'limite-atteinte', statut: 429 });
    expect(appels).toBe(1);
    expect(h.t() - avant).toBeGreaterThanOrEqual(1000);
  });

  it('429 rate_limit_day : affiche le code et Retry-After, sans jeton', async () => {
    const r: ReponseOtf = { ...rep(429), text: async () => `[{"code":"rate_limit_day","x":"${JETON}"}]`, headers: { get: (n) => (n === 'Retry-After' ? '3600' : null) } };
    const e = (await client(async () => r).me().catch((x: unknown) => x)) as ErreurOtf;
    expect(e.code).toBe('limite-atteinte');
    expect(e.message).toContain('rate_limit_day');
    expect(e.message).toContain('Retry-After : 3600 s');
    expect(e.message).not.toContain(JETON);
  });

  it('429 : Retry-After non numérique ignoré', async () => {
    const r: ReponseOtf = { ...rep(429), headers: { get: () => 'abc<script>' } };
    const e = (await client(async () => r).me().catch((x: unknown) => x)) as ErreurOtf;
    expect(e.message).not.toContain('Retry-After');
  });

  it('statut 500 : erreur sans nouvel essai', async () => {
    let appels = 0;
    const c = client(async () => (appels += 1, rep(500)));
    await expect(c.me()).rejects.toMatchObject({ code: 'statut', statut: 500 });
    expect(appels).toBe(1);
  });

  it('réseau en panne', async () => {
    const c = client(async () => { throw new Error('ECONNRESET'); });
    await expect(c.me()).rejects.toMatchObject({ code: 'reseau' });
  });
});

describe('client OTF : pagination', () => {
  const elements = Array.from({ length: 7 }, (_, i) => ({ id: i + 1 }));
  const serveur = (sansPage?: number): RequeteFetch => async (url) => {
    const debut = Number(url.searchParams.get('start')) - 1;
    const limite = Number(url.searchParams.get('limit'));
    if (sansPage !== undefined && debut === sansPage * limite) return rep(200, { 'hydra:member': [], count: 7 });
    return rep(200, { 'hydra:member': elements.slice(debut, debut + limite), count: 7 });
  };

  it('réunit toutes les pages', async () => {
    const c = client(serveur(), horloge(), { taillePage: 3 });
    expect(await c.liste('/zoneList')).toHaveLength(7);
  });

  it('page manquante : la lecture échoue', async () => {
    const c = client(serveur(1), horloge(), { taillePage: 3 });
    await expect(c.liste('/zoneList')).rejects.toMatchObject({ code: 'page-manquante' });
  });

  it('trop de pages : arrêt', async () => {
    const c = client(async () => rep(200, { 'hydra:member': [{ id: 1 }], 'hydra:view': { 'hydra:next': 'x' } }), horloge(), { taillePage: 1, pagesMax: 3 });
    await expect(c.liste('/zoneList')).rejects.toMatchObject({ code: 'trop-de-pages' });
  });

  it('élément sans identifiant ou réponse qui n\'est pas une liste : forme', async () => {
    await expect(client(async () => rep(200, { 'hydra:member': [{ nom: 'x' }], count: 1 })).liste('/zoneList')).rejects.toMatchObject({ code: 'forme' });
    await expect(client(async () => rep(200, { truc: 1 })).liste('/zoneList')).rejects.toMatchObject({ code: 'forme' });
  });
});

describe('lecture du faux plan', () => {
  const lire = (opts = {}) => lirePlan(
    new ClientOtf({ jeton: 'faux', baseUrl: 'https://faux.invalide/0.1beta/', fetchImpl: faussesReponses(FAUX), horloge: horlogeVirtuelle(), ...opts }),
    2027,
  );

  it('compte jardins, planches et séries', async () => {
    const r = resumer(await lire());
    expect(r.jardins).toBe(20);
    expect(r.planches).toBe(320);
    expect(r.series).toBe(11);
    expect(r.nomsJardins[0]).toBe('Érable 1');
  });

  it('lit les méthodes de travail (GET /actionMethodList, liste blanche)', async () => {
    const plan = await lire();
    expect(plan.methodes).toHaveLength(10);
    expect(plan.methodes.map((m) => m.name)).toContain('Reprise aspersion');
  });

  it('donne le même résultat en plusieurs petites pages', async () => {
    const r = resumer(await lire({ taillePage: 50 }));
    expect(r.planches).toBe(320);
  });

  it('saison absente de /configuration : refusée', async () => {
    const c = creerClient('faux', {}, RACINE);
    await expect(lirePlan(c, 2035)).rejects.toMatchObject({ code: 'saison-indisponible' });
  });

  it('emplacement de série inconnue : compté, la lecture continue', async () => {
    const plan = await lire();
    plan.emplacements[0]! = { ...plan.emplacements[0]!, series: 9999 };
    const base = diagnostiquerEmplacements(await lire());
    const d = diagnostiquerEmplacements(plan);
    expect(d.serieInconnue).toBe(1);
    expect(base.serieInconnue).toBe(0);
  });

  it('emplacement sans série : compté', async () => {
    const plan = await lire();
    plan.emplacements.push({ id: 90001, series: null, bed: null, plot: 1 });
    expect(diagnostiquerEmplacements(plan).sansSerie).toBe(1);
  });

  it('série d\'une autre saison : traitée comme inconnue (filtre season)', async () => {
    const plan = await lire();
    plan.series[0]! = { ...plan.series[0]!, season: 2024 }; // saison non lue (lues : 2026 et 2027)
    const idSerie = plan.series[0]!.id;
    const attendu = plan.emplacements.filter((e) => e.series === idSerie).length;
    expect(attendu).toBeGreaterThan(0);
    expect(diagnostiquerEmplacements(plan).serieInconnue).toBe(attendu);
  });

  it('planche absente de /bedList : culture sur jardin entier, surface = area', async () => {
    const plan = await lire();
    plan.emplacements.push({ id: 90002, series: plan.series[0]!.id, bed: 99999, plot: plan.jardins[0]!.id, area: 120 });
    plan.emplacements.push({ id: 90003, series: plan.series[0]!.id, bed: null, plot: plan.jardins[0]!.id, area: 30 });
    const d = diagnostiquerEmplacements(plan);
    expect(d.surJardinEntier).toBe(3); // + la fève du faux plan
    expect(d.jardinInconnu).toBe(0);
    expect(d.cultures).toHaveLength(2);
    const c = d.cultures.find((x) => x.jardin === plan.jardins[0]!.name);
    expect(c).toMatchObject({ surfaceM2: 150 });
    expect(c!.especes.length).toBeGreaterThan(0);
  });

  it('surface d\'un emplacement : area, sinon longueur × largeur (cm), sinon inconnue (jamais 0)', () => {
    expect(surfaceEmplacement({ area: 12.5 })).toBe(12.5);
    // Hypothèse « width en cm » à confirmer (SPEC § 3) : ce chiffre changera si OTF dit autre chose.
    expect(surfaceEmplacement({ length: 30, width: 75 })).toBe(22.5);
    expect(surfaceEmplacement({ area: null, length: 10, width: 100 })).toBe(10);
    expect(surfaceEmplacement({ length: 30 })).toBeNull();
    expect(surfaceEmplacement({})).toBeNull();
  });

  it('une surface inconnue rend le total du jardin inconnu', async () => {
    const plan = await lire();
    const serie = plan.series[0]!.id;
    plan.emplacements.push({ id: 90004, series: serie, bed: 99999, plot: plan.jardins[0]!.id, area: 10 });
    plan.emplacements.push({ id: 90005, series: serie, bed: 99999, plot: plan.jardins[0]!.id });
    const d = diagnostiquerEmplacements(plan);
    expect(d.surJardinEntier).toBe(3);
    expect(d.cultures.find((x) => x.jardin === plan.jardins[0]!.name)!.surfaceM2).toBeNull();
  });

  it('planche absente et jardin absent de /plotList : jardin inconnu', async () => {
    const plan = await lire();
    plan.emplacements.push({ id: 90006, series: plan.series[0]!.id, bed: 99999, plot: 88888, area: 5 });
    plan.emplacements.push({ id: 90007, series: plan.series[0]!.id, bed: 99999, area: 5 });
    const d = diagnostiquerEmplacements(plan);
    expect(d.jardinInconnu).toBe(2);
    expect(d.surJardinEntier).toBe(1); // la fève du faux plan seulement
  });

  it('emplacement illisible : la lecture est refusée', async () => {
    const base = faussesReponses(FAUX);
    const abime: RequeteFetch = async (url, init) => {
      const r = await base(url, init);
      if (url.pathname.endsWith('/placeList')) {
        const corps = (await r.json()) as { 'hydra:member': unknown[]; count: number };
        corps['hydra:member'] = [null, ...corps['hydra:member']];
        return rep(200, corps);
      }
      return r;
    };
    const c = new ClientOtf({ jeton: 'faux', baseUrl: 'https://faux.invalide/0.1beta/', fetchImpl: abime, horloge: horlogeVirtuelle() });
    await expect(lirePlan(c, 2027)).rejects.toMatchObject({ code: 'forme' });
  });

  it('deux emplacements de la même série sur un jardin : surfaces additionnées ; série sans cultures : espèce inconnue', async () => {
    const plan = await lire();
    plan.series[0] = { ...plan.series[0]!, cultivations: [] };
    const serie = plan.series[0].id;
    plan.emplacements.push({ id: 90008, series: serie, bed: 99999, plot: plan.jardins[0]!.id, length: 30, width: 75 });
    plan.emplacements.push({ id: 90009, series: serie, bed: 99999, plot: plan.jardins[0]!.id, length: 10, width: 100 });
    const d = diagnostiquerEmplacements(plan);
    expect(d.cultures).toHaveLength(2);
    const c = d.cultures.find((x) => x.jardin === plan.jardins[0]!.name)!;
    expect(c.surfaceM2).toBe(32.5);
    expect(c.especes).toEqual([]);
  });

  it('faux plan intact : une seule culture sur jardin entier (la fève), rien d\'autre à signaler', async () => {
    const d = diagnostiquerEmplacements(await lire());
    expect(d).toMatchObject({ sansSerie: 0, serieInconnue: 0, surJardinEntier: 1, jardinInconnu: 0 });
    expect(d.cultures).toEqual([{ jardin: 'Frêne 2', especes: ['Fève'], surfaceM2: 200 }]);
  });

  it('une lecture qui échoue en cours de route (429 sur /bedList) ne donne aucun plan', async () => {
    const base = faussesReponses(FAUX);
    const f: RequeteFetch = (url, init) => (url.pathname.endsWith('/bedList') ? Promise.resolve(rep(429)) : base(url, init));
    const c = new ClientOtf({ jeton: 'faux', baseUrl: 'https://faux.invalide/0.1beta/', fetchImpl: f, horloge: horlogeVirtuelle() });
    await expect(lirePlan(c, 2027)).rejects.toMatchObject({ code: 'limite-atteinte' });
  });
});

describe('cache', () => {
  it('écrit puis relit ; un fichier absent ou abîmé donne null', async () => {
    const dossier = mkdtempSync(path.join(tmpdir(), 'pont-otf-'));
    const fichier = path.join(dossier, 'sous', 'plan.json');
    expect(lireCache(fichier)).toBeNull();
    const plan = await lirePlan(creerClient('faux', {}, RACINE), 2027, () => new Date('2027-01-01T00:00:00Z'));
    ecrireCache(plan, fichier);
    expect(lireCache(fichier)?.lueLe).toBe('2027-01-01T00:00:00.000Z');
    writeFileSync(fichier, '{ pas du json', 'utf8');
    expect(lireCache(fichier)).toBeNull();
    // Cache d'avant l'étape 4, sans méthodes : refusé, le plan sera relu.
    const { methodes: _m, ...ancien } = plan;
    writeFileSync(fichier, JSON.stringify(ancien), 'utf8');
    expect(lireCache(fichier)).toBeNull();
  });

  it('une lecture échouée laisse le cache intact (le code de lecture n\'écrit jamais)', async () => {
    const dossier = mkdtempSync(path.join(tmpdir(), 'pont-otf-'));
    const fichier = path.join(dossier, 'plan.json');
    writeFileSync(fichier, '{"ancien":true}', 'utf8');
    const c = new ClientOtf({ jeton: 'x', baseUrl: 'https://faux.invalide/0.1beta/', fetchImpl: async () => rep(401), horloge: horlogeVirtuelle() });
    await expect(lirePlan(c, 2027)).rejects.toBeInstanceOf(ErreurOtf);
    expect(readFileSync(fichier, 'utf8')).toBe('{"ancien":true}');
  });
});

describe('/me : une seule ferme', () => {
  const ferme = { id: 1, name: 'A' };
  const tester = async (me: unknown) => {
    const base = faussesReponses(FAUX);
    const f: RequeteFetch = (url, init) => (url.pathname.endsWith('/me') ? Promise.resolve(rep(200, me)) : base(url, init));
    const c = new ClientOtf({ jeton: 'x', baseUrl: 'https://faux.invalide/0.1beta/', fetchImpl: f, horloge: horlogeVirtuelle() });
    return lirePlan(c, 2027);
  };

  it('deux fermes : lecture refusée avec un message clair, sans jeton', async () => {
    const e = await tester([ferme, { id: 2, name: 'B' }]).catch((x: unknown) => x);
    expect(e).toMatchObject({ code: 'ferme-ambigue' });
    expect((e as Error).message).toMatch(/2 fermes/);
  });

  it('deux fermes dans hydra:member : refusé', async () => {
    await expect(tester({ 'hydra:member': [ferme, { id: 2 }] })).rejects.toMatchObject({ code: 'ferme-ambigue' });
  });

  it('aucune ferme : refusé', async () => {
    await expect(tester([])).rejects.toMatchObject({ code: 'ferme-ambigue' });
  });

  it('une ferme (objet ou liste d\'un élément) : acceptée', async () => {
    expect((await tester(ferme)).ferme).toEqual(ferme);
    expect((await tester([ferme])).ferme).toEqual(ferme);
  });

  it('refus : le cache ancien reste intact', async () => {
    const dossier = mkdtempSync(path.join(tmpdir(), 'pont-otf-'));
    const fichier = path.join(dossier, 'plan.json');
    writeFileSync(fichier, '{"ancien":true}', 'utf8');
    const base = faussesReponses(FAUX);
    const f: RequeteFetch = (url, init) => (url.pathname.endsWith('/me') ? Promise.resolve(rep(200, [ferme, { id: 2 }])) : base(url, init));
    const c = new ClientOtf({ jeton: 'x', baseUrl: 'https://faux.invalide/0.1beta/', fetchImpl: f, horloge: horlogeVirtuelle() });
    await expect(lireEtRanger(c, 2027, fichier)).rejects.toMatchObject({ code: 'ferme-ambigue' });
    expect(readFileSync(fichier, 'utf8')).toBe('{"ancien":true}');
  });
});

describe('lire puis ranger', () => {
  it('un échec (401 au milieu de la lecture) laisse le cache ancien intact', async () => {
    const dossier = mkdtempSync(path.join(tmpdir(), 'pont-otf-'));
    const fichier = path.join(dossier, 'plan.json');
    writeFileSync(fichier, '{"ancien":true}', 'utf8');
    const base = faussesReponses(FAUX);
    const f: RequeteFetch = (url, init) => (url.pathname.endsWith('/placeList') ? Promise.resolve(rep(401)) : base(url, init));
    const c = new ClientOtf({ jeton: 'x', baseUrl: 'https://faux.invalide/0.1beta/', fetchImpl: f, horloge: horlogeVirtuelle() });
    await expect(lireEtRanger(c, 2027, fichier)).rejects.toMatchObject({ code: 'jeton-refuse' });
    expect(readFileSync(fichier, 'utf8')).toBe('{"ancien":true}');
  });

  it('un succès remplace le cache', async () => {
    const dossier = mkdtempSync(path.join(tmpdir(), 'pont-otf-'));
    const fichier = path.join(dossier, 'plan.json');
    writeFileSync(fichier, '{"ancien":true}', 'utf8');
    await lireEtRanger(creerClient('faux', {}, RACINE), 2027, fichier);
    expect(lireCache(fichier)?.saison).toBe(2027);
  });

  it('un cache JSON valide mais tronqué est refusé', () => {
    const dossier = mkdtempSync(path.join(tmpdir(), 'pont-otf-'));
    const fichier = path.join(dossier, 'plan.json');
    writeFileSync(fichier, '{"lueLe":"2027-01-01T00:00:00Z","saison":2027,"zones":[]}', 'utf8');
    expect(lireCache(fichier)).toBeNull();
  });
});

describe('choix de la source', () => {
  it('faux par défaut, vrai accepté, autre refusé', () => {
    expect(lireSource(undefined)).toBe('faux');
    expect(lireSource('vrai')).toBe('vrai');
    expect(() => lireSource('peut-être')).toThrow();
  });

  it('vrai sans jeton : refusé avant tout appel', () => {
    expect(() => creerClient('vrai', { OTF_API_TOKEN: '' }, RACINE)).toThrowError(/OTF_API_TOKEN/);
  });
});
