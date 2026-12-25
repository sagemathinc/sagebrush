// The verbs of cloning an agent (clones/clones.ts), for the person's clients only: an agent can ask (its clone_agent
// tool), never decide.
//   clone.make {from, title?, handle?, tags?, summary?, sensors?} -> {conversation, handle, tags, summary, sensors,
//                                       sensorsLeft}   (the person's own clone of a conversation; tags: the source's
//                                       unless given; sensors: how many were copied, each waiting for its own approval)
//   clone.list {conversation?}       -> {requests}     (what agents asked, waiting and decided; one conversation's)
//   clone.get {id}                   -> {request}      (every fact it asks for, and the sha that approves just that)
//   clone.approve {id, sha, tags?, summary?, sensors?, freer?} -> as clone.make   (only what was asked, or less; a tag the
//                                       asking agent hasn't, a summary of another's conversation, and a clone that may do
//                                       more than that agent (facts.freer), only when named here)
//   clone.decline {id}               -> {declined}
// Notification: clone.changed {} (ask clone.list again). On a host where cloning is off, every one of them refuses.
import { CHAT_ID_RE } from "../chats/log.ts";
import { CLONE_ID_RE, type Clones, type Outcome } from "../clones/clones.ts";
import { MAX_TAGS, TAG_RE } from "../messages/messages.ts";
import { ERR } from "../protocol.ts";
import { obj, str, VerbError, type VerbTable } from "../verbs.ts";

const refused = (why: string): never => { throw new VerbError(ERR.BAD_PARAMS, why); };
const only = (o: Record<string, unknown>, names: string[]) => { for (const k of Object.keys(o)) if (!names.includes(k)) refused(`there's no field ${k.slice(0, 40)}`); };
const chatOf = (o: Record<string, unknown>, k: string) => { const c = str(o, k, { max: 16 }); if (!CHAT_ID_RE.test(c)) refused(`${k}: a conversation's id`); return c; };
const idOf = (o: Record<string, unknown>) => { const id = str(o, "id", { max: 16 }); if (!CLONE_ID_RE.test(id)) refused("id: a clone request's id"); return id; };
/** The choices a clone is made with, those given. */
function choices(o: Record<string, unknown>) {
  const { tags, summary, sensors } = o;
  if (tags !== undefined && !(Array.isArray(tags) && tags.length <= MAX_TAGS && tags.every((t) => typeof t === "string" && TAG_RE.test(t)))) refused(`tags: at most ${MAX_TAGS}, each lowercase letters, digits, - and _`);
  if (summary !== undefined && typeof summary !== "boolean") refused("summary: true or false");
  if (sensors !== undefined && typeof sensors !== "boolean") refused("sensors: true or false");
  return { ...(tags !== undefined ? { tags: tags as string[] } : {}), ...(summary !== undefined ? { summary: summary as boolean } : {}), ...(sensors !== undefined ? { sensors: sensors as boolean } : {}) };
}
const made = <T>(r: Outcome<{ made: T }>): T => (r.ok ? r.made : refused(r.why));

/** `clones`: null where cloning is off (or can't work), and `off` says why. */
export function registerCloneVerbs(t: VerbTable, clones: Clones | null, off: string) {
  if (!clones) {
    for (const name of ["clone.make", "clone.list", "clone.get", "clone.approve", "clone.decline"]) t.register({ name, params: () => ({}), handler: () => { throw new VerbError(ERR.NOT_ALLOWED, off); } });
    return;
  }
  t.register({
    name: "clone.make",
    params: (raw) => {
      const o = obj(raw); only(o, ["from", "title", "handle", "tags", "summary", "sensors"]);
      return { from: chatOf(o, "from"), c: { title: str(o, "title", { max: 200, def: "" }), ...(o.handle !== undefined ? { handle: str(o, "handle", { max: 41 }) } : {}), ...choices(o) } };
    },
    handler: (p) => made(clones.make(p.from, p.c)),
  });
  t.register({
    name: "clone.list",
    params: (raw) => { const o = obj(raw ?? {}); only(o, ["conversation"]); return { conversation: o.conversation === undefined ? undefined : chatOf(o, "conversation") }; },
    handler: (p) => ({ requests: clones.list(p.conversation) }),
  });
  t.register({ name: "clone.get", params: (raw) => { const o = obj(raw); only(o, ["id"]); return { id: idOf(o) }; }, handler: (p) => ({ request: clones.get(p.id) ?? refused("no such request") }) });
  t.register({
    name: "clone.approve",
    params: (raw) => {
      const o = obj(raw); only(o, ["id", "sha", "tags", "summary", "sensors", "freer"]);
      const sha = str(o, "sha", { max: 64 });
      if (!/^[0-9a-f]{64}$/.test(sha)) refused("sha: the request's sha256, as clone.get gave it");
      if (o.freer !== undefined && typeof o.freer !== "boolean") refused("freer: true or false");
      return { id: idOf(o), sha, c: { ...choices(o), ...(o.freer !== undefined ? { freer: o.freer as boolean } : {}) } };
    },
    handler: (p) => made(clones.approve(p.id, p.sha, p.c)),
  });
  t.register({ name: "clone.decline", params: (raw) => { const o = obj(raw); only(o, ["id"]); return { id: idOf(o) }; }, handler: (p) => ({ declined: clones.decline(p.id) }) });
}
