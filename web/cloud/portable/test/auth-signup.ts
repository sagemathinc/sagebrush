// Sign-up on a self-hosted site (web/cloud/portable/auth/, the config's `signup`), through handleAuth on a real share
// database: off, there is no such page and no link to it; on, a person makes a user account (never an admin's), is
// signed in with it at once, comes back to the page they were on, and signs in again with its password; an address
// that has an account in any state (invited, disabled) is refused and that account left as it was; a bad address,
// name or password is said, with what was typed kept but never a password; another origin is refused; a browser that
// is signed in signs out first; a source address and the site are bounded, and no one's sign-in is locked by it.
//   SAGEBRUSH_OVERLAY=worktree scripts/with-core.sh -- bun web/cloud/portable/test/auth-signup.ts <run-dir>
import { Database } from "bun:sqlite";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { migrate, ownMigrations, type Migration } from "../migrate";
import { bootstrap, byEmail, insertAccount, liveSession } from "../auth/store";
import { admitSignup, blocked, SIGNUP_ADDRESS, SIGNUP_GLOBAL } from "../auth/limits";
import { makeVerifier } from "../auth/password";
import { handleAuth, type AuthDeps } from "../auth/http";
import { migrations } from "../../share/migrations.mjs";

const dir = process.argv[2];
if (!dir) throw new Error("usage: auth-signup.ts <run-dir>");
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
let failures = 0, count = 0;
const ok = (c: unknown, what: string) => { count++; if (!c) { failures++; console.log("FAIL", what); } };

const db = new Database(join(dir, "share.sqlite"), { create: true });
migrate(db, [{ prefix: "share", files: migrations() as Migration[] }, { prefix: "selfhost", files: ownMigrations(join(import.meta.dir, "..", "auth", "migrations")) }]);
bootstrap(db, "admin@example.org", await makeVerifier("first admin password!!"));

const origin = "https://site.example";
let addr = "192.0.2.1";
const deps = (signup: boolean): AuthDeps => ({ db, revoke: async () => {}, origin, addr: () => addr, signup, next: async () => new Response("core") });
const req = (m: string, p: string, fields?: Record<string, string>, cookie = "", o = origin) => new Request(origin + p, {
  method: m, headers: { origin: o, ...(cookie ? { cookie } : {}), ...(fields ? { "content-type": "application/x-www-form-urlencoded" } : {}) }, body: fields ? new URLSearchParams(fields).toString() : undefined });
const on = async (...a: Parameters<typeof req>) => (await handleAuth(req(...a), deps(true)))!;
const off = async (...a: Parameters<typeof req>) => (await handleAuth(req(...a), deps(false)))!;
const session = (r: Response) => r.headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => /^__Host-sb_session=./.test(c)) ?? "";
const accounts = () => (db.query("SELECT COUNT(*) AS n FROM selfhost_accounts").get() as { n: number }).n;
const PW = "a long enough password";
const ada = { name: "Ada Lovelace", email: "Ada@Example.org", password: PW, confirm: PW };

// ---- off (as every site is unless it says otherwise)
ok((await off("GET", "/auth/signup")).status === 404 && (await off("POST", "/auth/signup", ada)).status === 404 && accounts() === 1, "off: no page, and nothing is made");
ok(!(await (await off("GET", "/auth/login")).text()).includes("/auth/signup"), "off: Sign in doesn't offer it");

// ---- on
const RET = "/agents/?ui=next&a=1";
ok((await (await on("GET", `/auth/login?return=${encodeURIComponent(RET)}`)).text()).includes(`/auth/signup?return=${encodeURIComponent(RET)}`), "on: Sign in offers it, and keeps the page to come back to");
// (a button's size and shape, under a line of its own, on both pages: a small link at the foot was missed)
for (const [at, to, says] of [["/auth/login", "/auth/signup", "Create an account"], ["/auth/signup", "/auth/login", "Sign in"]]) {
  const h = await (await on("GET", at)).text();
  ok(new RegExp(`<div class="alt"><p>[^<]+</p><a href="${to}">${says}</a></div>`).test(h) && /\.go,\.alt a\{display:block;width:100%/.test(h), `${at}: the way to ${to} is a full-width button`);
}
let r = await on("GET", `/auth/signup?return=${encodeURIComponent(RET)}`);
let html = await r.text();
ok(r.status === 200 && html.includes(`name="return" value="${RET.replace(/&/g, "&amp;")}"`) && /no-store/.test(r.headers.get("cache-control") ?? "") && /default-src 'none'/.test(r.headers.get("content-security-policy") ?? ""), "its form, with the page to come back to; never cached, under the sign-in pages' CSP");
r = await on("POST", "/auth/signup", { ...ada, return: RET });
const mine = session(r), who = liveSession(db, mine.split("=")[1]);
const x = byEmail(db, "ada@example.org")!;
ok(r.status === 303 && r.headers.get("location") === RET && who?.account === x?.account_id, "made, signed in with it, and back on the page");
ok(x.role === "user" && x.status === "active" && !x.must_change, "a user, active, with nothing to change");
ok((db.query("SELECT name FROM accounts WHERE account_id = ?").get(x.account_id) as { name: string }).name === "Ada Lovelace", "with the name given");
ok(/HttpOnly/.test(r.headers.getSetCookie()[0]) && /Secure/.test(r.headers.getSetCookie()[0]), "its cookie Secure and HttpOnly");
r = await on("POST", "/auth/login", { email: "ada@example.org", password: PW });
ok(r.status === 303 && session(r), "its password signs in afterwards");
ok((db.query("SELECT COUNT(*) AS n FROM selfhost_audit WHERE action = 'signup' AND target = 'ada@example.org'").get() as { n: number }).n === 1, "on the site's record");
r = await on("POST", "/auth/signup", { ...ada, email: "admin2@example.org", role: "admin", action: "create-admin" });
ok(byEmail(db, "admin2@example.org")?.role === "user", "never an admin, whatever the form carries");
r = await on("POST", "/auth/signup", { ...ada, email: "away@example.org", return: "https://evil.example/" });
ok(r.headers.get("location") === "/", "never sent to another site");
{
  // (every field at its limit, almost every byte percent-encoded: the form is still read)
  const long = "\u6f22".repeat(341) + "a", long2 = "\u5b57".repeat(341) + "b", email = `${"a".repeat(64)}@${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(61)}`;
  const f = { name: "\u6f22".repeat(100), email, password: long, confirm: long, return: "/" + "%25".repeat(200) };
  r = await on("POST", "/auth/signup", f);
  const s = session(r);
  ok(Buffer.byteLength(long) === 1024 && email.length === 254 && r.status === 303 && s && r.headers.get("location") === f.return, `a password of 1,024 bytes that aren't ASCII, with every other field at its limit: made (${r.status})`);
  r = await on("POST", "/auth/password", { current: long, password: long2, confirm: long2 }, s);
  ok(s && r.status === 303 && session(await on("POST", "/auth/login", { email, password: long2 })), `...and changed for another as long, which signs in (${r.status})`);
}

// ---- an address that has an account: refused, the account as it was
insertAccount(db, { email: "invited@example.org", role: "user", actor: "test", v: null });
insertAccount(db, { email: "off@example.org", role: "admin", actor: "test", v: await makeVerifier("somebody else's password") });
db.query("UPDATE selfhost_accounts SET status = 'disabled' WHERE email_canon = 'off@example.org'").run();
for (const e of ["ada@example.org", " ADA@example.ORG ", "invited@example.org", "off@example.org", "admin@example.org"]) {
  const c = e.trim().toLowerCase(), before = JSON.stringify(byEmail(db, c), (_k, v) => (v instanceof Uint8Array ? Buffer.from(v).toString("hex") : v)), n = accounts();
  r = await on("POST", "/auth/signup", { name: "Mallory", email: e, password: "mallory's own password", confirm: "mallory's own password" });
  ok(!session(r) && accounts() === n && before === JSON.stringify(byEmail(db, c), (_k, v) => (v instanceof Uint8Array ? Buffer.from(v).toString("hex") : v)) && /has an account here already/.test(await r.text()), `${c} has an account: refused, nothing of it changed`);
}

// ---- what's wrong is said; what was typed is kept, but never a password
const n0 = accounts();
for (const [what, f, says] of [
  ["not an address", { ...ada, email: "ada" }, /isn&#39;t an email address/], ["a short password", { ...ada, email: "b@example.org", password: "short", confirm: "short" }, /The password needs/],
  ["two passwords", { ...ada, email: "b@example.org", confirm: PW + "x" }, /two passwords differ/], ["a name with a bidi override", { ...ada, email: "b@example.org", name: "Ada\u202Egro" }, /one line of plain text/],
  ["a long name", { ...ada, email: "b@example.org", name: "x".repeat(101) }, /at most 100/], ["a name of two lines", { ...ada, email: "b@example.org", name: "Ada\nAdmin" }, /one line of plain text/],
] as [string, Record<string, string>, RegExp][]) {
  r = await on("POST", "/auth/signup", f); html = await r.text();
  ok(says.test(html) && !session(r) && !html.includes(f.password) && html.includes(`value="${f.email}"`), `${what}: said, the address kept, the password not`);
}
html = await (await on("POST", "/auth/signup", { ...ada, email: "b@example", name: `"><script>alert(1)</script>` })).text();
ok(!html.includes("<script>") && html.includes("&lt;script&gt;"), "what's typed is text in the page, never markup");
ok((await on("POST", "/auth/signup", { ...ada, email: "c@example.org" }, "", "https://evil.example")).status === 403, "another origin's form is refused");
ok((await on("POST", "/auth/signup", { ...ada, email: "c@example.org" }, mine)).status === 409, "a signed-in browser signs out first");
r = await on("GET", "/auth/signup?return=%2Fx", undefined, mine);
ok(r.status === 303 && r.headers.get("location") === "/x", "…and its link goes back to the page");
ok(accounts() === n0, "none of these made an account");

// ---- bounded, per source address and on the site, apart from sign-in
addr = "192.0.2.9";
for (let i = 0; i < SIGNUP_ADDRESS; i++) admitSignup(db, addr);
r = await on("POST", "/auth/signup", { ...ada, email: "late@example.org" });
ok(r.status === 429 && !byEmail(db, "late@example.org"), "past its count, a source address makes no more");
ok(!blocked(db, "ada@example.org", addr) && session(await on("POST", "/auth/login", { email: "ada@example.org", password: PW })), "sign-in from there still works");
addr = "192.0.2.10";
ok(session(await on("POST", "/auth/signup", { ...ada, email: "other@example.org" })), "another address still can");
const at = db.query("SELECT count FROM selfhost_failures WHERE k = 'sg'");
const g0 = (at.get() as { count: number }).count;
ok(!admitSignup(db, "192.0.2.9") && (at.get() as { count: number }).count === g0, "a refused address doesn't use up the site's share");
db.query("UPDATE selfhost_failures SET count = ? WHERE k = 'sg'").run(SIGNUP_GLOBAL);
ok(!admitSignup(db, "192.0.2.11"), "the site's own count holds for a new address");
db.query("UPDATE selfhost_failures SET window_start = window_start - 1000").run();
ok(admitSignup(db, "192.0.2.9") && (at.get() as { count: number }).count === 1, "a new window starts the counts again");

console.log(`${count - failures} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
