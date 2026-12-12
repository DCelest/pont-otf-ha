# Faux plan OTF

Ferme **entièrement inventée** (aucune donnée réelle). Un fichier JSON par route de `docs/SPEC.md` § 3 :
`me`, `configuration`, `zoneList`, `plotList`, `bedList`, `plantList`, `actionList`, `seriesList`, `placeList`, `taskList`.
Saison : 2027.

Contenu : 5 zones (2 tunnels de 4 jardins, 3 îlots de plein champ de 4 jardins), 20 jardins, 16 planches par jardin (320),
6 espèces, 8 séries. Cas pièges : planches vides (la plupart), une espèce sans Kc (« Plante-sans-Kc »),
deux séries sur les mêmes planches (« Salade de printemps » puis « Salade d'été », planches 3 et 4 du jardin « Érable 3 »), `alleyWidth` nul sur certaines planches, tâche sans série.

Ne pas modifier à la main : relancer `npm run faux-plan:generer`.
