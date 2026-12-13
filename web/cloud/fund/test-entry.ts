// The Worker that web/cloud/fund/test-fund.mjs runs in Miniflare: the FundLedger object behind test-only routes that no
// deployed entry has.  It alone turns the ledger's test seams on (its clock, and running a batch without its
// prechecks, which shows each fence holds on its own).
(globalThis as { __SAGEBRUSH_FUND_TEST__?: boolean }).__SAGEBRUSH_FUND_TEST__ = true;
import { FundLedger } from "./ledger.ts";
export { FundLedger };

interface Env { FUND_LEDGER: DurableObjectNamespace<FundLedger> }

const METHODS = new Set([
  "createFund", "setGroup", "kill", "setAmounts", "revokeMember", "reserve", "renew", "saveWindow", "settle",
  "markUncertain", "resolveUncertain", "release", "credit", "recordOverrun", "closeMonth", "creditCarry", "inspect", "testClock", "testGate", "testParked", "testRelease",
]);

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const m = /^\/__test\/(\w+)$/.exec(new URL(req.url).pathname);
    if (!m || req.method !== "POST" || !METHODS.has(m[1])) return new Response("not found", { status: 404 });
    const b = (await req.json()) as { object?: string; args?: { fund_id?: string } & Record<string, unknown>; opts?: Record<string, unknown> };
    // (the object is the fund's own, by name, unless a row names another to show it refuses a fund not its own)
    const name = b.object ?? b.args?.fund_id;
    if (typeof name !== "string" || !name) return new Response("object", { status: 400 });
    const stub = env.FUND_LEDGER.get(env.FUND_LEDGER.idFromName(name)) as unknown as Record<string, (a: unknown, o?: unknown) => Promise<unknown>>;
    return Response.json(await stub[m[1]](b.args, b.opts ?? {}));
  },
};
