# Plan de la semaine dans Home Assistant : pose et essai à blanc

Fichier à poser : `plan_semaine.exemple.yaml` (modèle), ou la version privée de la ferme.
**À la pose, rien ne part vers Solem** : le mode « à blanc » est allumé, et il reste imposé tant que le package n'est pas initialisé.

## Ce que fait le package
| Quand | Quoi |
| --- | --- |
| Dimanche 20 h (réglable) | Contrôle le plan du pont (calculé à 18 h au départ), le propose sur le téléphone : **Valider** / **Refuser**. Attente jusqu'au lundi 8 h. |
| Mercredi 7 h (réglable) | Attend le recalcul du pont sans erreur (jusqu'à 9 h 05 au plus : le pont retente jusqu'à 9 h si Open-Meteo est en panne). Écart au-delà des seuils : propose « plan corrigé (mercredi → dimanche) », attente jusqu'à 20 h. Sinon : une ligne « plan maintenu » dans le journal de bord. |
| Un autre jour (lundi, mardi, jeudi, vendredi, samedi) | Pont 0.4.1 : le bouton **Recalculer le plan** du pont calcule les **jours restants de la semaine en cours**, du jour même (ou du lendemain si les départs du jour sont passés) au dimanche. L'automatisation « Ferme plan recalcul » le propose aussitôt (« plan recalculé, du 22/12 au 27/12 »), attente jusqu'au lendemain 8 h. Recalcul sans proposition (prévision trop courte, Open-Meteo en panne…) : le plan valide reste, une notification « recalcul sans proposition » dit pourquoi. |
| Après Valider | À blanc : « aurait envoyé : … ». En réel : une sauvegarde Solem des programmateurs concernés, puis un envoi par programme. |
| Refuser ou sans réponse | Rien n'est envoyé. Solem garde ses durées. |
| Plan absent, en erreur ou trop vieux | La notification « pas de proposition » porte un bouton **Recalculer** (le dimanche, ou le mercredi pour le plan corrigé). Il relance le calcul du pont, attend le nouveau plan (5 min au plus), puis relance la proposition. |
| Lundi 9 h | Rappel si aucun « Valider » depuis plus de 2 semaines (un « Valider » à blanc compte). |

**Heures réglables (pont 0.20.0)** : écran « Home Assistant » de la page du pont. L'automatisation « Ferme plan heures » les copie dans `input_datetime.ferme_plan_heure_dimanche` et `…_mercredi` ; ne pas les changer là, elles seraient remises. Les heures dites dans ce guide sont celles du départ.

Contrôles avant de proposer : `sensor.pont_otf_etat` = `ok` ; plan calculé depuis moins de 6 h, du bon type, sans erreur ; au moins un envoi. Sinon : une notification (téléphone et Home Assistant) dit pourquoi.
Contrôles avant d'envoyer : programmateur inactif ou indisponible = sauté ; chaque durée entre 0 et 240 min ; jamais deux fois le même plan ; jamais hors de sa période.
Filtre des stations (`input_text.ferme_plan_stations_autorisees`) : vide = toutes ; sinon seules les stations listées partent, les autres sont dites « non envoyées (filtre) ».
Avec `choix_jours: declare`, seules les durées des stations citées changent (et les heures, si l'enchaînement est réglé). Avec `choix_jours: pont`, voir « Envoi complet » ci-dessous. L'activation d'un programmateur ne change jamais.

## Envoi complet : jours, heures et durées (pont 0.8.0, `choix_jours: pont`)
Un appel par programme : jours de la semaine, heure de départ, durée de toutes ses stations, budget eau à 100 %. **Programme complet ou rien.** Tout à 0 min : les durées seules partent.
**Avant**, Home Assistant lit `sensor.<programmateur>_programmation` (intégration Solem 0.12.0 ou plus). Un programme part seulement si :
- son nom exact existe une seule fois dans Solem (même avec d'autres majuscules), n'est pas un nombre, et il n'y est pas désactivé à la main ;
- toutes ses stations ont une durée, et Solem n'en arrose pas une autre dans ce programme ;
- aucun autre programme actif, inconnu de `config/solem.yaml`, n'est sur ce programmateur ;
- aucun changement n'attend déjà dans Solem ;
- rien n'arrose sur ce programmateur, ni dans les 15 min ;
- aucune heure d'arrosage n'est passée depuis le calcul (sinon : recalculer le plan) ;
- l'envoi ne double ni ne saute un arrosage d'avant le premier jour du plan (sinon : recalculer ce jour-là, avant le premier arrosage).

Un seul doute **retient toute la chaîne** (jour ou nuit), car les heures se suivent ; l'autre chaîne peut partir. Un programmateur inactif ou un programme désactivé à la main est sauté sans retenir les autres.
**Filtre** : citer **toutes** les stations d'un programme, sinon il ne part pas. Un programme écarté garde ses anciens jours et heures : il peut arroser en même temps que les autres. Le message le dit.
**Après**, Home Assistant relit Solem toutes les 20 s, 10 min au plus. Tout est identique et reçu : « Relu dans Solem : identique ». Sinon : « À VÉRIFIER », avec ce qui diffère et le nom de la sauvegarde. Rien n'est renvoyé tout seul. Si un appel échoue, le reste de sa chaîne ne part pas.
Un programmateur en Bluetooth seul (sans passerelle) peut rester « en attente » : sa chaîne est alors toujours retenue. La notification le dit dès la proposition, en première ligne : « … EN ATTENTE ». Aller à côté du programmateur avec l'appli Solem, vérifier que le changement est passé, puis recalculer.

### Premier envoi réel d'un programme complet
Une semaine à blanc d'abord. Puis, un jour où l'on est sur place et où le programme choisi doit arroser bientôt :
1. Choisir **un seul programme court**, programmateur actif. Noter dans l'appli Solem ses jours, son heure, ses durées, son budget eau.
2. Filtre : toutes ses stations, par exemple `exemple_nord/Programme B:1, exemple_nord/Programme B:2`.
3. Encore à blanc : recalculer, **Valider**. « Aurait envoyé » ne cite que ce programme ; aucun « Sauté » pour lui ; pas de « sans correspondance ».
4. Éteindre `input_boolean.ferme_plan_a_blanc`, recalculer, vérifier le titre sans « À BLANC », **Valider**.
5. Attendre « Relu dans Solem : identique ». Comparer avec l'appli Solem.
6. **Rallumer `input_boolean.ferme_plan_a_blanc`.** Puis **voir l'arrosage partir** à l'heure dite.
7. Ensuite seulement : la chaîne de jour entière, puis une nuit de verger avec un départ après minuit (relire les arrosages le matin).

Revenir en arrière : remettre les valeurs notées, ou restaurer dans MySOLEM la sauvegarde « Plan … ».

## Régler l'arrosage depuis Home Assistant (pont 0.10.0)
Appareil « Pont OTF », rubrique **Configuration**. Demande **Home Assistant 2026.5 ou plus récent** (sélecteurs d'heure). Seuls les réglages utilisés sont montrés.

| Réglage | Bornes |
| --- | --- |
| Début de la chaîne de jour, heure limite, début et fin de la nuit | contrôlés entre eux |
| Plage interdite : de, à, et l'interrupteur qui l'active | la même tous les jours ; vaut pour tout, vergers et goutte-à-goutte compris |
| Jour interdit (7 interrupteurs) | au moins un jour permis |
| Écart max entre deux arrosages, par système | 1 à 7 jours |
| Durée max, par programme | du minimum du fichier à 235 min |
| Ordre du jour, ordre de la nuit : un choix par rang | chaque programme une seule fois |
| Surface des lignes, par verger | plus de 0, au plus `surface_m2` |
| Type d'arrosage, par programme (pont 0.11.0) | « Selon le fichier », ou un type dont l'intensité est connue |
| Levée des semis directs : durée (pont 0.11.0) | 1 à 90 jours, 14 au départ |
| Arroser les engrais verts (pont 0.11.0) | éteint au départ |
| **Revenir au fichier** (bouton) | efface **tous** les réglages faits dans HA. Après la migration (0.12.0, `MISE-EN-SERVICE.md` § P) : « Annuler le dernier changement », un seul à la fois |

**Ce que ça fait**
- La valeur de Home Assistant **passe devant** le fichier. Le pont la garde (`donnees/`), même après un redémarrage.
- Elle compte au **prochain calcul**. Rien n'est recalculé ni envoyé tout seul : toucher **Recalculer le plan**.
- Valeur refusée : l'ancienne revient, la raison est dans `sensor.pont_otf_reglages` (attribut `dernier_refus`).
- Échanger deux programmes, ou décaler deux heures liées : un réglage après l'autre. Entre les deux, « incomplet » : le dernier ensemble complet sert.
- La notification du plan dit les réglages changés : « Réglages changés : Heure limite du jour : 20:00 → 19:00 ».
- **Après une nouvelle interdiction** (heure limite, nuit, jour, plage), « Valider » **refuse** le plan calculé avant : toucher **Recalculer le plan**, puis valider le nouveau. Remettre l'ancienne valeur rend le plan de nouveau valable.

**Type d'arrosage, levée, engrais verts : à bien comprendre**
- Le type vaut pour **toutes les vannes du programme** (sauf les planches réglées à part et ce qui est noté dans OTF). Une seule vanne : `systeme`, dans `config/zones.yaml`.
- Il ne change rien sur le terrain : il dit au pont **ce qui arrose**. Un type faux donne une durée fausse (micro-aspersion : environ trois fois plus d'eau à l'heure que l'aspersion).
- Station en partie en levée : la durée est calculée avec les débits, sans trop arroser les planches semées. Les autres reçoivent moins ; la notification dit combien.
- Le type, la durée de la levée et les engrais verts comptent aussi pour les 7 derniers jours, relus à chaque calcul. Après un vrai changement de matériel, regarder le premier plan de près.

**Plage interdite (arrêté sécheresse) : à bien comprendre**
- Elle agit sur le plan **proposé**. **Elle n'arrête pas Solem.** Tant qu'un plan conforme n'est pas validé et envoyé, Solem garde ses anciens horaires, même dans la plage.
- Alerte « Solem arrose encore dans la plage interdite » : le pont l'a vu dans les programmes de Solem. Il ne sait pas si le programmateur est coupé, et ne le dit pas quand le plan est en erreur. À vérifier dans l'appli Solem.
- La chaîne ne tient pas : pas de proposition ; la notification donne quand même l'heure de début qui irait. C'est à vous de la régler.
- Au téléphone, les alertes de la plage sont en tête du message.
- Une plage jamais réglée s'affiche 00:00 à 00:00 : régler « de » et « à », puis allumer l'interrupteur.
- Avec `choix_jours: declare` (les jours restent ceux de Solem), le pont ne peut pas la garantir : plage, jours et écarts ne sont pas montrés.
- **La recopier aussi dans `config/solem.yaml`** (`plage_interdite`) si elle doit durer : une version plus ancienne du pont ne lit que le fichier.

### L'essayer (à blanc)
1. Noter l'heure limite, la mettre une heure plus tôt. Elle doit rester affichée ; `sensor.pont_otf_reglages` dit 1.
2. **Recalculer le plan**. La proposition porte « Réglages changés : … ». Ne pas répondre.
3. Changer encore l'heure limite, puis toucher **Valider** : « En réel, cet envoi aurait été refusé : une interdiction a changé depuis le calcul… ».
4. Bouton **Revenir au fichier** : l'heure notée revient, le capteur dit 0. **Recalculer le plan**.

## Avant la pose
- Home Assistant 2025.6 ou plus récent, fuseau horaire Europe/Paris. Indispensable : depuis 2025.4, un bloc `variables` modifie une variable déjà définie plus haut dans le script ; le bilan de fin d'envoi en dépend.
- Pont en 0.10.0 pour les réglages depuis Home Assistant (HA 2026.5 ou plus récent). En 0.11.0 pour le type d'arrosage, la levée et les engrais verts (package inchangé). **Pont en 0.15.0 pour ce package** : avec un pont plus ancien, il reste toujours à blanc (le pont ne dit pas encore quelles vannes il connaît). **L'image du pont d'abord, le package ensuite.**
- Pont en 0.4.1 pour ce package (recalcul en semaine, période dans la notification). Avec un pont plus ancien, le bouton un autre jour calcule encore la semaine suivante.
- Pont en 0.2.3 au moins (en 0.2.2, le bouton « Recalculer » de la notification marche aussi, mais le pont ne retente pas un calcul quand Open-Meteo est en panne ; en 0.2.1, la notification n'a ni météo ni mm ; `MISE-EN-SERVICE.md`, § M) : `sensor.pont_otf_plan_semaine` et `button.pont_otf_recalculer_plan` existent.
- L'application Home Assistant du téléphone, et l'intégration Solem (`solem_irrigation`), 0.12.0 ou plus pour envoyer les jours : `sensor.<programmateur>_programmation` existe, avec l'attribut `programs`. Autre nom : `capteur_programmation` dans `config/solem.yaml`.
- Pont en 0.8.0 pour envoyer les jours ; avec un pont plus ancien, l'envoi des jours est refusé.
- Le plus simple : télécharger le package dans la page du pont, écran « Home Assistant » ; le téléphone est déjà dedans. Sinon, dans le modèle, la ligne marquée « À ADAPTER » : le nom du service de notification du téléphone (une seule ligne).

## Pose
1. Dans `configuration.yaml`, si ce n'est pas déjà fait :
   ```yaml
   homeassistant:
     packages: !include_dir_named packages
   ```
2. Copier le fichier dans `config/packages/` sous le nom `ferme_plan_semaine.yaml`.
3. Outils de développement → YAML → **Vérifier la configuration**. Une erreur : retirer le fichier, ne pas redémarrer. Ce contrôle ne voit pas toutes les fautes (les formules entre accolades ne sont lues qu'à l'exécution) : c'est l'essai à blanc qui les montre.
4. **Redémarrer Home Assistant.**
5. Vérifier dans Outils de développement → États :
   - `input_boolean.ferme_plan_a_blanc` = **`on`**. S'il est `off`, l'allumer à la main tout de suite. (Home Assistant crée cet interrupteur éteint ; l'automatisation « Ferme plan initialiser » l'allume au premier démarrage.)
   - `input_boolean.ferme_plan_initialise_jours` = `on`. Ne plus y toucher.

## Mettre à jour le package (déjà posé)
1. Vérifier que `input_boolean.ferme_plan_a_blanc` est `on`.
2. Remplacer `config/packages/ferme_plan_semaine.yaml` par le nouveau, **Vérifier la configuration**, redémarrer Home Assistant.
3. Vérifier que `input_boolean.ferme_plan_a_blanc` est `on` (la version 27d le rallume une fois au redémarrage), que `input_boolean.ferme_plan_initialise_jours` est `on` (l'ancien `ferme_plan_initialise` ne sert plus : à supprimer s'il reste) et que `input_text.ferme_plan_stations_autorisees` existe (état « inconnu » : jamais réglé, donc aucun envoi réel possible ; **vide : toutes les stations**).
4. Depuis la 0.20.0 : `input_datetime.ferme_plan_heure_dimanche` vaut 20:00 et `…_mercredi` 07:00 (ou les heures réglées), pas 00:00.
5. Refaire l'essai à blanc ci-dessous.

### Quand une vanne, une station ou un jardin change de place (0.15.0)
Home Assistant compare le repère des vannes du pont (`repere_vannes` de `sensor.pont_otf_reglages`) à celui du dernier plan validé (`input_text.ferme_plan_vannes_confirmees`). Différents, ou premier démarrage :
- l'ancien plan est refusé : « une interdiction ou une vanne a changé » ;
- `input_boolean.ferme_plan_a_blanc` est rallumé, et se rallume si on l'éteint.

Pour en sortir : **Recalculer le plan**, relire, **Valider** (rien ne part). Le mode à blanc peut alors être éteint. Avant, ouvrir chaque station changée à la main dans l'application Solem et voir quel jardin est mouillé. Ne pas remplir `ferme_plan_vannes_confirmees` à la main.

## Essai à blanc, à la main
1. Vérifier encore que `input_boolean.ferme_plan_a_blanc` est `on`.
2. Appareil « Pont OTF » → bouton **Recalculer le plan**. Attendre 1 à 2 minutes : l'attribut `calcule_le` de `sensor.pont_otf_plan_semaine` change (heure universelle : une ou deux heures de moins qu'à Paris). Son attribut `type` dépend du jour : `recalcul` du lundi au samedi (sauf mercredi), `mercredi` le mercredi, `dimanche` le dimanche ; `origine` vaut `bouton`.
3. Lundi, mardi, jeudi, vendredi ou samedi : rien à faire, la proposition arrive seule (« Ferme plan recalcul »). Le dimanche : Paramètres → Automatisations → **Ferme plan dimanche** → ⋮ → **Exécuter**. Le mercredi : **Ferme plan mercredi** (il ne propose rien si l'écart est faible : c'est normal).
4. Le téléphone reçoit « À BLANC : plan recalculé, du 22/12 au 27/12 » (le dimanche : « plan d'arrosage de la semaine, du … au … »). La première ligne redit la période, la méthode (« avec le bilan du sol »), l'ET0 et la pluie prévue, puis une ligne par programme (minutes et besoin en mm). Le texte complet est dans les notifications de Home Assistant.
5. Toucher **Valider**. Une notification dit « À blanc, rien n'a été envoyé à Solem. Aurait envoyé : … ».
   Le titre doit être « Plan d'arrosage : essai à blanc ». « ERREUR : plan d'arrosage, envoi interrompu » à blanc : Home Assistant ne met pas à jour les variables du script (version trop ancienne ?) ; ne pas passer en réel, transmettre la trace de « Ferme plan envoyer ».
   Un message vide ou absent : Paramètres → Automatisations → Scripts → « Ferme plan proposer » puis « Ferme plan envoyer » → Traces, et transmettre l'erreur. Ne pas passer en réel.
   « En réel, cet envoi aurait été refusé : hors de la période du plan » : normal si l'essai n'a pas lieu un dimanche. « le filtre des stations n'a jamais été réglé » : normal avant la session 8b.
6. Vérifier dans l'appli Solem que rien n'a changé.
7. Refaire avec **Refuser** : « Plan d'arrosage non envoyé ».

Ne pas lancer **Ferme plan dimanche** un autre jour après un recalcul : il dirait « le plan du pont est celui du recalcul, pas celui du dimanche ».
« pas de proposition » s'affiche ? Le message dit pourquoi (bouton « Recalculer » : voir ci-dessous).
Comparer le message « Aurait envoyé » aux noms des programmes et aux stations de l'appli Solem : c'est le but de l'essai.

## Bouton « Recalculer » de la notification « pas de proposition »
Il apparaît quand le plan du pont manque, est en erreur (par exemple « Open-Meteo a répondu 503 »), est celui d'un autre jour, a plus de 6 h, ou date d'avant une nouvelle interdiction ; seulement le dimanche (ou le mercredi pour le plan corrigé), s'il reste au moins 10 minutes pour répondre et si `button.pont_otf_recalculer_plan` existe.
Il n'apparaît pas pour « rien à proposer », « plan maintenu » ni un pont en panne (`sensor.pont_otf_etat` pas `ok`).
Le toucher : « recalcul en cours », puis dans les 5 minutes une nouvelle notification, soit la proposition (Valider / Refuser, à blanc si l'interrupteur est allumé, même heure limite qu'avant), soit de nouveau « pas de proposition » avec le motif et le bouton.
Il ne fait que relancer le **calcul** du pont : rien ne part vers Solem sans « Valider ».

### L'essayer (à blanc), un dimanche
1. `input_boolean.ferme_plan_a_blanc` est `on`.
2. Un dimanche **avant 18 h** (le plan du pont est alors celui du mercredi, ou a plus de 6 h) : Paramètres → Automatisations → **Ferme plan dimanche** → ⋮ → **Exécuter**.
3. Le téléphone reçoit « Plan d'arrosage : pas de proposition » avec le motif et le bouton **Recalculer**. Le toucher.
4. « Recalcul en cours », puis dans les 2 minutes environ « À BLANC : plan d'arrosage de la semaine ». Toucher **Refuser** (ou Valider : à blanc, rien ne part).
5. Pas de nouvelle notification après 5 minutes : Paramètres → Automatisations → Scripts → « Ferme plan recalculer » → Traces, et transmettre l'erreur.

### Si Open-Meteo est en panne le dimanche (pont 0.2.3)
Le pont retente seul le calcul à 18 h 10, 18 h 20, 18 h 40 et 19 h 00 (le mercredi : 7 h 10 … 8 h 00). Pendant ces reprises, le bouton « Recalculer le plan » attend la fin des reprises : un appui à ce moment-là dépasse les 5 min de Home Assistant (recalculer de nouveau ensuite). Encore en panne à 20 h : notification « pas de proposition » avec **Recalculer** ; le toucher plus tard dans la soirée.

## Passer en réel (session 8b seulement)
Ne pas éteindre `input_boolean.ferme_plan_a_blanc` avant la session 8b. Éteint et filtre **vide**, « Valider » envoie **tous** les programmes proposés dont le programmateur est actif.
Un plan proposé à blanc reste à blanc, même si l'interrupteur est éteint avant « Valider ».

### Premier envoi réel, sur une seule station (`choix_jours: declare` seulement)
Avec `choix_jours: pont`, suivre « Premier envoi réel d'un programme complet », plus haut.
À faire un **dimanche**, sinon le plan est refusé (« hors de la période »). Choisir une station dont le programmateur est actif.
1. Dans l'appli Solem, **noter la durée actuelle** de cette station (et des autres du même programme, pour comparer).
2. Dans `input_text.ferme_plan_stations_autorisees`, écrire « programme:station », nom exact (majuscules comprises), sans espace autour des deux-points : `Programme B:2`. Plusieurs : `Programme B:2, Programme B:3`. Deux programmateurs ont un programme du même nom : ajouter le programmateur, `exemple_nord/Programme B:2` (nom de l'interrupteur sans `switch.` ni `_arrosage_active`).
3. **Encore à blanc** : recalculer, exécuter **Ferme plan dimanche**, Valider. « Aurait envoyé » ne doit citer que cette station ; pas de « sans correspondance ».
4. Éteindre `input_boolean.ferme_plan_a_blanc`. Recalculer et exécuter de nouveau : le titre n'a plus « À BLANC », la ligne « Filtre, seulement : … » est là. **Valider.**
5. Attendre « Plan d'arrosage envoyé », puis 3 minutes. Dans l'appli Solem : la station a la nouvelle durée, les autres n'ont pas changé.
6. **Rallumer `input_boolean.ferme_plan_a_blanc`.**
7. Dans l'appli Solem, remettre à la main la durée notée au point 1.

Le filtre changé entre la proposition et « Valider » : envoi refusé, relancer la proposition. Le même plan ne part qu'une fois, même filtré : pour le renvoyer, vider `input_text.ferme_plan_dernier_envoi`.
Plus tard, pour envoyer toutes les stations : vider le filtre (champ vide, pas d'espace ni de mot). **C'est la seule manœuvre qui élargit l'envoi** : filtre vide et à blanc éteint, tout part après « Valider ».
Le filtre est redevenu « inconnu » : l'envoi réel est bloqué ; écrire la station, ou écrire un mot puis l'effacer pour le remettre à vide.


## À savoir
- **Pont 0.7.0, chaîne de nuit** : les vergers apparaissent avec leurs nuits, par exemple « nuits du lun, jeu à 00:34 (dans Solem : mar, ven) ». La nuit du lundi est celle de lundi à mardi ; un départ après minuit est au jour suivant dans l'appli Solem.
- **Pont 0.6.0, `choix_jours: pont`** : la notification donne les jours de chaque programme (« Exemple Nord : lun, jeu, sam : st. 1 = 28 min »). Envoi : voir « Envoi complet ». Avec le package de la 0.6.0, ces plans restent à blanc. Avec un package plus ancien, un tel plan donne « rien à proposer (aucune station) ».
- **Pont 0.4.1** : un recalcul porte toujours sur une période dite dans le titre. Hors dimanche, ce sont les jours restants de la semaine en cours, jamais la semaine suivante ; le dimanche, la semaine suivante (lundi → dimanche). Un recalcul sans proposition ne remplace jamais un plan valide : le pont le garde et donne le motif (attribut `recalcul_sans_proposition` du capteur du plan). Le journal du pont dit qui a demandé chaque calcul (rendez-vous, bouton, commande) ; dans Home Assistant, le journal de bord de `button.pont_otf_recalculer_plan` dit qui a touché le bouton (une personne, ou le script « Ferme plan recalculer »).
- Un rechargement des automatisations ou des scripts, ou un redémarrage de Home Assistant, ne relance aucun calcul et ne propose rien : seul un nouveau plan du pont déclenche « Ferme plan recalcul ».
- Un recalcul en semaine qui propose **remplace la proposition en attente** (par exemple celle du dimanche, en attente jusqu'au lundi 8 h) : répondre à la nouvelle notification.
- Avant la 0.4.1, la ligne météo ne disait jamais « avec le bilan du sol » : la méthode n'était pas recopiée dans la copie figée du plan. Corrigé.
- **Pont 0.4.0** (besoin avec le bilan du sol) : la ligne météo dit « (avec le bilan du sol) », et chaque station « (3,9 mm, sol 100 %) » : besoin de la période et remplissage du sol au départ. Une station au manque inconnu n'est pas citée (« Sans proposition ») ; le détail (manque, cible, vérification) est dans les attributs du capteur `… besoin de la semaine`. Une alerte « plan juste » dit que la durée ne suffira peut-être pas.
- **0 min reste dans Solem** jusqu'au prochain plan validé. Le plan cite en alerte les vannes cultivées mises à 0.
- Le pont compare le mercredi au plan du dimanche **calculé**. Pont 0.4.1 : Home Assistant retient le dernier plan validé (`input_text.ferme_plan_dernier_valide`, à blanc compris). Plan du dimanche refusé, sans réponse ou absent : jamais « plan maintenu », le plan corrigé est proposé **en entier** (« Plan du dimanche pas validé (ou absent) : plan corrigé proposé en entier »). Une vanne proposée le mercredi mais pas le dimanche est proposée et dite (« Proposée ce mercredi, pas dans le plan du dimanche »).
- Filtre des stations (0.4.1) : la notification marque « [non envoyée : filtre] » chaque station écartée ; le filtre est relu juste avant chaque appel à Solem : changé pendant l'envoi, les programmes restants sont sautés (« filtre des stations changé en cours d’envoi »).
- **Home Assistant redémarré pendant l'attente** : le plan n'attend plus ; « Valider » répond « réponse non prise en compte ». Sans message de confirmation après « Valider », rien n'est parti : relancer (calcul, puis Exécuter).
- « envoyé » veut dire accepté par Solem. Les programmateurs le reçoivent 2 à 3 minutes plus tard : vérifier dans l'appli.
- « ÉCHEC » : pas de confirmation en 2 minutes. Vérifier les durées dans l'appli, corriger à la main. Le même plan ne repart pas ; pour le permettre, vider `input_text.ferme_plan_dernier_envoi`.
- Chaque envoi réel ajoute une sauvegarde « Plan … » par programmateur dans MySOLEM. L'intégration ne les efface pas : supprimer les vieilles de temps en temps.
- Le mercredi, un recalcul par le bouton juste avant 7 h est pris tel quel, sans attendre celui de 7 h (même prévision, sans gravité).
- **Pont 0.5.0 : heures de départ enchaînées** (`choix_jours: declare`). Si `config/solem.yaml` a un bloc `enchainement`, la notification porte une ligne « Heures : Nord 09:00, Sud 09:27, … → fin 10:38 » (ou « Heures inchangées : raison »). Après « Valider », les heures partent avec les durées, dans le même appel à Solem, **seulement si** aucune station n'est écartée par le filtre, aucun programme n'est sauté (sauf « programmateur inactif » : il garde son ancienne heure ; réactivé avant le plan suivant, il peut tomber pendant la chaîne) et « Valider » est touché **hors de la plage d'arrosage** de la chaîne (plus de 15 min avant la première heure, ou après la dernière fin, anciennes heures déclarées comprises). Si un programme est sauté ou en échec pendant l'envoi, le message de fin dit « Heures de départ envoyées à une partie seulement » : vérifier les heures dans l'appli Solem. Sinon le message de fin dit « Heures de départ non envoyées (raison) : Solem garde ses heures » ; les durées, elles, partent. Pendant le premier envoi réel sur une seule station (filtre réglé), les heures ne partent donc pas : c'est voulu.
- Un programme qui n'arrose pas dans la période (périodique, ou départs du jour déjà passés) est sauté et garde son ancienne heure : si le plan suivant n'est pas validé, il peut repartir à cette heure pendant la chaîne. Un programme exclu (verger) n'est signalé que s'il **part** pendant la chaîne, pas s'il part avant et dure jusque dedans (sa durée n'est pas connue).
- Après un envoi réel des heures, les heures de `departs` dans `config/solem.yaml` ne sont plus celles de Solem (sauf celle du premier programme). Le pont s'en sert pour compter les départs et savoir si l'arrosage du jour est passé ; à recopier dans `config/solem.yaml` si elles changent beaucoup.
- Vérifier dans l'appli Solem, après le premier envoi réel des heures, que les heures affichées sont les bonnes (format `start_times` de l'intégration jamais essayé).

## Retirer
Enlever `ferme_plan_semaine.yaml` de `config/packages/` et redémarrer. Solem garde les dernières durées.
