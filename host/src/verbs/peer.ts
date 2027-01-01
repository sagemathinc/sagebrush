// The verbs between the person's hosts (peers/peers.ts), and what the person sees of that.
//   peer.list {}                            -> {on, relay, hosts: [{id, name, connected}]}     for the person's clients, who
//                                              are told that it changed: peer.changed {} (ask again)
//   peer.agents {tags, to?, after?}         -> {agents: [{handle, tags, is?, taken?}], more?, all}   another host asks: who here has one of those
//                                              tags (to: only that agent; after: those that come after it; all: none was left out for want of a name). A tag goes as a
//                                              hash that only the two hosts can make, both ways, and of theirs only those asked for
//   peer.message {id, from, tags, to, is?, group?, text, after?, left?, ago?} -> {state, ago?} | {no} | {later}   …and brings a message from an agent of its
//                                              own (messages/messages.ts receive: who it's from is that host's word; which host,
//                                              this one's). after: the id of the one before it that should wait here still; is: which agent it's for, as
//                                              this one listed it: no other of that name gets it; group: it's for those in the one group that `tags` has, also when it waits here
//   (words, of peer.message: the person's own signed messages it names, which this one checks: xchat/passed.ts)
//   peer.can {}                             -> {words: 1}      what this host takes beside a message. One that doesn't know the question takes none
//   peer.speeds {}                          -> {speeds}        how fast that host saves to the person's cloud and brings back, as measured
//                                              (drive/speed-words.ts): for the agents' tool `computers`
//   peer.became {messages: [{id, to}]}      -> {states: [{state, ago?, ends?} | null]}   …and what became of those it brought
//   peer.ended {ends: [{turn, at, kind, ids, ...}]} -> {}      …and that host says how the turns ended that had messages from here
//                                              (messages/ends.ts EndReport): "ends" in an answer above says that it will
//                                              (a kind it has that this one doesn't know is "unknown"). news: [{project, origin, chat, name?,
//                                              turn, at, kind, ...}]: turns that ended badly, for a project's coordinator: this host's to give from then on (EndNews)
import { type Priority, priorityOf } from "../chats/chats.ts";
import { isTask, MAX_TEXT, type Messages } from "../messages/messages.ts";
import { PASSED_MAX } from "../xchat/passed.ts";
import type { Speeds } from "../drive/speed-words.ts";
import type { Peers } from "../peers/peers.ts";
import type { EndNews, EndReport, Ends } from "../messages/ends.ts";
import { isEndKind } from "../../../web/workspace/agent-chat/turn-end.ts";
import { HANDLE_RE } from "../memory/store.ts";
import { ERR } from "../protocol.ts";
import { type CallContext, obj, str, VerbError, type VerbTable } from "../verbs.ts";

/** (ENDED_MAX: the messages of one turn, as a host from before 0.1.31 tells of them at once) */
const LIST_MAX = 100, ENDED_MAX = 500;
const listOf = <T>(raw: unknown, what: string, one: (x: unknown) => T, max = LIST_MAX): T[] => { if (!Array.isArray(raw) || raw.length > max) throw new VerbError(ERR.BAD_PARAMS, `${what}: at most ${max}`); return raw.map(one); };
const tagsOf = (raw: unknown) => listOf(raw, "tags", (t) => { if (typeof t !== "string" || !/^[0-9a-f]{32}$/.test(t)) throw new VerbError(ERR.BAD_PARAMS, "tags: as hashes"); return t; });
const maybe = (o: Record<string, unknown>, k: string) => (o[k] === undefined ? {} : { [k]: str(o, k, { max: 40 }) });

/** Of one that its provider's filter stopped: names alone, as they're written here. */
const FROM = /^(?:@[a-z0-9-]{3,40}(?:@[\p{L}\p{N} ._-]{1,80})?|the person|Sagebrush)$/u;
const heldOf = (o: Record<string, unknown>) => ({
  ...(Number.isSafeInteger(o.waiting) && (o.waiting as number) >= 0 ? { waiting: o.waiting as number } : {}), ...(Array.isArray(o.from) ? { from: o.from.filter((x): x is string => typeof x === "string" && FROM.test(x)).slice(0, 20) } : {}),
  ...(o.second === true ? { second: true as const } : {}), ...(o.unheld === true ? { unheld: true as const } : {}),
});

export function registerPeerVerbs(t: VerbTable, w: { peers: Peers; messages: Messages; ends: Ends; speeds(): Speeds }) {
  const from = (ctx: CallContext) => { const h = w.peers.host(ctx.peer.id); if (!h) throw new VerbError(ERR.NOT_ALLOWED, "that computer doesn't work with this one"); return h.id; };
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
    params: (raw) => { const o = obj(raw); return { id: str(o, "id", { max: 40 }), from: str(o, "from", { max: 40 }), tags: tagsOf(o.tags), to: str(o, "to", { max: 40 }), text: str(o, "text", { max: MAX_TEXT }), ...(o.words === undefined ? {} : { words: listOf(o.words, "words", (x) => { if (JSON.stringify(x).length > PASSED_MAX) throw new VerbError(ERR.BAD_PARAMS, "words: too long"); return x; }) }), ...maybe(o, "is"), ...maybe(o, "by"), ...maybe(o, "after"), ...(o.group === true ? { group: true as const } : {}), ...(priorityOf(o.priority) ? { priority: priorityOf(o.priority) } : {}), ...(Number.isFinite(o.wake) ? { wake: Math.max(0, o.wake as number) } : {}), ...(isTask(o.task) ? { task: o.task } : {}), ...(Number.isFinite(o.left) ? { left: Math.max(0, o.left as number) } : {}), ...(Number.isFinite(o.ago) ? { ago: Math.min(Math.max(0, o.ago as number), 10 * 365 * 86_400_000) } : {}) } as { id: string; from: string; tags: string[]; to: string; is?: string; group?: true; priority?: Priority; wake?: number; task?: number; text: string; after?: string; left?: number; ago?: number }; },
    handler: (p, ctx) => w.messages.receive(from(ctx), p),
  });
  t.register({ name: "peer.can", peers: ["host"], params: () => ({}), handler: (_, ctx) => { from(ctx); return { words: 1 }; } });
  t.register({ name: "peer.speeds", peers: ["host"], params: () => ({}), handler: (_, ctx) => { from(ctx); return { speeds: w.speeds() }; } });
  t.register({
    name: "peer.became",
    peers: ["host"],
    params: (raw) => ({ messages: listOf(obj(raw).messages, "messages", (x) => { const o = obj(x); return { id: str(o, "id", { max: 40 }), to: str(o, "to", { max: 40 }) }; }) }),
    handler: (p, ctx): { states: ReturnType<Messages["became"]>[] } => { const h = from(ctx); return { states: p.messages.map((m) => w.messages.became(h, m)) }; },
  });
  t.register({
    name: "peer.ended",
    peers: ["host"],
    params: (raw) => {
      const all = obj(raw), endOf = (o: Record<string, unknown>) => {
        const num = (k: string) => (Number.isFinite(o[k]) && (o[k] as number) >= 0 && (o[k] as number) <= 8e15 ? { [k]: o[k] } : {}), yes = (k: string) => (o[k] === true ? { [k]: true } : {});
        return { turn: str(o, "turn", { max: 120 }), kind: o.kind === null ? null : isEndKind(o.kind) ? o.kind : "unknown" as const, at: 0, ...num("at"), ...num("steps"), ...num("again"), ...yes("waits"), ...yes("stuck"), ...(o.back === "one" || o.back === "many" ? { back: o.back } : {}), ...(typeof o.says === "string" ? { says: o.says.slice(0, 1000) } : {}), more: { ...yes("never"), ...yes("asks"), ...yes("unsure") } };
      };
      return {
        ends: listOf(all.ends, "ends", (x) => {
          const o = obj(x), { more, ...end } = endOf(o), ids = (k: string) => listOf(o[k], k, (id) => { if (typeof id !== "string" || id.length > 40) throw new VerbError(ERR.BAD_PARAMS, `${k}: ids`); return id; }, ENDED_MAX);
          return { ...end, ...more, ids: ids("ids"), ...(o.answered === undefined ? {} : { answered: ids("answered") }) } as EndReport;
        }),
        news: all.news === undefined ? [] : listOf(all.news, "news", (x) => {
          const o = obj(x), { more: _, ...end } = endOf(o);
          return { ...end, kind: end.kind ?? "unknown", project: str(o, "project", { max: 40 }), origin: o.origin === undefined ? "" : str(o, "origin", { max: 40 }), chat: o.chat === undefined ? "" : str(o, "chat", { max: 40 }), ...heldOf(o), ...(Number.isSafeInteger(o.n) && (o.n as number) > 0 ? { n: o.n as number } : {}), ...(typeof o.name === "string" && HANDLE_RE.test(o.name) ? { name: o.name } : {}) } as EndNews;
        }),
      };
    },
    handler: (p, ctx) => { const host = from(ctx); w.ends.receive(host, p.ends, p.news.map((x) => ({ ...x, origin: x.origin || host }))); return {}; },
  });
}
