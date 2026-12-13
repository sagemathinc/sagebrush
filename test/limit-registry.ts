// The limits census's registry (test/limit_sites.py): one shard per source file, test/limit-sites/<path>.json,
// each holding the full fingerprints of that file's sites.  Its union, for the owner tests that check their own
// entries.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export function loadLimitRegistry(root: string): Record<string, any> {
  const reg: Record<string, any> = {};
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".json")) Object.assign(reg, JSON.parse(readFileSync(p, "utf8")));
    }
  };
  walk(join(root, "test", "limit-sites"));
  return reg;
}
