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
