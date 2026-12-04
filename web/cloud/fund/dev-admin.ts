// The fund ledger's DEV ops route, on the dev site only (src/dev.ts): our admin's fund operations, made from a
// terminal through web/cloud/fund/dev-admin.mjs, its one caller.  The admin page (/admin) stays read-only.
//
//   POST /api/fund-dev/admin/<op>     op: createFund, setGroup, kill, inspect, closeMonth, creditCarry
//
// Each request is signed with FUND_ADMIN_KEY, a secret of the DEV Worker only, that dev-admin.mjs makes new for each
// use: x-fund-time (ms) and x-fund-signature, HMAC-SHA256 over "POST\n<path>\n<time>\n<body>", hex, compared in
// constant time, at most 5 minutes old either way.  The body is one JSON object of at most BODY_MAX bytes:
// {request_id: 32 hex, fund_id, args?}.  The call's audit row is written first, keyed by its request id (a replay is
// refused by the key, and a call whose row can't be written isn't made); then the fund's object, addressed only as
// idFromName(the validated fund_id), is called; then the row gets the answer's code.
//
// Unless the key, the ledger's object and its database are all bound, this answers nothing (the site's own 404):
// the production config binds none of them, and its entry doesn't import this (web/cloud/site/test-no-probe-in-prod.mjs).
import type { D1 } from "./ledger.ts";

export const FUND_ADMIN_PREFIX = "/api/fund-dev/admin/";
export const BODY_MAX = 16 * 1024;
export const SKEW_MS = 5 * 60_000;
export const OPS = ["createFund", "setGroup", "kill", "inspect", "closeMonth", "creditCarry"] as const;
type Op = (typeof OPS)[number];
const FUND_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const REQUEST_ID = /^[0-9a-f]{32}$/;

type Ledger = Record<Op, (args: Record<string, unknown>) => Promise<{ ok: boolean; code?: string }>>;
export interface FundDevEnv {
  FUND_ADMIN_KEY?: string;
  FUND_DB?: D1;
  FUND_LEDGER?: { idFromName(name: string): unknown; get(id: unknown): unknown };
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const refuse = (status: number, error: string) => json(status, { error });
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

/** Equal strings, in time that doesn't depend on where they differ. */
function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

async function hmacHex(key: string, msg: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg)));
}

/** The body, at most BODY_MAX bytes, read with a counting reader; null past it. */
async function boundedText(req: Request): Promise<string | null> {
  const len = req.headers.get("content-length");
  if (len !== null && (!/^\d+$/.test(len) || Number(len) > BODY_MAX)) return null;
  if (!req.body) return "";
  const reader = req.body.getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > BODY_MAX) {
      await reader.cancel().catch(() => {});
      return null;
    }
    parts.push(value);
  }
  const all = new Uint8Array(n);
  let at = 0;
  for (const p of parts) (all.set(p, at), (at += p.byteLength));
  return new TextDecoder("utf-8", { fatal: true }).decode(all);
}

/** The route, or null for any request it isn't (or when it isn't configured). */
export async function handleFundDevAdmin(req: Request, env: FundDevEnv, clock: () => number = Date.now): Promise<Response | null> {
  const url = new URL(req.url);
  if (!url.pathname.startsWith(FUND_ADMIN_PREFIX)) return null;
  if (!env.FUND_ADMIN_KEY || !env.FUND_DB || !env.FUND_LEDGER) return null;
  if (req.method !== "POST") return refuse(405, "method");
  const op = url.pathname.slice(FUND_ADMIN_PREFIX.length) as Op;
  if (!OPS.includes(op)) return refuse(404, "op");
  // the signature, before the body is trusted for anything
  const t = req.headers.get("x-fund-time") ?? "";
  const sig = req.headers.get("x-fund-signature") ?? "";
  if (!/^\d{13}$/.test(t) || Math.abs(clock() - Number(t)) > SKEW_MS) return refuse(401, "time");
  let body: string | null;
  try {
    body = await boundedText(req);
  } catch {
    return refuse(400, "body");
  }
  if (body === null) return refuse(413, "too_large");
  if (!same(await hmacHex(env.FUND_ADMIN_KEY, `POST\n${url.pathname}\n${t}\n${body}`), sig)) return refuse(401, "signature");
  let b: unknown;
  try {
    b = JSON.parse(body);
  } catch {
    return refuse(400, "json");
  }
  if (!b || typeof b !== "object" || Array.isArray(b)) return refuse(400, "json");
  const { request_id, fund_id, args } = b as { request_id?: unknown; fund_id?: unknown; args?: unknown };
  if (typeof request_id !== "string" || !REQUEST_ID.test(request_id)) return refuse(400, "request_id");
  if (typeof fund_id !== "string" || !FUND_ID.test(fund_id)) return refuse(400, "fund_id");
  if (args !== undefined && (!args || typeof args !== "object" || Array.isArray(args))) return refuse(400, "args");
  // the audit row, before the call: a replay is refused by its key, and nothing is called without a row
  try {
    await env.FUND_DB.prepare("INSERT INTO fund_admin_audit (request_id, at, op, fund_id) VALUES (?, ?, ?, ?)").bind(request_id, clock(), op, fund_id).run();
  } catch (e) {
    return /UNIQUE|PRIMARY KEY/i.test(String((e as Error)?.message ?? e)) ? refuse(409, "replay") : refuse(503, "audit");
  }
  const stub = env.FUND_LEDGER.get(env.FUND_LEDGER.idFromName(fund_id)) as Ledger;
  let answer: { ok: boolean; code?: string };
  try {
    // (the fund named by the request is the one the object is called for: args can't name another)
    answer = await stub[op]({ ...((args as Record<string, unknown>) ?? {}), fund_id });
  } catch {
    await env.FUND_DB.prepare("UPDATE fund_admin_audit SET outcome = 'error' WHERE request_id = ?").bind(request_id).run().catch(() => {});
    return refuse(502, "ledger");
  }
  const outcome = answer?.ok ? "ok" : String(answer?.code ?? "refused").slice(0, 64);
  await env.FUND_DB.prepare("UPDATE fund_admin_audit SET outcome = ? WHERE request_id = ?").bind(outcome, request_id).run().catch(() => {});
  return json(answer?.ok ? 200 : 409, answer);
}
