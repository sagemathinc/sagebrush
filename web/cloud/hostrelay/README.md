# The hosted relay for Sagebrush hosts

The relay that `sagebrush host` dials by default, on Cloudflare, close to the person: the same protocol as the
self-hosted relay program (`host/src/relay/`, `bun host/src/relay/main.ts`), which any site can run itself.

- `relay.ts`: the `HostRelay` Durable Object. One per host id: the host's control socket and the pipes to it.
  WebSocket hibernation: every socket's state is in its attachment, a pipe's messages held before the host accepts are
  in the object's storage, and every deadline is an alarm. So an idle host costs nothing between pipes, and an
  eviction loses nothing.
- `server.ts`: the routes, on the site's own origin. The relay URL a host uses is the site's origin plus `/relay`,
  for example `wss://dev.sagebrush.space/relay`, so a browser on the site needs no other origin in its CSP:
  - `/relay/v1/{host,accept,connect}`: the sockets. The site doesn't route a bare `/v1/*`, so the relay's address is
    always its **base URL**, origin and path (`host/src/relay/address.ts`): the host's pairing link names it whole
    (`relay=wss://dev.sagebrush.space/relay`), and the host and the page both join `/v1/...` onto it.
    `test-hostrelay-site.mjs` pairs through the site Worker's own routing with exactly the link's relay field;
  - `/api/relay/v1/tokens`: a person's relay tokens, made signed in on the site, and revoked there.
- `tokens.ts`: token lookups, and who may use the relay.
- Migration `0023_relay_tokens.sql`: tokens (stored as SHA-256 only) and metering per account and day.

**Admission:**
- **A host:** a relay token.
- **A browser on the site:** its session (same origin, signed in).
- **A terminal or app client:** a relay token.
- **A pipe** only to a host registered by the client's own account; any other gets 4403, and the host isn't told.
- **Allowed accounts:** `HOST_RELAY_ACCOUNTS`, either `*` or a comma-separated list.
- **Revoking a token** (or removing its account from the list) ends the host registration it admitted, and every open
  pipe to that host: at once for the registration that used the token last, and at the next pipe asked for, for any
  other.  A revoke also ends every pipe admitted under the token, whether or not the registration that admitted it is
  still connected or was replaced since.  **A client's own token** (a terminal's or an app's) works the same way: its
  revoke ends every pipe it opened, though the host registered with another token. `/api/relay/v1/tokens/revoke` asks
  every host registered with any of the account's tokens, and a client reaches only those. A client's token itself is
  never listed as a host's.  A revoke while such a client connects is seen by the last look at the token, just before
  the pipe opens.

**Limits:**
- **The self-hosted relay's** (`host/src/defaults.ts`), per host.
- **Sockets counted by kind,** only while not closed:
  - a client's socket not yet admitted has its own small cap (`connectsPending`, then 429);
  - a host's control socket is never refused: past `hostsPending`, the oldest unregistered one is closed instead;
  - an accept socket opens only for a pipe the object is waiting on.

  So unauthenticated sockets can't keep a host off the relay.
- **Held messages:** a pipe may hold `heldFrames` messages as well as `heldBytes` before its host accepts, and they're
  always deleted with the pipe.
- **Per IP:** rate limits on socket opens and on registrations.
- **Hosts per token:** 16 (`MAX_TOKEN_HOSTS`), then 4429 with the reason.  A host among the first 16 listed is always let back in; one listed after them (a token from before the limit can have more) waits, as a new one does, for one of those to be gone.
  When the list is full, the hosts on it are asked, and those with nothing connected leave it.

**Not bounded on Cloudflare: a reader that stopped reading.** (On a self-hosted site it is: the portable server's socket
says how much waits, and past `bufferedBytes` the pipe ends with 4413.) A Worker's WebSocket has no `bufferedAmount`, so the relay can't see
how much waits to be sent to a socket whose peer stopped reading: what's sent to it isn't bounded by the relay (the
peer is admitted, so it's the host's own account). Durable Objects may share an isolate and its memory, so that isn't
only that host's object's concern. A per-pipe cap needs acknowledgements in the
protocol, and the relay forwards opaque Noise messages, so it has none. Measuring this on Cloudflare, and a flow-control
message in the channel if needed, are open items.

## Known gap: the page sends no relay token

The Agents page never sends a relay token: `hostLinkAuth.token` in `web/agents/page/hosts.ts` is declared, and the
client sends `{"t":"connect","token"}` when it's set, but nothing sets it. So a browser is admitted only by its session,
which `server.ts` accepts only when the socket's `Origin` is the relay's own origin. That's enough for a page on the
same site as the relay (`dev.sagebrush.space`, its page and its relay). A page on another origin can't use a hosted
relay: a page of a self-hosted Sagebrush site, or one served locally, that uses *this* relay gets 4403 ("not admitted: sign in") even with the relay's
origin in its `SAGEBRUSH_RELAY_ORIGINS`. Closing it needs the page to get a client token for the relay's account (made
on the relay's site, `POST /api/relay/v1/tokens`) and keep it, which is a sign-in design of its own.

**A self-hosted site that serves its own relay doesn't have this gap:** the page and the relay are one origin there, so
the session is enough ("On a self-hosted site", below).

TODO (issue to be filed: "Agents page: a relay token for a hosted relay on another origin"): not implemented here.

## On a self-hosted site

The portable server (`web/cloud/portable`) runs these same files on its own objects, at the same paths. It's off unless
the admin turns it on (`sagebrush-server relay on`; its RUNBOOK.md, section 14). What differs:
- **`HOST_RELAY_SELF`** (`tokens.ts`), an object of the server's process that no Worker configuration can bind, decides
  who may use the relay, and ends what a sign-out, an account-wide change (a password reset, a disabled account) or
  `relay off` has to end.
- **A pipe a session opened knows which session** (the hash of its token, sent to the object only there). The session is
  looked at again just before the pipe opens, and by the object's alarm when it's due to end: gone, the pipe ends with
  4403. On the hosted relay a session is checked once, at the connect.
- **Sockets not admitted yet** are capped for the whole server (`RELAY_WAITING`, `RELAY_WAITING_PER`), since they share
  its memory, and a message over 2 MiB + 64 KiB is cut off at its first bytes.
- **The page is told:** `GET /api/share/me` has `relay: "self"` there, and only there. Then the Agents page allows exactly
  its own origin plus `/relay` (`web/workspace/hostlink/pair-url.ts`, `ownRelay` and `siteServesRelay`). The answer
  can't name an address, and isn't kept.
- **The object is in memory:** a restart ends every socket, and hosts register again.
- `web/cloud/portable/test/relay-suite.ts` runs this directory's `test-hostrelay.mjs`, unchanged, on that server's
  objects; `relay.ts` beside it tests what differs.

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
5. **The Agents page:** nothing to set. The page allows the relay on its own origin on the hosts named by the build's
   `SAGEBRUSH_RELAY_SELF_HOSTS` (`web/csp-policy.mts`), which is `dev.sagebrush.space` unless set. It's a list of hosts,
   checked against the page's location when it runs, because one build serves DEV and is then promoted to production
   unchanged: production's page doesn't use `wss://sagebrush.space/relay` until its host is added there. The CSP needs
   nothing either: the page's own origin as `wss:` is `'self'` in `connect-src`. (`SAGEBRUSH_RELAY_ORIGINS` is for
   relays on other origins, which a build names exactly; their links then need a relay token, below.)
6. **Smoke test:**
   - make a token on the site (`POST /api/relay/v1/tokens`);
   - start a host with the relay URL `wss://dev.sagebrush.space/relay` and the token in `SB_RELAY_TOKEN`;
   - pair from the page;
   - check a call, and the `relay_usage` row.
   - Confirm on real Cloudflare what Miniflare couldn't: that a socket which never sends anything is closed at its
     register deadline, not later.
