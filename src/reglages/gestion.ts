// La vie des réglages dans la boucle : recevoir un message de HA, le contrôler, le garder, republier. Rien d'autre :
// un réglage ne lance aucun calcul, n'envoie rien à Solem et n'appelle aucun service de HA.
// Au plus une écriture par seconde : les messages arrivés entre-temps sont traités ensemble (automatisation en boucle).
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { cheminConfig } from '../kc/commande.ts';
import type { Zones } from '../kc/calcul.ts';
import { lireSource, type Source } from '../otf/source.ts';
import type { Message } from '../publication/messages.ts';
import { sujetDiscoveryReglage, sujetReglage, sujetReglageSet, type Environnement } from '../publication/sujets.ts';
import { estObjet, lireYaml } from '../zones/commun.ts';
import { appliquerReglages, ecrireMemoire, lireMemoire, memoireVide, mettreDeCote, recevoir, ReglagesAbimes, type Application, type Memoire } from './memoire.ts';
import type { Definition, Genre } from './definitions.ts';
import { discoveryReglage, discoveryReglages, discoveryRevenir, etatReglage, ID_REVENIR, listeReglages, messageReglages, type EtatReglages } from './messages.ts';

export const ECART_ECRITURE_MS = 1000;

export type Gestion = {
  /** Tout republier : discovery, valeurs, capteur. */
  messages(): Message[];
  /** Un message MQTT ; ignoré s'il est retenu ou d'un autre sujet. */
  recu(sujet: string, charge: string, retenu: boolean): void;
  /** La connexion est prête : les changements suivants partent par là. */
  brancher(publier: (m: Message[]) => void): void;
  /** Après un passage ou un calcul : la config a pu changer. */
  actualiser(): void;
  fermer(): void;
};

type Contexte = { racine: string; env: Record<string, string | undefined>; environnement: Environnement; maintenant: () => Date; ecrire: (l: string) => void; ecartMs?: number };
type Lu = { memoire: Memoire | null; application: Application | null; base: { solem: Record<string, unknown>; zones: Zones } | null; erreur: string | null };

const fichierPublies = (c: Pick<Contexte, 'racine' | 'environnement'>) => path.join(c.racine, 'donnees', `reglages-publies-${c.environnement.nom}.json`);

/** La config et les réglages, relus à chaque fois : un contrôle porte toujours sur le fichier d'aujourd'hui. */
function lire(c: Pick<Contexte, 'racine' | 'env' | 'environnement'>): Lu {
  let memoire: Memoire | null = null;
  let erreur: string | null = null;
  try {
    memoire = lireMemoire(c.racine, c.environnement.nom);
  } catch (e) {
    if (!(e instanceof ReglagesAbimes)) throw e;
    erreur = e.message;
  }
  try {
    const source = lireSource(c.env.SOURCE_OTF);
    const solem = lireYaml(cheminConfig(c.racine, undefined, 'solem', source)).toJS() as unknown;
    const zones = lireYaml(cheminConfig(c.racine, undefined, 'zones', source)).toJS() as unknown;
    if (!estObjet(solem) || !estObjet(zones) || !Array.isArray(zones.vannes) || !zones.vannes.every((v) => estObjet(v) && typeof v.entite === 'string')) throw new Error('forme inconnue');
    const base = { solem, zones: zones as unknown as Zones };
    const application = appliquerReglages(memoire ?? memoireVide(), solem, base.zones);
    if (!application.definitions.length && application.erreurs.length) erreur ??= 'config/solem.yaml a des erreurs : aucun réglage possible depuis Home Assistant (voir le plan).';
    return { memoire, application, base, erreur };
  } catch {
    return { memoire, application: null, base: null, erreur: erreur ?? 'config/solem.yaml ou config/zones.yaml illisible : aucun réglage possible depuis Home Assistant.' };
  }
}

/**
 * Les zones avec les réglages de HA par-dessus, pour le passage de 02 h 30 (mêmes systèmes et mêmes Kc que le plan). Réglages
 * abîmés ou solem.yaml en erreur : les zones du fichier, et `message` le dit ; le plan, lui, est refusé.
 */
export function zonesReglees(c: Pick<Contexte, 'racine' | 'environnement'>, source: Source, zones: Zones): { zones: Zones; message: string | null } {
  try {
    const memoire = lireMemoire(c.racine, c.environnement.nom);
    if (!Object.keys(memoire.valeurs).length) return { zones, message: null };
    const a = appliquerReglages(memoire, lireYaml(cheminConfig(c.racine, undefined, 'solem', source)).toJS() as unknown, zones);
    if (a.definitions.length) return { zones: a.zones, message: null };
  } catch {
    // dit ci-dessous
  }
  return { zones, message: 'Réglages faits dans Home Assistant non appliqués au Kc du jour (réglages ou config/solem.yaml illisibles) : ceux des fichiers servent.' };
}

/** Le capteur « Réglages » : ce que le pont interdit maintenant, et ses alertes. */
function capteur(env: Environnement, lu: Lu, refus: EtatReglages['dernier_refus']): Message {
  const liste = lu.memoire ? listeReglages(lu.memoire, lu.application?.definitions ?? []) : null;
  return messageReglages(env, {
    nombre: liste?.length ?? null, interdictions: lu.memoire ? (lu.application?.interdictions ?? null) : null, reglages: liste ?? [],
    alertes: [...(lu.erreur ? [lu.erreur] : []), ...(lu.application?.alertes ?? []), ...(lu.erreur ? [] : (lu.application?.erreurs ?? []))], dernier_refus: refus,
  });
}

/**
 * Le même capteur, à envoyer JUSTE AVANT un plan, dans le même envoi : HA compare les deux textes dès que le plan arrive.
 * Sans cela, une heure changée dans le fichier ferait refuser le nouveau plan, à tort.
 */
export function capteurReglages(c: Pick<Contexte, 'racine' | 'env' | 'environnement'>): { discovery: Message; etat: Message } {
  return { discovery: discoveryReglages(c.environnement), etat: capteur(c.environnement, lire(c), null) };
}

export function creerGestion(c: Contexte): Gestion {
  const env = c.environnement;
  const nom = env.nom;
  let publier: ((m: Message[]) => void) | null = null;
  let refus: EtatReglages['dernier_refus'] = null;
  let attente: Array<{ id: string; charge: string }> = [];
  let minuteur: NodeJS.Timeout | null = null;
  let derniere = -Infinity;

  const defsDe = (lu: Lu): Definition[] => lu.application?.definitions ?? [];
  const etats = (lu: Lu): Message[] => {
    const defs = defsDe(lu);
    // Réglages abîmés : HA garde ce qu'il montrait, l'alerte dit pourquoi.
    const valeurs = lu.memoire ? defs.map((d) => etatReglage(env, lu.memoire!, defs, d)) : [];
    return [...valeurs, capteur(env, lu, refus)];
  };

  /** Les entités d'avant qui n'existent plus sont retirées de HA. Config illisible : on ne retire rien. */
  const retirees = (lu: Lu): Message[] => {
    if (!lu.application || (lu.application.erreurs.length && !lu.application.definitions.length)) return [];
    const maintenant = defsDe(lu).map((d) => ({ genre: d.genre, id: d.id }));
    let avant: Array<{ genre: Genre; id: string }> = [];
    try {
      avant = (JSON.parse(readFileSync(fichierPublies(c), 'utf8')) as typeof avant).filter((x) => /^[a-z0-9_]+$/.test(x.id) && ['time', 'switch', 'number', 'select'].includes(x.genre));
    } catch {
      // Jamais publié, ou liste perdue : rien à retirer.
    }
    if (JSON.stringify(avant) !== JSON.stringify(maintenant)) {
      try {
        mkdirSync(path.dirname(fichierPublies(c)), { recursive: true });
        writeFileSync(`${fichierPublies(c)}.tmp`, JSON.stringify(maintenant), 'utf8');
        renameSync(`${fichierPublies(c)}.tmp`, fichierPublies(c));
      } catch {
        c.ecrire("donnees/ non modifiable : la liste des réglages publiés n'est pas retenue.");
      }
    }
    return avant.filter((x) => !maintenant.some((y) => y.id === x.id)).flatMap((x) => [sujetDiscoveryReglage(env, x.genre, x.id), sujetReglage(env, x.id)].map((sujet) => ({ sujet, charge: '', retain: true })));
  };
  const tout = (lu: Lu): Message[] => [...retirees(lu), ...defsDe(lu).map((d) => discoveryReglage(env, d)), discoveryRevenir(env), discoveryReglages(env), ...etats(lu)];

  function traiter(): void {
    minuteur = null;
    derniere = Date.now();
    const messages = attente;
    attente = [];
    const maintenant = c.maintenant();
    const refuser = (reglage: string, raison: string) => {
      refus = { le: maintenant.toISOString(), reglage, raison };
      c.ecrire(`Réglage refusé, ${reglage} : ${raison}. L'ancienne valeur reste.`);
    };
    let lu = lire(c);
    let retour = false;
    for (const m of messages) {
      if (m.id === ID_REVENIR) {
        try {
          mettreDeCote(c.racine, nom, maintenant);
          refus = null;
          retour = true;
          c.ecrire('« Revenir au fichier » : les réglages faits dans Home Assistant ne comptent plus (copie gardée dans donnees/).');
        } catch {
          refuser('Revenir au fichier', "donnees/ n'est pas modifiable");
        }
        lu = lire(c);
        continue;
      }
      const defs = defsDe(lu);
      const d = defs.find((x) => x.id === m.id);
      if (!d) {
        // Jamais publié par le pont : pas à lui. Publié, mais config en erreur : dit.
        if (lu.erreur) refuser(m.id, lu.erreur);
        continue;
      }
      if (!lu.memoire || !lu.base) {
        refuser(d.nom, lu.erreur ?? 'réglages illisibles');
        continue;
      }
      const r = recevoir(lu.memoire, defs, lu.base, d, m.charge, maintenant);
      if (r.refus !== null) {
        refuser(d.nom, r.refus);
        continue;
      }
      try {
        ecrireMemoire(c.racine, nom, r.memoire);
      } catch {
        refuser(d.nom, "donnees/ n'est pas modifiable, le réglage serait perdu");
        continue;
      }
      refus = null;
      lu = lire(c);
      c.ecrire(`Réglage reçu de Home Assistant : ${d.nom} = ${m.charge.trim()}${r.incomplet ? ' (incomplet : les derniers réglages complets servent)' : ''}. Il compte au prochain calcul.`);
    }
    publier?.(retour ? tout(lu) : etats(lu));
  }

  return {
    messages: () => tout(lire(c)),
    recu(sujet, charge, retenu) {
      if (retenu) return;
      const id = new RegExp(`^${env.racine}/reglage/([a-z0-9_]+)/set$`).exec(sujet)?.[1];
      if (!id || sujet !== sujetReglageSet(env, id) || (id === ID_REVENIR && charge !== 'PRESS')) return;
      // Le dernier message d'un même réglage remplace ceux qui attendent : une seule écriture par réglage.
      attente = [...attente.filter((x) => x.id !== id), { id, charge }];
      minuteur ??= setTimeout(traiter, Math.max(0, derniere + (c.ecartMs ?? ECART_ECRITURE_MS) - Date.now()));
    },
    brancher(p) { publier = p; },
    actualiser() { publier?.(tout(lire(c))); },
    fermer() {
      if (minuteur) {
        clearTimeout(minuteur);
        traiter();
      }
      publier = null;
    },
  };
}
