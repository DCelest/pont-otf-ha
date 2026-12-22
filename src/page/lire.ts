// Ce que la page montre, relu à chaque demande avec les mêmes contrôles que le plan. N'écrit rien, n'appelle personne.
// Un fichier en erreur n'empêche pas de voir les autres : il est dit dans « À vérifier ».
import path from 'node:path';
import type { Zones } from '../kc/calcul.ts';
import { cheminConfig } from '../kc/commande.ts';
import { lireEspeces, type Especes } from '../kc/especes.ts';
import { idRelation, lireCache } from '../otf/lecture.ts';
import { lireSource } from '../otf/source.ts';
import { lireEnvironnement } from '../publication/sujets.ts';
import { alerteOrigine, configPresente, dossierActif, versions, type NomConfig } from '../reglages/depot.ts';
import { appliquerReglages, lireMemoire } from '../reglages/memoire.ts';
import { validerSol } from '../sol/config.ts';
import { estObjet, jardinsDuPlan, lireYaml } from '../zones/commun.ts';
import { validerZones } from '../zones/valider.ts';
import type { Lecture } from './ecrans.ts';

export function lireReglages(racine: string, env: Record<string, string | undefined>): Lecture {
  const source = lireSource(env.SOURCE_OTF);
  const { nom } = lireEnvironnement(env.PONT_ENV);
  const l: Lecture = { source, saison: env.OTF_SAISON?.trim() || null, ou: 'config', aVerifier: [], interdictions: null, zones: null, solem: null, effectifs: [], sol: null, especes: null, sansReference: null, versions: [], planLu: false, copie: null };
  /** Sans chemin de la machine. */
  const essayer = <T>(quoi: string, f: () => T): T | null => {
    try {
      return f();
    } catch (x) {
      l.aVerifier.push(`${quoi} : ${(x instanceof Error ? x.message : 'erreur inconnue').split(racine + path.sep).join('').split(racine).join('')}`);
      return null;
    }
  };
  // Réglages de la ferme absents : jamais le modèle inventé à leur place.
  const lire = (n: NomConfig) => {
    if (source === 'vrai' && !configPresente(racine, n, source)) throw new Error(`${n}.yaml de la ferme manque.`);
    return lireTout(n);
  };
  const lireTout = (n: NomConfig) => lireYaml(cheminConfig(racine, undefined, n, source)).toJS() as unknown;
  const depot = essayer('Réglages', () => dossierActif(racine, source) !== null);
  // Rangement abîmé : ne rien montrer plutôt que config/, qui ne sert plus.
  if (depot === null) return l;
  l.ou = depot ? 'donnees' : 'config';
  if (depot) l.versions = versions(racine);
  if (env.PAGE_COPIE === 'oui' && source === 'vrai') l.copie = l.versions.findLast((v) => v.qui === 'import')?.le.slice(0, 10) ?? 'aucune';
  const origine = alerteOrigine(racine, source);
  if (origine) l.aVerifier.push(origine);

  const plan = lireCache(path.join(racine, 'donnees', `plan-otf-${source}.json`));
  l.planLu = plan !== null;
  const zones = essayer('Vannes', () => {
    const z = lire('zones');
    if (!estObjet(z) || !Array.isArray(z.vannes) || !estObjet(z.systemes) || !z.vannes.every((v) => estObjet(v) && typeof v.entite === 'string' && typeof v.systeme === 'string' && Array.isArray(v.jardins_otf))) throw new Error('zones.yaml : forme inconnue.');
    if (plan) l.aVerifier.push(...validerZones(z, { plan: jardinsDuPlan(plan), entitesConnues: z.vannes.map((v) => (v as { entite: string }).entite) }).erreurs.map((x) => `Vannes : ${x}`));
    return z as unknown as Zones;
  });
  if (zones) {
    const a = essayer('Programmes', () => appliquerReglages(lireMemoire(racine, nom, depot), lire('solem'), zones, depot));
    if (a) {
      l.aVerifier.push(...a.erreurs.map((x) => `Programmes : ${x}`), ...a.alertes, ...a.avertissements.map((x) => `Programmes : ${x}`));
      // Programmes ou réglages de HA pas lisibles : les zones ne disent pas ce qui sert vraiment, elles ne sont pas montrées.
      if (a.solem) Object.assign(l, { zones: a.zones, solem: a.solem, effectifs: a.effectifs, interdictions: a.interdictions });
    }
    for (const s of new Set(zones.vannes.map((v) => v.systeme))) if (typeof zones.systemes[s] !== 'number') l.aVerifier.push(`Débit inconnu pour « ${s} » : pas de durée proposée.`);
  }
  l.sol = essayer('Sol', () => {
    const v = validerSol(lire('sol'));
    if (!v.sol) throw new Error(v.erreurs.join(' ; '));
    return v.sol;
  });
  l.especes = essayer<Especes>('Cultures', () => lireEspeces(lire('especes'), 'especes.yaml'));
  if (plan && l.especes) {
    const connues = l.especes.parNom;
    l.sansReference = essayer('Cultures du plan', () => especesDuPlan(plan).filter((n) => !connues.has(n)));
    if (l.sansReference?.length) l.aVerifier.push(`${l.sansReference.length} culture(s) sans Kc : voir « Cultures ».`);
  }
  return l;
}

/** Les noms d'espèces cultivées dans le plan gardé. */
function especesDuPlan(plan: NonNullable<ReturnType<typeof lireCache>>): string[] {
  const parId = new Map(plan.plantes.map((p) => [idRelation(p.id), p.name]));
  const noms = new Set<string>();
  for (const s of plan.series as unknown[]) {
    if (!estObjet(s) || !Array.isArray(s.cultivations)) continue;
    for (const c of s.cultivations as unknown[]) {
      const p = estObjet(c) ? parId.get(idRelation(c.plant)) : undefined;
      // Une espèce qu'on ne sait pas nommer : la liste serait fausse, elle n'est pas donnée.
      if (typeof p !== 'string') throw new Error("espèce sans nom dans le plan gardé, liste des cultures sans Kc pas faite.");
      noms.add(p);
    }
  }
  return [...noms].sort((a, b) => a.localeCompare(b, 'fr'));
}
