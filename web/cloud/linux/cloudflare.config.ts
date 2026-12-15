// Only the Linux origin can exchange a pass for a host-only disk asset cookie.
import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/dev.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: ({ mode }) => {
    if (mode !== "dev") throw new Error("Linux in a tab is DEV only");
    return {
      name: "sagebrush-linux-dev",
      compatibilityDate: "2026-10-01",
      entrypoint,
      domains: ["linux-dev.sagebrush.space"],
      workersDev: false,
      previewUrls: false,
      env: {
        LINUX_ASSETS: bindings.r2({ name: "sagebrush-linux-dev" }),
        LINUX_ASSET_HMAC: bindings.secret(),
      },
    };
  },
});
