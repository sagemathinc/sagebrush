//! The engine's one parallel wrapper (no-cliffs C r8 section 2, r9 section 4;
//! C-2c scope r2 section 1).  Every parallel entry point of the engine crates
//! goes through this module (`scripts/check-par.mjs` fails CI on any other).
//!
//! - Every closure it runs, including each one spawned in a scope, runs under
//!   the context of the thread that spawned it: the ledger chain (so a
//!   reservation is its caller's) and the exclusive flag.  The context is
//!   installed for that closure only and the worker's previous one comes back
//!   afterwards, on success, error, panic or Stop alike.  Only identity is
//!   carried: never an asking call or an operation (their thread-bound guards
//!   stay on the owner thread).
//! - The spawning thread's session goes along in the same way
//!   (`sagebrush_interrupt::Session`), so that a Stop of one session ends the
//!   work its call has handed out, and no other session's.
//! - In exclusive mode (`sagebrush_ledger::is_exclusive`) every entry runs
//!   sequentially on its calling thread, in order.
//! - Before handing work out, each entry refreshes a stale total where the
//!   host lets this thread ask its source (`refresh_if_owner`); on a worker
//!   that does nothing.
//! - Without the `parallel` feature (WebAssembly) the rayon-style entries are
//!   sequential; `thread_scope` uses the standard library's threads.

use sagebrush_interrupt::{Interrupted, Session, SessionGuard};
use sagebrush_ledger::{refresh_if_owner, Context, ContextGuard};
use std::panic::{catch_unwind, panic_any, resume_unwind, AssertUnwindSafe};
use std::sync::atomic::{AtomicBool, Ordering::Relaxed};
use std::sync::Arc;

#[cfg(feature = "parallel")]
use rayon::prelude::*;

/// What a closure takes along from the thread that spawns it.
struct Handoff {
    ctx: Context,
    session: Session,
}

impl Handoff {
    /// Both, on this thread, until the guards drop.
    fn enter(&self) -> (SessionGuard, ContextGuard) {
        (self.session.enter(), self.ctx.enter())
    }
}

/// The context to hand out, after a refresh on the owner (if this is it), and
/// the session.
///
/// The entries that run many small items install the session once for each run
/// of items a worker takes (rayon's `_init` forms), not once per item: taking
/// it along counts a reference that all the workers share.
fn handoff() -> Handoff {
    refresh_if_owner();
    Handoff { ctx: Context::current(), session: Session::current() }
}

/// f(i) for i in 0..n, in order.
pub fn map_range<T: Send, F: Fn(usize) -> T + Sync + Send>(n: usize, f: F) -> Vec<T> {
    let h = handoff();
    #[cfg(feature = "parallel")]
    if !h.ctx.exclusive {
        return (0..n)
            .into_par_iter()
            .map_init(|| h.session.enter(), |_, i| {
                let _g = h.ctx.enter();
                f(i)
            })
            .collect();
    }
    let _ = h;
    (0..n).map(f).collect()
}

/// f(x) for x in xs, in order.
pub fn map_slice<A: Sync, T: Send, F: Fn(&A) -> T + Sync + Send>(xs: &[A], f: F) -> Vec<T> {
    let h = handoff();
    #[cfg(feature = "parallel")]
    if !h.ctx.exclusive {
        return xs
            .par_iter()
            .map_init(|| h.session.enter(), |_, x| {
                let _g = h.ctx.enter();
                f(x)
            })
            .collect();
    }
    let _ = h;
    xs.iter().map(f).collect()
}

/// f(index, element) for every element.
pub fn for_each_mut<A: Send, F: Fn(usize, &mut A) + Sync + Send>(xs: &mut [A], f: F) {
    let h = handoff();
    #[cfg(feature = "parallel")]
    if !h.ctx.exclusive {
        xs.par_iter_mut().enumerate().for_each_init(|| h.session.enter(), |_, (i, x)| {
            let _g = h.ctx.enter();
            f(i, x)
        });
        return;
    }
    let _ = h;
    xs.iter_mut().enumerate().for_each(|(i, x)| f(i, x));
}

/// f(chunk index, chunk) over consecutive chunks of `size` elements.
pub fn for_each_chunk_mut<A: Send, F: Fn(usize, &mut [A]) + Sync + Send>(xs: &mut [A], size: usize, f: F) {
    let h = handoff();
    #[cfg(feature = "parallel")]
    if !h.ctx.exclusive {
        xs.par_chunks_mut(size).enumerate().for_each_init(|| h.session.enter(), |_, (i, x)| {
            let _g = h.ctx.enter();
            f(i, x)
        });
        return;
    }
    let _ = h;
    xs.chunks_mut(size).enumerate().for_each(|(i, x)| f(i, x));
}

/// (a(), b()), possibly in parallel.
pub fn join<A, B, RA, RB>(a: A, b: B) -> (RA, RB)
where
    A: FnOnce() -> RA + Send,
    B: FnOnce() -> RB + Send,
    RA: Send,
    RB: Send,
{
    let h = handoff();
    #[cfg(feature = "parallel")]
    if !h.ctx.exclusive {
        let h = &h;
        return rayon::join(
            move || {
                let _g = h.enter();
                a()
            },
            move || {
                let _g = h.enter();
                b()
            },
        );
    }
    let _ = h;
    (a(), b())
}

/// (Scope's lifetimes: the borrow of rayon's scope, 'a, and its 'scope)
type Lifetimes<'a, 'scope> = std::marker::PhantomData<(&'a (), fn(&'scope ()))>;

/// A rayon-style scope whose only spawn capability is the wrapped one
/// ([`Scope::spawn`]): there is no way to reach an unwrapped spawn from it.
/// It holds no context of its own: each spawn takes the context of the
/// thread that spawns, at that moment.
pub struct Scope<'a, 'scope> {
    #[cfg(feature = "parallel")]
    inner: Option<&'a rayon::Scope<'scope>>,
    _lt: Lifetimes<'a, 'scope>,
}

impl<'scope> Scope<'_, 'scope> {
    /// Run f, possibly on another thread, under the context of the thread
    /// spawning it (captured now, after a refresh on the owner); the scope
    /// waits for it.  Now, on this thread, if that context is exclusive (even
    /// in a scope made in parallel mode) or without the `parallel` feature.
    pub fn spawn<F>(&self, f: F)
    where
        F: for<'b> FnOnce(&Scope<'b, 'scope>) + Send + 'scope,
    {
        let h = handoff();
        #[cfg(feature = "parallel")]
        if let (Some(s), false) = (self.inner, h.ctx.exclusive) {
            s.spawn(move |s2| {
                let _g = h.enter();
                f(&Scope { inner: Some(s2), _lt: std::marker::PhantomData })
            });
            return;
        }
        let _g = h.enter();
        f(&Scope {
            #[cfg(feature = "parallel")]
            inner: self.inner,
            _lt: std::marker::PhantomData,
        })
    }
}

/// A scope: op runs under this thread's context (on whichever thread runs
/// it), and every closure spawned in it has finished when this returns.
pub fn scope<'scope, OP, R>(op: OP) -> R
where
    OP: for<'a> FnOnce(&Scope<'a, 'scope>) -> R + Send,
    R: Send,
{
    let h = handoff();
    #[cfg(feature = "parallel")]
    if !h.ctx.exclusive {
        return rayon::scope(move |s| {
            let _g = h.enter();
            op(&Scope { inner: Some(s), _lt: std::marker::PhantomData })
        });
    }
    let _ = h;
    op(&Scope {
        #[cfg(feature = "parallel")]
        inner: None,
        _lt: std::marker::PhantomData,
    })
}

/// The standard library's scoped threads, wrapped: [`ThreadScope::spawn`] is
/// the only spawn capability, and each spawned closure runs under the
/// context of the thread spawning it, captured at the spawn.  When that
/// context is exclusive a spawn runs its closure now, on this thread (a
/// panic then propagates at once, as in sequential code).
///
/// A Stop seen in a spawned thread is a Stop of the whole scope: it comes out
/// of [`Handle::join`] and of [`thread_scope`] as [`Interrupted`] itself.  (The
/// standard library's scope puts its own panic, "a scoped thread panicked", in
/// place of a thread's, and a Stop would look like an error in the engine.)
/// Any other panic is treated as the standard library does.
#[derive(Clone)]
pub struct ThreadScope<'scope, 'env: 'scope> {
    inner: Option<&'scope std::thread::Scope<'scope, 'env>>,
    /// a spawned thread has ended at a Stop
    stopped: Arc<AtomicBool>,
}

/// A spawned closure's result.
pub enum Handle<'scope, T> {
    Thread(std::thread::ScopedJoinHandle<'scope, Result<T, Interrupted>>),
    Done(T),
}

impl<T> Handle<'_, T> {
    /// Its result (Err: the thread panicked), as `ScopedJoinHandle::join`;
    /// if the thread ended at a Stop, this thread stops here too.
    pub fn join(self) -> std::thread::Result<T> {
        match self {
            Handle::Thread(h) => h.join().map(|r| r.unwrap_or_else(|stop| panic_any(stop))),
            Handle::Done(t) => Ok(t),
        }
    }
}

impl<'scope> ThreadScope<'scope, '_> {
    pub fn spawn<F, T>(&self, f: F) -> Handle<'scope, T>
    where
        F: FnOnce() -> T + Send + 'scope,
        T: Send + 'scope,
    {
        let h = handoff();
        match (self.inner, h.ctx.exclusive) {
            (Some(s), false) => {
                let stopped = self.stopped.clone();
                Handle::Thread(s.spawn(move || {
                    let _g = h.enter();
                    // (the closure and what it borrows are given up at a Stop, as when the panic goes on)
                    catch_unwind(AssertUnwindSafe(f)).map_err(|p| match p.downcast::<Interrupted>() {
                        Ok(stop) => {
                            stopped.store(true, Relaxed);
                            *stop
                        }
                        Err(p) => resume_unwind(p),
                    })
                }))
            }
            _ => {
                let _g = h.enter();
                Handle::Done(f())
            }
        }
    }
}

/// `std::thread::scope`, wrapped (see [`ThreadScope`]); f runs here.  When a
/// spawned thread has ended at a Stop, so does this, once all have ended.
pub fn thread_scope<'env, F, T>(f: F) -> T
where
    F: for<'scope> FnOnce(ThreadScope<'scope, 'env>) -> T,
{
    if handoff().ctx.exclusive {
        return f(ThreadScope { inner: None, stopped: Arc::default() });
    }
    let stopped = Arc::<AtomicBool>::default();
    let r = std::thread::scope(|s| f(ThreadScope { inner: Some(s), stopped: stopped.clone() }));
    // (the scope has joined the threads: what they stored is seen)
    if stopped.load(Relaxed) {
        panic_any(Interrupted)
    }
    r
}

/// f on a pool of `threads` threads (0: rayon's default), under this thread's
/// context; on this thread in exclusive mode or without the `parallel`
/// feature.
pub fn install<T: Send>(threads: usize, f: impl FnOnce() -> T + Send) -> T {
    let h = handoff();
    #[cfg(feature = "parallel")]
    if !h.ctx.exclusive {
        return rayon::ThreadPoolBuilder::new().num_threads(threads).build().unwrap().install(move || {
            let _g = h.enter();
            f()
        });
    }
    let _ = (h, threads);
    f()
}

/// The sequential forms, for a crate whose own `parallel` feature is off: its
/// `par` shim routes here so that it stays sequential however this crate's
/// features are unified in a build (`engine/web` opts out of parallelism with
/// `default-features = false`).  Plain iteration on the calling thread, which
/// already holds the caller's context.
pub mod seq {
    pub fn map_range<T: Send, F: Fn(usize) -> T + Sync + Send>(n: usize, f: F) -> Vec<T> {
        (0..n).map(f).collect()
    }

    pub fn map_slice<A: Sync, T: Send, F: Fn(&A) -> T + Sync + Send>(xs: &[A], f: F) -> Vec<T> {
        xs.iter().map(f).collect()
    }

    pub fn for_each_mut<A: Send, F: Fn(usize, &mut A) + Sync + Send>(xs: &mut [A], f: F) {
        xs.iter_mut().enumerate().for_each(|(i, x)| f(i, x));
    }

    pub fn for_each_chunk_mut<A: Send, F: Fn(usize, &mut [A]) + Sync + Send>(xs: &mut [A], size: usize, f: F) {
        xs.chunks_mut(size).enumerate().for_each(|(i, x)| f(i, x));
    }
}

/// The number of threads parallel entries use here: the current pool's (in
/// [`install`], its size), or 1 without the `parallel` feature.
pub fn current_num_threads() -> usize {
    #[cfg(feature = "parallel")]
    return rayon::current_num_threads();
    #[cfg(not(feature = "parallel"))]
    return 1;
}

#[cfg(test)]
mod tests;
