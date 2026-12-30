//! A Stop of one session (`sagebrush_interrupt::with_session_stop`) ends the
//! work its call has handed to other threads, through every entry of the
//! wrapper, and nothing of another session's; a pool thread keeps no session.
// (with real pool threads: cargo test -p sagebrush-par --features parallel)
#![cfg(all(not(target_arch = "wasm32"), feature = "parallel"))]

use sagebrush_interrupt::{catch, check, requested, with_session_stop};
use sagebrush_par::*;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering::SeqCst};
use std::sync::Arc;
use std::thread::ThreadId;
use std::time::{Duration, Instant};

/// How long a piece of work goes on when nothing stops it: a missing Stop is
/// then a failed row, not a test that hangs.
const LONG: Duration = Duration::from_secs(20);

/// Work that ends at a Stop: on the calling thread it only waits for the
/// others (its own checks have always seen the session), elsewhere it says
/// that it has begun and then checks until it is stopped.
struct Work {
    caller: ThreadId,
    begun: AtomicUsize,
    /// pieces that ran to the end of LONG on a thread other than the caller
    missed: AtomicUsize,
}

impl Work {
    fn piece(&self) {
        let here = std::thread::current().id() == self.caller;
        if !here {
            self.begun.fetch_add(1, SeqCst);
        }
        let t = Instant::now();
        while t.elapsed() < LONG {
            check();
            std::thread::sleep(Duration::from_millis(1));
        }
        if !here {
            self.missed.fetch_add(1, SeqCst);
        }
    }
}

/// Run `f` as a call of a session, press Stop once a piece runs on another
/// thread, and see that the call ends as stopped.
fn stopped(name: &str, f: impl FnOnce(&Work)) {
    let flag = Arc::new(AtomicBool::new(false));
    let w = Work { caller: std::thread::current().id(), begun: AtomicUsize::new(0), missed: AtomicUsize::new(0) };
    let r = std::thread::scope(|s| {
        s.spawn(|| {
            let t = Instant::now();
            while w.begun.load(SeqCst) == 0 && t.elapsed() < LONG {
                std::thread::sleep(Duration::from_millis(1));
            }
            flag.store(true, SeqCst);
        });
        catch(|| with_session_stop(flag.clone(), || f(&w)))
    });
    assert!(w.begun.load(SeqCst) > 0, "{name}: no piece ran on another thread");
    assert_eq!(w.missed.load(SeqCst), 0, "{name}: a worker didn't see the session's Stop");
    assert!(r.is_err(), "{name}: the call wasn't stopped");
    assert!(!requested(), "{name}: something of the Stop is left");
}

#[test]
fn a_sessions_stop_ends_the_work_in_the_workers() {
    // (install puts the whole call on a pool of its own, so every piece below
    // runs on a worker, however many processors there are)
    stopped("install", |w| install(2, || w.piece()));
    stopped("map_range", |w| {
        install(2, || drop(map_range(4, |_| w.piece())));
    });
    stopped("map_slice", |w| {
        install(2, || drop(map_slice(&[1, 2, 3, 4], |_| w.piece())));
    });
    stopped("for_each_mut", |w| install(2, || for_each_mut(&mut [1, 2, 3, 4], |_, _| w.piece())));
    stopped("for_each_chunk_mut", |w| install(2, || for_each_chunk_mut(&mut [1, 2, 3, 4], 2, |_, _| w.piece())));
    stopped("join", |w| {
        install(2, || {
            let _ = join(|| w.piece(), || w.piece());
        });
    });
    stopped("scope", |w| {
        install(2, || {
            scope(|s| {
                s.spawn(|s| {
                    s.spawn(|_| w.piece());
                    w.piece();
                });
            })
        });
    });
    stopped("thread_scope", |w| {
        thread_scope(|s| {
            // (its panic is the Stop: passed on, as a caller does)
            if let Err(e) = s.spawn(|| w.piece()).join() {
                std::panic::resume_unwind(e);
            }
        });
    });
    // no handle is joined; and one is, by a caller that expects a result
    stopped("thread_scope, not joined", |w| {
        thread_scope(|s| {
            for _ in 0..3 {
                s.spawn(|| w.piece());
            }
        })
    });
    stopped("thread_scope, unwrap", |w| {
        thread_scope(|s| {
            let hs: Vec<_> = (0..3).map(|_| s.spawn(|| w.piece())).collect();
            hs.into_iter().for_each(|h| h.join().unwrap());
        })
    });
}

/// An error in a thread isn't taken for a Stop, not even beside one.
#[test]
fn a_panic_in_a_scoped_thread_stays_one() {
    let said = |f: &(dyn Fn() + Sync)| {
        let p = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let _ = catch(f);
        })).expect_err("no panic came out");
        p.downcast_ref::<&str>().map(|s| s.to_string()).or_else(|| p.downcast_ref::<String>().cloned()).unwrap()
    };
    assert_eq!(said(&|| thread_scope(|s| drop(s.spawn(|| panic!("mine"))))), "a scoped thread panicked");
    let flag = Arc::new(AtomicBool::new(false));
    let both = || {
        with_session_stop(flag.clone(), || {
            flag.store(true, SeqCst);
            thread_scope(|s| {
                s.spawn(check);
                s.spawn(|| panic!("mine"));
            })
        })
    };
    assert_eq!(said(&both), "a scoped thread panicked");
    // and a caller that joins has the thread's own panic, as from the standard library
    let own = thread_scope(|s| s.spawn(|| panic!("mine")).join().unwrap_err());
    assert_eq!(own.downcast_ref::<&str>(), Some(&"mine"));
}

/// The same entries on rayon's shared pool, straight from the caller's
/// thread: there the entry itself, not `install`, has to take the session.
#[test]
fn the_shared_pool_too() {
    stopped("map_range", |w| drop(map_range(64, |_| w.piece())));
    stopped("map_slice", |w| drop(map_slice(&[0u8; 64], |_| w.piece())));
    stopped("for_each_mut", |w| for_each_mut(&mut [0u8; 64], |_, _| w.piece()));
    stopped("for_each_chunk_mut", |w| for_each_chunk_mut(&mut [0u8; 64], 1, |_, _| w.piece()));
    stopped("join", |w| {
        let _ = join(|| w.piece(), || w.piece());
    });
    stopped("scope", |w| scope(|s| s.spawn(|_| w.piece())));
}

#[test]
fn another_sessions_work_goes_on_and_a_worker_keeps_nothing() {
    let (mine, theirs) = (Arc::new(AtomicBool::new(false)), Arc::new(AtomicBool::new(false)));
    // their call is asked to stop; mine, in the same pool threads, isn't
    let seen = install(1, || {
        let r = catch(|| {
            with_session_stop(theirs.clone(), || {
                theirs.store(true, SeqCst);
                map_range(2, |_| check())
            })
        });
        assert!(r.is_err(), "theirs was stopped");
        with_session_stop(mine.clone(), || map_range(4, |_| requested()))
    });
    assert_eq!(seen, [false; 4], "mine goes on");
    assert!(theirs.load(SeqCst), "their flag is as it was");
    // a request made while the call runs isn't lost at a hand-over
    let late = with_session_stop(mine.clone(), || {
        mine.store(true, SeqCst);
        map_range(4, |_| requested())
    });
    assert_eq!(late, [true; 4], "a request made before the hand-over is still there");
    // and no session is left on any thread of the pool
    assert!(map_range(256, |_| requested()).iter().all(|&s| !s), "a pool thread kept a session");
}

/// Two sessions at once, their pieces side by side on one pool: Stop in one
/// ends its pieces in the workers, and the other's go on to their end.
#[test]
fn of_two_sessions_at_once_only_the_stopped_one_ends() {
    let (stop, other) = (Arc::new(AtomicBool::new(false)), Arc::new(AtomicBool::new(false)));
    let (begun, missed) = (AtomicUsize::new(0), AtomicUsize::new(0));
    let begin = |starter: ThreadId| {
        begun.fetch_add(1, SeqCst);
        std::thread::current().id() != starter
    };
    let elsewhere = AtomicUsize::new(0);
    let (stopped, finished) = std::thread::scope(|s| {
        s.spawn(|| {
            // (once all four pieces run)
            let t = Instant::now();
            while begun.load(SeqCst) < 4 && t.elapsed() < LONG {
                std::thread::sleep(Duration::from_millis(1));
            }
            stop.store(true, SeqCst);
        });
        install(4, || {
            join(
                || {
                    catch(|| {
                        with_session_stop(stop.clone(), || {
                            let starter = std::thread::current().id();
                            map_range(2, |_| {
                                if begin(starter) {
                                    elsewhere.fetch_add(1, SeqCst);
                                }
                                let t = Instant::now();
                                while t.elapsed() < LONG {
                                    check();
                                    std::thread::sleep(Duration::from_millis(1));
                                }
                                missed.fetch_add(1, SeqCst);
                            })
                        })
                    })
                    .is_err()
                },
                || {
                    catch(|| {
                        with_session_stop(other.clone(), || {
                            let starter = std::thread::current().id();
                            map_range(2, |i| {
                                begin(starter);
                                let t = Instant::now();
                                while !stop.load(SeqCst) && t.elapsed() < 2 * LONG {
                                    check();
                                    std::thread::sleep(Duration::from_millis(1));
                                }
                                // the first session has been stopped; this one's work isn't done yet
                                for _ in 0..50 {
                                    check();
                                    std::thread::sleep(Duration::from_millis(1));
                                }
                                i
                            })
                        })
                    })
                    .ok()
                },
            )
        })
    });
    assert_eq!(begun.load(SeqCst), 4, "all four pieces ran at once");
    assert!(elsewhere.load(SeqCst) > 0, "a piece of the stopped session ran on another worker");
    assert_eq!(missed.load(SeqCst), 0, "a worker didn't see the stop of the session that started its work");
    assert!(stopped, "the first session's call was stopped");
    assert_eq!(finished, Some(vec![0, 1]), "the other session's work went on to its end");
}
