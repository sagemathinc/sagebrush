// The folders that were closed on this computer (away-asks.ts askClose): where each was, when, by whom and why, and the notes that agents
// keep on folders (folder_keep). It's this record that says a folder is closed, never the small text at its place (away-place.ts).
//   - What opens a stored copy isn't here (away-run.ts has it, and the person's account).
//   - A copy that no browser could open is trouble: while there's any, nothing more is closed. It ends when a browser proves that it opens it,
//     or when the person takes the folder off this list: its line is moved aside with the time, never wiped.
import { dirname, join } from "node:path";
import { under } from "../files/place.ts";
import { openFolder, readState, writeState, type StateFormat } from "../state-file.ts";
import type { AwayCalls, AwayUnopened } from "./away.ts";
import type { KeepNote } from "./close-question.ts";

export type Trouble = { since: number; last: number; why: "password" | "gone" | "list" | "piece" };
export type Closed = {
  /** its id in the cloud */ folder: string; /** where it was, its real path */ path: string; /** the run that put it there */ run: string;
  at: number; by: { conversation: string; name: string }; why: string; files: number; bytes: number;
  cleaned: { path: string; files: number; bytes: number; how: string }[]; trouble?: Trouble;
  /** a folder was seen at its place again, first then: from there on it's one like any other, and only its copy is on this list */ open?: number;
};
type Note = { path: string; chat: string; who: string; note: string; at: number; until?: number };
type Book = { closed: Closed[]; /** taken off the list by the person */ aside: (Closed & { asideAt: number })[]; notes: Note[] };
/** keepMs: how long a folder may be kept open by one word */
export const CLOSED_LIMITS = { aside: 200, notes: 500, note: 200, keepMs: 7 * 86_400_000, name: 80 };

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x), num = (x: unknown) => Number.isFinite(x), text = (x: unknown) => typeof x === "string";
const isClosed = (c: unknown) => isObj(c) && text(c.folder) && text(c.path) && text(c.run) && num(c.at) && isObj(c.by) && text(c.by.conversation) && text(c.by.name) && text(c.why) && num(c.files) && num(c.bytes) && Array.isArray(c.cleaned) && (c.trouble === undefined || isObj(c.trouble));
export const CLOSED: StateFormat<Book> = {
  name: "closed folders", version: 1, initial: () => ({ closed: [], aside: [], notes: [] }),
  check(d) {
    const b = d as Book;
    if (!isObj(d) || ![b.closed, b.aside].every((l) => Array.isArray(l) && l.every(isClosed)) || !Array.isArray(b.notes) || !b.notes.every((n) => isObj(n) && text(n.path) && text(n.chat) && text(n.who) && text(n.note) && num(n.at) && (n.until === undefined || num(n.until)))) throw new Error("not a list of closed folders");
    return b;
  },
};

export type ClosedFolders = ReturnType<typeof openClosed>;
export function openClosed(o: { dir: string; /** whether that conversation's agent is still at work here (not archived, not gone) */ here?(chat: string): boolean; changed?(): void; log?: (s: string) => void; now?: () => number }) {
  const now = o.now ?? Date.now, file = join(o.dir, "closed.json");
  openFolder(o.dir, o.log ?? (() => {}));
  let b = readState(file, CLOSED);
  /** written, then so */
  const set = (c: Partial<Book>) => { const next = { ...b, ...c }; writeState(file, CLOSED, next); b = next; try { o.changed?.(); } catch {} };
  const one = (folder: string) => b.closed.find((c) => c.folder === folder);
  const keeps = (n: Note) => n.until !== undefined && n.until > now() && (o.here?.(n.chat) ?? true);
  return {
    list: (): readonly Closed[] => b.closed,
    /** closed: said again after a restart, it's the same line. One that was at that place before is another: its copy is still in the cloud, and stays on the list */
    add(c: Closed) { if (!b.closed.some((x) => x.folder === c.folder)) set({ closed: [...b.closed, c] }); },
    /** it's in its place again */
    opened(folder: string) { if (one(folder)) set({ closed: b.closed.filter((c) => c.folder !== folder) }); },
    /** a folder lies at its place again, brought there by whomever: for good, also when it's gone once more */
    seen(folder: string) { const c = one(folder); if (c && !c.open) set({ closed: b.closed.map((x) => (x === c ? { ...x, open: now() } : x)) }); },
    /** The closed folders that aren't at their places now. Where a folder lies again, whoever brought it, that's noted for good (`open`). `file`:
     *  also where a file lies that isn't our text as we wrote it: the person's changed it, or put another there */
    gone(lies: AwayCalls["awayLies"], fits: (c: Closed) => boolean = () => true, file = false): Closed[] {
      return b.closed.filter((c) => { if (c.open || !fits(c)) return false; const l = lies(c.folder, c.path);
        // (not noted for now, as on a full disk: said, and it's seen again the next time)
        if (l === "folder") try { this.seen(c.folder); } catch (e) { o.log?.(`[folders] that a closed folder lies at its place again couldn't be noted: ${(e as Error).message}`); }
        return l === "closed" || l === "nothing" || (file && l === "other");
      });
    },
    /** the one that was closed last at just this place */
    at: (path: string) => b.closed.filter((c) => c.path === path).at(-1) ?? null,
    /** …and those right in `dir`, by name, for a list of its files */
    inside: (dir: string) => b.closed.filter((c) => dirname(c.path) === dir),
    /** a browser looked, twice, and couldn't open it */
    unopened(folder: string, why: AwayUnopened | Trouble["why"]) {
      const c = one(folder), t = now(); if (!c || !["password", "gone", "list", "piece"].includes(why)) return;
      set({ closed: b.closed.map((x) => (x === c ? { ...x, trouble: { since: x.trouble?.since ?? t, last: t, why: why as Trouble["why"] } } : x)) });
    },
    /** a browser proved that it opens it */
    mended(folder: string) { const c = one(folder); if (c?.trouble) set({ closed: b.closed.map((x) => { if (x !== c) return x; const { trouble: _, ...y } = x; return y; }) }); },
    troubles: () => b.closed.filter((c) => c.trouble).length,
    /** The person takes one off the list: only one that no browser can open. Its copy in the cloud isn't touched. */
    forget(folder: string): boolean {
      const c = one(folder); if (!c?.trouble) return false;
      set({ closed: b.closed.filter((x) => x !== c), aside: [...b.aside, { ...c, asideAt: now() }].slice(-CLOSED_LIMITS.aside) });
      return true;
    },

    // ---- what a folder is for, as an agent said
    note(path: string, by: { chat: string; name: string }, text: string, until?: number) {
      const n: Note = { path, chat: by.chat, who: by.name.slice(0, CLOSED_LIMITS.name), note: text.slice(0, CLOSED_LIMITS.note), at: now(), ...(until === undefined ? {} : { until: Math.min(until, now() + CLOSED_LIMITS.keepMs) }) };
      const l = [...b.notes.filter((x) => x.path !== path || x.chat !== by.chat), n];
      // (the oldest go first, but none that keeps a folder open)
      let over = l.length - CLOSED_LIMITS.notes; set({ notes: l.filter((x) => x === n || keeps(x) || over-- <= 0) });
    },
    /** that agent's word on it is taken back */
    release(path: string, chat: string): boolean { const l = b.notes.filter((x) => x.path !== path || x.chat !== chat); if (l.length === b.notes.length) return false; set({ notes: l }); return true; },
    /** on the folder, or on one in it. `until`: only while it still holds */
    notes: (folder: string): KeepNote[] => b.notes.filter((n) => under(n.path, folder)).map((n) => ({ who: n.who, note: n.note, ...(keeps(n) ? { until: n.until! } : {}) })),
    /** …the same, each with the folder that it's on */
    noted: (folder: string): (KeepNote & { at: string })[] => b.notes.filter((n) => under(n.path, folder)).map((n) => ({ who: n.who, note: n.note, at: n.path, ...(keeps(n) ? { until: n.until! } : {}) })),
    /** who keeps it open now: one in it counts, and one that it's in */
    kept: (folder: string) => b.notes.filter((n) => keeps(n) && (under(n.path, folder) || under(folder, n.path))),
  };
}
