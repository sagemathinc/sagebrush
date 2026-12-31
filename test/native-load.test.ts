import test from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The native engine's two checked loaders (#7, design N1 r3 S1): src/runtime/native-load.ts (the CLI, the kernel)
// and app/engine/native-load.mjs (the app's engine threads, which load before removing Node's globals). Both run
// on the same rows and must give the same answer, reason for reason; with SAGEBRUSH_ADDON and
// SAGEBRUSH_ADDON_SHA256 set (a built addon), both also load it.
const DIST = __dirname + "/..";
const ROOT = DIST + "/..";
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { loadNativeAddon: loadTs, loadCarriedAddon, addonPlatform } = require(DIST + "/src/runtime/native-load.js");
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { loadNativeAddon: loadMjs } = require(ROOT + "/app/engine/native-load.mjs");

const sha = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");
const answer = (r: any) => (r.ok ? { ok: true } : { ok: false, why: r.why });

const WINDOWS = process.platform === "win32";
// (the app's loader knows Linux and the Mac)
test("native-load: the app's loader answers as the runtime's, row for row", { skip: WINDOWS }, () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-native-load-"));
  try {
    const plain = join(dir, "plain.node");
    writeFileSync(plain, "not an addon", { mode: 0o644 });
    const loose = join(dir, "loose.node");
    writeFileSync(loose, "not an addon");
    chmodSync(loose, 0o666);
    const link = join(dir, "link.node");
    symlinkSync(plain, link);
    const sub = join(dir, "sub.node");
    mkdirSync(sub);
    const good = sha("not an addon");
    const rows: [string, string, string, any, RegExp][] = [
      ["no Node", plain, good, {}, /need Node/],
      ["a relative path", "plain.node", good, process, /not absolute/],
      ["a malformed sha256", plain, "abc", process, /missing or malformed/],
      ["an upper-case sha256", plain, good.toUpperCase(), process, /missing or malformed/],
      ["a missing file", join(dir, "absent.node"), good, process, /could not be loaded \(ENOENT\)/],
      ["a symlink", link, good, process, /could not be loaded \(ELOOP\)/],
      ["a directory", sub, good, process, /not a regular file/],
      ["writable by others", loose, good, process, /writable by others/],
      ["another sha256", plain, sha("other"), process, /does not match the manifest/],
      ["the right bytes, not an addon", plain, good, process, /could not be loaded/],
    ];
    for (const [what, path, h, p, why] of rows) {
      const a = answer(loadTs(path, h, p)), b = answer(loadMjs(path, h, p));
      assert.deepEqual(b, a, what);
      assert.equal(a.ok, false, what);
      assert.match(a.why, why, what);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native-load: a built addon loads through both", { skip: !process.env.SAGEBRUSH_ADDON || !process.env.SAGEBRUSH_ADDON_SHA256 }, () => {
  const path = process.env.SAGEBRUSH_ADDON!, h = process.env.SAGEBRUSH_ADDON_SHA256!;
  const a = loadTs(path, h);
  assert.equal(a.ok, true, a.why);
  if (WINDOWS) return;
  const b = loadMjs(path, h, process);
  assert.equal(b.ok, true, b.why);
});

test("native-load: the addon a program carries: its own sum only, and nothing of it left in the temporary folder", () => {
  const top = mkdtempSync(join(tmpdir(), "sb-native-carried-")), dir = join(top, "t");
  const set = { TMPDIR: dir, TEMP: dir, TMP: dir, LOCALAPPDATA: join(top, "local") }, was = Object.keys(set).map((k) => [k, process.env[k]] as const);
  mkdirSync(dir);
  Object.assign(process.env, set);
  try {
    const bytes = Buffer.from("not an addon"), here = addonPlatform();
    const no = (pin: any, b = () => bytes) => { const r = loadCarriedAddon(pin, b); assert.equal(r.ok, false); assert.deepEqual(readdirSync(dir), [], "nothing left"); return r.why; };
    assert.match(no({ [here]: { sha256: sha("other") } }), /isn't the one it was built with/);
    assert.match(no({ [here]: { sha256: sha(bytes) } }), /could not be loaded/);
    assert.match(no({ "plan9-x64": { sha256: sha(bytes) } }), new RegExp(`no native engine for ${here}`));
    assert.match(no({ [here]: { sha256: "" } }), /no native engine for/);
    assert.match(no({ [here]: { sha256: sha("never read whole") } }, () => { throw new Error("cut short"); }), /cut short/);
    if (process.env.SAGEBRUSH_ADDON) {
      const real = readFileSync(process.env.SAGEBRUSH_ADDON);
      const r = loadCarriedAddon({ [here]: { sha256: sha(real) } }, () => real);
      assert.equal(r.ok, true, r.why);
      assert.equal(typeof r.addon.engineCall, "function");
      assert.deepEqual(readdirSync(dir), [], "nothing left of a loaded one");
      assert.match(no({ [here]: { sha256: sha(bytes) } }), /could not be loaded/, "what is loaded next, under the same descriptor, is never the one before");
    }
  } finally {
    for (const [k, v] of was) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    // (Windows deletes no library that is loaded)
    try { rmSync(top, { recursive: true, force: true }); } catch (e) { if (!WINDOWS) throw e; }
  }
});

test("native-load: on Windows one checked file for each engine, in the person's own profile", () => {
  const top = mkdtempSync(join(tmpdir(), "sb-native-kept-")), all = join(top, "sagebrush", "native");
  try {
    let loaded: string[] = [];
    let before = (_f: string) => {};
    const p = { platform: "win32", arch: "x64", env: { LOCALAPPDATA: top }, getBuiltinModule: (n: string) => (process as any).getBuiltinModule(n),
      dlopen: (m: any, f: string) => { before(f); loaded.push(f); m.exports = { said: readFileSync(f, "utf8") }; } };
    const start = (text: string, bytes = () => Buffer.from(text)) => loadCarriedAddon({ "win32-x64": { sha256: sha(text) } }, bytes, p);
    const at = (text: string) => join(all, sha(text), "sagebrush.node");
    const never = () => { throw new Error("read again"); };
    let r = start("one");
    assert.equal(r.ok && r.addon.said, "one", r.why);
    assert.deepEqual([loaded, readdirSync(all), readdirSync(join(all, sha("one")))], [[at("one")], [sha("one")], ["sagebrush.node"]]);
    assert.equal(start("one", never).addon.said, "one", "the next start takes that file");
    // what is there and isn't the engine is never loaded
    writeFileSync(at("one"), "changed");
    assert.equal(start("one").addon.said, "one", "a changed file is replaced");
    writeFileSync(at("one"), "changed");
    loaded = [];
    r = start("one", () => Buffer.from("other"));
    assert.deepEqual([r.ok, loaded], [false, []]);
    assert.match(r.why, /isn't the one it was built with/);
    rmSync(at("one"));
    writeFileSync(join(top, "elsewhere"), "one");
    symlinkSync(join(top, "elsewhere"), at("one"));
    assert.equal(start("one").ok && statSync(at("one")).isFile() && readdirSync(join(all, sha("one"))).length, 1);
    assert.ok(!lstatSync(at("one")).isSymbolicLink(), "a link is replaced, not followed");
    // the npm package's file, through the same
    const file = join(top, "package.node");
    writeFileSync(file, "two", { mode: 0o666 });
    chmodSync(file, 0o666);
    assert.equal(loadTs(file, sha("two"), p).addon.said, "two");
    assert.equal(loaded.at(-1), at("two"));
    // other versions: kept for a day after their last start; only ours, whole, and by their own sum
    const day = Date.now() / 1000 - 90000, aged = (f: string) => utimesSync(f, day, day);
    start("one");
    assert.ok(existsSync(at("two")), "a version started today stays");
    aged(at("one"));
    start("one");
    mkdirSync(join(all, "f".repeat(64)));
    writeFileSync(join(all, "f".repeat(64), "sagebrush.node"), "a person's file");
    aged(join(all, "f".repeat(64), "sagebrush.node"));
    mkdirSync(join(all, "notes"));
    const away = join(top, "away");
    mkdirSync(away);
    writeFileSync(join(away, "sagebrush.node"), "three");
    aged(join(away, "sagebrush.node"));
    symlinkSync(away, join(all, sha("three")));
    aged(at("two"));
    assert.equal(start("two", never).ok, true);
    start("one");
    assert.ok(existsSync(at("two")), "a start counts, not only the day it was written");
    aged(at("two"));
    aged(join(all, sha("two")));
    start("one");
    assert.deepEqual(readdirSync(all).sort(), [sha("one"), sha("three"), "f".repeat(64), "notes"].sort());
    assert.ok(existsSync(join(away, "sagebrush.node")), "what a link leads to stays");
    // another version's start in between: a new folder stays, and what an old one lost is put there again
    r = start("four", () => { start("one"); assert.ok(existsSync(join(all, sha("four"))), "the new folder"); return Buffer.from("four"); });
    assert.equal(r.ok && r.addon.said, "four", r.why);
    let times = 0;
    r = start("five", () => { if (++times === 1) { aged(join(all, sha("five"))); start("one"); assert.ok(!existsSync(join(all, sha("five")))); } return Buffer.from("five"); });
    assert.deepEqual([r.ok && r.addon.said, times], ["five", 2], r.why);
    aged(at("five"));
    times = 0;
    before = (f) => { if (f === at("five") && ++times === 1) { aged(f); start("one"); assert.ok(!existsSync(f), "cleaned away after its check"); } };
    r = start("five");
    assert.deepEqual([r.ok && r.addon.said, times], ["five", 2], r.why);
    // (one that is there and never loads: tried three times in all)
    times = 0;
    before = () => { times++; throw Object.assign(new Error("no library"), { code: "ERR_DLOPEN_FAILED" }); };
    assert.match(start("five").why, /no library/);
    assert.equal(times, 3);
    before = () => {};
    // a folder with other files in it isn't used, and nothing in it is deleted; a link in place of the folder isn't used;
    // one folder beside them does for all the next starts
    const beside = () => readdirSync(all).filter((n) => n.startsWith(sha("six") + "-"));
    start("six");
    writeFileSync(join(all, sha("six"), "other.txt"), "other");
    loaded = [];
    for (let i = 0; i < 3; i++) assert.equal(start("six").addon.said, "six");
    assert.equal(beside().length, 1);
    assert.deepEqual([...new Set(loaded)], [join(all, beside()[0], "sagebrush.node")]);
    // (also one that comes in between)
    before = () => {};
    assert.equal(start("seven", () => { if (!existsSync(join(all, sha("seven"), "other.txt"))) writeFileSync(join(all, sha("seven"), "other.txt"), "other"); return Buffer.from("seven"); }).addon.said, "seven");
    assert.notEqual(loaded.at(-1), at("seven"));
    aged(at("six"));
    aged(join(all, sha("six")));
    start("one");
    assert.deepEqual(readdirSync(join(all, sha("six"))), ["other.txt"], "only our own file goes");
    rmSync(join(all, sha("one")), { recursive: true });
    symlinkSync(away, join(all, sha("one")));
    assert.equal(start("one").addon.said, "one");
    assert.ok(loaded.at(-1)!.startsWith(join(all, sha("one") + "-")), String(loaded.at(-1)));
    assert.deepEqual(readdirSync(away), ["sagebrush.node"]);
    // a link in place of the folder above: it says so, and has no engine
    rmSync(join(top, "sagebrush"), { recursive: true });
    symlinkSync(away, join(top, "sagebrush"));
    r = start("one");
    assert.match(r.why, /is not a folder/);
    assert.equal(r.ok, false);
    assert.deepEqual(readdirSync(away), ["sagebrush.node"], "nothing is made there");
    unlinkSync(join(top, "sagebrush"));
    mkdirSync(join(top, "sagebrush"));
    symlinkSync(away, all);
    r = start("one");
    assert.match(r.why, /is not a folder/);
    assert.deepEqual(readdirSync(away), ["sagebrush.node"], "nothing is made there");
  } finally {
    rmSync(top, { recursive: true, force: true });
  }
});

test("native-load: on Windows many starts of three versions at once, their files aged all the while", async () => {
  // (real processes; on Windows the built addon, and as other versions the same with bytes after its end)
  const top = mkdtempSync(join(tmpdir(), "sb-native-many-")), addon = WINDOWS ? process.env.SAGEBRUSH_ADDON : undefined;
  try {
    const code = `
      const { loadCarriedAddon } = require(${JSON.stringify(DIST + "/src/runtime/native-load.js")}), fs = require("node:fs"), path = require("node:path");
      const top = ${JSON.stringify(top)}, addon = ${JSON.stringify(addon ?? null)}, me = +process.argv[1], real = process.platform === "win32" && addon;
      process.env.LOCALAPPDATA = top;
      const p = real ? process : { platform: "win32", arch: "x64", env: process.env, getBuiltinModule: (n) => process.getBuiltinModule(n), dlopen: (m, f) => { m.exports = { said: fs.readFileSync(f, "utf8") }; } };
      const all = path.join(top, "sagebrush", "native"), day = Date.now() / 1000 - 90000;
      for (let i = 0; i < (real ? 6 : 60); i++) {
        const text = "version " + (me + i) % 3, bytes = real ? Buffer.concat([fs.readFileSync(addon), Buffer.from(text)]) : Buffer.from(text);
        const sha256 = require("node:crypto").createHash("sha256").update(bytes).digest("hex");
        const r = loadCarriedAddon({ "win32-x64": { sha256 } }, () => bytes, p);
        if (!r.ok || !(real ? typeof r.addon.engineCall === "function" : r.addon.said === text)) { console.log("round " + i + ": " + r.why); process.exit(1); }
        for (const n of fs.readdirSync(all)) for (const f of [path.join(all, n, "sagebrush.node"), path.join(all, n)]) try { fs.utimesSync(f, day, day); } catch {}
      }
      process.exit(0);`;
    const ends = await Promise.all(Array.from({ length: 8 }, (_, k) => new Promise<string>((ok) => {
      const c = spawn(process.execPath, ["-e", code, String(k)], { stdio: ["ignore", "pipe", "pipe"] });
      let said = "";
      c.stdout.on("data", (d) => (said += d));
      c.stderr.on("data", (d) => (said += d));
      c.on("close", (n) => ok(n === 0 ? "" : `${n} ${said}`));
    })));
    assert.deepEqual(ends.filter(Boolean), []);
  } finally {
    rmSync(top, { recursive: true, force: true });
  }
});
