// ci: web-artifacts-hosts.1 order=8 runner=bun chrome
// This browser's own chats are each account's own (workspace/agent-chat/chat-space.ts, page/chats-shut.ts), in headless Chrome
// on the built page with this test's answer for who is signed in: at a sign-out, in this tab or another, they are nowhere in
// any page, a running turn is stopped and what came of it kept, a draft waits with its chat; another account finds none of
// them, and the same one has all of it back, once. What an older page writes meanwhile isn't given to anybody by itself. With
// a full storage nothing typed is lost, and no answer from the site shuts nothing. Chats from before each account had its own
// are given to nobody by themselves: the person is asked. Those made signed out are the first account's with its first sign-in
// here, and it's said, with Undo.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-chats-shut.mjs
import "../own-home.mjs";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { check } from "../../host/test/kit.mjs";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const { ok, done } = check("agents-chats-shut"), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let dist, who = null, held = null, out = null;
const port = await startServe(() => (dist = spawn("python3", [join(import.meta.dirname, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const serve = () => Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 60, fetch: async (r) => {
  const u = new URL(r.url);
  if (u.pathname === "/api/share/me") await held;
  if (u.pathname === "/auth/logout") { out.asked = true; const ok = await out.answer; out.answered = !r.signal.aborted; if (ok) who = null; return Response.json({}, { status: ok ? 200 : 503 }); }
  if (u.pathname === "/api/share/me") return who === null ? Response.json({ error: "sign in first" }, { status: 401 }) : who === "?" ? new Response("later", { status: 503 }) : Response.json({ account_id: who, email: `${who}@example.org`, name: who, delete_account: true });
  if (u.pathname === "/api/share/delete-account") { who = null; return Response.json({ ok: true, request_id: "r-1" }); }
  const a = await fetch(`http://127.0.0.1:${port}${u.pathname}${u.search}`), headers = new Headers(a.headers);
  for (const h of ["content-encoding", "content-length", "transfer-encoding"]) headers.delete(h);
  return new Response(a.body, { status: a.status, headers });
} }), site = serve(), site2 = serve();
let origin = `http://127.0.0.1:${site.port}`; const B = await browser({ plain: true });
// (all a person, or a screen reader, could find in the page)
const ALL = `(document.title + document.body.innerText + [...document.querySelectorAll("[title], [aria-label], textarea, input")].map((e) => e.title + e.getAttribute("aria-label") + (e.value ?? "")).join(" "))`;
const LIST = `(document.querySelector("#threads")?.innerText ?? "")`, MORE = `(document.querySelector("#chats-more")?.innerText ?? "")`, BOX = `(document.querySelector("#editor textarea") ?? document.querySelector("#editor [contenteditable=true]"))`;
const has = (s) => `${ALL}.includes(${JSON.stringify(s)})`;
const seen = async (P, expr, ms = 15_000) => { try { await P.until(expr, ms); return true; } catch { return false; } };
const tab = async () => {
  const P = await B.tab();
  B.handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Page.javascriptDialogOpening") void P.send("Page.handleJavaScriptDialog", { accept: true }); });
  P.go = async (speed = 20) => { await P.load(() => P.open(`${origin}/agents/?ui=next&chat&speed=${speed}`)); await P.until(`!!document.querySelector("#editor .mb")`, 30_000); };
  // (the page says who is in once it has read it, and is loaded again if that is somebody else)
  P.is = async (id, speed) => { who = id; await P.go(speed); await P.until(`document.readyState === "complete" && !!document.querySelector("#editor .mb") && !document.body.classList.contains("chats-shut") && ${id ? `document.querySelector("#acctslot")?.innerText.includes(${JSON.stringify(id)})` : `localStorage.getItem("sagebrush-signed-in") === "" && !!document.querySelector("#acctslot")?.innerText.trim()`}`, 30_000); await sleep(600); };
  P.type = async (text) => {
    if (!(await P.ev(`!!${BOX}`))) { const [x, y] = await P.ev(`(() => { const r = document.querySelector("#editor .mb-block").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`); for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }); }
    await P.until(`!!${BOX}`); await P.ev(`(${BOX}.focus(), true)`); await P.send("Input.insertText", { text });
  };
  P.say = async (text) => { await P.type(text); for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", modifiers: 8, windowsVirtualKeyCode: 13 }); await P.until(`document.querySelector("#log").innerText.includes(${JSON.stringify(text)})`); };
  P.begun = () => P.ev(`Number(sessionStorage.getItem('loads'))`);
  P.anew = async () => { await P.ev(`(document.querySelector("#new").click(), true)`); await P.until(`!document.querySelector("#log .user")`); };
  P.open1 = (title) => P.ev(`([...document.querySelectorAll("#threads .thread")].find((t) => t.innerText.includes(${JSON.stringify(title)}))?.click(), true)`);
  return P;
};
/** Every store's chats, as they are kept: by its name, their words, how their turns ended, and how often each is there. */
const kept = (P) => P.ev(`(async () => { const out = {}; for (const { name } of await indexedDB.databases()) if (name.startsWith("sagebrush-agents-chats")) { const d = await new Promise((r) => { const q = indexedDB.open(name); q.onsuccess = () => r(q.result); }); out[name.slice(22)] = await new Promise((r) => { const q = d.transaction("threads").objectStore("threads").getAll(); q.onsuccess = () => r(q.result.filter((x) => x.json).map((x) => { const t = JSON.parse(x.json); return [t.entries.filter((e) => e.kind === "user").map((e) => e.text).join("|"), t.entries.filter((e) => e.kind === "turn").map((e) => e.outcome ?? "runs").join("|"), t.entries.filter((e) => e.kind === "turn").some((e) => JSON.stringify(e.parts).length > 20)]; })); }); d.close(); } return out; })()`);
const store = async (P, re) => Object.entries(await kept(P)).filter(([, l]) => l.some(([w]) => re.test(w))).map(([n, l]) => [n, l.filter(([w]) => re.test(w)).length]);

try {
  const P = await tab();
  await P.is(null); await P.say("alpha owl"); await sleep(1500); await P.go();
  ok(await seen(P, `${LIST}.includes("alpha owl")`), "signed out, and nobody ever in: a chat is there after a reload, as ever", await P.ev(LIST));
  // (by a press on Sign in: the site's own page would come back here)
  await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `sessionStorage.setItem("loads", Number(sessionStorage.getItem("loads")) + 1)` });
  await P.ev(`(() => { addEventListener("click", (e) => e.preventDefault(), { once: true }); document.querySelector("a[href^='/auth/login']").click(); sessionStorage.setItem("loads", 0); return true; })()`);
  await P.is("acct-1");
  ok((await P.begun()) === 1, "back from a sign-in begun here, the page loads once", await P.begun());
  ok(!(await P.ev(has("alpha owl"))) && /Chats you made signed out are shown when you're signed out/.test(await P.ev(MORE)), "signed in: what was made signed out isn't among the account's, and the list says where it is", [await P.ev(LIST), await P.ev(MORE)]);

  await P.say("bravo heron"); await sleep(1500); await P.anew(); await P.say("charlie crane"); await sleep(1500); await P.type("a draft about cranes"); await sleep(600);
  // (a chat with something of its own open beside it)
  await P.anew(); await P.say("plot a Fourier series"); const drawn = await seen(P, `!!document.querySelector("#artifacts [data-tab]") && ${has("plot_fourier.py")}`, 20_000); await sleep(1500);
  const Q = await tab(); await Q.is("acct-1", 1);
  ok(await Q.ev(`${LIST}.includes("bravo heron") && ${LIST}.includes("charlie crane")`), "the account's chats are in its other tab too", await Q.ev(LIST));
  await Q.anew(); await Q.say("delta slow turn"); await seen(Q, `document.querySelectorAll("#log .turn, #log .agent, #log .assistant").length > 0 || document.querySelector("#log").innerText.length > 60`); await sleep(1200);
  const ran = (await kept(P)), page = await Q.ev("performance.timeOrigin");
  // ---- signed out in the first tab, while a turn runs in the second
  await P.is(null);
  const again = await seen(Q, `performance.timeOrigin !== ${page} && !!document.querySelector("#editor .mb")`), words = ["bravo heron", "charlie crane", "a draft about cranes", "delta slow turn", "plot_fourier.py"], left = [];
  await sleep(800);
  for (const [n, X] of [["first", P], ["second", Q]]) for (const w of words) if (await X.ev(has(w))) left.push([n, w]);
  ok(drawn && again && !left.length, "signed out in one tab: the account's chats, titles, draft and what was open beside a chat are nowhere in either", [drawn, again, left]);
  ok(/Sign in to see your chats\. Nothing of them is lost/.test(await P.ev(MORE)) && await P.ev(`${LIST}.includes("alpha owl")`), "…the list says so, and has the chats made signed out", [await P.ev(MORE), await P.ev(LIST)]);
  const after = Object.values(await kept(P)).flat().find(([w]) => w === "delta slow turn");
  ok(after && after[1] === "interrupted" && after[2], "…the turn that ran is stopped, and what came of it is kept in its own store", [after, ran]);
  ok(!(await P.ev(`Object.keys(localStorage).filter((k) => /^sb-first-paint-v1(@out)?$/.test(k)).some((k) => /heron|crane|delta/.test(localStorage.getItem(k)))`)), "…and is in no record that a page draws from at once");

  await P.is("acct-2");
  const left2 = []; for (const w of [...words, "alpha owl"]) if (await P.ev(has(w))) left2.push(w);
  ok(!left2.length && !/Sign in to see/.test(await P.ev(MORE)), "another account finds none of them", [left2, await P.ev(MORE)]);
  await P.say("echo finch"); await sleep(1500);
  await P.is("acct-1");
  ok(await seen(P, `["bravo heron", "charlie crane", "delta slow turn"].every((w) => ${LIST}.includes(w))`) && !(await P.ev(has("echo finch"))), "the same account in again: all of its chats, none of the other's", await P.ev(LIST));
  await P.open1("Fourier");
  ok(await seen(P, `!!document.querySelector("#artifacts [data-tab]") && ${has("plot_fourier.py")}`), "…the file beside its chat too", await P.ev(`document.querySelector("#artifacts")?.innerText.slice(0, 200)`));
  await P.open1("charlie crane");
  ok(await seen(P, `document.querySelector("#editor").innerText.includes("a draft about cranes") || ${BOX}?.value?.includes("a draft about cranes")`), "…with what was typed and not sent", await P.ev(`document.querySelector("#editor").innerText`));
  ok((await Promise.all([/alpha/, /bravo/, /charlie/, /delta/, /echo/].map((r) => store(P, r)))).every((l) => l.length === 1 && l[0][1] === 1), "…each chat in one store, once", await kept(P));

  // ---- the site doesn't answer
  who = "?"; await P.go(); await sleep(2500);
  ok(await P.ev(`${LIST}.includes("bravo heron") && !document.body.classList.contains("chats-shut")`), "no answer from the site: the chats stay", await P.ev(LIST));

  // ---- a page from before this one, still open, writes in the first store whoever is in
  await P.is(null);
  await P.ev(`new Promise((r) => { const q = indexedDB.open("sagebrush-agents-chats"); q.onsuccess = () => { const d = q.result, t = d.transaction("threads", "readwrite"); t.objectStore("threads").put({ id: "oldtab1", rev: 1, at: Date.now(), json: JSON.stringify({ id: "oldtab1", title: "foxtrot kite", named: true, entries: [{ kind: "user", id: "u1", text: "foxtrot kite", mode: "sent" }], artifacts: [], applied_seq: 0 }) }); t.oncomplete = () => { d.close(); r(true); }; }; })`);
  await P.go(); await sleep(800);
  ok(!(await P.ev(has("foxtrot kite"))) && /1 chat was written in a tab with an older version/.test(await P.ev(MORE)), "a chat an older page wrote since isn't given to anybody by itself: said", [await P.ev(MORE), await P.ev(LIST)]);
  await P.send("Page.bringToFront"); await P.ev(`([...document.querySelectorAll("#chats-more button")][0].click(), true)`); const shown = await seen(P, `${LIST}.includes("foxtrot kite")`); await P.go();
  ok(shown && await seen(P, `${LIST}.includes("foxtrot kite")`) && !/older version/.test(await P.ev(MORE)), "…Show them: there, and after a reload", [shown, await P.ev(MORE)]);

  // ---- the session ends as somebody types, and the storage is full
  await P.is("acct-1"); await P.open1("bravo heron"); await P.until(`document.querySelector("#log").innerText.includes("bravo heron")`);
  await P.ev(`(() => { for (let n = 1 << 20; n >= 1; n >>= 1) for (let i = 0; i < 12; i++) try { localStorage.setItem("fill" + n + "-" + i, "x".repeat(n)); } catch { break; } return true; })()`);
  await P.type("golf words that have no room " + "tee ".repeat(300)); await sleep(800); const page1 = await P.ev("performance.timeOrigin");
  await Q.is(null);
  const shut = await seen(P, `!!document.querySelector("#chats-shut")`), hides = await P.ev(`getComputedStyle(document.querySelector("#log")).visibility + getComputedStyle(document.querySelector("#editor")).visibility + getComputedStyle(document.querySelector("#threads")).visibility + document.title`);
  ok(shut && /^hiddenhiddenhidden/.test(hides) && !/heron/.test(hides) && (await P.ev("performance.timeOrigin")) === page1, "a draft the full storage refused: the page stays, its chats out of sight, and says why", [shut, hides, await P.ev(`document.querySelector("#chats-shut")?.innerText`)]);
  await P.ev(`(Object.keys(localStorage).filter((k) => k.startsWith("fill")).forEach((k) => localStorage.removeItem(k)), true)`);
  await Q.is("acct-1");
  ok(await seen(P, `!document.querySelector("#chats-shut") && !document.body.classList.contains("chats-shut")`) && await P.ev(`(document.querySelector("#editor").innerText + (${BOX}?.value ?? "")).includes("golf words that have no room")`) && (await P.ev("performance.timeOrigin")) === page1, "…the same account in again in another tab: the words are there still", await P.ev(`document.querySelector("#editor").innerText`));

  // ---- a browser of its own (another address): first who is in isn't known, then its chats are from before
  origin = `http://localhost:${site.port}`; who = "acct-1"; let answer; held = new Promise((r) => (answer = r));
  await P.go(); await P.type("hotel words typed early"); await sleep(500); const early = await P.ev("performance.timeOrigin"); answer(); held = null;
  ok(await seen(P, `performance.timeOrigin !== ${early} && !!document.querySelector("#editor .mb") && (document.querySelector("#editor").innerText + (${BOX}?.value ?? "")).includes("hotel words typed early")`), "typed before it was known who is in: the page loads again for the account, with the words in a new chat", await P.ev(`document.querySelector("#editor").innerText`));
  await P.is("acct-1"); await P.anew(); await P.say("india mine"); await sleep(1500); await P.anew(); await P.say("juliet mine"); await P.type("a draft for juliet"); await sleep(1500);
  await P.ev(`new Promise((r) => { const one = (id, text, at) => ({ id, rev: 1, at, json: JSON.stringify({ id, title: text, named: true, entries: [{ kind: "user", id: "u" + id, text, mode: "sent" }], artifacts: [], applied_seq: 0 }) }), l = [one("old1", "kilo before", Date.UTC(2026, 2, 3, 12)), one("old2", "lima before", Date.UTC(2026, 4, 9, 12)), one("old3", "metro before", Date.UTC(2026, 3, 1, 12)), ...["old4", "old5"].map((id) => ({ id, rev: 1, at: Date.UTC(2026, 3, 2, 12), json: JSON.stringify({ id, title: "New chat", entries: [], artifacts: [], applied_seq: 0 }) }))]; /* old4: something typed in it, and never sent; old5: nothing */ localStorage.setItem("sagebrush-agents-drafts-v1", JSON.stringify({ ...JSON.parse(localStorage.getItem("sagebrush-agents-drafts-v1") ?? "{}"), old4: "sierra typed before" }));
    localStorage.removeItem("sagebrush-agents-chats-of"); localStorage.setItem("sagebrush-agents-index-v1", JSON.stringify({ threads: l.map((x) => ({ id: x.id, title: JSON.parse(x.json).title })) }));
    const q = indexedDB.open("sagebrush-agents-chats", 1); q.onupgradeneeded = () => { q.result.createObjectStore("threads", { keyPath: "id" }); q.result.createObjectStore("meta", { keyPath: "key" }); };
    q.onsuccess = () => { const d = q.result, t = d.transaction("threads", "readwrite"); t.objectStore("threads").put(l[0]); t.objectStore("threads").put(l[3]); t.objectStore("threads").put(l[4]); localStorage.setItem("sagebrush-agents-thread-v1:old2", JSON.stringify(l[1])); /* one kept as where the database would not open, one in the journal of a tab closed before it was written */ localStorage.setItem("sagebrush-agents-pending-v1:before", JSON.stringify({ at: l[2].at, seq: 1, tab: "before", items: [{ born: l[2].at, rev: 0, thread: JSON.parse(l[2].json) }], deleted: [] })); t.oncomplete = () => { d.close(); r(true); }; }; })`);
  const press = (re) => P.ev(`([...document.querySelectorAll("#chats-more button")].find((b) => ${re}.test(b.textContent)).click(), true)`);
  await P.go();
  ok(await seen(P, `/4 chats in this browser are from before \\(March 3, 2026 to May 9, 2026\\)\\. Are they yours\\?/.test(${MORE})`) && !(await P.ev(has("kilo before"))) && await P.ev(`${LIST}.includes("india mine")`), "chats from before, one account known here: not given to it by itself, no title said, and the person is asked", [await P.ev(MORE), await P.ev(LIST)]);
  const ways = await P.ev(`[...document.querySelectorAll("#chats-more button")].map((b) => [b.textContent, b.classList.contains("primary")])`);
  ok(JSON.stringify(ways) === JSON.stringify([["They're mine", true], ["Leave them", false]]), "…They're mine first, and Leave them", ways);
  await P.send("Page.bringToFront"); await press("/Leave them/"); await P.go();
  ok(await seen(P, `/4 chats from before .* still in this browser, and not shown/.test(${MORE})`) && !/Are they yours/.test(await P.ev(MORE)), "…left: asked once, and a line says that they're here", await P.ev(MORE));
  // (another tab of the account's closes meanwhile, its last write not finished)
  await P.ev(`(localStorage.setItem("sagebrush-agents-pending-v1@" + localStorage.getItem("sagebrush-signed-in") + ":second", JSON.stringify({ at: Date.now(), seq: 1, tab: "second", items: [{ born: Date.now(), rev: 0, thread: { id: "new9", title: "romeo closing", named: true, entries: [{ kind: "user", id: "u9", text: "romeo closing", mode: "sent" }], artifacts: [], applied_seq: 0 } }], deleted: [] })), true)`);
  const asked = await P.ev("performance.timeOrigin"); await press("/They're mine/");
  ok(await seen(P, `performance.timeOrigin !== ${asked} && ["kilo before", "lima before", "metro before", "india mine", "juliet mine", "romeo closing"].every((w) => ${LIST}.includes(w))`) && !(await P.ev(MORE)), "…They're mine: there, with those the account had made since", [await P.ev(LIST), await P.ev(MORE)]);
  await P.load(() => P.open(`${origin}/agents/?ui=next&speed=20&chat=old4`));
  ok(await seen(P, `(document.querySelector("#editor").innerText + (${BOX}?.value ?? "")).includes("sierra typed before")`), "…one with only something typed in it, never sent, too", await P.ev(`document.querySelector("#editor").innerText`));
  await P.open1("juliet mine");
  ok(await seen(P, `(document.querySelector("#editor").innerText + (${BOX}?.value ?? "")).includes("a draft for juliet")`), "…and what was typed in one of these", await P.ev(`document.querySelector("#editor").innerText`));
  await P.is(null);
  ok(!(await P.ev(has("kilo before"))) && !(await P.ev(has("india mine"))) && /Sign in to see your chats/.test(await P.ev(MORE)), "…shut at a sign-out like the account's others", [await P.ev(LIST), await P.ev(MORE)]);
  await P.is("acct-1"); await sleep(1000);
  ok(await P.ev(`["kilo before", "india mine"].every((w) => ${LIST}.split(w).length === 2)`), "…and back with it, each once", await P.ev(LIST));
  // ---- Sign out by its button, the site slow to answer: shut at once, and not loaded again before the site has answered
  for (const works of [false, true]) {
    let answer; out = { answer: new Promise((r) => (answer = r)) }; await P.is("acct-1"); await P.open1("india mine"); const t0 = await P.ev("performance.timeOrigin");
    await P.ev(`(document.querySelector("#acctslot .sbacct-btn").click(), [...document.querySelectorAll("#acctslot [role=menuitem]")].find((b) => b.textContent === "Sign out").click(), document.querySelector("dialog.sbacct-ask .sbacct-foot button:last-child").click(), true)`);
    const shut = await seen(P, `document.body.classList.contains("chats-shut")`, 5000); for (let i = 0; i < 50 && !out.asked; i++) await sleep(100); await sleep(1200);
    const same = (await P.ev("performance.timeOrigin")) === t0; answer(works); await sleep(300);
    const after = works ? await seen(P, `performance.timeOrigin !== ${t0} && !${ALL}.includes("india mine") && !!document.querySelector("#editor .mb")`) : await seen(P, `!document.body.classList.contains("chats-shut") && ${LIST}.includes("india mine")`);
    ok(shut && out.asked && same && out.answered && after, works ? "Sign out, the site slow to answer: the chats are shut at once, and the page is loaded again only once it has" : "…one that fails: the chats are there again", { shut, ...out, answer: undefined, same, after });
  }
  // ---- a third browser: chats made signed out, then the first sign-up, by the person's own press
  origin = `http://127.0.0.1:${site2.port}`; const TOAST = `(document.querySelector("#toast")?.innerText ?? "")`;
  await P.is(null); await P.say("mike first"); await sleep(1500); await P.anew(); await P.say("november first"); await sleep(1500); await P.anew(); await P.type("oscar not sent"); await sleep(600);
  const signIn = async (id) => { await P.send("Page.bringToFront"); const [x, y] = await P.ev(`(() => { addEventListener("click", (e) => e.preventDefault(), { once: true }); const r = document.querySelector("a[href^='/auth/login']").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`); for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }); await P.is(id); };
  await signIn("acct-1");
  ok(await seen(P, `["mike first", "november first"].every((w) => ${LIST}.includes(w)) && ${ALL}.includes("oscar not sent")`), "the first sign-up, by the person's own press: the chats made before are the account's, and what was typed", [await P.ev(LIST), await P.ev(MORE)]);
  ok(await seen(P, `/now kept for acct-1@example.org in this browser: 2 chats\\. They're only here, not in Cloud/.test(${TOAST})`), "…and one line says so", await P.ev(TOAST));
  await P.open1("mike first"); await sleep(300); await P.say("papa since"); await sleep(2000); await P.anew(); await P.say("quebec signed in"); await sleep(1500);
  await P.ev(`([...document.querySelectorAll("#toast button")].find((b) => b.textContent === "Undo").click(), true)`);
  ok(await seen(P, `!${LIST}.includes("november first") && ["mike first", "quebec signed in"].every((w) => ${LIST}.includes(w))`) && !/deleted/.test(await P.ev(TOAST)), "…Undo: out of the account again, but for one that was gone on with since", [await P.ev(LIST), await P.ev(TOAST)]);
  await P.is(null);
  ok(await seen(P, `${LIST}.includes("november first")`) && !(await P.ev(has("mike first"))) && !(await P.ev(has("quebec signed in"))), "…there when nobody is signed in, and nothing of the account's", await P.ev(LIST));
  ok(await P.ev(`(localStorage.getItem("sagebrush-agents-drafts-v1") ?? "").includes("oscar not sent")`), "…with what was typed and not sent", await P.ev(`localStorage.getItem("sagebrush-agents-drafts-v1")`));
  await signIn("acct-1"); await sleep(800);
  ok(!(await P.ev(has("november first"))) && await P.ev(`["mike first", "quebec signed in"].every((w) => ${LIST}.split(w).length === 2)`), "…and not the account's by itself any more", await P.ev(LIST));
  // ---- the account is deleted: nobody can sign in to it again, so its chats are shown to whoever uses this browser
  await P.anew(); await P.type("tango half written"); await sleep(600);
  await P.ev(`(document.querySelector("#acctslot .sbacct-btn").click(), [...document.querySelectorAll("#acctslot [role=menuitem]")].find((b) => b.textContent === "Delete account…").click(), true)`);
  await P.until(`!!document.querySelector("dialog.sbacct-delete[open] input")`);
  ok(/In this one they are shown from then on to whoever uses it/.test(await P.ev(`document.querySelector("dialog.sbacct-delete").innerText`)), "Delete account says what becomes of the chats here");
  await P.ev(`(() => { const i = document.querySelector("dialog.sbacct-delete input"); i.value = "delete my account"; i.dispatchEvent(new Event("input", { bubbles: true })); document.querySelector("dialog.sbacct-delete .sbacct-danger").click(); return true; })()`);
  const closed = await seen(P, `/Your account is closed/.test(document.querySelector("dialog.sbacct-delete")?.innerText ?? "")`), at = await P.ev("performance.timeOrigin");
  await P.ev(`([...document.querySelectorAll("dialog.sbacct-delete button")].find((b) => b.textContent === "Done").click(), true)`);
  ok(closed && await seen(P, `performance.timeOrigin !== ${at} && !!document.querySelector("#editor .mb") && ["mike first", "november first", "quebec signed in"].every((w) => ${LIST}.split(w).length === 2)`) && !/Sign in to see your chats/.test(await P.ev(MORE)), "…deleted: they are there signed out, each once, and nothing says to sign in for them", [closed, await P.ev(LIST), await P.ev(MORE), await kept(P)]);
  ok(await P.ev(`(localStorage.getItem("sagebrush-agents-drafts-v1") ?? "").includes("tango half written")`), "…with what was typed and not sent", await P.ev(`localStorage.getItem("sagebrush-agents-drafts-v1")`));
  ok(!P.errors.length && !Q.errors.length, "no page exceptions", [...P.errors, ...Q.errors].slice(0, 3));
} catch (e) { ok(false, `the test ran to its end: ${String(e?.stack ?? e).slice(0, 600)}`); }
finally { await B.close(); site.stop(true); site2.stop(true); dist.kill(); }
await done();
