// ci: web-hosts.1 order=61 runner=bun chrome
// A direct connection from the Agents page to a host (web/workspace/hostlink/direct.ts, host/src/link/direct.ts), in
// headless Chromium's own WebRTC against the assembled host, while the relay between them is 100 ms away each way: the page
// goes over to it in the middle of a chat, and the relay's connection is closed; much goes through it both ways; the
// network under it gone without a word, in the middle of a chat and of a message, the relay takes over with nothing lost or
// doubled and nothing said; it's tried again, and used again; a device removed is let go at once.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-direct.mjs
import "../own-home.mjs";
import { VerbTable } from "../../host/src/verbs.ts";
import { hostPage } from "./host-page-kit.mjs";

// (when the page last came in over the relay)
let relayAt = 0;
// (a direct connection is answered only once this is over)
let held = Promise.resolve();
const register = VerbTable.prototype.register;
VerbTable.prototype.register = function (v) { register.call(this, v.name === "link.offer" ? { ...v, handler: async (p, c) => { await held; return v.handler(p, c); } } : v.name !== "hello" ? v : { ...v, handler: (p, c) => { if (c.conn.via === "relay") relayAt = performance.now(); return v.handler(p, c); } }); };
/** The page dials the relay and waits a second and a half for it before it says that the host doesn't answer (host-live.ts
 *  SAY_MS; 4 seconds where the way broke). On a machine so busy that the relay takes about as long, it's right to say it. */
const SAYS_MS = 1200;

await hostPage("host-direct page", { ms: 100 }, async (K) => {
  const { ok, ev, seen, way, sleep, far, said } = K;
  // (a host that doesn't take this page on its own port: only the relay and a direct connection are left)
  const H = K.host("lab box", { origins: [], direct: "local" }), T = H.transport;
  const isDirect = async (ms = 15000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(50)) if (T.direct.pid && T.direct.size === 1 && far.size === 0) return true; return false; };
  /** the host's own count of its connections comes to `n` (it hears of a close a moment later than the page), and for one it
   *  is the direct one then */
  const counts = async (n, ms = 5000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(20)) if (T.connections() === n && T.direct.size === n && far.size === 0) return true; return false; };
  const byRelay = async (ms = 15000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(50)) if (far.size > 0) return true; return false; };
  /** the next time the page dials the relay: how long till the host hears it there (0: it doesn't) */
  const dialed = async () => { const end = performance.now() + 30_000; let t = 0; while (relayAt <= t || !t) { await sleep(10); if (!t && far.size) t = performance.now(); if (performance.now() > end) return 0; } return relayAt - t; };
  const online = () => ev(`(window.dispatchEvent(new Event("online")), true)`);
  let letGo;
  held = new Promise((done) => { letGo = done; });
  ok("HD-paired", await K.pair(H), "paired through the relay");
  const id = await K.chat(H);
  // (the time by the relay as the window shows it, to compare the direct one with: a relay half a second away each way, so
  //  that no busy machine makes the direct one half as long; and it stays so till the direct one is read, for the page asks
  //  both once more as it goes over, and the relay's last time is to be told from the direct one too)
  far.ms = 500;
  const ms = (w) => Number(/(\d+) ms/.exec(w.text)?.[1]);
  const relayed = await way(/^through the relay .*, \d{4,} ms there and back$/, 20000);
  await K.listen();
  const first = K.talk(H, id, "one", 200, 50);
  letGo();
  // (an offer the page has given up by now is made again)
  await online();
  ok("HD-direct", await isDirect() && await counts(1), "the page goes over to a direct connection, and the relay's is closed", [T.direct.size, far.size, T.connections()]);
  await first;
  const one = await K.heard("one", 200);
  ok("HD-moved", one.ok && await K.quiet(), "…in the middle of a chat: none of it lost or doubled, and nothing said about it", [one.got, await ev(`window.away`)]);
  const w = await way(/^straight over the network, encrypted end to end, \d+ ms there and back$/);
  far.ms = 100;
  ok("HD-window", w.ok && relayed.ok && ms(w) < ms(relayed) / 2 && /straight to the host/.test(w.title), "the host's own window says so, under Details, and a time less than half the relay's", [w, relayed]);

  // ---- much at once, both ways
  const words = Array.from({ length: 9000 }, (_, i) => `w${i}`).join(" ");
  await K.say(words);
  let got = false;
  for (let i = 0; i < 200 && !(got = said(H, id).includes(words)); i++) await sleep(100);
  ok("HD-much", got && await seen(`document.querySelector("#log").innerText.includes("w8998 w8999")`, 20000) && await isDirect(100), "a message of 50,000 characters, there and its answer back", [said(H, id).at(-1)?.length, words.length]);

  // ---- the network under it goes, without a word
  const second = K.talk(H, id, "two", 60, 50);
  await sleep(700);
  const pid = T.direct.pid;
  process.kill(pid, "SIGSTOP");
  const t0 = performance.now(), relay = dialed(), typed = K.say("typed as it broke");
  ok("HD-cut", await byRelay() && performance.now() - t0 < 6000, "nothing comes through any more: the relay takes over in seconds", performance.now() - t0);
  await Promise.all([second, typed]);
  const two = await K.heard("two", 60);
  const took = await relay;
  ok("HD-kept", two.ok && (await K.quiet() || took > SAYS_MS), "…with nothing of the chat lost or doubled, and the page never says that the host is away", [two.got, await ev(`window.away`), took]);
  const kept = await K.once(H, id, "typed as it broke");
  ok("HD-typed", kept.ok, "…and what was sent as it broke is there, once", kept.at);
  process.kill(pid, "SIGKILL");
  await sleep(500);
  await online();
  ok("HD-again", await isDirect() && T.direct.pid !== pid, "the network is back: direct again", [T.direct.size, far.size]);

  // ---- the network changes: it's said to be back before the way it had is found dead
  const old = T.direct.pid;
  process.kill(old, "SIGSTOP");
  await online();
  ok("HD-changed", await byRelay(), "that way dies as the network changes: the relay", far.size);
  process.kill(old, "SIGKILL");
  ok("HD-soon", await isDirect(10000), "…and direct again right after, not half a minute later", [T.direct.size, far.size]);

  // ---- the process that holds it dies, which the page is told by nobody
  const third = K.talk(H, id, "three", 60, 50);
  await sleep(500);
  process.kill(T.direct.pid, "SIGKILL");
  const again = dialed();
  await third;
  const three = await K.heard("three", 60), late = await again;
  ok("HD-died", three.ok && (await K.quiet() || late > SAYS_MS), "the host's process for it dies in the middle of a chat: the relay again, nothing lost", [three.got, await ev(`window.away`), late]);
  await sleep(500);
  await online();
  ok("HD-third", await isDirect(), "…and direct again", [T.direct.size, far.size]);

  // ---- the page reloaded: it isn't waited for
  await K.send("Page.reload");
  let gone = false;
  for (let i = 0; i < 60 && !gone; i++) { gone = T.direct.size === 0; await sleep(50); }
  ok("HD-left", gone, "the page is reloaded: its direct connection is closed at once", T.direct.size);
  ok("HD-reload", await isDirect(20000) && await counts(1), "…and the page is direct again", [T.direct.size, far.size, T.connections()]);

  // ---- removed at the host
  const key = T.sessions.list().devices[0].key;
  T.sessions.remove(key, key);
  // (both from the removal on)
  const [off, none] = await Promise.all([seen(`!document.querySelector("#threads .thost .conn")?.classList.contains("on")`, 3000), counts(0, 1000)]);
  ok("HD-removed", off && none, "this browser removed at the host: let go at once, on the direct way too", [off, none, T.connections(), T.direct.size]);
  await sleep(4000);
  ok("HD-gone", T.connections() === 0 && T.direct.size === 0, "…and it doesn't get in again", [T.connections(), T.direct.size]);
});
