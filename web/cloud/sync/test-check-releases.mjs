// ci: web-sync.10 order=90
// The release registry's check: the committed web/cloud/sync/releases.json is the frozen registry, and any change to it
// (an appended entry, an edited one, a reformat) fails; the shape rules on their own.
//   node web/cloud/sync/test-check-releases.mjs
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { checkReleases, shapeOf } from "./check-releases.mjs";

let failed = 0, n = 0;
const ok = (c, m) => { n++; console.log(`${c ? "ok" : "FAIL"} - ${m}`); if (!c) failed++; };
const text = readFileSync(new URL("./releases.json", import.meta.url), "utf8");
ok(checkReleases(text).length === 0, `the committed registry is the frozen one: ${JSON.stringify(checkReleases(text))}`);
const r = spawnSync(process.execPath, [new URL("./check-releases.mjs", import.meta.url).pathname], { encoding: "utf8" });
ok(r.status === 0 && /n1\.\.n63/.test(r.stdout), "the CLI passes on it");
const appended = text.replace(/\n\]\n$/, `,\n  {"n": 64, "core": "${"a".repeat(40)}"}\n]\n`);
ok(checkReleases(appended).some((w) => /isn't the frozen registry/.test(w)), "an appended entry: refused (later releases are derived, never appended)");
ok(checkReleases(text.replace('"n": 63', '"n": 64')).some((w) => /isn't the frozen registry/.test(w)), "an edited n: refused");
ok(checkReleases(text.replace(/\n/g, "\r\n")).some((w) => /isn't the frozen registry/.test(w)), "a reformat: refused");
ok(checkReleases("not json").some((w) => /isn't JSON/.test(w)), "not JSON: refused");
const C = (c) => c.repeat(40);
ok(shapeOf([{ n: 1, core: C("1") }, { n: 2, core: C("2") }]).length === 0, "shape: n 1, 2 with distinct cores");
ok(/no gap/.test(shapeOf([{ n: 1, core: C("1") }, { n: 3, core: C("2") }]).join()), "shape: a gap");
ok(/registered twice/.test(shapeOf([{ n: 1, core: C("1") }, { n: 2, core: C("1") }]).join()), "shape: a core twice");
ok(/40 lowercase hex/.test(shapeOf([{ n: 1, core: "x" }]).join()), "shape: a bad sha");
ok(/exactly \{n, core\}/.test(shapeOf([{ n: 1, core: C("1"), x: 1 }]).join()), "shape: an extra field");
console.log(failed ? `${failed} of ${n} failed` : `all ${n} passed`);
process.exit(failed ? 1 : 0);
