import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Slices and indices whose __index__ changes its answer or the sequence, a released, strided or Python-made buffer given
// to whatever takes one, and the texts of a wrong index: what CPython 3.14.10 prints for each.
const ROOT = join(__dirname, "../..");
const CASES = join(ROOT, "test/buffer_index_cases.py");
const OUT = join(ROOT, "test/buffer_index_cases.out");

test("indices and slices with a changing __index__, and buffers of every kind, are CPython 3.14.10's", () => {
  assert.equal(execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});

test("buffer_index_cases.out is what CPython 3.14.10 prints", (t) => {
  let v = "";
  try {
    v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  } catch {
    return t.skip("no python3");
  }
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});

// The browser has no Node Buffer: web/shims/process.ts puts a small class in its place. A member that class lacks is
// undefined there and works in every test run in Node, as Buffer.compare did: each == of two memoryviews threw.
test("the runtime uses only the members of Buffer that the browser's stand-in has", () => {
  const shim = readFileSync(join(ROOT, "web/shims/process.ts"), "utf8");
  const has = new Set([...shim.matchAll(/^  static (\w+)\(/gm)].map((m) => m[1]));
  assert.ok(has.has("from") && has.has("alloc"), "the stand-in's static members are found");
  const dir = join(ROOT, "src/runtime"), used: string[] = [], missing: string[] = [];
  for (const f of readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts"))) {
    readFileSync(join(dir, f), "utf8").split("\n").forEach((line, i) => {
      for (const m of line.replace(/(^|\s)\/\/.*/, "").matchAll(/\bBuffer\.(\w+)/g)) {
        used.push(m[1]);
        if (!has.has(m[1])) missing.push(`src/runtime/${f}:${i + 1}: Buffer.${m[1]}`);
      }
    });
  }
  assert.ok(used.length > 5, "the runtime's uses are found");
  assert.deepEqual(missing, []);
});
