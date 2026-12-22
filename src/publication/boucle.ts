// Boucle quotidienne : un passage au démarrage, puis chaque nuit à 02 h 30, heure de Paris.
// Lot 19 : en plus, le calcul du plan de la semaine le dimanche à 18 h et le mercredi à 7 h (rendez-vous) ; heures réglables (9h).
import { enMinutes, HEURES_PLAN, type HeuresPlan } from '../plan/heures-plan.ts';

export const HEURE_PASSAGE = { heure: 2, minute: 30 };
export const ECART_MIN_MS = 61_000;

const paris = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function heureParis(d: Date): { jour: string; minutes: number } {
  const p = Object.fromEntries(paris.formatToParts(d).map((x) => [x.type, x.value]));
  return { jour: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

/**
 * L'instant du passage d'un jour : 02 h 30 à Paris, une seule fois par jour. La nuit où 02 h 30 n'existe pas
 * (passage à l'heure d'été), 03 h 30 ; la nuit où elle existe deux fois, la première.
 */
function instantDuJour(jour: string, heure = HEURE_PASSAGE.heure, minute = HEURE_PASSAGE.minute): Date {
  const cible = heure * 60 + minute;
  const [a, m, j] = jour.split('-').map(Number) as [number, number, number];
  const utc = (decalage: number) => new Date(Date.UTC(a, m - 1, j, heure - decalage, minute));
  for (const d of [utc(2), utc(1)]) {
    const p = heureParis(d);
    if (p.jour === jour && p.minutes === cible) return d;
  }
  return utc(1);
}

/** Le jour civil suivant (`AAAA-MM-JJ`). */
function lendemain(jour: string): string {
  return new Date(Date.parse(`${jour}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

/** 04 h 00 à Paris, le même jour civil que `maintenant` : la fin des nouveaux envois d'une nuit. */
export function finDeNuit(maintenant: Date): Date {
  return instantDuJour(heureParis(maintenant).jour, 4, 0);
}

export function prochainPassage(maintenant: Date): Date {
  for (let jour = heureParis(maintenant).jour; ; jour = lendemain(jour)) {
    const instant = instantDuJour(jour);
    if (instant.getTime() > maintenant.getTime()) return instant;
  }
}

/** Le prochain calcul du plan, strictement après `apres` : dimanche 18 h ou mercredi 7 h (ou les heures réglées), heure de Paris. */
export function prochainCalculPlan(apres: Date, heures: HeuresPlan = HEURES_PLAN): Date {
  for (let jour = heureParis(apres).jour; ; jour = lendemain(jour)) {
    const semaine = new Date(`${jour}T12:00:00Z`).getUTCDay();
    const h = semaine === 0 ? heures.calcul_dimanche : semaine === 3 ? heures.mercredi : null;
    if (!h) continue;
    const instant = instantDuJour(jour, Math.floor(enMinutes(h) / 60), enMinutes(h) % 60);
    if (instant.getTime() > apres.getTime()) return instant;
  }
}

/** Une autre tâche de la boucle, à heure fixe (le plan de la semaine). */
export type RendezVous = {
  nom: string;
  prochain(apres: Date): Date;
  lancer(instant: Date): Promise<unknown>;
  /** Session 9h : change quand son horaire est réglé autrement ; relu chaque minute. */
  horaire?(): string;
};

/** Une tâche demandée hors horaire (bouton de HA, redémarrage de HA) : prise au prochain réveil, une minute au plus, jamais pendant une autre. */
export type Demande = { nom: string; enAttente(): boolean; lancer(): Promise<unknown> };

export type HorlogeBoucle = { maintenant(): number; dormir(ms: number): Promise<void> };

/**
 * `continuer` sert aux tests. Une tâche qui échoue n'arrête pas la boucle. `autres` : tâches à heure fixe
 * (plan de la semaine) ; elles ne lisent pas OTF et ne tombent jamais à 02 h 30.
 */
export async function surveiller(
  passage: () => Promise<unknown>,
  ecrire: (l: string) => void,
  horloge: HorlogeBoucle = { maintenant: () => Date.now(), dormir: (ms) => new Promise((r) => setTimeout(r, ms)) },
  continuer: () => boolean = () => true,
  autres: RendezVous[] = [],
  demandes: Demande[] = [],
): Promise<void> {
  const executer = async (t: { nom: string; lancer: () => Promise<unknown> }) => {
    try {
      await t.lancer();
    } catch (e) {
      ecrire(`${t.nom} échoué : ${e instanceof Error ? e.message : 'erreur inconnue'}`);
    }
  };
  let tache: { nom: string; lancer: () => Promise<unknown> } = { nom: 'Passage', lancer: passage };
  while (continuer()) {
    await executer(tache);
    // Au moins une minute entre deux lectures OTF (30 appels par minute au plus) : un démarrage à
    // 02 h 29 ne relit pas à 02 h 30.
    const maintenant = horloge.maintenant();
    const passageSuivant = prochainPassage(new Date(maintenant + ECART_MIN_MS));
    /** La première tâche à venir. Un rendez-vous dont l'heure vient d'être changée n'est jamais pris dans le passé. */
    const choisir = (depuis: number) => {
      let s = { nom: 'Passage', instant: passageSuivant, lancer: passage };
      for (const r of autres) {
        const instant = r.prochain(new Date(depuis));
        if (instant.getTime() < s.instant.getTime()) s = { nom: r.nom, instant, lancer: () => r.lancer(instant) };
      }
      const quoi = s.nom === 'Passage' ? 'passage' : s.nom.charAt(0).toLowerCase() + s.nom.slice(1);
      ecrire(`Prochain ${quoi} : ${s.instant.toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })} (heure de Paris).`);
      return s;
    };
    const horaires = () => autres.map((r) => r.horaire?.() ?? '').join('|');
    let vus = horaires();
    let suivante = choisir(maintenant);
    // Petits sommeils : l'heure est relue, un PC sorti de veille ne prend pas de retard.
    while (horloge.maintenant() < suivante.instant.getTime()) {
      for (const d of demandes) if (d.enAttente()) await executer({ nom: d.nom, lancer: () => d.lancer() });
      const lus = horaires();
      // L'heure de la tâche attendue est peut-être passée pendant une demande : elle est alors faite d'abord, à son ancien horaire.
      if (lus !== vus && horloge.maintenant() < suivante.instant.getTime()) {
        vus = lus;
        suivante = choisir(horloge.maintenant());
      }
      const reste = suivante.instant.getTime() - horloge.maintenant();
      if (reste > 0) await horloge.dormir(Math.min(60_000, reste));
    }
    tache = suivante;
  }
}
