import test from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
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

test("native-load: the app's loader answers as the runtime's, row for row", () => {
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
  const a = loadTs(path, h), b = loadMjs(path, h, process);
  assert.equal(a.ok, true, a.why);
  assert.equal(b.ok, true, b.why);
});

test("native-load: the addon a program carries: its own sum only, and nothing of it left in the temporary folder", () => {
  const was = process.env.TMPDIR, dir = mkdtempSync(join(tmpdir(), "sb-native-carried-"));
  process.env.TMPDIR = dir;
  try {
    const bytes = Buffer.from("not an addon"), here = addonPlatform();
    const no = (pin: any, b = () => bytes) => { const r = loadCarriedAddon(pin, b); assert.equal(r.ok, false); assert.deepEqual(readdirSync(dir), [], "nothing left"); return r.why; };
    assert.match(no({ [here]: { sha256: sha("other") } }), /isn't the one it was built with/);
    assert.match(no({ [here]: { sha256: sha(bytes) } }), /could not be loaded/);
    assert.match(no({ "plan9-x64": { sha256: sha(bytes) } }), new RegExp(`no native engine for ${here}`));
    assert.match(no({ [here]: { sha256: "" } }), /no native engine for/);
    assert.match(no({ [here]: { sha256: sha(bytes) } }, () => { throw new Error("cut short"); }), /cut short/);
    if (process.env.SAGEBRUSH_ADDON) {
      const real = readFileSync(process.env.SAGEBRUSH_ADDON);
      const r = loadCarriedAddon({ [here]: { sha256: sha(real) } }, () => real);
      assert.equal(r.ok, true, r.why);
      assert.equal(typeof r.addon.engineCall, "function");
      assert.deepEqual(readdirSync(dir), [], "nothing left of a loaded one");
      assert.match(no({ [here]: { sha256: sha(bytes) } }), /could not be loaded/, "what is loaded next, under the same descriptor, is never the one before");
    }
  } finally {
    if (was === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = was;
    rmSync(dir, { recursive: true, force: true });
  }
});

test("native-load: on Windows one checked file for each engine, in the person's own profile", () => {
  const top = mkdtempSync(join(tmpdir(), "sb-native-kept-")), all = join(top, "sagebrush", "native");
  try {
    let loaded: string[] = [];
    const p = { platform: "win32", arch: "x64", env: { LOCALAPPDATA: top }, getBuiltinModule: (n: string) => (process as any).getBuiltinModule(n),
      dlopen: (m: any, f: string) => { loaded.push(f); m.exports = { said: readFileSync(f, "utf8") }; } };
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
    assert.match(r.why, /isn't the one this program was built with/);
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
    start("one");
    assert.deepEqual(readdirSync(all).sort(), [sha("one"), sha("three"), "f".repeat(64), "notes"].sort());
    assert.ok(existsSync(join(away, "sagebrush.node")), "what a link leads to stays");
    // a folder that is a link isn't used
    rmSync(join(all, sha("one")), { recursive: true });
    symlinkSync(away, join(all, sha("one")));
    r = start("one");
    assert.match(r.why, /is not a folder/);
    assert.equal(r.ok, false);
  } finally {
    rmSync(top, { recursive: true, force: true });
  }
});
