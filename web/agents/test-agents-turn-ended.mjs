// ci: web-hosts.1 order=69 runner=bun chrome
// Where and why an agent stopped. Two paired hosts and stand-in programs in headless Chrome.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-turn-ended.mjs
import { spawn } from "node:child_process";
import { chmodSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startHost } from "../../host/test/host-yes.mjs";
import { check, tempHome, until } from "../../host/test/kit.mjs";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";
import { hears } from "../../host/test/told.mjs";

const here = dirname(fileURLToPath(import.meta.url)), STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname, js = JSON.stringify;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** `run(K)`, then everything is stopped. */
async function rig(suite, run) {
  const { ok, done } = check(suite);
  let dist;
  const port = await startServe(() => (dist = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
  const site = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 60, fetch: async (r) => {
    const u = new URL(r.url);
    if (u.pathname === "/api/share/me") return Response.json({ account_id: "acct-1", name: "Ada", email: "ada@example.com", usage: 0, limits: null });
    const a = await fetch(`http://127.0.0.1:${port}${u.pathname}${u.search}`), headers = new Headers(a.headers);
    for (const h of ["content-encoding", "content-length", "transfer-encoding"]) headers.delete(h);
    return new Response(a.body, { status: a.status, headers });
  } });
  const origin = `http://127.0.0.1:${site.port}`, home = tempHome(`sb-${suite}-`);
  chmodSync(join(STUBS, "claude"), 0o755);
  process.env.STUB_LOG = join(home, "stub.log");
  // (the stand-in keeps its sessions there, never with those of whoever runs this)
  process.env.CLAUDE_CONFIG_DIR = join(home, "claude-config");
  process.env.STUB_OUT = join(home, "out");
  process.env.STUB_DOWN = join(home, "down");
  const start = (name, port = 0) => startHost({ dir: join(home, name), name, home, work: join(home, `${name}-w`), port, origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: null }, log: () => {} });
  const H1 = start("lite"), H2 = start("big-server"), stopped = new Set(), B = await browser();
  try {
    const P = await B.tab(), seen = async (expr, ms = 10_000) => { try { await P.until(expr, ms); return true; } catch { return false; } };
    B.handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Page.javascriptDialogOpening") void P.send("Page.handleJavaScriptDialog", { accept: true }); });
    const K = {
      ok, P, B, H1, H2, origin, seen, start,
      stop: async (H) => { stopped.add(H); await H.stop(); },
      chat: (H, title) => H.chats.create("claude", title).id,
      shot: async (name) => { if (process.env.SHOTS) { await sleep(250); writeFileSync(join(process.env.SHOTS, `${name}.png`), Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64")); } },
      size: (width, height, mobile = false) => P.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile }),
      async pair(H) {
        const q = new URLSearchParams(String(H.transport.pairing().query)); q.delete("relay");
        await P.navigate(`${origin}/agents/?speed=20&n=${Math.random()}#${q}`);
        await P.until(`!!document.querySelector("dialog[open] .sb-yes")`);
        await P.ev(`(document.querySelector("dialog[open] .sb-yes").click(), true)`);
        await P.until(`!!document.querySelector('#threads .thost[data-key="host:${H.transport.keys.id}"] .conn.on')`, 20_000);
      },
      row: (id) => `#threads .thread[data-thread="${id}"]`,
      /** the middle of an element, in the window */
      at: (sel) => P.ev(`(() => { const e = document.querySelector(${js(sel)}); e.scrollIntoView({ block: "nearest" }); const r = e.getBoundingClientRect(); return { x: Math.round(r.left + Math.min(r.width / 2, 60)), y: Math.round(r.top + r.height / 2) }; })()`),
      mouse: (type, p, more = {}) => P.send("Input.dispatchMouseEvent", { type, x: p.x, y: p.y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, ...more }),
    };
    await P.navigate(`${origin}/agents/?speed=20&setup=1`);
    await P.ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
    await run(K);
    ok(!P.errors.length, "no error on the page", P.errors);
  } catch (e) { ok(false, `it ran to its end: ${e.stack}`); }
  await B.close();
  for (const H of [H1, H2]) if (!stopped.has(H)) H.stop();
  site.stop(true); dist.kill();
  done();
}

await rig("agents-turn-ended", async (K) => {
  const { ok, P, H1, H2, seen } = K, js = JSON.stringify;
  const relay = K.chat(H1, "Relay tests"), docs = K.chat(H1, "The manual"), far = K.chat(H2, "Upgrade the kernels");
  // (nothing goes on by itself till the end: TE-again)
  for (const H of [H1, H2]) H.chats.times.waits = [];
  let n = 0;
  const say = async (H, chat, text) => { const ends = () => H.chats.get(chat).after(0, 100_000).filter((e) => e.params.event?.type === "turn_finished").length, k = ends(); H.chats.send(chat, { id: `p${++n}`, text }); await until(() => ends() > k && !H.chats.isRunning(chat), 15_000); };
  const texts = (H, chat, author) => H.chats.get(chat).after(0, 100_000).filter((e) => e.method === "chat.message" && e.params.author === author).map((e) => e.params.text);
  await K.pair(H1); await K.pair(H2);
  const row = (id) => `document.querySelector(${js(K.row(id))})`, mark = (id) => `(${row(id)}?.querySelector(".tstop")?.title ?? "")`, words = (id) => `(${row(id)}?.querySelector(".tstopped")?.textContent ?? "")`;
  const shown = (id) => P.ev(`(${row(id)}.click(), true)`), last = `[...document.querySelectorAll("#log .turn")].at(-1)`, buttons = `[...(${last}?.querySelectorAll("button.retry") ?? [])].map((b) => b.textContent).join()`;
  const click = async (sel) => {
    // (once it stands still: after the window's size changed it moves for a moment)
    let was = ""; await until(async () => { const now = await P.ev(`(() => { const r = document.querySelector(${js(sel)})?.getBoundingClientRect(); return r ? [r.x, r.y, r.width, r.height, scrollY].join() : ""; })()`), same = now !== "" && now === was; was = now; if (!same) await new Promise((r) => setTimeout(r, 60)); return same; }, 5000);
    const p = await K.at(sel); await K.mouse("mousePressed", p); await K.mouse("mouseReleased", p); };

  // ---- stop in the second of two steps, leaving them folded
  await P.until(row(docs)); await shown(docs);
  H1.chats.send(docs, { id: "two", text: "do:run-60,run-30000 Check both commands" });
  await P.until(`${last}?.querySelectorAll(".tool").length === 2`);
  H1.chats.interrupt(docs); await until(() => !H1.chats.isRunning(docs));
  await P.until(`${last}?.innerText.includes("You stopped this turn")`);
  const folded = await P.ev(`${last}.querySelector(".steps > summary")?.textContent`);
  ok(folded?.includes("2 steps, 1 stopped") && !folded.includes("unknown"), "TE-stop-folded: the summary also counts the stopped command", folded);

  // ---- a passing fault, on the other host, in a chat nobody looks at
  await seen(`${row(docs)} && ${row(far)}`); await shown(docs);
  // The program begins the work, then fails. The provider is back by the time Go on repeats the request.
  writeFileSync(process.env.STUB_DOWN, "");
  await say(H2, far, "hold then rebuild the kernels");
  rmSync(process.env.STUB_DOWN);
  ok(await seen(`${mark(far)} === "Stopped: the provider was overloaded" && ${words(far)} === "overloaded"`), "TE-row: its row in the list says that it stopped, and why", await P.ev(`${row(far)}.outerHTML`));
  ok(await P.ev(`${mark(docs)} === "" && ${mark(relay)} === ""`), "…and no other's");
  const side = `[...document.querySelectorAll("button")].find((b) => /^Activity: /.test(b.title))`;
  ok(await seen(`/\\b1 stopped\\b/.test(${side}?.title ?? "")`), "TE-activity: Activity's button counts it", await P.ev(`${side}?.title`));
  await P.ev(`(${side}.click(), true)`);
  ok(await seen(`/^Upgrade the kernelsStopped: the provider was overloaded, .*, on big-serverOpen$/.test(document.querySelector('[data-stopped="${far}"]')?.textContent ?? "")`), "…its window lists it", await P.ev(`document.querySelector('[data-stopped="${far}"]')?.textContent`));
  await K.shot("te-activity");
  await P.ev(`(document.querySelector('[data-stopped="${far}"] button').click(), true)`);
  ok(await seen(`${row(far)}.classList.contains("on") && ${buttons} === "Go on"`), "TE-goon: …and opens its chat, where Go on is under the error, and no Retry beside it", await P.ev(buttons));
  await K.shot("te-chat");
  await click(`#log [data-go-on]`);
  ok(await until(() => texts(H2, far, "person").at(-1) === "Go on. Your last turn was cut short.", 5000) && await seen(`${mark(far)} === "" && ${words(far)} === "" && !document.querySelector('[data-stopped]')`), "…pressed: the agent is asked to go on, and nothing says stopped any more", texts(H2, far, "person"));
  await until(() => !H2.chats.isRunning(far), 10_000);
  const next = JSON.parse(readFileSync(process.env.STUB_LOG + ".told", "utf8").trim().split("\n").at(-1)).text;
  ok(next.split("hold then rebuild the kernels").length === 2 && next.includes("Go on. Your last turn was cut short."), "TE-request: the recovered provider receives the task once", next.slice(-350));
  await say(H1, relay, "do:step,filter Test the relay");
  ok(await seen(`${mark(relay)} === "Stopped: flagged by the provider"`) && !(await P.ev(`!!document.querySelector("#threads .asks-h")`)), "TE-filter: flagged once: its row says so");
  await shown(docs); await say(H1, relay, "do:step,filter Once more");
  const inbox = `(document.querySelector('#threads .asks-row[data-asks="${relay}"]')?.textContent ?? "")`;
  ok(await seen(`/^The provider's filter stopped it twice in a row\\. Look at its chat\\./.test(${inbox}) && document.querySelector("#threads .asks-n").textContent === "1"`), "TE-twice: twice in a row: it's among those that wait for the person", await P.ev(inbox));
  await K.shot("te-twice");
  // ---- its context cleared, for it to go on
  await shown(relay); const box = `${last}?.querySelector(".turn-afresh")`, upTo = H1.chats.get(relay).last;
  ok(await seen(`/If it does so again, something earlier/.test(${box}?.innerText ?? "") && !${box}.querySelector("input").checked`), "TE-afresh: under a refused turn, a way on: its context cleared, without its last message unless the person says so", await P.ev(`${last}?.innerText`));
  await click(`#log .turn-afresh input`); H1.chats.set(relay, { title: "Relay tests again" }); await seen(`${row(relay)}.innerText.includes("Relay tests again")`);
  ok(await seen(`${box}?.querySelector("input").checked`), "…what they chose stays as the chat is drawn again");
  await K.shot("te-afresh"); await K.size(390, 844, true); await seen(`(() => { const b = ${box}, r = b?.getBoundingClientRect(); return !!r && r.right <= innerWidth && b.scrollWidth <= b.clientWidth; })()`); await K.shot("te-afresh-phone");
  ok(await P.ev(`(() => { const b = ${box}, r = b?.getBoundingClientRect(); return !!r && r.width > 0 && r.right <= innerWidth && b.scrollWidth <= b.clientWidth; })()`), "…and it fits a phone"); await K.size(1280, 900);
  await click(`#log .turn-afresh input`); await click(`#log [data-afresh]`);
  ok(await until(() => H1.chats.get(relay).after(upTo, 1000).some((e) => e.method === "chat.cleared") && !H1.chats.isRunning(relay), 8000) && await seen(`/Context cleared[^]*Its agent goes on with an empty context/.test(document.querySelector("#log").innerText) && !document.querySelector("#log .turn-afresh") && ${mark(relay)} === "" && ${inbox} === ""`), "TE-afresh-on: pressed: the chat stays, a line says that it was cleared, its agent goes on, and nothing waits for the person", await P.ev(`document.querySelector("#log").innerText.slice(-600)`));
  // ---- …or it goes back to before what was refused
  const index = K.chat(H1, "The index"); await say(H1, index, "remember fern"); await say(H1, index, "poison the index"); await shown(index);
  ok(await seen(`${box}?.querySelector("[data-go-back]")?.textContent === "Go back to before this" && ${box}.querySelector("summary").textContent === "Or clear its context" && !${box}.querySelector("details").open && ${box}.querySelector("details [data-afresh]") && [...${box}.querySelector(".retry-row").children].map((b) => b.textContent).join() === "Go back to before this,Retry"`), "TE-back: under a refused turn that has one before it that ended well: back to that, first in the one row of buttons; clearing is in a fold", await P.ev(`${last}?.innerText`));
  await K.shot("te-back"); await click(`#log .turn-afresh summary`); await seen(`${box}.querySelector("details").open`); H1.chats.set(index, { title: "The index again" }); await seen(`${row(index)}.innerText.includes("The index again")`);
  ok(await P.ev(`${box}.querySelector("details").open`), "…and stays open as the chat is drawn again"); await K.size(390, 844, true); await new Promise((r) => setTimeout(r, 300)); await K.shot("te-back-phone");
  ok(await P.ev(`(() => { const b = ${box}, r = b?.getBoundingClientRect(); return !!r && r.width > 0 && r.right <= innerWidth && b.scrollWidth <= b.clientWidth; })()`), "…and it fits a phone"); await K.size(1280, 900);
  await click(`#log [data-go-back]`);
  ok(await until(() => H1.chats.get(index).after(0, 1000).some((e) => e.method === "chat.back"), 8000) && await seen(`/The agent's context is back to .*: it doesn't know what came after\\. Files are as they were left\\./.test(document.querySelector("#log").innerText) && !document.querySelector("#log .turn-afresh") && ${mark(index)} === ""`), "TE-back-on: pressed: a line says to when it went back, and nothing says stopped any more", await P.ev(`document.querySelector("#log").innerText`));
  await K.shot("te-back-on"); await say(H1, index, "what fruit");
  ok(await seen(`/fern/.test(${last}?.innerText ?? "")`), "…and it knows what was said before", await P.ev(`${last}?.innerText`));
  // ---- …also while the next message runs already, and another waits
  {
    const barn = K.chat(H1, "The barn"), gate = join(dirname(process.env.STUB_LOG), "gate-barn"), ofBarn = () => H1.chats.list().find((c) => c.id === barn), wentBack = () => H1.chats.get(barn).after(0, 100_000).filter((e) => e.method === "chat.back").length;
    await say(H1, barn, "remember plum"); await say(H1, barn, "poison the barn"); await shown(barn);
    await seen(`!!${box}?.querySelector("[data-go-back]")`);
    H1.chats.send(barn, { id: "barn-1", text: "do:gate-barn" }); await until(() => H1.chats.isRunning(barn)); H1.chats.send(barn, { id: "barn-2", text: "what fruit" });
    const its = `document.querySelector('#log .turn-afresh')`, at = `[...document.querySelectorAll("#log .turn")].indexOf(${its}?.closest(".turn"))`;
    ok(await seen(`document.querySelectorAll("#log .turn").length === 3 && document.querySelectorAll("#log .turn-afresh").length === 1 && ${at} === 1 && ${its}.querySelector("[data-go-back]")?.textContent === "Go back to before this" && ${its}.querySelectorAll("button").length === 1`), "TE-behind: a turn runs behind the refused one: that one still has the way back, and no other button", await P.ev(`document.querySelector("#log").innerText`));
    await K.shot("te-behind"); await click(`#log [data-go-back]`);
    ok(await seen(`!${its}?.querySelector("button") && ${its}?.querySelector(".back-soon")?.textContent === "Goes back when the running turn ends, unless it's answered"`) && ofBarn().running && !wentBack(), "TE-behind-soon: pressed: words in the button's place, and what runs isn't cut off", await P.ev(`${its}?.innerText`));
    await K.shot("te-behind-soon");
    for (const w of [390, 223]) { await K.size(w, 844, true); await sleep(300); ok(await P.ev(`(() => { const b = ${its}, r = b?.getBoundingClientRect(); return !!r && r.width > 0 && r.right <= innerWidth && b.scrollWidth <= b.clientWidth; })()`), `…and it fits ${w} px`); await K.shot(`te-behind-soon-${w}`); }
    await K.size(1280, 900); writeFileSync(gate, "");
    ok(await until(() => wentBack() === 1 && !H1.chats.isRunning(barn) && !ofBarn().queued, 15_000) && await seen(`!${its} && /The agent's context is back to /.test(document.querySelector("#log").innerText) && /plum/.test(${last}?.innerText ?? "")`), "TE-behind-on: that turn has ended: the agent went back, once, and then had the message that waited", await P.ev(`document.querySelector("#log").innerText`));
  }
  // ---- a button or a line of a turn pressed while that turn changes: it's drawn anew once the press is over
  {
    let k = 0;
    const key = (type, name, code, n, more = {}) => P.send("Input.dispatchKeyEvent", { type, key: name, code, windowsVirtualKeyCode: n, ...more });
    const finger = (type, touchPoints) => P.send("Input.dispatchTouchEvent", { type, touchPoints });
    const DOWN = { mouse: (at) => K.mouse("mousePressed", at), touch: (at) => finger("touchStart", [at]), shift: async (at) => { await key("rawKeyDown", "Shift", "ShiftLeft", 16, { modifiers: 8 }); await K.mouse("mousePressed", at, { modifiers: 8 }); },
      space: async (_at, sel) => { await P.ev(`(document.querySelector(${js(sel)}).focus({ preventScroll: true }), true)`); await key("keyDown", " ", "Space", 32, { text: " " }); } };
    const UP = { mouse: (at) => K.mouse("mouseReleased", at), touch: () => finger("touchEnd", []), shift: (at) => K.mouse("mouseReleased", at), space: () => key("keyUp", " ", "Space", 32) };
    const fresh = async () => { const id = K.chat(H1, `Pressed ${++k}`); await P.until(row(id)); await shown(id); await P.until(`${row(id)}.classList.contains("on")`); return id; };
    const send = (id, text) => H1.chats.send(id, { id: `late${++k}`, text });
    const gate = () => { const name = `gate-p${++k}`; return { name, open: () => writeFileSync(join(dirname(process.env.STUB_LOG), name), "") }; };
    await P.ev(`(window.__copied = [], navigator.clipboard.writeText = async (t) => { window.__copied.push(t); }, true)`);
    for (const how of ["mouse", "touch", "space", "shift"]) {
      const id = await fresh(), g = gate(), sel = "#log .turn > .copy-msg", words = `/what comes next[^]*what comes next/.test(${last}.innerText)`;
      send(id, `do:say-50,${g.name},say-5000 Words`);
      await P.until(`/what comes next/.test(${last}?.innerText ?? "") && !!document.querySelector(${js(sel)})`);
      const at = await K.at(sel); await P.ev(`(window.__copied.length = 0, true)`);
      await K.mouse("mouseMoved", at, { button: "none", buttons: 0 });
      await DOWN[how](at, sel); g.open(); await sleep(150);
      if (how === "shift") await key("keyUp", "Shift", "ShiftLeft", 16);
      await sleep(700);
      const before = await P.ev(words); await UP[how](at);
      const got = await seen(`window.__copied.length === 1`, 2500), after = await seen(words, 3000);
      ok(!before && got && after, `TP-${how}: a button pressed as its turn goes on does what it says, and then the turn is drawn`, { before, got, after });
      H1.chats.interrupt?.(id);
    }
    // (tapped, and pressed again before that tap's time is over: held till it's let go, too)
    {
      const id = await fresh(), g = gate(), sel = "#log .turn > .copy-msg", words = `/what comes next[^]*what comes next/.test(${last}.innerText)`;
      send(id, `do:say-50,${g.name},say-5000 Words`);
      await P.until(`/what comes next/.test(${last}?.innerText ?? "") && !!document.querySelector(${js(sel)})`);
      const at = await K.at(sel); await P.ev(`(window.__copied.length = 0, true)`);
      await DOWN.touch(at); await UP.touch(); await sleep(150); const first = await P.ev(`window.__copied.length`);
      await DOWN.touch(at); await sleep(400); g.open(); await sleep(600);
      const before = await P.ev(words); await UP.touch();
      ok(first === 1 && !before && await seen(`window.__copied.length === 2`, 2500) && await seen(words, 3000), "TP-twice: a button tapped twice, the turn going on during the second", { first, before, copied: await P.ev(`window.__copied.length`) });
      H1.chats.interrupt?.(id);
    }
    // (Retry, which is Go on once its host has said how the turn ended: nothing is sent by it)
    for (const how of ["mouse", "touch", "space"]) {
      const id = await fresh(), sel = "#log [data-retry=same]", kept = [];
      const heard = hears(H1.transport, (m, p, send) => { if (m === "chat.list") { kept.push(send); return false; } });
      send(id, "do:network Late line");
      await P.until(`!!document.querySelector(${js(sel)}) && !/Stopped:/.test(${last}.innerText)`);
      const at = await K.at(sel); await DOWN[how](at, sel);
      heard(); for (const send of kept) send();
      await seen(`${mark(id)} !== ""`); await sleep(300);
      const still = await P.ev(buttons); await UP[how](at);
      const now = await seen(`${buttons} === "Go on"`, 3000); await sleep(600);
      ok(still === "Retry" && now && texts(H1, id, "person").length === 1, `TP-gone-${how}: one that isn't there any more by then does nothing`, { still, now: await P.ev(buttons), said: texts(H1, id, "person") });
    }
    // (the line that says what it's at, its turn over by then)
    for (const what of ["run", "think"]) {
      const id = await fresh(), sel = "#log [data-now]";
      send(id, `do:${what}-1200 Live`); await P.until(`!!document.querySelector(${js(sel)})`);
      const at = await K.at(sel); await DOWN.mouse(at); await until(() => !H1.chats.isRunning(id), 5000); await sleep(400); await UP.mouse(at);
      ok(await seen(`!${last}.querySelector("[data-now]") && !!${last}.querySelector("details[open]")`, 3000), `TP-live-${what}: the line of a running step opens it, also when the turn has ended meanwhile`, await P.ev(`${last}.innerHTML.slice(0, 900)`));
    }
    // (another turn meanwhile: this one is as it was, and so is where the keyboard is)
    const id = await fresh(), more = "#log .turn .code-more", focus = `(document.activeElement?.textContent ?? "")`;
    await say(H1, id, `Code\n\`\`\`\n${Array.from({ length: 24 }, (_, i) => `line ${i}`).join("\n")}\n\`\`\``);
    await P.until(`!!document.querySelector(${js(more)})`); await P.ev(`(document.querySelector(${js(more)}).click(), true)`);
    await DOWN.space(null, more); await say(H1, id, "Another"); await sleep(300); await UP.space();
    const folded = await seen(`/^Show all/.test(${focus})`, 2000); await DOWN.space(null, more); await UP.space();
    ok(folded && await seen(`${focus} === "Show less"`, 2000), "TP-focus: another turn meanwhile leaves the keyboard where it is", await P.ev(focus));
    // (its own turn drawn anew: between coming to the button and the press, and while it's pressed)
    {
      const id = await fresh(), g1 = gate(), g2 = gate(), words = (n) => `${last}.innerText.split("what comes next").length > ${n}`;
      send(id, `do:say-50,${g1.name},say-50,${g2.name},say-5000 Words`); await P.until(`!!${last} && ${words(1)}`);
      H1.chats.send(id, { id: `late${++k}`, text: `Code\n\`\`\`\n${Array.from({ length: 24 }, (_, i) => `line ${i}`).join("\n")}\n\`\`\``, steer: true });
      await P.until(`!!document.querySelector(${js(more)})`); await P.ev(`(document.querySelector(${js(more)}).focus({ preventScroll: true }), window.__more = document.activeElement, true)`);
      g1.open(); const anew = await seen(`${words(2)} && !window.__more.isConnected`, 5000), on = await P.ev(focus);
      await key("keyDown", " ", "Space", 32, { text: " " }); await UP.space(); const open = await seen(`${focus} === "Show less"`, 2000);
      await key("keyDown", " ", "Space", 32, { text: " " }); await P.ev(`(window.__more = document.activeElement, true)`); g2.open(); await sleep(400); const still = await P.ev(focus); await UP.space();
      const shut = await seen(`!window.__more.isConnected && ${focus} === "Show all 24 lines"`, 3000);
      ok(anew && on === "Show all 24 lines" && open && still === "Show less" && shut, "TP-fold: a turn drawn anew leaves the keyboard on the button that opens a long code block, and a press there counts once", { anew, on: on.slice(0, 40), open, still: still.slice(0, 40), shut, now: (await P.ev(focus)).slice(0, 40) });
      H1.chats.interrupt?.(id);
    }
    // (what follows is looked at in the chat that was shown before)
    await shown(docs);
  }
  // ---- a host that isn't connected; the person's own Stop
  await say(H2, far, "do:network Fetch them"); ok(await seen(`${mark(far)} === "Stopped: couldn't reach the provider"`), "TE-kinds: another reason, in its words", await P.ev(mark(far)));
  await shown(docs); H1.chats.send(docs, { id: "slow", text: "hold until interrupted" });
  const tool = `(${last}?.querySelector(".tool summary")?.textContent ?? "")`;
  await P.until(`${row(docs)}.classList.contains("on") && ${tool}.includes("make")`);
  H1.chats.interrupt(docs); await until(() => !H1.chats.isRunning(docs));
  await P.until(`${last}?.innerText.includes("You stopped this turn")`);
  ok(await P.ev(`${mark(docs)} === ""`), "TE-stop: one the person stopped isn't marked");
  ok(await P.ev(`${tool}.includes("stopped") && !/[?]|unknown/.test(${tool})`), "TE-stop-tool: the unfinished command says stopped", await P.ev(tool));
  const both = await seen(`${buttons} === "Go on,Retry"`, 2000);
  ok(both, "TE-stop-ways: Go on and Retry after Stop", await P.ev(buttons));
  if (both) await click("#log [data-go-on]");
  ok(both && await until(() => texts(H1, docs, "person").at(-1) === "Go on. Your last turn was cut short.", 5000)
    && await seen(`!document.querySelector("#log [data-go-on], #log [data-retry]")`), "TE-stop-go: the request to go on reaches the host and the old buttons go", texts(H1, docs, "person"));

  // The host wrote the request to the program, but it hasn't taken it yet.
  const early = K.chat(H1, "Inventory");
  await P.until(row(early)); await shown(early);
  process.env.STUB_TAKE_MS = "2500";
  H1.chats.send(early, { id: "early", text: "write an inventory of planets" });
  const sent = await until(() => H1.chats.get(early).after(0, 100_000).some((e) => e.method === "chat.given"), 10_000);
  delete process.env.STUB_TAKE_MS;
  H1.chats.interrupt(early);
  await P.until(`${last}?.innerText.includes("You stopped this turn") && ${row(early)}.classList.contains("on")`);
  // (what can be done about a turn is drawn a moment after the words that it was stopped)
  await P.until(`!!(${buttons})`);
  const offered = await P.ev(buttons);
  ok(sent && offered === "Retry", "TE-stop-early: before the program has the task, only Retry", offered);

  for (const during of [true, false]) {
    const id = K.chat(H1, during ? "Stop and clear" : "Clear after Stop");
    await P.until(row(id)); await shown(id);
    H1.chats.send(id, { id: "birds", text: "hold until interrupted then list every bird" });
    await P.until(`${row(id)}.classList.contains("on") && ${tool}.includes("make")`);
    if (!during) { H1.chats.interrupt(id); await P.until(`${buttons} === "Go on,Retry"`); }
    await H1.chats.clear(id, during);
    await P.until(`document.querySelector("#log").innerText.includes("Context cleared")`);
    // (the list, which says that no turn runs any more, comes a moment after the line)
    ok(await seen(`${buttons} === "Retry"`), "TE-cleared: only Retry after " + (during ? "Stop and clear" : "clearing a stopped turn"), await P.ev(buttons));
  }

  // ---- one that goes on by itself: said, and nothing to do
  H2.chats.times.waits = [3_600_000]; await shown(far); await say(H2, far, "do:step,overloaded Fetch more");
  const again = `(${row(far)}?.querySelector(".tagain")?.textContent ?? "")`, turn = `(${last}?.innerText ?? "")`;
  ok(await seen(`/^goes on (?:on .*)?at \\d/.test(${again}) && ${mark(far)} === "" && /Stopped: the provider was overloaded\\. It goes on by itself (?:on .*)?at \\d/.test(${row(far)}.querySelector(".tagain").title)`), "TE-again: a turn that goes on by itself: its row says when, with no mark", await P.ev(`${row(far)}.outerHTML`));
  ok(await seen(`/It goes on by itself (?:on .*)?at \\d[^.]*\\./.test(${turn}) && ${buttons} === "Go on now,Don't go on"`), "…its chat too, with Go on now and Don't go on", await P.ev(`${turn} + ${buttons}`)); await K.shot("te-again");
  { // (beside a long name the name is cut, not the time; wide and on a phone)
    const was = H2.chats.get?.(far)?.title, name = "A very long name for a chat, longer than any row of the list";
    H2.chats.set(far, { title: name }); const cut = `(() => { const r = ${row(far)}, a = r?.querySelector(".tagain"), n = r?.querySelector(".tname"); return n?.textContent === ${JSON.stringify(name)} && a.scrollWidth <= a.clientWidth && a.getBoundingClientRect().right <= r.getBoundingClientRect().right && n.scrollWidth > n.clientWidth && n.clientWidth >= 40; })()`;
    const wide = await seen(cut); await K.shot("te-again-long"); await K.size(390, 844, true); await P.ev(`(document.querySelector("nav.side")?.getBoundingClientRect().right > 0 || document.querySelector("button[title^='Show or hide the chats']")?.click(), true)`);
    const phone = await seen(cut); await K.shot("te-again-phone"); ok(wide && phone, "TE-again-long: beside a long name the time is whole", await P.ev(`${row(far)}.innerText`));
    await P.ev(`(document.querySelector("button[title^='Show or hide the chats']")?.click(), true)`); await K.size(1280, 900); if (was) H2.chats.set(far, { title: was }); await shown(far);
  }
  H2.watches.setPaused(true);
  ok(await seen(`${again} === "" && /paused with wake-ups/.test(${turn}) && ${buttons}.includes("Don't go on")`), "a paused retry can still be cancelled");
  await click(`#log [data-dont]`);
  ok(await until(() => !H2.chats.goesOnAt(far), 5000) && await seen(`${again} === "" && !/goes on by itself/.test(${turn}) && !${buttons}.includes("Don't")`), "…pressed: it doesn't", await P.ev(`${turn} + ${buttons}`));
  H2.watches.setPaused(false);
  H2.chats.times.waits = [900]; await say(H2, far, "do:overloaded Once more"); await until(() => !H2.chats.isRunning(far) && !H2.chats.goesOnAt(far), 8000);
  ok(await seen(`document.querySelector("#log").innerText.includes("Went on by itself, after its turn was cut short: the provider was overloaded") && !document.querySelector("#log").innerText.includes("Lines that begin with")`), "…and when it did, one line in the chat says so");

  // Stop a request that the program refused before sign-in. The receipt must
  // change the page before sign-in, and only a deliberate press sends it again.
  for (const px of [0, 24]) {
    const task = "count the shells " + px, chat = K.chat(H1, task);
    await seen(row(chat)); await shown(chat);
    await P.ev(`(() => { document.getElementById("te-size")?.remove(); const s = document.createElement("style"); s.id = "te-size"; s.textContent = ${px} ? "#log * { font-size: ${px}px !important; }" : ""; document.head.append(s); return true; })()`);
    writeFileSync(process.env.STUB_OUT, "");
    await say(H1, chat, task);
    const ran = () => H1.chats.get(chat).after(0, 1000).filter((e) => e.params.event?.type === "turn_started");
    const before = await seen(`${last}?.innerText.includes("Your message waits")`);
    const stopped = H1.chats.interrupt(chat, ran()[0]?.params.turn_id);
    const item = `[...document.querySelectorAll("#log .user")].find(e => e.innerText.includes(${js(task)}))`;
    const button = `[...(${item}?.querySelectorAll("button") ?? [])].find(b => b.textContent === "Send again")`;
    const ready = await seen(`${item}?.innerText.includes("Stopped") && !!${button} && !${last}.innerText.includes("Your message waits")`, 3500);
    rmSync(process.env.STUB_OUT); H1.chats.signedIn("claude"); await sleep(200);
    const held = ran().length === 1;
    let hit = false;
    if (ready) {
      const pt = await P.ev(`(() => { const b = ${button}; b.scrollIntoView({block:"center"}); const r = b.getBoundingClientRect(), x = r.x + r.width/2, y = r.y + r.height/2; return { x, y, on: document.elementFromPoint(x,y) === b && r.width > 0 && r.right <= innerWidth }; })()`);
      hit = pt.on; await K.mouse("mousePressed", pt); await K.mouse("mouseReleased", pt);
      await until(() => ran().length === 2 && !H1.chats.isRunning(chat), 5000);
    }
    ok(before && stopped && ready && held && hit && ran().length === 2 && texts(H1, chat, "person").join() === [task, task].join(),
      "TE-resend: stopped before sign-in, sent again only on request, font " + (px || "default"), [before, stopped, ready, held, hit, ran().length, await P.ev(`${item}?.innerText`)]);
  }
  await P.ev('(document.getElementById("te-size")?.remove(), true)');

  // ---- the reset is the program's time, even if it's too far off to schedule another try
  const stated = K.chat(H1, "Time in words");
  await say(H1, stated, "do:limit session");
  await P.until(`!!${row(stated)}`); await shown(stated);
  ok(await seen(`${turn}.includes("Stopped: usage limit reached.") && ${turn}.includes("resets 7pm (UTC)") && !${turn}.includes("time is unknown")`, 3000),
    "TE-limit-words: the program gave the time in words alone", await P.ev(turn));
  await say(H1, stated, "do:soon session");
  ok(await seen(`${turn}.includes("resets soon, error 429") && ${turn}.includes("The reset time is unknown.")`, 3000),
    "TE-limit-soon: an error number is not a reset time", await P.ev(turn));
  const capped = K.chat(H1, "Next allowance");
  H1.chats.times.waits = [3600000];
  await say(H1, capped, "limit unknown");
  await P.until(`!!${row(capped)}`); await shown(capped);
  ok(await seen(`${turn}.includes("The reset time is unknown.")`, 3000), "TE-limit-unknown: no time reported, and none known", await P.ev(turn));
  await say(H1, capped, "limit weeks");
  const reset = H1.chats.o.freeAt(H1.chats.get(capped).meta);
  const date = await P.ev(`new Date(${reset}).toLocaleDateString("en-US", { month: "short", day: "numeric" })`);
  ok(reset > Date.now() + 20 * 86400000 && await seen(`${turn}.includes("The limit resets on " + ${js(date)} + " at ") && !${turn}.includes("goes on by itself")`, 3000),
    "TE-limit-far: a reset three weeks away, with its date and time but no promised retry", await P.ev(turn));
  await say(H1, capped, "limit unknown");
  ok(await seen(`document.querySelector("#log").innerText.split("The limit resets on " + ${js(date)} + " at ").length === 3`, 3000), "TE-limit-again: no time reported for this turn, and its limit is still used up: the time it's known to end", await P.ev(`document.querySelector("#log").innerText`));
  ok(await P.ev(`document.querySelector("#log").innerText.split("The reset time is unknown.").length === 2`), "the earlier turn keeps what was known then");

  await say(H1, capped, "do:limit session");
  ok(await seen(`${turn}.includes("Stopped: usage limit reached.") && ${turn}.includes("resets 7pm (UTC)") && !${turn}.includes("The limit resets on") && !${turn}.includes("time is unknown")`, 3000),
    "TE-limit-own: the program's own words take precedence over a previous reset", await P.ev(turn));

  // ---- its host offline: nothing can be done about it now, so its mark asks for nothing
  H2.chats.times.waits = []; await say(H2, far, "do:odd The last"); await seen(`${mark(far)} === "Stopped: an error"`); const colour = `getComputedStyle(${row(far)}.querySelector(".tstop")).backgroundColor`, was = await P.ev(colour);
  const group = `document.querySelector('#threads .thost[data-key="host:${H2.transport.keys.id}"]')`;
  await P.ev(`(${group}.querySelector(".tcaret").click(), true)`);
  ok(await seen(`${group}.querySelector(".tstop")?.title === "1 chat stopped"`), "a closed group still shows the stopped count");
  await P.ev(`(${group}.querySelector(".tcaret").click(), true)`);
  await seen(`${row(far)}?.querySelector(".tstop")`);
  await K.stop(H2); ok(await seen(`${row(far)}?.querySelector(".tstop.off") && ${colour} !== ${js(was)}`, 20_000), "TE-off: its host is offline: the mark is grey", [was, await P.ev(colour)]); await K.shot("te-off");
});
