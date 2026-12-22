// Session 9c : modifier dans la page. Qui le peut, ce qui est refusé, l'effet montré avant, et ce qui est vraiment enregistré.
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parse, parseDocument } from 'yaml';
import { chargerPlan } from '../src/otf/charger.ts';
import { champs, lireSaisie, type PageSimple } from '../src/page/champs.ts';
import { culturesGardees, garder, lireService, verifier } from '../src/page/modifier.ts';
import { CORPS_MAX, SUPERVISEUR, creerPage, personne } from '../src/page/serveur.ts';
import { lireActuelle, versions } from '../src/reglages/depot.ts';
import { migrer } from '../src/reglages/migration.ts';

const RACINE = path.join(import.meta.dirname, '..');
const ENV = { PONT_ENV: 'dev', SOURCE_OTF: 'faux', OTF_SAISON: '2027' };
const JEUDI = new Date('2027-06-17T10:00:00Z');
const dossiers: string[] = [];
const serveurs: Server[] = [];
afterAll(() => { for (const s of serveurs) s.close(); for (const d of dossiers) rmSync(d, { recursive: true, force: true }); });

type Doc = ReturnType<typeof parseDocument>;
/** Une ferme inventée. `pont` : le pont choisit les jours, et la levée des semis directs est activée. */
async function ferme(o: { pont?: boolean; migre?: boolean; plan?: boolean; zones?: (d: Doc) => void } = {}): Promise<string> {
  const d = mkdtempSync(path.join(tmpdir(), 'pont-otf-modif-'));
  dossiers.push(d);
  cpSync(path.join(RACINE, 'exemples'), path.join(d, 'exemples'), { recursive: true });
  cpSync(path.join(RACINE, 'config'), path.join(d, 'config'), { recursive: true, filter: (f) => !f.endsWith('.yaml') || f.endsWith('.exemple.yaml') });
  const changer = (n: string, f: (doc: Doc) => void) => {
    const fichier = path.join(d, 'config', `${n}.exemple.yaml`);
    const doc = parseDocument(readFileSync(fichier, 'utf8'));
    f(doc);
    writeFileSync(fichier, doc.toString());
  };
  if (o.pont) {
    changer('solem', (x) => { x.setIn(['choix_jours'], 'pont'); x.setIn(['enchainement', 'debut'], '09:00'); });
    changer('zones', (x) => x.setIn(['semis_direct'], x.createNode({ systeme: 'micro_aspersion', jours: 14, types: ['plein_champ'] })));
  }
  if (o.zones) changer('zones', o.zones);
  if (o.plan !== false) await chargerPlan(ENV, d);
  if (o.migre !== false) migrer({ racine: d, env: ENV, environnement: 'dev', source: 'faux', maintenant: JEUDI }, false);
  return d;
}
const ctx = (racine: string) => ({ racine, env: ENV, maintenant: JEUDI });
const essayer = (d: string, page: PageSimple, changes: Record<string, string>) => {
  const s = lireService(ctx(d));
  const valeurs = { ...Object.fromEntries(champs(page, s.reglages).map((c) => [c.id, c.texte])), ...changes };
  return { s, v: verifier(ctx(d), s, page, valeurs) };
};
const zonesDe = (d: string) => parse(lireActuelle(d).zones);

/** Un serveur « essai » gardé ouvert (le jeton ne vaut que pour lui). */
async function ouvrir(d: string, env: Record<string, string> = ENV, ha?: Record<string, string>) {
  const journal: string[] = [];
  const s = creerPage(ha ? 'ha' : 'essai', { racine: d, env, ecrire: (l) => journal.push(l), maintenant: () => JEUDI });
  // Porte « ha » : la connexion se fait passer pour le Supervisor.
  if (ha) s.on('connection', (x) => Object.defineProperty(x, 'remoteAddress', { value: SUPERVISEUR }));
  serveurs.push(s);
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const { port } = s.address() as AddressInfo;
  const demander = (chemin: string, corps?: string, type = 'application/x-www-form-urlencoded') => new Promise<{ code: number; texte: string; aller: string | undefined }>((ok, ko) => {
    const q = request({ host: '127.0.0.1', port, path: chemin, method: corps === undefined ? 'GET' : 'POST', headers: { host: `127.0.0.1:${port}`, ...ha, ...(corps === undefined ? {} : { 'content-type': type, 'content-length': String(Buffer.byteLength(corps)) }) } }, (r) => {
      let texte = '';
      r.on('data', (x) => { texte += x; }).on('end', () => ok({ code: r.statusCode!, texte, aller: r.headers.location }));
    });
    q.on('error', ko);
    q.end(corps);
  });
  return { demander, journal };
}
/** Ce qu'un navigateur enverrait depuis ce HTML. */
function remplir(html: string, action: string, changes: Record<string, string> = {}): string {
  const lire = (t: string) => t.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
  const attribut = (balise: string, nom: string) => { const m = new RegExp(`\\s${nom}="([^"]*)"`).exec(balise); return m ? lire(m[1]!) : null; };
  const p = new URLSearchParams();
  const formulaire = /<form[\s\S]*<\/form>/.exec(html)![0];
  for (const [balise] of formulaire.matchAll(/<input[^>]*>|<select[\s\S]*?<\/select>/g)) {
    const nom = attribut(balise, 'name')!;
    const id = nom.replace(/^f\./, '');
    if (balise.startsWith('<select')) p.append(nom, changes[id] ?? attribut(/<option[^>]*selected[^>]*>/.exec(balise)![0], 'value')!);
    else if (attribut(balise, 'type') === 'checkbox') { if ((changes[id] ?? (/ checked/.test(balise) ? 'oui' : 'non')) === 'oui') p.append(nom, 'oui'); }
    else p.append(nom, attribut(balise, 'type') === 'hidden' ? attribut(balise, 'value')! : changes[id] ?? attribut(balise, 'value')!);
  }
  p.append('action', action);
  return p.toString();
}

describe('qui peut modifier', () => {
  it('Home Assistant : la liste seulement, par nom d’utilisateur ou identifiant, jamais par le nom affiché ; vide : personne', () => {
    const h = { 'x-remote-user-id': 'ID1', 'x-remote-user-name': 'Marai', 'x-remote-user-display-name': 'Chef' };
    const peut = (liste: string | undefined, entetes: Record<string, string> = h) => personne('ha', entetes, { PAGE_AUTORISES: liste }).autorisee;
    expect([peut('marai'), peut('autre\nid1'), peut(' MARAI ')]).toEqual([true, true, true]);
    expect([peut(''), peut(undefined), peut(' \n '), peut('chef'), peut('mara'), peut('marai,autre')]).toEqual([false, false, false, false, false, false]);
    // Sans nom d'utilisateur : l'identifiant seul, et une ligne vide de la liste ne laisse entrer personne.
    expect([peut('\n', { 'x-remote-user-id': 'ID1' }), peut('id1', { 'x-remote-user-id': 'ID1' })]).toEqual([false, true]);
    expect(personne('ha', { 'x-remote-user-id': 'x', 'x-remote-user-name': Buffer.from('Zoé').toString('latin1') }, { PAGE_AUTORISES: 'zoé' })).toEqual({ id: 'x', nom: 'Zoé', autorisee: true });
  });
  it('POST : ni jeton faux, ni jeton d’avant un redémarrage, ni autre format, ni formulaire énorme, ni écran en lecture seule', async () => {
    const d = await ferme();
    const { demander } = await ouvrir(d);
    const autre = await ouvrir(d);
    const corps = remplir((await demander('/sol')).texte, 'enregistrer', { reserve_jardin: '90' });
    expect((await demander('/sol', corps.replace(/jeton=[^&]*/, 'jeton=x'))).code).toBe(409);
    expect((await autre.demander('/sol', corps)).code).toBe(409);
    expect((await demander('/sol', corps, 'text/plain')).code).toBe(415);
    expect((await demander('/sol', corps.replace('action=enregistrer', 'action=autre'))).code).toBe(400);
    expect((await demander('/sol', `${corps}&f.cible=1`)).code).toBe(400);
    for (const p of ['/', '/programmes', '/cultures', '/versions']) expect([p, (await demander(p, corps)).code]).toEqual([p, 405]);
    await demander('/sol', `${corps}&x=${'a'.repeat(CORPS_MAX)}`).then((r) => expect(r.code).toBe(413), () => undefined);
    expect(versions(d)).toHaveLength(1);
  });
});

describe('dans Home Assistant', () => {
  const LUI = { 'x-remote-user-id': 'id1', 'x-remote-user-name': 'marai' };
  it('POST d’une personne pas dans la liste : 403, rien d’écrit ; dans la liste : enregistré à son nom', async () => {
    const d = await ferme();
    const [ferme1, ouverte] = [await ouvrir(d, ENV, LUI), await ouvrir(d, { ...ENV, PAGE_AUTORISES: 'marai' }, LUI)];
    const vue = (await ferme1.demander('/sol')).texte;
    expect([vue.includes('<form'), vue.includes('personnes_autorisees')]).toEqual([false, true]);
    const corps = remplir((await ouverte.demander('/sol')).texte, 'enregistrer', { reserve_jardin: '90' });
    expect((await ferme1.demander('/sol', corps)).code).toBe(403);
    expect(versions(d)).toHaveLength(1);
    expect((await ouverte.demander('/sol', corps)).code).toBe(303);
    expect(versions(d).at(-1)).toMatchObject({ qui: 'page', par: 'marai' });
  });
  it('réglages devenus illisibles pendant la saisie : une réponse et une ligne au journal, pas une attente sans fin', async () => {
    const d = await ferme();
    const { demander, journal } = await ouvrir(d);
    const corps = remplir((await demander('/sol')).texte, 'enregistrer', { reserve_jardin: '90' });
    writeFileSync(path.join(d, 'donnees', 'config', 'actuelle.json'), '{');
    expect((await demander('/sol', corps)).code).toBe(500);
    expect(journal).toHaveLength(1);
  });
});

describe('vérifier, puis enregistrer', () => {
  it('le parcours entier : vérifier n’écrit rien ; enregistrer fait une version, avec qui et quoi ; les commentaires restent', async () => {
    const d = await ferme();
    const { demander, journal } = await ouvrir(d);
    const commentaire = '# intensité en mm/h sur la surface arrosée';
    expect(lireActuelle(d).zones).toContain(commentaire);
    const vue = await demander('/types', remplir((await demander('/types')).texte, 'verifier', { debit_2: '10,5' }));
    expect(vue.code).toBe(200);
    expect(vue.texte).toContain('aspersion, Débit : 8 mm/h → 10,5 mm/h');
    expect(versions(d)).toHaveLength(1);
    const fait = await demander('/types', remplir(vue.texte, 'enregistrer'));
    expect([fait.code, fait.aller]).toEqual([303, './types?fait=2']);
    expect(zonesDe(d).systemes).toEqual({ goutte_planche: 15, goutte_verger: 4, aspersion: 10.5, micro_aspersion: 25, pendulaire: 14 });
    expect(lireActuelle(d).zones).toContain(commentaire);
    expect(versions(d).at(-1)).toMatchObject({ numero: 2, qui: 'page', par: 'ce PC', quoi: ['aspersion, Débit : 8 mm/h → 10,5 mm/h'] });
    expect((await demander('/types?fait=2')).texte).toContain('version 2');
    expect((await demander('/types?fait=<b>')).texte).not.toContain('Enregistré');
    expect(journal.join()).toContain('version 2 enregistrée');
    // Le même formulaire renvoyé : les réglages ont changé, refus.
    expect((await demander('/types', remplir(vue.texte, 'enregistrer'))).code).toBe(409);
    expect(versions(d)).toHaveLength(2);
  });
  it('« Corriger » rend les valeurs tapées ; une case refusée est dite et rien n’est enregistré', async () => {
    const d = await ferme();
    const { demander } = await ouvrir(d);
    const depart = (await demander('/sol')).texte;
    const vue = await demander('/sol', remplir(depart, 'verifier', { reserve_jardin: '95' }));
    expect((await demander('/sol', remplir(vue.texte, 'corriger'))).texte).toMatch(/id="reserve_jardin" value="95"/);
    for (const [v, dit] of [['0', 'de 5 à 500'], ['', 'un nombre est attendu'], ['-3', 'un nombre est attendu'], ['1e2', 'un nombre est attendu']] as const) {
      const r = await demander('/sol', remplir(depart, 'enregistrer', { [v === '' ? 'part_facile' : 'reserve_jardin']: v }));
      expect([v, r.code, r.texte.includes(dit)]).toEqual([v, 422, true]);
    }
    expect((await demander('/sol', remplir(depart, 'enregistrer'))).texte).toContain('Rien n’a changé');
    expect((await demander('/sol', remplir(depart, 'enregistrer', { cible: '0,6' }).replace(/&f\.part_facile=[^&]*/, ''))).texte).toContain('case absente');
    expect(versions(d)).toHaveLength(1);
  });
  it('sans la migration : l’effet se voit, rien ne s’enregistre, config/ et donnees/ ne bougent pas', async () => {
    const d = await ferme({ migre: false });
    const avant = readFileSync(path.join(d, 'config', 'sol.exemple.yaml'), 'utf8');
    const { demander } = await ouvrir(d);
    const depart = (await demander('/sol')).texte;
    expect(depart).toContain('sans enregistrer');
    const vue = await demander('/sol', remplir(depart, 'verifier', { reserve_jardin: '95' }));
    expect([vue.texte.includes('vide (valeur prudente, 44 mm) → 95 mm'), vue.texte.includes('value="enregistrer"')]).toEqual([true, false]);
    const force = await demander('/sol', remplir(vue.texte, 'enregistrer'));
    expect([force.code, force.texte.includes('migration')]).toEqual([409, true]);
    expect([readFileSync(path.join(d, 'config', 'sol.exemple.yaml'), 'utf8') === avant, existsSync(path.join(d, 'donnees', 'config'))]).toEqual([true, false]);
    expect(readdirSync(path.join(d, 'donnees'))).toEqual(['plan-otf-faux.json']);
  });
  it('un changement commencé dans Home Assistant : la page n’enregistre pas par-dessus', async () => {
    const d = await ferme({ pont: true });
    writeFileSync(path.join(d, 'donnees', 'reglages-dev.json'), JSON.stringify({ version: 1, valeurs: { debut_jour: { valeur: '21:00', le: JEUDI.toISOString(), fichier: '09:00' } }, complets: { heures: {} } }));
    const { s, v } = essayer(d, 'sol', { reserve_jardin: '95' });
    expect(s.blocage).toContain("n'est pas fini");
    expect(() => garder(ctx(d), s, v, 'x')).toThrow("n'est pas fini");
  });
  it('des heures qui ne vont pas ensemble : refusées, avec la raison', async () => {
    const d = await ferme({ pont: true });
    expect(essayer(d, 'semaine', { heure_limite: '08:00' }).v).toMatchObject({ textes: null, erreur: expect.stringContaining('doit venir après') });
    expect(essayer(d, 'semaine', { plage_active: 'oui' }).v.erreur).toContain('plage_interdite');
    const tous = Object.fromEntries(['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'].map((j) => [`interdit_${j}`, 'oui']));
    expect(essayer(d, 'semaine', tous).v.erreur).toContain('au moins un jour');
    // Les deux heures changées ensemble passent, alors qu'une seule serait refusée.
    const { s, v } = essayer(d, 'semaine', { debut_jour: '06:00', heure_limite: '08:30', plage_de: '10:00', plage_a: '18:00', plage_active: 'oui', interdit_lundi: 'oui' });
    expect(v.interdictions!.apres).toBe('heure limite 08:30 ; jours interdits : lundi ; plage interdite : 10:00 → 18:00');
    garder(ctx(d), s, v, 'x');
    expect(parse(lireActuelle(d).solem)).toMatchObject({ enchainement: { debut: '06:00', heure_limite: '08:30', plage_interdite: { de: '10:00', a: '18:00', active: true } }, frequence: { jours_interdits: ['lundi'] } });
  });
});

describe("l'effet montré avant d'enregistrer", () => {
  it('serre : débit 14 → 28 mm/h, deux fois moins de minutes ; le plafond qui manque d’eau est dit', async () => {
    const d = await ferme({ pont: true });
    const { apercu } = essayer(d, 'types', { debit_4: '28' }).v;
    const serre = apercu!.lignes.find((l) => l.nom.startsWith('Érable 1') && !l.nom.includes('mm d’eau'))!;
    const minutes = (t: string) => Number(/^(\d+) min/.exec(t)![1]);
    const arrosages = (t: string) => t.split(',').length - 1;
    // Même eau dans la semaine, à l'arrondi à la minute près : minutes × arrosages × débit.
    expect(Math.abs(minutes(serre.avant) * arrosages(serre.avant) * 14 - minutes(serre.apres) * arrosages(serre.apres) * 28) / 60).toBeLessThan(1.5);
    // 10 mm : 600 / 14 = 43 min ; 600 / 28 = 21 min.
    expect(apercu!.lignes.find((l) => l.nom.startsWith('Érable 1') && l.nom.endsWith('pour 10 mm d’eau'))).toMatchObject({ avant: '43 min', apres: '21 min' });
    const court = essayer(d, 'semaine', { duree_max_programmateur_a_programme_a: '10' }).v.apercu!;
    expect(court.lignes.find((l) => l.nom.startsWith('Érable 1'))!.apres).toContain('il manque');
    expect(court.nouvelles.join()).toContain('besoin non couvert');
  });
  it('un jardin au Kc inconnu : l’effet n’est jamais annoncé nul, le repère change quand même', async () => {
    const { apercu } = essayer(await ferme(), 'types', { debit_2: '16' }).v;
    expect(apercu!.pasCalculees.join()).toMatch(/Sureau 1.*Kc inconnu/);
    expect(apercu!.lignes.find((l) => l.nom.startsWith('Sureau 1'))).toMatchObject({ avant: '75 min', apres: '38 min' });
  });
  it('sans plan OTF : le repère seulement, et c’est dit ; débit vidé : inconnu, jamais 0', async () => {
    const d = await ferme({ plan: false });
    const { s, v } = essayer(d, 'types', { debit_2: '' });
    expect(v.apercu!.contexte).toContain('Aucun plan OTF');
    expect(v.apercu!.lignes.map((l) => l.apres)).toEqual(['débit inconnu, pas de durée', 'débit inconnu, pas de durée', 'débit inconnu, pas de durée']);
    // Sans plan, l'effet sur la semaine est dit inconnu, jamais nul.
    const semaine = essayer(d, 'semaine', { duree_max_programmateur_a_programme_a: '10' }).v.apercu!;
    expect([semaine.lignes, semaine.pasCalculees.join()]).toEqual([[], expect.stringContaining('toutes les vannes')]);
    garder(ctx(d), s, v, 'x');
    expect(zonesDe(d).systemes.aspersion).toBeNull();
  });
  it('sol : l’eau facile et le manque visé, avec l’écart du premier plan', async () => {
    const { apercu } = essayer(await ferme(), 'sol', { reserve_jardin: '40' }).v;
    // RAW = 0,5 × RU ; cible = 0,5 × RAW : 44 (prudent) → 40 mm donne 22 → 20 et 11 → 10. Les vergers ne changent pas.
    expect(apercu!.lignes).toEqual([
      { nom: 'Jardins : eau facile du sol', avant: '22 mm', apres: '20 mm' },
      { nom: 'Jardins : manque d’eau visé', avant: '11 mm', apres: '10 mm ; au premier plan, une seule fois : environ 1 mm d’eau en plus, si le sol est à sa cible' },
    ]);
  });
  it('un type qui ne sert qu’à une planche à part : son débit changé se voit quand même', async () => {
    // 600 / 15 = 40 min ; 600 / 7,5 = 80 min.
    expect(essayer(await ferme(), 'types', { debit_0: '7,5' }).v.apercu!.lignes).toContainEqual({ nom: 'Type goutte planche, pour 10 mm d’eau', avant: '40 min', apres: '80 min' });
  });
  it('l’aperçu ne change ni les réglages lus ni les fichiers', async () => {
    const d = await ferme({ pont: true });
    const s = lireService(ctx(d));
    const copie = structuredClone(s.reglages.cible);
    essayer(d, 'saison', { type_1: 'micro_aspersion', semis_serre: 'oui', semis_jours: '21' });
    expect([s.reglages.cible, lireService(ctx(d)).version]).toEqual([copie, s.version]);
  });
});

describe('types et saison', () => {
  it('pour chaque jardin, la culture au Kc le plus haut de la saison ; une culture sans Kc est dite', async () => {
    const d = await ferme();
    const c = culturesGardees(lireService(ctx(d)))!;
    // Faux plan : Tomate de l'Érable 1 sous plastique : 0,9 × 0,9 = 0,81 ; Carotte 1 (CRIIAM).
    expect(c.get('Érable 1')!.max).toMatchObject({ culture: 'Tomate', kc: expect.closeTo(0.81, 5) });
    expect(c.get('Sureau 1')!.max).toMatchObject({ culture: 'Carotte', kc: 1 });
    expect(c.get('Genêt 2')).toEqual({ max: null, sansKc: ['Plante-sans-Kc (fictive)'] });
    expect(c.get('Bruyère 4')).toEqual({ max: null, sansKc: [] });
    const { demander } = await ouvrir(d);
    const html = (await demander('/saison')).texte;
    expect(html).toContain('Tomate (Kc 0,81, vers mai)');
    expect(html).toContain('sans Kc : Plante-sans-Kc (fictive)');
    expect(html).toContain('Aucune culture cette saison : Bruyère 4');
  });
  it('le type choisi va sur la vanne ; les planches à part gardent le leur', async () => {
    const d = await ferme({ pont: true });
    const { s, v } = essayer(d, 'saison', { type_1: 'micro_aspersion', semis_serre: 'oui', semis_plein_champ: 'non' });
    garder(ctx(d), s, v, 'x');
    const z = zonesDe(d);
    expect(z.vannes[1]).toMatchObject({ systeme: 'micro_aspersion', exceptions: [{ jardin: 'Sureau 1', planche: '5', systeme: 'micro_aspersion' }] });
    expect(z.vannes[0]).toMatchObject({ systeme: 'pendulaire', exceptions: [{ jardin: 'Érable 1', planche: '3', systeme: 'goutte_planche', paillage: true }] });
    expect(z.semis_direct.types).toEqual(['serre']);
    // Le plafond d'eau en trop n'est pas une case.
    expect(champs('saison', s.reglages).some((c) => /exces/.test(c.id))).toBe(false);
  });
  it('types proposés : ni débit inconnu, ni celui des vergers ; un choix hors liste est refusé', async () => {
    const d = await ferme({ zones: (x) => x.setIn(['systemes', 'micro_aspersion'], null) });
    const s = lireService(ctx(d));
    expect(champs('saison', s.reglages).find((c) => c.id === 'type_1')!.options!.map((o) => o.valeur)).toEqual(['goutte_planche', 'aspersion', 'pendulaire']);
    expect(essayer(d, 'saison', { type_1: 'goutte_verger' }).v.saisie.refus).toEqual({ type_1: 'choix inconnu' });
  });
  it('toutes les cases, rendues telles quelles : aucun changement', async () => {
    for (const pont of [false, true]) {
      const s = lireService(ctx(await ferme({ pont })));
      for (const page of ['semaine', 'types', 'sol', 'saison'] as const) {
        const liste = champs(page, s.reglages);
        expect(new Set(liste.map((c) => c.id)).size).toBe(liste.length);
        const r = lireSaisie(liste, Object.fromEntries(liste.map((c) => [c.id, c.texte])), s.reglages.cible);
        expect(r).toMatchObject({ changes: [], refus: {} });
        expect(r.cible).toEqual(s.reglages.cible);
      }
    }
  });
});
