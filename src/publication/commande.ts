// `npm start` (un passage ; en dev `-- --date=2027-06-15`), `npm run surveiller` (boucle quotidienne), `npm run ha:retirer` (dev seulement).
// Publie des capteurs, rien d'autre : aucune commande d'arrosage.
import { parseArgs } from 'node:util';
import { cheminConfig } from '../kc/commande.ts';
import { lireSource } from '../otf/source.ts';
import { isValidDateKey } from '../repris/dates.ts';
import type { Appel } from '../zones/commandes.ts';
import { estObjet, lireYaml } from '../zones/commun.ts';
import { surveiller } from './boucle.ts';
import { discoveryCommune, discoveryVanne } from './messages.ts';
import { lireReglagesMqtt, publier, retirer } from './mqtt.ts';
import { preparerPassage, type Memoire } from './passage.ts';
import { lireEnvironnement } from './sujets.ts';

export type OptionsEnvoi = { delaiMs?: number };

async function unPassage(appel: Appel, memoire: Memoire, aBlanc: boolean, options: OptionsEnvoi, date?: string): Promise<number> {
  const environnement = lireEnvironnement(appel.env.PONT_ENV);
  if (environnement.nom === 'prod' && lireSource(appel.env.SOURCE_OTF) === 'faux') {
    throw new Error('PONT_ENV=prod avec SOURCE_OTF=faux : des données inventées partiraient en prod. Refusé.');
  }
  // Réglages lus avant OTF : un .env incomplet ne doit pas coûter d'appels à OTF.
  const reglages = aBlanc ? null : lireReglagesMqtt(appel.env);
  const p = await preparerPassage({ racine: appel.racine, env: appel.env, environnement, memoire, ...(date ? { date } : {}) });
  appel.ecrire(`${new Date().toISOString()} · ${environnement.appareil} · état ${p.etat.etat} · Kc du ${p.etat.date_du_kc} · ${p.resultat?.vannes.length ?? 0} vannes`);
  if (p.etat.message) appel.ecrire(p.etat.message);
  if (!reglages) {
    for (const m of [...p.discovery, ...p.etats]) appel.ecrire(`  ${m.sujet}${m.retain ? ' (retenu)' : ''} ${m.charge}`);
    appel.ecrire("À blanc : rien n'a été envoyé.");
  } else {
    await publier(reglages, environnement, p, options.delaiMs);
    appel.ecrire(`Envoyé : ${p.discovery.length} messages de discovery, ${p.etats.length} états.`);
  }
  return p.etat.etat === 'erreur' ? 1 : 0;
}

export async function commandePont(appel: Appel, options: OptionsEnvoi = {}): Promise<number> {
  const { values } = parseArgs({ args: appel.args, options: { 'a-blanc': { type: 'boolean' }, surveiller: { type: 'boolean' }, date: { type: 'string' } } });
  const memoire: Memoire = { jetonRefuse: false };
  const aBlanc = values['a-blanc'] ?? false;
  const { date } = values;
  if (date !== undefined) {
    // Essai en dev seulement : en prod et dans la boucle, le Kc est toujours celui du jour.
    if (lireEnvironnement(appel.env.PONT_ENV).nom !== 'dev' || values.surveiller) throw new Error('--date ne sert que pour un passage unique en dev.');
    if (!isValidDateKey(date)) throw new Error('Date invalide : écrire --date=AAAA-MM-JJ, par exemple --date=2027-06-15.');
  }
  if (!values.surveiller) return unPassage(appel, memoire, aBlanc, options, date);
  // Une faute dans .env s'affiche tout de suite, pas chaque nuit.
  lireEnvironnement(appel.env.PONT_ENV);
  if (!aBlanc) lireReglagesMqtt(appel.env);
  await surveiller(() => unPassage(appel, memoire, aBlanc, options), appel.ecrire);
  return 0;
}

export async function commandeRetirer(appel: Appel, attenteMs?: number): Promise<number> {
  const environnement = lireEnvironnement(appel.env.PONT_ENV);
  if (environnement.nom !== 'dev') {
    appel.ecrire('Refusé : cette commande ne retire que les entités de développement (PONT_ENV=dev).');
    return 1;
  }
  const reglages = lireReglagesMqtt(appel.env);
  // Les capteurs attendus d'après zones.yaml, en plus de ceux que le broker a gardés.
  let entites: string[] = [];
  try {
    const source = lireSource(appel.env.SOURCE_OTF);
    const zones = lireYaml(cheminConfig(appel.racine, undefined, 'zones', source)).toJS() as unknown;
    if (estObjet(zones) && Array.isArray(zones.vannes)) {
      entites = zones.vannes.flatMap((v: unknown) => (estObjet(v) && typeof v.entite === 'string' ? [v.entite] : []));
    }
  } catch {
    appel.ecrire('config/zones.yaml illisible : seuls les capteurs gardés par le broker sont retirés.');
  }
  const connus = [...discoveryCommune(environnement), ...entites.flatMap((e) => discoveryVanne(environnement, e))].map((m) => m.sujet);
  const faits = await retirer(reglages, environnement, connus, attenteMs);
  appel.ecrire(`${environnement.appareil} : ${faits.length} sujets vidés (capteurs retirés de Home Assistant).`);
  return 0;
}
