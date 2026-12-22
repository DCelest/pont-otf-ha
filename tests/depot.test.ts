// Session 9a (PROPOSITION-9 § 5 et 6) : réglages rangés dans donnees/config/, versions, migration comparée, export, import.
// Faux plan seulement ; aucun réseau.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parse, parseDocument } from 'yaml';
import type { PlanSemaine } from '../src/plan/calcul.ts';
import { preparerPlan } from '../src/plan/commande.ts';
import { preparerPassage } from '../src/publication/passage.ts';
import { lireEnvironnement } from '../src/publication/sujets.ts';
import { commandeReglages } from '../src/reglages/commande.ts';
import { annuler, dossierActif, dossierDepot, enregistrer, lireActuelle, modifierYaml, NOMS_CONFIG, reprendre, versionDAvant, versions, VERSIONS_GARDEES } from '../src/reglages/depot.ts';
import { creerGestion } from '../src/reglages/gestion.ts';
import { appliquerReglages, ecrireMemoire, fichierReglages, lireMemoire, memoireVide, recevoir } from '../src/reglages/memoire.ts';
import type { EtatReglages } from '../src/reglages/messages.ts';
import { comparer, exporter, extraire, importer, migrer, preparer, quitter, type Lieu } from '../src/reglages/migration.ts';

const RACINE = path.join(import.meta.dirname, '..');
const ENV = { PONT_ENV: 'dev', SOURCE_OTF: 'faux', SOURCE_METEO: 'faux', OTF_SAISON: '2027' };
const JEUDI = new Date('2027-06-17T10:00:00Z');
const plus = (min: number) => new Date(JEUDI.getTime() + min * 60_000);
const dossiers: string[] = [];
afterAll(() => { for (const d of dossiers) rmSync(d, { recursive: true, force: true }); });

function racine(): string {
  const d = mkdtempSync(path.join(tmpdir(), 'pont-otf-depot-'));
  dossiers.push(d);
  cpSync(path.join(RACINE, 'exemples'), path.join(d, 'exemples'), { recursive: true });
  cpSync(path.join(RACINE, 'config'), path.join(d, 'config'), { recursive: true, filter: (f) => !f.endsWith('.yaml') || f.endsWith('.exemple.yaml') });
  // Le modèle en jours choisis par le pont, avec une nuit : tous les réglages sont montrés.
  const f = path.join(d, 'config', 'solem.exemple.yaml');
  const doc = parseDocument(readFileSync(f, 'utf8'));
  const p = doc.toJS().programmes[2];
  doc.set('choix_jours', 'pont');
  doc.setIn(['enchainement', 'debut'], '09:00');
  doc.setIn(['programmes', 2, 'minutes_min'], 2);
  doc.setIn(['programmes', 2, 'observation_seulement'], false);
  doc.setIn(['enchainement', 'exclus'], []);
  doc.setIn(['enchainement', 'nuit'], { debut: '22:00', fin: '05:30', marge_min: 0, ordre: [{ interrupteur: p.interrupteur, programme: p.programme }] });
  writeFileSync(f, doc.toString());
  return d;
}
/** Comme sur la ferme : de vrais fichiers dans config/ (inventés, copiés des modèles). */
function racineVraie(): string {
  const d = racine();
  for (const n of ['zones', 'especes', 'solem', 'sol']) cpSync(path.join(d, 'config', `${n}.exemple.yaml`), path.join(d, 'config', `${n}.yaml`));
  return d;
}
const lieu = (d: string, maintenant = JEUDI, source: 'faux' | 'vrai' = 'faux', env: Record<string, string> = ENV): Lieu => ({ racine: d, env, environnement: 'dev', source, maintenant });

const lireYamlDe = (d: string, n: string) => parse(readFileSync(path.join(d, 'config', `${n}.exemple.yaml`), 'utf8'));
/** Des réglages faits dans HA, à l'ancienne (reglages-dev.json). */
function regler(d: string, reglages: Record<string, string>): void {
  const base = { solem: lireYamlDe(d, 'solem'), zones: lireYamlDe(d, 'zones') };
  let m = lireMemoire(d, 'dev');
  for (const [id, charge] of Object.entries(reglages)) {
    const defs = appliquerReglages(m, base.solem, base.zones).definitions;
    const r = recevoir(m, defs, base, defs.find((x) => x.id === id)!, charge, JEUDI);
    expect([id, r.refus]).toEqual([id, null]);
    m = r.memoire;
  }
  ecrireMemoire(d, 'dev', m);
}
const DIVERS = {
  heure_limite: '19:00', debut_nuit: '22:30', plage_de: '12:00', plage_a: '14:00', plage_active: 'ON', interdit_mardi: 'ON', arroser_engrais_verts: 'ON',
  type_arrosage_programmateur_a_programme_a: 'micro_aspersion', duree_max_programmateur_a_programme_a: '35', surface_lignes_exemple_verger_1: '20',
};
const plan = (d: string) => preparerPlan({ racine: d, env: ENV, type: 'dimanche', date: '2027-06-13', maintenant: new Date('2027-06-13T16:00:00Z'), lecture: 'charger' });
/** Tout le plan, sauf le libellé des types d'arrosage (« Selon le fichier » devient le type lui-même). */
const nu = (p: PlanSemaine) => ({ ...p, alertes: p.alertes.map((a) => a.replace(/Plan OTF lu le \S+/, 'Plan OTF lu')), reglages: p.reglages?.filter((r) => !r.id.startsWith('type_arrosage_')), reglages_changes: null });
const fichiersConfig = (d: string) => Object.fromEntries(readdirSync(path.join(d, 'config')).map((f) => [f, readFileSync(path.join(d, 'config', f), 'utf8')]));

describe('sans migration, rien ne change', () => {
  it('aucun dossier créé, config/ sert, HA garde son fichier de réglages', async () => {
    const d = racine();
    regler(d, { heure_limite: '19:00' });
    expect((await plan(d)).erreur).toBeNull();
    expect([existsSync(dossierDepot(d)), dossierActif(d, 'faux'), versions(d)]).toEqual([false, null, []]);
    expect(lireMemoire(d, 'dev').valeurs.heure_limite!.valeur).toBe('19:00');
  });
});

describe('migration', () => {
  it('même plan avant et après, réglages de HA posés dans les fichiers, originaux intacts, réglages d’avant gardés', async () => {
    const d = racine();
    regler(d, DIVERS);
    const originaux = fichiersConfig(d);
    const avant = await plan(d);
    expect(avant.erreur).toBeNull();
    const p = migrer(lieu(d), false);
    expect(p.changes).toHaveLength(Object.keys(DIVERS).length);
    expect(p.changes).toContain('Heure limite du jour : 20:00 → 19:00');
    expect(fichiersConfig(d)).toEqual(originaux);
    expect(existsSync(fichierReglages(d, 'dev'))).toBe(false);
    expect(readdirSync(path.join(d, 'donnees')).filter((f) => f.startsWith('reglages-dev.avant-'))).toHaveLength(1);
    expect(nu(await plan(d))).toEqual(nu(avant));
    const t = lireActuelle(d);
    expect(parse(t.solem)).toMatchObject({ enchainement: { heure_limite: '19:00', nuit: { debut: '22:30' }, plage_interdite: { de: '12:00', a: '14:00', active: true } }, frequence: { jours_interdits: ['mardi'] } });
    // Les commentaires restent.
    expect(t.solem.match(/#/g)!.length).toBe(originaux['solem.exemple.yaml']!.match(/#/g)!.length);
    // Le Kc du jour suit aussi.
    const passage = await preparerPassage({ racine: d, env: ENV, environnement: lireEnvironnement('dev'), memoire: { jetonRefuse: false }, date: '2027-06-15' });
    expect(passage.etat.etat).toBe('ok');
  });

  it('un ordre en cours de changement reste en attente, le dernier ordre complet sert', () => {
    const d = racine();
    regler(d, { ordre_jour_1: 'Programmateur B « Programme A »' });
    migrer(lieu(d), false);
    const m = lireMemoire(d, 'dev', true);
    expect(m.complets).toEqual({ ordre_jour: {} });
    expect(Object.keys(m.valeurs).sort()).toEqual(['ordre_jour_1', 'ordre_jour_2']);
    expect(parse(lireActuelle(d).solem).enchainement.ordre).toEqual(lireYamlDe(d, 'solem').enchainement.ordre);
  });

  it('à blanc : rien d’écrit ; deux fois : refusé ; réglages abîmés ou config en erreur : refusé, rien de changé', () => {
    const d = racine();
    migrer(lieu(d), true);
    expect(existsSync(path.join(d, 'donnees'))).toBe(false);
    mkdirSync(path.join(d, 'donnees'));
    writeFileSync(fichierReglages(d, 'dev'), '{');
    expect(() => migrer(lieu(d), false)).toThrow('abîmé');
    rmSync(fichierReglages(d, 'dev'));
    const f = path.join(d, 'config', 'sol.exemple.yaml');
    const bon = readFileSync(f, 'utf8');
    writeFileSync(f, bon.replace(/part_facile: .*/, 'part_facile: 9'));
    expect(() => migrer(lieu(d), false)).toThrow('part_facile');
    expect(existsSync(dossierDepot(d))).toBe(false);
    writeFileSync(f, bon);
    migrer(lieu(d), false);
    expect(() => migrer(lieu(d), false)).toThrow('déjà faite');
  });

  it('vrai plan : un fichier manquant refuse la migration ; methodes.yaml vient du modèle ; le faux plan garde les modèles', () => {
    const d = racineVraie();
    rmSync(path.join(d, 'config', 'sol.yaml'));
    expect(() => migrer(lieu(d, JEUDI, 'vrai'), false)).toThrow('config/sol.yaml manque');
    cpSync(path.join(d, 'config', 'sol.exemple.yaml'), path.join(d, 'config', 'sol.yaml'));
    migrer(lieu(d, JEUDI, 'vrai'), false);
    expect(dossierActif(d, 'vrai')).not.toBeNull();
    expect(dossierActif(d, 'faux')).toBeNull();
    expect(lireActuelle(d).methodes).toBe(readFileSync(path.join(d, 'config', 'methodes.exemple.yaml'), 'utf8'));
  });

  it('config/ changé après la migration : pas lu, et dit dans le capteur « Réglages »', () => {
    const d = racineVraie();
    const env = { ...ENV, SOURCE_OTF: 'vrai' };
    migrer(lieu(d, JEUDI, 'vrai', env), false);
    const alertes = () => {
      const g = creerGestion({ racine: d, env, environnement: lireEnvironnement('dev'), maintenant: () => JEUDI, ecrire: () => {} });
      return (JSON.parse(g.messages().find((m) => m.sujet === 'pont-otf-dev/reglages')!.charge) as EtatReglages).alertes;
    };
    expect(alertes()).toEqual([]);
    const f = path.join(d, 'config', 'solem.yaml');
    writeFileSync(f, readFileSync(f, 'utf8').replace('20:00', '21:00'));
    expect(alertes().join()).toContain('config/solem.yaml : changé depuis la migration, mais plus lu');
    expect(parse(lireActuelle(d).solem).enchainement.heure_limite).toBe('20:00');
  });
});

describe('rangement abîmé : une erreur, jamais config/ en silence', () => {
  it('pointeur illisible, version disparue ou fichier manquant : pas de plan', async () => {
    const d = racine();
    regler(d, { plage_de: '12:00', plage_a: '14:00', plage_active: 'ON' });
    migrer(lieu(d), false);
    const pointeur = path.join(dossierDepot(d), 'actuelle.json');
    const bon = readFileSync(pointeur, 'utf8');
    for (const mauvais of ['{', '{}', bon.replace(/"version": "[^"]+"/, '"version": "../../config"')]) {
      writeFileSync(pointeur, mauvais);
      expect((await plan(d)).erreur).toContain('abîmé');
    }
    rmSync(pointeur);
    expect((await plan(d)).erreur).toContain('abîmé');
    writeFileSync(pointeur, bon);
    expect((await plan(d)).erreur).toBeNull();
    rmSync(path.join(dossierActif(d, 'faux')!, 'solem.yaml'));
    expect((await plan(d)).erreur).toContain('manque');
  });

  it('« quitter » ramène config/ et les réglages de HA d’avant, même quand le rangement est abîmé', () => {
    const d = racine();
    regler(d, { plage_de: '12:00', plage_a: '14:00', plage_active: 'ON' });
    const avant = lireMemoire(d, 'dev');
    migrer(lieu(d), false);
    expect(quitter(lieu(d, plus(5)))).toMatchObject({ reglagesRendus: true });
    expect([dossierActif(d, 'faux'), lireMemoire(d, 'dev')]).toEqual([null, avant]);
    migrer(lieu(d, plus(10)), false);
    writeFileSync(path.join(dossierDepot(d), 'actuelle.json'), '{');
    expect(() => quitter(lieu(d, plus(12), 'vrai'))).toThrow();
    // Les réglages d'avant : retrouvés dans la première version même si le pointeur est illisible.
    expect(quitter(lieu(d, plus(15))).reglagesRendus).toBe(true);
    expect(lireMemoire(d, 'dev')).toEqual(avant);
    migrer(lieu(d, plus(20)), false);
    const garde = readdirSync(path.join(d, 'donnees')).filter((f) => f.startsWith('reglages-dev.avant-')).sort().at(-1)!;
    writeFileSync(path.join(d, 'donnees', garde), '{}');
    expect(quitter(lieu(d, plus(25)))).toMatchObject({ reglagesRendus: false, aRefaire: expect.stringContaining(garde) });
  });

  it('le faux plan ne défait pas le rangement du vrai', () => {
    const d = racineVraie();
    migrer(lieu(d, JEUDI, 'vrai'), false);
    expect(() => quitter(lieu(d))).toThrow('SOURCE_OTF');
    expect(dossierActif(d, 'vrai')).not.toBeNull();
  });
});

describe('versions', () => {
  const change = (d: string, heure: string, quand: Date, id = 'heure_limite') => {
    const t = lireActuelle(d);
    const s = parse(t.solem);
    s.enchainement.heure_limite = heure;
    return enregistrer(d, { ...t, solem: modifierYaml(t.solem, s) }, { qui: 'Home Assistant', quoi: [heure], reglages: [id] }, quand);
  };
  const limite = (d: string) => parse(lireActuelle(d).solem).enchainement.heure_limite;

  it('le même réglage en moins de 10 min : une seule version ; revenir plusieurs fois remonte le temps', () => {
    const d = racine();
    migrer(lieu(d), false);
    change(d, '19:00', plus(1));
    change(d, '18:30', plus(5));
    change(d, '18:00', plus(10));
    change(d, '17:00', plus(12));
    expect(versions(d).map((v) => [v.numero, v.quoi[0]])).toEqual([[1, 'Copie de config/'], [4, '18:00'], [5, '17:00']]);
    annuler(d, plus(20));
    expect(limite(d)).toBe('18:00');
    change(d, '16:00', plus(40));
    // 16:00 annulé → 18:00 ; encore → l'original (jamais 17:00, déjà annulé).
    annuler(d, plus(41));
    expect(limite(d)).toBe('18:00');
    annuler(d, plus(42));
    expect(limite(d)).toBe('20:00');
    expect(versionDAvant(d)).toBeNull();
    expect(() => reprendre(d, 99, plus(43))).toThrow("n'existe pas");
  });

  it('après un retour à un numéro choisi, annuler défait ce retour (pas ce qui était avant ce numéro)', () => {
    const d = racine();
    migrer(lieu(d), false);
    for (const [i, h] of ['19:00', '18:00', '17:00'].entries()) change(d, h, plus(20 * (i + 1)));
    reprendre(d, 2, plus(100));
    expect(limite(d)).toBe('19:00');
    expect(annuler(d, plus(120)).reprise).toBe(4);
    expect(limite(d)).toBe('17:00');
  });

  it('coupure avant le changement de version : la version orpheline ne sert jamais, même par annulation', () => {
    const d = racine();
    migrer(lieu(d), false);
    change(d, '19:00', plus(20));
    const pointeur = readFileSync(path.join(dossierDepot(d), 'actuelle.json'), 'utf8');
    change(d, '15:00', plus(40));
    writeFileSync(path.join(dossierDepot(d), 'actuelle.json'), pointeur);
    expect(limite(d)).toBe('19:00');
    change(d, '18:00', plus(60));
    annuler(d, plus(80));
    expect(limite(d)).toBe('19:00');
  });

  it('50 versions gardées, plus la première', () => {
    const d = racine();
    migrer(lieu(d), false);
    for (let i = 0; i < VERSIONS_GARDEES + 5; i += 1) change(d, i % 2 ? '19:00' : '18:00', plus(i), `r${i}`);
    const v = versions(d);
    expect([v.length, v[0]!.numero, v[1]!.numero, v.at(-1)!.actuelle]).toEqual([VERSIONS_GARDEES + 1, 1, 7, true]);
  });

  it('le YAML modifié garde ses commentaires et ne perd rien ; une ancre YAML : réécrit en entier', () => {
    const texte = 'a: 1 # un\n# note\nb:\n  c: "20:00" # deux\n  l: [ x, y ]\n';
    expect(modifierYaml(texte, { a: 1, b: { c: '19:00', l: ['x', 'y'] } })).toBe(texte.replace('20:00', '19:00'));
    expect(parse(modifierYaml(texte, { a: null, b: { l: ['x'] }, d: { e: true } }))).toEqual({ a: null, b: { l: ['x'] }, d: { e: true } });
    expect(parse(modifierYaml('a: &x {v: 1}\nb: *x\n', { a: { v: 1 }, b: { v: 2 } }))).toEqual({ a: { v: 1 }, b: { v: 2 } });
  });
});

describe('Home Assistant et donnees/config/ : une seule valeur', () => {
  const attendre = () => new Promise((r) => setTimeout(r, 15));
  function monter() {
    const d = racine();
    migrer(lieu(d), false);
    let minutes = 1;
    const lignes: string[] = [];
    const envoyes: Array<{ sujet: string; charge: string }> = [];
    const g = creerGestion({ racine: d, env: ENV, environnement: lireEnvironnement('dev'), maintenant: () => plus((minutes += 20)), ecrire: (l) => lignes.push(l), ecartMs: 1 });
    g.brancher((m) => envoyes.push(...m));
    const dernier = (s: string) => envoyes.filter((m) => m.sujet === s).at(-1)?.charge;
    return {
      d, lignes, envoyes, dernier, solem: () => parse(lireActuelle(d).solem), zones: () => parse(lireActuelle(d).zones),
      capteur: () => JSON.parse(dernier('pont-otf-dev/reglages')!) as EtatReglages,
      recu: async (id: string, charge: string) => { envoyes.length = 0; g.recu(`pont-otf-dev/reglage/${id}/set`, charge, false); await attendre(); },
    };
  }

  it('accepté : écrit dans le fichier, une version de plus ; refusé ou identique : rien', async () => {
    const x = monter();
    await x.recu('heure_limite', '19:00:00');
    expect([x.solem().enchainement.heure_limite, versions(x.d).length, existsSync(fichierReglages(x.d, 'dev'))]).toEqual(['19:00', 2, false]);
    expect(x.dernier('pont-otf-dev/reglage/heure_limite')).toBe('19:00:00');
    expect(x.capteur()).toMatchObject({ nombre: 1, dernier_refus: null, reglages: [{ nom: 'Heure limite du jour', valeur: '19:00', fichier: '20:00' }] });
    await x.recu('heure_limite', '19:00');
    await x.recu('heure_limite', 'bientôt');
    expect([versions(x.d).length, x.capteur().dernier_refus!.reglage]).toEqual([2, 'Heure limite du jour']);
    expect((await plan(x.d)).enchainement!.heure_limite).toBe('19:00');
  });

  it("l'ordre attend d'être complet, puis s'écrit d'un coup", async () => {
    const x = monter();
    await x.recu('ordre_jour_1', 'Programmateur B « Programme A »');
    expect([versions(x.d).length, x.capteur().alertes.join().includes('incomplets')]).toEqual([1, true]);
    await x.recu('ordre_jour_2', 'Programmateur A « Programme A »');
    expect(x.solem().enchainement.ordre.map((o: { interrupteur: string }) => o.interrupteur)).toEqual(lireYamlDe(x.d, 'solem').enchainement.ordre.map((o: { interrupteur: string }) => o.interrupteur).reverse());
    expect([versions(x.d).length, lireMemoire(x.d, 'dev', true), x.capteur().alertes]).toEqual([2, memoireVide(), []]);
  });

  it("type d'arrosage : écrit sur chaque vanne du programme, HA montre le type lui-même", async () => {
    const x = monter();
    const id = 'type_arrosage_programmateur_a_programme_a';
    await x.recu(id, 'micro_aspersion');
    const siennes = x.solem().programmes[0].stations.map((s: { vanne: string }) => s.vanne);
    const types = new Set(x.zones().vannes.filter((v: { entite: string }) => siennes.includes(v.entite)).map((v: { systeme: string }) => v.systeme));
    expect([[...types], x.dernier(`pont-otf-dev/reglage/${id}`)]).toEqual([['micro_aspersion'], 'micro_aspersion']);
    const options = JSON.parse(x.dernier(`homeassistant/select/pont_otf_dev/reglage_${id}/config`) ?? '{"options":[]}').options as string[];
    expect(options).not.toContain('Selon le fichier');
  });

  it('bouton : annule d’abord ce qui est en attente, puis le dernier changement ; rien à annuler : refusé', async () => {
    const x = monter();
    await x.recu('heure_limite', '19:00');
    await x.recu('ordre_jour_1', 'Programmateur B « Programme A »');
    await x.recu('revenir_au_fichier', 'PRESS');
    expect([x.solem().enchainement.heure_limite, existsSync(fichierReglages(x.d, 'dev'))]).toEqual(['19:00', false]);
    await x.recu('revenir_au_fichier', 'PRESS');
    expect([x.solem().enchainement.heure_limite, x.capteur().nombre]).toEqual(['20:00', 0]);
    await x.recu('revenir_au_fichier', 'PRESS');
    expect(x.capteur().dernier_refus).toMatchObject({ reglage: 'Annuler le dernier changement', raison: "il n'y a pas de version d'avant" });
  });
});

describe('export et import', () => {
  const jour = { date: '2027-06-10', vannes: {}, meteo: { et0_mm: null } };
  function avecBilan(): string {
    const d = racine();
    const b = path.join(d, 'donnees', 'bilan', 'otf-faux_meteo-faux_ha-faux', 'jours');
    mkdirSync(b, { recursive: true });
    writeFileSync(path.join(b, '2027-06-10.json'), JSON.stringify(jour));
    writeFileSync(path.join(b, '2027-06-11.json'), '{');
    writeFileSync(path.join(d, 'donnees', 'bilan', 'note.json'), '{}');
    return d;
  }

  it('exporter, puis importer ailleurs : même plan, journal du sol compris', async () => {
    const a = avecBilan();
    regler(a, DIVERS);
    const e = exporter(lieu(a));
    expect([e.jours, e.illisibles]).toEqual([1, ['otf-faux_meteo-faux_ha-faux/jours/2027-06-11.json']]);
    const b = racine();
    const autre = path.join(b, 'donnees', 'bilan', 'otf-faux_meteo-faux_ha-faux', 'jours');
    mkdirSync(autre, { recursive: true });
    writeFileSync(path.join(autre, '2027-06-01.json'), '{}');
    const r = importer(lieu(b), e.fichier, false);
    expect(nu(await plan(b))).toEqual(nu(await plan(a)));
    expect(JSON.parse(readFileSync(path.join(autre, '2027-06-10.json'), 'utf8'))).toEqual(jour);
    // L'ancien journal est mis de côté, pas effacé.
    expect(existsSync(path.join(b, r.bilanDeCote!, 'otf-faux_meteo-faux_ha-faux', 'jours', '2027-06-01.json'))).toBe(true);
    // Une seconde fois : une version de plus, donc annulable.
    importer(lieu(b, plus(1)), e.fichier, false);
    expect(versions(b).map((v) => v.qui)).toEqual(['import', 'import']);
  });

  it('porte de sortie : les YAML extraits, remis dans config/ sans rien d’autre, donnent le même plan', async () => {
    const a = racine();
    regler(a, DIVERS);
    migrer(lieu(a), false);
    const x = extraire(lieu(a), exporter(lieu(a)).fichier);
    const b = racine();
    for (const n of NOMS_CONFIG) cpSync(path.join(x.dossier, `${n}.yaml`), path.join(b, 'config', `${n}.exemple.yaml`));
    expect(nu(await plan(b))).toEqual(nu(await plan(a)));
    expect(existsSync(dossierDepot(b))).toBe(false);
  });

  it('un secret dans un commentaire : export refusé ; aucun secret ni variable de .env dans un export', () => {
    const d = racine();
    const env = { ...ENV, MQTT_MOT_DE_PASSE: 'mot-invente', HA_JETON: 'jeton-invente' };
    const f = exporter(lieu(d, JEUDI, 'faux', env)).fichier;
    expect(readFileSync(f, 'utf8')).not.toMatch(/invente|MQTT_|JETON/);
    const s = path.join(d, 'config', 'sol.exemple.yaml');
    writeFileSync(s, `${readFileSync(s, 'utf8')}# mot-invente\n`);
    expect(() => exporter(lieu(d, plus(1), 'faux', env))).toThrow("l'export est refusé");
  });

  it('import abîmé, d’une autre source, ou qui veut écrire ailleurs : refusé, rien de changé', () => {
    const d = racine();
    const f = exporter(lieu(d)).fichier;
    const bon = JSON.parse(readFileSync(f, 'utf8'));
    const essai = (x: unknown) => { writeFileSync(f, JSON.stringify(x)); return () => importer(lieu(d), f, false); };
    expect(essai({ ...bon, bilan: { '../../../dehors.json': {} } })).toThrow('abîmé');
    expect(essai({ ...bon, config: { ...bon.config, sol: undefined } })).toThrow('abîmé');
    expect(essai({ ...bon, version: 2 })).toThrow('plus récente');
    expect(essai({ ...bon, source: 'vrai' })).toThrow('SOURCE_OTF');
    expect(essai({ ...bon, config: { ...bon.config, solem: 'programmes: []\n' } })).toThrow('solem.yaml');
    expect(essai([])).toThrow("n'est pas un export");
    expect(existsSync(dossierDepot(d))).toBe(false);
  });

  it('une seule différence de config arrête tout, et dit où', () => {
    const d = racine();
    const t = Object.fromEntries(NOMS_CONFIG.map((n) => [n, readFileSync(path.join(d, 'config', `${n}.exemple.yaml`), 'utf8')])) as Parameters<typeof preparer>[0];
    const { avant } = preparer(t, memoireVide(), null);
    const autre = preparer({ ...t, sol: t.sol.replace(/part_facile: \S+/, 'part_facile: 0.33') }, memoireVide(), null).avant;
    expect(() => comparer(avant, structuredClone(avant))).not.toThrow();
    expect(() => comparer(avant, autre)).toThrow('(sol)');
  });

  it("un import qui retire une interdiction le dit, à blanc comme en vrai ; un rangement abîmé se répare par un import", async () => {
    const d = racine();
    const f = exporter(lieu(d)).fichier;
    expect(importer(lieu(d), f, true).ecarts).toEqual([]);
    regler(d, { plage_de: '12:00', plage_a: '14:00', plage_active: 'ON' });
    const attendu = /INTERDICTIONS D'ARROSER : .*plage interdite : 12:00.* → .*plage interdite : aucune/;
    expect(importer(lieu(d), f, true).ecarts[0]).toMatch(attendu);
    expect(importer(lieu(d), f, false).ecarts[0]).toMatch(attendu);
    expect(importer(lieu(d, plus(1)), f, true).ecarts).toEqual([]);
    writeFileSync(path.join(dossierDepot(d), 'actuelle.json'), '{');
    expect(importer(lieu(d, plus(2)), f, false).ecarts[0]).toContain('illisibles');
    expect((await plan(d)).erreur).toBeNull();
  });
});

describe('la commande', () => {
  it('migrer, versions, revenir, quitter ; mot inconnu : l’aide', async () => {
    const d = racine();
    const lignes: string[] = [];
    const lancer = (...args: string[]) => commandeReglages({ racine: d, env: ENV, args, ecrire: (l) => lignes.push(l) }, JEUDI);
    expect(await lancer('versions')).toBe(0);
    expect(lignes.at(-1)).toContain("n'est pas faite");
    expect(await lancer('migrer', '--a-blanc')).toBe(0);
    expect(existsSync(dossierDepot(d))).toBe(false);
    expect(await lancer('migrer')).toBe(0);
    await lancer('versions');
    expect(lignes.at(-1)).toMatch(/^→ 1 · .* · migration/);
    await expect(lancer('revenir')).rejects.toThrow("pas de version d'avant");
    await expect(lancer('exporter', '--a-blanc')).rejects.toThrow('--a-blanc');
    expect(await lancer('quitter')).toBe(0);
    expect(await lancer('autre')).toBe(1);
  });
});
