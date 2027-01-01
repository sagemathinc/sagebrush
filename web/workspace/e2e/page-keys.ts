// The page's E2E keys as the UI sees them (page-keys-interface.ts, interface draft 3; notes
// provisioned-machine-enrollment r12.1 and r12.2; plan notes m1-page-keys-plan M1c). It is built on this browser's
// device (device-keys.ts) and keeps everything a UI could get wrong on this side: which keys may be signed, when an
// intent is spent, which device a token_used report removes. The UI never sees a key or a signature.
//
// Part 1 (this file today): the Start intent, the devices list from this device's own replay, removal with a new
// epoch, the auto-sign conditions, and token_used's removal. Part 2 adds the H1-bound relay channel (remote-compute's
// "enroll" relay kind; the page presents N once to open it, and taps the machine's phases 1, 3 and 5 to here) and the
// add itself. Until then no pending enrollment has arrived over the H1 channel, so every one is refused as not-h1:
// enrollAtStart signs nothing and approve() throws (r12.2), which is the safe side.
import type { DeviceInfo, PageKeys, PendingEnrollment, RefusedWhy, RemovalLeft, StartIntent, TokenUsedWarning } from "./page-keys-interface.ts";
import { sameOrigin, type ChainDevice, type DeviceKeys, type Transport } from "./device-keys.ts";
import { removeBrowser, sealAgain } from "./volume-keys.ts";
import { fleetCore } from "../fleet/install.ts";
import { LABELS } from "./labels.ts";

/** How long a Start intent lives (r12.1 §1: 10 minutes, single-use). */
export const INTENT_MS = 10 * 60_000;
/** r10's warning, shown when a token was redeemed elsewhere first (r12.1 P1): with the device auto-signed at Start
 * removed, and with none removed (no device of this page's was added at Start for that reservation). */
export const TOKEN_USED_TEXT = "A different machine tried to use this machine's token. It was removed from your devices, and your files' keys were changed so it gets nothing new. Stop this machine and start a new one.";
/** …with that device still there: the server wants a sign-in confirmed lately for a removal, or it couldn't be made now. */
export const TOKEN_USED_SIGN_IN = "A different machine tried to use this machine's token. It is still one of your devices: confirm that it's you, then remove it. Stop this machine and start a new one.";
export const TOKEN_USED_FAILED = "A different machine tried to use this machine's token. It is still one of your devices, because it couldn't be removed: try again. Stop this machine and start a new one.";
export const TOKEN_USED_KEYS = "A different machine tried to use this machine's token. It is still one of your devices, and nothing was changed: the keys of some of your files couldn't be brought along. Try again, or remove it in Browsers and recovery, in your account's menu. Stop this machine and start a new one.";
export const TOKEN_USED_NONE = "A different machine tried to use this machine's token. Don't approve it.";

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
/** A device's fingerprint, as the devices list and the approval card show it: the first 100 bits of SHA-256 over the
 * label, the account, the device id and its two public keys, as 20 base32 characters in groups of four. Computed
 * here from the keys, never taken from a server or a machine. */
export async function fingerprintOf(account: string, d: { id: string; sign: Uint8Array; kem: Uint8Array }): Promise<string> {
  const F = fleetCore();
  const h = await F.sha256(F.concat(F.enc(`${LABELS.deviceFingerprint}\n${account}\n${d.id}\n`), d.sign, d.kem));
  let bits = 0, acc = 0, out = "";
  for (const x of h) {
    acc = (acc << 8) | x; bits += 8;
    while (bits >= 5 && out.length < 20) { out += B32[(acc >>> (bits - 5)) & 31]; bits -= 5; }
    acc &= (1 << bits) - 1;
    if (out.length === 20) break;
  }
  return out.match(/.{4}/g)!.join("-");
}

type IntentState = { expires: number; reservation: string | null; spent: boolean; first: string | null };

/** The provisioned add itself, over the H1-bound channel (part 2). */
export type ProvisionedEnroll = (p: PendingEnrollment, provisioned: { reservation: string; instance: string | null; retire_on: "reservation-retired" | null; approved: "start" | "card" }) => Promise<{ device: string }>;

export class PageKeysImpl implements PageKeys {
  readonly account: string;
  readonly device: { id: string };
  readonly #keys: DeviceKeys;
  readonly #t: Transport;
  readonly #now: () => number;
  readonly #enroll: ProvisionedEnroll | null;
  readonly #intents = new Map<StartIntent, IntentState>();
  readonly #byId = new Map<string, IntentState>();
  /** The pending enrollments that arrived over the H1-bound channel: only these are ever signed (r12.2). */
  readonly #h1 = new WeakSet<PendingEnrollment>();
  #pending: PendingEnrollment[] = [];
  readonly #pendingCbs = new Set<(p: PendingEnrollment) => void>();
  readonly #usedCbs = new Set<(w: TokenUsedWarning) => void>();

  constructor(keys: DeviceKeys, o: { now?: () => number; enroll?: ProvisionedEnroll; transport?: Transport } = {}) {
    this.#keys = keys;
    this.#t = o.transport ?? sameOrigin;
    this.account = keys.account;
    this.device = { id: keys.device.id };
    this.#now = o.now ?? Date.now;
    this.#enroll = o.enroll ?? null;
  }

  startIntent(): StartIntent {
    const st: IntentState = { expires: this.#now() + INTENT_MS, reservation: null, spent: false, first: null };
    const id = fleetCore().newId(); // (128 bits from the CSPRNG, in the id form)
    const now = this.#now;
    const intent: StartIntent = {
      id,
      get reservation() { return st.reservation; },
      get expires() { return st.expires; },
      bind(reservation: string) {
        // (once, to Start's answer, while live: a second bind, or one after expiry or cancel, spends N and throws)
        if (st.reservation !== null || st.spent || now() > st.expires || typeof reservation !== "string" || reservation.length === 0) {
          st.spent = true;
          throw new Error("this Start intent can't be bound");
        }
        st.reservation = reservation;
      },
      cancel() { st.spent = true; },
    };
    this.#intents.set(intent, st);
    this.#byId.set(id, st);
    return Object.freeze(intent);
  }

  async pending(): Promise<PendingEnrollment[]> { return [...this.#pending]; }

  onPending(cb: (p: PendingEnrollment) => void): () => void {
    this.#pendingCbs.add(cb);
    return () => { this.#pendingCbs.delete(cb); };
  }

  /** @internal (part 2: the relay's tap) A pending enrollment whose phase-1 keys arrived over the H1-bound channel.
   * What is kept, published and later signed is a frozen copy of its fields made here, never the caller's object: a
   * caller that changes its own object after the tap changes nothing this side vouches for (SEC B C1). Returns that
   * copy, the only object enrollAtStart and approve() accept as H1. */
  admitTapped(given: PendingEnrollment): PendingEnrollment {
    const str = (v: unknown) => (typeof v === "string" ? v : String(v));
    const p: PendingEnrollment = Object.freeze({
      session: str(given.session), intent: given.intent === null ? null : str(given.intent), reservation: str(given.reservation),
      instance: given.instance === null ? null : str(given.instance), kind: given.kind, fingerprint: str(given.fingerprint), name: str(given.name),
    });
    this.#h1.add(p);
    // (the first pending enrollment for an intent is the only one it may ever sign: r12.1 "not-first". The first
    //  TAPPED one counts even if it then fails another check (another reservation, say): a stray tap can then make
    //  the genuine key not-first, which fails safe (nothing wrong is signed; the card path remains))
    const st = p.intent === null ? undefined : this.#byId.get(p.intent);
    if (st && st.first === null) st.first = p.session;
    this.#pending.push(p);
    for (const cb of this.#pendingCbs) cb(p);
    return p;
  }

  async devices(): Promise<DeviceInfo[]> {
    const out: DeviceInfo[] = [];
    for (const { device: d, current } of await this.#keys.devices()) out.push(await this.#info(d, current));
    return out;
  }

  async #info(d: ChainDevice, current: boolean): Promise<DeviceInfo> {
    return Object.freeze({
      id: d.id, name: d.name, kind: d.kind as DeviceInfo["kind"],
      // (from the add as this device replayed it, never a server field: what the person's own device signed)
      addedAtStart: d.provisioned?.approved === "start",
      reservation: d.provisioned?.reservation ?? null,
      fingerprint: await fingerprintOf(this.account, d),
      current,
    });
  }

  /** Why this pending enrollment may not be auto-signed for this intent, or null when every r12.1 condition holds.
   * The two that mean the key itself can't be vouched for come first (r12.2: a warning, never the card). */
  #refusal(intent: StartIntent, p: PendingEnrollment): RefusedWhy | null {
    if (p.kind !== "provisioned") return "not-provisioned";
    if (!this.#h1.has(p)) return "not-h1";
    const st = this.#intents.get(intent);
    if (!st) return "other-page";
    if (p.intent === null) return "no-intent";
    if (p.intent !== intent.id) return "other-page";
    if (st.spent) return "used";
    if (this.#now() > st.expires) return "expired";
    if (st.reservation === null) return "not-bound";
    if (p.reservation !== st.reservation) return "other-reservation";
    if (st.first !== null && st.first !== p.session) return "not-first";
    return null;
  }

  async enrollAtStart(intent: StartIntent, p: PendingEnrollment): Promise<{ ok: true; device: string } | { ok: false; why: RefusedWhy }> {
    const why = this.#refusal(intent, p);
    if (why) return { ok: false, why };
    const st = this.#intents.get(intent)!;
    if (!this.#enroll) return { ok: false, why: "not-h1" };
    // (spent before the add is attempted: N signs at most one key, whatever happens next)
    st.spent = true;
    const r = await this.#enroll(p, { reservation: p.reservation, instance: p.instance, retire_on: "reservation-retired", approved: "start" });
    return { ok: true, device: r.device };
  }

  async approve(p: PendingEnrollment): Promise<{ device: string }> {
    // (r12.2: enforced here, not only in the UI; nothing is appended)
    if (p.kind !== "provisioned") throw Object.assign(new Error("only a provisioned machine is approved here"), { code: "not-provisioned" });
    if (!this.#h1.has(p) || !this.#enroll) throw Object.assign(new Error("this machine's key didn't arrive over the secure channel"), { code: "not-h1" });
    return this.#enroll(p, { reservation: p.reservation, instance: p.instance, retire_on: null, approved: "card" });
  }

  async removeDevice(id: string, opts: { rotate: boolean; reason: "person" | "reservation-retired" | "token-used" }): Promise<RemovalLeft | null> {
    // (a removal always starts a new epoch, so the removed key gets nothing new: rotate false is refused, r3)
    if (opts?.rotate !== true) throw Object.assign(new Error("a removal always rotates the epoch"), { code: "bad_form" });
    await removeBrowser(this.#keys, id);
    return this.finishRemoval();
  }

  async finishRemoval(): Promise<RemovalLeft | null> {
    const r = await sealAgain(this.#keys, this.#t);
    return r.left ? r.why ?? "failed" : null;
  }

  onTokenUsed(cb: (w: TokenUsedWarning) => void): () => void {
    this.#usedCbs.add(cb);
    return () => { this.#usedCbs.delete(cb); };
  }

  /** @internal (part 2: the account socket's report, which carries the reservation only) P1: the device THIS page's
   * own replay shows as auto-signed at Start for that reservation is removed, with a new epoch, and the UI warned. A
   * card-approved device, or none, is left alone (removed: null). The server never names the device. */
  async tokenUsed(reservation: string): Promise<TokenUsedWarning> {
    const all = await this.#keys.devices({ removed: true });
    const atStart = all.filter(({ device: d }) => d.kind === "provisioned" && d.provisioned?.approved === "start" && d.provisioned.reservation === reservation);
    // (every current match is removed: N signs one key, so there is at most one, but more must not survive either)
    let left: RemovalLeft | null = null, there = false;
    try {
      for (const { device: d } of atStart) if (d.removed === null) await removeBrowser(this.#keys, d.id);
    } catch (e) {
      // (the person is warned all the same, and told that it is still there)
      const code = (e as { code?: string })?.code;
      if (code !== "device_unknown") { there = true; left = code === "sign_in" || code === "keys_left" ? code : "failed"; }
    }
    if (atStart.length && !there) left = await this.finishRemoval();
    // (a report delivered again after the removal is on the chain, to this page or another: the same words, nothing signed)
    const hit = there ? null : atStart[0]?.device.id ?? null;
    const text = there ? (left === "sign_in" ? TOKEN_USED_SIGN_IN : left === "keys_left" ? TOKEN_USED_KEYS : TOKEN_USED_FAILED) : hit ? TOKEN_USED_TEXT : TOKEN_USED_NONE;
    const w: TokenUsedWarning = Object.freeze({ reservation, removed: hit, text, ...(left ? { left } : {}) });
    for (const cb of this.#usedCbs) cb(w);
    return w;
  }
}
