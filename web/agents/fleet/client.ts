// Where the fleet pages get their data (design: agent-autonomous-pages-fleet r2.1 §2, §3): the service's read routes
// with the person's own session, or, on a loopback test page that asks for it, a fixture service. Nothing here signs or
// verifies; the page verifies every signed object itself (page.ts, through the verifier). Its one write is posting an
// entry the desktop app signed, after the page verified it and the person confirmed (the verifier's checkEntry, fleet-key flows d1).
//
// The mock gate (§3, §4's truth table): the fixtures are served only to a loopback page (localhost or 127.0.0.1) whose
// address carries ?fixtures=1. Anywhere else the flag is ignored and the page reads the service. The fixtures come
// from the test's own server (fixtures.json next to the page), never from the page's bundle.

/** One host as the service lists it: its certificate, revocation and latest ack as exact signed text (or null), and
 *  grant_gen, the highest generation the service accepted (unverified: the grants themselves come from grantsPage).
 *  revoked: the service's own unsigned view that the pairing is revoked by any path, the host's own stop included
 *  (false from a service that doesn't send it). stopped_ms: when the host revoked itself (its own stop's receipt), and
 *  expired_ms: when the liveness expiry revoked it; each null when not (or not sent). All three unsigned: they can only
 *  show a host as gone, never vouch for one. */
export type HostRow = Readonly<{ host: string; cert: string; revocation: string | null; grant_gen: number | null; ack: string | null; revoked: boolean; stopped_ms: number | null; expired_ms: number | null }>;
/** A page of a host's accepted grants in generation order (gen below `before`, ending at the highest): their exact
 *  texts, and the host's head generation. */
export type GrantsPage = Readonly<{ grants: readonly string[]; head: number }>;
/** A narrowing op as the service lists it (unsigned: shown as an unverified report). */
export type OpRow = Readonly<{ op_id: unknown; kind: unknown; state: unknown; at_ms: unknown }>;
/** A page of the device chain, read by the core's own reader: each entry's text, the head, and the next `after`. */
export type ChainPage = Readonly<{ entries: readonly string[]; head: number; next: number }>;

export interface Source {
  readonly kind: "service" | "fixtures";
  /** The person's fleet and the audience its objects name; null when the person has no fleet. */
  fleet(): Promise<{ fleet: string; aud: string } | null>;
  /** The whole device chain, from genesis, as its entries' texts. */
  chain(): Promise<string[]>;
  hosts(): Promise<HostRow[]>;
  /** The host's newest accepted grants (at most 16), in generation order: with `before`, those below that gen. */
  grantsPage(host: string, before: number | null): Promise<GrantsPage>;
  /** A host's state report (unverified); null when there is none. */
  state(host: string): Promise<unknown>;
  ops(host: string): Promise<OpRow[] | null>;
  /** A host's newest signed candidates list (sb.host-candidates.v1), its exact bytes for the page to verify; null when
   *  the service holds none for it (no way in published, or one that ran out). */
  candidates(host: string): Promise<Uint8Array | null>;
  /** The clock the page reads lifetimes and ages by. */
  now(): number;
  /** The audience this page's fleet objects name: the site's own origin (fixtures: their `aud`). */
  audience(): Promise<string>;
  /** The person's session: their account, when they last re-authenticated (null: never), and the freshness window. */
  session(): Promise<Session>;
  /** Post one device-chain entry, its exact bytes, for the account and login the person confirmed: the service writes
   *  it only if the session it resolves for this very request is that account at that re-authentication (refused
   *  otherwise). The seq it took, or a ServiceError. */
  postEntry(bytes: Uint8Array, expect: Expect): Promise<{ seq: number }>;
  /** Fixtures only: the end of this browser's binding as the loopback test page states it (`binding: { not_after_ms }`),
   *  standing in for the one a verified chain holds for the site key; absent on the service, which never has it. */
  fixtureBinding?(): Promise<{ not_after_ms: number } | null>;
}

/** The service refused or failed: its reason code (§5.4), or "unavailable" when it didn't answer in its shape. */
/** What the person confirmed an entry for: the account and the login (its reauth_ms) the page showed. */
export type Expect = Readonly<{ account: string; reauthMs: number }>;
/** The headers that carry it to the service, which compares them with the session it resolves for the same request. */
export const EXPECT_HEADERS = { account: "x-fleet-expect-account", reauth: "x-fleet-expect-reauth-ms" } as const;
export type Session = Readonly<{ account: string; reauthMs: number | null; nowMs: number; freshMs: number }>;
const sessionOf = (v: unknown): Session | null => {
  const ms = (x: unknown) => typeof x === "number" && Number.isSafeInteger(x) && x >= 0;
  if (!isRec(v) || !str(v.account) || !(v.reauth_ms === null || ms(v.reauth_ms)) || !ms(v.now_ms) || !ms(v.fresh_ms)) return null;
  return { account: v.account as string, reauthMs: v.reauth_ms as number | null, nowMs: v.now_ms as number, freshMs: v.fresh_ms as number };
};

export class ServiceError extends Error {
  constructor(readonly code: string, readonly status: number) { super(code); }
}

export const ROUTES = {
  fleet: "/api/fleet/v1/fleet",
  session: "/api/fleet/v1/session",
  chain: "/api/fleet/v1/chain",
  hosts: "/api/fleet/v1/hosts",
  grants: (host: string, before: number | null) => `/api/fleet/v1/hosts/${encodeURIComponent(host)}/grants` + (before === null ? "" : `?before=${before}`),
  state: (host: string) => `/api/fleet/v1/hosts/${encodeURIComponent(host)}/state`,
  ops: (host: string) => `/api/fleet/v1/hosts/${encodeURIComponent(host)}/ops`,
  candidates: (host: string) => `/api/fleet/v1/hosts/${encodeURIComponent(host)}/candidates`,
} as const;

/**
 * Each route's answer is read up to its cap, counted as it streams in: a longer one is refused (limit) before it is held
 * whole. /chain pages are CHAIN_PAGE_BYTES, /grants pages the Worker's LINEAGE_PAGE_BYTES (one 1 MB grant escaped), and /hosts
 * is FLEET_HOSTS_BYTES (reads r4); /fleet, /state and
 * /ops get caps of their own, well above what their shapes need.
 */
export const CAPS = { candidates: 524_288, fleet: 4096, chain: 1_048_576, hosts: 1_048_576, grants: 2_000_066, state: 262_144, ops: 65_536, fixtures: 8_388_608, posted: 4096, session: 4096 } as const;
/**
 * At most this many host rows in a fleet's /hosts list, grants in a page and ops in a list (reads r4): more is refused,
 * never cut. The list is every row the service keeps, revoked and expired ones too, so its cap is the service's row cap
 * (writers.ts HOST_ROWS_MAX, 256; its 64 is on live hosts only): a fleet at 64 live hosts with an expired one is listed
 * whole (#5732). 256 rows of the largest valid size fit under CAPS.hosts (test-fleet-person.mjs P-7b).
 */
export const HOST_ROWS_MAX = 256, GRANTS_MAX = 16, OPS_MAX = 64;

/** At most this many chain pages are read (256 entries each): a chain longer than this is refused, never looped on. */
export const CHAIN_PAGES_MAX = 64;
/** A read answers within this, or it is given up. */
export const READ_MS = 15_000;

export const isLoopback = (hostname: string) => hostname === "localhost" || hostname === "127.0.0.1";

/** Which source a page at `url` reads (§4's truth table): fixtures only on loopback with ?fixtures=1. */
export function sourceKind(url: URL): "service" | "fixtures" {
  return isLoopback(url.hostname) && url.searchParams.get("fixtures") === "1" ? "fixtures" : "service";
}

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

async function get(f: Fetch, path: string, cap: number, post?: Uint8Array, expect?: Expect): Promise<{ status: number; bytes: Uint8Array }> {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), READ_MS);
  let r: Response;
  try {
    r = await f(path, post
      ? { method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error", signal: ac.signal, headers: { accept: "application/json", "content-type": "application/json", [EXPECT_HEADERS.account]: expect!.account, [EXPECT_HEADERS.reauth]: String(expect!.reauthMs) }, body: post as BodyInit }
      : { method: "GET", credentials: "same-origin", cache: "no-store", redirect: "error", signal: ac.signal, headers: { accept: "application/json" } });
  } catch {
    clearTimeout(t);
    throw new ServiceError("unavailable", 0);
  }
  try {
    // (a declared length over the cap is refused unread; otherwise the body is counted as it streams in, and refused as
    //  soon as it passes the cap: it is never held whole)
    const declared = Number(r.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > cap) { ac.abort(); throw new ServiceError("limit", r.status); }
    const chunks: Uint8Array[] = [];
    let total = 0;
    const reader = r.body?.getReader();
    if (reader) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > cap) { ac.abort(); await reader.cancel().catch(() => {}); throw new ServiceError("limit", r.status); }
        chunks.push(value);
      }
    }
    const bytes = new Uint8Array(total);
    let at = 0;
    for (const c of chunks) { bytes.set(c, at); at += c.length; }
    return { status: r.status, bytes };
  } catch (e) {
    if (e instanceof ServiceError) throw e;
    throw new ServiceError("unavailable", 0);
  } finally {
    clearTimeout(t);
  }
}

const json = (bytes: Uint8Array): unknown => { try { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); } catch { return undefined; } };
const refusal = (status: number, bytes: Uint8Array) => {
  const v = json(bytes) as { error?: unknown } | undefined;
  return new ServiceError(typeof v?.error === "string" && /^[a-z_]{1,40}$/.test(v.error) ? v.error : "unavailable", status);
};
const isRec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown) => typeof v === "string" && v.length > 0;
const strOrNull = (v: unknown) => v === null || str(v);
/** A hosts list in its agreed shape, or null; more than HOST_ROWS_MAX rows is refused (limit). */
function hostsOf(v: unknown): HostRow[] | null {
  if (!isRec(v) || !Array.isArray(v.hosts)) return null;
  if (v.hosts.length > HOST_ROWS_MAX) throw new ServiceError("limit", 200);
  const rows = v.hosts;
  const gen = (v: unknown) => v === null || (typeof v === "number" && Number.isSafeInteger(v) && v > 0);
  const ms = (v: unknown) => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
  if (!rows.every((h) => isRec(h) && str(h.host) && str(h.cert) && strOrNull(h.revocation) && gen(h.grant_gen) && strOrNull(h.ack) && (h.revoked === undefined || typeof h.revoked === "boolean")
    && (h.self_revocation == null || (isRec(h.self_revocation) && ms(h.self_revocation.at_ms))) && (h.expired_ms == null || ms(h.expired_ms)))) return null;
  return rows.map((h: any) => ({ host: h.host, cert: h.cert, revocation: h.revocation, grant_gen: h.grant_gen, ack: h.ack, revoked: h.revoked === true,
    stopped_ms: h.self_revocation?.at_ms ?? null, expired_ms: h.expired_ms ?? null }));
}
/** A grants page in its agreed shape (at most 16 grants), or null. */
function grantsOf(v: unknown): GrantsPage | null {
  if (!isRec(v) || !Array.isArray(v.grants) || v.grants.length > GRANTS_MAX || !v.grants.every(str) || !(typeof v.head === "number" && Number.isSafeInteger(v.head) && v.head >= 0)) return null;
  return { grants: v.grants as string[], head: v.head };
}
/** An ops list (each field still unchecked: the page reads them as a report), or null; more than OPS_MAX is refused. */
const opsOf = (v: unknown): OpRow[] | null => (Array.isArray(v) && v.length <= OPS_MAX && v.every(isRec) ? v.map((o) => ({ op_id: o.op_id, kind: o.kind, state: o.state, at_ms: o.at_ms })) : null);

/**
 * The service's routes, with the person's session (same-origin cookies). `readPage` is the core's chain-page reader
 * (the verifier's readChainPage): it refuses a page that isn't exactly the agreed form.
 */
export function serviceSource(readPage: (bytes: Uint8Array, after: number) => ChainPage, f: Fetch = (i, o) => fetch(i, o)): Source {
  return {
    kind: "service",
    async fleet() {
      const r = await get(f, ROUTES.fleet, CAPS.fleet);
      if (r.status === 404) return null;
      const v = json(r.bytes);
      if (r.status !== 200) throw refusal(r.status, r.bytes);
      if (!isRec(v) || !str(v.fleet) || !str(v.aud)) throw new ServiceError("unavailable", r.status);
      return { fleet: v.fleet as string, aud: v.aud as string };
    },
    async chain() {
      const out: string[] = [];
      let after = -1;
      for (let i = 0; i < CHAIN_PAGES_MAX; i++) {
        const r = await get(f, after < 0 ? ROUTES.chain : `${ROUTES.chain}?after=${after}`, CAPS.chain);
        if (r.status !== 200) throw refusal(r.status, r.bytes);
        const p = readPage(r.bytes, after);
        out.push(...p.entries);
        if (p.next >= p.head) return out;
        after = p.next;
      }
      throw new ServiceError("limit", 200);
    },
    async hosts() {
      const r = await get(f, ROUTES.hosts, CAPS.hosts);
      if (r.status !== 200) throw refusal(r.status, r.bytes);
      const rows = hostsOf(json(r.bytes));
      if (!rows) throw new ServiceError("unavailable", r.status);
      return rows;
    },
    async grantsPage(host, before) {
      const r = await get(f, ROUTES.grants(host, before), CAPS.grants);
      if (r.status !== 200) throw refusal(r.status, r.bytes);
      const p = grantsOf(json(r.bytes));
      if (!p) throw new ServiceError("unavailable", r.status);
      return p;
    },
    async candidates(host) {
      const r = await get(f, ROUTES.candidates(host), CAPS.candidates);
      if (r.status === 404) return null;
      if (r.status !== 200) throw refusal(r.status, r.bytes);
      const v = json(r.bytes) as { list?: unknown } | null;
      if (!v || typeof v.list !== "string") throw new ServiceError("unavailable", r.status);
      return new TextEncoder().encode(v.list);
    },
    async state(host) {
      const r = await get(f, ROUTES.state(host), CAPS.state);
      if (r.status === 404) return null;
      if (r.status !== 200) throw refusal(r.status, r.bytes);
      return json(r.bytes) ?? null;
    },
    async ops(host) {
      const r = await get(f, ROUTES.ops(host), CAPS.ops);
      if (r.status === 404) return null;
      if (r.status !== 200) throw refusal(r.status, r.bytes);
      const v = json(r.bytes);
      return isRec(v) ? opsOf(v.ops) : null;
    },
    now: () => Date.now(),
    audience: async () => location.origin,
    async session() {
      const r = await get(f, ROUTES.session, CAPS.session);
      if (r.status !== 200) throw refusal(r.status, r.bytes);
      const s = sessionOf(json(r.bytes));
      if (!s) throw new ServiceError("unavailable", r.status);
      return s;
    },
    async postEntry(bytes, expect) {
      const r = await get(f, ROUTES.chain, CAPS.posted, bytes, expect);
      if (r.status !== 200) throw refusal(r.status, r.bytes);
      const v = json(r.bytes);
      if (!isRec(v) || !(typeof v.seq === "number" && Number.isSafeInteger(v.seq) && v.seq >= 0)) throw new ServiceError("unavailable", r.status);
      return { seq: v.seq };
    },
  };
}

/**
 * The fixture service of a loopback test page (§3): one JSON file the test serves beside the page,
 * { fleet, aud, now_ms, clock?: "advancing", chain: [entry], hosts: [HostRow], grants: { <host>: [grant] }, state: { <host>: report },
 * ops: { <host>: [OpRow] } }. Its
 * signed objects are the agent's own fixtures; it only serves them, and signs nothing.
 */
export function fixtureSource(f: Fetch = (i, o) => fetch(i, o)): Source {
  let data: Promise<Record<string, any>> | null = null;
  let now = 0;
  let clockFn: (() => number) | null = null;
  const load = () => (data ??= (async () => {
    const r = await get(f, "fixtures.json", CAPS.fixtures);
    const v = json(r.bytes);
    if (r.status !== 200 || !isRec(v)) throw new ServiceError("unavailable", r.status);
    // (the fixtures' clock: fixed at now_ms, or with clock "advancing", starting there and running in real time)
    if (typeof v.now_ms === "number") { now = v.now_ms; if (v.clock === "advancing") { const t0 = Date.now(), at = v.now_ms; clockFn = () => at + (Date.now() - t0); } }
    return v;
  })());
  // (a loopback test counts the reads each kind of request makes: window.__fleetReads)
  const count = (k: string) => { const w = window as unknown as { __fleetReads?: Record<string, number> }; const r = (w.__fleetReads ??= {}); r[k] = (r[k] ?? 0) + 1; };
  return {
    kind: "fixtures",
    async fleet() { count("fleet"); const v = await load(); return str(v.fleet) && str(v.aud) ? { fleet: v.fleet, aud: v.aud } : null; },
    async chain() { count("chain"); const v = await load(); return Array.isArray(v.chain) ? v.chain.filter(str) : []; },
    async hosts() { count("hosts"); const rows = hostsOf(await load()); if (!rows) throw new ServiceError("unavailable", 200); return rows; },
    // (the mock only: it reads each grant's gen to page as the service does; the page verifies them all the same)
    async grantsPage(host, before) {
      count("grants");
      const v = await load();
      const all: string[] = isRec(v.grants) && Array.isArray(v.grants[host]) ? v.grants[host].filter(str) : [];
      const genOf = (g: string) => { try { return Number(JSON.parse(g)?.body?.gen) || 0; } catch { return 0; } };
      return { grants: all.filter((g) => before === null || genOf(g) < before).slice(-16), head: all.reduce((m, g) => Math.max(m, genOf(g)), 0) };
    },
    async state(host) { const v = await load(); return isRec(v.state) && Object.hasOwn(v.state, host) ? v.state[host] : null; },
    async ops(host) { const v = await load(); return isRec(v.ops) && Object.hasOwn(v.ops, host) ? opsOf(v.ops[host]) : null; },
    async candidates(host) { const v = await load(); return isRec(v.candidates) && Object.hasOwn(v.candidates, host) && str(v.candidates[host]) ? new TextEncoder().encode(v.candidates[host] as string) : null; },
    now: () => (clockFn ? clockFn() : now > 0 ? now : Date.now()),
    async audience() { const v = await load(); return str(v.aud) ? v.aud : ""; },
    // (a loopback test may change the session meanwhile (window.__fleetSession), refuse its read
    //  (__fleetSessionError, a status and code) or delay it before it is answered (__fleetSessionDelay, ms; the answer's
    //  now_ms is then the service's clock after the delay))
    async session() {
      count("session");
      const w = window as unknown as { __fleetSession?: unknown; __fleetSessionError?: { status: number; code: string }; __fleetSessionDelay?: number };
      if (w.__fleetSessionDelay) await new Promise((r) => setTimeout(r, w.__fleetSessionDelay));
      if (w.__fleetSessionError) throw new ServiceError(w.__fleetSessionError.code, w.__fleetSessionError.status);
      const v = await load();
      const s = sessionOf(w.__fleetSession ?? v.session ?? { account: "fixture-account", reauth_ms: v.now_ms, now_ms: v.now_ms, fresh_ms: 300_000 });
      if (!s) throw new ServiceError("unavailable", 200);
      return s;
    },
    async fixtureBinding() { const v = await load(); return isRec(v.binding) && typeof v.binding.not_after_ms === "number" ? { not_after_ms: v.binding.not_after_ms } : null; },
    // (the fixtures take a post only to show what the page sent: window.__fleetPosted, on the loopback test page)
    async postEntry(bytes, expect) {
      const w = window as unknown as { __fleetPosted?: Uint8Array[]; __fleetPostedFor?: Expect[]; __fleetPostAnswer?: { status: number; body: unknown } };
      (w.__fleetPosted ??= []).push(bytes.slice());
      (w.__fleetPostedFor ??= []).push({ ...expect });
      // (the fixture service appends at the end of its chain: the entry number it answers is the chain's length)
      count("post");
      // (as the service does (#2831): the account and login the post names must be the posting session's, else 409)
      const v = await load();
      const now = sessionOf((window as unknown as { __fleetSession?: unknown }).__fleetSession ?? v.session ?? { account: "fixture-account", reauth_ms: v.now_ms, now_ms: v.now_ms, fresh_ms: 300_000 });
      const moved = !now || now.account !== expect.account || now.reauthMs !== expect.reauthMs;
      const a = w.__fleetPostAnswer ?? (moved ? { status: 409, body: { error: "session_changed" } } : { status: 200, body: { seq: Array.isArray(v.chain) ? v.chain.length : 0 } });
      if (a.status !== 200) throw refusal(a.status, new TextEncoder().encode(JSON.stringify(a.body)));
      // (an entry it takes is appended, as the service does: a genesis starts the fleet)
      if (!w.__fleetPostAnswer) {
        const text = new TextDecoder().decode(bytes);
        v.chain = [...(Array.isArray(v.chain) ? v.chain : []), text];
        if (!str(v.fleet)) { try { v.fleet = JSON.parse(text).body.fleet; } catch { /* (not ours to judge here) */ } }
      }
      return a.body as { seq: number };
    },
  };
}
