// The verbs of messages between agents (P6, part 2; messages/messages.ts), for the person's clients.
//   messages.set {conversation, handle?, tags?}   -> {agent}       (a handle once, never changed; tags any time)
//   messages.set {chats: [{conversation, handle?, tags?}, …]}   -> {chats: [{agent} or {refused: why}, …]}   (many at once,
//                                                    as into a project: each as if those before it were done, one write)
//   messages.list {}                               -> {agents, paused, held}
//   messages.pause {paused}                        -> {paused, delivered, discarded}
import { MAX_CHATS } from "../chats/chats.ts";
import { CHAT_ID_RE } from "../chats/log.ts";
import type { Messages } from "../messages/messages.ts";
import { ERR } from "../protocol.ts";
import { obj, str, VerbError, type VerbTable } from "../verbs.ts";

const refused = (why: string): never => { throw new VerbError(ERR.BAD_PARAMS, why); };
const only = (o: Record<string, unknown>, keys: string[]) => { for (const k of Object.keys(o)) if (!keys.includes(k)) refused(`there's no field ${k.slice(0, 40)}`); };
/** A conversation, and the handle and tags it's to have. */
const named = (o: Record<string, unknown>) => {
  only(o, ["conversation", "handle", "tags"]);
  const c = str(o, "conversation", { max: 16 });
  if (!CHAT_ID_RE.test(c)) refused("conversation: a conversation's id");
  return { conversation: c, handle: o.handle, tags: o.tags };
};

export function registerMessageVerbs(t: VerbTable, msgs: Messages) {
  t.register({
    name: "messages.set",
    params: (raw) => {
      const o = obj(raw);
      if (o.chats === undefined) return { one: named(o) };
      only(o, ["chats"]);
      if (!Array.isArray(o.chats) || !o.chats.length || o.chats.length > MAX_CHATS) return refused(`chats: 1 to ${MAX_CHATS} of them`);
      return { many: o.chats.map((x) => named(obj(x))) };
    },
    handler: (p) => {
      if ("many" in p) return { chats: msgs.setAgents(p.many).map((r) => (r.ok ? { agent: r.agent } : { refused: r.why })) };
      const r = msgs.setAgent(p.one.conversation, p.one);
      return r.ok ? { agent: r.agent } : refused(r.why);
    },
  });
  t.register({
    name: "messages.list",
    params: () => ({}),
    handler: () => ({ agents: msgs.directory(), paused: msgs.isPaused(), held: msgs.held() }),
  });
  t.register({
    name: "messages.pause",
    params: (raw) => { const o = obj(raw); if (typeof o.paused !== "boolean") refused("paused: true or false"); return { paused: o.paused as boolean }; },
    handler: (p) => { const r = msgs.setPaused(p.paused); return r.ok ? { paused: p.paused, delivered: r.delivered, discarded: r.discarded } : refused(r.why); },
  });
}
