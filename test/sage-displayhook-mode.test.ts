import test from "node:test";
import assert from "node:assert/strict";

// Sage's display (lib/sage_all.py: matrices side by side, dicts with their
// keys sorted) is for Sage code only: Sage code calls its own hook
// (__pyjs_sage_displayhook__, src/compile.ts), which sage_all sets. Before,
// sage_all replaced the hook all code calls, for the whole process, so once
// a Sage cell had run, Python cells in every session showed Sage's display:
// a dict sorted, and a dict inside itself a RecursionError.

async function session() {
  const { notebookSession } = require("../src/notebook-session");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  let id = 0;
  return async (code: string, sage = false) => {
    const n = ++id;
    await s.handle({ id: n, code, sage });
    const of = (stream: string) => msgs.filter((m) => m.id === n && m.stream === stream).map((m) => m.text).join("");
    return { out: of("stdout"), err: of("stderr") };
  };
}

const PY: [string, string][] = [
  ["{2: 1, 1: 2}", "{2: 1, 1: 2}"],
  ["D = {1: 2}\nD[3] = D\nD", "{1: 2, 3: {...}}"],
  ["[{'b': 1, 'a': 2}]", "[{'b': 1, 'a': 2}]"],
];

async function pythonCells(run: (code: string, sage?: boolean) => Promise<{ out: string; err: string }>) {
  for (const [code, want] of PY) {
    const { out, err } = await run(code);
    assert.equal(err, "", code);
    assert.equal(out, want + "\n", code);
  }
  // (a Python list's elements: each __repr__ once, not Sage's side-by-side
  // check first)
  await run("class R:\n    n = 0\n    def __repr__(self):\n        R.n += 1\n        return 'R'");
  assert.equal((await run("[R(), R()]")).out, "[R, R]\n");
  assert.equal((await run("R.n")).out, "2\n");
}

test("after a Sage cell, Python cells keep Python's display, in its session and the next", async () => {
  // (sessions in one process run one after another: the newest has the
  // streams)
  const a = await session();
  // (a Sage cell first: sage_all loaded, its display set)
  assert.equal((await a("{2: 1, 1: 2}", true)).out, "{1: 2, 2: 1}\n");
  await pythonCells(a);
  // (Sage cells keep Sage's)
  assert.equal((await a("{'b': 1, 'a': 2}", true)).out, "{'a': 2, 'b': 1}\n");
  const b = await session();
  await pythonCells(b);
  assert.equal((await b("{2: 1, 1: 2}", true)).out, "{1: 2, 2: 1}\n");
  assert.equal((await b("{2: 1, 1: 2}")).out, "{2: 1, 1: 2}\n");
});

test("a Sage cell shows a dict inside itself as {...}, sorted, not a RecursionError", async () => {
  const run = await session();
  const { out, err } = await run("D = {2: 1}\nD[1] = D\nD", true);
  assert.equal(err, "");
  assert.equal(out, "{1: {...}, 2: 1}\n");
  const nested = await run("E = {2: {4: 0, 3: 0}}\nE[2][1] = E\nE", true);
  assert.equal(nested.err, "");
  assert.equal(nested.out, "{2: {1: {...}, 3: 0, 4: 0}}\n");
});

test("Sage displays a sequence class as a type even beside a sequence", async () => {
  const run = await session();
  const result = await run("v = Sequence([2, 3/5])\n(type(v), v)", true);
  assert.equal(result.err, "");
  assert.equal(result.out, "(<class 'sage.structure.sequence.Sequence_generic'>, [2, 3/5])\n");
});

// Sage 10.10 doctest display. A print() fixture alone misses wrapping.
test("Sage wraps lists of matrices in bottom-aligned groups and long vector lists by element", async () => {
  const run = await session();
  assert.equal((await run("MatrixSpace(GF(2), 2).list()", true)).out, `[
[0 0]  [1 0]  [0 1]  [0 0]  [0 0]  [1 1]  [1 0]  [1 0]  [0 1]  [0 1]
[0 0], [0 0], [0 0], [1 0], [0 1], [0 0], [1 0], [0 1], [1 0], [0 1],

[0 0]  [1 1]  [1 1]  [1 0]  [0 1]  [1 1]
[1 1], [1 0], [0 1], [1 1], [1 1], [1 1]
]
`);
  assert.equal((await run("[vector(row) for row in [[1,0,0,1,0], [0,1,0,0,1], [0,0,1,5,5], [3,6,5,4,2], [1,5,3,3,0]]]", true)).out, `[(1, 0, 0, 1, 0),
 (0, 1, 0, 0, 1),
 (0, 0, 1, 5, 5),
 (3, 6, 5, 4, 2),
 (1, 5, 3, 3, 0)]
`);
});

test("Sage display sorts a Python set but leaves Sage Set in enumeration order", async () => {
  const run = await session();
  const got = await run("s = [1, 3, 1, 2/3]\nset(s), Set(s)", true);
  assert.equal(got.err, "");
  assert.equal(got.out, "({2/3, 1, 3}, {1, 3, 2/3})\n");
});

test("Sage Set of a large range supports bounded access", async () => {
  const run = await session();
  const got = await run("s = Set(range(10^9))\nlen(s), s[-1], s[3:8:2], 42 in s", true);
  assert.equal(got.err, "");
  assert.equal(got.out, "(1000000000, 999999999, [3, 5, 7], True)\n");
});

test("unpacking symbolic subsets keeps the existing deterministic order", async () => {
  const run = await session();
  for (const [source, expected] of [
    ["SR.var('a,b,c')", "[(a, b), (a, c), (b, c)]"],
    ["QQ['a,b,c'].gens()", "[(b, a), (c, a), (c, b)]"],
  ]) {
    const got = await run(`[tuple(p) for p in Subsets(list(${source}), 2)]`, true);
    assert.equal(got.err, "");
    assert.equal(got.out, expected + "\n");
  }
});
