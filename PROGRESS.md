# PROGRESS.md

Version publique, courte et neutre. Le suivi détaillé est privé (`prive/PROGRESS.md`, non suivi par git).

- **Étape en cours** : 5 **terminée** (12/12) : publication MQTT en dev, vérifiée dans Home Assistant par le maraîcher. Étape 5b (carte d'irrigation) ajoutée au PLAN, pas commencée.
- **Dernier commit** : voir `git log -1`.
- **Prochaine action exacte** : corriger les retours du premier passage réel (alertes « à traiter » / « pour information », vanne sans culture, séries sans tâche, futurs jardins). Toujours à confirmer : QUESTIONS Q12 et Q13. Étape 6 pas commencée.
- **Points reportés** : avant l'étape 8, vider les discovery d'une vanne retirée ou renommée (en prod) et réessayer l'envoi si le broker est éteint la nuit ; l'état du pont, retenu avec `expire_after`, peut réapparaître après un redémarrage de HA (regarder `calcule_le`).
- **Tests** : `npm test`, `npm run typecheck`.
