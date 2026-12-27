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
//   - Leaving (device.leave): a browser that is signed out says so itself. It has no way in from then on, and stays in the
//     list, as signed out, until it's removed: what it had signed is still the person's (peers/peers.ts), and a removal
//     takes that back.
//   - An idle limit: a device unused for deviceIdleMs is let go the same way (it pairs again); each device's last use is kept.
//   - At most maxDevices: then pairing and adding are refused, saying why (never by forgetting another device).
//   - Every operation first lets go of idle devices and expired requests (prune), so what each answers is what
//     list() would show at that moment; and a change is in memory only once its file is written (commit): a write
//     that fails leaves both as they were.
// The file (sessions.json) is versioned (state-file.ts) at mode 0600. Version 0 is the prototype's list of remembered
// sessions: the ones paired with the code from a device key carry over; the rest (loopback sessions with no key, ones
// added without a fingerprint check, peer hosts) pair again.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { DEFAULTS } from "./defaults.ts";
import { readState, writeState, type StateFormat } from "./state-file.ts";
import { b32lower, unb64u } from "./relay/wire.ts";
import { CLIENT_KINDS, type ClientKind } from "./verbs.ts";

export type Device = { key: string; kind: ClientKind; name: string; via: "pair" | "device"; added: number; lastUsed: number; addedBy?: string; /** its signing key (verbs/global.ts), once it said it: what it signs is the person's */ signer?: string; /** those it had before that one */ before?: string[] };
/** One with no way in any more, that nobody removed: since when, and whether it was let go as idle. */
export type Left = Device & { left: number; idle?: true };
type SessionsFile = { devices: Device[]; removed: string[]; left?: Left[]; /** every signing key a device here has had */ signed?: string[] };

const KEY_RE = /^[A-Za-z0-9_-]{43}$/, SIGNER_RE = /^B[A-Za-z0-9_-]{86}$/;
const isDevice = (d: any): d is Device => !!d && KEY_RE.test(d.key) && CLIENT_KINDS.includes(d.kind) && typeof d.name === "string" && d.name.length <= 80 && (d.via === "pair" || d.via === "device") && Number.isSafeInteger(d.added) && Number.isSafeInteger(d.lastUsed) && (d.addedBy === undefined || typeof d.addedBy === "string") && (d.signer === undefined || (typeof d.signer === "string" && SIGNER_RE.test(d.signer))) && (d.before === undefined || (Array.isArray(d.before) && d.before.every((k: unknown) => typeof k === "string" && SIGNER_RE.test(k))));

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
    if (f.left !== undefined && (!Array.isArray(f.left) || !f.left.every((d) => isDevice(d) && Number.isSafeInteger(d.left)))) throw new Error("left: a list of devices");
    if (f.signed !== undefined && (!Array.isArray(f.signed) || !f.signed.every((k) => SIGNER_RE.test(k)))) throw new Error("signed: a list of signing keys");
    return f;
  },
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

export type Refusal = "unknown" | "no-code" | "bad-code" | "locked" | "expired" | "removed" | "full" | "kind";
export type HelloOutcome = { ok: true; device: Device; paired: "new" | "known" } | { ok: false; reason: Refusal; message: string; fingerprint?: string };
export type SessionEvent = { type: "added"; device: Device } | { type: "removed" | "left"; key: string } | { type: "locked" };

export type SessionsOptions = {
  path: string;
  now?: () => number;
  codeTtlMs?: number;
  maxWrongCodes?: number;
  deviceIdleMs?: number;
  addTtlMs?: number;
  maxDevices?: number;
  onChange?: (e: SessionEvent) => void;
  /** a device is about to be removed, or signed out: no older copy of the file may ever come back (release/upgrade.ts endTrial) */
  beforeRemove?: () => void;
};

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
};

export class Sessions {
  private f: SessionsFile;
  private devices = new Map<string, Device>();
  private removed: Set<string>;
  private left = new Map<string, Left>();
  private signed: string[] = [];
  private saved = new Map<string, number>(); // (each device's lastUsed as last written)
  private code: { hash: Buffer; expires: number } | null = null;
  private wrong = 0;
  private locked = false;
  private pending = new Map<string, { fingerprint: string; expires: number; by: string; name: string; kind: ClientKind }>();
  readonly o: Required<Omit<SessionsOptions, "onChange" | "beforeRemove">> & Pick<SessionsOptions, "onChange" | "beforeRemove">;

  constructor(o: SessionsOptions) {
    const D = DEFAULTS;
    this.o = { now: Date.now, codeTtlMs: D.codeTtlMs, maxWrongCodes: D.maxWrongCodes, deviceIdleMs: D.deviceIdleMs, addTtlMs: D.addTtlMs, maxDevices: D.maxDevices, ...o };
    this.f = readState(o.path, SESSIONS);
    for (const d of this.f.devices) { this.devices.set(d.key, d); this.saved.set(d.key, d.lastUsed); }
    this.removed = new Set(this.f.removed);
    for (const d of this.f.left ?? []) this.left.set(d.key, d);
    // (a file from before that list was: those its devices have now, and had)
    this.signed = [...new Set([...(this.f.signed ?? []), ...[...this.f.devices, ...(this.f.left ?? [])].flatMap((d) => [...(d.before ?? []), ...(d.signer ? [d.signer] : [])])])];
  }

  private now() { return this.o.now(); }
  /** Write the next devices, those that left and the removed keys, and only then take them as this host's (a failed write
   *  throws, and nothing changes in memory). */
  private commit(devices: Map<string, Device>, removed: Set<string>, left = this.left) {
    const signed = new Set(this.signed); for (const d of devices.values()) if (d.signer) signed.add(d.signer);
    const f = { devices: [...devices.values()].map((d) => ({ ...d })), removed: [...removed].slice(-DEFAULTS.maxRemembered), left: [...left.values()].slice(-DEFAULTS.maxRemembered), signed: [...signed].slice(-DEFAULTS.maxRemembered) };
    writeState(this.o.path, SESSIONS, f);
    this.f = f; this.devices = devices; this.removed = new Set(f.removed); this.left = new Map(f.left.map((d) => [d.key, d])); this.signed = f.signed;
    for (const d of f.devices) this.saved.set(d.key, d.lastUsed);
  }
  private save() { this.commit(this.devices, this.removed); }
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
  hello(key: string, o: { code?: string; kind: ClientKind; name?: string }): HelloOutcome {
    const no = (reason: Refusal, extra: { fingerprint?: string } = {}): HelloOutcome => ({ ok: false, reason, message: MSG[reason], ...extra });
    if (!KEY_RE.test(key)) return no("unknown");
    if (this.removed.has(key)) return no("removed");
    this.prune();
    const d = this.devices.get(key);
    if (d) {
      if (d.kind !== o.kind) return no("kind");
      this.touch(d);
      return { ok: true, device: d, paired: "known" };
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
    const dev: Device = { key, kind: o.kind, name: (o.name ?? "").slice(0, 80), via: "pair", added: now, lastUsed: now };
    this.commit(new Map(this.devices).set(key, dev), this.removed, this.without(key));
    this.code = null;
    this.pending.delete(key);
    this.emit({ type: "added", device: dev });
    return { ok: true, device: dev, paired: "new" };
  }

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
  /** …and every one there has been, removed or not. */
  signersEver(): string[] { return this.signed; }
  /** Whether a key is, or was, a device's here. */
  knows(key: string): boolean { return this.devices.has(key) || this.left.has(key) || this.removed.has(key); }

  /** A device says that it's signed out: no way in from now on, and it stays in the list. */
  leave(key: string): void {
    this.mustBe(key);
    const devices = new Map(this.devices), d = devices.get(key)!; devices.delete(key);
    this.o.beforeRemove?.();
    this.commit(devices, this.removed, this.without(key).set(key, { ...d, left: this.now() }));
    this.emit({ type: "left", key });
  }
  private without(key: string) { const l = new Map(this.left); l.delete(key); return l; }

  // ---- device.add's two steps, device.remove, device.list (verbs/device.ts); `by` is the calling device's key

  requestAdd(by: string, key: string, o: { name?: string; kind?: ClientKind } = {}): { fingerprint: string; expires: number } {
    this.mustBe(by);
    const raw = unb64u(key, 32);
    if (!raw || raw.every((x) => x === 0)) throw new DeviceError("key: a device key, 32 bytes in base64url");
    if (this.removed.has(key)) throw new DeviceError(MSG.removed);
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
    if (this.removed.has(key)) { this.pending.delete(key); throw new DeviceError(MSG.removed); }
    if (this.devices.size >= this.o.maxDevices) throw new DeviceError(MSG.full);
    const now = this.now();
    const dev: Device = { key, kind: p.kind, name: p.name, via: "device", added: now, lastUsed: now, addedBy: fingerprint(by) };
    this.commit(new Map(this.devices).set(key, dev), this.removed, this.without(key));
    this.pending.delete(key);
    this.emit({ type: "added", device: dev });
    return dev;
  }

  /** Forget a device and refuse its key from then on. True if it was one of this host's (or had left, or waited to be added). */
  remove(by: string, key: string): boolean { this.mustBe(by); return this.removeHere(key); }
  /** …asked for on the host itself (release/browsers.ts), where no device needs to be left that could ask. */
  removeHere(key: string): boolean {
    if (!KEY_RE.test(key)) throw new DeviceError("key: a device key, 32 bytes in base64url");
    const was = this.devices.has(key) || this.left.has(key) || this.pending.has(key);
    const devices = new Map(this.devices); devices.delete(key);
    const removed = new Set(this.removed); removed.delete(key); removed.add(key);
    this.o.beforeRemove?.();
    this.commit(devices, removed, this.without(key));
    this.pending.delete(key);
    this.emit({ type: "removed", key });
    return was;
  }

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
