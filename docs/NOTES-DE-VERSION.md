# Notes de version

## 0.21.0 (décembre 2026) : la page sans Home Assistant OS, et le guide d'installation
- **`docs/INSTALLATION.md`** : installer le pont dans une autre ferme, du dossier vide à la semaine à blanc.
- **`compose.page.yaml`** : la page « Réglages » dans son propre conteneur. **Éteinte par défaut.** Mot de passe obligatoire (12 signes), 15 minutes d'attente après cinq erreurs, réseau de la maison seulement. Elle ne reçoit aucun jeton.
- **Ne jamais ouvrir le port 8099 sur la box** : la page n'est pas chiffrée.
- Le pont (`compose.yaml`) ne change pas et n'ouvre toujours aucun port. Rien à faire si tu n'utilises pas cette page. Package et tableau de bord : ceux de la 0.20.0.
- Essayée dans Docker sur le PC avec le faux plan. **Jamais sur un NAS, ni par une autre ferme. Pas relue.**

## 0.20.0 (décembre 2026) : heures du plan, téléphone et fichiers Home Assistant dans la page
- **Écran « Home Assistant »** : l'heure du calcul et celle de la proposition se règlent ensemble (dimanche, mercredi). La page refuse des heures qui ne se tiennent pas.
- **Le package suit ces heures tout seul** : le pont les publie, Home Assistant les garde (elles servent même pont arrêté). Changer d'heure ne demande plus de toucher au package.
- **Téléphone choisi dans la page**, puis **package et tableau de bord à télécharger**, déjà remplis : le bon téléphone, les programmes, types d'arrosage et vergers de la ferme. On les pose, sans rien modifier dedans.
- Après la migration, le tableau préparé dit « Annuler le dernier changement » au lieu de « Revenir au fichier ».
- **Package Home Assistant changé, à reposer** (`docs/ha/PLAN-SEMAINE.md`, « Mettre à jour »). L'envoi à Solem, le mode à blanc et « Valider » ne changent pas. Ancien package avec ce pont, ou nouveau package avec un ancien pont : dimanche 20 h et mercredi 7 h, comme avant.
- À la mise à jour, rien ne change tant qu'on ne règle rien : dimanche 18 h et 20 h, mercredi 7 h.
- Relu, rien de bloquant. **Jamais essayé dans un vrai Home Assistant.**

## 0.19.0 (décembre 2026) : l'assistant de départ
- **Pour un maraîcher qui reprend le projet** : dix étapes dans la page, une explication simple à chaque écran : avant de commencer, programmateurs, vannes, qui arrose quoi, débits, programmes, heures, terre, cultures, relire et terminer.
- **On peut s'arrêter quand on veut** : les réponses sont gardées dans un brouillon que le pont ne lit pas. Rien ne sert avant « Mettre en service mes réglages ». « Recommencer » met le brouillon de côté, sans l'effacer.
- **Rien n'est inventé** : un débit inconnu reste inconnu, et la vanne n'a pas de durée. Le dernier écran dit où va l'eau en toutes lettres, ce qui manque, les valeurs de départ, et montre un premier calcul.
- **Il ne s'ouvre que pour une ferme sans aucun réglage.** Une ferme déjà réglée ne le voit pas, et il n'écrase jamais rien. Avec le faux plan : entraînement seulement.
- Pas encore : tester les connexions (la page dit seulement « rempli » ou « manque »), choisir les vannes dans une liste lue dans Home Assistant (le nom se tape), remettre une sauvegarde depuis la page.
- À la mise à jour, rien ne change. Le package Home Assistant ne change pas. Sans relecture (l'envoi n'est pas touché). **Jamais essayé dans un vrai Home Assistant.**

## 0.18.0 (décembre 2026) : les cultures dans la page
- **« Cultures » se modifie** : dire à quelle culture des tables (CRIIAM, FAO-56, Pereira 2021) ressemble chaque culture d'OTF. En haut, celles qui n'ont pas de Kc ; puis les ressemblances à valider ; puis toutes les autres. Ajouter une culture que le plan OTF n'a pas encore.
- **Le Kc reste celui des tables** : la page le montre à côté de chaque choix, elle ne permet pas d'en inventer un.
- **Engrais verts** : Kc pendant la levée et nombre de jours arrosés.
- **Méthodes notées dans OTF** : ce que veut dire chacune (arrosage, reprise après plantation, paillage posé ou enlevé).
- **Une explication simple** : ce qu'est le Kc, comment choisir, ce que change chaque case. « Vérifier » montre l'effet sur les minutes, le Kc à chaque âge, et prévient s'il tombe à 0 (plus d'eau) ou si la culture suit des dates fixes.
- Changer une culture ne change pas où va l'eau : pas de retour au mode à blanc. Un plan déjà proposé garde les anciennes valeurs : le recalculer.
- À la mise à jour, rien ne change. Le package Home Assistant ne change pas. Sans la migration, la page montre l'effet mais n'enregistre rien. Relu : aucun bloquant (corrections non relues). **Jamais essayé dans un vrai Home Assistant.**

## 0.17.0 (décembre 2026) : programmes, stations, ordre et nuit dans la page
- **« Programmes et ordre » se modifie** : qui choisit les jours (le pont ou toi), la place de chaque programme (le jour, la nuit, jamais touché), les heures et les pauses. L'ordre s'enregistre d'un coup.
- **Chaque programme s'ouvre** : nom, programmateur, station de chaque vanne, durées permises ; heures et jours notés et réglages techniques repliés. Ajouter ou retirer un programme.
- **Changer de boîtier** : le capteur qui montre ses programmes change avec lui, pour que Home Assistant vérifie le bon. Deux noms qui ne diffèrent que par les majuscules sont refusés : Solem les confondrait.
- **Une explication simple sous chaque partie et chaque case.**
- **Protections** : une même sortie de boîtier ne peut pas ouvrir deux vannes ; un programme, une station ou une place qui change fait refuser le plan d'avant et revenir au mode à blanc, jusqu'au prochain « Valider ».
- **Le pont ne change rien dans Solem** : un programme retiré, une station déplacée y continuent d'arroser. La page le dit à chaque fois.
- **À la mise à jour** : rien ne change pour une ferme où le pont choisit les jours, les jardins sont le jour et les vergers la nuit. Sinon, le plan déjà proposé est refusé une fois et le mode à blanc revient jusqu'au prochain « Valider ».
- Le package Home Assistant ne change pas. Sans la migration, la page montre l'effet mais n'enregistre rien. Relu : 1 bloquant corrigé (correction non relue). **Jamais essayé dans un vrai Home Assistant.**

## 0.16.0 (décembre 2026) : la réserve d'eau du sol, jardin par jardin ; Kc retenu et Kc le plus haut
- **Écran « Sol » de la page** : pour chaque vanne, la réserve se décrit de trois façons, chacune expliquée avec un exemple : **au toucher** (texture et profondeur des racines), **avec une analyse de sol** (argile, limon, sable, matière organique), ou **en mm** si on la connaît. Une vanne qui arrose plusieurs jardins a une seule réserve.
- **Rien de décrit** : le réglage commun de `config/sol.yaml` sert, comme avant. S'il est vide aussi : une valeur prudente, 44 mm pour les jardins et 88 mm pour les vergers. D'où vient le nombre est toujours écrit à côté. **Une ferme déjà réglée garde ses valeurs et ses durées.**
- **Dans le fichier** : bloc `sol` d'une vanne de `config/zones.yaml` (exemples dans le modèle).
- **Kc** : le plan publie le Kc retenu (la moyenne, qui fait la durée), la culture au Kc le plus haut et la part de son besoin qu'elle reçoit. **Alerte sous 80 %**, réglable dans la page et dans HA (`kc_max_part_min_pct` ; 0 : jamais). La durée ne change pas. Relu : 1 bloquant corrigé (correction non relue).
- **Tableau de bord** : onglets Plan, Détail et Réglages, avec ces nombres. « Plan proposé » tient en trois colonnes sur un téléphone (Programme, Quand, Minutes). À recoller (`docs/ha/CARTE-IRRIGATION.md`).
- **Avant de revenir à une version plus ancienne** : remettre tous les sols sur « comme le réglage commun ». Sinon l'ancien pont refuse `zones.yaml` (« mot inconnu »). Le retour change alors les durées des vannes décrites.
- Limites : texture et analyse donnent un ordre de grandeur, pas une mesure. Formule de l'analyse (Saxton et Rawls 2006) relue dans deux codes, pas dans l'article.
- Le package HA du plan ne change pas depuis la 0.15.0. **Jamais essayé dans un vrai Home Assistant.**

## 0.15.0 (décembre 2026) : vannes, zones et planches dans la page
- **« Vannes et zones » se modifie** : nom de la vanne dans HA, lieu, type d'arrosage, débit mesuré, levée, jardins arrosés, planches à part (cases à cocher, un seul choix pour toutes), vergers. Ajouter une vanne ; en retirer une qui n'est dans aucun programme.
- **Un jardin n'a qu'une place** : le cocher sur une vanne l'enlève de l'autre, avec ses planches à part. Décoché : « sans vanne », ses planches à part sont oubliées (c'est dit).
- **Quand l'eau change de place** (vanne, station, programme ou jardin), « Vérifier » le redit en toutes lettres, avant et après. Puis :
  - Home Assistant **refuse le plan d'avant** ; le pont voit un changement, fait dans la page ou dans un fichier, en 5 secondes ;
  - Home Assistant **revient au mode à blanc**, et le rallume si on l'éteint, jusqu'au premier « Valider » avec les nouvelles vannes.
- **Vaut aussi pour les fichiers** : changer une vanne dans `config/zones.yaml` ou une station dans `config/solem.yaml` a le même effet.
- **À la mise à jour** : l'image du pont d'abord, puis le package. Le plan déjà proposé est refusé une fois : le recalculer. Le mode à blanc est imposé jusqu'au premier « Valider ». Le nouveau package avec un pont plus ancien reste toujours à blanc.
- Pas dans la page : stations, programmes, ordre et nuit (9e), liste des vannes lue dans HA (le nom se tape), débit mesuré d'une planche.
- **Le mercredi**, une vanne qui a changé de station depuis dimanche est toujours reproposée. Un plan qui a seulement servi à confirmer les vannes (à blanc) ne compte pas comme « validé ».
- **Jamais essayé dans un vrai Home Assistant.** Relu : 2 bloquants corrigés (corrections non relues).

## 0.14.0 (décembre 2026) : modifier dans la page « Réglages »
- **Quatre écrans se modifient** : la semaine, les types d'arrosage (débits), le sol, la saison (type par jardin, levée, engrais verts, vergers). « Vérifier » montre l'effet sur les minutes, puis « Enregistrer » crée une version, avec le nom de la personne.
- **Pour chaque jardin, la culture au Kc le plus haut de la saison** est affichée à côté du type d'arrosage. C'est une aide : le calcul planche par planche et le plafond de 120 % ne changent pas.
- **Qui peut modifier** : dans HA, seulement les noms d'utilisateur de `personnes_autorisees` (vide : personne). Sur le PC (`npm run page`) : celui qui est devant.
- **Sans la migration de la 0.12.0** (`npm run reglages -- migrer`), la page montre l'effet mais n'enregistre rien. Le conteneur du NAS ne change pas.
- L'effet est un **calcul d'essai** : semaine sans pluie, ET0 de 5 mm par jour (hypothèse). Sans plan OTF (application d'essai), seulement les minutes pour apporter 10 mm.
- L'application d'essai modifie **sa copie**, pas le pont qui arrose. Rien n'est envoyé à Solem.
- Pas encore : vannes, planches et vergers (9d), cultures et programmes (9e), annuler depuis la page.
- **Jamais essayé dans un vrai Home Assistant.**

## 0.13.0 (décembre 2026) : page « Réglages » en lecture seule, à essayer
- **Page « Réglages »** : accueil avec ce qui est à vérifier, semaine, vannes, programmes, types d'arrosage, sol, cultures, saison, versions. Rien ne se modifie, aucun script, rien d'Internet.
- **Sur le PC** : `npm run page`. **Dans Home Assistant** : une application d'essai qui ne sert que cette page, sans aucun mot de passe. Guide : `docs/ha/PAGE-REGLAGES.md`.
- **Le conteneur du NAS ne change pas** : il ne lance pas la page et n'ouvre aucun port. Rien à mettre à jour sur le NAS pour cette version.
- **Jamais essayé dans un vrai Home Assistant.** Relu (sécurité).

## 0.12.0 (décembre 2026) : les réglages peuvent vivre dans donnees/config/, avec des versions
- **Rien ne change sans rien faire** : tant que `npm run reglages -- migrer` n'est pas lancé, `config/` et les réglages de Home Assistant servent comme en 0.11.0.
- **Migration à la demande** : copie `config/*.yaml` dans `donnees/config/`, y pose les réglages faits dans HA, calcule la config avant et après, et s'arrête à la première différence. Les fichiers de `config/` ne sont ni modifiés ni effacés ; ensuite ils ne sont plus lus, et un changement dedans est signalé.
- **Après la migration, une seule valeur par réglage** : une entité HA change le fichier lui-même. Chaque changement crée une version (les 50 dernières, plus la première). Le même réglage changé plusieurs fois en 10 minutes : une seule version.
- Le bouton « Revenir au fichier » devient alors « Annuler le dernier changement » : même entité, le tableau de bord marche sans modification (il affiche encore l'ancien nom).
- **Export** : un seul fichier, réglages et journal du sol, refusé s'il contient un mot de passe. **Import**, et **extraction** des YAML pour revenir à `config/`.
- Une fois, au premier plan après la migration, « Réglages changés » peut dire « Type d'arrosage : Selon le fichier → … » : c'est le nouveau libellé, pas un changement.
- Rien ne change dans le calcul ni dans l'envoi à Solem. Aucun port ouvert.
- **Avant de revenir à une version plus ancienne** : `quitter` d'abord (`MISE-EN-SERVICE.md`, § P), sinon les réglages de HA, interdictions comprises, ne comptent plus.
- **Jamais essayé dans un vrai Home Assistant ni sur le NAS.** Relu.

## 0.11.0 (décembre 2026) : levée, type d'arrosage et engrais verts réglables
- **Durée de la micro-aspersion après un semis direct : 14 jours par défaut** (21 avant), réglable dans `config/zones.yaml` (`jours`) et dans Home Assistant (« Levée des semis directs : durée »).
- **Type d'arrosage par programme, dans Home Assistant** : « Selon le fichier », aspersion, micro-aspersion, pendulaires, goutte-à-goutte, serres comprises. Par vanne : `systeme` dans le fichier, comme avant.
- **Intensité par vanne** (nouveau, `intensites`) : une mesure faite sur une vanne passe devant le tableau `systemes`.
- **Station en partie en levée** : la durée suit maintenant les débits des deux parts. Elle est raccourcie pour qu'aucune planche ne reçoive plus de 120 % du besoin (`exces_max_pct: 20`, valeur prudente à confirmer). Les autres planches reçoivent moins : le plan dit combien. Débit mesuré d'une planche : `debits_l_h` ; sinon les intensités du fichier.
- **Changement : les engrais verts ne sont plus arrosés.** Leurs planches sortent du calcul dès le semis. Pour retrouver la règle d'avant : `arroser_engrais_verts: true`, ou l'interrupteur dans Home Assistant.
- Le calcul du Kc du jour et le passage de 02 h 30 suivent aussi les réglages faits dans Home Assistant.
- Tableau de bord : une carte de plus, « Cultures et types d'arrosage ». Package du plan : inchangé.
- Rien ne change dans l'envoi à Solem.
- Mise à jour, **dans cet ordre** : l'image (`MISE-EN-SERVICE.md`, § J), puis `config/zones.yaml` (une version plus ancienne refuse les nouvelles clés), puis le tableau de bord.
- **Jamais essayé dans un vrai Home Assistant.** Pas relu. Paquet NAS pas publié avec ce lot.

## Décembre 2026, sans nouvelle version du pont : tableau de bord « Irrigation »
- **Nouveau modèle** `docs/ha/carte_irrigation.exemple.yaml` : plan proposé (jours, heures, minutes), besoin et ETM par vanne, à blanc ou en réel, alertes, réglages. Pose : `docs/ha/CARTE-IRRIGATION.md`.
- Cartes natives seulement, affichage seul pour l'eau. Demande le pont 0.10.0, le package du plan et Home Assistant 2026.5 ou plus récent.
- Rien à changer dans le pont ni dans `config/`. **Jamais ouvert dans un vrai Home Assistant.**

## 0.10.0 (décembre 2026) : régler l'arrosage depuis Home Assistant
- **Réglages dans l'appareil « Pont OTF »** : heures de jour et de nuit, plage interdite, jours interdits, écarts max, durées max, ordre des programmes, surface des lignes d'arbres. Ils passent devant les fichiers et sont gardés dans `donnees/reglages-<environnement>.json`. Bouton « Revenir au fichier ». Détails : `docs/ha/PLAN-SEMAINE.md`.
- **Demande Home Assistant 2026.5 ou plus récent** (entités d'heure). Plus ancien : les heures ne s'affichent pas, le reste marche.
- **Plage interdite** (nouveau, `plage_interdite` dans `config/solem.yaml` ou dans HA) : aucun arrosage du plan ne la touche. Chaîne trop longue : pas de proposition, et l'heure de début qui irait. **Elle n'arrête pas Solem** : alerte si Solem arrose encore dedans. Seulement avec `choix_jours: pont`.
- **« Valider » refuse un plan calculé avant une nouvelle interdiction** (heure limite, nuit, jours, plage). Un refus de plus, aucun envoi de plus. Demande le nouveau package.
- **Réglages changés dits dans la notification** ; le mercredi, un réglage changé depuis dimanche fait proposer le plan corrigé.
- Réglage impossible ou incomplet : l'ancien sert, et c'est dit. Fichier des réglages abîmé : **pas de plan**, une alerte.
- Le pont écoute de nouveaux sujets MQTT, les siens seulement ; il n'envoie toujours rien à Solem.
- Mise à jour : l'image d'abord (`MISE-EN-SERVICE.md`, § J), puis le package. Rien à changer dans `config/`. **Retour à une version plus ancienne : les réglages faits dans HA ne comptent plus, plage interdite comprise** ; la recopier dans le fichier.
- **Jamais essayé dans un vrai Home Assistant.** Paquet NAS pas publié avec ce lot.

## 0.9.0 (décembre 2026) : micro-aspersion des semis directs, alertes de recalcul
- **Micro-aspersion pendant la levée.** Le pont lit dans OTF les séries en semis direct (lecture seule). Pendant les 21 jours après le semis, toute la station est calculée avec le système `micro_aspersion` : son intensité, sa dose max, son écart max. Une seule planche en levée suffit. Pas pour les engrais verts, ni pour une série dont OTF note déjà le système. Dit dans le plan à blanc et dans ses alertes ; attribut `semis_direct`.
- **Réglage dans `config/zones.yaml`**, bloc `semis_direct` (`systeme`, `jours`, `types`) : absent, rien n'est déduit. **Secours à la main**, par vanne : `semis_direct: oui`, `non`, `auto` ou `{ du: …, au: … }`. Il passe devant OTF. Les 21 jours sont une hypothèse, à confirmer.
- **Calcul pendant un arrosage** : première alerte du plan, avec la vanne et l'heure d'ouverture. Seule l'eau déjà coulée est comptée ; recalculer quand l'arrosage est fini. Pas vu entre deux stations, ni si l'historique de HA n'est pas lu.
- **Un seul jour et une seule nuit ajoutés par semaine**, même quand un recalcul en a écrasé un autre : le plan garde les jours choisis depuis le début de la semaine (`donnees/`, pas publié).
- **Programmateur « en attente »** (changement gardé par Solem, pas encore reçu, Bluetooth ?) : dit en première ligne de la notification.
- **Envoi à Solem : textes seulement.** Le motif « en attente » est séparé de « on ne sait pas ». Conditions et appels inchangés.
- Réglages depuis Home Assistant : proposition écrite (`docs/PROPOSITION-8.md`), à valider, aucun code.
- Mise à jour, **dans cet ordre** : l'image (`MISE-EN-SERVICE.md`, § J), puis `config/zones.yaml` (§ M ; une version plus ancienne refuse `semis_direct`), puis le package (`docs/ha/PLAN-SEMAINE.md`). **Paquet NAS pas publié avec ce lot.**
- **Jamais essayé dans un vrai Home Assistant** : le nouveau texte du package n'a pas été exécuté.

## 0.8.0 (décembre 2026) : envoi des jours, heures et durées par Home Assistant
- **« Valider » peut envoyer le programme entier** (`choix_jours: pont`) : jours, heure et durées en un seul appel à Solem par programme, budget eau à 100 %. Programme complet ou rien. Toujours derrière le mode à blanc, le filtre des stations et « Valider ». Le pont, lui, n'envoie toujours rien.
- **Contrôles avant l'envoi** dans `sensor.<programmateur>_programmation` (intégration Solem 0.12.0 ou plus) : nom exact, programme pas désactivé à la main, pas d'autre programme actif inconnu, rien en cours d'arrosage ni dans les 15 min, plan encore à jour. Un arrosage d'avant le premier jour du plan n'est ni doublé ni sauté. Un doute retient toute la chaîne (jour ou nuit) ; un échec arrête la suite de la chaîne.
- **Relecture après l'envoi**, 10 min au plus : identique, ou « À VÉRIFIER » avec le nom de la sauvegarde.
- **Le package est à remplacer** (`docs/ha/PLAN-SEMAINE.md`). Il rallume le mode à blanc une fois. Sans le nouveau package, rien ne change : un plan « pont » reste à blanc.
- Plan publié : `envois_pont` donne aussi `chaine`, `stations`, `capteur`, `programmes_connus` et `premier_jour`.
- **Jamais essayé dans un vrai Home Assistant** : package simulé seulement (Jinja, services remplacés). Commencer par l'essai à blanc.

## 0.7.1 (décembre 2026) : eau du jour, vrais départs, nuit de plus
- **L'eau coulée après minuit compte.** Le bilan du sol s'arrête à la veille au soir. L'eau du jour du calcul, de minuit à maintenant (fin d'une nuit de vergers, arrosage à la main), est maintenant ôtée du manque de départ du plan. Attribut `arrosage_du_jour_mm` du capteur « manque ». Pas connue (vanne indisponible, historique non lu) : pas de proposition pour cette vanne, jamais 0.
- **Vrais départs de Solem.** Le bilan regarde si une vanne était indisponible à l'heure d'un départ. Il prend maintenant les heures réelles, lues dans l'historique de `sensor.<programmateur>_programmation` (intégration Solem 0.12). HA ne les montre pas : heures de `config/solem.yaml`, et c'est dit dans les alertes. Autre nom de capteur : `capteur_programmation: sensor.…` dans le programme.
- **Deux lectures de l'historique de HA** par calcul au lieu d'une (toujours `GET`, même jeton, même adresse).
- **Chaîne de nuit trop longue en semaine** : une nuit de plus pour tous si elle suffit, une seule par semaine ; avant, rien n'était proposé.
- Rien à changer dans la config.

## 0.7.0 (décembre 2026) : chaîne de nuit des vergers (montrée, pas envoyée)
- **Chaîne de nuit**, seulement avec `choix_jours: pont` : nouveau bloc `enchainement: nuit` de `config/solem.yaml` (`debut`, `fin`, `marge_min`, `ordre`). Les vergers arrosent les mêmes nuits, l'un après l'autre ; le plus exigeant décide du nombre de nuits. Règles : `docs/PROPOSITION-7.md` § 3.2 et 3.3.
- **Une nuit porte le nom de son soir.** Solem range un programme au jour de son heure de départ : un départ après minuit est donc écrit **le lendemain** (nuit du lundi, départ à 00:34 → mardi dans Solem). Jours et heures sont toujours calculés ensemble.
- **Jamais** la nuit du dimanche au lundi (le plan change), ni une nuit de changement d'heure, ni la nuit d'un jour interdit ou de sa veille.
- **Chaîne complète ou rien** : un verger inconnu, et aucun verger n'est proposé. Chaîne trop longue pour la nuit : une nuit de plus pour tous ; toujours trop longue : rien, et une alerte.
- **Mercredi et recalcul** : mêmes nuits, une seule ajoutée au plus. La nuit de ce soir compte tant que la chaîne n'a pas commencé.
- **Besoin des lignes d'arbres seulement** : nouveau réglage `surface_lignes_m2` par verger dans `config/zones.yaml`. L'eau tombe sur les lignes, pas sur la prairie : intensité sur les lignes = intensité × `surface_m2` / `surface_lignes_m2`, dans le plan **et** dans le bilan du sol. Absent : pas de proposition pour ce verger dans la chaîne de nuit (`surface_des_lignes_inconnue`), jamais une valeur devinée.
- **Rien ne part vers Solem** : comme en 0.6.0, tout est dans `envois_pont`, `envois` reste vide. L'envoi viendra avec la session 27d.
- **Limite connue** : l'eau coulée après minuit la nuit juste avant un calcul n'est pas encore comptée (le bilan s'arrête la veille à minuit) ; le manque du verger est alors surestimé. À régler avant tout envoi réel (27d).
- Pas encore là : vrais départs de Solem lus par le capteur *Schedule* (le bilan du sol regarde encore les `departs` déclarés), détection des semis directs, deuxième vague.
- Mise à jour : publier et importer l'image (`MISE-EN-SERVICE.md`, § J), puis recopier **`config/zones.yaml` et `config/solem.yaml`** (§ M). L'image d'abord : une version plus ancienne refuse `surface_lignes_m2`. Le package ne change pas depuis la 0.6.0. **Paquet NAS pas publié avec ce lot.**

## 0.6.0 (décembre 2026) : le pont choisit les jours d'arrosage (montrés, pas envoyés)
- **Nouveau réglage `choix_jours`** dans `config/solem.yaml` : `declare` (ou ligne absente) = comme avant, les jours sont ceux de `departs` ; `pont` = le pont choisit jours, heures et durées des programmes de la chaîne (`enchainement: ordre`). Règles : `docs/PROPOSITION-7.md` § 2.
- **Combien de jours** : pour chaque station, le plus grand de trois nombres : besoin / dose max par arrosage ; consommation / réserve facile au-delà de la cible ; période / écart max entre deux arrosages. Arrosages plus petits que la dose mini : moins de jours. Le programme suit sa station la plus exigeante. **Lesquels** : table fixe (1 : lun ; 2 : lun, jeu ; 3 : lun, jeu, sam ; 4 : + mar ; 5 : + ven ; 6 : + mer ; 7 : tous), sans les jours interdits.
- **Durée max = garde-fou** (`minutes_max` du programme, à changer librement) : un besoin plus grand donne un jour de plus, pas un arrosage plus long. Le sol peut limiter plus tôt (par exemple 11 min en micro-aspersion à 34 mm/h) : nouveau bloc `frequence` (écart max, dose mini, dose max par système ; infiltration ; jours interdits).
- **Chaîne de jour** : trop longue pour la journée, un jour de plus au plein champ, puis aux serres. Toujours trop longue avec tous les jours : ni jours ni heures, alerte. S'il reste des jours au-delà de l'eau facile, un jour de plus est essayé.
- **Programme complet ou rien** : une station inconnue et tout son programme est sans proposition (`programme_incomplet`) ; aucune heure n'est alors proposée pour la chaîne.
- **Mercredi et recalcul** : mêmes jours ; **un seul** jour ajouté par semaine, si une durée est au plafond sans couvrir le besoin, ou si les jours du programme sont tous passés et qu'il reste un besoin. Un jour devenu interdit est retiré, et dit. Écart max plus tenu à cause des jours interdits : alerte. Le jour du calcul ne compte que si la chaîne n'a pas encore commencé.
- **Rien de nouveau ne part vers Solem.** Un plan `pont` est publié dans l'attribut `envois_pont` (`jours`, `weekdays`, `jours_texte`, `pourquoi_jours`), avec `envois` vide : l'ancien package affiche « rien à proposer » et ne peut pas envoyer des durées sans leurs jours. Le nouveau package montre les jours, reste à blanc pour ces plans même si l'interrupteur est éteint, et refuse l'envoi. L'envoi des jours viendra avec la session 27d.
- Avec `pont`, il faut `enchainement: debut` (une seule heure) et le bloc `frequence` ; une erreur dans ces réglages = pas de plan. `departs` devient facultatif, mais **le garder** tant que Solem tourne avec : le bilan du sol y regarde si une vanne était indisponible à l'heure d'un départ.
- Pas encore là : chaîne de nuit et vergers (27c, toujours en observation), détection des semis directs, deuxième vague.
- Mise à jour : publier et importer l'image (`MISE-EN-SERVICE.md`, § J), recopier `config/solem.yaml` (§ M) **et** remplacer le package (`docs/ha/PLAN-SEMAINE.md`), les trois ensemble. **Paquet NAS pas publié avec ce lot.**

## 0.5.0 (décembre 2026) : enchaînement des programmateurs (heures de départ)
- **Nouveau : heures de départ enchaînées** (docs/PROPOSITION-6.md § 10) pour que la pompe commune tourne d'une traite. Chaque programme de la chaîne part à la fin du précédent (somme des durées de ses stations) plus une marge. Les heures (`start_times`) sont dans chaque envoi du capteur du plan ; l'attribut `enchainement` donne la ligne courte (« Heures : Nord 09:00, Sud 09:27 … → fin 10:38 »), la marge, les vagues, la plage d'arrosage et ce qui a été fait de chaque programme.
- **Réglages dans `config/solem.yaml`**, nouveau bloc `enchainement` (modèle : `config/solem.exemple.yaml`) : `ordre` (programmes enchaînés), `exclus` (gardent leurs heures, par exemple les vergers de nuit), `debut` (vide : heure du premier programme ; une heure par vague), `marge_min` (2 si absent), `heure_limite` (vide : seul minuit est refusé), `actif`. Tout programme qui a des heures doit être dans `ordre` ou `exclus`. Bloc absent, `actif: false` ou mal écrit (alerte du plan) : heures jamais changées ; le plan des durées n'est pas touché.
- **Règles** : toujours enchaînés, jamais deux programmes ensemble ; chaque vague (1ʳᵉ heure du jour, 2ᵉ heure…) enchaînée à part ; un programme sans départ dans la période ou à 0 min partout est sauté (la chaîne continue) ; un programme qui arrose avec une durée inconnue (station sans proposition) arrête la chaîne (lui et les suivants gardent leurs heures, alerte) ; programmes périodiques comptés comme s'ils arrosaient tous le même jour (un jour sans l'un d'eux, la pompe s'arrête un moment, jamais de chevauchement). **Aucune heure proposée** si la chaîne passe minuit, dépasse l'heure limite, ou si une vague déborde sur la suivante (alerte). Un programme exclu qui part pendant la chaîne est signalé.
- **Package** (modèle et version de la ferme) : la notification montre les heures en une ligne. Après « Valider », les heures partent **dans le même appel** que les durées (pas d'envoi en plus), seulement si : le pont en a calculé, aucune station n'est écartée par le filtre, aucun programme n'est sauté sauf « programmateur inactif », et « Valider » est touché **hors de la plage d'arrosage** de la chaîne (sinon un programme déjà passé le matin pourrait repartir à sa nouvelle heure). Sinon : « Heures de départ non envoyées (raison) : Solem garde ses heures. » À blanc : « Aurait envoyé : … départ 09:27 ». Les heures sont contrôlées une seconde fois juste avant l'appel.
- Mise à jour : publier et importer l'image (`MISE-EN-SERVICE.md`, § J), **recopier `config/solem.yaml`** sur le NAS (le script ne l'écrase jamais : § M), remplacer le package (`docs/ha/PLAN-SEMAINE.md`). Rien à changer dans `.env`. **Paquet NAS pas publié avec ce lot.** Le format de `start_times` attendu par l'intégration Solem (liste d'heures « HH:MM ») est à vérifier avant le premier envoi réel.

## 0.4.1 (décembre 2026) : recalcul sur la semaine en cours, plan valide jamais remplacé, diagnostic de Home Assistant
- **Recalcul hors dimanche = semaine en cours** (décision du maraîcher, 21/12) : le bouton « Recalculer le plan » ou `npm run plan` un lundi, mardi, jeudi, vendredi ou samedi calcule les **jours restants de la semaine en cours**, du jour même (ou du lendemain si tous les départs du jour sont passés) au dimanche : nouveau type de plan `recalcul`. Le dimanche : la semaine suivante (lundi → dimanche). Le mercredi (7 h ou bouton) : du mercredi au dimanche, comparé au plan du dimanche, comme avant. Avant, un recalcul le lundi à 1 h visait la semaine suivante, où la prévision ne va pas encore : « ET0 inconnue » partout, rien à proposer.
- **Les départs du jour déjà passés ne comptent plus** (mercredi et recalcul) : la durée se répartit sur les départs à venir.
- **Un recalcul sans proposition ne remplace jamais un plan valide** (bouton ou `npm run plan` : plan en erreur, ou aucune station proposée) : le plan valide encore en cours est gardé et republié avec le motif (attribut `recalcul_sans_proposition`). Les rendez-vous du dimanche 18 h et du mercredi 7 h publient toujours (Home Assistant attend leur plan, même en erreur).
- **Qui a demandé le calcul** : attribut `origine` du plan (`rendez_vous`, `bouton`, `commande`) et première ligne du journal (« demandé par : … »). Un redémarrage de Home Assistant ou du pont ne recalcule jamais : il republie.
- **Mercredi** : une vanne proposée le mercredi mais pas le dimanche est proposée et dite (« Proposée ce mercredi, pas dans le plan du dimanche »).
- **Home Assistant injoignable** : le message donne la **cause technique** (par exemple « connexion refusée … (ECONNREFUSED) », « nom de machine introuvable … (ENOTFOUND) », « redirection refusée »), jamais l'adresse ni le jeton. Un jeton entre guillemets, avec un espace ou un accent est signalé avant tout appel. Nouvelle commande **`npm run ha:tester`** : un seul GET `/api/` avec le jeton, affiche le code HTTP ou la cause (`MISE-EN-SERVICE.md`, § O).
- **Package** (modèle et version de la ferme) : nouvelle automatisation « Ferme plan recalcul » (propose un recalcul en semaine dès qu'il arrive, ou dit « recalcul sans proposition ») ; **la période est dite** dans le titre et la première ligne (« plan recalculé, du 22/12 au 27/12 ») ; la méthode (« avec le bilan du sol ») s'affiche enfin (elle manquait à la copie figée du plan en 0.4.0) ; le mercredi n'est « maintenu » que si le plan du dimanche a été **validé** (sinon proposé en entier) ; stations écartées par le filtre marquées « [non envoyée : filtre] » ; filtre relu juste avant chaque appel à Solem.
- Mise à jour : publier et importer l'image (`MISE-EN-SERVICE.md`, § J), puis remplacer le package (`docs/ha/PLAN-SEMAINE.md`, « Mettre à jour le package »). Rien à changer dans `.env` ni `config/`. **Paquet NAS pas publié avec ce lot.**

## 0.4.0 (décembre 2026) : besoin de la semaine avec le bilan du sol (version 2)
- **Nouveau : le besoin tient compte du sol.** Besoin = manque du sol au départ + consommation (ETM) de la période − pluie utile prévue − cible (le milieu de l'eau facile, `config/sol.yaml`), jamais moins de 0. Un sol encore au-dessus de la cible donne 0 min (en décembre, les serres sont souvent à 0).
- Le manque de départ est celui du bilan (samedi soir), avancé jusqu'au dimanche soir sans compter l'arrosage du dimanche (un peu plus de besoin, côté prudent). Le bouton « Recalculer » ne propose une semaine suivante avec le bilan que le dimanche (le mercredi : les jours restants) ; un autre jour : pas de proposition (« jours sans arrosage connu »).
- **Vérification** : le pont rejoue la semaine avec les durées proposées. Si le manque prévu dépasse l'eau facile (RAW) un jour, alerte « plan juste » ; le plan ne change pas tout seul. Nouveaux attributs de `besoin de la semaine` : `methode`, `besoin_brut_mm` (l'ancienne méthode, pour comparer), `manque_depart_mm`, `remplissage_depart_pct`, `cible_mm`, `raw_mm`, `manque_prevu_mm`, `manque_max_prevu_mm`, `jours_au_dela_raw`, `drainage_prevu_mm`, `plan_juste`.
- **Manque inconnu = pas de proposition** pour la vanne (Solem garde sa durée) ; la raison et l'ancienne méthode sont données pour information. **Sans jeton HA** (`HA_JETON`), les arrosages sont inconnus : aucune vanne cultivée n'est proposée. Créer le jeton avant (`MISE-EN-SERVICE.md`, § N).
- **Le mercredi 7 h relit aussi le bilan** (manque de mardi soir) et compare le nouveau besoin à ce que les durées du dimanche apportent jusqu'au dimanche.
- **Vanne indisponible longtemps** : indisponible dans Home Assistant plus de 2 h cumulées dans une journée (même hors heure de départ) : ce jour devient inconnu. Seuil `indisponible_max_min` dans `config/sol.yaml` (120 si absent).
- `npm run plan` calcule aussi le bilan (et le publie, sauf à blanc).
- **Package** (modèle et version de la ferme) : la notification dit la méthode (« avec le bilan du sol ») et, par station, le remplissage du sol au départ (« 3,9 mm, sol 100 % »). Remplacer le package (`docs/ha/PLAN-SEMAINE.md`, « Mettre à jour le package »).
- Mise à jour : publier la 0.3.0 d'abord (jeton HA), puis la 0.4.0 ; ajouter `indisponible_max_min: 120` à `config/sol.yaml` (facultatif). **Paquet NAS pas publié avec ce lot.**

## 0.3.0 (décembre 2026) : bilan du sol (manque et remplissage par vanne)
- **Nouveau : bilan d'eau du sol** pour chaque vanne, avec le moteur hydrique commun (v0.3.0). Le dimanche à 18 h (avec le plan) et à chaque appui sur « Recalculer le plan », le pont relit les 7 jours d'avant : ET0 et pluie passées (même requête Open-Meteo que le plan), Kc de chaque jour, et les ouvertures des vannes dans l'historique de Home Assistant. Il les garde dans `donnees/bilan/` et recalcule le bilan depuis le début du suivi.
- Nouveaux capteurs par vanne : `manque d'eau du sol` (mm, 0 = sol plein) et `remplissage du sol` (%). Attributs : réserve (RU), eau facile (RAW), cible, jours inconnus sur 7 jours, raison, pluie, arrosage et ETM des 7 jours.
- **Une valeur inconnue reste inconnue** : un jour non relu, un arrosage d'eau inconnue (vanne figée ouverte, indisponible au départ, intensité inconnue) ou un Kc inconnu rendent le manque « inconnu » jusqu'à ce que le sol se remplisse (grosse pluie ou arrosage).
- **Le plan ne change pas** (version 1) : les durées proposées ne tiennent pas encore compte du bilan. Ce sera la session 7.
- Lecture de Home Assistant **seulement en GET** (historique des vannes), une fois par calcul. Il faut un jeton : créer un utilisateur HA **non administrateur**, un jeton longue durée, et le coller dans `.env` (`HA_URL`, `HA_JETON`, `SOURCE_HA_HISTORIQUE=vrai`). Sans jeton : arrosages inconnus, le capteur le dit, le plan continue.
- Nouveau fichier privé `config/sol.yaml` (modèle `config/sol.exemple.yaml`) : réserve du sol (80 mm jardins, 160 mm vergers, à confirmer), début du suivi (vide = date du premier calcul, « sol plein » ce jour-là).
- Nouvelle commande : `npm run bilan` (`-- --a-blanc` ; en dev `-- --date=2027-06-13` avec les fausses sources).
- `ha:retirer` retire aussi les capteurs du bilan (dev).
- Mise à jour : `MISE-EN-SERVICE.md`, § N. **Paquet NAS pas publié avec ce lot** (le maraîcher publie d'abord la 0.2.3).

## 0.2.3 (décembre 2026) : nouvelles tentatives si Open-Meteo est en panne, bouton « Recalculer » dans la notification
- **Open-Meteo en panne** (réseau, délai dépassé, réponse 500 à 599) au calcul du dimanche 18 h ou du mercredi 7 h : le pont refait le calcul à +10, +20, +40 et +60 min (dernière tentative avant 19 h 45 le dimanche, avant 9 h le mercredi). Il respecte l'attente demandée par Open-Meteo (`Retry-After`). Le capteur `Plan de la semaine` montre l'erreur dès le premier échec et la garde tant qu'aucune tentative n'a réussi. Une réponse 400 à 499 (requête refusée, quota) n'est pas retentée. Cinq appels au plus par calcul.
- Le bouton « Recalculer le plan » ne retente pas : un seul calcul, résultat en une minute environ.
- **Package : bouton « Recalculer »** dans la notification « Plan d'arrosage : pas de proposition », quand le plan manque, est en erreur, est d'un autre type ou a plus de 6 h. Il appuie sur le bouton du pont, attend le nouveau plan (5 min au plus), puis relance la proposition : mêmes contrôles, mode à blanc respecté, même heure limite de réponse. Encore en échec : nouvelle notification avec le motif et le bouton. Pas de bouton pour « rien à proposer », « plan maintenu », un pont en panne, ni un autre jour que le dimanche (ou le mercredi pour le plan corrigé).
- Mise à jour : publier et importer l'image (`MISE-EN-SERVICE.md`, § J), puis remplacer le package (`docs/ha/PLAN-SEMAINE.md`, « Mettre à jour le package »). Rien à changer dans `.env` ni `config/`.

## 0.2.2 (décembre 2026) : durées justifiées, capteurs de retour après un redémarrage de Home Assistant
- **Besoin visible** : le plan de la semaine donne l'ET0 cumulée, la pluie prévue et la pluie utile, et le besoin en mm de chaque station. La notification commence par « Semaine : ET0 … mm, pluie prévue … mm (utile …) », puis « Exemple Nord : st. 1 = 13 min (2,7 mm) ».
- **Notification plus courte** sur le téléphone : une ligne par programme, programmes à 0 min et programmateurs pas actifs regroupés. Le texte complet reste dans Home Assistant.
- **Redémarrage de Home Assistant** : le pont republie ses capteurs dans la minute, au lieu de les laisser « indisponibles » jusqu'à la nuit. Pareil si le broker redémarre.
- `Plan de la semaine` existe dès le démarrage, « inconnu » tant que rien n'est calculé.
- **Package : filtre « stations autorisées »** (`input_text.ferme_plan_stations_autorisees`) pour essayer l'envoi réel sur une seule station. Jamais réglé, il bloque l'envoi réel.
- Mise à jour : publier et importer l'image (`MISE-EN-SERVICE.md`, § J), puis remplacer le package (`docs/ha/PLAN-SEMAINE.md`, « Mettre à jour le package »). Rien à changer dans `.env` ni `config/`.

## 0.2.1 (décembre 2026) : plan de la semaine proposé dans Home Assistant, à blanc
- **Besoin 0 → 0 min** : une vanne cultivée dont le besoin de la semaine est nul (pluie prévue suffisante) est proposée à 0 min, plus au plancher. Le plancher `minutes_min` ne sert que si le besoin est plus grand que 0. Les vannes cultivées mises à 0 sont dites en alerte. Kc inconnu : toujours pas de proposition.
- **Nouveau bouton « Recalculer le plan »** (`button.pont_otf_recalculer_plan`) : relance le calcul dans la minute (dès qu'aucune autre tâche ne tourne). Le mercredi, il calcule les jours restants ; les autres jours, la semaine suivante. Il n'envoie rien à Solem et n'appelle pas OTF. Le pont garde pour cela une connexion MQTT ouverte et n'écoute que ce sujet.
- Un recalcul à la main du lundi au mercredi n'efface plus le plan du dimanche, dont le contrôle du mercredi a besoin.
- **Package Home Assistant** : `docs/ha/plan_semaine.exemple.yaml`, guide `docs/ha/PLAN-SEMAINE.md`. Notification Valider / Refuser le dimanche à 20 h et, si besoin, le mercredi. À blanc par défaut.
- `scripts/publier-nas.ps1` pose aussi `config/solem.yaml` s'il manque sur le NAS.
- Mise à jour depuis la 0.1.x : `MISE-EN-SERVICE.md`, § M (nouvelles lignes dans `.env`).
- Retour à la 0.1.2 possible : les capteurs du plan deviennent indisponibles au bout de 5 jours et le bouton ne fait plus rien.

## 0.2.0 (décembre 2026) : plan de la semaine, sans envoi
- **Nouveau : plan de la semaine** (version 1, sans bilan du sol). Le dimanche à 18 h, le pont calcule pour chaque vanne le besoin en eau du lundi au dimanche suivants (ET0 et pluie prévues d'Open-Meteo, Kc du jour) et une **durée par départ** pour chaque station Solem. Le mercredi à 7 h, il recalcule les jours restants et dit s'il faut proposer de nouvelles durées (écart de plus de 20 % et d'au moins 3 mm).
- Nouveaux capteurs : `Plan de la semaine`, et par vanne `besoin de la semaine` (mm) et `durée proposée` (min). **Le pont n'envoie rien à Solem** et n'appelle aucun service de Home Assistant : l'envoi après « Valider » viendra avec l'automatisation de HA (session 6c), à blanc par défaut.
- Nouveau fichier privé `config/solem.yaml` (vanne → programmateur, programme, station ; heures et jours de départ ; plancher et plafond). Modèle : `config/solem.exemple.yaml`.
- Nouveaux réglages dans `.env` : `SOURCE_METEO` (`faux` par défaut), `METEO_LATITUDE`, `METEO_LONGITUDE`. Sans coordonnées : pas de plan, le reste du pont continue.
- Nouvelle commande : `npm run plan` (`-- --a-blanc` sans envoi ; `-- --mercredi` ; en dev `-- --date=2027-06-13` avec la fausse météo).
- Le passage de 02 h 30 (Kc, alertes) ne change pas. Le calcul du plan ne lit pas OTF (il reprend le plan lu la nuit). Une requête Open-Meteo par calcul, deux par semaine.
- `ha:retirer` retire aussi les capteurs du plan (dev).
- **Paquet NAS pas encore publié** : il le sera avec la session 6c.

## 0.1.2 (décembre 2026)
- **Trois saisons lues** : le pont lit les séries, les emplacements et les interventions de la saison demandée **et** de la précédente et de la suivante. Une culture mise en terre à l'automne pour la saison suivante n'est plus invisible (une vanne ne dit plus « aucune culture » à tort). Une saison voisine inconnue d'OTF est seulement signalée.
- Pour un jour donné, seules comptent les cultures présentes ce jour-là. Une série d'une saison passée sans aucune fin connue est « à traiter » (elle n'est pas dite finie).
- Les interventions sont lues par saison : celles qui n'ont pas de série (hors série) ne sont plus lues. La lecture grossit moins d'année en année.
- Les séries « surface libre » ne sont plus silencieuses : une ligne « à traiter » par série, et une vanne qui n'a que cela reste « inconnu » (jamais 0). Leur surface n'est pas encore comptée.
- `npm run otf:verifier` affiche maintenant le nombre d'appels et une mesure (séries des saisons voisines, surface libre, planches partiellement occupées, récoltes prévues par mois).
- Une lecture complète fait 17 appels pour trois saisons (une page par liste).
- Le plan gardé dans `donnees/` par la 0.1.1 est refusé au premier démarrage : le pont relit OTF une fois (17 appels), puis tout est comme avant.
- Retour à 0.1.1 possible : le plan gardé dans `donnees/` reste lisible par la 0.1.1.

## 0.1.1 (décembre 2026)
- Dans `donnees/` : `dernier-passage.json` (état du dernier passage) et `journal.log` (les lignes de la console, tournant).
- Journaux du conteneur : plus de pilote imposé, pour que l'onglet Journal de Container Manager les affiche.
- `ha:retirer` (dev) retire les capteurs des vraies vannes même avec `SOURCE_OTF=faux`.
- `donnees/` reste compatible : retour à 0.1.0 possible.

## 0.1.0 (décembre 2026) : première mise en service
- Kc du jour par vanne, publié dans Home Assistant (appareil « Pont OTF »). Aucune commande d'arrosage.
- Un passage au démarrage, puis chaque nuit à 02 h 30, heure de Paris.
- Au démarrage, un plan lu il y a moins de 20 h est réutilisé sans appeler OTF.
- OTF en panne : deux nouveaux essais à 30 minutes. Broker injoignable : nouvel envoi toutes les 15 minutes, au moins 90 minutes et jusqu'à 04 h 00.
- Une vanne retirée de `config/zones.yaml` voit ses capteurs retirés.
