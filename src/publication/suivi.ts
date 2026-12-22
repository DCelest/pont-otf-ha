// Ce que le pont laisse dans donnees/ pour être lu sans HA (lot 15, BC) : `dernier-passage.json` et
// `journal.log` (les lignes de la console, tournant). Aucun secret, aucune adresse réseau.
// Une écriture impossible n'arrête jamais un passage.
import { appendFileSync, mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { NomEnv } from './sujets.ts';

export const TAILLE_JOURNAL_MAX = 300 * 1024;
/** journal.log, journal.1.log, journal.2.log. */
export const FICHIERS_JOURNAL = 3;

export type Bilan = {
  /** Instant de l'écriture de ce fichier (ISO, UTC). */
  heure: string;
  environnement: NomEnv;
  etat: 'ok' | 'perime' | 'erreur';
  calcule_le: string | null;
  date_du_kc: string | null;
  derniere_lecture: string | null;
  /** Vrai : au démarrage, plan repris du cache sans appel à OTF (et non : plan périmé republié). */
  plan_du_cache: boolean | null;
  /** `null` : rien n'a été calculé. */
  vannes: number | null;
  /** `null` : envoi pas fait ou interrompu. */
  messages_envoyes: number | null;
  a_traiter: { nombre: number; texte: string[] } | null;
  informations: { nombre: number; texte: string[] } | null;
  nouveaux_essais: { lecture_otf: number; envoi: number };
  /** `sur_23_h` : le compteur de la boucle (donnees/lectures-otf-*.json), `null` s'il est illisible. */
  appels_otf: { ce_passage: number; sur_23_h: number | null };
  erreur: string | null;
};

/** Un secret (ou l'adresse de HA) de .env est-il dans ce texte ? (Un export doit pouvoir sortir de la machine.) */
export const contientSecret = (texte: string, env: Record<string, string | undefined>): boolean =>
  ['OTF_API_TOKEN', 'MQTT_MOT_DE_PASSE', 'HA_JETON', 'MQTT_URL', 'HA_URL'].some((n) => {
    const s = (env[n] ?? '').trim();
    return s.length >= 4 && (texte.includes(s) || texte.includes(JSON.stringify(s).slice(1, -1)));
  });

const SECRETS = ['OTF_API_TOKEN', 'MQTT_MOT_DE_PASSE', 'HA_JETON', 'MQTT_URL', 'HA_URL'];

/** Retire d'un texte les secrets de .env, les adresses du broker et de HA, et toute adresse IP. */
export function masquer(texte: string, env: Record<string, string | undefined>): string {
  const interdits = SECRETS.map((n) => (env[n] ?? '').trim());
  for (const n of ['MQTT_URL', 'HA_URL']) {
    try {
      interdits.push(new URL((env[n] ?? '').trim()).hostname);
    } catch {
      // Pas une adresse : rien de plus à retirer.
    }
  }
  let propre = texte;
  // Les plus longs d'abord (l'adresse entière avant son nom d'hôte) ; 4 caractères au moins, pour ne pas tout abîmer.
  for (const s of interdits.filter((s) => s.length >= 4).sort((a, b) => b.length - a.length)) propre = propre.split(s).join('[masqué]');
  return propre.replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '[masqué]');
}

const heureParis = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'medium' });

export const fichierJournal = (racine: string, numero = 0) => path.join(racine, 'donnees', numero ? `journal.${numero}.log` : 'journal.log');
export const fichierBilan = (racine: string) => path.join(racine, 'donnees', 'dernier-passage.json');

function taille(fichier: string): number {
  try {
    return statSync(fichier).size;
  } catch {
    return 0;
  }
}

/** Ajoute une ligne (déjà masquée), datée à l'heure de Paris. */
export function ecrireJournal(racine: string, ligne: string, maintenant: Date = new Date()): void {
  try {
    const fichier = fichierJournal(racine);
    mkdirSync(path.dirname(fichier), { recursive: true });
    const texte = `${heureParis.format(maintenant)}  ${ligne}\n`;
    const deja = taille(fichier);
    if (deja && deja + Buffer.byteLength(texte) > TAILLE_JOURNAL_MAX) {
      try {
        for (let n = FICHIERS_JOURNAL - 1; n >= 1; n -= 1) {
          const source = fichierJournal(racine, n - 1);
          if (taille(source)) renameSync(source, fichierJournal(racine, n));
        }
      } catch {
        // Un fichier tenu ouvert ailleurs : on continue d'écrire, la rotation se fera plus tard.
      }
    }
    appendFileSync(fichier, texte, 'utf8');
  } catch {
    // donnees/ non modifiable : la console reste.
  }
}

/** Écriture atomique : un lecteur voit l'ancien fichier ou le nouveau, jamais un morceau. Faux si impossible. */
export function ecrireBilan(racine: string, bilan: Bilan): boolean {
  const fichier = fichierBilan(racine);
  try {
    mkdirSync(path.dirname(fichier), { recursive: true });
    writeFileSync(`${fichier}.tmp`, `${JSON.stringify(bilan, null, 2)}\n`, 'utf8');
    renameSync(`${fichier}.tmp`, fichier);
    return true;
  } catch {
    return false;
  }
}
