// Files moved or copied to another volume whose earlier versions couldn't go along then (tt-carry.ts: an older host, a drive
// that is locked, no answer in time): noted in this browser, and tried again while both volumes can be reached, until they are
// all there, once. A note ends too when the file is gone from its new place. It holds names, never a file's text; the versions
// themselves are where they were.
import { again, type Left, type Side } from "./tt-carry";
import type { Notes } from "./tt-notes";
import { NotNow } from "./tt-store";

type At = { place: string; path: string };
/** What is noted of one, by where the file is now ("place\npath"). */
export type Waits = { from: string; left: Omit<Left, "to"> };
export const AGAIN = { everyMs: 60_000, /** files noted at most */ most: 5000 };
const nameOf = (a: At) => `${a.place}\n${a.path}`;
const atOf = (name: string): At => { const i = name.indexOf("\n"); return { place: name.slice(0, i), path: name.slice(i + 1) }; };

export class Again {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<void> | null = null;
  private stopped = false;
  /** what failed for good in this page's life (a history that is damaged, say) */
  private readonly failed = new Set<string>();
  /** `account`: whose these are; `side`: a volume, while it's here. */
  constructor(private readonly o: { notes: Notes; account: string; side(place: string): Side | null }) {}
  stop() { this.stopped = true; clearTimeout(this.timer); }

  private all() { return this.o.notes.all<Waits>("again", this.o.account); }
  /** These are to go along later. How many were noted. */
  async keep(from: string, to: string, l: Left[]): Promise<number> {
    let room = AGAIN.most - (await this.all()).size, n = 0;
    for (const { to: path, ...left } of l) if (room-- > 0) { await this.o.notes.put("again", this.o.account, nameOf({ place: to, path }), { from, left }); n++; }
    if (n) this.later();
    return n;
  }
  /** A file or folder has another place or name now. */
  async moved(from: At, to: At): Promise<void> {
    for (const [name, x] of await this.all()) {
      const a = atOf(name);
      if (a.place !== from.place || !(a.path === from.path || a.path.startsWith(from.path + "/"))) continue;
      await this.o.notes.put("again", this.o.account, nameOf({ place: to.place, path: to.path + a.path.slice(from.path.length) }), x);
      await this.o.notes.drop("again", this.o.account, name);
    }
  }
  private later() { clearTimeout(this.timer); if (!this.stopped) this.timer = setTimeout(() => void this.go(), AGAIN.everyMs); }
  /** What can go along now does (one tab at a time). */
  go(): Promise<void> {
    const round = () => this.round().catch((e) => console.warn("history:", e));
    return (this.running ??= (navigator.locks ? navigator.locks.request(`sagebrush-tt-again ${this.o.account}`, { ifAvailable: true }, (l) => (l ? round() : undefined)) : round()).then(async () => { if ((await this.all()).size) this.later(); }).catch((e) => console.warn("history:", e)).finally(() => { this.running = null; }));
  }
  private async round() {
    const off = new Set<string>();
    for (const [name, { from, left }] of await this.all()) {
      const at = atOf(name), both = `${from}\n${at.place}`;
      if (this.stopped) return;
      if (off.has(both) || this.failed.has(name)) continue;
      const a = this.o.side(from), b = this.o.side(at.place);
      if (!a || !b) continue;
      try { if ((await b.there?.(at.path)) === false || (await again(a, b, { ...left, to: at.path }))) await this.o.notes.drop("again", this.o.account, name); }
      catch (e) { if (e instanceof NotNow) off.add(both); else { console.warn("history:", e); this.failed.add(name); } }
    }
  }
}
