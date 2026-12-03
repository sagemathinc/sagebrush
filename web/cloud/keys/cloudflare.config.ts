// The keys Worker: the signer origin (browser-first fleet security d3 §1), where fleet keys, passkeys and the
// recovery code are typed and used, on a domain of its own, so it shares no cookie, storage, origin or JavaScript
// with the site. `--mode dev` is keys-dev.sagebrush.space; production is keys.sagebrush.space. Each from its own
// entry: src/dev.ts and src/prod.ts.
//
// Its only binding today is its own origin. It answers GET /healthz and nothing else: the signer's sign-in, its
// sessions and the signed fleet writes come in later changes, each reviewed on its own. It has no static assets, and
// it must never get the site's: the site's pages and scripts would then be same-origin with the signer.
// DEV deploys strip `domains` (the deploy's one reviewed transform), so a domain is attached to the Worker by hand,
// once, after its first deploy.
import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/prod.ts" with { type: "cf-worker" };
import * as devEntrypoint from "./src/dev.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: ({ mode }) => {
    const dev = mode === "dev";
    return {
      name: dev ? "sagebrush-keys-dev" : "sagebrush-keys",
      compatibilityDate: "2026-10-01",
      entrypoint: dev ? devEntrypoint : entrypoint,
      domains: [dev ? "keys-dev.sagebrush.space" : "keys.sagebrush.space"],
      // (no workers.dev name and no preview URLs: the signer answers only at its own domain; the 421 check is the
      // second line)
      workersDev: false,
      previewUrls: false,
      env: {
        // (the one origin this Worker answers on; a request for any other host is refused)
        KEYS_ORIGIN: bindings.text(dev ? "https://keys-dev.sagebrush.space" : "https://keys.sagebrush.space"),
      },
    };
  },
});
