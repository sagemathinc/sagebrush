// How a command-line device joins an account (plans/sb-cloud-login-join.md): the one-time code, what is derived from it,
// and the envelope each of the enrollment's five messages travels in. Pure, and the same for the browser, the command
// line and the tests; the server uses only the forms below (web/cloud/sync/cloud-cli.ts). The messages themselves are
// today's (enroll-wire.ts), and so are the six digits.
//
// The code is made in a browser that is one of the account's devices, and pasted into the command line:
//
//   sbdev1-<62 characters> or sb1-<62 characters>
//
// Its prefix names the site: a command line has the two origins built in and takes none from a code. Then, in base32:
// the account's id (16 bytes), a secret K (20 random bytes) and four characters that catch a bad paste. The server never
// sees K. Three values come from it (HKDF-SHA256), each bound to the site, the account and its use:
//
//   session   the mailbox's id. The server knows it.
//   access    opens the mailbox, once, together with message 1. The server has only its SHA-256 until then.
//   auth      never leaves the two sides. The key of the MAC on every message.
//
// So the server can change no message: neither the keys in them nor their order, their direction or the exchange they
// belong to. Each envelope's MAC covers the site, the account, the session, the message's number, who sent it, its text
// and a hash of every envelope before it; it is checked, in constant time, before anything of the message is used.
import { b64, canonText, enc, hkdf, hmacSha256, idOfBytes, parseCanonical, random, sha256, unb64 } from "./core/sealed-prims.mjs";

export const CLI_INVITE_SALT = "sagebrush.e2e.cli-invite.v1";
export const CLI_CODE_CHECK = "sagebrush.e2e.cli-code.v1\n";
export const CLI_JOIN_MAC = "sagebrush.e2e.cli-join-mac.v1\n";
export const CLI_JOIN_PREV = "sagebrush.e2e.cli-join-prev.v1\n";
/** a code's prefix, for the site it is for */
export const CLI_SITES = Object.freeze({ sbdev1: "https://dev.sagebrush.space", sb1: "https://sagebrush.space" });
/** an account's id, as the site writes it */
export const CLI_ACCOUNT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** `access`, or its hash: 32 bytes, base64url */
export const CLI_ACCESS = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;
/** an envelope's text at most, in UTF-8 bytes (its message is at most 4 KiB, and quoting it can double that) */
export const CLI_ENVELOPE_MAX = 10 << 10;
/** who sends each message: 1, 3 and 5 the new device; 2 and 4 the browser */
export const cliSender = (n) => (n % 2 === 1 ? "device" : "browser");

export class CliJoinError extends Error {
  /** @param {"bad_code" | "bad_message" | "bad_mac" | "order"} code */
  constructor(code, message) { super(message); this.code = code; }
}
const fail = (code, message) => { throw new CliJoinError(code, message); };

const B32 = "abcdefghijklmnopqrstuvwxyz234567";
const base32 = (b) => {
  let bits = 0, acc = 0, out = "";
  for (const x of b) {
    acc = (acc << 8) | x; bits += 8;
    while (bits >= 5) { out += B32[(acc >>> (bits - 5)) & 31]; bits -= 5; }
    acc &= (1 << bits) - 1;
  }
  return bits ? out + B32[(acc << (5 - bits)) & 31] : out;
};
/** (the one spelling only: the unused low bits of the last character are zero) */
const unbase32 = (s, len) => {
  const out = new Uint8Array(len);
  let bits = 0, acc = 0, n = 0;
  for (const c of s) {
    acc = (acc << 5) | B32.indexOf(c); bits += 5;
    if (bits >= 8 && n < len) { out[n++] = (acc >>> (bits - 8)) & 255; bits -= 8; acc &= (1 << bits) - 1; }
  }
  return base32(out) === s ? out : null;
};
const checkOf = async (prefix, body) => base32(await sha256(enc(CLI_CODE_CHECK + prefix + "\n" + body))).slice(0, 4);
const BODY = 58; // (36 bytes)
const FORM = new RegExp(`^(${Object.keys(CLI_SITES).join("|")})-([a-z2-7]{${BODY}})([a-z2-7]{4})$`);
const uuidOf = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("").replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");

/** A new code for `account` (its id on the site `aud`): the text the person copies. `K` is given only by tests. */
export async function newCliCode({ aud, account }, K = random(20)) {
  const prefix = Object.keys(CLI_SITES).find((p) => CLI_SITES[p] === aud);
  if (!prefix || typeof account !== "string" || !CLI_ACCOUNT.test(account) || !(K instanceof Uint8Array) || K.length !== 20) throw new TypeError("a code is for an account of one of the two sites");
  const hex = account.replaceAll("-", ""), b = new Uint8Array(36);
  for (let i = 0; i < 16; i++) b[i] = parseInt(hex.slice(2 * i, 2 * i + 2), 16);
  b.set(K, 16);
  const body = base32(b);
  return `${prefix}-${body}${await checkOf(prefix, body)}`;
}

/**
 * What a pasted code says: its site, its account, and what is derived from it. White space around it is dropped; anything
 * else that isn't exactly a code is refused (bad_code), and the refusal repeats none of it.
 */
export async function readCliCode(text) {
  const m = typeof text === "string" && text.length <= 200 ? FORM.exec(text.trim()) : null;
  const b = m && unbase32(m[2], 36);
  if (!b || (await checkOf(m[1], m[2])) !== m[3]) return fail("bad_code", "that isn't a whole Sagebrush code: copy it again from the browser");
  const aud = CLI_SITES[m[1]], account = uuidOf(b.subarray(0, 16)), K = b.slice(16);
  const derive = (use, n) => hkdf(K, enc(CLI_INVITE_SALT), enc(canonText({ account, aud, use })), n);
  const session = idOfBytes(await derive("session", 16)), access = await derive("access", 32), auth = await derive("auth", 32);
  return { aud, account, session, access: b64(access), accessHash: await cliAccessHash(b64(access)), auth };
}
/** What the server keeps of `access`. */
export const cliAccessHash = async (access) => b64(await sha256(unb64(access, 32)));

/** Whether two MACs are the same, in a time that doesn't depend on where they differ. */
function sameMac(a, b) {
  let d = a.length ^ b.length;
  for (let i = 0; i < 32; i++) d |= a[i] ^ b[i];
  return d === 0;
}

/**
 * One side of the exchange. The five messages go in order, each once: `seal` makes this side's next one, and `open` checks
 * the other side's next one and returns its text. An envelope that is refused changes nothing: the true one still opens.
 * Whoever sends an envelope again sends the same text again, never a new `seal`.
 */
export class CliJoinChannel {
  #auth; #me; #at; #n = 0; #prev = ""; #busy = false;
  /** @param {{ aud: string, account: string, session: string, auth: Uint8Array }} code  what readCliCode gave
   *  @param {"device" | "browser"} me */
  constructor(code, me) {
    if (me !== "device" && me !== "browser") throw new TypeError("a side is device or browser");
    this.#auth = code.auth.slice(); this.#me = me;
    this.#at = Object.freeze({ account: code.account, aud: code.aud, session: code.session });
  }
  /** how many messages have gone both ways */
  get count() { return this.#n; }

  async seal(msg) {
    return this.#one(async () => {
      const n = this.#n + 1, from = cliSender(n);
      if (n > 5 || from !== this.#me) fail("order", "it is the other side's turn");
      if (typeof msg !== "string" || msg === "") fail("bad_message", "a message is text");
      const text = canonText({ from, mac: b64(await this.#mac(n, from, msg)), msg, n, v: 1 });
      if (enc(text).length > CLI_ENVELOPE_MAX) fail("bad_message", "a message that is too long");
      await this.#took(n, text);
      return text;
    });
  }
  async open(text) {
    return this.#one(async () => {
      const n = this.#n + 1, from = cliSender(n);
      if (n > 5 || from === this.#me) fail("order", "it is this side's turn");
      let e, mac;
      try {
        if (typeof text !== "string" || text.length > CLI_ENVELOPE_MAX) throw new Error();
        e = parseCanonical(enc(text), CLI_ENVELOPE_MAX);
        if (Object.keys(e).join() !== "from,mac,msg,n,v" || e.v !== 1 || typeof e.msg !== "string") throw new Error();
        mac = unb64(e.mac, 32);
      } catch {
        return fail("bad_message", "not a message of this exchange");
      }
      if (e.n !== n || e.from !== from || !sameMac(mac, await this.#mac(n, from, e.msg))) fail("bad_mac", "a message that the other side didn't send, or not here: stop, and start again with a new code");
      await this.#took(n, text);
      return e.msg;
    });
  }

  #mac(n, from, msg) { return hmacSha256(this.#auth, enc(CLI_JOIN_MAC + canonText({ ...this.#at, from, msg, n, prev: this.#prev }))); }
  async #took(n, text) {
    this.#prev = b64(await sha256(enc(CLI_JOIN_PREV + canonText({ envelope: text, prev: this.#prev }))));
    this.#n = n;
  }
  /** (one at a time: two at once would both be the same message) */
  async #one(f) {
    if (this.#busy) fail("order", "one message at a time");
    this.#busy = true;
    try { return await f(); } finally { this.#busy = false; }
  }
}
