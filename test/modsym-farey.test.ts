// The Farey presentation's Python wrappers take exact integers, as Sage
// does: a fractional level or sign is refused, never truncated.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const cli = (...args: string[]) =>
  execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8", maxBuffer: 1 << 24 });

test("farey wrappers refuse non-integral levels and signs (Sage 10.10's errors)", () => {
  const code = [
    "from fractions import Fraction",
    "from sagebrush import modsym as m",
    "for args in [(11.5, 1), (Fraction(11, 2), 1), (11, 0.5), (11, Fraction(1, 2))]:",
    "    try:",
    "        m.farey_space(*args)",
    "        print('accepted')",
    "    except Exception as e:",
    "        print(type(e).__name__, e)",
    // An integral sign is the integer: the same space as sign 1.
    "print(m.farey_space(11, 1.0)['dim'] == m.farey_space(11, 1)['dim'], m.farey_space(11, 1)['dim'])",
  ].join("\n");
  assert.deepEqual(cli("-c", code).trim().split("\n"), [
    "NotImplementedError computation of requested space of modular symbols not defined or implemented",
    "NotImplementedError computation of requested space of modular symbols not defined or implemented",
    "TypeError Attempt to coerce non-integral RealNumber to Integer",
    "TypeError no conversion of this rational to integer",
    "True 2",
  ]);
});
