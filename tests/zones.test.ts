// Étape 3 : brouillon et validation de zones.yaml, sur le faux plan et des listes inventées.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { construireBrouillon } from '../src/zones/brouillon.ts';
import { commandeBrouillon, commandeValider } from '../src/zones/commandes.ts';
import type { JardinPlan } from '../src/zones/commun.ts';
import { validerZones } from '../src/zones/valider.ts';

const depot = path.join(import.meta.dirname, '..');
const env = { SOURCE_OTF: 'faux', OTF_SAISON: '2027' };
let racine: string;
let sortie: string[];

beforeEach(() => {
  racine = mkdtempSync(path.join(tmpdir(), 'zones-'));
  cpSync(path.join(depot, 'exemples'), path.join(racine, 'exemples'), { recursive: true });
  mkdirSync(path.join(racine, 'config'));
  for (const f of ['vannes.exemple.yaml', 'zones.exemple.yaml']) {
    cpSync(path.join(depot, 'config', f), path.join(racine, 'config', f));
  }
  sortie = [];
});
afterEach(() => rmSync(racine, { recursive: true, force: true }));

const appel = (args: string[] = []) => ({ racine, env, args, ecrire: (l: string) => void sortie.push(l) });
const lire = (nom: string) => readFileSync(path.join(racine, 'config', nom), 'utf8');

describe('zones:brouillon sur le faux plan', () => {
  it("rattache, signale le nom proche, l'introuvable et les jardins sans vanne", async () => {
    expect(await commandeBrouillon(appel())).toBe(0);
    const texte = lire('zones.yaml');
    const z = parse(texte);
    expect(z.vannes).toHaveLength(7);
    expect(z.vannes[0].jardins_otf).toEqual(['Érable 1']);
    expect(z.vannes[2].jardins_otf).toEqual(['Érable 3']); // « érable3 » dans la liste
    expect(z.vannes[5].jardins_otf).toEqual(['Jardin absent']);
    expect(z.vannes[6]).toMatchObject({ jardins_otf: [], kc_fixe: 0.7, surface_m2: 100 });
    expect(z.systemes).toMatchObject({ pendulaire: 14, micro_aspersion: null });
    expect(z.jardins_sans_vanne).toBeNull(); // rien n'est déclaré à la place du maraîcher
    expect(texte).toContain('nom proche trouvé');
    expect(texte).toContain('jardin OTF introuvable : "Jardin absent"');
    expect(texte).toContain('# nom mal écrit exprès');
    expect(texte).toContain('# à confirmer'); // commentaire en fin de ligne de la liste
    expect(texte).toContain('# Serre : un jardin OTF par vanne');
    expect(texte).toContain('# planches de "Érable 1" (16) : "1", "2", "3"');
    // 20 jardins - 5 rattachés = 15 jardins listés en fin de fichier.
    expect(texte.match(/^ {2}# - /gm)).toHaveLength(15);
    expect(sortie.join('\n')).toContain('Alertes : 17'); // 15 jardins + nom proche + introuvable
  });

  it("n'écrase jamais un fichier existant", async () => {
    writeFileSync(path.join(racine, 'config', 'zones.yaml'), 'relu à la main\n');
    await commandeBrouillon(appel());
    await commandeBrouillon(appel());
    expect(lire('zones.yaml')).toBe('relu à la main\n');
    expect(lire('zones.brouillon.yaml')).toContain('jardins_sans_vanne:');
    expect(lire('zones.brouillon-2.yaml')).toContain('jardins_sans_vanne:');
  });

  it('prend la liste privée si elle existe, et le cache ensuite', async () => {
    mkdirSync(path.join(racine, 'prive'));
    writeFileSync(
      path.join(racine, 'prive', 'vannes.yaml'),
      'vannes:\n  - { entite: valve.essai, programmateur: P, type: plein_champ, jardin_otf_propose: null, systeme: aspersion }\n',
    );
    await commandeBrouillon(appel());
    rmSync(path.join(racine, 'exemples'), { recursive: true });
    expect(await commandeBrouillon(appel())).toBe(0);
    expect(sortie.join('\n')).toContain('prive/vannes.yaml (1 vannes)');
    expect(sortie.join('\n')).toContain('Plan du cache');
    expect(sortie.join('\n')).toContain('pas un verger');
  });

  it('garde les espaces exacts ; les lignes décommentées restent du YAML valide', () => {
    const jardins: JardinPlan[] = [
      { nom: 'Abri  1 ', planches: ['1'], culturesEntieres: 0 },
      { nom: 'Libre "2"', planches: [], culturesEntieres: 0 },
    ];
    const vanne = { entite: 'valve.a', programmateur: 'P', type: 'serre' as const, jardin: 'Abri 1', systeme: 'pendulaire', kcFixe: null, surfaceM2: null, commentaires: [] };
    const { texte } = construireBrouillon(
      { vannes: [vanne], systemes: {} },
      { jardins, planchesSansJardin: 0 },
      { source: 'faux', saison: 2027, lueLe: 'x', liste: 'l' },
    );
    const z = parse(texte.replace('  # - "Libre', '  - "Libre').replace('    #   - { planche', '      - { planche'));
    expect(z.vannes[0].jardins_otf).toEqual(['Abri  1 ']);
    expect(z.vannes[0].exceptions).toEqual([{ planche: '1', systeme: 'goutte_planche', paillage: true }]);
    expect(z.jardins_sans_vanne).toEqual(['Libre "2"']);
  });
});

describe('zones:valider', () => {
  it('accepte le modèle zones.exemple.yaml (code 0)', async () => {
    const code = await commandeValider(appel(['--fichier', 'config/zones.exemple.yaml']));
    expect(sortie.filter((l) => l.startsWith('Erreur'))).toEqual([]);
    expect(code).toBe(0);
  });

  it('refuse un brouillon non relu (code 1) : introuvable et orphelines', async () => {
    await commandeBrouillon(appel());
    sortie = [];
    expect(await commandeValider(appel())).toBe(1);
    expect(sortie.join('\n')).toContain('jardin OTF introuvable « Jardin absent »');
    expect(sortie.filter((l) => l.includes('Planches orphelines'))).toHaveLength(15);
    expect(sortie.at(-1)).toBe('Validation refusée : 16 erreur(s).');
  });

  it('signale un fichier absent et un YAML cassé avec la ligne', async () => {
    await expect(commandeValider(appel())).rejects.toThrow('zones:brouillon');
    writeFileSync(path.join(racine, 'config', 'zones.yaml'), 'vannes:\n  - entite: "x\n');
    await expect(commandeValider(appel())).rejects.toThrow(/ligne \d/);
  });
});

describe('règles de validation', () => {
  const jardins: JardinPlan[] = [
    { nom: 'A', planches: ['1', '2'], culturesEntieres: 0 },
    { nom: 'B', planches: ['1'], culturesEntieres: 0 },
    { nom: 'Entier', planches: [], culturesEntieres: 1 },
    { nom: 'Vide', planches: [], culturesEntieres: 0 },
  ];
  const contexte = { plan: { jardins, planchesSansJardin: 0 }, entitesConnues: ['valve.a', 'valve.v'] };
  const bon = () => ({
    coefficients: { k_abri: 0.8, paillage_plastique: 0.9 },
    systemes: { aspersion: 8, goutte_verger: null as number | null },
    vannes: [
      {
        entite: 'valve.a', programmateur: 'P', type: 'serre', jardins_otf: ['A', 'B', 'Entier'], systeme: 'aspersion',
        exceptions: [{ jardin: 'A', planche: 2 as unknown, paillage: true }],
      },
      {
        entite: 'valve.v', programmateur: 'P', type: 'verger', jardins_otf: [] as string[], systeme: 'goutte_verger',
        kc_fixe: 0.7 as number | null, surface_m2: null as number | null,
      },
    ],
    jardins_sans_vanne: null as string[] | null,
  });
  type Zones = ReturnType<typeof bon>;
  const erreursApres = (changer: (z: Zones) => void) => {
    const z = bon();
    changer(z);
    return validerZones(z, contexte).erreurs.join('\n');
  };

  it('fichier correct : avertit seulement (jardin vide, surface et intensité inconnues)', () => {
    const b = validerZones(bon(), contexte);
    expect(b.erreurs).toEqual([]);
    expect(b.avertissements).toHaveLength(3);
  });

  it.each<[string, (z: Zones) => void, string]>([
    ['vanne inconnue', (z) => { z.vannes[0]!.entite = 'valve.z'; }, 'vanne inconnue'],
    ['vanne en double', (z) => { z.vannes[1]!.entite = 'valve.a'; }, 'deux fois'],
    ['système inconnu', (z) => { z.vannes[0]!.systeme = 'arrosoir'; }, 'système inconnu'],
    ['jardin introuvable, nom proche', (z) => { z.vannes[0]!.jardins_otf.push(' a'); }, 'nom proche : « A »'],
    ['jardin sur deux vannes', (z) => { z.vannes[1]!.jardins_otf.push('A'); }, 'déjà rattaché'],
    ['culture sur jardin entier orpheline', (z) => { z.vannes[0]!.jardins_otf.pop(); }, 'cultures sur jardin entier : 1'],
    ['vanne sans jardin hors verger', (z) => { z.vannes[0]!.jardins_otf = []; }, 'verger seulement'],
    ['verger sans kc', (z) => { z.vannes[1]!.kc_fixe = null; }, 'a besoin de « kc_fixe »'],
    ["planche d'exception inconnue", (z) => { z.vannes[0]!.exceptions![0]!.planche = '9'; }, 'planche « 9 » introuvable'],
    ['exception sans jardin', (z) => { delete (z.vannes[0]!.exceptions![0] as { jardin?: string }).jardin; }, '« jardin » doit nommer'],
    ['intensité à 0', (z) => { z.systemes.aspersion = 0; }, 'plus grand que 0'],
    ['k_abri hors bornes', (z) => { z.coefficients.k_abri = 0.5; }, 'entre 0.6 et 1'],
    ['faute de frappe', (z) => { (z.vannes[0] as Record<string, unknown>).sytseme = 'x'; }, 'mot inconnu « sytseme »'],
  ])('%s', (_nom, changer, attendu) => {
    expect(erreursApres(changer)).toContain(attendu);
  });

  it("un jardin déclaré sans vanne n'est plus orphelin", () => {
    expect(erreursApres((z) => {
      z.vannes[0]!.jardins_otf.pop();
      z.jardins_sans_vanne = ['Entier'];
    })).toBe('');
  });
});
