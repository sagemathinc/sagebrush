// Stripe's messages, checked before anything else reads them.  Stripe signs each delivery: the Stripe-Signature header
// has t=<Unix seconds> and one or more v1=<hex HMAC-SHA256 of "<t>.<the body's bytes>"> under the endpoint's signing
// secret.  Only a body signed with one of ours (the current secret, and the next one while it's being changed), within
// five minutes of our clock, is parsed, and only a message of this site's mode is returned: a test site never takes a
// live one, nor the reverse.  A refusal's reason never repeats anything of the body.
//
// A message only says where to look: what a customer has is always read from Stripe again (stripe.ts), so its amounts and
// states are never used, and neither order nor repetition matters.

/** Stripe's own tolerance for the signed time (seconds). */
export const TOLERANCE_S = 300;
/** A larger message isn't read (Stripe's are far smaller). */
export const MAX_BODY_BYTES = 512 * 1024;

export type Refusal = "size" | "header" | "stale" | "signature" | "body" | "mode";
export interface StripeEvent {
  id: string;
  type: string;
  /** the customer or charge the message is about, whichever it names; both null: nothing of ours */
  customer: string | null;
  charge: string | null;
}

const enc = new TextEncoder();
function parseHeader(h: string | null): { t: number; v1: string[] } | null {
  if (h === null || h.length > 4096) return null;
  let t: number | null = null;
  const v1: string[] = [];
  for (const part of h.split(",")) {
    const i = part.indexOf("=");
    if (i <= 0) return null;
    const k = part.slice(0, i).trim(), v = part.slice(i + 1).trim();
    if (k === "t") {
      if (t !== null || !/^[0-9]{1,12}$/.test(v)) return null;
      t = Number(v);
    } else if (k === "v1") {
      if (!/^[0-9a-f]{64}$/.test(v)) return null;
      v1.push(v);
    } // (other schemes, v0, are ignored, as Stripe advises)
  }
  return t === null || !v1.length ? null : { t, v1 };
}

/** HMAC-SHA256 of "<t>." and the bytes as they came, never decoded and encoded again. */
async function sign(secret: string, t: number, body: Uint8Array): Promise<string> {
  const head = enc.encode(`${t}.`), all = new Uint8Array(head.length + body.length);
  all.set(head); all.set(body, head.length);
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", key, all))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
/** Two strings of 64 hex digits, compared in a time that doesn't say where they differ. */
function same(a: string, b: string): boolean {
  let d = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

const idOf = (v: unknown, re: RegExp): string | null => {
  const id = v !== null && typeof v === "object" ? (v as { id?: unknown }).id : v;
  return typeof id === "string" && re.test(id) ? id : null;
};
export const CUSTOMER = /^cus_[A-Za-z0-9]{1,251}$/;
export const CHARGE = /^ch_[A-Za-z0-9]{1,252}$/;

/** The message, or why it was refused.  `secrets`: the endpoint's signing secrets (whsec_...); none refuses everything. */
export async function verifyEvent(body: Uint8Array, header: string | null, secrets: readonly string[], o: { nowS: number; live: boolean }): Promise<{ ok: true; event: StripeEvent } | { ok: false; reason: Refusal }> {
  const no = (reason: Refusal) => ({ ok: false as const, reason });
  if (body.length > MAX_BODY_BYTES) return no("size");
  const h = parseHeader(header);
  if (!h) return no("header");
  if (Math.abs(o.nowS - h.t) > TOLERANCE_S) return no("stale");
  let signed = false;
  for (const s of secrets) {
    if (!/^whsec_[A-Za-z0-9]{8,}$/.test(s)) continue;
    const want = await sign(s, h.t, body);
    for (const v of h.v1) if (same(v, want)) signed = true;
  }
  if (!signed) return no("signature");
  let e: any;
  try { e = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body)); } catch { return no("body"); }
  const x = e?.data?.object;
  if (e?.object !== "event" || typeof e.id !== "string" || !/^evt_[A-Za-z0-9]{1,250}$/.test(e.id) || typeof e.type !== "string" || !/^[a-z0-9_.]{1,100}$/.test(e.type)
    || typeof e.livemode !== "boolean" || x === null || typeof x !== "object" || Array.isArray(x)) return no("body");
  if (e.livemode !== o.live) return no("mode");
  return { ok: true, event: { id: e.id, type: e.type, customer: idOf(x.object === "customer" ? x.id : x.customer, CUSTOMER), charge: idOf(x.object === "charge" ? x.id : x.charge, CHARGE) } };
}
