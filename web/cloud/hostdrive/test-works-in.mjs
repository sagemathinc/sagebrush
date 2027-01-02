// Which agents hold a folder that is to be put away: those in it, below it or around it, but not every agent that began in the home folder.
// ci: checks.1 order=60 runner=bun
import { mkdtempSync, mkdirSync, symlinkSync, realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { worksIn } from "../../../host/src/drive/works-in.ts";

let n = 0; const bad = [];
const is = (got, want, what) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { bad.push(what); console.log(`FAIL ${what}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`); } };
const top = realpathSync(mkdtempSync(join(tmpdir(), "works-in-"))), home = join(top, "home"), work = join(home, "work"), data = join(work, "data");
try {
  mkdirSync(join(data, "deep"), { recursive: true }); mkdirSync(join(work, "data2")); symlinkSync(home, join(top, "link"));
  const at = (f) => realpathSync(f), now = 1_000_000;
  const held = (folder, x = {}) => worksIn([{ folder, running: true, updated: 0, ...x }], data, { at, whole: [home, work], now, within: x.within }).length === 1;
  is(held(data), true, "an agent in the folder holds it");
  is(held(join(data, "deep")), true, "one in a folder in it holds it");
  is([held(home), held(work)], [false, false], "one that began in the home folder or the work folder doesn't");
  is(held(join(top, "link")), false, "…nor by another name of the home folder");
  is(held(join(top, "link/work/data")), true, "one in it by another name holds it");
  is(held(join(work, "data2")), false, "a folder whose name begins the same is another");
  is(worksIn([{ folder: work, running: true, updated: 0 }], data, { at, whole: [home], now }).length, 1, "one in a folder around it, neither home nor work folder, holds it");
  is(worksIn([{ folder: home, running: true, updated: 0 }], home, { at, whole: [home, work], now }).length, 1, "the home folder itself is held by who works in it");
  is(held(data, { running: false, updated: now - 10 }), false, "one that doesn't run doesn't hold it");
  is([held(data, { running: false, updated: now - 10, within: 60 }), held(data, { running: false, updated: now - 100, within: 60 })], [true, false], "…but where who worked lately is asked for, one that did");
  is(held(null), false, "a conversation without a folder holds nothing");
  is(held(join(data, "gone")), true, "a folder that is gone counts by its written path");
} finally { rmSync(top, { recursive: true, force: true }); }
if (bad.length) { console.log(`works-in: ${bad.length} of ${n} failed`); process.exit(1); }
console.log(`works-in: all ${n} passed`);
