import test from "node:test";
import assert from "node:assert/strict";

// A display's _repr_*_ formatters as IPython's DisplayFormatter runs them (Codex B21 F4, F7):
//   - in its order, HTML before SVG (a formatter may depend on another's effect);
//   - a formatter that raises is reported, its format left out, the others still tried and the cell going on;
//     NotImplementedError says it has no such format, quietly; KeyboardInterrupt still stops the cell.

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
    return { out: of("stdout"), err: of("stderr"), shown: msgs.filter((m) => m.id === n && m.display).map((m) => m.display) };
  };
}

test("formatters run in IPython's order: HTML before SVG", async () => {
  const run = await session();
  const r = await run(`calls = []
class C:
    def __init__(self): self.x = 0
    def __repr__(self): return 'PLAIN'
    def _repr_html_(self):
        calls.append('html'); self.x = 1
        return '<b>HTML</b>'
    def _repr_svg_(self):
        calls.append('svg')
        return '<svg xmlns="http://www.w3.org/2000/svg"><text>%s</text></svg>' % self.x
    def _repr_markdown_(self):
        calls.append('markdown')
        return '**md**'
from IPython.display import display
display(C())
print(calls)`);
  assert.equal(r.err, "");
  assert.equal(r.out, "['html', 'markdown', 'svg']\n", "the call order, IPython's");
  assert.match(r.shown[0]["image/svg+xml"], /<text>1<\/text>/, "the SVG saw what the HTML formatter did");
});

test("a formatter that raises is reported and left out; the other formats are shown and the cell goes on", async () => {
  const run = await session();
  const html = await run(`class C:
    def __repr__(self): return 'PLAIN'
    def _repr_html_(self): raise ValueError('formatter failed')
    def _repr_markdown_(self): return '**md**'
from IPython.display import display
display(C())
print('CONTINUED')`);
  assert.match(html.err, /ValueError: formatter failed/, "its traceback reported");
  assert.equal(html.out, "CONTINUED\n", "the cell went on");
  assert.equal(html.shown.length, 1);
  assert.equal(html.shown[0]["text/markdown"], "**md**", "the other format shown");
  assert.equal(html.shown[0]["text/plain"], "PLAIN");
  assert.ok(!("text/html" in html.shown[0]), "the failed format left out");
  const mb = await run(`class D:
    def __repr__(self): return 'PLAIN'
    def _repr_mimebundle_(self, **kw): raise ValueError('bundle failed')
    def _repr_html_(self): return '<i>ok</i>'
display(D())
print('AFTER')`);
  assert.match(mb.err, /ValueError: bundle failed/);
  assert.equal(mb.out, "AFTER\n");
  assert.equal(mb.shown[0]["text/html"], "<i>ok</i>", "a failed _repr_mimebundle_: the _repr_*_ methods still tried");
});

test("NotImplementedError is quiet; KeyboardInterrupt still stops the cell", async () => {
  const run = await session();
  const ni = await run(`class E:
    def __repr__(self): return 'PLAIN'
    def _repr_html_(self): raise NotImplementedError
    def _repr_latex_(self): return '$x$'
from IPython.display import display
display(E())
print('ON')`);
  assert.equal(ni.err, "", "nothing reported");
  assert.equal(ni.out, "ON\n");
  assert.equal(ni.shown[0]["text/latex"], "$x$");
  const ki = await run(`class K:
    def _repr_html_(self): raise KeyboardInterrupt
from IPython.display import display
display(K())
print('NOT REACHED')`);
  assert.match(ki.err, /KeyboardInterrupt/);
  assert.ok(!ki.out.includes("NOT REACHED"), "the cell stopped");
});
