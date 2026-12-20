import { lancer } from '../zones/commandes.ts';
import { commandeBilan } from './commande.ts';

await lancer((appel) => commandeBilan(appel));
