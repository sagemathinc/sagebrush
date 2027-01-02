// Removing a paired browser (sessions.ts, kernels/kernels.ts, release/browsers.ts), on the assembled host over the real
// transport, with stand-ins for the sagebrush program and Claude Code: its connections end and it's refused; the
// notebooks it started that nobody else uses end with what they started; another browser's go on, and so does an
// agent's work; the others are told. The same from the host itself, `sagebrush-host browsers`, with no browser left.
//   bun host/test/test-browsers.mjs
// ci: checks.1 order=92 runner=bun
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { openKernels } from "../src/kernels/kernels.ts";
import { Place } from "../src/files/place.ts";
import { channelText } from "../src/link/vouch.ts";
import { startHost } from "../src/main.ts";
import { adminCall, checkChain } from "../src/release/ask.ts";
import { ERR } from "../src/protocol.ts";
import { b64u, signer } from "../src/relay/wire.ts";
import { browsersCli, heardText, listText, meant } from "../src/release/browsers.ts";
import { browserCode } from "../../web/workspace/hostlink/device-code.ts";
import { keyOf, newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("browsers");
const root = tempHome("sbbrow-"), home = join(root, "home"), dir = join(home, ".sagebrush-host"), nb = join(home, "work", "a.ipynb");
mkdirSync(join(home, "work"), { recursive: true });
const STUBS = new URL("./stubs/", import.meta.url).pathname, stub = [process.execPath, join(STUBS, "sagebrush")];
process.env.STUB_LOG = join(root, "stub.log");
const alive = (pid) => { try { return !/^\d+ \(.*\) Z/.test(readFileSync(`/proc/${pid}/stat`, "utf8")); } catch { if (process.platform === "linux") return false; try { process.kill(pid, 0); return true; } catch { return false; } } };
const H = startHost({ dir, name: "Box", work: join(home, "work"), home, port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, kernels: { command: () => stub }, release: { version: "0.1.0-dev", keys: { active: "", recovery: "" }, channel: "dev", service: false }, log: () => {} });
const at = { url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw };
const pair = async (name, device = newDevice()) => { const c = (await pairedClient({ yes: H, ...at, device }, { kind: "browser", name, code: H.pairingLink().code })).client; return { c, device }; };
const again = (device) => pairedClient({ ...at, device }, { kind: "browser" });
const msgs = (c, id) => c.notes.filter((m) => m.method === "kernel.msg" && m.params.id === id).map((m) => m.params);
const run = async (c, id, n, code) => { await c.call("kernel.send", { id, m: { id: n, code } }); await until(() => msgs(c, id).some((x) => x.m?.id === n && x.m.done), 8000); return msgs(c, id).filter((x) => x.m?.id === n && x.m.text !== undefined).map((x) => x.m.text).join(""); };
const within = (p, ms = 3000) => Promise.race([p, new Promise((r) => setTimeout(() => r("still open"), ms))]);
const list = async (c) => (await c.call("device.list", {})).result;

// ---- by another browser
{
  const A = await pair("Chrome on Linux"), L = await pair("Firefox on a laptop"), L2 = (await again(L.device)).client;
  for (const [c, id] of [[L.c, "l1"], [L.c, "l2"], [A.c, "a1"]]) await c.call("kernel.start", { id, path: nb });
  const pids = [];
  for (const [c, id] of [[L.c, "l1"], [L.c, "l2"], [A.c, "a1"]]) pids.push(JSON.parse(await run(c, id, 1, "where")).pid);
  const child = Number(await run(L.c, "l1", 2, "child"));
  // (one that no page is with now, waiting for its browser)
  const chat = (await L.c.call("chat.create", { agent: "claude", title: "from the laptop" })).result.conversation.id;
  await L.c.call("chat.send", { conversation: chat, id: "m1", text: "slow and steady" });
  await until(() => H.chats.busy() === 1, 5000);
  const was = await list(A.c), its = was.devices.find((x) => x.name === "Firefox on a laptop");
  ok(was.ends === true && its && !its.current && was.devices.find((x) => x.current)?.name === "Chrome on Linux", "device.list: the browsers by name, the one that asks marked, and that removing one ends what it runs", was);
  ok([...pids, child].every(alive) && H.kernels.count() === 3, "(three notebooks run, one with a process it started)", H.kernels.count());
  const r = await A.c.call("device.remove", { key: its.key });
  ok(r.result?.removed === true && H.kernels.count() === 1 && !!(await until(() => ![pids[0], pids[1], child].some(alive), 3000)), "a browser removed: the notebooks it started end, with what they started", { r, n: H.kernels.count(), left: [pids[0], pids[1], child].map(alive) });
  ok([await within(L.c.closed), await within(L2.closed)].every((x) => x.code === 4403), "…each of its connections too");
  ok(alive(pids[2]) && (await run(A.c, "a1", 3, "echo on")) === "on", "…and another browser's notebook goes on");
  ok(!!(await until(() => A.c.notes.some((n) => n.method === "device.removed" && n.params.fingerprint === its.fingerprint), 3000)), "…the others are told which", A.c.notes.map((n) => n.method));
  ok((await until(() => A.c.notes.some((n) => n.method === "chat.event" && n.params.event.params.event?.type === "turn_finished" && n.params.event.params.event.outcome === "completed"), 15_000)) && H.chats.busy() === 0, "…an agent it had set to work finishes");
  ok((await again(L.device)).reply?.error?.data?.reason === "removed", "…and it isn't let in again");
  await A.c.call("kernel.stop", { id: "a1" });
  A.c.close();
}
// ---- one that signed out, and in again with a new key: what it began before is still its own
{
  const A = await pair("Chrome on Linux"), me = signer(randomBytes(32)), of = { site: "https://sagebrush.space", account: "a".repeat(26), generation: "g".repeat(43) };
  const come = async (code) => { const device = newDevice(), c = await pairedClient({ yes: H, ...at, device }, { kind: "browser", name: "a tablet", ...(code ? { code } : {}), identity: { of, key: b64u(me.pub), sig: me.sign(channelText(of, { id: at.hostId, key: b64u(at.hostKey) }, keyOf(device), b64u(me.pub), "browser")) } }); if (c.reply.error) throw new Error(c.reply.error.message); return { c: c.client, key: keyOf(device) }; };
  const pids = [], begin = async (c, id) => { await c.call("kernel.start", { id, path: nb }); pids.push(JSON.parse(await run(c, id, 1, "where")).pid); };
  const T1 = await come(H.pairingLink().code); await begin(T1.c, "t1");
  await T1.c.call("device.leave", {}); await within(T1.c.closed);
  const T2 = await come(); await begin(T2.c, "t2");
  const T3 = await come(); await begin(T3.c, "t3"); await begin(A.c, "a2");
  ok(pids.every(alive) && H.kernels.count() === 4, "a browser signs out, and in again: the notebooks it began go on", { n: H.kernels.count(), pids: pids.map(alive) });
  const r = await A.c.call("device.remove", { key: T3.key });
  ok(r.result?.removed === true && !!(await until(() => !pids.slice(0, 3).some(alive), 3000)) && H.kernels.count() === 1 && alive(pids[3]), "…and when it's removed all of them end, those from before it signed out too; another browser's goes on", { r, n: H.kernels.count(), pids: pids.map(alive) });
  await A.c.call("device.remove", { key: keyOf(A.device) });
}
// ---- its terminals and its notebooks, whichever of the two fails; the shell everybody shares stays
{
  const A = await pair("Chrome on Linux");
  const ran = async (name) => {
    const L = await pair(name), key = (await list(A.c)).devices.find((d) => d.name === name).key;
    for (const p of [{ id: "main", cols: 80, rows: 24 }, { id: name, cwd: "/work", cols: 80, rows: 24 }]) { const r = await L.c.call("term.open", p); if (r.error) throw new Error(JSON.stringify(r.error)); }
    await L.c.call("kernel.start", { id: name, path: nb });
    return { key, own: () => H.terms.list({ key }).filter((t) => t.mine && t.kind !== "shell").length, shared: () => H.terms.list({ key }).filter((t) => t.kind === "shell").length };
  };
  const one = await ran("one"), had = [one.own(), one.shared(), H.kernels.count()];
  await A.c.call("device.remove", { key: one.key });
  ok(had.join() === "1,1,1" && [one.own(), one.shared(), H.kernels.count()].join() === "0,1,0", "a browser removed: its own terminal and its notebook end, the shared shell stays", { had, now: [one.own(), one.shared(), H.kernels.count()] });
  for (const which of ["terms", "kernels"]) {
    const it = await ran(which), was = H[which].deviceRemoved;
    H[which].deviceRemoved = () => { throw new Error("for the test"); };
    let r; try { r = await A.c.call("device.remove", { key: it.key }); } finally { H[which].deviceRemoved = was; }
    ok(r.result?.removed === true && (which === "terms" ? H.kernels.count() === 0 : it.own() === 0), `…also when ending its ${which === "terms" ? "terminals" : "notebooks"} fails: the others end`, { r, kernels: H.kernels.count(), own: it.own() });
    H[which].deviceRemoved(it.key);
  }
  await A.c.call("device.remove", { key: (await list(A.c)).devices.find((d) => d.current).key });
}
// ---- a notebook another device has open too goes on (none can be yet: one function says who uses it)
{
  const place = new Place({ home, dir }), K = openKernels({ dir: join(root, "k"), place, log: () => {}, command: () => stub }), pg = (id, device) => ({ id, device, notify: () => true });
  K.start(pg("c1", "one"), "x", nb); K.start(pg("c2", "two"), "y", nb);
  K.closed("c1"); K.deviceRemoved("one");
  ok(K.count() === 1, "one whose browser had left it, waiting for it: ended as well", K.count());
  K.deviceRemoved("three");
  ok(K.count() === 1, "a device that started none: nothing ends");
  K.stopAll();
}
// ---- on the host itself
const cli = async (...args) => { const p = Bun.spawn([process.execPath, new URL("../src/cli.ts", import.meta.url).pathname, "browsers", ...args, "--dir", dir], { env: { ...process.env, HOME: home }, stdout: "pipe", stderr: "pipe" }), [o, e, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]); return { code, out: o + e }; };
{
  const L = await pair("Safari on a phone");
  await L.c.call("kernel.start", { id: "p1", path: nb });
  const pid = JSON.parse(await run(L.c, "p1", 1, "where")).pid, key = H.transport.sessions.list().devices.find((d) => d.name === "Safari on a phone").key;
  const l = await cli(), code = /^ {2}(\S+) {2}Safari on a phone, paired .*, last used .* at /m.exec(l.out)?.[1];
  ok(l.code === 0 && /^[A-Z2-7]{4}(-[A-Z2-7]{4}){3}$/.test(code ?? "") && /Chrome on Linux/.test(l.out) && l.out.includes("browsers remove CODE") && !l.out.includes(key), "sagebrush-host browsers: each with its code, its name and when it was used last, and how to remove one", l);
  const no = await cli("remove", "ZZZZ-ZZZZ-ZZZZ-ZZZZ"), some = await cli("remove", code, "ZZZZZZZZ"), none = await cli("remove"), odd = await cli("forget", code);
  ok([no, some, none, odd].every((r) => r.code === 1) && H.transport.sessions.list().devices.length === 2 && /nothing was removed/.test(no.out) && /which one/.test(none.out), "a code that no browser has, none given, or another word: said, and nothing is removed", { no, some, none, odd });
  const r = await cli("remove", "--yes", code.toLowerCase().replaceAll("-", "").slice(0, 9));
  ok(r.code === 0 && /^Removed Safari on a phone \(/.test(r.out) && (await within(L.c.closed)).code === 4403 && !!(await until(() => !alive(pid), 3000)) && H.kernels.count() === 0, "browsers remove CODE (or how it begins): its connections and its notebooks end, with no other browser asked", { r, n: H.kernels.count() });
  // (asked first: which one, and nothing goes but on a yes)
  const N = await pair("Newer one"), said = [], log = console.log, nc = H.transport.sessions.list().devices.find((d) => d.name === "Newer one").fingerprint, names = () => H.transport.sessions.list().devices.map((d) => d.name).sort().join();
  const asked = async (a, ...codes) => { let q; console.log = (x) => said.push(x); try { await browsersCli(["remove", ...codes, "--dir", dir], async (x) => { q = x; return a; }); } finally { console.log = log; } return q; };
  const l2 = (await cli()).out, noone = await cli("remove", nc), q1 = await asked("", nc), q2 = await asked("no", nc);
  ok(/Newer one, paired \w+ \d+, \d{4} at \d+:\d\d [AP]M by a link made here \(the newest\), last used/.test(l2) && l2.split("(the newest)").length === 2, "the list says when each was paired, and which is the newest", l2);
  ok(noone.code === 1 && /nothing was removed: this asks first/.test(noone.out) && noone.out.includes(`remove ${nc} --yes`) && names().includes("Newer one"), "remove, with no terminal to ask in: it says so, and nothing is removed", noone);
  ok(q1.includes("Newer one, paired ") && q1.includes("(the newest)") && /last used .*\nRemove this one\? Type y for yes: $/.test(q1) && q2 === q1 && said.every((x) => x === "Nothing was removed.") && names().includes("Newer one"), "in one, it shows which it is and asks; any other answer than yes: nothing is removed", [q1, said]);
  await asked("y", nc);
  ok(!names().includes("Newer one") && (await within(N.c.closed)).code === 4403, "…yes: it goes", said);
  ok((await again(L.device)).reply?.error?.data?.reason === "removed" && !/Safari/.test((await cli()).out), "…it isn't let in again, nor listed");
  for (const d of H.transport.sessions.list().devices) await cli("remove", "--yes", d.fingerprint);
  ok(/^No browser is paired with this computer/.test((await cli()).out), "the last one removed: it says none is paired, and how to pair one");
  // (a second one, let in by the code: it sees nothing, over its own connection, till the person says yes on another one or here)
  {
    const S = H.transport.sessions, A = await pair("Chrome at home"), said = async (c) => (await Promise.all([["chat.list"], ["fs.list", { path: "~" }], ["term.open", { id: "x", cols: 80, rows: 24 }], ["host.status"], ["accounts.list"], ["device.list"], ["device.answer", { key: keyOf(A.device), code: "0000-0000-0000" }], ["no.such.verb"]].map(([m, p]) => c.call(m, p ?? {})))).map((r) => r.error?.data?.reason ?? "answered");
    const come = async (name) => { const device = newDevice(), r = await pairedClient({ ...at, device }, { kind: "browser", name, code: H.pairingLink().code }); return { ...r, device, shows: browserCode(at.hostId, new Uint8Array(Buffer.from(keyOf(device), "base64url"))), code: S.list().devices.find((d) => d.key === keyOf(device)).fingerprint }; };
    const B = await come("Edge somewhere"), refused = await said(B.client);
    ok(B.reply.result?.paired === "new" && B.reply.result.answered === false && B.reply.result.others === true && refused.every((x) => x === "unanswered") && !!(await B.client.call("ping", {})).result, "a new browser, let in by the code while another is here: every call is refused but a ping", [B.reply, refused]);
    const told = A.c.notes.find((m) => m.method === "device.added" && m.params.name === "Edge somewhere");
    ok(told?.params.answered === false && told.params.fingerprint === B.code, "…the other is told that it waits", told);
    H.chats.create("claude", "SECRET TITLE"); H.transport.notify("chat.list", {}); await new Promise((r) => setTimeout(r, 100));
    ok(!B.client.notes.length, "…and it is told nothing of what goes on here", B.client.notes);
    const l = (await list(A.c)).devices.find((d) => d.key === keyOf(B.device)), l0 = await cli();
    ok(l?.answered === false && l.mayAnswer === true && /Edge somewhere.*WAITS FOR YOUR YES/.test(l0.out) && l0.out.includes("browsers yes CODE") && l.ends === B.reply.result.ends && l.ends > Date.now() && l.tries === 5 && !JSON.stringify([l, l0]).includes(B.shows) && l.asks === undefined, "both lists say that it waits, till when, and how to say yes, and neither has what it shows", [l, l0.out]);
    const key = keyOf(B.device), noCode = [await A.c.call("device.answer", { key }), await A.c.call("device.answer", { key, code: B.code })], wrong = await A.c.call("device.answer", { key, code: "0000-0000-0000" });
    ok(noCode.every((r) => r.error?.code === ERR.BAD_PARAMS) && wrong.result?.answered === false && wrong.result.left === 4 && !B.client.notes.length, "no code, or one of another form: refused and not counted; a wrong one: counted, and it isn't let in", [noCode, wrong]);
    for (let i = 0; i < 4; i++) await A.c.call("device.answer", { key, code: "0000-0000-0000" });
    const over = (c) => c.notes.filter((m) => m.method === "device.over" && m.params.fingerprint === B.code && m.params.why === "tries").length;
    ok(await until(() => over(A.c) === 1 && over(B.client) === 1, 3000) && (await list(A.c)).devices.find((d) => d.key === key).over === "tries" && /Edge somewhere.*asks no more/.test((await cli()).out) && (await again(B.device)).reply.result?.over === "tries", "five wrong ones: both hear that it's over, once, the lists say so, and so does its next hello", [A.c.notes, B.client.notes]);
    const anew = await B.client.call("device.ask", {});
    ok(anew.result?.ends > Date.now() && await until(() => A.c.notes.some((m) => m.method === "device.asks" && m.params.fingerprint === B.code && m.params.ends === anew.result.ends), 3000), "it asks anew: the other hears it", anew);
    const yes = await A.c.call("device.answer", { key, code: B.shows.toLowerCase().replaceAll("-", " ") });
    ok(yes.result?.answered === true && !!(await until(() => B.client.notes.some((m) => m.method === "device.answered" && m.params.fingerprint === B.code), 3000)) && !!(await B.client.call("chat.list", {})).result, "the yes on the other: it's told, and works over the same connection", yes);
    const C = await come("Opera"), part = await cli("yes", C.code), bad = await cli("yes", "0000-0000-0000"), y = await cli("yes", ...C.shows.split("-")), again2 = await cli("yes", C.shows), none = await cli("yes");
    ok(y.code === 0 && /^Let in Opera \(/.test(y.out) && !!(await C.client.call("chat.list", {})).result && part.code === 1 && /twelve characters/.test(part.out) && bad.code === 1 && /4 more tries/.test(bad.out) && again2.code === 1 && /no browser waits/.test(again2.out) && none.code === 1, "sagebrush-host browsers yes CODE: the same, on the host itself, by what it shows and not by the code in the list", [part, bad, y, again2, none]);
    const D = await come("Nobody's"), no = await A.c.call("device.remove", { key: keyOf(D.device) });
    ok(no.result?.removed === true && (await within(D.client.closed)).code === 4403 && !D.client.notes.some((m) => m.method !== "device.removed"), "the No is device.remove: its connection ends", [no, D.client.notes]);
    for (const x of S.list().devices) S.removeHere(x.key);
  }
  // (one that let in others: they stay, and it says so, with the command for them)
  {
    const S = H.transport.sessions, W = await pair("a wall screen"), k = keyOf(W.device), its = [1, 2].map((i) => { const x = keyOf(newDevice()); S.requestAdd(k, x, { name: `let in ${i}`, kind: "cli" }); S.confirmAdd(k, x, S.list().waiting.find((w) => w.key === x).fingerprint); return x; }), codeOf = (x) => S.list().devices.find((d) => d.key === x)?.fingerprint;
    const [c0, c1, c2] = [k, ...its].map(codeOf), r = await cli("remove", "--yes", c0);
    ok(r.code === 0 && /Let in by it, and still paired:/.test(r.out) && r.out.includes(`${c1}  let in 1`) && r.out.includes(`${c2}  let in 2`) && r.out.includes(`remove ${c1} ${c2}`) && its.every((x) => S.allowed(x)), "browsers remove: what that one let in is named, with the command that removes it too", r);
    const r2 = await cli("remove", "--yes", c1, c2);
    ok(r2.code === 0 && !/still paired/.test(r2.out) && !its.some((x) => S.allowed(x)), "…and that command removes them", r2);
  }
  // (…and of those that can't connect any more, that they can't)
  {
    const S = H.transport.sessions, W = await pair("a wall screen"), k = keyOf(W.device), its = ["used", "unused", "signed out"].map((name) => { const x = keyOf(newDevice()); S.requestAdd(k, x, { name, kind: "cli" }); S.confirmAdd(k, x, S.list().waiting.find((w) => w.key === x).fingerprint); return x; });
    S.devices.get(its[1]).lastUsed -= 91 * 86_400_000; S.leave(its[2]);
    const l = S.list(), [c0, ...c] = [k, ...its].map((x) => [...l.devices, ...l.left].find((d) => d.key === x).fingerprint), r = await cli("remove", "--yes", c0);
    ok(r.code === 0 && r.out.includes(`Let in by it, and still paired:\n  ${c[0]}  used\nLet in by it, and no longer able to connect:\n`) && new RegExp(`${c[1]}  unused, last used .*: it has to be paired again to come back\n`).test(r.out) && new RegExp(`${c[2]}  signed out, signed out `).test(r.out) && c.every((x) => r.out.split("remove ").at(-1).includes(x)), "browsers remove: of those that one let in, the ones that can't connect any more are said to be so", r);
    const r2 = await cli("remove", "--yes", c[2]), r3 = await cli("remove", "--yes", c[0]);
    ok(r2.code === 0 && r2.out.trim() === `Removed signed out (${c[2]}): what it said of your other computers no longer counts here.` && r3.out.trim() === `Removed used (${c[0]}): it's disconnected, and has to be paired again to come back.`, "…and of each that's removed, what comes of that: one signed out is no more disconnected", [r2, r3]);
    S.removeHere(its[1]);
  }
  {
    // (the switches for its subscriptions, over the same way: release/subscriptions.ts)
    const subs = async (...a) => { const p = Bun.spawn(["bun", new URL("../src/cli.ts", import.meta.url).pathname, "subscriptions", ...a, "--dir", dir], { stdout: "pipe", stderr: "pipe" }), [out, err] = [await new Response(p.stdout).text(), await new Response(p.stderr).text()]; return { code: await p.exited, out, err }; }, now = () => H.accounts.choice();
    const s0 = await subs(), s1 = await subs("move", "on"), n1 = now(), s2 = await subs("move", "yes"), s3 = await subs("ask", "off"), n3 = now(); await subs("ask", "on"); await subs("move", "off");
    ok(/^move off/.test(s0.out) && /ordinary, individual usage/.test(s0.out) && /^move on/.test(s1.out) && n1.move && n1.ask && s2.code !== 0 && /doesn't know move yes/.test(s2.err) && /ask off/.test(s3.out) && !n3.ask && n3.move && !now().move && now().ask, "whether chats move between subscriptions, and whether their use is asked: shown and changed from the command line", [s0, s1, s2, s3]);
  }
  const raw = await adminCall(dir, "remove", { code: "x" });
  ok(raw?.ok === false, "the endpoint refuses what isn't a code it has", raw);
  H.stop();
  const off = await cli();
  ok(off.code === 1 && /no sagebrush-host is running/.test(off.out), "the host not running: said so", off);
}
{
  const b = (code, lastUsed, name = "") => ({ code, name, kind: "browser", added: 0, lastUsed }), l = [b("AAAA-BBBB-CCCC-DDDD", 1), b("AAAA-BBBB-CCCC-EEEE", 2, "Edge")], says = (f) => { try { f(); return ""; } catch (e) { return e.message; } };
  ok(meant(l, "aaaa-bbbb-cccc-e") === l[1] && /2 browsers/.test(says(() => meant(l, "AAAA"))) && /no browser/.test(says(() => meant(l, "AAA"))) && /no browser/.test(says(() => meant(l, ""))), "a beginning that fits two, or is too short, names none");
  const by = [{ ...l[0], link: true }, { ...l[1], by: "AAAA-BBBB-CCCC-DDDD" }, { ...b("AAAA-BBBB-CCCC-FFFF", 3, "Opera"), by: "AAAA-BBBB-CCCC-2222" }], text = listText(by);
  ok(/DDDD .* by a link made here,/.test(text) && /Edge, .* by a browser without a name \(AAAA-BBBB-CCCC-DDDD\),/.test(text) && /Opera, .* by one that isn't here any more \(AAAA-BBBB-CCCC-2222\),/.test(text), "each with who let it in", text);
  const t = Date.UTC(2026, 11, 30, 20), said = (c) => heardText(checkChain(c)), day = /Dec (30|31), 2026 at /;
  ok(heardText(null) === "" && said({ state: "off" }) === "" && !/FAULT/.test(said({ state: "ok", heard: t })) && day.test(said({ state: "ok", heard: t })), "what's heard from the site of removed ones: nothing said where there's none to ask; all well, with the last time", said({ state: "ok", heard: t }));
  const mute = said({ state: "silent", why: "the site can't be reached", since: t + 5, heard: t }), never = said({ state: "silent", why: "x", since: t });
  ok(!/FAULT/.test(mute) && /can't be reached/.test(mute) && day.test(mute) && /never heard/.test(never), "…no answer: since when", [mute, never]);
  const faults = [{ state: "silent", why: "x", fault: "token", heard: t }, { state: "silent", why: "x", fault: "answer", heard: t }, { state: "other" }, { state: "shut", why: "bad", since: t }, { state: "shut", why: "anew", since: t }].map(said);
  ok(faults.every((f) => /^FAULT: /.test(f)) && faults.slice(0, 3).every((f) => /Remove a browser here too/.test(f)) && faults.slice(0, 2).every((f) => day.test(f)) && /refuses this computer's relay token.*\n.*browsers.* remove CODE\n.*shows nothing of it.*\n.*install --relay-token/.test(faults[0]), "…and what's wrong is called a fault, with what to do", faults);
  ok(/^ {2}AAAA-BBBB-CCCC-EEEE {2}Edge.*\n {2}AAAA-BBBB-CCCC-DDDD {2}a browser without a name/.test(listText(l)), "the one used last comes first", listText(l));
}
done();
