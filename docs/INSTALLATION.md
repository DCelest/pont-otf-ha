# Installer le pont dans une autre ferme

Pour quelqu'un qui reprend le projet sans le connaître. Compter une demi-journée, puis une semaine d'essai « à blanc ».
Le pont lit ton plan de culture, calcule les besoins en eau et propose des durées. **Il n'ouvre jamais une vanne.** C'est toi qui valides, sur ton téléphone.

**Jamais essayé par une autre ferme.** Les étapes 3 et 4 ont été essayées avec le faux plan seulement. Note ce qui bloque (fin de page).

## Ce qu'il te faut
- Un compte Ouvre ta ferme (OTF) avec ton plan de culture, et une clé d'accès.
- Home Assistant 2026.5 ou plus, l'application sur ton téléphone, un broker MQTT, et l'intégration Solem (`solem_irrigation`, 0.12.0 ou plus).
- Une machine allumée jour et nuit avec Docker : NAS, mini-PC ou Raspberry Pi 64 bits.
- L'adresse de cette machine à la maison (dans la page de ta box). Demande à la box de toujours lui donner la même.

## Quelle porte pour la page « Réglages » ?
| Ton installation | La page |
| --- | --- |
| Home Assistant OS | Aujourd'hui, l'application HA montre une **copie** des réglages (`docs/ha/PAGE-REGLAGES.md`). Pour régler vraiment le pont : la page du conteneur, ci-dessous. |
| Home Assistant en conteneur | La page du conteneur, ci-dessous. |

La page du conteneur est **éteinte par défaut**. On l'allume pour régler, on peut l'éteindre ensuite : le pont continue.

## 1. Préparer
1. Copier le dossier du projet sur la machine. Ouvrir un terminal dedans.
2. Construire l'image (il faut Internet, quelques minutes) :
   `docker build -t pont-otf-ha:local .`
3. Créer le dossier des données : `mkdir -p donnees`

Raspberry Pi : la construction se fait sur le Pi lui-même (jamais essayée).

## 2. Remplir `.env`
1. Copier le modèle : `cp deploiement/env.nas.exemple .env`, puis `chmod 600 .env`.
2. L'ouvrir et remplir chaque ligne. Une valeur qui contient `$` ou `#` s'entoure d'apostrophes.
   - `OTF_SAISON`, `OTF_API_TOKEN` : ton plan.
   - `MQTT_…` : la messagerie de Home Assistant.
   - `METEO_LATITUDE`, `METEO_LONGITUDE` : la position de la ferme. Une position fausse ne se voit pas : la relire.
   - `HA_URL`, `HA_JETON` : jeton d'un utilisateur **non administrateur**, pour relire ce qui a été arrosé.
   - `PAGE_MOT_DE_PASSE` : 12 signes au moins, utilisé nulle part ailleurs. `PAGE_ADRESSE` : l'adresse de la machine, sans port.

Ne jamais montrer ce fichier, ni le coller dans une conversation.

## 3. Lire ton plan de culture
`docker compose run --rm pont node src/otf/verifier.ts`

On doit voir le nombre de jardins et de planches. `401` : la clé est fausse, la refaire. Ne pas relancer plusieurs fois de suite : OTF limite les lectures.

## 4. Ouvrir la page
1. `docker compose -f compose.page.yaml up -d`
2. Sur le téléphone ou l'ordinateur, à la maison : `http://ADRESSE-DE-LA-MACHINE:8099`
3. Nom d'utilisateur : ton **prénom** (il sert à dire qui a changé quoi). Mot de passe : `PAGE_MOT_DE_PASSE`.
4. L'accueil propose l'**assistant de départ** : dix étapes, une question à la fois. On ne sait pas : laisser vide. On peut s'arrêter et revenir.
5. À la fin, relire « Où va l'eau » mot à mot, puis **Mettre en service mes réglages**. Rien n'est envoyé à Solem.

### Règles de sécurité
- **N'ouvre jamais le port 8099 sur ta box.** La page n'est pas chiffrée : quelqu'un branché sur ton réseau pourrait lire le mot de passe. Wifi des visiteurs : séparé. Hors de la maison : un VPN.
- Toute personne qui a le mot de passe peut changer les réglages.
- Cinq erreurs : 15 minutes d'attente. Selon Docker, l'attente peut toucher toute la maison. Plus vite : `docker compose -f compose.page.yaml restart`.
- « Accès refusé » : la page a été ouverte par un nom de domaine ou depuis Internet. Taper l'adresse de la machine.
- Changer le mot de passe : dans `.env`, puis `docker compose -f compose.page.yaml up -d`. Fermer le navigateur pour se déconnecter.
- L'éteindre : `docker compose -f compose.page.yaml down`. Aucun réglage n'est perdu.

## 5. Démarrer le pont
1. `docker compose up -d`
2. `docker logs --tail 30 pont-otf-ha` : on doit lire `état ok` et « Prochain passage ».
3. Dans Home Assistant : Paramètres → Appareils et services → MQTT → **Pont OTF**.

`pont-otf-ha-droits` est arrêté avec le code 0 : c'est normal.

## 6. Home Assistant
1. Page, écran « Home Assistant » : choisir le téléphone, enregistrer.
2. Télécharger le **package** et le **tableau de bord**, et les poser : `docs/ha/PLAN-SEMAINE.md`, `docs/ha/CARTE-IRRIGATION.md`.
3. Vérifier que `input_boolean.ferme_plan_a_blanc` est **allumé** : rien ne part vers Solem.

## 7. La semaine à blanc
1. Dans l'application Solem, ouvrir chaque sortie à la main et regarder quel jardin est mouillé. Il doit être celui de l'écran « Vannes ».
2. Pendant une semaine, comparer les durées proposées avec les tiennes. « Valider » n'envoie rien.
3. Passer en réel : `docs/ha/PLAN-SEMAINE.md`, « Passer en réel », une seule station d'abord.

## Les commandes citées dans la page
La page parle de « npm run … ». Avec Docker, écrire :

| Dans la page | Avec Docker |
| --- | --- |
| `npm run otf:verifier` | `docker compose run --rm pont node src/otf/verifier.ts` |
| `npm run ha:tester` | `docker compose run --rm pont node src/sol/ha-tester-cli.ts` |
| `npm run reglages -- exporter` | `docker compose run --rm pont node src/reglages/reglages-cli.ts exporter` |
| `npm run reglages -- importer <fichier>` | `docker compose run --rm pont node src/reglages/reglages-cli.ts importer donnees/<fichier>` (fichier posé dans `donnees/`) |

## Sauvegarder, mettre à jour, revenir en arrière
- **Sauvegarder** : le dossier `donnees/`, `config/` et `.env` (il contient tes mots de passe : à garder privé).
- **Mettre à jour** : exporter les réglages, garder l'ancienne image (`docker tag pont-otf-ha:local pont-otf-ha:avant`), remplacer les fichiers du projet **sauf** `.env`, `donnees/` et `config/`, reconstruire, puis `docker compose up -d` et `docker compose -f compose.page.yaml up -d`. Lire `docs/NOTES-DE-VERSION.md`.
- **Revenir** : `docker tag pont-otf-ha:avant pont-otf-ha:local`, puis les deux mêmes commandes.

## À noter pendant l'essai
Pour améliorer ce guide, écrire pour chaque étape : le temps passé, le mot pas compris, ce que tu as dû deviner, et le message exact en cas d'erreur (sans mot de passe ni adresse).
