import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

// Ragged data of lists shared many times over has exponentially many paths, all of which NumPy itself walks (so this is
// no numpy-tests program): the walk for the shape its error names meets each list once for all it can learn there.
const CLI = join(__dirname, "..", "src", "cli.js");
const code = `
import numpy as np
class Seq:
    def __len__(self): return 2
    def __getitem__(self, i):
        if i < 2: return i
        raise IndexError
for end in ([1, [2]], ["a", ["b"]], [np.int64(2**62 + 1), [1]], [Seq(), 1]):
    for n in (30, 62, 63, 64):
        y = end
        for _ in range(n - 1): y = [y, y]
        for dt in (None, float, np.int64, np.int8, "U3", "S2"):
            for copy in (True, False):
                try: np.array(y, dtype=dt, copy=copy)
                except ValueError as e:
                    s = str(e)
                    print(n, "deep" if "maximum number of dimension of 64" in s else s.split("shape after ")[1].split(".")[0])
`;

test("ragged data of shared lists is refused at once", { timeout: 60_000 }, () => {
  const r = spawnSync(process.execPath, [CLI, "-c", code], { encoding: "utf8", timeout: 50_000 });
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.trim().split("\n");
  assert.equal(lines.length, 4 * 4 * 6 * 2);
  for (const l of lines) {
    const n = Number(l.split(" ")[0]);
    assert.equal(l, `${n} ${n === 64 ? "deep" : `${n} dimensions`}`);
  }
});
