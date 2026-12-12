// npm run zones:valider [-- --fichier <chemin>] [--vannes <chemin>] [--relire]
import { commandeValider, lancer } from './commandes.ts';

await lancer(commandeValider);
