import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// scan() of Rill, Sagebrush's R mode: what it costs.  A long line read in pieces takes no longer than short lines do,
// and what a read builds is reserved before it is built (design/rill.md §8.5).

const CLI = __dirname + "/../src/cli.js";

function run(src: string): string[] {
  const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 240000 });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim().split("\n");
}

// (each step once copied the rest of its line: 400 steps in a line of 2 MB cost over ten times those in short lines)
test("scan() reads a long line in pieces as fast as short lines", { timeout: 300000 }, () => {
  const src = `
import time, _rill
def seconds(sep, code):
    _rill.reset()
    assert _rill.run_cell('k <- textConnection(paste(rep("1 2", 500000), collapse = "%s"))' % sep) == 0
    best = 1e9
    for _ in range(3):
        t = time.perf_counter()
        assert _rill.run_cell(code) == 0
        best = min(best, time.perf_counter() - t)
    return best
for code in ('for (i in 1:400) x <- scan(k, n = 1, quiet = TRUE)',
             'for (i in 1:400) x <- scan(k, "", n = 1, quiet = TRUE)'):
    short, long = seconds("\\\\n", code), seconds(" ", code)
    print("ok" if long < 4 * short + 0.05 else "long line: %.3f s, short lines: %.3f s" % (long, short))
`;
  assert.deepEqual(run(src), ["ok", "ok"]);
});

// (one call: each field, and each piece of a quoted one, once looked at its whole line, 0.6 ms for 1 MB on Sagebrush's
// engine. 4000 fields and 2 MB of blanks, all in one line or each field in its own)
test("scan() reads a whole long line as fast as short lines", { timeout: 300000 }, () => {
  const src = `
import time, _rill
def seconds(field, sep, code):
    _rill.reset()
    make = 'x <- paste0(strrep("%s%s", 4000), strrep(" ", 2000000))' % (field, sep)
    assert _rill.run_cell(make) == 0
    best = 1e9
    for _ in range(3):
        assert _rill.run_cell('k <- textConnection(x)') == 0
        t = time.perf_counter()
        assert _rill.run_cell(code) == 0
        best = min(best, time.perf_counter() - t)
        assert _rill.run_cell('stopifnot(length(r) >= 4000); close(k)') == 0
    return best
for field, sep, options in (("12", " ", ''), ("12", " ", ', what = ""'), ("'a b'", " ", ', what = ""'),
                            ("12", ",", ', sep = ","'), ("12", ",", ', what = "", sep = ","'),
                            ("'a,b'", ",", ', what = "", sep = ","'), ("a'b'c'd'", ",", ', what = "", sep = ","')):
    code = "r <- scan(k, quiet = TRUE%s)" % options
    short, long = seconds(field, "\\\\n", code), seconds(field, sep, code)
    print("ok" if long < 4 * short + 0.05 else "%s: long line %.3f s, short lines %.3f s" % (code, long, short))
`;
  assert.deepEqual(run(src), Array(7).fill("ok"));
});

// (an allowance a little above the input: what each call builds beside it is refused, and runs with enough)
test("scan() reserves its pieces, its result, that list's growth and na.strings", { timeout: 300000 }, () => {
  const src = `
import _rill
from _rill import mem
calls = [('x <- paste0("\\'", strrep("\\\\\\\\\\'", 40000), "\\'")', 'n <- nchar(scan(text = x, what = "", quiet = TRUE))'),
         ('x <- strrep("1 ", 40000)', 'n <- length(scan(text = x, quiet = TRUE))'),
         ('x <- strrep("T ", 100000)', 'n <- length(scan(text = x, what = NA, quiet = TRUE))'),
         ('x <- as.character(1:10000)', 'n <- length(scan(text = "1 2", na.strings = x, quiet = TRUE))')]
for make, call in calls:
    out = []
    for room in (2200000, 1 << 30):
        _rill.reset()
        mem._allowance = lambda: ((1 << 30) - mem.open_bytes(), None)
        assert _rill.run_cell(make) == 0
        mem._allowance = lambda room=room: (max(0, room - mem.open_bytes()), None)
        out += [_rill.run_cell(call), mem.open_bytes()]
    _rill.run_cell('cat(n, "")')
    print(*out)
`;
  assert.deepEqual(run(src), ["40000 1 0 0 0", "40000 1 0 0 0", "100000 1 0 0 0", "2 1 0 0 0"]);
});

// (a skipped field of blanks once ran on over all the blanks behind it, and a number with a wrong end was tried at every
// split of its digits: both took time by the square of the length)
test("scan() passes over blank columns and long wrong numbers in one go", { timeout: 300000 }, () => {
  const src = `
import time, _rill
def seconds(make, code):
    _rill.reset()
    assert _rill.run_cell(make) == 0
    best = 1e9
    for _ in range(3):
        t = time.perf_counter()
        assert _rill.run_cell(code) == 0
        best = min(best, time.perf_counter() - t)
    return best
code = 'r <- scan(text = x, sep = " ", what = list(NULL, ""), quiet = TRUE)'
short, long = seconds('x <- strrep("  \\\\n", 64000)', code), seconds('x <- strrep("  ", 64000)', code)
print("ok" if long < 4 * short + 0.05 else "skipped columns: long line %.3f s, short lines %.3f s" % (long, short))
for what in ("0L", "0"):
    code = 'r <- tryCatch(scan(text = x, what = %s, quiet = TRUE), error = function(e, ...) nchar(conditionMessage(e))); stopifnot(r == 999)' % what
    short, long = [seconds('x <- paste0(strrep("0", %d), "x")' % n, code) for n in (32000, 256000)]
    print("ok" if long < 16 * short + 0.05 else "%s: 256000 zeros %.3f s, 32000 zeros %.3f s" % (what, long, short))
`;
  assert.deepEqual(run(src), ["ok", "ok", "ok"]);
});

test("readLines() reserves what is left of a line, scan() its columns", { timeout: 300000 }, () => {
  const src = `
import _rill
from _rill import mem
def ran(make, call, room):
    _rill.reset()
    mem._allowance = lambda: ((1 << 30) - mem.open_bytes(), None)
    assert _rill.run_cell(make) == 0
    mem._allowance = lambda: (max(0, room - mem.open_bytes()), None)
    return _rill.run_cell(call), mem.open_bytes()
rest = 'f <- textConnection(paste0(strrep("a", 600000), " b")); invisible(scan(f, "", n = 1, quiet = TRUE))'
print(*ran(rest, 'stopifnot(readLines(f) == "b")', 2200000))
line = 'f <- textConnection(paste0("b ", strrep("a", 3000000))); invisible(scan(f, "", n = 1, quiet = TRUE))'
print(*ran(line, 'x <- readLines(f)', 2200000))
for room in (5000000, 1 << 30):
    print(*ran('w <- rep(list(0), 20000)', 'r <- scan(text = "", what = w, quiet = TRUE)', room))
`;
  assert.deepEqual(run(src), ["0 0", "1 0", "1 0", "0 0"]);
});
