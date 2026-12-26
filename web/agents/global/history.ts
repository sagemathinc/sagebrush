// What the person opened, in this page's copy (host/src/global/records.ts, kind seen; design/bookmarks.md): one record a
// week for each browser, written anew as more is opened there, and another part of it once that's full. The list is of all
// their browsers' records together.
//   - Records never change, so one a visit would fill a copy. What was opened since the last writing is kept in the page
//     (`saw`) till `flush`, and is in the list at once.
//   - Removed, a thing leaves every record here, and a note stays that it was (a hash of its address, and when): so a
//     browser that was away, whose own record still has it, doesn't bring it back, and takes it out as it writes next.
//     All of it cleared is the same for everything.
import { ALL, type Device, GONE, type Item, once, removed, seenIn, seenRecords } from "../../../host/src/global/marks";
import { bytesOf, PROJECT_ID, SEEN_ITEMS } from "../../../host/src/global/records";
import { hashOf, type Copy } from "./copy";
import { shown, type Thing } from "./marks";

export type Seen = Item & { device: Device; /** it was opened in this browser */ here: boolean };
/** One record's data stays under this: there is room for its frame and signature under what a record may have (48 KB). */
const FULL = 44 * 1024, TITLE = 120;

/** "2026w53": the week a time is in (ISO 8601's, in UTC: the same in every browser). */
export function weekOf(at: number): string {
  const d = new Date(at), day = (d.getUTCDay() + 6) % 7, thursday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day + 3)), year = thursday.getUTCFullYear();
  return `${year}w${String(1 + Math.floor((thursday.getTime() - Date.UTC(year, 0, 1)) / (7 * 86_400_000))).padStart(2, "0")}`;
}
export const keyOf = (to: string) => hashOf(to).slice(0, 32);

export function openHistory(copy: Copy, o: { name: string; now?: () => number }) {
  const now = o.now ?? Date.now, me = { id: hashOf(copy.me).slice(0, 16), name: o.name };
  let wait: Item[] = [], l: Seen[] | null = null;
  copy.onChange(() => { l = null; });
  const small = (t: Thing): Thing => { const { pic: _p, lines: _l, ...rest } = t, s = shown({ ...rest, title: rest.title?.slice(0, TITLE) }); return { ...s, project: s.project && PROJECT_ID.test(s.project) ? s.project : undefined }; };
  const same = (a: Item[], b: Item[]) => JSON.stringify(a) === JSON.stringify(b);

  /** Everything waiting written into this browser's records, and what was removed taken out of `all` the records or its own.
   *  Null, or why it couldn't be. */
  const write = (more: Item[], all = false): Promise<string | null> => copy.turn(async () => {
    const taken = [...wait], recs = seenRecords(copy.all()), gone = removed([...recs.flatMap((r) => r.items), ...more, ...taken], keyOf), make: { of: string; data: object }[] = [];
    const mine = recs.filter((r) => r.of.startsWith(`sn-${me.id}-`));
    for (const r of all ? recs.filter((r) => !mine.includes(r)) : []) { const left = r.items.filter((x) => !gone(x)); if (left.length !== r.items.length) make.push({ of: r.of, data: { device: r.device, items: left } }); }
    // (by week, each week's in as many parts as it takes, the oldest first, so only the last part changes as more comes)
    const weeks = new Map<string, Item[]>();
    for (const x of [...mine.flatMap((r) => r.items), ...taken, ...more]) { const w = weekOf(x.at), at = weeks.get(w); if (at) at.push(x); else weeks.set(w, [x]); }
    for (const [week, items] of weeks) {
      const parts: Item[][] = [[]];
      let size = 0;
      for (const x of once(items.filter((y) => !gone(y))).reverse()) {
        const n = bytesOf(JSON.stringify(x)) + 1;
        if (size + n > FULL || parts.at(-1)!.length >= SEEN_ITEMS) { parts.push([]); size = 0; }
        parts.at(-1)!.push(x); size += n;
      }
      const had = mine.filter((r) => r.of.startsWith(`sn-${me.id}-${week}-`));
      for (let i = 0; i < Math.max(parts.length, had.length); i++) {
        const of = `sn-${me.id}-${week}-${i + 1}`, was = had.find((r) => r.of === of), next = parts[i] ?? [];
        if (was ? same([...was.items].reverse(), next) && was.device.name === me.name : !next.length) continue;
        make.push({ of, data: { device: me, items: next } });
      }
    }
    for (const m of make) try { await copy.make("seen", m.of, m.data, "person"); } catch (e) { return String((e as Error)?.message ?? e); }
    wait = wait.filter((x) => !taken.includes(x));
    l = null;
    return null;
  });
  return {
    me,
    /** Opened here, now. In the list at once; kept with the next `flush`. */
    saw(t: Thing) { wait.push({ ...small(t), at: now() }); l = null; },
    waits: () => wait.length > 0,
    flush: (): Promise<string | null> => write([]),
    /** What was opened on all their devices, the newest first: a thing once a day for each device. */
    all: (): Seen[] => (l ??= seenIn(copy.all(), now(), keyOf, { device: me, items: wait }).map((x) => ({ ...x, here: x.device.id === me.id }))),
    /** One thing taken out, on every device; or all of it. */
    remove: (to: string) => write([{ kind: GONE, to: keyOf(to), at: now() }], true),
    clear: () => write([{ kind: GONE, to: ALL, at: now() }], true),
    stop() { wait = []; l = null; },
  };
}
export type History = ReturnType<typeof openHistory>;
