import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// lib/_rill/r_names.py, the names Rill reports as "R has it: not implemented in Sagebrush yet" rather than unknown,
// is catalog/rill/upstream.txt's and upstream-more.txt's names (recorded from R as a black box: the six packages'
// exports, datasets, and the names ls() hides), the same set, by package; and its MODES are upstream-modes.txt's.
const ROOT = join(__dirname, "..", "..");
const CLI = join(ROOT, "dist", "src", "cli.js");

test("Rill's R names are the catalog's upstream names", () => {
  const upstream = new Set<string>(), owned: string[] = [];
  for (const f of ["upstream.txt", "upstream-more.txt"]) for (const line of readFileSync(join(ROOT, "catalog", "rill", f), "utf8").split("\n")) {
    const i = line.indexOf("::");
    if (!line.startsWith("#") && i >= 0) { upstream.add(line.slice(i + 2).trim()); owned.push(line.trim()); }
  }
  const r = spawnSync(process.execPath, [CLI, "-c", "import sys\nfrom _rill.r_names import NAMES\nsys.stdout.write('\\n'.join(sorted(NAMES)))"], { encoding: "utf8", timeout: 60000 });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.split("\n"), [...upstream].sort());
  const modes = readFileSync(join(ROOT, "catalog", "rill", "upstream-modes.txt"), "utf8").split("\n").filter((l) => l && !l.startsWith("#"));
  const code = "import sys\nfrom _rill.r_names import MODES, PACKAGES\nsys.stdout.write('\\n'.join(sorted(p + '::' + n for p in PACKAGES for n in PACKAGES[p])) + '\\n\\n' + '\\n'.join(sorted(k + ' ' + v for k, v in MODES.items())))";
  const q = spawnSync(process.execPath, [CLI, "-c", code], { encoding: "utf8", timeout: 60000 });
  assert.equal(q.status, 0, q.stderr);
  assert.deepEqual(q.stdout.split("\n\n").map((t) => t.split("\n")), [[...new Set(owned)].sort(), modes.sort()]);
});

// lib/_rill/dplyr/exports.py's LATER, the names an attached dplyr, tidyr or tibble reports as not implemented yet, holds
// none that Rill implements: a builtin, an entry of one of the packages, or a selection helper.
test("no name listed as missing from a package is implemented", () => {
  const code = `import sys
from _rill.base import BUILTINS
from _rill.dplyr.exports import HELPERS, LATER, PACKAGES
have = set(BUILTINS).union(HELPERS, *([k for k, f in m.ENTRIES.items() if not getattr(f, "refused", False)] for m in PACKAGES.values()))
sys.stdout.write(" ".join(sorted(p + "::" + n for p in LATER for n in LATER[p] if n in have)) + "|" + str(min(map(len, LATER.values())) > 20))`;
  const r = spawnSync(process.execPath, [CLI, "-c", code], { encoding: "utf8", timeout: 60000 });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "|True");
});
