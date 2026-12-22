// Plage interdite (restriction d'eau ; lot 29, docs/PROPOSITION-8.md § 3) : la même tous les jours, pour tout ce que le
// pont propose, de jour et de nuit. Fonctions pures. La chaîne n'est jamais coupée ni déplacée : elle est refusée, et
// l'heure de début qui irait est dite. Rien ici n'arrête Solem : un programme déjà en place continue, et c'est dit.
//
// Minutes comptées depuis minuit, au-delà de 1440 pour le lendemain (comme nuit.ts). Toucher le bord est permis : une
// chaîne qui finit à 10:00 ne touche pas la plage 10:00 → 18:00.
import type { ProgrammesLus } from '../sol/historique-ha.ts';
import { heure, minutes } from './enchainement.ts';
import { capteurProgrammation, type Solem } from './solem.ts';

const JOUR = 24 * 60;
/** `a` plus tôt que `de` : la plage passe minuit. */
export type Plage = { de: string; a: string };

/** La plage en vigueur ; `null` : aucune, ou pas active. */
export function plageActive(solem: Solem): Plage | null {
  const p = solem.enchainement?.plage_interdite;
  return p?.active && p.de !== null && p.a !== null ? { de: p.de, a: p.a } : null;
}

export const plageLisible = (p: Plage) => `${p.de} → ${p.a}`;

/** Minutes de [debut ; fin] dans la plage, qui revient chaque jour. */
export function minutesDansPlage(p: Plage | null, debut: number, fin: number): number {
  if (!p) return 0;
  const de = minutes(p.de);
  const a = minutes(p.a) > de ? minutes(p.a) : minutes(p.a) + JOUR;
  let total = 0;
  for (let k = -1; k * JOUR + de < fin; k += 1) total += Math.max(0, Math.min(fin, a + k * JOUR) - Math.max(debut, de + k * JOUR));
  return total;
}

/**
 * L'heure de début qui irait pour une chaîne de `duree` minutes : la plus proche avant `debut`, la plus proche après.
 * Début entre `min` et minuit, fin au plus à `max`. Donnée pour l'alerte : le pont ne déplace rien tout seul.
 */
export function debutQuiIrait(p: Plage | null, debut: number, duree: number, min: number, max: number): string {
  const convient = (d: number) => d + duree <= max && minutesDansPlage(p, d, d + duree) === 0;
  let avant: number | null = null;
  let apres: number | null = null;
  for (let d = min; d < JOUR; d += 1) {
    if (!convient(d)) continue;
    if (d <= debut) avant = d;
    else apres ??= d;
  }
  const choix = [...(avant === null ? [] : [`à ${heure(avant)} au plus tard`]), ...(apres === null ? [] : [`à ${heure(apres)} au plus tôt`])];
  return choix.length ? `Pour ${duree} min : début ${choix.join(', ou ')}` : `Aucune heure de début ne convient pour ${duree} min`;
}

/**
 * « Solem arrose encore dans la plage interdite » : d'après les derniers programmes de Solem lus dans HA (tous ceux du
 * programmateur, même inconnus de solem.yaml). `lus` absent, ou un capteur pas lu : c'est dit, avec les heures
 * déclarées dans solem.yaml à la place. Jamais « rien à signaler » sans avoir lu.
 */
export function alertesPlage(solem: Solem, lus: Record<string, ProgrammesLus[]> | null): string[] {
  const plage = plageActive(solem);
  if (!plage) return [];
  const touche = (h: string, duree: number | null) => minutesDansPlage(plage, minutes(h), minutes(h) + Math.max(1, duree ?? 1)) > 0;
  const alertes: string[] = [];
  const dedans: string[] = [];
  const pasLus = new Set<string>();
  const sansDuree: string[] = [];
  const nom = (interrupteur: string, programme: string) => `${interrupteur} « ${programme} »`;
  for (const interrupteur of new Set(solem.programmes.map((p) => p.interrupteur))) {
    const connus = solem.programmes.filter((p) => p.interrupteur === interrupteur);
    const capteur = connus.map(capteurProgrammation).find((c) => c !== null) ?? null;
    const dernier = capteur ? lus?.[capteur]?.at(-1) : undefined;
    // Un programme connu introuvable dans la lecture (illisible) : pas lu non plus.
    if (!dernier || connus.some((p) => !dernier.programmes.some((x) => x.nom === p.programme))) pasLus.add(interrupteur);
    for (const p of dernier?.programmes ?? []) {
      if (!p.actif || (p.type === 'weekly' && !p.jours.length) || p.duree_min === 0) continue;
      const heures = p.heures.filter((h) => touche(h, p.duree_min));
      if (heures.length) dedans.push(`${nom(interrupteur, p.nom)} à ${heures.join(', ')}`);
      else if (p.heures.length && p.duree_min === null) sansDuree.push(nom(interrupteur, p.nom));
    }
    if (!dernier) for (const p of connus) {
      const heures = p.departs.heures.filter((h) => touche(h, null));
      if (heures.length) dedans.push(`${nom(interrupteur, p.programme)} à ${heures.join(', ')} (d'après config/solem.yaml)`);
    }
  }
  if (dedans.length) alertes.push(`Solem arrose encore dans la plage interdite (${plageLisible(plage)}) : ${dedans.join(' ; ')}. Le réglage du pont ne l'arrête pas : valider un plan qui la respecte, ou changer ces heures dans l'appli Solem.`);
  if (pasLus.size) alertes.push(`Plage interdite (${plageLisible(plage)}) : programmes de Solem pas tous lus dans Home Assistant (${[...pasLus].join(', ')}). Vérifier dans l'appli Solem qu'aucun n'arrose dedans.`);
  if (sansDuree.length) alertes.push(`Plage interdite (${plageLisible(plage)}) : durée inconnue dans Home Assistant pour ${sansDuree.join(', ')}. Vérifier que l'arrosage finit avant la plage.`);
  return alertes;
}
