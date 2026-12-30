// The verbs of messages between agents (P6, part 2; messages/messages.ts), for the person's clients.
//   messages.set {conversation, handle?, tags?}   -> {agent}       (handle: its name for messages; "": the host makes one from its title)
//   messages.list {}                               -> {agents, paused, held, rename: true}   (rename: a name can be changed here)
//                                                    day: how many messages it takes in 24 hours from each other host; taken: from each till now
//   messages.limit {day}                           -> {day}         (the person's choice: no agent has a tool for it)
//   messages.pause {paused}                        -> {paused, delivered, discarded}
import { CHAT_ID_RE } from "../chats/log.ts";
import type { Messages } from "../messages/messages.ts";
import { ERR } from "../protocol.ts";
import { obj, str, VerbError, type VerbTable } from "../verbs.ts";

const refused = (why: string): never => { throw new VerbError(ERR.BAD_PARAMS, why); };

export function registerMessageVerbs(t: VerbTable, msgs: Messages) {
  t.register({
    name: "messages.set",
    params: (raw) => {
      const o = obj(raw);
      for (const k of Object.keys(o)) if (!["conversation", "handle", "tags"].includes(k)) refused(`there's no field ${k.slice(0, 40)}`);
      const c = str(o, "conversation", { max: 16 });
      if (!CHAT_ID_RE.test(c)) refused("conversation: a conversation's id");
      return { conversation: c, handle: o.handle, tags: o.tags };
    },
    handler: (p) => { const r = msgs.setAgent(p.conversation, p); return r.ok ? { agent: r.agent } : refused(r.why); },
  });
  t.register({
    name: "messages.list",
    params: () => ({}),
    handler: () => ({ agents: msgs.directory(), paused: msgs.isPaused(), held: msgs.held(), rename: true, day: msgs.hostDay(), taken: msgs.taken() }),
  });
  t.register({
    name: "messages.limit",
    params: (raw) => ({ day: obj(raw).day }),
    handler: (p) => { const r = msgs.setHostDay(p.day); return r.ok ? { day: r.day } : refused(r.why); },
  });
  t.register({
    name: "messages.pause",
    params: (raw) => { const o = obj(raw); if (typeof o.paused !== "boolean") refused("paused: true or false"); return { paused: o.paused as boolean }; },
    handler: (p) => { const r = msgs.setPaused(p.paused); return r.ok ? { paused: p.paused, delivered: r.delivered, discarded: r.discarded } : refused(r.why); },
  });
}
