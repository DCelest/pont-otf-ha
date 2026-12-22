# Tableau de bord « Irrigation » : pose

Fichier : `carte_irrigation.exemple.yaml` (modèle), ou la version privée de la ferme.
Il montre le plan proposé, ses raisons, les alertes et les réglages. **Il n'arrose rien et n'envoie rien à Solem.**

## Avant
- Pont 0.11.0 et package du plan déjà posés (`PLAN-SEMAINE.md`).
- Home Assistant 2026.5 ou plus récent.
- Modèle seulement : adapter les listes marquées « À ADAPTER ». Les noms exacts sont dans l'appareil « Pont OTF », rubrique **Configuration**.

## Poser
1. Paramètres → Tableaux de bord → **Ajouter un tableau de bord** → « Nouveau tableau de bord à partir de zéro ». Titre : `Irrigation`.
2. L'ouvrir → crayon → ⋮ → **Éditeur de configuration**.
3. Effacer le texte, coller tout le fichier, **Enregistrer**.

Ne pas coller dans un tableau de bord qui sert déjà : son contenu serait remplacé.

## Vérifier
1. En haut : « À BLANC : rien ne part vers Solem ».
2. Les jours, heures et minutes sont ceux de la dernière notification du plan.
3. Toucher « Mode à blanc » ne fait rien : c'est voulu.
4. Aucune ligne « Entité introuvable » dans les réglages. Une seule : ce réglage n'existe pas chez vous, ou porte un autre nom ; corriger ou retirer la ligne. Avec un pont 0.10.0, toute la carte « Cultures et types d'arrosage » est introuvable, sauf les écarts : c'est normal.

## Lire les tableaux
- **Besoin** : l'eau à apporter sur la période, en mm. **ETM** : ce que les cultures consomment. **Pluie utile** : la part de pluie prévue comptée.
- **Sol** : remplissage au départ. Avec le bilan du sol, le besoin tient compte du manque de départ : ce n'est pas seulement ETM moins pluie.
- « ? » : inconnu, jamais zéro. 🌱 : semis direct. ⚠️ : la durée ne suffira peut-être pas.
- « Programmateur pas actif » : il sera sauté à l'envoi.
- Un programme de nuit est compté au soir où la nuit commence.

## Retirer
Paramètres → Tableaux de bord → Irrigation → Supprimer. Le pont et le package ne changent pas ; les réglages faits restent.
