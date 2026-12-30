// ci: web-runner-sync.1 order=55 runner=bun chrome
// A host that isn't reached is tried again by the page itself (page/host-live.ts), in headless Chromium against the
// assembled host, through a line that can be cut: also when the page was loaded while it was away; less and less often,
// and never so seldom that a person who looks at the page waits more than 15 seconds once the host is back; and right away
// when the network is back, the page is looked at again or the computer wakes. And one that stops answering is let go in
// time, and what got no answer read again once it answers. On a held clock (host-line.mjs).
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-again.mjs
import "../own-home.mjs";
import { check } from "../../host/test/kit.mjs";
import { OFF, ON, withHostLine } from "./host-line.mjs";

const { ok, done } = check("agents-host-again");
const MOST = 15_000, STEP = 250;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 10_000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(20)) if (f()) return true; return false; };
await withHostLine(async (T) => {
  await T.pair();
  // ---- loaded while the host is away
  T.cut(true);
  await T.load();
  ok(await T.seen(OFF), "loaded while the host is away: not connected");
  await T.run(120_000);
  const between = (at) => at.slice(1).map((t, i) => t - at[i]), at = await T.tries(), gaps = between(at);
  // (each wait: 1 s, 2 s, 4 s, then no longer than that for a minute, 8 s for ten and 15 s after; or as little as half of
  //  it, so that several don't come at once)
  const most = (t) => (t < 60_000 ? 4000 : t < 600_000 ? 8000 : MOST);
  // (a wait is as long as may be at the moment it began, which the page may see a step or two apart from here)
  const right = (at) => between(at).every((g, i) => { const w = (d) => Math.min(most(at[i] - at[0] + d), 1000 * 2 ** i); return g >= w(-2 * STEP) / 2 - 1 && g <= w(2 * STEP) + STEP; });
  ok(gaps.length >= 20 && gaps.length <= 50 && right(at), "it's tried again by itself: every few seconds for a minute, then less and less often", gaps);
  for (let i = 0; i < 10; i++) await T.run(60_000);
  const all = await T.tries(), last = between(all).filter((_, i) => all[i] - all[0] >= 600_000);
  // (and some of them longer than the 8 seconds of before: each is, nine times in ten)
  ok(last.length >= 6 && right(all) && last.some((g) => g > 8000 + 2 * STEP), "…and after ten minutes every 15 seconds at the most", last);
  T.cut(false);
  const waited = await T.run(MOST + STEP, ON);
  ok(await T.seen(ON) && waited <= MOST + STEP, "back: connected by itself within 15 seconds, with nothing touched", waited);

  // ---- away for a while: at once, the clock standing still, when the network is back, the page is looked at again, the
  //      computer wakes
  for (const [what, now] of [
    ["the network is back", () => T.online()],
    ["the page is looked at again", async () => { await T.look(false); await T.look(true); }],
    ["the computer wakes", () => T.sleep(3600_000)],
  ]) {
    T.cut(true);
    await T.seen(OFF);
    await T.run(40_000);
    // (right after one of its tries: the next is seconds off)
    const n = (await T.tries()).length;
    await T.run(MOST + STEP, `__tries.length > ${n}`);
    T.cut(false);
    const off = await T.P.ev(OFF);
    await now();
    ok(off && await T.seen(ON), `${what}: tried right away`, await T.tries());
  }

  // ---- it stops answering: said after 3 seconds, closed after 10; sooner for a person who comes back to the page
  const SLOW = `!!document.querySelector("#threads .thost .conn.wait") && /not answering/.test(document.querySelector("#side-files").textContent)`;
  const near = (ms, want) => ms >= want - STEP && ms <= want + 2 * STEP;
  await T.run(1000);
  T.freeze(true);
  await T.run(20_000, SLOW);
  const more = await T.run(20_000, `!(${SLOW})`);
  T.freeze(false);
  ok(near(more, 7000), "it doesn't answer: closed 10 seconds after it was asked, 7 after that was said", more);
  await T.run(MOST + STEP, ON);
  await T.seen(ON);
  await T.run(1000);
  await T.look(false);
  T.freeze(true);
  await T.run(6500);
  await T.look(true);
  const said = await T.run(20_000, SLOW), closed = said + await T.run(20_000, `!(${SLOW})`);
  T.freeze(false);
  ok(near(said, 3000) && near(closed, 5000), "looked at again: said after 3 seconds, and closed after 5, for the person waits", { said, closed });
  await T.run(MOST + STEP, ON);
  await T.seen(ON);

  // ---- as it comes back, one chat's history gets no answer while another's is still being read: read again there and then
  const chats = ["one", "two"].map((t) => T.H.chats.create("claude", t).id), log = `(document.querySelector("#log")?.innerText ?? "")`;
  const open = (id) => T.P.until(`!!document.querySelector('#threads .thread[data-thread="${id}"]')`).then(() => T.P.ev(`(document.querySelector('#threads .thread[data-thread="${id}"]').click(), true)`));
  for (const id of [...chats].reverse()) { T.H.chats.send(id, { id: `m-first-${id}`, text: `first in ${id}` }); await open(id); await T.P.until(`${log}.includes("first in ${id}")`); }
  await sleep(500);
  T.cut(true);
  await T.seen(OFF);
  for (const id of chats) T.H.chats.send(id, { id: `m-later-${id}`, text: `later in ${id}` });
  const [A, C] = chats, never = new Promise(() => {}), asks = { [A]: 0, [C]: 0 }, gate = [];
  T.at["chat.events"] = async (raw, real) => {
    const n = ++asks[raw.conversation];
    if (raw.conversation === A) return n === 1 ? never : real();
    await new Promise((r) => (n > 2 ? r() : gate.push(r)));
    return n === 1 ? real({ ...raw, max: 1 }) : real();
  };
  T.cut(false);
  await T.online();
  const first = await until(() => asks[A] === 1 && gate.length === 1);
  await T.run(10_000);
  gate[0]();
  const second = first && await until(() => gate.length === 2);
  await T.run(6000);
  const again = await T.seen(`${log}.includes("later in ${A}")`, 5000);
  ok(second && again && asks[C] === 2, "one chat's history got no answer while another's was being read: read again on the same connection", { first, second, asks });
  gate[1]?.();
  delete T.at["chat.events"];

  // ---- it goes in the middle of a reply: said in the reply, till it's back
  const turn = `([...document.querySelectorAll("#log .turn")].at(-1)?.innerText ?? "")`;
  T.H.chats.send(A, { id: "m-slow", text: "slow tale" });
  const ran = await T.seen(`/Working/.test(${turn}) && !document.querySelector("#stop").hidden`);
  T.cut(true);
  ok(ran && await T.seen(`/isn't connected\\. The rest shows here when it's back\\./.test(${turn}) && !/Working/.test(${turn}) && document.querySelector("#stop").hidden`), "its connection lost in the middle of a reply: said there, not that it works", await T.P.ev(turn));
  T.cut(false);
  await T.online();
  ok(await T.seen(`/slow tale/.test(${turn}) && !/isn't connected/.test(${turn})`), "…back: the reply goes on", await T.P.ev(turn));

  // ---- a message written while it's away, a turn running there: it goes into that turn, which isn't stopped for it; nor
  //      is the chat deleted under it
  const logOf = (id) => T.H.chats.get(id)?.after(0, 1000, 1e7) ?? [], ends = () => logOf(A).filter((e) => e.method === "turn.event" && e.params.event.type === "turn_finished").map((e) => e.params.event.outcome);
  await until(() => ends().length === 3);
  T.H.chats.send(A, { id: "m-long", text: "sh sleep 8; echo slept" });
  const runs = await T.seen(`!document.querySelector("#stop").hidden`);
  T.cut(true);
  const send = `document.querySelector("#send").textContent`, away = await T.seen(`document.querySelector("#stop").hidden && ${send} === "Send"`);
  const [x, y] = await T.P.ev(`(() => { window.confirm = () => true; const r = document.querySelector("#editor .mb-block").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  for (const type of ["mousePressed", "mouseReleased"]) await T.P.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  await T.seen(`!!document.querySelector("#editor textarea")`, 3000);
  await T.P.ev(`(document.querySelector("#editor textarea").focus(), true)`);
  await T.P.send("Input.insertText", { text: "and this too" });
  for (const type of ["keyDown", "keyUp"]) await T.P.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 });
  T.cut(false);
  await T.online();
  const went = await until(() => logOf(A).some((e) => JSON.stringify(e.params).includes("and this too")));
  await until(() => ends().length > 3, 15_000);
  ok(runs && away && went && ends()[3] === "completed", "a message written while the host was away: the turn that runs there isn't stopped for it", { runs, away, went, ends: ends() });
  await T.seen(`document.querySelector("#stop").hidden`);
  const had = ends().length;
  T.H.chats.send(A, { id: "m-long-2", text: "sh sleep 8; echo slept" });
  const again2 = await T.seen(`!document.querySelector("#stop").hidden`);
  T.cut(true);
  await T.seen(`document.querySelector("#stop").hidden`);
  await T.P.ev(`(document.querySelector('#threads .thread[data-thread="${A}"]').closest(".trow").querySelector(".thread-more").click(), true)`);
  await T.seen(`!!document.querySelector(".tmenu")`);
  await T.P.ev(`([...document.querySelectorAll(".tmenu button")].find((b) => b.textContent.trim() === "Delete").click(), true)`);
  T.cut(false);
  await T.online();
  const stop = await T.seen(`/Stop this chat's agent before deleting the chat/.test(document.body.innerText)`, 5000);
  await until(() => ends().length > had, 15_000);
  ok(again2 && stop && ends()[had] === "completed", "…nor is its chat deleted under it", { again2, stop, there: !!T.H.chats.get(A), ends: ends() });
  ok(!T.P.errors.length, "no errors on the page", T.P.errors);
}).catch((e) => ok(false, "stopped", String(e?.stack ?? e).slice(0, 600)));
done();
