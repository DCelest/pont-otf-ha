// Un faux broker MQTT minimal, sur la machine locale, pour les tests : il note ce qu'il reçoit,
// garde les messages retenus et les renvoie aux abonnés. Aucun vrai broker n'est jamais contacté.
import { createServer, type AddressInfo, type Socket } from 'node:net';
import { generate, parser, type IConnectPacket, type Packet } from 'mqtt-packet';

export type Recu = { sujet: string; charge: string; retain: boolean };

export type FauxBroker = {
  url: string;
  recus: Recu[];
  retenus: Map<string, string>;
  connexions: IConnectPacket[];
  /** Comme HA quand on appuie sur un bouton : le message va aux abonnés du sujet. Rend leur nombre. */
  emettre(sujet: string, charge: string, retain?: boolean): number;
  fermer(): Promise<void>;
};

/** `+` = un niveau, comme en MQTT (le pont n'utilise pas `#`). */
const correspond = (filtre: string, sujet: string) =>
  new RegExp(`^${filtre.replace(/\+/g, '[^/]+')}$`).test(sujet);

export async function demarrerFauxBroker(options: { motDePasse?: string; port?: number } = {}): Promise<FauxBroker> {
  const recus: Recu[] = [];
  const retenus = new Map<string, string>();
  const connexions: IConnectPacket[] = [];
  const prises = new Set<Socket>();
  const abonnes = new Map<Socket, string[]>();
  const serveur = createServer((prise) => {
    prises.add(prise);
    prise.on('close', () => {
      prises.delete(prise);
      abonnes.delete(prise);
    });
    prise.on('error', () => {});
    const envoyer = (p: Packet) => prise.write(generate(p));
    const lecteur = parser();
    lecteur.on('packet', (p: Packet) => {
      if (p.cmd === 'connect') {
        connexions.push(p);
        const refuse = options.motDePasse !== undefined && p.password?.toString() !== options.motDePasse;
        envoyer({ cmd: 'connack', returnCode: refuse ? 5 : 0, sessionPresent: false });
        if (refuse) prise.end();
      } else if (p.cmd === 'publish') {
        const charge = p.payload.toString();
        recus.push({ sujet: p.topic, charge, retain: p.retain });
        if (p.retain) {
          if (charge) retenus.set(p.topic, charge);
          else retenus.delete(p.topic);
        }
        if (p.qos === 1) envoyer({ cmd: 'puback', messageId: p.messageId! });
      } else if (p.cmd === 'subscribe') {
        abonnes.set(prise, [...(abonnes.get(prise) ?? []), ...p.subscriptions.map((s) => s.topic)]);
        envoyer({ cmd: 'suback', messageId: p.messageId!, granted: p.subscriptions.map(() => 1 as const) });
        for (const [sujet, charge] of retenus) {
          if (p.subscriptions.some((s) => correspond(s.topic, sujet))) {
            envoyer({ cmd: 'publish', topic: sujet, payload: charge, qos: 0, dup: false, retain: true });
          }
        }
      } else if (p.cmd === 'pingreq') envoyer({ cmd: 'pingresp' });
      else if (p.cmd === 'disconnect') prise.end();
    });
    prise.on('data', (d) => lecteur.parse(d as Buffer));
  });
  await new Promise<void>((r) => serveur.listen(options.port ?? 0, '127.0.0.1', r));
  return {
    url: `mqtt://127.0.0.1:${(serveur.address() as AddressInfo).port}`,
    recus,
    retenus,
    connexions,
    emettre: (sujet, charge, retain = false) => {
      const cibles = [...abonnes].filter(([, filtres]) => filtres.some((f) => correspond(f, sujet)));
      for (const [prise] of cibles) prise.write(generate({ cmd: 'publish', topic: sujet, payload: charge, qos: 0, dup: false, retain }));
      return cibles.length;
    },
    fermer: () =>
      new Promise<void>((r) => {
        for (const p of prises) p.destroy();
        serveur.close(() => r());
      }),
  };
}
