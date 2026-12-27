// ci: web-runner order=353 runner=bun chrome
// The fleet core's page mirror (fleet/: sagebrush-agent's lib/fleet/core/, its two schemas and its fixtures, byte for
// byte, loaded through fleet/install.ts). First the mirror itself: every file pinned by sha256 to the upstream commit,
// nothing added, the core still pure. Then the agent's own fixture cases (fleet-fixture-cases.mjs) in headless Chromium
// with its real WebCrypto, through fleetCore() as the page calls it: the fleet's cases, then HPKE's (RFC 9180's vector
// for the one suite, and the agent's sealed-package and capability cases).
//   CHROME=google-chrome bun web/workspace/test-fleet-core.mjs
//   (SAGEBRUSH_AGENT_DIR=<a sagebrush-agent clone> also compares every file with the upstream commit's own bytes)
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, writeFileSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { join, relative } from "node:path";
import { tmpdir } from "node:os";
import { browser } from "../agents/a14-cases.mjs";
import { parse as parseModule } from "@babel/parser";

const here = new URL(".", import.meta.url).pathname;
const fleet = join(here, "fleet");
let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 600) : "")); if (!c) failures++; };

// ---- the mirror: the upstream commit and each file's sha256 there (a new upstream version means new pins, reviewed)
const UPSTREAM = "b3fdb60084d583dd22e3ebd8ab9aaf55fc16a72b";
const PINS = {
  "core/agent-bounds.mjs": ["lib/fleet/core/agent-bounds.mjs", "a74ea70c01581f2d0d5e3a09e98307d9ff6fcd96464d8a87888afc6a99314d50"],
  "core/bytes.mjs": ["lib/fleet/core/bytes.mjs", "be5c199fcadf375336c49dae692fce6af96644af6f98b11161a4fb0d65eaaf6b"],
  "core/candidates-service.mjs": ["lib/fleet/core/candidates-service.mjs", "7785ada46bb377eb85d47cd5184f6db493e7c28ee2a2992b0ff24faac63e9378"],
  "core/candidates.mjs": ["lib/fleet/core/candidates.mjs", "a0f2c3bbe3ca9c9b9ad3bc01269d861113ec6f8da0011807f75f8224e56db312"],
  "core/canon.mjs": ["lib/fleet/core/canon.mjs", "d9b7831f6772f6010689ecb74a8727280470e8e1437a2166fc0fd6b1728f08e8"],
  "core/canonical.mjs": ["lib/fleet/core/canonical.mjs", "29b1040b0b49d1073cfac75ab4d343644cb3332d3e81c188f387f1c1001a6fe0"],
  "core/chain-service.mjs": ["lib/fleet/core/chain-service.mjs", "1b9313a4b326bd153a3901fc842d9b2ffce080bc5cee9945cc3122de609d4fec"],
  "core/chain.mjs": ["lib/fleet/core/chain.mjs", "dd4be073009fe261db9c137c1342d0b02f6e7adeed194af2890e1ea1d40eadc2"],
  "core/crypto.mjs": ["lib/fleet/core/crypto.mjs", "34d85de82f75c4bbae276d7fb24fddce0b8fd576825298fbe452535db12557b4"],
  "core/ed25519.mjs": ["lib/fleet/core/ed25519.mjs", "63420ae7dd5f17d159e56bc3a0ad91a3e96269a7eedf56196da2599a3a05c4ad"],
  "core/envelope.mjs": ["lib/fleet/core/envelope.mjs", "76dbb7e61427d1c93bab90707ba00107ebc5536a5c984f1cc1be0ae5d5bdf5fe"],
  "core/fleet-head.mjs": ["lib/fleet/core/fleet-head.mjs", "e02f4a240d5fd6ccac5fff9afc81a71779f787bd73fb1e223eacc3aa64064ca5"],
  "core/fleet-head-service.mjs": ["lib/fleet/core/fleet-head-service.mjs", "20fcf41fa93ee8e8ae8859e2a7d2f09d5fdf2199a7ed6c088f895271a373036f"],
  "core/grant-service.mjs": ["lib/fleet/core/grant-service.mjs", "8027bec36df5fd7604a7e6d41cbd960be9a15e806e716a3aa913ee7f2663ff29"],
  "core/host-message.mjs": ["lib/fleet/core/host-message.mjs", "99b55a17d804410d0908fccfeef13ac0e9051ed0ed55f4c61b05bc8952bd585f"],
  "core/host-revoke-service.mjs": ["lib/fleet/core/host-revoke-service.mjs", "51c7ec27dc0b9960c972811ece621aa8dd9c17746fe5d2c1139ba97e4d206b54"],
  "core/hpke.mjs": ["lib/fleet/core/hpke.mjs", "38d2ac452098e275b423a8530fb62c2cc113c6f4493cbefa397aa92dd40bf6d1"],
  "core/index.mjs": ["lib/fleet/core/index.mjs", "34564c5d39ce8c1c6c6ff4008772892a9e08c27c70304f244d0d562768c82273"],
  "core/lease-service.mjs": ["lib/fleet/core/lease-service.mjs", "ca270a7a38ab52d4c140de94f0b7bbcf41ea8dee87d86567c49038a5e48ed874"],
  "core/recovery.mjs": ["lib/fleet/core/recovery.mjs", "a636cdaab732d71eeb24c241cd6f0c61b5d1634bafd5992675976083e36a90ff"],
  "core/repo-ids.mjs": ["lib/fleet/core/repo-ids.mjs", "7c1496e8d4d0e233d1c57735fef2524b35bad832433e4d7ce4035325c8ffd4e5"],
  "core/request.mjs": ["lib/fleet/core/request.mjs", "004c275e22bb893d8f59192a18d8cb7d8ad21bdf040ebe4920bd940051615636"],
  "core/schema.mjs": ["lib/fleet/core/schema.mjs", "f7e0c255623d3bfad7212c147dbe2ee6bc3a36b6c06c8879f000c1efdb52e495"],
  "core/schemas.mjs": ["lib/fleet/core/schemas.mjs", "871a9e3278d9312d82eb4871fc267e204bb5df7af587a3d1f1005571724135d1"],
  "core/sealed.mjs": ["lib/fleet/core/sealed.mjs", "bd9d9843486dd5a70061bc30c4db2defaa1afbada4fdaa52401361d53ba52fb5"],
  "core/source-rate.mjs": ["lib/fleet/core/source-rate.mjs", "a289ba01df6f8c9d25c0b51cba86d3f033bf94c5710a321b00498df199ab87b3"],
  "core/verify.mjs": ["lib/fleet/core/verify.mjs", "644f499cb7d204dec5c10c3aa428f4f2393bbe273ce8ee782ae0ea6e034ab2ff"],
  "core/webcrypto.mjs": ["lib/fleet/core/webcrypto.mjs", "4d5cad6661951bd2800bea78892a1df6acc48ec493104de1607db174ef114799"],
  "channel/frames.mjs": ["lib/fleet/channel/frames.mjs", "8e2b278ff987e18036d68f415b28fc55277cc6b973875ba692c7ffaea2e230bd"],
  "channel/link.mjs": ["lib/fleet/channel/link.mjs", "2ecf856a492862de274ab2ee0fe07e056c037183cf6f1dd33eca5d151064ea5c"],
  "channel/message2.mjs": ["lib/fleet/channel/message2.mjs", "d9294df18c6f199f036ddac71cd20fb8948820ea620b956396c33b1e8def4062"],
  "channel/noise-core.mjs": ["lib/fleet/channel/noise-core.mjs", "c9c1a83fabbe23fc14792705b6c0b63a77fc9b709099f61efaf05d2a9287983b"],
  "channel/crypto-noble.mjs": ["lib/fleet/channel/crypto-noble.mjs", "05d47a26b64212c54836444bf4b1b5352168167f0065c477c92330f5891a517e"],
  "channel/prologue.mjs": ["lib/fleet/channel/prologue.mjs", "8731f4210846d676da21ebf83679ffa0090784cf4db7f75cbbb94efcfe69c62b"],
  "channel/streams.mjs": ["lib/fleet/channel/streams.mjs", "0e31da039366df13e89bdf097485af3639ecba9b95c25c6a508d465972b66fed"],
  "client/web-channel.mjs": ["lib/fleet/client/web-channel.mjs", "0a8f9a9fe196971208110cbe90bb3042923ce283b92873a9e950ad221b24f45a"],
  "fleet.schema.json": ["schema/fleet/fleet.schema.json", "d7ef3d26514f6bf0c8f5833ed4f5a5f98e56982faf7df060f9965be8de171172"],
  "reasons.json": ["schema/fleet/reasons.json", "2554649100dd0bcbaee264bc4ab8476072e57511afb17c566ad3d38773b7b793"],
  "fleet-fixtures.json": ["test/fixtures/fleet-fixtures.json", "322175ed2342a5457145fbc9b44b0e40986a4e4edc7204884623b91feff69eb8"],
  "fleet-hpke-fixtures.json": ["test/fixtures/fleet-hpke-fixtures.json", "2c4d640af72ee2514c33930763dd17521b73ca50e231fdc0cb8d54915e16736c"],
  "hpke-x25519-sha256-aes256gcm.json": ["test/fixtures/hpke-x25519-sha256-aes256gcm.json", "054c8e53704afdc91aae501f96ee964828c78fd4581e5894d21593b93a066d8e"],
  "fleet-fixture-cases.mjs": ["test/fleet-fixture-cases.mjs", "f3a6762e6101341049be88e59357681d4b1e6c2e33b1cf9414a654a0a1de188a"],
};
const OWN = ["install.ts"]; // (the page's own file in fleet/; everything else there is upstream's)
const sha = (b) => createHash("sha256").update(b).digest("hex");
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [relative(fleet, join(d, e.name))]));

const wrong = Object.entries(PINS).filter(([f, [, h]]) => { try { return sha(readFileSync(join(fleet, f))) !== h; } catch { return true; } }).map(([f]) => f);
ok(wrong.length === 0, `M-1: every mirrored file is byte for byte the pinned upstream file (${Object.keys(PINS).length} files at ${UPSTREAM.slice(0, 8)})`, wrong);
const present = walk(fleet).sort(), expected = [...Object.keys(PINS), ...OWN].sort();
ok(JSON.stringify(present) === JSON.stringify(expected), "M-2: fleet/ holds exactly the pinned files and install.ts: nothing added, nothing missing", { extra: present.filter((f) => !expected.includes(f)), missing: expected.filter((f) => !present.includes(f)) });
if (process.env.SAGEBRUSH_AGENT_DIR) {
  const differ = Object.entries(PINS).filter(([f, [up]]) => { const b = execFileSync("git", ["-C", process.env.SAGEBRUSH_AGENT_DIR, "show", `${UPSTREAM}:${up}`], { maxBuffer: 1 << 24 }); return !b.equals(readFileSync(join(fleet, f))); }).map(([f]) => f);
  ok(differ.length === 0, "M-3: every mirrored file equals the upstream commit's own bytes (SAGEBRUSH_AGENT_DIR)", differ);
} else console.log("skip M-3: no SAGEBRUSH_AGENT_DIR (the sha256 pins above stand for it)");
// (the mirror stays pure here as upstream: no Node built-ins, no Buffer or process, no import.meta, and each directory
//  imports only what it may: core/ itself; channel/ itself, the core, and @noble's five modules; client/ itself, the
//  core and the channel. A parser reads the imports, so no string, template, regular expression or comment can hide
//  one; an import() of anything but a plain string, or a module that doesn't parse, is refused, not missed)
const NOBLE = ["@noble/curves/ed25519.js", "@noble/ciphers/aes.js", "@noble/ciphers/chacha.js", "@noble/hashes/sha2.js", "@noble/hashes/hmac.js"];
const MAY_IMPORT = {
  core: (s) => /^\.\/[a-z0-9-]+\.mjs$/.test(s),
  channel: (s) => /^\.\/[a-z0-9-]+\.mjs$/.test(s) || /^\.\.\/core\/[a-z0-9-]+\.mjs$/.test(s) || NOBLE.includes(s),
  client: (s) => /^\.\/[a-z0-9-]+\.mjs$/.test(s) || /^\.\.\/(?:core|channel)\/[a-z0-9-]+\.mjs$/.test(s),
};
/**
 * A module's imports, read by a parser (@babel/parser), so nothing in a string, a template literal, a regular
 * expression or a comment is taken for code or hides it: { specs: every literal module specifier (import ... from,
 * export ... from, a side-effect import, import("x")), unread: the imports it can't name (an import() of anything but
 * a plain string), lazy: each import("x") as { spec, start, end }, strings: every string in it, code: the source with its
 * comments blanked, failed: a parse error }. A module that doesn't parse is impure.
 */
const importsOf = (raw, plugins = []) => {
  let ast;
  try { ast = parseModule(raw, { sourceType: "module", errorRecovery: false, plugins }); } catch (e) { return { specs: [], unread: 0, lazy: [], strings: [], code: raw, failed: String(e.message) }; }
  const specs = [], banned = [], lazy = [], strings = [];
  let unread = 0;
  const walk = (n) => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) { for (const item of n) walk(item); return; }
    if ((n.type === "ImportDeclaration" || n.type === "ExportAllDeclaration" || n.type === "ExportNamedDeclaration") && n.source) specs.push(n.source.value);
    const dynamic = n.type === "ImportExpression" ? n.source : n.type === "CallExpression" && n.callee?.type === "Import" ? n.arguments[0] : undefined;
    if (dynamic !== undefined) { const spec = dynamic?.type === "StringLiteral" ? dynamic.value : dynamic?.type === "TemplateLiteral" && !dynamic.expressions.length ? dynamic.quasis[0].value.cooked : null; if (spec !== null) { specs.push(spec); lazy.push({ spec, start: n.start, end: n.end }); } else unread++; }
    if (n.type === "StringLiteral") strings.push(n.value); else if (n.type === "TemplateElement") strings.push(n.value.cooked ?? n.value.raw);
    // (and by the tree, not the text, so a comment inside them can't split them: import.meta, a call of require)
    if (n.type === "MetaProperty" && n.meta?.name === "import") banned.push("import.meta");
    if (n.type === "CallExpression" && n.callee?.type === "Identifier" && n.callee.name === "require") banned.push("require(");
    for (const [k, v] of Object.entries(n)) if (k !== "loc" && k !== "leadingComments" && k !== "trailingComments" && k !== "innerComments") walk(v);
  };
  walk(ast.program);
  let code = raw;
  for (const c of [...ast.comments].sort((a, b) => b.start - a.start)) code = code.slice(0, c.start) + " ".repeat(c.end - c.start) + code.slice(c.end);
  return { specs, unread, lazy, strings, code, banned };
};
const impureIn = (f, s) => {
  const hits = [], { specs, unread, code, failed, banned = [] } = importsOf(s), may = MAY_IMPORT[f.split("/")[0]];
  for (const w of banned) hits.push(`${f}: ${w}`);
  if (failed) hits.push(`${f}: doesn't parse (${failed})`);
  for (const spec of specs) if (!may(spec)) hits.push(`${f}: import ${spec}`);
  if (unread !== 0) hits.push(`${f}: ${unread} import(s) of something other than a plain string`);
  // (in the code: a comment saying what the module doesn't import is no import)
  for (const w of ["node:", "Buffer", "process.", "import.meta", "require("]) if (code.includes(w)) hits.push(`${f}: ${w}`);
  return hits;
};
const impure = Object.keys(PINS).filter((f) => /^(?:core|channel|client)\//.test(f)).flatMap((f) => impureIn(f, readFileSync(join(fleet, f), "utf8")));
ok(impure.length === 0, "M-4: the mirror is pure (core/ imports only itself; channel/ itself, the core and @noble's five modules; client/ itself, the core and the channel; no node:, Buffer, process, import.meta, require)", impure);
{
  // (its controls: each form a module could hide an import in is read, and judged by its directory)
  const bad = {
    "core/a.mjs": 'import {\n  x,\n  y\n} from\n  "../channel/link.mjs";\n',
    "core/b.mjs": 'export {\n  x } from "@noble/hashes/sha2.js";\n',
    "core/c.mjs": 'const m = await import(\n  "./x.mjs"\n);\nconst n = await import(name);\n',
    "channel/d.mjs": 'import { x } from "@noble/hashes/sha3.js";\n',
    "channel/e.mjs": 'import "../client/web-channel.mjs";\n',
    "channel/f.mjs": 'import /* a comment */ { x } /* another */ from "node:crypto";\n',
    "client/g.mjs": 'import { x25519 } from "@noble/curves/ed25519.js";\n',
    "client/h.mjs": "import { x } from `./x.mjs`;\n",
    "core/i.mjs": "const s = process.env.X;\n",
    "core/n.mjs": 'const s = "a//b"; import x from "node:' + 'fs";\n',
    "core/o.mjs": "const s = `x//y`; import x from \"node:" + "fs\";\n",
    "core/p.mjs": 'const a = "/*"; const m = await import("node:' + 'fs"); const b = "*/";\n',
    "core/q.mjs": "const r = /[\"']/; import x from \"node:" + "fs\";\n",
    "core/t.mjs": "const t = `/* ${1} */`; import x from \"node:" + "fs\";\n",
    "core/u.mjs": "export const u = import /* c */ .meta.url;\n",
    "client/v.mjs": "const fs = require /* c */ (\"fs\");\n",
    "core/w.mjs": 'export const load = () => import("../channel/link.mjs");\n',
    "channel/x.mjs": 'export * from "../client/web-channel.mjs";\n',
    "channel/m.mjs": 'const n = "node:" + "crypto"; // (a string, not a comment)\n',
  };
  const good = {
    "core/j.mjs": 'import {\n  a,\n  b,\n} from "./bytes.mjs"; export { c } from "./canonical.mjs";\n// import x from "node:' + 'fs"\n',
    "channel/k.mjs": 'import { x25519 } from "@noble/curves/ed25519.js";\nimport { refuse } from "../core/bytes.mjs";\nconst u = "ws://h/x";\n',
    "client/l.mjs": 'import { b64 } from "../core/index.mjs";\nimport { streams } from "../channel/streams.mjs";\n',
  };
  const missed = Object.entries(bad).filter(([f, s]) => impureIn(f, s).length === 0).map(([f]) => f);
  const wronglyRefused = Object.entries(good).filter(([f, s]) => impureIn(f, s).length !== 0).map(([f, s]) => impureIn(f, s));
  ok(missed.length === 0 && wronglyRefused.length === 0, `M-4: (its controls) ${Object.keys(bad).length} imports out of bounds are refused (spread over lines, behind comments, a re-export, a dynamic or computed import, another @noble module, a template literal, process, node: in a string, an import after a // or between /* and */ inside strings or templates, or after a quote in a regular expression; import.meta or require( split by a comment; a core/ import() of the channel; an export * from out of bounds), and ${Object.keys(good).length} allowed ones pass`, { missed, wronglyRefused });
}

// ---- the core's page users: the end-to-end crypto (e2e/), and the fleet verifier (fleet-verify.ts, which signs nothing,
// and which nothing reaches yet: N-2). A page module (e2e/*.ts, fleet-verify.ts) reaches it only through
// fleet/install.ts, the one installer. e2e/core/'s pure modules
// (.mjs, like the core itself) may import the core's pure functions directly, but never an installer: not
// core/index.mjs, not webcrypto.mjs, and no useCrypto or useSchemas, so nothing there can install or swap a backend.
// A tree under its own licence (a directory holding its own LICENSE.md, below web/) is outside this scan: its users of
// the core are held to the same rule by that tree's own tests, under its licence.
// (any other web/ module, fleet/ itself and the tests aside, that imports fleet/install or fleet/core fails this row)
const web = join(here, "..");
// (every module a page build can take: TypeScript and JavaScript in each form, React's included)
const MODULE = /\.(?:[cm]?[jt]sx?)$/;
const e2e = join(here, "e2e");
const e2eCore = join(e2e, "core");
const INSTALLERS = /\b(?:useCrypto|useSchemas|webCrypto)\b/;
// (every quoted mention of fleet/core in the file must be one of its allowed imports: a static, named import at a
//  statement's start, of a pure core module. Anything else that names the core, a side-effect import, a dynamic
//  import(), an export ... from, a namespace or default import, even a string, is unaccounted for and refused)
const coreImportOk = (t, up = "\\.\\./\\.\\./") => {
  const refs = [...t.matchAll(/["'`][^"'`\n]*fleet\/core[^"'`\n]*["'`]/g)].length;
  const named = [...t.matchAll(/(?:^|\n)[ \t]*import[ \t]*(\{[^}]*\})[ \t]*from[ \t]*["']([^"'\n]+)["']/g)].filter((m) => /fleet\/core/.test(m[2]));
  return named.length === refs && named.every((m) => new RegExp(`^${up}fleet/core/[a-z0-9-]+\\.mjs$`).test(m[2])
    && !/\/(?:index|webcrypto)\.mjs$/.test(m[2]) && !INSTALLERS.test(m[1]));
};
/** A directory the module scans below never enter: dependencies, build caches, and web/site/public/, the site's built
 *  output (git-ignored; web-runner builds it before the tests run, and its bundles inline the very modules scanned). */
// (generated output: web/dist and its dist-* siblings, the test build's web/dist-hooks among them)
const skipDir = (webDir, p, name) => ["node_modules", ".cache"].includes(name) || /^dist(-[\w-]+)?$/.test(name) || relative(webDir, p) === join("site", "public");
/** The page modules under `webDir` (a web/ tree) that reach the fleet core other than N-1 allows. */
const coreUsers = (webDir) => {
  const fleetDir = join(webDir, "workspace", "fleet"), e2eDir = join(webDir, "workspace", "e2e"), coreDir = join(e2eDir, "core");
  const out = [];
  const scan = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name);
    if (e.isDirectory()) { if (!skipDir(webDir, p, e.name) && p !== fleetDir && !existsSync(join(p, "LICENSE.md"))) scan(p); continue; }
    if (!MODULE.test(e.name) || /^test-/.test(e.name)) continue;
    const t = readFileSync(p, "utf8");
    const inCore = p.startsWith(coreDir + "/") && p.endsWith(".mjs");
    const verifier = relative(webDir, p) === join("workspace", "fleet-verify.ts");
    const channel = relative(webDir, p) === join("workspace", "fleet-channel.ts");
    // (this browser's device key and its fleet genesis, createFleet: through fleet/install.ts only, reviewed with it)
    const device = relative(webDir, p) === join("workspace", "fleet-device.ts");
    // (the site's one recovery derivation, shared by both cores: pure, by named imports of the core's pure functions)
    const siteRecovery = relative(webDir, p) === join("workspace", "site-recovery.mjs");
    if ((/fleet\/core/.test(t) && !((inCore && coreImportOk(t)) || (siteRecovery && coreImportOk(t, "\\./")))) || (/fleet\/install/.test(t) && !p.startsWith(e2eDir + "/") && !verifier && !channel && !device)) out.push(relative(webDir, p));
  } };
  scan(webDir);
  return out;
};
const users = coreUsers(web);
ok(users.length === 0, "N-1: only e2e/, the verifier (fleet-verify.ts), the host channel (fleet-channel.ts), the device key's createFleet (fleet-device.ts) and the site recovery derivation (site-recovery.mjs) use the fleet core (trees under their own licence aside): page modules through fleet/install.ts, e2e/core/'s and site-recovery.mjs's pure modules by named imports of the core's pure functions, never an installer", users);
// (and only the fleet pages reach the verifier: /agents/fleet/'s page.ts, read only, reviewed with it. Any other page
//  module naming it is reported. The scan covers fleet/ too, its own installer included: only the byte-pinned mirror
//  files, PINS, are left out)
/** The modules under `webDir` (a web/ tree) that name the verifier, other than the verifier itself. */
const verifierUsersIn = (webDir) => {
  const fleetDir = join(webDir, "workspace", "fleet");
  const out = [];
  const scan = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name);
    if (e.isDirectory()) { if (!skipDir(webDir, p, e.name)) scan(p); continue; }
    if (!MODULE.test(e.name) || /^test-/.test(e.name)) continue;
    if (p.startsWith(fleetDir + "/") && Object.hasOwn(PINS, relative(fleetDir, p))) continue;
    if (/fleet-verify/.test(readFileSync(p, "utf8")) && relative(webDir, p) !== join("workspace", "fleet-verify.ts")) out.push(relative(webDir, p));
  } };
  scan(webDir);
  return out;
};
const verifierUsers = verifierUsersIn(web);
ok(JSON.stringify([...verifierUsers].sort()) === JSON.stringify([join("agents", "fleet", "host-session.ts"), join("agents", "fleet", "page.ts")]), "N-2: only the fleet pages (agents/fleet/page.ts, and host-session.ts: one host's channel for the notebook, Dec 12 path) name the verifier; no other page module does", verifierUsers);
{
  // (its control, on real files: the page's own installer importing the verifier is reported, while a pinned mirror
  //  file is left out of the scan)
  const root = mkdtempSync(join(tmpdir(), "sb-n2-"));
  mkdirSync(join(root, "workspace", "fleet", "core"), { recursive: true });
  writeFileSync(join(root, "workspace", "fleet", "install.ts"), 'export const x = 1;\nimport "../fleet-verify";\n');
  writeFileSync(join(root, "workspace", "fleet", "core", "index.mjs"), '// fleet-verify (a pinned path: not scanned)\n');
  writeFileSync(join(root, "workspace", "fleet-verify.ts"), 'export const v = 1;\n');
  const found = verifierUsersIn(root);
  rmSync(root, { recursive: true, force: true });
  ok(JSON.stringify(found) === JSON.stringify([join("workspace", "fleet", "install.ts")]), "N-2: (its control) fleet/install.ts importing the verifier is reported; a pinned mirror path isn't scanned", found);
}
{
  // (N-1's entry for the host channel is its exact path: the same file anywhere else that imports fleet/install is reported)
  const root = mkdtempSync(join(tmpdir(), "sb-n1c-"));
  mkdirSync(join(root, "workspace", "x"), { recursive: true });
  for (const f of ["workspace/fleet-channel.ts", "workspace/x/fleet-channel.ts", "workspace/x/probe.tsx", "workspace/x/probe.jsx"]) writeFileSync(join(root, f), 'import { fleetCore } from "./fleet/install";\n');
  const found = coreUsers(root).sort();
  rmSync(root, { recursive: true, force: true });
  ok(JSON.stringify(found) === JSON.stringify([join("workspace", "x", "fleet-channel.ts"), join("workspace", "x", "probe.jsx"), join("workspace", "x", "probe.tsx")]), "N-1: (its control) workspace/fleet-channel.ts may import fleet/install; a fleet-channel.ts anywhere else, or a React module (.tsx, .jsx), is reported", found);
}
// ---- the host channel (fleet/channel/, fleet/client/: @noble's Noise and the browser channel): one module names them
// (and a paired host's link, HOST_LINK below, the Noise core alone), fleet-channel.ts, which reaches the core only through fleet/install.ts (N-1) and never names fleet/core itself; and the
// pages that load it are listed here exactly (none yet: the dev page, its first, comes in its own pull request). Any
// other module naming the channel, fleet/install.ts included, is reported; only the byte-pinned mirror is left out.
/** { namers: modules naming fleet/channel or fleet/client, core: whether fleet-channel.ts names fleet/core, users } of `webDir`. */
const channelUsersIn = (webDir) => {
  const fleetDir = join(webDir, "workspace", "fleet"), own = join("workspace", "fleet-channel.ts");
  const namers = [], users = [], noble = [];
  const scan = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name);
    if (e.isDirectory()) { if (!skipDir(webDir, p, e.name)) scan(p); continue; }
    if (!(MODULE.test(e.name) || e.name.endsWith(".html")) || /^test-/.test(e.name)) continue;
    if (p.startsWith(fleetDir + "/") && Object.hasOwn(PINS, relative(fleetDir, p))) continue;
    const t = readFileSync(p, "utf8");
    // (the two directories by path, and from inside fleet/, its installer, by ./channel/ or ./client/ as well)
    if (/fleet\/(?:channel|client)\//.test(t) || (p.startsWith(fleetDir + "/") && /\.\/(?:channel|client)\//.test(t))) namers.push(relative(webDir, p));
    if (/fleet-channel\b/.test(t) && relative(webDir, p) !== own) users.push(relative(webDir, p));
    if (/@noble\//.test(t)) noble.push(relative(webDir, p));
  } };
  scan(webDir);
  for (const l of [namers, users, noble]) l.sort();
  const core = existsSync(join(webDir, own)) && /fleet\/core/.test(readFileSync(join(webDir, own), "utf8"));
  return { namers, core, users, noble };
};
// (a paired host's link, hostlink/host-client.ts: its own channel (host/src/link/channel.mjs) over the same reviewed Noise
//  core, with neither the fleet's session records nor its browser channel. It may name exactly the two modules of that
//  core, each by a dynamic import(), so they run only when a host is connected; the Agents page is one script, which
//  holds them, @noble's with them)
const HOST_LINK = join("workspace", "hostlink", "host-client.ts"), HOST_LINK_MODULES = ["crypto-noble.mjs", "noise-core.mjs"];
const hostLinkOk = (t) => {
  const { lazy, strings, unread, failed } = importsOf(t, ["typescript"]), named = (x) => /fleet\/(?:channel|client)\b/.test(x);
  const loads = lazy.map((x) => x.spec).filter(named).sort();
  return !failed && !unread && JSON.stringify(loads) === JSON.stringify(HOST_LINK_MODULES.map((m) => `../fleet/channel/${m}`)) && strings.filter(named).length === loads.length;
};
const CHANNEL_USERS = [join("agents", "fleet", "host-session.ts")]; // (the pages that load fleet-channel.ts, each reviewed with it: the notebook's host channel, Dec 12 path)
{
  const r = channelUsersIn(web);
  ok(JSON.stringify(r.namers) === JSON.stringify([join("workspace", "fleet-channel.ts"), HOST_LINK]) && !r.core, "N-3: only fleet-channel.ts names fleet/channel or fleet/client (and a paired host's link, below), and it never names fleet/core (the core only through fleet/install.ts)", r);
  ok(hostLinkOk(readFileSync(join(web, HOST_LINK), "utf8")), "N-3: a paired host's link names only the Noise core's two modules, each by a dynamic import()");
  const link = 'const [a, b] = await Promise.all([import("../fleet/channel/noise-core.mjs"), import("../fleet/channel/crypto-noble.mjs")]);\n';
  const refused = {
    "a static import": 'import { makeNoise } from "../fleet/channel/noise-core.mjs";\nconst b = import("../fleet/channel/crypto-noble.mjs");\n',
    "both, and a static one": link + 'import { nobleCrypto } from "../fleet/channel/crypto-noble.mjs";\n',
    "another of its modules": link + 'const c = await import("../fleet/channel/streams.mjs");\n',
    "the browser channel": link + 'const c = await import("../fleet/client/web-channel.mjs");\n',
    "a re-export": link + 'export * from "../fleet/channel/frames.mjs";\n',
    "a path in a string": link + 'const p = "../fleet/channel/" + name;\n',
    "a computed import()": link + 'const c = await import(name);\n',
  };
  // (the same imports, written otherwise)
  const same = {
    "other quotes": link.replaceAll('"', "'"), "template strings": link.replaceAll('"', "`"),
    "other spacing, no semicolon": link.replace("all([", "all( [\n").replaceAll("import(", "import (/* c */ ").replace(";", ""),
    "a type, and a comment naming another module": link + 'type T = { a: string }; // import("../fleet/channel/streams.mjs")\n',
  };
  const kept = Object.keys(same).filter((k) => !hostLinkOk(same[k]));
  const through = Object.keys(refused).filter((k) => hostLinkOk(refused[k]));
  ok(hostLinkOk(link) && through.length === 0 && kept.length === 0, "N-3: (its controls) a static import, another module of the channel, the browser channel, a re-export, a path in a string or a computed import() there is refused; the same two imports in other quotes, spacing or beside a comment aren't", { through, kept });
  // (and when they run: the module loaded in a page, with those three stood in for by ones that say so as they're
  //  evaluated. None runs by loading it, nor in the minute after, by the page's own clock run ahead; only by connecting)
  const N3 = await browser();
  const runs = async (source) => {
    const standIn = { name: "n3", setup(b) {
      b.onResolve({ filter: /noise-core\.mjs$|crypto-noble\.mjs$|link\/channel\.mjs$/ }, (x) => ({ path: x.path.split("/").at(-1), namespace: "n3" }));
      b.onLoad({ filter: /.*/, namespace: "n3" }, (x) => ({ loader: "js", contents: `(globalThis.__n3ran ??= []).push(${JSON.stringify(x.path)});\nexport const makeNoise = () => ({}), nobleCrypto = {}, initiate = () => { throw new Error("n3: connecting"); };` }));
      b.onLoad({ filter: /hostlink\/host-client\.ts$/ }, () => ({ loader: "ts", contents: source }));
    } };
    const b = await Bun.build({ entrypoints: [join(web, HOST_LINK)], target: "browser", format: "esm", plugins: [standIn] });
    if (!b.success) return { error: b.logs.map(String) };
    const js = await b.outputs[0].text();
    const s = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (q) => (new URL(q.url).pathname === "/m.js" ? new Response(js, { headers: { "content-type": "text/javascript" } }) : new Response('<!doctype html><script type="module">import * as m from "/m.js"; window.m = m;</script>', { headers: { "content-type": "text/html" } })) });
    try {
      const P = await N3.tab();
      await P.send("Page.navigate", { url: `http://127.0.0.1:${s.port}/` });
      await P.until("!!window.m", 10_000);
      const ahead = new Promise((done) => N3.handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Emulation.virtualTimeBudgetExpired") done(); }));
      await P.send("Emulation.setVirtualTimePolicy", { policy: "advance", budget: 60_000 });
      await ahead;
      const loading = await P.ev("[...(window.__n3ran ?? [])].sort()");
      await P.send("Emulation.setVirtualTimePolicy", { policy: "advance", budget: 60_000 });
      const why = await P.ev(`m.connectHost({ host: "h", key: m.b64u(new Uint8Array(32)), way: { port: 1 } }, { device: { noiseKey: async () => ({}) } }).then(() => null, (e) => e.message)`);
      return { loading, connecting: await P.ev("[...(window.__n3ran ?? [])].sort()"), why };
    } finally { s.stop(true); }
  };
  try {
    const source = readFileSync(join(web, HOST_LINK), "utf8"), ALL = JSON.stringify(["channel.mjs", ...HOST_LINK_MODULES]);
    const lazily = (x) => x.loading?.length === 0 && JSON.stringify(x.connecting) === ALL && x.why === "n3: connecting";
    const now = await runs(source);
    ok(lazily(now), "N-3: loading a paired host's link runs none of the Noise modules, nor does a minute in the page; connecting runs them", now);
    // (its controls: the link's own import()s, wherever they stand, each moved into a function; that alone changes nothing,
    //  and calling them without a connection is reported, though it still names the modules as it may)
    const { lazy } = importsOf(source, ["typescript"]);
    let moved = source;
    for (const [i, x] of [...lazy.entries()].reverse()) moved = moved.slice(0, x.start) + `load${i}()` + moved.slice(x.end);
    moved += `\n${lazy.map((x, i) => `function load${i}() { return import(${JSON.stringify(x.spec)}); }`).join("\n")}\nfunction loadAll() { ${lazy.map((_, i) => `void load${i}();`).join(" ")} }\n`;
    const alone = await runs(moved);
    ok(hostLinkOk(moved) && lazily(alone), "N-3: (its control) the same imports in functions of their own, called by connecting: as before", alone);
    for (const [how, more] of [["as the module loads", "loadAll();"], ["in a browser only", 'if (typeof window !== "undefined") loadAll();'], ["by a timer", "setTimeout(loadAll, 150);"], ["by a slower one", "setTimeout(loadAll, 30_000);"]]) {
      const early = await runs(moved + more + "\n");
      ok(hostLinkOk(moved + more) && JSON.stringify(early.loading) === ALL, `N-3: (its control) begun ${how}: reported`, early);
    }
  } finally { await N3.close(); }
  ok(r.noble.length === 0, "N-3: no web module names @noble (only the pinned channel/crypto-noble.mjs imports it, so @noble is only in the scripts of the modules above)", r.noble);
  ok(JSON.stringify(r.users) === JSON.stringify(CHANNEL_USERS), `N-3: the pages that load fleet-channel.ts are exactly the listed ones (${CHANNEL_USERS.length ? CHANNEL_USERS.join(", ") : "none yet"})`, r.users);
}
{
  // (the site's built output is never scanned by N-1, N-2 or N-3: a bundle under site/public/ that inlines the core, the
  //  verifier and the channel is left out; the same file anywhere else in the tree is reported by each)
  const root = mkdtempSync(join(tmpdir(), "sb-n123-built-"));
  const bundle = 'import { fleetCore } from "./fleet/install";\nimport "../workspace/fleet-verify";\nimport "../workspace/fleet/client/web-channel.mjs";\nimport "../workspace/fleet-channel";\n';
  mkdirSync(join(root, "site", "public", "agents", "fleet"), { recursive: true });
  mkdirSync(join(root, "workspace"), { recursive: true });
  mkdirSync(join(root, "site", "other"), { recursive: true });
  writeFileSync(join(root, "site", "public", "agents", "fleet", "fleet.js"), bundle);
  writeFileSync(join(root, "site", "public", "sagebrush-app.js"), bundle);
  const built = [coreUsers(root), verifierUsersIn(root), channelUsersIn(root)];
  writeFileSync(join(root, "site", "other", "fleet.js"), bundle);
  const other = [coreUsers(root), verifierUsersIn(root), channelUsersIn(root)];
  rmSync(root, { recursive: true, force: true });
  const elsewhere = join("site", "other", "fleet.js");
  ok(built[0].length === 0 && built[1].length === 0 && built[2].namers.length === 0 && built[2].users.length === 0, "N-1, N-2, N-3: (their control) a built bundle under site/public/ isn't scanned", built);
  ok(other[0].includes(elsewhere) && other[1].includes(elsewhere) && other[2].namers.includes(elsewhere) && other[2].users.includes(elsewhere), "N-1, N-2, N-3: (their control) the same bundle anywhere else is reported by each", other);
}
{
  // (its controls, on real files: a second module naming the channel, fleet-channel.ts naming fleet/core, a page
  //  loading fleet-channel.ts unlisted, and fleet/install.ts naming the channel are each reported; a pinned mirror file
  //  naming the channel isn't scanned)
  const plant = (files) => {
    const root = mkdtempSync(join(tmpdir(), "sb-n3-"));
    mkdirSync(join(root, "workspace", "fleet", "client"), { recursive: true });
    mkdirSync(join(root, "agents"), { recursive: true });
    const base = {
      "workspace/fleet-channel.ts": 'import { fleetCore } from "./fleet/install";\nimport { openWebChannel } from "./fleet/client/web-channel.mjs";\n',
      "workspace/fleet/install.ts": 'import * as core from "./core/index.mjs";\n',
      "workspace/fleet/client/web-channel.mjs": 'import { makeNoise } from "../channel/noise-core.mjs";\n',
    };
    for (const [f, t] of Object.entries({ ...base, ...files })) writeFileSync(join(root, f), t);
    const r = channelUsersIn(root);
    rmSync(root, { recursive: true, force: true });
    return r;
  };
  const clean = plant({});
  const second = plant({ "agents/page.ts": 'const m = await import("../workspace/fleet/client/web-channel.mjs");\n' });
  const viaCore = plant({ "workspace/fleet-channel.ts": 'import { fleetCore } from "./fleet/install";\nimport { b64 } from "./fleet/core/bytes.mjs";\nimport "./fleet/client/web-channel.mjs";\n' });
  const unlisted = plant({ "agents/page.ts": 'const m = await import("../workspace/fleet-channel");\n' });
  const nobleUser = plant({ "agents/page.ts": 'import { x25519 } from "@noble/curves/ed25519.js";\n' });
  // (and a React module, each of its forms: .tsx, .jsx, .cts, .cjs)
  const react = ["tsx", "jsx", "cts", "cjs"].map((x) => [x, plant({ [`agents/probe.${x}`]: 'import { openWebChannel } from "../workspace/fleet/client/web-channel.mjs";\nimport { x25519 } from "@noble/curves/ed25519.js";\nconst m = () => import("../workspace/fleet-channel");\n' })]);
  const installer = plant({ "workspace/fleet/install.ts": 'import * as core from "./core/index.mjs";\nexport const ch = () => import("./channel/streams.mjs");\n' });
  ok(JSON.stringify(clean) === JSON.stringify({ namers: ["workspace/fleet-channel.ts"], core: false, users: [], noble: [] })
    && JSON.stringify(nobleUser.noble) === JSON.stringify(["agents/page.ts"])
    && react.every(([x, r]) => r.namers.includes(`agents/probe.${x}`) && JSON.stringify(r.noble) === JSON.stringify([`agents/probe.${x}`]) && JSON.stringify(r.users) === JSON.stringify([`agents/probe.${x}`]))
    && JSON.stringify(second.namers) === JSON.stringify(["agents/page.ts", "workspace/fleet-channel.ts"])
    && viaCore.core === true
    && JSON.stringify(unlisted.users) === JSON.stringify(["agents/page.ts"])
    && JSON.stringify(installer.namers) === JSON.stringify(["workspace/fleet-channel.ts", "workspace/fleet/install.ts"]),
  "N-3: (its controls, on real files) a second module naming the channel, fleet-channel.ts naming fleet/core, an unlisted page loading fleet-channel.ts, a page naming @noble, a React module (.tsx, .jsx, .cts, .cjs) doing all three, and fleet/install.ts naming the channel are each reported; the pinned mirror isn't scanned", { clean, second, viaCore, unlisted, nobleUser, react, installer });
}

// (the rule's own controls: what it lets through and what it refuses)
ok(coreImportOk('import { canonText } from "../../fleet/core/canonical.mjs";') && coreImportOk('import { crypto } from "../../fleet/core/crypto.mjs";')
  && !coreImportOk('import { useCrypto } from "../../fleet/core/crypto.mjs";') && !coreImportOk('import { webCrypto } from "../../fleet/core/webcrypto.mjs";')
  && !coreImportOk('import { canonText } from "../../fleet/core/index.mjs";') && !coreImportOk('import * as core from "../../fleet/core/bytes.mjs";')
  && !coreImportOk('import { useSchemas } from "../../fleet/core/schemas.mjs";') && !coreImportOk('import { x } from "../fleet/core/bytes.mjs";')
  && !coreImportOk('import "../../fleet/core/index.mjs";') && !coreImportOk('const m = await import("../../fleet/core/webcrypto.mjs");')
  && !coreImportOk('export { useCrypto } from "../../fleet/core/crypto.mjs";') && !coreImportOk('export * from "../../fleet/core/bytes.mjs";')
  && !coreImportOk('import core from "../../fleet/core/bytes.mjs";') && !coreImportOk('const p = "../../fleet/core/webcrypto.mjs";')
  && !coreImportOk('import { canonText } from "../../fleet/core/canonical.mjs";\nimport "../../fleet/core/webcrypto.mjs";')
  && coreImportOk('import { canonText } from "../../fleet/core/canonical.mjs";\nimport { b64, enc } from "../../fleet/core/bytes.mjs";'),
  "N-1: (its controls) named pure imports pass; an installer, the index, a namespace or default import, another path, a side-effect import, a dynamic import(), an export ... from, or any other mention of the core is refused");
{
  // (and on real files: each form planted as a module of e2e/core in a scratch web/ tree is reported by the scan)
  const forms = {
    "side-effect import": 'import "../../fleet/core/webcrypto.mjs";\n',
    "dynamic import": 'export const load = async () => await import("../../fleet/core/index.mjs");\n',
    "re-export": 'export { useCrypto } from "../../fleet/core/crypto.mjs";\n',
    "default and namespace import": 'import core, * as ns from "../../fleet/core/webcrypto.mjs";\nexport { core, ns };\n',
    "an installer by name": 'import { useCrypto } from "../../fleet/core/crypto.mjs";\nexport { useCrypto };\n',
  };
  const planted = {};
  for (const [name, body] of Object.entries(forms)) {
    const root = mkdtempSync(join(tmpdir(), "sb-n1-"));
    mkdirSync(join(root, "workspace", "e2e", "core"), { recursive: true });
    writeFileSync(join(root, "workspace", "e2e", "core", "bad.mjs"), 'import { canonText } from "../../fleet/core/canonical.mjs";\n' + body);
    writeFileSync(join(root, "workspace", "e2e", "core", "good.mjs"), 'import { canonText } from "../../fleet/core/canonical.mjs";\nexport { canonText };\n');
    planted[name] = coreUsers(root);
    rmSync(root, { recursive: true, force: true });
  }
  const wrong = Object.entries(planted).filter(([, u]) => JSON.stringify(u) !== JSON.stringify(["workspace/e2e/core/bad.mjs"]));
  ok(wrong.length === 0, `N-1: (on real files) each of ${Object.keys(forms).length} forbidden forms in an e2e/core module fails the scan, and its allowed sibling doesn't`, wrong);
}

// ---- the agent's fixture cases, in Chromium, through fleetCore()
const dir = mkdtempSync(join(tmpdir(), "sb-fleet-core-"));
const entry = join(dir, "entry.ts");
writeFileSync(entry, [
  `export { fleetCore } from ${JSON.stringify(join(fleet, "install.ts"))};`,
  `export * as raw from ${JSON.stringify(join(fleet, "core/index.mjs"))};`,
  `export { checkFixtures, checkHpkeVector, checkHpkeFixtures } from ${JSON.stringify(join(fleet, "fleet-fixture-cases.mjs"))};`,
].join("\n"));
const built = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm" });
rmSync(dir, { recursive: true, force: true });
if (!built.success) throw new Error("the fleet core didn't build: " + built.logs.join("\n"));
const js = await built.outputs[0].text();
const fixtures = readFileSync(join(fleet, "fleet-fixtures.json"));
const hpkeVector = readFileSync(join(fleet, "hpke-x25519-sha256-aes256gcm.json")), hpkeFixtures = readFileSync(join(fleet, "fleet-hpke-fixtures.json"));
const schemaText = readFileSync(join(fleet, "fleet.schema.json"), "utf8"), reasonsText = readFileSync(join(fleet, "reasons.json"), "utf8");
const html = `<!doctype html><script type="module">import * as m from "/fc.js"; window.fc = m; window.F = await (await fetch("/fixtures.json")).json(); window.HV = (await (await fetch("/hpke-vector.json")).json()).vector; window.HF = await (await fetch("/hpke-fixtures.json")).json(); window.ready = true;</script>`;
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (r) => {
  const p = new URL(r.url).pathname;
  if (p === "/fc.js") return new Response(js, { headers: { "content-type": "text/javascript" } });
  if (p === "/fixtures.json") return new Response(fixtures, { headers: { "content-type": "application/json" } });
  if (p === "/hpke-vector.json") return new Response(hpkeVector, { headers: { "content-type": "application/json" } });
  if (p === "/hpke-fixtures.json") return new Response(hpkeFixtures, { headers: { "content-type": "application/json" } });
  return new Response(html, { headers: { "content-type": "text/html" } });
} });
const site = `http://127.0.0.1:${server.port}`;
const B = await browser();
const settle = async (P, before) => { for (const t = Date.now(); P.loads === before && Date.now() - t < 10000; ) await new Promise((r) => setTimeout(r, 50)); await P.until(`window.ready === true`, 10000); };
const page = async () => { const P = await B.tab(); const n = P.loads; await P.send("Page.navigate", { url: site + "/" }); await settle(P, n); return P; };
const err = (P, expr) => P.ev(`(async () => { try { await (${expr}); return null; } catch (e) { return String(e?.message ?? e); } })()`);
// (the count is pinned so a group of cases that stopped running shows up, not only a case that fails)
const CASES = 762, HPKE_VECTOR = 260, HPKE_CASES = 34;
try {
  {
    const P = await page();
    const r = await P.ev(`fc.checkFixtures(fc.fleetCore(), F).then((r) => ({ n: r.n, bad: r.bad }))`);
    ok(r.n === CASES && r.bad.length === 0, `C-1: all ${CASES} of the agent's fixture cases agree in Chromium (canonical, base64url, ids, ed25519, chain, service keys, lease keys, envelopes, grants, grant acks, host ops, approvals, transfers, leases, fence acks, fleet fingerprints, agent messages, agent replies, browser sessions, host messages, fleet heads, host candidates, bindings, broker rights, model bounds, repo bindings, repo keys and offers)`, r);
    // (the small-order forgery: R = identity and S = 0 under a small-order key. Chromium's own verify may accept it;
    //  the core refuses it before WebCrypto is asked. The platform's answer is printed, not asserted: it may change)
    const so = await P.ev(`(async () => { const c = F.ed25519.find((c) => /small-order/.test(c.name)); const core = fc.fleetCore(); const k = core.unb64(c.public, 32), m = core.unb64(c.msg_b64), s = core.unb64(c.sig, 64);
      let platform; try { const key = await crypto.subtle.importKey("raw", k, { name: "Ed25519" }, false, ["verify"]); platform = await crypto.subtle.verify({ name: "Ed25519" }, key, s, m); } catch (e) { platform = e.name; }
      return { name: c.name, expect: c.expect, core: await core.verifyStrict(k, m, s), platform }; })()`);
    ok(so.expect === false && so.core === false, `C-2: the small-order forgery is refused by the core (this Chromium's own verify says ${JSON.stringify(so.platform)})`, so);
  }
  {
    const P = await page();
    ok((await P.ev(`fc.fleetCore() === fc.fleetCore()`)) === true, "C-3: fleetCore() installs once and gives the same core again");
    ok(/already installed/.test(await err(P, `fc.raw.useCrypto(fc.raw.webCrypto())`) ?? ""), "C-3: another crypto backend afterwards is refused (nothing loaded later swaps the checks)");
    ok(/already installed/.test(await err(P, `fc.raw.useSchemas(() => ({}))`) ?? ""), "C-3: another schema loader afterwards is refused");
    const r = await P.ev(`fc.checkFixtures(fc.fleetCore(), F).then((r) => r.bad.length)`);
    ok(r === 0, "C-3: and the cases still agree after those attempts", r);
    ok((await P.ev(`Object.isFrozen(fc.fleetCore().fleetSchema()) && Object.isFrozen(fc.fleetCore().fleetSchema().$defs)`)) === true, "C-4: the installed schema is deep-frozen");
  }
  {
    // (schemas of another revision, before any install: each refused, and nothing installed by the attempts)
    const P = await page();
    const real = `JSON.parse(${JSON.stringify(schemaText)})`;
    const r1 = await err(P, `fc.raw.useSchemas((n) => n === "reasons.json" ? { freeze: "0".repeat(64), reasons: [] } : ${real})`);
    ok(/reasons\.json isn't the frozen revision/.test(r1 ?? ""), "C-5: reasons.json of another revision is refused", r1);
    const r2 = await err(P, `fc.raw.useSchemas((n) => n === "reasons.json" ? JSON.parse(${JSON.stringify(reasonsText)}) : { ...${real}, $comment: "Frozen design: r2.2" })`);
    ok(/fleet\.schema\.json isn't the frozen revision/.test(r2 ?? ""), "C-5: fleet.schema.json of another revision is refused", r2);
    ok(/no fleet schemas/.test(await err(P, `fc.raw.fleetSchema()`) ?? ""), "C-5: and nothing was installed by the refused attempts");
  }
  {
    // (HPKE, through the page's one installed core: RFC 9180's known-answer vector for the one suite, every
    //  encryption sealed and opened in sequence, and every case of the agent's sealed-package and capability vectors)
    const P = await page();
    const v = await P.ev(`fc.checkHpkeVector(fc.fleetCore(), HV).then((r) => ({ n: r.n, bad: r.bad }))`);
    ok(v.n === HPKE_VECTOR && v.bad.length === 0, `C-6: RFC 9180's vector for DHKEM(X25519, HKDF-SHA256), HKDF-SHA256, AES-256-GCM agrees in Chromium (${HPKE_VECTOR - 3} encryptions and 3 exports, both key pairs, enc)`, v);
    const f = await P.ev(`fc.checkHpkeFixtures(fc.fleetCore(), HF).then((r) => ({ n: r.n, bad: r.bad }))`);
    ok(f.n === HPKE_CASES && f.bad.length === 0, `C-6: all ${HPKE_CASES} of the agent's HPKE cases agree in Chromium (key ids, sealed packages, capability mints)`, f);
    // (no Claude login is ever sealed or opened here: the agent's own case for a claude-setup-token package must be among
    //  them, expecting a refusal, and C-6 has just seen the core refuse it)
    const claude = JSON.parse(hpkeFixtures.toString("utf8")).packages.filter((c) => /claude-setup-token/.test(c.name));
    ok(claude.length === 1 && claude[0].expect === "bad_form" && !f.bad.some((b) => b.name === claude[0].name), "C-9: a claude-setup-token package is refused (bad_form): the core takes no Claude purpose", claude);
    // (and the schema the page installs names no Claude provider where a subscription or a sealed package is described)
    const prov = await P.ev(`(() => { const d = fc.fleetCore().fleetSchema().$defs; return ["subscription", "sealed-package", "package_plaintext"].map((n) => JSON.stringify(d[n]?.properties?.provider?.enum ?? null)); })()`);
    ok(prov.every((e) => e === '["codex"]'), "C-10: the installed schema allows only codex as a subscription, sealed-package and package provider (no Claude subscription)", prov);
  }
  {
    // (a page with no WebCrypto, as an insecure origin: fleetCore() throws; it never falls back to anything)
    const P = await page();
    const e = await err(P, `(Object.defineProperty(globalThis, "crypto", { value: {}, configurable: true }), fc.fleetCore())`);
    ok(/no WebCrypto here/.test(e ?? ""), "C-7: without WebCrypto, fleetCore() throws (no fallback)", e);
  }
} catch (e) {
  ok(false, "the test ran to its end: " + (e?.stack ?? e));
} finally {
  await B.close();
  server.stop(true);
}
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
