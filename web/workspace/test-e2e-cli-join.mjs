// ci: web-runner order=602 runner=bun
// How a command-line device joins an account (web/workspace/e2e/cli-join.mjs; plans/sb-cloud-login-join.md): the one-time
// code, what is derived from it, and the envelope of each message, with fixed vectors (e2e/vectors/cli-join.json, which
// the command line's own implementation is held to) checked here against Node's crypto, written out by hand. Every change
// to a message, its place, its direction or its exchange is refused, and a refusal leaves the exchange where it was.
//   bun web/workspace/test-e2e-cli-join.mjs          (--write: the vectors made anew)
import { createHash, createHmac, hkdfSync } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fleetCore } from "./fleet/install.ts";
import { CliJoinChannel, CLI_ACCESS, CLI_ENVELOPE_MAX, cliAccessHash, newCliCode, readCliCode } from "./e2e/cli-join.mjs";
import { commitOf, parsePhase, phaseText, shortCode, MESSAGE_MAX } from "./e2e/enroll-wire.ts";

let failures = 0, count = 0;
const ok = (c, what, detail) => { count++; if (!c) { failures++; console.log("FAIL", what, detail === undefined ? "" : JSON.stringify(detail)); } };
const F = fleetCore();
const refused = async (f) => { try { await f(); return "none"; } catch (e) { return e?.code ?? String(e); } };
const DEV = "https://dev.sagebrush.space", PROD = "https://sagebrush.space";
const A = "0a1b2c3d-4e5f-4601-8203-0405060708ff", A2 = "0a1b2c3d-4e5f-4601-8203-0405060708fe";
const K = Uint8Array.from({ length: 20 }, (_, i) => 200 + i);

// ---- the code
const code = await newCliCode({ aud: DEV, account: A }, K), prod = await newCliCode({ aud: PROD, account: A }, K);
ok(/^sbdev1-[a-z2-7]{62}$/.test(code) && /^sb1-[a-z2-7]{62}$/.test(prod), "a code: its site's prefix and 62 characters", { code, prod });
const c = await readCliCode(code), cp = await readCliCode(prod), c2 = await readCliCode(await newCliCode({ aud: DEV, account: A2 }, K));
ok(c.aud === DEV && c.account === A && cp.aud === PROD && cp.account === A, "it reads back: its site and its account");
ok((await newCliCode({ aud: DEV, account: A })) !== (await newCliCode({ aud: DEV, account: A })), "two made one after the other differ");
ok((await readCliCode(`  ${code}\r\n`)).session === c.session, "white space around it is dropped");
const all = [c, cp, c2].flatMap((x) => [x.session, x.access, F.b64(x.auth)]);
ok(new Set(all).size === 9, "the session, the access and the key differ from each other, between sites and between accounts");
ok(F.isId(c.session) && CLI_ACCESS.test(c.access) && c.auth.length === 32 && c.accessHash === (await cliAccessHash(c.access)), "each in its form");
const wrong = [];
for (let i = 0; i < code.length; i++) {
  const x = code[i] === "a" ? "b" : "a";
  if ((await refused(() => readCliCode(code.slice(0, i) + x + code.slice(i + 1)))) !== "bad_code") wrong.push(i);
}
ok(wrong.length === 0, "any one character changed: refused", wrong);
for (const [what, t] of [["cut short", code.slice(0, -1)], ["a character more", code + "a"], ["the other site's prefix", code.replace("sbdev1", "sb1")], ["in capitals", code.toUpperCase()], ["a space inside", code.slice(0, 20) + " " + code.slice(20)], ["nothing", ""], ["not text", 7], ["pasted twice", code + "\n" + code], ["very long", " ".repeat(300) + code]])
  ok((await refused(() => readCliCode(t))) === "bad_code", `a code ${what}: refused`);
{
  let said = "";
  try { await readCliCode(code.slice(0, -1)); } catch (e) { said = String(e.message); }
  ok(said !== "" && !said.includes(code.slice(7, 20)), "the refusal repeats none of it");
  // (the last character of the 58 has two bits that mean nothing: only the spelling with zeros is a code)
  const body = code.slice(7, 65), last = body.at(-1), B32 = "abcdefghijklmnopqrstuvwxyz234567", other = body.slice(0, -1) + B32[B32.indexOf(last) + 1];
  const h = createHash("sha256").update("sagebrush.e2e.cli-code.v1\nsbdev1\n" + other).digest();
  const chk = [h[0] >> 3, ((h[0] & 7) << 2) | (h[1] >> 6), (h[1] >> 1) & 31, ((h[1] & 1) << 4) | (h[2] >> 4)].map((x) => B32[x]).join("");
  ok((await refused(() => readCliCode(`sbdev1-${other}${chk}`))) === "bad_code", "another spelling of the same bytes, its check right: refused");
}
for (const [what, a, k] of [["another site", { aud: "https://example.com", account: A }], ["an account that isn't an id", { aud: DEV, account: "x" }], ["a short secret", { aud: DEV, account: A }, K.slice(1)]]) {
  let threw = false;
  try { await newCliCode(a, k); } catch { threw = true; }
  ok(threw, `no code is made for ${what}`);
}

// ---- the same by Node's crypto, written out by hand
const byHand = (use, n) => Buffer.from(hkdfSync("sha256", K, "sagebrush.e2e.cli-invite.v1", `{"account":"${A}","aud":"${DEV}","use":"${use}"}`, n));
ok(byHand("access", 32).toString("base64url") === c.access && byHand("auth", 32).equals(Buffer.from(c.auth)) && F.idOfBytes(new Uint8Array(byHand("session", 16))) === c.session, "HKDF-SHA256, the salt and the info as documented");
ok(createHash("sha256").update(byHand("access", 32)).digest("base64url") === c.accessHash, "the server's half: SHA-256 of the access bytes");

// ---- a whole exchange, with the messages of today's enrollment
const k32 = (x) => F.b64(new Uint8Array(32).fill(x)), nN = new Uint8Array(32).fill(21), nE = new Uint8Array(32).fill(22);
const device = { id: F.idOfBytes(new Uint8Array(16).fill(1)), name: "build server", kind: "cli", sign: k32(3), kem: k32(4) };
const browser = { id: F.idOfBytes(new Uint8Array(16).fill(2)), sign: k32(5) };
const e2eId = F.idOfBytes(new Uint8Array(createHash("sha256").update("sagebrush-account\n" + A).digest().subarray(0, 16)));
const msgs = [
  { v: 1, account: e2eId, device, commit: await commitOf(device, nN) },
  { v: 1, device: browser, head: { seq: 7, hash: k32(8) }, nE: F.b64(nE) },
  { v: 1, nN: F.b64(nN) },
  { v: 1, draft: { op: "add", pop: null, x: "é “quoted” \"\\ 𝔸" }, enc: k32(11) },
  { v: 1, mac: k32(12), cosig: F.b64(new Uint8Array(64).fill(13)) },
].map(phaseText);
const side = (me, code = c) => new CliJoinChannel(code, me);
const pair = async (upTo) => { const d = side("device"), b = side("browser"); for (let i = 0; i < upTo; i++) { const [from, to] = i % 2 ? [b, d] : [d, b]; await to.open(await from.seal(msgs[i])); } return { d, b, next: upTo % 2 ? b : d, other: upTo % 2 ? d : b }; };
const sent = [];
{
  const d = side("device"), b = side("browser");
  for (let i = 0; i < 5; i++) { const [from, to] = i % 2 ? [b, d] : [d, b]; const t = await from.seal(msgs[i]); sent.push(t); ok((await to.open(t)) === msgs[i], `message ${i + 1} arrives as it was`); }
  ok(d.count === 5 && b.count === 5 && (await refused(() => d.seal("more"))) === "order" && (await refused(() => b.seal("more"))) === "order", "five messages, and no more");
  let prev = "";
  const good = sent.every((t, i) => {
    const msg = JSON.stringify(msgs[i]), from = i % 2 ? "browser" : "device";
    const mac = createHmac("sha256", byHand("auth", 32)).update(`sagebrush.e2e.cli-join-mac.v1\n{"account":"${A}","aud":"${DEV}","from":"${from}","msg":${msg},"n":${i + 1},"prev":"${prev}","session":"${c.session}"}`).digest("base64url");
    const want = `{"from":"${from}","mac":"${mac}","msg":${msg},"n":${i + 1},"v":1}`;
    prev = createHash("sha256").update(`sagebrush.e2e.cli-join-prev.v1\n{"envelope":${JSON.stringify(want)},"prev":"${prev}"}`).digest("base64url");
    return t === want;
  });
  ok(good, "each envelope, its MAC and the hash of those before it, as documented");
}

// ---- what is refused, at each place in the exchange; and the true message still opens after
for (let i = 0; i < 5; i++) {
  const { next, other } = await pair(i), t = await next.seal(msgs[i]), n = i + 1;
  const e = JSON.parse(t), text = (over) => F.canonText({ ...e, ...over });
  const far = await (async () => { const o = { ...c, auth: cp.auth }, d = side("device", o), b = side("browser", o); let last; for (let j = 0; j <= i; j++) { const [f, g] = j % 2 ? [b, d] : [d, b]; last = await f.seal(msgs[j]); await g.open(last); } return last; })();
  const elsewhere = async (code) => { const d = side("device", code), b = side("browser", code); let last; for (let j = 0; j <= i; j++) { const [f, g] = j % 2 ? [b, d] : [d, b]; last = await f.seal(msgs[j]); await g.open(last); } return last; };
  const history = i === 0 ? null : await (async () => { const d = side("device"), b = side("browser"); let last; for (let j = 0; j <= i; j++) { const [f, g] = j % 2 ? [b, d] : [d, b]; last = await f.seal(j === 0 ? msgs[0].replace("build server", "other server") : msgs[j]); await g.open(last); } return last; })();
  const macs = Buffer.from(e.mac, "base64url"); macs[31] ^= 1;
  const cases = [
    ["its text changed", text({ msg: e.msg + " " }), "bad_mac"],
    ["its MAC changed in the last bit", text({ mac: macs.toString("base64url") }), "bad_mac"],
    ["said to be from the other side", text({ from: e.from === "device" ? "browser" : "device" }), "bad_mac"],
    ["said to be another number", text({ n: n + 2 }), "bad_mac"],
    ["made with another code's key", far, "bad_mac"],
    ["of another session", await elsewhere({ ...c, session: c2.session }), "bad_mac"],
    ["of another account", await elsewhere({ ...c, account: A2 }), "bad_mac"],
    ["of the other site", await elsewhere({ ...c, aud: PROD }), "bad_mac"],
    ["with one more field", text({ x: 1 }), "bad_message"],
    ["of another version", text({ v: 2 }), "bad_message"],
    ["not canonical", JSON.stringify(e, null, 1), "bad_message"],
    ["with a short MAC", text({ mac: e.mac.slice(4) }), "bad_message"],
    ["with a message that isn't text", text({ msg: 1 }), "bad_message"],
    ["empty", "", "bad_message"], ["not text", null, "bad_message"], ["too long", text({ msg: "x".repeat(CLI_ENVELOPE_MAX) }), "bad_message"],
    ...(history ? [["after another history", history, "bad_mac"]] : []),
    // (sent back to who sent it is that side's own turn; an earlier one of the same sender's, again)
    ...(i >= 2 ? [["an earlier one again", sent[i - 2], "bad_mac"]] : []),
  ];
  for (const [what, m, want] of cases) { const r = await refused(() => other.open(m)); ok(r === want, `message ${n}, ${what}: ${want}`, r); }
  ok((await refused(() => next.open(t))) === "order" || (await refused(() => next.open(t))) === "bad_mac", `message ${n} given back to its sender: refused`);
  ok(other.count === i && (await other.open(t)) === msgs[i], `message ${n}: after all of those the true one still opens`);
}
{
  const { d } = await pair(0);
  ok((await refused(() => d.open(sent[0]))) === "order" && (await refused(() => d.seal(""))) === "bad_message" && (await refused(() => d.seal(7))) === "bad_message", "out of turn, or no text: refused");
  const [x, y] = await Promise.all([refused(() => d.seal(msgs[0])), refused(() => d.seal("another"))]);
  ok(x === "none" && y === "order" && d.count === 1, "two at once: one message");
  // (the largest message today's exchange allows, every character of it quoted, fits)
  const big = '"'.repeat(MESSAGE_MAX), s = side("device"), b = side("browser");
  ok((await b.open(await s.seal(big))) === big, "a message of 4 KiB, all quotes, fits");
  let threw = false;
  try { new CliJoinChannel(c, "server"); } catch { threw = true; }
  ok(threw, "a side is one of two");
}

// ---- the kind of device in message 1: each only in its own mailbox
{
  const inKind = (t, k) => { try { parsePhase(1, t, k); return true; } catch { return false; } };
  const br = msgs[0].replace('"kind":"cli"', '"kind":"browser"');
  ok(inKind(msgs[0], "cli") && !inKind(msgs[0]) && !inKind(msgs[0], "browser") && inKind(br) && !inKind(br, "cli"), "a command-line device only in a mailbox opened with a code, a browser only in the ordinary one");
}

// ---- the vectors
{
  const at = new URL("./e2e/vectors/cli-join.json", import.meta.url), e = { id: browser.id, sign: browser.sign };
  const v = {
    about: "A command-line device joining an account (web/workspace/e2e/cli-join.mjs): one code, what is derived from it, and a whole exchange. The keys and nonces are made up; the messages' forms are enroll-wire.ts's.",
    code, aud: DEV, account: A, account_e2e: e2eId, k: F.b64(K), session: c.session, access: c.access, access_hash: c.accessHash, auth: F.b64(c.auth),
    production_code: prod, production_session: cp.session,
    messages: msgs, envelopes: sent, nonce_device: F.b64(nN), nonce_browser: F.b64(nE), digits: await shortCode(c.session, device, e, nN, nE),
  };
  const text = JSON.stringify(v, null, 1) + "\n";
  if (process.argv.includes("--write")) writeFileSync(at, text);
  ok(/^\d{6}$/.test(v.digits) && readFileSync(at, "utf8") === text, "the fixed vectors");
}
console.log(failures ? `FAIL: ${failures} of ${count} checks` : `ok: a command-line device's code and messages, ${count} checks`);
process.exit(failures ? 1 : 0);
