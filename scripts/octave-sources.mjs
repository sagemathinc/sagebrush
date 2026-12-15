// Build-time only. No archive extraction, and no source inventory in the notebook bundle.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import pin from "../web/vendor/octave/manifest.json" with { type: "json" };
import inventory from "../web/vendor/octave/sources.json" with { type: "json" };

export function check(bytes, sha, name) {
  if (createHash("sha256").update(bytes).digest("hex") !== sha) throw new Error(`Octave SHA-256 mismatch: ${name}`);
}

export function sourceManifest(data = inventory) {
  const { artifacts, sources, outstanding } = data;
  if (data.version !== pin.version) throw new Error("Octave source version mismatch");
  const used = new Set(), files = new Set(), missing = [...outstanding];
  const rows = [], archives = [];
  for (const [name, { wire }] of Object.entries(pin.files)) {
    const ids = artifacts[name];
    if (!Array.isArray(ids) || !ids.length) throw new Error(`No Octave source entry: ${name}`);
    for (const id of ids) {
      if (!Object.hasOwn(sources, id)) throw new Error(`Unknown Octave source: ${id}`);
      used.add(id);
    }
    rows.push(`| ${name} | ${wire}.bin | ${ids.join(", ")} |`);
  }
  for (const id of Object.keys(pin.components)) {
    if (!used.has(id)) throw new Error(`Unmapped Octave component: ${id}`);
  }
  for (const [id, s] of Object.entries(sources)) {
    if (!used.has(id) || !s.license || !s.url?.startsWith("https://")) throw new Error(`Invalid Octave source: ${id}`);
    if (s.missing) missing.push(`${id} — ${s.missing}`);
    else {
      if (!/^[\w.-]+\.tar\.(xz|gz)$/.test(s.file) || files.has(s.file) || !/^[a-f0-9]{64}$/.test(s.sha256))
        throw new Error(`Invalid Octave source pin: ${id}`);
      files.add(s.file);
      archives.push(s);
    }
  }
  const base = `/vendor/octave/${pin.version}/`;
  const markdown = [
    `# GNU Octave source inventory for ${pin.version}`, "",
    `[Licenses](${base}LICENSES)`, "",
    ...(missing.length ? ["**Incomplete. For local testing only.**", "", ...missing.map(m => "- " + m), ""] : []),
    "| Upstream artifact | Served file | Components |", "| --- | --- | --- |", ...rows, "",
    "| Component | License | Download | SHA-256 | Upstream |", "| --- | --- | --- | --- | --- |",
    ...Object.entries(sources).map(([id, s]) => {
      const link = s.missing ? "Missing" : `[${s.file}](${base}source/${s.file})`;
      return `| ${id} ${pin.components[id] ?? ""} | ${s.license} | ${link} | ${s.sha256 ?? "—"} | <${s.url}> |`;
    }), "",
  ].join("\n");
  return { archives, markdown, missing };
}

export function distribution() {
  const result = sourceManifest();
  if (result.missing.length && process.env.SAGEBRUSH_OCTAVE_TEST !== "1")
    throw new Error("Incomplete Octave corresponding source: " + result.missing.join(" "));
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
