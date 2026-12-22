// Vérifier puis enregistrer un changement fait dans la page (session 9c). Tout est relu et contrôlé à chaque étape, avec les mêmes
// contrôles que les fichiers : une erreur, et rien n'est enregistré. Écrit seulement une nouvelle version de donnees/config/ ;
// sans la migration (9a), la page montre l'effet mais n'enregistre rien. Rien n'est publié ni envoyé.
import { isDeepStrictEqual } from 'node:util';
import { parse } from 'yaml';
import type { Zones } from '../kc/calcul.ts';
import { aujourdhui } from '../kc/commande.ts';
import { lireSource } from '../otf/source.ts';
import type { PlanOtf } from '../otf/lecture.ts';
import { lireEnvironnement } from '../publication/sujets.ts';
import { empreinte, enregistrer, ErreurDepot, lireActuelle, modifierYaml, NOMS_CONFIG, type InfoVersion, type Textes } from '../reglages/depot.ts';
import { memoireVide } from '../reglages/memoire.ts';
import { pourModifier, preparer, type Calculee, type Lieu } from '../reglages/migration.ts';
import { ErreurZones, estObjet, jardinsDuPlan } from '../zones/commun.ts';
import { validerZones } from '../zones/valider.ts';
import { comparer, culturesDesJardins, type Apercu, type CultureDuJardin, type Reglages } from './apercu.ts';
import { destinations, deplacements, repereVannes } from '../zones/destination.ts';
import { validerSolem } from '../plan/solem.ts';
import { champsCultures, nomDeLaCle } from './champs-cultures.ts';
import { champsHa } from './champs-ha.ts';
import { champsProgrammes } from './champs-programmes.ts';
import { champsSolDeVanne } from './champs-sol.ts';
import { champsVannes, type Ou } from './champs-vannes.ts';
import { champs, estCible, lireSaisie, type Champ, type Cible, type Liste, type PageModifiable, type Saisie } from './champs.ts';

export type Contexte = { racine: string; env: Record<string, string | undefined>; maintenant: Date };
export type Service = {
  textes: Textes;
  reglages: Reglages;
  plan: PlanOtf | null;
  /** Empreinte de ce que la page a montré : si un réglage change entre-temps, l'enregistrement est refusé. */
  version: string;
  /** Les réglages sont rangés dans donnees/config/ (9a). */
  depot: boolean;
  /** Pourquoi la page ne peut pas enregistrer ; `null` : elle le peut. */
  blocage: string | null;
};

const lieu = (c: Contexte): Lieu => ({ racine: c.racine, env: c.env, environnement: lireEnvironnement(c.env.PONT_ENV).nom, source: lireSource(c.env.SOURCE_OTF), maintenant: c.maintenant });
export const enReglages = (cible: Cible, k: Calculee) => ({ cible, solem: k.solem, zones: k.zones, sol: k.sol, especes: k.especes, methodes: k.methodes }) as Reglages;
export const cibleDe = (t: Textes): Cible => {
  const c = { solem: parse(t.solem) as unknown, zones: parse(t.zones) as unknown, sol: parse(t.sol) as unknown, especes: parse(t.especes) as unknown, methodes: parse(t.methodes) as unknown };
  if (!estCible(c)) throw new ErreurDepot('réglages illisibles');
  return c;
};

/** Les réglages en service. Illisibles ou en erreur : exception, la page ne modifie alors rien. */
export function lireService(c: Contexte): Service {
  const p = pourModifier(lieu(c));
  return {
    textes: p.textes, reglages: enReglages(cibleDe(p.textes), p.calculee), plan: p.plan, version: empreinte(JSON.stringify([p.textes, p.plan?.lueLe ?? null])),
    depot: p.depot, blocage: !p.depot ? "les réglages sont encore dans les fichiers de config/ : la migration (« npm run reglages -- migrer ») n'est pas faite"
      : p.enAttente ? "un changement commencé dans Home Assistant n'est pas fini : le finir ou l'annuler là-bas d'abord" : null,
  };
}

/** Sans plan OTF gardé, la forme des zones est contrôlée quand même, avec les jardins et planches déjà déclarés. */
function planSuppose(z: Zones & { jardins_sans_vanne?: unknown }): Parameters<typeof validerZones>[1]['plan'] {
  const sans = Array.isArray(z.jardins_sans_vanne) ? z.jardins_sans_vanne.map(String) : [];
  const de = (jardin: string, v?: Zones['vannes'][number]) => (v?.exceptions ?? []).filter((x) => (x.jardin ?? v!.jardins_otf[0]) === jardin).map((x) => String(x.planche));
  return { jardins: [...z.vannes.flatMap((v) => v.jardins_otf.map((nom) => ({ nom, planches: de(nom, v), culturesEntieres: 0 }))), ...sans.map((nom) => ({ nom, planches: [], culturesEntieres: 0 }))], planchesSansJardin: 0 };
}

/** Les textes avec ce changement, contrôlés comme des fichiers. Une erreur : exception. */
export function preparerTextes(s: Service, cible: Cible): { textes: Textes; reglages: Reglages } {
  const z = cible.zones;
  const plan = s.plan ? jardinsDuPlan(s.plan) : planSuppose(s.reglages.cible.zones);
  const b = validerZones(z, { plan, entitesConnues: z.vannes.map((v) => v.entite) });
  const erreurs = b.erreurs.filter((x) => !b.orphelins.includes(x));
  if (erreurs.length) throw new ErreurDepot(erreurs.join(' ; '));
  const textes: Textes = { ...s.textes, solem: modifierYaml(s.textes.solem, cible.solem), zones: modifierYaml(s.textes.zones, cible.zones), sol: modifierYaml(s.textes.sol, cible.sol), especes: modifierYaml(s.textes.especes, cible.especes), methodes: modifierYaml(s.textes.methodes, cible.methodes) };
  const p = preparer(textes, memoireVide(), s.plan, true);
  const reglages = enReglages(cible, p.avant);
  // Dans un fichier, un enchaînement mal réglé n'est qu'un avertissement : depuis la page, c'est un refus. Coupé exprès (9e) : permis.
  const bloc = cible.solem.enchainement;
  const coupe = !estObjet(bloc) || bloc.actif === false;
  if (!coupe && !reglages.solem.enchainement && (s.reglages.solem.enchainement || !isDeepStrictEqual(bloc, s.reglages.cible.solem.enchainement))) {
    const pourquoi = validerSolem(cible.solem, z.vannes.map((v) => v.entite)).avertissements.filter((x) => x.startsWith('Enchaînement')).join(' ');
    throw new ErreurDepot(`l'enchaînement des programmes ne marcherait plus avec ces valeurs. ${pourquoi}`.trim());
  }
  return { textes, reglages };
}

/** Les cases d'un écran. « vannes » : une vanne, ses planches, ou une de plus (`ou`) ; vanne disparue : la liste. */
export function casesDe(s: Service, page: PageModifiable, ou: Ou = { sorte: 'liste' }): Liste {
  const la = ouConnu(s, ou);
  if (page === 'sol' && la.sorte === 'sol') return champsSolDeVanne(s.reglages, la.i);
  if (page === 'programmes') return champsProgrammes(s.reglages, la);
  if (page === 'ha') return champsHa(s.reglages);
  if (page === 'cultures') return champsCultures(s.reglages, la, s.plan);
  return page === 'vannes' ? champsVannes(s.reglages, la, s.plan ? jardinsDuPlan(s.plan).jardins : null) : { champs: champs(page, s.reglages) };
}
export const ouConnu = (s: Service, ou: Ou): Ou => (ou.sorte === 'culture' ? (nomDeLaCle(s.reglages, s.plan, ou.k) === null ? { sorte: 'liste' } : ou) : 'i' in ou && !(ou.sorte === 'programme' ? s.reglages.solem.programmes : s.reglages.zones.vannes)[ou.i] ? { sorte: 'liste' } : ou);

export type Verification = {
  champs: Champ[];
  saisie: Saisie;
  /** Refus de l'ensemble (les cases vont bien une par une, pas ensemble) ; `null` : bon. */
  erreur: string | null;
  apercu: Apercu | null;
  /** Ce que le pont interdit, si cela change. */
  interdictions: { avant: string; apres: string } | null;
  /** Session 9d : ce qui change de place, en toutes lettres ; vide : l'eau va aux mêmes endroits. */
  eau: Array<{ nom: string; avant: string; apres: string }>;
  /** Session 9e : le repère change (vanne, station, programme ou sa place) : Home Assistant refuse l'ancien plan et revient à blanc. */
  repereChange: boolean;
  textes: Textes | null;
};

export function verifier(c: Contexte, s: Service, page: PageModifiable, valeurs: Record<string, string>, ou?: Ou): Verification {
  const { champs: liste, finir } = casesDe(s, page, ou);
  const saisie = lireSaisie(liste, valeurs, s.reglages.cible, finir);
  const vide = { champs: liste, saisie, erreur: null, apercu: null, interdictions: null, eau: [], repereChange: false, textes: null };
  if (Object.keys(saisie.refus).length || !saisie.changes.length) return vide;
  let fait: ReturnType<typeof preparerTextes>;
  try {
    fait = preparerTextes(s, saisie.cible);
  } catch (x) {
    if (!(x instanceof ErreurZones)) throw x;
    return { ...vide, erreur: x.message };
  }
  const [avant, apres] = [s.textes, fait.textes].map((t) => preparer(t, memoireVide(), s.plan, true).avant.interdictions ?? 'inconnu');
  return { ...vide, apercu: comparer(s.plan, s.reglages, fait.reglages, aujourdhui(c.maintenant)), interdictions: avant === apres ? null : { avant: avant!, apres: apres! }, eau: deplacements(destinations(s.reglages.solem, s.reglages.zones), destinations(fait.reglages.solem, fait.reglages.zones)), repereChange: repereVannes(s.reglages.solem, s.reglages.zones) !== repereVannes(fait.reglages.solem, fait.reglages.zones), textes: fait.textes };
}

/** Enregistre exactement ce qui vient d'être vérifié, dans une nouvelle version, et le relit. */
export function garder(c: Contexte, s: Service, v: Verification, par: string): InfoVersion {
  if (s.blocage) throw new ErreurDepot(s.blocage);
  if (!v.textes) throw new ErreurDepot('rien à enregistrer');
  let info: InfoVersion;
  try {
    info = enregistrer(c.racine, v.textes, { qui: 'page', par, quoi: v.saisie.changes.map((x) => x.texte) }, c.maintenant);
  } catch (x) {
    if (x instanceof ErreurDepot) throw x;
    throw new ErreurDepot("donnees/ n'est pas modifiable, rien n'est enregistré");
  }
  const relus = lireActuelle(c.racine);
  if (!NOMS_CONFIG.every((n) => isDeepStrictEqual(relus[n], v.textes![n]))) throw new ErreurDepot("la version enregistrée ne se relit pas à l'identique : vérifier l'écran « Versions »");
  return info;
}

let gardees: { cle: string; cultures: Map<string, CultureDuJardin> } | null = null;
/** Une année de Kc : gardée tant que ni le plan ni les réglages ne changent. */
export function culturesGardees(s: Service): Map<string, CultureDuJardin> | null {
  if (!s.plan) return null;
  const cle = `${s.version}|${s.plan.lueLe}|${s.plan.saison}`;
  if (gardees?.cle !== cle) gardees = { cle, cultures: culturesDesJardins(s.plan, s.reglages) };
  return gardees.cultures;
}
