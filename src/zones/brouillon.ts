// Brouillon de zones.yaml : la liste des vannes rapprochée des jardins du plan OTF.
// Rien n'est rattaché ni écarté en silence : tout doute est écrit en commentaire et rendu en alerte.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { SYSTEMES_CONNUS, nomsProches, type JardinPlan } from './commun.ts';
import type { ListeVannes, VanneProposee } from './liste-vannes.ts';

export type EnTeteBrouillon = { source: string; saison: number; lueLe: string; liste: string };
export type Brouillon = { texte: string; alertes: string[] };

// JSON.stringify donne une chaîne YAML entre guillemets qui garde les espaces exacts du nom.
const q = (v: string) => JSON.stringify(v);
const surUneLigne = (v: string) => v.replace(/[\r\n]+/g, ' ');

export function construireBrouillon(
  liste: ListeVannes,
  plan: { jardins: JardinPlan[]; planchesSansJardin: number },
  entete: EnTeteBrouillon,
): Brouillon {
  const alertes: string[] = [];
  const noms = plan.jardins.map((j) => j.nom);
  const pris = new Map<string, string>(); // jardin → première vanne
  const l: string[] = [
    '# Brouillon de config/zones.yaml : À RELIRE ET CORRIGER, puis `npm.cmd run zones:valider`.',
    `# Plan : source ${entete.source}, saison ${entete.saison}, lu le ${entete.lueLe}.`,
    `# Liste des vannes : ${entete.liste}`,
    `source_plan: ${entete.source}`,
    '',
    'coefficients:',
    '  k_abri: 0.8               # sous serre, réglable 0,6 à 1 (CRIIAM, module OTF)',
    '  paillage_plastique: 0.9 # Kc × 0,9 sous plastique : FAO-56 chap. 10 (baisse de 10 à 30 %), la plus petite retenue',
    '',
    '# Intensité en mm/h sur la surface arrosée : vos mesures. null = pas encore renseignée (jamais 0).',
    'systemes:',
  ];
  const systemes = new Set([...SYSTEMES_CONNUS, ...Object.keys(liste.systemes), ...liste.vannes.map((v) => v.systeme)]);
  for (const s of systemes) l.push(`  ${s}: ${liste.systemes[s] ?? 'null'}`);
  l.push('', 'vannes:');

  for (const v of liste.vannes) {
    const { jardin, notes } = rattacher(v, noms, pris);
    alertes.push(...notes.map((n) => `${v.entite} : ${n}`));
    for (const c of v.commentaires) l.push(`  # ${surUneLigne(c.replace(/^#\s*/, ''))}`);
    l.push(`  - entite: ${q(v.entite)}`);
    for (const n of notes) l.push(`    # ALERTE : ${surUneLigne(n)}`);
    if (v.type === 'serre') l.push('    # À confirmer : cette vanne de serre arrose-t-elle bien ce jardin OTF ?');
    l.push(
      `    programmateur: ${q(v.programmateur)}`,
      `    type: ${v.type}`,
      `    jardins_otf: [${jardin === null ? '' : q(jardin)}]`,
      `    systeme: ${v.systeme}`,
    );
    if (v.type === 'verger') l.push(`    kc_fixe: ${v.kcFixe ?? 'null'}`, `    surface_m2: ${v.surfaceM2 ?? 'null'}`, "    surface_lignes_m2: null   # lignes d'arbres seulement (m²), sans la prairie : à remplir pour arroser ce verger la nuit");
    const trouve = plan.jardins.find((j) => j.nom === jardin);
    if (trouve) {
      const planches = trouve.planches.length ? trouve.planches.map(q).join(', ') : 'aucune';
      l.push(`    # planches de ${surUneLigne(q(trouve.nom))} (${trouve.planches.length}) : ${surUneLigne(planches)}`);
      if (trouve.culturesEntieres) l.push(`    # cultures posées sur le jardin entier : ${trouve.culturesEntieres}`);
      l.push(
        '    # exceptions (autre système, paillage) : une ligne par planche, sans le « # », par exemple :',
        '    exceptions:',
        `    #   - { planche: ${surUneLigne(q(trouve.planches[0] ?? '1'))}, systeme: goutte_planche, paillage: true }`,
      );
    }
    l.push('');
  }

  const libres = plan.jardins.filter((j) => !pris.has(j.nom));
  l.push(
    '# Jardins OTF non rattachés à une vanne (jamais ignorés). Pour chacun : le mettre dans les jardins_otf',
    "# d'une vanne ci-dessus, ou enlever le « # » devant lui s'il n'est arrosé par aucune vanne.",
  );
  if (!libres.length) l.push('# (aucun : tous les jardins sont rattachés)');
  l.push('jardins_sans_vanne:');
  for (const j of libres) {
    l.push(`  # - ${surUneLigne(q(j.nom))}   # planches : ${j.planches.length}`);
    alertes.push(`jardin OTF sans vanne : ${q(j.nom)} (planches : ${j.planches.length})`);
  }
  if (plan.planchesSansJardin) {
    alertes.push(`planches dont le jardin n'est pas dans le plan : ${plan.planchesSansJardin}`);
    l.push(`# Planches dont le jardin n'est pas dans le plan : ${plan.planchesSansJardin}`);
  }
  return { texte: l.join('\n') + '\n', alertes };
}

function rattacher(v: VanneProposee, noms: string[], pris: Map<string, string>): { jardin: string | null; notes: string[] } {
  if (v.jardin === null) {
    return { jardin: null, notes: v.type === 'verger' ? [] : ["vanne sans jardin OTF, alors que ce n'est pas un verger."] };
  }
  const notes: string[] = [];
  let jardin = v.jardin;
  if (!noms.includes(jardin)) {
    const proches = nomsProches(jardin, noms);
    const seul = proches.length === 1 ? proches[0] : undefined;
    if (seul === undefined) {
      notes.push(
        proches.length
          ? `plusieurs noms proches de ${q(jardin)} : ${proches.map(q).join(', ')}. Choisir le bon.`
          : `jardin OTF introuvable : ${q(jardin)}.`,
      );
      return { jardin, notes };
    }
    notes.push(`nom proche trouvé (espaces, casse ou accents) : ${q(seul)} au lieu de ${q(jardin)}. À vérifier.`);
    jardin = seul;
  }
  const autre = pris.get(jardin);
  if (autre) notes.push(`jardin ${q(jardin)} déjà rattaché à ${autre}.`);
  else pris.set(jardin, v.entite);
  return { jardin, notes };
}

/** Écrit sans JAMAIS écraser : zones.yaml, sinon zones.brouillon.yaml, sinon zones.brouillon-2.yaml, etc. */
export function ecrireSansEcraser(dossier: string, texte: string): string {
  for (let i = 0; i < 100; i++) {
    const nom = i === 0 ? 'zones.yaml' : i === 1 ? 'zones.brouillon.yaml' : `zones.brouillon-${i}.yaml`;
    const fichier = path.join(dossier, nom);
    try {
      writeFileSync(fichier, texte, { encoding: 'utf8', flag: 'wx' });
      return fichier;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    }
  }
  throw new Error('Trop de brouillons dans config/ : en supprimer avant de recommencer.');
}
