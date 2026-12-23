import type { SyncEnv } from "../../sync/env.ts";

/**
 * DEV's synthetic test accounts (SYNC_TEST_ACCOUNTS, a reviewed text binding in DEV's config): their plan is the fixed
 * DEV plan, never asked of CoCalc, which has no such account and never will (CoCalc would answer 404, and enable would
 * stay "busy" for ever).  Only where /auth/dev is (SHARE_DEV=1): bound anywhere else, the list gives no plan of its own
 * and the account takes the normal path (defense in depth, beside the config test that production binds neither list).
 * Only for an id in the test list alone: an id in SYNC_ACCOUNTS (a real account), in both lists too, takes the normal plan
 * lookup instead (on hosted DEV that is the fixed DEV sync plan, with no external request: design/sync-server.md §11).
 * A plan stored this way is kept only while this holds (account.ts: `limits_source`).
 */
export function testPlan(env: SyncEnv, account: string): boolean {
  const listed = (v: string | undefined) => (v ?? "").split(",").map((s) => s.trim()).filter(Boolean).includes(account);
  return env.SHARE_DEV === "1" && listed(env.SYNC_TEST_ACCOUNTS) && !listed(env.SYNC_ACCOUNTS);
}
