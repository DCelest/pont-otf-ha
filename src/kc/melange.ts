// Suite du lot 29 : intensité d'une station dont une partie seulement est en levée (réponse 3 du maraîcher, 22/12/2026 :
// « voir le ratio d'irrigation avec les débits, pour ne pas risquer de trop arroser en micro-aspersion »). Fonctions pures.
//
// Une vanne n'a qu'une durée. Les planches en levée sont en micro-aspersion, les autres gardent leur système : pendant la même
// durée, elles ne reçoivent pas la même eau. Débit d'une planche = son intensité × sa surface (ou le débit mesuré, `debits_l_h`).
// - Intensité moyenne = somme des débits / somme des surfaces : avec elle, la station reçoit son besoin EN MOYENNE.
// - Plafond : aucune planche ne reçoit plus de (100 + exces_max_pct) % du besoin. Intensité de calcul = la plus grande entre la
//   moyenne et (la plus forte des planches) / (1 + excès). Plus elle est grande, plus la durée est courte.
// Le plan et le bilan du sol comptent la même eau avec cette seule intensité. Ce que les autres planches reçoivent en moins est
// dit dans le plan, pas rattrapé : le rattraper noierait la levée.
// Une surface inconnue : l'intensité la plus forte de la station (durée la plus courte). Une intensité inconnue reste `null`.

/** Excès permis sur la planche la plus arrosée, si `exces_max_pct` n'est pas écrit : valeur prudente, sans source, à confirmer. */
export const EXCES_MAX_PCT_DEFAUT = 20;

export type PlancheMelange = { surface_m2: number | null; intensite_mm_h: number | null; levee: boolean; /** Débit mesuré, pas déduit de `systemes`. */ mesuree: boolean };

/** Ce que le plan montre d'une station mixte. */
export type MelangeLevee = {
  surface_levee_m2: number | null;
  surface_autres_m2: number | null;
  intensite_levee_mm_h: number | null;
  intensite_autres_mm_h: number | null;
  debit_levee_l_h: number | null;
  debit_autres_l_h: number | null;
  intensite_moyenne_mm_h: number | null;
  exces_max_pct: number;
  /** Le plafond raccourcit la durée (sinon : l'intensité moyenne suffit). */
  plafonnee: boolean;
  /** Part du besoin reçue (100 : tout), avec la durée calculée. */
  recu_levee_pct: number | null;
  recu_autres_pct: number | null;
  /** Vrai si le débit de chaque planche est mesuré ; faux : déduit des intensités de zones.yaml. */
  debits_mesures: boolean;
};
export type IntensiteStation = { calcul: number | null; /** La planche la plus arrosée : elle fixe la durée max avant les flaques. */ max: number | null; melange?: MelangeLevee };

const somme = (l: number[]) => l.reduce((a, b) => a + b, 0);

/** Moyenne pondérée par la surface ; `null` si une surface manque ou si le total est nul. 1 mm/h sur 1 m² = 1 L/h. */
function moyenne(l: PlancheMelange[]): { surface: number; debit: number; intensite: number } | null {
  if (l.some((p) => p.surface_m2 === null)) return null;
  const surface = somme(l.map((p) => p.surface_m2!));
  if (!(surface > 0)) return null;
  // Toutes égales : la valeur même, sans reste de calcul.
  const egales = l.every((p) => p.intensite_mm_h === l[0]!.intensite_mm_h);
  const debit = somme(l.map((p) => p.surface_m2! * p.intensite_mm_h!));
  return { surface, debit, intensite: egales ? l[0]!.intensite_mm_h! : debit / surface };
}

/** `l` : les planches cultivées, au moins une. */
export function intensiteStation(l: PlancheMelange[], exces_max_pct: number): IntensiteStation {
  if (!l.length || l.some((p) => p.intensite_mm_h === null)) return { calcul: null, max: null };
  const max = Math.max(...l.map((p) => p.intensite_mm_h!));
  const toutes = moyenne(l);
  const plancher = max / (1 + exces_max_pct / 100);
  const calcul = toutes === null ? max : Math.max(toutes.intensite, plancher);
  const levee = l.filter((p) => p.levee);
  const autres = l.filter((p) => !p.levee);
  if (!levee.length || !autres.length) return { calcul, max };
  const a = moyenne(levee);
  const b = moyenne(autres);
  const pct = (m: typeof a) => (m && toutes ? (100 * m.intensite) / calcul : null);
  return {
    calcul, max,
    melange: {
      surface_levee_m2: a?.surface ?? null, surface_autres_m2: b?.surface ?? null,
      intensite_levee_mm_h: a?.intensite ?? null, intensite_autres_mm_h: b?.intensite ?? null,
      debit_levee_l_h: a?.debit ?? null, debit_autres_l_h: b?.debit ?? null,
      intensite_moyenne_mm_h: toutes?.intensite ?? null, exces_max_pct, plafonnee: toutes === null || plancher > toutes.intensite,
      recu_levee_pct: pct(a), recu_autres_pct: pct(b), debits_mesures: l.every((p) => p.mesuree),
    },
  };
}

const n = (v: number) => String(Math.round(v * 10) / 10).replace('.', ',');
const ent = (v: number) => String(Math.round(v));

/** Le calcul en clair, pour les alertes du plan. `calcul` : l'intensité retenue. */
export function melangeLisible(m: MelangeLevee, calcul: number): string {
  if (m.intensite_moyenne_mm_h === null) return `station en partie en levée, surface d'une planche inconnue : durée calculée avec l'intensité la plus forte, ${n(calcul)} mm/h (la plus courte)`;
  const part = (s: number, i: number, d: number) => `${ent(s)} m² à ${n(i)} mm/h (${ent(d)} L/h)`;
  const autres = m.recu_autres_pct!;
  return `station en partie en levée : ${part(m.surface_levee_m2!, m.intensite_levee_mm_h!, m.debit_levee_l_h!)} en levée, ${part(m.surface_autres_m2!, m.intensite_autres_mm_h!, m.debit_autres_l_h!)} hors levée`
    + `${m.debits_mesures ? '' : ', débits déduits de zones.yaml, pas mesurés'}. Moyenne ${n(m.intensite_moyenne_mm_h)} mm/h, durée calculée à ${n(calcul)} mm/h`
    + `${m.plafonnee ? `, pour que la planche la plus arrosée ne dépasse pas ${ent(100 + m.exces_max_pct)} % du besoin` : ''}`
    + ` : la levée reçoit ${ent(m.recu_levee_pct!)} % du besoin, les autres planches ${ent(autres)} %${autres < 90 ? ' (à compléter à la main si elles ont soif)' : ''}`;
}
