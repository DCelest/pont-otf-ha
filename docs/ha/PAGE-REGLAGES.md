# Essayer la page « Réglages » dans Home Assistant (session 9b)

La page est en **lecture seule**. L'application d'essai ne fait que l'afficher : ni MQTT, ni OTF, ni Solem, aucun mot de passe. **Le pont reste dans son conteneur** ; ne pas l'arrêter.
But de l'essai : savoir si la page s'ouvre bien dans HA, sur le téléphone et à distance, avant d'écrire les écrans qui modifient.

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

## À vérifier
- La page s'ouvre dans l'application HA du téléphone, à la maison **et à distance**.
- On lit sans zoomer, « ‹ Accueil » ramène à l'accueil.
- Un utilisateur non administrateur ne voit pas « Pont OTF ».
- Mémoire prise : page de l'application, onglet Infos. La noter.

## Retirer
Désinstaller l'application. Rien d'autre à remettre : le pont n'a pas bougé.

Déjà vérifié sur le PC, dans Docker et sans réseau : l'application se construit, démarre, importe un export inventé, tourne sans droits d'administrateur et prend environ 80 Mo. **Jamais essayé dans un vrai Home Assistant.**
