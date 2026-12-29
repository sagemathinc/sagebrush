// ci: web-hosts.1 order=68 runner=bun chrome
// A chat on a host whose messages aren't in this browser yet doesn't look like a new one (page/host-agents.ts unread), in
// headless Chromium against an assembled host: while it's read it says "Loading…", and with its host not connected, that it
// shows here when it is. One that is empty as its host says now, or new, says what a new one says, its host offline too.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-unread.mjs
//   SHOTS=<a folder that is there>: pictures
import "../own-home.mjs";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { hostPage } from "./host-page-kit.mjs";
import { VerbTable } from "../../host/src/verbs.ts";

// (a host that says what is in a chat only once it's let go on)
let door = null, listDoor = null;
const register = VerbTable.prototype.register;
VerbTable.prototype.register = function (v) { return register.call(this, v.name === "chat.events" ? { ...v, handler: async (p, c) => { await door; return v.handler(p, c); } } : v.name === "chat.list" ? { ...v, handler: async (p, c) => { await listDoor; return v.handler(p, c); } } : v); };

await hostPage("agents-host-unread", { ms: 5 }, async (K) => {
  const { ok, ev, seen, until, sleep } = K, js = JSON.stringify, NAME = "lab box";
  const OFF = `!document.querySelector("#threads .thost .conn.on")`, ON = `!!document.querySelector("#threads .thost .conn.on")`;
  const shot = async (n) => { if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, `${n}.png`), Buffer.from((await K.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  /** what stands in the middle of the chat, as it's seen */
  const says = `(() => { const e = document.querySelector("#empty"); return e.hidden || !e.checkVisibility() ? null : [...e.children].filter((x) => x.checkVisibility({ visibilityProperty: true })).map((x) => x.innerText.trim()).filter(Boolean).join(" "); })()`;
  const is = (want, ms = 8000) => seen(`${says} === ${js(want)}`, ms);
  const show = async (id) => { await until(`!!document.querySelector('#threads .thread[data-thread="${id}"]')`); await ev(`(document.querySelector('#threads .thread[data-thread="${id}"]').click(), true)`); await until(`document.querySelector("#threads .thread.on")?.dataset.thread === ${js(id)}`, 5000); };
  const NEW = "What should we work on? Ask anything.", AWAY = "lab box isn't connected. This chat shows here when it is.";
  let H = K.host(NAME);
  await K.pair(H);
  const full = ["First", "Second"].map((t) => { const { id } = H.chats.create("claude", t); H.chats.send(id, { id: `m-${t}`, text: `${t} words.` }); return id; }), bare = H.chats.create("claude", "Bare").id, back = H.chats.create("claude", "Taken back").id, unseen = H.chats.create("claude", "Taken back, never opened").id, later = H.chats.create("claude", "Written in later").id, third = H.chats.create("claude", "Third").id;
  H.chats.send(third, { id: "m-third", text: "Third words." }); full.push(third);
  // (its only message was taken back before it ran)
  H.chats.paused = "upgrading"; H.chats.send(back, { id: "m-back", text: "Never mind." }); H.chats.withdraw(back, "m-back"); H.chats.send(unseen, { id: "m-unseen", text: "Nor this." }); H.chats.withdraw(unseen, "m-unseen"); H.chats.paused = null;
  await K.chat(H);
  await until(`${js([...full, bare, back, unseen, later])}.every((id) => document.querySelector('#threads .thread[data-thread="' + id + '"]'))`);
  for (let i = 0; i < 200 && full.some((id) => H.chats.isRunning(id)); i++) await sleep(50);
  await sleep(500);

  // ---- while it's read
  let go; door = new Promise((r) => (go = r));
  // (what it says from the moment it's shown, frame by frame)
  await ev(`(window.saw = [], (function f() { const s = ${says}; if (window.saw.at(-1) !== s) window.saw.push(s); requestAnimationFrame(f); })(), true)`);
  await show(full[0]);
  ok("HU-loading", await is("Loading…") && !(await ev(`window.saw.slice(1).some((x) => /work on/.test(x ?? ""))`)), "a chat that is still being read says so, and never what a new one says", await ev(`window.saw`));
  await shot("loading");
  go(); door = null;
  ok("HU-loaded", await seen(`/First words/.test(document.querySelector("#log").innerText) && ${says} === null`, 8000) && !(await ev(`window.saw.slice(1).some((x) => /work on/.test(x ?? ""))`)), "…then it's there, and no frame between says what a new one says", await ev(`window.saw`));
  await show(bare);
  ok("HU-bare", await is(NEW), "one that is empty says what a new one says", await ev(says));
  await show(back);
  ok("HU-back-taken", H.chats.get(back).last > 0 && await is(NEW), "so does one whose only message was taken back", await ev(says));

  // ---- a message from elsewhere since this browser last had the list: not said to be empty while that comes
  await show(later); await is(NEW); await sleep(600);
  const origin = await ev("location.origin"); await K.send("Page.navigate", { url: "about:blank" }); await sleep(300);
  H.chats.send(later, { id: "m-later", text: "Written elsewhere." });
  let list; listDoor = new Promise((r) => (list = r)); door = new Promise((r) => (go = r));
  const watch = await K.send("Page.addScriptToEvaluateOnNewDocument", { source: `window.saw = []; (function f() { try { const s = ${says}; if (window.saw.at(-1) !== s) window.saw.push(s); } catch {} requestAnimationFrame(f); })();` });
  await K.send("Page.navigate", { url: `${origin}/agents/?chat=${later}&n=1` });
  const loading = await is("Loading…", 12000); list(); listDoor = null; await sleep(300); go(); door = null;
  ok("HU-stale", loading && await seen(`/Written elsewhere/.test(document.querySelector("#log").innerText) && ${says} === null`, 8000) && !(await ev(`window.saw.some((x) => /work on/.test(x ?? ""))`)), "one that was empty when last here, written in elsewhere since: it's loading, and at no moment said to be empty", await ev(`window.saw`));
  await K.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: watch.identifier });

  // ---- a read cut off, and read again
  door = new Promise((r) => (go = r));
  await show(third); await is("Loading…");
  H.stop(); await until(OFF); go(); door = new Promise((r) => (go = r));
  H = K.host(NAME); await until(ON, 30000);
  ok("HU-again", await is("Loading…", 3000), "a read cut off as the host went, and tried again: it says so", await ev(says));
  go(); door = null;
  ok("HU-again-read", await seen(`/Third words/.test(document.querySelector("#log").innerText) && ${says} === null`, 15000), "…and then it's there", await ev(says));

  // ---- its host offline
  H.stop(); await until(OFF);
  await show(full[1]);
  ok("HU-away", await is(AWAY, 12000), "never read here, and its host offline: it says so", await ev(says));
  await shot("away");
  await K.send("Emulation.setDeviceMetricsOverride", { width: 360, height: 740, deviceScaleFactor: 1, mobile: true }); await sleep(300);
  ok("HU-phone", await ev(`(() => { const r = document.querySelector("#empty-why").getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth; })()`), "…all of it in sight at 360 px");
  await shot("away-phone");
  await K.send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
  await show(full[0]);
  ok("HU-kept", await seen(`/First words/.test(document.querySelector("#log").innerText) && ${says} === null`, 5000), "one read before is there as it was");
  await show(bare);
  ok("HU-bare-away", await is(NEW), "an empty one is still an empty one", await ev(says));
  await show(back);
  ok("HU-back-taken-away", await is(NEW), "and one whose only message was taken back", await ev(says));
  await show(unseen);
  ok("HU-back-unseen-away", await is(NEW), "…also one that was never opened here", await ev(says));
  await show(full[1]); await K.send("Network.enable"); await K.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  ok("HU-offline", await is("This device is offline. This chat isn't in this browser yet.", 12000), "with this device offline: that's what it says", await ev(says));
  await K.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }); await is(AWAY, 12000);
  await ev(`(document.querySelector('#threads .thost[data-key^="host:"] .tnew-host').click(), true)`); await until(`document.querySelector("#threads .thread.on")?.dataset.thread.startsWith("host-")`);
  ok("HU-new", await is(NEW), "and a new one is new", await ev(says));
  await show(full[1]); await is(AWAY); await ev(`(window.saw = [], true)`);
  H = K.host(NAME); await until(ON, 30000);
  ok("HU-back", await seen(`/Second words/.test(document.querySelector("#log").innerText) && ${says} === null`, 15000), "the host back: the chat is there, by itself", await ev(says));
  ok("HU-back-says", !(await ev(`window.saw.some((x) => /offline|work on/.test(x ?? ""))`)), "…and while the page connects again nothing says that the host is offline", await ev(`window.saw`));
});
