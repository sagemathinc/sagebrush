// ci: web-artifacts-hosts.1 order=8 runner=bun chrome
// A paired host's files in the Agents page's next UI (page/host-files.ts, P4's page side), in headless Chromium
// against the assembled host (host/src/main.ts): with the hosts preview on, the page pairs over loopback from the
// host's link, and the host's home folder is a node of the Files tree beside the chat. Its folders open in place; a
// file opens beside the chat and is edited there, saved only over the version it came from; a change made on the host
// while the person's text isn't saved shows the bar, nothing written over it; the host stopped shows it can't be
// reached, and started again it's shown again by itself; the host's own folder is never shown. A permission taken
// away is said, never "deleted"; text typed while the host is away survives a reload of the page and is saved when it's
// back; paired again on another port, an open tab follows the new link; a Trash item is restored from the tree. In
// the classic UI, no host node (checked with the host still paired); the next UI shows it with or without the preview.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-files.mjs
import "../own-home.mjs";
import { execFileSync, spawn } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserCall, notYet, socketOpen } from "../test-deadline.mjs";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/src/main.ts";
import { copyPath } from "../workspace/copy-name.ts";
import { Place } from "../../host/src/files/place.ts";
import { VerbTable } from "../../host/src/verbs.ts";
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
const profile = mkdtempSync(join(tmpdir(), "sb-agents-hostfiles-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

// (the host: its home a temp folder with a project in it, removed at the end unless KEEP=1; its own folder inside that
//  home)
const home = mkdtempSync(join(tmpdir(), "sb-agents-hosthome-"));
mkdirSync(join(home, "proj", "sub"), { recursive: true });
writeFileSync(join(home, "proj", "notes.txt"), "# Notes\n\nfirst");
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };
let signedOut = null;
let H = startHost({ ...hostOpts, port: 0 });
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
  // (an exception's own words, which stand after much else in what the browser gives)
  const thrown = (x) => (x.exception?.description ?? JSON.stringify(x)).slice(0, 300);
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(thrown(r.exceptionDetails)); return r.result?.value; };
  // (an error of the expression's own may be a page on its way; if it lasts, it's what is said)
  // (what went wrong as an expression was evaluated is said when its time is up: at the last look, or at an earlier one)
  const noting = (bad) => [(v) => { bad.now = false; return v; }, (e) => { bad.now = true; bad.why = e.message; return notYet(e); }];
  const badly = (bad) => (bad.why === undefined ? "" : `: ${bad.now ? "" : "earlier: "}${bad.why}`);
  const until = async (expr, ms = 20000) => { const t = Date.now(); const bad = {}; while (Date.now() - t < ms) { if (await ev(expr).then(...noting(bad))) return true; await sleep(50); } throw new Error(`timeout: ${expr}${badly(bad)}`); };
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
  const place = `[...document.querySelectorAll("#side-files-body .ft-row.ft-place")].find((r) => r.dataset.place === ${JSON.stringify(LOC)})`;
  // (its line, or, when all is as it should be, its dot: the words are the dot's title)
  const says = (word) => `/${word}/.test((${place}?.textContent ?? "") + (${place}?.querySelector(".ft-dot")?.title ?? ""))`;
  const names = (loc = LOC) => ev(`[...document.querySelectorAll(${JSON.stringify(ROWS)})].filter((r) => r.dataset.place === ${JSON.stringify(loc)}).map((r) => r.dataset.path.split("/").pop())`);
  // (found and clicked in one go, once it's there: a row is drawn when its folder's listing comes, and drawn again as its
  //  host connects)
  const pressing = (sel) => `(() => { const x = ${sel}; x?.click(); return !!x; })()`;
  const press = (sel) => until(pressing(sel), 10000);

  // ---- the next UI and the hosts preview on, then the host's link opened: paired
  // (set on another address of the page: the link's address differs in more than its fragment, so it loads afresh)
  await go(`${origin}/agents/?speed=20&setup=1`);
  await ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
  const { query } = H.transport.pairing();
  exceptions = [];
  await go(`${origin}/agents/?speed=20#${query}`);
  await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000);
  await press(`document.querySelector('dialog[open] .sb-yes')`);
  ok("HF-paired", await seen(`JSON.parse(localStorage.getItem("sb-hosts-v1") ?? "[]").some((r) => r.id === ${JSON.stringify(H.transport.keys.id)})`, 15000), "the page pairs with the host from its link");

  // ---- the host's home folder in the Files tree
  ok("HF-node", await seen(`!!${row("proj/")}`, 15000), "the paired host's home folder is a node of the Files tree beside the chat, without a reload", await names());
  const top = await names();
  ok("HF-top", top.includes("proj") && top.includes("work") && !top.some((x) => /sagebrush-host/.test(x)), "its entries: the home folder's, never the host's own folder", top);
  ok("HF-label", await ev(`[...document.querySelectorAll('#side-files-body *')].some((el) => el.children.length === 0 && el.textContent === "lab box")`), "the node is named for the host");
  const places = await ev(`[...document.querySelectorAll("#side-files-body .ft-row.ft-place")].map((r) => r.dataset.place)`);
  ok("HF-order", places[0] === LOC && places.length > 1 && !places.slice(1).some((p) => p.startsWith("machine:")), "…above this browser's own files, just paired as after a reload", places);
  await press(row("proj/"));
  ok("HF-deep", await seen(`!!${row("notes.txt")} && !!${row("sub/")}`), "a host folder opens in place", await names());

  // ---- a file opens beside the chat; edited, saved only over the version it came from
  await press(row("notes.txt"));
  ok("HF-open", await seen(`/first/.test(document.querySelector('#artifacts')?.textContent ?? "") && /lab box/.test(document.querySelector('#artifacts .file-path')?.textContent ?? "")`), "a host file opens beside the chat, named with its host");
  // (Edit; not the two beside it, which are there while a file still loads and Edit is hidden)
  const toggle = `[...document.querySelectorAll('#artifacts .mode-toggle:not(.place-copy):not(.place-reload)')].find((b) => !b.hidden && b.offsetParent !== null)`;
  ok("HF-edit-offered", await ev(`!!${toggle}`), "a connected host's file: ✎ Edit offered");
  await press(toggle);
  await until(`!!document.querySelector('#artifacts textarea.lf-edit')`, 5000);
  await ev(`(() => { const ta = document.querySelector('#artifacts textarea.lf-edit'); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); return true; })()`);
  await send("Input.insertText", { text: " plus mine" });
  const file = join(home, "proj", "notes.txt");
  const savedOnHost = async (want, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (readFileSync(file, "utf8") === want) return true; await sleep(100); } return false; };
  ok("HF-saved", await savedOnHost("# Notes\n\nfirst plus mine"), "the edit is saved to the host's file", readFileSync(file, "utf8"));

  // ---- a change on the host while the person's text isn't saved: the bar, nothing written over it
  // (once the page has heard that the save is done: words typed before that are saved as soon as it has, and could be in
  //  the file before the host's change)
  const savedWord = `document.querySelector('#artifacts .saved')?.textContent ?? ""`;
  ok("HF-saved-said", await seen(`/^Saved/.test(${savedWord})`, 10000), "…and the page says so", await ev(savedWord));
  // ---- the host's port learned, or another one: the page only notes it, and what's open stays
  const FIELD = `document.querySelector('#artifacts textarea.lf-edit')`;
  const newPort = (by) => ev(`(() => { const l = JSON.parse(localStorage.getItem("sb-hosts-v1")); for (const r of l) r.port += ${by}; localStorage.setItem("sb-hosts-v1", JSON.stringify(l)); window.dispatchEvent(new Event("sb-hosts-changed")); return true; })()`);
  await ev(`(${FIELD}.stays = ${row("proj/")}.stays = true)`);
  await newPort(1); await sleep(700);
  const stays = await ev(`[${FIELD}?.stays === true, ${row("proj/")}?.stays === true, document.activeElement === ${FIELD}]`);
  await newPort(-1); await sleep(300);
  ok("HF-port", stays.every(Boolean), "another port of the host's own in its record: the open file's field, with its undo and the keyboard, and the tree stay as they are", stays);
  await send("Input.insertText", { text: " again" });
  writeFileSync(file, "# Notes\n\ntheirs");
  ok("HF-conflict-bar", await seen(`/changed elsewhere/.test(document.querySelector('.pane-bar:not([hidden])')?.textContent ?? "")`, 10000), "a change made on the host while the person's text isn't saved: the bar asks");
  await sleep(1500);
  ok("HF-conflict-kept", readFileSync(file, "utf8") === "# Notes\n\ntheirs", "nothing is written over the host's change", readFileSync(file, "utf8"));
  await press(`[...document.querySelectorAll('.pane-bar button')].find((b) => /Keep mine/.test(b.textContent))`);
  ok("HF-keep-mine", await savedOnHost("# Notes\n\nfirst plus mine again"), "Keep mine: the person's text written over it, by their choice", readFileSync(file, "utf8"));
  // (and the page has heard so: a host stopped before that leaves the text in doubt, which HF-offline-saved then meets)
  await until(`/^Saved/.test(document.querySelector('#artifacts .saved')?.textContent ?? "")`, 10000);

  // ---- a Markdown file with many pictures: read a few at a time, a large one not past its first part, and none once it's closed
  {
    const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP4z8CAFWEXHbQSACj/P8Fu7N9hAAAAAElFTkSuQmCC", "base64"), padded = (n) => Buffer.concat([PNG, Buffer.alloc(n - PNG.length)]);
    const small = Array.from({ length: 20 }, (_, i) => `p${i}.png`), dir = join(home, "proj");
    writeFileSync(join(dir, "large.png"), padded(9_000_000));
    // (one of the small ones is more than one part)
    small.forEach((n, i) => writeFileSync(join(dir, n), i === 3 ? padded(300_000) : PNG));
    for (const f of ["many.md", "again.md"]) writeFileSync(join(dir, f), `# ${f}\n\n![](large.png)\n\n${small.map((n) => `![](${n})`).join("\n\n")}\n`);
    const call0 = VerbTable.prototype.call, reads = [];
    let on = 0, most = 0;
    VerbTable.prototype.call = async function (name, raw, ctx) {
      if (name !== "fs.read" || !/\.png$/.test(raw?.path ?? "")) return call0.call(this, name, raw, ctx);
      reads.push([raw.path.split("/").pop(), raw.offset ?? 0, raw.length ?? null]);
      most = Math.max(most, ++on);
      try { await sleep(150); return await call0.call(this, name, raw, ctx); } finally { on--; }
    };
    try {
      await until(`!!${row("many.md")}`);
      await press(row("many.md"));
      const drawn = `[...document.querySelectorAll('#artifacts .place-view img')].filter((i) => i.offsetParent && i.naturalWidth === 8).length`;
      const all = await seen(`${drawn} === 20`, 15000), large = reads.filter(([n]) => n === "large.png");
      ok("HF-pictures", all && reads.some(([n, at]) => n === "p3.png" && at > 0), "a document's pictures: every small one shown, one of more than one part too", [await ev(drawn), reads.length]);
      ok("HF-pictures-large", large.length === 1 && large[0][2] <= 1 << 17, "…one that is too large: its first part read, never the rest", large);
      ok("HF-pictures-few", most > 1 && most <= 4, "…and a few read at a time", most);
      const before = reads.length;
      await press(row("again.md"));
      for (const t = Date.now(); reads.length < before + 2 && Date.now() - t < 8000; ) await sleep(10);
      await press(`[...document.querySelectorAll('#artifacts [data-close]')].find((x) => /again\\.md$/.test(x.dataset.close) && x.offsetParent)`);
      await sleep(100); const then = reads.length; await sleep(1500);
      ok("HF-pictures-closed", then - before >= 2 && then - before < 12 && reads.length === then, "closed while they're read: no other is asked for", [before, then, reads.length]);
    } finally { VerbTable.prototype.call = call0; }
    await press(row("notes.txt"));
    await until(`/first plus mine again/.test(document.querySelector('#artifacts')?.textContent ?? "") && !!${toggle}`);
  }

  // ---- the host stopped: said; started again: shown again by itself
  const hostPort = H.transport.loopbackPort;
  H.stop();
  ok("HF-offline", await seen(says("offline"), 10000), "the host stopped: its node says it's offline");
  H = startHost({ ...hostOpts, port: hostPort });
  ok("HF-back", await seen(says("connected"), 20000) && await seen(`!!${row("proj/")}`), "started again: shown again by itself, without a reload");

  // ---- a host folder's change made on the host is shown
  writeFileSync(join(home, "proj", "made-on-host.txt"), "x");
  ok("HF-watch", await seen(`!!${row("made-on-host.txt")}`, 10000), "a file made on the host appears in its open folder");
  // ---- typed while the host is away: kept and said, saved when it's back
  await press(row("notes.txt"));
  await until(`!!document.querySelector('#artifacts textarea.lf-edit') || !!${toggle}`, 5000);
  if (await ev(`!document.querySelector('#artifacts textarea.lf-edit')`)) await press(toggle);
  await until(`!!document.querySelector('#artifacts textarea.lf-edit')`, 5000);
  const port2 = H.transport.loopbackPort;
  H.stop();
  await until(says("offline"), 10000);
  await ev(`(() => { const ta = document.querySelector('#artifacts textarea.lf-edit'); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); return true; })()`);
  await send("Input.insertText", { text: " offline" });
  ok("HF-offline-kept", await seen(`/not connected/.test(document.querySelector('#artifacts .saved')?.textContent ?? "")`, 5000), "typed while the host is away: kept, and said (not connected)", await ev(`document.querySelector('#artifacts .saved')?.textContent`));
  ok("HF-offline-editing", await ev(`document.activeElement?.matches("#artifacts textarea.lf-edit")`), "…the editor still open, the caret in it", await ev(`document.activeElement?.outerHTML.slice(0, 120)`));
  H = startHost({ ...hostOpts, port: port2 });
  ok("HF-offline-saved", await savedOnHost("# Notes\n\nfirst plus mine again offline", 20000), "the host back: the text typed while it was away is saved to it", readFileSync(file, "utf8"));

  const artText = `(document.querySelector('#artifacts textarea.lf-edit')?.value ?? "") + " " + (document.querySelector('#artifacts')?.textContent ?? "")`;
  // ---- a permission taken away from the file's folder: said (not "deleted"); given back: the file now shown
  await until(`/Saved/.test(${savedWord})`, 10000);
  const beforeMine = readFileSync(file, "utf8");
  execFileSync("chmod", ["000", join(home, "proj")]);
  const deniedSaid = await seen(`/permission denied/i.test(${savedWord})`, 10000);
  const deniedWord = await ev(savedWord);
  ok("HF-denied", deniedSaid && !/deleted/.test(deniedWord), "a permission taken away from the file's folder: said, never \"deleted or moved\"", deniedWord);
  // (typed meanwhile, the permission given back, then Try again: the text written, never read over)
  if (await ev(`!document.querySelector('#artifacts textarea.lf-edit')`)) await press(toggle);
  await until(`!!document.querySelector('#artifacts textarea.lf-edit')`, 5000);
  await ev(`(() => { const ta = document.querySelector('#artifacts textarea.lf-edit'); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); return true; })()`);
  await send("Input.insertText", { text: " mine" });
  await sleep(1000);
  execFileSync("chmod", ["755", join(home, "proj")]);
  // (Try again, if the permission given back hasn't already been looked at as a change)
  await ev(`([...document.querySelectorAll('.pane-bar button')].find((b) => /Try again/.test(b.textContent))?.click(), true)`);
  ok("HF-denied-retry", await savedOnHost(beforeMine + " mine", 10000), "typed while it couldn't be read, then Try again once it can: the text written, never read over", { file: readFileSync(file, "utf8"), said: await ev(savedWord) });
  writeFileSync(file, "# Notes\n\nDEF");
  ok("HF-denied-back", await seen(`/DEF/.test(${artText}) && /Saved/.test(${savedWord})`, 10000), "…given back, and the file changed: its text now shown", await ev(savedWord));

  // ---- typed while the host is away, then the page reloaded (the leave prompt accepted): the text kept, and saved
  //      when the host is back
  await until(`!!document.querySelector('#artifacts textarea.lf-edit') || !!${toggle}`, 5000);
  if (await ev(`!document.querySelector('#artifacts textarea.lf-edit')`)) await press(toggle);
  await until(`!!document.querySelector('#artifacts textarea.lf-edit')`, 5000);
  const port3 = H.transport.loopbackPort;
  H.stop();
  await until(says("offline"), 10000);
  await ev(`(() => { const ta = document.querySelector('#artifacts textarea.lf-edit'); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); return true; })()`);
  await send("Input.insertText", { text: " draft" });
  await until(`/not connected/.test(${savedWord})`, 5000);
  leaveAsked = 0;
  await send("Page.reload");
  await sleep(500);
  await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`);
  await sleep(3000);
  const keptAfter = await ev(`Object.keys(sessionStorage).filter((k) => k.startsWith("sb-location-unsaved:")).map((k) => sessionStorage.getItem(k)).join(" ")`);
  ok("HF-reload-kept", leaveAsked > 0 && /DEF draft/.test(keptAfter), "typed while the host is away, the page reloaded: leaving was asked, and the text is still kept", { leaveAsked, keptAfter });
  H = startHost({ ...hostOpts, port: port3 });
  ok("HF-reload-saved", await savedOnHost("# Notes\n\nDEF draft", 30000), "…the host back: that text saved to it, on the version it started from", readFileSync(file, "utf8"));

  // ---- typed while the host is away in another tab, which dies (no page of it says goodbye): the text is put back when the
  //      file is opened again
  {
    // (of the tab shown: Home keeps the others it had)
    const vis = (sel) => `[...document.querySelectorAll(${JSON.stringify(sel)})].find((x) => x.offsetParent)`;
    const box = vis("#artifacts textarea.lf-edit"), word = `(${vis("#artifacts .saved")}?.textContent ?? "")`, shown = `(${box}?.value ?? "") + " " + (${vis("#artifacts .file-body")}?.textContent ?? "")`;
    const cell = vis("#artifacts .nb-root .cell textarea");
    const keptHere = () => ev(`Object.keys(localStorage).filter((k) => k.startsWith("sb-host-file-kept:")).map((k) => k + localStorage.getItem(k)).join(" ")`);
    // (this tab leaves the file, and has nothing kept)
    await until(`/Saved/.test(${word})`, 10000);
    ok("HF-kept-none", !/sb-host-file-kept/.test(await keptHere()), "text that is saved isn't kept any more", await keptHere());
    const main = ev;
    const anotherTab = async (script = "") => {
      const t = await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: "PUT" }).then((r) => r.json()), w = new WebSocket(t.webSocketDebuggerUrl), wait = new Map(), downloads = [];
      await socketOpen(w);
      let k = 0;
      w.onmessage = (e) => { const m = JSON.parse(e.data); wait.get(m.id)?.(m.result ?? { refused: m.error }); if (m.method === "Page.downloadWillBegin") downloads.push(m.params.suggestedFilename); if (m.method === "Page.javascriptDialogOpening") w.send(JSON.stringify({ id: ++k, method: "Page.handleJavaScriptDialog", params: { accept: true } })); if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); };
      const send = (method, params = {}) => browserCall(method, params, (r) => { const id = ++k; wait.set(id, r); w.send(JSON.stringify({ id, method, params })); return () => wait.delete(id); });
      const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true }), bad = r?.exceptionDetails ?? r?.refused; if (bad) throw new Error(`in another tab: ${thrown(bad)}`); return r?.result?.value; };
      const until = async (expr, ms = 15000) => { const bad = {}; for (const t = Date.now(); Date.now() - t < ms; await sleep(50)) if (await ev(expr).then(...noting(bad))) return true; throw new Error(`timeout in another tab: ${expr}${badly(bad)}`); };
      const press = (sel) => until(pressing(sel));
      // (ended for good: a slow computer may take seconds over a crash, in which the tab still counts as open)
      const die = async () => {
        const its = (await ev(`navigator.locks?.request("whose", async () => { const l = (await navigator.locks.query()).held, me = l.find((x) => x.name === "whose").clientId; return l.filter((x) => x.clientId === me && x.name.startsWith("sb-file-kept-")).map((x) => x.name); })`)) ?? [];
        void send("Page.crash"); await sleep(300); await fetch(`http://127.0.0.1:${cdpPort}/json/close/${t.id}`); w.close(); await sleep(300);
        for (const end = Date.now() + 20000; its.length && Date.now() < end && (await main(`navigator.locks?.query().then((q) => q.held.some((x) => ${JSON.stringify(its)}.includes(x.name)))`)); ) await sleep(100);
      };
      await send("Runtime.enable"); await send("Page.enable");
      // (wide enough that its files are beside the page: in a narrow window they're in a closed drawer, which takes no focus)
      await send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
      if (script) await send("Page.addScriptToEvaluateOnNewDocument", { source: script });
      await send("Page.navigate", { url: `${origin}/agents/?speed=20&home` });
      await until(`document.readyState === "complete" && !!${row("proj/")} && ${says("connected")}`);
      return { send, ev, until, press, die, downloads };
    };
    const typedElsewhere = async (name, words, { alive = false, script = "" } = {}) => {
      const { send, ev, until, press, die } = await anotherTab(script);
      if (!(await until(`!!${row(name)}`, 4000).catch(notYet))) await press(row("proj/"));
      await press(row(name));
      const at = /ipynb$/.test(name) ? cell : box;
      if (at === box) await press(toggle);
      await until(`!!${at}`, 30000); await sleep(500);
      const p = H.transport.loopbackPort;
      H.stop();
      await until(says("offline"), 10000);
      await ev(`(() => { const ta = ${at}; ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); return true; })()`);
      await send("Input.insertText", { text: words });
      await until(`/not connected/.test(${at === cell ? `document.querySelector(".pane-bar")?.textContent` : word})`);
      await sleep(900);
      if (!alive) await die();
      return { ev, press, die, send, reload: async () => { await send("Page.reload"); await sleep(500); await until(`document.readyState === "complete" && !!document.querySelector("#editor .mb")`); }, again: () => { H = startHost({ ...hostOpts, port: p }); } };
    };
    const reopen = async (name, there = `/dead|alive|base/.test(${shown})`) => {
      await go(`${origin}/agents/?speed=20&home`);
      await until(`${says("connected")} && !!${row("proj/")}`, 20000);
      if (!(await seen(`!!${row(name)}`, 4000))) await press(row("proj/"));
      await until(`!!${row(name)}`, 15000);
      await press(row(name));
      await seen(there, 30000);
    };
    const f1 = join(home, "proj", "dead.txt"), on = (f, want, ms = 10000) => (async () => { for (const t = Date.now(); Date.now() - t < ms; await sleep(100)) if (readFileSync(f, "utf8") === want) return true; return false; })();
    writeFileSync(f1, "dead base");
    writeFileSync(join(home, "proj", "alive.txt"), "alive base");
    await go(`${origin}/agents/?speed=20&home`);
    let T = await typedElsewhere("dead.txt", " and mine");
    T.again();
    await reopen("dead.txt");
    ok("HF-dead-back", await on(f1, "dead base and mine") && /dead base and mine/.test(await ev(shown)), "typed while the host was away, in a tab that died: put back when the file is opened again, and saved, for the file is as it was", { file: readFileSync(f1, "utf8"), pane: await ev(shown) });
    ok("HF-dead-done", await seen(`/Saved/.test(${word}) && !Object.keys(localStorage).some((k) => k.startsWith("sb-host-file-kept:"))`, 5000), "…and once it's saved, not kept any more", await keptHere());
    // (the file changed there meanwhile: asked, and nothing written over it)
    T = await typedElsewhere("dead.txt", " more of mine");
    writeFileSync(f1, "dead theirs");
    T.again();
    await reopen("dead.txt");
    const asks = await seen(`/changed elsewhere/.test(document.querySelector('.pane-bar:not([hidden])')?.textContent ?? "") && /mine more of mine/.test(${shown})`, 10000);
    await sleep(1500);
    ok("HF-dead-asks", asks && readFileSync(f1, "utf8") === "dead theirs", "…the file changed there since: the text is shown and the bar asks, nothing written over the newer file", { file: readFileSync(f1, "utf8"), pane: await ev(shown) });
    await press(`[...document.querySelectorAll('.pane-bar button')].find((b) => /Reload theirs/.test(b.textContent))`);
    ok("HF-dead-dropped", await seen(`/dead theirs/.test(${shown}) && !Object.keys(localStorage).some((k) => k.startsWith("sb-host-file-kept:"))`, 8000), "…thrown away by the person's choice: kept no more", await keptHere());
    // (a notebook: its cells)
    const f2 = join(home, "proj", "dead.ipynb");
    writeFileSync(f2, JSON.stringify({ cells: [{ cell_type: "code", execution_count: null, id: "c1", metadata: {}, outputs: [], source: ["x = 1"] }], metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, nbformat: 4, nbformat_minor: 5 }));
    T = await typedElsewhere("dead.ipynb", "0  # mine");
    T.again();
    await reopen("dead.ipynb", `/x = 10  # mine/.test(${cell}?.value ?? "")`);
    let nbSaved = false; for (let i = 0; i < 100 && !nbSaved; i++) { nbSaved = /x = 10  # mine/.test(readFileSync(f2, "utf8")); await sleep(100); }
    ok("HF-dead-notebook", nbSaved, "a notebook's cell typed in while the host was away, in a tab that died: put back and saved", { file: readFileSync(f2, "utf8").slice(0, 200), cell: await ev(`${cell}?.value`) });
    // (its page not quite ended as the file is opened, its lock still held: waited for. That of late1 ends 0.6 s after it's
    //  first looked for: a file open in Home is shown as the page loads, before its host answers)
    const late = await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
      const k = Object.keys(localStorage).find((x) => x.startsWith("sb-host-file-kept:") && /late[12]/.test(x)), l = navigator.locks, query = l.query.bind(l);
      if (!k) return;
      window.__asked = 0; l.query = () => { if (!window.__asked++ && k.includes("late1")) setTimeout(() => window.__ended?.(), 600); return query(); };
      void l.request("sb-file-kept-" + JSON.parse(k.slice("sb-host-file-kept:".length))[2], () => new Promise((ok) => (window.__ended = ok)));
    })()` });
    const openLate = async (name) => {
      writeFileSync(join(home, "proj", name), "late base");
      await go(`${origin}/agents/?speed=20&home`);
      T = await typedElsewhere(name, " and mine");
      T.again();
      await go(`${origin}/agents/?speed=20&home`);
      // (open in Home still: looked for as the page loads, before its host answers, as this browser keeps the file)
      if (!(await seen(`window.__asked > 0`, 3000))) {
        await until(`${says("connected")} && !!${row("proj/")}`, 20000);
        if (!(await seen(`!!${row(name)}`, 4000))) await press(row("proj/"));
        await until(`!!${row(name)}`, 15000);
        if (!(await seen(`window.__asked > 0`, 1000))) await press(row(name));
      }
      return await seen(`window.__asked > 0 && !!window.__ended`, 10000);
    };
    let heldOn = await openLate("late1.txt");
    ok("HF-dead-late", heldOn && await on(join(home, "proj", "late1.txt"), "late base and mine", 20000) && /late base and mine/.test(await ev(shown)), "…also when that tab hasn't quite ended as the file is opened", { heldOn, file: readFileSync(join(home, "proj", "late1.txt"), "utf8"), pane: await ev(shown) });
    // (…and its view closed while that's waited for: there when it's opened again)
    await until(`!Object.keys(localStorage).some((k) => k.startsWith("sb-host-file-kept:"))`, 8000).catch(notYet);
    heldOn = await openLate("late2.txt");
    await press(vis(`#artifacts [data-close$="/late2.txt"]`));
    const shut = await seen(`!${vis(`#artifacts [data-close$="/late2.txt"]`)}`, 5000);
    await ev(`(window.__ended(), true)`);
    await sleep(1000);
    await until(`!!${row("proj/")}`, 20000); if (!(await seen(`!!${row("late2.txt")}`, 4000))) await press(row("proj/"));
    await until(`!!${row("late2.txt")}`, 15000); await press(row("late2.txt"));
    ok("HF-dead-shut", heldOn && shut && await on(join(home, "proj", "late2.txt"), "late base and mine", 20000) && /late base and mine/.test(await ev(shown)), "…its view closed meanwhile: the text is there when the file is opened again", { heldOn, shut, file: readFileSync(join(home, "proj", "late2.txt"), "utf8"), pane: await ev(shown) });
    await send("Page.removeScriptToEvaluateOnNewDocument", { identifier: late.identifier });
    // (a tab still open keeps its own text: another that opens the file sees the file)
    T = await typedElsewhere("alive.txt", " of a tab still open", { alive: true });
    await T.ev(`(${row("dead.txt")}, true)`);
    const p = H.transport.loopbackPort;
    await go(`${origin}/agents/?speed=20&home`);
    await until(`!!${place}`, 10000); await sleep(1000);
    const its = await keptHere();
    ok("HF-alive-own", /of a tab still open/.test(its) && /of a tab still open/.test(await T.ev(shown)) && !/of a tab still open/.test(await ev(shown)), "text of a tab still open stays that tab's", { its, pane: await ev(shown) });
    // (too long to be kept: said)
    await T.ev(`(() => { const t = ${box}; t.value = "x".repeat(600000); t.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
    let said = ""; for (let i = 0; i < 60 && !/too long/.test(said); i++) { await sleep(100); said = await T.ev(`document.querySelector('.pane-bar')?.textContent ?? ""`); }
    await T.ev(`(() => { const t = ${box}; t.value = "alive short"; t.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
    await sleep(1500);
    ok("HF-kept-long", /too long to be kept/.test(said) && !/too long/.test(await T.ev(`document.querySelector('.pane-bar')?.textContent ?? ""`)), "one too long to be kept is said, until it's shorter", said.slice(0, 300));
    // (the host forgotten: that text goes from this browser's storage, and isn't written there again)
    await T.die();
    const forgot = await ev(`(async () => { const k = "sb-hosts-v1", was = localStorage.getItem(k), n = Object.keys(localStorage).filter((x) => x.startsWith("sb-host-file-kept:")).length; return n; })()`);
    ok("HF-kept-left", forgot === 1, "(the text of the tab that died is kept)", forgot);
    H = startHost({ ...hostOpts, port: p });
    await reopen("alive.txt");
    ok("HF-alive-later", await on(join(home, "proj", "alive.txt"), "alive short"), "…and put back once that tab is gone", readFileSync(join(home, "proj", "alive.txt"), "utf8"));
    // ---- what is kept is the last text typed, or said not to be; and whose it is
    const bar = `(document.querySelector('.pane-bar:not([hidden])')?.textContent ?? "")`, no = `!${bar}`;
    const fill = (t) => `(() => { const t = ${box}; t.value = ${t}; t.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`;
    const at = (n) => join(home, "proj", n), read = (n) => { try { return readFileSync(at(n), "utf8"); } catch { return ""; } };
    const book = (src) => JSON.stringify({ cells: [{ cell_type: "code", execution_count: null, id: "c1", metadata: {}, outputs: [], source: [src] }], metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, nbformat: 4, nbformat_minor: 5 });
    const forgetAll = () => ev(`(() => { for (const s of [localStorage, sessionStorage]) for (const k of Object.keys(s)) if (/^sb-(host-file-kept|location-unsaved):/.test(k)) s.removeItem(k); return true; })()`);
    const leaveAll = async () => { await go(`${origin}/agents/?speed=20&chat`); await forgetAll(); await ev(`(localStorage.removeItem("sb-home-tabs-v1"), true)`); await go(`${origin}/agents/?speed=20&home`); };

    // (no locks: the time beside a text says its page is open, not that the text is new)
    writeFileSync(at("base1.txt"), "base");
    await leaveAll();
    T = await typedElsewhere("base1.txt", " and a short draft", { alive: true, script: `Object.defineProperty(Navigator.prototype, "locks", { configurable: true, get: () => undefined })` });
    await T.ev(fill(`"y".repeat(600000)`));
    await sleep(22_000);
    const place1 = JSON.parse((await ev(`Object.keys(localStorage).find((k) => k.startsWith("sb-host-file-kept:") && k.includes("base1.txt"))`)).slice("sb-host-file-kept:".length))[0];
    await T.reload();
    T.again();
    ok("HF-nolocks-reload", await on(at("base1.txt"), "y".repeat(600000), 25000), "no locks, a text too long to be kept over an earlier one, the page loaded again: the later text is saved", read("base1.txt").slice(0, 60));
    // (…and a closed page's text, its file renamed here: still a closed page's, and this page's once it's opened)
    writeFileSync(at("base9.txt"), "base");
    await T.ev(`(localStorage.setItem("sb-host-file-kept:" + ${JSON.stringify(JSON.stringify([place1, "/proj/base9.txt", "gone"]))}, JSON.stringify({ text: "base just left", base: null, at: Date.now(), on: 0 })), true)`);
    const inT = async (expr, ms) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(50)) if (await T.ev(expr)) return true; return false; };
    const key = async (k, vk) => { for (const type of ["rawKeyDown", "keyUp"]) await T.send("Input.dispatchKeyEvent", { type, key: k, code: k, windowsVirtualKeyCode: vk }); };
    await inT(`!!${row("base9.txt")} && ${says("connected")}`, 15000); await sleep(500);
    await T.ev(`(${row("base9.txt")}.focus(), true)`); await key("F2", 113);
    const inp = `document.querySelector("#side-files-body input.ft-input")`;
    await inT(`!!${inp}`, 5000); await T.ev(`(${inp}.select(), true)`); await T.send("Input.insertText", { text: "base9b.txt" }); await key("Enter", 13);
    await inT(`!!${row("base9b.txt")}`, 10000); await sleep(500);
    await T.press(row("base9b.txt"));
    const back9 = await inT(`/base just left/.test(${shown})`, 8000), its9 = await T.ev(`Object.keys(localStorage).filter((k) => /base9/.test(k)).map((k) => k + localStorage.getItem(k)).join(" ")`), on9 = await T.ev(`Object.keys(localStorage).filter((k) => /base9/.test(k)).every((k) => JSON.parse(localStorage.getItem(k)).on > Date.now() - 60000)`);
    ok("HF-nolocks-moved", back9 && /base9b/.test(its9) && on9, "…a closed page's text, its file renamed: put back at once when it's opened, and this page's then", { back9, its9, there: readdirSync(join(home, "proj")).filter((x) => /base9/.test(x)) });
    await T.die();

    // (an earlier text left, the last one too long: offered, never saved by itself)
    writeFileSync(at("base2.txt"), "base");
    await leaveAll();
    T = await typedElsewhere("base2.txt", " and a short draft", { alive: true });
    await T.ev(fill(`"z".repeat(600000)`)); await sleep(1500);
    await T.die(); T.again();
    await reopen("base2.txt");
    const early = await seen(`/earlier text of yours/.test(${bar}) && /and a short draft/.test(${shown})`, 8000);
    await sleep(2000);
    ok("HF-dead-earlier", early && read("base2.txt") === "base", "a text that isn't the last one typed: shown and said to be an earlier one, not saved by itself", { bar: await ev(bar), file: read("base2.txt") });
    await press(`[...document.querySelectorAll('.pane-bar button')].find((b) => /Keep mine/.test(b.textContent))`).catch(notYet);
    ok("HF-dead-earlier-keep", await on(at("base2.txt"), "base and a short draft", 8000) && await seen(no, 5000), "…saved by the person's choice", { bar: await ev(bar), file: read("base2.txt") });

    // (typed on in a notebook while the bar asks, nothing being saved)
    writeFileSync(at("base3.ipynb"), book("x = 1"));
    await leaveAll();
    T = await typedElsewhere("base3.ipynb", " # first");
    writeFileSync(at("base3.ipynb"), book("x = 2")); T.again();
    await reopen("base3.ipynb", `/# first/.test(${cell}?.value ?? "") && /changed elsewhere/.test(${bar})`);
    await ev(`(() => { const t = ${cell}; t.focus(); t.setSelectionRange(t.value.length, t.value.length); return true; })()`);
    await send("Input.insertText", { text: " # second" });
    await sleep(3000);
    await reopen("base3.ipynb", `/# first/.test(${cell}?.value ?? "") && /changed elsewhere/.test(${bar})`);
    ok("HF-notebook-asked", /# first # second/.test(await ev(`${cell}?.value ?? ""`)) && /changed elsewhere/.test(await ev(bar)) && /x = 2/.test(read("base3.ipynb")), "a notebook typed in while the bar asks, the page loaded again: all of it there, and still asked", { cell: await ev(`${cell}?.value`), bar: await ev(bar) });

    // (a notebook saved is kept no more)
    writeFileSync(at("base4.ipynb"), book("x = 1"));
    await leaveAll();
    await reopen("base4.ipynb", `/x = 1/.test(${cell}?.value ?? "")`);
    await ev(`(() => { const t = ${cell}; t.focus(); t.setSelectionRange(t.value.length, t.value.length); return true; })()`);
    await send("Input.insertText", { text: "0 # saved" });
    for (let i = 0; i < 100 && !/# saved/.test(read("base4.ipynb")); i++) await sleep(100);
    await sleep(1500);
    const still = await keptHere();
    await go(`${origin}/agents/?speed=20&chat`);
    writeFileSync(at("base4.ipynb"), book("x = 20 # external"));
    await reopen("base4.ipynb", `/x = /.test(${cell}?.value ?? "")`); await sleep(1500);
    ok("HF-notebook-saved", !still.includes("base4") && (await ev(`${cell}?.value`)) === "x = 20 # external" && await ev(no), "a notebook that was saved, changed there since: opened as it is there, nothing asked", { still: still.slice(0, 200), cell: await ev(`${cell}?.value`), bar: await ev(bar) });

    // (a window opened from a tab begins with a copy of its storage: the text stays the tab's)
    writeFileSync(at("base5.txt"), "base");
    await leaveAll();
    T = await typedElsewhere("base5.txt", " a draft", { alive: true });
    await T.ev(`(window.__w = open(${JSON.stringify(`${origin}/agents/?speed=20&chat`)}), true)`);
    let copied = ""; for (let i = 0; i < 100 && !/complete true/.test(copied); i++) { await sleep(100); copied = await T.ev(`String(window.__w?.document.readyState) + " " + !!window.__w?.document.querySelector("#editor .mb")`); }
    await sleep(3500);
    const its5 = JSON.parse(await ev(`JSON.stringify(Object.keys(localStorage).filter((k) => k.includes("base5.txt")))`)), inCopy = await T.ev(`Object.keys(window.__w.sessionStorage).filter((k) => k.includes("base5.txt")).length`);
    await T.ev(`(window.__w.close(), true)`); await sleep(500);
    await T.ev(fill(`"latest"`)); await sleep(900);
    T.again();
    const saved5 = await on(at("base5.txt"), "latest", 25000);
    await sleep(1500);
    const left5 = await keptHere();
    await T.reload(); await sleep(3000);
    ok("HF-opener", /complete true/.test(copied) && inCopy === 0 && its5.length === 1 && saved5 && !left5.includes("base5.txt") && (await T.ev(shown)).includes("latest") && await T.ev(no), "a window opened from a tab with unsaved text doesn't take it: saved by its own tab, nothing left of it", { copied, inCopy, its5, saved5, left5, bar: await T.ev(bar) });
    await T.die();

    // (moved to where its view can't take it: a copy beside it, or in the view)
    const keys = async (k, code, vk, modifiers = 0) => { for (const type of ["rawKeyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: k, code, windowsVirtualKeyCode: vk, modifiers }); };
    writeFileSync(at("base6.csv"), "base"); writeFileSync(at("base7.ipynb"), book("x = 1"));
    await leaveAll();
    T = await typedElsewhere("base6.csv", " moved draft"); T.again();
    // (and two other tabs' of the same file, closed since too; a file this browser shows in the pane, where one text waits)
    for (const [i, text] of ["base second draft", "base third draft"].entries()) await ev(`(localStorage.setItem("sb-host-file-kept:" + ${JSON.stringify(JSON.stringify([LOC, "/proj/base6.csv", "gone" + i]))}, JSON.stringify({ text: "${text}", base: null, at: Date.now() - ${60000 * (i + 1)} })), true)`);
    T = await typedElsewhere("base7.ipynb", " # renamed draft"); T.again();
    // (neither is a tab of Home's: shown, its text would be saved before the file is moved)
    await go(`${origin}/agents/?speed=20&chat`); await ev(`(localStorage.removeItem("sb-home-tabs-v1"), true)`);
    await go(`${origin}/agents/?speed=20&home`);
    await until(says("connected"), 20000);
    if (!(await seen(`!!${row("base6.csv")}`, 4000))) await press(row("proj/"));
    await until(`!!${row("base6.csv")} && !!${row("base7.ipynb")}`, 15000);
    const mine = `[...document.querySelectorAll('#side-files-body .ft-row.ft-place')].find((r) => r.dataset.place === "browser")`;
    // (it was saved a moment before this page loaded: cut once the tree has it as it is on the host)
    { const s = statSync(at("base6.csv")); await until(`(localStorage.getItem("sb-files-v1") ?? "").includes("${s.ino}-${s.size}-${s.mtimeMs}-${s.ctimeMs}")`, 10000); }
    await ev(`(${row("base6.csv")}.focus(), true)`); await keys("x", "KeyX", 88, 2); await ev(`(${mine}.focus(), true)`); await keys("v", "KeyV", 86, 2);
    const REG = `globalThis[Symbol.for('sagebrush.file-locations.v1')].registered.get('browser')`;
    for (let i = 0; i < 100 && existsSync(at("base6.csv")); i++) await sleep(100);
    await sleep(1500);
    const inBrowser = await ev(`(async () => { const L = ${REG}; const out = {}; for (const e of await L.list("/")) if (/base6/.test(e.path)) out[e.path] = new TextDecoder().decode((await L.read(e.path)).bytes); return out; })()`);
    if (!(await seen(`!!${row("base6.csv", "browser")}`, 3000))) await press(mine);
    if (await seen(`!!${row("base6.csv", "browser")}`, 5000)) await press(row("base6.csv", "browser"));
    await seen(`/base/.test(${shown})`, 8000);
    const pane6 = await ev(shown), kept6 = await keptHere();
    ok("HF-moved-browser", !existsSync(at("base6.csv")) && (/base moved draft/.test(JSON.stringify(inBrowser)) || /base moved draft/.test(pane6)) && ["second", "third"].every((x) => (JSON.stringify(inBrowser) + pane6 + kept6).includes(`base ${x} draft`)) && !kept6.includes("/proj/base6"), "three closed tabs' texts, its file moved to this browser: there, in its view, or kept for its next opening, and no more under the host", { inBrowser, pane6, kept6 });
    // (the tab that moved the file may end before anything is saved there: each text is there still, for whichever tab opens
    //  the file, and that one's end takes none away either)
    {
      writeFileSync(at("base10.csv"), "base");
      for (const [i, text] of ["base newer draft", "base older draft"].entries()) await ev(`(localStorage.setItem("sb-host-file-kept:" + ${JSON.stringify(JSON.stringify([LOC, "/proj/base10.csv", "left" + i]))}, JSON.stringify({ text: "${text}", base: null, at: Date.now() - ${60000 * (i + 1)} })), true)`);
      await until(`!!${row("base10.csv")}`, 20000);
      await ev(`(${row("base10.csv")}.focus(), true)`); await keys("x", "KeyX", 88, 2); await ev(`(${mine}.focus(), true)`); await keys("v", "KeyV", 86, 2);
      for (let i = 0; i < 100 && existsSync(at("base10.csv")); i++) await sleep(100);
      await sleep(1500);
      const saw = [], ask = `(document.querySelector('.pane-bar:not([hidden])')?.textContent ?? "")`;
      for (let i = 0; i < 2; i++) {
        const X = await anotherTab();
        if (!(await X.until(`!!${row("base10.csv", "browser")}`, 3000).catch(notYet))) await X.ev(`(${mine}.click(), true)`);
        await X.until(`!!${row("base10.csv", "browser")}`); await X.press(row("base10.csv", "browser"));
        await X.until(`/^base10/.test(${ask})`, 8000).catch(notYet);
        saw.push([(await X.ev(shown)).slice(0, 80), (await X.ev(ask)).slice(0, 80)]);
        if (i) { await X.ev(`([...document.querySelectorAll('.pane-bar button')].find((b) => /Keep mine/.test(b.textContent))?.click(), true)`); await sleep(2000); }
        await X.die();
      }
      const now = await ev(`(async () => new TextDecoder().decode((await ${REG}.read("/base10.csv")).bytes))()`), rest = await keptHere();
      ok("HF-moved-crash", saw.every(([text, bar]) => /base newer draft/.test(text) && /earlier|changed elsewhere/.test(bar)) && now === "base newer draft" && /base older draft/.test(rest) && !/base newer draft/.test(rest), "two closed tabs' texts of a file moved to this browser: a tab that opens it and crashes loses neither; once one is saved, the other is kept still", { saw, now, rest: rest.slice(0, 500) });
      await ev(`(Object.keys(localStorage).filter((k) => k.startsWith("sb-host-file-kept:") && k.includes("base10")).forEach((k) => localStorage.removeItem(k)), true)`);
    }
    // (a folder, with one in it, an empty one, hidden files, a name not in ASCII and links: the page and the host
    //  name what was copied alike; and one that is itself a link: only the link goes)
    {
      const d = at("moves"), put = (p, t) => writeFileSync(join(d, p), t);
      for (const p of ["sub/deep", ".hidden", "none"]) mkdirSync(join(home, "proj", "moves", p), { recursive: true });
      put("a.txt", "a"); put("sub/deep/b.txt", "b"); put(".hidden/.c", "c"); put("Z é 𝔸.txt", "odd"); put("ﬀ.txt", "ff"); put("empty.txt", "");
      symlinkSync("a.txt", join(d, "in")); symlinkSync("../base7.ipynb", join(d, "out.ipynb")); symlinkSync("sub", join(d, "folder")); symlinkSync("nowhere", join(d, "broken"));
      const whole = at("led-to"); mkdirSync(join(home, "proj", "led-to")); writeFileSync(join(whole, "kept.txt"), "kept"); symlinkSync("led-to", at("leads"));
      const said = {};
      for (const name of ["moves", "leads"]) {
        await until(`!!${row(name)}`, 20000);
        await ev(`(document.querySelector("#toast").hidden = true, ${row(name)}.focus(), true)`); await keys("x", "KeyX", 88, 2); await ev(`(${mine}.focus(), true)`); await keys("v", "KeyV", 86, 2);
        await until(`/^(Moved|Not moved)/.test(document.querySelector('#toast:not([hidden])')?.textContent ?? "")`, 20000).catch(notYet);
        said[name] = await ev(`document.querySelector('#toast')?.textContent ?? ""`);
      }
      const has = await ev(`(async () => { const L = ${REG}, out = []; const walk = async (p) => { for (const e of await L.list(p)) { out.push(e.path); if (e.kind === "folder") await walk(e.path); } }; await walk("/moves"); await walk("/leads"); return out; })()`).catch((e) => [String(e)]);
      const want = ["a.txt", "sub/deep/b.txt", ".hidden/.c", "Z é 𝔸.txt", "ﬀ.txt", "empty.txt", "none", "in", "out.ipynb", "folder/deep/b.txt"].map((p) => "/moves/" + p).concat("/leads/kept.txt");
      const gone = (p) => { try { lstatSync(p); return false; } catch { return true; } };
      ok("HF-moved-folder", /^Moved moves/.test(said.moves) && gone(d) && want.every((p) => has.includes(p)), "a folder of files, folders and links moved off the host: all of it there, and the host agrees it's the one copied", { said, missing: want.filter((p) => !has.includes(p)), gone: gone(d) });
      ok("HF-moved-link", /^Moved leads/.test(said.leads) && gone(at("leads")) && existsSync(join(whole, "kept.txt")), "a link to a folder moved: the link goes, and the folder it leads to stays", { said, gone: gone(at("leads")) });
    }
    const kept7 = (await keptHere()).slice(0, 600);
    await ev(`(${row("base7.ipynb")}.focus(), true)`); await keys("F2", "F2", 113);
    await until(`!!document.querySelector("#side-files-body input.ft-input")`, 5000);
    await ev(`(document.querySelector("#side-files-body input.ft-input").select(), true)`); await send("Input.insertText", { text: "base7.json" }); await keys("Enter", "Enter", 13);
    await until(`!!${row("base7.json")}`, 10000); await sleep(500); await press(row("base7.json"));
    const offers7 = await seen(`/can't be shown in this view/.test(document.querySelector('.pane-bar:not([hidden])')?.textContent ?? "")`, 8000), kept7b = await keptHere();
    const made7 = readdirSync(join(home, "proj")).filter((x) => /base7/.test(x));
    ok("HF-moved-kind", offers7 && /# renamed draft/.test(kept7b) && made7.join() === "base7.json" && !/renamed draft/.test(read("base7.json")), "…a notebook's, renamed to another kind of file: offered as a download over the open file, and stored still; nothing is written on the host", { offers7, kept7, kept7b: kept7b.slice(0, 300), made7 });
    await ev(`(Object.keys(localStorage).filter((k) => k.startsWith("sb-host-file-kept:") && k.includes("base7")).forEach((k) => localStorage.removeItem(k)), true)`);
    // (…and renamed there while it asks: the same at its new name; and with a name so long that no copy fits beside it, in a
    //  view that takes no text: a copy to download there, and the text again once its name has a view for it)
    {
      const left = (name, text) => ev(`(localStorage.setItem("sb-host-file-kept:" + ${JSON.stringify(JSON.stringify([LOC, `/proj/${name}`, "leftof" + name]))}, JSON.stringify({ text: ${JSON.stringify(text)}, base: null, at: Date.now() - 60000 })), true)`);
      const ask = `(document.querySelector('.pane-bar:not([hidden])')?.textContent ?? "")`;
      const rename = async (P, r, to) => {
        const key = async (key, vk) => { for (const type of ["rawKeyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: vk }); };
        // (each step looked at: the tree drawn again, or another tab in front, takes the keyboard from the row or shuts the box)
        const field = `document.querySelector("#side-files-body input.ft-input:not(.done)")`, why = [];
        for (let i = 0; i < 6; i++) {
          await P.until(`!!${r}`, 10000); await P.send("Page.bringToFront"); await P.ev(`(${r}.focus(), true)`); await key("F2", 113);
          if (!(await P.until(`!!${field}`, 2000).catch(notYet))) { why.push("no box, on " + (await P.ev(`document.hasFocus() + " " + document.activeElement?.outerHTML.slice(0, 80)`))); continue; }
          await P.ev(`(${field}?.select(), true)`); await P.send("Input.insertText", { text: to });
          if (await P.ev(`${field}?.value === ${JSON.stringify(to)}`)) { await key("Enter", 13); return; }
          why.push("the box shut, or without the name"); await key("Escape", 27); await sleep(500);
          if (!(await P.ev(`!!${r}`))) return; // (left with the name in it: renamed)
        }
        throw new Error(`not renamed to ${to.slice(0, 40)}: ${why.join("; ")}`);
      };
      writeFileSync(at("base11.csv"), "base"); await left("base11.csv", "base closed draft");
      await until(`!!${row("base11.csv")}`, 20000);
      await ev(`(${row("base11.csv")}.focus(), true)`); await keys("x", "KeyX", 88, 2); await ev(`(${mine}.focus(), true)`); await keys("v", "KeyV", 86, 2);
      for (let i = 0; i < 100 && existsSync(at("base11.csv")); i++) await sleep(100);
      await sleep(1500);
      const inTab = async (name, then) => {
        const X = await anotherTab();
        if (!(await X.until(`!!${row(name, "browser")}`, 3000).catch(notYet))) await X.ev(`(${mine}.click(), true)`);
        await X.until(`!!${row(name, "browser")}`); await X.press(row(name, "browser"));
        await X.until(`/^base11/.test(${ask})`, 8000).catch(notYet);
        const saw = [(await X.ev(shown)).slice(0, 80), (await X.ev(ask)).slice(0, 80)];
        await then?.(X);
        await X.die();
        return saw;
      };
      const before = await inTab("base11.csv", async (X) => { await rename(X, row("base11.csv", "browser"), "base11b.csv"); await X.until(`!!${row("base11b.csv", "browser")}`, 8000); await sleep(1000); });
      const kept11 = await keptHere(), after = await inTab("base11b.csv");
      ok("HF-moved-renamed", [before, after].every(([text, bar]) => /base closed draft/.test(text) && /earlier|changed elsewhere/.test(bar)), "a closed tab's text of a file moved to this browser, the file renamed while it asks and that tab crashed: there again under the new name", { before, kept11, after });
      ok("HF-moved-whose", /"from":"machine:/.test(await keptHere()), "…and still known to be text of its host's, which a sign-out takes away", await keptHere());
      // (run last, below: signed out while a tab shows it; with no file's id, for it is put under other names too)
      const rec11 = await ev(`(() => { const k = Object.keys(localStorage).find((k) => k.startsWith("sb-host-file-kept:") && k.includes("base11b")); return [k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k)), fid: undefined })]; })()`);
      signedOut = async () => {
        await ev(`(localStorage.setItem(${JSON.stringify(rec11[0])}, ${JSON.stringify(rec11[1])}), true)`);
        const X = await anotherTab(), ours = `Object.keys(sessionStorage).filter((k) => k.startsWith("sb-location-unsaved:")).map((k) => k + sessionStorage.getItem(k)).join(" ")`;
        const look = async () => [(await X.ev(shown)).trim().slice(0, 80), (await X.ev(ask)).slice(0, 80), await X.ev(ours)];
        // (the browser's own place opened if it's shut: never pressed blindly, which would shut one that was only slow)
        const opened = async (T, r) => { await T.send("Page.bringToFront"); for (let i = 0; i < 8; i++) { if (await T.until(`!!${r}`, 4000).then(() => true, notYet)) break; await T.ev(`(/▸/.test(${mine}?.textContent ?? "") && ${mine}.click(), true)`); } await T.until(`!!${r}`); await T.ev(`(${r}.click(), true)`); };
        const open = () => opened(X, row("base11b.csv", "browser"));
        await open(); await X.until(`/^base11/.test(${ask})`, 8000).catch(notYet);
        const was = await look();
        // (and another tab, where such a text was given up for the file's, with words typed since)
        await ev(`(localStorage.setItem(${JSON.stringify(rec11[0].replace("base11b.csv", "base6.csv").replace(/"[^"]*"\]$/, '"d-six"]'))}, ${JSON.stringify(rec11[1])}), true)`);
        const Y = await anotherTab(), six = row("base6.csv", "browser");
        const openSix = () => opened(Y, six);
        await openSix(); await Y.until(`/^base6/.test(${ask})`, 8000);
        await Y.ev(`([...document.querySelectorAll('.pane-bar button')].find((b) => /theirs/i.test(b.textContent)).click(), true)`);
        // (an earlier text of the same file went into a copy beside it, above: said, till it's seen to; not as the latest)
        await Y.until(`!/closed draft|theirs/i.test(${ask}) && !/base closed draft/.test(${shown})`, 8000);
        const other = await Y.until(`/^Other typing of yours is in base6 \\(copy\\)\\.csv\\./.test(${ask})`, 8000).then(() => true, notYet);
        await Y.ev(`([...document.querySelectorAll('.pane-bar button')].find((b) => b.textContent.trim() === "OK")?.click(), true)`);
        ok("HF-other-copy", other && await Y.until(`${ask} === ""`, 5000).then(() => true, notYet), "a file whose earlier typed text went into a copy beside it: it says where, not that it's the latest, till OK", { other, bar: await Y.ev(ask) }); await sleep(800);
        if (!(await Y.ev(`!!${box}`))) { await Y.press(toggle); await Y.until(`!!${box}`); }
        await Y.ev(`(${box}.focus(), ${box}.setSelectionRange(0, 0), true)`);
        await Y.send("Input.insertText", { text: "typed since " });
        // (and a third, where such a text waits that the view can't show, words of this browser's own saved beside it, and
        //  the file then renamed, every name a copy could have taken)
        const REG = `globalThis[Symbol.for('sagebrush.file-locations.v1')].registered.get('browser')`, NB = JSON.stringify({ ...JSON.parse(rec11[1]), text: "waiting notebook words", as: "notebook" });
        await ev(`Promise.all(["/base17.csv", ...${JSON.stringify(Array.from({ length: 50 }, (_, i) => copyPath("/base17b.csv", i + 1)))}].map((p) => ${REG}.create(p, new TextEncoder().encode("base")))).then(() => true)`);
        await ev(`(localStorage.setItem(${JSON.stringify(rec11[0])}.replace(/\\/[^"]*base11b\\.csv/, "/base17.csv").replace(/"[^"]*"\\]$/, '"d-17"]'), ${JSON.stringify(NB)}), true)`);
        const Z = await anotherTab(), waits = `/can't be shown in this view/.test(${ask})`, held = `[localStorage, sessionStorage].map((s) => Object.keys(s).map((k) => s.getItem(k)).filter((v) => /waiting notebook words/.test(v)).join()).join("|")`;
        await opened(Z, row("base17.csv", "browser"));
        const third = [await Z.until(waits, 8000).then(() => true, notYet)];
        if (!(await Z.ev(`!!${box}`))) { await Z.press(toggle); await Z.until(`!!${box}`); }
        await Z.ev(`(${box}.focus(), true)`); await Z.send("Input.insertText", { text: "own " }); await Z.until(`/^Saved/.test(${word})`, 8000).catch(notYet); await sleep(800);
        await rename(Z, row("base17.csv", "browser"), "base17b.csv"); await Z.until(`!!${row("base17b.csv", "browser")}`, 8000); await sleep(2500);
        third.push(await Z.ev(held));
        // (…and one more, where words of this browser's own can't be saved beside such a text)
        await ev(`${REG}.create("/base18.csv", new TextEncoder().encode("base")).then(() => true)`);
        await ev(`(localStorage.setItem(${JSON.stringify(rec11[0])}.replace(/\\/[^"]*base11b\\.csv/, "/base18.csv").replace(/"[^"]*"\\]$/, '"d-18"]'), ${JSON.stringify(NB)}), true)`);
        const W = await anotherTab(); await opened(W, row("base18.csv", "browser")); await W.until(`/base18.*can't be shown in this view/.test(${ask})`, 8000).catch(notYet);
        for (let i = 0; i < 5 && !(await W.ev(`!!${box}`)); i++) { await W.ev(`(${toggle}?.click(), true)`); await W.until(`!!${box}`, 2000).catch(notYet); }
        await W.ev(`((r) => { r.write = async () => { throw new Error("refused for the test"); }; })(${REG}), true`);
        await W.ev(`(${box}.focus(), true)`); await W.send("Input.insertText", { text: "local edit " }); await sleep(1500);
        const typed = `${box}?.value ?? ${shown}`; third.local = [await W.ev(typed)];
        // (as a sign-out in this tab does it, web/workspace/hostlink/sign-out.ts forgetNow: the records gone, the other tabs told)
        await ev(`(localStorage.removeItem("sb-hosts-v1"), new BroadcastChannel("sagebrush-hosts-forget").postMessage("forget " + Date.now()), true)`);
        await sleep(1500);
        const then = await look();
        third.local.push(await W.ev(typed), await W.ev(waits)); await W.die();
        third.push(await Z.ev(held), await Z.ev(waits)); await Z.die();
        await X.send("Page.reload"); await sleep(500); await X.until(`document.readyState === "complete" && !!${mine}`); await sleep(1500);
        await open();
        await sleep(2500);
        const after = await look(), kept = await keptHere();
        await X.die();
        await Y.send("Page.reload"); await sleep(500); await Y.until(`document.readyState === "complete" && !!${mine}`); await sleep(1500);
        await openSix();
        const own = (await Y.until(`/typed since/.test(${shown})`, 5000).catch(notYet)) === true, sixth = (await Y.ev(shown)).slice(0, 80);
        await Y.die();
        return { was, then, after, kept, own, sixth, third, local: third.local };
      };
      await ev(`(Object.keys(localStorage).filter((k) => k.startsWith("sb-host-file-kept:") && k.includes("base11")).forEach((k) => localStorage.removeItem(k)), true)`);

      // (a notebook's, renamed to a kind of file whose view is there but can't take it, with no room for a copy's name)
      {
        const to = `base13${"x".repeat(241)}.json`, draft = book("x = 1 # my draft");
        writeFileSync(at("base13.ipynb"), book("x = 1 # original"));
        await ev(`(localStorage.setItem("sb-host-file-kept:" + ${JSON.stringify(JSON.stringify([LOC, "/proj/base13.ipynb", "left13"]))}, JSON.stringify({ text: ${JSON.stringify(draft)}, base: null, as: "notebook", at: Date.now() - 60000 })), true)`);
        const X = await anotherTab(); if (!(await X.until(`!!${row("base13.ipynb")}`, 4000).catch(notYet))) await X.press(row("proj/"));
        await X.until(`!!${row("base13.ipynb")}`); await rename(X, row("base13.ipynb"), to); await X.until(`!!${row(to)}`, 10000); await sleep(1500);
        await X.press(row(to)); await X.until(`/original/.test(${shown})`, 15000); await sleep(1500);
        const its = `Object.keys(localStorage).filter((k) => k.startsWith("sb-host-file-kept:") && k.includes("base13")).map((k) => localStorage.getItem(k)).join()`;
        const said = await X.ev(ask), there = await X.ev(its), offered = await X.ev(`[...document.querySelectorAll(".pane-bar button")].some((b) => /Download a copy/.test(b.textContent))`);
        await X.die();
        ok("HF-moved-notebook-waits", /from before it had this name/.test(said) && offered && /my draft/.test(there), "a notebook's text, the file renamed so that its view can't take it and no copy fits beside it: offered as a download over the open file, and stored still", { said, offered, there: there.slice(0, 200) });
        await ev(`(Object.keys(localStorage).filter((k) => k.startsWith("sb-host-file-kept:") && k.includes("base13")).forEach((k) => localStorage.removeItem(k)), true)`);
      }
      // (a notebook's text put back: stored at every moment, while its file is read too)
      {
        writeFileSync(at("base14.ipynb"), book("x = 1 # original"));
        await ev(`(localStorage.setItem("sb-host-file-kept:" + ${JSON.stringify(JSON.stringify([LOC, "/proj/base14.ipynb", "left14"]))}, JSON.stringify({ text: ${JSON.stringify(book("x = 1 # put back"))}, base: null, as: "notebook", at: Date.now() - 60000 })), true)`);
        const X = await anotherTab(); if (!(await X.until(`!!${row("base14.ipynb")}`, 4000).catch(notYet))) await X.press(row("proj/"));
        await X.until(`!!${row("base14.ipynb")}`);
        await X.ev(`(() => { window.none = 0; window.looks = 0; const has = () => [localStorage, sessionStorage].some((s) => Object.keys(s).some((k) => k.includes("base14") && /put back/.test(s.getItem(k)))); setInterval(() => { looks++; if (!has()) none++; }, 5); ${row("base14.ipynb")}.click(); return true; })()`);
        await X.until(`/^base14/.test(${ask})`, 15000); await sleep(1500);
        const [none, looks, said] = await X.ev(`[none, looks, ${ask}]`);
        await X.die();
        ok("HF-notebook-stored", none === 0 && looks > 50, "a closed tab's notebook text put back: stored all the while", { none, looks, said });
        await ev(`(Object.keys(localStorage).filter((k) => k.startsWith("sb-host-file-kept:") && k.includes("base14")).forEach((k) => localStorage.removeItem(k)), true)`);
      }

      const inProj = async (P, name) => { if (!(await P.until(`!!${row(name)}`, 4000).catch(notYet))) await P.press(row("proj/")); await P.until(`!!${row(name)}`, 15000); };
      const forget = (name) => ev(`(Object.keys(localStorage).filter((k) => k.startsWith("sb-host-file-kept:") && k.includes("${name}")).forEach((k) => localStorage.removeItem(k)), true)`);
      // (a page just loaded, or a host just back, shows an open folder's rows from before: they stay there while its host is
      //  asked for them again. One may be another thing by then: it's deleted, renamed or cut only once the host has said)
      {
        const put = (n) => writeFileSync(at(n), "a file"), swap = (n) => { rmSync(at(n)); mkdirSync(join(home, "proj", n)); writeFileSync(at(`${n}/important.txt`), "kept"); };
        put("swap.txt"); put("same.txt"); put("swap2.txt"); put("swap3.txt"); put("menu.txt"); put("drag.txt");
        const X = await anotherTab(); await inProj(X, "swap2.txt"); await sleep(1500); await X.die();
        swap("swap.txt"); swap("swap3.txt"); swap("menu.txt");
        const call0 = VerbTable.prototype.call; let held = 0, go, till;
        const hold = () => { held = 0; till = new Promise((r) => { go = r; }); };
        VerbTable.prototype.call = async function (name, raw, ctx) { if (/^fs\.(list|page)$/.test(name) && /\/proj$/.test(raw?.path ?? "")) { held++; await till; } return call0.call(this, name, raw, ctx); };
        hold();
        let Y;
        const isFile = (n) => `/ft-file/.test(${row(n)}?.className ?? "")`, isDir = (n) => `/ft-dir/.test(${row(n)}?.className ?? "")`;
        const key = async (n, key, vk, modifiers = 0) => { await Y.send("Page.bringToFront"); await Y.until(`(() => { const r = ${n ? row(n) : `[...document.querySelectorAll("#side-files-body .ft-row.ft-place")].find((r) => r.dataset.place === "browser")`}; r?.focus(); return !!r && document.activeElement === r; })()`, 5000); for (const type of ["rawKeyDown", "keyUp"]) await Y.send("Input.dispatchKeyEvent", { type, key, code: vk > 100 || vk === 46 ? key : `Key${key.toUpperCase()}`, windowsVirtualKeyCode: vk, modifiers }); };
        const open = async (n) => { await Y.until(`!!${row(n)}`, 5000); await Y.ev(`(${row(n)}.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 60, clientY: 60 })), true)`); return Y.ev(`!!document.querySelector(".ft-menu")`); };
        const choose = (what) => Y.ev(`(() => { const b = [...document.querySelectorAll(".ft-menu button")].find((b) => b.firstElementChild.textContent === ${JSON.stringify(what)}); if (b && !b.disabled) b.click(); return !!b && !b.disabled; })()`);
        const says1 = (t, ms = 5000) => Y.until(`told.some((x) => x.startsWith(${JSON.stringify(t)}))`, ms).then(() => true, notYet);
        const asking = async (ms) => { for (const end = Date.now() + ms; Date.now() < end && !held; ) await sleep(50); return held > 0; };
        const off = async (n) => { for (const end = Date.now() + 8000; Date.now() < end; await sleep(100)) if (!existsSync(at(n))) return true; return false; };
        try {
          Y = await anotherTab(`{ const has = () => [...document.querySelectorAll("#side-files-body .ft-row")].some((r) => (r.dataset.path ?? "").endsWith("/proj/notes.txt")); window.had = 0; window.gone = 0; window.boxes = 0; window.told = [];
            setInterval(() => { if (has()) had++; else if (had) gone++; if (document.querySelector("#side-files-body input.ft-input")) boxes++; }, 20);
            new MutationObserver((l) => { for (const c of l) for (const n of [c.target, ...c.addedNodes, ...c.removedNodes]) for (const m of n === document.body || n === document.documentElement ? [] : (n.textContent ?? "").match(/(Not deleted: )?\\w+[.]txt: it[^.;]*|(What was selected|\\d+ of the \\d+ selected) (is|are)n't there any more[.] Nothing was done/g) ?? []) if (!told.includes(m)) told.push(m); }).observe(document, { childList: true, characterData: true, subtree: true }); }`);
          // the request held: the rows from before are there to be seen
          const asked = await asking(10000), here = await Y.until(`${isFile("notes.txt")} && ${isFile("swap.txt")}`, 5000).then(() => true, notYet), h0 = await Y.ev("had");
          await sleep(300);
          const stays = asked && here === true && (await Y.ev("had")) > h0;
          await key("same.txt", "Delete", 46); await key("swap.txt", "Delete", 46); await key("swap3.txt", "x", 88, 2); await key("", "v", 86, 2); await key("swap.txt", "F2", 113); await sleep(500);
          const menuOn = await open("menu.txt");
          const waits = existsSync(at("same.txt")) && existsSync(at("swap.txt/important.txt")) && (await Y.ev("boxes")) === 0;
          go();
          const now = await Y.until(isDir("swap.txt"), 10000).then(() => true, notYet), [had, gone] = await Y.ev("[had, gone]");
          ok("HF-rows-stay", stays && now === true && gone === 0, "a page just loaded: an open folder's files are shown while its host lists them again, and then as they are now", { asked, here, stays, now, had, gone });
          const went = await off("same.txt"); await sleep(500);
          const [boxes, told] = await Y.ev("[boxes, told]"), kept = ["swap.txt", "swap3.txt"].every((n) => existsSync(at(`${n}/important.txt`)));
          ok("HF-rows-sure", waits && went && kept && boxes === 0 && ["swap", "swap3"].every((n) => told.some((t) => t.startsWith(`${n}.txt: it's a folder now`))), "…Delete, Rename and a move wait for that list: a file that's the same is deleted; one that's a folder by now stays, and it's said", { waits, went, kept, boxes, told });
          // (a menu opened on what was there before, its list here by now: it's that file the menu stands for)
          {
            const still = await Y.until(isDir("menu.txt"), 5000).then(() => true, notYet), chose = await choose("Delete"), gone = "What was selected isn't there any more. Nothing was done", told1 = await says1(gone); await sleep(500);
            const safe = { Delete: menuOn && still === true && chose && told1 === true && existsSync(at("menu.txt/important.txt")) };
            for (const what of ["Rename", "Cut"]) {
              const n = `menu${what}.txt`; put(n); await Y.until(isFile(n), 10000); const on = await open(n), b0 = await Y.ev("boxes");
              swap(n); await Y.until(isDir(n), 10000).catch(notYet);
              await Y.ev("(told = [], true)"); const c = await choose(what); if (what === "Cut") await key("", "v", 86, 2);
              const t = await says1(what === "Cut" ? gone : `${n}: it's a folder now`); await sleep(500);
              safe[what] = on && c && t === true && existsSync(at(`${n}/important.txt`)) && (await Y.ev("boxes")) === b0;
            }
            ok("HF-rows-menu", Object.values(safe).every(Boolean), "a menu opened on a file, a folder by the time Delete, Rename or Cut (and a paste) is chosen: nothing is done to the folder, and it's said", safe);
            // (of two selected, one is another by then)
            put("one.txt"); put("two.txt"); await Y.until(`${isFile("one.txt")} && ${isFile("two.txt")}`, 10000);
            await Y.ev(`(${row("one.txt")}.focus(), true)`); await Y.ev(`(${row("two.txt")}.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true })), true)`);
            const on = await Y.ev(`[...document.querySelectorAll("#side-files-body .ft-row.sel")].map((r) => r.dataset.path.split("/").pop())`); await open("one.txt");
            swap("two.txt"); await Y.until(isDir("two.txt"), 10000).catch(notYet);
            await choose("Delete"); const both = await says1("1 of the 2 selected isn't there any more. Nothing was done"); await sleep(500); const stays1 = existsSync(at("one.txt"));
            ok("HF-rows-some", both === true && stays1 && existsSync(at("two.txt/important.txt")), "two files selected, one of them a folder by the time Delete is chosen: both stay, and it's said", { on, both, stays1, told: await Y.ev("told.slice(-6)") });
          }
          // (nothing selected, so the row that gets the keyboard is)
          await Y.ev(`(${row("one.txt")}.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true })), true)`);
          await key("swap.txt", "Delete", 46);
          ok("HF-rows-then", await off("swap.txt"), "…which is deleted when asked for after that");
          // a host away and back: what's shown is from before it went
          await Y.until(isFile("swap2.txt"), 5000);
          const port = H.transport.loopbackPort;
          H.stop(); await Y.until(says("offline"), 10000);
          swap("swap2.txt"); rmSync(at("drag.txt")); writeFileSync(at("drag.txt"), "another file by that name"); hold();
          H = startHost({ ...hostOpts, port });
          await Y.until(says("connected"), 30000);
          const seenFile = await Y.until(isFile("swap2.txt"), 3000).then(() => true, notYet), again = await asking(5000);
          await key("swap2.txt", "Delete", 46); await sleep(500);
          const safe = existsSync(at("swap2.txt/important.txt"));
          // (a drag begun before the list is here, and dropped after)
          await Y.ev(`(window.dt = new DataTransfer(), window.dragOf = (type, r) => r.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt })), dragOf("dragstart", ${row("drag.txt")}), true)`);
          go();
          await Y.until(isDir("swap2.txt"), 10000).catch(notYet); await sleep(500);
          const said2 = await Y.ev("told");
          await Y.ev(`(dragOf("dragover", ${row("sub/")}), dragOf("drop", ${row("sub/")}), true)`);
          const dropped = await says1("drag.txt: it has changed since it was last read"); await sleep(500);
          ok("HF-rows-drag", dropped === true && existsSync(at("drag.txt")) && !existsSync(at("sub/drag.txt")), "a drag begun on a file shown from before, another file by that name when it's dropped: it isn't moved, and it's said", { dropped, here: existsSync(at("drag.txt")), told: await Y.ev("told") });
          await Y.ev(`(dragOf("dragstart", ${row("drag.txt")}), dragOf("dragover", ${row("sub/")}), dragOf("drop", ${row("sub/")}), true)`);
          ok("HF-rows-drag-then", await off("drag.txt") && existsSync(at("sub/drag.txt")), "…dragged again, as it is now: moved");
          ok("HF-rows-back", seenFile === true && again && safe && existsSync(at("swap2.txt/important.txt")) && said2.some((t) => /^swap2\.txt: it's a folder now/.test(t)), "a host just back: a file shown from before it went, a folder by now, isn't deleted either, and it's said", { seenFile, again, safe, said2 });
        } finally { go(); VerbTable.prototype.call = call0; await Y?.die(); for (const n of ["swap.txt", "same.txt", "swap2.txt", "swap3.txt", "menu.txt", "menuRename.txt", "menuCut.txt", "one.txt", "two.txt", "drag.txt", "sub/drag.txt"]) rmSync(at(n), { recursive: true, force: true }); }
        await until(says("connected"), 30000);
      }
      // (renamed to a kind whose view can't take the text, and back while a copy's name is still being looked for: every one
      //  is taken, each asked for on a slow line)
      {
        writeFileSync(at("base15.csv"), "base"); await left("base15.csv", "base fifteen draft");
        const names = Array.from({ length: 50 }, (_, i) => at(copyPath("base15.png", i + 1)));
        for (const p of names) writeFileSync(p, "taken");
        const X = await anotherTab(`(() => { const s = WebSocket.prototype.send; WebSocket.prototype.send = function (d) { if (!window.__slow) return s.call(this, d); setTimeout(() => s.call(this, d), window.__slow); }; })()`);
        await inProj(X, "base15.csv"); await X.ev(`(window.__slow = 60, true)`);
        await rename(X, row("base15.csv"), "base15.png"); await X.until(`!!${row("base15.png")}`, 10000);
        await rename(X, row("base15.png"), "base15.csv"); await X.until(`!!${row("base15.csv")}`, 10000);
        const during = await X.ev(`Object.keys(localStorage).filter((k) => k.startsWith("sb-host-file-kept:") && k.includes("base15")).join()`);
        await sleep(6000); await X.ev(`(window.__slow = 0, ${row("base15.csv")}.click(), true)`);
        const back = await X.until(`/base fifteen draft/.test(${shown})`, 8000).catch(notYet), kept = await X.ev(`Object.keys(localStorage).filter((k) => k.startsWith("sb-host-file-kept:") && k.includes("base15")).join()`);
        await X.die();
        for (const p of names) rmSync(p, { force: true });
        ok("HF-moved-back", back, "renamed so that no view or copy can have a closed tab's text, and back while that is found out: the text is at its name again", { during, kept });
        await forget("base15");
      }
      // (…and in a tab opened after the one it was renamed in is gone too)
      {
        const long = `base16${"x".repeat(241)}.png`;
        writeFileSync(at("base16.csv"), "base"); await left("base16.csv", "base sixteen draft");
        const X = await anotherTab(); await inProj(X, "base16.csv");
        await rename(X, row("base16.csv"), long); await X.until(`!!${row(long)}`, 10000); await sleep(1500); await X.die();
        const Y = await anotherTab(); await inProj(Y, long); await Y.press(row(long));
        const offered = await Y.until(`/can't be shown in this view/.test(${ask}) && [...document.querySelectorAll(".pane-bar button")].some((b) => b.textContent === "Download a copy")`, 8000).catch(notYet);
        const said = await Y.ev(ask), kept = await Y.ev(`Object.keys(localStorage).filter((k) => k.startsWith("sb-host-file-kept:") && k.includes("base16")).map((k) => localStorage.getItem(k)).join()`);
        await Y.die();
        ok("HF-moved-fresh-tab", offered && /sixteen draft/.test(kept), "a text its file's view can't take, in a tab opened later: offered as a download there, and stored still", { said, kept: kept.slice(0, 200) });
        await forget("base16");
      }

      // (…and what's typed in the renamed file while that text waits, the host refusing to write it: both are kept)
      {
        const to = `base18${"x".repeat(241)}.json`;
        writeFileSync(at("base18.ipynb"), book("x = 1 # original"));
        await ev(`(localStorage.setItem("sb-host-file-kept:" + ${JSON.stringify(JSON.stringify([LOC, "/proj/base18.ipynb", "left18"]))}, JSON.stringify({ text: ${JSON.stringify(book("x = 1 # eighteen draft"))}, base: null, as: "notebook", at: Date.now() - 60000 })), true)`);
        const X = await anotherTab(); await inProj(X, "base18.ipynb");
        await rename(X, row("base18.ipynb"), to); await X.until(`!!${row(to)}`, 10000); await sleep(1500);
        const kept = () => X.ev(`Object.keys(localStorage).filter((k) => k.startsWith("sb-host-file-kept:") && k.includes("base18")).map((k) => localStorage.getItem(k)).join()`);
        await X.press(row(to)); await X.until(`/original/.test(${shown})`, 15000); await X.until(`/can't be shown/.test(${ask})`, 8000).catch(notYet);
        chmodSync(at(""), 0o555);
        let saw;
        try {
          await X.press(toggle); await X.until(`!!${box}`);
          await X.ev(`(${box}.focus(), ${box}.setSelectionRange(0, 0), true)`); await X.send("Input.insertText", { text: "new edit " });
          await X.until(`/^Not saved/.test(${ask})`, 10000).catch(notYet); await sleep(800);
          const both = await kept();
          await X.send("Page.reload"); await sleep(500); await X.until(`document.readyState === "complete" && !!${row("proj/")} && ${says("connected")}`);
          await inProj(X, to); await X.press(row(to));
          const back = await X.until(`/new edit/.test(${shown})`, 10000).catch(notYet);
          saw = { back, both: [/new edit/, /eighteen draft/].map((r) => r.test(both)), after: await kept() };
        } finally { chmodSync(at(""), 0o755); }
        await X.ev(`([...document.querySelectorAll(".pane-bar button")].find((b) => b.textContent === "Try again")?.click(), true)`);
        const offered = await X.until(`/can't be shown/.test(${ask})`, 10000).catch(notYet);
        // (the bar goes as the write begins: the file has the text a moment later)
        let saved = false;
        for (const end = Date.now() + 10000; !(saved = read(to).startsWith("new edit")) && Date.now() < end; ) await sleep(100);
        await X.die();
        ok("HF-moved-both", saw.back && saw.both.every(Boolean) && /new edit/.test(saw.after) && /eighteen draft/.test(saw.after) && offered && saved, "typed in a renamed file while an older text waits beside it, the host's disk refusing it: both stored, and there after a reload", { offered, saved, ...saw, after: saw.after.match(/new edit|eighteen draft/g) });
        await forget("base18");
      }

      const rec = (P, name) => P.ev(`Object.keys(localStorage).filter((k) => k.startsWith("sb-host-file-kept:") && k.includes("${name}")).map((k) => JSON.parse(k.slice(18))[1] + "=" + JSON.parse(localStorage.getItem(k)).text).sort().join()`);
      const leftAs = (name, who, text, ago, more = {}) => ev(`(localStorage.setItem("sb-host-file-kept:" + ${JSON.stringify(JSON.stringify([LOC, `/proj/${name}`, who]))}, JSON.stringify({ text: ${JSON.stringify(text)}, base: null, at: Date.now() - ${ago}, ...${JSON.stringify(more)} })), true)`);
      const OFFERS = `/can't be shown in this view/.test(${ask})`;
      // (a text of a kind of file that a notebook isn't: the notebook stays, also as the tab that offered it is loaded again)
      {
        const nb = book("x = 1 # a real notebook");
        writeFileSync(at("base20.json"), nb); await leftAs("base20.json", "left20", "unfinished JSON", 60000);
        const X = await anotherTab(); await inProj(X, "base20.json");
        await rename(X, row("base20.json"), "base20.ipynb"); await X.until(`!!${row("base20.ipynb")}`, 10000); await sleep(500);
        const Y = await anotherTab(); await inProj(Y, "base20.ipynb"); await Y.press(row("base20.ipynb"));
        const saw = [await Y.until(OFFERS, 10000).catch(notYet)];
        // (…offered in every tab that has the file open, till it's downloaded in one)
        await X.press(row("base20.ipynb")); saw.push(await X.until(OFFERS, 10000).catch(notYet));
        await Y.send("Page.reload"); await sleep(500); await Y.until(`document.readyState === "complete" && !!${row("proj/")} && ${says("connected")}`);
        await inProj(Y, "base20.ipynb"); await Y.press(row("base20.ipynb")); saw.push(await Y.until(OFFERS, 10000).catch(notYet)); await sleep(1500);
        const file = read("base20.ipynb") === nb, kept = await rec(X, "base20");
        await Y.press(`[...document.querySelectorAll(".pane-bar button")].find((b) => b.textContent === "Download a copy")`);
        const over = await X.until(`!(${OFFERS})`, 5000).catch(notYet), rest = await rec(X, "base20");
        await X.die(); await Y.die();
        ok("HF-moved-to-notebook", saw.every(Boolean) && file && kept === "/proj/base20.ipynb=unfinished JSON", "a file's text, the file named as a notebook since: offered in each tab that has it open, also after a reload, and never written into the notebook", { saw, file, kept });
        ok("HF-moved-downloaded", over && rest === "" && Y.downloads.length === 1, "…downloaded in one: the browser has it, the other offers it no more, and it isn't stored", { over, rest, downloads: Y.downloads });
      }
      // (two texts of one file, there and back; and a chain of renames close together, each text with its own file)
      {
        writeFileSync(at("base21.csv"), "base"); await leftAs("base21.csv", "l1", "older draft", 120000); await leftAs("base21.csv", "l2", "newer draft", 60000);
        for (const n of ["slow", "cur", "next"]) writeFileSync(at(`base22${n}.csv`), "base");
        await left("base22slow.csv", "slow draft"); await left("base22next.csv", "next draft");
        const X = await anotherTab(); await inProj(X, "base21.csv"); await inProj(X, "base22next.csv");
        await rename(X, row("base21.csv"), "base21.png"); await X.until(`!!${row("base21.png")}`, 10000); const away = await rec(X, "base21");
        await rename(X, row("base21.png"), "base21.csv"); await X.until(`!!${row("base21.csv")}`, 10000); await rename(X, row("base21.csv"), "base21c.csv"); await X.until(`!!${row("base21c.csv")}`, 10000);
        await rename(X, row("base22slow.csv"), "base22slow.png"); await rename(X, row("base22cur.csv"), "base22old.csv"); await X.until(`!!${row("base22old.csv")}`, 10000);
        await rename(X, row("base22next.csv"), "base22cur.csv"); await X.until(`!!${row("base22cur.csv")}`, 10000); await sleep(500);
        const chain = await rec(X, "base22"), all = await rec(X, "base21");
        await X.press(row("base22old.csv")); await sleep(1500); const old = [await X.ev(shown), read("base22old.csv")];
        await X.press(row("base21c.csv")); const back = await X.until(`/newer draft/.test(${shown})`, 8000).catch(notYet);
        await X.until(`/^base21c/.test(${ask})`, 8000).catch(notYet); await X.ev(`([...document.querySelectorAll('.pane-bar button')].find((b) => /Keep mine/.test(b.textContent))?.click(), true)`);
        for (let i = 0; i < 80 && read("base21c.csv") !== "newer draft"; i++) await sleep(100);
        await sleep(500); const rest = await rec(X, "base21"); await X.die();
        ok("HF-moved-two", away === "/proj/base21.png=newer draft,/proj/base21.png=older draft" && all === "/proj/base21c.csv=newer draft,/proj/base21c.csv=older draft" && back && read("base21c.csv") === "newer draft" && rest === "/proj/base21c.csv=older draft", "two closed tabs' texts of a file renamed to another kind, back and on: both go along, the newer is put back, and once it's saved only the older is left", { away, all, back, rest, file: read("base21c.csv") });
        ok("HF-moved-chain", chain === "/proj/base22cur.csv=next draft,/proj/base22slow.png=slow draft" && old[1] === "base" && !/draft/.test(old[0]), "three renames close together, a name used again among them: each text is with its own file, and none is written into another", { chain, old });
        await forget("base21"); await forget("base22");
      }
      // (a file another open tab has text of, renamed just after one with a closed tab's text: this page isn't kept busy)
      {
        for (const n of ["a", "b", "c"]) writeFileSync(at(`base23${n}.csv`), `base ${n}`);
        await left("base23a.csv", "closed a draft");
        // (every name a copy could have is taken, and each message takes a while: the first move is long at work, if it asks)
        for (let i = 1; i <= 50; i++) writeFileSync(at(copyPath("base23a.png", i)), "taken");
        const O = await anotherTab(); await inProj(O, "base23b.csv"); await O.press(row("base23b.csv")); await O.until(`/base b/.test(${shown})`, 10000);
        chmodSync(at("base23b.csv"), 0o444); chmodSync(at(""), 0o555);
        const X = await anotherTab(`(() => { window.__looks = 0; const q = LockManager.prototype.query; LockManager.prototype.query = function () { window.__looks++; return q.call(this); };
          for (const C of [WebSocket, RTCDataChannel]) { const send = C.prototype.send; C.prototype.send = function (m) { setTimeout(() => { try { send.call(this, m); } catch {} }, 40); }; } })()`);
        let saw;
        try {
          if (!(await O.ev(`!!${box}`))) { await O.press(toggle); await O.until(`!!${box}`); }
          await O.ev(`(${box}.focus(), ${box}.setSelectionRange(0, 0), true)`); await O.send("Input.insertText", { text: "open b " });
          await O.until(`/^Not saved/.test(${ask})`, 10000).catch(notYet); await sleep(800);
        } finally { chmodSync(at(""), 0o755); }
        const had = await rec(O, "base23b");
        await inProj(X, "base23a.csv");
        await rename(X, row("base23a.csv"), "base23a.png"); await rename(X, row("base23b.csv"), "base23bb.csv"); await X.until(`!!${row("base23bb.csv")}`, 10000); await sleep(6000);
        const n0 = await X.ev("window.__looks"); await sleep(1000); const looks = (await X.ev("window.__looks")) - n0;
        await X.press(row("base23c.csv")); saw = await X.until(`/base c/.test(${shown})`, 5000).catch(notYet);
        await X.die(); await O.die();
        ok("HF-moved-quiet", /open b/.test(had) && looks < 20 && saw, "two files renamed one after the other, the second with an open tab's text: the page is at rest after, and opens the next file", { had, looks, saw });
        await forget("base23");
        for (const f of readdirSync(join(home, "proj"))) if (/^base2[0-3]/.test(f)) rmSync(at(f));
      }

      // (moved to this browser: code and the like is kept, and there again as its file is opened. Where an editor of the
      //  page's own opens it (a notebook, LaTeX): a copy beside the file; none can be made: kept, and offered there, till the LaTeX editor has it or it's downloaded)
      {
        const B = `globalThis[Symbol.for('sagebrush.file-locations.v1')].registered.get('browser')`;
        const inB = (P, re) => P.ev(`(async () => { const out = {}; for (const e of await ${B}.list("/")) if (${re}.test(e.path)) out[e.path] = new TextDecoder().decode((await ${B}.read(e.path)).bytes); return out; })()`);
        const move = async (P, name) => {
          const key = async (key, code, vk) => { for (const type of ["rawKeyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: vk, modifiers: 2 }); };
          await P.send("Page.bringToFront"); await P.ev(`(${row(name)}.focus(), true)`); await key("x", "KeyX", 88); await P.ev(`(${mine}.focus(), true)`); await key("v", "KeyV", 86);
          for (let i = 0; i < 100 && existsSync(at(name)); i++) await sleep(100);
        };
        const openB = async (P, name) => { for (let i = 0; i < 8; i++) { if (await P.until(`!!${row(name, "browser")}`, 3000).then(() => true, notYet)) break; await P.ev(`(/▸/.test(${mine}?.textContent ?? "") && ${mine}.click(), true)`); } await P.press(row(name, "browser")); };
        const copyOf = (name) => copyPath(`/${name}`, 1), has = async (P, name, re) => { for (let i = 0; i < 60; i++) { if (re.test((await inB(P, "/base2[4-8]/"))[copyOf(name)] ?? "")) return true; await sleep(100); } return false; };
        const X = await anotherTab();
        // (a closed tab's text of each)
        writeFileSync(at("base24.py"), "base"); await left("base24.py", "closed code draft");
        writeFileSync(at("base25.ipynb"), book("x = 1")); await leftAs("base25.ipynb", "left25", book("x = 1 # closed notebook draft"), 60000, { as: "notebook" });
        // (an open tab's, not saved: the file changed there since)
        writeFileSync(at("base26.py"), "base");
        await inProj(X, "base26.py"); await X.press(row("base26.py")); await X.until(`/base/.test(${shown})`, 10000);
        chmodSync(at("base26.py"), 0o444); chmodSync(at(""), 0o555);
        try {
          if (!(await X.ev(`!!${box}`))) { await X.press(toggle); await X.until(`!!${box}`); }
          await X.ev(`(${box}.focus(), ${box}.setSelectionRange(0, 0), true)`); await X.send("Input.insertText", { text: "open code draft " });
          await X.until(`/^Not saved/.test(${ask})`, 10000).catch(notYet);
          chmodSync(at("base26.py"), 0o644); writeFileSync(at("base26.py"), "theirs");
          await X.until(`/changed elsewhere/.test(${ask})`, 10000).catch(notYet);
        } finally { chmodSync(at(""), 0o755); }
        await inProj(X, "base24.py"); await inProj(X, "base25.ipynb");
        for (const f of ["base26.py", "base24.py", "base25.ipynb"]) await move(X, f);
        const made = await has(X, "base25.ipynb", /closed notebook draft/);
        await sleep(500);
        const kept24 = [await rec(X, "base24"), await rec(X, "base25"), await rec(X, "base26")].join(""), files = await inB(X, "/base2[4-8]/");
        const opened = [];
        for (const [f, re] of [["base24.py", /closed code draft/], ["base26.py", /open code draft base/]]) {
          await openB(X, f); opened.push(await X.until(`${re}.test(${shown})`, 10000).catch(notYet));
        }
        ok("HF-moved-own-editor", made && !/base25/.test(kept24) && /closed code draft/.test(kept24) && /open code draft base/.test(kept24) && files["/base24.py"] === "base" && files["/base26.py"] === "theirs" && opened.every(Boolean), "files moved to this browser: a closed tab's text of code and an open tab's are there again as each is opened, neither file written over before; a notebook's is a copy beside it, and kept no more", { made, opened, kept24, files, shown: (await X.ev(shown)).slice(0, 200) });
        // (no copy can be made)
        writeFileSync(at("base27.tex"), "base"); await left("base27.tex", "no copy draft");
        writeFileSync(at("base28.ipynb"), book("x = 1")); await leftAs("base28.ipynb", "left28", book("x = 1 # no copy notebook"), 60000, { as: "notebook" });
        // (…a .tex that opens read-only: its line endings mixed since)
        writeFileSync(at("base29.tex"), "base"); await left("base29.tex", "no copy mixed"); writeFileSync(at("base29.tex"), "base\r\nline\n");
        writeFileSync(at("base2a.tex"), "base"); await left("base2a.tex", "no copy full");
        for (const f of ["base27.tex", "base28.ipynb", "base29.tex", "base2a.tex"]) await inProj(X, f);
        await X.ev(`((r) => { const c = r.create.bind(r); r.create = async (p, ...a) => { if (${JSON.stringify(["base27.tex", "base28.ipynb", "base29.tex", "base2a.tex"].map(copyOf))}.includes(p)) throw new Error("no room, for the test"); return c(p, ...a); }; })(${B}), true`);
        for (const f of ["base27.tex", "base28.ipynb", "base29.tex", "base2a.tex"]) await move(X, f);
        await sleep(1500);
        const src = `(${vis("#artifacts iframe.tex-frame")}?.contentDocument?.querySelector(".tex-src")?.value ?? "")`;
        const SAVED = `(() => { const c = URL.createObjectURL; window.__saved = ""; URL.createObjectURL = (b) => { void b.text().then((t) => { window.__saved = t; }); return c.call(URL, b); }; })(), true`;
        const download = (P) => P.press(`[...document.querySelectorAll(".pane-bar button")].find((b) => b.textContent === "Download a copy")`);
        const fileB = async (P, name) => (await inB(P, "/base2/"))[`/${name}`], stays = async (P) => { await sleep(3000); return P.ev(OFFERS); };
        // (a .tex's: offered till the LaTeX editor has it, which asks)
        await openB(X, "base27.tex");
        const inTex = [await X.until(`/no copy draft/.test(${src})`, 15000).catch(notYet), await X.until(`!(${OFFERS})`, 10000).catch(notYet)], texFile = await fileB(X, "base27.tex"), texKept = await rec(X, "base27");
        ok("HF-moved-own-tex", inTex.every(Boolean) && texFile === "base" && texKept === "", "…a .tex moved there, of which no copy can be made: a closed tab's text is in the LaTeX editor, then offered beside it no more, and the file isn't written over", { inTex, texFile, texKept });
        {
          const saw = [];
          await openB(X, "base29.tex"); saw.push(await X.until(`/line/.test(${src})`, 15000).catch(notYet), await stays(X), (await rec(X, "base29")).includes("no copy mixed"));
          await openB(X, "base27.tex"); await X.until(`/no copy draft/.test(${src})`, 15000).catch(notYet);
          await openB(X, "base29.tex"); saw.push(await X.until(`/line/.test(${src})`, 15000).catch(notYet), await stays(X), (await rec(X, "base29")).includes("no copy mixed"));
          await X.ev(SAVED); await download(X);
          const got = await X.until(`window.__saved === "no copy mixed"`, 5000).catch(notYet), over = await X.until(`!(${OFFERS})`, 5000).catch(notYet), rest = await rec(X, "base29"), file = await fileB(X, "base29.tex");
          ok("HF-moved-own-mixed", saw.every(Boolean) && got && over && rest === "" && file === "base\r\nline\n", "…one that opens read-only, its line endings mixed: its text is offered as a download, also as it's opened again, till it's downloaded; the file is as it was", { saw, got, over, rest, file });
        }
        {
          // (nothing can be written in this browser, by the page or the editor's frame, while __full)
          const FULL = `((w) => { if (w.__fullSet) return; w.__fullSet = true; const no = () => { throw new DOMException("full, for the test", "QuotaExceededError"); }; for (const k of ["put", "add"]) { const f = w.IDBObjectStore.prototype[k]; w.IDBObjectStore.prototype[k] = function (...a) { return top.__full ? no() : f.apply(this, a); }; } const set = w.Storage.prototype.setItem; w.Storage.prototype.setItem = function (k, v) { return top.__full && String(k).startsWith("sb-tex-draft:") ? no() : set.call(this, k, v); }; })`;
          // (in the page, the editor's frame that is there, and one made later)
          await X.send("Page.addScriptToEvaluateOnNewDocument", { source: `${FULL}(window)` }); await X.ev(`([window, ...[...document.querySelectorAll("iframe.tex-frame")].map((x) => x.contentWindow)].forEach(${FULL}), true)`); await X.ev(`(window.__full = true)`);
          const saw = [];
          for (let i = 0; i < 2; i++) {
            if (i) { await openB(X, "base27.tex"); await sleep(1000); }
            await openB(X, "base2a.tex"); await X.until(`/base|no copy full/.test(${src})`, 15000).catch(notYet); saw.push(await stays(X), (await rec(X, "base2a")).includes("no copy full"));
          }
          const file = await fileB(X, "base2a.tex");
          await X.ev(`(window.__full = false, true)`); await openB(X, "base27.tex"); await sleep(1000); await openB(X, "base2a.tex");
          const taken = [await X.until(`/no copy full/.test(${src})`, 15000).catch(notYet), await X.until(`!(${OFFERS})`, 10000).catch(notYet)], rest = await rec(X, "base2a");
          ok("HF-moved-own-full", saw.every(Boolean) && file === "base" && taken.every(Boolean) && rest === "", "…one opened while nothing can be written here: its text stays kept and offered, also as it's opened again; once there is room the editor has it, and it's offered no more", { saw, file, taken, rest });
        }
        const saw = [], nb = "base28.ipynb", words = "no copy notebook";
        await openB(X, nb); saw.push(await X.until(OFFERS, 10000).catch(notYet), (await rec(X, "base28")).includes(words));
        const Y = await anotherTab(); await openB(Y, nb); saw.push(await Y.until(OFFERS, 10000).catch(notYet));
        await Y.send("Page.reload"); await sleep(500); await Y.until(`document.readyState === "complete" && !!${mine}`); await openB(Y, nb); saw.push(await Y.until(OFFERS, 10000).catch(notYet));
        await openB(X, nb); await X.until(OFFERS, 10000).catch(notYet);
        await Y.ev(SAVED); await download(Y);
        const got = await Y.until(`window.__saved.includes(${JSON.stringify(words)})`, 5000).catch(notYet), over = [await X.until(`!(${OFFERS})`, 5000).catch(notYet), await Y.until(`!(${OFFERS})`, 5000).catch(notYet)], rest = await rec(X, "base28");
        ok("HF-moved-own-offer", saw.every(Boolean) && got && Y.downloads.length === 1 && over.every(Boolean) && rest === "", "…of a notebook no copy can be made: kept, and offered as a download in the notebook, in each tab, also after a reload; downloaded in one, no more", { saw, got, downloads: Y.downloads, over, rest });
        await X.die(); await Y.die(); await forget("base28");
        for (const f of readdirSync(join(home, "proj"))) if (/^base2[4-9a]/.test(f)) rmSync(at(f));
      }

      const long = `base12${"x".repeat(240)}.png`, me = { send, ev, until };
      writeFileSync(at("base12.csv"), "base"); await left("base12.csv", "base twelve draft");
      await until(`!!${row("base12.csv")}`, 20000);
      await rename(me, row("base12.csv"), long);
      await until(`!!${row(long)}`, 10000); await sleep(1000);
      const kept12 = await keptHere();
      await press(row(long));
      const offers = await seen(`/aren't saved and can't be shown in this view/.test(${ask}) && [...document.querySelectorAll('.pane-bar button')].some((b) => b.textContent === "Download a copy")`, 8000), said = await ev(ask);
      await rename(me, row(long), "base12again.csv");
      await until(`!!${row("base12again.csv")}`, 10000); await sleep(500);
      await press(row("base12again.csv"));
      const back = await seen(`/base twelve draft/.test(${shown})`, 8000);
      ok("HF-moved-nocopy", !kept12.includes("/proj/base12.csv") && offers && back, "no copy can be made beside it: the text goes with the file, to download, and is there again once its name has a view for it", { kept12: kept12.slice(0, 300), offers, said, back, shown: (await ev(shown)).slice(0, 200) });
      await leaveAll();
      await ev(`(Object.keys(localStorage).filter((k) => k.startsWith("sb-host-file-kept:") && k.includes("base12")).forEach((k) => localStorage.removeItem(k)), true)`);
    }

    // (the limits are of bytes; a text too long is said while the bar asks too)
    writeFileSync(at("base8.txt"), "base");
    await leaveAll();
    T = await typedElsewhere("base8.txt", " draft", { alive: true });
    await T.ev(fill(`"界".repeat(400000)`)); await sleep(1500);
    const wide = await T.ev(bar), wideKept = await keptHere();
    ok("HF-kept-bytes", /too long to be kept/.test(wide) && !wideKept.includes("界界"), "the limit is of bytes, whatever the script", { wide, n: wideKept.length });
    await T.ev(fill(`"base draft"`)); await sleep(900);
    writeFileSync(at("base8.txt"), "theirs"); T.again();
    for (let i = 0; i < 200 && !/changed elsewhere/.test(await T.ev(bar)); i++) await sleep(100);
    await T.ev(fill(`"w".repeat(600000)`)); await sleep(1500);
    const both8 = await T.ev(bar);
    ok("HF-asked-long", /changed elsewhere/.test(both8) && /too long to be kept/.test(both8), "one too long to be kept is said also while the bar asks", both8);
    await T.die();

    // (too old: gone as the page starts)
    await ev(`(localStorage.setItem('sb-host-file-kept:["${LOC}","/proj/base9.txt","gone"]', JSON.stringify({ text: "x", base: null, at: Date.now() - 31 * 86400000 })), true)`);
    await go(`${origin}/agents/?speed=20&chat`);
    ok("HF-kept-old", !(await keptHere()).includes("base9"), "text of a month ago goes as the page starts");
    await leaveAll();
    // (as it was before this: notes.txt shown beside the chat)
    await go(`${origin}/agents/?speed=20&chat`);
    await until(`!!${row("proj/")}`, 15000);
    if (!(await seen(`!!${row("notes.txt")}`, 4000))) await press(row("proj/"));
    await until(`!!${row("notes.txt")}`, 10000);
    await press(row("notes.txt"));
    await until(`/DEF draft/.test(${shown})`, 10000);
  }

  // ---- the host started on another port and paired again from its fresh link: the open tab follows it (the file as
  //      it is now, and saved through the new link)
  await until(`/Saved/.test(${savedWord})`, 10000);
  H.stop();
  H = startHost({ ...hostOpts, port: 0 });
  writeFileSync(file, "# Notes\n\nsecond");
  const { query: q2 } = H.transport.pairing();
  await send("Page.navigate", { url: `${origin}/agents/?speed=20#${q2}` });
  await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000);
  await press(`document.querySelector('dialog[open] .sb-yes')`);
  await until(`JSON.parse(localStorage.getItem("sb-hosts-v1") ?? "[]").some((r) => r.port === ${H.transport.loopbackPort})`, 15000);
  ok("HF-repair-tab", await seen(`/second/.test(${artText})`, 20000), "paired again on another port: the open tab shows the file as it is now", await ev(artText));
  // (the folder, open before, is opened again by the page: pressed only if it isn't, for a press then would close it)
  for (let i = 0; i < 4 && !(await seen(`!!${row("notes.txt")}`, 4000)); i++) { await until(`!!${row("proj/")}`, 15000); await press(row("proj/")); }
  await press(row("notes.txt"));
  await until(`!!document.querySelector('#artifacts textarea.lf-edit') || !!${toggle}`, 5000);
  if (await ev(`!document.querySelector('#artifacts textarea.lf-edit')`)) await press(toggle);
  await until(`!!document.querySelector('#artifacts textarea.lf-edit')`, 5000);
  await ev(`(() => { const ta = document.querySelector('#artifacts textarea.lf-edit'); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); return true; })()`);
  await send("Input.insertText", { text: " third" });
  ok("HF-repair-save", await savedOnHost("# Notes\n\nsecond third", 10000), "…and an edit there is saved through the new link", { file: readFileSync(file, "utf8"), said: await ev(savedWord) });

  // ---- the new chat's first message, with the file open beside it: the chat is made on the host, the file still beside it
  await ev(`(document.querySelector("#editor textarea")?.focus(), document.querySelector("#editor .mb-block")?.click(), true)`);
  {
    const [x, y] = await ev(`(() => { const r = document.querySelector("#editor .mb-block, #editor textarea").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    await until(`!!document.querySelector("#editor textarea")`, 5000);
    await ev(`(document.querySelector("#editor textarea").focus(), true)`);
    await send("Input.insertText", { text: "about this file" });
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 });
  }
  const made = () => H.chats.list().find((c) => /about this file/.test(c.title));
  ok("HF-first-made", await (async () => { for (let i = 0; i < 100 && !made(); i++) await sleep(100); return !!made(); })() && await seen(`new URLSearchParams(location.search).get("chat") === ${JSON.stringify(made()?.id ?? "")}`, 10000), "the first message makes the chat on the host", await ev("location.href"));
  ok("HF-first-file", await seen(`/second third/.test(${artText})`, 10000), "…the file open beside it still is", await ev(artText));
  await send("Page.reload");
  await sleep(500);
  await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`);
  ok("HF-first-reload", await seen(`/second third/.test(${artText})`, 10000), "…and after a reload at once", await ev(artText));

  // ---- the file open beside this host chat renamed in the tree: its tab goes with it, what's typed is saved to it, and it
  //      opens again after a reload
  // (the tree may be read again just now: its folder is pressed only if the row stays away, for a press on an open one shuts it)
  for (let i = 0; i < 3 && !(await seen(`!!${row("notes.txt")}`, 4000)); i++) await press(row("proj/"));
  await until(`!!${row("notes.txt")}`, 10000);
  await ev(`(${row("notes.txt")}.focus(), true)`);
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "F2", code: "F2", windowsVirtualKeyCode: 113 });
  await until(`!!document.querySelector('#side-files-body input.ft-input')`, 5000);
  await sleep(80);
  await ev(`(() => { const i = document.querySelector('#side-files-body input.ft-input'); i.focus(); i.select(); return true; })()`);
  await send("Input.insertText", { text: "plan.txt" });
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" ? { text: "\r" } : {}) });
  const newFile = join(home, "proj", "plan.txt"), tabs = `[...document.querySelectorAll('#artifacts [role="tab"], #artifacts .art-tab, #artifacts .file-path')].map((t) => t.textContent).join(" | ")`;
  ok("HF-rename-tab", await seen(`!!${row("plan.txt")} && /plan\\.txt/.test(${tabs}) && !/notes\\.txt/.test(${tabs})`, 10000), "renamed in the tree: the open file's tab has its new name", await ev(tabs));
  await until(`!!document.querySelector('#artifacts textarea.lf-edit') || !!${toggle}`, 5000);
  if (await ev(`!document.querySelector('#artifacts textarea.lf-edit')`)) await press(toggle);
  await until(`!!document.querySelector('#artifacts textarea.lf-edit')`, 5000);
  await ev(`(() => { const ta = document.querySelector('#artifacts textarea.lf-edit'); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); return true; })()`);
  await send("Input.insertText", { text: " fourth" });
  const newHas = async (re, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (re.test(readFileSync(newFile, "utf8"))) return true; } catch {} await sleep(100); } return false; };
  ok("HF-rename-saved", await newHas(/second third fourth$/) && !existsSync(file), "…typed on: saved to it, and nothing made under the old name", { there: existsSync(file), said: await ev(savedWord) });
  await sleep(500);
  await send("Page.reload");
  await sleep(500);
  await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`);
  ok("HF-rename-reload", await seen(`/second third fourth/.test(${artText}) && /plan\\.txt/.test(${tabs})`, 20000), "…a reload: open still, by its new name", await ev(artText));

  // ---- this browser's own file open beside this host chat, moved as My files moves it at a sign-in, while it's typed in
  {
    const W = `window.__pageFiles.w`, read = (p) => ev(`${W}.read(${JSON.stringify(p)}).then((r) => new TextDecoder().decode(r.content), (e) => "ERR " + e.message)`), seenOne = (sel) => `[...document.querySelectorAll('#artifacts ${sel}')].find((x) => x.offsetParent)`, field = seenOne("textarea.lf-edit");
    const holds = async (p, t) => { let s = ""; for (const t0 = Date.now(); Date.now() - t0 < 6000; await sleep(100)) if ((s = await read(p)) === t) return true; return s; };
    await ev(`${W}.mkdir("/kept").then(() => ${W}.putFile("/own.txt", new TextEncoder().encode("one"))).then(() => true)`);
    if (!(await seen(`!!${row("own.txt", "browser")}`, 5000))) await press(`[...document.querySelectorAll(${JSON.stringify(ROWS)})].find((r) => r.dataset.place === "browser" && r.dataset.path === "/")`);
    await press(row("own.txt", "browser"));
    await until(`/own\\.txt/.test(${seenOne(".place-name")}?.textContent ?? "") && (!!${field} || !!${toggle})`, 10000);
    if (await ev(`!${field}`)) await press(toggle);
    await until(`!!${field}`, 5000);
    await ev(`(() => { const ta = window.own = ${field}; ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); return true; })()`);
    await send("Input.insertText", { text: " two" });
    // (a move that didn't come about: written where it is)
    await ev(`(window.back = window.__pageFiles.moving("/own.txt"), true)`);
    await send("Input.insertText", { text: " three" });
    await ev(`(window.back(null), true)`);
    const there = await holds("/own.txt", "one two three");
    ok("HF-own-stays", there === true, "this browser's file beside a host chat, about to be moved and then not: what is typed is saved where it is", there);
    await ev(`(window.back = window.__pageFiles.moving("/own.txt"), true)`);
    await send("Input.insertText", { text: " four" });
    await ev(`${W}.rename("/own.txt", "/kept/own.txt").then(() => (window.back("/kept/own.txt"), true))`);
    await send("Input.insertText", { text: " five" });
    const went = await holds("/kept/own.txt", "one two three four five"), same = await ev(`window.own.isConnected && document.activeElement === window.own`), where = await ev(`${seenOne(".place-where")}?.textContent ?? ""`);
    ok("HF-own-moved", went === true && same && /\/kept/.test(where) && /^ERR/.test(await read("/own.txt")), "…and moved: the keyboard stays in it, all that is typed is in the file where it is now, its tab says so", { went, same, where, said: await ev(`${seenOne(".saved")}?.textContent`) });
    await press(row("plan.txt"));
    await until(`/plan\\.txt/.test(${seenOne(".place-name")}?.textContent ?? "")`, 10000);
  }

  // (renamed once more, and the page loaded again at once, before its host is reached: what it shows first)
  await until(`!!${row("plan.txt")}`, 15000);
  await ev(`(${row("plan.txt")}.focus(), true)`);
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "F2", code: "F2", windowsVirtualKeyCode: 113 });
  await until(`!!document.querySelector('#side-files-body input.ft-input')`, 5000);
  await sleep(80);
  await ev(`(() => { const i = document.querySelector('#side-files-body input.ft-input'); i.focus(); i.select(); return true; })()`);
  await send("Input.insertText", { text: "last.txt" });
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" ? { text: "\r" } : {}) });
  await until(`/last\\.txt/.test(${tabs})`, 10000);
  await sleep(150);
  const keptTabs = await ev(`new Promise((done) => { const r = indexedDB.open("sagebrush-host-chats-v1"); r.onsuccess = () => { const q = r.result.transaction("chats").objectStore("chats").getAll(); q.onsuccess = () => { r.result.close(); done(q.result.filter((x) => x.chat === ${JSON.stringify(made().id)}).flatMap((x) => JSON.parse(x.json).artifacts.map((a) => a.path)).join()); }; }; })`);
  await send("Page.reload");
  await sleep(500);
  await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`);
  ok("HF-rename-at-once", /last\.txt/.test(keptTabs) && !/plan\.txt/.test(keptTabs) && await seen(`/second third fourth/.test(${artText}) && /last\\.txt/.test(${tabs})`, 20000), "renamed, and the page loaded again at once: open still, by its new name", [keptTabs, await ev(tabs)]);

  // ---- a reload: the Files list where it was scrolled to
  // (the folder, open before, is opened again by the page: pressed only if it isn't, for a press then would close it)
  if (!(await seen(`!!${row("last.txt")}`, 10000))) await press(row("proj/"));
  for (let i = 10; i < 60; i++) writeFileSync(join(home, "proj", `list${i}.txt`), "x");
  await until(`!!${row("list59.txt")}`, 15000);
  const scroller = `document.querySelector("#side-files-body .ft-scroll")`;
  /** the row at the list's top, and where it is */
  const atTop = () => ev(`(() => { const y = ${scroller}.getBoundingClientRect().top, r = [...document.querySelectorAll(${JSON.stringify(ROWS)})].find((r) => r.getBoundingClientRect().bottom > y); return r && [r.dataset.path, Math.round(r.getBoundingClientRect().top - y)]; })()`);
  await ev(`(${scroller}.scrollTop = ${row("list30.txt")}.getBoundingClientRect().top - ${scroller}.getBoundingClientRect().top + ${scroller}.scrollTop + 7, true)`);
  await sleep(200);
  const top0 = await atTop();
  await send("Page.reload");
  await sleep(500);
  await seen(`!!${row("list59.txt")}`, 20000);
  let top1 = null;
  for (let i = 0; i < 40 && JSON.stringify(top1) !== JSON.stringify(top0); i++) { await sleep(100); top1 = await atTop(); }
  await sleep(1500);
  ok("HF-reload-scroll", top0?.[0] === "/proj/list30.txt" && JSON.stringify(await atTop()) === JSON.stringify(top0), "…and the Files list is scrolled to where it was", { top0, now: await atTop() });
  for (let i = 10; i < 60; i++) rmSync(join(home, "proj", `list${i}.txt`));
  await until(`!${row("list59.txt")}`, 15000);

  // ---- the host's Trash: an item restored from the tree (its Restore button, by the mouse or the keyboard), beside a newer
  //      file of the same name
  const onHost = new Place({ home, dir: hostOpts.dir });
  for (const n of ["old.txt", "old2.txt"]) { writeFileSync(join(home, "proj", n), "older"); await onHost.trash(join(home, "proj", n)); writeFileSync(join(home, "proj", n), "newer"); }
  await press(`[...document.querySelectorAll("#side-files-body .ft-trashrow")].find((r) => r.dataset.place === ${JSON.stringify(LOC)})`);
  const back = (n) => `[...document.querySelectorAll(".ft-trash .ft-trash-item")].find((r) => r.querySelector(".ft-trash-name")?.textContent === ${JSON.stringify(n)})?.querySelector("button.primary")`;
  await until(`!!${back("old.txt")} && !!${back("old2.txt")}`, 10000);
  const wasIn = await ev(`[...document.querySelectorAll(".ft-trash .ft-trash-item")].find((r) => r.querySelector(".ft-trash-name")?.textContent === "old.txt")?.querySelector(".ft-trash-from")?.textContent`);
  ok("HF-trash-from", wasIn === "/proj", "a Trash item says the folder it was in", wasIn);
  await press(back("old.txt"));
  const restoredAs = async (n, want) => { const t = Date.now(); while (Date.now() - t < 10000) { try { if (readFileSync(join(home, "proj", n), "utf8") === want) return true; } catch {} await sleep(100); } return false; };
  ok("HF-restore", await restoredAs("old (restored).txt", "older") && readFileSync(join(home, "proj", "old.txt"), "utf8") === "newer", "a Trash item's Restore: back beside the newer file of its name, as \"old (restored).txt\"");
  await ev(`(${back("old2.txt")}.focus(), true)`);
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" ? { text: "\r" } : {}) });
  ok("HF-restore-key", await restoredAs("old2 (restored).txt", "older") && readFileSync(join(home, "proj", "old2.txt"), "utf8") === "newer", "…Enter on another's Restore does too");

  // ---- the classic UI, with the host still paired: no host node; the next UI without the preview switch: the node
  await go(`${origin}/agents/?speed=20&ui=classic`);
  await sleep(1500);
  const stillPaired = `JSON.parse(localStorage.getItem("sb-hosts-v1") ?? "[]").some((r) => r.id === ${JSON.stringify(H.transport.keys.id)})`;
  ok("HF-classic", (await ev(stillPaired)) && (await ev(`[...document.querySelectorAll('#side-files-body *')].filter((x) => /^machine:/.test(x.dataset.place ?? x.dataset.location ?? "")).length`)) === 0, "the classic UI, with a host paired: no host node in its Files");
  await ev(`(localStorage.setItem("sb-ui", "next"), localStorage.removeItem("sb-hosts-preview"), true)`);
  await go(`${origin}/agents/?speed=20`);
  ok("HF-no-switch", (await ev(stillPaired)) && await seen(`!!${row("proj/")}`, 15000), "the next UI without the hosts preview, with a host paired: its node is there (a paired host is shown; the switch only offers the way to add a first one)");

  // ---- on a page just loaded: a new file named from a folder's menu, the caret in its field at once
  await ev(`(() => { const x = ${row("proj/")}, b = x.getBoundingClientRect(); x.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: b.left + 20, clientY: b.top + 5 })); return true; })()`);
  await until(`!!document.querySelector(".ft-menu")`, 5000);
  await press(`[...document.querySelectorAll(".ft-menu button")].find((b) => /^New file/.test(b.textContent))`);
  await until(`!!document.querySelector("#side-files-body input.ft-input")`, 5000);
  await sleep(300);
  const inName = await ev(`document.activeElement === document.querySelector("#side-files-body input.ft-input") || document.activeElement?.outerHTML.slice(0, 80)`);
  await send("Input.insertText", { text: "typed" });
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" ? { text: "\r" } : {}) });
  const madeThere = () => readdirSync(join(home, "proj")).filter((n) => /^typed/.test(n));
  for (let i = 0; i < 50 && !madeThere().length; i++) await sleep(100);
  ok("HF-name-caret", inName === true && madeThere().length === 1, "a new file from a folder's menu: what's typed is its name", { inName, made: madeThere() });

  // ---- …and a new notebook there: what's typed from its name's Enter on is in its first cell, with the cursor
  {
    await ev(`(() => { const x = ${row("proj/")}, b = x.getBoundingClientRect(); x.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: b.left + 20, clientY: b.top + 5 })); return true; })()`);
    await until(`!!document.querySelector(".ft-menu")`, 5000);
    await press(`[...document.querySelectorAll(".ft-menu button")].find((b) => /^New notebook/.test(b.textContent))`);
    await until(`!!document.querySelector("#side-files-body input.ft-input")`, 5000);
    await sleep(100);
    await send("Input.insertText", { text: "words" });
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" ? { text: "\r" } : {}) });
    for (const c of "a = 12345") { void send("Input.dispatchKeyEvent", { type: "char", text: c, unmodifiedText: c }); await sleep(15); }
    const first = `document.querySelector("#artifacts .pane-host:not([hidden]) .nb-root .cell .ed textarea")`;
    const there = await seen(`${first}?.value === "a = 12345" && document.activeElement === ${first}`, 15000);
    const path = join(home, "proj", "words.ipynb"), inFile = () => { try { return /a = 12345/.test(readFileSync(path, "utf8")); } catch { return false; } };
    for (let i = 0; i < 100 && !inFile(); i++) await sleep(100);
    ok("HF-notebook-words", there && inFile(), "a new notebook named there: what's typed next is in its first cell, with the cursor, and in the file", { there, file: inFile(), cell: await ev(`${first}?.value`), at: await ev(`document.activeElement?.outerHTML.slice(0, 80)`) });
  }

  // ---- …and one closed while its file is still being read, on a slow line and with no copy
  //      of it in this browser: what's typed is offered, never only in a field nobody sees
  {
    await ev(`(() => { const s = WebSocket.prototype.send; window.__slow = 4000; WebSocket.prototype.send = function (d) { if (!window.__slow) return s.call(this, d); setTimeout(() => s.call(this, d), window.__slow); }; const t = IDBDatabase.prototype.transaction; IDBDatabase.prototype.transaction = function (...a) { if (window.__slow && this.name === "sagebrush-place-files-v1") throw new Error("no copies now"); return t.apply(this, a); }; return true; })()`);
    await ev(`(() => { const x = ${row("proj/")}, b = x.getBoundingClientRect(); x.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: b.left + 20, clientY: b.top + 5 })); return true; })()`);
    await until(`!!document.querySelector(".ft-menu")`, 5000);
    await press(`[...document.querySelectorAll(".ft-menu button")].find((b) => /^New notebook/.test(b.textContent))`);
    await until(`!!document.querySelector("#side-files-body input.ft-input")`, 5000);
    await sleep(100);
    await send("Input.insertText", { text: "shut" });
    for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" ? { text: "\r" } : {}) });
    await send("Input.insertText", { text: "b = 67890" });
    const tab = `[...document.querySelectorAll("#artifacts [data-tab]")].find((b) => /shut\\.ipynb$/.test(b.dataset.tab))`, field = `document.querySelector("textarea.vh")`;
    const opened = await seen(`!!${tab}`, 30000); await sleep(500); // (as soon as a person might)
    const waits = await ev(`${field}?.value === "b = 67890"`);
    await ev(`(${tab}?.dispatchEvent(new MouseEvent("auxclick", { button: 1, bubbles: true })), true)`);
    const shut = await seen(`!${tab}`, 12000), offered = await seen(`[...document.querySelectorAll("button")].some((b) => b.textContent === "Copy it" && b.checkVisibility()) && /What you typed isn't in a notebook: b = 67890/.test(document.body.innerText) && !${field}`, 5000);
    const path = join(home, "proj", "shut.ipynb"), inFile = existsSync(path) && /b = 67890/.test(readFileSync(path, "utf8"));
    ok("HF-notebook-shut", opened && waits && shut && (offered || inFile), "a new notebook there closed before its file is read: what was typed is offered, to copy, or in the file", { opened, waits, shut, offered, inFile, left: await ev(`${field}?.value`) });
    // (the offer stays until it's answered, and the page asks before it's left with one: answered here)
    await ev(`(window.__slow = 0, document.querySelector("#kept-said .toast-x")?.click(), true)`);
  }

  // ---- the way in, seen where a host's files are: inside the sidebar's box, over nothing else
  const plus = await ev(`(() => { const b = document.getElementById("sb-hosts-btn"), r = b?.getBoundingClientRect(), s = document.querySelector("nav.side").getBoundingClientRect(); return b && { text: b.textContent, w: r.width, inside: r.left >= s.left && r.right <= s.right, top: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === b }; })()`);
  ok("HF-entry", plus?.text === "Connect a computer" && plus.w > 20 && plus.inside && plus.top, "Connect a computer beside the Files heading: seen, in the sidebar, clickable", plus);

  // ---- forgotten: the host's node goes, and its connection isn't opened again (nor is text of its files kept for later)
  await ev(`(localStorage.setItem('sb-host-file-kept:["${LOC}","/proj/notes.txt","gone"]', JSON.stringify({ text: "left behind", base: null, at: Date.now() })), true)`);
  await press(`document.getElementById("sb-hosts-btn")`);
  await until(`!!document.querySelector('.sb-hosts-list .sb-forget')`, 5000);
  await press(`document.querySelector('.sb-hosts-list .sb-forget')`);
  ok("HF-forgotten", await seen(`!${place} && !/lab box/.test(document.querySelector('#side-files-body')?.textContent ?? "")`, 10000), "Forget: the host's node leaves the Files tree");
  ok("HF-forgotten-kept", !(await ev(`Object.keys(localStorage).some((k) => k.startsWith("sb-host-file-kept:"))`)), "…and the unsaved text kept of its files goes from this browser's storage");
  await ev(`(document.querySelector("dialog[open]")?.close(), true)`);

  // ---- signed out while a tab shows text typed on a host, its file in this browser since: gone from that tab too, and
  //      not there after the tab is loaded again
  // (forgotten, this browser's key is no device of that host any more: a new one)
  await ev(`new Promise((r) => { const d = indexedDB.deleteDatabase("sagebrush-host-device-v1"); d.onsuccess = d.onerror = d.onblocked = () => r(true); })`);
  await send("Page.navigate", { url: "about:blank" });
  await send("Page.navigate", { url: `${origin}/agents/?speed=20#${H.transport.pairing().query}` });
  await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000);
  await press(`document.querySelector('dialog[open] .sb-yes')`);
  if (!(await seen(`!!${place} && ${says("connected")}`, 15000))) throw new Error("paired again, not shown: " + (await ev(`[...document.querySelectorAll("dialog[open]")].map((d) => [d.querySelector(".sb-hosts-msg")?.textContent, d.innerText.slice(-60)]).join(" | ")`)));
  if (!(await seen(`!!${row("proj/")}`, 4000))) { await press(place); await until(`!!${row("proj/")}`, 15000); }
  const out = await signedOut();
  ok("HF-moved-signed-out", /base closed draft/.test(out.was[0]) && /base closed draft/.test(out.was[2]) && [out.then, out.after].every(([text, bar, own]) => /base newer|^base$/.test(text) && !bar && !own) && !out.kept, "signed out: a tab that shows text typed on a host in a file of this browser shows the file as it is, also loaded again, with nothing kept", out);
  ok("HF-moved-own", out.own, "…and words typed in such a file after the host's text was given up are this browser's own: still there", out.sixth);
  ok("HF-moved-waiting-out", out.third[0] && /waiting notebook/.test(out.third[1]) && out.third[2] === "|" && !out.third[3], "…and one waiting under a name whose view can't show it, renamed since: gone from its tab and from what that keeps", out.third);
  ok("HF-moved-local", /local edit/.test(out.local[0]) && /local edit/.test(out.local[1]) && !out.local[2], "…and what was typed in this browser's file beside one, and couldn't be saved, stays", out.local);
  ok("HF-no-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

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
  try { execFileSync("chmod", ["-R", "u+rwx", home]); } catch {}
  if (process.env.KEEP !== "1") rmSync(home, { recursive: true, force: true });
}
process.exit(code);
