// Bilan du sol (lot 23, session 6d) : relecture des 7 jours d'avant (météo passée, historique des vannes dans HA),
// journal donnees/bilan/, calcul par vanne avec le moteur commun, capteurs `manque` et `remplissage`.
// Lancé le dimanche avec le plan de 18 h et à chaque appui sur « Recalculer le plan » (jamais chaque nuit), ou à la
// main : `npm run bilan` (`--a-blanc`, en dev `--date=`). N'appelle aucun service de HA, ne commande aucune vanne :
// les seuls appels à HA sont les GET de l'historique (liste blanche, src/sol/historique-ha.ts).
// Lot 27c-bis : le jour du calcul est lu aussi, de minuit à maintenant (jamais écrit dans le journal), et les départs
// viennent des programmes réels de Solem quand HA les montre, sinon de config/solem.yaml.
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import type { ResultatKc, VanneZones, Zones } from '../kc/calcul.ts';
import { aujourdhui, cheminConfig } from '../kc/commande.ts';
import { lireMeteo, lireSourceMeteo, type Meteo, type RequeteMeteo } from '../meteo/client.ts';
import { lireSource } from '../otf/source.ts';
import { capteurProgrammation, type Solem } from '../plan/solem.ts';
import { lireReglagesMqtt, publier } from '../publication/mqtt.ts';
import { ecrireJournal, masquer } from '../publication/suivi.ts';
import { lireEnvironnement, type Environnement } from '../publication/sujets.ts';
import { addDaysToDateKey, isValidDateKey } from '../repris/dates.ts';
import { bornesDuJour } from '../repris/moteur/moteur-hydrique.mjs';
import type { Appel } from '../zones/commandes.ts';
import { lireYaml } from '../zones/commun.ts';
import { intensiteDeCeJour } from '../zones/intensite.ts';
import { arrosagesDesJours, departsReels, ouverteDepuis, type ArrosagesJour } from './arrosages.ts';
import { bilanEnErreur, calculerBilanSol, jeuDuSol, type BilanSol } from './calcul.ts';
import { configPresente } from '../reglages/depot.ts';
import { validerSol } from './config.ts';
import { lireHistorique, lireProgrammes, lireSourceHistorique, type ProgrammesLus, type RequeteHa } from './historique-ha.ts';
import { ajouterAuJournal, fusionner, lireDebutSuivi, lireJour, retenirDebutSuivi, type JourJournal, type Sources, type VanneJournal } from './journal.ts';
import { fichierBilanPublie, messagesBilan } from './messages.ts';

/** Jours relus à chaque calcul : les 7 d'avant le jour du calcul (décision FA, lot 23). */
export const JOURS_RELUS = 7;

/** Ce que le calcul du plan a déjà lu (rien n'est relu deux fois). `meteo` absente : pas encore lue ; `null` : lecture échouée. */
export type EntreesBilan = {
  zones?: Zones;
  kcDuJour?: (date: string) => ResultatKc;
  solem?: Solem | null;
  meteo?: Meteo | null;
  /** Pourquoi le plan OTF ou la config n'ont pas pu être lus. */
  erreur?: string;
  /** Lot 29, rempli par le bilan : les programmes réels de Solem par capteur ; `null` ou absent : pas lus. */
  programmesLus?: Record<string, ProgrammesLus[]> | null;
};

export type DemandeBilan = {
  racine: string;
  env: Record<string, string | undefined>;
  /** Jour du calcul (`AAAA-MM-JJ`, heure de Paris). */
  date: string;
  maintenant: Date;
  entrees: EntreesBilan;
  /** À blanc : rien n'est écrit dans donnees/. */
  aBlanc: boolean;
  /** Tests seulement. */
  fetchHa?: RequeteHa;
  fetchMeteo?: RequeteMeteo;
};

const sourcePluie = (m: Meteo) => (m.source === 'vrai' ? 'open-meteo' : 'faux');

/** Calcule le bilan ; toute erreur donne un bilan « en erreur » (vannes inconnues, l'erreur dite), jamais une exception. */
export async function preparerBilanSol(d: DemandeBilan): Promise<BilanSol> {
  const vannesConnues = d.entrees.zones?.vannes.map((v) => ({ entite: v.entite, type: v.type, ...(v.sol ? { sol: v.sol } : {}) })) ?? [];
  try {
    const environnement = lireEnvironnement(d.env.PONT_ENV);
    const sourceOtf = lireSource(d.env.SOURCE_OTF);
    const sourceMeteo = lireSourceMeteo(d.env.SOURCE_METEO);
    const sourceHa = lireSourceHistorique(d.env.SOURCE_HA_HISTORIQUE);
    if (environnement.nom === 'prod' && (sourceOtf === 'faux' || sourceMeteo === 'faux' || sourceHa === 'faux')) {
      throw new Error('PONT_ENV=prod avec SOURCE_OTF, SOURCE_METEO ou SOURCE_HA_HISTORIQUE à « faux » : bilan refusé (mettre SOURCE_HA_HISTORIQUE=vrai dans .env).');
    }
    const { zones, kcDuJour } = d.entrees;
    if (!zones || !kcDuJour) throw new Error(d.entrees.erreur ?? 'plan OTF ou config/zones.yaml non lus.');
    // Avec le vrai plan, jamais le modèle inventé : config/sol.yaml est obligatoire.
    if (sourceOtf === 'vrai' && !configPresente(d.racine, 'sol', sourceOtf)) throw new Error('config/sol.yaml manque : pas de bilan du sol.');
    const fichierSol = cheminConfig(d.racine, undefined, 'sol', sourceOtf);
    const nomSol = path.relative(d.racine, fichierSol).replaceAll('\\', '/');
    const v = validerSol(lireYaml(fichierSol).toJS());
    if (!v.sol) throw new Error(`${nomSol} a ${v.erreurs.length} erreur(s) : ${v.erreurs.join(' ; ')}`);
    const sol = v.sol;
    const sources: Sources = { otf: sourceOtf, meteo: sourceMeteo, historique: sourceHa };
    const alertes: string[] = [];

    // Début du suivi : config/sol.yaml, sinon la date retenue au premier calcul, sinon aujourd'hui (retenu).
    let debut = sol.debut_suivi ?? lireDebutSuivi(d.racine, sources);
    if (debut === null) {
      debut = d.date;
      if (!d.aBlanc && !retenirDebutSuivi(d.racine, sources, debut)) alertes.push("donnees/ non modifiable : le début du suivi n'est pas retenu.");
    }

    // Les 7 jours d'avant.
    const relus: string[] = [];
    for (let i = JOURS_RELUS; i >= 1; i -= 1) relus.push(addDaysToDateKey(d.date, -i));
    let meteo = d.entrees.meteo;
    if (meteo === undefined) {
      meteo = await lireMeteo({ source: sourceMeteo, env: d.env, racine: d.racine, maintenant: d.maintenant, ...(d.fetchMeteo ? { fetchImpl: d.fetchMeteo } : {}) }).catch(() => null);
    }
    if (meteo === null) alertes.push('Météo non lue : ET0 et pluie des jours relus inconnues (ou gardées d’une relecture d’avant).');
    // Lot 27c-bis : le jour du calcul aussi, jusqu'à maintenant (rien de plus si ce jour n'est pas commencé : date de dev).
    const jourMeme = bornesDuJour(d.date);
    const finLecture = Math.min(Math.max(d.maintenant.getTime(), jourMeme.debut), jourMeme.fin);
    const luAujourdhui = finLecture > jourMeme.debut;
    const demande = {
      source: sourceHa, env: d.env, racine: d.racine, debut: new Date(bornesDuJour(relus[0]!).debut), fin: new Date(finLecture),
      ...(d.fetchHa ? { fetchImpl: d.fetchHa } : {}),
    };
    const historique = await lireHistorique({ ...demande, entites: zones.vannes.map((x) => x.entite) });
    if (historique.message) alertes.push(historique.message);
    // Les programmes réels de Solem. Vannes pas lues (jeton, réseau) : ne pas appeler une seconde fois.
    const programmesSuivis = d.entrees.solem?.programmes ?? [];
    const capteurs = [...new Set(programmesSuivis.flatMap((p) => capteurProgrammation(p) ?? []))];
    const programmesLus = historique.statut === 'lu' && capteurs.length ? await lireProgrammes({ ...demande, entites: capteurs }) : null;
    d.entrees.programmesLus = programmesLus;
    const reelsDe = (p: Solem['programmes'][number], jour: string) => departsReels(programmesLus?.[capteurProgrammation(p) ?? ''], p.programme, jour);
    if (sourceHa === 'vrai' && historique.statut === 'lu') {
      const jours = luAujourdhui ? [...relus, d.date] : relus;
      const partiels = programmesSuivis.filter((p) => jours.some((j) => reelsDe(p, j) === null));
      if (partiels.length) {
        alertes.push(`Pour information : départs réels de Solem pas lus dans HA pour tous les jours (${partiels.map((p) => `${capteurProgrammation(p) ?? p.interrupteur} « ${p.programme} »`).join(', ')}) ; ces jours-là, les départs de config/solem.yaml servent.`);
      }
    }

    // Kc de chaque jour relu (plan OTF gardé) ; un jour qui échoue : Kc inconnus ce jour-là.
    const kc = new Map<string, ResultatKc | null>();
    for (const jour of luAujourdhui ? [...relus, d.date] : relus) {
      try {
        kc.set(jour, kcDuJour(jour));
      } catch {
        kc.set(jour, null);
        alertes.push(`Kc du ${jour} non calculé : jour inconnu pour toutes les vannes.`);
      }
    }
    const programme = (entite: string) => d.entrees.solem?.programmes.find((p) => p.stations.some((s) => s.vanne === entite)) ?? null;
    const systemeDuJour = (entite: string, defaut: string, jour: string) => kc.get(jour)?.vannes.find((x) => x.entite === entite)?.systeme ?? defaut;
    const intensiteDe = (vz: VanneZones, jour: string) => intensiteDeCeJour(vz, kc.get(jour)?.vannes.find((x) => x.entite === vz.entite), zones.systemes);
    const arrosages = new Map<string, Record<string, ArrosagesJour>>();
    for (const vz of zones.vannes) {
      const p = programme(vz.entite);
      arrosages.set(vz.entite, arrosagesDesJours({
        etats: historique.vannes[vz.entite], nonLu: historique.statut === 'lu' ? null : (historique.message ?? 'historique de HA non lu'), jours: luAujourdhui ? [...relus, d.date] : relus, finLecture,
        ouvertureMaxMin: p?.ouverture_max_min ?? sol.ouverture_max_min, indisponibleMaxMin: sol.indisponible_max_min, departs: p && !p.departs_absents ? p.departs : null, reels: (jour) => (p ? reelsDe(p, jour) : null),
        intensite: (jour) => intensiteDe(vz, jour),
      }));
    }
    const lu_le = d.maintenant.toISOString();
    const nouveaux = relus.map((jour): JourJournal => {
      const m = meteo?.jours[jour];
      const vannes: Record<string, VanneJournal> = {};
      for (const vz of zones.vannes) {
        const vj = kc.get(jour)?.vannes.find((x) => x.entite === vz.entite);
        const systeme = systemeDuJour(vz.entite, vz.systeme, jour);
        vannes[vz.entite] = {
          type: vz.type, kc: vj?.kc ?? null, k_abri: vj?.kAbri ?? 1, aucune_culture: vj?.aucuneCulture ?? false, systeme,
          intensite_mm_h: intensiteDe(vz, jour), arrosages: arrosages.get(vz.entite)![jour]!,
        };
      }
      return {
        date: jour, lu_le,
        meteo: { et0_mm: m?.et0_mm ?? null, pluie_mm: m?.pluie_mm ?? null, source: meteo ? sourcePluie(meteo) : null },
        historique: { source: historique.source, statut: historique.statut }, vannes,
      };
    });
    let journalJours: JourJournal[];
    if (d.aBlanc) journalJours = nouveaux.map((j) => fusionner(lireJour(d.racine, sources, j.date), j));
    else {
      const r = ajouterAuJournal(d.racine, sources, nouveaux);
      journalJours = r.jours;
      if (!r.ecrits) alertes.push("donnees/ non modifiable : les jours relus ne sont pas gardés dans le journal (ils seront inconnus au prochain calcul).");
    }
    const enMemoire = new Map(journalJours.map((j) => [j.date, j]));
    const bilan = calculerBilanSol({
      date: d.date, calculeLe: d.maintenant, debutSuivi: debut, sol, vannes: vannesConnues,
      journal: (jour) => enMemoire.get(jour) ?? lireJour(d.racine, sources, jour),
      // La part de pluie prévue ne sert qu'à la projection (session 7) ; sans solem.yaml, la valeur de son modèle (Q-C).
      jeu: jeuDuSol(d.entrees.solem?.reglages.part_pluie_prevue ?? 0.5),
      relus: { debut: relus[0]!, fin: relus.at(-1)! },
      historique: { source: historique.source, statut: historique.statut, message: historique.message },
      source_meteo: meteo ? sourcePluie(meteo) : null,
    });
    if (luAujourdhui) {
      for (const v of bilan.vannes) {
        const a = arrosages.get(v.vanne)?.[d.date];
        if (!a) continue;
        const ouvertures = a.ouvertures.flatMap((o) => (o.mm === null ? [] : [{ debut: o.debut, fin: o.fin, mm: o.mm }]));
        const depuis = historique.statut === 'lu' ? ouverteDepuis(historique.vannes[v.vanne], finLecture) : null;
        v.eau_du_jour = { mm: a.connus ? ouvertures.reduce((t, o) => t + o.mm, 0) : null, raison: a.raison, jusqu_a: new Date(finLecture).toISOString(), ouvertures, ...(depuis ? { ouverte_depuis: depuis } : {}) };
      }
    }
    bilan.alertes.unshift(...alertes);
    return bilan;
  } catch (e) {
    // Sans chemin du PC ni secret : le message part aussi dans HA.
    const brut = e instanceof Error ? e.message : 'erreur inconnue';
    const message = masquer(brut.split(d.racine + path.sep).join('').split(d.racine).join(''), d.env);
    return bilanEnErreur(d.date, d.maintenant, message, vannesConnues);
  }
}

const mm = (v: number | null) => (v === null ? 'inconnu' : `${Math.round(v * 10) / 10} mm`);

/** Les lignes du journal : une synthèse, et le détail par vanne si demandé. */
export function lignesBilan(b: BilanSol, detail: boolean): string[] {
  if (b.erreur) return [`Bilan du sol non calculé : ${b.erreur}`];
  const connus = b.vannes.filter((v) => v.manque_mm !== null).length;
  const lignes = [`Bilan du sol (relu du ${b.relus?.debut ?? '?'} au ${b.relus?.fin ?? '?'}, suivi depuis le ${b.debut_suivi}) : ${connus} vanne(s) sur ${b.vannes.length} avec un manque connu ; historique de HA ${b.historique?.statut ?? '?'}.`];
  if (detail) {
    for (const v of b.vannes) {
      if (v.erreur) lignes.push(`  ${v.vanne} : erreur (${v.erreur})`);
      else if (v.manque_mm === null) lignes.push(`  ${v.vanne} : manque inconnu${v.raison_inconnu ? ` (${v.raison_inconnu.texte}${v.raison_inconnu.date ? ` le ${v.raison_inconnu.date}` : ''}${v.raison_inconnu.detail ? `, ${v.raison_inconnu.detail}` : ''})` : ''}`);
      else lignes.push(`  ${v.vanne} : manque ${mm(v.manque_mm)} au soir du ${v.soir_du}, remplissage ${Math.round(v.remplissage_pct ?? 0)} % (RU ${mm(v.ru_mm)}, ${v.ru_source ?? 'source inconnue'} ; RAW ${mm(v.raw_mm)}) ; 7 j : ETM ${mm(v.etm_7j_mm)}, pluie ${mm(v.pluie_7j_mm)}, arrosage ${mm(v.arrosage_7j_mm)}${v.eau_du_jour ? ` ; aujourd'hui : arrosage ${mm(v.eau_du_jour.mm)}${v.eau_du_jour.raison ? ` (${v.eau_du_jour.raison})` : ''}` : ''}`);
    }
  }
  for (const a of b.alertes) lignes.push(`Alerte (bilan) : ${a}`);
  return lignes;
}

/** Retient le dernier bilan publié (republication après un redémarrage de HA). Faux si donnees/ refuse. */
export function retenirBilanPublie(racine: string, env: Environnement, b: BilanSol): boolean {
  const fichier = fichierBilanPublie(racine, env);
  try {
    mkdirSync(path.dirname(fichier), { recursive: true });
    writeFileSync(`${fichier}.tmp`, `${JSON.stringify(b, null, 1)}\n`, 'utf8');
    renameSync(`${fichier}.tmp`, fichier);
    return true;
  } catch {
    return false;
  }
}

export type OptionsBilan = { delaiMs?: number; fetchHa?: RequeteHa; fetchMeteo?: RequeteMeteo; maintenant?: Date };

/**
 * `npm run bilan` : un bilan à la main (à blanc : rien d'écrit ni d'envoyé). Lit le plan OTF et la config comme
 * `npm run plan` (le plan de la semaine est calculé pour réutiliser ses lectures, mais il n'est ni publié ni écrit).
 * Code 1 si le bilan est en erreur.
 */
export async function commandeBilan(appel: Appel, options: OptionsBilan = {}): Promise<number> {
  const { values } = parseArgs({ args: appel.args, options: { 'a-blanc': { type: 'boolean' }, date: { type: 'string' } } });
  const aBlanc = values['a-blanc'] ?? false;
  const ecrire = (ligne: string) => {
    const propre = masquer(ligne, appel.env);
    appel.ecrire(propre);
    if (!aBlanc) ecrireJournal(appel.racine, propre);
  };
  const environnement = lireEnvironnement(appel.env.PONT_ENV);
  if (values.date !== undefined) {
    if (!isValidDateKey(values.date)) throw new Error('Date invalide : écrire --date=AAAA-MM-JJ, par exemple --date=2027-06-13.');
    if (environnement.nom !== 'dev' || lireSourceMeteo(appel.env.SOURCE_METEO) !== 'faux' || lireSourceHistorique(appel.env.SOURCE_HA_HISTORIQUE) !== 'faux') {
      throw new Error("--date ne sert qu'en dev avec SOURCE_METEO=faux et SOURCE_HA_HISTORIQUE=faux.");
    }
  }
  const reglages = aBlanc ? null : lireReglagesMqtt(appel.env);
  const maintenant = options.maintenant ?? new Date();
  // Import ici : le plan importe ce module (pas de cycle au chargement).
  const { preparerPlanDetail } = await import('../plan/commande.ts');
  const { lu } = await preparerPlanDetail({
    racine: appel.racine, env: appel.env, type: 'dimanche', lecture: 'charger', maintenant,
    ...(values.date !== undefined ? { date: values.date } : {}), ...(options.fetchMeteo ? { fetchMeteo: options.fetchMeteo } : {}),
  });
  const bilan = await preparerBilanSol({
    racine: appel.racine, env: appel.env, date: values.date ?? aujourdhui(maintenant), maintenant, entrees: lu, aBlanc,
    ...(options.fetchHa ? { fetchHa: options.fetchHa } : {}), ...(options.fetchMeteo ? { fetchMeteo: options.fetchMeteo } : {}),
  });
  for (const l of lignesBilan(bilan, true)) ecrire(l);
  if (!reglages) {
    ecrire("À blanc : rien n'a été envoyé ni écrit dans donnees/.");
    return bilan.erreur ? 1 : 0;
  }
  if (bilan.erreur === null && !retenirBilanPublie(appel.racine, environnement, bilan)) ecrire("donnees/ non modifiable : le dernier bilan publié n'est pas retenu.");
  const messages = messagesBilan(environnement, bilan);
  await publier(reglages, environnement, messages, options.delaiMs);
  ecrire(`Bilan envoyé : ${messages.discovery.length} messages de discovery, ${messages.etats.length} états.`);
  return bilan.erreur ? 1 : 0;
}
