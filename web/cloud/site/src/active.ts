// POST /api/active: first-party active-user counts (active-users plan r2 §1.2, r3 §E, r4a §1, the country addendum
// r2).  A signed-out notebook-app browser sends {"v":1,"day":1,"week":W,"month":M,"client":"web"} at most once per
// server day (core web/active.ts); with a live session the request counts the account instead (A1, as any
// authenticated request does).  The answer, after the write has committed, is the time left until the server's next
// UTC day, ISO week and month, so the browser keeps instants on its own clock and does no calendar arithmetic.
//
// Admission, in this order, each its own mechanism (r3 §E): method, Origin, Sec-Fetch-Site, Content-Type, the rate
// limit (per client IP, 10 a minute, in Cloudflare's memory: the IP is never stored), a bounded streaming read (128 B),
// fatal UTF-8 decoding, JSON.parse, the canonical form, the keys of the body's version, its values, its client.
// Nothing is logged, on success or failure.

import { activityBatch, country, sessionOf, touchNow, type Ctx, type ShareEnv } from "../../share/server.ts";
import { periods } from "../../share/periods.ts";

export interface ActiveEnv extends ShareEnv {
  SITE_ORIGIN?: string;
  ACTIVE_LIMIT?: { limit(o: { key: string }): Promise<{ success: boolean }> };
}

const PATH = "/api/active";
/** M-read: the body's bound; nothing beyond it is pulled */
const MAX_BODY = 128;
/** the closed grammar, per version (r4a §1): exactly these keys, in this order (phase 2 adds 2: [...]) */
export const BODY = { 1: ["v", "day", "week", "month", "client"] } as const;
const BROWSER = `INSERT INTO activity_days (day, population, client, first_day, first_week, first_month) VALUES (?1, 'browser', 'web', 1, ?2, ?3)
ON CONFLICT (day, population, client) DO UPDATE SET first_day = first_day + 1, first_week = first_week + excluded.first_week, first_month = first_month + excluded.first_month`;
const BROWSER_C = `INSERT INTO activity_country_days (day, population, country, first_day, first_week, first_month) VALUES (?1, 'browser', ?2, 1, ?3, ?4)
ON CONFLICT (day, population, country) DO UPDATE SET first_day = first_day + 1, first_week = first_week + excluded.first_week, first_month = first_month + excluded.first_month`;

const no = (status: number, extra: Record<string, string> = {}) => new Response(null, { status, headers: { "cache-control": "no-store", ...extra } });

/** The body, or null once more than MAX_BODY bytes have arrived (the stream is cancelled; Content-Length isn't
 * trusted). */
async function readBounded(req: Request): Promise<Uint8Array | null> {
  if (!req.body) return new Uint8Array(0);
  const r = req.body.getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await r.read();
    if (done) break;
    n += value.byteLength;
    if (n > MAX_BODY) {
      await r.cancel().catch(() => {});
      return null;
    }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.byteLength;
  }
  return out;
}

/** The count's response, or null if req isn't for it. */
export async function handleActive(req: Request, env: ActiveEnv, _ctx: Ctx): Promise<Response | null> {
  if (new URL(req.url).pathname !== PATH) return null;
  if (req.method !== "POST") return no(405, { allow: "POST" }); // M-method
  if (!env.SITE_ORIGIN || req.headers.get("origin") !== env.SITE_ORIGIN) return no(403); // M-origin
  if (req.headers.get("sec-fetch-site") !== "same-origin") return no(403); // M-site
  if (req.headers.get("content-type") !== "application/json") return no(403); // M-ctype
  const ip = req.headers.get("cf-connecting-ip") ?? "";
  if (!env.ACTIVE_LIMIT || !(await env.ACTIVE_LIMIT.limit({ key: ip })).success) return no(429); // M-rate
  const bytes = await readBounded(req);
  if (!bytes) return no(400); // M-read
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); // M-decode (a leading BOM is stripped, as text())
  } catch {
    return no(400);
  }
  let v: unknown;
  try {
    v = JSON.parse(text); // M-parse
  } catch {
    return no(400);
  }
  if (JSON.stringify(v) !== text) return no(400); // M-canon
  const o = (v && typeof v === "object" && !Array.isArray(v) ? v : {}) as Record<string, unknown>;
  if (Object.keys(o).join() !== BODY[1].join()) return no(400); // M-keys
  if (!(o.v === 1 && o.day === 1 && (o.week === 0 || o.week === 1) && (o.month === 0 || o.month === 1))) return no(400); // M-values
  if (o.client !== "web") return no(400); // M-client
  const db = env.SHARE_DB;
  if (!db) return no(503);
  const ms = touchNow(), s = Math.floor(ms / 1000), p = periods(s), cty = country(req);
  // (a live session counts the account, A1 + A1C + A2; none, the browser and its country: committed before the answer)
  // (the session read inside the guarded flow: a failed read is 503 and counts nothing, never the browser instead)
  let who: Awaited<ReturnType<typeof sessionOf>> = null;
  try {
    who = await sessionOf(req, env);
    if (who) await db.batch(activityBatch(db, who.id, who.session, ms, cty));
    else await db.batch([db.prepare(BROWSER).bind(p.day, o.week, o.month), db.prepare(BROWSER_C).bind(p.day, cty, o.week, o.month)]);
  } catch {
    return no(503);
  }
  return Response.json({ as: who ? "a" : "b", nd: p.nextDay - s, nw: p.nextWeek - s, nm: p.nextMonth - s }, { headers: { "cache-control": "no-store" } });
}
