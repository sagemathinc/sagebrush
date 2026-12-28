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

test("repeated reloads keep the readers of an edited cell stale until run", async () => {
  let seed = Number(process.env.SEED ?? 52);
  const below = (n: number) => (seed = seed * 48271 % 2147483647) % n;
  for (let i = 0; i < 50; i++) {
    const start = seed, depth = 1 + below(4), reloads = 2 + below(4);
    const cells = Array.from({ length: depth + 1 }, (_, j) => ({
      id: String(j), code: j ? `v${j} = 1 + 10*v${j - 1}` : "v0 = 4",
    }));
    cells.splice(below(cells.length + 1), 0, { id: "other", code: "other = 6" });
    // The host remembers each cell's last successful text, even through
    // multiple page changes without a Run. Only the writer's text changes.
    const ran = new Map<string, string>(), log: string[] = [];
    const open = async () => {
      const r = new Reactive({
        cells: () => cells, analyze: async (code) => analyzeCell(code),
        status() {}, forget: async () => {},
        execute: async (id, code) => { ran.set(id, code); log.push(id); return { ok: true, ms: 1 }; },
      });
      await r.load({ fresh: new Set(cells.filter((c) => ran.get(c.id) === c.code).map((c) => c.id)) });
      return r;
    };
    await (await open()).runAll();
    log.length = 0;
    let r = await open();
    assert.equal(r.stale.size, 0);
    const writer = below(depth);
    cells.find((c) => c.id === String(writer))!.code = writer ? `v${writer} = 2 + 10*v${writer - 1}` : "v0 = 1";
    const affected = Array.from({ length: depth - writer + 1 }, (_, j) => String(writer + j));
    for (let j = 0; j < reloads; j++) {
      r = await open();
      assert.deepEqual(r.stale, new Set(affected), `seed ${start}, reload ${j + 1}`);
    }
    assert.deepEqual(log, []);
    await r.run([String(depth)]);
    assert.deepEqual(log, affected);
    assert.equal((await open()).stale.size, 0);
  }
});

test("file edits around recovery, including the wait for a reader's seed", async () => {
  let seed = Number(process.env.SEED ?? 52);
  const below = (n: number) => (seed = seed * 48271 % 2147483647) % n;
  const changes = ["cycle before", "cycle during", "manual before", "manual during", "manual at seed", "edit at seed"];
  const failures = new Map<string, number>();
  for (let i = 0; i < 120; i++) {
    const start = seed, change = changes[below(changes.length)];
    const a = { id: "a", code: "x = 1" }, b = { id: "b", code: "y = x + 1" }, c = { id: "c", code: "print(y)", manual: false };
    const cells = [a, b, c];
    if (below(2)) cells.reverse();
    const edit = () => {
      if (change.startsWith("manual")) c.manual = true;
      else if (change.startsWith("cycle")) {
        a.code = "x = y + 1";
        if (change.endsWith("during") || below(2)) b.code = "y = x + 2";
      } else c.code = "print(99)";
    };
    if (change.endsWith("before")) edit();
    let cycle = false, output = "", waiting = false;
    const sent: string[] = [];
    const r = new Reactive({
      cells: () => cells, analyze: async (code) => analyzeCell(code), forget: async () => {},
      status(id, status) {
        if (id === "b" && status.state === "error") {
          if (status.submitted) output = "";
          cycle = status.errors.some((e) => e.kind === "cycle");
        }
      },
      execute: async (id, code, _forget, _scoped, _run, check) => {
        if (id === "b" && !output) {
          output = "2";
          if (change.endsWith("during")) edit();
        } else {
          if (id === "c" && change.endsWith("seed") && !waiting) {
            waiting = true;
            await Promise.resolve().then(edit);
          }
          if (check && !check()) return { ok: false, ms: 0, notRun: "wait" };
          sent.push(code);
        }
        return { ok: true, ms: 1 };
      },
    });
    await r.load({ fresh: new Set(change === "cycle before" ? [] : ["a"]) });
    await r.run(["b"], { goesOn: { readers: change !== "cycle before" } });
    await r.reordered({ hold: true });
    if (output !== "2" || sent.length || (change.startsWith("cycle") ? !cycle : !r.stale.has("c")) || (change.endsWith("seed") && !waiting)) {
      if (!failures.has(change)) failures.set(change, start);
    }
  }
  assert.deepEqual([...failures], []);
});
