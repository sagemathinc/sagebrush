// The Worker of test-hostrelay-chain.mjs: the sync service as its own suites run it (../sync/test-entry.ts), with real
// account objects, and the hosted relay's routes before it, as on the site. x-test-reg: "deny", or the one key refused.
// x-test-account-fails: the account's object throws.
import site from "../sync/test-entry.ts";
export * from "../sync/test-entry.ts";
import { handleHostRelay, type HostRelayServerEnv } from "./server.ts";
export { HostRelay } from "./relay.ts";

export default {
  async fetch(req: Request, env: HostRelayServerEnv, ctx: { waitUntil(p: Promise<unknown>): void }) {
    const deny = req.headers.get("x-test-reg") ?? "";
    let e: HostRelayServerEnv = { ...env, HOST_RELAY_REG: { limit: async ({ key }) => ({ success: !["deny", key].includes(deny) }) } };
    if (req.headers.get("x-test-account-fails")) e = { ...e, SYNC_ACCOUNT: { idFromName: () => 0, get: () => ({ e2eChain: async () => ({ error: { code: "busy", message: "" } }) }) } as never };
    return (await handleHostRelay(req, e, ctx)) ?? site.fetch(req, env as never, ctx);
  },
};
