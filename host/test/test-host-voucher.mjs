// ci: checks.1 order=59 runner=bun
// A browser's identity at a host, and the vouchers by which one browser lets another in (host/src/link/vouch.ts,
// sessions.ts, verbs/device.ts): what each signature is bound to, who may vouch and for whom, how old a voucher may be,
// what is refused for good and what the host's own code lets in again, a new channel key in the old one's place, and
// what a host or a page from before this makes of it. First on the sessions alone, with a clock of the suite's own;
// then through a real host's channel.
//   bun host/test/test-host-voucher.mjs
import { randomBytes } from "node:crypto";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { checkPublicKey } from "../../web/workspace/fleet/core/ed25519.mjs";
import { parse, signedBytes, TYPES } from "../../web/workspace/e2e/core/envelope.mjs";
import { browserCode } from "../../web/workspace/hostlink/device-code.ts";
import { LABELS } from "../../web/workspace/e2e/labels.ts";
import { AccountLists, LIST_MAX } from "../src/link/account-lists.ts";
import { CHANNEL_LABEL, channelText, FOLDERS_YES_LABEL, folderYesList, foldersYesText, readIdentity, readVoucher, VOUCHER_LABEL, voucherText } from "../src/link/vouch.ts";
import { ERR } from "../src/protocol.ts";
import { b32lower, b64u, signer, unb64u, verifySig } from "../src/relay/wire.ts";
import { accountOf, DeviceError, fingerprint, Sessions } from "../src/sessions.ts";
import { startTransport } from "../src/transport.ts";
import { ownEntries } from "../src/release/own.ts";
import { VerbTable } from "../src/verbs.ts";
import { connectClient, keyOf, newDevice, pairedClient } from "./client.mjs";
import { account, id26 } from "./account-kit.mjs";
import { check, freePort, tempHome, until } from "./kit.mjs";
import { sleep, watchdog } from "./relay-kit.mjs";

const c0 = check("host-voucher");
const ok = watchdog(c0.ok), done = c0.done;
const home = tempHome(), DAY = 86_400_000;
let t = 1_800_000_000_000, n = 0;
const now = () => t;
const key = () => b64u(randomBytes(32));
const hostOf = () => ({ id: b32lower(randomBytes(20)).slice(0, 26), key: key() });
const H = hostOf(), OF = { site: "https://sagebrush.space", account: id26(), generation: key() };
const events = [];
const S = (o = {}) => new Sessions({ path: join(home, `s${++n}.json`), now, host: H, onChange: (e) => events.push(e), ...o });
const browser = (name = "a browser") => { const s = signer(randomBytes(32)); return { name, id: b64u(s.pub), sign: s.sign }; };
/** What browser `b` says at hello with the channel key `ch`. */
const says = (b, ch, { of = OF, host = H, kind = "browser", voucher } = {}) => ({ of, key: b.id, sig: b.sign(channelText(of, host, ch, b.id, kind)), ...(voucher ? { voucher } : {}) });
/** A voucher by `a` for `b`; `o` changes what it says before it's signed. */
const vouch = (a, b, o = {}) => { const v = { of: OF, host: H.id, hostKey: H.key, identity: b.id, kind: "browser", name: b.name, by: a.id, at: t, ...o }; return { ...v, sig: a.sign(voucherText(v)) }; };
/** `b` paired with `s` by its code; its channel key. */
const pair = (s, b, kind = "browser") => { const ch = key(); const r = s.hello(ch, { kind, code: s.newCode().code, identity: says(b, ch, { kind }) }); if (!r.ok) throw new Error(r.message); if (r.device.unanswered) s.answerHere(ch); return ch; };
const enter = (s, b, voucher, o = {}) => { const ch = o.ch ?? key(); return { ch, ...s.hello(ch, { kind: o.kind ?? "browser", name: "what it calls itself", identity: says(b, ch, { kind: o.kind, of: o.of, voucher }) }) }; };
const throws = (f, re, what) => { let e = null; try { f(); } catch (x) { e = x; } ok(e instanceof DeviceError && re.test(e.message), what, e?.message); };
/** the key a browser has now */
const byKey = (s, b) => s.list().devices.find((d) => d.identity === b.id)?.key;
const refused = (r, reason, what) => ok(r.ok === false && r.reason === reason, what, r.reason ?? r);

// ---- the voucher: good, and every way it isn't
{
  const s = S(), A = browser("A"), B = browser("Firefox on Linux"), chA = pair(s, A);
  ok(s.list().devices[0].identity === A.id, "paired with the code and an identity: kept with the device");
  events.length = 0;
  const v = vouch(A, B), r = enter(s, B, v);
  ok(r.ok && r.paired === "new" && r.device.via === "device" && r.device.name === "Firefox on Linux" && r.device.identity === B.id && r.device.letInBy === A.id && r.device.addedBy === fingerprint(chA),
    "a voucher from a browser the host knows: let in, by the name in the voucher, and by whom", r);
  ok(events.length === 1 && events[0].type === "added" && s.allowed(r.ch) !== null, "…announced as any new device, and it may call");
  const C = browser("C");
  refused(enter(s, C), "unknown", "an identity nobody vouched for: refused as any unknown device");
  for (const [what, o] of [["another host's id", { host: hostOf().id }], ["another host's key", { hostKey: key() }], ["another browser", { identity: browser().id }], ["another kind of client", { kind: "app" }]])
    refused(enter(s, C, vouch(A, C, o)), "voucher", `a voucher for ${what}, rightly signed: refused`);
  refused(enter(s, C, vouch(browser("a stranger"), C)), "voucher", "signed by a browser the host doesn't know: refused");
  refused(enter(s, C, vouch(C, C)), "voucher", "signed by the new browser itself: refused");
  refused(enter(s, C, { ...vouch(browser(), C), by: A.id }), "voucher", "in a known browser's name, signed by another: refused");
  const good = vouch(A, C);
  const other = (x) => (x[5] === "A" ? `${x.slice(0, 5)}B${x.slice(6)}` : `${x.slice(0, 5)}A${x.slice(6)}`);
  for (const f of ["name", "at", "sig"]) refused(enter(s, C, { ...good, [f]: f === "at" ? good.at - 1 : f === "name" ? "D" : other(good.sig) }), "voucher", `its ${f} changed after it was signed: refused`);
  ok(enter(s, C, good).ok, "(the same voucher as it was signed: let in)");
}
// ---- its age, by the host's clock
{
  const s = S(), A = browser(), B = browser(), C = browser();
  let chA = pair(s, A);
  const v = vouch(A, B), late = vouch(A, C);
  t += 14 * DAY;
  s.allowed(chA);
  ok(enter(s, B, v).ok, "a voucher 14 days old: let in");
  t += 1;
  refused(enter(s, C, late), "voucher-old", "a moment older: refused");
  ok(enter(s, C, vouch(A, C, { at: t + DAY })).ok, "dated a day ahead of the host's clock: let in");
  refused(enter(s, browser(), undefined), "unknown", "(no voucher)");
  const D = browser();
  refused(enter(s, D, vouch(A, D, { at: t + DAY + 1 })), "voucher-old", "dated more than a day ahead: refused");
}
// ---- who has signed counts now, not then
{
  const s = S(), A = browser(), B = browser(), C = browser(), D = browser();
  const chA = pair(s, A), chB = pair(s, B), v = vouch(A, C);
  ok(s.remove(chB, chA) === true, "(the browser that vouched is removed)");
  refused(enter(s, C, v), "voucher", "a voucher from a browser removed since: refused");
  const s2 = S(), a2 = pair(s2, A);
  t += 90 * DAY + 1;
  refused(enter(s2, D, vouch(A, D)), "voucher", "…and from one let go as unused");
  ok(s2.allowed(a2) === null, "(it was let go)");
  const s3 = S({ maxDevices: 2 });
  pair(s3, A); pair(s3, B);
  refused(enter(s3, C, vouch(A, C)), "full", "at the cap: refused, saying so");
  ok(enter(s3, A).ok, "…and a browser it knows still comes back with a new key: it takes no second place");
}
// ---- names of characters that count as two, as the list of devices keeps them
{
  const s = S(), A = browser(), face = "\u{1f600}";
  pair(s, A);
  const names = [face.repeat(40), face.repeat(41), face.repeat(80), `x${face.repeat(79)}`, "x".repeat(80)].map((name) => { const b = browser(name); if (!enter(s, b, vouch(A, b)).ok) throw new Error("not let in"); return s.list().devices.find((d) => d.identity === b.id).name; });
  ok(names.join() === [face.repeat(20), face.repeat(20), face.repeat(20), `x${face.repeat(19)}`, "x".repeat(40)].join(), "a voucher with a long name of emoji: let in, the name cut between two of them", names);
  let again = null, e = null; try { again = new Sessions({ path: s.o.path, now, host: H }); } catch (x) { e = x; }
  ok(again?.list().devices.length === 6 && again.list().devices.slice(1).every((d, i) => d.name === names[i]), "…and the list has them so when it's read again", e?.message);
}
// ---- signed out (device.leave), and in again
{
  const s = S(), A = browser("A"), B = browser("B"), C = browser("C"), D = browser("D"), chA = pair(s, A), chB = pair(s, B);
  const sign1 = b64u(Uint8Array.from([4, ...randomBytes(64)])), sign2 = b64u(Uint8Array.from([4, ...randomBytes(64)]));
  s.setSigner(chB, sign1); s.leave(chB);
  ok(s.allowed(chB) === null && !s.ours(chB) && s.list().left.length === 1, "(signed out: no way in with that key)");
  refused(s.hello(key(), { kind: "browser" }), "unknown", "…nor for a key that doesn't say whose it is");
  ok(enter(s, C, vouch(B, C)).ok, "what it signed for another browser before that still lets that one in");
  events.length = 0;
  const b = enter(s, B);
  ok(b.ok && b.paired === "known" && s.allowed(b.ch) !== null && s.ours(chB) && s.list().left.length === 0 && s.list().devices.length === 3, "signed in again: it's back with a new channel key, once, without a voucher or a link", b);
  ok(events.length === 1 && events[0].type === "added" && events[0].back === true, "…and the others hear of it");
  refused(s.hello(chB, { kind: "browser" }), "removed", "…its old key stays out");
  s.setSigner(b.ch, sign2);
  ok(s.signers().includes(sign2) && s.signersLeft().includes(sign1), "…what it had signed is still the person's");
  s.leave(b.ch);
  ok(s.refuse(chA, [B.id]).removed === 1 && s.list().left.length === 0 && !s.signersLeft().includes(sign2), "removed from the account while it's signed out: gone from the host, with what it had signed");
  refused(enter(s, B), "browser-removed", "…and it doesn't come back by itself");
  refused(enter(s, B, vouch(A, B)), "browser-removed", "…nor with a voucher");
  refused(enter(s, D, vouch(B, D)), "voucher", "…and lets in nobody");
  // (the same through the host's own list, where a browser that left is shown too)
  const d = enter(s, D, vouch(A, D)); s.leave(d.ch); s.remove(chA, d.ch);
  refused(enter(s, D), "browser-removed", "removed from a host's window while it's signed out: refused");
  // (let go as unused is not a sign-out)
  const s2 = S(), x = browser("X"), y = browser("Y"), chX = pair(s2, x);
  t += 60 * DAY; const chY = pair(s2, y); t += 40 * DAY; s2.allowed(chY);
  ok(s2.list().left.length === 1 && s2.allowed(chX) === null, "(one let go as unused)");
  refused(enter(s2, x), "unknown", "…doesn't come back by itself");
  ok(enter(s2, x, vouch(y, x)).ok && s2.list().left.length === 0 && s2.list().devices.length === 2, "…but by a voucher, and is listed once");
  // (nor is one that signed out as long ago as that)
  const s3 = S(), z = browser("Z"), w = browser("W"), v = browser("V"), chZ = pair(s3, z), chW = pair(s3, w);
  s3.leave(chZ);
  t += 60 * DAY; s3.allowed(chW); t += 30 * DAY;
  const at90 = enter(s3, v, vouch(z, v)), z90 = enter(s3, z); s3.leave(z90.ch);
  ok(at90.ok && z90.ok && z90.paired === "known", "signed out 90 days ago: it still comes back by itself, and what it signs still counts", [at90, z90]);
  t += 60 * DAY; s3.allowed(chW); t += 30 * DAY + 1;
  refused(enter(s3, z), "unknown", "a moment longer: it doesn't come back by itself");
  const u = browser("U");
  refused(enter(s3, u, vouch(z, u)), "voucher", "…and lets in nobody");
  ok(enter(s3, z, vouch(w, z)).ok && s3.list().left.every((d) => d.identity !== z.id), "…but by a voucher it's let in, and is listed once");
}
// ---- no older copy of the list comes back over a removal
{
  let over = 0;
  const s = S({ beforeRemove: () => { over++; } }), A = browser(), B = browser(), chA = pair(s, A); pair(s, B);
  s.refuse(chA, [B.id]); const once = over; s.refuse(chA, [B.id]);
  ok(once === 1 && over === 1, "browsers refused for the first time: an update's older copy of the list is let go of first; said again: nothing");
}
// ---- the identity's own signature: this channel key, this host
{
  const s = S(), A = browser(), B = browser(), v = () => vouch(A, B);
  pair(s, A);
  const ch = key(), stolen = says(B, key(), { voucher: v() });
  refused(s.hello(ch, { kind: "browser", identity: stolen }), "identity", "an identity signed for another channel key: refused, whatever the voucher");
  refused(s.hello(ch, { kind: "browser", identity: says(B, ch, { host: hostOf(), voucher: v() }) }), "identity", "…for another host: refused");
  refused(s.hello(ch, { kind: "browser", identity: says(B, ch, { host: { id: H.id, key: key() }, voucher: v() }) }), "identity", "…for this host's id with another key: refused");
  refused(s.hello(ch, { kind: "app", identity: says(B, ch, { voucher: v() }) }), "identity", "…for another kind of client: refused");
  refused(s.hello(ch, { kind: "browser", identity: { ...says(browser(), ch), key: A.id } }), "identity", "a known browser's identity, signed by another: refused");
  refused(s.hello(ch, { kind: "browser", code: s.newCode().code, identity: { ...says(browser(), ch), key: B.id } }), "identity", "…with the host's own code too");
  // (the point of order 1, under which any message has a signature)
  const weak = b64u(Uint8Array.from({ length: 32 }, (_, i) => (i === 0 ? 1 : 0))), sig = b64u(Uint8Array.from({ length: 64 }, (_, i) => (i === 0 ? 1 : 0)));
  refused(s.hello(ch, { kind: "browser", identity: { of: OF, key: weak, sig, voucher: vouch(A, { id: weak, name: "" }) } }), "identity", "a key for which every signature holds: refused");
  ok(new Sessions({ path: join(home, "nohost.json"), now }).hello(ch, { kind: "browser", identity: says(B, ch) }).reason === "identity", "a host that doesn't know its own name takes no identity");
}
// ---- only browsers and the app
{
  const s = S(), A = browser(), M = browser("a machine");
  pair(s, A);
  const cli = key();
  refused(s.hello(cli, { kind: "cli", code: s.newCode().code, identity: { of: OF, key: M.id, sig: M.sign(channelText(OF, H, cli, M.id, "cli")) } }), "identity", "a command-line client has no identity here, though rightly signed");
  for (const kind of ["cli", "host", "vm", "computer", "provisioned", "server", ""]) {
    const v = vouch(A, M, { kind });
    if (readVoucher(v) !== null || readIdentity({ of: OF, key: M.id, sig: "A".repeat(86), voucher: v }) !== null) ok(false, `a voucher for a ${kind || "nameless"} client is no voucher`);
    if (["cli"].includes(kind)) refused(enter(s, M, v), "voucher", "…and past the form it's refused by what it says");
  }
  ok(readVoucher(vouch(A, M)) !== null && readVoucher(vouch(A, M, { kind: "app" })) !== null, "a voucher is for a browser or the app: for a command line, a host, a machine or a server there is none");
  ok(enter(s, M, vouch(A, M, { kind: "app" }), { kind: "app" }).ok, "the app: let in");
}
// ---- its form
{
  const A = browser(), B = browser(), v = vouch(A, B);
  const bad = [null, [], "x", { ...v, more: 1 }, { ...v, at: "1" }, { ...v, at: -1 }, { ...v, at: 1.5 }, { ...v, name: "x".repeat(81) }, { ...v, name: "a\nb" }, { ...v, name: "a\u202eb" }, { ...v, name: "\ud800" }, { ...v, host: "x" }, { ...v, hostKey: `${v.hostKey}=` }, { ...v, sig: v.sig.slice(1) }, { ...v, by: undefined },
    { ...v, of: undefined }, { ...v, of: { ...OF, more: 1 } }, { ...v, of: { ...OF, site: "sagebrush.space" } }, { ...v, of: { ...OF, site: "https://sagebrush.space/x" } }, { ...v, of: { ...OF, account: "x" } }, { ...v, of: { ...OF, generation: "" } }];
  ok(readVoucher(v) && bad.every((x) => readVoucher(x) === null), "a voucher of another form (a field more or less, a name with a line break or a hidden character): none", bad.map((x) => readVoucher(x) === null));
  const id = says(B, key());
  ok(readIdentity(id) && [null, { ...id, more: 1 }, { ...id, sig: "" }, { ...id, key: "x" }, { ...id, of: undefined }, { ...id, voucher: null }, { ...id, voucher: { ...v, more: 1 } }].every((x) => readIdentity(x) === null), "…and an identity likewise");
  const ch = channelText(OF, H, key(), A.id, "browser"), vt = voucherText(v);
  ok(ch.startsWith("sagebrush.e2e.host-channel.v1\n[") && vt.startsWith("sagebrush.e2e.host-voucher.v1\n[") && LABELS.hostChannel === CHANNEL_LABEL && LABELS.hostVoucher === VOUCHER_LABEL, "each text it signs begins with a label of its own, which is in the list of them all");
  const list = folderYesList([{ folder: "/a b", leave: ["z", "B"], agreed: [] }]), y = { of: { site: "s", account: "a", generation: "g" }, host: "h", hostKey: "k", id: "w1", sha: "x", list: "l", by: "b", at: 5, yes: "0".repeat(32), days: 60 };
  ok(list === '[["/a b",["B","z"],[]]]' && foldersYesText(y) === 'sagebrush.e2e.host-folders-yes.v1\n["s","a","g","h","k","w1","x","l","b",5,"00000000000000000000000000000000",60]' && LABELS.hostFoldersYes === FOLDERS_YES_LABEL, "…as does the yes to close folders, byte for byte what the page signs", [list, foldersYesText(y)]);
  // (the exact bytes: another version of the page or the host must sign and check the same)
  const I = "i".repeat(43), of = { site: "https://sagebrush.space", account: "a".repeat(26), generation: "g".repeat(43) }, h = { id: "h".repeat(26), key: "k".repeat(43) };
  ok(channelText(of, h, "c".repeat(43), I, "app") === `sagebrush.e2e.host-channel.v1\n["https://sagebrush.space","${of.account}","${of.generation}","${h.id}","${h.key}","${"c".repeat(43)}","${I}","app"]`
    && voucherText({ of, host: h.id, hostKey: h.key, identity: I, kind: "browser", name: 'Ann\'s "Firefox"', by: "b".repeat(43), at: 1_800_000_000_000 }) === `sagebrush.e2e.host-voucher.v1\n["https://sagebrush.space","${of.account}","${of.generation}","${h.id}","${h.key}","${I}","browser","Ann's \\"Firefox\\"","${"b".repeat(43)}",1800000000000]`, "both texts, byte for byte");
  ok(voucherText({ ...v, name: 'a","b' }) !== voucherText({ ...v, name: "a", by: 'b' }) && JSON.parse(voucherText({ ...v, name: 'a","b' }).split("\n")[1]).length === 10, "no value reads as two");
}
// ---- of one account: the site, the id there, and the key chain's generation
{
  const others = [["another account's", { account: id26() }], ["another site's", { site: "https://dev.sagebrush.space" }], ["another chain's", { generation: key() }]].map(([w, x]) => [w, { ...OF, ...x }]);
  for (const [w, of] of others) {
    const s = S(), A = browser(), B = browser(), chA = pair(s, A);
    refused(enter(s, B, vouch(A, B, { of }), { of }), "voucher", `a browser of ${w}, with a voucher that says so from one that isn't: refused`);
    refused(enter(s, B, vouch(A, B), { of }), "voucher", `…with a voucher for this account: refused`);
    refused(enter(s, B, vouch(A, B, { of })), "voucher", `a browser of this account with a voucher of ${w}: refused`);
    refused(enter(s, A, undefined, { of }), "identity", `a known browser that says it's ${w}: refused, with a new channel key`);
    refused(s.hello(chA, { kind: "browser", identity: says(A, chA, { of }) }), "identity", "…and with its own");
    const X = browser(), chX = key();
    ok(s.hello(chX, { kind: "browser", code: s.newCode().code, identity: says(X, chX, { of }) }).ok && !enter(s, B, vouch(X, B, { of }), { of }).ok && s.answerHere(chX) && enter(s, B, vouch(X, B, { of }), { of }).ok, `(${w} browser, paired by the host's code, lets in its own once the person said yes to it, and not before)`);
    refused(enter(s, browser(), vouch(X, browser())), "voucher", "(but none of this one)");
  }
}
// ---- no signature stands for another
{
  const s = S(), A = browser(), B = browser();
  pair(s, A);
  const ch = key(), v = vouch(A, B), said = says(B, ch);
  refused(s.hello(ch, { kind: "browser", identity: { ...said, sig: vouch(B, B).sig } }), "identity", "a voucher's signature isn't an identity's");
  refused(s.hello(ch, { kind: "browser", identity: { ...said, voucher: { ...v, sig: says(A, ch).sig } } }), "voucher", "an identity's isn't a voucher's");
  const ctx = { aud: OF.site, account: OF.account }, raw = unb64u(A.id, 32);
  checkPublicKey(raw);
  for (const [type, { prefix }] of Object.entries(TYPES)) {
    const who = { kind: "device", id: id26(), alg: "ed25519", key: b64u(randomBytes(16)) }, chain = new TextDecoder().decode(signedBytes(type, who, { ...ctx, op: "add" })), sig = A.sign(chain);
    refused(s.hello(ch, { kind: "browser", identity: { ...said, key: A.id, sig } }), "identity", `a signature under ${prefix} isn't an identity's`);
    refused(s.hello(ch, { kind: "browser", identity: { ...said, voucher: { ...v, sig } } }), "voucher", "…nor a voucher's");
    ok(verifySig(raw, chain, sig) && !verifySig(raw, chain, v.sig) && !verifySig(raw, chain, says(A, ch).sig), "…and neither of these is one of its");
  }
  ok([channelText(OF, H, ch, A.id, "browser"), voucherText(v)].every((x) => { try { parse(new TextEncoder().encode(x), ctx); return false; } catch { return true; } }), "neither text reads as an entry of the key chain");
}
// ---- the same browser with a new channel key: signed out, and in again
{
  const s = S(), A = browser("A"), ch1 = pair(s, A), added = s.list().devices[0].added;
  events.length = 0; t += 1000;
  const r = enter(s, A);
  const l = s.list().devices;
  ok(r.ok && r.paired === "known" && l.length === 1 && l[0].key === r.ch && l[0].added === added && l[0].via === "pair" && l[0].name === "", "a browser the host knows, with a new channel key: known, in its old place, with no voucher or code", l);
  ok(events.length === 1 && events[0].type === "rekeyed" && events[0].was === ch1, "…said to the transport, which ends the old key's connections");
  ok(s.allowed(ch1) === null && s.hello(ch1, { kind: "browser", identity: says(A, ch1) }).reason === "removed", "…and the old key is refused, though its statement still holds");
  ok(s.knows(ch1) && s.knows(r.ch) && !s.knows(key()), "what the old key did here is still this browser's");
  refused(enter(s, A, undefined, { kind: "app" }), "kind", "the same identity as another kind of client: refused");
  let last; for (let i = 0; i < 30; i++) last = enter(s, A).ch;
  ok(s.list().devices[0].was.length === 20 && s.allowed(last) !== null, "of its earlier keys the last 20 are kept");
}
// ---- a browser paired before it said who it is
{
  const s = S(), A = browser(), ch = key();
  s.hello(ch, { kind: "browser", code: s.newCode().code, name: "Chrome" });
  ok(s.list().devices[0].identity === undefined, "(paired by a page from before this)");
  ok(s.hello(ch, { kind: "browser", identity: says(A, ch) }).paired === "known" && s.list().devices[0].identity === A.id, "it says who it is over its own channel: kept, and nothing asked");
  refused(s.hello(ch, { kind: "browser", identity: says(browser(), ch) }), "identity", "from then on it can't say it's another");
  ok(s.hello(ch, { kind: "browser" }).ok, "a hello without an identity: as before");
  const ch2 = key();
  s.hello(ch2, { kind: "browser", code: s.newCode().code });
  events.length = 0;
  ok(s.hello(ch2, { kind: "browser", identity: says(A, ch2) }).ok && s.list().devices.length === 1 && s.list().devices[0].key === ch2 && events[0]?.type === "rekeyed", "the same browser known by two keys: it's one from then on, and the older key ends");
  // (saying who it is for the first time is a use as any other)
  const s2 = S(), old = key(), day0 = t, day = () => (t - day0) / DAY;
  s2.hello(old, { kind: "browser", code: s2.newCode().code });
  t = day0 + 89 * DAY;
  const r = s2.hello(old, { kind: "browser", identity: says(browser(), old) });
  t = day0 + 91 * DAY;
  const l = new Sessions({ path: s2.o.path, now, host: H }).list();
  ok(r.ok && day() === 91 && l.left.length === 0 && l.devices.length === 1 && l.devices[0].lastUsed === day0 + 89 * DAY, "unused for 89 days, it says who it is: that is its last use, also in the file, and it isn't let go two days later", l);
}
// ---- a browser that waits, back with a new channel key: another code, and the same request
{
  const s = S(), A = browser(), ch = key(), shows = (k) => browserCode(H.id, unb64u(k, 32)); pair(s, browser());
  const by = s.list().devices[0].key; s.hello(ch, { kind: "browser", code: s.newCode().code, identity: says(A, ch) });
  s.answer(by, ch, "0000-0000-0000"); const ends = s.asking(s.here(ch)).ends; t += 60_000;
  const ch2 = key(), r = s.hello(ch2, { kind: "browser", identity: says(A, ch2) });
  ok(r.ok && r.device.unanswered && s.asking(r.device).ends === ends && s.answer(by, ch2, shows(ch)).left === 3 && s.answer(by, ch2, shows(ch2)).answered === true && s.allowed(ch2) !== null, "one that waits comes back with a new key: its end and its count go on, its old code is wrong, its new one right", r);
}
// ---- how often it may ask goes by who it is, over new keys and new codes; removed, a new key of the same browser is refused
{
  const s = S(), A = browser(), MIN = 60_000, ks = [key(), key(), key(), key()], code = () => s.newCode().code; pair(s, browser());
  const by = s.list().devices[0].key; s.hello(ks[0], { kind: "browser", code: code() });
  s.identify(ks[0], says(A, ks[0])); t += 10 * MIN; s.askAgain(ks[0]);
  s.remove(by, ks[0]);
  let no; try { s.askAgain(ks[0]); } catch (e) { no = e.message; }
  ok(/only a device that computer knows/.test(no) && s.hello(ks[1], { kind: "browser", identity: says(A, ks[1]) }).reason === "browser-removed", "removed while it waited: it can't ask, nor can the same browser with a new key", no);
  const r = s.hello(ks[1], { kind: "browser", code: code(), identity: says(A, ks[1]) }); t += 10 * MIN;
  ok(r.ok && r.device.unanswered && s.asking(s.here(ks[1])).over === "asked", "by a new link it asks once more: its third request today, though its key is new", s.asking(s.here(ks[1])));
  s.remove(by, ks[1]); const r2 = s.hello(ks[2], { kind: "browser", code: code(), identity: says(A, ks[2]) });
  ok(r2.ok && s.asking(r2.device).over === "asked" && s.answer(by, ks[2], browserCode(H.id, unb64u(ks[2], 32))).over === "asked", "…and by the link after that it comes in having no request left", s.asking(r2.device));
}
// ---- one that waits proves who it is: let in at once if that one is here or signed out, not if it was let go as idle
{
  const day = 86400_000; for (const [away, what, yes] of [[[1], "signed out yesterday", true], [[45, 46], "signed out 91 days ago", false]]) {
    const s = S(), A = browser(), first = key(), ch = key(), by = key(); s.hello(by, { kind: "browser", code: s.newCode().code });
    s.hello(first, { kind: "browser", code: s.newCode().code, identity: says(A, first) }); s.answerHere(first); s.leave(first);
    for (const d of away) { t += d * day; s.here(by); }
    s.hello(ch, { kind: "browser", code: s.newCode().code }); const r = s.identify(ch, says(A, ch));
    ok(r.ok && !!r.device.unanswered === !yes, `one that waits proves it's a browser ${what}: ${yes ? "it's in" : "it waits on"}`, r);
  }
}
// ---- removed from the account, or from this host
{
  const s = S(), A = browser(), B = browser(), C = browser(), chA = pair(s, A);
  const v = vouch(A, B), rB = enter(s, B, v);
  events.length = 0;
  ok(s.refuse(chA, [B.id, C.id]).removed === 1 && events.length === 1 && events[0].key === rB.ch && s.allowed(rB.ch) === null, "device.refuse: a browser the account removed is gone here, and its connections end");
  refused(s.hello(rB.ch, { kind: "browser", identity: says(B, rB.ch) }), "removed", "its channel key is refused");
  refused(enter(s, B), "browser-removed", "a new channel key of the same identity too");
  refused(enter(s, B, v), "browser-removed", "…also with a voucher that is still good");
  refused(enter(s, B, vouch(A, B)), "browser-removed", "…or a new one");
  refused(enter(s, C, vouch(A, C)), "browser-removed", "one refused before this host ever saw it: never let in");
  const file = () => `${statSync(s.o.path).ino} ${readFileSync(s.o.path, "utf8")}`, before = file();
  events.length = 0;
  ok(s.refuse(chA, [B.id, C.id]).removed === 0 && events.length === 0 && file() === before, "said again at each connection: nothing changes, nothing is written");
  throws(() => s.refuse(chA, [A.id]), /can't refuse itself/, "a browser can't refuse itself");
  ok(s.allowed(chA) !== null, "…and is still there");
  throws(() => s.refuse(key(), [A.id]), /only a device that computer knows/, "a device the host doesn't know can refuse nobody");
  ok(new Sessions({ path: s.o.path, now, host: H }).hello(rB.ch, { kind: "browser" }).reason === "removed" && enter(new Sessions({ path: s.o.path, now, host: H }), B, vouch(A, B)).reason === "browser-removed", "a host started again refuses them still");
  const chB = pair(s, B);
  ok(s.allowed(chB) !== null, "the host's own one-time code lets it in again");
  s.remove(chA, chB, { forget: true });
  const rB2 = enter(s, B, vouch(A, B));
  ok(rB2.ok, "…and it isn't refused any more: forgotten since, it can be vouched for");
  ok(s.refuse(chA, [B.id]).removed === 1 && enter(s, B, vouch(A, B)).reason === "browser-removed", "…until it's refused again");
}
// ---- what a browser let in goes with it, but for the account's own
{
  const s = S(), [A, B, C, D, E, F] = ["A", "B", "C", "D", "E", "F"].map(browser), chA = pair(s, A), chB = pair(s, B), names = () => s.list().devices.map((d) => d.name).join();
  const add = (by, name, kind = "browser") => { const k = key(); s.requestAdd(by, k, { name, kind }); s.confirmAdd(by, k, fingerprint(k)); return k; };
  const rC = enter(s, C, vouch(B, C)), rD = enter(s, D, vouch(C, D)), rE = enter(s, E, vouch(B, E)), rF = enter(s, F, vouch(E, F));
  const term = add(chB, "a terminal", "cli"), under = add(rD.ch, "one more"), mine = add(chA, "A's own", "cli"), kept = add(rE.ch, "E's own");
  s.leave(rD.ch); // (signed out: it could come back by itself)
  events.length = 0;
  const r = s.refuse(chA, [B.id], { account: new Set([A.id, E.id]) });
  ok(r.removed === 1 && r.also.map((d) => d.name).sort().join() === "C,D,a terminal,one more" && r.stay.map((d) => d.name).join() === "E", "device.refuse: with a browser the account removed goes what it let in, by a voucher or by hand, and what those did; the account's browser that it let in stays, and is named", r);
  ok([chB, rC.ch, rD.ch, term, under].every((k) => s.allowed(k) === null) && [rC.ch, term, under].every((k) => events.some((e) => e.type === "removed" && e.key === k)) && s.list().left.length === 0, "…none may call, their connections end, and one that had signed out is gone too", events);
  ok([chA, rE.ch, rF.ch, mine, kept].every((k) => s.allowed(k) !== null), "…the account's browsers stay, with what they let in, and so does the rest", names());
  refused(enter(s, D), "unknown", "one of them with a new key: not known");
  refused(enter(s, D, vouch(C, D)), "voucher", "…nor by a voucher of another that went");
  refused(s.hello(rC.ch, { kind: "browser", identity: says(C, rC.ch) }), "removed", "…and its old key is refused");
  const file = () => `${statSync(s.o.path).ino} ${readFileSync(s.o.path, "utf8")}`, before = file(), again = s.refuse(chA, [B.id], { account: new Set([A.id, E.id]) });
  ok(again.removed === 0 && !again.also.length && file() === before, "said again: nothing changes, nothing is written", again);
  ok(enter(s, C, vouch(A, C)).ok && s.refuse(chA, [B.id], { account: new Set([A.id, E.id]) }).also.length === 0 && names().includes("C"), "another browser of the account can let one in again, and then it stays");
}
{
  const s = S(), A = browser("A"), B = browser("B"), C = browser("C"), chB = pair(s, B), rA = enter(s, A, vouch(B, A)), rC = enter(s, C, vouch(A, C)), x = enter(s, browser("X"), undefined);
  const r = s.refuse(rA.ch, [B.id]);
  ok(r.removed === 1 && !r.also.length && s.allowed(rA.ch) !== null && s.allowed(rC.ch) !== null && !x.ok, "the one that asks stays, with what it let in, whoever let it in itself", r);
}
{
  // (let in before its browser said who it is; that browser then removed by hand, and refused after that)
  const s = S(), A = browser("A"), B = browser("B"), C = browser("C"), chA = pair(s, A), chB = key(), k = key();
  s.hello(chB, { kind: "browser", code: s.newCode().code }); s.answerHere(chB);
  s.requestAdd(chB, k, { name: "added", kind: "cli" }); s.confirmAdd(chB, k, fingerprint(k));
  ok(s.identify(chB, says(B, chB)).ok, "(it says who it is)");
  const chB2 = enter(s, B).ch, rC = enter(s, C, vouch(B, C));
  ok(s.letIn(chB2).map((d) => d.name).sort().join() === "C,added", "what a browser let in, also before it said who it is, and under an earlier key", s.letIn(chB2));
  ok(s.remove(chA, chB2) && s.allowed(k) !== null && s.allowed(rC.ch) !== null, "device.remove takes only the one named");
  const s2 = new Sessions({ path: s.o.path, now, host: H }), r = s2.refuse(chA, [B.id], { account: new Set([A.id]) });
  ok(r.removed === 0 && r.also.map((d) => d.name).sort().join() === "C,added" && s2.allowed(k) === null, "…and what it let in goes once the account says that it was removed, also after a restart", r);
}
{
  const s = S(), A = browser(), B = browser(), chA = pair(s, A), chB = pair(s, B);
  s.remove(chA, chB);
  refused(enter(s, B, vouch(A, B)), "browser-removed", "device.remove: that browser isn't let in again by the others");
  const s2 = S(), a2 = pair(s2, A), b2 = pair(s2, B);
  s2.remove(a2, b2, { forget: true });
  refused(enter(s2, B), "unknown", "device.remove to forget the host: the browser isn't known any more…");
  ok(enter(s2, B, vouch(A, B)).ok, "…and may be vouched for again");
  // (a device that never said who it is, then does, and is refused)
  const s3 = S(), a3 = pair(s3, A), old = key();
  s3.hello(old, { kind: "browser", code: s3.newCode().code });
  s3.refuse(a3, [B.id]);
  refused(s3.hello(old, { kind: "browser", identity: says(B, old) }), "browser-removed", "a paired device that says it's a refused browser: refused");
  ok(s3.allowed(old) === null, "…and gone");
}
{
  // (nothing says which are the person's: a device with no name for itself stays, and what it let in goes)
  const s = S(), [A, B, C, D] = ["A", "B", "C", "D"].map(browser), chA = pair(s, A), chB = pair(s, B);
  const add = (by, name) => { const k = key(); s.requestAdd(by, k, { name }); s.confirmAdd(by, k, fingerprint(k)); return k; };
  const plain = add(chB, "says nothing"), rC = enter(s, C, vouch(B, C)), rD = enter(s, D, vouch(C, D)), waits = key(); s.requestAdd(rC.ch, waits, { name: "asked for" });
  const last = new Set([A.id]), none = s.refuse(chA, [B.id], { ask: true, last: null });
  ok(none.gone[0].identity === B.id && !none.also.length && none.stay.map((d) => d.name).sort().join() === "C,D,says nothing", "no list ever taken: only the one named would go, and all it let in, at any remove, stays and is named", none);
  const asked = s.refuse(chA, [B.id], { ask: true, last });
  ok(asked.removed === 1 && asked.gone[0].identity === B.id && asked.also.map((d) => d.name).join() === "C,D" && asked.stay.map((d) => d.name).join() === "says nothing" && [chB, plain, rC.ch, rD.ch].every((k) => s.allowed(k)), "asked only: who would go and who would stay, and all of them are still here", asked);
  const r = s.refuse(chA, [B.id], { last });
  ok(JSON.stringify(r) === JSON.stringify(asked) && [chB, rC.ch, rD.ch].every((k) => !s.allowed(k)) && s.allowed(plain), "by the last list taken: the refused one and those it let in go, at any remove; one that never said who it is stays, and is named", r);
  ok(s.requestAdd(chA, waits, {}).fingerprint === fingerprint(waits), "what one that went had asked to add waits for nobody: another can ask for it");
  ok(s.refuse(chA, [B.id], { account: new Set([A.id]) }).also.map((d) => d.name).join() === "says nothing" && !s.allowed(plain), "with a checked list it goes too, also when that comes later");
}
{
  // (one that has a new key since it asked to add another goes with the one that let it in, or is removed)
  for (const how of ["refuse", "remove"]) {
    const s = S(), [A, B, C] = ["A", "B", "C"].map(browser), chA = pair(s, A), chB = pair(s, B), rC = enter(s, C, vouch(B, C)), waits = key();
    s.requestAdd(rC.ch, waits, { name: "asked for" });
    const again = enter(s, C);
    if (how === "refuse") s.refuse(chA, [B.id], { last: new Set([A.id]) }); else s.remove(chA, again.ch);
    ok(s.allowed(again.ch) === null && !s.list().waiting.length && s.requestAdd(chA, waits, {}).fingerprint === fingerprint(waits), `what one that went had asked to add under an earlier key waits for nobody (${how})`, s.list().waiting);
    void chB;
  }
}
{
  // (whom each came by is known still, once the ones between are gone: B let in M, M let in N, N added G, which never said who it is)
  const ways = {
    "the ones between removed by hand": (s, chA, m, n) => { s.remove(chA, m); s.remove(chA, n); },
    "…the last of them first": (s, chA, m, n) => { s.remove(chA, n); s.remove(chA, m); },
    "…to be let in again some day": (s, chA, m, n) => { s.remove(chA, m, { forget: true }); s.remove(chA, n, { forget: true }); },
    "they went by the last list": (s, chA, m, n, { A, B }) => { const r = s.refuse(chA, [B.id], { last: new Set([A.id]) }); if (r.stay.map((d) => d.name).join() !== "G") throw new Error("the one that stays isn't named"); },
    "they went with one of them that was refused": (s, chA, m, n, { A, M }) => { s.refuse(chA, [M.id], { last: new Set([A.id]) }); },
  };
  for (const [what, go] of Object.entries(ways)) {
    const s = S(), [A, B, M, N, C] = ["A", "B", "M", "N", "C"].map(browser), chA = pair(s, A), chB = pair(s, B), m = enter(s, M, vouch(B, M)).ch, n = enter(s, N, vouch(M, N)).ch, g = key(), c = enter(s, C, vouch(A, C)).ch;
    s.requestAdd(n, g, { name: "G" }); s.confirmAdd(n, g, fingerprint(g));
    go(s, chA, m, n, { A, B, M });
    const there = !!s.allowed(g) && !s.allowed(m) && !s.allowed(n), s2 = new Sessions({ path: s.o.path, now, host: H }), its = s2.allowed(chB) ? s2.letIn(chB).map((d) => d.name).join() : "G", r = s2.refuse(chA, [B.id], { account: new Set([A.id, C.id]) });
    ok(there && its === "G" && r.also.map((d) => d.name).join() === "G" && !s2.allowed(g) && !!s2.allowed(c), `${what}: what the last of them added stays, and goes with the first one, also after a restart`, [there, its, r]);
  }
}
{
  // (a file as a host from before wrote it: whom it came by is said by a key that one had before, and not by its identity)
  const p = join(home, "earlier-key.json"), [A, B] = ["A", "B"].map(browser), [chA, chB, was, g] = [key(), key(), key(), key()], d = (k, o) => ({ key: k, kind: "browser", name: "", via: "pair", added: t, lastUsed: t, ...o });
  writeFileSync(p, JSON.stringify({ v: 1, data: { devices: [d(chA, { identity: A.id, account: accountOf(OF) }), d(chB, { identity: B.id, account: accountOf(OF), was: [was] }), d(g, { name: "G", via: "device", addedBy: fingerprint(was) })], removed: [] } }));
  const s = new Sessions({ path: p, now, host: H });
  ok(s.letIn(chB).map((x) => x.name).join() === "G" && s.refuse(chA, [B.id], { account: new Set([A.id]), ask: true }).also.map((x) => x.name).join() === "G", "one let in under a key that its browser had before: it goes with that browser", s.letIn(chB));
}
{
  // (…but not past one of the account's: what that one let in stays, though it's gone from here itself)
  const s = S(), [A, B, M] = ["A", "B", "M"].map(browser), chA = pair(s, A), chB = pair(s, B), m = enter(s, M, vouch(B, M)).ch, g = key();
  s.requestAdd(m, g, { name: "G" }); s.confirmAdd(m, g, fingerprint(g)); s.remove(chA, m);
  const r = s.refuse(chA, [B.id], { account: new Set([A.id, M.id]) });
  ok(r.removed === 1 && !r.also.length && s.allowed(g) !== null && s.allowed(chB) === null, "what one of the account's browsers let in stays, also once that one was removed here", r);
}
{
  // (…and one in the middle that was removed, then let in again by another, came by that one)
  const set = () => {
    const s = S(), [A, B, M, C] = ["A", "B", "M", "C"].map(browser), chA = pair(s, A), chB = pair(s, B), chC = pair(s, C), m = enter(s, M, vouch(B, M)).ch, g = key();
    s.requestAdd(m, g, { name: "G" }); s.confirmAdd(m, g, fingerprint(g));
    s.remove(chA, m, { forget: true });
    const m2 = enter(s, M, vouch(C, M)).ch;
    return { s, A, B, C, M, chA, chB, chC, m2, g };
  };
  {
    const { s, A, B, C, chA, m2, g } = set(), r = s.refuse(chA, [B.id], { account: new Set([A.id]) }), r2 = s.refuse(chA, [C.id], { account: new Set([A.id]) });
    ok(r.removed === 1 && !r.also.length && r2.also.map((d) => d.name).sort().join() === "G,M" && !s.allowed(m2) && !s.allowed(g), "one in the middle, removed and let in again by another: it and what it added go with that one, not with the first", [r, r2]);
  }
  {
    const { s, A, B, C, chA, m2, g } = set(); s.remove(chA, m2);
    const r = s.refuse(chA, [B.id], { account: new Set([A.id]) }), s2 = new Sessions({ path: s.o.path, now, host: H }), r2 = s2.refuse(chA, [C.id], { account: new Set([A.id]) });
    ok(!r.also.length && r2.also.map((d) => d.name).join() === "G" && !s2.allowed(g), "…also once it's gone again, and after a restart", [r, r2]);
  }
}
{
  // (…what's kept of that has a bound, and a host from before it still reads the file)
  const s = S(), [A, B] = ["A", "B"].map(browser), chA = pair(s, A); let by = pair(s, B); const g = key();
  for (let i = 0; i < 100; i++) { const x = browser(`x${i}`), ch = key(); s.requestAdd(by, ch, { name: x.name }); s.confirmAdd(by, ch, fingerprint(ch)); s.identify(ch, says(x, ch)); s.remove(chA, by); by = ch; }
  s.requestAdd(by, g, { name: "G" }); s.confirmAdd(by, g, fingerprint(g)); s.remove(chA, by);
  const f = JSON.parse(readFileSync(s.o.path, "utf8")), d = f.data.devices.find((x) => x.key === g), { over, ...before } = d;
  ok(f.v === 1 && over.length === 60 && over.every((x) => typeof x === "string") && Object.keys(before).every((k) => ["key", "kind", "name", "via", "added", "lastUsed", "addedBy", "letInBy", "ran", "ranAt"].includes(k)), "a hundred gone above one: at most 60 names kept, in a field of its own, in a file of the version it was", [f.v, over?.length, before]);
  ok(new Sessions({ path: s.o.path, now, host: H }).allowed(g) !== null, "…which is read again");
}
{
  // (what a refused one signed before counts for nothing, also once this host's code lets it in again)
  const s = S(), [A, B, C] = ["A", "B", "C"].map(browser), chA = pair(s, A); pair(s, B);
  const old = vouch(B, C), late = vouch(B, C, { at: t + DAY / 2 });
  s.refuse(chA, [B.id]);
  refused(enter(s, C, old), "voucher", "a voucher that a refused browser signed before: refused");
  let chB = pair(s, B);
  ok(s.allowed(chB) !== null, "the host's own code lets the refused one in again");
  const all = (s, what) => { for (const v of [old, late, vouch(B, C)]) refused(enter(s, C, v), "voucher", `…and its vouchers count for nothing${what}`); };
  all(s, ""); all(new Sessions({ path: s.o.path, now, host: H }), ", also after a restart");
  chB = enter(s, B).ch; all(s, ", nor with a new key"); s.leave(chB); all(s, ", nor signed out"); pair(s, B); all(s, ", nor paired once more");
  s.leave(byKey(s, B)); for (const d of [60, 40]) { t += d * DAY; ok(s.allowed(chA) !== null, "(time goes by)"); } pair(s, B); all(s, ", nor paired anew long after it signed out");
  ok(enter(s, C, vouch(A, C)).ok, "(another browser's does)");
}
// ---- removed by a key it had before: whoever asks may have seen the list before it came back with a new one
{
  const s = S(), A = browser(), B = browser(), C = browser(), chA = pair(s, A), b1 = pair(s, B), b2 = enter(s, B).ch, b3 = enter(s, B).ch;
  events.length = 0;
  ok(s.remove(chA, b1) === true && s.allowed(b3) === null && s.list().devices.length === 1 && events.length === 1 && events[0].type === "removed" && events[0].key === b3, "device.remove with an earlier key: the browser that had it is gone, and its connections end", events);
  ok([b1, b2, b3].every((k) => s.hello(k, { kind: "browser" }).reason === "removed") && enter(s, B, vouch(A, B)).reason === "browser-removed", "…with every key it had, and its identity");
  const c1 = pair(s, C), c2 = enter(s, C).ch; s.leave(c2);
  ok(s.remove(chA, c1) === true && s.list().left.length === 0 && enter(s, C).reason === "browser-removed", "…also one that is signed out");
  ok(s.remove(chA, key()) === false, "a key no browser had: nothing was removed, and it says so");
}
// ---- what is refused stays so, however often the others come back with a new key
{
  const s = S(), A = browser(), B = browser(), chA = pair(s, A), plain = key();
  s.hello(plain, { kind: "browser", code: s.newCode().code });
  s.remove(chA, plain); s.refuse(chA, [B.id]);
  let last; for (let i = 0; i < 1100; i++) last = enter(s, A).ch;
  refused(enter(s, B, vouch(A, B)), "browser-removed", "a refused browser, after another came back 1100 times: refused still, with a good voucher");
  refused(s.hello(plain, { kind: "browser" }), "removed", "…and so is a removed channel key");
  const again = () => new Sessions({ path: s.o.path, now, host: H }), f = JSON.parse(readFileSync(s.o.path, "utf8"));
  refused(enter(again(), B, vouch(A, B)), "browser-removed", "…by a host started again");
  ok(f.data.removed.length === 2 && s.list().devices[0].key === last, "the keys a browser had are kept with it alone", f.data.removed.length);
  // (a file whose writer didn't say which are identities: none of them is forgotten)
  delete f.data.refused; writeFileSync(s.o.path, JSON.stringify(f));
  const o = again(), many = Array.from({ length: 6 }, () => Array.from({ length: 200 }, key));
  for (const l of many) o.refuse(last, l);
  const kept = JSON.parse(readFileSync(s.o.path, "utf8")).data;
  ok([plain, B.id, ...many.flat()].every((k) => kept.refused.includes(k) && kept.removed.includes(k)) && kept.removed.length === 1202 && enter(again(), B, vouch(A, B)).reason === "browser-removed", "more than a thousand refused: all of them stay, and those from an older file");
}
// ---- what one browser let in is said, so that a person who removes it can look
{
  const s = S(), A = browser(), B = browser(), chA = pair(s, A), k = key(), k2 = key();
  enter(s, B, vouch(A, B));
  s.confirmAdd(chA, k, s.requestAdd(chA, k).fingerprint);
  const plain = key(); s.hello(plain, { kind: "browser", code: s.newCode().code }); s.answerHere(plain);
  s.confirmAdd(plain, k2, s.requestAdd(plain, k2).fingerprint);
  const by = (x) => s.list().devices.find(x)?.letInBy;
  ok(by((d) => d.identity === B.id) === A.id && by((d) => d.key === k) === A.id && by((d) => d.key === k2) === undefined, "device.list says which identity let a device in, by voucher or by fingerprint");
}
// ---- a write that fails changes nothing
{
  const s = S(), A = browser(), B = browser(), chA = pair(s, A), path = s.o.path;
  s.o.path = join(home, "no", "such", "folder.json");
  const fails = (f) => { try { f(); return false; } catch (e) { return !(e instanceof DeviceError); } };
  events.length = 0;
  ok(fails(() => enter(s, B, vouch(A, B))) && fails(() => enter(s, A)) && fails(() => s.refuse(chA, [B.id])) && events.length === 0 && s.list().devices.length === 1 && s.allowed(chA) !== null, "the file can't be written: an error, nobody let in, replaced or refused");
  s.o.path = path;
  ok(enter(s, B, vouch(A, B)).ok, "…and it can again: let in");
}
// ---- the file, by a host from before this and back
{
  const s = S(), A = browser(), B = browser(), C = browser(), chA = pair(s, A);
  const rB = enter(s, B, vouch(A, B)), chA2 = enter(s, A).ch;
  s.refuse(chA2, [C.id]);
  const f = JSON.parse(readFileSync(s.o.path, "utf8")), KEY = /^[A-Za-z0-9_-]{43}$/;
  // (its check of the file, word for word)
  const isDevice = (d) => !!d && KEY.test(d.key) && ["browser", "cli", "app"].includes(d.kind) && typeof d.name === "string" && d.name.length <= 80 && (d.via === "pair" || d.via === "device") && Number.isSafeInteger(d.added) && Number.isSafeInteger(d.lastUsed) && (d.addedBy === undefined || typeof d.addedBy === "string");
  ok(f.v === 1 && f.data.devices.every(isDevice) && f.data.removed.every((k) => KEY.test(k)) && Object.keys(f.data).sort().join() === "devices,left,refused,removed,signed" && f.data.refused.join() === C.id && f.data.removed.at(-1) === C.id, "an older host reads the file: the same version and lists, every device and refused key in its form");
  writeFileSync(s.o.path, JSON.stringify({ v: 1, data: { devices: f.data.devices.map((d) => ({ ...d })), removed: [...f.data.removed] } }));
  const back = new Sessions({ path: s.o.path, now, host: H });
  ok(back.allowed(rB.ch) && enter(back, B).ok && enter(back, C, vouch(A, C)).reason === "browser-removed" && back.knows(chA), "written by it and read again here: the same identities known and refused");
  f.data.devices[0].identity = "x"; writeFileSync(s.o.path, JSON.stringify(f));
  let e = null; try { new Sessions({ path: s.o.path, now, host: H }); } catch (x) { e = x; }
  ok(/a list of devices/.test(e?.message), "a file whose identity isn't one: refused, never half read", e?.message);
}

// ---- through a real host's channel
const lines = [], verbs = new VerbTable();
const ended = [];
const T = startTransport({ stateDir: join(home, "state"), verbs, host: { name: "test host" }, loopback: { port: await freePort(), origins: ["https://sagebrush.example"] }, log: (l) => lines.push(l), onDeviceRemoved: (k) => ended.push(k) });
const at = { url: `ws://127.0.0.1:${T.loopbackPort}/sagebrush`, hostId: T.keys.id, hostKey: T.keys.noise.raw }, real = { id: T.keys.id, key: b64u(T.keys.noise.raw) };
const within = (p, ms = 5000) => Promise.race([p, sleep(ms).then(() => ({ code: "timeout" }))]);
const come = async (b, o = {}) => { const device = o.device ?? newDevice(); return { device, ...(await pairedClient({ ...(o.waits ? {} : { yes: T }), ...at, device }, { ...(o.code ? { code: o.code } : {}), identity: says(b, keyOf(device), { host: real, voucher: o.voucher }) })) }; };
// ---- the account's signed list, as its browsers make it (web/workspace/e2e)
/** At a host that never took a list: A let in by code, B by A, C and M (not on the list) by B, F (nor it) by C; `now` has B removed, `cut` is
 *  as true, and older. */
async function firstList(X, { A, B, C, D, F, M }, now, cut) {
  const of = X.of, dir = join(home, "first"), port = await freePort(), start = () => startTransport({ stateDir: dir, verbs: new VerbTable(), host: { name: "first" }, loopback: { port, origins: ["https://sagebrush.example"] }, log: () => {} });
  let L = start();
  const me = { id: L.keys.id, key: b64u(L.keys.noise.raw) }, v = (x, y) => vouch(x, y, { of, host: me.id, hostKey: me.key, at: Date.now() });
  const come = async (b, o = {}) => { const device = o.device ?? newDevice(), r = await pairedClient({ ...(o.waits ? {} : { yes: L }), url: `ws://127.0.0.1:${L.loopbackPort}/sagebrush`, hostId: L.keys.id, hostKey: L.keys.noise.raw, device }, { ...(o.code ? { code: o.code } : {}), identity: says(b, keyOf(device), { of: o.of ?? of, host: me, voucher: o.voucher }) }); return { ...r.client, reply: r.reply, device }; };
  const a = await come(A, { code: L.pairing().code }), b = await come(B, { voucher: v(A, B) }), c = await come(C, { voucher: v(B, C) }), m = await come(M, { voucher: v(B, M) });
  const names = (l) => l?.map((x) => x.name).sort().join(), took = () => { try { return JSON.parse(readFileSync(join(dir, "account-lists.json"), "utf8")).data.lists.length; } catch (e) { return e.code === "ENOENT" ? 0 : e; } };
  const refuse = async (by, chain) => (await by.call("device.refuse", { identities: [B.id], list: { of, chain } })).result;
  for (const [what, l] of [["cut short", cut], ["whole", now]]) {
    const r = await refuse(c, l);
    // (B goes at the first of the two, being named; what it let in is said at both)
    ok(r?.checked === false && names(r.gone) === (l === cut ? "B" : "") && !r.also.length && names(r.stay) === "made up" && took() === 0, `the first list, ${what}, from a browser that a voucher let in: not taken; only the one named goes, and what it let in stays and is named`, r);
  }
  ok((await within(b.closed)).code === 4403 && !m.closeInfo && !!(await m.call("ping", {})).result, "…the connection of the one named ends, and what it let in goes on");
  a.close(); c.close(); m.close(); await L.stop(); L = start();
  const a2 = await come(A, { device: a.device }), c2 = await come(C, { device: c.device }), m2 = await come(M, { device: m.device });
  ok(!!m2.reply.result && (await refuse(c2, now))?.checked === false && took() === 0, "started again: the same");
  await a2.call("device.refuse", { identities: [C.id] });
  const c3 = await come(C, { code: L.pairing().code }), old = await refuse(c3, cut);
  ok(c3.reply.result?.paired === "new" && old?.checked === false && !old.gone.length && !old.also.length && names(old.stay) === "made up" && took() === 0 && !m2.closeInfo, "from one that was refused and let in again by code, a true older list on which it still is: not taken, and nobody goes but those named", old);
  const r = await refuse(a2, now), kept = JSON.parse(readFileSync(join(dir, "sessions.json"), "utf8")).data.devices.map((d) => d.identity);
  ok(r?.checked === true && !r.gone.length && names(r.also) === "made up" && took() === 1, "from the one that the host's own code let in, also since the host started again: taken, and what isn't on it goes", r);
  ok(kept.length === 2 && kept.includes(A.id) && kept.includes(C.id), "…which is in the file when the answer comes", kept);
  ok((await within(m2.closed)).code === 4403 && !c3.closeInfo && !a2.closeInfo, "…and the connection of the one that went without being named ends, no other");
  ok((await refuse(c3, now))?.checked === true, "with one taken, the browser that was refused and let in again can bring one that goes on from it");
  a2.close(); c3.close(); await L.stop(); L = start();
  const m3 = await come(M, { device: m.device });
  ok(m3.reply.error?.data?.reason === "removed", "started again: that one stays out", m3.reply);
  // ---- device.remove and device.refuse, once a list was taken: any the person answered for may, and a list protects nobody
  const a4 = await come(A, { device: a.device }), m4 = await come(M, { voucher: v(A, M) }), plain = keyOf(newDevice());
  let c4 = await come(C, { device: c3.device });
  await m4.call("device.add", { key: plain, name: "says nothing" }); await m4.call("device.add", { key: plain, confirm: fingerprint(plain) });
  const out = (by, x, o = {}) => by.call("device.remove", { key: typeof x === "string" ? x : keyOf(x.device), ...o }), keys = (l) => l?.map((x) => x.key).join();
  const refusedNow = () => { const d = JSON.parse(readFileSync(join(dir, "sessions.json"), "utf8")).data; return [...d.removed, ...(d.refused ?? [])]; }, stays = async (x) => !x.closeInfo && !!(await x.call("ping", {})).result;
  ok((await out(m4, plain)).result?.removed === true, "one that isn't on the last list can remove one that isn't either");
  ok((await out(m4, c4, { forget: true })).result?.removed === true && (await within(c4.closed)).code === 4403, "…and one that is");
  c4 = await come(C, { voucher: v(A, C) });
  // (somebody else, with an account of their own and its list, who got a code of this host's)
  const other = await account(), y = await other.dev("Y"), x = await other.dev("X"); await other.start(y); await other.add(y, x);
  const y5 = await come(y, { code: L.pairing().code, of: other.of, waits: true }), y5key = keyOf(y5.device), list = { of: other.of, chain: other.chain };
  ok(y5.reply.result?.paired === "new" && y5.reply.result.answered === false && y5.reply.result.others === true, "a stranger's browser, let in by a code: it waits for the person's yes", y5.reply);
  const tries = [["device.refuse", { identities: [A.id, C.id, M.id], list }], ["device.refuse", { identities: [], list }], ["device.remove", { key: keyOf(c4.device) }], ["device.add", { key: plain }], ["device.answer", { key: y5key, code: "0000-0000-0000" }], ["device.list", {}]], said = [];
  for (const [m, q] of tries) said.push((await y5.call(m, q)).error?.data?.reason);
  ok(said.every((x) => x === "unanswered") && took() === 1 && !refusedNow().includes(A.id) && await stays(a4) && await stays(c4) && await stays(m4), "…it can bring no list, refuse, remove or add nobody, say yes to nobody, and sees no device", said);
  const X5 = await come(x, { voucher: vouch(y, x, { of: other.of, host: me.id, hostKey: me.key, at: Date.now() }), of: other.of });
  ok(X5.reply.error?.data?.reason === "voucher", "…and lets in none of its own", X5.reply);
  ok((await out(c4, y5)).result?.removed === true && (await within(y5.closed)).code === 4403 && !y5.notes.length, "the person's No, on any browser of theirs: it's gone, and was told nothing", y5.notes);
  // (the same, had the person said yes to it, and then thought again: its own list keeps it from nothing)
  const y6 = await come(x, { code: L.pairing().code, of: other.of }); await y6.call("device.refuse", { identities: [], list });
  ok(took() === 2, "(one answered for, of another account, brought that account's list)");
  const r6 = (await a4.call("device.refuse", { identities: [x.id] })).result;
  ok(keys(r6?.gone) === keyOf(y6.device) && !r6.stay.length && (await within(y6.closed)).code === 4403 && refusedNow().includes(x.id), "…one that is on a list of its own account can be removed all the same", r6);
  const y7 = await come(x, { code: L.pairing().code, of: other.of });
  ok((await out(a4, y7)).result?.removed === true, "…by device.remove too");
  // (what a refused browser let in stays if it's on its account's last list, also when one of another account asks)
  const y8 = await come(y, { code: L.pairing().code, of: other.of }), dd = newDevice(), dk = keyOf(dd);
  await m4.call("device.add", { key: dk, name: "D" }); await m4.call("device.add", { key: dk, confirm: fingerprint(dk) });
  const d5 = await come(D, { device: dd }), byY = (await y8.call("device.refuse", { identities: [M.id], ask: true })).result;
  ok(!!d5.reply.result && names(byY?.gone) === "made up" && !byY.also.length, "what one let in is named, and stays, when one of another account asks", byY);
  const c5 = c4, c5key = keyOf(c5.device), fd = newDevice(), fk = keyOf(fd);
  await c5.call("device.add", { key: fk, name: "F" }); await c5.call("device.add", { key: fk, confirm: fingerprint(fk) });
  const f5 = await come(F, { device: fd });
  // (a newer list, brought by one that wasn't on the last)
  const N = await X.dev("N"), n5 = await come(N, { voucher: v(A, N) });
  await X.add(A, N); await X.remove(A, C);
  const first = (await n5.call("device.refuse", { identities: [C.id], list: { of, chain: X.chain }, ask: true })).result;
  ok(first?.checked === true && keys(first.gone) === c5key && names(first.also) === "F" && !first.stay.length && !c5.closeInfo, "asked with a newer list that hasn't it any more, from one that wasn't on the last: it says what would come of it", first);
  const newer = (await n5.call("device.refuse", { identities: [C.id], list: { of, chain: X.chain } })).result;
  ok(newer?.checked === true && keys(newer.gone) === c5key && names(newer.also) === "F" && !newer.stay.length && (await within(c5.closed)).code === 4403 && (await within(f5.closed)).code === 4403 && refusedNow().includes(C.id), "a newer list that hasn't it any more, from one that is on it: it goes, with what it let in", newer);
  ok((await out(a4, n5)).result?.removed === true && (await out(a4, a4)).result?.removed === true, "one on the list can remove another on it, and itself");
  await L.stop();
}
/** Lists as long as an account's may be at the site: looked at whole, and the browser that's taken off is refused. */
async function longLists() {
  const L = startTransport({ stateDir: join(home, "long"), verbs: new VerbTable(), host: { name: "long" }, loopback: { port: await freePort(), origins: ["https://sagebrush.example"] }, log: () => {} });
  const X = await account(), [A, B, C] = await Promise.all(["A", "B", "C"].map((n) => X.dev(n))), me = { id: L.keys.id, key: b64u(L.keys.noise.raw) };
  await X.start(A); await X.add(A, B); await X.add(A, C);
  // (each new recovery code is an entry)
  const upTo = async (n) => { while (X.chain.length < n) await X.newCode(A); };
  await upTo(1200); await X.remove(A, B); const shorter = [...X.chain]; await upTo(2111); await X.remove(A, C);
  const come = async (b, say) => { const device = newDevice(), r = await pairedClient({ yes: L, url: `ws://127.0.0.1:${L.loopbackPort}/sagebrush`, hostId: L.keys.id, hostKey: L.keys.noise.raw, device }, { ...(say.code ? { code: say.code } : {}), identity: says(b, keyOf(device), { of: X.of, host: me, voucher: say.voucher }) }); return r.client; };
  const v = (x, y) => vouch(x, y, { of: X.of, host: me.id, hostKey: me.key, at: Date.now() });
  const a = await come(A, { code: L.pairing().code }), b = await come(B, { voucher: v(A, B) }), c = await come(C, { voucher: v(A, C) });
  for (const [n, chain, gone, conn] of [[1201, shorter, B, b], [2112, X.chain, C, c]]) {
    const r = await a.call("device.refuse", { identities: [gone.id], list: { of: X.of, chain } });
    ok(chain.length === n && r.result?.checked === true && r.result.gone.map((x) => x.name).join() === gone.name && (await within(conn.closed)).code === 4403, `a list of ${n} entries: looked at whole, and the browser it takes off is refused, its connection ended`, r);
  }
  a.close(); await L.stop();
}
async function lists() {
  const dir = join(home, "lists"), port = await freePort(), start = () => startTransport({ stateDir: dir, verbs: new VerbTable(), host: { name: "lists" }, loopback: { port, origins: ["https://sagebrush.example"] }, log: () => {} });
  let L = start();
  const at = () => ({ url: `ws://127.0.0.1:${L.loopbackPort}/sagebrush`, hostId: L.keys.id, hostKey: L.keys.noise.raw }), me = { id: L.keys.id, key: b64u(L.keys.noise.raw) };
  const X = await account(), [A, B, C, D, M] = await Promise.all(["A", "B", "C", "D", "made up"].map(X.dev));
  await X.start(A); for (const d of [B, C, D]) await X.add(A, d);
  const full = [...X.chain];
  const come = async (b, o = {}) => { const device = newDevice(), r = await pairedClient({ yes: L, ...at(), device }, { ...(o.code ? { code: o.code } : {}), identity: says(b, keyOf(device), { of: o.of ?? X.of, host: me, voucher: o.voucher }) }); if (!r.reply.result) throw new Error(JSON.stringify(r.reply)); return { ...r.client, key: keyOf(device) }; };
  const v = (a, b) => vouch(a, b, { of: X.of, host: me.id, hostKey: me.key, at: Date.now() });
  const a = await come(A, { code: L.pairing().code }), b = await come(B, { voucher: v(A, B) }), c = await come(C, { voucher: v(B, C) }), m = await come(M, { voucher: v(B, M) });
  const plain = keyOf(newDevice()); await b.call("device.add", { key: plain, name: "says nothing" }); await b.call("device.add", { key: plain, confirm: fingerprint(plain) });
  const here = async (by = a) => (await by.call("device.list", {})).result.devices.map((d) => d.name || "A").sort().join(), refuse = async (by, ids, chain, o = {}) => (await by.call("device.refuse", { identities: ids, ...(chain ? { list: { of: o.of ?? X.of, chain } } : {}), ...(o.ask ? { ask: true } : {}) })).result, names = (l) => l.map((x) => x.name).sort().join();
  const all = await here();
  const kept = () => { try { return JSON.parse(readFileSync(join(dir, "account-lists.json"), "utf8")).data.lists[0].seq; } catch (e) { return e.code === "ENOENT" ? null : e; } };
  ok((await refuse(a, [C.id], full, { ask: true }))?.checked === true && kept() === null, "asked with the first list: looked at, and not kept", kept());
  ok(!!(await a.call("device.refuse", { identities: [A.id], list: { of: X.of, chain: [...full] } })).error && kept() === null, "…nor with a refusal that isn't done", kept());
  const two = await account(), eA2 = await two.dev("A2"); await two.start(eA2); await two.add(eA2, A);
  const wrong = await refuse(a, [], two.chain, { of: two.of });
  ok(wrong?.checked === false && kept() === null, "the list of another account that the caller is on too: it isn't gone by, nor kept", wrong);
  const without = await refuse(a, [B.id], undefined, { ask: true });
  ok(!without.checked && !without.also.length && names(without.stay) === "C,made up,says nothing", "…so without one it's as if there had been none", without);
  ok((await refuse(a, [], full))?.checked === true && kept() === full.length - 1, "the first list, from the browser that the host's own code let in: taken");
  // (C asks: the person's own list has A and B on it still, so naming them throws nobody out)
  let r = await refuse(c, [A.id, B.id], full);
  ok(r?.checked === true && r.removed === 0 && !r.also.length && r.stay.length === 2 && (await here()) === all, "a list that holds, and the browsers named are still on it: nobody goes, and they're named as staying", r);
  await X.remove(A, B);
  const now = [...X.chain], cut = now.slice(0, 3);
  {
    // (two looked at at once: the older one's look began before the newer was kept)
    const Q = new AccountLists(join(home, "two-looks.json")), who = { identity: A.id, byCode: true }, newer = await Q.look(X.of, "k".repeat(43), who, now), older = Q.look(X.of, "k".repeat(43), who, cut);
    newer.keep();
    ok((await older) === null && Q.last("k".repeat(43)).size === 3, "an older list whose look began before a newer one was kept: it isn't gone by");
  }
  {
    // (the caller is removed on the host while its list is looked at)
    const Z = browser("Z"), z = await come(Z, { voucher: v(A, Z) }), look = AccountLists.prototype.look;
    AccountLists.prototype.look = async function (...a) { const r = await look.apply(this, a); L.sessions.removeHere(z.key); return r; };
    let late; try { late = await z.call("device.refuse", { identities: [D.id], list: { of: X.of, chain: now } }); } catch (e) { late = { error: e }; } finally { AccountLists.prototype.look = look; }
    const f = JSON.parse(readFileSync(join(dir, "sessions.json"), "utf8")).data;
    ok(!late?.result && !f.refused.includes(D.id) && f.refused.includes(Z.id), "one removed while its list is looked at: what it asked for isn't done", late);
  }
  await firstList(X, { A, B, C, D, F: await X.dev("F"), M }, now, cut);
  // the lists that say nothing: each would leave C out, or is older, and C was let in by B
  const evil = await account(), eA = await evil.dev("A"); await evil.start(eA);
  const bent = [...now.slice(0, -1), now.at(-1).replace(/"sig(s)?":/, (x) => x) .replace(/[A-Za-z0-9_-]{86}/, (x) => (x[9] === "A" ? `${x.slice(0, 9)}B${x.slice(10)}` : `${x.slice(0, 9)}A${x.slice(10)}`))];
  for (const [what, l, o] of [["none", undefined], ["an older one, without C", cut], ["one whose last signature doesn't hold", bent], ["one that nobody signed", ["{}"]], ["another account's, in this one's name", evil.chain], ["another account's, in its own", evil.chain, { of: evil.of }], ["one without its first entry", now.slice(1)]]) {
    const x = await refuse(a, [B.id], l, { ...o, ask: true });
    ok(x?.checked === false && names(x.gone) === "B" && names(x.also) === "made up" && names(x.stay) === "C,says nothing", `the list brought is ${what}: it isn't gone by; the person's others stay, by the last one that held`, x);
  }
  // …and at a host that never took one
  const fresh = new Sessions({ path: join(home, "nolist.json"), host: H }), pl = (x) => { const ch = key(), r = fresh.hello(ch, { kind: "browser", code: fresh.newCode().code, identity: says(x, ch) }); if (r.ok && r.device.unanswered) fresh.answerHere(ch); return r.ok && ch; }, f1 = pl(A), f2 = pl(B), f3 = pl(C);
  ok(fresh.refuse(f1, [B.id]).removed === 1 && fresh.allowed(f3) && !fresh.allowed(f2), "a host that has no list yet: those that the refused one didn't let in stay");
  const L2 = new AccountLists(join(home, "nolist-lists.json")), own = await account(X.ctx.account), word = key();
  await own.start(C);
  const byCode = { identity: C.id, byCode: true };
  ok((await L2.look(X.of, word, byCode, own.chain)) === null && (await L2.look(X.of, word, byCode, now))?.now.size === 3, "…and a list that one browser made up by itself, rightly signed, for the same account: it doesn't begin with the account's first entry, so it isn't taken; the account's own is");
  // the account's recovery key, as the last list taken has it
  const Y = await account(), y = await Y.dev("Y"), yl = join(home, "code-lists.json"), L3 = new AccountLists(yl), take = async () => (await L3.look(Y.of, word, { identity: y.id, byCode: true }, Y.chain))?.keep(), codeIn = () => JSON.parse(readFileSync(yl, "utf8")).data.lists[0].recovery;
  await Y.start(y); await take();
  const code1 = Y.recovery, kept1 = codeIn();
  await Y.newCode(y); await take();
  ok(kept1 === code1 && Y.recovery !== code1 && codeIn() === Y.recovery && !!new AccountLists(yl).last(word), "the public half of the account's recovery key is kept with its list, and the new one once the account has another", [kept1, codeIn()]);
  // two whose looks have both ended before either is kept, in both orders
  for (const newerFirst of [true, false]) {
    const p = join(home, `two-${newerFirst}.json`), T2 = new AccountLists(p), at = (n) => T2.look(Y.of, word, { identity: y.id, byCode: true }, Y.chain.slice(0, n));
    const [older, newer] = await Promise.all([at(1), at(2)]), before = [older.goesOn(), newer.goesOn()];
    for (const x of newerFirst ? [newer, older] : [older, newer]) x.keep();
    const l = JSON.parse(readFileSync(p, "utf8")).data.lists;
    ok(before.join() === "true,true" && l.length === 1 && l[0].seq === 1 && !older.goesOn() && newer.goesOn(), `two lists of one account, both looked at, then the ${newerFirst ? "newer" : "older"} one kept first: the newer one is the only one there, and the older is gone by no more`, [before, l]);
  }
  { const d = JSON.parse(readFileSync(yl, "utf8")); delete d.data.lists[0].recovery; writeFileSync(yl, JSON.stringify(d)); ok(!!new AccountLists(yl).last(word), "a list kept without the recovery key still counts"); }
  // the same list, by one that isn't on it
  r = await refuse(m, [C.id], now, { ask: true });
  ok(r?.checked === false, "a list that holds, from a browser that isn't on it: it isn't gone by", r);
  ok((await here()) === all, "(nothing has changed so far)");
  const file = () => JSON.parse(readFileSync(join(dir, "account-lists.json"), "utf8")), sess = () => JSON.parse(readFileSync(join(dir, "sessions.json"), "utf8")).data;
  ok(ownEntries(dir).own.includes(join(dir, "account-lists.json")), "…which is one of the host's own, as uninstalling tells them", ownEntries(dir));
  ok(file().v === 1 && file().data.lists.length === 1 && file().data.lists[0].seq === full.length - 1 && (statSync(join(dir, "account-lists.json")).mode & 0o777) === 0o600, "the last list taken is kept in a file of its own, with its version");
  const ask = await refuse(a, [B.id], now, { ask: true });
  ok(ask.checked && names(ask.gone) === "B" && names(ask.also) === "made up,says nothing" && names(ask.stay) === "C" && (await here()) === all && !m.closeInfo && kept() === full.length - 1, "asked with the list as it is now: what would go is named, and all are still here", ask);
  r = await refuse(a, [B.id], now);
  const written = sess().devices.map((d) => d.name || "A").sort().join();
  ok(JSON.stringify(r) === JSON.stringify(ask) && (await here()) === "A,C" && written === "A,C", "then for good: the same ones go, also one that never said who it is, and it's in the file as the answer comes", [r, written]);
  ok((await within(b.closed)).code === 4403 && (await within(m.closed)).code === 4403 && !c.closeInfo && !a.closeInfo, "their open connections end, the others' don't");
  // (a host started again)
  a.close(); c.close(); await L.stop(); L = start();
  const a2 = await come(A), c2 = await come(C);
  const no = async (b, o = {}) => { try { await come(b, o); return "in"; } catch (e) { return JSON.parse(e.message).error?.data?.reason; } };
  ok((await no(B)) === "browser-removed" && (await no(M)) === "unknown" && (await no(D, { voucher: v(B, D) })) === "voucher" && (await no(D, { voucher: v(M, D) })) === "voucher", "started again: the refused one and what it let in stay out, and their vouchers count for nothing");
  r = await refuse(c2, [A.id], full);
  ok(r?.checked === false && r.removed === 1, "…and the older list is still an older one", r);
  ok((await no(A)) === "browser-removed" && !!(await come(A, { code: L.pairing().code })).key, "one that was thrown out comes back by a code from the host itself");
  void a2; await L.stop();
}
const vouchReal = (a, b, o = {}) => vouch(a, b, { host: real.id, hostKey: real.key, at: Date.now(), ...o });
{
  const A = browser("A"), B = browser("Firefox on Linux");
  const a = await come(A, { code: T.pairing().code });
  ok(a.reply.result?.paired === "new" && a.reply.result.identities === 1, "paired over the channel with an identity; the host says it takes them", a.reply);
  const v = vouchReal(A, B);
  a.client.close(); await within(a.client.closed);
  const b = await come(B, { voucher: v });
  ok(b.reply.result?.paired === "new" && b.reply.result.device.via === "device", "the first browser closed, the second comes with its voucher: in", b.reply);
  ok(lines.some((l) => l.includes(`let in by a voucher from ${fingerprint(keyOf(a.device))}`)), "the host's log says by whose voucher");
  const no = await come(browser(), {});
  ok(no.reply.error?.code === ERR.NOT_ALLOWED && no.reply.error.data.reason === "unknown" && no.reply.error.data.identities === 1 && (await within(no.client.closed)).code === 4401, "one without: refused and closed, and told that this host takes vouchers", no.reply);
  const a2 = await come(A);
  ok(a2.reply.result?.paired === "known" && await until(() => b.client.notes.some((n) => n.method === "device.removed" && n.params.fingerprint === fingerprint(keyOf(a.device))), 3000) && !b.client.notes.some((n) => n.method === "device.added"), "the first again, with a new channel key: known; the others hear that its old key is gone, not of a new device", { r: a2.reply, notes: b.client.notes });
  const a3 = await come(A);
  ok((await within(a2.client.closed)).code === 4409 && a3.reply.result?.paired === "known", "a newer key: the older one's connection ends, with a code of its own (not \"removed\")", a2.client.closeInfo);
  ok(ended.join() === [a, a2].map((x) => keyOf(x.device)).join(), "…and what it had running here under that key, its terminals say, ends as a removed one's does", ended);
  const note = browser("C"), c = await come(note, { voucher: vouchReal(A, note) });
  ok(await until(() => a3.client.notes.some((m) => m.method === "device.added" && m.params.name === "C" && m.params.via === "device"), 3000), "the others are told who came", a3.client.notes);
  const list = (await a3.client.call("device.list", {})).result.devices;
  ok(list.length === 3 && list.find((d) => d.current).identity === A.id, "device.list has the identities");
  const r = await a3.client.call("device.refuse", { identities: [B.id] });
  ok(r.result?.removed === 1 && (await within(b.client.closed)).code === 4403, "device.refuse: the removed browser's live connection ends at once", r);
  ok(Array.isArray(r.result.also) && !r.result.also.length, "…and the answer says that nothing else went", r);
  const back = await come(B, { voucher: v });
  ok(back.reply.error?.data?.reason === "browser-removed", "…and its voucher doesn't bring it back", back.reply);
  const forgot = await a3.client.call("device.remove", { key: keyOf(c.device), forget: true });
  ok(forgot.result?.removed === true && (await come(note, { voucher: vouchReal(A, note) })).reply.result?.paired === "new", "device.remove with forget: gone, and it may be vouched for again");
  const F = browser("F"), f = await come(F, { voucher: vouchReal(A, F) }), G = browser("G"), g = await come(G, { voucher: vouchReal(F, G) });
  const seenF = (await a3.client.call("device.list", {})).result.devices.find((d) => d.name === "F");
  ok(seenF?.letIn?.join() === fingerprint(keyOf(g.device)), "device.list says whom each let in, so that it can be said before it's removed", seenF);
  const r2 = await a3.client.call("device.remove", { key: keyOf(f.device) });
  ok(r2.result?.removed === true && r2.result.letIn?.length === 1 && r2.result.letIn[0].name === "G" && r2.result.letIn[0].fingerprint === fingerprint(keyOf(g.device)) && !g.client.closeInfo, "device.remove says what that one let in, which stays", r2);
  {
    const P = browser("P"), p = await come(P, { voucher: vouchReal(A, P) }), Q = browser("Q"), q = await come(Q, { voucher: vouchReal(P, Q) }), W = browser("W"), w = await come(W, { voucher: vouchReal(P, W) });
    const byQ = await q.client.call("device.remove", { key: keyOf(p.device) });
    ok(byQ.result?.removed === true && byQ.result.letIn?.map((x) => x.name).join() === "W", "device.remove: the one that asks isn't among those that the removed one let in", byQ);
    const V = browser("V"), y = await come(V, { voucher: vouchReal(W, V) }), forgets = await q.client.call("device.remove", { key: keyOf(w.device), forget: true });
    ok(forgets.result?.removed === true && !("letIn" in forgets.result) && !y.client.closeInfo, "…and with forget none are named", forgets);
    for (const x of [y, q]) await a3.client.call("device.remove", { key: keyOf(x.device) });
  }
  {
    // P let in Q and W, Q let in V, W let in X; Q asks: P goes with W and X, and Q stays, with V. All at once
    const [P, Q, V, W, X] = ["P2", "Q2", "V2", "W2", "X2"].map((n) => browser(n)), p = await come(P, { voucher: vouchReal(A, P) }), q = await come(Q, { voucher: vouchReal(P, Q) }), v2 = await come(V, { voucher: vouchReal(Q, V) }), w = await come(W, { voucher: vouchReal(P, W) }), x = await come(X, { voucher: vouchReal(W, X) });
    const all = async () => (await a3.client.call("device.list", {})).result, had = await all(), names = (l) => l?.map((d) => d.name).sort().join();
    const no = await q.client.call("device.remove", { key: keyOf(q.device), its: true }), odd = await q.client.call("device.remove", { key: keyOf(p.device), its: true, forget: true });
    ok(had.its === true && no.error && odd.error && (await all()).devices.length === had.devices.length, "device.remove with its: never the one that asks, nor with forget: nothing is changed", [had.its, no, odd]);
    const r = await q.client.call("device.remove", { key: keyOf(p.device), its: true });
    ok(r.result?.removed === true && names(r.result.also) === "W2,X2", "…the one named goes with all that it let in, at any remove, and the answer names them", r);
    ok((await Promise.all([p, w, x].map((c) => within(c.client.closed)))).every((c) => c.code === 4403) && !q.client.closeInfo && !v2.client.closeInfo && names((await all()).devices.filter((d) => /2$/.test(d.name))) === "Q2,V2", "…their connections end at once; the one that asked stays, and what it let in");
    const again = await come(P, { voucher: vouchReal(A, P) }), mine = await come(W, { voucher: vouchReal(A, W) }), theirs = await come(X, { voucher: vouchReal(P, X) });
    ok(again.reply.error?.data?.reason === "browser-removed" && !!theirs.reply.error && mine.reply.result?.paired === "new", "…it isn't let in again, nor can it let in another; one that went with it can be, by a browser that's still here", [again.reply, theirs.reply, mine.reply]);
    const w2 = await a3.client.call("device.remove", { key: keyOf(mine.device), its: true }), gone = await a3.client.call("device.remove", { key: keyOf(p.device), its: true });
    ok(w2.result?.removed === true && !w2.result.also.length && gone.result?.removed === false, "…one that let in nobody: itself alone; one that isn't here any more: said", [w2, gone]);
    for (const c of [v2, q]) await a3.client.call("device.remove", { key: keyOf(c.device) });
  }
  const r3 = await a3.client.call("device.refuse", { identities: [F.id] });
  ok(r3.result?.removed === 0 && !r3.result.also.length && r3.result.stay.map((x) => x.name).join() === "G" && !g.client.closeInfo, "device.refuse at a host that never took a list: what it let in stays, and the answer names it", r3);
  await lists();
  await longLists();
  for (const [what, m, p] of [["an identity of another form", "device.refuse", { identities: ["x"] }], ["more than 200", "device.refuse", { identities: Array.from({ length: 201 }, key) }], ["no list", "device.refuse", {}], ["a list that is none", "device.refuse", { identities: [], list: "x" }], ["a list of no account", "device.refuse", { identities: [], list: { of: { site: "x" }, chain: ["x"] } }], ["a list with no entry", "device.refuse", { identities: [], list: { of: OF, chain: [] } }], ["a list of more entries than one may have", "device.refuse", { identities: [], list: { of: OF, chain: Array(LIST_MAX.entries + 1).fill("x") } }], ["a longer one than one may be", "device.refuse", { identities: [], list: { of: OF, chain: ["x".repeat(LIST_MAX.chars), "x"] } }], ["an ask that is neither", "device.refuse", { identities: [], ask: 1 }], ["forget that isn't yes or no", "device.remove", { key: key(), forget: "yes" }]])
    ok((await a3.client.call(m, p)).error?.code === ERR.BAD_PARAMS, `${m} with ${what}: refused`);
  const d = newDevice(), bad = await pairedClient({ ...at, device: d }, { identity: { key: "x" } });
  ok(bad.reply.error?.code === ERR.BAD_PARAMS, "a hello whose identity isn't one: refused, never read as none", bad.reply);

  // a page from before this: exactly its hello
  const old = newDevice(), first = await pairedClient({ yes: T, ...at, device: old }, { code: T.pairing().code });
  ok(first.reply.result?.paired === "new", "a page from before this pairs as it did");
  // …updated while it's connected, its keys here only after its hello
  const X = browser("X"), late = (o = {}) => first.client.call("device.identify", { identity: says(o.as ?? X, o.ch ?? keyOf(old), { host: real }) });
  ok((await late({ ch: key() })).error?.code === ERR.NOT_ALLOWED && (await first.client.call("device.identify", {})).error?.code === ERR.BAD_PARAMS && (await a3.client.call("device.list", {})).result.devices.every((x) => x.identity !== X.id),
    "device.identify signed for another channel key, or with no identity: refused");
  const said = await late();
  ok(!!said.result && (await a3.client.call("device.list", {})).result.devices.find((x) => x.key === keyOf(old))?.identity === X.id && !first.client.closeInfo, "device.identify: kept with the device, and its connection goes on", said);
  ok(!!(await late()).result && (await late({ as: browser() })).error?.code === ERR.NOT_ALLOWED, "…said again: the same; another than before: refused");
  const Y = browser("Y"), y = await come(Y, { voucher: vouchReal(X, Y) });
  ok(y.reply.result?.paired === "new", "…and it can vouch for another now", y.reply);
  const { client: none } = await connectClient({ ...at, device: newDevice() });
  const early = await none.call("device.identify", { identity: says(X, keyOf(old), { host: real }) });
  ok(!early.result && !early.timeout && (early.error || early.closed), "…never before hello", early);
  first.client.close(); await within(first.client.closed);
  const again = await pairedClient({ ...at, device: old }, {});
  ok(again.reply.result?.paired === "known" && ["protocol", "host", "client", "device", "paired", "beat"].every((k) => k in again.reply.result), "…and comes back, with all it reads in the answer");
  ok((await again.client.call("device.remove", { key: keyOf(old) })).result?.removed === true || again.client.closeInfo?.code === 4403, "…and forgets the host as it did");
}
// ---- a host from before this: its table has hello without the field, and no device.refuse
{
  const t2 = new VerbTable(), s = new Sessions({ path: join(home, "before.json"), now });
  t2.register({ name: "hello", params: (raw) => ({ kind: raw.client.kind, code: raw.code }), handler: (p, ctx) => { const r = s.hello(ctx.conn.key, p); return r.ok ? { paired: r.paired } : { reason: r.reason }; } });
  const A = browser(), B = browser(), ch = key(), chB = key();
  const hello = (k, extra) => t2.call("hello", { client: { kind: "browser" }, ...extra }, { peer: { kind: "browser", id: k }, conn: { key: k } });
  const a = await hello(ch, { code: s.newCode().code, identity: says(A, ch) }), b = await hello(chB, { identity: says(B, chB, { voucher: vouch(A, B) }) });
  ok(a.result.paired === "new" && a.result.identities === undefined && b.result.reason === "unknown" && b.result.identities === undefined, "a host from before this reads past the identity: the code pairs, a voucher doesn't, and neither answer says it takes them", [a, b]);
  ok((await t2.call("device.refuse", { identities: [B.id] }, { peer: { kind: "browser", id: ch } })).error?.code === ERR.UNKNOWN_METHOD, "…and it has no device.refuse: an unknown method, which the page can tell from a no");
}
T.stop();
done();
