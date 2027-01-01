// ci: web-artifacts.2 order=33 runner=bun chrome
// What's open or runs, in the Activity window (page/open-things.ts, activity/view.ts), in headless Chromium against the
// assembled host with real shells: the host's shell, a folder's shell of this browser's (opened from another of its tabs
// too) and one of another browser's, which can be ended and never opened; ended only once asked, and only the run that was
// listed; whiteboards in Files and beside a chat, shown where they are; many of a kind, a few until asked for; a
// notebook and a whiteboard's code in another tab of this browser, running or idle, stopped from here. And the day's
// wakes, pressed to change how many. (Notebooks there: test-agents-notebook-behind.mjs)
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-open-things.mjs
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServe } from "../test-port.mjs";
import { startHost } from "../../host/test/host-yes.mjs";
import { VerbTable } from "../../host/src/verbs.ts";
import { newDevice, pairedClient } from "../../host/test/client.mjs";
import { browser } from "./a14-cases.mjs";

const here = import.meta.dirname, JS = JSON.stringify, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JS(detail)?.slice(0, 900) : ""}`);
};
const home = mkdtempSync(join(tmpdir(), "sb-openthings-")), STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
mkdirSync(join(home, "proj"));
Object.assign(process.env, { SHELL: "/bin/sh", PS1: "$ ", STUB_LOG: join(home, "stub.log") });
let server, B, H, code = 1;
try {
  const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
  const origin = `http://127.0.0.1:${port}`;
  // (what the test does before a call is answered)
  const before = {}, call0 = VerbTable.prototype.call;
  VerbTable.prototype.call = async function (name, raw, ctx) { await before[name]?.(raw); return call0.call(this, name, raw, ctx); };
  H = startHost({ dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, port: 0, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} });
  const terms = () => H.terms.list({ key: "" });
  // (another of the person's browsers)
  const { client: C } = await pairedClient({ url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, device: newDevice() }, { kind: "browser", code: H.pairingLink().code });
  B = await browser();
  const P = await B.tab(), exceptions = [];
  const page = (P) => {
    const seen = async (expr, ms = 10_000) => { const t = Date.now(); for (;;) { if (await P.ev(expr).catch(() => false)) return true; if (Date.now() - t > ms) return false; await sleep(50); } };
    const body = () => P.ev(`document.querySelector("dialog.win .win-body")?.innerText ?? ""`);
    const row = (re) => `[...document.querySelectorAll("dialog.win .act-run")].find((r) => ${re}.test(r.innerText))`;
    const press = async (expr, ms = 10_000) => { if (!(await seen(`!!(${expr}) && !(${expr}).disabled`, ms))) return false; return P.ev(`((${expr}).click(), true)`); };
    return {
      seen, body, row, press,
      act: async () => { await press(`document.querySelector("#activity-btn")`); return seen(`!!document.querySelector("dialog.win[open]")`); },
      shut: async () => { await press(`document.querySelector('dialog.win [data-key="close"]')`); await seen(`!document.querySelector("dialog.win")`); },
      has: (re, ms) => seen(`${re}.test(document.querySelector("dialog.win .win-body")?.innerText ?? "")`, ms),
      in: (r, t) => press(`[...(${row(r)}?.querySelectorAll("button") ?? [])].find((b) => b.textContent === ${JS(t)})`),
      buttons: (r) => P.ev(`[...(${row(r)}?.querySelectorAll("button") ?? [])].map((b) => b.textContent)`),
    };
  };
  const W = page(P);
  await P.navigate(`${origin}/agents/`);
  await P.ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
  await P.navigate(`${origin}/agents/?speed=20#${H.transport.pairing().query}`);
  await P.until(`!!document.querySelector("dialog[open] .sb-yes")`);
  await P.ev(`(document.querySelector("dialog[open] .sb-yes").click(), true)`);
  await P.until(`!!document.querySelector("#threads .thost .conn")?.classList.contains("on")`);
  await P.ev(`(window.addEventListener("error", (e) => (window.__errors ??= []).push(String(e.message))), document.querySelector("dialog[open]")?.close(), true)`);

  // ---- terminals: the shell, one of this browser's in a folder, one of another browser's
  const S = { cols: 80, rows: 24 }, NAME = "lab box";
  await W.act();
  ok("OT-none", await W.has(/wakes used/) && !/Terminals|Notebooks|Whiteboards/.test(await W.body()), "nothing open: no heading for it", await W.body());
  await W.shut();
  await C.call("term.open", { id: "main", ...S });
  await C.call("term.open", { id: "theirs", ...S, cwd: join(home, "proj") });
  // (this browser's: from the folder's menu in Files)
  const folder = `[...document.querySelectorAll("#side-files-body .ft-row:not(.ft-place)")].find((r) => r.dataset.place === ${JS(`machine:${H.transport.keys.id}`)} && r.dataset.path.split("/").pop() === "proj")`;
  const item = `[...document.querySelectorAll("[role=menu] *, .ft-menu *, .menu *")].find((x) => x.children.length === 0 && x.textContent === "Terminal here")`;
  await P.until(`!!${folder}`, 20_000);
  for (let i = 0; i < 30 && !(await P.ev(`!!${item}`)); i++) { await P.ev(`(${folder}?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 100, clientY: 300 })), true)`); await sleep(300); }
  await P.ev(`((${item}.closest("button") ?? ${item}).click(), true)`);
  const T = "document.querySelector('#host-term')", text = `[...document.querySelectorAll('#host-term .ht-body:not([hidden]) .xterm-rows > div')].map((r) => r.textContent.replace(/\\u00a0/g, " ").trimEnd()).join("\\n")`;
  await W.seen(`/^\\$/m.test(${text})`, 20_000);
  await P.send("Input.insertText", { text: "echo here=$((6*7))" });
  for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" ? { text: "\r" } : {}) });
  await W.seen(`/here=42/.test(${text})`);
  await P.ev(`(${T}.querySelector(".ht-hide").click(), true)`);
  await W.act();
  ok("OT-terminals", await W.has(/Terminals/) && (await P.ev(`[...document.querySelectorAll("dialog.win .act-terminals .act-run")].map((r) => [r.querySelector(".act-t").textContent, r.querySelector(".act-sub").textContent].join(": ")).sort().join("|")`)) === `Shell in a folder: on ${NAME}, in another browser, opened just now|Shell in proj: on ${NAME}, opened just now|Shell: on ${NAME}, opened just now`, "each terminal, where, whose and since when; another browser's folder isn't said", await W.body());
  const MINE = /Shell in proj/, THEIRS = /in another browser/, MAIN = /^Shell\s+on/;
  ok("OT-buttons", JS([await W.buttons(MAIN), await W.buttons(MINE), await W.buttons(THEIRS)]) === JS([["Open", "End"], ["Open", "End"], ["End"]]), "another browser's can be ended, not opened", [await W.buttons(MAIN), await W.buttons(MINE), await W.buttons(THEIRS)]);
  await W.in(MINE, "Open");
  ok("OT-open", await W.seen(`!${T}.hidden && ${T}.querySelector(".ht-tab[aria-selected=true]")?.textContent === "proj" && /here=42/.test(${text}) && !document.querySelector("dialog.win")`) && terms().length === 3, "Open shows this browser's, as it was, and starts none", [await P.ev(`[${text}, ${T}.innerHTML.slice(0, 600), !!document.querySelector("dialog.win")]`), terms().length]);
  await P.ev(`(${T}.querySelector(".ht-hide").click(), true)`);

  // ---- from another tab of this browser, which never had it
  const P2 = await B.tab(), W2 = page(P2);
  await P2.navigate(`${origin}/agents/?speed=20`);
  await P2.until(`!!document.querySelector("#threads .thost .conn")?.classList.contains("on")`);
  await W2.act();
  await W2.in(MINE, "Open");
  ok("OT-open-tab", await W2.seen(`${T}?.querySelector(".ht-tab[aria-selected=true]")?.textContent === "proj" && /here=42/.test(${text})`, 20_000) && terms().length === 3, "another tab of this browser opens the same one", [await P2.ev(`${T}?.innerText`), terms().length]);
  await P2.ev(`(${T}?.querySelector(".ht-hide").click(), true)`);

  await P.send("Page.bringToFront");

  // ---- ended: asked first, the run that was listed only
  await W.act();
  await W.in(THEIRS, "End");
  ok("OT-sure", await W.has(/End this shell on lab box\? What runs in it stops\./) && terms().length === 3 && await P.ev(`document.activeElement?.textContent === "Keep"`), "End asks first, with Keep under the caret", await W.body());
  await W.in(/What runs in it stops/, "Keep");
  ok("OT-keep", await W.seen(`!/What runs in it stops/.test(document.querySelector("dialog.win").innerText)`) && terms().length === 3, "Keep: nothing is ended");
  await W.in(MINE, "End");
  ok("OT-sure-which", await W.has(/End the shell in proj on lab box\?/), "a folder's shell is named as it's asked", await W.body());
  await W.in(/What runs in it stops/, "Keep");
  await W.in(THEIRS, "End"); await W.in(/What runs in it stops/, "End");
  ok("OT-end", await W.seen(`!${W.row(THEIRS)}`) && !terms().some((t) => t.id === "theirs") && terms().length === 2, "another browser's ended from here, and only it", terms());
  // (the shell ends, and another starts in its place, as End is on its way: not the one that was meant)
  const run = terms().find((t) => t.id === "main").run;
  before["term.end"] = async (p) => { if (p.id !== "main") return; delete before["term.end"]; await C.call("term.end", { id: "main" }); await C.call("term.open", { id: "main", ...S }); };
  await W.in(MAIN, "End"); await W.in(/What runs in it stops/, "End");
  ok("OT-run", await W.seen(`/It had ended already/.test(document.querySelector("dialog.win .win-said").textContent)`) && terms().some((t) => t.id === "main" && t.run !== run), "a shell started since isn't the one that was ended", terms());
  // (one that ends as Open is pressed, in a tab just loaded: said, and none is started in its place)
  await P2.send("Page.bringToFront");
  await P2.navigate(`${origin}/agents/?speed=20`);
  await P2.until(`!!document.querySelector("#threads .thost .conn")?.classList.contains("on")`);
  await W2.act(); await W2.has(MINE);
  before["term.attach"] = async (p) => { if (p.id === "main") return; delete before["term.attach"]; H.terms.endOne({ key: [...H.terms.terms.values()].find((t) => t.id === p.id).dev }, p.id); };
  await W2.in(MINE, "Open");
  ok("OT-ended", await W2.seen(`/That terminal has ended/.test(document.querySelector("#toast")?.textContent ?? "") && !${T}?.querySelector(".ht-tab")`) && JS(terms().map((t) => t.id)) === JS(["main"]), "one that has just ended: said, and no other is started in its place", [terms(), await P2.ev(`${T}?.innerText`)]);
  await W2.act();
  ok("OT-gone", await W2.has(/Terminals/) && await W2.seen(`!${W2.row(MINE)}`), "…nor listed any more", await W2.body());
  await W2.shut();
  await P.send("Page.bringToFront");

  // ---- whiteboards: in Files, and beside a chat
  await W.shut();
  await W.press(`document.querySelector("#brand")`);
  await W.press(`[...document.querySelectorAll("#home [data-home=board]")][0]`);
  ok("OT-made", await W.seen(`!!document.querySelector("#artifacts .board-frame")`, 20_000), "(a whiteboard made in Files)");
  await W.press(`[...document.querySelectorAll("#threads [data-thread]")][0]`);
  await W.seen(`!document.body.classList.contains("file-main")`);
  await W.act();
  ok("OT-board", await W.has(/Whiteboards\s+Untitled\s+in Files/) && JS(await W.buttons(/Untitled/)) === JS(["Open"]), "a whiteboard open in Files is listed, by its name", await W.body());
  await W.in(/Untitled/, "Open");
  ok("OT-board-open", await W.seen(`document.body.classList.contains("file-main") && !!document.querySelector("#artifacts .board-frame")?.offsetParent`), "Open shows it there");
  // (its tab closed)
  await W.press(`document.querySelector("#artifacts [data-close]")`);
  await W.seen(`!document.querySelector("#artifacts .board-frame")`);
  await W.act();
  ok("OT-board-closed", await W.has(/wakes used/) && !/Whiteboards/.test(await W.body()), "closed: not listed", await W.body());
  await W.shut();
  // (beside a chat of this browser's: ten of them, kept)
  await P.ev(`(document.querySelector("#new").click(), true)`);
  if (await W.seen(`!!document.querySelector(".new-menu")`, 1500)) await W.press(`[...document.querySelectorAll(".new-menu button")].find((b) => /^In this browser/.test(b.innerText))`);
  await W.seen(`!document.body.classList.contains("file-main") && !!document.querySelector("#editor .mb")`);
  const REG = `globalThis[Symbol.for('sagebrush.file-locations.v1')].registered.get('browser')`, N = 10;
  const board = (n) => `[...document.querySelectorAll("#side-files-body .ft-row")].find((r) => r.dataset.place === "browser" && r.dataset.path === "/b${n}.board.json")`;
  for (let n = 0; n < N; n++) await P.ev(`${REG}.create("/b${n}.board.json", new TextEncoder().encode(${JS(JS({ format: "sagebrush-board", version: 1, title: `B${n}`, nodes: [], edges: [] }))})).then(() => true)`);
  for (let n = 0; n < N; n++) {
    await W.seen(`!!${board(n)}`);
    await P.ev(`(() => { const r = ${board(n)}; r.scrollIntoView({ block: "center" }); for (const [t, detail] of [["click", 1], ["click", 2], ["dblclick", 2]]) r.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, detail })); return true; })()`);
    await W.seen(`document.querySelectorAll("#artifacts [data-tab]").length === ${n + 1}`);
  }
  const there = await P.ev(`new URLSearchParams(location.search).get("chat")`);
  await W.press(`document.querySelector("#brand")`);
  await W.seen(`document.body.classList.contains("file-main")`);
  await W.act();
  const count = `document.querySelectorAll("dialog.win .act-whiteboards .act-run").length`;
  ok("OT-many", await W.has(/b0\s+beside “/) && (await P.ev(count)) === 5, "whiteboards beside a chat that isn't shown: which chat, and a few of many", await W.body());
  await W.press(`[...document.querySelectorAll("dialog.win .act-whiteboards button")].find((b) => b.textContent === "5 more")`);
  ok("OT-more", await W.seen(`${count} === ${N}`), "…the others when they're asked for", await W.body());
  await W.in(/^b1\s/, "Open");
  ok("OT-beside", await W.seen(`!document.body.classList.contains("file-main") && new URLSearchParams(location.search).get("chat") === ${JS(there)} && /b1/.test(document.querySelector("#artifacts [data-tab].on, #artifacts [data-tab][aria-selected=true]")?.textContent ?? "")`), "Open shows it beside its chat", await P.ev(`[location.search, document.querySelector("#artifacts .pane-head")?.innerHTML.slice(0, 500)]`));

  await W.press(`[...document.querySelectorAll("#artifacts [data-close]")].find((b) => /b1\\b/.test(b.getAttribute("aria-label")))`);
  await W.seen(`document.querySelectorAll("#artifacts [data-tab]").length === ${N - 1}`);
  await W.act();
  if (await P.ev(`${count} < 6`)) await W.press(`[...document.querySelectorAll("dialog.win .act-whiteboards button")].find((b) => / more$/.test(b.textContent))`);
  ok("OT-beside-closed", await W.seen(`${count} === ${N - 1}`) && !/\bb1\s/.test(await W.body()), "its tab closed there: not listed", [await P.ev(`[...document.querySelectorAll("#artifacts [data-tab]")].map((t) => t.textContent).join()`), await W.body()]);
  await W.shut();

  // ---- this browser's other tabs: a notebook of its own page, its interpreter kept; and a whiteboard's code
  const P3 = await B.tab(), W3 = page(P3), ELSE = /in another tab/;
  await P3.send("Page.navigate", { url: `${origin}/` }); // (the notebook page, not the Agents page)
  await W3.seen(`!!window.sagebrush?.kernel?.ready && sagebrush.notebook.cells().length > 0`, 60_000);
  // (a code cell of it given `code` and run; what a cell wrote)
  const cell = (code, i = 1) => P3.ev(`(() => { const nb = sagebrush.notebook, c = nb.cells().filter((c) => c.type === "code")[${i}]; c.ta.value = ${JS(code)}; c.ta.dispatchEvent(new Event("input", { bubbles: true })); void nb.run(c); return true; })()`);
  const wrote = (re, ms = 20_000) => W3.seen(`${re}.test(document.querySelector("#cells").innerText)`, ms);
  await P.send("Page.bringToFront");
  await W.act();
  await sleep(700); // (asked, and the time an answer has)
  ok("OT-tab-none", await W.has(/wakes used/) && !ELSE.test(await W.body()), "another tab's notebook that nothing ran in: not listed", await W.body());
  await cell("kept = 41\nprint('ran', kept)", 0); await wrote(/ran 41/);
  ok("OT-tab-idle", await W.has(/Notebooks[^]*Idle in another tab/) && JS(await W.buttons(ELSE)) === JS(["Restart"]), "one whose interpreter something ran in is, idle, with Restart", await W.body());
  await cell("while True: pass");
  ok("OT-tab-runs", await W.has(/Running in another tab/) && JS(await W.buttons(ELSE)) === JS(["Stop"]), "…running, with Stop", await W.body());
  await W.in(ELSE, "Stop");
  await wrote(/KeyboardInterrupt/);
  ok("OT-tab-stop", await W.has(/Idle in another tab/), "Stop stops the cell there", [await W.body(), await P3.ev(`document.querySelector("#cells").innerText`)]);
  await cell("print('still', kept + 1)");
  ok("OT-tab-kept", await wrote(/still 42/), "…and its variables stay", await P3.ev(`document.querySelector("#cells").innerText`));
  // (the cell ends as Stop is pressed: the button said Stop, so nothing else is ended)
  await cell("while True: pass"); await W.has(/Running in another tab/);
  await P3.ev(`(sagebrush.notebook.interrupt(), true)`);
  await P3.until(`!document.querySelector("#cells .running, #cells .queued")`);
  await W.in(ELSE, "Stop");
  await W.has(/Idle in another tab/);
  await cell("print('again', kept + 2)");
  ok("OT-tab-late", await wrote(/again 43/), "Stop pressed as the cell has just ended: the variables stay", await P3.ev(`document.querySelector("#cells").innerText`));
  await W.has(/Idle in another tab/);
  await sleep(600); // (a second press at once on what Stop has become does nothing)
  await W.in(ELSE, "Restart");
  ok("OT-tab-end", await W.seen(`!${W.row(ELSE)}`), "Restart: afresh, and not listed any more", await W.body());
  await cell("print('kept' in globals())");
  ok("OT-tab-gone", await wrote(/False/), "…its variables gone", await P3.ev(`document.querySelector("#cells").innerText`));
  await P3.send("Page.navigate", { url: "about:blank" });
  await W.shut();
  // (a whiteboard's, in Files here: said on its own row, once; and to the other tab)
  await P.ev(`${REG}.create("/loop.board.json", new TextEncoder().encode(${JS(JS({ format: "sagebrush-board", version: 1, title: "Loop", nodes: [{ id: "c", kind: "code", x: 0, y: 0, w: 300, h: 100, code: "print('on')\nwhile True: pass" }], edges: [] }))})).then(() => true)`);
  await W.press(`document.querySelector("#brand")`);
  const loop = `[...document.querySelectorAll("#side-files-body .ft-row")].find((r) => r.dataset.place === "browser" && r.dataset.path === "/loop.board.json")`;
  await W.seen(`!!${loop}`);
  await P.ev(`(() => { const r = ${loop}; r.scrollIntoView({ block: "center" }); r.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 })); return true; })()`);
  await W.seen(`document.querySelector("#artifacts .board-frame")?.contentWindow?.sagebrushBoard?.kernel() === "running"`, 40_000);
  await W.act();
  ok("OT-board-runs", await W.has(/loop\s+Running in Files/) && JS(await W.buttons(/^loop/)) === JS(["Open", "Stop"]) && !ELSE.test(await W.body()), "a whiteboard whose code runs says so, on one row, with Stop", await W.body());
  await P2.send("Page.bringToFront");
  await W2.act();
  ok("OT-board-tab", await W2.has(/loop\s+Running in another tab/) && JS(await W2.buttons(ELSE)) === JS(["Stop"]), "…and in another tab's Activity", await W2.body());
  await W2.in(ELSE, "Stop");
  ok("OT-board-stop", await W2.has(/loop\s+Idle in another tab/) && JS(await W2.buttons(ELSE)) === "[]", "stopped from there", await W2.body());
  await W2.shut();
  await P.send("Page.bringToFront");
  ok("OT-board-idle", await W.has(/loop\s+Idle in Files/), "…and it says so here", await W.body());
  await W.shut();

  // ---- the wakes: the words are the way to the number
  await W.act();
  const wakes = `document.querySelector("dialog.win .act-wakes")`;
  ok("OT-wakes", await W.seen(`/^0 of 20,000 wakes used in 24 hours$/.test(${wakes}?.textContent ?? "")`), "20,000 a day until the person says otherwise", await P.ev(`${wakes}?.outerHTML`));
  await C.call("sensor.budget", { raise: true });
  await W.seen(`/of 21,000/.test(${wakes}?.textContent)`, 70_000);
  await W.press(wakes);
  // (in the computer's own window, the one place for it)
  const own = `document.querySelector("dialog.host-page-dlg[open] .hp-wakes")`, box = `${own}?.querySelector("input[type=text]")`;
  ok("OT-wakes-box", await W.seen(`!!${box} && document.activeElement === ${box} && ${box}.value === "20000"`) && !(await P.ev(`!!document.querySelector("dialog.win")`)), "pressed: the computer's window, at the number a day, what was allowed for 24 hours not in it", await P.ev(`${box}?.value`));
  await P.ev(`(${box}?.select(), true)`); await P.send("Input.insertText", { text: "60000" });
  await W.press(`[...${own}.querySelectorAll("button")].find((b) => b.textContent === "Set")`);
  ok("OT-wakes-set", await W.seen(`/Saved: 61,000/.test(${own}?.innerText)`) && (await C.call("sensor.list", {})).result.budget.daily === 60_000, "as many as the person likes", await P.ev(`${own}?.innerText`));
  await P.ev(`(document.querySelector("dialog.host-page-dlg[open]").close(), true)`); await W.act();
  ok("OT-wakes-again", await W.seen(`/of 61,000 wakes/.test(${wakes}?.textContent)`), "and Activity says it", await P.ev(`${wakes}?.textContent`));
  exceptions.push(...(await P.ev(`window.__errors ?? []`)));
  ok("OT-errors", exceptions.length === 0, "no page errors", exceptions);
  C.close();
  code = fails ? 1 : 0;
} catch (e) { fails++; console.log(`FAIL (stopped): ${e?.stack ?? e}`); }
finally {
  try { H?.stop(); } catch {}
  await B?.close();
  server?.kill("SIGKILL");
  rmSync(home, { recursive: true, force: true });
}
console.log(fails ? `${checks - fails}/${checks} passed` : `${checks}/${checks} passed, all passed`);
process.exit(code);
