// Génère exemples/otf-faux/*.json : une ferme ENTIÈREMENT INVENTÉE.
// Aucun nom, aucune surface, aucune culture n'est tiré de la vraie ferme.
// Format des réponses : celui de l'API OTF lu par vendor/module-otf
// (collection { "hydra:member": [...], "count": n }, relations par identifiant,
// semaines ISO « 2027-W14 », largeur de planche en centimètres).
// Relancer : npm run faux-plan:generer
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const SAISON = 2027;
const DOSSIER = path.join(import.meta.dirname, '..', 'exemples', 'otf-faux');
const PLANCHES_PAR_JARDIN = 16;

type Json = Record<string, unknown>;

// 5 zones : 2 serres (abris) de 4 jardins, 3 îlots de plein champ de 4 jardins.
const zonesDef = [
  { nom: 'Tunnel Érable', abri: true },
  { nom: 'Tunnel Frêne', abri: true },
  { nom: 'Îlot Sureau', abri: false },
  { nom: 'Îlot Genêt', abri: false },
  { nom: 'Îlot Bruyère', abri: false },
];

const zones: Json[] = [];
const jardins: Json[] = [];
const planches: Json[] = [];
let idJardin = 0;
let idPlanche = 0;

zonesDef.forEach((z, i) => {
  const idZone = i + 1;
  zones.push({ id: idZone, name: z.nom, area: z.abri ? 1200 : 2400, zoneFill: false });
  const racine = z.nom.split(' ')[1];
  for (let j = 1; j <= 4; j++) {
    idJardin += 1;
    const longueur = z.abri ? 30 : 40;
    const largeur = z.abri ? 9 : 12;
    jardins.push({
      id: idJardin,
      zone: idZone,
      name: `${racine} ${j}`,
      mode: z.abri ? 'greenhouse' : 'garden',
      length: longueur,
      width: largeur,
      area: longueur * largeur,
      zoneFill: false,
    });
    for (let k = 1; k <= PLANCHES_PAR_JARDIN; k++) {
      idPlanche += 1;
      planches.push({
        id: idPlanche,
        plot: idJardin,
        name: String(k),
        length: longueur,
        width: 75, // centimètres
        alleyWidth: k % 8 === 0 ? null : 45, // OTF écrit les champs vides (null)
        area: Math.round(longueur * 0.75 * 100) / 100,
      });
    }
  }
});

const plantes: Json[] = [
  { id: 1, name: 'Tomate' },
  { id: 2, name: 'Salade' },
  { id: 3, name: 'Carotte' },
  { id: 4, name: 'Poireau' },
  { id: 5, name: 'Courge' },
  { id: 6, name: 'Plante-sans-Kc (fictive)' }, // espèce dont le Kc sera inconnu
];

const actions: Json[] = [
  { id: 1, name: 'Semis direct', fqn: 'semis-direct' },
  { id: 2, name: 'Plantation', fqn: 'plantation' },
  { id: 3, name: 'Récolte', fqn: 'recolte' },
  { id: 4, name: 'Action libre', fqn: null },
];

// Séries : jardin (numéro global), planches visées (1 à n), plante, geste, semaine du geste, récolte.
const seriesDef = [
  { nom: 'Tomate précoce', jardin: 1, de: 1, a: 8, plante: 1, geste: 2, semaine: 14, recolte: [24, 36] },
  { nom: 'Tomate tardive', jardin: 2, de: 1, a: 8, plante: 1, geste: 2, semaine: 18, recolte: [28, 40] },
  { nom: 'Salade de printemps', jardin: 3, de: 1, a: 4, plante: 2, geste: 2, semaine: 10, recolte: [16, 19] },
  // Même planches que la série précédente, plus tard : deux cultures sur une planche.
  { nom: 'Salade d\'été', jardin: 3, de: 3, a: 4, plante: 2, geste: 2, semaine: 22, recolte: [26, 30] },
  { nom: 'Carotte de saison', jardin: 9, de: 1, a: 6, plante: 3, geste: 1, semaine: 16, recolte: [27, 33] },
  { nom: 'Poireau d\'automne', jardin: 10, de: 1, a: 8, plante: 4, geste: 2, semaine: 20, recolte: [40, 48] },
  { nom: 'Courge de garde', jardin: 13, de: 1, a: 10, plante: 5, geste: 1, semaine: 21, recolte: [36, 41] },
  { nom: 'Culture d\'essai sans Kc', jardin: 14, de: 1, a: 3, plante: 6, geste: 1, semaine: 19, recolte: [30, 32] },
];
// Le jardin 5 (premier du Tunnel Frêne) et tous les autres non cités restent vides.

const sem = (n: number) => `${SAISON}-W${String(n).padStart(2, '0')}`;
const plage = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => sem(a + i));

const series: Json[] = [];
const emplacements: Json[] = [];
const taches: Json[] = [];
let idPlace = 0;
let idTache = 0;

seriesDef.forEach((s, i) => {
  const idSerie = i + 1;
  const idCulture = idSerie;
  const [r1, r2] = s.recolte as [number, number];
  series.push({
    id: idSerie,
    name: s.nom,
    season: SAISON,
    use: 'bed',
    cycle: 'annual',
    cultivations: [
      {
        id: idCulture,
        plant: s.plante,
        harvestWeeks: plage(r1, r2),
        harvestWeeksExpected: plage(r1, r2),
      },
    ],
  });
  for (let k = s.de; k <= s.a; k++) {
    idPlace += 1;
    emplacements.push({
      id: idPlace,
      series: idSerie,
      bed: (s.jardin - 1) * PLANCHES_PAR_JARDIN + k,
      length: 30,
    });
  }
  idTache += 1;
  const faite = s.semaine <= 20;
  taches.push({
    id: idTache,
    action: s.geste,
    series: idSerie,
    cultivation: idCulture,
    plannedWeek: sem(s.semaine),
    doneWeek: faite ? sem(s.semaine) : null,
    status: faite ? 'done' : 'todo',
  });
  idTache += 1;
  taches.push({
    id: idTache,
    action: 3,
    series: idSerie,
    cultivation: idCulture,
    plannedWeek: sem(r1),
    doneWeek: null,
    status: 'todo',
  });
});
// Une tâche sans série (ne doit pas être comptée comme semis ni plantation).
idTache += 1;
taches.push({ id: idTache, action: 4, series: null, cultivation: null, plannedWeek: sem(12), doneWeek: sem(12), status: 'done' });

const liste = (membres: Json[]) => ({ 'hydra:member': membres, count: membres.length });

const fichiers: Record<string, unknown> = {
  me: { id: 1, name: 'Ferme d\'essai (fictive)', legalCity: 'Ville-Exemple', legalPostcode: '00000', legalCountry: 'FR' },
  configuration: { seasonFirst: 2026, seasonLast: SAISON },
  zoneList: liste(zones),
  plotList: liste(jardins),
  bedList: liste(planches),
  plantList: liste(plantes),
  actionList: liste(actions),
  seriesList: liste(series),
  placeList: liste(emplacements),
  taskList: liste(taches),
};

mkdirSync(DOSSIER, { recursive: true });
for (const [nom, contenu] of Object.entries(fichiers)) {
  writeFileSync(path.join(DOSSIER, `${nom}.json`), JSON.stringify(contenu, null, 2) + '\n', 'utf8');
}
console.log(`Faux plan écrit dans ${DOSSIER} (${Object.keys(fichiers).length} fichiers).`);
