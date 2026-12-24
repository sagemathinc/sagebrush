// A display's budget (lib/_display_budget.py) is charged the exact length of
// what is shown: the LaTeX of a dict (its delimiters and every separator),
// the text of a container (its brackets), show()'s spaces, and the text of
// a value whose line overflowed before any user code ran (the runtime's
// repr, charged in full).  So output at the limit is shown, and one
// character more is refused with MemoryError before it is shown.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const cli = (...args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });

const LIMIT = "MemoryError displaying this value takes more than Sagebrush's";

test("the text of a value: the runtime's repr charged in full", () => {
  const out = cli("-c", `
import _display_budget as B, _pyjs_pretty
B.LIMITS['chars'] = 300
print(len(_pyjs_pretty.text([1] * 100)))
B.LIMITS['chars'] = 299
try:
    _pyjs_pretty.text([1] * 100)
except MemoryError as e:
    print(type(e).__name__, str(e)[:49])
`);
  assert.equal(out, "300\n" + LIMIT + "\n");
});

test("latex() of a dict and show() of a list: every delimiter and separator charged", () => {
  // \\left\\{0 : q...q, 1 : q...q\\right\\}: 25 characters beside the two pieces
  const out = cli("--sage", "-c", `
import _display_budget as B
class P:
    def __init__(self, k):
        self.k = k
    def _latex_(self):
        return 'q' * self.k
B.LIMITS['chars'] = 65535
print(len(latex({0: P(32755), 1: P(32755)})))
try:
    latex({0: P(32756), 1: P(32756)})
except MemoryError as e:
    print(type(e).__name__, str(e)[:49])
print(len(latex([P(65522)])), len(latex((P(65522),))))
try:
    latex([P(65523)])
except MemoryError as e:
    print(type(e).__name__, str(e)[:49])
class L(list):
    pass
B.LIMITS['chars'] = 65536
print(len(latex(L(['x' * 65516]))))
try:
    latex(L(['x' * 65517]))
except MemoryError as e:
    print(type(e).__name__, str(e)[:49])
B.LIMITS['chars'] = 1
show([])
print('after show')
`);
  // (a list subclass is its text: the repr's brackets charged, 65536 at the
  // limit; show([]) at one character shows nothing, and the cell goes on: the
  // display reports a formatter's MemoryError, as IPython reports one that
  // raises)
  assert.equal(out, ["65535", LIMIT, "65535 65535", LIMIT, "65536", LIMIT, "after show"].join("\n") + "\n");
});

test("the text shown is what is charged: IPython's form, a lone value, a vector's LaTeX, show()'s separators", () => {
  const out = cli("--sage", "-c", `
import _display_budget as B, _pyjs_pretty
from _sage_expr import Typeset
def at(limit, f):
    B.LIMITS['chars'] = limit
    try:
        return len(f())
    except MemoryError:
        return 'refused'
n = len(_pyjs_pretty.text([print]))
print(n, at(n, lambda: _pyjs_pretty.text([print])), at(n - 1, lambda: _pyjs_pretty.text([print])))
print(at(5, lambda: _pyjs_pretty.text([int])), at(4, lambda: _pyjs_pretty.text([int])))
print(at(8, lambda: _pyjs_pretty.text('abcdef')), at(7, lambda: _pyjs_pretty.text('abcdef')))
print(at(22, lambda: latex(vector([123, 456]))), at(21, lambda: latex(vector([123, 456]))))
print(at(9, lambda: Typeset(1, 2)._repr_latex_()), at(8, lambda: Typeset(1, 2)._repr_latex_()))
print(at(12, lambda: ''.join(Typeset(1, 2)._repr_mimebundle_()[k] for k in ('text/latex', 'text/plain'))), at(11, lambda: Typeset(1, 2)._repr_mimebundle_()))
`);
  const lines = out.trim().split("\n");
  const n = Number(lines[0].split(" ")[0]);
  assert.equal(lines[0], `${n} ${n} refused`);
  assert.deepEqual(lines.slice(1), ["5 refused", "8 refused", "22 refused", "9 refused", "12 refused"]);
});

test("a display shown inside a _latex_ is charged as well: the outer LaTeX is not charged less for it", () => {
  // (show(1) inside P._latex_, which returns 'abcde': both are built, 11
  // characters in all, so 10 is refused: the 5 of 'abcde', and show()'s
  // $$1$$ and its text)
  const out = cli("--sage", "-c", `
import _display_budget as B
class P:
    def _latex_(self):
        show(1)
        return 'abcde'
for n in [11, 10, 6]:
    B.LIMITS['chars'] = n
    try:
        r = latex(P())
        print('ok', n, r)
    except MemoryError as e:
        print('refused', n)
`);
  assert.deepEqual(out.split("\n").filter((l) => /^(ok|refused) /.test(l)), ["ok 11 abcde", "refused 10", "refused 6"]);
});

test("in the notebook, show() past its limit falls back to its text alone, never its LaTeX in a budget of its own", async () => {
  // (the bundle, $$1$$ and 1, is 6 characters: at 5 it is refused, and the value is then shown by its text, 1, as
  //  master shows it; its LaTeX is not tried again by itself, where it would fit and pass the limit with the text)
  const { notebookSession } = require("../src/notebook-session");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  let id = 0;
  const run = async (limit: number) => {
    const n = ++id;
    await s.handle({ id: n, code: `import _display_budget as B\nfrom sage_all import show\nB.LIMITS['chars'] = ${limit}\nshow(1)\nB.LIMITS['chars'] = 1 << 26` });
    const mine = msgs.filter((m) => m.id === n);
    const shown = mine.filter((m) => m.display).map((m) => Object.keys(JSON.parse(JSON.stringify(m.display))).filter((k) => k.startsWith("text/")).sort().join(",")).join(";");
    return { shown, out: mine.filter((m) => m.stream === "stdout").map((m) => m.text).join("") };
  };
  assert.deepEqual(await run(6), { shown: "text/latex,text/plain", out: "" });
  assert.deepEqual(await run(5), { shown: "", out: "1\n" });
  // (the same value displayed again at a higher limit: its earlier refusal is not kept)
  const n = ++id;
  await s.handle({ id: n, code: "import _display_budget as B\nfrom _sage_expr import Typeset\nfrom IPython.display import display\nt = Typeset(1)\nB.LIMITS['chars'] = 5\ndisplay(t)\nB.LIMITS['chars'] = 6\ndisplay(t)\nB.LIMITS['chars'] = 1 << 26" });
  const again = msgs.filter((m) => m.id === n && m.display).map((m) => Object.keys(JSON.parse(JSON.stringify(m.display))).filter((k) => k.startsWith("text/")).sort().join(","));
  assert.deepEqual(again, ["text/plain", "text/latex,text/plain"]);
  // (the refusal kept between them holds no traceback: not the refused render's frames, nor the text they built)
  const k = ++id;
  await s.handle({ id: k, code: "import _display_budget as B\nfrom _sage_expr import Typeset\nt = Typeset(1)\nB.LIMITS['chars'] = 5\ntry:\n    t._repr_mimebundle_()\nexcept MemoryError as e:\n    print(type(t._bundle_refused).__name__, t._bundle_refused.__traceback__ is None, t._bundle_refused is not e, t._bundle_refused.args == e.args)\nB.LIMITS['chars'] = 1 << 26" });
  const kept = msgs.filter((m) => m.id === k && m.stream === "stdout").map((m) => m.text).join("");
  assert.match(kept, /^\w*MemoryError True True True\n$/, kept);
  // (a MemoryError subclass whose __new__ takes other arguments: the refusal still kept, so the display stays within
  // its limit, the plain text alone)
  const q = ++id;
  await s.handle({ id: q, code: "import _display_budget as B\nfrom sage_all import show, latex\nclass QuotaError(MemoryError):\n    def __new__(cls, *, limit):\n        e = super().__new__(cls, 'quota')\n        e.limit = limit\n        return e\n    def __init__(self, *, limit):\n        MemoryError.__init__(self, 'quota')\nclass P:\n    def _latex_(self):\n        return 'x'\n    def __repr__(self):\n        try:\n            return str(latex(1))\n        except MemoryError:\n            raise QuotaError(limit=5)\nB.LIMITS['chars'] = 5\nshow(P())\nB.LIMITS['chars'] = 1 << 26" });
  const mine = msgs.filter((m) => m.id === q);
  const shown = mine.filter((m) => m.display).map((m) => Object.keys(JSON.parse(JSON.stringify(m.display))).filter((k) => k.startsWith("text/")).sort().join(",")).join(";");
  assert.deepEqual({ shown, out: mine.filter((m) => m.stream === "stdout").map((m) => m.text).join("") }, { shown: "", out: "1\n" }, JSON.stringify(mine));
});
