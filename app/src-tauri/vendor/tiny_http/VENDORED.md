# tiny_http 0.12.0, with six changes

The page server of the desktop app (`src/lib.rs`, `serve_page`). `app/src-tauri/Cargo.toml` uses this copy in place of crates.io's (`[patch.crates-io]`).

- From: https://crates.io/crates/tiny_http/0.12.0, crate SHA-256 `389915df6413a2e74fb181895f933386023c71110878cd0825588928e64cdc82`. License: MIT OR Apache-2.0 (`LICENSE-MIT`, `LICENSE-APACHE`).
- Kept: `src/`, the licenses, and the crate's `Cargo.toml.orig` as `Cargo.toml`. Left out: its examples, benchmarks, tests, README and changelog.
- Changed (1): one condition in `src/util/task_pool.rs`, `TaskPool::spawn`. A new connection gets a thread of its own unless there are more idle threads than connections already queued for one. Upstream asks only whether there is any idle thread, and a thread that was just notified still counts as idle until it wakes. So two connections opened at the same moment could both go to one thread. The second was then never read while the first stayed open, as a web view keeps it: a second window stayed blank.
- Changed (2): the accept loop in `src/lib.rs`. A failed `accept` is still passed on (`Server::recv` returns the error), but the loop goes on after 50 ms. Upstream ends it, so the server takes no connection after that, without a word. On Windows `accept` can fail because of one visitor: its connection was reset while it waited.
- Changed (3): `src/util/refined_tcp_stream.rs`. A new connection that can't be duplicated is such an error too. Upstream panics, and a panic ends the whole app (`panic = "abort"` in its release build).
- Changed (4): `src/client.rs`. A request whose visitor's address couldn't be read has no address. Upstream panics.
- Changed (5): `Server::answering` in `src/lib.rs`, new. It answers each request on its connection's own thread, and reads that connection's next request after that. With upstream's `recv` one thread answers all connections, so one that isn't read holds up the rest.
- Changed (6): `TaskPool::add_thread` in `src/util/task_pool.rs`. When no thread can be started for a connection, that connection is closed. Upstream panics.

The pool's other uses of its two counts were read for the same race and are left as they are. The idle count changes only while the queue's lock is held. A thread whose wait timed out looks at the queue again under that lock before it ends. The count of all threads only decides whether an idle thread ends after 5 s.

The tests are in the app's `src/lib.rs`: `connections_opened_together_are_all_answered` (1) and `a_failed_connection_is_not_the_servers_last` (2) and `a_window_that_stops_reading_holds_up_no_other_and_one_response_at_a_time_is_ready_for_it` (5). (3), (4) and (6) have none there: those errors can't be brought about in the app's own tests. When a tiny_http release has them all, remove this folder and the `[patch.crates-io]` entry.
