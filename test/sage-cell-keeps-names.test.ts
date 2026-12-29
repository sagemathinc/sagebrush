import test from "node:test";
import assert from "node:assert/strict";

// The first Sage cell of a notebook brings Sage's names in; a variable that a Python cell set before it stays what it is
// (issue #26942: x, e, n and N became Sage's own, without a word)
test("the first Sage cell keeps the variables of the Python cells before it", async () => {
  const { notebookSession } = require("../src/notebook-session");
  const msgs: any[] = [];
  const s = notebookSession((m: any) => msgs.push(m), { captureStreams: true });
  await s.ready;
  let id = 0;
  const cell = async (code: string, sage: boolean) => {
    msgs.length = 0;
    await s.handle({ id: ++id, code, sage });
    return msgs.map((m) => m.text ?? "").join("").trim();
  };
  assert.equal(await cell("from math import sqrt\nn = 7; e = 5; x = 3; N = 2; i = 4; keep = 9\ndef factor(k): return 'mine'", false), "");
  assert.equal(await cell("print(n, e, x, N, i, keep, x^2 + 1, factor(6), sqrt(4))", true), "7 5 3 2 4 9 10 mine 2.0");
  assert.equal(await cell("print(n, e, x, N, i, keep)", false), "7 5 3 2 4 9");
  // (every other name is Sage's, one that loads at its first use too; a deleted name is not brought back)
  assert.equal(await cell("print(pi, ZZ, EllipticCurve([0, 0, 1, -1, 0]).conductor(), 1/2)", true), "pi Integer Ring 37 1/2");
  assert.equal(await cell("reset('x'); print(x, n)", true), "x 7");
});
