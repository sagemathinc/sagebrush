// ci: checks.3 order=17
// The census of session lookups (signer-session-gate-d1.md, the signer split's B2): one function in web/cloud reads the
// sessions table to learn whose a token is, web/cloud/share/server.ts readSession, and it takes the kinds it accepts as
// a required argument, one of web/cloud/share/signer.ts's two sets (SIGNER_KINDS, PUBLIC_KINDS), so the signer's kind
// and the public path's refusal of it are decided in signer.ts and nowhere else.
//
// The rule, over every tracked TypeScript and JavaScript source under web/cloud/ but tests (a file whose name starts
// with test-), read with TypeScript's parser (the pinned typescript-api), so comments never count and every SQL
// statement is seen WHOLE: each string or template literal, and each chain of them joined by +, however many lines it
// spans, with its interpolations kept as ${...}.
//   - A statement reads sessions if it names the table after FROM or JOIN in any spelling SQLite accepts (sessions,
//     "sessions", `sessions`, [sessions], main.sessions), or interpolates a constant of the same file that does.
//   - It is keyed by token if it compares token_hash (in any of those spellings, on either side, = or IN).
//   - A keyed read whose statement is a write (INSERT, UPDATE, DELETE, REPLACE: a sub-select that only picks the rows it
//     writes) is exempt.
//   - Every other keyed read is either THE lookup, readSession's, exactly one, or a re-check of a session a lookup
//     already resolved, by its hash and its account together, listed in RECHECKS by file, enclosing function or
//     constant, and EXPECTED COUNT, so a new one anywhere, or a second one in a listed place, fails, and so does a
//     listed one that is gone. Reads not keyed by token (bookkeeping by account, sid or time) aren't lookups.
//   - readSession's kinds parameter has no default and isn't optional; every call of it names SIGNER_KINDS or
//     PUBLIC_KINDS; and the kind SQL (sessionKinds) is reached only from readSession.
// And the census itself, on fixtures: every way around it found so far is a row that must fail.
//
//   node scripts/test-session-lookup-census.mjs
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript-api";

const root = fileURLToPath(new URL("..", import.meta.url));
const STORE = "web/cloud/share/server.ts";
const LOOKUP = `${STORE}:readSession`;
/** The re-checks: a session's hash and its account, as a lookup resolved them, checked again inside a write's batch or
 * before one. File:enclosing name -> how many such statements it has. */
const RECHECKS = new Map([
  // (the write guard: this exact session still live, for its account, inside every guarded write's batch, and isLive's
  // read of the same condition after a guarded write failed)
  ["web/cloud/share/server.ts:LIVE", 1],
  // (the activity counts' condition, A1 and A1C: written only while that exact session is live)
  ["web/cloud/share/server.ts:A1_FROM", 1],
  // (a new session's own batch: the row it just inserted exists, for its account)
  ["web/cloud/share/server.ts:startIdentitySession", 1],
  // (the relay token: the authenticated session's identity's verified address)
  ["web/cloud/site/src/relay-token.ts:verifiedEmail", 1],
]);

let failures = 0, count = 0;
const ok = (cond, what) => {
  count++;
  if (!cond) (failures++, console.log("FAIL", what));
};

const TABLE = String.raw`(?:main\s*\.\s*)?(?:"sessions"|\x60sessions\x60|\[sessions\]|sessions)(?![\w$])`;
const READS = new RegExp(String.raw`\b(?:FROM|JOIN)\s+${TABLE}`, "i");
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
      if (t !== null) out.push({ text: t, name: enclosing(n), line: sf.getLineAndCharacterOfPosition(n.getStart()).line + 1 });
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
    // (constants whose own text reads sessions: an interpolation of one reads it too)
    const consts = new Set(out.filter((s) => READS.test(s.text)).map((s) => s.name));
    const uses = consts.size ? new RegExp(String.raw`\$\{\s*(?:${[...consts].join("|")})\s*\}`) : null;
    for (const s of out) {
      if (!READS.test(s.text) && !(uses && uses.test(s.text))) continue;
      if (!KEYED.test(s.text) || WRITE.test(s.text)) continue;
      const key = `${path}:${s.name}`;
      if (key === LOOKUP) lookups.push(`${path}:${s.line}`);
      else if (RECHECKS.has(key)) seen.set(key, (seen.get(key) ?? 0) + 1);
      else bad.push(`${path}:${s.line} (${s.name}): a read of sessions by token outside readSession and the listed re-checks: ${s.text.replace(/\s+/g, " ").slice(0, 140)}`);
    }
    // (readSession: its kinds required; its calls name one of the two sets; the kind SQL only inside it)
    const visit = (n) => {
      if (ts.isFunctionDeclaration(n) && n.name?.text === "readSession") {
        const k = n.parameters[2];
        if (!k || k.name.getText() !== "kinds" || k.questionToken || k.initializer || k.type?.getText() !== "KindSet") bad.push(`${path}: readSession's kinds must be required (kinds: KindSet), no default, not optional`);
      }
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
        if (n.expression.text === "readSession" && !/\b(?:SIGNER_KINDS|PUBLIC_KINDS)\b/.test(n.arguments[2]?.getText() ?? "")) bad.push(`${path}: a readSession call that names neither SIGNER_KINDS nor PUBLIC_KINDS: ${n.getText().slice(0, 120)}`);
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
  const clean = census([store('async function a() { const r = await readSession(env, h, PUBLIC_KINDS); }')]);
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
    ["a call with a kind set of its own", 'async function b() { await readSession(env, h, { context: "public" }); }'],
    ["a call passing a variable", "async function b() { await readSession(env, h, kinds); }"],
    ["the kind SQL used elsewhere", "function b() { return sessionKinds(env, PUBLIC_KINDS); }"],
  ]) ok(census([store(body)]).bad.length >= 1, `fixture: ${what}: found`);
  ok(census([{ path: STORE, text: "export async function readSession(env: ShareEnv, hash: string, kinds: KindSet = PUBLIC_KINDS) {}\n" }]).bad.length === 1, "fixture: a default for kinds: found");
  ok(census([{ path: STORE, text: "export async function readSession(env: ShareEnv, hash: string, kinds?: KindSet) {}\n" }]).bad.length === 1, "fixture: an optional kinds: found");
  ok(census([{ path: "web/cloud/sync/x.ts", text: 'export function s() { return db.prepare("SELECT s.expires FROM sessions s WHERE s.token_hash = ?1").first(); }' }]).bad.length === 1, "fixture: a lookup in another file: found");
  // (a listed re-check's place with one more account-bound read: its count is off)
  const listed = census([{ path: "web/cloud/share/server.ts", text: 'async function startIdentitySession() { guard(db, "EXISTS (SELECT 1 FROM sessions WHERE token_hash = ?1 AND account_id = ?2)"); db.prepare("SELECT 1 FROM sessions WHERE token_hash = ?1 AND account_id = ?2").first(); }' }]);
  ok(listed.bad.length === 0 && listed.seen.get("web/cloud/share/server.ts:startIdentitySession") === 2 && !countsOk(listed.seen), "fixture: an extra account-bound read in a listed function: its count is off (found)");
  for (const [what, text] of [
    ["a write's sub-select", 'function w() { db.prepare("DELETE FROM sessions WHERE token_hash = ?1"); db.prepare(`INSERT INTO revoke_outbox (sid) SELECT provider_sid FROM sessions WHERE token_hash = ?1`); }'],
    ["bookkeeping by account", 'function w() { db.prepare("SELECT token_hash, expires FROM sessions WHERE account_id = ?1").all(); }'],
    ["a comment", "// SELECT account_id FROM sessions WHERE token_hash = ?1\n/* FROM sessions WHERE token_hash = ?1 */"],
    ["another table's token_hash", 'function w() { db.prepare("SELECT 1 FROM admin_grants WHERE session = ?1"); db.prepare("SELECT 1 FROM sessions_log WHERE token_hash = ?1"); }'],
  ]) ok(census([{ path: "web/cloud/x/y.ts", text }]).bad.length === 0, `fixture: ${what}: not a lookup`);
}

// ---- the repository
const tracked = execFileSync("git", ["ls-files", "-z", "--", "web/cloud/"], { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean)
  .filter((p) => /\.(?:[cm]?[jt]s|tsx)$/.test(p) && !/(?:^|\/)test-[^/]*$/.test(p) && !p.includes("/node_modules/"));
const files = tracked.map((path) => ({ path, text: readFileSync(join(root, path), "utf8") }));
const r = census(files);
for (const b of r.bad) console.log("  ", b);
ok(files.length > 50 && files.some((f) => f.path === STORE), `the scan read web/cloud's sources (${files.length}), the session store among them`);
ok(r.bad.length === 0, "no read of sessions by token outside readSession and the listed re-checks, and every readSession call names a set");
ok(r.lookups.length === 1, `exactly one lookup, in readSession (${r.lookups.join(", ")})`);
for (const [k, n] of RECHECKS) ok(r.seen.get(k) === n, `the listed re-check ${k}: ${n} statement(s) (found ${r.seen.get(k) ?? 0})`);
// (the two sets are signer.ts's, and the public one refuses 'signer' there)
const signer = readFileSync(join(root, "web/cloud/share/signer.ts"), "utf8");
ok(/\nexport const SIGNER_KINDS: KindSet = Object\.freeze\(/.test(signer) && /\nexport const PUBLIC_KINDS: KindSet = Object\.freeze\(/.test(signer), "signer.ts exports SIGNER_KINDS and PUBLIC_KINDS");
ok(/if \(set === PUBLIC_KINDS\) return `\$\{mode\.publicKinds\(\)\} AND s\.kind != '\$\{SIGNER_KIND\}'`;/.test(signer), "signer.ts's PUBLIC_KINDS refuses 'signer' itself, whatever the mode's lists say");

console.log(`${count - failures}/${count} session lookup census checks passed`);
process.exit(failures ? 1 : 0);
