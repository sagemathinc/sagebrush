// A file or folder renamed or moved: what else in this browser has its name, and takes a while to follow (the kept copies
// of the hosts' chats, the notebooks' TimeTravel). A page may be loaded again, or closed, before that's done. So the move is
// noted first, and the note goes when all of it is done; the next page that starts finishes what is still noted.
import { FILES_MOVED, tabOwner } from "../workspace/hostlink/sign-out";

export type At = { place: string; path: string };
/** hosts' chats kept here (page/host-agents.ts); histories (notebook-chrome.ts) */
type Part = "chats" | "histories";
/** `of`: the account that moved it (null: nobody was signed in; not there: noted before this was) */
type Note = { id: string; at: number; from: At; to: At; left: Part[]; of?: string | null };
const NOTES_MAX = 50, ALONE_MS = 60_000;

const at = (x: any): x is At => typeof x?.place === "string" && typeof x.path === "string";
function read(): Note[] {
  try { const v = JSON.parse(localStorage.getItem(FILES_MOVED) ?? "[]"); return Array.isArray(v) ? v.filter((n) => typeof n?.id === "string" && at(n.from) && at(n.to) && Array.isArray(n.left)) : []; } catch { return []; }
}
function write(l: Note[]) { try { if (l.length) localStorage.setItem(FILES_MOVED, JSON.stringify(l.slice(-NOTES_MAX))); else localStorage.removeItem(FILES_MOVED); } catch {} }
const done = (id: string, part: Part) => write(read().flatMap((n) => { const left = n.id === id ? n.left.filter((p) => p !== part) : n.left; return left.length ? [{ ...n, left }] : []; }));
/** While `f` goes on no other page takes it up (its lock goes with the page). */
const alone = <T>(id: string, f: () => Promise<T>): Promise<T> => (navigator.locks ? navigator.locks.request(`sb-moved:${id}`, f) as Promise<T> : f());

/** A move, and the work each part of it is, begun already: noted till that's over. */
export function noted(from: At, to: At, work: () => Partial<Record<Part, Promise<unknown>>>): void {
  const id = crypto.randomUUID();
  write([...read(), { id, at: Date.now(), from, to, left: ["chats", "histories"], of: tabOwner() }]);
  const parts = work();
  for (const p of ["chats", "histories"] as const) if (!parts[p]) done(id, p);
  void alone(id, () => Promise.all(Object.entries(parts).map(([p, w]) => w.catch(() => {}).then(() => done(id, p as Part)))));
}
/** What the pages before left of `part`, finished by `f`, in the order the files were moved. (Without locks, a move of the
 *  last minute may be another page's that is at it.) */
export async function finish(part: Part, f: (from: At, to: At, at: number, of?: string | null) => Promise<unknown>): Promise<void> {
  const mine = (n: Note) => n.left.includes(part);
  for (const n of read().filter(mine)) {
    if (!navigator.locks && Date.now() - n.at < ALONE_MS) continue;
    await alone(n.id, async () => { if (read().some((x) => x.id === n.id && mine(x))) { await f(n.from, n.to, n.at, n.of).catch((e) => console.warn("moved:", e)); done(n.id, part); } }).catch(() => {});
  }
}
