// ci: checks.1 order=60 runner=bun
// A host asks the site which of the account's browsers were removed (host/src/link/account-chain.ts), before one comes in over
// the relay: a phone removed while this host was off stays out, with what it let in. No answer lets those it knows go on and
// no new one in; a list that isn't one to go by, or keys begun anew, lets nobody in but by a code made at this host. Through
// a real relay and the host's own channel, the account's lists signed by real keys; then the question itself, over HTTP.
//   bun host/test/test-account-chain.mjs
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { addsFrom, askSite, chainUrl } from "../src/link/account-chain.ts";
import { channelText, voucherText } from "../src/link/vouch.ts";
import { b64u, idOf, unb64u } from "../src/relay/wire.ts";
import { openAdmission } from "../src/relay/admission.ts";
import { startRelay } from "../src/relay/relay.ts";
import { fingerprint } from "../src/sessions.ts";
import { startTransport } from "../src/transport.ts";
import { VerbTable } from "../src/verbs.ts";
import { account } from "./account-kit.mjs";
import { keyOf, newDevice, pairedClient, yes } from "./client.mjs";
import { check, freePort, tempHome, until } from "./kit.mjs";
import { sleep, watchdog } from "./relay-kit.mjs";

const c0 = check("account-chain"), ok = watchdog(c0.ok), done = c0.done;
// (kept in memory where there's such a place: a pairing flushes two files, and on a disk that others keep busy that can take seconds)
if (existsSync("/dev/shm")) process.env.TMPDIR = "/dev/shm";
const home = tempHome(), port = await freePort(), origin = `ws://127.0.0.1:${port}`, relay = startRelay({ origin, port, admit: openAdmission, /* (more hosts start here in a minute than one address may) */ limits: { registrationsPerMinute: 200 } });
const within = (p, ms = 5000) => Promise.race([p, sleep(ms).then(() => ({ code: "timeout" }))]);
let n = 0;
/** A host behind the relay whose site answers as `site.says()` does; `site.asked` counts. `t` is added to its clock. */
function host(site, dir = `h${++n}`) {
  const lines = [], T = startTransport({ stateDir: join(home, dir), verbs: new VerbTable(), host: { name: "h" }, loopback: { port: 0, origins: [] }, log: (l) => lines.push(l), sessions: { now: () => Date.now() + site.t },
    relay: { url: origin, chain: { token: site.token ?? "one", waitMs: 300, now: () => Date.now() + site.t, ask: async (head) => { site.asked++; site.head = head; return site.says(head); } } } });
  const me = { id: T.keys.id, key: b64u(T.keys.noise.raw) }, of = () => site.x.of;
  const says = (b, key, voucher, whose = of()) => ({ of: whose, key: b.id, sig: b.sign(channelText(whose, me, key, b.id, "browser")), ...(voucher ? { voucher } : {}) });
  const vouch = (a, b) => { const v = { of: of(), host: me.id, hostKey: me.key, identity: b.id, kind: "browser", name: b.name, by: a.id, at: Date.now() + site.t }; return { ...v, sig: a.sign(voucherText(v)) }; };
  /** a browser comes, over the relay or `here`, on the host's own computer */
  const come = async (b, o = {}) => {
    const device = o.device ?? b.device ?? newDevice(), at = o.here ? { url: `ws://127.0.0.1:${T.loopbackPort}/sagebrush` } : { url: `${origin}/v1/connect?host=${me.id}`, token: "t".repeat(32) };
    const r = await pairedClient({ ...at, yes: T, hostId: me.id, hostKey: T.keys.noise.raw, device }, { ...(o.code ? { code: T.pairing().code } : {}), ...(o.wrong ? { code: "A".repeat(26) } : {}), ...(o.nobody ? {} : { identity: says(b, keyOf(device), o.by && vouch(o.by, b), o.of) }) });
    if (r.reply?.result) b.device = device;
    return { call: (...a) => r.client.call(...a), close: () => r.client.close(), closed: r.client?.closed, get closeInfo() { return r.client?.closeInfo; }, reply: r.reply, in: r.reply?.result?.paired, why: r.reply?.error?.data?.reason, says: r.reply?.error?.message };
  };
  const names = () => T.sessions.list().devices.map((d) => d.name).sort().join();
  return { T, lines, come, names, dir, up: () => until(() => T.link.up, 5000), chain: async (c) => (await c.call("device.list", {})).result.chain, file: () => JSON.parse(readFileSync(join(home, dir, "account-chain.json"), "utf8")).data };
}
/** What the site says of `x`: its whole chain, or `same`. */
const siteOf = (x) => ({ x, t: 0, asked: 0, head: undefined, says(head) { return head === x.state.head ? { same: true } : { list: { site: x.of.site, account: x.of.account, entries: [...x.chain] } }; } });
const silent = () => ({ silent: "the site can't be reached" });
async function people(...names) { const x = await account(), l = []; for (const name of names) l.push(await x.dev(name)); await x.start(l[0]); for (const b of l.slice(1)) await x.add(l[0], b); return [x, ...l]; }

// ---- what a browser signed is taken only from one that's on the list now, asked for anew
{
  const [x, A, P] = await people("Laptop", "Phone"), site = siteOf(x), h = host(site); await h.up(); await h.come(A, { code: true });
  const chain = h.T.chain, says = (b, account = x.of.account) => { const t = (acc) => `proof ${acc}`; return chain.signed(t, b.sign(t(account))); }, before = site.asked;
  ok((await says(A)) === true && (await says(P)) === true && site.asked >= before + 2, "signed by one of the account's browsers, also one that never came here: yes, and the list is asked for each time", site.asked - before);
  const at = () => { const c = chain.chain(), s = x.state; return !!c && c.base === s.base && JSON.stringify(c.hashes) === JSON.stringify(s.hashes) && c.hashes.at(-1) === s.head; }, adds = () => chain.chain()?.adds, one = at(); await x.add(A, await x.dev("Third")); const stale = at(); await says(A);
  ok(one && !stale && at() && adds() === 0, "the account's chain, entry by entry, as the list has it that was asked for last; since the first one only browsers were let in", [one, stale, chain.chain(), x.state.seq]);
  { await x.newCode(A); await says(A); const code = [adds(), x.state.seq]; await x.add(A, await x.dev("Fourth")); await x.add(A, await x.dev("Fifth")); await says(A); const two = [adds(), x.state.seq - 2]; const asked = site.asked; await says(A); ok(code[0] === code[1] && two[0] === two[1] && at() && site.head === x.state.head && site.asked > asked, "a new code counts as a change, two browsers after it don't; with nothing new, the site is told which entry is known, and the chain stays known", [code, two]);
    // (a browser brought the list with it: only its end is kept then)
    await x.add(A, await x.dev("Sixth")); const L = chain.o.lists, was = L.all().at(-1); L.keep({ ...was, seq: x.state.seq, head: x.state.head }); const none = chain.chain(); await says(A); ok(none === null && at() && adds() === code[1], "a newer end came with a browser: the chain isn't known then, and it's read whole at the next question", [none, adds()]); }
  ok((await says({ sign: (await people("Other"))[1].sign })) === false && (await says(A, "another")) === false, "by a browser of another account, or over another account's name: no");
  const t = (acc) => `proof ${acc}`, n = x.state.epoch.n, named = (b, by) => chain.signed(t, b.sign(t(x.of.account)), by);
  ok((await named(P, { signer: P.dev.id, epoch: n })) === true && (await named(P, { signer: A.dev.id, epoch: n })) === false && (await named(P, { signer: "nobody", epoch: n })) === false && (await named(P, { signer: P.dev.id, epoch: n + 1 })) === false, "it has to be the browser that it says, and the epoch that the list is in");
  await x.remove(A, P); ok((await named(A, { signer: A.dev.id, epoch: n })) === false && adds() === x.state.seq && (await named(A, { signer: A.dev.id, epoch: x.state.epoch.n })) === true && x.state.epoch.n > n, "…and an epoch that's over is none"); ok((await says(P)) === false && (await says(A)) === true, "removed a moment ago: no, at once");
  const real = site.says; site.says = silent; ok((await says(A)) === null && chain.chain() === null, "the site doesn't answer: not known, nor the chain"); site.says = real; h.T.stop?.();
}

// ---- which entries change nothing of what opens a folder: by a list of what's allowed
{
  const add = (kind = "browser") => ({ op: "add", device: { kind } }), first = { op: "genesis", device: { kind: "browser" } }, is = (ops, base = 0) => addsFrom([first, ...ops], base);
  ok([is([]), is([add()]), is([add(), add(), add()]), is([add()], 7)].join() === "0,0,0,7", "browsers let in, and nothing else", [is([]), is([add()])]);
  const odd = [{ op: "remove" }, { op: "epoch" }, { op: "recover", device: { kind: "browser" } }, { op: "replace-recovery" }, { op: "min-suite" }, { op: "reset", device: { kind: "browser" } }, { op: "something-new", device: { kind: "browser" } }, { op: "add" }, add("cli"), add("provisioned"), add("app"), add("something-new")];
  ok(odd.every((o) => is([add(), o]) === 2 && is([add(), o, add(), add()]) === 2), "anything else counts as a change, also one between two browsers, and a kind that this version doesn't know", odd.map((o) => is([add(), o, add()])));
}

// ---- a phone that was removed while the host was off
{
  const [x, A, P, L, G] = await people("Laptop", "Phone", "Tablet", "Guest"), site = siteOf(x); let h = host(site); await h.up();
  const a = await h.come(A, { code: true }), p = await h.come(P, { by: A }), l = await h.come(L, { by: P }), g = await h.come(G, { by: P }), plain = keyOf(newDevice());
  await p.call("device.add", { key: plain, name: "the thief's" }); await p.call("device.add", { key: plain, confirm: fingerprint(plain) });
  ok([a, p, l, g].every((c) => c.in === "new") && (await h.chain(a)).state === "ok" && site.asked >= 1, "an account's browsers come in over the relay; the site was asked, and is to go by", [a.reply, p.reply, l.reply, g.reply]);
  const before = site.asked; a.close(); const a2 = await h.come(A);
  ok(a2.in === "known" && site.asked === before, "one that comes within a minute of an answer: not asked again");
  site.t += 61_000; a2.close(); const a3 = await h.come(A);
  ok(a3.in === "known" && site.asked === before + 1 && site.head === x.state.head, "…later: asked, saying which entry it has, so that nothing new costs next to nothing");
  for (const c of [a3, p, l, g]) c.close();
  h.T.stop(); await x.remove(A, P); await x.remove(A, G);
  h = host(site, h.dir); await h.up();
  const p2 = await h.come(P);
  ok(p2.why === "browser-removed" || p2.why === "removed", "removed in the account while the host was off: it doesn't come in, though no other browser came first", p2.reply);
  ok((await h.come(P, { device: newDevice(), by: L })).why === "browser-removed", "…nor with a new key and a voucher", p2.reply);
  ok(h.names() === "Tablet,made up" || !/thief|Phone|Guest/.test(h.names()), "…what it let in and nobody knows is gone with it; one that's on the account's list stays", h.names());
  ok((await h.come(L)).in === "known" && (await h.come(A)).in === "known", "…and the person's others come in");
  ok((await h.come(P, { here: true })).why !== undefined, "…it's refused on the host's own computer too");
  site.says = silent; h.T.stop(); h = host(site, h.dir); await h.up();
  ok(/removed/.test((await h.come(P)).why) && (await h.come(A)).in === "known", "started again, with no answer of the site's: that one stays refused, and the others go on");
  h.T.stop();
}
// ---- no answer: who goes on, who waits, and what an answer then does
{
  const [x, A, B, C, D] = await people("A", "B", "C", "D"), site = siteOf(x), h = host(site), real = site.says.bind(site); await h.up();
  const a = await h.come(A, { code: true }), b = await h.come(B, { by: A });
  site.says = silent; site.t += 31 * 60_000; await h.T.chain.ask();
  b.close(); const b2 = await h.come(B), c = await h.come(C, { by: A });
  ok(b2.in === "known" && c.why === "chain-unsure" && /can't ask the site/.test(c.says), "no answer: one that this host knew comes in; one it never let in doesn't, and is told why", [b2.reply, c.reply]);
  const st = await h.chain(a);
  ok(st.state === "silent" && st.since > 0 && /can't be reached/.test(st.why) && h.lines.some((l) => /can't be asked now/.test(l)), "…and it's said, in device.list and in the log", st);
  const key = keyOf(D.device = newDevice()); await a.call("device.add", { key, name: "D" }); await a.call("device.add", { key, confirm: fingerprint(key) });
  ok((await h.come(D, { nobody: true })).why === "chain-unsure", "…nor does one that another browser added meanwhile");
  ok((await h.come(C, { by: A, here: true })).in === "new", "…on the host's own computer it does, as ever");
  await x.remove(A, B); site.says = real; await h.T.chain.ask();
  ok((await within(b2.closed)).code === 4403 && !a.closeInfo && (await h.chain(a)).state === "ok", "the site answers, and one of those that went on was removed: its connection ends at once, no other's", b2.closeInfo);
  ok((await h.come(D, { nobody: true })).in === "known", "…and the one that waited comes in");
  // (while it stays connected: asked each half hour, by itself)
  await x.remove(A, C); const cc = await h.come(C); ok(/removed/.test(cc.why) || cc.in === "known", "(C, removed a moment ago)");
  site.t += 61_000; ok(/removed/.test((await h.come(C)).why), "…refused by the next answer, a minute later at most");
  h.T.stop();
}
// ---- a stranger, who may know everybody's names, has nothing asked of the site
{
  const [x, A, B, S] = await people("A", "B", "S"), site = siteOf(x), h = host(site); await h.up();
  const a = await h.come(A, { code: true }), other = { ...x.of, generation: x.of.generation.slice(0, -2) + (x.of.generation.endsWith("AA") ? "QQ" : "AA") }; a.close(); await h.T.chain.ask(); site.t += 61_000; const n = site.asked;
  const forged = await h.come({ ...S, id: B.id, sign: S.sign }), named = await h.come({ ...A, sign: S.sign }, { device: newDevice() }), anew = [];
  for (let i = 0; i < 3; i++) anew.push(await h.come(S, { of: other }));
  const none = await h.come(S, { nobody: true, device: newDevice() }), wrong = await h.come(S, { wrong: true }), vouched = await h.come(S, { by: B });
  ok(site.asked === n, "a stranger with somebody's name, a made-up one, none, a wrong code or a voucher of nobody's here: the site isn't asked", [n, site.asked]);
  ok(forged.why === "identity" && named.why === "identity" && anew.every((r) => !!r.why) && none.why === "unknown" && ["no-code", "bad-code"].includes(wrong.why) && vouched.why === "voucher", "…and each is refused; one that signs with another's key hears no more than that", [forged, named, ...anew, none, wrong, vouched].map((r) => r.why ?? r.reply));
  const v = await h.come(S, { by: A }); ok(v.in === "new" && site.asked === n + 1, "one with a voucher that counts: asked, then let in", [v.reply, site.asked - n]);
  site.t += 61_000; ok((await h.come(B, { code: true, device: newDevice() })).in === "new" && site.asked === n + 2, "…and one with the right code", site.asked - n);
  site.t += 61_000; ok((await h.come(A)).in === "known" && site.asked === n + 3, "…and one that's known", site.asked - n);
  h.T.stop();
}
// ---- too slow; a list by a newer Sagebrush; a site that has no such thing
{
  const [x, A, B] = await people("A", "B"), site = siteOf(x), h = host(site), real = site.says.bind(site); await h.up();
  await h.come(A, { code: true }); site.t += 61_000;
  let go; site.says = () => new Promise((r) => { go = () => r(real()); });
  const t0 = performance.now(), a = await h.come(A), took = performance.now() - t0;
  ok(a.in === "known" && took > 250 && took < 3000 && (await h.chain(a)).state === "silent", "an answer that takes too long: not waited for beyond that", took);
  await x.remove(A, B); go(); ok(await until(async () => (await h.chain(a)).state === "ok", 3000), "…and taken when it comes");
  h.T.stop();
  const s2 = siteOf(x), h2 = host(s2); s2.says = () => ({ unknown: true }); await h2.up();
  const [y, E, F] = await people("E", "F"); s2.x = y;
  const e = await h2.come(E, { code: true }), f = await h2.come(F, { by: E }), many = s2.asked;
  ok(e.in === "new" && f.in === "new" && (await h2.chain(e)).state === "off" && many <= 2, "a site that doesn't know the question: all as before", [e.reply, f.reply, many]);
  s2.says = siteOf(y).says.bind(s2); await h2.T.chain.ask(); s2.says = () => ({ unknown: true }); await h2.T.chain.ask();
  ok((await h2.chain(e)).state === "silent" && h2.file().answered.length === 1, "…but once it has answered, that's no answer", await h2.chain(e));
  h2.T.stop();
}
// ---- a list that isn't one to go by
for (const [what, wrong] of [
  ["older than the one it has", (x, old) => ({ entries: old })], ["cut short in the middle", (x) => ({ entries: [x.chain[0], ...x.chain.slice(2)] })], ["with a signature that doesn't check", (x) => ({ entries: [...x.chain.slice(0, -1), x.chain.at(-1).replace(/"sig":"(.)/, (_, c) => `"sig":"${c === "A" ? "B" : "A"}`)] })],
  ["that forks from it", (x, _, fork) => ({ entries: fork })], ["none at all any more", () => null], ["of words", () => ({ entries: ["hello"] })]]) {
  const [x, A, B] = await people("A", "B"), old = [...x.chain], C = await x.dev("C"), D = await x.dev("D"), state = x.state;
  await x.add(A, C); const good = [...x.chain], end = x.state; x.state = state; x.chain = [...old]; await x.add(A, D); await x.remove(A, B); const fork = [...x.chain]; x.state = end; x.chain = good;
  const site = siteOf(x); let h = host(site); await h.up();
  const a = await h.come(A, { code: true }), b = await h.come(B, { by: A }), here = await h.come(C, { by: A, here: true });
  const w = wrong(x, old, fork); site.says = () => (w ? { list: { site: x.of.site, account: x.of.account, ...w } } : { none: true, site: x.of.site, account: x.of.account });
  await h.T.chain.ask();
  ok((await within(a.closed)).code === 4403 && (await within(b.closed)).code === 4403 && !here.closeInfo, `a list ${what}: the connections from outside end, one on the host's own computer doesn't`, [a.closeInfo, b.closeInfo, here.closeInfo]);
  const a2 = await h.come(A), odd = await h.come(A, { wrong: true });
  ok(a2.why === "chain-bad" && /isn't one it can rely on/.test(a2.says) && ["no-code", "bad-code"].includes(odd.why) && h.names().split(",").length === 3, "…nobody comes in over the relay, and it's said why; a code that isn't one doesn't help, and nobody is taken off", [a2.reply, odd.reply, h.names()]);
  site.says = silent; h.T.stop(); h = host(site, h.dir); await h.up();
  ok((await h.come(A)).why === "chain-bad", "…nor after a restart, with no answer");
  site.says = siteOf(x).says.bind(site); await h.T.chain.ask();
  ok((await h.come(A)).in === "known" && (await h.come(B)).in === "known" && !h.file().shut, "…till there's one that goes on from the one it has");
  h.T.stop();
}
// ---- an answer about another account, or by another name of the site's
{
  const [x, A, B] = await people("A", "B"), y = await account(), Y = await y.dev("Y"), site = siteOf(x); await y.start(Y); let h = host(site); await h.up();
  const right = site.says.bind(site), none = (site, account) => () => ({ none: true, site, account });
  const a = await h.come(A, { code: true }), b = await h.come(B, { by: A }), said = [];
  ok((await h.chain(a)).state === "ok" && h.file().whose.length === 1 && h.file().whose[0].account === x.of.account, "whose the relay token is, is remembered as the site first answered", h.file());
  for (const [what, says] of [["no list, for another account", none(x.of.site, y.of.account)], ["no list, by another name of the site's", none("https://other.example", x.of.account)], ["another account's own good list", siteOf(y).says]]) {
    site.says = says; await h.T.chain.ask(); const a2 = await h.come(A), st = h.T.chain.state(); said.push(st.why);
    ok(a2.why === "chain-bad" && st.state === "shut" && !!h.file().shut.other, `the same token, then ${what}: nobody comes in over the relay`, [a2.reply, st]);
    if (what.startsWith("another")) { h.T.stop(); site.says = silent; h = host(site, h.dir); await h.up(); ok((await h.come(A)).why === "chain-bad", "…nor after a restart, with no answer"); }
    site.says = right; await h.T.chain.ask();
    ok((await h.come(A)).in === "known" && !h.file().shut, "…till it answers for the right one again");
  }
  ok((await within(a.closed)).code === 4403 && (await within(b.closed)).code === 4403 && h.lines.length > 0, "…and those that were connected went");
  site.says = siteOf(y).says; h.T.stop(); h = host(site, h.dir); await h.up(); await h.T.chain.ask();
  ok((await h.come(A)).why === "chain-bad", "started again, and the first answer is another account's: the same");
  await h.come(A, { code: true }); await h.T.chain.ask();
  ok((await h.come(A)).why === "chain-bad", "a code made here for a browser of the account before doesn't make the other one right");
  const n = await h.come(Y, { code: true, of: y.of }); await h.T.chain.ask();
  ok(n.in === "new" && (await h.come(Y, { of: y.of })).in === "known" && h.file().whose[0].account === y.of.account, "…one for a browser of the account answered for does: it's that one's token, says who is at this computer", [n.reply, h.file()]);
  h.T.stop();
  // (a new token begins anew: nothing to compare its first answer with)
  const s2 = siteOf(x); let k = host(s2); await k.up(); await k.come(A, { code: true, device: newDevice() }); k.T.stop();
  s2.token = "two"; s2.says = none(y.of.site, y.of.account); k = host(s2, k.dir); await k.up(); await k.T.chain.ask();
  const c = await k.come(A), st = await k.chain(c);
  ok(c.in === "known" && st.state === "other" && k.file().whose.length === 2, "another token, of an account that none of the browsers here has: they come in, and it isn't said that all is well", [c.reply, st]);
  k.T.stop();
}
// ---- removed after the last answer, and in before the next
{
  const [x, A, P] = await people("A", "P"), site = siteOf(x), h = host(site); await h.up();
  await h.come(A, { code: true }); const p0 = await h.come(P, { by: A }); p0.close(); await h.T.chain.ask(); await sleep(5);
  const set = globalThis.setTimeout, waits = []; globalThis.setTimeout = (f, ms, ...r) => { waits.push([ms, f]); return set(f, ms, ...r); };
  await x.remove(A, P); const p = await h.come(P); globalThis.setTimeout = set;
  const again = waits.filter(([ms]) => ms === 60_000);
  ok(p.in === "known" && again.length === 1, "let in on an answer from before it came: asked again a minute later", waits.map((w) => w[0]));
  again[0]?.[1](); ok((await within(p.closed)).code === 4403, "…and one removed meanwhile goes then, not half an hour later");
  h.T.stop();
}
// ---- a browser that's connected without the relay (straight, or on the host's own port): removed, it goes within five minutes
{
  const [x, A, P] = await people("A", "P"), site = siteOf(x), h = host(site); await h.up();
  const set = globalThis.setTimeout, FIVE = 5 * 60_000; let waits = [];
  /** what this process waits for while `f` runs */
  const during = async (f) => { waits = []; globalThis.setTimeout = (g, ms, ...r) => { waits.push([ms, g]); return set(g, ms, ...r); }; try { return await f(); } finally { globalThis.setTimeout = set; } };
  const five = () => waits.filter(([ms]) => ms > FIVE - 2000 && ms <= FIVE).at(-1)?.[1];
  const a = await h.come(A, { code: true, here: true }), p = await h.come(P, { by: A, here: true });
  ok(a.in === "new" && p.in === "new" && (await h.chain(a)).state === "ok", "two browsers on the host's own port", [a.reply, p.reply]);
  await during(() => h.T.chain.ask());
  ok(!!five(), "while one is connected, the site is asked again in five minutes", waits.map((w) => w[0]));
  await during(() => h.T.chain.relay(false));
  const next = five(); ok(!!next, "…also when the relay is gone", waits.map((w) => w[0]));
  await x.remove(A, P); next?.();
  ok((await within(p.closed)).code === 4403 && !a.closeInfo, "…and one that was removed goes then, though it never came over the relay; the other stays", [p.closeInfo, a.closeInfo]);
  a.close(); await within(a.closed); await sleep(20);
  await during(() => h.T.chain.ask());
  ok(!waits.some(([ms]) => ms >= 10_000), "nobody is connected, and no relay: it isn't asked again", waits.map((w) => w[0]));
  site.t += 6 * 60_000; const n = site.asked, a2 = await h.come(A, { here: true });
  ok(a2.in === "known" && await until(() => site.asked === n + 1, 2000), "one comes on that port, five minutes after the last answer: asked at once", [n, site.asked]);
  for (let i = 0; i < 3; i++) (await h.come(A, { here: true })).close();
  ok(site.asked === n + 1, "…and coming again and again asks no more", site.asked);
  h.T.stop();
}
// ---- the account's keys begun anew
{
  const [x, A, B] = await people("A", "B"), site = siteOf(x); let h = host(site); await h.up();
  const a = await h.come(A, { code: true }), b = await h.come(B, { by: A }), was = x.of, N = await x.dev("A again");
  await x.anew(N); await h.T.chain.ask();
  ok((await within(a.closed)).code === 4403 && (await within(b.closed)).code === 4403, "keys begun anew: the connections of those it knew by the old ones end");
  const a2 = await h.come(A, { of: was }), n0 = await h.come(N, { device: A.device });
  ok(a2.why === "chain-anew" && /begun anew/.test(a2.says) && n0.why === "chain-anew", "…none comes in over the relay, by the old ones or the new, and it's said why", [a2.reply, n0.reply]);
  const n1 = await h.come(N, { device: A.device, code: true });
  ok(n1.in === "new", "a new link made at the host lets it in, the same browser with its new identity", n1.reply);
  await h.T.chain.ask(); await sleep(50);
  const n2 = await h.come(N), b2 = await h.come(B, { of: was });
  ok(n2.in === "known" && b2.why === "chain-anew" && (await h.chain(n2)).state === "ok", "…and from then on; one that has only the old ones doesn't come in", [n2.reply, b2.reply]);
  const M = await x.dev("M"); await x.add(N, M); site.t += 61_000;
  const m = await h.come(M, { by: N }); await x.remove(N, M); site.t += 61_000; const n3 = await h.come(N);
  ok(m.in === "new" && n3.in === "known" && (await within(m.closed)).code === 4403, "…and the new list is gone by as the old one was: one removed on it goes", [m.reply, m.closeInfo]);
  h.T.stop();
}
// ---- a laptop that's lost: it removes the person's others, or the relay token goes first, or it was never on the list
{
  // (it lets in one more, and removes the two others; the person begins the account's keys anew)
  const [x, A, B, L] = await people("A", "B", "Laptop"), site = siteOf(x), h = host(site); await h.up();
  const a = await h.come(A, { code: true }), b = await h.come(B, { by: A }), l = await h.come(L, { by: A }), S = await x.dev("Second"); await x.add(L, S);
  site.t += 61_000; const s = await h.come(S, { by: L }), was = x.of;
  await x.remove(L, A); await x.remove(L, B); await h.T.chain.ask();
  ok(s.in === "new" && [await within(a.closed), await within(b.closed)].every((r) => r.code === 4403) && !l.closeInfo && /removed/.test((await h.come(A)).why), "the laptop removes the person's two others: this host hears only that, and refuses them", [s.reply, a.closeInfo, b.closeInfo]);
  const N = await x.dev("A again"); await x.anew(N); await h.T.chain.ask();
  ok([await within(l.closed), await within(s.closed)].every((r) => r.code === 4403) && [await h.come(L, { of: was }), await h.come(S, { of: was }), await h.come(N, { device: newDevice() })].every((r) => r.why === "chain-anew"), "the account's keys begun anew: the laptop and the one it let in are out at once; the person's own waits for a new link made at the host");
  const n = await h.come(N, { code: true, device: newDevice() }); await h.T.chain.ask();
  ok(n.in === "new" && (await h.come(N)).in === "known" && (await h.chain(n)).state === "ok", "…and with that link it's in, though all that this host had heard was the laptop's removal", n.reply);
  site.t += 61_000;
  const out = []; for (const o of [{ of: was }, { of: x.of }, { of: was, by: S }, { of: x.of, by: S }, { of: was, device: newDevice() }]) out.push(await h.come(L, o)); for (const o of [{ of: was }, { of: x.of }, { of: was, by: L }]) out.push(await h.come(S, o));
  ok(out.every((r) => !!r.why), "…the laptop doesn't come in any more, by the old list or the new, nor the one it let in", out.map((r) => r.why ?? r.reply));
  h.T.stop();
}
{
  // (…or the person uses the recovery code: that adds their new browser to the list, and takes nobody off)
  const [x, A, B, L] = await people("A", "B", "Laptop"), site = siteOf(x), h = host(site); await h.up();
  const a = await h.come(A, { code: true }), l = await h.come(L, { by: A }), S = await x.dev("Second"); await x.add(L, S);
  site.t += 61_000; const s = await h.come(S, { by: L }); await x.remove(L, A); await x.remove(L, B); await h.T.chain.ask(); await within(a.closed);
  const N = await x.dev("New one"); await x.recover(N); await h.T.chain.ask(); await sleep(50);
  const st = await h.chain(l);
  ok(s.in === "new" && st.state === "ok" && !l.closeInfo && !s.closeInfo && (await h.come(L)).in === "known" && (await h.come(S)).in === "known", "the recovery code used: the laptop and the one it let in stay connected, and come in again", [st, l.closeInfo, s.closeInfo]);
  const n0 = await h.come(N, { device: newDevice() });
  ok(n0.why === "unknown", "…the person's new browser doesn't come in by the list alone", n0.reply);
  const n = await h.come(N, { code: true, device: newDevice() });
  ok(n.in === "new", "…with a new link made at the host it does", n.reply);
  await x.remove(N, L); await h.T.chain.ask();
  ok((await within(l.closed)).code === 4403 && /removed/.test((await h.come(L)).why) && (await h.come(S)).in === "known" && !n.closeInfo, "…it removes the laptop: that's out as the host next asks, and the one it let in, which is on the list itself, isn't", [l.closeInfo, h.names()]);
  await x.remove(N, S); await h.T.chain.ask();
  ok((await within(s.closed)).code === 4403 && /removed/.test((await h.come(S)).why) && (await h.come(N)).in === "known", "…till it's removed too");
  h.T.stop();
}
{
  // (the one it let in is on the account's list itself)
  const [x, A, L] = await people("A", "Laptop"), site = siteOf(x), h = host(site), S = await x.dev("Second"); await x.add(L, S); await h.up();
  const a = await h.come(A, { code: true }); await h.come(L, { by: A }); const s = await h.come(S, { by: L });
  await x.remove(A, L); await h.T.chain.ask();
  const its = (await a.call("device.list", {})).result.devices.find((d) => d.name === "Second");
  ok(s.in === "new" && !s.closeInfo && its?.addedBy === fingerprint(keyOf(L.device)) && h.lines.some((t) => /let in by what was removed, and still paired.*Second \(/.test(t)), "a removed one had let in another that's on the account's list: it stays, and it's named, with who let it in", [its, h.lines]);
  h.T.stop();
}
{
  // (the token taken away first, then the laptop removed: the host hears nothing of it, and says that as a fault)
  const [x, A, L] = await people("A", "Laptop"), site = siteOf(x), real = site.says.bind(site); let h = host(site); await h.up();
  const a = await h.come(A, { code: true }), l = await h.come(L, { by: A }); await h.T.chain.ask(); const heard = (await h.chain(a)).heard;
  site.t += 3600_000; site.says = silent; await h.T.chain.ask(); const mute = await h.chain(a);
  site.says = () => ({ silent: "the site refuses this computer's relay token (401)", fault: "token" }); await x.remove(A, L); await h.T.chain.ask(); await h.T.chain.ask();
  const st = await h.chain(a), said = h.lines.filter((t) => /refuses this computer's relay token/.test(t));
  ok(mute.state === "silent" && !mute.fault && heard > 0 && mute.heard === heard, "no answer: no fault, and when the site last answered", [mute, heard]);
  ok(st.fault === "token" && st.heard === heard && said.length === 1 && /remove them on this computer too/.test(said[0]) && !l.closeInfo, "the token taken away before the laptop was removed: a fault, said once in the log with what to do; the laptop is still in", [st, said]);
  h.T.stop(); h = host(site, h.dir); await h.up(); const a2 = await h.come(A), st2 = await h.chain(a2);
  ok(st2.fault === "token" && st2.heard === heard, "…also after a restart, with the same last time", st2);
  site.says = real; await h.T.chain.ask();
  ok(!(await h.chain(a2)).fault && /removed/.test((await h.come(L)).why), "…and with a token that counts it hears of it: the laptop is refused");
  h.T.stop();
}
{
  // (paired before the account had keys: it never said who it is, so no list can name it)
  const x = await account(), L = await x.dev("Laptop"), A = await x.dev("A"), site = { ...siteOf(x), x, says: () => ({ none: true, site: x.ctx.aud, account: x.ctx.account }) }, h = host(site); await h.up();
  const l = await h.come(L, { code: true, nobody: true }); await x.start(A); site.says = siteOf(x).says.bind(site); const a = await h.come(A, { code: true }); await h.T.chain.ask();
  const its = (await a.call("device.list", {})).result.devices.find((d) => d.key === keyOf(L.device));
  ok((await h.chain(a)).state === "ok" && !l.closeInfo && its && !its.identity, "one paired before the account had keys: the list doesn't name it, so it stays, and device.list has it without an identity", its);
  const r = await a.call("device.remove", { key: its?.key });
  ok(r.result?.removed === true && (await within(l.closed)).code === 4403 && !!(await h.come(L, { nobody: true })).why, "…removed at the host itself, it's out", r);
  h.T.stop();
}
// ---- an account that has no list, and one that gets its first
{
  const x = await account(), A = await x.dev("A"), site = { x, t: 0, asked: 0, says: () => ({ none: true, site: x.ctx.aud, account: x.ctx.account }) }, h = host(site); await h.up();
  const p = await h.come(A, { code: true, nobody: true });
  ok(p.in === "new" && (await h.chain(p)).state === "ok", "an account with no list: a browser without an identity comes in as ever", p.reply);
  await x.start(A); site.says = siteOf(x).says.bind(site); p.close();
  ok((await h.come(A)).in === "known", "…and once it has its first, at once: it's asked again before one is refused for it");
  h.T.stop();
}
// ---- the relay says that the list has changed
{
  let ws = null, reg = null; const lines = [], R = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (q, s) => (s.upgrade(q) ? undefined : new Response("no", { status: 400 })), websocket: { open(w) { w.send(JSON.stringify({ t: "challenge", nonce: "n" })); }, message(w, m) { reg = JSON.parse(String(m)); ws = w; w.send(JSON.stringify({ t: "ok", id: idOf(unb64u(reg.pub, 32)) })); } } });
  const [x, A, B] = await people("A", "B"), C = await x.dev("C"), began = []; let t = 0, hold = null, fails = false;
  const T = startTransport({ stateDir: join(home, `h${++n}`), verbs: new VerbTable(), host: { name: "h" }, loopback: { port: 0, origins: [] }, log: (l) => lines.push(l), relay: { url: `ws://127.0.0.1:${R.port}`, chain: { token: "one", waitMs: 300, now: () => Date.now() + t, ask: async (head) => { began.push(head); const was = [...x.chain], state = x.state; if (hold) await hold.p; if (fails) return silent(); return head === state.head ? { same: true } : { list: { site: x.of.site, account: x.of.account, entries: was } }; } } } });
  const look = (k = 1) => { for (let i = 0; i < k; i++) ws.send(JSON.stringify({ t: "look" })); }, gate = () => { let go; const p = new Promise((r) => { go = r; }); hold = { p, go: () => { hold = null; go(); } }; };
  ok(await until(() => began.length === 1 && T.chain.state().state === "ok", 5000) && reg.look === 1, "the host tells the relay that it listens for changes, and asks as it connects", [reg && Object.keys(reg), began.length]);
  await x.remove(A, B); look();
  ok(await until(() => began.length === 2, 2000) && await until(() => T.chain.known()?.head === x.state.head, 2000), "the relay says so: asked at once, and the new list is the one to go by", began.length);
  look(50); await sleep(300);
  ok(began.length === 2, "said fifty times more: not asked again within ten seconds", began.length);
  t += 11_000; look(); ok(await until(() => began.length === 3, 2000), "…and after them at once", began.length);
  // (said while a question is under way, whose answer is from before: once more, not once for each)
  t += 11_000; gate(); void T.chain.ask(); await until(() => began.length === 4, 2000); await x.add(A, C); look(5); await sleep(100);
  const during = began.length; hold.go();
  ok(during === 4 && await until(() => began.length === 5, 2000) && await until(() => T.chain.known()?.head === x.state.head, 2000), "said while it asks: one at a time, and once more after it", [during, began.length]);
  await sleep(200); ok(began.length === 5, "…only once", began.length);
  // (said within the ten seconds: kept, though a browser that comes sets the next question to a later time)
  look(); await sleep(100); T.chain.later(60_000); const wait = T.chain.next - (Date.now() + t);
  ok(began.length === 5 && wait > 0 && wait <= 10_000, "said too soon: it's asked when the ten seconds are over, and nothing puts that off", wait);
  // (connected again while it asks: what changed before the relay knew this host again, nobody tells it)
  t += 11_000; await until(() => !T.chain.asking, 2000); gate(); const b0 = began.length; void T.chain.ask(); await until(() => began.length === b0 + 1, 2000); T.chain.relay(false); T.chain.relay(true); await sleep(50); const one = began.length; t += 11_000; hold.go();
  ok(one === b0 + 1 && await until(() => began.length === b0 + 2, 2000), "connected again while it asks: once more after it", [b0, one, began.length]);
  await until(() => !T.chain.asking, 2000); began.length = 5;
  t += 11_000; fails = true; look(); ok(await until(() => began.length === 6 && T.chain.state().state === "silent", 2000), "no answer then: said, and asked again as ever", [began.length, T.chain.state()]);
  T.stop(); look(); await sleep(100); ok(began.length === 6, "stopped: nothing more is asked", began.length);
  R.stop(true);
}
// ---- the question itself
{
  ok(chainUrl("wss://sagebrush.space/relay") === "https://sagebrush.space/api/relay/v1/chain" && chainUrl("wss://relay.example") === null && chainUrl("ws://127.0.0.1:9/relay") === "http://127.0.0.1:9/api/relay/v1/chain", "asked of the site whose relay it is; a relay run by itself has none");
  const entries = Array.from({ length: 7 }, (_, i) => `e${i}`), seen = []; let how = (b) => ({ chain: 1, account: "a", aud: "s", base: 3, from: b.from, entries: entries.slice(Math.max(0, b.from - 3), Math.max(0, b.from - 3) + 3), head: { seq: 9, hash: "h" } });
  const srv = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(req) { const b = await req.json(); seen.push([req.method, req.headers.get("authorization"), b]); const r = how(b); return r instanceof Response ? r : r === "never" ? new Promise(() => {}) : Response.json(r); } });
  const url = `http://127.0.0.1:${srv.port}/api/relay/v1/chain`, ask = (head, ms = 3000) => askSite(url, "tok", head, ms);
  const all = await ask("x");
  ok(all.list?.entries.join() === entries.join() && all.list.site === "s" && seen.length === 3 && seen[0][1] === "Bearer tok" && seen[0][2].head === "x" && !("head" in seen[1][2]) && seen.map((s) => s[2].from).join() === "0,6,9", "read page by page, from where it begins", [all, seen]);
  const cases = [["nothing new", () => ({ chain: 1, same: true }), (a) => a.same === true], ["no list", () => ({ chain: 1, account: "a", aud: "s", base: 0, from: 0, entries: [], head: null }), (a) => a.none === true && a.site === "s"], ["404", () => new Response("no", { status: 404 }), (a) => a.unknown === true],
    ["500", () => new Response("no", { status: 500 }), (a) => /500/.test(a.silent) && !a.fault], ["401", () => new Response("{}", { status: 401 }), (a) => /401/.test(a.silent) && a.fault === "token"], ["403", () => new Response("{}", { status: 403 }), (a) => /403/.test(a.silent) && a.fault === "token"], ["a page of somebody else's", () => new Response("<html>sign in"), (a) => !!a.silent && a.fault === "answer"], ["other JSON", () => ({ ok: true }), (a) => !!a.silent],
    ["a redirect", () => new Response(null, { status: 302, headers: { location: "https://example.com/" } }), (a) => !!a.silent], ["begun anew between two pages", (b) => ({ chain: 1, account: "a", aud: "s", base: b.from ? 4 : 0, from: b.from, entries: ["e"], head: { seq: 5, hash: "h" } }), (a) => /changed/.test(a.silent)]];
  for (const [what, f, good] of cases) { how = f; const a = await ask("x"); ok(good(a), `the site says: ${what}`, a); }
  const full = Array.from({ length: 2112 }, (_, i) => `e${i}`); how = (b) => ({ chain: 1, account: "a", aud: "s", base: 0, from: b.from, entries: full.slice(b.from, b.from + 500), head: { seq: 2111, hash: "h" } });
  ok((await ask("x")).list?.entries.length === 2112, "a list of 2,112 entries, as long as one may be at the site, is read whole");
  how = () => ({ chain: 1, same: true }); ok(!!(await ask(undefined)).silent, "\"nothing new\" to one that has none is no answer");
  how = () => "never"; const t0 = performance.now(), a = await ask("x", 300); ok(/in time/.test(a.silent) && performance.now() - t0 < 3000, "no answer: given up", a);
  // (longer than any list: read no further than that, though it never ends)
  let sent = 0, ended = false; const mb = new Uint8Array(1 << 20).fill(32);
  how = () => new Response(new ReadableStream({ async pull(c) { sent++; c.enqueue(mb); await sleep(1); }, cancel() { ended = true; } })); const long = await ask("x", 10_000);
  ok(/too long/.test(long.silent) && sent < 40 && await until(() => ended, 3000), "an answer without an end: read no further than the longest list, and let go", [long, sent, ended]);
  srv.stop(true); ok(/reached/.test((await ask("x")).silent), "nobody there: no answer");
}
relay.stop?.(); rmSync(home, { recursive: true, force: true });
done();
