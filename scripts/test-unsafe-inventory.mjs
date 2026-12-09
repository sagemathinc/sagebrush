// ci: census order=10
// scripts/unsafe-inventory.mjs: every way of overriding or widening the unsafe_code lint is refused, a
// changed or new allowed item fails until reviewed, and the tokenizer isn't fooled by strings or comments.
//   node scripts/test-unsafe-inventory.mjs
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { check, compilerSites, metadataErrors, scan, scanFile, tokenize } from "./unsafe-inventory.mjs";

let failures = 0;
const ok = (c, what) => (c ? console.log("ok  ", what) : (failures++, console.log("FAIL", what)));
const errs = (src) => scanFile("engine/x/src/lib.rs", src).errors;
const items = (src) => scanFile("engine/x/src/lib.rs", src).items;

// the accepted form
const good = "#[no_mangle]\n// SAFETY: ...\n#[allow(unsafe_code)]\npub extern \"C\" fn sb_x() -> u32 { unsafe { f() } }\n";
ok(errs(good).length === 0 && items(good).length === 1 && items(good)[0].item === "fn sb_x", "an outer #[allow(unsafe_code)] on an item is accepted and named");

// lint-override attempts: each refused, whatever the spelling
for (const [what, src] of [
  ["warn", "#[warn(unsafe_code)]\nfn f() { unsafe { g() } }"],
  ["expect", "#[expect(unsafe_code)]\nfn f() { unsafe { g() } }"],
  ["forbid (not yet allowed anywhere)", "#![forbid(unsafe_code)]\n"],
  ["deny on an item", "#[deny(unsafe_code)]\nfn f() {}"],
  ["an inner allow (module-wide)", "#![allow(unsafe_code)]\nfn f() { unsafe { g() } }"],
  ["cfg_attr", "#[cfg_attr(all(), allow(unsafe_code))]\nfn f() { unsafe { g() } }"],
  ["another lint in the list", "#[allow(dead_code, unsafe_code)]\nfn f() { unsafe { g() } }"],
  ["unsafe_code first in a list", "#[allow(unsafe_code, dead_code)]\nfn f() { unsafe { g() } }"],
  ["a lint named in a macro's arguments", "m!(allow, unsafe_code);"],
  ["an attribute assembled by a macro", "macro_rules! m { ($l:ident) => { #[allow($l)] fn f() {} } }\nm!(unsafe_code);"],
  ["a bare path use", "const L: &str = stringify!(unsafe_code);"],
]) ok(errs(src).length > 0, `refused: ${what}`);

// each site exactly once
ok(errs("#[allow(unsafe_code)]\nimpl A {\n    #[allow(unsafe_code)]\n    fn f() { unsafe { g() } }\n}\n").some((e) => /inside another allowed item/.test(e)), "refused: an allow nested inside an allowed item");

// strings, comments, raw strings and char literals don't count, and don't confuse item ends
ok(errs('// #[warn(unsafe_code)]\n/* #![allow(unsafe_code)] /* nested */ */\nconst S: &str = "#[warn(unsafe_code)]";\nconst R: &str = r#"unsafe_code"#;\n').length === 0, "comments (nested), strings and raw strings naming the lint are ignored");
const ch = "#[allow(unsafe_code)]\nfn f() -> char { let _ = '}'; let _ = '\\''; unsafe { g() }; 'x' }\nfn after() {}\n";
ok(items(ch).length === 1 && errs(ch).length === 0, "char literals with braces and quotes don't end the item early");
const life = "#[allow(unsafe_code)]\nfn f<'a>(x: &'a [u8]) -> &'a u8 { unsafe { x.get_unchecked(0) } }\n";
ok(items(life).length === 1, "lifetimes aren't char literals");
ok(tokenize("r#type").map((t) => t.v).join() === "type", "raw identifiers");

// the hash moves with a token change, not with comments or layout; outer attributes are included
const h = (src) => items(src)[0].hash;
const base = "#[no_mangle]\n#[allow(unsafe_code)]\nfn f() { unsafe { g(1) } }\n";
ok(h(base) === h("#[no_mangle]\n#[allow(unsafe_code)]\nfn f() {\n    // a comment\n    unsafe { g(1) }\n}\n"), "comments and layout don't move the hash");
ok(h(base) !== h("#[no_mangle]\n#[allow(unsafe_code)]\nfn f() { unsafe { g(2) } }\n"), "a token change moves the hash");
ok(h(base) !== h("#[export_name = \"y\"]\n#[allow(unsafe_code)]\nfn f() { unsafe { g(1) } }\n"), "a changed outer attribute moves the hash");

// item byte ranges are UTF-8 byte offsets (what rustc's spans use), multi-byte text before the item included
{
  const src = "// é ü ✓\n#[allow(unsafe_code)]\nfn f() { unsafe { g() } }\n";
  const it = items(src)[0];
  ok(it.bFrom === Buffer.byteLength("// é ü ✓\n") && it.bTo === Buffer.byteLength(src.trimEnd()), "U1-SPAN: item byte ranges count UTF-8 bytes, from the first attribute to the closing brace");
}

// items in impls are named by their context; macro-generated items by the macro
const ctx = "impl A { #[allow(unsafe_code)] fn new() {} }\nimpl B { #[allow(unsafe_code)] fn new() {} }\nmacro_rules! d { () => { #[allow(unsafe_code)] fn $name() {} } }\n";
ok(JSON.stringify(items(ctx).map((x) => x.item)) === JSON.stringify(["impl A > fn new", "impl B > fn new", "macro_rules ! d > fn $name"]), "names carry their impl / macro context");

// the inventory comparison
const found = [{ file: "engine/x/src/lib.rs", item: "fn f", hash: "aa" }];
const inv = (hash, audit = "No: ...") => ({ items: [{ file: "engine/x/src/lib.rs", item: "fn f", hash, audit }] });
ok(check(inv("aa"), found).length === 0, "a pinned, audited item passes");
ok(check(inv("bb"), found).some((e) => /changed/.test(e)), "a changed item fails until re-reviewed");
ok(check({ items: [] }, found).some((e) => /new allowed item/.test(e)), "a new item fails until added with its review");
ok(check(inv("aa"), []).some((e) => /not found/.test(e)), "a removed item fails until removed from the inventory");
ok(check(inv("aa", "UNAUDITED"), found).some((e) => /no audit/.test(e)), "an unaudited item fails");
ok(check(inv("aa"), [...found, ...found]).some((e) => /two allowed items/.test(e)), "two items with one name fail");

// the configuration: member lints, the workspace level, the lint named elsewhere
const files = ["engine/Cargo.toml", "engine/a/Cargo.toml", "engine/a/src/lib.rs", ".cargo/config.toml", "scripts/build-x.mjs"];
const tree = (o) => (f) => o[f] ?? "";
const ws = '[workspace]\nmembers = ["a"]\n\n[workspace.lints.rust]\nunsafe_code = "deny"\n';
const member = '[package]\nname = "a"\n\n[lints]\nworkspace = true\n';
ok(scan(files, tree({ "engine/Cargo.toml": ws, "engine/a/Cargo.toml": member })).errors.length === 0, "a correct configuration passes");
ok(scan(files, tree({ "engine/Cargo.toml": ws.replace('"deny"', '"warn"'), "engine/a/Cargo.toml": member })).errors.length > 0, "refused: the workspace lint not deny");
ok(scan(files, tree({ "engine/Cargo.toml": ws, "engine/a/Cargo.toml": '[package]\nname = "a"\n' })).errors.length > 0, "refused: a member without [lints] workspace = true");
ok(scan(files, tree({ "engine/Cargo.toml": ws, "engine/a/Cargo.toml": member + "\n[lints.rust]\nunsafe_code = \"allow\"\n" })).errors.length > 0, "refused: a member's own lint table");
ok(scan(files, tree({ "engine/Cargo.toml": ws, "engine/a/Cargo.toml": member, ".cargo/config.toml": '[build]\nrustflags = ["-A", "unsafe_code"]\n' })).errors.length > 0, "refused: RUSTFLAGS -A unsafe_code in a cargo config");
ok(scan(files, tree({ "engine/Cargo.toml": ws, "engine/a/Cargo.toml": member, "scripts/build-x.mjs": 'execFileSync("cargo", ["rustc", "--", "--cap-lints", "warn"])' })).errors.length > 0, "refused: --cap-lints in a build script");

// ---- #234 r2 U2: the workspace model refuses what it can't account for
{
  const files = ["engine/Cargo.toml", "engine/a/Cargo.toml", "engine/a/src/lib.rs"];
  const base = { "engine/Cargo.toml": ws, "engine/a/Cargo.toml": member };
  const errsOf = (extraFiles, over) => scan([...files, ...extraFiles], tree({ ...base, ...over })).errors;
  ok(errsOf([], {}).length === 0, "U2: the plain model passes");
  ok(errsOf(["engine/helper/Cargo.toml"], { "engine/a/Cargo.toml": member + '\n[dependencies]\nhelper = { path = "../helper" }\n', "engine/helper/Cargo.toml": '[package]\nname = "helper"\n' }).some((e) => /isn't a listed workspace member/.test(e)) , "U2 refused: an implicit path-dependency member");
  ok(errsOf([], { "engine/Cargo.toml": ws.replace('["a"]', '["a", "crates/*"]') }).some((e) => /glob/.test(e)), "U2 refused: a glob member");
  ok(errsOf(["engine/a/sub/Cargo.toml"], { "engine/a/sub/Cargo.toml": '[package]\nname = "sub"\n' }).some((e) => /isn't a listed workspace member/.test(e)), "U2 refused: a nested manifest");
  ok(errsOf([], { "engine/Cargo.toml": ws.replace('members = ["a"]', 'members = ["a"]\nexclude = ["x"]') }).some((e) => /workspace\.exclude/.test(e)), "U2 refused: workspace exclude");
  ok(errsOf([], { "engine/a/Cargo.toml": member + '\n[dependencies]\nw = { path = "../../web/w" }\n' }).some((e) => /is not a listed workspace member/.test(e)), "U2 refused: a path dependency out of engine/");
  const gitPin = { external_git_sources: { x: { version: "1.0.0", git: "https://example.com/x", rev: "abcdef" } } };
  ok(scan(files, tree({ ...base, "engine/a/Cargo.toml": member + '\n[dependencies]\nx = { git = "https://example.com/x", rev = "abcdef" }\n' }), gitPin).errors.length === 0, "U2: an exact reviewed git source passes");
  ok(scan(files, tree({ ...base, "engine/a/Cargo.toml": member + '\n[dependencies]\nx = { git = "https://example.com/x", rev = "abcdeg" }\n' }), gitPin).errors.some((e) => /unpinned git/.test(e)), "U2 refused: a reviewed git source at another rev");
  ok(scan(files, tree({ ...base, "engine/a/Cargo.toml": member + '\n[dependencies]\ny = { git = "https://example.com/x", rev = "abcdef" }\n' }), gitPin).errors.some((e) => /unpinned git/.test(e)), "U2 refused: an extra package from a reviewed git repo");
  ok(scan(files, tree({ ...base, "engine/a/Cargo.toml": member + '\n[dependencies]\nx = { git = "https://example.com/other", rev = "abcdef" }\n' }), gitPin).errors.some((e) => /unpinned git/.test(e)), "U2 refused: a reviewed name and rev from another git URL");
  ok(errsOf([], { "engine/a/Cargo.toml": member + '\n[target.\'cfg(windows)\'.dev-dependencies.h]\npath = "../h"\n' }).some((e) => /target\.cfg\(windows\)\.dev-dependencies\.h path/.test(e)), "U2 refused: a target-specific table-form path dependency");
  ok(errsOf([], { "engine/a/Cargo.toml": member + '\n[patch.crates-io]\nx = { path = "x" }\n' }).some((e) => /patch/.test(e)), "U2 refused: [patch]");
  ok(errsOf([], { "engine/Cargo.toml": ws.replace('["a"]', '["a", "gone"]') }).some((e) => /no tracked manifest/.test(e)), "U2 refused: a listed member without a manifest (never a deleted success)");
  ok(errsOf([], { "engine/a/Cargo.toml": '[package]\nname = "a"\n' }).some((e) => /lints\] must be exactly workspace = true/.test(e)), "U2 refused: missing lint inheritance");
  ok(scan([...files, "engine/a/src/x.rs"], tree({ ...base, "engine/a/src/x.rs": "pub use sagebrush_ledger::Reservation;\n" })).errors.some((e) => /re-exports sagebrush_ledger/.test(e)), "refused: a ledger re-export (the audits' premise)");
  // #234 r3 U2-TOML: a real TOML parser, so these valid spellings can't hide (the member set unchanged)
  ok(scan(files, tree({ ...base, "engine/a/Cargo.toml": member + "\n[dependencies]\nledger_alias = { package = 'sagebrush-ledger', path = '../ledger' }\n" }), { no_ledger_dep: ["a"] }).errors.some((e) => /against the audits' premise/.test(e)), "U2-TOML refused: a single-quoted renamed ledger dependency (premise)");
  ok(scan(files, tree({ ...base, "engine/a/Cargo.toml": member + "\n['patch'.crates-io]\nx = { path = 'x' }\n" })).errors.some((e) => /\[patch\] is not modelled/.test(e)), "U2-TOML refused: a quoted [patch] table key");
  ok(scan(files, tree({ ...base, "engine/Cargo.toml": ws + "\n[\"replace\"]\n\"x:1.0.0\" = { path = 'x' }\n" })).errors.some((e) => /\[replace\] is not modelled/.test(e)), "U2-TOML refused: a quoted [replace] in the root");
  ok(scan([...files, ".cargo/config.toml"], tree({ ...base, ".cargo/config.toml": "[source.crates-io]\nreplace-with = 'mirror'\n" })).errors.some((e) => /source replacement/.test(e)), "U2-TOML refused: cargo source replacement in a config");
  ok(scan([...files, ".cargo/config.toml"], tree({ ...base, ".cargo/config.toml": "paths = ['../x']\n" })).errors.some((e) => /cargo config paths/.test(e)), "U2-TOML refused: a cargo paths override");
  ok(errsOf([], { "engine/a/Cargo.toml": member + "\n[dependencies\n" }).some((e) => /not valid TOML/.test(e)), "U2-TOML refused: a manifest the parser rejects (never skipped)");
  ok(errsOf([], { "engine/a/Cargo.toml": member + "\n[dependencies]\nx = { workspace = true }\n", "engine/Cargo.toml": ws.replace('members = ["a"]', 'members = ["a"]\n[workspace.dependencies]\nx = { path = "../web/x" }\n[workspace.x2]\n').replace("[workspace.x2]\n", "") }).some((e) => /is not a listed workspace member/.test(e)), "U2-TOML refused: a workspace-inherited path dependency out of engine/");
  ok(scan([...files, "engine/a/src/x.rs"], tree({ ...base, "engine/a/src/x.rs": "pub use ::sagebrush_ledger as l;\n" })).errors.some((e) => /re-exports/.test(e)), "refused: a ledger re-export through ::");
  ok(scan(files, tree({ ...base, "engine/a/Cargo.toml": member + '\n[dependencies]\nsagebrush-ledger = { path = "../ledger" }\n' }), { no_ledger_dep: ["a"] }).errors.some((e) => /against the audits' premise/.test(e)), "refused: a premise crate gaining a ledger dependency");
}

{
  const files = ["engine/Cargo.toml", "engine/a/Cargo.toml", "engine/rust-toolchain.toml"];
  const base = { "engine/Cargo.toml": ws, "engine/a/Cargo.toml": member, "engine/rust-toolchain.toml": '[toolchain]\nchannel = "1.99.1"\n' };
  ok(scan(files, tree(base), { verified_toolchain: "1.99.1" }).errors.length === 0, "the verified toolchain passes");
  ok(scan(files, tree({ ...base, "engine/rust-toolchain.toml": '[toolchain]\nchannel = "1.100.0"\n' }), { verified_toolchain: "1.99.1" }).errors.some((e) => /re-run its coverage controls/.test(e)), "refused: a toolchain bump before the sweep's coverage is re-verified");
}

// ---- #234 r2 U3a: override spellings, normalized, in every build input
{
  const files = ["engine/Cargo.toml", "engine/a/Cargo.toml", ".cargo/config.toml", ".github/workflows/x.yml", "web/x.rs", ".github/workflows/ci.yml"];
  const base = { "engine/Cargo.toml": ws, "engine/a/Cargo.toml": member, ".github/workflows/ci.yml": "env:\n  RUSTFLAGS: \"--force-warn unsafe-code\"\n" };
  const errsOf = (over) => scan(files, tree({ ...base, ...over })).errors;
  ok(errsOf({}).length === 0, "U3a: the sweep's own flag line, once, is the only expected mention");
  for (const [what, f, t] of [
    ["-A unsafe-code (hyphen) in a cargo config", ".cargo/config.toml", '[build]\nrustflags = ["-A", "unsafe-code"]\n'],
    ["--force-warn in another workflow", ".github/workflows/x.yml", 'env:\n  RUSTFLAGS: "--force-warn unsafe-code"\n'],
    ["a mixed-case spelling", ".cargo/config.toml", '[build]\nrustflags = ["-AUnsafe_Code"]\n'],
    ["cap-lints", ".cargo/config.toml", '[build]\nrustflags = ["--cap-lints=warn"]\n'],
    ["a second lint table in engine/Cargo.toml", "engine/Cargo.toml", ws + '\n[lints.rust]\nunsafe_code = "allow"\n'],
    ["a second sweep line in ci.yml", ".github/workflows/ci.yml", 'env:\n  RUSTFLAGS: "--force-warn unsafe-code"\n  X: "--force-warn unsafe-code"\n'],
    ["Rust outside engine/ naming the lint", "web/x.rs", "#![allow(unsafe_code)]\n"],
  ]) ok(errsOf({ [f]: t }).length > 0, `U3a refused: ${what}`);
}

// ---- #234 r2 U1: compiler sites against the pinned items (synthetic cargo JSON)
{
  const found = [{ file: "engine/x/src/lib.rs", item: "fn f", hash: "h", from: 10, to: 20, bFrom: 1000, bTo: 1200 }];
  const LOCAL = "path+file:///repo/engine/x#sagebrush-x@0.1.0", REG = "registry+https://github.com/rust-lang/crates.io-index#pyo3@0.27.2";
  // (a site's byte range: by default inside fn f's bytes 1000..1200 for lines 10..20, outside it otherwise)
  const msg = (file, line, code = "unsafe_code", pkg = LOCAL, extra = {}) => JSON.stringify({ reason: "compiler-message", package_id: pkg, message: { code: { code }, message: "usage of an `unsafe` block", spans: file == null ? [] : [{ is_primary: true, file_name: file, line_start: line, byte_start: line >= 10 && line <= 20 ? 1050 : 5000, byte_end: line >= 10 && line <= 20 ? 1060 : 5010, ...extra }] } });
  const run = (...lines) => compilerSites([lines.join("\n")], found, "/repo/");
  ok(run(msg("x/src/lib.rs", 15)).errors.length === 0, "U1: a site inside a pinned item passes");
  ok(run(msg("x/src/lib.rs", 25)).errors.length === 1, "U1 refused: a site outside every pinned item");
  ok(run(msg("/repo/engine/target/debug/build/x-1/out/gen.rs", 3)).errors.some((e) => /generated code/.test(e)), "U1 refused: a site in a build script's OUT_DIR (in-tree target)");
  ok(run(msg("/tmp/t/debug/build/x-1/out/gen.rs", 3)).errors.some((e) => /generated code/.test(e)), "U1 refused: a site in an out-of-tree OUT_DIR");
  ok(run(msg("/home/u/.cargo/registry/src/pyo3/lib.rs", 3, "unsafe_code", REG)).errors.length === 0, "U1: a registry crate compiling its own code is outside the boundary");
  ok(run(msg("/home/u/.cargo/registry/src/pyo3/lib.rs", 3)).errors.some((e) => /external expansion into our code/.test(e)), "U1 refused: a local package's site whose span lies in dependency source (an external expansion landing in our code)");
  ok(run(msg(null, 0)).errors.some((e) => /no usable location/.test(e)), "U1 refused: a local site with no usable location (never assumed safe)");
  ok(run(msg("x/src/lib.rs", 0)).errors.some((e) => /no usable location/.test(e)), "U1 refused: a zero-line span");
  ok(run(msg("x/src/lib.rs", 25, "dead_code")).errors.length === 0, "U1: other lints are ignored");
  // #234 r3 U1-SPAN: byte ranges and every expansion frame
  ok(run(msg("x/src/lib.rs", 20, "unsafe_code", LOCAL, { byte_start: 1201, byte_end: 1210 })).errors.some((e) => /outside every pinned allowed item/.test(e)), "U1-SPAN refused: a site on the item's last line but after its closing brace (same line, outside the item)");
  ok(run(msg("x/src/lib.rs", 15, "unsafe_code", LOCAL, { byte_start: undefined, byte_end: undefined })).errors.some((e) => /without a byte range/.test(e)), "U1-SPAN refused: a site without a byte range");
  ok(run(msg("x/src/lib.rs", 15, "unsafe_code", LOCAL, { expansion: { macro_decl_name: "m!", def_site_span: { file_name: "x/src/lib.rs" }, span: { file_name: "x/src/lib.rs" } } })).errors.length === 0, "U1-SPAN: a local macro_rules frame passes");
  ok(run(msg("x/src/lib.rs", 15, "unsafe_code", LOCAL, { expansion: { macro_decl_name: "gen!", def_site_span: { file_name: "/home/u/.cargo/registry/src/pm/lib.rs" }, span: {} } })).errors.some((e) => /defined outside the tree/.test(e)), "U1-SPAN refused: a frame defined outside the tree, though the span lands in a pinned item (a cross-item expansion)");
  ok(run(msg("x/src/lib.rs", 15, "unsafe_code", LOCAL, { expansion: { macro_decl_name: "gen!", span: {} } })).errors.some((e) => /no definition site/.test(e)), "U1-SPAN refused: a frame with no origin");
  ok(run(msg("x/src/lib.rs", 15, "unsafe_code", LOCAL, { expansion: { macro_decl_name: "a!", def_site_span: { file_name: "x/src/lib.rs" }, span: { expansion: { macro_decl_name: "b!", def_site_span: { file_name: "/tmp/out/gen.rs" } } } } })).errors.some((e) => /defined outside the tree/.test(e)), "U1-SPAN refused: a nested frame from generated code");
}

// ---- #234 r2 U1: the generation closure the compiler can't see
ok(errs("#[allow(unsafe_code)]\nfn f() { include!(concat!(env!(\"OUT_DIR\"), \"/gen.rs\")); }\n").some((e) => /include! of code/.test(e)), "U1 refused: include! of generated code, even inside a pinned item");
ok(errs('const S: &str = include_str!("data.txt");\n').length === 0, "U1: include_str! data is fine");
ok(errs("#[macro_export]\nmacro_rules! m { () => {} }\n").some((e) => /macro_export/.test(e)), "U1 refused: an exported macro (expanded in another crate, unseen by the sweep)");
ok(errs("macro_rules! m { () => { fn g() { unsafe { h() } } } }\n").some((e) => /macro_rules! body outside an allowed item/.test(e)), "U1 refused: unsafe in a macro body outside an allowed item");
ok(errs("macro_rules! m { () => { #[allow(unsafe_code)] fn g() { unsafe { h() } } } }\n").length === 0, "U1: unsafe in a macro body inside its own allowed item passes");
{
  const files = ["engine/Cargo.toml", "engine/a/Cargo.toml", "engine/a/build.rs"];
  const base = { "engine/Cargo.toml": ws, "engine/a/Cargo.toml": member, "engine/a/build.rs": "fn main() {}\n" };
  const h = createHash("sha256").update("fn main() {}\n").digest("hex");
  const pinned = { build_scripts: { "engine/a/build.rs": { sha256: h, audit: "x" } } };
  ok(scan(files, tree(base), pinned).errors.length === 0, "U1: a pinned build script passes");
  ok(scan(files, tree({ ...base, "engine/a/build.rs": 'fn main() { std::fs::write(std::env::var("OUT_DIR").unwrap() + "/gen.rs", "unsafe {}").unwrap(); }\n' }), pinned).errors.some((e) => /build script changed/.test(e)), "U1 refused: a pinned build script that changes (now generating code)");
  ok(scan(files, tree(base), {}).errors.some((e) => /not pinned/.test(e)), "U1 refused: a new build script");
  // (synthetic cargo metadata with a resolve graph: workspace member a, optional external packages)
  const CRATES = "registry+https://github.com/rust-lang/crates.io-index";
  const model = { members: ["a"] };
  const wsPkg = (name, deps = [], kind = "lib") => ({ id: `${name} ws`, name, version: "0.1.0", source: null, manifest_path: `/r/engine/${name}/Cargo.toml`, targets: [{ kind: [kind], src_path: `/r/engine/${name}/src/lib.rs` }], dependencies: deps });
  const ext = (name, v, src = CRATES, kind = "lib") => ({ id: `${name} ${v} ${src}`, name, version: v, source: src, manifest_path: `/x/${name}/Cargo.toml`, targets: [{ kind: [kind], src_path: "/x/lib.rs" }], dependencies: [] });
  const meta = (extra, opts = {}) => {
    const pk = [wsPkg("a", opts.adeps ?? []), ...extra];
    const nodes = pk.map((p) => ({ id: p.id, deps: p.id === "a ws" ? extra.filter((e) => e.targets[0].kind.includes("proc-macro")).map((e) => ({ pkg: e.id, dep_kinds: [{ kind: null }] })) : (opts.edges?.[p.id] ?? []).map((d) => ({ pkg: d, dep_kinds: [{ kind: null }] })) }));
    return JSON.stringify({ workspace_members: ["a ws"], packages: pk, resolve: { nodes } });
  };
  const pmSd = ext("serde_derive", "1.0.0", CRATES, "proc-macro");
  const lock = [{ name: "serde_derive", version: "1.0.0", source: CRATES, checksum: "aa" }];
  const pinnedOk = { external_proc_macros: ["serde_derive 1.0.0"], compile_time_closure: [`serde_derive 1.0.0 ${CRATES} aa`] };
  ok(metadataErrors(meta([pmSd]), model, pinnedOk, lock, "/r/").length === 0, "U1: the pinned external proc-macro set and compile-time closure pass");
  ok(metadataErrors(meta([ext("serde_derive", "1.0.1", CRATES, "proc-macro")]), model, pinnedOk, [{ ...lock[0], version: "1.0.1" }], "/r/").some((e) => /proc-macro crates/.test(e)), "U1 refused: an external proc-macro version change");
  ok(metadataErrors(meta([pmSd, ext("paste", "1.0.0", CRATES, "proc-macro")]), model, pinnedOk, lock, "/r/").some((e) => /proc-macro crates/.test(e)), "U1 refused: a new external proc macro (e.g. paste)");
  // #234 r3 U1-SOURCE: same name and version, another source or content
  ok(metadataErrors(meta([ext("serde_derive", "1.0.0", null, "proc-macro")]), model, pinnedOk, lock, "/r/").some((e) => /outside the workspace/.test(e)), "U1-SOURCE refused: a same-name/version proc macro from a local path (a [patch] or path override), the callers unchanged");
  ok(metadataErrors(meta([ext("serde_derive", "1.0.0", "git+https://example.com/x#abc", "proc-macro")]), model, pinnedOk, lock, "/r/").some((e) => /outside the workspace/.test(e)), "U1-SOURCE refused: a same-name/version proc macro from git");
  const gitSource = "git+https://example.com/x?rev=abcdef#abcdef";
  const gitPremise = { external_git_sources: { x: { version: "1.0.0", git: "https://example.com/x", rev: "abcdef" } } };
  ok(metadataErrors(meta([ext("x", "1.0.0", gitSource)]), model, gitPremise, [], "/r/").length === 0, "U1-SOURCE: an exact reviewed git package passes metadata");
  ok(metadataErrors(meta([ext("y", "1.0.0", gitSource)]), model, gitPremise, [], "/r/").some((e) => /not pinned/.test(e)), "U1-SOURCE refused: an extra package from a reviewed git source");
  ok(metadataErrors(meta([ext("x", "1.0.1", gitSource)]), model, gitPremise, [], "/r/").some((e) => /not pinned/.test(e)), "U1-SOURCE refused: a reviewed git package at another version");
  ok(metadataErrors(meta([ext("x", "1.0.0", "git+https://example.com/x?rev=abcdeg#abcdeg")]), model, gitPremise, [], "/r/").some((e) => /not pinned/.test(e)), "U1-SOURCE refused: a reviewed git package at another rev");
  ok(metadataErrors(meta([pmSd]), model, pinnedOk, [{ ...lock[0], checksum: "bb" }], "/r/").some((e) => /compile-time closure differs/.test(e)), "U1-SOURCE refused: the same crate with another Cargo.lock checksum (content)");
  const syn = ext("syn", "2.0.0");
  ok(metadataErrors(meta([pmSd, syn], { edges: { [pmSd.id]: [syn.id] } }), model, pinnedOk, [...lock, { name: "syn", version: "2.0.0", source: CRATES, checksum: "cc" }], "/r/").some((e) => /compile-time closure differs/.test(e)), "U1-SOURCE refused: a new crate in a proc macro's dependency closure");
  ok(metadataErrors(meta([pmSd], { adeps: [{ name: "sagebrush-ledger", rename: "l", kind: null }] }), model, { ...pinnedOk, no_ledger_dep: ["a"] }, lock, "/r/").some((e) => /against the audits' premise/.test(e)), "U2: cargo's resolved edges catch a renamed ledger dependency (premise)");
  ok(metadataErrors(meta([pmSd], { adeps: [{ name: "w", path: "/r/web/w", kind: null }] }), model, pinnedOk, lock, "/r/").some((e) => /not a workspace member/.test(e)), "U2: a path dependency outside the members, from cargo's edges");
  ok(metadataErrors(JSON.stringify({ workspace_members: ["a ws"], packages: [wsPkg("a")] }), model, {}, [], "/r/").some((e) => /no workspace_members\/packages\/resolve/.test(e)), "U2 refused: metadata without the resolve graph (--no-deps)");
  const local = JSON.stringify({ workspace_members: ["a ws", "m ws"], packages: [wsPkg("a"), wsPkg("m", [], "proc-macro")], resolve: { nodes: [{ id: "a ws", deps: [] }, { id: "m ws", deps: [] }] } });
  ok(metadataErrors(local, { members: ["a", "m"] }, {}, [], "/r/").some((e) => /local proc-macro crate not pinned/.test(e)), "U1 refused: an unpinned local proc-macro crate");
  ok(metadataErrors(local, { members: ["a", "m"] }, { local_proc_macros: { "engine/m": { sha256: "x" } } }, [], "/r/").length === 0, "U1: a pinned local proc-macro crate passes the metadata check");
  ok(metadataErrors(meta([]), { members: ["a", "b"] }, {}, [], "/r/").some((e) => /differ from the model/.test(e)), "U2 refused: cargo's members differ from the model's");
  ok(metadataErrors("not json", model, {}, [], "/r/").length > 0, "U2 refused: a failed metadata run");
}

{
  // the caller unchanged, only the local proc macro's source changes: refused by its crate hash
  const files = ["engine/Cargo.toml", "engine/a/Cargo.toml", "engine/m/Cargo.toml", "engine/m/src/lib.rs"];
  const ws2 = ws.replace('["a"]', '["a", "m"]');
  const base = { "engine/Cargo.toml": ws2, "engine/a/Cargo.toml": member, "engine/m/Cargo.toml": member.replace('"a"', '"m"') + "\n[lib]\nproc-macro = true\n", "engine/m/src/lib.rs": "pub fn gen() -> &'static str { \"fn x() {}\" }\n" };
  const h = createHash("sha256");
  for (const f of ["engine/m/Cargo.toml", "engine/m/src/lib.rs"]) h.update(f + "\0" + base[f] + "\0");
  const pin = { local_proc_macros: { "engine/m": { sha256: h.digest("hex"), audit: "x" } } };
  ok(scan(files, tree(base), pin).errors.length === 0, "U1: a pinned local proc-macro crate passes (baseline)");
  ok(scan(files, tree({ ...base, "engine/m/src/lib.rs": "pub fn gen() -> &'static str { \"#[allow(unsafe_code)] fn x() { unsafe {} }\" }\n" }), pin).errors.some((e) => /local proc-macro crate changed/.test(e)), "U1 refused: only the local proc macro changes (the caller's hash identical)");
}

// and the real tree
// ---- the vendored premise (engine/dashu, phase 1): excluded path dependencies outside the boundary, held by a
// sha256 over the directory; everything else stays refused
{
  const { createHash } = await import("node:crypto");
  const ws = '[workspace]\nmembers = ["a"]\nexclude = ["v"]\n\n[workspace.lints.rust]\nunsafe_code = "deny"\n';
  const member = '[package]\nname = "a"\n\n[lints]\nworkspace = true\n\n[dependencies]\nvi = { path = "../v/integer" }\n';
  const vfiles = ["engine/v/base/Cargo.toml", "engine/v/integer/Cargo.toml", "engine/v/integer/build.rs", "engine/v/integer/src/lib.rs"];
  const vtext = { "engine/v/base/Cargo.toml": '[package]\nname = "vb"\n', "engine/v/integer/Cargo.toml": '[package]\nname = "vi"\n[dependencies]\nvb = { path = "../base" }\n', "engine/v/integer/build.rs": "fn main() {}\n", "engine/v/integer/src/lib.rs": "pub fn f(p: *const u8) -> u8 { unsafe { *p } }\n" };
  const files = ["engine/Cargo.toml", "engine/a/Cargo.toml", "engine/a/src/lib.rs", ...vfiles];
  const base = { "engine/Cargo.toml": ws, "engine/a/Cargo.toml": member, ...vtext };
  const hashOf = (o, fl = vfiles) => { const h = createHash("sha256"); for (const f of [...fl].sort()) { h.update(f + "\0"); h.update(Buffer.isBuffer(o[f]) ? o[f] : Buffer.from(o[f] ?? "")); h.update("\0"); } return h.digest("hex"); };
  const prem = (o = base, extra = {}) => ({ vendored: { "engine/v": { sha256: hashOf(o), crates: { vb: { dir: "engine/v/base", version: "0.1.0" }, vi: { dir: "engine/v/integer", version: "0.2.0" } }, ...extra } } });
  // (the pin reads raw bytes: the tests give each file's text as its bytes, or a Buffer for a binary file)
  const bytesOf = (o) => (f) => Buffer.isBuffer(o[f]) ? o[f] : Buffer.from(o[f] ?? "");
  const scanV = (fl, o, p) => scan(fl, tree(o), p, bytesOf(o));
  const errs = (over = {}, p = prem(), fl = files) => scanV(fl, { ...base, ...over }, p).errors;
  ok(errs().length === 0, "vendored: the pinned, excluded copy passes (its unsafe code and build script are outside the scan)");
  ok(scanV(files, base, {}).errors.length > 0, "vendored refused: the same tree without the premise (exclude, nested manifests, the unsafe line)");
  const edited = { ...base, "engine/v/integer/src/lib.rs": "pub fn f(p: *const u8) -> u8 { unsafe { *p.add(1) } }\n" };
  ok(scanV(files, edited, prem()).errors.some((e) => /vendored crates changed/.test(e)), "vendored refused: any edit under the directory, until the pin moves");
  ok(scanV(files, edited, prem(edited)).errors.length === 0, "vendored: the edit passes with the pin updated in the same change");
  // a binary file: two invalid UTF-8 bytes decode to the same text, but the pin reads bytes
  const binFiles = [...files, "engine/v/integer/fixture.bin"];
  const bin80 = { ...base, "engine/v/integer/fixture.bin": Buffer.from([0x80]) }, bin81 = { ...base, "engine/v/integer/fixture.bin": Buffer.from([0x81]) };
  const binPrem = (o) => ({ vendored: { "engine/v": { ...prem().vendored["engine/v"], sha256: hashOf(o, [...vfiles, "engine/v/integer/fixture.bin"]) } } });
  ok(scanV(binFiles, bin80, binPrem(bin80)).errors.length === 0, "vendored: a pinned binary file passes");
  ok(scanV(binFiles, bin81, binPrem(bin80)).errors.some((e) => /vendored crates changed/.test(e)), "vendored refused: a one-byte edit of a binary file (0x80 -> 0x81, the same text when decoded)");
  ok(errs({}, prem(), [...files, "engine/v/integer/new.rs"]).some((e) => /vendored crates changed/.test(e)), "vendored refused: a file added under the directory");
  ok(errs({ "engine/Cargo.toml": ws.replace('["v"]', '["v", "w"]') }).some((e) => /workspace\.exclude/.test(e)), "vendored refused: an exclude beyond the vendored directories");
  ok(errs({ "engine/Cargo.toml": ws.replace('exclude = ["v"]\n', "") }).some((e) => /workspace\.exclude/.test(e)), "vendored refused: the vendored directory not excluded");
  const extraManifest = { ...base, "engine/v/extra/Cargo.toml": '[package]\nname = "x"\n' };
  ok(scanV([...files, "engine/v/extra/Cargo.toml"], extraManifest, prem(extraManifest)).errors.some((e) => /doesn't name/.test(e)), "vendored refused: a manifest in the directory that the premise doesn't name");
  ok(errs({ "engine/a/Cargo.toml": member.replace("vi = {", "other = {") }).some((e) => /is the vendored vi, not other/.test(e)), "vendored refused: a path dependency on a vendored crate under another name");
  ok(errs({}, { vendored: { "engine/v/integer": prem().vendored["engine/v"] } }).some((e) => /not a directory directly under engine/.test(e)), "vendored refused: a premise directory nested deeper than engine/<name>");
  // the compiler sweep: the vendored package's own reports are outside; a vendored macro landing in our code is not
  const found = [{ file: "engine/x/src/lib.rs", item: "fn f", hash: "h", from: 10, to: 20, bFrom: 1000, bTo: 1200 }];
  const msg = (pkg, file, line) => JSON.stringify({ reason: "compiler-message", package_id: pkg, message: { code: { code: "unsafe_code" }, message: "usage of an `unsafe` block", spans: [{ is_primary: true, file_name: file, line_start: line, byte_start: 5000, byte_end: 5010 }] } });
  const V = "path+file:///repo/engine/v/integer#vi@0.2.0";
  ok(compilerSites([msg(V, "/repo/engine/v/integer/src/lib.rs", 1)], found, "/repo/", prem().vendored).errors.length === 0, "vendored: the vendored crate compiling its own code is outside the sweep");
  ok(compilerSites([msg(V, "/repo/engine/v/integer/src/lib.rs", 1)], found, "/repo/", {}).errors.length > 0, "vendored refused: the same report without the premise");
  // a checkout path with a space: cargo's package id percent-encodes it
  ok(compilerSites([msg("path+file:///my%20repo/engine/v/integer#vi@0.2.0", "/my repo/engine/v/integer/src/lib.rs", 1)], found, "/my repo/", prem().vendored).errors.length === 0, "vendored: a checkout path with a space (percent-encoded in the package id)");
  ok(compilerSites([msg("path+file:///my%20repo/engine/vx#vx@0.1.0", "/my repo/engine/vx/src/lib.rs", 1)], found, "/my repo/", prem().vendored).errors.length > 0, "vendored refused: another package under a path with a space");
  ok(compilerSites([msg("path+file:///repo/engine/vx#vx@0.1.0", "/repo/engine/vx/src/lib.rs", 1)], found, "/repo/", prem().vendored).errors.length > 0, "vendored refused: another local path package");
  ok(compilerSites([msg("path+file:///repo/engine/x#sagebrush-x@0.1.0", "x/src/lib.rs", 30)], found, "/repo/", prem().vendored).errors.length > 0, "vendored refused: our crate's site outside its items, the premise present");
  // cargo metadata: the vendored packages, exactly by name, version and manifest path
  const wsA = { id: "a ws", name: "a", version: "0.1.0", source: null, manifest_path: "/r/engine/a/Cargo.toml", targets: [{ kind: ["lib"], src_path: "/r/engine/a/src/lib.rs" }], dependencies: [{ name: "vi", path: "/r/engine/v/integer", kind: null }] };
  const vp = (name, version, dir) => ({ id: `${name} p`, name, version, source: null, manifest_path: `/r/${dir}/Cargo.toml`, targets: [{ kind: ["lib"], src_path: `/r/${dir}/src/lib.rs` }], dependencies: [] });
  const mt = (pk) => JSON.stringify({ workspace_members: ["a ws"], packages: [wsA, ...pk], resolve: { nodes: [wsA, ...pk].map((p) => ({ id: p.id, deps: [] })) } });
  const good = [vp("vb", "0.1.0", "engine/v/base"), vp("vi", "0.2.0", "engine/v/integer")];
  ok(metadataErrors(mt(good), { members: ["a"] }, prem(), [], "/r/").length === 0, "vendored: cargo metadata's vendored path packages pass");
  ok(metadataErrors(mt(good), { members: ["a"] }, {}, [], "/r/").some((e) => /outside the workspace/.test(e)), "vendored refused: the same metadata without the premise");
  ok(metadataErrors(mt([vp("vb", "0.1.0", "engine/v/base"), vp("vi", "0.2.1", "engine/v/integer")]), { members: ["a"] }, prem(), [], "/r/").some((e) => /outside the workspace/.test(e)), "vendored refused: a vendored package at another version");
  ok(metadataErrors(mt([...good, vp("vb", "0.1.0", "engine/w/base")]), { members: ["a"] }, prem(), [], "/r/").some((e) => /outside the workspace/.test(e)), "vendored refused: a same-name package from another path");
}

const real = scan(undefined, undefined, JSON.parse(readFileSync(new URL("../test/unsafe-allow-inventory.json", import.meta.url), "utf8")).premises);
ok(real.errors.length === 0, `the tree scans clean (${real.found.length} allowed items)`);

console.log(failures ? `${failures} failures` : "unsafe inventory: all controls pass");
process.exit(failures ? 1 : 0);
