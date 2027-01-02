import test from "node:test";
import assert from "node:assert/strict";

// A display's _repr_*_ formatters as IPython's DisplayFormatter runs them (Codex B21 F4, F7):
//   - in its order, HTML before SVG (a formatter may depend on another's effect);
//   - a formatter that raises is reported, its format left out, the others still tried and the cell going on;
//     NotImplementedError says it has no such format, quietly; KeyboardInterrupt still stops the cell.
//   - and its lookup, its return value and text/plain (made first) the same.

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
    const seq = msgs.filter((m) => m.id === n && (m.stream || m.display)).map((m) => (m.display ? "display" : `${m.stream}:${m.text}`));
    return { out: of("stdout"), err: of("stderr"), shown: msgs.filter((m) => m.id === n && m.display).map((m) => JSON.parse(JSON.stringify(m.display))), seq };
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

// (and around each call, as IPython's formatters are: Codex review of the above, its Jupyter comparisons)
test("the lookup, the call's arguments, what it returns and text/plain are isolated too, text/plain first", async () => {
  const run = await session();
  const cls = (body: string) => `class C:\n    def __repr__(self): return 'PLAIN'\n${body}\nfrom IPython.display import display\ndisplay(C())\nprint('CONTINUED')`;
  // (a formatter looked up through a property that raises: none, quietly, as get_real_method finds none)
  for (const m of ["_repr_html_", "_repr_svg_", "_repr_json_", "_repr_mimebundle_"]) {
    const r = await run(cls(`    def _repr_markdown_(self): return '**KEEP**'\n    @property\n    def ${m}(self): raise ValueError('LOOKUP')`));
    assert.equal(r.err, "", `${m} by a property that raises: nothing reported`);
    assert.equal(r.out, "CONTINUED\n", m);
    assert.deepEqual(r.shown, [{ "text/plain": "PLAIN", "text/markdown": "**KEEP**" }], m);
  }
  // (_repr_mimebundle_ called with include and exclude, as IPython calls it: one without them raises TypeError, said,
  //  even if its body would raise KeyboardInterrupt)
  for (const body of ["raise ValueError('FAIL')", "raise KeyboardInterrupt('FAIL')"]) {
    const r = await run(cls(`    def _repr_markdown_(self): return '**KEEP**'\n    def _repr_mimebundle_(self): ${body}`));
    assert.match(r.err, /TypeError: .*include/, body);
    assert.equal(r.out, "CONTINUED\n", body);
    assert.deepEqual(r.shown, [{ "text/plain": "PLAIN", "text/markdown": "**KEEP**" }], body);
  }
  // (a return of the wrong type, a bundle's or a format's: left out with a FormatterWarning)
  const one = await run(cls(`    def _repr_mimebundle_(self, **kw): return 1\n    def _repr_html_(self): return '<b>KEEP</b>'`));
  assert.match(one.err, /FormatterWarning: application\/x-mimebundle formatter returned invalid type <class 'int'>/);
  assert.equal(one.out, "CONTINUED\n");
  assert.deepEqual(one.shown, [{ "text/plain": "PLAIN", "text/html": "<b>KEEP</b>" }]);
  const bad = await run(`class Bad:\n    def __str__(self): raise ValueError('STRINGIFY')\n` + cls(`    def _repr_html_(self): return Bad()\n    def _repr_markdown_(self): return '**KEEP**'`));
  assert.match(bad.err, /FormatterWarning: text\/html formatter returned invalid type <class '__main__.Bad'>/);
  assert.ok(!/STRINGIFY/.test(bad.err), "its str() never called");
  assert.deepEqual(bad.shown, [{ "text/plain": "PLAIN", "text/markdown": "**KEEP**" }]);
  const five = await run(cls(`    def _repr_html_(self): return 5\n    def _repr_markdown_(self): return '**KEEP**'`));
  assert.match(five.err, /FormatterWarning: text\/html formatter returned invalid type <class 'int'>/);
  assert.deepEqual(five.shown, [{ "text/plain": "PLAIN", "text/markdown": "**KEEP**" }]);
  // (a bundle's value whose str() raises: the cell stops, nothing shown, as Jupyter's kernel can't send it)
  const val = await run(`class Bad:\n    def __str__(self): raise ValueError('STRINGIFY')\n` + cls(`    def _repr_mimebundle_(self, **kw): return {'text/html': Bad(), 'text/markdown': '**KEEP**'}`));
  assert.match(val.err, /ValueError: STRINGIFY/);
  assert.equal(val.out, "", "the cell stopped");
  assert.deepEqual(val.shown, []);
  // (a FormatterWarning through warnings: recorded, ignored, or under an "error" filter raised (the cell stops))
  const W = (filter: string) => `from IPython.display import display\nimport warnings\nclass C:\n    def __repr__(self): return 'PLAIN'\n    def _repr_html_(self): return 42\n    def _repr_markdown_(self): return '**KEEP**'\nwith warnings.catch_warnings(record=True) as w:\n    warnings.simplefilter('${filter}')\n    display(C())\nprint('CONTINUED', [x.category.__name__ for x in w])`;
  const rec = await run(W("always"));
  assert.equal(rec.out, "CONTINUED ['FormatterWarning']\n", "recorded");
  assert.deepEqual(rec.shown, [{ "text/plain": "PLAIN", "text/markdown": "**KEEP**" }]);
  const ign = await run(W("ignore"));
  assert.equal(ign.err, "", "ignored");
  assert.equal(ign.out, "CONTINUED []\n");
  const err = await run(W("error"));
  assert.match(err.err, /FormatterWarning: text\/html formatter returned invalid type <class 'int'>/);
  assert.equal(err.out, "", "raised: the cell stopped");
  assert.deepEqual(err.shown, []);
  // (warned from IPython.core.formatters, as IPython's formatters warn: a filter naming the module display() is in
  // doesn't apply, and one naming the formatters does)
  const mod = (name: string) => W("always").replace("display(C())", () => `warnings.filterwarnings('ignore', module=r'^${name}$')\n    display(C())`);
  const other = await run(mod("IPython\\.display"));
  assert.equal(other.out, "CONTINUED ['FormatterWarning']\n", "a filter for IPython.display");
  assert.deepEqual(other.shown, [{ "text/plain": "PLAIN", "text/markdown": "**KEEP**" }]);
  const own = await run(mod("IPython\\.core\\.formatters"));
  assert.equal(own.out, "CONTINUED []\n", "a filter for IPython.core.formatters");
  assert.deepEqual(own.shown, [{ "text/plain": "PLAIN", "text/markdown": "**KEEP**" }]);
  // (the text names the object, as IPython's: a "default" filter, which says a text once, says each object's)
  const two = await run(`from IPython.display import display\nimport warnings\nclass C:\n    def __init__(self, name): self.name = name\n    def __repr__(self): return self.name\n    def _repr_html_(self): return 42\n    def _repr_markdown_(self): return '**KEEP**'\nwith warnings.catch_warnings(record=True) as w:\n    warnings.simplefilter('always')\n    warnings.filterwarnings('default', module=r'^IPython\\.core\\.formatters$')\n    display(C('FIRST'))\n    display(C('SECOND'))\nprint([str(x.message).rsplit(': ', 1)[1] for x in w])`);
  assert.equal(two.out, "['FIRST', 'SECOND']\n", "each object's warning said");
  assert.deepEqual(two.shown, [{ "text/plain": "FIRST", "text/markdown": "**KEEP**" }, { "text/plain": "SECOND", "text/markdown": "**KEEP**" }]);
  // (an object whose repr raises: named as IPython's _safe_repr names it)
  const unrepr = await run(cls(`    def __repr__(self): raise ValueError('NOREPR')\n    def _repr_html_(self): return 42\n    def _repr_markdown_(self): return '**KEEP**'`));
  assert.match(unrepr.err, /FormatterWarning: text\/html formatter returned invalid type <class 'int'> \(expected <class 'str'>\) for object: un-repr-able object \(ValueError\('NOREPR'\)\)/);
  assert.deepEqual(unrepr.shown, [{ "text/markdown": "**KEEP**" }]);
  // (the object's repr made in IPython.core.formatters, as IPython's _safe_repr: a warning __repr__ gives is that
  //  module's, and the exception it raises is still being handled while its own repr is made)
  const fromReprCode = `from IPython.display import display\nimport warnings\nclass C:\n    def __repr__(self):\n        warnings.warn('repr diagnostic', stacklevel=2)\n        return 'WARN_REPR'\n    def _repr_html_(self): return 42\nwith warnings.catch_warnings(record=True) as w:\n    warnings.simplefilter('ignore')\n    warnings.filterwarnings('always', category=FormatterWarning)\n    warnings.filterwarnings('always', module=r'^IPython\\.display$')\n    display(C())\nprint([x.category.__name__ for x in w])`.replace("import warnings", () => "import warnings\nfrom IPython.core.formatters import FormatterWarning");
  const fromRepr = await run(fromReprCode);
  assert.deepEqual(fromRepr.shown, [{ "text/plain": "WARN_REPR" }]);
  assert.equal(fromRepr.out, "['FormatterWarning']\n", "the repr's warning is IPython.core.formatters'");
  // (a stdout the caller replaced isn't flushed by the warning, as IPython's: its pending text stays pending)
  const redirected = await run(`import io, sys, warnings\nraw = io.BytesIO()\nw = io.TextIOWrapper(io.BufferedWriter(raw))\nfrom IPython.core.formatters import FormatterWarning\nfrom IPython.display import display\nclass C:\n    def __repr__(self): return 'PLAIN'\n    def _repr_html_(self): return 42\nold, sys.stdout = sys.stdout, w\ntry:\n    print('pending')\n    with warnings.catch_warnings():\n        warnings.simplefilter('error', FormatterWarning)\n        try:\n            display(C())\n        except FormatterWarning:\n            pass\n    before = raw.getvalue()\n    w.flush()\n    after = raw.getvalue()\nfinally:\n    sys.stdout = old\nprint(before, after)`);
  assert.equal(redirected.out, "b'' b'pending\\n'\n", redirected.err);
  // (IPython's frames above the repr: a warning it gives at a stacklevel of up to 5 is still IPython.core.formatters')
  const deep = await run(fromReprCode.replace("stacklevel=2", "stacklevel=4").replace("    def _repr_html_(self): return 42", () => "    def _repr_mimebundle_(self, **kw): return {'text/plain': 'WARN_REPR'}\n    def _repr_html_(self): return 42"));
  assert.equal(deep.out, "['FormatterWarning']\n", "stacklevel=4 is IPython.core.formatters' too");
  // (what the repr prints goes out before the warning, as IPython's kernel streams it)
  const order = await run(`print('BEGIN')\nclass C:\n    def __repr__(self):\n        print('REPR_STDOUT')\n        return 'PLAIN'\n    def _repr_mimebundle_(self, **kw): return {'text/plain': 'PLAIN'}\n    def _repr_html_(self): return 42\nfrom IPython.display import display\ndisplay(C())`);
  // (exactly: stdout's BEGIN and REPR_STDOUT, then the warning on stderr, then the display, nothing between)
  const kinds = order.seq.map((x: string) => (x === "display" ? "display" : x.slice(0, x.indexOf(":"))));
  const firstErr = kinds.indexOf("stderr"), firstShow = kinds.indexOf("display");
  assert.equal(order.seq.slice(0, firstErr).map((x: string) => x.slice(x.indexOf(":") + 1)).join(""), "BEGIN\nREPR_STDOUT\n", order.seq.join(" | "));
  assert.ok(kinds.slice(0, firstErr).every((k: string) => k === "stdout") && firstErr >= 1, order.seq.join(" | "));
  assert.match(order.seq.slice(firstErr, firstShow).join(""), /^stderr:.*FormatterWarning/, order.seq.join(" | "));
  assert.ok(kinds.slice(firstErr, firstShow).every((k: string) => k === "stderr") && firstShow === kinds.length - 1, order.seq.join(" | "));
  const active = await run(`import sys\nclass E(Exception):\n    def __repr__(self): return 'EXC_ACTIVE' if sys.exc_info()[1] is self else 'EXC_INACTIVE'\n` + cls(`    def __repr__(self): raise E()\n    def _repr_html_(self): return 42\n    def _repr_markdown_(self): return '**KEEP**'`));
  assert.match(active.err, /for object: un-repr-able object \(EXC_ACTIVE\)/);
  // (_ipython_display_ raising: said, and the value then shown by its formatters)
  const ipd = await run(cls(`    def _ipython_display_(self): raise ValueError('IPYTHON')\n    def _repr_html_(self): return '<b>KEEP</b>'`));
  assert.match(ipd.err, /ValueError: IPYTHON/);
  assert.equal(ipd.out, "CONTINUED\n");
  assert.deepEqual(ipd.shown, [{ "text/plain": "PLAIN", "text/html": "<b>KEEP</b>" }]);
  // (a __repr__ that raises: said, text/plain left out, the HTML shown; as a cell's value too)
  const rep = await run(`class C:\n    def __repr__(self): raise ValueError('PLAINFAIL')\n    def _repr_html_(self): return '<b>KEEP</b>'\nfrom IPython.display import display\ndisplay(C())\nprint('CONTINUED')\nC()`);
  assert.equal(rep.err.match(/ValueError: PLAINFAIL/g)?.length, 2, rep.err);
  assert.equal(rep.out, "CONTINUED\n");
  assert.deepEqual(rep.shown, [{ "text/html": "<b>KEEP</b>" }, { "text/html": "<b>KEEP</b>" }]);
  const only = await run(`class P:\n    def __repr__(self): raise ValueError('ONLY')\nP()\n`);
  assert.match(only.err, /ValueError: ONLY/);
  assert.equal(only.out, "", "nothing printed for it");
  // (text/plain made first: what the others see)
  const ord = await run(`calls = []\nclass C:\n    def __repr__(self):\n        calls.append('plain')\n        return 'PLAIN'\n    def _repr_html_(self):\n        calls.append('html')\n        return str(calls)\n    def _repr_svg_(self): return str(calls)\nfrom IPython.display import display\ndisplay(C())`);
  assert.equal(ord.err, "");
  assert.deepEqual(ord.shown, [{ "text/plain": "PLAIN", "text/html": "['plain', 'html']", "image/svg+xml": "['plain', 'html']" }]);
});

// (Jupyter tests review: a bundle _repr_mimebundle_ gave is a display even if it is text/plain alone, with its metadata;
//  a value answering every name (the canary) and a formatter that isn't callable give no format)
test("a text-only bundle from _repr_mimebundle_ is displayed; the canary and a non-callable give no format", async () => {
  const run = await session();
  const tp = await run(`class X:\n    def _repr_mimebundle_(self, **kw): return {'text/plain': 'TP'}\nfrom IPython.display import display\ndisplay(X())`);
  assert.deepEqual(tp.shown, [{ "text/plain": "TP" }], "displayed, not printed");
  assert.equal(tp.out, "");
  const md = await run(`class Y:\n    def _repr_mimebundle_(self, **kw): return ({'text/plain': 'TP'}, {'text/plain': {'k': 1}})\nY()`);
  assert.deepEqual(md.shown, [{ "text/plain": "TP" }]);
  assert.equal(md.out, "");
  const any = await run(`class A:\n    def __repr__(self): return 'PLAIN'\n    def __getattr__(self, name): return lambda *a, **k: '<b>any</b>'\nfrom IPython.display import display\ndisplay(A())`);
  assert.deepEqual(any.shown, [{ "text/plain": "PLAIN" }], "a value answering every name: no format but its text");
  assert.equal(any.err, "");
  assert.equal(any.out, "");
  const attr = await run(`class B:\n    _repr_html_ = '<b>s</b>'\n    def __repr__(self): return 'PLAIN'\nfrom IPython.display import display\ndisplay(B())`);
  assert.deepEqual(attr.shown, [{ "text/plain": "PLAIN" }], "_repr_html_ a str, not callable: not used");
  assert.equal(attr.err, "", "…and not called (nothing reported)");
  assert.equal(attr.out, "");
});

test("the Jupyter kernel: a value whose only formatter raises posts no execute_result", async () => {
  const { startKernel } = require("./kernel-harness");
  const k = await startKernel([]);
  try {
    const ms = await k.outputs("class P:\n    def __repr__(self): raise ValueError('ONLY')\nP()");
    assert.ok(!ms.some((m: any) => m.msg_type === "execute_result"), JSON.stringify(ms).slice(0, 400));
    assert.ok(ms.some((m: any) => m.msg_type === "stream" && /ValueError: ONLY/.test(m.content.text)), "the error said");
    const ok = await k.outputs("1+1");
    assert.ok(ok.some((m: any) => m.msg_type === "execute_result" && m.content.data["text/plain"] === "2"), "a value's result still posted");
  } finally {
    await k.stop();
  }
});

// (audit B1438: a JSON type's value is sent as JSON, as IPython's kernel sends `_repr_json_()`'s dict, not as its text)
test("the Jupyter kernel: a JSON display is sent as JSON, not as a string of it", async () => {
  const { startKernel } = require("./kernel-harness");
  const k = await startKernel([]);
  try {
    const ms = await k.outputs("class J:\n    def _repr_json_(self): return {'x': 1}\nJ()");
    const r = ms.find((m: any) => m.msg_type === "execute_result");
    assert.ok(r, JSON.stringify(ms).slice(0, 400));
    assert.deepEqual(r.content.data["application/json"], { x: 1 });
    const d = await k.outputs("from IPython.display import display\nclass J:\n    def _repr_json_(self): return [1, 'a']\ndisplay(J())");
    const shown = d.find((m: any) => m.msg_type === "display_data");
    assert.ok(shown, JSON.stringify(d).slice(0, 400));
    assert.deepEqual(shown.content.data["application/json"], [1, "a"]);
  } finally {
    await k.stop();
  }
});
