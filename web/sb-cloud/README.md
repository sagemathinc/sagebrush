# sb cloud in the browser: prototype (Dec 11, 2026)

**Question (William):** sb cloud volumes are rustic (restic-format) repositories. Can the browser's lazy file system
read them, without downloading a 10 TB volume, and in a format standard tools can read?

**Answer: yes for reads, measured below.** One thing is needed beyond the restic format: a sharded chunk locator, so
that the browser never loads the index.

## What's here

| file | what it is |
|---|---|
| `sbwasm/` | Rust, compiled to `wasm32-unknown-unknown`, 174 KB, no bindgen. It provides restic's blob crypto (AES-256-CTR with a Poly1305-AES MAC: `open`, `seal`) and pure-Rust zstd decoding (`unzstd`). Everything is **synchronous**, as the browser fs needs: Python's `open()` blocks in the worker (`web/shims/fs.ts`). |
| `client.mjs` | The lazy, read-only volume. Every read is a GET (a Range GET for chunks), and every immutable blob is cached by id. It offers `ls`, `stat`, `read(path, offset, length)`, and the locator (`buildLocator`, `locate`). |
| `proxy.mjs` | A stand-in for the Cloudflare Worker that would serve a signed-in user's volume. It signs R2 requests server-side (SigV4), so the credential never reaches the client; listens on 127.0.0.1 only; serves test volumes only; and accepts writes only under `sbx/`. |

The key comes from the CLI's key cache for a DEV test volume. In the product it comes from the e2e keyring (sagebrush#12797): the volume's master key, unwrapped on the device.

## Measured (DEV R2, a 100k-file, 400 MB volume)

**With the restic index** (what every client pays today):

| step | requests | bytes | time |
|---|---:|---:|---:|
| open: HEAD, config, snapshot | 3 | 990 | 0.7 s |
| load the index (2 index files) | 2 | **4.16 MB** | **4.5 s** |
| `ls /` (100 folders) | 2 | 5.7 KB | 0.4 s |
| `ls /d00` (1,000 files) | 1 | 52 KB | 0.3 s |
| read 100 bytes of a 4 KB file | 1 | 4.1 KB | 0.2 s |

The index grows with the volume: about 420 MB and minutes at 10 million chunks, which a browser can't pay.

**With the sharded locator** (256 shards, about 16 KB each; built once from the index):

| step | requests | bytes | time |
|---|---:|---:|---:|
| open | 3 | 990 | 0.3 s |
| `ls /` (no index loaded) | 4 | 37 KB | 0.6 s |
| `ls /d42` | 2 | 67 KB | 0.3 s |
| read 100 bytes of `/d42/f0777` | 2 | 20 KB | 0.4 s |
| read another file in the same folder | 2 | 19 KB | 0.3 s |
| read a file in another folder | 4 | 88 KB | 0.9 s |
| **the whole session** | **17** | **233 KB** | |

Checks:
- Files read whole, and as a 100-byte range, are byte-identical to the originals.
- A wrong key fails the MAC check; it never decrypts to garbage.
- `seal` then `open` round-trips, and a flipped bit fails the MAC (unit test).

## The design this points to

1. **A read is a short chain of small, immutable range reads:**
   - HEAD (the only mutable object);
   - the snapshot;
   - the trees along the path;
   - one locator shard per chunk id;
   - a range read of each chunk under the requested bytes.

   Caching by id never needs invalidation, because blobs are immutable. In a browser that cache is OPFS or IndexedDB.
2. **The locator.** It holds encrypted, zstd-compressed shards keyed by chunk-id prefix, beside the repository at `sbx/loc/<index set>/<prefix>`. A restic tool ignores them, and they can always be rebuilt from the index. Sizing: shards should hold a few hundred entries, so a 2-hex prefix up to about 1M chunks, 3 hex up to 10M, and 4 hex beyond. A read then costs one small shard per chunk. The same structure fixes the CLI's 10 TB index problem: with the index compaction, the CLI would stop loading the full index too. Writers (push, sync, and compaction) would write shards for the chunks they add, by appending a delta shard, and compaction would merge deltas.
3. **Listings must be lazy too.** `mount()` in `web/shims/fs.ts` takes every path up front. For a volume it should mount a directory node that lists its tree on first `readdir`.
4. **Credentials.** A Worker gives the signed-in user range reads, and later writes, scoped to their volume. The browser never holds R2 keys.
5. **Writes (not prototyped yet).** The browser has no local copy, so it never pulls. A write chunks, encrypts and packs new bytes in WASM (rustic's chunker), uploads the pack, edits the trees (as the CLI's `rm` and `restore` already do), writes the index and its locator delta, and moves HEAD by CAS. A conflict uses the fork's three-way tree merge. The browser and the CLI then share one volume.

## Served through the mediated file channel: the integration, with no fs.ts change

Master's `web/shims/fs.ts` already has a **mediated mode** (`mediate()`). The worker asks the page about every
workspace file operation over `web/term-sync.ts`'s channel (SharedArrayBuffers and `Atomics.wait`: synchronous
for the worker, answered asynchronously by the page), with ranged reads (`read {path, fid, pos, max}`). Terminal
commands use it, and so do notebooks inside a cocalc.ai project. So the page answers for a volume's paths, and fs.ts needs no change.

`volume-handler.ts` is the page's side for a volume:
- `volumeHandler(mount, volume)` answers `stat`, `list`, `open` and **ranged** `read` from the volume, with the
  async reader (`client.mjs`, with the locator). Every change is EROFS.
- `routeByMount(mount, volumeHandler, fallback)` sends requests whose paths are under the mount to the volume and
  everything else to today's handler, unchanged. A rename across the boundary is EROFS. In the product, this goes
  where `web/worker.ts` decides `projectFiles` (the coordinator's routing call).

`test-channel.ts` (bun) runs master's `fs.ts` and `term-sync.ts`, **unchanged**, in a real Worker, and
serves `/home/user/cloud` from the 100k-file DEV volume:

| operation in the worker | result |
|---|---|
| `readdirSync('/home/user/cloud')` | 100 entries |
| `readdirSync('.../d42')` | 1,000 entries |
| `statSync('.../d42/f0777')` | size 4096; a folder is a directory |
| open, seek to 1000, read 100 bytes | identical to the original bytes |
| `readFileSync('.../d07/f0001')` | identical |
| a missing path | ENOENT |
| write, mkdir, or a rename into the mount | EROFS |
| a file outside the mount | served by the fallback, unchanged |
| **the volume's traffic for all of it** | **12 requests, 213 KB** |

## Running it (DEV only)

    cargo build --release --target wasm32-unknown-unknown   # in sbwasm/; copy sbwasm.wasm next to client.mjs
    SBCLOUD_CREDS=<DEV credential file> SBCLOUD_BUCKET=<DEV bucket> node proxy.mjs 8787 &
    node client.mjs <test volume>                                   # reads with the restic index
    node locator-demo.mjs <test volume> build <local copy>          # builds the locator, then reads with it only
    bun test-channel.ts <test volume> <local copy>                  # fs.ts in mediated mode, end to end

The volume's key is read from the CLI's key cache for a DEV test volume. In the product it comes from the e2e keyring.

**Status:** a prototype, not wired into the product. The PR follows the keyring server and the volume endpoint (a
Worker serving a signed-in user's volume), with the wiring in the same PR.
