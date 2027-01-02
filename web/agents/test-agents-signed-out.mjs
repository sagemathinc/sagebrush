// ci: web-artifacts-hosts.1 order=7 runner=bun chrome
// Signed out while the Agents page is open (page/signed-out.ts), in headless Chrome on the built page, with a real host
// (host/src/main.ts, stand-ins for its agents) and this test's answer for who is signed in: the page says so by itself,
// the host's chats are nowhere in it, in any tab nor in one opened then, its connections are closed, and nothing is
// deleted; what was typed and not sent is there to copy; no answer from the site hides nothing; the same account has all
// of it back with no new pairing, another one's sign-in deletes it; the button takes it out of the browser, asking first;
// and a page with something of its own running stays. The notes and the board for all their agents are as the chats are, also
// with no host paired.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-signed-out.mjs
import "../own-home.mjs";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check } from "../../host/test/kit.mjs";
import { startHost } from "../../host/test/host-yes.mjs";
import { newDevice, pairedClient } from "../../host/test/client.mjs";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const { ok, done } = check("agents-signed-out"), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let dist, who = "acct-1", unanswered = 0, questions = 0;
// (what the site answers next to a tab, once each, before `who`; one with `held` waits for it. `not`: never to that page of
//  the tab (`page`), which is still there till the next one loads, and may ask by itself meanwhile; `all`: to every tab,
//  each time, except `but`)
const next = [], by = {}; // (by: how often each tab has asked)
// (a tab whose answer is held asks for it again and again meanwhile: a question kept open would be one of the six connections
//  that all tabs have to the site together, and with six of them no file of any page would come)
const waiting = new Map();
const says = (who) => who === null ? Response.json({ error: "sign in first" }, { status: 401 }) : who === "404" ? new Response("not found", { status: 404 }) : who === "?" ? (unanswered++, new Response("later", { status: 503 })) : Response.json({ account_id: who, name: who === "acct-2" ? "Ben" : "Ada", email: "ada@example.com", usage: 0, limits: null });
const port = await startServe(() => (dist = spawn("python3", [join(import.meta.dirname, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const site = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 60, fetch: async (r) => {
  const u = new URL(r.url);
  if (u.pathname === "/api/share/me") { const w = waiting.get(u.searchParams.get("held")); if (w) return w.go ? says(w.who) : new Response(null, { status: 204, headers: { "x-held": u.searchParams.get("held") } }); questions++; const of = r.headers.get("x-tab"); of && (by[of] = (by[of] ?? 0) + 1); const at = next.findIndex((x) => (x.all || x.tab === of) && x.not !== r.headers.get("x-page") && x.but !== of), n = at < 0 ? undefined : next[at].all ? next[at] : next.splice(at, 1)[0]; n?.asked?.(); if (n?.held && of) { const id = String(waiting.size + 1), w = { who: n.who }; waiting.set(id, w); void n.held.then(() => { w.go = true; }); return new Response(null, { status: 204, headers: { "x-held": id } }); } if (n?.held) await n.held; return says(n ? n.who : who); }
  const a = await fetch(`http://127.0.0.1:${port}${u.pathname}${u.search}`), headers = new Headers(a.headers);
  for (const h of ["content-encoding", "content-length", "transfer-encoding"]) headers.delete(h);
  return new Response(a.body, { status: a.status, headers });
} });
const origin = `http://127.0.0.1:${site.port}`;
const home = mkdtempSync(join(tmpdir(), "sb-signed-out-")), STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
mkdirSync(join(home, "work"));
process.env.STUB_LOG = join(home, "stub.log");
const H = startHost({ dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {}, port: 0 });

const B = await browser({ plain: true });
let said = "";
const seen = async (P, expr, ms = 10_000) => { try { await P.until(expr, ms); return true; } catch (e) { said = `${String(e?.message ?? e).slice(0, 200)} ${await P.ev(SHOWN).catch((x) => String(x))}`; return false; } };
// (what the page shows: said when something didn't come)
const SHOWN = `JSON.stringify([location.search.slice(0, 60), document.readyState, document.querySelector("#threads")?.innerText.slice(0, 200), document.querySelector("#log")?.innerText.slice(-200), document.querySelector("dialog[open]")?.innerText.slice(0, 200), document.querySelector("#threads .thost .conn")?.outerHTML, JSON.parse(localStorage.getItem("sb-hosts-v1") ?? "[]").length])`;
// (all of the page's text and labels: what a person, or a screen reader, could find in it)
const ALL = `(document.body.innerText + [...document.querySelectorAll("[title], [aria-label], textarea, input")].map((e) => e.title + e.getAttribute("aria-label") + (e.value ?? "")).join(" "))`;
const NOTICE = `document.getElementById("signed-out")`, HID = `(!!${NOTICE} && !/lab box|first words/.test(${ALL}))`;
const asks = []; // (each question the page asked: answered yes)
const tabs = [];   // (each tab opened, also the plain ones)
const bare = async () => { const P = await B.tab(); tabs.push(P); return P; };
const tab = async (name = "") => {
  const P = await bare();
  // (its questions say which tab asks)
  await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `{ const f = window.fetch; window.fetch = async (u, o) => {
    if (!String(u).startsWith("/api/share/me")) return f(u, o);
    let r = await f(u, { ...o, headers: { ...o?.headers, "x-tab": ${JSON.stringify(name)}, "x-page": String(performance.timeOrigin) } });
    for (let id; (id = r.headers.get("x-held")); r = await f("/api/share/me?held=" + id, o)) await new Promise((go, no) => { setTimeout(go, 100); o?.signal?.addEventListener("abort", () => no(o.signal.reason)); });
    return r; }; }` });
  B.handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Page.javascriptDialogOpening") { asks.push(m.params.message); void P.send("Page.handleJavaScriptDialog", { accept: true }); } });
  P.page = () => P.ev("String(performance.timeOrigin)");
  P.go = (q = "") => P.load(() => P.open(`${origin}/agents/?ui=next&speed=20${q}`));
  // (looked at again: the page asks the site, not more than once in five seconds)
  P.look = async () => { await sleep(5100); await P.send("Page.bringToFront"); await P.ev(`(window.dispatchEvent(new Event("focus")), true)`); };
  P.type = async (t) => {
    await seen(P, `!!document.querySelector("#editor textarea, #editor .mb-block")`, 8000);
    if (!(await P.ev(`!!document.querySelector("#editor textarea")`))) { const [x, y] = await P.ev(`(() => { const r = document.querySelector("#editor .mb-block").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`); for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }); await seen(P, `!!document.querySelector("#editor textarea")`, 5000); }
    await P.ev(`(document.querySelector("#editor textarea")?.focus(), true)`);
    await P.send("Input.insertText", { text: t }); await sleep(80);
  };
  P.say = async (t) => { await P.type(t); for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 }); };
  return P;
};
// (the database of this browser's keys also has the one that the notes for every agent are signed with, which whoever is
//  signed in next gets anew, with no host paired: `signs`; it counts in `dbs` for the device's own key)
const kept = (P) => P.ev(`(async () => {
  const names = (await indexedDB.databases()).map((d) => d.name).filter((n) => /host-(chats|device)/.test(n));
  let own = false, signs = null;
  if (names.some((n) => /host-device/.test(n))) await new Promise((r) => {
    const q = indexedDB.open(names.find((n) => /host-device/.test(n)));
    q.onupgradeneeded = () => q.transaction.abort(); q.onerror = r;
    q.onsuccess = () => { const db = q.result, c = db.transaction("keys").objectStore("keys").openCursor(); c.onerror = () => { db.close(); r(); }; c.onsuccess = () => { const at = c.result; if (!at) { db.close(); return r(); } if (at.key === "p256-sign") signs = at.value.made; else own = true; at.continue(); }; };
  });
  return { hosts: JSON.parse(localStorage.getItem("sb-hosts-v1") ?? "[]").length, lists: /first words/.test(localStorage.getItem("sb-host-chat-lists-v1") ?? ""), dbs: names.filter((n) => /host-chats/.test(n)).length + (own ? 1 : 0), signs };
})()`);
const SIDE = `document.querySelector("#threads").innerText`, LOG = `document.querySelector("#log").innerText`;
const pair = async (P) => {
  await P.go(`&n=${Math.random()}#${H.transport.pairing().query}`);
  await seen(P, `!!document.querySelector("dialog[open] .sb-yes")`);
  await P.ev(`(document.querySelector("dialog[open] .sb-yes").click(), true)`);
  return await seen(P, `/lab box/.test(${SIDE}) && !!document.querySelector("#threads .thost .conn.on")`, 15_000);
};
try {
  const P = await tab("P");
  await P.go();
  await P.ev(`(localStorage.setItem("sb-ui", "next"), true)`);
  ok(await pair(P), "(signed in, a host paired)", said);
  await seen(P, `/on lab box/.test(document.querySelector("#who").innerText)`);
  await P.say("first words");
  ok(await seen(P, `document.querySelectorAll("#log .turn").length === 1 && /first words/.test(${LOG}) && /first words/.test(${SIDE})`, 20_000), "(a chat there, answered)", said);
  const chat = new URLSearchParams(await P.ev("location.search")).get("chat");
  await sleep(1500);
  await P.type("half a thought");
  const Q = await tab("Q");
  await Q.go("&home");
  ok(await seen(Q, `/first words/.test(${SIDE})`), "(and in another tab)", said);

  // ---- what other tabs do reaches a page whose modules still load (it waits there for the chats, when they weren't read
  //      before it): nothing is called that isn't there yet, and it opens as ever
  for (const [what, events] of [
    ["storage cleared, an answer typed elsewhere, the hosts written", `for (const key of [null, "sb-host-answers-v1", "sb-host-sent-v1", "sb-host-new-v1", "sb-hosts-v1", "sb-global-whose", "sagebrush-signed-in"]) window.dispatchEvent(new StorageEvent("storage", { key, newValue: null }));`],
    ["the hosts changed, somebody signed in", `for (const e of ["sb-hosts-changed", "sb-hosts-forgotten", "sagebrush:signed-in", "sb-global-ask"]) window.dispatchEvent(new CustomEvent(e));`],
    ["looked at again, and the network back", `document.dispatchEvent(new Event("visibilitychange")); for (const e of ["focus", "online", "resize"]) window.dispatchEvent(new Event(e));`],
  ]) {
    const { identifier } = await Q.send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { window.__early = 0; const go = () => { window.__early++; ${events} };
      Object.defineProperty(window, "__sbChatsEarlyValue", { get: () => undefined, set() {} });
      Object.defineProperty(window, "__sbChatsEarly", { get() { queueMicrotask(go); return undefined; }, set() {} }); })()` });
    const from = Q.errors.length;
    await Q.go("&home"); await Q.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
    const there = await seen(Q, `/first words/.test(${SIDE}) && !!document.querySelector("#threads .thost .conn.on")`), errors = Q.errors.slice(from);
    ok(await Q.ev("window.__early") === 1 && !errors.length && there, `another tab's doings while the page still loads (${what}): no error, and its hosts are there`, { said, errors });
  }

  who = "?";
  await P.look(); await sleep(700);
  ok(unanswered > 0 && !(await P.ev(`!!${NOTICE}`)) && await P.ev(`/first words/.test(${SIDE})`), "the site doesn't answer: nothing is hidden", unanswered);
  await Q.go("&home&again");
  ok(await seen(Q, `/first words/.test(${SIDE})`) && (await sleep(700), !(await Q.ev(`!!${NOTICE}`))), "…nor in a page opened meanwhile", said);

  who = null;
  const n0 = P.loads;
  await P.look();
  ok(await seen(P, `${HID} && document.readyState === "complete"`, 6000) && await seen(P, `!!document.querySelector(".sbacct-in")`), `signed out: the page says so by itself as it's looked at again, and nothing of the host's chats is in it`, { said, all: (await P.ev(ALL)).slice(0, 600) });
  ok(await P.ev(`/You are signed out/.test(${NOTICE}?.innerText) && [...(${NOTICE}?.querySelectorAll("button") ?? [])].map((b) => b.textContent).join("|") === "Sign in|Copy what you typed|Remove these chats from this browser"`), "…with Sign in, and Remove these chats from this browser", await P.ev(`${NOTICE}?.innerText`));
  ok(await P.ev(`${NOTICE}?.querySelector("textarea")?.value === "half a thought"`), "…what was typed and not sent is there, to copy", await P.ev(`${NOTICE}?.innerHTML`));
  ok(P.loads > n0, "…loaded again, so nothing of them is left in it");
  ok(await seen(Q, HID, 6000), "…and so in the other tab, at once", said);
  const k = await kept(P);
  ok(k.hosts === 1 && k.lists && k.dbs === 2, "nothing is deleted", k);
  await sleep(1500);
  ok(H.transport.connections() === 0 && await P.ev(`!document.querySelector(".conn.on")`), "…and no connection to the host is open");

  const R = await tab("R");
  await R.send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__shown = false; new MutationObserver(() => { if (document.body && /first words|lab box/.test(document.body.innerText)) window.__shown = true; }).observe(document, { childList: true, subtree: true, characterData: true });` });
  await R.go(`&chat=${chat}`);
  await sleep(2500);
  ok(await R.ev(HID) && !(await R.ev("window.__shown")), "a page opened at that chat, signed out: never shown, not for a moment", (await R.ev(ALL)).slice(0, 400));
  await R.ev(`(document.getElementById("sb-hosts-btn")?.click(), true)`);
  ok(await seen(R, `/^Your computers[^]*Sign in to see[^]*Already installed/.test(document.querySelector("dialog.sb-hosts-dlg")?.innerText ?? "") && !/lab box/.test(${ALL})`, 4000), "…the list of hosts names none", said);

  who = "?";
  await R.go(`&chat=${chat}`);
  await sleep(1500);
  ok(await R.ev(HID), "…still hidden while the site doesn't answer", (await R.ev(ALL)).slice(0, 300));

  who = "acct-1";
  await P.go(`&chat=${chat}`);
  ok(await seen(P, `!${NOTICE} && /first words/.test(${SIDE}) && /first words/.test(${LOG}) && !!document.querySelector("#threads .thost .conn.on")`, 15_000), "the same account signed in again: all of it back, connected, with no new pairing", said);
  ok(await seen(P, `/half a thought/.test(document.querySelector("#editor").innerText + (document.querySelector("#editor textarea")?.value ?? ""))`, 5000), "…what was typed is in its box again", await P.ev(`document.querySelector("#editor").innerText`));
  ok(await seen(Q, `!${NOTICE} && /first words/.test(${SIDE})`, 10_000) && await seen(R, `!${NOTICE} && /first words/.test(${SIDE})`, 10_000), "…and in the other tabs", said);

  // ---- a page with something of its own running: it stays
  await Q.go("&new=1");
  await Q.ev(`([...document.querySelectorAll("#threads button")].find((b) => /New chat/.test(b.textContent)), true)`);
  await Q.ev(`(window.__keep = true, window.addEventListener("beforeunload", (e) => { e.preventDefault(); e.returnValue = ""; }), true)`);
  // (a terminal runs there, which the Activity window has listed)
  {
    const { client: C } = await pairedClient({ url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, device: newDevice() }, { kind: "browser", code: H.pairingLink().code });
    await C.call("term.open", { id: "main", cols: 80, rows: 24 }); C.close();
  }
  await Q.ev(`(document.querySelector("#activity-btn").click(), true)`);
  ok(await seen(Q, `/Terminals[^]*Shell[^]*on lab box/.test(document.querySelector("dialog.win[open]")?.innerText ?? "")`, 8000), "(Activity lists the terminal there)", said);
  await Q.ev(`(document.querySelector('dialog.win [data-key="close"]').click(), true)`);
  // (the computers' list open over it, and a line at its foot that names a file of one)
  await Q.ev(`(document.getElementById("sb-hosts-btn").click(), true)`);
  ok(await seen(Q, `/lab box/.test(document.querySelector("dialog[open].sb-hosts-dlg")?.innerText ?? "")`, 5000), "(the list of hosts open there)", said);
  await Q.ev(`((t) => { t.textContent = "plan.txt on lab box"; t.hidden = false; return true; })(document.querySelector("#toast"))`);
  await Q.ev(`(document.getElementById("new").click(), true)`);
  ok(await seen(Q, `/lab box/.test(document.querySelector(".new-menu")?.innerText ?? "")`, 5000), "(and the menu for a new chat, which names it)", await Q.ev(`document.querySelector(".new-menu")?.innerText`));
  const hash = await Q.ev(`localStorage.getItem("sagebrush-signed-in")`);
  who = null;
  const n1 = Q.loads;
  await P.look();
  await sleep(500); await Q.send("Page.bringToFront");
  ok(await seen(Q, HID, 8000) && Q.loads === n1 && await Q.ev("window.__keep === true"), "a page that would lose something by loading again stays, without the chats", { said, all: (await Q.ev(ALL)).slice(0, 400) });
  ok(!(await Q.ev(`!!document.querySelector("dialog[open], .new-menu") || /plan\\.txt/.test(document.body.innerText)`)), "…and what was open over them, or said at its foot, is closed", await Q.ev(`document.querySelector("dialog[open]")?.innerText`));
  ok(await seen(Q, `!!document.querySelector(".sbacct-in")`, 5000), "…its place for the account says Sign in", said);
  // (its button is there whenever something of this browser's own is open, a notebook say)
  {
    await Q.ev(`(window.__named = false, new MutationObserver(() => { if (/lab box/.test(document.body.innerText)) window.__named = true; }).observe(document.body, { childList: true, subtree: true, characterData: true }), document.querySelector("#activity-btn").click(), true)`);
    await seen(Q, `!!document.querySelector("dialog.win[open]")`, 5000); await sleep(1000);
    ok(!(await Q.ev(`window.__named || /lab box/.test(document.body.innerText)`)), "…and Activity, opened now, names nothing of the host, not for a moment", await Q.ev(`document.querySelector("dialog.win")?.innerText`));
    await Q.ev(`(document.querySelector('dialog.win [data-key="close"]')?.click(), true)`);
  }
  // (another tab has signed in: this page asks whose the hosts are, and that question alone is told that nobody is)
  const S = await tab("S");
  await S.send("Page.navigate", { url: `${origin}/agents/build.json` });
  await seen(S, `location.pathname === "/agents/build.json" && document.readyState === "complete"`);
  await Q.ev(`(window.__shown = false, new MutationObserver(() => { if (!document.body.matches(".hosts-ask, .hosts-out") && /first words/.test(${SIDE})) window.__shown = true; }).observe(document.body, { childList: true, subtree: true, attributes: true }), true)`);
  who = "?"; next.push({ tab: "Q", who: null });
  await S.ev(`(localStorage.setItem("sagebrush-signed-in", ${JSON.stringify(hash)}), true)`);
  for (let i = 0; i < 50 && next.length; i++) await sleep(100);
  await sleep(1500);
  ok(!next.length && await Q.ev(HID) && !(await Q.ev("window.__shown")) && H.transport.connections() === 0, "asked only whose the hosts are, and told that nobody is signed in: hidden, and not connected", { left: next.length, open: H.transport.connections(), all: (await Q.ev(ALL)).slice(0, 300) });
  // (the same question again, answered late and with another account, when another page has read who it is since)
  {
    let go, asked1; const held = new Promise((r) => { go = r; }), asked = new Promise((r) => { asked1 = r; });
    who = "acct-1"; next.push({ tab: "Q", who: "acct-2", held, asked: asked1 });
    await S.ev(`(localStorage.setItem("sagebrush-signed-in", ${JSON.stringify(hash)}), true)`);
    await Promise.race([asked, sleep(5000)]);
    await sleep(300); await P.go(); await seen(P, `/first words/.test(${SIDE})`, 15_000);
    go();
    const back = await seen(Q, `!${NOTICE} && /first words/.test(${SIDE})`, 10_000); await sleep(1000);
    const k = await kept(Q);
    ok(!next.length && back && k.hosts === 1 && k.lists && k.dbs === 2, "…and told late that it's another account, after a newer answer: nothing is deleted, it asks again and has them back", { said, left: next.length, k });
  }
  who = "acct-1";
  await P.go();
  ok(await seen(Q, `!${NOTICE} && /first words/.test(${SIDE})`, 10_000) && Q.loads === n1, "…and has them back when signed in, without a load", said);

  // ---- answers one after another
  await P.go(`&chat=${chat}`); await seen(P, `/first words/.test(${LOG}) && !!document.querySelector("#threads .thost .conn.on")`, 15_000);
  next.push({ tab: "P", who: null }); who = "?";
  await P.look();
  ok(await seen(P, `${HID} && document.readyState === "complete"`, 6000) && (await sleep(1500), H.transport.connections() === 0), "one answer that nobody is signed in, and none after it: hidden all the same, and disconnected", { said, open: H.transport.connections(), all: (await P.ev(ALL)).slice(0, 300) });
  who = "acct-1";
  await P.go(`&chat=${chat}`); await seen(P, `!${NOTICE} && /first words/.test(${LOG})`, 15_000);
  // (as a page starts: its first question has no answer, and the next one, some seconds later, has)
  await Q.go("&home"); await seen(Q, `/first words/.test(${SIDE})`);
  const oldPage = await R.page();
  next.push({ tab: "R", not: oldPage, who: "?" }, { tab: "R", not: oldPage, who: null, asked: () => { who = null; } }); who = "?";
  await R.go(`&chat=${chat}`);
  const start = await seen(R, HID, 20_000); await sleep(1500);
  ok(start && !next.length && await R.ev(HID) && await Q.ev(HID) && H.transport.connections() === 0, "as a page starts, no answer and then one that nobody is signed in: hidden in every tab, and none connected", { said, left: next.length, open: H.transport.connections(), all: (await R.ev(ALL)).slice(0, 300) });
  who = "acct-1";
  await P.go(`&chat=${chat}`); await seen(P, `!${NOTICE} && /first words/.test(${LOG})`, 15_000);
  // An older answer has to be dropped. Its immediate replacement fails and this tab stays in the background.
  {
    const held = Promise.withResolvers(), asked = Promise.withResolvers(), retried = Promise.withResolvers();
    const A = await tab("A");
    await A.go("&home");
    await sleep(5100);
    next.push({ tab: "A", who: null, held: held.promise, asked: asked.resolve }, { tab: "A", who: "?", asked: retried.resolve });
    await A.ev(`(window.dispatchEvent(new Event("focus")), true)`);
    await Promise.race([asked.promise, sleep(5000)]);
    const was = await A.ev(`localStorage.getItem("sagebrush-signed-in-asked")`);
    await Q.send("Page.bringToFront"); await Q.go("&home");
    const newer = await seen(A, `localStorage.getItem("sagebrush-signed-in-asked") !== ${JSON.stringify(was)}`, 5000);
    held.resolve();
    await Promise.race([retried.promise, sleep(5000)]);
    const stayed = !next.length && await A.ev(`!${NOTICE} && /first words/.test(${SIDE})`);
    const before = by.A;
    next.push({ tab: "A", who: null, asked: () => { who = null; } }); who = "?";
    const out = await seen(A, HID, 15_000);
    ok(newer && stayed && out && !next.length && by.A > before && await seen(Q, HID) && await seen(P, HID),
      "an older answer is dropped and the next is missing: the background tab asks again by itself", { newer, stayed, out, before, after: by.A, said });
    await B.send("Target.closeTarget", { targetId: A.targetId });
    who = "acct-1";
    await P.go(`&chat=${chat}`); await seen(P, `!${NOTICE} && /first words/.test(${LOG})`, 15_000);
  }
  // (asked while signed out, answered after another tab has signed in again)
  for (const [late, what] of [[null, "an old answer that comes after a newer sign-in hides nothing"], ["acct-2", "…and an old one that names another account deletes nothing"]]) {
    let let1, asked1; const held = new Promise((r) => { let1 = r; }), asked = new Promise((r) => { asked1 = r; });
    const n2 = P.loads;
    await P.ev(`(window.__said = 0, new MutationObserver(() => { if (${NOTICE}) window.__said++; }).observe(document.body, { childList: true, subtree: true }), true)`);
    await sleep(5100); next.push({ tab: "P", who: late, held, asked: asked1 });
    await P.send("Page.bringToFront"); await P.ev(`(window.dispatchEvent(new Event("focus")), true)`);
    await Promise.race([asked, sleep(5000)]);
    ok(!next.length, "(the page has asked)");
    await sleep(300); await R.go("&home"); await seen(R, `/first words/.test(${SIDE})`);
    let1(); await sleep(1500);
    ok(P.loads === n2 && !(await P.ev(`window.__said`)) && await P.ev(`/first words/.test(${SIDE})`) && !(await R.ev(`!!${NOTICE}`)) && (await kept(P)).hosts === 1 && (await kept(P)).lists, what, [await kept(P), (await P.ev(ALL)).slice(0, 300)]);
  }

  // (the newer answer that this tab's own account is still signed in, as another tab is looked at: no page loads. And what
  //  one tab writes comes to another a moment late: the old answer read before the newer one is known there)
  for (const [heard, what] of [[true, "…nor when the newer one only said that nothing has changed: the pairing, the chats and what was typed stay"], [false, "…nor when this tab hasn't heard yet that there is a newer one: asked again first"]]) {
    let go, asked1; const held = new Promise((r) => { go = r; }), asked = new Promise((r) => { asked1 = r; });
    await P.type("still mine"); await sleep(700);
    await sleep(5100); next.push({ tab: "R", who: "acct-2", held, asked: asked1 });
    await R.send("Page.bringToFront"); await R.ev(`(window.dispatchEvent(new Event("focus")), true)`);
    await Promise.race([asked, sleep(5000)]);
    const was = await P.ev(`localStorage.getItem("sagebrush-signed-in-asked")`);
    if (!heard) await R.ev(`((get) => { window.__get = get; Storage.prototype.getItem = function (k) { return k === "sagebrush-signed-in-asked" ? ${JSON.stringify(was)} : get.call(this, k); }; return true; })(Storage.prototype.getItem)`);
    await sleep(300); await P.send("Page.bringToFront"); await P.ev(`(window.dispatchEvent(new Event("focus")), true)`);
    const newer = await seen(P, `localStorage.getItem("sagebrush-signed-in-asked") !== ${JSON.stringify(was)}`, 15_000);
    if (heard) await seen(R, `localStorage.getItem("sagebrush-signed-in-asked") !== ${JSON.stringify(was)}`, 15_000);
    go(); await sleep(1500);
    if (!heard) await R.ev(`(Storage.prototype.getItem = window.__get ?? Storage.prototype.getItem, true)`);
    const k = await kept(P), words = await P.ev(`/still mine/.test(JSON.stringify({ ...localStorage }))`);
    ok(newer && !next.length && k.hosts === 1 && k.lists && k.dbs === 2 && words, what, { newer, left: next.length, k, words });
  }

  // (…nor a page that starts, whose own first question that was. The second one: the account after all, that nobody is signed
  //  in, nothing)
  for (const then of ["acct-1", null, "?"]) {
    let go, asked1; const held = new Promise((r) => { go = r; }), asked = new Promise((r) => { asked1 = r; });
    await P.type("still mine"); await sleep(5100);
    const { identifier } = await R.send("Page.addScriptToEvaluateOnNewDocument", { source: `{ const get = Storage.prototype.getItem, was = get.call(localStorage, "sagebrush-signed-in-asked"); window.__lag = true; Storage.prototype.getItem = function (k) { return k === "sagebrush-signed-in-asked" && window.__lag ? was : get.call(this, k); }; }` });
    const not = await R.page(); next.push({ tab: "R", not, who: "acct-2", held, asked: asked1 }, { tab: "R", not, who: then });
    const loads = R.go("&home"); await Promise.race([asked, sleep(5000)]);
    const was = await P.ev(`localStorage.getItem("sagebrush-signed-in-asked")`);
    await sleep(300); await P.send("Page.bringToFront"); await P.ev(`(window.dispatchEvent(new Event("focus")), true)`);
    const newer = await seen(P, `localStorage.getItem("sagebrush-signed-in-asked") !== ${JSON.stringify(was)}`, 15_000);
    if (then === null) who = null;
    go(); await loads; for (let i = 0; i < 50 && next.length; i++) await sleep(100);
    await sleep(1500);
    const k = await kept(P), words = await P.ev(`/still mine/.test(JSON.stringify({ ...localStorage }))`);
    ok(newer && !next.length && k.hosts === 1 && k.lists && k.dbs === 2 && words, `a page that starts is told late that it's another account, and hasn't heard of a newer answer; asked again, ${then === "?" ? "nothing comes" : then ? "it's the account after all" : "nobody is signed in"}: the pairing, the chats and what was typed stay`, { newer, left: next.length, k, words });
    who = "acct-1"; await R.send("Page.removeScriptToEvaluateOnNewDocument", { identifier }); await R.go("&home");
    await P.go(`&chat=${chat}`); await seen(P, `!${NOTICE} && /first words/.test(${LOG})`, 15_000);
  }

  // (a page's own first question, answered that late)
  {
    let go, asked1; const held = new Promise((r) => { go = r; }), asked = new Promise((r) => { asked1 = r; });
    await sleep(5100); next.push({ tab: "R", not: await R.page(), who: "acct-2", held, asked: asked1 });
    const loads = R.go("&home");
    await Promise.race([asked, sleep(5000)]);
    const was = await P.ev(`localStorage.getItem("sagebrush-signed-in-asked")`);
    await sleep(300); await P.send("Page.bringToFront"); await P.ev(`(window.dispatchEvent(new Event("focus")), true)`);
    const newer = await seen(P, `localStorage.getItem("sagebrush-signed-in-asked") !== ${JSON.stringify(was)}`, 15_000);
    go(); await loads;
    const there = await seen(R, `!${NOTICE} && /first words/.test(${SIDE})`, 10_000); await sleep(1000);
    const k = await kept(P);
    ok(newer && !next.length && there && k.hosts === 1 && k.lists && k.dbs === 2, "…nor when it's the first answer of a page that starts", { said, newer, left: next.length, k });
  }

  // (…that one asks again: with no answer then, or one that they are signed in, what was known stays, also in the side)
  for (const [late, then] of [["acct-2", "?"], [null, "?"], [null, "acct-1"], ["acct-2", "acct-1"]]) {
    let go, asked1; const held = new Promise((r) => { go = r; }), asked = new Promise((r) => { asked1 = r; });
    const NOW = `localStorage.getItem("sagebrush-signed-in") + JSON.parse(localStorage.getItem("sagebrush-signed-in-turns")).length`, before = await P.ev(NOW);
    await sleep(5100); const not = await R.page(); next.push({ tab: "R", not, who: late, held, asked: asked1 }, { tab: "R", not, who: then });
    const loads = R.go("&home");
    await Promise.race([asked, sleep(5000)]);
    // (not for a moment)
    await R.ev(`(window.__wrong = 0, setInterval(() => { if (/Ben|Sign in/.test(document.querySelector("#acctslot")?.innerText ?? "")) window.__wrong++; }, 20), true)`);
    const was = await P.ev(`localStorage.getItem("sagebrush-signed-in-asked")`);
    await sleep(300); await P.send("Page.bringToFront"); await P.ev(`(window.dispatchEvent(new Event("focus")), true)`);
    const newer = await seen(P, `localStorage.getItem("sagebrush-signed-in-asked") !== ${JSON.stringify(was)}`, 5000);
    go(); await loads; for (let i = 0; i < 50 && next.length; i++) await sleep(100);
    await sleep(700);
    const wrong = await R.ev("window.__wrong"), side = await R.ev(`document.querySelector("#acctslot").innerText`), after = await P.ev(NOW), k = await kept(P);
    ok(newer && !next.length && after === before && k.hosts === 1 && k.lists && k.dbs === 2 && wrong === 0 && !/Sign in/.test(side) && (then === "?" || /Ada/.test(side)) && !(await P.ev(`!!${NOTICE}`)), `…told ${late ? "another account" : "nobody"} so late, and ${then === "?" ? "nothing" : "the account"} as it asks again: who is signed in stays as it was, in every tab and in the side, with their pairings and chats`, { newer, k, left: next.length, before, after, side, wrong });
    next.length = 0;
  }
  // (…and a page looked at again asks again too: they are signed out by now)
  {
    let go, asked1; const held = new Promise((r) => { go = r; }), asked = new Promise((r) => { asked1 = r; });
    await sleep(5100); next.push({ tab: "P", who: null, held, asked: asked1 });
    await P.send("Page.bringToFront"); await P.ev(`(window.dispatchEvent(new Event("focus")), true)`);
    await Promise.race([asked, sleep(5000)]);
    await sleep(300); await R.go("&home"); await seen(R, `/first words/.test(${SIDE})`);
    who = null; go();
    ok(await seen(P, HID, 5000) && !next.length, "an old answer that nobody is signed in, after a newer one: it asks once more, and goes by that", { said, left: next.length });
    who = "acct-1"; await P.go(`&chat=${chat}`); await seen(P, `!${NOTICE} && /first words/.test(${LOG})`, 15_000);
  }
  // (the clock was set back, the account the same: nothing kept here stays later than now)
  {
    await P.ev(`(() => { const t = JSON.parse(localStorage.getItem("sagebrush-signed-in-turns")), at = Date.now() + 60_000; t.at(-1).read = at; localStorage.setItem("sagebrush-signed-in-turns", JSON.stringify(t)); localStorage.setItem("sagebrush-signed-in-asked", String(at)); return true; })()`);
    await R.go("&home"); await seen(R, `/first words/.test(${SIDE})`); await sleep(500);
    const [read, ask, n, at] = await R.ev(`[JSON.parse(localStorage.getItem("sagebrush-signed-in-turns")).at(-1).read, Number(localStorage.getItem("sagebrush-signed-in-asked")), JSON.parse(localStorage.getItem("sagebrush-signed-in-turns")).length, Date.now()]`);
    ok(read <= at && ask <= at, "the clock was set back and the same account is read again: what is kept of it is from now", { read: read - at, ask: ask - at, n });
  }

  // (…nor is what a page asked for before that the newest answer: told late that nobody is signed in, and then nothing)
  {
    let go, asked1; const held = new Promise((r) => { go = r; }), asked = new Promise((r) => { asked1 = r; });
    const C = await tab("C"), at = `localStorage.getItem("sagebrush-signed-in") + JSON.parse(localStorage.getItem("sagebrush-signed-in-turns")).length`, before = await P.ev(at);
    await C.send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__ahead = 60_000; { const now = Date.now; Date.now = () => now() + window.__ahead; }` });
    next.push({ tab: "C", who: null, held, asked: asked1 }, { tab: "C", who: "?" });
    const loads = C.go("&home");
    await Promise.race([asked, sleep(5000)]);
    await C.ev("(window.__ahead = 0, true)"); await R.go("&home"); await seen(R, `/first words/.test(${SIDE})`); await sleep(500);
    go(); await loads; for (let i = 0; i < 50 && next.length; i++) await sleep(100);
    await sleep(700);
    const [last, unread, now] = await P.ev(`[Number(localStorage.getItem("sagebrush-signed-in-asked")), localStorage.getItem("sagebrush-signed-in-unread"), Date.now()]`), after = await P.ev(at);
    ok(!next.length && after === before && last <= now && !(Number(unread?.split(" ")[0]) > now) && !(await P.ev(`!!${NOTICE}`)), "…what a page had asked before that says late that nobody is signed in, and the site nothing more: who is signed in stays", { left: next.length, before, after, ahead: last - now, unread });
    await C.go("&home");
    ok(await seen(C, `/Ada/.test(document.querySelector("#acctslot").innerText)`, 8000) && await P.ev(`localStorage.getItem("sagebrush-signed-in-unread")`) === null, "…and the next answer settles it", { said, unread: await P.ev(`localStorage.getItem("sagebrush-signed-in-unread")`) });
    await C.send("Page.close").catch(() => {});
  }
  // (a page looked at again, whose both answers come late: neither counts)
  {
    const held = [0, 1].map(() => { let go, on; const h = { held: new Promise((r) => { go = r; }), was: new Promise((r) => { on = r; }) }; return Object.assign(h, { go, asked: on }); });
    await sleep(5100); for (const h of held) next.push({ tab: "P", who: "acct-2", held: h.held, asked: h.asked });
    await P.send("Page.bringToFront"); await P.ev(`(window.dispatchEvent(new Event("focus")), true)`);
    for (const h of held) { await Promise.race([h.was, sleep(5000)]); await sleep(300); await R.go("&home"); await seen(R, `/first words/.test(${SIDE})`); await sleep(300); h.go(); }
    await sleep(1500);
    const k = await kept(P);
    ok(!next.length && k.hosts === 1 && k.lists && k.dbs === 2 && !(await P.ev(`!!${NOTICE}`)) && await P.ev(`/first words/.test(${SIDE})`), "told of another account twice, each time after a newer answer: nothing is closed or deleted", { left: next.length, k });
  }

  // ---- taken out of this browser
  await Q.go("&home"); await R.go("&home");
  await P.go(`&chat=${chat}`); await seen(P, `/first words/.test(${LOG})`);
  who = null;
  await P.look();
  await seen(P, `${HID} && document.readyState === "complete"`, 6000);
  // (it loads again: the button of the page that stays)
  await sleep(1500); await seen(P, `${HID} && document.readyState === "complete"`, 6000);
  asks.length = 0;
  await P.ev(`(document.querySelector("#signed-out .so-remove").click(), true)`);
  ok(await seen(P, `!${NOTICE}`, 8000) && asks.length === 1 && /stay on your computers/.test(asks[0]) && /This goes too, not sent or saved yet: a message\./.test(asks[0]), "Remove these chats from this browser: asks first, and names what wasn't sent", { said, asks });
  let g; for (let i = 0; i < 50 && (g = await kept(P)).dbs; i++) await sleep(100);
  ok(g.hosts === 0 && !g.lists && g.dbs === 0, "…then they are gone from it, and its pairing", g);
  ok(H.chats.list().some((c) => c.id === chat), "…and not from the host");

  // ---- somebody else
  who = "acct-1";
  ok(await pair(P), "(paired again)", said);
  ok(await seen(P, `/first words/.test(${SIDE})`), "(the chat there again)", said);
  const { signs } = await kept(P);
  who = null; await P.look(); await seen(P, HID, 6000);
  // (the other tab loads itself again by that: done first)
  await seen(R, `${HID} && document.readyState === "complete"`, 6000); await sleep(500);
  who = "acct-2";
  await R.send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__shown = false;` });
  await R.go("&home");
  await sleep(2500);
  const o = await kept(R);
  ok(o.hosts === 0 && !o.lists && o.dbs === 0 && (signs === null || o.signs !== signs) && !(await R.ev("window.__shown")) && !(await R.ev(`!!${NOTICE}`)), "another account signs in: never shown to it, and deleted", { o, signs, shown: await R.ev("window.__shown") });

  // (a page's own first question, answered late with the first account, once the second one has signed in in another tab, or
  //  was signed in before the page asked and has been read again since: the first is neither shown nor written)
  for (const [since, then] of [["signed in", "?"], ["signed in", "acct-2"], ["read again", "?"], ["read again", "acct-2"]]) {
    const FACTS = `["sagebrush-signed-in", "sagebrush-signed-in-turns", "sb-hosts-owner"].map((k) => localStorage.getItem(k)).join(" ")`, OWNER = (id) => `localStorage.getItem("sb-hosts-owner") === "${id}"`;
    who = since === "signed in" ? "acct-1" : "acct-2"; await P.go("&home"); await seen(P, OWNER(who)); await sleep(500);
    let go, asked1; const held = new Promise((r) => { go = r; }), asked = new Promise((r) => { asked1 = r; });
    const not = await R.page(); next.push({ tab: "R", not, who: "acct-1", held, asked: asked1 }, { tab: "R", not, who: then });
    const loads = R.go("&home"); await Promise.race([asked, sleep(5000)]);
    await R.ev(`(window.__wrong = 0, setInterval(() => { if (/Ada/.test(document.querySelector("#acctslot")?.innerText ?? "")) window.__wrong++; }, 20), true)`);
    const LAST = `localStorage.getItem("sagebrush-signed-in-asked")`, was = await P.ev(LAST);
    await sleep(300); who = "acct-2"; await P.go("&home"); const second = await seen(P, `${OWNER("acct-2")} && ${LAST} !== ${JSON.stringify(was)}`); await sleep(500);
    const facts = await P.ev(FACTS);
    go(); await loads; for (let i = 0; i < 50 && next.length; i++) await sleep(100);
    await sleep(1500);
    const after = await P.ev(FACTS), wrong = await R.ev("window.__wrong");
    ok(second && !next.length && after === facts && wrong === 0, `the first account's late answer, after the second one has ${since === "signed in" ? "signed in in another tab" : "been read again there"}: neither shown nor written (asked again: ${then === "?" ? "no answer" : "the second"})`, { second, left: next.length, facts, after, wrong });
    next.length = 0;
  }

  // ---- the computer's clock was set back since (what is kept here was read an hour from now), and then somebody else
  who = "acct-1";
  ok(await pair(P), "(paired again)", said);
  ok(await seen(P, `/first words/.test(${SIDE})`), "(the chat there again)", said);
  await P.ev(`(() => { const t = JSON.parse(localStorage.getItem("sagebrush-signed-in-turns")), at = Date.now() + 3_600_000; t.at(-1).read = at; localStorage.setItem("sagebrush-signed-in-turns", JSON.stringify(t)); localStorage.setItem("sagebrush-signed-in-asked", String(at)); return true; })()`);
  who = "acct-2";
  await R.go("&home");
  await sleep(2500);
  const b = await kept(R), last = await R.ev(`JSON.parse(localStorage.getItem("sagebrush-signed-in-turns")).at(-1).read <= Date.now()`);
  ok(b.hosts === 0 && !b.lists && b.dbs === 0 && last && !(await R.ev(`/lab box|first words/.test(${ALL})`)) && !(await R.ev("window.__shown")), "the clock was set back, then another account signs in: known at once, never shown to it, and deleted", { b, last, shown: await R.ev("window.__shown") });

  // ---- one account after another, and no page saw anybody signed out between
  who = "acct-1";
  ok(await pair(P), "(paired once more)", said);
  await P.go(`&chat=${chat}`);
  ok(await seen(P, `/first words/.test(${LOG})`, 15_000), "(at its chat)", said);
  await P.type("for Ada's eyes");
  await Q.go("&home"); await seen(Q, `/first words/.test(${SIDE})`);
  await P.ev(`(window.__same = true)`);
  // (one answer says so: hidden at once, in every tab, and not connected, but nothing is deleted till a second one says it too)
  await seen(P, `!!document.querySelector("#threads .thost .conn.on")`, 15_000);
  await P.type("a thought for later"); await sleep(700);
  const CHECKS = `/^Checking who is signed in here/.test(${NOTICE}?.innerText ?? "") && !${NOTICE}.querySelector("button, textarea")`;
  const stays = async () => { const k = await kept(P); return k.hosts === 1 && k.lists && k.dbs === 2 && await P.ev(`/a thought for later/.test(JSON.stringify({ ...localStorage }))`) ? "" : k; };
  const again = `!${NOTICE} && /first words/.test(${SIDE}) && /first words/.test(${LOG}) && !!document.querySelector("#threads .thost .conn.on") && /a thought for later/.test(document.querySelector("#editor").innerText + (document.querySelector("#editor textarea")?.value ?? ""))`;
  {
    let go, asked1; const held = new Promise((r) => { go = r; }), asked = new Promise((r) => { asked1 = r; });
    next.push({ tab: "P", who: "acct-2" }, { tab: "P", who: "acct-1", held, asked: asked1 });
    await P.look(); await Promise.race([asked, sleep(5000)]);
    const hides = await seen(P, `${HID} && ${CHECKS} && !/a thought for later/.test(${ALL})`, 1000);
    // (a tab behind draws again as it's next shown)
    who = "?"; await Q.send("Page.bringToFront"); const too = await seen(Q, `${HID} && ${CHECKS}`, 3000);
    // (a tab behind hears of it when Chrome lets it run: its connection closes a moment later)
    for (let i = 0; i < 50 && H.transport.connections(); i++) await sleep(100);
    ok(hides && too && !next.length && H.transport.connections() === 0 && !(await stays()), "the site names another account, and is asked again: till that is answered nothing of the first one's is seen in any tab, nor connected, nor deleted", { hides, too, open: H.transport.connections(), k: await stays(), left: next.length, text: await Promise.all([P, Q].map((T) => T.ev(`${NOTICE}?.innerText`))), said });
    who = "acct-1"; go(); await P.send("Page.bringToFront");
    ok(await seen(P, again, 15_000) && await seen(Q, `!${NOTICE} && /first words/.test(${SIDE})`, 10_000) && !(await stays()), "…it's the first one after all: all of it is back, the chat that was open and what was typed in it too", said);
    ok(await P.ev("window.__same === true"), "…with no load of the page");
  }
  // (the names of a computer's files, offered after an @ in the message box)
  {
    const MENU = `(document.querySelector(".at-menu")?.innerText ?? "")`;
    await P.type(" @stub"); const offered = await seen(P, `/stub\\.log/.test(${MENU})`, 8000);
    let go; const held = new Promise((r) => { go = r; });
    next.push({ tab: "P", who: "acct-2" }, { tab: "P", who: "acct-1", held });
    await P.look();
    const hides = await seen(P, `${HID} && ${CHECKS}`, 5000); await sleep(300);
    const after = await P.ev(MENU);
    await P.type("@stub"); await sleep(1500);
    const typed = await P.ev(MENU);
    ok(offered && hides && !after && !/stub\.log|lab box/.test(typed), "the names after an @ in the message box go with it, and aren't offered again meanwhile", { offered, hides, after, typed, said });
    await P.ev(`(() => { const e = document.querySelector("#editor textarea"); e.setSelectionRange(0, e.value.length); return true; })()`); for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
    go(); ok(await seen(P, again, 15_000), "…till it's the first one after all", said);
  }
  next.push({ tab: "P", who: "acct-2" }); who = "?";
  await P.look();
  const noWord = await seen(P, `${HID} && ${CHECKS}`, 5000); await sleep(1500);
  const still = await P.ev(`${HID} && ${CHECKS}`); await Q.send("Page.bringToFront");
  ok(noWord && !next.length && still && await seen(Q, HID, 3000) && H.transport.connections() === 0 && !(await stays()), "…no answer to the second question: it stays hidden, and nothing is deleted", { noWord, left: next.length, k: await stays(), open: H.transport.connections(), text: await Promise.all([P, Q].map((T) => T.ev(`${NOTICE}?.innerText`))), said });
  await R.go("&home"); await sleep(500);
  ok(await R.ev(`${HID} && ${CHECKS}`), "…nor is it seen in a page opened then", (await R.ev(ALL)).slice(0, 300));
  await P.send("Page.bringToFront"); who = "acct-1";
  ok(await seen(P, again, 25_000) && !(await stays()) && await P.ev("window.__same === true"), "…asked again by itself, and it's the first one: all of it is back", said);
  // (nobody is signed in, then: said so, with what was typed to copy)
  next.push({ tab: "P", who: "acct-2" }, { tab: "P", who: null }); who = null;
  await P.look();
  ok(await seen(P, `${HID} && /You are signed out/.test(${NOTICE}.innerText) && ${NOTICE}.querySelector("textarea")?.value.includes("a thought for later") && document.readyState === "complete"`, 8000) && !next.length && !(await stays()), "…or nobody is signed in: as signed out, with what was typed", { left: next.length, k: await stays(), words: await P.ev(`${NOTICE}?.querySelector("textarea")?.value`), kept: await P.ev(`sessionStorage.getItem("sb-signed-out-text")`), state: await P.ev("document.readyState"), said });
  // (signed out here for a while, and the site names another account: as uncertain as ever, the words out of sight too)
  const OUT = `${HID} && /You are signed out/.test(${NOTICE}.innerText) && ${NOTICE}.querySelector("textarea")?.value.includes("a thought for later")`;
  {
    next.push({ tab: "P", who: "acct-2" }); who = "?";
    await P.look();
    const checks = await seen(P, `${HID} && ${CHECKS} && !/a thought for later/.test(${ALL})`, 5000), k = await stays(), n = by.P;
    ok(checks && !next.length && !k && H.transport.connections() === 0, "signed out, with words typed: the site names another account and then says nothing: the words are out of sight, and nothing is deleted", { checks, k, left: next.length, text: await P.ev(`${NOTICE}?.innerText`), said });
    for (let i = 0; i < 80 && by.P === n; i++) await sleep(100);
    who = null;
    ok(by.P > n && await seen(P, OUT, 25_000) && !(await stays()), "…asked again by itself: nobody is signed in, and the words are there again", { n, now: by.P, k: await stays(), said });
  }
  // (an answer asked for before another tab was told of another account, and slow to come, settles nothing)
  for (const out of [false, true]) {
    who = "acct-1"; await P.go(`&chat=${chat}`); await seen(P, again, 15_000); await Q.go("&home"); await seen(Q, `/first words/.test(${SIDE})`);
    if (out) { who = null; await P.look(); await seen(P, `${OUT} && document.readyState === "complete"`, 8000); await Q.send("Page.bringToFront"); await seen(Q, HID, 5000); }
    let go, asked1; const held = new Promise((r) => { go = r; }), asked = new Promise((r) => { asked1 = r; });
    who = "?"; next.push({ tab: "P", who: "acct-1", held, asked: asked1 });
    await P.look(); await Promise.race([asked, sleep(5000)]);
    next.push({ tab: "Q", who: "acct-2" });
    await Q.look(); const q = await seen(Q, `${HID} && ${CHECKS}`, 4000);
    go(); await sleep(1200);
    const q2 = await Q.ev(`${HID} && ${CHECKS}`); await P.send("Page.bringToFront"); const p = await seen(P, `${HID} && ${CHECKS}`, 3000); await sleep(500);
    ok(q && q2 && p && await P.ev(`${HID} && ${CHECKS}`) && !next.length && H.transport.connections() === 0 && !(await stays()), `${out ? "signed out, then t" : "t"}wo tabs: another account is named in one, and an older answer comes late in the other: hidden in both, and not connected`, { q, q2, p, left: next.length, open: H.transport.connections(), k: await stays(), text: await Promise.all([P, Q].map((T) => T.ev(`${NOTICE}?.innerText`))), said });
    who = "acct-1";
    // (a page loaded signed out doesn't open its chat by itself: it's in the list, and its words are kept)
    const back = out ? `!${NOTICE} && /first words/.test(${SIDE}) && !!document.querySelector("#threads .thost .conn.on")` : again;
    ok(await seen(P, back, 40_000) && !(await stays()), "…till an answer asked for since: all of it is back", [await stays(), said]);
  }
  who = "acct-1"; await P.go(`&chat=${chat}`); await seen(P, again, 15_000);
  await P.ev(`(window.__same = true)`); await Q.go("&home"); await seen(Q, `/first words/.test(${SIDE})`); await P.send("Page.bringToFront");
  who = "acct-2"; await P.look();
  const GONE = `!/lab box|first words|for Ada/.test(${ALL})`;
  const inP = await seen(P, GONE, 8000);
  // (a tab behind draws again as it's next shown)
  await Q.send("Page.bringToFront"); const front = await seen(Q, GONE, 3000);
  ok(inP && front, "another account is signed in as the page is looked at again: nothing of the one before is in it, nor in another tab", await Promise.all([P, Q].map((T) => T.ev(`${ALL}.match(/.{0,80}(lab box|first words|for Ada).{0,40}/gs)`))));
  let k2; for (let i = 0; i < 50 && ((k2 = await kept(P)).dbs || k2.hosts); i++) await sleep(100);
  await sleep(1000);
  ok(k2.hosts === 0 && !k2.lists && k2.dbs === 0 && H.transport.connections() === 0 && !(await P.ev(`(() => { const { "sb-host-early-v1": early, ...rest } = { ...localStorage }, its = /first words|for Ada|thought for later/; return its.test(JSON.stringify({ ...rest, ...sessionStorage })) || JSON.parse(early ?? "[]").some((x) => its.test(x.text) && x.of !== "acct-1"); })()`)), "…its pairing and chats are deleted, what it hadn't sent is kept for it alone, and no connection is open", { k2, open: H.transport.connections() });
  ok(await P.ev("window.__same === true"), "…with no load of the page");
  // ---- the notes and the board for all of the person's agents, which this browser has itself, with no computer paired
  who = "acct-1";
  const MEM = `document.querySelector("dialog.win")`, WORDS = `/zebras at noon/.test(${ALL})`, W = (k) => `dialog.win [data-key^="${k}"]`;
  const mouse = async (T, q) => { await seen(T, `!!document.querySelector(${JSON.stringify(q)}) && !document.querySelector(${JSON.stringify(q)}).disabled`); const [x, y] = await T.ev(`(() => { const e = document.querySelector(${JSON.stringify(q)}); e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`); for (const type of ["mousePressed", "mouseReleased"]) await T.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }); };
  // (deleted since it was listed: not made anew by this)
  const count = (T) => T.ev(`(async () => { if (!(await indexedDB.databases()).some((d) => d.name === "sagebrush-global-v1")) return 0; return await new Promise((r) => { let none = false; const q = indexedDB.open("sagebrush-global-v1"); q.onupgradeneeded = () => { none = true; q.transaction.abort(); }; q.onsuccess = () => { const d = q.result, c = d.transaction("records").objectStore("records").count(); c.onsuccess = () => { d.close(); r(c.result); }; }; q.onerror = () => r(none ? 0 : -1); }); })()`);
  // (the notes among them: what was opened is written too, once it has been in view for 5 s)
  const notes = (T) => T.ev(`(async () => { if (!(await indexedDB.databases()).some((d) => d.name === "sagebrush-global-v1")) return 0; return await new Promise((r) => { let none = false; const q = indexedDB.open("sagebrush-global-v1"); q.onupgradeneeded = () => { none = true; q.transaction.abort(); }; q.onsuccess = () => { const d = q.result, c = d.transaction("records").objectStore("records").getAll(); c.onsuccess = () => { d.close(); r(c.result.filter((x) => x.rec?.kind === "note").length); }; }; q.onerror = () => r(none ? 0 : -1); }); })()`);
  const shutMem = async (T) => { await T.ev(`(${MEM}?.close(), true)`); await seen(T, `!${MEM}`, 3000); };
  const memory = async (T, ms = 5000) => { await shutMem(T); await T.ev(`(document.querySelector("#side-memory").click(), true)`); return await seen(T, `!!${MEM}`, ms); };
  const N = await tab("N");
  const note = async (press = true, words = "Feed the zebras at noon") => {
    await N.go("&new=1"); await seen(N, `/[?&]chat=[^&]/.test(location.search)`);
    // (what is pressed while this browser's last account goes is let go of with it)
    await seen(N, `localStorage.getItem("sb-hosts-owner") === ${JSON.stringify(who)}`, 15_000);
    await N.say("say hello"); await seen(N, `!!document.querySelector("#log .user .remember-msg")`);
    await mouse(N, "#log .user .remember-msg"); await seen(N, `!!document.querySelector('${W("line new")}')`);
    await N.ev(`(() => { const i = document.querySelector('${W("line new")}'); i.focus(); i.select(); return true; })()`);
    await N.send("Input.insertText", { text: words });
    if (!press) return;
    await mouse(N, W("keep new"));
    // (a press may miss it while the form still moves, on a busy machine: again, till it's kept)
    for (let i = 0; i < 6 && !(await seen(N, `/^Kept for every agent/.test(document.querySelector("dialog.win .win-said")?.innerText ?? "")`, 2500)); i++) if (await N.ev(`!!document.querySelector('${W("keep new")}')`)) await mouse(N, W("keep new"));
    // (a page whose chat is still answering stays at a sign-out, as it should: the answer is over first)
    ok(await seen(N, `document.querySelector("#stop").hidden && !document.querySelector("#threads .dot")`, 20_000), "(its chat has answered)", said);
  };
  await note();
  ok(await seen(N, `/^Kept for every agent/.test(document.querySelector("dialog.win .win-said")?.innerText ?? "")`) && await count(N) > 0 && (await kept(N)).hosts === 0, "(no computer paired, and a note kept for every agent)", said);
  const n3 = N.loads, held = await notes(N);
  who = null;
  await N.look();
  for (let i = 0; i < 80 && N.loads === n3; i++) await sleep(100);
  ok(await seen(N, `document.readyState === "complete" && !!document.querySelector(".sbacct-in") && !${MEM} && document.querySelector("#side-memory").hidden`, 8000) && N.loads > n3, "signed out: the page loads again, the Memory window is closed and its row gone", { said, loads: N.loads - n3 });
  const TOLD = `/You are signed out\\. Your bookmarks, notes and board posts are still in this browser, hidden until you sign in again\\./.test(${NOTICE}?.innerText.replace(/\\s+/g, " "))`;
  ok(await seen(N, TOLD, 5000) && await N.ev(`[...${NOTICE}.querySelectorAll("button")].map((b) => b.textContent).join("|") === "Sign in|Remove them from this browser"`), "…it says that they're still kept here, with a button to remove them", await N.ev(`${NOTICE}?.innerText`));
  await memory(N); await sleep(2000);
  ok(!(await N.ev(WORDS)) && held > 0 && await notes(N) === held, "…the notes are shown nowhere, not in a Memory window opened then, and nothing is deleted", [await notes(N), held, await N.ev(`${MEM}?.innerText`)]);
  who = "acct-1";
  // (its row is there once the page has read who it is)
  await N.go("&home"); await seen(N, `!document.querySelector("#side-memory").hidden`, 8000); await memory(N);
  ok(await seen(N, WORDS, 10_000), "…the same account signed in again has them", said);
  // (a page that would lose something by loading again: it stays)
  await N.ev(`(window.addEventListener("beforeunload", (e) => { e.preventDefault(); e.returnValue = ""; }), true)`);
  who = null; const n4 = N.loads;
  await P.go("&home"); await sleep(600); await N.send("Page.bringToFront");
  ok(await seen(N, `!${WORDS} && !${MEM} && document.querySelector("#side-memory").hidden`, 6000), "noticed in another tab: gone here too", said);
  ok(N.loads === n4, "(and it hasn't loaded again)", N.loads - n4);
  who = "acct-1";
  await P.go("&home"); await seen(N, `document.readyState === "complete" && !document.querySelector("#side-memory").hidden`, 10_000); await memory(N);
  ok(await seen(N, WORDS, 10_000), "…and there again once somebody is signed in", { said, loads: N.loads - n4 });
  who = null; await N.look(); await seen(N, `document.querySelector("#side-memory").hidden`, 8000);
  who = "acct-2"; await N.go("&home"); await memory(N); await sleep(2000);
  ok(!(await N.ev(WORDS)) && await count(N) === 0, "another account signs in: never shown to it, and deleted", [await count(N)]);
  // (which hosts work together is kept with them, and is no note or post)
  const plant = (kind) => N.ev(`new Promise((r) => { const q = indexedDB.open("sagebrush-global-v1"); q.onsuccess = () => { const d = q.result, t = d.transaction("records", "readwrite"); t.objectStore("records").put({ id: "planted", rec: { id: "planted", kind: ${JSON.stringify(kind)}, data: { linked: false } } }); t.oncomplete = () => { d.close(); r(true); }; t.onabort = () => { d.close(); r(false); }; }; q.onerror = () => r(false); })`);
  who = null; await N.look(); await seen(N, `document.querySelector("#side-memory").hidden`, 8000);
  const saw = []; for (const kind of ["host", "note"]) { const put = await plant(kind); await N.go("&home"); saw.push([put, await seen(N, TOLD, kind === "note" ? 5000 : 2000)]); }
  ok(saw.join("|") === "true,false|true,true", "signed out, and only the word that a host works with the others is kept: nothing is said of notes; with a note it is", saw);
  // (a page that stays, and another tab in which somebody else signs in, whose turn to delete what was the last one's comes
  //  seconds after it has said so: another page has the turn)
  who = "acct-1"; await note();
  ok(await seen(N, `/^Kept for every agent/.test(document.querySelector("dialog.win .win-said")?.innerText ?? "")`) && await count(N) > 0, "(a note of the first one's again)", said);
  await N.ev(`(window.addEventListener("beforeunload", (e) => { e.preventDefault(); e.returnValue = ""; }), true)`);
  const n5 = N.loads;
  who = null; await P.go("&home"); await N.send("Page.bringToFront"); await seen(N, `document.querySelector("#side-memory").hidden`, 8000);
  // (a page of the site's with nothing on it: one of these pages may load again by itself, and give the turn away)
  const L = await bare(); await L.send("Page.navigate", { url: `${origin}/serve-nothing` }); await sleep(500);
  ok(await L.ev(`new Promise((r) => { void navigator.locks.request("sb-hosts-owner", () => { r(true); return new Promise((f) => { window.__free = f; }); }); })`), "(another page has the turn)");
  await N.ev(`(window.__saw = 0, setInterval(() => { if (${WORDS}) window.__saw++; }, 30), true)`);
  who = "acct-2"; await P.go("&home");
  await seen(P, `!!localStorage.getItem("sagebrush-signed-in")`, 3000);
  for (let i = 0; i < 4; i++) { await memory(N); await sleep(700); }
  const early = { saw: await N.ev("window.__saw"), n: await count(N) };
  await L.ev(`(window.__free(), true)`);
  let left; for (let i = 0; i < 100 && (left = await count(N)); i++) await sleep(100);
  await memory(N); await sleep(1500);
  ok(early.saw === 0 && early.n > 0 && left === 0 && await N.ev("window.__saw") === 0 && N.loads === n5, "in a page that stays, another account signs in in another tab, and its turn comes late: nothing of the one before is shown meanwhile, nor after", { early, left, saw: await N.ev("window.__saw"), loads: N.loads - n5 });
  // (typed and not kept, a note and a post, in a page that stays: gone from it as the sign-out is noticed. They're in the tab's
  //  storage, for the same account; another one never sees them, also while its turn to delete what was the last one's hasn't
  //  come; they wait under that account's name then, and are there as it's back)
  const STAYS = `(window.addEventListener("beforeunload", (e) => { e.preventDefault(); e.returnValue = ""; }), window.__saw = 0, true)`, WATCH = `(window.__saw = 0, setInterval(() => { if (${WORDS}) window.__saw++; }, 30), true)`;
  const KEPT2 = `/zebras/.test(sessionStorage.getItem("sb-host-note-drafts-v1") ?? "") && /zebras/.test(sessionStorage.getItem("sb-host-board-drafts-v1") ?? "")`;
  const board = async (T) => { await shutMem(T); await T.ev(`(document.querySelector("#side-board").click(), true)`); return await seen(T, `document.body.classList.contains("board-on") && !!document.querySelector("#board-page .b-post")`, 5000); };
  const newPost = async (T) => { await T.ev(`(document.querySelector("#board-page .b-post")?.click(), true)`); return await seen(T, `!!document.querySelector("#board-page .b-main textarea")`, 5000); };
  const typed = async () => {
    await note(false);
    await N.ev(STAYS); await N.ev(`(${MEM}.close(), true)`);
    await board(N); await newPost(N); await N.ev(`(() => { const t = document.querySelector("#board-page .b-main textarea"); t.focus(); t.select(); return true; })()`); await N.send("Input.insertText", { text: "Feed the zebras at noon" });
    await seen(N, KEPT2, 3000);
  };
  for (const at of ["Memory", "the board"]) {
    who = "acct-1"; await typed();
    if (at === "Memory") { await memory(N); await N.ev(`(document.querySelector('${W("go ")}')?.click(), true)`); }
    ok(await seen(N, `${WORDS} && ${KEPT2}`, 5000), `(typed and not kept, a note and a post: at ${at})`, said);
    const n6 = N.loads;
    who = null; await P.go("&home"); await N.send("Page.bringToFront"); await seen(N, `document.querySelector("#side-memory").hidden`, 8000); await sleep(300);
    ok(await N.ev(`!${WORDS} && !${MEM} && !document.body.classList.contains("board-on") && ${KEPT2}`) && N.loads === n6, "…signed out: what they were typed in is closed, and the words are nowhere on the page that stays", [await N.ev(`document.body.className`), await N.ev(`${MEM}?.innerText.slice(0, 200)`), N.loads - n6]);
    if (at === "Memory") {
      who = "acct-1"; await P.go("&home"); await seen(N, `!document.querySelector("#side-memory").hidden`, 8000);
      await memory(N); const back = await seen(N, `/Draft: Feed the zebras/.test(${MEM}?.innerText ?? "")`, 5000);
      await board(N); await newPost(N);
      ok(back && await seen(N, `document.querySelector("#board-page .b-main textarea")?.value === "Feed the zebras at noon"`, 5000) && N.loads === n6, "…the same account signed in again has both back", said);
      continue;
    }
    await L.ev(`new Promise((r) => { void navigator.locks.request("sb-hosts-owner", () => { r(true); return new Promise((f) => { window.__free = f; }); }); })`);
    await N.ev(WATCH);
    who = "acct-2"; await P.go("&home"); await seen(P, `!!localStorage.getItem("sagebrush-signed-in")`, 3000); await N.send("Page.bringToFront");
    for (let i = 0; i < 3; i++) { await shutMem(N); await N.ev(`(document.querySelector("#side-memory").click(), true)`); await sleep(500); await N.ev(`(document.querySelector("#side-board").click(), true)`); await sleep(500); await N.ev(`(document.body.classList.contains("board-on") && document.querySelector("#board-page .b-post")?.click(), true)`); await sleep(200); }
    const held2 = await N.ev(KEPT2);
    await L.ev(`(window.__free(), true)`); await seen(N, `!(${KEPT2})`, 10_000);
    const opens2 = await memory(N, 10_000); await sleep(500); await board(N); await newPost(N); await sleep(500);
    // (wherever the words are: what is set aside, and for whom)
    const left4 = await N.ev(`Object.entries({ ...sessionStorage, ...localStorage }).filter(([, v]) => /zebras/.test(v)).map(([k]) => k.startsWith('sb-host-aside-v1:["acct-1",') ? JSON.parse(k.slice(17))[1] : k).sort()`), J4 = JSON.stringify;
    ok(held2 && opens2 && await N.ev("window.__saw") === 0 && J4(left4) === J4(["note", "post"]) && N.loads === n6, "…another account signs in, and its turn comes late: never shown to it, in Memory or on the board; they wait for their own account alone", { held2, opens2, left4, saw: await N.ev("window.__saw"), loads: N.loads - n6 });
  }
  // (no answer about who is signed in, in a browser that knows its account from before, with nobody seen to sign out: with no
  //  network both open for that account, with what was typed; where the site stays silent, once its time is up, and the page
  //  says meanwhile what it waits for. An answer that it's somebody else: never)
  // (they come back in the tab that has the account first: the others are answered once this one has it)
  let goA; const heldA = new Promise((r) => { goA = r; });
  next.push({ all: true, but: "N", who: "acct-1", held: heldA });
  who = "acct-1"; await N.go("&home");
  const hasThem = await seen(N, `${KEPT2} && !Object.keys({ ...sessionStorage, ...localStorage }).some((k) => k.startsWith("sb-host-aside-v1:"))`, 8000);
  ok(hasThem, "…and that account has them again as it's back", hasThem || { tabs: await Promise.all(tabs.map((T) => T.ev(`[localStorage.getItem("sb-hosts-owner"), ${KEPT2}]`).catch(() => null))), said });
  next.length = 0; goA();
  await sleep(1500); await typed();
  const both = async (T, ms) => {
    const t0 = Date.now(), m = await seen(T, `document.readyState === "complete" && !document.querySelector("#side-memory").hidden`, 8000) && (await T.ev(`(window.__asks = 0, setInterval(() => { if (/Asking who is signed in here/.test(document.body.innerText)) window.__asks++; }, 30), true)`)) && await memory(T, ms);
    const words = await seen(T, `/Draft: Feed the zebras/.test(${MEM}?.innerText ?? "")`, 1500), b = await board(T); await newPost(T);
    return { m, words, b, post: await seen(T, `document.querySelector("#board-page .b-main textarea")?.value === "Feed the zebras at noon"`, 1500), asks: await T.ev("window.__asks"), ms: Date.now() - t0 };
  };
  const all4 = (r) => r.m && r.words && r.b && r.post && r.asks === 0;
  await N.send("Network.enable"); await N.send("Network.setBlockedURLs", { urls: ["*/api/share/me*"] });
  await N.go("&home"); const off = await both(N, 1000);
  await N.send("Network.setBlockedURLs", { urls: [] });
  ok(all4(off), "the site can't be reached, as with no network: Memory and the board open at once for the account known from before, with what was typed", off);
  who = "404"; await N.go("&home"); const no = await both(N, 1000);
  ok(all4(no), "a site that says nothing of accounts: they open at once, and nothing is asked", no);
  let go7; const held7 = new Promise((r) => { go7 = r; }), silent = (who) => { for (let i = 0; i < 4; i++) next.push({ tab: "N", who, held: held7 }); };
  who = "acct-1"; silent("?"); await N.go("&home"); const late7 = await both(N, 14_000);
  ok(late7.m && late7.words && late7.b && late7.post && late7.asks > 0 && late7.ms > 5000, "a site that stays silent: they wait for it, ten seconds at most, the page says so, and they open for that account", late7);
  // (silent to every tab: the others, in doubt since the row before, ask again by themselves, and what one hears all follow)
  next.length = 0; next.push({ all: true, who: "acct-2", held: held7 }); who = "acct-2"; await N.go("&home"); await N.ev(WATCH);
  await seen(N, `!document.querySelector("#side-memory").hidden`, 8000);
  for (const q of ["memory", "board"]) { await N.ev(`(document.querySelector("#side-${q}").click(), true)`); await sleep(800); }
  const kept7 = await N.ev(KEPT2); go7(); const gone7 = await seen(N, `!(${KEPT2})`, 10_000); next.length = 0;
  await memory(N, 10_000); await sleep(700);
  ok(kept7 && gone7 && await N.ev("window.__saw") === 0, "…and as it answers that somebody else is signed in: what was typed was never shown, and is gone", { kept7, gone7, saw: await N.ev("window.__saw") });
  // (four tabs, in an order that a busy machine may give: another tab takes the account first, and its word comes here only
  //  after this tab's own turn)
  const inN = async (source, run) => { const { identifier } = await N.send("Page.addScriptToEvaluateOnNewDocument", { source }); try { return await run(); } finally { await N.send("Page.removeScriptToEvaluateOnNewDocument", { identifier }); } };
  const isOf = (id) => seen(N, `localStorage.getItem("sb-hosts-owner") === "${id}"`, 15_000), APARTS = `Object.keys({ ...localStorage, ...sessionStorage }).filter((k) => k.startsWith("sb-host-aside-v1:")).map((k) => JSON.parse(k.slice(17)).slice(0, 2).join()).sort().join()`;
  // (what is set aside comes back in this tab: the others are answered once it has the account)
  let goC; const heldC = new Promise((r) => { goC = r; });
  next.push({ all: true, but: "N", who: "acct-1", held: heldC }); who = "acct-1"; await N.go("&home"); await isOf("acct-1"); await seen(N, KEPT2, 8000); next.length = 0; goC(); await typed();
  let go8; const held8 = new Promise((r) => { go8 = r; });
  // (the other tab has asked before this page loads. It's answered first, and this page only once that tab has the account)
  let goP, askedP; const heldP = new Promise((r) => { goP = r; }), outP = new Promise((r) => { askedP = r; }), go9 = go8;
  go8 = async () => { who = "acct-2"; goP(); ok(await isOf("acct-2"), "(another tab has taken the account, before this one is answered)", said); go9(); };
  next.push({ tab: "P", who: "acct-2", held: heldP, asked: askedP }, { all: true, not: await P.page(), who: "acct-2", held: held8 });
  await P.look(); await Promise.race([outP, sleep(5000)]);
  const late8 = await inN(`(() => { const ask = LockManager.prototype.request, on = Object.getOwnPropertyDescriptor(BroadcastChannel.prototype, "onmessage"), add = window.addEventListener;
    LockManager.prototype.request = function (n, ...a) { return n !== "sb-hosts-owner" ? ask.call(this, n, ...a) : (async () => { for (let i = 0; i < 100 && localStorage.getItem(n) !== "acct-2"; i++) await new Promise((r) => setTimeout(r, 50)); window.__first ??= localStorage.getItem(n); return ask.call(this, n, ...a); })(); };
    Object.defineProperty(BroadcastChannel.prototype, "onmessage", { ...on, set(f) { on.set.call(this, this.name === "sagebrush-hosts-forget" ? (e) => setTimeout(() => f.call(this, e), 8000) : f); } });
    window.addEventListener = function (t, f, o) { return add.call(this, t, t === "storage" ? (e) => (e.key === "sb-hosts-forget" ? setTimeout(() => f(e), 8000) : f(e)) : f, o); }; })()`, async () => {
    await N.go("&home"); await N.ev(WATCH); await seen(N, `!document.querySelector("#side-memory").hidden`, 8000);
    for (const q of ["memory", "board"]) { await N.ev(`(document.querySelector("#side-${q}").click(), true)`); await sleep(500); }
    const had = await N.ev(KEPT2); go8(); await seen(N, `window.__first && !(${KEPT2})`, 12_000); await sleep(1500);
    return { had, first: await N.ev("window.__first"), saw: await N.ev("window.__saw"), gone: !(await N.ev(KEPT2)), at: await N.ev(`sessionStorage.getItem("sb-tab-of")`), aparts: await N.ev(APARTS) };
  });
  next.length = 0;
  ok(late8.had && late8.first === "acct-2" && late8.saw === 0 && late8.gone && late8.at === "acct-2", "a tab takes over the account that another tab has taken, also where that one's word comes late", late8);
  ok(late8.aparts === "acct-1,note,acct-1,post", "…and what was typed in it is set aside for the account that typed it", late8.aparts);
  // (then back to the first account, and a file of the page begins while the last one's databases are being deleted, and once more after)
  // (they come back in the tab that has the account first: the others are answered once this one has it)
  let goB; const heldB = new Promise((r) => { goB = r; });
  next.push({ all: true, but: "N", who: "acct-1", held: heldB }); who = "acct-1";
  const mid8 = await inN(`(() => { const del = IDBFactory.prototype.deleteDatabase, set = Storage.prototype.setItem; window.__mid = [];
    IDBFactory.prototype.deleteDatabase = function (n) { const f = {}; setTimeout(() => { const q = del.call(this, n); for (const k of ["onsuccess", "onerror", "onblocked"]) q[k] = (e) => f[k]?.(e); }, 800); return f; };
    const begin = (at) => void import("/agents/global.js?" + at).then(() => window.__mid.push(at + " " + localStorage.getItem("sb-hosts-owner")));
    Storage.prototype.setItem = function (k, v) { const was = localStorage.getItem("sb-hosts-owner"); set.call(this, k, v); if (k === "sb-tab-of" && v === "" && was === "acct-2" && !window.__once) { window.__once = true; begin("amid"); } if (k === "sb-hosts-owner" && v === "acct-1") setTimeout(begin, 600, "after"); }; })()`, async () => {
    await N.go("&home"); await isOf("acct-1"); await seen(N, "window.__mid.length === 2", 8000); await sleep(300);
    return { mid: await N.ev("window.__mid.join()"), kept: await N.ev(KEPT2), aparts: await N.ev(APARTS) };
  });
  next.length = 0; goB();
  ok(mid8.mid === "amid acct-2,after acct-1" && mid8.kept && mid8.aparts === "", "…and back as that account signs in again, also where a file of the page begins while the account changes: nothing of it waits for another", mid8);
  who = "acct-2"; await N.go("&home"); await N.ev(WATCH); await isOf("acct-2"); await memory(N, 10_000); await board(N); await sleep(700);
  const then8 = { saw: await N.ev("window.__saw"), aparts: await N.ev(APARTS) };
  ok(then8.saw === 0 && then8.aparts === "acct-1,note,acct-1,post", "…and the other one is never shown it", then8);
  // (the board's address opened signed out, and then signed in, as after the sign-in's own page)
  who = null; await N.go("&board");
  const asks2 = await seen(N, `document.querySelector("#board-page").textContent === "Sign in to see the board."`, 8000) && (await sleep(700), await N.ev(`document.body.classList.contains("board-on") && document.querySelector("#board-page").checkVisibility()`)), n7 = N.loads;
  who = "acct-2"; await P.go("&home");
  const there2 = await seen(N, `document.body.classList.contains("board-on") && !!document.querySelector("#board-page .b-post")`, 10_000);
  const side2 = await seen(N, `/Ben/.test(document.querySelector("#acctslot").innerText)`, 6000);
  await N.go("&board");
  ok(side2, "…and the side of that page names them then, not Sign in", { said, side: await N.ev(`document.querySelector("#acctslot").innerText`) });
  ok(asks2 && there2 && N.loads === n7 + 1 && await seen(N, `document.body.classList.contains("board-on") && !!document.querySelector("#board-page .b-post")`, 10_000), "the board's own address, signed out: it asks to sign in, and is there once somebody has", { said, asks2, there2, loads: N.loads - n7 });
  // (…also when it's another account than the last)
  who = null; await N.go("&board"); await seen(N, `document.querySelector("#board-page").textContent === "Sign in to see the board."`, 8000); await sleep(700);
  const n8 = N.loads; who = "acct-1"; await P.go("&home");
  ok(await seen(N, `document.body.classList.contains("board-on") && !!document.querySelector("#board-page .b-post")`, 10_000) && N.loads === n8, "…and that one's, when it is another account that signs in", { said, loads: N.loads - n8, on: await N.ev(`document.body.className + " " + location.search + " " + document.querySelector("#board-page")?.innerText.slice(0, 80)`) });
  // (…or here, as this tab is looked at)
  who = null; await N.go("&board"); await seen(N, `document.querySelector("#board-page").textContent === "Sign in to see the board."`, 8000);
  who = "acct-2"; await N.look();
  ok(await seen(N, `document.body.classList.contains("board-on") && !!document.querySelector("#board-page .b-post") && /Ben/.test(document.querySelector("#acctslot").innerText)`, 10_000), "…also when this tab is the first to know", { said, at: await N.ev("location.search"), text: await N.ev(`document.querySelector("#board-page").innerText.slice(0, 100)`) });
  // (the side of a page that nothing is hidden in names whoever is signed in now, as another tab finds out; the last of
  //  several changes too)
  {
    const NAMES = (who) => `/${who}/.test(document.querySelector("#acctslot").innerText)`;
    await N.go("&home"); ok(await seen(N, NAMES("Ben"), 8000), "(the side names them)", said);
    who = "acct-1"; await P.go("&home");
    ok(await seen(N, NAMES("Ada"), 8000), "another account signs in in another tab: the side names that one", said);
    await sleep(5200);
    for (const w of [null, "acct-2", null, "acct-1", "acct-2"]) { who = w; await P.go("&home"); await seen(P, NAMES(w === null ? "Sign in" : w === "acct-2" ? "Ben" : "Ada"), 5000); }
    ok(await seen(N, NAMES("Ben"), 9000), "…and the last one, after several in a few seconds", said);
    // (the name may have been right before the last of the changes was heard of: that one is still asked about)
    await sleep(5500); const q = by.N; await sleep(6000);
    ok(by.N === q && await N.ev(NAMES("Ben")), "…with nothing more asked by it then", by.N - q);
    // (signed in again, and the site says nothing after that one answer)
    who = null; await N.go("&home"); await seen(N, NAMES("Sign in"), 8000); await sleep(700);
    next.push({ tab: "N", who: "acct-2" }); who = "?"; const u = by.N;
    await N.go("&home"); const named = await seen(N, NAMES("Ben"), 5000); await sleep(1500);
    ok(named && !next.length && by.N === u + 1 && await N.ev(NAMES("Ben")), "signed in again, told once: named, and not asked again at once", { said, asked: by.N - u, side: await N.ev(`document.querySelector("#acctslot").innerText`) });
  }
  // (signed out with no computer paired: the notes are removed by the button, which asks first and says that they're only here;
  //  nothing is said where nothing is kept)
  who = "acct-1"; await N.go("&home"); await sleep(1500); await note();
  ok(await count(N) > 0, "(a note once more)", said);
  who = null; await N.go("&home");
  const told = await seen(N, TOLD, 8000); asks.length = 0;
  await N.ev(`(${NOTICE}?.querySelector(".so-remove")?.click(), true)`);
  let c2 = -1; for (let i = 0; i < 80 && (c2 = await count(N)); i++) await sleep(100);
  ok(told && asks.length === 1 && /^Remove your bookmarks, notes and board posts from this browser\? Some of them are only in this browser/.test(asks[0]) && c2 === 0 && await seen(N, `!${NOTICE}`, 3000), "Remove them from this browser: asks first, says that some are only here, and they are gone", { told, asks, c2 });
  who = "acct-1"; await N.go("&home"); await sleep(2500);
  const none = await count(N); who = null; await N.go("&home"); await seen(N, `!!document.querySelector(".sbacct-in")`, 8000); await sleep(2000);
  ok(none === 0 && !(await N.ev(`!!${NOTICE}`)), "signed out with nothing kept here: nothing is said", { none, text: await N.ev(`${NOTICE}?.innerText`) });
  // (Remember stays where it is as this browser's notes come: a click on it doesn't land beside it)
  who = "acct-1"; await N.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await N.go("&home"); await sleep(1500); await note(true, "Always run the integration tests before merging changes to the reporting module");
  await seen(N, `/^Kept for every agent/.test(document.querySelector("dialog.win .win-said")?.innerText ?? "")`);
  await note(false); const listed = await seen(N, `document.querySelector('${W("replaces new")}')?.options.length > 1`, 8000);
  const AT = `Math.round(document.querySelector('${W("keep new")}').getBoundingClientRect().y)`, y1 = await N.ev(AT);
  // (of this kind there's none to be put in the place of, as while they aren't read yet)
  await N.ev(`(() => { const e = document.querySelector('${W("kind new")}'); e.value = "fact"; e.dispatchEvent(new Event("change")); return true; })()`); await sleep(300);
  const y2 = await N.ev(AT), l2 = await N.ev(`document.querySelector('${W("replaces new")}')?.options.length`);
  ok(listed && y1 === y2 && l2 === 1, "Remember stays where it is, with notes that it could replace, a long one too, or none (they are read a moment after the window opens)", { listed, y1, y2, l2 });
  await N.send("Emulation.setDeviceMetricsOverride", { width: 320, height: 700, deviceScaleFactor: 1, mobile: false }); await sleep(300);
  const wide = await N.ev(`(() => { const s = document.querySelector('${W("replaces new")}'), d = s.closest("dialog"); return [d.scrollWidth - d.clientWidth, Math.ceil(s.getBoundingClientRect().right) - innerWidth, ...[...d.querySelectorAll("*")].filter((e) => e.contains(s)).map((e) => e.scrollWidth - e.clientWidth)]; })()`);
  ok(wide.every((x) => x <= 0), "…and on a phone it isn't wider than its window", wide);
  await N.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await N.ev(`(${MEM}.close(), sessionStorage.removeItem("sb-host-note-drafts-v1"), true)`);
  // (nobody's any more: the page isn't loaded again, opens the copy for whoever is here, and has nothing to ask the site)
  await N.go("&home"); await R.go("&home"); who = "acct-1"; await P.go("&home");
  ok(await pair(P), "(a computer paired)", said);
  who = null; await P.look(); await seen(P, HID, 8000); await sleep(1500); await seen(P, `${HID} && document.readyState === "complete"`, 6000);
  await P.ev(`(window.__same = true, document.querySelector("#signed-out .so-remove").click(), true)`); await seen(P, `!${NOTICE}`, 8000); await sleep(2500);
  const q0 = questions; await memory(P);
  const opens = await seen(P, `!!${MEM} && /No notes yet/.test(${MEM}.innerText)`, 5000); await sleep(4000);
  ok(opens && questions === q0 && await P.ev("window.__same === true"), "Remove these chats, signed out: Memory opens in that page, and the site isn't asked again and again", { asked: questions - q0, text: await P.ev(`${MEM}?.innerText.slice(-200)`) });
  // (the test's own way to an address: with a load of the page's own just asked for, which Chrome told of before)
  let late = "";
  for (const ms of [0, 5, 20, 50]) {
    const n = N.loads; N.leaves = null;
    await N.ev(`(setTimeout(() => location.reload(), 0), true)`);
    for (const t0 = Date.now(); N.leaves === null && N.loads === n && Date.now() - t0 < 5000; ) await sleep(1);
    await sleep(ms); await N.go(`&home&late=${ms}`);
    if (!(await N.ev(`location.search.endsWith("late=${ms}")`))) late += ` ${ms}`;
  }
  ok(!late, "(a page that loads itself again as the test sends it elsewhere: it gets there)", late);
  // (another account comes and goes in another tab, faster than a page asks: what this one has open is opened anew by itself)
  who = "acct-1"; await N.send("Page.bringToFront"); await N.go("&home"); await sleep(1500); await note(); await seen(N, `/^Kept for every agent/.test(document.querySelector("dialog.win .win-said")?.innerText ?? "")`); await shutMem(N);
  await R.go("&home"); await N.ev("(window.__same = true)");
  await R.ev(`(() => { const [n, who] = localStorage.getItem("sagebrush-signed-in-count").split(" "), at = Math.max(Number(n) + 1, Date.now()); localStorage.setItem("sagebrush-signed-in-count", at + " " + "b".repeat(64) + " " + n); localStorage.setItem("sagebrush-signed-in-count", (at + 1) + " " + who + " " + at); localStorage.setItem("sagebrush-signed-in", "b".repeat(64)); localStorage.setItem("sagebrush-signed-in", who); return true; })()`);
  await sleep(1500); await memory(N);
  ok(await seen(N, `!!${MEM} && /zebras at noon/.test(${MEM}.innerText)`, 8000) && await N.ev("window.__same === true"), "another account came and went in another tab: what this page has is opened anew by itself, with all of the first one's in it", said);
  ok(!N.errors.length, "(no page exceptions there)", N.errors.slice(0, 3));
  // ---- two tabs' copies of the notes and the board, on pages with nothing else on them (under another name of this site, so
  //      with a storage of their own): a tab hears of the other's change once it isn't certain who is signed in, or somebody
  //      else is, and before its page has noticed that and let its copy go. (What the first tab says is held back till then)
  {
    const far = `http://localhost:${site.port}/agents/build.json`, set = (o) => Object.entries(o).map(([k, v]) => v === null ? `localStorage.removeItem(${JSON.stringify(k)});` : `localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join(" ");
    const OPEN = `(async () => {
      const post = BroadcastChannel.prototype.postMessage, held = window.__held = []; window.__hold = false;
      BroadcastChannel.prototype.postMessage = function (m) { if (window.__hold && this.name === "sagebrush-global") held.push([this, m]); else post.call(this, m); };
      window.__free = () => { window.__hold = false; for (const [c, m] of held.splice(0)) post.call(c, m); };
      window.G = await (await import("/agents/global.js")).openGlobal(); window.__news = 0; G.copy.onChange(() => window.__news++); return true; })()`;
    const at = async () => { const T = await bare(); await T.send("Page.navigate", { url: far }); await seen(T, `location.href === ${JSON.stringify(far)} && document.readyState === "complete"`); return T; };
    const says = (T, text) => T.ev(`G.call("board.post", { title: ${JSON.stringify(text)}, text: ${JSON.stringify(text)} }).then((r) => !!r.result, () => false)`), TITLES = `(() => { try { return G.board.list().map((t) => t.title).sort().join(); } catch { return "shut"; } })()`, shows = (T) => T.ev(`[${TITLES}, window.__news].join("|")`);
    // (as a page writes who has signed in: `n`, the number of that change)
    const hash = (id) => createHash("sha256").update(`sagebrush-account\n${id}`).digest("hex"), isIn = (id, n) => ({ "sb-hosts-owner": id, "sagebrush-signed-in": hash(id), "sagebrush-signed-in-count": `${n} ${hash(id)} ${n - 1}` });
    const X = await at(), DOUBT = "sagebrush-signed-in-doubt"; await X.ev(`(() => { ${set(isIn("acct-1", 1))} return true; })()`);
    const Y = await at(); await X.ev(OPEN); await Y.ev(OPEN);
    await says(X, "Water"); const both = await seen(Y, `G.board.list().length === 1`, 5000); await sleep(300);
    await X.ev(`(window.__hold = true)`); const told = await says(X, "Pears"), was = await shows(Y), n = await count(Y);
    await X.ev(`(() => { ${set({ [DOUBT]: JSON.stringify({ id: "acct-2", asked: Date.now() }) })} window.__free(); return true; })()`); await sleep(1000);
    const then = await shows(Y), wrote = await says(Y, "Mine"), n2 = await count(Y);
    ok(both && told && /^Water\|/.test(was) && then === was.replace("Water", "shut") && !wrote && n2 === n, "it isn't certain who is signed in, and a tab hears of what another wrote just before: it takes nothing of it, shows nothing at all, and writes nothing", { both, told, was, then, wrote, n, n2 });
    await X.ev(`(() => { ${set({ [DOUBT]: null })} return true; })()`);
    ok(await seen(Y, `${TITLES} === "Pears,Water"`, 10_000) && await says(Y, "Mine"), "…it's the same one after all: that tab has it by itself", said);
    // (somebody else's by now: what a tab of theirs writes, and this tab hasn't heard of the change)
    const own = await shows(Y); await X.ev(`(() => { ${set(isIn("acct-2", 2))} return true; })()`);
    const Z = await at(); await Z.ev(OPEN); await says(Z, "Of Ben's"); await sleep(1000); const n3 = await count(Z), after = await shows(Y), wrote2 = await says(Y, "Of Ada's"), n4 = await count(Z);
    ok(n3 > n && /^Mine,Pears,Water\|/.test(own) && /^shut\|/.test(after) && !wrote2 && n4 === n3, "another account is signed in, and a tab still has the copy of the one before: it takes nothing of the new one's, shows nothing, and writes nothing to it", { own, after, wrote2, n3, n4 });
    // (the first one's again by then, and nothing said to the tab of either change)
    const V = await at(); await V.ev(OPEN); const n5 = await count(V), open = await shows(V);
    await X.ev(`(() => { ${set(isIn("acct-1", 3))} ${set(isIn("acct-2", 4))} return true; })()`);
    // (what a tab writes there reaches the others' processes a moment later: V is asked once it could know)
    const there = await seen(V, `localStorage.getItem("sagebrush-signed-in-count")?.startsWith("4 ")`, 5000);
    const back = await shows(V), wrote3 = await says(V, "After both"), n6 = await count(V);
    ok(there && n5 === n3 && /Of Ben's/.test(open) && /^shut\|/.test(back) && !wrote3 && n6 === n5, "another account was signed in for a moment, and the first one is again: what the tab has open is shut all the same, and writes nothing", { there, open, back, wrote3, n5, n6 });
    // (another one comes in just as it's opened for the first time: as it asks for the rows, as it lets go of the database)
    let i = 4, took = "";
    for (const [of, name] of [["IDBDatabase", "transaction"], ["IDBObjectStore", "getAll"], ["IDBDatabase", "close"]]) for (const then of [["acct-3"], ["acct-3", "acct-2"]]) {
      const W = await at(); await X.ev(`(() => { ${set(isIn("acct-2", ++i))} return true; })()`);
      const n = await count(W), to = then.map((id) => set(isIn(id, ++i))).join(" ");
      const how = await W.ev(`(async () => { const p = ${of}.prototype, was = p.${name}; let done = false; p.${name} = function (...a) { if (!done && (this.name === "sagebrush-global-v1" || this.transaction?.db?.name === "sagebrush-global-v1")) { done = true; ${to} } return was.apply(this, a); }; try { const G = await (await import("/agents/global.js")).openGlobal(); G.stop(); return "opened"; } catch { return done ? "" : "not asked"; } finally { p.${name} = was; } })()`);
      if (how || (await count(W)) !== n) took += ` ${name}, ${then}: ${how}`;
      await W.ev(`(location.href = "about:blank", true)`).catch(() => {});
    }
    ok(!took, "another account comes in, or comes and goes, as this browser's copy is opened: it isn't, and nothing is written", took);
    for (const T of [X, Y, Z, V]) await T.ev(`(G.stop(), true)`);
  }
  // ---- nobody is signed in, no computer is paired, and a chat is looked at: its line in the history is written by itself. The
  //      first account to sign in then has it, and is asked nothing; where another account was in here before, it's gone
  for (const before of [false, true]) {
    const F = await tab(`F${before}`), LINES = `(async () => { if (!(await indexedDB.databases()).some((d) => d.name === "sagebrush-global-v1")) return []; return await new Promise((r) => { const q = indexedDB.open("sagebrush-global-v1"); q.onsuccess = () => { const c = q.result.transaction("records").objectStore("records").getAll(); c.onsuccess = () => { q.result.close(); r(c.result.filter((x) => x.rec.kind === "seen").flatMap((x) => x.rec.data.items.map((y) => y.title))); }; }; }); })()`;
    const empty = async (turns) => { await F.send("Page.navigate", { url: `${origin}/serve-nothing` }); await sleep(500); await F.ev(`(async () => { const t = localStorage.getItem("sagebrush-signed-in-turns"); localStorage.clear(); sessionStorage.clear(); if (${turns} && t) localStorage.setItem("sagebrush-signed-in-turns", t); for (const d of await indexedDB.databases()) await new Promise((r, no) => { let held = ""; const q = indexedDB.deleteDatabase(d.name); q.onsuccess = q.onerror = r; q.onblocked = () => { held = ", another tab holds it"; }; setTimeout(() => no(new Error(d.name + " wasn't deleted in 15 s" + held)), 15_000); }); return true; })()`); };
    // (no other tab may hold a database: a deletion waits for it, and Chrome tells one that waits behind another nothing at all)
    for (const T of tabs) if (T !== F) await T.send("Page.navigate", { url: "about:blank" }).catch(() => {});
    if (before) { await empty(false); who = "acct-1"; await F.go("&home"); await seen(F, `!!localStorage.getItem("sb-hosts-owner")`); }
    await empty(before); who = null;
    await F.go("&new=1"); await seen(F, `/[?&]chat=[^&]/.test(location.search)`); await F.say("say hello"); await seen(F, `!!document.querySelector("#log .user")`);
    // (looked at for five seconds, and a minute later)
    let wrote = [];
    for (let i = 0; i < 6 && !wrote.length; i++) {
      await sleep(7000); await F.ev(`(() => { const f = Date.now; Date.now = () => f() + 61_000; return true; })()`);
      for (let j = 0; j < 15 && !(wrote = await F.ev(LINES)).length; j++) await sleep(200);
    }
    who = "acct-2"; await F.go("&home"); await seen(F, `localStorage.getItem("sb-hosts-owner") === "acct-2" && localStorage.getItem("sb-global-whose") === null`, 15_000); await sleep(1500);
    const asked = await F.ev(`!!document.querySelector("dialog.sb-whose") || localStorage.getItem("sb-global-whose") !== null`), has = await F.ev(LINES);
    await F.ev(`(document.querySelector("#side-marks").click(), true)`); await seen(F, `!!document.querySelector('#marks-page [data-tab="history"]')`); await F.ev(`(document.querySelector('#marks-page [data-tab="history"]').click(), true)`); await sleep(800);
    const lines = await F.ev(`document.querySelectorAll("#marks-page .k-e").length`);
    ok(wrote.length === 1 && !asked && has.length === (before ? 0 : 1) && lines === has.length && !F.errors.length, before ? "a chat looked at signed out, where another account was in before: whoever signs in is asked nothing, and its line is gone" : "a chat looked at signed out, then the first sign-in: nothing is asked, and its line is there", { wrote, asked, has, lines, errors: F.errors.slice(0, 2), said });
    await F.send("Page.navigate", { url: "about:blank" });
  }
  ok(!P.errors.length && !Q.errors.length && !R.errors.length, "no page exceptions", [...P.errors, ...Q.errors, ...R.errors].slice(0, 3));
} catch (e) { ok(false, `the test ran to its end: ${String(e?.stack ?? e).slice(0, 600)}`); }
finally { await B.close(); H.stop(); site.stop(true); dist.kill(); rmSync(home, { recursive: true, force: true }); }
await done();
