// The user-content domain: shared files by hash (web/share/files.ts), from
// the share API's R2 bucket, never from sagebrush.space itself.
// `--mode dev` serves the dev bucket on its configured files host, and
// production its own on its configured files host; each serves sync's files
// too: a device's signed URLs (/p/, web/cloud/sync/server.ts handleSyncFiles), from
// its own entry, src/dev.ts and src/prod.ts, signed by its own site.
import { filesHosts } from "../../content-domains.mts";
import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/prod.ts" with { type: "cf-worker" };
import * as devEntrypoint from "./src/dev.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: ({ mode }) => {
    const dev = mode === "dev";
    return {
      name: dev ? "sagebrush-files-dev" : "sagebrush-files",
      compatibilityDate: "2026-10-01",
      // (both entries are the shared one, ./src/index.ts, with sync's signed reads on: ./src/prod.ts, ./src/dev.ts)
      entrypoint: dev ? devEntrypoint : entrypoint,
      domains: filesHosts(dev ? "dev" : "prod"),
      env: {
        SHARE_BUCKET: bindings.r2({ name: dev ? "sagebrush-share-dev" : "sagebrush-share" }),
        // (which files each collection may serve)
        SHARE_DB: dev ? bindings.d1({ name: "sagebrush-share-dev", id: "94675861-6f72-4cbc-a419-b28647eb9e9e" }) : bindings.d1({ name: "sagebrush-share", id: "45ab1876-8005-4aeb-a6bb-dce86856eb2f" }),
        // (not declared here: SITE_LICENCE_DOMAINS and PLAN_BYTES.  Where its site has them, this needs the same, set first:
        // else a private link of an account with a site licence opens there and its files don't. share/shown.ts linkSites)
        // (the same key as its site's, which signs the URLs; per IP, 600 a minute, §9, in a namespace of each
        // deployment's own)
        SYNC_URL_KEY: bindings.secret(),
        SYNC_FILES_LIMIT: bindings.rateLimit({ namespace: dev ? "4103" : "4203", simple: { limit: 600, period: 60 } }),
        // (the one origin allowed to read them from a page: its own site)
        SYNC_SITE_ORIGIN: bindings.text(dev ? "https://dev.sagebrush.space" : "https://sagebrush.space"),
      },
    };
  },
});
