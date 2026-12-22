# Tableau de bord « Irrigation » : pose

Fichier : `carte_irrigation.exemple.yaml` (modèle), ou la version privée de la ferme.
Il montre le plan proposé, ses raisons, les alertes et les réglages. **Il n'arrose rien et n'envoie rien à Solem.**

## Avant
- Pont 0.16.0 et package du plan déjà posés (`PLAN-SEMAINE.md`). Avec un pont plus ancien, le tableau marche, sans la part reçue ni la réserve du sol ; la ligne « Alerte : culture la plus gourmande sous » est introuvable.
- Home Assistant 2026.5 ou plus récent.
- Le plus simple : télécharger le tableau dans la page du pont, écran « Home Assistant » ; les listes sont déjà les bonnes. Tableau arrangé à la main : ne prendre que l'onglet « Réglages ».
- Modèle seulement : adapter les listes marquées « À ADAPTER ». Les noms exacts sont dans l'appareil « Pont OTF », rubrique **Configuration**.

## Poser
1. Paramètres → Tableaux de bord → **Ajouter un tableau de bord** → « Nouveau tableau de bord à partir de zéro ». Titre : `Irrigation`.
2. L'ouvrir → crayon → ⋮ → **Éditeur de configuration**.
3. Effacer le texte, coller tout le fichier, **Enregistrer**.

Ne pas coller dans un tableau de bord qui sert déjà : son contenu serait remplacé.

Tableau « Irrigation » déjà posé : garder d'abord une copie de son texte (l'éditeur de configuration), puis le remplacer par le nouveau.

## Vérifier
1. En haut : « À BLANC : rien ne part vers Solem ».
2. Les jours, heures et minutes sont ceux de la dernière notification du plan.
3. Toucher « Mode à blanc » ne fait rien : c'est voulu.
4. Aucune ligne « Entité introuvable » dans les réglages. Une seule : ce réglage n'existe pas chez vous, ou porte un autre nom ; corriger ou retirer la ligne. Avec un pont 0.10.0, toute la carte « Cultures et types d'arrosage » est introuvable, sauf les écarts : c'est normal.

## Trois onglets
**Plan** (où on en est, alertes, minutes proposées), **Détail** (pourquoi ces durées, vanne par vanne), **Réglages**. Un tableau par zone dans « Détail » : recopier la section « Jardins » et remplir `zone` (« À ADAPTER »).

## Lire les tableaux
- **Kc** : la moyenne retenue par le pont ; c'est elle qui fait la durée. **Kc max** : la culture la plus gourmande, et la part de son besoin qu'elle reçoit. ❗ : sous le seuil réglé (80 % par défaut) ; surveiller cette culture, ou la regrouper avec des cultures aussi gourmandes.
- **Réserve du sol**, sous le tableau : l'eau que la terre peut garder pour les racines, et d'où vient le nombre. Elle se règle dans la page du pont, écran « Sol ».
- **Manque / seuil** : le plus gros manque prévu, et le manque au-delà duquel la plante souffre.
- **Besoin** : l'eau à apporter sur la période, en mm. **ETM** : ce que les cultures consomment. **Pluie utile** : la part de pluie prévue comptée.
- **Sol** : remplissage au départ. Avec le bilan du sol, le besoin tient compte du manque de départ : ce n'est pas seulement ETM moins pluie.
- « ? » : inconnu, jamais zéro. 🌱 : semis direct. ⚠️ : la durée ne suffira peut-être pas.
- **Plan proposé** : trois colonnes, pour le téléphone. « Quand » : les jours, puis l'heure de départ. « st. 1 : 12 · 2 : 15 » : minutes de chaque station.
- « ⏸ inactif » : ce programmateur sera sauté à l'envoi.
- Un programme de nuit est compté au soir où la nuit commence.

## Retirer
Paramètres → Tableaux de bord → Irrigation → Supprimer. Le pont et le package ne changent pas ; les réglages faits restent.
