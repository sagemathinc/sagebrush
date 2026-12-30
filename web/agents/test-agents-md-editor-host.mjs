// ci: web-runner-sync.1 order=57 runner=bun chrome
// Pictures in the message box's Markdown editor (?editor=new), in a chat on a person's own computer: against the
// assembled host (host/src/main.ts) with stand-ins for its agents, in headless Chromium. One pasted before the chat is
// made there, and one more of the same name, are shown in the box, saved whole in the host's Attachments folder, named by
// the path the agent finds them at, shown in the message sent, and read from the host again after a reload; two sent into
// one running answer are both shown, and more than the page holds don't keep it reading; the site is never asked for one.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-md-editor-host.mjs
import "../own-home.mjs";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/src/main.ts";
import { VerbTable } from "../../host/src/verbs.ts";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 400) : ""}`);
};

/** A picture of w × h pixels, as a PNG file's bytes. */
const png = (w, h) => {
  const crc = (u) => { let c = ~0; for (const b of u) { c ^= b; for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0; };
  const part = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), n = Buffer.alloc(4), c = Buffer.alloc(4); n.writeUInt32BE(d.length); c.writeUInt32BE(crc(b)); return Buffer.concat([n, b, c]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const row = Buffer.alloc(1 + w * 3, 0x60); row[0] = 0;
  return [...Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), part("IHDR", head), part("IDAT", deflateSync(Buffer.concat(Array(h).fill(row)))), part("IEND", Buffer.alloc(0))])];
};

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-mdhost-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

// (the host: its home a temp folder with a project in it, removed at the end unless KEEP=1; its own folder inside that
//  home)
const home = mkdtempSync(join(tmpdir(), "sb-agents-mdhosthome-"));
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };
// (what the test does before one of the page's calls is answered)
const before = {}, call0 = VerbTable.prototype.call;
VerbTable.prototype.call = async function (name, raw, ctx) { await before[name]?.(raw); return call0.call(this, name, raw, ctx); };
const H = startHost({ ...hostOpts, port: 0 });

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
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    else if (m.method === "Page.javascriptDialogOpening") cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  const seen = async (expr, ms = 10000) => { try { await until(expr, ms); return true; } catch { return false; } };
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  const go = async (url) => {
    await send("Page.navigate", { url });
    await sleep(300);
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`);
    await sleep(300);
  };

  const text = (q) => `(document.querySelector(${JSON.stringify(q)})?.innerText ?? "")`;
  const log = text("#log");
  const click = (q) => ev(`(document.querySelector(${JSON.stringify(q)})?.click(), true)`);
  const enter = async () => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 }); };
  const turns = (k) => `document.querySelectorAll("#log .turn").length === ${k} && !/Working|Thinking…/.test(${log})`;

  const pics = (q) => `[...document.querySelectorAll(${JSON.stringify(q)})].map((i) => i.naturalWidth)`;
  const paste = (bytes, name) => ev(`(() => { const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array(${JSON.stringify(bytes)})], ${JSON.stringify(name)}, { type: "image/png" })); document.querySelector("#editor .me-c").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); return true; })()`);
  const drafts = `Object.entries(localStorage).filter(([k]) => /draft/.test(k)).map(([, v]) => v).join("\\n")`;
  const wake = async () => { await ev(`(() => { const e = document.querySelector("#editor textarea, #editor .mb-block"); for (const t of ["pointerdown", "pointerup"]) e?.dispatchEvent(new PointerEvent(t, { bubbles: true })); return true; })()`); await until(`!!document.querySelector("#editor .me-c")`, 8000); await ev(`(document.querySelector("#editor .me-c").focus(), true)`); };
  const asked = `performance.getEntriesByType("resource").filter((r) => /Attachments|shot/.test(r.name)).map((r) => r.name)`;

  await go(`${origin}/agents/?speed=20&setup=1`);
  await ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), true)`);
  await go(`${origin}/agents/?speed=20&editor=new#${H.transport.pairing().query}`);
  await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000);
  await click("dialog[open] .sb-yes");
  await until(`/on lab box/.test(${text("#who")}) && !!document.querySelector("#threads .thost .conn.on")`, 15000);

  // ---- before the chat is made there: a picture pasted into its first message, and another of the same name
  await wake();
  await send("Input.insertText", { text: "look: " });
  const one = png(300, 200), two = png(120, 80), dir = join(realpathSync(home), "Attachments"), at = (n) => join(dir, n);
  await paste(one, "shot.png");
  ok("MH-shown", await seen(`${pics("#editor .me-im img")}.join() === "300"`), "a picture pasted: shown in the box", await ev(`document.querySelector("#editor").innerHTML.slice(0, 500)`));
  const same = (n, b) => existsSync(at(n)) && Buffer.compare(readFileSync(at(n)), Buffer.from(b)) === 0;
  ok("MH-saved", same("shot.png", one), "…saved whole on the computer");
  await paste(two, "shot.png");
  ok("MH-second", (await seen(`${pics("#editor .me-im img")}.join() === "300,120"`)) && same("shot (2).png", two) && same("shot.png", one), "another of the same name: beside it, the first as it was", await ev(pics("#editor .me-im img")));
  await sleep(500);
  const d = await ev(drafts);
  ok("MH-path", d.includes(`![shot.png](${at("shot.png")})`) && d.includes(`](<${at("shot (2).png")}>)`), "…each named by the path the agent finds it at", d);

  // ---- sent
  await enter();
  const inLog = pics("#log .user .bubble img");
  ok("MH-sent", await seen(`${inLog}.join() === "300,120"`), "sent: the message shows both", await ev(`document.querySelector("#log").innerHTML.slice(0, 700)`));
  // (the stand-in agent answers with what it was given; read from the chat as the computer keeps it)
  const replied = () => readdirSync(join(home, ".sagebrush-host"), { recursive: true }).filter((f) => /chats?\/.*\.json/.test(f)).some((f) => { const x = readFileSync(join(home, ".sagebrush-host", f), "utf8"), r = x.indexOf("stub reply to: look: "); return r >= 0 && x.slice(r, r + 600).includes(at("shot.png")) && x.slice(r, r + 600).includes(at("shot (2).png")); });
  ok("MH-agent", (await seen(turns(1), 20000)) && replied(), "the agent there gets the message with their paths", readdirSync(join(home, ".sagebrush-host"), { recursive: true }));
  ok("MH-theirs", !(await ev(`!!document.querySelector("#log .turn img")`)) && /stub reply/.test(await ev(log)), "an agent's answer that names a picture shows none", await ev(`document.querySelector("#log .turn")?.innerHTML.slice(0, 400)`));
  ok("MH-box", await seen(`!!document.querySelector("#editor .me-c.me-empty")`), "the box is empty again", await ev(`document.querySelector("#editor").innerHTML.slice(0, 390)`));

  // ---- after a reload: a picture in the next message's draft, and those in the message, from the computer
  await wake();
  await paste(png(64, 48), "third.png");
  await until(`${pics("#editor .me-im img")}.join() === "64"`);
  await sleep(500);
  await send("Page.reload"); await sleep(400);
  await until(`document.readyState === "complete" && !!document.querySelector("#editor .mb")`);
  ok("MH-again", await seen(`${inLog}.join() === "300,120"`, 20000), "after a reload: the message's pictures", await ev(inLog));
  await wake();
  ok("MH-draft", await seen(`${pics("#editor .me-im img")}.join() === "64"`, 20000), "…and the draft's", await ev(pics("#editor .me-im img")));
  // (a name with signs that Markdown would write otherwise: saved under one that needs none of it)
  await paste(png(70, 40), "a&b \"<c>.png");
const both = await seen(`${pics("#editor .me-im img")}.join() === "64,70"`); await sleep(500);
  const kept = readdirSync(dir).filter((f) => f.startsWith("a_b") && Buffer.compare(readFileSync(at(f)), Buffer.from(png(70, 40))) === 0), said = await ev(drafts);
  ok("MH-name", both && kept.length === 1 && !/[&<>"\\]/.test(kept[0]) && said.includes(at(kept[0])), "a picture whose name has &, \" and <>: its path in the text is its path on the computer", [both, kept, said]);
  // (a name with no ending: it gets one, by which the box and the message show it)
  await paste(png(71, 40), "pasted image");
  ok("MH-ending", (await seen(`${pics("#editor .me-im img")}.join() === "64,70,71"`, 5000)) && existsSync(at("pasted image.png")), "a picture whose name has no ending: saved as a .png, and shown", await ev(drafts));
  // ---- a code block's own "Make it a file": where the chat takes any file, also as another's text comes into the box
  {
    const click1 = (id) => ev(`(document.querySelector('#threads .thread[data-thread="${id}"]').click(), true)`), file = `[...document.querySelectorAll("#editor .me-ch button")].map((b) => b.textContent).includes("Make it a file")`;
    const there = await ev(`document.querySelector("#threads .thread.on").dataset.thread`);
    await send("Input.insertText", { text: "\n" });
    await ev(`(() => { const dt = new DataTransfer(); dt.setData("text/plain", "\\n\\n\`\`\`\\nx = 1\\n\`\`\`\\n"); document.querySelector("#editor .me-c").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); return true; })()`);
    const a = await seen(file, 3000);
    await click('#threads .thost[data-key="browser"] .tnew-host'); await sleep(400);
    const own = await ev(`document.querySelector("#threads .thread.on").dataset.thread`);
    await ev(`(() => { document.querySelector("#editor .me-c").focus(); const dt = new DataTransfer(); dt.setData("text/plain", "words\\n\\n\`\`\`\\ny = 2\\n\`\`\`\\n"); document.querySelector("#editor .me-c").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); return true; })()`);
    await until(`!!document.querySelector("#editor .me-cb")`, 3000); await sleep(600);
    const b = await ev(file);
    await click1(there); const c = await seen(file, 5000);
    await click1(own); await sleep(400); const d = await ev(file);
    ok("MH-file", there !== own && a && !b && c && !d, "\"Make it a file\" on a code block: in the computer's chat, not in this browser's, as one goes from one to the other", [there, own, a, b, c, d]);
  }
  // ---- a new chat there, given its name while two pictures for the next message are on their way
  {
    await click('#threads .thost[data-key^="host:"] .tnew-host'); await until(`/^host-/.test(document.querySelector("#threads .thread.on")?.dataset.thread ?? "")`, 5000); await sleep(300);
    let made; const hold = new Promise((r) => (made = r));
    before["chat.create"] = () => hold;
    await wake().catch(() => {});
    await ev(`(document.querySelector("#editor .me-c").focus(), true)`);
    await send("Input.insertText", { text: "the first" }); await enter(); await sleep(400);
    await ev(`(() => { const real = Blob.prototype.arrayBuffer; window.realBuf = real; Blob.prototype.arrayBuffer = async function () { await new Promise((r) => setTimeout(r, 700)); return real.call(this); }; return true; })()`);
    const l = [[png(81, 40), "next1.png"], [png(82, 40), "next2.png"]];
    await ev(`(() => { const dt = new DataTransfer(); for (const [b, n] of ${JSON.stringify(l)}) dt.items.add(new File([new Uint8Array(b)], n, { type: "image/png" })); document.querySelector("#editor .me-c").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); return true; })()`);
    await sleep(200); made(); delete before["chat.create"];
    const both = await seen(`${pics("#editor .me-im img")}.join() === "81,82"`), id = await ev(`document.querySelector("#threads .thread.on").dataset.thread`);
    await ev(`(Blob.prototype.arrayBuffer = window.realBuf, true)`); await sleep(500);
    const d = await ev(drafts);
    ok("MH-named", !id.startsWith("host-") && both && same("next1.png", l[0][0]) && same("next2.png", l[1][0]) && d.includes(at("next1.png")) && d.includes(at("next2.png")), "pasted while the chat was being made there: both saved on that computer, both in its box", { id, both, d, files: readdirSync(dir) });
  }
  // ---- two sent from another device into one running answer, the second right after the first is seen
  {
    const id = H.chats.create("codex", "Two pictures").id, shown = pics("#log .inline-steer img"), l = [[81, 41], [83, 43]].map(([w, h], i) => (writeFileSync(at(`steer${i}.png`), Buffer.from(png(w, h))), `![](${at(`steer${i}.png`)})`));
    await until(`!!document.querySelector('#threads .thread[data-thread="${id}"]')`); await ev(`(document.querySelector('#threads .thread[data-thread="${id}"]').click(), true)`);
    H.chats.send(id, { id: "two-0", text: "slower, please" }); await until(`/slower, please/.test(${log})`); await sleep(500);
    H.chats.send(id, { id: "two-1", text: `first ${l[0]}`, steer: true });
    const first = await seen(`${shown}.join() === "81"`); await sleep(200);
    H.chats.send(id, { id: "two-2", text: `then ${l[1]}`, steer: true });
    ok("MH-two", first && (await seen(`${shown}.join() === "81,83"`, 3000)), "two pictures sent into one running answer, the second right after the first is seen: both are shown", [first, await ev(shown), await ev(`document.querySelector("#log").innerHTML.slice(-900)`)]);
  }
  ok("MH-site", (await ev(asked)).length === 0, "the site was never asked for one", await ev(asked));
  ok("MH-clean", exceptions.length === 0, "no error in the page", exceptions);
  // ---- more in one message than the page holds at a time (60): each read, and then no more of them (last: a page that went
  //  on reading would answer nothing more)
  {
    const id = H.chats.create("codex", "Many pictures").id;
    for (let i = 0; i < 70; i++) writeFileSync(at(`many-${i}.png`), Buffer.from(png(40, 30)));
    let reads = 0; before["fs.read"] = async (raw) => { if (/many-/.test(JSON.stringify(raw))) reads++; };
    await until(`!!document.querySelector('#threads .thread[data-thread="${id}"]')`); await ev(`(document.querySelector('#threads .thread[data-thread="${id}"]').click(), true)`);
    H.chats.send(id, { id: "many-1", text: Array.from({ length: 70 }, (_, i) => `![](${at(`many-${i}.png`)})`).join("\n") });
    for (let t = 0; reads < 70 && t < 150; t++) await sleep(100);
    await sleep(4000); const first = reads; await sleep(3000);
    const shown = await Promise.race([ev(pics("#log .user .bubble img")), sleep(8000).then(() => null)]);
    ok("MH-many", first >= 70 && reads === first && shown?.length >= 60, "70 pictures in one message, of which the page holds 60: each is read, and it doesn't go on reading: the page still answers", [first, reads, shown?.length ?? "no answer"]);
  }
  console.log(fails ? `${fails} of ${checks} FAILED` : `agents-md-editor-host: all ${checks} passed`);
  code = fails ? 1 : 0;
} finally {
  try { H.stop(); } catch {}
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true });
  if (process.env.KEEP !== "1") rmSync(home, { recursive: true, force: true });
}
process.exit(code);
