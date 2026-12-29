// The verbs between the person's hosts (peers/peers.ts), and what the person sees of that.
//   peer.list {}                            -> {on, relay, hosts: [{id, name, connected}]}     for the person's clients, who
//                                              are told that it changed: peer.changed {} (ask again)
//   peer.agents {tags, to?, after?}         -> {agents: [{handle, tags, is?, taken?}], more?, all}   another host asks: who here has one of those
//                                              tags (to: only that agent; after: those that come after it; all: none was left out for want of a name). A tag goes as a
//                                              hash that only the two hosts can make, both ways, and of theirs only those asked for
//   peer.message {id, from, tags, to, is?, group?, text, after?, left?} -> {state, ago?} | {no} | {later}   …and brings a message from an agent of its
//                                              own (messages/messages.ts receive: who it's from is that host's word; which host,
//                                              this one's). after: the id of the one before it that should wait here still; is: which agent it's for, as
//                                              this one listed it: no other of that name gets it; group: it's for those in the one group that `tags` has, also when it waits here
//   peer.became {messages: [{id, to}]}      -> {states: [{state, ago?} | null]}   …and what became of those it brought
import { type Became, MAX_TEXT, type Messages } from "../messages/messages.ts";
import type { Peers } from "../peers/peers.ts";
import { ERR } from "../protocol.ts";
import { type CallContext, obj, str, VerbError, type VerbTable } from "../verbs.ts";

const LIST_MAX = 100;
const listOf = <T>(raw: unknown, what: string, one: (x: unknown) => T): T[] => { if (!Array.isArray(raw) || raw.length > LIST_MAX) throw new VerbError(ERR.BAD_PARAMS, `${what}: at most ${LIST_MAX}`); return raw.map(one); };
const tagsOf = (raw: unknown) => listOf(raw, "tags", (t) => { if (typeof t !== "string" || !/^[0-9a-f]{32}$/.test(t)) throw new VerbError(ERR.BAD_PARAMS, "tags: as hashes"); return t; });
const maybe = (o: Record<string, unknown>, k: string) => (o[k] === undefined ? {} : { [k]: str(o, k, { max: 40 }) });

export function registerPeerVerbs(t: VerbTable, w: { peers: Peers; messages: Messages }) {
  const from = (ctx: CallContext) => { const h = w.peers.host(ctx.peer.id); if (!h) throw new VerbError(ERR.NOT_ALLOWED, "that host doesn't work with this one"); return h.id; };
  t.register({ name: "peer.list", params: () => ({}), handler: () => w.peers.list() });
  t.register({
    name: "peer.agents",
    peers: ["host"],
    params: (raw) => { const o = obj(raw); return { tags: tagsOf(o.tags), ...maybe(o, "to"), ...maybe(o, "after") } as { tags: string[]; to?: string; after?: string }; },
    handler: (p, ctx) => w.messages.sharing(from(ctx), p),
  });
  t.register({
    name: "peer.message",
    peers: ["host"],
    params: (raw) => { const o = obj(raw); return { id: str(o, "id", { max: 40 }), from: str(o, "from", { max: 40 }), tags: tagsOf(o.tags), to: str(o, "to", { max: 40 }), text: str(o, "text", { max: MAX_TEXT }), ...maybe(o, "is"), ...maybe(o, "after"), ...(o.group === true ? { group: true as const } : {}), ...(Number.isFinite(o.left) ? { left: Math.max(0, o.left as number) } : {}) } as { id: string; from: string; tags: string[]; to: string; is?: string; group?: true; text: string; after?: string; left?: number }; },
    handler: (p, ctx) => w.messages.receive(from(ctx), p),
  });
  t.register({
    name: "peer.became",
    peers: ["host"],
    params: (raw) => ({ messages: listOf(obj(raw).messages, "messages", (x) => { const o = obj(x); return { id: str(o, "id", { max: 40 }), to: str(o, "to", { max: 40 }) }; }) }),
    handler: (p, ctx): { states: (Became | null)[] } => { const h = from(ctx); return { states: p.messages.map((m) => w.messages.became(h, m)) }; },
  });
}
