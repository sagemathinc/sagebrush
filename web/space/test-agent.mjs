// ci: web-browser/space order=28 chrome
// The scripted agent and its scene tools against the built site. After bun web/build.ts run node web/space/test-agent.mjs.
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startChrome } from "../test-port.mjs";

const here = new URL(".", import.meta.url).pathname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 300) : "")); if (!c) failures++; };
const port = 8700 + Math.floor(Math.random() * 90);
const server = spawn("python3", [join(here, "..", "serve.py"), String(port)], { stdio: "ignore" });
const profile = mkdtempSync(join(tmpdir(), "space-agent-"));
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
await send("Runtime.enable");
await send("Page.enable");
await send("Page.addScriptToEvaluateOnNewDocument", { source: `window.SpeechRecognition = class {
  start() { this.onresult({ results: [[{ transcript: "plot 37a" }]] }); this.onend(); }
}` });
await send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: `http://127.0.0.1:${port}/space/?space=agent-lab.space.json` });
setTimeout(() => process.exit(1), 240000).unref();
const el = (id) => `document.querySelector('[data-c="${id}"]')`;
const click = (id) => ev(`${el(id)}.click()`);
const fill = (selector, value) => ev(`(() => { const field = ${selector}; field.value = ${JSON.stringify(value)}; field.dispatchEvent(new Event("input", { bubbles: true })); })()`);
const shot = async (name) => {
  if (!process.env.SPACE_SHOTS) return;
  const r = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(join(process.env.SPACE_SHOTS, name + ".png"), Buffer.from(r.result.data, "base64"));
};
const nodes = "space3d.space.nodes", plot = nodes + "[1]";
const ask = async (text) => {
  if (await ev(`${el("chat")}.hidden`)) await click("agent");
  await fill(el("chatin"), text);
  await ev(`${el("chatform")}.requestSubmit()`);
};
const last = "space3d.agent.messages.at(-1).text";
const ready = "space3d.agent.state === 'ready'";
ok(await until("space3d.frames > 3 && space3d.agent?.messages.length === 1", 30000), "lab greets", errors);
await click("agent");
await shot("lab");
await ev("window.started = performance.now()");
await ask("plot 389a");
// Sage 10.10, EllipticCurve("389a") and the small combinations in the demo.
ok(await until(`${ready} && ${last}.includes("conductor is 389 and its rank is 2")`, 40000), "389a computed", await ev(last));
ok(await ev(`${nodes}.length === 2 && ${plot}.lang === "sage" && ${plot}.text.includes("EllipticCurve('389a')") && ${plot}.svg.includes("<svg") && space3d.unsaved`),
  "the figure carries its Sage code", { ms: await ev("Math.round(performance.now() - started)") });
ok(await until("space3d.objects[1].scale.x === 1 && space3d.agentFigure.position.x > 0"), "it moves to the grown plot");
await shot("plot");
await click("agent");
const log = el("chatlog");
ok(await ev(`${log}.offsetHeight > 0 && ${log}.querySelector(".you .md")?.innerText.trim() === "plot 389a" &&
  ${log}.lastElementChild?.innerText.includes("conductor is 389 and its rank is 2")`), "desktop chat shows the question and computed reply");
await click("chatfold");
await click("edit");
await click("save");
await fill(el("name"), "Curves");
await click("apply");
ok(await until("!space3d.unsaved && location.search.includes('file=')"), "save a copy", await ev(`${el("problem")}.textContent`));
await click("undo");
ok(await ev(`${nodes}.length === 1 && space3d.unsaved`), "one undo removes the entire addition");
ok(await ev(`(async () => {
  const ws = await (await import("/sagebrush-share-copy.js")).openWorkspace();
  const saved = JSON.parse(new TextDecoder().decode((await ws.readUpTo("/Curves.space.json", 8<<20)).content));
  return saved.nodes.length === 2 && saved.nodes[1].text.includes("EllipticCurve('389a')") && !!saved.nodes[1].svg && !("_file" in saved.nodes[1]);
})()`), "the saved document still contains the code and figure");
await click("redo");
await click("edit");
await ev(`window.svg = ${plot}.svg; window.started = performance.now()`);
// Sage 10.10 gives 20 with gens = [E(0,-1), E(1,-1)]. Sampling a box depends on the basis.
await ask("draw its rational points");
ok(await until(`${ready} && ${last}.includes("20 rational points: small combinations of the generators (0, -1) and (1, -1)")`, 40000), "20 points with the displayed basis", await ev(last));
ok(await ev(`${nodes}.length === 2 && ${plot}.text.includes("E.gens()") && ${plot}.svg?.includes("<svg") && ${plot}.svg !== window.svg`), "updates in place", { ms: await ev("Math.round(performance.now() - started)") });
await until("space3d.objects[1].scale.x === 1");
await shot("points");
await click("edit");
await click("undo");
ok(await ev(`!space3d.unsaved && ${plot}.svg === window.svg && !${plot}.text.includes("E.gens()")`), "one undo restores code and picture");
await click("edit");

// A dictated request and a replot after undo. Sage 10.10, EllipticCurve("37a").
await click("agent");
await click("chatmic");
ok(await until(`${ready} && ${last}.includes("conductor is 37 and its rank is 1")`, 40000), "dictated 37a", await ev(last));
await ev(`window.oldId = ${nodes}.at(-1).id`);
await click("edit");
await click("undo");
await click("edit");
await ask("plot 37a");
ok(await until(`${ready} && ${nodes}.length === 3 && ${nodes}[2].svg && /^code-[a-f0-9]{32}$/.test(${nodes}[2].id) && ${nodes}[2].id !== oldId`),
  "replot after undo creates a fresh object");
await click("edit");
await click("undo");
await click("edit");

// A slow connection is a session state, independent of the demo worker.
await ev(`window.sent = []; window.tools = space3d.startAgent(window.fake = {
  messages: [], state: "starting", onChange(f) { this.changed = f; return () => {}; },
  send(s) { sent.push(s); this.state = "busy"; this.changed(); }, stop() { this.stopped = true; }
}); true`);
await ask("first");
await ask("second");
ok(await ev(`${el("chatstate")}.textContent.includes("Starting") && ${el("chatstate")}.textContent.includes("2 queued") && sent.length === 0 && space3d.agentFigure.children.some(c => c.isSprite && c.visible)`), "starting is visible and input is queued");
await shot("starting");
await ev("fake.state = 'ready'; fake.changed()");
ok(await ev("sent.join() === 'first'"), "busy between queued messages");
await ev("fake.state = 'ready'; fake.changed()");
ok(await ev("sent.join() === 'first,second'"), "queued messages arrive once in order");
await ev("fake.state = 'ready'; fake.changed()");
const hostile = '**Still Markdown** [unsafe](javascript:bad()) <i>raw</i> <img src="x" onerror="bad()">\n\n<script>bad()</script>';
await ev(`fake.messages.push({from:"agent", text:${JSON.stringify(hostile)}}); fake.changed()`);
ok(await ev(`${log}.querySelector("strong")?.textContent === "Still Markdown" &&
  !${log}.querySelector("script, a, [onerror], img, i")`), "chat renders Markdown without scripts, unsafe links, event handlers or raw HTML");
await ev("fake.state = 'offline'; fake.changed()");
ok(await ev(`${el("chatin")}.disabled && ${el("chatstate")}.textContent.includes("offline")`), "offline state");
await click("chatfold");
await ev(`window.note = tools.addObject({kind:"note",title:"A note", text:"before", position:[22,0,7]});
  tools.updateObject(note, {text:"after"})`);
ok(await ev(`${nodes}.at(-1).text === "after"`), "note tools");
const distance = "space3d.controls.target.distanceTo(space3d.objects.at(-1).position)";
const beforeFocus = await ev(distance);
await ev("tools.focus(note)");
ok(beforeFocus > 1 && await until(`${distance} < 0.01`, 5000), "focus moves the camera target to the note", [beforeFocus, await ev(distance)]);
await click("edit");
await click("undo");
ok(await ev(`${nodes}.at(-1).text === "before"`), "undo the note update");
await click("undo");
await click("edit");

await ev(`tools.updateObject(${plot}.id, { code: "print(42)" })`);
ok(await ev(`${plot}.text === "print(42)" && !${plot}.svg && !${plot}.output && !${plot}.scene`), "unrun code drops earlier output");
await click("edit");
await click("undo");
ok(await ev(`${plot}.svg === window.svg && !space3d.unsaved`), "undo restores the matching plot");
await click("edit");

// Watch the real worker terminate, not just a timer winning a race against it.
const slow = `window.before = space3d.frames; window.started = performance.now(); window.result = null;
  tools.run("while True:\\n    pass").then(r => { window.result = r; window.elapsed = performance.now() - started; }); true`;
await ev(`window.ended = 0; window.begun = 0; window.loop = null;
  const terminate = Worker.prototype.terminate, post = Worker.prototype.postMessage;
  Worker.prototype.terminate = function() { if (this === loop) ended++; return terminate.call(this); };
  Worker.prototype.postMessage = function(...args) {
    const m = args[0];
    if (m.code?.includes("while True")) {
      window.loop = this;
      this.addEventListener("message", ({data}) => { if (data.id === m.id && data.start) begun++; });
    }
    return post.apply(this, args);
  };
  ${slow}`);
// (elapsed ends when the page catches up after the deadline, so its upper bound leaves room for a loaded machine)
ok(await until("!!result", 70000) && await ev(`begun && ended && result.error && elapsed >= 29500 && elapsed < 60000 &&
  ${el("status")}.textContent.includes("Time limit (30 s)") && space3d.frames > before + 3`), "hard deadline, worker terminated and frames continued", await ev("({begun, ended, elapsed:window.elapsed, out:result?.out})"));
ok(await ev("tools.run('1/0').then(r => r.error)"), "worker reports a failed program");
ok(await ev("tools.run('print(42)').then(r => !r.error && r.out.trim() === '42')"), "another run works");
await ev(`window.ended = window.begun = 0; ${slow}`);
ok(await until("begun > 0"), "second loop started");
await click("edit");
await ev(`const pick = ${el("pick")}; pick.value = "n1"; pick.dispatchEvent(new Event("change"))`);
await click("delete");
ok(await until(`${nodes}.length === 1 && result?.error && ended && elapsed < 5000`), "deletion stops the worker", await ev("({ended,elapsed})"));
await click("undo");
await click("edit");
await ev(`window.ended = window.begun = 0; ${slow}`);
ok(await until("begun > 0"), "loop running before leaving");
await ev(`space3d.load({format:"sagebrush-space",version:1,nodes:[]})`);
ok(await until("fake.stopped && !space3d.agent && result?.error && ended && elapsed < 5000"), "leaving cancels the running job and retires the session", await ev("({ended,elapsed})"));
await click("agent");
ok(await ev(`space3d.agent.state === "ready" && !${el("chat")}.hidden`), "HUD starts the default session in another space");
await ev("window.started = performance.now()");
await ask("plot 11a modulo the primes up to 50");
ok(await until(`${ready} && ${last}.includes("14 primes")`, 60000), "skip the prime of bad reduction", await ev(last));
// Sage 10.10: (p, E.change_ring(GF(p)).cardinality(), E.ap(p)), p < 50, p != 11.
const reductions = [[2,5,-2],[3,5,-1],[5,5,1],[7,10,-2],[13,10,4],[17,20,-2],[19,20,0],
  [23,25,-1],[29,30,0],[31,25,7],[37,35,3],[41,50,-8],[43,50,-6],[47,40,8]];
ok(await ev(`${nodes}.length === 15 && ${JSON.stringify(reductions)}.every(([p,n,a],i) => {
  const nd = ${nodes}[i+1];
  return nd.svg && nd.text.includes("p = " + p) && nd.title === "11a mod " + p + ": " + n + " points, a_p = " + a;
})`), "14 computed plots with their counts and traces", { ms: await ev("Math.round(performance.now() - started)") });
await click("edit");
await click("undo");
ok(await ev(`!space3d.unsaved && !${nodes}.length`), "one undo removes the whole reduction request");
await click("redo");
await click("edit");
// A default program lives outside the layout until save. An agent edit and undo
// must preserve that program and its bindings in the same document.
await ev(`import("./space.js").then(({editorForTests}) => editorForTests.code(-1, {id:"@waves", text:"[1 2; 3 4]"}))`);
await ev(`space3d.startAgent().addObject({kind:"note",title:"Temp",text:"remove me"})`);
await click("edit");
await click("undo");
await click("save");
await fill(el("name"), "Patterns");
await click("apply");
ok(await until("!space3d.unsaved") && await ev(`(async () => {
  const ws = await (await import("/sagebrush-share-copy.js")).openWorkspace();
  const saved = JSON.parse(new TextDecoder().decode((await ws.readUpTo("/Patterns.space.json", 8<<20)).content));
  return saved.textures?.ground === "@waves" && saved.nodes.find(n => n.id === "@waves")?.text === "[1 2; 3 4]" &&
    !saved.nodes.some(n => n.title === "Temp");
})()`), "agent undo preserves edited default programs and bindings on disk");
// Start over with the points suggestion itself. No preliminary plot to undo.
await send("Page.navigate", { url: `http://127.0.0.1:${port}/space/?space=agent-lab.space.json` });
ok(await until(`location.search.includes("agent-lab") && space3d.agent?.messages.length === 1 && space3d.frames > 3`, 30000), "fresh demo");
await click("agent");
await ev(`[...${el("chatchips")}.children].find(b => b.textContent.includes("rational points")).click()`);
ok(await until(`${ready} && ${plot}?.svg && ${last}.includes("20 rational points")`, 40000), "points as the first request", await ev(last));
await click("edit");
await click("undo");
ok(await ev(`!space3d.unsaved && ${nodes}.length === 1`), "one undo after first points returns to the clean lab");
await click("edit");

const request = async text => {
  await ask(text);
  ok(await until(ready, 40000), text, await ev(last));
};
// Sage 10.10 resolves 11.a1 as 11a2. The demo accepts Cremona labels only.
for (const label of ["11.a1", "1001a", "11z1", "11 a"]) {
  const count = await ev(`${nodes}.length`);
  await request("plot " + label);
  ok(await ev(`${nodes}.length === ${count} && ${last}.includes("${label}") && ${last}.includes("Cremona")`), "refuse " + label + " by name");
}
await request("plot that curve");
ok(await ev(`${last}.includes("conductor is 389 and its rank is 2")`), "refusals leave the previous curve selected");
await click("edit");
await click("undo");
await click("edit");
await request("plot 11a1");
ok(await ev(`${nodes}.at(-1).text.includes("EllipticCurve('11a1')") && ${last}.includes("conductor is 11 and its rank is 0")`), "numbered Cremona label");
const undoRequest = async () => {
  await click("edit");
  await click("undo");
  await click("edit");
};
await undoRequest();
// Sage 10.10: integral affine coordinates in the sample. Read the labels on the displayed SVG.
const drawn = (label, count, pairs) => ev(`(() => {
  const n = ${nodes}.at(-1);
  return n.figure && n.text.includes("EllipticCurve('${label}')") && n.text.includes("E.gens()") &&
    n.svg?.match(/<circle [^>]*fill="red"/g)?.length === ${count} &&
    ${JSON.stringify(pairs)}.every(([x, y]) => n.svg?.includes("(" + x + ", " + y + ")"));
})()`);
await request("draw three rational points on 37a");
ok(await drawn("37a", 8, [[0,0], [0,-1], [1,0]]), "three means rational points, no complex surface");
await undoRequest();
for (const [label, count, pairs] of [["507a", 8, [[70,-542], [70,472]]], ["999a", 6, [[32,-188], [32,156]]]]) {
  await request("plot " + label);
  await request("Please draw some rational points on that curve");
  ok(await drawn(label, count, pairs), label + " shows the generator and its inverse", pairs);
  if (process.env.SPACE_SHOTS) {
    await until("space3d.objects.at(-1).scale.x === 1 && space3d.controls.target.distanceTo(space3d.objects.at(-1).position) < 0.01");
    await shot(label);
  }
  // (the curve is extended to reach its points: the curve path's right edge, in the SVG's own coordinates, is at or past
  //  the rightmost red point)
  const reach = await ev(`(() => {
    const doc = new DOMParser().parseFromString(${nodes}.at(-1).svg ?? "", "image/svg+xml");
    const curve = [...doc.querySelectorAll("path")].filter((p) => /^(darkgreen|#006400)$/i.test(p.getAttribute("stroke") ?? ""));
    const xs = curve.flatMap((p) => [...(p.getAttribute("d") ?? "").matchAll(/[ML](-?[0-9.]+) (-?[0-9.]+)/g)].map((m) => +m[1]));
    const cx = [...doc.querySelectorAll("circle")].filter((c) => /^(red|#ff0000)$/i.test(c.getAttribute("fill") ?? "")).map((c) => +c.getAttribute("cx"));
    return { curveRight: xs.length ? Math.max(...xs) : null, pointRight: cx.length ? Math.max(...cx) : null };
  })()`);
  ok(reach.curveRight !== null && reach.pointRight !== null && reach.curveRight >= reach.pointRight - 1, label + ": the curve reaches its rightmost rational point", reach);
  await undoRequest();
  // (one undo per request: the first undo removes only the points request, leaving the plot object without them)
  ok(await ev(`${nodes}.length === 2 && ${nodes}.at(-1).text.includes("EllipticCurve('${label}')") && !${nodes}.at(-1).text.includes("E.gens()")`), label + ": the first undo removes only the points request");
  await undoRequest();
  ok(await ev(`!space3d.unsaved && ${nodes}.length === 1`), label + " plot and points undo separately");
}
ok(!errors.length, "no page errors", errors);
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
