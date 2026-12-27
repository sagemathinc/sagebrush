// ci: web-hosts.1 order=62 runner=bun chrome
// A host reached from the page as the internet has it (https, a public address), in headless Chromium against the assembled
// host: what the browser keeps from such a page, and that the page goes on by another way and never has the browser ask the
// person about their device or network by itself.
//   - the host's own port is left alone until the person has allowed this site apps on this device; then it's gone over to
//   - an open terminal that connects again by itself leaves that port alone too
//   - something else at that port is never taken for the host
//   - a direct connection needs no permission today, also where the person has said no to the local network
//   - where the browser asks for that too (Chromium has it, not turned on: PRIVATE below), it's asked once at most, the
//     relay goes on, and once it's allowed the page is direct
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-direct-public.mjs [private]
import "../own-home.mjs";
import { hostPage } from "./host-page-kit.mjs";

const SITE = "sagebrush.space", PRIVATE = process.argv[2] === "private";
if (!PRIVATE) {
  // (another browser, with its rule for WebRTC turned on)
  const p = Bun.spawn([process.execPath, import.meta.path, "private"], { stdout: "inherit", stderr: "inherit" });
  process.on("exit", () => p.kill());
  if (await p.exited) process.exit(1);
}
await hostPage(PRIVATE ? "host-direct-public page (local networks asked about)" : "host-direct-public page", { ms: 100, site: SITE, chromeArgs: PRIVATE ? ["--enable-features=LocalNetworkAccessChecksWebRTC"] : [] }, async (K) => {
  const { ok, ev, seen, sleep, send, origin, far } = K;
  const permit = (name, setting) => send("Browser.setPermission", { origin, permission: { name }, setting });
  const state = (name) => ev(`navigator.permissions.query({ name: ${JSON.stringify(name)} }).then((s) => s.state)`);
  const again = () => ev(`(window.dispatchEvent(new Event("online")), true)`);
  // (every socket the page makes to this device, every connection it offers, and what it's given)
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
    window.ports = []; window.pcs = [];
    window.WebSocket = new Proxy(window.WebSocket, { construct(W, a) { if (/127\\.0\\.0\\.1|localhost/.test(a[0])) window.ports.push(String(a[0])); return new W(...a); } });
    const set = RTCPeerConnection.prototype.setRemoteDescription;
    RTCPeerConnection.prototype.setRemoteDescription = function (d) { window.pcs.push([...d.sdp.matchAll(/^a=candidate:\\S+ 1 udp \\d+ (\\S+)/gm)].map((m) => m[1])); return set.call(this, d); };
  })()` });
  const H = K.host("lab box", { direct: "local", port: 0 }), T = H.transport;
  // (which way it is, by the connections there are)
  const how = () => (far.size > 0 ? "relay" : T.direct.size ? "direct" : T.connections() ? "near" : "none");
  const by = async (w, ms = 15000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(50)) if (how() === w) return true; return false; };
  if (PRIVATE) await permit("local-network", "prompt");
  ok("HP-paired", await K.pair(H), "paired from an https page, through the site's own relay");
  ok("HP-origin", (await ev(`location.origin + " " + isSecureContext`)) === `${origin} true`, "(the page is the public one)", await ev(`location.origin`));
  const id = await K.chat(H);
  await K.listen();

  if (PRIVATE) {
    // ---- the browser asks before it goes to an address of the person's network
    ok("HP-given", await seen(`window.pcs.length === 1 && window.pcs[0].length > 0`, 15000), "the host's address is given to the browser", await ev(`window.pcs`));
    await K.talk(H, id, "one", 40, 50);
    const one = await K.heard("one", 40);
    ok("HP-works", one.ok && how() === "relay" && await K.quiet(), "…which holds it back: the relay goes on, with nothing said", [one.got, how(), await ev(`window.away`)]);
    await sleep(9000);
    await again();
    ok("HP-once", await seen(`window.pcs.length === 2`, 15000) && (await ev(`window.pcs[1].length`)) === 0 && how() === "relay", "tried again later: without such an address, so nothing is asked a second time", await ev(`window.pcs`));
    await permit("local-network", "granted");
    await sleep(9000);
    await again();
    ok("HP-allowed", await by("direct"), "the person allowed it: direct", [how(), await ev(`window.pcs`)]);
    return;
  }

  // ---- nothing asked, nothing allowed
  ok("HP-direct", await by("direct"), "direct from a public page, and nothing had to be allowed", [how(), K.logs.slice(-3)]);
  ok("HP-unasked", (await state("loopback-network")) === "prompt" && (await state("local-network")) === "prompt" && !(await ev(`window.ports.length`)), "…the browser was never brought to ask, and the host's own port wasn't tried", [await state("loopback-network"), await state("local-network"), await ev(`window.ports`)]);

  // ---- a terminal is open, and every way breaks: it comes back by itself, and the browser is still not brought to ask
  await ev(`(document.querySelector(".ht-open").click(), true)`);
  const T0 = `document.querySelector("#host-term")`, rows = `[...document.querySelectorAll("#host-term .ht-body:not([hidden]) .xterm-rows > div")].map((r) => r.textContent).join("").trim()`;
  const shell = await seen(`!!${T0}?.querySelector(".ht-body:not([hidden]) textarea") && ${rows} !== ""`, 20000);
  far.hold(true); far.cut(); process.kill(T.direct.pid, "SIGKILL");
  // (typed: so the page asks after it at once, and gives it up when it has said nothing for ten seconds)
  await ev(`(${T0}.querySelector(".ht-body:not([hidden]) textarea").focus(), true)`); await send("Input.insertText", { text: "x" });
  const lost = await seen(`/reconnecting/.test(${T0}.innerText)`, 40000);
  await sleep(6000);
  const tried = await ev(`window.ports`);
  far.hold(false); await again();
  const up = await seen(`!/reconnecting/.test(${T0}.innerText)`, 40000);
  ok("HP-term", shell && lost && !tried.length && up && !(await ev(`window.ports.length`)) && (await state("loopback-network")) === "prompt", "an open terminal connects again by itself, and the port the browser would ask about is left alone", { shell, lost, tried, up, now: await ev(`window.ports`) });
  await again();
  ok("HP-term-direct", await by("direct"), "(direct again)", how());

  // ---- the person said no to both
  await permit("loopback-network", "denied"); await permit("local-network", "denied");
  process.kill(T.direct.pid, "SIGKILL");
  ok("HP-relay", await by("relay", 10000), "it breaks: the relay", how());
  await again();
  ok("HP-denied", await by("direct") && !(await ev(`window.ports.length`)), "both denied: direct all the same, and the port left alone", [how(), await ev(`window.ports`)]);

  // ---- allowed: something else answers at that port, then the host
  await permit("loopback-network", "granted");
  let asked = 0;
  const other = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (r, s) => { asked++; return s.upgrade(r) ? undefined : new Response("hello", { status: 200 }); }, websocket: { message(w) { w.send(new Uint8Array(96)); w.send("hello"); } } });
  const loop = T.loopbackPort, takes = `JSON.stringify(JSON.parse(localStorage.getItem("sb-hosts-v1")).map((r) => r.port))`;
  await ev(`(localStorage.setItem("sb-hosts-v1", JSON.stringify(JSON.parse(localStorage.getItem("sb-hosts-v1")).map((r) => ({ ...r, port: ${other.port} })))), true)`);
  await send("Page.reload");
  await sleep(500);
  await K.until(`document.querySelector("#threads .thost .conn")?.classList.contains("on")`); await K.listen();
  ok("HP-other", asked > 0 && (await ev(`window.ports[0]`))?.includes(`:${other.port}/`), "allowed now, and another program is at the port the page knew: it's asked, and isn't the host", [asked, await ev(`window.ports`)]);
  ok("HP-near", await by("near") && (await ev(`window.ports.at(-1)`)).includes(`:${loop}/`), "…the host says its own port through the relay, and the page goes over to it, from https to ws:", [how(), await ev(`window.ports`)]);
  ok("HP-learned", (await ev(takes)) === `[${loop}]`, "…and keeps it", await ev(takes));
  await K.talk(H, id, "two", 40, 50);
  const two = await K.heard("two", 40);
  ok("HP-all", two.ok && await K.quiet(), "…and it works, with nothing said about any of it", [two.got, await ev(`window.away`)]);
  other.stop(true);
});
