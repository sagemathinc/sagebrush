// ci: web-hosts.1 order=68 runner=bun chrome
// A chat on a host whose messages aren't in this browser yet doesn't look like a new one (page/host-agents.ts unread), in
// headless Chromium against an assembled host: while it's read it says "Loading…", and with its host not connected, that it
// shows here when it is. One that is empty, or new, says what a new one says, its host offline too.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-unread.mjs
//   SHOTS=<a folder that is there>: pictures
import "../own-home.mjs";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { hostPage } from "./host-page-kit.mjs";
import { VerbTable } from "../../host/src/verbs.ts";

// (a host that says what is in a chat only once it's let go on)
let door = null;
const register = VerbTable.prototype.register;
VerbTable.prototype.register = function (v) { return register.call(this, v.name !== "chat.events" ? v : { ...v, handler: async (p, c) => { await door; return v.handler(p, c); } }); };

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
  const full = ["First", "Second"].map((t) => { const { id } = H.chats.create("claude", t); H.chats.send(id, { id: `m-${t}`, text: `${t} words.` }); return id; }), bare = H.chats.create("claude", "Bare").id, back = H.chats.create("claude", "Taken back").id;
  // (its only message was taken back before it ran)
  H.chats.paused = "upgrading"; H.chats.send(back, { id: "m-back", text: "Never mind." }); H.chats.withdraw(back, "m-back"); H.chats.paused = null;
  await K.chat(H);
  await until(`${js([...full, bare, back])}.every((id) => document.querySelector('#threads .thread[data-thread="' + id + '"]'))`);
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
  await ev(`(document.querySelector('#threads .thost[data-key^="host:"] .tnew-host').click(), true)`); await until(`document.querySelector("#threads .thread.on")?.dataset.thread.startsWith("host-")`);
  ok("HU-new", await is(NEW), "and a new one is new", await ev(says));
  await show(full[1]); await is(AWAY); await ev(`(window.saw = [], true)`);
  H = K.host(NAME); await until(ON, 30000);
  ok("HU-back", await seen(`/Second words/.test(document.querySelector("#log").innerText) && ${says} === null`, 15000), "the host back: the chat is there, by itself", await ev(says));
  ok("HU-back-says", !(await ev(`window.saw.some((x) => /offline|work on/.test(x ?? ""))`)), "…and while the page connects again nothing says that the host is offline", await ev(`window.saw`));
});
