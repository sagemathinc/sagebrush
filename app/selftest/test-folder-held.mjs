// ci: web-runner order=296 runner=bun
// The self-test's wait for a web view's data folder (app/selftest/folder-held.mjs): held while its lock file is there
// or it can't be renamed, free after, and a folder held to the end is said, never passed.
//   bun app/selftest/test-folder-held.mjs
import { existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { heldBy, untilFree } from "./folder-held.mjs";

let fails = 0, checks = 0;
const ok = (c, what) => { checks++; console.log((c ? "ok   " : "FAIL ") + what); if (!c) fails++; };
const root = mkdtempSync(join(tmpdir(), "folder-held-")), dir = join(root, "doc-1");
try {
  mkdirSync(join(dir, "EBWebView"), { recursive: true });
  writeFileSync(join(dir, "EBWebView", "x"), "1");
  ok(heldBy(dir) === "" && existsSync(join(dir, "EBWebView", "x")) && readdirSync(root).join() === "doc-1", "a folder nothing holds is free, and is as it was");
  writeFileSync(join(dir, "EBWebView", "lockfile"), "");
  ok(/lock file/.test(heldBy(dir)), "held: its web view's lock file is there");
  rmSync(join(dir, "EBWebView", "lockfile"));
  const no = (code) => () => { throw Object.assign(new Error(code), { code }); };
  ok(heldBy(dir, { rename: no("EPERM") }) === "it can't be renamed (EPERM)", "held: it can't be renamed, with the reason");
  let calls = 0;
  ok(heldBy(dir, { rename: (a, b) => { if (++calls === 2) no("EPERM")(); renameSync(a, b); } }) === "" && calls === 3 && readdirSync(root).join() === "doc-1", "the rename back refused once: tried again, and the folder is as it was");
  ok(heldBy(join(root, "gone")) === "", "a folder that isn't there is free");

  let t = 0;
  const clock = { now: () => t, wait: async (ms) => { t += ms; } };
  const until = (ms) => () => (t < ms ? "held" : "");
  let r = await untilFree(["a"], 60000, { ...clock, held: until(0) });
  ok(r.ms === 0 && !r.first && !r.last, "free at once: no wait");
  t = 0; r = await untilFree(["a"], 60000, { ...clock, held: until(15000) });
  ok(r.ms === 15000 && r.first === "held" && r.last === "", "held for 15 s: waited for, then free");
  t = 0; r = await untilFree(["a", "b"], 60000, { ...clock, held: (d) => (d === "b" ? "b held" : "") });
  ok(r.ms === 60000 && r.last === "b held", "one of two held to the end: said, after the whole minute");
} finally { rmSync(root, { recursive: true, force: true }); }
console.log(fails ? `${fails} of ${checks} failed` : `test-folder-held: all ${checks} passed`);
process.exit(fails ? 1 : 0);
