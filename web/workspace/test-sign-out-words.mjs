// ci: web-runner order=613 runner=bun chrome
// Sign out names what it takes that isn't sent or saved (hostlink/going.ts), in headless Chromium with the real account
// control: text typed in files and notebooks that are closed, messages, answers, posts and notes. Stay has the focus and leaves all
// of it; where it can't be read, that's said. Where nobody pressed Sign out, text typed in an account's own files stays, for it alone.
//   CHROME=google-chrome bun web/workspace/test-sign-out-words.mjs [rows, as W1|W4]
import { join } from "node:path";
import { browser } from "../agents/a14-cases.mjs";
import { accountHash } from "../sync-protocol/protocol";

const here = import.meta.dirname, J = JSON.stringify, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0, bad = 0;
const ok = (yes, what, more) => { n++; if (!yes) bad++; console.log(`${yes ? "ok  " : "FAIL"} ${what}${yes || more === undefined ? "" : "  " + J(more)}`); };
const b = await Bun.build({ entrypoints: [join(here, "test-sign-out-words-entry.ts")], target: "browser", format: "esm", define: { __SB_RELAYS__: "[]" } });
if (!b.success) throw new Error(b.logs.join("\n"));
const js = await b.outputs[0].text(), sessions = new Map(), log = [];
let serial = 0;
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 0, fetch: (r) => {
  const p = new URL(r.url).pathname, s = /\bs=(\w+)/.exec(r.headers.get("cookie") ?? "")?.[1], who = sessions.get(s);
  if (p === "/entry.js") return new Response(js, { headers: { "content-type": "text/javascript" } });
  if (p.startsWith("/as/")) { const id = `s${++serial}`; sessions.set(id, p.slice(4)); return new Response("in", { headers: { "set-cookie": `s=${id}; Path=/; HttpOnly` } }); }
  if (p === "/") return new Response(`<!doctype html><title>page</title><body><div id="acct"></div><script type="module" src="/entry.js"></script>`, { headers: { "content-type": "text/html" } });
  if (p === "/sagebrush-e2e.js") return new Response(`export const openSignOutEverywhere = (o) => { const d = document.createElement("dialog"); document.body.append(d); d.showModal(); o.leave(async () => { await o.forget(); window.forgot = true; return true; }); return d; };`, { headers: { "content-type": "text/javascript" } });
  if (p === "/auth/logout") { log.push(p); sessions.delete(s); return Response.json({ ok: true }); }
  if (p === "/api/share/me") return who ? Response.json({ account_id: who, name: `Name ${who}`, email: `${who}@example.org`, usage: 0, limits: null, sign_out_everywhere: true, delete_account: true }) : new Response("{}", { status: 401 });
  return new Response("{}", { status: 404 });
} });
const site = `http://127.0.0.1:${server.port}`, B = await browser();
const seen = async (P, expr, ms = 8000) => { try { await P.until(expr, ms); return true; } catch { return false; } };
const load = async (P, url = site + "/") => { const k = P.loads; await P.send("Page.navigate", { url }); for (const t = Date.now(); P.loads === k && Date.now() - t < 8000; ) await sleep(20); if (url === site + "/") await seen(P, `window.state !== undefined && window.whose !== undefined`); };
const as = async (P, who) => { await load(P, site + "/as/" + who); await load(P); await P.until(`window.state === "in"`, 6000); };
const only = process.argv[2] && new RegExp(`^(${process.argv[2]})$`);
const row = async (k, run) => {
  if (only && !only.test(k)) return;
  const P = await B.tab();
  try { log.length = 0; await as(P, "ada"); await run(P); ok(!P.errors.length, `${k}: no exceptions`, P.errors); } catch (e) { ok(false, `${k}: ran to its end`, String(e).slice(0, 400)); }
  await load(P, site + "/as/nobody"); await P.ev(`(localStorage.clear(), sessionStorage.clear())`).catch(() => {}); sessions.clear(); await P.send("Page.navigate", { url: "about:blank" });
};
const ada = await accountHash("ada"), bob = await accountHash("bob"), CHAT = "abcdefgh234567ab", OTHER = "bbcdefgh234567ab";
const put = (P, l, bound = ada) => P.ev(`(() => { ${bound ? `localStorage.setItem("sagebrush-myfiles-bound", ${J(bound)});` : ""} for (const [s, k, v] of ${J(l.map(([s, k, v]) => [s, k, typeof v === "string" ? v : J(v)]))}) window[s].setItem(k, v); return true; })()`);
const file = (place, path, id, v, s = "localStorage") => [s, s === "localStorage" ? "sb-host-file-kept:" + J([place, path, id]) : "sb-location-unsaved:" + J([place, path]), { text: "typed", base: null, at: Date.now(), ...(s === "localStorage" ? {} : { page: id }), ...v }];
const HOSTS = ["localStorage", "sb-hosts-v1", [{ id: "h1", name: "lab", key: "x", paired: 1 }]];
const signOut = (P) => P.ev(`(() => { document.querySelector(".sbacct-btn").click(); [...document.querySelectorAll(".sbacct-menu [role=menuitem]")].find((b) => b.textContent === "Sign out").click(); const d = document.querySelector("dialog.sbacct-ask"), says = [...d.querySelectorAll("p")].map((p) => p.textContent); d.querySelector(".sbacct-foot button:last-child").click(); return says; })()`);
const LOST = `document.querySelector("dialog.sbacct-lost[open]")`;
const asked = async (P) => (await seen(P, `!!${LOST}`, 12000)) ? P.ev(`({ says: ${LOST}.querySelector("p").textContent, on: document.activeElement.textContent })`) : null;
const press = (P, text) => P.ev(`([...${LOST}.querySelectorAll("button")].find((b) => b.textContent === ${J(text)}).click(), true)`);
const all = (P) => P.ev(`[localStorage, sessionStorage].map((s) => Object.keys(s).filter((k) => /^(sb-host-file-kept:|sb-location-unsaved:|sagebrush-agents-drafts|sb-host-(sent|answers|board|note)|sb-hosts-v1)/.test(k)).sort().map((k) => k + s.getItem(k)))`);
const out = (P) => seen(P, `window.state === "out" && !!document.querySelector(".sbacct-in")`, 15000);
const kept = (P) => P.ev(`[localStorage, sessionStorage].flatMap((s) => Object.keys(s).filter((k) => /^(sb-host-file-kept:|sb-location-unsaved:)/.test(k)))`);

try {
  await row("W1", async (P) => {
    const mark = { of: "ada" };
    await put(P, [HOSTS, file("browser", "/x/code.py", "d-aaaaaaaaaaaa", { of: ada }), file("browser", "/y/code.py", "d-bbbbbbbbbbbb", { of: ada }), file("browser", "notebook:r1", "d-cccccccccccc", { of: ada, as: "notebook", name: "Plan" }), file("machine:h1", "/srv/run.sh", "d-dddddddddddd", {}),
      file("browser", "/tab.py", "d-eeeeeeeeeeee", { of: ada }, "sessionStorage"), file("browser", "/nobodys.py", "d-ffffffffffff", {}), file("machine:h1", "/old.py", "d-gggggggggggg", { at: Date.now() - 40 * 86_400_000 }), file("browser", "/saved.py", "d-hhhhhhhhhhhh", { of: ada }), ["localStorage", "sb-draft-settled:d-hhhhhhhhhhhh", "9999999999999"],
      ["localStorage", "sagebrush-agents-drafts-v1", { [CHAT]: "a message", [OTHER]: "another", b1: "this browser's own chat" }], ["localStorage", "sb-host-sent-v1", [{ id: "m1", host: "h1", chat: CHAT, text: "sent", at: Date.now(), doubt: Date.now(), ...mark }]],
      ["localStorage", "sb-host-answers-v1", { [`${CHAT}/q1`]: { text: "yes", picks: [], asked: "", at: 1, ...mark } }], ["sessionStorage", "sb-host-board-drafts-v1", { "h1/t1/title": "t", "h1/t1/text": "x" }], ["sessionStorage", "sb-host-note-drafts-v1", { "h1/n1": { body: "x" } }]]);
    const before = J(await all(P)), plain = await signOut(P), q = await asked(P);
    ok(!/stay/.test(J(plain)), "W1: the first question doesn't say that files and chats stay", plain);
    ok(q?.says === `Signing out deletes what isn't sent or saved yet: 2 messages, a sent message with no answer yet, an answer, a post, a note and what you last typed in "code.py in /x", "code.py in /y", "old.py on lab", "Plan", "run.sh on lab" and 1 more file. To keep it, stay, and send or save it first.`, "W1: what goes is named before: messages, answers, posts, notes, and each closed file", q);
    ok(q?.on === "Stay", "W1: Stay has the focus", q);
    await press(P, "Stay"); await sleep(300);
    ok(J(await all(P)) === before && !log.length && (await P.ev(`!!document.querySelector(".sbacct-btn")`)), "W1: …told to stay, the site isn't asked and all of it is there", log);
    await signOut(P); await asked(P); await press(P, "Sign out anyway");
    ok((await out(P)) && J(log) === J(["/auth/logout"]) && J(await kept(P)) === J(["sb-host-file-kept:" + J(["browser", "/nobodys.py", "d-ffffffffffff"])]), "W1: …told to go on, it signs out, and only what is nobody's is left", [log, await kept(P)]);
  });
  await row("W2", async (P) => {
    await put(P, [file("browser", "/nobodys.py", "d-ffffffffffff", {}), ["localStorage", "sagebrush-agents-drafts-v1", { b1: "this browser's own chat" }]]); await signOut(P);
    ok((await out(P)) && J(log) === J(["/auth/logout"]), "W2: nothing of it here: not asked", log);
  });
  for (const [what, breaks] of [["a list isn't one that can be read", `localStorage.setItem("sb-host-sent-v1", "{not")`], ["the storage doesn't answer", `(() => { const g = Storage.prototype.getItem; Storage.prototype.getItem = function (k) { if (String(k).startsWith("sb-host-file-kept:")) throw new Error("no"); return g.call(this, k); }; })()`]]) await row("W3", async (P) => {
    await put(P, [file("browser", "/a.py", "d-aaaaaaaaaaaa", { of: ada })]); const before = (await kept(P)).length; await P.ev(`(${breaks}, true)`); await signOut(P); const q = await asked(P);
    ok(/^This browser can't tell whether it still holds messages/.test(q?.says) && q.on === "Stay" && !log.length, `W3: ${what}: that's said, with Stay in front`, q);
    await press(P, "Stay"); await sleep(300); ok((await kept(P)).length === before && !log.length, `W3: ${what}: …and nothing goes without a yes`, log);
  });
  // (what isn't this account's, or can't be read: neither named nor deleted)
  const of = (who, text) => `${who} ${text.length}.` + (() => { let a = 0x811c9dc5, b = 0x9e3779b9; for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x5bd1e995) ^ (b >>> 13); } return `${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`; })();
  await row("W4", async (P) => {
    await put(P, [file("browser", "/theirs.py", "d-aaaaaaaaaaaa", { of: bob }), file("browser", "/theirs2.py", "d-iiiiiiiiiiii", { of: bob }, "sessionStorage"), file("browser", "/mine.py", "d-bbbbbbbbbbbb", { of: ada }),
      ["localStorage", "sagebrush-agents-drafts-v1", { [CHAT]: "my message", [OTHER]: "their message", ["of:" + OTHER]: of("bob", "their message") }], ["localStorage", "sb-host-early-v1", [{ chat: CHAT, page: "x", of: "bob", at: Date.now(), text: "their early words" }]],
      ["localStorage", "sb-host-sent-v1", [{ id: "m1", host: "h1", chat: CHAT, text: "their sent one", at: Date.now(), doubt: Date.now(), of: "bob" }]], ["localStorage", "sb-host-answers-v1", { [`${CHAT}/q1`]: { text: "their answer", picks: [], asked: "", at: 1, of: "bob" } }]]);
    await signOut(P); const q = await asked(P);
    ok(q?.says === `Signing out deletes what isn't sent or saved yet: a message and what you last typed in "mine.py". To keep it, stay, and send or save it first. What was typed here with another account isn't deleted: it stays in this browser, for that account.`, "W4: this account's is named, and that there is another's, which stays", q);
    await press(P, "Sign out anyway"); await out(P); const left = J(await all(P)) + (await P.ev(`localStorage.getItem("sb-host-early-v1")`));
    ok(["theirs.py", "theirs2.py", "their message", "their early words", "their sent one", "their answer"].every((t) => left.includes(t)) && !/mine\.py|my message/.test(left), "W4: …and only that goes: another account's text and messages stay", left);
    await as(P, "bob"); await put(P, [], bob); const t = await P.ev(`takeLeft("sb-location-unsaved:" + ${J(J(["browser", "/theirs.py"]))}, "text")`);
    ok(t?.text === "typed", "W4: …and its owner is offered it as the file is opened", t);
  });
  await row("W5", async (P) => {
    await put(P, [HOSTS, file("browser", "/nobodys.py", "d-aaaaaaaaaaaa", {}), ["localStorage", "sb-host-file-kept:" + J(["browser", "/odd.py", "d-bbbbbbbbbbbb"]), "{not"], ["localStorage", "sb-host-file-kept:" + J(["machine:h1", "/odd.py", "d-cccccccccccc"]), "{not"]]); await signOut(P);
    ok((await out(P)) && J(log) === J(["/auth/logout"]) && (await kept(P)).length === 3, "W5: text that is no account's, or that can't be read, isn't asked about, and stays", [log, await kept(P)]);
  });
  await row("W6", async (P) => {
    await put(P, [file("browser", "/b/main.py", "d-aaaaaaaaaaaa", { of: ada }), file("browser", "/a/main.py", "d-bbbbbbbbbbbb", { of: ada })]);
    await P.ev(`(window.__sbAccountHooks = { unsaved: () => 1 }, window.confirm = (t) => (window.first = t, true), true)`); await signOut(P); const q = await asked(P);
    ok(/An open file/.test(await P.ev(`window.first`)) && /"main\.py in \/a" and "main\.py in \/b"/.test(q?.says), "W6: an open file asked about already, and another closed one of its name: each is named, by its folder", [await P.ev(`window.first`), q]);
  });
  await row("W7", async (P) => {
    // (another page of the site with a whiteboard open answers as web/board/page.ts does)
    const Q = await B.tab(); await load(Q);
    await Q.ev(`(window.ch = new BroadcastChannel("sagebrush-ps"), window.ch.onmessage = (e) => e.data?.q && !e.data.end && ch.postMessage({ a: e.data.q, from: "q", procs: [{ tab: "q", kind: "board", name: "Plan", path: "/Plan.board.json", state: "hidden", since: 1 }] }), true)`);
    await put(P, [], ada); await signOut(P); const q = await asked(P);
    ok(q?.says === `"Plan" is still open. What was typed there last and isn't saved yet is deleted. To keep it, stay, and click outside the note.` && q.on === "Stay", "W7: a whiteboard open in another tab is named, with what becomes of a note's last words", q);
    await press(P, "Stay"); await sleep(300); ok(!log.length && (await P.ev("window.state")) === "in", "W7: …Stay: still signed in", log); await Q.send("Page.navigate", { url: "about:blank" });
  });
  await row("W8", async (P) => {
    await put(P, [["localStorage", "sb-hosts-owner", "bob"], ["localStorage", "sagebrush-agents-drafts-v1", { [OTHER]: "their message", ["of:" + OTHER]: of("bob", "their message") }],
      ["localStorage", "sb-host-sent-v1", [{ id: "m1", host: "h1", chat: CHAT, text: "their sent one", at: Date.now(), doubt: Date.now(), of: "bob" }]], ["localStorage", "sb-host-answers-v1", { [`${CHAT}/q1`]: { text: "their answer", picks: [], asked: "", at: 1, of: "bob" } }], file("browser", "/mine.py", "d-bbbbbbbbbbbb", { of: ada })]);
    await signOut(P); const q = await asked(P);
    ok(/last typed in "mine\.py"\. .* isn't deleted: it stays in this browser, for that account/.test(q?.says) && !/message/.test(q.says), "W8: the computers here still the account's before: what is that account's is said to stay", q);
    // (a second tab, whose own view of the storage is a moment old)
    const Q = await B.tab(); await load(Q); await Q.ev(`(() => { const G = Storage.prototype.getItem; Storage.prototype.getItem = function (k) { return k === "sb-hosts-owner" ? "bob" : G.call(this, k); }; return true; })()`);
    await press(P, "Sign out anyway"); await out(P); await sleep(300); const left = J(await all(P)) + (await P.ev(`localStorage.getItem("sb-host-early-v1")`));
    await Q.send("Page.navigate", { url: "about:blank" });
    ok(["their message", "their sent one", "their answer"].every((t) => left.includes(t)) && !left.includes("mine.py"), "W8: …and it does", left);
  });
  await row("X1", async (P) => {
    // (this browser's files are another account's by now)
    await put(P, [file("browser", "/a.py", "d-aaaaaaaaaaaa", { of: ada })], bob); await signOut(P); const q = await asked(P);
    ok(/last typed in "a\.py"/.test(q?.says) && !/another account/.test(q.says), "X1: this browser's files are another account's by now: the person's own text is named", q);
    await press(P, "Sign out anyway"); await out(P); ok(!(await kept(P)).length, "X1: …and goes, as was said", await kept(P));
  });
  // (the other two ways an account goes from here, one of them as the computers here are still the account's before)
  for (const [k, item, owner] of [["X7", "Sign out everywhere", "bob"], ["X8", "Delete account", "bob"], ["X9", "Sign out everywhere", "ada"]]) await row(k, async (P) => {
    await put(P, [["localStorage", "sb-hosts-owner", owner], ["localStorage", "sagebrush-agents-drafts-v1", { [OTHER]: "their message", ["of:" + OTHER]: of("bob", "their message") }],
      ["localStorage", "sb-host-sent-v1", [{ id: "m1", host: "h1", chat: CHAT, text: "their sent one", at: Date.now(), doubt: Date.now(), of: "bob" }]], ["localStorage", "sb-host-answers-v1", { [`${CHAT}/q1`]: { text: "their answer", picks: [], asked: "", at: 1, of: "bob" } }], file("browser", "/mine.py", "d-bbbbbbbbbbbb", { of: ada })]);
    await P.ev(`(() => { document.querySelector(".sbacct-btn").click(); [...document.querySelectorAll(".sbacct-menu [role=menuitem]")].find((b) => b.textContent.startsWith(${J(item)})).click(); return true; })()`);
    if (k !== "X8") { const q = await asked(P); ok(/last typed in "mine\.py"\. .* isn't deleted: it stays in this browser, for that account/.test(q?.says), `${k}: ${item} names the account's own, and says that another's stays`, q); await press(P, "Sign out anyway"); }
    await P.until("window.forgot === true", 15000); await sleep(300); const left = J(await all(P)) + (await P.ev(`localStorage.getItem("sb-host-early-v1")`));
    ok(["their message", "their sent one", "their answer"].every((t) => left.includes(t)) && !left.includes("mine.py"), `${k}: …and so it is, the computers here ${owner === "bob" ? "still the account's before" : "the account's own"}`, left);
  });
  // (a second tab that gets what the others say only once it's woken, each word and each storage event in order)
  const SLEEP = `(() => { const wait = []; window.awake = false; window.heardAt = []; window.wake = () => { awake = true; for (const f of wait.splice(0)) f(); return true; };
    const late = (f) => function (e) { const go = () => { heardAt.push(String(e.data ?? e.key)); f.call(this, e); }; awake ? go() : wait.push(go); };
    const B0 = window.BroadcastChannel; window.BroadcastChannel = class extends B0 { set onmessage(f) { super.onmessage = late(f); } };
    const add = window.addEventListener; window.addEventListener = function (t, f, o) { return add.call(this, t, t === "storage" && typeof f === "function" ? late(f) : f, o); }; })()`;
  for (const [k, next] of [["X2", "bob"], ["X3", "ada"]]) await row(k, async (P) => {
    const hash = next === "bob" ? bob : ada, Q = await B.tab(); await put(P, [], ada); await Q.send("Page.addScriptToEvaluateOnNewDocument", { source: SLEEP }); await load(Q);
    await signOut(P); await out(P); await as(P, next); await P.until(`window.whose === "in"`, 8000); await sleep(1500);
    await put(P, [file("browser", "/new.py", "d-bbbbbbbbbbbb", { of: hash }), ["localStorage", "sb-host-answers-v1", { [`${CHAT}/q1`]: { text: "a new answer", picks: [], asked: "", at: Date.now(), of: next } }]], hash);
    const heard = await Q.ev(`(wake(), heardAt.length)`); await sleep(1500); const left = J(await all(P));
    ok(heard > 0 && /new\.py/.test(left) && /a new answer/.test(left), `${k}: a tab hears late of the sign-out, ${next === "ada" ? "the same account" : "another one"} in again: what was typed since stays`, [heard, left]);
    await Q.send("Page.navigate", { url: "about:blank" });
  });
  // (a word of this version, and one that says only when: a page open since before has it so)
  for (const [k, word] of [["X11", (t) => `forget ${t}-0.5 ada ${ada}`], ["X12", (t) => `forget ${t}-0.5`]]) await row(k, async (P) => {
    await P.until(`localStorage.getItem("sb-hosts-owner") === "ada"`, 8000);
    await put(P, [file("machine:h1", "/home/x/plan.py", "d-cccccccccccc", {}, "sessionStorage"), HOSTS]); await sleep(50);
    const Q = await B.tab(); await Q.send("Page.navigate", { url: site + "/as/ada2" }); await sleep(500); sessions.clear();
    await Q.ev(`(localStorage.removeItem("sb-hosts-v1"), localStorage.removeItem("sb-hosts-owner"), new BroadcastChannel("sagebrush-hosts-forget").postMessage(${J(word(Date.now()))}), true)`);
    await sleep(1500); ok(!(await kept(P)).length, `${k}: text of a computer's file in this tab, typed before another tab signed out${k === "X12" ? " by an older page" : ""}, goes`, await kept(P));
    await Q.send("Page.navigate", { url: "about:blank" });
  });
  await row("X13", async (P) => {
    // (My files said it would ask, and doesn't: it stopped in between)
    await put(P, [file("browser", "/open.py", "d-aaaaaaaaaaaa", { of: ada })]);
    await P.ev(`(window.__sbAccountHooks = { asks: () => true, signOut: () => null }, navigator.locks.request("sb-file-kept-d-aaaaaaaaaaaa", () => new Promise(() => {})), true)`); await sleep(200);
    await P.ev(`(document.querySelector(".sbacct-btn").click(), [...document.querySelectorAll(".sbacct-menu [role=menuitem]")].find((b) => b.textContent === "Sign out").click(), true)`);
    const q = await asked(P); ok(/last typed in "open\.py"/.test(q?.says), "X13: My files stops before it asks: what is open is named all the same", q);
  });
  await row("X14", async (P) => {
    // (its own dialog has let go of the files, and forgotten this browser, before what is left is named)
    await put(P, [file("browser", "/open.py", "d-aaaaaaaaaaaa", { of: ada })]);
    await P.ev(`(window.__sbAccountHooks = { asks: () => true, forgotten: () => window.gone === true, signOut: async (n, leave) => (await leave()) && (window.gone = true) }, navigator.locks.request("sb-file-kept-d-aaaaaaaaaaaa", () => new Promise(() => {})), document.querySelector(".sbacct-btn").click(), [...document.querySelectorAll(".sbacct-menu [role=menuitem]")].find((b) => b.textContent === "Sign out").click(), true)`);
    const q = await asked(P), was = P.loads; ok(/last typed in "open\.py"\..* forgotten already: if you stay, it has to be approved again\.$/.test(q?.says), "X14: what is still only typed once My files let go is named, and that staying needs an approval", q);
    await press(P, "Stay"); await sleep(1500); ok(P.loads > was && !log.length && (await kept(P)).length === 1, "X14: …Stay: not signed out, the text is here, the page loaded again", [P.loads, was, log]);
  });
  await row("X15", async (P) => {
    // (another tab wrote it a moment after the sign-out began: it isn't known when it was typed, so it stays, for its account alone)
    const K = J("sb-location-unsaved:" + J(["browser", "/late.py"])), sees = () => P.ev(`window.mayBeLeft(${K})`);
    await put(P, [file("browser", "/late.py", "d-aaaaaaaaaaaa", { of: ada, at: Date.now() + 60_000 })]); const own = await sees();
    await signOut(P); if (await asked(P)) await press(P, "Sign out anyway"); await out(P); const shut = await P.ev(`filesLocked()`);
    await as(P, "bob"); await P.until(`window.whose === "in"`, 8000); await put(P, [], bob); const bobs = await sees(), g = await P.ev(`goingHere()`);
    ok(own && shut && !bobs && !g.files.length && (await kept(P)).length === 1, "X15: text written just after the sign-out began is kept: the files are shut while nobody is signed in, and another account sees none of it", { own, shut, bobs, g, kept: await kept(P) });
    await as(P, "ada"); await P.until(`window.whose === "in"`, 8000); await put(P, [], ada); ok(await sees(), "X15: …its account sees it again", await kept(P));
  });
  await row("X6", async (P) => {
    // (My files asks itself about its open files, once each is saved or in a copy)
    await put(P, [file("browser", "/open.py", "d-aaaaaaaaaaaa", { of: ada }), file("browser", "/closed.py", "d-bbbbbbbbbbbb", { of: ada })]);
    const g = await P.ev(`new Promise((ok) => navigator.locks.request("sb-file-kept-d-aaaaaaaaaaaa", async () => ok([await goingHere(true, false), await goingHere()])))`);
    ok(J(g?.map((x) => x.files.map((f) => f.name))) === J([["closed.py"], ["closed.py", "open.py"]]), "X6: where My files asks about its open files itself, only the closed ones are named before they are let go of, and all after", g);
  });
  await row("X10", async (P) => {
    // (a computer's whiteboard beside a chat in another tab, something typed in an open item of it; and one of My files)
    const Q = await B.tab(); await load(Q); await Q.ev(`(answerPresence(() => [{ tab: "", kind: "board", name: "lab plan.board.json", state: "typing", since: 0 }, { tab: "", kind: "board", name: "Mine", path: "/Mine.board.json", state: "idle", since: 0 }]), true)`);
    const g = await P.ev(`Promise.all([goingHere(true), goingHere(false)]).then((l) => l.map((x) => x.boards))`);
    ok(J(g) === J([["lab plan"], ["Mine", "lab plan"]]), "X10: a computer's whiteboard with something typed in an open item in another tab is named, also where My files asks about its own", g);
    await signOut(P); const q = await asked(P); ok(/"lab plan"/.test(q?.says) && /is deleted/.test(q.says), "X10: …before Sign out", q);
    await Q.send("Page.navigate", { url: "about:blank" });
  });
  // ---- nobody pressed Sign out here
  const mine = [file("browser", "/a.py", "d-aaaaaaaaaaaa", { of: ada }), file("browser", "/b.py", "d-bbbbbbbbbbbb", { of: ada }, "sessionStorage")];
  // (…and for the computers: none of these says whose it is)
  const work = [file("machine:h1", "/w/run.sh", "d-cccccccccccc", {}), file("machine:h1", "/w/tab.sh", "d-dddddddddddd", {}, "sessionStorage"),
    ["localStorage", "sb-host-new-v1", [{ id: "host-abc-1", host: "h1", page: "x", at: Date.now(), sent: { id: "m9", text: "my first words" } }]],
    ["sessionStorage", "sb-host-board-drafts-v1", { "h1/t1/text": "my post", "new/host": "h1", "new/title": "my new post" }], ["sessionStorage", "sb-host-note-drafts-v1", { "new h1": { description: "my note", body: "" } }]];
  const WORDS = `JSON.stringify([localStorage, sessionStorage].map((s) => Object.entries(s).filter(([k]) => !k.startsWith("sb-host-aside-v1:") && k !== "sb-host-early-v1")))`;
  for (const [k, how, run] of [
    ["N1", "the sign-in ran out, or Sign out everywhere was pressed in another browser", async (P) => { sessions.clear(); await load(P); await seen(P, `window.state === "out"`); }],
    ["N2", "another account signs in", async (P) => { await as(P, "bob"); await P.until(`window.whose === "in" && localStorage.getItem("sb-hosts-owner") === "bob"`, 8000); }],
    ["N3", "a computer is paired while nobody is signed in", async (P) => { sessions.clear(); await load(P); await P.ev(`(localStorage.removeItem("sb-hosts-v1"), true)`); // (the page may load again by itself once it knows that nobody is signed in)
      for (let i = 0; i < 2; i++) { await seen(P, `window.state === "out" && !!window.ownerLeft`, 8000); await sleep(400); }
      if (!(await P.ev(`ownerLeft()`))) throw new Error("not left"); }],
    ["N4", "this browser was removed", async (P) => { await P.ev(`(localStorage.setItem("sb-hosts-account-v1", ${J(J({ account: "ada", hosts: { h1: { paired: 1, at: 1, by: "x" } }, not: [] }))}), true)`); if (await P.ev(`leaveAccount("ada")`)) throw new Error("its computer is still here"); }],
  ]) await row(k, async (P) => {
    await put(P, [HOSTS, ...mine, ...work]); await run(P);
    ok((await kept(P)).filter((x) => x.includes("browser")).length === 2 && !log.length, `${k}: ${how}: text typed in the account's own files is still here`, [await kept(P), log]);
    if (k === "N2") {
      // (this browser's files are the second account's by then)
      await put(P, [], bob); const g = await P.ev(`goingHere()`), t = await P.ev(`takeLeft("sb-location-unsaved:" + ${J(J(["browser", "/a.py"]))}, "text")`);
      ok(g && !g.files.length && t === null, "N2: …and not shown to that account, by name or by text", [g, t]);
      const w = await P.ev(WORDS); ok(g.others && !g.messages && !g.posts && !g.notes && !/run\.sh|my post|my new post|my note|my first words/.test(w), "N2: …nor is what was typed for the computers, where anything reads it", [g, w]);
    }
    await as(P, "ada"); await put(P, [], ada); const g = await P.ev(`goingHere()`), t = await P.ev(`takeLeft("sb-location-unsaved:" + ${J(J(["browser", "/a.py"]))}, "text")`);
    ok(J(g?.files.map((f) => f.name)) === J(["a.py", "b.py", "run.sh", "tab.sh"]) && g.messages === 1 && g.posts === 2 && g.notes === 1, `${k}: …what was typed for the computers, too: two files, a message, two posts and a note`, g);
    const again = await P.ev(`takeLeft("sb-location-unsaved:" + ${J(J(["machine:h1", "/w/run.sh"]))}, "text").then((x) => [x?.text, sessionStorage.getItem("sb-host-board-drafts-v1"), sessionStorage.getItem("sb-host-note-drafts-v1")])`);
    ok(again[0] === "typed" && /my post/.test(again[1]) && /my new post/.test(again[1]) && /my note/.test(again[2]), `${k}: …each where it was typed`, again);
    ok(J(g?.files.slice(0, 2).map((f) => f.name)) === J(["a.py", "b.py"]) && t?.text === "typed", `${k}: …and there again for its owner`, [g, t]);
  });
  // ---- how long a text that is out of sight stays: 30 days from when it was hidden, or typed if that's later
  const DAY = 86_400_000, later = (P, d) => P.send("Page.addScriptToEvaluateOnNewDocument", { source: `{ const n = Date.now; Date.now = () => n() + ${d * DAY}; }` });
  await row("H1", async (P) => {
    await put(P, [file("browser", "/a.py", "d-aaaaaaaaaaaa", { of: ada, at: Date.now() - 40 * DAY })]); sessions.clear(); await load(P);
    ok((await kept(P)).length === 1, "H1: typed 40 days ago, the sign-in runs out today: it's still here", await kept(P));
    await later(P, 1); await as(P, "ada"); await put(P, [], ada); const t = await P.ev(`takeLeft("sb-location-unsaved:" + ${J(J(["browser", "/a.py"]))}, "text")`);
    ok(t?.text === "typed", "H1: …the same account signs in tomorrow: it's offered", t);
  });
  const SESSION = [["sessionStorage", "sb-host-board-drafts-v1", { "h1/t1/text": "my post" }], ["sessionStorage", "sb-host-note-drafts-v1", { "new h1": { description: "my note", body: "" } }]], owner = (P, who) => P.until(`window.whose === "in" && localStorage.getItem("sb-hosts-owner") === ${J(who)}`, 8000);
  await row("V1", async (P) => {
    // (a tab that shows another site meanwhile: another account signs in, or the same one signs out)
    const Q = await B.tab();
    for (const bobs of [true, false]) {
      await as(P, "ada"); await owner(P, "ada"); await load(Q); await owner(Q, "ada"); await put(Q, [HOSTS, ...SESSION, file("machine:h1", "/w/tab.sh", "d-dddddddddddd", {}, "sessionStorage")]); await Q.send("Page.navigate", { url: "about:blank" }); await sleep(300);
      if (bobs) { await as(P, "bob"); await owner(P, "bob"); } else { await signOut(P); if (await seen(P, `!!${LOST}`, 1500)) await press(P, "Sign out anyway"); await out(P); }
      await sleep(300); await load(Q); await sleep(500); const aside = await Q.ev(`aside()`); await as(Q, "ada"); await owner(Q, "ada"); await sleep(400); const g = await Q.ev(`goingHere()`);
      ok(g?.posts === 1 && g.notes === 1 && g.files.length === (bobs ? 1 : 0), `V1: a tab at another site as ${bobs ? "another account signed in: its post, note and file text are" : "its account signed out: its post and note, which no question named, are"} there again for their account`, { aside, g });
      await Q.ev(`(localStorage.clear(), sessionStorage.clear(), true)`);
    }
    await Q.send("Page.navigate", { url: "about:blank" });
  });
  await row("V2", async (P) => {
    // (words put back for their account, and an old tab of another one's hears late that it's in)
    await as(P, "bob"); await owner(P, "bob"); await put(P, [HOSTS, file("machine:h1", "/w/run.sh", "d-cccccccccccc", { text: "bob's words" })], bob); await as(P, "ada"); await owner(P, "ada"); await sleep(300);
    const Q = await B.tab(); await Q.send("Page.addScriptToEvaluateOnNewDocument", { source: SLEEP }); await load(Q); await owner(Q, "ada"); await put(Q, SESSION);
    await as(P, "bob"); await owner(P, "bob"); await sleep(300); await put(P, [["localStorage", "sb-host-new-v1", [{ id: "host-abc-1", host: "h1", page: "x", at: Date.now(), sent: { id: "m9", text: "bob's new message" } }]]], null);
    const heard = await Q.ev(`(wake(), heardAt)`); await sleep(1500); const left = await kept(P), aside = await P.ev(`aside()`), early = await P.ev(`localStorage.getItem("sb-host-early-v1") ?? ""`);
    ok(heard.length > 0 && left.length === 1 && !/"of":"ada"/.test(early) && J(aside.sort()) === J([["ada", "note"], ["ada", "post"]]), "V2: a tab that hears late takes only what is its own", { heard, left, aside, early });
    await Q.send("Page.navigate", { url: "about:blank" });
  });
  await row("V3", async (P) => {
    // (its computers go from the list before it has heard who is in)
    await owner(P, "ada"); await put(P, [...SESSION, file("machine:h1", "/w/run.sh", "d-cccccccccccc", {})]); await P.ev(`(localStorage.setItem("sb-hosts-owner", "bob"), forgetKept("h1"), true)`);
    const aside = await P.ev(`aside()`); ok(J(aside.sort()) === J([["ada", "note"], ["ada", "post"]]) && (await kept(P)).length === 1, "V3: a computer forgotten in a tab that is still another account's: its words are set aside for that account, and what all tabs share stays", [aside, await kept(P)]);
  });
  await row("V4", async (P) => {
    // (no storage for the tab)
    await owner(P, "ada"); await P.ev(`(Object.defineProperty(window, "sessionStorage", { get() { throw new DOMException("no", "SecurityError"); } }), true)`);
    await signOut(P); if (await seen(P, `!!${LOST}`, 3000)) await press(P, "Sign out anyway"); await seen(P, `false`, 2500); ok(log.length > 0, "V4: a tab without a storage of its own: the site is asked to sign out", log);
  });
  await row("V5", async (P) => {
    // (the computers are forgotten after the question has named the files on them)
    await put(P, [HOSTS, file("machine:h1", "/w/run.sh", "d-cccccccccccc", {})]);
    await P.ev(`(window.__sbAccountHooks = { asks: () => true, signOut: async (n, leave) => (await leave()) && (localStorage.removeItem("sb-hosts-v1"), true) }, true)`);
    await P.ev(`(document.querySelector(".sbacct-btn").click(), [...document.querySelectorAll(".sbacct-menu [role=menuitem]")].find((b) => b.textContent === "Sign out").click(), true)`);
    const q = await asked(P); await press(P, "Sign out anyway"); const again = await seen(P, `!!${LOST}`, 1500); ok(/run\.sh on lab/.test(q?.says) && !again && (await out(P)), "V5: the same files aren't asked about a second time once their computer is forgotten", [q, again]);
  });
  await row("V6", async (P) => {
    // (an old tab of another account's that heard nothing asks the site itself, once the words are put back for who is in)
    await as(P, "bob"); await owner(P, "bob"); await put(P, [HOSTS, file("machine:h1", "/w/run.sh", "d-cccccccccccc", { text: "bob's words" })], bob); await as(P, "ada"); await owner(P, "ada"); await sleep(300);
    const Q = await B.tab(); await Q.send("Page.addScriptToEvaluateOnNewDocument", { source: SLEEP }); await load(Q); await owner(Q, "ada"); await put(Q, SESSION);
    await as(P, "bob"); await owner(P, "bob"); await sleep(500); const before = await kept(P), says = await Q.ev(`knowOwner(true)`); await sleep(1500);
    const left = await kept(P), aside = await P.ev(`aside()`), tabs = await Q.ev(`aside()`);
    ok(says === "in" && before.length === 1 && left.length === 1 && J(aside.sort()) === J([["ada", "note"], ["ada", "post"]]), "V6: a tab told by the site that another account is in takes only what is its own", { says, before, left, aside, tabs });
    await Q.send("Page.navigate", { url: "about:blank" });
  });
  await row("H3", async (P) => {
    // (set aside for an account that isn't back in 30 days: gone; back on day 29: there)
    for (const [d, want] of [[29, 1], [31, 0]]) {
      await as(P, "ada"); await put(P, [HOSTS, file("machine:h1", "/run.sh", "d-aaaaaaaaaaaa", { at: Date.now() - 40 * DAY })]); await as(P, "bob"); await P.until(`localStorage.getItem("sb-hosts-owner") === "bob"`, 8000);
      const { identifier } = await later(P, d); await as(P, "ada"); await P.until(`localStorage.getItem("sb-hosts-owner") === "ada"`, 8000); await sleep(300);
      const k = await kept(P); ok(k.filter((x) => x.includes("run.sh")).length === want, `H3: typed 40 days ago in a computer's file, hidden today, its account back on day ${d}: ${want ? "there" : "gone"}`, k);
      await P.send("Page.removeScriptToEvaluateOnNewDocument", { identifier }); await load(P); await P.ev(`(localStorage.clear(), sessionStorage.clear(), true)`);
    }
  });
  await row("W9", async (P) => {
    // (a post written in another tab, which the question here can't know)
    const Q = await B.tab(); await load(Q); await Q.until(`window.whose === "in"`, 6000); await put(Q, [["sessionStorage", "sb-host-board-drafts-v1", { "h1/t1/text": "written over there" }]]);
    await put(P, [file("browser", "/a.py", "d-aaaaaaaaaaaa", { of: ada })]); await signOut(P); const q = await asked(P); ok(!/post/.test(q?.says), "W9: a post in another tab isn't known to the question", q);
    await press(P, "Sign out anyway"); await out(P); await sleep(500);
    await as(P, "ada"); await P.until(`window.whose === "in"`, 6000); await sleep(300); const g = await P.ev(`goingHere()`);
    ok(g?.posts === 1 && !g.files.length, "W9: …so it isn't deleted: it's there again for its account, and what was named isn't", g); await Q.send("Page.navigate", { url: "about:blank" });
  });
  await row("H2", async (P) => {
    await put(P, [file("browser", "/a.py", "d-aaaaaaaaaaaa", { of: ada, at: Date.now() - 40 * DAY }), file("browser", "/b.py", "d-bbbbbbbbbbbb", { of: bob, at: Date.now() - 40 * DAY })]); await load(P);
    ok((await kept(P)).length === 2, "H2: an account's whose day of hiding isn't known: its days begin at the first look", await kept(P));
    await later(P, 29); await load(P); ok((await kept(P)).length === 2, "H2: …29 days on: both are here", await kept(P));
    await later(P, 2); await load(P); const k = await kept(P);
    ok(k.length === 1 && k[0].includes("/a.py"), "H2: …31 days on: the hidden one has gone, and the one of the account that is in stays", k);
  });
  await row("H4", async (P) => {
    const sent = () => P.ev(`(writeSent(sentHere()), JSON.parse(localStorage.getItem("sb-host-sent-v1") ?? "[]").map((x) => x.id))`), own = (w) => P.until(`window.whose === "in" && localStorage.getItem("sb-hosts-owner") === ${J(w)}`, 8000);
    await own("ada"); await put(P, [["localStorage", "sb-host-sent-v1", [{ id: "m1", host: "h1", chat: CHAT, text: "a sent one", at: Date.now(), doubt: Date.now(), of: "ada" }]]]);
    await as(P, "bob"); await own("bob"); const l = [await sent()]; await later(P, 20); await as(P, "ada"); await own("ada"); l.push(await sent()); await later(P, 11); await as(P, "bob"); await own("bob"); l.push(await sent());
    ok(J(l) === J([["m1"], ["m1"], ["m1"]]), "H4: a message hidden on day 0, its account in on day 20, hidden again: on day 31 it's still here", l);
    await later(P, 31); await load(P); await own("bob"); ok(!(await sent()).length, "H4: …31 days after that it has gone");
  });
} finally { B.close?.(); server.stop(true); }
console.log(bad ? `${bad} of ${n} FAILED` : `all ${n} passed`);
process.exit(bad ? 1 : 0);
