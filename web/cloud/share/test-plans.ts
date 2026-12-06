// Tests only: the plan seam the test entries install (server.ts's plan seam): per-account plans a test writes to its
// own table,
//   CREATE TABLE test_plans (account_id TEXT PRIMARY KEY, plan TEXT, held INTEGER NOT NULL DEFAULT 0)
// plan: the account's plan as JSON; NULL, or no row, for "no plan" (as a plan source that has no such account).  No
// table (a test that writes no plans) or no D1: no say, and the normal path decides.  held 1: the lookup waits
// (polling, as workerd refuses a promise resolved from another request) until the test sets it back to 0, so a test
// can hold a request at its plan lookup; at most 30 s.
import type { D1 } from "./server.ts";

export async function testPlansTable(env: { SHARE_DB?: D1 }, account: string): Promise<unknown> {
  if (!env.SHARE_DB) return undefined;
  try {
    for (let i = 0; ; i++) {
      const r = await env.SHARE_DB.prepare("SELECT plan, held FROM test_plans WHERE account_id = ?1").bind(account).first<{ plan: string | null; held: number }>();
      if (r?.held && i < 1500) {
        await new Promise((res) => setTimeout(res, 20));
        continue;
      }
      return r && r.plan !== null ? JSON.parse(r.plan) : null;
    }
  } catch {
    return undefined;
  }
}
