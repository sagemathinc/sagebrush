// ci: web-sync.10 order=52 chrome
// Claude's and Codex's Linux with My files at /cloud (web/agents/page/linux-cloud.ts, om/linux-cloud.ts, web/workspace/
// agent-frame-host.ts), end to end but for Linux itself: the built Agents page with My files on, in headless Chromiums of
// one account, the real /api/cloud/v1 in Miniflare, and a stand-in for the frame on the Linux origin that, at each turn,
// asks for the file operations the person's message lists, as the mounted file system does (its own side of that is
// test-linux-frame.mjs's):
//   - it reads a file another device made; what it writes is in My files, by that agent, and on the other device;
//   - what its programs wrote is there when the agent calls one of the page's tools;
//   - turned off by the site and on again, the new frame has them too;
//   - what the person changed meanwhile is never written over; their choice for the chat holds; nothing after the turn.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=chromium node web/cloud/sync/test-my-files-linux.mjs
import { createServer } from "node:http";
import { checks, PLACE, rig } from "./my-files-rig.mjs";

const A = "a9f1a9f1-0006-4a9f-8a9f-a9f1a9f1b006", J = JSON.stringify;
const { ok, done } = checks();

// ---- the stand-in frame: its handshake as the real one's; a turn's operations one after another, "$h" the last handle
const FRAME = `
let port, no = 0, turn = null, told = [];
const waits = new Map(), ask = (m, id) => new Promise((r) => { waits.set(id, r); port.postMessage(m); });
const file = (op, args, text) => { const id = ++no; return ask({ file: { id, op, args, ...(text !== undefined ? { body: new TextEncoder().encode(text) } : {}) } }, "f" + id); };
const report = (o) => fetch("/report", { method: "POST", body: JSON.stringify(o) });
async function run(t) {
  turn = t.id;
  const say = (draft) => port.postMessage({ event: { turn: t.id, draft } });
  say({ type: "turn_started" });
  const steps = JSON.parse(atob(/ops:([A-Za-z0-9+/=]+)/.exec(t.prompt)[1])), out = [];
  let h = 0;
  for (const [op, args, text] of steps) {
    if (op === "sleep") { await new Promise((r) => setTimeout(r, args)); continue; }
    if (op === "tell") { await report({ told: args }); continue; }
    if (op === "off") { port.postMessage({ off: { why: "off", text: "Turned off." } }); return; }
    if (op === "call") { const id = ++no; const r = await ask({ call: { id, chat: t.chat, actor: "agent:" + t.agent + "-in-browser", name: args.name, args: args.args } }, "c" + id); out.push(r.content.map((c) => c.text ?? "").join("")); continue; }
    const a = { ...args }; if (a.h === "$h") a.h = h;
    const r = await file(op, a, text);
    if (r.value?.h) h = r.value.h;
    out.push("code" in r ? r.code : "bytes" in r ? new TextDecoder().decode(r.bytes) : r.value);
  }
  say({ type: "text_delta", message: "m", revision: 1, text: "operations " + (window.n = (window.n ?? 0) + 1) + " done" });
  say({ type: "turn_finished", outcome: "completed" });
  await new Promise((r) => setTimeout(r, 100));
  const late = await file("stat", { path: "/cloud/My files" });
  await report({ out, late: late.code ?? "answered", told });
}
addEventListener("message", (e) => {
  if (e.source !== parent || !e.data?.connect || e.ports.length !== 1 || port) return;
  port = e.ports[0];
  port.onmessage = ({ data: m }) => {
    if (m.turn) void run(m.turn);
    else if (m.filed) waits.get("f" + m.filed.id)?.(m.filed);
    else if (m.result) waits.get("c" + m.result.id)?.(m.result);
    else if (m.mount) told.push(["mount", m.mount.on]);
    else if (m.grant) told.push(["grant", m.grant.instructions.includes("/cloud/My files"), m.grant.instructions.length]);
  };
  port.postMessage({ mount: { can: true } });
  port.postMessage({ ready: { v: 1, claude: "2.1.354", codex: "0.177.4" } });
});
parent.postMessage({ hello: { v: 1 } }, "*");`;
const ISO = { "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "require-corp", "cross-origin-resource-policy": "cross-origin" };
const reports = [], tells = [];
const linux = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    if (req.url === "/linux/frame") return res.writeHead(200, { "content-type": "text/html", ...ISO }).end(`<!doctype html><html><body><script src="/frame.js"></script></body></html>`);
    if (req.url === "/frame.js") return res.writeHead(200, { "content-type": "text/javascript", ...ISO }).end(FRAME);
    if (req.url === "/report") { const o = JSON.parse(body); (o.out ? reports : tells).push(o); return res.writeHead(200, ISO).end("{}"); }
    res.writeHead(404).end();
  });
});
await new Promise((r) => linux.listen(0, "127.0.0.1", r));
const got = async (list, n, what) => { for (const t = Date.now(); Date.now() - t < 60_000; ) { if (list.length >= n) return list[n - 1]; await new Promise((r) => setTimeout(r, 50)); } throw new Error("nothing came from the frame: " + what); };

try {
  const r = await rig({ account: A, n: 2, built: true });
  try {
    const W = "window.__pageFiles.w", [a, b] = [await r.tab(0), await r.tab(1)], M = "/cloud/My files";
    const put = (P, p, t) => P.ev(`${W}.putFile(${J(p)}, new TextEncoder().encode(${J(t)})).then(() => true)`);
    const text = (P, p) => P.ev(`${W}.read(${J(p)}).then((r) => new TextDecoder().decode(r.content), () => null)`);
    const has = (P, p, t) => P.until(`${W}.read(${J(p)}).then((r) => new TextDecoder().decode(r.content) === ${J(t)}, () => false)`, 30000);
    await put(a, "/data/points.csv", "x,y\n1,2\n");
    await has(b, "/data/points.csv", "x,y\n1,2\n");
    // (Claude in the browser, its frame this machine's: chosen before the page loads, as a person's last choice is kept)
    await b.send("Page.setBypassCSP", { enabled: true });
    await b.ev(`(localStorage.setItem("lp-linux-origin", ${J(`http://localhost:${linux.address().port}`)}), localStorage.setItem("lp-agent", "claude"), true)`);
    await b.send("Page.reload");
    await new Promise((x) => setTimeout(x, 500));
    await b.until(`document.readyState === "complete" && !!document.querySelector("#editor .mb") && !!document.getElementById("lp-term-btn") && (${PLACE})?.line === "saved"`, 60000);
    /** The person sends a message, whose turn does `steps`: what each was answered. */
    const send = async (steps) => {
      // (the composer is drawn anew as an answer ends)
      await b.until(`!!document.querySelector("#editor textarea, #editor .mb-block")`);
      if (!(await b.ev(`!!document.querySelector("#editor textarea")`))) {
        const [x, y] = await b.ev(`(() => { const r = document.querySelector("#editor .mb-block").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
        for (const type of ["mousePressed", "mouseReleased"]) await b.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
        await b.until(`!!document.querySelector("#editor textarea")`);
      }
      await b.ev(`document.querySelector("#editor textarea").focus()`);
      await b.send("Input.insertText", { text: "ops:" + Buffer.from(J(steps)).toString("base64") });
      for (const type of ["keyDown", "keyUp"]) await b.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", modifiers: 8, windowsVirtualKeyCode: 13 });
    };
    const run = async (steps) => { const n = reports.length + 1; await send(steps); const x = await got(reports, n, "turn " + n); await b.until(`document.querySelector("#stop").hidden`, 20000); return x; };
    const P = (p) => ({ path: M + p }), OPEN = (p, write, trunc = false) => ["open", { ...P(p), write, trunc }];

    let t = await run([["list", { path: "/cloud" }], ["stat", P("/data/points.csv")], OPEN("/data/points.csv", false), ["read", { h: "$h", pos: 0, max: 100 }], ["close", { h: "$h" }]]);
    ok(J(t.out[0]) === J([{ name: "My files", folder: true }]) && t.out[1].size === 8 && t.out[1].ro === false && t.out[3] === "x,y\n1,2\n", "a file another device made: listed, measured and read below /cloud", t);
    ok(J(t.told.at(-1)) === J(["mount", true]) && t.told.some((x) => x[0] === "grant" && x[1] && x[2] <= 16384), "Linux is told it is there, and the agents where, in what the frame takes", t.told);
    ok(t.late === "EACCES", "once the turn is over: refused", t.late);

    t = await run([["create", P("/made.txt")], ["write", { h: "$h", pos: 0 }, "from Linux\n"], ["close", { h: "$h" }], ["call", { name: "read", args: { path: "browser:/made.txt" } }],
      OPEN("/data/points.csv", true), ["write", { h: "$h", pos: 8 }, "3,4\n"], ["close", { h: "$h" }], ["remove", P("/data/points.csv")]]);
    ok(/from Linux/.test(t.out[3]), "what a program just wrote is there for the page's own tools", t.out[3]);
    ok(t.out.at(-1) === "EACCES", "what was there before isn't removed", t.out);
    await has(b, "/data/points.csv", "x,y\n1,2\n3,4\n");
    await has(a, "/data/points.csv", "x,y\n1,2\n3,4\n"); await has(a, "/made.txt", "from Linux\n");
    ok(true, "what it wrote is on the other device");
    const by = await b.ev(`(async () => { const h = await ${W}.history("/data/points.csv"); return JSON.stringify(h); })()`).catch((e) => String(e));
    ok(/claude-in-browser/.test(by), "…and the history of the file it changed says it's by Claude in the browser", by);

    // ---- the person changes the file while the agent writes it
    const n = reports.length + 1, k = tells.length + 1;
    await send([OPEN("/made.txt", true, true), ["write", { h: "$h", pos: 0 }, "the agent's\n"], ["tell", "written"], ["sleep", 1500], ["close", { h: "$h" }]]);
    await got(tells, k, "written");
    await put(b, "/made.txt", "the person's\n");
    await got(reports, n, "the turn with a change"); await b.until(`document.querySelector("#stop").hidden`, 20000);
    await has(b, "/made (from Linux).txt", "the agent's\n");
    ok((await text(b, "/made.txt")) === "the person's\n" && /made\.txt was changed while the agent wrote it/.test(await b.ev(`document.querySelector("#toast")?.textContent ?? ""`)), "the person's change stays, what the agent wrote is beside it, and they are told", [await text(b, "/made.txt"), await b.ev(`document.querySelector("#toast")?.textContent`)]);

    // ---- the site says no to the frame, and yes when asked again: another frame, told the same, and its turns have the files
    const AGAIN = `[...document.querySelectorAll("button")].find((x) => x.textContent === "Try again" && x.checkVisibility())`;
    await send([["off"]]);
    await b.until(`!!${AGAIN} && !document.querySelector("iframe[src*='/linux/frame']")`, 20000);
    await b.ev(`(${AGAIN}.click(), true)`);
    await b.until(`!${AGAIN} && !!document.getElementById("lp-term-btn")`, 20000);
    t = await run([["stat", P("/made.txt")]]);
    ok(t.out[0].size === 13 && J(t.told.filter((x) => x[0] === "mount")) === J([["mount", true]]), "turned off and on again: the new Linux has the files too, told so once", t);

    // ---- the person's choice for the chat
    const chat = await b.ev(`document.querySelector("#threads .thread.on").dataset.thread`), may = (l) => b.ev(`(localStorage.setItem("sb-may-use:" + ${J(chat)}, ${J(J({ at: { browser: l } }))}), true)`);
    await may("read");
    t = await run([["stat", P("/made.txt")], OPEN("/made.txt", false), ["read", { h: "$h", pos: 0, max: 100 }], OPEN("/made.txt", true, true), ["create", P("/no.txt")]]);
    ok(t.out[0].ro === true && t.out[2] === "the person's\n" && t.out[3] === "EACCES" && t.out[4] === "EACCES", "only read for the chat: read, and not written", t.out);
    await may("off");
    t = await run([["list", { path: "/cloud" }], ["stat", P("/made.txt")], OPEN("/made.txt", false)]);
    ok(J(t.out) === J([[], "EACCES", "EACCES"]) && (await text(b, "/no.txt")) === null, "off for the chat: nothing is there", t.out);
  } finally { await r.close(); }
} catch (e) {
  console.error(e);
  ok(false, "the run threw: " + String(e?.message ?? e).slice(0, 300) + " " + J([reports.at(-1), tells.at(-1)]).slice(0, 700));
}
linux.closeAllConnections();
linux.close();
done();
