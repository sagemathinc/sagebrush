// The dev site's entry (dev.sagebrush.space, `--mode dev`): the production
// entry (./index.ts) with sync on (web/cloud/sync, web/cloud/design/sync-server.md), which
// production neither imports nor exports.  Sync answers first: /api/sync/,
// and its part of /auth/logout and /api/admin/ (sign-out's revoke, a purge's
// sync part), before sharing's; then the production entry answers as it does
// there.  Its two object classes are exported here, for the dev config's
// bindings.  The test seams stay off: only web/cloud/sync/test-entry.ts sets them.
// The databaseSize probe (web/cloud/sync/dev-probe.ts) answers its own path first,
// and its class is exported here only: production imports none of it.  So do the cloud volumes' delete probe
// (web/cloud/sync/dev-delete-probe.ts) and the network relay's token route
// (./relay-token.ts, POST /api/relay/token), for verified RELAY_EMAIL_DOMAIN addresses only, and the old /linux/ disk cleanup (./linux.ts).
import { env } from "cloudflare:workers";
import { handleSync, type Env as SyncSiteEnv } from "../../sync/server.ts";
// (cloud volumes, DEV only: 404 unless CLOUD_VOLUMES and its bindings are set, web/cloud/sync/cloud-route.ts)
import { handleCloud, type CloudEnv } from "../../sync/cloud-route.ts";
import { handleSizeProbe, type ProbeEnv } from "../../sync/dev-probe.ts";
import { handleDeleteProbe, type DeleteProbeEnv } from "../../sync/dev-delete-probe.ts";
import { handleRelayToken, type RelayTokenEnv } from "./relay-token.ts";
import { handleLinux, type LinuxEnv } from "./linux.ts";
import { handleFundDevAdmin, type FundDevEnv } from "../../fund/dev-admin.ts";
import site from "./index.ts";
import { publicSignedWriteRefusal } from "../../share/signer.ts";
export { SyncAccount } from "../../sync/account.ts";
export { SyncDoc } from "../../sync/doc.ts";
export { SyncDocProbe } from "../../sync/dev-probe.ts";
export { SyncVolume } from "../../sync/volume.ts";
// (the remotes' two object classes (b4a), for the dev config's bindings; production exports neither)
export { RemoteRelay } from "../../remote/relay.ts";
export { RemoteAccount } from "../../remote/account.ts";
// (the hosted relay for Sagebrush hosts, web/cloud/hostrelay: its object class, for the dev config's binding once added)
export { HostRelay } from "../../hostrelay/relay.ts";
// (the signer origin's entrypoint, which only the keys Worker's service binding reaches: ./index.ts)
export { SignerGate } from "./index.ts";

export default {
  async fetch(request, e, ctx) {
    // (the signed fleet writes are the signer origin's alone: refused first, before sync's and every other handler, as
    // ./index.ts's own fetch also does (signer-session-gate-d1.md §3))
    const signedWrite = publicSignedWriteRefusal(request);
    if (signedWrite) return signedWrite;
    // (POST /api/relay/token: a token for the DEV network relay, for verified RELAY_EMAIL_DOMAIN addresses only: ./relay-token.ts;
    // /linux/: the old origin's cleanup and redirect: ./linux.ts)
    // (POST /api/fund-dev/admin/<op>: the fund ledger's DEV ops route, signed with FUND_ADMIN_KEY; nothing unless its
    // key, object and database are bound: web/cloud/fund/dev-admin.ts)
    return (await handleFundDevAdmin(request, env as unknown as FundDevEnv)) ?? (await handleSizeProbe(request, env as unknown as ProbeEnv)) ?? (await handleDeleteProbe(request, env as unknown as DeleteProbeEnv)) ?? (await handleRelayToken(request, env as unknown as RelayTokenEnv, ctx)) ?? handleLinux(request, env as unknown as LinuxEnv) ?? (await handleCloud(request, env as unknown as CloudEnv)) ?? (await handleSync(request, env as unknown as SyncSiteEnv, ctx)) ?? site.fetch!(request, e, ctx);
  },
  scheduled: site.scheduled,
} satisfies ExportedHandler;
