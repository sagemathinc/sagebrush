// Compare the two sides' observed outcomes (one JSON line each, {runtime, observed}); exit 1 on any difference.
//   node web/cloud/portable/test/compare-differential.mjs <miniflare.json> <portable.json>
import { readFileSync } from "node:fs";
const [a, b] = process.argv.slice(2).map((f) => JSON.parse(readFileSync(f, "utf8").trim().split("\n").filter((l) => l.startsWith('{"runtime"')).at(-1)));
const diff = [];
const walk = (x, y, path) => {
  if (x && y && typeof x === "object" && typeof y === "object") {
    for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) walk(x[k], y[k], `${path}.${k}`);
  } else if (JSON.stringify(x) !== JSON.stringify(y)) diff.push({ path, [a.runtime]: x, [b.runtime]: y });
};
walk(a.observed, b.observed, "observed");
console.log(JSON.stringify({ same: diff.length === 0, differences: diff, [a.runtime]: a.observed, [b.runtime]: b.observed }, null, 2));
process.exit(diff.length === 0 ? 0 : 1);
