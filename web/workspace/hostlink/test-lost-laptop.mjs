// ci: web-sync.1 order=67 runner=bun
// A lost laptop and a real host (host/src, HOST=<another tree>: that one's, for example the released host's), over the relay
// and on its own port, asked by the page's own connections (web/agents/page/host-follow.ts) and list (account-hosts.ts paired):
//   - removed in the account: the host is told, the laptop's terminals and connections end, and it doesn't get in again, with a
//     relay token it had before either; only then is it said to be refused there;
//   - one that it let in stays till it's removed, and is named with who let it in;
//   - paired before the account had keys: a removal in the account leaves it in, and that is never said to be done; Remove
//     by its key ends it;
//   - a host that can't be reached is said to be away, and nothing is said to be removed there;
//   - removed while the host was off: refused once this browser has reached it.
// (What a host does by itself, asking the site: host/test/test-account-chain.mjs. The dialog: test-my-files-keys-ui.mjs.)
//   bun web/workspace/hostlink/test-lost-laptop.mjs
import { randomBytes } from "node:crypto";
import { existsSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(import.meta.url), "../../../.."), HOST = process.env.HOST ? resolve(process.env.HOST) : ROOT, J = JSON.stringify;
if (existsSync("/dev/shm")) process.env.TMPDIR = "/dev/shm";
const { startHost } = await import(`${HOST}/host/src/main.ts`), { openAdmission } = await import(`${HOST}/host/src/relay/admission.ts`), { startRelay } = await import(`${HOST}/host/src/relay/relay.ts`);
const { b64u, signer } = await import(`${HOST}/host/src/relay/wire.ts`), { channelText } = await import(`${HOST}/host/src/link/vouch.ts`), { fingerprint } = await import(`${HOST}/host/src/sessions.ts`);
const { keyOf, newDevice, pairedClient } = await import(`${HOST}/host/test/client.mjs`), { check, freePort, tempHome, until } = await import(`${HOST}/host/test/kit.mjs`);
const { ok, done } = check("lost-laptop"), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), within = (p, ms = 5000) => Promise.race([p, sleep(ms).then(() => ({ code: "timeout" }))]);

// ---- as much of a page as the connections' code needs
class El extends EventTarget { style = {}; dataset = {}; classList = { add() {}, remove() {}, toggle() {}, contains: () => false }; append() {} prepend() {} setAttribute() {} querySelector() { return null; } querySelectorAll() { return []; } }
class Kept { m = new Map(); getItem(k) { return this.m.get(k) ?? null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } key(i) { return [...this.m.keys()][i] ?? null; } get length() { return this.m.size; } clear() { this.m.clear(); } }
const win = new EventTarget(), bind = (f) => win[f].bind(win);
Object.assign(globalThis, { window: globalThis, localStorage: new Kept(), sessionStorage: new Kept(), HTMLElement: El, addEventListener: bind("addEventListener"), removeEventListener: bind("removeEventListener"), dispatchEvent: bind("dispatchEvent"), location: new URL("http://127.0.0.1:1/agents/"), matchMedia: () => ({ matches: false, addEventListener() {} }) });
globalThis.document = Object.assign(new EventTarget(), { visibilityState: "visible", createElement: () => new El(), createTextNode: String, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], head: new El(), body: new El(), documentElement: new El() });
const { follow } = await import("../../agents/page/host-follow.ts"), { linkOf, openings } = await import("../../agents/page/host-live.ts"), { metAs } = await import("./hosts.ts"), { AccountHosts } = await import("./account-hosts.ts");

const home = tempHome(), port = await freePort(), relayUrl = `ws://127.0.0.1:${port}`, relay = startRelay({ origin: relayUrl, port, admit: openAdmission });
const site = "https://sagebrush.test", of = { site, account: "a".repeat(26), generation: "g".repeat(26) };
process.env.SHELL = "/bin/sh";
const start = (dir) => {
  const H = startHost({ dir: join(home, dir), name: dir, home, work: join(home, `${dir}-work`), port: 0, origins: [], site, relay: { url: relayUrl, token: "t".repeat(32) }, given: { claude: null, codex: null }, log: () => {} }), T = H.transport, id = T.keys.id, key = T.keys.noise.raw;
  return { H, T, id, key, record: { id, name: dir, key: b64u(key), relay: relayUrl, port: T.loopbackPort, paired: 1 } };
};
/** A browser: its place in the account, and its key for hosts. */
const browser = (name) => { const s = signer(randomBytes(32)); return { name, place: name, pub: b64u(s.pub), sign: s.sign, device: newDevice() }; };
const says = (h, b, channel) => ({ of, key: b.pub, sig: b.sign(channelText(of, { id: h.id, key: b64u(h.key) }, channel, b.pub, "browser")) });
/** `b` comes to `h`: by the relay with a token of its own, or `here`, at the host's port. `mute`: it doesn't say who it is */
const come = async (h, b, { code = false, here = false, mute = false } = {}) => {
  const r = await pairedClient({ ...(here ? { url: `ws://127.0.0.1:${h.T.loopbackPort}/sagebrush` } : { url: `${relayUrl}/v1/connect?host=${h.id}`, token: `${b.name}-token`.padEnd(32, "x") }), hostId: h.id, hostKey: h.key, device: b.device, yes: h.T }, { name: b.name, ...(code ? { code: h.T.pairing().code } : {}), ...(mute ? {} : { identity: says(h, b, keyOf(b.device)) }) });
  return { c: r.client, in: !!r.reply?.result, why: r.reply?.error?.data?.reason ?? r.reply?.error?.message ?? r.failed };
};

// ---- this browser's page: its connections, and what it knows of the account's browsers
const me = browser("Desk"), people = [me], gone = new Set();
const F = { ready: true, follows: true, older: new Set(), list: { hosts: [] }, identity: async (r, channel) => says({ id: r.id, key: Buffer.from(r.key, "base64url") }, me, b64u(channel)), accepted() {}, heard() {}, unheard() {}, voucherFor: () => null, removedKeys: () => [...gone].map((b) => b.pub), alone: () => [], adder: () => null, onChange() {}, connect(c) { this.conns = c; } };
follow(F);
const mine = Object.assign(Object.create(AccountHosts.prototype), { o: { account: of.account }, list: null, conns: F.conns, codes: new Map(), refuses: new Set(), wrote: async () => true });
const hosts = [];
Object.defineProperty(mine, "hosts", { get: () => hosts.map((h) => h.record) });
Object.defineProperty(mine, "devices", { get: () => people.map((b) => ({ id: b.place, name: b.name, key: b.pub, removed: gone.has(b), kind: "browser" })) });
mine.browser = (id) => mine.devices.find((x) => x.id === id);
/** …connected to `h`. */
const connect = async (h, o) => {
  const r = await come(h, me, o), L = linkOf(h.record);
  if (!r.in) return r;
  if (!hosts.includes(h)) hosts.push(h);
  metAs.set(r.c, { channel: me.device.raw, said: true });
  L.client = r.c; L.identities = true;
  for (const f of openings) f(L);
  return r;
};
const remove = async (b) => { gone.add(b); return mine.removed([b.place]); }, at = async (h) => (await mine.paired()).find((x) => x.host === h.id), names = (x) => x.ones.map((d) => d.name).join();
const terminal = async (h, c, id, cwd) => { const r = await c.call("term.open", { id, cols: 80, rows: 24, ...(cwd ? { cwd } : {}) }); if (r.error) throw new Error(J(r)); return r; };

try {
  const lab = start("lab"); await sleep(300);
  const laptop = browser("Laptop"), second = browser("Second"), old = browser("Old one"); people.push(laptop);
  // (the old one was there first, before anybody said who they are)
  const o = await come(lab, old, { code: true, mute: true }), first = await connect(lab, { code: true }), l = await come(lab, laptop, { code: true });
  ok(o.in && first.in && l.in, "three browsers paired with the host, over the relay, each with a token of its own", [o.why, first.why, l.why]);
  const asked = await l.c.call("device.add", { key: keyOf(second.device), name: "Second" });
  await l.c.call("device.add", { key: keyOf(second.device), confirm: asked.result?.fingerprint, name: "Second" });
  const s = await come(lab, second, { mute: true });
  ok(s.in, "the laptop lets in a second browser there", [asked, s.why]);
  await terminal(lab, l.c, "t-laptop", home); await terminal(lab, first.c, "t-mine", home);
  const running = async () => (await first.c.call("term.list", {})).result?.terminals.map((t) => t.id).sort().join(), before = await running();
  const was = await at(lab), by = (d) => mine.codeAt(lab.id, d.by)?.name ?? null;
  ok(was.on && !was.refuses && J(was.ones.map((d) => [d.name, d.whose, d.current]).sort()) === J([["Desk", "yours", true], ["Laptop", "yours", false], ["Old one", "unnamed", false], ["Second", "unnamed", false]]) && by(was.ones.find((d) => d.name === "Second")) === "Laptop", "whom it lets in, by its own answer: with who let each in, and which never said whose they are", was);

  // ---- the laptop is removed in the account
  const said = await remove(laptop), end = await within(l.c.closed), left = await at(lab);
  ok(end.code === 4403 && before === "t-laptop,t-mine" && await until(async () => (await running()) === "t-mine", 5000).then(() => true, () => false), "removed: the laptop's connection ends at once and so does the terminal that it opened; this browser's goes on", [end, before, await running()]);
  const again = [await come(lab, laptop), await come(lab, laptop, { here: true }), await come(lab, { ...laptop, device: newDevice() }), await come(lab, { ...laptop, device: newDevice() }, { here: true })];
  ok(again.every((r) => !r.in && r.why), "…it doesn't come in again: with the token it had, at the host's own port, with its key or a new one", again.map((r) => r.why));
  ok(!left.ones.some((d) => d.name === "Laptop") && names(left).split(",").sort().join() === "Desk,Old one,Second" && by(left.ones.find((d) => d.name === "Second")) === "Laptop", "…what it let in is still there, and still named as let in by it", left);
  ok(!left.refuses && !said.some((x) => /doesn't let it in any more/.test(x.text)) && /may still know it from before/.test(J(said)), "…while the host has browsers that never said whose they are, it isn't said to have let go of it", [left.refuses, said]);
  const both = [await mine.endAt(lab.id, keyOf(second.device)), await mine.endAt(lab.id, keyOf(old.device))], ends = [await within(s.c.closed), await within(o.c.closed)];
  ok(both.join() === "removed,removed" && ends.every((e) => e.code === 4403) && !(await come(lab, second, { mute: true })).in && !(await come(lab, old, { mute: true })).in, "Remove by its key: the second one, and the one paired before the account had keys, are out by the host's own answer", [both, ends]);
  ok((await mine.endAt(lab.id, keyOf(old.device))) === "no" && names(await at(lab)) === "Desk", "…asked once more, it answers that it has none such, which isn't said to be a removal");
  const now = await remove(laptop), last = await at(lab);
  ok(last.refuses && /answered that it doesn't let it in any more/.test(J(now)), "…and now the host answers that it lets none of those in", [last.refuses, now]);

  // ---- one that is paired before the account had keys is the laptop itself
  const den = start("den"); await sleep(300);
  const lost = browser("Lost"); people.push(lost);
  const x = await come(den, lost, { code: true, mute: true }); await connect(den, { code: true });
  const told = await remove(lost), still = (await at(den));
  ok(x.in && !x.c.closeInfo && !still.refuses && still.ones.find((d) => d.name === "Lost")?.whose === "unnamed" && !/den[^.]*doesn't let it in/.test(J(told)), "a laptop paired before the account had keys: removed in the account, it's still in, and nothing says that it isn't", [told, still]);
  ok((await mine.endAt(den.id, still.ones.find((d) => d.name === "Lost").key)) === "removed" && (await within(x.c.closed)).code === 4403 && !(await come(den, lost, { mute: true })).in, "…Remove there, and it's out");

  // ---- removed while the host is off
  const phone = browser("Phone"); people.push(phone);
  const p = await come(den, phone, { code: true }); ok(p.in, "another browser, paired there", p.why);
  den.H.stop(); await until(() => linkOf(den.record).client.closeInfo); linkOf(den.record).client = null;
  const off = await remove(phone), away = await at(den);
  ok(!away.on && !away.refuses && away.ones.length === 0 && /den isn't connected, and still lets it in/.test(J(off)), "the host is off: it's said to be away, and not to have removed anybody", [off, away]);
  const back = start("den"); hosts.splice(hosts.indexOf(den), 1); await sleep(300);
  const known = await come(back, phone); await connect(back);
  const out = await within(known.c.closed);
  ok(known.in && out.code === 4403 && !(await come(back, phone)).in && (await until(async () => !(await at(back)).ones.some((d) => d.name === "Phone"), 5000).then(() => true, () => false)), "…back, it still lets it in till this browser reaches it, and then no more", [known.why, out]);
  back.H.stop(); lab.H.stop();
} catch (e) { ok(false, "the test ran to its end: " + (e?.stack ?? e)); }
relay.stop?.(); rmSync(home, { recursive: true, force: true });
done();
