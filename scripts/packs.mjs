// The packs' kernels: what the shared files say of them is written from each pack's own files, so that packs of different
// areas can be brought in side by side, and a merge conflict in a shared file is settled by running `sync` again.
//
//   node scripts/packs.mjs add PACK AREA NAME   bring in a finished pack: its crate (engine/algo-AREA-NAME) and check crate
//   node scripts/packs.mjs sync                 write the shared files:
//       engine/Cargo.toml              the members, a block for each area
//       engine/algos-AREA/Cargo.toml   the packs an area's module is made of
//       engine/algos-AREA/src/lib.rs   its table: every `pub const X: Kernel` of the files beside it
//       NOTICE.md                      its section on the packs, from each engine/algo-*/NOTICE.txt
//       test/unsafe-allow-inventory.json   each area's export
//   node scripts/packs.mjs sync --check         fail if one of them is out of date (test/packs.test.ts)
//   node scripts/packs.mjs exclude FILES        for CI: cargo's --exclude for each pack that FILES (a list, one a line)
//                                               doesn't touch; its tests run where it changes, and every night
//
// A pack's area is in its folder's name, or in its Cargo.toml: [package.metadata.sagebrush] area = "cluster".
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { areas, kernels } from "./packs-areas.mjs";
import { PACKS_NOTICES } from "./packs-notices.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
// (a table's lines: its header may be indented or have a comment; the words of a list, in either kind of quotes)
const tables = (toml, name) => [...toml.matchAll(new RegExp(`^[ \\t]*\\[${name}\\][ \\t]*(?:#.*)?\\n((?:(?![ \\t]*\\[).*\\n?)*)`, "gm"))].map((m) => m[1]).join("\n");
const words = (t) => [...(t ?? "").matchAll(/"([^"]+)"|'([^']+)'/g)].map((m) => m[1] ?? m[2]);
const field = (toml, key) => new RegExp(`^${key} = "([^"]*)"`, "m").exec(toml)?.[1];

/** The packs: folder, package, library's name, area, whether it is a check crate. */
export function packs(at = root) {
  const known = areas(at), all = [];
  for (const dir of readdirSync(join(at, "engine")).filter((d) => d.startsWith("algo-") && d !== "algo-host").sort()) {
    const toml = readFileSync(join(at, "engine", dir, "Cargo.toml"), "utf8"), check = dir.endsWith("-check");
    const lib = field(toml.slice(Math.max(0, toml.indexOf("[lib]"))), "name")?.replaceAll("-", "_"), named = dir.split("-")[1];
    all.push({ dir, name: field(toml, "name"), lib, check, license: field(toml, "license"), area: field(toml, "area") ?? (Object.hasOwn(known, named) ? named : undefined) });
  }
  for (const p of all) {
    if (!p.name || !p.lib) throw new Error(`engine/${p.dir}/Cargo.toml: no name of the package, or of its [lib]`);
    if (p.check) p.area ??= all.find((q) => q.dir + "-check" === p.dir)?.area;
    if (!Object.hasOwn(known, p.area ?? "")) throw new Error(`engine/${p.dir}: no area of engine/algo-host/areas.json in its folder's name or its Cargo.toml`);
  }
  return all;
}

// (every area's export is the one the first area has, and test/unsafe-allow-inventory.json pins it)
const exported = (at) => {
  const lib = readFileSync(join(at, "engine/algos-cluster/src/lib.rs"), "utf8");
  return lib.slice(lib.indexOf("#[no_mangle]"));
};

/** The shared files' text, by name. */
export function shared(at = root) {
  const out = {}, all = packs(at), text = (f) => readFileSync(join(at, f), "utf8"), info = areas(at);
  // the workspace
  const cargo = text("engine/Cargo.toml"), head = "    # the packs' kernels and their modules", from = cargo.indexOf(head), to = cargo.indexOf("\n]\n", from) + 1;
  if (from < 0) throw new Error("engine/Cargo.toml has no block for the packs");
  let members = `${head}, a block for each area (written by scripts/packs.mjs sync)\n    "algo-host",\n`;
  for (const area of Object.keys(info)) members += `    # ${area}\n    "algos-${area}",\n` + all.filter((p) => p.area === area).map((p) => `    "${p.dir}",\n`).join("");
  out["engine/Cargo.toml"] = cargo.slice(0, from) + members + cargo.slice(to);
  // each area's crate
  for (const [area, what] of Object.entries(info)) {
    const own = all.filter((p) => p.area === area && !p.check), files = kernels(at, area);
    out[`engine/algos-${area}/Cargo.toml`] = `# written by scripts/packs.mjs sync
[package]
name = "sagebrush-algos-${area}"
version = "0.1.0"
edition = "2021"
license = "MIT OR Apache-2.0"
description = ${JSON.stringify(`Sagebrush's kernels for ${what}: a wasm32 module of its own, loaded at the first call`)}

[lib]
crate-type = ["cdylib", "rlib"]

# (wasm32 only: elsewhere the crate is empty)
[target.'cfg(target_arch = "wasm32")'.dependencies]
algohost = { path = "../algo-host" }
${own.map((p) => ({ ...p, lib: p.lib })).sort((a, b) => (a.lib < b.lib ? -1 : 1)).map((p) => `${p.lib} = { path = "../${p.dir}"${p.name === p.lib ? "" : `, package = "${p.name}"`} }\n`).join("")}
[lints]
workspace = true
`;
    out[`engine/algos-${area}/src/lib.rs`] = `//! The kernels for ${what}: the area's wasm module (engine/algo-host says what a row of the table is).
//! Written by scripts/packs.mjs sync, from the files beside this one.
#![cfg(target_arch = "wasm32")]

${files.map((f) => `mod ${f.mod};\n`).join("")}${files.length ? "\n" : ""}/// The module's kernels, a line each.
const KERNELS: &[algohost::Kernel] = &[${files.some((f) => f.rows.length) ? "\n" : ""}${files.flatMap((f) => f.rows.map((r) => `    ${f.mod}::${r},\n`)).join("")}];

${exported(at)}`;
  }
  // the notices: a section of NOTICE.md with an entry for each area
  const notice = text("NOTICE.md"), HEAD = `${PACKS_NOTICES}\n`, at0 = notice.indexOf("\n" + HEAD) + 1, at1 = notice.indexOf("\n#", at0) + 1;
  if (at0 === 0) throw new Error("NOTICE.md has no section for the packs");
  let said = `${HEAD}
What each kernel in \`engine/algo-*\` adapts, by area. Its PROVENANCE.md names the functions; the licenses are in its folder
and, for the projects named, in their sections here. (Written by \`scripts/packs.mjs sync\` from the packs' NOTICE.txt.)

`;
  for (const area of Object.keys(info)) {
    const own = all.filter((p) => p.area === area && existsSync(join(at, "engine", p.dir, "NOTICE.txt")));
    said += `${area}:${own.length ? "\n" : " nothing.\n"}${own.map((p) => `- \`engine/${p.dir}\`: ${text(`engine/${p.dir}/NOTICE.txt`).trim().replaceAll("\n", "\n  ")}\n`).join("")}\n`;
  }
  out["NOTICE.md"] = notice.slice(0, at0) + said + notice.slice(at1);
  // the unsafe inventory: the one export of each area
  const inv = JSON.parse(text("test/unsafe-allow-inventory.json")), mine = (f) => /^engine\/algos-[^/]+\//.test(f), old = inv.items.find((x) => mine(x.file));
  const items = Object.keys(info).map((area) => ({
    file: `engine/algos-${area}/src/lib.rs`,
    item: "fn alg_entry",
    hash: old.hash,
    audit: `Can it produce or alter an Obligations, Operation, Reservation, Growth or Context (directly, generically or through a pointer)? No. sagebrush-algos-${area} (its own wasm module; its dependencies are algohost, packs, engine/algo-*, and what those are built on: engine crates that don't reach sagebrush-ledger) does not depend on sagebrush-ledger, so it cannot name those types. This item is an export of the kernels' wasm ABI with no unsafe operation (the allow covers #[no_mangle] only); it hands the module's constant table of kernels to algohost::entry, a safe function. (Premises machine-checked by scripts/unsafe-inventory.mjs: premises.no_ledger_dep against the manifests, no ledger re-export anywhere, and the pinned proc-macro/build-script closure; and by scripts/packs.mjs, in test/packs.test.ts: no pack is built on a crate that reaches the ledger.)`,
  }));
  const first = inv.items.findIndex((x) => mine(x.file)), rest = inv.items.filter((x) => !mine(x.file));
  inv.items = [...rest.slice(0, first), ...items, ...rest.slice(first)];
  inv.premises.no_ledger_dep = [...new Set([...inv.premises.no_ledger_dep.filter((c) => !/^algos?-/.test(c)), "algo-host", ...Object.keys(info).map((a) => `algos-${a}`)])].sort();
  out["test/unsafe-allow-inventory.json"] = JSON.stringify(inv, null, 1) + (text("test/unsafe-allow-inventory.json").endsWith("\n") ? "\n" : "");
  return out;
}

/** The features that are on in a manifest where these are asked for: they, and what its [features] says they bring. */
function turnedOn(toml, wanted) {
  const table = tables(toml, "features").replace(/#.*/g, ""), on = new Set();
  const features = Object.fromEntries([...table.matchAll(/^[ \t]*["']?([\w-]+)["']?\s*=\s*\[([^\]]*)\]/gm)].map((m) => [m[1], words(m[2])]));
  for (const queue = [...wanted]; queue.length;) {
    const f = queue.pop();
    if (on.has(f)) continue;
    on.add(f);
    queue.push(...(features[f] ?? []));
  }
  return on;
}

/** The features asked of a dependency by its line, and by the features that are on beside it ("x/feature"). */
const askedOf = (key, line, on) => ["default", ...words(/\bfeatures\s*=\s*\[([^\]]*)\]/.exec(line)?.[1]), ...[...on].flatMap((f) => new RegExp(`^${key}\\??/(.+)$`).exec(f)?.[1] ?? [])];

/** The crates of engine/ that a crate is built on, itself among them (by the manifests' paths; with `tests`, its tests' too),
 *  each with its features that are on: an optional dependency counts where a feature brings it in (engine/nd's threads:
 *  none does). */
function builtOn(dir, at, wanted = ["default"], tests = true, seen = new Map()) {
  if (!existsSync(join(at, "engine", dir, "Cargo.toml"))) return seen;
  const had = seen.get(dir) ?? new Set();
  if (seen.has(dir) && wanted.every((f) => had.has(f))) return seen;
  const toml = readFileSync(join(at, "engine", dir, "Cargo.toml"), "utf8"), on = turnedOn(toml, [...had, ...wanted]);
  seen.set(dir, on);
  for (const m of (tests ? toml : toml.replace(tables(toml, "dev-dependencies"), "")).matchAll(/^[ \t]*["']?([\w-]+)["']?.*path\s*=\s*"\.\.\/([^"/]+)".*$/gm)) {
    // (a feature names it: "dep:x", "x", or "x/feature", which also asks for a feature of its own)
    const is = !/optional\s*=\s*true/.test(m[0]) || [...on].some((f) => f === m[1] || f === `dep:${m[1]}` || f.startsWith(`${m[1]}/`));
    if (is) builtOn(m[2], at, askedOf(m[1], m[0], on), tests, seen);
  }
  return seen;
}

/** What is wrong with a pack's own files. */
export function problems(at = root) {
  const bad = [], all = packs(at), names = new Set(all.map((p) => p.dir));
  for (const area of Object.keys(areas(at))) for (const f of kernels(at, area)) if (!f.rows.length) bad.push(`engine/algos-${area}/src/${f.mod}.rs: no \`pub const X: Kernel = ...\` in it`);
  for (const p of all) {
    const toml = readFileSync(join(at, "engine", p.dir, "Cargo.toml"), "utf8"), has = (f) => existsSync(join(at, "engine", p.dir, f));
    // (std, other packs, engine crates that don't reach the ledger and what engine/bigint gives numbers' traits; its tests,
    // and its check crate, whatever the engine has)
    // (what a kernel's module is built on, with the features that the pack turns on in it, by the line or by its own [features])
    const on = turnedOn(toml, ["default"]);
    for (const dev of [false, true]) for (const line of tables(toml, dev ? "dev-dependencies" : "dependencies").split("\n").map((l) => l.trim()).filter((l) => /^["'A-Za-z]/.test(l))) {
      const to = /path = "\.\.\/([^"/]+)"/.exec(line)?.[1], bads = (why) => bad.push(`engine/${p.dir}/Cargo.toml: ${line}: ${why}`);
      if (/^num-(traits|integer) = "/.test(line)) continue;
      const under = dev || p.check || to === undefined ? new Map() : builtOn(to, at, askedOf(/^["']?([\w-]+)/.exec(line)?.[1], line, on), false);
      if (to === undefined || !existsSync(join(at, "engine", to, "Cargo.toml"))) bads("neither a pack nor a crate of the engine");
      else if (to === "nd" && !line.includes('features = ["library"]')) bads('needs features = ["library"] (without the exports and the panic handler of engine/nd\'s own module)');
      else if (under.has("ledger")) bads("a kernel's module has no ledger, so a pack can't be built on this crate");
      // (engine/mp: it has a module's exports, and an import that the page doesn't give these modules)
      else if (under.has("mp")) bads("it belongs to a module of its own, so a pack can't be built on it");
    }
    // (every other way to write a table too, [dependencies.x] among them, so that the lines above see each dependency)
    for (const [, t] of toml.matchAll(/^[ \t]*\[(.*)$/gm)) if (!/^(package|lib|dependencies|dev-dependencies|features|lints|package\.metadata\.sagebrush)\]\s*(#.*)?$/.test(t))
      bad.push(`engine/${p.dir}/Cargo.toml: [${t}: only [package], [lib], [dependencies], [dev-dependencies], [features] and [lints], a dependency on one line`);
    if (/^[ \t]*license-file\b/m.test(toml) || !p.license) bad.push(`engine/${p.dir}/Cargo.toml: its license has to be named, license = "..." (with its text beside it, LICENSE-...)`);
    if (!/^\[lints\]\nworkspace = true/m.test(toml)) bad.push(`engine/${p.dir}/Cargo.toml: needs [lints] workspace = true`);
    if (p.check) continue;
    for (const f of ["SPEC.md", "PROVENANCE.md"]) if (!has(f)) bad.push(`engine/${p.dir} has no ${f}`);
    const others = readdirSync(join(at, "engine", p.dir)).filter((f) => /^LICENSE/.test(f));
    if ((p.license !== "MIT OR Apache-2.0" || others.length) && !has("NOTICE.txt")) bad.push(`engine/${p.dir}: license ${[p.license, ...others].join(", ")}, but no NOTICE.txt that says what it adapts`);
  }
  return bad;
}

/** What the repository's checks refuse in a pack's Rust: a lint of its own on unsafe code (the workspace's denies it),
 *  and include! of code, which goes where it was included; and the paths between the crate and its check crate.
 *  `dirs`: where each came from, by where it is now. */
function tidy(dirs) {
  const gone = new Set(), now = (from) => {
    const old = Object.keys(dirs).filter((d) => !relative(dirs[d], from).startsWith("..")).sort((a, b) => dirs[b].length - dirs[a].length)[0];
    return old && join(old, relative(dirs[old], from));
  };
  for (const [dir, old] of Object.entries(dirs)) for (const f of readdirSync(dir, { recursive: true }).filter((f) => f.endsWith(".rs"))) {
    const file = join(dir, f), was = dirname(join(old, f)), text = readFileSync(file, "utf8"), look = (what) => console.log(`  look at ${relative(root, file)}: ${what}`);
    let out = text.replace(/^#!\[(?:forbid|deny)\(unsafe_\w+\)\]\n/gm, "");
    out = out.replace(/^([ \t]*)(.*?)\binclude!\(\s*"([^"]+)"\s*\)(;?)/gm, (all, indent, before, name, semi) => {
      const from = join(was, name);
      if (before.includes("//")) return all;
      if (!existsSync(from)) return look(all.trim()), all;
      const code = readFileSync(from, "utf8").replace(/^\/\/!/gm, "//").trimEnd();
      gone.add(now(from));
      // (items stand alone; a value goes on with its line)
      return before.trim() === "" ? code + (/[;}]$/.test(code) ? "" : semi) : `${indent}${before}${code}${semi}`;
    });
    out = out.replace(/(\binclude_(?:str|bytes)!\(\s*|#\[path = )"([^"]+)"/g, (all, before, name) => {
      const from = join(was, name);
      let to = now(from);
      if (!to || !existsSync(from)) return existsSync(to ?? "") ? all : (look(`${all}: not there`), all);
      // (a part of a program or data the tests read; an example would be built as one)
      if (!existsSync(to)) {
        if (/[/\\](examples|bin)[/\\]/.test(to)) to = join(dir, "tests/brought", to.split(/[/\\](?:examples|bin)[/\\]/).pop());
        cpSync(from, to, { recursive: true });
        look(`brought ${relative(root, to)} along`);
      }
      const path = relative(dirname(file), to).replaceAll("\\", "/");
      return `${before}"${path}"`;
    });
    if (out !== text) writeFileSync(file, out);
  }
  // (what one crate included may be read by another file too)
  const rust = Object.keys(dirs).flatMap((d) => readdirSync(d, { recursive: true }).filter((f) => f.endsWith(".rs")).map((f) => readFileSync(join(d, f), "utf8"))).join("\n");
  for (const f of gone) if (f && existsSync(f) && !rust.includes(f.split(/[/\\]/).pop())) rmSync(f);
}

/** Bring a pack in. */
function add(pack, area, name) {
  if (!Object.hasOwn(areas(), area)) throw new Error(`no area ${area} in engine/algo-host/areas.json`);
  if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(name) || name.endsWith("-check")) throw new Error(`${name}: lower-case words with dashes`);
  const dir = `algo-${area}-${name}`, to = join(root, "engine", dir), checked = to + "-check", pkg = `sagebrush-algos-${area}-${name}`;
  for (const d of [to, checked]) if (existsSync(d)) throw new Error(`${relative(root, d)} is there already`);
  const libName = (toml) => (field((/^\[lib\]/m.test(toml) ? toml.slice(toml.search(/^\[lib\]/m)).split(/\n\[/)[0] : ""), "name") ?? field(toml.slice(toml.search(/^\[package\]/m)), "name")).replaceAll("-", "_");
  const hasCheck = existsSync(join(pack, "check/Cargo.toml")) && existsSync(join(pack, "check/src/lib.rs"));
  // (only src and tests are copied)
  if (!existsSync(join(pack, "src/lib.rs"))) throw new Error(`${pack}: its library is not src/lib.rs`);
  const manifest = (toml, name, lib) => {
    // [package] and [lib] as they are but for the package's name; its check crate beside it; the workspace's lints
    const every = toml.split(/^(?=\[)/m), kept = (t) => /^\[(package|lib|dependencies|dev-dependencies|features)\]/.test(t);
    const tables = every.filter(kept).map((t) => t.trimEnd()), dropped = every.filter((t) => !kept(t) && !/^(#|\s*$|\[(workspace|lints|profile)\b)/.test(t));
    if (dropped.length) console.log(`  look at the manifest's tables left out: ${dropped.map((t) => t.trim().replace(/\s*\n\s*/g, "; ")).join(" | ")}`);
    let out = tables.filter((t) => t.includes("\n")).join("\n\n") + "\n\n[lints]\nworkspace = true\n";
    out = out.replace(/^name = ".*"/m, `name = "${name}"`);
    if (/^\[lib\]/m.test(out) && !field(out.slice(out.indexOf("[lib]")).split(/\n\[/)[0], "name")) out = out.replace("[lib]\n", `[lib]\nname = "${lib}"\n`);
    if (!/^\[lib\]/m.test(out)) out = out.replace("\n\n", `\n\n[lib]\nname = "${lib}"\n\n`);
    if (!field(out, "license")) out = out.replace(/^version = .*\n/m, `$&license = "MIT OR Apache-2.0"\n`);
    // (the engine's crates, of which the packs carry a frozen copy)
    out = out.replace(/path = "(?:\.\.\/)+base\/engine\/([a-z-]+)"/g, (_, c) => `path = "../${c}"${c === "nd" ? ', features = ["library"]' : ""}`);
    // (a dependency given with `package` goes by its key: its library's name)
    const beside = (path, dir, pkg, lib) => { out = out.replace(new RegExp(`^[\\w-]+ = \\{[^}\\n]*path = "${path}/?"[^}\\n]*\\}`, "gm"), `${lib} = { path = "../${dir}", package = "${pkg}" }`); };
    if (hasCheck) beside("check", `${dir}-check`, `${pkg}-check`, libName(readFileSync(join(pack, "check/Cargo.toml"), "utf8")));
    beside("\\.\\.", dir, pkg, libName(readFileSync(join(pack, "Cargo.toml"), "utf8")));
    if (/^\[(dev-)?dependencies\./m.test(toml)) throw new Error(`${name}: write each dependency on one line of [dependencies]`);
    return out;
  };
  // (its programs, src/bin and src/main.rs, were for the checks in other languages)
  const program = (f) => /[/\\]src[/\\](bin|main\.rs)$/.test(f);
  const copy = (from, dest, files) => { for (const f of files) if (existsSync(join(from, f))) cpSync(join(from, f), join(dest, f), { recursive: true, filter: (x) => !program(x) }); };
  const own = readdirSync(pack), toml = readFileSync(join(pack, "Cargo.toml"), "utf8");
  for (const t of [toml, hasCheck ? readFileSync(join(pack, "check/Cargo.toml"), "utf8") : ""])
    if (/^[ \t]*license-file\b/m.test(t)) throw new Error(`${pack}: its Cargo.toml has license-file; name the license, license = "...", and put its text beside it as LICENSE-...`);
  // (both manifests before the first folder: a pack that is refused, here or below, leaves nothing behind)
  const checkToml = hasCheck && readFileSync(join(pack, "check/Cargo.toml"), "utf8");
  const mine = manifest(toml, pkg, libName(toml)), its = hasCheck && manifest(checkToml, `${pkg}-check`, libName(checkToml));
  const left = own.filter((f) => !["src", "tests", "SPEC.md", "PROVENANCE.md", "Cargo.toml", ...(hasCheck ? ["check"] : [])].includes(f) && !/^LICENSE/.test(f));
  try {
    mkdirSync(to);
    writeFileSync(join(to, "Cargo.toml"), mine);
    copy(pack, to, ["src", "tests", "SPEC.md", "PROVENANCE.md", ...own.filter((f) => /^LICENSE/.test(f))]);
    if (hasCheck) {
      mkdirSync(checked);
      writeFileSync(join(checked, "Cargo.toml"), its);
      copy(join(pack, "check"), checked, ["src", "tests"]);
      left.push(...readdirSync(join(pack, "check")).filter((f) => !["src", "tests", "Cargo.toml"].includes(f)).map((f) => "check/" + f));
    }
    tidy({ [to]: pack, ...(hasCheck ? { [checked]: join(pack, "check") } : {}) });
  } catch (e) {
    for (const d of [to, checked]) rmSync(d, { recursive: true, force: true });
    throw e;
  }
  console.log(`engine/${dir}: the crate \`${libName(toml)}\`. Left out: ${left.join(", ")}`);
  const rust = readdirSync(join(to, "src"), { recursive: true }).filter((f) => f.endsWith(".rs"));
  for (const f of rust) for (const [i, l] of readFileSync(join(to, "src", f), "utf8").split("\n").entries()) if (/\b(const|static) \w*(MAX|LIMIT|CAP)\w*\b|\bunsafe\b/.test(l)) console.log(`  look at src/${f}:${i + 1}: ${l.trim().slice(0, 140)}`);
}

/** The --exclude arguments for the packs that the files don't touch. */
export function untouched(files, at = root) {
  const changed = new Set(files.map((f) => /^engine\/([^/]+)\//.exec(f)?.[1]).filter(Boolean)), all = packs(at), run = new Set();
  // (the boundary: every pack)
  if (changed.has("algo-host")) return [];
  // (a pack runs where it or a crate it is built on changes, its check crate with it)
  for (const p of all) if ([...builtOn(p.dir, at).keys()].some((d) => changed.has(d))) run.add(p.dir).add(p.dir + "-check").add(p.dir.replace(/-check$/, ""));
  return all.filter((p) => !run.has(p.dir)).flatMap((p) => ["--exclude", p.name]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, ...args] = process.argv.slice(2);
  if (command === "add" && args.length === 3) add(...args);
  else if (command === "exclude" && args.length === 1) console.log(untouched(readFileSync(args[0], "utf8").split("\n")).join("\n"));
  else if (command === "sync") {
    const bad = problems();
    for (const [f, text] of Object.entries(shared())) {
      const file = join(root, f);
      if (existsSync(file) && readFileSync(file, "utf8") === text) continue;
      if (args.includes("--check")) bad.push(`${f} is out of date: node scripts/packs.mjs sync`);
      else {
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, text);
        console.log(`wrote ${f}`);
      }
    }
    for (const b of bad) console.error(b);
    if (bad.length) process.exit(1);
  } else {
    console.error("node scripts/packs.mjs add PACK AREA NAME | sync [--check] | exclude FILES");
    process.exit(2);
  }
}
