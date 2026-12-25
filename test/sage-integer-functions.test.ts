// next_prime, previous_prime, factorial and valuation with integers and with
// arguments of about a hundred other kinds, against Sage 10.10's printed
// answers (test/sage-integer-functions/data.py; what differs on purpose, with
// its reason, is in diffs.py), and checks that need no Sage: identities,
// correct rounding, no silent cut to an integer, bounds before big products.
import { describe, test } from "node:test";
import * as assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";

const DIR = join(__dirname, "..", "..", "test", "sage-integer-functions");
const CLI = join(__dirname, "..", "src", "cli.js");
const PARTS = ["documented", "identities", "proofs", "signature", "literals", "residues", "no_cut", "inexact", "cost", "next_prime", "previous_prime", "factorial", "valuation", "(", "integers"];

describe("integer functions of other numbers", { concurrency: 4 }, () => {
 for (const part of PARTS) {
  test(part === "(" ? "methods" : part, async () => {
    const { stdout } = await promisify(execFile)(process.execPath, [CLI, "--sage", "cases.sage"],
      { cwd: DIR, encoding: "utf8", timeout: 300000, maxBuffer: 1 << 26, env: { ...process.env, PART: part } });
    // (a grid: "grid NAME: 95 same, 20 same error ..., 0 FAILED"; the others: "NAME: 40 checks, 0 failed")
    const m = /^(?:grid .*?: (\d+) same.*, (\d+) FAILED|.*?: (\d+) checks, (\d+) failed)/m.exec(stdout);
    assert.ok(m, stdout.slice(-2000));
    assert.equal(m![2] ?? m![4], "0", stdout.slice(-4000));
    assert.ok(Number(m![1] ?? m![3]) >= (part === "residues" ? 5 : 20), stdout.slice(-2000));
  });
}
});
