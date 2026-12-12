// Étape 5 : ce que le pont publie, sur le faux plan et un faux broker. Aucun .env n'est lu.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { prochainPassage, surveiller } from '../src/publication/boucle.ts';
import { commandePont, commandeRetirer } from '../src/publication/commande.ts';
import { lireReglagesMqtt, publier } from '../src/publication/mqtt.ts';
import { preparerPassage, type DemandePassage, type Passage } from '../src/publication/passage.ts';
import { lireEnvironnement, sujetPermis } from '../src/publication/sujets.ts';
import type { RequeteFetch } from '../src/otf/client.ts';
import { faussesReponses } from '../src/otf/source.ts';
import type { Appel } from '../src/zones/commandes.ts';
import { demarrerFauxBroker, type FauxBroker } from './faux-broker.ts';

const RACINE = path.join(import.meta.dirname, '..');
const DEV = lireEnvironnement(undefined);
/** 15 juin 2027, 02 h 30 à Paris. */
const INSTANT = new Date('2027-06-15T00:30:00Z');
const SERRE = 'pont-otf-dev/vanne/exemple_serre_1';
const CHAMP = 'pont-otf-dev/vanne/exemple_champ_1';
const dossiers: string[] = [];

/** Une copie du faux plan et des modèles de config : les tests n'écrivent pas dans le projet. */
function racineJetable(): string {
  const dossier = mkdtempSync(path.join(tmpdir(), 'pont-otf-'));
  dossiers.push(dossier);
  cpSync(path.join(RACINE, 'exemples'), path.join(dossier, 'exemples'), { recursive: true });
  cpSync(path.join(RACINE, 'config'), path.join(dossier, 'config'), {
    recursive: true,
    filter: (f) => !f.endsWith('.yaml') || f.endsWith('.exemple.yaml'),
  });
  return dossier;
}
afterAll(() => {
  for (const d of dossiers) rmSync(d, { recursive: true, force: true });
});

const demande = (racine: string, plus: Partial<DemandePassage> = {}): DemandePassage => ({
  racine, env: { SOURCE_OTF: 'faux', OTF_SAISON: '2027' }, environnement: DEV, memoire: { jetonRefuse: false }, maintenant: INSTANT, ...plus,
});
const charge = (p: Passage, sujet: string) => {
  const m = [...p.discovery, ...p.etats].find((x) => x.sujet === sujet);
  if (!m) throw new Error(`pas de message ${sujet}`);
  return JSON.parse(m.charge);
};
const modifier = (racine: string, fichier: string, f: (texte: string) => string) => {
  const chemin = path.join(racine, fichier);
  writeFileSync(chemin, f(readFileSync(chemin, 'utf8')));
};
const reponse = (status: number): RequeteFetch => async () => ({ status, ok: false, json: async () => ({}) });

describe('discovery (SPEC § 7)', () => {
  it('appareil dev, identifiants pont_otf_dev_, 36 h d\'expiration, retenue', async () => {
    const p = await preparerPassage(demande(racineJetable()));
    // 3 capteurs communs + 4 par vanne × 4 vannes
    expect(p.discovery).toHaveLength(19);
    expect(p.discovery.every((m) => m.retain)).toBe(true);
    const kc = charge(p, 'homeassistant/sensor/pont_otf_dev/exemple_serre_1_kc/config');
    expect(kc).toMatchObject({
      unique_id: 'pont_otf_dev_exemple_serre_1_kc',
      default_entity_id: 'sensor.pont_otf_dev_exemple_serre_1_kc',
      state_topic: SERRE,
      value_template: '{{ value_json.kc }}',
      expire_after: 129600,
      device: { name: 'Pont OTF (dev)', identifiers: ['pont_otf_dev'] },
    });
    for (const m of p.discovery) {
      expect(JSON.parse(m.charge).expire_after).toBe(129600);
      expect(JSON.parse(m.charge)).not.toHaveProperty('command_topic');
    }
  });

  it('en prod : « Pont OTF » et les sujets pont-otf/', async () => {
    const p = await preparerPassage(demande(racineJetable(), { environnement: lireEnvironnement('prod') }));
    const etat = charge(p, 'homeassistant/sensor/pont_otf/etat/config');
    expect(etat).toMatchObject({ default_entity_id: 'sensor.pont_otf_etat', state_topic: 'pont-otf/etat', device: { name: 'Pont OTF' } });
    expect(() => lireEnvironnement('production')).toThrow('PONT_ENV');
  });

  it('aucun sujet hors du pont n\'est permis', () => {
    for (const s of [
      'pont-otf-dev/etat', 'pont-otf-dev/vanne/exemple_serre_1', 'homeassistant/sensor/pont_otf_dev/etat/config',
    ]) expect(sujetPermis(DEV, s)).toBe(true);
    for (const s of [
      'garden/zone1', 'station/meteo/state', 'homeassistant/switch/pont_otf_dev/x/set', 'homeassistant/valve/pont_otf_dev/x/config',
      'homeassistant/sensor/pont_otf_dev/x/set', 'homeassistant/sensor/autre/x/config', 'homeassistant/status',
      'pont-otf/etat', 'pont-otf-dev/vanne/x/set', 'pont-otf-dev/#',
    ]) expect(sujetPermis(DEV, s), s).toBe(false);
  });
});

describe('états, faux plan, 15 juin 2027', () => {
  it('serre : Kc 451,8 / 605 = 0,747 ; part cultivée 605 / 3080 = 19,6 % ; état du pont retenu, vannes non', async () => {
    const p = await preparerPassage(demande(racineJetable()));
    expect(p.etat.etat).toBe('ok');
    expect(charge(p, SERRE)).toMatchObject({ kc: 0.747, part_cultivee: 19.6, culture_principale: 'Tomate', situation: 'ok', k_abri: 0.8 });
    expect(p.etats.filter((m) => m.retain).map((m) => m.sujet)).toEqual(['pont-otf-dev/etat']);
  });

  it('espèce sans Kc : Kc `null` (jamais 0), surface connue 508 / 720 = 0,706 ; verger 0,7', async () => {
    const p = await preparerPassage(demande(racineJetable()));
    expect(charge(p, CHAMP)).toMatchObject({ kc: null, kc_surface_connue: 0.706, situation: 'kc_inconnu' });
    expect(charge(p, 'pont-otf-dev/vanne/exemple_verger_1')).toMatchObject({ kc: 0.7, part_cultivee: null, situation: 'ok' });
  });

  it('culture au Kc le plus haut : capteur avec son Kc et sa surface en attributs', async () => {
    const p = await preparerPassage(demande(racineJetable()));
    expect(charge(p, 'homeassistant/sensor/pont_otf_dev/exemple_serre_1_culture_kc_max/config')).toMatchObject({
      default_entity_id: 'sensor.pont_otf_dev_exemple_serre_1_culture_kc_max',
      state_topic: SERRE,
      value_template: '{{ value_json.culture_kc_max }}',
      json_attributes_topic: SERRE,
      json_attributes_template: "{{ {'kc': value_json.culture_kc_max_kc, 'surface_m2': value_json.culture_kc_max_surface_m2} | tojson }}",
    });
    // Tomate : 0,9 sous toile tissée (0,81 sous bâche), devant la fève 0,63 et la salade 0,4 ; 16 × 22,5 = 360 m².
    expect(charge(p, SERRE)).toMatchObject({ culture_kc_max: 'Tomate', culture_kc_max_kc: 0.9, culture_kc_max_surface_m2: 360 });
    // Une espèce sans Kc : on ne sait pas quelle culture est la plus haute.
    expect(charge(p, CHAMP)).toMatchObject({ culture_kc_max: null, culture_kc_max_kc: null, culture_kc_max_surface_m2: null, culture_principale: 'Courge' });
    expect(charge(p, 'pont-otf-dev/vanne/exemple_verger_1')).toMatchObject({ culture_kc_max: 'verger', culture_kc_max_kc: 0.7, culture_kc_max_surface_m2: 100 });
    expect(charge(p, 'pont-otf-dev/vanne/exemple_champ_2')).toMatchObject({ culture_kc_max: 'aucune', culture_kc_max_kc: 0, culture_kc_max_surface_m2: 0 });
  });

  it('planches vides : Kc 0 et « aucune_culture », distinct de « Kc inconnu »', async () => {
    const p = await preparerPassage(demande(racineJetable(), { maintenant: new Date('2027-01-15T02:00:00Z') }));
    expect(charge(p, SERRE)).toMatchObject({ kc: 0, part_cultivee: 0, culture_principale: 'aucune', situation: 'aucune_culture' });
  });
});

describe('alertes', () => {
  it('espèces sans Kc, analogies, paillage sans facteur, emplacements, jardins sans vanne déclarés', async () => {
    const racine = racineJetable();
    const p = await preparerPassage(demande(racine));
    const a = charge(p, 'pont-otf-dev/alertes');
    expect(a.especes_sans_kc).toEqual(['Plante-sans-Kc (fictive)']);
    expect(a.analogies).toEqual(['Courge → fao-potiron']);
    expect(a.paillages_sans_facteur).toEqual(['toile_tissee']);
    expect(a.emplacements).toMatchObject({ jardin_inconnu: 0, sur_jardin_entier: 1 });
    expect(a.jardins_sans_vanne.map((j: { jardin: string; declare: boolean }) => [j.jardin, j.declare])).toContainEqual(['Bruyère 1', true]);
    expect(a.saison_a_verifier).toBeNull();
    expect(a.nombre).toBe(a.a_traiter.length);
    expect(charge(p, 'pont-otf-dev/planches_orphelines')).toEqual({ nombre: 0, jardins: [] });
  });


  it('méthode inconnue : nommée', async () => {
    const racine = racineJetable();
    modifier(racine, 'config/methodes.exemple.yaml', (t) => t.replace(/^\s+["']?Toile tissée["']?\s*:.*\n/m, ''));
    const p = await preparerPassage(demande(racine));
    expect(charge(p, 'pont-otf-dev/alertes').methodes_inconnues).toEqual(['Arrosage manuel', 'Toile tissée']);
  });

  it('OTF_SAISON différente de l\'année en cours : signalée', async () => {
    const p = await preparerPassage(demande(racineJetable(), { maintenant: new Date('2028-06-15T00:30:00Z') }));
    expect(charge(p, 'pont-otf-dev/alertes').saison_a_verifier).toContain('OTF_SAISON vaut 2027');
  });
});

describe('état ok / perime / erreur', () => {
  it('OTF en panne après une lecture réussie : `perime`, dernier plan republié', async () => {
    const racine = racineJetable();
    const premier = await preparerPassage(demande(racine));
    const second = await preparerPassage(demande(racine, { fetchImpl: reponse(500) }));
    expect(second.etat.etat).toBe('perime');
    expect(second.etat.derniere_lecture).toBe(premier.etat.derniere_lecture);
    expect(second.etat.message).toContain('Lecture OTF échouée');
    expect(charge(second, SERRE).kc).toBe(0.747);
    const limite = await preparerPassage(demande(racine, { fetchImpl: reponse(429) }));
    expect(limite.etat.etat).toBe('perime');
  });

  it('OTF en panne sans cache : `erreur`, aucune vanne publiée', async () => {
    const p = await preparerPassage(demande(racineJetable(), { fetchImpl: reponse(500) }));
    expect(p.etat.etat).toBe('erreur');
    expect(p.etat.derniere_lecture).toBeNull();
    expect(p.discovery).toHaveLength(3); // capteurs communs seulement
    expect(p.etats.map((m) => m.sujet)).toEqual(['pont-otf-dev/alertes', 'pont-otf-dev/planches_orphelines', 'pont-otf-dev/etat']);
    // Rien n'a pu être calculé : inconnu (`null`), jamais 0.
    expect(charge(p, 'pont-otf-dev/planches_orphelines')).toEqual({ nombre: null, jardins: null });
    expect(charge(p, 'pont-otf-dev/alertes')).toMatchObject({ planches_hors_plan: null, especes_sans_kc: null, jardins_sans_vanne: null });
  });

  it('401 : un seul appel, plus aucun essai aux passages suivants', async () => {
    let appels = 0;
    const fetchImpl: RequeteFetch = async () => {
      appels += 1;
      return { status: 401, ok: false, json: async () => ({}) };
    };
    const racine = racineJetable();
    const memoire = { jetonRefuse: false };
    await preparerPassage(demande(racine, { fetchImpl, memoire }));
    const p = await preparerPassage(demande(racine, { fetchImpl, memoire }));
    expect(appels).toBe(1);
    expect(p.etat.message).toContain('401');
  });

  it('zones.yaml en erreur : `erreur` avec la raison, pas de Kc publié', async () => {
    const racine = racineJetable();
    modifier(racine, 'config/zones.exemple.yaml', (t) => t.replace('k_abri: 0.8', 'k_abri: 8'));
    const p = await preparerPassage(demande(racine));
    expect(p.etat.etat).toBe('erreur');
    expect(p.resultat).toBeNull();
    expect(charge(p, 'pont-otf-dev/alertes').a_traiter.join()).toContain('k_abri');
    // Plan lu mais zones.yaml refusé : hors plan connu (0), jardins sans vanne inconnus.
    expect(charge(p, 'pont-otf-dev/planches_orphelines').nombre).toBeNull();
    expect(charge(p, 'pont-otf-dev/alertes').planches_hors_plan).toBe(0);
  });
});

describe('MQTT, faux broker', () => {
  let broker: FauxBroker;
  const lignes: string[] = [];
  const appel = (racine: string, plus: Record<string, string> = {}): Appel => ({
    racine,
    args: [],
    ecrire: (l) => lignes.push(l),
    env: { SOURCE_OTF: 'faux', OTF_SAISON: '2027', MQTT_URL: broker.url, MQTT_UTILISATEUR: 'pont', MQTT_MOT_DE_PASSE: 'mdp-invente', ...plus },
  });
  beforeEach(async () => {
    lignes.length = 0;
    broker = await demarrerFauxBroker({ motDePasse: 'mdp-invente' });
  });
  afterEach(async () => broker.fermer());

  it('un passage : discovery d\'abord, puis les états ; retenus = discovery et état du pont seulement', async () => {
    expect(await commandePont(appel(racineJetable()), { delaiMs: 10 })).toBe(0);
    expect(broker.connexions[0]?.username).toBe('pont');
    expect(broker.recus.every((m) => sujetPermis(DEV, m.sujet))).toBe(true);
    const retenus = broker.recus.filter((m) => m.retain).map((m) => m.sujet);
    expect(retenus.filter((s) => !s.startsWith('homeassistant/'))).toEqual(['pont-otf-dev/etat']);
    const dernierDiscovery = broker.recus.map((m) => m.sujet.startsWith('homeassistant/')).lastIndexOf(true);
    expect(broker.recus.findIndex((m) => !m.sujet.startsWith('homeassistant/'))).toBeGreaterThan(dernierDiscovery);
    expect(lignes.join('\n')).not.toContain('mdp-invente');
  });

  it('ha:retirer vide tous les capteurs dev, même d\'une vanne disparue, et ne touche pas la prod', async () => {
    const racine = racineJetable();
    await commandePont(appel(racine), { delaiMs: 10 });
    broker.retenus.set('homeassistant/sensor/pont_otf_dev/ancienne_vanne_kc/config', '{}');
    broker.retenus.set('homeassistant/sensor/pont_otf/etat/config', '{}');
    broker.recus.length = 0;
    expect(await commandeRetirer(appel(racine), 200)).toBe(0);
    expect([...broker.retenus.keys()]).toEqual(['homeassistant/sensor/pont_otf/etat/config']);
    expect(broker.recus.every((m) => m.charge === '' && m.retain && sujetPermis(DEV, m.sujet))).toBe(true);
  });

  it('ha:retirer refuse la prod', async () => {
    expect(await commandeRetirer(appel(racineJetable(), { PONT_ENV: 'prod' }))).toBe(1);
    expect(broker.connexions).toHaveLength(0);
  });

  it('mauvais mot de passe : message clair, sans mot de passe ni adresse', async () => {
    const essai = commandePont(appel(racineJetable(), { MQTT_MOT_DE_PASSE: 'faux-secret' }), { delaiMs: 0 });
    await expect(essai).rejects.toThrow('Broker MQTT : connexion refusée (nom ou mot de passe).');
  });

  it('--date : essai en dev (Kc du 15 juin 2027), refusé en prod et dans la boucle', async () => {
    const a = appel(racineJetable());
    expect(await commandePont({ ...a, args: ['--date=2027-06-15'] }, { delaiMs: 0 })).toBe(0);
    expect(JSON.parse(broker.recus.find((m) => m.sujet === SERRE)!.charge)).toMatchObject({ kc: 0.747, date: '2027-06-15' });
    const prod = appel(racineJetable(), { PONT_ENV: 'prod' });
    await expect(commandePont({ ...prod, args: ['--date=2027-06-15'] })).rejects.toThrow('--date');
    await expect(commandePont({ ...a, args: ['--date=2027-06-15', '--surveiller'] })).rejects.toThrow('--date');
    await expect(commandePont({ ...a, args: ['--date=15/06/2027'] })).rejects.toThrow('Date invalide');
  });

  it('prod avec le faux plan : refusé avant toute connexion', async () => {
    await expect(commandePont(appel(racineJetable(), { PONT_ENV: 'prod' }))).rejects.toThrow('données inventées');
    expect(broker.connexions).toHaveLength(0);
  });

  it('un sujet interdit bloque tout avant la connexion', async () => {
    const reglages = lireReglagesMqtt({ MQTT_URL: broker.url });
    const interdit = { sujet: 'garden/zone1', charge: 'x', retain: true };
    await expect(publier(reglages, DEV, { discovery: [], etats: [interdit] }, 0)).rejects.toThrow('interdit');
    expect(broker.connexions).toHaveLength(0);
  });

  it('--a-blanc : rien n\'est envoyé ; MQTT_URL vide ou avec mot de passe refusée', async () => {
    const a = appel(racineJetable(), { MQTT_URL: '' });
    await expect(commandePont(a)).rejects.toThrow('MQTT_URL est vide');
    expect(await commandePont({ ...a, args: ['--a-blanc'] })).toBe(0);
    expect(lignes.at(-1)).toContain('rien n\'a été envoyé');
    expect(broker.connexions).toHaveLength(0);
    expect(() => lireReglagesMqtt({ MQTT_URL: 'mqtt://nom:secret@hote:1883' })).toThrow('sans nom ni mot de passe');
  });
});

describe('boucle quotidienne, 02 h 30 heure de Paris', () => {
  const suivant = (iso: string) => prochainPassage(new Date(iso)).toISOString();

  it('hiver (UTC+1), été (UTC+2), et jamais deux fois la même nuit', () => {
    expect(suivant('2027-01-10T12:00:00Z')).toBe('2027-01-11T01:30:00.000Z');
    expect(suivant('2027-06-15T00:00:00Z')).toBe('2027-06-15T00:30:00.000Z');
    expect(suivant('2027-06-15T00:30:00Z')).toBe('2027-06-16T00:30:00.000Z');
  });

  it('changements d\'heure 2027 : 28 mars (02 h 30 n\'existe pas), 31 octobre (existe deux fois)', () => {
    expect(suivant('2027-03-27T12:00:00Z')).toBe('2027-03-28T01:30:00.000Z'); // 03 h 30 à Paris
    expect(suivant('2027-10-30T12:00:00Z')).toBe('2027-10-31T00:30:00.000Z'); // le premier 02 h 30
    expect(suivant('2027-10-31T00:30:00Z')).toBe('2027-11-01T01:30:00.000Z');
  });

  it('démarrage à 02 h 29 : pas de seconde lecture à 02 h 30, la suivante le lendemain', async () => {
    let t = Date.parse('2027-06-15T00:29:30Z');
    const passages: string[] = [];
    await surveiller(
      async () => void passages.push(new Date(t).toISOString()),
      () => {},
      { maintenant: () => t, dormir: async (ms) => void (t += ms) },
      () => passages.length < 2,
    );
    expect(passages).toEqual(['2027-06-15T00:29:30.000Z', '2027-06-16T00:30:00.000Z']);
  });

  it('un passage au démarrage, puis à 02 h 30 ; un échec n\'arrête pas la boucle', async () => {
    let t = Date.parse('2027-06-15T10:00:00Z');
    const passages: string[] = [];
    await surveiller(
      async () => {
        passages.push(new Date(t).toISOString());
        if (passages.length === 1) throw new Error('broker éteint');
      },
      () => {},
      { maintenant: () => t, dormir: async (ms) => void (t += ms) },
      () => passages.length < 3,
    );
    expect(passages).toEqual(['2027-06-15T10:00:00.000Z', '2027-06-16T00:30:00.000Z', '2027-06-17T00:30:00.000Z']);
  });
});
