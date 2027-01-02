// ci: web-hosts.1 order=51 runner=bun chrome
// What a person wrote on the Agents page for a host and hadn't sent or saved when their sign-in ended (page/unsent.ts,
// page/signed-out.ts), in headless Chrome on the built page with a real host (host/src/main.ts, stand-ins for its agents)
// and this test's answer for who is signed in: words typed a moment before are kept; the message and the answer are there
// to copy; the same account has them back; taking the chats out of this browser asks once, and names all that goes with
// them, a file's unsaved text too; another account never sees any of it, nor in a tab that was
// elsewhere meanwhile, whichever host it pairs.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-signed-out-typed.mjs
import "../own-home.mjs";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check } from "../../host/test/kit.mjs";
import { startHost } from "../../host/test/host-yes.mjs";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const { ok, done } = check("agents-signed-out-typed"), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let dist, who = "acct-1", unanswered = 0;
const port = await startServe(() => (dist = spawn("python3", [join(import.meta.dirname, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const atIt = new Set(); // (what the site is still answering: said when the run stops)
const site = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 60, fetch: async (r) => {
  const u = new URL(r.url);
  if (u.pathname === "/api/share/me") return who === null ? Response.json({ error: "sign in first" }, { status: 401 }) : who === "?" ? (unanswered++, new Response("later", { status: 503 })) : Response.json({ account_id: who, name: "Ada", email: "ada@example.com", usage: 0, limits: null });
  atIt.add(u.pathname);
  const a = await fetch(`http://127.0.0.1:${port}${u.pathname}${u.search}`), headers = new Headers(a.headers);
  for (const h of ["content-encoding", "content-length", "transfer-encoding"]) headers.delete(h);
  atIt.delete(u.pathname);
  return new Response(a.body, { status: a.status, headers });
} });
const origin = `http://127.0.0.1:${site.port}`;
const home = mkdtempSync(join(tmpdir(), "sb-signed-out-")), STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const opts = (home) => { mkdirSync(join(home, "work"), { recursive: true }); return { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {}, port: 0 }; };
const H = startHost(opts(home));

const B = await browser({ plain: true });
let said = "";
const seen = async (P, expr, ms = 10_000) => { try { await P.until(expr, ms); return true; } catch (e) { said = `${String(e?.message ?? e).slice(0, 200)} ${await P.ev(SHOWN).catch((x) => String(x))}`; return false; } };
// (what the page shows: said when something didn't come)
const SHOWN = `JSON.stringify([location.search.slice(0, 60), document.readyState, document.querySelector("#threads")?.innerText.slice(0, 200), document.querySelector("#log")?.innerText.slice(-200), document.querySelector("dialog[open]")?.innerText.slice(0, 200), document.querySelector("#threads .thost .conn")?.outerHTML, JSON.parse(localStorage.getItem("sb-hosts-v1") ?? "[]").length])`;
// (all of the page's text and labels: what a person, or a screen reader, could find in it)
const ALL = `(document.body.innerText + [...document.querySelectorAll("[title], [aria-label], textarea, input")].map((e) => e.title + e.getAttribute("aria-label") + (e.value ?? "")).join(" "))`;
const NOTICE = `document.getElementById("signed-out")`, HID = `(${NOTICE}?.dataset.why === "out" && !/lab box|first words/.test(${ALL}))`; // (not the one that says that the site is asked still)
const asks = []; // (each question the page asked: answered yes)
const tab = async () => {
  const P = await B.tab();
  B.handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Page.javascriptDialogOpening") { asks.push(m.params.message); void P.send("Page.handleJavaScriptDialog", { accept: true }); } });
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
const SIDE = `document.querySelector("#threads").innerText`, LOG = `document.querySelector("#log").innerText`;
const pair = async (P) => {
  await P.go(`&n=${Math.random()}#${H.transport.pairing().query}`);
  await seen(P, `!!document.querySelector("dialog[open] .sb-yes")`);
  await P.ev(`(document.querySelector("dialog[open] .sb-yes").click(), true)`);
  return await seen(P, `/lab box/.test(${SIDE}) && !!document.querySelector("#threads .thost .conn.on")`, 15_000);
};
try {
  writeFileSync(join(home, "plan.txt"), "one\n");
  const P = await tab();
  await P.go();
  await P.ev(`(localStorage.setItem("sb-ui", "next"), true)`);
  ok(await pair(P), "(signed in, a host paired)", said);
  await seen(P, `/on lab box/.test(document.querySelector("#who").innerText)`);
  await P.say("first words");
  ok(await seen(P, `document.querySelectorAll("#log .turn").length === 1 && /first words/.test(${LOG}) && /^[a-z2-7]{16}$/.test(new URLSearchParams(location.search).get("chat"))`, 20_000), "(a chat there, answered)", said);
  const chat = new URLSearchParams(await P.ev("location.search")).get("chat");
  // (its box: the part being written in, and the rest)
  const BOX = `(document.querySelector("#editor").innerText + (document.querySelector("#editor textarea")?.value ?? ""))`, ASK = `[...document.querySelectorAll("#ask-drawer .ask")].at(-1)`;
  const TYPED = `JSON.stringify([...(${NOTICE}?.querySelectorAll("textarea") ?? [])].map((t) => t.value))`;
  // (the question's row comes with the host's list, a moment after it was asked: pressed once it's there)
  const answers = async () => {
    const row = await seen(P, `(() => { const r = document.querySelector("#threads .asks-row"); r?.click(); return !!r; })()`, 15_000), box = row && await seen(P, `!!${ASK}?.querySelector(".ask-ed")`);
    if (!box) throw new Error(`${row ? "its row was pressed and the question didn't open" : "the question isn't in the list"}: ${await P.ev(`JSON.stringify([location.search, ${SIDE}, document.querySelector("#ask-drawer")?.outerHTML.slice(0, 300) ?? null, ${LOG}.slice(-300), document.querySelector("#editor").innerText])`)}`);
  };
  const answer = async (t) => {
    await answers();
    await sleep(400);
    const [x, y] = await P.ev(`(() => { const r = (${ASK}.querySelector(".ask-ed .mb-block, .ask-ed textarea") ?? ${ASK}.querySelector(".ask-ed")).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    if (!(await seen(P, `!!document.activeElement?.closest("#ask-drawer .ask")`, 5000))) throw new Error(`the answer's box was pressed and hasn't the caret: ${await P.ev(`document.activeElement?.outerHTML.slice(0, 200)`)}`);
    await P.send("Input.insertText", { text: t });
  };

  // ---- typed a moment before the page notices
  await P.type("half a thought");
  await sleep(700);
  await H.tools.call(chat, "ask_person", { questions: [{ question: "What should the new page be called?" }] });
  // (its first line indented, as code is)
  await answer("    Call it");
  await sleep(700);
  await P.send("Input.insertText", { text: " Agents" });
  await P.type("");
  who = null;
  await sleep(5100);
  await P.send("Input.insertText", { text: " and the rest" });
  await P.ev(`(window.dispatchEvent(new Event("focus")), true)`);
  ok(await seen(P, `${HID} && document.readyState === "complete"`, 6000), "(signed out: the chats are hidden)", said);
  await sleep(700);
  ok(await P.ev(TYPED) === JSON.stringify(["half a thought and the rest", "    Call it Agents"]), "the message and the answer that weren't sent are there to copy, whole", await P.ev(TYPED));
  ok(await P.ev(`/Copy what you typed/.test(${NOTICE}.innerText) && !/new page be called/.test(${ALL})`), "…the question itself isn't", await P.ev(ALL));
  await P.go(); await sleep(700);
  ok(await P.ev(TYPED) === JSON.stringify(["half a thought and the rest", "    Call it Agents"]), "…also after a reload", await P.ev(TYPED));
  const R = await tab();
  await R.go(); await seen(R, `!!${NOTICE}`); await sleep(500);
  ok(await R.ev(TYPED) === "[]", "…and in the tab they were typed in alone", await R.ev(TYPED));
  who = "acct-1";
  await P.go(`&chat=${chat}`);
  ok(await seen(P, `!${NOTICE} && ${BOX}.trim() === "half a thought and the rest"`, 15_000), "signed in again: the message is whole in its box, the last words typed too", await P.ev(BOX));
  await answers();
  ok(await seen(P, `/Call it Agents/.test(${ASK}?.innerText + (${ASK}?.querySelector("textarea")?.value ?? ""))`), "…and so is the answer", await P.ev(`${ASK}?.innerText`));

  // ---- all of it taken out of this browser
  const T = await tab();
  await T.go("&home");
  const row = `[...document.querySelectorAll("#side-files-body .ft-row")].find((r) => /^machine:/.test(r.dataset.place) && /(^|\\/)plan\\.txt$/.test(r.dataset.path ?? ""))`;
  ok(await seen(T, `(() => { const r = window.__row = ${row}; r?.click(); return !!r; })()`, 15_000), "(a file of the host's, opened in Home)", said);
  const EDIT = `[...document.querySelectorAll(".mode-toggle:not(.place-copy):not(.place-reload)")].find((b) => !b.hidden && b.offsetParent !== null)`;
  // (one click opens it. Only where the list was built anew since, and the row clicked is no longer in the page, once more)
  if (!(await seen(T, `(() => { if (document.querySelector("textarea.lf-edit")) return true; const e = ${EDIT}, r = ${row}; if (e) e.click(); else if (r && !window.__row.isConnected) (window.__row = r).click(); return false; })()`, 15_000))) throw new Error(`the file's text can't be edited: ${said}`);
  await T.ev(`(() => { const t = document.querySelector("textarea.lf-edit"); t.focus(); t.setSelectionRange(t.value.length, t.value.length); return true; })()`);
  await T.send("Input.insertText", { text: "mine" });
  writeFileSync(join(home, "plan.txt"), "theirs\n");
  ok(await seen(T, `/changed elsewhere/.test([...document.querySelectorAll(".pane-bar:not([hidden])")].map((b) => b.textContent).join())`, 15_000), "(changed there meanwhile: not saved)", said);
  const FILES = `Object.keys(localStorage).filter((k) => k.startsWith("sb-host-file-kept:")).length + Object.keys(sessionStorage).filter((k) => k.startsWith("sb-location-unsaved:")).length`;
  await sleep(800);
  ok(await T.ev(FILES) > 0, "(its text is kept in this browser)");
  who = null;
  await T.look();
  await seen(T, `!!${NOTICE}`, 6000);
  await sleep(700);
  // (and two of this chat that were sent: one without an answer yet, whose words are in what is typed there as well, and one
  // that came back to the box: that's the message typed)
  await T.ev(`((m) => { localStorage.setItem("sb-host-sent-v1", JSON.stringify([...JSON.parse(localStorage.getItem("sb-host-sent-v1") ?? "[]"), { ...m, id: "sent-1", text: "half a thought", doubt: m.at }, { ...m, id: "sent-2", text: "the rest" }])); return true; })({ of: "acct-1", host: ${JSON.stringify(H.transport.keys.id)}, chat: ${JSON.stringify(chat)}, at: Date.now() })`);
  asks.length = 0;
  // (what the other open tabs write of these words from now on)
  for (const X of [P, R]) await X.ev(`((set) => { window.__back = []; Storage.prototype.setItem = function (k, v) { if (/half a thought|Call it/.test(v)) window.__back.push(k); return set.call(this, k, v); }; return true; })(Storage.prototype.setItem)`);
  await T.ev(`(document.querySelector("#signed-out .so-remove").click(), true)`);
  await seen(T, `!${NOTICE}`, 8000);
  const q = asks.filter((a) => /Remove the copies/.test(a));
  ok(q.length === 1 && /This goes too, not sent or saved yet: a message, a sent message with no answer yet, an answer and your changes to plan\.txt\./.test(q[0]), "Remove these chats from this browser: one question, which names the message, the one sent, the answer and the file", asks);
  ok(await T.ev(FILES) === 0 && !(await T.ev(`/half a thought|Call it/.test(JSON.stringify({ ...localStorage, ...sessionStorage }))`)), "…then nothing of them is left", await T.ev(FILES));
  for (const X of [P, R]) await seen(X, `!${NOTICE} && !localStorage.getItem("sb-hosts-v1")`, 8000);
  ok(!(await P.ev("window.__back.join()")) && !(await R.ev("window.__back.join()")), "…and the other open tabs write none of it", [await P.ev("window.__back"), await R.ev("window.__back")]);

  // ---- another account, and a tab that was on another page meanwhile: with a host of its own, and with the same one
  const seed = (id) => `(() => { const put = (k, v) => sessionStorage.setItem(k, JSON.stringify(v));
    put("sb-host-note-drafts-v1", { ["new " + ${JSON.stringify(id)}]: { description: "ada's note", body: "", kind: "decision", scope: "host", replaces: "" } });
    put("sb-host-board-drafts-v1", { [${JSON.stringify(id)} + "/t1/text"]: "ada's post" });
    put("sb-location-unsaved:" + JSON.stringify(["machine:" + ${JSON.stringify(id)}, "/ada-plan.txt"]), { text: "ada's text", base: "0", at: Date.now() }); return true; })()`;
  const other = async (host, what, back = false) => {
    await T.go("&home");
    await P.go();
    who = "acct-1";
    ok(await pair(P), "(paired again)", said);
    await P.go(`&chat=${chat}`);
    await seen(P, `/first words/.test(${LOG})`, 15_000);
    // (the second time the words of the first are there again: they waited for their account)
    if (back) ok(await seen(P, `${BOX}.trim() === "only Ada's"`, 15_000), "what another account's removal left here is back in its box for its own account", await P.ev(BOX));
    else await P.type("only Ada's");
    await sleep(700);
    who = null; await P.look();
    ok(await seen(P, `${TYPED} === '["only Ada\\'s"]'`, 6000), "(signed out: what was typed is there)", await P.ev(TYPED));
    await P.ev(seed(H.transport.keys.id));
    await P.send("Page.navigate", { url: `${origin}/serve-nothing` }); await sleep(500);
    who = "acct-2";
    await T.go("&home");
    await seen(T, `!localStorage.getItem("sb-hosts-v1")`);
    await T.go(`&n=${Math.random()}#${host.transport.pairing().query}`);
    await seen(T, `!!document.querySelector("dialog[open] .sb-yes")`);
    await T.ev(`(document.querySelector("dialog[open] .sb-yes").click(), true)`);
    ok(await seen(T, `!!document.querySelector("#threads .thost .conn.on")`, 30_000), `(another account signs in and pairs ${what})`, said);
    who = null; await T.look();
    await seen(T, `!!${NOTICE}`, 6000);
    await P.go();
    // (a whole word: a random id in the storage may begin with those letters.
    //  What stands apart for its own account (its mark), and nothing else of it)
    const ada = `(() => { const { "sb-host-early-v1": early, "sb-host-answers-v1": answers, ...rest } = Object.fromEntries([localStorage, sessionStorage].flatMap((s) => Object.entries(s).filter(([k]) => !k.startsWith('sb-host-aside-v1:["acct-1",')))), its = (l) => l.every((x) => !/\\bada\\b/i.test(JSON.stringify(x)) || (x.of === "acct-1" && Date.now() - x.at < 30 * 86400000)); return /\\bada\\b/i.test(${ALL} + JSON.stringify(rest)) || !its(JSON.parse(early ?? "[]")) || !its(Object.values(JSON.parse(answers ?? "{}"))); })()`;
    const asked = await seen(P, `!!${NOTICE}`, 8000); await sleep(500);
    const listed = await P.ev(TYPED), left = await P.ev(ada);
    ok(asked && listed === "[]" && !left, "its sign-in ends, and the first tab comes back: nothing of what the one before wrote is shown; its draft is kept for its own account alone", { asked, listed, left, tab: await P.ev(`JSON.stringify(sessionStorage)`) });
    asks.length = 0;
    await P.ev(`(document.querySelector("#signed-out .so-remove").click(), true)`);
    await seen(P, `!${NOTICE}`, 8000);
    ok(asks.length === 1 && !/goes too/.test(asks[0]), "…and the question names nothing of it", asks);
  };
  const H2 = startHost({ ...opts(join(home, "two")), name: "other box" });
  try { await other(H2, "a host of its own"); await other(H, "the same host", true); } finally { H2.stop(); }

  // ---- the account has removed this browser: files of its computers open here with text that isn't saved (the computer can't be reached)
  const H3 = startHost({ ...opts(join(home, "three")), name: "third box" });
  let on3 = true;
  try {
    writeFileSync(join(home, "three", "open.txt"), "as it is\n");
    writeFileSync(join(home, "three", "open.ipynb"), JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [{ cell_type: "code", id: "c1", metadata: {}, source: "1", execution_count: null, outputs: [] }] }));
    who = "acct-1";
    // (and words in the box of a chat of another computer of the account's, shown in another tab)
    ok(await pair(P), "(the first computer paired again)", said);
    await P.go(`&chat=${chat}`);
    await seen(P, `/first words/.test(${LOG})`, 15_000);
    await P.type(" left in the box"); await sleep(700);
    await T.go("&home");
    await T.go(`&n=${Math.random()}#${H3.transport.pairing().query}`);
    await seen(T, `!!document.querySelector("dialog[open] .sb-yes")`);
    await T.ev(`(document.querySelector("dialog[open] .sb-yes").click(), true)`);
    ok(await seen(T, `/third box/.test(${SIDE})`, 30_000), "(a computer paired)", said);
    await T.go("&home");
    const file = (name) => `[...document.querySelectorAll("#side-files-body .ft-row")].find((r) => r.dataset.place === ${JSON.stringify(`machine:${H3.transport.keys.id}`)} && (r.dataset.path ?? "").split("/").pop() === ${JSON.stringify(name)})`;
    const TA = `document.querySelector("textarea.lf-edit")`, CELL = `document.querySelector(".cell textarea")`, set = (t, v) => T.ev(`(() => { const t = ${t}; t.focus(); t.value = ${JSON.stringify(v)}; t.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: "x" })); return true; })()`);
    // (its tab pressed twice, so the next one opened doesn't take its place)
    const TAB = (name) => `[...document.querySelectorAll("#artifacts [data-tab]")].find((t) => t.dataset.tab.endsWith(${JSON.stringify(name)}))`;
    const show = async (name, ready) => { ok(await seen(T, `(() => { if (${ready}) return true; const r = ${file(name)}; if (r && window.__row !== r) (window.__row = r).click(); const e = ${EDIT}; if (r && window.__row === r && e && !(${ready.includes(CELL) ? CELL : TA})) e.click(); return false; })()`, 20_000), `(${name} opened)`, said); await T.ev(`(${TAB(name)}?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })), true)`); await sleep(300); };
    const to = async (name, ready) => { await T.ev(`(${TAB(name)}?.click(), true)`); return seen(T, ready, 8000); };
    await show("open.ipynb", `!!${CELL} && ${CELL}.value === "1"`);
    await show("open.txt", `!!${TA} && /as it is/.test(${TA}.value)`);
    H3.stop(); on3 = false;
    await sleep(1500);
    ok(await to("open.txt", `!!${TA}`), "(the text file shown)", said); await set(TA, "typed in the text file"); await sleep(900);
    ok(await to("open.ipynb", `!!${CELL}`), "(the notebook shown)", said); await set(CELL, "typed_in_the_notebook = 1"); await sleep(900);
    // (what each of the two shows, in its tab if it has one still, and what is kept of both)
    const WORDS = { "open.txt": "typed in the text file", "open.ipynb": "typed_in_the_notebook" };
    const here = async () => { const l = {}; for (const [name, w] of Object.entries(WORDS)) { await T.ev(`(${TAB(name)}?.click(), true)`); await sleep(500); l[name] = await T.ev(`[[...document.querySelectorAll("textarea, pre, .cell")].some((e) => (e.value ?? e.textContent).includes(${JSON.stringify(w)})), JSON.stringify({ ...localStorage, ...sessionStorage }).includes(${JSON.stringify(w)})]`); } return l; };
    const before = await here();
    ok(Object.values(before).every(([shown, kept]) => shown && kept), "(text typed in both while their computer is away)", before);
    // (the sign-in runs out while the text file is open and typed in: nobody pressed Sign out)
    const MORE = "typed in the text file, and on as it ran out", keeps = () => T.ev(`JSON.stringify({ ...localStorage, ...sessionStorage }).includes(${JSON.stringify(MORE)})`), shows = () => T.ev(`(${ALL} + [...document.querySelectorAll("pre, .cell")].map((e) => e.textContent).join(" ")).includes("typed in the text file")`);
    ok(await to("open.txt", `!!${TA}`), "(the text file shown again)", said);
    await sleep(5100); who = null; await set(TA, MORE); await T.ev(`(window.dispatchEvent(new Event("focus")), true)`);
    ok(await seen(T, `!!${NOTICE}`, 8000), "(its sign-in has run out)", said); await sleep(1200);
    const ranOut = { shown: await shows(), kept: await keeps() };
    ok(!ranOut.shown && ranOut.kept, "a sign-in that runs out while a file is open and typed in: its words, the last ones too, are out of sight and kept", ranOut);
    who = "acct-1"; await T.look();
    ok(await seen(T, `!${NOTICE}`, 10_000), "(signed in again)", said); await sleep(1200);
    ok(await keeps(), "…and signed in again, they are still here, for that file", await T.ev(FILES));
    // (its record gone here, and nothing read of a removal: nobody's word that the text is to go)
    await R.ev(`(localStorage.setItem("sb-hosts-v1", JSON.stringify(JSON.parse(localStorage.getItem("sb-hosts-v1")).filter((r) => r.id !== ${JSON.stringify(H3.transport.keys.id)}))), true)`);
    await sleep(1200);
    const shorter = await here();
    ok(Object.values(shorter).every(([, kept]) => kept), "a computer that's only missing in this browser: what was typed in its open files is kept still", { before, shorter });
    // (another tab has read the removal in the account's key chain, and then the computers go: hostlink/sign-out.ts)
    // (the tab with the chat went to another one as the sign-in ran out: its words were kept, and are in its box as it's opened again)
    await P.go(`&chat=${chat}`);
    ok(await seen(P, `/left in the box/.test(${BOX})`, 15_000), "(a chat's words, typed before the sign-in ran out, are in its box again)", said);
    const inBox = await P.ev(`${BOX}`);
    await R.ev(`(localStorage.setItem("sb-hosts-removed-v1", JSON.stringify({ of: "acct-1", stay: [] })), localStorage.setItem("sb-hosts-v1", "[]"), true)`);
    await sleep(1500);
    const after = await here();
    ok(Object.values(after).every(([shown, kept]) => !shown && !kept), "this browser was removed: what was typed in a computer's open text file and notebook is gone, from the page and from this browser", after);
    await T.ev(`(dispatchEvent(new PageTransitionEvent("pagehide")), true)`); await sleep(700);
    ok(Object.values(await here()).every(([, kept]) => !kept), "…and isn't written again as the page goes", await here());
    const box = await P.ev(`[${ALL}.includes("left in the box"), JSON.stringify({ ...localStorage, ...sessionStorage }).includes("left in the box")]`);
    ok(/left in the box/.test(inBox) && !box[0] && !box[1], "…nor are the words in a chat's box there, in another tab, or shown to copy", { inBox, box });
  } finally { if (on3) H3.stop(); }
  ok(!P.errors.length && !T.errors.length && !R.errors.length, "no page exceptions", [...P.errors, ...T.errors, ...R.errors].slice(0, 3));
} catch (e) { ok(false, `the test ran to its end: ${String(e?.stack ?? e).slice(0, 1500)} (still being answered: ${[...atIt].join(" ") || "nothing"}; last asked: ${JSON.stringify(asks.at(-1) ?? null)})`); }
finally { await B.close(); H.stop(); site.stop(true); dist.kill(); rmSync(home, { recursive: true, force: true }); }
await done();
