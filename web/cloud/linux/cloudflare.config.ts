// The Linux origin, one Worker per deployment: `--mode dev` is linux-dev.sagebrush.space, `--mode production` (cf's
// default) production's; any other mode is refused. Every name is ./deployments.ts's. Each has its own entry: DEV's
// (src/dev.ts) also has the standalone /linux/ page; production's (src/prod.ts) only the Agents page's frame.
// Only this origin can exchange the site's pass for its asset cookie: LINUX_ASSET_HMAC is the same secret on the site's
// Worker of that deployment, and never another deployment's.
// APP_ORIGIN: the one app origin that may frame /linux/frame and talk to it (its frame-ancestors, and the frame's
// postMessage target). RELAY_ORIGIN: the one relay its pages may connect to; RELAY_BY_QUERY "1": that relay takes the
// token in the address; RELAY_INSTALLS "1": it reaches package servers too. All four reviewed here, never secrets.
import { bindings, defineConfig } from "cf/config";
import { DEPLOYMENTS } from "./deployments.ts";
import * as devEntrypoint from "./src/dev.ts" with { type: "cf-worker" };
import * as entrypoint from "./src/prod.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: ({ mode }) => {
    if (mode !== "dev" && mode !== "production") throw new Error(`the Linux origin has no deployment "${mode}": dev or production`);
    const d = DEPLOYMENTS[mode === "dev" ? "dev" : "prod"];
    return {
      name: d.worker,
      compatibilityDate: "2026-10-01",
      entrypoint: mode === "dev" ? devEntrypoint : entrypoint,
      domains: [new URL(d.linux).hostname],
      workersDev: false,
      previewUrls: false,
      env: {
        LINUX_ASSETS: bindings.r2({ name: d.bucket }),
        LINUX_ASSET_HMAC: bindings.secret(),
        APP_ORIGIN: bindings.text(d.app),
        RELAY_ORIGIN: bindings.text(d.relay),
        ...(d.relayByQuery ? { RELAY_BY_QUERY: bindings.text("1") } : {}),
        ...(d.relayInstalls ? { RELAY_INSTALLS: bindings.text("1") } : {}),
      },
    };
  },
});
