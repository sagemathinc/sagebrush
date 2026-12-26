import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Runs R programs in Rill with one small part more, test/rill-parts/frames/, whose functions show what the evaluator
// gives a part.  It is registered in a temporary copy of lib/_rill, never in the tree.

const ROOT = join(__dirname, "..", "..");
const CLI = join(__dirname, "..", "src", "cli.js");
const PROBE = join(ROOT, "test", "rill-parts", "frames");

/** Runs a Python program beside a copy of lib/_rill that has the part "probe"; heap: the engine's memory in MB; names:
 *  what the part's names file tells add(), in place of all of its functions and its method. */
export function beside<T>(use: (run: (program: string, heap?: number) => string, dir: string) => T, names?: string): T {
  const dir = mkdtempSync(join(tmpdir(), "rill-frames-"));
  try {
    cpSync(join(ROOT, "lib", "_rill"), join(dir, "_rill"), { recursive: true, dereference: true, filter: (p) => !p.endsWith("__pycache__") });
    const parts = join(dir, "_rill", "parts");
    cpSync(join(PROBE, "names.py"), join(parts, "names", "probe.py"));
    if (names) writeFileSync(join(parts, "names", "probe.py"), readFileSync(join(PROBE, "names.py"), "utf8").replace(/^add\([^]*/m, `add("probe", load, ${names})\n`));
    cpSync(join(PROBE, "part_probe"), join(parts, "probe"), { recursive: true });
    appendFileSync(join(parts, "names", "__init__.py"), "\nfrom . import probe\n");
    return use((program, heap) => {
      writeFileSync(join(dir, "program.py"), `import _rill\nassert _rill.__file__.startswith(${JSON.stringify(dir)}), _rill.__file__\n${program}`);
      const r = spawnSync(process.execPath, [...(heap ? [`--max-old-space-size=${heap}`] : []), CLI, "program.py"], { cwd: dir, encoding: "utf8", timeout: 200000 });
      assert.equal(r.status, 0, r.stdout + r.stderr);
      return r.stdout;
    }, dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Each program in a session of its own: what it prints, errors and warnings after it. */
export function check(cases: [string, string][], names?: string) {
  beside((run) => {
    const text = run(`import json
cases = json.loads(${JSON.stringify(JSON.stringify(cases.map(([src], i) => [i, src])))})
print(json.dumps([r["stdout"] + r["stderr"] for r in _rill.run_cases(cases)]))
`);
    const got = JSON.parse(text) as string[];
    for (const [i, [src, want]] of cases.entries()) assert.equal(got[i], want, src);
  }, names);
}

export const T = "[1] TRUE\n", F = "[1] FALSE\n";
export const refused = (what: string) => `Error: Sagebrush's R doesn't support ${what} yet\n`;
