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
// SignerContext (as, satisfies, <SignerContext>). In web/cloud the rule fails closed on composition instead (makerCensus:
// no `signer` key in any form but the counted signed-object envelopes, no unresolved computed key beside an origin or
// at a SignerContext parameter, no Object/Reflect reflection given "signer"). The accepted residual: a key assembled at
// runtime ('sig' + 'ner') or a JSON.parse of a string isn't caught; that is deliberate obfuscation, which owner review of
// these DRIFT-protected files covers.
// And since a context is only what signer.ts mintSignerContext records (isSignerContext: membership in a module-private
// WeakSet, which every consumer keys off), the census holds the mint and the sinks too: mintSignerContext is named only
// in web/cloud/keys/signer-gate.ts (and declared in signer.ts), never aliased; and in web/cloud (but tests and SignerGate's
// file), every argument at a parameter typed SignerContext, of any function these files declare (shareSession,
// handleShare, sessionResult, readSessionFor, signInOf, signerAuth and the rest), is absent or the caller's own: a
// parameter typed SignerContext, or signerOf(<one>) held in a const (sink rule (b)).
// And the census itself, on fixtures: every way around it found so far is a row that must fail.
//
//   node web/cloud/keys/test-signer-gate-census.mjs
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript-api";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const SELF = "web/cloud/keys/test-signer-gate-census.mjs";
/** The one configuration that may bind SignerGate, and the binding it must have, exactly. */
const BINDER = "web/cloud/keys/cloudflare.config.ts";
const BINDING = 'SITE: bindings.worker({ worker: dev ? "sagebrush-site-dev" : "sagebrush-site", exportName: "SignerGate" }),';
/** The test harnesses that bind it in Miniflare, to test it (never deployed). */
const TEST_BINDERS = ["web/cloud/share/signer-harness.mjs", "web/cloud/keys/test-keys.mjs"];
/** The DEV deploy's check of the keys Worker's build output (#3141): its expected output names the one SITE binding the
 *  keys config makes, and the check's test names it too. Neither binds anything: the expected file is accepted only
 *  while its single SignerGate mention is exactly that binding (DEPLOY_SITE, at workerWithSite.env.SITE). */
const DEPLOY_EXPECTED = "web/cloud/deploy/keys-dev-output.expected.json";
const DEPLOY_TEST = "web/cloud/deploy/test-deploy.mjs";
const DEPLOY_SITE = { type: "worker", worker: "sagebrush-site-dev", exportName: "SignerGate" };

/** Why the deploy check's expected output isn't exactly the keys config's one SITE binding to SignerGate, or null. */
export function deployExpectedBad(text) {
  let j;
  try { j = JSON.parse(text); } catch { return "not JSON"; }
  const at = [];
  const walk = (v, path) => {
    if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
    // (any string naming it, but a "//" comment's)
    else if (typeof v === "string" && v.includes("SignerGate") && !path.endsWith(".//")) at.push(path);
  };
  walk(j, "");
  const site = j?.workerWithSite?.env?.SITE;
  if (at.length !== 1 || at[0] !== ".workerWithSite.env.SITE.exportName") return `SignerGate at ${at.join(", ") || "nowhere"}`;
  if (JSON.stringify(site) !== JSON.stringify(DEPLOY_SITE)) return "the SITE binding isn't exactly sagebrush-site-dev's SignerGate";
  return null;
}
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
    if (TEST_BINDERS.includes(path) || path === DEPLOY_TEST) continue;
    if (path === DEPLOY_EXPECTED) {
      const why = deployExpectedBad(text);
      if (why) bad.push(`${path}: the deploy check's expected output: ${why}`);
      continue;
    }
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
/**
 * The `signer` keys web/cloud has that aren't a SignerContext's: signed objects' envelopes and their checks, whose
 * `signer` is a key or device id on the wire (the fleet's and sync's formats; renaming it would change the signed
 * bytes). By file:enclosing function, with the count each has: a new one anywhere, or one more in a listed place, fails.
 */
const ENVELOPES = new Map([
  // (an agent transfer's receipt, sealed as the fleet core's envelope: { v, type, signer, body, sig })
  ["web/cloud/fleet/writers.ts:applyGrant", 1],
  // (a sealed op's message to verify, and the refusal naming its signing device)
  ["web/cloud/sync/account.ts:sealedOps", 2],
  // (the one real SignerContext: signer.ts mintSignerContext, recorded as minted, which only SignerGate calls)
  ["web/cloud/share/signer.ts:mintSignerContext", 1],
  // (the press that deletes a saved copy, as a device signed it: { at, signer, sig }, signer that device's id)
  ["web/cloud/hostdrive/server.ts:press", 1],
  // (the made-up people of two suites, in no Worker's build: the chain's own device signers, and a volume key's put)
  ["web/cloud/portable/test/relay-look.ts:device", 1],
  ["web/cloud/records/rig-people.mjs:device", 1],
  ["web/cloud/records/rig-people.mjs:key", 1],
]);
/** Where the mint is defined. */
const MINT_HOME = "web/cloud/share/signer.ts";
/** The pass-through rule's test (b): `id`, at node `at`, is a SignerContext the caller was GIVEN: a parameter of an
 * enclosing function typed SignerContext, or a const of an enclosing function's body made as signerOf(<such a
 * parameter>). Anything else (a literal, a variable assigned to, a class instance, a call) isn't. */
function passThrough(id, at) {
  for (let n = at.parent; n; n = n.parent) {
    if (!(ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n))) continue;
    const given = new Set(n.parameters.filter((q) => ts.isIdentifier(q.name) && q.type && /\bSignerContext\b/.test(q.type.getText())).map((q) => q.name.text));
    if (given.has(id)) return true;
    const body = n.body && ts.isBlock(n.body) ? n.body.statements : [];
    for (const st of body)
      if (ts.isVariableStatement(st) && st.declarationList.flags & ts.NodeFlags.Const)
        for (const d of st.declarationList.declarations)
          if (ts.isIdentifier(d.name) && d.name.text === id && d.initializer && ts.isCallExpression(d.initializer) && ts.isIdentifier(d.initializer.expression) && d.initializer.expression.text === "signerOf"
            && d.initializer.arguments.length === 1 && ts.isIdentifier(d.initializer.arguments[0]) && given.has(d.initializer.arguments[0].text)) return true;
  }
  return false;
}
const REFLECTORS = /^(?:Object\.(?:assign|defineProperty|defineProperties|fromEntries)|Reflect\.(?:set|defineProperty))$/;
const nearestFunction = (node) => {
  for (let n = node.parent; n; n = n.parent)
    if ((ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n) || ts.isFunctionExpression(n)) && n.name) return n.name.getText();
    else if ((ts.isArrowFunction(n) || ts.isFunctionExpression(n)) && ts.isVariableDeclaration(n.parent) && ts.isIdentifier(n.parent.name)) return n.parent.name.text;
  return "(top level)";
};
/**
 * Where `files` ({path, text}) could make a SignerContext outside its maker. In web/cloud (but tests), fail closed on
 * composition, never chasing shapes: (1) no object literal has a key `signer` in any form (signer: x, shorthand, a
 * string key, a computed key resolving to it) but the counted ENVELOPES; (2) a computed key the census can't resolve to
 * a string is a finding in an object that also has an `origin` key, or that is an argument at a parameter typed
 * SignerContext of any function these files declare (resolving a key: a string, a plain template, or a same-file const
 * of one); (3) Object.assign, defineProperty, defineProperties, fromEntries, Reflect.set and Reflect.defineProperty
 * with a "signer" string anywhere among their arguments are findings; and any value cast or asserted to SignerContext.
 * Elsewhere under web/ (where the fleet's and sync's signed objects live), the shapes: signer: true, or a signer beside
 * an origin, and the casts.
 */
export function makerCensus(files) {
  const bad = [];
  const seen = new Map();
  const parsed = files.filter((f) => f.path !== MAKER).map(({ path, text }) => ({ path, sf: ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, /\.[cm]?jsx?$/.test(path) ? ts.ScriptKind.JS : ts.ScriptKind.TS) }));
  // (every function these files declare with a parameter typed SignerContext, by name, and that parameter's place)
  // (functions by name, and interfaces' methods by interface and name, with the places of their SignerContext
  // parameters)
  const typed = new Map(), methods = new Map();
  const places = (params) => params.map((q, i) => (q.type && /\bSignerContext\b/.test(q.type.getText()) ? i : -1)).filter((i) => i >= 0);
  for (const { sf } of parsed) {
    const v = (n) => {
      const fn = ts.isFunctionDeclaration(n) && n.name ? n.name.text : (ts.isArrowFunction(n) || ts.isFunctionExpression(n)) && ts.isVariableDeclaration(n.parent) && ts.isIdentifier(n.parent.name) ? n.parent.name.text : null;
      if (fn && places(n.parameters).length) typed.set(fn, [...new Set([...(typed.get(fn) ?? []), ...places(n.parameters)])]);
      if (ts.isInterfaceDeclaration(n)) for (const m of n.members) if (ts.isMethodSignature(m) && m.name && places(m.parameters).length) {
        if (!methods.has(n.name.text)) methods.set(n.name.text, new Map());
        methods.get(n.name.text).set(m.name.getText(), places(m.parameters));
      }
      ts.forEachChild(n, v);
    };
    v(sf);
  }
  /** The places of a call's SignerContext parameters: a function these files declare, called by a name this file
   * declares or imports; or a method of a declared interface, on a parameter typed with it. */
  const sinkPlaces = (call, known) => {
    const e = call.expression;
    if (ts.isIdentifier(e)) return known.has(e.text) ? (typed.get(e.text) ?? []) : [];
    if (ts.isPropertyAccessExpression(e) && ts.isIdentifier(e.expression)) {
      for (let n = call.parent; n; n = n.parent) {
        if (!(ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n))) continue;
        const q = n.parameters.find((x) => ts.isIdentifier(x.name) && x.name.text === e.expression.text);
        if (q) return q.type && ts.isTypeReferenceNode(q.type) ? (methods.get(q.type.typeName.getText())?.get(e.name.text) ?? []) : [];
      }
    }
    return [];
  };
  for (const { path, sf } of parsed) {
    const cloud = path.startsWith("web/cloud/");
    const at = (n) => `${path}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`;
    const consts = new Map();
    const cv = (n) => {
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && (ts.isStringLiteral(n.initializer) || ts.isNoSubstitutionTemplateLiteral(n.initializer))) consts.set(n.name.text, n.initializer.text);
      ts.forEachChild(n, cv);
    };
    cv(sf);
    const keyOf = (q) => {
      const k = keyName(q);
      if (k !== null) return { key: k };
      if (q.name && ts.isComputedPropertyName(q.name)) {
        const e = unwrap(q.name.expression);
        if (ts.isIdentifier(e) && consts.has(e.text)) return { key: consts.get(e.text) };
        return { unresolved: true };
      }
      return { key: null };
    };
    // (the names this file declares or imports: a call by one of them is to that function)
    const known = new Set();
    const kv = (n) => {
      if ((ts.isFunctionDeclaration(n) && n.name) || (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name))) known.add(n.name.text);
      if (ts.isImportSpecifier(n)) known.add(n.name.text);
      ts.forEachChild(n, kv);
    };
    kv(sf);
    const atSignerParam = (n) => {
      const call = n.parent;
      return !!call && ts.isCallExpression(call) && sinkPlaces(call, known).includes(call.arguments.indexOf(n));
    };
    const visit = (n) => {
      // (the mint: named only in SignerGate's file (and its own declaration in signer.ts), never aliased)
      if (ts.isIdentifier(n) && n.text === "mintSignerContext") {
        const decl = path === MINT_HOME && ts.isFunctionDeclaration(n.parent) && n.parent.name === n;
        if (!decl) bad.push(`${at(n)}: mintSignerContext named outside ${MAKER}`);
      }
      // (sink rule (b): every argument at a SignerContext parameter is absent or a pass-through of the caller's own)
      if (cloud && ts.isCallExpression(n)) {
        const name = n.expression.getText();
        for (const i of sinkPlaces(n, known)) {
          const a = n.arguments[i];
          if (a && !(ts.isIdentifier(a) && passThrough(a.text, a))) bad.push(`${at(n)}: ${name}(...) given a SignerContext that isn't the caller's own: ${a.getText().slice(0, 80)}`);
        }
      }
      if (ts.isObjectLiteralExpression(n)) {
        const props = n.properties.filter((p) => !ts.isSpreadAssignment(p));
        const keys = props.map(keyOf);
        const signer = props.find((p, i) => keys[i].key === "signer");
        if (cloud) {
          if (signer) {
            const k = `${path}:${nearestFunction(n)}`;
            if (ENVELOPES.has(k)) seen.set(k, (seen.get(k) ?? 0) + 1);
            else bad.push(`${at(n)}: an object with a signer key outside ${MAKER} (${k})`);
          }
          if (keys.some((k) => k.unresolved) && (keys.some((k) => k.key === "origin") || atSignerParam(n))) bad.push(`${at(n)}: a computed key the census can't resolve, in an object with an origin or passed as a SignerContext`);
          if (atSignerParam(n)) bad.push(`${at(n)}: an object literal passed as a SignerContext outside ${MAKER}`);
        } else if (signer) {
          const v = ts.isPropertyAssignment(signer) ? unwrap(signer.initializer) : null;
          const truthy = v && (v.kind === ts.SyntaxKind.TrueKeyword || (ts.isPrefixUnaryExpression(v) && v.operator === ts.SyntaxKind.ExclamationToken));
          if (truthy) bad.push(`${at(n)}: an object with signer: true outside ${MAKER}`);
          else if (keys.some((k) => k.key === "origin")) bad.push(`${at(n)}: an object with a signer and an origin (SignerContext's shape) outside ${MAKER}`);
        }
      }
      if (cloud && ts.isCallExpression(n) && REFLECTORS.test(n.expression.getText().replace(/\s+/g, ""))) {
        let hit = false;
        const sv = (m) => { if ((ts.isStringLiteral(m) || ts.isNoSubstitutionTemplateLiteral(m)) && m.text === "signer") hit = true; else if (ts.isIdentifier(m) && consts.get(m.text) === "signer") hit = true; ts.forEachChild(m, sv); };
        n.arguments.forEach(sv);
        if (hit) bad.push(`${at(n)}: ${n.expression.getText()} given "signer" outside ${MAKER}`);
      }
      if ((ts.isAsExpression(n) || ts.isTypeAssertionExpression?.(n) || ts.isSatisfiesExpression?.(n)) && /\bSignerContext\b/.test(n.type.getText())) bad.push(`${at(n)}: a value cast or asserted to SignerContext outside ${MAKER}`);
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  const cloudRead = files.some((f) => f.path.startsWith("web/cloud/"));
  return { bad, seen, envelopesOk: !cloudRead || ([...ENVELOPES].every(([k, n]) => seen.get(k) === n) && [...seen.keys()].every((k) => ENVELOPES.has(k))) };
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
  {
    // (the DEV deploy check's expected output: exactly the one SITE binding, or it is found)
    const exp = (env, extra = {}) => ({ path: DEPLOY_EXPECTED, text: JSON.stringify({ "//": "the SignerGate entrypoint, as cf build writes it", worker: { env: {} }, workerWithSite: { env }, ...extra }) });
    ok(census([keys, exp({ SITE: DEPLOY_SITE })]).bad.length === 0, "fixture: the deploy check's expected output with exactly the SITE binding: clean");
    ok(census([keys, exp({ SITE: DEPLOY_SITE, OTHER: DEPLOY_SITE })]).bad.length === 1, "fixture: the deploy check's expected output with a second SignerGate binding: found");
    ok(census([keys, exp({ SITE: { ...DEPLOY_SITE, worker: "sagebrush-site" } })]).bad.length === 1, "fixture: the deploy check's expected output binding the PROD site: found");
    ok(census([keys, exp({ SITE: DEPLOY_SITE }, { worker: { env: { SITE: DEPLOY_SITE } } })]).bad.length === 1, "fixture: the deploy check's expected output binding it in the plain form too: found");
    ok(census([keys, { path: DEPLOY_EXPECTED, text: "{ not json" }]).bad.length === 1, "fixture: the deploy check's expected output not JSON: found");
  }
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
  ok(makerCensus([{ path: MAKER, text: "const signer: SignerContext = mintSignerContext(origin);\nhandleShare(req, env, ctx, { signer: true, origin });" }]).bad.length === 0, "fixture (maker): signer-gate.ts mints it: clean");
  ok(makerCensus([{ path: MINT_HOME, text: "export function mintSignerContext(origin: string): SignerContext { const c: SignerContext = Object.freeze({ signer: true, origin }); MINTED.add(c); return c; }" }]).bad.length === 0, "fixture (maker): signer.ts's mint itself: clean (listed)");
  // (sink rule (b) and the mint, on the tests reviewer's shapes)
  const USES = 'import { shareSession, handleShare } from "../share/sigs.ts";\n';
  const SINKS = { path: "web/cloud/share/sigs.ts", text: "export function shareSession(env: E, ctx?: C, given?: SignerContext) {}\nexport async function handleShare(req: Request, env: E, ctx: C, given?: SignerContext) {}\n" };
  for (const [what, text] of [
    ["P10: s.signer = true on {origin}", "export function f(env, ctx, o) { const s: any = { origin: o }; s.signer = true; return shareSession(env, ctx, s); }"],
    ["P12: s[\"signer\"] = true", 'export function f(env, ctx, o) { const s: any = { origin: o }; s["signer"] = true; return shareSession(env, ctx, s); }'],
    ["P13: both fields assigned onto {}", "export function f(env, ctx, o) { const s: any = {}; s.signer = true; s.origin = o; return shareSession(env, ctx, s); }"],
    ["P14: a class instance", 'class F { signer = true as const; origin = "x"; }\nexport function f(req, env, ctx) { return handleShare(req, env, ctx, new F()); }'],
    ["a JSON.parse'd context", "export function f(req, env, ctx, t) { return handleShare(req, env, ctx, JSON.parse(t)); }"],
    ["a variable not given (a module const)", "const S = null as any;\nexport function f(env, ctx) { return shareSession(env, ctx, S); }"],
    ["a parameter not typed SignerContext", "export function f(env, ctx, s: any) { return shareSession(env, ctx, s); }"],
    ["mintSignerContext called outside signer-gate.ts", 'export function f(env, ctx) { return shareSession(env, ctx, mintSignerContext("https://x")); }'],
    ["mintSignerContext aliased on import", 'import { mintSignerContext as m } from "../share/signer.ts";\nexport const g = m;'],
  ]) ok(makerCensus([SINKS, { path: "web/cloud/fleet/person.ts", text: USES + text }]).bad.length >= 1, `fixture (sinks): ${what}: found`);
  for (const [what, text] of [
    ["a parameter typed SignerContext, passed on", "export function f(env, ctx, signer?: SignerContext) { return shareSession(env, ctx, signer); }"],
    ["signerOf(given), passed on from a nested function", "export function f(env, ctx, given?: SignerContext) { const signer = signerOf(given); return { s: () => shareSession(env, ctx, signer) }; }"],
    ["no context at all (the public path)", "export function f(env, ctx) { return shareSession(env, ctx); }"],
  ]) ok(makerCensus([SINKS, { path: "web/cloud/fleet/person.ts", text: USES + text }]).bad.length === 0, `fixture (sinks): ${what}: clean`);
  // (the signatures the H4 rows pass objects into, as person.ts and server.ts declare them, imported by the rows)
  const SIGS = { path: "web/cloud/share/sigs.ts", text: "export function shareSession(env: E, ctx?: C, signer?: SignerContext) {}\nexport async function handleShare(req: Request, env: E, ctx: C, signer?: SignerContext) {}\n" };
  for (const [what, text] of [
    ["H4: the reviewer's split through a spread", 'const yes: true = true;\nconst signerPart = { signer: yes };\nconst forged = { ...signerPart, origin: "https://evil.example" };\nshareSession(env, ctx, forged);'],
    ["H4: shorthand { signer }", "const signer = x;\nconst o = { signer };"],
    ["H4: a \"signer\" string key", 'const o = { "signer": 1 };'],
    ["H4: a computed [\"signer\"]", 'const o = { ["signer"]: 1 };'],
    ["H4: a computed key through a same-file constant", 'const K = "signer";\nconst o = { [K]: 1 };'],
    ["H4: Object.assign({}, {origin}, {signer: true})", "const o = Object.assign({}, { origin }, { signer: true });"],
    ["H4: Object.assign with \"signer\" by a constant", 'const K = "signer";\nconst o = Object.assign({}, { origin }, { [K]: true });'],
    ["H4: Object.fromEntries([[\"signer\", true], ...])", 'const o = Object.fromEntries([["signer", true], ["origin", "https://evil.example"]]);'],
    ["H4: Object.defineProperty with \"signer\"", 'const o = { origin }; Object.defineProperty(o, "signer", { value: true });'],
    ["H4: Reflect.set with \"signer\"", 'const o = { origin }; Reflect.set(o, "signer", true);'],
    ["H4: an unresolved computed key beside an origin", "const o = { [k()]: true, origin };"],
    ["H4: an unresolved computed key passed as a SignerContext", "handleShare(req, env, ctx, { [k()]: true });"],
    ["H4: any object literal passed as a SignerContext", "shareSession(env, ctx, { origin });"],
    ["a cast", "const s = { origin } as SignerContext;"],
    ["a cast through unknown", "const s = JSON.parse(x) as unknown as SignerContext;"],
    ["satisfies", "const s = { origin } satisfies Partial<SignerContext>;"],
  ]) ok(makerCensus([SIGS, { path: "web/cloud/fleet/person.ts", text: USES + text }]).bad.length >= 1, `fixture (maker): ${what}: found`);
  // (outside web/cloud, the shapes still)
  for (const [what, path, text] of [
    ["in web/, frozen", "web/workspace/x.ts", "const s = Object.freeze({ signer: true, origin: env.SIGNER_ORIGIN });"],
    ["in web/, as const", "web/workspace/x.ts", "const s = { signer: true as const, origin: o };"],
    ["in web/, a variable's value beside an origin", "web/workspace/x.ts", "const t = true; const s = { signer: t, origin: o };"],
    ["in web/, a cast", "web/workspace/x.ts", "const s = { origin } as SignerContext;"],
  ]) ok(makerCensus([{ path, text }]).bad.length >= 1, `fixture (maker): ${what}: found`);
  ok(makerCensus([{ path: "web/workspace/x.ts", text: "const r = { v: 1, type, signer, body, sig };\nconst o = { dseq, signer: op.signer };" }]).bad.length === 0, "fixture (maker): outside web/cloud, a signed object's signer (an id) isn't one");
  // (web/cloud's signed-object envelopes: listed by place and count; one more in a listed place is off)
  const env1 = makerCensus([{ path: "web/cloud/fleet/writers.ts", text: "export async function applyGrant() { const r = { v: 1, type, signer, body, sig }; const q = { signer }; }" }]);
  ok(env1.bad.length === 0 && env1.seen.get("web/cloud/fleet/writers.ts:applyGrant") === 2 && !env1.envelopesOk, "fixture (maker): an extra signer key in a listed envelope's function: its count is off (found)");
  ok(makerCensus([{ path: "web/cloud/fleet/writers.ts", text: "export async function other() { const r = { v: 1, type, signer, body, sig }; }" }]).bad.length === 1, "fixture (maker): a signed envelope in an unlisted function: found");
}

// ---- the repository
const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 }).split("\0").filter(Boolean);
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
for (const b of made.bad) console.log("  ", b);
ok(sources.length > 300 && sources.includes(MAKER), `the sources under web/ were read (${sources.length}), the maker among them`);
ok(made.bad.length === 0, `a SignerContext is made only in ${MAKER}: no signer key, signer reflection, unresolved key beside an origin or at a SignerContext parameter, or cast, in web/cloud`);
ok(made.envelopesOk, `web/cloud's signed-object envelopes are exactly the listed ones (${[...made.seen].map(([k, n]) => `${k} ${n}`).join(", ")})`);
{
  const maker = readFileSync(join(root, MAKER), "utf8");
  ok((maker.match(/\bmintSignerContext\b/g) ?? []).length === 2 && /\n    const signer: SignerContext = mintSignerContext\(origin\);\n/.test(maker) && /import \{ mintSignerContext, /.test(maker), `${MAKER} imports the mint by its name and calls it once, from its binding`);
  ok(/\nconst MINTED = new WeakSet<object>\(\);\n/.test(readFileSync(join(root, MINT_HOME), "utf8")), `${MINT_HOME}'s MINTED is a module-private WeakSet`);
}
// (and the site exports it from both entries, so the binding has its target in either mode)
for (const e of ["web/cloud/site/src/prod.ts", "web/cloud/site/src/dev.ts"]) ok(/\nexport \{ SignerGate \} from "\.\/index\.ts";\n/.test(readFileSync(join(root, e), "utf8")), `${e} exports SignerGate`);
ok(/\nexport \{ SignerGate \} from "\.\.\/\.\.\/keys\/signer-gate\.ts";\n/.test(readFileSync(join(root, "web/cloud/site/src/index.ts"), "utf8")), "web/cloud/site/src/index.ts exports SignerGate (web/cloud/keys/signer-gate.ts)");

console.log(`${count - failures}/${count} SignerGate census checks passed`);
process.exit(failures ? 1 : 0);
