import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// x[i, drop = TRUE] of a factor (lib/_rill/access.py _index_drop) reserves its new codes and its levels' work
// before making them: under a 64 KiB allowance a 50,000-element factor's f[drop = TRUE], f[, drop = TRUE] and
// f[ii, drop = TRUE] are refused, as codes[ii] of its plain codes is; with the normal allowance they run.

const CLI = __dirname + "/../src/cli.js";
const py = (src: string) => {
  const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 240000, maxBuffer: 16 << 20 });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};

const SETUP = `import json, _memguard
from _rill import access, mem
from _rill.factors import make
from _rill.values import RVector, Lang, sym, MISSING
n = 50000
f = make(list(range(1, n + 1)), [str(i) for i in range(1, n + 1)])
codes = RVector("integer", list(range(1, n + 1)))
ii = RVector("integer", list(range(1, n + 1)))
T = RVector("logical", [True])
call = Lang(sym("["), [])
def attempt(fn):
    try:
        out = fn()
        return ["ran", len(out.data)]
    except (MemoryError, _memguard.SagebrushMemoryError):
        return ["refused", 0]
cases = [lambda: access.index(None, call, [(None, codes), (None, ii)]),
         lambda: access.index(None, call, [(None, f), ("drop", T)]),
         lambda: access.index(None, call, [(None, f), (None, MISSING), ("drop", T)]),
         lambda: access.index(None, call, [(None, f), (None, ii), ("drop", T)])]
`;

test("a factor's x[i, drop = TRUE] is admitted like any index: refused under a 64 KiB allowance, run under the normal one", { timeout: 300000 }, () => {
  const [normal, tight] = JSON.parse(py(SETUP + "normal = [attempt(c) for c in cases]\n" +
    "mem._allowance = lambda: (65536 - mem.open_bytes(), None)\ntight = [attempt(c) for c in cases]\n" +
    "print(json.dumps([normal, tight]))\n"));
  assert.deepEqual(normal, [["ran", 50000], ["ran", 50000], ["ran", 50000], ["ran", 50000]]);
  assert.deepEqual(tight, [["refused", 0], ["refused", 0], ["refused", 0], ["refused", 0]]);
});
