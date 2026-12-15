// Build-time only. The notebook never bundles or opens source archives.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import pin from "../web/vendor/octave/manifest.json" with { type: "json" };
import inventory from "../web/vendor/octave/sources.json" with { type: "json" };

export function check(bytes, sha, name) {
  if (createHash("sha256").update(bytes).digest("hex") !== sha) throw new Error(`Octave SHA-256 mismatch: ${name}`);
}

const digest = /^[a-f0-9]{64}$/;
const revision = /^[a-f0-9]{40}$/;
const base = `/vendor/octave/${pin.version}/`;

export function sourceManifest(data = inventory) {
  const { artifacts, sources, outstanding, snapshots } = data;
  if (data.version !== pin.version) throw new Error("Octave source version mismatch");
  const used = new Set(), files = new Map(), missing = [...outstanding];
  const rows = [], recipes = [], releases = [], trees = [];
  function download(item) {
    const { file, sha256, url } = item;
    if (!/^[\w.-]+\.tar(\.gz)?$/.test(file) || !digest.test(sha256) || !url?.startsWith("https://"))
      throw new Error(`Invalid Octave source pin: ${file}`);
    const old = files.get(file);
    // BLAS and LAPACK have separate builds of the same upstream archive.
    if (old && (old.sha256 !== sha256 || old.url !== url || item.packageSha256 || item.commit))
      throw new Error(`Conflicting Octave source: ${file}`);
    files.set(file, item);
    return `[${file}](${base}source/${file}) | ${sha256}`;
  }
  for (const [name, { sha256, wire }] of Object.entries(pin.files)) {
    const entry = artifacts[name];
    if (!Array.isArray(entry?.components) || !entry.components.length) throw new Error(`No Octave source entry: ${name}`);
    const ids = new Set(entry.components);
    for (const id of ids) {
      if (!Object.hasOwn(sources, id)) throw new Error(`Unknown Octave source: ${id}`);
      used.add(id);
      for (const dep of sources[id].inputs ?? []) ids.add(dep);
    }
    let reason = entry.missing;
    if (!reason) {
      if (!entry.path || !digest.test(entry.sha256)) throw new Error(`No Octave package evidence: ${name}`);
      if (entry.sha256 !== sha256)
        reason = "Package digest differs" + (entry.relocation ? " (binary prefix relocation unverified)." : ".");
    }
    if (reason) missing.push(`${name} — ${reason}`);
    const evidence = entry.path ? `${entry.path} ${entry.sha256}` : "—";
    rows.push(`| ${name} | ${wire}.bin | ${sha256} | ${[...ids].join(", ")} | ${evidence} | ${reason || "Matched"} |`);
  }
  for (const id of Object.keys(pin.components)) {
    if (!used.has(id)) throw new Error(`Unmapped Octave component: ${id}`);
  }
  for (const [id, s] of Object.entries(sources)) {
    if (!used.has(id) || !s.license) throw new Error(`Invalid Octave source: ${id}`);
    if (s.missing) missing.push(`${id} — ${s.missing}`);
    if (s.package || !s.missing) {
      const sdk = s.package?.startsWith("emscripten_emscripten-wasm32-");
      const component = sdk ? "emscripten_emscripten-wasm32" : id;
      if (!s.package || !digest.test(s.packageSha256) || !revision.test(s.revision) ||
          !Object.hasOwn(snapshots, s.revision) ||
          (pin.components[id] && !s.package.startsWith(`${component}-${pin.components[id]}-`)))
        throw new Error(`Invalid Octave package: ${id}`);
      const platform = sdk ? "linux-64" : "emscripten-wasm32";
      const url = `https://repo.prefix.dev/emscripten-forge-4x/${platform}/${s.package}.tar.bz2`;
      const link = download({ file: s.package + "-recipe.tar", url, packageSha256: s.packageSha256, sha256: s.recipeSha256 });
      recipes.push(`| ${id} | ${s.package} | ${s.packageSha256} | ${link} | ${s.revision} |`);
    }
    const link = s.missing ? "Missing | —" : download({ file: s.file, sha256: s.sha256, url: s.url });
    releases.push(`| ${id} ${pin.components[id] ?? ""} | ${s.license} | ${link} | ${s.url ? "<" + s.url + ">" : "—"} ${s.installer ?? ""} |`);
  }
  for (const [commit, sha256] of Object.entries(snapshots)) {
    if (!revision.test(commit)) throw new Error("Invalid Octave recipe snapshot");
    const url = "https://github.com/emscripten-forge/recipes.git";
    trees.push(`| ${commit} | ${download({ file: "recipes-" + commit.slice(0, 8) + ".tar.gz", commit, sha256, url })} |`);
  }
  const markdown = [
    `# GNU Octave source inventory for ${pin.version}`, "",
    `[Licenses](${base}LICENSES)`, "",
    ...(missing.length ? ["**Incomplete. For local testing only.**", "", ...missing.map(m => "- " + m), ""] : []),
    "The first component is the candidate package. Inputs include transitive build dependencies.",
    "A file match alone does not verify all linked inputs.", "",
    "| Upstream artifact | Served file | Original SHA-256 | Components | Package path and SHA-256 | Comparison |",
    "| --- | --- | --- | --- | --- | --- |", ...rows, "",
    "| Component | License | Unmodified download | SHA-256 | Upstream |", "| --- | --- | --- | --- | --- |", ...releases, "",
    "Each recipe tar contains the package’s info/recipe tree, index, paths and about metadata.",
    "Revisions match the recipe files in Git. The package does not attest the build checkout.", "",
    "| Component | Package | Package SHA-256 | Recipe | SHA-256 | Matching revision |",
    "| --- | --- | --- | --- | --- | --- |", ...recipes, "",
    "Full recipe repository snapshots (BSD-3-Clause) containing the matching recipe trees.", "",
    "| Commit | Download | SHA-256 |", "| --- | --- | --- |", ...trees, "",
  ].join("\n");
  return { archives: [...files.values()], markdown, missing };
}

export function distribution() {
  const result = sourceManifest();
  if (result.missing.length && process.env.SAGEBRUSH_OCTAVE_TEST !== "1")
    throw new Error("Incomplete Octave corresponding source: " + result.missing.join(" "));
  return result;
}

export function verifyRecipes(cache, pending = [], data = inventory) {
  const script = fileURLToPath(new URL("./octave-recipes.py", import.meta.url));
  execFileSync("python3", [script, join(cache, "source")], { stdio: "pipe", input: JSON.stringify({ inventory: data, pending }) });
}

export function publishSources(cache, dirs, { archives, markdown }) {
  if (archives.some(a => a.packageSha256)) verifyRecipes(cache);
  for (const dir of dirs) mkdirSync(join(dir, "source"), { recursive: true });
  for (const { file, sha256 } of archives) {
    const bytes = readFileSync(join(cache, "source", file));
    check(bytes, sha256, file);
    for (const dir of dirs) writeFileSync(join(dir, "source", file), bytes);
  }
  for (const dir of dirs) writeFileSync(join(dir, "source/SOURCES.md"), markdown);
}
