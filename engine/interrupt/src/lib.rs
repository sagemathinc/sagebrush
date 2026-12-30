//! Cooperative interruption (Ctrl-C) for the Sagebrush engines.
//!
//! Long-running loops call [`check`].  Once an interrupt has been
//! [`request`]ed, `check` panics with the private payload [`Interrupted`]:
//! the computation unwinds through every frame, running destructors (no
//! leaks, no locks left held), up to the binding, which catches exactly
//! that payload with [`catch`] and reports it as Python's
//! `KeyboardInterrupt`.  Other panics are left alone.  Caches and the
//! caller's state stay valid, so the next call works normally.
//!
//! Who requests it:
//! - native: [`SigintGuard`], held around an engine call made from the main
//!   thread, routes Ctrl-C to [`request`] for the duration of the call
//!   (SIGINT on Unix, the console Ctrl handler on Windows), then restores
//!   the previous handler.  Pressing Ctrl-C three times during one call
//!   falls back to the default action (Unix), for loops that never check;
//! - WebAssembly (with the feature `wasm-host`): `check` asks the host
//!   through the import `sagebrush.interrupted` (the page sets a flag in a
//!   SharedArrayBuffer), every 128 calls at most and about once a
//!   millisecond in slower loops, by the host's clock, or every 1024 calls
//!   from a host without one (the section on the host's flag, below).  WebAssembly cannot unwind: the panic traps, and the
//!   host discards the engine instance (the interpreter's state, outside the
//!   engine, survives).
//!
//! A check is one relaxed atomic load: put them in loops whose iterations
//! take microseconds to milliseconds, not in the innermost arithmetic.
//! Between coarser units of work (a millisecond or more each, such as a
//! block of rows of a dense elimination) use [`check_coarse`], which in wasm
//! asks the host at every call: from a host without a clock, 1024 such
//! units between two questions would leave Stop unanswered for seconds.

use std::sync::atomic::{AtomicBool, AtomicU32, Ordering::Relaxed};

pub mod progress;

static REQUESTED: AtomicBool = AtomicBool::new(false);

/// The panic payload of an interruption.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Interrupted;

impl std::fmt::Display for Interrupted {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("interrupted")
    }
}

/// Ask running computations to stop at their next check.
pub fn request() {
    REQUESTED.store(true, Relaxed);
}

/// Forget a request (at the start and end of an interactive call).
pub fn clear() {
    REQUESTED.store(false, Relaxed);
    PRESSES.store(0, Relaxed);
}

// ---- a Stop of one session's call (a host running several sessions on several threads, each its own)

thread_local! {
    /// The flag of the session whose call this thread is running ([`with_session_stop`]), if any.
    static SESSION_STOP: std::cell::RefCell<Option<std::sync::Arc<AtomicBool>>> = const { std::cell::RefCell::new(None) };
    /// The last session a [`SessionGuard`] took off this thread, kept for the next [`Session::enter`]: a worker that
    /// comes back to the same session, as it does for every small parallel call, then doesn't touch the reference
    /// count that all the workers share.  Never read as this thread's session.
    static LAST_SESSION: std::cell::RefCell<Option<std::sync::Arc<AtomicBool>>> = const { std::cell::RefCell::new(None) };
}

/// Whether this thread's session (if any) has been asked to stop.
#[inline]
fn session_stopped() -> bool {
    SESSION_STOP.try_with(|s| s.try_borrow().map(|f| f.as_ref().is_some_and(|f| f.load(Relaxed))).unwrap_or(false)).unwrap_or(false)
}

/// Run `f` as a call of the session whose Stop flag is `flag`: this thread's checks also stop on that flag
/// (and on the process-wide request, as always).  The flag is cleared on entry (a request made while the
/// session was idle, or after its last call ended, is not this call's) and the previous session restored
/// on every exit, unwinding included.  Another session's flag is never read or cleared here.
pub fn with_session_stop<T>(flag: std::sync::Arc<AtomicBool>, f: impl FnOnce() -> T) -> T {
    struct Restore(Option<std::sync::Arc<AtomicBool>>);
    impl Drop for Restore {
        fn drop(&mut self) {
            let prev = self.0.take();
            let _ = SESSION_STOP.try_with(|s| s.try_borrow_mut().map(|mut s| *s = prev));
        }
    }
    flag.store(false, Relaxed);
    let prev = SESSION_STOP.try_with(|s| s.try_borrow_mut().ok().and_then(|mut s| s.replace(flag))).ok().flatten();
    let _restore = Restore(prev);
    f()
}

/// The session whose call a thread is running, if any, to take along to the threads that do part of its work
/// (engine/par does this for every closure): its Stop then ends their part too.
#[derive(Clone, Default)]
pub struct Session(Option<std::sync::Arc<AtomicBool>>);

impl Session {
    /// This thread's.
    pub fn current() -> Session {
        Session(SESSION_STOP.try_with(|s| s.try_borrow().ok().and_then(|s| s.clone())).ok().flatten())
    }

    fn is(&self, other: &Option<std::sync::Arc<AtomicBool>>) -> bool {
        match (&self.0, other) {
            (None, None) => true,
            (Some(a), Some(b)) => std::sync::Arc::ptr_eq(a, b),
            _ => false,
        }
    }

    /// Make it this thread's until the guard drops; the thread's previous one then comes back, on return and on
    /// unwind alike.  The flag is not cleared: the call is already running, and a request made since it began is
    /// this call's.  Entering the session the thread already has writes nothing.
    pub fn enter(&self) -> SessionGuard {
        let prev = SESSION_STOP
            .try_with(|s| {
                let mut s = s.try_borrow_mut().ok()?;
                if self.is(&s) {
                    return None;
                }
                let kept = LAST_SESSION.try_with(|k| k.try_borrow_mut().ok().and_then(|mut k| if self.is(&k) { k.take() } else { None })).ok().flatten();
                Some(std::mem::replace(&mut *s, kept.or_else(|| self.0.clone())))
            })
            .ok()
            .flatten();
        SessionGuard { prev, _thread: std::marker::PhantomData }
    }
}

/// The guard of [`Session::enter`]: gives the thread its previous session back when dropped, on the thread it
/// was made on (it is neither Send nor Sync).
#[must_use = "the previous session comes back as soon as the guard is dropped"]
pub struct SessionGuard {
    /// None: nothing was changed
    prev: Option<Option<std::sync::Arc<AtomicBool>>>,
    _thread: std::marker::PhantomData<*const ()>,
}

impl Drop for SessionGuard {
    fn drop(&mut self) {
        if let Some(prev) = self.prev.take() {
            let mine = SESSION_STOP.try_with(|s| s.try_borrow_mut().ok().and_then(|mut s| std::mem::replace(&mut *s, prev))).ok().flatten();
            if mine.is_some() {
                let _ = LAST_SESSION.try_with(|k| k.try_borrow_mut().map(|mut k| *k = mine));
            }
        }
    }
}

/// Whether an interrupt has been requested (polling the host in wasm), this thread's session's included.
pub fn requested() -> bool {
    poll_host();
    REQUESTED.load(Relaxed) || session_stopped() || node_host::stopped()
}

/// Whether the caller asked the current call to stop at its next clean stop
/// point (a soft stop, design-agent-api-library r3 §5).  Always false in this
/// build: soft stops come with the stop protocol (estimates plan r3, PR 5a).
#[inline]
pub fn stop_requested() -> bool {
    false
}

#[cfg(debug_assertions)]
thread_local! {
    static NO_POLL: std::cell::Cell<u32> = const { std::cell::Cell::new(0) };
}

/// A scope in which this thread must not poll (debug builds assert it at
/// every check): bookkeeping that runs inside a computation but is not part
/// of it, such as a progress forecast.
pub struct NoPoll {
    _p: (),
}

/// Enters a [`NoPoll`] scope until the guard drops.
pub fn no_poll() -> NoPoll {
    #[cfg(debug_assertions)]
    NO_POLL.with(|d| d.set(d.get() + 1));
    NoPoll { _p: () }
}

impl Drop for NoPoll {
    fn drop(&mut self) {
        #[cfg(debug_assertions)]
        NO_POLL.with(|d| d.set(d.get().saturating_sub(1)));
    }
}

#[inline]
fn assert_may_poll() {
    #[cfg(debug_assertions)]
    debug_assert!(NO_POLL.with(|d| d.get()) == 0, "a poll inside a no-poll scope (progress bookkeeping)");
}

/// Stop here (by unwinding) if an interrupt has been requested.
#[inline]
pub fn check() {
    assert_may_poll();
    poll_host();
    #[cfg(feature = "test-hooks")]
    hooks::count(false);
    if REQUESTED.load(Relaxed) || session_stopped() || node_host::stopped() {
        interrupt()
    }
}

/// As [`check`], at a checkpoint between coarse units of work: in wasm the
/// host is asked at every call (one import call), not only at a tick.
#[inline]
pub fn check_coarse() {
    assert_may_poll();
    poll_host_now();
    #[cfg(feature = "test-hooks")]
    hooks::count(true);
    if REQUESTED.load(Relaxed) || session_stopped() || node_host::stopped() {
        interrupt()
    }
}

/// Names the phase of a computation that the following checks belong to
/// (for the tests' phase-targeted Stop, feature `test-hooks`; otherwise
/// nothing).
#[inline]
pub fn phase(_name: &'static str) {
    #[cfg(feature = "test-hooks")]
    hooks::set_phase(_name);
}

/// The phase `name` until the returned guard drops, then the previous one
/// again (nested computations: a product inside a division).
#[inline]
pub fn enter(_name: &'static str) -> PhaseGuard {
    #[cfg(feature = "test-hooks")]
    {
        let prev = hooks::current();
        hooks::set_phase(_name);
        PhaseGuard { prev }
    }
    #[cfg(not(feature = "test-hooks"))]
    PhaseGuard {}
}

/// See [`enter`].
pub struct PhaseGuard {
    #[cfg(feature = "test-hooks")]
    prev: &'static str,
}

#[cfg(feature = "test-hooks")]
impl Drop for PhaseGuard {
    fn drop(&mut self) {
        hooks::set_phase(self.prev);
    }
}

/// Test hooks (feature `test-hooks`, for tests only): every check is
/// counted, per phase; [`hooks::arm_after`] requests Stop at the k-th check
/// from now, so a test can interrupt a chosen phase of a computation.
#[cfg(feature = "test-hooks")]
pub mod hooks {
    use std::cell::{Cell, RefCell};
    use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering::Relaxed};
    use std::sync::{Mutex, OnceLock};
    use std::time::Instant;

    const MAX_PHASES: usize = 32;
    static NAMES: Mutex<Vec<&'static str>> = Mutex::new(Vec::new());
    static CURRENT: AtomicUsize = AtomicUsize::new(0);
    static COUNTS: [AtomicU64; MAX_PHASES] = [const { AtomicU64::new(0) }; MAX_PHASES];
    static TOTAL: AtomicU64 = AtomicU64::new(0);
    // (the check_coarse calls among them: each asks a WebAssembly host)
    static COARSE: AtomicU64 = AtomicU64::new(0);
    static ARMED: AtomicU64 = AtomicU64::new(0);
    // a Stop armed in a phase: its index (as CURRENT's, 0 none) and the
    // count of that phase's checks at which it is requested
    static ARMED_PHASE: AtomicUsize = AtomicUsize::new(0);
    static ARMED_PHASE_AT: AtomicU64 = AtomicU64::new(0);
    static STOPPED: AtomicUsize = AtomicUsize::new(0);
    static TRACING: AtomicBool = AtomicBool::new(false);
    static TRACE: Mutex<Vec<u8>> = Mutex::new(Vec::new());
    thread_local! {
        static PROBE: Cell<Option<fn() -> u64>> = const { Cell::new(None) };
        static SAMPLES: RefCell<Vec<u64>> = const { RefCell::new(Vec::new()) };
    }
    static LAST_NS: AtomicU64 = AtomicU64::new(0);
    static MAX_GAP_NS: AtomicU64 = AtomicU64::new(0);
    // the WebAssembly host's polls, simulated: every check_coarse, and a
    // check at a tick, with this clock (poll_tick's rule: the period left and
    // the period, the time of the last tick)
    static FINE: AtomicU64 = AtomicU64::new(1);
    static FINE_PERIOD: AtomicU64 = AtomicU64::new(1);
    static FINE_LAST_NS: AtomicU64 = AtomicU64::new(0);
    static LAST_POLL_NS: AtomicU64 = AtomicU64::new(0);
    static MAX_POLL_GAP_NS: AtomicU64 = AtomicU64::new(0);
    // the same polls' gaps in the calling thread's CPU time (on-CPU
    // nanoseconds, Linux's /proc/thread-self/schedstat): what the work
    // between two polls costs, not how long a loaded host kept it waiting
    static LAST_POLL_CPU_NS: AtomicU64 = AtomicU64::new(0);
    static MAX_POLL_GAP_CPU_NS: AtomicU64 = AtomicU64::new(0);

    fn now_ns() -> u64 {
        static START: OnceLock<Instant> = OnceLock::new();
        START.get_or_init(Instant::now).elapsed().as_nanos() as u64
    }

    /// The calling thread's CPU time, in nanoseconds, where the system
    /// reports it (Linux).
    pub fn thread_cpu_ns() -> Option<u64> {
        std::fs::read_to_string("/proc/thread-self/schedstat").ok()?.split_whitespace().next()?.parse().ok()
    }

    pub(crate) fn count(coarse: bool) {
        let cur = CURRENT.load(Relaxed);
        let in_phase = COUNTS[cur].fetch_add(1, Relaxed) + 1;
        if cur != 0 && ARMED_PHASE.load(Relaxed) == cur && in_phase == ARMED_PHASE_AT.load(Relaxed) && !super::REQUESTED.load(Relaxed) {
            ARMED_PHASE.store(0, Relaxed);
            STOPPED.store(cur, Relaxed);
            super::request();
        }
        let t = TOTAL.fetch_add(1, Relaxed) + 1;
        if coarse {
            COARSE.fetch_add(1, Relaxed);
        }
        if TRACING.load(Relaxed) {
            // (the probe samples at coarse checks only: those are the host's polls)
            if let Some(probe) = PROBE.get().filter(|_| coarse) {
                let sample = probe();
                SAMPLES.with_borrow_mut(|v| v.push(sample));
            }
            TRACE.lock().unwrap_or_else(|e| e.into_inner()).push(cur as u8);
            let n = now_ns();
            let last = LAST_NS.swap(n, Relaxed);
            // (saturating: checks from several threads, a parallel kernel's,
            // may record their times out of order)
            if last != 0 {
                MAX_GAP_NS.fetch_max(n.saturating_sub(last), Relaxed);
            }
            if coarse || fine_tick(n) {
                let last = LAST_POLL_NS.swap(n, Relaxed);
                if last != 0 {
                    MAX_POLL_GAP_NS.fetch_max(n.saturating_sub(last), Relaxed);
                }
                if let Some(c) = thread_cpu_ns() {
                    let last = LAST_POLL_CPU_NS.swap(c, Relaxed);
                    if last != 0 {
                        MAX_POLL_GAP_CPU_NS.fetch_max(c.saturating_sub(last), Relaxed);
                    }
                }
            }
        }
        let a = ARMED.load(Relaxed);
        if a != 0 && t >= a && !super::REQUESTED.load(Relaxed) {
            STOPPED.store(cur, Relaxed);
            super::request();
        }
    }

    // (whether this check is at a simulated tick: then the next period)
    fn fine_tick(n: u64) -> bool {
        if FINE.fetch_sub(1, Relaxed) > 1 {
            return false;
        }
        let last = FINE_LAST_NS.swap(n, Relaxed);
        let dt_us = (n.saturating_sub(last) / 1000).min(u32::MAX as u64) as u32;
        let p = if last == 0 { 1 } else { super::next_period(FINE_PERIOD.load(Relaxed) as u32, dt_us) as u64 };
        FINE_PERIOD.store(p, Relaxed);
        FINE.store(p, Relaxed);
        true
    }

    /// Record the phase of every check (and the longest time between two
    /// checks) until [`reset`].
    pub fn trace() {
        TRACE.lock().unwrap_or_else(|e| e.into_inner()).clear();
        SAMPLES.with_borrow_mut(Vec::clear);
        LAST_NS.store(0, Relaxed);
        MAX_GAP_NS.store(0, Relaxed);
        FINE.store(1, Relaxed);
        FINE_PERIOD.store(1, Relaxed);
        FINE_LAST_NS.store(0, Relaxed);
        LAST_POLL_NS.store(0, Relaxed);
        MAX_POLL_GAP_NS.store(0, Relaxed);
        LAST_POLL_CPU_NS.store(0, Relaxed);
        MAX_POLL_GAP_CPU_NS.store(0, Relaxed);
        TRACING.store(true, Relaxed);
    }

    /// The (1-based) indices of the traced checks made in phase `name`.
    pub fn traced(name: &str) -> Vec<u64> {
        let names = NAMES.lock().unwrap_or_else(|e| e.into_inner());
        let Some(i) = names.iter().position(|&n| n == name) else { return vec![] };
        let tr = TRACE.lock().unwrap_or_else(|e| e.into_inner());
        tr.iter().enumerate().filter(|x| *x.1 as usize == i + 1).map(|x| x.0 as u64 + 1).collect()
    }

    /// Sample a cumulative work counter at each traced coarse check on this thread.
    pub fn set_probe(probe: fn() -> u64) {
        SAMPLES.with_borrow_mut(Vec::clear);
        PROBE.set(Some(probe));
    }

    /// Work between consecutive traced coarse checks on this thread, allowing wraparound.
    pub fn probe_gaps() -> Vec<u64> {
        SAMPLES.with_borrow(|v| v.windows(2).map(|w| w[1].wrapping_sub(w[0])).collect())
    }

    /// The longest wall time between two traced checks, in nanoseconds.
    pub fn max_gap_ns() -> u64 {
        MAX_GAP_NS.load(Relaxed)
    }

    /// The longest wall time between two traced polls of the WebAssembly
    /// host, in nanoseconds, as poll_host and poll_host_now would make them
    /// with a host clock (every check_coarse, a check at a tick): how long a Stop in the
    /// browser could go unnoticed.
    pub fn max_poll_gap_ns() -> u64 {
        MAX_POLL_GAP_NS.load(Relaxed)
    }

    /// The longest CPU time of the polling thread between two traced polls
    /// of the WebAssembly host, in nanoseconds (0 where the system doesn't
    /// report a thread's CPU time): the work a Stop could wait behind,
    /// unaffected by the host's load (a loaded host stretches the wall
    /// time of the same work).  One thread's: for computations on one.
    pub fn max_poll_gap_cpu_ns() -> u64 {
        MAX_POLL_GAP_CPU_NS.load(Relaxed)
    }

    /// The phase that was current when an armed Stop was requested.
    pub fn stopped_in() -> &'static str {
        let i = STOPPED.load(Relaxed);
        if i == 0 {
            return "";
        }
        NAMES.lock().unwrap_or_else(|e| e.into_inner()).get(i - 1).copied().unwrap_or("")
    }

    pub(crate) fn set_phase(name: &'static str) {
        let mut names = NAMES.lock().unwrap_or_else(|e| e.into_inner());
        let i = match names.iter().position(|&n| n == name) {
            Some(i) => i,
            None if names.len() + 1 < MAX_PHASES => {
                names.push(name);
                names.len() - 1
            }
            None => MAX_PHASES - 2,
        };
        // (index 0 of COUNTS is shared by "no phase" and the first name:
        // names start at 1)
        CURRENT.store(i + 1, Relaxed);
    }

    /// Forget the counts, the phase and any arming.
    pub fn reset() {
        CURRENT.store(0, Relaxed);
        TOTAL.store(0, Relaxed);
        COARSE.store(0, Relaxed);
        ARMED.store(0, Relaxed);
        ARMED_PHASE.store(0, Relaxed);
        STOPPED.store(0, Relaxed);
        TRACING.store(false, Relaxed);
        PROBE.set(None);
        SAMPLES.with_borrow_mut(Vec::clear);
        for c in COUNTS.iter() {
            c.store(0, Relaxed);
        }
    }

    /// Request Stop at the k-th check (k >= 1) made in phase `name` from
    /// now, however many checks other phases make first.
    pub fn arm_in_phase(name: &'static str, k: u64) {
        let prev = CURRENT.load(Relaxed);
        set_phase(name);
        let i = CURRENT.load(Relaxed);
        CURRENT.store(prev, Relaxed);
        ARMED_PHASE_AT.store(COUNTS[i].load(Relaxed) + k.max(1), Relaxed);
        ARMED_PHASE.store(i, Relaxed);
    }

    /// Request Stop at the k-th check from now (k >= 1).
    pub fn arm_after(k: u64) {
        ARMED.store(TOTAL.load(Relaxed) + k.max(1), Relaxed);
    }

    /// Request Stop at the check with this (1-based) index since the last
    /// reset.
    pub fn arm_at(index: u64) {
        ARMED.store(index.max(1), Relaxed);
    }

    /// The checks counted since the last reset.
    pub fn total() -> u64 {
        TOTAL.load(Relaxed)
    }

    /// The check_coarse calls among them (each asks a WebAssembly host,
    /// where a check asks it only every 1024th time).
    pub fn coarse() -> u64 {
        COARSE.load(Relaxed)
    }

    /// The current phase's name ("" before any).
    pub fn current() -> &'static str {
        let i = CURRENT.load(Relaxed);
        if i == 0 {
            return "";
        }
        NAMES.lock().unwrap_or_else(|e| e.into_inner()).get(i - 1).copied().unwrap_or("")
    }

    /// The checks counted in each named phase since the last reset.
    pub fn counts() -> Vec<(&'static str, u64)> {
        let names = NAMES.lock().unwrap_or_else(|e| e.into_inner());
        names.iter().enumerate().map(|(i, &n)| (n, COUNTS[i + 1].load(Relaxed))).filter(|x| x.1 > 0).collect()
    }
}

#[cold]
#[inline(never)]
fn interrupt() -> ! {
    std::panic::panic_any(Interrupted)
}

/// Run `f`; an interruption inside it becomes `Err(Interrupted)`.
pub fn catch<T>(f: impl FnOnce() -> T) -> Result<T, Interrupted> {
    quiet_hook();
    match std::panic::catch_unwind(std::panic::AssertUnwindSafe(f)) {
        Ok(v) => Ok(v),
        Err(p) if p.is::<Interrupted>() => Err(Interrupted),
        Err(p) => std::panic::resume_unwind(p),
    }
}

/// The default panic hook prints "thread panicked at ..." for every panic;
/// an interruption is not an error, so it prints nothing (public for the
/// native addon, engine/node, whose exports catch their own panics).
pub fn quiet_hook() {
    static ONCE: std::sync::Once = std::sync::Once::new();
    ONCE.call_once(|| {
        let prev = std::panic::take_hook();
        std::panic::set_hook(Box::new(move |info| {
            if !info.payload().is::<Interrupted>() {
                prev(info)
            }
        }));
    });
}

// ---- the Node host's control words (the native addon, engine/node; design #7 N1 r3 + r3.2)

/// A Node session's Stop, keyed to run ids: the host's SharedArrayBuffer of
/// four u32 words, `[VERSION, STOP_UPTO, RUN, reserved]`.  The host's main
/// thread advances STOP_UPTO (stop every run up to and including it) and the
/// session's thread advances RUN (the run being executed), both in RFC 1982
/// serial arithmetic; a check stops iff STOP_UPTO is RUN or after it.  Off
/// (never stopping) until the host installs the words and sets a first run.
pub mod node_host {
    #[cfg(feature = "node-host")]
    use std::sync::atomic::{AtomicBool, AtomicPtr, AtomicU32, Ordering::Acquire, Ordering::Release};

    #[cfg(feature = "node-host")]
    static CTL: AtomicPtr<AtomicU32> = AtomicPtr::new(std::ptr::null_mut());
    #[cfg(feature = "node-host")]
    static ARMED: AtomicBool = AtomicBool::new(false);

    /// The words' indices.
    pub const VERSION: usize = 0;
    pub const STOP_UPTO: usize = 1;
    pub const RUN: usize = 2;
    pub const WORDS: usize = 4;

    /// Whether `a` is after `b` (RFC 1982, 32-bit).
    #[inline]
    pub fn after(a: u32, b: u32) -> bool {
        (a.wrapping_sub(b) as i32) > 0
    }

    /// Whether the stop number covers the run: STOP_UPTO is RUN or after it.
    #[inline]
    pub fn covers(stop_upto: u32, run: u32) -> bool {
        (stop_upto.wrapping_sub(run) as i32) >= 0
    }

    /// Install the session's words (once per process: the addon's claim).
    ///
    /// # Safety
    /// `words` points to `WORDS` aligned u32s that stay valid and are only
    /// accessed atomically for the rest of the process (the addon holds a
    /// strong reference to their SharedArrayBuffer and never releases it).
    #[cfg(feature = "node-host")]
    #[allow(unsafe_code)]
    pub unsafe fn install(words: *mut AtomicU32) {
        CTL.store(words, Release);
    }

    #[cfg(feature = "node-host")]
    #[allow(unsafe_code)]
    fn word(i: usize) -> Option<&'static AtomicU32> {
        let p = CTL.load(Acquire);
        // SAFETY: install's contract: `WORDS` valid atomic words for the process's life.
        if p.is_null() { None } else { Some(unsafe { &*p.add(i) }) }
    }

    /// Advance RUN to `id` iff it is after the current RUN (the session's
    /// thread, before a run's first engine call); otherwise an error, never a
    /// silent no-op.  Arms the check.
    #[cfg(feature = "node-host")]
    pub fn set_run(id: u32) -> Result<(), String> {
        let w = word(RUN).ok_or("the session's control words are not installed")?;
        let cur = w.load(Acquire);
        if !after(id, cur) {
            return Err(format!("run id {} is not after the current run {}", id, cur));
        }
        w.store(id, Release);
        ARMED.store(true, Release);
        Ok(())
    }

    /// Whether the current run is stopped (false until a run is set).
    #[inline]
    pub fn stopped() -> bool {
        #[cfg(feature = "node-host")]
        {
            if !ARMED.load(Acquire) {
                return false;
            }
            if let (Some(s), Some(r)) = (word(STOP_UPTO), word(RUN)) {
                return covers(s.load(Acquire), r.load(Acquire));
            }
        }
        false
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        #[test]
        fn serial() {
            assert!(after(0, 0xffff_ffff));
            assert!(!after(0xffff_ffff, 0));
            assert!(covers(0, 0) && covers(0, 0xffff_ffff) && !covers(0xffff_ffff, 0));
            assert!(covers(0xffff_fffe, 0xffff_fffe) && !covers(0xffff_fffd, 0xffff_fffe));
        }
    }
}

// ---- the WebAssembly host's flag
//
// A check asks the host at a tick, every `PERIOD` checks.  A fixed period
// can't fit every loop: checks a microsecond apart want hundreds between
// two questions, and an iteration of seconds (a root-finding step on a large
// polynomial) wants a question at each one.  So the period follows the
// host's clock: a host that has one writes it (microseconds, modulo 2^30),
// during `interrupted`, into the slot at [`clock_slot`] (exported by the
// module that embeds this crate: engine/web's sb_clock_slot), and the period
// doubles while ticks come under half of `TICK_US` apart and shrinks in
// proportion when they come over twice it, between 1 and `MAX_PERIOD`.  The
// import itself is unchanged, `interrupted() -> i32`: a host without a clock
// (one that never reads the export, as every host before it, or a typed wasm
// callback of that type) leaves the slot as it was, and then the period is
// `FIXED_PERIOD`, as before.  The first check of an instance asks.

#[cfg(all(target_arch = "wasm32", feature = "wasm-host"))]
#[link(wasm_import_module = "sagebrush")]
extern "C" {
    fn interrupted() -> i32;
}

/// The period without a clock.
#[cfg_attr(not(all(target_arch = "wasm32", feature = "wasm-host")), allow(dead_code))]
const FIXED_PERIOD: u32 = 1024;
/// The longest period, with a clock: checks a few nanoseconds apart (a loop
/// tighter than the rule above asks for) pay one tick per `MAX_PERIOD`, and a
/// loop whose checks slow down suddenly answers within `MAX_PERIOD` slow ones.
#[cfg_attr(not(all(target_arch = "wasm32", feature = "wasm-host")), allow(dead_code))]
const MAX_PERIOD: u32 = 128;
/// The time between ticks the period aims at (microseconds).
#[cfg_attr(not(all(target_arch = "wasm32", feature = "wasm-host")), allow(dead_code))]
const TICK_US: u32 = 1000;
/// The slot as the engine leaves it before a tick: no host clock writes it
/// (the host's values have 30 bits).
#[cfg_attr(not(all(target_arch = "wasm32", feature = "wasm-host")), allow(dead_code))]
const NO_CLOCK: u32 = u32::MAX;
#[cfg_attr(not(all(target_arch = "wasm32", feature = "wasm-host")), allow(dead_code))]
const CLOCK_MASK: u32 = (1 << 30) - 1;

/// The next period after `period` checks took `dt_us` microseconds (the
/// clock's difference, modulo 2^30).
#[cfg_attr(not(all(target_arch = "wasm32", feature = "wasm-host")), allow(dead_code))]
fn next_period(period: u32, dt_us: u32) -> u32 {
    if dt_us < TICK_US / 2 {
        period.saturating_mul(2).min(MAX_PERIOD)
    } else if dt_us > 2 * TICK_US {
        ((period as u64 * TICK_US as u64 / dt_us as u64) as u32).max(1)
    } else {
        period.min(MAX_PERIOD)
    }
}

#[cfg(all(target_arch = "wasm32", feature = "wasm-host"))]
mod tick {
    use super::*;
    // (an instance runs one call at a time, on one thread: relaxed atomics
    // are plain statics without `static mut`)
    // (2: a call's first check, the request scan's (engine/web), doesn't ask; its second does)
    pub(super) static LEFT: AtomicU32 = AtomicU32::new(2);
    pub(super) static PERIOD: AtomicU32 = AtomicU32::new(1);
    pub(super) static LAST: AtomicU32 = AtomicU32::new(NO_CLOCK);
    pub(super) static CLOCK: AtomicU32 = AtomicU32::new(NO_CLOCK);
}

/// A top-level call starts.  With a host that writes its clock, the tick starts over as in a fresh instance:
/// the call's first check (the request scan's, engine/web) doesn't ask the host, its second does, and the
/// period begins at 1 again, so a call never inherits a long period from earlier fast calls (whose first poll
/// would come only after that many of its own, perhaps slow, checks: a Stop seconds late).  Without a clock
/// (no reading since the last start) the count runs on across calls, every 1024th check, so a run of short
/// calls, one check each, still asks the host.
pub fn new_call_tick() {
    #[cfg(all(target_arch = "wasm32", feature = "wasm-host"))]
    {
        use tick::*;
        if LAST.load(Relaxed) != NO_CLOCK {
            PERIOD.store(1, Relaxed);
            LAST.store(NO_CLOCK, Relaxed);
            LEFT.store(2, Relaxed);
        }
    }
}

/// The address of the slot a host with a clock writes during
/// `sagebrush.interrupted` (the section on the host's flag, above), for the
/// embedding module to export; null where there is no host (natively, or
/// without the feature `wasm-host`).
pub fn clock_slot() -> *const u32 {
    #[cfg(all(target_arch = "wasm32", feature = "wasm-host"))]
    {
        tick::CLOCK.as_ptr()
    }
    #[cfg(not(all(target_arch = "wasm32", feature = "wasm-host")))]
    {
        std::ptr::null()
    }
}

#[inline]
fn poll_host() {
    #[cfg(all(target_arch = "wasm32", feature = "wasm-host"))]
    {
        if tick::LEFT.fetch_sub(1, Relaxed) <= 1 {
            poll_tick();
        }
    }
}

// SAFETY: `interrupted` is the host's import `sagebrush.interrupted`, which
// takes no arguments and returns a flag; during it a host may write one u32
// to `tick::CLOCK` (clock_slot), while nothing in the engine runs.
#[cfg(all(target_arch = "wasm32", feature = "wasm-host"))]
#[cold]
#[inline(never)]
#[allow(unsafe_code)]
fn poll_tick() {
    use tick::*;
    CLOCK.store(NO_CLOCK, Relaxed);
    if unsafe { interrupted() } != 0 {
        REQUESTED.store(true, Relaxed);
    }
    // (a word that is no 30-bit reading is no clock)
    let now = match CLOCK.load(Relaxed) {
        t if t <= CLOCK_MASK => t,
        _ => NO_CLOCK,
    };
    let last = LAST.swap(now, Relaxed);
    let period = if now == NO_CLOCK {
        FIXED_PERIOD
    } else if last == NO_CLOCK {
        1
    } else {
        next_period(PERIOD.load(Relaxed), now.wrapping_sub(last) & CLOCK_MASK)
    };
    PERIOD.store(period, Relaxed);
    LEFT.store(period, Relaxed);
}

#[inline]
// SAFETY: `interrupted` is the host's import `sagebrush.interrupted`, which
// takes no arguments and returns a flag (a clock it writes then is not read:
// the next tick resets the slot first).
#[allow(unsafe_code)]
fn poll_host_now() {
    #[cfg(all(target_arch = "wasm32", feature = "wasm-host"))]
    {
        if unsafe { interrupted() } != 0 {
            REQUESTED.store(true, Relaxed);
        }
    }
}

// ---- the host's memory share (item D0, plan-d0-capacity-r2 §3)
//
// The memory of one polynomial factorization made with the default budget
// (sagebrush-poly's Budget::default): the host's share of the memory it
// observes free (lib/_capacity.py poly_share), or none, and then that
// budget keeps its own default (512 MiB).
// - WebAssembly: the host pushes it before a dispatch (engine/web's export
//   sb_set_memory_share, which hosts may leave alone: then there is none).
//   The static belongs to the instance, and dispatches within one instance
//   are serialized, so a factorization sees the share pushed at its call's
//   entry, and a long call keeps it.
// - native: a callback the host registers (the CPython module's), asked
//   once per default budget.  Top-level factorizations are serialized in
//   one host worker; concurrent native top-level factorizations would each
//   get the share, which is per factorization, not aggregate: they would
//   need their own aggregate admission review (the hardening review, D0 r2).

/// No share: u64::MAX.
static MEMORY_SHARE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(u64::MAX);

#[cfg(not(target_arch = "wasm32"))]
type ShareHost = Box<dyn Fn() -> Option<u64> + Send + Sync>;
#[cfg(not(target_arch = "wasm32"))]
static SHARE_HOST: std::sync::OnceLock<ShareHost> = std::sync::OnceLock::new();

/// Set (or, with None, clear) the pushed share.
pub fn set_memory_share(share: Option<u64>) {
    MEMORY_SHARE.store(share.unwrap_or(u64::MAX), Relaxed);
}

/// The share pushed as a WebAssembly f64 (engine/web's sb_set_memory_share):
/// an integer from 0 to 4 GiB (an instance's ceiling bounds it), else none;
/// -1 is the host's "no figure".
pub fn share_from_f64(v: f64) -> Option<u64> {
    if v.is_finite() && v >= 0.0 && v.fract() == 0.0 && v <= 4294967296.0 {
        Some(v as u64)
    } else {
        None
    }
}

/// Register the native host's share (the first registration stands).
#[cfg(not(target_arch = "wasm32"))]
pub fn set_memory_share_host(f: impl Fn() -> Option<u64> + Send + Sync + 'static) {
    let _ = SHARE_HOST.set(Box::new(f));
}

/// The share for a default budget made now, or None.
pub fn memory_share() -> Option<u64> {
    #[cfg(not(target_arch = "wasm32"))]
    if let Some(f) = SHARE_HOST.get() {
        return f();
    }
    let v = MEMORY_SHARE.load(Relaxed);
    (v != u64::MAX).then_some(v)
}

#[cfg(test)]
mod cadence_tests {
    use super::*;

    #[test]
    fn the_period_follows_the_clock() {
        // fast ticks: doubled, up to MAX_PERIOD
        assert_eq!(next_period(1, 0), 2);
        assert_eq!(next_period(64, TICK_US / 2 - 1), 128);
        assert_eq!(next_period(MAX_PERIOD, 0), MAX_PERIOD);
        assert_eq!(next_period(u32::MAX, 0), MAX_PERIOD);
        // near the aim: kept (but never above MAX_PERIOD)
        assert_eq!(next_period(40, TICK_US / 2), 40);
        assert_eq!(next_period(40, 2 * TICK_US), 40);
        assert_eq!(next_period(FIXED_PERIOD, TICK_US), MAX_PERIOD);
        // slow ticks: in proportion, down to one check per tick
        assert_eq!(next_period(128, 2 * TICK_US + 1), 63);
        assert_eq!(next_period(128, 16 * TICK_US), 8);
        assert_eq!(next_period(128, 1_000_000), 1);
        assert_eq!(next_period(1, CLOCK_MASK), 1);
        // from one check per tick, the most after k fast ticks is 2^k
        let mut p = 1;
        for k in 1..=7 {
            p = next_period(p, 0);
            assert_eq!(p, 1 << k);
        }
        assert_eq!(p, MAX_PERIOD);
    }
}

#[cfg(test)]
mod memory_share_tests {
    use super::*;

    #[test]
    fn pushed_share_and_its_range() {
        // (the one test that touches the process-wide static)
        assert_eq!(memory_share(), None);
        set_memory_share(Some(123 << 20));
        assert_eq!(memory_share(), Some(123 << 20));
        set_memory_share(None);
        assert_eq!(memory_share(), None);
        assert_eq!(share_from_f64(0.0), Some(0));
        assert_eq!(share_from_f64(4294967296.0), Some(1 << 32));
        assert_eq!(share_from_f64(-1.0), None);
        for bad in [4294967297.0, 1.5, -0.5, f64::NAN, f64::INFINITY, f64::NEG_INFINITY, -2.0] {
            assert_eq!(share_from_f64(bad), None, "{}", bad);
        }
    }
}

// ---- Ctrl-C during a native call

static PRESSES: AtomicU32 = AtomicU32::new(0);

/// Routes Ctrl-C to [`request`] while it lives; the previous handler is
/// restored on drop.  Hold it only on the main thread, around a call.
pub struct SigintGuard {
    #[cfg(unix)]
    old: libc::sigaction,
}

#[cfg(unix)]
// SAFETY: signal and raise are async-signal-safe, and restoring the default
// action then re-raising SIGINT is the documented way to fall back to it.
#[allow(unsafe_code)]
extern "C" fn on_sigint(_: libc::c_int) {
    // async-signal-safe: atomics, and on the third press the default action
    REQUESTED.store(true, Relaxed);
    if PRESSES.fetch_add(1, Relaxed) + 1 >= 3 {
        unsafe {
            libc::signal(libc::SIGINT, libc::SIG_DFL);
            libc::raise(libc::SIGINT);
        }
    }
}

#[cfg(windows)]
#[link(name = "kernel32")]
extern "system" {
    fn SetConsoleCtrlHandler(handler: Option<unsafe extern "system" fn(u32) -> i32>, add: i32) -> i32;
}

#[cfg(windows)]
// SAFETY: a console control handler as SetConsoleCtrlHandler expects (the
// `system` ABI, u32 in, BOOL out); it only touches atomics.
#[allow(unsafe_code)]
unsafe extern "system" fn on_ctrl(kind: u32) -> i32 {
    // CTRL_C_EVENT = 0, CTRL_BREAK_EVENT = 1; anything else goes on
    if kind <= 1 {
        REQUESTED.store(true, Relaxed);
        PRESSES.fetch_add(1, Relaxed);
        1
    } else {
        0
    }
}

impl SigintGuard {
    // SAFETY: Unix: the sigaction structs are plain C data, zero-initialised then
    // filled; the handler only touches atomics (on_sigint).  Windows: on_ctrl has
    // the handler signature SetConsoleCtrlHandler expects.
    #[allow(unsafe_code)]
    pub fn new() -> SigintGuard {
        clear();
        #[cfg(unix)]
        unsafe {
            let mut new: libc::sigaction = std::mem::zeroed();
            new.sa_sigaction = on_sigint as extern "C" fn(libc::c_int) as usize;
            libc::sigemptyset(&mut new.sa_mask);
            let mut old: libc::sigaction = std::mem::zeroed();
            libc::sigaction(libc::SIGINT, &new, &mut old);
            SigintGuard { old }
        }
        #[cfg(windows)]
        unsafe {
            SetConsoleCtrlHandler(Some(on_ctrl), 1);
            SigintGuard {}
        }
        #[cfg(not(any(unix, windows)))]
        SigintGuard {}
    }
}

impl Default for SigintGuard {
    fn default() -> Self {
        Self::new()
    }
}

impl Drop for SigintGuard {
    // SAFETY: restores the handler saved by `new` (Unix: the old sigaction; Windows:
    // removes on_ctrl), with valid pointers.
    #[allow(unsafe_code)]
    fn drop(&mut self) {
        #[cfg(unix)]
        unsafe {
            libc::sigaction(libc::SIGINT, &self.old, std::ptr::null_mut());
        }
        #[cfg(windows)]
        unsafe {
            SetConsoleCtrlHandler(Some(on_ctrl), 0);
        }
        clear();
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    /// Held by every test that touches the process's interrupt flag.
    pub(crate) static SERIAL: std::sync::Mutex<()> = std::sync::Mutex::new(());

    #[test]
    fn check_unwinds_and_catch_reports() {
        let _serial = SERIAL.lock().unwrap_or_else(|e| e.into_inner());
        clear();
        assert_eq!(catch(|| 7), Ok(7));
        let mut dropped = false;
        struct D<'a>(&'a mut bool);
        impl Drop for D<'_> {
            fn drop(&mut self) {
                *self.0 = true;
            }
        }
        let r = catch(|| {
            let _d = D(&mut dropped);
            for i in 0.. {
                if i == 1000 {
                    request();
                }
                check();
            }
        });
        assert_eq!(r, Err(Interrupted));
        assert!(dropped, "destructors run on the way out");
        clear();
        assert!(!requested());
        // other panics pass through
        let other = std::panic::catch_unwind(|| catch(|| panic!("a bug")));
        assert!(other.is_err());
        // check_coarse unwinds in the same way (in this one test: the flag
        // is global to the process)
        let r = catch(|| {
            for i in 0.. {
                if i == 3 {
                    request();
                }
                check_coarse();
            }
        });
        assert_eq!(r, Err(Interrupted));
        clear();
        assert_eq!(catch(check_coarse), Ok(()));
    }
}
