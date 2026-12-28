// A host run is still there when the notebook opens again. The first execute for
// its id collects the earlier output. Every other execute starts a new run.
// The model tracks the editor text, recovery of the old run and the last assignment to x.
import test from "node:test";
import assert from "node:assert/strict";
import { analyzeCell } from "../src/dataflow";
import { Reactive } from "../src/notebook-reactive";

test("after a reload every new execution agrees with the editor", async () => {
  let seed = Number(process.env.SEED ?? 239);
  const below = (n: number) => (seed = seed * 48271 % 2147483647) % n;
  const wrong = new Map<string, string>();
  // The edit can arrive before recovery starts, while the earlier run ends,
  // after recovery or while the first subsequent Run is in progress.
  for (let i = 0; i < Number(process.env.N ?? 500); i++) {
    const start = seed, auto = below(2), ended = !below(6);
    const cell = (id: string, code: string) => ({ id, code, version: {} });
    const read = (name: string) => below(2) ? `print(${name})` : `open("out", "w").write(str(${name}))`;
    let cells = [cell("a", "x = 1"), cell("b", "y = x + 1; print(y)"), cell("c", read(below(2) ? "x" : "y"))];
    const running = cells[below(2)].id, when = below(4), move = !below(4), edited = cells[below(cells.length)];
    const next = edited.id === "a" ? (below(3) ? "x = 2" : "x = y + 1") :
      edited.id === "b" ? "y = x + 2; print(y)" : `print(x, ${i})`;
    const story = [`seed ${start}, Auto ${auto}, reload during ${running}, ${cells[2].code}`];
    const fail = (why: string) => { if (!wrong.has(why)) wrong.set(why, story.join(" → ")); };
    let back = true, found = false, value = "x = 1", expected = value, changed = false, executed: string[] = [];
    const written = new WeakSet<object>();
    const edit = () => {
      changed = true;
      story.push(move ? "reverse" : `replace ${edited.id} by ${next}`);
      if (move) cells = [...cells].reverse();
      else {
        const replacement = cell(edited.id, next);
        written.add(replacement.version);
        cells = cells.map((c) => c === edited ? replacement : c);
      }
    };
    const text = (id: string) => cells.find((c) => c.id === id)!.code;
    const r = new Reactive({
      cells: () => cells, elsewhere: (v) => written.has(v), analyze: async (code) => analyzeCell(code),
      status() {}, forget: async (names) => { if (names.includes("x")) value = ""; },
      execute: async (id, code) => {
        if (back && id === running && !found) {
          found = true;
          story.push("recover " + id + (ended ? " (kernel ended)" : ""));
          if (when === 1) edit();
          if (ended) { r.restarted(); value = ""; return { ok: false, stopped: true, ms: 1 }; }
        } else {
          executed.push(id);
          story.push(`${id} runs ${code}`);
          if (text(id) !== code) fail(back ? "ran a different text during reload" :
            code.startsWith("open(") ? "ran a replaced file writer" : "ran a different text on a later Run");
          if (back && changed) fail(move ? "reran a reader after a move" : "reran a reader after an edit");
          if (id === "a") value = code;
          if (!back && id === "b" && expected !== "x = y + 1" && value !== expected) fail("read the wrong definition");
          if (!back && when === 3 && !changed) edit();
        }
        return { ok: true, ms: 1 };
      },
    });
    r.budget = auto ? Infinity : 0;
    await r.load({ fresh: new Set(["a"]) });
    const old = r.run([running], { goesOn: { readers: true } });
    if (when === 0) edit();
    await old;
    if (!found) fail("lost the earlier run");
    if (auto && !changed && !ended && running === "a" && !executed.includes("b")) fail("skipped an unchanged reader");
    back = false;
    if (when === 2) edit();
    const update = r.reordered({ hold: true });
    // Typing after a file edit gives the cell a local version. Its old
    // registration still doesn't describe the text on the page.
    if (changed && !move && edited.id === "c" && below(2)) {
      const queued = below(2);
      if (!queued) await update;
      story.push(queued ? "type in c before processing the file" : "type in c after processing the file");
      cells = cells.map((c) => c.id === "c" ? cell("c", "print(x + 1)") : c);
    }
    await update;
    for (let j = 0; j < 3; j++) {
      const id = cells[below(cells.length)].id;
      r.budget = below(2) ? Infinity : 0;
      story.push(`Run ${id}, Auto ${Number(!!r.budget)}`);
      executed = [];
      const pending = cells.filter((c) => c.id !== id && r.submitted(c.id) !== c.code).map((c) => c.id);
      expected = text("a");
      const before = changed;
      await r.run([id], { pending });
      if (changed !== before) await r.reordered({ hold: true });
      else if (text("a") !== "x = y + 1" && !executed.includes(id)) fail("skipped an explicit Run");
    }
  }
  assert.equal(wrong.size, 0, [...wrong].map(([why, story]) => why + ": " + story).join("\n"));
});

test("a cycle written during recovery is shown beside the earlier output until repaired", async () => {
  let cells = [{ id: "a", code: "x = 1", version: {} }, { id: "b", code: "y = x + 1; print(y)", version: {} }];
  let output = "", cycle = false;
  const r = new Reactive({
    cells: () => cells, elsewhere: () => true, analyze: async (code) => analyzeCell(code),
    forget: async () => {},
    execute: async (id) => { assert.equal(id, "b"); output += "2"; return { ok: true, ms: 1 }; },
    status(id, status) {
      if (id !== "b") return;
      if (status.state === "error" && status.submitted) output = "";
      cycle = status.state === "error" && status.errors.some((e) => e.kind === "cycle");
    },
  });
  await r.load({ fresh: new Set(["a"]) });
  const back = r.run(["b"], { goesOn: { readers: true } });
  const change = async (code: string) => {
    cells = [{ id: "a", code, version: {} }, cells[1]];
    await r.reordered({ hold: true });
  };
  await change("x = y + 1");
  await back;
  assert.deepEqual([output, cycle, r.submitted("a")], ["2", true, "x = 1"]);
  await change("x = 1");
  assert.deepEqual([output, cycle], ["2", false]);
});
