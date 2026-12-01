// ci: checks.3 order=16
// The census of SignerGate's bindings (signer-session-gate-d1.md §7 G1): the site's SignerGate entrypoint grants
// nothing by itself, but a call to it is how the signer origin reaches the site, so in this repository exactly one
// configuration binds it, web/cloud/keys/cloudflare.config.ts, as the keys Worker's SITE service binding. Every
// tracked file is read: one that names SignerGate as a binding's target (an exportName or entrypoint, in a config's
// TypeScript, a wrangler file's TOML or JSON, or anything else), or a Cloudflare config or wrangler file that names
// SignerGate at all, other than that one, fails here, named. The tests' own Miniflare harnesses (web/**/test-*.mjs, and
// the share harness they import) bind it to test it and are listed by path, so a new one is a reviewed change here too.
//
// And, read with TypeScript's parser (the pinned typescript-api), every Cloudflare config (cloudflare.config.*) and every
// file one imports, transitively (but a Worker entry imported `with { type: "cf-worker" }`, which is code, not config):
//   - every bindings.worker(...) call's argument is an object literal, with no spread, whose exportName is a string
//     literal AT THE CALL SITE: an identifier, a template, an expression or a missing exportName fails, so no constant
//     in a helper can carry the name past this check;
//   - `bindings` is cf/config's, imported by that name, never aliased, renamed, reassigned or indexed, and no other
//     .worker(...) call than bindings' and exports' exists;
//   - only web/cloud/keys/cloudflare.config.ts has a string naming SignerGate, in exactly one bindings.worker call.
// And a SignerContext is made in one place, web/cloud/keys/signer-gate.ts (SignerGate's fetch): over every tracked
// source under web/, outside that file and tests (the test-only rule: a file whose name starts with test-, which no
// Cloudflare config builds), no object literal has a `signer` property set to true (true, !0 or any !-expression, with
// any `as` or parentheses around it; under any spelling of the key: signer, "signer", ["signer"]) or has both a
// `signer` and an `origin` property (SignerContext's shape, whatever the values), and nothing is cast or asserted to
// SignerContext (as, satisfies, <SignerContext>). (The fleet's and sync's signed objects have a `signer`, a key or
// device id, never true and never beside an origin.)
// And the census itself, on fixtures: every way around it found so far is a row that must fail.
//
//   node scripts/test-signer-gate-census.mjs
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript-api";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SELF = "scripts/test-signer-gate-census.mjs";
/** The one configuration that may bind SignerGate, and the binding it must have, exactly. */
const BINDER = "web/cloud/keys/cloudflare.config.ts";
const BINDING = 'SITE: bindings.worker({ worker: dev ? "sagebrush-site-dev" : "sagebrush-site", exportName: "SignerGate" }),';
/** The test harnesses that bind it in Miniflare, to test it (never deployed). */
const TEST_BINDERS = ["web/cloud/share/signer-harness.mjs", "web/cloud/keys/test-keys.mjs"];
// (SignerGate as a binding's target, however the key is written: exportName or entrypoint, quoted or not, : or =)
const TARGET = /["']?(?:exportName|export_name|entrypoint)["']?\s*[:=]\s*["'`]SignerGate["'`]/;
const CONFIG = /(^|\/)(cloudflare\.config\.[cm]?[jt]s|wrangler\.(toml|json|jsonc))$/;

let failures = 0, count = 0;
const ok = (cond, what) => {
  count++;
  if (!cond) (failures++, console.log("FAIL", what));
};

/** `text` without its whole-line comments (// and #). */
const uncommented = (text) => text.split("\n").filter((l) => !/^\s*(\/\/|#)/.test(l)).join("\n");

/** The files that bind SignerGate other than BINDER (and the listed test harnesses), with why; and whether BINDER binds it as it must. */
export function census(files) {
  const bad = [];
  let binder = null;
  for (const { path, text } of files) {
    if (path === SELF) continue;
    if (path === BINDER) {
      binder = text;
      continue;
    }
    if (TEST_BINDERS.includes(path)) continue;
    if (TARGET.test(text)) bad.push(`${path}: binds SignerGate`);
    // (a config may say why in a comment; in its code, the name alone is a binding by another spelling)
    else if (CONFIG.test(path) && uncommented(text).includes("SignerGate")) bad.push(`${path}: a Cloudflare config naming SignerGate`);
  }
  // (the binding once, and SignerGate named nowhere else in it but in comments)
  const code = binder === null ? "" : uncommented(binder.split(BINDING).join(""));
  const binderOk = binder !== null && binder.split(BINDING).length === 2 && !code.includes("SignerGate");
  return { bad, binderOk };
}

const CONFIG_TS = /(^|\/)cloudflare\.config\.[cm]?[jt]s$/;
const SOURCE = /\.[cm]?[jt]sx?$/;
const nameOf = (p) => (p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) ? p.name.text : null);

/**
 * The configs' census: `read(path)` gives a tracked file's text (or null), `configs` the configs' paths. Every config and
 * every file it imports (but a cf-worker entry), each checked as the header says.
 */
export function configCensus(read, configs) {
  const bad = [];
  let binderGates = 0;
  const queue = [...configs], done = new Set();
  while (queue.length) {
    const path = queue.shift();
    if (done.has(path)) continue;
    done.add(path);
    const text = read(path);
    if (text === null) {
      bad.push(`${path}: imported by a config, and not found`);
      continue;
    }
    if (!SOURCE.test(path)) continue;
    const sf = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, /\.[cm]?jsx?$/.test(path) ? ts.ScriptKind.JS : ts.ScriptKind.TS);
    const visit = (n) => {
      // (the files it imports or re-exports, relative ones: config helpers; a cf-worker entry is the Worker's code)
      if ((ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier)) {
        const spec = n.moduleSpecifier.text;
        const worker = (n.attributes?.elements ?? []).some((e) => nameOf(e) === "type" && ts.isStringLiteral(e.value) && e.value.text === "cf-worker");
        if (spec.startsWith(".") && !worker) queue.push(normalize(join(dirname(path), spec)));
        if (spec === "cf/config" && ts.isImportDeclaration(n)) {
          const b = n.importClause?.namedBindings;
          if (!b || ts.isNamespaceImport(b) || b.elements.some((e) => (e.propertyName?.text === "bindings" && e.name.text !== "bindings") || (e.name.text === "bindings" && e.propertyName && e.propertyName.text !== "bindings")))
            bad.push(`${path}: cf/config's bindings must be imported by name, not aliased or through a namespace`);
        }
      }
      if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword) bad.push(`${path}: a dynamic import in a config`);
      // (every .worker(...) call: bindings' with a literal exportName, or exports' (a WorkerEntrypoint export's options))
      if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === "worker") {
        const recv = n.expression.expression.getText();
        if (recv === "bindings") {
          const arg = n.arguments[0];
          const prop = arg && ts.isObjectLiteralExpression(arg) ? arg.properties.find((p) => nameOf(p) === "exportName") : null;
          if (!arg || !ts.isObjectLiteralExpression(arg) || arg.properties.some((p) => ts.isSpreadAssignment(p) || !ts.isPropertyAssignment(p) || (p.name && ts.isComputedPropertyName(p.name))))
            bad.push(`${path}: a bindings.worker call whose argument isn't a plain object literal: ${n.getText().slice(0, 120)}`);
          else if (!prop || !ts.isStringLiteral(prop.initializer)) bad.push(`${path}: a bindings.worker call whose exportName isn't a string literal at the call site: ${n.getText().slice(0, 120)}`);
          else if (prop.initializer.text === "SignerGate" && path === BINDER) binderGates++;
        } else if (recv !== "exports") bad.push(`${path}: a .worker(...) call on ${recv}, not bindings or exports`);
      }
      if (ts.isElementAccessExpression(n) && n.expression.getText() === "bindings") bad.push(`${path}: bindings indexed (bindings[...])`);
      // (bindings itself only as cf/config's import or a property access's receiver: never copied, passed or renamed)
      if (ts.isIdentifier(n) && n.text === "bindings" && !ts.isImportSpecifier(n.parent) && !(ts.isPropertyAccessExpression(n.parent) && n.parent.expression === n) && !(ts.isElementAccessExpression(n.parent)))
        bad.push(`${path}: bindings used other than as cf/config's import or a .member's receiver`);
      // (the name, in any string of any config file or helper but the keys config's)
      if ((ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) && n.text.includes("SignerGate") && path !== BINDER)
        bad.push(`${path}: a config or a file one imports names SignerGate in a string`);
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  if (configs.includes(BINDER) && binderGates !== 1) bad.push(`${BINDER}: binds SignerGate ${binderGates} times, not exactly once`);
  return { bad, read: [...done] };
}

/** The SignerContext's one maker. */
const MAKER = "web/cloud/keys/signer-gate.ts";
const keyName = (p) => {
  if (!p.name) return ts.isShorthandPropertyAssignment(p) ? p.name?.text : null;
  if (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name) || ts.isNoSubstitutionTemplateLiteral(p.name)) return p.name.text;
  if (ts.isComputedPropertyName(p.name) && (ts.isStringLiteral(p.name.expression) || ts.isNoSubstitutionTemplateLiteral(p.name.expression))) return p.name.expression.text;
  return null;
};
const unwrap = (e) => {
  while (e && (ts.isAsExpression(e) || ts.isParenthesizedExpression(e) || ts.isSatisfiesExpression?.(e) || ts.isTypeAssertionExpression?.(e) || ts.isNonNullExpression(e))) e = e.expression;
  return e;
};
/** Where `files` ({path, text}) make a SignerContext outside its maker. */
export function makerCensus(files) {
  const bad = [];
  for (const { path, text } of files) {
    if (path === MAKER) continue;
    const sf = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, /\.[cm]?jsx?$/.test(path) ? ts.ScriptKind.JS : ts.ScriptKind.TS);
    const at = (n) => `${path}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`;
    const visit = (n) => {
      if (ts.isObjectLiteralExpression(n)) {
        const props = n.properties.filter((p) => !ts.isSpreadAssignment(p));
        const signer = props.find((p) => keyName(p) === "signer");
        if (signer) {
          const v = ts.isPropertyAssignment(signer) ? unwrap(signer.initializer) : null;
          const truthy = v && (v.kind === ts.SyntaxKind.TrueKeyword || (ts.isPrefixUnaryExpression(v) && v.operator === ts.SyntaxKind.ExclamationToken));
          if (truthy) bad.push(`${at(n)}: an object with signer: true outside ${MAKER}`);
          else if (props.some((p) => keyName(p) === "origin")) bad.push(`${at(n)}: an object with a signer and an origin (SignerContext's shape) outside ${MAKER}`);
        }
      }
      if ((ts.isAsExpression(n) || ts.isTypeAssertionExpression?.(n) || ts.isSatisfiesExpression?.(n)) && /\bSignerContext\b/.test(n.type.getText())) bad.push(`${at(n)}: a value cast or asserted to SignerContext outside ${MAKER}`);
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return bad;
}

// ---- the census itself, on fixtures
{
  const keys = { path: BINDER, text: `// (SignerGate's binding)\nexport default {\n        ${BINDING}\n};\n` };
  ok(census([keys]).binderOk && census([keys]).bad.length === 0, "fixture: the keys config alone binds it: clean");
  ok(!census([]).binderOk, "fixture: no keys config: its binding is missing");
  ok(!census([{ path: BINDER, text: "export default {};" }]).binderOk, "fixture: a keys config without the binding: missing");
  ok(!census([{ path: BINDER, text: `${BINDING}\n${BINDING}\n` }]).binderOk, "fixture: the binding twice in the keys config: refused");
  ok(!census([{ path: BINDER, text: `${BINDING}\nOTHER: bindings.worker({ worker: "x", exportName: "SignerGate" }),\n` }]).binderOk, "fixture: a second SignerGate binding in the keys config: refused");
  for (const [what, f] of [
    ["another config's TypeScript binding", { path: "web/cloud/files/cloudflare.config.ts", text: 'X: bindings.worker({ worker: "sagebrush-site", exportName: "SignerGate" })' }],
    ["another config naming it by a constant", { path: "web/cloud/support/cloudflare.config.ts", text: 'const E = "SignerGate";\nX: bindings.worker({ worker: "sagebrush-site", exportName: E })' }],
    ["a wrangler.toml service binding", { path: "web/x/wrangler.toml", text: '[[services]]\nbinding = "SITE"\nservice = "sagebrush-site"\nentrypoint = "SignerGate"\n' }],
    ["a wrangler.jsonc service binding", { path: "web/x/wrangler.jsonc", text: '{ "services": [{ "binding": "SITE", "service": "sagebrush-site", "entrypoint": "SignerGate" }] }' }],
    ["a script outside the configs", { path: "web/cloud/other/worker.ts", text: "env.X = { exportName: 'SignerGate' };" }],
  ]) ok(census([keys, f]).bad.length === 1, `fixture: ${what}: found`);
  ok(census([keys, { path: "web/cloud/site/src/index.ts", text: 'export { SignerGate } from "../../keys/signer-gate.ts";' }]).bad.length === 0, "fixture: exporting it (the site's entries) is not binding it");
  ok(census([keys, { path: "web/cloud/site/cloudflare.config.ts", text: "// (SignerGate serves the signer origin)\nSIGNER_ORIGIN: bindings.text(x)," }]).bad.length === 0, "fixture: a config's comment naming it is not binding it");

  // (the configs' census, on in-memory trees)
  const IMPORT = 'import { bindings, defineConfig } from "cf/config";\n';
  const KEYS = `${IMPORT}export default defineConfig({ worker: () => ({ env: { ${BINDING} } }) });\n`;
  const tree = (extra) => {
    const m = new Map([[BINDER, KEYS], ...Object.entries(extra)]);
    return configCensus((p) => m.get(p) ?? null, [BINDER, ...Object.keys(extra).filter((p) => CONFIG_TS.test(p))]);
  };
  ok(tree({}).bad.length === 0, "fixture (configs): the keys config alone: clean");
  ok(tree({ "web/cloud/files/cloudflare.config.ts": `${IMPORT}X: bindings.worker({ worker: "w", exportName: "Other" }),` }).bad.length === 0, "fixture (configs): another literal export name: clean");
  for (const [what, extra] of [
    ["H2: a helper's constant, imported into another config", { "web/cloud/files/names.ts": 'export const SITE_ENTRYPOINT = "SignerGate";\n', "web/cloud/files/cloudflare.config.ts": `${IMPORT}import { SITE_ENTRYPOINT } from "./names.ts";\nX: bindings.worker({ worker: "sagebrush-site", exportName: SITE_ENTRYPOINT }),` }],
    ["H2: the same constant, built so no string names it", { "web/cloud/files/names.ts": 'export const E = ["Signer", "Gate"].join("");\n', "web/cloud/files/cloudflare.config.ts": `${IMPORT}import { E } from "./names.ts";\nX: bindings.worker({ worker: "sagebrush-site", exportName: E }),` }],
    ["a template exportName", { "web/cloud/files/cloudflare.config.ts": `${IMPORT}X: bindings.worker({ worker: "w", exportName: \`Other\` }),` }],
    ["an expression exportName", { "web/cloud/files/cloudflare.config.ts": `${IMPORT}X: bindings.worker({ worker: "w", exportName: dev ? "A" : "B" }),` }],
    ["a missing exportName", { "web/cloud/files/cloudflare.config.ts": `${IMPORT}X: bindings.worker({ worker: "sagebrush-site" }),` }],
    ["a spread into the argument", { "web/cloud/files/cloudflare.config.ts": `${IMPORT}const o = {};\nX: bindings.worker({ worker: "w", ...o, exportName: "A" }),` }],
    ["a non-literal argument", { "web/cloud/files/cloudflare.config.ts": `${IMPORT}const o = { worker: "w", exportName: "A" };\nX: bindings.worker(o),` }],
    ["bindings aliased on import", { "web/cloud/files/cloudflare.config.ts": 'import { bindings as b } from "cf/config";\nX: b.worker({ worker: "w", exportName: "A" }),' }],
    ["bindings through a namespace", { "web/cloud/files/cloudflare.config.ts": 'import * as cf from "cf/config";\nX: cf.bindings.worker({ worker: "w", exportName: "A" }),' }],
    ["bindings copied", { "web/cloud/files/cloudflare.config.ts": `${IMPORT}const b = bindings;\nX: b.worker({ worker: "w", exportName: "A" }),` }],
    ["bindings indexed", { "web/cloud/files/cloudflare.config.ts": `${IMPORT}X: bindings["worker"]({ worker: "w", exportName: "A" }),` }],
    ["a helper that calls bindings.worker with a variable", { "web/cloud/files/h.ts": `${IMPORT}export const site = (n: string) => bindings.worker({ worker: "w", exportName: n });\n`, "web/cloud/files/cloudflare.config.ts": 'import { site } from "./h.ts";\nX: site("A"),' }],
    ["a string naming it in another config", { "web/cloud/files/cloudflare.config.ts": `${IMPORT}const note = "SignerGate";` }],
    ["a second SignerGate binding in the keys config", { [BINDER]: `${KEYS}OTHER: bindings.worker({ worker: "x", exportName: "SignerGate" }),\n` }],
    ["an import a config names that isn't there", { "web/cloud/files/cloudflare.config.ts": 'import { x } from "./missing.ts";' }],
  ]) ok(tree(extra).bad.length >= 1, `fixture (configs): ${what}: found`);
  ok(tree({ "web/cloud/files/cloudflare.config.ts": `${IMPORT}import * as entry from "./src/prod.ts" with { type: "cf-worker" };\nX: bindings.text("a"),` }).bad.length === 0, "fixture (configs): a cf-worker entry isn't read as config");

  // (A3: the SignerContext's one maker)
  ok(makerCensus([{ path: MAKER, text: "const signer: SignerContext = Object.freeze({ signer: true, origin });" }]).length === 0, "fixture (maker): signer-gate.ts makes it: clean");
  for (const [what, path, text] of [
    ["in server.ts, frozen", "web/cloud/share/server.ts", "const s = Object.freeze({ signer: true, origin: env.SIGNER_ORIGIN });"],
    ["in person.ts, plain", "web/cloud/fleet/person.ts", "handleShare(req, env, ctx, { signer: true, origin: o });"],
    ["as const", "web/cloud/fleet/person.ts", "const s = { signer: true as const, origin: o };"],
    ["a quoted key", "web/cloud/fleet/person.ts", 'const s = { "signer": true };'],
    ["a computed key", "web/cloud/fleet/person.ts", 'const s = { ["signer"]: !0 };'],
    ["a variable's value beside an origin", "web/cloud/fleet/person.ts", "const t = true; const s = { signer: t, origin: o };"],
    ["shorthand beside an origin", "web/cloud/fleet/person.ts", "const signer = true; const s = { signer, origin };"],
    ["a cast", "web/cloud/share/server.ts", "const s = { origin } as SignerContext;"],
    ["a cast through unknown", "web/cloud/share/server.ts", "const s = JSON.parse(x) as unknown as SignerContext;"],
    ["satisfies", "web/cloud/share/server.ts", "const s = { origin } satisfies Partial<SignerContext>;"],
  ]) ok(makerCensus([{ path, text }]).length >= 1, `fixture (maker): ${what}: found`);
  ok(makerCensus([{ path: "web/cloud/fleet/writers.ts", text: "const r = { v: 1, type, signer, body, sig };\nconst o = { dseq, signer: op.signer };" }]).length === 0, "fixture (maker): a signed object's signer (an id) isn't one");
}

// ---- the repository
const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean);
const files = [];
for (const path of tracked) {
  if (!/\.(m?[jt]s|c[jt]s|tsx|jsx|toml|jsonc?|ya?ml)$/.test(path)) continue;
  let text;
  try { text = readFileSync(join(root, path), "utf8"); } catch { continue; }
  if (text.includes("SignerGate")) files.push({ path, text });
}
const r = census(files);
for (const b of r.bad) console.log("  ", b);
ok(r.bad.length === 0, `only ${BINDER} binds SignerGate (and the listed test harnesses)`);
ok(r.binderOk, `${BINDER} binds it exactly once, as: ${BINDING}`);
// (every config in the repository, and what each imports)
const configs = tracked.filter((p) => CONFIG_TS.test(p));
const trackedSet = new Set(tracked);
const cr = configCensus((p) => (trackedSet.has(p) ? readFileSync(join(root, p), "utf8") : null), configs);
for (const b of cr.bad) console.log("  ", b);
ok(configs.includes(BINDER) && configs.length >= 5, `the configs were found (${configs.length}), the keys config among them`);
ok(cr.bad.length === 0, `every config's bindings.worker names a literal export, and only ${BINDER} names SignerGate (read: ${cr.read.length} files)`);
for (const t of TEST_BINDERS) ok(files.some((f) => f.path === t && TARGET.test(f.text)), `the listed test harness ${t} still binds it (else drop it from the list)`);
// (A3: a SignerContext is made only in signer-gate.ts)
const sources = execFileSync("git", ["ls-files", "-z", "--", "web/"], { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean)
  .filter((p) => /\.(?:[cm]?[jt]s|tsx|jsx)$/.test(p) && !/(?:^|\/)test-[^/]*$/.test(p) && !p.includes("/node_modules/"));
const made = makerCensus(sources.map((path) => ({ path, text: readFileSync(join(root, path), "utf8") })));
for (const b of made) console.log("  ", b);
ok(sources.length > 300 && sources.includes(MAKER), `the sources under web/ were read (${sources.length}), the maker among them`);
ok(made.length === 0, `a SignerContext is made only in ${MAKER}`);
ok(/const signer: SignerContext = Object\.freeze\(\{ signer: true, origin \}\);/.test(readFileSync(join(root, MAKER), "utf8")), `${MAKER} makes it, frozen, from its binding`);
// (and the site exports it from both entries, so the binding has its target in either mode)
for (const e of ["web/cloud/site/src/prod.ts", "web/cloud/site/src/dev.ts"]) ok(/\nexport \{ SignerGate \} from "\.\/index\.ts";\n/.test(readFileSync(join(root, e), "utf8")), `${e} exports SignerGate`);
ok(/\nexport \{ SignerGate \} from "\.\.\/\.\.\/keys\/signer-gate\.ts";\n/.test(readFileSync(join(root, "web/cloud/site/src/index.ts"), "utf8")), "web/cloud/site/src/index.ts exports SignerGate (web/cloud/keys/signer-gate.ts)");

console.log(`${count - failures}/${count} SignerGate census checks passed`);
process.exit(failures ? 1 : 0);
