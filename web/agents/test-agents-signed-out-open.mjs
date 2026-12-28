// ci: web-hosts.1 order=53 runner=bun chrome
// What the person has open of a host as it isn't certain any more who is signed in, or nobody is (page/signed-out.ts), in
// headless Chrome on the built page, with a real host (host/src/main.ts, stand-ins for its agents) and this test's answer
// for who is signed in: the Usage window, a shell in the terminal panel, a file of the host in Home and a link to one of
// its chats' messages in a chat of this browser's own, its Trash and the question before a chat's agent starts afresh. Out of sight and let go of in both cases, also as the person asks
// for them then; not deleted; and there again, as they were, once it's the same account after all. Another account, said
// twice: deleted.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-signed-out-open.mjs
import "../own-home.mjs";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check } from "../../host/test/kit.mjs";
import { Place } from "../../host/src/files/place.ts";
import { startHost } from "../../host/src/main.ts";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const { ok, done } = check("agents-signed-out-open"), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// (what the site answers: `next` once each, then `who`; null nobody, "?" no answer)
let dist, who = "acct-1";
const next = [];
const says = (w) => w === null ? Response.json({ error: "sign in first" }, { status: 401 }) : w === "?" ? new Response("later", { status: 503 }) : Response.json({ account_id: w, name: "Ada", email: "ada@example.com", usage: 0, limits: null });
const port = await startServe(() => (dist = spawn("python3", [join(import.meta.dirname, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const site = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 60, fetch: async (r) => {
  const u = new URL(r.url);
  if (u.pathname === "/api/share/me") return says(next.length ? next.shift() : who);
  const a = await fetch(`http://127.0.0.1:${port}${u.pathname}${u.search}`), headers = new Headers(a.headers);
  for (const h of ["content-encoding", "content-length", "transfer-encoding"]) headers.delete(h);
  return new Response(a.body, { status: a.status, headers });
} });
const origin = `http://127.0.0.1:${site.port}`;
const home = mkdtempSync(join(tmpdir(), "sb-signed-out-")), STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
mkdirSync(join(home, "work"));
writeFileSync(join(home, "plan.txt"), "kept words\n"); writeFileSync(join(home, "second.txt"), "more of it\n");
Object.assign(process.env, { STUB_LOG: join(home, "stub.log"), SHELL: "/bin/sh", PS1: "$ " });
const H = startHost({ dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {}, port: 0 });

const B = await browser({ plain: true });
let said = "";
const seen = async (P, expr, ms = 10_000) => { try { await P.until(expr, ms); return true; } catch (e) { said = `${String(e?.message ?? e).slice(0, 200)} ${await P.ev(SHOWN).catch((x) => String(x))}`; return false; } };
// (what a person, or a screen reader, finds in the page: its text, and the labels and fields of what isn't hidden)
const SHOWN = `(document.body.innerText + " " + [...document.querySelectorAll("[title], [aria-label], textarea, input")].filter((e) => e.checkVisibility({ visibilityProperty: true })).map((e) => [e.title, e.getAttribute("aria-label"), e.value].join(" ")).join(" "))`;
const NAMES = String.raw`/lab box|first words|plan\.txt|kept words|here=42/`, NOTICE = `document.getElementById("signed-out")`;
const WIN = `document.querySelector("dialog.win[open]")`, TERM = `document.querySelector("#host-term:not([hidden])")`, PEEK = `document.querySelector("#msg-peek:not([hidden])")`;
const tab = async () => {
  const P = await B.tab();
  B.handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Page.javascriptDialogOpening") void P.send("Page.handleJavaScriptDialog", { accept: true }); });
  P.go = (q = "") => P.load(() => P.send("Page.navigate", { url: `${origin}/agents/?ui=next&speed=20${q}` }));
  P.look = async () => { await sleep(5100); await P.send("Page.bringToFront"); await P.ev(`(window.dispatchEvent(new Event("focus")), true)`); };
  P.key = async (key, modifiers = 0) => { for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: 13, modifiers, ...(type === "keyDown" && !modifiers ? { text: "\r" } : {}) }); };
  P.click = async (expr) => (await seen(P, `!!(${expr})`)) && P.ev(`((${expr}).click(), true)`);
  P.say = async (t) => { await seen(P, `!!document.querySelector("#editor textarea") || !!document.querySelector("#editor .mb-block")`); await P.ev(`(document.querySelector("#editor textarea") ?? document.querySelector("#editor .mb-block").click(), true)`); await seen(P, `!!document.querySelector("#editor textarea")`); await P.ev(`(document.querySelector("#editor textarea").focus(), true)`); await P.send("Input.insertText", { text: t }); await sleep(80); await P.key("Enter", 8); };
  return P;
};
/** What this browser keeps of the host, by where: read, never written. */
const kept = (P) => P.ev(`(async () => {
  const names = (await indexedDB.databases()).map((d) => d.name), file = names.includes("sagebrush-place-files-v1") && await new Promise((r) => { const q = indexedDB.open("sagebrush-place-files-v1"); q.onupgradeneeded = () => q.transaction.abort(); /* (deleted since it was listed: not made anew by this) */ q.onerror = () => r(false); q.onsuccess = () => { const db = q.result, s = db.objectStoreNames[0], c = db.transaction(s).objectStore(s).count(); c.onsuccess = () => { db.close(); r(c.result > 0); }; }; });
  const all = JSON.stringify({ ...localStorage });
  return { hosts: JSON.parse(localStorage.getItem("sb-hosts-v1") ?? "[]").length, chats: names.some((n) => /host-chats/.test(n)), key: names.some((n) => /host-device/.test(n)), file, list: /first words/.test(localStorage.getItem("sb-host-chat-lists-v1") ?? ""), names: /lab box|first words|plan\\.txt/.test(all) };
})()`);
const all = (k) => k.hosts === 1 && k.chats && k.key && k.file === true && k.list;
const LOG = `document.querySelector("#log").innerText`, SIDE = `document.querySelector("#threads").innerText`;
const ON = `!${NOTICE} && !!document.querySelector("#threads .thost .conn.on")`;
const SHELL = `/here=42/.test(${TERM}?.innerText ?? "")`, FILE = `/kept words/.test([...document.querySelectorAll("#artifacts .pane-host:not([hidden])")].map((e) => e.innerText + [...e.querySelectorAll("textarea")].map((t) => t.value).join()).join())`;
try {
  // ---- a chat of the host's and one of this browser's own, which has a link to it
  const L = await tab();
  await L.go(); await L.ev(`(localStorage.setItem("sb-ui", "next"), true)`);
  await L.go("&chat"); await L.say("a question of mine");
  ok(await seen(L, `document.querySelectorAll("#log .turn").length === 1`, 20_000), "(a chat of this browser's own)", said);
  await L.ev(`(window.__same = true)`);
  const P = await tab();
  await P.go(`&n=1#${H.transport.pairing().query}`);
  await P.click(`document.querySelector("dialog[open] .sb-yes")`);
  await seen(P, `/lab box/.test(${SIDE}) && ${ON}`, 15_000);
  await seen(P, `/on lab box/.test(document.querySelector("#who").innerText)`);
  await P.say("first words");
  ok(await seen(P, `document.querySelectorAll("#log .turn").length === 1 && /first words/.test(${LOG}) && /first words/.test(${SIDE})`, 20_000), "(a host paired, a chat there, answered)", said);
  await P.ev(`(navigator.clipboard.writeText = async (t) => { window.__copied = t; }, navigator.clipboard.write = async (l) => { window.__copied = await (await l[0].getType("text/plain")).text(); }, true)`);
  await P.click(`document.querySelector("#log .user .link-msg")`);
  await seen(P, `!!window.__copied`);
  const at = new URL(await P.ev("window.__copied")).searchParams, address = `message:${at.get("chat")}/${at.get("msg")}`;
  await L.send("Page.bringToFront");
  await L.say(`see [that one](${address})`);
  const LINK = `document.querySelector('#log .msg-link[data-message="${address}"]')`;
  // (pointed at as its tab is brought to the front, it may not be told: moved to again, as a person does)
  const over = async () => { await L.ev(`(document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })), ${LINK}?.blur(), ${LINK}?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" })), true)`); return seen(L, `!!${PEEK}`, 2500); };
  const point = async () => { await L.send("Page.bringToFront"); for (let i = 0; i < 4; i++) if (await over()) return true; return false; };
  ok(await seen(L, `!!${LINK}`, 20_000) && await point() && await seen(L, `/first words/.test(${PEEK}?.innerText ?? "")`, 5000), "(a link to its message in a chat of this browser's own: pointed at, it says the message)", said);

  // ---- a shell in the panel, a file, the Usage window over them
  await P.send("Page.bringToFront");
  await P.click(`document.querySelector(".ht-open:not([hidden])")`);
  await seen(P, `/\\$ *$/m.test(${TERM}?.innerText ?? "")`, 20_000);
  await P.send("Input.insertText", { text: "echo here=$((6*7))" }); await P.key("Enter");
  ok(await seen(P, SHELL), "(a shell of the host's in the terminal panel)", said);
  const ROW = `[...document.querySelectorAll("#side-files-body .ft-row")].find((r) => r.dataset.place?.startsWith("machine:") && r.querySelector(".ft-name")?.textContent === "plan.txt")`;
  await P.click(ROW);
  ok(await seen(P, FILE), "(a file of it open)", said);
  // (…and with no chat, in Home, in a tab of its own)
  const F = await tab();
  await F.go("&home"); await F.click(ROW);
  ok(await seen(F, FILE), "(…and in Home, in another tab)", said);
  await P.send("Page.bringToFront");
  const usage = async (P) => { await P.ev(`(document.querySelector("#usage-btn").click(), true)`); return seen(P, `!!${WIN}`, 5000); };
  await seen(P, `!document.querySelector("#usage-btn").hidden`);
  ok(await usage(P) && await seen(P, `/lab box/.test(${WIN}?.innerText ?? "")`), "(the Usage window names it)", said);
  await sleep(1500); // (what is kept of all that is written a moment later)
  ok(all(await kept(P)), "(this browser keeps its chat, its key and the file)", await kept(P));

  ok(await F.ev(`/plan\\.txt/.test(localStorage.getItem("sb-home-tabs-v1") ?? "")`), "(this browser remembers that it's open in Home)", await F.ev(`localStorage.getItem("sb-home-tabs-v1")`));
  // (what's open over the page and no dialog of the browser's: the Trash of the host's files, and the question before Clear)
  writeFileSync(join(home, "old plan.txt"), "kept words\n");
  await new Place({ home, dir: join(home, ".sagebrush-host") }).trash(join(home, "old plan.txt"));
  const TRASH = `document.querySelector(".ft-trash")`, CLEAR = `document.querySelector(".cl-dlg")`, PINS = `localStorage.getItem("sb-host-chat-pins-v1")`;
  const MORE = `document.querySelector('#threads .thread[data-thread="${at.get("chat")}"]')?.closest(".trow").querySelector(".thread-more")`;
  const menu = async (label) => { await P.ev(`(${MORE}?.click(), true)`); return P.click(`[...document.querySelectorAll(".tmenu button")].find((b) => b.textContent === ${JSON.stringify(label)})`); };
  const both = async () => {
    await P.click(`[...document.querySelectorAll("#side-files-body .ft-trashrow")].find((r) => r.dataset.place?.startsWith("machine:"))`);
    const trash = await seen(P, `/lab box[^]*old plan\\.txt/.test(${TRASH}?.innerText ?? "")`);
    await menu("Clear context…");
    return trash && await seen(P, `/Start this agent fresh/.test(${CLEAR}?.innerText ?? "")`);
  };
  for (const state of ["asked", "out"]) {
    const it = state === "asked" ? "it isn't certain who is signed in" : "nobody is signed in";
    // (a page that would lose something stays: else it's loaded again once nobody is signed in)
    await P.ev(`(window.__same = true, window.onbeforeunload ??= (e) => { e.preventDefault(); e.returnValue = ""; }, true)`);
    if (!(await P.ev(`!!${WIN}`))) await usage(P);
    ok(await both(), "(the Trash of its files open, and the question before Clear)", said);
    await P.ev(`(${MORE}?.click(), window.__pin = [...document.querySelectorAll(".tmenu button")].find((b) => /^(Unp|P)in$/.test(b.textContent)), true)`);
    const pins = await P.ev(PINS);
    if (state === "asked") { next.push("acct-2"); who = "?"; } else who = null;
    await point();
    await P.look();
    const out = `!!${NOTICE} && !${NAMES}.test(${SHOWN})`;
    ok(await seen(P, out, 8000) && await P.ev(`!${WIN} && !${TERM} && window.__same`), `${it}: the Usage window, the shell and the file are out of sight, with no load of the page`, [said, (await P.ev(`${SHOWN}.match(/.{0,60}(lab box|first words|plan\\.txt|kept words|here=42).{0,60}/gs)`))]);
    ok(await P.ev(`!${TRASH} && !${CLEAR} && !document.querySelector(".tmenu")`), "…so are the Trash, the question before Clear and the chat's menu", await P.ev(`[${TRASH}?.innerText, ${CLEAR}?.innerText]`));
    ok(await P.ev(`(window.__pin.click(), true)`) && (await P.ev(PINS)) === pins, "…Pin in that menu, pressed as it goes, changes nothing", [pins, await P.ev(PINS)]);
    for (let i = 0; i < 50 && H.transport.connections(); i++) await sleep(100); // (the other tab hears it from this one)
    ok(H.transport.connections() === 0 && all(await kept(P)), "…its connections are closed, and nothing is deleted", [H.transport.connections(), await kept(P)]);
    ok(await usage(P) && (await sleep(800), await P.ev(out)), "…Usage opened then has nothing of the host", await P.ev(`${WIN}?.innerText`));
    await P.click(`${WIN}.querySelector('[data-key="close"]')`);
    await F.send("Page.bringToFront"); // (a tab nobody sees isn't drawn anew until it's shown)
    ok(await seen(F, out, 5000), "…nor does Home, in its tab, name the file", [said, await F.ev(`${SHOWN}.match(/.{0,60}(lab box|first words|plan\\.txt|kept words).{0,60}/gs)`)]);
    // (a tab opened then, Home as it was left, with that file: from its start on)
    const G = await tab();
    await G.send("Page.addScriptToEvaluateOnNewDocument", { source: `{ const get = IDBObjectStore.prototype.get; window.__read = []; IDBObjectStore.prototype.get = function (k) { if (this.transaction.db.name === "sagebrush-place-files-v1") window.__read.push(String(k)); return get.call(this, k); }; }` });
    await G.go("&home");
    await seen(G, `!!${NOTICE}`); await sleep(1500);
    const its = await G.ev(`({ shown: ${SHOWN}.match(${NAMES})?.[0] ?? null, text: /kept words/.test(document.documentElement.textContent + [...document.querySelectorAll("textarea")].map((t) => t.value).join()), read: window.__read, notice: !!${NOTICE} })`);
    ok(its.notice && !its.shown && !its.text && !its.read.length && all(await kept(G)), "…nor does a tab opened then with that file: nothing of it is shown, or read from what this browser keeps", its);
    await L.send("Page.bringToFront");
    ok(await seen(L, `!!${NOTICE} && !/lab box|first words/.test(${SHOWN})`, 5000), "…nor does what the link says stay, in the other tab", said);
    await over(); await over();
    ok(await L.ev(`!/lab box|first words/.test(${SHOWN})`), "…nor is it said when it's pointed at then", await L.ev(`${PEEK}?.innerText`));
    // (nothing is said at the page's foot in the two seconds after its chats went: pressed again then. Once nobody is
    //  signed in the chat with the link is shut too, for it's the account's: chats-shut.ts)
    if (state === "asked") {
      let hid = false;
      for (let i = 0; i < 4 && !hid; i++) { await L.ev(`(${LINK}.click(), true)`); hid = await seen(L, `/hidden here until its account is signed in/.test(document.querySelector("#toast:not([hidden])")?.innerText ?? "")`, 1500); }
      ok(hid, "…pressed: it says that the chat is hidden", said);
    } else ok(await seen(L, `!${LINK}?.checkVisibility({ visibilityProperty: true }) && !/a question of mine/.test(document.querySelector("#log").innerText)`, 5000), "…the chat with that link is shut, so there's nothing to press", said);

    who = "acct-1";
    await P.look();
    ok(await seen(P, `${ON} && ${SHELL} && ${FILE} && window.__same === true`, 30_000), "the same account after all: the shell is in the panel as it was, and the file is open, with no load of the page", said);
    ok(await usage(P) && await seen(P, `/lab box/.test(${WIN}?.innerText ?? "")`), "…Usage names the host", said);
    await menu("Clear context…");
    ok(await seen(P, `!!${CLEAR}`, 5000), "…Clear asks again", said);
    await P.click(`[...${CLEAR}.querySelectorAll("button")].find((b) => b.textContent === "Cancel")`);
    await F.look();
    ok(await seen(F, `${ON} && ${FILE}`, 20_000), "…it's open in Home", said);
    await G.look();
    ok(await seen(G, `${ON} && ${FILE}`, 20_000), "…and in the tab opened meanwhile", said);
    ok(!G.errors.length, "…with no page errors there", G.errors); await G.send("Page.close").catch(() => {});
    await L.look();
    ok(await seen(L, ON, 20_000) && await point() && await seen(L, `/first words/.test(${PEEK}?.innerText ?? "")`, 5000), "…and the link says its message", said);
    ok(H.terms.list({ key: "" }).length === 1 && all(await kept(P)), "…the same shell, and no other", [H.terms.list({ key: "" }).length, await kept(P)]);
    await L.ev(`(document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })), true)`);
  }

  // ---- nothing here would be lost by a load: once nobody is signed in the page loads again, and once more for the account
  if (await P.ev(`!!${WIN}`)) await P.click(`${WIN}.querySelector('[data-key="close"]')`);
  // (two files open, the first of them in front)
  for (const x of [ROW, ROW.replace('"plan.txt"', '"second.txt"')]) { await P.click(x); await sleep(300); await P.ev(`(${x}.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })), true)`); await sleep(500); }
  const TAB = (name) => `[...document.querySelectorAll("#artifacts .tab-wrap [data-tab]")].find((t) => t.textContent.includes("${name}"))`;
  await seen(P, `!!${TAB("second.txt")} && !${FILE}`);
  await P.click(TAB("plan.txt"));
  const FRONT = `JSON.stringify([...document.querySelectorAll("#artifacts .tab-wrap")].map((t) => [t.textContent.trim(), t.className, t.querySelector("[data-tab]")?.className]))`;
  ok(await seen(P, `!!${TAB("second.txt")} && ${FILE} && ${SHELL}`), "(two files open and the shell, the first file in front)", said);
  await sleep(1500);
  const front = await P.ev(FRONT);
  // (…and the same beside the chat of this browser's own)
  await L.send("Page.bringToFront");
  for (const x of [ROW, ROW.replace('"plan.txt"', '"second.txt"')]) { await L.click(x); await sleep(300); await L.ev(`(${x}.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })), true)`); await sleep(500); }
  await L.click(TAB("plan.txt"));
  ok(await seen(L, `!!${TAB("second.txt")} && ${FILE}`), "(…and beside this browser's own chat, in the other tab)", said);
  const beside = await L.ev(FRONT);
  await P.send("Page.bringToFront");
  await P.ev(`(window.onbeforeunload = null, window.__same = true, true)`);
  who = null;
  await P.look();
  ok(await seen(P, `!window.__same && !!${NOTICE} && !${NAMES}.test(${SHOWN})`, 20_000), "signed out with nothing unsaved: the page loads again, and nothing of the host is in it", said);
  ok(all(await kept(P)), "…and nothing is deleted", await kept(P));
  await P.ev(`(window.__out = true)`);
  who = "acct-1";
  await P.look();
  ok(await seen(P, `!window.__out && ${ON} && /first words/.test(${LOG})`, 30_000), "the same account again: the page loads with its chats, the same one in front", said);
  ok(await seen(P, SHELL, 15_000), "…the shell is in the panel as it was", said);
  ok(await seen(P, FILE, 15_000), "…the file is open", said);
  ok(await P.ev(FRONT) === front, "…both files' tabs are there, the same one in front", [front, await P.ev(FRONT)]);
  ok(H.terms.list({ key: "" }).length === 1, "…the same shell, and no other", H.terms.list({ key: "" }).length);
  await F.look();
  ok(await seen(F, `${ON} && ${FILE}`, 30_000), "…the file is open in Home, in its tab", said);
  await L.look();
  ok(await seen(L, `!!${LINK}?.checkVisibility({ visibilityProperty: true }) && /a question of mine/.test(${LOG})`, 30_000), "…and the other tab has its own chat again, with the link", said);
  ok(await seen(L, FILE, 15_000) && await L.ev(FRONT) === beside, "…both files beside it, the same one in front", [beside, await L.ev(FRONT)]);
  ok(!/this link names/.test(await P.ev(`document.querySelector("#toast").textContent`) + await L.ev(`document.querySelector("#toast").textContent`)), "…with no word that a chat was deleted");

  // ---- another account, and asked again it says so too
  who = "acct-2";
  await P.look();
  ok(await seen(P, `!${NAMES}.test(${SHOWN})`, 8000) && await P.ev(`!${TERM} && !${WIN}`), "another account, said twice: nothing of the host is in the page", said);
  let k; for (let i = 0; i < 50 && ((k = await kept(P)).hosts || k.chats || k.file || k.names); i++) await sleep(100);
  ok(!k.hosts && !k.chats && !k.file && !k.names && H.transport.connections() === 0 && await P.ev(`!/plan\\.txt|machine:|"up"/.test(JSON.stringify({ ...sessionStorage }))`), "…its chat, its file and what was open of it are deleted", [k, await P.ev(`JSON.stringify({ ...sessionStorage }).slice(0, 600)`)]);
  await L.look();
  ok(await seen(L, `!/plan\\.txt/.test(JSON.stringify({ ...sessionStorage }))`, 8000), "…nor does the other tab keep which file was open", await L.ev(`JSON.stringify({ ...sessionStorage }).slice(0, 600)`));
  ok(!P.errors.length && !L.errors.length && !F.errors.length, "no page errors", [P.errors, L.errors, F.errors]);
} catch (e) { ok(false, `the test ran to its end: ${e?.stack ?? e}`); }
finally { await B.close(); H.stop(); site.stop(true); dist?.kill("SIGKILL"); rmSync(home, { recursive: true, force: true }); }
await done();
