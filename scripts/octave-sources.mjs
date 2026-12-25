// Build-time only. The notebook never bundles or opens source archives.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { gunzipSync } from "node:zlib";
import pin from "../web/vendor/octave/manifest.json" with { type: "json" };
import inventory from "../web/vendor/octave/sources.json" with { type: "json" };
import expected from "./octave-build/expected.json" with { type: "json" };
import lock from "./octave-build/lock.json" with { type: "json" };

const build = new URL("./octave-build/", import.meta.url);
export const mirror = fileURLToPath(new URL("../build/octave-mirror/", import.meta.url));
const digest = /^[a-f0-9]{64}$/;
const revision = /^[a-f0-9]{40}$/;
const base = `/vendor/octave/${pin.version}/`;
const inputs = new Map(lock.inputs.map(row => [row.url.split("/").at(-1), row]));

export function check(bytes, sha, name) {
  if (createHash("sha256").update(bytes).digest("hex") !== sha) throw new Error(`Octave SHA-256 mismatch: ${name}`);
}

export function checkRuntime(runtime = pin, requireWire = true) {
  if (runtime.lockSha256 !== expected.lockSha256 || Object.keys(runtime.files).length !== Object.keys(expected.files).length)
    throw new Error("Octave build differs from expected.json");
  for (const [name, { sha256 }] of Object.entries(expected.files)) {
    const entry = runtime.files[name];
    if (!digest.test(sha256) || entry?.sha256 !== sha256) throw new Error(`Octave artifact differs from expected.json: ${name}`);
    if (!requireWire && entry.wire === null && !name.endsWith(".gz")) continue;
    if (!digest.test(entry.wire) || (name.endsWith(".gz") && entry.wire !== sha256))
      throw new Error(`Invalid Octave wire pin: ${name}. Run vendor-octave.mjs --update-wire`);
  }
}

export function checkWire(name, bytes, { wire, sha256 }) {
  check(bytes, wire, name);
  check(name.endsWith(".gz") ? bytes : gunzipSync(bytes), sha256, name + " (raw)");
}

// The published runtime (a GitHub Release of this repository, named by Octave's version and the build lock).
export const releaseBase = "https://github.com/sagemathinc/sagebrush/releases/download/" +
  `octave-runtime-${pin.components.octave}-${pin.lockSha256.slice(0, 8)}`;

// Release assets have no directories: each file is attached under its own name.
export function releaseAssets(names = Object.keys(pin.files)) {
  const assets = Object.fromEntries(names.map(name => [name, basename(name)]));
  if (new Set(Object.values(assets)).size !== names.length) throw new Error("Two Octave runtime files have the same release asset name");
  return assets;
}

// One raw runtime file, checked. No base: the Release. Another base (a directory, file URL or https) has the build's own layout.
export async function runtimeFile(name, { sha256 }, base = "", get = fetch) {
  const path = base ? name : releaseAssets()[name];
  const from = base || releaseBase;
  let bytes, at;
  if (from.startsWith("https://")) {
    at = from.replace(/\/$/, "") + "/" + path;
    try {
      const r = await get(at);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      bytes = Buffer.from(await r.arrayBuffer());
    } catch (e) {
      throw new Error(`Octave runtime file ${name} couldn't be downloaded from ${at}: ${e.cause?.message ?? e.message}`);
    }
  } else {
    at = join(from.startsWith("file:") ? fileURLToPath(from) : from, path);
    try { bytes = readFileSync(at); }
    catch (e) { throw new Error(`Octave runtime file ${name} couldn't be read: ${e.message}`); }
  }
  check(bytes, sha256, `${name} from ${at}`);
  return bytes;
}

export function sourceManifest(data = inventory) {
  checkRuntime(pin, false);
  const { artifacts, sources, snapshots } = data;
  if (data.version !== pin.version) throw new Error("Octave source version mismatch");
  const used = new Set(), files = new Map();
  const rows = [], recipes = [], releases = [], trees = [], local = [];
  function download(item) {
    const { file, sha256, url } = item;
    if (!digest.test(sha256) || (!item.local && (!/^[\w.-]+\.tar(\.gz)?$/.test(file) || !url?.startsWith("https://"))))
      throw new Error(`Invalid Octave source pin: ${file}`);
    const old = files.get(file);
    // BLAS and LAPACK have separate builds of the same upstream archive.
    if (old && (old.sha256 !== sha256 || old.url !== url || item.packageSha256 || item.commit || item.local))
      throw new Error(`Conflicting Octave source: ${file}`);
    files.set(file, item);
    return `[${file}](${base}source/${file}) | ${sha256}`;
  }
  if (data.build?.["lock.json"] !== expected.lockSha256) throw new Error("Missing or changed Octave lock.json");
  const buildFiles = readdirSync(build, { withFileTypes: true }).filter(e => e.isFile()).map(e => e.name);
  if (buildFiles.length !== Object.keys(data.build).length ||
      !["lock.json", "expected.json", "build.py", "build.sh", "README.md", "test_build.py"].every(f => buildFiles.includes(f)))
    throw new Error("Incomplete Octave build inventory");
  function projectFile(file, path, sha256) {
    const bytes = readFileSync(new URL(path, import.meta.url));
    if (sha256 === undefined) sha256 = createHash("sha256").update(bytes).digest("hex");
    else check(bytes, sha256, file);
    local.push(`| ${download({ file, sha256, local: path, url: base + "source/" + file })} |`);
  }
  for (const file of buildFiles.sort()) {
    if (!Object.hasOwn(data.build, file)) throw new Error(`Unpinned Octave build file: ${file}`);
    projectFile(file, "./octave-build/" + file, data.build[file]);
  }
  // Include the comparison data and verifier needed by test_build.py in a standalone mirror.
  projectFile("octave-recipes.py", "./octave-recipes.py");
  for (const file of ["manifest.json", "sources.json"]) projectFile(file, "../web/vendor/octave/" + file);
  const snapshot = inputs.get(lock.revision + ".tar.gz");
  if (snapshot?.category !== "recipes" || data.snapshot?.url !== snapshot.url || data.snapshot.sha256 !== snapshot.sha256)
    throw new Error("Invalid Octave recipe snapshot");
  trees.push(`| ${lock.revision} | ${download({ ...data.snapshot, file: lock.revision + ".tar.gz" })} | <${snapshot.url}> |`);
  for (const [name, { sha256, wire }] of Object.entries(pin.files)) {
    const entry = artifacts[name];
    if (!Array.isArray(entry?.components) || !entry.components.length) throw new Error(`No Octave source entry: ${name}`);
    const ids = new Set(entry.components);
    for (const id of ids) {
      if (!Object.hasOwn(sources, id)) throw new Error(`Unknown Octave source: ${id}`);
      used.add(id);
      for (const dep of sources[id].inputs ?? []) ids.add(dep);
    }
    rows.push(`| ${name} | ${wire ? wire + ".bin" : "pending"} | ${sha256} | ${[...ids].join(", ")} |`);
  }
  for (const id of Object.keys(pin.components)) {
    if (!used.has(id)) throw new Error(`Unmapped Octave component: ${id}`);
  }
  for (const [id, s] of Object.entries(sources)) {
    if (!used.has(id) || !s.license) throw new Error(`Invalid Octave source: ${id}`);
    if (lock.recipes[id]) {
      const pkg = inputs.get(lock.recipes[id]);
      if (!pkg || s.package + ".tar.bz2" !== lock.recipes[id] || s.packageSha256 !== pkg.sha256 ||
          !revision.test(s.revision) || !Object.hasOwn(snapshots, s.revision))
        throw new Error(`Invalid Octave package: ${id}`);
      const link = download({ file: s.package + "-recipe.tar", url: pkg.url, packageSha256: s.packageSha256, sha256: s.recipeSha256 });
      recipes.push(`| ${id} | [${s.package}](${pkg.url}) | ${s.packageSha256} | ${link} | ${s.revision} |`);
    }
    // The installed SDK comes from the locked compiler packages. No installer runs.
    if (id === "emscripten" || id === "emscripten-7") {
      if (!revision.test(s.installer)) throw new Error("Invalid Octave SDK revision");
      continue;
    }
    const link = download({ file: s.file, sha256: s.sha256, url: s.url });
    releases.push(`| ${id} ${pin.components[id] ?? ""} | ${s.license} | ${link} | <${s.url}> |`);
  }
  for (const input of lock.inputs) {
    if (input.category === "upstream" && ![...files.values()].some(s => s.url === input.url && s.sha256 === input.sha256))
      throw new Error(`Missing Octave upstream: ${input.url}`);
  }
  for (const [commit, sha256] of Object.entries(snapshots)) {
    if (!revision.test(commit)) throw new Error("Invalid Octave recipe snapshot");
    const url = "https://github.com/emscripten-forge/recipes.git";
    trees.push(`| ${commit} | ${download({ file: "recipes-" + commit.slice(0, 8) + ".tar.gz", commit, sha256, url })} | <${url}> |`);
  }
  const markdown = [
    `# GNU Octave source inventory for ${pin.version}`, "",
    `[Licenses](${base}LICENSES) · [Build instructions](${base}source/README.md)`, "",
    `The [complete lock](${base}source/lock.json) records upstream URLs and SHA-256 for all ${lock.inputs.length} inputs.`,
    "expected.json binds the eight raw build outputs to that lock. Only the two mounts ship without an additional gzip wrapper.", "",
    "| Build file | SHA-256 |", "| --- | --- |", ...local, "",
    lock.unavailableNote, "", ...Object.keys(lock.unavailable).map(name => "- " + name), "",
    "| Build output | Served file | Raw SHA-256 | Components |", "| --- | --- | --- | --- |", ...rows, "",
    "| Component | License | Unmodified download | SHA-256 | Upstream |", "| --- | --- | --- | --- |", ...releases, "",
    "Each recipe tar contains the package’s info/recipe tree, index, paths and about metadata.",
    "The compiler packages in the lock contain the installed SDK.", "",
    "| Component | Package | Package SHA-256 | Recipe | SHA-256 | Matching revision |",
    "| --- | --- | --- | --- | --- | --- |", ...recipes, "",
    "The first snapshot is the locked build recipe. The rest record matching package recipe trees (BSD-3-Clause).", "",
    "| Commit | Download | SHA-256 | Upstream |", "| --- | --- | --- | --- |", ...trees, "",
  ].join("\n");
  return { archives: [...files.values()], markdown };
}

// Recompute the patch list from both verified containers, even for offline publication.
export function verifyRecipes(cache, pending = [], data = inventory, stage = false) {
  const script = fileURLToPath(new URL("./octave-recipes.py", import.meta.url));
  return JSON.parse(execFileSync("python3", [script, join(cache, "source")], {
    input: JSON.stringify({ inventory: data, pending, stage, revision: lock.revision }), encoding: "utf8",
  }));
}

export function distribution(cache = mirror, stage = false) {
  checkRuntime();
  const result = sourceManifest();
  const dir = join(cache, "source");
  const pending = [];
  if (stage) {
    mkdirSync(dir, { recursive: true });
    for (const item of result.archives) {
      if (item.local) writeFileSync(join(dir, item.file), readFileSync(new URL(item.local, import.meta.url)));
      else if (!existsSync(join(dir, item.file))) pending.push(item);
    }
  }
  const members = verifyRecipes(cache, pending, inventory, stage);
  if (members.filter(m => /^octave-\d+\.patch$/.test(m.file)).length !== 19)
    throw new Error("Incomplete Octave patches");
  result.markdown += "\n| Locked recipe member | Download | SHA-256 |\n| --- | --- | --- |\n";
  for (const { path, file, sha256 } of members) {
    const url = `https://raw.githubusercontent.com/emscripten-forge/recipes/${lock.revision}/recipes/recipes_emscripten/${path}`;
    result.archives.push({ file, sha256, url });
    result.markdown += `| [${path}](${url}) | [${file}](${base}source/${file}) | ${sha256} |\n`;
  }
  for (const { file, sha256 } of result.archives) check(readFileSync(join(dir, file)), sha256, file);
  return result;
}

export function publishSources(cache, dirs, { archives, markdown }) {
  for (const dir of dirs) mkdirSync(join(dir, "source"), { recursive: true });
  for (const { file, sha256 } of archives) {
    const bytes = readFileSync(join(cache, "source", file));
    check(bytes, sha256, file);
    for (const dir of dirs) writeFileSync(join(dir, "source", file), bytes);
  }
  for (const dir of dirs) writeFileSync(join(dir, "source/SOURCES.md"), markdown);
}
