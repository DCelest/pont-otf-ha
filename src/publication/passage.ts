// Un passage du pont : lire OTF, calculer le Kc du jour, préparer les messages. N'envoie rien lui-même.
// Si OTF ne répond pas, le dernier plan lu (donnees/) est republié et marqué `perime`.
import path from 'node:path';
import { calculerKc, type ResultatKc, type Zones } from '../kc/calcul.ts';
import { aujourdhui, cheminConfig } from '../kc/commande.ts';
import { lireEspeces, type Especes } from '../kc/especes.ts';
import { lireMethodes } from '../kc/methodes.ts';
import type { RequeteFetch } from '../otf/client.ts';
import { ErreurOtf } from '../otf/erreurs.ts';
import { lireCache, lireEtRanger, type PlanOtf } from '../otf/lecture.ts';
import { creerClient, lireSource, type Source } from '../otf/source.ts';
import { estObjet, jardinsDuPlan, lireYaml } from '../zones/commun.ts';
import { validerZones } from '../zones/valider.ts';
import { construireAlertes } from './alertes.ts';
import { discoveryCommune, discoveryVanne, etatAlertes, etatPont, etatVanne, nomVanne, type EtatPont, type Message } from './messages.ts';
import type { Environnement } from './sujets.ts';

/** Ce qui survit d'un passage à l'autre dans la boucle : après un 401, plus aucun essai. */
export type Memoire = { jetonRefuse: boolean };

export type DemandePassage = {
  racine: string;
  env: Record<string, string | undefined>;
  environnement: Environnement;
  memoire: Memoire;
  maintenant?: Date;
  /** Jour du Kc (`AAAA-MM-JJ`), pour un essai en dev ; par défaut le jour à la ferme. */
  date?: string;
  /** Pour les tests : remplace la lecture OTF. */
  fetchImpl?: RequeteFetch;
};

export type Passage = { discovery: Message[]; etats: Message[]; etat: EtatPont; resultat: ResultatKc | null };

const MESSAGE_401 = 'Jeton OTF refusé (401) : aucun nouvel essai. Recréer la clé OTF, puis relancer le pont.';

type Lecture = { plan: PlanOtf | null; frais: boolean; message: string | null };

async function lire(d: DemandePassage, source: Source, saison: number): Promise<Lecture> {
  const fichier = path.join(d.racine, 'donnees', `plan-otf-${source}.json`);
  let message: string;
  if (d.memoire.jetonRefuse) message = MESSAGE_401;
  else {
    try {
      const client = creerClient(source, d.env, d.racine, d.fetchImpl);
      return { plan: await lireEtRanger(client, saison, fichier), frais: true, message: null };
    } catch (e) {
      if (e instanceof ErreurOtf && e.code === 'jeton-refuse') {
        d.memoire.jetonRefuse = true;
        message = MESSAGE_401;
      } else message = `Lecture OTF échouée : ${e instanceof ErreurOtf ? e.message : 'erreur inattendue'}`;
    }
  }
  const cache = lireCache(fichier);
  return { plan: cache && cache.saison === saison ? cache : null, frais: false, message };
}

export async function preparerPassage(d: DemandePassage): Promise<Passage> {
  const instant = d.maintenant ?? new Date();
  const date = d.date ?? aujourdhui(instant);
  const env = d.environnement;
  const discovery = discoveryCommune(env);
  const etat: EtatPont = { etat: 'erreur', derniere_lecture: null, calcule_le: instant.toISOString(), date_du_kc: date, saison: null, source: null, message: null };
  const messages: string[] = [];
  let plan: PlanOtf | undefined;
  let zones: Zones | undefined;
  let especes: Especes | undefined;
  let resultat: ResultatKc | null = null;

  try {
    const source = lireSource(d.env.SOURCE_OTF);
    etat.source = source;
    const saison = Number(d.env.OTF_SAISON || '2027');
    if (!Number.isInteger(saison)) throw new Error('OTF_SAISON doit être une année, par exemple 2027.');
    etat.saison = saison;

    const lecture = await lire(d, source, saison);
    etat.message = lecture.message;
    if (lecture.message) messages.push(lecture.message);
    if (lecture.plan) {
      plan = lecture.plan;
      etat.derniere_lecture = plan.lueLe;

      const fichier = (n: string) => cheminConfig(d.racine, undefined, n, source);
      const nom = (f: string) => path.relative(d.racine, f).replaceAll('\\', '/');
      const contenu = (n: string) => lireYaml(fichier(n)).toJS() as unknown;
      const brut = contenu('zones');
      const entites = estObjet(brut) && Array.isArray(brut.vannes)
        ? brut.vannes.flatMap((v: unknown) => (estObjet(v) && typeof v.entite === 'string' ? [v.entite] : []))
        : [];
      const bilan = validerZones(brut, { plan: jardinsDuPlan(plan), entitesConnues: entites });
      // Un jardin sans vanne (futur jardin) n'empêche pas de publier : il part dans les alertes.
      const bloquantes = bilan.erreurs.filter((e) => !bilan.orphelins.includes(e));
      if (bloquantes.length) {
        messages.push(...bloquantes.map((e) => `zones.yaml : ${e}`));
        throw new Error(`${nom(fichier('zones'))} a ${bloquantes.length} erreur(s) (voir npm run zones:valider).`);
      }
      zones = brut as Zones;
      const noms = zones.vannes.map((v) => nomVanne(v.entite));
      if (new Set(noms).size !== noms.length) throw new Error('Deux vannes de zones.yaml donneraient le même capteur.');
      especes = lireEspeces(contenu('especes'), nom(fichier('especes')));
      const methodes = lireMethodes(contenu('methodes'), nom(fichier('methodes')), Object.keys(zones.systemes));
      resultat = calculerKc(plan, zones, especes, methodes, date);
      etat.etat = lecture.frais ? 'ok' : 'perime';
    }
  } catch (e) {
    etat.message = e instanceof Error ? e.message : 'erreur inconnue';
    messages.push(etat.message);
    resultat = null;
  }

  const alertes = construireAlertes({
    date,
    messages,
    saison: etat.saison,
    ...(plan ? { plan } : {}),
    ...(zones ? { zones } : {}),
    ...(especes ? { especes } : {}),
    ...(resultat ? { resultat } : {}),
  });
  const etats = etatAlertes(env, alertes);
  for (const v of resultat?.vannes ?? []) {
    discovery.push(...discoveryVanne(env, v.entite));
    etats.push(etatVanne(env, v, date));
  }
  // En dernier : si la connexion coupe au milieu, HA ne reçoit pas un « ok » trompeur.
  etats.push(etatPont(env, etat));
  return { discovery, etats, etat, resultat };
}
