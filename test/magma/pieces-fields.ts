import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

function run(input: string) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
}

test("prime fields and conjugates over the prime field", () => {
  const src: string[] = [], want: string[] = [];
  function check(expr: string, value = true) {
    src.push(expr + ";");
    want.push(String(value));
  }
  for (const [p, n] of [[2, 3], [3, 2], [5, 1], [7, 2]]) {
    src.push(`F := GF(${p},${n});`);
    check("IsPrimeField(F)", n === 1);
    check("Parent(One(F)) eq F");
    check("One(F) eq F!1");
    for (const x of ["F!0", "F!1", "Generator(F)", "Generator(F)+1"]) {
      src.push(`u := ${x};`);
      const orbit = Array.from({ length: n }, (_, j) => `u^${p ** j}`);
      check(`Frobenius(u) eq u^${p}`);
      check("IsIdempotent(u) eq (u eq 0 or u eq 1)");
      check(`Parent(AbsoluteTrace(u)) eq GF(${p})`);
      check(`Parent(AbsoluteNorm(u)) eq GF(${p})`);
      check(`(F!AbsoluteTrace(u)) eq (${orbit.join(" + ")})`);
      check(`(F!AbsoluteNorm(u)) eq (${orbit.join(" * ")})`);
    }
  }
  assert.deepEqual(run(src.join("\n") + "\n").trim().split("\n"), want);
});

test("unsettled field signatures pass through catch", () => {
  const pending = [
    "Frobenius(GF(8))", "AbsoluteTrace(3)", "AbsoluteNorm(2)",
    "One(Rationals())", "IsIdempotent(Integers()!3)", "IsPrimeField(Rationals())",
    "Frobenius(w)", "AbsoluteTrace(w)", "AbsoluteNorm(w)",
  ];
  const source = pending.map(expr => `try v := ${expr}; print "answered"; catch e print "caught"; end try;`);
  const text = run("P<t> := PolynomialRing(GF(3)); E<w> := ext<GF(3) | t^2+1>;\n" + source.join("\n") + "\n");
  assert.doesNotMatch(text, /^(answered|caught)$/m);
  assert.equal((text.match(/not\s+supported\s+yet/g) || []).length, pending.length, text);
});
