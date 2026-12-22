// The production files Worker's entry (configured files host): a device's signed URLs for synced
// files (/p/, web/cloud/sync/server.ts handleSyncFiles) first, then the shared entry (./index.ts, sharing's
// files), as the dev entry (./dev.ts) has it.  The URLs are signed by the production site with the same
// SYNC_URL_KEY, and only https://sagebrush.space may read them from a page (SYNC_SITE_ORIGIN).
import { env } from "cloudflare:workers";
import { handleSyncFiles, type Env as SyncFilesEnv } from "../../sync/server.ts";
import files from "../../../files/src/index.ts";

export default {
  async fetch(request, e, ctx) {
    return (await handleSyncFiles(request, env as unknown as SyncFilesEnv)) ?? files.fetch!(request, e, ctx);
  },
} satisfies ExportedHandler;
