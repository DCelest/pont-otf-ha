// Commande `npm run kc -- AAAA-MM-JJ` : affiche le Kc de chaque vanne ce jour-là. Lit seulement, ne publie rien.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { chargerPlan } from '../otf/charger.ts';
import { dossierActif } from '../reglages/depot.ts';
import { isValidDateKey } from '../repris/dates.ts';
import { ErreurZones, estObjet, jardinsDuPlan, lireYaml } from '../zones/commun.ts';
import type { Appel } from '../zones/commandes.ts';
import { validerZones } from '../zones/valider.ts';
import { saisonAVerifier } from '../publication/alertes.ts';
import { calculerKc, type VanneJour, type Zones } from './calcul.ts';
import { lireEspeces } from './especes.ts';
import { semisLisible } from './semis.ts';
import { lireMethodes } from './methodes.ts';

/** Aujourd'hui à la ferme (heure de Paris), `AAAA-MM-JJ`. */
export function aujourdhui(maintenant = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(maintenant);
}

/**
 * Fichier de config : l'option, sinon la version en cours de donnees/config/ (migration faite, session 9a), sinon le vrai
 * fichier (plan réel seulement), sinon le modèle suivi.
 * Avec le faux plan, toujours le modèle : le vrai fichier décrit la vraie ferme.
 */
export function cheminConfig(racine: string, option: string | undefined, nom: string, source: 'faux' | 'vrai'): string {
  if (option) return path.resolve(racine, option);
  const depot = dossierActif(racine, source);
  // Fichier absent de donnees/config/ : la lecture échoue et le dit, jamais config/ à sa place.
  if (depot) return path.join(depot, `${nom}.yaml`);
  const vrai = path.join(racine, 'config', `${nom}.yaml`);
  if (source === 'vrai' && existsSync(vrai)) return vrai;
  return path.join(racine, 'config', `${nom}.exemple.yaml`);
}

const nombre = (v: number | null, chiffres = 3) => (v === null ? 'inconnu' : String(Math.round(v * 10 ** chiffres) / 10 ** chiffres));
const pourcent = (v: number | null) => (v === null ? 'inconnue' : `${Math.round(v * 100)} %`);

function ligneVanne(v: VanneJour): string {
  const morceaux = [v.aucuneCulture ? 'aucune culture à arroser' : `Kc ${nombre(v.kc)}`];
  if (v.kc === null && v.kcSurfaceConnue !== null) {
    morceaux.push(`(surface connue : ${nombre(v.kcSurfaceConnue)}, part inconnue ${pourcent(v.partInconnue)})`);
  }
  if (v.type !== 'verger') morceaux.push(`part cultivée ${pourcent(v.partCultivee)}`);
  morceaux.push(`culture principale ${v.culturePrincipale ?? 'aucune'}`);
  const max = v.cultureKcMax;
  if (v.type !== 'verger' && max) morceaux.push(`Kc le plus haut ${max.culture} ${nombre(max.kc)} (${max.surfaceM2 ?? '?'} m²)`);
  const ev = v.engraisVertHorsCalcul;
  if (ev.planches > 0) morceaux.push(`engrais vert hors calcul : ${ev.planches} planche(s), ${ev.surfaceM2 ?? '?'} m²`);
  const autres = Object.keys(v.systemes).filter((s) => s !== v.systeme);
  morceaux.push(`système ${v.systeme}${autres.length ? ` (aussi : ${autres.map((s) => `${s} ${v.systemes[s]} m²`).join(', ')})` : ''}${v.enReprise ? ', en reprise' : ''}${v.semisDirect ? `, ${semisLisible(v.semisDirect)}` : ''}`);
  if (v.type === 'serre') morceaux.push(`K_abri ${v.kAbri} (à part, pour l'ETM)`);
  return `${v.entite} (${v.type}) : ${morceaux.join(' · ')}`;
}

export async function commandeKc(appel: Appel): Promise<number> {
  const { values, positionals } = parseArgs({
    args: appel.args,
    allowPositionals: true,
    options: { zones: { type: 'string' }, especes: { type: 'string' }, methodes: { type: 'string' }, relire: { type: 'boolean' }, detail: { type: 'boolean' } },
  });
  const date = positionals[0] ?? aujourdhui();
  if (!isValidDateKey(date)) throw new ErreurZones(`Date invalide « ${date} » : écrire AAAA-MM-JJ, par exemple 2027-06-15.`);

  const { plan, source, depuisCache } = await chargerPlan(appel.env, appel.racine, { relire: values.relire ?? false });
  const fichierZones = cheminConfig(appel.racine, values.zones, 'zones', source);
  const fichierEspeces = cheminConfig(appel.racine, values.especes, 'especes', source);
  const fichierMethodes = cheminConfig(appel.racine, values.methodes, 'methodes', source);
  const nom = (f: string) => path.relative(appel.racine, f).replaceAll('\\', '/');
  appel.ecrire(`Source : ${source}. Saison : ${plan.saison}. Plan ${depuisCache ? 'du cache, ' : ''}lu le ${plan.lueLe}.`);
  appel.ecrire(`Zones : ${nom(fichierZones)}. Espèces : ${nom(fichierEspeces)}. Méthodes : ${nom(fichierMethodes)}.`);

  const zones = lireYaml(fichierZones).toJS() as unknown;
  const entites = estObjet(zones) && Array.isArray(zones.vannes)
    ? zones.vannes.flatMap((v: unknown) => (estObjet(v) && typeof v.entite === 'string' ? [v.entite] : []))
    : [];
  const { erreurs } = validerZones(zones, { plan: jardinsDuPlan(plan), entitesConnues: entites });
  if (erreurs.length) {
    for (const e of erreurs) appel.ecrire(`Erreur : ${e}`);
    appel.ecrire(`Calcul impossible : ${nom(fichierZones)} a ${erreurs.length} erreur(s) (voir npm run zones:valider).`);
    return 1;
  }
  const especes = lireEspeces(lireYaml(fichierEspeces).toJS(), nom(fichierEspeces));

  const z = zones as Zones;
  const methodes = lireMethodes(lireYaml(fichierMethodes).toJS(), nom(fichierMethodes), Object.keys(z.systemes));
  const r = calculerKc(plan, z, especes, methodes, date);
  appel.ecrire('');
  appel.ecrire(`Kc du ${r.date} :`);
  for (const v of r.vannes) {
    appel.ecrire(`  ${ligneVanne(v)}`);
    if (!values.detail) continue;
    for (const p of v.planches.filter((x) => x.cultures.length > 0)) {
      const ou = p.planche === null ? `${p.jardin} (jardin entier)` : `${p.jardin}, planche ${p.planche}`;
      const cultures = p.cultures.map((c) => `${c.espece} ${c.stade ? `« ${c.stade} » ` : ''}Kc ${nombre(c.kc)}`).join(' + ');
      const paillage = p.paillage === null ? '' : ` × paillage ${p.paillage} (${p.facteurPaillage === null ? 'facteur inconnu, aucune réduction' : p.facteurPaillage})`;
      appel.ecrire(`      ${ou} (${p.surfaceM2 ?? '?'} m²) : ${cultures}${paillage} → Kc ${nombre(p.kc)} ; ${p.systeme} (${p.origineSysteme})`);
    }
  }
  appel.ecrire('');
  const saison = saisonAVerifier(plan.saison, date);
  const aTraiter = saison ? [saison, ...r.aTraiter] : r.aTraiter;
  appel.ecrire(`À traiter : ${aTraiter.length}`);
  for (const s of aTraiter) appel.ecrire(`  - ${s}`);
  appel.ecrire('Pour information :');
  for (const s of r.informations) appel.ecrire(`  - ${s}`);
  return 0;
}
