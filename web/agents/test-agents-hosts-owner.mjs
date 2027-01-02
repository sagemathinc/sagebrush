// ci: web-hosts.1 order=50 runner=bun chrome
// Whose hosts these are, on the built Agents page: the classic UI (the default) has no account control, and the next UI
// has one. In both, a host paired by one person isn't shown to the next one who signs in here, nor while the site hasn't
// said who that is, and it's forgotten (web/workspace/hostlink/sign-out.ts); the same person's stays. The site's answer
// about the account is this test's; everything else is web/dist as serve.py serves it.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-hosts-owner.mjs
import { spawn } from "node:child_process";
import { join } from "node:path";
import { check } from "../../host/test/kit.mjs";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const { ok, done } = check("agents-hosts-owner");
let dist;
const port = await startServe(() => (dist = spawn("python3", [join(import.meta.dirname, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
let who = "acct-1", held = null, asks = 0;
const site = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 60, fetch: async (r) => {
  const u = new URL(r.url);
  if (u.pathname === "/api/share/me") {
    asks++;
    await held;
    return Response.json({ account_id: who, name: "Ada", email: "ada@example.com", usage: 0, limits: null });
  }
  const a = await fetch(`http://127.0.0.1:${port}${u.pathname}${u.search}`);
  const headers = new Headers(a.headers);
  for (const h of ["content-encoding", "content-length", "transfer-encoding"]) headers.delete(h);
  return new Response(a.body, { status: a.status, headers });
} });
const origin = `http://127.0.0.1:${site.port}`;
const HOST = { id: "abcdefghijklmnopqrstuvwxyz", name: "lab box", key: "CQ" + "A".repeat(41), port: 9, paired: 1 };
const DLG = `document.querySelector("dialog.sb-hosts-dlg[open]")`;
let said = ""; // (why the last one wasn't seen)
const seen = async (P, expr, ms = 10_000) => { try { await P.until(expr, ms); return true; } catch (e) { said = String(e?.message ?? e).slice(0, 300); return false; } };

const B = await browser();
try {
  for (const ui of ["classic", "next"]) {
    const P = await B.tab();
    const go = async (hash = "") => {
      const n = P.loads;
      await P.send("Page.navigate", { url: `${origin}/agents/?ui=${ui}&n=${Math.random()}${hash}` });
      for (const t = Date.now(); P.loads === n && Date.now() - t < 20_000; ) await new Promise((r) => setTimeout(r, 50));
      await P.until(`document.readyState === "complete" && !!document.querySelector("#editor .mb") && !!document.getElementById("sb-hosts-btn")`, 20_000).catch(() => {});
    };
    const list = () => P.ev(`(document.getElementById("sb-hosts-btn").click(), true)`);
    const kept = () => P.ev(`({ hosts: JSON.parse(localStorage.getItem("sb-hosts-v1") ?? "[]").length, owner: localStorage.getItem("sb-hosts-owner") })`);
    who = "acct-1"; held = null;
    await go();
    await P.ev(`(localStorage.setItem("sb-hosts-preview", "1"), localStorage.setItem("sb-hosts-v1", ${JSON.stringify(JSON.stringify([HOST]))}), localStorage.setItem("sb-hosts-owner", "acct-1"), true)`);
    // (the same person)
    asks = 0;
    await go();
    ok((await P.ev(`document.body.classList.contains("ui-next")`)) === (ui === "next"), `${ui}: the page's ${ui} UI`);
    await list();
    ok(await seen(P, `/lab box/.test(${DLG}?.textContent ?? "")`) && (await kept()).hosts === 1 && asks >= 1, `${ui}: the person who paired it: Hosts asks the site who is signed in, and shows the host`, { ...(await kept()), asks });
    // (somebody else, the site's answer on its way)
    who = "acct-2";
    let answer; held = new Promise((r) => { answer = r; });
    await go();
    await list();
    await new Promise((r) => setTimeout(r, 500));
    const wait = await P.ev(`${DLG}.textContent`);
    ok(/Looking/.test(wait) && !/lab box/.test(wait), `${ui}: somebody else signed in, the site's answer on its way: no host is shown`, wait);
    answer();
    ok(await seen(P, `/^Connect a computer/.test(${DLG}?.textContent ?? "") && !/lab box/.test(${DLG}.textContent)`), `${ui}: …and none once it has come`, await P.ev(`${DLG}?.textContent`));
    const now = await kept();
    ok(now.hosts === 0 && await seen(P, `localStorage.getItem("sb-hosts-owner") === "acct-2"`), `${ui}: …the host forgotten, and the hosts here are theirs from now on`, await kept());
    // (their own pairing link, opened where the first person's host is still kept: Pair waits for the same answer)
    await P.ev(`(localStorage.setItem("sb-hosts-v1", ${JSON.stringify(JSON.stringify([HOST]))}), localStorage.setItem("sb-hosts-owner", "acct-1"), true)`);
    held = new Promise((r) => { answer = r; });
    await go(`#host=${"b".repeat(26)}&key=${"A".repeat(43)}&pair=${"C".repeat(26)}&port=9`);
    ok(await seen(P, `!!${DLG}?.querySelector(".sb-yes")`), `${ui}: a pairing link: asked first`, await P.ev(`${DLG}?.textContent`));
    await P.ev(`(${DLG}.querySelector(".sb-yes").click(), true)`);
    await new Promise((r) => setTimeout(r, 500));
    ok((await P.ev(`${DLG}?.querySelector(".sb-yes")?.textContent`)) === "Pairing…", `${ui}: …Pair waits until the site has said who is signed in`);
    answer();
    ok(await seen(P, `${DLG}?.querySelector(".sb-yes")?.textContent === "Try again" && localStorage.getItem("sb-hosts-owner") === "acct-2"`, 20_000) && (await kept()).hosts === 0, `${ui}: …then goes on (no host answers here), the first person's host forgotten`, await kept());
    // (a new link of that same host, opened by the second person: its name is what the first one's browser knew)
    await P.ev(`(localStorage.setItem("sb-hosts-v1", ${JSON.stringify(JSON.stringify([HOST]))}), localStorage.setItem("sb-hosts-owner", "acct-1"), true)`);
    held = new Promise((r) => { answer = r; });
    await go(`#host=${HOST.id}&key=${HOST.key}&pair=${"C".repeat(26)}&port=9`);
    await P.until(`!!${DLG}?.querySelector(".sb-yes")`);
    await new Promise((r) => setTimeout(r, 300));
    const early = await P.ev(`${DLG}.textContent`);
    answer();
    const theirs = await seen(P, `localStorage.getItem("sb-hosts-owner") === "acct-2"`);
    await new Promise((r) => setTimeout(r, 200));
    const late = await P.ev(`${DLG}?.textContent ?? ""`);
    ok(theirs && /with a computer\?/.test(early) && /with a computer\?/.test(late) && !/lab box/.test(early + late), `${ui}: a link of the first person's host, opened by the second: asked about without its name, before the answer and after`, { early: early.slice(0, 80), late: late.slice(0, 80) });
    // (a page left in the middle of forgetting the first person's, the browser's word that the old key is gone still to come:
    //  it gives its turn back then, since with a busy disk the browser itself took 8 s to, and the next page waits for it)
    await P.ev(`(localStorage.setItem("sb-hosts-v1", ${JSON.stringify(JSON.stringify([HOST]))}), localStorage.setItem("sb-hosts-owner", "acct-1"), true)`);
    const { identifier } = await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `{ const del = IDBFactory.prototype.deleteDatabase; window.__late = []; IDBFactory.prototype.deleteDatabase = function (n) { const r = del.call(this, n); return Object.defineProperty(r, "onsuccess", { set(f) { __late.push(() => f.call(r)); } }); }; }` });
    await go(); await P.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
    if (ui === "classic") await list();
    const turn = `navigator.locks.query().then((l) => l.held.some((x) => x.name === "sb-hosts-owner"))`;
    const begun = await seen(P, `__late.length && !localStorage.getItem("sb-hosts-v1") && ${turn}`);
    const [has, owner] = await P.ev(`(async () => { dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })); await new Promise((r) => setTimeout(r, 200)); const has = await ${turn}; for (const f of __late) f(); await new Promise((r) => setTimeout(r, 200)); return [has, localStorage.getItem("sb-hosts-owner")]; })()`);
    ok(begun && !has && owner === "acct-1", `${ui}: a page left as it forgets the first person's hosts gives its turn back at once, and changes nothing more`, { begun, has, owner });
    await go(`#host=${"b".repeat(26)}&key=${"A".repeat(43)}&pair=${"C".repeat(26)}&port=9`);
    await seen(P, `!!${DLG}?.querySelector(".sb-yes")`); await P.ev(`(${DLG}.querySelector(".sb-yes").click(), true)`);
    ok(await seen(P, `localStorage.getItem("sb-hosts-owner") === "acct-2"`) && (await kept()).hosts === 0, `${ui}: …the next one, a pairing link, does it from the start`, await kept());
    ok(P.errors.length === 0, `${ui}: no exceptions on the page`, P.errors);
    await P.ev(`(localStorage.clear(), true)`);
    // (this tab knows who it is: left open, it would show and dial the hosts seeded for the next cases)
    await P.send("Page.navigate", { url: "about:blank" });
  }

  // The next UI shows a host's chats and files too, as this browser kept them: whose they are comes first there as well.
  const P = await B.tab();
  let dials = 0;
  const host = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => { dials++; return new Response("", { status: 404 }); } });
  const H = { ...HOST, port: host.port }, CHAT = "abcdefghijklmnop", NEW = `host-${Date.now().toString(36)}-abcdefgh`;
  // (up once a chat is listed; opened at a host's chat with the answer on its way, none is: an empty chat isn't)
  const go = async (q = "") => {
    const n = P.loads;
    await P.send("Page.navigate", { url: `${origin}/agents/?ui=next&n=${Math.random()}${q}` });
    for (const t = Date.now(); P.loads === n && Date.now() - t < 20_000; ) await new Promise((r) => setTimeout(r, 50));
    await P.until(`document.readyState === "complete" && !!document.querySelector("#editor .mb") && (document.querySelector("#side-agents .thread") || document.body.classList.contains("host-opening"))`, 20_000).catch(() => {});
  };
  // (its chat list, pin, draft, a copy of the chat, a tab of one of its files in Home, a new chat not made there yet)
  // (from an address of this site with no page: the Agents page left behind would write its own as it goes)
  const seed = async (open = true) => { await P.send("Page.navigate", { url: `${origin}/none-${Math.random()}` }); await P.until(`!document.querySelector("#editor") && location.pathname.startsWith("/none-")`); return P.ev(`(async () => {
    const set = (k, v) => localStorage.setItem(k, JSON.stringify(v));
    set("sb-hosts-v1", ${JSON.stringify([H])}); localStorage.setItem("sb-hosts-owner", "acct-1"); sessionStorage.setItem("sb-tab-of", "acct-1");
    set("sb-host-chat-lists-v1", { ${H.id}: [{ id: "${CHAT}", title: "Quiet moduli", agent: "claude", created: 1, updated: 2, last: 1, questions: [{ id: "q1", text: "Which vault first?", at: 3 }] }] });
    set("sb-host-answers-v1", { "${CHAT}/q1": { text: "the vault on the left", at: 3 } });
    set("sb-host-chat-pins-v1", { ${CHAT}: true });
    set("sb-projects-v1", [{ id: "pj-${"v".repeat(16)}", name: "The vault project" }]); set("sb-side-folded", { "project:pj-${"v".repeat(16)}": true }); set("sb-agent-order-v1", { "project:pj-${"v".repeat(16)}": ["${CHAT}"], "host:${H.id}": ["${CHAT}"], "was:project:pj-${"v".repeat(16)}": ["${CHAT}"], "was:host:${H.id}": ["${CHAT}"], unsaved: ["host:${H.id}"], browser: ["mine1"] });
    set("sagebrush-agents-drafts-v1", { ...JSON.parse(localStorage.getItem("sagebrush-agents-drafts-v1") ?? "{}"), ${CHAT}: "words for the lab box" });
    const id = "machine:${H.id}:/secret-plan.txt";
    localStorage.setItem("sb-lead-project", "pj-abcdefghijklmnop"); set("sb-lead-wanted", { "pj-abcdefghijklmnop": { chat: "${NEW}x", made: "${CHAT}" } });
    set("sb-home-tabs-v1", { tabs: [{ id, kind: "code", title: "secret-plan.txt", path: "/secret-plan.txt", location: "machine:${H.id}" }], open: ${open ? "id" : "null"} });
    set("sb-files-v1", { lists: { ["machine:${H.id}\\u0000/"]: { at: 1, entries: [{ name: "secret-plan.txt", kind: "file", size: 1 }] } } });
    set("sb-files-open-v1", ["machine:${H.id}\\u0000/", "browser\\u0000/"]); set("sb-files-recent-v1", ["lab-box:/secret-plan.txt", "browser:/mine.txt"]); set("sb-files-seen-v1", ["machine:${H.id}", "browser"]);
    localStorage.setItem('sb-host-file-kept:["machine:${H.id}","/secret-plan.txt","closed"]', JSON.stringify({ text: "a secret line", base: null, at: Date.now() }));
    sessionStorage.setItem("sb-host-draft-v1", JSON.stringify([{ id: "${NEW}", host: "${H.id}", key: "k1", choice: { agent: "claude" }, artifacts: [], title: "A new one" }]));
    set("sb-host-new-v1", [{ id: "${NEW}x", host: "${H.id}", page: "closed", at: Date.now(), key: "k2", choice: { agent: "claude" }, artifacts: [], title: "A new one" }]);
    set("sagebrush-agents-drafts-v1", { ...JSON.parse(localStorage.getItem("sagebrush-agents-drafts-v1")), "${NEW}x": "more for the lab box" });
    sessionStorage.setItem("sb-host-board-drafts-v1", JSON.stringify({ "${H.id}/t0123456789": "a secret reply", "new/host": "${H.id}", "new/text": "a secret order" }));
    sessionStorage.setItem("sb-host-note-drafts-v1", JSON.stringify({ "${H.id}/abcdef-01234567": { body: "a secret change", v: 1 }, "new ${H.id}": { description: "a secret wish", body: "" } }));
    sessionStorage.setItem("sb-read-places-v1", JSON.stringify([["${CHAT}", { entry: "e1", off: -20 }], ["mine1", { entry: "e2", off: -5 }]]));
    await new Promise((ok) => { const r = indexedDB.open("sagebrush-host-chats-v1", 1); r.onupgradeneeded = () => { for (const s of ["chats", "seen"]) r.result.createObjectStore(s, { keyPath: ["host", "chat"] }); }; r.onsuccess = () => { r.result.close(); ok(); }; });
    return true;
  })()`); };
  const left = () => P.ev(`(async () => ({ projects: ["sb-projects-v1", "sb-side-order", "sb-side-folded", "sb-agent-order-v1", "sb-lead-project", "sb-lead-wanted"].map((k) => localStorage.getItem(k) ?? "").join(), answers: localStorage.getItem("sb-host-answers-v1") ?? "", lists: localStorage.getItem("sb-host-chat-lists-v1") ?? "", pins: localStorage.getItem("sb-host-chat-pins-v1") ?? "", drafts: localStorage.getItem("sagebrush-agents-drafts-v1") ?? "", tabs: localStorage.getItem("sb-home-tabs-v1") ?? "", tree: ["sb-files-v1", "sb-files-open-v1", "sb-files-seen-v1", "sb-files-recent-v1"].map((k) => localStorage.getItem(k)).join(), fresh: (sessionStorage.getItem("sb-host-draft-v1") ?? "") + (localStorage.getItem("sb-host-new-v1") ?? ""), board: (sessionStorage.getItem("sb-host-board-drafts-v1") ?? "") + (sessionStorage.getItem("sb-host-note-drafts-v1") ?? "") + Object.keys(localStorage).filter((k) => k.startsWith("sb-host-file-kept:")).map((k) => k + localStorage.getItem(k)).join(), read: sessionStorage.getItem("sb-read-places-v1") ?? "", dbs: (await indexedDB.databases()).map((d) => d.name).join() }))()`);
  // (what a person can see: words in elements that are shown)
  const words = () => P.ev(`(() => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let s = ""; for (let n; (n = w.nextNode()); ) if (n.parentElement.checkVisibility({ visibilityProperty: true })) s += n.data + "\\n"; return s + (document.querySelector("#editor")?.innerText ?? ""); })()`);
  const hold0 = () => { let answer; held = new Promise((r) => { answer = r; }); return () => { held = null; answer(); }; };
  const HERS = /lab box|vault|Waiting for you|Quiet moduli|secret-plan|A new one/;
  who = "acct-1"; held = null;
  await go();
  for (const [q, what, open] of [["", "the page"], [`&chat=${CHAT}`, "the address of a chat there"], ["&home", "Home"], ["&home", "Home's start, which names the files open there", false]]) {
    who = "acct-1"; held = null;
    await seed(open);
    let answer; held = new Promise((r) => { answer = r; });
    who = "acct-2"; dials = 0;
    await go(q);
    await new Promise((r) => setTimeout(r, 700));
    const w = await words();
    ok(!HERS.test(w) && dials === 0, `somebody else signed in, the site's answer on its way, ${what}: nothing of the host is shown, and it isn't dialed`, { dials, w: HERS.exec(w)?.[0] });
    answer();
    // (written only once both of the browser's databases are known to be gone. A slow computer may take longer over that than
    //  the page waits, and it's then done as the page is next opened)
    const mine = `localStorage.getItem("sb-hosts-owner") === "acct-2"`;
    let came = await seen(P, mine);
    if (!came) { console.log(`     (${what}: not yet: ${said}; the page opened once more)`); await go(q); came = await seen(P, mine); }
    ok(came, `…${what}: the answer comes`, said);
    await new Promise((r) => setTimeout(r, 300));
    const l = await left(), x = await words();
    ok(!HERS.test(x) && dials === 0, `…${what}: nor after it`, { dials, w: HERS.exec(x)?.[0] });
    ok(!l.answers.includes(CHAT) && !l.lists.includes(CHAT) && !l.pins.includes(CHAT) && !/vault|pj-|unsaved/.test(l.projects) && !l.projects.includes(CHAT) && l.projects.includes("mine1") && !l.drafts.includes("lab box") && !l.tabs.includes("secret-plan") && !/secret|abcdefghijklmnopqrstuvwxyz/.test(l.tree) && l.tree.includes("browser:/mine.txt") && !l.fresh.includes(NEW) && !/secret/.test(l.board) && !l.read.includes(CHAT) && l.read.includes("mine1") && !l.dbs.includes("sagebrush-host-chats-v1"), `…${what}: and what this browser kept of its chats and files is gone`, l);
  }
  // (one of the host's files beside a chat of this browser's own, with text that isn't saved: the list of the chat's files,
  //  open as the answer comes, and the line about that text)
  {
    const id = "machine:" + H.id + ":/secret-plan.txt", title = `[...document.querySelectorAll(".arts-dlg .arts-item .t")].map((t) => t.textContent)`;
    const beside = async () => {
      await P.send("Page.navigate", { url: `${origin}/none-${Math.random()}` });
      await P.until(`!document.querySelector("#editor") && location.pathname.startsWith("/none-")`);
      await P.send("Storage.clearDataForOrigin", { origin, storageTypes: "indexeddb,local_storage" });
      await seed();
      await P.ev(`(() => {
        localStorage.setItem("sb-hosts-preview", "1");
        sessionStorage.removeItem("sb-host-draft-v1"); sessionStorage.removeItem("sagebrush-agents-current-v1");
        const file = { id: ${JSON.stringify(id)}, kind: "code", title: "secret-plan.txt", path: "/secret-plan.txt", location: "machine:${H.id}", body: "", turn_id: "" };
        localStorage.setItem("sagebrush-agents-preview-v1", JSON.stringify({ threads: [{ id: "t-mine", title: "Mine", entries: [{ kind: "user", id: "u1", text: "look at this", time: 1 }], artifacts: [{ id: "a1", kind: "markdown", title: "My notes", body: "mine", turn_id: "" }, file], applied_seq: 0 }], current: "t-mine" }));
        sessionStorage.setItem("sb-location-unsaved:" + JSON.stringify(["machine:${H.id}", "/secret-plan.txt"]), JSON.stringify({ text: "the vault's plan", base: null }));
        return true;
      })()`);
    };
    // (the same person: all of it there once the site has said so)
    who = "acct-1"; held = null;
    await beside();
    let answer = hold0();
    await go("&chat=t-mine");
    await P.ev(`(document.querySelector("#arts-top").click(), true)`);
    await new Promise((r) => setTimeout(r, 500));
    const w0 = await words(), t0 = await P.ev(title);
    answer();
    const back = await seen(P, `!document.body.classList.contains("hosts-ask")`) && await words();
    ok(t0.length === 2 && /My notes/.test(w0) && !HERS.test(w0) && /secret-plan/.test(back), "a host's file beside a chat of this browser's own, the answer on its way: named neither in the chat's list of files nor in the line about its text; then it is", { t0, w: HERS.exec(w0)?.[0], back: /secret-plan/.test(back) });
    // (each drawn in its own time)
    ok(await seen(P, `["My notes", "secret-plan"].every((x) => document.querySelector(".arts-dlg")?.innerText.includes(x)) && /secret-plan/.test(document.querySelector("#artifacts .pane-bar")?.innerText ?? "")`), "…both of them", await P.ev(`[document.querySelector(".arts-dlg")?.innerText, document.querySelector("#artifacts .pane-bar")?.innerText]`));
    // (somebody else)
    await beside();
    answer = hold0(); who = "acct-2";
    await go("&chat=t-mine");
    await P.ev(`(document.querySelector("#arts-top").click(), true)`);
    await new Promise((r) => setTimeout(r, 500));
    const w1 = await words();
    answer();
    await seen(P, `localStorage.getItem("sb-hosts-owner") === "acct-2" && !document.body.classList.contains("hosts-ask")`);
    await new Promise((r) => setTimeout(r, 300));
    const w2 = await words();
    ok(/My notes/.test(w1) && /My notes/.test(w2) && !HERS.test(w1 + w2), "…and never to somebody else, also not in a list left open", { w1: HERS.exec(w1)?.[0], w2: HERS.exec(w2)?.[0] });
    // (as it was for what follows)
    await P.send("Storage.clearDataForOrigin", { origin, storageTypes: "indexeddb,local_storage" });
    await P.ev(`(sessionStorage.clear(), true)`);
    who = "acct-1"; held = null;
    await go();
  }
  // (the same person, at Home's start: the file open there is named once the site has said so)
  {
    await seed(false);
    const answer = hold0();
    await go("&home");
    await new Promise((r) => setTimeout(r, 500));
    const w = await words();
    answer();
    ok(!HERS.test(w) && !/Open now/.test(w) && await seen(P, `/^Open now:\\s*secret-plan.txt$/.test(document.querySelector("#home-open").innerText.trim()) && document.querySelector("#home-open button").checkVisibility({ visibilityProperty: true })`), "Home's start names a host's file still open there once it's known whose the hosts are, and nothing before", await P.ev(`document.querySelector("#home-open").innerText`));
    held = null;
  }
  // (somebody else, the answer coming while a press in the chat list is held: the redraw waits for its end, the names don't.
  //  At Home's start with the host's file alone, with one of this browser's beside it, and with the host's file open)
  for (const [what, open, own] of [["the host's file alone", false, false], ["a file of this browser's beside it", false, true], ["the host's file open", true, true]]) {
    who = "acct-1"; held = null;
    await seed(open);
    if (own) await P.ev(`(() => { const t = JSON.parse(localStorage.getItem("sb-home-tabs-v1")); t.tabs.push({ id: "/mine.txt", kind: "code", title: "mine.txt", path: "/mine.txt" }); localStorage.setItem("sb-home-tabs-v1", JSON.stringify(t)); return true; })()`);
    const answer = hold0(); who = "acct-2";
    await go("&home");
    await new Promise((r) => setTimeout(r, 500));
    const named = () => P.ev(`[...document.querySelectorAll("#home-open button, #artifacts .tab-wrap")].map((b) => b.textContent.trim()).join(" | ")`);
    const n0 = await named(), w0 = await words();
    await P.ev(`(document.querySelector("#threads").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1 })), true)`);
    answer();
    await seen(P, `localStorage.getItem("sb-hosts-owner") === "acct-2" && !document.body.classList.contains("hosts-ask")`);
    const w1 = await words(), n1 = await named();
    await new Promise((r) => setTimeout(r, 400));
    const w2 = await words();
    await P.ev(`(window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0, pointerId: 1 })), true)`);
    await new Promise((r) => setTimeout(r, 200));
    const w3 = await words(), n3 = await named();
    ok(/secret-plan/.test(n0) && !/secret-plan/.test(n1 + n3) && !HERS.test(w0 + w1 + w2 + w3) && (!own || (/mine/.test(n1) && /mine/.test(n3))), `somebody else, a press held in the chat list as the answer comes, ${what}: never named`, { n0, n1, n3, w: [w0, w1, w2, w3].map((w) => HERS.exec(w)?.[0]) });
  }
  // (the same person: their hosts as they were, once the site has said so, at the chat the address names)
  who = "acct-1"; held = null;
  await seed();
  {
    let answer; held = new Promise((r) => { answer = r; });
    dials = 0;
    await go(`&chat=${CHAT}`);
    await new Promise((r) => setTimeout(r, 500));
    const blank = await P.ev(`getComputedStyle(document.querySelector("#log")).visibility`), at = await P.ev(`new URLSearchParams(location.search).get("chat")`), n = await P.ev(`history.length`);
    ok(blank === "hidden" && at === CHAT, "the person who paired it, at a chat there, the answer on its way: its place is blank, the address still its", { blank, at });
    // (the page loaded again meanwhile: the new chat not made there yet is still kept)
    await go(`&chat=${CHAT}`);
    ok((await left()).fresh.includes(NEW), "…the page loaded again before the answer: a new chat not made there yet is kept");
    const m = await P.ev(`history.length`);
    answer();
    ok(await seen(P, `!document.body.classList.contains("host-opening") && /Quiet moduli/.test(document.querySelector("#side-agents").textContent) && new URLSearchParams(location.search).get("chat") === "${CHAT}"`), "…then that chat is shown, and the host's section with it", { cls: await P.ev(`document.body.className`), at: await P.ev(`location.search`), n, m });
    ok(await seen(P, `/words for the lab box/.test(document.querySelector("#editor").innerText)`) && (await P.ev(`getComputedStyle(document.querySelector("#log")).visibility`)) === "visible", "…with what was typed for it", await P.ev(`document.querySelector("#editor").innerText`));
    ok(/A new one/.test(await P.ev(`document.querySelector("#side-agents").textContent`)) && (await P.ev(`history.length`)) === m, "…the new chat too; no step added to the browser's history", await P.ev(`history.length`));
    const t = Date.now(); while (!dials && Date.now() - t < 5000) await new Promise((r) => setTimeout(r, 50));
    ok(dials > 0, "…and only then the host is dialed", dials);
  }
  // What's typed in a chat there before the site has said who is signed in, its tab then closed: kept for the account
  // these hosts are of, beside the draft it had; never shown before that is known, nor to anybody else.
  const box = (T) => T.ev(`document.querySelector("#editor").innerText.trim().replace(/\\s*\\n\\s*/g, "|")`), early = (T = P) => T.ev(`localStorage.getItem("sb-host-early-v1") ?? ""`);
  // (what another tab has just written there is seen in this one a little later: waited for)
  const kept = async (expr) => { await seen(P, `(() => { const k = JSON.parse(localStorage.getItem("sb-host-early-v1") ?? "[]"); return ${expr}; })()`); return early(); };
  const typed = async (text, then = async () => {}) => {
    const T = await B.tab();
    await T.send("Page.navigate", { url: `${origin}/agents/?ui=next&n=${Math.random()}&chat=${CHAT}` });
    await T.until(`document.readyState === "complete" && document.body.classList.contains("host-opening") && !!document.querySelector("#editor .mb")`, 20_000);
    await T.ev(`(document.querySelector("#editor .mb-block")?.click(), document.querySelector("#editor textarea")?.focus(), true)`);
    await T.send("Input.insertText", { text });
    await new Promise((r) => setTimeout(r, 750));
    // (all that's in the box, as it's being written)
    const shown = await T.ev(`[...document.querySelectorAll("#editor textarea")].map((t) => t.value).join("|")`);
    await then(T);
    await B.send("Target.closeTarget", { targetId: T.targetId });
    return shown;
  };
  const hold = () => { let answer; held = new Promise((r) => { answer = r; }); return () => { held = null; answer(); }; };
  {
    who = "acct-1"; held = null;
    await seed();
    let answer = hold();
    const first = await typed("Please check the table");
    ok(first === "Please check the table", "typed there before the answer, the tab closed", first);
    const second = await typed("and the figure");
    ok(second === "and the figure", "…in a tab opened after it, still no answer: what was typed before isn't shown, as it isn't known whose it is", second);
    const k = JSON.parse((await kept("k.length === 2")) || "[]");
    ok(k.length === 2 && k.every((e) => e.of === "acct-1" && e.chat === CHAT) && (await left()).drafts.includes('"words for the lab box"'), "…both kept, marked with the account the hosts are of; the draft as it was", k);
    await go(`&chat=${CHAT}`);
    answer();
    const all = "words for the lab box|Please check the table|and the figure";
    ok(await seen(P, `document.querySelector("#editor").innerText.trim().replace(/\\s*\\n\\s*/g, "|") === ${JSON.stringify(all)}`), "…the same account: after the draft it had, in the order they were typed", await box(P));
    ok((await early()) === "" && (await left()).drafts.includes("words for the lab box\\n\\nPlease check the table\\n\\nand the figure"), "…its draft from now on, kept once", { early: await early(), drafts: (await left()).drafts });
    await go(`&chat=${CHAT}`);
    ok(await seen(P, `document.querySelector("#editor").innerText.trim().replace(/\\s*\\n\\s*/g, "|") === ${JSON.stringify(all)}`), "…and after a reload, once", await box(P));
    // (the answer comes with the tab still open; and at another page than the chat's)
    await seed();
    answer = hold();
    await typed("while it is open", async (T) => { answer(); ok(await seen(T, `/words for the lab box\\s+while it is open/.test(document.querySelector("#editor").innerText)`), "the answer comes in the tab they were typed in: after the draft", await box(T)); });
    { const k = await kept("!k.length"); ok(k === "", "…and kept once", k); }
    // (and one that takes none of it, before the answer: said at the box)
    await seed();
    answer = hold();
    await typed("kept so far", async (T) => {
      const say = () => T.ev(`(() => { const n = document.querySelector("#draft-unkept"); return n?.checkVisibility() ? n.textContent : ""; })()`), quiet = await say();
      await T.ev(`(() => { const put = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === "sb-host-early-v1") throw new DOMException("full", "QuotaExceededError"); return put.call(this, k, v); }; return true; })()`);
      await T.send("Input.insertText", { text: " and no more" }); await new Promise((r) => setTimeout(r, 200));
      ok(quiet === "" && /storage is full/.test(await say()), "typed before the answer into a storage that is full: said at the box", [quiet, await say()]);
      answer(); await seen(T, `!document.body.classList.contains("host-opening")`); await new Promise((r) => setTimeout(r, 700));
      ok(await say() === "", "…until it's in the draft", await say());
    });
    // (a storage that takes no draft: the words stay where they are, for the next page)
    await seed();
    answer = hold();
    await typed("no room yet", async (T) => {
      await T.ev(`(() => { const put = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === "sagebrush-agents-drafts-v1") throw new DOMException("full", "QuotaExceededError"); return put.call(this, k, v); }; return true; })()`);
      answer(); await seen(T, `/no room yet/.test(document.querySelector("#editor").innerText) && !document.body.classList.contains("host-opening")`); await new Promise((r) => setTimeout(r, 700));
    });
    ok(/no room yet/.test(await early()) && !(await left()).drafts.includes("no room yet"), "the draft can't be stored: the words are kept where they were", { early: await early(), drafts: (await left()).drafts });
    await go(`&chat=${CHAT}`);
    ok(await seen(P, `/words for the lab box\\s+no room yet/.test(document.querySelector("#editor").innerText)`) && (await early()) === "", "…and are in the draft when the page is next opened", { box: await box(P), early: await early() });
    await seed();
    answer = hold();
    await typed("seen from elsewhere");
    answer();
    await go();
    ok(await seen(P, `(localStorage.getItem("sagebrush-agents-drafts-v1") ?? "").includes("words for the lab box\\\\n\\\\nseen from elsewhere") && !localStorage.getItem("sb-host-early-v1")`), "the page opened at another chat: that chat's draft has them", (await left()).drafts);
    // (two tabs, both without an answer: one gets its own, while the other's words are still being written)
    await seed();
    const a1 = hold();
    await typed("unfinis", async (T) => {
      const wait1 = held, a2 = hold();
      await typed("whole", async (U) => {
        held = null; a2();
        ok(await seen(U, `/words for the lab box\\s+whole/.test(document.querySelector("#editor").innerText)`), "two tabs without an answer: the one that gets it has its words after the draft", await box(U));
        await new Promise((r) => setTimeout(r, 500));
        const k = JSON.parse((await kept(`k.length === 1 && k[0].text === "unfinis"`)) || "[]");
        ok(!(await left()).drafts.includes("unfinis") && k.length === 1 && k[0].text === "unfinis", "…and leaves the other's, still being written, to that one", { k, drafts: (await left()).drafts });
      });
      // (the other tab had the focus meanwhile)
      await B.send("Target.activateTarget", { targetId: T.targetId });
      await T.until(`(document.querySelector("#editor textarea") ?? document.querySelector("#editor .mb-block")?.click(), !!document.querySelector("#editor textarea"))`);
      await T.ev(`(() => { const t = [...document.querySelectorAll("#editor textarea")].at(-1); t.focus(); t.setSelectionRange(t.value.length, t.value.length); return true; })()`);
      await T.send("Input.insertText", { text: "hed no more" }); await new Promise((r) => setTimeout(r, 300));
      a1(); await wait1;
      ok(await seen(T, `document.querySelector("#editor").innerText.trim().replace(/\\s*\\n\\s*/g, "|") === "words for the lab box|whole|unfinished no more"`) && (await kept("!k.length")) === "", "…which then has both, each once", { box: await box(T), early: await early() });
    });
    // (a browser without locks, as at a plain http address: this tab's page loaded again has its words at once; another
    //  tab's, open for all that is known, are left to it until it has said nothing for three minutes)
    {
      await seed();
      const T = await B.tab(), a4 = hold();
      await T.send("Page.addScriptToEvaluateOnNewDocument", { source: `Object.defineProperty(Navigator.prototype, "locks", { configurable: true, value: undefined }); { const t = window.setTimeout; window.setTimeout = (f, ms, ...a) => t(f, ms === 60000 ? 1500 : ms, ...a); }` });
      const load = async () => { const n = T.loads; await T.send("Page.navigate", { url: `${origin}/agents/?ui=next&n=${Math.random()}&chat=${CHAT}` }); await T.until(`document.readyState === "complete" && !!document.querySelector("#editor .mb")`, 20_000); return n; };
      await load();
      await T.ev(`(document.querySelector("#editor .mb-block")?.click(), document.querySelector("#editor textarea")?.focus(), true)`);
      await T.send("Input.insertText", { text: "check table" }); await kept(`k.some((e) => e.text === "check table")`);
      await P.ev(`(localStorage.setItem("sb-host-early-v1", JSON.stringify([...JSON.parse(localStorage.getItem("sb-host-early-v1") ?? "[]"), { chat: ${JSON.stringify(CHAT)}, page: "elsewhere", of: "acct-1", at: Date.now() - 170000, text: "from an open tab" }])), true)`);
      await load(); a4();
      const own = await seen(T, `document.querySelector("#editor").innerText.trim().replace(/\\s*\\n\\s*/g, "|") === "words for the lab box|check table"`);
      // (in that tab's own storage at once, in the others' a little later)
      const left1 = await early(T), left2 = await kept(`!k.some((e) => e.text === "check table")`);
      ok(own && [left1, left2].every((l) => /from an open tab/.test(l) && !/check table/.test(l)), "no locks: loaded again at once, the words are in the draft; another tab's are left to it", [await box(T), left1, left2]);
      ok(await seen(T, `/check table\\s+from an open tab/.test(document.querySelector("#editor").innerText)`, 15_000) && (await kept("!k.length")) === "", "…and are taken once that tab has long said nothing", [await box(T), await early()]);
      await B.send("Target.closeTarget", { targetId: T.targetId });
    }
    // (words marked as nobody's, though it's known here whose the hosts are: a chat of theirs has them; one that isn't in their
    //  lists, or that wasn't made, says nothing of whose they are)
    {
      const OTHER = CHAT.split("").reverse().join(""), row = (chat, text) => ({ chat, page: "closed", of: "", at: Date.now() - 3600000, text });
      const put = () => P.ev(`(localStorage.setItem("sb-host-early-v1", ${JSON.stringify(JSON.stringify([row(CHAT, "typed signed out"), row(OTHER, "for some other chat"), row("", "for a new one")]))}), true)`);
      await seed(); await put(); await go(`&chat=${CHAT}`);
      const has = await seen(P, `/words for the lab box\\s+typed signed out/.test(document.querySelector("#editor").innerText)`), left = JSON.parse(await kept("k.length === 2") || "[]");
      ok(has && left.length === 2 && left.every((e) => e.of === "") && !left.some((e) => e.chat === CHAT), "words marked as nobody's, for a chat of the account's hosts: in that chat's box; others stay as they were, and aren't shown", { box: await box(P), left });
      await seed(); await put(); who = "acct-2"; await go(`&chat=${CHAT}`); await new Promise((r) => setTimeout(r, 1500));
      const shown = await P.ev(`document.body.innerText`), d = (await P.ev(`localStorage.getItem("sagebrush-agents-drafts-v1") ?? ""`));
      const after = JSON.parse((await early()) || "[]");
      ok(!/typed signed out|some other chat|for a new one/.test(shown + d) && ["typed signed out/acct-1", "for some other chat/", "for a new one/"].every((x) => after.filter((e) => `${e.text}/${e.of}` === x).length === 1), "…another account signed in by then: it's shown none of them, and each is kept as whose it was", { d, after });
      who = "acct-1"; await seed(); await go(`&chat=${CHAT}`);
      const back = await seen(P, `/typed signed out/.test(document.querySelector("#editor").innerText)`, 15_000), words = await box(P);
      ok(back && words.split("typed signed out").length === 2 && !/some other chat|for a new one/.test(words), "…its own account back: in that chat's box again, once", { words, early: await early() });
    }
    // (an account that never comes back)
    const old = (at) => P.ev(`(localStorage.setItem("sb-host-early-v1", JSON.stringify([{ chat: ${JSON.stringify(CHAT)}, page: "gone", of: "acct-9", at: Date.now() - ${at} * 86400000, text: "long ago" }])), true)`);
    await old(29); await go(); const young = await early();
    await old(31); await go(); const since = await early();
    ok(young.includes("long ago") && since.includes("long ago"), "another account's words, typed 31 days ago and out of sight only since now: still kept", [young, since]);
    // (out of sight for 31 days: the record of when that began put back)
    await P.ev(`(localStorage.setItem("sagebrush-hidden-since", JSON.stringify({ "id:acct-9": Date.now() - 31 * 86400000 })), true)`);
    await old(31); await go();
    ok((await early()) === "", "another account's words go from the storage after 30 days out of sight, when a page opens", await early());
  }
  {
    who = "acct-1"; held = null;
    await seed();
    let answer = hold();
    await typed("the vault on the right");
    who = "acct-2";
    await go(`&chat=${CHAT}`);
    await new Promise((r) => setTimeout(r, 500));
    const before = await words();
    answer();
    ok(await seen(P, `localStorage.getItem("sb-hosts-owner") === "acct-2"`), "another account signs in");
    await new Promise((r) => setTimeout(r, 500));
    ok(!HERS.test(before) && !HERS.test(await words()) && !(await left()).drafts.includes("vault"), "…what was typed is never shown to it, before the answer or after");
    await go(`&chat=${CHAT}`);
    await new Promise((r) => setTimeout(r, 500));
    // (and a draft of theirs for a new chat: it waits for them the same way)
    const its = async () => JSON.parse((await early()) || "[]").filter((e) => e.chat === CHAT), k = await its();
    ok(!HERS.test(await words()) && k.length === 1 && k[0].of === "acct-1" && k[0].text === "the vault on the right", "…nor after a reload; it stays kept for the first one", k);
    // (typed by whoever is there when the answer comes, which is another account's: kept for nobody)
    await seed();
    { const a3 = hold(); await typed("the attic", async (T) => { a3(); await seen(T, `!document.body.classList.contains("host-opening")`); await new Promise((r) => setTimeout(r, 700)); }); }
    await kept(`!k.some((e) => e.text.includes("attic"))`);
    ok(!(await early()).includes("attic") && (await early()).includes("vault") && !(await left()).drafts.includes("attic") && !/attic/.test(await words()), "typed in a page that's open when another account's answer comes: kept for neither", { early: await early(), drafts: (await left()).drafts });
    // (the same host paired by the other account too, the same chat opened: theirs, without the first one's words)
    await seed();
    await P.ev(`(localStorage.setItem("sb-hosts-owner", "acct-2"), true)`);
    await go(`&chat=${CHAT}`);
    ok(await seen(P, `/words for the lab box/.test(document.querySelector("#editor").innerText)`) && !/vault on/.test(await box(P)) && !(await left()).drafts.includes("vault on") && (await its()).length === 1, "…nor where the other account has the same host and chat; still kept", { box: await box(P), early: await early() });
    // (that person again, the host paired anew)
    who = "acct-1";
    await seed();
    await go(`&chat=${CHAT}`);
    ok(await seen(P, `/words for the lab box\\s+the vault on the right/.test(document.querySelector("#editor").innerText)`) && !(await its()).length, "…who gets it back", await box(P));
  }
  {
    // (a page that came up with another account's hosts recorded; its own words are the present account's)
    who = "acct-1"; held = null;
    await seed(); await P.ev(`(localStorage.setItem("sb-hosts-owner", "acct-0"), true)`);
    const T = await B.tab();
    await T.send("Page.navigate", { url: `${origin}/agents/?ui=next&n=${Math.random()}` });
    await seen(T, `localStorage.getItem("sb-hosts-owner") === "acct-1"`);
    await seed(); await T.ev(`(dispatchEvent(new StorageEvent("storage", { key: null })), true)`);
    const there = await seen(T, `!!document.querySelector('#threads [data-thread="${CHAT}"]')`, 15_000);
    await T.ev(`(document.querySelector('#threads [data-thread="${CHAT}"]')?.click(), true)`); await seen(T, `!!document.querySelector("#editor .mb")`); await new Promise((r) => setTimeout(r, 500));
    // (another tab's draft there, which these don't go on from)
    await P.ev(`(localStorage.setItem("sagebrush-agents-drafts-v1", JSON.stringify({ ${JSON.stringify(CHAT)}: "first" })), true)`);
    await seen(T, `(localStorage.getItem("sagebrush-agents-drafts-v1") ?? "").includes("first")`);
    await T.ev(`(document.querySelector("#editor .mb-block")?.click(), document.querySelector("#editor textarea")?.focus(), true)`);
    await T.send("Input.insertText", { text: " second" }); await new Promise((r) => setTimeout(r, 750));
    const k = JSON.parse((await kept("k.length === 1")) || "[]");
    ok(there && k.length === 1 && k[0].of === "acct-1", "typed beside another tab's draft, in a page opened with another account's hosts recorded: kept for the account signed in", [there, k]);
    await B.send("Target.closeTarget", { targetId: T.targetId }); await P.ev(`(localStorage.removeItem("sb-host-early-v1"), true)`);
  }
  // (the site gives no answer: this browser's hosts are shown all the same)
  held = Promise.reject(new Error("no answer")); held.catch(() => {});
  await go();
  ok(await seen(P, `/Quiet moduli/.test(document.querySelector("#side-agents").textContent)`), "the site can't say who is signed in: the hosts are shown as before");
  held = null;
  ok(P.errors.length === 0, "no exceptions on the page", P.errors);
  host.stop(true);
} finally {
  await B.close();
  site.stop(true);
  dist.kill();
}
done();
