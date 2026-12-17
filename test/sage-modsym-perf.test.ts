// Timing guard for modular symbols in Sage mode: ModularSymbols(389).basis()
// used to take over 2 s, because P^1(Z/N) was built by normalizing all N^2
// pairs with a linear search over the units (cubic in N).  The normal form is
// now computed directly, so the space builds in well under a second, and the
// basis is cached on the space.  The budgets leave room for slow CI hosts.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const cli = (...args: string[]) =>
  execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8", maxBuffer: 1 << 24 });

test("ModularSymbols(389): the first basis() within 1.5 s, a repeated basis() within 10 ms", () => {
  const code = [
    "import time",
    "m = ModularSymbols(389)",
    "t = time.time(); b = m.basis(); t1 = time.time(); b2 = m.basis(); t2 = time.time()",
    "print(len(b), b2 is b, round(1000*(t1-t)), round(1000*(t2-t1), 3))",
  ].join("\n");
  const out = cli("--sage", "-c", code).trim().split("\n").pop()!;
  const [dim, same, first, again] = out.split(" ");
  assert.equal(dim, "65", out);
  assert.equal(same, "True", out);
  assert.ok(Number(first) < 1500, `first basis() took ${first} ms`);
  assert.ok(Number(again) < 10, `repeated basis() took ${again} ms`);
});
