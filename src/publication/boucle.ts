// Boucle quotidienne : un passage au démarrage, puis chaque nuit à 02 h 30, heure de Paris.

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

export type HorlogeBoucle = { maintenant(): number; dormir(ms: number): Promise<void> };

/** `continuer` sert aux tests. Un passage qui échoue n'arrête pas la boucle. */
export async function surveiller(
  passage: () => Promise<unknown>,
  ecrire: (l: string) => void,
  horloge: HorlogeBoucle = { maintenant: () => Date.now(), dormir: (ms) => new Promise((r) => setTimeout(r, ms)) },
  continuer: () => boolean = () => true,
): Promise<void> {
  while (continuer()) {
    try {
      await passage();
    } catch (e) {
      ecrire(`Passage échoué : ${e instanceof Error ? e.message : 'erreur inconnue'}`);
    }
    // Au moins une minute entre deux lectures OTF (30 appels par minute au plus) : un démarrage à
    // 02 h 29 ne relit pas à 02 h 30.
    const cible = prochainPassage(new Date(horloge.maintenant() + ECART_MIN_MS));
    ecrire(`Prochain passage : ${cible.toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })} (heure de Paris).`);
    // Petits sommeils : l'heure est relue, un PC sorti de veille ne prend pas de retard.
    while (horloge.maintenant() < cible.getTime()) await horloge.dormir(Math.min(60_000, cible.getTime() - horloge.maintenant()));
  }
}
