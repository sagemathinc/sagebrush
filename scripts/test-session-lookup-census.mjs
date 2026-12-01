// ci: checks.3 order=17
// The census of session lookups (signer-session-gate-d1.md, the signer split's B2): one function in web/cloud reads the
// sessions table to learn whose a token is, web/cloud/share/server.ts readSession, and it takes the kinds it accepts as
// a required argument, one of web/cloud/share/signer.ts's two sets (SIGNER_KINDS, PUBLIC_KINDS), so the signer's kind
// and the public path's refusal of it are decided in signer.ts and nowhere else.
//
// The rule, over every tracked TypeScript source under web/cloud/ but tests (test-*), comments not counted. A statement
// that reads `sessions` (FROM or JOIN sessions, or a constant whose text does, interpolated) with a condition on
// token_hash is a LOOKUP, unless:
//   - it writes: an INSERT, UPDATE or DELETE, whose sub-select only picks the rows it writes (a sign-out, a bulk end, a
//     replaced session, a sweep);
//   - or it binds the account as well (account_id = ?): a re-check of a session a lookup already resolved, by its hash
//     and its account together (the write guards, the activity touch, the admin grant, a remote's enrollment).
// Reads not keyed by token_hash at all (bookkeeping by account, sid or time: the revoke outbox's slots, the bulk ends'
// listing, the admin page's counts, the Durable Objects' own tables of that name) aren't lookups. Every LOOKUP must be
// inside readSession, which must have exactly one; every call of readSession must name SIGNER_KINDS or PUBLIC_KINDS;
// its kinds parameter has no default and isn't optional; and the kind SQL (sessionKinds) is reached only from it.
// And the census itself, on fixtures (a violation of each kind fails).
//
//   node scripts/test-session-lookup-census.mjs
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const STORE = "web/cloud/share/server.ts";
const SETS = /\b(SIGNER_KINDS|PUBLIC_KINDS)\b/;

let failures = 0, count = 0;
const ok = (cond, what) => {
  count++;
  if (!cond) (failures++, console.log("FAIL", what));
};

const READS = /\b(?:FROM|JOIN)\s+sessions\b/i;
const KEYED = /\btoken_hash\s*(?:=|IN\b)/i;
const ACCOUNT = /\baccount_id\s*=\s*\?/i;
const WRITE = /\b(?:INSERT\s+INTO|DELETE\s+FROM|UPDATE\s+\w+(?:\s+AS\s+\w+)?\s+SET)\b/i;
/** A source's lines, with comments blanked (whole-line // and the lines of a block comment), numbered from 1. */
function code(text) {
  let inBlock = false;
  return text.split("\n").map((l) => {
    const t = l.trim();
    if (inBlock) {
      if (t.includes("*/")) inBlock = false;
      return "";
    }
    if (t.startsWith("/*")) {
      inBlock = !t.includes("*/");
      return "";
    }
    return t.startsWith("//") ? "" : l;
  });
}

/**
 * Every violation in `files` ({path, text}), as text; and where the lookups are. A statement is the line that names
 * sessions (or a constant that does) and the next line, where a long SQL string goes on.
 */
export function census(files) {
  const bad = [];
  const lookups = [];
  for (const { path, text } of files) {
    const lines = code(text);
    // (the constants whose own text reads sessions: their uses read it too)
    const names = new Set();
    lines.forEach((l, i) => {
      if (!READS.test(l)) return;
      for (let j = i; j >= Math.max(0, i - 3); j--) {
        const m = /\bconst\s+([A-Z][A-Z0-9_]*)\s*=/.exec(lines[j]);
        if (m) { names.add(m[1]); break; }
      }
    });
    const uses = names.size ? new RegExp(`\\$\\{(?:${[...names].join("|")})\\}`) : null;
    // (readSession's body: from its line to the next line that closes a top-level block)
    const start = lines.findIndex((l) => /\bfunction readSession\(/.test(l));
    let end = start;
    if (start >= 0) while (end < lines.length - 1 && !/^}/.test(lines[end])) end++;
    lines.forEach((l, i) => {
      if (!READS.test(l) && !(uses && uses.test(l))) return;
      const stmt = l + "\n" + (lines[i + 1] ?? "");
      if (!KEYED.test(stmt)) return;
      // (the statement's own verb: what comes before, and with, its first mention of sessions)
      const m = READS.exec(l);
      const before = m ? l.slice(0, m.index + m[0].length) : l;
      if (WRITE.test(before)) return;
      if (ACCOUNT.test(stmt)) return;
      if (start >= 0 && i > start && i <= end) lookups.push(`${path}:${i + 1}`);
      else bad.push(`${path}:${i + 1}: a session lookup outside readSession: ${l.trim().slice(0, 160)}`);
    });
    // (every call names one of the two sets; the definition requires its kinds)
    lines.forEach((l, i) => {
      for (const m of l.matchAll(/\breadSession\(/g)) {
        const call = l.slice(m.index);
        if (/\bfunction readSession\(/.test(l)) {
          if (!/\bkinds: KindSet\)/.test(call)) bad.push(`${path}:${i + 1}: readSession's kinds must be required (kinds: KindSet), no default, not optional`);
          continue;
        }
        let depth = 0, k = 0;
        for (; k < call.length; k++) {
          if (call[k] === "(") depth++;
          else if (call[k] === ")" && --depth === 0) break;
        }
        if (!SETS.test(call.slice(0, k))) bad.push(`${path}:${i + 1}: a readSession call that names neither SIGNER_KINDS nor PUBLIC_KINDS: ${call.slice(0, k + 1)}`);
      }
      if (/\bsessionKinds\(/.test(l) && !/\bfunction sessionKinds\(/.test(l) && !(start >= 0 && i > start && i <= end)) bad.push(`${path}:${i + 1}: the kind SQL (sessionKinds) used outside readSession`);
    });
  }
  return { bad, lookups };
}

// ---- the census itself, on fixtures
{
  const store = (body) => ({ path: STORE, text: `const SESSION_ROW = \`SELECT s.account_id
  FROM sessions s JOIN accounts a ON a.account_id = s.account_id\`;
export async function readSession(env: ShareEnv, hash: string, kinds: KindSet): Promise<SessionRow | null> {
  return env.SHARE_DB!.prepare(\`\${SESSION_ROW} WHERE s.token_hash = ?1\${sessionKinds(env, kinds)}\`).bind(hash).first();
}
${body}` });
  const clean = census([store('const r = await readSession(env, h, signer ? SIGNER_KINDS : PUBLIC_KINDS);\nconst q = await readSession(env, h, PUBLIC_KINDS);')]);
  ok(clean.bad.length === 0 && clean.lookups.length === 1, "fixture: one lookup, in readSession, called with the sets: clean");
  for (const [what, body] of [
    ["a second lookup by the row constant", "const x = db.prepare(`${SESSION_ROW} WHERE s.token_hash = ?1`).first();"],
    ["a second lookup written out", 'const y = db.prepare("SELECT s.account_id FROM sessions s WHERE s.token_hash = ?1").first();'],
    ["a lookup whose condition is on the next line", 'const z = db.prepare("SELECT account_id FROM sessions s JOIN accounts a ON a.account_id = s.account_id"\n  + " WHERE s.token_hash = ?1").first();'],
    ["a lookup by IN", 'const w = db.prepare("SELECT account_id FROM sessions WHERE token_hash IN (?1)").all();'],
    ["a call with a kind set of its own", "const r = await readSession(env, h, { context: \"public\" });"],
    ["a call passing a variable", "const r = await readSession(env, h, kinds);"],
    ["the kind SQL used elsewhere", "const k = sessionKinds(env, PUBLIC_KINDS);"],
  ]) ok(census([store(body)]).bad.length === 1, `fixture: ${what}: found`);
  ok(census([{ path: STORE, text: "export async function readSession(env: ShareEnv, hash: string, kinds: KindSet = PUBLIC_KINDS) {\n}\n" }]).bad.length === 1, "fixture: a default for kinds: found");
  ok(census([{ path: STORE, text: "export async function readSession(env: ShareEnv, hash: string, kinds?: KindSet) {\n}\n" }]).bad.length === 1, "fixture: an optional kinds: found");
  ok(census([{ path: "web/cloud/sync/x.ts", text: 'db.prepare("SELECT s.expires FROM sessions s WHERE s.token_hash = ?1").first();' }]).bad.length === 1, "fixture: a lookup in another file: found");
  for (const [what, text] of [
    ["a write's sub-select", 'db.prepare("DELETE FROM sessions WHERE token_hash = ?1");\ndb.prepare("INSERT INTO revoke_outbox (sid) SELECT provider_sid FROM sessions WHERE token_hash = ?1");'],
    ["a re-check by hash and account", 'const LIVE = "EXISTS (SELECT 1 FROM sessions s WHERE s.token_hash = ?2 AND s.account_id = ?1)";'],
    ["bookkeeping by account", 'db.prepare("SELECT token_hash, expires FROM sessions WHERE account_id = ?1").all();'],
    ["a comment", "// SELECT account_id FROM sessions WHERE token_hash = ?1"],
  ]) ok(census([{ path: "web/cloud/x/y.ts", text }]).bad.length === 0, `fixture: ${what}: not a lookup`);
}

// ---- the repository
const tracked = execFileSync("git", ["ls-files", "-z", "--", "web/cloud/"], { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean)
  .filter((p) => /\.(?:m?ts|tsx)$/.test(p) && !/(?:^|\/)test-[^/]*$/.test(p) && !p.includes("/node_modules/"));
const files = tracked.map((path) => ({ path, text: readFileSync(join(root, path), "utf8") }));
const r = census(files);
for (const b of r.bad) console.log("  ", b);
ok(files.length > 50 && files.some((f) => f.path === STORE), `the scan read web/cloud's sources (${files.length}), the session store among them`);
ok(r.bad.length === 0, "no session lookup outside readSession, and every readSession call names SIGNER_KINDS or PUBLIC_KINDS");
ok(r.lookups.length === 1 && r.lookups[0].startsWith(`${STORE}:`), `exactly one lookup, in ${STORE} readSession (${r.lookups.join(", ")})`);
// (the two sets are signer.ts's, and the public one refuses 'signer' there)
const signer = readFileSync(join(root, "web/cloud/share/signer.ts"), "utf8");
ok(/\nexport const SIGNER_KINDS: KindSet = Object\.freeze\(/.test(signer) && /\nexport const PUBLIC_KINDS: KindSet = Object\.freeze\(/.test(signer), "signer.ts exports SIGNER_KINDS and PUBLIC_KINDS");
ok(/if \(set === PUBLIC_KINDS\) return `\$\{mode\.publicKinds\(\)\} AND s\.kind != '\$\{SIGNER_KIND\}'`;/.test(signer), "signer.ts's PUBLIC_KINDS refuses 'signer' itself, whatever the mode's lists say");
const calls = files.flatMap((f) => [...f.text.matchAll(/\breadSession\(env[^)]*\)/g)].map((m) => `${f.path}: ${m[0]}`));
ok(calls.length >= 3, `readSession is called (${calls.length}: the request's session, a sign-out everywhere's, a sync socket's)`);

console.log(`${count - failures}/${count} session lookup census checks passed`);
process.exit(failures ? 1 : 0);
