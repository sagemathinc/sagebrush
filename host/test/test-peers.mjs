// The person's hosts working together through the relay with no page open (host/src/peers/, docs/global.md): whole hosts
// over the real relay on this machine; what a page would have said (that they work together) is given to them first, and
// then no page is there. And who gets in, what they may ask, and how much.
//   bun host/test/test-peers.mjs
// ci: checks.1 order=62 runner=bun
import { webcrypto } from "node:crypto";
import { chmodSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { everTheirs, linkedHosts } from "../src/global/hostword.ts";
import { afterOf, boardOf, COPY_MAX, notesOf, textOf, trustedKeys } from "../src/global/records.ts";
import { HOST_DAY, HOST_DAY_BYTES, HOST_HOUR, HOST_SHARE, openShares, spent } from "../src/global/shares.ts";
import { openCarry } from "../src/global/carry.ts";
import { theirLine } from "../src/memory/read.ts";
import { bridgeMemory } from "../src/global/memory.ts";
import { idOf, openGlobal } from "../src/global/store.ts";
import { openMemory } from "../src/memory/store.ts";
import { budget } from "../src/link/budget.ts";
import { dialHost } from "../src/link/dialhost.ts";
import { loadKeys } from "../src/link/keys.ts";
import { startHost } from "../src/main.ts";
import { startRelay } from "../src/relay/relay.ts";
import { b64u } from "../src/relay/wire.ts";
import { Sessions } from "../src/sessions.ts";
import { VerbTable } from "../src/verbs.ts";
import { connectClient, keyOf, newDevice, pairedClient } from "./client.mjs";
import { check, freePort, tempHome, until } from "./kit.mjs";

const { ok, done } = check("peers");
const home = tempHome(), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** A browser: its signing key, and what it says as the person. */
const browser = async () => {
  const k = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]), dev = newDevice();
  const key = Buffer.from(await webcrypto.subtle.exportKey("raw", k.publicKey)).toString("base64url");
  return { dev, key, /** after: the records it comes after */ sign: async (kind, of, data, after = [], n = 1 + Math.max(0, ...after.map((x) => x.n))) => { const r = { v: 2, kind, of, after: after.map(idOf), n, by: { key }, data }; return { ...r, sig: Buffer.from(await webcrypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, k.privateKey, Buffer.from(textOf(r)))).toString("base64url") }; } };
};

// ================= whose word it is that hosts work together
{
  const A = await browser(), B = await browser(), X = await browser(), K = "k".repeat(43), data = (linked) => ({ id: "a".repeat(26), name: "studio", linked });
  const G = (signers) => openGlobal({ dir: join(home, `g${Math.random()}`), macKey: new Uint8Array(32).fill(7), signers: () => signers });
  const of = (g, signers, left = [], ever = [A.key, B.key]) => linkedHosts(g.all(), { keys: trustedKeys(signers, g.all()), left: trustedKeys([...signers, ...left], g.all()), ever: everTheirs(ever, g.all()) }).has(K);
  const yes = await A.sign("host", K, data(true)), no = await B.sign("host", K, data(false), [yes]);
  const signers = [A.key, B.key], g = G(signers);
  g.add([await X.sign("host", K, data(true))]);
  ok(!of(g, signers), "said by a browser nobody here knows: not so");
  const { by: _b, sig: _s, ...rest } = yes, plain = { ...rest, by: { host: "hostA", name: "a" } };
  ok(g.add([plain, { ...yes, sig: "A".repeat(86) }, { ...yes, data: data(false) }, await A.sign("host", K, { ...data(true), relay: "wss://elsewhere" }), await A.sign("host", "k", data(true))]).took.length === 0 && !of(g, signers), "unsigned, signed wrong, changed, with an address, or of no key: refused");
  g.add([yes]);
  ok(of(g, signers), "signed by a paired one: so");
  ok(!of(g, [B.key]), "that one was removed here: its yes goes with it");
  ok(of(g, [B.key], [A.key]) && of(g, [], [A.key]), "that one only went, as at a sign-out: its yes stands, also with no browser left");
  // (what it signs from then on is nobody's: a browser that went isn't trusted, only what it had said)
  const g2 = G([B.key]); g2.add([await A.sign("browser", X.key, { mine: true }), await X.sign("host", K, data(true)), yes]);
  ok(!of(g2, [B.key], [A.key]), "…but none it says after");
  {
    let t = Date.now();
    const DAY = 86_400_000, S = new Sessions({ path: join(home, "sessions.json"), now: () => t }), pair = (b) => { S.hello(keyOf(b.dev), { code: S.newCode().code, kind: "browser" }); S.answerHere(keyOf(b.dev)); S.setSigner(keyOf(b.dev), b.key); };
    pair(A); t += 60 * DAY; pair(B); t += 60 * DAY;
    ok(S.signers().join() === B.key && S.signersLeft().join() === A.key, "a browser unused for 90 days is let go of, and known to have only gone");
    S.removeHere(keyOf(B.dev));
    const again = new Sessions({ path: join(home, "sessions.json"), now: () => t });
    ok(!again.signers().length && again.signersLeft().join() === A.key && again.signersEver().join() === [A.key, B.key].join(), "…one that's removed isn't; a restart knows it too, and every key there has been", again.signersEver());
  }
  {
    // (one that heard the no only once its browser was removed, or taken back by the one that had vouched for it)
    const g3 = G([A.key]); g3.add([yes, no]);
    ok(!of(g3, [A.key], [], [A.key, B.key]), "a no from a browser that isn't the person's here any more, but was: it holds");
    const g4 = G([A.key]), let1 = await A.sign("browser", X.key, { mine: true }); g4.add([yes, let1, await A.sign("browser", X.key, { mine: false }, [let1]), await X.sign("host", K, data(false), [yes])]);
    ok(!of(g4, [A.key], [], [A.key]), "…or from one another had vouched for, and doesn't any more");
    ok(of(g4, [A.key], [], [A.key]) === false && of(g3, [A.key], [], [A.key]), "…but not from one that never was");
    const g5 = G([A.key, B.key]), no5 = await B.sign("host", K, data(false)), yes5 = await A.sign("host", K, data(true), [], 1e9 - 1); g5.add([no5, yes5]);
    ok(!of(g5, [A.key, B.key]), "a yes and a no neither of which knew of the other: the no, whatever number the yes has");
    ok(g5.add([await A.sign("host", K, data(true), [yes5])]).took.length === 1 && !of(g5, [A.key, B.key]), "…nor does a yes after that one, by who hasn't seen the no");
    const Z = await browser(), g6 = G([A.key, Z.key]), z = [Z.key]; g6.add([yes, no5, await Z.sign("host", K, data(true), [no5, yes])]);
    ok(of(g6, [A.key, Z.key], [], [A.key, B.key]) && !of(g6, [A.key], [], [A.key, B.key, ...z]), "a yes after the no, by a browser that's removed then: it counts for nothing, and the no holds");
    // (what the page's next yes names: the no itself, though that browser's yes came after it)
    const { after } = afterOf("host", { key: A.key }, g6.of(K).map((k) => ({ ...k, person: k.rec.by.key === A.key })));
    g6.add([await A.sign("host", K, data(true), [...g6.all()].map((k) => k.rec).filter((x) => after.includes(idOf(x))))]);
    ok(after.includes(idOf(no5)) && of(g6, [A.key], [], [A.key, B.key, ...z]), "…till the person says yes once more: that counts", after);
  }
  {
    // (a copy with no room for one more)
    const g7 = openGlobal({ dir: join(home, "g-full"), macKey: new Uint8Array(32).fill(7), signers: () => [A.key], ever: () => [A.key, B.key], most: 3 }), note1 = (i) => g7.make("note", `fullaaaa-0000000${i}`, { kind: "fact", description: `d${i}`, body: "" }, { host: "here", name: "here" });
    g7.add([yes], "page"); note1(1); note1(2);
    const plain1 = note1(3), its = await A.sign("note", "wordaaaa-00000009", { kind: "fact", description: "Mine", body: "" }), took = (r) => g7.add([r], "page").took.length === 1;
    ok(!plain1 && !took(its) && of(g7, [A.key], [], [A.key, B.key]), "a copy that's full takes nothing more");
    ok(took(await A.sign("browser", X.key, { mine: false })) && took(no) && !of(g7, [A.key], [], [A.key, B.key]), "…but what the person says of a browser, and a no to a host, also by a browser that only was theirs");
    ok(!took(await X.sign("host", K, data(false))) && !took(await B.sign("host", "m".repeat(43), data(true))), "…and not a no by one that never was, nor a yes by one that was");
    ok(took(await A.sign("host", K, data(false), [yes])) && took(await A.sign("host", K, data(true), [yes, no])), "…and the person's own word on a host, either way");
    let n = 0; for (let i = 0; i < 120; i++) if (took(await B.sign("host", K, { ...data(false), name: `n${i}` }))) n++;
    ok(n === 99, "…of one that only was theirs so many", n);
  }
  g.add([no]);
  ok(!of(g, signers) && !of(g, [A.key]), "a later no: not so, also once the browser that said it is gone");
  g.add([await A.sign("host", K, data(true), [no])]);
  ok(of(g, [A.key]), "a yes after it: so again");
}

// ================= whole hosts
const TOKEN = "t".repeat(32), port = await freePort(), url = `ws://127.0.0.1:${port}`;
const openRelay = () => startRelay({ origin: url, port, admit: ({ token }) => (token === TOKEN ? { account: "me" } : null) });
let relay = openRelay();
const names = new Set(), register = VerbTable.prototype.register;
// (…and one of the test's own, which answers when it's told to)
const slow = [], takes = new Map();
// (…and the pipes that are dialed)
const pipes = []; globalThis.WebSocket = class extends WebSocket { constructor(at, ...o) { super(at, ...o); if (/\/v1\/connect\?/.test(at)) pipes.push(this); } };
VerbTable.prototype.register = function (v) {
  names.add(v.name);
  // (record what the selected peer asks for, even if its store would refuse it on receipt)
  register.call(this, v.name === "global.take" ? { ...v, handler: (p, c) => { takes.get(c.peer.id)?.push(...p.ids); return v.handler(p, c); } } : v);
  if (v.name === "peer.list") register.call(this, { name: "peer.slow", peers: ["host"], params: () => ({}), handler: () => new Promise((r) => { slow.push(r); }) });
};
const logs = [], conv = "a".repeat(16);
const start = (name, o = {}) => startHost({ dir: join(home, name), name, work: join(home, `${name}-w`), port: 0, origins: [], relay: { url, token: TOKEN }, direct: "on", site: "https://sagebrush.space/", given: { claude: null, codex: null }, log: (l) => logs.push(`${name}: ${l}`), peers: { awayMs: 4000, retryMs: 1000 }, ...o });
const keyOfHost = (H) => b64u(H.transport.keys.noise.raw), dataOf = (H, name, linked = true) => ({ id: H.transport.keys.id, name, linked });
const viaRelay = (H) => ({ url: `${url}/v1/connect?host=${H.transport.keys.id}`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, token: TOKEN });
/** The person's page for a moment: paired with a host, it gives it records, and is gone. */
async function page(H, who, records, paired = false) {
  const { client, reply } = await pairedClient({ yes: H, ...viaRelay(H), device: who.dev }, { kind: "browser", ...(paired ? {} : { code: H.pairingLink().code }) });
  if (!reply?.result) throw new Error(JSON.stringify(reply));
  await client.call("global.hello", { key: who.key });
  const r = await client.call("global.give", { records });
  const l = (await client.call("peer.list", {})).result;
  client.close(); await client.closed;
  return { ...r.result, l };
}
const connected = (H) => H.peers.list().hosts.filter((x) => x.connected).map((x) => x.name).sort().join();
const note = (H, description) => H.memory.write({ kind: "fact", description, body: "", scope: "global" }, { by: "agent", conversation: conv });
const has = (H, description) => [...H.global.all()].some((k) => k.rec.data.description === description);
const threads = (H) => [...H.global.all()].filter((k) => k.rec.kind === "post").map((k) => k.rec.data.title ?? k.rec.data.text);

let P = await browser();
let A = start("alpha"), B = start("beta");
ok(await until(() => A.transport.link.up && B.transport.link.up), "two hosts at the relay");
const intro = [await P.sign("host", keyOfHost(A), dataOf(A, "alpha")), await P.sign("host", keyOfHost(B), dataOf(B, "beta"))];
await page(A, P, [intro[0]]);
note(A, "before they met");
await sleep(300);
ok(!A.peers.list().hosts.length && !has(B, "before they met"), "one that's told only of itself: works with none");
await page(A, P, [intro[1]], true);
await sleep(1000);
ok(connected(A) === "", "told of the other, which knows nothing of it: not let in");
await page(B, P, intro);
ok(await until(() => connected(A) === "beta" && connected(B) === "alpha"), "both told: connected, each with the other, and no page is", [A.peers.list(), B.peers.list(), logs.slice(-8)]);
ok(await until(() => has(B, "before they met")), "what one had: the other has it");
{
  const t0 = Date.now();
  note(B, "warm the cache first");
  ok(await until(() => has(A, "warm the cache first")), `a note goes over as it's made (${Date.now() - t0} ms)`);
  const scopes = A.board.scopesFor([]), p = A.board.post({ title: "Who takes the build?", text: "It's red.", scope: "global" }, { conversation: conv }, scopes);
  ok(p.ok && (await until(() => threads(B).includes("Who takes the build?"))) && B.board.get(p.thread.id)?.posts[0].text === "It's red.", "a post, and it's in the other's board", p);
  const c = B.board.claim(p.thread.id, { conversation: "b".repeat(16) }, B.board.scopesFor([]));
  ok(await until(() => [...A.global.of(p.thread.id)].some((k) => k.rec.kind === "claim")), "a claim there: seen here", c);
  ok([...A.global.of(p.thread.id)].every((k) => !k.person) && has(A, "warm the cache first"), "…all of it agents' words");
}
// ---- away, and back
{
  B.stop();
  ok(await until(() => connected(A) === ""), "one stops: the other sees it");
  note(A, "written while it was away");
  await sleep(300);
  const t0 = Date.now();
  B = start("beta");
  ok(await until(() => connected(A) === "beta" && connected(B) === "alpha" && has(B, "written while it was away")), `it's back: both connected again, and it has what it missed (${Date.now() - t0} ms)`, [A.peers.list(), B.peers.list()]);
}
// ---- the relay goes, and comes back
{
  relay.stop();
  ok(await until(() => connected(A) === "" && connected(B) === ""), "the relay goes: they aren't connected");
  note(A, "written with no relay");
  relay = openRelay();
  ok(await until(() => connected(A) === "beta" && connected(B) === "alpha" && has(B, "written with no relay"), 15_000), "it's back: they are again, by themselves", [A.peers.list(), B.peers.list()]);
}
// ---- signed out of the only browser there was, for good, and both hosts start again
{
  const at = { ...viaRelay(A), device: P.dev };
  for (const H of [A, B]) { const { client } = await pairedClient({ yes: H, ...viaRelay(H), device: P.dev }, { kind: "browser" }); await client.call("device.leave", {}); ok((await client.closed).code === 4403, "a browser signs out: its connection ends"); }
  const l = A.transport.sessions.list(), back = await pairedClient(at, { kind: "browser" });
  ok(!l.devices.length && l.left.length === 1 && l.left[0].key === keyOf(P.dev) && back.reply.error?.code === -32003, "…it's in the host's list still, as signed out, and has no way in", l);
  A.stop(); B.stop();
  await until(() => relay.stats().hosts === 0);
  A = start("alpha"); B = start("beta");
  note(A, "with no browser at all");
  ok(await until(() => connected(A) === "beta" && connected(B) === "alpha" && has(B, "with no browser at all")), "both start again, with no browser left: connected, and a note goes over", [A.peers.list(), B.peers.list()]);
  // (…and taken from that list, by another browser: what it had said goes with it)
  const Q1 = await browser(), { client } = await pairedClient({ yes: A, ...viaRelay(A), device: Q1.dev }, { kind: "browser", code: A.pairingLink().code });
  const listed = (await client.call("device.list", {})).result.left;
  ok(listed.length === 1 && listed[0].left > 0 && connected(A) === "beta", "(another browser has it in the list, as signed out)", listed);
  const r = await client.call("device.remove", { key: listed[0].key });
  ok(r.result?.removed && await until(() => connected(A) === "" && connected(B) === "") && !A.peers.list().hosts.length && !A.transport.sessions.list().left.length, "removed there: the hosts it had said work together don't any more", [r, A.peers.list()]);
  client.close();
}
// ---- the person's next browser
const P0 = P;
{
  P = await browser();
  const l = [await P.sign("host", keyOfHost(A), dataOf(A, "alpha")), await P.sign("host", keyOfHost(B), dataOf(B, "beta"))];
  intro.push(...l);
  await page(A, P, l); await page(B, P, l);
  ok(await until(() => connected(A) === "beta" && connected(B) === "alpha"), "said anew by the person's next browser: they are again", [A.peers.list(), B.peers.list()]);
}
// ---- a third
let C = start("gamma");
{
  await until(() => C.transport.link.up);
  const its = await P.sign("host", keyOfHost(C), dataOf(C, "gamma"));
  await page(C, P, [...intro, its]);
  await page(A, P, [its], true);
  ok(await until(() => connected(C) === "alpha,beta" && connected(A) === "beta,gamma" && connected(B) === "alpha,gamma"), "a third, which the page told one of the two of: the other learns of it from that one", [A, B, C].map((H) => H.peers.list()));
  note(C, "from the third"); note(A, "from the first");
  ok(await until(() => [A, B].every((H) => has(H, "from the third")) && [B, C].every((H) => has(H, "from the first"))), "a note of any: all have it");
  await sleep(500);
  ok(new Set([A, B, C].map((H) => H.global.digest())).size === 1, "…and the three copies are the same");
}

// ---- their speeds, for the agents of each
{
  const one = { at: Date.now() - 1000, bytes: 1e9, ms: 1e5, limit: "line", usual: 10 << 20 };
  B.drive.speeds = () => ({ down: one });
  const t = (await A.tools.call("a".repeat(16), "computers", {})).text, of = (n) => t.split("\n- ").find((x) => x.startsWith(JSON.stringify(n))) ?? "";
  ok(/this one\n {4}folder saved to the cloud: none\n {4}saving to the cloud: not measured yet/.test(of("alpha")) && /connected\n.*not measured yet\n {4}bringing back from it: usually 10 MB/.test(of("beta")) && /connected\n.*not measured yet/.test(of("gamma")), "an agent hears of all three computers, and of the speed that one of them measured", t);
}

// ================= what one may ask
const asHost = (H, keys) => connectClient({ ...viaRelay(H), device: keys });
const hello = (c) => c.hello({ kind: "host" });
{
  const strange = newDevice(), { client } = await asHost(A, strange), r = await hello(client), end = await client.closed;
  ok(r.error?.code === -32003 && end.code === 4401 && r.error.data?.reason === "unknown" && !r.error.data.fingerprint, "a key nobody linked: refused at hello, with nothing about pairing", [r, end]);
  // (gamma's own keys, in hands that ask for more)
  const keys = C.transport.keys; C.stop();
  await until(() => connected(A) === "beta");
  const { client: c } = await asHost(A, keys.noise), h = await hello(c);
  ok(h.result?.host.id === A.transport.keys.id && h.result.calls === 600 && ["deployment", "loopback", "direct"].every((k) => !(k in h.result)) && names.has("link.offer"), "a linked one's: let in, and told of no other way in", h);
  const open = [], asked = [...names].filter((n) => n !== "hello");
  for (const n of asked) { const a = await c.call(n, {}); if (!(a.error?.code === -32003 && /isn't for a host/.test(a.error.message))) open.push(n); }
  const may = ["global.have", "global.hello", "global.take", "peer.agents", "peer.became", "peer.can", "peer.ended", "peer.message", "peer.speeds", "ping"];
  ok(asked.length > 60 && open.sort().join() === may.join(), `of ${asked.length} verbs it may call ${may.length}`, open);
  ok((await c.call("global.hello", { key: P.key })).error?.code === -32003, "…and may not say that a signing key is its");
  ok((await c.call("global.give", { records: [] })).error, "…nor give records");
  A.transport.notify("chat.event", { event: "secret" }); A.transport.notify("device.added", {}); note(A, "told of");
  await until(() => c.notes.length);
  await sleep(200);
  ok(c.notes.length > 0 && c.notes.every((n) => n.method === "global.new"), "it's told of new records, and nothing else", c.notes.map((n) => n.method));
  const second = (await asHost(A, keys.noise)).client; await hello(second);
  ok((await c.closed).code === 4409, "it connects again: the older connection ends");
  second.sendText(JSON.stringify({ jsonrpc: "2.0", id: 999, method: "global.take", params: { ids: ["x".repeat(600_000)] } }));
  ok((await second.closed).code === 4400, "a call larger than any of its: the connection ends");
  const flood = (await asHost(A, keys.noise)).client; await hello(flood);
  // (…and the person's own page is answered all the while)
  const Q2 = await browser(), { client: own } = await pairedClient({ yes: A, ...viaRelay(A), device: Q2.dev }, { kind: "browser", code: A.pairingLink().code });
  let slowest = 0, on = true; const asks = (async () => { while (on) { const t = performance.now(), r = await own.call("device.list", {}); slowest = Math.max(slowest, r.result ? performance.now() - t : Infinity); await sleep(5); } })();
  let n = 0; const over = flood.closed.then((x) => x);
  while (!flood.closeInfo && n < 1000) { n++; if (n % 50) void flood.call("ping", {}); else await flood.call("ping", {}); }
  ok((await over).code === 4430 && n < 500, `a flood of calls: cut after ${n}`);
  on = false; await asks; own.close();
  ok(slowest > 0 && slowest < 2000, `…and the person's page had its answers all the while (the slowest after ${Math.round(slowest)} ms)`);
  const more = (await asHost(A, keys.noise)).client; await hello(more);
  ok((await more.call("ping", {})).closed?.code === 4430, "…and connecting again is no new budget");
  const code = A.pairingLink().code, loop = (await asHost(A, keys.noise)).client, b = await loop.hello({ kind: "browser", code });
  ok(b.error?.data?.reason === "unknown" && A.transport.sessions.pairing().state === "open" && !A.transport.sessions.knows(b64u(keys.noise.raw)), "a host's key that says it's a browser, with a pairing code: refused, and the code isn't used", b);
  // (a browser's key that is said to be a host's: neither)
  const T = await browser(), t = await pairedClient({ yes: A, ...viaRelay(A), device: T.dev }, { kind: "browser", code });
  ok(t.reply.result, "(a browser is paired)");
  A.global.add([await P.sign("host", keyOf(T.dev), { id: "b".repeat(26), name: "twice", linked: true })], "page");
  ok((await t.client.closed).code === 4403, "a paired browser's key that is said to be a host's: its connection ends");
  for (const kind of ["browser", "host"]) { const x = (await asHost(A, T.dev)).client; ok((await x.hello({ kind })).error?.data?.reason === "unknown", `…and it's refused as a ${kind}`); }
  await sleep(300);
  ok(logs.some((x) => /alpha: \[hosts\] the key of twice is one of this computer's browsers' too/.test(x)), "…nor is it dialed");
  A.transport.sessions.removeHere(keyOf(T.dev));
}
// ---- a no while a call of that host's is under way
{
  const F = newDevice(), data = (linked) => ({ id: "f".repeat(26), name: "fifth", linked }), fifth = await P.sign("host", keyOf(F), data(true));
  A.global.add([fifth], "page");
  const { client } = await asHost(A, F); await hello(client);
  const was = client.call("peer.slow", {});
  await until(() => slow.length);
  A.global.add([await P.sign("host", keyOf(F), data(false), [fifth])], "page");
  slow.shift()({ secret: true });
  const got = await was;
  ok(got.closed?.code === 4403 && !A.peers.list().hosts.some((h) => h.name === "fifth"), "a no while a call of that host's is under way: no answer, and the connection ends", got);
}
// ---- what another host says is one short line in the log
{
  const said = [], bad = `it failed\nand more\r\u2028\u202e\x1b[2K${"no \n".repeat(1_250_000)}`;
  const C1 = openCarry({ digest: () => "", get: () => undefined, add: () => ({ refused: [] }), onChange: () => () => {} }, 60_000, (l) => said.push(l));
  let asked = 0; await C1.met({ id: "loud", call: async () => { asked++; return { error: { code: -32000, message: bad } }; } });
  for (let i = 0; i < 20; i++) { C1.news("loud"); await C1.settled(); }
  ok(asked === 21 && said.length === 1 && said[0].length < 230 && /^global: loud: it failed and more /.test(said[0]) && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(said[0]), "an error of 5 MB, on many lines, 21 times: one short line", [asked, said.length, said[0]?.length]);
  ok([undefined, null, 7, {}, { toString: 1 }].every((x) => theirLine(x) === "") && theirLine("a\nb") === "a b", "…and what isn't text is nothing");
  C1.stop();
  // (…nor a reason it closes with)
  await until(() => connected(A) === "beta" && connected(B) === "alpha");
  const n0 = logs.length, its = pipes.filter((w) => w.readyState === 1 && w.url.includes(B.transport.keys.id));
  for (const w of its) w.onclose({ code: 4000, reason: `done\nand more\u2028${"x".repeat(5000)}` });
  const closed = () => logs.slice(n0).filter((l) => /beta closed/.test(l));
  ok(await until(() => closed().length) && closed().every((l) => l.length < 280 && /\(4000 done and more /.test(l) && !/[\p{Cc}\p{Zl}]/u.test(l)), "why a connection closed: one short line too", closed());
  ok(await until(() => connected(A) === "beta" && connected(B) === "alpha"), "(connected again)");
}
// ---- what went from here to make room isn't asked for again
{
  const offer = start("offer"), by = { host: offer.transport.keys.id, name: "offer" };
  const went = offer.global.make("note", "offernot-00000001", { kind: "fact", description: "put away", body: "", archived: true }, by);
  const fresh = offer.global.make("note", "offernot-00000002", { kind: "fact", description: "new", body: "" }, by);
  // (make room in a one-record share before the host starts, then let the two whole hosts meet)
  const dir = join(home, "taker"), G = openGlobal({ dir: join(dir, "global"), macKey: loadKeys(dir).derive("global records"), signers: () => [], share: 1 });
  G.add([went.rec, { ...fresh.rec, of: "offernot-00000003" }], by.host);
  const taker = start("taker"), asked = [];
  takes.set(keyOfHost(taker), asked);
  await until(() => offer.transport.link.up && taker.transport.link.up);
  const both = [await P.sign("host", keyOfHost(offer), dataOf(offer, "offer")), await P.sign("host", keyOfHost(taker), dataOf(taker, "taker"))];
  await page(offer, P, both); await page(taker, P, both);
  const got = await until(() => taker.global.get(fresh.id));
  ok(got && taker.global.gone(went.id) && asked.length === 1 && asked[0] === fresh.id, "a host has one that went from here to make room, and a new one: only the new one is asked for", { asked, went: went.id, fresh: fresh.id });
  takes.delete(keyOfHost(taker));
  taker.stop(); offer.stop();
}
// ---- the relay's token goes over TLS, or to this machine
{
  let dialed = 0; const WS = globalThis.WebSocket; globalThis.WebSocket = class { constructor() { dialed++; } };
  const r = await dialHost({ relay: { url: "ws://relay.example.com", token: TOKEN }, keys: loadKeys(join(home, "alpha")), to: { id: "a".repeat(26), key: "A".repeat(43) }, onNote: () => {} });
  globalThis.WebSocket = WS;
  ok(/unencrypted/.test(r.failed?.reason) && !dialed, "to a relay with no TLS elsewhere: not dialed", r);
}
// ---- a host that calls keeps within what it may
{
  let t = 0, over = 0, longest = 0;
  const its = budget(300 * 0.9, 120 * 0.9), at = budget(300, 120), calls = [];
  for (let i = 0; i < 3000; i++) { t += i % 700 < 400 ? 5 : 900; const w = its.spend(t); longest = Math.max(longest, w); calls.push(t + w); }
  for (const c of calls) if (at.spend(c)) over++;
  // (…also where it learns at hello that the other takes more: from then on)
  { const mine = budget(300 * 0.9, 120 * 0.9), its = budget(300, 600), to = []; let u = 0; for (let i = 0; i < 400; i++) to.push(mine.spend(u)); const slow = to.at(-1); u += 1000; mine.pace(600 * 0.9, u);
    for (let i = 0; i < 1000; i++) to.push(u + mine.spend(u)); ok(slow > 60_000 && to.at(-1) - u < 190_000 && to.every((c) => !its.spend(c)), "a host that says it takes more is asked more from then on, and never too much", [slow, to.at(-1) - u]); }
  ok(!over && longest > 10_000, "however many calls a host has to make: they wait, and it's never cut", [over, longest]);
}
// ---- much at once: said in few messages, and all of it is there
{
  await until(() => connected(A) === "beta" && connected(B) === "alpha");
  const { client } = await pairedClient({ yes: A, url: `ws://127.0.0.1:${A.transport.loopbackPort}/sagebrush`, hostId: A.transport.keys.id, hostKey: A.transport.keys.noise.raw, device: newDevice() }, { kind: "browser", code: A.pairingLink().code });
  const n0 = B.global.count(), cuts = logs.filter((l) => /4430/.test(l)).length;
  for (let i = 0; i < 900; i++) { A.global.make("note", `muchmuch-${i.toString(16).padStart(8, "0")}`, { kind: "fact", description: `much ${i}`, body: "" }, { host: A.transport.keys.id, name: "alpha" }); if (i % 30 === 0) await sleep(5); }
  ok(await until(() => [...B.global.all()].filter((k) => /^much /.test(k.rec.data.description)).length === 900, 60_000) && logs.filter((l) => /4430/.test(l)).length === cuts, "900 new ones at once: the other has them all, over the same connection", B.global.count() - n0);
  const said = client.notes.filter((n) => n.method === "global.new").length;
  ok(said > 1 && said < 60, "…and they were said in a few messages", said);
  client.close();
}
// ---- what of a copy others may fill
{
  let t = Date.now(), n = 0;
  const HOUR = 3_600_000;
  const rec = (place, kind = "note", of, data) => { n++; const id = n.toString(16).padStart(8, "0"); return { v: 2, kind, of: of ?? `sharesaa-${id}`, after: [], n: 1, by: { host: place, name: place, conversation: "x" }, data: data ?? { kind: "fact", description: `d${n}`, body: "" } }; };
  {
    const S = openShares(); let held = 0;
    /** So many of a place's, given by a host at 4,000 a day. */
    const give = (from, place, many) => { let took = 0, last; for (let i = 0; i < many; i++) { t += (24 * HOUR) / HOST_DAY; const r = rec(typeof place === "function" ? place() : place), no = S.no(r, from, 300, t); if (no) last = no; else { S.hold({ id: `r${n}`, rec: r, person: false, from }, 300, t); took++; held++; } } return { took, last }; };
    const own = give("hostB", "hostB", HOST_SHARE + 500), forged = give("hostB", () => `made-up-${n % 50}`, HOST_SHARE);
    ok(own.took === HOST_SHARE && own.last?.full === "hostB" && forged.took === HOST_SHARE / 2, "one host gives for days: at most its share of a copy, and half of one of what it says is others'", [own, forged]);
    const through = give("hostG", "hostB", HOST_SHARE), its = give("hostG", "hostG", HOST_SHARE), third = give("hostC", "hostC", 1000);
    const S2 = openShares(), pass = (from, place, many) => { let took = 0; for (let i = 0; i < many; i++) { t += (24 * HOUR) / HOST_DAY; const r = rec(place); if (!S2.no(r, from, 300, t)) { S2.hold({ id: `r${n}`, rec: r, person: false, from }, 300, t); took++; } } return took; };
    const two = [pass("hostG", "hostB", HOST_SHARE), pass("hostH", "hostB", HOST_SHARE), pass("hostH", "hostC", HOST_SHARE)];
    ok(two.join() === [HOST_SHARE / 2, 0, HOST_SHARE / 2].join(), "one place's by way of two others: no more than by way of one, and a third's have their room", two);
    ok(through.took <= HOST_SHARE / 2 && its.took === HOST_SHARE && third.took === 1000 && held < COPY_MAX, "…and no more by way of another: that one's own share, and a third's, are there still", [through, its, third, held]);
  }
  const open = () => openGlobal({ dir: join(home, "shares"), macKey: new Uint8Array(32).fill(7), signers: () => [P.key], now: () => t, share: 200 });
  let G = open();
  const T = "t00000000d1", post = (i) => `p${(0xd100 + i).toString(16).padStart(10, "0")}`, answers = Array.from({ length: 100 }, (_, i) => rec("hostD", "post", T, { post: post(i), kind: "note", text: `x${i}` })), begun = rec("hostD", "post", T, { post: "p00000000d1", title: "x", kind: "note", text: "x" });
  const first = G.add([begun, ...answers, ...Array.from({ length: 120 }, () => rec("hostD"))], "hostD");
  t += 25 * HOUR;
  const no = G.add([rec("hostD")], "hostD"), mine = G.make("note", "minemine-00000001", { kind: "fact", description: "mine", body: "" }, { host: "here", name: "here" });
  ok(first.took.length === 200 && no.refused[0]?.later && G.count() === 201 && mine, "a share full of what still holds: none of it goes for something new, and what's made here has room", [no, G.count()]);
  G.make("done", T, {}, { host: "here", name: "here", conversation: "y" });
  t += 2 * 60_000;
  const yes = G.add([rec("hostD")], "hostD"), went = answers.filter((r) => !G.get(idOf(r)));
  ok(yes.took.length === 1 && went.length === 10 && G.get(idOf(begun)), "its thread has ended: some answers in it go, and what's new comes", [yes, went.length]);
  G = open();
  const back = G.add(went, "hostD");
  ok(!back.took.length && back.refused.length === 10 && back.refused.every((x) => /make room/.test(x.why)) && G.count() === 192 + 1, "what went isn't taken again, also after a restart", [back, G.count()]);
  // (two copies that get the same in another order, their clocks days apart)
  const T2 = "t00000000d2", of1 = (i) => `p${(0xd200 + i).toString(16).padStart(10, "0")}`, same = Array.from({ length: 60 }, (_, i) => ({ ...rec("hostE", "post", T2, { post: of1(i), ...(i ? {} : { title: "x" }), kind: "note", text: `y${i}` }), n: i + 1 }));
  const left = [same, [same[0], ...same.slice(1).reverse()]].map((l, i) => {
    let t1 = t + i * 9 * 24 * HOUR;
    const g = openGlobal({ dir: join(home, `order${i}`), macKey: new Uint8Array(32).fill(7), signers: () => [], now: () => (t1 += 1000), share: 60 });
    g.add(l, "hostE"); g.make("done", T2, {}, { host: "here", name: "here", conversation: "y" }); g.add([rec("hostE")], "hostE");
    return [same.map((r, k) => (g.get(idOf(r)) ? "" : k)).join(" ").trim(), Number(g.place(T2)?.[0].split(" ")[0]), g.get(idOf(same[59])) !== undefined];
  });
  ok(left[0].join() === left[1].join() && left[0].join() === "1 2 3,1,true", "the same goes in each copy, whenever and in whatever order it came there, and a thread stays where it stands", left);
}
// ---- a note put away, and a thread that has ended, go whole or stay
{
  const HOUR = 3_600_000, by = { host: "hostF", name: "F", conversation: "x" }, one = (kind, of, data, n, ...after) => ({ v: 2, kind, of, after: after.map(idOf), n, by, data }), hex = (i) => i.toString(16).padStart(8, "0");
  const note = (i, more = {}) => ({ kind: "fact", description: `w${i}`, body: "", ...more });
  const away = Array.from({ length: 50 }, (_, i) => { const a = one("note", `awayaway-${hex(i)}`, note(i), i + 1); return [a, one("note", a.of, note(i, { archived: true }), 500 + i, a)]; });
  const over = Array.from({ length: 50 }, (_, i) => { const of = `t00000e${hex(i).slice(-4)}`, a = one("post", of, { post: `p00000e${hex(i).slice(-4)}`, title: `o${i}`, kind: "note", text: "x" }, i + 1); return [a, one("done", of, {}, 500 + i, a)]; });
  const holds = Array.from({ length: 80 }, (_, i) => one("note", `holdhold-${hex(i)}`, note(i), 100 + i)), more = one("note", "moremore-00000001", note(0), 900);
  const got = [away, over].map((pairs, i) => {
    let t = Date.now();
    const open = () => openGlobal({ dir: join(home, `whole${i}`), macKey: new Uint8Array(32).fill(7), signers: () => [], now: () => t, share: 180 });
    const G = open(), first = G.add([...pairs.flat(), ...holds].sort((a, b) => (idOf(a) < idOf(b) ? -1 : 1)), "hostF").took.length;
    t += 25 * HOUR;
    const took = G.add([more], "hostF").took.length;
    return [first, took, ...[G, open()].map((g) => [[...notesOf(g.all()).values()].filter((n) => !n.archived).length, [...boardOf(g.all(), t).values()].filter((x) => !x.done).length, pairs.filter((p) => p.some((r) => g.get(idOf(r)))).length, pairs.filter((p) => p.filter((r) => g.get(idOf(r))).length === 1).length].join(" "))].join();
  });
  ok(got.join(" | ") === "180,1,81 0 45 0,81 0 45 0 | 180,1,81 0 45 0,81 0 45 0", "a full share, of notes put away or of threads that have ended: those that go, go whole; what's left says what it said, also after a restart", got);

  // (a host's memory has its own copy of each note)
  let t = Date.now();
  const start = () => { const dir = join(home, "wholemem"), macKey = new Uint8Array(32).fill(7), memory = openMemory({ dir: join(dir, "memory"), host: "here", macKey }), global = openGlobal({ dir: join(dir, "global"), macKey, signers: () => [], now: () => t, share: 40 }); bridgeMemory({ global, memory, me: () => ({ host: "hosthere", name: "here" }) }); return { memory, global, has: () => [global.count(), memory.all().length].join() }; };
  const put = away.slice(0, 20).map(([a], i) => { const o = { ...a, n: 2 * i + 1 }; return [o, one("note", a.of, note(i, { archived: true }), 2 * i + 2, o)]; }), S = start(); S.global.add(put.flat(), "hostF"); t += 25 * HOUR; S.global.add([more], "hostF");
  const was = S.has(), R = start();
  ok(was === "39,20" && R.has() === was && [...R.global.all()].every((k) => k.from === "hostF"), "…and from its memory too: started again, the host makes none of it anew as its own", [was, R.has()]);
  // (something is said here of one that went: the rest of it may come again)
  const of = put.map((p) => p[0].of).find((x) => !R.global.of(x).length), l = put.find((p) => p[0].of === of), no = R.global.add(l, "hostF").took.length;
  R.global.make("note", of, note(1), { host: "hosthere", name: "here" });
  ok(no === 0 && R.global.add(l, "hostF").took.length === 2, "what went isn't taken again, till something is said here of the same note", no);
  t += 25 * HOUR; R.global.add([{ ...more, of: "moremore-00000002" }], "hostF");
  const next = put.find((p) => p !== l && !R.global.of(p[0].of).length), last = one("note", next[0].of, note(2), 950, next[1]), then = [R.global.add(next, "hostF"), R.global.add([last], "hostF"), R.global.add(next, "hostF")].map((x) => x.took.length);
  ok(then[0] === 0 && then[1] === 1 && then[2] > 0, "…or that host says more of it itself", then);
  // (so what goes with its records is never a change that they don't have)
  {
    const by = { host: "hosthere", name: "here", conversation: "abcdefghabcdefgh" }, G = R.global, x = { ...one("note", "backback-00000001", note(1), 1), by }, y = { ...one("note", x.of, note(1, { archived: true }), 2, x), by }, at = join(home, "wholemem", "global", "records");
    t += 25 * HOUR; const n = G.add([x, y], "hostG").took.length; chmodSync(at, 0o500);
    const c = R.memory.change(x.of, { archived: false }, { by: "agent", conversation: by.conversation }); chmodSync(at, 0o700);
    ok(n === 2 && /^it stays as it was, here too: it couldn't be saved/.test(c.warn) && R.memory.get(x.of).archived, "an agent here changes a note as no record can be written: it's told so, and the note stays as the records have it", c.warn ?? c.why);
  }
  const old = one("note", "oldnotea-00000001", note(3), 1), inst = one("note", "newnotea-00000001", note(4, { replaces: old.of }), 2), put1 = one("note", inst.of, note(4, { replaces: old.of, archived: true }), 3, inst), kept = (l) => l.map((rec) => ({ id: idOf(rec), rec, person: false, since: 0, from: "hostF" }));
  ok(!spent(kept([old, inst, put1]), "hostF", t).length && !spent(kept([inst, put1]), "hostF", t).length, "a note put away that replaced another stays, or that one would count again");
}
// ---- what goes as something else of the same call comes stays gone; and all of it comes again on the same connection once it's wanted
for (const kind of ["note", "thread"]) {
  let t = Date.now(); const by = { host: "hostF", name: "F", conversation: "x" }, one = (kind, of, data, n, ...after) => ({ v: 2, kind, of, after: after.map(idOf), n, by, data }), fact = (i, more = {}) => ({ kind: "fact", description: `g${i}`, body: "", ...more });
  const open = () => openGlobal({ dir: join(home, `samecall${kind}`), macKey: new Uint8Array(32).fill(7), signers: () => [P.key], now: () => t, share: 40 });
  const of = kind === "note" ? "samecall-00000001" : "t00000f0001", first = kind === "note" ? one("note", of, fact(0), 1) : one("post", of, { post: "p00000f0001", title: "o", kind: "note", text: "x" }, 1), end = kind === "note" ? one("note", of, fact(0, { archived: true }), 90, first) : one("done", of, {}, 90, first);
  const rest = Array.from({ length: 39 }, (_, i) => one("note", `samerest-${(i + 1).toString(16).padStart(8, "0")}`, fact(i + 1), 2 + i));
  const G = open(); G.add([first, ...rest.slice(0, 38)], "hostF"); G.add([end, rest[38]], "hostF"); const H = open();
  ok(!H.of(of).length && H.gone(idOf(first)) && H.gone(idOf(end)) && !H.add([first], "hostF").took.length, `a ${kind} that's over goes for what comes with its end: it stays gone, after a restart too`, [H.of(of).length, H.gone(idOf(first))]);
  // (the person has it again)
  const word = kind === "note" ? await P.sign("note", of, fact(0), [end]) : await P.sign("done", of, { open: true }, [end]), all = new Map([first, end, ...rest].map((r) => [idOf(r), r])), Y = openCarry({ digest: H.digest, get: H.get, gone: H.gone, add: (l, from, ages) => H.addAll(l, from, ages), onChange: () => () => {} }, 60_000, () => {});
  await Y.met({ id: "hostF", call: async (m, p) => ({ result: m === "global.hello" ? { digest: "x" } : m === "global.have" ? { ids: [...all.keys()].sort(), more: false } : { records: p.ids.map((x) => all.get(x)).filter(Boolean), left: 0 } }) });
  const before = H.of(of).length; t += 25 * 3_600_000; all.set(idOf(word), word); Y.news("hostF", [idOf(word)]); await Y.settled(); await Y.settled();
  ok(!before && H.get(idOf(word)) && H.get(idOf(first)) && (kind === "note" || boardOf(H.all(), t).get(of)?.done === undefined), `…the person has it again: all of the ${kind} is here, on the same connection`, [before, H.of(of).length, boardOf(H.all(), t).get(of)]);
  Y.stop();
}
// ---- the host's clock is put back: what came stays as old, for what more may come and for how much it takes
{
  let t = Date.now(), n = 0;
  const HOUR = 3_600_000, MANY = Math.round(HOST_DAY_BYTES * 1.25 / 15_000), big = (k) => Array.from({ length: k }, () => ({ v: 2, kind: "note", of: `bigbigaa-${(++n).toString(16).padStart(8, "0")}`, after: [], n: 1, by: { host: "hostD", name: "D", conversation: "x" }, data: { kind: "fact", description: `b${n}`, body: "x".repeat(15_000) } }));
  const open = () => openGlobal({ dir: join(home, "putback"), macKey: new Uint8Array(32).fill(7), signers: () => [], now: () => t }), G = open();
  const day = G.add(big(MANY), "hostD").took.length, more = (g, from = "hostD") => { const x = g.add(big(1).map((r) => ({ ...r, by: { ...r.by, host: from } })), from); return x.took.length ? "took" : x.refused[0].why; };
  t += 20 * HOUR; G.rev(); t -= 10 * 24 * HOUR;
  const l = [more(G), more(open())];
  // (what comes after that has its file's time from the clock as it is now)
  const E = G.add(big(MANY).map((r) => ({ ...r, by: { ...r.by, host: "hostE" } })), "hostE").took;
  for (const id of E) utimesSync(join(home, "putback", "records", `${id}.json`), t / 1000, t / 1000);
  t += HOUR; const g1 = open(); l.push(more(G), more(g1), more(g1, "hostE")); t += 4 * HOUR; const g = open(), age = Math.round(g.age([...g.all()].find((k) => k.from === "hostD")) / HOUR); l.push(more(G), more(g));
  ok(day < MANY && day > MANY * 0.7 && E.length > MANY * 0.7 && age === 25 && l.slice(0, 5).every((x) => /in a day/.test(x)) && l.slice(5).join() === "took,took", "a clock put back by ten days, also over a restart: what a host gave that day counts for a day, not for ten more, nor for less", [day, E.length, age, l]);
}
// ---- a host that gives too much
{
  const said = (i) => ({ v: 2, kind: "note", of: `floodaaa-${i.toString(16).padStart(8, "0")}`, after: [], n: 1, by: { host: "evil", name: "evil", conversation: "x" }, data: { kind: "fact", description: `f${i}`, body: "" } });
  const all = new Map(Array.from({ length: HOST_HOUR + 400 }, (_, i) => said(i)).map((r) => [idOf(r), r])), ids = [...all.keys()].sort();
  const G = openGlobal({ dir: join(home, "flooded"), macKey: new Uint8Array(32).fill(7), signers: () => [P.key] });
  let asked = 0, words;
  const call = async (m, p) => { asked++; return { result: m === "global.hello" ? { digest: "x", words } : m === "global.have" ? { ids: ids.filter((x) => x > (p.after ?? "")), more: false } : { records: p.ids.map((x) => all.get(x)).filter(Boolean), left: 0 } }; };
  const Y = openCarry({ digest: G.digest, get: G.get, add: (l, from, ages) => G.addAll(l, from, ages), onChange: () => () => {} }, 60_000, () => {});
  await Y.met({ id: "evil", call });
  ok(G.count() === HOST_HOUR && asked <= HOST_HOUR / 200 + 7, `a host with ${all.size} records of its own making: ${HOST_HOUR} in an hour, and it's asked no more`, [G.count(), asked]);
  const word = await P.sign("note", "wordaaaa-00000001", { kind: "decision", description: "Mine", body: "", confirmed: true });
  all.set(idOf(word), word); Y.news("evil", [idOf(word)]); await Y.settled();
  ok(G.get(idOf(word))?.person, "…the person's word comes through all the same");
  const made = asked; for (let i = 0; i < 300; i++) Y.news("evil", Array.from({ length: 200 }, (_, k) => (i * 200 + k).toString(16).padStart(40, "0"))); await Y.settled(); await Y.settled();
  ok(asked - made <= 400, "news of records it doesn't have: asked for once each", asked - made);
  // (a no among all those: it's there with the first thing that's asked)
  let no; for (let i = 0; !no || idOf(no) < "f"; i++) no = await P.sign("host", "h".repeat(43), { id: "h".repeat(26), name: `h${i}`, linked: false });
  all.set(idOf(no), no); ids.push(idOf(no)); ids.sort(); words = [idOf(no)];
  const G2 = openGlobal({ dir: join(home, "flooded2"), macKey: new Uint8Array(32).fill(7), signers: () => [P.key] }), Y2 = openCarry({ digest: G2.digest, get: G2.get, add: (l, from, ages) => G2.addAll(l, from, ages), onChange: () => () => {} }, 60_000, () => {});
  ok((await Y2.met({ id: "evil", call })) && G2.count() === HOST_HOUR + 1 && G2.get(idOf(no)), "…and what the person says of hosts comes before all of that", G2.count());
  Y2.stop();
  Y.stop();
}

// ---- a host that was away long has much to catch up on: what the person says meanwhile comes before the rest of it
{
  const old = (i) => ({ v: 2, kind: "note", of: `behindaa-${i.toString(16).padStart(8, "0")}`, after: [], n: 1, by: { host: "hostG", name: "G", conversation: "x" }, data: { kind: "fact", description: `o${i}`, body: "" } });
  const all = new Map(Array.from({ length: 900 }, (_, i) => old(i)).map((r) => [idOf(r), r])), ids = [...all.keys()].sort(), word = await P.sign("host", "b".repeat(43), { id: "b".repeat(26), name: "back", linked: true });
  const G = openGlobal({ dir: join(home, "behind"), macKey: new Uint8Array(32).fill(7), signers: () => [P.key] }), takes = [];
  const Y = openCarry({ digest: G.digest, get: G.get, gone: G.gone, add: (l, from, ages) => G.addAll(l, from, ages), onChange: () => () => {} }, 60_000, () => {});
  const met = Y.met({ id: "hostG", call: async (m, p) => {
    if (m === "global.take") { takes.push(p.ids); if (takes.length === 2) { all.set(idOf(word), word); Y.news("hostG", [idOf(word)]); } }
    return { result: m === "global.hello" ? { digest: "x" } : m === "global.have" ? { ids, more: false } : { records: p.ids.map((x) => all.get(x)).filter(Boolean), left: 0 } };
  } });
  await met; await Y.settled();
  ok(takes[2]?.[0] === idOf(word) && takes.length === 5 && G.count() === 901, "behind by 900: the person's word of that moment is asked for next, once, and then the rest", [takes.map((l) => [l.length, l.indexOf(idOf(word))]), G.count()]);
  Y.stop();
}
// ---- a limit keeps out some of what a host has: the rest comes all the same
for (const last of [false, true]) {
  const at = (i, place) => ({ v: 2, kind: "note", of: `mixedaaa-${i.toString(16).padStart(8, "0")}`, after: [], n: 1, by: { host: place, name: place, conversation: "x" }, data: { kind: "fact", description: `m${i}`, body: "" } });
  const others = Array.from({ length: 2000 }, (_, i) => at(i, "hostO")), own = Array.from({ length: 60 }, (_, i) => at(5000 + i, "hostG")), all = new Map([...others, ...own].map((r) => [idOf(r), r])), ids = last ? [...all.keys()] : [...all.keys()].sort();
  let asked = 0;
  const G = openGlobal({ dir: join(home, `mixed${last}`), macKey: new Uint8Array(32).fill(7), signers: () => [], share: 200 }), Y = openCarry({ digest: G.digest, get: G.get, gone: G.gone, add: (l, from, ages) => G.addAll(l, from, ages), onChange: () => () => {} }, last ? 100 : 60_000, () => {});
  const has = (l) => l.filter((r) => G.get(idOf(r))).length;
  await Y.met({ id: "hostG", call: async (m, p) => { if (m === "global.take") asked++; return { result: m === "global.hello" ? { digest: "x" } : m === "global.have" ? { ids, more: false } : { records: p.ids.map((x) => all.get(x)), left: 0 } }; } });
  const once = [has(own), has(others), asked <= 12];
  if (last) { await until(() => has(own) === 60, 5000); ok(once[0] === 0 && has(own) === 60 && has(others) === 100, "…also where that comes after a thousand that can't: with the next tries", [once, has(own), has(others)]); }
  else ok(once.join() === "60,100,true", "a host brings more of another's than it may: all it wrote itself is taken, in one go", [once, asked]);
  Y.stop();
}
{
  const F = openGlobal({ dir: join(home, "fullup"), macKey: new Uint8Array(32).fill(7), signers: () => [], most: 1 }), one = (i) => ({ v: 2, kind: "note", of: `fullupaa-0000000${i}`, after: [], n: 1, by: { host: "hostG", name: "G", conversation: "x" }, data: { kind: "fact", description: `u${i}`, body: "" } });
  const r = F.add([one(1), one(2)], "hostG");
  ok(r.took.length === 1 && r.refused[0]?.later, "a copy that is full says that it has no room now, not never", r);
}

// ================= a removal
{
  ok(await until(() => connected(A) === "beta" && connected(B) === "alpha"), "(the two are connected)");
  const no = await P.sign("host", keyOfHost(B), dataOf(B, "beta", false), intro);
  const t0 = Date.now(), r = await page(A, P, [no], true);
  ok(r.took?.length === 1 && r.l.on && r.l.hosts.every((x) => x.name !== "beta"), "the person says to one of them that the other goes", r);
  ok(await until(() => connected(A) === "" && connected(B) === "", 3000), `both connections end (${Date.now() - t0} ms)`, [A.peers.list(), B.peers.list()]);
  ok(await until(() => !A.transport.connections() && !B.transport.connections()), "…at both ends: the one each had dialed, and the one it had taken", [A.transport.connections(), B.transport.connections()]);
  note(A, "after the removal"); note(B, "from the removed one");
  const keys = B.transport.keys, { client } = await asHost(A, keys.noise), h = await hello(client);
  ok(h.error?.code === -32003 && (await client.closed).code === 4401, "it's refused when it asks again");
  await sleep(1500);
  ok(!has(B, "after the removal") && !has(A, "from the removed one"), "and nothing goes over any more");
  // (gamma was away: it hears of it from alpha, as they connect)
  C = start("gamma");
  ok(await until(() => connected(C).includes("alpha") && !connected(C).includes("beta") && C.global.get(idOf(no))), "one that was away meanwhile hears of it from the other", C.peers.list());
  ok(await until(() => connected(C) === "alpha" && connected(B) === ""), "…and lets it in no more", [C.peers.list(), B.peers.list()]);
  const again = await P.sign("host", keyOfHost(B), dataOf(B, "beta"), [no]);
  await page(A, P, [again], true); await page(B, P, [again], true);
  ok(await until(() => connected(A) === "beta,gamma" && connected(B) === "alpha,gamma"), "the person has it back: connected again", [A.peers.list(), B.peers.list()]);
  ok(await until(() => has(B, "after the removal") && has(A, "from the removed one")), "…with what they missed");
}
// ---- a host's key that turns out to be one of the person's browsers' (which it stays: a removed one's isn't let in either)
{
  const key = keyOfHost(B), S = A.transport.sessions, was = connected(A);
  // (gamma reconnecting would look the same in the list, but would lose a call already under way)
  const pending = A.peers.call(C.transport.keys.id, "peer.slow", {}), answer = await until(() => slow.shift());
  S.hello(key, { code: S.newCode().code, kind: "browser" });
  A.peers.look();
  const ended = await until(() => connected(A) === "gamma", 2000);
  answer?.({ stayed: true });
  const got = await pending;
  ok(was === "beta,gamma" && S.knows(key) && ended && got.result?.stayed, "a connected host's key is one of this host's browsers' too: that connection ends, and no other", [was, A.peers.list(), got]);
}
// ---- the browser that said it is removed from every host: its yes goes with it
{
  for (const H of [A, B, C]) H.transport.sessions.removeHere(keyOf(P.dev));
  ok(await until(() => [A, B, C].every((H) => connected(H) === "" && !H.peers.list().hosts.length)), "the browser that said it is removed from the hosts: none works with another", [A, B, C].map((H) => H.peers.list()));
}
// ---- another account's token, or none
{
  const d = await dialHost({ relay: { url, token: "x".repeat(32) }, keys: loadKeys(join(home, "alpha")), to: { id: B.transport.keys.id, key: keyOfHost(B) }, onNote: () => {} });
  ok(d.failed?.code === 4403, "with a token the relay doesn't know: no way to the other", d);
}
for (const H of [A, B, C]) H.stop();
relay.stop();
done();
