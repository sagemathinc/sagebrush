// A Run that waits while cells change (src/notebook-reactive.ts: leaveTheirs, unseen), over many small notebooks made at
// random (always the same ones: SEED, N): the person types, Runs wait behind each other, and another program rewrites
// cells in the file meanwhile. Whatever the notebook, no Run executes a text the person hadn't seen, nor a cell another
// program changed since it was pressed, nor one it was pressed for that was typed in since, nor one that gets a value (a name's, `_`'s) from a cell it
// left alone; and once they run everything, it's as if the notebook had been run afresh.
import assert from "node:assert/strict";
import test from "node:test";
import { analyzeCell, type CellAnalysis } from "../src/dataflow";
import { Reactive, type CellInfo, type RunReport } from "../src/notebook-reactive";

let state = Number(process.env.SEED ?? 77), version = 0;
const N = Number(process.env.N ?? 2500);
const random = () => ((state = (state * 48271) % 2147483647) / 2147483647), below = (n: number) => Math.floor(random() * n), pick = <T>(a: T[]) => a[below(a.length)];
const NAMES = "abcdef", SHOWS = /^(\d+|[a-f])$/;
/** Cell `i` of `n`: it defines its own name, by another cell's; or prints one, or changes a list; or shows a value, or prints the last one shown. */
function code(i: number, n: number): string {
  const own = NAMES[i], k = ++version, r = random(), dep = NAMES[below(n)], dep2 = NAMES[below(n)];
  if (r < 0.17) return `${own} = ${k}`;
  if (r < 0.53) return dep === own ? `${own} = ${k}` : `${own} = ${dep} + ${k}`;
  if (r < 0.63) return `print(${dep}, ${k})`;
  if (r < 0.73) return dep === own ? `${own} = [${k}]` : `${dep}.append(${k})`;
  if (r < 0.75) return `z${i} = ${k}`;
  if (r < 0.79) return `${k}`;
  if (r < 0.85) return dep;
  if (r < 0.92) return `print(_, ${k})`;
  return dep === own || dep2 === own ? `${own} = ${k}` : `${own} = ${dep} + ${dep2} + ${k}`;
}
/** Runs a cell on `values`, each a value's whole making as text; false: it reads a name that isn't there. */
function evaluate(source: string, values: Map<string, string>): boolean {
  const a = analyzeCell(source) as CellAnalysis;
  if ([...a.refs].some((x) => x !== "print" && x !== "_" && !values.has(x))) return false;
  const value = `(${source.replace(/\b[a-f]\b(?! =)/g, (x) => values.get(x) ?? x)})`;
  for (const d of a.defs) values.set(d, value.slice(0, 4000));
  for (const m of a.mutations ?? []) values.set(m, (values.get(m)! + value).slice(0, 4000));
  return true;
}

test("a Run that waited executes no text the person hadn't seen, and no cell another program changed since", async () => {
  const wrong = new Map<string, { times: number; shortest: string }>(), count = { runs: 0, executed: 0, notRun: 0 };
  const say = (what: string, how: string) => { const w = wrong.get(what); wrong.set(what, { times: (w?.times ?? 0) + 1, shortest: w && w.shortest.length <= how.length ? w.shortest : how }); };
  for (let t = 0; t < N; t++) {
    const seed = state, n = 2 + below(4), theirs = new WeakSet<object>(), values = new Map<string, string>(), story: string[] = [];
    const cell = (i: number, source: string, other: boolean, manual?: boolean): CellInfo => { const v = {}; if (other) theirs.add(v); return { id: `c${i}`, code: source, version: v, manual } as CellInfo; };
    let cells = Array.from({ length: n }, (_, i) => cell(i, code(i, n), false, random() < 0.12)), log: { id: string; code: string; from: string[]; out: boolean; shown: Set<string> }[] = [];
    let during: (() => void) | null = null, midway = false;
    const forget = (names: string[]) => { for (const k of names) values.delete(k); };
    const r = new Reactive({
      cells: () => cells, elsewhere: (v: object) => theirs.has(v), analyze: async (c: string) => analyzeCell(c),
      execute: async (id: string, c: string, names: string[]) => { forget(names); log.push({ id, code: c, from: [...r.graph.parents(id)], out: /\b_\b/.test(c), shown: new Set(r.shown) }); if (during && random() < 0.5) { during(); during = null; } return { ok: evaluate(c, values), ms: 1, shown: SHOWS.test(c) }; },
      forget: async (names: string[]) => forget(names), status() {},
    } as unknown as ConstructorParameters<typeof Reactive>[0]);
    r.budget = random() < 0.5 ? Infinity : 0;
    await r.load();
    const seen = new Set<string>(), look = () => { for (const c of cells) seen.add(c.code); };
    const write = (other: boolean) => { const i = below(n), source = code(i, n); cells = cells.map((x, j) => (j === i ? cell(i, source, other, x.manual) : x)); story.push(`${other ? "the file" : "typed"}: c${i} is ${source}`); if (!other) seen.add(source); };
    const how = () => `seed ${seed}\n${story.join("\n")}\nexecuted ${JSON.stringify(log)}`;
    for (let steps = 1 + below(6); steps > 0; steps--) {
      look();
      if (random() < 0.3) write(false);
      const ids = random() < 0.2 ? cells.map((c) => c.id) : [...new Set([pick(cells).id, ...(random() < 0.3 ? [pick(cells).id] : [])])], all = random() < 0.15, at = new Map(cells.map((c) => [c.id, c.version])), text = new Map(cells.map((c) => [c.id, c.code]));
      const pending = cells.filter((c) => !c.manual && r.submitted(c.id) !== undefined && r.submitted(c.id) !== c.code).map((c) => c.id);
      story.push(`Run ${all ? "all" : ids}, edited ${pending}`);
      log = [];
      const run = all ? r.runAll() : r.run(ids, { pending }), second: Promise<RunReport> | null = random() < 0.3 ? (story.push(`Run ${ids[0]}`), r.run([ids[0]], { pending })) : null;
      for (let writes = below(3); writes > 0; writes--) write(random() < 0.75);
      midway = false;
      during = random() < 0.3 ? () => { midway = true; write(true); } : null;
      const changed = new Set(cells.filter((c) => theirs.has(c.version as object) && at.get(c.id) !== c.version).map((c) => c.id));
      const typed = new Set(cells.filter((c) => (all || ids.includes(c.id)) && text.get(c.id) !== c.code).map((c) => c.id));
      const report = await run;
      await second;
      during = null;
      count.runs++; count.executed += log.length; if (report.notRun?.length) count.notRun++;
      for (const l of log) if (!seen.has(l.code)) say("a text nobody had seen", how());
      // (of one Run alone, and what changed before it began)
      if (!second && !midway) for (const l of log) if (changed.has(l.id)) say("a changed cell, with its older text", how());
      if (!second) for (const l of log) if (l.from.some((id) => report.notRun?.includes(id))) say("a cell that reads one left alone", how());
      // (by the page, not by the graph: going up from a reader of `_`, one left alone that shows a value, before one that showed it)
      if (!second && !midway) for (const l of log) if (l.out) for (let k = cells.findIndex((c) => c.id === l.id) - 1; k >= 0; k--) {
        if (report.notRun?.includes(cells[k].id)) { if (SHOWS.test(cells[k].code)) { say("a cell whose _ is one left alone", how()); break; } }
        if (l.shown.has(cells[k].id)) break;
      }
      if (!second) for (const l of log) if (typed.has(l.id)) say("a cell it was pressed for, typed in since", how());
    }
    look();
    log = [];
    await r.runAll();
    const now = new Map(cells.map((c) => [c.id, c.code])), fresh = new Map<string, string>();
    for (const l of log) { if (now.get(l.id) !== l.code) say("Run all: an older text", how()); evaluate(l.code, fresh); }
    for (const [k, v] of fresh) if (values.get(k) !== v) say("Run all: another value than a fresh run's", `${how()}\n${k}: ${values.get(k)}, not ${v}`);
  }
  assert.equal([...wrong].map(([what, w]) => `${w.times} times ${what}\n${w.shortest}`).join("\n\n"), "");
  // (the cases are there: Runs that left something alone, and many that ran)
  assert.ok(count.runs > N * 2 && count.executed > count.runs && count.notRun > count.runs / 4, JSON.stringify(count));
});
