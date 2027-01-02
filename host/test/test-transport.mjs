// The transport (host/src/transport.ts) on loopback, with a test client over the Noise channel: loopback is never
// trusted because it's local (pairing without the code refused), hello first and only, device.add refused without
// the person's confirmation, device.remove ending a live session at once and its next call refused, the idle limits,
// what an unpaired connection may send, and a client that doesn't read what it's sent for a while.
//   bun host/test/test-transport.mjs
// ci: checks.1 order=60 runner=bun
import { join } from "node:path";
import { ERR } from "../src/protocol.ts";
import { fingerprint } from "../src/sessions.ts";
import { startLoopback } from "../src/link/loopback.ts";
import { startTransport } from "../src/transport.ts";
import { VerbTable } from "../src/verbs.ts";
import { connectClient, keyOf, newDevice, pairedClient } from "./client.mjs";
import { check, freePort, tempHome, until } from "./kit.mjs";
import { sleep, watchdog } from "./relay-kit.mjs";

const c0 = check("transport");
const ok = watchdog(c0.ok), done = c0.done;
const home = tempHome();
let clock = Date.now();
const lines = [];
const verbs = new VerbTable();
verbs.register({ name: "chat.echo", params: (r) => r, handler: (p, ctx) => ({ said: p?.text, kind: ctx.peer.kind, id: ctx.peer.id }) });
let much = 0, onMuch = () => {};
verbs.register({ name: "chat.much", params: (r) => r, handler: (p, ctx) => { much++; onMuch(ctx); return { i: p.i, text: "x".repeat(p.size) }; } });
let gate = null, waiting = 0;
verbs.register({ name: "chat.waits", params: (r) => r, handler: async () => { waiting++; await gate; return {}; } });
const hooks = [];
verbs.register({ name: "chat.hooks", params: (r) => r, handler: (_, ctx) => { const off = ["a", "b", "c"].map((x) => ctx.conn.onClose(() => hooks.push(x))); off[1](); off[1](); return {}; } });
const T = startTransport({ stateDir: join(home, "state"), verbs, host: { name: "test host" }, loopback: { port: await freePort(), origins: ["https://sagebrush.example"] }, log: (l) => lines.push(l), sessions: { now: () => clock } });
const at = { url: `ws://127.0.0.1:${T.loopbackPort}/sagebrush`, hostId: T.keys.id, hostKey: T.keys.noise.raw };
const within = (p, ms = 5000) => Promise.race([p, sleep(ms).then(() => ({ code: "timeout" }))]);
const pair = async (kind = "browser") => { const device = newDevice(); const { code } = T.pairing(); const r = await pairedClient({ yes: T, ...at, device }, { kind, code }); return { device, ...r }; };
/** The person's yes to the next device that comes (slow-reader.mjs). */
const yesToNext = () => until(() => { const d = T.sessions.list().devices.find((x) => x.unanswered); return !!d && T.sessions.answerHere(d.key); }, 5000);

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

// ---- a new one that nobody answers for in its time: it's told, and so is the other, over a restart too
{
  const dir = join(home, "asks"), start = async (ms) => startTransport({ stateDir: dir, verbs: new VerbTable(), host: { name: "asks" }, loopback: { port: await freePort(), origins: [] }, log() {}, sessions: { askTtlMs: ms } });
  const to = (X, device) => ({ url: `ws://127.0.0.1:${X.loopbackPort}/sagebrush`, hostId: X.keys.id, hostKey: X.keys.noise.raw, device }), over = (c) => c.notes.filter((m) => m.method === "device.over" && ["time", "asked"].includes(m.params.why)).length;
  const X = await start(1500), a = newDevice(), b = newDevice(), A = await pairedClient(to(X, a), { code: X.pairing().code }), B = await pairedClient(to(X, b), { code: X.pairing().code });
  const early = over(B.client);
  ok(B.reply.result.answered === false && B.reply.result.ends > Date.now() && await until(() => over(A.client) === 1 && over(B.client) === 1, 5000) && !early, "its time over: both are told, once it is", [A.client.notes, B.client.notes]);
  await B.client.call("device.ask", {});
  ok(await until(() => over(A.client) === 2 && over(B.client) === 2, 5000), "asked anew, and over again: told again");
  await B.client.call("device.ask", {}); X.stop();
  const Y = await start(1500), B2 = await pairedClient(to(Y, b), {});
  ok(B2.reply.result.answered === false && (B2.reply.result.over === "asked" || await until(() => over(B2.client) === 1, 5000)), "a host started again goes on with the time that was left", B2.reply);
  // (that was its third request)
  const no = await B2.client.call("device.ask", {}), A2 = await pairedClient(to(Y, a), {}), its = async () => (await A2.client.call("device.list", {})).result, one = (l) => l.devices.find((d) => !d.answered);
  ok(await until(() => over(B2.client) > 0 || B2.reply.result.over, 5000) && one(await its())?.over === "asked", "it has asked as often as it may: the list says so", await its());
  ok((await B2.client.call("device.ask", {})).result?.over === "asked", "…and so is it told", no);
  // (another connection of one that waits: nothing on it either; two more wait, and the next is refused)
  const B3 = await pairedClient(to(Y, b), {}), more = []; for (let i = 0; i < 2; i++) more.push(await pairedClient(to(Y, newDevice()), { code: Y.pairing().code }));
  const link = Y.pairing().code, D = newDevice(), many = await pairedClient(to(Y, D), { code: link });
  ok(many.reply.error?.data?.reason === "many" && await until(() => A2.client.notes.some((m) => m.method === "device.turnedAway" && m.params.n === 1), 5000) && (await its()).turnedAway === 1, "three wait: the next is refused, and the person's browser hears it", many.reply);
  Y.sessions.remove(keyOf(a), Y.sessions.list().devices.find((d) => d.unanswered && d.key !== keyOf(b)).key);
  ok((await pairedClient(to(Y, D), { code: link })).reply.result?.answered === false, "…its link is still good once there's room");
  const list = await B3.client.call("device.list", {}), other = await B3.client.call("device.remove", { key: keyOf(a) });
  ok(list.error?.data?.reason === "unanswered" && other.error?.data?.reason === "unanswered" && [B2, B3].every((x) => x.client.notes.every((m) => m.method === "device.over")), "one that waits is told nothing on a second connection, and can remove nobody else", [B2.client.notes, B3.client.notes]);
  ok((await B3.client.call("device.remove", { key: keyOf(b) })).result?.removed === true && await until(() => B2.client.closeInfo && B3.client.closeInfo, 5000) && Y.sessions.hello(keyOf(b), { kind: "browser" }).reason === "removed", "…but itself: both its connections end, and its key is refused", B3.client.closeInfo);
  Y.stop();
}

// ---- pairing, and hello first and only
let A;
{
  A = await pair("cli");
  const res = A.reply?.result;
  ok(res && res.protocol === 1 && res.host.id === T.keys.id && res.host.name === "test host" && res.client.kind === "cli" && res.device.fingerprint === fingerprint(keyOf(A.device)) && res.paired === "new", "the code over loopback: paired; hello answers the version, the host, the client's kind and its fingerprint", A.reply);
  ok(res?.deployment === "account", "…and how the host is deployed: its agents run as the person's own user", res?.deployment);
  {
    // (in a container: said in the first answer a browser gets there, before anybody let it in, and in each after)
    const was = process.env.SB_HOST_CONTAINER, device = newDevice(), { code } = T.pairing(); process.env.SB_HOST_CONTAINER = "1"; let one, two;
    try { one = await pairedClient({ ...at, device }, { kind: "browser", code }); two = await pairedClient({ ...at, device }, { kind: "browser" }); } finally { if (was === undefined) delete process.env.SB_HOST_CONTAINER; else process.env.SB_HOST_CONTAINER = was; }
    ok(!("container" in res) && one.reply.result?.paired === "new" && one.reply.result.answered === false && one.reply.result.container === true && two.reply.result?.container === true && one.reply.result.deployment === "account", "a host in a container says so, from its first answer on; another says nothing of it", [one.reply, two.reply]);
    for (const x of [one, two]) x.client.close(); T.sessions.remove(keyOf(device), keyOf(device));
  }
  const echo = await A.client.call("chat.echo", { text: "hi" });
  ok(echo.result?.said === "hi" && echo.result.kind === "cli" && echo.result.id === keyOf(A.device), "calls run with the caller's kind and device key from the channel, not from params", echo);
  const again = await A.client.hello({ kind: "cli" });
  ok(again.error?.code === ERR.NOT_ALLOWED && A.client.closeInfo === null, "a second hello on a paired connection: refused, nothing else changes");
  const bad = await A.client.call("chat.echo", "not an object");
  ok(bad.error?.code === -32600 && bad.result === undefined, "params neither an object nor a list: -32600 (JSON-RPC 2.0), not run", bad);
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
  ok(hostKind.error?.code === ERR.NOT_ALLOWED, "a client saying it's another host: refused, as none works with this one", hostKind);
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

// ---- the port it listens on for its own device, and whether it takes a page there
{
  const say = async (extra) => (await (await connectClient({ ...at, device: A.device })).client.call("hello", { protocol: 1, client: { kind: "cli" }, ...extra })).result?.loopback;
  const none = await say({}), yes = await say({ page: "https://sagebrush.example" }), no = await say({ page: "https://other.example" });
  ok(none.port === T.loopbackPort && !("page" in none) && yes.port === T.loopbackPort && yes.page === true && no.page === false, "hello says the host's own port, and whether the page that asks is taken there", { none, yes, no });
  ok((await say({ page: 7 }))?.port === T.loopbackPort && !("page" in (await say({ page: "x".repeat(300) }))), "…a page that isn't one, or is too long, isn't read");
  const from = (origin) => fetch(`http://127.0.0.1:${T.loopbackPort}/sagebrush`, { headers: { origin } });
  const count = (s) => lines.filter((l) => l.includes(s)).length;
  for (let i = 0; i < 3; i++) await from("http://localhost:41961");
  const how = () => lines.some((l) => l.includes("--origin=https://sagebrush.example --origin=http://localhost:41961")), before = how();
  ok(count("a page of http://localhost:41961 was refused") === 1 && !before, "a page refused there is in the log, once", lines);
  for (let i = 0; i < 3; i++) await say({ page: "http://localhost:41961" });
  ok(count("a page of http://localhost:41961 was refused") === 2 && how(), "the log gives the install command only for a page a paired browser named, beside the ones there are, and once", lines);
  const n = lines.length;
  await from("https://a$b.example"); await say({ page: "https://a$c.example" });
  ok(lines.length === n + 2 && lines.slice(n).every((l) => /a page was refused/.test(l) && !/a\$|--origin/.test(l)), "…with a plain address", lines.slice(n));
  const said = [], L = startLoopback({ ...T, origins: ["https://a$b.example"], port: 0, log: (l) => said.push(l) });
  ok(!L.takes("https://plain.example") && said.length === 1 && said[0].includes("a page of https://plain.example was refused") && !/a\$|--origin/.test(said[0]), "…also of those that are allowed already", said);
  L.stop();
  await from("null"); await from("https://a.example/evil; rm");
  for (let i = 0; i < 40; i++) await from(`https://p${i}.example`);
  // (three were named by a paired browser)
  ok(count(" was refused: it isn't one") === 23 && count("other.example was refused") === 1 && !lines.some((l) => /example\/evil|page of null/.test(l)), "…at most twenty of them, and only what is a page's address", count(" was refused: it isn't one"));
  const C = await connectClient({ ...at, device: A.device });
  await C.client.hello({ kind: "cli" }); await C.client.call("chat.hooks", {}); C.client.close();
  ok(await until(() => hooks.length === 2, 3000) && hooks.join() === "a,c", "what waits for a connection to close runs then, and one that was taken off again doesn't", hooks);
  ok((await A.client.call("ping", {})).result !== undefined, "ping is answered");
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

// ---- JSON-RPC 2.0's errors on a paired connection, and a reply too large for the channel
{
  const E = await pair();
  let runs = 0;
  verbs.register({ name: "chat.count", params: (r) => r, handler: () => ++runs });
  verbs.register({ name: "chat.big", params: (r) => r, handler: () => "a".repeat(16777216) });
  verbs.register({ name: "chat.bigint", params: (r) => r, handler: () => ({ n: 1n }) });
  const noteFor = async (id, from) => { for (let i = 0; i < 100; i++) { const m = E.client.notes.slice(from).find((x) => x.id === id); if (m) return m; await sleep(20); } return null; };
  let from = E.client.notes.length;
  E.client.sendText("{");
  const parse = await noteFor(null, from);
  ok(parse?.error?.code === -32700, "text that isn't JSON: -32700 (a parse error), not -32600", parse);
  for (const [what, m] of [["jsonrpc \"1.0\"", { jsonrpc: "1.0", id: 901, method: "chat.count", params: {} }], ["no jsonrpc", { id: 902, method: "chat.count", params: {} }], ["a list as the message", [{ jsonrpc: "2.0", id: 903, method: "chat.count" }]]]) {
    from = E.client.notes.length;
    E.client.sendText(JSON.stringify(m));
    const r = await noteFor(m.id ?? null, from);
    ok(r?.error?.code === -32600 && runs === 0, `a request with ${what}: -32600, and never run`, r);
  }
  ok((await E.client.call("chat.count", {})).result === 1, "(a well-formed request runs)");
  const big = await E.client.call("chat.big", {}, 15_000);
  ok(big.error?.code === -32603 && /larger than the channel/.test(big.error.message), "a reply larger than the channel's 16 MiB: a bounded -32603 error, not silence", big.error ?? big);
  ok((await E.client.call("chat.echo", { text: "after" })).result?.said === "after", "…and the connection goes on");
  const nj = await E.client.call("chat.bigint", {}, 5_000);
  ok(nj.error?.code === -32603 && /isn't JSON/.test(nj.error.message), "a reply that isn't JSON (a BigInt): a -32603 error saying so, not silence", nj.error ?? nj);
  ok((await E.client.call("chat.echo", { text: "after2" })).result?.said === "after2", "…and the connection goes on");
  E.client.close();
}

// ---- self-removal: the reply first, then the close
{
  const F = await pair();
  const rm = await F.client.call("device.remove", { key: keyOf(F.device) });
  ok(rm.result?.removed === true && (await within(F.client.closed)).code === 4403, "device.remove of the caller's own key: {removed: true}, then the connection closed (4403)", { rm, close: F.client.closeInfo });
}

// ---- a logger that throws stops nothing
{
  const T3 = startTransport({ stateDir: join(home, "state3"), verbs: new VerbTable(), host: { name: "h3" }, loopback: { port: await freePort(), origins: [] }, log: () => { throw new Error("EPIPE: the log is gone"); } });
  const at3 = { url: `ws://127.0.0.1:${T3.loopbackPort}/sagebrush`, hostId: T3.keys.id, hostKey: T3.keys.noise.raw };
  const P = await pairedClient({ ...at3, device: newDevice() }, { code: T3.pairing().code });
  const Qd = newDevice();
  const Q = await pairedClient({ ...at3, device: Qd }, { code: T3.pairing().code });
  await sleep(50);
  ok(P.reply?.result?.paired === "new" && Q.reply?.result?.paired === "new" && P.client.notes.some((m) => m.method === "device.added" && m.params.fingerprint === fingerprint(keyOf(Qd))), "with a logger that throws: pairing works and the other device hears device.added", P.client.notes);
  const rm = await P.client.call("device.remove", { key: keyOf(Qd) });
  ok(rm.result?.removed === true && (await within(Q.client.closed, 2000)).code === 4403, "…and device.remove still ends the removed device's connection at once", { rm, q: Q.client.closeInfo });
  T3.stop();
}

// ---- a start that fails leaves nothing behind: no registration at the relay
{
  const { startRelay } = await import("../src/relay/relay.ts");
  const { openAdmission } = await import("../src/relay/admission.ts");
  const { loadKeys } = await import("../src/link/keys.ts");
  const rp = await freePort();
  const R = startRelay({ origin: `ws://127.0.0.1:${rp}`, port: rp, admit: openAdmission, log: () => {}, meter: () => {} });
  const { createServer } = await import("node:net");
  const taken = createServer(); const port = await freePort();
  await new Promise((r) => taken.listen(port, "127.0.0.1", r));
  let e = null;
  try { startTransport({ stateDir: join(home, "state4"), verbs: new VerbTable(), host: { name: "h4" }, relay: { url: R.url }, loopback: { port, origins: [] }, log: () => {} }); } catch (x) { e = x; }
  await sleep(500);
  const id = loadKeys(join(home, "state4")).id;
  ok(e && !R.has(id), "the loopback port taken: the start throws, and the host never registered at the relay", e?.message);
  const good = startTransport({ stateDir: join(home, "state4"), verbs: new VerbTable(), host: { name: "h4" }, relay: { url: R.url }, loopback: { port: await freePort(), origins: [] }, log: () => {} });
  ok(await until(() => R.has(id), 5000), "(the same host with a free port: registered at that relay)");
  good.stop();
  taken.close(); R.stop();
}

// ---- the relay's sign-in token goes only over TLS or to this machine
{
  const { dial, tokenGoesSafely } = await import("../src/link/relaylink.ts");
  const { pairingUrl } = await import("../src/link/pair-link.ts");
  for (const u of ["wss://relay.example", "https://relay.example/x", "ws://127.0.0.1:41970", "ws://127.9.0.1", "ws://localhost:8080", "ws://LOCALHOST", "http://[::1]:41970", "ws://site.localhost:8787/relay"])
    ok(tokenGoesSafely(u), `the token may go to ${u}`);
  for (const u of ["ws://relay.example", "http://relay.example", "ws://10.0.0.5:41970", "ws://128.0.0.1", "ws://127.0.0.1.example", "ws://localhost.example", "ws://[::2]", "ws://site.localhost.example", "ws://notlocalhost"])
    ok(!tokenGoesSafely(u), `the token never goes to ${u}`);
  // (a .localhost name could be anyone's address, as a resolver answers: the socket goes to 127.0.0.1 itself, the name
  // only in its Host header)
  const hosts = [];
  const web = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (r, s) => { hosts.push(r.headers.get("host") + new URL(r.url).pathname); return s.upgrade(r) ? undefined : new Response("no", { status: 400 }); }, websocket: { message() {} } });
  const ws = dial(`ws://site.localhost:${web.port}/relay/v1/host`);
  const up = await new Promise((res) => { ws.onopen = () => res(true); ws.onerror = () => res(false); });
  ok(up && new URL(ws.url).hostname === "127.0.0.1" && hosts.join() === `site.localhost:${web.port}/relay/v1/host`, "a ws: .localhost relay is dialed at 127.0.0.1, whatever a resolver says of the name, with the name as its Host", { url: ws.url, hosts });
  ws.close(); web.stop(true);
  const other = dial("wss://site.localhost:1/relay");
  ok(new URL(other.url).hostname === "site.localhost", "…a wss: one by its name, which its certificate has to match");
  other.onerror = () => {}; other.close();
  ok(pairingUrl("http://site.localhost:8787", "x=1") === "http://site.localhost:8787/agents/#x=1", "a pairing link for a site at http://site.localhost");
  ok(pairingUrl("http://[::1]:8787", "x=1") === "http://[::1]:8787/agents/#x=1", "…and at this computer's IPv6 loopback address, http://[::1]:8787, as a server's own setup allows");
  for (const u of ["http://[::2]:8787", "http://[::ffff:192.168.1.5]:8787", "http://math.example.edu", "http://192.168.1.5:8787", "http://site.localhost.example"]) { let no = false; try { pairingUrl(u, "x=1"); } catch { no = true; } ok(no, `…none for ${u}`); }
  const { relayLink } = await import("../src/link/relaylink.ts");
  const { loadKeys } = await import("../src/link/keys.ts");
  const full = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (r, s) => (s.upgrade(r) ? undefined : new Response("no", { status: 400 })), websocket: { open(w) { w.close(4429, "this token has 16 hosts already"); }, message() {} } });
  const said = [];
  const fl = relayLink({ relay: `ws://127.0.0.1:${full.port}`, keys: loadKeys(join(home, "state7")), token: "t0ken", accept: () => ({ message() {}, closed() {} }), log: (l) => said.push(l) });
  ok(await until(() => said.length > 0, 5000) && /refused this computer: this token has 16 hosts already/.test(said[0]) && fl.state === "refused", "a relay that refuses the host with its reason: the host's log says it", said);
  fl.stop(); full.stop(true);
  const port = await freePort();
  let e = null;
  try { startTransport({ stateDir: join(home, "state6"), verbs: new VerbTable(), host: { name: "h6" }, relay: { url: "ws://relay.example", token: "t0ken" }, loopback: { port, origins: [] }, log: () => {} }); } catch (x) { e = x; }
  ok(e && /unencrypted/.test(e.message) && /wss:/.test(e.message), "a token for a plain ws: relay on another machine: the start throws, saying why", e?.message);
  const again = startTransport({ stateDir: join(home, "state6"), verbs: new VerbTable(), host: { name: "h6" }, loopback: { port, origins: [] }, log: () => {} });
  ok(again.loopbackPort === port, "…and leaves nothing running: its loopback port is free again");
  again.stop();
  const none = startTransport({ stateDir: join(home, "state6"), verbs: new VerbTable(), host: { name: "h6" }, relay: { url: "ws://relay.example" }, log: () => {} });
  ok(!!none, "the same relay with no token: starts (nothing secret to send)");
  none.stop();
}

// ---- a link stopped while it waits to reconnect: the process exits at once
{
  const src = (f) => JSON.stringify(new URL(`../src/${f}`, import.meta.url).pathname);
  const script = join(home, "stop-exit.ts");
  const { writeFileSync } = await import("node:fs");
  writeFileSync(script, `
import { startRelay } from ${src("relay/relay.ts")};
import { startTransport } from ${src("transport.ts")};
import { VerbTable } from ${src("verbs.ts")};
const rp = ${await freePort()};
const R = startRelay({ origin: "ws://127.0.0.1:" + rp, port: rp, admit: () => null, log: () => {}, meter: () => {} });
const T = startTransport({ stateDir: ${JSON.stringify(join(home, "state5"))}, verbs: new VerbTable(), host: { name: "h5" }, relay: { url: R.url }, log: () => {} });
for (let i = 0; i < 200 && T.link.state !== "not admitted"; i++) await new Promise((r) => setTimeout(r, 25));
T.stop(); R.stop();
console.log("stopped " + T.link.state);
`);
  const { spawn } = await import("node:child_process");
  const child = spawn(process.execPath, [script], { stdio: ["ignore", "pipe", "inherit"] });
  let outText = "", stoppedAt = 0;
  child.stdout.on("data", (b) => { outText += b; if (!stoppedAt && outText.includes("stopped")) stoppedAt = Date.now(); });
  const exited = await within(new Promise((r) => child.on("exit", () => r(Date.now()))), 20_000);
  if (typeof exited !== "number") child.kill("SIGKILL");
  ok(/stopped not admitted/.test(outText) && typeof exited === "number" && exited - stoppedAt < 3000, "registration declined, then the link and relay stopped: the process exits at once (no reconnect timer left)", { outText, ms: typeof exited === "number" ? exited - stoppedAt : exited });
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

// ---- another host of the person's that stops being one, nobody having said so to this transport (hostsChanged)
{
  let linked = true, came = 0; const waits = [], verbs = new VerbTable(), device = newDevice();
  verbs.register({ name: "peer.wait", peers: ["host"], params: () => ({}), handler: () => new Promise((r) => { waits.push(r); }) });
  const T3 = startTransport({ stateDir: join(home, "state3"), verbs, host: { name: "h3" }, loopback: { port: await freePort(), origins: [] }, log: () => {}, hosts: { linked: (k) => linked && k === keyOf(device), came: () => { came++; } } });
  const at3 = { url: `ws://127.0.0.1:${T3.loopbackPort}/sagebrush`, hostId: T3.keys.id, hostKey: T3.keys.noise.raw, device };
  const { client } = await connectClient(at3);
  const h = await client.hello({ kind: "host" });
  const one = client.call("peer.wait", {}); await until(() => waits.length === 1); waits[0]({ n: 1 });
  ok(h.result?.host.id === T3.keys.id && (await one).result?.n === 1 && came === 1, "a linked host: let in, and answered", h);
  const by = (via) => { let kind = null; const conn = { key: keyOf(device), via, id: "x", paired: false, pair: (k) => { kind = k; } }; return verbs.call("hello", { protocol: 1, client: { kind: "host" } }, { peer: { kind: "browser", id: conn.key }, protocol: 0, signal: new AbortController().signal, conn }).then((r) => [kind, r.error?.data?.reason]); };
  ok((await by("relay")).join() === "host," && (await by("direct")).join() === ",unknown", "…over the relay; over a direct connection it isn't", [await by("relay"), await by("direct")]);
  let answer = null; void client.call("peer.wait", {}).then((r) => { answer = r; });
  await until(() => waits.length === 2);
  linked = false; waits[1]({ n: 2 }); T3.notify("global.new", {});
  await sleep(300);
  ok(answer === null && !client.notes.length && client.closeInfo === null, "not one any more while a call of its is under way: no answer, and it's told nothing", [answer, client.notes]);
  const next = await client.call("ping", {});
  ok(!next.result && (await within(client.closed)).code === 4403, "…and its next call ends the connection", next);
  T3.stop();
}
// ---- a client on this computer that reads nothing for a while
{
  const C = await pair("cli");
  const slow = async (n, size, ms, more = {}) => {
    const p = Bun.spawn([process.execPath, join(import.meta.dir, "slow-reader.mjs"), JSON.stringify({ at: { ...at, hostKey: Buffer.from(at.hostKey).toString("base64") }, code: T.pairing().code, n, size, ms, ...more })], { stdout: "pipe", stderr: "inherit" });
    await yesToNext();
    const other = (await C.client.call("chat.echo", { text: "beside it" })).result?.said; // (the others go on)
    return { ...JSON.parse(await new Response(p.stdout).text() || "{}"), other };
  };
  const a = await slow(40, 1e6, 1500);
  ok(a.whole === 40 && a.closed === null && a.other === "beside it", "40 MB for a client that stands still a while: all of it comes once it reads on, and the connection stays", a);
  // (it stands still till the host has taken all ninety, or has ended its connection before, and no time is said here: between
  //  two calls the host may send what is ready, so for a client that read on earlier less would wait than is too much)
  const till = join(home, "taken"), on = () => void Bun.write(till, "");
  much = 0; onMuch = (ctx) => { if (much === 1) ctx.conn.onClose(on); if (much === 90) setTimeout(on, 0); };
  const b = await slow(90, 1e6, 0, { till });
  onMuch = () => {};
  ok(b.whole < 90 && b.closed === 4413 && b.other === "beside it", "90 MB: more than waits for one: its connection is closed, and it's told so", b);
  // (one that removes itself, and reads what it asked for only later: what was said before the end still comes, then the end)
  const r = await slow(1, 12e6, 1200, { leaves: true });
  ok(r.whole === 1 && r.removed === true && r.closed === 4403, "12 MB asked for, then its own device removed, and nothing read for a while: the answer comes, then the removal's, then 4403", r);
  // (…and one that never reads on)
  {
    const open = T.connections(), dead = slow(1, 12e6, 9000, { leaves: true });
    const came = await until(() => T.connections() > open, 5000), t0 = Date.now(), gone = await until(() => T.connections() <= open, 8000), took = Date.now() - t0;
    ok(came && gone && took > 1000, "a removed device that reads nothing: its connection is ended after some seconds, not when it likes", { came: !!came, gone: !!gone, took });
    await dead;
  }
  // (one that goes while it stands still, with a call the host is still at: what waited for it goes too)
  const MB = async () => { for (let i = 0; i < 3; i++) { await sleep(50); Bun.gc(true); } return Math.round(process.memoryUsage().external / 1e6); };
  let free; gate = new Promise((r) => (free = r));
  const before = await MB(), p = Bun.spawn([process.execPath, join(import.meta.dir, "slow-reader.mjs"), JSON.stringify({ at: { ...at, hostKey: Buffer.from(at.hostKey).toString("base64") }, code: T.pairing().code, n: 45, size: 1e6, ms: 30_000, waits: true })], { stderr: "inherit" }); await yesToNext();
  let held = 0; for (let k = 0; k < 60 && held < before + 25; k++) held = await MB();
  p.kill(); await p.exited;
  let after = held; for (let k = 0; k < 20 && after > before + 10; k++) after = await MB();
  ok(waiting === 1 && held >= before + 25 && after <= before + 10, "a client that goes while 45 MB wait for it, and a call of its own isn't answered yet: the host keeps none of them", { before, held, after, waiting });
  free(); C.client.close();
}
// ---- what a relay says as it closes: one short line in the log
{
  const lines = [], S = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (r, s) => (s.upgrade(r) ? undefined : new Response("no")), websocket: { open(ws) { ws.close(4429, "no\nmore\u2028hosts\x1b[2K"); }, message() {} } });
  const T4 = startTransport({ stateDir: join(home, "state4b"), verbs: new VerbTable(), host: { name: "h4" }, relay: { url: `ws://127.0.0.1:${S.port}` }, log: (l) => lines.push(l) });
  ok(await until(() => lines.some((l) => /refused this computer: no more hosts \[2K$/.test(l))) && !lines.some((l) => /[\n\u2028\x1b]/.test(l)), "why a relay closed: one line", lines);
  T4.stop(); S.stop(true);
}
T.stop();
done();
