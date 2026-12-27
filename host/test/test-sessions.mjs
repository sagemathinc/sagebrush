// Device-bound sessions (host/src/sessions.ts), with a clock of the suite's own: the pairing code (single use, expiry,
// lockout after wrong tries), device.add's two steps (a request, then a confirmation with the fingerprint; never one
// alone), device.remove (refused from then on), the idle limit and last use, the cap, and the versioned file (0600),
// the prototype's migrated.
//   bun host/test/test-sessions.mjs
// ci: checks.1 order=59 runner=bun
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DeviceError, fingerprint, Sessions } from "../src/sessions.ts";
import { b64u } from "../src/relay/wire.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("sessions");
const home = tempHome();
let t = 1_000_000;
const now = () => t;
const key = () => b64u(crypto.getRandomValues(new Uint8Array(32)));
const events = [];
let n = 0;
const S = (o = {}) => new Sessions({ path: join(home, `s${++n}.json`), now, onChange: (e) => events.push(e), ...o });
const throws = (f, re, what) => { let e = null; try { f(); } catch (x) { e = x; } ok(e instanceof DeviceError && re.test(e.message), what, e?.message); };

// ---- the pairing code
{
  const s = S();
  const a = key(), b = key();
  const unknown = s.hello(a, { kind: "browser" });
  ok(!unknown.ok && unknown.reason === "unknown" && unknown.fingerprint === fingerprint(a), "an unknown key without a code: refused, with its fingerprint to show", unknown);
  const none = s.hello(a, { kind: "browser", code: "ANYTHING" });
  ok(!none.ok && none.reason === "no-code", "a code when none is open: refused");
  const { code, expires } = s.newCode();
  ok(/^[A-Z2-7]{26}$/.test(code) && expires === t + 5 * 60_000 && s.pairing().state === "open", "a code: 128 random bits in base32, for 5 minutes");
  const r = s.hello(a, { kind: "cli", code: code.toLowerCase().replace(/(.{4})/g, "$1-") });
  ok(r.ok && r.paired === "new" && r.device.via === "pair" && r.device.kind === "cli", "the code (case and dashes aside): paired, with the kind it said", r);
  ok(events.some((e) => e.type === "added" && e.device.key === a), "a new device is announced (onChange)");
  const again = s.hello(b, { kind: "browser", code });
  ok(!again.ok && again.reason === "no-code" && s.pairing().state === "none", "single use: the same code for another key is refused", again);
  ok(s.hello(a, { kind: "cli" }).paired === "known", "the paired key, later, with no code: known");
  const k = s.hello(a, { kind: "browser" });
  ok(!k.ok && k.reason === "kind", "the same key saying another kind: refused");

  s.newCode();
  t += 5 * 60_000 + 1;
  const late = s.hello(b, { kind: "browser", code: "X" });
  ok(!late.ok && late.reason === "expired", "a code after its 5 minutes: expired", late);
  ok([none, again, late].every((x) => /`~\/\.sagebrush-host\/bin\/current pair`/.test(x.message)), "a link that's used, expired or replaced: the refusal names the command that makes a new one", [none, again, late].map((x) => x.message));
  const { code: c2 } = s.newCode();
  t += 5 * 60_000 + 1;
  ok(!s.hello(b, { kind: "browser", code: c2 }).ok, "…even the right one");

  const { code: c3 } = s.newCode();
  for (let i = 0; i < 4; i++) ok(s.hello(key(), { kind: "browser", code: "WRONG" + i }).reason === "bad-code", `wrong code ${i + 1}: refused`);
  const fifth = s.hello(key(), { kind: "browser", code: "WRONG5" });
  ok(fifth.reason === "locked" && s.pairing().state === "locked" && events.some((e) => e.type === "locked"), "the fifth wrong code (any keys): pairing locks", fifth);
  ok(s.hello(b, { kind: "browser", code: c3 }).reason === "locked", "locked: even the right code is refused now");
  const { code: c4 } = s.newCode();
  ok(s.pairing().state === "open" && s.hello(b, { kind: "browser", code: c4 }).ok, "a new code, made on the host, lifts the lock");
  s.newCode();
  ok(s.hello(key(), { kind: "browser", code: "WRONG" }).reason === "bad-code" && s.pairing().state === "open", "…and starts the count of wrong tries over (one wrong try after a lock doesn't lock again)");
}

// ---- device.add: a request, then the person's confirmation with the fingerprint
{
  const s = S();
  const a = key(), b = key(), c = key(), stranger = key();
  s.hello(a, { kind: "browser", code: s.newCode().code });
  throws(() => s.requestAdd(stranger, b), /only a device this host knows/, "a key that isn't a device can't ask to add one");
  throws(() => s.confirmAdd(a, b, fingerprint(b)), /no request/, "a confirmation with no request before it: refused (never one step)");
  ok(!s.hello(b, { kind: "browser" }).ok, "…and the new key isn't let in");
  const req = s.requestAdd(a, b, { name: "laptop", kind: "app" });
  ok(req.fingerprint === fingerprint(b) && /^[A-Z2-7]{4}(-[A-Z2-7]{4}){3}$/.test(req.fingerprint) && req.expires === t + 10 * 60_000, "a request: the new key's fingerprint, to compare with the new device's screen", req);
  const before = s.hello(b, { kind: "app" });
  ok(!before.ok && before.reason === "unknown", "requested but not confirmed: the new device is still refused (never auto-accepted)", before);
  ok(s.list().waiting.some((w) => w.key === b && w.fingerprint === req.fingerprint), "it shows as waiting in the list");
  throws(() => s.confirmAdd(a, b, fingerprint(c)), /isn't the new device's/, "a confirmation with another fingerprint: refused");
  throws(() => s.confirmAdd(a, b, req.fingerprint), /no request/, "…and the request is dropped: it can't be retried until asked again");
  s.requestAdd(a, b, { name: "laptop", kind: "app" });
  const dev = s.confirmAdd(a, b, req.fingerprint.toLowerCase());
  ok(dev.via === "device" && dev.kind === "app" && dev.name === "laptop" && dev.addedBy === fingerprint(a), "requested, then confirmed with its fingerprint: added, and by whom", dev);
  ok(s.hello(b, { kind: "app" }).paired === "known", "the added device says hello: known");
  s.requestAdd(a, c);
  t += 10 * 60_000 + 1;
  throws(() => s.confirmAdd(a, c, fingerprint(c)), /no request/, "a confirmation after the request's 10 minutes: refused");
  throws(() => s.requestAdd(a, b), /already/, "a device already added can't be requested again");
  throws(() => s.requestAdd(a, "short"), /32 bytes/, "a key that isn't 32 bytes of base64url: refused");
  throws(() => s.requestAdd(a, b64u(new Uint8Array(32))), /32 bytes/, "an all-zero key: refused");
}

// ---- a request to add belongs to the device that asked
{
  const s = S();
  const a = key(), b = key(), nw = key();
  s.hello(a, { kind: "browser", code: s.newCode().code });
  s.hello(b, { kind: "cli", code: s.newCode().code });
  const req = s.requestAdd(a, nw, { name: "phone", kind: "app" });
  throws(() => s.confirmAdd(b, nw, req.fingerprint), /only the device that asked/, "another paired device can't confirm a request it didn't make");
  ok(s.list().waiting.some((w) => w.key === nw), "…and the request stays, for the device that asked");
  throws(() => s.requestAdd(b, nw, { name: "evil", kind: "cli" }), /another device already asked/, "another device asking for the same key while it waits: refused");
  const w = s.list().waiting.find((x) => x.key === nw);
  ok(w && w.name === "phone" && w.kind === "app", "…and the first request keeps its name and kind", w);
  t += 60_000;
  const re = s.requestAdd(a, nw, { name: "phone 2", kind: "app" });
  ok(re.expires === t + 10 * 60_000, "the device that asked may ask again: a fresh 10 minutes");
  const dev = s.confirmAdd(a, nw, req.fingerprint);
  ok(dev.name === "phone 2" && dev.addedBy === fingerprint(a), "…and confirms it: added, by that device", dev);
  const nw2 = key();
  s.requestAdd(a, nw2);
  t += 10 * 60_000 + 1;
  s.requestAdd(b, nw2);
  ok(s.list().waiting.some((x) => x.key === nw2), "once the first request has expired, another device may ask");
}

// ---- device.remove, the idle limit, last use, the cap
{
  const s = S({ maxDevices: 3 });
  const a = key(), b = key();
  s.hello(a, { kind: "browser", code: s.newCode().code });
  s.hello(b, { kind: "browser", code: s.newCode().code });
  ok(s.remove(a, b) === true && events.some((e) => e.type === "removed" && e.key === b), "device.remove: forgotten, and announced (the transport ends its connections)");
  ok(s.allowed(b) === null, "a removed device's next call is refused");
  ok(s.hello(b, { kind: "browser" }).reason === "removed", "its hello is refused");
  ok(s.hello(b, { kind: "browser", code: s.newCode().code }).reason === "removed", "a removed key can't pair again, even with the code");
  throws(() => s.requestAdd(a, b), /removed/, "…nor be added again");
  throws(() => s.remove(b, a), /only a device this host knows/, "a removed device can't remove others");

  const c = key();
  t += 1000;
  s.hello(c, { kind: "browser", code: s.newCode().code });
  const usedAt = t;
  t += 60_000;
  s.allowed(c);
  ok(s.list().devices.find((d) => d.key === c).lastUsed === usedAt + 60_000, "each device's last use: noted on every call, shown in the list");
  t += 90 * 86400_000 + 1;
  ok(s.allowed(c) === null && s.allowed(a) === null, "unused for longer than the idle limit (90 days): refused");
  const idle = s.hello(c, { kind: "browser" });
  ok(!idle.ok && idle.reason === "unknown" && !s.list().devices.length, "…let go: it pairs again with the code", idle);
  ok(s.hello(c, { kind: "browser", code: s.newCode().code }).ok, "…and it can");

  const full = S({ maxDevices: 1 });
  full.hello(key(), { kind: "browser", code: full.newCode().code });
  const { code } = full.newCode();
  const f = full.hello(key(), { kind: "browser", code });
  ok(!f.ok && f.reason === "full" && full.pairing().state === "open", "at the cap: refused, saying why; the code stays usable", f);
}

// ---- what each operation answers is what list() would show then: idle devices and expired requests go first
{
  // (the cap counts only devices still kept: 40 let go as idle leave room, with no list() before)
  const s = S({ maxDevices: 40 });
  let paired = 0;
  for (let i = 0; i < 40; i++) if (s.hello(key(), { kind: "browser", code: s.newCode().code }).ok) paired++;
  ok(paired === 40 && s.hello(key(), { kind: "browser", code: s.newCode().code }).reason === "full", "(40 devices paired: the cap)");
  t += 91 * 86400_000;
  const r = s.hello(key(), { kind: "browser", code: s.newCode().code });
  ok(r.ok && r.paired === "new" && s.list().devices.length === 1, "at the cap, 91 days later: the idle ones are let go first, so a fresh code pairs (no list() needed before)", r);

  // (device.add of a key whose device went idle: waiting, as for any new key)
  const s2 = S();
  const a = key(), b = key();
  s2.hello(a, { kind: "browser", code: s2.newCode().code });
  s2.hello(b, { kind: "browser", code: s2.newCode().code });
  t += 91 * 86400_000;
  s2.hello(a, { kind: "browser", code: s2.newCode().code });
  let w = null; try { w = s2.requestAdd(a, b); } catch (e) { w = e; }
  ok(w?.fingerprint === fingerprint(b), "device.add of a device let go as idle: waiting (not 'already one of this host's'), with no list() before", w?.message ?? w);

  // (device.remove of a request past its 10 minutes: false, the same before and after a list())
  const c = key(), d = key();
  s2.requestAdd(a, c);
  t += 11 * 60_000;
  ok(s2.remove(a, c) === false, "device.remove of a request expired 11 minutes ago: false, before any list()");
  s2.requestAdd(a, d);
  t += 11 * 60_000;
  s2.list();
  ok(s2.remove(a, d) === false, "…and the same after one");
}

// ---- a change is in memory only once its file is written
{
  const { mkdirSync, renameSync } = await import("node:fs");
  const dir = join(home, "gone"), path = join(dir, "s.json");
  mkdirSync(dir);
  const s = new Sessions({ path, now });
  const a = key(), b = key(), c = key();
  s.hello(a, { kind: "browser", code: s.newCode().code });
  const req = s.requestAdd(a, b);
  renameSync(dir, dir + ".away");
  let e = null; try { s.confirmAdd(a, b, req.fingerprint); } catch (x) { e = x; }
  renameSync(dir + ".away", dir);
  ok(e && !(e instanceof DeviceError) && s.list().devices.length === 1 && s.hello(b, { kind: "browser" }).reason === "unknown", "device.add confirmed while the state folder can't be written: an error, and the devices in memory as before", e?.message);
  ok(s.list().waiting.some((x) => x.key === b), "…the request still waiting, so the person can confirm again");
  const { code } = s.newCode();
  renameSync(dir, dir + ".away");
  const p = (() => { try { return s.hello(c, { kind: "browser", code }); } catch (x) { return x; } })();
  renameSync(dir + ".away", dir);
  ok(p instanceof Error && s.list().devices.length === 1 && s.pairing().state === "open", "pairing while it can't be written: an error, nothing added, and the code not used up", p?.message);
  renameSync(dir, dir + ".away");
  const r = (() => { try { return s.remove(a, a); } catch (x) { return x; } })();
  renameSync(dir + ".away", dir);
  ok(r instanceof Error && s.allowed(a) !== null, "device.remove while it can't be written: an error, and the device still allowed", r?.message);
  s.confirmAdd(a, b, req.fingerprint);
  const disk = JSON.parse(readFileSync(path, "utf8")).data.devices.map((x) => x.key).sort();
  ok(JSON.stringify(disk) === JSON.stringify([a, b].sort()), "a later write carries only what succeeded (the failed changes never reach the file)", disk);
}

// ---- the defaults: one table (defaults.ts), the one every part uses
{
  const { DEFAULTS } = await import("../src/defaults.ts");
  const { DEFAULT_LIMITS } = await import("../src/relay/relay.ts");
  const o = new Sessions({ path: join(home, "defaults.json") }).o;
  ok(o.codeTtlMs === DEFAULTS.codeTtlMs && o.maxWrongCodes === DEFAULTS.maxWrongCodes && o.deviceIdleMs === DEFAULTS.deviceIdleMs && o.addTtlMs === DEFAULTS.addTtlMs && o.maxDevices === DEFAULTS.maxDevices, "sessions take their defaults from the table");
  ok(JSON.stringify(DEFAULT_LIMITS) === JSON.stringify(DEFAULTS.relay), "the relay's limits are the table's");
  ok(DEFAULTS.codeTtlMs === 5 * 60_000 && DEFAULTS.maxWrongCodes === 5 && DEFAULTS.deviceIdleMs === 90 * 86400_000 && DEFAULTS.connIdleMs === 30 * 60_000 && DEFAULTS.relay.pipeIdleMs === 10 * 60_000, "the decided values: a 5-minute code, 5 wrong tries, 90 days idle, 30 minutes per connection, 10 per relay pipe");
}

// ---- the file
{
  const path = join(home, "f.json");
  const s = new Sessions({ path, now });
  const a = key();
  s.hello(a, { kind: "browser", name: "phone", code: s.newCode().code });
  const j = JSON.parse(readFileSync(path, "utf8"));
  ok(j.v === 1 && j.data.devices[0].key === a && (statSync(path).mode & 0o777) === 0o600, "sessions.json: versioned ({v: 1, data}), mode 0600", j);
  ok(new Sessions({ path, now }).hello(a, { kind: "browser" }).paired === "known", "read back by a restarted host: still known");
  const proto = join(home, "proto.json");
  const p1 = key(), p2 = key(), p3 = key();
  writeFileSync(proto, JSON.stringify([
    "0".repeat(64),
    { h: "1".repeat(64), dev: p1, via: "pair", at: t - 1000, seen: t - 10 },
    { h: "2".repeat(64), dev: p2, via: "device", at: t - 1000 },
    { h: "3".repeat(64), via: "pair", at: t },
    { h: "4".repeat(64), dev: p3, peerHost: { id: "x", name: "y" } },
  ]));
  const m = new Sessions({ path: proto, now });
  const l = m.list().devices;
  ok(l.length === 1 && l[0].key === p1 && l[0].lastUsed === t - 10 && JSON.parse(readFileSync(proto, "utf8")).v === 1, "the prototype's sessions: only ones paired with the code from a device key carry over (no key, added unchecked or a peer host: pair again)", l);
  writeFileSync(proto, JSON.stringify({ v: 2, data: {} }));
  let e = null; try { new Sessions({ path: proto, now }); } catch (x) { e = x; }
  ok(e && /newer host/.test(e.message), "a newer host's file: refused");
}
// ---- a stored device record is checked field by field: any one bad field and the file is refused, never half-read
{
  const good = { key: key(), kind: "cli", name: "laptop", via: "pair", added: t, lastUsed: t };
  const write = (d) => { const p = join(home, `bad-${++n}.json`); writeFileSync(p, JSON.stringify({ v: 1, data: { devices: [d], removed: [] } })); return p; };
  ok(new Sessions({ path: write(good), now }).list().devices.length === 1, "a well-formed stored device: read");
  { const k = (c) => `B${c.repeat(86)}`, f = new Sessions({ path: write({ ...good, signer: k("a"), before: [k("b")] }), now }).signersEver(); ok(f.includes(k("a")) && f.includes(k("b")), "a file from before the host kept every signing key it had: those its devices have and had are known at once", f); }
  ok(new Sessions({ path: write({ ...good, addedBy: "phone" }), now }).list().devices.length === 1, "with addedBy (a string): read");
  { let r = null; try { r = new Sessions({ path: write({ ...good, name: "x".repeat(80) }), now }).list().devices.length; } catch (x) { r = x.message; } ok(r === 1, "a name of exactly 80 characters: read", r); }
  for (const [what, d] of [
    ["a key that isn't 32 bytes of base64url", { ...good, key: "short" }],
    ["a kind that isn't a client kind", { ...good, kind: "host" }],
    ["a name that isn't a string", { ...good, name: 7 }],
    ["a name that's an array", { ...good, name: [] }],
    ["a name over 80 characters", { ...good, name: "x".repeat(81) }],
    ["a via that's neither pair nor device", { ...good, via: "relay" }],
    ["an added time that isn't a safe integer", { ...good, added: 1.5 }],
    ["a last use that isn't a safe integer", { ...good, lastUsed: "now" }],
    ["an added time past the safe integers", { ...good, added: 2 ** 53 }],
    ["a last use past the safe integers", { ...good, lastUsed: 2 ** 53 }],
    ["a last use that isn't an integer", { ...good, lastUsed: 1000.1 }],
    ["an addedBy that isn't a string", { ...good, addedBy: 3 }],
    ["null", null],
  ]) {
    let e = null; try { new Sessions({ path: write(d), now }); } catch (x) { e = x; }
    ok(e && /devices/.test(e.message), `a stored device with ${what}: the file is refused`, e?.message);
  }
}
done();
