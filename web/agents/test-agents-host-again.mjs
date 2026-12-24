// ci: web-runner-sync.1 order=55 runner=bun chrome
// A host that isn't reached is tried again by the page itself (page/host-live.ts), in headless Chromium against the
// assembled host, through a line that can be cut: also when the page was loaded while it was away; less and less often,
// and never so seldom that a person who looks at the page waits more than 15 seconds once the host is back; and right away
// when the network is back, the page is looked at again or the computer wakes. On a held clock (host-line.mjs).
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-again.mjs
import { check } from "../../host/test/kit.mjs";
import { OFF, ON, withHostLine } from "./host-line.mjs";

const { ok, done } = check("agents-host-again");
const MOST = 15_000, STEP = 250;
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
  ok(!T.P.errors.length, "no errors on the page", T.P.errors);
}).catch((e) => ok(false, "stopped", String(e?.stack ?? e).slice(0, 600)));
done();
