// ci: web-sync.12 order=71 chrome runner=bun
// The sign-in dialog in a real browser (web/auth-client/dialog.ts, request.ts), through the Sync panel's "Delete my synced data"
// (web/workspace/sync-panel.ts): the page has cross-origin-opener-policy: same-origin, the sign-in window goes to another
// site and back, and ends on the real landing page (confirmed.ts); the server judges with the real gate
// (sensitive.ts judge).  What sign-in itself does is test-identity.mjs's.
//   CHROME=chromium bun web/cloud/auth/test-dialog.mjs
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort } from "../../test-port.mjs";
import { confirmedPage, FRESH_CHANNEL } from "./confirmed.ts";
import { ACCOUNT_HEADER as SERVER_HEADER, freshCovers, judge } from "./sensitive.ts";
import { browserOf, FRESH_CHOICES } from "./fresh-grant.ts";
import { Database } from "bun:sqlite";
import { handleGrants } from "./active-grants.ts";
import { ACCOUNT_HEADER, CHANNEL } from "../../auth-client/request.ts";
import { DURATIONS } from "../../auth-client/dialog.ts";

let count = 0, failures = 0;
const ok = (c, what, got) => { count++; if (!c) { failures++; console.log("FAIL " + what + (got === undefined ? "" : ": " + JSON.stringify(got))); } };
ok(ACCOUNT_HEADER === SERVER_HEADER && CHANNEL === FRESH_CHANNEL, "the page and the server name the header and the channel alike");
ok(JSON.stringify(DURATIONS.map(([v]) => v || "default")) === JSON.stringify(Object.keys(FRESH_CHOICES)), "the dialog offers the server's durations");

const A = "5c5c5c5c-0001-45c5-85c5-5c5c5c5c5c01", B = "5c5c5c5c-0002-45c5-85c5-5c5c5c5c5c02";
const hash = (id) => createHash("sha256").update("sagebrush-account\n" + id).digest("hex");
const DELETE = { id: "sync.delete", methods: ["POST"], path: /./, example: "", names_account: true };
// the site's state: who is signed in, and how freshly; who the provider's next sign-in is
const S = { who: A, reauthMs: null, freshUntil: null, next: A, posts: [], ran: [], logins: [] };
const reset = () => Object.assign(S, { who: A, reauthMs: null, freshUntil: null, next: A, posts: [], ran: [], logins: [] });
const confirmAs = (id) => Object.assign(S, { who: id, reauthMs: Date.now(), freshUntil: Date.now() + 900_000 });

const site = mkdtempSync(join(tmpdir(), "sb-dialog-")), here = dirname(fileURLToPath(import.meta.url));
writeFileSync(join(site, "entry.ts"), `export * from ${JSON.stringify(join(here, "../../workspace/index.ts"))};\nexport { openDialog } from ${JSON.stringify(join(here, "../../auth-client/dialog.ts"))};\nexport { openAccountDialog } from ${JSON.stringify(join(here, "../../workspace/account.ts"))};\n`);
execFileSync("bun", ["build", join(site, "entry.ts"), "--outdir", site, "--entry-naming", "ws.js", "--target", "browser", "--format", "esm"], { stdio: "ignore" });
const page = `<!doctype html><meta charset="utf-8"><title>dialog</title><div id="panel"></div><script type="module">
import * as W from "/ws.js";
window.openDialog = W.openDialog;
window.account = () => W.openAccountDialog({ email: "a@example.org", id: ${JSON.stringify(A)} });
window.draw = async () => {
  window.section?.dispose();
  localStorage.clear();
  const w = await W.Workspace.open({ name: "ws-d-" + Math.random().toString(36).slice(2), mainName: "main-d-" + Math.random().toString(36).slice(2) });
  const el = document.getElementById("panel");
  el.replaceChildren();
  window.section = W.syncSection(w, el, { say() {}, fail(e) { throw e; }, usage: () => w.usage(), confirm: () => false, prompt: () => "delete" });
};
window.button = (re, root = document) => [...root.querySelectorAll("button")].find((b) => re.test(b.textContent) && !b.disabled);
window.ready = true;
</script>`;
// the account's sessions, for "Security actions allowed": the real routes over SQLite
const db = new Database(":memory:");
db.run("CREATE TABLE sessions (token_hash TEXT, account_id TEXT, kind TEXT, expires INTEGER, abs_expires INTEGER, reauth_ms INTEGER, fresh_until INTEGER, fresh_factor TEXT, fresh_ua TEXT)");
const d1 = { prepare: (sql) => ({ bind: (...v) => ({ all: async () => ({ results: db.query(sql).all(...v) }), run: async () => ({ meta: { changes: db.query(sql).run(...v).changes } }) }) }) };
const G = { off: false, ends: 0 };
const grant = (h, account, kind, leftMs, factor, ua) => { const s = Math.floor(Date.now() / 1000); db.run("INSERT INTO sessions VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", [h, account, kind, s + 9e5, s + 9e5, Date.now() - 120_500, Date.now() + leftMs, factor, browserOf(ua)]); };
let origin, provider;
const send = async (res, r) => { const h = Object.fromEntries(r.headers); res.writeHead(r.status, { "cross-origin-opener-policy": "same-origin", ...h }); res.end(Buffer.from(await r.arrayBuffer())); };
const server = createServer((req, res) => void (async () => {
  const u = new URL(req.url, "http://x"), p = u.pathname;
  let body = "";
  for await (const c of req) body += c;
  const status = { available: true, state: "active", generation: 1, limit_bytes: 1000, used_bytes: 1, account: hash(S.who) };
  if (p === "/") return send(res, new Response(page, { headers: { "content-type": "text/html" } }));
  if (p === "/ws.js") return send(res, new Response(readFileSync(join(site, "ws.js")), { headers: { "content-type": "text/javascript" } }));
  if (p === "/api/share/me") return send(res, Response.json({ account_id: S.who }));
  if (p === "/api/sync/v1/status") return send(res, Response.json(status));
  if (p === "/api/share/session") return send(res, Response.json({ account_id: S.who, account: hash(S.who), confirmed_ago_ms: S.reauthMs === null ? null : Date.now() - S.reauthMs, fresh_left_ms: freshCovers(S, Date.now()) ? S.freshUntil - Date.now() : 0 }));
  if (p === "/api/sync/v1/delete") {
    S.posts.push(req.headers[ACCOUNT_HEADER] ?? null);
    const no = judge(DELETE, { method: req.method, headers: new Headers(req.headers) }, { ...S, accounts: [S.who, hash(S.who)] }, Date.now());
    if (no) return send(res, no);
    S.ran.push(S.who);
    return send(res, Response.json({ state: "deleting" }, { status: 202 }));
  }
  if (p.startsWith("/api/share/fresh")) {
    if (G.down && req.method === "GET") return send(res, new Response("", { status: 503 }));
    if (G.off) return send(res, new Response("", { status: 404 }));
    if (req.method === "POST") G.ends++;
    const r = await handleGrants(new Request("http://x" + req.url, { method: req.method, headers: req.headers, ...(body ? { body } : {}) }), p, { db: d1, id: S.who, account: hash(S.who), session: "h1", now: Date.now(), sha256Hex: async (s) => createHash("sha256").update(s).digest("hex") });
    return send(res, r);
  }
  if (p === "/auth/login") { S.logins.push(u.search); return send(res, new Response(null, { status: 302, headers: { location: `${provider}/authorize?state=${u.searchParams.get("popup") ?? ""}` } })); }
  if (p === "/auth/callback") { confirmAs(S.next); return send(res, await confirmedPage(u.searchParams.get("state"), new Headers())); }
  send(res, new Response("", { status: 404 }));
})());
// (the sign-in provider: another site, with no opener policy, whose own page goes on to the callback)
const other = createServer((req, res) => { const st = new URL(req.url, "http://x").searchParams.get("state"); res.writeHead(200, { "content-type": "text/html" }); res.end(`<!doctype html><title>provider</title><script>location.href=${JSON.stringify(origin + "/auth/callback?state=" + st)}</script>`); });
for (const s of [server, other]) await new Promise((r) => s.listen(0, "127.0.0.1", r));
origin = `http://localhost:${server.address().port}`;
provider = `http://127.0.0.1:${other.address().port}`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 20_000) => { const t = Date.now(); for (;;) { if (await f()) return true; if (Date.now() - t > ms) return false; await sleep(25); } };
const profile = mkdtempSync(join(tmpdir(), "sb-dialog-chrome-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
try {
  const port = await devtoolsPort(profile);
  const pages = async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter((t) => t.type === "page");
  await until(async () => (await pages().catch(() => [])).length > 0);
  const ws = new WebSocket((await pages())[0].webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const waiting = new Map(), errors = [];
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { waiting.get(m.id)?.(m.result ?? m.error); waiting.delete(m.id); } else if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails?.exception?.description); };
  const cdp = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  // (each expression runs as a person's own click would: a window may open)
  const ev = async (expression) => { const r = await cdp("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 900)); return r.result?.value; };
  await cdp("Runtime.enable");
  await cdp("Page.enable");
  await cdp("Page.navigate", { url: origin + "/" });
  ok(await until(() => ev("window.ready === true").catch(() => false)), "the page is ready");
  await ev("window.stayed = true");
  const dialog = () => ev("document.querySelector('dialog')?.open === true");
  const text = () => ev("document.getElementById('panel').textContent");
  const click = (re, root = "document") => ev(`button(${re}, ${root}).click()`);
  /** the panel drawn afresh, and Delete clicked in it: the dialog is up, and the server refused once */
  const start = async (what) => {
    reset();
    await ev("draw()");
    ok(await until(() => ev("!!button(/Delete my synced data/)")), `${what}: Delete is offered`);
    await click(/Delete my synced data/);
    ok((await until(dialog)) && S.posts.length === 1 && S.posts[0] === hash(A) && S.ran.length === 0, `${what}: the dialog opens; the one request named the page's account and did nothing`, S);
  };

  await start("cancel");
  await click(/^Cancel$/, "document.querySelector('dialog')");
  ok((await until(async () => /Nothing was deleted/.test(await text()))) && !(await dialog()) && S.posts.length === 1 && S.ran.length === 0, "cancel: the panel says nothing was deleted, and nothing is sent", [await text(), S]);

  await start("confirm");
  ok(await ev("(() => { const d = document.querySelector('dialog'), s = d.querySelector('select'); s.value = '24h'; s.dispatchEvent(new Event('change')); return new URL(d.querySelector('a').href).search; })()") === "?reauth=1&fresh=24h&return=%2F", "confirm: the same-tab link carries the chosen time and comes back here");
  await click(/Sign in again/, "document.querySelector('dialog')");
  ok(await until(() => S.ran.length === 1), "confirm: the window signs in on another site, and the deletion then runs", [S, await pages()]);
  ok((await until(async () => !(await dialog()))) && JSON.stringify(S.posts) === JSON.stringify([hash(A), hash(A)]) && (await ev("window.stayed")) === true, "confirm: sent once more and no more, for the same account, the page never reloaded", S.posts);
  ok(S.logins.length === 1 && /^\?reauth=1&fresh=24h&popup=[A-Za-z0-9_-]{22}$/.test(S.logins[0]), "confirm: the window asks for the chosen time, with the dialog's id", S.logins);
  const left = async () => { const t = (await pages()).filter((x) => x.url !== origin + "/"); return t.length === 0 || t.every((x) => x.url === origin + "/auth/callback" && x.title === "Confirmed"); };
  ok(await until(left), "confirm: the window closed itself, or shows only its last page, its address cleaned", await pages());

  await start("another account");
  S.next = B;
  await click(/Sign in again/, "document.querySelector('dialog')");
  ok((await until(async () => /another account/.test(await text()))) && !(await dialog()) && S.posts.length === 1 && S.ran.length === 0, "another account signs in: the panel says so, and nothing is sent or deleted", [await text(), S]);

  // (signed in as somebody else in another tab, which this panel hasn't heard of: the request names the account the
  //  panel showed, never the session's now, so the server refuses it before any sign-in is asked for)
  reset();
  await ev("draw()");
  ok(await until(() => ev("!!button(/Delete my synced data/)")), "a switch during the question: Delete is offered");
  S.who = B;
  await click(/Delete my synced data/);
  ok((await until(async () => /another account/.test(await text()))) && !(await dialog()) && JSON.stringify(S.posts) === JSON.stringify([hash(A)]) && S.ran.length === 0, "a switch during the question: refused at once, no dialog, nothing deleted", [await text(), S]);

  // (a site with its own passwords sends no message: coming back to the page asks)
  await start("coming back");
  await ev("window.dispatchEvent(new Event('focus'))");
  await sleep(150);
  ok((await dialog()) && S.posts.length === 1, "coming back without having signed in: the dialog stays", S.posts);
  confirmAs(A);
  await ev("window.dispatchEvent(new Event('focus'))");
  ok((await until(() => S.ran.length === 1)) && S.posts.length === 2, "coming back, signed in: the deletion runs once", S);

  await start("no window");
  await ev("window.open0 = window.open, window.open = () => null, undefined");
  await click(/Sign in again/, "document.querySelector('dialog')");
  ok(/didn't open a window/.test(await ev("document.querySelector('dialog [role=status]').textContent")) && (await dialog()), "no window opens: the dialog says what to do");
  await ev("window.open = window.open0, document.querySelector('dialog').dispatchEvent(new Event('cancel', { cancelable: true })), undefined");
  ok(await until(async () => !(await dialog())), "Escape closes it as Cancel does");

  // (an admin's action: 5 minutes, whatever is chosen, so no choice is offered)
  const admin = await ev("(() => { const c = openDialog(window, { id: 'x', refusal: { action: 'admin.lti', max_age_ms: 300000, own_limit: true }, closed() {}, recheck() {} }); const d = document.querySelector('dialog'), r = [!!d.querySelector('select'), d.getAttribute('aria-labelledby') === d.querySelector('h2').id]; c.close(); return [...r, !!document.querySelector('dialog')]; })()");
  ok(JSON.stringify(admin) === "[false,true,false]", "an action with a shorter limit offers no durations; the dialog is named by its title, and gone when closed", admin);

  // "Security actions allowed", in the account dialog
  reset();
  const FF = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0", SF = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/604.1";
  grant("h1", A, "workos", 899_000, "password", FF);
  grant("h2", A, "workos", 8 * 3600_000 - 1000, "passkey", SF);
  grant("h3", A, "signer", 3600_000 - 1000, "google", "<img src=x onerror=window.bad=1>");
  grant("h4", B, "workos", 899_000, "password", FF);
  const box = "document.querySelector('.sbacct-fresh')";
  const rows = () => ev(`[...${box}.querySelectorAll('li')].map((l) => l.textContent)`), said = () => ev(`${box}.querySelector('[role=status]').textContent`);
  const openAccount = async () => { await ev("document.querySelector('dialog')?.close(), undefined"); await until(() => ev("!document.querySelector('dialog')")); await ev("account(), undefined"); return until(() => ev(`!!${box} && !${box}.hidden`)); };
  ok(await openAccount(), "account: the section is shown once read");
  const first = await rows();
  ok(JSON.stringify(first) === JSON.stringify(["Firefox on Linux (this browser)Confirmed 2 min ago (password), 14 min leftEnd now", "Safari on iOSConfirmed 2 min ago (passkey), 7 h 59 min leftEnd now", "A browser, keys pageConfirmed 2 min ago (Google), 59 min leftEnd now"]), "account: this account's three, this browser first", first);
  ok((await ev("window.bad")) === undefined, "account: a browser's own text is never markup");
  await ev(`${box}.querySelectorAll('li button')[1].click()`);
  ok((await until(async () => (await said()) === "Ended.")) && (await rows()).length === 2 && !(await rows()).some((r) => /Safari/.test(r)) && G.ends === 1, "account: End now ends that one, and the list is read again", [await rows(), await said()]);
  await click(/^End all$/, box);
  ok(/on every device/.test(await ev(`${box}.textContent`)) && G.ends === 1, "account: End all asks first");
  await click(/^Keep$/, box);
  ok(G.ends === 1 && (await rows()).length === 2 && !!(await ev(`!!button(/^End all$/, ${box})`)), "account: Keep ends nothing");
  // (another account signs in in another tab: this list's End ends nothing of that one's)
  S.who = B;
  await click(/^End now$/, box);
  ok((await until(async () => /Another account is signed in now/.test(await said()))) && db.query("SELECT COUNT(*) n FROM sessions WHERE fresh_until IS NOT NULL").get().n === 3 && (await rows()).length === 0, "account: another account signed in meanwhile: nothing ended, the other's list not shown", [await said(), await rows()]);
  S.who = A;
  await openAccount();
  await click(/^End all$/, box);
  await click(/^End all$/, box);
  ok((await until(async () => (await said()) === "All ended.")) && (await rows()).length === 0 && /ask you to sign in again/.test(await ev(`${box}.textContent`)) && db.query("SELECT account_id FROM sessions WHERE fresh_until IS NOT NULL").all().map((r) => r.account_id).join() === B, "account: End all ends this account's, and says what comes next", await said());
  // (another account signed in before the dialog opened: its list isn't shown under this one's name)
  S.who = B;
  await openAccount();
  ok(/Another account is signed in now/.test(await said()) && (await rows()).length === 0 && (await ev(`${box}.querySelectorAll('button').length`)) === 0, "account: the list of another account than the dialog's isn't shown", [await said(), await rows()]);
  S.who = A;
  // (ended, and the list can't be read again just then: the row goes on the site's word)
  grant("h1", A, "workos", 899_000, "password", FF);
  await openAccount();
  G.down = true;
  await click(/^End now$/, box);
  ok((await until(async () => (await said()) === "Ended.")) && (await rows()).length === 0 && /ask you to sign in again/.test(await ev(`${box}.textContent`)), "account: ended with no list after it: the row is gone", [await said(), await rows()]);
  G.down = false;
  // (the time goes on while the dialog is open: a grant whose time is up leaves, the focus with it to the title)
  db.run("DELETE FROM sessions");
  grant("h1", A, "workos", 61_500, "password", FF);
  grant("h2", A, "workos", 2500, "passkey", SF);
  await openAccount();
  ok((await rows()).length === 2 && !!(await ev(`!!button(/^End all$/, ${box})`)) && /1 min left/.test((await rows())[0]), "account: (two, one about to end)", await rows());
  await ev(`${box}.querySelectorAll('li button')[1].focus()`);
  ok((await until(async () => (await rows()).length === 1)) && /less than a minute left/.test((await rows())[0]) && (await ev(`document.activeElement === ${box}.querySelector('h3')`)) && !(await ev(`!!button(/^End all$/, ${box})`)), "account: its time up, it leaves the list; the other's time went on", await rows());
  G.off = true;
  await ev("document.querySelector('dialog')?.close(), undefined");
  await until(() => ev("!document.querySelector('dialog')"));
  await ev("account(), undefined");
  await sleep(200);
  ok(await ev(`${box}.hidden`), "account: a site without the list shows no section");
  await ev("document.querySelector('dialog')?.close(), undefined");
  ok(errors.length === 0, "no page error", errors);
  ws.close();
} finally {
  chrome.kill();
  server.close();
  other.close();
  await new Promise((r) => (chrome.exitCode !== null || chrome.signalCode ? r() : chrome.on("exit", r)));
  for (const d of [site, profile]) rmSync(d, { recursive: true, force: true, maxRetries: 5 });
}
console.log(failures ? `${failures} of ${count} failed` : `every check passed (${count})`);
process.exit(failures ? 1 : 0);
