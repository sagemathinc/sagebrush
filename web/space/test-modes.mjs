// ci: web-browser/space order=26 chrome
// Input ownership across modes in the built viewer. After bun web/build.ts run node web/space/test-modes.mjs.
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startChrome } from "../test-port.mjs";

const here = new URL(".", import.meta.url).pathname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 300) : "")); if (!c) failures++; };
const port = 8500 + Math.floor(Math.random() * 90);
const server = spawn("python3", [join(here, "..", "serve.py"), String(port)], { stdio: "ignore" });
const profile = mkdtempSync(join(tmpdir(), "space-modes-"));
let chrome;
process.on("exit", () => { chrome?.kill("SIGKILL"); server.kill("SIGKILL"); });
// (Chrome's start, shared: up to 60 s for its DevTools port, one retry, and a failure that says why: web/test-port.mjs)
const { port: cdpPort } = await startChrome(profile, () => (chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist",
  "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=1400,900", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] })));
const targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json();
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let id = 0;
const pending = new Map(), errors = [];
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description?.slice(0, 300) ?? m.params.exceptionDetails.text);
});
const send = (method, params = {}, ms = 30000) => Promise.race([new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); }), sleep(ms).then(() => ({ timeout: method }))]);
const ev = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result?.result?.value; };
const until = async (expr, ms = 15000) => { for (const t = Date.now(); Date.now() - t < ms; ) { if (await ev(expr).catch(() => false)) return true; await sleep(150); } return false; };
const key = async (k, down = true, extra = {}) => send("Input.dispatchKeyEvent", { type: down ? "keyDown" : "keyUp", key: k, ...extra });
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1024, height: 660, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: `http://127.0.0.1:${port}/space/?space=intro.space.json` });
await send("Page.bringToFront");
const tap = async (k) => { await key(k); await key(k, false); };
ok(await until("window.space3d?.space && space3d.frames > 5", 30000), "intro loads");
await ev(`window.part = n => document.querySelector('[data-c="'+n+'"]');
  window.c = part("view").querySelector("canvas");
  window.active = n => part(n).getAttribute("aria-pressed") === "true";
  window.s = space3d; true`);
ok(await ev(`["quality","invert","sound"].every(n =>
  document.querySelectorAll('[data-c="'+n+'"]').length === 1 && part("settings").contains(part(n)))`), "one settings menu");
await ev('part("allkeys").click()');
ok(await ev(`!part("helpcard").hidden && !part("walkhint").offsetWidth &&
  ["Drone", "Gamepad", "edit", "tour", "Travel"].every(k => part("helpcard").innerText.toLowerCase().includes(k.toLowerCase()))`), "the hint opens the full controls");
await tap("Escape");
await ev('part("settings").open = true; part("settings").querySelector("summary").focus()');
await tap("?");
await tap("Escape");
ok(await ev('part("helpcard").hidden && part("settings").open'), "Escape closes help first when Settings has focus");
await tap("Escape");
ok(await ev('!part("settings").open && document.activeElement === c'), "another Escape returns to the canvas");
if (!await ev("s.walking")) await tap("g");
const lock = async () => {
  await ev("c.focus()");
  await tap("Enter");
  return until('document.pointerLockElement === c && !part("aim").hidden', 5000);
};
ok(await lock(), "walk with mouse look");
await tap("i");
ok(await until('active("edit") && !document.pointerLockElement && part("aim").hidden && !part("map").offsetWidth'), "editing releases the pointer and hides flight controls");
await tap("?");
ok(await ev('!part("helpcard").hidden'), "help is available in the editor");
await tap("Escape");
ok(await ev('active("edit") && part("helpcard").hidden'), "consulting the controls leaves the editor active");
await tap("f"); await tap("m"); await tap("t"); await tap("Enter");
ok(await ev('active("edit") && !active("drone") && !document.pointerLockElement && part("places").hidden && document.activeElement !== part("map")'), "the editor owns its input");
await tap("i");
ok(await ev('!active("edit") && s.walking && !document.pointerLockElement'), "Done returns to walking without recapturing");
ok(await lock(), "explicit lock after editing");
await tap("f");
ok(await until('active("drone") && !s.walking && !document.pointerLockElement && part("aim").hidden'), "drone takes over from mouse look");
await tap("i");
ok(await ev('active("edit") && !active("drone") && s.walking'), "edit parks the drone and restores its prior movement mode");
await tap("i");
await ev('part("tour").value = "0"; part("tour").dispatchEvent(new Event("change")); s.controls.target.copy(s.objects[0].position); true');
ok(await lock() && await until('part("target").textContent === s.space.nodes[0].title'), "aim at a waypoint");
await tap("e");
ok(await until('!document.pointerLockElement && document.querySelector(".tourcard progress")?.value === 1'), "open earns the waypoint and releases the pointer");
await tap("i");
ok(await ev('active("edit") && part("overlay").hidden && part("tourpill").hidden && part("pin").hidden'), "editing clears active quest controls");
await tap("i");
ok(await ev('part("tour").textContent.includes("Resume · 1 of 4")'), "earned progress remains available");
ok(!errors.length, "no page errors", errors.slice(0, 3));
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
