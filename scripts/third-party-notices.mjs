// Third-party notices for each package Sagebrush distributes (audit F9):
// what it bundles that is not Sagebrush's own (MIT OR Apache-2.0) code, with
// the license texts, so that each package carries its notices itself.
//
//   - the Rust crates statically linked into its engines: the normal
//     dependencies of its root crates in engine/ (Cargo metadata, on every
//     platform), each with its license and the license files of its source;
//   - derived code and data, from the sections of NOTICE.md;
//   - for the package whose programs and page load the optional packages, what
//     two of these carry (scripts/optional-notices.mjs);
//   - for the packages that carry the notebook page (the sagebrush npm
//     package, and so the web site, the desktop app and the standalone
//     executables), the npm packages its bundles contain
//     (web/js-dependencies.json, written by web/build.ts from the bundler's
//     metafiles) with their license files, and KaTeX's fonts (SIL Open Font
//     License, read from the fonts themselves);
//   - for the sagebrush-host programs, the npm packages in them
//     (host/js-dependencies.json, written and checked by host/build.ts) with
//     their license files: `sagebrush-host licenses` prints that file.
//
// Licenses must be on the lists below and come with their texts: anything
// else is an error, not an assumed standard text (a crate without a license
// file gets the standard MIT or Apache-2.0 text, with its authors).
//
//   node scripts/third-party-notices.mjs           write the files
//   node scripts/third-party-notices.mjs --check   fail if one is out of date
//
// Also copies LICENSE-Artistic-2.0.txt (Cremona's ecdata) into the packages
// that bundle the data.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

import { optionalNotices } from "./optional-notices.mjs";
import { plotlyNotice } from "./plotly-notices.mjs";
import { AGENTS_NOTICES, agentsOnly } from "./agents-notices.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const check = process.argv.includes("--check");

// a NOTICE.md section ("### NumPy ...") by the start of its heading
const notice = readFileSync(join(root, "NOTICE.md"), "utf8");
function section(start) {
  const i = notice.indexOf("\n### " + start);
  if (i < 0) throw new Error("NOTICE.md has no section " + start);
  const j = notice.indexOf("\n#", i + 5);
  return notice.slice(i + 1, j < 0 ? undefined : j).trim();
}
const artistic = readFileSync(join(root, "LICENSE-Artistic-2.0.txt"), "utf8");
const PARTS = {
  cpython: () => section("CPython"),
  expat: () => section("libexpat"),
  numpy: () => section("NumPy"),
  pocketfft: () => section("pocketfft"),
  scipy: () => ["SciPy", "xsf", "Boost.Math"].map(section).join("\n\n"),
  odepack: () => section("ODEPACK"),
  sklearn: () => section("scikit-learn"),
  optional: () => optionalNotices(root, section("NumPy")),
  packs: () => section("The packs' kernels"),
  matplotlib: () => section("matplotlib"),
  seaborn: () => section("seaborn"),
  plotly: () => plotlyNotice(root),
  // (the Files panel's PDF preview, web/vendor/pdfjs: its NOTICE.md section and the package's own license text)
  // (and its data's licenses: the CMaps', and the JPEG 2000 and JBIG2 decoders' with PDF.js's for their builds)
  pdfjs: () => section("PDF.js") + "\n\n" + ["LICENSE", "cmaps/LICENSE", "wasm/LICENSE_OPENJPEG", "wasm/LICENSE_PDFJS_OPENJPEG", "wasm/LICENSE_JBIG2", "wasm/LICENSE_PDFJS_JBIG2"].map((f) => (f === "LICENSE" ? "" : `--- ${f} ---\n\n`) + readFileSync(join(root, "web/vendor/pdfjs", f), "utf8").replace(/\r\n/g, "\n").trim()).join("\n\n"),
  dragon4: () => section("Dragon4"),
  dejavu: () => section("DejaVu Sans"),
  arm: () => section("Arm Optimized Routines"),
  fdlibm: () => section("fdlibm"),
  marimo: () => section("marimo"),
  // (the notebook page's whiteboards: web/board/)
  board: () => ["Excalidraw", "perfect-freehand"].map(section).join("\n\n"),
  lapack: () => ["LAPACK", "OpenBLAS: dnrm2", "OpenBLAS: dsymv"].map(section).join("\n\n"),
  smalljac: () => section("smalljac"),
  // the Hilbert modular forms engine (engine/hmf) ports PSAGE code by
  // permission of its author; it is in every package with the web engine
  psage: () => section("PSAGE"),
  cremona: () => "### John Cremona's ecdata (Artistic License 2.0)\n\nThe elliptic curves of conductor below 1000 (`_cremona_small.py`) are from\nJohn Cremona's ecdata, https://github.com/JohnCremona/ecdata, under the\nArtistic License 2.0 (LICENSE-Artistic-2.0.txt, ecdata's LICENSE file):\nlabel, minimal a-invariants, rank, torsion order, integral x-coordinates and prime-degree isogeny graphs. The same data supplies twist tie choices through conductor 9999.",
  turbo: () => "### Google's Turbo colormap (Apache-2.0)\n\nThe Turbo colormap's table (`_cmap_data.py`, and where MATLAB mode is included\n`_matlab_turbo.py`) is the 256-entry table published by Anton Mikhailov,\nCopyright 2019 Google LLC, under the Apache License 2.0 (LICENSE-APACHE),\nunchanged.",
  colorbrewer: () => section("ColorBrewer"),
  yorick: () => section("Yorick and Gist"),
};

// the curated PyPI packages (packages/pypi-*/, scripts/pypi-import.mjs):
// their sections of NOTICE.md, in every package that carries the library
const pypiBlock = notice.match(/<!-- pypi-packages:[^\n]*-->\n([\s\S]*?)\n<!-- \/pypi-packages -->/)?.[1] ?? "";
const PYPI = pypiBlock.split(/\n(?=### )/).map((x) => x.trim()).filter((x) => x.startsWith("### "));
PYPI.forEach((text, i) => (PARTS["pypi-" + i] = () => text));
const PYPI_PARTS = PYPI.map((_, i) => "pypi-" + i);

// (`also`: crates of another manifest a package links too: the notebook page loads the browser cloud core's module, a
// pinned one built from cloud-core/, its own crate outside engine/'s workspace)
const PACKAGES = [
  { file: "engine/py/THIRD-PARTY-NOTICES.txt", what: "the Python package (wheel and sdist of `sagebrush`)", crates: ["sagebrush-py"], parts: ["matplotlib", "smalljac", "psage", "cremona", "turbo", "colorbrewer", "yorick", "dejavu"], artistic: "engine/py" },
  { file: "cdn/THIRD-PARTY-NOTICES.txt", what: "the npm package `sagebrush-web`", crates: ["sagebrush-web"], parts: ["smalljac", "psage", "cpython", "expat"] },
  // the desktop app's native code (app/src-tauri: Tauri, Wry, Tao, its
  // plugins, the platforms' bindings); its page carries the notebook's notices
  { file: "app/THIRD-PARTY-NOTICES-native.txt", what: "the desktop app's native code (app/src-tauri)", manifest: "app/src-tauri", crates: ["sagebrush-app"], parts: [], mpl: true, native: true },
  // the agent host's programs (host/build.ts): what Bun bundles into them, and the crates of the core that saves a
  // folder.  What the Bun runtime itself contains is in packages/sagebrush/BUN-NOTICES.txt
  { file: "host/THIRD-PARTY-NOTICES.txt", what: "the sagebrush-host programs, besides the Bun runtime", manifest: "cloud-core", crates: ["sagebrush-cloud-core"], into: "the module that saves a folder (sagebrush-cloud-core.wasm)", parts: ["marimo", "board"], npm: "host/js-dependencies.json" },
  { file: "packages/sagebrush/THIRD-PARTY-NOTICES.txt", what: "the npm package `sagebrush`, its native addon packages (@sagemathinc/sagebrush-native-*), its standalone executables, the notebook page (sagebrush.space, the desktop app)", crates: ["sagebrush-web", "sagebrush-raster", "sagebrush-node"], also: [{ manifest: "cloud-core", crates: ["sagebrush-cloud-core"] }], parts: ["cpython", "expat", "numpy", "pocketfft", "dragon4", "scipy", "odepack", "sklearn", "optional", "packs", "matplotlib", "seaborn", "arm", "fdlibm", "marimo", "lapack", "smalljac", "psage", "cremona", "turbo", "colorbrewer", "yorick", "dejavu", "plotly", "pdfjs", ...PYPI_PARTS], artistic: "packages/sagebrush", web: true },
];

const metas = new Map();
// (what is in the notebook page alone goes with every package that has the page)
for (const p of PACKAGES) if (p.web) p.parts.push("board");
function metadata(dir) {
  if (!metas.has(dir)) {
    const meta = JSON.parse(execFileSync("cargo", ["metadata", "--format-version", "1", "--locked"], { cwd: join(root, dir), maxBuffer: 1 << 28 }).toString());
    metas.set(dir, { meta, byId: new Map(meta.packages.map((p) => [p.id, p])), nodes: new Map(meta.resolve.nodes.map((n) => [n.id, n])) });
  }
  return metas.get(dir);
}
let meta, byId, nodes;

// the normal (linked) dependencies of the root crates, transitively
function closure(names) {
  const seen = new Set(), stack = meta.packages.filter((p) => names.includes(p.name) && !p.source).map((p) => p.id);
  if (stack.length !== names.length) throw new Error("no crate " + names);
  while (stack.length) {
    const id = stack.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    for (const d of nodes.get(id).deps) if (d.dep_kinds.some((k) => k.kind === null)) stack.push(d.pkg);
  }
  return [...seen].map((id) => byId.get(id));
}

const LICENSE_FILE = /^(licen[cs]e|copying|copyright|notice|unlicense)/i;
// license identifiers accepted (SPDX), in Rust license expressions and npm packages
const OK_LICENSES = new Set(["MIT", "MIT-0", "Apache-2.0", "LLVM-exception", "Unlicense", "BSD-2-Clause", "BSD-3-Clause", "ISC", "Zlib", "Unicode-3.0", "Unicode-DFS-2016", "BSL-1.0", "CC0-1.0", "0BSD", "BlueOak-1.0.0"]);
/// The alternative of a license expression ("A OR B", old "A/B") under which
/// the component is used: the first whose licenses are all accepted (MPL-2.0
/// too where `mpl`: the desktop app's Tauri stack); an error if none is.
function checkLicense(what, expr, mpl = false) {
  const ok = new Set([...OK_LICENSES, ...(mpl ? ["MPL-2.0"] : [])]);
  const top = (expr ?? "").replace(/\s*\/\s*/g, " OR ");
  // split at top-level ORs (parenthesized groups stay whole)
  const alts = [];
  let depth = 0, cur = "";
  for (const tok of top.split(/(\(|\)|\s+OR\s+)/)) {
    if (tok === "(") depth++;
    if (tok === ")") depth--;
    if (depth === 0 && /^\s+OR\s+$/.test(tok)) { alts.push(cur); cur = ""; } else cur += tok;
  }
  alts.push(cur);
  for (const alt of alts) {
    const ids = alt.split(/[\s()]+/).filter((t) => t && !["OR", "AND", "WITH"].includes(t));
    if (ids.length && ids.every((t) => ok.has(t))) return alt.trim();
  }
  throw new Error(`${what}: license ${JSON.stringify(expr)} is not on the accepted list (scripts/third-party-notices.mjs)`);
}
const MIT_TEXT = readFileSync(join(root, "LICENSE-MIT"), "utf8").replace(/^Copyright.*$/m, "Copyright (c) %AUTHORS%").trim();
const APACHE_TEXT = readFileSync(join(root, "LICENSE-APACHE"), "utf8").trim();
function licenseTexts(p) {
  const dir = dirname(p.manifest_path);
  return readdirSync(dir).filter((f) => LICENSE_FILE.test(f) && !/\.(rs|toml|json)$/.test(f)).sort().map((f) => [f, readFileSync(join(dir, f), "utf8").replace(/\r\n/g, "\n").trim()]);
}

// (another project's crate, kept in the repository with a change: app/src-tauri/vendor/, by path, so without a source)
const external = (p) => !!p.source || p.manifest_path.startsWith(join(root, "app/src-tauri/vendor/"));

// what must never be linked into a package: the FLINT bindings and the
// oracle crate (LGPL, references for tests only), or any (L)GPL crate
function gate(pkg, all) {
  // (the alternative used: "MIT OR Apache-2.0 OR LGPL-2.1-or-later" is MIT)
  const bad = all.filter((p) => ["sagebrush-flint", "sagebrush-oracle"].includes(p.name) || (external(p) && /\b(L?GPL|AGPL)/.test(checkLicense(p.name, p.license, pkg.mpl))));
  if (bad.length) throw new Error(`${pkg.file}: ${bad.map((p) => `${p.name} (${p.license})`).join(", ")} would be linked into ${pkg.what}`);
}

function render(pkg) {
  ({ meta, byId, nodes } = metadata(pkg.manifest ?? "engine"));
  let all = closure(pkg.crates);
  // (crates of other manifests the package also links, `also`: their closures, each crate once)
  for (const x of pkg.also ?? []) {
    ({ meta, byId, nodes } = metadata(x.manifest));
    const key = (p) => `${p.name} ${p.version} ${p.source ?? "own"}`;
    const have = new Set(all.map(key));
    all = [...all, ...closure(x.crates).filter((p) => !have.has(key(p)))];
  }
  gate(pkg, all);
  const own = all.filter((p) => !external(p));
  const ext = all.filter(external).sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
  const texts = new Map(); // hash -> {text, users: [name version (file)]}
  let standard = false;
  const rows = ext.map((p) => {
    const used = checkLicense(`${p.name} ${p.version}`, p.license, pkg.mpl);
    let files = licenseTexts(p);
    if (!files.length) {
      // the standard texts of the licenses it is used under, with its authors
      const owner = p.authors?.length ? p.authors.join(", ") : `the ${p.name} authors`;
      for (const id of used.split(/[\s()]+/).filter((t) => t && !["AND", "WITH", "OR"].includes(t))) {
        if (id === "Apache-2.0") standard = true;
        else if (id === "MIT") files.push(["MIT (standard text)", MIT_TEXT.replace("%AUTHORS%", owner)]);
        else if (id === "LLVM-exception") {}
        else if (existsSync(join(root, "LICENSES", id + ".txt"))) files.push([`${id} (standard text)`, readFileSync(join(root, "LICENSES", id + ".txt"), "utf8").replace(/<year> <owner>/g, owner).trim()]);
        else throw new Error(`${p.name} ${p.version}: no license file, and no standard text of ${id} (LICENSES/)`);
      }
    }
    for (const [f, t] of files) {
      const h = createHash("sha256").update(t).digest("hex");
      if (!texts.has(h)) texts.set(h, { text: t, users: [] });
      texts.get(h).users.push(`${p.name} ${p.version} (${f})`);
    }
    return `${p.name} ${p.version}: ${p.license}${used !== (p.license ?? "").trim() && /GPL|MPL/.test(p.license) ? ` (used under ${used})` : ""}${licenseTexts(p).length ? "" : " [no license file in the crate: the standard text]"}${/MPL-2\.0/.test(used) ? ` [MPL-2.0: unmodified; its source is at https://crates.io/crates/${p.name}/${p.version}]` : ""}`;
  });
  const out = [
    `Third-party notices for ${pkg.what}`,
    `(generated by scripts/third-party-notices.mjs; do not edit)`,
    "",
    `Sagebrush itself (Copyright (c) 2026 SageMath, Inc.) is licensed under the MIT license or the Apache License 2.0, at your option. This package also contains the following, under their own terms.`,
    ...(pkg.native ? ["", "The app's page (the notebook) has its own notices, THIRD-PARTY-NOTICES.txt beside this file in the app. The app uses the platform's web view (WebView2 on Windows, WKWebView on macOS, WebKitGTK on Linux), which is not part of it; the Linux AppImage also bundles shared libraries of the system it was built on (GTK, WebKitGTK and others, LGPL), which are not listed here."] : []),
    ...(pkg.web ? ["", "The Linux system that Claude and Codex use in a browser tab isn't in this package: the site serves it. Its programs, their licenses and their sources: https://sagebrush.space/docs/linux-in-a-tab-licenses"] : []),
    "",
    "== Derived code and data ==",
    "",
    ...pkg.parts.flatMap((k) => [PARTS[k](), ""]),
    `== Rust crates compiled into ${pkg.into ?? (pkg.native ? "the app" : "the engines")} (${ext.length}) ==`,
    "",
    `Sagebrush's own crates: ${own.map((p) => p.name).sort().join(", ")}. The list includes dependencies on every platform and those used only while compiling (procedural macros), so it covers more than any one build contains.`,
    "",
    ...rows,
    "",
    "== License texts of those crates ==",
    "",
    ...[...texts.values()].sort((a, b) => a.users[0].localeCompare(b.users[0])).flatMap(({ text, users }) => ["-".repeat(72), "Used by: " + users.join(", "), "-".repeat(72), "", text, ""]),
    ...(standard ? ["-".repeat(72), "The Apache License 2.0 (standard text, for the crates above without license files)", "-".repeat(72), "", APACHE_TEXT, ""] : []),
    ...(pkg.web ? webSection() : []),
    ...(pkg.npm ? npmSection(pkg.npm) : []),
  ];
  // (no trailing whitespace on any line: some license texts carry it, and
  // git diff --check refuses it)
  return out.join("\n").replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
}

// The npm packages in the notebook page's bundles, and KaTeX's fonts.
function webSection() {
  const depsText = readFileSync(join(root, "web", "js-dependencies.json"), "utf8");
  const hash = createHash("sha256").update(depsText).digest("hex").slice(0, 16);
  const deps = JSON.parse(depsText).packages;
  // (the packages only the Agents page's own chunks contain: a section of their own, last:
  //  scripts/agents-notices.mjs)
  const pageDeps = deps.filter((d) => !agentsOnly(d)), agentDeps = deps.filter(agentsOnly);
  const out = ["== JavaScript packages in the notebook page's bundles (" + pageDeps.length + ") ==", "", `(from web/js-dependencies.json ${hash})`, ""];
  out.push(...packageNotices(pageDeps));
  // KaTeX's fonts carry their own license (not KaTeX's MIT): from their name tables
  const katex = deps.find((d) => d.name === "katex");
  const fonts = new Map();
  if (katex) {
    const fdir = join(root, katex.path, "dist", "fonts");
    for (const f of readdirSync(fdir).filter((f) => f.endsWith(".ttf")).sort()) {
      const key = fontNotice(readFileSync(join(fdir, f)));
      if (!/SIL Open Font License, Version 1\.1/.test(key)) throw new Error(`KaTeX font ${f}: not under the SIL Open Font License 1.1: ${key}`);
      (fonts.get(key) ?? fonts.set(key, []).get(key)).push(f.replace(/\.ttf$/, ""));
    }
  }
  if (fonts.size) {
    out.push("== KaTeX's fonts (SIL Open Font License 1.1) ==", "");
    for (const [notice, names] of fonts) out.push("Fonts: " + names.join(", "), "", notice, "");
    out.push("-".repeat(72), "SIL Open Font License, Version 1.1", "-".repeat(72), "", readFileSync(join(root, "LICENSES", "OFL-1.1.txt"), "utf8").trim(), "");
  }
  if (agentDeps.length) out.push(`${AGENTS_NOTICES} (${agentDeps.length}) ==`, "", ...packageNotices(agentDeps));
  // The models a browser may download for the Agents page's in-browser agents (web/agents/om/webllm/models.json): not
  // in any package or bundle (the browser fetches each from Hugging Face when the person chooses it), listed with the
  // weights' licence; only permissive ones are pinned.  (The Agents page's too, so after its section: the engine
  // worker's copy leaves it out with that section)
  const pins = JSON.parse(readFileSync(join(root, "web", "agents", "om", "webllm", "models.json"), "utf8"));
  out.push("== Models a browser may download for the Agents page (not shipped: fetched from Hugging Face on the person's choice) ==", "");
  for (const m of pins.models) {
    if (!/^(apache-2\.0|mit)$/.test(m.licence)) throw new Error(`web/agents/om/webllm/models.json: ${m.id}: weights' licence ${m.licence}: only apache-2.0 or mit may be pinned`);
    out.push(`${m.label} (${m.id}, from ${m.repo} at ${m.revision}; weights of ${m.base}): ${m.licence === "mit" ? "MIT" : "Apache-2.0"}`);
  }
  out.push("");
  return out;
}

// The npm packages a program's bundle contains, from a list its build writes and checks (host/build.ts).
function npmSection(list) {
  const text = readFileSync(join(root, list), "utf8"), deps = JSON.parse(text).packages;
  if (!deps.length) throw new Error(`${list} names no package`);
  const have = new Set(deps.map((d) => d.name));
  // (code of another package that one of these carries a copy of, without its license: the text is that package's own)
  for (const d of deps) for (const v of d.vendored ?? []) if (!have.has(VENDORED[v])) throw new Error(`${d.name} ${d.version} contains a copy of ${v}, whose license text isn't here`);
  return [`== JavaScript packages in the program (${deps.length}) ==`, "", `(from ${list} ${createHash("sha256").update(text).digest("hex").slice(0, 16)})`, "", ...packageNotices(deps, true)];
}
const VENDORED = { "partial-json-parser": "partial-json" };
// The copyright line of a package that ships no license file, where its project's own LICENSE file says it.
const COPYRIGHT = { "@earendil-works/": "Copyright (c) 2026 Earendil Inc." };
const copyrightOf = (name) => Object.entries(COPYRIGHT).find(([k]) => name.startsWith(k))?.[1];

// Each package's line, then their license texts.  `asSaid`: for an MIT package without a license file, no copyright line
// of our making: what its package.json says, and the MIT text with its project's own line (COPYRIGHT) or without one; and files such as THIRD_PARTY_LICENSES.txt too.
function packageNotices(deps, asSaid = false) {
  const out = [];
  const texts = [];
  for (const d of deps) {
    checkLicense(`${d.name} ${d.version}`, d.license);
    const dir = join(root, d.path);
    const files = readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile() && LICENSE_FILE.test(e.name)).map((e) => e.name).sort();
    const others = asSaid ? readdirSync(dir).filter((f) => /^third[-_]party[-_].*\.(txt|md)$/i.test(f)).sort() : [];
    // (a package that ships no license file (the Pi packages; WebLLM's runtime, tokenizers and xgrammar): an MIT one gets
    //  the standard MIT text with its package.json author, as a crate without one does above, an Apache-2.0 one the
    //  standard Apache text; any other license still fails)
    const standard = !files.length && /^(MIT|Apache-2\.0)$/.test(String(d.license ?? "").trim());
    if (!files.length && !standard) throw new Error(`${d.name} ${d.version}: no license file in ${d.path}`);
    const apache = standard && /^Apache-2\.0$/.test(String(d.license).trim());
    if (asSaid && JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).version !== d.version) throw new Error(`${d.path} isn't version ${d.version}: install the lockfile's packages`);
    out.push(`${d.name} ${d.version}: ${d.license}${d.in ? ` (in ${d.in.join(", ")})` : ""}${d.vendored ? ` [with a copy of ${d.vendored.map((v) => `${v}: ${VENDORED[v]}'s license, below`).join(", ")}]` : ""}${d.license_from_version ? ` [vendored by another package; license text from ${d.license_from_version}]` : ""}${standard ? ` [no license file in the package: the standard ${apache ? "Apache-2.0 text" : asSaid ? `MIT text, ${copyrightOf(d.name) ? "with the copyright line of its project" : "without a copyright line"}` : "MIT text, with its author"}]` : ""}`);
    for (const f of [...files, ...others]) texts.push(["-".repeat(72), `${d.name} ${d.version} (${f})`, "-".repeat(72), "", readFileSync(join(dir, f), "utf8").replace(/\r\n/g, "\n").trim(), ""]);
    if (apache) texts.push(["-".repeat(72), `${d.name} ${d.version} (Apache-2.0, standard text)`, "-".repeat(72), "", APACHE_TEXT, ""]);
    else if (standard) {
      const a = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).author;
      const owner = (typeof a === "string" ? a : a?.name) || `the ${d.name} authors`;
      texts.push(["-".repeat(72), `${d.name} ${d.version} (${asSaid ? `MIT by its package.json; author: ${owner}` : "MIT, standard text"})`, "-".repeat(72), "", asSaid ? (copyrightOf(d.name) ? MIT_TEXT.replace(/^Copyright.*$/m, copyrightOf(d.name)) : MIT_TEXT.replace(/^Copyright.*\n+/m, "")) : MIT_TEXT.replace("%AUTHORS%", owner), ""]);
    }
    // (the notices a package carries for code it bundles itself: its THIRD_PARTY_NOTICES folder's files)
    const tp = join(dir, "THIRD_PARTY_NOTICES");
    if (existsSync(tp) && statSync(tp).isDirectory()) for (const f of readdirSync(tp).sort()) texts.push(["-".repeat(72), `${d.name} ${d.version} (THIRD_PARTY_NOTICES/${f})`, "-".repeat(72), "", readFileSync(join(tp, f), "utf8").replace(/\r\n/g, "\n").trim(), ""]);
  }
  out.push("", ...texts.flat());
  return out;
}

/// A TrueType font's copyright and license strings (name IDs 0 and 13).
function fontNotice(buf) {
  const u16 = (o) => buf.readUInt16BE(o), u32 = (o) => buf.readUInt32BE(o);
  const tables = u16(4);
  for (let i = 0; i < tables; i++) {
    const r = 12 + 16 * i;
    if (buf.toString("latin1", r, r + 4) !== "name") continue;
    const off = u32(r + 8), count = u16(off + 2), strings = off + u16(off + 4);
    const got = {};
    for (let j = 0; j < count; j++) {
      const e = off + 6 + 12 * j;
      const [pid, nid, len, o] = [u16(e), u16(e + 6), u16(e + 8), u16(e + 10)];
      if (pid !== 3 || (nid !== 0 && nid !== 13)) continue;
      const b = buf.subarray(strings + o, strings + o + len);
      got[nid] = Buffer.from(b).swap16().toString("utf16le");
    }
    return [got[0], got[13]].filter(Boolean).join("\n").replace(/\r/g, "");
  }
  throw new Error("a font without a name table");
}

let stale = [];
const put = (rel, text) => {
  const path = join(root, rel);
  if (existsSync(path) && readFileSync(path, "utf8") === text) return;
  if (check) stale.push(rel);
  else { writeFileSync(path, text); console.log("wrote " + rel); }
};
for (const pkg of PACKAGES) {
  put(pkg.file, render(pkg));
  if (pkg.artistic) put(join(pkg.artistic, "LICENSE-Artistic-2.0.txt"), artistic);
}
if (stale.length) {
  console.error("out of date: " + stale.join(", ") + " (run node scripts/third-party-notices.mjs)");
  process.exit(1);
}
