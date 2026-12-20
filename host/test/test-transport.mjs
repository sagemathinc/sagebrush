// The transport (host/src/transport.ts) on loopback, with a test client over the Noise channel: loopback is never
// trusted because it's local (pairing without the code refused), hello first and only, device.add refused without
// the person's confirmation, device.remove ending a live session at once and its next call refused, the idle limits,
// and what an unpaired connection may send.
//   bun host/test/test-transport.mjs
// ci: checks.1 order=60 runner=bun
import { join } from "node:path";
import { ERR } from "../src/protocol.ts";
import { fingerprint } from "../src/sessions.ts";
import { startTransport } from "../src/transport.ts";
import { VerbTable } from "../src/verbs.ts";
import { connectClient, keyOf, newDevice, pairedClient } from "./client.mjs";
import { check, freePort, tempHome } from "./kit.mjs";
import { sleep, watchdog } from "./relay-kit.mjs";

const c0 = check("transport");
const ok = watchdog(c0.ok), done = c0.done;
const home = tempHome();
let clock = Date.now();
const lines = [];
const verbs = new VerbTable();
verbs.register({ name: "chat.echo", params: (r) => r, handler: (p, ctx) => ({ said: p?.text, kind: ctx.peer.kind, id: ctx.peer.id }) });
const T = startTransport({ stateDir: join(home, "state"), verbs, host: { name: "test host" }, loopback: { port: await freePort(), origins: ["https://sagebrush.example"] }, log: (l) => lines.push(l), sessions: { now: () => clock } });
const at = { url: `ws://127.0.0.1:${T.loopbackPort}/sagebrush`, hostId: T.keys.id, hostKey: T.keys.noise.raw };
const within = (p, ms = 5000) => Promise.race([p, sleep(ms).then(() => ({ code: "timeout" }))]);
const pair = async (kind = "browser") => { const device = newDevice(); const { code } = T.pairing(); const r = await pairedClient({ ...at, device }, { kind, code }); return { device, ...r }; };

// ---- loopback is not trusted
{
  const device = newDevice();
  const r = await pairedClient({ ...at, device }, {});
  ok(r.reply?.error?.code === ERR.NOT_ALLOWED && r.reply.error.data?.reason === "unknown" && r.reply.error.data.fingerprint === fingerprint(keyOf(device)), "pairing over loopback without the code: refused (loopback is never trusted), with the device's fingerprint", r.reply);
  ok((await within(r.client.closed)).code === 4401, "…and the connection closed");
  T.pairing();
  const wrong = await pairedClient({ ...at, device }, { code: "AAAABBBBCCCC" });
  ok(wrong.reply?.error?.data?.reason === "bad-code", "a wrong code over loopback: refused");
}

// ---- pairing, and hello first and only
let A;
{
  A = await pair("cli");
  const res = A.reply?.result;
  ok(res && res.protocol === 1 && res.host.id === T.keys.id && res.host.name === "test host" && res.client.kind === "cli" && res.device.fingerprint === fingerprint(keyOf(A.device)) && res.paired === "new", "the code over loopback: paired; hello answers the version, the host, the client's kind and its fingerprint", A.reply);
  const echo = await A.client.call("chat.echo", { text: "hi" });
  ok(echo.result?.said === "hi" && echo.result.kind === "cli" && echo.result.id === keyOf(A.device), "calls run with the caller's kind and device key from the channel, not from params", echo);
  const again = await A.client.hello({ kind: "cli" });
  ok(again.error?.code === ERR.NOT_ALLOWED && A.client.closeInfo === null, "a second hello on a paired connection: refused, nothing else changes");
  const bad = await A.client.call("chat.echo", "not an object");
  ok(bad.result?.said === undefined, "(a verb's own params check still runs)");
  const unk = await A.client.call("nope.x", {});
  ok(unk.error?.code === ERR.UNKNOWN_METHOD, "an unknown method: UNKNOWN_METHOD");

  const first = await connectClient({ ...at, device: newDevice() });
  first.client.sendText(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "chat.echo", params: { text: "x" } }));
  ok((await within(first.client.closed)).code === 4400, "any call before hello: the connection closed (4400)");
  const big = await connectClient({ ...at, device: newDevice() });
  big.client.sendText(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "hello", params: { protocol: 1, client: { kind: "browser" }, pad: "x".repeat(9000) } }));
  ok((await within(big.client.closed)).code === 4400, "a hello over 8 KiB: the connection closed before it's read");
  const twice = await connectClient({ ...at, device: newDevice() });
  twice.client.sendText(JSON.stringify({ jsonrpc: "2.0", method: "hello", params: { protocol: 1, client: { kind: "browser" } } }));
  ok((await within(twice.client.closed)).code === 4400, "a hello without an id (a notification): closed");
  const vv = await connectClient({ ...at, device: newDevice() });
  const ver = await vv.client.call("hello", { protocol: { min: 2, max: 3 }, client: { kind: "browser" } });
  ok(ver.error?.code === ERR.PROTOCOL_UNSUPPORTED && ver.error.data?.protocol?.max === 1, "no version in common: PROTOCOL_UNSUPPORTED with the host's range", ver);
  const hk = await connectClient({ ...at, device: newDevice() });
  const hostKind = await hk.client.call("hello", { protocol: 1, client: { kind: "host" }, code: T.pairing().code });
  ok(hostKind.error?.code === ERR.BAD_PARAMS, "a client saying it's a peer host: refused (host to host isn't in this slice)", hostKind);
  const evil = await fetch(`http://127.0.0.1:${T.loopbackPort}/sagebrush`, { headers: { origin: "https://evil.example" } });
  ok(evil.status === 403, "a browser page from an origin not on the list: refused before the handshake");
  const g = await connectClient({ ...at, device: newDevice() });
  g.client.ws.send(new Uint8Array(100));
  ok((await within(g.client.closed)).code === 4400, "a message that isn't the channel's next: closed (4400)");
  const tx = await connectClient({ ...at, device: newDevice() });
  tx.client.ws.send("a text frame");
  ok((await within(tx.client.closed)).code === 4400, "a text frame instead of the channel's binary: closed (4400)");
  const { connect } = await import("node:net");
  const raw = connect(T.loopbackPort, "127.0.0.1");
  const reply = await new Promise((resolve) => {
    raw.on("connect", () => raw.write(`GET /sagebrush HTTP/1.1\r\nHost: rebound.example:${T.loopbackPort}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n`));
    raw.once("data", (b) => resolve(String(b))); raw.on("error", () => resolve(""));
  });
  raw.destroy();
  ok(/^HTTP\/1\.1 421/.test(reply), "a Host header that isn't a loopback name (a DNS rebinding): refused (421)", reply.slice(0, 40));
}

// ---- device.add: never without the person's confirmation
{
  const B = newDevice(), kb = keyOf(B);
  const noReq = await A.client.call("device.add", { key: kb, confirm: fingerprint(kb) });
  ok(noReq.error?.code === ERR.NOT_ALLOWED && /no request/.test(noReq.error.message), "device.add with a confirmation but no request before it: refused (never one step)", noReq);
  const req = await A.client.call("device.add", { key: kb, name: "phone" });
  ok(req.result?.state === "waiting" && req.result.fingerprint === fingerprint(kb), "device.add: waiting, with the new key's fingerprint to compare", req);
  const early = await pairedClient({ ...at, device: B }, {});
  ok(early.reply?.error?.data?.reason === "unknown" && early.reply.error.data.fingerprint === req.result.fingerprint, "device.add without approval: the new device is refused, and shows the same fingerprint", early.reply);
  const wrongFp = await A.client.call("device.add", { key: kb, confirm: "AAAA-BBBB-CCCC-DDDD" });
  ok(wrongFp.error?.code === ERR.NOT_ALLOWED, "a confirmation with the wrong fingerprint: refused");
  await A.client.call("device.add", { key: kb, name: "phone" });
  const notesBefore = A.client.notes.length;
  const yes = await A.client.call("device.add", { key: kb, confirm: req.result.fingerprint });
  ok(yes.result?.state === "added" && yes.result.device.fingerprint === fingerprint(kb) && yes.result.device.via === "device", "asked, then confirmed with its fingerprint: added", yes);
  await sleep(50);
  ok(A.client.notes.slice(notesBefore).some((m) => m.method === "device.added" && m.params.fingerprint === fingerprint(kb)) && lines.some((l) => l.includes(fingerprint(kb))), "a new device shows on the connected devices (device.added) and in the host's log, by its fingerprint");
  const now = await pairedClient({ ...at, device: B }, {});
  ok(now.reply?.result?.paired === "known" && now.reply.result.device.via === "device", "the added device: let in");
  const list = await A.client.call("device.list", {});
  const mine = list.result?.devices.find((d) => d.current);
  ok(list.result?.devices.length >= 2 && mine?.key === keyOf(A.device) && mine.kind === "cli" && Number.isSafeInteger(mine.lastUsed), "device.list: each device, its fingerprint, kind and last use, and which is the caller", list.result);
  now.client.close();
}

// ---- device.remove: a live session ended at once, its next call refused
{
  const C = await pair();
  ok((await C.client.call("chat.echo", { text: "a" })).result?.said === "a", "(a second device, connected)");
  const second = await pairedClient({ ...at, device: C.device }, {});
  const t0 = Date.now();
  const rm = await A.client.call("device.remove", { key: keyOf(C.device) });
  const [c1, c2] = await Promise.all([within(C.client.closed), within(second.client.closed)]);
  ok(rm.result?.removed === true && c1.code === 4403 && c2.code === 4403 && Date.now() - t0 < 2000, "device.remove ends every live connection of that device at once (4403)", { rm, c1, c2 });
  const next = await C.client.call("chat.echo", { text: "b" });
  ok(next.closed && next.result === undefined, "its next call on that connection gets nothing");
  const back = await pairedClient({ ...at, device: C.device }, {});
  ok(back.reply?.error?.data?.reason === "removed", "a new connection with that key: refused (removed)", back.reply);
  ok((await A.client.call("chat.echo", { text: "still" })).result?.said === "still", "the remover's own connection goes on");
}

// ---- the per-call check, without the transport's own close: a device let go as idle mid-connection
{
  const D = await pair();
  clock += 91 * 86400_000;
  const r = await D.client.call("chat.echo", { text: "x" });
  ok(r.error?.code === ERR.NOT_ALLOWED && r.error.data?.reason === "removed" && (await within(D.client.closed)).code === 4403, "a device no longer allowed (here, past the idle limit) is refused at its very next call, and closed", r);
  clock -= 91 * 86400_000;
}

// ---- idle connections
{
  const T2 = startTransport({ stateDir: join(home, "state2"), verbs: new VerbTable(), host: { name: "h2" }, loopback: { port: await freePort(), origins: [] }, log: () => {}, connIdleMs: 300, helloMs: 300 });
  const at2 = { url: `ws://127.0.0.1:${T2.loopbackPort}/sagebrush`, hostId: T2.keys.id, hostKey: T2.keys.noise.raw };
  const silent = await connectClient({ ...at2, device: newDevice() });
  ok((await within(silent.client.closed)).code === 4408, "a connection that doesn't say hello in time: closed (4408)");
  const p = await pairedClient({ ...at2, device: newDevice() }, { code: T2.pairing().code });
  ok(p.reply?.result?.paired === "new", "(paired)");
  ok((await within(p.client.closed)).code === 4408, "a paired connection idle past its limit: closed (4408)");
  T2.stop();
}
T.stop();
done();
