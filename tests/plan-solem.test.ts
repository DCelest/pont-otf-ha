// Lot 19, GC : validation de config/solem.yaml. Modèle suivi et cas d'erreur inventés.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { validerSolem } from '../src/plan/solem.ts';

const RACINE = path.join(import.meta.dirname, '..');
const lire = (f: string) => parse(readFileSync(path.join(RACINE, 'config', f), 'utf8')) as Record<string, unknown>;
const vannesExemple = (lire('zones.exemple.yaml').vannes as Array<{ entite: string }>).map((v) => v.entite);
const modele = () => structuredClone(lire('solem.exemple.yaml')) as { reglages: Record<string, unknown>; programmes: Array<Record<string, unknown>> };

describe('config/solem.exemple.yaml', () => {
  it('valide, sans avertissement, toutes les vannes de l\'exemple', () => {
    const r = validerSolem(modele(), vannesExemple);
    expect(r.erreurs).toEqual([]);
    expect(r.avertissements).toEqual([]);
    expect(r.solem?.programmes.map((p) => [p.programme, p.stations.length, p.observation_seulement])).toEqual([
      ['Programme A', 1, false], ['Programme A', 2, false], ['Programme B', 1, true],
    ]);
    expect(r.solem?.reglages).toEqual({ part_pluie_prevue: 0.5, kc_max_part_min_pct: 80, mercredi: { ecart_pct: 20, ecart_mm: 3 } });
  });

  it('même nom de programme sur deux programmateurs : permis ; deux fois sur le même : refusé', () => {
    const m = modele();
    m.programmes[1]!.interrupteur = m.programmes[0]!.interrupteur;
    expect(validerSolem(m, vannesExemple).erreurs).toEqual([expect.stringContaining('déclaré deux fois')]);
  });
});

describe('erreurs de solem.yaml : pas de plan', () => {
  const erreursDe = (modifier: (m: ReturnType<typeof modele>) => void) => {
    const m = modele();
    modifier(m);
    const r = validerSolem(m, vannesExemple);
    expect(r.solem).toBeNull();
    return r.erreurs.join(' | ');
  };

  it('vanne inconnue de zones.yaml', () => {
    expect(erreursDe((m) => ((m.programmes[0]!.stations as unknown[]).push({ vanne: 'valve.inconnue', station: 2 })))).toContain("n'est pas une vanne de zones.yaml");
  });
  it('vanne dans deux programmes', () => {
    expect(erreursDe((m) => ((m.programmes[0]!.stations as unknown[]).push({ vanne: 'valve.exemple_champ_1', station: 2 })))).toContain('déjà dans un autre programme');
  });
  it('station citée deux fois dans un programme', () => {
    expect(erreursDe((m) => ((m.programmes[1]!.stations as Array<{ station: number }>)[1]!.station = 1))).toContain('citée deux fois');
  });
  it('plancher plus haut que le plafond ; plafond au-delà de 240', () => {
    expect(erreursDe((m) => (m.programmes[0]!.minutes_min = 50))).toContain('plus grand que');
    expect(erreursDe((m) => (m.programmes[0]!.minutes_max = 300))).toContain('de 1 à 240');
    // 0 min vient d'un besoin nul ou d'une vanne sans culture : jamais d'un plancher.
    expect(erreursDe((m) => (m.programmes[0]!.minutes_min = 0))).toContain("d'un besoin nul ou d'une vanne sans culture");
  });
  it('plancher ou plafond manquant hors observation', () => {
    expect(erreursDe((m) => delete m.programmes[0]!.minutes_min)).toContain('obligatoires');
  });
  it('heure mal écrite, jours illisibles, date « depuis » invalide', () => {
    expect(erreursDe((m) => (m.programmes[0]!.departs = { heures: ['9h'], jours: 'tous' }))).toContain('heures HH:MM');
    expect(erreursDe((m) => (m.programmes[0]!.departs = { heures: ['09:00'], jours: ['lundy'] }))).toContain('nommer des jours');
    expect(erreursDe((m) => (m.programmes[0]!.departs = { heures: ['09:00'], jours: { tous_les: 3, depuis: '2027-02-30' } }))).toContain('« depuis »');
  });
  it('interrupteur qui n\'est pas un switch, programme sans nom', () => {
    expect(erreursDe((m) => (m.programmes[0]!.interrupteur = 'valve.exemple_serre_1'))).toContain('switch');
    expect(erreursDe((m) => (m.programmes[0]!.programme = ' '))).toContain('nom exact');
  });
  it('réglages manquants (coefficients de ferme : jamais en dur dans le code)', () => {
    expect(erreursDe((m) => delete (m as Record<string, unknown>).reglages)).toContain('part_pluie_prevue');
    expect(erreursDe((m) => (m.reglages.part_pluie_prevue = 1.5))).toContain('part_pluie_prevue');
  });
  it('fichier vide', () => {
    expect(validerSolem(null, vannesExemple).erreurs).toEqual(['solem.yaml est vide ou mal formé.']);
  });
});

describe('avertissements (ne bloquent pas)', () => {
  it('vanne absente, programme sans heure, périodique sans jour connu', () => {
    const m = modele();
    m.programmes.pop();
    delete (m as Record<string, unknown>).enchainement; // lot 26 : le verger retiré est cité dans « exclus »
    m.programmes[0]!.departs = { heures: [], jours: 'tous' };
    m.programmes[1]!.departs = { heures: ['09:30'], jours: { tous_les: 3, depuis: null } };
    const r = validerSolem(m, vannesExemple);
    expect(r.erreurs).toEqual([]);
    expect(r.avertissements).toEqual([
      '« Programme A » : aucune heure de départ, pas de proposition (programme sans départ).',
      '« Programme A » : « depuis » inconnu, les jours d\'arrosage ne sont pas connus (pas de proposition).',
      'Vannes de zones.yaml absentes de solem.yaml (pas de proposition) : valve.exemple_verger_1.',
    ]);
  });
});
