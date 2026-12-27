import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

test("symmetric difference terminates when several residues match one entry", () => {
  const src = `A = Set([Mod(1, p**2) for p in [2, 3, 5, 7, 11, 13]])
B = Set([Mod(1, 30030)] + list(range(2, 11)))
print(len(A.symmetric_difference(B)))`;
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src],
    { encoding: "utf8", timeout: 15000, killSignal: "SIGKILL" });
  assert.equal(out.trim(), "14");
});

test("field membership and shifted range prefixes stay bounded", () => {
  const src = "print(1 in Set(CC), Set(range(9000000, 9900000))[:3])";
  const out = execFileSync(process.execPath, ["--max-old-space-size=192", __dirname + "/../src/cli.js", "--sage", "-c", src],
    { encoding: "utf8", timeout: 15000, killSignal: "SIGKILL" });
  assert.equal(out.trim(), "True [9000000, 9000001, 9000002]");
});

test("unhashable Set operands preserve the two iterable comparison errors (CPython 3.14)", () => {
  const src = `
s = Set([1])
for other in (Set([[]]), Set([([],)])):
    for op in (s.issuperset, s.issubset):
        try:
            print(op(other))
        except TypeError as e:
            print(type(e).__name__, str(e))
`;
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" });
  assert.equal(out.trim(), `TypeError cannot use 'list' as a set element (unhashable type: 'list')
TypeError unhashable type: 'list'
TypeError cannot use 'tuple' as a set element (unhashable type: 'list')
TypeError unhashable type: 'list'`);
});
