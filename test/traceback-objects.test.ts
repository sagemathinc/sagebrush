import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// Traceback objects and traceback's functions over them: every line of the cases as CPython 3.14 prints it (but for its
// caret lines, which aren't printed here), and what can't be known refused in words, never an empty list.
const TEST = __dirname + "/../../test/";
const CLI = __dirname + "/../src/cli.js";
const run = (exe: string, args: string[]) => {
  const r = spawnSync(exe, args, { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};

test("traceback objects: CPython's output", () => {
  const lines = (s: string) => s.replace(/\\n *[~^]+\\n/g, "\\n").split("\n").filter((l) => !/^\s*[~^]+\s*$/.test(l));
  const want = lines(run("python3", [TEST + "traceback_objects_cases.py"])), got = lines(run(process.execPath, [CLI, TEST + "traceback_objects_cases.py"]));
  assert.ok(want.length > 90);
  assert.deepEqual(got, want);
});

test("a traceback that can't be told is refused in words", () => {
  const code = `
import traceback
def say(label, f):
    try:
        print(label, f())
    except NotImplementedError as e:
        print(label, "refused:", str(e)[:200])
def deep(n):
    return 1 / 0 if n == 0 else deep(n - 1)
try:
    deep(400)
except ZeroDivisionError as e:
    far = e.__traceback__
say("deep", lambda: traceback.extract_tb(far))
say("deep line", lambda: far.tb_lineno)
once = ValueError("once")
for i in range(1000):
    try:
        raise once
    except ValueError:
        pass
say("many", lambda: traceback.format_tb(once.__traceback__))
def gen():
    try:
        yield 1
    except ValueError as e:
        say("thrown in", lambda: traceback.extract_tb(e.__traceback__))
        yield 2
g = gen()
next(g)
g.throw(ValueError("in"))
try:
    1 / 0
except ZeroDivisionError as e:
    tb = e.__traceback__
say("line now", lambda: tb.tb_frame.f_lineno)
say("lasti", lambda: tb.tb_lasti)
say("column", lambda: traceback.extract_tb(tb)[0].colno)
`;
  const out = run(process.execPath, [CLI, "-c", code]).trim().split("\n");
  assert.equal(out.length, 7);
  for (const l of out) assert.match(l, /^[a-z ]+ refused: \S.{20,}/);
});
