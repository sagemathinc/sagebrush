// The fuzz harness's CI smoke (plan-sync-fuzz r3 §1, §8): seeds 1, 2 and 3 in --smoke mode, one after another,
// under one external deadline (300 s for all three, by default). Exit 0 only if every seed is PASS; a FAIL, an
// INCOMPLETE (a skipped scenario included) or the deadline is a failure, with each seed's result printed.
//
//   scripts/with-core.sh -- node web/cloud/sync/fuzz/smoke.mjs [--deadline 300] [--out DIR]
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const arg = (name, d) => {
  const i = argv.indexOf("--" + name);
  return i < 0 ? d : argv[i + 1];
};
const deadline = Date.now() + Number(arg("deadline", 300)) * 1000;
const out = arg("out", "/tmp/sagebrush-fuzz");
const results = [];
for (const seed of [1, 2, 3]) {
  const left = deadline - Date.now();
  if (left <= 0) {
    results.push({ seed, status: "FAIL", why: "the smoke's deadline passed before this seed started" });
    continue;
  }
  const r = await new Promise((resolve) => {
    const p = spawn(process.execPath, [join(here, "fuzz.mjs"), "--seed", String(seed), "--smoke", "--out", out], { stdio: ["ignore", "pipe", "inherit"] });
    let text = "";
    p.stdout.on("data", (b) => (text += b));
    const timer = setTimeout(() => p.kill("SIGTERM"), left);
    p.on("close", (code) => {
      clearTimeout(timer);
      let j = null;
      try {
        j = JSON.parse(text.slice(text.indexOf("{")));
      } catch {}
      resolve({ seed, code, status: j?.status ?? (Date.now() >= deadline ? "FAIL" : "INCOMPLETE"), why: j?.why ?? (Date.now() >= deadline ? "the smoke's deadline" : "no result"), out: j?.out, seconds: j?.seconds });
    });
  });
  results.push(r);
}
console.log(JSON.stringify(results, null, 2));
process.exit(results.every((r) => r.status === "PASS") ? 0 : 1);
