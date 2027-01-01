// The token by which a request says which of the account's devices it comes from: the cloud volumes' (cloud-route.ts), and
// that of the folders its computers saved (../hostdrive/server.ts).  While the account has no key chain, a signed-in session
// is the device.  Once it has one, the token is given for a device's signature of a challenge made for the session, and
// names that device; whether the chain still has it is asked on every request, not only when the token is given.
import { hmacHex, same, type Result } from "../../sync-protocol/protocol.ts";

/** a token's life, and how long a device has to sign its challenge */
export const TOKEN_MS = 15 * 60_000, CHALLENGE_MS = 2 * 60_000;

/** `<expires_ms>.<hmac>`: a value of one kind the server made for one session (its hash, never the cookie's value). */
const sealFor = async (key: string, kind: string, session: string, expires: number) => `${expires}.${await hmacHex(key, `${kind}\n${session}\n${expires}`)}`;
/** Whether `v` is one of that kind, for that session, made to last at most `life` and not lapsed. */
async function sealOk(key: string, kind: string, session: string, v: string, life: number): Promise<boolean> {
  const m = /^(\d{1,16})\.([0-9a-f]{64})$/.exec(v);
  if (!m) return false;
  const exp = Number(m[1]);
  if (!(exp > Date.now()) || exp > Date.now() + life + 60_000) return false;
  return same((await sealFor(key, kind, session, exp)).split(".")[1], m[2]);
}
/** A cloud token's kind: a session's (device null) or, `<device>.` before it, one of the account's devices'. */
const tokenKind = (device: string | null) => (device === null ? "cloud-v1" : `cloud-device-v1\n${device}`);
const tokenFor = async (key: string, session: string, device: string | null, expires: number) => (device === null ? "" : device + ".") + (await sealFor(key, tokenKind(device), session, expires));
/** The device a request's cloud token names (null: a session's own token) and when it lapses, or false when it isn't
 *  this session's. */
export async function tokenOf(key: string, session: string, header: string | null): Promise<{ device: string | null; expires: number } | false> {
  const m = /^Bearer (?:([a-z2-7]{26})\.)?(\d{1,16}\.[0-9a-f]{64})$/.exec(header ?? "");
  if (!m) return false;
  const device = m[1] ?? null;
  return (await sealOk(key, tokenKind(device), session, m[2], TOKEN_MS)) ? { device, expires: Number(m[2].split(".")[0]) } : false;
}

/** what is asked of the account's object (account.ts) */
export interface DeviceAccount {
  cloudDevice(a: { device: string | null }): Promise<"session" | "current" | "none">;
  cloudProof(a: { account: string; device: unknown; challenge: unknown; sig: unknown }): Promise<Result<boolean>>;
}
export type Given = { ok: { token: string; expires_ms: number } | { challenge: string; expires_ms: number } } | { status: number; code: string; message: string };
const UNSAID = { status: 503, code: "unavailable", message: "this device's membership couldn't be checked; try again" };
/** What the session is given when it asks for a token: the token while there is no key chain, else a challenge. */
export async function ask(key: string, session: string, account: DeviceAccount): Promise<Given> {
  const is = await account.cloudDevice({ device: null }).catch(() => null);
  if (is === null) return UNSAID;
  const expires = Date.now() + TOKEN_MS;
  if (is === "session") return { ok: { token: await tokenFor(key, session, null, expires), expires_ms: expires } };
  const until = Date.now() + CHALLENGE_MS;
  return { ok: { challenge: await sealFor(key, "cloud-challenge-v1", session, until), expires_ms: until } };
}
/** …and for a device's signature of that challenge: the device's token. */
export async function prove(key: string, who: { id: string; session: string }, account: DeviceAccount, b: Record<string, unknown>): Promise<Given> {
  const expires = Date.now() + TOKEN_MS;
  // (the challenge first: this session's and not lapsed, so a signature made for another session is never even checked)
  if (typeof b.challenge !== "string" || !(await sealOk(key, "cloud-challenge-v1", who.session, b.challenge, CHALLENGE_MS))) return { status: 401, code: "forbidden", message: "a new challenge is required" };
  const proved = await account.cloudProof({ account: who.id, device: b.device, challenge: b.challenge, sig: b.sig }).catch(() => null);
  if (proved === null) return UNSAID;
  if ("error" in proved) {
    const c = proved.error.code;
    return c === "invalid" ? { status: 400, code: "invalid", message: "send {device, challenge, sig}" } : c === "rate" ? { status: 429, code: "rate", message: "too many cloud tokens; wait" } : c === "forbidden" ? { status: 403, code: "forbidden", message: "sync is off for this account" } : { status: 503, code: "unavailable", message: "this device couldn't be checked; try again" };
  }
  if (!proved.ok) return { status: 403, code: "device", message: "this browser isn't one of this account's devices: set it up from another of them (Storage panel)" };
  return { ok: { token: await tokenFor(key, who.session, b.device as string, expires), expires_ms: expires } };
}
