import { env } from "cloudflare:workers";
import { handleShare, scheduled, type ShareEnv } from "../../share/server.ts";
import { handleEngines, handleLibChunk, handlePkg, type EnginesEnv } from "../../../engines.ts";
import { syncScheduled, type Env as SyncSiteEnv } from "../../sync/server.ts";
import { BUILD } from "./build-id.ts";
import * as BUILD_ID from "./build-id.ts";
import { handleMoved } from "../../../agents-moved.ts";
import { handleVersion } from "../../../version.ts";
import { handleChanges } from "../../../changes.ts";
import { handleDeploys } from "../../../deploys-db.ts";
import { setServed } from "../../sync/floors.ts";

// (the release this Worker serves (force-reload r7.2 §1; cloud PR A census r3 §5): build-release.sh appends
// `export const RELEASE = {"n": N, "core": "SHA"}` to the generated build-id.ts; any other build has none, and serves
// n 0.  setServed keeps it only as an exact pair of the bundled registry)
setServed((BUILD_ID as { RELEASE?: unknown }).RELEASE);
import { handleGhPage, handleSharePage } from "./preview.ts";
import { handleAdmin, type AdminEnv } from "./admin/server.ts";
import { handleActive, type ActiveEnv } from "./active.ts";
import { billingScheduled, handleBilling, type BillingEnv } from "../../billing/server.ts";
import { handleRemote } from "../../remote/server.ts";
import { handleHostRelay, type HostRelayServerEnv } from "../../hostrelay/server.ts";
import { handleHostDrive, heldCopied, hostDriveScheduled, type HostDriveEnv } from "../../hostdrive/server.ts";
import { holdOf, type HoldEnv } from "../../share/put-back.ts";
import { COPY_CRON, copyScheduled, handleCopy, type CopyEnv } from "../../records/address.ts";
import { handleFleet, type FleetEnv } from "../../fleet/server.ts";
import { shareSession } from "../../fleet/person.ts";
import { publicSignedWriteRefusal } from "../../share/signer.ts";
// (the signer origin's entrypoint (signer-session-gate-d1.md): a named WorkerEntrypoint that only the keys Worker's
// SITE service binding reaches, kept with the route table it enforces in web/cloud/keys; ./prod.ts and ./dev.ts export
// it from here. The default fetch below never makes its signer context: no request to it reaches SignerGate)
export { SignerGate } from "../../keys/signer-gate.ts";

/** The answer for a file that isn't here, never kept by a browser: _headers' rules are applied to it as to any other, so
 *  one asked for while a deploy goes round, at a name kept for good, would stay missing there for good. */
const missing = (r: Response): Response => {
  if (r.status !== 404) return r;
  const headers = new Headers(r.headers);
  headers.set("Cache-Control", "no-store");
  return new Response(r.body, { status: 404, statusText: r.statusText, headers });
};

// Static assets are served before this runs (the atlas isn't served: its pages and data come back later through
// the site's own publishing; web/atlas stays in the tree).  The share
// API (/auth/, /api/share/, /api/admin/) is web/share/server.ts, on where
// its bindings are (the dev site for now).  The admin page (/admin, ./admin/server.ts) answers first.  Anything
// else is a 404 page.
export default {
  async fetch(request, _env, ctx) {
    // (the signed fleet writes are the signer origin's alone (signer-session-gate-d1.md §3): on this public fetch they
    // are 403 signer_required first, before any body, session, rate limit or handler; the fleet's own gate is the second
    // line)
    const signedWrite = publicSignedWriteRefusal(request);
    if (signedWrite) return signedWrite;
    const url = new URL(request.url);
    // (which build this is, for the stamp the site's pages show: core's web/version.ts, from BUILD and the RELEASE line
    // build-release.sh appends; first, before the admin page and every other route)
    const version = handleVersion(request, BUILD_ID);
    if (version) return version;
    // (the Agents page's address before it was the first page: web/agents-moved.ts)
    const moved = handleMoved(request);
    if (moved) return moved;
    // (the site's deploys, from the share database: web/deploys-db.ts; and "What changed", the same as a page: web/changes.ts)
    const deploys = await handleDeploys(request, (env as any).SHARE_DB);
    if (deploys) return deploys;
    const changes = await handleChanges(request, () => handleDeploys(new Request(new URL("/deploys.json", request.url)), (env as any).SHARE_DB));
    if (changes) return changes;
    const admin = await handleAdmin(request, env as AdminEnv, ctx, { build: BUILD });
    if (admin) return admin;
    // (first-party active-user counts, POST /api/active: ./active.ts, before the share API)
    const active = await handleActive(request, env as ActiveEnv, ctx);
    if (active) return active;
    // (Stripe's messages, web/cloud/billing: POST /api/billing/stripe; inert, 404, until its settings are there)
    const billing = await handleBilling(request, env as unknown as BillingEnv, ctx);
    if (billing) return billing;
    const shared = await handleShare(request, env as ShareEnv, ctx);
    if (shared) return shared;
    // (the older way to one's own computer, web/cloud/remote: its routes have ended)
    const remote = handleRemote(request);
    if (remote) return remote;
    // (the hosted relay for Sagebrush hosts, web/cloud/hostrelay: /relay/v1/* and /api/relay/v1/*; inert, 404, until
    // its bindings are set)
    const hostRelay = await handleHostRelay(request, env as HostRelayServerEnv, ctx);
    if (hostRelay) return hostRelay;
    // (hosts' folders saved to the account, web/cloud/hostdrive: /api/drive/v1/*; inert, 404, until its bindings are set)
    const hostDrive = await handleHostDrive(request, env as HostDriveEnv, ctx);
    if (hostDrive) return hostDrive;
    // (the second copy's words, web/cloud/records/address.ts: /api/copy/v1/*; inert, 404, until COPY_KEY is set)
    const copy = await handleCopy(request, env as CopyEnv, { here: (folder, head, read) => heldCopied(env as HostDriveEnv, folder, head, read), holds: async () => !!holdOf(env as HoldEnv)?.held() });
    if (copy) return copy;
    // (the fleet, core's web/cloud/fleet: only /api/fleet/v1/*, and inert, 404, until its D1 is bound (cloudflare.config.ts
    // fleetBindings); the person's routes read the site's own session, as fleet/worker.ts does)
    if (url.pathname.startsWith("/api/fleet/v1/") && (env as FleetEnv).FLEET_DB) {
      const fleet = await handleFleet(request, env as FleetEnv, {}, shareSession(env as FleetEnv, ctx));
      if (fleet) return fleet;
    }
    // engines by their content, from R2 (web/engines.ts)
    const engine = await handleEngines(request, env as EnginesEnv, ctx);
    if (engine) return engine;
    // a library chunk of an earlier build, which a deploy took out of lib/,
    // from R2 (web/engines.ts)
    const chunk = await handleLibChunk(request, env as EnginesEnv, ctx);
    if (chunk) return chunk;
    // an optional package set's index or chunk, by its content, from R2 (web/engines.ts)
    const pkg = await handlePkg(request, env as EnginesEnv, ctx);
    if (pkg) return pkg;
    // a shared collection's page (web/share-client/view.html, at /s/), with its link preview (./preview.ts)
    const share = await handleSharePage(request, url, env as any);
    if (share) return share;
    // a notebook or folder of a public GitHub repository (/gh/<owner>/<repo>/...): the same page, which reads GitHub
    // from the reader's browser (web/gh/source.ts); this Worker never fetches GitHub
    const gh = handleGhPage(request, url, env as any);
    if (gh) return gh;
    return missing(await env.ASSETS.fetch(request));
  },
  // The daily jobs, side by side: sharing's, and sync's inventory and receipt prune
  // (web/cloud/design/sync-server.md §9), each on its own, so one failing never stops the other.  Sync's returns at once where its
  // bindings aren't (the flag, §11), so this changes nothing until sync is bound; payments' (web/cloud/billing) too.
  async scheduled(controller?: { cron?: string }) {
    // (a trigger of its own looks at the second copy only, each hour, so that its silence is heard the same day)
    if (controller?.cron === COPY_CRON) return copyScheduled(env as CopyEnv);
    const jobs = await Promise.allSettled([scheduled(env as ShareEnv), syncScheduled(env as unknown as SyncSiteEnv), hostDriveScheduled(env as HostDriveEnv), billingScheduled(env as unknown as BillingEnv), copyScheduled(env as CopyEnv)]);
    // (a failure still fails the run, as Cloudflare's cron status should show, once all have settled)
    const failed = jobs.filter((j): j is PromiseRejectedResult => j.status === "rejected");
    if (failed.length) throw new AggregateError(failed.map((j) => j.reason), "a scheduled job failed");
  },
} satisfies ExportedHandler;
