// https://sagebrush.space: the browser demo (web/index.html + the pyjs
// worker bundle), served as static assets by a Worker.  Build the files
// with `bun web/build.ts`, which also copies them to web/cloud/site/public/.
//
// `--mode dev` deploys the same site to https://dev.sagebrush.space with
// the share API on (web/share/server.ts): the dev R2 bucket and D1 database,
// shared files served by web/cloud/files on the configured files host, and sign-in
// with WorkOS (staging) into Sagebrush-owned accounts.  The
// production site has the share API too (sign-in with WorkOS (production) into
// Sagebrush-owned accounts, and sharing): its own R2 bucket
// and D1 database, both named sagebrush-share, and files served on the
// configured files host.  Its secrets are set on the Worker or come from the
// deploy's secrets file, never from this repository.
//
// Both sites have sync (web/cloud/sync, web/cloud/design/sync-server.md): its two object
// classes (SQLite storage), their bindings and limits, for the accounts in
// SYNC_ACCOUNTS (a secret: comma-separated account ids), or with production's
// SYNC_ADMIT "all" every signed-in account with a plan (the kill switch: unset
// SYNC_ADMIT and empty SYNC_ACCOUNTS), each from its own entry: src/dev.ts
// and src/prod.ts.  The dev site alone also lets DEV's synthetic accounts
// sync (SYNC_TEST_ACCOUNTS, a reviewed text binding below) and has the
// databaseSize probe; production binds neither, nor any dev or test binding
// (test-no-test-accounts-in-prod.mjs, test-no-probe-in-prod.mjs).
//
// Both sites have connected computers (web/cloud/remote): the relay's and the
// account's object classes (SQLite storage), the per-IP limit and the challenge
// key (DEV's derived from its SESSION_KEY, production's a secret of its own), each
// site with its own objects and limit namespace, for the accounts its
// allow-list names only (unset or empty, nobody: the kill switch).
//
// Both sites have the hosted relay for Sagebrush hosts (web/cloud/hostrelay, its README): its object class (SQLite
// storage) and its two per-IP limits, each site with its own objects and limit namespaces, for the accounts in
// HOST_RELAY_ACCOUNTS only (empty, nobody: the kill switch).  It keeps its tokens in SHARE_DB (migration 0023).
import { filesOrigin } from "../../content-domains.mts";
import { bindings, defineConfig, exports, triggers } from "cf/config";
import * as entrypoint from "./src/prod.ts" with { type: "cf-worker" };
import * as devEntrypoint from "./src/dev.ts" with { type: "cf-worker" };

// The fleet (core's web/cloud/fleet: agent hosts' leases, chain, grants and the person's fleet routes, /api/fleet/v1/*),
// mounted in this Worker (src/index.ts), on the site's own host and session. Its D1 per mode is created in the first
// deploy (wrangler d1 create, the owner's Cloudflare turn) and its id written here; until then the id is empty, the
// fleet has no bindings, and every /api/fleet/v1 route stays a 404, as before. LEASE_KEY_SEED and LEASE_KEY_ID are set
// together by the lease-seed command, in that same turn, never in a repository or the deploy's
// secrets file. The id isn't secret (the command prints it, and the chain pins it), but it's made with the seed, a
// fresh core id each time, so it's set where the seed is, both in one `wrangler secret bulk`. Until the seed is set, the
// lease and pairing routes answer 503; the lease route also needs the id (pairing doesn't use it).
// The two are declared only once they're set (LEASE_KEY_SET, flipped in the commit that follows the lease-seed
// command): a deploy refuses a declared secret that has no value (auto-dev run 46485380320), so declaring them
// earlier would stop every deploy of that mode.
const FLEET_DB_ID: { dev: string; prod: string } = { dev: "d98bf41f-98d0-471c-889e-d00e6bd41adf", prod: "" };
const LEASE_KEY_SET: { dev: boolean; prod: boolean } = { dev: true, prod: false };
const fleetBindings = (dev: boolean) => {
  const id = dev ? FLEET_DB_ID.dev : FLEET_DB_ID.prod;
  if (!id) return {};
  return {
    FLEET_DB: bindings.d1({ name: dev ? "sagebrush-fleet-dev" : "sagebrush-fleet", id }),
    FLEET_AUD: bindings.text(dev ? "https://dev.sagebrush.space" : "https://sagebrush.space"),
    ...((dev ? LEASE_KEY_SET.dev : LEASE_KEY_SET.prod) ? { LEASE_KEY_ID: bindings.secret(), LEASE_KEY_SEED: bindings.secret() } : {}),
  };
};

export default defineConfig({
  worker: ({ mode }) => {
    const dev = mode === "dev";
    return {
      name: dev ? "sagebrush-site-dev" : "sagebrush-site",
      compatibilityDate: "2026-10-01",
      // (both entries are the shared one, ./src/index.ts, with sync on: ./src/prod.ts, and ./src/dev.ts with DEV's probe)
      entrypoint: dev ? devEntrypoint : entrypoint,
      assets: { htmlHandling: "auto-trailing-slash", notFoundHandling: "404-page" },
      domains: [dev ? "dev.sagebrush.space" : "sagebrush.space"],
      env: {
        ASSETS: bindings.assets(),
        // engines by their content, kept forever (web/engines.ts, scripts/publish-engine.mjs)
        ENGINES: bindings.r2({ name: "sagebrush-releases" }),
        // (the fleet's, on both modes once its D1 exists: above)
        ...fleetBindings(dev),
        // (the signer origin, the keys Worker's (web/cloud/keys): its SignerGate entrypoint (web/cloud/keys/signer-gate.ts,
        // exported by src/index.ts) serves it, building every redirect, return location and Origin check from this, never
        // from a request's host)
        SIGNER_ORIGIN: bindings.text(dev ? "https://keys-dev.sagebrush.space" : "https://keys.sagebrush.space"),
        ...(dev
          ? {
              SHARE_DB: bindings.d1({ name: "sagebrush-share-dev", id: "94675861-6f72-4cbc-a419-b28647eb9e9e" }),
              SHARE_BUCKET: bindings.r2({ name: "sagebrush-share-dev" }),
              FILES_ORIGIN: bindings.text(filesOrigin("dev")),
              // (the site's own origin, for link previews' canonical URLs: share-ux-plan r2 §6.3)
              SITE_ORIGIN: bindings.text("https://dev.sagebrush.space"),
              SHARE_DEV: bindings.text("1"),
              // (sign-in with WorkOS AuthKit, staging, into Sagebrush-owned accounts; no purge key or plan key, so the
              // signed purge and plan calls are off here.  The WorkOS client id, issuer and API key and the refresh-token
              // keys are secrets set on the Worker by hand from the owner's files, never in the deploy's secrets file or
              // this repository: cf deploy inherits them)
              AUTH_PROVIDER: bindings.text("workos"),
              AUTH_ENV: bindings.text("dev"),
              AUTH_ORIGIN: bindings.text("https://dev.sagebrush.space"),
              WORKOS_CLIENT_ID: bindings.secret(),
              WORKOS_ISSUER: bindings.secret(),
              WORKOS_API_KEY: bindings.secret(),
              REFRESH_KEYS: bindings.secret(),
              SESSION_KEY: bindings.secret(),
              DEV_AUTH_TOKEN: bindings.secret(),
              // ("Sign out everywhere…" in the account's menu: offered on DEV only (it also needs SHARE_DEV "1" and WorkOS))
              SIGN_OUT_EVERYWHERE: bindings.text("1"),
              // sync (web/cloud/design/sync-server.md §2, §3, §9, §11)
              SYNC_ACCOUNT: bindings.durableObject({ worker: "sagebrush-site-dev", exportName: "SyncAccount" }),
              SYNC_DOC: bindings.durableObject({ worker: "sagebrush-site-dev", exportName: "SyncDoc" }),
              // (the databaseSize probe's own namespace, DEV only: web/cloud/sync/dev-probe.ts, plan-sync-dev-dbsize-probe r3)
              SYNC_DOC_PROBE: bindings.durableObject({ worker: "sagebrush-site-dev", exportName: "SyncDocProbe" }),
              // cloud volumes (plans/cloud-drive-interfaces.md; web/cloud/sync/cloud-route.ts and volume.ts): the
              // volumes' bucket (a lifecycle rule on up/ expires abandoned pushes after 2 days), their Durable Object, the
              // route's flag, and A2's R2 parent token (bucket-scoped, Object Read & Write, sagebrush-cloud-dev only; its
              // values set on the Worker by hand, never in the deploy's secrets file or this repository) for presigned
              // staging PUTs and the per-call read, copy and delete credentials
              CLOUD_BUCKET: bindings.r2({ name: "sagebrush-cloud-dev" }),
              SYNC_VOLUME: bindings.durableObject({ worker: "sagebrush-site-dev", exportName: "SyncVolume" }),
              CLOUD_VOLUMES: bindings.text("1"),
              // (the files stored for a closed account are deleted with it, for good: here only. Nothing else is by this)
              CLOUD_DELETES: bindings.text("1"),
              R2_ACCOUNT_ID: bindings.secret(),
              R2_PARENT_ACCESS_KEY_ID: bindings.secret(),
              R2_PARENT_SECRET_ACCESS_KEY: bindings.secret(),
              // sync is end-to-end encrypted for every account here, with no other form of it (web/sync/env.ts e2eOn); and a
              // person's command-line devices sign in with their own key and join with a one-time code (sync/cli-on.ts).
              // Per IP: what they ask before anything is known of them, a joining one's waiting included, 300 a minute
              // (a code itself is good for 120); and those of it that fail, 10 a minute
              // (never on production for the notebook page's own sync, which My files replaces there: a notebook's or a board's
              //  edit that a device emptying its Trash hadn't read goes with it. Were that sync wanted after all, this first)
              SYNC_E2E: bindings.text("1"),
              // (the notebook page's own sync, after an account's plan stops including it: the data stays, read-only, and no
              // clock deletes it ("1" would: ../../sync/env.ts lapsedDeletes).  Off until William says otherwise)
              SYNC_LAPSED_DELETES: bindings.text("0"),
              CLOUD_CLI: bindings.text("1"),
              CLOUD_CLI_JOIN: bindings.text("1"),
              CLOUD_DEVICE_IP: bindings.rateLimit({ namespace: "4112", simple: { limit: 300, period: 60 } }),
              CLOUD_DEVICE_FAIL: bindings.rateLimit({ namespace: "4113", simple: { limit: 10, period: 60 } }),
              CF_VERSION_METADATA: bindings.versionMetadata(),
              // (§2: every sync request's raw ingress per IP, meant to leave room for ordinary classroom traffic behind
              // one address; requests refused before they authenticate, 60 a minute per IP; every authenticated request,
              // per account)
              SYNC_INGRESS_IP: bindings.rateLimit({ namespace: "4108", simple: { limit: 1000000, period: 60 } }),
              SYNC_PREAUTH: bindings.rateLimit({ namespace: "4101", simple: { limit: 60, period: 60 } }),
              SYNC_ACCOUNT_INGRESS: bindings.rateLimit({ namespace: "4109", simple: { limit: 3000, period: 60 } }),
              // (active users: /api/active, per client IP, 10 a minute (active-users plan r2 §1.2 M-rate))
              ACTIVE_LIMIT: bindings.rateLimit({ namespace: "4105", simple: { limit: 10, period: 60 } }),
              // (a device's file URLs are signed here and served by web/cloud/files, under FILES_ORIGIN)
              SYNC_ACCOUNTS: bindings.secret(),
              // (DEV's synthetic accounts that may sync too, reviewed here, never a secret; production has neither list:
              // test-no-test-accounts-in-prod.mjs.  In order: the end-to-end check's; the sync fuzz harness's two scratch
              // accounts, fz-scratch-1 and fz-scratch-2 (plan-fuzz-F3b A4: fixed for the fuzz programme, their data wiped
              // after each campaign, removed from here when it ends); and six whose deletion is tried here, three at a
              // time, each once, as a deleted account can't come back.  Each gets DEV's fixed plan (sync/test-plan.ts))
              SYNC_TEST_ACCOUNTS: bindings.text("5e5e5e5e-00d5-4e5e-8e5e-5e5e5e5e5ed5,623fcb7a-2eab-4172-9f29-f2a7554031dd,3e851d8a-5efe-4dd3-82c5-7f890bc4c2f8,9f8f907d-dcb3-42c2-bee3-540c8eaa0304,c6720ca2-ab5a-4424-addd-735c07ca05d2,53ce7890-725b-465b-b046-9c809f48c5bb,aff4d612-47bc-4a96-912d-635f885b3d8c,8d6684b7-5180-4b3e-bcc4-4caf9fdde7f6,c82d1759-9c8e-4e2a-a145-9546445643b4"),
              SYNC_URL_KEY: bindings.secret(),
              // (nothing reads it any more. DEV's Worker still holds it, set by hand, and the deploy's read-back wants the
              // Worker's secrets to be exactly the declared ones: it goes from here and from the Worker together)
              GRANT_TAG_KEY: bindings.secret(),
              // remotes (web/remote, b4a): the relay and the account's objects, and the per-IP limit before any D1
              // work, 60 a minute.  Production binds its own (below); test-no-probe-in-prod.mjs checks that DEV's
              // test-only parts (the synthetic account) stay here
              REMOTE_RELAY: bindings.durableObject({ worker: "sagebrush-site-dev", exportName: "RemoteRelay" }),
              REMOTE_ACCOUNT: bindings.durableObject({ worker: "sagebrush-site-dev", exportName: "RemoteAccount" }),
              REMOTE_PREAUTH: bindings.rateLimit({ namespace: "4106", simple: { limit: 60, period: 60 } }),
              // (b4b: on.  The challenge key derived from SESSION_KEY (server.ts chalKey(): HKDF-SHA-256 under its own
              // label), no secret of its own, so no deploy workflow change; who may enroll: reviewed here, never a
              // secret, as sync's test accounts are.  REMOTE_ACCOUNTS: the end-to-end check's synthetic account, and
              // the owner's Sagebrush account on DEV (the id DEV's WorkOS sign-in gave it): comma-separated, as
              // the routes read it; they have ended (web/cloud/remote/server.ts), and nothing reads it now)
              REMOTE_CHAL_DERIVE: bindings.text("session-hkdf-v1"),
              REMOTE_ACCOUNTS: bindings.text("5e5e5e5e-00d5-4e5e-8e5e-5e5e5e5e5ed5,789c0bf5-f63c-4b9f-981b-5965921775ad"),
              // the hosted relay for Sagebrush hosts (web/cloud/hostrelay): its objects, one per host; the WebSockets one
              // address may open (120 a minute) and the hosts it may register (30 a minute), each in a namespace of its
              // own; who may use it, reviewed here, never a secret: the remotes' two accounts above (the end-to-end
              // check's, which dev-session.mjs signs in as, and the owner's).  site/test-host-relay-accounts.mjs checks both sites'
              HOST_RELAY: bindings.durableObject({ worker: "sagebrush-site-dev", exportName: "HostRelay" }),
              HOST_RELAY_PREAUTH: bindings.rateLimit({ namespace: "4110", simple: { limit: 120, period: 60 } }),
              HOST_RELAY_REG: bindings.rateLimit({ namespace: "4111", simple: { limit: 30, period: 60 } }),
              HOST_RELAY_ACCOUNTS: bindings.text("5e5e5e5e-00d5-4e5e-8e5e-5e5e5e5e5ed5,789c0bf5-f63c-4b9f-981b-5965921775ad"),
              // (who may see /admin (src/admin/server.ts isAdmin): this deployment's own list of Sagebrush account ids,
              // reviewed here, never a secret; no call to any other service.  The owner's account on DEV, as above.
              // Production has its own list, below)
              ADMIN_ACCOUNTS: bindings.text("789c0bf5-f63c-4b9f-981b-5965921775ad"),
              // the network relay for Linux in a tab (relay-dev.sagebrush.cloud; src/relay-token.ts mints its tokens):
              // RELAY_HMAC, the relay's key, a secret set by hand from the relay's own copy (never in the deploy's
              // secrets file or this repository: cf deploy inherits it, and refuses to deploy while it's unset);
              // RELAY_EMAIL_DOMAIN, who may have a token, reviewed here, never a secret: a signed-in WorkOS session whose
              // verified email is at exactly this domain (no subdomains).
              // Production has a rule and settings of its own, below (web/cloud/site/test-relay-token.mjs)
              RELAY_HMAC: bindings.secret(),
              RELAY_EMAIL_DOMAIN: bindings.text("sagemath.com"),
              // (the Linux Worker alone has the bucket; both know the asset key, set by hand)
              LINUX_ORIGIN: bindings.text("https://linux-dev.sagebrush.space"),
              LINUX_ASSET_HMAC: bindings.secret(),
              LINUX_OLD_CLEANUP: bindings.text("1"),
              // payments (web/cloud/billing/server.ts): Stripe's test mode only.  Off while STRIPE_KEY isn't there, a secret
              // set by hand
              STRIPE_MODE: bindings.text("test"),
            }
          : {
              // (sign-in with WorkOS, sharing, and sync for SYNC_ACCOUNTS only; no dev sign-in, no test accounts, no
              // probe: test-no-test-accounts-in-prod.mjs, test-no-probe-in-prod.mjs)
              SHARE_DB: bindings.d1({ name: "sagebrush-share", id: "45ab1876-8005-4aeb-a6bb-dce86856eb2f" }),
              SHARE_BUCKET: bindings.r2({ name: "sagebrush-share" }),
              FILES_ORIGIN: bindings.text(filesOrigin("prod")),
              SITE_ORIGIN: bindings.text("https://sagebrush.space"),
              // (sign-in with WorkOS AuthKit, production, into Sagebrush-owned accounts, as DEV's; no purge key or plan
              // key, so the signed purge and plan calls are off here.  The WorkOS client id, issuer and API key and the
              // refresh-token keys are secrets set on the Worker by hand from the owner's files, never in the deploy's
              // secrets file or this repository: cf deploy inherits them)
              AUTH_PROVIDER: bindings.text("workos"),
              AUTH_ENV: bindings.text("prod"),
              AUTH_ORIGIN: bindings.text("https://sagebrush.space"),
              WORKOS_CLIENT_ID: bindings.secret(),
              WORKOS_ISSUER: bindings.secret(),
              WORKOS_API_KEY: bindings.secret(),
              REFRESH_KEYS: bindings.secret(),
              SESSION_KEY: bindings.secret(),
              // (active users: /api/active, per client IP, 10 a minute; production's own namespace, 42xx as sync's,
              // files' and support's: namespace ids are account-wide, and 4104 is support's DEV SUPPORT_IP)
              ACTIVE_LIMIT: bindings.rateLimit({ namespace: "4205", simple: { limit: 10, period: 60 } }),
              // sync (web/cloud/design/sync-server.md §2, §3, §9, §11): the dev site's bindings, production's own objects
              SYNC_ACCOUNT: bindings.durableObject({ worker: "sagebrush-site", exportName: "SyncAccount" }),
              SYNC_DOC: bindings.durableObject({ worker: "sagebrush-site", exportName: "SyncDoc" }),
              // (§2: every sync request's raw ingress per IP, meant to leave room for ordinary classroom traffic behind
              // one address; requests refused before they authenticate, 60 a minute per IP; every authenticated request,
              // per account; namespaces of their own, never DEV's)
              SYNC_INGRESS_IP: bindings.rateLimit({ namespace: "4207", simple: { limit: 1000000, period: 60 } }),
              SYNC_PREAUTH: bindings.rateLimit({ namespace: "4201", simple: { limit: 60, period: 60 } }),
              SYNC_ACCOUNT_INGRESS: bindings.rateLimit({ namespace: "4208", simple: { limit: 3000, period: 60 } }),
              // (who may sync: William's account first (Nov 1 GO); set by hand, never in a file here)
              SYNC_ACCOUNTS: bindings.secret(),
              // (signs a device's file URLs, served by the production files Worker with the same key)
              SYNC_URL_KEY: bindings.secret(),
              // (the interim plan, while production has no plan source: DEV's fixed plan for an account in SYNC_ACCOUNTS
              // whose WorkOS identity has a verified address on this list.  Comma-separated addresses, a secret set by
              // hand, never in a file here; unset or empty, nobody has a plan: web/sync/env.ts emailListed)
              SYNC_EMAILS: bindings.secret(),
              // (who may ask to sync: every signed-in account (William, Dec 5 2026, sagebrush#4142).  Only an account with
              // a plan gets sync: one on SYNC_EMAILS or on an active class's list (interim-plan.ts); every other one is
              // told "Sync isn't available yet", as before.  SYNC_ACCOUNTS still admits by id.)
              SYNC_ADMIT: bindings.text("all"),
              // My files (cloud volumes with the key chain; web/cloud/sync/my-files-on.ts): for the accounts in
              // CLOUD_ACCOUNTS only, and nobody while that is unset.  The bucket (its lifecycle rule on up/ as DEV's) and
              // the volumes' objects are production's own.  Four values are set on the Worker by hand, together, and are
              // no part of this file: CLOUD_ACCOUNTS (account ids, comma-separated), and the bucket's token,
              // R2_ACCOUNT_ID, R2_PARENT_ACCESS_KEY_ID and R2_PARENT_SECRET_ACCESS_KEY (sagebrush-cloud alone, Object
              // Read & Write).  They aren't declared here, as a deploy refuses a declared secret that has no value; one
              // set by hand stays on the Worker through deploys.  DEV's switch for the notebook page's own encrypted
              // sync isn't bound here: My files replaces that sync for an account in the list, whose own is closed; one
              // that already has something there keeps that sync, and can't begin My files yet
              CLOUD_BUCKET: bindings.r2({ name: "sagebrush-cloud" }),
              CLOUD_BUCKET_NAME: bindings.text("sagebrush-cloud"),
              SYNC_VOLUME: bindings.durableObject({ worker: "sagebrush-site", exportName: "SyncVolume" }),
              CLOUD_VOLUMES: bindings.text("1"),
              // (the notebook page's own sync, after an account's plan stops including it: the data stays, read-only, and no
              // clock deletes it ("1" would: ../../sync/env.ts lapsedDeletes).  Off until William says otherwise)
              SYNC_LAPSED_DELETES: bindings.text("0"),
              // connected computers (web/cloud/remote): production's own relay and account objects, and the per-IP
              // limit before any D1 work, 60 a minute, in a namespace of its own (42xx, as the rest of production's,
              // never DEV's).  The challenge key is a secret of its own, set by hand and never in the deploy's secrets
              // file (like sync's production secrets), with no derive mode here: server.ts's explicit key wins, and an
              // empty one is inert, never a fallback.  Who may connect: the one account below only, and no tiers, until all
              // of this is tested: the owner's Sagebrush account on production (WorkOS sign-in, above)
              REMOTE_RELAY: bindings.durableObject({ worker: "sagebrush-site", exportName: "RemoteRelay" }),
              REMOTE_ACCOUNT: bindings.durableObject({ worker: "sagebrush-site", exportName: "RemoteAccount" }),
              REMOTE_PREAUTH: bindings.rateLimit({ namespace: "4206", simple: { limit: 60, period: 60 } }),
              REMOTE_CHAL_KEY: bindings.secret(),
              REMOTE_ACCOUNTS: bindings.text("bbaac085-3804-4b8e-afed-8301b200fd1f"),
              // Linux in a tab: its origin, and its network relay (src/relay-token.ts handleRelayAccounts; web/cloud/wisp).
              // Secrets set by hand, never in the deploy's secrets file or this repository; cf deploy refuses while one is
              // unset.  RELAY_HMAC: production's relay's own key, never DEV's.  RELAY_ACCOUNTS: who, by account id,
              // comma-separated ("," is nobody: the off switch).  LINUX_ASSET_HMAC: the same
              // bytes as the Linux Worker's, never DEV's.  RELAY_LIMIT: tokens a minute for one account
              RELAY_URL: bindings.text("wss://relay.sagebrush.space"),
              RELAY_HMAC: bindings.secret(),
              RELAY_ACCOUNTS: bindings.secret(),
              RELAY_LIMIT: bindings.rateLimit({ namespace: "4212", simple: { limit: 10, period: 60 } }),
              LINUX_ORIGIN: bindings.text("https://linux.sagebrush.space"),
              LINUX_ASSET_HMAC: bindings.secret(),
              // (who may see /admin, as DEV's: the owner's account on production, the one above, and nobody else)
              ADMIN_ACCOUNTS: bindings.text("bbaac085-3804-4b8e-afed-8301b200fd1f"),
              // the hosted relay for Sagebrush hosts (web/cloud/hostrelay): production's own objects, and DEV's two per-IP
              // limits in namespaces of their own (42xx, never DEV's).  Who may use it: the accounts in
              // HOST_RELAY_ACCOUNTS_PRIVATE, comma-separated ids, a secret set by hand, never in a file here (empty: nobody);
              // the list in this file names nobody.  Letting everyone in is a reviewed change here (HOST_RELAY_ADMIT "all",
              // bound on neither site), never a value of that secret
              HOST_RELAY: bindings.durableObject({ worker: "sagebrush-site", exportName: "HostRelay" }),
              HOST_RELAY_PREAUTH: bindings.rateLimit({ namespace: "4210", simple: { limit: 120, period: 60 } }),
              HOST_RELAY_REG: bindings.rateLimit({ namespace: "4211", simple: { limit: 30, period: 60 } }),
              HOST_RELAY_ACCOUNTS: bindings.text(""),
              HOST_RELAY_ACCOUNTS_PRIVATE: bindings.secret(),
            }),
      },
      // (sync's two classes, the cloud volumes', the remotes' two and the host relay's on both; the probe's on dev only)
      exports: {
        SyncAccount: exports.durableObject({ storage: "sqlite" }),
        SyncDoc: exports.durableObject({ storage: "sqlite" }),
        ...(dev ? { SyncDocProbe: exports.durableObject({ storage: "sqlite" }) } : {}),
        SyncVolume: exports.durableObject({ storage: "sqlite" }),
        RemoteRelay: exports.durableObject({ storage: "sqlite" }),
        RemoteAccount: exports.durableObject({ storage: "sqlite" }),
        HostRelay: exports.durableObject({ storage: "sqlite" }),
      },
      // (the scheduled job on both: sharing's (purges cut short, the R2 delete outbox, expired sessions) and sync's)
      triggers: [triggers.scheduled({ schedule: "17 3 * * *" })],
    };
  },
});
