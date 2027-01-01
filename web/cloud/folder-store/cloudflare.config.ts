// The Worker that keeps the folders people's computers save (src/index.ts): the store (../store) over a bucket of its own.
//
// It answers nobody on the internet: no domain, no workers.dev name, no preview addresses, and its fetch is a 404.  The site
// reaches the entrypoints `Site` and `Hosts` by two service bindings.  STORE_KEY, 32 random bytes as base64url, is a secret of this
// Worker alone, set by hand and so not declared here: without it no access is given out.  It has no key for an admin: that is `Site`.
// Its log stays off.
import { bindings, defineConfig, exports } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: ({ mode }) => {
    const dev = mode === "dev", name = dev ? "sagebrush-folder-store-dev" : "sagebrush-folder-store";
    return {
      name,
      compatibilityDate: "2026-10-01",
      entrypoint,
      workersDev: false,
      previewUrls: false,
      env: {
        BUCKET: bindings.r2({ name }),
        LEDGER: bindings.durableObject({ worker: name, exportName: "VolumeLedger" }),
        // (what the bucket was made with; never another once there's a volume in it)
        BUCKET_JURISDICTIONS: bindings.text('{"sb":"none"}'),
        // (where the site has the S3 side: what computers sign their requests for)
        BASE_PATH: bindings.text("/sb-store"),
        PUBLIC_URL: bindings.text(dev ? "https://dev.sagebrush.space/sb-store" : "https://sagebrush.space/sb-store"),
        // (an object of a computer's is a pack of the format, some 17 MB)
        MAX_BODY_BYTES: bindings.text(String(64 * 2 ** 20)),
        // (volumes are made by the site alone, for everybody)
        CREATE_PER_MIN: bindings.text("600"),
      },
      exports: { VolumeLedger: exports.durableObject({ storage: "sqlite" }) },
    };
  },
});
