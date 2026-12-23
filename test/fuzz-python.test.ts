import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// The Python differential fuzzer's pinned seeds (fuzz/python/README.md): each domain's generator makes the same
// program from a seed everywhere, and fuzz/python/pinned/<domain>.out holds what CPython 3.14.10 left (the files, by
// SHA-1 prefix) and read for each seed pinned. Sagebrush must leave the same files and read the same values, except a
// read CPython marks HELD (a writer of the file still open there: the accepted held-writer divergence), and the files of a
// seed with "held", which are Sagebrush's by the same divergence: an appender still open when its file is opened again
// has written what it holds, so its bytes come first (design/python-deviations.md, 'AB' for 'BA'). The programs
// are straight-line (no loops, at most 16 statements), so no time limit is needed and the result is the same on every
// host.
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");

function runPinned(domain: string): string[] {
  const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), crypto = require("node:crypto");
  const gen = require(join(ROOT, "fuzz/python/gen", domain + ".cjs"));
  const bad: string[] = [];
  const pinned = readFileSync(join(ROOT, "fuzz/python/pinned", domain + ".out"), "utf8").trimEnd().split("\n").map((l: string) => JSON.parse(l));
  for (const p of pinned) {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "pyfuzz-"));
    const f = d + ".py";
    fs.writeFileSync(f, gen.program(p.s));
    // (what the program printed, whatever its exit: a program may end in an exception CPython raises too, such as
    // truncate(-1)'s ValueError)
    // (a cap per program, far above the slowest (a 9 MiB write, a few seconds), so a hang fails as such)
    const run = spawnSync(process.execPath, [CLI, f], { cwd: d, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 120_000, maxBuffer: 1 << 26 });
    assert.equal(run.error, undefined, `seed ${p.s}: ${run.error}`);
    const out: string[] = run.stdout.split("\n");
    if (out.length && out[out.length - 1] === "") out.pop();
    const files: Record<string, string> = {};
    for (const n of fs.readdirSync(d).sort()) files[n] = crypto.createHash("sha1").update(fs.readFileSync(path.join(d, n))).digest("hex").slice(0, 10);
    fs.rmSync(d, { recursive: true });
    fs.rmSync(f);
    // (Sagebrush prints "-" where CPython printed HELD or FREE; the value read follows)
    const reads: [string | null, string][] = [];
    for (let i = 0; i < out.length; i++) {
      if (out[i] === "-" && i + 1 < out.length) reads.push(["-", out[++i]]);
      else reads.push([null, out[i]]);
    }
    if (p.rc !== undefined && run.status !== p.rc) bad.push(`seed ${p.s}: exit status ${run.status} (CPython ${p.rc})`);
    else if (JSON.stringify(files) !== JSON.stringify(p.held ?? p.files)) bad.push(`seed ${p.s}: files ${JSON.stringify(files)} (${p.held ? "expected, held" : "CPython"} ${JSON.stringify(p.held ?? p.files)})`);
    else if (reads.length !== p.reads.length) bad.push(`seed ${p.s}: ${reads.length} lines (CPython ${p.reads.length})`);
    else p.reads.forEach(([mark, value]: [string | null, string], i: number) => {
      if (mark !== "HELD" && reads[i][1] !== value) bad.push(`seed ${p.s}: read ${i} ${reads[i][1]} (CPython ${value})`);
    });
  }
  return bad;
}

// (200 programs, about 100 s alone and 210 s on an oversubscribed runner: a timeout of its own, above CI's 300 s
// default, so a slow runner does not fail it; its weight is in node-test-weights.json)
test("the files domain's pinned seeds leave CPython 3.14.10's files and read its values", { timeout: 900_000 }, () => {
  assert.deepEqual(runPinned("files"), []);
});

test("a seed is the same program every time", () => {
  const gen = require(join(ROOT, "fuzz/python/gen/files.cjs"));
  const h = (s: number) => require("node:crypto").createHash("sha1").update(gen.program(s)).digest("hex");
  // (a literal: the generator must not change under the pinned seeds, which are its programs)
  assert.equal(h(12345), "83c58f3bf76fd88e71378e692fcf61ca52bcd7e9");
  assert.notEqual(h(12345), h(12346));
});
