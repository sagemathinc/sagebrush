// ci: web-hosts.1 order=73 runner=bun chrome
// A message's words are gone from where they were only once they're stored where they go (page/drafts.ts staysTill,
// onceStored; page/host-agents.ts handed; hostlink/sent-record.ts), in headless Chromium against an assembled host whose
// answers can be held: the browser's storage full to the last characters, and it dies; and messages as long as may be sent,
// their chat being made as it dies. Back again, with room, each is at the host once, or in the box.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-full.mjs
import "../own-home.mjs";
import { hostPage } from "./host-page-kit.mjs";
import { VerbTable } from "../../host/src/verbs.ts";

// (`door`: calls of this verb wait there, before it's done or after)
let door = null;
const register = VerbTable.prototype.register, wait = (at, name) => (door?.name === name && door.at === at ? ((door.came = true), door.open) : null);
VerbTable.prototype.register = function (v) { return register.call(this, { ...v, handler: async (p, c) => { if ((await wait("before", v.name)) === "lost") throw new Error("lost on the way"); const r = await v.handler(p, c); await wait("after", v.name); return r; } }); };
const hold = (name, at) => { let go; const open = new Promise((r) => (go = r)); door = { name, at, open, go, came: false }; };
const letIn = (how) => { door?.go(how); door = null; };

await hostPage("agents-host-full", { ms: 5 }, async (K) => {
  const { ok, ev, until, sleep } = K, js = JSON.stringify, NAME = "lab box";
  const OFF = `!document.querySelector("#threads .thost .conn.on")`, ON = `!!document.querySelector("#threads .thost .conn.on")`;
  let H = K.host(NAME), n = 0;
  await K.pair(H); await K.chat(H);
  const away = async () => { H.stop(); await until(OFF); await sleep(1500); };
  const fresh = async () => { await ev(`(document.querySelector('#threads .thost[data-key^="host:"] .tnew-host').click(), true)`); await until(`document.querySelector("#threads .thread.on")?.dataset.thread.startsWith("host-")`); };
  /** nothing more fits, but for a few characters */
  const fill = (gap = 60) => ev(`(() => { const s = localStorage; s.removeItem("sb-first-paint-v1"); let l = 0, h = 6 * 1024 * 1024; while (h - l > 1) { const m = (l + h) >> 1; try { s.setItem("x-fill", ".".repeat(m)); l = m; } catch { h = m; } } s.setItem("x-fill", ".".repeat(l - ${gap})); return l; })()`);
  /** typed, and stored as the box's draft; then the storage is `full`; then it's sent */
  const say = async (text, full) => {
    if (!(await ev(`!!document.querySelector("#editor textarea")`))) {
      const [x, y] = await ev(`(() => { const r = document.querySelector("#editor .mb-block").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      for (const type of ["mousePressed", "mouseReleased"]) await K.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
      await until(`!!document.querySelector("#editor textarea")`, 5000);
    }
    await ev(`(document.querySelector("#editor textarea").focus(), true)`); await K.send("Input.insertText", { text });
    for (let i = 0; i < 40 && !(await boxes(text)); i++) await sleep(50);
    if (full) await fill();
    for (const type of ["keyDown", "keyUp"]) await K.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 });
  };
  const users = (k) => until(`document.querySelectorAll("#log .user").length >= ${k}`);
  const came = async () => { for (let i = 0; i < 300 && !door.came; i++) await sleep(50); if (!door.came) throw new Error(`nobody at the door of ${door.name}`); await sleep(300); };
  const ids = (t) => H.chats.list().flatMap((c) => H.chats.get(c.id).after(0, 1e7).filter((e) => e.method === "chat.message" && e.params.text === t).map((e) => [c.id, e.params.id]));
  const said = (t) => H.chats.list().flatMap((c) => K.said(H, c.id)).filter((x) => x === t).length;
  /** in which boxes, as stored */
  const boxes = (t) => ev(`Object.values(JSON.parse(localStorage.getItem("sagebrush-agents-drafts-v1") ?? "{}")).filter((d) => d.split("\\n\\n").includes(${js(t)})).length`);
  /** The browser dies; back in a tab of its own (nothing of the old tab's), or in the same one. */
  const die = async (sameTab, lost) => {
    void K.send("Page.crash"); await sleep(600); letIn(lost ? "lost" : "");
    await K.send("Page.navigate", { url: `${K.origin}/favicon.ico` }); await sleep(400);
    await ev(`(localStorage.removeItem("x-fill"), ${sameTab ? "0" : `sessionStorage.clear()`}, true)`);
    await K.go(`${K.origin}/agents/?ui=next&home&speed=${500 + ++n}`); await until(ON, 30000);
  };
  /** The page is left in good order, and opened in another tab. */
  const leave = async () => {
    void K.send("Page.navigate", { url: `${K.origin}/favicon.ico` }); await sleep(500); await K.send("Page.handleJavaScriptDialog", { accept: true }); await sleep(500); letIn("lost");
    await ev(`(localStorage.removeItem("x-fill"), sessionStorage.clear(), true)`); await K.go(`${K.origin}/agents/?ui=next&home&speed=${500 + ++n}`); await until(ON, 30000);
  };
  const settled = async (name, all, what) => {
    let w;
    for (const t0 = Date.now(); Date.now() - t0 < 12000; await sleep(200)) { w = []; for (const t of all) w.push([said(t), await boxes(t)]); if (w.every((x) => x[0] + x[1] === 1)) break; }
    // (and nothing more comes)
    await sleep(700); w = []; for (const t of all) w.push([said(t), await boxes(t)]);
    ok(name, w.every((x) => x[0] <= 1 && x[0] + x[1] >= 1), `${what}: at the host once, or in a box`, [w, ...all.map(ids)]);
  };

  // ---- long ones, their chat being made
  for (const [size, verb, at] of [[20_000, "chat.create", "after"], [64_000, "chat.create", "after"], [64_000, "chat.create", "before"], [64_000, "chat.send", "before"]]) {
    const t = `long${++n} ${"word ".repeat(size / 5)}`.slice(0, size - 1) + "z";
    await fresh(); hold(verb, at); await K.say(t); await came(); await die(false);
    await settled(`HF-long-${size}-${verb}-${at}`, [t], `a new chat's first message of ${size} characters, the browser dead ${at} ${verb}`);
  }

  // ---- the storage full
  const big = (s) => `${s} ${"x".repeat(1500)}`;
  {
    const a = big("fa-there"); await K.chat(H); hold("chat.send", "before"); await say(a, true); await came(); await die(false, true);
    await settled("HF-there", [a], "full, sent in a chat that is there");
  }
  for (const same of [true, false]) {
    const a = big(`fb-new-${same}`); await fresh(); hold("chat.create", "before"); await say(a, true); await came(); await die(same, true);
    await settled(`HF-new-${same ? "same" : "other"}-tab`, [a], `full, a new chat's first message, back in ${same ? "the same" : "another"} tab`);
  }
  {
    const a = big("fc-waited"), b = big("fc-behind"); await fresh(); await away(); await K.say(a); await users(1); await K.say(b); await users(2);
    await fill(); hold("chat.send", "before"); H = K.host(NAME); await came(); await die(false, true);
    await settled("HF-waited", [a, b], "two that waited, the storage full as their chat is made");
  }
  {
    const a = big("fd-offline"); await K.chat(H); await away(); await say(a, true); await users(1); await sleep(500);
    H = K.host(NAME); hold("chat.send", "before"); await die(false);
    await settled("HF-offline", [a], "full, sent in a chat whose host is away");
  }
  for (const kind of ["new", "there"]) {
    const a = big(`fe-back-${kind}`); if (kind === "new") await fresh(); else await K.chat(H);
    await away(); await K.say(a); await users(1); await fill();
    await ev(`([...document.querySelectorAll("#log .att-actions button")].find((b) => b.textContent === "Don't send").click(), true)`); await sleep(700);
    H = K.host(NAME); await die(false); await sleep(2500);
    const w = [said(a), await boxes(a)];
    ok(`HF-dont-send-${kind}`, w[0] === 0 && w[1] === 1, "full, taken back before it went: in the box, and never sent", w);
  }
  // (…its chat made since, the one before it held at the host's door: the person's words are nowhere but there)
  const dont = (t) => ev(`([...document.querySelectorAll("#log .user")].find((u) => u.innerText.includes(${js(t.slice(0, 30))})).querySelectorAll(".att-actions button").forEach((b) => b.textContent === "Don't send" && b.click()), true)`);
  for (const [ms, gap, how] of [[100, 60, "dead"], [2600, 60, "dead"], [100, 0, "dead"], [100, 8, "left"], [700, 0, "left"], [100, 32, "dead"], [100, 128, "left"]]) {
    const at = `${ms}-${gap}-${how}`, a = `fh-first-${at} short`, b = `fh-behind-${at} short too`; await fresh(); await away(); await K.say(a); await users(1); await K.say(b); await users(2);
    await fill(gap); hold("chat.send", "before"); H = K.host(NAME); await came(); await dont(b); await sleep(ms);
    if (how === "left") await leave(); else await die(false);
    await settled(`HF-dont-send-behind-${at}`, [a], `${gap} characters free, two that waited, the browser ${how} ${ms} ms after the second was taken back: the first`); await sleep(1200);
    const w = [said(b), await boxes(b), new Set(ids(a).map((x) => x[1])).size];
    ok(`HF-dont-send-behind-${at}-box`, js(w) === "[0,1,1]", "…the second: in the box, and never sent", w);
  }
  for (const [kind, gap] of [["there", 0], ["new", 0], ["there", 60], ["new", 8]]) {
    // (the page is left as pages are, and nothing dies)
    const a = `fi-left-${kind}-${gap}`; if (kind === "new") await fresh(); else await K.chat(H); await away(); await K.say(a); await users(1); await fill(gap); await dont(a); await sleep(500);
    H = K.host(NAME); await leave(); await sleep(2500);
    const w = [said(a), await boxes(a)];
    ok(`HF-dont-send-left-${kind}-${gap}`, w[0] === 0 && w[1] === 1, `${gap} characters free, taken back, and the page left: in the box, and never sent`, w);
  }
  for (const kind of ["there", "new"]) {
    // (the storage takes nothing at all: it's said, the message stays and isn't sent; with room again, it's in the box)
    const a = `fk-refused-${kind}`, tag = `[...document.querySelectorAll("#log .user")].find((u) => u.innerText.includes(${js(a)}))?.querySelector(".tag")?.innerText ?? ""`;
    if (kind === "new") await fresh(); else await K.chat(H); await away(); await K.say(a); await users(1);
    await ev(`(window.__set = Storage.prototype.setItem, Storage.prototype.setItem = function () { throw new DOMException("full", "QuotaExceededError"); }, true)`); await dont(a); await sleep(500);
    H = K.host(NAME); await until(ON, 30000); await sleep(2500);
    const w = [await ev(tag), said(a)]; await ev(`(Storage.prototype.setItem = window.__set, true)`); await sleep(3000);
    ok(`HF-refused-${kind}`, /storage is full: it couldn't be noted/.test(w[0]) && w[1] === 0 && said(a) === 0 && (await boxes(a)) === 1 && (await ev(tag)) === "", "not even the mark can be stored: said at the message, which stays and isn't sent; with room, it's in the box", [w, said(a), await boxes(a)]);
  }
  {
    // (typed while the chat is made: under its new id only where that fits; and it all goes on once there's room)
    const a = big("ff-first"), b = big("ff-next"); await fresh(); hold("chat.create", "before"); await K.say(a); await users(1);
    await K.send("Input.insertText", { text: b }); await sleep(600); await fill(); letIn(); await sleep(1500); await die(false);
    await settled("HF-typed", [a, b], "full, the next one typed as the chat was made");
  }
  {
    // (the draft of a chat no list has yet: another draft that goes as the page starts doesn't take it along)
    const a = big("fj-unlisted"), id = "unlisted".padEnd(16, "a"); H.stop(); await until(OFF);
    await K.send("Page.navigate", { url: `${K.origin}/favicon.ico` }); await sleep(400);
    await ev(`(localStorage.setItem("sagebrush-agents-drafts-v1", ${js(js({ [id]: a, "0gone": "of a chat that is no more" }))}), true)`);
    await K.go(`${K.origin}/agents/?ui=next&home&speed=${500 + ++n}`); await sleep(1500);
    await ev(`(document.querySelector('#threads .thost[data-key^="host:"] .tnew-host').click(), true)`); await sleep(500);
    await K.send("Input.insertText", { text: "other words" }); await sleep(900);
    const w = [await boxes(a), await boxes("other words"), await boxes("of a chat that is no more")];
    ok("HF-unlisted", js(w) === "[1,1,0]", "a draft of a host's chat that no list has, its host away: it stays as another is written, and one of no chat goes", w);
    H = K.host(NAME); await until(ON, 30000);
  }
  {
    // (nothing dies: it's sent, and what the box kept of it goes)
    const a = big("fg-goes"); await K.chat(H); await say(a, true);
    for (let i = 0; i < 60 && !said(a); i++) await sleep(100);
    for (let i = 0; i < 60 && (await boxes(a)); i++) await sleep(100);
    ok("HF-goes", said(a) === 1 && !(await boxes(a)) && (await ev(`document.querySelector("#editor").innerText.trim()`)) === "", "full, and the host answers: sent once, and the box's record is empty", [said(a), await boxes(a)]);
    await ev(`(localStorage.removeItem("x-fill"), true)`);
  }
});
