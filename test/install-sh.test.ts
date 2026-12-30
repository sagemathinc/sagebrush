// scripts/install.sh (https://get.sagebrush.space/install.sh), run by dash, plain POSIX sh, against a fixture release
// served from file:// (SAGEBRUSH_BASE_URL): it picks the executable for the system uname names (the four POSIX
// targets), checks it against SHA256SUMS and refuses a mismatch, a missing line or no tool to check with, refuses a
// "latest" that isn't a release tag (never run as code), installs into SAGEBRUSH_INSTALL_DIR, runs `--version`, and
// unpacks with python3's lzma where there's no xz.  Each fixture executable says which target it is.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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
  // (v6.6.6's executable exits 1, as one built for another system would fail; v7.7.7's, run as the staged
  // .sagebrush.<pid>, sends TERM to the installer between the staging copy and the rename)
  // (v8.8.8's makes a directory named sagebrush beside itself, between the check and the rename; every other one runs
  // only as `--version`, so a check by any other argument fails)
  for (const v of ["v9.9.9", "v1.2.3", "v6.6.6", "v7.7.7", "v8.8.8"]) {
    const rel = join(base, "releases", v);
    mkdirSync(rel, { recursive: true });
    const sums: string[] = [];
    for (const t of TARGETS) {
      const exe = join(rel, `sagebrush-${t}`);
      writeFileSync(exe, v === "v6.6.6" ? `#!/bin/sh\necho "cannot execute" >&2\nexit 1\n`
        : v === "v7.7.7" ? `#!/bin/sh\nkill -TERM "\${0##*.}"\nsleep 1\necho "sagebrush 7.7.7"\n`
        : v === "v8.8.8" ? `#!/bin/sh\nmkdir "\${0%/*}/sagebrush"\necho "sagebrush 8.8.8"\n`
        : `#!/bin/sh\n[ "$1" = --version ] || exit 2\necho "sagebrush ${v.slice(1)} ${t}"\n`);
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
const BASE_TOOLS = ["sh", "dash", "cat", "head", "tr", "wc", "grep", "awk", "mktemp", "rm", "mkdir", "cp", "mv", "chmod", "curl", "printf"];

function run(fx: { root: string; base: string }, o: { s?: string; m?: string; tools?: string[]; env?: Record<string, string>; dir?: string; cwd?: string } = {}) {
  const dir = o.dir ?? join(fx.root, "install-" + Math.random().toString(36).slice(2));
  const bin = shim(fx.root, o.s ?? "Linux", o.m ?? "x86_64", o.tools ?? [...BASE_TOOLS, "xz", "sha256sum"]);
  const r = spawnSync(which("dash"), [script], {
    encoding: "utf8", timeout: 60000, cwd: o.cwd,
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

test("install.sh: a download cut off at any line, or anywhere in the last line, runs nothing (curl | sh reads stdin)", () => {
  const fx = fixture();
  try {
    const text = readFileSync(script, "utf8");
    const lines = text.split("\n");
    const last = lines.lastIndexOf("main sagebrush-install");
    assert.ok(last > 0);
    const head = lines.slice(0, last).join("\n") + "\n";
    const cuts = [...lines.slice(0, last).keys()].map((n) => lines.slice(0, n).join("\n") + "\n");
    for (let k = 0; k < "main sagebrush-install".length; k++) cuts.push(head + "main sagebrush-install".slice(0, k));
    const bin = shim(fx.root, "Linux", "x86_64", [...BASE_TOOLS, "xz", "sha256sum"]);
    for (const [n, input] of cuts.entries()) {
      const dir = join(fx.root, `cut-${n}`);
      const r = spawnSync(which("dash"), ["-s"], {
        input, encoding: "utf8", timeout: 60000,
        env: { PATH: bin, HOME: fx.root, SAGEBRUSH_BASE_URL: "file://" + fx.base, SAGEBRUSH_INSTALL_DIR: dir },
      });
      assert.ok(!existsSync(dir), `cut ${n} installed`);
      assert.ok(!r.stderr.includes("sagebrush install:"), `cut ${n} ran: ${r.stderr}`);
    }
    // (and the whole script, through stdin, does install)
    const whole = spawnSync(which("dash"), ["-s"], {
      input: text, encoding: "utf8", timeout: 60000,
      env: { PATH: bin, HOME: fx.root, SAGEBRUSH_BASE_URL: "file://" + fx.base, SAGEBRUSH_INSTALL_DIR: join(fx.root, "whole") },
    });
    assert.equal(whole.status, 0, whole.stderr);
    assert.ok(existsSync(join(fx.root, "whole", "sagebrush")));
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

test("install.sh: a processor without SSE4.2 is told so, and nothing is downloaded; one with it installs", () => {
  const fx = fixture();
  try {
    // (a grep that reads this processor's description in place of /proc/cpuinfo)
    const under = (flags: string, m = "x86_64") => {
      const cpu = join(fx.root, "cpuinfo"), dir = join(fx.root, "cpu-" + Math.random().toString(36).slice(2));
      writeFileSync(cpu, `processor\t: 0\nflags\t\t: ${flags}\n`);
      const bin = shim(fx.root, "Linux", m, [...BASE_TOOLS.filter((t) => t !== "grep"), "xz", "sha256sum"]);
      writeFileSync(join(bin, "grep"), `#!/bin/sh\nfor a; do shift; [ "$a" = /proc/cpuinfo ] && a=${cpu}; set -- "$@" "$a"; done\nexec ${which("grep")} "$@"\n`, { mode: 0o755 });
      const r = spawnSync(which("dash"), [script], { encoding: "utf8", timeout: 60000, env: { PATH: bin, HOME: fx.root, SAGEBRUSH_BASE_URL: "file://" + fx.base, SAGEBRUSH_INSTALL_DIR: dir } });
      return { ...r, installed: existsSync(join(dir, "sagebrush")) };
    };
    const old = under("fpu sse sse2 ssse3 sse4_1 lm");
    assert.equal(old.status, 1);
    assert.match(old.stderr, /processor has no SSE4\.2.*npx sagebrush/);
    assert.ok(!old.installed && !/downloading/.test(old.stderr), old.stderr);
    assert.ok(under("fpu sse sse2 ssse3 sse4_1 sse4_2 popcnt lm").installed);
    assert.ok(under("fp asimd", "aarch64").installed);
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
    assert.match(r.stderr, /(?:not|isn't) a release version/);
    assert.equal(existsSync(marker), false);
    assert.equal(run(fx, { env: { SAGEBRUSH_VERSION: "$(touch " + marker + ")" } }).status, 1);
    assert.equal(existsSync(marker), false);
    // (a valid tag followed by another line: the whole value must be the tag)
    writeFileSync(join(fx.base, "latest"), "v9.9.9\nextra\n");
    r = run(fx);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /(?:not|isn't) a release version/);
    assert.equal(r.installed, null);
    for (const bad of ["v9.\r9.9\n", "v9.\u00009.9\n"]) {
      writeFileSync(join(fx.base, "latest"), bad);
      r = run(fx);
      assert.equal(r.status, 1, JSON.stringify(bad));
      assert.match(r.stderr, /(?:not|isn't) a release version/);
      assert.equal(r.installed, null);
    }
    writeFileSync(join(fx.base, "latest"), "v9.9.9\r\n");
    r = run(fx);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.installed, "sagebrush 9.9.9 x86_64-unknown-linux-gnu");
    r = run(fx, { env: { SAGEBRUSH_VERSION: "9.9.9\nextra" } });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /(?:not|isn't) a release version/);
    assert.equal(r.installed, null);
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
    assert.match(r.stderr, /the new sagebrush doesn't run here: cannot execute \(not installed\)/);
    assert.doesNotMatch(r.stderr, /sagebrush install: installed \S+ \(/);
    assert.equal(r.installed, null);
    assert.ok(!existsSync(r.dir) || readdirSync(r.dir).length === 0, "a staged file was left");
    const ok = run(fx);
    assert.equal(ok.status, 0, ok.stderr);
    assert.deepEqual(readdirSync(ok.dir), ["sagebrush"]);
    // (an upgrade to one that doesn't run leaves the working one in place)
    const up = run(fx, { dir: ok.dir, env: { SAGEBRUSH_VERSION: "6.6.6" } });
    assert.equal(up.status, 1);
    assert.equal(up.installed, "sagebrush 9.9.9 x86_64-unknown-linux-gnu");
    assert.deepEqual(readdirSync(ok.dir), ["sagebrush"]);
    // (TERM between the staging copy and the rename: status 1, no staged file, the old one kept)
    const term = run(fx, { dir: ok.dir, env: { SAGEBRUSH_VERSION: "7.7.7" } });
    assert.notEqual(term.status, 0);
    assert.equal(term.installed, "sagebrush 9.9.9 x86_64-unknown-linux-gnu");
    assert.deepEqual(readdirSync(ok.dir), ["sagebrush"]);
    // (an upgrade that runs replaces the file by a rename: a new inode, so a running sagebrush keeps its old one)
    const before = statSync(ok.exe).ino;
    const again = run(fx, { dir: ok.dir, env: { SAGEBRUSH_VERSION: "1.2.3" } });
    assert.equal(again.status, 0, again.stderr);
    assert.equal(again.installed, "sagebrush 1.2.3 x86_64-unknown-linux-gnu");
    assert.notEqual(statSync(ok.exe).ino, before);
    // (a directory made at the destination after the check, before the rename: refused, the file taken back out)
    const raced = join(fx.root, "raced");
    const rr = run(fx, { dir: raced, env: { SAGEBRUSH_VERSION: "8.8.8" } });
    assert.equal(rr.status, 1);
    assert.match(rr.stderr, /sagebrush is there and isn't a file: not installed/);
    assert.doesNotMatch(rr.stderr, /sagebrush install: installed \S+ \(/);
    assert.deepEqual(readdirSync(raced), ["sagebrush"]);
    assert.deepEqual(readdirSync(join(raced, "sagebrush")), []);
    // (an install folder whose name starts with -: the same folder as ./-bin)
    const dash = run(fx, { dir: "-bin", cwd: fx.root });
    assert.equal(dash.status, 0, dash.stderr);
    assert.equal(version(join(fx.root, "-bin", "sagebrush")), "sagebrush 9.9.9 x86_64-unknown-linux-gnu");
    // (a directory named sagebrush in the way: refused, and left as it was)
    const blocked = join(fx.root, "blocked");
    mkdirSync(join(blocked, "sagebrush"), { recursive: true });
    const b = run(fx, { dir: blocked });
    assert.equal(b.status, 1);
    assert.match(b.stderr, /sagebrush is there and isn't a file: not installed/);
    assert.deepEqual(readdirSync(blocked), ["sagebrush"]);
    assert.deepEqual(readdirSync(join(blocked, "sagebrush")), []);
  } finally { rmSync(fx.root, { recursive: true, force: true }); }
});

test("install.sh: an uppercase digest is accepted; a backslash in TMPDIR doesn't change the digest read", () => {
  const fx = fixture();
  try {
    const sums = join(fx.base, "releases", "v9.9.9", "SHA256SUMS");
    writeFileSync(sums, readFileSync(sums, "utf8").replace(/^[0-9a-f]{64}/gm, (h) => h.toUpperCase()));
    let r = run(fx);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.installed, "sagebrush 9.9.9 x86_64-unknown-linux-gnu");
    const odd = join(fx.root, "tmp\\dir");
    mkdirSync(odd);
    for (const tool of ["sha256sum", "shasum", "openssl"]) {
      r = run(fx, { tools: [...BASE_TOOLS, "xz", tool], env: { TMPDIR: odd } });
      assert.equal(r.status, 0, `${tool}: ${r.stderr}`);
      assert.equal(r.installed, "sagebrush 9.9.9 x86_64-unknown-linux-gnu");
    }
  } finally { rmSync(fx.root, { recursive: true, force: true }); }
});

test("install.sh: with no curl, GNU wget only for an https:// base and with no redirects; another wget is refused", () => {
  const fx = fixture();
  try {
    const tools = BASE_TOOLS.filter((t) => t !== "curl");
    // (a stand-in GNU wget that logs its arguments and fails, so nothing is fetched)
    const log = join(fx.root, "wget.log");
    const fake = (banner: string) => {
      const d = join(fx.root, "w-" + Math.random().toString(36).slice(2));
      mkdirSync(d);
      writeFileSync(join(d, "wget"), `#!/bin/sh\n[ "$1" = --version ] && { echo "${banner}"; exit 0; }\necho "$*" >> ${log}\nexit 4\n`);
      chmodSync(join(d, "wget"), 0o755);
      return d;
    };
    const runW = (banner: string, base: string) => {
      const bin = shim(fx.root, "Linux", "x86_64", [...tools, "xz", "sha256sum"]);
      const dir = join(fx.root, "w-install-" + Math.random().toString(36).slice(2));
      return spawnSync(which("dash"), [script], { encoding: "utf8", timeout: 60000,
        env: { PATH: `${fake(banner)}:${bin}`, HOME: fx.root, SAGEBRUSH_BASE_URL: base, SAGEBRUSH_INSTALL_DIR: dir } });
    };
    let r = runW("GNU Wget 1.21.4 built on linux-gnu.", "http://127.0.0.1:9");
    assert.equal(r.status, 1);
    assert.match(r.stderr, /with wget, http:\/\/127\.0\.0\.1:9 must be an https:\/\/ address/);
    assert.equal(existsSync(log), false);
    r = runW("GNU Wget 1.21.4 built on linux-gnu.", "https://get.example.invalid");
    assert.equal(r.status, 1);
    assert.match(readFileSync(log, "utf8"), /^-q --max-redirect=0 -O \S+ https:\/\/get\.example\.invalid\/latest$/m);
    rmSync(log);
    r = runW("BusyBox v1.36.1 (2024-01-01) multi-call binary.", "https://get.example.invalid");
    assert.equal(r.status, 1);
    assert.match(r.stderr, /this needs curl \(or GNU wget\)/);
    assert.equal(existsSync(log), false);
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
