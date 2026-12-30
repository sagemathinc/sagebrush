// The Worker that web/share/test-share.mjs runs in Miniflare: the share API
// on any host, and this site's files Worker on host files.test.
import { sharedFiles } from "../files/src/shared.ts";
import { holdDb, holdRoute } from "../../share/test-d1-hold.ts";
import { handleShare, returnPath, scheduled, setPlanSeam, sharePreview, type ShareEnv } from "./server.ts";
import { devHarnessPlan, testPlansTable } from "./test-plans.ts";

// (tests only: per-account plans from the test's own test_plans table, test-plans.ts)
// (and, where a test writes none, the plans core's dev harness seeds for the MIT suites run against this server:
// run-mit-suite.mjs, devHarnessPlan)
setPlanSeam(async (env, account) => {
  const t = await testPlansTable(env, account);
  return t !== undefined ? t : devHarnessPlan(env, account);
});

export default {
  async fetch(req: Request, given: ShareEnv, ctx: { waitUntil(p: Promise<unknown>): void }) {
    // (tests only: the site licences' setting, of the site and of the files host, for this one request)
    const list = req.headers.get("x-test-licences"), env = list === null ? given : { ...given, SITE_LICENCE_DOMAINS: list, PLAN_BYTES: "50000000000" };
    if (new URL(req.url).hostname === "files.test") return sharedFiles(req, { SYNC_FILES_LIMIT: { limit: async () => ({ success: true }) }, ...env });
    // (tests only: sharePreview's answer, as the site Worker gets it)
    const p = /^\/__preview\/([^/@]+)(?:@(.+))?$/.exec(new URL(req.url).pathname);
    if (p) {
      // (@nodb: a deployment without D1; @dberr: D1 failing)
      const failing = { prepare: () => { throw new Error("D1 is down"); } };
      const e = p[2] === "nodb" ? { ...env, SHARE_DB: undefined } : p[2] === "dberr" ? { ...env, SHARE_DB: failing as never } : env;
      return Response.json(await sharePreview(e, p[1], p[2] && p[2] !== "nodb" && p[2] !== "dberr" ? p[2] : null));
    }
    // (tests only: returnPath's answer, the sign-in return check WorkOS's sign-in uses)
    if (new URL(req.url).pathname === "/__return") return Response.json({ ret: returnPath(new URL(req.url).searchParams.get("p"), new URL(req.url).origin) });
    // (tests only: a D1 write held between its checks and its commit, test-d1-hold.ts)
    const held = await holdRoute(req);
    if (held) return held;
    return (await handleShare(req, env.SHARE_DB ? { ...env, SHARE_DB: holdDb(env.SHARE_DB) } : env, ctx)) ?? new Response("not the API", { status: 404 });
  },
  async scheduled(_e: unknown, env: ShareEnv) {
    await scheduled(env);
  },
};
