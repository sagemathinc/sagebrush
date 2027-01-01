// The Worker that writes down, for the second copy, a folder that is put away (src/index.ts).
//
// It answers nobody on the internet: no domain, no workers.dev name, no preview addresses, and its fetch is a 404.  The site
// reaches the entrypoint `Folders` by a service binding.  FOLDER_KEY is a secret of this Worker alone, set by hand and so not
// declared here; so are RECIPIENT and FINGERPRINT until the records' public key is there: without them it says no.
// Its log stays off.  Production has none until its owner makes the records' bucket and the key.
import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: ({ mode }) => {
    const dev = mode === "dev", of = (name: string) => (dev ? `${name}-dev` : name);
    return {
      name: of("sagebrush-records-writer"),
      compatibilityDate: "2026-10-01",
      entrypoint,
      workersDev: false,
      previewUrls: false,
      env: {
        // (the folders' store's own bucket: only read, writer.ts)
        FOLDERS: bindings.r2({ name: of("sagebrush-folder-store") }),
        NIGHTS: bindings.r2({ name: of("sagebrush-records") }),
        // (the site's, as ../site/cloudflare.config.ts names them)
        SHARE_DB: bindings.d1(dev ? { name: "sagebrush-share-dev", id: "94675861-6f72-4cbc-a419-b28647eb9e9e" } : { name: "sagebrush-share", id: "45ab1876-8005-4aeb-a6bb-dce86856eb2f" }),
        SYNC_ACCOUNT: bindings.durableObject({ worker: dev ? "sagebrush-site-dev" : "sagebrush-site", exportName: "SyncAccount" }),
        LIMIT: bindings.rateLimit({ namespace: dev ? "4160" : "4260", simple: { limit: 60, period: 60 } }),
        SITE_ORIGIN: bindings.text(dev ? "https://dev.sagebrush.space" : "https://sagebrush.space"),
      },
    };
  },
});
