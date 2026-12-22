// Lot 29 (PROPOSITION-8) : réglages de l'arrosage depuis Home Assistant. Faux plan, fausse météo, faux broker.
import { mkdirSync, cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parse, parseDocument } from 'yaml';
import type { Zones } from '../src/kc/calcul.ts';
import type { PlanSemaine } from '../src/plan/calcul.ts';
import { choisirPlanAPublier, ecrirePlan, fichierPlanPublie, preparerPlan } from '../src/plan/commande.ts';
import { messagesPlan } from '../src/plan/messages.ts';
import { commandePont } from '../src/publication/commande.ts';
import { preparerPassage } from '../src/publication/passage.ts';
import { lireEnvironnement, sujetPermis, sujetReglageSet } from '../src/publication/sujets.ts';
import { etatMqtt, lireValeur, type Definition } from '../src/reglages/definitions.ts';
import { creerGestion, type Gestion } from '../src/reglages/gestion.ts';
import { appliquerReglages, ecrireMemoire, fichierReglages, lireMemoire, memoireVide, recevoir, ReglagesAbimes, valeurMontree, type Memoire } from '../src/reglages/memoire.ts';
import { discoveryReglage, discoveryRevenir, type EtatReglages } from '../src/reglages/messages.ts';
import { demarrerFauxBroker } from './faux-broker.ts';

const RACINE = path.join(import.meta.dirname, '..');
const dossiers: string[] = [];
afterAll(() => { for (const d of dossiers) rmSync(d, { recursive: true, force: true }); });
function racine(): string {
  const d = mkdtempSync(path.join(tmpdir(), 'pont-otf-reglages-'));
  dossiers.push(d);
  cpSync(path.join(RACINE, 'exemples'), path.join(d, 'exemples'), { recursive: true });
  cpSync(path.join(RACINE, 'config'), path.join(d, 'config'), { recursive: true, filter: (f) => !f.endsWith('.yaml') || f.endsWith('.exemple.yaml') });
  return d;
}
/** Change le modèle de solem.yaml du dossier de test. */
function regler(d: string, chemin: Array<string | number>, valeur: unknown): void {
  const f = path.join(d, 'config', 'solem.exemple.yaml');
  const doc = parseDocument(readFileSync(f, 'utf8'));
  doc.setIn(chemin, valeur);
  writeFileSync(f, doc.toString());
}
const ENV = { PONT_ENV: 'dev', SOURCE_OTF: 'faux', SOURCE_METEO: 'faux', OTF_SAISON: '2027' };
const dev = lireEnvironnement('dev');
const prod = lireEnvironnement('prod');
const JEUDI = new Date('2027-06-17T10:00:00Z');

const ZONES = parse(readFileSync(path.join(RACINE, 'config', 'zones.exemple.yaml'), 'utf8')) as Zones;
const SOLEM = parse(readFileSync(path.join(RACINE, 'config', 'solem.exemple.yaml'), 'utf8')) as Record<string, any>;
/** Le modèle, en « choix_jours: pont », début 09:00 et chaîne de nuit : tous les réglages sont montrés. */
function solemPont(): Record<string, any> {
  const s = structuredClone(SOLEM);
  s.choix_jours = 'pont';
  s.enchainement.debut = '09:00';
  Object.assign(s.programmes[2], { minutes_min: 2, observation_seulement: false });
  s.enchainement.exclus = [];
  s.enchainement.nuit = { debut: '22:00', fin: '05:30', marge_min: 0, ordre: [{ interrupteur: s.programmes[2].interrupteur, programme: s.programmes[2].programme }] };
  return s;
}
const banc = (solem: Record<string, any>, zones = ZONES) => {
  const base = { solem, zones };
  let m: Memoire = memoireVide();
  const defs = () => appliquerReglages(m, solem, zones).definitions;
  const un = (id: string): Definition => defs().find((d) => d.id === id)!;
  return {
    defs, un, memoire: () => m,
    mettre(id: string, charge: string) {
      const r = recevoir(m, defs(), base, un(id), charge, JEUDI);
      m = r.memoire;
      return r;
    },
    montre: (id: string) => valeurMontree(m, defs(), un(id)),
    appliquer: () => appliquerReglages(m, solem, zones),
  };
};

describe('sujets des réglages', () => {
  it('la discovery et la valeur sont permises, jamais « …/set », ni une entité inconnue, ni un autre environnement', () => {
    const d = banc(SOLEM).un('heure_limite');
    const m = discoveryReglage(prod, d);
    expect(m.sujet).toBe('homeassistant/time/pont_otf/reglage_heure_limite/config');
    expect(JSON.parse(m.charge)).toMatchObject({
      unique_id: 'pont_otf_reglage_heure_limite', default_entity_id: 'time.pont_otf_reglage_heure_limite',
      command_topic: 'pont-otf/reglage/heure_limite/set', state_topic: 'pont-otf/reglage/heure_limite', retain: false, availability_topic: 'pont-otf/reglages_ecoute', entity_category: 'config',
    });
    const permis = ['homeassistant/time/pont_otf/reglage_heure_limite/config', 'pont-otf/reglage/heure_limite', 'pont-otf/reglages', 'pont-otf/reglages_ecoute', discoveryRevenir(prod).sujet];
    expect(permis.filter((s) => !sujetPermis(prod, s))).toEqual([]);
    const interdits = [
      sujetReglageSet(prod, 'heure_limite'), sujetReglageSet(prod, 'revenir_au_fichier'), 'pont-otf/reglage/revenir_au_fichier', 'pont-otf/reglage/intensite', 'pont-otf/reglage/+',
      'homeassistant/switch/pont_otf/reglage_heure_limite/config', 'homeassistant/time/pont_otf/heure_limite/config', 'pont-otf-dev/reglage/heure_limite',
    ];
    expect(interdits.filter((s) => sujetPermis(prod, s))).toEqual([]);
  });
});

describe('une valeur reçue', () => {
  it('heure : HH:MM ou HH:MM:00 ; tout le reste est refusé, jamais corrigé', () => {
    const d = banc(SOLEM).un('heure_limite');
    for (const c of ['19:00', '19:00:00', ' 19:00 ']) expect(lireValeur(d, c)).toEqual({ valeur: '19:00' });
    for (const c of ['', '19', '25:00', '19:60', '9:00', '19:00:30', 'None', '"19:00"']) expect(lireValeur(d, c)).toHaveProperty('raison');
    expect([etatMqtt(d, '19:00'), etatMqtt(d, null)]).toEqual(['19:00:00', '00:00:00']);
  });

  it('HA passe devant le fichier, et le fichier changé ensuite est dit', () => {
    const b = banc(structuredClone(SOLEM));
    expect(b.montre('heure_limite')).toBe('20:00');
    expect(b.mettre('heure_limite', '19:00:00').refus).toBeNull();
    expect([b.montre('heure_limite'), b.appliquer().solem!.enchainement!.heure_limite, b.appliquer().alertes]).toEqual(['19:00', '19:00', []]);
    const change = structuredClone(SOLEM);
    change.enchainement.heure_limite = '21:00';
    const a = appliquerReglages(b.memoire(), change, ZONES);
    expect(a.solem!.enchainement!.heure_limite).toBe('19:00');
    expect(a.alertes).toEqual(['Heure limite du jour : le fichier dit 21:00, Home Assistant dit 19:00 (Home Assistant passe devant).']);
  });

  it('heures qui ne vont pas ensemble : montrées, dites incomplètes, les dernières complètes servent', () => {
    const b = banc(solemPont());
    b.mettre('heure_limite', '19:00');
    const r = b.mettre('heure_limite', '08:00');
    expect([r.refus, r.incomplet, b.montre('heure_limite')]).toEqual([null, true, '08:00']);
    expect(b.appliquer().solem!.enchainement!.heure_limite).toBe('19:00');
    expect(b.appliquer().alertes.join()).toContain('incomplets (heures)');
    expect(b.mettre('heure_limite', '18:00').incomplet).toBe(false);
    expect([b.appliquer().solem!.enchainement!.heure_limite, b.appliquer().alertes]).toEqual(['18:00', []]);
  });
});

describe('heures, plage et jours interdits (8b)', () => {
  it('seuls les réglages utilisés sont montrés ; chaque discovery est permise, chaque « …/set » refusé', () => {
    expect(banc(SOLEM).defs().map((d) => d.id)).toEqual([
      'heure_limite', 'duree_max_programmateur_a_programme_a', 'duree_max_programmateur_b_programme_a', 'type_arrosage_programmateur_a_programme_a', 'type_arrosage_programmateur_b_programme_a', 'ordre_jour_1', 'ordre_jour_2', 'surface_lignes_exemple_verger_1', 'arroser_engrais_verts', 'kc_max_part_min',
    ]);
    const defs = banc(solemPont()).defs();
    const ids = defs.map((d) => d.id);
    expect(ids).toEqual(expect.arrayContaining(['debut_jour', 'heure_limite', 'debut_nuit', 'fin_nuit', 'plage_de', 'plage_a', 'plage_active', 'interdit_lundi', 'interdit_dimanche']));
    expect(new Set(ids).size).toBe(ids.length);
    for (const d of defs) {
      expect([d.id, sujetPermis(prod, discoveryReglage(prod, d).sujet), sujetPermis(prod, `pont-otf/reglage/${d.id}`), sujetPermis(prod, sujetReglageSet(prod, d.id))]).toEqual([d.id, true, true, false]);
    }
    const sansNuit = solemPont();
    delete sansNuit.enchainement.nuit;
    sansNuit.enchainement.exclus = SOLEM.enchainement.exclus;
    expect(banc(sansNuit).defs().some((d) => d.id.endsWith('_nuit'))).toBe(false);
    expect(defs.find((d) => d.id === 'plage_active')!.nom).toContain("n'arrête pas Solem");
  });
  it('jour, limite et nuit se contrôlent ensemble', () => {
    const b = banc(solemPont());
    expect(b.mettre('fin_nuit', '09:30').incomplet).toBe(true);
    expect(b.appliquer().solem!.enchainement!.nuit!.fin).toBe('05:30');
    expect(b.mettre('debut_jour', '10:00').incomplet).toBe(false);
    expect(b.appliquer().solem!.enchainement).toMatchObject({ debut: ['10:00'], nuit: { fin: '09:30' } });
  });
  it('plage : sans heures, activation refusée ; réglée, elle compte tout de suite ; jamais de brouillon', () => {
    const b = banc(solemPont());
    expect(etatMqtt(b.un('plage_de'), b.montre('plage_de'))).toBe('00:00:00');
    expect(b.mettre('plage_active', 'ON').refus).toContain("régler d'abord");
    b.mettre('plage_de', '10:00');
    b.mettre('plage_a', '18:00');
    expect(b.appliquer().solem!.enchainement!.plage_interdite).toEqual({ de: '10:00', a: '18:00', active: false });
    expect(b.mettre('plage_active', 'ON')).toMatchObject({ refus: null, incomplet: false });
    expect(b.appliquer().solem!.enchainement!.plage_interdite!.active).toBe(true);
    expect(b.mettre('plage_a', '10:00').refus).toContain('égales');
    expect(b.montre('plage_a')).toBe('18:00');
  });
  it('jours interdits : ajoutés ou retirés un par un ; le septième est refusé', () => {
    const s = solemPont();
    s.frequence.jours_interdits = ['dimanche'];
    const b = banc(s);
    expect([b.montre('interdit_dimanche'), b.montre('interdit_lundi')]).toEqual([true, false]);
    b.mettre('interdit_dimanche', 'OFF');
    for (const j of ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi']) expect(b.mettre(`interdit_${j}`, 'ON').refus).toBeNull();
    expect(b.appliquer().solem!.frequence!.jours_interdits).toHaveLength(6);
    expect(b.mettre('interdit_dimanche', 'ON').refus).toContain('au moins un jour');
    expect(b.mettre('interdit_lundi', 'oui').refus).toBe('ON ou OFF est attendu');
  });
});

describe('écarts, durées max, ordre, surfaces (8c)', () => {
  it('nombres : bornes et pas, dits dans le refus ; « 3.0 » de HA vaut 3', () => {
    const b = banc(solemPont());
    expect(b.mettre('ecart_max_pendulaire', '3.0').refus).toBeNull();
    expect(b.appliquer().solem!.frequence!.systemes.pendulaire!.ecart_max_jours).toBe(3);
    for (const v of ['0', '8', '2.5', '', 'x']) expect([v, b.mettre('ecart_max_pendulaire', v).refus]).not.toEqual([v, null]);
    // Seulement les systèmes utilisés ; une exception compte.
    expect(b.defs().filter((d) => d.id.startsWith('ecart_max_')).map((d) => d.id).sort()).toEqual(['ecart_max_aspersion', 'ecart_max_goutte_planche', 'ecart_max_goutte_verger', 'ecart_max_micro_aspersion', 'ecart_max_pendulaire']);
  });
  it('durée max : de minutes_min à 5 min sous « ouverture_max_min », jamais plus de 240 ; jamais sous la valeur du fichier', () => {
    const s = solemPont();
    const b = banc(s);
    expect(b.un('duree_max_programmateur_a_programme_a')).toMatchObject({ min: 2, max: 55, fichier: 40 });
    expect(b.un('duree_max_programmateur_b_programme_b')).toMatchObject({ max: 240 });
    expect(b.mettre('duree_max_programmateur_a_programme_a', '56').refus).toContain('vanne bloquée');
    b.mettre('duree_max_programmateur_a_programme_a', '30');
    expect(b.appliquer().solem!.programmes.map((p) => p.minutes_max)).toEqual([30, 40, 240]);
    s.programmes[0].minutes_max = 60;
    expect(b.un('duree_max_programmateur_a_programme_a').max).toBe(60);
  });
  it("deux noms qui donnent le même identifiant : aucun n'est montré, et c'est dit", () => {
    const s = structuredClone(SOLEM);
    s.programmes[1].interrupteur = s.programmes[0].interrupteur;
    s.programmes[1].programme = 'programme-a';
    s.enchainement.ordre[1] = { interrupteur: s.programmes[0].interrupteur, programme: 'programme-a' };
    const a = banc(s).appliquer();
    expect(a.definitions.some((d) => d.id.startsWith('duree_max_'))).toBe(false);
    expect(a.alertes.join()).toContain('deux noms trop proches');
  });

  const A = 'Programmateur A « Programme A »';
  const B = 'Programmateur B « Programme A »';
  const ordreDe = (b: ReturnType<typeof banc>) => b.appliquer().solem!.enchainement!.ordre.map((r) => r.interrupteur);
  it.each([['jours déclarés', () => structuredClone(SOLEM)], ['jours du pont', solemPont]])('échanger deux programmes en deux gestes (%s) : le dernier ordre complet sert entre les deux', (_n, faire) => {
    const b = banc(faire());
    expect(etatMqtt(b.un('ordre_jour_1'), b.montre('ordre_jour_1'))).toBe(A);
    const avant = ordreDe(b);
    expect(b.mettre('ordre_jour_1', B)).toMatchObject({ refus: null, incomplet: true });
    expect([ordreDe(b), b.appliquer().alertes.join()]).toEqual([avant, expect.stringContaining('incomplets (ordre du jour)')]);
    expect(b.mettre('ordre_jour_2', A)).toMatchObject({ refus: null, incomplet: false });
    expect([ordreDe(b), b.appliquer().alertes]).toEqual([[...avant].reverse(), []]);
    expect(b.mettre('ordre_jour_1', 'Autre').refus).toBe('programme inconnu');
  });
  it("programme renommé dans le fichier : l'ordre de HA est mis de côté, celui du fichier sert, et c'est dit ; un nouveau réglage repart du fichier", () => {
    const s = solemPont();
    const b = banc(s);
    b.mettre('ordre_jour_1', B);
    b.mettre('ordre_jour_2', A);
    s.programmes[0].programme = s.enchainement.ordre[0].programme = 'Programme Z';
    expect(ordreDe(b)).toEqual(['switch.programmateur_a_arrosage_active', 'switch.programmateur_b_arrosage_active']);
    expect(b.appliquer().alertes.join()).toContain('mis de côté (ordre du jour)');
    b.mettre('ordre_jour_1', B);
    b.mettre('ordre_jour_2', 'Programmateur A « Programme Z »');
    expect([ordreDe(b)[0], b.appliquer().alertes]).toEqual(['switch.programmateur_b_arrosage_active', []]);
  });

  it('surface des lignes : au plus la bande ; inconnue : « None » ; posée dans les zones du plan', () => {
    const b = banc(solemPont());
    const id = 'surface_lignes_exemple_verger_1';
    expect(b.un(id)).toMatchObject({ max: 100, fichier: 40 });
    for (const v of ['0', '100.5', '-1']) expect(b.mettre(id, v).refus).not.toBeNull();
    expect(b.mettre(id, '50.5').refus).toBeNull();
    expect(b.appliquer().zones.vannes.find((v) => v.type === 'verger')!.surface_lignes_m2).toBe(50.5);
    expect(ZONES.vannes.find((v) => v.type === 'verger')!.surface_lignes_m2).toBe(40);
    const sans = structuredClone(ZONES);
    sans.vannes.find((v) => v.type === 'verger')!.surface_lignes_m2 = null;
    const c = banc(solemPont(), sans);
    expect(etatMqtt(c.un(id), c.montre(id))).toBe('None');
  });
});

describe("type d'arrosage par programme (suite du lot 29)", () => {
  const id = 'type_arrosage_programmateur_a_programme_a';
  const systemes = (b: ReturnType<typeof banc>) => Object.fromEntries(b.appliquer().zones.vannes.map((v) => [v.entite, v.systeme]));
  it('jardins seulement, serres comprises ; « Selon le fichier » au départ ; jamais le système des seuls vergers', () => {
    const b = banc(solemPont());
    expect(b.defs().filter((d) => d.id.startsWith('type_arrosage_')).map((d) => d.id)).toEqual([id, 'type_arrosage_programmateur_b_programme_a']);
    expect(b.un(id).options!.map((o) => o.libelle)).toEqual(['Selon le fichier', 'goutte_planche', 'aspersion', 'micro_aspersion', 'pendulaire']);
    expect(etatMqtt(b.un(id), b.montre(id))).toBe('Selon le fichier');
    expect(sujetPermis(prod, discoveryReglage(prod, b.un(id)).sujet)).toBe(true);
  });
  it('la serre passe en micro-aspersion, les autres vannes ne bougent pas ; retour au fichier possible', () => {
    const b = banc(solemPont());
    const avant = systemes(b);
    expect(b.mettre(id, 'micro_aspersion').refus).toBeNull();
    expect(systemes(b)).toEqual({ ...avant, 'valve.exemple_serre_1': 'micro_aspersion' });
    expect(b.mettre(id, 'brume').refus).toBe('choix inconnu');
    b.mettre(id, 'Selon le fichier');
    expect(systemes(b)).toEqual(avant);
  });
  it("intensité inconnue : pas proposé ; choix disparu de la config : le fichier sert, et c'est dit", () => {
    const b = banc(solemPont());
    b.mettre(id, 'micro_aspersion');
    const z = structuredClone(ZONES);
    z.systemes.micro_aspersion = null;
    const a = appliquerReglages(b.memoire(), solemPont(), z);
    expect(a.zones.vannes[0]!.systeme).toBe('pendulaire');
    expect(a.alertes.join()).toContain("n'est plus possible");
  });
  it('le plan suit : intensité du type choisi, sinon celle mesurée sur la vanne', async () => {
    const d = racine();
    const serre = async () => (await preparerPlan({ racine: d, env: ENV, type: 'dimanche', date: '2027-06-13', lecture: 'charger' })).vannes.find((v) => v.vanne === 'valve.exemple_serre_1')!;
    expect(await serre()).toMatchObject({ systeme: 'pendulaire', intensite_mm_h: 14 });
    const b = banc(SOLEM);
    b.mettre(id, 'micro_aspersion');
    ecrireMemoire(d, 'dev', b.memoire());
    expect(await serre()).toMatchObject({ systeme: 'micro_aspersion', intensite_mm_h: 25 });
    const f = path.join(d, 'config', 'zones.exemple.yaml');
    writeFileSync(f, readFileSync(f, 'utf8').replace('    systeme: pendulaire\n', '    systeme: pendulaire\n    intensites: { micro_aspersion: 30 }\n'));
    expect(await serre()).toMatchObject({ systeme: 'micro_aspersion', intensite_mm_h: 30 });
  });
});

describe('levée des semis directs (suite du lot 29)', () => {
  const avecSemis = () => ({ ...structuredClone(ZONES), semis_direct: { systeme: 'micro_aspersion', types: ['plein_champ'] } }) as Zones;
  it('durée : montrée seulement avec le bloc « semis_direct », 14 par défaut, posée dans les zones', () => {
    expect(banc(solemPont()).un('semis_jours')).toBeUndefined();
    const b = banc(solemPont(), avecSemis());
    expect(b.un('semis_jours')).toMatchObject({ fichier: 14, min: 1, max: 90 });
    for (const v of ['0', '91', '10.5']) expect(b.mettre('semis_jours', v).refus).not.toBeNull();
    expect(b.mettre('semis_jours', '10').refus).toBeNull();
    expect(b.appliquer().zones.semis_direct!.jours).toBe(10);
    expect(sujetPermis(prod, discoveryReglage(prod, b.un('semis_jours')).sujet)).toBe(true);
  });
  it('engrais verts : éteint au départ, allumé depuis HA, posé dans les zones', () => {
    const b = banc(SOLEM);
    expect(b.montre('arroser_engrais_verts')).toBe(false);
    expect(b.mettre('arroser_engrais_verts', 'ON').refus).toBeNull();
    expect(b.appliquer().zones.arroser_engrais_verts).toBe(true);
    expect(sujetPermis(prod, discoveryReglage(prod, b.un('arroser_engrais_verts')).sujet)).toBe(true);
  });
  it('le plan et le passage de 02 h 30 comptent avec la durée réglée dans HA', async () => {
    const d = racine();
    const f = path.join(d, 'config', 'zones.exemple.yaml');
    writeFileSync(f, readFileSync(f, 'utf8').replace('#semis_direct:', 'semis_direct:'));
    const zones = parse(readFileSync(f, 'utf8')) as Zones;
    const systeme = async () => {
      const p = await preparerPassage({ racine: d, env: ENV, environnement: dev, memoire: { jetonRefuse: false }, date: '2027-06-10' });
      const plan = await preparerPlan({ racine: d, env: ENV, type: 'dimanche', date: '2027-06-13', lecture: 'charger' });
      expect(plan.erreur).toBeNull();
      return p.resultat!.vannes.find((v) => v.entite === 'valve.exemple_champ_1')!.systeme;
    };
    // Courge semée la semaine du 24 mai : le 10 juin est le jour 17.
    expect(await systeme()).toBe('aspersion');
    const b = banc(SOLEM, zones);
    b.mettre('semis_jours', '21');
    ecrireMemoire(d, 'dev', b.memoire());
    expect(await systeme()).toBe('micro_aspersion');
    // Réglages abîmés : les fichiers servent, et c'est dit.
    writeFileSync(fichierReglages(d, 'dev'), '{');
    const p = await preparerPassage({ racine: d, env: ENV, environnement: dev, memoire: { jetonRefuse: false }, date: '2027-06-10' });
    expect(p.resultat!.vannes.find((v) => v.entite === 'valve.exemple_champ_1')!.systeme).toBe('aspersion');
    expect(JSON.stringify(p.alertes)).toContain('non appliqués au Kc du jour');
  });
});

describe('la mémoire', () => {
  it('fichier absent : rien ; abîmé ou de forme inconnue : pas de plan, jamais « aucun réglage »', async () => {
    const d = racine();
    expect(lireMemoire(d, 'dev')).toEqual(memoireVide());
    ecrireMemoire(d, 'dev', memoireVide());
    for (const contenu of ['{', '{}', '{"version":2,"valeurs":{},"complets":{}}', '{"version":1,"valeurs":{"x":{"valeur":null}},"complets":{}}']) {
      writeFileSync(fichierReglages(d, 'dev'), contenu);
      expect(() => lireMemoire(d, 'dev')).toThrow(ReglagesAbimes);
    }
    const plan = await preparerPlan({ racine: d, env: ENV, type: 'dimanche', date: '2027-06-13', lecture: 'charger' });
    expect(plan.erreur).toContain('est abîmé');
    expect(plan.envois).toEqual([]);
  });

  it('le plan suit le réglage de HA', async () => {
    const d = racine();
    const b = banc(SOLEM);
    b.mettre('heure_limite', '13:05');
    ecrireMemoire(d, 'dev', b.memoire());
    const plan = await preparerPlan({ racine: d, env: ENV, type: 'dimanche', date: '2027-06-13', lecture: 'charger' });
    expect(plan.enchainement!.heure_limite).toBe('13:05');
    expect(plan.enchainement!.refus).toContain("l'heure limite 13:05");
  });
});

describe('la gestion dans la boucle', () => {
  const attendre = () => new Promise((r) => setTimeout(r, 15));
  function monter(d = racine()) {
    const lignes: string[] = [];
    const envoyes: Array<{ sujet: string; charge: string }> = [];
    const g: Gestion = creerGestion({ racine: d, env: ENV, environnement: dev, maintenant: () => JEUDI, ecrire: (l) => lignes.push(l), ecartMs: 1 });
    g.brancher((m) => envoyes.push(...m));
    const capteur = () => JSON.parse(envoyes.filter((m) => m.sujet === 'pont-otf-dev/reglages').at(-1)!.charge) as EtatReglages;
    const recu = async (id: string, charge: string, retenu = false) => { g.recu(`pont-otf-dev/reglage/${id}/set`, charge, retenu); await attendre(); };
    return { d, g, lignes, envoyes, capteur, recu };
  }

  it('accepté : gardé et republié ; refusé : ancienne valeur republiée et raison ; retenu ou inconnu : ignoré', async () => {
    const x = monter();
    await x.recu('heure_limite', '19:00', true);
    await x.recu('intensite', '3');
    x.g.recu('pont-otf/reglage/heure_limite/set', '19:00', false);
    await attendre();
    expect(existsSync(fichierReglages(x.d, 'dev'))).toBe(false);
    await x.recu('heure_limite', '19:00:00');
    expect(lireMemoire(x.d, 'dev').valeurs.heure_limite).toEqual({ valeur: '19:00', le: JEUDI.toISOString(), fichier: '20:00' });
    expect(x.envoyes).toContainEqual({ sujet: 'pont-otf-dev/reglage/heure_limite', charge: '19:00:00', retain: true });
    expect(x.capteur()).toMatchObject({ nombre: 1, dernier_refus: null, reglages: [{ nom: 'Heure limite du jour', valeur: '19:00', fichier: '20:00' }] });
    x.envoyes.length = 0;
    await x.recu('heure_limite', 'bientôt');
    expect(x.envoyes[0]).toMatchObject({ sujet: 'pont-otf-dev/reglage/heure_limite', charge: '19:00:00' });
    expect(x.capteur().dernier_refus).toMatchObject({ reglage: 'Heure limite du jour', raison: 'une heure HH:MM est attendue' });
  });

  it('messages en rafale : une seule écriture, la dernière valeur', async () => {
    const x = monter();
    for (const h of ['17:00', '18:00', '19:30']) x.g.recu('pont-otf-dev/reglage/heure_limite/set', h, false);
    await attendre();
    expect(lireMemoire(x.d, 'dev').valeurs.heure_limite!.valeur).toBe('19:30');
    expect(x.lignes.filter((l) => l.startsWith('Réglage reçu'))).toHaveLength(1);
  });

  it('« Revenir au fichier » : réglages mis de côté, pas effacés ; répare aussi un fichier abîmé', async () => {
    const x = monter();
    await x.recu('heure_limite', '19:00');
    writeFileSync(fichierReglages(x.d, 'dev'), '{');
    await x.recu('heure_limite', '18:00');
    expect(x.capteur().dernier_refus!.raison).toContain('abîmé');
    expect(readFileSync(fichierReglages(x.d, 'dev'), 'utf8')).toBe('{');
    await x.recu('revenir_au_fichier', 'autre');
    expect(existsSync(fichierReglages(x.d, 'dev'))).toBe(true);
    await x.recu('revenir_au_fichier', 'PRESS');
    expect(existsSync(fichierReglages(x.d, 'dev'))).toBe(false);
    expect(readdirSync(path.join(x.d, 'donnees')).some((f) => f.startsWith('reglages-dev.avant-'))).toBe(true);
    expect(x.capteur()).toMatchObject({ nombre: 0, alertes: [], dernier_refus: null });
    expect(x.envoyes.filter((m) => m.sujet === 'pont-otf-dev/reglage/heure_limite').at(-1)!.charge).toBe('20:00:00');
  });

  it("donnees/ non modifiable : refusé et dit, l'ancienne valeur reste", async () => {
    const x = monter();
    writeFileSync(path.join(x.d, 'donnees'), 'pas un dossier');
    await x.recu('heure_limite', '19:00');
    expect(x.capteur().dernier_refus!.raison).toContain('perdu');
    expect(x.envoyes.find((m) => m.sujet === 'pont-otf-dev/reglage/heure_limite')!.charge).toBe('20:00:00');
  });

  it('un réglage qui disparaît de la config est retiré de HA', () => {
    const x = monter();
    expect(x.g.messages().some((m) => m.sujet.includes('reglage_heure_limite') && m.charge)).toBe(true);
    regler(x.d, ['enchainement', 'actif'], false);
    const m = x.g.messages();
    expect(m.filter((y) => y.charge === '').map((y) => y.sujet)).toEqual(['heure_limite', 'ordre_jour_1', 'ordre_jour_2'].flatMap((id) => [`homeassistant/${id === 'heure_limite' ? 'time' : 'select'}/pont_otf_dev/reglage_${id}/config`, `pont-otf-dev/reglage/${id}`]));
    expect(x.g.messages().some((y) => y.charge === '')).toBe(false);
  });
});

describe('plan en attente et réglages changés (8d)', () => {
  it("texte des interdictions : heure limite, nuit, jours, plage, brouillon ; une valeur remise revient au même texte", () => {
    const b = banc(solemPont());
    const depart = b.appliquer().interdictions;
    expect(depart).toBe('heure limite 20:00 ; nuit 22:00 → 05:30 ; jours interdits : aucun ; plage interdite : aucune');
    const change = (id: string, v: string) => { b.mettre(id, v); return b.appliquer().interdictions; };
    expect(change('heure_limite', '19:00')).toContain('heure limite 19:00');
    expect(change('heure_limite', '08:00')).toBe('heure limite 19:00 ; nuit 22:00 → 05:30 ; jours interdits : aucun ; plage interdite : aucune ; en attente : Heure limite du jour 08:00');
    expect(change('heure_limite', '20:00')).toBe(depart);
    expect(change('interdit_mardi', 'ON')).toContain('jours interdits : mardi');
    expect(change('interdit_mardi', 'OFF')).toBe(depart);
    // Plage pas active : rien d'interdit, le plan proposé reste bon.
    expect([change('plage_de', '10:00'), change('plage_a', '18:00')]).toEqual([depart, depart]);
    expect(change('plage_active', 'ON')).toContain('plage interdite : 10:00 → 18:00');
    // Une durée max ou un ordre n'est pas une interdiction.
    b.mettre('plage_active', 'OFF');
    expect(change('duree_max_programmateur_a_programme_a', '30')).toBe(depart);
    expect(banc(SOLEM).appliquer().interdictions).toBe('heure limite 20:00');
    expect(appliquerReglages(memoireVide(), {}, ZONES).interdictions).toBeNull();
  });

  const demander = (d: string, type: 'dimanche' | 'mercredi' | 'recalcul', date: string) => preparerPlan({ racine: d, env: ENV, type, date, lecture: 'charger' });
  const regler8 = (d: string, valeurs: Record<string, string>) => {
    const b = banc(SOLEM);
    for (const [id, v] of Object.entries(valeurs)) expect(b.mettre(id, v).refus).toBeNull();
    ecrireMemoire(d, 'dev', b.memoire());
  };
  it('le plan porte le texte du capteur, à l\'identique ; fichier abîmé : capteur « inconnu », donc plan refusé par HA', async () => {
    const d = racine();
    regler8(d, { heure_limite: '19:00' });
    const plan = await demander(d, 'dimanche', '2027-06-13');
    const g = creerGestion({ racine: d, env: ENV, environnement: dev, maintenant: () => JEUDI, ecrire: () => {} });
    const capteur = () => (JSON.parse(g.messages().find((m) => m.sujet === 'pont-otf-dev/reglages')!.charge) as EtatReglages).interdictions;
    const publie = JSON.parse(messagesPlan(dev, plan).etats.at(-1)!.charge) as Record<string, unknown>;
    expect(publie.interdictions).toMatch(/^heure limite 19:00 ; vannes : repère v[0-9a-f]{12}$/);
    expect(capteur()).toBe(publie.interdictions);
    expect(publie).not.toHaveProperty('reglages');
    regler8(d, { heure_limite: '18:00' });
    expect(capteur()).not.toBe(publie.interdictions);
    writeFileSync(fichierReglages(d, 'dev'), '{');
    expect(capteur()).toBeNull();
  });
  it("réglages changés depuis le dernier plan publié : dits une fois ; un plan en erreur ne les fait pas oublier", async () => {
    const d = racine();
    const publier = (p: PlanSemaine) => writeFileSync(fichierPlanPublie(d, dev), JSON.stringify(p));
    const p1 = await demander(d, 'dimanche', '2027-06-13');
    expect(p1.reglages_changes).toEqual([]);
    ecrirePlan(d, p1); // crée donnees/
    publier(p1);
    regler8(d, { heure_limite: '19:00', surface_lignes_exemple_verger_1: '50' });
    const enErreur = await preparerPlan({ racine: d, env: { ...ENV, SOURCE_METEO: 'autre' }, type: 'dimanche', lecture: 'charger' });
    expect([enErreur.erreur !== null, enErreur.reglages]).toEqual([true, p1.reglages]);
    publier(enErreur);
    const p2 = await demander(d, 'dimanche', '2027-06-13');
    expect(p2.reglages_changes).toEqual(['Heure limite du jour : 20:00 → 19:00', 'Surface des lignes : exemple_verger_1 : 40 m² → 50 m² (le bilan du sol relit aussi ses derniers jours avec cette surface)']);
    publier(p2);
    expect((await demander(d, 'dimanche', '2027-06-13')).reglages_changes).toEqual([]);
  });
  it("npm run plan : le capteur « Réglages » part avant le plan, avec le même texte, même si le fichier vient de changer", async () => {
    const d = racine();
    const broker = await demarrerFauxBroker();
    try {
      const env = { ...ENV, MQTT_URL: broker.url };
      const { commandePlan } = await import('../src/plan/commande.ts');
      await commandePlan({ racine: d, env, args: ['--date=2027-06-13'], ecrire: () => {} }, { delaiMs: 0 });
      const sujets = broker.recus.map((m) => m.sujet);
      expect(sujets.indexOf('pont-otf-dev/reglages')).toBeGreaterThanOrEqual(0);
      expect(sujets.indexOf('pont-otf-dev/reglages')).toBeLessThan(sujets.indexOf('pont-otf-dev/plan_semaine'));
      const lire = (s: string) => (JSON.parse(broker.retenus.get(s)!) as { interdictions: string }).interdictions;
      expect(lire('pont-otf-dev/reglages')).toBe(lire('pont-otf-dev/plan_semaine'));
    } finally {
      await broker.fermer();
    }
  });
  it('recalcul sans proposition : les alertes de la plage restent dites avec le plan gardé', () => {
    const d = racine();
    const valide = { type: 'dimanche', debut: '2027-06-14', fin: '2027-06-20', calcule_le: '2027-06-13T16:00:00.000Z', environnement: 'dev', source_otf: 'faux', erreur: null, envois: [{}], vannes: [], alertes: [] } as unknown as PlanSemaine;
    mkdirSync(path.dirname(fichierPlanPublie(d, dev)), { recursive: true });
    writeFileSync(fichierPlanPublie(d, dev), JSON.stringify(valide));
    const vide = { ...valide, type: 'recalcul', date_du_calcul: '2027-06-15', debut: '2027-06-15', origine: 'bouton', envois: [], sans_proposition: [], alertes: ['Solem arrose encore dans la plage interdite (10:00 → 18:00) : x.', 'Jours et heures non proposés : y. Pour 98 min : début à 08:22 au plus tard.', 'Autre chose.'] } as unknown as PlanSemaine;
    const r = choisirPlanAPublier(d, dev, vide, () => {});
    expect([r.garde, r.plan.recalcul_sans_proposition?.alertes]).toEqual([true, vide.alertes.slice(0, 2)]);
  });
  it('mercredi, sans autre écart : réglages changés depuis dimanche → plan corrigé proposé, jamais « maintenu »', async () => {
    const d = racine();
    ecrirePlan(d, await demander(d, 'dimanche', '2027-06-13'));
    const avant = await demander(d, 'mercredi', '2027-06-16');
    regler8(d, { heure_limite: '19:00' });
    const apres = await demander(d, 'mercredi', '2027-06-16');
    expect(apres.alertes.join()).toContain('Réglages changés depuis le plan du dimanche : Heure limite du jour : 20:00 → 19:00');
    expect([avant.reference !== null, avant.alertes.join().includes('Réglages changés')]).toEqual([true, false]);
    expect([apres.a_proposer, apres.alertes.join().includes('maintenu')]).toEqual([true, false]);
  });
});

describe('de bout en bout, avec le faux broker', () => {
  it('la boucle publie les réglages, en reçoit un, ne lance aucun calcul, et dit « offline » en partant', async () => {
    const d = racine();
    const broker = await demarrerFauxBroker();
    let t = JEUDI.getTime();
    let n = 0;
    let fait = false;
    const lignes: string[] = [];
    await commandePont({ racine: d, args: ['--surveiller'], ecrire: (l) => lignes.push(l), env: { ...ENV, MQTT_URL: broker.url } }, {
      delaiMs: 0, continuer: () => n++ < 1,
      horloge: {
        maintenant: () => t,
        dormir: async (ms) => {
          if (!fait) {
            fait = true;
            while (broker.retenus.get('pont-otf-dev/reglages_ecoute') !== 'online') await new Promise((r) => setTimeout(r, 5));
            expect(broker.retenus.get('pont-otf-dev/reglage/heure_limite')).toBe('20:00:00');
            expect(broker.emettre('pont-otf-dev/reglage/heure_limite/set', '19:00:00')).toBe(1);
            while (broker.retenus.get('pont-otf-dev/reglage/heure_limite') !== '19:00:00') await new Promise((r) => setTimeout(r, 5));
          }
          t += ms;
        },
      },
    });
    expect(broker.retenus.get('pont-otf-dev/reglages_ecoute')).toBe('offline');
    expect(lireMemoire(d, 'dev').valeurs.heure_limite!.valeur).toBe('19:00');
    expect(lignes.some((l) => l.startsWith('Plan de la semaine ('))).toBe(false);
    expect(broker.connexions.some((c) => c.will?.topic === 'pont-otf-dev/reglages_ecoute' && c.will.payload.toString() === 'offline')).toBe(true);
    expect(broker.recus.every((m) => sujetPermis(dev, m.sujet))).toBe(true);
    await broker.fermer();
  });
});
