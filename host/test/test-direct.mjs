// Direct connections (host/src/link/direct.ts): a paired browser, here a stand-in made of the same WebRTC library,
// offers one over the relay and then connects over it as over any other way in. Who may offer, what an offer may hold,
// where the host sends its checks, how many there may be, and that nothing stays open: after an attempt that comes to
// nothing, after the offering connection closes, after the device is removed, and when the process that holds them dies.
//   bun host/test/test-direct.mjs
// ci: checks.1 order=61 runner=bun
import "../../web/own-home.mjs";
import { createSocket } from "node:dgram";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { classes, Message, methods, RTCPeerConnection } from "werift";
import { ipOf, mayReach, onNet, readSide, sdpOf, sideOf } from "../src/link/direct-offer.ts";
import { Frames, frame, KIND } from "../src/link/direct-pipe.ts";
import { startDirect } from "../src/link/direct.ts";
import { startHost } from "../src/main.ts";
import { runOptions } from "../src/options.ts";
import { ERR } from "../src/protocol.ts";
import { openAdmission } from "../src/relay/admission.ts";
import { startRelay } from "../src/relay/relay.ts";
import { startTransport } from "../src/transport.ts";
import { VerbTable } from "../src/verbs.ts";
import { connectClient, keyOf, newDevice, yes } from "./client.mjs";
import { check, freePort, tempHome, until } from "./kit.mjs";
import { sleep, watchdog } from "./relay-kit.mjs";

const c0 = check("direct");
const ok = watchdog(c0.ok), done = c0.done;

// ================= what's said, and where the host may knock
{
  const good = { ufrag: "abcd", pwd: "x".repeat(24), fingerprint: Array(32).fill("AB").join(":"), candidates: [{ ip: "10.0.0.7", port: 5000, priority: 7, type: "host" }] };
  const no = (v) => { try { readSide(v); return false; } catch { return true; } };
  ok(JSON.stringify(readSide(good)) === JSON.stringify(good), "a side's part is taken as it is");
  ok([null, "x", {}, { ...good, ufrag: "abcd\r\na=ice-lite" }, { ...good, pwd: "short" }, { ...good, fingerprint: "AB" }, { ...good, candidates: Array(9).fill(good.candidates[0]) }, ...["x.local", "localhost", "1.2.3", "1.2.3.4\r\n", "01.2.3.4", "1.2.3.256", "1::2::3", ":::"].map((ip) => ({ ...good, candidates: [{ ...good.candidates[0], ip }] })),
    { ...good, candidates: [{ ...good.candidates[0], port: 0 }] }, { ...good, candidates: [{ ...good.candidates[0], port: "5000\r\n" }] }, { ...good, candidates: [{ ...good.candidates[0], type: "relay" }] }].every(no),
  "nothing that could be a line of its own, a name or too much is");
  const s = { ...good, candidates: [...good.candidates, { ip: "2001:470::1", port: 6000, priority: 5, type: "srflx" }] }, back = sideOf(sdpOf("offer", s));
  ok(back.ufrag === s.ufrag && back.pwd === s.pwd && back.fingerprint === s.fingerprint && back.candidates.length === 2 && back.candidates[0].ip === "2001:470::1", "it's read out of the SDP made of it, the addresses seen from outside first", back);
  ok(sideOf(sdpOf("offer", good).replace("10.0.0.7", "0a1b2c3d-0000-4000-8000-000000000000.local")).candidates.length === 0, "a browser's name for its own address is left out");
  ok(ipOf("::1").at(-1) === 1 && ipOf("fe80::1:2").length === 8 && ipOf("::") !== null && ipOf("1:2:3:4:5:6:7::8") === null, "addresses are read", [ipOf("::1"), ipOf("1:2:3:4:5:6:7::8")]);
  const nets = [{ address: "192.168.1.20", netmask: "255.255.255.0" }, { address: "10.4.0.9", netmask: "255.255.0.0" }, { address: "fd00:1:2:3::9", netmask: "ffff:ffff:ffff:ffff::" }];
  const yes = ["8.8.8.8", "192.168.1.77", "10.4.200.1", "2607:f8b0::1", "fd00:1:2:3::55"], never = ["192.168.2.77", "192.168.1.255", "192.168.1.0", "10.5.0.1", "172.17.0.2", "100.64.0.1", "127.0.0.1", "0.0.0.0", "169.254.169.254", "224.0.0.251", "255.255.255.255", "::1", "::", "fe80::1", "ff02::1", "fd00:1:2:4::55", "::ffff:127.0.0.1", "2002:7f00:1::1", "2001::1", "64:ff9b::7f00:1", "x.local"];
  ok(yes.every((a) => mayReach(a, nets)), "the host may send its checks to public addresses and to its own networks", yes.filter((a) => !mayReach(a, nets)));
  ok(yes.every((a) => mayReach(a, null)) && mayReach("172.17.0.2", null) && ["127.0.0.1", "0.0.0.0", "169.254.169.254", "224.0.0.251", "255.255.255.255", "::1", "fe80::1", "ff02::1", "::ffff:127.0.0.1", "2002:7f00:1::1", "x.local"].every((a) => !mayReach(a, null)), "…a page, which isn't told its networks: to private addresses too, and to none of the rest");
  ok(never.every((a) => !mayReach(a, nets)), "…and never to another private network, this device, or everybody on a network", never.filter((a) => mayReach(a, nets)));
  ok(["192.168.1.77", "10.4.200.1", "fd00:1:2:3::55", "::ffff:192.168.1.77"].every((a) => onNet(a, nets)) && ["8.8.8.8", "192.168.2.77", "2607:f8b0::1", "fd00:1:2:4::55", "::ffff:192.168.2.77", "127.0.0.1", "x.local", ""].every((a) => !onNet(a, nets)) && !onNet("10.4.0.9", []), "an address is on one of the host's networks, or on none");
  const opt = (...a) => { try { return runOptions(a).direct; } catch (e) { return e.message; } };
  ok(opt() === "on" && opt("--direct=local") === "local" && opt("--direct=off") === undefined && /on, local or off/.test(opt("--direct=maybe")), "--direct: on, unless it says local or off", [opt(), opt("--direct=maybe")]);
}

// ================= a host behind a relay
const home = tempHome(), rport = await freePort(), origin = `ws://127.0.0.1:${rport}`;
const relay = startRelay({ origin, port: rport, admit: openAdmission });
const lines = [];
const host = (name, direct) => {
  const verbs = new VerbTable();
  verbs.register({ name: "chat.echo", params: (r) => r, handler: (p, ctx) => ({ said: p.text, via: ctx.conn.via, id: ctx.peer.id }) });
  return startTransport({ stateDir: join(home, name), verbs, host: { name }, relay: { url: origin }, loopback: { port: 0, origins: [] }, direct, log: (l) => lines.push(l) });
};
const limits = { offersPerDevice: 100, offers: 100, connsPerDevice: 3, conns: 6, openMs: 3000, idleMs: 500 };
const T = host("h", { mode: "local", limits });
const at = (H) => ({ url: `${origin}/v1/connect?host=${H.keys.id}`, token: "", hostId: H.keys.id, hostKey: H.keys.noise.raw });
await until(() => T.link.up);
const paired = async (H = T, device = newDevice()) => { const r = await connectClient({ ...at(H), device }); const hello = await r.client.hello({ code: H.pairing().code }); if (hello.result?.answered === false) yes(H, device); return { device, client: r.client, hello }; };

/** What the page does: a data channel offered over `client`. {answer, pc, open(): its socket once it's open} */
async function offer(client, change = (s) => s) {
  const pc = new RTCPeerConnection({ iceServers: [], iceUseDefaultStunServer: false }), c = pc.createDataChannel("sagebrush");
  await pc.setLocalDescription(await pc.createOffer());
  if (pc.iceGatheringState !== "complete") await new Promise((r) => { pc.iceGatheringStateChange.subscribe((s) => s === "complete" && r()); setTimeout(r, 2000); });
  const mine = sideOf(pc.localDescription.sdp), reply = await client.call("link.offer", change(mine), 8000);
  const open = async (ms = 6000) => {
    if (!reply.result) return null;
    const s = { send: (m) => c.send(typeof m === "string" ? m : Buffer.from(m)), close: () => void pc.close(), said: null };
    const up = new Promise((r) => { c.stateChanged.subscribe((x) => { if (x === "open") r(s); if (x === "closed") s.onclose?.({ code: s.said?.[0] ?? 1006, reason: s.said?.[1] ?? "" }); }); setTimeout(() => r(null), ms); });
    pc.connectionStateChange.subscribe((x) => { if (x === "closed" || x === "failed") s.onclose?.({ code: s.said?.[0] ?? 1006, reason: "" }); });
    c.onMessage.subscribe((m) => { if (typeof m === "string") { s.said = JSON.parse(m).close; s.onclose?.({ code: s.said[0], reason: s.said[1] }); } else s.onmessage?.({ data: new Uint8Array(m).buffer }); });
    await pc.setRemoteDescription({ type: "answer", sdp: sdpOf("answer", readSide(reply.result)) });
    return up;
  };
  return { reply, pc, open, mine };
}
/** …and connects over it, as `device`. */
async function direct(client, device, H = T) {
  const o = await offer(client), socket = await o.open();
  if (!socket) return { ...o, failed: true };
  const up = connectClient({ ...at(H), url: undefined, token: undefined, socket, device });
  socket.onopen();
  return { ...o, socket, ...(await up) };
}

// ---- the frames between the host and the process that holds the connections
{
  const got = [], take = (b, size) => { got.length = 0; const f = new Frames([KIND.data, KIND.ended, KIND.text], (x) => got.push([x.kind, x.n, x.body.length, x.body[0] ?? 0])); try { for (let i = 0; i < b.length; i += size) f.take(b.subarray(i, i + size)); return "ok"; } catch { return "refused"; } };
  const all = Buffer.concat([frame(KIND.data, 1, new Uint8Array(65_535).fill(7)), frame(KIND.ended, 2), frame(KIND.text, 3, "x"), frame(KIND.ended, 4_000_000_000)]);
  const want = JSON.stringify([[KIND.data, 1, 65_535, 7], [KIND.ended, 2, 0, 0], [KIND.text, 3, 1, 120], [KIND.ended, 4_000_000_000, 0, 0]]);
  ok([1, 5, 9, 4096, 1 << 20].every((n) => take(all, n) === "ok" && JSON.stringify(got) === want), "frames come out whole, in whatever pieces they arrive", got);
  ok([frame(KIND.data, 1, new Uint8Array(65_536)), frame(KIND.offer, 1, "{}"), frame(KIND.ended, 1, "x"), frame(KIND.text, 1, "x".repeat(101)), new Uint8Array(9), new Uint8Array(9).fill(255)].every((b) => take(b.subarray(0, 9), 9) === "refused" && !got.length), "one that's too long for its kind, or of no kind that comes from there, is refused at its head");
}

// ---- who may
const A = await paired();
ok(A.hello.result?.direct === "local", "a host that takes direct connections says so, and how, over the relay", A.hello);
{
  const near = await connectClient({ url: `ws://127.0.0.1:${T.loopbackPort}/sagebrush`, hostId: T.keys.id, hostKey: T.keys.noise.raw, device: A.device });
  const hello = await near.client.hello(), o = await offer(near.client);
  ok(hello.result && hello.result.direct === undefined && o.reply.error?.code === ERR.NOT_ALLOWED, "…not over the other ways, where none is offered", [hello, o.reply]);
  near.client.close(); await o.pc.close();
  const off = host("off", undefined);
  await until(() => off.link.up);
  const B = await paired(off), p = await offer(B.client);
  ok(B.hello.result && B.hello.result.direct === undefined && p.reply.error?.code === ERR.UNKNOWN_METHOD && !off.direct, "a host with it off says nothing of it, and takes none", [B.hello, p.reply]);
  await p.pc.close(); off.stop();
  const cd = newDevice(), cli = await connectClient({ ...at(T), device: cd });
  await cli.client.hello({ kind: "cli", code: T.pairing().code }); yes(T, cd);
  const q = await offer(cli.client);
  ok(!!q.reply.error, "a client that isn't a browser: none", q.reply);
  await q.pc.close(); cli.client.close();
  const bad = await A.client.call("link.offer", { ufrag: "abcd", pwd: "x".repeat(24), fingerprint: "no", candidates: [] });
  ok(bad.error?.code === ERR.BAD_PARAMS && T.direct.pid === undefined && T.direct.size === 0, "an offer that isn't one is refused, and until there's a good one no process runs", bad);
}

// ---- it's the same channel, to the same host, as the same device
{
  const d = await direct(A.client, A.device);
  const hello = await d.client?.hello(), echo = await d.client?.call("chat.echo", { text: "hi" });
  ok(hello?.result?.paired === "known" && echo?.result?.via === "direct" && echo.result.id === (await A.client.call("chat.echo", { text: "" })).result.id, "a paired browser connects over it with its own key, and calls run", [d.reply.error, hello, echo]);
  const big = "é".repeat(1_500_000), r = await d.client.call("chat.echo", { text: big }, 20_000);
  ok(r.result?.said === big, "3 MB there and back, whole");
  const many = await Promise.all(Array.from({ length: 50 }, (_, i) => d.client.call("chat.echo", { text: `${i}` })));
  ok(many.every((x, i) => x.result?.said === String(i)), "…and many at once, each its answer");
  // (anybody may send to its ports)
  const port = d.reply.result.candidates[0], u = createSocket("udp4");
  for (let i = 0; i < 300; i++) u.send(crypto.getRandomValues(new Uint8Array(1 + (i * 7) % 900)), port.port, port.ip);
  for (const first of [0, 1, 20, 22, 23, 128]) u.send(Buffer.concat([Buffer.from([first, 1, 0, 0]), Buffer.alloc(60, 255)]), port.port, port.ip);
  await sleep(300);
  ok((await d.client.call("chat.echo", { text: "still" })).result?.said === "still", "what a stranger sends to its ports changes nothing");
  u.close();
  // (a connection check, well-formed: from anybody, and as the page makes it, with the password it was told)
  const { ufrag, pwd } = d.reply.result;
  const checks = async (n, name, key) => {
    const socks = Array.from({ length: n }, () => createSocket("udp4")), back = new Set();
    for (const s of socks) {
      s.on("message", () => back.add(s));
      const m = new Message(methods.BINDING, classes.REQUEST).setAttribute("USERNAME", name).setAttribute("PRIORITY", 1);
      if (key) m.addMessageIntegrity(Buffer.from(key));
      s.send(m.addFingerprint().bytes, port.port, port.ip);
    }
    await sleep(500);
    for (const s of socks) s.close();
    return back.size;
  };
  const strangers = [await checks(1, "nobody:x"), await checks(1, `${ufrag}:x`), await checks(1, `${ufrag}:x`, "another password, of 22+"), await checks(1, "nobody:x", pwd)];
  ok(strangers.join() === "0,0,0,0", "a stranger's connection check gets no answer, and none of the host's own checks", strangers);
  // (one seen on its way, sent again: from where it came it is answered as before, as a check that got no answer is sent
  //  again; from elsewhere never, nor does it count among the addresses)
  {
    const made = new Message(methods.BINDING, classes.REQUEST).setAttribute("USERNAME", `${ufrag}:x`).setAttribute("PRIORITY", 1).addMessageIntegrity(Buffer.from(pwd)).addFingerprint().bytes;
    const socks = Array.from({ length: 80 }, () => createSocket("udp4")), back = socks.map(() => 0);
    socks.forEach((s, i) => s.on("message", (b) => { if ((b[0] & 1) === 1) back[i]++; }));
    socks[0].send(made, port.port, port.ip); await sleep(300);
    for (const s of socks) s.send(made, port.port, port.ip);
    await sleep(500);
    for (const s of socks) s.close();
    ok(back[0] === 2 && back.slice(1).every((n) => n === 0), "…the same check from another address isn't answered, and from its own it is", back);
  }
  const own = [await checks(1, `${ufrag}:x`, pwd), await checks(100, `${ufrag}:x`, pwd)];
  ok(own[0] === 1 && own[1] > 50 && own[1] < 64, "…one with the password does, from so many addresses at most", own);
  ok((await d.client.call("chat.echo", { text: "on" })).result?.said === "on", "…and the connection goes on");
  d.socket.send("a text");
  ok((await Promise.race([d.client.closed, sleep(3000)]))?.code === 4400, "a message that isn't the channel's: closed", d.client.closeInfo);
  ok((await A.client.call("chat.echo", { text: "x" })).result?.via === "relay", "…the relay's connection goes on");
  await d.pc.close();
  ok(await until(() => T.direct.size === 0 && T.direct.pid === undefined, 5000), "with none left, the process ends by itself");
}
{
  // (B is paired too, and has A's offer: the channel is for A's key only)
  const B = await paired();
  const d = await direct(A.client, B.device);
  ok(!d.client && d.failed?.code !== undefined && lines.some((l) => /another device than the one/.test(l)), "another device's key in the channel a device offered: refused, though it's paired too", d.failed);
  B.client.close(); await d.pc.close();
}

// ---- where its checks go
{
  const lan = Object.values(networkInterfaces()).flat().find((x) => x.family === "IPv4" && !x.internal)?.address;
  const listen = (ip) => new Promise((r) => { const u = createSocket("udp4"); u.n = 0; u.on("message", () => u.n++); u.bind(0, ip, () => r(u)); });
  const here = await listen("127.0.0.1"), there = await listen(lan);
  const c = (u, ip) => ({ ip, port: u.address().port, priority: 9, type: "host" });
  const o = await offer(A.client, (s) => ({ ...s, candidates: [c(here, "127.0.0.1"), c(there, lan)] }));
  await sleep(1500);
  ok(there.n > 0 && here.n === 0, "the host sends its checks to an address on its own network, and none to one it never may", [there.n, here.n]);
  here.close(); there.close(); await o.pc.close();
}

// ---- "local": only over a network this host is on. What the process that holds them is told, what it says of itself, and
//      whose checks it answers
{
  const lan = Object.values(networkInterfaces()).flat().find((x) => x.family === "IPv4" && !x.internal)?.address, here = [{ address: lan, netmask: "255.255.255.255" }];
  const script = join(home, "says-its-offer.ts"), to = join(home, "its-offer");
  writeFileSync(script, `import { writeFileSync } from "node:fs"; import { Frames, frame, KIND } from ${JSON.stringify(new URL("../src/link/direct-pipe.ts", import.meta.url).pathname)};
    const f = new Frames([KIND.offer, KIND.data, KIND.close], (x) => { if (x.kind === KIND.offer) { writeFileSync(${JSON.stringify(to)}, new TextDecoder().decode(x.body)); process.stdout.write(frame(KIND.ended, x.n)); } });
    process.stdin.on("data", (b) => f.take(b));`);
  const c = (ip) => ({ ip, port: 5001, priority: 9, type: "host" }), side = { ufrag: "abcd", pwd: "x".repeat(24), fingerprint: Array(32).fill("AB").join(":"), candidates: [c("10.99.0.7"), c("8.8.8.8"), c("10.98.0.7"), c("2607:f8b0::1")] };
  const told = {};
  for (const mode of ["local", "on"]) {
    const D = startDirect({ keys: T.keys, mode, handlers: { open() {}, text() {}, close() {} }, log() {}, limits, nets: () => [{ address: "10.99.0.2", netmask: "255.255.255.0" }], program: [process.execPath, script] });
    await D.offer({ id: "c", key: "k", onClose() {} }, side).catch(() => {});
    const x = JSON.parse(readFileSync(to, "utf8"));
    told[mode] = [x.side.candidates.map((y) => y.ip).join(), x.stun, x.nets?.map((y) => y.address).join()];
    D.stop();
  }
  ok(JSON.stringify(told) === JSON.stringify({ local: ["10.99.0.7", false, "10.99.0.2"], on: ["10.99.0.7,8.8.8.8,2607:f8b0::1", true, null] }), "\"local\": of an offer's addresses only those on a network this host is on, and nobody asked how it's seen from outside", told);

  const p = Bun.spawn([process.execPath, new URL("../src/link/direct-run.ts", import.meta.url).pathname], { stdin: "pipe", stdout: "pipe", stderr: "ignore", env: {} }), answers = new Map();
  const frames = new Frames([KIND.answer, KIND.ended, KIND.data], (f) => { if (f.kind === KIND.answer) answers.set(f.n, JSON.parse(new TextDecoder().decode(f.body))); });
  void (async () => { for await (const b of p.stdout) frames.take(b); })();
  // (a check made with the password the page was given, from an address of this device: whether it's answered)
  const asks = async (a, from) => {
    const u = createSocket("udp4"); let back = false;
    await new Promise((r) => u.bind(0, from, r));
    u.on("message", (b) => { if ((b[0] & 1) === 1) back = true; });
    const port = a.candidates.find((x) => x.ip === lan).port;
    u.send(new Message(methods.BINDING, classes.REQUEST).setAttribute("USERNAME", `${a.ufrag}:x`).setAttribute("PRIORITY", 1).addMessageIntegrity(Buffer.from(a.pwd)).addFingerprint().bytes, port, lan);
    await sleep(500); u.close();
    return back;
  };
  const of = async (n, nets) => { p.stdin.write(frame(KIND.offer, n, JSON.stringify({ side: { ...side, candidates: [] }, stun: false, ...(nets ? { nets } : {}) }))); p.stdin.flush(); await until(() => answers.has(n), 5000); return answers.get(n); };
  const any = await of(1), own = await of(2, here), other = await of(3, [{ address: "10.99.0.2", netmask: "255.255.255.0" }]);
  ok(any.candidates.some((x) => x.ip === lan) && own.candidates.map((x) => x.ip).join() === lan && other.candidates.length === 0, "…of its own addresses it gives only those", [any.candidates, own.candidates, other.candidates]);
  const got = [await asks(any, lan), await asks(any, "127.0.0.1"), await asks(own, lan), await asks(own, "127.0.0.1")];
  ok(got.join() === "true,true,true,false", "…and a check from anywhere else isn't answered, though it has the password", got);
  p.kill();
}

// ---- what's over isn't kept by the connection it was offered over
{
  const D = startDirect({ keys: T.keys, mode: "local", handlers: { open() {}, text() {}, close() {} }, log() {}, limits: { ...limits, openMs: 1500 } });
  const hooks = new Set(), from = (key) => ({ id: key, key, onClose(f) { hooks.add(f); return () => hooks.delete(f); } }), pcs = [];
  for (let i = 0; i < 5; i++) pcs.push((await offer({ call: async (_, side) => ({ result: await D.offer(from(`k${i}`), side) }) })).pc);
  const device = newDevice(), o = await offer({ call: async (_, side) => ({ result: await D.offer(from(keyOf(device)), side) }) }), n = hooks.size, socket = await o.open();
  const up = connectClient({ hostId: T.keys.id, hostKey: T.keys.noise.raw, socket, device });
  socket.onopen();
  ok(!!(await Promise.race([up, sleep(3000)]))?.client && n > 1 && await until(() => D.size === 1, 5000) && hooks.size === 0, "attempts that came to nothing, and one that came to a connection: none of them waits any more for the offer's connection to close", { n, hooks: hooks.size, size: D.size });
  D.stop(); for (const x of [...pcs, o.pc]) await x.close();
}

// ---- nothing stays open
const taken = async (a) => { const u = createSocket(a.ip.includes(":") ? "udp6" : "udp4"); const r = await new Promise((r) => { u.once("error", () => r(true)); u.bind(a.port, a.ip, () => r(false)); }); try { u.close(); } catch {} return r; };
{
  const o = await offer(A.client), a = o.reply.result.candidates[0];
  const at0 = await taken(a);
  await sleep(limits.openMs + 1200);
  ok(at0 && !(await taken(a)) && T.direct.size === 0, "an offer nothing comes of: its port is closed in seconds", [at0, a]);
  await o.pc.close();
  const B = await paired(), p = await offer(B.client), b = p.reply.result.candidates[0];
  B.client.close();
  ok(await until(() => T.direct.size === 0, 1500) && await until(async () => !(await taken(b)), 1500), "the connection it was offered over closes: so does the attempt");
  await p.pc.close();
  const o1 = await offer(A.client), o2 = await offer(A.client);
  ok(o2.reply.result && T.direct.size === 1, "a second offer on a connection takes the place of the first", T.direct.size);
  await o1.pc.close(); await o2.pc.close();
  await until(() => T.direct.size === 0, 5000);
}

// ---- a device removed
{
  const B = await paired(), d = await direct(B.client, B.device);
  await d.client.hello();
  const C = await connectClient({ ...at(T), device: B.device });
  await C.client.hello();
  const p = await offer(C.client);
  ok(T.direct.size === 2 && !!p.reply.result, "(a device with a direct connection, and an attempt beside it)", T.direct.size);
  // (not only once the relay has closed the connection it was made over, which may take its time)
  const ends = [], was = T.direct.removed;
  T.direct.removed = (key) => { const n = T.direct.size; was(key); ends.push(n - T.direct.size); };
  const t0 = performance.now();
  await A.client.call("device.remove", { key: B.device && (await B.client.call("chat.echo", { text: "" })).result.id });
  const c = await Promise.race([d.client.closed, sleep(3000)]);
  ok(c?.code === 4403 && performance.now() - t0 < 1000 && ends.join() === "1" && T.direct.size === 0, "a device removed: its direct connection ends at once, told why, and its attempt too", [c, ends, T.direct.size]);
  T.direct.removed = was;
  await d.pc.close(); await p.pc.close();
}

// ---- a message with more in it than one may have: that connection ends, and no other
{
  const B = await paired(), other = await direct(B.client, B.device);
  await other.client.hello();
  const pid = T.direct.pid, ends = async (d) => Promise.race([new Promise((r) => { const was = d.socket.onclose; d.socket.onclose = (e) => { was?.(e); r(e); }; }), sleep(6000)]);
  const d = await direct(A.client, A.device), one = ends(d);
  await d.client.hello();
  d.pc.sctpTransport.setRemoteMaxMessageSize(1 << 30);
  d.socket.send(new Uint8Array(100_000));
  const c = await one;
  ok(c?.code === 4413 && T.direct.pid === pid && (await other.client.call("chat.echo", { text: "x" })).result?.via === "direct", "a message of 100 KB: that connection is closed, told why; the others go on", c);
  await d.pc.close();
  // (one that takes no notice of how much the other side has room for, and never ends its message)
  const e = await direct(A.client, A.device), two = ends(e);
  await e.client.hello();
  e.pc.sctpTransport.setRemoteMaxMessageSize(1 << 30);
  Object.defineProperty(e.pc.sctpTransport.sctp, "peerAdvertisedRwnd", { get: () => 1 << 30, set() {} });
  // (how much of it was still to be sent when that was said)
  const g = await (e.socket.send(new Uint8Array(24 << 20)), two), left = e.pc.sctpTransport.sctp.outboundQueue.length;
  await e.pc.close(); // (this side is one thread, and still busy sending)
  ok(g?.code === 4413 && T.direct.pid === pid && left > 0 && (await other.client.call("chat.echo", { text: "x" })).result?.via === "direct", "…one of 24 MB, which is not waited for: told before the end of it was sent", [g, left]);
  other.client.close(); await other.pc.close(); B.client.close();
  await until(() => T.direct.size === 0, 5000);
}

// ---- the process dies
{
  const d = await direct(A.client, A.device);
  await d.client.hello();
  const pid = T.direct.pid, n = T.connections();
  process.kill(pid, "SIGKILL");
  ok(await until(() => T.connections() === n - 1 && T.direct.size === 0, 3000) && lines.some((l) => /the process of the direct connections ended/.test(l)), "the process that holds them dies: the host sees those connections closed, and goes on", T.connections());
  await d.pc.close();
  const e = await direct(A.client, A.device);
  ok((await e.client?.hello())?.result && T.direct.pid !== pid, "…and the next offer starts another");
  e.client?.close(); await e.pc.close();
  await until(() => T.direct.size === 0, 5000);
}

// ---- how many
{
  const many = [];
  for (let i = 0; i < 4; i++) { const c = (await connectClient({ ...at(T), device: A.device })).client; await c.hello(); many.push({ c, o: await offer(c) }); }
  ok(many.slice(0, 3).every((x) => x.o.reply.result) && many[3].o.reply.error?.data?.reason === "limit", "so many connections at once for a device", many.map((x) => x.o.reply.error?.message ?? "ok"));
  for (const x of many) { x.c.close(); await x.o.pc.close(); }
  await until(() => T.direct.size === 0, 5000);
  const few = host("few", { mode: "local", limits: { offersPerDevice: 2, offers: 3 } });
  await until(() => few.link.up);
  const B = await paired(few), C = await paired(few), said = [];
  for (const c of [B, B, B, C, C]) { const o = await offer(c.client); said.push(o.reply.error?.data?.reason ?? "ok"); await o.pc.close(); }
  ok(said.join() === "ok,ok,limit,ok,limit", "so many offers a minute for a device, and in all", said);
  const pid = few.direct.pid;
  few.stop();
  ok(!!pid && await until(() => { try { process.kill(pid, 0); return false; } catch { return true; } }, 3000), "a host that stops takes the process with it");
}

// ---- what that process says is believed in nothing: a host whose own is a stand-in that says what it never should
{
  const STUBS = new URL("./stubs/", import.meta.url).pathname, dir = join(home, "odd"), hold = join(home, "hold"), said = [];
  Object.assign(process.env, { STUB_HOLD: hold, STUB_LOG: join(home, "stub.log") });
  const program = [process.execPath, join(STUBS, "odd-direct.ts"), ""];
  const H = startHost({ dir, name: "odd", home, work: home, origins: [], site: "http://localhost", port: 0, relay: { url: origin }, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, direct: "local", directProgram: program, log: (l) => said.push(l) });
  await until(() => H.transport.link.up);
  const B = await paired(H.transport), three = [B, await paired(H.transport), await paired(H.transport)];
  const id = (await B.client.call("chat.create", { agent: "claude", title: "" })).result.conversation.id;
  const turns = () => H.chats.get(id).after(0, 1e6).filter((e) => e.method === "turn.event").map((e) => e.params.event), ended = () => turns().filter((e) => e.type === "turn_finished");
  writeFileSync(hold, "hold this");
  await B.client.call("chat.send", { conversation: id, id: "m1", text: "hold this one" });
  ok(await until(() => turns().length > 1, 10_000) && !ended().length, "(a turn runs on that host)", turns());
  for (const [i, kind] of ["null", "text", "kind", "offer", "bytes", "huge", "long", "more", "side", "noside", "many", "flood", "answers"].entries()) {
    program[2] = kind; said.length = 0;
    // (in turn, for a device's offers in a minute are few)
    const rss = process.memoryUsage.rss(), o = await offer(three[i % 3].client), t0 = performance.now(), pid = H.transport.direct.pid;
    const over = await until(() => H.transport.direct.pid === undefined && H.transport.direct.size === 0, 5000), t1 = performance.now();
    const echo = await B.client.call("ping", {}, 3000), about = said.filter((l) => /^\[direct\]/.test(l));
    ok(over && (kind === "answers" || !!o.reply.error) && !!echo.result && performance.now() - t1 < 1500 && about.length === 1 && /said (something it never should|too much)/.test(about[0]) && !ended().length, `it says ${kind}: ended, said once in the log; the relay's connection and the turn go on`, { over, reply: o.reply.error, echo, about, pid, ms: t1 - t0, ended: ended() });
    // (it writes without end, and says that 4 GB are one message)
    if (kind === "huge") ok(t1 - t0 < 1500 && process.memoryUsage.rss() - rss < 100 << 20, "…at the head of the message, none of which is held", [t1 - t0, (process.memoryUsage.rss() - rss) >> 20]);
    await o.pc.close();
  }
  rmSync(hold);
  ok(await until(() => ended().length === 1, 10_000), "…and the turn comes to its end", turns().map((e) => e.type));
  for (const x of three) x.client.close();
  H.stop();
}

// ---- what fails in the host as such a connection opens, speaks or closes ends that connection, not the host
{
  for (const at of ["open", "text", "close"]) {
    const log = [], calls = [], h = Object.fromEntries(["open", "text", "close"].map((k) => [k, () => { calls.push(k); if (k === at) throw new Error(`no ${k}`); }]));
    const D = startDirect({ keys: T.keys, mode: "local", handlers: h, log: (l) => log.push(l), limits });
    const device = newDevice(), key = keyOf(device);
    const o = await offer({ call: async (_, side) => ({ result: await D.offer({ id: "c", key, onClose() {} }, side) }) }), socket = await o.open();
    const up = connectClient({ hostId: T.keys.id, hostKey: T.keys.noise.raw, socket, device });
    socket.onopen();
    const c = (await Promise.race([up, sleep(3000)]))?.client;
    void c?.call("ping", {}, 500);
    await sleep(300);
    await o.pc.close();
    ok(await until(() => D.size === 0, 5000) && calls.includes(at) && log.some((l) => l.includes(`no ${at}`)) && !log.some((l) => /their pages/.test(l)), `it fails as one ${at === "open" ? "opens" : at === "text" ? "speaks" : "closes"}: logged, that connection is over, and the host and the other connections go on`, { calls, log });
    D.stop();
  }
}
// ---- a process that takes nothing any more: what waits for it has an end
{
  const log = [], device = newDevice(); let conn = null;
  const D = startDirect({ keys: T.keys, mode: "local", handlers: { open(c) { conn = c; }, text() {}, close() {} }, log: (l) => log.push(l), limits });
  const o = await offer({ call: async (_, side) => ({ result: await D.offer({ id: "c", key: keyOf(device), onClose() {} }, side) }) }), socket = await o.open();
  const up = connectClient({ hostId: T.keys.id, hostKey: T.keys.noise.raw, socket, device });
  socket.onopen();
  await Promise.race([up, sleep(3000)]);
  process.kill(D.pid, "SIGSTOP");
  for (let i = 0; i < 100 && D.size; i++) { conn?.send("x".repeat(1 << 20)); await sleep(1); }
  ok(!!conn && await until(() => D.size === 0 && D.pid === undefined, 3000) && log.some((l) => /took nothing any more/.test(l)), "a process that takes nothing any more is ended, before more than 80 MB wait for it", log);
  D.stop(); await o.pc.close();
}
// ---- a host that takes nothing from the process, and a page that takes nothing from it: more than 40 MB never wait there
for (const stuck of ["host", "page"]) {
  const p = Bun.spawn([process.execPath, new URL("../src/link/direct-run.ts", import.meta.url).pathname], { stdin: "pipe", stdout: "pipe", stderr: "ignore", env: {} }), out = p.stdout.getReader();
  let answer = null, ended = false;
  const frames = new Frames([KIND.answer, KIND.ended, KIND.data], (f) => { if (f.kind === KIND.answer) answer = JSON.parse(new TextDecoder().decode(f.body)); else if (f.kind === KIND.ended) ended = true; });
  const read = async (until) => { while (!until()) { const r = await out.read(); if (r.done) return; frames.take(r.value); } };
  const o = await offer({ call: async (_, side) => { p.stdin.write(frame(KIND.offer, 1, JSON.stringify({ side, stun: false }))); p.stdin.flush(); await read(() => answer); return { result: answer }; } }), socket = await o.open();
  const end = new Promise((r) => { socket.onclose = r; });
  const piece = new Uint8Array(60_000), n = Math.ceil((60 << 20) / piece.length);
  let c;
  if (stuck === "host") {
    for (let i = 0; i < n; i++) socket.send(piece);
    c = await Promise.race([end, sleep(20_000)]);
  } else {
    // (its window shut: it says that it has no room)
    Object.defineProperty(o.pc.sctpTransport.sctp, "advertisedRwnd", { get: () => 0, set() {} });
    void read(() => ended);
    for (let i = 0; i < n && !ended; i++) { p.stdin.write(frame(KIND.data, 1, piece)); await p.stdin.flush(); }
    c = await until(() => ended, 8000) ? { code: 4413 } : null;
  }
  ok(c?.code === 4413, `a ${stuck} that takes nothing of what's sent to it: that connection is closed before 60 MB wait for it`, c);
  p.kill(); await o.pc.close();
}
A.client.close(); T.stop(); relay.stop();
done();
