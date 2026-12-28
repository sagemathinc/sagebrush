// The verbs of an agent as a file (agentfile/files.ts), for the person's own clients only.
//   agentfile.export {conversation, other?, context?} -> {id, name, size, messages, files, context, keys, left_out}
//                                       (other: it's for someone else; context: with what its agent has in its context)
//   agentfile.read {id, offset, length?} -> {data (base64), size}   (8 MiB at most)
//   agentfile.put {id?, offset, data} -> {id, size}   (a file sent here in pieces, in order; the first without an id)
//   agentfile.look {id}              -> {agent, from, made, messages, first, last, context, files, bytes, left_out, here}
//                                       (nothing is taken in; here: the ones of the same agent that are here already)
//   agentfile.import {id, mine, moved?, asMine?, name?, again?} -> {conversation, title, handle?, unnamed?, messages, files, dropped}
//   agentfile.drop {id}              -> {}
import type { AgentFiles } from "../agentfile/files.ts";
import { CHAT_ID_RE } from "../chats/log.ts";
import { ERR } from "../protocol.ts";
import { int, obj, str, VerbError, type VerbTable } from "../verbs.ts";
import { VERB_READ_MAX, VERB_WRITE_MAX } from "./fs.ts";

const no = (why: string): never => { throw new VerbError(ERR.BAD_PARAMS, why); };
const only = (o: Record<string, unknown>, names: string[]) => { for (const k of Object.keys(o)) if (!names.includes(k)) no(`there's no field ${k.slice(0, 40)}`); };
const id = (o: Record<string, unknown>, k = "id") => { const v = str(o, k, { max: 16 }); if (!CHAT_ID_RE.test(v)) no(`${k}: ${k === "id" ? "an agent's file here" : "a conversation's id"}`); return v; };
const yes = (o: Record<string, unknown>, k: string) => { if (o[k] !== undefined && typeof o[k] !== "boolean") no(`${k}: true or false`); return o[k] === true; };

export function registerAgentFileVerbs(t: VerbTable, f: AgentFiles) {
  const reg = <T>(name: string, params: (o: Record<string, unknown>) => T, run: (p: T) => unknown) =>
    t.register({ name, params: (raw) => params(obj(raw)), handler: async (p) => { try { return await run(p); } catch (e) { throw e instanceof VerbError ? e : new VerbError(ERR.BAD_PARAMS, (e as Error)?.message ?? String(e)); } } });
  reg("agentfile.export", (o) => { only(o, ["conversation", "other", "context"]); return { chat: id(o, "conversation"), other: yes(o, "other"), context: yes(o, "context") }; }, ({ chat, ...w }) => f.out(chat, w));
  reg("agentfile.read", (o) => { only(o, ["id", "offset", "length"]); return { id: id(o), offset: int(o, "offset"), length: int(o, "length", { def: VERB_READ_MAX }) }; }, (p) => { const r = f.read(p.id, p.offset, Math.min(p.length, VERB_READ_MAX)); return { data: Buffer.from(r.data).toString("base64"), size: r.size }; });
  reg("agentfile.put", (o) => {
    only(o, ["id", "offset", "data"]);
    const s = str(o, "data", { max: Math.ceil(VERB_WRITE_MAX / 3) * 4 }), data = Buffer.from(s, "base64");
    if (!data.length || data.toString("base64") !== s) no("data: the bytes, base64 with its padding");
    return { id: o.id === undefined ? null : id(o), offset: int(o, "offset"), data };
  }, (p) => f.put(p.id, p.offset, p.data));
  reg("agentfile.look", (o) => { only(o, ["id"]); return { id: id(o) }; }, async (p) => {
    const { manifest: m, ...l } = await f.lookAt(p.id);
    return { agent: m.agent, from: m.from, made: m.made, ...l, files: Object.keys(m.files).filter((n) => n.startsWith("files/")).length, left_out: m.left_out };
  });
  reg("agentfile.import", (o) => {
    only(o, ["id", "mine", "moved", "asMine", "name", "again"]);
    if (typeof o.mine !== "boolean") no("mine: whether the person made this file themselves");
    return { id: id(o), how: { mine: yes(o, "mine"), moved: yes(o, "moved"), asMine: yes(o, "asMine"), again: yes(o, "again"), ...(o.name !== undefined ? { name: str(o, "name", { max: 41 }).replace(/^@/, "") } : {}) } };
  }, (p) => f.takeIn(p.id, p.how));
  reg("agentfile.drop", (o) => { only(o, ["id"]); return { id: id(o) }; }, (p) => { f.drop(p.id); return {}; });
}
