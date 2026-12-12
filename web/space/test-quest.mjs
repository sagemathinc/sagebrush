// ci: web-browser/space order=23 chrome
// Guided quests in headless Chromium. After bun web/build.ts, run node web/space/test-quest.mjs.
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startChrome, startServe } from "../test-port.mjs";

const here = new URL(".", import.meta.url).pathname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 300) : "")); if (!c) failures++; };
let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const profile = mkdtempSync(join(tmpdir(), "space-quest-"));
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
await send("Emulation.setDeviceMetricsOverride", { width: 1200, height: 760, deviceScaleFactor: 1, mobile: false });
const url = `http://127.0.0.1:${port}/space/?space=intro.space.json`;
const launch = () => ev(`(() => { const t = document.querySelector("[data-c=tour]"); t.value = "0"; t.dispatchEvent(new Event("change")); })()`);
const click = (selector) => ev(`document.querySelector('${selector}').click()`);
const press = async (k) => { await key(k); await key(k, false); };
const reached = (id, n) => until(`space3d.selection?.id === "${id}" && document.querySelector(".tourcard progress")?.value === ${n}`, 8000);
const pin = 'document.querySelector("[data-c=pin]")', compass = 'document.querySelector("[data-c=compass]")';
await send("Page.navigate", { url });
ok(await until("space3d?.space && space3d.frames > 3", 30000), "intro loads");
await launch();
ok(await until(`!${pin}.hidden && ${pin}.textContent === "1" && !${compass}.hidden && !space3d.selection`), "launch points to the first stop without claiming it");
ok(await ev(`${compass}.textContent.trim() === (space3d.camera.position.distanceTo(space3d.objects[0].position) / 5).toFixed(1) + " m" &&
  document.querySelector("[data-c=tourpill] b").textContent === "0 of 4"`), "distance in metres and four intro stops");
const angle = await ev(`${compass}.querySelector("svg").style.transform`);
await ev("space3d.controls.target.copy(space3d.objects[0].position); space3d.controls.update()");
ok(await until(`${compass}.querySelector("svg").style.transform !== '${angle}'`), "the compass turns with the view");
const pinCenter = () => ev(`(() => { const r = ${pin}.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
const { x, y } = await pinCenter();
for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
ok(await reached("intro", 1) && await ev(`document.querySelector(".tourcard .md").textContent.includes("Start here") && ${compass}.hidden`), "clicking the beacon opens the first narration");
await until("Math.abs(space3d.camera.position.distanceTo(space3d.objects[0].position) - 9) < 0.1");
if (!(await ev("space3d.walking"))) await press("g");
for (const [id, n] of [["logistic", 2], ["saddle", 3]]) {
  if (n === 3) await press("g");
  await click("[data-tour=seek]");
  ok(await until(`!${pin}.hidden && ${pin}.textContent === "${n}" && space3d.walking === ${n === 2}`), "Find next faces stop " + n);
  await key("w");
  const got = await reached(id, n);
  await key("w", false);
  ok(got, (n === 2 ? "walking" : "flying") + " into range collects " + id);
}
ok(await until("Math.abs(space3d.camera.position.distanceTo(space3d.objects[space3d.space.nodes.findIndex(n => n.id === 'saddle')].position) - 12) < 0.1", 5000),
  "arrival backs out to show the whole saddle");
await press("p");
ok(await reached("logistic", 3), "P goes back without losing progress");
await press("n");
ok(await reached("saddle", 3), "N advances without double counting");
await click("[data-tour=end]");
ok(await ev(`${pin}.hidden && ${compass}.hidden && !document.querySelector(".tourcard") && document.querySelector("[data-c=tourpill]").hidden`), "End tour leaves the object open without quest UI");
await ev(`fetch("intro.space.json").then(r => r.json()).then(s => space3d.load(s, "other"))`);
await launch();
ok(await until(`!${pin}.hidden && ${pin}.textContent === "1"`), "identical tour in another space starts fresh");
await send("Page.navigate", { url });
ok(await until('document.querySelector("[data-c=tour]")?.textContent.includes("Resume · 3 of 4")'), "saved progress survives a reload");
await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
await launch();
ok(await until(`!${pin}.hidden && ${pin}.textContent === "4" && getComputedStyle(${pin}, "::before").animationName === "none"`), "resume targets the fourth stop with motion reduced");
await click('[data-t="1"]');
ok(await reached("why3d", 4) && await ev(`document.querySelector(".finish").textContent.startsWith("You explored A first space") &&
  /[0-9]+:[0-9]{2} elapsed/.test(document.querySelector(".tourcard").textContent)`), "Next completes the quest with the space and elapsed time");
await click("[data-tour=replay]");
ok(await until(`!${pin}.hidden && ${pin}.textContent === "1" && document.querySelector("[data-c=tourpill] progress").value === 0`), "Replay resets the route");
await press("n");
await click('[data-tour="1"]');
await click('[data-tour="-1"]');
ok(await reached("intro", 2), "the drawer's Next and Back still work");
// A one-stop route on a narrow touch screen, with missing objects either side and storage unavailable.
await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
await send("Emulation.setTouchEmulationEnabled", { enabled: true });
await ev(`Object.defineProperty(window, "localStorage", { get() { throw new Error("unavailable"); } });
  space3d.load({ format: "sagebrush-space", nodes: [{ id: "one", kind: "note", title: "One", position: [0,0,0] }],
    tours: [{ title: "Solo", steps: [{ node: "missing" }, { node: "one", text: "Done" }, { node: "gone" }] }] })`);
await launch();
ok(await until(`!${pin}.hidden && document.querySelector("[data-c=tourpill] b").textContent === "0 of 1"`), "missing stops do not count against completion");
const touch = await pinCenter();
await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [touch] });
await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
ok(await reached("one", 1) && await ev('!!document.querySelector(".finish") && !document.querySelector("[data-c=burst]").getAnimations().length'), "a tap finishes the quest without storage or motion");
ok(errors.length === 0, "no page errors", errors.slice(0, 3));
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
