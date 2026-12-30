// What the page's copy of the global records does with where it's kept, each in one transaction of all this browser's tabs
// (db.ts has the database; the tests one in memory). A tab that was away for long may not know what another did since: so
// what goes, and how long this browser has had what, is said by what is stored, never by what a tab has in mind.
import { goesOnce, Gone, type Lived, livedAt } from "../../../host/src/global/records";
import { LetGo } from "../../../host/src/global/shares";
import type { Db, Room, Row, Stored, Went } from "./copy";
import { type Gate, OPEN } from "./gate";

type Table<K> = { get(k: K): Promise<unknown>; put(v: unknown, k?: K): void; delete(k: K): void };
export type Stores = { records: Table<string> & { all(): Promise<Row[]> }; meta: Table<string> };
/** One transaction: `run` asks nothing else but the stores. Done once what it wrote is there for good. */
export type Use = <T>(write: boolean, run: (s: Stores) => Promise<T>) => Promise<T>;

/** When a look found nothing written here (index.ts): by the clock, by the page's own, and which page. */
export type Settled = { at: number; own: number; page: string };
/** …each asked of the gate: before, in the transaction as it begins and as it ends (it's undone where that is shut by then),
 *  and, where what is stored comes out of it, once more after (`gives`: also of one that writes). */
function guarded(use: Use, gate: Gate) {
  return async <T>(write: boolean, run: (s: Stores) => Promise<T>, gives = !write): Promise<T> => {
    gate.ask();
    const out = await use(write, async (s) => { gate.ask(); const r = await run(s); gate.ask(); return r; });
    if (gives) gate.ask();
    return out;
  };
}
export function storedIn(raw: Use, newId: () => string, gate: Gate = OPEN): Db & { settled(next?: Settled): Promise<Settled | undefined> } {
  const use = guarded(raw, gate);
  /** how often each of the two lists of what went was changed, so that a tab reads them again only then. went: threads,
   *  altogether; gone: what went to make room (a page from before the first of them has it there too, so that keeps its name) */
  const revOf = async (s: Stores, k: "went" | "gone") => ((await s.meta.get(`${k}-rev`)) ?? 0) as number;
  const goneIn = async (s: Stores) => new Gone(((await s.meta.get("went")) ?? []) as Went["list"]);
  const letGoIn = async (s: Stores) => { try { return new LetGo(LetGo.check((await s.meta.get("gone")) ?? [])); } catch (e) { console.warn("global: what went to make room isn't known:", e); return new LetGo(); } };
  /** kept, as one more change of it. Its number for a tab that knew it up to `known`: none where that tab missed another's */
  const keep = (s: Stores, k: "went" | "gone", l: Gone | LetGo, rev: number, known: number) => { s.meta.put(l.list(), k); s.meta.put(rev + 1, `${k}-rev`); return rev === known ? rev + 1 : -1; };
  const lifeIn = async (s: Stores, now: number): Promise<Lived> => { const was = (await s.meta.get("lived")) as Lived | undefined; return was ? livedAt(was, now) : { lived: 0, wall: now }; };
  const backIn = async (s: Stores) => ((await s.meta.get("back")) ?? 0) as number;
  /** all that a tab has of what is stored */
  const allIn = async (s: Stores): Promise<Stored> => ({ rows: await s.records.all(), back: await backIn(s), gone: { list: (await goneIn(s)).list(), rev: await revOf(s, "went") }, letGo: { list: (await letGoIn(s)).list(), rev: await revOf(s, "gone") } });
  return {
    load: () => use(true, async (s) => {
      let id = (await s.meta.get("id")) as string | undefined;
      if (!id) { id = newId(); s.meta.put(id, "id"); }
      return { id, ...(await allIn(s)) };
    }, true),
    since: (ids, known) => use(false, async (s) => {
      if ((await revOf(s, "went")) !== known.gone || (await revOf(s, "gone")) !== known.letGo) return allIn(s);
      return { rows: (await Promise.all(ids.map((id) => s.records.get(id)))).filter(Boolean) as Row[], back: await backIn(s) };
    }),
    setBack: (ms) => use(true, async (s) => { s.meta.put(Math.max(ms, await backIn(s)), "back"); }),
    put: (rows, now, known) => use(true, async (s) => {
      const { lived } = await lifeIn(s, now), ofThreads = new Set(rows.filter((r) => goesOnce(r.rec)).map((r) => r.rec.of)), rev = await revOf(s, "went"), rev1 = await revOf(s, "gone"), out: { gone?: Went; letGo?: Room; had: Row[] } = { had: [] }, again: string[] = [];
      // (a thread that went is here again: all of it, also where another tab let it go and this one doesn't know)
      if (ofThreads.size && (known.back.length || rev !== known.gone)) {
        const g = await goneIn(s), back = [...ofThreads].filter((x) => g.back(x));
        again.push(...back);
        out.gone = back.length ? { list: g.list(), rev: keep(s, "went", g, rev, known.gone) } : { list: g.list(), rev: rev === known.gone ? rev : -1 };
      }
      // (…and so with what went to make room)
      if (known.wanted.length || rev1 !== known.letGo) {
        // Another tab may already have let go of this very update. Only a different version brings the rest back.
        const l = await letGoIn(s), news = new Set(rows.filter((r) => !l.has(r.id)).map((r) => r.rec.of));
        const back = [...news].filter((x) => (known.wanted.includes(x) || !known.some(x)) && l.back(x));
        rows = rows.filter((r) => !l.has(r.id));
        again.push(...back);
        out.letGo = { list: l.list(), rev: back.length ? keep(s, "gone", l, rev1, known.letGo) : rev1 === known.letGo ? rev1 : -1 };
      }
      const now1 = new Set(rows.map((r) => r.id));
      for (const x of again) for (const r of known.of(x)) if (!now1.has(r.id) && !(await s.records.get(r.id))) s.records.put({ ...r, lived });
      // (one that another tab stored before stays as that has it: when it came, and from where)
      for (const r of rows) { const was = (await s.records.get(r.id)) as Row | undefined, one = was ? { ...was, ...(r.there ? { there: true as const } : {}) } : { ...r, lived }; if (was) out.had.push(one); s.records.put(one); }
      return out;
    }),
    mark: (marks) => use(true, async (s) => { for (const m of marks) { const r = (await s.records.get(m.id)) as Row | undefined; if (r) s.records.put({ ...r, ...m }); } }),
    clear: (now, goes) => use(true, async (s) => {
      const life = await lifeIn(s, now), rows = await s.records.all(), g = await goneIn(s), rev = await revOf(s, "went");
      s.meta.put(life, "lived");
      // (kept before this was counted: from now on)
      for (const r of rows) if (r.lived === undefined && goesOnce(r.rec)) { r.lived = life.lived; s.records.put(r); }
      const now1 = goes(rows, life.lived, g);
      for (const x of now1) g.add(...x);
      for (const [, ids] of now1) for (const id of ids) s.records.delete(id);
      if (now1.length) keep(s, "went", g, rev, rev);
      return { ...(await allIn(s)), went: now1.length };
    }, true),
    replaced: (ids) => use(true, async (s) => { for (const id of ids) s.records.delete(id); }),
    drop: (l, known) => use(true, async (s) => {
      const was = await letGoIn(s), rev = await revOf(s, "gone");
      for (const [of, ids] of l) { was.add(of, ids); for (const id of ids) s.records.delete(id); }
      return keep(s, "gone", was, rev, known);
    }),
    settled: (next) => use(!!next, async (s) => { if (!next) return (await s.meta.get("settled")) as Settled | undefined; s.meta.put(next, "settled"); }),
    told: (chat, t) => use(chat !== undefined, async (s) => {
      const l = ((await s.meta.get("told")) ?? {}) as Record<string, unknown>;
      if (chat === undefined) return l;
      delete l[chat];
      if (t !== undefined) l[chat] = t;
      const kept = Object.fromEntries(Object.entries(l).slice(-300));
      s.meta.put(kept, "told");
      return kept;
    }, true),
  };
}
