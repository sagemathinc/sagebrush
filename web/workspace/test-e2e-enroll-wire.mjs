// ci: web-runner order=601 runner=bun
// Second-device enrollment, the wire (e2e/enroll-wire.ts; notes e2e-enroll-protocol r8): the five mailbox messages'
// closed schemas (exact keys, exact forms, at most 4 KiB, canonical text, refused before any crypto) and the short
// code (framed inputs, 64 bits mod 10^6, six digits with leading zeros), with fixed vectors.
//   bun web/workspace/test-e2e-enroll-wire.mjs
import { fleetCore } from "./fleet/install.ts";
import { parsePhase, phaseText, commitOf, shortCode, addHashOf, MESSAGE_MAX } from "./e2e/enroll-wire.ts";

let failures = 0, count = 0;
const ok = (cond, what) => { count++; if (!cond) (failures++, console.log("FAIL", what)); };
const F = fleetCore();
const refused = (phase, text) => { try { parsePhase(phase, text); return false; } catch (e) { return e?.code === "bad_message"; } };
const bytes = (n, fill) => new Uint8Array(n).fill(fill);
const k32 = (fill) => F.b64(bytes(32, fill));

const ID1 = F.idOfBytes(bytes(16, 1)), ID2 = F.idOfBytes(bytes(16, 2));
const device = { id: ID1, name: "Firefox on laptop", kind: "browser", sign: k32(3), kem: k32(4) };
const p1 = { v: 1, account: "abcdefghijklmnopqrstuvwxyz", device, commit: k32(5) };
const p2 = { v: 1, device: { id: ID2, sign: k32(6) }, head: { seq: 7, hash: k32(8) }, nE: k32(9) };
const p3 = { v: 1, nN: k32(10) };
const p4 = { v: 1, draft: { op: "add", pop: null, x: 1 }, enc: k32(11) };
const p5 = { v: 1, mac: k32(12), cosig: F.b64(bytes(64, 13)) };
const good = [p1, p2, p3, p4, p5];

// ---- each phase's canonical message parses back to itself
good.forEach((m, i) => {
  const t = phaseText(m);
  ok(JSON.stringify(parsePhase(i + 1, t)) === JSON.stringify(JSON.parse(t)), `phase ${i + 1}: its canonical text parses`);
});

// ---- closed schemas: an extra key, a missing key, a wrong length, the wrong phase, non-canonical text, too large
good.forEach((m, i) => {
  const ph = i + 1;
  ok(refused(ph, phaseText({ ...m, extra: 1 })), `phase ${ph}: an extra key refused`);
  const [first] = Object.keys(m).filter((k) => k !== "v");
  const { [first]: _drop, ...missing } = m;
  ok(refused(ph, phaseText(missing)), `phase ${ph}: a missing key (${first}) refused`);
  ok(refused(ph, phaseText({ ...m, v: 2 })), `phase ${ph}: another version refused`);
  ok(refused(ph, JSON.stringify(m, null, 1)), `phase ${ph}: non-canonical text refused`);
  ok(refused(ph === 5 ? 1 : ph + 1, phaseText(m)), `phase ${ph}'s message is refused as the next phase's`);
});
ok(refused(4, phaseText({ v: 1, body: p4.draft, enc: p4.enc })), "phase 4: the spelling `body` refused (only `draft`)");
ok(refused(4, phaseText({ v: 1, body: p4.draft, draft: p4.draft, enc: p4.enc })), "phase 4: both `body` and `draft` refused");
ok(refused(4, phaseText({ ...p4, draft: { op: "add", pop: { enc: "x", mac: "y" } } })), "phase 4: a draft with pop already set refused");
ok(refused(4, phaseText({ ...p4, draft: { op: "remove", pop: null } })), "phase 4: a draft that isn't an add refused");
ok(refused(4, phaseText({ ...p4, draft: { op: "add", pop: null, pad: "x".repeat(3100) } })), "phase 4: a draft over 3 KiB refused");
ok(refused(1, phaseText({ ...p1, device: { ...device, kem: F.b64(bytes(31, 4)) } })), "phase 1: a 31-byte kem refused");
ok(refused(1, phaseText({ ...p1, device: { ...device, kind: "provisioned" } })), "phase 1: a kind other than browser refused");
ok(refused(1, phaseText({ ...p1, device: { ...device, name: "a\u0007b" } })), "phase 1: a control character in the name refused");
ok(refused(1, phaseText({ ...p1, device: { ...device, name: "x".repeat(65) } })), "phase 1: a name over 64 characters refused");
for (const [ch, what] of [["\u202e", "a right-to-left override"], ["\u2066", "a left-to-right isolate"], ["\u200b", "a zero-width space"], ["\ufeff", "a byte order mark"]])
  ok(refused(1, phaseText({ ...p1, device: { ...device, name: "a" + ch + "b" } })), `phase 1: ${what} in the name refused (it could spoof how E shows it)`);
ok(!refused(1, phaseText({ ...p1, device: { ...device, name: "Lena's Firefox — été" } })), "phase 1: an ordinary Unicode name is accepted");
ok(refused(1, phaseText({ ...p1, device: { ...device, id: "NOT-AN-ID" } })), "phase 1: a bad device id refused");
ok(refused(2, phaseText({ ...p2, head: { seq: -1, hash: p2.head.hash } })), "phase 2: a negative head seq refused");
ok(refused(2, phaseText(p2).replace('"seq":7', '"seq":9007199254740992')), "phase 2: an unsafe head seq refused");
ok(refused(5, phaseText({ ...p5, cosig: k32(13) })), "phase 5: a 32-byte cosig refused");
ok(refused(3, "x".repeat(MESSAGE_MAX + 1)), "a message over 4 KiB refused");
ok(refused(3, ""), "an empty message refused");
ok(refused(3, 42), "a message that isn't text refused");

// ---- the short code: fixed vectors, six digits, every input bound
const nN = bytes(32, 21), nE = bytes(32, 22), S = "aaaaaaaaaaaaaaaaaaaaaaaaaq";
const e = { id: ID2, sign: k32(6) };
const code = await shortCode(S, device, e, nN, nE);
ok(/^\d{6}$/.test(code), "the code is six digits: " + code);
ok(code === (await shortCode(S, device, e, nN, nE)), "the code is deterministic");
// (fixed vectors: these inputs give exactly these values, in every implementation)
const VECTOR = { code: "073829", commit: "faQ2S6mPFWR-dRPt-5FPedl9xyd5tVFWx7zrh2-qT_o" };
ok(code === VECTOR.code, "the code vector: " + code);
ok((await commitOf(device, nN)) === VECTOR.commit, "the commitment vector");
for (const [what, other] of [
  ["the session", () => shortCode("baaaaaaaaaaaaaaaaaaaaaaaaq", device, e, nN, nE)],
  ["N's kem", () => shortCode(S, { ...device, kem: k32(40) }, e, nN, nE)],
  ["N's sign key", () => shortCode(S, { ...device, sign: k32(41) }, e, nN, nE)],
  ["E's sign key", () => shortCode(S, device, { ...e, sign: k32(42) }, nN, nE)],
  ["nN", () => shortCode(S, device, e, bytes(32, 43), nE)],
  ["nE", () => shortCode(S, device, e, nN, bytes(32, 44))],
]) ok((await other()) !== code, `the code binds ${what}`);
// (framing: moving a byte from one input to the next changes the hash)
ok((await shortCode(S, device, e, bytes(31, 21), F.concat(bytes(1, 21), nE))) !== code, "inputs are framed: a byte moved between nN and nE changes the code");
// (leading zeros kept: some session gives a code below 100000 among a few hundred tries)
let small = null;
for (let i = 0; i < 400 && !small; i++) {
  const c = await shortCode(F.idOfBytes(bytes(16, i % 256).map((b, j) => (j === 0 ? i >> 8 : b))), device, e, nN, nE);
  if (c.startsWith("0")) small = c;
}
ok(small !== null && small.length === 6, "a code under 100000 keeps its leading zeros: " + small);
ok((await commitOf(device, nN)) !== (await commitOf(device, bytes(32, 45))), "the commitment binds nN");
ok((await addHashOf({ a: 1, b: 2 })) === (await addHashOf({ b: 2, a: 1 })), "the add hash is over canonical text (key order doesn't matter)");

console.log(`${count - failures}/${count} passed`);
process.exit(failures ? 1 : 0);
