# sb-store

An S3 subset in front of object storage, for rustic-format repositories: hosts' volumes through `sb-cloud`, and CoCalc's VM homes. It's the write gateway: clients sign requests with SigV4 using credentials the store mints, and the store enforces each repository's write rules (`policy.ts`) before anything reaches the bucket.

It is separate from `/api/cloud/v1` (`web/cloud/sync/`), which serves the browser's Cloud drive. Both are DEV only for now.

| File | What |
|---|---|
| `handler.ts` | the routes: volumes, minting, usage, and the S3 endpoint (`/s3/<bucket>/<key>`, path-style) |
| `auth.ts` | tokens, owner keys, SigV4 verification (Web Crypto only) |
| `policy.ts` | what each mode may write and delete, by key |
| `ledger.ts` | each volume's ledger: admission (stored plus outstanding bytes), epochs, and exact accounting by reservation, commit and reconcile |
| `ledger-do.ts` | the ledger as a Durable Object (`VolumeLedger`), with an alarm that reconciles |
| `ledger-disk.ts` | the ledger under Bun: one SQLite database in the data directory |
| `jurisdiction.ts` | each bucket's jurisdiction, and each volume's, recorded once |
| `usage.ts` | the day records' shape, the reads counted in memory, and rate limits |
| `log.ts` | what a log line may say about an error: paths, keys, tokens, long ids and quoted, bucket or volume names are taken out by pattern |
| `backend*.ts` | the object store: R2 (`backend-r2.ts`) or a directory (`backend-disk.ts`) |
| `worker.ts`, `worker-config.ts` | the Cloudflare Worker entry (R2, the ledger's Durable Objects), and its configuration check |
| `serve.ts` | the Bun entry (a directory on disk): self-hosting and development |

## Volumes, budgets and guards

- **The ledger** (`ledger.ts`) admits every write against what the volume stores plus what's on its way, and keeps the count exact.
- **Four quantities are kept apart:**
  - P, the physical bytes stored;
  - Q, the logical size the volume is authorized for;
  - B, the funded physical ceiling;
  - L, the current snapshot's logical size as the admin measured it.

  The admin sets Q, B and L (`POST /v1/budget`). With Q and no B, the ceiling is four saves of Q plus an allowance.
- **Every bucket's jurisdiction is stated** on the Worker (`BUCKET_JURISDICTIONS`: `eu`, `us`, `fedramp` or `none`), and a bucket that isn't listed isn't served. The volume's ledger lives in that jurisdiction.
  - A volume's place (its bucket's name and jurisdiction) is recorded in its own bucket, `_sb/places/<volume>.json`, when the volume is made, or at the first mint or admin request for a volume from before the records or one the hub names itself. If the table later disagrees, every request for the volume is refused: the same ledger name in another jurisdiction is another, empty ledger, which would accept revoked tokens.
  - A volume whose ledger was used, or claimed in another jurisdiction, and whose bucket holds no record of it isn't given a new one. It's refused, the ledger's alarm leaves the bucket alone, and the admin is told in which jurisdiction the ledger is and whether it was used.
  - The way out of a refusal is to put the table and the binding back as they were. If that can't be done, write the record by hand: `{"volume", "bucket", "jurisdiction"}` in `_sb/places/<volume>.json`, in the volume's bucket. All three must be there and right, or the record is damaged. It must name the jurisdiction of the ledger that was used, if one was: another gives the volume a new ledger, which accepts its revoked tokens. The ledger is told at the volume's next request.
  - **Never change a bucket's jurisdiction, name or R2 bucket once it holds a volume.** For another jurisdiction, add a bucket with a new name. Moving a volume there isn't supported.
  - One Worker can serve buckets in different jurisdictions: a volume's objects, usage and place are in its own bucket, and its counts in its own ledger. If `META_BUCKET` moves the records of the volumes made here, it must be in the default bucket's jurisdiction.
  - A version from before the table keeps every ledger unrestricted. Deploy this one to all traffic at once, and don't roll back past it once a volume is in a jurisdiction.
  - Cloudflare may log Durable Object ids outside a jurisdiction. They're derived from the bucket's and the volume's names, which they don't show.
  - The Bun entry has no jurisdictions.
- **Prune** deletes no repository object younger than 48 hours, by the store's clock. A prune token lives at most an hour.
- **While a delete is on its way**, no write on its key is admitted (503 `SlowDown`: retry), so a delete can only take the object it looked at. A delete whose answer is lost holds its key for ten minutes at most.
- **A `bases/<client>.json` record** belongs to the host that first wrote it. A token without a host can't write one, new or old.
- **A record created before the ledger existed** (counted by the inventory) has no host, so the first token with a host to write it claims it. Where several writers share a volume, whichever writes such a record first owns it from then on.
- **A write that doesn't grow the volume is always admitted, and so is prune's own writing** (its lease, new index files) within a shared 64 MiB allowance above the larger of the ceiling and starting usage. Outstanding and committed writes share this space. Prune may also create 1000 objects above the object limit. Its lease is always admitted, so prune can always start deleting. One that has used up its allowance (interrupted runs) writes no new index until old ones are deleted, or the admin raises the ceiling. `forgotten.json` counts as prune's own writing.
- **Disk upgrades** keep the existing names on case-sensitive filesystems. On a case-insensitive filesystem the first startup escapes uppercase letters in existing object paths. Back up the directory before upgrading. A conflicting destination or a segment too long after escaping stops startup without replacing that object.
- **Usage by day** is kept by the ledger, which counts a write or a delete in the same step that changes the stored total. `GET /v1/usage` answers from it. A copy goes to `_sb/usage/<bucket>/<volume>/` in the volume's bucket at most once a minute; it holds the ledger's whole numbers, so it can be late but not wrong.
  - Reads, heads and lists are counted in memory and handed to the ledger every few seconds. If the process or Worker isolate stops first, those requests are missing from the counts. Bytes never are.
  - Requests on one key that cross are noted (the last 32). Once a look at the store says which came last, each is charged with what it replaced, in its own role and day. No request is counted twice. The order of three or more is known only for the last, so the bytes removed can then be split wrongly between roles, or between the days on either side of midnight. Their sum is right.
  - A write whose answer never reached the ledger may go uncounted as a request, if another write on its key was open or it stored the same bytes again. Its bytes are counted, perhaps under no role.
  - The ledger keeps a short row for every key ever written, deleted or not (so a late look or answer is recognized). It grows with the number of writes, never with the bytes.
  - A day tells 64 roles apart; the rest are added up as `other`.
  - A day record written before the ledger kept usage is added to that day once, if it's in the volume's own bucket. Earlier versions wrote the records of every bucket's volumes to the default bucket or `META_BUCKET`: copy those over first. `total.json` is the ledger's total, so run the inventory for a volume older than its ledger.
- **A new epoch** (`POST /v1/epoch`) refuses every older token's reads, writes and deletes.
- **Objects stored before the ledger existed** are counted by an inventory: `POST /v1/inventory` (admin), one page of 1000 keys per call, once per volume when the ledger is new (and for `lock/vols/` with `legacy: true`). Run again, it counts nothing twice.
- **Held volumes.** `POST /v1/held` (admin) holds a volume whose copy may be the only one: `held.ts`. What says so is `_sb/held/<volume>` in the volume's bucket. While it's there no token that writes, prunes or cleans up is minted, and older ones do nothing. Don't delete these objects by hand: without its object a volume isn't held.
- **Which count it is.** The budget's answer has `line`, a name the ledger gave its count when it began, and `n`, which rises with every change of the total, beside `unsettled`: the writes, deletes and checks whose outcome isn't known yet. `POST /v1/compare` (admin) takes a listing of the volume made while `line` and `n` stayed the same, in parts of at most 1000 keys, and marks what differs from the records to be looked at. The total then follows from what the ledger finds itself; no call sets it. Marked keys may be settled before the last part comes: then `n` has changed, the part is refused with 409, and the listing starts anew.

## Tests

| Test | CI | What |
|---|---|---|
| `test/test-store-unit.mjs` | web-sync.13 (Bun) | the handler on the disk backend with a fake clock, through an independent SigV4 signer (`test/store-sign.mjs`) |
| `test/test-store-legacy.mjs` | web-sync.13 (Bun) | the legacy `lock/vols/` prefix, and cleanup |
| `test/test-store-ledger.mjs` | web-sync.13 (Bun + Miniflare) | the ledger as a Durable Object through the Worker: concurrent admission, a restart, epochs, reconcile, racing deletes and CAS writers |
| `test/test-store-ledger-core.mjs` | web-sync.13 (Bun) | the ledger's core, the races on one key, exact lengths and the upload deadline, budgets, records bound to their writer, and the SQLite form |
| `test/test-store-held.mjs` | web-sync.13 (Bun) | a volume that is held: nothing of it is written or deleted, by any access; each step sent again, cut off, or unreadable |
| `test/test-store-worker.mjs` | web-sync.13 (Bun + Miniflare) | the Worker entry in workerd with R2 simulated |
| `test/test-store-sbcloud-e2e.mjs` | by hand for now (`SBCLOUD_BIN=…`) | the real `sb-cloud` binary against the store (disk, or Miniflare with `SB_STORE_MINIFLARE=<miniflare dir>`) |

## Deploying to DEV

Not done by this directory's PRs. A deploy needs an explicit GO in a turn with the Cloudflare connector, on the DEV account only (its label is recorded privately). There is no PROD deployment, and only synthetic data.

1. Create the R2 bucket, and put its name in `wrangler.jsonc`'s binding (left as a placeholder here).
   For a bucket made in a jurisdiction, give the binding the same `jurisdiction`, and state it in `BUCKET_JURISDICTIONS`. The Worker can't check that the two agree.
2. Set the secrets by name: `STORE_KEY` (base64url of 32 random bytes); `ADMIN_KEY` only if a hub mints.
3. Deploy with `wrangler deploy -c web/cloud/store/wrangler.jsonc`, then add the route (its own hostname, not the site's).
4. Check: `GET /v1/health` answers `{ok: true}`; then the sb-cloud end-to-end test against the deployed URL, with synthetic data.
5. On an upgrade from a version that recorded no places, mint a token once for each existing volume (its admin or its owner): until then its earlier tokens are refused. One mint of a hub-named volume also shows that the account may use every jurisdiction the store looks in.
6. For a bucket that already holds volumes, run the inventory for each volume before writes go through the store.
