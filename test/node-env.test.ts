import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { assertNodeSees } from "./node-env";

// assertNodeSees reads the probe child's answer between markers of its own (#6728): output a NODE_OPTIONS preload
// prints, even in the marker's form, is never taken for the answer; and a child that doesn't see the value still fails.
// (a directory name with a space and a #: the preload goes into NODE_OPTIONS as a file URL; Codex on #11140)
const dir = mkdtempSync(join(tmpdir(), "sb node-env #"));
process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
function withPreload(code: string, f: () => void): void {
  const pre = join(dir, `pre-${Math.random().toString(36).slice(2)}.mjs`);
  writeFileSync(pre, code);
  const saved = process.env.NODE_OPTIONS;
  process.env.NODE_OPTIONS = `${saved ?? ""} --import=${pathToFileURL(pre).href}`.trim();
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

test("a preload that logs the probe's command line is not taken for its answer, and each call has a nonce of its own (#11140)", () => {
  for (const name of ["TMPDIR", "TZDIR"] as const)
    withPreload("console.log(process.execArgv); console.log(process.argv);", () => assert.doesNotThrow(() => assertNodeSees(name)));
  const log = join(dir, "argv.log");
  withPreload(`import { appendFileSync } from "node:fs"; appendFileSync(${JSON.stringify(log)}, process.argv.slice(1).join(" ") + "\\n");`, () => {
    assertNodeSees("TMPDIR");
    assertNodeSees("TMPDIR");
  });
  const nonces = readFileSync(log, "utf8").trim().split("\n");
  assert.equal(nonces.length, 2);
  assert.notEqual(nonces[0], nonces[1]);
});
