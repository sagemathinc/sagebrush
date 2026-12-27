// The verbs between the person's hosts (peers/peers.ts), and what the person sees of that.
//   peer.list {}                            -> {on, relay, hosts: [{id, name, connected}]}     for the person's clients, who
//                                              are told that it changed: peer.changed {} (ask again)
//   peer.agents {tags}                      -> {agents: [{handle, tags}], all}   another host asks: who here has one of those
//                                              tags (of theirs, only those); all: none was left out
//   peer.message {id, from, tags, to, text} -> {state} | {no} | {later}     …and brings a message from an agent of its own
//                                              (messages/messages.ts receive: who it's from is that host's word; which host, this one's)
import { MAX_TEXT, type Messages, TAG_RE } from "../messages/messages.ts";
import type { Peers } from "../peers/peers.ts";
import { ERR } from "../protocol.ts";
import { type CallContext, obj, str, VerbError, type VerbTable } from "../verbs.ts";

const TAGS_MAX = 100;
const tagsOf = (raw: unknown, max: number): string[] => { if (!Array.isArray(raw) || raw.length > max || !raw.every((t) => typeof t === "string" && TAG_RE.test(t))) throw new VerbError(ERR.BAD_PARAMS, `tags: at most ${max}`); return raw as string[]; };

export function registerPeerVerbs(t: VerbTable, w: { peers: Peers; messages: Messages }) {
  const from = (ctx: CallContext) => { const h = w.peers.host(ctx.peer.id); if (!h) throw new VerbError(ERR.NOT_ALLOWED, "that host doesn't work with this one"); return h.id; };
  t.register({ name: "peer.list", params: () => ({}), handler: () => w.peers.list() });
  t.register({ name: "peer.agents", peers: ["host"], params: (raw) => ({ tags: tagsOf(obj(raw).tags, TAGS_MAX) }), handler: (p) => w.messages.sharing(p.tags) });
  t.register({
    name: "peer.message",
    peers: ["host"],
    params: (raw) => { const o = obj(raw); return { id: str(o, "id", { max: 40 }), from: str(o, "from", { max: 40 }), tags: tagsOf(o.tags, 10), to: str(o, "to", { max: 40 }), text: str(o, "text", { max: MAX_TEXT }) }; },
    handler: (p, ctx) => w.messages.receive(from(ctx), p),
  });
}
