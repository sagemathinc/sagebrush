// compile() and the __future__ features: what a call's code inherits from its caller, and barry_as_FLUFL (PEP 401).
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
show(lambda d: builtins.eval("exec(S)", {"S": S, **d}) or d.update(f=show))
class K:
    def compile(self, *a, **k): return a, k
print(K().compile(1, b=2), re.compile("a+").match("aab").group(), builtins.eval("1 + 1"), builtins.compile is compile)
`;
  const plain = "{'x': <class 'int'>}", text = "{'x': 'int'}", rest = ["{}", "((1,), {'b': 2}) aa 2 True"];
  assert.deepEqual(py(program("from __future__ import annotations")), [text, text, plain, text, text, ...rest]);
  assert.deepEqual(py(program("")), [plain, plain, plain, plain, plain, ...rest]);
});

test("barry_as_FLUFL, by the import and by compile()'s flag: <> is the inequality, != is refused", () => {
  assert.deepEqual(py(`
import __future__
F = __future__.barry_as_FLUFL.compiler_flag
def t(src, mode="eval", flags=0):
    try:
        c = compile(src, "x", mode, flags=flags)
        print(eval(c) if mode == "eval" else exec(c, {}))
    except SyntaxError as e: print(e.msg, e.lineno, e.offset, e.end_offset)
for s in ("1 <> 2", "1 <> 1", "1 <> 2 <> 3", "1 != 2", '"a" != 1', "1 == 2"): t(s, flags=F); t(s, flags=F) if s == "1 <> 2" else None
t("1 != 2")
t("from __future__ import barry_as_FLUFL\\nprint(1 <> 2)", "exec")
t("from __future__ import barry_as_FLUFL\\nprint(1 != 2)", "exec")
t("print(1 != 2)", "exec")
try: compile("1 <> 2", "x", "eval", flags=F | 0x400)
except NotImplementedError as e: print(e)
`), ["True", "True", "False", "True", "with Barry as BDFL, use '<>' instead of '!=' 1 3 5", "with Barry as BDFL, use '<>' instead of '!=' 1 5 7", "False",
    "True", "True", "None", "with Barry as BDFL, use '<>' instead of '!=' 2 9 11", "True", "None",
    "compile() to a tree (PyCF_ONLY_AST) with barry_as_FLUFL's flag is not supported"]);
});
