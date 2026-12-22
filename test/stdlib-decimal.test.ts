import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const cli = join(__dirname, "../src/cli.js");
const cases = join(__dirname, "../../test/decimal_b1025_cases.py");

test("decimal import, context, signals and conversions match CPython 3.14.10 (B1025)", () => {
  const result = execFileSync(process.execPath, [cli, cases], { encoding: "utf8", timeout: 30000 });
  assert.equal(result, readFileSync(cases.replace(/\.py$/, ".out"), "utf8"));
});

test("decimal: integer quotients and powers, Context dispatch, operand truthiness, comparisons, signal dicts and IEEEContext as the C module (B2041)", () => {
  const b2041 = join(__dirname, "../../test/decimal_b2041_cases.py");
  const result = execFileSync(process.execPath, [cli, b2041], { encoding: "utf8", timeout: 60000 });
  assert.equal(result, readFileSync(b2041.replace(/\.py$/, ".out"), "utf8"));
});

test("decimal: a negative power's exact-reciprocal test takes a fixed number of big-int steps, none past the precision", () => {
  // (the steps are counted, not timed: one per factor of 2 or 5 would be hundreds)
  const code = [
    "import _pydecimal as d",
    "steps = 0",
    "class N(int):",
    "    pass",
    "def counted(name):",
    "    real = getattr(int, name)",
    "    def op(self, *args):",
    "        global steps",
    "        steps += 1",
    "        r = real(self, *args)",
    "        return N(r) if type(r) is int else r",
    "    return op",
    "for name in ('__mod__', '__floordiv__', '__rfloordiv__', '__divmod__', '__and__', '__neg__', '__rshift__', '__mul__'):",
    "    setattr(N, name, counted(name))",
    "real, reads = d._dint, 0",
    "def dint(v):",
    "    global reads",
    "    reads += 1",
    "    return N(real(v))",
    "def run(v, prec):",
    "    global steps, reads",
    "    x, c = d.Decimal(v), d.Context(prec=prec, traps=[])",
    "    steps = reads = 0",
    "    d._dint = dint",
    "    try:",
    "        r = d._exact_reciprocal(x, c)",
    "    finally:",
    "        d._dint = real",
    "    return r is not None, reads > 0, steps < 12",
    "print(run(2**3000, 28), run(10**3000, 28), run(5**3000, 28))",
    "print(run(2**3000, 1000), run(3 * 2**900, 1000), run(3 * 5**900, 1000))",
    "print(run(2**900, 1000), run(5**900, 1000), run(10**900, 1000))",
  ].join("\n");
  const result = execFileSync(process.execPath, [cli, "-c", code], { encoding: "utf8", timeout: 30000 });
  assert.equal(result, [
    "(False, False, True) (False, False, True) (False, False, True)",
    "(False, True, True) (False, True, True) (False, True, True)",
    "(True, True, True) (True, True, True) (True, True, True)",
    "",
  ].join("\n"));
});

test("decimal refuses digit expansion against the session heap allowance", () => {
  const code = [
    "from decimal import Decimal",
    "import sys",
    "for f in (lambda: int(Decimal('1e1000000000')),",
    "          lambda: Decimal('1e-1000000000').as_integer_ratio(),",
    "          lambda: format(Decimal('1e1000000000'), 'f'),",
    "          lambda: format(Decimal('1'), '01000000000,f')):",
    "    try:",
    "        f()",
    "        print('allocated')",
    "    except MemoryError as e:",
    "        print(type(e).__name__, e.need_bytes > e.limit_bytes,",
    "              e.limit_bytes == sys._sagebrush_heap_limit // 4, e.fixed)",
    "print(int(Decimal('0e1000000000')), Decimal('1e1000000000').adjusted())",
  ].join("\n");
  for (const heap of [128, 4096]) {
    const result = spawnSync(process.execPath, [`--max-old-space-size=${heap}`, cli, "-c", code], {
      encoding: "utf8", timeout: 30000,
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, "SagebrushMemoryError True True False\n".repeat(4) + "0 1000000000\n");
  }
});

test("decimal's fractional grouping is admitted against the session heap allowance, as the integer grouping", () => {
  // (CPython: 18666668 characters; at 128 MiB the grouped copy is refused, not a heap OOM, and the
  // ungrouped one still fits; at 4096 MiB both are made)
  const code = [
    "from decimal import Decimal",
    "for spec in ('.14000000f', '.14000000_f', '.14000000,f'):",
    "    try:",
    "        print(spec, len(format(Decimal('1'), spec)))",
    "    except MemoryError as e:",
    "        print(spec, type(e).__name__, e.need_bytes > e.limit_bytes)",
  ].join("\n");
  const want: Record<number, string> = {
    128: ".14000000f 14000002\n.14000000_f SagebrushMemoryError True\n.14000000,f SagebrushMemoryError True\n",
    4096: ".14000000f 14000002\n.14000000_f 18666668\n.14000000,f 18666668\n",
  };
  for (const heap of [128, 4096]) {
    const result = spawnSync(process.execPath, [`--max-old-space-size=${heap}`, cli, "-c", code], {
      encoding: "utf8", timeout: 120000,
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, want[heap]);
  }
});
