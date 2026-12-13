// `npm start` (un passage ; en dev `-- --date=2027-06-15`), `npm run surveiller` (boucle quotidienne), `npm run ha:retirer` (dev seulement).
// Publie des capteurs, rien d'autre : aucune commande d'arrosage.
import { parseArgs } from 'node:util';
import { cheminConfig } from '../kc/commande.ts';
import type { RequeteFetch } from '../otf/client.ts';
import { lireSource } from '../otf/source.ts';
import { isValidDateKey } from '../repris/dates.ts';
import type { Appel } from '../zones/commandes.ts';
import { estObjet, lireYaml } from '../zones/commun.ts';
import { ECART_MIN_MS, finDeNuit, prochainPassage, surveiller, type HorlogeBoucle } from './boucle.ts';
import { discoveryCommune, discoveryVanne } from './messages.ts';
import { lireReglagesMqtt, publier, retirer } from './mqtt.ts';
import { ecrireVannesPubliees, fichierVannes, lireVannesPubliees } from './memoire-vannes.ts';
import { preparerPassage, type Memoire, type Passage } from './passage.ts';
import { lireEnvironnement, type Environnement } from './sujets.ts';

export type OptionsEnvoi = {
  delaiMs?: number;
  /** Pour les tests : l'horloge et l'arrêt de la boucle. */
  horloge?: HorlogeBoucle;
  continuer?: () => boolean;
  /** Pour les tests : remplace la lecture OTF de la boucle. */
  fetchImpl?: RequeteFetch;
};

/** Essais de lecture OTF d'un passage de la boucle : le premier et deux nouveaux. */
export const ESSAIS_LECTURE = 3;
export const PAUSE_LECTURE_MS = 30 * 60_000;
/** Broker injoignable en prod : nouvel envoi toutes les 15 min, pendant 90 min (02 h 30 → 04 h 00) au moins, et jusqu'à 04 h 00. */
export const PAUSE_ENVOI_MS = 15 * 60_000;
export const DUREE_ENVOI_MS = 90 * 60_000;

const horlogeSysteme: HorlogeBoucle = { maintenant: () => Date.now(), dormir: (ms) => new Promise((r) => setTimeout(r, ms)) };

function verifierReglages(appel: Appel, aBlanc: boolean) {
  const environnement = lireEnvironnement(appel.env.PONT_ENV);
  if (environnement.nom === 'prod' && lireSource(appel.env.SOURCE_OTF) === 'faux') {
    throw new Error('PONT_ENV=prod avec SOURCE_OTF=faux : des données inventées partiraient en prod. Refusé.');
  }
  // Réglages lus avant OTF : un .env incomplet ne doit pas coûter d'appels à OTF.
  return { environnement, reglages: aBlanc ? null : lireReglagesMqtt(appel.env) };
}

function journal(appel: Appel, environnement: Environnement, p: Passage): void {
  appel.ecrire(`${new Date().toISOString()} · ${environnement.appareil} · état ${p.etat.etat} · Kc du ${p.etat.date_du_kc} · ${p.resultat?.vannes.length ?? 0} vannes`);
  if (p.depuisCache) appel.ecrire(`Plan du cache (lu le ${p.etat.derniere_lecture}, moins de 20 h) : OTF n'est pas relu au démarrage.`);
  if (p.etat.message) appel.ecrire(p.etat.message);
  if (p.vannes.retirees.length) appel.ecrire(`Vannes absentes de zones.yaml, capteurs retirés : ${p.vannes.retirees.join(', ')}.`);
}

type Reglages = ReturnType<typeof lireReglagesMqtt> | null;

async function envoyer(appel: Appel, environnement: Environnement, reglages: Reglages, p: Passage, options: OptionsEnvoi): Promise<void> {
  if (!reglages) {
    for (const m of [...p.discovery, ...p.etats]) appel.ecrire(`  ${m.sujet}${m.retain ? ' (retenu)' : ''} ${m.charge}`);
    appel.ecrire("À blanc : rien n'a été envoyé.");
    return;
  }
  const fichier = fichierVannes(appel.racine, environnement);
  const { actuelles } = p.vannes;
  // Avant l'envoi : anciennes et nouvelles, pour qu'un envoi interrompu n'oublie rien. Après : les actuelles.
  const retenir = (vannes: string[]) => {
    if (!actuelles.length) return;
    try {
      ecrireVannesPubliees(fichier, vannes);
    } catch {
      appel.ecrire("donnees/ non modifiable : la liste des vannes publiées n'est pas retenue.");
    }
  };
  retenir([...lireVannesPubliees(fichier), ...actuelles]);
  await publier(reglages, environnement, p, options.delaiMs);
  retenir(actuelles);
  appel.ecrire(`Envoyé : ${p.discovery.filter((m) => m.charge).length} messages de discovery, ${p.etats.length} états.`);
}

async function unPassage(appel: Appel, memoire: Memoire, aBlanc: boolean, options: OptionsEnvoi, date?: string): Promise<number> {
  const { environnement, reglages } = verifierReglages(appel, aBlanc);
  const p = await preparerPassage({ racine: appel.racine, env: appel.env, environnement, memoire, ...(date ? { date } : {}) });
  journal(appel, environnement, p);
  await envoyer(appel, environnement, reglages, p, options);
  return p.etat.etat === 'erreur' ? 1 : 0;
}

/**
 * Un passage de la boucle : jusqu'à deux nouveaux essais de lecture OTF, puis, en prod, de nouveaux envois
 * si le broker ne répond pas, sans relire OTF.
 */
async function passageDeBoucle(appel: Appel, memoire: Memoire, aBlanc: boolean, options: OptionsEnvoi, demarrage: boolean): Promise<void> {
  const horloge = options.horloge ?? horlogeSysteme;
  const { environnement, reglages } = verifierReglages(appel, aBlanc);
  const debut = horloge.maintenant();
  // Démarrage avant 02 h 30 : ses envois s'arrêtent avant, pour ne pas faire sauter la lecture de la nuit, qui
  // insistera elle-même jusqu'à 04 h 00. Sinon : 90 min au moins, et jusqu'à 04 h 00.
  const nuit = prochainPassage(new Date(debut + ECART_MIN_MS)).getTime();
  const finEnvois = nuit < finDeNuit(new Date(debut)).getTime() ? nuit - ECART_MIN_MS : Math.max(debut + DUREE_ENVOI_MS, finDeNuit(new Date(debut)).getTime());
  let p: Passage;
  for (let numero = 1; ; numero += 1) {
    p = await preparerPassage({
      racine: appel.racine,
      env: appel.env,
      environnement,
      memoire,
      maintenant: new Date(horloge.maintenant()),
      reutiliserCache: demarrage && numero === 1,
      essai: { numero, max: ESSAIS_LECTURE },
      limiterLectures: true,
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    });
    journal(appel, environnement, p);
    if (!p.reessayer) break;
    // En attendant, HA montre où on en est ; un échec d'envoi sera repris à la fin.
    try {
      if (reglages) await envoyer(appel, environnement, reglages, p, options);
    } catch (e) {
      appel.ecrire(e instanceof Error ? e.message : 'envoi impossible');
    }
    appel.ecrire(`Nouvel essai de lecture OTF dans 30 minutes (essai ${numero + 1} sur ${ESSAIS_LECTURE}).`);
    await horloge.dormir(PAUSE_LECTURE_MS);
  }
  for (;;) {
    try {
      await envoyer(appel, environnement, reglages, p, options);
      return;
    } catch (e) {
      if (environnement.nom !== 'prod' || horloge.maintenant() + PAUSE_ENVOI_MS > finEnvois) {
        appel.ecrire("Envoi abandonné jusqu'au prochain passage.");
        throw e;
      }
      appel.ecrire(`${e instanceof Error ? e.message : 'envoi impossible'} Nouvel envoi dans 15 minutes (OTF n'est pas relu).`);
      await horloge.dormir(PAUSE_ENVOI_MS);
    }
  }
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
  let demarrage = true;
  await surveiller(
    () => {
      const premier = demarrage;
      demarrage = false;
      return passageDeBoucle(appel, memoire, aBlanc, options, premier);
    },
    appel.ecrire,
    options.horloge,
    options.continuer,
  );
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
