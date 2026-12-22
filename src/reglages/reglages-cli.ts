import { lancer } from '../zones/commandes.ts';
import { commandeReglages } from './commande.ts';

await lancer((appel) => commandeReglages(appel));
