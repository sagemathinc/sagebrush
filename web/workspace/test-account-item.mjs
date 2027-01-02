// ci: web-runner order=484 chrome
// The account at the top right of the notebook and board pages' bars, beside Share (web/workspace/account.ts), the one
// place it is, and the Storage panel's sync section signed out (web/workspace/sync-panel.ts), in headless Chromium
// against the built site, at a desktop width and a phone width. The site's account answers (/api/share/me,
// /api/sync/v1/status, /auth/logout) are given by this test (CDP Fetch), as a signed-out, a signed-in or a
// no-accounts site:
//  - another answer (a 404, as the CLI's page gives): nothing in the bar;
//  - signed out: "Sign in" in the bar, right of Share, to the site's sign-in and back to this page; the files' foot has
//    no account;
//  - signed in: the initial, its title the name and email; its menu (who, Account…, Sync and storage…, Sign out);
//    Escape closes it; Account… opens the Account dialog (the account's own email and id, the id's Copy, Escape and
//    Done close it); Sync and storage… opens the Storage panel; Sign out asks the server to sign out, then reloads;
//  - File > Open…'s dialog: no account in it;
//  - the Storage panel: its sync section says it is checking until sync's status is read, then, signed out, "Sign in";
//  - the board page: the same, signed out, signed in (its menu) and for a 404;
//  - on a phone: "Sign in" in the bar at the top, in the window, nothing over it;
//  - the account from the notebook page's own check (accountFrom, host.status), the module bundled for a blank page:
//    its state for each answer of the endpoint (signed in, 401, off, an error, no answer in time); mounted with that
//    check, no second request; and a check that rejects hides the control, with no uncaught rejection.
// Serve web/dist first (python3 web/serve.py 8765), then
//   node web/workspace/test-account-item.mjs        (SHOTS=dir: also each state as a PNG, for a look)
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort } from "../test-port.mjs";

const base = process.env.SB_URL ?? "http://127.0.0.1:8765/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
const profile = mkdtempSync(join(tmpdir(), "sb-account-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", "--window-size=1280,860", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
const port = await devtoolsPort(profile);
let targets;
for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); break; } catch { await sleep(100); } }
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let n = 0; const waiting = new Map(); const errors = [];
// (the site's account, as this test answers it: "none" (404), "out" (401) or "in" (200);
// `hold`: the sync status asked for is left unanswered until released)
let mode = "none", hold = false, holdMe = false;
const held = [], heldMe = [], logouts = [];
const ME = { account_id: "ada0ada0-ada0-4ada-8ada-ada0ada0ada0", name: "Ada Lovelace", email: "ada@example.org" };
const answer = (id, code, body) => send("Fetch.fulfillRequest", { requestId: id, responseCode: code, responseHeaders: [{ name: "content-type", value: "application/json" }], body: Buffer.from(J(body)).toString("base64") });
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); }
  if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails?.exception?.description ?? J(m.params.exceptionDetails));
  if (m.method === "Fetch.requestPaused") {
    const { requestId, request } = m.params, p = new URL(request.url).pathname;
    if (p === "/auth/logout") { logouts.push(request.method); mode = "out"; return void answer(requestId, 200, { ok: true }); }
    if (mode === "none") return void send("Fetch.continueRequest", { requestId });
    if (p === "/api/share/me" && holdMe) return void heldMe.push(requestId);
    if (p === "/api/share/me") return void (mode === "in" ? answer(requestId, 200, ME) : answer(requestId, 401, { error: "sign in first" }));
    if (p === "/api/sync/v1/status") {
      if (hold) return void held.push(requestId);
      return void answer(requestId, 401, { error: "sign in first" });
    }
    send("Fetch.continueRequest", { requestId });
  }
};
const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(J({ id, method, params })); });
const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(J(r.exceptionDetails).slice(0, 400)); return r.result?.value; };
// (a trusted key press, as a person's: the browser's own handling (a modal's cancel) sees it, unlike a synthetic event)
const press = async (key, code = key, keyCode = 0) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode }); };
const until = async (expr, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(100); } return false; };
const fails = [];
let checks = 0;
const check = (ok, what, detail) => { checks++; console.log((ok ? "ok   " : "FAIL ") + what + (ok || detail === undefined ? "" : " " + J(detail).slice(0, 400))); if (!ok) fails.push(what); };
// (a page loaded, its account read: the request answered, or the page settled without one)
const load = async (url = base) => {
  await send("Page.navigate", { url }); await sleep(300);
  const ok = await until(`document.readyState === "complete"`, 30000);
  await sleep(1500);
  return ok;
};
const shot = async (name) => { if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, name + ".png"), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
const rect = (sel) => `(() => { const e = document.querySelector(${J(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; })()`;
const disjoint = (a, b) => !!a && !!b && (a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
const storage = async () => {
  await ev(`document.querySelector("#wssidebar .fh button[aria-label=More]").click()`);
  await until(`[...document.querySelectorAll(".sbfmenu button")].some((x) => x.textContent === "Storage…")`, 5000);
  await ev(`[...document.querySelectorAll(".sbfmenu button")].find((x) => x.textContent === "Storage…").click()`);
};
const syncText = `([...document.querySelectorAll(".sbfprev h4")].find((h) => h.textContent === "Sync")?.parentElement?.innerText ?? "").replace(/\\s+/g, " ").trim()`;

try {
  for (const m of ["Page.enable", "Runtime.enable"]) await send(m);
  await send("Fetch.enable", { patterns: ["*/api/share/me*", "*/api/sync/v1/status*", "*/auth/logout*"].map((urlPattern) => ({ urlPattern, requestStage: "Request" })) });
  await send("Page.navigate", { url: base }); await sleep(300);

  const SLOT = "#acctslot";
  // (signInUrl's return: the page's address, a quick link's z= or c= fragment dropped, share-client/upload.ts)
  const signInWant = `"/auth/login?return=" + encodeURIComponent(location.pathname + location.search + (/[zc]=[\\w-]/.test(location.hash) ? "" : location.hash))`;
  const shown = (sel) => `(() => { const e = document.querySelector(${J(sel)}); return !!e && !e.hidden && getComputedStyle(e).display !== "none" && e.getBoundingClientRect().width > 0; })()`;

  // ---- another answer (a 404): nothing
  mode = "none";
  check(await load() && await until(`!!window.sagebrush?.workspace`, 30000), "the notebook page");
  check(await ev(`!(${shown(SLOT)}) && document.querySelector(${J(SLOT)}).childElementCount === 0`), "a 404 from the endpoint: nothing in the bar");

  // ---- signed out: Sign in at the top right, right of Share, back to this page
  mode = "out";
  check(await load(), "signed out: loaded");
  check(await until(shown(SLOT + " a.sbacct-in"), 8000), "signed out: \"Sign in\" in the bar");
  const signin = await ev(`(() => { const a = document.querySelector("${SLOT} a"); return { text: a.textContent, href: a.getAttribute("href"), want: ${signInWant} }; })()`);
  await shot("notebook-signed-out");
  check(signin.text === "Sign in" && signin.href === signin.want, "…to the site's sign-in and back to this page", signin);
  // (a page whose address holds a quick link: its Sign in goes back to the page without the link's cells, the address
  // read in the page, the href checked for no fragment at all, not against signInUrl's own rule)
  // (a query of its own, so the page loads anew: a fragment alone would only scroll the page already there)
  check(await load(base + "?ql=1#m=sage&z=abc-_123") && await until(shown(SLOT + " a.sbacct-in"), 8000), "signed out, a quick link's page: loaded");
  const ql = await ev(`({ hash: location.hash, href: document.querySelector("${SLOT} a").getAttribute("href"), back: "/auth/login?return=" + encodeURIComponent(location.pathname + location.search) })`);
  check(/z=abc-_123/.test(ql.hash) && ql.href === ql.back && !/abc-_123|%23/.test(ql.href), "…its Sign in leaves the quick link's cells out of the return", ql);
  check(await load(base + "?ql=2#leaves") && await until(shown(SLOT + " a.sbacct-in"), 8000) && (await ev(`location.hash === "#leaves" && document.querySelector("${SLOT} a").getAttribute("href").endsWith("%23leaves")`)), "…another fragment stays in the return");
  const where = await ev(`(() => { const r = document.querySelector("${SLOT}").getBoundingClientRect(), h = document.querySelector("header").getBoundingClientRect(); return { top: r.top, bottom: r.bottom, right: r.right, w: innerWidth, hTop: h.top, hBottom: h.bottom, inHeader: !!document.querySelector("header ${SLOT}"), afterShare: !!(document.querySelector("#sharebtn").compareDocumentPosition(document.querySelector("${SLOT}")) & Node.DOCUMENT_POSITION_FOLLOWING) }; })()`);
  check(where.inHeader && where.afterShare && where.top >= where.hTop - 1 && where.bottom <= where.hBottom + 1 && where.right > where.w * 0.75, "…at the top right of the page's bar, right of Share", where);
  await ev(`localStorage.setItem("sagebrush-files-sidebar", "1")`);
  check(await load() && await until(`!!document.querySelector("#wssidebar .sbfiles")`, 15000), "the files shown");
  check(await ev(`!document.querySelector("#wssidebar .facct, #wssidebar .sbacct, #wssidebar a[href^='/auth/login']")`), "the files' foot has no account: one place for it, the bar");

  // ---- the Storage panel signed out, in a browser that never synced: nothing about sync, once its status is read
  hold = true;
  await storage();
  check(await until(`!!document.querySelector(".sbfprev .sync") || !!document.querySelector(".sbfprev")`, 8000), "the Storage panel, never synced here");
  for (let i = 0; i < 80 && !held.length; i++) await sleep(100);
  const asked = held.length > 0;
  hold = false;
  for (const id of held.splice(0)) await answer(id, 401, { error: "sign in first" });
  check(asked && await until(`${syncText} === ""`, 8000), "…signed out: sync isn't spoken of", await ev(syncText).catch(() => null));
  await ev(`document.querySelector(".sbfprev .ph .x").click()`);
  // ---- …and in one that synced before: checking first, then Sign in (not Share)
  check(await ev(`(async () => {
    const names = (await indexedDB.databases()).map((d) => d.name).filter((n) => /workspace/.test(n));
    for (const name of names) {
      const db = await new Promise((ok, no) => { const r = indexedDB.open(name); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
      if (db.objectStoreNames.contains("meta") && db.objectStoreNames.contains("entries")) { await new Promise((ok, no) => { const tx = db.transaction("meta", "readwrite"); tx.objectStore("meta").put({ ns: "a".repeat(64) + ":1:x", gen: 1, off: true }, "sync:current"); tx.oncomplete = ok; tx.onabort = () => no(tx.error); }); db.close(); return true; }
      db.close();
    }
    return names; })()`) === true, "(a browser that synced before)");
  hold = true;
  await storage();
  check(await until(`${syncText} === "Sync Checking sync…"`, 8000), "the Storage panel: \"Checking sync…\" until sync's status is read", await ev(syncText).catch(() => null));
  hold = false;
  for (const id of held.splice(0)) await answer(id, 401, { error: "sign in first" });
  check(await until(`${syncText} === "Sync Sign in to use sync"`, 8000), "…then, signed out: \"Sign in to use sync\"", await ev(syncText).catch(() => null));
  check(await ev(`(() => { const a = [...document.querySelectorAll(".sbfprev .sync a")].find((x) => x.textContent === "Sign in"); return !!a && a.getAttribute("href") === ${signInWant}; })()`), "…its Sign in is the sign-in itself, back to this page (no share dialog)");
  await ev(`document.querySelector(".sbfprev .ph .x").click()`);

  // ---- signed in: the initial, its menu, Sync and storage, Sign out
  mode = "in";
  check(await load(), "signed in: loaded");
  // (the notebook's name takes no keys, and there is no Storage panel, till this browser's files are open)
  check(await until(`!!window.sagebrush?.workspace && !document.body.classList.contains("opening")`, 30000), "signed in: its files are open, and a notebook is shown");
  check(await until(shown(SLOT + " .sbacct-btn"), 8000), "signed in: the account's button in the bar");
  const btn = await ev(`(() => { const b = document.querySelector("${SLOT} .sbacct-btn"); return { text: b.textContent, title: b.title, label: b.getAttribute("aria-label"), popup: b.getAttribute("aria-haspopup") }; })()`);
  check(btn.text === "A" && btn.title === "Ada Lovelace (ada@example.org)" && btn.label === "Account: Ada Lovelace (ada@example.org)" && btn.popup === "menu", "…its initial, the name and email its title", btn);
  await ev(`document.querySelector("${SLOT} .sbacct-btn").click()`);
  const menu = await ev(`(() => { const m = document.querySelector("${SLOT} .sbacct-menu"); return { open: !m.hidden, who: m.querySelector(".sbacct-who").innerText.replace(/\\s+/g, " ").trim(), items: [...m.querySelectorAll("button")].map((b) => b.textContent), expanded: document.querySelector("${SLOT} .sbacct-btn").getAttribute("aria-expanded"), focus: document.activeElement?.textContent }; })()`);
  await shot("notebook-signed-in-menu");
  check(menu.open && menu.who === "Ada Lovelace ada@example.org" && J(menu.items) === J(["Account…", "Sync and storage…", "Sign out"]) && menu.expanded === "true" && menu.focus === "Account…", "its menu: who is signed in, Account…, Sync and storage…, Sign out (its first item focused)", menu);
  await ev(`(document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })), 1)`);
  check(await ev(`document.querySelector("${SLOT} .sbacct-menu").hidden && document.activeElement === document.querySelector("${SLOT} .sbacct-btn")`), "Escape closes it, back to its button");
  // Account…: the account's own email and id, a Copy for the id; Escape closes it, as Done does
  await ev(`document.querySelector("${SLOT} .sbacct-btn").click()`);
  await ev(`[...document.querySelectorAll("${SLOT} .sbacct-menu button")].find((b) => b.textContent === "Account…").click()`);
  check(await until(`!!document.querySelector("dialog.sbacct-dlg[open]")`, 5000), "Account… opens the Account dialog");
  const dlg = await ev(`(() => { const d = document.querySelector("dialog.sbacct-dlg"); return { title: d.querySelector("h2").textContent, rows: [...d.querySelectorAll(".sbacct-row")].map((r) => [r.querySelector("dt").textContent, r.querySelector("dd").textContent, r.querySelector("button")?.textContent ?? null]), modal: d.matches(":modal"), menuHidden: document.querySelector("${SLOT} .sbacct-menu").hidden, focus: document.activeElement?.textContent }; })()`);
  await shot("notebook-account-dialog");
  check(dlg.title === "Account" && J(dlg.rows) === J([["Email", "ada@example.org", null], ["Account id", ME.account_id, "Copy"]]) && dlg.modal && dlg.menuHidden && dlg.focus === "Done", "…its email and Sagebrush account id (only the viewer's own), the id's Copy, modal, Done focused", dlg);
  // Copy: the id itself on the clipboard (or, where the clipboard is refused, the id selected)
  await send("Browser.grantPermissions", { permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"], origin: new URL(base).origin }).catch(() => {});
  await ev(`[...document.querySelectorAll("dialog.sbacct-dlg button")].find((b) => b.textContent === "Copy").click()`);
  await until(`["Copied", "Selected"].includes([...document.querySelectorAll("dialog.sbacct-dlg .sbacct-row button")][0]?.textContent)`, 3000);
  const copied = await ev(`(async () => { const b = [...document.querySelectorAll("dialog.sbacct-dlg .sbacct-row button")][0]?.textContent; return { b, got: b === "Copied" ? await navigator.clipboard.readText() : String(getSelection()) }; })()`).catch((e) => ({ err: String(e) }));
  check(copied.got === ME.account_id, "…Copy copies the id itself (or selects exactly it where the clipboard is refused)", copied);
  // a person's Escape closes it and removes it, focus back on the account's button; so does Done
  await press("Escape", "Escape", 27);
  check(await until(`!document.querySelector("dialog.sbacct-dlg")`, 3000) && await ev(`document.activeElement === document.querySelector("${SLOT} .sbacct-btn")`), "…Escape closes it, removes it, focus back on the account's button", await ev(`document.activeElement?.className`).catch(() => null));
  await ev(`document.querySelector("${SLOT} .sbacct-btn").click()`);
  await ev(`[...document.querySelectorAll("${SLOT} .sbacct-menu button")].find((b) => b.textContent === "Account…").click()`);
  await until(`!!document.querySelector("dialog.sbacct-dlg[open]")`, 5000);
  await ev(`[...document.querySelectorAll("dialog.sbacct-dlg button")].find((b) => b.textContent === "Done").click()`);
  check(await until(`!document.querySelector("dialog.sbacct-dlg")`, 3000) && await ev(`document.activeElement === document.querySelector("${SLOT} .sbacct-btn")`), "…Done closes it, focus back on the account's button");
  // (the browser says that a dialog closed a moment after it did: whoever is at something else by then stays there)
  await ev(`document.querySelector("${SLOT} .sbacct-btn").click()`);
  await ev(`[...document.querySelectorAll("${SLOT} .sbacct-menu button")].find((b) => b.textContent === "Account…").click()`);
  await until(`!!document.querySelector("dialog.sbacct-dlg[open]")`, 5000);
  await ev(`([...document.querySelectorAll("dialog.sbacct-dlg button")].find((b) => b.textContent === "Done").click(), document.getElementById("nbname").focus(), 1)`);
  await until(`!document.querySelector("dialog.sbacct-dlg")`, 3000); await sleep(200);
  check(await ev(`document.activeElement?.id === "nbname"`), "…closed, and the notebook's name pressed in the same moment: the focus stays in the name", await ev(`document.activeElement?.className`).catch(() => null));
  await ev(`document.querySelector("${SLOT} .sbacct-btn").click()`);
  await ev(`[...document.querySelectorAll("${SLOT} .sbacct-menu button")].find((b) => b.textContent === "Sync and storage…").click()`);
  check(await until(`[...document.querySelectorAll(".sbfprev h4")].some((h) => h.textContent === "Sync")`, 8000), "Sync and storage… opens the Storage panel, with its sync section");
  await ev(`document.querySelector(".sbfprev .ph .x")?.click()`);

  // ---- File > Open…'s dialog: no account in it
  await ev(`(document.dispatchEvent(new KeyboardEvent("keydown", { key: "o", ctrlKey: true, bubbles: true, cancelable: true })), 1)`);
  check(await until(`!!document.querySelector(".sbfopen .sbfiles")`, 5000) && await ev(`!document.querySelector(".sbfopen .facct, .sbfopen .sbacct")`), "File > Open…'s dialog: no account in it");
  await ev(`(document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })), 1)`);
  await until(`!document.querySelector(".sbfopen")`, 5000);

  // ---- Sign out: asked first, with what stays and what this browser forgets
  await ev(`window.__before = 1, 1`);
  const ASK = `document.querySelector("${SLOT} dialog.sbacct-ask[open]")`;
  const askOut = async () => {
    await ev(`document.querySelector("${SLOT} .sbacct-btn").click()`);
    await ev(`[...document.querySelectorAll("${SLOT} .sbacct-menu button")].find((b) => b.textContent === "Sign out").click()`);
    return ev(`(() => { const d = ${ASK}; return d && { title: d.querySelector("h2").textContent, says: [...d.querySelectorAll("p")].map((p) => p.textContent), buttons: [...d.querySelectorAll("button")].map((b) => b.textContent), on: document.activeElement.textContent }; })()`);
  };
  const plain = await askOut();
  await shot("notebook-sign-out");
  check(J(plain) === J({ title: "Sign out?", says: [], buttons: ["Cancel", "Sign out"], on: "Cancel" }), "Sign out asks first, Cancel focused", plain);
  await press("Escape", "Escape", 27);
  await sleep(500);
  check(await ev(`!${ASK} && window.__before === 1 && document.activeElement === document.querySelector("${SLOT} .sbacct-btn")`) && !logouts.length, "…Escape: still signed in, the focus back on the account's button", logouts);
  await ev(`localStorage.setItem("sb-hosts-v1", JSON.stringify([{ id: "a" }, { id: "b" }]))`);
  const two = await askOut();
  check(/^This browser forgets your 2 computers, .*Pair them again/.test(two?.says[0] ?? ""), "…with hosts paired: that they're forgotten", two);
  await ev(`${ASK}.querySelector(".sbacct-foot button").click()`);
  await sleep(500);
  check(await ev(`!${ASK} && window.__before === 1 && localStorage.getItem("sb-hosts-v1") !== null`) && !logouts.length, "…Cancel: still signed in, the hosts still there", logouts);
  await askOut();
  await ev(`[...${ASK}.querySelectorAll("button")].find((b) => b.textContent === "Sign out").click()`);
  check(await until(`!window.__before && document.readyState === "complete"`, 15000), "Sign out asks the server to sign out, then reloads the page");
  check(J(logouts) === J(["POST"]), "…after the site's sign-out (POST /auth/logout)", logouts);
  check(await until(`document.querySelector("${SLOT} a")?.textContent === "Sign in"`, 15000), "…and the page is signed out: \"Sign in\"");

  // ---- the board page: the same control, right of its Share
  const B = '#board [data-sbb="acct"]';
  mode = "out";
  check(await load(base + "board/"), "the board page, signed out: loaded");
  await until(`document.querySelector(${J(B + " a")})?.textContent === "Sign in"`, 10000); await shot("board-signed-out");
  check(await until(`document.querySelector(${J(B + " a")})?.textContent === "Sign in"`, 10000) && await ev(`document.querySelector(${J(B + " a")}).getAttribute("href") === ${signInWant}`), "the board page, signed out: \"Sign in\", back to this board");
  mode = "in";
  check(await load(base + "board/"), "the board page, signed in: loaded");
  check(await until(shown(B + " .sbacct-btn"), 10000), "the board page, signed in: the account's button");
  await ev(`document.querySelector(${J(B + " .sbacct-btn")}).click()`);
  const bItems = await ev(`[...document.querySelectorAll(${J(B + " .sbacct-menu button")})].map((b) => b.textContent)`);
  await shot("board-signed-in-menu");
  // (wider than a phone, the bar as before: Sagebrush whole, ⤢ on it, no Show everything in ⋯, ▶ Run this board's code)
  const wide = await ev(`(() => { const run = document.querySelector('#board [data-sbb="runpaused"]'); run.hidden = false; const t = run.innerText.trim(); run.hidden = true;
    return { home: document.querySelector('#board [data-sbb="home"]').innerText.trim(), fit: !!document.querySelector('#board [data-sbb="fit"]').getClientRects().length, fititem: getComputedStyle(document.querySelector('#board [data-sbb="fititem"]')).display, run: t }; })()`);
  check(wide.home === "Sagebrush" && wide.fit && wide.fititem === "none" && wide.run === "▶ Run this board's code", "…at a desktop width the bar as before: Sagebrush, ⤢, ▶ Run this board's code; no Show everything in ⋯", wide);
  check(J(bItems) === J(["Account…", "Sync and storage…", "Sign out"]), "…its menu", bItems);
  // the board's Account: inside the board's root (so the board holds its keys and clipboard while it is open, as for
  // its own dialogs), and a person's Escape closes it
  await ev(`[...document.querySelectorAll(${J(B + " .sbacct-menu button")})].find((b) => b.textContent === "Account…").click()`);
  check(await until(`!!document.querySelector("#board dialog.sbacct-dlg[open]")`, 5000), "the board page: Account… opens the dialog, inside the board's root");
  // (#6298: the File menu's keys typed on its focused Done, Ctrl+O, Cmd+O and Ctrl+Alt+N: their own defaults (the
  //  browser's Open) prevented as the key comes in, before the dialog's own keys, which stop it there, see it; nothing
  //  opened behind it, the dialog still open)
  const acctKeys = await ev(`(() => { const d = document.activeElement, done = d?.textContent === "Done" && !!d.closest("dialog.sbacct-dlg[open]");
    return [{ key: "o", ctrlKey: true }, { key: "o", metaKey: true }, { key: "n", code: "KeyN", ctrlKey: true, altKey: true }].map((k) => { const e = new KeyboardEvent("keydown", { ...k, bubbles: true, cancelable: true }); d.dispatchEvent(e); return done && e.defaultPrevented; }); })()`);
  await sleep(600);
  check(J(acctKeys) === J([true, true, true]) && await ev(`!document.querySelector(".sbfopen") && !!document.querySelector("#board dialog.sbacct-dlg[open]")`), "…with it open, Done focused: Ctrl+O's own default (the browser's Open) is prevented, as Cmd+O's and Ctrl+Alt+N's; nothing opened behind it", acctKeys);
  await press("Escape", "Escape", 27);
  check(await until(`!document.querySelector("dialog.sbacct-dlg")`, 3000), "…a person's Escape closes it");
  // in Edit, a note selected (on page 1 of 2): a closed menu's button keeping the focus leaves the note its keys (an
  // arrow moves it); in the open account menu, the keys are the menu's: an arrow, Ctrl+X and PageDown leave the note
  // and the page; Enter on its focused item runs it, and Enter on the File button opens its menu; the note's editor
  // never opens
  await ev(`window.sagebrush.board.load(${J({ title: "Keys", pages: [{ nodes: [{ id: "k1", title: "A note", text: "selected", x: 0, y: 0, w: 240 }] }, { nodes: [{ id: "k2", title: "Page 2", x: 0, y: 0, w: 240 }] }] })}).then(() => 1)`);
  await until(`!!window.board?.item("k1")`, 10000);
  await ev(`window.sagebrush.board.editing(true), 1`);
  await sleep(300);
  await ev(`document.querySelector('#board [data-sbb="filebtn"]').focus()`);
  const k1 = await ev(`(() => { const r = window.board.clientRect("k1"); return { x: r.left + r.width / 2, y: r.top + 10 }; })()`);
  for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: k1.x, y: k1.y, button: "left", clickCount: 1 });
  check(await until(`window.board.grip === "k1" && !window.board.editing`, 3000), "the board page, in Edit: a click selects its note");
  const x0 = await ev(`window.board.item("k1").x`);
  // (the board's saves, counted: each write of it to this browser's storage)
  await ev(`(() => { window.__saves = 0; const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (this === localStorage && String(k).startsWith("sagebrush-board:")) window.__saves++; return set.call(this, k, v); }; return 1; })()`);
  await press("ArrowRight", "ArrowRight", 39);
  check(await until(`window.board.item("k1").x === ${x0} + 1`, 2000), "…with the File button keeping the focus, menu closed: ArrowRight moves the clicked note", { x0, x: await ev(`window.board.item("k1").x`), focus: await ev(`document.activeElement?.dataset?.sbb ?? null`) });
  check(await until(`window.__saves > 0`, 3000), "…and saves the board (so the saves counted below are seen)", await ev(`window.__saves`));
  const at0 = await ev(`JSON.stringify(window.board.item("k1"))`);
  await ev(`document.querySelector(${J(B + " .sbacct-btn")}).click()`);
  await press("ArrowDown", "ArrowDown", 40);
  check(await ev(`JSON.stringify(window.board.item("k1"))`) === at0, "…the account's menu open: ArrowDown leaves the selected note where it was");
  await ev(`(document.activeElement.dispatchEvent(new ClipboardEvent("cut", { clipboardData: new DataTransfer(), bubbles: true, cancelable: true })), 1)`);
  await press("PageDown", "PageDown", 34);
  await sleep(300);
  check(await ev(`!!window.board.item("k1") && window.board.grip === "k1"`), "…Ctrl+X (a cut) and PageDown there leave the note, selected, on its page");
  // (Enter as a keyboard types it, its text "\r" with it: a focused button's Enter clicks it)
  const enter = async () => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, ...(type === "keyDown" ? { text: "\r" } : {}) }); };
  await ev(`[...document.querySelectorAll(${J(B + " .sbacct-menu button")})].find((b) => b.textContent === "Account…").focus()`);
  await enter();
  check(await until(`!!document.querySelector("#board dialog.sbacct-dlg[open]")`, 5000) && await ev(`!window.board.editing`), "…Enter on its focused item (Account…) runs it, and the note's editor doesn't open", await ev(`window.board.editing`));
  // (#5021: Account open, a person's Delete and Backspace are the dialog's: the selected note stays, unchanged and
  // selected, the board unchanged and not saved)
  const before = await ev(`(async () => ({ k1: JSON.stringify(window.board.item("k1")), file: await window.sagebrush.board.json(), saves: window.__saves }))()`);
  await press("Delete", "Delete", 46);
  await press("Backspace", "Backspace", 8);
  await sleep(500);
  const after = await ev(`(async () => ({ k1: JSON.stringify(window.board.item("k1")), grip: window.board.grip, file: await window.sagebrush.board.json(), saves: window.__saves, open: !!document.querySelector("#board dialog.sbacct-dlg[open]") }))()`);
  check(after.k1 === before.k1 && after.grip === "k1" && after.file === before.file && after.saves === before.saves && after.open, "…Account open: Delete and Backspace leave the selected note, unchanged and selected, and the board unchanged and unsaved", { k1: [before.k1, after.k1], grip: after.grip, same: after.file === before.file, saves: [before.saves, after.saves], open: after.open });
  await press("Escape", "Escape", 27);
  await until(`!document.querySelector("dialog.sbacct-dlg")`, 3000);
  await ev(`document.querySelector('#board [data-sbb="filebtn"]').focus()`);
  await enter();
  check(await until(`!document.querySelector('#board [data-sbb="filemenu"]').hidden`, 3000) && await ev(`!window.board.editing`), "…Enter on the File button opens its menu, not the note's editor", await ev(`window.board.editing`));
  // (#6268: File open, the focus on its button: PageDown is the menu's, the page and the selection stay)
  await press("PageDown", "PageDown", 34);
  await sleep(300);
  check(await ev(`!!window.board.item("k1") && window.board.grip === "k1" && !document.querySelector('#board [data-sbb="filemenu"]').hidden`), "…File open, the focus on its button: PageDown leaves the page, the selection and the menu");
  // (Escape in File, an item focused: the menu closes, the focus back on File; the same in ⋯)
  await ev(`[...document.querySelectorAll('#board [data-sbb="filemenu"] button')].find((b) => b.getClientRects().length).focus()`);
  await press("Escape", "Escape", 27);
  check(await until(`document.querySelector('#board [data-sbb="filemenu"]').hidden && document.activeElement?.dataset?.sbb === "filebtn"`, 2000) && await ev(`window.board.grip === "k1"`), "…Escape in File, an item focused: the menu closes, the focus back on File, the note still selected", await ev(`[document.activeElement?.dataset?.sbb, document.querySelector('#board [data-sbb="filemenu"]').hidden]`));
  await ev(`document.querySelector('#board [data-sbb="menubtn"]').click()`);
  await ev(`document.querySelector('#board [data-sbb="helpitem"]').focus()`);
  await press("Escape", "Escape", 27);
  check(await until(`document.querySelector('#board [data-sbb="menu"]').hidden && document.activeElement?.dataset?.sbb === "menubtn"`, 2000) && await ev(`!document.querySelector("#board [data-sbb=helpdlg]")?.open`), "…Escape in ⋯, Help focused: the menu closes, the focus back on ⋯, Help not opened");
  // (the account's menu: ArrowDown moves to the next item; Escape closes it and the note stays selected)
  await ev(`document.querySelector(${J(B + " .sbacct-btn")}).click()`);
  await until(`document.activeElement?.textContent === "Account…"`, 2000);
  await press("ArrowDown", "ArrowDown", 40);
  check(await until(`document.activeElement?.textContent === "Sync and storage…"`, 2000), "…the account's menu: ArrowDown moves to its next item", await ev(`document.activeElement?.textContent`));
  await press("ArrowUp", "ArrowUp", 38);
  check(await until(`document.activeElement?.textContent === "Account…"`, 2000), "…and ArrowUp back");
  await press("Escape", "Escape", 27);
  check(await until(`!document.querySelector(${J(B + " .sbacct-menu")}) || document.querySelector(${J(B + " .sbacct-menu")}).hidden`, 2000) && await ev(`window.board.grip === "k1"`), "…Escape closes the account's menu and the note stays selected", await ev(`window.board.grip`));
  // (#6462: the account's menu open, Shift+Tab back to File and Enter: File opens and the account's menu is closed, as a
  //  click on File closes it; the focus leaving the account's menu for anything outside it closes it)
  const shiftTab = async () => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Tab", code: "Tab", windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9, modifiers: 8 }); };
  const acctOpen = `!document.querySelector(${J(B + " .sbacct-menu")}).hidden || document.querySelector(${J(B + " .sbacct-btn")}).getAttribute("aria-expanded") === "true"`;
  await ev(`document.querySelector(${J(B + " .sbacct-btn")}).click()`);
  await until(`document.activeElement?.textContent === "Account…"`, 2000);
  for (let i = 0; i < 20 && await ev(`document.activeElement?.dataset?.sbb !== "filebtn"`); i++) await shiftTab();
  check(await ev(`document.activeElement?.dataset?.sbb === "filebtn"`) && await ev(`!(${acctOpen})`), "…the account's menu open, Shift+Tab back to File: the account's menu closes", await ev(`[document.activeElement?.dataset?.sbb ?? document.activeElement?.className, ${acctOpen}]`));
  await enter();
  check(await until(`!document.querySelector('#board [data-sbb="filemenu"]').hidden`, 3000) && await ev(`!(${acctOpen})`), "…then Enter on File: File opens and the account's menu stays closed", await ev(`[document.querySelector('#board [data-sbb="filemenu"]').hidden, ${acctOpen}]`));
  await press("Escape", "Escape", 27);
  // (the focus on the account's button, its menu open, Shift+Tab from the button out of its slot: closed as well; Tab
  //  within the menu (from its button to its first item) leaves it open)
  await ev(`document.querySelector(${J(B + " .sbacct-btn")}).click()`);
  await until(`document.activeElement?.textContent === "Account…"`, 2000);
  await shiftTab();
  check(await ev(`document.activeElement === document.querySelector(${J(B + " .sbacct-btn")}) && (${acctOpen})`), "…Shift+Tab from its first item to its own button leaves the account's menu open", await ev(`[document.activeElement?.className, ${acctOpen}]`));
  await shiftTab();
  check(await ev(`!(${acctOpen})`), "…and Shift+Tab on out of the account's slot closes it", await ev(`[document.activeElement?.dataset?.sbb ?? document.activeElement?.className, ${acctOpen}]`));
  // (Enter on a focused button of a panel in the board that isn't a <dialog> (as Submit's is: a role=dialog div, its
  //  Close), a note selected: the button is pressed, the panel closes, the note's editor doesn't open)
  await ev(`(() => { const p = document.createElement("div"); p.setAttribute("role", "dialog"); p.id = "kpanel"; const b = document.createElement("button"); b.textContent = "Close"; b.onclick = () => { p.hidden = true; }; p.append(b); document.querySelector("#board").append(p); b.focus(); return 1; })()`);
  await enter();
  check(await until(`document.getElementById("kpanel").hidden`, 3000) && await ev(`!window.board.editing && window.board.grip === "k1"`), "…Enter on a panel's focused Close (a role=dialog panel in the board) presses it, not the note's editor", await ev(`[window.board.editing, document.getElementById("kpanel").hidden]`));
  await ev(`(document.getElementById("kpanel").remove(), 1)`);
  const key = async (k, code, vk, modifiers = 0, text) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers, ...(type === "keyDown" && text ? { text } : {}) }); };
  const count = () => ev(`window.sagebrush.board.snapshot().items.length`);
  const clickK1 = async () => { const at = await ev(`(() => { const r = window.board.clientRect("k1"); return { x: r.left + r.width / 2, y: r.top + 10 }; })()`); for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: "left", clickCount: 1 }); await until(`window.board.grip === "k1"`, 2000); };
  // (a bar's button that kept the focus after a note was clicked leaves the board its keys: Alt+Enter adds a note below)
  await ev(`document.querySelector('#board [data-sbb="help"]').focus()`);
  await clickK1();
  const n0 = await count();
  await key("Enter", "Enter", 13, 1);
  check(await until(`window.sagebrush.board.snapshot().items.length === ${n0} + 1`, 3000), "…Help keeping the focus, a note selected: Alt+Enter adds a note below it", { n0, n: await count() });
  await press("Escape", "Escape", 27);
  await sleep(200);
  await ev(`window.sagebrush.board.editing(false), 1`);
  await ev(`window.sagebrush.board.editing(true), 1`);
  await sleep(200);
  await clickK1();
  // (Find open: Escape in File closes File, Find stays)
  await ev(`document.querySelector('#board [data-sbb="filebtn"]').focus()`);
  await key("f", "KeyF", 70, 2);
  await until(`!document.querySelector('#board [data-sbb="find"]').hidden`, 2000);
  await ev(`document.querySelector('#board [data-sbb="filebtn"]').click()`);
  await ev(`[...document.querySelectorAll('#board [data-sbb="filemenu"] button')].find((b) => b.getClientRects().length).focus()`);
  await press("Escape", "Escape", 27);
  check(await until(`document.querySelector('#board [data-sbb="filemenu"]').hidden && !document.querySelector('#board [data-sbb="find"]').hidden`, 2000), "…Find open: Escape in File closes File, Find stays", await ev(`[document.querySelector('#board [data-sbb="filemenu"]').hidden, document.querySelector('#board [data-sbb="find"]').hidden]`));
  await ev(`(document.querySelector('#board [data-sbb="findq"]').focus(), 1)`);
  await press("Escape", "Escape", 27);
  await until(`document.querySelector('#board [data-sbb="find"]').hidden`, 2000);
  // (File opened first, then Find: Escape in Find closes Find, File stays open, as before)
  await ev(`document.querySelector('#board [data-sbb="filebtn"]').focus()`);
  await enter();
  await until(`!document.querySelector('#board [data-sbb="filemenu"]').hidden`, 2000);
  await key("f", "KeyF", 70, 2);
  await until(`!document.querySelector('#board [data-sbb="find"]').hidden`, 2000);
  await ev(`(document.querySelector('#board [data-sbb="findq"]').focus(), 1)`);
  await press("Escape", "Escape", 27);
  check(await until(`document.querySelector('#board [data-sbb="find"]').hidden`, 2000) && await ev(`!document.querySelector('#board [data-sbb="filemenu"]').hidden`), "…File open first, then Find: Escape in Find closes Find, File stays open", await ev(`[document.querySelector('#board [data-sbb="find"]').hidden, document.querySelector('#board [data-sbb="filemenu"]').hidden]`));
  await ev(`(document.querySelector('#board [data-sbb="filemenu"]').hidden = true, 1)`);
  // (Account opened first, then Find: Escape in Find closes Find, the focus not taken to Account's button)
  await ev(`document.querySelector(${J(B + " .sbacct-btn")}).click()`);
  await until(`document.activeElement?.textContent === "Account…"`, 2000);
  await ev(`(document.querySelector('#board [data-sbb="filebtn"]').focus(), 1)`);
  await key("f", "KeyF", 70, 2);
  await until(`!document.querySelector('#board [data-sbb="find"]').hidden`, 2000);
  await ev(`(document.querySelector('#board [data-sbb="findq"]').focus(), 1)`);
  await press("Escape", "Escape", 27);
  check(await until(`document.querySelector('#board [data-sbb="find"]').hidden`, 2000) && await ev(`!document.activeElement?.classList.contains("sbacct-btn")`), "…Account open first, then Find: Escape in Find closes Find", await ev(`[document.querySelector('#board [data-sbb="find"]').hidden, document.activeElement?.className]`));
  await ev(`(document.querySelector(${J(B + " .sbacct-menu")}) && (document.querySelector(${J(B + " .sbacct-menu")}).hidden = true), 1)`);
  // (a note's drawer open: Escape in the account's menu closes the menu, the drawer stays)
  await clickK1();
  await ev(`(document.querySelector('#board [data-sbb="filebtn"]').focus(), 1)`);
  await key("o", "KeyO", 79, 0, "o");
  const drawerOpen = `!!document.querySelector(".sbb-drawer") && !document.querySelector(".sbb-drawer").hidden`;
  if (await until(drawerOpen, 3000)) {
    await ev(`document.querySelector(${J(B + " .sbacct-btn")}).click()`);
    await until(`document.activeElement?.textContent === "Account…"`, 2000);
    await press("Escape", "Escape", 27);
    check(await until(`document.querySelector(${J(B + " .sbacct-menu")})?.hidden !== false && ${drawerOpen}`, 2000), "…a drawer open: Escape in the account's menu closes the menu, the drawer stays", await ev(drawerOpen));
    await ev(`(document.querySelector(".sbb-drawer-close")?.click(), 1)`);
  } else check(false, "…O opens the selected note's drawer", await ev(`[window.board.grip, window.sagebrush.board.snapshot().page, !!document.querySelector(".sbb-drawer"), document.activeElement?.tagName, document.activeElement?.dataset?.sbb, !!document.querySelector("dialog[open]")]`));
  // (View, page 1 of 2: Space on the focused ? presses it, the page stays)
  await ev(`window.sagebrush.board.editing(false), 1`);
  await sleep(200);
  const p0 = await ev(`window.sagebrush.board.snapshot().page`);
  await ev(`document.querySelector('#board [data-sbb="help"]').focus()`);
  await key(" ", "Space", 32, 0, " ");
  check(await until(`!!document.querySelector("#board [data-sbb=helpdlg]")?.open`, 3000) && await ev(`window.sagebrush.board.snapshot().page === ${p0}`), "…View: Space on the focused ? opens Help, the page stays", await ev(`[window.sagebrush.board.snapshot().page, !!document.querySelector("#board [data-sbb=helpdlg]")?.open]`));
  await press("Escape", "Escape", 27);
  await sleep(200);
  // (View, page 1 of 2: Space on the focused home link turns the page, as before: Space doesn't press a link)
  const p1 = await ev(`window.sagebrush.board.snapshot().page`);
  await ev(`document.querySelector('#board [data-sbb="home"]').addEventListener("click", (e) => { window.__homeClicks = (window.__homeClicks || 0) + 1; e.preventDefault(); }), document.querySelector('#board [data-sbb="home"]').focus()`);
  await key(" ", "Space", 32, 0, " ");
  check(await until(`window.sagebrush.board.snapshot().page !== ${J(p1)}`, 3000) && await ev(`!window.__homeClicks`), "…View: Space on the focused home link turns the page, the link not followed", await ev(`[window.sagebrush.board.snapshot().page, window.__homeClicks]`));
  mode = "none";
  check(await load(base + "board/"), "the board page, a 404: loaded");
  check(await ev(`!(${shown(B)})`), "the board page, a 404: nothing");

  // ---- a phone: Sign in in the bar at the top, in the window, nothing over it
  await ev(`localStorage.setItem("sagebrush-files-sidebar", "0")`).catch(() => {});
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await send("Network.setUserAgentOverride", { userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36" });
  mode = "out";
  check(await load(), "a phone: loaded");
  check(await ev(`document.documentElement.classList.contains("phone")`), "…in the phone layout");
  check(await until(shown(SLOT + " a"), 8000), "a phone: \"Sign in\" shown");
  // (from the top of the page, as it opens: the phone layout scrolls with the page, its bar too)
  await ev(`(scrollTo(0, 0), document.scrollingElement && (document.scrollingElement.scrollTop = 0), 1)`); await sleep(200);
  await shot("phone-signed-out");
  const pa = await ev(rect(SLOT + " a"));
  const covered = await ev(`(() => { const a = document.querySelector("${SLOT} a"), r = a.getBoundingClientRect(); const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return a.contains(at) ? null : (at?.id || at?.className || at?.tagName); })()`);
  check(!!pa && pa.top >= 0 && pa.top < 120 && pa.right <= 390 && pa.left >= 0 && covered === null, "a phone: \"Sign in\" at the top, in the window, nothing over it", { pa, covered });
  // the board page on a narrow phone (280 to 450 px), signed in and out, on a board of one, two and three pages, its
  // code running or paused (▶ Run shown): the whole bar in the window, each of its targets 24 px or spaced as one of
  // 24 px (WCAG 2.2's 2.5.8), the account's control uncovered; with pages,
  // the page picker is ⋯'s Page item, its whole page name in the window, its list turning the page (the item following),
  // and PageDown still turning it. At 560 px the bar is as wide screens have it: the page picker on the bar, no Page item
  // (401 and 450: just above 400 px, the default board's wide bar went past the window's edge, #6267)
  const barOut = (acct) => ev(`(() => { const a = document.querySelector(${J(B)} + " " + ${J(acct)}), r = a?.getBoundingClientRect(), at = r && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    const out = [...document.querySelectorAll("#board [data-sbb=top] button, #board [data-sbb=top] a, #board [data-sbb=top] select")].filter((e) => e.getClientRects().length && !e.closest(".menu")).map((e) => [e.dataset.sbb || e.className, e.getBoundingClientRect()]).filter(([, q]) => q.left < 0 || q.right > innerWidth + 0.5 || q.width === 0).map(([n, q]) => n + "@" + Math.round(q.left) + "-" + Math.round(q.right));
    // (WCAG 2.2's 2.5.8: a target under 24 by 24 px, its 24-px circle at its center clear of every other target and of
    //  the other small targets' circles)
    const ts = [...document.querySelectorAll("#board [data-sbb=top] button, #board [data-sbb=top] a, #board [data-sbb=top] select")].filter((e) => e.getClientRects().length && !e.closest(".menu")).map((e) => [e.dataset.sbb || e.className, e.getBoundingClientRect()]);
    const small = (q) => q.width < 24 || q.height < 24, cx = (q) => q.left + q.width / 2, cy = (q) => q.top + q.height / 2;
    const near = (q, p) => Math.hypot(Math.max(p.left - cx(q), 0, cx(q) - p.right), Math.max(p.top - cy(q), 0, cy(q) - p.bottom)) < 12;
    const tight = ts.filter(([, q]) => small(q)).flatMap(([n, q]) => ts.filter(([m, p]) => m !== n && (near(q, p) || (small(p) && Math.hypot(cx(q) - cx(p), cy(q) - cy(p)) < 24))).map(([m]) => n + "~" + m + "@" + q.width.toFixed(1)));
    return { acct: r ? [Math.round(r.left), Math.round(r.right)] : null, covered: !a ? "none" : a.contains(at) ? null : (at?.className || at?.tagName), out, tight, width: innerWidth }; })()`);
  const LONG = "A page whose name runs well past the width of a small phone";
  const boards = [
    ["one page", { title: "One page", nodes: [{ id: "q1", title: "One", x: 0, y: 0 }] }, []],
    ["two pages", { title: "Two pages", pages: [{ title: "West", nodes: [{ id: "w1", title: "W", x: 0, y: 0 }] }, { title: LONG, nodes: [{ id: "w2", title: "L", x: 0, y: 0 }] }] }, ["1. West", "2. " + LONG]],
    ["three pages", { title: "Three pages", pages: [{ title: "East", nodes: [{ id: "p1", title: "E", x: 0, y: 0 }] }, { title: "West", nodes: [{ id: "p2", title: "W", x: 0, y: 0 }] }, { title: "North", nodes: [{ id: "p3", title: "N", x: 0, y: 0 }] }] }, ["1. East", "2. West", "3. North"]],
  ];
  // (the item, its visible text's own right edge too, measured on the text, not the box; its title, the whole name)
  const pageItem = () => ev(`(() => { const i = document.querySelector('#board [data-sbb="pageitem"]'), r = i.getClientRects().length ? i.getBoundingClientRect() : null, g = document.createRange(); g.selectNodeContents(i); const t = [...g.getClientRects()].filter((q) => q.width > 0 && q.bottom <= (r?.bottom ?? 0) + 1); return { text: i.innerText.replace(/\\s+/g, " ").trim(), cur: document.querySelector('#board [data-sbb="pagecur"]').textContent, title: i.title, box: r && [Math.round(r.left), Math.round(r.right), Math.round(r.height)], textRight: t.length ? Math.round(Math.max(...t.map((q) => q.right))) : null, width: innerWidth }; })()`);
  const itemOk = (it, name) => it.cur === name && it.title === name && it.box && it.box[0] >= 0 && it.box[1] <= it.width && it.textRight !== null && it.textRight <= it.width;
  for (const w of [280, 320, 335, 360, 390, 401, 450]) {
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: 640, deviceScaleFactor: 2, mobile: true });
    for (const who of ["in", "out"]) {
      mode = who;
      const acct = who === "in" ? ".sbacct-btn" : "a", bad = [];
      check(await load(base + "board/"), `a ${w}-px phone, the board page signed ${who}: loaded`);
      check(await until(shown(B + " " + acct), 10000), `…its account's control shown`);
      for (const [what, doc, names] of boards) for (const paused of [false, true]) {
        const here = `${what}${paused ? ", paused" : ""}`;
        await ev(`window.sagebrush.board.load(${J(doc)}).then(() => 1)`); await sleep(300);
        await ev(`(document.querySelector('#board [data-sbb="runpaused"]').hidden = ${!paused}, 1)`); await sleep(150);
        const b = await barOut(acct);
        // (with 8 px to spare: the bar's width is the fonts', and CI's measure a few pixels wider than a developer's)
        if (!(b.acct && b.acct[0] >= 0 && b.acct[1] <= b.width - 8 && b.covered === null && !b.out.length && !b.tight.length)) bad.push({ here, ...b });
        if (!names.length) continue;
        // (⋯'s Page item: the whole name of the page shown (the page the board is on: it keeps the one last shown), in
        //  the window)
        await ev(`(document.querySelector('#board [data-sbb="menubtn"]').click(), 1)`);
        let it = await pageItem();
        const k = names.indexOf(it.cur), j = (k + 1) % names.length;
        if (k < 0 || !itemOk(it, names[k]) || (names[k].length < 30 && !it.text.includes(names[k]))) bad.push({ here, item: it });
        // (its list: the pages, this one marked; another chosen turns to it, ⋯ closing, the item following)
        await ev(`(document.querySelector('#board [data-sbb="pageitem"]').click(), 1)`);
        const list = await ev(`(() => { const l = document.querySelector('#board [data-sbb="pagelist"]'); return { shown: !!l.getClientRects().length, names: [...l.querySelectorAll("button")].map((b) => b.textContent), cur: [...l.querySelectorAll("button")].findIndex((b) => b.getAttribute("aria-current") === "page"), open: !document.querySelector('#board [data-sbb="menu"]').hidden }; })()`);
        if (!list.shown || !list.open || J(list.names) !== J(names) || list.cur !== k) bad.push({ here, list });
        await ev(`(document.querySelectorAll('#board [data-sbb="pagelist"] button')[${j}].click(), 1)`);
        if (!(await until(`document.querySelector('#board [data-sbb="pagecur"]').textContent === ${J(names[j])} && document.querySelector('#board [data-sbb="menu"]').hidden`, 3000))) bad.push({ here, chose: await pageItem() });
        await ev(`(document.querySelector('#board [data-sbb="menubtn"]').click(), 1)`);
        it = await pageItem();
        if (!itemOk(it, names[j]) || (names[j].length < 30 && !it.text.includes(names[j]))) bad.push({ here, after: it });
        await ev(`(document.querySelector('#board [data-sbb="menubtn"]').click(), 1)`);
        // (PageDown advances a page and PageUp goes back, the item following each)
        await ev(`(document.activeElement?.blur?.(), 1)`);
        const from = j === names.length - 1 ? j - 1 : j;
        if (from !== j) { await press("PageUp", "PageUp", 33); await until(`document.querySelector('#board [data-sbb="pagecur"]').textContent === ${J(names[from])}`, 3000); }
        await press("PageDown", "PageDown", 34);
        if (!(await until(`document.querySelector('#board [data-sbb="pagecur"]').textContent === ${J(names[from + 1])}`, 3000))) bad.push({ here, pagedown: await pageItem() });
        await press("PageUp", "PageUp", 33);
        if (!(await until(`document.querySelector('#board [data-sbb="pagecur"]').textContent === ${J(names[from])}`, 3000))) bad.push({ here, pageup: await pageItem() });
      }
      // (a page named with 800 characters: the Page item two lines at most, its title the whole name; the list
      //  scrolling inside the window, the pages after it reachable)
      const huge = "W".repeat(10) + " " + "very-long-name-".repeat(53);
      await ev(`window.sagebrush.board.load(${J({ title: "Huge", pages: [{ title: huge, nodes: [{ id: "h1", title: "H", x: 0, y: 0 }] }, { title: "After", nodes: [{ id: "h2", title: "A", x: 0, y: 0 }] }, { title: "Last", nodes: [{ id: "h3", title: "L", x: 0, y: 0 }] }] })}).then(() => 1)`); await sleep(300);
      await ev(`(document.querySelectorAll('#board .sbb-pagelist button')[0]?.click(), 1)`); await sleep(200);
      await ev(`(document.querySelector('#board [data-sbb="menubtn"]').click(), 1)`);
      const hi = await pageItem(), lh = await ev(`parseFloat(getComputedStyle(document.querySelector('#board [data-sbb="pageitem"]')).lineHeight) || 20`);
      await ev(`(document.querySelector('#board [data-sbb="pageitem"]').click(), 1)`);
      const hl = await ev(`(() => { const l = document.querySelector('#board [data-sbb="pagelist"]'), r = l.getBoundingClientRect(), last = l.querySelectorAll("button")[2]; last.scrollIntoView({ block: "nearest" }); const q = last.getBoundingClientRect(); return { bottom: Math.round(r.bottom), height: innerHeight, lastIn: q.top >= r.top - 1 && q.bottom <= r.bottom + 1 && q.bottom <= innerHeight, at: document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2) === last }; })()`);
      if (!(hi.box && hi.box[2] <= 2 * lh + 24 && hi.title === "1. " + huge && hi.textRight <= hi.width && hl.bottom <= hl.height && hl.lastIn && hl.at)) bad.push({ here: "800-character name", hi, lh, hl });
      await ev(`(document.querySelectorAll('#board [data-sbb="pagelist"] button')[2].click(), 1)`);
      if (!(await until(`document.querySelector('#board [data-sbb="pagecur"]').textContent === "3. Last"`, 3000))) bad.push({ here: "800-character name, Last chosen", item: await pageItem() });
      // (⋯'s Code row: every language's button in the window)
      await ev(`(document.querySelector('#board [data-sbb="menubtn"]').click(), 1)`);
      const langOut = await ev(`[...document.querySelectorAll('#board [data-sbb="lang"] button')].map((b) => [b.textContent, b.getBoundingClientRect()]).filter(([, q]) => q.left < 0 || q.right > innerWidth).map(([t, q]) => t + "@" + Math.round(q.left) + "-" + Math.round(q.right))`);
      if (langOut.length) bad.push({ here: "Code row", langOut });
      await ev(`(document.querySelector('#board [data-sbb="menubtn"]').click(), 1)`);
      await shot(`phone-${w}-board-${who}`);
      check(!bad.length, `…${w} px, signed ${who}: on one, two and three pages, running or paused, the whole bar in the window, its targets 24 px or spaced as 24 (WCAG 2.5.8), the account's control uncovered; ⋯'s Page item its whole page name, its list and PageDown turning the page`, bad);
    }
  }
  // (at 560 px, as wide screens: the page picker on the bar, no Page item in ⋯, Sagebrush its S beside it up to 1024 px; the default board's
  //  wide bar, its narrowest, signed out (its widest account), the whole bar in the window, Sign in uncovered, #6267)
  await send("Emulation.setDeviceMetricsOverride", { width: 560, height: 640, deviceScaleFactor: 2, mobile: true });
  mode = "out";
  check(await load(base + "board/") && await until(shown(B + " a"), 10000), "a 560-px window, the board page signed out: loaded, Sign in shown");
  await ev(`window.sagebrush.board.load(${J(boards[0][1])}).then(() => 1)`); await sleep(300);
  await ev(`(document.querySelector('#board [data-sbb="runpaused"]').hidden = true, 1)`); await sleep(150);
  const at560bar = await barOut("a"), wideHome = await ev(`document.querySelector('#board [data-sbb="home"]').innerText.trim()`);
  check(wideHome === "Sagebrush" && at560bar.acct && at560bar.acct[0] >= 0 && at560bar.acct[1] <= at560bar.width - 8 && at560bar.covered === null && !at560bar.out.length, "…the wide bar (Sagebrush whole) on a one-page board: the whole bar in the window, Sign in uncovered", { wideHome, ...at560bar });
  await ev(`window.sagebrush.board.load(${J(boards[2][1])}).then(() => 1)`); await sleep(400);
  const pageBar = () => ev(`(() => ({ pages: !!document.querySelector('#board [data-sbb="pgsel"]').getClientRects().length, item: getComputedStyle(document.querySelector('#board [data-sbb="pageitem"]')).display, fit: !!document.querySelector('#board [data-sbb="fit"]').getClientRects().length, home: document.querySelector('#board [data-sbb="home"]').innerText.trim() }))()`);
  const at560 = await pageBar();
  await send("Emulation.setDeviceMetricsOverride", { width: 1024, height: 640, deviceScaleFactor: 2, mobile: true }); await sleep(200);
  const at1024 = await pageBar();
  check(at560.pages && at560.item === "none" && at560.fit && at560.home === "S" && at1024.pages && at1024.item === "none" && at1024.fit && at1024.home === "Sagebrush", "…at 560 px the bar as on wide screens: the page picker on it, ⤢; no Page item in ⋯; Sagebrush is its S, whole from 1024 px", { at560, at1024 });
  // (a short window, the early-alpha notice taking the board's foot: each of the bar's menus, narrow (445 px, ⋯ with Show
  //  everything in it) and wide, kept above the board's foot, every item in it reachable (the menu scrolled to it, not
  //  the board; nothing over it); the board clips what is past its foot, #6267's review)
  const menuReach = (btn, menu) => ev(`(() => { document.querySelector('#board [data-sbb="${btn}"]').click(); const m = document.querySelector('#board [data-sbb="${menu}"]'), foot = Math.min(innerHeight, document.querySelector("#board").getBoundingClientRect().bottom);
    const items = [...m.querySelectorAll("button")].filter((b) => b.getClientRects().length), bad = items.filter((b) => { b.scrollIntoView({ block: "nearest" }); const q = b.getBoundingClientRect(), at = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); return q.top < 0 || q.bottom > foot + 0.5 || !b.contains(at); }).map((b) => b.textContent.trim().slice(0, 30));
    const r = m.getBoundingClientRect(); let moved = 0; for (let e = m.parentElement; e; e = e.parentElement) { moved += e.scrollTop; e.scrollTop = 0; } document.querySelector('#board [data-sbb="${btn}"]').click(); return { items: items.length, bad, bottom: Math.round(r.bottom), foot: Math.round(foot), open: !m.hidden, moved }; })()`);
  for (const [w, h] of [[445, 320], [445, 350], [1280, 300]]) {
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 2, mobile: w < 600 });
    await ev(`(document.documentElement.style.setProperty("--sb-alpha-banner", "44px"), 1)`);
    await ev(`window.sagebrush.board.load(${J(boards[0][1])}).then(() => 1)`); await sleep(300);
    const more = await menuReach("menubtn", "menu"), file = await menuReach("filebtn", "filemenu");
    check(more.items > 5 && !more.bad.length && more.bottom <= more.foot && file.items > 2 && !file.bad.length && file.bottom <= file.foot && !more.open && !file.open && !more.moved && !file.moved, `…a ${w} x ${h} window, a notice at its foot: ⋯ and File above the board's foot, each of their items reachable`, { more, file });
  }
  // (at 445 x 200, the notice there too, a board of 15 pages: ⋯'s Page list opened, wheel turns over the list reach its
  //  last page (one scroller, the menu, not a list scrolling inside a scrolling menu), above the board's foot, uncovered;
  //  chosen, the board turns to it; the board itself not scrolled, #6267's second review)
  await send("Emulation.setDeviceMetricsOverride", { width: 445, height: 200, deviceScaleFactor: 2, mobile: true });
  await ev(`window.sagebrush.board.load(${J({ title: "Fifteen", pages: Array.from({ length: 15 }, (_, i) => ({ title: `Page ${i + 1}`, nodes: [{ id: `f${i}`, title: "F", x: 0, y: 0 }] })) })}).then(() => 1)`); await sleep(300);
  await ev(`(document.querySelector('#board [data-sbb="menubtn"]').click(), document.querySelector('#board [data-sbb="pageitem"]').click(), 1)`); await sleep(150);
  const lc = await ev(`(() => { const q = document.querySelector('#board [data-sbb="pagelist"]').getBoundingClientRect(); return [q.left + q.width / 2, q.top + Math.min(q.height, 40) / 2]; })()`);
  // (a turn at a time, until the last page is in view, as a person stops there)
  const lastShown = `(() => { const b = [...document.querySelectorAll('#board [data-sbb="pagelist"] button')].at(-1), q = b.getBoundingClientRect(); return q.top >= 0 && q.bottom <= Math.min(innerHeight, document.querySelector("#board").getBoundingClientRect().bottom) + 0.5; })()`;
  for (let i = 0; i < 40 && !(await ev(lastShown)); i++) { await send("Input.dispatchMouseEvent", { type: "mouseWheel", x: lc[0], y: lc[1], deltaX: 0, deltaY: 40 }); await sleep(60); }
  await sleep(200);
  const last = await ev(`(() => { const l = document.querySelector('#board [data-sbb="pagelist"]'), b = [...l.querySelectorAll("button")].at(-1), q = b.getBoundingClientRect(), foot = Math.min(innerHeight, document.querySelector("#board").getBoundingClientRect().bottom), at = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2);
    let moved = 0; for (let e = document.querySelector('#board [data-sbb="menu"]').parentElement; e; e = e.parentElement) moved += e.scrollTop;
    return { text: b.textContent, top: Math.round(q.top), bottom: Math.round(q.bottom), foot: Math.round(foot), hit: b.contains(at), moved }; })()`);
  const lastIn = last.top >= 0 && last.bottom <= last.foot + 0.5 && last.hit && !last.moved;
  if (lastIn) await ev(`([...document.querySelectorAll('#board [data-sbb="pagelist"] button')].at(-1).click(), 1)`);
  const turned = lastIn && await until(`document.querySelector('#board [data-sbb="pagecur"]').textContent === "15. Page 15"`, 3000);
  await ev(`(document.querySelector('#board [data-sbb="menu"]').hidden || document.querySelector('#board [data-sbb="menubtn"]').click(), 1)`);
  check(lastIn && turned, "…a 445 x 200 window, a notice at its foot, 15 pages: ⋯'s Page list scrolled by the wheel to its last page, in view and chosen", { last, turned });
  await ev(`(document.documentElement.style.removeProperty("--sb-alpha-banner"), 1)`);
  await send("Emulation.setDeviceMetricsOverride", { width: 320, height: 640, deviceScaleFactor: 2, mobile: true });
  await ev(`window.sagebrush.board.load(${J(boards[2][1])}).then(() => 1)`); await sleep(300);
  await ev(`(document.querySelector('#board [data-sbb="runpaused"]').hidden = false, 1)`); await sleep(150);
  const marks = await ev(`(() => { const h = document.querySelector('#board [data-sbb="home"]'), r = h.getBoundingClientRect(), run = document.querySelector('#board [data-sbb="runpaused"]');
    return { home: [Math.round(r.width), Math.round(r.height)], homeText: h.innerText.trim(), homeName: h.getAttribute("aria-label"), run: run.innerText.trim(), runName: run.getAttribute("aria-label"), fit: !!document.querySelector('#board [data-sbb="fit"]').getClientRects().length }; })()`);
  check(marks.home[0] >= 44 && marks.home[1] >= 44 && marks.homeText === "S" && marks.homeName === "Sagebrush" && marks.run === "▶ Run" && marks.runName === "Run this board's code" && !marks.fit, "…Sagebrush is its S, a 44-px target named Sagebrush; ▶ Run is named \"Run this board's code\"; no ⤢ on the bar", marks);
  // (#6348: below 310 px, ▶ Run is ▶ alone, still named "Run this board's code")
  await send("Emulation.setDeviceMetricsOverride", { width: 280, height: 640, deviceScaleFactor: 2, mobile: true }); await sleep(150);
  const run280 = await ev(`(() => { const run = document.querySelector('#board [data-sbb="runpaused"]'); return { run: run.innerText.trim(), runName: run.getAttribute("aria-label"), width: Math.round(run.getBoundingClientRect().width) }; })()`);
  check(run280.run === "▶" && run280.runName === "Run this board's code", "…at 280 px the paused Run is ▶ alone, named \"Run this board's code\"", run280);
  await send("Emulation.setDeviceMetricsOverride", { width: 320, height: 640, deviceScaleFactor: 2, mobile: true }); await sleep(150);
  await ev(`(document.querySelector('#board [data-sbb="menubtn"]').click(), 1)`);
  const more = await ev(`(() => { const m = document.querySelector('#board [data-sbb="menu"]'), r = m.getBoundingClientRect(), f = m.querySelector('[data-sbb="fititem"]'); return { menu: [Math.round(r.left), Math.round(r.right)], width: innerWidth, fit: f && f.getClientRects().length ? f.firstChild.textContent + " (" + f.querySelector("kbd")?.textContent + ")" : null }; })()`);
  check(more.menu[0] >= 0 && more.menu[1] <= more.width && more.fit === "Show everything (0)", "…⋯ opens in the window, with Show everything (0)", more);
  await ev(`(document.querySelector('#board [data-sbb="fititem"]').click(), 1)`);
  check(await until(`document.querySelector('#board [data-sbb="menu"]').hidden`, 3000), "…Show everything closes ⋯");
  // ---- the account from the page's own check (accountFrom, mountAccount's host.status): account.ts and the share
  // client's shareStatus, bundled for this page as the site bundles them, on a blank page with fetch answered here
  {
    const dir = mkdtempSync(join(tmpdir(), "sb-account-mod-")), entry = join(dir, "entry.ts"), out = join(dir, "out.js");
    const here = fileURLToPath(new URL(".", import.meta.url));
    writeFileSync(entry, `import { mountAccount, accountFrom } from ${J(join(here, "account.ts"))};\nimport { shareStatus } from ${J(join(here, "..", "share-client", "upload.ts"))};\nObject.assign(window, { __acct: { mountAccount, accountFrom, shareStatus } });\n`);
    const b = spawnSync(process.env.BUN ?? "bun", ["build", entry, "--format", "iife", "--target", "browser", "--outfile", out], { encoding: "utf8" });
    check(b.status === 0, "the account module bundled for the blank page", (b.stderr || "").slice(0, 300));
    await load("about:blank");
    await ev(readFileSync(out, "utf8") + "\n1");
    rmSync(dir, { recursive: true, force: true });
    // (fetch answered in the page: each /api/share/me counted; `never` leaves it unanswered until its abort)
    await ev(`(() => { window.__asked = 0; window.__answer = null; window.fetch = (u, o) => { if (String(u).endsWith("/api/share/me")) window.__asked++;
      const a = window.__answer; if (a === "never") return new Promise((_, no) => o?.signal?.addEventListener("abort", () => no(o.signal.reason)));
      return Promise.resolve(new Response(a.body === undefined ? "" : JSON.stringify(a.body), { status: a.code, headers: { "content-type": "application/json" } })); }; return 1; })()`);
    // the table: each answer of the endpoint, through shareStatus (as the notebook page asks it), then accountFrom
    for (const [what, answer, ms, want] of [
      ["signed in (200, an account)", { code: 200, body: ME }, 10000, "in"],
      ["signed out (401)", { code: 401, body: { error: "sign in first" } }, 10000, "out"],
      ["off: no sharing on this site (404)", { code: 404, body: { error: "not found" } }, 10000, "none"],
      ["an error (500)", { code: 500, body: { error: "boom" } }, 10000, "none"],
      ["no answer in time (the check's own timeout, 300 ms here)", "never", 300, "none"],
    ]) {
      const r = await ev(`(async () => { window.__answer = ${J(answer)}; const s = await window.__acct.shareStatus(${ms}); return { s, a: window.__acct.accountFrom(s) }; })()`);
      check(r?.a?.state === want, `accountFrom, ${what}: ${want}`, r);
    }
    check((await ev(`window.__acct.accountFrom({ enabled: true, me: ${J(ME)} }).name`)) === ME.name, "accountFrom, signed in: the account's name");
    // mounted with the page's check: drawn from it, the endpoint not asked again
    const m = await ev(`(async () => { window.__asked = 0; const slot = document.createElement("span"); document.body.append(slot);
      const a = await window.__acct.mountAccount(slot, { status: Promise.resolve({ enabled: true, me: null }) }).ready;
      await new Promise((r) => setTimeout(r, 300)); const r = { state: a.state, asked: window.__asked, hidden: slot.hidden, link: slot.querySelector("a")?.textContent ?? null }; slot.remove(); return r; })()`);
    check(m?.state === "out" && m.asked === 0 && m.hidden === false && m.link === "Sign in", "mounted with the page's check: \"Sign in\" from it, and the endpoint never asked again", m);
    // a check that rejects: ready is "none", the slot hidden, no uncaught rejection
    const before = errors.length;
    const rj = await ev(`(async () => { const un = []; const h = (e) => un.push(String(e.reason)); addEventListener("unhandledrejection", h);
      const slot = document.createElement("span"); document.body.append(slot);
      const a = await window.__acct.mountAccount(slot, { status: Promise.reject(new Error("the check failed")) }).ready.then((x) => x.state, (e) => "rejected: " + e);
      await new Promise((r) => setTimeout(r, 300)); removeEventListener("unhandledrejection", h);
      const r = { state: a, hidden: slot.hidden, children: slot.childElementCount, unhandled: un }; slot.remove(); return r; })()`);
    check(rj?.state === "none" && rj.hidden === true && rj.children === 0 && rj.unhandled.length === 0 && errors.length === before, "a page check that rejects: ready is \"none\", the slot hidden and empty, no uncaught rejection", { rj, errors: errors.slice(before) });
  }
  check(errors.length === 0, "no uncaught exceptions", errors.slice(0, 3));
} catch (e) {
  check(false, "the test ran: " + (e?.stack ?? e));
} finally {
  const exited = new Promise((r) => (chrome.exitCode !== null ? r() : chrome.once("exit", r)));
  chrome.kill();
  await exited;
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
console.log(fails.length ? `FAIL: ${fails.length} of ${checks} checks\n  ` + fails.join("\n  ") : `ok: the account in the page's bar, ${checks} checks`);
process.exit(fails.length ? 1 : 0);
