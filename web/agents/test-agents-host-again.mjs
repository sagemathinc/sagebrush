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
  const at = await T.tries(), gaps = at.slice(1).map((t, i) => t - at[i]);
  // (each wait: 1 s, 2 s, 4 s … up to the most, or as little as half of it, so that several don't come at once)
  ok(gaps.length >= 8 && gaps.every((g, i) => { const w = Math.min(MOST, 1000 * 2 ** i); return g >= w / 2 && g <= w + STEP; }), "it's tried again by itself, less and less often, and at least every 15 seconds", gaps);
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
  ok(!T.P.errors.length, "no errors on the page", T.P.errors);
}).catch((e) => ok(false, "stopped", String(e?.stack ?? e).slice(0, 600)));
done();
