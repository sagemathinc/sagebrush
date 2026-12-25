// ci: web-hosts.1 order=55 runner=bun chrome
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
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/src/main.ts";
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
let H = startHost({ ...hostOpts, port: 0 });
const LOC = `machine:${H.transport.keys.id}`;

let code = 1;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => (cdp.onopen = r));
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
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  const seen = async (expr, ms = 10000) => { try { await until(expr, ms); return true; } catch { return false; } };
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
  const says = (word) => `/${word}/.test(${place}?.textContent ?? "")`;
  const names = (loc = LOC) => ev(`[...document.querySelectorAll(${JSON.stringify(ROWS)})].filter((r) => r.dataset.place === ${JSON.stringify(loc)}).map((r) => r.dataset.path.split("/").pop())`);
  const press = (sel) => ev(`(${sel}.click(), true)`);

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
  exceptions = [];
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

  // ---- the way in, seen where a host's files are: inside the sidebar's box, over nothing else
  const plus = await ev(`(() => { const b = document.getElementById("sb-hosts-btn"), r = b?.getBoundingClientRect(), s = document.querySelector("nav.side").getBoundingClientRect(); return b && { text: b.textContent, w: r.width, inside: r.left >= s.left && r.right <= s.right, top: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === b }; })()`);
  ok("HF-entry", plus?.text === "+ Host" && plus.w > 20 && plus.inside && plus.top, "+ Host beside the Files heading: seen, in the sidebar, clickable", plus);

  // ---- forgotten: the host's node goes, and its connection isn't opened again
  await press(`document.getElementById("sb-hosts-btn")`);
  await until(`!!document.querySelector('.sb-hosts-list .sb-forget')`, 5000);
  await press(`document.querySelector('.sb-hosts-list .sb-forget')`);
  ok("HF-forgotten", await seen(`!${place} && !/lab box/.test(document.querySelector('#side-files-body')?.textContent ?? "")`, 10000), "Forget: the host's node leaves the Files tree");
  await ev(`(document.querySelector("dialog[open]")?.close(), true)`);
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
