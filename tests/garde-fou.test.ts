// Garde-fou : échoue si un fichier suivi par git (ou neuf et non ignoré) contient un motif interdit
// (adresse réseau privée, chemin de compte Windows, adresse mail, mot privé)
// ou si un fichier privé est suivi (prive/, .env, config/zones.yaml, donnees/, journaux/).
// Les motifs d'ici sont des expressions, sans aucune valeur réelle. Les mots privés
// (noms, machines) sont lus dans prive/mots-interdits.txt, un par ligne, hors git ;
// sans ce fichier (clone public), ce contrôle-là est simplement absent.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const racine = join(import.meta.dirname, '..');

function fichiersSuivis(): string[] | null {
  try {
    const sortie = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: racine, encoding: 'utf8' });
    return sortie.split('\0').filter(Boolean);
  } catch {
    return null; // pas de dépôt git (archive) : test sauté
  }
}

const motifs: Array<{ nom: string; re: RegExp; sauf?: string }> = [
  // Auteurs repris : pseudo seulement ; NOTICE recopie les lignes de licence mot pour mot.
  { nom: 'prénom d\'auteur repris (1)', re: /fran[cç]ois/i, sauf: 'NOTICE' },
  { nom: 'prénom d\'auteur repris (2)', re: /nicola[s]/i, sauf: 'NOTICE' },
  { nom: 'IP privée 192.168.x.x', re: /\b192\.168\.\d{1,3}\.\d{1,3}\b/ },
  { nom: 'IP privée 10.x.x.x', re: /\b10\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/ },
  // Sauf l'adresse du Supervisor, la même dans toutes les installations de Home Assistant (documentation publique, « ingress »).
  { nom: 'IP privée 172.16 à 31', re: /\b(?!172\.30\.32\.2\b)172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}\b/ },
  { nom: 'IP Tailscale 100.64 à 127', re: /\b100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}\b/ },
  { nom: 'chemin de compte Windows', re: /[A-Za-z]:\\Users\\/i },
  { nom: 'adresse mail (hors noreply GitHub)', re: /\b[\w.+-]+@(?!users\.noreply\.github\.com)[\w-]+(\.[\w-]+)+\b/ },
];

const fichierMots = join(racine, 'prive', 'mots-interdits.txt');
if (existsSync(fichierMots)) {
  readFileSync(fichierMots, 'utf8')
    .split(/\r?\n/)
    .map((mot) => mot.trim())
    .filter(Boolean)
    .forEach((mot, i) => {
      const echappe = mot.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      motifs.push({ nom: `mot privé n° ${i + 1}`, re: new RegExp(`(?<![\\p{L}\\p{N}])${echappe}(?![\\p{L}\\p{N}])`, 'iu') });
    });
}

const cheminsInterdits = [/^prive\//, /^\.env$/, /^config\/zones(\.brouillon(-\d+)?)?\.yaml$/, /^config\/(especes|methodes|solem|sol)\.yaml$/, /^donnees\//, /^journaux\//, /^vendor\//, /^node_modules\//];

const fichiers = fichiersSuivis();

describe.skipIf(fichiers === null)('garde-fou : rien de privé dans les fichiers suivis', () => {
  it('aucun fichier privé n\'est suivi', () => {
    const fautifs = (fichiers ?? []).filter((f) => cheminsInterdits.some((re) => re.test(f)));
    expect(fautifs).toEqual([]);
  });

  it('aucun motif interdit dans les fichiers suivis', () => {
    const trouvailles: string[] = [];
    for (const f of fichiers ?? []) {
      if (f === 'package-lock.json') continue;
      let texte: string;
      try {
        texte = readFileSync(join(racine, f), 'utf8');
      } catch {
        continue; // fichier supprimé non encore enregistré
      }
      if (texte.includes('\0')) continue; // binaire
      texte.split(/\r?\n/).forEach((ligne, i) => {
        for (const m of motifs) if (m.sauf !== f && m.re.test(ligne)) trouvailles.push(`${f}:${i + 1} (${m.nom})`);
      });
    }
    expect(trouvailles).toEqual([]); // fichier:ligne seulement, jamais la valeur
  });
});
