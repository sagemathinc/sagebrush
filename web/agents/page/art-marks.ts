// Which files of a chat the person pinned or archived in its list (art-list.ts). A mark only: the file itself is as it was.
// Kept in this browser, in the form their browsers tell each other (../../workspace/hostlink/read-marks.ts).
import type { Artifact, Thread } from "../../workspace/agent-chat/events";
import { artKey, join, mark, marksOk, none, type ReadMarks } from "../../workspace/hostlink/read-marks";
import { ART_MARKS } from "../../workspace/hostlink/sign-out";

/** each chat's as this tab last had them, and as they are written */
const had = new Map<string, { raw: string; m: ReadMarks }>();
function marksOf(chat: string): ReadMarks {
  let raw: string | null = null;
  try { raw = localStorage.getItem(ART_MARKS + chat); } catch {}
  // (none: forgotten, at a sign-out or with its host)
  if (raw === null) { had.delete(chat); return none(); }
  const was = had.get(chat);
  if (was?.raw === raw) return was.m;
  let m: unknown = null;
  try { m = JSON.parse(raw); } catch {}
  const now = marksOk(m) ? m : none();
  had.set(chat, { raw, m: was ? join(now, was.m) : now });
  return had.get(chat)!.m;
}
/** false: this browser has no room to keep it */
function keep(chat: string, m: ReadMarks): boolean {
  const raw = JSON.stringify(m);
  try { localStorage.setItem(ART_MARKS + chat, raw); had.set(chat, { raw, m }); return true; } catch { return false; }
}
// (two tabs that wrote at the same moment: each hears of the other's, and one that finds its own missing there writes both. What
//  is joined twice stays the same, so that ends)
addEventListener("storage", (e) => {
  if (!e.key?.startsWith(ART_MARKS)) return;
  const chat = e.key.slice(ART_MARKS.length);
  if (!had.has(chat)) return;
  const m = marksOf(chat);
  if (had.has(chat) && JSON.stringify(m) !== had.get(chat)!.raw) keep(chat, m);
});
const keys = new Map<string, string>();
const keyOf = (id: string) => { let k = keys.get(id); if (!k) keys.set(id, (k = artKey(id))); return k; };

export type Mark = { pinned: boolean; archived: boolean; /** written again since it was archived */ changed: boolean };
export function markOf(chat: string, a: Artifact): Mark {
  const m = marksOf(chat);
  if (!m.pins.length && !m.put.length) return { pinned: false, archived: false, changed: false };
  const k = keyOf(a.id), put = m.put.find((x) => x[0] === k)?.[2] ?? -1;
  return { pinned: m.pins.find((x) => x[0] === k)?.[2] === 1, archived: put >= 0, changed: put >= 0 && (a.seq ?? 0) > put };
}
const set = (chat: string, f: (m: ReadMarks) => ReadMarks): boolean => keep(chat, f(marksOf(chat)));
export const pin = (chat: string, a: Artifact, on: boolean) => set(chat, (m) => mark(m, "pins", keyOf(a.id), on ? 1 : 0));
export const archive = (chat: string, l: Artifact[], on: boolean) => set(chat, (m) => l.reduce((x, a) => join(x, mark(x, "put", keyOf(a.id), on ? a.seq ?? 0 : -1)), m));
/** How many the header counts: those not archived. */
export const listedCount = (t: Thread) => t.artifacts.filter((a) => !markOf(t.id, a).archived).length;
