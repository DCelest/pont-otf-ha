# PROPOSITION-7 : le pont choisit aussi les jours (programme complet)

22/12/2026, lot 27. **Validée par le maraîcher le 22/12** avec les réponses par défaut, sauf les vergers (besoin sur les seules lignes d'arbres, au lieu de `part_arrosee` 0,5) et la micro-aspersion (elle suit les semis directs, pas un jardin fixe). **27b fait** (version 0.6.0) : le bloc `enchainement` garde sa forme du lot 26, la dose max vide est calculée. **27c fait** (version 0.7.0) : bloc `enchainement: nuit`, et `surface_lignes_m2` dans `zones.yaml` à la place de `part_arrosee` ; les vrais départs lus pour le bilan restent à faire. Suite de `docs/PROPOSITION-6.md` (§ 3, 4 et 10). Les noms et chiffres de la ferme sont dans un fichier privé. Ici, tout exemple est inventé ou générique.

## 0. En bref
- Le pont calcule **jours + heures + durées** de chaque programme Solem. Le maraîcher ne déclare plus les jours.
- Il propose, HA envoie, **toujours après Valider**. Le pont ne commande toujours rien.
- Une **chaîne de jour** (serres, puis plein champ) et une **chaîne de nuit** (vergers), sans pause et sans chevauchement.
- L'intégration Solem accepte tout cela en un seul appel. Seules les **durées** ont été essayées en vrai.
- Deux nouvelles règles importantes : un programme part **complet ou pas du tout** (§ 4.3), et une heure de nuit après minuit compte pour **le jour suivant** (§ 3.3).

## 1. Ce que l'intégration Solem accepte
Source : dépôt public `antitoine/ha-solem-irrigation`, version **0.12.2**, commit `e51d5c3ca6978612927becdc6a93e2c9531a9292`, lu sur le web le 22/12 (aucun appel au service). Fichiers dans `custom_components/solem_irrigation/`. La version installée dans HA est **à vérifier** (0.12.0 au moins, puisque le service y est apparu : `CHANGELOG.md`, 0.12.0).

### 1.1 Les champs de `set_program_schedule`
| Champ | Accepté | Où |
| --- | --- | --- |
| `schedule_type` | `weekly`, `even_days`, `odd_days`, `odd_days_not_31`, `interval` | `services.yaml:68-78`, `switch.py:98-102` |
| `weekdays` | liste `mon`…`sun`, **au moins un jour** ; seulement en `weekly` | `services.yaml:79-92`, `schedule.py:558-566` |
| `every_days`, `offset_days` | 1 à 31 ; 0 à 30 et plus petit que `every_days` ; seulement en `interval` | `schedule.py:546-556`, `575-580` |
| `start_times` | 8 heures au plus, `HH:MM`, triées, doublons retirés ; 24:00 refusé | `schedule.py:65`, `127-136`, `589-594` |
| `durations` | station → minutes, 0 à 720 ; station non citée = inchangée | `schedule.py:68`, `597-619` ; `switch.py:81` |
| `water_budget` | 0 à 300 % ; **multiplie les durées** | `schedule.py:494-498`, `309` |
| `enabled` | vrai ou faux (§ 1.3) | `switch.py:117`, `coordinator.py:1819-1837` |
| `push` | vrai par défaut ; faux = gardé dans MySOLEM, pas envoyé au module | `switch.py:121`, `coordinator.py:1771-1772` |

Tous ces champs passent **dans le même appel** (`switch.py:299-317`). Un champ non donné reste tel quel (`schedule.py:487-488`).

### 1.2 Jours fixes ou « tous les N jours » ?
**Réponse par défaut : toujours `weekly` avec `weekdays`.**
- `interval` est ancré sur l'instant de l'appel (`schedule.py:583`) : chaque envoi décale les jours. Renvoyer le même plan ne donne donc pas le même résultat.
- `weekly` ne dépend pas du moment de l'envoi. Un plan déjà en place n'est ni réécrit ni renvoyé (`coordinator.py:1719-1729`).

### 1.3 Pièges trouvés dans le code
1. **Ne jamais utiliser `enabled`.** Un programme « désactivé » est un programme `weekly` sans aucun jour (`schedule.py:440-450`). Réactivé sans souvenir de ses anciens jours, il part **tous les jours** (`schedule.py:453-469`).
2. **Envoyer des jours réactive un programme désactivé à la main** : c'est la conséquence du point 1. HA doit donc regarder avant d'envoyer (§ 4.4).
3. **Besoin nul** : `weekdays: []` est refusé. On envoie **0 min** à toutes les stations du programme.
4. **Pause entre stations** (`timeBetweenStations`, `schedule.py:297`, `323`) : un réglage Solem que le service ne change pas et que le résumé des programmes ne montre pas. Non nulle, elle allonge le programme et fait chevaucher la chaîne. À vérifier dans l'appli : **0**.
5. **`water_budget` autre que 100 %** : les durées réelles changent, la chaîne devient fausse. Le pont envoie toujours 100.
6. **Ordre des stations** : par numéro, l'une après l'autre (`schedule.py:302`). La chaîne actuelle est donc juste sur ce point.

### 1.4 Envoi et quota
- L'appel enregistre dans MySOLEM, puis pousse vers le module **90 s après la dernière modification** (`const.py:104`, `coordinator.py:1876-1902`). Deux programmes du même programmateur envoyés à la suite ne coûtent donc **qu'un** envoi.
- « 10 par jour » n'est pas un blocage : c'est un **avertissement** de l'intégration, compté **par programmateur** (`const.py:106`, `coordinator.py:1962-1974`). La vraie limite de Solem pour nos modules n'est pas connue ; le README cite 30 par jour pour un autre modèle (LR-AG).
- Chaque modification crée une sauvegarde automatique ; les 10 dernières sont gardées (`const.py:110-111`). Notre `create_backup` nommé n'est jamais effacé par l'intégration : on le garde.
- Un envoi vers le module peut échouer **après** un appel réussi : c'est seulement écrit dans le journal de HA (`coordinator.py:1890-1898`).

### 1.5 Nouveau : HA sait lire les programmes
PROPOSITION-6 disait que HA ne lit ni les jours ni les heures. **Ce n'est plus vrai depuis la 0.12.0** : un capteur *Schedule* par programmateur donne chaque programme (`days`, `start_times`, `durations`, `water_budget`, `enabled`) et `pending_push`, vrai tant que le module n'a pas tout reçu (`schedule.py:386-419`, `coordinator.py:1438-1527`). On peut donc **vérifier après l'envoi** et connaître les vrais départs.

### 1.6 Essayé ou non
| Quoi | État |
| --- | --- |
| `durations` seules | **essayé en vrai le 20/12** : seules les stations citées changent, vu dans le programmateur en 2 à 3 min |
| `start_times`, `schedule_type` + `weekdays`, `water_budget` | **jamais essayés**, lus dans le code seulement |
| `create_backup`, capteur *Schedule*, `pending_push` | **jamais essayés** par nous |
| Programme qui passe minuit dans le module | l'intégration le prévoit (`schedule.py:257`) ; **jamais vu en vrai** |

## 2. Combien de jours par semaine ?
Un programme Solem a un seul calendrier pour toutes ses stations. On choisit donc le nombre de jours sur la **station la plus exigeante**, puis on ajuste les autres par la durée.

### 2.1 La règle
Pour chaque station (besoin `B` en mm, intensité `I` en mm/h, un départ par jour d'arrosage) :
1. **Jours pour la dose** = `B / dose max par arrosage`, arrondi au-dessus.
2. **Jours pour le sol** = `7 × ETM du jour / (RAW − cible)`, arrondi au-dessus : entre deux arrosages, le sol ne doit pas dépasser l'eau facile.
3. **Jours pour l'écart** = `7 / écart max entre deux arrosages`, arrondi au-dessus (§ 2.3).
4. Nombre de jours = le plus grand des trois. Mais si les arrosages deviennent plus petits que la **dose mini**, on enlève des jours (jamais sous le point 1).

Nombre de jours du **programme** = le plus grand de ses stations dont le besoin n'est pas nul. Durée de chaque station = `B / (I × nombre de jours) × 60`, avec le plancher et le plafond actuels.

5. **La journée doit suffire** : si la chaîne dépasse l'heure limite, on ajoute un jour au plein champ, puis aux serres, et on recalcule. À 7 jours et toujours trop long : aucune proposition de jours ni d'heures, alerte.
6. **Vérification** : la semaine est rejouée par `suivre()`. S'il reste des jours au-delà de la RAW, un jour de plus est essayé ; sinon alerte « plan juste », comme aujourd'hui.

### 2.2 Dose max par arrosage
Le sol absorbe lentement. Vitesse d'infiltration de base (FAO, *Irrigation Water Management, Training Manual 5*, annexe 2, tableau 7) : limon 10 à 20 mm/h, **limon argileux 5 à 10 mm/h**, argile 1 à 5 mm/h. Au-dessus, l'eau reste en surface.

Avec 7,5 mm/h (milieu de la classe) et **5 mm** d'eau tolérés en surface : `dose max = 5 / (1 − 7,5 / I)`. Les 5 mm sont une **hypothèse sans source**, à régler par un essai : arroser et noter quand les flaques apparaissent.

| Système | Intensité (exemple) | Dose max calculée | Durée |
| --- | --- | --- | --- |
| Aspersion | 10 mm/h | 20 mm | 120 min |
| Pendulaire (serre) | 12 mm/h | 13 mm | 67 min |
| Goutte-à-goutte planche | 18 mm/h | 8,6 mm | 29 min |
| Micro-aspersion | 34 mm/h | 6,4 mm | **11 min** |

La dose retenue est la plus petite entre ce tableau et `minutes_max`. Le goutte-à-goutte mouille des bandes et non toute la surface : son chiffre est un repère. Une fiche d'Agrobio Bretagne (2017) donne pour l'argile une perméabilité moyenne bien plus basse (0,5 mm/h) : raison de plus pour faire l'essai.

**Fortes doses** : au-delà de la dose max, on ajoute des **jours**. Si 7 jours ne suffisent pas, une **deuxième vague** le même jour est possible (`start_times` accepte 8 heures), mais pas au premier lot : alerte « besoin non couvert ».

### 2.3 Valeurs par défaut par type
| Type | Écart max entre deux arrosages | Jours par semaine au moins | Dose mini |
| --- | --- | --- | --- |
| Serre, pendulaire | 2 jours | 4 | 3 mm |
| Plein champ, aspersion ou micro-aspersion | 3 jours | 3 | 5 mm (micro 3) |
| Goutte-à-goutte sur planche | 2 jours | 4 | 2 mm |
| Verger, goutte-à-goutte | 7 jours | 1 | 5 mm |

D'où viennent ces écarts :
- FAO-56, tableau 22 : part d'eau facile `p` et racines. Laitue 0,30 et 0,3 à 0,5 m ; tomate 0,40 et 0,7 à 1,5 m ; carotte 0,35 et 0,5 à 1,0 m ; céleri 0,20 ; pommier 0,50 et 1,0 à 2,0 m. FAO-56 conseille de baisser `p` de 5 à 10 % en sol argileux.
- Le pont utilise un `p` de 0,5 pour tous. **C'est trop optimiste pour une laitue** : 30 cm de racines × 1,8 mm/cm (sol argilo-limoneux 1,7 à 2 mm/cm, fiche Agrobio Bretagne) × 0,30 = 16 mm d'eau facile. À 4 mm/jour et en gardant la moitié de marge, cela fait **2 jours**.
- Les légumes à racines courtes imposent donc l'écart, pas la réserve de 80 mm. Les écarts du tableau et les doses mini sont **notre choix**, déduit de ces chiffres. Aucune fréquence chiffrée du CRIIAM n'a été trouvée ; je ne lui attribue rien.
- **Semis et jeunes plants** : non couverts. Ils demandent de petits arrosages quotidiens, à faire à la main comme aujourd'hui.

### 2.4 Quels jours ?
Table fixe, où chaque ligne contient la précédente :

| Nombre | Jours |
| --- | --- |
| 1 | lun |
| 2 | lun, jeu |
| 3 | lun, jeu, sam |
| 4 | lun, mar, jeu, sam |
| 5 | lun, mar, jeu, ven, sam |
| 6 | lun à sam |
| 7 | tous |

Intérêt : si les programmes qui arrosent le plus souvent sont **en tête de chaîne**, les jours creux coupent seulement la fin de la chaîne. La pompe tourne toujours d'une traite. Dans le cas contraire, il y a un trou (jamais un chevauchement), signalé en information.

### 2.5 Exemple (inventé)
Plein champ, ET0 5 mm/j, Kc 0,9, pluie prévue 10 mm (moitié comptée), sol à la cible : besoin 26,5 mm. Aspersion 10 mm/h, plafond 40 min (6,7 mm). Dose : 4 jours. Sol (RAW 40, cible 20) : 2 jours. Écart : 3 jours. → **4 jours × 40 min**. Une station voisine qui n'a besoin que de 13 mm reçoit 4 × 20 min.

## 3. Les deux chaînes
### 3.1 Chaîne de jour
Inchangée (§ 10 de PROPOSITION-6) : ordre déclaré, départ = fin du précédent, **marge 0**, heure limite. Le programme de chaque jour a la même heure de départ toute la semaine : Solem n'accepte pas une heure par jour.

### 3.2 Chaîne de nuit (vergers)
- Programmes **secondaires**, un par programmateur. Fin de `observation_seulement`.
- Début **22:00**, fin au plus tard **05:30** (avant le lever du soleil en été), soit 450 min. Marge 0. Les deux sont réglables.
- Même règle de fréquence. Tous les vergers prennent les mêmes nuits (le plus exigeant décide).
- Pas de nuit du **dimanche au lundi** : c'est le moment où le plan change. Donc 6 nuits au plus.
- **Contrôle croisé** : la chaîne de nuit doit finir avant le début de la chaîne de jour, et commencer après son heure limite. Sinon aucune heure proposée. Ce contrôle évite aussi que deux programmes d'un même programmateur se chevauchent.

### 3.3 Le piège de minuit
Le jour d'un programme Solem est celui de son **heure de départ**. Si le 2ᵉ verger démarre à 00:08, la « nuit de lundi » commence pour lui **mardi**. Le pont doit donc envoyer `mon` au premier et `tue` au second.
- La notification parle toujours de « nuit de lundi à mardi ».
- Une durée changée le mercredi peut faire passer un départ de l'autre côté de minuit : jours et heures sont alors recalculés **ensemble**, jamais l'un sans l'autre.
- **Autre solution, plus simple** : un seul verger par nuit, tous à 22:00. Pas de minuit, pas de chaîne, une erreur de durée ne gêne personne. Limite : 2 nuits par verger et par semaine s'ils sont trois. Repli si l'essai de la chaîne se passe mal.

### 3.4 Verger : combien d'eau ?
Aujourd'hui, Kc et intensité portent sur toute la bande, prairie comprise. Le besoin calculé dépasse donc largement les durées habituelles. Il faut décider ce qu'on nourrit : les arbres, ou les arbres et la prairie. Proposition : un réglage **`part_arrosee`** (0 à 1) qui multiplie le besoin ; **0,5 par défaut**, valeur de prudence sans source. Plafond 150 min par nuit pour commencer.

## 4. Réglages, migration et envoi
### 4.1 `config/solem.yaml`
| Disparaît | Reste | Nouveau |
| --- | --- | --- |
| `departs` (heures et jours) | noms exacts, interrupteurs, stations | `choix_jours: pont` ou `declare` |
| `observation_seulement` des vergers | `minutes_min`, `minutes_max`, `ouverture_max_min` | `chaine: jour` ou `nuit` par programme |
| `exclus` pour les vergers | `ordre`, `marge_min`, `heure_limite` | début et fin de la chaîne de nuit |
| | `exclus` (programme à ne jamais toucher) | écart max, dose max, dose mini par type ; jours interdits ; `part_arrosee` |

```yaml
choix_jours: pont            # « declare » : comme avant, avec « departs »
enchainement:
  jour: { debut: "09:00", fin: "20:00", marge_min: 0, ordre: [ … ] }
  nuit: { debut: "22:00", fin: "05:30", marge_min: 0, ordre: [ … ] }
frequence:
  jours_interdits: []        # par exemple [dim]
  aspersion: { ecart_max_jours: 3, dose_max_mm: 20, dose_min_mm: 5 }
```

### 4.2 Migration sans perte
1. Copie datée de l'ancien fichier. `departs` peut rester : **ignoré** en `pont`, relu en `declare`. Retour en arrière = une ligne.
2. **Attention, le bilan du sol utilise `departs`** : une vanne indisponible à l'heure d'un départ rend le jour inconnu (`src/sol/arrosages.ts`). Sans `departs`, il faut les vrais départs. Proposition : le pont **lit** le capteur *Schedule* de HA (un `GET` d'état, route à ajouter à la liste blanche). Repli s'il est illisible : toute indisponibilité ce jour-là rend le jour inconnu, règle déjà en place pour une vanne sans départs.
3. L'ancien format sans `choix_jours` est lu comme `declare` : une mise à jour du pont seule ne change rien.

### 4.3 Complet ou pas du tout
Aujourd'hui, une station sans proposition garde sa durée. **Avec les jours, c'est dangereux** : passer de 6 à 3 jours diviserait son eau par deux sans le dire. Règle :
- une station **inconnue** ou **écartée par le filtre** → le programme entier n'est pas envoyé, et la raison est dite ;
- le filtre autorise donc un programme en citant **toutes** ses stations ;
- un programme connu mais non envoyé arrose encore à ses anciens jours et heures : **aucune heure n'est alors envoyée pour sa chaîne**, sauf s'il est inactif. *Réalisé (27d) : sauf aussi s'il est écarté par le filtre ou désactivé à la main ; le message prévient (DECISIONS, 22/12).*

### 4.4 Contrôles de HA avant et après l'envoi
**Avant** (capteur *Schedule*) : programme trouvé sous son nom exact ; pas désactivé à la main (`weekly` sans jour) ; aucun autre programme actif inconnu du pont sur ce programmateur ; pas dans une plage d'arrosage (jour ou nuit). Sinon, rien pour ce programme et un message.
**Envoi** : sauvegarde nommée, puis un appel par programme avec `schedule_type: weekly`, `weekdays`, `start_times`, `durations` (toutes les stations gérées), `water_budget: 100`.
**Après** (attente 10 min au plus) : `pending_push` faux, et jours, heures, durées relus identiques. Sinon, notification « à vérifier dans l'appli » avec le nom de la sauvegarde. Pas de nouvel essai automatique.

Mode à blanc **allumé par défaut** et filtre **vide = rien** : conservés. Le passage à cette version remet le mode à blanc.

### 4.5 Mercredi et recalculs
Le mercredi garde les **mêmes jours** ; durées et heures sont recalculées. Seule exception : durée au plafond et besoin non couvert → un jour de plus est proposé. Jamais de jour retiré en cours de semaine. Le bouton « Recalculer » suit la même règle.

### 4.6 Premier envoi réel
1. Une semaine à blanc : le maraîcher lit jours, heures et durées.
2. Un seul programme, court, un jour où l'on est sur place, programmateur actif, 2 min par station. Lire l'appli Solem et le capteur *Schedule*, puis **voir l'arrosage partir**.
3. La chaîne de jour entière.
4. Une nuit de verger, avec au moins un départ après minuit. Relire les arrosages le matin.

## 5. Réglages modifiables depuis HA, plus tard
Pour l'étape « interface », après 8b. But : qu'un autre maraîcher règle tout sans ouvrir un fichier.

| Réglage | Entité MQTT | Bornes |
| --- | --- | --- |
| Heure limite, début et fin de nuit | `text` (HH:MM contrôlé) ou `time` si disponible | 00:00 à 23:59, contrôle croisé § 3.2 |
| Plage interdite (restriction d'eau) | deux heures + `switch` | le plan est refusé s'il ne tient pas |
| Jours interdits | 7 `switch` | au moins un jour permis |
| Écart max, dose max, part du verger | `number` | 1 à 7 jours ; 1 à 40 mm ; 0 à 1 |
| Réserve du sol, plafonds par programme | `number` | 20 à 250 mm ; 1 à 240 min |
| Ordre de la chaîne | un `select` par rang | chaque programme une seule fois |

**Restent dans le fichier** : noms exacts, interrupteurs, stations, intensités, exclusions. Une erreur y enverrait l'eau au mauvais endroit.

Règles proposées :
- le fichier donne la valeur de départ ; la valeur réglée dans HA est gardée dans `donnees/` et **passe devant** ; un bouton « revenir au fichier » ;
- une valeur hors bornes est refusée, l'ancienne est republiée ;
- un réglage changé **ne modifie pas** le plan en attente : il compte au prochain calcul, et la notification dit quels réglages ont changé ;
- le pont devra **écouter** des sujets MQTT, ce qu'il ne fait que pour son bouton. Il n'écoutera que ses propres sujets. Les noms de réglages seront choisis dès le premier lot pour ne pas migrer deux fois.

## 6. Risques
| Risque | Parade |
| --- | --- |
| Envoi coupé au milieu : anciens et nouveaux horaires mélangés, deux programmes ensemble | relecture après envoi, message, sauvegarde nommée ; remise en place à la main dans l'appli |
| Horloge d'un module décalée, marge 0 | chevauchement de quelques secondes accepté ; à mesurer au premier envoi |
| Plan non validé : les anciens jours se répètent **chaque semaine**, même s'il pleut | rappel existant après 2 semaines ; passer à 1 semaine en saison |
| Programme désactivé à la main puis réactivé par l'envoi | contrôle avant envoi (§ 4.4) |
| Départ après minuit au mauvais jour | tests dédiés, essai réel d'une nuit |
| Intensités estimées : la fréquence hérite de l'erreur | mesurer l'aspersion et la micro-aspersion avant la saison |
| Aspersion et goutte-à-goutte mélangés sur une vanne | la station suit son système principal ; écart publié |
| Restriction interdisant la journée : la chaîne de jour ne tient plus | alerte ; une chaîne unique la nuit serait un lot à part |
| L'intégration change | version notée, champs relus à chaque mise à jour |
| Quota | un envoi par programmateur le dimanche, un le mercredi : loin de 10 |

## 7. Découpage proposé
| Session | Contenu | Fini quand |
| --- | --- | --- |
| **27a** | Lecture seule dans HA par le maraîcher : version de l'intégration, capteurs *Schedule*, pause entre stations à 0 | tableau rempli, sans code |
| **27b** (pont, relecture) | `choix_jours`, calcul du nombre de jours, table des jours, chaîne de jour qui tient dans la journée ; plan complet publié | tests chiffrés du § 2, essai à blanc sur le faux plan |
| **27c** (pont, relecture) | chaîne de nuit, minuit, `part_arrosee`, vrais départs lus pour le bilan | tests de minuit et du changement d'heure |
| **27d** (package HA, relecture) | envoi complet, tout ou rien, contrôles avant et après, notification avec les jours | simulation, puis une semaine à blanc |
| **8b** | premier envoi réel (§ 4.6) avec le maraîcher | arrosage vu, bilan relu |
| Plus tard | réglages dans HA (§ 5) avec la carte 5b ; plage interdite ; deuxième vague | |

27b seule ne change rien dans HA : le package actuel ignore les jours. **Il ne faut pas valider un plan en `pont` avec l'ancien package**, car il enverrait des durées sans les jours. 27b publiera donc ce plan sous un numéro de format que l'ancien package ne sait pas envoyer.

## 8. Questions au maraîcher
Sans réponse, la valeur par défaut s'applique.

| # | Question | Par défaut |
| --- | --- | --- |
| Q7-1 | Fréquence (§ 2.3) : écart max serre, plein champ, verger ? | 2 jours, 3 jours, 7 jours |
| Q7-2 | Plafond par arrosage : serre, plein champ, verger ? | 30, 40, 150 min |
| Q7-3 | Des jours sans arrosage (marché, récolte, travail du sol) ? | aucun |
| Q7-4 | Vergers : nourrir les arbres seuls ou aussi la prairie ? | `part_arrosee` 0,5 |
| Q7-5 | Vergers : tous à la suite la même nuit, ou un par nuit ? | à la suite, 22:00 à 05:30 |
| Q7-6 | Ordre des vergers la nuit ? | celui des programmateurs |
| Q7-7 | Une station inconnue bloque tout son programme : d'accord ? | oui |
| Q7-8 | Mercredi : garder les jours, en ajouter un seulement si le plafond est atteint ? | oui |
| Q7-9 | Le pont peut-il lire (jamais écrire) les capteurs *Schedule* de HA ? | oui |
| Q7-10 | Essai des flaques : au bout de combien de minutes, par système ? | valeurs du § 2.2 |

## 9. Sources
- Intégration : https://github.com/antitoine/ha-solem-irrigation/tree/e51d5c3ca6978612927becdc6a93e2c9531a9292
- FAO-56, chapitre 8, tableau 22 : https://www.fao.org/4/x0490e/x0490e0e.htm
- FAO, *Training Manual 5*, annexe 2, tableau 7 : https://www.fao.org/4/s8684e/s8684e0a.htm
- Agrobio Bretagne, fiche irrigation (2017) : https://www.agrobio-bretagne.org/wp-content/uploads/2017/07/FICHE_IRRIGATION_BD.pdf
