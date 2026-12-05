import test from "node:test";
import assert from "node:assert/strict";

// A JSON MIME type's value in a display bundle is JSON, as Jupyter's is: a dict or a list from _repr_json_ or
// _repr_mimebundle_ is written through Python's json (None, True and quotes as JSON's), not its str(), which no JSON
// reader can take back (Codex B21 F5: {'value': 2, 'list': [None, True, 3]} was saved as that Python text).

async function session() {
  const { notebookSession } = require("../src/notebook-session");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  let id = 0;
  return async (code: string) => {
    const n = ++id;
    await s.handle({ id: n, code });
    const of = (stream: string) => msgs.filter((m) => m.id === n && m.stream === stream).map((m) => m.text).join("");
    return { err: of("stderr"), shown: msgs.filter((m) => m.id === n && m.display).map((m) => m.display) };
  };
}

test("a JSON MIME type's dict or list is shown as JSON: _repr_json_, _repr_mimebundle_ and a +json type", async () => {
  const run = await session();
  const want = { value: 2, list: [null, true, 3], "it's": "q" };
  const py = `{'value': 2, 'list': [None, True, 3], "it's": 'q'}`;
  const cases: [string, string, string][] = [
    ["_repr_json_", `class C:\n    def __repr__(self): return 'PLAIN'\n    def _repr_json_(self): return ${py}\nC()`, "application/json"],
    ["_repr_mimebundle_", `class C:\n    def _repr_mimebundle_(self, **kw): return {'application/json': ${py}, 'text/plain': 'PLAIN'}\nC()`, "application/json"],
    ["a +json type", `class C:\n    def _repr_mimebundle_(self, **kw): return {'application/vnd.custom+json': ${py}, 'text/plain': 'PLAIN'}\nC()`, "application/vnd.custom+json"],
  ];
  for (const [what, code, mime] of cases) {
    const { err, shown } = await run(code);
    assert.equal(err, "", what);
    assert.equal(shown.length, 1, what);
    assert.deepEqual(JSON.parse(shown[0][mime]), want, `${what}: ${mime} is JSON (${shown[0][mime]})`);
  }
});

test("a NaN or an infinity in a JSON value: its repr, a string, as Jupyter's message packer cleans it", async () => {
  const run = await session();
  const cases: [string, unknown][] = [
    ["{'x': float('nan')}", { x: "nan" }],
    ["[float('inf'), -float('inf'), 1.5, 'NaN', 'Infinity']", ["inf", "-inf", 1.5, "NaN", "Infinity"]],
    ["{'s': 'say NaN, -Infinity', 'n': [float('nan')]}", { s: "say NaN, -Infinity", n: ["nan"] }],
  ];
  for (const [py, want] of cases) {
    const { err, shown } = await run(`class C:\n    def _repr_mimebundle_(self, **kw): return {'application/json': ${py}, 'text/plain': 'PLAIN'}\nC()`);
    assert.equal(err, "", py);
    assert.deepEqual(JSON.parse(shown[0]["application/json"]), want, `${py}: ${shown[0]["application/json"]}`);
  }
});

test("a JSON value already text (IPython.display.JSON), other MIME types, and a value json can't write", async () => {
  const run = await session();
  const j = await run("from IPython.display import JSON\nJSON({'a': [1, None]})");
  assert.equal(j.err, "");
  assert.deepEqual(JSON.parse(j.shown[0]["application/json"]), { a: [1, null] }, "IPython.display.JSON's text is kept as it is");
  const o = await run("class C:\n    def _repr_mimebundle_(self, **kw): return {'text/plain': [1, None], 'application/json': {1, 2}}\nC()");
  assert.equal(o.err, "");
  assert.equal(o.shown[0]["text/plain"], "[1, None]", "a non-JSON MIME type's value: its str(), as before");
  assert.equal(o.shown[0]["application/json"], "{1, 2}", "a value json can't write (a set): its str(), the display not lost");
});
