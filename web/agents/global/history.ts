// What the person opened, in this page's copy (host/src/global/records.ts, kind seen; design/bookmarks.md): one record a
// week for each browser, written anew as more is opened there, and another part of it once that's full. The list is of all
// their browsers' records together.
//   - Records never change, so one a visit would fill a copy. What was opened since the last writing is kept in the page
//     (`saw`) till `flush`, and is in the list at once.
//   - Removed, a thing leaves every record here, and a note stays that it was (a hash of its address, and when): so a
//     browser that was away, whose own record still has it, doesn't bring it back, and takes it out as it writes next.
//     All of it cleared is the same for everything.
import { bytesOf, isSigned, type Kept, PROJECT_ID, SEEN_ITEMS, tips } from "../../../host/src/global/records";
import { hashOf, type Copy } from "./copy";
import { shown, type Thing } from "./marks";

type Item = Thing & { at: number };
export type Seen = Item & { device: { id: string; name: string }; /** it was opened in this browser */ here: boolean };
/** One record's data stays under this: there is room for its frame and signature under what a record may have (48 KB). */
const FULL = 44 * 1024, TITLE = 120, GONE = "gone", ALL = "*";

/** "2026w53": the week a time is in (ISO 8601's, in UTC: the same in every browser). */
export function weekOf(at: number): string {
  const d = new Date(at), day = (d.getUTCDay() + 6) % 7, thursday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day + 3)), year = thursday.getUTCFullYear();
  return `${year}w${String(1 + Math.floor((thursday.getTime() - Date.UTC(year, 0, 1)) / (7 * 86_400_000))).padStart(2, "0")}`;
}
const dayOf = (at: number) => new Date(at).toDateString(), keyOf = (to: string) => hashOf(to).slice(0, 32);
/** The last of each thing on each day, the newest first. */
function once(l: Item[]): Item[] {
  const by = new Map<string, Item>();
  for (const x of [...l].sort((a, b) => b.at - a.at)) { const k = x.kind === GONE ? x.to : `${dayOf(x.at)} ${x.to}`; if (!by.has(k)) by.set(k, x); }
  return [...by.values()];
}

export function openHistory(copy: Copy, o: { name: string; now?: () => number }) {
  const now = o.now ?? Date.now, me = { id: hashOf(copy.me).slice(0, 16), name: o.name };
  let wait: Item[] = [], l: Seen[] | null = null;
  copy.onChange(() => { l = null; });
  /** The records there are: each one's id, device, and what it has. Two versions that didn't see each other: both. */
  function records(): { of: string; device: { id: string; name: string }; items: Item[] }[] {
    const by = new Map<string, Kept[]>(), out: ReturnType<typeof records> = [];
    for (const k of copy.all()) if (k.rec.kind === "seen" && k.person && isSigned(k.rec.by)) { const x = by.get(k.rec.of); if (x) x.push(k); else by.set(k.rec.of, [k]); }
    for (const [of, x] of by) { const t = tips(x).map((k) => k.rec.data as { device: { id: string; name: string }; items: Item[] }); out.push({ of, device: t.at(-1)!.device, items: once(t.flatMap((d) => d.items)) }); }
    return out;
  }
  /** Whether a thing was removed after it was opened. */
  function removed(items: Item[]): (x: Item) => boolean {
    const at = new Map<string, number>();
    for (const x of items) if (x.kind === GONE) at.set(x.to, Math.max(at.get(x.to) ?? 0, x.at));
    if (!at.size) return () => false;
    const all = at.get(ALL) ?? -1;
    return (x) => x.kind !== GONE && (x.at <= all || x.at <= (at.get(keyOf(x.to)) ?? -1));
  }
  const small = (t: Thing): Thing => { const { pic: _p, lines: _l, ...rest } = t, s = shown({ ...rest, title: rest.title?.slice(0, TITLE) }); return { ...s, project: s.project && PROJECT_ID.test(s.project) ? s.project : undefined }; };
  const same = (a: Item[], b: Item[]) => JSON.stringify(a) === JSON.stringify(b);

  /** Everything waiting written into this browser's records, and what was removed taken out of `all` the records or its own.
   *  Null, or why it couldn't be. */
  const write = (more: Item[], all = false): Promise<string | null> => copy.turn(async () => {
    const taken = [...wait], recs = records(), gone = removed([...recs.flatMap((r) => r.items), ...more, ...taken]), make: { of: string; data: object }[] = [];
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
    all(): Seen[] {
      if (l) return l;
      const recs = records(), gone = removed([...recs.flatMap((r) => r.items), ...wait]), out: Seen[] = [], by = new Map<string, { device: { id: string; name: string }; items: Item[] }>();
      for (const r of recs) { const d = by.get(r.device.id); if (d) d.items.push(...r.items); else by.set(r.device.id, { device: r.device, items: [...r.items] }); }
      if (wait.length) { const d = by.get(me.id); if (d) d.items.push(...wait); else by.set(me.id, { device: me, items: [...wait] }); }
      for (const { device, items } of by.values()) for (const x of once(items)) if (x.kind !== GONE && !gone(x)) out.push({ ...x, at: Math.min(now(), x.at), device, here: device.id === me.id });
      return (l = out.sort((a, b) => b.at - a.at));
    },
    /** One thing taken out, on every device; or all of it. */
    remove: (to: string) => write([{ kind: GONE, to: keyOf(to), at: now() }], true),
    clear: () => write([{ kind: GONE, to: ALL, at: now() }], true),
    stop() { wait = []; l = null; },
  };
}
export type History = ReturnType<typeof openHistory>;
