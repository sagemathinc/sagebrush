import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CLI = join(__dirname, "..", "src", "cli.js");
const run = (source: string) => spawnSync(process.execPath, [CLI, "--magma"], {
  input: source, encoding: "utf8", timeout: 60_000,
});

test("function fields: unsupported constant fields and metadata are refused without losing the session", () => {
  const r = run([
    "E<a> := GF(9); FunctionField(E);",
    "FunctionField(Rationals(), 2);",
    "Z<z> := FunctionField(Integers()); BaseField(Z);",
    "Z.0; Z.2;",
    "1;",
  ].join("\n") + "\n");
  assert.equal(r.signal, null);
  const flat = r.stdout.replace(/\s+/g, " ");
  assert.match(flat, /FunctionField over a non-prime finite field waits for R0b/);
  assert.match(flat, /FunctionField in more than one variable waits for the separate RM stage/);
  assert.match(flat, /Rational function field is not defined over a field/);
  assert.equal((flat.match(/should be in the range \[1\.\.1\]/g) ?? []).length, 2);
  assert.match(r.stdout, /\n1\n$/);
  assert.doesNotMatch(r.stdout + r.stderr, /Traceback|TypeError|AttributeError/);
});

test("rational functions of any size: no limits of their own on degree, coefficients, exponent or work", () => {
  const r = run([
    "F<x> := FunctionField(Rationals()); P<t> := PolynomialRing(Rationals());",
    "x^300; Degree(F!(t^2000 + 1)); Degree(F!(2^65536)); Degree((F!2)^4097); Degree((x/(x + 1))^3000);",
    // (a sum of 60 fractions, refused before)
    "s := &+[1/(x + i) : i in [1..60]]; Degree(s); Evaluate(s, 0) eq &+[1/i : i in [1..60]];",
    "#PartialFractionDecomposition(1/&*[x + i : i in [1..60]]);",
    "G<u> := FunctionField(GF(7)); f := (u^2000 + u + 1)/(u^1999 + 3); Degree(f + f^2);",
  ].join("\n") + "\n");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout, "x^300\n2000\n0\n0\n3000\n60\ntrue\n60\n3998\n");
});

test("a power too large to hold is an explained error, and the session goes on", () => {
  const r = run("F<x> := FunctionField(Rationals());\ny := x^(10^9);\ny := (x + 1)^(10^9);\nx;\n");
  assert.equal(r.signal, null);
  // (the memory left decides: 10^9 coefficients need 33 GB for x^(10^9), 97 GB for (x + 1)^(10^9))
  assert.equal((r.stdout.match(/Not enough memory for this computation\.\s+A power of degree 1000000000 of a polynomial needs about/g) ?? []).length, 2);
  assert.match(r.stdout, /\nx\n$/);
  assert.doesNotMatch(r.stdout + r.stderr, /Traceback|RangeError/);
});

// (run as the launcher runs it, bin/sagebrush.cjs: a Worker, the interrupt flag set by the launcher's thread at SIGINT)
const boot = (file: string) => `
const { Worker } = require("node:worker_threads");
let intr = null;
process.on("SIGINT", () => { if (intr) { Atomics.or(intr, 0, 1); Atomics.notify(intr, 0); } });
const w = new Worker(${JSON.stringify(`require(${JSON.stringify(CLI)});`)}, { eval: true, stdout: true, stderr: true,
  workerData: { sagebrushCli: { argv: ${JSON.stringify(["--magma", file])}, limits: null, entry: ${JSON.stringify(CLI)} } } });
w.on("message", (m) => { if (m && m.interrupt) intr = new Int32Array(m.interrupt); });
w.on("exit", (c) => { process.exitCode = c; });`;

for (const [what, long] of [
  ["sum", "y := &+[1/(x^3 + i) : i in [1..100000]];"],
  ["power", "for i in [1..100000] do y := ((x^400 + x + 1)/(x^399 + 3))^10; end for;"],
  ["partial fraction decomposition", "y := PartialFractionDecomposition(1/&*[x^5 + i : i in [1..400]]);"],
] as const) {
  test(`Stop during a long ${what} of rational functions ends it`, async () => {
    const dir = mkdtempSync(join(tmpdir(), "function-fields-"));
    const file = join(dir, "long.m");
    writeFileSync(file, `F<x> := FunctionField(Rationals());\n"begun";\n${long}\n"finished";\n`);
    const p = spawn(process.execPath, ["-e", boot(file)], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "", sent = false;
    // (a guard against a hang, not a bound)
    const guard = setTimeout(() => p.kill("SIGKILL"), 300_000);
    p.stdout.on("data", (d) => {
      out += d;
      if (!sent && out.includes("begun")) {
        sent = true;
        setTimeout(() => p.kill("SIGINT"), 1500);
      }
    });
    p.stderr.on("data", (d) => (out += d));
    const signal = await new Promise<string | null>((res) => p.on("close", (_c, s) => res(s)));
    clearTimeout(guard);
    rmSync(dir, { recursive: true });
    assert.equal(signal, null, out);
    assert.ok(out.startsWith("begun\n") && out.endsWith("KeyboardInterrupt\n"), out);
  });
}

test("zero degrees and integer presentations match Magma", () => {
  const r = run([
    "F<x> := FunctionField(Rationals()); f := (x^2+1)/(x-1);",
    "Degree(F!0); Degree(Derivative(F!7)); Degree(f-f);",
    "Degree(x/(x+1) - x/(x+1));",
    "K<t> := FunctionField(GF(5)); Degree(K!0);",
    "Z<z> := FunctionField(Integers()); q := 1/(2*z+1); q; Derivative(q);",
    "(123456789012345678901234567890123456789012345678901234567890123456789*z+1)/(z+1);",
  ].join("\n") + "\n");
  assert.equal(r.signal, null);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^-1\n-1\n-1\n-1\n-1\n/m);
  assert.match(r.stdout, /1\/\(2\*z \+ 1\)\n-2\/\(4\*z\^2 \+ 4\*z \+ 1\)\n/);
  assert.match(r.stdout,
    /123456789012345678901234567890123456789012345678901234567890123456789\*z \+ 1\)\/\(z\n    \+ 1\)\n$/);
});

test("two names of one field are one field, renamed together", () => {
  const r = run([
    "P<t> := PolynomialRing(Rationals()); F<x> := FunctionField(Rationals());",
    "G<y> := RationalFunctionField(Rationals());",
    "F eq G; F.1; G.1; x; y; t;",
  ].join("\n") + "\n");
  assert.equal(r.stdout, "true\ny\ny\ny\ny\nt\n");
});

test("the bounded parent cache churns while live canonical identities survive", () => {
  // 65 prime-field parents fill and then churn the 64-entry strong LRU.
  // Keeping every handle live exercises the separate weak identity registry.
  const primes = [
    2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53,
    59, 61, 67, 71, 73, 79, 83, 89, 97, 101, 103, 107, 109, 113,
    127, 131, 137, 139, 149, 151, 157, 163, 167, 173, 179, 181, 191,
    193, 197, 199, 211, 223, 227, 229, 233, 239, 241, 251, 257, 263,
    269, 271, 277, 281, 283, 293, 307, 311, 313,
  ];
  const r = run([
    // Model the 4 MiB prior-value allowance while the cache is populated.
    'old := "x"^4194304;',
    `primes := [${primes.join(",")}];`,
    "Fs := [ FunctionField(GF(p)) : p in primes ];",
    "Fs[1] eq FunctionField(GF(2));",
    "P<t> := PolynomialRing(Rationals()); F<x> := FunctionField(Rationals());",
    "Degree(F!(t^127 + 1));",
    "Degree(F!(t + 1));",
    "#old;",
  ].join("\n") + "\n");
  assert.equal(r.signal, null);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^true\n127\n/m);
  assert.match(r.stdout, /\n1\n4194304\n$/);
});

test("a matrix without entries keeps its shape beside a rational function", () => {
  // (Magma 2.18-5 refuses a matrix that isn't square beside a fraction; the shape is the mathematical one)
  const r = run([
    "P<t> := PolynomialRing(Rationals()); q := 1/t; M := Matrix(Rationals(), 0, 3, []); N := Matrix(Rationals(), 3, 0, []);",
    "[Ncols(M*q), Ncols(q*M), Ncols(M/q), Nrows(M*q)];",
    "[Nrows(N*q), Nrows(q*N), Nrows(N/q), Ncols(N*q)];",
    "K := M*Matrix(3, 2, [q, q, q, q, q, q]); [Nrows(K), Ncols(K)];",
  ].join("\n") + "\n");
  assert.equal(r.stdout, "[ 3, 3, 3, 0 ]\n[ 3, 3, 3, 0 ]\n[ 0, 2 ]\n", r.stderr);
});
