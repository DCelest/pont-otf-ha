// Commande `npm run kc -- AAAA-MM-JJ` : affiche le Kc de chaque vanne ce jour-là. Lit seulement, ne publie rien.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { chargerPlan } from '../otf/charger.ts';
import { isValidDateKey } from '../repris/dates.ts';
import { ErreurZones, estObjet, jardinsDuPlan, lireYaml } from '../zones/commun.ts';
import type { Appel } from '../zones/commandes.ts';
import { validerZones } from '../zones/valider.ts';
import { calculerKc, type VanneJour, type Zones } from './calcul.ts';
import { lireEspeces } from './especes.ts';

/** Aujourd'hui à la ferme (heure de Paris), `AAAA-MM-JJ`. */
export function aujourdhui(maintenant = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(maintenant);
}

/**
 * Fichier de config : l'option, sinon le vrai fichier (plan réel seulement), sinon le modèle suivi.
 * Avec le faux plan, toujours le modèle : le vrai fichier décrit la vraie ferme.
 */
export function cheminConfig(racine: string, option: string | undefined, nom: string, source: 'faux' | 'vrai'): string {
  if (option) return path.resolve(racine, option);
  const vrai = path.join(racine, 'config', `${nom}.yaml`);
  if (source === 'vrai' && existsSync(vrai)) return vrai;
  return path.join(racine, 'config', `${nom}.exemple.yaml`);
}

const nombre = (v: number | null, chiffres = 3) => (v === null ? 'inconnu' : String(Math.round(v * 10 ** chiffres) / 10 ** chiffres));
const pourcent = (v: number | null) => (v === null ? 'inconnue' : `${Math.round(v * 100)} %`);

function ligneVanne(v: VanneJour): string {
  const morceaux = [`Kc ${nombre(v.kc)}`];
  if (v.kc === null && v.kcSurfaceConnue !== null) {
    morceaux.push(`(surface connue : ${nombre(v.kcSurfaceConnue)}, part inconnue ${pourcent(v.partInconnue)})`);
  }
  if (v.type !== 'verger') morceaux.push(`part cultivée ${pourcent(v.partCultivee)}`);
  morceaux.push(`culture principale ${v.culturePrincipale ?? 'aucune'}`);
  if (v.type === 'serre') morceaux.push(`K_abri ${v.kAbri} (à part, pour l'ETM)`);
  return `${v.entite} (${v.type}) : ${morceaux.join(' · ')}`;
}

export async function commandeKc(appel: Appel): Promise<number> {
  const { values, positionals } = parseArgs({
    args: appel.args,
    allowPositionals: true,
    options: { zones: { type: 'string' }, especes: { type: 'string' }, relire: { type: 'boolean' }, detail: { type: 'boolean' } },
  });
  const date = positionals[0] ?? aujourdhui();
  if (!isValidDateKey(date)) throw new ErreurZones(`Date invalide « ${date} » : écrire AAAA-MM-JJ, par exemple 2027-06-15.`);

  const { plan, source, depuisCache } = await chargerPlan(appel.env, appel.racine, { relire: values.relire ?? false });
  const fichierZones = cheminConfig(appel.racine, values.zones, 'zones', source);
  const fichierEspeces = cheminConfig(appel.racine, values.especes, 'especes', source);
  const nom = (f: string) => path.relative(appel.racine, f).replaceAll('\\', '/');
  appel.ecrire(`Source : ${source}. Saison : ${plan.saison}. Plan ${depuisCache ? 'du cache, ' : ''}lu le ${plan.lueLe}.`);
  appel.ecrire(`Zones : ${nom(fichierZones)}. Espèces : ${nom(fichierEspeces)}.`);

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

  const r = calculerKc(plan, zones as Zones, especes, date);
  appel.ecrire('');
  appel.ecrire(`Kc du ${r.date} :`);
  for (const v of r.vannes) {
    appel.ecrire(`  ${ligneVanne(v)}`);
    if (!values.detail) continue;
    for (const p of v.planches.filter((x) => x.cultures.length > 0)) {
      const ou = p.planche === null ? `${p.jardin} (jardin entier)` : `${p.jardin}, planche ${p.planche}`;
      const cultures = p.cultures.map((c) => `${c.espece} ${c.stade ? `« ${c.stade} » ` : ''}Kc ${nombre(c.kc)}`).join(' + ');
      appel.ecrire(`      ${ou} (${p.surfaceM2 ?? '?'} m²) : ${cultures} → Kc ${nombre(p.kc)}`);
    }
  }
  appel.ecrire('');
  appel.ecrire(`Signalements : ${r.signalements.length}`);
  for (const s of r.signalements) appel.ecrire(`  - ${s}`);
  return 0;
}
