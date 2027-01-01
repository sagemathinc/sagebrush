// ci: web-runner-sync.1 order=62 runner=bun chrome
// When a host that isn't reached is not tried again by the page itself, or hardly (page/host-live.ts), in headless Chromium
// against the assembled host, through a line that can be cut: hardly in the background; never one that was forgotten; and
// never one that let this browser go, until it's paired again or the person asks for it (a relay that ends the connection
// for now is another thing); nor one the browser would ask the person about, unasked. On a held clock (host-line.mjs).
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-again-not.mjs
import { check } from "../../host/test/kit.mjs";
import { ERR } from "../../host/src/protocol.ts";
import { OFF, ON, withHostLine } from "./host-line.mjs";

const { ok, done } = check("agents-host-again-not"), MOST = 16_000;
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

  // ---- a host that can't ask the site which of the account's browsers were removed: it may soon, so it's tried again; one
  //      that can't go by the site's list lets nobody in: said, and not tried by itself
  const no = (reason, message) => { T.at.hello = async () => ({ error: { code: ERR.NOT_ALLOWED, message, data: { identities: 1, reason } } }); };
  no("chain-unsure", "that computer can't ask the site just now");
  T.relayEnds(4403, "the site's list of your browsers can't be relied on");
  ok(await T.seen(OFF), "(ended for that)");
  const unsure = await during(() => T.run(20_000));
  delete T.at.hello;
  await T.run(MOST, ON);
  ok(unsure >= 2 && await T.seen(ON), "a host that can't ask just now: tried again by itself, and in once it can", unsure);
  no("chain-bad", "the site's list of your browsers isn't one it can rely on");
  T.relayEnds(4403, "the site's list of your browsers can't be relied on");
  await T.seen(OFF);
  await T.run(20_000);
  const bad = await during(() => T.run(60_000));
  ok(bad === 0, "one that lets nobody in: not tried over and over", bad);
  delete T.at.hello;
  await T.load();
  ok(await T.seen(ON), "…and in again once the person loads the page after it's right");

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
  // (one of its files open in Home)
  const file = `[...document.querySelectorAll("#side-files-body .ft-row")].find((r) => r.dataset.path === "/notes.txt")`, reload = `document.querySelector(".place-reload")`;
  await T.run(20_000, `!!${file}`);
  await T.P.ev(`(${file}.click(), true)`);
  await T.run(20_000, `!!${reload}`);
  await T.P.until(`!!${reload} && !${reload}.hidden && /a note/.test(document.body.innerText)`);
  const key = T.H.transport.sessions.list().devices[0].key;
  T.H.transport.sessions.remove(key, key);
  ok(await T.seen(OFF), "let go by the host: not connected");
  let n = await poke();
  ok(n === 0, "…and never tried by itself after that, whatever happens", n);
  // (what this browser kept of its files went as it said so: their names, and the open one with nothing unsaved in it)
  const named = await T.P.ev(`!!${file}`), shown = await T.P.ev(`!!document.querySelector("#artifacts .place-head")`);
  ok(!named && !shown, "…Files names none of its files, and the one open here is closed", { named, shown });
  await T.load();
  await T.seen(OFF);
  n = await poke();
  ok(n === 0, "…nor after the page is loaded again, but for the once as it loads", n);
  await T.newKey(); // (a key the host let go is never taken again)
  await T.pair();
  ok(await T.P.ev(ON), "paired again, with a new key: connected");

  // ---- let go while it restarts to update: the first no is the last word there too
  await T.load();
  await T.P.until(ON);
  await T.run(1000);
  T.H.transport.notify("host.status", { version: "0.1.0", status: "idle", draining: { to: "0.1.1", when: "now", waiting: 0, paused: true } });
  await T.P.ev(`(window.__away = true)`);
  await T.run(500);
  T.cut(true);
  const away = await T.seen(`!!document.querySelector("#threads .thost .conn.wait")`);
  for (const d of T.H.transport.sessions.list().devices) T.H.transport.sessions.remove(d.key, d.key);
  // (as the host counts them: a try may have begun before it was let go)
  n = 0;
  T.at.hello = (_, real) => { n++; return real(); };
  T.cut(false);
  await T.online();
  await T.run(700);
  await T.seen(OFF);
  await T.run(60_000);
  delete T.at.hello;
  ok(away && n === 1 && await T.P.ev(OFF), "let go while it restarts to update: asked once, and not again", { away, n });
  ok(!T.P.errors.length, "no errors on the page", T.P.errors);
}).catch((e) => ok(false, "stopped", String(e?.stack ?? e).slice(0, 600)));

// ---- a host on this device, where the browser asks the person first whether the site may reach it
await withHostLine(async (T) => {
  const press = () => T.P.ev(`(document.querySelector("#threads .thost .thost-name").click(), true)`);
  await T.may("granted");
  await T.pair();
  await T.may("prompt");
  const asks = [];
  for (const q of ["?board=", ""]) {
    await T.load(q);
    await T.seen(OFF);
    await T.run(60_000);
    asks.push((await T.tries()).length, await T.P.ev(OFF));
  }
  ok(asks.join() === "0,true,0,true", "a page that loads, also at the board's address, never has the browser ask about this device", asks);
  await press();
  ok(await T.seen(ON) && (await T.tries()).length === 1, "…until the person opens the host", await T.tries());
  await T.may("asking");
  await T.load();
  await T.P.until(`__asked.length > 0`);
  await press();
  await T.P.ev(`__said("prompt")`);
  ok(await T.seen(ON) && (await T.tries()).length === 1, "…also when that comes while the page's own try is under way", await T.tries());
  ok(!T.P.errors.length, "no errors on the page there", T.P.errors);
}, { site: "sagebrush.test" }).catch((e) => ok(false, "stopped", String(e?.stack ?? e).slice(0, 600)));
done();
