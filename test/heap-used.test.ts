import test from "node:test";
import assert from "node:assert/strict";
import { initParser, R } from "../src/compile";
import * as gc from "../src/runtime/gc";
import * as Obj from "../src/runtime/object";

// sys._sagebrush_heap_used() (src/runtime/modules.ts): V8's used heap after
// two full collections, not one; after one it still held 0.7 to 2.1 MB a
// second frees, and rare runs 4 to 8 MB more, so Magma mode's load heap
// went over its budget (https://github.com/sagemathinc/sagebrush/issues/1967).
// Near the heap's limit it forces no more than one: V8 ends the process after
// four mark-compacts in a row that leave the heap 80% full (#14669), so once a
// collection leaves it three quarters full the second is skipped, and later
// calls read the heap as it is, collecting nothing, while it is still that full.
// The builtin itself, called directly, with the collections and the heap
// statistics replaced, so the order of its steps is what is checked.
import { heapLimit } from "../src/runtime/heap";

test("sys._sagebrush_heap_used collects twice and reads the used heap, or collects once near the heap's limit and then not at all while it stays there", async () => {
  await initParser();
  const f = Obj.getattr(R.importModule("sys"), "_sagebrush_heap_used");
  const g = gc as any;
  const fullGc = g.fullGc, getBuiltinModule = process.getBuiltinModule;
  const near = Math.ceil(0.75 * heapLimit()) + 0.8, low = 1234.8, band = Math.ceil(0.75 * heapLimit());
  // (each call: the collections' outcomes, the used heap each read gives, the value returned, the steps taken)
  const cases: [boolean[], number[], any, string[]][] = [
    [[true, true], [low, low], 1234, ["gc", "read", "gc", "read"]],
    [[false], [], null, ["gc"]],
    [[true, false], [low], null, ["gc", "read", "gc"]],
    // (the first collection leaves the heap three quarters full: no second)
    [[true], [near], Math.floor(near), ["gc", "read"]],
    // (still that full, read as it is: no collection)
    [[], [near], Math.floor(near), ["read"]],
    // (below it again: read, then collected twice as before)
    [[true, true], [low, low, low], 1234, ["read", "gc", "read", "gc", "read"]],
    // (the first collection leaves the heap just under three quarters full, the second at it: near the limit
    // all the same, so the next call collects nothing; in a 96 MiB heap 75497464, 75497472, then 75497480)
    [[true, true], [band - 8, band], band, ["gc", "read", "gc", "read"]],
    [[], [band + 8], band + 8, ["read"]],
  ];
  try {
    for (const [outcomes, reads, want, steps] of cases) {
      const events: string[] = [];
      let i = 0, j = 0;
      g.fullGc = () => {
        events.push("gc");
        return outcomes[i++] ?? false;
      };
      (process as any).getBuiltinModule = (name: string) =>
        name === "node:v8"
          ? { getHeapStatistics: () => (events.push("read"), { used_heap_size: reads[j++] ?? low }) }
          : getBuiltinModule.call(process, name);
      assert.equal(Obj.callObj(f, []), want, JSON.stringify(outcomes));
      assert.deepEqual(events, steps, JSON.stringify(outcomes));
    }
  } finally {
    g.fullGc = fullGc;
    (process as any).getBuiltinModule = getBuiltinModule;
  }
});

test("the heap limit takes --max-old-space-size from the command line over NODE_OPTIONS, as Node itself does", () => {
  const { spawnSync } = require("node:child_process");
  const { join } = require("node:path");
  const cli = join(__dirname, "..", "src", "cli.js");
  const limit = (env: string, args: string[]) => {
    const r = spawnSync(process.execPath, [...args, cli, "-c", "import sys; print(sys._sagebrush_heap_limit >> 20)"],
      { encoding: "utf8", env: { ...process.env, NODE_OPTIONS: env } });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  assert.equal(limit("--max-old-space-size=120", ["--max-old-space-size=96"]), "96");
  assert.equal(limit("--max-old-space-size=96", ["--max-old-space-size=120"]), "120");
  assert.equal(limit("--max-old-space-size=112", []), "112");
});
