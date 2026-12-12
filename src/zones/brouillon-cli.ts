// npm run zones:brouillon [-- --vannes <chemin>] [--relire]
import { commandeBrouillon, lancer } from './commandes.ts';

await lancer(commandeBrouillon);
