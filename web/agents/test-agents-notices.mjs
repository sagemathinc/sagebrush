// ci: web-hosts.1 order=52 runner=bun chrome
// Desktop notifications (page/notices.ts), in the next UI against the assembled host with stand-ins for its agents. The
// browser's own Notification is a stand-in that writes down what is shown; which tab is in front, and whose account it is,
// are this test's. Off until turned on, on the line beside the first question or in Settings, and only that press asks the
// browser; one notification however many tabs; none while a tab of the page is in front; it goes once the question is
// answered or taken back elsewhere; several are one with a number; an approval and a turn marked high tell too, nothing
// else; a press shows the question; no key is in it, and with the text hidden no text; a refusal is said in words; the tab
// that spoke closed, another goes on; another account: nothing of it stays.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-notices.mjs
import "../own-home.mjs";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check } from "../../host/test/kit.mjs";
import { startHost } from "../../host/test/host-yes.mjs";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";
import { sayable, wordsFor } from "./page/notices.ts";

const { ok, done } = check("agents-notices");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- the words by themselves
const KEY = `sk-ant-${"a1B2".repeat(10)}`;
ok(sayable("Which branch?\nThe rest of it") === "Which branch?", "a question's first line");
for (const [t, why] of [[`Use ${KEY}?`, "a key"], ["Bash: PGPASSWORD=hunter2 psql", "a password in a command"], ["curl https://ann:hunter2@example.com", "one in an address"], ["The password is hunter2, ok?", "one in words"], ["Run it with --token abc123?", "one as an option"], [`Which?\n${KEY}`, "a key further down"]]) ok(sayable(t) === "", `no text at all where it has ${why}`, sayable(t));
for (const c of ["curl -u ann:hunter2 https://example.com", "curl -uann:hunter2 https://example.com", "curl -su ann:hunter2 example.com", "curl -u 'ann:hunter2' example.com", 'curl -u "ann lee:hunter2" example.com', "curl --user ann:hunter2 example.com", "curl --user=ann:hunter2 example.com", "curl --user 'ann:hunter2' example.com", "curl --proxy-user ann:hunter2 example.com", '["curl","-u","ann:hunter2"]',
  "mysql -phunter2 shop", "mysql -u root -phunter2 shop", "mysql -uroot -p'hunter2'", "/usr/bin/mysqldump -h db -phunter2 shop", "mariadb -phunter2", "mysql --password=hunter2 shop", "mysql --password hunter2", "mysql --password='hunter2'", "cd /srv &&\nmysql -phunter2", "sshpass -p hunter2 ssh ann@box", "docker login -u ann -p hunter2", "tool --pass hunter2", "curl -H 'Authorization: Basic YW5uOmh1bnRlcjI=' example.com"])
  for (const t of [c, `Bash: ${c}`]) ok(sayable(t) === "", `no text at all where a command has a password in it: ${t.replace("\n", " ")}`, sayable(t));
for (const t of ["Bash: git push -u origin main", "Bash: mkdir -p build/out", "Bash: ssh -p 2222 ann@box", "Bash: cp -pr a b", "Bash: python3 -u run.py", "Which user: ann or bob?", "Bash: mysql shop < dump.sql"]) ok(sayable(t) === t, `…and it is said where there is none: ${t}`, sayable(t));
{
  const t0 = performance.now(), long = [` -${"u".repeat(200_000)}`, `Which one? ${"a".repeat(990)}`, `Which one?\n${"b ".repeat(600)}`].map(sayable), ms = performance.now() - t0;
  ok(long.every((x) => x === "") && ms < 200 && sayable(`Which one?\n${"b ".repeat(400)}`) === "Which one?", "a text of more than 1,000 characters: nothing of it, and at once", { long, ms });
}
ok(sayable(`Is this it: ${KEY.slice(0, 18)}…`) === "Is this it: …", "a long word cut off at the end may be the start of a key: left out", sayable(`Is this it: ${KEY.slice(0, 18)}…`));
const one = { key: "a/q1", chat: "a", who: "docs", kind: "ask", text: "Which branch?" };
ok(JSON.stringify(wordsFor([one, { ...one, who: "tests", key: "b/q1" }], true)) === JSON.stringify({ title: "An agent asks you something (2)", body: "" }), "hidden: neither name nor text, also of several");
ok(wordsFor([{ ...one, who: KEY }], false).title === "An agent asks", "a key in a chat's name isn't said either", wordsFor([{ ...one, who: KEY }], false));

// ---- the page
let dist, who = "acct-1";
const port = await startServe(() => (dist = spawn("python3", [join(import.meta.dirname, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const site = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 60, fetch: async (r) => {
  const u = new URL(r.url);
  if (u.pathname === "/api/share/me") return Response.json({ account_id: who, name: "Ada", email: "ada@example.com", usage: 0, limits: null });
  const a = await fetch(`http://127.0.0.1:${port}${u.pathname}${u.search}`), headers = new Headers(a.headers);
  for (const h of ["content-encoding", "content-length", "transfer-encoding"]) headers.delete(h);
  return new Response(a.body, { status: a.status, headers });
} });
const origin = `http://127.0.0.1:${site.port}`;
const home = mkdtempSync(join(tmpdir(), "sb-agents-notices-")), STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const H = startHost({ dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {}, port: 0 });

// (what the browser would show: by tag, one in another's place; `asked`: how often it asked the person. The permission is
//  the site's, so every tab has the same)
const STAND_IN = `{
  const front = () => window.__front === true;
  Document.prototype.hasFocus = front;
  window.__shown = []; window.__asked = 0; window.__own = window.Notification;
  window.Notification = class {
    static get permission() { return localStorage.getItem("t-permission") ?? "default"; }
    static async requestPermission() { window.__asked++; await window.__held; const to = localStorage.getItem("t-says") ?? "granted"; if (to !== "default") localStorage.setItem("t-permission", to); return to; }
    constructor(title, o = {}) {
      if (Notification.permission !== "granted") throw new Error("shown without permission");
      if (o.renotify && !o.tag) throw new TypeError("renotify without a tag");
      for (const x of window.__shown) if (x.open && x.tag === o.tag) x.open = false;
      this.its = { title, body: o.body ?? "", tag: o.tag, loud: !!o.renotify, sound: !o.silent, at: Date.now(), open: true }; this.its.n = this;
      window.__shown.push(this.its);
    }
    close() { if (!this.its.open) return; this.its.open = false; setTimeout(() => this.onclose?.()); }
  };
  // (this tab's connections: cut, and none reaches anything while __cut)
  const WS = window.WebSocket, open = new Set();
  window.WebSocket = class extends WS { constructor(url, ...a) { super(window.__cut ? "ws://127.0.0.1:1/" : url, ...a); open.add(this); } };
  window.cut = (on) => { window.__cut = on; if (on) for (const w of open) w.close(); if (on) open.clear(); return true; };
  // (how often this tab asked to speak)
  { const real = LockManager.prototype.request; window.__turns = 0; LockManager.prototype.request = function (name, ...a) { if (name === "sb-notices") window.__turns++; return real.call(this, name, ...a); }; }
  localStorage.getItem("sagebrush-md-editor") ?? localStorage.setItem("sagebrush-md-editor", "0");
}`;
const B = await browser();
try {
  const tab = async (url, front) => {
    const P = await B.tab();
    await P.send("Page.addScriptToEvaluateOnNewDocument", { source: STAND_IN });
    P.go = async (u) => { const n = P.loads; await P.send("Page.navigate", { url: u }); for (const t = Date.now(); P.loads === n && Date.now() - t < 20_000;) await sleep(50); await P.until(`document.readyState === "complete" && !!document.querySelector("#editor .mb")`, 20_000); };
    P.front = (on) => P.ev(`(window.__front = ${on}, dispatchEvent(new Event(${on} ? "focus" : "blur")), true)`);
    P.click = (q) => P.ev(`(document.querySelector(${JSON.stringify(q)}).click(), true)`);
    P.seen = async (e, ms = 8000) => { try { await P.until(e, ms); return true; } catch { return false; } };
    if (url) { await P.go(url); await P.front(front); }
    return P;
  };
  const tabs = [];
  /** What is on the screen now, and how many ever made a sound, over all tabs. */
  const shown = async () => { const l = (await Promise.all(tabs.map((P) => P.ev(`window.__shown.map(({ title, body, loud, open }) => ({ title, body, loud, open }))`)))).flat(); return { now: l.filter((x) => x.open), loud: l.filter((x) => x.loud).length }; };
  const upTo = async (f, ms = 8000) => { let s; for (const t = Date.now(); Date.now() - t < ms;) { s = await shown(); if (f(s)) return true; await sleep(60); } last = s; return false; };
  let last;
  /** (none came: as long as one takes to come, and more) */
  const quiet = async (n) => { await sleep(2200); last = await shown(); return last.loud === n; };
  const ask = async (chat, question) => (await H.tools.call(chat, "ask_person", { questions: [].concat(question).map((q) => (typeof q === "string" ? { question: q } : q)) })).text.match(/q\d+/g);
  const L = H.chats.create("claude", "docs").id, M = H.chats.create("claude", "tests").id;
  let mid = 0;
  const say = (id, t) => H.chats.send(id, { id: `t${++mid}`, text: t }), idle = async (id) => { for (let i = 0; i < 400 && H.chats.isRunning(id); i++) await sleep(25); };
  for (const id of [L, M]) { H.chats.set(id, { title: id === L ? "docs" : "tests" }); say(id, "hello"); await idle(id); }

  const P = await tab(`${origin}/agents/?setup=1`, true); tabs.push(P);
  await P.ev(`(localStorage.setItem("sb-ui", "next"), true)`);
  await P.go(`${origin}/agents/?speed=20#${H.transport.pairing().query}`); await P.front(true);
  await P.until(`!!document.querySelector('dialog[open] .sb-yes')`); await P.click("dialog[open] .sb-yes");
  await P.until(`!!document.querySelector('#threads .thread[data-thread="${L}"]')`, 15_000);

  // ---- off by default
  await P.front(false);
  let [q] = await ask(L, "Which branch?");
  ok(await quiet(0) && !(await P.ev(`window.__asked`)) && !(await P.ev(`localStorage.getItem("sb-notices-v1")`)), "off until turned on: a question shows nothing on the desktop, and the browser isn't asked", last);

  // ---- the line beside the first question
  await P.front(true);
  await P.click("#threads .asks-row");
  const LINE = "#ask-drawer .ask-desk";
  ok(await P.seen(`document.querySelector("${LINE} .ask-tell")?.textContent === "Tell me on the desktop when an agent asks"`), "the first question has one line that offers it");
  const LISTED = (id) => `!!document.querySelector('#ask-drawer .ask[data-q="${id}"]')?.getClientRects().length`;
  /** The questions opened from the side's row, till this one is there (the row may be drawn anew under a press). */
  const opened = async (id) => { for (let i = 0; i < 20 && !(await P.ev(LISTED(id))); i++) { await P.ev(`(document.querySelector("#threads .asks-row")?.click(), true)`); if (await P.seen(LISTED(id), 1500)) break; } await P.until(LISTED(id)); };
  // (its cross: never again, under no question, nor after a reload)
  const noLine = async () => { await sleep(300); return !(await P.ev(`!!document.querySelector("${LINE}")`)); };
  await P.click(`${LINE} .ask-tell-no`);
  const gone = await noLine(), [q2] = await ask(L, "And which name?");
  await P.until(LISTED(q2)); H.chats.dismiss(L, q);
  await P.until(`!(${LISTED(q)})`); const under = await noLine();
  await P.go(`${origin}/agents/?speed=20&chat=${L}`); await P.front(true);
  await opened(q2);
  ok(gone && under && await noLine(), "its cross is remembered: not offered under the next question, nor after a reload", { gone, under });
  // (as in a browser where it wasn't offered yet)
  H.chats.dismiss(L, q2); await P.ev(`(localStorage.removeItem("sb-notices-offered-v1"), true)`);
  await P.go(`${origin}/agents/?speed=20&chat=${L}`); await P.front(true);
  [q] = await ask(L, "Which branch?");
  await opened(q); await P.until(`!!document.querySelector("${LINE} .ask-tell")`);
  if (process.env.SHOT) { await P.send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 860, deviceScaleFactor: 1, mobile: false }); await sleep(500); writeFileSync(`${process.env.SHOT}-line.png`, Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64")); }
  ok(!(await P.ev(`window.__asked`)), "…the browser still not asked");
  await P.ev(`(localStorage.setItem("t-says", "denied"), true)`);
  await P.click(`${LINE} .ask-tell`);
  ok(await P.seen(`/blocks notifications/.test(document.querySelector("${LINE}")?.textContent) && /icon left of the address/.test(document.querySelector("${LINE}").textContent)`) && (await P.ev(`window.__asked`)) === 1 && !(await P.ev(`localStorage.getItem("sb-notices-v1")`)), "refused: said in words, with how to change that; it stays off", await P.ev(`document.querySelector("${LINE}")?.textContent`));
  H.chats.dismiss(L, q);
  await P.until(`!document.querySelector("#ask-drawer .ask")?.getClientRects().length`);

  // ---- Settings
  const DLG = `document.querySelector("dialog.om-set-dlg[open]")`, box = (c) => `${DLG}.querySelector("input.${c}")`;
  // (what the notifications' part of Settings shows)
  const SEC = `(${box("set-notices")}.closest(".om-set-sec").innerText.trim())`;
  const settings = async () => { await P.ev(`(document.querySelector("#side-settings").click(), true)`); await P.until(`!!${DLG}`); }, shut = () => P.ev(`(${DLG}?.close(), true)`);
  await settings();
  ok(await P.ev(`!${box("set-notices")}.checked && /^Notifications\\s+Tell me on the desktop when an agent asks\\s+Your browser blocks notifications for this site\\. Allow them at the icon left of the address\\.$/.test(${SEC})`), "Settings: off, and why it can't be turned on; nothing else is said", await P.ev(SEC));
  await P.ev(`(${box("set-notices")}.click(), true)`); await sleep(200);
  ok(await P.ev(`!${box("set-notices")}.checked && window.__asked === 1`), "…a press there, refused still: the box stays empty");
  await P.ev(`(localStorage.removeItem("t-permission"), localStorage.setItem("t-says", "default"), true)`);
  await P.ev(`(${box("set-notices")}.click(), true)`);
  ok(await P.seen(`/so it stays off/.test(${DLG}.innerText) && !${box("set-notices")}.checked`), "the browser's question left without an answer: it stays off, and says so");
  await P.ev(`(localStorage.setItem("t-says", "granted"), true)`);
  await P.ev(`(${box("set-notices")}.click(), true)`);
  ok(await P.seen(`${box("set-notices")}.checked && !/stays off/.test(${DLG}.innerText)`), "allowed: on");
  ok(await P.ev(`/^Notifications\\s+Tell me on the desktop when an agent asks\\s+Hide the text$/.test(${SEC})`), "…then its text can be hidden, and no sentence stands there", await P.ev(SEC));
  if (process.env.SHOT) { await sleep(300); writeFileSync(`${process.env.SHOT}-settings.png`, Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64")); }
  await shut();
  // (on a phone: why not, in a few words)
  const UA = await P.ev("navigator.userAgent");
  await P.send("Emulation.setUserAgentOverride", { userAgent: "Mozilla/5.0 (Linux; Android 15) Chrome/140.0 Mobile Safari/537.36" }); await settings();
  ok(await P.ev(`${box("set-notices")}.disabled && /^Notifications\\s+Tell me on the desktop when an agent asks\\s+Not on phones or tablets\\.$/.test(${SEC})`), "on a phone: that it can't be, and no more", await P.ev(SEC));
  await shut(); await P.send("Emulation.setUserAgentOverride", { userAgent: UA });
  // (the offer's line, allowed)
  await P.ev(`(localStorage.removeItem("sb-notices-v1"), localStorage.removeItem("sb-notices-offered-v1"), true)`);
  await P.go(`${origin}/agents/?speed=20&chat=${L}`); await P.front(true);
  [q] = await ask(L, "Which branch?");
  await opened(q); await P.until(`!!document.querySelector("${LINE} .ask-tell")`); await P.click(`${LINE} .ask-tell`);
  ok(await P.seen(`document.querySelector("${LINE}")?.textContent === "On"`), "the offer taken: “On”", await P.ev(`document.querySelector("${LINE}")?.textContent`));
  H.chats.dismiss(L, q); await P.until(`!document.querySelector("#ask-drawer .ask")?.getClientRects().length`);

  // ---- two tabs, one notification
  const Q = await tab(`${origin}/agents/?speed=20`, false); tabs.push(Q);
  await Q.until(`!!document.querySelector("#threads .thost .conn.on")`, 15_000);
  await P.front(false);
  [q] = await ask(L, "Merge it now?\nThe checks are green.");
  ok(await upTo((s) => s.now.length === 1 && s.now[0].title === "docs asks" && s.now[0].body === "Merge it now?"), "a question, two tabs open: one notification, with the agent's name and the question's first line", last);
  ok(await quiet(1) && last.now.length === 1, "…and no second one from the other tab", last);
  // (taken back, or answered, on another computer)
  H.chats.dismiss(L, q);
  ok(await upTo((s) => !s.now.length), "closed elsewhere: it goes", last);

  // ---- a tab in front, whichever
  await Q.front(true);
  [q] = await ask(L, "Seen at once?");
  ok(await quiet(1), "a tab of the page is in front: none, also from the tab behind", last);
  await Q.front(false);
  ok(await quiet(1), "…nor afterwards: it was there to see", last);
  H.chats.dismiss(L, q);

  const speaks = async () => { for (const T of tabs) if (await T.ev(`window.__shown.some((x) => x.open)`)) return T; };
  const turn = async (meta) => { say(M, "slow work"); for (let i = 0; i < 200 && !H.chats.isRunning(M); i++) await sleep(10); await sleep(300); if (meta) await H.tools.call(M, "turn_meta", meta); await idle(M); };
  // ---- the tab that speaks loses the computer, another still has it
  {
    const ON = `!!document.querySelector("#threads .thost .conn.on")`;
    /** connected again: at once in a tab that can be seen, which isn't one the person is in (__front) */
    const back = async (T) => { await T.ev(`cut(false)`); await T.send("Page.bringToFront"); await T.ev(`(dispatchEvent(new Event("online")), true)`); await T.until(ON, 30_000); };
    let was = (await shown()).loud;
    await P.ev(`cut(true)`); await P.until(`!${ON}`);
    await Q.front(true);
    [q] = await ask(L, "Seen in the other tab?");
    await sleep(2200); await Q.front(false);
    await back(P);
    ok(await quiet(was), "the tab that speaks isn't connected, and a question is seen in one that is: none, nor once it's connected again", last);
    H.chats.dismiss(L, q);
    [q] = await ask(L, "Closed meanwhile?");
    ok(await upTo((s) => s.now.length === 1 && s.loud === was + 1), "(connected again, it speaks)", last);
    await P.ev(`cut(true)`); await P.until(`!${ON}`);
    H.chats.dismiss(L, q);
    ok(await upTo((s) => !s.now.length), "its connection lost again, and the question closed: it goes, as the other tab says so", last);
    await back(P);
    // (whichever speaks is cut off now: the other goes on in its place, with what only it heard, and can open)
    for (const what of ["a question in a chat made since", "a turn marked high"]) {
      was = (await shown()).loud;
      [q] = await ask(L, "Who speaks?"); await upTo((s) => s.now.length === 1 && s.loud === was + 1);
      const one = await speaks(), two = tabs.find((x) => x !== one); H.chats.dismiss(L, q); await upTo((s) => !s.now.length);
      await one.ev(`cut(true)`); await one.until(`!${ON}`);
      let id = M, came;
      if (what.startsWith("a turn")) {
        await turn({ subject: "Only one tab heard", priority: "high" });
        came = await upTo((s) => s.now.length === 1 && s.loud === was + 2 && s.now[0].title === "tests needs you");
      } else {
        id = H.chats.create("claude", "newer").id; H.chats.set(id, { title: "newer" });
        [q] = await ask(id, "Can you open this?");
        came = await upTo((s) => s.now.length === 1 && s.loud === was + 2 && s.now[0].title === "newer asks");
      }
      const by = await speaks(), saw = last;
      await by?.ev(`(window.focus = () => { window.__front = true; }, window.__shown.find((x) => x.open).n.onclick(), true)`);
      ok(came && by === two && await by.seen(`new URLSearchParams(location.search).get("chat") === "${id}"${id === M ? "" : ` && !!document.querySelector('#ask-drawer .ask[data-q="${q}"]')?.getClientRects().length`}`), `the tab that spoke has lost the computer: ${what} is told of once, by the tab that has it, and a press opens it there`, { came, other: by === two, saw });
      await two.front(false); if (id !== M) H.chats.dismiss(id, q);
      await back(one);
      await upTo((s) => !s.now.length);
    }
    // (a tab that has it crashes, which says nothing of that; then the others lose the computer)
    {
      const X = await tab(`${origin}/agents/?speed=20`, false); await X.until(ON, 20_000); await sleep(1000);
      const dead = new Promise((r) => B.handlers.add((m) => { if (m.sessionId === X.sessionId && m.method === "Inspector.targetCrashed") r(true); }));
      await X.send("Inspector.enable"); void X.send("Page.crash").catch(() => {});
      const crashed = await Promise.race([dead, sleep(10_000)]);
      for (const T of tabs) { await T.ev(`cut(true)`); await T.until(`!${ON}`); }
      const asked = () => Promise.all(tabs.map((T) => T.ev(`window.__turns`))), a = await asked(); await sleep(2000); const b = await asked();
      ok(crashed && b.every((n, i) => n - a[i] <= 3), "a tab that has the computer crashes, and those left lose it: they don't ask for their turn to speak without end", { crashed, a, b });
      for (const T of tabs) await back(T);
      was = (await shown()).loud; [q] = await ask(L, "After the crash?");
      ok(await upTo((s) => s.now.length === 1 && s.loud === was + 1), "…and connected again, one of them tells", last);
      H.chats.dismiss(L, q); await upTo((s) => !s.now.length);
    }
  }

  // ---- several are one, with a number
  const before3 = (await shown()).loud, two = await ask(L, ["First?", "Second?"]), [third] = await ask(M, "Third?");
  ok(await upTo((s) => s.now.length === 1 && s.now[0].title === "3 things wait for you" && s.now[0].body === "docs, tests"), "several at once: one, with their number and whose they are", last);
  ok((await shown()).loud === before3 + 1, "…told of once", await shown());
  H.chats.dismiss(L, two[0]); H.chats.dismiss(M, third);
  ok(await upTo((s) => s.now.length === 1 && s.now[0].title === "docs asks" && s.now[0].body === "Second?" && !s.now[0].loud), "two of them closed: it says what is left, without a sound", last);

  // ---- a press
  const S = await speaks();
  await S.ev(`(window.focus = () => { window.__front = true; window.__forward = true; }, window.__shown.find((x) => x.open).n.onclick(), true)`);
  ok(await S.seen(`window.__forward && new URLSearchParams(location.search).get("chat") === "${L}" && !!document.querySelector('#ask-drawer .ask[data-q="${two[1]}"]')?.getClientRects().length && !!document.activeElement.closest('.ask[data-q="${two[1]}"]')`), "a press: the tab comes forward at that question, the caret in its answer", await S.ev(`[location.search, document.querySelector("#ask-drawer")?.innerText]`));
  ok(!(await shown()).now.length, "…and the notification is gone");
  ok(!(await S.ev(`!!document.querySelector("${LINE}")`)), "the line isn't offered a second time");
  H.chats.dismiss(L, two[1]);
  await S.front(false);

  // ---- what another tab says that hasn't the form of it (an older page's, say)
  {
    const was = (await shown()).loud;
    await P.ev(`(() => { const c = new BroadcastChannel("sb-notices"), w = { key: "odd/1", chat: "odd", who: "odd", kind: "ask", text: "Odd?", at: 1 };
      for (const its of [[null], [1], [{ ...w, text: 5 }], [{ ...w, who: null }], [{ ...w, kind: "else" }], [{ ...w, at: "x" }], [{ ...w, key: undefined }], "no", { length: 1 }]) { c.postMessage({ own: "odd", its, hosts: [] }); c.postMessage({ own: "odd", its: [], hosts: [{ id: ${JSON.stringify(H.keys?.id ?? "x")}, sure: true, its }, null, 5, { id: 5, sure: true, its: [] }] }); }
      for (const m of [null, 5, "x", { own: 5 }, { seen: 5 }, { own: "odd", its: [], hosts: [] }]) c.postMessage(m); c.close(); return true; })()`);
    ok(await quiet(was) && !last.now.length && tabs.every((x) => !x.errors.length), "what another tab says in another form is left out: nothing shown, no exception", { last, errors: tabs.flatMap((x) => x.errors) });
    [q] = await ask(L, "Still told?");
    ok(await upTo((s) => s.now.length === 1 && s.now[0].title === "docs asks"), "…and what waits is told of as before", last);
    H.chats.dismiss(L, q); await upTo((s) => !s.now.length);
  }

  // ---- the sounds
  {
    await sleep(10_200);
    const all = async () => (await Promise.all(tabs.map((T) => T.ev(`window.__shown.filter((x) => x.loud).map(({ title, body, sound, at }) => ({ title, body, sound, at }))`)))).flat().sort((x, y) => x.at - y.at);
    const n = (await all()).length, qs = [];
    const come = async (t, k) => { qs.push((await ask(L, t))[0]); for (let i = 0; i < 160 && (await all()).length < n + k; i++) await sleep(50); };
    await come("One?", 1); await come("Two?", 2); await sleep(10_200); await come("Three?", 3);
    const three = (await all()).slice(n);
    ok(three.length === 3 && three[1].at - three[0].at < 10_000 && three.map((x) => x.sound).join() === "true,false,true", "a second one within ten seconds comes up at once, without a sound; a later one has it again", three);
    const rang = (await all()).filter((x) => x.sound).map((x) => x.at);
    ok(rang.length > 2 && rang.every((t, i) => !i || t - rang[i - 1] >= 9900), "never two sounds within ten seconds, whichever tab spoke", rang);
    for (const x of qs) H.chats.dismiss(L, x);
    await upTo((s) => !s.now.length);
  }

  // ---- a storage that takes nothing more
  {
    for (const T of tabs) await T.ev(`(() => { const real = Storage.prototype.setItem; window.__room = () => { Storage.prototype.setItem = real; return true; }; Storage.prototype.setItem = function (k, v) { if (k === "sb-notices-told-v1") throw new DOMException("full", "QuotaExceededError"); return real.call(this, k, v); }; return true; })()`);
    const was = (await shown()).loud; [q] = await ask(L, "Is it full?");
    const came = await upTo((s) => s.now.length === 1 && s.loud === was + 1);
    for (let i = 0; i < 3; i++) { for (const T of tabs) await T.ev(`(dispatchEvent(new Event("focus")), true)`); await sleep(1500); }
    ok(came && await quiet(was + 1) && last.now.length === 1 && last.now[0].title === "docs asks", "what was told can't be written, the storage being full: told all the same, and once", last);
    H.chats.dismiss(L, q); const goes = await upTo((s) => !s.now.length); [q] = await ask(L, "And the next?");
    ok(goes && await upTo((s) => s.now.length === 1 && s.loud === was + 2 && s.now[0].title === "docs asks"), "…it goes, and the next one is told too", last);
    H.chats.dismiss(L, q); await upTo((s) => !s.now.length);
    for (const T of tabs) await T.ev(`window.__room()`);
  }

  // ---- an approval; a turn marked high; nothing else. (All in a chat that no tab has open, nor had since it was loaded: the
  //      host tells a page less of those)
  for (const T of tabs) { await T.go(`${origin}/agents/?speed=20&chat=${L}`); await T.front(false); await T.until(`!!document.querySelector("#threads .thost .conn.on") && !!document.querySelector('#threads .thread.on[data-thread="${L}"]')`, 20_000); }
  let loud = (await shown()).loud;
  const open = await Promise.all(tabs.map((T) => T.ev(`[...document.querySelectorAll("#threads .thread.on")].map((b) => b.dataset.thread)`)));
  ok(open.length > 1 && !open.flat().includes(M), "the chat isn't open in any tab", { M, open });
  H.chats.set(M, { mode: "default" }); // (its program asks first)
  say(M, "ask touch one");
  ok(await upTo((s) => s.now.length === 1 && s.now[0].title === "tests waits for your yes" && /touch one/.test(s.now[0].body)), "an approval that waits is told of", last);
  H.chats.decide(M, H.chats.openApprovals(M)[0].id, "no");
  ok(await upTo((s) => !s.now.length), "…and it goes once it is decided", last);
  await idle(M);
  loud = (await shown()).loud;
  await turn(null); await turn({ subject: "For the record", priority: "low" });
  ok(await quiet(loud), "turns that end, one of them marked low: nothing", last);
  await turn({ subject: "The results are in", priority: "high" });
  ok(await upTo((s) => s.now.length === 1 && s.now[0].title === "tests needs you" && s.now[0].body === "The results are in"), "a turn its agent marked high: told of as it ends", last);
  say(M, "thanks"); await idle(M);
  ok(await upTo((s) => !s.now.length), "…gone once the person wrote there, from anywhere", last);

  // (one with a question in it: the question tells of it)
  {
    loud = (await shown()).loud;
    say(M, "slow work"); for (let i = 0; i < 200 && !H.chats.isRunning(M); i++) await sleep(10);
    const [x] = await ask(M, "Which of the two?"); await H.tools.call(M, "turn_meta", { subject: "A choice", priority: "high" });
    const one = await upTo((s) => s.now.length === 1 && s.now[0].title === "tests asks"); await idle(M); await sleep(500);
    H.chats.dismiss(M, x);
    ok(one && await quiet(loud + 1) && !last.now.length, "a question in a turn marked high: one for both, and nothing more once it is closed", last);
  }
  // (no longer allowed, and nobody has looked at the page since)
  {
    loud = (await shown()).loud;
    await P.ev(`(localStorage.setItem("t-permission", "denied"), true)`);
    const [x] = await ask(M, "Is it allowed?");
    const none = await quiet(loud), told = await P.ev(`Object.keys(JSON.parse(localStorage.getItem("sb-notices-told-v1") ?? "{}").told ?? {}).includes("${M}/${x}")`);
    await P.ev(`(localStorage.setItem("t-permission", "granted"), true)`);
    for (const T of tabs) await T.ev(`(document.dispatchEvent(new Event("visibilitychange")), true)`);
    ok(none && !told && await upTo((s) => s.now.length === 1 && s.loud === loud + 1 && s.now[0].title === "tests asks"), "the browser's leave taken back: nothing counts as told; given again, what waits is told of", { none, told, last });
    H.chats.dismiss(M, x); await upTo((s) => !s.now.length);
  }

  // ---- a key, and hidden text
  await ask(L, `Is ${KEY} the right key?`);
  ok(await upTo((s) => s.now.length === 1 && s.now[0].title === "docs asks" && s.now[0].body === ""), "a question with a key in it: told of without its text", last);
  await P.front(true); await settings();
  await P.ev(`(${box("set-notices-hide")}.click(), true)`); await shut(); await P.front(false);
  ok(await upTo((s) => s.now.length === 1 && s.now[0].title === "An agent asks you something" && s.now[0].body === ""), "the text hidden: also in the one that is up", last);
  for (const x of H.chats.openQuestions(L)) H.chats.dismiss(L, x.id);
  await upTo((s) => !s.now.length);
  await ask(L, "Private words?");
  ok(await upTo((s) => s.now.length === 1 && s.now[0].title === "An agent asks you something" && s.now[0].body === "") && !/docs|Private/.test(JSON.stringify(last ?? (await shown()).now)), "…and in the next: no name, no words", last);

  // ---- the tab that speaks is closed
  loud = (await shown()).loud;
  const T = await speaks(), other = tabs.find((x) => x !== T), had = await other.ev(`window.__shown.filter((x) => x.loud).length`);
  await T.send("Page.navigate", { url: "about:blank" }); tabs.splice(tabs.indexOf(T), 1);
  ok(await upTo((s) => s.now.length === 1 && !s.now[0].loud) && (await other.ev(`window.__shown.filter((x) => x.loud).length`)) === had, "the tab that spoke is closed: another shows it on, without a sound", last);

  // ---- another account
  who = "acct-2";
  const R = await tab(`${origin}/agents/?speed=20`, true); tabs.push(R);
  await R.until(`localStorage.getItem("sb-hosts-owner") === "acct-2"`, 15_000);
  ok(await upTo((s) => !s.now.length), "somebody else signs in, in another tab: it goes at once", last);
  ok(await R.ev(`["sb-notices-v1", "sb-notices-told-v1", "sb-notices-offered-v1"].every((k) => localStorage.getItem(k) === null)`), "…and nothing of the choice, nor of what was told, is left: off for them", await R.ev(`JSON.stringify({ ...localStorage })`));
  await R.front(false); const before = (await shown()).loud;
  await ask(M, "For the first person?");
  ok(await quiet(before) && !last.now.length, "…and no question of the first person's is told of any more", last);
  // (turned on by one person, and the browser's question answered once another is signed in)
  {
    await R.ev(`(localStorage.removeItem("t-permission"), window.__held = new Promise((r) => { window.__answer = r; }), true)`);
    const asked = await R.ev(`window.__asked`);
    await R.front(true); await R.ev(`(document.querySelector("#side-settings").click(), true)`); await R.until(`!!${DLG}`);
    await R.ev(`(${box("set-notices")}.click(), true)`); await R.until(`window.__asked === ${asked + 1}`);
    who = "acct-3";
    const N = await tab(`${origin}/agents/?speed=20`, false); tabs.push(N);
    await N.until(`localStorage.getItem("sb-hosts-owner") === "acct-3"`, 15_000); await sleep(500);
    await R.ev(`(window.__answer(), true)`); await sleep(500);
    ok(await R.ev(`localStorage.getItem("t-permission") === "granted" && ["sb-notices-v1", "sb-notices-told-v1"].every((k) => localStorage.getItem(k) === null)`), "turned on, and another account comes before the browser's question is answered: it stays off for them", await R.ev(`JSON.stringify({ ...localStorage })`));
    // (a turn marked high, and its computer forgotten here. That computer lets this browser go too, and a tab may hear of
    //  that first. Then the same with the two apart: let go there, the tab that speaks the only
    //  one still connected, so that no other speaks in its place; and forgotten here after)
    for (const first of [false, true]) {
    await N.go(`${origin}/agents/?speed=20#${H.transport.pairing().query}`); await N.front(true);
    await N.until(`!!document.querySelector('dialog[open] .sb-yes')`); await N.click("dialog[open] .sb-yes");
    await N.until(`!!document.querySelector('#threads .thread[data-thread="${L}"]')`, 15_000);
    for (const id of [L, M]) for (const x of H.chats.openQuestions(id)) H.chats.dismiss(id, x.id);
    await N.ev(`(document.querySelector("#side-settings").click(), true)`); await N.until(`!!${DLG}`); await N.ev(`(${box("set-notices")}.checked || ${box("set-notices")}.click(), true)`); await N.until(`${box("set-notices")}.checked`);
    await N.ev(`(${DLG}.close(), true)`); await N.front(false); await sleep(500);
    await turn({ subject: "Look at this", priority: "high" });
    const came = await upTo((s) => s.now.length === 1 && s.now[0].title === "tests needs you");
    let went = true;
    if (!first) {
      // (what another tab says went is an older turn of the same chat, and what has another form: this one stays)
      await N.ev(`(() => { const c = new BroadcastChannel("sb-notices"); c.postMessage({ gone: ["${M}/told", 7, null] }); setTimeout(() => c.close(), 200); return true; })()`); await sleep(600);
      ok((await shown()).now.length === 1, "another tab says that another turn of that chat went, an older one or another computer's: this one is still told of", await shown());
    }
    const teller = first ? await speaks() : null;
    const only = first ? tabs.filter((x) => x !== teller) : [];
    if (first) {
      for (const x of only) await x.ev(`cut(true)`);
      await sleep(600);
      const alone = (await teller?.ev(`window.__shown.some((x) => x.open)`)) === true;
      await N.ev(`(window.__said = [], window.__ear = new BroadcastChannel("sb-notices"), window.__ear.onmessage = (e) => window.__said.push(e.data), true)`);
      const its = await N.ev(`JSON.parse(localStorage.getItem("sb-notices-told-v1")).up`);
      for (const d of H.transport.sessions.list().devices) H.transport.sessions.removeHere(d.key);
      went = alone && await upTo((s) => !s.now.length);
      // (and no other tab shows it on)
      await sleep(1000); went &&= !(await shown()).now.length;
      // (the other tabs hear of that turn alone: one of them may have a newer one of the same chat, the computer paired again,
      //  or one of a chat of that id on another computer)
      const heard = await N.ev(`(window.__ear.close(), window.__said.filter((m) => m.gone || m.seen))`);
      ok(its.length === 1 && its[0].startsWith(`${M}/t`) && JSON.stringify(heard) === JSON.stringify([{ gone: its }]), "…and the other tabs are told of that turn by its key, not of the whole chat", { its, heard });
    }
    await N.ev(`(window.confirm = () => true, document.querySelector("#threads .thost .thost-name").click(), true)`);
    const PAGE = `document.querySelector("dialog.host-page-dlg[open]")`; await N.until(`!!${PAGE}`);
    await N.ev(`([...${PAGE}.querySelectorAll("button")].find((b) => b.textContent.startsWith("Forget ")).click(), true)`);
    const forgot = await N.seen(`JSON.parse(localStorage.getItem("sb-hosts-v1") ?? "[]").length === 0`, 20_000);
    ok(came && went && forgot && await upTo((s) => !s.now.length), first ? "a turn marked high, and its computer lets this browser go: it goes, and stays gone once that is forgotten here" : "a turn marked high, and its computer forgotten here: it goes", { came, went, forgot, last, by: await Promise.all(tabs.map((T) => T.ev(`[window.__shown.some((x) => x.open), localStorage.getItem("sb-hosts-v1"), document.querySelectorAll("#threads .thost").length, document.querySelector("dialog[open]")?.innerText.slice(0, 200) ?? ""]`))) });
    for (const x of only) await x.ev(`cut(false)`);
    }
  }
  // (the browser's own takes what the page gives it)
  await B.send("Browser.grantPermissions", { origin, permissions: ["notifications"] });
  const own = await R.ev(`(() => { try { const n = new __own("docs asks", { body: "Which?", tag: "sb-notices", icon: "/icons/icon-192.png", silent: false, renotify: true }), m = new __own("docs asks", { body: "Which?", tag: "sb-notices", icon: "/icons/icon-192.png", silent: true }); n.close(); m.close(); return __own.permission; } catch (e) { return String(e); } })()`);
  ok(own === "granted", "the browser's own notification takes these words and choices", own);
  ok(tabs.every((x) => !x.errors.length), "no exceptions on the pages", tabs.flatMap((x) => x.errors));
} catch (e) {
  ok(false, `stopped: ${String(e?.stack ?? e).slice(0, 500)}`);
} finally {
  try { H.stop(); } catch {}
  B.close?.(); site.stop(true); dist?.kill("SIGKILL");
  await sleep(200);
  rmSync(home, { recursive: true, force: true });
}
done();
