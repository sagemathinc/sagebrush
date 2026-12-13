#!/usr/bin/env node
// Reproduce the vendored MIT Plotly bundle from an already installed, frozen upstream source tree.
// This script never installs dependencies or invokes a native/Rust build.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from "node:fs";
import { resolve, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
if (process.version !== "v24.21.0") throw new Error("Vendor reproduction requires Node 24.21.0");
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = resolve(process.argv[2] ?? "");
const sha = (b) => createHash("sha256").update(b).digest("hex");
const pins = {
  "package-lock.json": "43b58b2fa839d95f8fcf2a273d0fe757f8cfb6f8854e6a679f8ad618198c67b0",
  "package.json": "d1871f68200081faa8a8920535685b07f27d65e44ccbb285a9f2f144636609df",
  "LICENSE": "8c45d9eaf50c2f72dd9c7ab9ef440788ba58a3538484b5c51c1f17d5128752e7",
  "tasks/custom_bundle.mjs": "c8538c352bb41eaa36efda771790d3f1b01b6f04c2f63dca72c99954b00e5a3e",
  "tasks/partial_bundle.mjs": "f0fd0fdfa2510d53bff88ab827b5eafff9ab27d4e6bace4b4c2345d8163016cb",
  "esbuild-config.js": "371fc30be633f89d56fcd4584d4e5da2ef33ce83bf9d5f4f746eae05a55474c3",
};
if (!process.argv[2]) throw new Error("usage: node scripts/vendor-plotly.mjs <frozen Plotly.js 3.1.0 source>");
for (const [name, hash] of Object.entries(pins)) if (sha(readFileSync(join(source, name))) !== hash) throw new Error(`Plotly source pin mismatch: ${name}`);
const pkg = JSON.parse(readFileSync(join(source, "package.json"), "utf8"));
if (pkg.name !== "plotly.js" || pkg.version !== "3.1.0" || pkg.license !== "MIT") throw new Error("Unexpected Plotly package identity/license");
const traces = ["scatter", "scattergl", "bar", "histogram", "heatmap", "contour", "surface", "scatter3d", "mesh3d"];
// Instrument the official builder to record its actual input closure; its source stays unchanged.
const bootstrap = `
const { createRequire } = await import('node:module');
const { writeFileSync } = await import('node:fs');
const require = createRequire(process.cwd() + '/package.json');
const config = require('./esbuild-config.js');
config.metafile = true;
config.plugins.push({name:'record-vendor-inputs', setup(build) { build.onEnd(r => { if (r.metafile) writeFileSync('sagebrush-metafile.json', JSON.stringify(r.metafile)); }); }});
process.argv = ['node', 'tasks/custom_bundle.mjs', '--out', 'sagebrush', '--strict', '--traces', ${JSON.stringify(traces.join(","))}];
await import(new URL('./tasks/custom_bundle.mjs', 'file://' + process.cwd() + '/'));
`;
const run = spawnSync(process.execPath, ["--input-type=module", "-e", bootstrap], { cwd: source, stdio: "inherit", timeout: 300_000 });
if (run.status !== 0 || run.error) throw new Error(`Plotly custom bundle failed: ${run.status} ${run.error ?? ""}`);
const meta = JSON.parse(readFileSync(join(source, "sagebrush-metafile.json"), "utf8"));
const inputHashes = {}, packages = new Map();
// License declarations in the frozen npm packages are the authority. A few MIT
// packages ship no standalone text; preserve their README attribution and label
// the standard text explicitly rather than inventing a copyright holder/year.
const mitBody = readFileSync(join(source, "LICENSE"), "utf8").slice(readFileSync(join(source, "LICENSE"), "utf8").indexOf("Permission is hereby granted"));
if (!mitBody.startsWith("Permission is hereby granted")) throw new Error("Missing pinned standard MIT body");
const lock = JSON.parse(readFileSync(join(source, "package-lock.json"), "utf8"));
const permitted = /^(MIT|MIT-0|ISC|BSD-2-Clause|BSD-3-Clause|Apache-2\.0|Zlib|0BSD|Unlicense|\(MIT OR WTFPL\)|\(MIT AND Zlib\))$/;
for (const input of Object.keys(meta.inputs).sort()) {
  // The official style plugin uses two virtual namespaces for the same CSS
  // file. Bind its physical source, recording the namespace in the input key.
  const physical = input.replace(/^(?:temp_stylePlugin|stylePlugin):/, "");
  if (physical.includes(":")) throw new Error(`Unknown build input namespace: ${input}`);
  const path = resolve(source, physical);
  if (!path.startsWith(source + "/")) throw new Error("Plotly build read a source outside its frozen tree");
  inputHashes[input.includes(":") ? input.split(":")[0] + ":" + relative(source, path) : relative(source, path)] = sha(readFileSync(path));
  if (!input.includes("node_modules/")) continue;
  let dir = dirname(path);
  while (dir.startsWith(source + "/")) {
    if (existsSync(join(dir, "package.json"))) {
      const metadata = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
      if (metadata.name && metadata.version) break;
    }
    dir = dirname(dir);
  }
  const p = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  if (!permitted.test(p.license ?? "")) throw new Error(`Bundled dependency needs a license decision: ${p.name} ${p.version}: ${p.license}`);
  const licenses = readdirSync(dir).filter((f) => /^(license|licence|copying|notice)([.\-_]|$)/i.test(f)).sort();
  const packagePath = relative(source, dir).replaceAll("\\", "/");
  const declaration = { file: packagePath + "/package.json", sha256: sha(readFileSync(join(dir, "package.json"))), field: "license", value: p.license };
  const readmes = readdirSync(dir).filter((f) => /^readme([.]|$)/i.test(f)).sort();
  const readmeBindings = readmes.map((file) => ({ file, sha256: sha(readFileSync(join(dir, file))) }));
  let texts = licenses.map((file) => ({ file, text: readFileSync(join(dir, file), "utf8") }));
  let fallback = false;
  if (!texts.length) {
    if (p.license !== "MIT") throw new Error(`Bundled dependency has no license text: ${p.name} ${p.version}`);
    fallback = true;
    // Keep every existing copyright line, plus the complete README license
    // section. This does not infer a copyright from a package author field.
    const attribution = readmes.map((file) => {
      const text = readFileSync(join(dir, file), "utf8");
      const lines = text.split("\n");
      const copyright = lines.filter((line) => /copyright|©|\(c\)/i.test(line)).join("\n");
      const section = text.match(/^#{1,6}\s*(?:license|licence)\b[^\n]*\n[\s\S]*?(?=^#{1,6}\s|$(?![\s\S]))/im)?.[0] ?? "";
      return { file, text: [copyright, section].filter(Boolean).join("\n\n") };
    }).filter((entry) => entry.text);
    texts = [...attribution, { file: "STANDARD MIT TEXT (fallback)", text: `Fallback license text for ${p.name}@${p.version}. The exact npm package declares MIT in package.json (SHA256 ${declaration.sha256}); no standalone license file was shipped. Existing README attribution above is preserved without inventing a holder or year.\n\n${mitBody}` }];
  }
  const locked = lock.packages?.[packagePath];
  if (!locked?.integrity) throw new Error(`No frozen archive integrity for ${p.name}@${p.version}`);
  packages.set(p.name + "@" + p.version, { name: p.name, version: p.version, license: p.license, declaration, readmes: readmeBindings, archive_integrity: locked.integrity, fallback, texts });
}
const out = join(root, "web", "vendor", "plotly");
mkdirSync(out, { recursive: true });
const upstreamBundle = readFileSync(join(source, "dist", "plotly-sagebrush.min.js"));
const bundle = Buffer.concat([Buffer.from("/*! ported from Plotly.js 3.1.0, MIT; generated strict partial bundle; see LICENSE and THIRD-PARTY-NOTICES.txt. */\n"), upstreamBundle]);
writeFileSync(join(out, "plotly-sagebrush.min.js"), bundle);
writeFileSync(join(out, "LICENSE"), readFileSync(join(source, "LICENSE")));
const dependencyList = [...packages.values()].sort((a, b) => a.name.localeCompare(b.name));
writeFileSync(join(out, "THIRD-PARTY-NOTICES.txt"), dependencyList.map((p) => `${p.name} ${p.version} (${p.license})\n\n${p.texts.map((t) => t.file + "\n" + t.text).join("\n\n")}`).join("\n\n---\n\n").replace(/\r\n/g, "\n").replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n");
writeFileSync(join(out, "provenance.json"), JSON.stringify({ format: "sagebrush-plotly-vendor-1", project: "Plotly.js", version: "3.1.0", license: "MIT", source_archive_sha256: "d92b6bb05d9d997b5406943b02991a046808a967d893f79972f2f7e5e6c137b3", strict: true, traces, node: process.version, pins, input_hashes: inputHashes, dependencies: dependencyList.map(({ texts, ...p }) => ({ ...p, notice_texts: texts.map(({ file, text }) => ({ file, sha256: sha(Buffer.from(text)) })) })), bundle_sha256: sha(bundle), bundle_bytes: bundle.length }, null, 2) + "\n");
console.log(`Plotly.js 3.1.0 strict partial bundle: ${bundle.length} bytes, ${sha(bundle)}`);
