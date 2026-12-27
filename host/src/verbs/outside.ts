// The verbs of an agent outside (docs/outside.md): what its program, over the connection it dialed, may call on this host.
// All of them are here, and each is only for the kind "outside" (verbs.ts ONLY_OUTSIDE); ping is the one other.
//   outside.hello {ticket?, have?}      -> {me: {name, called, computer, projects: [{id, name}], until?}, host: {id, name, place, time}, ticket,
//                                          twice?}   the first call. ticket: the one the last hello here gave; have: messages it was
//                                          given and hasn't said yet that it has (messages/outside.ts hello)
//                                          Refused, reason "elsewhere": another program with its key is connected, and answers
//   outside.here {n}                    -> {}        the answer to outside.there: this program still runs
//   outside.agents {}                   -> {agents: [{handle, recipient, projects, busy}]}
//   outside.send {id, to, text, after?, recipient?} -> {state, ago?, turn?} | {no} | {later}   (messages/away.ts receive)
//   outside.became {messages: [{id, to}]} -> {states: [{state, ago?, turn?} | null]}
//   outside.take {}                     -> {messages: [{id, from, at, text, projects, re?}], more?}
//   outside.took {ids}, outside.done {ids} -> {}     they're on its disk; it has read them
//   outside.leave {}                    -> {}     it disconnects itself, for good till it's connected again
//   outside.records {have?}             -> {records, ids, more?}   the signed records it decides by: of browsers and hosts, its own,
//                                          and its projects' names. have: the ids it has. ids: all that it should have now
// Notifications to it: outside.news {all?} (something to take, or to ask about; all: also who is there, and the records), outside.there {n}
//   outside.list {}  -> {agents: [{key, id, called, connected, seen?, left?, waiting, unread, twice?}]}   for the person's clients, who are
//                       told when it changed: outside.changed {}
//   outside.known {id} -> {}            the person has seen that its key was used from another place
import { placeOf } from "../address.ts";
import { projectsOf } from "../global/projects.ts";
import { bytesOf, CALL_BYTES, type Kept, REC_ID } from "../global/records.ts";
import type { Global } from "../global/store.ts";
import { MAX_TEXT, type Messages } from "../messages/messages.ts";
import type { Agent, Peers } from "../peers/peers.ts";
import { ERR } from "../protocol.ts";
import { type CallContext, type ConnInfo, int, obj, ONLY_OUTSIDE as peers, str, VerbError, type VerbTable } from "../verbs.ts";

const LIST = 200, HAVE = 5000, THERE_MS = 5000;
const listOf = <T>(raw: unknown, what: string, most: number, one: (x: unknown) => T): T[] => { if (raw === undefined) return []; if (!Array.isArray(raw) || raw.length > most) throw new VerbError(ERR.BAD_PARAMS, `${what}: at most ${most}`); return raw.map(one); };
const id1 = (x: unknown) => { if (typeof x !== "string" || !x || x.length > 40) throw new VerbError(ERR.BAD_PARAMS, "a message's id"); return x; };
const none = (raw: unknown) => (obj(raw ?? {}), {});

/** The connections of agents outside: one each, the one that said outside.hello. */
export function openOutsideConns(w: { peers: Pick<Peers, "outside">; thereMs?: number; changed: () => void }) {
  type Conn = { conn: ConnInfo; id: string };
  const on = new Map<string, Conn>(), asks = new Map<number, () => void>(), turns = new Map<string, Promise<unknown>>();
  let n = 0;
  const say = (x: Conn | undefined, method: string, params: unknown = {}) => { try { return !!x?.conn.notify?.(method, params); } catch { return false; } };
  return {
    of: (id: string) => on.get(id),
    connected: (id: string) => on.has(id), tell: (id: string) => { say(on.get(id), "outside.news"); },
    /** something of the person's has changed that each of them goes by */
    tellAll() { for (const x of on.values()) say(x, "outside.news", { all: true }); },
    here(k: number) { asks.get(k)?.(); },
    /** A connection becomes its agent's, unless the one it has answers. */
    async take(x: Agent, conn: ConnInfo, gone: () => void): Promise<boolean> {
      const run = async () => {
        const was = on.get(x.id);
        if (was && was.conn.id !== conn.id) {
          const k = ++n, there = await new Promise<boolean>((r) => { const t = setTimeout(() => r(false), w.thereMs ?? THERE_MS); asks.set(k, () => { clearTimeout(t); r(true); }); if (!say(was, "outside.there", { n: k })) { clearTimeout(t); r(false); } });
          asks.delete(k);
          if (there && on.get(x.id) === was) return false;
        }
        const its = { conn, id: x.id };
        on.set(x.id, its);
        conn.onClose?.(() => { if (on.get(x.id) === its) { on.delete(x.id); gone(); w.changed(); } });
        w.changed();
        return on.get(x.id) === its;
      };
      const p = (turns.get(x.id) ?? Promise.resolve()).then(run, run);
      turns.set(x.id, p.catch(() => {}));
      return p;
    },
  };
}
export type OutsideConns = ReturnType<typeof openOutsideConns>;

export function registerOutsideVerbs(t: VerbTable, w: { peers: Pick<Peers, "outside">; messages: Messages; global: Pick<Global, "all" | "age">; conns: OutsideConns; host: { id: string; name: string } }) {
  const desk = w.messages.outside;
  /** Whose call it is, by the key of its channel; and, after hello, only over the connection that's its. */
  const who = (ctx: CallContext) => { const x = w.peers.outside().find((y) => y.key === ctx.peer.id && !y.ended); if (!x) throw new VerbError(ERR.NOT_ALLOWED, "that agent isn't let in on this host"); return x; };
  const from = (ctx: CallContext) => { const x = who(ctx); if (!ctx.conn?.id || w.conns.of(x.id)?.conn.id !== ctx.conn.id) throw new VerbError(ERR.NOT_ALLOWED, "outside.hello first", { reason: "hello" }); return x; };
  t.register({
    name: "outside.hello", peers,
    params: (raw) => { const o = obj(raw); return { ticket: o.ticket === undefined ? undefined : str(o, "ticket", { max: 40 }), have: listOf(o.have, "have", 5 * LIST, id1) }; },
    handler: async (p, ctx) => {
      const x = who(ctx);
      if (!(await w.conns.take(x, ctx.conn!, () => desk.seen(x.id)))) throw new VerbError(ERR.NOT_ALLOWED, "another program with this agent's key is connected to this host", { reason: "elsewhere" });
      const h = desk.hello(x.id, p.ticket, p.have), names = projectsOf(w.global.all());
      return { me: { name: x.name, called: x.called, computer: x.computer, projects: x.projects.map((id) => ({ id, name: names.get(id)?.name ?? id })), ...(x.until !== undefined ? { until: x.until } : {}) }, host: { ...w.host, place: placeOf(w.host.name), time: Date.now() }, ...h };
    },
  });
  t.register({ name: "outside.here", peers, params: (raw) => ({ n: int(obj(raw), "n") }), handler: (p, ctx) => { from(ctx); w.conns.here(p.n); return {}; } });
  t.register({ name: "outside.agents", peers, params: none, handler: (_p, ctx) => ({ agents: desk.agents(from(ctx).id) }) });
  t.register({
    name: "outside.send", peers,
    params: (raw) => { const o = obj(raw); return { id: id1(o.id), to: str(o, "to", { max: 40 }), text: str(o, "text", { max: MAX_TEXT }), ...(o.after === undefined ? {} : { after: id1(o.after) }), ...(o.recipient === undefined ? {} : { recipient: id1(o.recipient) }) }; },
    handler: (p, ctx) => desk.receive(from(ctx).id, p),
  });
  t.register({
    name: "outside.became", peers,
    params: (raw) => ({ messages: listOf(obj(raw).messages, "messages", LIST, (x) => { const o = obj(x); return { id: id1(o.id), to: str(o, "to", { max: 40 }) }; }) }),
    handler: (p, ctx) => { const { id } = from(ctx); return { states: p.messages.map((m) => desk.became(id, m)) }; },
  });
  t.register({ name: "outside.take", peers, params: none, handler: (_p, ctx) => desk.take(from(ctx).id) });
  t.register({ name: "outside.took", peers, params: (raw) => ({ ids: listOf(obj(raw).ids, "ids", LIST, id1) }), handler: (p, ctx) => { desk.took(from(ctx).id, p.ids); return {}; } });
  t.register({ name: "outside.done", peers, params: (raw) => ({ ids: listOf(obj(raw).ids, "ids", LIST, id1) }), handler: (p, ctx) => { desk.read(from(ctx).id, p.ids); return {}; } });
  t.register({ name: "outside.leave", peers, params: none, handler: (_p, ctx) => { desk.leave(from(ctx).id); return {}; } });
  t.register({
    name: "outside.records", peers,
    params: (raw) => ({ have: listOf(obj(raw ?? {}).have, "have", HAVE, (x) => { if (typeof x !== "string" || !REC_ID.test(x)) throw new VerbError(ERR.BAD_PARAMS, "have: records' ids"); return x; }) }),
    handler: (p, ctx) => {
      // (no other record of the person's: no note, no thread, no other project's name, no other agent outside)
      const x = from(ctx), its = [...w.global.all()].filter((k: Kept) => k.rec.kind === "browser" || k.rec.kind === "host" || (k.rec.kind === "outside" && k.rec.of === x.key) || (k.rec.kind === "project" && k.person && x.projects.includes(k.rec.of))).slice(0, HAVE), had = new Set(p.have), records = [];
      let bytes = 0;
      for (const k of its) {
        if (had.has(k.id)) continue;
        const n = bytesOf(JSON.stringify(k.rec));
        if (records.length && bytes + n > CALL_BYTES) return { records, ids: its.map((y) => y.id), more: true };
        records.push(k.rec); bytes += n;
      }
      return { records, ids: its.map((y) => y.id) };
    },
  });
  t.register({ name: "outside.list", params: none, handler: () => ({ agents: desk.list() }) });
  t.register({ name: "outside.known", params: (raw) => ({ id: str(obj(raw), "id", { max: 40 }) }), handler: (p) => { desk.known(p.id); return {}; } });
}
