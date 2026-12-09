# Vendored dashu (base and integer)

Sagebrush's big integers are [dashu](https://github.com/cmpute/dashu)'s `dashu-base` and `dashu-int`, kept here as our own copy. They are licensed MIT OR Apache-2.0 ([LICENSE-MIT](LICENSE-MIT), [LICENSE-APACHE](LICENSE-APACHE), both from the source commit). The engine's crates (`arith`, `bigint`, `mp`) depend on them by path.

This copy is ours to change. Integer arithmetic is at the core of the engine and has to be very fast, so we optimize it here, add the operations and hooks the engine needs, and diverge from upstream wherever that helps. Syncing with upstream is not a goal. Upstream is watched once a month, and useful changes are ported by hand (below).

## Source

- **Copied from:** [`sagemathinc/dashu`](https://github.com/sagemathinc/dashu), branch `sagebrush-0.6.2`, commit `f88f30c1d530c325499aa3f7de3de8b122c5209f`. The directories `base/` and `integer/` are copied byte for byte, along with the repository's two license files and its `rustfmt.toml`. The fork keeps the history.
- **Last reviewed upstream commit:** [`cmpute/dashu`](https://github.com/cmpute/dashu) `aadb058d86dfb570a9acfb7c9bb4e3189d93b345` (the 0.6.2 release, 2026-10-02), the upstream base of the copied branch.
- **Check the copy against its source:** git tree hashes are equal exactly when the contents are.

  ```sh
  git -C <dashu clone> rev-parse f88f30c1:integer f88f30c1:base
  git rev-parse HEAD:engine/dashu/integer HEAD:engine/dashu/base
  ```

  For a file-by-file comparison, use `git diff --no-index <dashu clone>/integer engine/dashu/integer`.

## Layout and the build

- `engine/dashu/base` (`dashu-base`) and `engine/dashu/integer` (`dashu-int`). The directory is named `integer` so that the copied `Cargo.toml`'s `path = "../base"` resolves unchanged.
- These crates are path dependencies of the engine's crates. They are excluded from the engine workspace (`exclude = ["dashu"]` in `engine/Cargo.toml`), so the workspace's `cargo test`, `cargo clippy` and `cargo fmt` don't run them. Their dev-dependencies, benches and examples stay out of `engine/Cargo.lock` and the default builds.
- dashu's own tests, clippy and rustfmt run in CI's `engine-dashu` job, only when something under `engine/dashu/` changes. The engine's suites run as for any `engine/` change.

## The safe-Rust boundary

`dashu-int` contains unsafe code (103 lines in 15 files at the source commit; `dashu-base` has none). For now it sits outside the engine's safe-Rust boundary, exactly as the git dependency it replaced did. `scripts/unsafe-inventory.mjs` records this as its one `vendored` premise (`test/unsafe-allow-inventory.json`), pinned by a sha256 over every tracked file in this directory. Any edit here, this file included, therefore fails the unsafe-inventory check until the same change:
- updates `premises.vendored["engine/dashu"].sha256` (the check prints the new value);
- lists, in the PR description, every line containing `unsafe` that it adds or changes, for SEC review.

Phase 2, tracked in issue #6466, makes `dashu-int` a workspace member with each unsafe item inventoried. It has to land before the x86-64 ADX assembly kernels or any other new unsafe kernel comes in.

## Sagebrush-specific changes

Changes on top of upstream, newest last. Each entry names its commit or PR:
- Schoolbook multiplication tuned for 32-bit wasm words (fork commit `34dc3451`).
- Fused multiply-add in place: `add_mul_assign`, `sub_mul_assign` (fork PR 3).
- Extended gcd: the coefficient's high words are kept in a small-quotient step, a correctness fix (fork PR 4).

### How engine crates reach limb-level kernels

The engine will need operations that work on limbs directly, without building intermediate `IBig`s. An example is reducing one integer modulo several primes with a remainder tree. They belong in a `dashu-int` module for Sagebrush's use: plain functions over word slices (`&[Word]`, `&mut [Word]`), with the same names and contracts on 64-bit and wasm32 words. The public dashu API is unaffected. The engine crates convert at their edges with `UBig::as_words` / `UBig::from_words` (and the signed versions). Each such operation is listed above when it lands, with its tests and its benchmark against GMP.

## Monthly upstream watch

Once a month, an agent reviews what changed upstream and ports the useful changes by hand. This is a watch, not a merge.

1. List the upstream commits since the last reviewed one that touch `base/` or `integer/`:

   ```sh
   git clone https://github.com/cmpute/dashu && cd dashu
   git log --reverse --format='%H %an %s' <last reviewed>..origin/master -- base integer
   ```

2. Judge each commit for Sagebrush: a bug fix (port it, with a regression test), a speedup (port it only if our benchmark confirms it on our code), an API addition (port it if the engine can use it), or not relevant to us (skip it).
3. Port each useful change by hand into this copy, one commit per upstream change. Give the upstream commit hash and its author in the commit message, for example `Ported from cmpute/dashu <hash> by <author>.` Upstream is MIT/Apache, so porting is allowed. Keep its tests, and run `engine-dashu` and the engine's bigint suite.
4. Advance **Last reviewed upstream commit** above to the newest commit reviewed, whether or not anything was ported. List the ported commits in the PR description, and also the skipped ones, each with a one-line reason.
5. Update the directory's sha256 pin in the same PR, and list any unsafe lines the PR adds or changes (see the safe-Rust boundary above).
