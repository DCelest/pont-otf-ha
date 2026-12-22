// Session 9e : programmes, stations, ordre et nuit dans la page ; un programme ou une station qui change fait refuser l'ancien plan.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parse, parseDocument } from 'yaml';
import type { Zones } from '../src/kc/calcul.ts';
import { chargerPlan } from '../src/otf/charger.ts';
import { AIDES_PROGRAMMES } from '../src/page/champs-programmes.ts';
import { cle, lireOuProgramme, type Ou } from '../src/page/champs-vannes.ts';
import { casesDe, garder, lireService, verifier } from '../src/page/modifier.ts';
import { creerPage } from '../src/page/serveur.ts';
import { validerSolem, type Solem } from '../src/plan/solem.ts';
import { lireActuelle, versions } from '../src/reglages/depot.ts';
import { migrer } from '../src/reglages/migration.ts';
import { repereVannes } from '../src/zones/destination.ts';

const RACINE = path.join(import.meta.dirname, '..');
const ENV = { PONT_ENV: 'dev', SOURCE_OTF: 'faux', OTF_SAISON: '2027' };
const JEUDI = new Date('2027-06-17T10:00:00Z');
const [A, B] = ['switch.programmateur_a_arrosage_active', 'switch.programmateur_b_arrosage_active'];
const [A1, BA, BB] = [{ interrupteur: A, programme: 'Programme A' }, { interrupteur: B, programme: 'Programme A' }, { interrupteur: B, programme: 'Programme B' }];
const dossiers: string[] = [];
afterAll(() => { for (const d of dossiers) rmSync(d, { recursive: true, force: true }); });

type Doc = ReturnType<typeof parseDocument>;
/** Programmes de l'exemple : 0 serre (A), 1 champs (B, stations 1 et 2), 2 verger (B, station 5, en observation). `pont` : le pont choisit les jours ; `nuit` : verger la nuit. */
async function ferme(o: { pont?: boolean; nuit?: boolean; plan?: boolean; solem?: (d: Doc) => void } = {}): Promise<string> {
  const d = mkdtempSync(path.join(tmpdir(), 'pont-otf-prog-'));
  dossiers.push(d);
  cpSync(path.join(RACINE, 'exemples'), path.join(d, 'exemples'), { recursive: true });
  cpSync(path.join(RACINE, 'config'), path.join(d, 'config'), { recursive: true, filter: (f) => !f.endsWith('.yaml') || f.endsWith('.exemple.yaml') });
  const f = path.join(d, 'config', 'solem.exemple.yaml');
  const x = parseDocument(readFileSync(f, 'utf8'));
  if (o.pont || o.nuit) { x.setIn(['choix_jours'], 'pont'); x.setIn(['enchainement', 'debut'], '09:00'); }
  if (o.nuit) {
    x.setIn(['programmes', 2, 'minutes_min'], 2);
    x.setIn(['programmes', 2, 'minutes_max'], 150);
    x.deleteIn(['programmes', 2, 'observation_seulement']);
    x.setIn(['enchainement', 'exclus'], x.createNode([]));
    x.setIn(['enchainement', 'nuit'], x.createNode({ debut: '22:00', fin: '05:30', marge_min: 0, ordre: [BB] }));
  }
  o.solem?.(x);
  writeFileSync(f, x.toString());
  if (o.plan !== false) await chargerPlan(ENV, d);
  migrer({ racine: d, env: ENV, environnement: 'dev', source: 'faux', maintenant: JEUDI }, false);
  return d;
}
const ctx = (racine: string) => ({ racine, env: ENV, maintenant: JEUDI });
const essayer = (d: string, ou: Ou, changes: Record<string, string>) => {
  const s = lireService(ctx(d));
  const cases = casesDe(s, 'programmes', ou).champs;
  for (const id of Object.keys(changes)) expect(cases.map((c) => c.id)).toContain(id);
  return { s, v: verifier(ctx(d), s, 'programmes', { ...Object.fromEntries(cases.map((c) => [c.id, c.texte])), ...changes }, ou) };
};
const refuse = (d: string, ou: Ou, changes: Record<string, string>) => { const { v } = essayer(d, ou, changes); expect(v.textes).toBeNull(); return v.saisie.refus; };
const enregistrer = (d: string, ou: Ou, changes: Record<string, string>) => {
  const { s, v } = essayer(d, ou, changes);
  expect([v.saisie.refus, v.erreur]).toEqual([{}, null]);
  garder(ctx(d), s, v, 'essai');
  return { v, solem: parse(lireActuelle(d).solem) as Solem & { programmes: Array<Record<string, unknown>> } };
};
const LISTE: Ou = { sorte: 'liste' };
const P = (i: number): Ou => ({ sorte: 'programme', i });
const NEUF: Ou = { sorte: 'programme_neuf' };
const st = (vanne: string) => `station_${cle(`valve.exemple_${vanne}`)}`;

describe('le repère', () => {
  const zones = parse(readFileSync(path.join(RACINE, 'config', 'zones.exemple.yaml'), 'utf8')) as Zones;
  const lire = (f: (x: Doc) => void) => { const x = parseDocument(readFileSync(path.join(RACINE, 'config', 'solem.exemple.yaml'), 'utf8')); x.setIn(['choix_jours'], 'pont'); x.setIn(['enchainement', 'debut'], '09:00'); f(x); return validerSolem(x.toJS(), zones.vannes.map((v) => v.entite)).solem!; };
  const nuit = (x: Doc) => {
    x.setIn(['programmes', 2, 'minutes_min'], 2);
    x.setIn(['programmes', 2, 'minutes_max'], 150);
    x.deleteIn(['programmes', 2, 'observation_seulement']);
    x.setIn(['enchainement', 'exclus'], x.createNode([]));
    x.setIn(['enchainement', 'nuit'], x.createNode({ debut: '22:00', fin: '05:30', ordre: [BB] }));
  };
  it('le pont choisit, jardins le jour, vergers la nuit : le même repère qu’avant la 9e (pas de retour à blanc à la mise à jour)', () => {
    const s = lire(nuit);
    // Calculé par la version d'avant : elle ne regardait que `programmes`.
    expect(repereVannes(s, zones)).toBe('v702bd6d4f71a');
    expect(repereVannes({ ...s, enchainement: { ...s.enchainement!, ordre: [...s.enchainement!.ordre].reverse(), marge_min: 9 } }, zones)).toBe('v702bd6d4f71a');
  });
  it('verger jamais touché, verger le jour, jardin la nuit, jours choisis à la main : chaque fois un autre', () => {
    const s = lire(nuit);
    const e = s.enchainement!;
    const tous = [
      repereVannes(s, zones),
      repereVannes({ ...s, enchainement: { ...e, nuit: { ...e.nuit!, ordre: [] }, exclus: [BB] } }, zones),
      repereVannes({ ...s, enchainement: { ...e, nuit: { ...e.nuit!, ordre: [] }, ordre: [...e.ordre, BB] } }, zones),
      repereVannes({ ...s, enchainement: { ...e, ordre: [A1], nuit: { ...e.nuit!, ordre: [BB, BA] } } }, zones),
      repereVannes({ ...s, programmes: s.programmes.map((p, i) => (i === 2 ? { ...p, observation_seulement: true } : p)) }, zones),
      repereVannes({ ...s, choix_jours: 'declare' }, zones),
    ];
    expect(new Set(tous).size).toBe(tous.length);
  });
});

describe('tout écran', () => {
  it('rendu tel quel : aucun changement, aucun identifiant en double, une explication par partie et par case', async () => {
    for (const o of [{}, { pont: true }, { nuit: true }, { solem: (x: Doc) => x.deleteIn(['enchainement']) }, { nuit: true, solem: (x: Doc) => x.deleteIn(['programmes', 0, 'departs']) }]) {
      const s = lireService(ctx(await ferme({ ...o, plan: false })));
      for (const ou of [LISTE, P(0), P(1), P(2)]) {
        const { champs } = casesDe(s, 'programmes', ou);
        expect(new Set(champs.map((c) => c.id)).size).toBe(champs.length);
        const v = verifier(ctx(''), s, 'programmes', Object.fromEntries(champs.map((c) => [c.id, c.texte])), ou);
        expect([ou, v.saisie.changes, v.saisie.refus, v.saisie.cible]).toEqual([ou, [], {}, s.reglages.cible]);
        for (const c of champs) expect([c.section, (AIDES_PROGRAMMES[c.section] ?? []).length > 0]).toEqual([c.section, true]);
      }
      for (const c of casesDe(s, 'programmes', NEUF).champs) if (!['jours', 'retirer'].includes(c.id)) expect([c.id, Boolean(c.note ?? c.vide)]).toEqual([c.id, true]);
    }
  });
  it('les adresses', () => {
    expect([lireOuProgramme(null), lireOuProgramme('2'), lireOuProgramme('nouveau'), lireOuProgramme('2p'), lireOuProgramme('x')]).toEqual([LISTE, P(2), NEUF, null, null]);
  });
});

describe('la place des programmes', () => {
  it('échanger les deux du jour : l’ordre d’un coup, les heures changent, l’eau ne change pas de place', async () => {
    const d = await ferme({ nuit: true });
    const { v, solem } = enregistrer(d, LISTE, { place_0: 'jour_2', place_1: 'jour_1' });
    expect(solem.enchainement!.ordre).toEqual([BA, A1]);
    expect(solem.enchainement!.nuit!.ordre).toEqual([BB]);
    expect(v.saisie.changes.map((c) => c.texte)).toEqual(['Programmateur A, « Programme A » : le jour, n° 1 → le jour, n° 2', 'Programmateur B, « Programme A » : le jour, n° 2 → le jour, n° 1']);
    expect([v.eau, v.repereChange]).toEqual([[], false]);
    expect(lireActuelle(d).solem).toContain('# Lot 26 (GE');
  });
  it('un seul des deux changé : la place est prise, et c’est dit ; un trou est resserré, donc rien ne change', async () => {
    const d = await ferme({ nuit: true });
    expect(refuse(d, LISTE, { place_0: 'jour_2' })).toEqual({ place_1: '« le jour, n° 2 » est déjà la place de Programmateur A, « Programme A »' });
    expect(essayer(d, LISTE, { place_1: 'jour_3' }).v.saisie).toMatchObject({ changes: [], refus: {} });
  });
  it('le verger passe la nuit : ses durées et les heures sont demandées avant ; puis plan d’avant refusé et retour à blanc', async () => {
    const d = await ferme({ pont: true });
    expect(refuse(d, LISTE, { place_2: 'nuit_1' })).toEqual({ place_2: expect.stringContaining('ses durées ne sont pas réglées'), debut_nuit: expect.stringContaining('à remplir'), fin_nuit: expect.stringContaining('à remplir') });
    enregistrer(d, P(2), { minutes_min: '2', minutes_max: '150' });
    const { v, solem } = enregistrer(d, LISTE, { place_2: 'nuit_1', debut_nuit: '22:00', fin_nuit: '05:30', pause_nuit: '0' });
    expect(solem.enchainement).toMatchObject({ exclus: [], nuit: { debut: '22:00', fin: '05:30', marge_min: 0, ordre: [BB] } });
    expect(solem.programmes[2]).not.toHaveProperty('observation_seulement');
    expect(v.repereChange).toBe(true);
    expect(v.apercu!.lignes.find((l) => l.nom.startsWith('Toute la nuit'))).toMatchObject({ avant: 'aucun programme la nuit', apres: expect.stringMatching(/^22:00 → \d\d:\d\d, tient avant 05:30$/) });
  });
  it('plus aucun verger la nuit : les heures de nuit sont oubliées, et c’est dit ; jamais touché : Solem continue', async () => {
    const d = await ferme({ nuit: true });
    const { v, solem } = enregistrer(d, LISTE, { place_2: 'jamais' });
    expect(solem.enchainement).not.toHaveProperty('nuit');
    expect(solem.enchainement!.exclus).toEqual([BB]);
    expect(v.saisie.changes.map((c) => c.texte)).toContain('Plus aucun programme la nuit : ses heures sont oubliées');
    expect(v.saisie.changes[0]!.consequence).toContain('continue dans Solem');
    expect(v.repereChange).toBe(true);
  });
  it('des heures qui ne vont pas ensemble : chaque case dit pourquoi', async () => {
    const d = await ferme({ nuit: true });
    expect(refuse(d, LISTE, { debut_nuit: '19:00' })).toEqual({ debut_nuit: expect.stringContaining('après la fin du jour (20:00)') });
    expect(refuse(d, LISTE, { fin_nuit: '10:00' })).toEqual({ fin_nuit: expect.stringContaining('avant le premier départ du jour (09:00)') });
    expect(refuse(d, LISTE, { heure_limite: '08:00' })).toEqual({ heure_limite: expect.stringContaining('après le premier départ') });
    expect(refuse(d, LISTE, { heure_limite: '' })).toEqual({ heure_limite: expect.stringContaining('à remplir') });
    expect(refuse(d, LISTE, { debut: '' })).toEqual({ debut: expect.stringContaining('à remplir') });
    expect(refuse(d, LISTE, { chaine: 'non' })).toEqual({ chaine: expect.stringContaining('cocher') });
    expect(refuse(d, LISTE, { pause: '61' })).toHaveProperty('pause');
    expect(refuse(await ferme({ pont: true }), LISTE, { debut_nuit: '22:00' })).toEqual({ debut_nuit: expect.stringContaining('aucun programme') });
    // Une fin plus tôt le matin passe.
    expect(enregistrer(d, LISTE, { fin_nuit: '04:00' }).v.interdictions!.apres).toContain('nuit 22:00 → 04:00');
  });
});

describe('qui choisit les jours', () => {
  it('moi → le pont : une seule heure, et les programmes sans numéro sont signalés', async () => {
    const d = await ferme();
    expect(refuse(d, LISTE, { jours: 'pont' })).toEqual({ debut: expect.stringContaining('à remplir') });
    expect(refuse(d, LISTE, { jours: 'pont', debut: '09:00, 13:00' })).toEqual({ debut: expect.stringContaining('une seule heure') });
    expect(refuse(d, LISTE, { jours: 'pont', debut: '09:00', place_1: 'heures' })).toEqual({ place_1: expect.stringContaining('un numéro') });
    const { v, solem } = enregistrer(d, LISTE, { jours: 'pont', debut: '09:00' });
    expect(solem).toMatchObject({ choix_jours: 'pont', enchainement: { debut: '09:00', exclus: [BB] } });
    expect(v.repereChange).toBe(true);
  });
  it('le pont → moi : un programme jamais touché le reste (en observation), aucune durée proposée pour lui', async () => {
    const d = await ferme({ pont: true, solem: (x) => { x.deleteIn(['programmes', 2, 'observation_seulement']); x.setIn(['programmes', 2, 'minutes_min'], 2); } });
    const { solem } = enregistrer(d, LISTE, { jours: 'declare' });
    expect(solem.programmes[2]!.observation_seulement).toBe(true);
  });
  it('programmes plus à la suite (jours choisis à la main) : permis ; deux tours par jour : gardés', async () => {
    const d = await ferme();
    expect(enregistrer(d, LISTE, { debut: '14:00, 09:00' }).solem.enchainement!.debut).toEqual(['09:00', '14:00']);
    expect(refuse(d, LISTE, { debut: '9h' })).toHaveProperty('debut');
    expect(enregistrer(d, LISTE, { chaine: 'non' }).solem.enchainement).toMatchObject({ actif: false, ordre: [A1, BA] });
    expect(refuse(d, LISTE, { place_1: 'heures', place_0: 'jour_2', place_2: 'jour_1' })).toHaveProperty('chaine');
  });
  it('sans aucun enchaînement dans le fichier : il se crée', async () => {
    const d = await ferme({ solem: (x) => x.deleteIn(['enchainement']) });
    const { solem } = enregistrer(d, LISTE, { chaine: 'oui', place_0: 'jour_2', place_1: 'jour_1', debut: '08:00' });
    expect(solem.enchainement).toEqual({ actif: true, debut: '08:00', ordre: [BA, A1], exclus: [BB] });
  });
});

describe('un programme', () => {
  it('nom et programmateur : l’ordre et la nuit suivent ; nom déjà pris, espace en trop, « un autre » sans nom : refusés', async () => {
    const d = await ferme({ nuit: true });
    const { v, solem } = enregistrer(d, P(2), { programme: 'Vergers' });
    expect(solem.enchainement!.nuit!.ordre).toEqual([{ interrupteur: B, programme: 'Vergers' }]);
    expect([v.eau.length, v.repereChange]).toEqual([1, true]);
    expect(refuse(d, P(2), { programme: 'Programme A' })).toEqual({ programme: expect.stringContaining('déjà') });
    expect(refuse(d, P(2), { programme: 'Vergers ' })).toEqual({ programme: expect.stringContaining('espace') });
    expect(refuse(d, P(2), { programmateur: 'autre' })).toHaveProperty('interrupteur');
    expect(refuse(d, P(2), { interrupteur: 'switch.x' })).toHaveProperty('interrupteur');
    const autre = enregistrer(d, P(2), { programmateur: 'autre', interrupteur: 'switch.programmateur_c_arrosage_active' }).solem;
    expect(autre.enchainement!.nuit!.ordre).toEqual([{ interrupteur: 'switch.programmateur_c_arrosage_active', programme: 'Vergers' }]);
  });
  it('échanger deux stations : dit en toutes lettres, ancien plan refusé, et l’ancienne station à couper dans Solem', async () => {
    const d = await ferme({ nuit: true });
    const { v, solem } = enregistrer(d, P(1), { [st('champ_1')]: '2', [st('champ_2')]: '1' });
    expect(solem.programmes[1]!.stations).toEqual([{ vanne: 'valve.exemple_champ_2', station: 1 }, { vanne: 'valve.exemple_champ_1', station: 2 }]);
    expect(v.apercu!.nouvelles).toEqual([]);
    expect(v.eau.map((x) => x.apres)).toEqual([expect.stringContaining('La station 2 de Programmateur B, « Programme A », arrose Genêt 1'), expect.stringContaining('La station 1 de Programmateur B, « Programme A », arrose Bruyère 4')]);
    expect(v.repereChange).toBe(true);
    expect(v.saisie.changes[0]!.consequence).toContain('sinon elle arrose encore');
  });
  it('une station déjà prise, dans ce programme ou un autre du même boîtier : refusée ; sur un autre boîtier : permise', async () => {
    const d = await ferme({ nuit: true });
    expect(refuse(d, P(1), { [st('champ_1')]: '2' })).toEqual({ [st('champ_1')]: expect.stringContaining('ouvre déjà exemple champ 2') });
    expect(refuse(d, P(1), { [st('champ_1')]: '5' })).toEqual({ [st('champ_1')]: expect.stringContaining('exemple verger 1 (Programmateur B, « Programme B »)') });
    expect(enregistrer(d, P(0), { [st('serre_1')]: '5' }).solem.programmes[0]!.stations).toEqual([{ vanne: 'valve.exemple_serre_1', station: 5 }]);
    for (const x of ['0', '1,5', '100', 'a']) expect(refuse(d, P(1), { [st('champ_1')]: x })).toHaveProperty(st('champ_1'));
    // Changer de boîtier avec un numéro déjà pris là-bas.
    enregistrer(d, P(0), { [st('serre_1')]: '1' });
    expect(refuse(d, P(0), { programmateur: B, programme: 'Serre' })).toEqual({ [st('serre_1')]: expect.stringContaining('ouvre déjà exemple champ 1') });
  });
  it('prendre une vanne à un autre programme : une seule station ; vider un programme : refusé', async () => {
    const d = await ferme({ nuit: true });
    const { solem, v } = enregistrer(d, P(0), { [st('champ_2')]: '3' });
    expect(solem.programmes.map((p) => (p.stations as unknown[]).length)).toEqual([2, 1, 1]);
    expect(v.saisie.changes[0]!.texte).toBe('exemple champ 2 : station 2 de Programmateur B, « Programme A » → station 3');
    expect(refuse(d, P(0), { [st('verger_1')]: '4' })).toEqual({ [st('verger_1')]: expect.stringContaining('plus aucune vanne') });
    expect(refuse(d, P(2), { [st('verger_1')]: '' })).toEqual({ [st('verger_1')]: expect.stringContaining('au moins une vanne') });
    expect(enregistrer(d, P(0), { [st('champ_2')]: '' }).v.eau[0]!.apres).toContain('Dans aucun programme');
  });
  it('durées : 40 → 60 min n’a pas la place sous « vanne bloquée » (60) ; 55 passe, l’eau ne change pas de place', async () => {
    const d = await ferme({ nuit: true });
    expect(refuse(d, P(1), { minutes_max: '60' })).toEqual({ minutes_max: expect.stringContaining('(60 min') });
    expect(refuse(d, P(1), { minutes_max: '1' })).toHaveProperty('minutes_max');
    expect(refuse(d, P(1), { minutes_max: '' })).toEqual({ minutes_max: 'à remplir' });
    expect(refuse(d, P(1), { minutes_max: '241' })).toHaveProperty('minutes_max');
    expect(refuse(d, P(1), { ouverture_max_min: '42' })).toHaveProperty('ouverture_max_min');
    const { v, solem } = enregistrer(d, P(1), { minutes_max: '55' });
    expect([solem.programmes[1]!.minutes_max, v.repereChange, v.eau]).toEqual([55, false, []]);
  });
  it('heures et jours notés : chaque forme, et les cases qui ne comptent pas', async () => {
    const d = await ferme();
    const de = (changes: Record<string, string>) => enregistrer(d, P(1), changes).solem.programmes[1]!.departs;
    expect(de({ heures: '18:00 09:30' })).toEqual({ heures: ['09:30', '18:00'], jours: { tous_les: 2, depuis: '2027-06-14' } });
    expect(de({ jours: 'semaine', tous_les: '', depuis: '', le_jeudi: 'oui', le_lundi: 'oui' })).toEqual({ heures: ['09:30', '18:00'], jours: ['lundi', 'jeudi'] });
    expect(refuse(d, P(1), { tous_les: '3' })).toHaveProperty('tous_les');
    expect(refuse(d, P(1), { jours: 'periode', le_lundi: 'non', le_jeudi: 'non' })).toHaveProperty('tous_les');
    expect(refuse(d, P(1), { le_lundi: 'non', le_jeudi: 'non' })).toEqual({ jours: 'cocher au moins un jour' });
    expect(de({ jours: 'tous' })).toEqual({ heures: ['09:30', '18:00'], jours: 'tous' });
    expect(de({ jours: 'periode', tous_les: '3', depuis: '2027-06-15' })).toEqual({ heures: ['09:30', '18:00'], jours: { tous_les: 3, depuis: '2027-06-15' } });
    expect(refuse(d, P(1), { depuis: '2027-02-30' })).toHaveProperty('depuis');
  });
});

describe('ajouter, retirer', () => {
  it('un programme de plus, avec une vanne prise ailleurs : à la suite du jour ; il doit exister dans Solem', async () => {
    const d = await ferme({ nuit: true });
    const { v, solem } = enregistrer(d, NEUF, { programme: 'Programme C', programmateur: B, [st('champ_2')]: '3', minutes_max: '30' });
    expect(solem.programmes[3]).toEqual({ interrupteur: B, programme: 'Programme C', stations: [{ vanne: 'valve.exemple_champ_2', station: 3 }], minutes_min: 2, minutes_max: 30 });
    expect(solem.enchainement!.ordre).toEqual([A1, BA, { interrupteur: B, programme: 'Programme C' }]);
    expect(v.saisie.changes[0]!.consequence).toContain('le pont ne le crée pas');
    expect(v.repereChange).toBe(true);
    // Puis retiré : sa vanne n'a plus de programme.
    const fin = enregistrer(d, P(3), { retirer: 'oui' });
    expect(fin.solem.programmes).toHaveLength(3);
    expect(fin.solem.enchainement!.ordre).toEqual([A1, BA]);
    expect(fin.v.saisie.changes[0]!.consequence).toContain('Solem continue de faire tourner');
  });
  it('sans nom, sans vanne, sans durée : refusé ; jours choisis à la main : ils sont demandés', async () => {
    const d = await ferme({ nuit: true });
    expect(refuse(d, NEUF, {})).toHaveProperty('programme');
    expect(Object.keys(refuse(d, NEUF, { programme: 'X' })).sort()).toEqual(['minutes_max', expect.stringMatching(/^station_/)]);
    const m = await ferme();
    const { solem } = enregistrer(m, NEUF, { programme: 'X', place: 'heures', [st('champ_2')]: '3', minutes_max: '30', heures: '07:00', jours: 'tous' });
    expect(solem.programmes[3]).toMatchObject({ departs: { heures: ['07:00'], jours: 'tous' } });
    expect(solem.enchainement!.exclus).toEqual([BB, { interrupteur: A, programme: 'X' }]);
    expect(refuse(m, NEUF, { programme: 'Y', place: 'jamais', programmateur: B, [st('champ_1')]: '4', jours: 'tous' })).toEqual({ [st('champ_1')]: expect.stringContaining('plus aucune vanne') });
    // Jamais touché, jours choisis à la main : en observation, sans durée demandée.
    const y = enregistrer(await ferme(), NEUF, { programme: 'Y', place: 'jamais', programmateur: B, [st('champ_2')]: '4', minutes_min: '', jours: 'tous' }).solem;
    expect(y.programmes.find((p) => p.programme === 'Y')).toEqual({ interrupteur: B, programme: 'Y', departs: { heures: [], jours: 'tous' }, observation_seulement: true, stations: [{ vanne: 'valve.exemple_champ_2', station: 4 }] });
  });
  it('retirer : seul, jamais le dernier du jour ; le dernier de la nuit emporte ses heures', async () => {
    const d = await ferme({ nuit: true });
    expect(refuse(d, P(0), { retirer: 'oui', minutes_max: '30' })).toHaveProperty('retirer');
    expect(enregistrer(d, P(2), { retirer: 'oui' }).solem.enchainement).not.toHaveProperty('nuit');
    enregistrer(d, P(1), { retirer: 'oui' });
    expect(refuse(d, P(0), { retirer: 'oui' })).toEqual({ retirer: expect.stringContaining('seul programme') });
  });
});

describe('après la relecture', () => {
  const capteur = (n: number, v: string) => (x: Doc) => x.setIn(['programmes', n, 'capteur_programmation'], v);
  it('changer de boîtier : le capteur de l’ancien ne reste pas ; celui du nouveau est repris s’il est connu ; écrit à la main, il est gardé', async () => {
    const d = await ferme({ nuit: true, solem: capteur(0, 'sensor.boitier_a') });
    const seul = essayer(d, P(0), { programmateur: B, programme: 'Serre', [st('serre_1')]: '7' }).v;
    expect(seul.saisie.cible.solem.programmes).toMatchObject([{ interrupteur: B, programme: 'Serre' }, {}, {}]);
    expect((seul.saisie.cible.solem.programmes as object[])[0]).not.toHaveProperty('capteur_programmation');
    expect(seul.saisie.changes.map((c) => c.texte)).toContain('Capteur des programmes, celui du nouveau boîtier : sensor.boitier_a → trouvé tout seul');
    expect(seul.repereChange).toBe(true);
    const main = essayer(d, P(0), { programmateur: B, programme: 'Serre', [st('serre_1')]: '7', capteur: 'sensor.ecrit' }).v;
    expect((main.saisie.cible.solem.programmes as object[])[0]).toHaveProperty('capteur_programmation', 'sensor.ecrit');
    const connu = await ferme({ nuit: true, solem: capteur(2, 'sensor.boitier_b') });
    expect(enregistrer(connu, P(0), { programmateur: B, programme: 'Serre', [st('serre_1')]: '7' }).solem.programmes[0]).toHaveProperty('capteur_programmation', 'sensor.boitier_b');
    expect(enregistrer(connu, NEUF, { programme: 'Neuf', programmateur: B, [st('champ_2')]: '8', minutes_max: '30' }).solem.programmes[3]).toHaveProperty('capteur_programmation', 'sensor.boitier_b');
    // Renommé sur le même boîtier : rien ne bouge.
    expect(enregistrer(d, P(0), { programme: 'Serre' }).solem.programmes[0]).toHaveProperty('capteur_programmation', 'sensor.boitier_a');
  });
  it('jamais touché, sans durées, quand le pont choisit les jours : permis, en observation', async () => {
    const { solem } = enregistrer(await ferme({ nuit: true }), NEUF, { programme: 'C', place: 'jamais', programmateur: B, [st('champ_2')]: '4', minutes_min: '' });
    expect(solem.programmes[3]).toEqual({ interrupteur: B, programme: 'C', observation_seulement: true, stations: [{ vanne: 'valve.exemple_champ_2', station: 4 }] });
    expect(solem.enchainement!.exclus).toEqual([{ interrupteur: B, programme: 'C' }]);
  });
  it('le pont → moi avec un verger la nuit, ou un programme neuf la nuit : c’est dit', async () => {
    const d = await ferme({ nuit: true });
    const { v } = enregistrer(d, LISTE, { jours: 'declare' });
    expect(v.saisie.changes.find((c) => c.texte.startsWith('La nuit n’est plus'))).toMatchObject({ texte: expect.stringContaining('« Programme B »'), consequence: expect.stringContaining('Solem continue') });
    const neuf = enregistrer(d, NEUF, { programme: 'N', place: 'nuit', programmateur: B, [st('champ_2')]: '4', minutes_max: '30', heures: '23:00', jours: 'tous' }).v;
    expect(neuf.saisie.changes.map((c) => c.consequence)).toContainEqual(expect.stringContaining('la nuit ne sert que si'));
  });
  it('noms que Solem confondrait : refusés ; sans heure notée quand je choisis les jours : demandée', async () => {
    const d = await ferme({ nuit: true });
    for (const x of ['programme a', 'PROGRAMME  A']) expect(refuse(d, P(2), { programme: x })).toEqual({ programme: expect.stringContaining('déjà') });
    for (const x of ['1', '1 2']) expect(refuse(d, P(2), { programme: x })).toEqual({ programme: expect.stringContaining('chiffres') });
    expect(enregistrer(d, P(2), { programme: 'programme b' }).solem.programmes[2]!.programme).toBe('programme b');
    expect(refuse(await ferme(), NEUF, { programme: 'X', [st('champ_2')]: '3', minutes_max: '30', jours: 'tous' })).toEqual({ heures: expect.stringContaining('à remplir') });
  });
  it('retirer : le texte suit qui choisit les jours ; plus de verger la nuit et une heure de nuit changée : refusé', async () => {
    const d = await ferme({ nuit: true });
    expect(essayer(d, P(2), { retirer: 'oui' }).v.saisie.changes[0]!.consequence).toContain('retient l’envoi');
    expect(essayer(await ferme(), P(2), { retirer: 'oui' }).v.saisie.changes[0]!.consequence).toContain('ne vérifie pas');
    expect(refuse(d, LISTE, { place_2: 'jamais', debut_nuit: '23:00' })).toHaveProperty('debut_nuit');
  });
});

describe('la page', () => {
  it('le parcours par le serveur : la liste, un programme, vérifier (rien d’écrit), enregistrer', async () => {
    const d = await ferme({ nuit: true });
    const serveur = creerPage('essai', { racine: d, env: ENV, ecrire: () => {}, maintenant: () => JEUDI });
    await new Promise<void>((r) => serveur.listen(0, '127.0.0.1', r));
    try {
      const { port } = serveur.address() as { port: number };
      const aller = (chemin: string, corps?: URLSearchParams) => fetch(`http://127.0.0.1:${port}${chemin}`, { redirect: 'manual', ...(corps ? { method: 'POST', body: corps } : {}) });
      const accueil = await (await aller('/programmes')).text();
      for (const t of ['href="./programmes?v=1"', 'href="./programmes?v=nouveau"', 'La pompe est commune', 'action="./programmes"']) expect(accueil).toContain(t);
      expect([(await aller('/programmes?v=x')).status, (await aller('/programmes?v=99')).status, (await aller('/programmes?v=nouveau')).status]).toEqual([404, 200, 200]);
      expect(await (await aller('/vannes?v=1')).text()).toContain('Station 1 de <a href="./programmes?v=1">');
      const html = await (await aller('/programmes?v=1')).text();
      expect(html).toContain('<details><summary>Plus : heures et jours notés dans Solem</summary>');
      const s = lireService(ctx(d));
      const corps = new URLSearchParams({ jeton: /name="jeton" value="([^"]+)"/.exec(html)![1]!, version: s.version, action: 'verifier' });
      const nouveaux: Record<string, string> = { [st('champ_1')]: '2', [st('champ_2')]: '1' };
      for (const c of casesDe(s, 'programmes', P(1)).champs) corps.append(`f.${c.id}`, nouveaux[c.id] ?? c.texte);
      const relu = await (await aller('/programmes?v=1', corps)).text();
      for (const t of ['Où va l’eau : à relire', 'À BLANC', 'refuse de l’envoyer', 'action="./programmes?v=1"']) expect(relu).toContain(t);
      expect(versions(d)).toHaveLength(1);
      corps.set('action', 'enregistrer');
      const fin = await aller('/programmes?v=1', corps);
      expect([fin.status, fin.headers.get('location')]).toEqual([303, './programmes?fait=2']);
      expect((await aller('/programmes?v=1', corps)).status).toBe(409);
      // Une case refusée dans une partie repliée : elle s'ouvre.
      const s2 = lireService(ctx(d));
      const faux = new URLSearchParams({ jeton: corps.get('jeton')!, version: s2.version, action: 'verifier' });
      for (const c of casesDe(s2, 'programmes', P(1)).champs) faux.append(`f.${c.id}`, c.id === 'heures' ? '9h' : c.texte);
      expect(await (await aller('/programmes?v=1', faux)).text()).toContain('<details open><summary>Plus : heures');
    } finally {
      serveur.close();
    }
  });
});
