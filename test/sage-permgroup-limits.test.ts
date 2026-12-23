import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

function sage(program: string): string {
  const cli = __dirname + "/../src/cli.js";
  const result = spawnSync(process.execPath, [cli, "--sage", "-c", program], { encoding: "utf8", timeout: 60000 });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

const ALLOW = `
import _capacity
def at(allowance, f):
    _capacity.effective_guard_bytes = lambda record: allowance
    try:
        return f()
    except MemoryError as error:
        return type(error).__name__
`;

test("a permutation group's generators are admitted before their images are made", () => {
  const out = sage(ALLOW + `
cycle = tuple(range(1, 100001))
print(at(9600256, lambda: PermutationGroup([cycle]).degree()))
print(at(9600256, lambda: PermutationGroup([cycle], domain=range(1, 100001)).degree()))
print(at(32000000, lambda: PermutationGroup([cycle]).degree()))
print(at(400000, lambda: PermutationGroup([(1, 2, 3)] * 20000, domain=range(1, 4)).degree()))
consumed = 0
def source():
    global consumed
    for i in range(20000):
        consumed += 1
        yield (1, 2, 3)
print(at(4096, lambda: PermutationGroup(source(), domain=range(1, 4)).degree()), 0 < consumed < 20000)
`);
  assert.equal(out, "SagebrushMemoryError\nSagebrushMemoryError\n100000\nSagebrushMemoryError\nSagebrushMemoryError True\n");
});

test("listing a permutation group's cosets, orbits and subgroups is admitted by size", () => {
  const out = sage(ALLOW + `
S = SymmetricGroup(6); M = MathieuGroup(24)
print(at(10^5, lambda: S.cosets(S.stabilizer(1))))
print(at(10^5, lambda: S.subgroups()))
print(at(10^5, lambda: M.orbit((1, 2, 3, 4), action='OnSets')))
print(at(10^4, lambda: MathieuGroup(9).normal_subgroups()))
print(at(10^3, lambda: MathieuGroup(12).stabilizer([1, 2], action='OnSets')))
print(at(10^8, lambda: len(S.cosets(S.stabilizer(1)))))
`);
  assert.equal(out, "SagebrushMemoryError\n".repeat(5) + "6\n");
});

test("every form of a permutation group's generators and domain is admitted", () => {
  const out = sage(ALLOW + `
points = range(1, 100001)
forms = [
    lambda: PermutationGroup(['(1,100000)']).degree(),
    lambda: PermutationGroup(['(1,100_000)']).degree(),
    lambda: PermutationGroup([((1, 2), range(3, 100001))]).degree(),
    lambda: PermutationGroup([(1, 2)], domain=iter(points)).degree(),
    lambda: PermutationGroup([()] * 20000).degree(),
]
for form in forms:
    print(at(400000, form), at(10^8, form))
print(at(400000, lambda: PermutationGroup(['(1,1000)', (1, 2)], domain=iter(range(1, 1001))).degree()))
`);
  const refused = "SagebrushMemoryError ";
  assert.equal(out, (refused + "100000\n").repeat(4) + refused + "1\n1000\n");
});

test("an orbit's entries are admitted from the first one", () => {
  const out = sage(ALLOW + `
S = SymmetricGroup(6); long = (1, 2, 3, 4, 5, 6) * 50
print(at(400000, lambda: len(S.orbit(long, action='OnTuples'))), at(10^8, lambda: len(S.orbit(long, action='OnTuples'))))
print(at(400000, lambda: len(S.orbit(tuple([1] * 4000), action='OnTuples'))))
print(at(400000, lambda: len(S.orbit((1, 2), action='OnTuples'))))
`);
  assert.equal(out, "SagebrushMemoryError 720\nSagebrushMemoryError\n30\n");
});
