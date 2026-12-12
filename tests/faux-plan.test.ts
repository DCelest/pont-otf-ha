import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const DOSSIER = path.join(import.meta.dirname, '..', 'exemples', 'otf-faux');
type Liste = { 'hydra:member': Record<string, unknown>[]; count: number };

function lire<T = Liste>(route: string): T {
  return JSON.parse(readFileSync(path.join(DOSSIER, `${route}.json`), 'utf8')) as T;
}
const membres = (route: string) => lire(route)['hydra:member'];

describe('faux plan OTF', () => {
  it('compte zones, jardins, planches et séries', () => {
    expect(membres('zoneList')).toHaveLength(5);
    expect(membres('plotList')).toHaveLength(20);
    expect(membres('bedList')).toHaveLength(320);
    expect(membres('seriesList')).toHaveLength(11);
    expect(membres('plantList')).toHaveLength(8);
  });

  it('2 serres de 4 jardins et 12 jardins de plein champ', () => {
    const jardins = membres('plotList');
    expect(jardins.filter((j) => j.mode === 'greenhouse')).toHaveLength(8);
    expect(jardins.filter((j) => j.mode === 'garden')).toHaveLength(12);
  });

  it('16 planches par jardin', () => {
    const parJardin = new Map<unknown, number>();
    for (const b of membres('bedList')) parJardin.set(b.plot, (parJardin.get(b.plot) ?? 0) + 1);
    expect(parJardin.size).toBe(20);
    expect([...parJardin.values()].every((n) => n === 16)).toBe(true);
  });

  it('le champ count de chaque liste égale le nombre de membres', () => {
    for (const route of ['zoneList', 'plotList', 'bedList', 'plantList', 'actionList', 'actionMethodList', 'seriesList', 'placeList', 'taskList']) {
      const l = lire(route);
      expect(l.count, route).toBe(l['hydra:member'].length);
    }
  });

  it('cohérence des relations (jardin→zone, planche→jardin, place→série et planche)', () => {
    const ids = (route: string) => new Set(membres(route).map((m) => m.id));
    const zones = ids('zoneList');
    const jardins = ids('plotList');
    const planches = ids('bedList');
    const series = ids('seriesList');
    const plantes = ids('plantList');
    expect(membres('plotList').every((j) => zones.has(j.zone))).toBe(true);
    expect(membres('bedList').every((b) => jardins.has(b.plot))).toBe(true);
    // Une place sans planche est une culture sur jardin entier : elle porte alors son jardin.
    expect(membres('placeList').every((p) => series.has(p.series) && (planches.has(p.bed) || (p.bed === null && jardins.has(p.plot))))).toBe(true);
    const methodes = ids('actionMethodList');
    const actions = ids('actionList');
    expect(membres('actionMethodList').every((m) => actions.has(m.action))).toBe(true);
    const avecMethodes = membres('taskList').filter((x) => Array.isArray(x.methods));
    expect(avecMethodes.length).toBeGreaterThan(0);
    expect(avecMethodes.every((x) => (x.methods as unknown[]).every((m) => methodes.has(m)))).toBe(true);
    const cultures = membres('seriesList').flatMap((s) => s.cultivations as Record<string, unknown>[]);
    expect(cultures.every((c) => plantes.has(c.plant))).toBe(true);
  });

  it('cas pièges : planche vide, espèce sans Kc, deux séries sur une planche', () => {
    const occupees = new Map<unknown, number>();
    for (const p of membres('placeList')) occupees.set(p.bed, (occupees.get(p.bed) ?? 0) + 1);
    const vides = membres('bedList').filter((b) => !occupees.has(b.id));
    expect(vides.length).toBeGreaterThan(0);
    expect([...occupees.values()].some((n) => n === 2)).toBe(true);
    expect(membres('plantList').some((p) => String(p.name).includes('sans-Kc'))).toBe(true);
  });

  it('configuration et ferme', () => {
    expect(lire<Record<string, unknown>>('configuration')).toEqual({ seasonFirst: 2026, seasonLast: 2027 });
    expect(lire<Record<string, unknown>>('me').name).toContain('fictive');
  });

  it('aucun nom réel : aucun nom de jardin ne vient de la ferme', () => {
    const noms = [...membres('zoneList'), ...membres('plotList')].map((m) => String(m.name));
    expect(noms.every((n) => /Tunnel|Îlot|Érable|Frêne|Sureau|Genêt|Bruyère/.test(n))).toBe(true);
  });
});
