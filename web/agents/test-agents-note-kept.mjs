// ci: web-runner-sync.1 order=59 runner=bun chrome
// What is typed in an open note of a whiteboard on one of the person's computers, and the Agents page reloaded, closed or
// crashed before the note is left, in headless Chromium against the assembled host (host/src/main.ts): the whiteboard
// opened again has the note open with it, the file as it was till the note is left; the file changed there meanwhile, or
// the note deleted (both are there); the computer away; the whiteboard renamed meanwhile; and the computer forgotten, which
// takes what was typed with it. The board's frame keeps nothing itself: page/place-board.ts, page/location-file.ts,
// web/page/notes-kept.ts, web/board/note-kept.ts. This browser's own whiteboards: board/test-note-kept.mjs.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-note-kept.mjs
// (ONLY=back, changed, renamed, away or forgotten: that part)
import "../own-home.mjs";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check } from "../../host/test/kit.mjs";
import { startServe } from "../test-port.mjs";
import { startHost } from "../../host/src/main.ts";
import { browser } from "./a14-cases.mjs";

const { ok, done } = check("agents-note-kept", { limitMs: 600_000 }), ONLY = process.env.ONLY ?? "", sleep = (ms) => new Promise((r) => setTimeout(r, ms)), J = JSON.stringify;
let server;
const port = await startServe(() => (server = spawn("python3", [join(import.meta.dirname, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const home = mkdtempSync(join(tmpdir(), "sb-agents-notehome-")), STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
mkdirSync(join(home, "proj"));
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };
let H = startHost({ ...hostOpts, port: 0 });
const LOC = `machine:${H.transport.keys.id}`, PORT = H.transport.loopbackPort;

const B = await browser(), frames = new Map(), contexts = new Map(), KEPT = "sb-host-file-kept:";
B.handlers.add((m) => {
  const p = m.params;
  if (m.method === "Page.javascriptDialogOpening") void B.send("Page.handleJavaScriptDialog", { accept: true }, m.sessionId);
  // (the board's page in its frame, whichever process Chrome gives it)
  else if (m.method === "Target.attachedToTarget" && p.targetInfo.type === "iframe") { frames.set(p.sessionId, m.sessionId); void B.send("Runtime.enable", {}, p.sessionId); }
  else if (m.method === "Target.detachedFromTarget") frames.delete(p.sessionId);
  else if (m.method === "Runtime.executionContextCreated" && p.context.auxData?.isDefault) contexts.set(`${m.sessionId} ${p.context.id}`, [m.sessionId, p.context.id]);
  else if (m.method === "Runtime.executionContextDestroyed") contexts.delete(`${m.sessionId} ${p.executionContextId}`);
  else if (m.method === "Runtime.executionContextsCleared") for (const [k, [s]] of contexts) if (s === m.sessionId) contexts.delete(k);
});
const tab = async () => { const P = await B.tab(); await P.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }); return P; };
const evAt = async (x, sessionId, contextId) => { const r = await B.send("Runtime.evaluate", { expression: x, awaitPromise: true, returnByValue: true, ...(contextId ? { contextId } : {}) }, sessionId, 8000); if (r?.exceptionDetails || !r?.result) throw new Error(J(r?.exceptionDetails ?? r).slice(0, 300)); return r.result.value; };
const inBoard = async (P, x) => {
  const all = [...[...frames].filter(([, s]) => s === P.sessionId).map(([s]) => [s]), ...[...contexts.values()].filter(([s]) => s === P.sessionId || frames.get(s) === P.sessionId)].reverse();
  for (const [s, c] of all) if ((await evAt("location.pathname", s, c).catch(() => "")) === "/frame/board/") return evAt(x, s, c);
  throw new Error("no board frame");
};
const until = async (f, ms = 15_000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(60)) if (await Promise.resolve().then(f).catch(() => false)) return true; return false; };
const need = async (what, f, ms) => { if (!(await until(f, ms))) throw new Error(`timeout: ${what}`); };
const S = "window.sagebrush.board.snapshot()";
const OPEN = `(() => { const e = document.querySelector(".board-editing"); return e && [...e.querySelectorAll("textarea, .me-c, .be-block, [contenteditable]")].filter((x) => !x.parentElement.closest(".me-c")).map((x) => x.value ?? x.innerText).join("|") + "|" + e.innerText; })()`;

const file = (n) => join(home, "proj", n), read = (n) => JSON.parse(readFileSync(file(n), "utf8")), text = (n, id = "b") => read(n).nodes.find((x) => x.id === id)?.text;
const board = (more = {}) => J({ format: "sagebrush-board", version: 1, title: "Plan", nodes: [{ id: "a", text: "first line\n\nlast line", x: 0, y: 0 }, { id: "b", text: "a second note", x: 340, y: 0 }], edges: [], ...more }, null, 1) + "\n";
const row = (n) => `[...document.querySelectorAll("#side-files-body .ft-row:not(.ft-place):not(.ft-trashrow):not(.ft-note)")].find((r) => r.dataset.place === ${J(LOC)} && r.dataset.path.split("/").pop() === ${J(n)})`;
const pane = `[...document.querySelectorAll("#artifacts .pane-host")].find((h) => !h.hidden)`;
const page = async (P, hash = "") => { await P.send("Page.navigate", { url: `${origin}/agents/?speed=20&home&n=${Math.random()}${hash}` }); await P.until(`document.readyState === "complete" && !!document.querySelector("#editor .mb")`, 30_000); await sleep(300); };
/** `n` open beside the chat, its board there */
const show = async (P, n) => {
  if (!(await until(() => P.ev(`/${n}/.test(${pane}?.querySelector(".place-head")?.textContent ?? "")`), 1500))) {
    await need("the folder", () => P.ev(`!!${row("proj")}`), 20_000);
    if (!(await until(() => P.ev(`!!${row(n)}`), 1500))) await P.ev(`(${row("proj")}.click(), 1)`);
    await need("the file", () => P.ev(`(() => { const r = ${row(n)}; r?.click(); r?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, detail: 2 })); return !!r; })()`));
  }
  await need("the board", () => inBoard(P, `!!window.sagebrush?.board?.snapshot?.()?.doc && ${S}.items.length > 0`), 30_000);
  await sleep(500);
};
const spot = async (P, id) => {
  const at = await inBoard(P, `(() => { window.board.render(); const s = ${S}, i = s.items.find((i) => i.id === ${J(id)}), r = window.board.el.getBoundingClientRect(), c = s.camera; return i ? [r.left + (i.x + i.w / 2 - c.x) * c.z, r.top + (i.y + i.h / 2 - c.y) * c.z] : [r.left + 30, r.bottom - 30]; })()`);
  const f = await P.ev(`(() => { const r = ${pane}.querySelector("iframe.board-frame").getBoundingClientRect(); return [r.left, r.top]; })()`);
  return { x: at[0] + f[0], y: at[1] + f[1] };
};
const click = async (P, p, times = 1) => { await P.send("Page.bringToFront"); for (let n = 1; n <= times; n++) for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, ...p, button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: n }); };
const typeIn = async (P, n, id, words) => {
  await show(P, n);
  await need("Edit", () => inBoard(P, `!!window.sagebrushEdit && !sagebrushEdit.isEnded && (document.querySelector('[data-sbb="edit"]').getAttribute("aria-pressed") === "true" || (document.querySelector('[data-sbb="edit"]').click(), false))`));
  await sleep(500);
  // (in sight, however wide the pane is)
  await inBoard(P, `(window.board.setCamera({ x: -20, y: -120, z: 0.8 }), window.board.render(), 1)`);
  await click(P, await spot(P, id), 2);
  await need("a note open", () => inBoard(P, `!!document.querySelector(".board-editing")`));
  await sleep(600);
  await P.send("Input.dispatchKeyEvent", { type: "keyDown", key: "End", code: "End", windowsVirtualKeyCode: 35, modifiers: 2 });
  await P.send("Input.insertText", { text: words });
  await need("the words", () => inBoard(P, `(${OPEN} ?? "").includes(${J(words.trim())})`), 4000);
  await sleep(500);
};
/** the note left, by a press on the board beside it */
const leave = async (P) => { await click(P, await spot(P, "")); await until(() => inBoard(P, `!document.querySelector(".board-editing")`)); };
const crash = async (P) => { void P.send("Page.crash").catch(() => {}); await sleep(400); await B.send("Target.closeTarget", { targetId: P.targetId }).catch(() => {}); await sleep(300); };

try {
  let P = await tab();
  await page(P);
  await P.ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), 1)`);
  await page(P, `#${H.transport.pairing().query}`);
  await need("the question", () => P.ev(`!!document.querySelector("dialog[open] .sb-yes")`));
  await P.ev(`(document.querySelector("dialog[open] .sb-yes").click(), 1)`);
  await need("the host", () => P.ev(`!!${row("proj")}`), 20_000);
  const rows = (T = P) => T.ev(`Object.keys(localStorage).filter((k) => k.startsWith(${J(KEPT)})).map((k) => [k, localStorage.getItem(k)])`);

  if (/back/.test(ONLY) || !ONLY) for (const [how, go] of [["a reload", async () => { await page(P); }], ["closed, and opened in another tab", async () => { await B.send("Target.closeTarget", { targetId: P.targetId }); P = await tab(); await page(P); }], ["a crash", async () => { await crash(P); P = await tab(); await page(P); }]]) {
    const n = `r${how.length}.board.json`;
    writeFileSync(file(n), board());
    await typeIn(P, n, "b", " MINE");
    await go();
    await show(P, n);
    const back = await until(() => inBoard(P, `/a second note MINE/.test(${OPEN} ?? "")`), 10_000);
    ok(back && text(n) === "a second note", `${how}: the note is open again with what was typed in it, the file on the computer as it was`, { open: await inBoard(P, OPEN), text: text(n), rows: (await rows()).map((r) => r.join(" ").slice(0, 300)) });
    ok((await P.ev(`document.activeElement?.tagName`)) !== "IFRAME", `${how}: …and the focus isn't taken from the page`, await P.ev(`document.activeElement?.outerHTML.slice(0, 200)`));
    await leave(P);
    ok(await until(() => text(n) === "a second note MINE"), `${how}: …in the file once the note is left`, text(n));
    ok(await until(async () => !(await rows()).length, 6000), `${how}: …and no longer kept`, await rows());
  }

  // ---- the file changed there while the page was gone
  if (/changed/.test(ONLY) || !ONLY) for (const [what, change, test] of [
    ["the same words changed", (d) => { d.nodes[1].text = "a second note, theirs"; }, (d) => /MINE/.test(d.nodes[1].text) && /theirs/.test(d.nodes[1].text)],
    ["the note deleted", (d) => { d.nodes.splice(1, 1); }, (d) => d.nodes.some((x) => x.text === "a second note MINE")],
  ]) {
    const n = `c${what.length}.board.json`;
    writeFileSync(file(n), board());
    await typeIn(P, n, "b", " MINE");
    await crash(P);
    const d = read(n); change(d); writeFileSync(file(n), J(d, null, 1) + "\n");
    P = await tab(); await page(P); await show(P, n);
    await sleep(3000); await leave(P);
    ok(await until(() => test(read(n))), `${what} in the file on the computer meanwhile: both are there`, read(n).nodes);
    ok(await until(async () => !(await rows()).length, 6000), "…and nothing is left to put back", await rows());
  }

  // ---- the note deleted here on purpose, and the page crashed at once, before the file may have that
  if (/deleted/.test(ONLY) || !ONLY) {
    const n = "deleted.board.json";
    writeFileSync(file(n), board());
    await typeIn(P, n, "b", " MINE");
    const was = (await rows()).length;
    await inBoard(P, `document.querySelector(".ip-bar .ip-delete").click(), 1`);
    await sleep(60);
    const kept = (await rows()).filter((r) => /a whiteboard's note/.test(r[0])).length;
    await crash(P); P = await tab(); await page(P); await show(P, n); await sleep(3000);
    const open = await inBoard(P, OPEN); await leave(P); await sleep(1500);
    ok(was === 1 && kept === 0 && open === null && !/MINE/.test(J(read(n))), "a note deleted as it's written, and the page crashed at once: what was typed in it isn't put back", [was, kept, open, read(n).nodes]);
    await P.ev(`(Object.keys(localStorage).filter((k) => k.startsWith(${J(KEPT)})).forEach((k) => localStorage.removeItem(k)), 1)`);
  }

  // ---- the whiteboard renamed meanwhile, in another tab
  if (/renamed/.test(ONLY) || !ONLY) {
    const n = "before.board.json", to = "after.board.json";
    const rename = async (n, to) => {
      await need("the folder", () => P.ev(`!!${row("proj")}`), 20_000);
      if (!(await until(() => P.ev(`!!${row(n)}`), 1500))) await P.ev(`(${row("proj")}.click(), 1)`);
      await need("the file", () => P.ev(`!!${row(n)}`));
      await P.ev(`(${row(n)}.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 200, clientY: 300 })), 1)`);
      await need("Rename", () => P.ev(`(() => { const b = [...document.querySelectorAll(".ft-menu button")].find((b) => /^Rename/.test(b.textContent)); b?.click(); return !!b; })()`));
      await need("its field", () => P.ev(`(() => { const f = document.querySelector("#side-files-body input.ft-input"); f?.focus(); f?.select(); return !!f; })()`));
      await P.send("Input.insertText", { text: to });
      await P.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
      await need("the new name", () => P.ev(`!!${row(to)}`));
    };
    writeFileSync(file(n), board());
    // (that other tab was there before, so it hasn't the whiteboard open)
    await page(P);
    const Q = await tab(); await page(Q); await typeIn(Q, n, "b", " MINE"); await crash(Q);
    await rename(n, to);
    await show(P, to);
    ok(await until(() => inBoard(P, `/a second note MINE/.test(${OPEN} ?? "")`), 10_000), "the whiteboard renamed while the page that wrote was gone: the note is open again under the new name", [await inBoard(P, OPEN), (await rows()).map((r) => r[0])]);
    await leave(P);
    ok(await until(() => text(to) === "a second note MINE"), "…and goes into that file", text(to));
    // (and one open here, a note being written in it, renamed: the words go with it)
    const last = "last.board.json";
    await typeIn(P, to, "a", " TOO");
    await rename(to, last);
    ok(await until(() => text(last, "a") === "first line\n\nlast line TOO"), "renamed with the note open: its words go into the file", text(last, "a"));
    ok(await until(async () => !(await rows()).length, 6000), "…and nothing is left kept", (await rows()).map((r) => r[0]));
  }

  // ---- the computer away as the note is left, and the page gone then: in the file once it's back, once
  if (/away/.test(ONLY) || !ONLY) {
    const n = "away.board.json";
    writeFileSync(file(n), board());
    await typeIn(P, n, "b", " MINE");
    H.stop();
    await sleep(1000); await leave(P); await sleep(1200);
    await crash(P);
    H = startHost({ ...hostOpts, port: PORT });
    P = await tab(); await page(P); await show(P, n);
    ok(await until(() => text(n) === "a second note MINE", 25_000), "left while the computer was away, and the page crashed: in the file once it's back", [text(n), (await rows()).map((r) => r.join(" ").slice(0, 200))]);
    await sleep(1500);
    ok(read(n).nodes.length === 2 && !(await rows()).length, "…once, and nothing is left kept", [read(n).nodes, await rows()]);
  }

  // ---- the computer forgotten: what was typed on it goes from this browser
  if (/forgotten/.test(ONLY) || !ONLY) {
    const n = "gone.board.json";
    writeFileSync(file(n), board());
    const Q = await tab(); await page(Q); await typeIn(Q, n, "b", " PRIVATE"); await crash(Q);
    ok(/PRIVATE/.test(J(await rows())), "(typed, and its page crashed)");
    await P.ev(`(() => { localStorage.setItem("sb-hosts-v1", "[]"); return 1; })()`);
    const R = await tab(); await page(R); await sleep(1000);
    ok(!/PRIVATE/.test(await R.ev(`document.documentElement.innerText`)), "the computer isn't this browser's any more: what was typed there isn't shown");
  }
} catch (e) { ok(false, String(e?.stack ?? e).slice(0, 500)); }
await B.close();
try { H.stop(); } catch {}
server.kill("SIGKILL");
if (process.env.KEEP !== "1") rmSync(home, { recursive: true, force: true });
done();
