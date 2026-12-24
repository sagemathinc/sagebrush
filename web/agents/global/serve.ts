// The page's own memory, answered as a host answers its verbs (host/src/verbs/memory.ts), so that the memory window shows
// it as one more place, "Every host". Called by what the person presses in the page, and nothing else.
import type { Reply } from "./carry";
import type { Notes } from "./notes";

const PAGE = 500;
export function openServe(notes: Notes) {
  const done = (r: any): Reply => { if (!r.ok) return { error: { code: -32602, message: r.why } }; const { ok: _ok, ...result } = r; return { result }; };
  return async function call(method: string, p: any = {}): Promise<Reply> {
    switch (method) {
      case "memory.list": {
        const l = [...notes.all().values()].filter((n) => p.archived === true || !n.archived).sort((a, b) => (a.id < b.id ? -1 : 1)), from = p.after ? l.findIndex((n) => n.id > p.after) : 0;
        const rest = from < 0 ? [] : l.slice(from), max = Math.min(p.max ?? PAGE, PAGE);
        return { result: { notes: rest.slice(0, max), more: rest.length > max } };
      }
      case "memory.write": return done(await notes.write(p, "person"));
      case "memory.edit": return done(await notes.edit(p));
      case "memory.change": return done(await notes.change(p));
      case "memory.import": return Array.isArray(p.notes) ? { result: await notes.importNotes(p.notes) } : { error: { code: -32602, message: "notes is a list" } };
      case "memory.changes": { const l = notes.changes(), max = p.max ?? 200; return { result: { entries: l.slice(-max), more: l.length > max } }; }
      case "memory.undo": return done(await notes.undo(p.entry));
      case "messages.list": return { result: { agents: [] } };
    }
    return { error: { code: -32601, message: `no ${String(method).slice(0, 60)} here` } };
  };
}
