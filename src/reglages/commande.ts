// `npm run reglages -- <mot>` (session 9a) : passer à donnees/config/, voir les versions, revenir, exporter, importer.
// Ne publie rien, n'appelle ni OTF, ni HA, ni la météo.
import path from 'node:path';
import { parseArgs } from 'node:util';
import { lireSource } from '../otf/source.ts';
import { lireEnvironnement } from '../publication/sujets.ts';
import type { Appel } from '../zones/commandes.ts';
import { annuler, ErreurDepot, reprendre, versions } from './depot.ts';
import { exporter, extraire, importer, migrer, quitter, verifierSource, type Lieu, type Prepare } from './migration.ts';

const AIDE = [
  'npm run reglages -- migrer [--a-blanc]            copie config/ dans donnees/config/, qui sert ensuite à sa place',
  'npm run reglages -- versions                      les versions gardées',
  'npm run reglages -- revenir [numéro]              reprend une version (sans numéro : celle d’avant)',
  'npm run reglages -- exporter                      un seul fichier, sans mot de passe',
  'npm run reglages -- importer <fichier> [--a-blanc]',
  'npm run reglages -- extraire <fichier>            les YAML d’un export, pour les remettre dans config/',
  'npm run reglages -- quitter                       revient à config/ (donnees/config/ est mis de côté)',
];
const REDEMARRER = 'Redémarrer le pont pour que Home Assistant montre tout de suite les bonnes valeurs.';

export async function commandeReglages(appel: Appel, maintenant = new Date()): Promise<number> {
  const { values, positionals } = parseArgs({ args: appel.args, allowPositionals: true, options: { 'a-blanc': { type: 'boolean' } } });
  const [mot, argument] = positionals;
  const aBlanc = values['a-blanc'] ?? false;
  if (aBlanc && mot !== 'migrer' && mot !== 'importer') throw new ErreurDepot('--a-blanc ne sert que pour migrer et importer.');
  const l: Lieu = { racine: appel.racine, env: appel.env, environnement: lireEnvironnement(appel.env.PONT_ENV).nom, source: lireSource(appel.env.SOURCE_OTF), maintenant };
  const court = (f: string) => path.relative(appel.racine, f).replaceAll('\\', '/');
  const compteRendu = (p: Prepare, quoi: string) => {
    appel.ecrire(`${quoi} (${l.source} plan, ${l.environnement}).`);
    if (!p.planVerifie) appel.ecrire("Aucun plan OTF gardé dans donnees/ : les noms des jardins n'ont pas été vérifiés.");
    appel.ecrire(`Réglages de Home Assistant posés dans les fichiers : ${p.changes.length}`);
    for (const c of p.changes) appel.ecrire(`  - ${c}`);
    if (Object.keys(p.reste.valeurs).length) appel.ecrire('Des réglages en attente (incomplets) le restent.');
    for (const a of p.alertes) appel.ecrire(`Attention : ${a}`);
  };
  const fichierDonne = () => {
    if (!argument) throw new ErreurDepot(`Donner le fichier : npm run reglages -- ${mot} donnees/exports/reglages-….json`);
    return path.resolve(appel.racine, argument);
  };

  switch (mot) {
    case 'migrer':
      compteRendu(migrer(l, aBlanc), 'Config comparée avant et après : identique');
      appel.ecrire(aBlanc ? "À blanc : rien n'a été changé." : `Fait : donnees/config/ sert maintenant. config/ n'est pas modifié, et n'est plus lu. ${REDEMARRER}`);
      return 0;
    case 'versions': {
      const v = versions(appel.racine);
      if (!v.length) appel.ecrire("La migration n'est pas faite : les réglages sont dans config/.");
      for (const x of v) appel.ecrire(`${x.actuelle ? '→' : ' '} ${x.numero} · ${x.le} · ${x.qui} · ${x.quoi.join(' ; ')}`);
      return 0;
    }
    case 'revenir': {
      verifierSource(l);
      const numero = Number(argument ?? 0);
      if (!Number.isInteger(numero)) throw new ErreurDepot('Donner le numéro de la version (voir « versions »).');
      const { reprise, nouvelle } = argument === undefined ? annuler(appel.racine, maintenant) : { reprise: numero, nouvelle: reprendre(appel.racine, numero, maintenant) };
      appel.ecrire(`Version ${reprise} reprise (devenue la version ${nouvelle.numero}). Rien n'est effacé. ${REDEMARRER}`);
      return 0;
    }
    case 'exporter': {
      const e = exporter(l);
      appel.ecrire(`Export écrit : ${court(e.fichier)} (${e.jours} jour(s) du journal du sol, aucun mot de passe). Le copier ailleurs que sur cette machine.`);
      for (const n of e.illisibles) appel.ecrire(`Attention : donnees/bilan/${n} est illisible, pas exporté.`);
      return 0;
    }
    case 'importer': {
      const p = importer(l, fichierDonne(), aBlanc);
      compteRendu(p, "Export lu et contrôlé");
      appel.ecrire(p.ecarts.length ? "Ce que l'import change par rapport aux réglages en service :" : "L'import ne change aucun réglage.");
      for (const e of p.ecarts) appel.ecrire(`  - ${e}`);
      if (p.bilanDeCote) appel.ecrire(`Journal du sol remplacé ; l'ancien est dans ${p.bilanDeCote}.`);
      appel.ecrire(aBlanc ? "À blanc : rien n'a été changé." : `Importé. ${REDEMARRER}`);
      return 0;
    }
    case 'extraire': {
      const r = extraire(l, fichierDonne());
      appel.ecrire(`Fichiers écrits dans ${court(r.dossier)} : à copier dans config/ pour se passer de donnees/config/.`);
      if (r.enAttente) appel.ecrire('Attention : des réglages en attente (incomplets) ne sont pas dans ces fichiers.');
      return 0;
    }
    case 'quitter': {
      const r = quitter(l);
      appel.ecrire(`config/ sert de nouveau. Ancien rangement gardé dans ${r.misDeCote}.${r.reglagesRendus ? ' Les réglages de Home Assistant d’avant la migration sont revenus.' : ''}`);
      if (r.aRefaire) appel.ecrire(`ATTENTION : ${r.aRefaire}`);
      appel.ecrire(`Attention : les réglages changés depuis la migration ne comptent plus, interdictions d'arroser comprises. ${REDEMARRER}`);
      return 0;
    }
    default:
      for (const a of AIDE) appel.ecrire(a);
      return mot === undefined ? 0 : 1;
  }
}
