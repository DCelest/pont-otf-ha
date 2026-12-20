import { lancer } from '../zones/commandes.ts';
import { commandePlan } from './commande.ts';

await lancer((appel) => commandePlan(appel));
