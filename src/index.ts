// Point d'entrée du pont OTF -> Home Assistant : un passage, ou `--surveiller` pour la boucle quotidienne.
// Le pont publie des capteurs et ne commande jamais une vanne.
import { commandePont } from './publication/commande.ts';
import { lancer } from './zones/commandes.ts';

export function nomDuPont(): string {
  return 'pont-otf-ha';
}

if (import.meta.main) await lancer((appel) => commandePont(appel));
