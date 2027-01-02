// ci: web-runner order=613 runner=bun chrome
// Sign out names what it takes that isn't sent or saved (hostlink/going.ts), in headless Chromium with the real account
// control: text typed in files and notebooks that are closed, messages, answers, posts and notes. Stay has the focus and leaves all
// of it; where it can't be read, that's said. Where nobody pressed Sign out, text typed in an account's own files stays, for it alone.
//   CHROME=google-chrome bun web/workspace/test-sign-out-words.mjs [rows, as W1|W4]
import { join } from "node:path";
import { browser } from "../agents/a14-cases.mjs";
import { accountHash } from "../sync-protocol/protocol";
import { byOlder } from "./e2e/removed-by.ts";

const here = import.meta.dirname, J = JSON.stringify, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0, bad = 0;
const ok = (yes, what, more) => { n++; if (!yes) bad++; console.log(`${yes ? "ok  " : "FAIL"} ${what}${yes || more === undefined ? "" : "  " + J(more)}`); };
const b = await Bun.build({ entrypoints: [join(here, "test-sign-out-words-entry.ts")], target: "browser", format: "esm", define: { __SB_RELAYS__: "[]" } });
if (!b.success) throw new Error(b.logs.join("\n"));
const js = await b.outputs[0].text(), sessions = new Map(), log = [];
let serial = 0, slowOut = 0;
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 0, fetch: (r) => {
  const p = new URL(r.url).pathname, s = /\bs=(\w+)/.exec(r.headers.get("cookie") ?? "")?.[1], who = sessions.get(s);
  if (p === "/entry.js") return new Response(js, { headers: { "content-type": "text/javascript" } });
  if (p.startsWith("/as/")) { const id = `s${++serial}`; sessions.set(id, p.slice(4)); return new Response("in", { headers: { "set-cookie": `s=${id}; Path=/; HttpOnly` } }); }
  if (p === "/") return new Response(`<!doctype html><title>page</title><body><div id="acct"></div><script type="module" src="/entry.js"></script>`, { headers: { "content-type": "text/html" } });
  if (p === "/sagebrush-e2e.js") return new Response(`export const openSignOutEverywhere = (o) => { const d = document.createElement("dialog"); document.body.append(d); d.showModal(); o.leave(async () => { await o.forget(); window.forgot = true; return true; }); return d; };`, { headers: { "content-type": "text/javascript" } });
  if (p === "/auth/logout") { log.push(p); const end = () => { sessions.delete(s); return Response.json({ ok: true }); }; return slowOut ? new Promise((r) => setTimeout(() => r(end()), slowOut)) : end(); }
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
if (!only || only.test("O1")) {
  // (entries of a key chain, as far as this reads them: what each does, and who signed it; with the day of each, and when this browser saw each one)
  const D = 86_400_000, now = 1_000 * D, add = (id, by) => ({ body: { op: "add", device: { id } }, signer: { kind: "device", id: by } }), first = { body: { op: "genesis", device: { id: "a" } }, signer: { kind: "device", id: "a" } };
  const came = (id, op = "recover") => ({ body: { op, device: { id } }, signer: { kind: "recovery", id: "acct" } }), out = (by, who = "me") => ({ body: { op: "remove", remove: who }, signer: { kind: "device", id: by } });
  const is = (l, days, seen, more = {}) => byOlder({ entries: l.map((x) => J(x)), times: days.map((d) => (d === null ? null : now - d * D)), at: l.length - 1, device: "me", seen: seen && Object.fromEntries(Object.entries(seen).map(([k, d]) => [k, now - d * D])), now, ...more });
  const me = add("me", "a"), cases = {
    "the one that began the chain": [true, is([first, me, out("a")], [90, 80, 0], { a: 80 })],
    "one let in by it, 7 days before": [true, is([first, me, add("b", "a"), out("b")], [90, 80, 7, 0], { a: 80, b: 7 })],
    "…less than 7": [false, is([first, me, add("b", "a"), out("b")], [90, 80, 6.9, 0], { a: 80, b: 8 })],
    "…seen here less than 7 days before": [false, is([first, me, add("b", "a"), out("b")], [90, 80, 70, 0], { a: 80, b: 6.9 })],
    "…never seen here": [false, is([first, me, add("b", "a"), out("b")], [90, 80, 70, 0], { a: 80 })],
    "nothing of it kept here": [false, is([first, me, out("a")], [90, 80, 0], undefined)],
    "it was young as it did that, and that's long ago": [false, is([first, me, add("b", "a"), out("b")], [90, 80, 43, 40], { a: 80, b: 43 })],
    "no day of the removal": [false, is([first, me, out("a")], [90, 80, null], { a: 80 })],
    "a day of the removal that's still to come": [false, is([first, me, add("b", "a"), out("b")], [90, 80, 3, -30], { a: 80, b: 3 })],
    "no day of its own": [false, is([first, me, add("b", "a"), out("b")], [90, 80, null, 0], { a: 80, b: 70 })],
    "it came by the code 30 days before": [true, is([first, me, came("c"), out("c")], [90, 80, 30, 0], { a: 80, c: 30 })],
    "…less than 30": [false, is([first, me, came("c"), out("c")], [90, 80, 29, 0], { a: 80, c: 29 })],
    "one let in by such a one": [false, is([first, me, came("c"), add("b", "c"), out("b")], [90, 80, 29, 20, 0], { a: 80, c: 29, b: 20 })],
    "…once that's 30 days ago": [true, is([first, me, came("c"), add("b", "c"), out("b")], [90, 80, 31, 20, 0], { a: 80, c: 31, b: 20 })],
    "the removal of another": [false, is([first, me, out("a", "you")], [90, 80, 0], { a: 80 })],
    "an entry that isn't a removal": [false, is([first, me, { body: { op: "epoch" }, signer: { kind: "device", id: "a" } }], [90, 80, 0], { a: 80 })],
    "the recovery code's own": [false, is([first, me, { body: { op: "remove", remove: "me" }, signer: { kind: "recovery", id: "a" } }], [90, 80, 0], { a: 80 })],
    "one that isn't in the chain": [false, is([first, me, out("x")], [90, 80, 0], { x: 80 })],
    "a place past its end": [false, is([first, me, out("a")], [90, 80, 0], { a: 80 }, { at: 7 })],
  };
  for (const [what, [want, got]] of Object.entries(cases)) ok(got === want, `O1: removed by one that had been there for a while: ${want ? "yes" : "no"}: ${what}`, got);
}
const ada = await accountHash("ada"), bob = await accountHash("bob"), CHAT = "abcdefgh234567ab", OTHER = "bbcdefgh234567ab";
const put = (P, l, bound = ada) => P.ev(`(() => { ${bound ? `localStorage.setItem("sagebrush-myfiles-bound", ${J(bound)});` : ""} for (const [s, k, v] of ${J(l.map(([s, k, v]) => [s, k, typeof v === "string" ? v : J(v)]))}) window[s].setItem(k, v); return true; })()`);
const file = (place, path, id, v, s = "localStorage") => [s, s === "localStorage" ? "sb-host-file-kept:" + J([place, path, id]) : "sb-location-unsaved:" + J([place, path]), { text: "typed", base: null, at: Date.now(), ...(s === "localStorage" ? {} : { page: id }), ...v }];
const HOSTS = ["localStorage", "sb-hosts-v1", [{ id: "h1", name: "lab", key: "x", paired: 1 }]];
const signOut = (P) => P.ev(`(() => { document.querySelector(".sbacct-btn").click(); [...document.querySelectorAll(".sbacct-menu [role=menuitem]")].find((b) => b.textContent === "Sign out").click(); const d = document.querySelector("dialog.sbacct-ask"), says = [...d.querySelectorAll("p")].map((p) => p.textContent); d.querySelector(".sbacct-foot button:last-child").click(); return says; })()`);
const LOST = `document.querySelector("dialog.sbacct-lost[open]")`;
const asked = async (P) => (await (async () => { for (const end = Date.now() + 12000; Date.now() < end; await sleep(50)) { if (await P.ev(`!!${LOST}`)) return true; await goOn(P); } return false; })()) ? P.ev(`({ says: ${LOST}.querySelector("p").textContent, on: document.activeElement.textContent })`) : null;
// (a browser that is slow to say whether it has private links' keys asks about those first: gone on with)
const goOn = (P) => P.ev(`(() => { const d = [...document.querySelectorAll("dialog.sbacct-out[open]")].find((x) => !x.matches(".sbacct-lost") && /private links/.test(x.textContent)); [...(d?.querySelectorAll("button") ?? [])].find((b) => b.textContent === "Sign out")?.click(); return !!d; })()`);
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
  for (const [k, next] of [["C8", "bob"], ["C9", "ada"]]) await row(k, async (P) => {
    // (a tab asleep as ada signs out; the next one in types in a computer's file that isn't saved; then the tab wakes)
    const ID = "abcdefghijklmnopqrstuvwxyz", lab = (o) => [["localStorage", "sb-hosts-v1", [{ id: ID, name: "lab", key: "B".repeat(43), port: 9, paired: 1 }]], ["localStorage", "sb-hosts-owner", o]];
    await put(P, lab("ada")); const Q = await B.tab(); await Q.send("Page.addScriptToEvaluateOnNewDocument", { source: SLEEP }); await load(Q); await sleep(300);
    await signOut(P); await out(P); await sleep(300);
    await as(P, next); await sleep(300); await put(P, [...lab(next), file("machine:" + ID, "/srv/new.sh", "d-dddddddddddd", { text: "typed by " + next })]);
    const get = () => P.ev(`takeLeft("sb-location-unsaved:" + ${J(J(["machine:" + ID, "/srv/new.sh"]))}, "text") ?? null`), before = await kept(P);
    await Q.ev(`wake()`); await sleep(1500);
    const heard = await Q.ev(`heardAt`), left = await kept(P), aside = await P.ev(`aside()`);
    ok(before.length === 1 && left.length === 1 && !aside.length, `${k}: a tab hears late, ${next} typed in a computer's file since: it stays where it is`, { heard, before, left, aside, names: await P.ev(`Object.keys(localStorage).filter((x) => x.startsWith("sb-host-aside"))`), his: await get() });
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
    await signOut(P); for (const end = Date.now() + 5500; !log.length && Date.now() < end; await sleep(50)) { await goOn(P); await P.ev(`${LOST} && ([...${LOST}.querySelectorAll("button")].find((b) => b.textContent === "Sign out anyway")?.click(), true)`); } ok(log.length > 0, "V4: a tab without a storage of its own: the site is asked to sign out", log);
  });
  await row("V5", async (P) => {
    // (the computers are forgotten after the question has named the files on them)
    await put(P, [HOSTS, file("machine:h1", "/w/run.sh", "d-cccccccccccc", {})]);
    await P.ev(`(window.__sbAccountHooks = { asks: () => true, signOut: async (n, leave) => (await leave()) && (localStorage.removeItem("sb-hosts-v1"), true) }, true)`);
    await P.ev(`(document.querySelector(".sbacct-btn").click(), [...document.querySelectorAll(".sbacct-menu [role=menuitem]")].find((b) => b.textContent === "Sign out").click(), true)`);
    const q = await asked(P); await press(P, "Sign out anyway"); const again = await seen(P, `!!${LOST}`, 1500); ok(/run\.sh on lab/.test(q?.says) && !again && (await out(P)), "V5: the same files aren't asked about a second time once their computer is forgotten", [q, again]);
  });
  await row("V20", async (P) => {
    // (the browser doesn't answer about private links' keys at all)
    await put(P, [HOSTS, file("machine:h1", "/w/run.sh", "d-cccccccccccc", {})]);
    await P.ev(`(() => { const open = IDBFactory.prototype.open; window.links = 0; IDBFactory.prototype.open = function (...a) { if (a[0] !== "sagebrush-link-keys") return open.apply(this, a); window.links++; return new EventTarget(); }; return true; })()`);
    await signOut(P); const first = await seen(P, `/whether it has the keys of private links/.test(document.querySelector("dialog.sbacct-out[open]:not(.sbacct-lost)")?.textContent ?? "")`), before = log.length; const q = await asked(P);
    ok(first && !before && !log.length && /run\.sh on lab/.test(q?.says), "V20: where the browser can't say whether it has private links' keys that's asked first, and then what was typed is named", { first, before, q });
    await press(P, "Sign out anyway"); ok((await out(P)) && !(await kept(P)).length, "V20: …and then it signs out", await kept(P));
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
  await row("V21", async (P) => {
    // (the storage that all tabs share is full as the account is first seen here, so who it is can't be written; then the page loads again)
    await put(P, [HOSTS]); await P.ev(`(localStorage.removeItem("sb-hosts-owner"), sessionStorage.removeItem("sb-tab-of"), true)`);
    const { identifier } = await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `{ const set = Storage.prototype.setItem; window.refused = 0; Storage.prototype.setItem = function (k, v) { if (this === localStorage && String(v).length > (this.getItem(k)?.length ?? -1)) { window.refused++; throw new DOMException("full", "QuotaExceededError"); } return set.call(this, k, v); }; }` });
    await load(P); const [no, says, of] = await P.ev(`[window.refused, window.whose, localStorage.getItem("sb-hosts-owner")]`); await put(P, [...SESSION, file("machine:h1", "/w/only.sh", "d-dddddddddddd", {}, "sessionStorage")], null);
    const there = () => P.ev(`Object.entries(sessionStorage).filter(([k, v]) => k !== "sb-tab-of" && /my post|my note|only\\.sh/.test(k + v)).map(([k]) => k).sort()`), was = await there(); await load(P); const is = await there();
    ok(no > 0 && says === "in" && of === null && was.length >= 3 && J(is) === J(was), "V21: a full storage: who is here couldn't be written, and what is typed in the tab is there after the page loads again", { no, says, of, was, is });
    await P.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
  });
  await row("V7", async (P) => {
    // (the account has removed this browser, as it has read itself: what was typed for its computers goes, in another tab too;
    //  what is the person's in this browser stays, and so does what was typed for a computer of this browser alone)
    const A = (h) => ["localStorage", "sb-hosts-account-v1", { account: "ada", hosts: h, not: [] }], own = file("machine:h2", "/w/own.sh", "d-eeeeeeeeeeee", {});
    await owner(P, "ada"); const Q = await B.tab(); await load(Q); await owner(Q, "ada");
    await put(P, [["localStorage", "sb-hosts-v1", [{ id: "h1", name: "lab", key: "x", paired: 1 }, { id: "h2", name: "mine", key: "y", paired: 1 }]], A({ h1: { paired: 1, at: 1, by: "x" } }), ...mine, ...work, own]); await put(Q, [...SESSION, work[1]]);
    await P.ev(`(leaveAccount("ada", true), true)`); await Q.ev(`(forgetKept("h1"), true)`);
    // (a tab that hadn't heard of it yet has just set its words aside: they go as it does)
    for (const T of [P, Q]) await seen(T, `!aside().length`);
    const k = await kept(P), a = await P.ev(`aside()`), b = await Q.ev(`aside()`), rest = await P.ev(`[localStorage, sessionStorage].map((s) => JSON.stringify(Object.entries(s))).join()`), there = await Q.ev(`JSON.stringify(Object.entries(sessionStorage))`);
    ok(!a.length && !b.length && !/run\.sh|tab\.sh|my post|my new post|my note|my first words/.test(rest) && !/tab\.sh|my post|my note/.test(there), "V7: this browser was removed: what was typed for the account's computers is gone, in each tab", { a, b, rest, there });
    ok(k.length === 3 && k.some((x) => x.includes("own.sh")), "V7: …and the account's own files' text stays, and that of a computer of this browser alone", k);
    // (set apart a moment before that is read here)
    await P.ev(`(notRemoved(), true)`); await put(P, [["localStorage", "sb-host-early-v1", []], ["localStorage", "sb-hosts-v1", [{ id: "h1", name: "lab", key: "x", paired: 1 }, { id: "h2", name: "mine", key: "y", paired: 1 }]], A({ h1: { paired: 1, at: 1, by: "x" } }), ["localStorage", "sb-host-new-v1", [{ id: "host-new-1", host: "h1", sent: { id: "s9", text: "words for lab" } }]]]);
    await P.ev(`(forgetKept("h1"), true)`); const apart = await P.ev(`localStorage.getItem("sb-host-early-v1")`); await P.ev(`(leaveAccount("ada", true), true)`); const gone = await P.ev(`localStorage.getItem("sb-host-early-v1")`);
    ok(/words for lab/.test(apart) && !/words for lab/.test(gone), "V7: …and words for a new chat that were set apart before it was read here", { apart, gone });
    // (it follows the account's list again: as before)
    await P.ev(`(notRemoved(), true)`); await put(P, [SESSION[0]]); await P.ev(`(forgetKept("h1"), true)`); ok(J(await P.ev(`aside()`)) === J([["ada", "post"]]), "V7: …approved again, what is typed waits as before", await P.ev(`aside()`));
    await Q.send("Page.navigate", { url: "about:blank" });
  });
  const LISTED = [HOSTS, ["localStorage", "sb-hosts-account-v1", { account: "ada", hosts: { h1: { paired: 1, at: 1, by: "x" } }, not: [] }]], none = async (P) => J([await P.ev(`aside()`), await P.ev(`[sessionStorage.getItem("sb-host-board-drafts-v1"), sessionStorage.getItem("sb-host-note-drafts-v1")]`), await kept(P)]);
  await row("V22", async (P) => {
    // (a tab that is busy as another one reads the removal: it sets its words aside before it can know, and they go as it hears. One that is
    //  closed before that leaves them: they go as the next page begins. What isn't of the account's computers stays)
    const LIST = [["localStorage", "sb-hosts-v1", [{ id: "h1", name: "lab", key: "x", paired: 1 }, { id: "h2", name: "mine", key: "y", paired: 1 }]], ["localStorage", "sb-hosts-account-v1", { account: "ada", hosts: { h1: { paired: 1, at: 1, by: "x" } }, not: [] }]], until = (t) => `while (Date.now() < ${t}) {}`;
    await owner(P, "ada"); const Q = await B.tab(); await load(Q); await owner(Q, "ada"); await put(P, LIST); await put(Q, [...SESSION, file("machine:h1", "/w/tab.sh", "d-dddddddddddd", {}, "sessionStorage")]);
    const t = Date.now() + 1500, late = Q.ev(`(() => { ${until(t)} const knew = localStorage.getItem("sb-hosts-removed-v1") !== null; forgetKept("h1"); return [knew, aside().map((x) => x[1]).sort()]; })()`);
    await sleep(300); await P.ev(`(leaveAccount("ada", true), true)`); const [knew, set] = await late;
    const gone = await seen(Q, `!aside().length`) && await seen(P, `!aside().length`), left = [await none(P), await none(Q)];
    ok(!knew && J(set) === J(["note", "post"]) && gone && left.every((x) => !/my post|my note|tab\.sh|ada/.test(x)), "V22: a tab sets its words aside before it can know that this browser was removed: they go as it hears", { knew, set, gone, left });
    const apart = (of, what, name, v) => ["localStorage", "sb-host-aside-v1:" + J([of, what, name]), { at: Date.now(), v }], early = (of, text, host) => ({ chat: "", page: "apart", of, at: Date.now(), text, host });
    await put(P, [apart("ada", "post", "p1", { "h1/t1/text": "left post" }), apart("ada", "note", "n1", { "new h2": { description: "note for mine", body: "" } }), apart("bob", "post", "p2", { "h1/t1/text": "his post" }), ["localStorage", "sb-host-early-v1", [early("ada", "left words", "h1"), early("ada", "words for mine", "h2"), early("bob", "his words", "h1")]],
      ["sessionStorage", "sb-host-note-drafts-v1", { "new h2": { description: "typed since", body: "" } }]]);
    await Q.send("Page.navigate", { url: "about:blank" }); const was = J(await P.ev(`Object.entries({ ...localStorage, ...sessionStorage })`)); await load(P); await owner(P, "ada");
    const is = J(await P.ev(`Object.entries({ ...localStorage, ...sessionStorage })`));
    ok(["left post", "left words"].every((x) => was.includes(x) && !is.includes(x)), "V22: …one that was closed before it heard: they go as the next page begins", is);
    ok(["note for mine", "his post", "words for mine", "his words", "typed since"].every((x) => is.includes(x)), "V22: …what is another account's, or for a computer of this browser alone, stays", is);
  });
  await row("V23", async (P) => {
    // (the chats are taken out of this browser in another tab, whose word comes here by the channel while the storage is still seen as it was;
    //  then the storage's own words, one by one, and as the page does, a computer that is gone from the list is forgotten. In one record are
    //  words that say whose they are and some of an older page that don't)
    await owner(P, "ada"); const Q = await B.tab(); await load(Q); await owner(Q, "ada");
    const { identifier } = await Q.send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const S = Storage.prototype, { getItem: get, setItem: set, removeItem: del } = S, add = window.addEventListener, hear = [], news = []; let old = null;
      S.getItem = function (k) { return old && this === localStorage && old.has(k) ? old.get(k) : get.call(this, k); };
      S.setItem = function (k, v) { if (this === localStorage) old?.delete(k); return set.call(this, k, v); };
      S.removeItem = function (k) { if (this === localStorage) old?.delete(k); return del.call(this, k); };
      window.addEventListener = function (t, f, o) { if (t !== "storage") return add.call(this, t, f, o); hear.push(f); };
      add.call(window, "storage", (e) => { if (old && e.storageArea === localStorage) news.push(e); else for (const f of [...hear]) f.call(window, e); });
      add.call(window, "sb-hosts-forgotten", () => { window.told = (window.told ?? 0) + 1; });
      window.holdStorage = () => { old = new Map(Object.keys(localStorage).map((k) => [k, get.call(localStorage, k)])); return old.size; };
      window.news = () => news.map((e) => e.key);
      window.showStorage = () => { for (const e of news.splice(0)) { old.delete(e.key); for (const f of [...hear]) f.call(window, e); if (e.key === "sb-hosts-v1") forgetKept("h1"); } old = null; return true; }; })()` });
    await load(Q); await owner(Q, "ada");
    await put(P, [HOSTS, ["localStorage", "sb-host-chat-lists-v1", { h1: [{ id: CHAT }, { id: OTHER }] }], ["localStorage", "sagebrush-agents-drafts-v1", { [CHAT]: "my words", ["of:" + CHAT]: of("ada", "my words"), [OTHER]: "older words" }], ["localStorage", "sb-host-answers-v1", { [`${CHAT}/q1`]: { text: "my answer", picks: [], asked: "", at: 1, of: "ada" }, [`${OTHER}/q1`]: { text: "older answer", picks: [], asked: "", at: 1 } }]]);
    await seen(Q, `/older answer/.test(localStorage.getItem("sb-host-answers-v1"))`); await Q.ev(`holdStorage()`); await P.ev(`forgetHosts().then(() => true)`);
    const words = /my words|older words|my answer|older answer/, first = await seen(Q, `window.told > 0 && news().includes("sb-hosts-forget")`), before = J(await P.ev(`Object.entries({ ...localStorage })`)); await Q.ev(`showStorage()`);
    await sleep(300); const after = [await P.ev(`Object.entries({ ...localStorage })`), await Q.ev(`Object.entries({ ...localStorage, ...sessionStorage })`)].map(J);
    ok(first && !words.test(before) && after.every((x) => !words.test(x)), "V23: the chats are removed in another tab, and this one sees the storage late: nothing typed for them comes back, whoever's it says it is", { first, before, after });
    await Q.send("Page.removeScriptToEvaluateOnNewDocument", { identifier }); await Q.send("Page.navigate", { url: "about:blank" });
  });
  await row("V8", async (P) => {
    // (two tabs each read the removal, the second once the account's list of computers is gone here)
    await owner(P, "ada"); const Q = await B.tab(); await load(Q); await owner(Q, "ada"); await put(P, LISTED); await put(Q, SESSION);
    await P.ev(`(leaveAccount("ada", true), true)`); await sleep(300); await Q.ev(`(leaveAccount("ada", true), true)`); const at = await none(Q); await Q.ev(`(forgetKept("h1"), true)`);
    const q = await none(Q); ok([at, q].every((x) => !/my post|my note|ada/.test(x)), "V8: removed, and two tabs have each read it: nothing of it is left in the second either", { at, q });
    await Q.send("Page.navigate", { url: "about:blank" });
  });
  await row("V14", async (P) => {
    // (removed, but not by one that had been there for a while: two tabs, and nothing goes)
    await owner(P, "ada"); const Q = await B.tab(); await load(Q); await owner(Q, "ada"); await put(P, [...LISTED, file("machine:h1", "/w/run.sh", "d-cccccccccccc", {})]); await put(Q, SESSION);
    await P.ev(`(leaveAccount("ada"), true)`); await sleep(300); await Q.ev(`(leaveAccount("ada"), forgetKept("h1"), true)`);
    const aside = (await Q.ev(`aside()`)).filter((x) => x[0] === "ada").map((x) => x[1]).sort(), shown = await Q.ev(`[sessionStorage.getItem("sb-host-board-drafts-v1"), sessionStorage.getItem("sb-host-note-drafts-v1")].join()`), file1 = (await kept(P)).filter((k) => k.includes("run.sh")).length + (await P.ev(`aside()`)).filter((x) => x[1] === "file").length;
    const said = [await P.ev(`localStorage.getItem("sb-hosts-removed-v1")`), await P.ev(`letGo.length`), await Q.ev(`letGo.length`)];
    ok(J(aside) === J(["file", "note", "post"]) && !/my post|my note/.test(shown) && file1 === 1 && J(said) === J([null, 0, 0]), "V14: removed by a browser that's new: a post, a note and a file's text wait here, out of sight, and no tab is told to let go", { aside, shown, file1, said });
    await Q.send("Page.navigate", { url: "about:blank" });
  });
  await row("V9", async (P) => {
    // (signed out by the removal, and another account was in: its words wait meanwhile, and go as it reads the removal itself)
    await owner(P, "ada"); await put(P, [...LISTED, ...SESSION, file("machine:h1", "/w/run.sh", "d-cccccccccccc", {}), ["localStorage", "sb-host-early-v1", [{ chat: CHAT, page: "p", of: "ada", at: Date.now(), text: "hers" }]], ["localStorage", "sb-host-sent-v1", [{ of: "ada", host: "h1", chat: CHAT, id: "s1", at: Date.now(), text: "sent" }, { of: "cy", host: "h1", chat: CHAT, id: "s2", at: Date.now(), text: "cys" }]]]);
    await as(P, "bob"); await owner(P, "bob"); const n = (await P.ev(`(leaveAccount("ada", true), aside())`)).filter((x) => x[0] === "ada").length;
    ok(n === 3, "V9: nothing of it goes while another account is the one here", n);
    await as(P, "ada"); await owner(P, "ada"); await sleep(300); const back = await none(P);
    await P.ev(`(leaveAccount("ada", true), true)`); const now = await none(P), rest = await P.ev(`[localStorage.getItem("sb-host-early-v1"), localStorage.getItem("sb-host-sent-v1")].join()`);
    ok(/my post/.test(back) && /run\.sh/.test(back) && !/my post|my note|run\.sh|"ada"/.test(now) && !/hers|"sent"/.test(rest) && /cys/.test(rest), "V9: put back as it's in again, all of it goes as it reads the removal; another account's stays", { back, now, rest });
  });
  await row("V10", async (P) => {
    // (after the removal a computer is paired here again by its link)
    const id = "abcdefgh234567abcdefgh2345", h = { id, name: "lab", key: "k".repeat(43), port: 4000, paired: 1 };
    await owner(P, "ada"); await put(P, [["localStorage", "sb-hosts-v1", [h]], ["localStorage", "sb-hosts-account-v1", { account: "ada", hosts: { [id]: { paired: 1, at: 1, by: "x" } }, not: [] }]]);
    await P.ev(`(leaveAccount("ada", true), true)`); const yes = await P.ev(`keepHost(${J({ ...h, paired: 2 })})`);
    await put(P, [["sessionStorage", "sb-host-board-drafts-v1", { [id + "/t1/text"]: "since" }]]); await P.ev(`(forgetKept(${J(id)}), true)`); const a = await P.ev(`aside()`);
    ok(yes && J(a) === J([["ada", "post"]]), "V10: what is typed for a computer paired here since waits, as anywhere else", { yes, a });
  });
  for (const [V, f, its1] of [["V11", "nb.ipynb", "notebook"], ["V13", "draw.board.json", "whiteboard"]]) await row(V, async (P) => {
    // (a notebook, and a whiteboard, on a computer, text typed in it that isn't saved: in this tab, and kept for after one is closed; and
    //  the same in My files. First the account's list only has that computer no more)
    const on = (place, v) => [file(place, `/w/${f}`, `d-${"g".repeat(12)}`, v), file(place, `/w/tab-${f}`, `d-${"j".repeat(12)}`, v, "sessionStorage")], its = async (X, place) => (await kept(X)).filter((k) => k.includes(place)).length;
    await owner(P, "ada"); const Q = await B.tab(); await load(Q); await owner(Q, "ada");
    await put(P, [...LISTED, ...on("machine:h1", {}), ...on("browser", { of: ada })]); await put(Q, [...SESSION, ...on("machine:h1", {}).filter((x) => x[0] === "sessionStorage")]);
    await P.ev(`(localStorage.setItem("sb-hosts-v1", "[]"), true)`); await sleep(300);
    ok((await its(P, "machine:h1")) === 2 && (await its(Q, "machine:h1")) === 2 && !(await Q.ev(`letGo.length`)), `${V}: a computer that's only missing here takes nothing typed with it`, [await kept(P), await kept(Q)]);
    await put(P, LISTED); await P.ev(`(leaveAccount("ada", true), true)`); await sleep(300);
    const p = await kept(P), q = await none(Q), said = [await P.ev(`letGo[0]`), await Q.ev(`letGo[0]`)];
    ok(!/machine:h1/.test(J(p)) && !/machine:h1|my post|my note/.test(q), `${V}: removed: an unsaved ${its1}'s text on the account's computer goes, in the other tab by itself`, { p, q });
    ok((await its(P, "browser")) === 2, `${V}: …and that of a ${its1} of My files stays`, p);
    ok(J(said) === J([["machine:h1", "machine:h2"], ["machine:h1", "machine:h2"]]), `${V}: …and what is open in each tab is told of whose files, not of this browser's own`, said);
    await Q.send("Page.navigate", { url: "about:blank" });
  });
  // (.tex files: what the LaTeX editor keeps till it's in the file, small and large, each found by its account, its place and its path)
  const draft = `(async () => {
      const id = async (of, place, path) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(of + "\\0" + place + "\\0" + path)))].map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 16);
      const one = async (of, place, path, n, text) => ({ fid: await id(of, place, path), writerId: String(n).repeat(32), gen: 1, path, baseRev: 1, text, t: 1 });
      const db = await new Promise((r, no) => { const q = indexedDB.open("sagebrush-tex-drafts", 1); q.onupgradeneeded = () => q.result.createObjectStore("drafts", { keyPath: ["fid", "writerId"] }); q.onsuccess = () => r(q.result); q.onerror = no; });
      const ls = (d) => localStorage.setItem("sb-tex-draft:" + d.fid + ":" + d.writerId, JSON.stringify(d)), big = (d) => new Promise((r, no) => { const t = db.transaction("drafts", "readwrite"); t.objectStore("drafts").put(d); t.oncomplete = r; t.onerror = no; });
      ls(await one("${ada}", "machine:h1", "/w/a.tex", 1, "hers")); await big(await one("${ada}", "machine:h1", "/w/b.tex", 2, "hers, large"));
      ls(await one("${ada}", "browser", "/a.tex", 3, "her My files")); await big(await one("${ada}", "browser", "/b.tex", 4, "her My files, large"));
      ls(await one("another", "machine:h1", "/w/a.tex", 5, "somebody else's")); ls(await one("${ada}", "machine:h9", "/w/a.tex", 6, "a computer not of the list"));
      db.close(); return true;
    })()`, texts = async (P) => J(await P.ev(`(async () => { const l = Object.keys(localStorage).filter((k) => k.startsWith("sb-tex-draft:")).map((k) => JSON.parse(localStorage.getItem(k)).text), db = await new Promise((r) => { const q = indexedDB.open("sagebrush-tex-drafts"); q.onsuccess = () => r(q.result); }); const b = await new Promise((r) => { const q = db.transaction("drafts").objectStore("drafts").getAll(); q.onsuccess = () => r(q.result.map((d) => d.text)); }); db.close(); return [...l, ...b].sort(); })()`));
  const ALL6 = ["hers", "hers, large", "her My files", "her My files, large", "somebody else's", "a computer not of the list"].sort();
  await row("V12", async (P) => {
    await owner(P, "ada");
    await put(P, LISTED); await P.ev(draft); const before = await texts(P);
    await P.ev(`(leaveAccount("ada"), true)`); await sleep(300); const left = await texts(P);
    ok(before === J(ALL6) && left === before, "V12: a browser that only lost the list keeps what was typed in a computer's .tex", { before, left });
    await put(P, LISTED); await P.ev(`(leaveAccount("ada", true), true)`); await sleep(500); const now = await texts(P);
    ok(now === J(ALL6.filter((x) => !/^hers/.test(x))), "V12: removed: what was typed in the .tex files of the account's computers goes, small and large; My files', another account's and what can't be told stay", now);
  });
  await row("T1", async (P) => {
    await put(P, [HOSTS]); await P.ev(draft); const before = await texts(P); await signOut(P); const q = await asked(P);
    ok(q?.says === 'Signing out deletes what isn\'t sent or saved yet: what you last typed in "a.tex on lab" and "b.tex on lab". To keep it, stay, and send or save it first.', "T1: what was typed in a computer's .tex files is named, small and large; My files', another account's and what can't be told aren't", q);
    await press(P, "Stay"); await sleep(300); ok(before === J(ALL6) && (await texts(P)) === before && !log.length, "T1: …told to stay, all of it is there", log);
    await P.ev(`(() => { const k = Object.keys(localStorage).find((k) => localStorage.getItem(k).includes('"hers"')), d = JSON.parse(localStorage.getItem(k)); d.writerId = "7".repeat(32); d.text = "typed since"; d.t = Date.now() + 60000; localStorage.setItem("sb-tex-draft:" + d.fid + ":" + d.writerId, JSON.stringify(d)); return true; })()`);
    await signOut(P); await asked(P); await press(P, "Sign out anyway"); const gone = await out(P), left = await texts(P);
    ok(gone && left === J([...ALL6.filter((x) => !/^hers/.test(x)), "typed since"].sort()), "T1: …told to go on, what was named goes as it signs out; the rest stays, and what was typed once it had begun", left);
  });
  await row("T2", async (P) => {
    await put(P, [HOSTS]); await P.ev(draft); const before = await texts(P); await P.ev(`(() => { const o = IDBDatabase.prototype.transaction; IDBDatabase.prototype.transaction = function (s, ...a) { if (s === "drafts" && window.shutDb) throw new Error("no"); return o.call(this, s, ...a); }; window.shutDb = true; return true; })()`);
    await signOut(P); const q = await asked(P); ok(/^This browser can't tell whether it still holds messages/.test(q?.says) && q.on === "Stay" && !log.length, "T2: the large drafts can't be read: that's said, with Stay in front", q);
    await press(P, "Stay"); await P.ev(`(window.shutDb = false, true)`); ok((await texts(P)) === before, "T2: …and nothing goes without a yes", log);
  });
  await row("T3", async (P) => {
    // (the database of the large ones never answers)
    await put(P, [HOSTS]); await P.ev(`(() => { const o = IDBFactory.prototype.open; IDBFactory.prototype.open = function (n, ...a) { if (n === "sagebrush-tex-drafts") return new EventTarget(); return o.call(this, n, ...a); }; return true; })()`);
    await signOut(P); const q = await asked(P); ok(/^This browser can't tell whether it still holds messages/.test(q?.says), "T3: the large drafts never answer: that's said", q);
    await press(P, "Sign out anyway"); ok(await out(P), "T3: …told to go on, it signs out all the same", log);
  });
  await row("T4", async (P) => {
    // (typed in another tab while the question stands)
    const meant = (path, n, text) => P.ev(`(async () => { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("${ada}\\0machine:h1\\0${path}")), fid = [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 16), writerId = "${n}".repeat(32); localStorage.setItem("sb-tex-draft:" + fid + ":" + writerId, JSON.stringify({ fid, writerId, gen: 1, path: "${path}", baseRev: 1, text: "${text}", t: Date.now() })); return true; })()`);
    const says = (l) => `Signing out deletes what isn't sent or saved yet: what you last typed in ${l}. To keep it, stay, and send or save it first.`;
    await put(P, [HOSTS, file("machine:h1", "/srv/first.sh", "d-aaaaaaaaaaaa", {})]); await P.ev(draft); await signOut(P); const q = await asked(P);
    await meant("/w/new.tex", 9, "as it stood"); await put(P, [file("machine:h1", "/srv/second.sh", "d-bbbbbbbbbbbb", {}), file("browser", "/third.py", "d-cccccccccccc", { of: ada })]);
    await P.ev(`(${LOST}.dataset.first = "1", true)`); await press(P, "Sign out anyway"); await seen(P, `!!${LOST} && !${LOST}.dataset.first`, 12000); const q2 = await asked(P);
    ok(q?.says === says('"a.tex on lab", "b.tex on lab" and "first.sh on lab"') && q2?.says === says('"a.tex on lab", "b.tex on lab", "first.sh on lab", "new.tex on lab", "second.sh on lab" and 1 more file') && q2.on === "Stay" && !log.length, "T4: what was typed elsewhere while the question stood is asked about once more, all of it named, before anything goes", [q, q2, log]);
    await press(P, "Sign out anyway"); const gone = await out(P), left = [await texts(P), await kept(P)];
    ok(gone && J(left) === J([J(ALL6.filter((x) => !/^hers/.test(x)).sort()), []]), "T4: …confirmed, it signs out, and what was named is gone", left);
  });
  await row("T5", async (P) => {
    // (…and the last look is the limit: what comes after it, before the sign-out is under way, was named nowhere and stays)
    await put(P, [HOSTS, file("machine:h1", "/srv/first.sh", "d-aaaaaaaaaaaa", {})]); await signOut(P); await asked(P);
    await P.ev(`(() => { const o = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (String(v).includes('"saw":') && !window.late) { window.late = 1; const at = JSON.parse(v).saw + 1; o.call(localStorage, "sb-host-file-kept:" + JSON.stringify(["browser", "/late.py", "d-dddddddddddd"]), JSON.stringify({ text: "late", base: null, at, of: ${J(ada)} })); } return o.call(this, k, v); }; return true; })()`);
    await press(P, "Sign out anyway"); await out(P); const left = await kept(P);
    ok(J(left) === J(["sb-host-file-kept:" + J(["browser", "/late.py", "d-dddddddddddd"])]), "T5: what is typed after the last look stays, for its account", left);
  });
  await row("T7", async (P) => {
    // (…in a computer's file too, which doesn't say whose it is: another account that has the same computer isn't named it or offered it.
    //  In the tab that signs out, and in another one)
    const ID = "abcdefghijklmnopqrstuvwxyz", lab = (o) => [["localStorage", "sb-hosts-v1", [{ id: ID, name: "lab", key: "B".repeat(43), port: 9, paired: 1 }]], ["localStorage", "sb-hosts-owner", o]], offered = (T, name) => T.ev(`takeLeft("sb-location-unsaved:" + ${J(J(["machine:" + ID, name]))}, "text") ?? null`);
    await put(P, [...lab("ada"), file("machine:" + ID, "/srv/first.sh", "d-aaaaaaaaaaaa", {})]); const Q = await B.tab(); await load(Q); await signOut(P); await asked(P);
    await put(Q, [file("machine:" + ID, "/srv/tab.sh", "d-eeeeeeeeeeee", { text: "late in the tab", at: Date.now() + 60_000 }, "sessionStorage")]);
    await P.ev(`(() => { const o = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (String(v).includes('"saw":') && !window.late) { window.late = 1; const at = JSON.parse(v).saw + 1; o.call(localStorage, "sb-host-file-kept:" + JSON.stringify(["machine:${ID}", "/srv/late.sh", "d-dddddddddddd"]), JSON.stringify({ text: "late words", base: null, at })); } return o.call(this, k, v); }; return true; })()`);
    await press(P, "Sign out anyway"); const gone = await out(P); await sleep(1200);
    const left = await kept(P), tab = await kept(Q), aside = await P.ev(`aside()`);
    ok(gone && !left.length && !tab.length && aside.length >= 1 && aside.every((x) => J(x) === J(["ada", "file"])), "T7: typed in a computer's file after the last look: set aside for its account, in both tabs", { left, tab, aside });
    await as(P, "bob"); await P.until(`window.whose === "in"`, 6000); await put(P, lab("bob"), bob); await load(P); await sleep(500);
    const g = await P.ev(`goingHere()`), his = await offered(P, "/srv/late.sh"); ok(!g?.files.length && g?.others === true && his === null, "T7: …another account with the same computer isn't named it or offered it", { g, his });
    await as(P, "ada"); await put(P, lab("ada")); await load(P); await sleep(700);
    const back = await offered(P, "/srv/late.sh"); ok(/late words/.test(J(back)), "T7: …and its own account is, once it's signed in again", { back, left: await kept(P) });
    await Q.send("Page.navigate", { url: "about:blank" });
  });
  await row("T6", async (P) => {
    // (the other tabs are told the time of the last look, not that of the press: here no two looks at the clock are the same)
    await put(P, [HOSTS, file("machine:h1", "/srv/first.sh", "d-aaaaaaaaaaaa", {})]); const Q = await B.tab();
    // (told that a sign-out begins, a tab may load itself again, and misses what is said meanwhile: each page of both listens)
    const hears = `new BroadcastChannel("sagebrush-hosts-forget").addEventListener("message", (e) => { sessionStorage.heard = (sessionStorage.heard ?? "") + e.data + "|"; })`, said = async () => (await Promise.all([P, Q].map((x) => x.ev(`sessionStorage.heard ?? ""`).catch(() => "")))).join("|").split("|").filter((x) => x.startsWith("out "));
    for (const x of [P, Q]) await x.send("Page.addScriptToEvaluateOnNewDocument", { source: hears }); await P.ev(`(${hears}, true)`); await load(Q);
    await P.ev(`(() => { const now = Date.now.bind(Date); let n = 0; Date.now = () => now() + n++; const o = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (String(v).includes('"saw":')) window.mark = JSON.parse(v); return o.call(this, k, v); }; window.marked = () => window.mark; return true; })()`);
    await signOut(P); await asked(P); await P.ev(`(addEventListener("pagehide", () => sessionStorage.setItem("mark", JSON.stringify(window.mark))), true)`); await press(P, "Sign out anyway"); await out(P);
    for (const t = Date.now(); !(await said()).length && Date.now() - t < 8000; ) await sleep(50);
    const mark = await P.ev(`window.mark ?? JSON.parse(sessionStorage.getItem("mark"))`), heard = await said();
    ok(mark?.saw < mark?.at && heard.length > 0 && heard.every((x) => Number(x.split(" ")[1]) === mark.saw), "T6: …and so is every other tab told it: the time of that look, not of the press", { mark, heard }); await Q.send("Page.navigate", { url: "about:blank" });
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
    // (a post and a note written in another tab, which the question here can't know)
    const Q = await B.tab(); await load(Q); await Q.until(`window.whose === "in"`, 6000); await put(Q, [["sessionStorage", "sb-host-board-drafts-v1", { "h1/t1/text": "written over there" }], ["sessionStorage", "sb-host-note-drafts-v1", { "h1/n1": { description: "", body: "noted over there" } }]]);
    await put(P, [file("browser", "/a.py", "d-aaaaaaaaaaaa", { of: ada })]); await signOut(P); const q = await asked(P); ok(!!q && !/post|note/.test(q.says), "W9: a post and a note in another tab aren't known to the question", q);
    await press(P, "Sign out anyway"); await out(P); await seen(P, `aside().filter(([, what]) => /^(post|note)$/.test(what)).length === 2`); // (what another tab stores is seen here a moment later)
    await as(P, "ada"); await P.until(`window.whose === "in"`, 6000); await sleep(300); const g = await P.ev(`goingHere()`);
    ok(g?.posts === 1 && g.notes === 1 && !g.files.length, "W9: …so they aren't deleted: both are there again for their account, and what was named isn't", g); await Q.send("Page.navigate", { url: "about:blank" });
  });
  await row("W10", async (P) => {
    // (files open in another tab, typed in there: the first two while the storage all tabs share has room, the others once it has none)
    const Q = await B.tab(), OPEN = "sb-location-unsaved:", ID = "abcdefghijklmnopqrstuvwxyz", at = (place, path) => OPEN + J([place, path]), keep = (place, path) => Q.ev(`(keepText(${J(at(place, path))}, { text: ${J("words of " + path + " ")} + "x".repeat(6000), base: null }), true)`);
    await put(P, [["localStorage", "sb-hosts-v1", [{ id: ID, name: "lab", key: "B".repeat(43), port: 9, paired: 1 }]], ["localStorage", "sb-hosts-owner", "ada"]], ada); await load(Q); await Q.until(`window.whose === "in"`, 6000);
    await keep("browser", "/room.py"); await keep("machine:" + ID, "/room.sh");
    await Q.ev(`(() => { for (let n = 1 << 20; n > 2000; n >>= 1) for (let i = 0; i < 20; i++) try { localStorage.setItem("fill" + n + "-" + i, "x".repeat(n)); } catch { break; } return true; })()`);
    await keep("browser", "/full.py"); await keep("machine:" + ID, "/full.sh");
    const tab = () => Q.ev(`Object.keys(sessionStorage).filter((k) => k.startsWith(${J(OPEN)})).map((k) => JSON.parse(k.slice(${OPEN.length}))[1]).sort()`), shared = async () => (await kept(P)).map((k) => JSON.parse(k.slice(k.indexOf("[")))[1]).sort();
    // (what one tab stores the other sees a moment later)
    const sees = (...names) => seen(P, `${J(names)}.every((n) => Object.keys(localStorage).some((k) => k.startsWith("sb-host-file-kept:") && k.includes(n)))`), all = (T) => T.ev(`[Object.keys(localStorage).filter((k) => !k.startsWith("fill")), Object.keys(sessionStorage), aside()]`);
    await sees("/room.py", "/room.sh"); const was = [await tab(), await shared()]; ok(J(was) === J([["/full.py", "/full.sh", "/room.py", "/room.sh"], ["/room.py", "/room.sh"]]), "(W10: all four in that tab, two in the storage all tabs share)", was);
    await signOut(P); const q = await asked(P); ok(/room\.py/.test(q?.says) && /room\.sh/.test(q.says) && !/full/.test(q.says), "W10: text that only another tab has isn't known to the question", q);
    await press(P, "Sign out anyway"); await out(P); await sleep(700);
    const left = [await tab(), (await Q.ev("aside()")).filter(([, what]) => what === "file")];
    ok(J(left) === J([["/full.py"], [["ada", "file"]]]), "W10: …so it stays, for its account; what was named has gone from that tab too", left);
    await P.ev(`(Object.keys(localStorage).filter((k) => k.startsWith("fill")).forEach((k) => localStorage.removeItem(k)), true)`);
    await as(Q, "bob"); await Q.until(`window.whose === "in"`, 6000); await sleep(300);
    await put(Q, [], bob); const other = await Q.ev(`(async () => { const g = await goingHere(), seen = async (k) => (await takeLeft(k, "text"))?.text.slice(0, 20) ?? null; return { files: g?.files.length, others: g?.others, open: [await seen(${J(at("browser", "/full.py"))}), await seen(${J(at("machine:" + ID, "/full.sh"))})], shared: Object.keys(localStorage).filter((k) => k.startsWith("sb-host-file-kept:")).length, aside: aside() }; })()`);
    ok(J(other) === J({ files: 0, others: true, open: [null, null], shared: 0, aside: [["ada", "file"]] }), "W10: …another account signed in there: neither is offered or named to it", other);
    await as(Q, "ada"); await Q.until(`window.whose === "in"`, 6000); await sleep(300); await put(Q, [], ada); const late = !(await sees("/full.sh")), back = [await tab(), await shared()];
    ok(back[0].includes("/full.py") && back[1].includes("/full.sh") && !/room/.test(J(back)), "W10: …signed in again: both are there, and nothing of what was named", { back, late, P: await all(P), Q: await all(Q) }); await Q.send("Page.navigate", { url: "about:blank" });
  });
  for (const [k, what, before, size] of [["W12", "over 512 KB", [], 600], ["W13", "one more than the 1 MB kept in all", [450, 450], 300]]) await row(k, async (P) => {
    // (typed in another tab, kept as the file's view does: in the tab, and beside it where there's room)
    await P.until(`localStorage.getItem("sb-hosts-owner") === "ada"`, 8000); const Q = await B.tab(); await put(P, []); await load(Q); await Q.until(`window.whose === "in"`, 8000);
    const type = (path, kb) => Q.ev(`(async () => { const k = "sb-location-unsaved:" + JSON.stringify(["browser", ${J(path)}]), v = { text: "x".repeat(${kb} * 1024), base: null, old: 0 }; keepFile(k, v, keepInTab(k, v)); await new Promise((r) => setTimeout(r, 900)); return [fileUnkept(k), sessionStorage.getItem(k)?.length ?? 0]; })()`);
    const was = []; for (const [i, kb] of before.entries()) was.push(await type(`/room${i}.py`, kb));
    const long = await type("/long.py", size), has = (T) => T.ev(`[...new Set(Object.keys(sessionStorage).concat(Object.keys(localStorage)).filter((k) => /(room\\d|long)\\.py/.test(k)).map((k) => k.replace(/.*\\/(\\w+\\.py).*/, "$1")))].sort().join()`);
    await signOut(P); const q = before.length ? await asked(P) : null; if (q) await press(P, "Sign out anyway"); await out(P); await sleep(1500);
    const left = await has(Q), size2 = await Q.ev(`sessionStorage.getItem('sb-location-unsaved:["browser","/long.py"]')?.length ?? 0`);
    ok(!!long[0] && was.every((x) => !x[0]) && left === "long.py" && size2 > size * 1024 && !/long/.test(q?.says ?? ""), `${k}: a text ${what}, which only another tab has: it stays there, for its account; what was named goes`, { long, was, left, size2, says: q?.says });
    await as(Q, "ada"); await load(Q); await sleep(1500); const g = await Q.ev(`goingHere().then((g) => g?.files.map((f) => f.name).join())`);
    ok(g === "long.py", `${k}: …and its account has it again`, g); await Q.send("Page.navigate", { url: "about:blank" });
  });
  await row("W14", async (P) => {
    // (typed in another tab, past what is kept for all tabs, and that tab's own storage takes the text and then no more: not even the mark)
    await P.until(`localStorage.getItem("sb-hosts-owner") === "ada"`, 8000); const Q = await B.tab(); await put(P, []); await load(Q); await Q.until(`window.whose === "in"`, 8000);
    const KEY = 'sb-location-unsaved:["browser","/long.py"]', was = await Q.ev(`(async () => { const o = Storage.prototype.setItem; window.refused = 0; Storage.prototype.setItem = function (k, v) { if (this === sessionStorage && String(v).includes('"only":1')) { window.refused++; throw new DOMException("full", "QuotaExceededError"); } return o.call(this, k, v); }; const k = ${J(KEY)}, v = { text: "x".repeat(600 * 1024), base: null, old: 0 }; keepFile(k, v, keepInTab(k, v)); await new Promise((r) => setTimeout(r, 900)); return [window.refused > 0, JSON.parse(sessionStorage.getItem(k))?.only ?? null, fileUnkept(k) !== ""]; })()`);
    await signOut(P); await out(P); await sleep(1500); const left = await Q.ev(`sessionStorage.getItem(${J(KEY)})?.length ?? 0`);
    ok(J(was) === J([true, null, true]) && left > 600 * 1024, "W14: a text only another tab has, and no room there to say so: it stays all the same", { was, left });
    await as(Q, "bob"); await Q.until(`window.whose === "in"`, 6000); await put(Q, [], bob); const g = await Q.ev(`(async () => { const g = await goingHere(); return [g?.files.length, g?.others, (await takeLeft(${J(KEY)}, "text")) === null]; })()`);
    ok(J(g) === J([0, true, true]), "W14: …another account signed in there: it isn't offered or named to it", g); await Q.send("Page.navigate", { url: "about:blank" });
  });
  // (a tab told to miss another tab's word: by both ways it comes, in the page it has now, or in each: a page being loaded hears none)
  const MISS = `(() => { const C = BroadcastChannel, no = (w) => (window.misses || sessionStorage.getItem("zz-misses") === "all") && /^(forget|out) /.test(w ?? "") && (sessionStorage.setItem("zz-words", JSON.stringify([...new Set([...JSON.parse(sessionStorage.getItem("zz-words") ?? "[]"), w])])), true);
    window.BroadcastChannel = class extends C { set onmessage(f) { super.onmessage = (e) => { if (!no(e.data)) f(e); }; } };
    window.addEventListener("storage", (e) => { if (e.key === "sb-hosts-forget" && no(e.newValue)) e.stopImmediatePropagation(); }, true);
    const now = Date.now; Date.now = () => now() - Number(localStorage.getItem("zz-back") ?? 0); })()`;
  const typeIn = (T, path, kb, place = "browser") => T.ev(`(async () => { const k = "sb-location-unsaved:" + JSON.stringify([${J(place)}, ${J(path)}]), v = { text: "x".repeat(${kb} * 1024), base: null, old: 0 }; keepFile(k, v, keepInTab(k, v)); await new Promise((r) => setTimeout(r, 900)); return [fileUnkept(k), sessionStorage.getItem(k)?.length ?? 0]; })()`);
  const keeps = (T) => T.ev(`[...new Set(Object.keys(sessionStorage).concat(Object.keys(localStorage)).filter((k) => /^sb-(location-unsaved|host-file-kept):/.test(k)).map((k) => k.replace(/.*\\/(\\w+\\.\\w+).*/, "$1")))].sort().join()`);
  const gives = (T) => T.ev(`goingHere().then((g) => g?.files.map((f) => f.name).sort().join())`), blank = (T) => T.send("Page.navigate", { url: "about:blank" });
  const second = async (P) => { await P.until(`localStorage.getItem("sb-hosts-owner") === "ada"`, 8000); const Q = await B.tab(); for (const T of [P, Q]) await T.send("Page.addScriptToEvaluateOnNewDocument", { source: MISS }); await put(P, []); await load(P); await load(Q); await Q.until(`window.whose === "in"`, 8000); return Q; };
  const leaves = async (P) => { await signOut(P); const q = (await seen(P, `!!${LOST} || window.state === "out"`, 12000)) && (await P.ev(`${LOST}?.querySelector("p").textContent ?? ""`)); if (q) await press(P, "Sign out anyway"); return (await out(P)) && q; };
  for (const [k, what] of [["W15", "its next page hears the sign-out"], ["W16", "neither of its pages hears the sign-out"]]) await row(k, async (P) => {
    // (another tab is loaded again as nobody is signed in any more, before it has heard the word: there's room for its long text by then)
    const Q = await second(P); for (const i of [0, 1]) await typeIn(Q, `/room${i}.py`, 450); const long = await typeIn(Q, "/long.py", 300), was = await keeps(Q);
    await put(Q, [["sessionStorage", "sb-host-board-drafts-v1", { "h1/t1/text": "my post" }]]);
    await Q.ev(`(window.misses = true, window.first = true, ${k === "W16"} && sessionStorage.setItem("zz-misses", "all"), true)`);
    const says = await leaves(P); await Q.until(`!window.first && window.state === "out"`, 15000);
    const words = await Q.ev(`JSON.parse(sessionStorage.getItem("zz-words") ?? "[]")`), one = words.find((w) => w.startsWith("forget "));
    // (where its first page was gone before the word came, the next one has heard it by itself)
    if (k === "W15" && one) await Q.ev(`(window.dispatchEvent(new StorageEvent("storage", { key: "sb-hosts-forget", newValue: ${J(one)} })), true)`);
    // (a page may start with the storage as it was a moment before: the next one does the part)
    if (k === "W16") await load(Q);
    await sleep(300); const left = await keeps(Q), aside = await Q.ev(`aside()`);
    ok(!!long[0] && was === "long.py,room0.py,room1.py" && left === "long.py" && /room0/.test(says) && !/long/.test(says), `${k}: another tab is loaded again first, and ${what}: a text only it has stays, what was named goes`, { long, was, words, left, says });
    ok(J(aside) === J([["ada", "post"]]), `${k}: …a post typed in it waits for its account`, aside);
    await Q.ev(`(sessionStorage.removeItem("zz-misses"), true)`); await as(Q, "bob"); await Q.until(`window.whose === "in"`, 6000); await put(Q, [], bob); const theirs = await gives(Q);
    await as(Q, "ada"); await Q.until(`window.whose === "in"`, 6000); await put(Q, [], ada); await load(Q); await sleep(300); const back = await gives(Q);
    ok(theirs === "" && back === "long.py", `${k}: …another account isn't offered it, and its own has it again`, { theirs, back }); await blank(Q);
  });
  for (const [k, who] of [["W17", "ada"], ["W18", "bob"]]) await row(k, async (P) => {
    // (the other tab shows another site all the while; the clock is set back by a day before it's shown this one again)
    const Q = await second(P); await typeIn(Q, "/named.py", 1); await blank(Q);
    const says = await leaves(P); await as(P, who); await P.until(`window.whose === "in"`, 6000); await put(P, [], who === "ada" ? ada : bob);
    await P.ev(`(localStorage.setItem("zz-back", "86400000"), true)`); await typeIn(P, "/new.py", 1);
    await load(Q); await Q.until(`window.whose === "in"`, 6000); await sleep(300); const first = await keeps(Q);
    await typeIn(Q, "/newer.py", 1); await put(Q, [["sessionStorage", "sb-host-board-drafts-v1", { "h1/t1/text": "my post" }]]); await load(Q); await sleep(300);
    const then = await gives(Q), post = await Q.ev(`sessionStorage.getItem("sb-host-board-drafts-v1")`);
    ok(/named/.test(says) && first === "new.py" && then === "new.py,newer.py" && /my post/.test(post), `${k}: a tab that missed it is back once ${who === "ada" ? "the same account" : "another account"} is signed in, and the clock was set back: what was named goes, what was typed since stays`, { says, first, then, post }); await blank(Q);
  });
  for (const [k, who] of [["W19", "ada"], ["W20", "bob"]]) await row(k, async (P) => {
    const Q = await second(P); await typeIn(Q, "/named.py", 1); await typeIn(Q, "/long.py", 600); await blank(Q);
    const one = await leaves(P); await as(P, who); await P.until(`window.whose === "in"`, 6000); await put(P, [], who === "ada" ? ada : bob); await typeIn(P, "/more.py", 1); const two = await leaves(P);
    await load(Q); await Q.until(`window.state === "out"`, 6000); await sleep(300); const left = await keeps(Q);
    await as(Q, "ada"); await Q.until(`window.whose === "in"`, 6000); await put(Q, [], ada); await load(Q); await sleep(300); const back = await gives(Q);
    ok(/named/.test(one) && /more/.test(two) && left === "long.py" && back === "long.py", `${k}: a tab missed two sign-outs, the second ${who === "ada" ? "of the same account" : "of another"}: what each named goes, and what only the tab has stays, for its account`, { one, two, left, back }); await blank(Q);
  });
  await row("W21", async (P) => {
    // (the tab that signs out is gone in the midst of it, and the other one ends it as it's told that nobody is signed in)
    const Q = await second(P); await typeIn(Q, "/named.py", 1); await typeIn(Q, "/long.py", 600); await blank(P); sessions.clear();
    await Q.ev(`(localStorage.setItem("sb-hosts-leaving", JSON.stringify({ at: Date.now(), of: "ada", saw: Date.now(), hash: ${J(ada)} })), true)`);
    await load(Q); await Q.until(`window.state === "out" && localStorage.getItem("sb-hosts-leaving") === null`, 8000); await sleep(300); const left = await keeps(Q);
    ok(left === "long.py", "W21: another tab's sign-out is ended by this one: what only this tab has stays, the rest goes", left); await blank(Q);
  });
  const ID = "abcdefghijklmnopqrstuvwxyz", M = "machine:" + ID, lab = (o) => [["localStorage", "sb-hosts-v1", [{ id: ID, name: "lab", key: "B".repeat(43), port: 9, paired: 1 }]], ["localStorage", "sb-hosts-owner", o]];
  /** how long the text is that a page of this tab shows, or has */
  const offer = (T, place, path) => T.ev(`(async () => { const k = "sb-location-unsaved:" + ${J(J([place, path]))}, v = sessionStorage.getItem(k); return (await takeLeft(k, "text"))?.text?.length ?? (v === null ? null : JSON.parse(v).text.length); })()`);
  for (const [k, place, kb] of [["W22", M, 300], ["W23", M, 600], ["W24", "browser", 300], ["W25", "browser", 600]]) await row(k, async (P) => {
    // (the site takes six seconds to sign out; the other tab is loaded again in that time, and is told that ada is still signed in)
    const Q = await second(P); await put(P, lab("ada")); for (const i of [0, 1]) await typeIn(Q, `/room${i}.py`, 450, place); const long = await typeIn(Q, "/long.py", kb, place);
    slowOut = 6000; let says;
    try { await signOut(P); says = (await asked(P))?.says; await press(P, "Sign out anyway"); await sleep(700); await load(Q); await out(P); await sleep(1500); } finally { slowOut = 0; }
    await as(Q, "bob"); await put(Q, lab("bob"), bob); const theirs = await gives(Q);
    await as(Q, "ada"); await put(Q, lab("ada"), ada); await load(Q); await sleep(1000); const back = await offer(Q, place, "/long.py"), room = await offer(Q, place, "/room0.py");
    ok(!!long[0] && /room0/.test(says) && !/long/.test(says) && back === kb * 1024 && room === null && theirs === "", `${k}: the site is slow to sign out, and the other tab is loaded again meanwhile: what only it has of a file of ${place === M ? "a computer" : "this browser"} (${kb} KB) is there again, for its account alone`, { says, back, room, theirs }); await blank(Q);
  });
  await row("W26", async (P) => {
    const Q = await second(P); await put(P, lab("ada")); await typeIn(Q, "/named.py", 1, M); await typeIn(Q, "/long.py", 600, M); await blank(P); sessions.clear();
    await Q.ev(`(localStorage.setItem("sb-hosts-leaving", JSON.stringify({ at: Date.now(), of: "ada", saw: Date.now(), hash: ${J(ada)} })), true)`);
    await load(Q); await Q.until(`window.state === "out" && localStorage.getItem("sb-hosts-leaving") === null`, 8000); await sleep(300);
    await as(Q, "ada"); await put(Q, lab("ada"), ada); await load(Q); await sleep(700); const back = await offer(Q, M, "/long.py"), named = await offer(Q, M, "/named.py");
    ok(back === 600 * 1024 && named === null, "W26: another tab's sign-out is ended by this one: what only this tab has of a computer's file is there again, the rest isn't", { back, named }); await blank(Q);
  });
  await row("W28", async (P) => {
    // (another tab is loaded as the first one is in the midst of it: its storage is as it was when the account had just gone from it)
    const Q = await second(P); await typeIn(Q, "/named.py", 1); await typeIn(Q, "/long.py", 600); await Q.ev(`(sessionStorage.setItem("zz-misses", "all"), true)`); await blank(Q);
    await P.ev(`(() => { const r = Storage.prototype.removeItem; Storage.prototype.removeItem = function (k) { const x = r.call(this, k); if (k === "sb-hosts-owner" && !window.midst) window.midst = Object.entries(localStorage); return x; }; window.addEventListener("pagehide", () => window.midst && r.call(localStorage, "zz") === undefined && localStorage.setItem("zz-midst", JSON.stringify(window.midst))); return true; })()`);
    const says = await leaves(P), then = await P.ev(`(() => { const m = JSON.parse(localStorage.getItem("zz-midst")), now = Object.entries(localStorage).filter(([k]) => k !== "zz-midst"); localStorage.clear(); for (const [k, v] of m) localStorage.setItem(k, v); return now; })()`);
    await load(Q); await sleep(300); await P.ev(`(() => { localStorage.clear(); for (const [k, v] of ${J(then)}) localStorage.setItem(k, v); return true; })()`);
    await load(Q); await sleep(300); const left = await keeps(Q);
    ok(/named/.test(says) && left === "long.py", "W28: another tab is loaded in the midst of the sign-out, as the account has gone and the rest not yet: what was named goes there too, what only it has stays", { says, left }); await blank(Q);
  });
  await row("W11", async (P) => {
    await put(P, [HOSTS, ["localStorage", "sb-hosts-owner", "ada"], ["sessionStorage", "sb-host-board-drafts-v1", { "h1/t1/text": "a post" }]]); await P.ev(`(window.__sbAccountHooks = { ...window.__sbAccountHooks, words: () => ({ messages: 1, answers: 1, posts: 1, notes: 1 }) }, true)`);
    await signOut(P); const q = await asked(P);
    ok(/yet: a message, an answer, 2 posts and a note\./.test(q?.says) && q.on === "Stay" && !log.length, "W11: what only the page has is named too, beside what is kept", q);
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
