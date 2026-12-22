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

/**
 * Tests only: the plans core's dev harness (web/share/serve-dev.mjs startDev({ limits })) seeds for the MIT suites it
 * runs against this server (run-mit-suite.mjs, e.g. the share dialog's): a limits_cache row per account, fetched far in
 * the future, as core's own server reads its plans.  This server reads no limits_cache (the table is retired), so the
 * hosted test entry hands such a seed to the plan seam instead: a row with fetched > now is the harness's, and is the
 * account's plan; any other row, or none, has no say.
 */
export async function devHarnessPlan(env: { SHARE_DB?: D1 }, account: string): Promise<unknown> {
  if (!env.SHARE_DB) return undefined;
  try {
    const r = await env.SHARE_DB.prepare("SELECT limits FROM limits_cache WHERE account_id = ?1 AND fetched > ?2").bind(account, Math.floor(Date.now() / 1000)).first<{ limits: string }>();
    return r ? JSON.parse(r.limits) : undefined;
  } catch {
    return undefined;
  }
}
