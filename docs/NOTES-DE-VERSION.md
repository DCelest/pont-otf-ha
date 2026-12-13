# Notes de version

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
