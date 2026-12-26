// What the person sees of their hosts working together (peers/peers.ts).
//   peer.list {}   -> {on, relay, hosts: [{id, name, connected}]}
// Notification to the person's clients: peer.changed {} (ask again).
import type { Peers } from "../peers/peers.ts";
import type { VerbTable } from "../verbs.ts";

export function registerPeerVerbs(t: VerbTable, w: { peers: Peers }) {
  t.register({ name: "peer.list", params: () => ({}), handler: () => w.peers.list() });
}
