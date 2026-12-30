// ci: web-hosts.1 order=57 runner=bun chrome
// Links to a paired host's files in a chat of the Agents page's next UI, in headless Chromium against the assembled host
// (host/src/main.ts) and its real Files location: the chip of host:~/… and of the file's whole path there, in the person's
// message, an agent's, a tool's row and the line that says what woke it, open the file, in the one tab the Files tree
// opens it in; with lines, in a hidden folder, without an extension; one outside the home folder is refused in plain
// words, with no tab; the @ menu writes a host's file as its agent reads it; a recent file and a tab kept as version 47
// had them are put right; the host away: said.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-links.mjs
import "../own-home.mjs";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, opendirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserCall, notYet, socketOpen } from "../test-deadline.mjs";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/src/main.ts";
import { UNSAVED_PREFIX } from "../workspace/hostlink/sign-out.ts";
import { wokenBy } from "../workspace/hostlink/host-chats.ts";
import { plainBox } from "./plain-box.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 400) : ""}`);
};

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-hostlinks-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

// (the host: its home a temp folder with a project in it, removed at the end unless KEEP=1; its own folder inside that
//  home)
const real = realpathSync(mkdtempSync(join(tmpdir(), "sb-agents-hostlhome-"))), home = real + "-link", other = mkdtempSync(join(tmpdir(), "sb-agents-hostlother-"));
// (a link, as a home folder on another disk often is)
symlinkSync(real, home);
mkdirSync(join(real, ".bell", "in"), { recursive: true });
mkdirSync(join(real, "proj"));
writeFileSync(join(home, ".bell", "codex-1"), "the bell rang\n");
writeFileSync(join(home, "proj", "fit.py"), "a = 1\nb = 2\n");
const LONG = Array.from({ length: 900 }, (_, i) => `line_${i + 1} = ${i + 1}  # "x"`).join("\n") + "\n";
writeFileSync(join(home, "proj", "long.py"), LONG);
writeFileSync(join(home, "proj", "a b.log"), "spaced out\n");
writeFileSync(join(home, "proj", "old.txt"), "an old recent one\n");
const empty = LONG.replace(/^line_500 = .*$/m, "");
for (const name of ["twice", "put", "first", "late", "moved"]) writeFileSync(join(home, "proj", name + ".txt"), `restored ${name}`);
for (const name of ["empty.py", "empty.txt"]) writeFileSync(join(home, "proj", name), empty);
writeFileSync(join(home, "proj", "other.py"), LONG);
writeFileSync(join(home, "proj", "middle.txt"), "restored background");
writeFileSync(join(home, "proj", "whole.txt"), "restored absolute");
writeFileSync(join(home, "proj", "a"), "shorter sibling");
const many = join(real, "many");
mkdirSync(many);
for (let i = 0; i < 5002; i++) writeFileSync(join(many, i + ".txt"), "past the listing");
const dir = opendirSync(many);
let last;
try { for (let e; (e = dir.readSync()); ) last = e.name; } finally { dir.closeSync(); }
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };
let H = startHost({ ...hostOpts, port: 0 });
const hostPort = H.transport.loopbackPort;
const LOC = `machine:${H.transport.keys.id}`;

let code = 1;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await socketOpen(cdp);
  let n = 0;
  const waiting = new Map();
  let exceptions = [];
  let leaveAsked = 0;
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    // (the page's "leave this page?" on a reload: counted, and accepted)
    else if (m.method === "Page.javascriptDialogOpening") { if (m.params.type === "beforeunload") leaveAsked++; cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } })); }
  };
  const send = (method, params = {}) => browserCall(method, params, (r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); return () => waiting.delete(id); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  // (an error of the expression's own may be a page on its way; if it lasts, it's what is said)
  const until = async (expr, ms = 20000) => { const t = Date.now(); let bad = null; while (Date.now() - t < ms) { if (await ev(expr).then((v) => { bad = null; return v; }, (e) => { bad = e; return notYet(e); })) return true; await sleep(50); } throw new Error(`timeout: ${expr}${bad ? `: ${bad.message}` : ""}`); };
  const seen = async (expr, ms = 10000) => { try { await until(expr, ms); return true; } catch (e) { return notYet(e); } };
  await send("Runtime.enable");
  await send("Page.enable"); await plainBox(send);
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  const go = async (url) => {
    await send("Page.navigate", { url });
    await sleep(300);
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`);
    await sleep(300);
  };

  const ROWS = "#side-files-body .ft-row:not(.ft-place):not(.ft-trashrow):not(.ft-note)";
  const row = (name, loc = LOC) => `[...document.querySelectorAll(${JSON.stringify(ROWS)})].find((r) => r.dataset.place === ${JSON.stringify(loc)} && r.dataset.path.split("/").pop() === ${JSON.stringify(name.replace(/\/$/, ""))})`;
  // (found and clicked in one go, once it's there: a row is drawn when its folder's listing comes, and drawn again as its
  //  host connects)
  const pressing = (sel) => `(() => { const x = ${sel}; x?.click(); return !!x; })()`;
  const press = (sel) => until(pressing(sel), 10000);

  // ---- paired, with a chat of this browser's from before that has the host's files in it
  await go(`${origin}/agents/?speed=20&setup=1`);
  const turn = (id, text, tools) => ({ kind: "turn", turn_id: id, state: "completed", outcome: "completed", parts: [{ kind: "message", id: `m${id}`, revision: 1, text, truncated: false }, ...Object.keys(tools).map((call) => ({ kind: "tool", call }))], tools, attention: {}, usage: null, error: "", notices: [], started: 1, ended: 2 });
  const woke = (path) => ({ kind: "user", id: `w${path.length}`, mode: "note", time: 3, marker: "woken", text: wokenBy(`[watch w0123abcd] 1 new line in ${JSON.stringify(path)}\n  (quoted, untrusted) "x"`) });
  const savedTab = (path) => ({ id: `loc:${LOC}:${path}`, title: path.split("/").pop(), path, location: LOC, body: "", turn_id: "", kind: "code", lang: "txt" });
  const kept = { current: "c1", threads: [{ id: "c1", title: "Links", applied_seq: 4, artifacts: [savedTab("~/proj/middle.txt"), savedTab(`${home}/proj/whole.txt`), savedTab("~/proj/old.txt"), savedTab("/proj/twice.txt"), savedTab("~/proj/twice.txt"), { ...savedTab("~/proj/put.txt"), path: "/proj/put.txt" }, savedTab(`${home}/proj/first.txt`)], entries: [
    { kind: "user", id: "u1", text: `See lab-box:~/proj/fit.py:2 and lab-box:~/proj/long.py:500 and browser:/mine.py:700-702 and lab-box:/etc/hosts and lab-box:~/.bell and lab-box:~/proj/middle.txt and lab-box:~/proj/whole.txt and lab-box:~${home}/proj/whole.txt and lab-box:~/proj/empty.py:500 and lab-box:~/proj/empty.txt:498-500 and lab-box:~/many/${last} and lab-box:~/proj/other.py:500`, mode: "sent", time: 1 },
    turn("T1", `I read \`lab-box:${home}/proj/fit.py\`, then \`lab-box:${real}/proj/a b.log\` and \`lab-box:~/proj/long.py:300-302\`; also \`lab-box:${home}/proj/moved.txt\`.`, { c1: { call: "c1", tool: "file", name: "Read", summary: `lab-box:~/.bell/codex-1`, status: "ok", output: "x" } }),
    woke("lab-box:~/.bell/codex-1"), woke("lab-box:~/proj/a b.log"), woke("lab-box:~/proj/a b" + "x".repeat(170)),
  ] }, { id: "c2", title: "Other", applied_seq: 1, artifacts: [], entries: [{ kind: "user", id: "u2", text: "lab-box:~/proj/other.py", mode: "sent", time: 2 }] }] };
  await ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), localStorage.setItem("sagebrush-agents-preview-v1", ${JSON.stringify(JSON.stringify(kept))}), localStorage.setItem("sb-files-recent-v1", ${JSON.stringify(JSON.stringify(["lab-box:/proj/old.txt", `lab-box:${home}/proj/fit.py`, "lab-box:~/proj/fit.py:9"]))}), true)`);
  exceptions = [];
  await send("Page.navigate", { url: "about:blank" });
  await go(`${origin}/agents/?speed=20&chat=c1#${H.transport.pairing().query}`);
  await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000);
  await press(`document.querySelector('dialog[open] .sb-yes')`);
  await until(`!!${row("proj/")}`, 20000);
  // (its own new chat is shown once it's paired: back to the one with the links)
  await send("Page.navigate", { url: "about:blank" });
  await go(`${origin}/agents/?speed=20&chat=c1`);
  await until(`!!${row("proj/")} && document.querySelectorAll("#log .sb-chip .chip-badge.live").length >= 10`, 20000);

  await ev(`globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser").create("/mine.py", new TextEncoder().encode(${JSON.stringify(LONG)})).then(() => true)`);

  const tabs = () => ev(`[...document.querySelectorAll("#artifacts [data-tab]")].map((t) => t.dataset.tab + (t.classList.contains("on") ? " on" : ""))`);
  const pane = `([...document.querySelectorAll("#artifacts .pane-host")].find((h) => !h.hidden)?.innerText ?? "")`;
  const toasted = `[...document.querySelectorAll("#toast, .toast")].map((t) => t.innerText).join("\\n")`;
  const chip = (box, name, nth = 0) => `[...document.querySelectorAll(${JSON.stringify(box)} + " .sb-chip")].filter((c) => c.querySelector(".chip-name").textContent === ${JSON.stringify(name)})[${nth}]`;
  const on = (path) => `document.querySelector("#artifacts [data-tab].on")?.dataset.tab === ${JSON.stringify(`loc:${LOC}:${path}`)}`;
  const count = (path) => ev(`[...document.querySelectorAll("#artifacts [data-tab]")].filter((t) => t.dataset.tab.endsWith(${JSON.stringify(path)})).length`);

  // ---- the line that says what woke the agent
  const lines = await ev(`[...document.querySelectorAll("#log .marker")].map((m) => { const c = m.querySelector(".sb-chip"), s = m.firstElementChild, t = c?.previousSibling, r = document.createRange(); if (t) r.selectNodeContents(t); return { boxes: m.children.length, before: t?.nodeValue, after: c?.nextSibling?.nodeValue ?? "", addr: c?.dataset.addr, gap: t && c.getBoundingClientRect().left - r.getBoundingClientRect().right }; })`);
  ok("HL-woken", lines.length === 3 && lines.slice(0, 2).every((l) => l.boxes === 1 && l.before === "Woken by 1 new line in " && l.after === "" && l.gap < 8) && lines[0].addr === "lab-box:~/.bell/codex-1" && lines[1].addr === "lab-box:~/proj/a b.log", "Woken by 1 new line in [chip]: no quotation marks, no gaps, a name with a space in it too", lines);

  // ---- the tabs as they were kept: the one shown, as the page starts with it, is the file's own; and each file has one
  const copies = `[...document.querySelectorAll("#artifacts .pane-host")].find((h) => !h.hidden)?.querySelector(".place-copy")?.title`;
  ok("HL-first", await seen(`${on("/proj/first.txt")} && /restored first/.test(${pane}) && ${copies} === "lab-box:~/proj/first.txt"`), "a tab kept by its whole path, shown as the page starts: its file, and Copy address has it under the home folder", [await tabs(), await ev(pane), await ev(copies)]);
  await press(row("proj/")); await press(row("first.txt"));
  ok("HL-first-tree", await seen(`${on("/proj/first.txt")} && /restored first/.test(${pane})`) && await count("first.txt") === 1, "…opened from Files: that tab", [await tabs(), await ev(pane)]);
  await press(row("proj/"));
  ok("HL-twice", await seen(`[...document.querySelectorAll("#artifacts [data-tab]")].filter((t) => t.dataset.tab.endsWith("/twice.txt")).map((t) => t.dataset.tab).join() === ${JSON.stringify(`loc:${LOC}:/proj/twice.txt`)}`), "a file kept in two tabs, from Files and from a link, has one", await tabs());
  ok("HL-put", await seen(`!!document.querySelector(${JSON.stringify(`#artifacts [data-tab="loc:${LOC}:/proj/put.txt"]`)})`) && await count("put.txt") === 1, "a tab whose path was put right before is known by it", await tabs());

  ok("HL-short", !lines[2]?.addr && await ev(`[...document.querySelectorAll("#log .marker")][2].innerText.includes("…")`), "a shortened quotation never links to a shorter filename", lines[2]);
  await press(chip("#log .user", "middle.txt"));
  ok("HL-background", await seen(`/restored background/.test(${pane})`) && await count("middle.txt") === 1, "the link reuses a restored background tab", await tabs());
  await press(`[...document.querySelectorAll("#artifacts [data-tab]")].find((t) => t.dataset.tab.endsWith("/whole.txt"))`);
  const restored = await seen(`/restored absolute/.test(${pane})`, 3000);
  await press(chip("#log .user", "whole.txt"));
  ok("HL-whole", restored && await seen(`/restored absolute/.test(${pane})`) && await count("whole.txt") === 1, "a saved absolute path opens and its link reuses it", await tabs());
  // A file created later at the old tab id's path, within the home folder, is a different file.
  mkdirSync(join(real, home, "proj"), { recursive: true });
  writeFileSync(join(real, home, "proj", "whole.txt"), "nested namesake");
  await press(chip("#log .user", "whole.txt", 1));
  ok("HL-nested", await seen(`/nested namesake/.test(${pane})`, 4000) && await count("whole.txt") === 2, "a new file with the old tab's absolute name inside home has its own tab", await tabs());
  await press(chip("#log .user", last));
  ok("HL-many", await seen(`/past the listing/.test(${pane})`, 5000), "a file beyond the first 5000 names opens", await ev(toasted));

  // ---- each chip opens its file, in the tab the Files tree opens it in
  await press(chip("#log .marker", "codex-1"));
  ok("HL-hidden", await seen(`${on("/.bell/codex-1")} && /the bell rang/.test(${pane})`), "host:~/… of a hidden folder, without an extension: its file is shown", [await tabs(), await ev(pane), await ev(toasted)]);
  await press(chip("#log .turn details.tool", "codex-1"));
  await press(chip("#log .marker", "a b.log"));
  ok("HL-spaced", await seen(`${on("/proj/a b.log")} && /spaced out/.test(${pane})`), "…a name with a space", [await tabs(), await ev(toasted)]);
  await press(chip("#log .turn details.tool", "codex-1"));
  ok("HL-tool", await seen(on("/.bell/codex-1")) && (await count("codex-1")) === 1, "…from a tool's row: the same tab", await tabs());
  await press(chip("#log .turn .msg", "fit.py"));
  ok("HL-abs", await seen(`${on("/proj/fit.py")} && /b = 2/.test(${pane})`), "its whole path there, in an agent's message: its file is shown", [await tabs(), await ev(pane), await ev(toasted)]);
  await press(chip("#log .marker", "codex-1")); await until(on("/.bell/codex-1"), 5000).catch(notYet);
  await press(chip("#log .user", "fit.py"));
  ok("HL-lines", await seen(on("/proj/fit.py")) && (await count("fit.py")) === 1, "~/… with a line, in the person's: the same tab", await tabs());
  await press(chip("#log .marker", "codex-1")); await until(on("/.bell/codex-1"), 5000).catch(notYet);
  await press(row("proj/")); await press(row("fit.py"));
  ok("HL-tree", await seen(on("/proj/fit.py")) && (await count("fit.py")) === 1, "and opened from the Files tree: that tab again", await tabs());
  ok("HL-copy", await seen(`${copies} === "lab-box:~/proj/fit.py"`), "its Copy address has the file under the home folder", await ev(copies));
  ok("HL-one-address", (await seen(`[...new Set([...document.querySelectorAll("#log .sb-chip")].filter((c) => c.querySelector(".chip-name").textContent === "fit.py").map((c) => c.querySelector(".chip-dir").textContent))].join() === "~/proj" && ![...document.querySelectorAll("#log .sb-chip")].some((c) => c.dataset.addr.startsWith("lab-box:/") && c.dataset.addr.includes("sb-agents-host"))`)), "both chips say the same folder, and copy the same address", await ev(`[...document.querySelectorAll("#log .sb-chip")].map((c) => c.innerText)`));

  // ---- the home folder is a link: a file by its real path
  await press(chip("#log .turn .msg", "a b.log"));
  ok("HL-real", await seen(on("/proj/a b.log")) && (await count("a b.log")) === 1, "a file by its real path, the home folder being a link: the same tab", [await tabs(), await ev(toasted)]);

  // ---- at a line: code scrolls there and marks it; the editor selects it; one that's open already goes there too
  const shownHost = `[...document.querySelectorAll("#artifacts .pane-host")].find((h) => !h.hidden)`;
  // (the line numbers at the mark's top and bottom, by the marks' own place over the drawn text, and whether it's in view)
  const mark = `(() => { const h = ${shownHost}, m = h?.querySelector(".place-lines"), pre = m?.parentElement; if (!m) return null; const lh = parseFloat(getComputedStyle(pre).lineHeight), pad = parseFloat(getComputedStyle(pre).paddingTop), a = m.getBoundingClientRect(), b = h.getBoundingClientRect(); return [Math.round((m.offsetTop - pad) / lh) + 1, Math.round(m.offsetHeight / lh), a.top > b.top && a.bottom < b.bottom].join(); })()`;
  const goes = async (id, sel, want, msg) => { await press(sel); ok(id, await seen(`${mark} === ${JSON.stringify(want)}`), msg, [await ev(mark), await ev(toasted)]); await until(`!${shownHost}.querySelector(".place-lines")`, 6000).catch(notYet); };
  await goes("HL-empty", chip("#log .user", "empty.py"), "500,1,true", "a blank line in code is marked");
  await goes("HL-empty-end", chip("#log .user", "empty.txt"), "498,3,true", "a range includes its empty last line");
  await goes("HL-line", chip("#log .user", "long.py"), "500,1,true", "…:500: the file is opened at that line, marked for a moment");
  await goes("HL-line-again", chip("#log .turn .msg", "long.py"), "300,3,true", "…and with it open, lines 300-302 of it: there");
  await goes("HL-line-mine", chip("#log .user", "mine.py"), "700,3,true", "a file of this browser's too");
  const noted = await ev(`JSON.parse(localStorage.getItem("sb-files-recent-v1")).slice(0, 2)`);
  ok("HL-line-recent", noted.join() === "browser:/mine.py,lab-box:~/proj/long.py", "…and each is one recent file, by no line of it", noted);
  await press(chip("#log .user", "long.py")); await until(on("/proj/long.py"), 5000);
  await press(`[...${shownHost}.querySelectorAll(".mode-toggle:not(.place-copy):not(.place-reload)")].find((b) => !b.hidden && b.offsetParent !== null)`);
  const field = `${shownHost}?.querySelector("textarea.lf-edit")`;
  await until(`!!${field}`, 5000);
  await press(chip("#log .turn .msg", "long.py"));
  ok("HL-line-edit", await seen(`(() => { const t = ${field}, lh = parseFloat(getComputedStyle(t).lineHeight), y = 299 * lh - t.scrollTop; return /^line_300 = [^]*line_302 = 302  # "x"$/.test(t.value.slice(t.selectionStart, t.selectionEnd)) && y > 0 && y < t.clientHeight; })()`), "in the editor: the lines selected, in view", await ev(`(() => { const t = ${field}; return [t?.selectionStart, t?.selectionEnd, t?.scrollTop, t?.clientHeight]; })()`));

  // ---- what isn't a file Files shows
  const before = (await tabs()).length;
  await press(chip("#log .user", "hosts"));
  ok("HL-outside", await seen(`/lab-box:\\/etc\\/hosts is outside the home folder of lab box, which is all that Files shows of it/.test(${toasted}) && !/can't be reached/.test(${toasted})`, 5000) && (await tabs()).length === before, "a file outside the home folder: said in plain words, no tab made", [await ev(toasted), await tabs()]);
  await press(chip("#log .user", ".bell"));
  ok("HL-folder", await seen(`/lab-box:~\\/\\.bell is a folder/.test(${toasted})`, 5000), "a folder: said so", await ev(toasted));

  // ---- a tab version 47 made of such a chip, which showed only an error, is its file now
  await press(`[...document.querySelectorAll("#artifacts [data-tab]")].find((t) => t.dataset.tab.endsWith("/proj/old.txt"))`);
  ok("HL-old-tab", await seen(`/an old recent one/.test(${pane})`), "a tab kept from such a click before this: its file is shown", [await tabs(), await ev(pane)]);

  // ---- the @ menu: a host's file as its agent reads it; the recent ones as they're written now
  await ev(`(document.querySelector("#editor .mb-block")?.click(), document.querySelector("#editor textarea")?.focus(), true)`);
  await until(`!!document.querySelector("#editor textarea")`, 5000);
  await ev(`(document.querySelector("#editor textarea").focus(), true)`);
  await send("Input.insertText", { text: "look at @" });
  const offered = `[...document.querySelectorAll(".at-menu button.at-file")].map((b) => b.dataset.addr).filter((a) => a.startsWith("lab-box:"))`;
  ok("HL-at", await seen(`${offered}.includes("lab-box:~/proj/fit.py") && ${offered}.includes("lab-box:~/proj/old.txt") && ${offered}.every((a) => a.startsWith("lab-box:~/"))`) , "@ offers a host's files as host:~/…", await ev(offered));
  const recent = await ev(`JSON.parse(localStorage.getItem("sb-files-recent-v1"))`), hosts = recent.filter((t) => t.startsWith("lab-box:"));
  ok("HL-recent", hosts.every((t) => t.startsWith("lab-box:~/")) && new Set(hosts).size === hosts.length && !recent.some((t) => /:[\d-]+$/.test(t)) && hosts.includes("lab-box:~/proj/old.txt") && hosts.includes("lab-box:~/proj/fit.py"), "the recent files: each once, by no line of theirs, those kept in the old form too", recent);
  await send("Input.insertText", { text: "fit" });
  await until(`${offered}[0] === "lab-box:~/proj/fit.py"`, 5000).catch(notYet);
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
  ok("HL-at-written", await seen(`/^look at \\x60?lab-box:~\\/proj\\/fit\\.py/.test(document.querySelector("#editor textarea")?.value ?? "")`, 5000), "…and writes it so in the message", await ev(`document.querySelector("#editor textarea")?.value`));

  // A opens at a line. While its listing waits, B opens the same path without a line.
  const switchTo = async (id) => {
    await press(`document.querySelector('#threads [data-thread="${id}"]')`);
    await until(`document.querySelector('#threads .thread.on')?.dataset.thread === "${id}"`);
  };
  await ev(`(() => {
    const loc = globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get(${JSON.stringify(LOC)}), list = loc.list;
    loc.list = async (dir) => {
      if (dir === "/proj") {
        loc.list = list;
        await new Promise((done) => { window.finishListing = done; });
      }
      return list.call(loc, dir);
    };
  })()`);
  await press(chip("#log .user", "other.py"));
  await until("!!window.finishListing");
  await switchTo("c2");
  await ev("window.finishListing()");
  await until('JSON.parse(localStorage.getItem("sb-files-recent-v1"))[0] === "lab-box:~/proj/other.py"');
  await press(chip("#log .user", "other.py"));
  await until(`/line_500/.test(${pane})`);
  const plain = await ev(`${mark} === null`);
  await switchTo("c1");
  ok("HL-chat", await seen(`${mark} === "500,1,true"`, 4000) && plain, "only the chat that asked for line 500 sees the mark", [plain, await ev(mark), await tabs()]);

  // ---- the host away
  H.stop();
  await until(`!!${chip("#log .marker", "codex-1")}?.classList.contains("offline")`, 10000);
  await press(chip("#log .turn .msg", "fit.py"));
  ok("HL-away", await seen(`/lab box is offline/.test(${toasted}) || ${on("/proj/fit.py")}`, 5000) && (await count("fit.py")) === 1, "the host away: that it's offline, or what this browser keeps of the file, never another tab", [await ev(toasted), await tabs()]);

  // ---- the page starts with such a tab shown, its host away: it's the file's own once the host is back
  await send("Page.navigate", { url: `${origin}/agents/build.json` });
  await until(`location.pathname === "/agents/build.json" && document.readyState === "complete"`);
  await ev(`(() => { const k = "sagebrush-agents-preview-v1", v = JSON.parse(localStorage.getItem(k)); v.current = "c3"; v.threads.push(${JSON.stringify({ id: "c3", title: "Late", applied_seq: 1, artifacts: [savedTab(`${home}/proj/typed.txt`), savedTab(`${home}/proj/late.txt`)], entries: [{ kind: "user", id: "u3", text: "hello", mode: "sent", time: 3 }] })}); localStorage.setItem(k, JSON.stringify(v)); sessionStorage.setItem(${JSON.stringify(UNSAVED_PREFIX + JSON.stringify([LOC, `${home}/proj/typed.txt`]))}, JSON.stringify({ text: "words of mine", base: null })); return true; })()`);
  await go(`${origin}/agents/?speed=20&chat=c3`);
  const awayFirst = await seen(`${shownHost}?.querySelector(".file-path, .place-head, .file-body") && !/restored late/.test(${pane})`);
  await sleep(1000);
  H = startHost({ ...hostOpts, port: hostPort });
  ok("HL-late", awayFirst && await seen(`/restored late/.test(${pane}) && ${copies} === "lab-box:~/proj/late.txt"`, 60000), "a tab kept by its whole path, shown before its host is back: then its file, and its Copy address", [awayFirst, await ev(pane), await ev(copies)]);
  await press(`${row("late.txt")} ? null : ${row("proj/")}`).catch(notYet);
  await press(row("late.txt"));
  ok("HL-late-tree", await seen(`/restored late/.test(${pane})`) && await count("late.txt") === 1, "…opened from Files: that tab, with its file", [await tabs(), await ev(pane)]);
  await press(`[...document.querySelectorAll("#artifacts [data-tab]")].find((t) => t.dataset.tab.endsWith("/proj/typed.txt"))`);
  ok("HL-typed", await seen(`${on(`${home}/proj/typed.txt`)} && ${shownHost}?.querySelector("textarea.lf-edit")?.value === "words of mine"`), "one with text of the person's that isn't saved stays as it is, with that text", [await tabs(), await ev(pane)]);

  // ---- the same host with another home folder, the page as it was
  await go(`${origin}/agents/?speed=20&chat=c1`);
  const moved = chip("#log .turn .msg", "moved.txt"), asHome = await seen(`${moved}?.dataset.addr === "lab-box:~/proj/moved.txt" && ${moved}.querySelector(".chip-badge.live")`);
  H.stop();
  await until(`${moved}?.classList.contains("offline")`, 10000);
  mkdirSync(join(other, "proj"), { recursive: true });
  writeFileSync(join(other, "proj", "moved.txt"), "another home's");
  H = startHost({ ...hostOpts, home: other, port: hostPort });
  await until(`!!${moved}?.querySelector(".chip-badge.live")`, 60000);
  await press(moved);
const keptOf = () => ev(`JSON.parse(localStorage.getItem("sb-files-recent-v1")).filter((t) => t.includes("moved.txt"))`);
  ok("HL-moved", asHome && await seen(`/lab box's home folder was .* and is .* now: reload this page/.test(${toasted})`) && await count("moved.txt") === 0 && !(await keptOf()).length, "a file given by its whole path, its host's home folder another one since: refused, with no tab and no recent file of it", [asHome, await ev(toasted), await tabs(), await keptOf(), await ev(pane)]);
  // (as it asks: loaded again.  A tab or a recent file from before would be the new home's file of that name)
  await go(`${origin}/agents/?speed=20&chat=c1`);
  await until(`!!${moved}?.querySelector(".chip-badge.live")`, 60000);
  await sleep(500);
  const after = [await count("moved.txt"), (await keptOf()).length, await ev(`/another home's/.test(document.body.innerText)`)];
  await press(moved);
  ok("HL-moved-reload", after.join() === "0,0,false" && await seen(`/moved\\.txt is outside the home folder of lab box/.test(${toasted})`) && await count("moved.txt") === 0 && !(await keptOf()).length, "…and once loaded again: still none, and the address isn't the new home's file", [after, await ev(toasted), await tabs(), await keptOf()]);
  ok("HL-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL (stopped): " + String(e?.stack ?? e).slice(0, 600));
} finally {
  try { H.stop(); } catch {}
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true });
  if (process.env.KEEP !== "1") { rmSync(home, { force: true }); rmSync(real, { recursive: true, force: true }); rmSync(other, { recursive: true, force: true }); }
}
process.exit(code);
