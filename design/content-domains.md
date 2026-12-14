# Content-host configuration

William chose a fresh Sagebrush-only production `.com` / staging `.dev` content pair (November 7, 2026): `sagebrushusercontent.com` and `sagebrushusercontent.dev`, which he owns. There is no Public Suffix List listing, now or later (William, December 6, 2026: it isn't accepted for a new site), so the hosts on a root are one site. Only William changes DNS or deploys.

Besides the files, run and render role hosts, the root carries the option 3 project pages, `p-<k>.<root>` (`<k>` = 26 lower-case base32 characters, reserved): one origin per cocalc.ai project, served by `web/cocalc-entry-worker`. They run people's notebooks, set no cookies, serve no state-changing endpoint, and check `postMessage` origins exactly. So the agent guest (`agentOrigin`) is never on a content root (SEC G-O1, permanent), and `checkContentDomains` refuses it there.

`web/content-domains.mts` is the configuration source. Pending roots and role origins are empty. The files Worker’s routes and the DEV API’s `FILES_ORIGIN` binding continue using the existing compatibility origins. Production sharing stays disabled. No hosted runner or renderer is enabled.

When William supplies names, set the corresponding root and exact `https://files.<root>` origin in a reviewed configuration change. The files Worker derives its hostname list from the same value that supplies the site’s `FILES_ORIGIN`. Its legacy hostname remains alongside the new one for old raw links. No path, query, signature, bucket, database or key changes here. Raw links and exported URLs require an explicit retention decision before removing compatibility hosting.

Dynamic consumers already use the binding: collection responses in `web/share/server.ts` expose `files_origin`; shared viewers read that response; signed sync reads in `web/sync/server.ts` use `FILES_ORIGIN` for the no-store 303. Their authentication, signatures, paths and environment data stay unchanged. Local test origins remain injectable.

`runOrigin` and `renderOrigin` are reserved configuration, both empty. They do not supply runner frame URLs or output-shell URLs. Existing `web/output-shell/sites.mts` URLs remain empty, and its denial list includes legacy and pending content roots. The hosts on a root are one site (there is no PSL listing), so a later activation review must establish exact-host CSP/ancestors, cookie-free hosting and the existing real-host isolation gates for run and render as same-site neighbours of the project pages; until then, keep the packaged variants.

The migration inventory originally found 17 references in 13 files before the output renderer landed. Those references now name this configuration or the `FILES_ORIGIN` binding. The two legacy root literals are centralized here to preserve current routes and existing output-shell rejections. Historical notes are not rewritten. Tests pin the legacy-host rejections against literal compatibility roots so the checks cannot become vacuous.
