// ci: checks.3 order=136 runner=bun
// The sensitive actions' registry and gate (sensitive.ts; design: fresh-auth r1.2 §4), and the census that keeps the
// registry whole: a route path in web/cloud that looks sensitive is in SENSITIVE or, with what it touches, in
// NOT_SENSITIVE below. Read with TypeScript's parser: every string, template, + chain and regular expression that starts
// a path, whole (a value in it counts as "x"), in every source but tests, generated files and the browser pages. (Its
// limit: a path put together in any other way at run time, across variables or with join, isn't seen.)
//
//   bun web/cloud/auth/test-sensitive.mjs
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript-api";
import { AUTH_SKEW_MS } from "../fleet/writers.ts";
import { FRESH_DEFAULT_MS, FRESH_MAX_MS } from "./fresh-grant.ts";
import { ACCOUNT_HEADER, ADMIN_MAX_AGE_MS, FRESH_SKEW_MS, freshCovers, judge, requireFresh, SENSITIVE, sensitiveAction } from "./sensitive.ts";
import * as sender from "./dispatch-named.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
let failures = 0, count = 0;
const ok = (cond, what, more) => { count++; if (!cond) { failures++; console.log("FAIL", what, more === undefined ? "" : JSON.stringify(more)); } };

/** Paths that look sensitive and aren't gated, each with what it touches. A new line here is reviewed like code. */
const NOT_SENSITIVE = {
  // the fleet: a host signs these with its own key; no person's session is read
  "/api/fleet/v1/host/pair": "a new host's own signed request to be paired; it certifies nothing until a person approves it",
  "/api/fleet/v1/host/pair/result": "the host's own signed poll for its pairing's answer",
  "/api/fleet/v1/host/chain": "the host's own signed read of its fleet's device chain",
  "/api/fleet/v1/host/grant": "the host's own signed read of its grant",
  "/api/fleet/v1/host/revoke": "the host's own signed stop: it only ends its own pairing",
  "/api/fleet/v1/pairings/lookup": "shows the pending pairing a typed code names; approving it is fleet.pair_approve",
  "/api/remote/v1/revoke": "ends the account's own remote access: it only takes access away",
  "/api/relay/token": "mints the signed-in account's own short-lived relay token",
  "/api/relay/v1/tokens": "makes and lists the account's own relay tokens for its agent hosts: no page makes one yet, so there is no sign-in step",
  "/api/relay/v1/tokens/revoke": "ends one of the account's own relay tokens: it only takes access away",
  // the backup store: requests signed with its own keys, no person's session
  "/v1/owner-key": "gives a volume's owner key again to a request signed with the store's admin key",
  "/v1/tokens": "mints a volume's storage credentials for a request signed with its owner key",
  // sync
  "/api/sync/v1/e2e/chain": "appends an entry an enrolled device signed; the session alone can't make one, and an add needs a recent sign-in, judged at the entry (E2E_DEVICE_ADD)",
  "/api/sync/v1/e2e/keyring/(\\d{1,15})$": "reads the account's own keyring, sealed to its devices",
  "/api/sync/v1/grants/": "the prefix of the account's own agents' grants",
  "/api/sync/v1/grants/log": "reads the account's own agents' log",
  "/api/sync/v1/grants/([a-z2-7]{12})/(revoke|rotate)$": "the router's one pattern for both: rotate is sync.grant_rotate; revoke only takes access away",
  "/api/admin/client-floor": "always answers 503",
  // sharing
  "/api/admin/": "the prefix the router answers 404 under, past the grant and class routes",
  // the staff pages
  "/admin": "the staff pages' prefix: reads only, behind their own sign-in age (site/src/admin/server.ts FRESH_SECONDS)",
  "/admin/log?": "a link to the staff pages' own log, a read",
  "/admin/log?account=x&amp;": "a link to the staff pages' own log, a read",
  "/api/fund-dev/admin/": "the funding ledger's DEV operations, each signed with a key made for it; not in production",
};

const LOOKS = /key|token|grant|billing|member|delete|purge|pair|chain|admin|revoke|erase/i;
const PATH = /^\/(api|admin|auth|lti|remote|store|support|v1)\b\S*$/;
/** Not a server's routes: tests, generated files, types, and the pages a browser runs. */
const SKIP = /(^|\/)test[-.\/]|\.gen\.ts$|\.d\.ts$|^web\/cloud\/keys\/page\//;

/** A string expression's text, whole: a template's or a + chain's every literal part, with "x" for each value in it. */
function textOf(n) {
  if (ts.isParenthesizedExpression(n)) return textOf(n.expression);
  if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) return n.text;
  if (ts.isTemplateExpression(n)) return n.head.text + n.templateSpans.map((t) => textOf(t.expression) + t.literal.text).join("");
  if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.PlusToken) return textOf(n.left) + textOf(n.right);
  return "x";
}
/** The sensitive-looking paths a source names. */
export function pathsIn(path, text) {
  const out = [];
  const visit = (n) => {
    let s = null;
    const joined = (e) => ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.PlusToken;
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateExpression(n) || (joined(n) && !joined(n.parent))) s = textOf(n);
    else if (n.kind === ts.SyntaxKind.RegularExpressionLiteral) s = n.text.slice(1, n.text.lastIndexOf("/")).replace(/^\^/, "").replaceAll("\\/", "/");
    if (s !== null && PATH.test(s) && LOOKS.test(s)) out.push(s);
    ts.forEachChild(n, visit);
  };
  visit(ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true));
  return out;
}
/** A route's pattern as one path it takes: its groups, innermost first, left out if optional, else "x". */
function plain(pattern) {
  let s = pattern.replace(/\$$/, "");
  for (let was = ""; was !== s; ) (was = s, s = s.replace(/\((?:\?:)?[^()]*\)(\?)?(?:\{[^}]*\})?/, (_, optional) => (optional ? "" : "x")));
  return s;
}
/** Whether a path a source names (a path, a prefix, or a route's pattern) is one a sensitive action covers. */
const covered = (s) => SENSITIVE.some((a) => a.path.test(s) || a.path.test(plain(s)) || (/\/$/.test(s) && a.example.startsWith(s) && s.length > "/api/admin/".length));

const files = execFileSync("git", ["-C", root, "ls-files", "-co", "--exclude-standard", "web/cloud"], { encoding: "utf8" }).split("\n").filter((f) => /\.ts$/.test(f) && !SKIP.test(f));
const sources = files.flatMap((f) => { try { return [{ f, text: readFileSync(join(root, f), "utf8") }]; } catch { return []; } });

// ---- the census
{
  ok(sources.length > 100, "the census reads web/cloud's sources", sources.length);
  const named = new Set();
  for (const { f, text } of sources) for (const s of pathsIn(f, text)) {
    named.add(s);
    if (f === "web/cloud/auth/sensitive.ts" || Object.hasOwn(NOT_SENSITIVE, s)) continue;
    ok(covered(s), `${f}: the route ${s} looks sensitive: list it in web/cloud/auth/sensitive.ts SENSITIVE, or here in NOT_SENSITIVE with what it touches`);
  }
  for (const s of Object.keys(NOT_SENSITIVE)) {
    ok(named.has(s), `NOT_SENSITIVE lists ${s}, which no source names any more: remove it`);
    ok(!SENSITIVE.some((a) => a.path.test(s)), `${s} is in both lists`);
  }
  // (the gate is called by exactly the routers that serve the actions, once each; the grant is judged nowhere else but
  //  in the fleet's own check at the write)
  const calls = (re) => sources.filter(({ f }) => f !== "web/cloud/auth/sensitive.ts").flatMap(({ f, text }) => { const n = [...text.matchAll(re)].length; return n ? [`${f} ${n}`] : []; }).sort();
  const gates = calls(/\brequireFresh\(/g), judges = calls(/\bfreshCovers\(/g);
  ok(JSON.stringify(gates) === JSON.stringify(["web/cloud/fleet/pairing.ts 1", "web/cloud/fleet/person.ts 1", "web/cloud/share/grants.ts 1", "web/cloud/share/server.ts 1", "web/cloud/site/src/admin/lti.ts 1", "web/cloud/sync/server.ts 1"]), "requireFresh is called once in each router that serves a sensitive action", gates);
  ok(JSON.stringify(judges) === JSON.stringify(["web/cloud/auth/active-grants.ts 1", "web/cloud/fleet/person.ts 1", "web/cloud/share/server.ts 1", "web/cloud/sync/server.ts 1"]), "freshCovers is called only by the gate, the list of active grants, the fleet's check at the write (reauthCovers), the session's own answer (/api/share/session) and the key chain's add (E2E_DEVICE_ADD)", judges);
  // (the census on fixtures: each way of naming a new route is seen, and what isn't a route isn't)
  for (const src of ['if (p === "/api/x/v1/keys") {}', "if (p === `/api/x/v1/tokens`) {}", "p.startsWith(`/api/billing/${id}`)", "const path = `/api/projects/${projectId}/keys`;", "f(`/api/projects/${a}/files/${b}/purge?x=1`)", 'const path = "/api/projects/" + (id + "/members");', String.raw`/^\/api\/x\/([a-z]+)\/purge$/.exec(p)`, 'const P = "/admin/members";'])
    ok(pathsIn("x.ts", src).length === 1 && !covered(pathsIn("x.ts", src)[0]), `the census sees a new route: ${src}`, pathsIn("x.ts", src));
  for (const src of ['// "/api/x/keys"', 'say("/api/keys is a path")', 'if (p === "/api/x/v1/status") {}'])
    ok(pathsIn("x.ts", src).length === 0, `the census passes over: ${src}`, pathsIn("x.ts", src));
}

const asked = (method, account) => ({ method, headers: new Headers(account === undefined ? {} : { [ACCOUNT_HEADER]: account }) });
// ---- the gate, for every action in turn (a new one needs only its line in the table)
{
  const now = 1_800_000_000_000, H = 3600_000;
  ok(new Set(SENSITIVE.map((a) => a.id)).size === SENSITIVE.length, "every action has its own id");
  // (the table itself: a new, changed or removed action is a reviewed change here too)
  const table = SENSITIVE.map((a) => `${a.id} ${a.methods === "*" ? "*" : a.methods.join(",")} ${a.example} ${a.max_age_ms ?? "grant"}${a.names_account ? " named" : ""}`);
  const want = [
    "fleet.chain POST /api/fleet/v1/chain grant", "fleet.host_grant POST /api/fleet/v1/hosts/h1/grants grant", "fleet.pair_approve POST /api/fleet/v1/pairings/approve grant",
    "e2e.volume_key_put PUT /api/sync/v1/e2e/volume-key/v1 grant",
    "sync.delete POST /api/sync/v1/delete grant named", "sync.grant_make POST /api/sync/v1/grants grant named", "sync.grant_rotate POST /api/sync/v1/grants/abcdefghijkl/rotate grant named",
    "share.delete_everything POST /api/share/delete-everything grant named",
    "admin.grants * /api/admin/grants 300000", "admin.classes * /api/admin/classes 300000", "admin.lti POST /admin/lti/codes 300000",
  ];
  ok(JSON.stringify(table) === JSON.stringify(want), "SENSITIVE is exactly this table", table);
  for (const a of SENSITIVE) {
    const m = a.methods === "*" ? "GET" : a.methods[0], window = a.max_age_ms ?? FRESH_DEFAULT_MS;
    const gate = (reauthMs, freshUntil, method = m, path = a.example) => requireFresh(asked(method, a.names_account ? "me" : undefined), path, { reauthMs, freshUntil, accounts: ["me", "hash-of-me"] }, now);
    ok(sensitiveAction(m, a.example) === a && SENSITIVE.filter((b) => b.path.test(a.example)).length === 1, `${a.id}: its example is its own path, and no other action's`);
    ok(gate(now - window, now - window + FRESH_DEFAULT_MS) === null, `${a.id}: a sign-in exactly ${window} ms old, inside its grant, passes`);
    const stale = [
      ["never confirmed", null, null], ["confirmed, and no grant (End now)", now - 1000, null], ["no grant given at all", now - 1000, undefined],
      ["its grant ended a millisecond ago", now - FRESH_DEFAULT_MS - 1, now - 1], ["a grant past 72 hours", now - 1000, now - 1000 + FRESH_MAX_MS + 1],
      ["a sign-in past the skew ahead", now + FRESH_SKEW_MS + 1, now + FRESH_SKEW_MS + 1 + FRESH_DEFAULT_MS], ["a sign-in time that isn't a number", NaN, now + 1000],
    ];
    for (const [why, r, f] of stale) {
      const res = gate(r, f);
      const body = res && (await res.json());
      ok(res?.status === 401 && res.headers.get("cache-control") === "no-store" && JSON.stringify(body) === JSON.stringify({ error: "fresh_auth_required", action: a.id, max_age_ms: window, own_limit: a.max_age_ms !== undefined, reauth: "/auth/login?reauth=1" }), `${a.id}: ${why}: 401 fresh_auth_required, exactly`, body);
    }
    // (a long grant: 2 hours in, a fleet or key write passes, and an admin's action needs a new sign-in)
    ok((gate(now - 2 * H, now + 22 * H) === null) === (a.max_age_ms === undefined), `${a.id}: 2 hours into a 24-hour grant ${a.max_age_ms === undefined ? "passes" : "is refused"}`);
    if (a.max_age_ms !== undefined) ok(gate(now - window - 1, now + H)?.status === 401, `${a.id}: a sign-in ${window + 1} ms old is refused, whatever its grant`);
    // (the account the page showed: another's is refused before the sign-in is judged, so nobody is asked to confirm for
    //  it; either name of the session's own passes on; none at all is refused where the action asks for one)
    const as = async (account, fresh, action = a) => {
      const r = judge(action, asked(m, account), { reauthMs: fresh ? now - 1000 : null, freshUntil: fresh ? now + 1000 : null, accounts: ["me", "hash-of-me"] }, now);
      return r === null ? "passes" : `${r.status} ${(await r.json()).error}`;
    };
    const strict = { ...a, names_account: true }, loose = { ...a, names_account: undefined };
    for (const fresh of [true, false]) {
      const judged = fresh ? "passes" : "401 fresh_auth_required", when = fresh ? "a confirmed sign-in" : "a sign-in not confirmed";
      for (const wrong of ["another", "", "me, me", "ME"]) ok((await as(wrong, fresh)) === "409 account_mismatch", `${a.id}: ${when}, for the account ${JSON.stringify(wrong)}: 409 account_mismatch`, await as(wrong, fresh));
      for (const own of ["me", "hash-of-me"]) ok((await as(own, fresh, strict)) === judged && (await as(own, fresh, loose)) === judged, `${a.id}: ${when}, for ${own}: ${judged}`);
      ok((await as(undefined, fresh, strict)) === "400 account_required" && (await as(undefined, fresh, loose)) === judged, `${a.id}: ${when}, no account named: refused where the action asks for one, else ${judged}`);
    }
    if (a.methods !== "*") ok(gate(null, null, "GET") === null, `${a.id}: a read of the same path isn't the action`);
  }
  ok(requireFresh(asked("POST", "another"), "/api/fleet/v1/pairings/lookup", { reauthMs: null, freshUntil: null, accounts: ["me"] }, now) === null, "a path that isn't an action passes with no confirmed sign-in, whatever account it names");
  // (the other tests' sender, which names the account as a page does)
  const names = SENSITIVE.filter((a) => a.names_account);
  ok(sender.ACCOUNT_HEADER === ACCOUNT_HEADER && names.every((a) => a.methods.join() === "POST") && JSON.stringify(names.map((a) => String(a.path))) === JSON.stringify(sender.NAMED.map(String)), "dispatch-named.mjs names the account for exactly the actions that need it");
  // (what only takes access away never waits for a sign-in)
  for (const [m, p] of [["POST", "/api/sync/v1/grants/abcdefghijkl/revoke"], ["GET", "/api/sync/v1/grants/log"], ["POST", "/api/fleet/v1/host/revoke"], ["POST", "/api/remote/v1/revoke"]]) ok(sensitiveAction(m, p) === null, `${m} ${p} is no sensitive action`);
  ok(ADMIN_MAX_AGE_MS === 300_000 && SENSITIVE.filter((a) => a.id.startsWith("admin.")).every((a) => a.max_age_ms === ADMIN_MAX_AGE_MS), "every admin action needs a sign-in at most 5 minutes old");
  ok(FRESH_SKEW_MS === AUTH_SKEW_MS, "the skew is the fleet's");
  ok(freshCovers({ reauthMs: now, freshUntil: now }, now) && !freshCovers({ reauthMs: now, freshUntil: now }, now + 1), "a grant covers its last millisecond and no more");
}
console.log(failures ? `${failures} of ${count} failed` : `every check passed (${count})`);
process.exit(failures ? 1 : 0);
