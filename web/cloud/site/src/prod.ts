// The production site's entry (sagebrush.space): the shared entry (./index.ts) with sync on (web/cloud/sync,
// web/cloud/design/sync-server.md), as the dev entry (./dev.ts) has it, minus everything that is DEV's only: no
// databaseSize probe (web/cloud/sync/dev-probe.ts) and no test seams (only web/cloud/sync/test-entry.ts sets them).
// Sync answers first: /api/sync/, and its part of /auth/logout and /api/admin/ (sign-out's revoke, a purge's
// sync part), before sharing's; then the shared entry answers as it always has.  Who may ask to sync is every
// signed-in account (SYNC_ADMIT "all", a reviewed text binding, sagebrush#4142) or SYNC_ACCOUNTS, a secret
// (comma-separated account ids); who gets sync is an account with a plan (SYNC_EMAILS or an active class).  The kill
// switch is both: unset SYNC_ADMIT (a config change) and empty SYNC_ACCOUNTS; production binds no
// SYNC_TEST_ACCOUNTS (test-no-test-accounts-in-prod.mjs).  My files' cloud volumes (/api/cloud/v1/) answer before it, for
// the accounts in CLOUD_ACCOUNTS only (web/cloud/sync/my-files-on.ts); unset, nobody, which is its kill switch.  Sync's
// two object classes, the volumes' one, connected computers' two and the host relay's one are exported here, for the
// production config's bindings.
import { env } from "cloudflare:workers";
import { handleSync, type Env as SyncSiteEnv } from "../../sync/server.ts";
import { handleCloud, type CloudEnv } from "../../sync/cloud-route.ts";
import site from "./index.ts";
import { handleRelayAccounts, type RelayTokenEnv } from "./relay-token.ts";
import { publicSignedWriteRefusal } from "../../share/signer.ts";
export { SyncAccount } from "../../sync/account.ts";
export { SyncDoc } from "../../sync/doc.ts";
export { SyncVolume } from "../../sync/volume.ts";
// (connected computers: the relay's and the account's object classes, for the production config's bindings)
export { RemoteRelay } from "../../remote/relay.ts";
export { RemoteAccount } from "../../remote/account.ts";
// (the hosted relay for Sagebrush hosts, web/cloud/hostrelay: its object class, for the production config's binding)
export { HostRelay } from "../../hostrelay/relay.ts";
// (the signer origin's entrypoint, which only the keys Worker's service binding reaches: ./index.ts)
export { SignerGate } from "./index.ts";

export default {
  async fetch(request, e, ctx) {
    // (the signed fleet writes are the signer origin's alone: refused first, before sync's and every other handler, as
    // ./index.ts's own fetch also does (signer-session-gate-d1.md §3))
    const signedWrite = publicSignedWriteRefusal(request);
    if (signedWrite) return signedWrite;
    // (DEV's own sync routes, /api/sync/dev/ (the databaseSize probe's), don't exist here: a 404 before sync's gates,
    // whatever the request carries, so an unauthenticated check can see it)
    if (new URL(request.url).pathname.startsWith("/api/sync/dev/")) return Response.json({ error: "not found" }, { status: 404 });
    // (the network relay's tokens: "no relay" until its settings are bound, then the accounts RELAY_ACCOUNTS says; and the
    // relay's own question)
    const relay = await handleRelayAccounts(request, env as unknown as RelayTokenEnv, ctx);
    if (relay) return relay;
    // (cloud volumes: 404 but for the accounts in CLOUD_ACCOUNTS)
    return (await handleCloud(request, env as unknown as CloudEnv)) ?? (await handleSync(request, env as unknown as SyncSiteEnv)) ?? site.fetch!(request, e, ctx);
  },
  scheduled: site.scheduled,
} satisfies ExportedHandler;
