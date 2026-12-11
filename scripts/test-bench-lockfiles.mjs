// ci: checks.3 order=64
// Every benchmark crate's tracked Cargo.lock resolves as it is (#6496): `cargo update --workspace --locked` in each
// directory under bench/ that has both a Cargo.toml and a tracked Cargo.lock exits 0, so cargo would not change the
// lock file.  The engine crates the benchmarks depend on by path moved dashu-int/dashu-base to the pinned git fork and
// gained dependencies (sagebrush-ledger, -par, ...) without the benchmark locks following, and `cargo metadata
// --locked` failed in all four.  `update --workspace` resolves from the registry index and the git pin alone, without
// downloading the crates' sources as `metadata` and `tree` do.  It needs the network (the index, the dashu fork).
//
//   node scripts/test-bench-lockfiles.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const git = (...args) => spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
const dirs = git("ls-files", "--", "bench/**/Cargo.lock").stdout.split("\n").filter(Boolean)
  .map((l) => dirname(l)).filter((d) => existsSync(join(root, d, "Cargo.toml")));
// (the four the issue names, at least; a recorded lock with no manifest, as under bench/competition/results, is skipped)
for (const d of ["bench/bigint", "bench/core/flint-rust", "bench/core/native", "bench/readability/corpus"]) {
  assert.ok(dirs.includes(d), `${d}: a tracked Cargo.lock beside its Cargo.toml`);
}
let n = 0;
for (const d of dirs) {
  const r = spawnSync("cargo", ["update", "--workspace", "--locked"], { cwd: join(root, d), encoding: "utf8" });
  assert.equal(r.error, undefined, `cargo: ${r.error?.message}`);
  assert.equal(r.status, 0, `${d}/Cargo.lock is stale (regenerate it with \`cargo metadata\` there and commit it):\n${r.stderr}`);
  assert.equal(git("status", "--porcelain", "--", join(d, "Cargo.lock")).stdout, "", `${d}/Cargo.lock unchanged`);
  n++;
}
console.log(`bench lockfiles: ${n} benchmark crates' Cargo.lock resolve unchanged under --locked`);
