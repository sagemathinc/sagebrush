import test from "node:test";
import assert from "node:assert/strict";

// A run's error and its value said as such (Codex B21 F6): each written as before (the traceback on stderr, a value's
// text on stdout, a rich value displayed), and its messages marked, so that a notebook keeps them as Jupyter's error
// (ename the type's __name__, as ipykernel's; evalue its str()) and execute_result, not as streams.

async function session() {
  const { notebookSession } = require("../src/notebook-session");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  let id = 0;
  return async (code: string) => {
    const n = ++id;
    await s.handle({ id: n, code });
    return msgs.filter((m) => m.id === n && (m.stream || m.display));
  };
}

test("an error: its traceback on stderr, in messages of its own marked with ename and evalue", async () => {
  const run = await session();
  const ms = await run("print('before')\nclass Outer:\n    class Bad(ValueError): pass\nraise Outer.Bad('bad\\nsecond line ü')");
  const marked = ms.filter((m) => m.exception);
  assert.ok(marked.length >= 1);
  assert.deepEqual(marked[0].exception, { ename: "Bad", evalue: "bad\nsecond line ü" }, "ename the type's __name__, evalue its str()");
  assert.ok(marked.every((m) => m.stream === "stderr" && m.exception.ename === "Bad"));
  assert.match(marked.map((m) => m.text).join(""), /Traceback[\s\S]*Bad: bad/);
  const before = ms.filter((m) => !m.exception);
  assert.equal(before.map((m) => m.text).join(""), "before\n", "the print before it not marked");
  // (a str() that raises: an empty evalue, the error still said)
  const odd = await run("class E(Exception):\n    def __str__(self): raise RuntimeError('no')\nraise E()");
  assert.equal(odd.find((m) => m.exception)?.exception.ename, "E");
});

test("a value: its text on stdout marked result; a rich value's display marked result; display() and print not", async () => {
  const run = await session();
  const ms = await run("print('p')\n1+1");
  assert.deepEqual(ms.map((m) => [m.stream, m.text, !!m.result]), [["stdout", "p\n", false], ["stdout", "2\n", true]]);
  const rich = await run("class C:\n    def __repr__(self): return 'PLAIN'\n    def _repr_html_(self): return '<b>x</b>'\nfrom IPython.display import display\ndisplay(C())\nC()");
  const d = rich.filter((m) => m.display);
  assert.equal(d.length, 2);
  assert.ok(!d[0].result, "display(): not the run's value");
  assert.equal(d[1].result, true, "the cell's value");
  assert.equal(d[1].display["text/html"], "<b>x</b>");
  // (a partial line before a value or an error: written apart, unmarked, not inside the marked message; after a first
  //  write, which goes at once (the 100 ms rule), so the partial line is still held when the value comes)
  const part = (await run("print('x')\nprint('a', end='')\n1+1")).filter((m) => m.stream);
  assert.deepEqual([part.filter((m) => !m.result).map((m) => m.text).join(""), part.filter((m) => m.result).map((m) => m.text)], ["x\na", ["2\n"]]);
  const partErr = (await run("print('x')\nprint('a', end='')\nraise ValueError('v')")).filter((m) => m.stream);
  assert.equal(partErr.filter((m) => !m.exception).map((m) => m.text).join(""), "x\na");
  assert.ok(partErr.some((m) => m.exception) && partErr.filter((m) => m.exception).every((m) => m.exception.ename === "ValueError" && !m.text.startsWith("a")), "the traceback, marked, apart");
  // (two values in one run, each its own: a loop compiled 'single' calls the displayhook for each)
  const two = (await run("exec(compile('for i in [1, 2]:\\n i\\n', '<inner>', 'single'))")).filter((m) => m.result);
  assert.deepEqual(two.map((m) => m.text), ["1\n", "2\n"]);
  assert.ok(typeof two[0].mark === "number" && two[0].mark !== two[1].mark, "a mark of its own each");
  // (`joins`: only where the cut before a message is tagged()'s own, never where the run flushed; after a first write,
  //  so the 100 ms rule doesn't cut there)
  const res = async (code: string) => (await run("print('x')\n" + code)).filter((m) => m.stream).map((m) => [m.text.replace(/^x\n/, ""), !!m.result, !!m.joins]).filter((m) => m[0] !== "");
  assert.deepEqual(await res("print('p')\n1+1"), [["p\n", false, false], ["2\n", true, true]]);
  assert.deepEqual(await res("print('p', flush=True)\n1+1"), [["p\n", false, false], ["2\n", true, false]]);
  // (the first value joins the 'x' before it only if that was still held: not asserted)
  assert.deepEqual((await res("exec(compile('for i in [1, 2]:\\n i\\n', '<inner>', 'single'))\nprint('q')")).slice(1), [["2\n", true, true], ["q\n", false, true]]);
  assert.deepEqual((await res("import sys\nexec(compile('for i in [1, 2]:\\n i\\n sys.stdout.flush()\\n', '<inner>', 'single'))")).slice(1), [["2\n", true, false]]);
  const none = await run("x = 3");
  assert.ok(!none.some((m) => m.result || m.exception), "no value, no error: nothing marked");
});

test("SystemExit and stream bounds never cut a Unicode character in half", async () => {
  const run = await session();
  const [long] = await run("raise SystemExit('a'*4095 + '🚫🚫!')");
  const value = "a".repeat(4095) + "🚫… (2 more characters)";
  assert.equal(long.exception.evalue, value);
  assert.equal(long.text, "SystemExit: " + value + "\n");
  const [notes] = await run("e=SystemExit('bad'); e.add_note('a'*4091+'🚫x'); e.add_note('later'); raise e");
  assert.equal(notes.text, "SystemExit: bad\n" + "a".repeat(4091) + "🚫…\n");

  // The capture limit is measured in UTF-16 units, even on tagged stderr.
  const { notebookSession } = require("../src/notebook-session");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true, limit: { item: 14, run: 100, displays: 1 } });
  await s.ready;
  await s.handle({ id: 1, code: "print('a'*13+'🚫')" });
  await s.handle({ id: 2, code: "raise SystemExit('a🚫')" });
  assert.deepEqual(msgs.filter((m) => m.stream).map((m) => m.text), ["a".repeat(13), "SystemExit: a"]);
  assert.deepEqual(msgs.filter((m) => m.cut).map((m) => m.cut), ["item", "item"]);
});
