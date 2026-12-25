// ci: web-runner-sync.1 order=63 runner=bun chrome
// The browsers a host is paired with, in its own window (page/host-browsers.ts), in headless Chromium against the
// assembled host: each other one has Remove, this one is marked and has none; it asks first, saying what it does; the one
// removed is disconnected and refused; the list follows a change made elsewhere; a host that can't be reached, refuses or
// is from before says so.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-browsers.mjs
//   SHOTS=<a folder that is there>: pictures of it, wide and on a phone
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startHost } from "../../host/src/main.ts";
import { VerbTable } from "../../host/src/verbs.ts";
import { newDevice, pairedClient } from "../../host/test/client.mjs";
import { check, tempHome } from "../../host/test/kit.mjs";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const { ok, done } = check("agents-host-browsers");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let server;
const site = `http://127.0.0.1:${await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port}`;
const home = tempHome("sb-agents-hostbrow-"), STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const at = {}, calls = [], call0 = VerbTable.prototype.call;
VerbTable.prototype.call = async function (name, raw, ctx) { calls.push(name); return (await at[name]?.(raw, () => call0.call(this, name, raw, ctx))) ?? call0.call(this, name, raw, ctx); };
const H = startHost({ dir: join(home, ".sagebrush-host"), name: "lite", home, work: join(home, "work"), port: 0, origins: [site], site, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} });
const ID = H.transport.keys.id, to = { url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: ID, hostKey: H.transport.keys.noise.raw };
const pair = async (name) => { const device = newDevice(); return { device, c: (await pairedClient({ ...to, device }, { kind: "browser", name, code: H.pairingLink().code })).client }; };

const B = await browser({ args: ["--window-size=1280,900"] });
try {
  const P = await B.tab(), asked = [];
  let yes = true;
  B.handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Page.javascriptDialogOpening") { asked.push(m.params.message); void P.send("Page.handleJavaScriptDialog", { accept: yes }); } });
  const seen = async (expr, ms = 8000) => { try { await P.until(expr, ms); return true; } catch { return false; } };
  const D = `document.querySelector("dialog.host-page-dlg[open]")`, name = `document.querySelector('#threads .thost[data-key="host:${ID}"] .thost-name')`;
  const rows = () => P.ev(`[...(${D}?.querySelectorAll(".hp-b") ?? [])].map((r) => r.querySelector("span").textContent + (r.querySelector("button") ? " [" + r.querySelector("button").textContent + "]" : ""))`);
  const note = () => P.ev(`${D}.querySelector(".hp-paired-note").textContent`), n = (k) => seen(`${D}?.querySelectorAll(".hp-b").length === ${k}`);
  const press = (who) => P.ev(`(() => { const b = [...${D}.querySelectorAll(".hp-b")].find((r) => r.textContent.startsWith(${JSON.stringify(who)})).querySelector("button"); b.focus(); b.click(); return true; })()`);
  const open = async () => { await P.ev(`(${name}.click(), true)`); await P.until(`!!${D}`); await P.ev(`(${D}.querySelector(".hp-details").open = true)`); };
  const shot = async (f) => { if (!process.env.SHOTS) return; await sleep(150); writeFileSync(join(process.env.SHOTS, `${f}.png`), Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };

  await P.navigate(`${site}/agents/?speed=20&setup=1`);
  await P.ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
  await P.navigate(`${site}/agents/?speed=20&n=1#${H.transport.pairing().query}`);
  await P.until(`!!document.querySelector("dialog[open] .sb-yes")`);
  await P.ev(`(document.querySelector("dialog[open] .sb-yes").click(), true)`);
  await P.until(`!!document.querySelector("#threads .thost .conn.on")`, 15_000);
  const X = await pair("Firefox on a laptop"), Y = await pair("Safari on a phone"), Z = await pair("Edge on Windows");
  await open(); await n(4);
  const l = await rows();
  ok(l.length === 4 && /\(this browser\)$/.test(l[0]) && l.slice(1).every((x) => /, last used .* \[Remove\]$/.test(x)), "HB-list: this browser first, marked as such and without a button; each other one has Remove", l);
  await shot("wide");
  await P.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await sleep(200);
  ok(await P.ev(`(() => { const d = ${D}, r = [...d.querySelectorAll(".hp-b button")].map((b) => b.getBoundingClientRect()); return d.scrollWidth <= d.clientWidth && r.every((x) => x.right <= innerWidth && x.width > 0); })()`), "HB-phone: on a phone nothing is cut off");
  await shot("phone"); await P.send("Emulation.clearDeviceMetricsOverride"); await sleep(200);

  // ---- asked first
  yes = false; await press("Firefox");
  ok(/^Remove Firefox on a laptop, last used .*, paired .* from lite\? It's disconnected at once and has to be paired again to come back; notebooks and terminals only it uses there end; agents' work goes on\.$/.test(asked[0] ?? "") && !calls.includes("device.remove") && (await rows()).length === 4, "HB-asks: Remove asks first, and says what it does; no: nothing is done", asked);
  yes = true; await press("Firefox");
  ok(await n(3) && !(await rows()).some((x) => /Firefox/.test(x)) && (await note()) === "Removed Firefox on a laptop." && (await Promise.race([X.c.closed, sleep(3000)]))?.code === 4403, "HB-removed: yes: it's out of the list and disconnected", { rows: await rows(), note: await note() });
  ok((await pairedClient({ ...to, device: X.device }, { kind: "browser" })).reply?.error?.data?.reason === "removed", "HB-refused: …and not let in again");
  ok(await P.ev(`document.activeElement?.closest(".hp-b") !== null && /^Remove/.test(document.activeElement.textContent)`), "HB-keys: the keyboard is on the next one's Remove", await P.ev(`document.activeElement?.outerHTML.slice(0, 200)`));

  // ---- one removed somewhere else (another browser, or the host's own command): out of the list here
  H.transport.sessions.removeHere(H.transport.sessions.list().devices.find((d) => d.name === "Safari on a phone").key);
  ok(await n(2) && !(await rows()).some((x) => /Safari/.test(x)), "HB-elsewhere: one removed elsewhere goes from the open window", await rows());

  // ---- refused, no answer; a host from before
  at["device.remove"] = async () => ({ error: { code: -32000, message: "its disk is full" } });
  await press("Edge"); await seen(`${D}.querySelector(".hp-paired-note").textContent !== ""`);
  ok((await note()) === "Not removed: its disk is full." && (await rows()).length === 2 && await seen(`!${D}.querySelector(".hp-b button").disabled`), "HB-why: the host refuses: said why, and it can be pressed again", await note());
  delete at["device.remove"];
  at["device.list"] = async (raw, real) => { const r = await real(); delete r.result.ends; return r; };
  await P.ev(`(${D}.close(), true)`); await open(); await sleep(600); yes = false; await press("Edge");
  ok(!/notebooks/.test(asked.at(-1)) && /paired again to come back; agents' work goes on\.$/.test(asked.at(-1)), "HB-older: a host from before this ends connections only: no more is said", asked.at(-1));
  delete at["device.list"];
  ok(!/"key"|added/.test(await P.ev(`localStorage.getItem("sb-host-facts-v1")`)), "HB-kept: what names them to the host isn't kept in this browser", await P.ev(`localStorage.getItem("sb-host-facts-v1")`));

  // ---- not connected: as last known, with nothing to press
  H.stop();
  ok(await seen(`${D}?.querySelectorAll(".hp-b").length === 2 && !${D}.querySelector(".hp-b button")`, 15_000), "HB-off: the host not connected: the list as last known, without Remove", await rows());
  ok(!P.errors.length, "HB-errors: no error in the page", P.errors);
} catch (e) { ok(false, "stopped early", String(e?.stack ?? e).slice(0, 600)); }
finally { try { H.stop(); } catch {} server.kill(); await B.close(); }
done();
