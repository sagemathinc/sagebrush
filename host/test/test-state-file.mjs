// Versioned state files (host/src/state-file.ts): fresh, current, migrated (and written back), newer (refused, left
// as it is), not a state file (refused, left as it is), atomic writes with mode 0600.
//   bun host/test/test-state-file.mjs
// ci: checks.1 order=52 runner=bun
import { chmodSync, lstatSync, mkdirSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { loadKeys } from "../src/link/keys.ts";
import { readState, StateFileError, writeState } from "../src/state-file.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("state-file");
const home = tempHome();
const f = { name: "test list", version: 3, initial: () => ({ items: [] }), migrations: { 0: (d) => ({ list: d }), 1: (d) => ({ items: d.list }), 2: (d) => ({ items: d.items.map(String) }) }, check: (d) => { if (!Array.isArray(d?.items)) throw new Error("items must be a list"); return d; } };
const refused = (path, re, what) => { const before = readFileSync(path, "utf8"); let e = null; try { readState(path, f); } catch (x) { e = x; } ok(e instanceof StateFileError && re.test(e.message) && readFileSync(path, "utf8") === before, what, e?.message); };

const p = join(home, "s.json");
ok(JSON.stringify(readState(p, f)) === '{"items":[]}', "absent: the initial value");
writeState(p, f, { items: ["a"] });
ok(readFileSync(p, "utf8") === '{"v":3,"data":{"items":["a"]}}', "written as {v, data} at the current version");
ok((statSync(p).mode & 0o777) === 0o600, "mode 0600");
ok(readdirSync(home).length === 1, "no temporary file left beside it");
ok(JSON.stringify(readState(p, f)) === '{"items":["a"]}', "read back");

const p0 = join(home, "proto.json"); writeFileSync(p0, JSON.stringify([1, 2]));
ok(JSON.stringify(readState(p0, f)) === '{"items":["1","2"]}', "the prototype's unversioned file (version 0) migrated through every step");
ok(JSON.parse(readFileSync(p0, "utf8")).v === 3, "…and written back at the current version");
const p1 = join(home, "v1.json"); writeFileSync(p1, JSON.stringify({ v: 1, data: { list: [7] } }));
ok(JSON.stringify(readState(p1, f)) === '{"items":["7"]}', "an older version migrated from where it is");

const pn = join(home, "newer.json"); writeFileSync(pn, JSON.stringify({ v: 4, data: { items: [], more: 1 } }));
refused(pn, /newer Sagebrush.*version 4.*up to 3/, "a newer version: refused, with why, and left as it is");
const pj = join(home, "junk.json"); writeFileSync(pj, "{not json");
refused(pj, /not JSON/, "not JSON: refused and left as it is");
const pb = join(home, "badv.json"); writeFileSync(pb, JSON.stringify({ v: "3", data: {} }));
refused(pb, /not a test list file/, "a version that isn't an integer: refused");
const pc = join(home, "bad.json"); writeFileSync(pc, JSON.stringify({ v: 3, data: { items: 5 } }));
refused(pc, /items must be a list/, "data that fails the format's check: refused, with the check's reason");
const nomig = { ...f, migrations: { 0: f.migrations[0] } };
const pm = join(home, "gap.json"); writeFileSync(pm, JSON.stringify({ v: 1, data: { list: [] } }));
{ let e = null; try { readState(pm, nomig); } catch (x) { e = x; } ok(e instanceof StateFileError && /no migration to 2/.test(e.message), "a missing migration step: refused, never skipped", e?.message); }
const strict = { ...f, migrations: undefined };
const pu = join(home, "unversioned.json"); writeFileSync(pu, "[]");
{ let e = null; try { readState(pu, strict); } catch (x) { e = x; } ok(e instanceof StateFileError && /no version/.test(e.message), "an unversioned file where the format has no version 0: refused", e?.message); }
// boundaries (a mutation sweep, Dec 20)
{ let e = null; try { readState(join(home, "none.json"), { ...f, version: 0 }); } catch (x) { e = x; } ok(e && /version must be an integer >= 1/.test(e?.message), "a format's version must be at least 1", e?.message); }
const pv1 = join(home, "v1only.json"); writeFileSync(pv1, '{ "v": 1, "data": {"list": [1]} }');
ok(JSON.stringify(readState(pv1, { ...f, version: 1, check: undefined })) === '{"list":[1]}' && readFileSync(pv1, "utf8") === '{ "v": 1, "data": {"list": [1]} }', "version 1 read at version 1: no migration, and the file isn't rewritten");
const pcur = join(home, "current.json"); writeFileSync(pcur, '{"v": 3, "data": {"items": ["x"]}}');
readState(pcur, f);
ok(readFileSync(pcur, "utf8") === '{"v": 3, "data": {"items": ["x"]}}', "a file already at the current version is never rewritten by a read");
// (review #2: an object with "v" and other fields is refused, never read as a prototype file)
const px = join(home, "extra.json"); writeFileSync(px, '{"v":2,"data":{"items":[]},"metadata":1}');
refused(px, /other than data/, "a versioned file with extra fields: refused, left as it is");
// (review #1: a write cut short (here a 1 KB file-size limit) fails and leaves the old file whole)
{
  const pw = join(home, "limited.json");
  writeState(pw, f, { items: ["old"] });
  const before = readFileSync(pw, "utf8");
  const script = `import { writeState } from ${JSON.stringify(new URL("../src/state-file.ts", import.meta.url).pathname)}; try { writeState(${JSON.stringify(pw)}, { name: "t", version: 3, initial: () => ({}) }, { items: ["x".repeat(4096)] }); console.log("WROTE"); } catch (e) { console.log("REFUSED " + e.code); }`;
  const r = spawnSync("bash", ["-c", `trap '' XFSZ; ulimit -f 1; exec ${JSON.stringify(process.execPath)} -e ${JSON.stringify(script)}`], { encoding: "utf8" });
  ok(/REFUSED/.test(r.stdout) && readFileSync(pw, "utf8") === before && readdirSync(home).every((n) => !n.includes(".tmp")), "a write over the file-size limit fails, the old file is kept and no temporary is left", r.stdout + r.stderr);
}
// (a file that can't be read just now isn't a file that isn't there: read as empty, every device would be let go, and the
//  host would have a new key that nothing knows)
{
  const why = (f) => { try { f(); return null; } catch (e) { return e; } };
  const dir = join(home, "asdir.json"); mkdirSync(dir);
  const e1 = why(() => readState(dir, f));
  ok(e1 instanceof StateFileError && /couldn't be read/.test(e1.message), "there but not readable: refused, never the initial value", e1?.message);
  const loop = join(home, "loop.json"); symlinkSync(loop, loop);
  const e2 = why(() => readState(loop, f));
  ok(e2 instanceof StateFileError && /couldn't be read \(ELOOP\)/.test(e2.message), "whether it's there can't be told: refused, with why", e2?.message);
  const e0 = why(() => readState(join(home, "extra.json", "x.json"), f));
  ok(e0 instanceof StateFileError && /couldn't be read \(ENOTDIR\)/.test(e0.message), "…nor where its folder can't be read", e0?.message);
  const st = join(home, "keys"), id = loadKeys(st).id, was = readFileSync(join(st, "host-keys.json"), "utf8");
  ok(loadKeys(st).id === id, "(a host's keys: made once)");
  if (process.getuid?.() !== 0) {
    chmodSync(st, 0o000);
    const e3 = why(() => loadKeys(st));
    chmodSync(st, 0o700);
    ok(e3 && loadKeys(st).id === id && readFileSync(join(st, "host-keys.json"), "utf8") === was, "a host's keys that can't be read just now: it doesn't start, and the keys stay", e3?.message);
  }
  const lone = join(home, "keys2"); mkdirSync(lone); symlinkSync(join(lone, "host-keys.json"), join(lone, "host-keys.json"));
  const e4 = why(() => loadKeys(lone));
  ok(e4 && lstatSync(join(lone, "host-keys.json")).isSymbolicLink(), "…nor are new ones made in their place", e4?.message);
}
done();
