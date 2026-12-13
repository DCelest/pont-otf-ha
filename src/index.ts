// Point d'entrée du pont OTF -> Home Assistant : un passage, ou `--surveiller` pour la boucle quotidienne.
// Le pont publie des capteurs et ne commande jamais une vanne.
import { commandePont } from './publication/commande.ts';
import { lancer } from './zones/commandes.ts';

export function nomDuPont(): string {
  return 'pont-otf-ha';
}

if (import.meta.main) {
  // Dans un conteneur, Node est le premier processus : sans cela, `docker stop` attendrait puis tuerait.
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      console.log("Arrêt demandé : le pont s'arrête.");
      process.exit(0);
    });
  }
  await lancer((appel) => commandePont(appel));
}
