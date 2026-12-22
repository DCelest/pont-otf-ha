# Mise en service sur le NAS (Synology, Container Manager)

Le pont tourne dans un conteneur, lit OTF chaque nuit et publie des capteurs dans Home Assistant.
Il n'ouvre aucun port et ne commande aucune vanne.

Les libellés exacts de Container Manager peuvent différer un peu selon la version de DSM : ils n'ont pas été vérifiés écran par écran.

## A. Avant le premier démarrage (liste à cocher)
- [ ] D'abord : plus de `npm.cmd run surveiller` en marche sur le PC (sinon il republie les capteurs de dev).
- [ ] Sur le PC, `.env` avec `PONT_ENV=dev`, `SOURCE_OTF=vrai`, puis `npm.cmd run ha:retirer` : les capteurs « Pont OTF (dev) » disparaissent de Home Assistant. La commande vide les capteurs des vannes de `config/zones.yaml`, de l'exemple et de la dernière publication de dev.
- [ ] Dans les tableaux de bord et automatisations de Home Assistant (carte d'irrigation comprise), remplacer le préfixe `sensor.pont_otf_dev_` par `sensor.pont_otf_`.
- [ ] Sur le NAS, `.env` avec `SOURCE_OTF=vrai` et la bonne `OTF_SAISON` (étape C).
- [ ] `config\zones.yaml` et `config\especes.yaml` présents dans le dossier du NAS et à jour.

## B. Écrire le paquet (sur le PC)
1. Lancer Docker Desktop.
2. Dans PowerShell, dans le dossier du projet :
   `powershell -ExecutionPolicy Bypass -File scripts\publier-nas.ps1`
3. La dernière partie doit dire « Paquet écrit : version … ». Lire les avertissements en jaune.

Le paquet contient `image/`, `compose.yaml`, `.env.exemple`, ce guide, `VERSION.txt`, les notes de version, `MANIFESTE.sha256`, `config/` et `donnees/`.

## C. Créer `.env` (à la main, une seule fois)
1. Dans PowerShell, une ligne à la fois :
   `if (-not (Test-Path D:\pont-otf-ha\.env)) { Copy-Item D:\pont-otf-ha\.env.exemple D:\pont-otf-ha\.env }`
   `notepad D:\pont-otf-ha\.env`
   La première ligne ne fait rien si `.env` existe déjà.
2. Remplir `OTF_SAISON`, `OTF_API_TOKEN`, `MQTT_URL` (`mqtt://` puis l'adresse de Home Assistant puis `:1883`), `MQTT_UTILISATEUR`, `MQTT_MOT_DE_PASSE`, et pour le plan de la semaine `SOURCE_METEO=vrai`, `METEO_LATITUDE`, `METEO_LONGITUDE` (§ M). Enregistrer, fermer.
3. Une valeur qui contient `$` ou `#` s'entoure d'apostrophes : `MQTT_MOT_DE_PASSE='abc$def'`.

Ne jamais coller ce fichier ni un de ses secrets dans une conversation.

## D. Importer l'image
Container Manager → **Image** → **Action** (ou **Ajouter**) → **Importer depuis un fichier** → choisir le fichier `.tar` du dossier `pont-otf-ha/image/` indiqué dans `VERSION.txt`.

## E. Créer le projet
1. Container Manager → **Projet** → **Créer**.
2. Nom : `pont-otf-ha`. Chemin : le dossier `pont-otf-ha` du partage Docker (`/volume1/Docker/pont-otf-ha`).
3. Source : utiliser le fichier `compose.yaml` présent dans le dossier. S'il n'est pas proposé, choisir « Importer » et désigner ce fichier.
4. Ne pas configurer de portail web. Valider : le projet démarre.

## F. Ce qu'on doit voir
- Deux conteneurs. `pont-otf-ha-droits` est **arrêté** avec le code 0 : c'est normal (il prépare les droits puis s'arrête). `pont-otf-ha` est en marche.
- Journal de `pont-otf-ha` : onglet **Journal** du conteneur, ou fichier `donnees/journal.log` (File Station) :
  ```
  … · Pont OTF · état ok · Kc du AAAA-MM-JJ · N vannes
  Envoyé : X messages de discovery, Y états.
  Prochain passage : JJ/MM/AAAA 02:30:00 (heure de Paris).
  ```
- Dans Home Assistant : Paramètres → Appareils et services → MQTT → appareil **« Pont OTF »**. `État` = `ok`, attribut `calcule_le` du jour.
- Deux fichiers dans `donnees/`, lisibles avec File Station ou depuis le PC, sans secret ni adresse réseau :
  - `dernier-passage.json` : le dernier passage (heure, `etat`, `calcule_le`, nombre de vannes, messages envoyés, `a_traiter`, `informations`, nouveaux essais, appels OTF, `erreur`). Les heures qui finissent par `Z` sont en temps universel (une ou deux heures de moins qu'à Paris).
  - `journal.log` : les mêmes lignes que la console, à l'heure de Paris. 300 Ko au plus, puis `journal.1.log` et `journal.2.log`.
- Onglet Journal vide ? Lire `donnees/journal.log`. En secours, en SSH, une ligne à la fois :
  `cd /volume1/Docker/pont-otf-ha && sudo -v`
  `sudo docker logs -t --tail 30 pont-otf-ha`

## G. Critère de fin : 3 nuits sans erreur
Chaque matin, trois jours de suite :
- capteur `État` = `ok` et attribut `calcule_le` à la date du matin, vers 02 h 30 (ou, sans Home Assistant, dans `donnees/dernier-passage.json` : `etat` = `ok`, `erreur` = `null`, `messages_envoyes` qui n'est pas `null` et `calcule_le` du jour) ;
- journal : une ligne « état ok » et une ligne « Envoyé » par nuit, pas de « Échec », « échouée » ni « Passage échoué » ;
- capteur `Alertes` : lire `a_traiter`.

## H. Messages d'erreur
| Message | Que faire |
| --- | --- |
| `Broker MQTT : connexion refusée` | Nom ou mot de passe MQTT dans `.env`. |
| `Broker MQTT injoignable` | Adresse ou port dans `MQTT_URL` ; Home Assistant allumé ? Le pont réessaie toutes les 15 minutes, au moins 90 minutes et jusqu'à 04 h 00. |
| `Jeton OTF refusé (401)` | Recréer la clé OTF, la mettre dans `.env`, recréer le conteneur (§ I). Si le plan du cache a moins de 20 h, la nouvelle clé n'est essayée qu'à 02 h 30. |
| `quota du jour atteint` ou `Trop d'appels à OTF` | Attendre le lendemain. Ne pas redémarrer en boucle. |
| `config/zones.yaml manque` ou `a N erreur(s)` | Corriger le fichier dans `config/`, redémarrer le projet. |
| `METEO_LATITUDE ou METEO_LONGITUDE est vide`, `config/solem.yaml manque` | Plan de la semaine seulement : § M. |
| `Bouton « Recalculer le plan » : Broker MQTT…` | Le pont réessaie chaque minute ; le reste n'est pas touché. |
| `donnees/ n'est pas modifiable` | Arrêter puis démarrer le projet (le service `droits` répare). |
| `Home Assistant injoignable (…)` (bilan du sol) | La parenthèse dit la cause : `ECONNREFUSED` (port ou HA arrêté), `ENOTFOUND` (nom mal écrit), « redirection refusée » (adresse pas directe). Vérifier `HA_URL`, puis § O. |
| `HA_JETON est entre guillemets`, `contient un espace` ou `un caractère interdit` | Corriger la ligne `HA_JETON=` dans `.env` (une seule ligne, sans guillemets), recréer le projet (§ I). |
| `Home Assistant a refusé le jeton (401)` | Recréer le jeton (§ N), garder **une seule** ligne `HA_JETON` dans `.env`. |

## I. Changer un réglage
- `config/` (vannes, espèces, méthodes) : modifier le fichier, puis **redémarrer** le projet. Si le plan du cache a moins de 20 h, il est réutilisé sans appel à OTF ; sinon le pont relit OTF.
- `.env` ou `compose.yaml` : un simple redémarrage **ne les relit pas**. Recréer : Projet → Arrêter, Nettoyer (les fichiers restent), puis Générer. En SSH : `cd /volume1/Docker/pont-otf-ha && sudo -v` puis `sudo docker compose up -d`.
- Forcer une relecture d'OTF (plan modifié dans la journée) : arrêter le projet, supprimer `donnees/plan-otf-vrai.json`, démarrer. Sinon, le passage de 02 h 30 le fera tout seul.
  Si Windows ou File Station refuse la suppression (le dossier appartient au compte du pont), en SSH : `cd /volume1/Docker/pont-otf-ha && sudo -v` puis `sudo rm donnees/plan-otf-vrai.json`.

## J. Mettre à jour
1. Sur le PC : étape B (le `.env` et la config du NAS ne sont pas touchés).
2. Container Manager : importer la nouvelle image (étape D).
3. Recréer le projet (§ I, deuxième point) : le nouveau `compose.yaml` désigne la nouvelle image.
4. Vérifier le journal (étape F).

## K. Retour arrière
La version précédente est gardée dans `image/` et son `compose.yaml` s'appelle `compose.precedent.yaml`.
1. Arrêter le projet.
2. Renommer `compose.yaml` en `compose.nouveau.yaml` (remplacer celui d'un retour arrière précédent), puis copier `compose.precedent.yaml` sous le nom `compose.yaml`.
3. Si l'ancienne image n'est plus dans Container Manager, l'importer depuis `image/`.
4. Recréer le projet (§ I).

Une version 0.1.0 n'écrit ni `dernier-passage.json` ni `journal.log` : après un retour, ces deux fichiers restent figés.

Retour de la 0.2.x à la 0.1.x : les lignes `METEO_` de `.env` ne gênent pas. Le plan n'est plus calculé : Home Assistant refuse un plan de plus de 6 h, donc ne propose plus rien.

## L. Arrêter
Container Manager → Projet `pont-otf-ha` → **Arrêter**. Home Assistant et les vannes continuent sans le pont ; ses capteurs deviennent « indisponibles » au bout de 36 h.

## M. Passer de la 0.1.x à la 0.2.x (plan de la semaine)
À faire **avant** de recréer le projet (§ J, point 3). Sans ces réglages, le Kc continue, mais le plan est « en erreur » et le dit.
1. Écrire le paquet (§ B). Le script pose `config\solem.yaml` s'il manque sur le NAS et ne l'écrase jamais. S'il dit « différent sur le NAS », comparer, puis recopier à la main :
   `Copy-Item config\solem.yaml D:\pont-otf-ha\config\solem.yaml`
2. Ouvrir le `.env` du NAS : `notepad D:\pont-otf-ha\.env`. Ajouter à la fin, sans espace autour du `=` :
   - `SOURCE_METEO=vrai` (`faux` est refusé sur le NAS) ;
   - `METEO_LATITUDE=` et `METEO_LONGITUDE=` : position de la ferme en degrés, avec un point, 2 décimales.
3. Importer l'image (§ D), puis **recréer** le projet (§ I : un redémarrage ne relit pas `.env`).
4. Le journal doit dire `Prochain passage` ou `Prochain calcul du plan`. Dans Home Assistant, appareil « Pont OTF » : le bouton **Recalculer le plan** est là.
5. Appuyer sur le bouton. Dans les 2 minutes : `Bouton « Recalculer le plan » : calcul demandé` puis `Plan envoyé` dans le journal, et le capteur **Plan de la semaine** a un nombre. Il est inconnu ? Lire son attribut `erreur`.
6. Ensuite seulement : poser le package de Home Assistant (guide `docs/ha/PLAN-SEMAINE.md` du dépôt), à blanc.

Le plan est calculé le dimanche à 18 h et le mercredi à 7 h (réglable depuis la 0.20.0 : écran « Home Assistant » de la page, ou `heures_plan` dans `config/solem.yaml`). Au printemps et à l'automne, remettre à jour les heures et les jours de départ dans `config/solem.yaml`, puis redémarrer le projet.

## N. Passer à la 0.3.0 (bilan du sol)
À faire **avant** de recréer le projet. Sans ces réglages, le plan continue ; seul le bilan du sol est « inconnu » ou « en erreur », et le dit.
1. **Créer un utilisateur Home Assistant non administrateur**, réservé au pont : Paramètres → Personnes → Ajouter une personne, nom par exemple « pont-otf », « Autoriser la connexion » coché, **« Administrateur » décoché**. Choisir un mot de passe soi-même.
2. Se connecter à HA avec cet utilisateur (fenêtre privée du navigateur). Cliquer sur son nom en bas à gauche → onglet **Sécurité** → **Jetons d'accès longue durée** → Créer un jeton, nom « pont-otf-ha ». Copier le jeton (il ne s'affiche qu'une fois).
3. Ouvrir le `.env` du NAS : `notepad D:\pont-otf-ha\.env`. Ajouter à la fin, sans espace autour du `=` :
   - `SOURCE_HA_HISTORIQUE=vrai` (`faux` est refusé sur le NAS) ;
   - `HA_URL=` : l'adresse de HA vue du NAS, par exemple `http://adresse-de-ha:8123` ;
   - `HA_JETON=` : coller le jeton.
4. Écrire le paquet (§ B) : il pose `config\sol.yaml` s'il manque sur le NAS (réserve 80 mm jardins, 160 mm vergers, début du suivi vide = date du premier calcul). Ne jamais l'écraser ensuite : le début du suivi est retenu dans `donnees/bilan/`.
5. Importer l'image (§ D), puis **recréer** le projet (§ I).
6. Appuyer sur **Recalculer le plan**. Dans les 2 minutes : `Bilan du sol (relu du … au …)` puis `Plan et bilan du sol envoyés` dans le journal. Dans HA, chaque vanne a **manque d'eau du sol** et **remplissage du sol**. Le premier jour : 0 mm et 100 % (hypothèse « sol plein »). Le dimanche suivant : de vrais chiffres.
7. Manque « inconnu » ? Lire l'attribut `raison_inconnu` et `historique_ha` : « HA_JETON est vide », « refusé le jeton (401) » (refaire les points 2 et 3), « indisponible au départ de … » (vanne sans liaison ce jour-là). Il redevient connu après une grosse pluie ou un arrosage qui remplit le sol.

Le jeton ne sert qu'à **lire** l'historique des vannes, une fois par dimanche. Le pont n'appelle aucun service de HA. Pour le retirer : supprimer le jeton dans le profil de l'utilisateur « pont-otf ».

## O. Tester la liaison avec Home Assistant (0.4.1)
Une seule requête de lecture (`GET /api/`, avec le jeton) ; rien n'est écrit, aucun service de HA n'est appelé. Le jeton et l'adresse ne sont jamais affichés.
- **Sur le NAS** : Container Manager → Conteneur → `pont-otf-ha` → Action → **Ouvrir le terminal** → Créer → commande `node src/sol/ha-tester-cli.ts` (les noms exacts des menus peuvent varier selon la version de DSM).
- **Sur le PC** (avec `HA_URL` et `HA_JETON` dans le `.env` du PC) : `npm run ha:tester`.

Réponses : « Home Assistant répond (200) et accepte le jeton » = tout va bien. « refuse le jeton (401) » : recréer le jeton, une seule ligne `HA_JETON`. « injoignable : connexion refusée (ECONNREFUSED) » : port ou HA arrêté. « nom de machine introuvable (ENOTFOUND) » : adresse mal écrite. « HA_JETON est entre guillemets » : retirer les guillemets.

## P. Ranger les réglages dans donnees/config/ (0.12.0, facultatif)
Pas nécessaire aujourd'hui : cela prépare la page « Réglages ». Sans cette commande, rien ne change. Attendre la fin de la semaine à blanc.
Sur le NAS : terminal du conteneur `pont-otf-ha` (§ O), commande `node src/reglages/reglages-cli.ts` suivie d'un mot. Sur le PC : `npm run reglages -- ` suivi du mot. Ne pas toucher aux réglages dans HA pendant la commande.

| Mot | Effet |
| --- | --- |
| `exporter` | écrit `donnees/exports/reglages-….json` (réglages et journal du sol, sans mot de passe) ; marche aussi avant la migration |
| `migrer --a-blanc` | montre ce qui serait fait, n'écrit rien |
| `migrer` | `donnees/config/` sert à la place de `config/` ; redémarrer ensuite le conteneur |
| `versions` | liste les versions, qui a changé quoi |
| `revenir` ou `revenir 12` | reprend la version d'avant, ou la 12 ; rien n'est effacé |
| `importer <fichier>` | remplace **tous** les réglages par ceux d'un export, et dit ce qui change, interdictions d'abord (essayer avant avec `--a-blanc`) |
| `extraire <fichier>` | écrit les YAML d'un export, à remettre dans `config/` |
| `quitter` | revient à `config/` et aux réglages de HA d'avant la migration ; **ceux changés depuis ne comptent plus**, interdictions comprises |

**Avant de remettre une image plus ancienne que la 0.12.0 : `quitter` d'abord.**

## Sauvegarde
Sauvegarder le dossier `pont-otf-ha` du partage Docker : `config/`, `donnees/` et `.env` (qui contient des secrets).
