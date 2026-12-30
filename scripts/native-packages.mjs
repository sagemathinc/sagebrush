#!/usr/bin/env node
// Reviewed: SEC A on #3437 (dac5c940) and #3764. Stages the native engine's per-platform npm packages and
// the sagebrush package's pins (#7, design N1; the launcher's side is packages/sagebrush/bin/native-choice.cjs):
//
//   node scripts/native-packages.mjs [--version V] --addon linux-x64-gnu=PATH [--addon linux-arm64-gnu=PATH ...]
//                                    [--glibc 2.17] [--out DIR] [--wire] [--publish]
//
// For each addon: DIR/native-<platform>/ with package.json (@sagemathinc/sagebrush-native-<platform>@V, os/cpu/libc so npm installs
// only the matching one), sagebrush.node (mode 0644), and the sagebrush package's LICENSE-MIT, LICENSE-APACHE and
// THIRD-PARTY-NOTICES.txt (which covers the addon's crates, sagebrush-node's). Then packages/sagebrush/native-pins.json:
// {<platform>: {sha256, glibc?, version}}, the hashes the launcher hands to the runtime's verified loader. Nothing is
// published here; --wire also adds the packages as exact-version optionalDependencies of packages/sagebrush (release
// only, once publishing the platform packages is approved). V defaults to packages/sagebrush's own version. --publish
// (the release job, after --wire) then publishes each platform package not yet on npm at V, with provenance, so the
// workflow step is one plain command: no shell expansions for the release-toolchain guard to refuse.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const TARGETS = Object.freeze({
  "linux-x64-gnu": { os: ["linux"], cpu: ["x64"], libc: ["glibc"] },
  "linux-arm64-gnu": { os: ["linux"], cpu: ["arm64"], libc: ["glibc"] },
  "darwin-arm64": { os: ["darwin"], cpu: ["arm64"] },
  "darwin-x64": { os: ["darwin"], cpu: ["x64"] },
  "win32-x64": { os: ["win32"], cpu: ["x64"] },
});

// (copied from the sagebrush package into each platform package: the addon's licenses and its crates' notices)
export const NOTICES = Object.freeze(["LICENSE-MIT", "LICENSE-APACHE", "THIRD-PARTY-NOTICES.txt"]);

export function parseArgs(argv, sagebrushDir = join(root, "packages", "sagebrush")) {
  const o = { addons: {}, glibc: "2.17", out: join(root, "packages", "native"), wire: false, publish: false, version: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--version") o.version = argv[++i];
    else if (a === "--glibc") o.glibc = argv[++i];
    else if (a === "--out") o.out = resolve(argv[++i]);
    else if (a === "--wire") o.wire = true;
    else if (a === "--publish") o.publish = true;
    else if (a === "--addon") {
      const [plat, file] = String(argv[++i] ?? "").split("=");
      if (!TARGETS[plat] || !file) throw new Error(`--addon takes PLATFORM=PATH with PLATFORM one of ${Object.keys(TARGETS).join(", ")}`);
      o.addons[plat] = resolve(file);
    } else throw new Error(`unknown argument ${a}`);
  }
  o.version ??= JSON.parse(readFileSync(join(sagebrushDir, "package.json"), "utf8")).version;
  if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/.test(o.version ?? "")) throw new Error("--version takes the release's version (x.y.z)");
  if (!/^\d+\.\d+$/.test(o.glibc)) throw new Error("--glibc takes a version like 2.17");
  if (!Object.keys(o.addons).length) throw new Error("at least one --addon");
  return o;
}

export function stage(o, sagebrushDir = join(root, "packages", "sagebrush")) {
  const pins = {};
  for (const [plat, file] of Object.entries(o.addons)) {
    const bytes = readFileSync(file);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const dir = join(o.out, `native-${plat}`);
    mkdirSync(dir, { recursive: true });
    copyFileSync(file, join(dir, "sagebrush.node"));
    chmodSync(join(dir, "sagebrush.node"), 0o644);
    for (const f of NOTICES) copyFileSync(join(sagebrushDir, f), join(dir, f));
    const pkg = {
      name: `@sagemathinc/sagebrush-native-${plat}`,
      version: o.version,
      description: `The native Sagebrush engine for ${plat} (an optional dependency of sagebrush; loaded only by its verified loader, by sha256)`,
      ...TARGETS[plat],
      files: ["sagebrush.node", ...NOTICES],
      license: "MIT OR Apache-2.0",
      repository: { type: "git", url: "git+https://github.com/sagemathinc/sagebrush.git", directory: "engine/node" },
      publishConfig: { access: "public" },
    };
    writeFileSync(join(dir, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
    pins[plat] = { sha256, version: o.version, ...(plat.startsWith("linux-") ? { glibc: o.glibc } : {}) };
  }
  writeFileSync(join(sagebrushDir, "native-pins.json"), JSON.stringify(pins, null, 2) + "\n");
  if (o.wire) {
    const p = join(sagebrushDir, "package.json");
    const pkg = JSON.parse(readFileSync(p, "utf8"));
    pkg.optionalDependencies = Object.fromEntries(Object.keys(pins).sort().map((plat) => [`@sagemathinc/sagebrush-native-${plat}`, o.version]));
    writeFileSync(p, JSON.stringify(pkg, null, 2) + "\n");
  }
  return pins;
}

/**
 * Publish each staged platform package that npm doesn't have at its version yet (a rerun of a release publishes only
 * what's missing). One npm already has must hold this run's addon, by sha256 (SEC C1): a rerun that rebuilt the addons,
 * or a name taken by someone else, would otherwise leave pins no installed package matches, and every user on WebAssembly
 * with no error. npm: the command (tests pass a stub). Returns [name, "published" | "present"] for each.
 */
export function publish(o, npm = "npm") {
  const out = [];
  for (const plat of Object.keys(o.addons)) {
    const dir = join(o.out, `native-${plat}`);
    const name = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).name;
    const seen = spawnSync(npm, ["view", `${name}@${o.version}`, "version"], { encoding: "utf8" });
    if (seen.status === 0 && seen.stdout.trim() === o.version) {
      const want = createHash("sha256").update(readFileSync(join(dir, "sagebrush.node"))).digest("hex");
      const got = publishedAddonSha(npm, `${name}@${o.version}`);
      if (got !== want) throw new Error(`${name}@${o.version} is on npm with an addon of sha256 ${got}, not this run's ${want}: its pin would match nothing`);
      out.push([name, "present"]);
      continue;
    }
    const r = spawnSync(npm, ["publish", "--provenance", "--access", "public"], { cwd: dir, encoding: "utf8" });
    process.stdout.write(r.stdout ?? "");
    process.stderr.write(r.stderr ?? "");
    // (npm's E409 for a version it holds staged, under review and not yet visible, is NOT the release step's "held"
    //  here: the staged bytes may be another run's, and this run's pin goes out with the sagebrush package next, so
    //  the release stops until npm shows the version, or it is discarded, and a rerun checks its bytes)
    if (r.status !== 0 && /Cannot publish over previously staged version/.test(`${r.stdout}${r.stderr}`)) {
      throw new Error(`${name}@${o.version} is staged on npm, its bytes not yet readable: approve or discard it there, then rerun`);
    }
    if (r.status !== 0) throw new Error(`npm publish ${name}@${o.version} failed (${r.status})`);
    out.push([name, "published"]);
  }
  return out;
}

/** The sha256 of sagebrush.node in the published tarball of spec (npm pack, then tar), or null when it can't be read. */
function publishedAddonSha(npm, spec) {
  // (the destination is a directory inside this run's own, so nothing npm or tar writes beside it leaves that)
  const own = mkdtempSync(join(tmpdir(), "sb-native-pack-"));
  const t = join(own, "pack");
  try {
    mkdirSync(t);
    const r = spawnSync(npm, ["pack", spec, "--pack-destination", t], { encoding: "utf8" });
    if (r.status !== 0) return null;
    // (the tarball is the one file npm wrote into the empty destination: no reading of npm's --json, whose shape
    //  changes between versions, npm 12 keying it by package name; anything else there, or nothing, is no hash)
    const files = readdirSync(t);
    if (files.length !== 1 || !lstatSync(join(t, files[0])).isFile()) return null;
    const file = files[0];
    const x = spawnSync("tar", ["-xzf", join(t, file), "-C", t, "package/sagebrush.node"]);
    if (x.status !== 0) return null;
    return createHash("sha256").update(readFileSync(join(t, "package", "sagebrush.node"))).digest("hex");
  } catch {
    return null;
  } finally {
    rmSync(own, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const o = parseArgs(process.argv.slice(2));
  const pins = stage(o);
  for (const [plat, pin] of Object.entries(pins)) console.log(`${plat} ${pin.sha256}${pin.glibc ? ` glibc>=${pin.glibc}` : ""}`);
  if (o.publish) for (const [name, what] of publish(o)) console.log(`${name}@${o.version}: ${what}`);
}
