// How much of each subscription's week was used, and when that was heard: the numbers of the last four weeks, for how fast they
// go (web/workspace/agent-chat/week-rate.ts). pool.ts has only the latest. One small state file (week-usage.json),
// numbers and the sign-ins' ids only, beside the pool's.
//   - A number is noted when it's another one, with when the one before was last heard. The same again only says that it
//     still holds (`at`), which is written once it's SAVE_MS later than what's written.
//   - Another account signed in under the same id begins anew; what the one before used still counts as used here.
//   - `since`: from when on this host has noted them; without it nothing says how long nothing was used.
import type { Sample } from "../../../web/workspace/agent-chat/week-rate.ts";
import { readState, type StateFormat, writeState } from "../state-file.ts";
import type { Member } from "../pool.ts";

/** how far back the numbers go that can be asked for */
export const WEEK_DAYS = 28;
const DAY = 86_400_000, KEEP_MS = (WEEK_DAYS + 1) * DAY, SAVE_MS = 5 * 60_000;
/** `sub`: agent/id. of: whose it is (Member.whose); mark: the same, as its program says it only when it's asked for its limits (Codex). samples: [t, used, resets], times in ms, the oldest first */
type Kept = { sub: string; of?: string; mark?: string; gone?: true; at: number; samples: [number, number, number][] };
type Book = { since: number; subs: Kept[] };
const isTime = (x: unknown) => Number.isSafeInteger(x) && (x as number) > 0;
export const WEEK_USAGE: StateFormat<Book> = {
  name: "week usage",
  version: 1,
  initial: () => ({ since: 0, subs: [] }),
  check(d: any) {
    if (!d || !Number.isSafeInteger(d.since) || !Array.isArray(d.subs) || !d.subs.every((s: any) => s && typeof s.sub === "string" && [s.of, s.mark].every((x) => x === undefined || typeof x === "string") && (s.gone === undefined || s.gone === true) && isTime(s.at) && Array.isArray(s.samples)
      && s.samples.every((x: any) => Array.isArray(x) && x.length === 3 && isTime(x[0]) && typeof x[1] === "number" && x[1] >= 0 && x[1] <= 1 && isTime(x[2])))) throw new Error("subs: a list of {sub, of?, mark?, gone?, at, samples: [[t, used, resets], …]}");
    return d;
  },
};

export class WeekBook {
  private book: Book;
  private keeps = true;
  /** `at` of each as it's in the file */
  private written = new WeakMap<Kept, number>();
  constructor(private file: string, private log: (s: string) => void = () => {}, now = Date.now()) {
    // (one that can't be read, or is a newer host's, is left as it is: counted from now on, and not kept)
    try { this.book = readState(file, WEEK_USAGE); } catch (e) { this.keeps = false; this.book = WEEK_USAGE.initial(); log(`how the weekly limits were used couldn't be read, and isn't kept: ${(e as Error).message}`); }
    if (!this.book.since) this.book.since = now;
    this.saved();
  }
  get since() { return this.book.since; }
  /** What's known of this sign-in now; `heard`: its week was said just now. */
  note(sub: string, m: Member | undefined, heard: boolean, now = Date.now()) {
    const w = m?.seven_day, of = m?.whose;
    let k = this.book.subs.find((s) => s.sub === sub && !s.gone), news = false;
    if (k && k.of !== undefined && of !== undefined && k.of !== of) { this.left(sub); k = undefined; }
    if (!w) return;
    const used = Math.min(1, Math.max(0, w.utilization)), resets = w.resets_at * 1000, at = heard ? now : Math.min(now, m.seen ?? now);
    if (!isTime(at) || !isTime(resets) || !Number.isFinite(used)) return;
    if (!k) { k = { sub, at, samples: [] }; this.book.subs.push(k); news = true; }
    if (of !== undefined && k.of !== of) { k.of = of; news = true; }
    const last = k.samples.at(-1);
    if (!last || last[1] !== used || last[2] !== resets) { if (last && k.at > last[0] && k.at < at) k.samples.push([k.at, last[1], last[2]]); k.samples.push([last ? Math.max(at, last[0]) : at, used, resets]); news = true; }
    if (heard || !last) k.at = Math.max(k.at, at);
    if (news || k.at - (this.written.get(k) ?? 0) >= SAVE_MS) this.save(now);
  }
  /** Its program says whose it is. True: another's than before, which is gone. */
  marked(sub: string, mark: string): boolean {
    const k = this.book.subs.find((s) => s.sub === sub && !s.gone);
    if (k?.mark !== undefined && k.mark !== mark) { this.left(sub); return true; }
    if (k && k.mark !== mark) { k.mark = mark; this.save(); }
    return false;
  }
  /** Signed out, removed, or another's now. */
  left(sub: string) {
    const k = this.book.subs.find((s) => s.sub === sub && !s.gone);
    if (k) { k.gone = true; this.save(); }
  }
  private saved() { for (const s of this.book.subs) this.written.set(s, s.at); }
  private save(now = Date.now()) {
    const from = now - KEEP_MS;
    for (const s of this.book.subs) { const i = s.samples.findLastIndex((x) => x[0] <= from); if (i > 0) s.samples.splice(0, i); }
    this.book.subs = this.book.subs.filter((s) => !s.gone || s.at > from);
    this.saved();
    if (this.keeps) try { writeState(this.file, WEEK_USAGE, this.book); } catch (e) { this.log(`how the weekly limits are used couldn't be saved: ${(e as Error).message}`); }
  }
  /** What a day's rate needs of one: the numbers of the last day (or `days`), the one before those, and that the last still held when it
   *  was heard again. */
  private lately(s: Kept, now: number, days: number): [number, number, number][] {
    const i = s.samples.findLastIndex((x) => x[0] <= now - days * DAY), l = s.samples.slice(Math.max(0, i)), last = l.at(-1);
    return last && s.at > last[0] ? [...l, [s.at, last[1], last[2]]] : l;
  }
  /** (a name the program only has for all of them, "?ChatGPT" say, tells no two apart) */
  private whose = (s: Kept) => s.mark ?? (s.of && !s.of.startsWith("?") ? s.of : undefined);
  /** A sign-in that's here: whose it is, when its week was last heard, and its numbers. */
  of(sub: string, now = Date.now(), days = 1) { const k = this.book.subs.find((s) => s.sub === sub && !s.gone); return k && { of: this.whose(k), at: k.at, samples: this.lately(k, now, days) }; }
  /** Those that are gone, and used something in the last day, or `days`, perhaps. */
  gone(now = Date.now(), days = 1) { return this.book.subs.filter((s) => s.gone && s.at > now - days * DAY).map((s) => ({ sub: s.sub, of: this.whose(s), samples: this.lately(s, now, days) })); }
}
export const sampleOf = ([t, used, resets]: [number, number, number]): Sample => ({ t, used, resets });
