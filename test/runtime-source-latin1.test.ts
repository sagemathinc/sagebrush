import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// V8 stores a script's source one byte per character only while every character is Latin-1 (U+0000-U+00FF); a
// single other character (a literal micro sign in a regex, #18979) makes it two-byte, doubling the heap the source
// takes on every start for a module the runtime loads unconditionally. Such characters are written as escapes.
const root = join(__dirname, "..", "..");
const files = ["src/runtime/numpy.ts"];

for (const f of files) {
  test(`${f} and its build are Latin-1 only`, () => {
    for (const path of [join(root, f), join(root, "dist", f.replace(/\.ts$/, ".js"))]) {
      const text = readFileSync(path, "utf8");
      const bad = [...text].map((c, i) => [c, i] as const).filter(([c]) => c.codePointAt(0)! > 0xff);
      assert.deepEqual(bad.slice(0, 5).map(([c, i]) => `${JSON.stringify(c)} at ${i}`), [], path);
    }
  });
}

test("a datetime64 dtype in microseconds written with the micro sign is still refused as a datetime", () => {
  const cli = join(__dirname, "..", "src", "cli.js");
  const code = "import numpy as np\ntry:\n    np.dtype('datetime64[\\u03bcs]')\nexcept NotImplementedError as e:\n    print(e)\n";
  const out = execFileSync(process.execPath, [cli, "-c", code], { encoding: "utf8", timeout: 30_000 });
  assert.equal(out.trim(), "dtype 'datetime64[\u03bcs]': datetime64 and timedelta64 are not supported by sagebrush's numpy yet");
});
