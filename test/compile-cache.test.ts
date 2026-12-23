import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The per-user cache of compiled library modules (src/compile.ts compileCached). It is on in a bundled build, which has
// a build id: here the unbundled CLI is given one by a preloaded file.
test("a damaged or cut file of the compiled-module cache is made again, never run", () => {
  const dir = mkdtempSync(join(tmpdir(), "sagebrush-cache-"));
  try {
    const id = join(dir, "id.cjs"), home = join(dir, "cache");
    mkdirSync(home);
    writeFileSync(id, `globalThis.__SAGEBRUSH_BUILD_ID__ = "test";\n`);
    const program = "import json, decimal, fractions; print(json.dumps([1, 2]), decimal.Decimal(1) / 3, fractions.Fraction(1, 3))";
    const run = () => {
      const r = spawnSync(process.execPath, ["-r", id, join(__dirname, "../src/cli.js"), "-c", program], { encoding: "utf8", env: { ...process.env, XDG_CACHE_HOME: home, SAGEBRUSH_NO_COMPILE_CACHE: "" } });
      assert.equal(r.signal, null, "ended by a signal");
      assert.equal(r.stderr, "");
      return r.stdout;
    };
    const want = "[1, 2] 0.3333333333333333333333333333 1/3\n";
    assert.equal(run(), want);
    const cache = join(home, "sagebrush", "pyjs-test");
    const files = readdirSync(cache).filter((f) => f.endsWith(".v8")).map((f) => join(cache, f));
    assert.ok(files.length > 5, `${files.length} cached files`);
    const good = files.map((f) => readFileSync(f));
    const damage: [string, (b: Buffer) => Buffer][] = [
      ["bits flipped through the bytecode", (b) => { const c = Buffer.from(b); for (let i = 200; i < c.length; i += 997) c[i] ^= 4; return c; }],
      ["cut in half", (b) => b.subarray(0, b.length >> 1)],
      ["only a sum", (b) => b.subarray(0, 32)],
      ["empty", () => Buffer.alloc(0)],
      ["without the sum", (b) => b.subarray(32)],
    ];
    for (const [what, f] of damage) {
      files.forEach((path, i) => writeFileSync(path, f(good[i])));
      assert.equal(run(), want, what);
      // (and made again, so that the next start is a fast one)
      files.forEach((path, i) => assert.ok(!readFileSync(path).equals(f(good[i])), `${what}: ${path}`));
    }
    // (whole files are read and kept as they are)
    const again = files.map((f) => readFileSync(f));
    assert.equal(run(), want);
    files.forEach((path, i) => assert.ok(readFileSync(path).equals(again[i]), path));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
