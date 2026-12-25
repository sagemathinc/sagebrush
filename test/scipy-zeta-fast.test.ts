import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const rows = (text: string): number[][] => text.trim().split("\n").map((line) =>
  line.slice(1, -1).split(", ").map((t) => t === "inf" ? Infinity : t === "-inf" ? -Infinity : Number(t)));

function ulp(x: number): number {
  const f = new Float64Array([Math.abs(x)]), u = new BigUint64Array(f.buffer);
  u[0]++;
  return f[0] - Math.abs(x);
}

// Rows allowed more than 1 ulp. The first four are next to a zero in q,
// where one ulp of q moves the value by 1e5 ulps or more; the bounds are
// a few times today's errors (26, 139, 6 and 2 ulps). The last two are
// ordinary values from expm1 and the scaled power, 3 ulps off.
const looser: Record<string, number> = {
  "3,-1.498777893295415": 60, "3,-36.49999625122338": 1000, "7,-10.499999999974134": 30, "5,-38.49999999983124": 20,
  "15,-34.497960683650554": 4, "1031,-5.50000000358814": 4,
};

test("real zeta agrees with the high-precision reference, scalar and array alike", () => {
  const cases = join(__dirname, "../../test/scipy_zeta_fast");
  // The driver itself checks the dispatch counter, that every calling form
  // gives the same bytes, identities and the work limits.
  const got = rows(execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), cases + ".py"], { encoding: "utf8" }));
  // (the reference's values, see the driver's header)
  const want = rows(readFileSync(cases + ".out", "utf8"));
  assert.equal(got.length, want.length);
  want.forEach((row, i) => {
    const y = got[i].pop()!, ref = row.pop()!;
    assert.deepEqual(got[i], row);
    if (!Number.isFinite(ref) || ref === 0) return assert.ok(Object.is(y, ref), `zeta(${row}) = ${y}, not ${ref}`);
    // (1 ulp from the smallest double would allow 0)
    assert.notEqual(y, 0, `zeta(${row}) = 0, not ${ref}`);
    // The reflection for x < 0 multiplies several rounded factors.
    const allowed = looser[String(row)] ?? (row[0] < 0 ? 4 : 1);
    assert.ok(Math.abs(y - ref) <= allowed * ulp(ref), `zeta(${row}) = ${y}, not ${ref}`);
  });
});

test("zeta admits its columns before beginning the array", async () => {
  const { notebookSession } = require("../src/notebook-session");
  const { ARRAY_LIMITS } = require("../src/runtime/numpy");
  const Obj = require("../src/runtime/object");
  const session = notebookSession(() => {}, { captureStreams: true });
  await session.ready;
  await session.handle({ id: 1, code: `
import numpy as np
import scipy.special as sc
x = np.full(32, 2.)
def attempt(nin):
    before = sc._zeta_fast[0]
    try:
        sc.zeta(x, x if nin == 2 else None)
    except MemoryError as exc:
        assert sc._zeta_fast[0] == before
        return str(exc)
    assert sc._zeta_fast[0] == before + 1
    return "ok"
` });
  const main = Obj.getattr(require("../src/runtime").R.importModule("__main__"), "__dict__");
  const attempt = Obj.callObj(Obj.getattr(main, "__getitem__"), ["attempt"]);
  const saved = ARRAY_LIMITS.bytes;
  try {
    for (const nin of [1, 2]) {
      const need = 32 * (nin + 2) * 16;
      ARRAY_LIMITS.bytes = need - 1;
      assert.match(Obj.callObj(attempt, [nin]), /^scipy\.special\.zeta needs .* of working memory/);
      ARRAY_LIMITS.bytes = need;
      assert.equal(Obj.callObj(attempt, [nin]), "ok");
    }
  } finally {
    ARRAY_LIMITS.bytes = saved;
  }
});
