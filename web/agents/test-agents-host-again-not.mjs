// ci: web-runner-sync.1 order=62 runner=bun chrome
// When a host that isn't reached is not tried again by the page itself, or hardly (page/host-live.ts), in headless Chromium
// against the assembled host, through a line that can be cut: hardly in the background; never one that was forgotten; and
// never one that let this browser go, until it's paired again (a relay that ends the connection for now is another
// thing). On a held clock (host-line.mjs).
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-again-not.mjs
import { check } from "../../host/test/kit.mjs";
import { OFF, ON, withHostLine } from "./host-line.mjs";

const { ok, done } = check("agents-host-again-not");
await withHostLine(async (T) => {
  const during = async (f) => { const n = (await T.tries()).length; await f(); return (await T.tries()).length - n; };
  /** all that would have a host tried: time, the network, a look, a sleep */
  const poke = () => during(async () => { await T.run(60_000); await T.online(); await T.look(false); await T.look(true); await T.sleep(3600_000); await T.run(60_000); });
  await T.pair();
  await T.load();
  await T.P.until(ON);

  // ---- in the background: hardly, also when the network comes back
  await T.look(false);
  T.cut(true);
  await T.seen(OFF);
  const behind = [await during(() => T.run(14_000)), await during(async () => { await T.online(); await T.run(14_000); }), await during(() => T.run(17_000))];
  ok(behind.join() === "0,0,1", "in the background it's tried after half a minute, also when the network is back: many tabs don't come all at once", behind);
  T.cut(false);
  await T.look(true);
  ok(await T.seen(ON), "…and at once when it's looked at");

  // ---- a relay that ends the connection for now (a sign-in that ran out): tried again
  const why = "not admitted: the session ended";
  T.relayEnds(4403, why);
  const ended = await T.seen(OFF) && await T.ended();
  await T.run(1250, ON);
  ok(ended === `4403 ${why}` && await T.seen(ON), "a relay ends it for now: tried again by itself", ended);

  // ---- forgotten: never dialed again
  T.cut(true);
  await T.seen(OFF);
  const before = await during(() => T.run(10_000));
  await T.P.ev(`(localStorage.setItem("sb-hosts-v1", "[]"), window.dispatchEvent(new StorageEvent("storage", { key: "sb-hosts-v1" })), true)`);
  const forgot = await poke();
  ok(before > 0 && forgot === 0, "forgotten, in another tab: never tried again", { before, forgot });
  T.cut(false);

  // ---- the host lets this browser go: never tried by itself, till it's paired again
  await T.pair();
  await T.load();
  await T.P.until(ON);
  const key = T.H.transport.sessions.list().devices[0].key;
  T.H.transport.sessions.remove(key, key);
  ok(await T.seen(OFF), "let go by the host: not connected");
  let n = await poke();
  ok(n === 0, "…and never tried by itself after that, whatever happens", n);
  await T.load();
  await T.seen(OFF);
  n = await poke();
  ok(n === 0, "…nor after the page is loaded again, but for the once as it loads", n);
  await T.newKey(); // (a key the host let go is never taken again)
  await T.pair();
  ok(await T.P.ev(ON), "paired again, with a new key: connected");
  ok(!T.P.errors.length, "no errors on the page", T.P.errors);
}).catch((e) => ok(false, "stopped", String(e?.stack ?? e).slice(0, 600)));
done();
