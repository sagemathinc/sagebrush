// The packaged documentation indexes (engine/py/python/sagebrush/_sagelib/
// docs-index*.json, written by scripts/sync-python-package.sh) one entry per
// line: "[", then each entry as compact JSON, then "]".  A docstring change is
// then a change to its own lines, so git merges two pull requests that change
// different docstrings (as one line, every such pair conflicted in the merge
// queue).  The entries keep the generator's order (by module, deterministic):
// search breaks ties by index order, so sorting would change its results.
// Non-ASCII is escaped as \uXXXX, as the generator's output was.
//
//   node scripts/docs-index-lines.mjs < index.json > lines.json
import { readFileSync } from "node:fs";

export function indexLines(text) {
  const entries = JSON.parse(text);
  if (!Array.isArray(entries)) throw new Error("a documentation index is a JSON array");
  const ascii = (s) => s.replace(/[\u0080-￿]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
  return entries.length ? "[\n" + entries.map((e) => ascii(JSON.stringify(e))).join(",\n") + "\n]\n" : "[]\n";
}

if (import.meta.url === `file://${process.argv[1]}`) process.stdout.write(indexLines(readFileSync(0, "utf8")));
