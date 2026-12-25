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
- **Allowed accounts:** the ids in `HOST_RELAY_ACCOUNTS` (in the config) and `HOST_RELAY_ACCOUNTS_PRIVATE` (a secret),
  comma-separated; or every signed-in account, with
  `HOST_RELAY_ADMIT` "all" (bound on neither site).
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
- **Per IP** (an IPv6 address counts by its /64): rate limits on socket opens and on registrations, and a share of the
  sockets not yet admitted.
- **Storage:** a socket nobody admitted leaves nothing stored but its deadline (the alarm), since anybody can name any host id. Once no socket is left, an alarm
  deletes what the object stored.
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
same site as the relay (`dev.sagebrush.space` or `sagebrush.space`, its page and its relay). A page on another origin can't use a hosted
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

## On the two sites: DEV and production

Bound in `web/cloud/site/cloudflare.config.ts` on both, each site with its own:

| | DEV | production |
|---|---|---|
| `HOST_RELAY` (the objects) | `sagebrush-site-dev` | `sagebrush-site` |
| `HOST_RELAY_PREAUTH`, sockets a minute from one address | 120, namespace 4110 | 120, namespace 4210 |
| `HOST_RELAY_REG`, registrations a minute from one address | 30, namespace 4111 | 30, namespace 4211 |
| `HOST_RELAY_ACCOUNTS`, who may use it | the end-to-end check's account and the owner's | nobody |
| `HOST_RELAY_ACCOUNTS_PRIVATE`, who else may use it | not bound | a secret, set by hand |
| `SHARE_DB` (tokens and metering, migration 0023) | `sagebrush-share-dev` | `sagebrush-share` |

- Rate-limit namespaces are account-wide, so each of the four has a number nothing else uses.
- The class `HostRelay` is exported by both entries (`site/src/dev.ts`, `prod.ts`) with SQLite storage. It's a new
  class, so the first deploy with it makes it on that site.
- No new routes: `/relay/*` and `/api/relay/v1/*` are the site Worker's own paths.
- `web/cloud/site/test-host-relay-accounts.mjs` checks all of this, and runs the relay with each site's list.

**The Agents page** allows the relay on its own origin, on the hosts named by the build's `SAGEBRUSH_RELAY_SELF_HOSTS`
(`web/csp-policy.mts`): `dev.sagebrush.space` and `sagebrush.space` unless set. It's a list of hosts, checked against the
page's location when it runs, because one build serves DEV and is then promoted to production unchanged. So DEV's page
never uses production's relay, nor the other way round. The CSP needs nothing: the page's own origin as `wss:` is `'self'`
in `connect-src`. (`SAGEBRUSH_RELAY_ORIGINS` is for relays on other origins, which a build names exactly; their links then
need a relay token, "Known gap" above.)

**Production's `HOST_RELAY_ACCOUNTS_PRIVATE` is a secret of the Worker** `sagebrush-site`: account ids, comma-separated, set by
hand before the first deploy that has it (a deploy is refused while it's unset) and changed the same way, with no release
of the site: setting it makes a new version of the Worker with the same code, live at once (in Cloudflare's dashboard, once
"Deploy" is pressed too). Each entry is compared whole, spaces around it aside: one that isn't an account's id, or two ids
joined by anything but a comma, admits nobody, and the other entries count as they are.
It's a secret so that who is on it isn't public, not because an id opens anything. A person finds their own id by
opening `https://sagebrush.space/api/share/me` in the browser they're signed in with: it's `account_id`. (It's made at
their first sign-in there; DEV's ids are others.)

**The order, on each site: the migration, then the deploy.** `0023_relay_tokens.sql` only adds three tables, which no
older code reads, so it can go first by any amount of time (`web/cloud/deploy/d1-migrate.mjs`). Were the deploy first, the
relay would refuse and nothing else would change: tokens answer 503 "the relay isn't ready on this site yet", no host or
client is admitted (4408, "try again"), and an account's deletion skips the missing tables. Applying the migration then is enough: no
second deploy.

**Turning it off:** set the list to `""` (on DEV `HOST_RELAY_ACCOUNTS`, and deploy; on production the secret): nobody makes a token or connects, and a host's
registration ends at the next pipe asked for. Don't count on rolling back to a version from before the class existed: a
Worker's versions can't go back past the change that made a Durable Object class.

**Letting more people in:** on production, add their ids to the secret. On DEV the list is a line of the config, with
`dev-output.expected.json`, its fixture and the tests that pin it. For everyone, `HOST_RELAY_ADMIT: bindings.text("all")`,
a reviewed change; before it, settle the open item above ("Not bounded on Cloudflare").

### After a deploy: the smoke test

`smoke.mjs` checks the relay on the live site: a token, a host that registers with it, a pairing from the page, a call, the
token's revoke, and that a socket which never says anything is closed at its deadline (10 s) and not later, which Miniflare
can't show for Cloudflare. It cleans up after itself, and prints the query for the metering (`relay_usage`), to run in the
site's database.

On DEV, signed in as the end-to-end check's account, with a headless Chrome as the person's browser:

    DEV_AUTH_TOKEN=... CHROME=google-chrome bun web/cloud/hostrelay/smoke.mjs

On production, where there is no test sign-in (and on DEV without its token), with a person whose account is on the list:

1. Signed in on `https://sagebrush.space`, they make a relay token (`POST /api/relay/v1/tokens` with `{"label": "smoke
   test"}`, from the site's own page).
2. They run it with that token in the environment, open the pairing link it prints in the same browser, and press Pair:

       SMOKE_SITE=https://sagebrush.space SB_RELAY_TOKEN=... bun web/cloud/hostrelay/smoke.mjs --link

3. They revoke the token (`POST /api/relay/v1/tokens/revoke` with its `id`).
