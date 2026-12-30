// sagebrush.exact_cover (lib/sagebrush/exact_cover.py, engine/algos-exactcover) and Sage's dancing links on it (lib/_sage_exact_cover.py),
// against the definition by trying all sets of options, and known numbers of tilings, queens and Latin squares.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CLI = join(__dirname, "../src/cli.js");

function run(name: string, program: string): string {
  const dir = mkdtempSync(join(tmpdir(), "exact-cover-"));
  try {
    writeFileSync(join(dir, name), program);
    const r = spawnSync(process.execPath, [CLI, ...(name.endsWith(".sage") ? ["--sage"] : []), join(dir, name)], { encoding: "utf8", timeout: 240000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return r.stdout.trim();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("exact covers: the solutions are those of the definition, each once, and count agrees", () => {
  assert.equal(run("p.py", `
import random
from itertools import combinations
from sagebrush import exact_cover as xc
R, bad, most = random.Random(3), [], 0
for t in range(400):
    primary, secondary = R.randint(0, 5), R.randint(0, 2)
    options = [R.sample(range(primary + secondary), R.randint(0, min(3, primary + secondary))) for _ in range(R.randint(0, 9))]
    use = [i for i, o in enumerate(options) if any(x < primary for x in o)]
    want = []
    for k in range(len(use) + 1):
        for s in combinations(use, k):
            items = [x for i in s for x in options[i]]
            if len(set(items)) == len(items) and set(range(primary)) <= set(items):
                want.append(list(s))
    got = list(xc.solutions(options, primary, secondary))
    if sorted(got) != sorted(want) or xc.count(options, primary, secondary) != len(want):
        bad.append((primary, secondary, options))
    most = max(most, len(want))
print(bad, most > 5)
`), "[] True");
});

test("exact covers: known numbers, long lists in pages, large counts, and what is refused, in words", () => {
  assert.equal(run("p.py", `
from itertools import islice
from sagebrush import exact_cover as xc
# dominoes on an 8 by 8 board (Kasteleyn; Temperley and Fisher), 8 queens, Latin squares of order 4
cell = lambda r, c: 8 * r + c
print(xc.count([[cell(r, c), cell(r, c + 1)] for r in range(8) for c in range(7)] + [[cell(r, c), cell(r + 1, c)] for r in range(7) for c in range(8)]))
print(xc.count([[r, 8 + c, 16 + r + c, 31 + r - c + 7] for r in range(8) for c in range(8)], 16, 30))
latin = [[16 * 0 + 4 * r + c, 16 + 4 * r + s, 32 + 4 * c + s] for r in range(4) for c in range(4) for s in range(4)]
print(xc.count(latin), len(set(map(tuple, xc.solutions(latin)))))
# 3^9 solutions in several pages; 2^200 counted; the first of very many at once
many = [[i] for i in range(9) for _ in range(3)]
got = list(xc.solutions(many)); print(len(got), len(set(map(tuple, got))), all(s == sorted(s) for s in got))
print(xc.count([[i] for i in range(200) for _ in range(2)]) == 2 ** 200, len(list(islice(xc.solutions([[i] for i in range(200) for _ in range(2)]), 5))))
print(list(xc.solutions([])), xc.count([]), list(xc.solutions([], primary=1)), list(xc.solutions([[], [0]])), list(xc.solutions([[0], [0, 1], [1]], secondary=1)))
for f in (lambda: xc.count([[0, 0]]), lambda: xc.count([[0, 3]], 2), lambda: xc.count([[-1]]), lambda: xc.count([[0.5]]), lambda: xc.count([[0]], 0),
          lambda: xc.count([[0]], -1), lambda: xc.count([[0]], None, -1), lambda: xc.count([[0]], 2 ** 33)):
    try:
        print("answered", f())
    except Exception as e:
        print(type(e).__name__ + ":", e)
`), `12988816
92
576 576
19683 19683 True
True 5
[[]] 1 [] [[1]] [[0], [1]]
ValueError: option 0 has the item 0 twice
ValueError: option 0 has the item 3, which is not one of 0, ..., 1
ValueError: option 0 has the item -1, but there are no items
TypeError: 'float' object cannot be interpreted as an integer
ValueError: option 0 has the item 0, but there are no items
ValueError: the number of primary items can't be negative
ValueError: the number of secondary items can't be negative
OverflowError: the exact cover problem has more items and entries than 32-bit numbers can count`);
});

test("exact covers: the first call of a process has the memory it needs, whatever the shape of the problem", () => {
  // (the memory that a larger call before left behind would hide a call that asks for too little; the last item is in no row,
  // and in the last shapes there is one way, or 2^2000)
  const shape = (rows: number, of: number) => [`[[(i * 7 + k * 101) % 1009 for k in range(${of})] for i in range(${rows})], 1010`, "0", "[]"];
  const shapes = [shape(300, 1), shape(3000, 12), shape(10000, 4), shape(20000, 2), shape(60000, 3),
    ["[[i] for i in range(20000)]", "1", "[20000]"], ["[[i // 2] for i in range(4000)]", "2**2000", "[2000]"],
    ["[[j * 50 + k for k in range(50)] for j in range(400)]", "1", "[400]"]];
  for (const [problem, count, first] of shapes)
    for (const [ask, want] of [[`xc.count(${problem}) == ${count}`, "True"], [`[len(s) for s in islice(xc.solutions(${problem}), 1)]`, first]])
      assert.equal(run("p.py", `from itertools import islice\nfrom sagebrush import exact_cover as xc\nprint(${ask})\n`), want, ask);
});

test("exact covers in Sage mode: dancing links, matrices, and no rows at all", () => {
  assert.equal(run("p.sage", `
from sage.combinat.matrices.dancing_links import dlx_solver
from sage.combinat.dlx import DLXMatrix as D2
x = dlx_solver([[0,3], [1], [2], [1,2], [0,1,3]]); print(x, x.search(), x.get_solution(), x.search(), x.get_solution(), x.search(), x.get_solution(), x.search())
print(dlx_solver([]), dlx_solver([]).search(), dlx_solver([]).number_of_solutions(), dlx_solver([[]]).number_of_solutions())
print(list(DLXCPP([[0,3], [1], [2], [1,2], [0,1,3]])), D2 is DLXMatrix, list(DLXMatrix([[1, [1,2]], [2, [2,3]]], [1, 2])))
print(dlx_solver([[0, 2]]).number_of_solutions(), list(AllExactCovers(identity_matrix(3))), OneExactCover(matrix(0, 3)))
print(x.restrict([1]).all_solutions(), sorted(x.split(0)), x.one_solution(ncpus=2, column=1), copy(x).rows() == x.rows())
for f in (lambda: dlx_solver([[0, 0], [1]]), lambda: x.split(4), lambda: x.restrict([5]), lambda: DLXMatrix([[1, [0]]]), lambda: DLXMatrix([[1, [1]]], [2])):
    try:
        print("answered", f())
    except Exception as e:
        print(type(e).__name__ + ":", e)
`), `Dancing links solver for 4 columns and 5 rows 1 [0, 1, 2] 1 [0, 3] 1 [4, 2] 0
Dancing links solver for 0 columns and 0 rows 0 0 0
[[0, 1, 2], [0, 3], [4, 2]] True []
0 [[(1, 0, 0), (0, 1, 0), (0, 0, 1)]] None
[[1, 0, 2]] [0, 4] [0, 1, 2] True
ValueError: option 0 has the item 0 twice
ValueError: column(=4) must be in range(ncols) where ncols=4
ValueError: there is no row 5: the rows are 0, ..., 4
ValueError: the columns count from 1
ValueError: there is no row 2 for the initial solution`);
});
