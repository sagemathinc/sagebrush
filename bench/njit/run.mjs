// Pair the two CLI bundles on one machine, alternating their order.
import { execFileSync } from "node:child_process";
import { cpus, loadavg } from "node:os";
import { fileURLToPath } from "node:url";
const [prototype, protoSet, candidate, candidateSet, ...variants] = process.argv.slice(2);
const boot = fileURLToPath(new URL("boot.py", import.meta.url));
const run = (cli, set, variant) => {
  const text = execFileSync(process.execPath, [cli, "--pkgset", set, boot, variant, "20000", "3"], { encoding: "utf8" });
  const [, us, checksum] = /([\d.]+) us\/iter\s+checksum (\S+)/.exec(text);
  return { us: Number(us), checksum };
};
console.log(cpus().length, cpus()[0].model, process.platform, process.version, loadavg());
for (const variant of variants.length ? variants : ["jit-loop", "jit-loop-sort"]) {
  const a = [], b = [];
  const median = xs => xs.sort((x, y) => x - y)[3];
  for (let i = 0; i < 7; i++) {
    const prev = () => run(prototype, protoSet, variant);
    const next = () => run(candidate, candidateSet, variant);
    const [x, y] = i % 2 ? [next(), prev()].reverse() : [prev(), next()];
    if (x.checksum !== y.checksum) throw new Error("checksums differ");
    a.push(x.us);
    b.push(y.us);
    console.log(variant, i, x.us, y.us, x.checksum);
  }
  console.log(variant, "median of 7, us/iter, prototype and candidate", median(a), median(b), loadavg());
}
