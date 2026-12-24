// Built-in sign-in on the portable server, end to end over HTTP and sync sockets: no registration route, the first
// admin's one-time password and forced change, a pending session that reaches nothing else, the admin creating,
// resetting, disabling and enabling accounts (each ending the account's sessions and sockets first), the last admin
// kept, generic failures, the rate limits, cross-site refusals, concurrent forced changes with one winner, a sign-out
// with both cookies, an unbounded body refused, and client addresses behind one trusted proxy.
//
//   SAGEBRUSH_OVERLAY=worktree scripts/with-core.sh -- bun web/cloud/portable/test/auth-e2e.ts <run-dir>
import { startSyncServer } from "../sync-server";
import { PortableDiskBucket } from "../r2-disk";
import { bootstrap, byEmail, SESSIONS_MAX } from "../auth/store";
import { makeOtp, makeVerifier, normalizeOtp } from "../auth/password";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2];
if (!dir) throw new Error("usage: auth-e2e.ts <run-dir>");
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });

let failures = 0, count = 0;
const ok = (c: unknown, what: string) => {
  count++;
  if (!c) {
    failures++;
    console.log("FAIL", what);
  }
};

const PLAN = JSON.stringify({ storage_bytes: 5 * 2 ** 30, max_file_bytes: 50 * 2 ** 20, sync: { enabled: true, version_bytes: 1 << 20, read_bytes_per_day: 1 << 30 } });
// (a free port first: the site's origin, which every change must come from, is this server's own)
const port = await new Promise<number>((res) => {
  const l = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const p = l.port;
  l.stop(true);
  res(p);
});
const origin = `http://127.0.0.1:${port}`;
const s = await startSyncServer({
  port,
  dataDir: dir,
  stateDir: join(dir, "state"),
  bucket: new PortableDiskBucket(join(dir, "bucket")),
  auth: { mode: "builtin", origin },
  // (the trusted reverse proxy, as the server sees it: curl --interface 127.0.0.2 plays it below; every other client
  // here connects from 127.0.0.1)
  trustedProxy: "127.0.0.2",
  vars: { SESSION_KEY: "auth-e2e", DEFAULT_LIMITS: JSON.stringify({ storage_bytes: 5 * 2 ** 30, max_file_bytes: 50 * 2 ** 20 }), SYNC_PLAN: PLAN, SYNC_ADMIT: "all", SYNC_URL_KEY: "u", SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev-token" },
});
const db = s.d1.db;

const ADMIN = "admin@example.org";
const otp0 = makeOtp();
ok(bootstrap(db, ADMIN, await makeVerifier(normalizeOtp(otp0))), "the first admin is made once");
ok(!bootstrap(db, "second@example.org", await makeVerifier("x".repeat(20))), "a second bootstrap does nothing");

const at = (p: string) => new URL(p, origin).toString();
const cookieOf = (r: Response, name: string) => (r.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).find((c) => c.startsWith(name + "="));
const post = (p: string, fields: Record<string, string>, cookie = "", o = origin) =>
  fetch(at(p), { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded", origin: o, ...(cookie ? { cookie } : {}) }, body: new URLSearchParams(fields).toString() });
const get = (p: string, cookie = "", extra: Record<string, string> = {}) => fetch(at(p), { redirect: "manual", headers: { origin, ...(cookie ? { cookie } : {}), ...extra } });
// (a browser's navigation, as its own headers say: not a page's fetch)
const NAV = { "sec-fetch-mode": "navigate", accept: "text/html,application/xhtml+xml" };
const login = (email: string, password: string, cookie = "") => post("/auth/login", { email, password }, cookie);
const otpIn = async (r: Response) => (await r.text()).match(/class="otp">([0-9A-Z-]+)</)?.[1] ?? null;

// ---- no other way in
for (const [m, p] of [["POST", "/auth/register"], ["POST", "/auth/dev"], ["GET", "/auth/callback"], ["POST", "/auth/signup"], ["GET", "/auth/whatever"]] as const)
  ok((await fetch(at(p), { method: m, headers: { origin, "content-type": "application/json" }, body: m === "POST" ? JSON.stringify({ token: "dev-token", account_id: crypto.randomUUID() }) : undefined, redirect: "manual" })).status === 404, `${m} ${p} is 404: no registration, no DEV sign-in, no provider callback`);

// ---- the admin's first sign-in: the one-time password, then only the forced change
let r = await login(ADMIN, otp0.toLowerCase());
const pend = cookieOf(r, "__Host-sb_pending");
ok(r.status === 303 && r.headers.get("location") === "/auth/change-password" && pend && !cookieOf(r, "__Host-sb_session")?.split("=")[1], "the one-time password gives only a pending session and the change page");
ok(/SameSite=Strict/.test((r.headers.getSetCookie?.() ?? []).find((c) => c.startsWith("__Host-sb_pending=")) ?? ""), "the pending cookie is SameSite=Strict");
for (const p of ["/api/share/me", "/api/sync/v1/status", "/site-admin/accounts", "/"]) {
  // (a navigation goes to the change; a page's own request (an API call, a fetch) is a 401, as signed out, so the page
  // keeps its Sign in control)
  const x = await get(p, pend!, NAV);
  if (p.startsWith("/api/")) ok(x.status === 401, `a pending session reaches nothing else: ${p} is 401 even to a navigation (an API never redirects)`);
  else ok(x.status === 303 && x.headers.get("location") === `/auth/change-password?return=${encodeURIComponent(p)}`, `a pending session reaches nothing else: a navigation to ${p} goes to the change page, carrying it`);
  const y = await get(p, pend!);
  const body = y.status === 401 ? ((await y.json()) as { change?: string }) : null;
  ok(y.status === 401 && body?.change === "/auth/change-password", `…and a page's own request for ${p} gets 401 (JSON naming the change), never the site`);
}
ok((await fetch(at("/api/sync/v1/account"), { headers: { cookie: pend!, origin, upgrade: "websocket" } })).status === 403, "a pending session can't open a sync socket");
r = await post("/auth/change-password", { password: "short", confirm: "short" }, pend!);
ok(r.status === 200 && /at least 15/.test(await r.text()), "a short password is refused (at least 15 characters)");
r = await post("/auth/change-password", { password: "a".repeat(20), confirm: "b".repeat(20) }, pend!);
ok(/differ/.test(await r.text()), "two different passwords are refused");
const PW = "correct horse battery staple";
// (two changes at once with the same pending session: one wins)
const [c1, c2] = await Promise.all([post("/auth/change-password", { password: PW, confirm: PW }, pend!), post("/auth/change-password", { password: PW + "!", confirm: PW + "!" }, pend!)]);
const won = [c1, c2].filter((x) => x.headers.get("location") === "/" && cookieOf(x, "__Host-sb_session")?.split("=")[1]);
ok(won.length === 1, `two concurrent forced changes: exactly one wins (${won.length})`);
const adminCookie = cookieOf(won[0]!, "__Host-sb_session")!;
const adminPw = won[0] === c1 ? PW : PW + "!";
r = await get("/api/share/me", adminCookie);
const me = await r.json() as { account_id: string; limits: { storage_bytes: number } | null };
ok(r.status === 200 && me.limits?.storage_bytes === 5 * 2 ** 30, `the new session works: 5 GiB by default (${JSON.stringify(me.limits)})`);
ok((await post("/auth/change-password", { password: PW, confirm: PW }, pend!)).headers.get("location") === "/auth/login", "the pending session is used up");
ok(!(await login(ADMIN, otp0)).headers.get("location")?.includes("change-password"), "the one-time password no longer works");

// ---- back to the page that asked for the sign-in (?return=, a path on this site only)
{
  const RET = "/board/?doc=local:abc&x=1#cell-2";
  const page1 = await (await get(`/auth/login?return=${encodeURIComponent(RET)}`)).text();
  ok(page1.includes(`name="return" value="${RET.replace(/&/g, "&amp;")}"`), "the sign-in page keeps the page to return to");
  const r1 = await post("/auth/login", { email: ADMIN, password: adminPw, return: RET });
  ok(r1.status === 303 && r1.headers.get("location") === RET, `signing in returns to that page (${r1.headers.get("location")})`);
  await post("/auth/logout", {}, cookieOf(r1, "__Host-sb_session")!);
  // (and the paths that become another site's only once normalized: dot segments, plain or percent-encoded)
  const BAD = ["//evil.example/x", "https://evil.example/", "\\evil.example", "/\\evil.example", "/auth/logout", "javascript:alert(1)", "evil.example", "/a/..//evil.example/x", "/a/%2e%2e//evil.example/x", "/a/%2E%2E//evil.example/x", "/.//evil.example/x", "/a/b/../..//evil.example/x", "/x/../auth/logout", "/%2F%2Fevil.example/x", "/%2f%2fevil.example/x", "/a/..%2F%2Fevil.example/x", "/%5Cevil.example/x", "/\\\\evil.example/x"];
  for (const bad of BAD) {
    const pg = await (await get(`/auth/login?return=${encodeURIComponent(bad)}`)).text();
    const rb = await post("/auth/login", { email: ADMIN, password: adminPw, return: bad });
    ok(!pg.includes('name="return"') && rb.status === 303 && rb.headers.get("location") === "/", `return=${JSON.stringify(bad)} isn't kept: the sign-in ends on the home page`);
    await post("/auth/logout", {}, cookieOf(rb, "__Host-sb_session")!);
  }
  // (through a forced change: a new account's one-time password, the change, then the page)
  const made = await post("/site-admin/accounts", { email: "ret@example.org", action: "create" }, adminCookie);
  const otpR = await otpIn(made);
  const r2 = await post("/auth/login", { email: "ret@example.org", password: otpR!, return: RET });
  const pendR = cookieOf(r2, "__Host-sb_pending")!;
  ok(r2.headers.get("location") === `/auth/change-password?return=${encodeURIComponent(RET)}`, "a forced change first, carrying the page");
  // (a Sign in link followed while the change is pending: the page it came from is carried into the change)
  const viaLink = await get(`/auth/login?return=${encodeURIComponent(RET)}`, pendR, NAV);
  ok(viaLink.status === 303 && viaLink.headers.get("location") === `/auth/change-password?return=${encodeURIComponent(RET)}`, `a pending session following a Sign in link is sent to the change with its page (${viaLink.headers.get("location")})`);
  const viaBad = await get(`/auth/login?return=${encodeURIComponent("/a/..//evil.example/x")}`, pendR, NAV);
  ok(viaBad.headers.get("location") === "/auth/change-password", "…but never an off-site one");
  const PLAIN = "/board/?doc=local:abc&x=1";
  const direct = await get(PLAIN, pendR, NAV);
  ok(direct.status === 303 && direct.headers.get("location") === `/auth/change-password?return=${encodeURIComponent(PLAIN)}`, `a pending session navigating straight to a page is sent to the change with that page (${direct.headers.get("location")})`);
  const me401 = await get("/api/share/me", pendR);
  ok(me401.status === 401, "while the change is pending, /api/share/me is 401 (the page shows Sign in)");
  const page2 = await (await get(`/auth/change-password?return=${encodeURIComponent(RET)}`, pendR, NAV)).text();
  ok(page2.includes(`name="return" value="${RET.replace(/&/g, "&amp;")}"`), "the change page keeps it");
  const RPW = "another correct horse battery";
  const r3 = await post("/auth/change-password", { password: RPW, confirm: RPW, return: RET }, pendR);
  ok(r3.status === 303 && r3.headers.get("location") === RET && !!cookieOf(r3, "__Host-sb_session")?.split("=")[1], "after the change: signed in, back on that page");
  // (a page navigated to while the change is pending: the change ends on it)
  {
    const made3 = await post("/site-admin/accounts", { email: "ret3@example.org", action: "create" }, adminCookie);
    const r6 = await post("/auth/login", { email: "ret3@example.org", password: (await otpIn(made3))! });
    const p6 = cookieOf(r6, "__Host-sb_pending")!;
    const PAGE = "/board/?doc=local:xyz";
    const nav = await get(PAGE, p6, NAV);
    const carried = new URL(nav.headers.get("location")!, origin).searchParams.get("return");
    const PW3 = "a third correct horse battery";
    const r7 = await post("/auth/change-password", { password: PW3, confirm: PW3, return: carried ?? "" }, p6);
    ok(carried === PAGE && r7.status === 303 && r7.headers.get("location") === PAGE, `navigating straight to a page while pending: after the change, on that page (${r7.headers.get("location")})`);
  }
  // (the size bound: a return of RETURN_MAX bytes once form-encoded, all of it characters that encode to three bytes,
  // is kept and fits a sign-in form; one byte more is dropped)
  {
    const { RETURN_MAX, safeReturn } = await import("../auth/http.ts");
    const fill = (n: number) => "/" + "%25".repeat(n);
    let n = 0;
    while (encodeURIComponent(fill(n + 1)).length <= RETURN_MAX) n++;
    const atMax = fill(n), over = fill(n) + "a";
    ok(encodeURIComponent(atMax).length <= RETURN_MAX && safeReturn(atMax) === atMax && safeReturn(over + "%25") === null, `a return at the bound is kept (${encodeURIComponent(atMax).length} bytes form-encoded), one past it dropped`);
    const rmax = await post("/auth/login", { email: ADMIN, password: adminPw, return: atMax });
    ok(rmax.status === 303 && rmax.headers.get("location") === atMax, "…and a sign-in carrying it fits the form's limit, back to it");
    await post("/auth/logout", {}, cookieOf(rmax, "__Host-sb_session")!);
  }
  // (a normalized open redirect is dropped through the forced change too: at the sign-in, and at the change itself)
  const made2 = await post("/site-admin/accounts", { email: "ret2@example.org", action: "create" }, adminCookie);
  const r4 = await post("/auth/login", { email: "ret2@example.org", password: (await otpIn(made2))!, return: "/a/..//evil.example/x" });
  ok(r4.headers.get("location") === "/auth/change-password", `a normalized off-site return isn't carried into the change (${r4.headers.get("location")})`);
  const PW2 = "yet another correct horse battery";
  const r5 = await post("/auth/change-password", { password: PW2, confirm: PW2, return: "/a/%2e%2e//evil.example/x" }, cookieOf(r4, "__Host-sb_pending")!);
  ok(r5.status === 303 && r5.headers.get("location") === "/", `…nor honoured after the change (${r5.headers.get("location")})`);
}

// ---- generic failures and the limits
const wrong = await (await login(ADMIN, "not the password at all")).text();
const unknown = await (await login("nobody@example.org", "not the password at all")).text();
ok(wrong === unknown && /don&#39;t match|don't match/.test(wrong), "a wrong password and an unknown account fail the same way");
ok((await login("not an email", "x".repeat(20))).status === 200, "a malformed address fails the same way, without an error");
for (let i = 0; i < 10; i++) await login("victim@example.org", "guess " + i + "x".repeat(10));
ok((await login("victim@example.org", "guess again xxxxxxxx")).status === 429, "10 failures for one address lock it: the next attempt is refused (429), unknown address and all");
ok((await login(ADMIN, adminPw)).status === 303, "another address isn't locked by it");
// (a password just typed is a confirmed sign-in, for 15 minutes (cloud/auth/sensitive.ts); the window a page opens to
// confirm it ends on a page of its own, and the session this browser held is ended, as core's re-authentication does)
{
  const SES = "__Host-sb_session", rows = () => Number((db.query("SELECT COUNT(*) AS n FROM sessions").get() as { n: number }).n);
  const sessionNow = async (c: string) => { const r = await get("/api/share/session", c); return { status: r.status, ...((await r.json()) as { confirmed_ago_ms?: number | null; fresh_left_ms?: number }) }; };
  const kept = new Set((db.query("SELECT token_hash FROM sessions").all() as { token_hash: string }[]).map((x) => x.token_hash));
  const c0 = cookieOf(await login(ADMIN, adminPw), SES)!;
  const n0 = await sessionNow(c0);
  ok(n0.status === 200 && n0.confirmed_ago_ms! < 60_000 && n0.fresh_left_ms! > 13 * 60_000 && n0.fresh_left_ms! <= 15 * 60_000, "a password sign-in is confirmed for 15 minutes " + JSON.stringify(n0));
  db.query("UPDATE sessions SET reauth_ms = reauth_ms - 3600000, fresh_until = fresh_until - 3600000").run();
  ok((await sessionNow(c0)).fresh_left_ms === 0, "an hour later it isn't");
  const PID = "Ab0_-Ab0_-Ab0_-Ab0_-Ab";
  const form = await (await get(`/auth/login?reauth=1&popup=${PID}`, c0)).text();
  ok(/type="password"/.test(form) && /name="confirming" value="window"/.test(form) && !form.includes(PID), "signed in, the confirming window still asks for the password; the dialog's id isn't kept");
  ok(!/name="confirming"/.test(await (await get("/auth/login", c0)).text()), "an ordinary sign-in page isn't a confirming one");
  const before = rows();
  const bad = await post("/auth/login", { email: ADMIN, password: "not the password at all", confirming: "window" }, c0);
  ok(/name="confirming" value="window"/.test(await bad.text()) && !cookieOf(bad, SES) && rows() === before && (await sessionNow(c0)).fresh_left_ms === 0, "a wrong password confirms nothing, ends nothing, and asks again");
  const done = await post("/auth/login", { email: ADMIN, password: adminPw, confirming: "window" }, c0);
  const c1 = cookieOf(done, SES)!, said = await done.text();
  ok(done.status === 200 && /You can close this window/.test(said) && !/<script/.test(said) && (await sessionNow(c1)).fresh_left_ms! > 13 * 60_000, "the password again: confirmed, on a page that says to close the window");
  ok(rows() === before && (await sessionNow(c0)).status === 401, "the session it replaces is ended, so confirming often never reaches the limit on sessions");
  // ("Continue in this tab": the same, but back to the page; at the limit on sessions too, where an ordinary sign-in is refused)
  const tab = await (await get("/auth/login?reauth=1&return=%2Fagents%2F", c1)).text();
  ok(/name="confirming" value="tab"/.test(tab) && /name="return" value="\/agents\/"/.test(tab), "confirming in the page's own tab: the form says so and keeps the page to go back to");
  const mine = "account_id = (SELECT account_id FROM selfhost_accounts WHERE email_canon = ?)";
  const have = () => Number((db.query(`SELECT COUNT(*) AS n FROM sessions WHERE ${mine}`).get(ADMIN) as { n: number }).n);
  while (have() < SESSIONS_MAX) if (!cookieOf(await login(ADMIN, adminPw), SES)) break;
  ok(have() === SESSIONS_MAX && /too many devices/.test(await (await login(ADMIN, adminPw)).text()), "at the limit, another sign-in is refused");
  const back = await post("/auth/login", { email: ADMIN, password: adminPw, confirming: "tab", return: "/agents/" }, c1);
  let c2 = cookieOf(back, SES);
  ok(back.status === 303 && back.headers.get("location") === "/agents/" && !!c2 && have() === SESSIONS_MAX && (await sessionNow(c1)).status === 401 && (await sessionNow(c2!)).fresh_left_ms! > 13 * 60_000, "confirming in the tab at the limit: back to the page, confirmed, the session replaced");
  // (the account's list of confirmed sign-ins names the browser, as the sign-in's own request did)
  const named = await fetch(at("/auth/login"), { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded", origin, cookie: c2!, "user-agent": "Mozilla/5.0 (X11; Linux x86_64; rv:145.0) Gecko/20100101 Firefox/145.0" }, body: new URLSearchParams({ email: ADMIN, password: adminPw, confirming: "tab" }).toString() });
  c2 = cookieOf(named, SES);
  const listed = (await (await get("/api/share/fresh", c2)).json()) as { grants: { current: boolean; browser: string; factor: string }[] };
  ok(listed.grants[0]?.current && listed.grants[0].browser === "Firefox on Linux" && listed.grants[0].factor === "password", "the list of confirmed sign-ins shows this browser by its name", listed.grants[0]);
  const odd = await post("/auth/login", { email: ADMIN, password: adminPw, confirming: "1" }, c2);
  ok(/too many devices/.test(await odd.text()) && (await sessionNow(c2!)).status === 200, "any other word there is an ordinary sign-in");
  // (back as it was: the sessions made here gone, the others' sign-ins untouched)
  for (const { token_hash } of db.query("SELECT token_hash FROM sessions").all() as { token_hash: string }[]) if (!kept.has(token_hash)) db.query("DELETE FROM sessions WHERE token_hash = ?").run(token_hash);
}

// ---- cross-site
ok((await post("/auth/login", { email: ADMIN, password: adminPw }, "", "https://evil.example")).status === 403, "a sign-in from another origin is refused");
ok((await post("/site-admin/accounts", { email: "x@example.org", action: "create" }, adminCookie, "https://evil.example")).status === 403, "an admin change from another origin is refused");

// ---- the admin creates a user, who signs in and changes the password
const USER = "user@example.org";
r = await post("/site-admin/accounts", { email: USER, action: "create" }, adminCookie);
const otpU = await otpIn(r);
ok(r.status === 200 && otpU, "the admin creates an account and sees its one-time password once");
ok(!(await (await get("/site-admin/accounts", adminCookie)).text()).includes(otpU!), "the list never shows it again");
ok(byEmail(db, USER)?.must_change === true, "the new account must change its password");
// (a browser signed in as the admin can't take a pending session: it signs out first)
ok((await login(USER, otpU!, adminCookie)).status === 409, "with a live session in the browser, a one-time password gives no pending session (sign out first)");
r = await login(USER, otpU!);
const pendU = cookieOf(r, "__Host-sb_pending")!;
const UPW = "the user's own long password";
r = await post("/auth/change-password", { password: UPW, confirm: UPW }, pendU);
const userCookie = cookieOf(r, "__Host-sb_session")!;
ok((await get("/api/share/me", userCookie)).status === 200, "the user is signed in");
ok((await post("/site-admin/accounts", { email: "x2@example.org", action: "create" }, userCookie)).headers.get("location") === "/auth/login", "a non-admin can't use the admin page");

// ---- a sync socket, then a reset: the socket and the session end first
r = await post("/api/sync/v1/enable", {}, userCookie);
const en = await fetch(at("/api/sync/v1/enable"), { method: "POST", headers: { cookie: userCookie, origin, "content-type": "application/json" }, body: "{}" });
ok(en.status === 200, `the user turns sync on (${en.status})`);
const ws = new WebSocket(at("/api/sync/v1/account").replace("http", "ws"), { headers: { cookie: userCookie, origin } } as never);
const closed = new Promise<number>((res) => ws.addEventListener("close", (e) => res((e as CloseEvent).code)));
await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
ok(ws.readyState === 1, "the user's sync socket is open");
r = await post("/site-admin/accounts", { email: USER, action: "reset" }, adminCookie);
const otpU2 = await otpIn(r);
ok(otpU2 && otpU2 !== otpU, "a reset gives a fresh one-time password");
const code = await Promise.race([closed, new Promise((res) => setTimeout(() => res("timeout"), 5000))]);
ok(code === 4401, `the reset ended the user's sync socket (${code})`);
ok((await get("/api/share/me", userCookie)).status === 401, "and the user's session");
ok(!(await login(USER, UPW)).headers.get("location")?.startsWith("/"), "the old password no longer works");
ok((await login(USER, otpU2!)).headers.get("location") === "/auth/change-password", "the new one-time password leads to a forced change");

// ---- disable and enable
r = await login(ADMIN, adminPw);
const admin2 = cookieOf(r, "__Host-sb_session")!;
await post("/site-admin/accounts", { email: USER, action: "disable" }, admin2);
ok(byEmail(db, USER)?.status === "disabled", "disabled");
ok((await login(USER, otpU2!)).status === 200, "a disabled account can't sign in (the same refusal)");
await post("/site-admin/accounts", { email: USER, action: "enable" }, admin2);
ok(byEmail(db, USER)?.status === "active", "enabled again");

// ---- the last admin
r = await post("/site-admin/accounts", { email: ADMIN, action: "disable" }, admin2);
ok(/last active admin/.test(await r.text()) && byEmail(db, ADMIN)?.status === "active", "the last active admin can't be disabled");
r = await post("/site-admin/accounts", { email: ADMIN, action: "demote" }, admin2);
ok(/last active admin/.test(await r.text()) && byEmail(db, ADMIN)?.role === "admin", "nor demoted");

// ---- an expired one-time password
r = await post("/site-admin/accounts", { email: "late@example.org", action: "create" }, admin2);
const otpLate = await otpIn(r);
db.query("UPDATE selfhost_accounts SET otp_expires = ? WHERE email_canon = 'late@example.org'").run(Math.floor(Date.now() / 1000) - 1);
const lateR = await login("late@example.org", otpLate!);
ok(lateR.headers.get("location") !== "/auth/change-password" && /don&#39;t match|don't match/.test(await lateR.text()), "an expired one-time password is refused like a wrong password (counted, the same answer), before any issuance");

// ---- pending sign-out
r = await login(USER, otpU2!);
const pend3 = cookieOf(r, "__Host-sb_pending")!;
r = await post("/auth/logout", {}, pend3);
ok(r.status === 303 && (r.headers.getSetCookie?.() ?? []).some((c) => c.startsWith("__Host-sb_pending=;")), "a pending sign-out clears the pending cookie");
ok((await post("/auth/change-password", { password: UPW, confirm: UPW }, pend3)).headers.get("location") === "/auth/login", "and the pending session is gone");

// ---- a sign-out carrying both a normal and a pending cookie: core's sign-out (sockets revoked first), both cleared
{
  r = await post("/site-admin/accounts", { email: "both@example.org", action: "create" }, admin2);
  const o1 = await otpIn(r);
  r = await login("both@example.org", o1!);
  const p1 = cookieOf(r, "__Host-sb_pending")!;
  const BPW = "both cookies password!!";
  r = await post("/auth/change-password", { password: BPW, confirm: BPW }, p1);
  const n = cookieOf(r, "__Host-sb_session")!;
  const en2 = await fetch(at("/api/sync/v1/enable"), { method: "POST", headers: { cookie: n, origin, "content-type": "application/json" }, body: "{}" });
  const ws2 = new WebSocket(at("/api/sync/v1/account").replace("http", "ws"), { headers: { cookie: n, origin } } as never);
  const closed2 = new Promise<number>((res) => ws2.addEventListener("close", (e) => res((e as CloseEvent).code)));
  await new Promise((res, rej) => { ws2.addEventListener("open", res); ws2.addEventListener("error", rej); });
  ok(en2.status === 200 && ws2.readyState === 1, "an account with a normal session and an open sync socket");
  r = await post("/site-admin/accounts", { email: "both2@example.org", action: "create" }, admin2);
  const o2 = await otpIn(r);
  const p2 = cookieOf(await login("both2@example.org", o2!), "__Host-sb_pending")!;
  r = await post("/auth/logout", {}, `${n}; ${p2}`);
  const sc = r.headers.getSetCookie?.() ?? [];
  const cleared = (name: string) => sc.some((c) => c.startsWith(name + "=;") || (c.startsWith(name + "=") && /Max-Age=0\b/i.test(c)));
  ok(cleared("__Host-sb_session") && cleared("__Host-sb_pending"), `the sign-out clears both cookies (${sc.map((c) => c.split(";")[0]).join(" | ")})`);
  const code2 = await Promise.race([closed2, new Promise((res) => setTimeout(() => res("timeout"), 5000))]);
  ok(code2 === 4401, `…and core's sign-out revoked the session's sync socket (${code2})`);
  ok((await get("/api/share/me", n)).status === 401, "…and ended the normal session");
  ok((await post("/auth/change-password", { password: BPW, confirm: BPW }, p2)).headers.get("location") === "/auth/login", "…and the pending session");
}

// ---- a body without a length, far past the bound: answered without being buffered (a raw chunked upload that
// keeps sending until the answer comes)
{
  const { connect } = await import("node:net");
  const out = await new Promise<{ head: string; sent: number }>((res) => {
    const c = connect(port, "127.0.0.1");
    let got = "", sent = 0, done = false;
    const finish = () => {
      if (done) return;
      done = true;
      c.destroy();
      res({ head: got.split("\r\n")[0], sent });
    };
    c.on("data", (d) => {
      got += d.toString("latin1");
      if (got.includes("\r\n\r\n")) finish();
    });
    c.on("error", finish);
    c.on("close", finish);
    const chunk = Buffer.concat([Buffer.from("10000\r\n"), Buffer.alloc(0x10000, 97), Buffer.from("\r\n")]);
    const pump = () => {
      while (!done && sent < 64 << 20) {
        sent += 0x10000;
        if (!c.write(chunk)) return void c.once("drain", pump);
      }
    };
    c.write(`POST /auth/login HTTP/1.1\r\nhost: 127.0.0.1:${port}\r\norigin: ${origin}\r\ncontent-type: application/x-www-form-urlencoded\r\ntransfer-encoding: chunked\r\n\r\n`);
    pump();
    setTimeout(finish, 20_000);
  });
  ok(/^HTTP\/1\.1 200/.test(out.head) && out.sent < 64 << 20, `a chunked sign-in form that never ends: answered (${out.head}) after ${(out.sent / 2 ** 20).toFixed(1)} MiB sent, not read to its end`);
}

// ---- behind the trusted proxy (127.0.0.2 here): its last X-Forwarded-For entry is the client; nobody else's header counts
{
  // (curl as a separate process, awaited: this process is also the server, so it must not block)
  const viaProxy = async (xff: string, email: string, password: string) => {
    const p = Bun.spawn(["curl", "-s", "-o", "/dev/null", "-w", "%{http_code}", "--interface", "127.0.0.2", "-H", `origin: ${origin}`, "-H", `x-forwarded-for: ${xff}`,
      "-H", "content-type: application/x-www-form-urlencoded", "--data", new URLSearchParams({ email, password }).toString(), at("/auth/login")]);
    return Number(await new Response(p.stdout).text());
  };
  const attacker = "203.0.113.66", other = "203.0.113.77";
  for (let i = 0; i < 30; i++) await viaProxy(`10.0.0.${i}, ${attacker}`, `guess${i}@example.org`, "wrong password " + i);
  ok(await viaProxy(attacker, "guess99@example.org", "wrong password again") === 429, "30 failures from one client behind the proxy lock that client");
  ok(await viaProxy(other, ADMIN, adminPw) === 303, "another client behind the same proxy isn't locked by it");
  ok(await viaProxy(`${other}, ${attacker}`, ADMIN, adminPw) === 429, "the locked client can't escape by naming another address first (only the proxy's own entry counts)");
  const direct = (xff: string, email: string, password: string) => fetch(at("/auth/login"), { method: "POST", redirect: "manual", headers: { origin, "content-type": "application/x-www-form-urlencoded", "x-forwarded-for": xff }, body: new URLSearchParams({ email, password }).toString() });
  for (let i = 0; i < 30; i++) await direct(`198.51.100.${i}`, `direct${i}@example.org`, "wrong direct " + i);
  ok((await direct("203.0.113.99", ADMIN, adminPw)).status === 429, "a direct client's X-Forwarded-For is ignored: its failures count against its own address, whatever it claims");
  ok(await viaProxy("203.0.113.99", ADMIN, adminPw) === 303, "…so the address it claimed isn't locked");
}

ws.close();
s.server.stop(true);
console.log(`${count - failures}/${count} checks passed`);
process.exit(failures ? 1 : 0);
