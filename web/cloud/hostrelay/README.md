# The hosted relay for Sagebrush hosts

The relay that `sagebrush host` dials by default, on Cloudflare, close to the person: the same protocol as the
self-hosted relay program (`host/src/relay/`, `bun host/src/relay/main.ts`), which any site can run itself.

- `relay.ts`: the `HostRelay` Durable Object. One per host id: the host's control socket and the pipes to it.
  WebSocket hibernation: every socket's state is in its attachment, a pipe's messages held before the host accepts are
  in the object's storage, and every deadline is an alarm. So an idle host costs nothing between pipes, and an
  eviction loses nothing.
- `server.ts`: the routes, on the site's own origin. The relay URL a host uses is the site's origin plus `/relay`,
  for example `wss://dev.sagebrush.space/relay`, so a browser on the site needs no other origin in its CSP:
  - `/relay/v1/{host,accept,connect}`: the sockets;
  - `/api/relay/v1/tokens`: a person's relay tokens, made signed in on the site, and revoked there.
- `tokens.ts`: token lookups, and who may use the relay.
- Migration `0023_relay_tokens.sql`: tokens (stored as SHA-256 only) and metering per account and day.

**Admission:**
- **A host:** a relay token.
- **A browser on the site:** its session (same origin, signed in).
- **A terminal or app client:** a relay token.
- **Allowed accounts:** `HOST_RELAY_ACCOUNTS`, either `*` or a comma-separated list.
- **Revoking a token** ends the registration that used it last at once. Any other host that used it ends at its next
  pipe.

**Limits:** the self-hosted relay's (`host/src/defaults.ts`), per host, plus per-IP rate limits on socket opens and on
registrations.

**Not measured:** a reader that stopped reading. A Worker's WebSocket has no `bufferedAmount`; the runtime bounds the
object's memory, and the object is per host, so such a client can only stall that host's pipes.

## Deploying to DEV (by the coordinator, in a turn with the Cloudflare connector)

Nothing here is bound until these are added. Until then every route answers 404.

1. **Apply the D1 migration** `0023_relay_tokens.sql` to `sagebrush-share-dev`, the same way as the others
   (`web/cloud/deploy/d1-migrate.mjs`).
2. **In `web/cloud/site/cloudflare.config.ts`, for the dev Worker `sagebrush-site-dev`:**
   - `HOST_RELAY`: `bindings.durableObject({ worker: "sagebrush-site-dev", exportName: "HostRelay" })`, plus the
     export `HostRelay: exports.durableObject({ storage: "sqlite" })`. This is a new class, so a new migration tag in
     the generated config.
   - `HOST_RELAY_ACCOUNTS`: a text binding, for example the team's account ids.
   - `HOST_RELAY_PREAUTH`: a rate-limit binding (a new namespace id), about 120 a minute per IP.
   - `HOST_RELAY_REG`: a rate-limit binding (a new namespace id), about 30 a minute per IP.
   - Update `dev-output.expected.json` and the deploy fixtures to match.
3. **No new secrets.** The relay uses the site's existing ones (`SESSION_KEY` for sessions).
4. **Routes:** none new. `/relay/*` and `/api/relay/v1/*` are the site Worker's own paths on `dev.sagebrush.space`.
5. **The Agents page:** add `wss://dev.sagebrush.space` to `SAGEBRUSH_RELAY_ORIGINS` for the DEV build. It's the
   site's own origin, which the page's CSP allows as `'self'` already.
6. **Smoke test:**
   - make a token on the site (`POST /api/relay/v1/tokens`);
   - start a host with the relay URL `wss://dev.sagebrush.space/relay` and the token in `SB_RELAY_TOKEN`;
   - pair from the page;
   - check a call, and the `relay_usage` row.
   - Confirm on real Cloudflare what Miniflare couldn't: that a socket which never sends anything is closed at its
     register deadline, not later.
