// The host's verb table: each method a client (a browser, the terminal client, the app) or a peer host may call is
// registered here by the module that implements it (host/src/verbs/<area>.ts), never added to one big switch. A slice adds its files and one
// import line, so several slices can be built at once without editing the same lines.
//   - A method's name must be in a family protocol.ts assigns to a slice (familyOf); anything else is refused when
//     it's registered, so the protocol's map stays the one list of what exists.
//   - A name is registered once: a second registration is a bug, refused at start, not a silent override.
//   - A call to an unregistered name answers UNKNOWN_METHOD; params that fail the verb's check answer BAD_PARAMS with
//     the check's reason; a handler's own error answers INTERNAL with a short message (its stack stays in the host's
//     log).
import { ERR, familyOf } from "./protocol.ts";

/** The kinds of the person's own clients (the protocol never assumes a browser: native clients, a terminal client and
 *  an app, speak it too), and a peer host's. A client says its kind at hello; the host keeps the kind it paired with. */
export const CLIENT_KINDS = ["browser", "cli", "app"] as const;
export type ClientKind = (typeof CLIENT_KINDS)[number];
export type PeerKind = ClientKind | "host" | "outside";

/** The verbs another host of the person's may call too (peers/peers.ts), by name: everything else is refused it. */
export const AND_HOSTS: readonly PeerKind[] = [...CLIENT_KINDS, "host"];
/** What an agent outside may call (verbs/outside.ts, and ping), and nothing else: a verb that doesn't say so is refused it. */
export const ONLY_OUTSIDE: readonly PeerKind[] = ["outside"];

/** The connection a call came on (transport.ts): its channel's device key, and the way in. Only hello pairs it. */
export type ConnInfo = {
  /** the device's Noise static key, base64url: who the caller is, whichever way it came */
  key: string;
  via: "relay" | "loopback" | "direct";
  readonly paired: boolean;
  /** hello only: the connection is now this device's, at this protocol version */
  pair(kind: PeerKind, protocol: number): void;
  /** this connection's own id (stable for its life, never reused): what a verb keeps per connection is keyed by it */
  id?: string;
  /** a notification to this connection only (false: it couldn't go: too large, or the connection is gone) */
  notify?(method: string, params: unknown): boolean;
  /** `f` runs once when this connection closes (at once if it already has): what a verb keeps per connection ends. The
   *  answer takes `f` off again: for what's over before the connection is */
  onClose?(f: () => void): (() => void) | void;
};

/** Who is calling and over what: filled in by the transport (P1); verbs read it, never trust params for it. */
export type CallContext = {
  /** the paired peer: one of the person's clients (its id is its device key), or a peer host */
  peer: { kind: PeerKind; id: string };
  /** the version negotiated at hello (0 during hello itself) */
  protocol: number;
  /** the call's own abort signal (the connection closed, or a stop) */
  signal: AbortSignal;
  conn?: ConnInfo;
};

export type Verb<P, R> = {
  name: string;
  /** checks and narrows params; throw a VerbError (or any Error) with a plain reason to refuse them */
  params: (raw: unknown) => P;
  handler: (params: P, ctx: CallContext) => R | Promise<R>;
  /** which peers may call it (default: the person's own clients, CLIENT_KINDS; never a peer host unless named) */
  peers?: ReadonlyArray<PeerKind>;
};

export class VerbError extends Error {
  /** `data`: plain values a client may act on (a refusal's reason), never a secret */
  constructor(readonly code: number, message: string, readonly data?: Record<string, unknown>) { super(message); }
}

export type Reply = { result: unknown } | { error: { code: number; message: string; data?: Record<string, unknown> } };

export class VerbTable {
  private verbs = new Map<string, Verb<unknown, unknown>>();
  constructor(private log: (line: string) => void = () => {}) {}

  register<P, R>(v: Verb<P, R>): void {
    if (!familyOf(v.name)) throw new Error(`verb ${JSON.stringify(v.name)} is in no family of protocol.ts: add its family there first`);
    if (this.verbs.has(v.name)) throw new Error(`verb ${v.name} is registered twice`);
    this.verbs.set(v.name, v as Verb<unknown, unknown>);
  }

  has(name: string): boolean { return this.verbs.has(name); }
  names(): string[] { return [...this.verbs.keys()].sort(); }

  /** Run one call; always answers (a Reply), never throws. */
  async call(name: string, raw: unknown, ctx: CallContext): Promise<Reply> {
    const v = typeof name === "string" ? this.verbs.get(name) : undefined;
    if (!v) return { error: { code: ERR.UNKNOWN_METHOD, message: typeof name === "string" ? `no method ${JSON.stringify(name.slice(0, 80))}` : "the method name must be text" } };
    if (!(v.peers ?? CLIENT_KINDS).includes(ctx.peer.kind)) return { error: { code: ERR.NOT_ALLOWED, message: `${name} isn't for ${ctx.peer.kind === "outside" ? "an agent outside" : `a ${ctx.peer.kind}`}` } };
    let params: unknown;
    try { params = v.params(raw); } catch (e) { return { error: { code: e instanceof VerbError ? e.code : ERR.BAD_PARAMS, message: short(e) } }; }
    try { return { result: await v.handler(params, ctx) }; }
    catch (e) {
      if (e instanceof VerbError) return { error: { code: e.code, message: short(e), ...(e.data ? { data: e.data } : {}) } };
      // (the log never stops the reply: a logger that throws is ignored here)
      try { this.log(`${name}: ${text(() => (e as Error)?.stack) ?? text(() => String(e)) ?? "(an unprintable throw)"}`); } catch {}
      return { error: { code: ERR.INTERNAL, message: `${name} failed: ${short(e)}` } };
    }
  }
}

/** Text from an expression that may throw (an object whose toString isn't a function), or null. */
const text = (f: () => unknown): string | null => { try { const v = f(); return typeof v === "string" ? v : v == null ? null : String(v); } catch { return null; } };
/** The first line of what was thrown (any line break: \n, \r, U+2028, U+2029), at most 300 characters. */
const short = (e: unknown) => (text(() => (e as Error)?.message) ?? text(() => String(e)) ?? "(an unprintable error)").split(/\r\n|[\n\r\u2028\u2029]/)[0].slice(0, 300);

// ---- small param checks, so verbs say plainly what's wrong

export function obj(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new VerbError(ERR.BAD_PARAMS, "params must be an object");
  return raw as Record<string, unknown>;
}
export function str(o: Record<string, unknown>, k: string, { max = 4096, def }: { max?: number; def?: string } = {}): string {
  const v = o[k];
  if (v === undefined && def !== undefined) return def;
  if (typeof v !== "string" || v.length > max) throw new VerbError(ERR.BAD_PARAMS, `${k} must be a string of at most ${max} characters`);
  return v;
}
export function int(o: Record<string, unknown>, k: string, { min = 0, max = Number.MAX_SAFE_INTEGER, def }: { min?: number; max?: number; def?: number } = {}): number {
  const v = o[k];
  if (v === undefined && def !== undefined) return def;
  if (!Number.isSafeInteger(v) || (v as number) < min || (v as number) > max) throw new VerbError(ERR.BAD_PARAMS, `${k} must be an integer from ${min} to ${max}`);
  return v as number;
}
