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
try:
    show([])
except MemoryError as e:
    print(type(e).__name__, str(e)[:49])
`);
  // (a list subclass is its text: the repr's brackets charged, 65536 at the limit)
  assert.equal(out, ["65535", LIMIT, "65535 65535", LIMIT, "65536", LIMIT, LIMIT].join("\n") + "\n");
});
