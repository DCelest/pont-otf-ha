// Lot 20, HC : bouton « Recalculer le plan ». Faux plan, fausse météo, faux broker : aucun vrai service appelé.
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { PlanSemaine } from '../src/plan/calcul.ts';
import { ecrirePlan, fichierPlan, preparerPlan, referenceAGarder } from '../src/plan/commande.ts';
import { surveiller } from '../src/publication/boucle.ts';
import { discoveryBoutonPlan, estAppui } from '../src/publication/bouton.ts';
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
      { nom: 'À la main', enAttente: () => attente, lancer: async () => { attente = false; faits.push(t); throw new Error('météo absente'); } },
    );
    expect(faits).toEqual([Date.parse('2027-06-17T11:00:00Z')]);
    expect(lignes).toContain('À la main échoué : météo absente');
    expect(passages).toEqual(['2027-06-17T10:00:00.000Z', '2027-06-18T00:30:00.000Z']);
  });
});

describe('appui dans HA → nouveau plan publié', () => {
  it('jeudi 17/06 : deux appuis, un seul calcul, semaine du 21/06 ; aucun sujet interdit', async () => {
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
    expect([p.type, p.semaine, p.calcule_le]).toEqual(['dimanche', '2027-06-21', '2027-06-17T10:01:00.000Z']);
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
