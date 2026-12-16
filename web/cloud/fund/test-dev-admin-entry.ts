// The Worker that web/cloud/fund/test-fund-dev-admin.mjs runs in Miniflare: the DEV ops route (./dev-admin.ts) as the dev
// site mounts it, before anything else answers, and the FundLedger class.  Unlike ./test-entry.ts, this doesn't turn
// the ledger's test seams on: the route reaches the ledger as the dev site does, seams off.
import { handleFundDevAdmin, type FundDevEnv } from "./dev-admin.ts";
import { FundLedger } from "./ledger.ts";
export { FundLedger };

export default {
  async fetch(req: Request, env: FundDevEnv): Promise<Response> {
    return (await handleFundDevAdmin(req, env)) ?? new Response("the site's own answer", { status: 404 });
  },
};
