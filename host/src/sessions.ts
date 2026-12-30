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
  mute?: true };
/** One with no way in any more, that nobody removed: since when, and whether it was let go as idle. */
export type Left = Device & { left: number; idle?: true };
type SessionsFile = { devices: Device[]; removed: string[]; /** which of `removed` are identities (none said: any may be) */ refused?: string[]; left?: Left[]; /** every signing key a device here has had */ signed?: string[] };

const KEY_RE = /^[A-Za-z0-9_-]{43}$/, SIGNER_RE = /^B[A-Za-z0-9_-]{86}$/;
/** a device's earlier channel keys kept */
const WAS = 20;
/** …and names of those gone above it: far more than a chain of additions has */
const OVER = 60, FP_RE = /^[A-Z2-7]{4}(-[A-Z2-7]{4}){3}$/;
const isDevice = (d: any): d is Device => !!d && KEY_RE.test(d.key) && CLIENT_KINDS.includes(d.kind) && typeof d.name === "string" && d.name.length <= 80 && (d.via === "pair" || d.via === "device") && Number.isSafeInteger(d.added) && Number.isSafeInteger(d.lastUsed) && (d.addedBy === undefined || typeof d.addedBy === "string") && (d.signer === undefined || (typeof d.signer === "string" && SIGNER_RE.test(d.signer))) && (d.before === undefined || (Array.isArray(d.before) && d.before.every((k: unknown) => typeof k === "string" && SIGNER_RE.test(k))))
  && [d.identity, d.account, d.letInBy].every((k) => k === undefined || KEY_RE.test(k)) && (d.mute === undefined || d.mute === true) && (d.over === undefined || (Array.isArray(d.over) && d.over.length <= OVER && d.over.every((k: unknown) => typeof k === "string" && (KEY_RE.test(k) || FP_RE.test(k))))) && (d.was === undefined || (Array.isArray(d.was) && d.was.every((k: unknown) => typeof k === "string" && KEY_RE.test(k))));

/** A name as it's kept, at most 80 as isDevice counts, never half a character. */
const shortName = (s: string) => s.slice(0, 80).replace(/[\ud800-\udbff]$/, "");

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
    if (f.signed !== undefined && (!Array.isArray(f.signed) || !f.signed.every((k) => SIGNER_RE.test(k)))) throw new Error("signed: a list of signing keys");
    return f;
  },
};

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
  /** the voucher isn't one for it here, or this host doesn't know who signed it */
  | "voucher"
  /** …too old, or dated ahead of this host's clock */
  | "voucher-old";
export type HelloOutcome = { ok: true; device: Device; paired: "new" | "known" } | { ok: false; reason: Refusal; message: string; fingerprint?: string };
export type SessionEvent = { type: "added"; device: Device; /** …again: it had signed out */ back?: true } | { type: "removed"; key: string; /** its earlier channel keys */ was?: string[] } | { type: "left"; key: string } | { type: "rekeyed"; was: string; device: Device } | { type: "locked" };

export type SessionsOptions = {
  path: string;
  now?: () => number;
  codeTtlMs?: number;
  maxWrongCodes?: number;
  deviceIdleMs?: number;
  addTtlMs?: number;
  maxDevices?: number;
  voucherTtlMs?: number;
  /** this host, as a browser's statements name it: without it, no identity is taken */
  host?: HostNamed;
  onChange?: (e: SessionEvent) => void;
  /** a device is about to be removed, or signed out: no older copy of the file may ever come back (release/upgrade.ts endTrial) */
  beforeRemove?: () => void;
};

/** AccountLists.guards */
type Guards = (identity: string, account: string | undefined, me: string | undefined) => boolean;
export class DeviceError extends Error {}

// (said to a device that isn't paired, so never this host's real paths or user name)
const NEW_LINK = "To get a new one, run `~/.sagebrush-host/bin/current pair` on the host's computer (`bin/current pair --dir FOLDER` in the host's own folder, if it was installed in another)";
const MSG: Record<Refusal, string> = {
  unknown: "This device isn't paired with this host: open a pairing link from the host's own terminal or panel, or add it from a device already paired. " + NEW_LINK.replace("a new one", "a link") + ".",
  "no-code": "This pairing link has expired or was already used: each link works once. " + NEW_LINK + ".",
  "bad-code": "That pairing code is wrong, or a newer link has replaced this one. Open the newest link from the host's own terminal or panel. " + NEW_LINK + ".",
  locked: "Pairing is locked after too many wrong codes. A new link made on the host itself unlocks it. " + NEW_LINK + ".",
  expired: "This pairing link has expired. " + NEW_LINK + ".",
  removed: "This device was removed from this host. To use it again, pair it with a new link. " + NEW_LINK + ".",
  full: "This host has as many devices as it keeps: remove one first.",
  kind: "This device paired as another kind of client.",
  identity: "This browser couldn't prove who it is to this host. Reload the page and try again.",
  "browser-removed": "This browser was removed from this host. To use it again, pair it with a new link. " + NEW_LINK + ".",
  voucher: "This host doesn't know this browser yet. Open Sagebrush in one of your browsers that uses this host, and it lets this one in. Or use a link. " + NEW_LINK + ".",
  "voucher-old": "This browser was let in too long ago, or this host's clock is wrong. Open Sagebrush in one of your browsers that uses this host, and it lets this one in again. Or use a link. " + NEW_LINK + ".",
};

export class Sessions {
  private f: SessionsFile;
  private devices = new Map<string, Device>();
  private removed: Set<string>;
  private refused: Set<string>; // (those of `removed` that are identities)
  private left = new Map<string, Left>();
  private signed: string[] = [];
  private saved = new Map<string, number>(); // (each device's lastUsed as last written)
  private code: { hash: Buffer; expires: number } | null = null;
  private wrong = 0;
  private locked = false;
  private pending = new Map<string, { fingerprint: string; expires: number; by: string; name: string; kind: ClientKind }>();
  readonly o: Required<Omit<SessionsOptions, "onChange" | "beforeRemove" | "host">> & Pick<SessionsOptions, "onChange" | "beforeRemove" | "host">;

  constructor(o: SessionsOptions) {
    const D = DEFAULTS;
    this.o = { now: Date.now, codeTtlMs: D.codeTtlMs, maxWrongCodes: D.maxWrongCodes, deviceIdleMs: D.deviceIdleMs, addTtlMs: D.addTtlMs, maxDevices: D.maxDevices, voucherTtlMs: D.voucherTtlMs, ...o };
    this.f = readState(o.path, SESSIONS);
    for (const d of this.f.devices) { this.devices.set(d.key, d); this.saved.set(d.key, d.lastUsed); }
    this.removed = new Set(this.f.removed);
    this.refused = new Set(this.f.refused ?? this.f.removed);
    for (const d of this.f.left ?? []) this.left.set(d.key, d);
    // (a file from before that list was: those its devices have now, and had)
    this.signed = [...new Set([...(this.f.signed ?? []), ...[...this.f.devices, ...(this.f.left ?? [])].flatMap((d) => [...(d.before ?? []), ...(d.signer ? [d.signer] : [])])])];
  }

  private now() { return this.o.now(); }
  /** Write the next devices, those that left and the removed keys (`refused`: which of the new ones are identities), and
   *  only then take them as this host's (a failed write throws, and nothing changes in memory). */
  private commit(devices: Map<string, Device>, removed: Set<string>, left = this.left, refused: string[] = []) {
    const ids = new Set([...new Set([...this.refused, ...refused])].filter((k) => removed.has(k)).slice(-DEFAULTS.maxRefusals));
    const signed = new Set(this.signed); for (const d of devices.values()) if (d.signer) signed.add(d.signer);
    ({ devices, left } = this.traced(devices, left));
    left = new Map([...left].slice(-DEFAULTS.maxRemembered));
    ({ devices, left } = this.passedOn(devices, left));
    const f = { devices: [...devices.values()].map((d) => ({ ...d })), removed: [...[...removed].filter((k) => !ids.has(k)).slice(-DEFAULTS.maxRemembered), ...ids], refused: [...ids], left: [...left.values()], signed: [...signed].slice(-DEFAULTS.maxRemembered) };
    writeState(this.o.path, SESSIONS, f);
    this.f = f; this.devices = devices; this.removed = new Set(f.removed); this.refused = ids; this.left = new Map(f.left.map((d) => [d.key, d])); this.signed = f.signed;
    for (const d of f.devices) this.saved.set(d.key, d.lastUsed);
  }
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
  private idle(d: Device) { return this.now() - d.lastUsed > this.o.deviceIdleMs; }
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
    this.code = { hash: createHash("sha256").update(code).digest(), expires };
    this.wrong = 0; this.locked = false;
    return { code, expires };
  }
  cancelCode() { this.code = null; }
  pairing(): { state: "none" | "open" | "locked" | "expired"; expires?: number } {
    if (this.locked) return { state: "locked" };
    if (!this.code) return { state: "none" };
    if (this.now() > this.code.expires) return { state: "expired", expires: this.code.expires };
    return { state: "open", expires: this.code.expires };
  }

  /** A connection's hello: its device key (from the channel), and the code if it has one. */
  hello(key: string, o: { code?: string; kind: ClientKind; name?: string; identity?: Identity }): HelloOutcome {
    const no = (reason: Refusal, extra: { fingerprint?: string } = {}): HelloOutcome => ({ ok: false, reason, message: MSG[reason], ...extra });
    if (!KEY_RE.test(key)) return no("unknown");
    if (this.old(key)) return no("removed");
    this.prune();
    const id = o.identity;
    // (its signature first: what is known here of an identity is said only to whoever has its key)
    if (id && !this.proven(key, o.kind, id)) return no("identity");
    const d = this.devices.get(key);
    if (d) {
      if (d.kind !== o.kind) return no("kind");
      if (id && d.identity === id.key && d.account !== accountOf(id.of)) return no("identity");
      if (id && d.identity !== id.key) {
        // (never another than it said before: else a browser about to be removed could go on as somebody else)
        if (d.identity) return no("identity");
        if (this.removed.has(id.key)) { this.drop([d], []); return no("browser-removed"); }
        // (the same browser, known by another channel key too, since before it said who it is: this one is it now)
        const twin = this.byIdentity(id.key) ?? this.leftAs(id.key);
        this.replace(twin, { ...this.sameAs(twin, d), lastUsed: this.now(), identity: id.key, account: accountOf(id.of) });
        return { ok: true, device: this.devices.get(key)!, paired: "known" };
      }
      this.touch(d);
      return { ok: true, device: d, paired: "known" };
    }
    // (a browser this host knows, with a new channel key)
    const had = id && this.byIdentity(id.key);
    if (id && had) {
      if (had.kind !== o.kind) return no("kind");
      if (had.account !== accountOf(id.of)) return no("identity");
      const now = this.now();
      this.replace(had, { ...had, key, lastUsed: now, was: [...(had.was ?? []), had.key].slice(-WAS) });
      return { ok: true, device: this.devices.get(key)!, paired: "known" };
    }
    // (…that had signed out here, and is signed in again: what it proves is what it said when it was let in. One let go
    //  as idle, or signed out as long, is let in anew)
    const out = id && this.leftAs(id.key);
    if (id && out && !this.lapsed(out) && !this.removed.has(id.key)) {
      if (out.kind !== o.kind) return no("kind");
      if (out.account !== accountOf(id.of)) return no("identity");
      if (this.devices.size >= this.o.maxDevices) return no("full");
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
    if (!this.code) return no("no-code");
    if (this.now() > this.code.expires) { this.code = null; return no("expired"); }
    const given = createHash("sha256").update(o.code.toUpperCase().replace(/[\s-]/g, "")).digest();
    if (!timingSafeEqual(given, this.code.hash)) {
      if (++this.wrong >= this.o.maxWrongCodes) { this.locked = true; this.code = null; this.emit({ type: "locked" }); return no("locked"); }
      return no("bad-code");
    }
    // (at the cap: refused, saying why; the code stays usable once a device is removed)
    if (this.devices.size >= this.o.maxDevices) return no("full");
    const now = this.now();
    const dev: Device = { ...this.sameAs(id && this.leftAs(id.key), {}), key, kind: o.kind, name: (o.name ?? "").slice(0, 80), via: "pair", added: now, lastUsed: now, ...(id ? { identity: id.key, account: accountOf(id.of) } : {}), ...(id && this.removed.has(id.key) ? { mute: true as const } : {}) };
    // (the code is from the host's own terminal: it lets in again a browser that was refused)
    const removed = new Set(this.removed);
    if (id) removed.delete(id.key);
    this.commit(new Map(this.devices).set(key, dev), removed, this.without(key, id?.key));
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
    return { ...d, was: [...(was.was ?? []), was.key, ...(d.was ?? [])].slice(-WAS), ...(before.length ? { before: [...new Set(before)].slice(-8) } : {}) };
  }
  /** The device with this identity, if there's one. */
  private byIdentity(identity: string): Device | undefined { for (const d of this.devices.values()) if (d.identity === identity) return d; }
  /** Whether whoever says hello with this channel key has the identity it says. */
  private proven(key: string, kind: ClientKind, id: Identity): boolean {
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
  /** Let in the browser `id`, with this channel key, by its voucher (an identity that isn't known or refused here). */
  private vouched(key: string, kind: ClientKind, id: Identity, v: Voucher, no: (reason: Refusal) => HelloOutcome): HelloOutcome {
    // (who signed it is looked up before the signature is: a stranger's costs nothing. And both are the same answer)
    // (one that signed out since is still the person's, until it's removed; one that lapsed isn't)
    const out = this.leftAs(v.by), by = this.byIdentity(v.by) ?? (out && this.lapsed(out) ? undefined : out), raw = unb64u(v.by, 32), host = this.o.host!, account = accountOf(id.of);
    if (!by || by.mute || !raw || by.account !== account || !sameAccount(v.of, id.of) || v.host !== host.id || v.hostKey !== host.key || v.identity !== id.key || v.kind !== kind || !verifySig(raw, voucherText(v), v.sig)) return no("voucher");
    const now = this.now();
    if (now - v.at > this.o.voucherTtlMs || v.at - now > DEFAULTS.voucherAheadMs) return no("voucher-old");
    if (this.devices.size >= this.o.maxDevices) return no("full");
    const dev: Device = { ...this.sameAs(this.leftAs(id.key), {}), key, kind, name: shortName(v.name), via: "device", added: now, lastUsed: now, addedBy: fingerprint(by.key), identity: id.key, account, letInBy: v.by };
    this.commit(new Map(this.devices).set(key, dev), this.removed, this.without(key, id.key));
    this.pending.delete(key);
    this.emit({ type: "added", device: dev });
    return { ok: true, device: dev, paired: "new" };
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
  ours(key: string): boolean { this.prune(); return this.devices.has(key) || [...this.devices.values()].some((d) => d.was?.includes(key)); }

  /** The device for a key, if it may call now (known, not removed, not idle); its last use noted. */
  allowed(key: string): Device | null {
    this.prune();
    const d = this.devices.get(key);
    if (!d || this.idle(d)) return null;
    this.touch(d);
    return d;
  }

  /** A paired device says its signing key, over its own channel. True when that's new. */
  setSigner(key: string, signer: string): boolean {
    this.mustBe(key);
    const d = this.devices.get(key)!;
    if (d.signer === signer) return false;
    if (!SIGNER_RE.test(signer)) throw new DeviceError("a signing key is 65 bytes, base64url");
    this.commit(new Map(this.devices).set(key, { ...d, signer, ...(d.signer ? { before: [...(d.before ?? []), d.signer].slice(-8) } : {}) }), this.removed);
    return true;
  }
  signers(): string[] { this.prune(); return [...this.devices.values()].flatMap((d) => (d.signer ? [d.signer] : [])); }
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
    this.mustBe(key);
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
    if (this.devices.has(key)) throw new DeviceError("that device is already one of this host's");
    // (a request belongs to the device that asked: only it may ask again (a fresh 10 minutes, its new name and kind) or
    // confirm; another device's request for the same key is refused while the first one waits)
    const before = this.pending.get(key);
    if (before && before.by !== by) throw new DeviceError("another device already asked to add that device: confirm it there, or let the request expire");
    if (!before && this.pending.size >= DEFAULTS.maxWaitingAdds) throw new DeviceError("too many devices waiting to be confirmed: confirm or let those expire first");
    const p = { fingerprint: fingerprint(key), expires: this.now() + this.o.addTtlMs, by, name: (o.name ?? "").slice(0, 80), kind: o.kind ?? "browser" };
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
    const dev: Device = { key, kind: p.kind, name: p.name, via: "device", added: now, lastUsed: now, addedBy: fingerprint(by), ...(letInBy ? { letInBy } : {}) };
    this.commit(new Map(this.devices).set(key, dev), this.removed, this.without(key));
    this.pending.delete(key);
    this.emit({ type: "added", device: dev });
    return dev;
  }

  /** Forget a device, by its channel key or one it had before, and refuse those from then on, and its identity, except to
   *  `forget` this host itself: then that browser may be let in again. True if it was one of this host's (or had left, or waited to be added).
   *  `guards`: whether a browser is on the last list taken of its account and another isn't (link/account-lists.ts): then it
   *  can't be removed by that one. */
  remove(by: string, key: string, o: { forget?: boolean; guards?: Guards } = {}): boolean {
    this.mustBe(by);
    const me = this.devices.get(by)!, d = this.known(key);
    if (d !== me && d?.identity && o.guards?.(d.identity, d.account, me.identity)) throw new DeviceError("only a browser that this host knows as one of the same account can remove that one: do it there, or on the host itself (its browsers command)");
    return this.removeHere(key, o);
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

  /** These browsers are refused from now on, and gone if they're known here (`removed`: how many were). With them goes what
   *  they let in, at any remove (`also`), but for the one that asks and the account's browsers, with what those let in: the
   *  ones on the list checked now (`account`, their identities; link/account-lists.ts), or else on the last one taken here
   *  (`last`). While none was ever taken here, all that they let in stays. A device that never said who it is goes only by a list checked now, as only then this host knows which are
   *  the person's; and by one, a browser that's still on it isn't refused. `stay`: those of either kind that stay, but for
   *  the one that asks.
   *  One that's on the last list of its account stays, also when it's named, unless the one that asks is on that list too
   *  (`guards`); a list checked now is the last.
   *  One that went without being named itself isn't refused by its identity: another browser of the account can let it in
   *  again. `ask`: only what it would come to; nothing is changed. */
  refuse(by: string, identities: string[], o: { account?: ReadonlySet<string> | null; last?: ReadonlySet<string> | null; guards?: Guards; ask?: boolean } = {}): { removed: number; gone: Device[]; also: Device[]; stay: Device[] } {
    this.mustBe(by);
    if (!identities.every((k) => KEY_RE.test(k))) throw new DeviceError("identities: browsers' keys, 32 bytes in base64url");
    if (identities.includes(this.devices.get(by)!.identity ?? "")) throw new DeviceError("a browser can't refuse itself");
    const here = [...this.devices.values(), ...this.left.values()], known = (ids: ReadonlySet<string>) => here.filter((d) => d.identity && ids.has(d.identity));
    const me = this.devices.get(by)!.identity, guarded = (k: string | undefined) => k !== undefined && !!o.guards?.(k, here.find((d) => d.identity === k)?.account, me);
    const all = new Set(identities.filter((k) => !o.account?.has(k) && !guarded(k))), its = o.account ?? o.last;
    const gone = known(all), fresh = [...all].filter((k) => !this.removed.has(k));
    const { out: letIn, kept } = this.letInFrom(gone, all, (k) => k === me || guarded(k) || (!!its?.has(k) && !all.has(k)), by);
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
  private mustBe(by: string) { if (!this.allowed(by)) throw new DeviceError("only a device this host knows can do that"); }
  /** Let go of idle devices and expired requests. An idle device is refused whether or not its going is written yet,
   *  so the write is best effort: the next commit carries it. */
  private prune() {
    const now = this.now();
    for (const [k, p] of this.pending) if (now > p.expires) this.pending.delete(k);
    let gone = false;
    for (const [k, d] of this.devices) if (this.idle(d)) { this.devices.delete(k); this.left.set(k, { ...d, left: now, idle: true }); gone = true; }
    if (gone) { try { this.save(); } catch {} }
  }
}
