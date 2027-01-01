// The verbs of memory (P6; memory/store.ts): what the person's clients do with the notes. Every call is from a paired
// device of the person's (the transport checks that first), so these act as the person.
//   memory.list {archived?, after?, max?, since?}  -> {notes, more}   (by id; a page at most max notes and about
//                                                                      4 MiB; archived ones only when asked; since: those
//                                                                      made or changed from that time on)
//   memory.search {query, max?}                 -> {notes}            (the current ones that match, best first)
//   memory.write {kind, description, body?, scope?, replaces?, name?, triggers?, checks?, pr?, private?, pinned?}
//                                               -> {note, warn?}      (a decision or profile the person writes is confirmed)
//   memory.edit {id, version?, description?, body?, triggers?, checks?, pr?, private?}
//                                               -> {note, entry, warn?}  (in place, recorded in the change log)
//   memory.change {id, version?, pinned?, confirm?, archived?, approve?, ends?}  -> {note, warn?}
//                                                                     (version: the note as the person read it; one that
//                                                                      changed since is refused, not changed)
//   memory.undo {entry}                         -> {entry, warn?}
//   memory.import {notes: [{kind, scope?, description, body?, triggers?, name?, private?, confirmed?}],
//                  confirmed?, entry?}
//                                               -> {made: [ids], same, confirmed, refused: [{at, why}], masked?, entry?}
//                                                                     (from a file: at most 200 notes at a time; a larger
//                                                                      one in several calls, each with the entry the first
//                                                                      gave, which undoes it all. confirmed: true, only by
//                                                                      the person's own press as they upload: a decision or
//                                                                      profile note the file marks confirmed, and a brief
//                                                                      it marks so, is their word here; without it none
//                                                                      is, whatever the file says, and none is ever
//                                                                      pinned. private: true stays so, and is refused in
//                                                                      the global scope. same: how many were there already;
//                                                                      confirmed: how many are the person's word by this;
//                                                                      masked: how many had a key the host knows)
//   memory.confirm {notes: [{id, version, ends?}]}  -> {confirmed: [ids], versions: {id: version}, refused: [{at, why}]}
//                                                                     (at most 200 at a time; a brief: approved; each as the
//                                                                      person was shown it. versions: each as it is by that.
//                                                                      ends: {id, version} of the note that is over by it, as
//                                                                      the person was shown that one, or null for none: if
//                                                                      it's another by now, nothing is confirmed)
//   memory.unconfirm {notes: [{id, version}]}   -> {back: [ids], refused: [{at, why}]}
//                                                                     (the person's confirm taken back: a decision or
//                                                                      profile note of an agent's waits for them again, if
//                                                                      it's still the version that the confirm made it)
//   memory.changes {max?}                       -> {entries, more}    (the newest entries, newest last; about 4 MiB)
// What's for every agent on every host the person writes and changes in the page, which signs it (global/memory.ts): each of
// these is refused for it (EVERY), but to hide one that the page doesn't have.
// A note is given with every key the host knows masked in it (Memory.shown), whenever it was written.
// Notification to every paired client: memory.note {note} (a note written or changed).
import { ERR } from "../protocol.ts";
import { breather, EVERY, forEvery, ID_RE, IMPORT_MAX, type LogEntry, type Memory, type R } from "../memory/store.ts";
import { type CallContext, CLIENT_KINDS, obj, str, VerbError, type VerbTable } from "../verbs.ts";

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
const FIELDS = ["kind", "description", "body", "scope", "replaces", "name", "triggers", "checks", "pr", "private", "pinned", "to"];
const EDITABLE = ["description", "body", "triggers", "checks", "pr", "private"];
/** Only the fields a verb takes (anything else is refused, never passed on). */
const only = (o: Record<string, unknown>, keys: string[], extra: string[] = []) => {
  for (const k of Object.keys(o)) if (!keys.includes(k) && !extra.includes(k)) refused(`there's no field ${k.slice(0, 40)}`);
  return Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
};

/** a page's JSON, at most (well under the channel's 16 MiB) */
export const PAGE_BYTES = 4 * 1024 * 1024;
const int0 = (o: Record<string, unknown>, k: string, def: number, max: number) => {
  if (o[k] === undefined) return def;
  const v = o[k];
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 1 || v > max) throw new VerbError(ERR.BAD_PARAMS, `${k}: an integer from 1 to ${max}`);
  return v;
};

/** The paired device that calls, from its channel: what is the person's own word needs one. */
const deviceOf = (ctx: CallContext | undefined) => { const p = ctx?.peer, c = ctx?.conn; if (!p || !c?.paired || !c.key || c.key !== p.id || !(CLIENT_KINDS as readonly unknown[]).includes(p.kind)) throw new VerbError(ERR.NOT_ALLOWED, "only the person does that, on a device paired here"); };
const versionOf = (o: Record<string, unknown>) => (o.version === undefined ? undefined : int0(o, "version", 1, Number.MAX_SAFE_INTEGER));

/** shared: whether a note is on every host, and in the page (global/memory.ts) */
export function registerMemoryVerbs(t: VerbTable, mem: Memory, shared: (id: string) => boolean = () => false, trouble: () => string | null = () => null) {
  /** Refused if the note isn't the version the person read any more, or is for every host. */
  const asRead = (id: string, version: number | undefined, hide = false) => { const n = mem.get(id); if (n && version !== undefined && n.version !== version) refused(`the note changed since it was shown (version ${n.version}, not ${version}): look again`); if (n && forEvery(n) && !(hide && !shared(id))) refused(EVERY); };
  type Ends = { id: string; version: number } | null | undefined;
  const endsOf = (o: Record<string, unknown>): Ends => { if (o.ends === undefined || o.ends === null) return o.ends as Ends; const e = obj(o.ends); only(e, [], ["id", "version"]); return { id: idOf(e), version: int0(e, "version", 0, Number.MAX_SAFE_INTEGER) || refused("ends: a note and its version") }; };
  /** Refused if the note that would be over by a confirm isn't the one the person was shown, as they were shown it. */
  const asEnds = (id: string, ends: Ends) => { if (ends === undefined || !mem.get(id)) return; const old = mem.ending(id); if (old?.id !== ends?.id || old?.version !== ends?.version) refused("the note it takes the place of changed since it was shown: look again"); };
  t.register({
    name: "memory.list",
    params: (raw) => {
      const o = obj(raw);
      only(o, [], ["archived", "after", "max", "since"]);
      const after = o.after === undefined ? "" : idOf(o, "after");
      return { archived: bool(o, "archived") === true, after, max: int0(o, "max", 500, 2000), since: o.since === undefined ? 0 : int0(o, "since", 1, Number.MAX_SAFE_INTEGER) };
    },
    handler: (p) => {
      const every = mem.all(), all = every.filter((n) => (p.archived || !n.archived) && n.id > p.after && n.updated >= p.since).sort((a, b) => (a.id < b.id ? -1 : 1));
      const notes = [];
      let bytes = 0;
      for (const n0 of mem.shownAll(all.slice(0, p.max))) {
        const at = mem.place(n0.id)?.[0], n = at === undefined ? n0 : { ...n0, place: at };
        const k = JSON.stringify(n).length;
        if (notes.length && bytes + k > PAGE_BYTES) break;
        notes.push(n); bytes += k;
      }
      return { notes, more: notes.length < all.length, count: every.length, versions: every.reduce((x, n) => x + n.version, 0), ...(trouble() ? { trouble: trouble() } : {}) };
    },
  });
  t.register({
    name: "memory.search",
    params: (raw) => { const o = obj(raw); only(o, [], ["query", "max"]); return { query: str(o, "query", { max: 2000 }), max: int0(o, "max", 20, 100) }; },
    handler: (p) => ({ notes: p.query.trim() ? mem.shownAll(mem.search(p.query, new Set(mem.all().map((n) => n.scope)), { limit: p.max, replaced: false }).filter((x) => x.s > 0).map((x) => x.n)) : [] }),
  });
  t.register({
    name: "memory.write",
    params: (raw) => only(obj(raw), FIELDS),
    handler: (p) => { if (forEvery(p)) refused(EVERY); const r = mem.write(p, { by: "person" }); return r.ok ? { note: mem.shown(r.note), ...(r.warn ? { warn: r.warn } : {}) } : refused(r.why); },
  });
  t.register({
    name: "memory.edit",
    params: (raw) => { const o = obj(raw); return { id: idOf(o), version: versionOf(o), patch: only(o, EDITABLE, ["id", "version"]) }; },
    handler: (p) => { asRead(p.id, p.version); const r = mem.edit(p.id, p.patch); return r.ok ? { note: mem.shown(r.note), entry: mem.shownEntries([r.entry])[0], ...(r.warn ? { warn: r.warn } : {}) } : refused(r.why); },
  });
  t.register({
    name: "memory.change",
    params: (raw) => {
      const o = obj(raw);
      only(o, ["pinned", "confirm", "archived", "approve"], ["id", "version", "ends"]);
      if (o.ends !== undefined && o.confirm !== true) refused("ends: goes with confirm");
      return { id: idOf(o), version: versionOf(o), ends: endsOf(o), what: { pinned: bool(o, "pinned"), confirm: bool(o, "confirm"), archived: bool(o, "archived"), approve: bool(o, "approve") } };
    },
    handler: (p) => { asRead(p.id, p.version, p.what.archived !== undefined && p.what.pinned === undefined && p.what.confirm === undefined && p.what.approve === undefined); asEnds(p.id, p.ends); const r = mem.change(p.id, p.what, { by: "person" }); return r.ok ? { note: mem.shown(r.note), ...(r.warn ? { warn: r.warn } : {}) } : refused(r.why); },
  });
  t.register({
    name: "memory.undo",
    params: (raw) => { const e = str(obj(raw), "entry", { max: 40 }); if (!/^c-[0-9a-f]{12}$/.test(e)) refused("entry: a change log entry's id"); return { entry: e }; },
    handler: async (p) => { if (!mem.isImport(p.entry) && mem.changes().find((x) => x.id === p.entry)?.changes.some((c) => forEvery(mem.get(c.id) ?? {}))) refused(EVERY); const r: R<{ entry: LogEntry; warn?: string }> = mem.isImport(p.entry) ? await mem.undoImport(p.entry) : mem.undo(p.entry); return r.ok ? { entry: mem.shownEntries([r.entry])[0], ...(r.warn ? { warn: r.warn } : {}) } : refused(r.why); },
  });
  t.register({
    name: "memory.import",
    params: (raw) => {
      const o = obj(raw);
      only(o, [], ["notes", "confirmed", "entry"]);
      if (!Array.isArray(o.notes) || !o.notes.length || o.notes.length > IMPORT_MAX) refused(`notes: 1 to ${IMPORT_MAX} notes`);
      return { notes: o.notes as unknown[], confirmed: bool(o, "confirmed") === true, entry: o.entry === undefined ? undefined : str(o, "entry", { max: 40 }) };
    },
    // (that a file's marks are the person's word only they say, on a device of theirs)
    handler: (p, ctx) => { if (p.confirmed) deviceOf(ctx); return mem.importNotes(p.notes, { confirmed: p.confirmed, signal: ctx.signal, ...(p.entry === undefined ? {} : { entry: p.entry }) }); },
  });
  /** many notes in one call, each in the version the person was shown */
  const shownNotes = (raw: unknown, ends = false) => {
    const o = obj(raw);
    only(o, [], ["notes"]);
    if (!Array.isArray(o.notes) || !o.notes.length || o.notes.length > IMPORT_MAX) refused(`notes: 1 to ${IMPORT_MAX} notes`);
    return (o.notes as unknown[]).map((x) => { const n = obj(x); only(n, [], ends ? ["id", "version", "ends"] : ["id", "version"]); return { id: idOf(n), version: int0(n, "version", 0, Number.MAX_SAFE_INTEGER), ends: endsOf(n) }; });
  };
  /** `f` for each of them, a little at a time: those it was done for, and why not for the others. */
  const each = async (l: { id: string; version: number; ends?: Ends }[], ctx: CallContext, f: (id: string, version: number) => R<{ note: { id: string; version: number } }>) => {
    deviceOf(ctx);
    const did: { id: string; version: number }[] = [], no: { at: number; why: string }[] = [], breath = breather(0);
    const one = ({ id, version, ends }: { id: string; version: number; ends?: Ends }, at: number) => {
      try { if (!version) refused("version: the note as you were shown it"); asRead(id, version); asEnds(id, ends); } catch (e) { no.push({ at, why: (e as Error).message }); return; }
      const r = f(id, version);
      if (r.ok) did.push({ id, version: r.note.version }); else no.push({ at, why: r.why });
    };
    // (whoever asked has gone: what isn't done yet stays as it is)
    for (const [at, x] of l.entries()) { if (ctx.signal.aborted) break; one(x, at); await breath(); }
    return { did, no };
  };
  t.register({
    name: "memory.confirm",
    params: (raw) => shownNotes(raw, true),
    handler: async (l, ctx) => {
      const { did, no } = await each(l, ctx, (id) => mem.change(id, mem.get(id)?.kind === "brief" ? { approve: true } : { confirm: true }, { by: "person" }));
      return { confirmed: did.map((x) => x.id), versions: Object.fromEntries(did.map((x) => [x.id, x.version])), refused: no };
    },
  });
  t.register({
    name: "memory.unconfirm",
    params: (raw) => shownNotes(raw),
    handler: async (l, ctx) => { const { did, no } = await each(l, ctx, mem.unconfirm); return { back: did.map((x) => x.id), refused: no }; },
  });
  t.register({
    name: "memory.changes",
    params: (raw) => { const o = obj(raw); only(o, [], ["max"]); return { max: int0(o, "max", 100, 2000) }; },
    handler: (p) => {
      const all = mem.changes(), last = mem.shownEntries(all.slice(-p.max)), entries: LogEntry[] = [];
      let bytes = 0;
      for (const e of last.reverse()) {
        const k = JSON.stringify(e).length;
        if (entries.length && bytes + k > PAGE_BYTES) break;
        entries.unshift(e); bytes += k;
      }
      return { entries, more: entries.length < all.length };
    },
  });
}
