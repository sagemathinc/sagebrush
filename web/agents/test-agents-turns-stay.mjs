// ci: web-hosts.1 order=69 runner=bun chrome
// A message sent while an older turn is read in the Turns view (workspace/agent-chat/reader.ts), in headless Chromium against
// an assembled host: that turn stays open at its place, and Down goes to the one after it; a button says where the
// answer comes, goes there, and from there back to the same place. Sent from the newest turn, it follows, as before. So too
// a message that waits and one that goes into the running turn, on a phone, and in a chat of this browser's own.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-turns-stay.mjs
//   SHOTS=<a folder that is there>: pictures
import "../own-home.mjs";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { hostPage } from "./host-page-kit.mjs";

await hostPage("agents-turns-stay", { ms: 5 }, async (K) => {
  const { ok, ev, seen, until, sleep } = K;
  const shot = async (n) => { if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, `${n}.png`), Buffer.from((await K.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  const size = (width, height, mobile) => K.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
  /** what is shown: the turn open (its id, its time in the bar, what the person wrote in it), where it's scrolled to, the button's words and its turn, whether it can be pressed there */
  const look = () => ev(`(() => { const g = document.querySelector("#turn-go"), r = g.getBoundingClientRect(), l = document.querySelector("#log"), e = document.querySelector("#to-end"), at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    const bar = document.querySelector("#reader-bar"), open = !bar.hidden;
    return { turn: open ? bar.dataset.turn : "list", at: open ? bar.querySelector(".rb-pos").textContent : "", wrote: [...document.querySelectorAll("#log .user .bubble")].filter((x) => x.checkVisibility()).map((x) => x.innerText).join("\\n"), last: bar.querySelector(".rb-next").disabled, to: g.dataset.turn ?? "", top: Math.round(l.scrollTop), end: l.scrollHeight - l.clientHeight - l.scrollTop < 40, go: g.hidden ? "" : g.textContent, box: document.querySelector("#editor").innerText.trim(),
      hit: g.hidden || (at === g && r.left >= 0 && r.right <= innerWidth && r.bottom <= document.querySelector(".composer").getBoundingClientRect().top + 1), h: r.height, round: e.checkVisibility(), unread: document.querySelector("#reader-bar .rb-unreadn").hidden ? "" : document.querySelector("#reader-bar .rb-unreadn").textContent }; })()`);
  /** the chat's first turns, by their ids, as the list had them last; the turn open is the `n`th of them */
  let ids = [];
  const nth = (x, n) => !!ids[n - 1] && x.turn === ids[n - 1];
  /** a time as the bar has it (a turn of before midnight, after it: yesterday's) */
  const TIME = "(yesterday |Yesterday )?\\d{1,2}:\\d\\d\\s[AP]M$", timed = (x) => new RegExp(`^${TIME}`).test(x.at);
  /** a message from elsewhere, and the page knows that its turn runs: Stop is there */
  const elsewhere = async (m, text) => { await until(`document.querySelector("#stop").hidden`); H.chats.send(id, { id: m, text }); await until(`!document.querySelector("#stop").hidden`); };
  const press = (sel) => ev(`(document.querySelector(${JSON.stringify(sel)}).click(), true)`);
  const goes = (re, ms = 10000) => seen(`(() => { const g = document.querySelector("#turn-go"); return !g.hidden && ${re}.test(g.textContent); })()`, ms);
  const idle = async (id) => { for (let i = 0; i < 400 && H.chats.isRunning(id); i++) await sleep(50); await sleep(300); };
  /** a turn opened from the list, scrolled to 300 */
  const read = async (n) => {
    if (await ev(`!document.querySelector("#reader-bar").hidden`)) await press("#reader-bar .rb-back");
    await until(`document.querySelectorAll("#reader-list .rl-row").length >= ${n}`);
    // (a long list draws only the rows in view)
    await ev(`(document.querySelector("#reader-list").scrollTop = 0, true)`); await until(`!!document.querySelector('#reader-list .rl-row[data-k="0"]')`, 5000);
    ids = await ev(`[...document.querySelectorAll("#reader-list .rl-row")].slice(0, 5).map((x) => x.dataset.id)`);
    await ev(`(document.querySelectorAll("#reader-list .rl-row")[${n - 1}].click(), true)`);
    await until(`document.querySelector("#reader-bar").dataset.turn === ${JSON.stringify(ids[n - 1])}`, 5000); await sleep(150);
    await ev(`(() => { const l = document.querySelector("#log"); l.dispatchEvent(new WheelEvent("wheel")); l.scrollTop = 300; return true; })()`); await sleep(150);
  };
  /** the words sent to wait for the running turn's end (the send menu) */
  const wait = async (text) => {
    // (as K.say writes it)
    if (!(await ev(`!!document.querySelector("#editor textarea")`))) {
      const [x, y] = await ev(`(() => { const r = document.querySelector("#editor .mb-block").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      for (const type of ["mousePressed", "mouseReleased"]) await K.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
      await seen(`!!document.querySelector("#editor textarea")`, 5000);
    }
    await ev(`(document.querySelector("#editor textarea")?.focus(), true)`); await K.send("Input.insertText", { text }); await sleep(100);
    await press("#send-now"); await sleep(120);
  };
  const H = K.host("lab box");
  await K.pair(H);
  const id = await K.chat(H), LONG = Array.from({ length: 60 }, (_, i) => `line ${i}`).join("\n\n");
  for (let i = 1; i <= 6; i++) { H.chats.send(id, { id: `m-${i}`, text: `turn ${i}\n\n${LONG}` }); await idle(id); }
  await until(`document.querySelectorAll("#log .turn").length >= 6`);
  await press('.rd-toggle [data-view="turns"]');

  for (const [w, h, mobile] of [[1280, 900, false], [390, 780, true], [320, 640, true], [223, 446, true]]) {
    await size(w, h, mobile); await sleep(300);
    // (what was answered before is read)
    if (await ev(`!document.querySelector("#reader-bar").hidden`)) await press("#reader-bar .rb-back"); if (w <= 480) await press("#reader-list .rl-menu"); await press("#reader-list .rl-allread"); await sleep(200);
    await read(3); const a = await look();
    ok(`TS-read-${w}`, a.top === 300 && !a.go && timed(a), "an older turn read, scrolled to a place in it; its time in the bar", a);
    await K.say("slower first answer"); const came = await goes(new RegExp(`^Answering · ${TIME}`)), b = await look();
    ok(`TS-stays-${w}`, came && nth(b, 3) && b.to !== b.turn && b.top === 300 && b.box === "", "a message sent: that turn stays, at its place, the box empty; a button says where the answer comes", { a, b });
    ok(`TS-button-${w}`, b.hit && !b.round && b.h >= (mobile ? 0 : 34), "…the button is in sight over the message box, in place of the one to the chat's end", b);
    await shot(`stays-${w}`);
    await press("#turn-go"); await until(`document.querySelector("#reader-bar").dataset.turn === ${JSON.stringify(b.to)}`, 5000); await sleep(200);
    const c = await look(); ok(`TS-there-${w}`, c.wrote === "slower first answer" && new RegExp(`^Back to ${TIME}`).test(c.go) && c.to === a.turn && c.end && c.hit, "pressed: at that turn, and the button goes back", c);
    await shot(`there-${w}`);
    await press("#turn-go"); await sleep(400);
    const d = await look(); ok(`TS-back-${w}`, nth(d, 3) && Math.abs(d.top - 300) <= 1 && /^Answering/.test(d.go), "pressed there: back at the turn, at the same place", d);
    await idle(id); await goes(/^Answered/); const e = await look();
    ok(`TS-answered-${w}`, new RegExp(`^Answered · ${TIME}`).test(e.go) && e.to === b.to && nth(e, 3) && e.top === 300 && !e.unread, "the answer there: the button says so, once, and nothing moves", e);
    await press("#reader-bar .rb-back"); await sleep(300);
    // (a phone so small that the list has no room for a whole row under its head: the row's first line at least)
    const l = await ev(`(() => { const s = document.querySelector("#reader-list .rl-row.sel"), id = s?.dataset.id, r = s?.getBoundingClientRect(), b = document.querySelector("#reader-list").getBoundingClientRect(), head = document.querySelector("#reader-list .rl-head").getBoundingClientRect().height + 4, all = [...document.querySelectorAll("#reader-list .rl-row")]; return { id, seen: !!r && r.top >= b.top && (r.bottom <= b.bottom + 1 || (b.height - head < r.height && b.bottom - r.top >= 40 && !!s.contains(document.elementFromPoint(r.left + r.width / 2, r.top + 20)))), first: [...new Set(all.map((x) => x.firstElementChild.className))].join(), head: document.querySelector("#reader-list .rl-head").innerText, wide: Math.max(...all.map((x) => x.scrollWidth - x.clientWidth)) }; })()`);
    // (how much is left for the words hangs on the time beside them, so: with the shortest and the longest that a clock says)
    const room = await ev(`(() => { const row = document.querySelector("#reader-list .rl-row.sel"), at = row.querySelector(".rl-time"), was = at.textContent, r = {}; for (const t of ["9:11 AM", "12:58 PM"]) { at.textContent = t; r[t] = [Math.round(at.getBoundingClientRect().width), row.querySelector(".rl-main, .rl-text").clientWidth, row.scrollWidth - row.clientWidth]; } at.textContent = was; return r; })()`), least = w > 480 ? 60 : w - 30;
    ok(`TS-list-${w}`, l.id === ids[2] && l.seen && l.first === (w <= 480 ? "rl-text" : "rl-dot") && !/turns?\b/.test(l.head.replace(/Open chats in Turns/, "")) && l.wide <= 0 && Object.values(room).every(([, words, over]) => words >= least && over <= 0), "back to the list after a message was sent: it stands at the turn just read, selected; no turn has a number, nor are they counted (on a phone nothing stands before the subject, which has the whole width)", { l, room }); await shot(`list-${w}`);
    await ev(`(document.querySelector("#reader-list .rl-row.sel").click(), true)`); await sleep(300);
    await press("#reader-bar .rb-next"); await sleep(300);
    ok(`TS-down-${w}`, nth(await look(), 4), "Down goes to the turn after it", await look());
  }

  await size(1280, 900, false); await sleep(300);
  // ---- one that waits for the running turn's end, and one that goes into it
  {
    await read(3);
    await elsewhere("m-run", "slower running");
    await K.say("a second one"); await sleep(700); const b = await look();
    ok("TS-running", nth(b, 3) && b.top === 300 && new RegExp(`^(Answering|Waiting) · ${TIME}`).test(b.go) && b.to !== b.turn, "sent while a turn runs: the turn read stays too, and the button says where", b);
    await idle(id); await idle(id);
    ok("TS-running-after", nth(await look(), 3) && (await look()).top === 300, "…and once it's answered", await look());
  }
  // ---- two that wait, one of them opened, and one more into the running turn: the button names the turn that runs, though it's an earlier one
  {
    await read(3); const words = Math.random().toString(36).slice(2, 7);
    await elsewhere(`m-run-${words}`, "slower slower running on");
    await wait("first that waits"); await wait("second that waits"); await sleep(300);
    await press("#reader-bar .rb-back"); await sleep(150); const row = (text) => `[...document.querySelectorAll("#reader-list .rl-row")].find((x) => x.querySelector(".rl-start").textContent.includes(${JSON.stringify(text)}))`, run = await ev(`${row("slower slower running on")}.dataset.id`);
    await ev(`(${row("first that waits")}.click(), true)`); await sleep(250);
    const a = await look(); await K.say("into the running one"); const said = await goes(new RegExp(`^Answering · ${TIME}`), 2500), b = await look();
    ok("TS-running-earlier", a.wrote.startsWith("first that waits") && said && b.to === run, "sent into the running turn from one that waits after it: the button names the running turn", { a, b, run });
    for (let i = 0; i < 3; i++) await idle(id);
  }
  // ---- two that wait are answered in ONE turn: the button names it, each answer stands under its own messages, and Down goes on from the turn read
  {
    await read(3); const t = Math.random().toString(36).slice(2, 7), at = () => ev(`(() => { const r = [...document.querySelectorAll("#reader-list .rl-row")].map((x) => [x.querySelector(".rl-start").textContent, x.querySelector(".rl-reply").textContent]); return r.slice(r.findIndex((x) => x[0].includes("slower running for two"))); })()`);
    await elsewhere(`m-one-${t}`, "slower running for two");
    await wait(`slow pair one ${t}`); await wait(`slow pair two ${t}`);
    const said = await goes(new RegExp(`^Answering · ${TIME}`), 20000), a = await look(); for (let i = 0; i < 3; i++) await idle(id); await goes(/^Answered/); const b = await look();
    // (that turn, opened: both messages whole, each once, and an answer to both of them)
    await press("#turn-go"); await sleep(300); const there = await look(), said2 = await ev(`(() => { const on = (s) => [...document.querySelectorAll(s)].filter((e) => e.checkVisibility()).map((e) => e.innerText).join("\\n"); return { said: on("#log .user .bubble"), answer: on("#log .turn .msg") }; })()`); await press("#turn-go"); await sleep(400);
    const once = (x, w) => x.split(`${w} ${t}`).length === 2, both = ["slow pair one", "slow pair two"].every((w) => once(said2.said, w)) && said2.answer.includes(`pair one ${t}`) && said2.answer.includes(`pair two ${t}`);
    ok("TS-pair", said && both && /^Answered · /.test(b.go) && b.to === a.to && there.turn === b.to && nth(b, 3) && b.top === 300, "two messages that waited, answered in one turn: one turn, named by the button; with both messages and the answer to both; the turn read stays", { a, b, there, said2 });
    H.chats.send(id, { id: `m-after-${t}`, text: "after the pair" }); await idle(id);
    await press("#reader-bar .rb-next"); await sleep(300); const down = await look(); await press("#reader-bar .rb-back"); await sleep(200); const rows = await at();
    ok("TS-pair-down", nth(down, 4) && rows.length === 3 && /pair one/.test(rows[1][0]) && /after the pair/.test(rows[2][0]) && /after the pair/.test(rows[2][1]) && !(await ev(`!!document.querySelector("#reader-list .rl-chip.running")`)), "…Down goes to the turn after the one read, and the next answer stands under its own message", { down, rows });
  }
  // ---- from the very top of a turn: back at its top
  {
    await press("#reader-bar .rb-back"); await press("#reader-list .rl-allread"); await read(3); await ev(`(document.querySelector("#log").scrollTop = 0, true)`); await sleep(150);
    await K.say("slow from the top"); await goes(/^Answering/); await press("#turn-go"); await sleep(400); const there = await look(); await press("#turn-go"); await sleep(400); const b = await look();
    ok("TS-back-top", /^Back to /.test(there.go) && there.to === b.turn && nth(b, 3) && b.top === 0, "sent from the very top of a long turn: back there, not at its end", { there, b });
    await idle(id);
  }
  // ---- nothing sent (an empty box), then one from elsewhere in this chat: not taken for this tab's; nor one that comes while this tab's is on its way
  {
    await press("#reader-bar .rb-back"); await press("#reader-list .rl-allread"); await read(3);
    await ev(`(document.querySelector("#editor textarea, #editor .mb")?.focus(), true)`); for (const type of ["keyDown", "keyUp"]) await K.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 });
    await sleep(200); await elsewhere("m-elsewhere", "slow from elsewhere"); await sleep(500); const a = await look(); await idle(id); const b = await look();
    ok("TS-elsewhere", !a.go && !b.go && nth(a, 3) && b.unread === "1 unread", "a message from elsewhere after nothing was sent here: no button, one more unread", { a, b });
  }
  // ---- from the newest turn, and from the list: it follows
  {
    await press("#reader-bar .rb-back"); await sleep(200);
    await ev(`([...document.querySelectorAll("#reader-list .rl-row")].at(-1).click(), true)`); await sleep(300);
    const before = (await look()).turn; await K.say("slow from the newest"); await until(`document.querySelector("#reader-bar").dataset.turn !== ${JSON.stringify(before)}`, 5000).catch(() => {}); await sleep(300);
    const b = await look(); ok("TS-newest", b.last && b.turn !== before && b.wrote === "slow from the newest" && !b.go && b.end, "sent from the newest turn: the new one is opened, with no button", { before, b });
    await idle(id); await press("#reader-bar .rb-back"); await sleep(200);
    await K.say("slow from the list"); await sleep(700); const c = await look(); ok("TS-list", c.last && c.wrote === "slow from the list" && !c.go, "sent from the list: the new one is opened", c);
    await idle(id);
  }
  // ---- the button fades away by itself after 8 s in sight, and the bar's count leads to the answer; not in the background, nor under the pointer
  {
    await press("#reader-bar .rb-back"); await press("#reader-list .rl-allread"); await read(3);
    const there = () => ev(`(() => { const g = document.querySelector("#turn-go"); return !g.hidden && !g.classList.contains("fades"); })()`), mouse = (x, y) => K.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    /** how long it stays from now on, in ms (at most `max`) */
    const stays = async (max) => { const t = Date.now(); while (Date.now() - t < max && await there()) await sleep(50); return Date.now() - t; };
    // (by the page's own clock: on a busy computer this test sees the button later than it came)
    await ev(`(() => { const at = [], on = () => { const g = document.querySelector("#turn-go"); return !g.hidden && !g.classList.contains("fades"); }; window.goAt = at; new MutationObserver((_, o) => { if (on() !== !!(at.length % 2)) at.push(performance.now()); if (at.length > 1) o.disconnect(); }).observe(document.body, { subtree: true, childList: true, attributes: true }); return true; })()`);
    await K.say("slow, then left alone"); await goes(/^Answering/); await stays(12000); await sleep(700); const a = await look(), t = await ev("Math.round(goAt[1] - goAt[0])");
    ok("TS-fades", t > 7000 && t < 9500 && !a.go && nth(a, 3) && a.top === 300, "not pressed: gone after 8 s, and nothing moves", { t, a });
    await idle(id); await sleep(500); const b = await look();
    ok("TS-faded-answered", !b.go && b.unread === "1 unread", "…it doesn't come back with the answer: the bar says 1 unread", b);
    await press("#reader-bar .rb-unreadn"); await sleep(300); const c = await look();
    ok("TS-faded-there", c.wrote === "slow, then left alone" && !c.go, "…which goes to it", c);
    await read(3); await K.say("slow, looked at"); await goes(/^Answering/);
    await ev(`(Object.defineProperty(document, "hidden", { configurable: true, get: () => true }), true)`); const hid = await stays(9500); await ev(`(delete document.hidden, true)`);
    const [x, y] = await ev(`(() => { const r = document.querySelector("#turn-go").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    await mouse(x, y); await mouse(x + 2, y); const over = await stays(9500); await mouse(5, 5); const after = await stays(12000);
    ok("TS-fades-waits", hid >= 9500 && over >= 9500 && after < 9500, "the page in the background, or the pointer on it: it waits, then goes", { hid, over, after });
    await K.say("slow, the next one"); const again = await goes(/^Answer(ing|ed) · /); const d = await look();
    ok("TS-fades-next", again && nth(d, 3), "the next message sent has its button again", d);
    await press("#turn-go"); await sleep(300); const back = await stays(12000); await sleep(600);
    await ev(`(() => { const l = document.querySelector("#log"); l.dispatchEvent(new WheelEvent("wheel")); l.scrollTop = 0; return true; })()`); await sleep(300); const up = await look();
    ok("TS-back-fades", back > 7000 && back < 9500 && !up.go, "the way back goes too", { back, up });
    await idle(id);
  }
  // ---- gone elsewhere from there: no way back that is out of date
  {
    await read(2); await K.say("slow once more"); await goes(/^Answering/); await press("#turn-go"); await sleep(300);
    await press("#reader-bar .rb-prev"); await sleep(300); const b = await look(); ok("TS-moved", !/^Back/.test(b.go), "moved on from there: the way back is gone", b);
    await idle(id);
  }
  // ---- a chat of this browser's own, with an agent in the page
  {
    await ev(`(localStorage.setItem("sb-reader-default", ""), true)`);
    await K.forget(); await K.go(`${K.origin}/agents/?speed=60&ui=next&chat`); await sleep(500);
    for (let i = 0; i < 4; i++) { await K.say(`own ${i}`); await sleep(300); await seen(`document.querySelectorAll("#log .turn").length >= ${i + 1} && !document.body.classList.contains("running")`, 8000); await sleep(1200); }
    await press('.rd-toggle [data-view="turns"]'); await sleep(300); await read(2); const a = await look();
    await K.say("own last"); await sleep(400); const b = await look();
    ok("TS-own", nth(a, 2) && nth(b, 2) && b.top === a.top && new RegExp(`^(Answering|Answered|Waiting) · ${TIME}`).test(b.go), "in a chat of this browser's own the turn read stays too", { a, b });
  }
});
