// Liste des vannes de la ferme (prive/vannes.yaml ou config/vannes.exemple.yaml). Lecture seule.
// Les commentaires de chaque vanne sont gardés pour être recopiés dans le brouillon.
import { isNode, isSeq } from 'yaml';
import { ErreurZones, TYPES, estObjet, lireYaml, type TypeVanne } from './commun.ts';

export type VanneProposee = {
  entite: string;
  programmateur: string;
  type: TypeVanne;
  jardin: string | null;
  systeme: string;
  kcFixe: number | null;
  surfaceM2: number | null;
  commentaires: string[];
};

export type ListeVannes = { vannes: VanneProposee[]; systemes: Record<string, number | null> };

function lignes(...blocs: (string | null | undefined)[]): string[] {
  return blocs.flatMap((b) => (b ?? '').split('\n')).map((l) => l.trim()).filter(Boolean);
}

export function lireListeVannes(fichier: string): ListeVannes {
  const doc = lireYaml(fichier);
  const racine = doc.toJS() as unknown;
  if (!estObjet(racine) || !Array.isArray(racine.vannes) || racine.vannes.length === 0) {
    throw new ErreurZones(`${fichier} : il faut une liste « vannes: ».`);
  }
  const noeuds = doc.get('vannes', true);
  const vannes = racine.vannes.map((v: unknown, i: number): VanneProposee => {
    const ou = `${fichier}, vanne n° ${i + 1}`;
    if (!estObjet(v)) throw new ErreurZones(`${ou} : entrée illisible.`);
    const { entite, programmateur, type, systeme } = v;
    if (typeof entite !== 'string' || !entite) throw new ErreurZones(`${ou} : « entite » manque.`);
    if (typeof programmateur !== 'string' || !programmateur) throw new ErreurZones(`${ou} : « programmateur » manque.`);
    if (!TYPES.includes(type as TypeVanne)) throw new ErreurZones(`${ou} : « type » doit valoir ${TYPES.join(', ')}.`);
    if (typeof systeme !== 'string' || !systeme) throw new ErreurZones(`${ou} : « systeme » manque.`);
    const noeud = isSeq(noeuds) ? noeuds.items[i] : undefined;
    const avant = i === 0 && isSeq(noeuds) ? noeuds.commentBefore : undefined;
    return {
      entite,
      programmateur,
      type: type as TypeVanne,
      jardin: typeof v.jardin_otf_propose === 'string' ? v.jardin_otf_propose : null,
      systeme,
      kcFixe: typeof v.kc_fixe === 'number' ? v.kc_fixe : null,
      surfaceM2: typeof v.surface_m2 === 'number' ? v.surface_m2 : null,
      commentaires: isNode(noeud) ? lignes(avant, noeud.commentBefore, noeud.comment) : [],
    };
  });
  const systemes: Record<string, number | null> = {};
  if (estObjet(racine.systemes)) {
    for (const [nom, mm] of Object.entries(racine.systemes)) systemes[nom] = typeof mm === 'number' && mm > 0 ? mm : null;
  }
  return { vannes, systemes };
}
