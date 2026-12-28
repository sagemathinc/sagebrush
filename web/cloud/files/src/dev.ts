// The dev files Worker's entry (configured files host, `--mode dev`):
// a device's signed URLs for synced files (/p/, web/cloud/sync/server.ts
// handleSyncFiles) first, then sharing's
// files (./shared.ts), as the production entry has it.
import { env } from "cloudflare:workers";
import { handleSyncFiles, type Env as SyncFilesEnv } from "../../sync/server.ts";
import { sharedFiles, type SharedFilesEnv } from "./shared.ts";

export default {
  async fetch(request) {
    return (await handleSyncFiles(request, env as unknown as SyncFilesEnv)) ?? sharedFiles(request, env as unknown as SharedFilesEnv);
  },
} satisfies ExportedHandler;
