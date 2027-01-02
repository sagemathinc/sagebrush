// ci: web-runner-sync.1 order=56 runner=bun chrome
// A message to an agent whose program isn't on its host yet, in headless Chromium against the assembled host with a
// stand-in registry on a slow line: nothing is downloaded before the person's yes, its size before them; then no error, but the program's size and a bar as it's installed, the same in every page
// that shows the chat, its card the same size all along; then the answer to that message, in the same turn. Stop; a
// download that fails, and Try again; the host started again in the middle; and a host from before it waited.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-install.mjs
//   SHOTS=<folder>: pictures of it, wide and on a phone, with a package as big as Claude Code's
import "../own-home.mjs";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startHost } from "../../host/src/main.ts";
import { VerbTable } from "../../host/src/verbs.ts";
import { check, tempHome, until } from "../../host/test/kit.mjs";
import { registry } from "../../host/test/registry.mjs";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const { ok, done } = check("agents-host-install");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let server;
const site = `http://127.0.0.1:${await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port}`;

const home = tempHome("sb-agents-hostinst-"), MB = process.env.SHOTS ? 166 : 20;
process.env.STUB_REQUESTS = join(home, "requests.log");
const times = (words) => (existsSync(process.env.STUB_REQUESTS) ? readFileSync(process.env.STUB_REQUESTS, "utf8").trim().split("\n").filter((l) => JSON.parse(l).text.includes(words)).length : 0);
const R = await registry(home, { mb: MB }), bytes = R.files.claude.length, mb = Math.round(bytes / 1e6);
const start = (port) => startHost({ dir: join(home, ".sagebrush-host"), name: "lite", home, work: join(home, "work"), port, origins: [site], site, programs: R.programs, log: () => {} });
// (how often the pages asked what may be chosen)
let modelsAsked = 0;
const call0 = VerbTable.prototype.call;
VerbTable.prototype.call = function (name, ...a) { if (name === "chat.models") modelsAsked++; return call0.call(this, name, ...a); };
R.limit = 0;
let H = start(0);
const port = H.transport.loopbackPort;
/** as if it had never been installed, and the person had said yes to it (a yes to a program that's here isn't kept) */
const uninstall = (k) => { for (const v of ["claude-2.1.354", "codex-0.171.0"]) if (v.startsWith(k)) rmSync(join(home, ".sagebrush-host", "agents", v), { recursive: true, force: true }); H.programs.allow(k); };

const B = await browser({ plain: true, args: ["--window-size=1280,900"] });
try {
  const P = await B.tab();
  const text = (q) => `(document.querySelector(${JSON.stringify(q)})?.innerText.replace(/\\s+/g, " ") ?? "")`, log = text("#log"), card = text("#log .turn:last-of-type .model-prep");
  const seenIn = async (p, expr, ms = 15_000) => { try { await p.until(expr, ms); return true; } catch { return false; } };
  const seen = (expr, ms) => seenIn(P, expr, ms);
  const shot = async (p, n) => { if (!process.env.SHOTS) return; mkdirSync(process.env.SHOTS, { recursive: true }); await sleep(200); writeFileSync(join(process.env.SHOTS, `${n}.png`), Buffer.from((await p.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  const size = (p, w, h, mobile = false) => p.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 2, mobile });
  const press = async (q) => {
    const [x, y] = await P.ev(`(() => { const r = document.querySelector(${JSON.stringify(q)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  };
  const say = async (t, now = false) => {
    // (found and focused in one step: a page just opened may draw the box anew between two)
    await P.until(`(() => { const q = (s) => document.querySelector("#editor " + s); if (!q("textarea")) q(".mb-block")?.click(); const t = q("textarea"); t?.focus(); return !!t && document.activeElement === t; })()`);
    await P.send("Input.insertText", { text: t }); await sleep(80);
    if (now) return P.ev(`(document.querySelector("#send-now").click(), true)`);
    for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 });
  };
  const open = async (id) => { await P.navigate(`${site}/agents/?speed=20&chat=${id}&n=${Math.random()}`); await P.until(`!!document.querySelector("#threads .thost .conn.on")`); };
  // (a tab behind another draws nothing)
  const front = (p) => p.send("Page.bringToFront");
  const noError = async () => !/Error|error|Working/.test(await P.ev(log));

  await P.navigate(`${site}/agents/?speed=20&setup=1`);
  await P.ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
  await P.navigate(`${site}/agents/?speed=20#${H.transport.pairing().query}`);
  await P.until(`!!document.querySelector("dialog[open] .sb-yes")`);
  await P.ev(`(document.querySelector("dialog[open] .sb-yes").click(), true)`);
  await P.until(`!!document.querySelector("#threads .thost .conn.on") && /on lite/.test(${text("#who")})`);
  ok(R.asked.length === 0, "HI-quiet: paired, a new chat open, its models asked for: nothing is downloaded by that", R.asked);

  // ---- the first message
  await say("hi");
  ok(await seen(`${card} === "Claude Code isn't installed here. Installing it downloads ${mb} MB." && document.querySelector("#log .retry")?.textContent === "Install it (${mb} MB)"`) && R.asked.length === 0 && times("hi") === 0, "HI-asks: sent: nothing is installed by that; what it takes is said, with its size", [await P.ev(log), R.asked]);
  // (the line that says how the turn ended comes over the button, which it moves down)
  await P.until(`/Stopped: its program ended/.test(${log})`);
  await shot(P, "install-wide-0-asks"); await press("#log .retry");
  ok(await seen(`${card} === "Downloading Claude Code 0% · 0 of ${mb} MB"`), "HI-size: pressed: what's installed, and its size, before any of it came", await P.ev(log));
  ok(await noError() && await P.ev(`document.querySelector("#log .model-prep progress").value === 0`), "HI-no-error: nothing says error, and one line moves", await P.ev(log));
  await P.ev(`(() => { const s = window.__cards = new Set(), say = window.__said = new Set(); const look = () => { const c = document.querySelector("#log .model-prep.install"); if (c) { const r = c.getBoundingClientRect(); s.add([r.width, r.height].map((v) => Math.round(v * 10) / 10).join("x")); say.add(c.innerText.replace(/\\s+/g, " ")); } requestAnimationFrame(look); }; look(); })()`);
  R.limit = Math.round(bytes * 0.374);
  const part = `Downloading Claude Code 37% · ${Math.round(bytes * 0.374 / 1e6)} of ${mb} MB`;
  ok(await seen(`${card} === ${JSON.stringify(part)}`, 30_000) && await P.ev(`Math.abs(document.querySelector("#log .model-prep progress").value - 0.374) < 0.01`), "HI-far: how far, in percent and MB, from the bytes that came", await P.ev(card));
  if (process.env.SHOTS) await sleep(6000); // (what pairing said is gone by then)
  await shot(P, "install-wide-1-downloading");

  // ---- another page, a phone's, opened meanwhile
  const id = new URLSearchParams(await P.ev("location.search")).get("chat");
  const Q = await B.tab(); await size(Q, 390, 844, true);
  await Q.navigate(`${site}/agents/?speed=20&chat=${id}`);
  ok(await seenIn(Q, `${card} === ${JSON.stringify(part)}`), "HI-other: a page opened meanwhile shows the same", await Q.ev(log));
  ok(await Q.ev(`(() => { const c = document.querySelector("#log .model-prep"), r = c.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && c.scrollWidth <= c.clientWidth; })()`), "HI-phone: whole on a phone");
  await shot(Q, "install-phone-1-downloading");

  await front(P); R.limit = Infinity;
  ok(await seen(`/stub reply to: hi/.test(${log}) && !document.querySelector("#log .model-prep.install")`, 60_000), "HI-runs: once it's installed, the answer to that message, with no more to press", await P.ev(log));
  ok(await P.ev(`document.querySelectorAll("#log .user").length === 1 && document.querySelectorAll("#log .model-prep.failed").length === 0`) && times("hi") === 1, "HI-once: the message is there once, and was given once", await P.ev(log));
  const w = await P.ev(`({ sizes: [...window.__cards], said: [...window.__said] })`);
  ok(w.sizes.length === 1 && w.said.some((x) => x === "Installing Claude Code"), "HI-still: the card is the same size from the first of it to unpacking", w);
  await front(Q);
  ok(await seenIn(Q, `/stub reply to: hi/.test(${log})`), "HI-other-runs: …and in the other page");
  // (the answer's words come before its turn has ended)
  await front(P);
  await seen(`!/Working/.test(${log})`);
  ok(await noError(), "HI-end: no error said anywhere", await P.ev(log));
  await shot(P, "install-wide-2-answered"); await front(Q); await shot(Q, "install-phone-2-answered"); await front(P);

  // ---- a download that fails
  R.status = 404;
  const c = H.chats.create("codex", "with Codex").id; await open(c); await sleep(500);
  const asked0 = modelsAsked; H.programs.allow("codex");
  await say("write a haiku");
  ok(await seen(`${card} === "Couldn't install Codex: the registry answered 404"`), "HI-failed: why, in one short line", await P.ev(log));
  // (the host says why, then that the turn has ended: the button is there from then on; and how it ended, in a line over it)
  ok(await seen(`document.querySelector("#log .retry")?.textContent === "Try again" && /Stopped: its program ended/.test(${log})`) && !/didn't say why|Error:/.test(await P.ev(log)), "HI-again: with Try again, and nothing more", await P.ev(log));
  await shot(P, "install-wide-3-failed");
  if (process.env.SHOTS) { await front(Q); await Q.navigate(`${site}/agents/?speed=20&chat=${c}`); await seenIn(Q, `!!document.querySelector("#log .retry")`); await shot(Q, "install-phone-3-failed"); await front(P); }
  R.status = 200; R.limit = Math.round(bytes * 0.505);
  await press("#log .retry");
  ok(await seen(`/^Downloading Codex 50%/.test(${card})`, 30_000) && await P.ev(`!document.querySelector("#log .retry")`), "HI-retry: pressed: it's installed, for the same message", await P.ev(log));

  ok(await P.ev(`document.querySelectorAll("#log .model-prep.failed").length === 0 && /Couldn't install Codex/.test(${log})`), "HI-retried: …what failed before is said quietly now", await P.ev(log));

  // A fresh chat stops while the same download is in progress.
  const early = H.chats.create("codex", "before installation").id;
  H.chats.send(early, { id: "early", text: "Count green marbles" });
  await until(() => H.chats.isRunning(early));
  H.chats.interrupt(early);
  // ---- Stop, which ends the waiting
  await P.ev(`(document.querySelector("#stop").click(), true)`);
  ok(await seen(`${card} === "Stopped before Codex was installed: it didn't get your message."`), "HI-stop: Stop ends the waiting, and says so", await P.ev(log));
  R.limit = Infinity;
  const said = () => H.chats.get(c).after(0, 1e6).filter((e) => e.params.event?.type === "text_delta").map((e) => e.params.event.text).join("");
  ok(await until(() => !!H.programs.find("codex"), 60_000) && (await sleep(500), said() === ""), "HI-stop-goes-on: the install goes on, the message doesn't run", said());
  ok(await until(() => modelsAsked > asked0, 10_000), "HI-models: Codex there now: its models are asked for again");
  await say("write a sonnet");
  ok(await seen(`document.querySelectorAll("#log .turn").length === 3 && !/Working/.test(${log}) && /sonnet/.test(${text("#log .turn:last-of-type")})`), "HI-next: the next message is answered at once", await P.ev(log));

  await open(early);
  ok(await seen(`${card}.includes("didn't get your message") && ${text("#log [data-retry=same]")} === "Retry" && !document.querySelector("#log [data-go-on]")`, 3000),
    "HI-stop-early: even after installation, only Retry can give it the task", await P.ev(log));

  // ---- the host started again in the middle
  uninstall("claude"); R.limit = Math.round(bytes * 0.255);
  const d = H.chats.create("claude", "a restart").id; await open(d);
  await say("survive this");
  ok(await seen(`/^Downloading Claude Code 25%/.test(${card})`, 30_000), "(part way)", await P.ev(log));
  H.stop(); await seen(`!document.querySelector("#threads .thost .conn.on")`); R.limit = Math.round(bytes * 0.605);
  H = start(port);
  ok(await seen(`/^Downloading Claude Code 60%/.test(${card})`, 60_000), "HI-restart: the host started again: the same card goes on", await P.ev(log));
  // (Send now stops the turn that runs: never one that only waits, whose message would be lost)
  await say("and also this", true); await until(() => H.chats.list().find((x) => x.id === d).queued === 1);
  R.limit = Infinity;
  ok(await seen(`/stub reply to: survive this[^]*stub reply to: and also this/.test(${log}) && !/Working/.test(${log})`, 60_000) && await P.ev(`document.querySelectorAll("#log .turn").length === 2`) && times("and also this") === 1 && times("survive this") === 1 && await noError(), "HI-restart-runs: …and the message runs, once, then one sent meanwhile with Send now", await P.ev(log));

  // ---- taken back while it's installed, and once that failed: its card says so, and offers nothing
  const BACK = "Taken back: Claude Code didn't get it", cardOnly = `!document.querySelector("#log .retry") && !/Working|Interrupted/.test(${log})`;
  const theirs = (chat) => H.chats.get(chat).after(0, 1e9).find((e) => e.method === "chat.message").params.id;
  uninstall("claude"); R.limit = Math.round(bytes * 0.1);
  const f = H.chats.create("claude", "taken back").id; await open(f);
  await say("not this"); await seen(`/^Downloading Claude Code 10%/.test(${card})`, 30_000);
  ok(H.chats.withdraw(f, theirs(f)) === "withdrawn" && await seen(`${card} === ${JSON.stringify(BACK)} && ${cardOnly}`), "HI-back: taken back while it's installed: said so, in few words", await P.ev(log));
  await shot(P, "install-wide-4-taken-back");
  R.limit = Infinity; await until(() => !!H.programs.find("claude"), 60_000); uninstall("claude"); R.status = 404;
  const g = H.chats.create("claude", "taken back late").id; await open(g);
  await say("nor this"); await seen(`!!document.querySelector("#log .retry")`);
  ok(H.chats.withdraw(g, theirs(g)) === "withdrawn" && await seen(`${card} === ${JSON.stringify(BACK)} && ${cardOnly}`), "HI-back-failed: …and once the install failed: no Try again", await P.ev(log));
  await open(g); await seen(`${card} === ${JSON.stringify(BACK)} && ${cardOnly}`);
  ok(await P.ev(cardOnly) && await noError() && times("not this") === 0 && times("nor this") === 0, "HI-back-again: the page opened again shows the same", await P.ev(log));
  R.status = 200;

  // ---- a host from before all this: its error isn't one either
  const o = H.chats.create("claude", "an older host").id; await open(o);
  const L = H.chats.get(o), ev = (event) => L.append("turn.event", { turn_id: "told", agent: "claude", event });
  L.append("chat.message", { id: "m1", author: "person", text: "hi", turn_id: "told" }); ev({ type: "turn_started" });
  ev({ type: "turn_error", code: "claude", message: "Couldn't start Claude Code: Claude Code isn't installed here (or the one on the PATH is older than 2.1.354): the host is installing its pinned version now; send again in a minute" });
  ev({ type: "turn_finished", outcome: "error" });
  ok(await seen(`${card} === "Claude Code is being installed there. Send your message again in a minute." && !/Working/.test(${log})`) && await noError(), "HI-older: a host that can't wait: said plainly, not as an error", await P.ev(log));
  ok(!P.errors.length && !Q.errors.length, "HI-errors: no error in the pages", [P.errors, Q.errors]);
} catch (e) { ok(false, "stopped early", String(e?.stack ?? e).slice(0, 600)); }
finally { try { H.stop(); } catch {} R.stop(); server.kill(); await B.close(); }
done();
