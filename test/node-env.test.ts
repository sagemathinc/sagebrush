import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertNodeSees } from "./node-env";

// assertNodeSees reads the probe child's answer between markers of its own (#6728): output a NODE_OPTIONS preload
// prints, even in the marker's form, is never taken for the answer; and a child that doesn't see the value still fails.
const dir = mkdtempSync(join(tmpdir(), "sb-node-env-"));
process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
function withPreload(code: string, f: () => void): void {
  const pre = join(dir, `pre-${Math.random().toString(36).slice(2)}.mjs`);
  writeFileSync(pre, code);
  const saved = process.env.NODE_OPTIONS;
  process.env.NODE_OPTIONS = `${saved ?? ""} --import=${pre}`.trim();
  try { f(); } finally { if (saved === undefined) delete process.env.NODE_OPTIONS; else process.env.NODE_OPTIONS = saved; }
}

test("a preload that prints a marker of its own is not taken for the probe's answer (#6728)", () => {
  for (const out of ["<<sb-env:startup>>", "<<sb-env:undefined>>", "<<sb-env:/tmp>>", "<<sb-env-0:startup>>", "<<sb-env"])
    withPreload(`process.stdout.write(${JSON.stringify(out)});`, () => {
      assert.doesNotThrow(() => assertNodeSees("TMPDIR"), out);
      assert.doesNotThrow(() => assertNodeSees("TZDIR"), out);
    });
});

test("a child that doesn't see the value still fails, with or without a preload's marker", () => {
  for (const name of ["TMPDIR", "TZDIR"] as const) {
    withPreload(`delete process.env.${name};`, () => assert.throws(() => assertNodeSees(name), /does not see/));
    withPreload(`process.stdout.write("<<sb-env:/sagebrush-env-probe>>"); delete process.env.${name};`, () =>
      assert.throws(() => assertNodeSees(name), /does not see/));
  }
});
