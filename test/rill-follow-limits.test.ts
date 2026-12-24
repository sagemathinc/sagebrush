import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// Rill's own matcher for regular expressions (lib/_rill/rxfollow.py): what it holds is reserved before it is made, and
// each search counts against the limit of a call (design/rill.md §8.5).

const CLI = __dirname + "/../src/cli.js";

function run(src: string): string[] {
  const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 240000 });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim().split("\n");
}

test("the matcher's tables are made after their reservation", { timeout: 300000 }, () => {
  const src = `
import _rill
from _rill import mem
_rill.run_cell('x <- grepl("(a+)+$", "a")')
from _rill import rxfollow
made, Reading = [], rxfollow.Reading
def reading(*args):
    made.append(mem.open_bytes())
    return Reading(*args)
rxfollow.Reading = reading
for call in ('grepl("((a?a){150}){10}", "a")', 'sub("a?(ab)?", "-", "ab")', 'gsub("a?(a,)?", "-", "a,a")',
             'regexpr("a?(ab)?", "ab")', 'gregexpr("a?(a,)?", "a,a")', 'strsplit("a,a", "(,|,a?,)")',
             'grep("(a+)+$", "a")', 'grepl("(a+)+$", c(NA, ""))'):
    for room in (2000000, 1 << 30):
        made.clear()
        mem._allowance = lambda room=room: (max(0, room - mem.open_bytes()), None)
        status = _rill.run_cell("x <- " + call)
        # (too little room: refused with nothing made; enough: made once, with its 40 MB reserved)
        print(status, "made" if made and min(made) >= rxfollow.HELD_BYTES else "early" if made else "none", mem.open_bytes())
`;
  assert.deepEqual(run(src), Array(8).fill(["1 none 0", "0 made 0"]).flat());
});

test("a search that finds nothing counts too", { timeout: 300000 }, () => {
  const src = `
import _rill
from _rill import rxfollow
from _rill.regex import _Parser
f = rxfollow.Follower(_Parser("(a+)+$", False, False, (), "grepl()").parse(), False, 1, "grepl()")
s = "b" * 100000
f.search(s)
first, left = rxfollow.MAX_READ - f.left, f.left
for _ in range(100):
    f.search(s)
print(first > len(s), left - f.left == 100 * (rxfollow.EACH + len(s) // rxfollow.PLACES))
_rill.run_cell('x <- rep(strrep("b", 100000), 500); cat(sum(grepl("(a+)+$", x)), "")')
rxfollow.MAX_READ = 200000
print(_rill.run_cell('y <- grepl("(a+)+$", x[1:100])'), _rill.run_cell('y <- grepl("(a+)+$", x)'))
`;
  assert.deepEqual(run(src), ["true true".replace(/t/g, "T"), "0 0 1"]);
});
