// ci: web-hosts.1 order=73 runner=bun chrome
// A message's words are gone from where they were only once they're stored where they go (page/drafts.ts staysTill,
// onceStored; hostlink/sent-record.ts), in a chat that is there already, in headless Chromium against an assembled host
// whose answers can be held: the browser dies, its storage with room or full to the last characters. Back again, with
// room, each is at the host once, or in the box.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-full.mjs
import "../own-home.mjs";
import { hostPage } from "./host-page-kit.mjs";
import { VerbTable } from "../../host/src/verbs.ts";

// (`door`: calls of this verb wait there, before it's done or after; let in, or lost, or refused)
let door = null;
const register = VerbTable.prototype.register, wait = (at, name) => (door?.name === name && door.at === at ? ((door.came = true), door.open) : null);
VerbTable.prototype.register = function (v) { return register.call(this, { ...v, handler: async (p, c) => { const how = await wait("before", v.name); if (how) throw new Error(how); const r = await v.handler(p, c); await wait("after", v.name); return r; } }); };
const hold = (name, at) => { let go; const open = new Promise((r) => (go = r)); door = { name, at, open, go, came: false }; };
const letIn = (how) => { door?.go(how); door = null; };

await hostPage("agents-host-full", { ms: 5 }, async (K) => {
  const { ok, ev, until, sleep } = K, js = JSON.stringify, NAME = "lab box";
  const OFF = `!document.querySelector("#threads .thost .conn.on")`, ON = `!!document.querySelector("#threads .thost .conn.on")`;
  let H = K.host(NAME), n = 0;
  /** nothing more fits, but for a few characters */
  const fill = (gap = 60) => ev(`(() => { const s = localStorage; s.removeItem("sb-first-paint-v1"); s.removeItem("x-fill"); let l = 0, h = 6 * 1024 * 1024; while (h - l > 1) { const m = (l + h) >> 1; try { s.setItem("x-fill", ".".repeat(m)); l = m; } catch { h = m; } } s.setItem("x-fill", ".".repeat(Math.max(0, l - ${gap}))); return true; })()`);
  const room = () => ev(`(localStorage.removeItem("x-fill"), true)`);
  /** in how many boxes, as stored */
  const boxes = (t) => ev(`Object.values(JSON.parse(localStorage.getItem("sagebrush-agents-drafts-v1") ?? "{}")).filter((d) => d.split("\\n\\n").includes(${js(t)})).length`);
  const enter = async () => { for (const type of ["keyDown", "keyUp"]) await K.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 }); };
  /** typed, and stored as the box's draft */
  const type = async (text) => {
    if (!(await ev(`!!document.querySelector("#editor textarea")`))) {
      const [x, y] = await ev(`(() => { const r = document.querySelector("#editor .mb-block").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      for (const t of ["mousePressed", "mouseReleased"]) await K.send("Input.dispatchMouseEvent", { type: t, x, y, button: "left", clickCount: 1 });
      await until(`!!document.querySelector("#editor textarea")`, 5000);
    }
    await ev(`(document.querySelector("#editor textarea").focus(), true)`); await K.send("Input.insertText", { text });
    for (let i = 0; i < 60 && !(await boxes(text)); i++) await sleep(50);
  };
  const say = async (text, full) => { await type(text); if (full) await fill(); await enter(); };
  const came = async () => { for (let i = 0; i < 300 && !door.came; i++) await sleep(50); if (!door.came) throw new Error(`nobody at the door of ${door.name}`); await sleep(200); };
  const said = (t) => H.chats.list().flatMap((c) => K.said(H, c.id)).filter((x) => x === t).length;
  /** The browser dies; back in a tab of its own (nothing of the old tab's). */
  const die = async (how, back = ON) => {
    void K.send("Page.crash"); await sleep(400); letIn(how);
    await K.send("Page.navigate", { url: `${K.origin}/favicon.ico` }); await sleep(400);
    await ev(`(localStorage.removeItem("x-fill"), sessionStorage.clear(), true)`);
    await K.go(`${K.origin}/agents/?ui=next&home&speed=${500 + ++n}`); await until(back, 30000);
  };
  const settled = async (name, t, what) => {
    let w;
    for (const t0 = Date.now(); Date.now() - t0 < 12000; await sleep(200)) { w = [said(t), await boxes(t)]; if (w[0] + w[1] === 1) break; }
    // (and nothing more comes)
    await sleep(700); w = [said(t), await boxes(t)];
    ok(name, w[0] <= 1 && w[0] + w[1] >= 1, `${what}: at the host once, or in a box`, w);
  };
  const big = (s) => `${s} ${"x".repeat(1500)}`;

  for (const ms of [0, 40]) {
    // (a chat of this browser's own, whose record takes a moment to be written: a note, which goes as any message there does)
    const a = big(`fk-own-${ms}`), HAS = `document.querySelector("#log").innerText.includes("fk-own-${ms} ")`;
    await K.go(`${K.origin}/agents/?ui=next&home&speed=${800 + ms}`);
    const own = await ev(`(() => { const t = document.querySelector("#threads .thread"); t.click(); return t.dataset.thread; })()`);
    await until(`document.querySelector("#threads .thread.on")?.dataset.thread === ${js(own)}`); await type(a);
    await ev(`(document.querySelector("#note").click(), true)`); await until(HAS, 5000); await sleep(ms); await die(undefined, `!!document.querySelector("#threads .thread")`);
    await K.go(`${K.origin}/agents/?ui=next&chat=${own}&speed=${850 + ms}`); await sleep(500);
    const w = [await ev(HAS), await boxes(a)];
    ok(`HF-own-${ms}`, w[0] || w[1] === 1, "sent in a chat of this browser's own, the browser dead before its record was surely written: in the chat, or in the box", w);
  }
  await K.pair(H); await K.chat(H);
  for (const full of [false, true]) for (const at of ["before", "after"]) {
    const a = big(`fa-${full}-${at}`); await K.chat(H); hold("chat.send", at); await say(a, full); await came(); await die(at === "before" ? "lost on the way" : "");
    await settled(`HF-sent-${full ? "full" : "room"}-${at}`, a, `sent, and the browser dead ${at} its host took it, its storage ${full ? "full" : "with room"}`);
  }
  for (const full of [false, true]) {
    // (its host says no: the words come back to the box)
    const a = big(`fb-refused-${full}`); await K.chat(H); hold("chat.send", "before"); await say(a, full); await came(); letIn("not now");
    await until(`document.querySelector("#editor").innerText.includes(${js(a.slice(0, 16))}) || !!document.querySelector("#editor textarea")?.value.includes(${js(a.slice(0, 16))})`); await sleep(500); await die();
    const w = [said(a), await boxes(a)];
    ok(`HF-refused-${full ? "full" : "room"}`, js(w) === "[0,1]", "refused by its host, then the browser dead: in the box once", w);
  }
  for (const full of [false, true]) {
    // (no answer: taken back)
    const a = big(`fc-back-${full}`); await K.chat(H); hold("chat.send", "before"); await say(a); await came(); H.stop(); await until(OFF);
    const TAKE = `[...document.querySelectorAll("#log .att-actions button")].find((b) => b.textContent === "Take back")`; await until(`!!${TAKE}`); if (full) await fill();
    await ev(`(${TAKE}.click(), true)`); await sleep(700); letIn("lost on the way"); H = K.host(NAME); await die(); await sleep(2500);
    const w = [said(a), await boxes(a)];
    ok(`HF-back-${full ? "full" : "room"}`, js(w) === "[0,1]", "taken back, then the browser dead: in the box once, and never sent", w);
  }
  {
    // (the draft of a chat no list has yet: another draft that goes as the page starts doesn't take it along)
    const a = big("fj-unlisted"), id = "unlisted".padEnd(16, "a"), other = await K.chat(H); H.stop(); await until(OFF);
    await K.send("Page.navigate", { url: `${K.origin}/favicon.ico` }); await sleep(400);
    await ev(`(localStorage.setItem("sagebrush-agents-drafts-v1", ${js(js({ [id]: a, "0gone": "of a chat that is no more" }))}), true)`);
    await K.go(`${K.origin}/agents/?ui=next&speed=${500 + ++n}&chat=${other}`); await until(`document.querySelector("#threads .thread.on")?.dataset.thread === ${js(other)}`); await type("other words"); await sleep(500);
    const w = [await boxes(a), await boxes("other words"), await boxes("of a chat that is no more")];
    ok("HF-unlisted", js(w) === "[1,1,0]", "a draft of a host's chat that no list has, its host away: it stays as another is written, and one of no chat goes", w);
    H = K.host(NAME); await until(ON, 30000);
  }
  {
    // (an answer written for a question that is closed meanwhile, moved to the message box: kept with the question till the
    //  box has it stored)
    const a = big("fi-answer"), c = await K.chat(H), KEPT = `(localStorage.getItem("sb-host-answers-v1") ?? "")`;
    await H.tools.call(c, "ask_person", { questions: [{ question: "Colour?" }] });
    await until(`!!document.querySelector("#host-ask button") || !!document.querySelector("#ask-drawer .ask")`, 8000);
    await ev(`(document.querySelector("#ask-drawer .ask") || document.querySelector("#host-ask button").click(), true)`);
    await until(`!!document.querySelector("#ask-drawer .ask textarea")`, 5000);
    await ev(`(document.querySelector("#ask-drawer .ask textarea").focus(), true)`); await K.send("Input.insertText", { text: a });
    await until(`${KEPT}.includes("fi-answer")`, 5000);
    H.chats.dismiss(c, H.chats.openQuestions(c)[0].id);
    await until(`!!document.querySelector("#ask-drawer .ask-move")`, 8000);
    await fill(); await ev(`(document.querySelector("#ask-drawer .ask-move").click(), true)`);
    await die();
    const w = [await boxes(a), await ev(`${KEPT}.split("fi-answer").length - 1`)];
    ok("HF-answer", w[0] + w[1] >= 1, "an answer moved to the message box, the storage full, then the browser dead: in the box or kept with its question", w);
  }
  {
    // (nothing dies: it's sent, and what the box and the record kept of it goes)
    const a = big("fg-goes"); await K.chat(H); await say(a, true);
    for (let i = 0; i < 60 && !said(a); i++) await sleep(100);
    for (let i = 0; i < 60 && (await boxes(a)); i++) await sleep(100);
    ok("HF-goes", said(a) === 1 && !(await boxes(a)) && (await ev(`document.querySelector("#editor").innerText.trim()`)) === "", "full, and the host answers: sent once, and the box's record is empty", [said(a), await boxes(a)]);
    await room(); const b = big("fh-goes"); await say(b); for (let i = 0; i < 60 && !said(b); i++) await sleep(100); await sleep(500);
    const rec = await ev(`localStorage.getItem("sb-host-sent-v1") ?? ""`);
    ok("HF-goes-record", said(b) === 1 && !rec.includes("fh-goes"), "…with room: the record of those on their way doesn't keep it", rec.slice(0, 300));
  }
});
