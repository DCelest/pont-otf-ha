# Essayer la page « Réglages » dans Home Assistant (sessions 9b à 9h)

L'application d'essai ne fait que servir la page : ni MQTT, ni OTF, ni Solem, aucun mot de passe. Ce qu'on y change change **sa copie** des réglages, pas l'arrosage. **Le pont reste dans son conteneur** ; ne pas l'arrêter.
But de l'essai : savoir si la page s'ouvre bien dans HA, sur le téléphone et à distance, et si les écrans qui modifient sont clairs.

## La regarder sur le PC (sans Home Assistant)
```powershell
npm run page
```
Puis ouvrir `http://127.0.0.1:8099/`. Ce PC seulement. `SOURCE_OTF` du `.env` dit quels réglages sont montrés. Ctrl+C pour arrêter.

## La poser dans Home Assistant
Il faut : **Home Assistant OS** (Paramètres → À propos), version 2026.5 ou plus, une sauvegarde de HA, et l'accès aux dossiers de HA (application Samba ou Terminal). Les noms des menus peuvent varier.
1. Sur le PC : `npm run application-ha`. Le dossier `dist/application-ha/pont_otf_ha` est prêt. Il ne contient rien de la ferme.
2. Le copier dans le dossier des applications locales de HA (`local_apps`, appelé `addons` dans les versions plus anciennes).
3. Paramètres → Applications → boutique → menu ⋮ → chercher les mises à jour. « Pont OTF (essai de la page) » apparaît dans les applications locales. Installer : HA construit l'application (il lui faut Internet, quelques minutes).
4. Démarrer. « Afficher dans la barre latérale », puis ouvrir **Pont OTF**. Avec `reglages: exemple`, ce sont des données inventées.

## Voir les réglages de la ferme
1. Dans le conteneur du pont : `node src/reglages/reglages-cli.ts exporter` (`docs/MISE-EN-SERVICE.md`, § P). L'export ne contient aucun mot de passe et ne change rien au pont.
2. Copier le fichier de `donnees/exports/` dans le dossier de l'application (`app_configs/…pont_otf_ha`, ou `addon_configs/…`), sous le nom **`a-importer.json`**.
3. Configuration de l'application : `reglages: ferme`, puis redémarrer. Le journal dit « Export importé ».

C'est une **copie du jour** : un réglage changé ensuite dans HA n'y est pas. La liste des cultures sans Kc n'y est pas non plus (il faut le plan OTF).

## Première configuration (ferme sans aucun réglage)
L'accueil propose l'**assistant de départ**. Compter environ une heure, l'application Solem et Home Assistant ouverts à côté.
1. Remplir d'abord le `.env` et lire le plan OTF (`docs/MISE-EN-SERVICE.md`). Sans plan, l'assistant ne connaît pas les jardins.
2. Suivre les dix étapes. « Garder » enregistre la réponse ; on peut fermer et revenir plus tard.
3. On ne sait pas : laisser vide. Le pont ne devine pas, il dit ce qui manque.
4. Au dernier écran, relire « Où va l'eau » mot à mot, puis **Mettre en service mes réglages**. Rien n'est envoyé à Solem.
5. Ensuite, tout se change dans les écrans ordinaires de la page.

- L'assistant n'apparaît pas si un seul réglage existe déjà : il n'écrase jamais rien.
- Avec `reglages: exemple` (ou le faux plan) : pour s'entraîner, sans mise en service.
- « Recommencer » met les réponses de côté dans `donnees/`, sans les effacer.
- Une sauvegarde d'une autre installation ne se remet pas ici : `npm run reglages -- importer` (§ P).

## Modifier
1. Configuration de l'application, `personnes_autorisees` : ajouter ton **nom d'utilisateur** HA (celui de la connexion, pas le nom affiché ; il est écrit en bas de chaque écran de la page). Redémarrer l'application. Liste vide : personne ne modifie.
2. Ouvrir **Cette semaine**, **Vannes et zones**, **Programmes et ordre**, **Types d'arrosage**, **Sol**, **Cultures** ou **Saison**, changer une case, **Vérifier**. L'écran dit avant et après, les nouvelles alertes, et les vannes où l'effet n'est pas calculé.
3. **Enregistrer** crée une version (écran Versions). **Corriger** ou **Annuler** ne changent rien.

- **Vannes et zones** : ouvrir une vanne, puis au besoin « Planches à part ». « Où va l'eau : à relire » dit en toutes lettres ce qui change de place. Sans plan OTF (application d'essai), seuls les jardins et planches déjà déclarés sont proposés. Une nouvelle vanne n'a pas de durée tant qu'elle n'a pas de station (**Programmes et ordre**).
- **Programmes et ordre** : en haut, chaque programme s'ouvre (nom, programmateur, stations, durées). Dessous, sa place : « le jour, n° 1 », « la nuit, n° 2 », ou « jamais touché ». Pour échanger deux programmes, changer les deux, puis « Vérifier ».
  - **Station** : le numéro de la sortie du boîtier où la vanne est branchée. L'écrire dans un programme l'enlève de l'ancien.
  - **Le pont ne change pas Solem** : créer, renommer ou arrêter un programme se fait dans l'application Solem. Une station déplacée y garde son ancienne durée : la mettre à 0 là-bas, sinon elle arrose deux fois.
  - Un programme, une station ou une place qui change : l'ancien plan est refusé, et Home Assistant revient au mode à blanc jusqu'au prochain « Valider ».
  - Le filtre des stations de Home Assistant, s'il est rempli, et les lignes du tableau de bord ne suivent pas tout seuls.
- **Sol** : la liste montre la réserve d'eau de chaque vanne et d'où vient le nombre. Ouvrir une vanne, choisir une façon, remplir seulement sa partie :
  1. **au toucher** : presser une poignée de terre humide, choisir la texture, donner la profondeur des racines ;
  2. **analyse de sol** : recopier argile, limon, sable et matière organique en % (en g/kg, diviser par 10) ;
  3. **réserve connue** : la réserve utile (RU) en mm, donnée par un conseiller. Pas la RFU, plus petite.

  On ne sait pas : laisser « comme le réglage commun ». Exemple : limon équilibré, racines à 40 cm → 62 mm, soit 62 litres par m². La réserve ne dit pas combien d'eau donner en tout, mais jusqu'où on peut attendre entre deux arrosages.
- **Cultures** : le Kc dit combien une culture boit, comparée à un gazon bien arrosé (1 : autant ; 0,5 : moitié moins). Il vient de tables ; tu choisis seulement la ligne qui ressemble à ta culture.
  - **Sans Kc**, en haut : choisir la culture la plus proche. Sinon la vanne qui l'arrose n'a pas de durée proposée. Il faut le plan OTF pour les voir ; dans l'application d'essai, « Ajouter une culture ».
  - **Ressemblances à valider** : ouvrir, décocher « Encore à valider » si tu es d'accord. Le Kc ne change pas.
  - **Méthodes notées dans OTF** : dire ce que veut dire chaque nom (« Aspersion », « Paille »…). « pas réglée » : le pont la signale et n'en tient pas compte.
- **Home Assistant** : heures du calcul et de la proposition, téléphone, fichiers.
  - Poser d'abord le package de la 0.20.0 : un package plus ancien lit toujours à 20 h et 7 h, et peut ne plus rien proposer.
  - Changer les heures un autre jour que dimanche ou mercredi, sinon la proposition du jour peut sauter.
  - Télécharger le package et le tableau sur un ordinateur, puis les poser (`PLAN-SEMAINE.md`, `CARTE-IRRIGATION.md`). La page ne les pose pas elle-même.
  - Dans l'application d'essai, changer les heures ne change rien au pont qui arrose.
- L'effet est un calcul d'essai : sans pluie, ET0 de 5 mm par jour, une hypothèse. Dans l'application d'essai il n'y a pas de plan OTF : ni cultures, ni jours, seulement les minutes pour apporter 10 mm.
- Avec `reglages: exemple`, la page montre l'effet mais n'enregistre rien. Avec `ferme` (copie importée), elle enregistre dans la copie.
- Sur le PC, enregistrer demande la migration (`docs/MISE-EN-SERVICE.md`, § P). Ne pas modifier depuis le PC et dans HA en même temps.
- « Les réglages ont changé » ou « page trop ancienne » : rouvrir l'écran et recommencer. Rien n'a été enregistré.
- Revenir en arrière : pas encore dans la page ; `npm run reglages` ou le bouton HA (`docs/MISE-EN-SERVICE.md`, § P).

## À vérifier
- Avec ton nom dans la liste, « Vérifier » apparaît ; avec un autre compte, non.
- La page s'ouvre dans l'application HA du téléphone, à la maison **et à distance**.
- On lit sans zoomer, « ‹ Accueil » ramène à l'accueil.
- Un utilisateur non administrateur ne voit pas « Pont OTF ».
- Mémoire prise : page de l'application, onglet Infos. La noter.

## Pour la relecture de Domotique
Ce que demande l'application, et où le vérifier (`deploiement/application-ha/` ; un test contrôle les droits et le journal des changements).

| Condition | Réponse |
| --- | --- |
| Droits minimaux | `homeassistant_api: false`, `hassio_api: false`. Ni `hassio_role`, ni `full_access`, ni `docker_api`, ni `host_network`, ni `privileged`, ni port, ni service MQTT. Seul dossier vu en plus de `/data` : le sien (`app_config`), pour y déposer un export |
| Entrée | `ingress: true`, `panel_admin: true`. Le serveur refuse toute adresse autre que le Supervisor, et une demande sans utilisateur |
| Qui modifie | seulement les noms de `personnes_autorisees` (vide par défaut : personne). Formulaires simples, jeton par personne, aucun script. N'écrit que dans `/data/pont` |
| Mises à jour | rien dans l'application ne les lance. **Laisser « Mise à jour automatique » éteint** sur sa page ; sauvegarde avant chaque mise à jour |
| Versions et changements | `version` = celle du pont ; `CHANGELOG.md` pour chaque version ; étiquette git `vX.Y.Z` à poser à la publication |
| Sauvegarde, restauration, changement de machine | toutes les données dans `/data/pont`. `backup: cold` : l'application s'arrête pendant la copie. Rien ne dépend de la machine (`amd64` et `aarch64`). Restauration **jamais essayée** |
| Internet | seulement à la construction (image Node épinglée par empreinte, bibliothèques figées par `package-lock.json`). En marche, la page n'appelle rien |
| Droits dans le conteneur | démarre en root pour lire le formulaire, puis passe à l'utilisateur 1000 avant d'ouvrir la page |

**Dépôt à ajouter** : `npm run application-ha` prépare `dist/application-ha/`, un dépôt d'applications complet (`repository.yaml` et `pont_otf_ha/`). L'adresse du dépôt du pont **ne marche pas** telle quelle : Home Assistant ne construit qu'avec les fichiers du dossier de l'application. Le maraîcher publie donc ce dossier dans un dépôt à part, avec l'étiquette de la version ; Domotique le relit, puis l'ajoute.

## Retirer
Désinstaller l'application. Rien d'autre à remettre : le pont n'a pas bougé.

Déjà vérifié sur le PC, dans Docker et sans réseau : l'application se construit, démarre, importe un export inventé, tourne sans droits d'administrateur et prend environ 80 Mo. **Jamais essayé dans un vrai Home Assistant.**
