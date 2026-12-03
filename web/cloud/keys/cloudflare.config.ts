// The keys Worker: the signer origin (browser-first fleet security d3 §1), where fleet keys, passkeys and the
// recovery code are typed and used, on a domain of its own, so it shares no cookie, storage, origin or JavaScript
// with the site. `--mode dev` is keys-dev.sagebrush.space; production is keys.sagebrush.space. Each from its own
// entry: src/dev.ts and src/prod.ts.
//
// Its bindings are its own origin and SITE, a service binding to the site Worker's SignerGate entrypoint
// (signer-session-gate-d1.md §1): it answers GET /healthz itself and forwards the signer routes (allow.ts) there, where
// the signer's sessions, sign-in and signed fleet writes live; everything else is 404. A service binding can't be
// reached from the internet, and this is the only configuration in the repository that binds SignerGate
// (web/cloud/keys/test-signer-gate-census.mjs). The site must be deployed first, with SignerGate: until it is, the binding has
// nothing to reach. It has no static assets, and it must never get the site's: the site's pages and scripts would then
// be same-origin with the signer.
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
        // (the site's SignerGate, each mode its own site Worker; the site's SIGNER_ORIGIN is this Worker's KEYS_ORIGIN)
        SITE: bindings.worker({ worker: dev ? "sagebrush-site-dev" : "sagebrush-site", exportName: "SignerGate" }),
      },
    };
  },
});
