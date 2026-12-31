// ci: web-runner-sync.1 order=64 runner=bun chrome
// A chat nobody answers yet, on the new Agents page (page/no-agent.ts), in headless Chromium on the built page: no made-up
// answer; the empty chat says in one line how to start, with a press for each way; a message sent stays in the box, and the
// ways are shown; New agent and New chat show the first visit's own chat while it is the only one and unused; a note is kept, and the box says why it can't send; a chat the old page's stand-in answered is shown as
// it was and gets no more of it; an open model chosen, the line is gone; an agent connected, its bar
// covers nothing. The stand-in is there for tests on this device alone, and on the old page as before.
//   bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-no-agent.mjs
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { join } from "node:path";
import { check } from "../../host/test/kit.mjs";
import { startServe } from "../test-port.mjs";
import { browser, fakeAgent, pair } from "./a14-cases.mjs";

const { ok, done } = check("agents-no-agent");
let dist;
const port = await startServe(() => (dist = spawn("python3", [join(import.meta.dirname, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
let errors; // (the page's exceptions, for a run that stops)
const B = await browser({ args: ["--host-resolver-rules=MAP *.localhost 127.0.0.1"] });
try {
  const P = await B.tab();
  errors = async () => P.errors;
  const go = async (q, at = origin) => { await P.navigate(`${at}/agents/${q}`); await P.until(`document.readyState === "complete" && !!document.querySelector("#editor .mb") && document.body.classList.contains("ui-next") === !${/ui=classic/.test(q)} && !document.querySelector("#first-note")?.checkVisibility()`); };
  const seen = async (expr, ms = 10_000) => { try { await P.until(expr, ms); return true; } catch { return false; } };
  const text = (q) => P.ev(`(() => { const e = document.querySelector(${JSON.stringify(q)}); return e && e.getClientRects().length ? e.innerText.replace(/\\s+/g, " ").trim() : ""; })()`);
  const press = async (q) => {
    const [x, y] = await P.ev(`(() => { const r = document.querySelector(${JSON.stringify(q)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  };
  const write = (t) => P.draft(t);
  const enter = async () => { for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 }); };
  const entries = () => P.ev(`window.__sbChatStore.flush().then(() => window.__sbChatStore.read()).then((r) => r.threads.find((t) => t.id === r.current)?.entries.map((e) => e.kind + ":" + (e.text ?? "")) ?? [])`);
  const waysOpen = `!document.querySelector("#who-info").hidden && !!document.querySelector("#who-info .om-who-use")`;

  const PLACE = `document.querySelector("#editor textarea")?.placeholder || document.querySelector("#editor [data-placeholder]")?.dataset.placeholder`;
  const line = `document.querySelector("#empty-start").getClientRects().length > 0`;

  // ---- New agent on Home, New chat: the first visit's own chat while it is unused, never a second empty one
  const chats = () => P.ev(`window.__sbChatStore.flush().then(() => window.__sbChatStore.read()).then((r) => r.threads.map((t) => t.id))`);
  const inChat = `document.querySelector("#editor").checkVisibility() && !document.querySelector("#home").checkVisibility()`;
  await go("?ui=next");
  await P.ev(`(document.querySelector('#home [data-home="chat"]').click(), true)`);
  ok(await seen(inChat) && (await chats()).length === 1, "a first visit, New agent on Home: its chat is shown, the only one", await chats());
  await P.ev(`(document.querySelector("#new").click(), true)`);
  await new Promise((r) => setTimeout(r, 500));
  ok((await chats()).length === 1 && (await P.ev(`document.querySelectorAll("#threads .thread").length`)) === 1, "New chat, with that one unused: still the only one", await chats());
  await write("half a thought");
  await P.ev(`(document.querySelector("#new").click(), true)`);
  ok(await seen(`document.querySelectorAll("#threads .thread").length === 2`) && (await P.composer()) === "" && (await chats()).length === 2, "with words in its box: a new one, its box empty", [await chats(), await P.composer()]);
  await P.ev(`(document.querySelector("#threads .thread:not(.on)").click(), true)`);
  await seen(`document.querySelector("#editor").innerText.includes("half a thought") || document.querySelector("#editor textarea")?.value === "half a thought"`);
  ok((await P.composer()) === "half a thought", "…and the words are still in the first", await P.composer());

  // ---- one with somebody chosen for it isn't unused: a new chat's first message never goes to them
  {
    let asked = 0;
    const E = createServer((q, r) => { asked++; q.resume(); r.writeHead(500, { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }).end(); });
    await new Promise((r) => E.listen(0, "127.0.0.1", r));
    const openModel = { provider: "endpoint", base: `http://127.0.0.1:${E.address().port}/v1`, model: "tiny", name: "tiny" };
    const now = () => P.ev(`window.__sbChatStore.flush().then(() => window.__sbChatStore.read()).then((r) => ({ current: r.current, all: r.threads.map((t) => t.id) }))`);
    // (each a browser's first visit, its one chat as the picker leaves it; each address has a storage of its own)
    const first = async (name, chat, more = {}, q = "?ui=next") => {
      const at = `http://${name}.localhost:${port}`;
      await P.send("Page.navigate", { url: `${at}/agents/build.json` });
      await seen(`location.origin === ${JSON.stringify(at)} && document.readyState === "complete"`);
      await P.ev(`(() => { for (const [k, v] of Object.entries(${JSON.stringify({ "sagebrush-agents-preview-v1": JSON.stringify({ current: "c-one", threads: [{ id: "c-one", title: "New chat", artifacts: [], applied_seq: 0, closed: [], entries: [], ...chat }] }), ...more })})) localStorage.setItem(k, v); return true; })()`);
      await go(q, at);
    };
    const NEW = `(document.querySelector("#new").click(), true)`, AGENT = `(document.querySelector('#home [data-home="chat"]').click(), true)`;
    for (const [name, way, q, what] of [["new-chat", NEW, "?ui=next&chat=c-one", "New chat"], ["new-agent", AGENT, "?ui=next&home", "New agent on Home"], ["new-address", null, "?ui=next&new", "the address of a new chat"]]) {
      await first(name, { openModel }, {}, q);
      if (way) await P.ev(way);
      // (the first, with nothing in it, isn't listed any more)
      let a = await now(); for (let i = 0; i < 40 && a.all.length < 2; i++) { await new Promise((r) => setTimeout(r, 100)); a = await now(); }
      await write("for nobody yet");
      await enter();
      await new Promise((r) => setTimeout(r, 1200));
      const box = await P.composer(), who = await text("#who");
      ok(a.all.length === 2 && a.current !== "c-one" && asked === 0 && box === "for nobody yet" && who === "Choose an agent", `${what}, with a model chosen in the first: a chat of its own, and its message goes to nobody`, { a, asked, box, who });
      asked = 0;
    }
    await first("new-claude", {}, { "lp-chat-c-one": JSON.stringify({ agent: "claude" }) }, "?ui=next&chat=c-one");
    await P.ev(NEW);
    let c = await now(); for (let i = 0; i < 40 && c.current === "c-one"; i++) { await new Promise((r) => setTimeout(r, 100)); c = await now(); }
    ok(c.all.length === 2 && c.current !== "c-one", "…nor with Claude chosen in it", c);
    await first("new-plain", {}, {}, "?ui=next&chat=c-one");
    await P.ev(NEW);
    await new Promise((r) => setTimeout(r, 500));
    ok((await now()).all.join() === "c-one", "…and with nobody chosen it's still the one", await now());
    E.close();
  }

  // ---- a new chat
  await go("?ui=next&new");
  ok(await seen(line), "an empty chat: the line is there");
  ok((await text("#empty")) === "What should we work on? To start, use an open model in this browser.", "…says how to start, no host where the page offers none", await text("#empty"));
  // (…once the page knows that nobody does)
  await seen(`document.querySelector("#who").innerText.trim() === "Choose an agent"`);
  ok((await text("#who")) === "Choose an agent" && !/demo|scripted/i.test(await P.ev(`document.querySelector("main").innerText`)), "…the header too, and no demo is spoken of", await text("#who"));
  ok((await P.ev(PLACE)) === "Write a message…", "…the box names nobody", await P.ev(PLACE));
  await write("what is 2 + 2?");
  await enter();
  ok(await seen(waysOpen, 3000), "a message sent: the ways to an agent are shown");
  ok((await P.composer()) === "what is 2 + 2?" && (await entries()).length === 0, "…it stays in the box, and nothing is in the chat", [await P.composer(), await entries()]);
  await enter();
  ok(await P.ev(waysOpen), "…sent again: they stay shown");
  ok((await P.ev(`(() => { const s = document.querySelector("#send"); return [s.getAttribute("aria-disabled"), document.getElementById(s.getAttribute("aria-describedby"))?.textContent]; })()`)).join() === "true,To start, use an open model in this browser.", "…Send says it can't, and why", await P.ev(`document.querySelector("#send").outerHTML`));
  // (nothing comes later either: the stand-in's first words take well under a second)
  await new Promise((r) => setTimeout(r, 1500));
  ok((await P.ev(`document.querySelectorAll("#log .turn").length`)) === 0, "nobody answers it");

  // ---- the line's presses
  await P.ev(`(document.querySelector("#who").click(), true)`);
  await press("#empty-start button");
  ok(await seen(`[...document.querySelectorAll("dialog[open], [role=dialog]")].some((d) => /model/i.test(d.innerText))`), "the open models are chosen from the line");
  await go("?ui=next&new");
  await P.ev(`(localStorage.setItem("sb-hosts-preview", "1"), true)`);
  await go("?ui=next&new");
  await seen(line);
  ok((await text("#empty-start")) === "To start, add a computer or use an open model in this browser.", "where hosts are offered: the line has both", await text("#empty-start"));
  await press("#empty-start button");
  ok(await seen(`/^Connect a computer/.test(document.querySelector("dialog.sb-hosts-dlg[open]")?.innerText ?? "")`), "…and Connect a computer opens from it");
  await P.ev(`(document.querySelector("dialog.sb-hosts-dlg .sb-close").click(), true)`);

  // ---- a note, which needs nobody
  await P.ev(`(document.querySelector("#editor textarea")?.blur(), true)`);
  await write("a note to myself");
  await P.ev(`(document.querySelector("#note").click(), true)`);
  ok(await seen(`document.querySelectorAll("#log .user").length === 1`) && (await entries()).join() === "user:a note to myself", "a note is kept", await entries());
  ok((await text("#send-hint")) === "Nobody answers here yet. Choose an agent", "…and the box says why it can't send", await text("#send-hint"));
  await press("#send-hint-act");
  ok(await seen(waysOpen, 3000), "…with the ways to an agent, from there");

  // ---- a chat that the old page's stand-in answered
  const T = Date.parse("2026-12-20T10:00:00Z");
  const old = { id: "c-old", title: "Of the old page", artifacts: [], applied_seq: 0, closed: [], entries: [{ kind: "user", id: "u1", mode: "sent", text: "hello", time: T }, { kind: "turn", turn_id: "t1", answers: "u1", here: true, state: "completed", outcome: "completed", parts: [{ kind: "message", id: "m", revision: 1, text: "a canned answer", truncated: false }], tools: {}, attention: {}, started: T, finished: T + 900 }] };
  await P.ev(`(async () => { localStorage.setItem("sagebrush-agents-preview-v1", ${JSON.stringify(JSON.stringify({ current: "c-old", threads: [old] }))}); return true; })()`);
  await go("?ui=next&chat=c-old");
  ok(await seen(`document.querySelector("#log").innerText.includes("a canned answer")`) && /demo/.test(await text("#log .turn")), "a chat the old page's demo answered is there, still marked demo", await text("#log"));
  await write("and more?");
  await enter();
  ok(await seen(waysOpen, 3000) && (await P.composer()) === "and more?" && (await P.ev(`document.querySelectorAll("#log .turn").length`)) === 1, "…and it answers no more", [await P.composer(), await P.ev(waysOpen), await text("#log")]);

  // ---- an open model chosen: its chat
  await P.ev(`(async () => { const s = window.__sbChatStore; await s.flush(); return true; })()`);
  // (as the picker leaves it: the chat has its model)
  const model = { ...old, id: "c-om", title: "With a model", entries: [], openModel: { provider: "endpoint", base: "http://127.0.0.1:1/v1", model: "tiny", name: "tiny" } };
  await P.ev(`(async () => { localStorage.setItem("sagebrush-agents-preview-v1", ${JSON.stringify(JSON.stringify({ current: "c-om", threads: [old, model] }))}); return true; })()`);
  await go("?ui=next&chat=c-om");
  ok(await seen(`/tiny/.test(document.querySelector("#who").innerText)`) && !(await P.ev(`document.body.classList.contains("no-agent")`)) && /Ask anything/.test(await text("#empty")), "a chat with an open model: its name, no line, and it may be sent to", [await text("#who"), await text("#empty")]);

  // ---- an agent connected: what it may do here is said in a place of its own, wherever the page is
  await go("?ui=next&home");
  const A = fakeAgent({ name: "Claude" });
  try {
    await pair(P, A, origin, "page");
    const bar = (w, h) => P.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false }).then(() => P.ev(`new Promise((r) => setTimeout(() => {
      const b = document.querySelector(".sbag-bar"), q = b.getBoundingClientRect(), nav = document.querySelector("nav.side");
      const over = [...document.querySelectorAll("button, a, [contenteditable], textarea, .side-acct")].filter((e) => !b.contains(e) && !e.contains(b) && e.checkVisibility({ visibilityProperty: true })).filter((e) => { const x = e.getBoundingClientRect(); return x.width && x.left < q.right && x.right > q.left && x.top < q.bottom && x.bottom > q.top; }).map((e) => e.id || e.textContent.trim().slice(0, 40));
      r({ docked: b.classList.contains("docked"), at: b.parentElement.closest("#home") ? "Home" : nav.contains(b) ? "side" : b.parentElement.closest("#artifacts") ? "file" : b.parentElement.closest("main") ? "chat" : b.parentElement.tagName, seen: q.width > 40 && q.left >= 0 && q.right <= innerWidth, over });
    }, 400))`));
    await P.ev(`(document.querySelector("#brand").click(), true)`);
    await seen(`document.body.classList.contains("home-empty")`);
    for (const [w, h] of [[1400, 900], [390, 844]]) { const x = await bar(w, h); ok(x.docked && x.at === "Home" && x.seen && !x.over.length, `a connected agent, on Home, ${w} wide: what it may do is in Home's own row, over nothing`, x); }
    await bar(1400, 900);
    await P.ev(`(document.querySelector('#home [data-home="notebook"]').click(), true)`);
    await seen(`document.body.classList.contains("has-artifact") && !!document.querySelector("#artifacts iframe, #artifacts .cell, #artifacts .tab")`);
    const f = await bar(1400, 900);
    ok(f.docked && f.at === "side" && f.seen && !f.over.length, "…with a file open on its own: in the side panel, over nothing", f);
    // (a phone: no side panel beside the file)
    const n = await bar(390, 844);
    ok(n.docked && n.at === "file" && n.seen && !n.over.length, "…390 wide: in a row at the file's foot, over nothing", n);
    // (Files longer than the panel, scrolled to its end: Trash is the last thing in it, where the bar was)
    await P.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await P.send("Emulation.setTouchEmulationEnabled", { enabled: true });
    await P.ev(`(document.querySelector("#pane-side").click(), true)`);
    // (the files are folded till the person opens them)
    await P.ev(`(document.querySelector("#side-files.open") || document.querySelector("#side-files .sec-h").click(), true)`);
    await P.ev(`(() => { const dataTransfer = new DataTransfer(); for (let i = 0; i < 40; i++) dataTransfer.items.add(new File(["x"], "note-" + i + ".txt", { type: "text/plain" }));
      const place = [...document.querySelectorAll("#side-files-body .ft-row.ft-place")].find((r) => r.dataset.place === "browser");
      for (const type of ["dragenter", "dragover", "drop"]) place.dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true })); return true; })()`);
    const many = await seen(`document.querySelectorAll('#side-files-body .ft-row[data-path^="/note-"]').length >= 20`, 20000);
    await new Promise((r) => setTimeout(r, 400));
    const t = { many, ...(await P.ev(`(async () => { const b = document.querySelector("#side-files-body");
      for (let i = 0; i < 5; i++) { for (const e of [b, ...b.querySelectorAll("*")]) if (e.scrollHeight > e.clientHeight) e.scrollTop = e.scrollHeight; await new Promise((r) => setTimeout(r, 100)); }
      const row = [...b.querySelectorAll(".ft-row")].filter((r) => /Trash/.test(r.textContent)).at(-1), q = row.getBoundingClientRect(), hit = document.elementFromPoint(q.x + q.width / 2, q.y + q.height / 2);
      return { trash: [q.x, q.y, q.width, q.height].map(Math.round), pressed: row.contains(hit), hit: hit?.className, bar: !!hit?.closest(".sbag-bar") }; })()`)) };
    await P.send("Emulation.setTouchEmulationEnabled", { enabled: false });
    ok(many && t.pressed && !t.bar && t.trash[2] > 0, "…and with the side panel opened over it, a press on Trash is Trash's", t);
    await P.send("Emulation.clearDeviceMetricsOverride");
  } finally { A.stop?.(); }
  // (till the page knows that it's gone: one reloaded before that looks for its agent again, and the stand-in answers nothing
  //  in a page that had one)
  ok(await seen(`document.querySelector("#connect").textContent === "Connect Claude"`), "the agent stopped: the page says it isn't connected", await text("#who"));

  // ---- the stand-in: for tests on this device, and nowhere else on the new page
  const answers = async () => { await write("What can you do?"); await enter(); return seen(`document.querySelectorAll("#log .turn").length > 0`, 3000); };
  await go("?ui=next&new&speed=20");
  ok(await answers(), "asked for on this device (?speed=): the stand-in answers");
  await go("?new&speed=20", `http://site.localhost:${port}`);
  await P.ev(`(localStorage.setItem("sb-agent-demo", "1"), true)`);
  await go("?ui=next&new&speed=20", `http://site.localhost:${port}`);
  ok(!(await answers()) && (await P.composer()) === "What can you do?", "asked for on any other address: it doesn't");
  await go("?ui=classic&new");
  ok(await answers(), "the old page: it answers, as before");
  ok(P.errors.length === 0, "no exceptions on the page", P.errors);
} catch (e) {
  ok(false, "stopped", [String(e?.stack ?? e).slice(0, 300), await errors?.()]);
} finally {
  await B.close();
  dist?.kill("SIGKILL");
}
done();
