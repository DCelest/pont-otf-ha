// Lot 20, HC : bouton « Recalculer le plan ». Faux plan, fausse météo, faux broker : aucun vrai service appelé.
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { PlanSemaine } from '../src/plan/calcul.ts';
import { ecrirePlan, fichierPlan, fichierPlanPublie, messagesPlanPublie, preparerPlan, referenceAGarder } from '../src/plan/commande.ts';
import { surveiller } from '../src/publication/boucle.ts';
import { discoveryBoutonPlan, estAppui, estRetourDeHa } from '../src/publication/bouton.ts';
import { commandePont } from '../src/publication/commande.ts';
import { lireEnvironnement, sujetBoutonPlan, sujetPermis } from '../src/publication/sujets.ts';
import { demarrerFauxBroker } from './faux-broker.ts';

const RACINE = path.join(import.meta.dirname, '..');
const dossiers: string[] = [];
afterAll(() => {
  for (const d of dossiers) rmSync(d, { recursive: true, force: true });
});
function racine(): string {
  const d = mkdtempSync(path.join(tmpdir(), 'pont-otf-bouton-'));
  dossiers.push(d);
  cpSync(path.join(RACINE, 'exemples'), path.join(d, 'exemples'), { recursive: true });
  cpSync(path.join(RACINE, 'config'), path.join(d, 'config'), { recursive: true, filter: (f) => !f.endsWith('.yaml') || f.endsWith('.exemple.yaml') });
  return d;
}
const ENV = { PONT_ENV: 'dev', SOURCE_OTF: 'faux', SOURCE_METEO: 'faux', OTF_SAISON: '2027' };
const dev = lireEnvironnement('dev');
const prod = lireEnvironnement('prod');

describe('sujets du bouton', () => {
  it('button.pont_otf_recalculer_plan en prod ; le pont publie sa discovery, jamais son sujet d\'appui', () => {
    const m = discoveryBoutonPlan(prod);
    expect(JSON.parse(m.charge)).toMatchObject({ default_entity_id: 'button.pont_otf_recalculer_plan', command_topic: 'pont-otf/recalculer_plan', payload_press: 'PRESS', retain: false });
    expect(sujetPermis(prod, m.sujet)).toBe(true);
    expect(sujetPermis(prod, sujetBoutonPlan(prod))).toBe(false);
    expect(sujetPermis(prod, discoveryBoutonPlan(dev).sujet)).toBe(false);
    expect(sujetPermis(prod, 'homeassistant/button/pont_otf/autre/config')).toBe(false);
  });

  it('seul un vrai appui compte : pas un message retenu, ni une autre charge, ni un autre environnement', () => {
    expect(estAppui(dev, 'pont-otf-dev/recalculer_plan', 'PRESS', false)).toBe(true);
    expect(estAppui(dev, 'pont-otf-dev/recalculer_plan', 'PRESS', true)).toBe(false);
    expect(estAppui(dev, 'pont-otf-dev/recalculer_plan', '', false)).toBe(false);
    expect(estAppui(dev, 'pont-otf/recalculer_plan', 'PRESS', false)).toBe(false);
  });
});

describe('boucle : tâche demandée à la main', () => {
  it('faite au réveil suivant, une fois ; un échec n\'arrête pas la boucle ni le passage de 02 h 30', async () => {
    let t = Date.parse('2027-06-17T10:00:00Z');
    let attente = false;
    const passages: string[] = [];
    const faits: number[] = [];
    const lignes: string[] = [];
    await surveiller(
      async () => void passages.push(new Date(t).toISOString()), (l) => lignes.push(l),
      { maintenant: () => t, dormir: async (ms) => { t += ms; if (t === Date.parse('2027-06-17T11:00:00Z')) attente = true; } },
      () => passages.length < 2, [],
      [{ nom: 'À la main', enAttente: () => attente, lancer: async () => { attente = false; faits.push(t); throw new Error('météo absente'); } }],
    );
    expect(faits).toEqual([Date.parse('2027-06-17T11:00:00Z')]);
    expect(lignes).toContain('À la main échoué : météo absente');
    expect(passages).toEqual(['2027-06-17T10:00:00.000Z', '2027-06-18T00:30:00.000Z']);
  });
});

describe('appui dans HA → nouveau plan publié', () => {
  it('jeudi 17/06 : deux appuis, un seul calcul, jours restants de la semaine en cours (lot 25) ; aucun sujet interdit', async () => {
    const d = racine();
    const broker = await demarrerFauxBroker();
    let t = Date.parse('2027-06-17T10:00:00Z');
    let appuis = 0;
    let n = 0;
    const lignes: string[] = [];
    await commandePont(
      { racine: d, args: ['--surveiller'], ecrire: (l) => lignes.push(l), env: { ...ENV, MQTT_URL: broker.url } },
      {
        delaiMs: 0,
        horloge: {
          maintenant: () => t,
          dormir: async (ms) => {
            if (appuis === 0) {
              // Le bouton n'est publié qu'une fois l'abonnement fait.
              while (!broker.retenus.has('homeassistant/button/pont_otf_dev/recalculer_plan/config')) await new Promise((r) => setTimeout(r, 5));
              appuis = broker.emettre('pont-otf-dev/recalculer_plan', 'PRESS') + broker.emettre('pont-otf-dev/recalculer_plan', 'PRESS');
              await new Promise((r) => setTimeout(r, 50));
            }
            t += ms;
          },
        },
        continuer: () => n++ < 1,
      },
    );
    expect(appuis).toBe(2);
    expect(lignes.filter((l) => l.startsWith('Bouton « Recalculer le plan » : calcul demandé'))).toHaveLength(1);
    const p = JSON.parse(broker.retenus.get('pont-otf-dev/plan_semaine')!) as PlanSemaine;
    expect([p.type, p.semaine, p.debut, p.fin, p.calcule_le, p.origine]).toEqual(['recalcul', '2027-06-14', '2027-06-17', '2027-06-20', '2027-06-17T10:01:00.000Z', 'bouton']);
    expect(lignes.some((l) => l.startsWith('Plan de la semaine (recalcul, 2027-06-17 → 2027-06-20, demandé par : bouton « Recalculer le plan » de Home Assistant'))).toBe(true);
    // Lot 23 : l'appui relit aussi les 7 jours d'avant (bilan du sol), publié avec le plan.
    expect(lignes.some((l) => l.startsWith('Bilan du sol (relu du 2027-06-10 au 2027-06-16'))).toBe(true);
    expect(JSON.parse(broker.retenus.get('pont-otf-dev/bilan/exemple_serre_1')!).date_du_calcul).toBe('2027-06-17');
    expect(broker.recus.every((m) => sujetPermis(dev, m.sujet))).toBe(true);
    await broker.fermer();
  });

  it('à blanc : aucune connexion, pas de bouton', async () => {
    const d = racine();
    const broker = await demarrerFauxBroker();
    let n = 0;
    let t = Date.parse('2027-06-17T10:00:00Z');
    await commandePont({ racine: d, args: ['--surveiller', '--a-blanc'], ecrire: () => {}, env: { ...ENV, MQTT_URL: broker.url } }, { delaiMs: 0, horloge: { maintenant: () => t, dormir: async (ms) => void (t += ms) }, continuer: () => n++ < 1 });
    expect(broker.connexions).toHaveLength(0);
    await broker.fermer();
  });
});

describe('le plan du dimanche reste la référence du mercredi', () => {
  it('recalcul à la main le mardi : gardé ; le jeudi, le dimanche, ou sans plan de la semaine : remplacé', async () => {
    const d = racine();
    const plan = (date: string) => preparerPlan({ racine: d, env: ENV, type: 'dimanche', date, lecture: 'charger' });
    const mardi = await plan('2027-06-15');
    expect(referenceAGarder(d, mardi)).toBe(false); // pas encore de fichier
    expect(existsSync(fichierPlan(d, 'dimanche'))).toBe(false);
    ecrirePlan(d, await plan('2027-06-13'));
    expect(referenceAGarder(d, mardi)).toBe(true);
    expect(referenceAGarder(d, { ...mardi, erreur: 'météo', source_meteo: null })).toBe(true);
    expect(referenceAGarder(d, await plan('2027-06-17'))).toBe(false);
    expect(referenceAGarder(d, await plan('2027-06-20'))).toBe(false);
    expect(referenceAGarder(d, await plan('2027-06-22'))).toBe(false); // le gardé est de la semaine d'avant
    expect((JSON.parse(readFileSync(fichierPlan(d, 'dimanche'), 'utf8')) as PlanSemaine).semaine).toBe('2027-06-14');
  });
});

describe('redémarrage de Home Assistant (lot 21, IB)', () => {
  it('seul un « online » frais compte ; le pont n\'écrit jamais sur ce sujet', () => {
    expect(estRetourDeHa('homeassistant/status', 'online', false)).toBe(true);
    expect(estRetourDeHa('homeassistant/status', 'online', true)).toBe(false);
    expect(estRetourDeHa('homeassistant/status', 'offline', false)).toBe(false);
    expect(sujetPermis(prod, 'homeassistant/status')).toBe(false);
  });

  it('« online » : discovery et états republiés dans la minute, même calcul, état du pont en dernier ; plan annoncé dès le démarrage', async () => {
    const d = racine();
    const broker = await demarrerFauxBroker();
    let t = Date.parse('2027-06-17T10:00:00Z');
    let etape = 0;
    let n = 0;
    let avant = 0;
    await commandePont(
      { racine: d, args: ['--surveiller'], ecrire: () => {}, env: { ...ENV, MQTT_URL: broker.url } },
      {
        delaiMs: 0,
        horloge: {
          maintenant: () => t,
          dormir: async (ms) => {
            if (etape === 0) {
              // Aucun plan calculé : capteur annoncé, état inconnu et non 0.
              expect(JSON.parse(broker.retenus.get('pont-otf-dev/plan_semaine')!)).toMatchObject({ stations: null, calcule_le: null, envois: [], a_proposer: false });
              while (!broker.emettre('homeassistant/status', 'online')) await new Promise((r) => setTimeout(r, 5));
              await new Promise((r) => setTimeout(r, 50));
              avant = broker.recus.length;
            }
            etape += 1;
            t += ms;
          },
        },
        continuer: () => n++ < 1,
      },
    );
    const suite = broker.recus.slice(avant);
    const vannes = suite.filter((m) => m.sujet.startsWith('pont-otf-dev/vanne/'));
    expect(vannes).toHaveLength(4);
    expect(suite.some((m) => m.sujet === 'homeassistant/sensor/pont_otf_dev/plan_semaine/config')).toBe(true);
    // Lot 29 : les réglages passent par la connexion du bouton, à part.
    const passage = suite.filter((m) => !m.sujet.includes('/reglage'));
    expect(passage.at(-1)!.sujet).toBe('pont-otf-dev/etat');
    // Lot 25 : un redémarrage de HA republie, il ne recalcule jamais le plan.
    expect(broker.recus.filter((m) => m.sujet === 'pont-otf-dev/plan_semaine').every((m) => (JSON.parse(m.charge) as PlanSemaine).calcule_le === null)).toBe(true);
    expect((JSON.parse(passage.at(-1)!.charge) as { calcule_le: string }).calcule_le).toBe('2027-06-17T10:00:00.000Z');
    expect(broker.recus.every((m) => sujetPermis(dev, m.sujet))).toBe(true);
    await broker.fermer();
  });

  it('dernier plan publié : republié avant 5 jours, annonce seule après, fichier abîmé ou plan d\'une version d\'avant ; vanne retirée oubliée', async () => {
    const d = racine();
    const maintenant = new Date('2027-06-13T16:00:00Z');
    const plan = await preparerPlan({ racine: d, env: ENV, type: 'dimanche', date: '2027-06-13', maintenant, lecture: 'charger' });
    ecrirePlan(d, plan);
    expect(messagesPlanPublie(d, dev, maintenant).etats).toEqual([]); // plan-dimanche.json seul : le broker garde l'état
    writeFileSync(fichierPlanPublie(d, dev), JSON.stringify(plan));
    const apres = (jours: number) => messagesPlanPublie(d, dev, new Date(maintenant.getTime() + jours * 86_400_000));
    expect((JSON.parse(apres(4).etats.at(-1)!.charge) as PlanSemaine).calcule_le).toBe(plan.calcule_le);
    expect([apres(5).discovery.length, apres(5).etats.length]).toEqual([1, 0]);
    expect(messagesPlanPublie(d, dev, maintenant, ['exemple_serre_1']).etats.map((m) => m.sujet)).toEqual(['pont-otf-dev/plan/exemple_serre_1', 'pont-otf-dev/plan_semaine']);
    writeFileSync(fichierPlanPublie(d, dev), '{');
    expect(apres(0).etats).toEqual([]);
  });
});
