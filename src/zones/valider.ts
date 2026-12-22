// Validation de config/zones.yaml contre le plan OTF et la liste des vannes (SPEC § 4).
import { isValidDateKey } from '../repris/dates.ts';
import { erreursDuSol } from '../sol/reserve.ts';
import { TYPES, estObjet, nomsProches, type JardinPlan, type TypeVanne } from './commun.ts';

export type Bilan = {
  erreurs: string[];
  avertissements: string[];
  /** Les erreurs « jardin sans vanne » (aussi dans `erreurs`) : le pont publie quand même et les met en alerte. */
  orphelins: string[];
};

type Contexte = {
  plan: { jardins: JardinPlan[]; planchesSansJardin: number };
  entitesConnues: string[];
};

/** Durée de levée la plus longue acceptée, dans le fichier comme depuis Home Assistant. */
export const JOURS_LEVEE_MAX = 90;

const q = (v: string) => `« ${v} »`;

export function validerZones(zones: unknown, { plan, entitesConnues }: Contexte): Bilan {
  const erreurs: string[] = [];
  const avertissements: string[] = [];
  const orphelins: string[] = [];
  const bilan = { erreurs, avertissements, orphelins };
  if (!estObjet(zones)) {
    erreurs.push('Le fichier est vide ou illisible.');
    return bilan;
  }

  const clesPermises = (objet: Record<string, unknown>, permises: string[], ou: string) => {
    for (const c of Object.keys(objet)) {
      if (!permises.includes(c)) erreurs.push(`${ou} : mot inconnu ${q(c)} (faute de frappe ?).`);
    }
  };
  clesPermises(zones, ['source_plan', 'coefficients', 'systemes', 'semis_direct', 'arroser_engrais_verts', 'vannes', 'jardins_sans_vanne'], 'Fichier');
  if (zones.arroser_engrais_verts !== undefined && typeof zones.arroser_engrais_verts !== 'boolean') erreurs.push('arroser_engrais_verts doit valoir true ou false (absent : false).');

  const coefficients = estObjet(zones.coefficients) ? zones.coefficients : {};
  clesPermises(coefficients, ['k_abri', 'paillage_plastique'], 'coefficients');
  const { k_abri: kAbri, paillage_plastique: paillage } = coefficients;
  if (typeof kAbri !== 'number' || kAbri < 0.6 || kAbri > 1) erreurs.push('coefficients : k_abri doit être un nombre entre 0.6 et 1.');
  if (typeof paillage !== 'number' || paillage <= 0 || paillage > 1) {
    erreurs.push('coefficients : paillage_plastique doit être un nombre entre 0 et 1, par exemple 0.9.');
  }

  const systemes = estObjet(zones.systemes) ? zones.systemes : {};
  if (!Object.keys(systemes).length) erreurs.push('La partie « systemes » manque.');
  for (const [nom, mm] of Object.entries(systemes)) {
    if (mm !== null && (typeof mm !== 'number' || mm <= 0)) {
      erreurs.push(`systemes : ${nom} doit être un nombre de mm/h plus grand que 0, ou null si inconnu.`);
    }
  }
  const systemesUtilises = new Set<string>();
  const verifierSysteme = (s: unknown, ou: string) => {
    if (typeof s !== 'string' || !Object.hasOwn(systemes, s)) {
      erreurs.push(`${ou} : système inconnu ${q(String(s))} (déclarés dans « systemes » : ${Object.keys(systemes).join(', ')}).`);
    } else systemesUtilises.add(s);
  };

  // Lot 28 : système pendant la levée des semis directs.
  const semis = zones.semis_direct;
  if (semis !== undefined && semis !== null) {
    if (!estObjet(semis)) erreurs.push('semis_direct : écrire { systeme: micro_aspersion, jours: 14, types: [plein_champ] }.');
    else {
      clesPermises(semis, ['systeme', 'jours', 'types', 'exces_max_pct'], 'semis_direct');
      const exces = semis.exces_max_pct;
      if (exces !== undefined && (typeof exces !== 'number' || !(exces >= 0 && exces <= 100))) erreurs.push('semis_direct : « exces_max_pct » doit être un nombre de 0 à 100 (absent : 20).');
      verifierSysteme(semis.systeme, 'semis_direct');
      if (semis.jours !== undefined && (typeof semis.jours !== 'number' || !Number.isInteger(semis.jours) || semis.jours < 1 || semis.jours > JOURS_LEVEE_MAX)) erreurs.push(`semis_direct : « jours » doit être un nombre entier de 1 à ${JOURS_LEVEE_MAX} (absent : 14).`);
      if (!Array.isArray(semis.types) || !semis.types.every((t) => t === 'serre' || t === 'plein_champ')) erreurs.push('semis_direct : « types » doit être une liste de serre et plein_champ (vide : seulement à la main).');
    }
  }
  const verifierSemis = (s: unknown, type: unknown, ou: string) => {
    if (s === undefined || s === null) return;
    if (type === 'verger') erreurs.push(`${ou} : semis_direct n'existe pas pour un verger.`);
    else if (!estObjet(semis)) erreurs.push(`${ou} : semis_direct demande le bloc « semis_direct » du fichier (système, jours, types).`);
    const date = (d: unknown): d is string => typeof d === 'string' && isValidDateKey(d);
    const dates = estObjet(s) && Object.keys(s).every((c) => c === 'du' || c === 'au') && date(s.du) && date(s.au) && s.du <= s.au;
    if (!dates && !['auto', 'oui', 'non'].includes(s as string)) erreurs.push(`${ou} : semis_direct vaut auto, oui, non, ou { du: AAAA-MM-JJ, au: AAAA-MM-JJ }.`);
  };

  /** Un nombre par système : `{ pendulaire: 9 }`. */
  const verifierParSysteme = (x: unknown, ou: string, cle: string, unite: string) => {
    if (x === undefined || x === null) return;
    if (!estObjet(x) || !Object.keys(x).length) {
      erreurs.push(`${ou} : « ${cle} » donne un nombre de ${unite} par système, par exemple { pendulaire: 9 }.`);
      return;
    }
    for (const [s, n] of Object.entries(x)) {
      if (!Object.hasOwn(systemes, s)) erreurs.push(`${ou}, ${cle} : système inconnu ${q(s)} (déclarés dans « systemes » : ${Object.keys(systemes).join(', ')}).`);
      if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) erreurs.push(`${ou}, ${cle} : ${s} doit être un nombre de ${unite} plus grand que 0.`);
    }
  };

  const parNom = new Map<string, JardinPlan[]>();
  for (const j of plan.jardins) parNom.set(j.nom, [...(parNom.get(j.nom) ?? []), j]);
  const noms = [...parNom.keys()];
  const jardinExiste = (nom: string, ou: string): boolean => {
    const trouves = parNom.get(nom);
    if (!trouves) {
      const proches = nomsProches(nom, noms);
      erreurs.push(`${ou} : jardin OTF introuvable ${q(nom)}${proches.length ? ` (nom proche : ${proches.map(q).join(', ')})` : ''}.`);
      return false;
    }
    if (trouves.length > 1) erreurs.push(`${ou} : ${trouves.length} jardins OTF s'appellent ${q(nom)} : les renommer dans OTF.`);
    return true;
  };

  const rattaches = new Map<string, string>(); // jardin → vanne
  const vues = new Set<string>();

  const verifierExceptions = (exceptions: unknown, jardins: string[], ou: string) => {
    if (exceptions === null || exceptions === undefined) return;
    if (!Array.isArray(exceptions)) {
      erreurs.push(`${ou} : « exceptions » doit être une liste.`);
      return;
    }
    const faites = new Set<string>();
    exceptions.forEach((e: unknown, i: number) => {
      const la = `${ou}, exception n° ${i + 1}`;
      if (!estObjet(e)) {
        erreurs.push(`${la} : ligne illisible.`);
        return;
      }
      clesPermises(e, ['jardin', 'planche', 'systeme', 'paillage', 'debits_l_h'], la);
      if (e.systeme === undefined && e.paillage === undefined && e.debits_l_h === undefined) erreurs.push(`${la} : indiquer « systeme », « paillage » ou « debits_l_h ».`);
      verifierParSysteme(e.debits_l_h, la, 'debits_l_h', 'L/h');
      if (e.systeme !== undefined) verifierSysteme(e.systeme, la);
      if (e.paillage !== undefined && typeof e.paillage !== 'boolean') erreurs.push(`${la} : paillage doit valoir true ou false.`);
      const nomJardin = e.jardin ?? (jardins.length === 1 ? jardins[0] : undefined);
      if (typeof nomJardin !== 'string' || !jardins.includes(nomJardin)) {
        erreurs.push(`${la} : « jardin » doit nommer un des jardins de la vanne.`);
        return;
      }
      const planche = String(e.planche);
      const connues = parNom.get(nomJardin)?.flatMap((j) => j.planches) ?? [];
      const nombre = connues.filter((p) => p === planche).length;
      if (nombre === 0) erreurs.push(`${la} : planche ${q(planche)} introuvable dans ${q(nomJardin)}.`);
      else if (nombre > 1) erreurs.push(`${la} : plusieurs planches s'appellent ${q(planche)} dans ${q(nomJardin)}.`);
      const cle = `${nomJardin}|${planche}`;
      if (faites.has(cle)) erreurs.push(`${la} : planche ${q(planche)} déjà citée.`);
      faites.add(cle);
    });
  };

  const vannes = Array.isArray(zones.vannes) ? zones.vannes : [];
  if (!vannes.length) erreurs.push('La liste « vannes » manque ou est vide.');
  vannes.forEach((v: unknown, i: number) => {
    if (!estObjet(v)) {
      erreurs.push(`Vanne n° ${i + 1} : entrée illisible.`);
      return;
    }
    const entite = typeof v.entite === 'string' ? v.entite : '';
    const ou = entite || `Vanne n° ${i + 1}`;
    clesPermises(v, ['entite', 'programmateur', 'type', 'jardins_otf', 'systeme', 'exceptions', 'kc_fixe', 'surface_m2', 'surface_lignes_m2', 'semis_direct', 'intensites', 'sol'], ou);
    if (v.sol !== undefined && v.sol !== null) erreurs.push(...erreursDuSol(v.sol).map((x) => `${ou} : ${x}`));
    if (!entite) erreurs.push(`${ou} : « entite » manque.`);
    else if (!entitesConnues.includes(entite)) erreurs.push(`${ou} : vanne inconnue (absente de la liste des vannes).`);
    if (entite && vues.has(entite)) erreurs.push(`${ou} : vanne écrite deux fois.`);
    vues.add(entite);
    if (typeof v.programmateur !== 'string' || !v.programmateur) erreurs.push(`${ou} : « programmateur » manque.`);
    const type = v.type as TypeVanne;
    if (!TYPES.includes(type)) erreurs.push(`${ou} : « type » doit valoir ${TYPES.join(', ')}.`);
    verifierSysteme(v.systeme, ou);
    verifierSemis(v.semis_direct, type, ou);
    verifierParSysteme(v.intensites, ou, 'intensites', 'mm/h');

    const jardins: string[] = [];
    if (!Array.isArray(v.jardins_otf)) erreurs.push(`${ou} : « jardins_otf » doit être une liste, par exemple ["Nom"] ou [].`);
    else {
      for (const nom of v.jardins_otf) {
        if (typeof nom !== 'string') {
          erreurs.push(`${ou} : nom de jardin illisible (le mettre entre guillemets).`);
          continue;
        }
        if (!jardinExiste(nom, ou)) continue;
        const autre = rattaches.get(nom);
        if (autre !== undefined) erreurs.push(`${ou} : jardin ${q(nom)} déjà rattaché à ${autre}.`);
        else rattaches.set(nom, ou);
        jardins.push(nom);
      }
      if (v.jardins_otf.length === 0 && type !== 'verger') erreurs.push(`${ou} : vanne sans jardin OTF (permis pour un verger seulement).`);
    }

    if (type === 'verger') {
      const sansJardin = Array.isArray(v.jardins_otf) && v.jardins_otf.length === 0;
      const kc = v.kc_fixe;
      if (kc === null || kc === undefined) {
        if (sansJardin) erreurs.push(`${ou} : un verger absent d'OTF a besoin de « kc_fixe ».`);
      } else if (typeof kc !== 'number' || kc <= 0 || kc > 1.5) erreurs.push(`${ou} : kc_fixe doit être un nombre entre 0 et 1.5.`);
      const surface = v.surface_m2;
      if (surface === null || surface === undefined) {
        if (sansJardin) avertissements.push(`${ou} : surface_m2 inconnue.`);
      } else if (typeof surface !== 'number' || surface <= 0) erreurs.push(`${ou} : surface_m2 doit être un nombre plus grand que 0, ou null.`);
      // Lot 27c : les lignes d'arbres, sans la prairie. L'intensité du système se rapporte à surface_m2 : il faut les deux.
      const lignes = v.surface_lignes_m2;
      if (lignes !== null && lignes !== undefined) {
        if (typeof lignes !== 'number' || lignes <= 0) erreurs.push(`${ou} : surface_lignes_m2 doit être un nombre plus grand que 0, ou null.`);
        else if (typeof surface !== 'number') erreurs.push(`${ou} : surface_lignes_m2 demande aussi surface_m2 (toute la bande, prairie comprise).`);
        else if (lignes > surface) erreurs.push(`${ou} : surface_lignes_m2 plus grande que surface_m2.`);
      }
    } else if (v.kc_fixe !== undefined || v.surface_m2 !== undefined || v.surface_lignes_m2 !== undefined) {
      erreurs.push(`${ou} : kc_fixe, surface_m2 et surface_lignes_m2 sont réservés aux vergers.`);
    }

    verifierExceptions(v.exceptions, jardins, ou);
  });

  const sansVanne = new Set<string>();
  const declares = zones.jardins_sans_vanne;
  if (declares !== null && declares !== undefined && !Array.isArray(declares)) erreurs.push('« jardins_sans_vanne » doit être une liste.');
  for (const nom of Array.isArray(declares) ? declares : []) {
    if (typeof nom !== 'string') erreurs.push('jardins_sans_vanne : nom illisible (le mettre entre guillemets).');
    else if (jardinExiste(nom, 'jardins_sans_vanne')) {
      sansVanne.add(nom);
      if (rattaches.has(nom)) erreurs.push(`jardins_sans_vanne : ${q(nom)} est aussi rattaché à ${rattaches.get(nom)}.`);
    }
  }

  for (const j of plan.jardins) {
    if (rattaches.has(j.nom) || sansVanne.has(j.nom)) continue;
    if (j.planches.length || j.culturesEntieres) {
      const detail = `planches : ${j.planches.length}${j.culturesEntieres ? `, cultures sur jardin entier : ${j.culturesEntieres}` : ''}`;
      const message = `Planches orphelines : le jardin ${q(j.nom)} n'a pas de vanne (${detail}). Le rattacher, ou l'ajouter à « jardins_sans_vanne ».`;
      erreurs.push(message);
      orphelins.push(message);
    } else avertissements.push(`Le jardin ${q(j.nom)} (sans planche) n'est rattaché à aucune vanne.`);
  }
  if (plan.planchesSansJardin) avertissements.push(`Planches dont le jardin n'est pas dans le plan OTF : ${plan.planchesSansJardin}.`);
  for (const entite of entitesConnues) {
    if (!vues.has(entite)) avertissements.push(`${entite} : dans la liste des vannes mais absente de zones.yaml.`);
  }
  for (const s of systemesUtilises) {
    if (systemes[s] === null && !vannes.every((v: unknown) => !estObjet(v) || v.systeme !== s || (estObjet(v.intensites) && v.intensites[s] !== undefined))) avertissements.push(`systemes : intensité de ${s} non renseignée (nécessaire à l'étape 7).`);
  }
  return bilan;
}
