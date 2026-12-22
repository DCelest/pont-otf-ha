// L'application Home Assistant d'essai (session 9b) : la page « Réglages » SEULE. Ni MQTT, ni OTF, ni météo, ni jeton : le pont
// reste dans son conteneur, deux ponts ne peuvent pas se gêner. L'environnement du conteneur n'est pas utilisé.
import { lchownSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync } from 'node:fs';
import path from 'node:path';
import { importer } from '../reglages/migration.ts';
import { estObjet } from '../zones/commun.ts';
import { ouvrirPage } from './serveur.ts';

/** Le formulaire de l'application (/data/options.json). Rien d'autre n'y est lu. */
export function lireOptions(fichier: string): { SOURCE_OTF: 'vrai' | 'faux'; OTF_SAISON: string; PONT_ENV: 'dev'; PAGE_COPIE: 'oui'; PAGE_AUTORISES: string } {
  const o = JSON.parse(readFileSync(fichier, 'utf8')) as unknown;
  if (!estObjet(o) || (o.reglages !== 'exemple' && o.reglages !== 'ferme') || !Number.isInteger(o.saison)) throw new Error("Configuration de l'application illisible : « reglages » et « saison » sont attendus.");
  // Session 9c : qui peut modifier. Absent ou vide : personne.
  const qui: unknown = o.personnes_autorisees ?? [];
  if (!Array.isArray(qui) || !qui.every((x) => typeof x === 'string' && !/[\r\n]/.test(x))) throw new Error("Configuration de l'application illisible : « personnes_autorisees » est une liste de noms d'utilisateur.");
  return { SOURCE_OTF: o.reglages === 'ferme' ? 'vrai' : 'faux', OTF_SAISON: String(o.saison), PONT_ENV: 'dev', PAGE_COPIE: 'oui', PAGE_AUTORISES: qui.join('\n') };
}

/** Un export posé dans le dossier de l'application : importé une fois, puis renommé (jamais effacé). */
export function importerDepose(racine: string, depose: string, env: ReturnType<typeof lireOptions>, maintenant: Date, ecrire: (l: string) => void): void {
  if (!existsSync(depose)) return;
  try {
    const r = importer({ racine, env, environnement: 'dev', source: env.SOURCE_OTF, maintenant }, depose, false);
    ecrire('Export importé.');
    for (const x of r.ecarts) ecrire(`  - ${x}`);
  } catch (x) {
    // Le fichier reste en place : corriger la configuration (« ferme » ou « exemple »), puis redémarrer.
    ecrire(`Import refusé, rien n'est changé : ${x instanceof Error ? x.message : 'erreur inconnue'}`);
    return;
  }
  try {
    renameSync(depose, depose.replace(/\.json$/, `.importe-${maintenant.toISOString().replace(/[:.]/g, '-')}.json`));
  } catch {
    ecrire("Le fichier importé n'a pas pu être renommé : il sera importé de nouveau au prochain démarrage.");
  }
}

if (import.meta.main) {
  const racine = path.join(import.meta.dirname, '..', '..');
  const ecrire = (l: string) => console.log(l);
  try {
    const env = lireOptions('/data/options.json');
    const donnees = '/data/pont';
    mkdirSync(donnees, { recursive: true });
    importerDepose(racine, '/config/a-importer.json', env, new Date(), ecrire);
    // /data/options.json est à root : lu avant. La page, elle, tourne sans droits.
    const [uid, gid] = [1000, 1000];
    for (const f of [donnees, ...(readdirSync(donnees, { recursive: true }) as string[]).map((n) => path.join(donnees, n))]) lchownSync(f, uid, gid);
    process.setgroups!([gid]);
    process.setgid!(gid);
    process.setuid!(uid);
    await ouvrirPage('ha', { racine, env, ecrire });
    ecrire(`Page « Réglages » prête ${env.PAGE_AUTORISES.trim() ? '(modifications permises aux personnes de la liste)' : '(lecture seule : « personnes_autorisees » est vide)'}. Le pont ne tourne pas ici : ni MQTT, ni OTF, ni Solem.`);
    for (const s of ['SIGTERM', 'SIGINT'] as const) process.once(s, () => process.exit(0));
  } catch (x) {
    console.error(`Échec : ${x instanceof Error ? x.message : 'erreur inconnue'}`);
    process.exitCode = 1;
  }
}
