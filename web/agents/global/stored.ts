// What the page's copy of the global records does with where it's kept, each in one transaction of all this browser's tabs
// (db.ts has the database; the tests one in memory). A tab that was away for long may not know what another did since: so
// what goes, and how long this browser has had what, is said by what is stored, never by what a tab has in mind.
import { Gone, inThread, type Lived, livedAt, type Went as WentThread } from "../../../host/src/global/records";
import type { Db, Row, Went } from "./copy";

type Table<K> = { get(k: K): Promise<unknown>; put(v: unknown, k?: K): void; delete(k: K): void };
export type Stores = { records: Table<string> & { all(): Promise<Row[]> }; meta: Table<string> };
/** One transaction: `run` asks nothing else but the stores. Done once what it wrote is there for good. */
export type Use = <T>(write: boolean, run: (s: Stores) => Promise<T>) => Promise<T>;

export function storedIn(use: Use, newId: () => string): Db {
  /** the threads that went; `rev` counts the times that list changed, so that a tab reads it again only then */
  const went = async (s: Stores) => ({ list: ((await s.meta.get("gone")) ?? []) as WentThread[], rev: ((await s.meta.get("gone-rev")) ?? 0) as number });
  const keepWent = (s: Stores, g: Gone, rev: number) => { s.meta.put(g.list(), "gone"); s.meta.put(rev, "gone-rev"); return { list: g.list(), rev }; };
  const lifeIn = async (s: Stores, now: number): Promise<Lived> => { const was = (await s.meta.get("lived")) as Lived | undefined; return was ? livedAt(was, now) : { lived: 0, wall: now }; };
  return {
    load: () => use(true, async (s) => {
      let id = (await s.meta.get("id")) as string | undefined;
      if (!id) { id = newId(); s.meta.put(id, "id"); }
      return { id, rows: await s.records.all(), back: (await s.meta.get("back")) as number | undefined, gone: await went(s), letGo: await s.meta.get("let-go") };
    }),
    setBack: (ms) => use(true, async (s) => { s.meta.put(ms, "back"); }),
    put: (rows, now, known) => use(true, async (s) => {
      const { lived } = await lifeIn(s, now), of = new Set(rows.filter((r) => inThread(r.rec)).map((r) => r.rec.of)), rev = ((await s.meta.get("gone-rev")) ?? 0) as number;
      let gone: Went | undefined;
      // (a thread that went is here again: all of it, also where another tab let it go and this one doesn't know)
      if (of.size && (known.back.length || rev !== known.rev)) {
        const g = new Gone((await went(s)).list), back = [...of].filter((x) => g.back(x));
        for (const x of back) for (const r of known.of(x)) if (!rows.some((n) => n.id === r.id)) s.records.put({ ...r, lived });
        gone = back.length ? keepWent(s, g, rev + 1) : { list: g.list(), rev };
      }
      for (const r of rows) s.records.put({ ...r, lived });
      return gone;
    }),
    mark: (marks) => use(true, async (s) => { for (const m of marks) { const r = (await s.records.get(m.id)) as Row | undefined; if (r) s.records.put({ ...r, ...m }); } }),
    clear: (now, goes) => use(true, async (s) => {
      const life = await lifeIn(s, now), rows = await s.records.all(), g = new Gone((await went(s)).list), rev = ((await s.meta.get("gone-rev")) ?? 0) as number;
      s.meta.put(life, "lived");
      // (kept before this was counted: from now on)
      for (const r of rows) if (r.lived === undefined && inThread(r.rec)) { r.lived = life.lived; s.records.put(r); }
      const now1 = goes(rows, life.lived, g), not = new Set(now1.flatMap(([, ids]) => ids));
      for (const x of now1) g.add(...x);
      for (const id of not) s.records.delete(id);
      return { rows: rows.filter((r) => !not.has(r.id)), gone: now1.length ? keepWent(s, g, rev + 1) : { list: g.list(), rev }, went: now1.length };
    }),
    went: () => use(false, went),
    drop: (ids, letGo) => use(true, async (s) => { for (const id of ids) s.records.delete(id); s.meta.put(letGo, "let-go"); }),
    told: (next) => use(next !== undefined, async (s) => (next === undefined ? s.meta.get("told") : void s.meta.put(next, "told"))),
    get: (ids) => use(false, async (s) => (await Promise.all(ids.map((id) => s.records.get(id)))).filter(Boolean) as Row[]),
  };
}
