// Issue #5389 (and #5387): a coefficient tuple holding a symbolic value is a TypeError in Sage 10.10's givaro
// (q < 2^16) and pari extension fields of odd characteristic (GF(257^2, 'c', modulus=[3,0,1])((SR(1/5), 1))),
// while a coefficient list converts it by value, as GF(p) does, and so does a tuple in its ntl fields (GF(2^n),
// 2^n >= 2^16, or any with impl='ntl').
// Rows checked with Sage 10.10 by the PR's review.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

const cli = __dirname + "/../src/cli.js";

function rows(setup: string, cases: [string, string][]) {
  const source = setup + "\n" + cases.map(([expr]) => [
    "try:",
    `    print('ok', ${expr})`,
    "except Exception as err:",
    "    print(type(err).__name__)",
  ].join("\n")).join("\n");
  const run = spawnSync(process.execPath, [cli, "--sage", "-c", source], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(run.stdout.trimEnd().split("\n"), cases.map(([, expected]) => expected));
}

test("#5389 symbolic coefficients in a pari field, GF(257^2)", () => {
  rows("k = GF(257**2, 'c', modulus=[3,0,1])", [
    ["k((SR(QQ(1)/5), 1))", "TypeError"],
    ["k((SR(2), 1))", "TypeError"],
    ["k([SR(QQ(1)/5), 1])", "ok c + 103"],
    ["k([SR(0)])", "ok 0"],
    ["k([2, 1])", "ok c + 2"],
    ["GF(257)(SR(QQ(1)/5))", "ok 103"],
  ]);
});

test("#5389 symbolic coefficients in a givaro field, GF(9)", () => {
  rows([
    "k = GF(9, 'a')",
    "class FailsAfterFirst(list):",
    "    def __iter__(self):",
    "        yield self[0]",
    "        raise RuntimeError('could not read the next coefficient')",
  ].join("\n"), [
    ["k((SR(QQ(1)/2), 1))", "TypeError"],
    ["k([QQ(1)/3, SR(0)])", "ZeroDivisionError"],
    ["k([2, 1])", "ok a + 2"],
    // the first coefficient's error is raised, before a later one is read
    ["k(FailsAfterFirst([SR(pi), 1]))", "TypeError"],
    // a list subclass whose iterator doesn't restart: its coefficients are read once
    ["(lambda L: k(L([2, 1])))(type('L', (list,), {'__iter__': lambda self: self.__dict__.setdefault('it', list.__iter__(self))}))", "ok a + 2"],
  ]);
});

test("#5389 symbolic coefficients in an ntl field, GF(2^16)", () => {
  rows("k = GF(2**16, 'a')", [
    ["k([SR(1), 1])", "ok a + 1"],
    ["k((SR(1), 1))", "ok a + 1"],
  ]);
});

test("#5389 symbolic coefficients in ntl fields chosen by impl", () => {
  rows("", [
    ["GF(8, 'b', impl='ntl')((SR(1), 1))", "ok b + 1"],
    ["GF(2**15, 'd', impl='ntl')((SR(1), 1))", "ok d + 1"],
  ]);
});
