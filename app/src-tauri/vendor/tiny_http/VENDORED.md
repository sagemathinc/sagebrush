# tiny_http 0.12.0, with one change

The page server of the desktop app (`src/lib.rs`, `serve_page`). `app/src-tauri/Cargo.toml` uses this copy in place of crates.io's (`[patch.crates-io]`).

- From: https://crates.io/crates/tiny_http/0.12.0, crate SHA-256 `389915df6413a2e74fb181895f933386023c71110878cd0825588928e64cdc82`. License: MIT OR Apache-2.0 (`LICENSE-MIT`, `LICENSE-APACHE`).
- Kept: `src/`, the licenses, and the crate's `Cargo.toml.orig` as `Cargo.toml`. Left out: its examples, benchmarks, tests, README and changelog.
- Changed: one condition in `src/util/task_pool.rs`, `TaskPool::spawn`. A new connection gets a thread of its own unless there are more idle threads than connections already queued for one. Upstream asks only whether there is any idle thread, and a thread that was just notified still counts as idle until it wakes. So two connections opened at the same moment could both go to one thread. The second was then never read while the first stayed open, as a web view keeps it: a second window stayed blank.

The pool's other uses of its two counts were read for the same race and are left as they are. The idle count changes only while the queue's lock is held. A thread whose wait timed out looks at the queue again under that lock before it ends. The count of all threads only decides whether an idle thread ends after 5 s.

The test is in `src/lib.rs`: `connections_opened_together_are_all_answered`. When a tiny_http release has a fix, remove this folder and the `[patch.crates-io]` entry.
