// The person's devices this host knows, and how a new one gets in. A session is a device key (the client's Noise
// static key, channel.mjs), whichever way it connects (the relay or loopback): never its path, never a secret in a
// URL. Nothing is trusted because it's local: on a shared computer every agent and every user is local.
//   - Pairing: the host's one-time code (newCode, shown only in the host's own terminal or panel), given at hello by an
//     unknown key. Single use; it expires (codeTtlMs); after maxWrongCodes wrong tries it locks, and the person makes
//     a new one there (`sagebrush-host pair`: release/admin.ts). Without the code an unknown key is refused, on loopback too.
//   - Adding from a device the host knows (device.add): two steps, never one. The known device asks (the new key; the
//     host answers its fingerprint); the person compares that with the fingerprint the new device shows, and only then
//     does the known device confirm it, with that fingerprint. A confirmation with no request before it, a wrong
//     fingerprint or a late one is refused, and so is one from any device but the one that asked.
//   - Removing (device.remove): the key is forgotten and refused from then on (a removed key never pairs or is added
//     again: that device makes a new key); its live connections are ended at once (transport.ts, on `onChange`).
//   - Answered for: one let in by the code while others are here is unanswered: it's in the list, and can do nothing and is
//     told nothing (`allowed` is null: transport.ts), till the person says yes to it on another device (answer), or on the
//     host itself (answerByCode), by typing the twelve characters it shows (web/workspace/hostlink/device-code.ts). It asks
//     for that for askTtlMs, or till maxAskWrong wrong ones were typed; then it's to ask anew (askAgain), maxAsks times a day at most, by its key or its identity: after that
//     only the host's own command lets it in. At most maxWaiting wait at once, and maxNewADay come in a day without a yes: the next is
//     refused before the code is used up, and the others hear how many were (turnedAway). Never by its own word, nor that of one that is itself unanswered, or that it let in. What an
//     answered device let in, by the digits the person compared (device.add, a voucher), has its yes by that; so has a
//     host's only device, one that proves it's a browser that was answered for before, and all that a host from before this knew.
//     In the file they're apart (`unanswered`): a host from before this doesn't know them, and refuses them.
//   - Its own identity (link/vouch.ts): a browser or an app may also say, at hello, who it is in the person's account: a
//     signing key, by which it signs its channel key. It's kept with the device, and never changes. From then on that
//     browser comes back with a new channel key by itself (it signed out, and in again): the new key takes the old one's
//     place, and the old one is refused.
//   - Vouched for: a browser whose identity isn't known here is let in by a voucher, which one that is known here signed
//     for this host and that identity, both of one account, at most voucherTtlMs ago. No new right: a device could add another before
//     (device.add); this one needn't be connected at the same time. A voucher counts only while its signer is known here.
//   - Refusing identities (device.refuse): a paired browser says which ones the account has removed. They're gone here,
//     and refused, also with a voucher; what they signed for others counts for nothing from then on, also if this host's
//     code lets one of them in again. What they let in goes too, at any remove (letInBy), but for the one that calls and
//     the account's browsers. Which those are this host knows by the account's own signed list alone
//     (link/account-lists.ts), never by the caller's word. device.remove takes only the one named, and answers with the ones it
//     let in that are still here. device.remove refuses the removed browser's identity too, except to forget the
//     host itself (`forget`). Only the host's own one-time code lets a refused identity in again.
//   - Leaving (device.leave): a browser that is signed out says so itself. It has no way in from then on, and stays in the
//     list, as signed out, until it's removed: what it had signed is still the person's (peers/peers.ts), and a removal
//     takes that back. One that left longer than deviceIdleMs ago counts as let go for being idle.
//   - An idle limit: a device unused for deviceIdleMs is let go the same way (it pairs again); each device's last use is kept.
//     One nobody answered for goes after a week unused (UNANSWERED_MS).
//   - At most maxDevices: then pairing and adding are refused, saying why (never by forgetting another device).
//   - Every operation first lets go of idle devices and expired requests (prune), so what each answers is what
//     list() would show at that moment; and a change is in memory only once its file is written (commit): a write
//     that fails leaves both as they were.
// The file (sessions.json) is versioned (state-file.ts) at mode 0600. Version 0 is the prototype's list of remembered
// sessions: the ones paired with the code from a device key carry over; the rest (loopback sessions with no key, ones
// added without a fingerprint check, peer hosts) pair again. What identities added is written so that a host from before
// them still reads the file, and keeps it: fields of a device's own, and refused identities among the removed keys (both
// are 32 bytes in base64url), last, and named again in `refused`: no number of channel keys pushes one out.
// Such a host, put back after an update, knows the same devices and refuses the same ones.
import { browserCode } from "../../web/workspace/hostlink/device-code.ts";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { DEFAULTS } from "./defaults.ts";
import { channelText, isVouchedKind, sameAccount, voucherText, type AccountNamed, type HostNamed, type Identity, type Voucher } from "./link/vouch.ts";
import { readState, writeState, type StateFormat } from "./state-file.ts";
import { b32lower, unb64u, verifySig } from "./relay/wire.ts";
import { CLIENT_KINDS, type ClientKind } from "./verbs.ts";

export type Device = { key: string; kind: ClientKind; name: string; via: "pair" | "device"; added: number; lastUsed: number; addedBy?: string;
  /** its signing key (verbs/global.ts), once it said it: what it signs is the person's */
  signer?: string;
  /** those it had before that one */
  before?: string[];
  /** who it is in the person's account (link/vouch.ts), once it said so */
  identity?: string;
  /** which account that is (accountOf) */
  account?: string;
  /** the identity of the device that let it in, if that one had one */
  letInBy?: string;
  /** of those above it that are gone from here, the nearest first: the identity of each, and what let it in (an identity, a
   *  fingerprint). So it's known still whom it came by, once the one between is gone */
  over?: string[];
  /** the channel keys it had here before, the newest last */
  was?: string[];
  /** it was refused, and let in again by this host's code: its vouchers count for nothing */
  mute?: true;
  /** nobody has said yet that it's the person's */
  unanswered?: true;
  /** …since when it asks for that, and how many wrong codes were typed for it */
  asks?: { at: number; wrong: number; /** the epoch it asks in (link/stop.ts); none: 0 */ epoch?: number };
  /** when the person said it's theirs, if that was later than `added` */
  yes?: number;
  /** …typed on this computer itself, as to a command-line device: it goes on with this host after a stop (link/stop.ts) */
  line?: true;
  /** whether it ever opened or typed in a terminal here, or had a notebook run; none: that isn't known, as it was here before
   *  this was noted. In the file with `ranAt`, its last use as that was said: a host from before this writes only the use */
  ran?: boolean };
/** Why a new browser's request for the person's yes is over. */
export type Over = "tries" | "time" | /** it has asked as often as it may for now */ "asked";
/** What came of a code typed for one. */
export type Answered = { answered: true; already?: true } | { answered: false; left: number } | { answered: false; over: Over };
/** a browser nobody answered for, and that doesn't come any more, is let go after this */
const UNANSWERED_MS = 7 * 86_400_000;
/** One with no way in any more, that nobody removed: since when, and whether it was let go as idle. */
export type Left = Device & { left: number; idle?: true };
type SessionsFile = { devices: Device[]; removed: string[]; /** which of `removed` are identities (none said: any may be) */ refused?: string[]; left?: Left[]; /** every signing key a device here has had */ signed?: string[]; /** those of either kind nobody has answered for */ unanswered?: (Device | Left)[];
  /** each request for the person's yes in the last day: by which channel key, and which identity, if it said one; `first`: as it
   *  came. None of one that got its yes */
  asked?: Asked[];
  /** one of these lists was too long once, and its oldest are gone */
  fell?: true;
  /** those refused in the last day as too many waited, or came */
  turned?: { key: string; at: number }[] };
type Asked = { key: string; at: number; id?: string; first?: true };

const KEY_RE = /^[A-Za-z0-9_-]{43}$/, SIGNER_RE = /^B[A-Za-z0-9_-]{86}$/;
/** a device's earlier channel keys kept */
const WAS = 20;
/** …and names of those gone above it: far more than a chain of additions has */
const OVER = 60, FP_RE = /^[A-Z2-7]{4}(-[A-Z2-7]{4}){3}$/;
const isDevice = (d: any): d is Device => !!d && KEY_RE.test(d.key) && CLIENT_KINDS.includes(d.kind) && typeof d.name === "string" && d.name.length <= 80 && (d.via === "pair" || d.via === "device") && Number.isSafeInteger(d.added) && Number.isSafeInteger(d.lastUsed) && (d.addedBy === undefined || typeof d.addedBy === "string") && (d.signer === undefined || (typeof d.signer === "string" && SIGNER_RE.test(d.signer))) && (d.before === undefined || (Array.isArray(d.before) && d.before.every((k: unknown) => typeof k === "string" && SIGNER_RE.test(k))))
  && [d.identity, d.account, d.letInBy].every((k) => k === undefined || KEY_RE.test(k)) && (d.mute === undefined || d.mute === true) && (d.ran === undefined || typeof d.ran === "boolean") && (d.asks === undefined || (!!d.asks && Number.isSafeInteger(d.asks.at) && Number.isSafeInteger(d.asks.wrong) && d.asks.wrong >= 0)) && (d.over === undefined || (Array.isArray(d.over) && d.over.length <= OVER && d.over.every((k: unknown) => typeof k === "string" && (KEY_RE.test(k) || FP_RE.test(k))))) && (d.was === undefined || (Array.isArray(d.was) && d.was.every((k: unknown) => typeof k === "string" && KEY_RE.test(k))));

/** A name as it's kept: what a device calls itself, so text on one line only, with nothing in it that isn't seen or that turns
 *  the direction of what's beside it, at most 40 long, never half a character. */
export const shortName = (s: string) => s.replace(/[\p{C}\p{Zl}\p{Zp}]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 40).replace(/[\ud800-\udbff]$/, "").trim();

/** Which account a browser says it's of, in one word: SHA-256 of its site, its id there and its key chain's generation. */
export const accountOf = (a: AccountNamed) => createHash("sha256").update(`sagebrush-host-account/1 ${JSON.stringify([a.site, a.account, a.generation])}`).digest("base64url");

export const SESSIONS: StateFormat<SessionsFile> = {
  name: "sessions",
  version: 1,
  initial: () => ({ devices: [], removed: [] }),
  migrations: {
    0: (d) => {
      if (!Array.isArray(d)) throw new Error("the prototype's sessions are a list");
      const now = Date.now();
      const devices = d.filter((x: any) => x && typeof x === "object" && !x.peerHost && x.via === "pair" && typeof x.dev === "string" && KEY_RE.test(x.dev))
        .map((x: any) => ({ key: x.dev, kind: "browser", name: "", via: "pair", added: Number.isSafeInteger(x.at) ? x.at : now, lastUsed: Number.isSafeInteger(x.seen) ? x.seen : now }));
      return { devices, removed: [] };
    },
  },
  check(d) {
    const f = d as SessionsFile;
    if (!Array.isArray(f?.devices) || !f.devices.every(isDevice)) throw new Error("devices: a list of devices");
    if (!Array.isArray(f.removed) || !f.removed.every((k) => KEY_RE.test(k))) throw new Error("removed: a list of keys");
    if (f.refused !== undefined && (!Array.isArray(f.refused) || !f.refused.every((k) => KEY_RE.test(k)))) throw new Error("refused: a list of keys");
    if (f.left !== undefined && (!Array.isArray(f.left) || !f.left.every((d) => isDevice(d) && Number.isSafeInteger(d.left)))) throw new Error("left: a list of devices");
    if (f.unanswered !== undefined && (!Array.isArray(f.unanswered) || !f.unanswered.every((d) => isDevice(d) && (!("left" in d) || Number.isSafeInteger(d.left))))) throw new Error("unanswered: a list of devices");
    const at = (x: any) => !!x && KEY_RE.test(x.key) && Number.isSafeInteger(x.at);
    if (f.asked !== undefined && (!Array.isArray(f.asked) || !f.asked.every((x) => at(x) && (x.id === undefined || KEY_RE.test(x.id))))) throw new Error("asked: a list of requests");
    if (f.turned !== undefined && (!Array.isArray(f.turned) || !f.turned.every(at))) throw new Error("turned: a list of keys");
    if (f.signed !== undefined && (!Array.isArray(f.signed) || !f.signed.every((k) => SIGNER_RE.test(k)))) throw new Error("signed: a list of signing keys");
    return f;
  },
};

/** One as it's written down. */
const noted = <T extends Device>(d: T): T => ({ ...d, ...(d.ran === false ? { ranAt: d.lastUsed } : {}) });

/** What names these as the ones that let others in: their identities, and the fingerprints of the keys they have and had. */
const namesOf = (l: Device[]) => new Set(l.flatMap((d) => [...(d.identity ? [d.identity] : []), ...[...(d.was ?? []), d.key].map(fingerprint)]));
/** Whether one of these let `d` in, or let in one that is gone and that `d` came by; not past one that `stays`, or is here (by
 *  its identity). */
const cameBy = (d: Device, names: ReadonlySet<string>, stays: (identity: string) => boolean) => {
  for (const n of [d.letInBy, d.addedBy, ...(d.over ?? [])]) if (n !== undefined) { if (names.has(n)) return true; if (stays(n)) return false; }
  return false;
};

/** A device key's fingerprint, for a person to compare on two screens: SHA-256 over a label and the key's 32 bytes,
 *  its first 80 bits in base32, upper case, in four groups (ABCD-EFGH-IJKL-MNOP). A client shows its own the same way. */
export function fingerprint(key: string): string {
  const raw = unb64u(key, 32);
  if (!raw) throw new Error("a device key is 32 bytes, base64url");
  const h = createHash("sha256").update("sagebrush-device-fingerprint/1 ").update(raw).digest();
  return b32lower(h.subarray(0, 10)).toUpperCase().match(/.{4}/g)!.join("-");
}
const normFp = (s: string) => s.toUpperCase().replace(/[^A-Z2-7]/g, "");

export type Refusal = "unknown" | "no-code" | "bad-code" | "locked" | "expired" | "removed" | "full" | "kind"
  /** its identity's signature isn't right, or isn't the identity this device said before */
  | "identity"
  /** its identity is refused here */
  | "browser-removed"
  /** by the account's own list of its browsers (link/account-chain.ts): it can't be asked for, isn't one to go by, or was begun anew */
  | "chain-unsure" | "chain-bad" | "chain-anew"
  /** the voucher isn't one for it here, or this host doesn't know who signed it */
  | "voucher"
  /** …too old, or dated ahead of this host's clock */
  | "voucher-old"
  /** …is good, but doesn't bring back one from before everything was stopped */
  | "voucher-stop"
  /** too many wait for the person's yes, or came today */
  | "many";
export type HelloOutcome = { ok: true; device: Device; paired: "new" | "known" } | { ok: false; reason: Refusal; message: string; fingerprint?: string };
export type SessionEvent = { type: "added"; device: Device; /** …again: it had signed out */ back?: true } | { type: "removed"; key: string; /** its earlier channel keys */ was?: string[] } | { type: "left"; key: string } | { type: "rekeyed"; was: string; device: Device } | { type: "answered"; key: string; /** one of the person's browsers said so by itself (signedBy) */ voucher?: boolean } | { type: "asks"; key: string; ends: number } | { type: "over"; key: string; why: Over } | { type: "turned"; n: number } | { type: "locked" };

export type SessionsOptions = {
  path: string;
  now?: () => number;
  codeTtlMs?: number;
  maxWrongCodes?: number;
  deviceIdleMs?: number;
  addTtlMs?: number;
  askTtlMs?: number;
  maxDevices?: number;
  voucherTtlMs?: number;
  /** how often everything here was stopped: a code, a request and a yes that's asked for count only while it stays the same */
  epoch?: () => number;
  /** whether a voucher that's good otherwise counts after a stop, for the browser with this channel key (link/stop.ts vouched) */
  voucher?: (key: string, v: { by: string; at: number; identity: string }) => boolean;
  /** this host, as a browser's statements name it: without it, no identity is taken */
  host?: HostNamed;
  onChange?: (e: SessionEvent) => void;
  /** a device is about to be removed, or signed out: no older copy of the file may ever come back (release/upgrade.ts endTrial) */
  beforeRemove?: () => void;
};

export class DeviceError extends Error { constructor(m: string, readonly reason?: Refusal) { super(m); } }
const NOT_HERE = "only a device that computer knows can do that";

// (said to a device that isn't paired, so never this host's real paths or user name)
const NEW_LINK = "To get a new one, run `~/.sagebrush-host/bin/current pair` on that computer (`bin/current pair --dir FOLDER` in Sagebrush's own folder there, if it was installed in another)";
const MSG: Record<Refusal, string> = {
  unknown: "This device isn't paired with that computer: open a pairing link from its own terminal or panel, or add it from a device already paired. " + NEW_LINK.replace("a new one", "a link") + ".",
  "no-code": "This pairing link has expired or was already used: each link works once. " + NEW_LINK + ".",
  "bad-code": "That pairing code is wrong, or a newer link has replaced this one. Open the newest link from that computer's own terminal or panel. " + NEW_LINK + ".",
  locked: "Pairing is locked after too many wrong codes. A new link made on that computer itself unlocks it. " + NEW_LINK + ".",
  expired: "This pairing link has expired. " + NEW_LINK + ".",
  removed: "This device was removed from that computer. To use it again, pair it with a new link. " + NEW_LINK + ".",
  full: "That computer has as many devices as it keeps: remove one first.",
  kind: "This device paired as another kind of client.",
  identity: "This browser couldn't prove who it is to that computer. Reload the page and try again.",
  "browser-removed": "This browser was removed from that computer. To use it again, pair it with a new link. " + NEW_LINK + ".",
  "chain-unsure": "That computer can't ask the site just now which of your browsers were removed, so it lets in none that's new to it. Try again in a few minutes. Or use a link. " + NEW_LINK + ".",
  "chain-bad": "That computer lets in no browser from outside: the site's list of your browsers isn't one it can rely on. Use Sagebrush on that computer itself, or pair this browser again with a new link. " + NEW_LINK + ".",
  "chain-anew": "Your account's keys were begun anew, and that computer knows your browsers by the old ones. Pair this browser again with a new link. " + NEW_LINK + ".",
  voucher: "That computer doesn't know this browser yet. Open Sagebrush in one of your browsers that uses it, and it lets this one in. Or use a link. " + NEW_LINK + ".",
  "voucher-stop": "Everything on that computer was stopped since this browser was here, so another browser can't let it in. " + NEW_LINK + ".",
  "voucher-old": "This browser was let in too long ago, or that computer's clock is wrong. Open Sagebrush in one of your browsers that uses it, and it lets this one in again. Or use a link. " + NEW_LINK + ".",
  many: "Too many new browsers wait for a yes on that computer, or came today. In a browser that uses it already, say yes or no to those that wait, or see them there with `~/.sagebrush-host/bin/current browsers`. Then open this link again, or a new one, if it has expired.",
};

/** What a refused one is told; and as its connection ends (a close has room for few words). */
export const refusalSays = (r: Refusal): string => MSG[r];
export const chainEnds = (r: "chain-bad" | "chain-anew" | "chain-unsure"): string => (r === "chain-anew" ? "your account's keys were begun anew: pair this browser again" : "the site's list of your browsers can't be relied on");

export class Sessions {
  private f: SessionsFile;
  private devices = new Map<string, Device>();
  private removed: Set<string>;
  private refused: Set<string>; // (those of `removed` that are identities)
  private left = new Map<string, Left>();
  private signed: string[] = [];
  private saved = new Map<string, number>(); // (each device's lastUsed as last written)
  private code: { hash: Buffer; expires: number; epoch: number } | null = null;
  private wrong = 0;
  private asked: Asked[];
  private turned: { key: string; at: number }[];
  private locked = false;
  private pending = new Map<string, { fingerprint: string; expires: number; by: string; name: string; kind: ClientKind; epoch: number }>();
  readonly o: Required<Omit<SessionsOptions, "onChange" | "beforeRemove" | "host">> & Pick<SessionsOptions, "onChange" | "beforeRemove" | "host">;

  constructor(o: SessionsOptions) {
    const D = DEFAULTS;
    this.o = { now: Date.now, codeTtlMs: D.codeTtlMs, maxWrongCodes: D.maxWrongCodes, deviceIdleMs: D.deviceIdleMs, addTtlMs: D.addTtlMs, askTtlMs: D.askTtlMs, maxDevices: D.maxDevices, voucherTtlMs: D.voucherTtlMs, epoch: () => 0, voucher: () => true, ...o };
    this.f = readState(o.path, SESSIONS);
    for (const l of [this.f.devices, this.f.left ?? [], this.f.unanswered ?? []]) for (const d of l as (Device & { ranAt?: number })[]) { if (d.ran === false && d.ranAt !== d.lastUsed) delete d.ran; delete d.ranAt; }
    for (const d of this.f.devices) { this.devices.set(d.key, d); this.saved.set(d.key, d.lastUsed); }
    this.removed = new Set(this.f.removed);
    this.refused = new Set(this.f.refused ?? this.f.removed);
    for (const d of this.f.left ?? []) this.left.set(d.key, d);
    for (const d of this.f.unanswered ?? []) { const x = { ...d, unanswered: true as const }; if ("left" in x) this.left.set(x.key, x); else { this.devices.set(x.key, x); this.saved.set(x.key, x.lastUsed); } }
    this.asked = this.f.asked ?? []; this.turned = this.f.turned ?? [];
    // (a file from before that list was: those its devices have now, and had)
    this.signed = [...new Set([...(this.f.signed ?? []), ...[...this.f.devices, ...(this.f.left ?? [])].flatMap((d) => [...(d.before ?? []), ...(d.signer ? [d.signer] : [])])])];
  }

  private now() { return this.o.now(); }
  /** Write the next devices, those that left and the removed keys (`refused`: which of the new ones are identities), and
   *  only then take them as this host's (a failed write throws, and nothing changes in memory). */
  private commit(devices: Map<string, Device>, removed: Set<string>, left = this.left, refused: string[] = [], { asked = this.asked, turned = this.turned }: { asked?: Asked[]; turned?: { key: string; at: number }[] } = {}) {
    const no = [...new Set([...this.refused, ...refused])].filter((k) => removed.has(k)), ids = new Set(no.slice(-DEFAULTS.maxRefusals)), keys = [...removed].filter((k) => !no.includes(k));
    const signed = new Set(this.signed); for (const d of devices.values()) if (d.signer) signed.add(d.signer);
    ({ devices, left } = this.traced(devices, left));
    const fell = !!this.f.fell || no.length > DEFAULTS.maxRefusals || keys.length > DEFAULTS.maxRemembered || left.size > DEFAULTS.maxRemembered;
    left = new Map([...left].slice(-DEFAULTS.maxRemembered));
    ({ devices, left } = this.passedOn(devices, left));
    const known = <T extends Device>(l: Iterable<T>) => [...l].filter((d) => !d.unanswered), open = [...devices.values(), ...left.values()].filter((d) => d.unanswered);
    // (one that says who it is only later has asked as that one all along)
    asked = asked.filter((x) => this.today(x.at)).map((x) => { const id = x.id ?? open.find((d) => d.key === x.key || d.was?.includes(x.key))?.identity; return id && !x.id ? { ...x, id } : x; });
    turned = turned.filter((x) => this.today(x.at));
    const f: SessionsFile = { devices: known(devices.values()).map(noted), removed: [...keys.slice(-DEFAULTS.maxRemembered), ...ids], refused: [...ids], left: known(left.values()).map(noted), signed: [...signed].slice(-DEFAULTS.maxRemembered), ...(open.length ? { unanswered: open.map(noted) } : {}), ...(asked.length ? { asked } : {}), ...(turned.length ? { turned } : {}), ...(fell ? { fell } : {}) };
    writeState(this.o.path, SESSIONS, f);
    this.f = f; this.devices = devices; this.removed = new Set(f.removed); this.refused = ids; this.left = left; this.signed = f.signed!; this.asked = asked; this.turned = turned;
    for (const d of devices.values()) this.saved.set(d.key, d.lastUsed);
  }
  private today(at: number) { return Math.abs(this.now() - at) < DEFAULTS.askDayMs; }
  /** The requests for a yes that this browser made in the last day, by any key or identity it has. */
  private askedBy(d: { key: string; was?: string[]; identity?: string }) { return this.asked.filter((x) => this.today(x.at) && (x.key === d.key || !!d.was?.includes(x.key) || (!!x.id && x.id === d.identity))); }
  /** Whether as many wait for a yes as may (but for this one), or, for one that's new, came in the last day. */
  private crowded(key: string, fresh = false) {
    return [...this.devices.values()].filter((d) => d.unanswered && d.key !== key && this.today(d.asks?.at ?? 0)).length >= DEFAULTS.maxWaiting
      || (fresh && this.asked.filter((x) => x.first && this.today(x.at)).length >= DEFAULTS.maxNewADay);
  }
  /** One was refused for that: counted once a day for each key (and not past what anybody needs to read). */
  private turnAway(key: string) {
    if (this.turned.some((x) => x.key === key && this.today(x.at)) || this.turnedAway() >= 99) return;
    try { this.commit(this.devices, this.removed, this.left, [], { turned: [...this.turned, { key, at: this.now() }] }); } catch { return; }
    this.emit({ type: "turned", n: this.turnedAway() });
  }
  /** Every key and identity this host knows now, of those that are here, left, were removed or refused, or wait; `whole`: none
   *  of them was ever forgotten for want of room (a list that's full may have lost some in a version that didn't say so). */
  everybody(): { names: string[]; whole: boolean } {
    const names = new Set<string>([...this.removed, ...this.asked.flatMap((x) => [x.key, ...(x.id ? [x.id] : [])]), ...this.turned.map((x) => x.key)]);
    for (const d of [...this.devices.values(), ...this.left.values()]) for (const k of [d.key, ...(d.was ?? []), ...(d.identity ? [d.identity] : [])]) names.add(k);
    return { names: [...names], whole: !this.f.fell && this.refused.size < DEFAULTS.maxRefusals && this.removed.size - this.refused.size < DEFAULTS.maxRemembered && this.left.size < DEFAULTS.maxRemembered };
  }
  /** How many were refused in the last day as too many waited, or came. */
  turnedAway(): number { return this.turned.filter((x) => this.today(x.at)).length; }
  private save() { this.commit(this.devices, this.removed); }
  /** Each one that a device let in before that device said its identity, with that identity: it stays what tells who let it
   *  in once the other is gone. */
  private traced(devices: Map<string, Device>, left: Map<string, Left>) {
    const loose = (d: Device) => d.addedBy !== undefined && d.letInBy === undefined;
    if (![...devices.values(), ...left.values()].some(loose)) return { devices, left };
    const by = new Map<string, string>();
    for (const d of [...this.devices.values(), ...this.left.values(), ...devices.values(), ...left.values()]) if (d.identity) for (const k of [...(d.was ?? []), d.key]) by.set(fingerprint(k), d.identity);
    const said = <T extends Device>(l: Map<string, T>) => new Map([...l].map(([k, d]) => { const id = loose(d) ? by.get(d.addedBy!) : undefined; return [k, id && id !== d.identity ? { ...d, letInBy: id } : d]; }));
    return { devices: said(devices), left: said(left) };
  }
  /** Each one below a device that isn't in these lists any more, with what let that one in. */
  private passedOn(devices: Map<string, Device>, left: Map<string, Left>) {
    const keys = new Set([...devices.values(), ...left.values()].flatMap((d) => [d.key, ...(d.was ?? [])]));
    const gone = [...this.devices.values(), ...this.left.values()].filter((x) => !keys.has(x.key)).map((x) => ({ x, names: namesOf([x]) }));
    if (!gone.length) return { devices, left };
    // (what `d` came by, up from the nearest that's gone: what let that one in now is what counts, not what had once. More than
    //  one of a chain may go at once)
    const over = (d: Device, past: readonly Device[] = []): string[] => {
      const l = [d.letInBy, d.addedBy, ...(d.over ?? [])].filter((n): n is string => n !== undefined), had = l.length - (d.over?.length ?? 0);
      for (const [i, n] of l.entries()) {
        const g = gone.find((g) => g.names.has(n) && !past.includes(g.x))?.x;
        if (!g) continue;
        const up = [g.identity, g.letInBy, g.addedBy].filter((n): n is string => n !== undefined);
        return [...l.slice(had, Math.max(had, i + 1)), ...up, ...over(g, [...past, g])];
      }
      return d.over ?? [];
    };
    const pass = <T extends Device>(l: Map<string, T>) => new Map([...l].map(([k, d]) => { const o = [...new Set(over(d))].filter((n) => n !== d.identity).slice(0, OVER); return [k, o.length ? { ...d, over: o } : d]; }));
    devices = pass(devices); left = pass(left);
    return { devices, left };
  }
  /** The devices, here or left, that these let in, and those that they did in turn; none that `stays`, nor what only such a
   *  one let in, be that one here or gone (`stays`: by its identity; `me`: the key of one that does anyway). `kept`: those that
   *  one of them let in, and that do stay. */
  private letInFrom(gone: Device[], identities: Iterable<string>, stays: (identity: string) => boolean = () => false, me?: string): { out: Device[]; kept: Device[] } {
    const names = new Set([...identities, ...namesOf(gone)]), out: Device[] = [], others = [...this.devices.values(), ...this.left.values()].filter((d) => !gone.includes(d));
    const safe = (d: Device) => d.key === me || (d.identity !== undefined && stays(d.identity));
    // (one that was gone and is here again came by whoever let it in last: past it, that counts)
    const here = new Set(others.flatMap((d) => d.identity ?? [])), ends = (k: string) => stays(k) || here.has(k);
    let rest = others.filter((d) => !safe(d));
    for (;;) {
      const next = rest.filter((d) => cameBy(d, names, ends));
      if (!next.length) return { out, kept: others.filter((d) => safe(d) && cameBy(d, names, ends)) };
      out.push(...next); for (const n of namesOf(next)) names.add(n);
      rest = rest.filter((d) => !next.includes(d));
    }
  }
  private emit(e: SessionEvent) { try { this.o.onChange?.(e); } catch {} }
  private idle(d: Device) { return this.now() - d.lastUsed > (d.unanswered ? Math.min(UNANSWERED_MS, this.o.deviceIdleMs) : this.o.deviceIdleMs); }
  private touch(d: Device) {
    d.lastUsed = this.now();
    // (written at most every lastUsedWriteMs per device: not worth a write per call)
    // (best effort: a failed write of a last use is tried again at the next one, and refuses nothing)
    if (d.lastUsed - (this.saved.get(d.key) ?? 0) > DEFAULTS.lastUsedWriteMs) { try { this.save(); } catch {} }
  }

  // ---- the one-time code: only from the host's own terminal or panel (never a verb)

  /** A new pairing code (any earlier one is gone, and a lock is lifted): 128 random bits, base32. */
  newCode(): { code: string; expires: number } {
    const code = b32lower(randomBytes(16)).toUpperCase();
    const expires = this.now() + this.o.codeTtlMs;
    this.code = { hash: createHash("sha256").update(code).digest(), expires, epoch: this.o.epoch() };
    this.wrong = 0; this.locked = false;
    return { code, expires };
  }
  cancelCode() { this.code = null; }
  pairing(): { state: "none" | "open" | "locked" | "expired"; expires?: number } {
    if (this.locked) return { state: "locked" };
    if (!this.code || this.code.epoch !== this.o.epoch()) return { state: "none" };
    if (this.now() > this.code.expires) return { state: "expired", expires: this.code.expires };
    return { state: "open", expires: this.code.expires };
  }

  /** A connection's hello: its device key (from the channel), and the code if it has one. */
  hello(key: string, o: { code?: string; kind: ClientKind; name?: string; identity?: Identity; /** by its code alone, whatever is known here of it (link/account-chain.ts) */ anew?: true }): HelloOutcome {
    const no = (reason: Refusal, extra: { fingerprint?: string } = {}): HelloOutcome => ({ ok: false, reason, message: MSG[reason], ...extra });
    if (!KEY_RE.test(key)) return no("unknown");
    if (this.old(key)) return no("removed");
    this.prune();
    const id = o.identity;
    // (its signature first: what is known here of an identity is said only to whoever has its key)
    if (id && !this.proven(key, o.kind, id)) return no("identity");
    const d = o.anew ? undefined : this.devices.get(key);
    if (d) {
      if (d.kind !== o.kind) return no("kind");
      if (id && d.identity === id.key && d.account !== accountOf(id.of)) return no("identity");
      const its = () => (d.unanswered && id?.voucher && typeof this.signedBy(key, o.kind, id, id.voucher) !== "string" ? this.said(this.devices.get(key)!, true) : this.devices.get(key)!);
      if (id && d.identity !== id.key) {
        // (never another than it said before: else a browser about to be removed could go on as somebody else)
        if (d.identity) return no("identity");
        if (this.removed.has(id.key)) { this.drop([d], []); return no("browser-removed"); }
        // (the same browser, known by another channel key too, since before it said who it is: this one is it now)
        const twin = this.byIdentity(id.key) ?? this.leftAs(id.key), { unanswered, asks, ...rest } = d, was = this.stands(twin) && !("left" in twin! && this.lapsed(twin as Left));
        this.replace(twin, { ...this.sameAs(twin, rest), ...(unanswered && !was ? { unanswered, asks } : {}), lastUsed: this.now(), identity: id.key, account: accountOf(id.of) });
        if (unanswered && was) this.emit({ type: "answered", key });
        return { ok: true, device: its(), paired: "known" };
      }
      this.touch(d);
      return { ok: true, device: its(), paired: "known" };
    }
    // (a browser this host knows, with a new channel key)
    const had = id && !o.anew ? this.byIdentity(id.key) : undefined;
    if (id && had) {
      if (had.kind !== o.kind) return no("kind");
      if (had.account !== accountOf(id.of)) return no("identity");
      const now = this.now();
      this.replace(had, { ...had, key, lastUsed: now, was: [...(had.was ?? []), had.key].slice(-WAS) });
      if (had.unanswered && id.voucher && typeof this.signedBy(key, o.kind, id, id.voucher) !== "string") this.said(this.devices.get(key)!, true);
      return { ok: true, device: this.devices.get(key)!, paired: "known" };
    }
    // (…that had signed out here, and is signed in again: what it proves is what it said when it was let in. One let go
    //  as idle, or signed out as long, is let in anew)
    const out = id && !o.anew ? this.leftAs(id.key) : undefined;
    if (id && out && !this.lapsed(out) && !this.removed.has(id.key)) {
      if (out.kind !== o.kind) return no("kind");
      if (out.account !== accountOf(id.of)) return no("identity");
      if (this.devices.size >= this.o.maxDevices) return no("full");
      if (out.unanswered && this.crowded(key)) { this.turnAway(key); return no("many"); }
      const { left: _l, idle: _i, ...rest } = out;
      this.replace(out, { ...rest, key, lastUsed: this.now(), was: [...(out.was ?? []), out.key].slice(-WAS) });
      return { ok: true, device: this.devices.get(key)!, paired: "known" };
    }
    if (id && o.code === undefined) {
      if (this.removed.has(id.key)) return no("browser-removed");
      if (id.voucher) return this.vouched(key, o.kind, id, id.voucher, no);
    }
    if (o.code === undefined) return no("unknown", { fingerprint: fingerprint(key) });
    if (this.locked) return no("locked");
    if (!this.code || this.code.epoch !== this.o.epoch()) { this.code = null; return no("no-code"); }
    if (this.now() > this.code.expires) { this.code = null; return no("expired"); }
    if (!this.isCode(o.code)) {
      if (++this.wrong >= this.o.maxWrongCodes) { this.locked = true; this.code = null; this.emit({ type: "locked" }); return no("locked"); }
      return no("bad-code");
    }
    // (at the cap: refused, saying why; the code stays usable once a device is removed)
    if (this.devices.size >= this.o.maxDevices) return no("full");
    // (the code says that somebody at this host's terminal had it, or saw it: whether that was the person, another device of
    //  theirs says, if there's any here)
    const now = this.now(), out2 = id && this.leftAs(id.key), asks = this.devices.size > 0 && !(id && this.stands(out2) && !this.lapsed(out2!) && !this.removed.has(id.key));
    if (asks && this.crowded(key, true)) { this.turnAway(key); return no("many"); }
    const often = asks && this.askedBy({ key, identity: id?.key }).length >= DEFAULTS.maxAsks;
    const dev: Device = { ran: false, ...this.sameAs(out2, {}), ...(asks ? { unanswered: true as const, asks: { at: now, wrong: often ? DEFAULTS.maxAskWrong : 0, epoch: this.o.epoch() } } : {}), key, kind: o.kind, name: shortName(o.name ?? ""), via: "pair", added: now, lastUsed: now, ...(id ? { identity: id.key, account: accountOf(id.of) } : {}), ...(id && this.removed.has(id.key) ? { mute: true as const } : {}) };
    // (the code is from the host's own terminal: it lets in again a browser that was refused)
    const removed = new Set(this.removed);
    if (id) removed.delete(id.key);
    const devices = new Map(this.devices), twin = o.anew && id ? this.byIdentity(id.key) : undefined;
    if (twin) devices.delete(twin.key);
    this.commit(devices.set(key, dev), removed, this.without(key, id?.key), [], asks ? { asked: [...this.asked, { key, at: now, first: true, ...(id ? { id: id.key } : {}) }] } : {});
    this.code = null;
    this.pending.delete(key);
    this.emit({ type: "added", device: dev });
    return { ok: true, device: dev, paired: "new" };
  }

  /** A device that's known says who it is after its hello: as if it had said so then. */
  identify(key: string, identity: Identity): HelloOutcome {
    const d = this.devices.get(key);
    return d ? this.hello(key, { kind: d.kind, identity }) : { ok: false, reason: "unknown", message: MSG.unknown };
  }

  /** The one with this identity that left (signed out, or let go as idle), if there's one. */
  private leftAs(identity: string): Left | undefined { for (const d of this.left.values()) if (d.identity === identity) return d; }
  /** Whether one that left was let go as idle, or left as long ago as that takes. */
  private lapsed(d: Left) { return !!d.idle || this.now() - d.left > this.o.deviceIdleMs; }
  /** `d`, with what's kept of the same browser as this host knew it before: its earlier channel keys, and signing keys. */
  private sameAs<T extends Partial<Device>>(was: Device | undefined, d: T): T {
    if (!was) return d;
    if (was.mute) d = { ...d, mute: true };
    const before = [...(was.before ?? []), ...(was.signer ? [was.signer] : []), ...(d.before ?? [])].filter((k) => k !== d.signer);
    // (whether it ran anything: known only if it is of both, where both were here)
    const ran = d.key === undefined ? was.ran : was.ran === true || d.ran === true ? true : was.ran === false && d.ran !== undefined ? false : undefined;
    return { ...d, ran, was: [...(was.was ?? []), was.key, ...(d.was ?? [])].slice(-WAS), ...(before.length ? { before: [...new Set(before)].slice(-8) } : {}) };
  }
  /** The device with this identity, if there's one. */
  private byIdentity(identity: string): Device | undefined { for (const d of this.devices.values()) if (d.identity === identity) return d; }
  /** Whether a hello could let this one in, by what's known here: it's a device here, or was, or has the code, or a voucher that
   *  counts. Nothing changes by asking, nor is a wrong code counted. (Only for such a one is the site asked: account-chain.ts.) */
  mayEnter(key: string, o: { code?: string; kind: ClientKind; identity?: Identity }): boolean {
    const id = o.identity;
    if (!KEY_RE.test(key) || this.old(key) || id && !this.proven(key, o.kind, id)) return false;
    this.prune();
    if (this.devices.has(key) || id && (this.byIdentity(id.key) || this.leftAs(id.key))) return true;
    if (o.code !== undefined) return !this.locked && !!this.code && this.code.epoch === this.o.epoch() && this.now() <= this.code.expires && this.isCode(o.code);
    return !!id?.voucher && !this.removed.has(id.key) && typeof this.signedBy(key, o.kind, id, id.voucher) !== "string";
  }
  private isCode(code: string): boolean { return !!this.code && timingSafeEqual(createHash("sha256").update(code.toUpperCase().replace(/[\s-]/g, "")).digest(), this.code.hash); }
  /** Whether whoever says hello with this channel key has the identity it says. */
  proven(key: string, kind: ClientKind, id: Identity): boolean {
    const raw = unb64u(id.key, 32);
    return !!this.o.host && !!raw && isVouchedKind(kind) && verifySig(raw, channelText(id.of, this.o.host, key, id.key, kind), id.sig);
  }
  /** `next` in the place of `was` (the same browser): the old channel key is refused from then on, its connections ended. */
  private replace(was: Device | undefined, next: Device) {
    // (the old key is in `next.was`, and refused by that: `old`)
    const devices = new Map(this.devices), gone = !!was && devices.delete(was.key);
    const back = !!was && !gone && !devices.has(next.key);
    this.commit(devices.set(next.key, next), this.removed, this.without(next.key, next.identity));
    this.pending.delete(next.key);
    if (was && gone) this.emit({ type: "rekeyed", was: was.key, device: next });
    else if (back) this.emit({ type: "added", device: next, back });
  }
  /** Whether this host knows it as one of the person's, and never refused it: here, or signed out. */
  private stands(d: Device | undefined): boolean { return !!d && !d.unanswered && !d.mute; }
  /** The device that signed this voucher for the browser `id`, or why it doesn't count. */
  private signedBy(key: string, kind: ClientKind, id: Identity, v: Voucher): Device | "voucher" | "voucher-old" | "voucher-stop" {
    // (who signed it is looked up before the signature is: a stranger's costs nothing. And both are the same answer)
    // (one that signed out since is still the person's, until it's removed; one that lapsed isn't)
    const out = this.leftAs(v.by), by = this.byIdentity(v.by) ?? (out && this.lapsed(out) ? undefined : out), raw = unb64u(v.by, 32), host = this.o.host!, account = accountOf(id.of); // (`by`: here, or signed out)
    if (!by || !this.stands(by) || !raw || by.account !== account || !sameAccount(v.of, id.of) || v.host !== host.id || v.hostKey !== host.key || v.identity !== id.key || v.kind !== kind || !verifySig(raw, voucherText(v), v.sig)) return "voucher";
    const now = this.now();
    return now - v.at > this.o.voucherTtlMs || v.at - now > DEFAULTS.voucherAheadMs ? "voucher-old" : this.o.voucher(key, { by: by.key, at: v.at, identity: id.key }) ? by : "voucher-stop";
  }
  /** Let in the browser `id`, with this channel key, by its voucher (an identity that isn't known or refused here). */
  private vouched(key: string, kind: ClientKind, id: Identity, v: Voucher, no: (reason: Refusal) => HelloOutcome): HelloOutcome {
    const by = this.signedBy(key, kind, id, v), now = this.now(), account = accountOf(id.of);
    if (typeof by === "string") return no(by);
    if (this.devices.size >= this.o.maxDevices) return no("full");
    const dev: Device = { ran: false, ...this.sameAs(this.leftAs(id.key), {}), key, kind, name: shortName(v.name), via: "device", added: now, lastUsed: now, addedBy: fingerprint(by.key), identity: id.key, account, letInBy: v.by };
    this.commit(new Map(this.devices).set(key, dev), this.removed, this.without(key, id.key));
    this.pending.delete(key);
    this.emit({ type: "added", device: dev });
    return { ok: true, device: dev, paired: "new" };
  }
  /** …says so once more, at this computer, of one that everything was stopped since: from now on it counts as answered for today, not as long as
   *  it was here. */
  yesAgain(key: string) { const d = this.devices.get(key); if (d && !d.unanswered) this.commit(new Map(this.devices).set(key, { ...d, yes: this.now(), ...(d.kind === "cli" ? { line: true as const } : {}) }), this.removed); }
  /** The person said it's theirs, or (`voucher`) one of their browsers did by itself. */
  private said(d: Device, voucher = false, here = false): Device {
    const { unanswered: _, asks: _a, ...its } = d;
    const old = new Set(this.askedBy(d));
    this.commit(new Map(this.devices).set(d.key, { ...its, yes: this.now(), ...(here && d.kind === "cli" ? { line: true as const } : {}) }), this.removed, this.left, [], { asked: this.asked.filter((x) => !old.has(x)) });
    this.emit({ type: "answered", key: d.key, ...(voucher ? { voucher } : {}) });
    return this.devices.get(d.key)!;
  }
  /** These gone, whether they're here or left, their channel keys and these identities refused: written once, then their
   *  connections ended. */
  private drop(gone: Device[], identities: string[]) {
    const devices = new Map(this.devices), left = new Map(this.left), removed = new Set(this.removed);
    for (const d of gone) { devices.delete(d.key); left.delete(d.key); }
    for (const k of [...gone.flatMap((d) => [...(d.was ?? []), d.key]), ...identities]) { removed.delete(k); removed.add(k); }
    this.o.beforeRemove?.();
    this.commit(devices, removed, left, identities);
    this.unask(gone);
    for (const d of gone) this.emit({ type: "removed", key: d.key, was: d.was });
  }
  /** What these asked to add, by the key they have or one they had, waits for nobody any more. */
  private unask(gone: Device[]) { for (const [k, p] of this.pending) if (gone.some((d) => d.key === p.by || d.was?.includes(p.by))) this.pending.delete(k); }
  /** The one that had this channel key before the one it has, or had when it left. */
  private hadBy(key: string): Device | undefined { for (const d of [...this.devices.values(), ...this.left.values()]) if (d.key !== key && d.was?.includes(key)) return d; }
  /** The one, here or left, that has this channel key or had it. */
  private known(key: string): Device | undefined { return this.devices.get(key) ?? this.left.get(key) ?? this.hadBy(key); }
  /** Whether a channel key is refused for good: removed, or one that a browser had before. */
  private old(key: string): boolean { return this.removed.has(key) || (!this.devices.has(key) && !this.left.has(key) && !!this.hadBy(key)); }
  /** Whether a device is one of this host's now, by its channel key or one it had before. */
  ours(key: string): boolean { this.prune(); return [...this.devices.values()].some((d) => !d.unanswered && (d.key === key || d.was?.includes(key))); }

  /** The device for a key, if it's one of this host's now (known, not removed, not idle), answered for or not; its last use
   *  noted. */
  here(key: string): Device | null {
    this.prune();
    const d = this.devices.get(key);
    if (!d || this.idle(d)) return null;
    this.touch(d);
    return d;
  }
  /** …if it may do and see things here: whoever asks this needs to know nothing of the unanswered ones. */
  allowed(key: string): Device | null { const d = this.here(key); return d && !d.unanswered ? d : null; }
  /** Whether a device is here that could answer for another. */
  answers(): boolean { this.prune(); return [...this.devices.values()].some((d) => !d.unanswered); }

  /** A paired device says its signing key, over its own channel. True when that's new. */
  setSigner(key: string, signer: string): boolean {
    this.mustBe(key);
    const d = this.devices.get(key)!;
    if (d.signer === signer) return false;
    if (!SIGNER_RE.test(signer)) throw new DeviceError("a signing key is 65 bytes, base64url");
    this.commit(new Map(this.devices).set(key, { ...d, signer, ...(d.signer ? { before: [...(d.before ?? []), d.signer].slice(-8) } : {}) }), this.removed);
    return true;
  }
  signers(): string[] { this.prune(); return [...this.devices.values()].flatMap((d) => (d.signer && !d.unanswered ? [d.signer] : [])); }
  /** …and those that no device here signs with any more, though nobody removed it: it left, or has a newer key. */
  signersLeft(): string[] { this.prune(); return [...[...this.left.values()].flatMap((d) => (d.signer ? [d.signer] : [])), ...[...this.devices.values(), ...this.left.values()].flatMap((d) => d.before ?? [])]; }
  /** The signing keys of one device that is here: its own, and those it had before. */
  signersOf(key: string): string[] { const d = this.devices.get(key); return d ? [...(d.signer ? [d.signer] : []), ...(d.before ?? [])] : []; }
  /** …and every one there has been, removed or not. */
  signersEver(): string[] { return this.signed; }
  /** Whether a key is, or was, a device's here. */
  knows(key: string): boolean { return this.devices.has(key) || this.left.has(key) || this.removed.has(key) || !!this.hadBy(key); }

  /** A device says that it's signed out: no way in from now on, and it stays in the list. */
  leave(key: string): void {
    if (!this.here(key)) throw new DeviceError(NOT_HERE);
    const devices = new Map(this.devices), d = devices.get(key)!; devices.delete(key);
    this.o.beforeRemove?.();
    this.commit(devices, this.removed, this.without(key).set(key, { ...d, left: this.now() }));
    this.emit({ type: "left", key });
  }
  /** Those that left, without the one with this key, or this identity. */
  private without(key: string, identity?: string) { const l = new Map(this.left); l.delete(key); if (identity) for (const d of this.left.values()) if (d.identity === identity) l.delete(d.key); return l; }

  // ---- device.add's two steps, device.remove, device.list (verbs/device.ts); `by` is the calling device's key

  requestAdd(by: string, key: string, o: { name?: string; kind?: ClientKind } = {}): { fingerprint: string; expires: number } {
    this.mustBe(by);
    const raw = unb64u(key, 32);
    if (!raw || raw.every((x) => x === 0)) throw new DeviceError("key: a device key, 32 bytes in base64url");
    if (this.old(key)) throw new DeviceError(MSG.removed);
    if (this.devices.has(key)) throw new DeviceError("that device is already one of that computer's");
    // (a request belongs to the device that asked: only it may ask again (a fresh 10 minutes, its new name and kind) or
    // confirm; another device's request for the same key is refused while the first one waits)
    const before = this.pending.get(key);
    if (before && before.by !== by) throw new DeviceError("another device already asked to add that device: confirm it there, or let the request expire");
    if (!before && this.pending.size >= DEFAULTS.maxWaitingAdds) throw new DeviceError("too many devices waiting to be confirmed: confirm or let those expire first");
    const p = { fingerprint: fingerprint(key), expires: this.now() + this.o.addTtlMs, by, name: shortName(o.name ?? ""), kind: o.kind ?? "browser", epoch: this.o.epoch() };
    this.pending.set(key, p);
    return { fingerprint: p.fingerprint, expires: p.expires };
  }

  confirmAdd(by: string, key: string, fp: string): Device {
    this.mustBe(by);
    const p = this.pending.get(key);
    if (!p) throw new DeviceError("no request to add that device (or it expired): ask first, then confirm the fingerprint the new device shows");
    // (the device that asked confirms: the person compares the new device's screen with that one's; the request stays)
    if (p.by !== by) throw new DeviceError("only the device that asked to add that device can confirm it");
    if (normFp(fp) !== normFp(p.fingerprint)) { this.pending.delete(key); throw new DeviceError("that fingerprint isn't the new device's: nothing was added; ask again and compare both screens"); }
    if (this.old(key)) { this.pending.delete(key); throw new DeviceError(MSG.removed); }
    if (this.devices.size >= this.o.maxDevices) throw new DeviceError(MSG.full);
    const now = this.now(), letInBy = this.devices.get(by)!.identity;
    const dev: Device = { ran: false, key, kind: p.kind, name: p.name, via: "device", added: now, lastUsed: now, addedBy: fingerprint(by), ...(letInBy ? { letInBy } : {}) };
    this.commit(new Map(this.devices).set(key, dev), this.removed, this.without(key));
    this.pending.delete(key);
    this.emit({ type: "added", device: dev });
    return dev;
  }

  /** Forget a device, by its channel key or one it had before, and refuse those from then on, and its identity, except to
   *  `forget` this host itself: then that browser may be let in again. True if it was one of this host's (or had left, or waited to be added).
   *  Any that the person answered for can; one that wasn't, itself alone. */
  remove(by: string, key: string, o: { forget?: boolean } = {}): boolean {
    if (by !== key || !this.here(key)) this.mustBe(by);
    return this.removeHere(key, o);
  }

  /** The person says, on the device `by`, that this one is theirs, and typed there what it shows. */
  answer(by: string, key: string, code: string): Answered {
    this.mustBe(by);
    const d = this.known(key);
    if (d && this.letInFrom([d], []).out.some((x) => x.key === by)) throw new DeviceError("a device can't answer for the one that let it in");
    // (nobody's, or signed out: refused there)
    if (!d?.unanswered || !this.devices.has(d.key)) { this.answerHere(key); return { answered: true, already: true }; }
    const over = this.asking(d).over;
    if (over) return { answered: false, over };
    if (this.codeOf(d) !== code) return this.wrongFor([d])[0];
    this.answerHere(key);
    return { answered: true };
  }
  /** …or typed it on the host itself (release/browsers.ts), where none is named: a wrong one counts for each that asks. */
  answerByCode(code: string): { device: Device } | { none: true } | { over: Over } | { left: number } | { wrong: true } {
    this.prune();
    const all = [...this.devices.values()].filter((d) => d.unanswered), it = all.find((d) => this.codeOf(d) === code), open = all.filter((d) => !this.asking(d).over);
    if (!all.length) return { none: true };
    const over = it && this.asking(it).over;
    // (one that may ask no more today is let in here, and only here)
    if (over && over !== "asked") return { over };
    if (it) return { device: this.said(it, false, true) };
    if (!open.length) { const why = this.asking(all[0]).over!; return why === "asked" ? { wrong: true } : { over: why }; }
    const left = Math.max(...this.wrongFor(open).map((r) => ("left" in r ? r.left : 0)));
    return left ? { left } : { over: this.asking(this.devices.get(open[0].key)!).over ?? "tries" };
  }
  /** It opened or typed in a terminal, or had a notebook run something: noted once. */
  ranHere(key: string) {
    const d = this.devices.get(key);
    if (d && !d.ran) this.commit(new Map(this.devices).set(key, { ...d, ran: true }), this.removed);
  }
  /** The one here that shows this code, answered for or not. */
  byCode(code: string): Device | undefined { this.prune(); return [...this.devices.values()].find((d) => this.codeOf(d) === code); }
  /** What a new browser shows, by its key in use now. */
  private codeOf(d: Device): string { return browserCode(this.o.host?.id ?? "", unb64u(d.key, 32)!); }
  /** Till when one asks for the person's yes, or why that's over. (A clock set back by more than that ends it too.) */
  asking(d: Device): { ends: number; over?: undefined } | { over: Over; ends?: undefined } {
    const a = d.asks ?? { at: 0, wrong: 0 };
    const over = a.wrong >= DEFAULTS.maxAskWrong ? "tries" : Math.abs(this.now() - a.at) >= this.o.askTtlMs || (a.epoch ?? 0) !== this.o.epoch() ? "time" : null;
    return !over ? { ends: a.at + this.o.askTtlMs } : { over: this.askedBy(d).length >= DEFAULTS.maxAsks ? "asked" : over };
  }
  /** A wrong code was typed for these: counted in the file before anybody hears that it was wrong. */
  private wrongFor(l: Device[]): ({ answered: false; left: number } | { answered: false; over: Over })[] {
    const next = l.map((d) => ({ ...d, asks: { ...d.asks!, wrong: d.asks!.wrong + 1 } })), devices = new Map(this.devices);
    for (const d of next) devices.set(d.key, d);
    this.commit(devices, this.removed);
    return next.map((d) => {
      const left = DEFAULTS.maxAskWrong - d.asks.wrong;
      if (left > 0) return { answered: false, left };
      const why = this.asking(d).over!;
      this.emit({ type: "over", key: d.key, why });
      return { answered: false, over: why };
    });
  }
  /** The person pressed on the new browser that it's to ask anew. Nothing changes while it still asks. */
  askAgain(key: string): { ends: number } | { answered: true } | { over: "asked" } {
    const d = this.here(key);
    if (!d) throw new DeviceError(NOT_HERE);
    if (!d.unanswered) return { answered: true };
    const is = this.asking(d);
    if (is.ends !== undefined) return { ends: is.ends };
    if (is.over === "asked") return { over: is.over };
    if (this.crowded(key)) throw new DeviceError(MSG.many, "many");
    const at = this.now(), ends = at + this.o.askTtlMs;
    this.commit(new Map(this.devices).set(key, { ...d, asks: { at, wrong: 0, epoch: this.o.epoch() } }), this.removed, this.left, [], { asked: [...this.asked, { key, at, ...(d.identity ? { id: d.identity } : {}) }] });
    this.emit({ type: "asks", key, ends });
    return { ends };
  }
  /** Whether that one could (what a page offers). */
  mayAnswer(by: string, key: string): boolean { const d = this.devices.get(key); return !!d?.unanswered && d.key !== by && !!this.allowed(by) && !this.letInFrom([d], []).out.some((x) => x.key === by); }
  /** One is the person's, without a code: only for one that was looked at already. */
  answerHere(key: string): boolean {
    this.prune();
    const d = this.known(key);
    if (!d || !this.devices.has(d.key)) throw new DeviceError(d ? "it's signed out: it can be answered for once it's here again" : "no device of that computer's has that key");
    if (!d.unanswered) return false;
    this.said(d);
    return true;
  }
  /** …asked for on the host itself (release/browsers.ts), where no device needs to be left that could ask. */
  removeHere(key: string, o: { forget?: boolean } = {}): boolean {
    if (!KEY_RE.test(key)) throw new DeviceError("key: a device key, 32 bytes in base64url");
    // (whoever asks may have seen it before it came back with another key)
    const d = this.known(key), its = d?.key ?? key, was = !!d || this.pending.has(key);
    const devices = new Map(this.devices); devices.delete(its);
    const removed = new Set(this.removed), identity = o.forget || !d?.identity ? [] : [d.identity];
    for (const k of [...(d?.was ?? []), its, ...identity]) { removed.delete(k); removed.add(k); }
    this.o.beforeRemove?.();
    this.commit(devices, removed, this.without(its), identity);
    this.pending.delete(key); if (d) this.unask([d]);
    this.emit({ type: "removed", key: its, was: d?.was });
    return was;
  }

  /** The ones still here, or left, that this one let in, at any remove: by its channel key, or one it had. */
  letIn(key: string): (Device | Left)[] {
    const d = this.known(key);
    return d ? this.letInFrom([d], []).out : [];
  }

  /** One removed as `remove` does, and with it all that it let in, at any remove, but for the one that asks and what only that
   *  one let in: in one write, so nothing that came by it is left if this host is killed meanwhile. By whoever asks what it
   *  let in, not by an earlier list: what came by it since goes too. Its own identity is refused; the others' aren't, so one of
   *  the person's own among them can be let in again by a browser that's still here. */
  removeWithIts(by: string, key: string): { removed: boolean; also: (Device | Left)[] } {
    this.mustBe(by);
    if (!KEY_RE.test(key)) throw new DeviceError("key: a device key, 32 bytes in base64url");
    const d = this.known(key), me = this.devices.get(by)!;
    if (d?.key === by || (d?.identity !== undefined && d.identity === me.identity)) throw new DeviceError("a browser can't remove itself with what it let in");
    if (!d) return { removed: this.removeHere(key), also: [] };
    const also = this.letInFrom([d], [], (k) => k === me.identity, by).out;
    this.drop([d, ...also], d.identity ? [d.identity] : []);
    return { removed: true, also };
  }

  /** These identities are removed from their account, by its own chain as this host checked it (link/account-chain.ts): refused for
   *  good, and gone from here with what they let in, as `refuse` has it, but for those on the chain `now` and on another
   *  account's list. Those that went. */
  refuseRemoved(identities: string[], now: ReadonlySet<string>, elsewhere: ReadonlySet<string>): (Device | Left)[] {
    const ids = new Set(identities), gone = [...this.devices.values(), ...this.left.values()].filter((d) => d.identity && ids.has(d.identity)), fresh = identities.filter((k) => !this.removed.has(k));
    const also = this.letInFrom(gone, ids, (k) => !ids.has(k) && (now.has(k) || elsewhere.has(k))).out;
    if (gone.length || also.length || fresh.length) this.drop([...gone, ...also], fresh);
    return [...gone, ...also];
  }
  /** Whether a browser of that account (accountOf) is or was here. */
  hasOf(account: string): boolean { return [...this.devices.values(), ...this.left.values()].some((d) => d.account === account); }
  /** Whether browsers of accounts are here, and none of these. */
  onlyOthers(accounts: ReadonlySet<string>): boolean { const l = [...this.devices.values()].filter((d) => d.account !== undefined); return l.length > 0 && !l.some((d) => accounts.has(d.account!)); }
  /** Whether this browser had been let in here before then: by its channel key, or its identity. */
  knew(key: string, identity: string | undefined, before: number): boolean {
    // (one that was removed is told that)
    if (this.old(key) || (identity !== undefined && this.removed.has(identity))) return true;
    const d = this.known(key) ?? (identity ? this.byIdentity(identity) ?? this.leftAs(identity) : undefined);
    return !!d && (d.added <= before || d.via === "pair");
  }

  /** These browsers are refused from now on, and gone if they're known here (`removed`: how many were). With them goes what
   *  they let in, at any remove (`also`), but for the one that asks and the account's browsers, with what those let in: the
   *  ones on the list checked now (`account`, their identities; link/account-lists.ts), or else on the last one taken here
   *  (`last`); so do those on another account's (`elsewhere`). While none was ever taken here, all that they let in stays. A device that never said who it is goes only by a list checked now, as only then this host knows which are
   *  the person's; and by one, a browser that's still on it isn't refused. `stay`: those of either kind that stay, but for
   *  the one that asks.
   *  One that went without being named itself isn't refused by its identity: another browser of the account can let it in
   *  again. `ask`: only what it would come to; nothing is changed. */
  refuse(by: string, identities: string[], o: { account?: ReadonlySet<string> | null; last?: ReadonlySet<string> | null; elsewhere?: ReadonlySet<string>; ask?: boolean } = {}): { removed: number; gone: Device[]; also: Device[]; stay: Device[] } {
    this.mustBe(by);
    if (!identities.every((k) => KEY_RE.test(k))) throw new DeviceError("identities: browsers' keys, 32 bytes in base64url");
    if (identities.includes(this.devices.get(by)!.identity ?? "")) throw new DeviceError("a browser can't refuse itself");
    const here = [...this.devices.values(), ...this.left.values()], known = (ids: ReadonlySet<string>) => here.filter((d) => d.identity && ids.has(d.identity));
    const me = this.devices.get(by)!.identity;
    const all = new Set(identities.filter((k) => !o.account?.has(k))), its = o.account ?? o.last;
    const gone = known(all), fresh = [...all].filter((k) => !this.removed.has(k));
    const { out: letIn, kept } = this.letInFrom(gone, all, (k) => k === me || ((!!its?.has(k) || !!o.elsewhere?.has(k)) && !all.has(k)), by);
    const also = letIn.filter((d) => o.account || (its && d.identity)), stay = [...known(new Set(identities.filter((k) => !all.has(k)))), ...letIn.filter((d) => !also.includes(d))];
    for (const d of kept) if (d.key !== by && !stay.includes(d)) stay.push(d);
    // (said at every connection: written only when it says something new)
    if (!o.ask && (gone.length || also.length || fresh.length)) this.drop([...gone, ...also], fresh);
    return { removed: gone.length, gone, also, stay };
  }
  /** Which account a device said it's of (accountOf), and whether it was let in by a code typed at this host, and never refused
   *  here (`byCode`). */
  accountOf(key: string): { account: string; identity: string; byCode: boolean } | null { const d = this.devices.get(key); return d?.identity && d.account ? { account: d.account, identity: d.identity, byCode: d.via === "pair" && !d.mute } : null; }

  list(): { devices: (Device & { fingerprint: string })[]; left: (Left & { fingerprint: string })[]; waiting: { key: string; fingerprint: string; name: string; kind: ClientKind; expires: number }[] } {
    this.prune();
    return {
      devices: [...this.devices.values()].map((d) => ({ ...d, fingerprint: fingerprint(d.key) })),
      left: [...this.left.values()].map((d) => ({ ...d, fingerprint: fingerprint(d.key) })),
      waiting: [...this.pending].map(([key, p]) => ({ key, fingerprint: p.fingerprint, name: p.name, kind: p.kind, expires: p.expires })),
    };
  }

  /** (every operation's first step, through allowed() or directly) */
  private mustBe(by: string) { if (!this.allowed(by)) throw new DeviceError(NOT_HERE); }
  /** Let go of idle devices and expired requests. An idle device is refused whether or not its going is written yet,
   *  so the write is best effort: the next commit carries it. */
  private prune() {
    const now = this.now();
    for (const [k, p] of this.pending) if (now > p.expires || p.epoch !== this.o.epoch()) this.pending.delete(k);
    let gone = false;
    for (const [k, d] of this.devices) if (this.idle(d)) { this.devices.delete(k); this.left.set(k, { ...d, left: now, idle: true }); gone = true; }
    if (gone) { try { this.save(); } catch {} }
  }
}
