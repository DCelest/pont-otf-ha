import { lancer } from '../zones/commandes.ts';
import { commandeTesterHa } from './ha-tester.ts';

await lancer((appel) => commandeTesterHa(appel));
