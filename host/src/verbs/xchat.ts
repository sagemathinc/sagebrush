// The verbs of cross-chat reading and search (P6, part 3; xchat/xchat.ts), for the person's clients.
//   xchat.get {}                              -> {agents, private}
//   xchat.set {agents}                        -> {agents, private}   (agents may read other chats on this host)
//   xchat.private {conversation, private}     -> {agents, private}   (hidden from other agents' chat tools; not access control)
//   xchat.search {query, max?}                -> {hits, more, timedOut}   (the person's: every chat, private too)
import { CHAT_ID_RE } from "../chats/log.ts";
import { ERR } from "../protocol.ts";
import { obj, str, VerbError, type VerbTable } from "../verbs.ts";
import type { Xchat } from "../xchat/xchat.ts";

const refused = (why: string): never => { throw new VerbError(ERR.BAD_PARAMS, why); };
const boolOf = (o: Record<string, unknown>, k: string) => { if (typeof o[k] !== "boolean") refused(`${k}: true or false`); return o[k] as boolean; };

export function registerXchatVerbs(t: VerbTable, x: Xchat) {
  t.register({ name: "xchat.get", params: () => ({}), handler: () => x.settings() });
  t.register({ name: "xchat.set", params: (raw) => ({ agents: boolOf(obj(raw), "agents") }), handler: (p) => x.setAgents(p.agents) });
  t.register({
    name: "xchat.private",
    params: (raw) => { const o = obj(raw); const c = str(o, "conversation", { max: 16 }); if (!CHAT_ID_RE.test(c)) refused("conversation: a conversation's id"); return { conversation: c, private: boolOf(o, "private") }; },
    handler: (p) => { try { return x.setPrivate(p.conversation, p.private); } catch (e) { return refused((e as Error).message); } },
  });
  t.register({
    name: "xchat.search",
    params: (raw) => {
      const o = obj(raw), q = str(o, "query", { max: 500 });
      if (q.trim().length < 2) refused("query: at least 2 characters");
      const max = o.max === undefined ? 50 : o.max;
      if (typeof max !== "number" || !Number.isSafeInteger(max) || max < 1 || max > 200) refused("max: 1 to 200");
      return { query: q, max: max as number };
    },
    handler: (p) => x.personSearch(p.query, p.max),
  });
}
