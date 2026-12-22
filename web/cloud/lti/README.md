# web/cloud/lti: the LTI 1.3 tool

Hosted-service code: it lives in this repository under `web/cloud/`, MS-RSL (`web/cloud/LICENSE.md`), and no MIT code imports it (`scripts/check-no-server-imports.mjs`).

**What it is:** launch, registration and sessions;
handles, recovery and erasure; deep linking;
grade passback (AGS) with the course and gradebook; and a harness, `vmtest/`,
that runs it against real Moodle and Canvas with synthetic data.

**Imports:** outside this directory, only `web/sync-protocol/doc-protocol.ts` (and the code it imports); its tests also use `web/miniflare-dispatch.mjs`, `web/board/doc.ts` (test-marks) and web/site's Miniflare.
- **Nothing deploys it yet:** there's no Wrangler config and no route.
- **Without its bindings,** every `/lti/*` route answers 404.
- **Admin operations:** issuing registration codes, listing, approving and revoking registrations, policy edits, manual registrations, erasure, the mapping hold and release, lost-handle decisions, assignments, bundle uploads and the content gate's operator calls are methods of the named entrypoint `LtiAdmin` (`worker.ts`). Sagebrush's own admin page, `/admin/lti` (`web/cloud/site/src/admin/lti.ts`), is the only caller: it reaches `LtiAdmin` over a service binding after its own gate. Nothing on the internet reaches it. There are no `/lti/admin/*` routes (every such path answers 404) and no `LTI_KEY`: the binding is the authority, so there is no signing. Each call still carries its `request_id`, which the tool keeps for a day, so a second use answers 409 `replay`. The tool also still writes its own audit rows and checks owner consistency. `reported-handles` (cocalc.ai's handle records, for recovery) is gone. Lost handles that are already recorded are still decided one at a time with `lostHandle`.
- **Entitlement:** the gate is unchanged. Production stores nothing before entitlement, and only vm-test honors the synthetic stub (`LTI_SYNTHETIC_ENTITLEMENT`).
- **Erasure calls no one:** a person's erasure erases their course memberships, writes the sealed journal row and reads it back, then writes the receipt and deletes the handles; it no longer calls cocalc.ai's purge-person or waits for its acknowledgement. A job an older version left in the `external` state goes back through `courses` and completes the same way (the unused `ext_*` columns stay).

**Tests:** `node web/cloud/lti/test-lti.mjs`, run from the repository's root after `cd web/site && npm ci`. It uses Miniflare from web/site's
node_modules, with real Durable Objects (SQLite) and D1, against a synthetic platform. Synthetic data only. The other suites (test-content.mjs, grading/test-*.mjs) run the same way; CI runs them all in web-sync.8 and web-sync.9.
