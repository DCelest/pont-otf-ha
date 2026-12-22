# PROPOSITION-CARTE : l'arrosage sur un écran de Home Assistant (étape 5b)

22/12/2026. À valider par le maraîcher. Tout exemple est inventé.

## Deux écrans, deux questions
| Écran | Répond à | État |
| --- | --- | --- |
| **Plan des jardins** | « Qu'est-ce qui arrose maintenant ? » Vannes ouvertes, prochain départ, Kc et culture par jardin | Existe déjà : carte sur mesure, réalisée le 13/12 hors de ce dépôt. Sa disposition est privée. |
| **Plan de la semaine** | « Qu'est-ce qui est prévu, et pourquoi ? » Jours, heures, durées, besoin, alertes, réglages | Proposé ici : `docs/ha/carte_irrigation.exemple.yaml` |

L'étape 5b du PLAN visait le premier écran. Il est fait ; ce document le constate et propose le second, demandé le 22/12.

## Le tableau de bord proposé
- **Où on en est** : à blanc ou en réel, période, plan validé ou non, état du pont, alertes, bouton « Recalculer le plan ».
- **Plan proposé** : une ligne par programme (jours, heure, minutes par station). Dessous, une ligne par vanne : besoin, ETM, pluie utile, remplissage du sol, nombre et durée des arrosages.
- **Réglages** : les entités de la rubrique « Configuration » du pont, rangées par sujet, et « Revenir au fichier ».

## Choix
- **Cartes natives seulement** : rien à installer ni à mettre à jour.
- **Affichage seul pour l'eau** : aucune vanne, aucun programme Solem. « Valider » reste dans la notification.
- **Mode à blanc montré, pas modifiable** : un doigt qui glisse ne doit pas passer en réel.
- Les deux boutons demandent une confirmation.
- Une valeur inconnue s'affiche « ? », jamais 0.
- C'est le plan **proposé**, pas une lecture de ce que Solem fera : le haut de l'écran le dit.

## Questions
| N° | Question | Réponse par défaut |
| --- | --- | --- |
| 1 | Un tableau de bord à part, ou une vue ajoutée à celui qui existe ? | à part |
| 2 | Mettre la carte du plan des jardins dans ce tableau de bord ? | non : elle reste où elle est |
| 3 | Les réglages visibles par tous ceux qui ouvrent l'écran ? | oui ; rien ne part sans « Valider » |
| 4 | Ajouter un bouton « Valider » à l'écran ? | non |
