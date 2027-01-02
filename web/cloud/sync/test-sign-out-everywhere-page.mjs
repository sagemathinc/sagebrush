// ci: web-sync.13 order=63 chrome
// "Sign out everywhere…" (web/workspace/account.ts and sign-out-everywhere.ts), in headless Chromium with real WebCrypto
// and IndexedDB, against the site's sign-in and sync server in Miniflare. The page is the account's menu itself, with the
// key chunk as the site builds it; the account's command-line devices are real ones, whose access is asked for after each step:
//   - offered only where the site says so; every sign-in of the account ends, and no other account's;
//   - the command-line devices are listed and stay signed in unless the box, off at first, is ticked; or one by one;
//   - ticked, they go first: if one can't be removed, nobody is signed out, the dialog names it, and the person can try
//     again or go on without it; when what happened isn't known, it says that;
//   - and it goes on saying so until the key chain has been read again, whatever the person chooses meanwhile;
//   - a removal isn't finished until the keys of the account's files are sealed for the devices left: it does that, or says
//     that it isn't done, and can try again;
//   - this browser's paired hosts are forgotten once it is signed out, as with Sign out, and not before;
//   - My files of the account, open in this browser: changes not in Cloud yet are asked about first, and the files close
//     in every tab once it is signed out;
//   - Stop, a page that must keep its edits, a server that fails: nothing is signed out that isn't said to be;
//   - a browser that isn't one of the account's devices, or a key chain that can't be read: no list, and it says so.
//   CHROME=google-chrome node web/cloud/sync/test-sign-out-everywhere-page.mjs        (SHOTS=dir: also some states as PNGs)
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browser } from "../../agents/a14-cases.mjs";
import { startCloud } from "./test-harness.mjs";
import { startTerminal } from "./test-cli-terminal-harness.mjs";

const ws = join(dirname(fileURLToPath(import.meta.url)), "../../workspace"), J = JSON.stringify;
let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail)?.slice(0, 900) : "")); if (!c) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const build = (file) => execFileSync("bun", ["build", file, "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 64 << 20 });

// (accounts with encrypted sync: each may have four device setups at once, so there are five; one without; a bystander)
const A = "c4c4c4c4-0021-4c4c-8c4c-c4c4c4c4c421", A2 = "c4c4c4c4-0024-4c4c-8c4c-c4c4c4c4c424", A3 = "c4c4c4c4-0025-4c4c-8c4c-c4c4c4c4c425", A4 = "c4c4c4c4-0026-4c4c-8c4c-c4c4c4c4c426", A5 = "c4c4c4c4-0027-4c4c-8c4c-c4c4c4c4c427", A6 = "c4c4c4c4-0028-4c4c-8c4c-c4c4c4c4c428", A7 = "c4c4c4c4-0029-4c4c-8c4c-c4c4c4c4c429", A8 = "c4c4c4c4-0031-4c4c-8c4c-c4c4c4c4c431", PLAIN = "c4c4c4c4-0022-4c4c-8c4c-c4c4c4c4c422", OTHER = "c4c4c4c4-0023-4c4c-8c4c-c4c4c4c4c423";
// (and one the site has no sync for)
const UNLISTED = "c4c4c4c4-0030-4c4c-8c4c-c4c4c4c4c430";
const hashOf = (account) => createHash("sha256").update("sagebrush-account\n" + account).digest("hex");
const rate = (ns) => ({ namespace_id: ns, simple: { limit: 1_000_000, period: 60 } });
const h = await startCloud({ accounts: [A, A2, A3, A4, A5, A6, A7, A8, PLAIN, OTHER], cloud: true, bindings: { SYNC_E2E: "1", CLOUD_CLI: "1", CLOUD_CLI_JOIN: "1", AUTH_PROVIDER: "workos", SIGN_OUT_EVERYWHERE: "1" }, limits: { CLOUD_DEVICE_IP: rate("71303"), CLOUD_DEVICE_FAIL: rate("71304") } });
// (DEV as it is today: this is offered, encrypted sync and the command-line devices aren't on)
const today = await startCloud({ accounts: [PLAIN], cloud: true, bindings: { AUTH_PROVIDER: "workos", SIGN_OUT_EVERYWHERE: "1" } });
let site = h;
const { ask, terminal } = startTerminal(h);

const dir = mkdtempSync(join(tmpdir(), "sb-sign-out-")), entry = join(dir, "entry.ts");
writeFileSync(entry, [`export { mountAccount } from ${J(join(ws, "account.ts"))};`, `export * as W from ${J(join(ws, "sign-out-everywhere.ts"))};`, `export { e2eAccountOf } from ${J(join(ws, "e2e-here.ts"))};`].join("\n"));
const js = build(entry), chunk = build(join(ws, "e2e-start.ts"));
rmSync(dir, { recursive: true, force: true });
const html = `<!doctype html><meta name="viewport" content="width=device-width"><body><div id="slot" style="float:right"></div><script type="module">import * as m from "/s.js"; Object.assign(window, m);
window.T = { confirms: [], answer: true, saved: 0, stayed: 0, save: true };
window.confirm = (t) => { T.confirms.push(t); return T.answer; };
window.dlg = () => document.querySelector("dialog.sbacct-dlg[open]");
window.click = (label, n = 0) => { const b = [...document.querySelectorAll("button")].filter((x) => x.textContent === label && x.getClientRects().length)[n]; if (!b) throw new Error("no button " + label); if (b.disabled) throw new Error("disabled: " + label); b.click(); return true; };
window.look = () => dlg() && ({ text: dlg().innerText, names: [...dlg().querySelectorAll("li span")].map((x) => x.textContent), box: dlg().querySelector("input")?.checked ?? null,
  buttons: [...dlg().querySelectorAll("button")].map((b) => b.textContent + (b.disabled ? " (off)" : "")), focus: document.activeElement?.textContent ?? null, inside: dlg().contains(document.activeElement) });
window.idle = () => !!dlg() && ![...dlg().querySelectorAll("button")].some((b) => b.disabled) && !dlg().innerText.includes("Checking for them");
await mountAccount(document.getElementById("slot"), { beforeNavigate: async () => { T.saved++; return T.save; }, stayed: () => { T.stayed++; } }).ready;
window.ready = true;</script>`;
// (what the page asks: `log`, the posts that end or change something; `lie`, the answers that differ from the server's)
let cookie = null, log = [];
const honest = { offer: true, me: null, sign: null, chainPost: null, chainGet: null, seal: null, status: null, none: 0 };
const lie = { ...honest };
const server = createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/s.js" || u.pathname === "/sagebrush-e2e.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(u.pathname === "/s.js" ? js : chunk);
  if (!/^\/(api|auth)\//.test(u.pathname)) return res.writeHead(200, { "content-type": "text/html" }).end(html);
  const chunks = [];
  for await (const c of req) chunks.push(c);
  if (lie.seal && u.pathname === "/api/sync/v1/e2e/chain" && req.method === "POST") { const x = JSON.parse(Buffer.concat(chunks)); if (x.volume_keys) x.volume_keys = []; chunks.splice(0, chunks.length, Buffer.from(J(x))); } // (a removal that doesn't bring them)
  const isChain = u.pathname === "/api/sync/v1/e2e/chain", post = req.method === "POST";
  if (post && (isChain || u.pathname.startsWith("/auth/"))) log.push(u.pathname);
  // (no volumes with keys are listed, till this many changes of the chain were asked for)
  if (lie.none && isChain && post) lie.none--;
  if (lie.none && u.pathname === "/api/sync/v1/e2e/volume-key") return res.writeHead(200, { "content-type": "application/json" }).end(`{"volumes":[]}`);
  const send = () => site.fetchAt(site.url, u.pathname + u.search, { method: req.method, headers: { ...(cookie ? { cookie } : {}), origin: site.url, ...(req.headers["content-type"] ? { "content-type": req.headers["content-type"] } : {}) }, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) });
  const said = isChain ? await (post ? lie.chainPost : lie.chainGet)?.(send) : u.pathname === "/auth/logout-everywhere" ? await lie.sign?.() : req.method === "PUT" && u.pathname.startsWith("/api/sync/v1/e2e/volume-key/") ? await lie.seal?.() : null;
  // (an answer of the server's own, given later)
  if (typeof said === "object" && said) return res.writeHead(said.status, { "content-type": "application/json" }).end(await said.text());
  if (said) return res.writeHead(said, { "content-type": "application/json" }).end(said === 200 ? `{"entries":[]}` : `{"error":"no"}`);
  if (u.pathname === "/api/share/me" && lie.me) return res.writeHead(lie.me, { "content-type": "application/json" }).end(`{"error":"no"}`);
  const r = await send();
  let body = await r.text();
  if (u.pathname === "/api/share/me" && !lie.offer) { const { sign_out_everywhere, ...rest } = JSON.parse(body); body = J(rest); }
  if (u.pathname === "/api/sync/v1/status" && lie.status?.cut) return res.destroy();
  if (u.pathname === "/api/sync/v1/status" && lie.status) return res.writeHead(lie.status.code ?? 200, { "content-type": "application/json" }).end(lie.status.text ?? J({ ...JSON.parse(body), ...lie.status.says }));
  res.writeHead(r.status, { "content-type": "application/json" }).end(body);
});
await new Promise((r) => server.listen(0, r));
const port = server.address().port, HOME = `http://127.0.0.1:${port}/`;
// (the same server by another name: another browser's storage, so no keys)
const ELSEWHERE = `http://localhost:${port}/`;

const signedIn = async (c, at = site) => (await at.fetchAt(at.url, "/api/share/me", { headers: { cookie: c, origin: at.url } })).status === 200;
const bystander = await h.signIn(OTHER);

const B = await browser();
let P = null;
/** `account` signed in twice, in the page's browser and in another one, and the page loaded; the other's session */
const open = async (account, url = HOME) => {
  Object.assign(lie, honest);
  cookie = await site.signIn(account);
  const second = await site.signIn(account);
  log = [];
  await P.send("Page.navigate", { url });
  await P.until(`window.ready === true && location.href === ${J(url)}`, 15000);
  return { mine: cookie, second };
};
const EVERY = "Sign out everywhere", ITEM = EVERY + "…";
const menu = async () => { await P.ev(`(document.querySelector(".sbacct-btn").click(), true)`); return P.ev(`[...document.querySelectorAll(".sbacct-menu button")].map((b) => b.textContent)`); };
const dialog = async (settled = true) => { await menu(); await P.ev(`click(${J(ITEM)})`); await P.until(settled ? `idle()` : `!!dlg()`, 15000); return look(); };
const look = () => P.ev(`look()`);
const reloaded = async (click) => { await P.ev(`(window.before = true)`); await P.ev(click); await P.until(`window.ready === true && !window.before && !!document.querySelector("a.sbacct-in")`, 20000); };
/** This browser paired with a host: a record, the device key's database and the site keys'; and what is left of them */
const pair = () => P.ev(`(async () => { localStorage.setItem("sb-hosts-v1", '[{"id":"h"}]'); localStorage.setItem("sb-first-paint-v1", "{}"); for (const n of ["sagebrush-host-device-v1", "sagebrush-site-key-v1"]) await new Promise((r) => { const q = indexedDB.open(n); q.onsuccess = () => { q.result.close(); r(); }; }); return true; })()`);
const paired = () => P.ev(`(async () => { const n = (await indexedDB.databases()).map((d) => d.name); return [localStorage.getItem("sb-hosts-v1") !== null, n.includes("sagebrush-host-device-v1"), n.includes("sagebrush-site-key-v1")]; })()`);
const both = async (s) => [await signedIn(s.mine), await signedIn(s.second)];
const shot = async (name) => { if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, name + ".png"), Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
try {
  P = await B.tab();
  await P.send("Page.enable");
  await open(PLAIN);
  const W = await P.ev(`Object.fromEntries(Object.entries(W).filter(([, v]) => typeof v === "string"))`);
  const words = (f, ...a) => P.ev(`W[${J(f)}](...${J(a)})`);

  // ---- where it is offered, and an account without command-line devices
  {
    lie.offer = false;
    await P.send("Page.navigate", { url: HOME });
    await P.until(`window.ready === true`, 15000);
    ok(J(await menu()) === J(["Account…", "Sign out"]), "a site that doesn't offer it: not in the menu");
    const s = await open(PLAIN), items = await menu();
    ok(J(items) === J(["Account…", "Sign out", ITEM]), "offered: in the menu, after Sign out", items);
    await P.ev(`(document.querySelector(".sbacct-btn").click(), true)`);
    const v = await dialog().then(look);
    ok(v.text.includes(W.INTRO) && v.text.includes(W.PAIRED) && v.box === null && !/command-line/i.test(v.text) && J(v.buttons) === J(["Cancel", EVERY]) && v.focus === "Cancel", "no encrypted sync: what it does, no devices, and Cancel has the focus", v);
    await P.ev(`click("Cancel")`);
    await P.until(`!dlg() && !document.querySelector("dialog")`, 5000);
    ok((await P.ev(`!dlg() && document.activeElement.className === "sbacct-btn"`)) && J(await both(s)) === J([true, true]) && !log.length, "Cancel: nothing signed out");
    await dialog();
    await reloaded(`click(${J(EVERY)})`);
    ok(J(await both(s)) === J([false, false]) && (await signedIn(bystander)) && J(log) === J(["/auth/logout-everywhere"]), "chosen: this browser and the other are signed out, no other account is, and the page loads again signed out", log);
  }

  // ---- an account the site has no sync for, and a site without encrypted sync: no word of command-line devices
  {
    const plain = (v) => v.text.includes(W.INTRO) && v.text.includes(W.PAIRED) && v.box === null && !/command-line/i.test(v.text) && J(v.buttons) === J(["Cancel", EVERY]);
    for (const [where, at, account] of [["encrypted sync on, an account without sync", h, UNLISTED], ["DEV's settings today, an account without sync", today, UNLISTED], ["DEV's settings today, an account with it", today, PLAIN]]) {
      site = at;
      const s = await open(account), v = await dialog();
      ok(plain(v), where + ": what it does and what stays paired, and nothing about devices", v);
      await reloaded(`click(${J(EVERY)})`);
      ok(J(await both(s)) === J([false, false]), where + ": both browsers are signed out");
    }
    // (only on the site's plain word about this very account: anything else, and the dialog says that it doesn't know)
    site = h;
    for (const [what, status] of [["the status can't be read", { code: 503, says: {} }], ["it is another account's", { says: { account: hashOf(OTHER) } }], ["it names no account", { says: { account: undefined } }], ["it gives another reason", { says: { reason: "no_plan" } }], ["it says that sync is available", { says: { available: true } }], ["it isn't JSON", { says: {}, text: "<p>sign in</p>" }], ["it never comes", { says: {}, cut: true }]]) {
      await open(UNLISTED);
      lie.status = status;
      const v = await dialog();
      ok(v.text.includes(W.UNREAD), "refused, and " + what + ": it says that the devices couldn't be checked", v);
    }
    // (this browser's own keys can't be looked at: it may have some, so the site's word isn't enough)
    await open(UNLISTED);
    await P.ev(`(indexedDB.open = () => { throw new Error("no storage"); }, true)`);
    const v = await dialog();
    ok(v.text.includes(W.UNREAD), "this browser's keys can't be looked at: it says that the devices couldn't be checked", v);
  }

  // ---- what stops it: the page's edits, and a server that can't
  {
    const s = await open(PLAIN);
    await P.ev(`(T.save = false, true)`);
    await dialog();
    await P.ev(`click(${J(EVERY)})`);
    await P.until(`T.saved === 1 && idle()`, 10000);
    ok(!log.length && J(await both(s)) === J([true, true]) && (await P.ev(`T.stayed`)) === 0, "the page can't save its edits yet: nothing is asked of the server");
    await P.ev(`(T.save = true, true)`);
    await pair();
    lie.sign = () => 503;
    await P.ev(`click(${J(EVERY)})`);
    await P.until(`idle() && dlg().innerText.includes(W.POST_FAILED)`, 10000);
    ok(J(await both(s)) === J([true, true]) && !(await P.ev(`!!document.querySelector("a.sbacct-in")`)), "the server couldn't: the dialog stays, and says that it didn't finish");
    ok(J(await paired()) === J([true, true, true]), "and this browser's paired hosts stay, as it is still signed in", await paired());
    lie.sign = () => 401;
    await P.ev(`click(${J(EVERY)})`);
    ok(await P.until(`idle() && dlg().innerText.includes(W.POST_SIGNED_OUT)`, 10000).then(() => true, () => false), "signed out here already: it doesn't claim that the others are");
    ok(J(await paired()) === J([false, false, false]), "and its paired hosts are forgotten", await paired());
    ok((await P.ev(`localStorage.getItem("sb-first-paint-v1")`)) === null, "and so is what it kept to draw the Agents page at once");
    await pair();
    let go;
    lie.sign = () => new Promise((r) => { go = () => r(null); });
    await P.ev(`click(${J(EVERY)})`);
    await P.until(`dlg().innerText.includes("Signing out…")`, 10000);
    await P.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await P.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    const v = await look();
    ok(v && v.inside && v.buttons.every((b) => b.endsWith("(off)")), "while the sign-out is asked, the dialog stays and keeps the keys", v);
    for (let i = 0; !go && i < 400; i++) await sleep(50);
    go();
    await P.until(`window.ready === true && !!document.querySelector("a.sbacct-in")`, 20000);
    ok(J(await both(s)) === J([false, false]), "and it goes through once the server can");
    ok(J(await paired()) === J([false, false, false]), "this browser's paired hosts are forgotten with it, as with Sign out", await paired());
  }

  // ---- signed out, and the hosts' key can't be deleted yet: as with Sign out, that isn't over until it can be
  {
    const begun = () => P.ev(`localStorage.getItem("sb-hosts-leaving") !== null`), out = `idle() && dlg().innerText.includes(W.POST_SIGNED_OUT)`;
    await open(PLAIN);
    await P.ev(`(localStorage.removeItem("sb-hosts-leaving"), true)`);
    await pair();
    await dialog();
    await P.ev(`new Promise((r) => { const q = indexedDB.open("sagebrush-host-device-v1"); q.onsuccess = () => { window.held = q.result; r(true); }; })`);
    cookie = null;
    await P.ev(`click(${J(EVERY)})`);
    await P.until(out, 20000);
    ok(await begun(), "signed out while the hosts' key is in use: the sign-out is kept as begun, for the next page to finish");
    await P.ev(`(held.close(), click(${J(EVERY)}))`);
    await P.until(`!idle()`, 5000).catch(() => {});
    await P.until(out, 20000);
    ok(!(await begun()) && J(await paired()) === J([false, false, false]), "and it is over once the key is gone", [await begun(), await paired()]);
  }

  // ---- this browser's files are the account's My files: asked about first, and closed once signed out, as with Sign out
  {
    const bind = () => P.ev(`(localStorage.setItem("sagebrush-myfiles-bound", ${J(hashOf(PLAIN))}), window.__sbAccountHooks = { flush: async () => { T.flushed = (T.flushed ?? 0) + 1; }, unsent: async () => 2, signOut: async () => { T.cleared = true; return true; } }, true)`);
    const here = (p) => p.ev(`localStorage.getItem("sagebrush-signed-in")`);
    const s = await open(PLAIN);
    await bind();
    ok((await here(P)) === hashOf(PLAIN), "the account is the one signed in here");
    // (another tab of this browser, with the files open)
    const Q = await B.tab();
    await Q.send("Page.enable");
    await Q.send("Page.navigate", { url: HOME });
    await Q.until(`window.ready === true && location.href === ${J(HOME)}`, 15000);
    await Q.ev(`(window.before = true)`);
    await dialog();
    await P.ev(`(T.answer = false, click(${J(EVERY)}))`);
    await P.until(`T.stayed > 0 && idle()`, 15000);
    const asked = await P.ev(`[T.confirms, T.flushed]`);
    ok(asked[0].length === 1 && asked[0][0].startsWith("2 changes in My files haven't reached Cloud yet") && asked[1] === 1, "changes in My files that aren't in Cloud: sent if they can be, else asked about", asked);
    ok(!(await P.ev(`T.cleared`)), "Sign out's own question, which deletes this browser's copies, isn't asked: nobody may be signed out yet");
    ok(J(await both(s)) === J([true, true]) && !log.length && (await here(P)) === hashOf(PLAIN), "answered no: nobody is signed out, and the page is told that it stays", log);
    // (closed while the edits are still being saved: stopped, and nothing is asked after)
    await P.ev(`(T.confirms = [], T.stayed = 0, T.answer = true, __sbAccountHooks.flush = () => new Promise((r) => { T.saveDone = r; }), click(${J(EVERY)}))`);
    await P.until(`!!T.saveDone`, 10000);
    await P.ev(`(click("Stop"), T.saveDone(), true)`);
    await P.until(`T.stayed > 0`, 10000);
    ok(!(await P.ev(`T.confirms.length`)) && J(await both(s)) === J([true, true]) && !log.length, "stopped while the edits are being saved: nothing is asked or signed out", log);
    // (signed out, and the page can't read the account after: the files close all the same, in every tab)
    await P.ev(`(__sbAccountHooks.flush = async () => {}, true)`);
    await dialog();
    await P.ev(`(window.before = true)`);
    lie.me = 503;
    await P.ev(`click(${J(EVERY)})`);
    await P.until(`window.ready === true && !window.before`, 20000);
    ok(J(await both(s)) === J([false, false]) && (await here(P)) === "", "answered yes: signed out, and nobody is signed in here any more, though the page can't ask", await here(P));
    await Q.until(`window.ready === true && !window.before`, 15000).then(() => ok(true, "the other tab lets go of the files"), () => ok(false, "the other tab lets go of the files"));
    await B.send("Target.closeTarget", { targetId: Q.targetId });

    // (signed out already, found out only now: the dialog says so, and the files close when it does)
    await P.ev(`(localStorage.removeItem("sagebrush-myfiles-bound"), true)`);
    await open(PLAIN);
    await bind();
    await P.ev(`(__sbAccountHooks.unsent = async () => 0, window.before = true)`);
    await dialog();
    cookie = null;
    await P.ev(`click(${J(EVERY)})`);
    await P.until(`idle() && dlg().innerText.includes(W.POST_SIGNED_OUT)`, 20000);
    ok((await P.ev(`window.before`)) === true && (await here(P)) === "", "signed out already: nobody is signed in here, and what the dialog says can be read", await here(P));
    await P.ev(`click("Cancel")`);
    await P.until(`window.ready === true && !window.before`, 15000).then(() => ok(true, "closed, the page lets go of the files"), () => ok(false, "closed, the page lets go of the files"));
    await P.ev(`(localStorage.removeItem("sagebrush-myfiles-bound"), true)`);
  }

  // ---- another account signed in to this browser since the page loaded (in another tab)
  {
    const s = await open(PLAIN);
    await dialog();
    cookie = await h.signIn(OTHER);
    await P.ev(`click(${J(EVERY)})`);
    await P.until(`idle() && dlg().innerText.includes(W.POST_OTHER)`, 15000);
    ok((await signedIn(cookie)) && (await signedIn(bystander)) && J(await both(s)) === J([true, true]), "another account is signed in here by now: neither account is signed out, and it says so");
    ok((await P.ev(`T.stayed`)) > 0, "the page is told that it stays after all");
  }

  // ---- the account's keys, and two command-line devices
  let hashA;
  const keysFor = async (account) => {
    await open(account);
    hashA = hashOf(account);
    await h.enable(cookie);
    await P.ev(`(async () => { const K = window.K = await import("/sagebrush-e2e.js"); const r = await K.DeviceKeys.create("laptop", e2eAccountOf(${J(hashA)})); await r.confirm(); return true; })()`);
  };
  await keysFor(A);
  /** a command-line device added from this browser: whether its own signature signs it in now */
  const device = async (name) => {
    const code = await P.ev(`(async () => { const K = await import("/sagebrush-e2e.js"); window.inv = await (await K.DeviceKeys.load(e2eAccountOf(${J(hashA)}))).inviteCli(); return inv.code; })()`);
    await P.ev(`(window.done = (async () => { const a = await inv.approval(); await a.code(); await a.approve(); await a.complete(); return true; })(), true)`);
    const t = await terminal(code, name);
    await t.digits();
    await t.answer();
    const at = await t.finish(20000);
    await P.ev(`done`);
    if (!at?.opened) throw new Error("the device wasn't added");
    return { ...t, access: async () => { const r = await ask(at.token, "GET", "device/wrapper"); return r.status === 200 ? true : r.error?.code; } };
  };
  const BUILD = "build server", SLOW = "slow <b>box</b>";
  let build1 = await device(BUILD), slow = await device(SLOW);
  const access = async () => [await build1.access(), await slow.access()];

  // ---- they stay signed in, unless the person asks
  {
    const s = await open(A);
    const v = await dialog().then(look);
    ok(J(v.names) === J([BUILD, SLOW]) && v.text.includes(W.STAY) && v.box === false && !v.text.includes(W.GO_NOTE) && J(v.buttons) === J(["Sign out…", "Sign out…", "Cancel", EVERY]), "both devices are listed as staying signed in, their names as text, and the box is off", v);
    await shot("listed");
    await P.send("Emulation.setDeviceMetricsOverride", { width: 360, height: 700, deviceScaleFactor: 1, mobile: true });
    await P.ev(`(dlg().querySelector("input").click(), true)`);
    const t = await look(), wide = await P.ev(`({ page: document.documentElement.scrollWidth, box: dlg().scrollWidth - dlg().clientWidth, seen: innerWidth })`);
    await shot("ticked-phone");
    ok(t.box === true && t.text.includes(W.GO_TOO) && !t.text.includes(W.STAY) && t.text.includes(W.GO_NOTE) && wide.page <= wide.seen && wide.box <= 0, "ticked: the dialog says that they go too, and it fits a phone", { t, wide });
    await P.send("Emulation.clearDeviceMetricsOverride");
    await P.ev(`(dlg().querySelector("input").click(), true)`);
    await reloaded(`click(${J(EVERY)})`);
    ok(J(await both(s)) === J([false, false]) && J(await access()) === J([true, true]) && J(log) === J(["/auth/logout-everywhere"]), "not ticked: the browsers are signed out, and both devices still have their access", [await access(), log]);
  }

  // ---- one by one
  {
    const s = await open(A);
    await dialog();
    await P.ev(`(T.answer = false, click("Sign out…"))`);
    await sleep(300);
    ok((await P.ev(`T.confirms.at(-1)`)) === (await words("oneConfirm", BUILD)) && !log.length && (await look()).names.length === 2, "one device's own button asks first: not confirmed, nothing happens");
    lie.chainPost = () => 403;
    await P.ev(`(T.answer = true, click("Sign out…"))`);
    await P.until(`idle() && dlg().innerText.includes("Still signed in")`, 15000);
    ok((await look()).text.includes(await words("stillIn", [BUILD])) && (await look()).names.length === 2 && J(await access()) === J([true, true]), "refused: it says that this one is still signed in, and only this one", await look());
    lie.chainPost = null;
    await P.ev(`click("Sign out…")`);
    await P.until(`idle() && dlg().innerText.includes("Signed out “")`, 15000);
    const v = await look();
    ok(v.text.includes(await words("oneDone", BUILD)) && J(v.names) === J([SLOW]) && J(await access()) === J(["removed", true]) && J(await both(s)) === J([true, true]), "confirmed: that device's access has ended, the other's hasn't, and no browser is signed out", { v, a: await access() });
    await P.ev(`click("Cancel")`);
    build1 = await device(BUILD);
  }

  // ---- all of them: first the devices, then the browsers; and when one can't be removed
  {
    const s = await open(A);
    await dialog();
    await P.ev(`(dlg().querySelector("input").click(), true)`);
    // (the first removal goes through, the second is refused)
    let n = 0;
    lie.chainPost = () => (n++ ? 403 : null);
    await P.ev(`click(${J(EVERY)})`);
    await P.until(`idle() && dlg().innerText.includes("Still signed in")`, 20000);
    const v = await look(), left = v.names[0], gone = left === BUILD ? SLOW : BUILD;
    await shot("one-left");
    ok(v.names.length === 1 && v.text.includes(`${await words("stillIn", [left])} ${W.NOBODY_YET}`) && !v.text.includes(gone) && J(v.buttons) === J(["Sign out…", "Cancel", EVERY + " without them", "Try again"]) && v.focus === "Try again", "one couldn't be removed: it is named, and the person chooses", v);
    ok(!log.includes("/auth/logout-everywhere") && J(await both(s)) === J([true, true]) && J((await access()).map((x) => x === true)) === J([left === BUILD, left === SLOW]), "no browser is signed out yet, and the access is as the dialog says", await access());
    lie.sign = () => 503;
    await P.ev(`click(${J(EVERY + " without them")})`);
    await P.until(`idle() && dlg().innerText.includes(W.POST_FAILED)`, 15000);
    const w = await look();
    ok(w.box === false && w.text.includes(W.STAY) && !w.text.includes(W.DEVICES_OUT) && w.names[0] === left, "without it, and the sign-out fails: the device is said to stay signed in", w);
    await P.ev(`(dlg().querySelector("input").click(), true)`);
    await P.ev(`click(${J(EVERY)})`);
    await P.until(`idle() && dlg().innerText.includes("Still signed in")`, 20000);
    const again = await look();
    ok(again.text.includes(`${await words("stillIn", [left])} ${W.MAYBE_BROWSERS}`) && !again.text.includes(W.NOBODY_YET), "refused again, after a sign-out that didn't finish: it doesn't say that the browsers are still signed in", again);
    lie.chainPost = null;
    await P.ev(`click("Try again")`);
    await P.until(`idle() && dlg().innerText.includes(W.DEVICES_OUT)`, 20000);
    const x = await look();
    ok(!x.names.length && x.text.includes(W.POST_FAILED) && J(await access()) === J(["removed", "removed"]) && J(await both(s)) === J([true, true]), "the device goes, the sign-out fails again: both are said", x);
    lie.sign = null;
    await reloaded(`click(${J(EVERY)})`);
    ok(J(await both(s)) === J([false, false]), "and then every browser is signed out");
  }

  // ---- all of them, straight through; one closed halfway; and one whose end isn't known
  {
    await keysFor(A2);
    let s = await open(A2);
    [build1, slow] = [await device(BUILD), await device(SLOW)];
    await dialog();
    await P.ev(`(dlg().querySelector("input").click(), true)`);
    let release, asked = 0;
    lie.chainPost = () => new Promise((r) => { asked++; release = () => r(null); });
    log = [];
    await P.ev(`click(${J(EVERY)})`);
    for (let i = 0; !asked && i < 100; i++) await sleep(100);
    const v = await look();
    ok(v.buttons.includes("Stop") && v.buttons.includes(EVERY + " (off)") && v.inside, "while a device is being removed: Stop, and no second start", v);
    await P.ev(`click("Stop")`);
    release();
    await sleep(2500);
    ok(asked === 1 && log.length === 1 && J(await both(s)) === J([true, true]) && (await access()).filter((x) => x === true).length === 1 && (await P.ev(`!dlg()`)), "Stop: the one under way ends, no other is removed, and nobody is signed out", { asked, log });

    // (the removal's answer and every later reading of the chain lost)
    lie.chainPost = () => { lie.chainGet = () => 500; return 500; };
    const u = (await dialog().then(look)).names[0];
    await P.ev(`(dlg().querySelector("input").click(), true)`);
    await P.ev(`click(${J(EVERY)})`);
    await P.until(`idle() && dlg().innerText.includes("It isn't known")`, 20000);
    ok((await look()).text.includes(`${await words("unsure", [u])} ${W.MAYBE_BROWSERS}`) && J(await both(s)) === J([true, true]), "the chain can't be read afterwards: it says that it isn't known", await look());
    Object.assign(lie, honest);
    await reloaded(`click("Try again")`);
    ok(J(await both(s)) === J([false, false]) && J(await access()) === J(["removed", "removed"]), "Try again: the device, then the browsers");

    s = await open(A2);
    [build1, slow] = [await device(BUILD), await device(SLOW)];
    await dialog();
    await P.ev(`(dlg().querySelector("input").click(), true)`);
    log = [];
    await reloaded(`click(${J(EVERY)})`);
    ok(J(log) === J(["/api/sync/v1/e2e/chain", "/api/sync/v1/e2e/chain", "/auth/logout-everywhere"]) && J(await both(s)) === J([false, false]) && J(await access()) === J(["removed", "removed"]) && (await signedIn(bystander)), "ticked: both devices, one after another, then every browser", log);
  }

  // ---- no list: the chain unread, a server that says there is none, and a browser that has no keys
  {
    await keysFor(A3);
    let s = await open(A3);
    build1 = await device(BUILD);
    for (const [what, answer] of [["the chain can't be read", 500], ["the server says there is no chain, and this browser has keys for one", 200], ["the site says this account has no sync, and this browser has keys for it", 403]]) {
      lie.chainGet = () => answer;
      lie.status = answer === 403 ? { says: { available: false, reason: "not_allowlisted", account: hashOf(A3) } } : null;
      const v = await dialog().then(look);
      ok(v.text.includes(W.UNREAD) && v.box === null && !v.names.length && J(v.buttons) === J(["Check again", "Cancel", EVERY]), `${what}: it says that they stay signed in, and can check again`, v);
      if (answer !== 403) await P.ev(`click("Cancel")`);
    }
    lie.chainGet = lie.status = null;
    await P.ev(`click("Check again")`);
    await P.until(`idle()`, 15000);
    ok(J((await look()).names) === J([BUILD]), "checked again: listed", await look());

    s = await open(A3, ELSEWHERE);
    let go;
    lie.chainGet = () => new Promise((r) => { go = () => r(null); });
    const c = await dialog(false).then(look);
    ok(c.text.includes(W.CHECKING) && J(c.buttons) === J(["Cancel", EVERY]), "while it checks, it already says so, and signing out needn't wait", c);
    for (let i = 0; !go && i < 400; i++) await sleep(50);
    lie.chainGet = null;
    go();
    await P.until(`idle()`, 15000);
    const v = await look();
    ok(v.text.includes(W.NOT_HERE) && v.box === null && !v.names.length && !v.text.includes(BUILD), "a browser that isn't one of the account's devices: no list, no box, and it says where to go", v);
    await reloaded(`click(${J(EVERY)})`);
    ok(J(await both(s)) === J([false, false]) && (await build1.access()) === true, "it signs every browser out, and the device stays, as it said");

    // (Stop during the last removal: with no device left, still nobody is signed out)
    s = await open(A3);
    await dialog();
    await P.ev(`(dlg().querySelector("input").click(), true)`);
    let release;
    lie.chainPost = () => new Promise((r) => { release = () => r(null); });
    await P.ev(`click(${J(EVERY)})`);
    for (let i = 0; !release && i < 400; i++) await sleep(50);
    await P.ev(`click("Stop")`);
    release();
    for (let i = 0; (await build1.access()) === true && i < 200; i++) await sleep(100);
    await sleep(1500);
    ok((await build1.access()) === "removed" && !log.includes("/auth/logout-everywhere") && J(await both(s)) === J([true, true]), "Stop during the last removal: that device is signed out, and no browser is", log);
  }

  // ---- Stop while the page still saves its edits; and "without them" while the page must keep them
  {
    const s = await open(A3);
    build1 = await device(BUILD);
    log = [];
    await dialog();
    await P.ev(`(T.save = new Promise((r) => { T.release = r; }), click(${J(EVERY)}))`);
    // (the save ends at once after Stop: before the dialog's own "close" event)
    await P.ev(`(click("Stop"), T.release(true), T.save = true)`);
    await sleep(1500);
    ok(!log.length && J(await both(s)) === J([true, true]) && (await P.ev(`!dlg()`)), "Stop while the page saves, and the save ends at once: nobody is signed out", log);

    await dialog();
    await P.ev(`(dlg().querySelector("input").click(), true)`);
    lie.chainPost = () => 403;
    await P.ev(`click(${J(EVERY)})`);
    await P.until(`idle() && dlg().innerText.includes("Still signed in")`, 20000);
    await P.ev(`(T.save = false, T.saved = 0, click(${J(EVERY + " without them")}))`);
    await P.until(`T.saved === 1 && idle()`, 10000);
    const v = await look();
    ok(v.box === false && v.text.includes(W.STAY) && J(v.names) === J([BUILD]) && J(v.buttons) === J(["Sign out…", "Cancel", EVERY]), "without them, and the page can't save yet: the devices are said to stay, and there is no Try again that would skip them", v);
    // (still "Try again" while the box is ticked: that one takes the devices)
    await P.ev(`(T.save = true, dlg().querySelector("input").click(), true)`);
    await P.ev(`click(${J(EVERY)})`);
    await P.until(`idle() && dlg().innerText.includes("Still signed in")`, 20000);
    await P.ev(`(T.save = false, T.saved = 0, click("Try again"))`);
    await P.until(`T.saved === 1 && idle()`, 10000);
    const w = await look();
    ok(w.box === true && w.buttons.includes("Try again") && !log.includes("/auth/logout-everywhere") && J(await both(s)) === J([true, true]) && (await build1.access()) === true, "Try again, and the page can't save yet: the box stays ticked, and nothing is signed out", w);
    await P.ev(`(T.save = true, click("Cancel"))`);
  }

  // ---- what isn't known stays unknown until the chain is read again
  {
    const s = await open(A3);
    await dialog();
    await P.ev(`(dlg().querySelector("input").click(), true)`);
    // (the removal goes through; its answer, and every later reading, are lost)
    const chain = "/api/sync/v1/e2e/chain";
    let lost = null;
    lie.chainPost = (send) => { lie.chainGet = () => 500; return (lost = send().then(() => 500)); };
    lie.sign = () => 503;
    await P.ev(`click(${J(EVERY)})`);
    await P.until(`idle() && dlg().innerText.includes("It isn't known")`, 20000);
    await P.ev(`click(${J(EVERY + " without them")})`);
    await P.until(`idle() && dlg().innerText.includes(W.POST_FAILED)`, 15000);
    const v = await look();
    ok(!!lost && (await build1.access()) === "removed" && v.text.includes(W.MAYBE) && !v.text.includes(W.STAY) && J(v.names) === J([BUILD]) && v.box === false, "removed, but the answer was lost; without them, and the sign-out fails: the device isn't said to be signed in", v);
    await shot("not-known");
    await P.ev(`click("Check again")`);
    await P.until(`idle() && dlg().innerText.includes(W.STILL_UNREAD)`, 15000);
    ok((await look()).text.includes(W.MAYBE) && J((await look()).names) === J([BUILD]), "checked again, and still unread: it goes on saying so");
    lie.chainGet = lie.chainPost = null;
    await P.ev(`click("Check again")`);
    await P.until(`idle() && dlg().innerText.includes(W.NO_DEVICES)`, 15000);
    const w = await look();
    ok(!w.names.length && w.box === null && !w.text.includes(W.MAYBE) && !w.text.includes(W.STILL_UNREAD) && J(await both(s)) === J([true, true]), "read again: no device is left, and it says that", w);
    await P.ev(`click("Cancel")`);

    // (the removal is confirmed, and the list can't be read after it: another may have been added meanwhile)
    build1 = await device(BUILD);
    await dialog();
    await P.ev(`(dlg().querySelector("input").click(), true)`);
    lie.chainPost = () => { lie.chainGet = () => 500; return null; };
    log = [];
    await P.ev(`click(${J(EVERY)})`);
    await P.until(`idle() && dlg().innerText.includes("It isn't known")`, 20000);
    const x = await look();
    ok(x.text.includes(`${await words("unsure", [])} ${W.MAYBE_BROWSERS}`) && x.text.includes(W.MAYBE_ANY) && !x.text.includes(W.DEVICES_OUT) && x.box === true && !x.names.length && x.buttons.includes("Try again") && J(log) === J([chain]) && (await build1.access()) === "removed", "removed, but the list can't be read again: it doesn't say that all are out, and no browser is signed out", { x, log });
    Object.assign(lie, honest);
    slow = await device(SLOW);
    await reloaded(`click("Try again")`);
    ok((await slow.access()) === "removed" && J(await both(s)) === J([false, false]), "Try again: one added meanwhile goes too, then the browsers");
  }

  // ---- one that another of the person's devices removed meanwhile counts as signed out
  {
    await keysFor(A5);
    await open(A5);
    [build1, slow] = [await device(BUILD), await device(SLOW)];
    await dialog();
    await P.ev(`(dlg().querySelector("input").click(), true)`);
    // (between the first removal and the second: the other one is removed too, by the account's keys apart from the
    //  dialog. The second removal's own reading of the chain finds that, and the two after it, for what is left to do and for the
    //  list, are lost)
    let first = true, reads = 0;
    lie.chainPost = async (send) => {
      if (!first) return null;
      first = false;
      const r = await send();
      await P.ev(`(async () => { const K = await import("/sagebrush-e2e.js"), k = await K.DeviceKeys.load(e2eAccountOf(${J(hashA)})); for (const d of await k.devices()) if (d.device.kind === "cli") await k.removeDevice(d.device.id); return true; })()`);
      lie.chainGet = () => (reads++ ? 500 : null);
      return r;
    };
    await P.ev(`click(${J(EVERY)})`);
    await P.until(`idle() && dlg().innerText.includes("It isn't known")`, 20000);
    const v = await look();
    ok(reads === 3 && v.text.includes(W.UNSEALED_UNREAD) && !v.text.includes(W.UNSEALED) && v.text.includes(await words("unsure", [])) && v.text.includes(W.MAYBE_ANY) && !v.names.length && J(await access()) === J(["removed", "removed"]), "one that another device removed meanwhile isn't among those it isn't sure of", { v, reads });
  }

  const keys = (f) => P.ev(`(async () => { const K = await import("/sagebrush-e2e.js"), k = await K.DeviceKeys.load(e2eAccountOf(${J(hashA)})); return ${f}; })()`), left = () => keys(`(await K.unfinished(k)).length`);
  /** `account` with keys in the page's browser, and with files: a volume whose key is sealed for its devices */
  const withFiles = async (account, vid) => {
    await keysFor(account);
    const ns = await h.mf.getDurableObjectNamespace("SYNC_VOLUME", "sync");
    await ns.get(ns.idFromName("vol:" + vid)).create({ vid, owner: hashA, device: "one", sealed_meta: "", config: Buffer.from("config").toString("base64url"), key_commitment: "kc" });
    await keys(`!!(await new K.VolumeKeys(k).store(${J(vid)}, new Uint8Array(64).fill(7)))`);
  };

  // ---- what a removal has left to do for the account's files
  {
    await withFiles(A6, "a".repeat(26));
    const s = await open(A6);
    [build1, slow] = [await device(BUILD), await device(SLOW)];
    await dialog();
    await P.ev(`click("Sign out…")`);
    await P.until(`idle() && dlg().innerText.includes("Signed out “")`, 15000);
    ok((await left()) === 0 && !(await look()).text.includes(W.UNSEALED), "one device's own button: the account's files are sealed without it, and nothing more is said", await look());
    build1 = await device(BUILD);
    await P.ev(`click("Cancel")`);
    await dialog();
    // (what the server says once the sign-in isn't a recent one)
    lie.chainPost = () => Response.json({ error: "fresh_auth_required" }, { status: 401 });
    const link = () => P.ev(`dlg().querySelector("a[href^='/auth/login?reauth=1']")?.target ?? null`);
    log = [];
    await P.ev(`click("Sign out…")`);
    await P.until(`idle() && dlg().innerText.includes("Still signed in")`, 15000);
    const one = [await look(), await link()];
    await P.ev(`(dlg().querySelector("input").click(), true)`);
    await P.ev(`click(${J(EVERY)})`);
    await P.until(`idle() && dlg().innerText.includes("Try again")`, 15000);
    const all = [await look(), await link()];
    ok([one, all].every(([v, to]) => v.text.includes(W.SIGN_IN) && to === "_blank" && v.names.length === 2) && !log.includes("/auth/logout-everywhere") && log.length === 2, "the sign-in has to be confirmed first: said, with where to, for one and for all of them, asked once each time, and nobody is signed out", { one, all, log });
    // (the site refuses the entry with the files' keys: it isn't sent without them)
    lie.chainPost = () => Response.json({ error: "invalid" }, { status: 400 });
    log = [];
    await P.ev(`click("Try again")`);
    await P.until(`idle() && dlg().innerText.includes(${J(W.KEYS_LEFT)})`, 15000);
    const kept = await look();
    ok(kept.names.length === 2 && kept.text.includes(W.KEYS_LEFT) && log.length === 1 && !log.includes("/auth/logout-everywhere"), "the files' keys can't be brought along: nothing is changed, it's said where to go on, and nobody is signed out", { kept, log });
    lie.chainPost = null;
    await P.ev(`(dlg().querySelector("input").click(), true)`);
    lie.seal = () => Response.json({ error: "fresh_auth_required" }, { status: 401 });
    await P.ev(`click("Sign out…")`);
    await P.until(`idle() && dlg().innerText.includes("Signed out “")`, 15000);
    const last = [await look(), await link()];
    ok(last[0].text.includes(W.SIGN_IN_FINISH) && !last[0].text.includes(W.SIGN_IN) && last[1] === "_blank" && last[0].buttons.includes(W.FINISH), "confirmed, it is signed out; and where only sealing the files' keys wants that, it says so", last);
    lie.seal = null;
    await P.ev(`click(W.FINISH)`);
    await P.until(`idle() && dlg().innerText.includes(W.SEALED)`, 15000);
    build1 = await device(BUILD);
    await P.ev(`click("Cancel")`);
    await dialog();
    lie.seal = () => 503;
    await P.ev(`click("Sign out…")`);
    await P.until(`idle() && dlg().innerText.includes("Signed out “")`, 15000);
    let v = await look();
    ok((await left()) === 1 && v.text.includes(W.UNSEALED) && v.buttons.includes(W.FINISH), "that can't be done now: it says that the removal isn't finished", v);
    await P.ev(`click(W.FINISH)`);
    await P.until(`idle()`, 15000);
    ok((await look()).text.includes(W.UNSEALED) && !(await look()).text.includes(W.SEALED), "tried again and still not: still said");
    lie.seal = null;
    await P.ev(`click(W.FINISH)`);
    await P.until(`idle() && dlg().innerText.includes(W.SEALED)`, 15000);
    v = await look();
    ok((await left()) === 0 && !v.text.includes(W.UNSEALED) && !v.buttons.includes(W.FINISH), "then done, and said", v);
    // (all of them, and the browsers)
    lie.seal = () => 503;
    log = [];
    await P.ev(`(dlg().querySelector("input").click(), true)`);
    await P.ev(`click(${J(EVERY)})`);
    await P.until(`idle() && dlg().innerText.includes(W.UNSEALED)`, 20000);
    v = await look();
    ok(!log.includes("/auth/logout-everywhere") && J(await both(s)) === J([true, true]) && v.text.includes(`${W.DEVICES_OUT} ${W.NOBODY_YET}`) && ["Try again", EVERY + " now", W.FINISH].every((b) => v.buttons.includes(b)), "all of them: no browser is signed out while the removal isn't finished, and the person chooses", v);
    lie.seal = null;
    await reloaded(`click("Try again")`);
    ok(J(await both(s)) === J([false, false]) && J(await access()) === J(["removed", "removed"]), "Try again: finished, then every browser is signed out");
    await open(A6);
    ok((await left()) === 0, "and nothing is left to do for the files");
  }

  // ---- one device's removal whose answer is lost: what it left to do for the files is done once the device is known to be gone
  {
    await withFiles(A7, "b".repeat(26));
    await open(A7);
    [build1, slow] = [await device(BUILD), await device(SLOW)];
    const third = await device("third"), unsaid = (v) => !v.text.includes(W.UNSEALED) && !v.text.includes(W.UNSEALED_UNREAD) && !v.buttons.includes(W.FINISH);
    // (the server takes the removal; its answer, and the first `n` readings of the chain after it, don't get here)
    let reads = 0;
    const lose = (n) => {
      reads = 0;
      lie.chainPost = (send) => { lie.chainGet = () => (reads++ < n ? 500 : null); return send().then(() => 500); };
    };
    await dialog();
    lose(2);
    await P.ev(`click("Sign out…")`);
    await P.until(`idle() && dlg().innerText.includes("Signed out “")`, 20000);
    let v = await look();
    ok(reads > 2 && (await build1.access()) === "removed" && J(v.names) === J([SLOW, "third"]) && (await left()) === 0 && unsaid(v), "one device's own button, its answer and the first readings lost, then connected again: the files are sealed without it, and nothing more is said", { v, reads, left: await left() });
    Object.assign(lie, honest);

    // (and sealing them can't be done then: said, with a button)
    lose(2);
    lie.seal = () => 503;
    await P.ev(`click("Sign out…")`);
    await P.until(`idle() && dlg().innerText.includes("Signed out “")`, 20000);
    v = await look();
    ok((await slow.access()) === "removed" && (await left()) === 1 && v.text.includes(W.UNSEALED) && v.buttons.includes(W.FINISH), "the same, and the files can't be sealed now: it says that the removal isn't finished", v);
    Object.assign(lie, honest);
    await P.ev(`click(W.FINISH)`);
    await P.until(`idle() && dlg().innerText.includes(W.SEALED)`, 15000);

    // (a longer outage: nothing can be read till the person checks again)
    lose(Infinity);
    lie.seal = () => 503;
    await P.ev(`click("Sign out…")`);
    await P.until(`idle() && dlg().innerText.includes("It isn't known")`, 20000);
    v = await look();
    ok(v.text.includes(await words("unsure", ["third"])) && v.text.includes(W.UNSEALED_UNREAD) && J(v.names) === J(["third"]) && v.buttons.includes("Check again") && (await third.access()) === "removed", "a longer outage: it isn't known whether the device was signed out, nor whether that is finished", v);
    Object.assign(lie, honest);
    lie.seal = () => 503;
    await P.ev(`click("Check again")`);
    await P.until(`idle() && dlg().innerText.includes(W.NO_DEVICES)`, 15000);
    v = await look();
    ok((await left()) === 1 && v.text.includes(W.UNSEALED) && v.buttons.includes(W.FINISH), "Check again, and the files can't be sealed yet: the device is gone, and it says that the removal isn't finished", v);
    lie.seal = null;
    const last = await device("last");
    await P.ev(`click("Cancel")`);
    await dialog();
    lose(Infinity);
    await P.ev(`click("Sign out…")`);
    await P.until(`idle() && dlg().innerText.includes("It isn't known")`, 20000);
    Object.assign(lie, honest);
    await P.ev(`click("Check again")`);
    await P.until(`idle() && dlg().innerText.includes(W.NO_DEVICES)`, 15000);
    v = await look();
    ok((await last.access()) === "removed" && (await left()) === 0 && unsaid(v), "connected again and Check again: the removal is finished, and nothing is left to say", { v, left: await left() });
    await P.ev(`click("Cancel")`);
  }

  // ---- all of them, from a browser that never opened the account's files: it can't finish the removal, and says so first
  {
    await withFiles(A8, "c".repeat(26));
    // (as in a browser that never opened them: what this one remembers of the volume's key is gone)
    const forgot = await P.ev(`new Promise((ok, no) => { const q = indexedDB.open("sagebrush-volume-seen-v1"); q.onerror = () => no(q.error); q.onsuccess = () => { const tx = q.result.transaction("commitments", "readwrite"), o = tx.objectStore("commitments"), all = o.getAllKeys(); let n = 0; all.onsuccess = () => { for (const k of all.result) if (String(k).endsWith("/" + "c".repeat(26))) { n++; o.delete(k); } }; tx.oncomplete = () => { q.result.close(); ok(n); }; }; })`);
    const s = await open(A8);
    // (and a removal is unfinished since before: one of this browser's own would open them first)
    await device("before");
    // (made without the volume's key, which would be opened here for it)
    lie.none = 1;
    await P.ev(`(async () => { const K = await import("/sagebrush-e2e.js"), k = await K.DeviceKeys.load(e2eAccountOf(${J(hashOf(A8))})); for (const d of await k.devices()) if (d.device.kind === "cli") await k.removeDevice(d.device.id); return true; })()`);
    [build1, slow] = [await device(BUILD), await device(SLOW)];
    await dialog();
    await P.ev(`(dlg().querySelector("input").click(), true)`);
    log = [];
    // (nor opens them for the removals: it isn't told of any then)
    lie.none = 2;
    await P.ev(`click(${J(EVERY)})`);
    await P.until(`(idle() && dlg().innerText.includes(W.UNSEALED_UNSEEN)) || !dlg()`, 20000);
    await sleep(1000);
    const v = await look().catch((e) => ({ text: String(e), buttons: [] }));
    ok(forgot === 1 && !log.includes("/auth/logout-everywhere") && J(await both(s)) === J([true, true]) && J(await access()) === J(["removed", "removed"]) && v.text.includes(W.UNSEALED_UNSEEN) && v.text.includes(`${W.DEVICES_OUT} ${W.NOBODY_YET}`) && ["Try again", EVERY + " now"].every((b) => v.buttons.includes(b)) && !v.buttons.includes(W.FINISH), "all of them, in a browser that never opened the files: no browser is signed out, it says which one can finish, and the person chooses", { forgot, v, log });
    await reloaded(`click(${J(EVERY + " now")})`);
    ok(J(await both(s)) === J([false, false]) && log.includes("/auth/logout-everywhere"), "…and Sign out everywhere now does it", log);
  }

  // ---- another account signed in here by now, with the devices to go too: before the first removal, and after the last
  {
    await keysFor(A4);
    let s = await open(A4);
    [build1, slow] = [await device(BUILD), await device(SLOW)];
    await dialog();
    await P.ev(`(dlg().querySelector("input").click(), true)`);
    cookie = await h.signIn(OTHER);
    log = [];
    await P.ev(`click(${J(EVERY)})`);
    await P.until(`idle() && dlg().innerText.includes(W.POST_OTHER)`, 20000);
    let v = await look();
    ok(v.text.includes(`${W.NONE_OUT} ${W.POST_OTHER}`) && !v.text.includes("It isn't known") && !v.buttons.includes("Try again") && !log.length && J(await access()) === J([true, true]) && J(await both(s)) === J([true, true]) && (await signedIn(cookie)), "another account by now: it says so, and that no device was signed out", { v, log });
    cookie = null;
    await P.ev(`click("Check again")`);
    await P.until(`idle() && dlg().innerText.includes(W.POST_SIGNED_OUT)`, 20000);
    ok(!(await look()).text.includes(W.STILL_UNREAD), "signed out here by now: it says that");

    s = await open(A4);
    await dialog();
    await P.ev(`(dlg().querySelector("input").click(), true)`);
    lie.sign = async () => { cookie = await h.signIn(OTHER); return null; };
    await P.ev(`click(${J(EVERY)})`);
    await P.until(`idle() && dlg().innerText.includes(W.POST_OTHER)`, 20000);
    v = await look();
    ok(v.text.includes(`${W.DEVICES_OUT} ${W.POST_OTHER}`) && !/nobody/i.test(v.text) && J(await access()) === J(["removed", "removed"]) && J(await both(s)) === J([true, true]) && (await signedIn(cookie)), "another account once the devices were gone: it says that they are out, and that no browser is", v);
  }
} catch (e) {
  ok(false, "the test ran to its end: " + (e?.stack ?? e), await P?.ev(`look()`).catch(() => null));
} finally {
  await B.close?.();
  server.close();
  await Promise.all([h.stop(), today.stop()]);
}
console.log(failures ? `${count - failures}/${count} passed` : `all ${count} passed`);
process.exit(failures ? 1 : 0);
