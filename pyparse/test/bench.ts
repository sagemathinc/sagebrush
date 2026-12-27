// Parse time per file: best of N runs (warm), plus the first (cold) run.
//   node dist/test/bench.js [--sage] FILE...       --sage: with Sage's parser, and its lowering beside it
import { readFileSync } from "fs";
import { parse as parsePython } from "../src/index";
import { parseSage, lowerSage } from "../src/sage";
const sage = process.argv[2] === "--sage";
const parse = sage ? (src: string) => parseSage(src) : (src: string) => parsePython(src);
for (const f of process.argv.slice(sage ? 3 : 2)) {
  const src = readFileSync(f, "utf8");
  const lines = src.split("\n").length;
  let t = performance.now();
  parse(src);
  const cold = performance.now() - t;
  let best = 1e9;
  for (let i = 0; i < 10; i++) {
    t = performance.now();
    parse(src);
    best = Math.min(best, performance.now() - t);
  }
  let lower = 1e9;
  if (sage) {
    const tree = parseSage(src);
    for (let i = 0; i < 10; i++) {
      t = performance.now();
      lowerSage(tree, { hoist: true });
      lower = Math.min(lower, performance.now() - t);
    }
  }
  console.log(`${f.split("/").pop()}: ${lines} lines; first run ${cold.toFixed(1)} ms, warm ${best.toFixed(1)} ms (${(lines / best).toFixed(0)} lines/ms)${sage ? `, lowering ${lower.toFixed(1)} ms` : ""}`);
}
