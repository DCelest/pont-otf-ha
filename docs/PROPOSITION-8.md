# PROPOSITION-8 : régler l'arrosage depuis Home Assistant

22/12/2026, lot 28. **Faite au lot 29 (version 0.10.0) avec les réponses par défaut du § 8** ; une autre réponse du maraîcher l'emporte.
Écarts avec ce texte : fichier `donnees/reglages-<environnement>.json` ; la durée max va jusqu'à 235 min (240 moins la pause d'ouverture de vanne), ou plus si le fichier dit plus ; plage jamais réglée affichée 00:00 ; plage active avec `choix_jours: declare` : refusée, pas de plan ; faite avant la semaine à blanc (question 9), à la demande de travail du 22/12.
 Suite de `docs/PROPOSITION-7.md` § 5. Tout exemple est inventé ou générique.

## 0. En bref
- Les réglages de tous les jours deviennent des entités de l'appareil « Pont OTF » dans HA : heures, plage interdite, jours interdits, durées max, écarts max, ordre, surfaces.
- Le fichier donne la valeur de départ. La valeur réglée dans HA **passe devant** et est gardée par le pont.
- Ce qui dit **où** va l'eau (noms, stations, intensités) reste dans les fichiers.
- Un réglage changé compte au **prochain calcul**. Il n'envoie jamais rien à Solem.
- **Point à bien comprendre** : une plage interdite réglée ici agit sur le plan **proposé**. Tant qu'un plan conforme n'est pas validé et envoyé, Solem garde ses anciens horaires, même dans la plage interdite (§ 3).

## 1. Les réglages proposés

| Réglage | Entité MQTT | Bornes | Aujourd'hui dans |
| --- | --- | --- | --- |
| Début de la chaîne de jour | `time` | avec « heure limite » : début < limite | `solem.yaml`, `enchainement: debut` |
| Heure limite du jour | `time` | pas après le début de nuit | `enchainement: heure_limite` |
| Début et fin de nuit | 2 `time` | fin de nuit pas après le début du jour | `enchainement: nuit` |
| Plage interdite : de, à, active | 2 `time` + 1 `switch` | de ≠ à ; peut passer minuit | nouveau |
| Jours interdits | 7 `switch` | au moins un jour permis | `frequence: jours_interdits` |
| Écart max par système | `number` | 1 à 7 jours | `frequence: systemes` |
| Durée max par programme | `number` | `minutes_min` à 240 min | `programmes: minutes_max` |
| Ordre du jour, ordre de la nuit | un `select` par rang | chaque programme une seule fois | `enchainement: ordre` |
| Surface des lignes par verger | `number` | plus de 0, au plus `surface_m2` | `zones.yaml`, `surface_lignes_m2` |
| Revenir au fichier | `button` | tous les réglages d'un coup | nouveau |

- La dose max et la réserve du sol attendront : elles demandent un essai au champ, pas un curseur.
- Seuls les réglages **utilisés** sont montrés : pas de chaîne de nuit, pas d'entités de nuit. Avec `choix_jours: declare`, ni jours interdits ni écarts.
- Surfaces : seules les lignes d'arbres sont proposées. La surface des planches vient d'OTF : elle se corrige dans OTF.

### Type des heures
D'après la documentation de HA (lue le 22/12), l'entité MQTT `time` existe depuis **HA 2026.5** ; `text` depuis 2022.12, `select` depuis 2021.7, `number` depuis 2021.2.
**Par défaut : `time`** (vrai sélecteur d'heure). HA plus ancien : `text`, contrôlé au format HH:MM. Le package du plan ne demande que HA 2025.6 : la version de HA de la ferme est à vérifier avant 8a.

## 2. Ce qui reste dans les fichiers
- `solem.yaml` : interrupteurs, noms exacts des programmes, stations, capteurs, exclusions, `choix_jours`, `minutes_min`, seuils du mercredi, infiltration.
- `zones.yaml` : vannes, jardins, systèmes, **intensités**, `surface_m2`, semis directs. (Suite du lot 29, 0.11.0 : la durée de la levée, le type d'arrosage par programme et l'option engrais verts se règlent aussi dans HA.)
- `especes.yaml`, `methodes.yaml`, `sol.yaml` : rien ne bouge.
- `.env` : jamais dans HA.

Raison : une erreur dans ces lignes enverrait l'eau au mauvais endroit, ou une durée fausse sans que cela se voie.

## 3. La plage interdite (restriction d'eau)
- Aucun arrosage du plan, de jour ou de nuit, ne touche la plage. Un programme à cheval sur le bord est refusé.
- La chaîne reste d'une traite : le pont **ne la coupe pas** autour de la plage.
- Si elle ne tient pas, le pont essaie d'abord un jour de plus, comme aujourd'hui. Sinon : pas de proposition, et une alerte qui donne les minutes en trop.
- Le pont ne déplace pas l'heure de début tout seul. L'alerte dit l'heure qui irait, le maraîcher la règle.
- Exemple inventé : plage de 10:00 à 18:00, début à 09:00, chaîne de 98 min. Fin à 10:38 : refusé, 38 min de trop. L'alerte dit « début à 08:22 au plus tard ».

**Ce que ce réglage ne fait pas** : il n'arrête pas Solem. Un plan refusé ou pas validé laisse les anciens horaires en place. Le pont lit déjà les vrais départs dans l'historique de HA : il alertera « Solem arrose encore dans la plage interdite » avec le nom du programme. Le changement reste au maraîcher.
Un arrosage à la main n'est pas empêché non plus. Le maraîcher reste responsable du respect de l'arrêté.

## 4. Comment ça marche
1. Le pont publie chaque entité (discovery) et sa valeur (message retenu).
2. HA écrit la nouvelle valeur sur un sujet du pont, par exemple `pont-otf/reglage/heure_limite/set`.
3. Le pont contrôle la valeur **seule**, puis **avec les autres** (mêmes contrôles que pour le fichier).
4. Acceptée : gardée dans `donnees/reglages.json`, puis republiée. Refusée : l'ancienne valeur est republiée, et la raison est dans les alertes.
5. Au calcul suivant : fichier, puis réglages HA par-dessus, puis contrôle complet. Une erreur : pas de plan, jamais une valeur devinée.

Règles :
- Le pont n'écoute que ses propres sujets, et seulement les réglages qu'il a publiés. Un message **retenu** sur un sujet `…/set` est ignoré, comme pour le bouton : sinon un vieux réglage reviendrait à chaque connexion.
- Il n'écrit jamais sur un sujet `…/set`. La liste des sujets permis (`src/publication/sujets.ts`) s'ouvre aux nouvelles entités, une par une, avec des tests.
- Un réglage vide n'existe pas : on revient au fichier avec le bouton.
- Aucun calcul n'est lancé par un réglage : on touche « Recalculer le plan » si on ne veut pas attendre.

### Changer plusieurs réglages liés
Échanger deux programmes demande deux gestes : entre les deux, un programme est en double.
**Par défaut** : les réglages d'ordre sont acceptés un par un et marqués « incomplet ». Le dernier ordre complet sert tant que le nouveau ne l'est pas, et une alerte le dit. Même règle pour les heures, qui se contrôlent entre elles.

### Le plan en attente
- PROPOSITION-7 dit : un réglage changé ne modifie pas le plan en attente. On garde cette règle.
- **Une exception proposée** : plage interdite, jours interdits, heure limite, début et fin de nuit. Si l'un change après le calcul, « Valider » n'envoie pas l'ancien plan et demande un recalcul. Sinon on enverrait un plan qu'on vient d'interdire.
- Cette exception **touche le chemin d'envoi** (un refus de plus, aucun envoi de plus) : session à part, avec relecture.
- La notification du plan suivant dit les réglages changés : « Heure limite : 20:00 → 19:00 ».

## 5. Migration
- Mise à jour du pont seule : rien ne change, les valeurs des fichiers s'affichent dans HA.
- Rien à recopier dans `config/`. Les fichiers restent valables et restent le secours.
- Si le fichier change après un réglage dans HA, HA passe toujours devant ; l'alerte dit « le fichier dit 20:00, HA dit 19:00 ».
- Programme ajouté ou renommé dans `solem.yaml` : l'ordre réglé dans HA ne colle plus. Il est mis de côté, celui du fichier sert, et c'est dit.
- Retour à une version plus ancienne : elle ignore `donnees/reglages.json` et ne lit que le fichier. **Une plage interdite réglée seulement dans HA serait alors perdue** : la recopier aussi dans le fichier.
- `donnees/` entre dans la sauvegarde du NAS. Les identifiants des entités sont fixés dès 8a, pour ne pas migrer deux fois.

## 6. Risques

| Risque | Parade |
| --- | --- |
| Croire que la plage interdite arrête Solem | dit dans le nom de l'entité, la doc et une alerte (§ 3) |
| Un doigt qui glisse sur le téléphone | bornes ; la notification liste les changements ; rien ne part sans « Valider » |
| Un autre appareil du réseau écrit sur les sujets | mêmes bornes, rien ne part sans « Valider » ; droits du broker limités si possible |
| Une automatisation HA change un réglage en boucle | écriture du fichier au plus une fois par seconde, dernier changement daté |
| Fichier `reglages.json` abîmé | mis de côté, alerte, **pas de plan** tant que le maraîcher n'a pas vu : la plage interdite était peut-être dedans |
| Surface des lignes changée | la durée change, et le bilan relit ses derniers jours avec la nouvelle surface : dit dans l'alerte |
| Trop d'entités | rangées dans « Configuration » de l'appareil, seulement celles utilisées |

## 7. Découpage

| Session | Contenu | Envoi réel touché | Relecture |
| --- | --- | --- | --- |
| **8a** | Socle : lire, contrôler, garder, republier. Un seul réglage : l'heure limite. Bouton « Revenir au fichier » | non | oui (le pont écoute de nouveaux sujets) |
| **8b** | Heures, jours interdits, plage interdite, alerte « Solem arrose encore dans la plage » | non | non |
| **8c** | Écarts max, durées max, ordre, surfaces des lignes | non | non |
| **8d** | « Valider » refuse un plan d'avant une nouvelle interdiction ; réglages changés dans la notification | **oui** (un refus de plus) | oui |

**Tant que 8d n'est pas fait**, après un nouvel interdit : toucher « Refuser », puis « Recalculer le plan ».
**Avant 8a** : la semaine à blanc de la 0.8.0 ou plus, et ses retours. Changer les réglages et la méthode en même temps rendrait les écarts illisibles.

## 8. Questions au maraîcher

| N° | Question | Réponse par défaut |
| --- | --- | --- |
| 1 | HA passe-t-il devant le fichier ? | oui, avec un bouton « Revenir au fichier » |
| 2 | La plage interdite est-elle la même tous les jours ? | oui, une seule plage par jour |
| 3 | Vaut-elle aussi pour les vergers la nuit, et pour le goutte-à-goutte ? | oui, pour tout (l'arrêté peut exempter le goutte-à-goutte : à lire) |
| 4 | Si la chaîne ne tient pas : refuser, ou déplacer le début tout seul ? | refuser et dire l'heure qui irait |
| 5 | Une nouvelle interdiction bloque-t-elle le plan déjà proposé ? | oui (8d) |
| 6 | Qui peut changer les réglages ? | tous ceux qui ont accès à HA ; « Valider » reste le verrou |
| 7 | Durée max : un réglage par programme, ou par vanne ? | par programme, comme dans le fichier |
| 8 | HA est-il en 2026.5 ou plus ? | supposé oui ; sinon `text` à la place de `time` |
| 9 | Commencer avant ou après la semaine à blanc ? | après |

## 9. Sources
Documentation de Home Assistant, lue sur le web le 22/12/2026 : `home-assistant.io/integrations/` `time.mqtt`, `number.mqtt`, `select.mqtt`, `text.mqtt`, `switch.mqtt`. Code du pont : `src/publication/bouton.ts`, `sujets.ts`, `src/plan/solem.ts`, `src/zones/valider.ts`.
