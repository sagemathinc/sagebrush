// The verbs between the person's hosts (peers/peers.ts), and what the person sees of that.
//   peer.list {}                            -> {on, relay, hosts: [{id, name, connected}]}     for the person's clients, who
//                                              are told that it changed: peer.changed {} (ask again)
//   peer.agents {tags}                      -> {agents: [{handle, tags, state?}]}   another host asks: who here has one of
//                                              those tags (of theirs, only those), and what each does now
//   peer.message {id, from, tags, to, text} -> {state} | {no} | {later}     …and brings a message from an agent of its own
//                                              (messages/messages.ts receive: who it's from is that host's word; which host, this one's)
//   peer.ended {ends, news}                 -> {}   …says what became of messages this host gave it, and which agents of a
//                                              project whose coordinator is here were stopped (messages/ends.ts)
//   peer.clear {project, from, to}          -> {ok} | {no}   …has an agent here start afresh, for the project's coordinator
//                                              there (messages/unstick.ts: the project's record here says who that is)
//   peer.waits {ids}                        -> {ids}   …asks which of the messages it gave this one still wait to begin
import { END_KINDS, isEndKind } from "../../../web/workspace/agent-chat/turn-end.ts";
import { PROJECT_ID } from "../global/records.ts";
import { HANDLE_RE } from "../memory/store.ts";
import { MAX_TEXT, type Messages, TAG_RE } from "../messages/messages.ts";
import type { EndReport, Ends, ProjectReport } from "../messages/ends.ts";
import type { Unstick } from "../messages/unstick.ts";
import type { Peers } from "../peers/peers.ts";
import { ERR } from "../protocol.ts";
import { type CallContext, obj, str, VerbError, type VerbTable } from "../verbs.ts";

const TAGS_MAX = 100;
const tagsOf = (raw: unknown, max: number): string[] => { if (!Array.isArray(raw) || raw.length > max || !raw.every((t) => typeof t === "string" && TAG_RE.test(t))) throw new VerbError(ERR.BAD_PARAMS, `tags: at most ${max}`); return raw as string[]; };

const bad = (k: string): never => { throw new VerbError(ERR.BAD_PARAMS, `${k}: not as they are`); };
const listOf = <E>(o: Record<string, unknown>, k: string, one: (x: Record<string, unknown>) => E): E[] => (Array.isArray(o[k]) && o[k].length <= 100 ? o[k].map((x) => one(obj(x))) : bad(k));
const idsOf = (o: Record<string, unknown>, k: string): string[] => (Array.isArray(o[k]) && o[k].length <= 500 && o[k].every((x) => typeof x === "string" && x.length <= 40) ? (o[k] as string[]) : bad(k));
/** (a kind this host doesn't know is a later version's: unknown) */
const kindOf = (x: unknown) => (isEndKind(x) ? x : typeof x === "string" ? "unknown" : bad(`kind (${END_KINDS.join(", ")})`));
const common = (o: Record<string, unknown>) => ({ turn: /^[\w-]{1,60}$/.test(str(o, "turn", { max: 60 })) ? (o.turn as string) : bad("turn"), at: typeof o.at === "number" && Number.isFinite(o.at) && Math.abs(o.at) < 8e15 ? o.at : bad("at"), ...(o.says === undefined ? {} : { says: str(o, "says", { max: 2000 }) }), ...(o.waits === true ? { waits: true as const } : {}), ...(typeof o.again === "number" && o.again > 0 && o.again < 8e15 ? { again: o.again } : {}) });
const endOf = (o: Record<string, unknown>): EndReport => ({ ...common(o), kind: o.kind === null ? null : kindOf(o.kind), ids: idsOf(o, "ids"), ...(o.answered === undefined ? {} : { answered: idsOf(o, "answered") }), ...(o.never === true ? { never: true as const } : {}), ...(o.asks === true ? { asks: true as const } : {}), ...(o.stuck === true ? { stuck: true as const } : {}), ...(Number.isSafeInteger(o.steps) ? { steps: o.steps as number } : {}) });
const newsOf = (o: Record<string, unknown>): ProjectReport => ({ ...common(o), kind: kindOf(o.kind), project: PROJECT_ID.test(str(o, "project", { max: 40 })) ? (o.project as string) : bad("project"), name: o.name === "" || HANDLE_RE.test(str(o, "name", { max: 40 })) ? (o.name as string) : bad("name") });

export function registerPeerVerbs(t: VerbTable, w: { peers: Peers; messages: Messages; ends: Ends; unstick: Unstick }) {
  const from = (ctx: CallContext) => { const h = w.peers.host(ctx.peer.id); if (!h) throw new VerbError(ERR.NOT_ALLOWED, "that host doesn't work with this one"); return h.id; };
  t.register({ name: "peer.list", params: () => ({}), handler: () => w.peers.list() });
  t.register({ name: "peer.agents", peers: ["host"], params: (raw) => ({ tags: tagsOf(obj(raw).tags, TAGS_MAX) }), handler: (p) => ({ agents: w.messages.sharing(p.tags) }) });
  t.register({
    name: "peer.message",
    peers: ["host"],
    params: (raw) => { const o = obj(raw); return { id: str(o, "id", { max: 40 }), from: str(o, "from", { max: 40 }), tags: tagsOf(o.tags, 10), to: str(o, "to", { max: 40 }), text: str(o, "text", { max: MAX_TEXT }) }; },
    handler: (p, ctx) => w.messages.receive(from(ctx), p),
  });
  t.register({
    name: "peer.ended",
    peers: ["host"],
    params: (raw) => { const o = obj(raw); return { ends: listOf(o, "ends", endOf), news: listOf(o, "news", newsOf) }; },
    handler: (p, ctx) => { w.ends.receive(from(ctx), p); return {}; },
  });
  t.register({
    name: "peer.clear", peers: ["host"],
    params: (raw) => { const o = obj(raw); return { project: str(o, "project", { max: 40 }), from: str(o, "from", { max: 40 }), to: str(o, "to", { max: 40 }) }; },
    handler: (p, ctx) => w.unstick.asked(from(ctx), p),
  });
  t.register({ name: "peer.waits", peers: ["host"], params: (raw) => ({ ids: idsOf(obj(raw), "ids") }), handler: (p, ctx) => ({ ids: w.ends.waits(from(ctx), p.ids) }) });
}
