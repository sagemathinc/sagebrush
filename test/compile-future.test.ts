// compile() and the __future__ features: what a call's code inherits from its caller.
// The expected lines are CPython 3.14.10's.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const py = (src: string) => execFileSync(process.execPath, ["dist/src/cli.js", "-c", src], { encoding: "utf8" }).trim().split("\n");

test("code compiled through builtins.compile, exec or eval inherits its caller's string annotations", () => {
  const program = (first: string) => `${first}
import builtins, re
S = "def f(x: int): pass"
def show(run):
    d = {}
    run(d)
    print(d["f"].__annotations__)
show(lambda d: exec(compile(S, "x", "exec"), d))
show(lambda d: exec(builtins.compile(S, "x", mode="exec"), d))
show(lambda d: exec(builtins.compile(S, "x", "exec", dont_inherit=True), d))
show(lambda d: builtins.exec(S, d))
show(lambda d: builtins.exec(S, globals=d))
show(lambda d: (d.update(S=S), builtins.eval("exec(S)", d)))
class K:
    def compile(self, *a, **k): return a, k
print(K().compile(1, b=2), re.compile("a+").match("aab").group(), builtins.eval("1 + 1"), builtins.compile is compile)
`;
  const plain = "{'x': <class 'int'>}", text = "{'x': 'int'}", rest = ["((1,), {'b': 2}) aa 2 True"];
  assert.deepEqual(py(program("from __future__ import annotations")), [text, text, plain, text, text, text, ...rest]);
  assert.deepEqual(py(program("")), [plain, plain, plain, plain, plain, plain, ...rest]);
});
