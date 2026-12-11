// scripts/install.sh (https://get.sagebrush.space/install.sh), run by dash, plain POSIX sh, against a fixture release
// served from file:// (SAGEBRUSH_BASE_URL): it picks the executable for the system uname names (the four POSIX
// targets), checks it against SHA256SUMS and refuses a mismatch, a missing line or no tool to check with, refuses a
// "latest" that isn't a release tag (never run as code), installs into SAGEBRUSH_INSTALL_DIR, runs `--version`, and
// unpacks with python3's lzma where there's no xz.  Each fixture executable says which target it is.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";

const script = join(__dirname, "..", "..", "scripts", "install.sh");
const TARGETS = ["x86_64-unknown-linux-gnu", "aarch64-unknown-linux-gnu", "x86_64-apple-darwin", "aarch64-apple-darwin"];
const which = (t: string) => spawnSync("sh", ["-c", `command -v ${t}`], { encoding: "utf8" }).stdout.trim();

/** A fixture release v9.9.9 (and v1.2.3) under a file:// base: each target's .xz and SHA256SUMS; `latest` as given. */
function fixture(latest = "v9.9.9\n") {
  const root = mkdtempSync(join(tmpdir(), "sb-installsh-"));
  const base = join(root, "site");
  // (v6.6.6's executable exits 1, as one built for another system would fail)
  for (const v of ["v9.9.9", "v1.2.3", "v6.6.6"]) {
    const rel = join(base, "releases", v);
    mkdirSync(rel, { recursive: true });
    const sums: string[] = [];
    for (const t of TARGETS) {
      const exe = join(rel, `sagebrush-${t}`);
      writeFileSync(exe, v === "v6.6.6" ? `#!/bin/sh\necho "cannot execute" >&2\nexit 1\n` : `#!/bin/sh\necho "sagebrush ${v.slice(1)} ${t}"\n`);
      execFileSync("xz", ["-6", exe]);
      sums.push(`${createHash("sha256").update(readFileSync(exe + ".xz")).digest("hex")}  sagebrush-${t}.xz`);
    }
    writeFileSync(join(rel, "SHA256SUMS"), sums.join("\n") + "\n");
  }
  writeFileSync(join(base, "latest"), latest);
  return { root, base };
}

/** A PATH of its own: uname answering `s` and `m`, and only the tools named (from this system). */
function shim(root: string, s: string, m: string, tools: string[]) {
  const bin = join(root, "bin-" + Math.random().toString(36).slice(2));
  mkdirSync(bin);
  writeFileSync(join(bin, "uname"), `#!/bin/sh\ncase "$1" in -s) echo ${s} ;; -m) echo ${m} ;; esac\n`);
  chmodSync(join(bin, "uname"), 0o755);
  for (const t of tools) {
    // (python3 as its interpreter itself: a python3 on PATH may be a wrapper that needs the PATH this shim leaves out)
    const p = t === "python3" ? spawnSync("python3", ["-c", "import sys; print(sys.executable)"], { encoding: "utf8" }).stdout.trim() : which(t);
    if (p) symlinkSync(p, join(bin, t));
  }
  return bin;
}
const BASE_TOOLS = ["sh", "dash", "cat", "head", "tr", "grep", "awk", "mktemp", "rm", "mkdir", "cp", "mv", "chmod", "curl", "printf"];

function run(fx: { root: string; base: string }, o: { s?: string; m?: string; tools?: string[]; env?: Record<string, string> } = {}) {
  const dir = join(fx.root, "install-" + Math.random().toString(36).slice(2));
  const bin = shim(fx.root, o.s ?? "Linux", o.m ?? "x86_64", o.tools ?? [...BASE_TOOLS, "xz", "sha256sum"]);
  const r = spawnSync(which("dash"), [script], {
    encoding: "utf8", timeout: 60000,
    env: { PATH: bin, HOME: fx.root, SAGEBRUSH_BASE_URL: "file://" + fx.base, SAGEBRUSH_INSTALL_DIR: dir, ...(o.env ?? {}) },
  });
  const exe = join(dir, "sagebrush");
  return { ...r, dir, exe, installed: existsSync(exe) ? version(exe) : null };
}

/** What `exe --version` prints, or how it failed. */
function version(exe: string) {
  const r = spawnSync(exe, ["--version"], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : `(exit ${r.status})`;
}

test("install.sh: plain sh (dash -n) and shellcheck-clean", () => {
  assert.equal(spawnSync("dash", ["-n", script]).status, 0);
  if (which("shellcheck")) assert.equal(spawnSync("shellcheck", [script], { encoding: "utf8" }).status, 0);
});

test("install.sh: a download cut off at any line runs nothing (curl | sh reads it from stdin)", () => {
  const fx = fixture();
  try {
    const lines = readFileSync(script, "utf8").split("\n");
    const last = lines.lastIndexOf('main "$@"');
    assert.ok(last > 0);
    const bin = shim(fx.root, "Linux", "x86_64", [...BASE_TOOLS, "xz", "sha256sum"]);
    for (let n = 1; n < last; n++) {
      const dir = join(fx.root, `cut-${n}`);
      const r = spawnSync(which("dash"), ["-s"], {
        input: lines.slice(0, n).join("\n") + "\n", encoding: "utf8", timeout: 60000,
        env: { PATH: bin, HOME: fx.root, SAGEBRUSH_BASE_URL: "file://" + fx.base, SAGEBRUSH_INSTALL_DIR: dir },
      });
      assert.ok(!existsSync(dir), `cut after line ${n} installed`);
      assert.ok(!r.stderr.includes("sagebrush install:"), `cut after line ${n} ran: ${r.stderr}`);
    }
  } finally { rmSync(fx.root, { recursive: true, force: true }); }
});

test("install.sh: the executable for each of the four POSIX targets, checked and installed; --version runs", () => {
  const fx = fixture();
  try {
    for (const [s, m, t] of [["Linux", "x86_64", TARGETS[0]], ["Linux", "amd64", TARGETS[0]], ["Linux", "aarch64", TARGETS[1]], ["Linux", "arm64", TARGETS[1]],
                             ["Darwin", "x86_64", TARGETS[2]], ["Darwin", "arm64", TARGETS[3]]]) {
      const r = run(fx, { s, m });
      assert.equal(r.status, 0, `${s} ${m}: ${r.stderr}`);
      assert.equal(r.installed, `sagebrush 9.9.9 ${t}`, `${s} ${m}`);
      assert.match(r.stderr, new RegExp(`installed .*sagebrush \\(sagebrush 9\\.9\\.9 ${t}\\)`));
      assert.match(r.stderr, /isn't on your PATH/);
    }
  } finally { rmSync(fx.root, { recursive: true, force: true }); }
});

test("install.sh: SAGEBRUSH_VERSION (with or without v); no PATH hint when the folder is on PATH", () => {
  const fx = fixture();
  try {
    assert.equal(run(fx, { env: { SAGEBRUSH_VERSION: "1.2.3" } }).installed, `sagebrush 1.2.3 ${TARGETS[0]}`);
    assert.equal(run(fx, { env: { SAGEBRUSH_VERSION: "v1.2.3" } }).installed, `sagebrush 1.2.3 ${TARGETS[0]}`);
    const dir = join(fx.root, "onpath");
    const bin = shim(fx.root, "Linux", "x86_64", [...BASE_TOOLS, "xz", "sha256sum"]);
    const r = spawnSync("dash", [script], { encoding: "utf8", env: { PATH: `${bin}:${dir}`, HOME: fx.root, SAGEBRUSH_BASE_URL: "file://" + fx.base, SAGEBRUSH_INSTALL_DIR: dir } });
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stderr, /isn't on your PATH/);
  } finally { rmSync(fx.root, { recursive: true, force: true }); }
});

test("install.sh: refused, with nothing installed: a wrong checksum, no line for the file, no tool to check, a bad version", () => {
  const fx = fixture();
  try {
    const sums = join(fx.base, "releases", "v9.9.9", "SHA256SUMS");
    const good = readFileSync(sums, "utf8");
    writeFileSync(sums, good.replace(/^[0-9a-f]{64}(?=  sagebrush-x86_64-unknown-linux-gnu\.xz)/m, "0".repeat(64)));
    let r = run(fx);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /SHA-256 is [0-9a-f]{64}, not 0{64} as SHA256SUMS says: not installed/);
    assert.equal(r.installed, null);
    writeFileSync(sums, good.split("\n").filter((l) => !l.includes("x86_64-unknown-linux-gnu")).join("\n"));
    r = run(fx);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /SHA256SUMS has no checksum for sagebrush-x86_64-unknown-linux-gnu\.xz/);
    assert.equal(r.installed, null);
    writeFileSync(sums, good);
    r = run(fx, { tools: [...BASE_TOOLS, "xz"] });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /no sha256sum, shasum or openssl/);
    assert.equal(r.installed, null);
    // (a "latest" that isn't a release tag: refused, never run; the marker file is never made)
    const marker = join(fx.root, "ran");
    writeFileSync(join(fx.base, "latest"), `v1.0.0; touch ${marker}\n`);
    r = run(fx);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /not a release version/);
    assert.equal(existsSync(marker), false);
    assert.equal(run(fx, { env: { SAGEBRUSH_VERSION: "$(touch " + marker + ")" } }).status, 1);
    assert.equal(existsSync(marker), false);
  } finally { rmSync(fx.root, { recursive: true, force: true }); }
});

test("install.sh: macOS's shasum, and openssl, check the download as sha256sum does; a wrong checksum is refused by each", () => {
  const fx = fixture();
  try {
    for (const tool of ["shasum", "openssl"]) {
      const tools = [...BASE_TOOLS, "xz", tool];
      const r = run(fx, { s: "Darwin", m: "arm64", tools });
      assert.equal(r.status, 0, r.stderr);
      assert.equal(r.installed, "sagebrush 9.9.9 aarch64-apple-darwin");
      const sums = join(fx.base, "releases", "v9.9.9", "SHA256SUMS");
      const good = readFileSync(sums, "utf8");
      writeFileSync(sums, good.replace(/^[0-9a-f]{64}(?=  sagebrush-aarch64-apple-darwin\.xz)/m, "0".repeat(64)));
      try {
        const bad = run(fx, { s: "Darwin", m: "arm64", tools });
        assert.equal(bad.status, 1);
        assert.match(bad.stderr, /not 0{64} as SHA256SUMS says: not installed/);
        assert.equal(bad.installed, null);
      } finally { writeFileSync(sums, good); }
    }
  } finally { rmSync(fx.root, { recursive: true, force: true }); }
});

test("install.sh: an executable that doesn't run here fails the install (status 1), and no temporary file is left", () => {
  const fx = fixture();
  try {
    const r = run(fx, { env: { SAGEBRUSH_VERSION: "6.6.6" } });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /but it doesn't run here: cannot execute/);
    assert.doesNotMatch(r.stderr, /sagebrush install: installed \S+ \(/);
    assert.equal(r.installed, "(exit 1)");
    const ok = run(fx);
    assert.equal(ok.status, 0, ok.stderr);
    assert.deepEqual(readdirSync(ok.dir), ["sagebrush"]);
  } finally { rmSync(fx.root, { recursive: true, force: true }); }
});

test("install.sh: no xz: python3's lzma unpacks it; neither: the hint; other systems: pip install sagebrush or the .zip", () => {
  const fx = fixture();
  try {
    const py = which("python3") ? run(fx, { tools: [...BASE_TOOLS, "sha256sum", "python3"] }) : null;
    if (py) assert.equal(py.installed, `sagebrush 9.9.9 ${TARGETS[0]}`, py.stderr);
    let r = run(fx, { tools: [...BASE_TOOLS, "sha256sum"] });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /unpacking needs xz/);
    r = run(fx, { s: "FreeBSD" });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /pip install sagebrush/);
    r = run(fx, { m: "riscv64" });
    assert.match(r.stderr, /pip install sagebrush/);
    r = run(fx, { s: "MINGW64_NT-10.0" });
    assert.match(r.stderr, /windows-msvc\.zip/);
  } finally { rmSync(fx.root, { recursive: true, force: true }); }
});
