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
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const git = (...args) => spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
// The directories under bench/ with a tracked Cargo.lock beside a Cargo.toml.  (NUL-separated, so a name git would
// quote, one with a UTF-8 byte, is the name itself; the glob's **/ matches no directory too, so bench/ itself counts)
function benchCrates(top) {
  const r = spawnSync("git", ["-C", top, "ls-files", "-z", "--", ":(glob)bench/**/Cargo.lock"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.split("\0").filter(Boolean).map((l) => dirname(l)).filter((d) => existsSync(join(top, d, "Cargo.toml")));
}
// (the discovery itself, on a scratch repository: bench/'s own lock and a non-ASCII directory's are found; a lock with
// no manifest, an untracked lock and one outside bench/ are not)
const scratch = mkdtempSync(join(tmpdir(), "bench-lockfiles-"));
for (const d of ["bench", "bench/café", "bench/a/b", "bench/nomanifest", "bench/untracked", "other"]) {
  mkdirSync(join(scratch, d), { recursive: true });
  writeFileSync(join(scratch, d, "Cargo.lock"), "");
  if (d !== "bench/nomanifest") writeFileSync(join(scratch, d, "Cargo.toml"), "");
}
spawnSync("git", ["-C", scratch, "init", "-q"]);
spawnSync("git", ["-C", scratch, "add", "--", ".", ":!bench/untracked/Cargo.lock"]);
assert.deepEqual(benchCrates(scratch).sort(), ["bench", "bench/a/b", "bench/café"]);
rmSync(scratch, { recursive: true, force: true });
const dirs = benchCrates(root);
// (the four the issue names, at least; a recorded lock with no manifest, as under bench/competition/results, is skipped)
for (const d of ["bench/bigint", "bench/core/flint-rust", "bench/core/native", "bench/readability/corpus"]) {
  assert.ok(dirs.includes(d), `${d}: a tracked Cargo.lock beside its Cargo.toml`);
}
let n = 0;
for (const d of dirs) {
  // (cargo's own handling of a transient network error, the registry index's or the dashu fork's fetch: retries, and
  // git's CLI for the git fetch, as cargo's own error suggests; a stale lock is no network error and still fails)
  const env = { ...process.env, CARGO_NET_RETRY: "10", CARGO_NET_GIT_FETCH_WITH_CLI: "true" };
  const r = spawnSync("cargo", ["update", "--workspace", "--locked"], { cwd: join(root, d), encoding: "utf8", env });
  assert.equal(r.error, undefined, `cargo: ${r.error?.message}`);
  assert.equal(r.status, 0, `${d}/Cargo.lock is stale (regenerate it with \`cargo metadata\` there and commit it):\n${r.stderr}`);
  assert.equal(git("status", "--porcelain", "--", join(d, "Cargo.lock")).stdout, "", `${d}/Cargo.lock unchanged`);
  n++;
}
console.log(`bench lockfiles: ${n} benchmark crates' Cargo.lock resolve unchanged under --locked`);
