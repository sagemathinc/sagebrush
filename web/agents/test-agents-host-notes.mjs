// ci: web-runner-sync.1 order=63 runner=bun chrome
// What goes into the messages to a computer's agents by itself, in headless Chromium against the assembled host: the switch
// for notes and the folder of shared pages in the computer's own window (page/host-notes.ts), and the line under a message
// that says what was sent with it (page/given-notes.ts).
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-notes.mjs
//   SHOTS=<a folder that is there>: pictures of it, wide and on a phone
import { spawn } from "node:child_process";
import { chmodSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startHost } from "../../host/test/host-yes.mjs";
import { VerbTable } from "../../host/src/verbs.ts";
import { check, tempHome } from "../../host/test/kit.mjs";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const here = dirname(fileURLToPath(import.meta.url)), { ok, done } = check("agents-host-notes"), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let server;
const site = `http://127.0.0.1:${await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port}`;
const home = realpathSync(tempHome("sb-agents-hostnotes-")), STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname, pages = join(home, "pages"), wide = join(home, "wide");
process.env.STUB_LOG = join(home, "stub.log");
const put = (dir, f, t) => { mkdirSync(dir, { recursive: true }); chmodSync(dir, 0o755); writeFileSync(join(dir, f), t); chmodSync(join(dir, f), 0o644); };
put(pages, "index.md", "# What is where\n- walrus-engine.md: the engine\n<img src=x onerror=\"window.bad = 1\">\n");
put(pages, "walrus-engine.md", "# The walrus engine\n\n**At a glance.** It starts cold.\n");
put(wide, "index.md", "x\n"); chmodSync(wide, 0o777);
// (`at`: a call of the page's answered as the test says)
const at = {}, call0 = VerbTable.prototype.call;
VerbTable.prototype.call = async function (name, raw, ctx) { return (await at[name]?.(raw)) ?? call0.call(this, name, raw, ctx); };
const H = startHost({ dir: join(home, ".sagebrush-host"), name: "lite", home, work: join(home, "work"), port: 0, origins: [site], site, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} });
const B = await browser({ args: ["--window-size=1280,900"] });
try {
  const P = await B.tab(), seen = async (expr, ms = 8000) => { try { await P.until(expr, ms); return true; } catch { return false; } };
  const D = `document.querySelector("dialog.host-page-dlg[open]")`, N = `${D}.querySelector(".hp-notes")`, tick = `${N}.querySelector("input[type=checkbox]")`, path = `${N}.querySelector("input[type=text]")`;
  const text = () => P.ev(`${N}.innerText`), says = (re, ms) => seen(`${re}.test(${N}.innerText)`, ms), press = (words) => P.ev(`([...${N}.querySelectorAll("button")].find((b) => b.textContent === ${JSON.stringify(words)} && b.checkVisibility()).click(), true)`);
  const type = (s) => P.ev(`(${path}.focus(), ${path}.value = ${JSON.stringify(s)}, true)`), open = async () => { await P.ev(`(document.querySelector("#threads .thost .thost-name").click(), true)`); await P.until(`!!${D}`); await P.ev(`(${D}.querySelector(".hp-details").open = true)`); };
  const shot = async (f) => { if (!process.env.SHOTS) return; await sleep(150); writeFileSync(join(process.env.SHOTS, `${f}.png`), Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  await P.navigate(`${site}/agents/?speed=20&setup=1`);
  await P.ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
  await P.navigate(`${site}/agents/?speed=20&n=1#${H.transport.pairing().query}`);
  await P.until(`!!document.querySelector("dialog[open] .sb-yes")`); await P.ev(`(document.querySelector("dialog[open] .sb-yes").click(), true)`);
  await P.until(`!!document.querySelector("#threads .thost .conn.on")`, 15_000);

  // ================= the computer's window
  await open();
  ok(await seen(`${tick}.checked && !${tick}.disabled && !${path}.disabled`) && /None\. Name a folder/.test(await text()), "HN-first: notes go with messages, and no folder is used", await text());
  await type("~/wide"); await press("Look at it…");
  ok(await says("/can't be used: .*other accounts on this computer can write in it/") && await P.ev(`${N}.querySelector(".hp-notes-look").hidden && document.activeElement === ${path} && ${path}.value === "~/wide"`), "HN-refused: a folder others can write in: why, and its path stays in the box", await text());
  await type("~/pages"); await press("Look at it…");
  ok(await says("/Every agent on lite with a shell can write into this folder/") && (await text()).includes(pages) && /1 page with an/.test(await text()) && /> - walrus-engine\.md: the engine/.test(await text()), "HN-look: its real path, what an agent would be given, and who can read and change it", await text());
  ok(!(await P.ev(`!!${N}.querySelector("img") || !!window.bad`)), "HN-plain: a page's words are plain text");
  await shot("look");
  await P.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await sleep(200);
  ok(await P.ev(`(() => { const d = ${D}, r = [...${N}.querySelectorAll("button, input, pre")].filter((b) => b.checkVisibility()).map((b) => b.getBoundingClientRect()); return d.scrollWidth <= d.clientWidth && r.length > 3 && r.every((x) => x.right <= innerWidth && x.width > 0); })()`), "HN-phone: on a phone nothing is cut off");
  await shot("phone"); await P.send("Emulation.clearDeviceMetricsOverride"); await sleep(200);
  await press("Cancel");
  ok(await seen(`${N}.querySelector(".hp-notes-look").hidden && ${path}.checkVisibility()`) && /None\. Name a folder/.test(await text()), "HN-cancel: nothing is used yet");
  await press("Look at it…"); await says("/Every agent on lite/"); await press("Use this folder");
  ok(await seen(`${N}.innerText.includes(${JSON.stringify(`${pages}, 1 page`)})`) && await P.ev(`!${path}.checkVisibility()`), "HN-use: in use, by its real path", await text());

  // ================= under a message
  H.memory.write({ kind: "lesson", description: "The walrus engine needs oil" }, { by: "person" });
  const c = H.chats.create("claude", "one").id, over = () => H.chats.get(c).after(0, 1e9).filter((e) => e.params.event?.type === "turn_finished").length;
  const send = async (id, words) => { const n = over(); H.chats.send(c, { id, text: words }); for (let i = 0; i < 200 && over() === n; i++) await sleep(50); };
  await P.ev(`(${D}.close(), true)`);
  await P.navigate(`${site}/agents/?speed=20&n=2&chat=${c}`); await P.until(`document.querySelector("#threads .thread.on")?.dataset.thread === ${JSON.stringify(c)}`, 15_000);
  await send("m1", "How is the walrus engine?");
  const G = `[...document.querySelectorAll("#log .given-notes")]`;
  ok(await seen(`${G}.length === 1 && ${G}[0].parentElement.matches(".user") && ${G}[0].querySelector("summary").textContent === "Sent with this message: index.md, walrus-engine.md, 1 note"`), "HN-sent: a line under the message that was drawn before its computer said what went with it", await P.ev(`${G}.map((g) => g.innerText)`));
  ok(await P.ev(`!${G}[0].open && ${G}[0] === ${G}[0].parentElement.lastElementChild`), "HN-sent-closed: closed, at the message's end");
  const top = () => P.ev(`${G}[0].closest(".user").querySelector(".bubble").getBoundingClientRect().top`);
  // (pressed as a person does: the message in view, with the mouse. The chat is at its end, and the stand-in's answer, which
  //  repeats all it was given, may have moved the message out above; a line opened out of view moves what's over it, as the
  //  browser holds still what is in view)
  // (scrolled there with the wheel, as a person does: till one of theirs moves it, the page holds a chat at its end as it grows,
  //  and a scroll by a script in the moment in which it grows is undone)
  await P.send("Input.dispatchMouseEvent", { type: "mouseWheel", ...(await P.ev(`(() => { const r = document.querySelector("#log").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`)), deltaX: 0, deltaY: -5000 });
  await seen(`document.querySelector("#log").scrollTop === 0`);
  const t0 = await top(), spot = await P.ev(`(() => { const s = ${G}[0].querySelector("summary"), r = s.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2, log = document.querySelector("#log").getBoundingClientRect(); return ${t0} >= log.top && r.bottom <= log.bottom && document.elementFromPoint(x, y) === s ? [x, y] : null; })()`);
  ok(!!spot, "HN-sent-in-view: (the message and its line are in view as it's pressed)", t0);
  if (spot) for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, x: spot[0], y: spot[1], button: "left", clickCount: 1 });
  ok(await seen(`/It starts cold\\./.test(${G}[0].innerText) && /needs oil/.test(${G}[0].innerText) && !${G}[0].querySelector("img") && !window.bad`) && Math.abs((await top()) - t0) < 1, "HN-sent-open: opens in place to what was given, as plain text, and what's above it stays", [t0, await top(), await P.ev(`${G}[0].innerText`)]);
  await shot("sent");
  await send("m2", "thanks");
  ok(await seen(`document.querySelectorAll("#log .user").length === 2`) && await P.ev(`${G}.length === 1 && ${G}[0].open`), "HN-none: nothing under a message that nothing went with; the one opened stays open", await P.ev(`${G}.length`));
  await P.navigate(`${site}/agents/?speed=20&n=3&chat=${c}`);
  ok(await seen(`${G}.length === 1`, 15_000), "HN-again: there after the page is opened anew");

  // ================= switched, changed elsewhere, refused, and a computer from before
  await open(); await seen(`!${tick}.disabled`); await P.ev(`(${tick}.click(), true)`);
  ok(await seen(`!${tick}.checked && !${tick}.disabled`) && await (async () => { const n = H.chats.create("claude", "two").id; H.chats.send(n, { id: "x1", text: "the walrus engine" }); for (let i = 0; i < 100 && !H.chats.get(n).after(0, 1e9).some((e) => e.method === "chat.given" && e.params.added); i++) await sleep(50); const a = H.chats.get(n).after(0, 1e9).find((e) => e.params.added)?.params.added; return !!a && !Object.keys(a.notes).length && !!a.pages["index.md"]; })(), "HN-off: unticked, no note goes with a message; the pages still do");
  await press("Stop using it");
  ok(await says("/None\\. Name a folder/"), "HN-stop: the folder isn't used any more", await text());
  at["memory.messages.set"] = () => ({ error: { code: -32000, message: "its disk is full" } });
  await P.ev(`(${tick}.click(), true)`);
  ok(await says("/Not saved: .*its disk is full/") && await seen(`!${tick}.checked`), "HN-not-saved: why, and it shows what holds", await text());
  delete at["memory.messages.set"];
  at["memory.messages.get"] = () => ({ error: { code: -32601, message: "no method" } }); await P.ev(`(${D}.querySelector(".hp-details").open = false, true)`); await sleep(100); await P.ev(`(${D}.querySelector(".hp-details").open = true)`);
  ok(await says("/lite runs an older Sagebrush, where this can't be set/") && await P.ev(`${tick}.disabled && ${path}.disabled`), "HN-older: a computer from before this says so, and nothing can be pressed", await text());
} catch (e) { ok(false, "ran to its end", String(e?.stack ?? e)); } finally { await B.close?.(); H.stop(); server.kill(); }
done();
