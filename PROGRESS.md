# PROGRESS.md

Version publique, courte et neutre. Le suivi détaillé est privé (`prive/PROGRESS.md`, non suivi par git).

- **Étape en cours** : 5 **codée** (12/12) : publication MQTT en dev, boucle de 02 h 30, retrait des capteurs de dev. Testée sur un faux broker ; **reste à vérifier dans Home Assistant** par le maraîcher (PLAN, « fini quand »).
- **Dernier commit** : voir `git log -1`.
- **Prochaine action exacte** : le maraîcher lance un passage en dev, vérifie l'appareil « Pont OTF (dev) » dans Home Assistant et envoie une capture. Toujours à confirmer : QUESTIONS Q12 et Q13. Étape 6 pas commencée.
- **Points reportés** : avant l'étape 8, vider les discovery d'une vanne retirée ou renommée (en prod) et réessayer l'envoi si le broker est éteint la nuit ; l'état du pont, retenu avec `expire_after`, peut réapparaître après un redémarrage de HA (regarder `calcule_le`).
- **Tests** : `npm test`, `npm run typecheck`.
