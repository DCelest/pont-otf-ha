// Messages MQTT du bilan du sol (lot 23 ; docs/PROPOSITION-6.md § 2.10) : par vanne, `manque` (mm) et
// `remplissage` (%). Fonctions pures : rien n'est envoyé ici. Jamais de sujet de commande. Inconnu → `null`
// (« inconnu » dans HA), jamais 0.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { discovery, nomVanne, type Message } from '../publication/messages.ts';
import { sujetBilanVanne, type Environnement } from '../publication/sujets.ts';
import type { BilanSol, BilanVanne } from './calcul.ts';

/** Le bilan est relu le dimanche (et au bouton) : 8 jours avant « indisponible », un dimanche manqué se voit. */
export const EXPIRE_BILAN_S = 8 * 24 * 3600;

const arrondi = (v: number | null, c = 1) => (v === null ? null : Math.round(v * 10 ** c) / 10 ** c);

export function discoveryBilanVanne(env: Environnement, entite: string): Message[] {
  const v = nomVanne(entite);
  const sujetEtat = sujetBilanVanne(env, v);
  return [
    discovery(env, { objet: `${v}_manque`, nom: `${v} manque d'eau du sol`, sujetEtat, champ: 'manque_mm', icone: 'mdi:water-minus-outline', unite: 'mm', mesure: true, attributs: true, expire: EXPIRE_BILAN_S }),
    discovery(env, { objet: `${v}_remplissage`, nom: `${v} remplissage du sol`, sujetEtat, champ: 'remplissage_pct', icone: 'mdi:water-percent', unite: '%', mesure: true, expire: EXPIRE_BILAN_S }),
  ];
}

function etatBilanVanne(env: Environnement, b: BilanSol, v: BilanVanne): Message {
  const charge = {
    manque_mm: arrondi(v.manque_mm),
    remplissage_pct: arrondi(v.remplissage_pct, 0),
    soir_du: v.soir_du,
    ru_mm: arrondi(v.ru_mm),
    ru_source: v.ru_source ?? null,
    raw_mm: arrondi(v.raw_mm),
    cible_mm: arrondi(v.cible_mm),
    source_pluie: v.source_pluie,
    jours_inconnus: v.jours_inconnus,
    raison_inconnu: v.raison_inconnu ? `${v.raison_inconnu.texte}${v.raison_inconnu.date ? ` le ${v.raison_inconnu.date}` : ''}${v.raison_inconnu.detail ? ` (${v.raison_inconnu.detail})` : ''}` : null,
    hypothese_depart: v.hypothese_depart || null,
    debut_suivi: b.debut_suivi,
    drainage_7j_mm: arrondi(v.drainage_7j_mm),
    eau_perdue_7j_mm: arrondi(v.eau_perdue_7j_mm),
    arrosage_7j_mm: arrondi(v.arrosage_7j_mm),
    pluie_7j_mm: arrondi(v.pluie_7j_mm),
    etm_7j_mm: arrondi(v.etm_7j_mm),
    // Lot 27c-bis : l'eau d'aujourd'hui, de minuit au calcul ; le manque ci-dessus est celui de la veille au soir.
    arrosage_du_jour_mm: arrondi(v.eau_du_jour?.mm ?? null),
    arrosage_du_jour_raison: v.eau_du_jour?.raison ?? null,
    historique_ha: b.historique ? (b.historique.statut === 'lu' ? `lu (${b.historique.source})` : b.historique.message) : null,
    calcule_le: b.calcule_le,
    date_du_calcul: b.date_du_calcul,
    methode: b.methode,
    erreur: v.erreur ?? b.erreur,
  };
  // Retenu : HA le retrouve après un redémarrage (le bilan n'est calculé que le dimanche).
  return { sujet: sujetBilanVanne(env, nomVanne(v.vanne)), charge: JSON.stringify(charge), retain: true };
}

export function messagesBilan(env: Environnement, b: BilanSol): { discovery: Message[]; etats: Message[] } {
  return { discovery: b.vannes.flatMap((v) => discoveryBilanVanne(env, v.vanne)), etats: b.vannes.map((v) => etatBilanVanne(env, b, v)) };
}

/** Le dernier bilan publié, par environnement : republié après un redémarrage de HA ou du pont (lot 21, IB). */
export const fichierBilanPublie = (racine: string, env: Environnement) => path.join(racine, 'donnees', 'bilan', `publie-${env.nom}.json`);

/** Le dernier bilan publié s'il a moins de 8 jours ; sinon rien. `vannes` : celles de zones.yaml (vide : toutes). */
export function messagesBilanPublie(racine: string, env: Environnement, maintenant: Date, vannes: string[] = []): { discovery: Message[]; etats: Message[] } {
  const vide = { discovery: [], etats: [] };
  const fichier = fichierBilanPublie(racine, env);
  if (!existsSync(fichier)) return vide;
  try {
    const b = JSON.parse(readFileSync(fichier, 'utf8')) as BilanSol;
    if (!(maintenant.getTime() - Date.parse(b.calcule_le) < EXPIRE_BILAN_S * 1000) || !Array.isArray(b.vannes)) return vide;
    return messagesBilan(env, { ...b, vannes: b.vannes.filter((v) => !vannes.length || vannes.includes(nomVanne(v.vanne))) });
  } catch {
    return vide;
  }
}
