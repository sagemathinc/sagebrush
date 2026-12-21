// The verbs of memory (P6; memory/store.ts): what the person's clients do with the notes. Every call is from a paired
// device of the person's (the transport checks that first), so these act as the person.
//   memory.list {archived?}                     -> {notes}            (archived ones only when asked)
//   memory.write {kind, description, body?, scope?, replaces?, name?, triggers?, checks?, pr?, private?, pinned?}
//                                               -> {note, warn?}      (a decision or profile the person writes is confirmed)
//   memory.edit {id, description?, body?, triggers?, checks?, pr?, private?}
//                                               -> {note, entry, warn?}  (in place, recorded in the change log)
//   memory.change {id, pinned?, confirm?, archived?, approve?}  -> {note}
//   memory.undo {entry}                         -> {entry}
//   memory.changes {}                           -> {entries}          (the change log, newest last)
// Notification to every paired client: memory.note {note} (a note written or changed).
import { ERR } from "../protocol.ts";
import { ID_RE, type Memory } from "../memory/store.ts";
import { obj, str, VerbError, type VerbTable } from "../verbs.ts";

const idOf = (o: Record<string, unknown>, k = "id") => {
  const id = str(o, k, { max: 40 });
  if (!ID_RE.test(id)) throw new VerbError(ERR.BAD_PARAMS, `${k}: a note's id`);
  return id;
};
const bool = (o: Record<string, unknown>, k: string): boolean | undefined => {
  if (o[k] === undefined) return undefined;
  if (typeof o[k] !== "boolean") throw new VerbError(ERR.BAD_PARAMS, `${k}: true or false`);
  return o[k] as boolean;
};
const refused = (why: string): never => { throw new VerbError(ERR.BAD_PARAMS, why); };
const FIELDS = ["kind", "description", "body", "scope", "replaces", "name", "triggers", "checks", "pr", "private", "pinned"];
const EDITABLE = ["description", "body", "triggers", "checks", "pr", "private"];
/** Only the fields a verb takes (anything else is refused, never passed on). */
const only = (o: Record<string, unknown>, keys: string[], extra: string[] = []) => {
  for (const k of Object.keys(o)) if (!keys.includes(k) && !extra.includes(k)) refused(`there's no field ${k.slice(0, 40)}`);
  return Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
};

export function registerMemoryVerbs(t: VerbTable, mem: Memory) {
  t.register({
    name: "memory.list",
    params: (raw) => ({ archived: bool(obj(raw), "archived") === true }),
    handler: (p) => ({ notes: mem.all().filter((n) => p.archived || !n.archived) }),
  });
  t.register({
    name: "memory.write",
    params: (raw) => only(obj(raw), FIELDS),
    handler: (p) => { const r = mem.write(p, { by: "person" }); return r.ok ? { note: r.note, ...(r.warn ? { warn: r.warn } : {}) } : refused(r.why); },
  });
  t.register({
    name: "memory.edit",
    params: (raw) => { const o = obj(raw); return { id: idOf(o), patch: only(o, EDITABLE, ["id"]) }; },
    handler: (p) => { const r = mem.edit(p.id, p.patch); return r.ok ? { note: r.note, entry: r.entry, ...(r.warn ? { warn: r.warn } : {}) } : refused(r.why); },
  });
  t.register({
    name: "memory.change",
    params: (raw) => {
      const o = obj(raw);
      only(o, ["pinned", "confirm", "archived", "approve"], ["id"]);
      return { id: idOf(o), what: { pinned: bool(o, "pinned"), confirm: bool(o, "confirm"), archived: bool(o, "archived"), approve: bool(o, "approve") } };
    },
    handler: (p) => { const r = mem.change(p.id, p.what, { by: "person" }); return r.ok ? { note: r.note } : refused(r.why); },
  });
  t.register({
    name: "memory.undo",
    params: (raw) => { const e = str(obj(raw), "entry", { max: 40 }); if (!/^c-[0-9a-f]{12}$/.test(e)) refused("entry: a change log entry's id"); return { entry: e }; },
    handler: (p) => { const r = mem.undo(p.entry); return r.ok ? { entry: r.entry } : refused(r.why); },
  });
  t.register({
    name: "memory.changes",
    params: () => ({}),
    handler: () => ({ entries: mem.changes() }),
  });
}
