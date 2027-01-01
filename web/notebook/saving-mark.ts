// What a notebook's Python changed in this browser's files and isn't confirmed as saved, written down before the saving
// begins (page-kernel.ts, Shared). A path goes from the note only when that very change was saved. So a page that ends
// before, by a reload, a tab closed or ended by the system, leaves it, and the notebook says at its next opening what may
// be missing. Nothing is concluded from the files themselves. A cell is in the note at once, its later files a moment after
// (EVERY): a page that is ended without a word may leave out a file that the cell had only just written, or name one that
// was just saved. Hence "may not be saved", and the cell to run again.
//
// One note for each notebook and opening of it, its cells apart, in localStorage, which is written at once; with the account
// whose files they are, to be said to no other, and the workspace they are in: a note of one that is gone goes too. A page holds a lock on its id as long as it is there, so a note is looked at
// only once the page that writes it is gone. Where nothing can be written (the storage is full or shut off) the tab's own
// storage takes it, or a note without names; else there is none, and the page still asks before it goes.

const PREFIX = "sagebrush-files-saving:", LOCK = "sb-files-saving-";
/** How often the note is brought up to date at most, in ms, and in a page that isn't in view; and how many paths of a cell it names. */
const EVERY = 50, HIDDEN = 5, NAMES = 1000;

type Change = { at: number; changes: { path: string; data: Uint8Array | null }[]; rename?: { from: string; to: string; dirs: string[] }; folder?: { path: string; present: boolean } };
/** What Python did at a path: a file written, a folder made, or what was there deleted. */
type What = "file" | "folder" | "gone";
type Row = { what: What; at: number; cell: string | null; /** still to be saved */ waits: boolean; t: number };
/** Of a cell (null: not known which), the paths it names, and how many more there are. */
type OfCell = [cell: string | null, paths: [string, What][], more: number];
type Note = Whose & { at: number; cells: OfCell[] };
/** Whose files: the account's they are (""; nobody's yet), and the workspace's id. */
export type Whose = { of: string; workspace: string };
/** What may not be saved of a cell, by the notes of pages that are gone: those at `keys`. */
export type Missed = { cell: string | null; paths: Map<string, What>; more: number; keys: string[] };

const page = Array.from(crypto.getRandomValues(new Uint32Array(3)), (x) => x.toString(36)).join("");
const locks = globalThis.navigator?.locks;
/** The notes this page still writes. */
const writing = new Set<string>();
let count = 0;
const stores = () => ["localStorage", "sessionStorage"].flatMap((k) => { try { const s = (globalThis as any)[k]; return s ? [s as Storage] : []; } catch { return []; } });

export class SavingNote {
  private readonly rows = new Map<string, Row>();
  private readonly key: string;
  private whose: Whose = { of: "", workspace: "" };
  private waiting = 0;
  /** The cells it names now. */
  private cells = new Set<string | null>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private there = false;
  /** When it was last written. */
  private at = 0;
  private last = 0;
  private asked = false;
  private ended = false;
  private channel: MessageChannel | null = null;
  /** What was saved of this notebook's since it was opened, and when Python did that. */
  readonly saved = new Map<string, number>();
  constructor(ref: string, private readonly whoseNow: () => Whose) {
    this.key = `${PREFIX}${ref}:${page}.${++count}`;
    if (count === 1) locks?.request(LOCK + page, () => new Promise(() => {})).catch(() => {});
  }
  /** A change is to be saved: called before any of it is. */
  wait(q: Change, cell: string | null) {
    this.listen();
    if (!this.rows.size) this.whose = this.whoseNow();
    const t = Date.now(), put = (path: string, what: What) => {
      if (!this.rows.get(path)?.waits) this.waiting++;
      this.rows.delete(path);
      this.rows.set(path, { what, at: q.at, cell, waits: true, t });
    };
    if (q.rename) { put(q.rename.from, "gone"); for (const d of q.rename.dirs) put(q.rename.to + d, "folder"); }
    for (const c of q.changes) put(c.path, c.data ? "file" : "gone");
    if (q.folder) put(q.folder.path, q.folder.present ? "folder" : "gone");
    if (this.cells.has(cell)) this.soon(); else this.write();
  }
  /** It was tried. `saved`: that very change was made; else, whatever the reason (its Python stopped meanwhile, or may not
   *  change files there any more), it stays noted until its path is saved. */
  done(q: Change, saved: boolean) {
    for (const p of [...q.changes.map((c) => c.path), ...(q.rename ? [q.rename.from, ...q.rename.dirs.map((d) => q.rename!.to + d)] : []), ...(q.folder ? [q.folder.path] : [])]) {
      const r = this.rows.get(p);
      // (a later change of it waits still)
      if (r?.at !== q.at || !r.waits) continue;
      r.waits = false;
      this.waiting--;
      if (saved) { this.saved.set(p, r.t); this.rows.delete(p); }
    }
    this.soon();
    if (this.ended) this.end();
  }
  /** Its notebook is closed: nothing is kept for it here once what waits is saved. */
  end() {
    this.ended = true;
    if (this.waiting || !this.channel) return;
    this.write();
    this.channel.port1.close();
    this.channel = null;
    globalThis.removeEventListener?.("pagehide", this.flush);
    globalThis.document?.removeEventListener("visibilitychange", this.flush);
    writing.delete(this.key);
  }
  private readonly flush = () => { if (this.timer !== undefined || this.asked) this.write(); };
  private listen() {
    if (this.channel) return;
    this.channel = new MessageChannel();
    this.channel.port1.onmessage = () => { if (!this.asked) return; this.asked = false; this.soon(); };
    globalThis.addEventListener?.("pagehide", this.flush);
    globalThis.document?.addEventListener("visibilitychange", this.flush);
    writing.add(this.key);
  }
  private soon() {
    if (!this.there || !this.rows.size) return this.write();
    if (!globalThis.document?.hidden) { this.timer ??= setTimeout(() => this.write(), EVERY); return; }
    // (the timers of a page that isn't in view are held back, for a second and more: not waited for there)
    if (performance.now() - this.last >= HIDDEN) return this.write();
    if (!this.asked) { this.asked = true; this.channel?.port2.postMessage(0); }
  }
  private write() {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.asked = false;
    this.last = performance.now();
    const all = stores();
    this.cells = new Set();
    // (taken away since, with this browser's copies of the files (forgetFilesOf, in any tab): what it named isn't again)
    if (this.there && !all.some((s) => { try { return s.getItem(this.key) !== null; } catch { return true; } })) {
      for (const [p, r] of this.rows) if (r.t <= this.at) { this.rows.delete(p); if (r.waits) this.waiting--; }
      this.there = false;
    }
    if (!this.rows.size) { if (this.there) for (const s of all) try { s.removeItem(this.key); } catch {} this.there = false; return; }
    const cells = new Map<string | null, OfCell>();
    for (const [p, r] of this.rows) {
      const c = cells.get(r.cell) ?? cells.set(r.cell, [r.cell, [], 0]).get(r.cell)!;
      if (c[1].length < NAMES) c[1].push([p, r.what]); else c[2]++;
    }
    this.cells = new Set(cells.keys());
    const note: Note = { ...this.whose, at: (this.at = Date.now()), cells: [...cells.values()] };
    const put = (s: Storage | undefined, n: Note) => { try { s!.setItem(this.key, JSON.stringify(n)); return true; } catch { return false; } };
    this.there = put(all[0], note) || put(all[1], note) || put(all[0], { ...note, cells: note.cells.map(([c, paths, more]) => [c, [], paths.length + more]) });
  }
}

const gone = async (key: string) => {
  const id = key.slice(key.lastIndexOf(":") + 1).split(".")[0];
  return id === page ? !writing.has(key) : !locks || (await locks.request(LOCK + id, { ifAvailable: true }, (l) => l !== null).catch(() => false));
};
const noteAt = (s: Storage, key: string): Note | null => { try { const n = JSON.parse(s.getItem(key)!); return Array.isArray(n?.cells) ? n : null; } catch { return null; } };
const keysOf = (s: Storage) => Object.keys(s).filter((k) => k.startsWith(PREFIX));
/** The note at `key` with these cells, or gone with none. */
function keep(s: Storage, key: string, note: Note, cells: OfCell[]) {
  const left = cells.filter(([, paths, more]) => paths.length || more);
  try { if (left.length) s.setItem(key, JSON.stringify({ ...note, cells: left })); else s.removeItem(key); } catch {}
}
/**
 * What may not be saved of notebook `ref`, of the files that are `here`, by the notes of pages that are gone: a cell at a time. `saved`:
 * what this page has saved of it, and when Python did that; a path saved since a note was written goes from it. All else
 * stays until `forget`. Another account's are left as they are, for that one; those
 * of a workspace that isn't here any more go.
 */
export async function missed(ref: string, here: Whose, saved: ReadonlyMap<string, number> = new Map()): Promise<Missed[]> {
  const cells = new Map<string | null, Missed>(), notes: { key: string; note: Note }[] = [];
  for (const s of stores()) for (const key of keysOf(s)) {
    const n = noteAt(s, key), old = n?.workspace !== here.workspace;
    // (files that were nobody's are those of the account this browser's files have become)
    if (!old && (key.slice(PREFIX.length, key.lastIndexOf(":")) !== ref || (n!.of && n!.of !== here.of)) || !(await gone(key))) continue;
    if (old) { try { s.removeItem(key); } catch {} continue; }
    // (read now: its page may have brought it up to date as it went)
    const note = noteAt(s, key);
    if (!note) continue;
    const still = note.cells.map(([c, paths, more]): OfCell => [c, paths.filter(([p]) => !(saved.get(p)! > note.at)), more]);
    if (still.some((c, i) => c[1].length < note.cells[i][1].length)) keep(s, key, note, still);
    notes.push({ key, note: { ...note, cells: still } });
  }
  for (const { key, note } of notes.sort((a, b) => a.note.at - b.note.at)) for (const [cell, paths, more] of note.cells) {
    if (!paths.length && !more) continue;
    const m = cells.get(cell) ?? cells.set(cell, { cell, paths: new Map(), more: 0, keys: [] }).get(cell)!;
    for (const [p, what] of paths) m.paths.set(p, what);
    m.more += more;
    m.keys.push(key);
  }
  return [...cells.values()];
}
/** The person has read this: not said again. Only what was said goes, of that cell, in those notes. */
export function forget(m: Missed) {
  for (const s of stores()) for (const key of m.keys) { const note = noteAt(s, key); if (note) keep(s, key, note, note.cells.filter(([c]) => c !== m.cell)); }
}
/** This browser's copies of an account's files are deleted: so are the notes of them, and of what was nobody's in that
 *  workspace, which is the account's. */
export function forgetFilesOf(whose: Whose) {
  for (const s of stores()) for (const key of keysOf(s)) {
    const n = noteAt(s, key);
    if (n && (n.of === whose.of || (!n.of && n.workspace === whose.workspace))) try { s.removeItem(key); } catch {}
  }
}
const num = (n: number) => n.toLocaleString("en-US");
/** At most four names of `all`, and how many more, `more` of them unnamed. */
const list = (all: string[], more = 0) => { const k = all.length + more > 4 ? 3 : 4, rest = all.length + more - Math.min(k, all.length); return all.slice(0, k).join(", ") + (rest ? ` and ${num(rest)} more` : ""); };
/** That, said. `here`: under its cell. */
export function linesOf(m: Missed, here = true): string[] {
  const of = (what: What) => [...m.paths].filter(([, w]) => w === what).map(([p]) => p), lines: string[] = [];
  // (a folder whose files are said is said by them; one that is deleted, by itself and not also by what was in it)
  const files = of("file"), made = of("folder").filter((d, _, all) => !files.some((p) => p.startsWith(d + "/")) && !all.some((x) => x.startsWith(d + "/")));
  const gone = of("gone").filter((p, _, all) => !all.some((d) => p.startsWith(d + "/")));
  const again = (n: number, how: string) => `Run ${here ? "the cell" : `what ${how === "write" ? "wrote" : "made"} ${n === 1 ? "it" : "them"}`} again to ${how} ${n === 1 ? "it" : "them"} again.`;
  const say = (names: string[], more: number, what: string, how: string) => { const n = names.length + more; if (n) lines.push(`${num(n)} ${what}${n === 1 ? "" : "s"} that Python ${how === "write" ? "wrote" : "made"} may not be saved here${names.length ? `: ${list(names, more)}` : ""}. ${again(n, how)}`); };
  say(files, m.more, "file", "write");
  say(made, 0, "folder", "make");
  if (gone.length) lines.push(`${list(gone)} may still be here, though Python deleted ${gone.length === 1 ? "it" : "them"}.`);
  return lines;
}
