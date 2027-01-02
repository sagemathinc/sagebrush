// Two whole hosts lose their lines to the relay at the same moment, and the relay's closes get lost in the outage
// (host/src/link/relaylink.ts LINES): both notice by themselves and come back, and what one agent wrote to another meanwhile,
// before they noticed and after, is there once each, in order, and began no turn. And a third computer that slept all the while
// (a program of its own, stopped): it's back once it wakes. And two hosts that start together and dial each
// other a moment too early: they're connected all the same, and the message that waited is there. So are two
// of which one calls the other before it's at the relay itself.
// What's waited for is what happens, not a time: a busy computer stops all of these programs for seconds.
//   bun host/test/test-line-lost.mjs
// ci: checks.1 order=63 runner=bun
import "../../web/own-home.mjs";
import { webcrypto } from "node:crypto";
import { chmodSync } from "node:fs";
import { connect, createServer } from "node:net";
import { join } from "node:path";
import { textOf } from "../src/global/records.ts";
import { idOf } from "../src/global/store.ts";
import { loadKeys } from "../src/link/keys.ts";
import { LINES, relayLink } from "../src/link/relaylink.ts";
import { startHost } from "../src/main.ts";
import { openAdmission } from "../src/relay/admission.ts";
import { startRelay } from "../src/relay/relay.ts";
import { b64u } from "../src/relay/wire.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, freePort, tempHome, until } from "./kit.mjs";

// (the computer that sleeps: this file run again, with the relay, its token and a folder)
if (process.argv[2] === "sleeper") {
  LINES.everyMs = 1000;
  relayLink({ relay: process.argv[3], token: process.argv[4], keys: loadKeys(process.argv[5]), log: (l) => console.log(l), accept: () => ({ message() {}, closed() {} }) });
  await new Promise(() => {});
}
const { ok, done } = check("line-lost");
const home = tempHome(), STUBS = new URL("./stubs/", import.meta.url).pathname, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
chmodSync(join(STUBS, "claude"), 0o755);
// (the two hosts' looks at their lines are made here, so that a busy computer never takes a good line for a dead one)
LINES.everyMs = 10_007; LINES.readMs = 50;
const looks = new Map(), { setInterval: every, clearInterval: never } = globalThis;
globalThis.setInterval = (f, ms, ...more) => { if (ms !== LINES.everyMs) return every(f, ms, ...more); const t = { unref() {} }; looks.set(t, f); return t; };
globalThis.clearInterval = (t) => { if (!looks.delete(t)) never(t); };
/** As many as it takes to give a line up that nothing comes on. */
const four = () => { for (let i = 0; i < 4; i++) for (const f of [...looks.values()]) f(); };

// ---- the relay, and the way to it: silent, nothing goes through, and a close that comes meanwhile is heard by nobody
const port = await freePort(), url = `ws://127.0.0.1:${port}`, TOKEN = "t".repeat(32), relay = startRelay({ origin: url, port: 0, admit: openAdmission, limits: { socketIdleS: 8 } });
let silent = false, /** (the last part: registrations wait in later, and refusals to who asked for a host, until they're let go) */ early = null, /** (the very last: one host's registration waits; how often it was asked for, and how many of those are over) */ late = null;
const refusals = [];
createServer((c) => {
  const dead = silent, to = dead ? null : connect(relay.port, "127.0.0.1");
  c.on("error", () => {}); if (!to) return;
  let lost = false, asks = false, kept = false;
  const way = (b, d) => () => { if (!lost) d ? b.write(d) : b.destroy(); };
  let its = false;
  const go = (a, b, d) => {
    lost ||= silent; const f = way(b, d);
    if (late) {
      const s = a === c ? String(d ?? "") : "", of = (what) => s.startsWith(`GET /v1/${what}?host=${late.id} `);
      if (of("connect")) { its = true; late.asked++; }
      if (its && !d) { its = false; late.over++; }
      if (of("host")) kept = true;
      if (kept && a === c && late.later) return void late.later.push(f);
    }
    if (a === c) { const s = String(d ?? ""); asks ||= s.startsWith("GET /v1/connect"); if (early?.later && s.startsWith("GET /v1/host")) kept = true; if (kept && early?.later) return void early.later.push(f); }
    // (0x88: a close, here with its 4404)
    else if (early && asks && (!d || d[0] === 0x88)) { if (d) early.no++; return void refusals.push(f); }
    f();
  };
  for (const [a, b] of [[c, to], [to, c]]) { a.on("error", () => {}); a.on("data", (d) => go(a, b, d)); a.on("close", () => go(a, b)); }
}).listen(port, "127.0.0.1");

/** called as that host gives its line up */
const gaveUp = {}, notices = (dir) => new Promise((done) => { gaveUp[dir] = done; });
setTimeout(() => { console.log("FAIL it finished within two minutes"); process.exit(1); }, 120_000).unref();
const start = (dir, name) => startHost({ dir: join(home, dir), name, work: join(home, `${dir}-w`), port: 0, origins: [], relay: { url, token: TOKEN }, site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: null }, log: (l) => { if (l.startsWith("nothing comes from the relay")) gaveUp[dir]?.(); } });
const A = start("a", "Studio"), B = start("b", "Big server"), up = (H) => H.transport.link.up, on = (H) => H.peers.list().hosts.filter((x) => x.connected).length;
ok(await until(() => up(A) && up(B), 15_000), "two hosts at the relay");
const Z = Bun.spawn([process.execPath, "--no-install", import.meta.path, "sleeper", url, TOKEN, join(home, "z")], { stdout: "pipe", stderr: "inherit" }); let slept = "";
void (async () => { for await (const b of Z.stdout) slept += Buffer.from(b); })();
ok(await until(() => slept.includes("connected to the relay") && relay.stats().hosts === 3, 10_000), "a third computer is there too", slept);
const k = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]), key = Buffer.from(await webcrypto.subtle.exportKey("raw", k.publicKey)).toString("base64url"), dev = newDevice();
const word = async (H, name) => { const r = { v: 2, kind: "host", of: b64u(H.transport.keys.noise.raw), after: [], n: 1, by: { key }, data: { id: H.transport.keys.id, name, linked: true } }; return { ...r, sig: Buffer.from(await webcrypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, k.privateKey, Buffer.from(textOf(r)))).toString("base64url") }; };
const intro = [await word(A, "Studio"), await word(B, "Big server")], chats = [], senders = [];
for (const H of [A, B]) {
  const { client } = await pairedClient({ url: `${url}/v1/connect?host=${H.transport.keys.id}`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, token: TOKEN, device: dev }, { kind: "browser", code: H.pairingLink().code });
  await client.call("global.hello", { key }); await client.call("global.give", { records: intro });
  for (const n of H === A ? [0, 1] : [0]) chats.push((await client.call("chat.create", { agent: "claude", title: `t${n}` })).result.conversation.id);
  await client.call("device.leave", {}); await client.closed;
}
const [one, two, there] = chats;
for (const [H, c, handle] of [[A, one, "first"], [A, two, "second"], [B, there, "reader"]]) if (!H.messages.setAgent(c, { handle, tags: ["tide"] }).ok) throw new Error(handle);
ok(await until(() => on(A) === 1 && on(B) === 1, 15_000), "they're connected with each other");
const send = async (c, text, H = A) => (await H.tools.call(c, "send_message", { to: "reader@big-server", text, priority: "low" })).text;
const texts = (H, c, method) => H.chats.get(c).after(0, 1e6).filter((e) => e.method === method);
ok(/^Delivered/.test(await send(one, "before")), "a message arrives");

// ---- the outage: longer than the relay waits
const noticed = Promise.all([notices("a"), notices("b")]), said = [], write = (n) => { while (said.length < n) said.push(send(said.length % 2 ? two : one, `during ${said.length}`)); };
Z.kill("SIGSTOP"); silent = true;
write(10); four(); await noticed; await until(() => !up(A) && !up(B));
ok(!up(A) && !up(B), "both hosts notice by themselves that their lines are dead");
write(50);
ok(await until(() => relay.stats().hosts === 0, 20_000), "the relay has given all three up", relay.stats());
// (what they began meanwhile never opens, and is given up too)
await until(() => looks.size === 2, 15_000); silent = false; const back = Date.now(); Z.kill("SIGCONT"); four();
ok(await until(() => up(A) && up(B), 20_000), "the net is back: both are at the relay again", [Date.now() - back]);
ok(await until(() => relay.stats().hosts === 3, 20_000), "…and so is the one that slept through it all, once it's awake", [slept, relay.stats()]);
const held = await Promise.all(said);
const came = () => texts(B, there, "chat.message").map((e) => /during (\d+)/.exec(e.params.text)?.[1]).filter(Boolean).map(Number);
ok(await until(() => came().length >= 50, 30_000), "all 50 that were written in the outage are there", [came().length, held[0]]);
await sleep(1500);
const l = came();
ok(l.length === 50 && new Set(l).size === 50 && [0, 1].every((m) => { const of = l.filter((i) => i % 2 === m); return of.every((x, i) => !i || x > of[i - 1]); }), "…once each, and each agent's in the order it wrote them", l);
ok([[A, one], [A, two], [B, there]].every(([H, c]) => !texts(H, c, "chat.event").length && !H.chats.isRunning(c)), "…and no agent was woken by any of it");

// ---- two hosts dial each other just before either is at the relay, and hear that the other isn't there only once both are: each dials
// again at once (what it's told puts it off for five minutes)
A.stop(); B.stop(); await until(() => relay.stats().hosts === 1, 5000);
early = { no: 0, later: [] };
const A2 = start("a", "Studio"), B2 = start("b", "Big server"), waits = await send(one, "over the start", A2), there2 = () => texts(B2, there, "chat.message").filter((e) => e.params.text.includes("over the start")).length;
ok(await until(() => early.no >= 2, 15_000) && !up(A2) && !up(B2) && /^Held/.test(waits), "two hosts start, a message waiting, and each is refused: the other isn't at the relay yet", [early.no, waits]);
const { later } = early; early = { ...early, later: null }; for (const f of later) f();
ok(await until(() => up(A2) && up(B2), 15_000), "…then both are there");
early = null; for (const f of refusals.splice(0)) f();
ok(await until(() => on(A2) === 1 && on(B2) === 1, 15_000), "…and only now each hears that the other wasn't: they're connected all the same", [on(A2), on(B2)]);
ok(await until(() => there2() > 0, 15_000) && there2() === 1, "…and the message is there, once", there2());

// ---- one calls the other before it's at the relay itself: the other calls back too early, and isn't told when it could
A2.stop(); B2.stop(); await until(() => relay.stats().hosts === 1, 5000);
late = { id: B2.transport.keys.id, asked: 0, over: 0, later: [] };
const A3 = start("a", "Studio"), held3 = await send(one, "before its time", A3); await until(() => up(A3) && late.over, 15_000);
// (till it has settled down to wait for the other: nothing under way, and no new try by what it does as it starts)
for (let n = -1; n !== late.asked || late.over < late.asked; ) { n = late.asked; await sleep(1700); }
const tries = late.over, B3 = start("b", "Big server"), there3 = () => texts(B3, there, "chat.message").filter((e) => e.params.text.includes("before its time")).length;
ok(await until(() => on(B3) === 1 && late.over > tries, 15_000) && !up(B3) && !on(A3) && /^Held/.test(held3), "a host calls another, which calls back and hears that it isn't at the relay yet", [on(A3), on(B3), up(B3), late.asked, late.over, held3]);
{ const { later } = late; late.later = null; for (const f of later) f(); }
ok(await until(() => up(B3), 15_000) && await until(() => on(A3) === 1, 15_000), "…then it is, and the other is connected to it soon", [up(B3), on(A3)]);
ok(await until(() => there3() > 0, 15_000) && there3() === 1, "…and the message is there, once", there3());
console.log(`(back after ${((Date.now() - back) / 1000).toFixed(1)} s in all)`);
Z.kill("SIGKILL");
A3.stop(); B3.stop(); relay.stop?.();
done();
