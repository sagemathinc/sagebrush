# Sagebrush host demo page (DEMO branch `host-demo`, not for merge)

The page side of `sagebrush-host demo` (sagemathinc/sagebrush-agent, branch `host-skeleton`). Type the code the host prints; this browser makes its own Ed25519 key (WebCrypto, non-extractable), the host's local demo authority enrolls it, and a terminal opens on the host over the real browser channel (Noise IK, `openHostTerminal` from #6735, merged into this branch).

Serve it at exactly `http://127.0.0.1:8770` (the host admits that origin by default):

    python3 -m http.server 8770 --bind 127.0.0.1 -d web/host-demo

`dist/main.js` is prebuilt and committed on this branch. To rebuild it (needs this repo's dev dependencies: `npm ci`):

    bun web/host-demo/build.ts
