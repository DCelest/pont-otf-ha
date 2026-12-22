// Session 9g : l'assistant de départ. Une ferme vide se règle écran par écran ; rien n'est mis en service avant la fin, ni jamais par-dessus des réglages.
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { chargerPlan } from '../src/otf/charger.ts';
import { lireCache } from '../src/otf/lecture.ts';
import { AIDES } from '../src/page/assistant-ecrans.ts';
import { aSavoir, brouillonVide, construire, erreursHeures, especesAPlacer, jardinsAPlacer, lireBrouillon, lireModeles, LISTE_ETAPES, manques, repondre, retirer, champsEtape, type Brouillon } from '../src/page/assistant.ts';
import { cle, idJardin } from '../src/page/champs-vannes.ts';
import { lireService } from '../src/page/modifier.ts';
import { creerPage, SUPERVISEUR } from '../src/page/serveur.ts';
import { lireActuelle, versions } from '../src/reglages/depot.ts';
import { memoireVide } from '../src/reglages/memoire.ts';
import { preparer } from '../src/reglages/migration.ts';

const RACINE = path.join(import.meta.dirname, '..');
const VRAI = { PONT_ENV: 'dev', SOURCE_OTF: 'vrai', OTF_SAISON: '2027' };
const FAUX = { ...VRAI, SOURCE_OTF: 'faux' };
const JEUDI = new Date('2027-06-17T10:00:00Z');
const dossiers: string[] = [];
const serveurs: Server[] = [];
afterAll(() => { for (const s of serveurs) s.close(); for (const d of dossiers) rmSync(d, { recursive: true, force: true }); });

/** Une ferme sans aucun réglage. Son plan « vrai » est le faux plan inventé, recopié : aucun appel. */
async function fermeVide(plan = true): Promise<string> {
  const d = mkdtempSync(path.join(tmpdir(), 'pont-otf-assistant-'));
  dossiers.push(d);
  cpSync(path.join(RACINE, 'exemples'), path.join(d, 'exemples'), { recursive: true });
  cpSync(path.join(RACINE, 'config'), path.join(d, 'config'), { recursive: true, filter: (f) => !f.endsWith('.yaml') || f.endsWith('.exemple.yaml') });
  if (plan) {
    await chargerPlan(FAUX, d);
    cpSync(path.join(d, 'donnees', 'plan-otf-faux.json'), path.join(d, 'donnees', 'plan-otf-vrai.json'));
  }
  return d;
}
async function ouvrir(d: string, env: Record<string, string> = VRAI, ha?: Record<string, string>) {
  const journal: string[] = [];
  const s = creerPage(ha ? 'ha' : 'essai', { racine: d, env, ecrire: (l) => journal.push(l), maintenant: () => JEUDI });
  if (ha) s.on('connection', (x) => Object.defineProperty(x, 'remoteAddress', { value: SUPERVISEUR }));
  serveurs.push(s);
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const { port } = s.address() as AddressInfo;
  const demander = (chemin: string, corps?: string) => new Promise<{ code: number; texte: string; aller: string | undefined }>((ok, ko) => {
    const q = request({ host: '127.0.0.1', port, path: chemin, method: corps === undefined ? 'GET' : 'POST', headers: { host: `127.0.0.1:${port}`, ...ha, ...(corps === undefined ? {} : { 'content-type': 'application/x-www-form-urlencoded', 'content-length': String(Buffer.byteLength(corps)) }) } }, (r) => {
      let texte = '';
      r.on('data', (x) => { texte += x; }).on('end', () => ok({ code: r.statusCode!, texte, aller: r.headers.location }));
    });
    q.on('error', ko);
    q.end(corps);
  });
  /** Ouvre un écran, le remplit comme un navigateur, l'envoie. */
  const repondreA = async (chemin: string, changes: Record<string, string>, action = 'garder') => demander(chemin, remplir((await demander(chemin)).texte, action, changes));
  return { demander, repondreA, journal };
}
function remplir(html: string, action: string, changes: Record<string, string> = {}): string {
  const lire = (t: string) => t.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
  const attribut = (balise: string, nom: string) => { const m = new RegExp(`\\s${nom}="([^"]*)"`).exec(balise); return m ? lire(m[1]!) : null; };
  const p = new URLSearchParams();
  const vus = new Set<string>();
  for (const [balise] of /<form[\s\S]*<\/form>/.exec(html)![0].matchAll(/<input[^>]*>|<select[\s\S]*?<\/select>/g)) {
    const nom = attribut(balise, 'name')!;
    const id = nom.replace(/^f\./, '');
    vus.add(id);
    if (balise.startsWith('<select')) p.append(nom, changes[id] ?? attribut(/<option[^>]*selected[^>]*>/.exec(balise)![0], 'value')!);
    else if (attribut(balise, 'type') === 'checkbox') { if ((changes[id] ?? (/ checked/.test(balise) ? 'oui' : 'non')) === 'oui') p.append(nom, 'oui'); }
    else p.append(nom, attribut(balise, 'type') === 'hidden' ? attribut(balise, 'value')! : changes[id] ?? attribut(balise, 'value')!);
  }
  for (const id of Object.keys(changes)) expect(vus).toContain(id);
  p.append('action', action);
  return p.toString();
}

const A = 'switch.programmateur_a_arrosage_active';
const B = 'switch.programmateur_b_arrosage_active';
const v = (id: number, entite: string, boitier: number, station: number, lieu: 'serre' | 'plein_champ' | 'verger', systeme: string, verger: Partial<Brouillon['vannes'][number]> = {}) => ({ id, entite: `valve.${entite}`, boitier, station, lieu, systeme, kc_fixe: null, surface_m2: null, surface_lignes_m2: null, ...verger });
/** Des réponses complètes : une serre (A1), un champ (B1), un verger hors d'OTF (B5). Débits inventés. */
function complet(jardins: string[]): Brouillon {
  return {
    ...brouillonVide(),
    boitiers: [{ id: 1, interrupteur: A }, { id: 2, interrupteur: B }],
    vannes: [v(1, 'serre', 1, 1, 'serre', 'pendulaire'), v(2, 'champ', 2, 1, 'plein_champ', 'aspersion'), v(3, 'verger', 2, 5, 'verger', 'goutte_verger', { kc_fixe: 0.7, surface_m2: 100, surface_lignes_m2: 40 })],
    programmes: [
      { id: 1, boitier: 1, nom: 'Programme A', place: 'jour', minutes_min: 2, minutes_max: 40, vannes: [1] }, { id: 2, boitier: 2, nom: 'Programme A', place: 'jour', minutes_min: 2, minutes_max: 40, vannes: [2] },
      { id: 3, boitier: 2, nom: 'Programme B', place: 'nuit', minutes_min: 2, minutes_max: 150, vannes: [3] },
    ],
    jardins: Object.fromEntries(jardins.map((j) => [j, /Érable|Frêne/.test(j) ? 1 : /Sureau|Genêt/.test(j) ? 2 : 0])),
    debits: { pendulaire: 14, aspersion: 8, goutte_verger: 4 },
    heures: { choix_jours: 'pont', debut: '09:00', heure_limite: '20:00', debut_nuit: '22:00', fin_nuit: '05:30' },
    sol: { jardin: { texture: 'limon', profondeur_cm: 40 }, verger: null },
    cultures: { Tomate: 'criiam-tomate' },
  };
}

describe('une ferme vide, de bout en bout dans la page', () => {
  it('chaque réponse est gardée ; rien ne sert avant la fin ; à la fin, les réglages sont en service et se relisent', async () => {
    const d = await fermeVide();
    const { demander, repondreA, journal } = await ouvrir(d);
    expect((await demander('/')).texte).toContain('Commencer la première configuration');
    expect((await demander('/assistant')).texte).toContain('Étape 1 sur 10');
    for (const [i, x] of [[1, A], [2, B]] as const) expect([i, (await repondreA('/assistant?e=boitiers&v=nouveau', { interrupteur: x })).aller]).toEqual([i, './assistant?e=boitiers']);
    await repondreA('/assistant?e=vannes&v=nouveau', { entite: 'valve.serre', boitier: '1', station: '1', lieu: 'serre', systeme: 'pendulaire' });
    await repondreA('/assistant?e=vannes&v=nouveau', { entite: 'valve.champ', boitier: '2', station: '1' });
    const jardins = jardinsAPlacer(lireCache(path.join(d, 'donnees', 'plan-otf-vrai.json')))!;
    const { jardins: qui } = complet(jardins);
    expect((await repondreA('/assistant?e=jardins', Object.fromEntries(jardins.map((j) => [idJardin(j), String(qui[j])])))).aller).toBe('./assistant?e=debits');
    await repondreA('/assistant?e=debits', { debit_pendulaire: '14', debit_aspersion: '' });
    await repondreA('/assistant?e=programmes&v=nouveau', { nom: 'Programme A', boitier: '1', vanne_1: 'oui', minutes_min: '2', minutes_max: '40' });
    await repondreA('/assistant?e=programmes&v=nouveau', { nom: 'Programme A', boitier: '2', vanne_2: 'oui', minutes_min: '2', minutes_max: '40' });
    expect((await demander('/assistant?e=relecture')).texte).toContain('Jours et heures pas encore choisis');
    await repondreA('/assistant?e=heures', { debut: '09:00', heure_limite: '20:00' });
    await repondreA('/assistant?e=sol', { texture_jardin: 'limon', profondeur_jardin: '40' });
    await repondreA('/assistant?e=cultures', { [`culture_${cle('Tomate')}`]: 'criiam-tomate' });
    expect([existsSync(path.join(d, 'donnees', 'config')), (await demander('/')).texte.includes('Reprendre la première configuration')]).toEqual([false, true]);

    const fin = (await demander('/assistant?e=relecture')).texte;
    expect(fin).toContain('La station 1 de Programmateur B, « Programme A », arrose Genêt 1');
    expect(fin).toContain('Débit inconnu : aspersion');
    expect(fin).toContain('Cultures sans réponse');
    expect((await repondreA('/assistant?e=relecture', {}, 'creer')).aller).toBe('./assistant');
    expect(versions(d)).toMatchObject([{ qui: 'assistant', par: 'ce PC', actuelle: true }]);
    expect(journal.join()).toContain('première configuration mise en service');
    const s = lireService({ racine: d, env: VRAI, maintenant: JEUDI });
    expect([s.blocage, s.reglages.zones.systemes.aspersion, s.reglages.zones.systemes.pendulaire, s.reglages.solem.choix_jours]).toEqual([null, null, 14, 'pont']);
    const solem = parse(lireActuelle(d).solem) as { programmes: unknown[] };
    expect(solem.programmes[1]).toEqual({ interrupteur: B, programme: 'Programme A', minutes_min: 2, minutes_max: 40, stations: [{ vanne: 'valve.champ', station: 1 }] });
    expect([(await demander('/')).texte.includes('./assistant'), (await demander('/assistant')).texte.includes('déjà en service')]).toEqual([false, true]);
    expect(readdirSync(path.join(d, 'donnees')).filter((n) => n.startsWith('assistant-'))).toEqual(['assistant-vrai.avant-2027-06-17T10-00-00-000Z.json']);
    // Les écrans ordinaires marchent tout de suite.
    for (const p of ['semaine', 'vannes', 'programmes', 'types', 'sol', 'cultures', 'saison']) expect([p, (await demander(`/${p}`)).texte.includes('Modifier n’est pas possible')]).toEqual([p, false]);
  });

  it('case refusée : rien n’est gardé et la saisie reste ; page ouverte avant un changement : refusée', async () => {
    const d = await fermeVide();
    const { demander, repondreA } = await ouvrir(d);
    const vieux = remplir((await demander('/assistant?e=boitiers&v=nouveau')).texte, 'garder', { interrupteur: B });
    const r = await repondreA('/assistant?e=boitiers&v=nouveau', { interrupteur: 'programmateur a' });
    expect([r.code, r.texte.includes('value="programmateur a"'), lireBrouillon(d, 'vrai').commence]).toEqual([422, true, false]);
    await repondreA('/assistant?e=boitiers&v=nouveau', { interrupteur: A });
    expect((await demander('/assistant?e=boitiers&v=nouveau', vieux)).code).toBe(409);
    expect(lireBrouillon(d, 'vrai').b.boitiers).toHaveLength(1);
    expect((await demander('/assistant?e=boitiers&v=nouveau', vieux.replace(/jeton=[^&]*/, 'jeton=x'))).code).toBe(409);
    expect([(await demander('/assistant?e=autre')).code, (await repondreA('/assistant?e=boitiers&v=1', {}, 'creer')).code]).toEqual([404, 400]);
    // Retirer, puis brouillon abîmé : dit, mis de côté sur demande, jamais effacé.
    expect((await repondreA('/assistant?e=boitiers&v=1', {}, 'retirer')).aller).toBe('./assistant?e=boitiers');
    writeFileSync(path.join(d, 'donnees', 'assistant-vrai.json'), '{');
    expect((await demander('/assistant')).texte).toContain('Brouillon illisible');
    expect((await repondreA('/assistant', {}, 'recommencer')).aller).toBe('./assistant?e=depart');
    expect(readdirSync(path.join(d, 'donnees')).some((n) => n.startsWith('assistant-vrai.avant-'))).toBe(true);
  });
});

describe('l’assistant ne passe jamais par-dessus des réglages', () => {
  it('un seul fichier de la ferme dans config/, ou donnees/config/ : fermé, en lecture comme à l’envoi', async () => {
    const d = await fermeVide();
    const { demander } = await ouvrir(d);
    const corps = remplir((await demander('/assistant?e=boitiers&v=nouveau')).texte, 'garder', { interrupteur: A });
    writeFileSync(path.join(d, 'config', 'zones.yaml'), 'vannes: []\n');
    expect((await demander('/assistant')).texte).toContain('config/zones.yaml');
    expect((await demander('/assistant?e=boitiers&v=nouveau', corps)).texte).toContain('ne sert plus ici');
    expect([lireBrouillon(d, 'vrai').commence, (await demander('/')).texte.includes('./assistant')]).toEqual([false, false]);
  });
  it('faux plan : tout se fait, rien n’est mis en service', async () => {
    const d = await fermeVide();
    writeFileSync(path.join(d, 'donnees', 'assistant-faux.json'), JSON.stringify(complet(jardinsAPlacer(lireCache(path.join(d, 'donnees', 'plan-otf-faux.json')))!)));
    const { demander } = await ouvrir(d, FAUX);
    const { texte } = await demander('/assistant?e=relecture');
    expect([texte.includes('Entraînement réussi'), texte.includes('value="creer"'), texte.includes('min par arrosage')]).toEqual([true, false, true]);
  });
  it('dans Home Assistant, une personne pas dans la liste ne voit ni ne change rien', async () => {
    const d = await fermeVide();
    const { demander } = await ouvrir(d, VRAI, { 'x-remote-user-id': 'id1', 'x-remote-user-name': 'autre' });
    const { texte } = await demander('/assistant?e=boitiers&v=nouveau');
    expect([texte.includes('<form'), texte.includes('personnes_autorisees'), (await demander('/assistant?e=boitiers&v=nouveau', 'x=1')).code]).toEqual([false, true, 403]);
  });
});

describe('les réponses', async () => {
  const d = await fermeVide();
  const plan = lireCache(path.join(d, 'donnees', 'plan-otf-vrai.json'))!;
  const m = lireModeles(d);
  const jardins = jardinsAPlacer(plan)!;
  const essayer = (b: Brouillon, e: Parameters<typeof repondre>[0], id: number | null, changes: Record<string, string>) => repondre(e, b, plan, m, id, { ...Object.fromEntries(champsEtape(e, b, plan, m, id).map((c) => [c.id, c.texte])), ...changes });

  it('réponses complètes : rien ne manque, et les cinq fichiers passent les contrôles ordinaires, verger de nuit compris', () => {
    const b = complet(jardins);
    expect(manques(b, plan)).toEqual([]);
    const p = preparer(construire(b, plan, m), memoireVide(), plan, true);
    const solem = p.avant.solem as { enchainement: { ordre: unknown[]; nuit: { debut: string; ordre: unknown[] } } };
    expect([solem.enchainement.ordre.length, solem.enchainement.nuit.debut, solem.enchainement.nuit.ordre]).toEqual([2, '22:00', [{ interrupteur: B, programme: 'Programme B' }]]);
    const z = p.avant.zones as { vannes: Array<{ sol?: unknown }>; jardins_sans_vanne: string[] };
    expect([z.vannes[0]!.sol, z.vannes[2]!.sol, z.jardins_sans_vanne.length > 0]).toEqual([{ texture: 'limon', profondeur_cm: 40 }, undefined, true]);
  });
  it('aucun nombre inventé : débits inconnus, sol à la date du premier calcul, aucune vanne ni aucun programme du modèle', () => {
    const b = { ...complet(jardins), debits: { pendulaire: null, aspersion: null, goutte_verger: null }, sol: null, cultures: null };
    const t = construire(b, plan, m);
    expect(Object.values((parse(t.zones) as { systemes: Record<string, unknown> }).systemes)).toEqual([null, null, null, null, null]);
    expect(parse(t.sol)).toMatchObject({ reserve_utile_mm: { jardin: null, verger: null }, debut_suivi: null });
    expect([t.zones.includes('exemple_'), t.solem.includes('exemple_'), parse(t.especes).especes]).toEqual([false, false, {}]);
    expect(aSavoir(b, plan).map((x) => x.etape)).toEqual(['debits', 'sol', 'cultures']);
  });
  it('« moi, dans Solem » : pas de chaîne, la nuit seulement observée, et c’est dit', () => {
    const b: Brouillon = { ...complet(jardins), heures: { choix_jours: 'declare', debut: null, heure_limite: null, debut_nuit: null, fin_nuit: null } };
    expect(manques(b, plan)).toEqual([]);
    const s = preparer(construire(b, plan, m), memoireVide(), plan, true).avant.solem as { enchainement: unknown; programmes: Array<{ observation_seulement: boolean }> };
    expect([s.enchainement, s.programmes.map((p) => p.observation_seulement)]).toEqual([null, [false, false, true]]);
    expect(aSavoir(b, plan).filter((x) => x.etape === 'heures' || x.etape === 'programmes')).toHaveLength(2);
  });
  it('vannes : même sortie, même nom, cases de verger sur un jardin : refusés', () => {
    const b = complet(jardins);
    expect(essayer(b, 'vannes', null, { entite: 'valve.neuve', boitier: '2', station: '5' }).refus).toHaveProperty('station');
    expect(essayer(b, 'vannes', null, { entite: 'valve.champ', boitier: '1', station: '9' }).refus).toHaveProperty('entite');
    expect(essayer(b, 'vannes', null, { entite: 'valve.neuve', station: '9', surface_m2: '10' }).refus).toHaveProperty('surface_m2');
    expect(essayer(b, 'vannes', 3, { surface_lignes_m2: '200' }).refus).toHaveProperty('surface_lignes_m2');
    expect(essayer(b, 'vannes', 2, { boitier: '1', station: '7' }).refus).toHaveProperty('boitier');
    expect(essayer(b, 'vannes', 2, { station: '3' })).toMatchObject({ refus: {}, b: { vannes: [{ station: 1 }, { id: 2, station: 3 }, { station: 5 }] } });
  });
  it('programmes : vanne d’un autre boîtier ou d’un autre programme, durées absentes ou à l’envers, nom en double : refusés', () => {
    const b = complet(jardins);
    const neuf = { nom: 'Programme C', boitier: '2', minutes_min: '2', minutes_max: '40' };
    expect(essayer(b, 'programmes', null, { ...neuf, vanne_1: 'oui' }).refus.vanne_1).toContain('branchée sur');
    expect(essayer(b, 'programmes', null, { ...neuf, vanne_2: 'oui' }).refus.vanne_2).toContain('déjà dans');
    expect(essayer(b, 'programmes', null, neuf).refus).toHaveProperty('vanne_1');
    expect(essayer(b, 'programmes', 2, { minutes_min: '50' }).refus).toHaveProperty('minutes_max');
    expect(essayer(b, 'programmes', 2, { minutes_max: '' }).refus).toHaveProperty('minutes_max');
    expect(essayer(b, 'programmes', 2, { minutes_max: '240' }).refus).toHaveProperty('minutes_max');
    expect(essayer(b, 'programmes', 2, { nom: 'programme  b' }).refus).toHaveProperty('nom');
    expect(essayer(b, 'programmes', 2, { place: 'jamais', minutes_min: '', minutes_max: '' }).refus).toEqual({});
  });
  it('heures : la nuit après le jour, le jour après la nuit ; un programme de nuit ajouté plus tard se voit à la fin', () => {
    const b = complet(jardins);
    const h = b.heures!;
    expect(Object.keys(erreursHeures(b, { ...h, debut_nuit: '19:00' }))).toEqual(['debut_nuit']);
    expect(Object.keys(erreursHeures(b, { ...h, fin_nuit: '09:30' }))).toEqual(['fin_nuit']);
    expect(Object.keys(erreursHeures(b, { ...h, heure_limite: null }))).toEqual(['heure_limite']);
    expect(Object.keys(erreursHeures(b, { ...h, choix_jours: 'declare' }))).toEqual(['debut', 'heure_limite', 'debut_nuit', 'fin_nuit']);
    expect(manques({ ...b, heures: { ...h, debut_nuit: null, fin_nuit: null } }, plan).map((x) => x.etape)).toEqual(['heures']);
  });
  it('retirer : refusé tant qu’on s’en sert ; les jardins d’une vanne retirée redeviennent « à choisir »', () => {
    const b = complet(jardins);
    expect([retirer('boitiers', b, 1), retirer('vannes', b, 2)].every((x) => 'raison' in x)).toBe(true);
    const sans = retirer('programmes', b, 2) as { b: Brouillon };
    const { b: c } = retirer('vannes', sans.b, 2) as { b: Brouillon };
    expect([c.jardins['Sureau 1'], c.jardins['Érable 1'], manques(c, plan)[0]!.texte.includes('Sureau 1')]).toEqual([undefined, 1, true]);
  });
  it('verger hors d’OTF sans coefficient, vanne sans jardin, pas de plan : dits', () => {
    const b = complet(jardins);
    b.vannes[2]!.kc_fixe = null;
    b.jardins = Object.fromEntries(jardins.map((j) => [j, 1]));
    expect(manques(b, plan).map((x) => x.etape)).toEqual(['jardins', 'vannes']);
    expect(manques(b, null).map((x) => x.etape)).toEqual(['depart']);
  });
  it('chaque étape a son explication, et les cultures du plan sont toutes proposées', () => {
    for (const x of LISTE_ETAPES) expect([x, AIDES[x].join(' ').length > 80]).toEqual([x, true]);
    expect(champsEtape('cultures', brouillonVide(), plan, m, null)).toHaveLength(especesAPlacer(plan)!.length);
  });
  it('les mots de passe ne sortent pas : seulement « rempli » ou « manque », et la position n’est pas montrée', async () => {
    const { demander } = await ouvrir(d, { ...VRAI, OTF_API_TOKEN: 'jeton-invente-1234', METEO_LATITUDE: '12.34', METEO_LONGITUDE: '56.78' });
    const { texte, code } = await demander('/assistant');
    expect([code, texte.includes('jeton-invente'), texte.includes('12.34'), texte.includes('✓ rempli'), texte.includes('manque')]).toEqual([200, false, false, true, true]);
  });
});
