// ci: web-sync.12 order=50 runner=bun
// testPlan (web/cloud/sync/test-plan.ts), DEV's synthetic accounts' fixed plan: only with SHARE_DEV exactly "1" and only for
// an id in SYNC_TEST_ACCOUNTS alone; never for an id in SYNC_ACCOUNTS (alone or in both lists: a real account takes the
// normal plan lookup, which on hosted DEV is the fixed DEV sync plan), nor where SHARE_DEV isn't "1" (the list bound by mistake elsewhere gives no plan of its own).
//   bun web/cloud/sync/test-test-plan.mjs
import { testPlan } from "./test-plan.ts";
let failures = 0, count = 0;
const ok = (cond, what) => { count++; if (!cond) (failures++, console.log("FAIL", what)); };
const T = "5e5e5e5e-00d5-4e5e-8e5e-5e5e5e5e5ed5", R = "11111111-1111-4111-8111-111111111111";
ok(testPlan({ SHARE_DEV: "1", SYNC_TEST_ACCOUNTS: T }, T), "DEV, the id in the test list: the fixed plan");
ok(testPlan({ SHARE_DEV: "1", SYNC_TEST_ACCOUNTS: ` ${T} ,`, SYNC_ACCOUNTS: R }, T), "the test list's spaces and empty entries ignored");
ok(!testPlan({ SHARE_DEV: "1", SYNC_TEST_ACCOUNTS: T, SYNC_ACCOUNTS: T }, T) && !testPlan({ SHARE_DEV: "1", SYNC_TEST_ACCOUNTS: T, SYNC_ACCOUNTS: ` ${R}, ${T} ` }, T), "an id in both lists: never (a real account takes the normal plan lookup)");
ok(!testPlan({ SHARE_DEV: "1", SYNC_TEST_ACCOUNTS: T, SYNC_ACCOUNTS: R }, R), "an id in SYNC_ACCOUNTS alone: never (a real account takes the normal plan lookup)");
ok(!testPlan({ SHARE_DEV: "1" }, T), "no test list bound: never");
for (const v of [undefined, "", "0", "true", "1 ", "yes"]) ok(!testPlan({ SHARE_DEV: v, SYNC_TEST_ACCOUNTS: T }, T), `SHARE_DEV ${JSON.stringify(v)}: never, even with the id listed`);
ok(!testPlan({ SHARE_DEV: "1", SYNC_TEST_ACCOUNTS: T.toUpperCase() }, T) && !testPlan({ SHARE_DEV: "1", SYNC_TEST_ACCOUNTS: T.slice(0, 30) }, T), "only the exact id: no case folding, no prefix");
console.log(`${count - failures}/${count} passed`);
process.exit(failures ? 1 : 0);
