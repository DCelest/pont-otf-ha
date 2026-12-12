// Rattachement des espèces OTF aux cultures de référence (config/especes.yaml, SPEC § 5).
import { CULTURES_REFERENCE, type CultureReference } from '../repris/cultures-reference.ts';
import { ErreurZones, estObjet } from '../zones/commun.ts';
import { CULTURES_PROJET } from './cultures-projet.ts';

export type Rattachement =
  | { kind: 'reference'; culture: CultureReference; analogie: boolean }
  | { kind: 'engrais_vert' };

export type Especes = {
  /** Kc d'un engrais vert : coefficient de ferme à confirmer ; `null` = inconnu. */
  kcEngraisVert: number | null;
  /** Nombre de jours après semis où l'engrais vert est arrosé ; ensuite la planche sort du calcul. `null` = inconnu. */
  joursEngraisVert: number | null;
  parNom: Map<string, Rattachement>;
};

/** Lit le contenu YAML déjà analysé ; une erreur arrête le calcul (message en français). */
export function lireEspeces(contenu: unknown, fichier: string): Especes {
  if (!estObjet(contenu)) throw new ErreurZones(`${fichier} : fichier vide ou illisible.`);
  for (const cle of Object.keys(contenu)) {
    if (cle !== 'kc_engrais_vert' && cle !== 'jours_engrais_vert' && cle !== 'especes') throw new ErreurZones(`${fichier} : mot inconnu « ${cle} ».`);
  }
  const kc = contenu.kc_engrais_vert ?? null;
  if (kc !== null && (typeof kc !== 'number' || !(kc >= 0 && kc <= 1.3))) {
    throw new ErreurZones(`${fichier} : kc_engrais_vert doit être un nombre entre 0 et 1.3, ou null si inconnu.`);
  }
  const jours = contenu.jours_engrais_vert ?? null;
  if (jours !== null && (typeof jours !== 'number' || !Number.isInteger(jours) || jours < 1)) {
    throw new ErreurZones(`${fichier} : jours_engrais_vert doit être un nombre entier de jours (1 ou plus), ou null si inconnu.`);
  }
  const parNom = new Map<string, Rattachement>();
  const especes = contenu.especes ?? {};
  if (!estObjet(especes)) throw new ErreurZones(`${fichier} : « especes » doit être une liste « Nom: référence ».`);
  for (const [nom, valeur] of Object.entries(especes)) {
    if (valeur === 'engrais_vert') {
      parNom.set(nom, { kind: 'engrais_vert' });
      continue;
    }
    const id = estObjet(valeur) ? valeur.reference : valeur;
    const analogie = estObjet(valeur) && valeur.analogie === true;
    const culture = [...CULTURES_REFERENCE, ...CULTURES_PROJET].find((c) => c.id === id);
    if (!culture) throw new ErreurZones(`${fichier} : « ${nom} » renvoie à une culture de référence inconnue (« ${String(id)} »).`);
    parNom.set(nom, { kind: 'reference', culture, analogie });
  }
  return { kcEngraisVert: kc as number | null, joursEngraisVert: jours as number | null, parNom };
}
