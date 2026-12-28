import { env } from "cloudflare:workers";
import { handleShare, scheduled, type ShareEnv } from "../../share/server.ts";
import { handleEngines, handleLibChunk, handlePkg, type EnginesEnv } from "../../engines.ts";
import { syncScheduled, type Env as SyncSiteEnv } from "../../sync/server.ts";
import * as BUILD_ID from "./build-id.ts";
import { handleMoved } from "../../agents-moved.ts";
import { handleVersion } from "../../version.ts";
import { handleChanges } from "../../changes.ts";
import { handleDeploys } from "../../deploys-db.ts";
import { handleGhPage, handleSharePage } from "./preview.ts";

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
// its bindings are (the dev site for now).  Anything else is a 404 page.
export default {
  async fetch(request, _env, ctx) {
    const url = new URL(request.url);
    // (which build this is, for the stamp the site's pages show: web/version.ts; a build with no release answers nothing)
    const version = handleVersion(request, BUILD_ID);
    if (version) return version;
    // (the Agents page's address before it was the first page: web/agents-moved.ts)
    const moved = handleMoved(request);
    if (moved) return moved;
    // (the site's deploys, from the share database: web/deploys-db.ts; and "What changed", the same as a page: web/changes.ts)
    const deploys = await handleDeploys(request, (env as ShareEnv).SHARE_DB);
    if (deploys) return deploys;
    const changes = await handleChanges(request, () => handleDeploys(new Request(new URL("/deploys.json", request.url)), (env as ShareEnv).SHARE_DB));
    if (changes) return changes;
    const shared = await handleShare(request, env as ShareEnv, ctx);
    if (shared) return shared;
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
  // (design/sync-server.md §9), each on its own, so one failing never stops the other.  Sync's returns at once where its
  // bindings aren't (the flag, §11), so this changes nothing until sync is bound.
  async scheduled() {
    const jobs = await Promise.allSettled([scheduled(env as ShareEnv), syncScheduled(env as unknown as SyncSiteEnv)]);
    // (a failure still fails the run, as Cloudflare's cron status should show, once both have settled)
    const failed = jobs.filter((j): j is PromiseRejectedResult => j.status === "rejected");
    if (failed.length) throw new AggregateError(failed.map((j) => j.reason), "a scheduled job failed");
  },
} satisfies ExportedHandler;
