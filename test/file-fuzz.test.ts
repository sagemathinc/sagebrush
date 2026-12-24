import test from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fuzzProgram, listing } from "./file_fuzz_gen";

// Random file programs (test/file_fuzz_gen.ts), each run in its own directory, the files it leaves compared with
// CPython 3.14.10's: test/file_fuzz.out lists, for each seed pinned, what CPython leaves. The seeds pinned are those
// whose result is CPython's today; the others meet what an unclosed file's lifetime decides without reference counts
// (#14002, #14006, #13865), where the files a program leaves are master's (design/python-deviations.md).
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const PINNED: [number, string][] = readFileSync(join(ROOT, "test/file_fuzz.out"), "utf8").trimEnd().split("\n").map((l) => {
  const i = l.indexOf(" ");
  // ("-": a program that leaves no files)
  const want = l.slice(i + 1);
  return [Number(l.slice(0, i)), want === "-" ? "" : want];
});

function runIn(cmd: string, args: string[], src: string): Promise<string> {
  const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
  return new Promise((resolve) => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "file-fuzz-"));
    const f = d + ".py";
    fs.writeFileSync(f, src);
    execFile(cmd, [...args, f], { cwd: d, timeout: 120000 }, () => {
      const l = listing(d);
      fs.rmSync(d, { recursive: true });
      fs.rmSync(f);
      resolve(l);
    });
  });
}

async function each(cmd: string, args: string[]): Promise<string[]> {
  const bad: string[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (next < PINNED.length) {
      const [seed, want] = PINNED[next++];
      const got = await runIn(cmd, args, fuzzProgram(seed));
      if (got !== want) bad.push(`seed ${seed}: ${got} (CPython: ${want})`);
    }
  }));
  return bad;
}

test("random file programs leave the files CPython 3.14.10 leaves", async () => {
  assert.ok(PINNED.length > 180);
  assert.deepEqual(await each(process.execPath, [CLI]), []);
});

test("file_fuzz.out is what CPython 3.14.10 leaves", async (t) => {
  let v = "";
  try {
    v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  } catch {
    return t.skip("no python3");
  }
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not 3.14.10`);
  assert.deepEqual(await each("python3", ["-I"]), []);
});
