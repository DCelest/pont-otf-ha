// Lot 17 : trois saisons lues (E1), interventions filtrées par saison (E4), séries « surface libre » dites (E2 a).
// Tout est fait sur le faux plan (rien n'est lu chez OTF) ; les séries d'essai sont ajoutées à la main.
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { calculerKc, type Zones } from '../src/kc/calcul.ts';
import { compter, lignesComptage } from '../src/kc/comptage.ts';
import { semainePrevue, seriesDatees } from '../src/kc/cultures.ts';
import { lireEspeces, type Especes } from '../src/kc/especes.ts';
import { lireMethodes, type TableMethodes } from '../src/kc/methodes.ts';
import { ClientOtf, type RequeteFetch } from '../src/otf/client.ts';
import { lireCache, ecrireCache, lirePlan, type PlanOtf } from '../src/otf/lecture.ts';
import { faussesReponses, horlogeVirtuelle } from '../src/otf/source.ts';
import { construireAlertes } from '../src/publication/alertes.ts';
import { lireYaml } from '../src/zones/commun.ts';

const RACINE = path.join(import.meta.dirname, '..');
const FAUX = path.join(RACINE, 'exemples', 'otf-faux');
const VIDE = 'valve.exemple_champ_2'; // « Bruyère 4 » : aucune culture dans le faux plan
const POIREAU = 4;

/** Un faux OTF dont /configuration annonce les saisons voulues ; les adresses appelées sont notées. */
function lecteur(premiere: number, derniere: number, dossier = FAUX) {
  const vues: URL[] = [];
  const base = faussesReponses(dossier);
  const fetchImpl: RequeteFetch = async (url, init) => {
    vues.push(url);
    if (url.pathname.endsWith('/configuration')) {
      return { status: 200, ok: true, json: async () => ({ seasonFirst: premiere, seasonLast: derniere }) };
    }
    return base(url, init);
  };
  const client = new ClientOtf({ jeton: 'faux', baseUrl: 'https://faux.invalide/0.1beta/', fetchImpl, horloge: horlogeVirtuelle() });
  return { client, vues, appelsDe: (route: string) => vues.filter((u) => u.pathname.endsWith(route)) };
}

let plan: PlanOtf;
let zones: Zones;
let especes: Especes;
let methodes: TableMethodes;

beforeAll(async () => {
  plan = await lirePlan(lecteur(2026, 2028).client, 2027);
  const yaml = (n: string) => lireYaml(path.join(RACINE, 'config', `${n}.exemple.yaml`)).toJS();
  zones = yaml('zones') as Zones;
  especes = lireEspeces(yaml('especes'), 'especes.exemple.yaml');
  methodes = lireMethodes(yaml('methodes'), 'methodes.exemple.yaml', Object.keys(zones.systemes));
});

const copie = <T>(x: T): T => structuredClone(x);
const calcul = (p: PlanOtf, date: string) => calculerKc(p, zones, especes, methodes, date);
const vanne = (p: PlanOtf, date: string, entite = VIDE) => calcul(p, date).vannes.find((v) => v.entite === entite)!;

type Essai = {
  id: number;
  season: number;
  use?: 'bed' | 'block';
  cycle?: string;
  plante?: number;
  /** Semaine de plantation (tâche réelle) ; `null` : aucune tâche. */
  plantation: string | null;
  recolte?: string[];
  bedStart?: number;
  bedStop?: number;
};

/** Ajoute une série d'essai posée sur les 2 premières planches de « Bruyère 4 » (vanne VIDE). */
function ajouter(p: PlanOtf, e: Essai): void {
  const jardin = p.jardins.find((j) => j.name === 'Bruyère 4')!;
  const planches = p.planches.filter((b) => b.plot === jardin.id).slice(0, 2);
  p.series.push({
    id: e.id,
    name: `Essai ${e.id}`,
    season: e.season,
    use: e.use ?? 'bed',
    cycle: e.cycle ?? 'annual',
    ...(e.bedStart === undefined ? {} : { bedStartCalculated: e.bedStart }),
    ...(e.bedStop === undefined ? {} : { bedStopCalculated: e.bedStop }),
    cultivations: [{ id: e.id, plant: e.plante ?? POIREAU, harvestWeeks: e.recolte ?? [], harvestWeeksExpected: e.recolte ?? [] }],
  });
  for (const b of planches) p.emplacements.push({ id: 80000 + e.id * 10 + Number(b.id), series: e.id, bed: b.id, length: 30 });
  if (e.plantation !== null) {
    p.taches.push({ id: 70000 + e.id, action: 2, series: e.id, cultivation: e.id, plannedWeek: e.plantation, doneWeek: null, status: 'todo' });
  }
}

describe('E1 : trois saisons lues', () => {
  it('séries, emplacements et interventions : un appel par saison, avec `season` ; zones, jardins et planches : la saison demandée', async () => {
    const { client, appelsDe } = lecteur(2026, 2028);
    const p = await lirePlan(client, 2027);
    expect(p.saisons).toEqual([2026, 2027, 2028]);
    expect(p.saisonsAbsentes).toEqual([]);
    for (const route of ['/seriesList', '/placeList', '/taskList']) {
      expect(appelsDe(route).map((u) => u.searchParams.get('season'))).toEqual(['2026', '2027', '2028']);
    }
    for (const route of ['/zoneList', '/plotList', '/bedList']) {
      expect(appelsDe(route).map((u) => u.searchParams.get('season'))).toEqual(['2027']);
    }
    expect(appelsDe('/seriesList').every((u) => u.searchParams.get('withCultivations') === '1')).toBe(true);
  });

  it('DE : 17 appels pour une lecture complète du faux plan (une page par liste), sous le plafond de 100 sur 23 h', async () => {
    const { client } = lecteur(2026, 2028);
    await lirePlan(client, 2027);
    // /me, /configuration, zones, jardins, planches, actions, méthodes, espèces = 8 ; séries, emplacements, interventions × 3 saisons = 9.
    expect(client.appels).toBe(17);
    expect(client.appels).toBeLessThanOrEqual(26);
  });

  it('saison voisine absente de /configuration : pas d\'erreur, non lue, signalée', async () => {
    const { client, appelsDe } = lecteur(2027, 2027);
    const p = await lirePlan(client, 2027);
    expect(p.saisons).toEqual([2027]);
    expect(p.saisonsAbsentes).toEqual([2026, 2028]);
    expect(appelsDe('/taskList')).toHaveLength(1);
    expect(client.appels).toBe(11);
    expect(calcul(p, '2027-06-15').informations).toContain("Saison(s) voisine(s) absente(s) d'OTF, non lue(s) : 2026, 2028.");
  });

  it('une seule saison voisine absente (faux plan : 2026 à 2027) : 14 appels', async () => {
    const { client } = lecteur(2026, 2027);
    const p = await lirePlan(client, 2027);
    expect(p.saisons).toEqual([2026, 2027]);
    expect(p.saisonsAbsentes).toEqual([2028]);
    expect(client.appels).toBe(14);
  });

  it('semaine d\'une série de la saison suivante : décodée par rapport à SA saison (−54 en 2028 = semaine 46 de 2027)', () => {
    expect(semainePrevue(2028, -54)).toBe('2027-W46');
    expect(semainePrevue(2026, 113)).toBe('2027-W13');
  });

  it('série de la saison S+1 plantée le 15/11/S (tâche réelle) : la vanne a un Kc le 20/11, pas de « 0 »', () => {
    const p = copie(plan);
    ajouter(p, { id: 501, season: 2028, plantation: '2027-W46', recolte: ['2028-W10', '2028-W14'] });
    const v = vanne(p, '2027-11-20');
    expect(v.aucuneCulture).toBe(false);
    expect(v.kc).not.toBeNull();
    expect(v.kc as number).toBeGreaterThan(0);
    expect(v.planches.filter((x) => x.cultures.length > 0)).toHaveLength(2);
    // Même série, saison S+1 ignorée (ancien comportement) : la vanne ne dit surtout pas « 0 » mais « inconnu ».
    const ancien = copie(p);
    ancien.saisons = [2027];
    const va = vanne(ancien, '2027-11-20');
    expect(va.aucuneCulture).toBe(false);
    expect(va.kc).toBeNull();
  });

  it('même série sans tâche, seulement les dates prévues d\'OTF (début −54, fin −48 en saison 2028)', () => {
    const p = copie(plan);
    ajouter(p, { id: 502, season: 2028, plantation: null, bedStart: -54, bedStop: 110 });
    expect(vanne(p, '2027-11-20').kc).not.toBeNull();
    const serie = seriesDatees(p).get('502')!;
    const c = serie.cultures[0]!;
    expect(c.ok && c.dates.dayZero).toBe('2027-11-15');
    expect(c.ok && c.datesPrevues).toBe(true);
  });

  it('série de la saison S+1 pas encore plantée (1er octobre) : rien à arroser, certain, 0 publié', () => {
    const p = copie(plan);
    ajouter(p, { id: 503, season: 2028, plantation: '2027-W46', recolte: ['2028-W10'] });
    const v = vanne(p, '2027-10-01');
    expect(v.aucuneCulture).toBe(true);
    expect(v.kc).toBeNull();
  });

  it('série de la saison S−1 récoltée en janvier : présente le 10/01, partie le 31/01', () => {
    const p = copie(plan);
    ajouter(p, { id: 504, season: 2026, plantation: '2026-W30', recolte: ['2026-W45', '2027-W01', '2027-W02', '2027-W03'] });
    const dedans = vanne(p, '2027-01-10');
    expect(dedans.aucuneCulture).toBe(false);
    expect(dedans.kc).not.toBeNull();
    const apres = vanne(p, '2027-01-31'); // dernière récolte : dimanche 24/01
    expect(apres.aucuneCulture).toBe(true);
    // Le plan d'avant (saison S−1 non lue) la voyait comme « série inconnue » : jamais 0.
    const ancien = copie(p);
    ancien.saisons = [2027];
    expect(vanne(ancien, '2027-01-10').aucuneCulture).toBe(false);
  });

  it('série S−1 sans récolte mais avec une fin d\'occupation prévue : la fin prévue la finit', () => {
    const p = copie(plan);
    // fin prévue : semaine 3 de 2027 (103 en saison 2026).
    ajouter(p, { id: 505, season: 2026, plantation: '2026-W30', bedStop: 103 });
    expect(vanne(p, '2027-01-10').kc).not.toBeNull();
    expect(vanne(p, '2027-01-31').aucuneCulture).toBe(true);
  });

  it('série S−1 sans aucune fin connue : on ne la dit pas finie ; à traiter, vanne inconnue (jamais 0)', () => {
    const p = copie(plan);
    ajouter(p, { id: 506, season: 2026, plantation: '2026-W30' });
    const r = calcul(p, '2027-03-01');
    const v = r.vannes.find((x) => x.entite === VIDE)!;
    expect(v.aucuneCulture).toBe(false);
    expect(v.kc).toBeNull();
    expect(r.aTraiter).toContain('Série « Essai 506 » (Poireau) : série de la saison 2026 sans fin prévue ni récolte notée (on ne sait pas si elle est finie), ignorée.');
  });

  it('vivace S−1 sans fin connue et sans série de la même espèce ensuite : pas dite finie, à traiter, vanne inconnue', () => {
    const p = copie(plan);
    p.plantes.push({ id: 99, name: 'Plante-seule (fictive)' }); // aucune série de 2027 ou 2028 ne la porte
    ajouter(p, { id: 506, season: 2026, cycle: 'perennial', plante: 99, plantation: '2024-W12' });
    const r = calcul(p, '2027-03-01');
    expect(r.aTraiter.some((l) => l.includes('Essai 506') && l.includes('sans fin'))).toBe(true);
    expect(r.vannes.find((x) => x.entite === VIDE)!.aucuneCulture).toBe(false);
  });

  it('vivace S−1 sans fin connue, relayée par une série de la même espèce en S : rien à signaler', () => {
    const p = copie(plan);
    ajouter(p, { id: 507, season: 2026, cycle: 'perennial', plantation: '2024-W12' });
    ajouter(p, { id: 510, season: 2027, cycle: 'perennial', plantation: '2024-W12', recolte: ['2027-W20'] });
    const r = calcul(p, '2027-03-01');
    expect(r.aTraiter.filter((l) => l.includes('Essai 507'))).toEqual([]);
  });

  it('une série de la saison demandée sans fin connue court toujours (inchangé)', () => {
    const p = copie(plan);
    ajouter(p, { id: 508, season: 2027, plantation: '2027-W10' });
    expect(vanne(p, '2027-12-01').kc).not.toBeNull();
  });

  it('une saison non lue (S−2) reste « série inconnue » : à traiter, vanne inconnue', () => {
    const p = copie(plan);
    ajouter(p, { id: 509, season: 2025, plantation: '2025-W20', recolte: ['2025-W30'] });
    const v = vanne(p, '2027-06-15');
    expect(v.aucuneCulture).toBe(false);
    expect(v.kc).toBeNull();
    expect(calcul(p, '2027-06-15').aTraiter).toContain(`${VIDE} : 2 emplacement(s) d'une série inconnue ou d'une autre saison (culture non comptée).`);
  });

  it('un cache de la version 0.1.1 (une seule saison, sans « saisons ») est refusé : le plan est relu', () => {
    const dossier = mkdtempSync(path.join(tmpdir(), 'pont-saisons-'));
    const fichier = path.join(dossier, 'plan.json');
    ecrireCache(plan, fichier);
    expect(lireCache(fichier)?.saisons).toEqual([2026, 2027, 2028]);
    const ancien = JSON.parse(readFileSync(fichier, 'utf8')) as Record<string, unknown>;
    delete ancien.saisons;
    delete ancien.saisonsAbsentes;
    writeFileSync(fichier, JSON.stringify(ancien), 'utf8');
    expect(lireCache(fichier)).toBeNull();
  });
});

describe('E4 : interventions filtrées par saison', () => {
  it('une intervention d\'une série d\'une autre saison, ou sans série, n\'est pas lue', async () => {
    const dossier = mkdtempSync(path.join(tmpdir(), 'pont-faux-'));
    cpSync(FAUX, dossier, { recursive: true });
    const json = (nom: string) => JSON.parse(readFileSync(path.join(dossier, nom), 'utf8')) as Record<string, unknown>;
    const ecrire = (nom: string, o: Record<string, unknown>) => writeFileSync(path.join(dossier, nom), JSON.stringify(o), 'utf8');
    const series = json('seriesList.json');
    (series['hydra:member'] as unknown[]).push({ id: 900, name: 'Vieille série', season: 2024, use: 'bed', cultivations: [] });
    ecrire('seriesList.json', series);
    const taches = json('taskList.json');
    (taches['hydra:member'] as unknown[]).push(
      { id: 9000, action: 2, series: 900, plannedWeek: '2024-W20', status: 'todo' },
      { id: 9001, action: 5, series: null, plannedWeek: '2027-W20', status: 'todo' },
    );
    ecrire('taskList.json', taches);
    const p = await lirePlan(lecteur(2026, 2028, dossier).client, 2027);
    const ids = p.taches.map((t) => t.id);
    expect(ids).not.toContain(9000); // série de 2024 : saison non lue
    expect(ids).not.toContain(9001); // hors série : sans saison, hors du filtre (SPEC § 3)
    expect(p.taches.length).toBeGreaterThan(20); // les interventions des séries de 2027 sont là
  });
});

describe('E2 (a) : séries « surface libre » dites, plus rien de silencieux', () => {
  it('série en bloc posée chez la vanne : à traiter, vanne inconnue (jamais 0), pas confondue avec « série inconnue »', () => {
    const p = copie(plan);
    ajouter(p, { id: 601, season: 2027, use: 'block', plantation: '2027-W20', recolte: ['2027-W30', '2027-W35'] });
    const r = calcul(p, '2027-06-15');
    const v = r.vannes.find((x) => x.entite === VIDE)!;
    expect(v.aucuneCulture).toBe(false);
    expect(v.kc).toBeNull();
    expect(r.aTraiter).toContain('Série « Essai 601 » (Poireau) en surface libre : sa surface n\'est pas prise en compte, culture non comptée.');
    expect(r.aTraiter).toContain(`${VIDE} : 2 emplacement(s) en surface libre (culture non comptée).`);
    expect(r.aTraiter.filter((l) => l.includes('série inconnue'))).toEqual([]);
    const a = construireAlertes({ date: '2027-06-15', messages: [], saison: 2027, plan: p, zones: zones as never, especes, resultat: r });
    expect(a.nombre).toBeGreaterThanOrEqual(2);
  });

  it('série en bloc de la saison suivante, en cours : même signalement', () => {
    const p = copie(plan);
    ajouter(p, { id: 602, season: 2028, use: 'block', plantation: null, bedStart: -54, bedStop: 110 });
    const r = calcul(p, '2027-11-20');
    expect(r.aTraiter.some((l) => l.includes('Essai 602') && l.includes('surface libre'))).toBe(true);
  });

  it('série en bloc finie (fin prévue passée) : plus à traiter, dite en information ; la vanne vide reste « rien à arroser »', () => {
    const p = copie(plan);
    ajouter(p, { id: 603, season: 2027, use: 'block', plantation: null, bedStart: 10, bedStop: 20 });
    const r = calcul(p, '2027-06-15');
    expect(r.aTraiter.filter((l) => l.includes('surface libre'))).toEqual([]);
    expect(r.informations).toContain('Séries en surface libre hors période ce jour : 1.');
    expect(r.vannes.find((x) => x.entite === VIDE)!.aucuneCulture).toBe(true);
  });

  it('une série en bloc n\'entre toujours pas dans le calcul des dates', () => {
    const p = copie(plan);
    ajouter(p, { id: 604, season: 2027, use: 'block', plantation: '2027-W20' });
    expect(seriesDatees(p).has('604')).toBe(false);
  });
});

describe('DA : mesure des écarts possibles (comptes seulement)', () => {
  it('faux plan : 31 planches de 40 m portent une série de 30 m ; aucun autre écart', () => {
    const c = compter(plan);
    expect(c.saisons).toEqual([2026, 2027, 2028]);
    expect(c.voisines).toEqual([
      { saison: 2026, series: 0, avecEmplacements: 0 },
      { saison: 2028, series: 0, avecEmplacements: 0 },
    ]);
    expect(c.surfaceLibre.series).toBe(0);
    expect(c.partielles).toEqual({ planches: 31, emplacements: 31, plusieursSeries: 0, sansLongueur: 0 });
    expect(c.recoltes).toEqual({ parMois: 0, aucune: 2 }); // phacélie et salade sans tâche
    expect(c.passeesSansFin).toBe(0);
  });

  it('séries d\'essai : saisons voisines, surface libre, récoltes par mois, fin inconnue, deux séries sur une planche', () => {
    const p = copie(plan);
    ajouter(p, { id: 701, season: 2028, plantation: '2027-W46', recolte: ['2028-W10'] });
    ajouter(p, { id: 702, season: 2026, plantation: '2026-W30' }); // saison passée sans fin connue, aucune récolte
    ajouter(p, { id: 703, season: 2027, use: 'block', plantation: null });
    ajouter(p, { id: 704, season: 2027, plantation: '2027-W20' });
    (p.series.find((s) => s.id === 704)!.cultivations as Record<string, unknown>[])[0]!.harvestMonthsExpected = [7, 8];
    // Deux séries de 15 m chacune sur les mêmes 2 planches de 40 m de « Bruyère 4 ».
    for (const e of p.emplacements.filter((x) => x.series === 701 || x.series === 704)) e.length = 15;
    const c = compter(p);
    expect(c.voisines).toEqual([
      { saison: 2026, series: 1, avecEmplacements: 1 },
      { saison: 2028, series: 1, avecEmplacements: 1 },
    ]);
    expect(c.passeesSansFin).toBe(1);
    expect(c.surfaceLibre).toMatchObject({ series: 1, avecEmplacements: 1, noms: ['Essai 703 (Poireau)'] });
    // Les planches de « Bruyère 4 » font 40 m : 701 et 704 (15 m) et 702 (30 m) y sont courtes ; la série en bloc n'est pas comptée ici.
    expect(c.partielles).toEqual({ planches: 31 + 2, emplacements: 31 + 6, plusieursSeries: 2, sansLongueur: 0 });
    expect(c.recoltes).toEqual({ parMois: 1, aucune: 4 });
    expect(lignesComptage(c).join('\n')).toContain('Cultures dont les récoltes ne sont prévues que par mois : 1.');
  });

  it('deux séries courtes sur une même planche : une planche partielle « à plusieurs séries »', () => {
    const p = copie(plan);
    ajouter(p, { id: 711, season: 2027, plantation: '2027-W20' });
    ajouter(p, { id: 712, season: 2027, plantation: '2027-W20' });
    for (const e of p.emplacements.filter((x) => x.series === 711 || x.series === 712)) e.length = 10;
    const avant = compter(plan).partielles;
    const apres = compter(p).partielles;
    expect(apres.planches - avant.planches).toBe(2);
    expect(apres.emplacements - avant.emplacements).toBe(4);
    expect(apres.plusieursSeries).toBe(2);
  });

  it('longueur absente : comptée à part, jamais prise pour une planche entière', () => {
    const p = copie(plan);
    ajouter(p, { id: 721, season: 2027, plantation: '2027-W20' });
    for (const e of p.emplacements.filter((x) => x.series === 721)) delete e.length;
    expect(compter(p).partielles.sansLongueur).toBe(2);
  });
});

describe('lecture : éléments sans identifiant', () => {
  it('un emplacement sans identifiant lisible n\'est pas pris pour un doublon', async () => {
    const base = faussesReponses(FAUX);
    const f: RequeteFetch = async (url, init) => {
      const rep = await base(url, init);
      if (!url.pathname.endsWith('/placeList')) return rep;
      const j = (await rep.json()) as Record<string, unknown>;
      return { ...rep, json: async () => ({ ...j, 'hydra:member': [...(j['hydra:member'] as unknown[]), { id: {}, series: null }, { id: {}, series: null }], count: (j.count as number) + 2 }) };
    };
    const client = new ClientOtf({ jeton: 'faux', baseUrl: 'https://faux.invalide/0.1beta/', fetchImpl: f, horloge: horlogeVirtuelle() });
    await expect(lirePlan(client, 2027)).rejects.toMatchObject({ code: 'forme' });
  });
});
