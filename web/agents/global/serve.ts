// The page's own memory and board, answered as a host answers its verbs (host/src/verbs/), so that their windows show
// it as one more place, "Every computer". Called by what the person presses in the page, and nothing else.
import type { Board } from "./board";
import type { Reply } from "../../../host/src/global/carry";
import type { Notes } from "./notes";

const PAGE = 500;
export function openServe(notes: Notes, board?: Board) {
  const done = (r: any): Reply => { if (!r.ok) return { error: { code: -32602, message: r.why } }; const { ok: _ok, ...result } = r; return { result }; };
  async function answer(method: string, p: any): Promise<Reply> {
    switch (method) {
      case "memory.list": {
        const l = [...notes.all().values()].filter((n) => p.archived === true || !n.archived).sort((a, b) => (a.id < b.id ? -1 : 1)), from = p.after ? l.findIndex((n) => n.id > p.after) : 0;
        const rest = from < 0 ? [] : l.slice(from), max = Math.min(p.max ?? PAGE, PAGE);
        return { result: { notes: rest.slice(0, max).map((n) => ({ ...n, place: notes.place(n.id)?.[0] })), more: rest.length > max } };
      }
      case "memory.search": return { result: { notes: String(p.query ?? "").trim() ? notes.search(String(p.query), new Set(["global"]), { limit: Math.min(p.max ?? 20, 100), replaced: false }).filter((x) => x.s > 0).map((x) => x.n) : [] } };
      case "memory.write": return done(await notes.write(p, "person"));
      case "memory.edit": return done(await notes.edit(p));
      case "memory.change": return done(await notes.change(p));
      case "memory.import": return Array.isArray(p.notes) ? { result: await notes.importNotes(p.notes, { confirmed: p.confirmed === true, ...(typeof p.entry === "string" ? { entry: p.entry } : {}) }) } : { error: { code: -32602, message: "notes is a list" } };
      case "memory.confirm": return Array.isArray(p.notes) ? { result: await notes.confirmAll(p.notes) } : { error: { code: -32602, message: "notes is a list" } };
      case "memory.changes": { const l = notes.changes(), max = p.max ?? 200; return { result: { entries: l.slice(-max), more: l.length > max } }; }
      case "memory.undo": return done(await notes.undo(p.entry));
      case "messages.list": return { result: { agents: [] } };
    }
    const r = await board?.call(method, p);
    if (r) return r;
    return { error: { code: -32601, message: `no ${String(method).slice(0, 60)} here` } };
  }
  // (what can't be kept, the storage full or the person signed out, is an answer too, as from a host)
  return async (method: string, p: any = {}): Promise<Reply> => { try { return await answer(method, p); } catch (e) { return { error: { code: -32603, message: `it couldn't be done in this browser: ${(e as Error)?.message ?? e}` } }; } };
}
