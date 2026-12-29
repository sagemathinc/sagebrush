// What the person opened, in this page's copy (host/src/global/records.ts, kind seen): one record a
// week for each browser, written anew as more is opened there, and another part of it once that's full. The list is of all
// their browsers' records together.
//   - Records never change, so one a visit would fill a copy. What was opened since the last writing is kept in the page
//     (`saw`) till `flush`, and is in the list at once.
//   - Removed, a thing leaves every record here, and a note stays that it was (a hash of its address, and the removal's
//     number; marks.ts, Item): so a browser that was away, whose own record still has it, doesn't bring it back, and takes
//     it out as it writes next. All of it cleared is the same for everything. No clock has a say in it.
//   - A writing is kept whole or not at all; and what was written by two tabs at once, or is still in a record though it was
//     removed, is made one and taken out by whichever browser writes next (`untidy`).
import { ALL, type Device, GONE, highest, type Item, once, removals, seenIn, seenRecords } from "../../../host/src/global/marks";
import { cutLine } from "../../../host/src/memory/read";
import { bytesOf, isSigned, PROJECT_ID, SEEN_ITEMS, SEEN_PARTS } from "../../../host/src/global/records";
import { hashOf, type Copy } from "./copy";
import { shown, type Thing, whyNotKept } from "./marks";

export type Seen = Item & { device: Device; /** it was opened in this browser */ here: boolean; /** …in one that was taken out of the person's */ out: boolean };
/** One record's data stays under this: there is room for its frame and signature under what a record may have (48 KB). */
const FULL = 44 * 1024, TITLE = 120;

/** "2026w53": the week a time is in (ISO 8601's, in UTC: the same in every browser). */
export function weekOf(at: number): string {
  const d = new Date(at), day = (d.getUTCDay() + 6) % 7, thursday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day + 3)), year = thursday.getUTCFullYear();
  return `${year}w${String(1 + Math.floor((thursday.getTime() - Date.UTC(year, 0, 1)) / (7 * 86_400_000))).padStart(2, "0")}`;
}
/** A record's week ("sn-<browser>-2026w53"), and which part of it it is. */
const weekPart = (of: string): [string, number] => { const i = of.lastIndexOf("-"); return [of.slice(0, i), Number(of.slice(i + 1))]; };
/** A number that no person's removals come to. */
const STRANGE = 2 ** 40;
/** As many tabs are named of those whose removals count for nothing. */
const SINCE = 100;
export const keyOf = (to: string) => hashOf(to).slice(0, 32);

export function openHistory(copy: Copy, o: { name: string; now?: () => number }) {
  const now = o.now ?? Date.now, me = { id: hashOf(copy.me).slice(0, 16), name: cutLine(o.name, 80), key: copy.key };
  /** (this tab's, not this browser's: another one may remove something at the same moment, not having heard of this one's) */
  const by = [...crypto.getRandomValues(new Uint8Array(4))].map((x) => x.toString(16).padStart(2, "0")).join("");
  let wait: Item[] = [], l: Seen[] | null = null, high = 0, heard = removals([], keyOf), since = heard, looked = false;
  /** what this tab removed, and the number of it */
  const own = new Map<string, number>();
  copy.onChange(() => { l = null; looked = false; });
  /** (who hears of a change before this does asks for the list then: it isn't the one from before) */
  let rev = -1;
  const list = () => { if (rev !== copy.rev) { rev = copy.rev; l = null; } return l; };
  const look = () => {
    if (looked) return;
    looked = true;
    for (const k of copy.all()) if (k.rec.kind === "seen") { const n = highest((k.rec.data as { items: Item[] }).items); if (k.person || n < STRANGE) high = Math.max(high, n); }
    const recs = seenRecords(copy.all());
    heard = removals(recs.flatMap((r) => r.items), keyOf);
    // (what a browser that's out has removed since counts for nothing here, but may yet come back as the word of one of
    // theirs that hadn't heard: what is opened or removed here now names it too. Only what it removed itself: what it says
    // of another tab known here isn't believed, as that one's own removals would then be taken for known. Of a tab that is
    // only named here, and may be anyone's, no more than what is named)
    const left = (r: { device: Device }) => !!r.device.key && !copy.theirs(r.device.key), theirsOut = new Set<string>(), others = new Set([by]), named = new Map<string, number>();
    for (const r of recs) for (const x of r.items) {
      if (x.by) (left(r) ? theirsOut : others).add(x.by);
      for (const [who, n] of Object.entries(x.h ?? {})) named.set(who, Math.max(named.get(who) ?? 0, n));
    }
    const its = [...copy.all()].flatMap((k) => {
      const d = k.rec.data as { device: Device; items: Item[] };
      return k.rec.kind === "seen" && !k.person && isSigned(k.rec.by) && k.rec.by.key === d.device.key ? d.items : [];
    }).filter((x) => x.kind === GONE && !!x.by && !others.has(x.by) && (x.n ?? 1) < (theirsOut.has(x.by) ? STRANGE : (named.get(x.by) ?? STRANGE - 1) + 1));
    // (one that stands for a removal by one of theirs that isn't known here isn't named: that one takes what is opened now)
    const tabs = new Set(its.map((x) => x.by)), knows = (x: Item) => { const l = heard.known(x.to); return Object.entries(x.h ?? {}).every(([who, n]) => tabs.has(who) || theirsOut.has(who) || (l[who] ?? 0) >= n); };
    since = removals(its.filter(knows).map((x) => ({ ...x, h: undefined })), keyOf);
  };
  /** the highest number of a removal known here: also in what a browser wrote that this one doesn't know, or no longer, as
   *  it may be known elsewhere */
  const top = () => { look(); return high; };
  /** what is known of removals here, with this tab's own, and some of those that count for nothing */
  const withOwn = (to: string, h: Record<string, number>) => {
    const n = Math.max(own.get(ALL) ?? 0, own.get(to) ?? 0);
    if (n > (h[by] ?? 0)) h[by] = n;
    for (const [who, m] of Object.entries(since.known(to, SINCE))) h[who] = Math.max(h[who] ?? 0, m);
    return h;
  };
  const goneIn = (recs: { items: Item[] }[], more: Item[] = []) => removals([...recs.flatMap((r) => r.items), ...more], keyOf).gone;
  /** Whether a record here has what was removed, or stands in two versions. */
  const untidy = () => { const recs = seenRecords(copy.all()), gone = goneIn(recs); return recs.some((r) => r.split || r.items.some(gone)); };
  /** One week's, the oldest first, in as many records as it takes. */
  const partsOf = (items: Item[]): Item[][] => {
    const parts: Item[][] = [[]];
    let size = 0;
    for (const x of items) {
      const n = bytesOf(JSON.stringify(x)) + 1;
      if (size + n > FULL || parts.at(-1)!.length >= SEEN_ITEMS) { parts.push([]); size = 0; }
      parts.at(-1)!.push(x); size += n;
    }
    if (parts.length <= SEEN_PARTS) return parts;
    // (more than a week may have, some megabytes: its oldest third goes, so the next ones find room; what was removed stays known)
    const seen = items.filter((x) => x.kind !== GONE), from = new Set(seen.slice(Math.ceil(seen.length * (1 - (SEEN_PARTS * 2) / 3 / parts.length))));
    return partsOf(items.filter((x) => x.kind === GONE || from.has(x)));
  };
  const small = (t: Thing): Thing => { const { pic: _p, lines: _l, ...rest } = t, s = shown({ ...rest, title: rest.title?.slice(0, TITLE) }); return { ...s, project: s.project && PROJECT_ID.test(s.project) ? s.project : undefined }; };
  const same = (a: Item[], b: Item[]) => JSON.stringify(a) === JSON.stringify(b);

  /** Everything waiting written into this browser's records, and what was removed taken out of `all` the records or its own.
   *  Null, or why it couldn't be. */
  const write = (more: Item[], all = false): Promise<string | null> => copy.turn(async () => {
    const taken = [...wait], recs = seenRecords(copy.all()), gone = goneIn(recs, [...more, ...taken]), make: { of: string; data: object }[] = [];
    type Week = { device: Device; had: Map<number, (typeof recs)[number]>; items: Item[] };
    const weeks = new Map<string, Week>(), week = (of: string, device: Device) => { const w = weeks.get(of) ?? { device, had: new Map(), items: [] }; weeks.set(of, w); return w; };
    const mine = (of: string) => of.startsWith(`sn-${me.id}-`), untidy1 = new Set<string>();
    for (const r of recs) if (r.split || r.items.some(gone)) untidy1.add(weekPart(r.of)[0]);
    for (const r of recs.sort((a, b) => weekPart(a.of)[1] - weekPart(b.of)[1])) {
      const [of, part] = weekPart(r.of);
      if (!mine(of) && !(all && untidy1.has(of))) continue;
      const w = week(of, mine(of) ? me : r.device);
      w.had.set(part, r); w.items.push(...r.items);
    }
    for (const x of [...taken, ...more]) week(`sn-${me.id}-${weekOf(x.at)}`, me).items.push(x);
    // (each week's in as many parts as it takes, the oldest first, so only the last part changes as more comes. A part that
    // isn't here any more stays away: the others keep their numbers, and new ones come after them)
    for (const [of, { device, had, items }] of weeks) {
      const parts = partsOf(once(items.filter((y) => !gone(y))).reverse()), at = [...had.keys()];
      for (let n = Math.max(0, ...at) + 1; at.length < parts.length && n <= SEEN_PARTS; n++) at.push(n);
      for (let n = 1; at.length < parts.length; n++) if (!at.includes(n)) at.push(n);
      for (const [i, n] of at.entries()) {
        const was = had.get(n), next = parts[i] ?? [];
        if (was ? !was.split && same([...was.items].reverse(), next) && was.device.name === device.name : !next.length) continue;
        make.push({ of: `${of}-${n}`, data: { device, items: next } });
      }
    }
    try {
      const no = make.length ? (await copy.makeAll(make.map((m) => ({ kind: "seen", ...m, by: "person" })), true)).find((r): r is { why: string } => "why" in r) : undefined;
      if (no) return no.why;
    } catch (e) { return String((e as Error)?.message ?? e); }
    wait = wait.filter((x) => !taken.includes(x));
    l = null;
    return null;
  });
  // (numbered at once: what is opened while it's being written comes after it)
  const take = (to: string) => { const h = withOwn(to, (look(), heard.known(to))); high = top() + 1; own.set(to, high); return write([{ kind: GONE, to, at: now(), n: high, by, h }], true); };
  return {
    me,
    /** Opened here, now. In the list at once; kept with the next `flush`. Null, or why it can't be kept: one that can't
     *  isn't in the list, and stops none of the others. */
    saw(t: Thing): string | null {
      const why = whyNotKept(t.to);
      if (why) return why;
      const r = top(), key = keyOf(t.to), x: Item = { ...small(t), at: now(), r, ...(r ? { h: withOwn(key, heard.named(key)) } : {}) };
      // (thousands of tabs that each removed it, none having heard of another)
      if (bytesOf(JSON.stringify(x)) > FULL) return "too much was removed at once: clear the history, and it's kept again";
      wait.push(x); l = null;
      return null;
    },
    /** something is still to be written, or taken out */
    waits: () => wait.length > 0 || untidy(),
    flush: (): Promise<string | null> => write([], untidy()),
    /** What was opened on all their devices, the newest first: a thing once a day for each device. */
    all: (): Seen[] => (list() ?? (l = seenIn(copy.all(), now(), keyOf, { device: me, items: wait }).map((x) => ({ ...x, here: x.device.id === me.id, out: !!x.device.key && !copy.theirs(x.device.key) })))),
    /** One thing taken out, on every device; or all of it. */
    remove: (to: string) => take(keyOf(to)),
    clear: () => take(ALL),
    stop() { wait = []; l = null; },
  };
}
export type History = ReturnType<typeof openHistory>;
