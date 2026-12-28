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
/** The parts this page knows to be done. What another tab has written reaches the storage here a moment later, and one done again
 *  after a later move would undo that: so it's told by a lock too, which every tab sees at once, till the storage has it. */
const over = new Set<string>();
const undone = (n: Note): Note[] => { const left = n.left.filter((p) => !over.has(`${n.id} ${p}`)); return left.length ? [{ ...n, left }] : []; };
function read(): Note[] {
  try { const v = JSON.parse(localStorage.getItem(FILES_MOVED) ?? "[]"); return Array.isArray(v) ? v.filter((n) => typeof n?.id === "string" && at(n.from) && at(n.to) && Array.isArray(n.left)).flatMap(undone) : []; } catch { return []; }
}
function write(l: Note[]) { try { if (l.length) localStorage.setItem(FILES_MOVED, JSON.stringify(l.slice(-NOTES_MAX))); else localStorage.removeItem(FILES_MOVED); } catch {} }
async function done(id: string, part: Part) {
  const name = `${id} ${part}`;
  over.add(name); write(read());
  if (navigator.locks) await new Promise<void>((told) => void navigator.locks.request(DONE + name, { ifAvailable: true }, () => { told(); return new Promise((r) => setTimeout(r, 5000)); }).catch(() => told()));
}
const DONE = "sb-moved-done:";
const doneElsewhere = async (id: string, part: Part) => !!(await navigator.locks?.query())?.held?.some((l) => l.name === `${DONE}${id} ${part}`);
/** While `f` goes on no other page takes it up (its lock goes with the page). */
const alone = <T>(id: string, f: () => Promise<T>): Promise<T> => (navigator.locks ? navigator.locks.request(`sb-moved:${id}`, f) as Promise<T> : f());

/** this page's own moves */
const own = new Set<string>();
/** A move, and the work each part of it is, which is begun: noted till that's over. (The work first, in the same breath: what
 *  it finds noted, it comes after.) */
export function noted(from: At, to: At, work: () => Partial<Record<Part, Promise<unknown>>>): void {
  const id = crypto.randomUUID(), at = Date.now(), parts = work(), left = (["chats", "histories"] as const).filter((p) => parts[p]);
  if (!left.length) return;
  own.add(id);
  write([...read(), { id, at, from, to, left, of: tabOwner() }]);
  void alone(id, () => Promise.all(Object.entries(parts).map(([p, w]) => w.catch(() => {}).then(() => done(id, p as Part)))));
}
/** The moves of other pages of which `part` isn't done, as noted now. */
export const others = (part: Part): string[] => read().flatMap((n) => (n.left.includes(part) && !own.has(n.id) ? [n.id] : []));
/** What the pages before left of `part`, finished by `f`, in the order the files were moved (`only`: of these moves); one that
 *  another page is at is waited for. (Without locks, a move of the last minute may be another page's that is at it.) */
export async function finish(part: Part, f: (from: At, to: At, at: number, of?: string | null) => Promise<unknown>, only?: string[]): Promise<void> {
  const mine = (n: Note) => n.left.includes(part) && (!only || only.includes(n.id));
  for (const n of read().filter(mine)) {
    if (!navigator.locks && Date.now() - n.at < ALONE_MS) continue;
    await alone(n.id, async () => {
      if (!read().some((x) => x.id === n.id && mine(x))) return;
      if (!(await doneElsewhere(n.id, part))) await f(n.from, n.to, n.at, n.of).catch((e) => console.warn("moved:", e));
      await done(n.id, part);
    }).catch(() => {});
  }
}
