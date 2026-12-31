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

// (each time the page came in over the relay)
const hellos = [];
const register = VerbTable.prototype.register;
VerbTable.prototype.register = function (v) { register.call(this, v.name !== "hello" ? v : { ...v, handler: (p, c) => { if (c.conn.via === "relay") hellos.push(Date.now()); return v.handler(p, c); } }); };

await hostPage("host-direct page", { ms: 100 }, async (K) => {
  const { ok, ev, seen, way, sleep, far, said } = K;
  // (a host that doesn't take this page on its own port: only the relay and a direct connection are left)
  const H = K.host("lab box", { origins: [], direct: "local" }), T = H.transport;
  const isDirect = async (ms = 15000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(50)) if (T.direct.pid && T.direct.size === 1 && far.size === 0) return true; return false; };
  /** the host's own count of its connections comes to `n` (it hears of a close a moment later than the page), and for one it
   *  is the direct one then */
  const counts = async (n, ms = 5000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(20)) if (T.connections() === n && T.direct.size === n && far.size === 0) return true; return false; };
  const byRelay = async (ms = 15000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(50)) if (far.size > 0) return true; return false; };
  /** The page says that the host doesn't answer once it has waited a second and a half for the relay (host-live.ts SAY_MS).
   *  On a busy machine the relay can take that long, and then it's right to say it. So: when it dialed the relay, by its own
   *  clock (that way's sockets, from now on, and when each brought something); and whether each time it said so, it had
   *  waited, and the host's answer to its hello hadn't come (but for the moment it takes to read that). */
  const dials = () => ev(`(() => { window.dials = []; const W = WebSocket; window.WebSocket = class extends W { constructor(...a) { super(...a); if (!String(a[0]).includes(":${far.port}/")) return; const d = { at: Date.now(), got: [] }; window.dials.push(d); this.addEventListener("message", () => { if (d.got.length < 30) d.got.push(Date.now()); }); } }; return true; })()`);
  const saidRightly = async () => {
    const { at, dials } = await ev(`({ at: window.awayAt, dials: window.dials })`);
    return at.every((t) => { const d = dials.findLast((d) => d.at <= t), came = hellos.find((h) => h >= d?.at), answer = d?.got.find((g) => g >= came); return t - d?.at >= 1000 && !(t - answer > 150); });
  };
  const when = () => ev(`[window.away, window.awayAt, window.dials]`);
  const online = () => ev(`(window.dispatchEvent(new Event("online")), true)`);
  ok("HD-paired", await K.pair(H), "paired through the relay");
  const id = await K.chat(H);
  await K.listen(); await dials();
  const first = K.talk(H, id, "one", 60, 50);
  ok("HD-direct", await isDirect() && await counts(1), "the page goes over to a direct connection, and the relay's is closed", [T.direct.size, far.size, T.connections()]);
  await first;
  const one = await K.heard("one", 60);
  ok("HD-moved", one.ok && await K.quiet(), "…in the middle of a chat: none of it lost or doubled, and nothing said about it", [one.got, await ev(`window.away`)]);
  // (nearer than the relay, which is 200 ms; a busy machine may need a few more questions to show it)
  const w = await way(/^straight over the network, encrypted end to end, 1?\d{1,2} ms there and back$/, 30_000);
  ok("HD-window", w.ok && /straight to that computer/.test(w.title), "the host's own window says so, under Details, and how much nearer that is than the relay", w);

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
  const t0 = performance.now(), typed = K.say("typed as it broke");
  ok("HD-cut", await byRelay() && performance.now() - t0 < 6000, "nothing comes through any more: the relay takes over in seconds", performance.now() - t0);
  await Promise.all([second, typed]);
  const two = await K.heard("two", 60);
  ok("HD-kept", two.ok && await saidRightly(), "…with nothing of the chat lost or doubled, and the page never says that the host is away, but where the relay takes long", [two.got, await when(), hellos]);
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
  await third;
  const three = await K.heard("three", 60);
  ok("HD-died", three.ok && await saidRightly(), "the host's process for it dies in the middle of a chat: the relay again, nothing lost", [three.got, await when(), hellos]);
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
