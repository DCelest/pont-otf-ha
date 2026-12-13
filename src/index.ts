// Point d'entrée du pont OTF -> Home Assistant : un passage, ou `--surveiller` pour la boucle quotidienne.
// Le pont publie des capteurs et ne commande jamais une vanne.
import path from 'node:path';
import { commandePont } from './publication/commande.ts';
import { ecrireJournal } from './publication/suivi.ts';
import { lancer } from './zones/commandes.ts';

export function nomDuPont(): string {
  return 'pont-otf-ha';
}

if (import.meta.main) {
  // Dans un conteneur, Node est le premier processus : sans cela, `docker stop` attendrait puis tuerait.
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      const ligne = "Arrêt demandé : le pont s'arrête.";
      console.log(ligne);
      if (!process.argv.includes('--a-blanc')) ecrireJournal(path.join(import.meta.dirname, '..'), ligne);
      process.exit(0);
    });
  }
  await lancer((appel) => commandePont(appel));
}
