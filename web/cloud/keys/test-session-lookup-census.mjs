// ci: checks.3 order=17
// The census of session lookups (signer-session-gate-d1.md, the signer split's B2): one function in web/cloud reads the
// sessions table to learn whose a token is, web/cloud/share/server.ts readSession, and it takes the kinds it accepts as
// a required argument, one of web/cloud/share/signer.ts's two sets (SIGNER_KINDS, PUBLIC_KINDS), so the signer's kind
// and the public path's refusal of it are decided in signer.ts and nowhere else.
//
// The rule, over every tracked TypeScript and JavaScript source under web/cloud/ but tests (a file whose name starts
// with test-, or in the portable server's web/cloud/portable/test/), read with TypeScript's parser (the pinned typescript-api), so comments never count and every SQL
// statement is seen WHOLE: each string or template literal, and each chain of them joined by +, however many lines it
// spans, with its interpolations kept as ${...}.
//   - A statement reads sessions if it names the table after FROM or JOIN in any spelling SQLite accepts (sessions,
//     "sessions", `sessions`, [sessions], main.sessions), or interpolates a constant of the same file that does.
//   - It is keyed by token if it compares token_hash (in any of those spellings, on either side, = or IN).
//   - The table is found after FROM, JOIN, UPDATE or INTO, and a same-file string constant interpolated anywhere is read
//     as its text; a token-keyed statement whose table is any other interpolation fails, closed.
//   - A keyed statement that is a write (INSERT, UPDATE, DELETE, REPLACE: a sub-select that only picks the rows it
//     writes) is exempt only without RETURNING: a write that returns rows is a lookup like any read.
//   - Every other keyed read is either THE lookup, readSession's, exactly one, or a re-check of a session a lookup
//     already resolved, by its hash and its account together, listed in RECHECKS by file, enclosing function or
//     constant, and EXPECTED COUNT, so a new one anywhere, or a second one in a listed place, fails, and so does a
//     listed one that is gone. Reads not keyed by token (bookkeeping by account, sid or time) aren't lookups.
//   - The portable server's own sign-in store (web/cloud/portable/auth/store.ts: a separate deployment, AUTH_PROVIDER
//     "local" only) is listed the same way, in PORTABLE, and each of its reads must pin kind 'local'.
//   - readSession's kinds parameter has no default and isn't optional, and the kind SQL (sessionKinds) is reached only
//     from readSession.
// And the signer's kind set stays the signer's (over every tracked source under web/, tests aside): outside
// web/cloud/share/signer.ts and web/cloud/keys/**, the identifier SIGNER_KINDS appears nowhere (so no import of it,
// aliased or not, no variable holding it, no expression naming it), signer.ts is never imported whole (a namespace or a
// dynamic import, which could reach it by another name), and every readSession call's kinds argument is the bare
// identifier PUBLIC_KINDS, imported by that name from signer.ts. signer.ts itself (readSessionFor) gives SIGNER_KINDS
// only to a caller holding a SignerContext, which only web/cloud/keys/signer-gate.ts makes
// (web/cloud/keys/test-signer-gate-census.mjs).
// And the census itself, on fixtures: every way around it found so far is a row that must fail.
//
// The accepted residual: a table name assembled at runtime (say "sess" + "ions" held in a variable, or built by a
// function) isn't caught. That is deliberate obfuscation, not a mistake this check is for; the answer to it is owner
// review of this census and of the protected entry files (the deploy's DRIFT protection).
//
//   node web/cloud/keys/test-session-lookup-census.mjs
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript-api";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const STORE = "web/cloud/share/server.ts";
const SIGNER_TS = "web/cloud/share/signer.ts";
/** Where SIGNER_KINDS may be named: signer.ts, and the keys Worker's directory (SignerGate's). */
const kindsHome = (path) => path === SIGNER_TS || path.startsWith("web/cloud/keys/");
const LOOKUP = `${STORE}:readSession`;
/** The re-checks: a session's hash and its account, as a lookup resolved them, checked again inside a write's batch or
 * before one. File:enclosing name -> how many such statements it has. */
const RECHECKS = new Map([
  // (the write guard: this exact session still live, for its account, inside every guarded write's batch, and isLive's
  // read of the same condition after a guarded write failed)
  ["web/cloud/share/server.ts:LIVE", 1],
  // (a sign-out of the others: the session that asked, as its lookup resolved it, still there to be kept, by its hash and
  // its account together, inside the batch that ends the others)
  ["web/cloud/share/server.ts:KEPT", 1],
  // (the activity counts' condition, A1 and A1C: written only while that exact session is live)
  ["web/cloud/share/server.ts:A1_FROM", 1],
  // (a new session's own batch: the row it just inserted exists, for its account)
  ["web/cloud/share/server.ts:startIdentitySession", 1],
  // (isLive: LIVE's condition read on its own, after a guarded write failed, to tell a gone session from a busy one)
  ["web/cloud/share/server.ts:isLive", 1],
  // (GET /api/share/me: how the session that its lookup resolved signed in, by its hash and its account together)
  ["web/cloud/share/server.ts:route", 1],
  // (the idle touch: the exact session the lookup resolved, its last_used moved, its new end RETURNed; by hash alone,
  // inside the lookup's own flow)
  ["web/cloud/share/server.ts:touchIdle", 1],
  // (the relay token: the authenticated session's identity's verified address)
  ["web/cloud/site/src/relay-token.ts:verifiedEmail", 1],
  // (an attested pairing approve's person: the authenticated session's own identity row, its issuer and subject, by
  // the session's hash and its account together; fleet person.ts shareSession, read only for P1''s approve)
  ["web/cloud/fleet/person.ts:session", 1],
  // (the grant writes' fence: the acting admin's exact session, for its account, unexpired, inside every grant, revoke
  // and rate write, and actorLive's read of the same condition after a fenced write wrote nothing)
  ["web/cloud/share/grants.ts:ACTOR_LIVE", 1],
  // (the host relay's new token or key: read after its guarded insert wrote nothing, to tell a session that ended from an
  // account at its cap; the session the lookup resolved, by its hash and its account together)
  ["web/cloud/hostrelay/server.ts:live", 1],
  // (the hosted relay's look at a browser's open pipe: the session the lookup resolved as it connected, still there, by
  // its hash and its account together)
  ["web/cloud/hostrelay/tokens.ts:sessionLive", 1],
  // (the condition of a host's new place and its grant: written only while the session the lookup resolved is there, by its
  // hash and its account together)
  ["web/cloud/hostdrive/server.ts:LIVE", 1],
  // (a grant to read a host's copy: good only while the session that asked for it is there, by the hash its row has and its
  // account together. The statement, and the part of it that says so)
  ["web/cloud/hostdrive/server.ts:token", 2],
  // (a session that is signed out: which account's row to look at, to end what that session was given; it gives nothing)
  ["web/cloud/hostdrive/server.ts:endReadingOf", 1],
  // (how the session that the lookup resolved signed in, by its hash and its account together)
  ["web/cloud/share/server.ts:route", 1],
]);
const PORTABLE_STORE = "web/cloud/portable/auth/store.ts";
/** The portable server's own sign-in store (a separate deployment, AUTH_PROVIDER "local" only, so never a signer
 * session): its token reads all go through its LIVE condition, which pins kind 'local' (core's LOCAL_KINDS, compared by
 * its auth-machine test). Listed like the re-checks, by enclosing name and count, and each must keep that pin. */
const PORTABLE = new Map([
  [`${PORTABLE_STORE}:LIVE`, 1],
  [`${PORTABLE_STORE}:liveSession`, 1],
  [`${PORTABLE_STORE}:touchSession`, 1],
  [`${PORTABLE_STORE}:sessionLive`, 1],
  // (when the session a relay pipe was opened with ends: the one its lookup resolved, by its hash and its account together)
  [`${PORTABLE_STORE}:sessionEnd`, 1],
]);
const LOCAL_PIN = /\bs\.kind = 'local'/;

let failures = 0, count = 0;
const ok = (cond, what) => {
  count++;
  if (!cond) (failures++, console.log("FAIL", what));
};

const TABLE = String.raw`(?:main\s*\.\s*)?(?:"sessions"|\x60sessions\x60|\[sessions\]|sessions)(?![\w$])`;
// (every place a statement names its table: FROM and JOIN, DELETE FROM, UPDATE, INSERT or REPLACE INTO)
const READS = new RegExp(String.raw`\b(?:FROM|JOIN|UPDATE|INTO)\s+${TABLE}`, "i");
const UNRESOLVED = /\b(?:FROM|JOIN|UPDATE|INTO)\s+\$\{/i;
const RETURNING = /\bRETURNING\b/i;
const COL = String.raw`(?:\w+\s*\.\s*)?(?:"token_hash"|\x60token_hash\x60|\[token_hash\]|\btoken_hash\b)`;
const KEYED = new RegExp(String.raw`${COL}\s*(?:=|\bIN\b)|=\s*${COL}`, "i");
const WRITE = /^\s*(?:INSERT|UPDATE|DELETE|REPLACE)\b/i;

/** The name a node is inside: its nearest named function or method, else its top-level declaration's. */
function enclosing(node) {
  let decl = null;
  for (let n = node.parent; n; n = n.parent) {
    if ((ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n) || ts.isFunctionExpression(n)) && n.name) return n.name.getText();
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name)) decl = n.name.text;
  }
  return decl ?? "(top level)";
}
/** A literal's text, a template's with ${...} kept, a + chain's joined; null for anything else. */
function sqlText(node) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isTemplateExpression(node)) return node.head.text + node.templateSpans.map((s) => "${" + s.expression.getText() + "}" + s.literal.text).join("");
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const l = sqlText(node.left), r = sqlText(node.right);
    if (l === null && r === null) return null;
    return (l ?? "${" + node.left.getText() + "}") + (r ?? "${" + node.right.getText() + "}");
  }
  if (ts.isParenthesizedExpression(node)) return sqlText(node.expression);
  return null;
}
const isPiece = (n) => ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateExpression(n) || (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.PlusToken) || ts.isParenthesizedExpression(n);

/** Every whole SQL-ish statement in a source: {text, name, line}. */
function statements(path, text) {
  const sf = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, /\.m?jsx?$/.test(path) ? ts.ScriptKind.JS : ts.ScriptKind.TS);
  const out = [];
  const visit = (n) => {
    // (a whole statement: the outermost literal or + chain, never its own pieces again)
    if (isPiece(n) && !(n.parent && isPiece(n.parent) && sqlText(n.parent) !== null)) {
      const t = sqlText(n);
      const constName = n.parent && ts.isVariableDeclaration(n.parent) && n.parent.initializer === n && ts.isIdentifier(n.parent.name) ? n.parent.name.text : null;
      if (t !== null) out.push({ text: t, name: enclosing(n), constName, line: sf.getLineAndCharacterOfPosition(n.getStart()).line + 1 });
      if (t !== null && !ts.isTemplateExpression(n)) return;
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return { sf, out };
}

/** The census of `files` ({path, text}): its violations, and where the lookups are. */
export function census(files) {
  const bad = [];
  const lookups = [];
  const seen = new Map();
  for (const { path, text } of files) {
    const { sf, out } = statements(path, text);
    // (the file's own string constants: an interpolation of one is read as its text, a few levels deep)
    const consts = new Map(out.filter((s) => s.constName).map((s) => [s.constName, s.text]));
    const resolve = (t) => {
      for (let i = 0; i < 4; i++) t = t.replace(/\$\{\s*([A-Za-z_$][\w$]*)\s*\}/g, (m, k) => (consts.has(k) ? consts.get(k) : m));
      return t;
    };
    // (the lookups: web/cloud's sessions table)
    for (const s0 of path.startsWith("web/cloud/") ? out : []) {
      const s = { ...s0, text: resolve(s0.text) };
      if (!KEYED.test(s.text)) continue;
      // (fail closed: a token-keyed statement whose table is an interpolation this file doesn't resolve)
      if (UNRESOLVED.test(s.text)) {
        bad.push(`${path}:${s.line} (${s.name}): a token-keyed statement whose table is an unresolved interpolation: ${s.text.replace(/\s+/g, " ").slice(0, 140)}`);
        continue;
      }
      if (!READS.test(s.text)) continue;
      // (a write is exempt only without RETURNING: a write that returns rows is a lookup too)
      if (WRITE.test(s.text) && !RETURNING.test(s.text)) continue;
      const key = `${path}:${s.name}`;
      if (key === LOOKUP) lookups.push(`${path}:${s.line}`);
      else if (RECHECKS.has(key)) seen.set(key, (seen.get(key) ?? 0) + 1);
      else if (PORTABLE.has(key)) {
        if (!LOCAL_PIN.test(s.text)) bad.push(`${path}:${s.line} (${s.name}): the portable store's read of sessions by token without kind 'local': ${s.text.replace(/\s+/g, " ").slice(0, 140)}`);
        seen.set(key, (seen.get(key) ?? 0) + 1);
      }
      else bad.push(`${path}:${s.line} (${s.name}): a read of sessions by token outside readSession and the listed re-checks: ${s.text.replace(/\s+/g, " ").slice(0, 140)}`);
    }
    // (readSession: its kinds required; its calls' kinds PUBLIC_KINDS, bare, outside signer.ts; the kind SQL only inside
    // it; SIGNER_KINDS named only at home; signer.ts never imported whole)
    const publicImported = sf.statements.some((st) => ts.isImportDeclaration(st) && ts.isStringLiteral(st.moduleSpecifier) && /(^|\/)signer\.ts$/.test(st.moduleSpecifier.text)
      && st.importClause?.namedBindings && ts.isNamedImports(st.importClause.namedBindings) && st.importClause.namedBindings.elements.some((e) => e.name.text === "PUBLIC_KINDS" && !e.propertyName));
    const cloud = path.startsWith("web/cloud/");
    const visit = (n) => {
      if (ts.isIdentifier(n) && n.text === "SIGNER_KINDS" && !kindsHome(path)) bad.push(`${path}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}: SIGNER_KINDS named outside signer.ts and web/cloud/keys`);
      if (!kindsHome(path)) {
        const spec = (ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier) ? n.moduleSpecifier.text : null;
        if (spec && /(^|\/)signer\.ts$/.test(spec) && ((ts.isImportDeclaration(n) && n.importClause?.namedBindings && ts.isNamespaceImport(n.importClause.namedBindings)) || (ts.isExportDeclaration(n) && !n.exportClause)))
          bad.push(`${path}: signer.ts imported or re-exported whole`);
        if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword && /signer\.ts/.test(n.arguments[0]?.getText() ?? "")) bad.push(`${path}: signer.ts imported dynamically`);
      }
      // (the server's readSession lives in web/cloud, which no page module may import (scripts/check-no-server-imports.mjs):
      //  a page's own function of that name, outside web/cloud, is another function, and isn't held to these rules)
      if (ts.isFunctionDeclaration(n) && n.name?.text === "readSession" && cloud) {
        const k = n.parameters[2];
        if (!k || k.name.getText() !== "kinds" || k.questionToken || k.initializer || k.type?.getText() !== "KindSet") bad.push(`${path}: readSession's kinds must be required (kinds: KindSet), no default, not optional`);
      }
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
        if (n.expression.text === "readSession" && cloud) {
          const k = n.arguments[2];
          const bare = (name) => k && ts.isIdentifier(k) && k.text === name;
          if (path === SIGNER_TS ? !(bare("SIGNER_KINDS") || bare("PUBLIC_KINDS")) : !(bare("PUBLIC_KINDS") && publicImported))
            bad.push(`${path}: a readSession call whose kinds isn't ${path === SIGNER_TS ? "SIGNER_KINDS or PUBLIC_KINDS" : "the bare PUBLIC_KINDS imported from signer.ts"}: ${n.getText().slice(0, 120)}`);
        }
        if (n.expression.text === "sessionKinds" && enclosing(n) !== "readSession") bad.push(`${path}: the kind SQL (sessionKinds) used outside readSession`);
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return { bad, lookups, seen };
}
/** Whether a census's counts of the listed re-checks are exactly RECHECKS'. */
const countsOk = (seen) => [...RECHECKS].every(([k, n]) => seen.get(k) === n) && [...seen.keys()].every((k) => RECHECKS.has(k));

// ---- the census itself, on fixtures: each a mutant that must fail
{
  const store = (body, path = STORE) => ({ path, text: `const SESSION_ROW = \`SELECT s.account_id
  FROM sessions s JOIN accounts a ON a.account_id = s.account_id\`;
export async function readSession(env: ShareEnv, hash: string, kinds: KindSet): Promise<SessionRow | null> {
  return env.SHARE_DB!.prepare(\`\${SESSION_ROW} WHERE s.token_hash = ?1\${sessionKinds(env, kinds)}\`).bind(hash).first();
}
${body}` });
  const IMP = 'import { PUBLIC_KINDS } from "./signer.ts";\n';
  {
    // (a page's own function named readSession, outside web/cloud: not the server's lookup; the same under web/cloud is held)
    const page = (path) => ({ path, text: "async function readSession() { return { sess: null }; }\nexport async function view() { return readSession(); }\n" });
    ok(census([store(""), page("web/agents/fleet/page.ts")]).bad.length === 0, "fixture: a page's own readSession() outside web/cloud: not the server's lookup, clean");
    ok(census([store(""), page("web/cloud/site/src/page.ts")]).bad.length === 2, "fixture: the same under web/cloud: its declaration and its call are both refused");
  }
  const clean = census([store(IMP + 'async function a() { const r = await readSession(env, h, PUBLIC_KINDS); }')]);
  ok(clean.bad.length === 0 && clean.lookups.length === 1, "fixture: one lookup, in readSession, called with a set: clean");
  for (const [what, body] of [
    ["a second lookup by the row constant", "function b() { return db.prepare(`${SESSION_ROW} WHERE s.token_hash = ?1`).first(); }"],
    ["a lookup on one line", 'function b() { return db.prepare("SELECT s.account_id FROM sessions s WHERE s.token_hash = ?1").first(); }'],
    ["H1's multi-line lookup (four lines)", "function b() { return db.prepare(`SELECT account_id\n  FROM sessions\n  WHERE\n    token_hash = ?1`).first(); }"],
    ["C1 (a): over three lines, with a kind condition", "function b() { return db.prepare(`SELECT account_id FROM sessions\n  WHERE kind = 'signer'\n  AND token_hash = ?1`).first(); }"],
    ["a lookup built by + over lines", 'function b() { return db.prepare("SELECT account_id FROM sessions s JOIN accounts a ON a.account_id = s.account_id"\n  + " WHERE s.token_hash = ?1").first(); }'],
    ["C1 (c): FROM \"sessions\"", "function b() { return db.prepare('SELECT account_id FROM \"sessions\" WHERE token_hash = ?1').first(); }"],
    ["FROM `sessions` (a backquoted identifier)", 'function b() { return db.prepare("SELECT account_id FROM `sessions` WHERE token_hash = ?1").first(); }'],
    ["FROM [sessions]", 'function b() { return db.prepare("SELECT account_id FROM [sessions] WHERE token_hash = ?1").first(); }'],
    ["FROM main.sessions", 'function b() { return db.prepare("SELECT account_id FROM main.sessions WHERE token_hash = ?1").first(); }'],
    ["a quoted column, reversed", "function b() { return db.prepare('SELECT account_id FROM sessions WHERE ?1 = \"token_hash\"').first(); }"],
    ["a lookup by IN", 'function b() { return db.prepare("SELECT account_id FROM sessions WHERE token_hash IN (?1)").all(); }'],
    ["C1 (b): hash and account, in an unlisted function", 'function b() { return db.prepare("SELECT 1 FROM sessions WHERE token_hash = ?1 AND account_id = ?2").first(); }'],
    ["C2 (d): UPDATE ... RETURNING account_id, kind", "function b() { return db.prepare(`UPDATE sessions SET last_used = ?2\n  WHERE token_hash = ?1 RETURNING account_id, kind`).first(); }"],
    ["C2 (e): DELETE ... RETURNING", 'function b() { return db.prepare("DELETE FROM sessions WHERE token_hash = ?1 RETURNING account_id").first(); }'],
    ["C2: INSERT ... SELECT ... RETURNING", 'function b() { return db.prepare("INSERT INTO x (a) SELECT account_id FROM sessions WHERE token_hash = ?1 RETURNING a").first(); }'],
    ["C2 (f): an imported table name", "import { T } from './t.ts';\nfunction b() { return db.prepare(`SELECT account_id FROM ${T} WHERE token_hash = ?1`).first(); }"],
    ["C2: a table from a call", "function b() { return db.prepare(`UPDATE ${table()} SET x = 1 WHERE token_hash = ?1`).run(); }"],
    ["a same-file constant naming the table", "const T = \"sessions\";\nfunction b() { return db.prepare(`SELECT account_id FROM ${T} WHERE token_hash = ?1`).first(); }"],
    ["a call with a kind set of its own", 'async function b() { await readSession(env, h, { context: "public" }); }'],
    ["a call passing a variable", "async function b() { await readSession(env, h, kinds); }"],
    ["the kind SQL used elsewhere", "function b() { return sessionKinds(env, PUBLIC_KINDS); }"],
    ["SIGNER_KINDS at a call outside signer.ts", 'import { SIGNER_KINDS } from "./signer.ts";\nasync function b() { await readSession(env, h, SIGNER_KINDS); }'],
    ["SIGNER_KINDS by an imported alias", 'import { SIGNER_KINDS as K } from "./signer.ts";\nasync function b() { await readSession(env, h, K); }'],
    ["SIGNER_KINDS in a local variable", IMP + 'import { SIGNER_KINDS } from "./signer.ts";\nconst K = SIGNER_KINDS;\nasync function b() { await readSession(env, h, PUBLIC_KINDS); }'],
    ["SIGNER_KINDS in a conditional", IMP + 'import { SIGNER_KINDS } from "./signer.ts";\nasync function b() { await readSession(env, h, x ? SIGNER_KINDS : PUBLIC_KINDS); }'],
    ["signer.ts through a namespace", IMP + 'import * as S from "./signer.ts";\nasync function b() { await readSession(env, h, S.PUBLIC_KINDS); }'],
    ["signer.ts imported dynamically", IMP + 'async function b() { const S = await import("./signer.ts"); }'],
    ["PUBLIC_KINDS aliased", 'import { PUBLIC_KINDS as P } from "./signer.ts";\nasync function b() { await readSession(env, h, P); }'],
    ["a PUBLIC_KINDS of the file's own", 'const PUBLIC_KINDS = { context: "signer" };\nasync function b() { await readSession(env, h, PUBLIC_KINDS); }'],
  ]) ok(census([store(body)]).bad.length >= 1, `fixture: ${what}: found`);
  ok(census([{ path: STORE, text: "export async function readSession(env: ShareEnv, hash: string, kinds: KindSet = PUBLIC_KINDS) {}\n" }]).bad.length === 1, "fixture: a default for kinds: found");
  ok(census([{ path: STORE, text: "export async function readSession(env: ShareEnv, hash: string, kinds?: KindSet) {}\n" }]).bad.length === 1, "fixture: an optional kinds: found");
  ok(census([{ path: "web/cloud/sync/x.ts", text: 'export function s() { return db.prepare("SELECT s.expires FROM sessions s WHERE s.token_hash = ?1").first(); }' }]).bad.length === 1, "fixture: a lookup in another file: found");
  // (the direct mutant: web/cloud/sync/session-end.ts, as it is, then with PUBLIC_KINDS changed to SIGNER_KINDS)
  const sessionEnd = readFileSync(join(root, "web/cloud/sync/session-end.ts"), "utf8");
  ok(census([{ path: "web/cloud/sync/session-end.ts", text: sessionEnd }]).bad.length === 0, "fixture: session-end.ts as it is: clean");
  ok(sessionEnd.includes("PUBLIC_KINDS") && census([{ path: "web/cloud/sync/session-end.ts", text: sessionEnd.replaceAll("PUBLIC_KINDS", "SIGNER_KINDS") }]).bad.length >= 1, "fixture: session-end.ts with PUBLIC_KINDS changed to SIGNER_KINDS: found");
  ok(census([{ path: "web/cloud/keys/x.ts", text: 'import { SIGNER_KINDS } from "../share/signer.ts";\nexport const K = SIGNER_KINDS;' }, { path: SIGNER_TS, text: 'export const SIGNER_KINDS = 1;\nexport function readSessionFor() { return readSession(env, h, SIGNER_KINDS); }' }]).bad.length === 0, "fixture: SIGNER_KINDS at home (signer.ts, web/cloud/keys): clean");
  // (a listed re-check's place with one more account-bound read: its count is off)
  const listed = census([{ path: "web/cloud/share/server.ts", text: 'async function startIdentitySession() { guard(db, "EXISTS (SELECT 1 FROM sessions WHERE token_hash = ?1 AND account_id = ?2)"); db.prepare("SELECT 1 FROM sessions WHERE token_hash = ?1 AND account_id = ?2").first(); }' }]);
  ok(listed.bad.length === 0 && listed.seen.get("web/cloud/share/server.ts:startIdentitySession") === 2 && !countsOk(listed.seen), "fixture: an extra account-bound read in a listed function: its count is off (found)");
  // (touchIdle, as server.ts has it: listed, at count 1)
  const touch = census([{ path: STORE, text: "export async function touchIdle() { return db.prepare(`UPDATE sessions SET last_used = ?2, expires = MIN(abs_expires, ?2 + idle_s) WHERE token_hash = ?1 AND last_used IS ?3 RETURNING expires`).first(); }" }]);
  ok(touch.bad.length === 0 && touch.seen.get(`${STORE}:touchIdle`) === 1, "fixture: touchIdle's UPDATE ... RETURNING passes as listed (count 1)");
  // (the portable store: its listed reads pass only while they keep kind 'local'; anywhere else in it, a new read fails)
  const portable = (body) => census([{ path: PORTABLE_STORE, text: body }]);
  const pin = portable("const LIVE = `FROM sessions s WHERE s.token_hash = ?1 AND s.kind = 'local'`; export function liveSession() { return db.query(`SELECT s.account_id ${LIVE}`).get(); }");
  ok(pin.bad.length === 0 && pin.seen.get(`${PORTABLE_STORE}:liveSession`) === 1, "fixture: the portable store's listed read with kind 'local' passes");
  ok(portable("export function liveSession() { return db.query(`SELECT s.account_id FROM sessions s WHERE s.token_hash = ?1`).get(); }").bad.length === 1, "fixture: the portable store's listed read without kind 'local' fails");
  ok(portable("export function other() { return db.query(`SELECT s.account_id FROM sessions s WHERE s.token_hash = ?1 AND s.kind = 'local'`).get(); }").bad.length === 1, "fixture: a new read in the portable store, outside the listed names, fails");
  for (const [what, text] of [
    ["a write's sub-select", 'function w() { db.prepare("DELETE FROM sessions WHERE token_hash = ?1"); db.prepare(`INSERT INTO revoke_outbox (sid) SELECT provider_sid FROM sessions WHERE token_hash = ?1`); }'],
    ["bookkeeping by account", 'function w() { db.prepare("SELECT token_hash, expires FROM sessions WHERE account_id = ?1").all(); }'],
    ["a comment", "// SELECT account_id FROM sessions WHERE token_hash = ?1\n/* FROM sessions WHERE token_hash = ?1 */"],
    ["another table's token_hash", 'function w() { db.prepare("SELECT 1 FROM admin_grants WHERE session = ?1"); db.prepare("SELECT 1 FROM sessions_log WHERE token_hash = ?1"); }'],
  ]) ok(census([{ path: "web/cloud/x/y.ts", text }]).bad.length === 0, `fixture: ${what}: not a lookup`);
}

// ---- the repository
const tracked = execFileSync("git", ["ls-files", "-z", "--", "web/"], { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean)
  .filter((p) => /\.(?:[cm]?[jt]s|tsx)$/.test(p) && !/(?:^|\/)test-[^/]*$/.test(p) && !p.startsWith("web/cloud/portable/test/") && !p.includes("/node_modules/"));
const files = tracked.map((path) => ({ path, text: readFileSync(join(root, path), "utf8") }));
const r = census(files);
for (const b of r.bad) console.log("  ", b);
ok(files.length > 300 && files.some((f) => f.path === STORE), `the scan read web/'s sources (${files.length}), the session store among them`);
ok(r.bad.length === 0, "no read of sessions by token outside readSession and the listed re-checks, and every readSession call names a set");
ok(r.lookups.length === 1, `exactly one lookup, in readSession (${r.lookups.join(", ")})`);
for (const [k, n] of RECHECKS) ok(r.seen.get(k) === n, `the listed re-check ${k}: ${n} statement(s) (found ${r.seen.get(k) ?? 0})`);
for (const [k, n] of PORTABLE) ok(r.seen.get(k) === n, `the portable store's listed read ${k}: ${n} statement(s) (found ${r.seen.get(k) ?? 0})`);
// (the two sets are signer.ts's, and the public one refuses 'signer' there)
const signer = readFileSync(join(root, "web/cloud/share/signer.ts"), "utf8");
ok(/\nexport const SIGNER_KINDS: KindSet = Object\.freeze\(/.test(signer) && /\nexport const PUBLIC_KINDS: KindSet = Object\.freeze\(/.test(signer), "signer.ts exports SIGNER_KINDS and PUBLIC_KINDS");
ok(/if \(set === PUBLIC_KINDS\) return `\$\{mode\.publicKinds\(\)\} AND s\.kind != '\$\{SIGNER_KIND\}'`;/.test(signer), "signer.ts's PUBLIC_KINDS refuses 'signer' itself, whatever the mode's lists say");

console.log(`${count - failures}/${count} session lookup census checks passed`);
process.exit(failures ? 1 : 0);
