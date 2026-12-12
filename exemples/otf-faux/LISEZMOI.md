# Faux plan OTF

Ferme **entièrement inventée** (aucune donnée réelle). Un fichier JSON par route de `docs/SPEC.md` § 3 :
`me`, `configuration`, `zoneList`, `plotList`, `bedList`, `plantList`, `actionList`, `actionMethodList`, `seriesList`, `placeList`, `taskList`.
Saison : 2027.

Contenu : 5 zones (2 tunnels de 4 jardins, 3 îlots de plein champ de 4 jardins), 20 jardins, 16 planches par jardin (320),
8 espèces, 11 séries, 10 méthodes de travail. Cas pièges : planches vides (la plupart), une espèce sans Kc (« Plante-sans-Kc »),
deux séries sur les mêmes planches (« Salade de printemps » puis « Salade d'été », planches 3 et 4 du jardin « Érable 3 »), `alleyWidth` nul sur certaines planches, tâche sans série, engrais vert sans récolte (« Phacélie d'automne »), culture sur jardin entier (« Fève sur jardin entier », Frêne 2, 200 m²), série sans tâche de semis ni de plantation (« Salade sans tâche », Frêne 1, semaines prévues 40 à 45). Chaque série porte `bedStartCalculated` / `bedStopCalculated` (semaine + (année − saison) × 100).

Interventions « Irrigation » et « Protection » (méthodes de `docs/PROPOSITION-SYSTEMES.md`) : reprise à l'aspersion puis goutte-à-goutte et bâche d'ensilage (Tomate précoce), toile tissée et intervention à deux systèmes (Tomate tardive), paille puis retrait (Salade de printemps), méthode absente de la table (Salade d'été), micro-aspersion à date prévue (Carotte), reprise commencée le 10 juin (Poireau). Les champs `doneDate` / `plannedDate` sont des noms supposés, à confirmer.

Ne pas modifier à la main : relancer `npm run faux-plan:generer`.
