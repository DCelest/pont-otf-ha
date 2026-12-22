// Session 9h, l'écran « Home Assistant » : les heures du calcul et de la proposition, réglées ensemble, et le téléphone à prévenir.
// Tout va dans solem.yaml (« reglages »). Le pont ne parle pas au téléphone : c'est le package Home Assistant qui le prévient.
import { BORNES_HEURES, estTelephone, lireHeuresPlan, refusEcart, refusHeure, type HeuresPlan } from '../plan/heures-plan.ts';
import type { Cible, Champ, EnService, Liste } from './champs.ts';

export const AIDES_HA: Record<string, string[]> = {
  'Quand le plan est calculé et proposé': [
    'Le dimanche, le pont calcule la semaine suivante ; un peu plus tard, ton téléphone te le propose. Le mercredi, il recalcule avec la météo du jour, et ne te propose un plan que si l’écart est grand.',
    'Ces heures se tiennent, elles se changent donc ici ensemble. Home Assistant les suit tout seul, avec le package de la 0.20.0 ou plus : le poser d’abord (plus bas).',
    'Les changer un autre jour que le dimanche ou le mercredi : sinon la proposition du jour peut sauter.',
  ],
  'Le téléphone à prévenir': [
    'C’est lui qui reçoit « Valider » et « Refuser ». Il lui faut l’application Home Assistant, avec les notifications permises.',
    'Pour trouver son nom : dans Home Assistant, Outils de développement, Actions, taper « notify.mobile_app » et recopier le nom qui apparaît.',
  ],
};
const [QUAND, QUI] = Object.keys(AIDES_HA) as [string, string];

const reglages = (c: Cible) => c.solem.reglages as Record<string, unknown>;
export const telephoneDe = (solem: Record<string, unknown>): string | null => { const t = (solem.reglages as Record<string, unknown> | undefined)?.telephone; return estTelephone(t) ? t : null; };

export function champsHa(s: EnService): Liste {
  const { heures } = lireHeuresPlan(s.cible.solem);
  const heure = (cle: keyof HeuresPlan, nom: string, note: string): Champ => ({
    id: cle, section: QUAND, genre: 'time', nom, texte: heures[cle], note: `de ${BORNES_HEURES[cle].join(' à ')} ; ${note}`,
    consequence: 'Home Assistant suit les nouvelles heures tout seul, avec le package de la 0.20.0 ou plus. Avec un package plus ancien, il lit toujours à 20:00 et 7:00, et peut ne plus rien proposer : poser le nouveau d’abord',
    lire: (t) => { const refus = refusHeure(cle, t.trim()); return refus ? { raison: refus } : { valeur: t.trim() }; },
    poser: () => {}, // Écrites ensemble par `finir`.
  });
  return {
    champs: [
      heure('calcul_dimanche', 'Dimanche : calcul du plan', 'après le dernier arrosage du dimanche si possible'),
      heure('proposition_dimanche', 'Dimanche : proposition sur le téléphone', '1 h à 5 h après le calcul ; réponse possible jusqu’au lundi 8 h'),
      heure('mercredi', 'Mercredi : calcul et proposition', 'avant le premier arrosage si possible ; réponse possible jusqu’à 20 h'),
      {
        id: 'telephone', section: QUI, genre: 'text', nom: 'Nom du téléphone dans Home Assistant', texte: telephoneDe(s.cible.solem) ?? '', note: 'commence par notify.mobile_app_', vide: 'pas choisi, le package ne peut pas être préparé',
        consequence: 'Le téléphone ne change qu’une fois le nouveau package téléchargé ici et posé dans Home Assistant',
        lire: (t) => { const v = t.trim(); return v === '' ? { valeur: null } : estTelephone(v) ? { valeur: v } : { raison: 'un nom comme notify.mobile_app_mon_telephone est attendu, en minuscules' }; },
        poser: (c, v) => { if (v === null) delete reglages(c).telephone; else reglages(c).telephone = v; },
      },
    ],
    finir: (c, valeurs) => {
      const v = (k: keyof HeuresPlan) => (valeurs[k] ?? heures[k]).trim();
      const lues: HeuresPlan = { calcul_dimanche: v('calcul_dimanche'), proposition_dimanche: v('proposition_dimanche'), mercredi: v('mercredi') };
      const refus = refusEcart(lues);
      // Le bloc est écrit en entier : un ancien bloc mal écrit (faute de frappe) ne doit pas survivre et tout faire refuser.
      if ((Object.keys(lues) as Array<keyof HeuresPlan>).some((k) => lues[k] !== heures[k])) reglages(c).heures_plan = lues;
      return { changes: [], refus: refus ? { proposition_dimanche: refus } : {} };
    },
  };
}
