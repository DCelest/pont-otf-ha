import { lancer } from '../zones/commandes.ts';
import { commandeRetirer } from './commande.ts';

await lancer((appel) => commandeRetirer(appel));
