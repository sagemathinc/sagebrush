//! A request to stop ends the long calls (one test only: the request holds for the whole process).
use sagebrush_interrupt::{catch, clear, request};
use spf_orthopoly::{eval, eval_complex, with_stop, Evaluator, Family::*, Poly};
use std::sync::OnceLock;
use std::time::{Duration, Instant};

static START: OnceLock<Instant> = OnceLock::new();

#[test]
fn long_calls_stop() {
    let calls: [(&str, fn()); 7] = [
        ("recurrence", || _ = eval(&Legendre, 1e6, 0.3)),
        ("complex recurrence", || _ = eval_complex(&Legendre, 1e6, (0.3, 0.1))),
        ("balls", || _ = eval_complex(&Jacobi { a: 1e300, b: 0.5 }, 20000.0, (0.3, 0.4))),
        ("constant factor", || _ = Evaluator::new(&ShJacobi { p: 1e300, q: 1.0 }, 20000, 0)),
        ("real degree", || _ = eval(&Jacobi { a: 20.0, b: 20.0 }, 999.5, -0.6)),
        ("coefficients", || _ = Poly::new(Jacobi { a: 0.3, b: 1.7 }, 500, true).map(|p| p.coeffs())),
        ("negative degree", || _ = eval(&Jacobi { a: 0.0, b: 2.5 }, -4001.0, -0.3)),
    ];
    for (name, call) in calls {
        request();
        let r = catch(call);
        clear();
        assert!(r.is_err(), "{name}: not stopped by a request made before");
    }
    // in the middle of a call of some seconds
    let asker = std::thread::spawn(|| {
        std::thread::sleep(Duration::from_millis(100));
        request();
        Instant::now()
    });
    let r = catch(calls[2].1);
    let end = Instant::now();
    let asked = asker.join().unwrap();
    clear();
    assert!(r.is_err() && end - asked < Duration::from_secs(1));
    // and the next call works
    assert_eq!(eval(&Legendre, 2.0, 1.0), Ok(1.0));
    // where nothing can unwind, the caller's function is asked, and what the loops leave is lost
    for (name, call) in calls {
        let start = Instant::now();
        assert!(with_stop(|| true, call).is_none(), "{name}: not stopped by the caller's function");
        assert!(start.elapsed() < Duration::from_millis(200), "{name}: {:?}", start.elapsed());
    }
    let (start, asked) = (Instant::now(), with_stop(|| START.get().is_some_and(|s| s.elapsed() > Duration::from_millis(100)), || {
        START.set(Instant::now()).unwrap();
        calls[2].1()
    }));
    assert!(asked.is_none() && start.elapsed() < Duration::from_secs(1));
    assert_eq!(with_stop(|| false, || eval(&Legendre, 2.0, 1.0)), Some(Ok(1.0)));
}
