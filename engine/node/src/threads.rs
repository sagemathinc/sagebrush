//! Whether the engine's pool really works on more than one thread, for `sagebrush --engines`.

use napi::{Env, Result};
use napi_derive::napi;
use std::sync::atomic::{AtomicU32, Ordering::SeqCst};
use std::time::{Duration, Instant};

/// How long a piece waits for the other to begin: a pool of one thread never begins it.
const WAIT: Duration = Duration::from_secs(5);

/// `[threads, worked]`: the pool's size, and how many different threads took two pieces of work, each of which waits
/// until the other has begun (so no clock and no other work on the machine decides it).
#[napi(js_name = "threadsWorked")]
pub fn threads_worked(env: Env) -> Result<Vec<u32>> {
    crate::engine::guarded(&env, || {
        let threads = sagebrush_par::current_num_threads();
        let begun = AtomicU32::new(0);
        let end = Instant::now() + WAIT;
        let ids = sagebrush_par::map_range(2, |_| {
            begun.fetch_add(1, SeqCst);
            while begun.load(SeqCst) < 2 && Instant::now() < end {
                std::thread::yield_now();
            }
            std::thread::current().id()
        });
        let worked = if ids[0] == ids[1] { 1 } else { 2 };
        vec![threads as u32, worked]
    })
}
