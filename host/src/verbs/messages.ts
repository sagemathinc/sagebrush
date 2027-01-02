// The verbs of messages between agents (P6, part 2; messages/messages.ts), for the person's clients.
//   messages.set {conversation, handle?, tags?}   -> {agent}       (handle: its name for messages; "": the host makes one from its title)
//   messages.list {}                               -> {agents, paused, held, rename: true}   (rename: a name can be changed here)
//                                                    day: how many messages it takes in 24 hours from each other host (null: any number); taken: from each till now
//                                                    (counted up to 10,000, or to that number), and since when they've come slower (`slow`), for a minute's limit
//   messages.limit {day}                           -> {day}         (the person's choice: no agent has a tool for it)
//                                                    waiting: whose messages wait here, how many, their bytes, and since when
//   messages.turns {each?, all?}                   -> {turns}       (how many turns that the person didn't begin, and that are paid for one by
//                                                    one, an agent (each) and this computer (all) begin in 24 hours before they come slower; null: no such
//                                                    number. The person's choice: no agent has a tool for it. messages.list has them as `turns`)
//   messages.goOn {conversation?}                  -> {turns}       (past its number, this agent, or without one the computer, goes on for 24 hours)
//   messages.drop {conversation?}                  -> {dropped}     (the person drops what waits of one agent's, or all that waits)
//   messages.pause {paused}                        -> {paused, delivered, discarded}
import { CHAT_ID_RE } from "../chats/log.ts";
import type { Messages } from "../messages/messages.ts";
import type { TurnRate } from "../chats/turn-rate.ts";
import { ERR } from "../protocol.ts";
import { obj, str, VerbError, type VerbTable } from "../verbs.ts";

const refused = (why: string): never => { throw new VerbError(ERR.BAD_PARAMS, why); };

export function registerMessageVerbs(t: VerbTable, msgs: Messages, turns: { rate: TurnRate; /** what waits is looked at again */ again: () => void; is: (conversation: string) => boolean }) {
  const chose = (f: () => void) => { try { f(); } catch (e) { return refused((e as Error).message); } turns.again(); return { turns: turns.rate.shown() }; };
  t.register({
    name: "messages.set",
    params: (raw) => {
      const o = obj(raw);
      for (const k of Object.keys(o)) if (!["conversation", "handle", "tags"].includes(k)) refused(`there's no field ${k.slice(0, 40)}`);
      const c = str(o, "conversation", { max: 16 });
      if (!CHAT_ID_RE.test(c)) refused("conversation: a conversation's id");
      return { conversation: c, handle: o.handle, tags: o.tags };
    },
    handler: (p) => { const r = msgs.setAgent(p.conversation, { ...p, person: true }); return r.ok ? { agent: r.agent } : refused(r.why); },
  });
  t.register({
    name: "messages.list",
    params: () => ({}),
    handler: () => ({ agents: msgs.directory(), paused: msgs.isPaused(), held: msgs.held(), waiting: msgs.waiting(), rename: true, day: msgs.hostDay(), taken: msgs.taken(), turns: turns.rate.shown() }),
  });
  t.register({
    name: "messages.turns",
    params: (raw) => {
      const o = obj(raw), ks = Object.keys(o);
      for (const k of ks) if (!["each", "all"].includes(k)) refused(`there's no field ${k.slice(0, 40)}`);
      if (!ks.length) refused("each or all: a number, or null for none");
      for (const k of ks) if (o[k] !== null && typeof o[k] !== "number") refused(`${k}: a number, or null for none`);
      return o as { each?: number | null; all?: number | null };
    },
    handler: (p) => chose(() => turns.rate.set(p)),
  });
  t.register({
    name: "messages.goOn",
    // (a field it doesn't know is refused: else one agent's "go on" would be the whole computer's)
    params: (raw) => { const o = obj(raw); for (const k of Object.keys(o)) if (k !== "conversation") refused(`there's no field ${k.slice(0, 40)}`); if (o.conversation === undefined) return {}; const c = str(o, "conversation", { max: 16 }); if (!CHAT_ID_RE.test(c)) refused("conversation: a conversation's id"); return { conversation: c }; },
    handler: (p: { conversation?: string }) => { if (p.conversation !== undefined && !turns.is(p.conversation)) refused("there's no such conversation"); return chose(() => turns.rate.goOn(p.conversation ?? "")); },
  });
  t.register({
    name: "messages.limit",
    params: (raw) => ({ day: obj(raw).day }),
    handler: (p) => { const r = msgs.setHostDay(p.day); return r.ok ? { day: r.day } : refused(r.why); },
  });
  t.register({
    name: "messages.drop",
    params: (raw) => { const o = obj(raw); if (o.conversation === undefined) return {}; const c = str(o, "conversation", { max: 16 }); if (!CHAT_ID_RE.test(c)) refused("conversation: a conversation's id"); return { conversation: c }; },
    handler: (p: { conversation?: string }) => { const r = msgs.dropFrom(p.conversation); return r.ok ? { dropped: r.dropped } : refused(r.why); },
  });
  t.register({
    name: "messages.pause",
    params: (raw) => { const o = obj(raw); if (typeof o.paused !== "boolean") refused("paused: true or false"); return { paused: o.paused as boolean }; },
    handler: (p) => { const r = msgs.setPaused(p.paused); return r.ok ? { paused: p.paused, delivered: r.delivered, discarded: r.discarded } : refused(r.why); },
  });
}
