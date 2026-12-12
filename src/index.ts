// Point d'entrée du pont OTF -> Home Assistant (un passage).
// Étape 0 : squelette seulement. Le pont ne commande jamais une vanne.

export function nomDuPont(): string {
  return 'pont-otf-ha';
}

if (import.meta.main) {
  console.log(`${nomDuPont()} : squelette (étape 0), rien à faire pour l'instant.`);
}
