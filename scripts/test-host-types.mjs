#!/usr/bin/env node
// ci: checks.1 order=67
// scripts/host-types.mjs: which errors count as new, and that tsc really reads the host's code.
//   node scripts/test-host-types.mjs
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { BUN, check, errorsOf, newOnes } from "./host-types.mjs";

const e = (file, code, text, line = 1) => ({ file, line, code, text }), few = "Expected 2-3 arguments, but got 1.";
const old = [e("a.ts", "TS2554", few), e("a.ts", "TS2322", "Type '\"x\" | \"y\"' is not assignable to type '\"x\"'.")];
assert.deepEqual(newOnes(old, old.map((x) => ({ ...x, line: 9 }))), [], "old ones on other lines aren't new");
assert.deepEqual(newOnes(old, old.map((x) => ({ ...x, file: "b.ts" }))), [], "a moved file's aren't new");
assert.deepEqual(newOnes(old, [old[0], e("a.ts", "TS2322", "Type '\"x\" | \"y\" | \"z\"' is not assignable to type '\"x\"'.")]), [], "an old one whose type got a member isn't new");
assert.equal(newOnes(old, [...old, e("a.ts", "TS2554", few, 40)]).length, 2, "one more of the same is new (all of that kind are shown)");
assert.deepEqual(newOnes([], old), old);
assert.deepEqual(errorsOf("a.ts(3,4): error TS7006: implicit\n  more\na.ts(5,1): error TS2554: " + few + "\nerror TS5112: tsconfig\n"), [e("a.ts", "TS2554", few, 5), e("", "TS5112", "tsconfig", 0)]);

const dir = mkdtempSync(join(tmpdir(), "host-types-test-"));
try {
  mkdirSync(join(dir, "host/src"), { recursive: true });
  symlinkSync(join(fileURLToPath(import.meta.url), "..", "..", "node_modules"), join(dir, "node_modules"));
  writeFileSync(join(dir, "bun.d.ts"), BUN);
  writeFileSync(join(dir, "host/src/late.ts"), "export const late = (chat: string, at: number): boolean => chat.length > at;\n");
  const use = (call) => writeFileSync(join(dir, "host/src/use.ts"), `import { Database, type Statement } from "bun:sqlite";
import { spawn, type Subprocess } from "bun";
import { readFileSync } from "node:fs";
import { late } from "./late.ts";
let s: Statement<string> | null = null, p: Subprocess<"pipe"> = spawn(["true"]);
const l = [];
for (const x of [1, 2]) l.push({ x, at: import.meta.dir + readFileSync("a", "utf8") });
export const all = [l, s, p, new Database("x").query("y"), Bun.version, Bun.serve<{ id: string }>({}), ${call}];
`);
  use('late("c", 1)');
  const before = await check(dir, join(dir, "bun.d.ts"));
  assert.deepEqual(before, [], "ordinary code of the host's has no error");
  use("late(1)");
  const now = await check(dir, join(dir, "bun.d.ts"));
  assert.deepEqual(newOnes(before, now).map((x) => [x.file, x.line, x.code]), [["host/src/use.ts", 8, "TS2554"]], "a call left in its old form is found");
  await assert.rejects(check(dir, "--no-such-option"), /didn't check/, "a tsc that doesn't get to the code is said, not passed");
} finally { rmSync(dir, { recursive: true, force: true }); }
console.log("host-types: all passed");
