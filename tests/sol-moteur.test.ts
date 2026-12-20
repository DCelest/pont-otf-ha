// Lot 23 (session 6d) : le moteur hydrique commun repris dans src/repris/moteur/ (v0.3.0), ses empreintes,
// NOTICE, et les cas partagés du moteur (vendor/moteur/cas/cas-otf.json) rejoués avec les entrées que bâtit le pont.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { JEU_OTF, suivre, VERSION_MOTEUR, type JourDonnees, type SolDuJour } from '../src/repris/moteur/moteur-hydrique.mjs';
import { jeuDuSol } from '../src/sol/calcul.ts';

const JEU_SOL = jeuDuSol(0.5);

const racine = path.join(import.meta.dirname, '..');
const dossier = path.join(racine, 'src', 'repris', 'moteur');
const MARQUE = '// --- fin de l’en-tête du pont ---\n';
type Manifeste = { commit: string; version: string; fichiers: Record<string, { sha256_origine: string; sha256_copie: string; adaptation: string | null; lignes_adaptees: number }> };
const manifeste = JSON.parse(readFileSync(path.join(dossier, 'ORIGINE.json'), 'utf8')) as Manifeste;
const sha = (t: string) => createHash('sha256').update(t).digest('hex');
const corps = (f: string) => {
  const t = readFileSync(path.join(dossier, f), 'utf8');
  const i = t.indexOf(MARQUE);
  return i < 0 ? null : t.slice(i + MARQUE.length);
};
const vendor = path.join(racine, 'vendor', 'moteur', 'dist');

describe('moteur repris : origine, empreintes, licence', () => {
  it('chaque fichier a son en-tête d’origine et l’empreinte notée', () => {
    expect(Object.keys(manifeste.fichiers).sort()).toEqual([
      'moteur-hydrique.d.mts', 'moteur-hydrique.mjs',
      'types/bilan.d.ts', 'types/moteur.d.ts', 'types/observations.d.ts', 'types/pas-horaire.d.ts', 'types/pluie.d.ts', 'types/reglages.d.ts',
    ]);
    for (const [f, e] of Object.entries(manifeste.fichiers)) {
      const texte = readFileSync(path.join(dossier, f), 'utf8');
      expect(texte.startsWith(`// Origine : lechampdelaurore-boop/moteur-hydrique-commun-public (v0.3.0), commit ${manifeste.commit},`), f).toBe(true);
      expect(texte, f).toContain('PolyForm Shield 1.0.0');
      expect(sha(corps(f) ?? ''), f).toBe(e.sha256_copie);
      // Copie exacte : empreinte de la copie = empreinte d'origine ; une seule adaptation, nommée.
      if (e.adaptation === null) expect(e.sha256_copie, f).toBe(e.sha256_origine);
    }
    // Seules adaptations : deux prénoms d’auteurs remplacés par leur pseudo, une ligne chacun.
    expect(Object.values(manifeste.fichiers).reduce((n, e) => n + e.lignes_adaptees, 0)).toBe(2);
  });

  it('version 0.3.0, commit figé de scripts/sources.ps1', () => {
    expect(VERSION_MOTEUR).toBe('0.3.0');
    expect(manifeste.version).toBe('0.3.0');
    expect(readFileSync(path.join(racine, 'scripts', 'sources.ps1'), 'utf8')).toContain(manifeste.commit);
  });

  it('NOTICE recopie mot pour mot les lignes « Required Notice: » du moteur', () => {
    const notice = readFileSync(path.join(racine, 'NOTICE'), 'utf8');
    const attendues = existsSync(path.join(racine, 'vendor', 'moteur', 'NOTICE'))
      ? readFileSync(path.join(racine, 'vendor', 'moteur', 'NOTICE'), 'utf8').split(/\r?\n/).filter((l) => l.startsWith('Required Notice:'))
      : [];
    for (const l of attendues) expect(notice.split(/\r?\n/)).toContain(l);
    expect(notice.split(/\r?\n/).filter((l) => l.startsWith('Required Notice:')).length).toBeGreaterThanOrEqual(3);
  });

  it.skipIf(!existsSync(vendor))('avec vendor/ : origine identique, et une copie adaptée ne change que les lignes annoncées', () => {
    for (const [f, e] of Object.entries(manifeste.fichiers)) {
      const origine = readFileSync(path.join(vendor, f), 'utf8');
      expect(sha(origine), f).toBe(e.sha256_origine);
      const copie = corps(f) ?? '';
      if (e.adaptation === null) expect(copie, f).toBe(origine);
      else {
        const a = origine.split('\n');
        const b = copie.split('\n');
        expect(b.length).toBe(a.length);
        expect(a.filter((l, i) => l !== b[i])).toHaveLength(e.lignes_adaptees);
      }
    }
  });
});

// Cas partagés du moteur. Convention d'OTF : « état » = capacité − manque (mm restants).
type Cas = { id: string; entrees: Record<string, any>; attendu: Record<string, any> };
const fichierCas = path.join(racine, 'vendor', 'moteur', 'cas', 'cas-otf.json');
const cas: Cas[] = existsSync(fichierCas)
  ? (() => {
      const j = JSON.parse(readFileSync(fichierCas, 'utf8')) as { cas: Cas[]; cas_limites: Cas[] };
      return [...j.cas, ...j.cas_limites];
    })()
  : [];
const un = (id: string) => cas.find((c) => c.id === id)!;
const CAP = 15.3;
/** Le sol du pont (RU fixe, zr 1 m, plancher = RU) ramené à la capacité des cas : RU = plancher = 15,3 mm. */
const sol: SolDuJour = { theta_u_mm_m: CAP, zr_m: 1, p_tableau: 0.5, plancher_mm: CAP };
const jour = (date: string, etc: number | null, pluie: number | null, abri = false): JourDonnees => ({
  date, etc_mm: etc, sol, abri, pluie: pluie === null ? null : { type: 'jour', mm: pluie, source: 'cas' },
});
const proche = (a: number | null | undefined, b: number) => expect(a).toBeCloseTo(b, 2);

describe.skipIf(cas.length === 0)('cas partagés du moteur (cas-otf.json), entrées bâties comme le pont', () => {
  it('O04 : plancher, la remontée repart de 0', () => {
    const c = un('O04');
    const s = suivre({ aujourdhui: '2027-06-03', etat_initial: { dr_mm: CAP - c.entrees.jour1.etat_veille, dmax_mm: CAP }, jours: [
      jour('2027-06-01', c.entrees.jour1.conso, c.entrees.jour1.pluie), jour('2027-06-02', c.entrees.jour2.conso, c.entrees.jour2.pluie),
    ] }, JEU_SOL);
    proche(CAP - s[0]!.dr_mm!, c.attendu.etat_fin_jour1);
    proche(CAP - s[1]!.dr_mm!, c.attendu.etat_fin_jour2);
  });

  it('O07 : jour inconnu puis redémarrage par remplissage (16 mm d’arrosage)', () => {
    const c = un('O07');
    const s = suivre({ aujourdhui: '2027-06-03', etat_initial: { dr_mm: 0, dmax_mm: CAP }, jours: [
      { ...jour('2027-06-01', null, 0), etc_raison: 'ET0 inconnue' }, jour('2027-06-02', 0, 0),
    ], arrosages: [{ debut: '2027-06-02T08:00:00+02:00', fin: '2027-06-02T09:00:00+02:00', mm: c.entrees.jour2.apports }] }, JEU_SOL);
    expect(s[0]!.dr_mm).toBeNull();
    proche(CAP - s[1]!.dr_mm!, c.attendu.etat_jour2);
    proche(s[1]!.drainage_mm, c.attendu.drainage_jour2);
    expect(s[1]!.redemarrage).toBe('remplissage');
  });

  it('O10 : eau arrosée en trop', () => {
    const c = un('O10');
    // Manque de la veille 4 mm, consommation 0 : 4 mm de pluie et 6 mm d'arrosage → drainage 6, eau perdue 3,6.
    const s = suivre({ aujourdhui: '2027-06-02', etat_initial: { dr_mm: 4, dmax_mm: CAP }, jours: [jour('2027-06-01', 0, c.entrees.pluie)],
      arrosages: [{ debut: '2027-06-01T00:00:00+02:00', fin: '2027-06-01T01:00:00+02:00', mm: c.entrees.irrigation }] }, JEU_SOL);
    proche(s[0]!.drainage_mm, c.entrees.drainage);
    proche(s[0]!.eau_perdue_mm, c.attendu.eau_perdue);
  });

  it('L1 : pluie inconnue, 10 mm ne suffit pas, 20 mm fait repartir plein', () => {
    const c = un('L1').entrees;
    const A = un('L1').attendu;
    const s = suivre({ aujourdhui: '2027-06-05', etat_initial: { dr_mm: 0, dmax_mm: CAP }, jours: [
      jour('2027-06-01', c.jour1.etm, c.jour1.pluie), jour('2027-06-02', c.jour2.etm, c.jour2.pluie),
      jour('2027-06-03', c.jour3.etm, c.jour3.pluie), jour('2027-06-04', c.jour4.etm, c.jour4.pluie),
    ] }, JEU_SOL);
    proche(CAP - s[0]!.dr_mm!, A.jour1_etat);
    expect(s[1]!.dr_mm).toBeNull();
    expect(s[1]!.raison_inconnu?.code).toBe('pluie_inconnue');
    expect(s[2]!.dr_mm).toBeNull();
    proche(CAP - s[3]!.dr_mm!, A.jour4_etat);
  });

  it('L5 : sous abri, la pluie ne compte pas et une pluie absente ne rend pas le jour inconnu', () => {
    const c = un('L5').entrees;
    const A = un('L5').attendu;
    const s = suivre({ aujourdhui: '2027-06-03', etat_initial: { dr_mm: 0, dmax_mm: CAP }, jours: [
      jour('2027-06-01', c.jour1.etm, c.jour1.pluie_pluviometre, true), jour('2027-06-02', c.jour2.etm, null, true),
    ] }, JEU_SOL);
    proche(CAP - s[0]!.dr_mm!, A.jour1_etat);
    proche(CAP - s[1]!.dr_mm!, A.jour2_etat);
    expect(s[1]!.raison_inconnu).toBeNull();
  });

  it('L7 : plancher atteint puis pluie', () => {
    const c = un('L7').entrees;
    const A = un('L7').attendu;
    const s = suivre({ aujourdhui: '2027-06-04', etat_initial: { dr_mm: CAP - c.jour0_etat, dmax_mm: CAP }, jours: [
      jour('2027-06-01', c.jour1.etm, c.jour1.pluie), jour('2027-06-02', c.jour2.etm, c.jour2.pluie), jour('2027-06-03', c.jour3.etm, c.jour3.pluie),
    ] }, JEU_SOL);
    proche(CAP - s[0]!.dr_mm!, A.jour1_etat);
    proche(CAP - s[1]!.dr_mm!, A.jour2_etat);
    proche(CAP - s[2]!.dr_mm!, A.jour3_etat);
  });

  it('le jeu du pont est le jeu OTF, seule la part de pluie prévue change (0,5)', () => {
    expect({ ...JEU_SOL, nom: JEU_OTF.nom, pluie: { ...JEU_SOL.pluie, part_prevue: JEU_OTF.pluie.part_prevue } }).toEqual(JEU_OTF);
    expect(JEU_SOL.pluie.part_prevue).toBe(0.5);
    expect(JEU_SOL.jour_inconnu).toBe('inconnu');
  });
});
