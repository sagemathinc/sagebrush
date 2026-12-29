//! The cancel check is called in proportion to the work.
mod common;
use common::*;
use std::cell::{Cell, RefCell};
use std::time::{Duration, Instant};
use svd_dense::front::*;
use svd_dense::{bidiagonal_svd, svd, Method, Side, SvdError, Vectors, C64};

/// Runs `f`, and returns the calls of its check and the longest time without one (start and end included).
fn gaps(f: impl FnOnce(&dyn Fn() -> bool)) -> (usize, Duration) {
    let (n, last, worst) = (Cell::new(0), Cell::new(Instant::now()), Cell::new(Duration::ZERO));
    let tick = || {
        let now = Instant::now();
        worst.set(worst.get().max(now - last.get()));
        last.set(now);
    };
    f(&|| {
        n.set(n.get() + 1);
        tick();
        false
    });
    tick();
    (n.get(), worst.get())
}

/// The first review's: 50000 values, each found by a pass over all that are left. The passes now settle every
/// negligible entry at once, and it takes milliseconds.
#[test]
fn a_long_diagonal_is_quick() {
    for n in [50_000usize, 400_000] {
        let mut d: Vec<f64> = (0..n).map(|i| 1.0 + i as f64 / n as f64).collect();
        for flip in [false, true] {
            d[0] = 1e-5;
            if flip {
                d.reverse();
            }
            let t = Instant::now();
            let s = bidiagonal_svd(&d, &vec![1e-20; n - 1], Side::Upper, false, Method::QrIteration, &never).unwrap().s;
            assert!(t.elapsed() < Duration::from_secs(2), "{:?}", t.elapsed());
            assert!((s[n - 1] / 1e-5 - 1.0).abs() < 1e-14 && s[0] < 2.0);
        }
    }
}
/// Values alone, where the work is really quadratic: n^2 steps, a check at least every 2^21.
#[test]
fn long_iterations_are_checked() {
    let n = 6000;
    let mut r = Rng(41);
    let (d, e): (Vec<f64>, Vec<f64>) = ((0..n).map(|_| r.gauss()).collect(), (1..n).map(|_| r.gauss()).collect());
    let (calls, gap) = gaps(|c| drop(bidiagonal_svd(&d, &e, Side::Upper, false, Method::QrIteration, c).unwrap()));
    assert!(calls >= n * n / (1 << 21), "{calls}");
    assert!(gap < Duration::from_millis(500), "{gap:?}");
    let left = Cell::new(3);
    let t = Instant::now();
    let r = bidiagonal_svd(&d, &e, Side::Upper, false, Method::QrIteration, &|| {
        left.set(left.get() - 1);
        left.get() == 0
    });
    assert_eq!(r.unwrap_err(), SvdError::Cancelled);
    assert!(t.elapsed() < Duration::from_secs(1));
}
/// A square matrix of order 800: no quarter of the time goes without a check.
#[test]
fn a_decomposition_is_checked_to_the_end() {
    let mut r = Rng(42);
    let a = random::<f64>(&mut r, 800, 800);
    let when = RefCell::new(Vec::new());
    let t = Instant::now();
    numpy_svd(&a, false, &|| {
        when.borrow_mut().push(t.elapsed());
        false
    })
    .unwrap();
    let all = t.elapsed();
    when.borrow_mut().push(all);
    let w = when.borrow();
    let gap = w.windows(2).map(|w| w[1] - w[0]).max().unwrap();
    assert!(w.len() > 800 && gap < all / 4, "{} calls, {gap:?} of {all:?}", w.len());
}
/// Cancelled at the k-th call, for k up to the last one: always `Cancelled`, and soon.
#[test]
fn cancelled_anywhere() {
    let mut r = Rng(43);
    let (a, c) = (random::<f64>(&mut r, 130, 90), random::<C64>(&mut r, 60, 70));
    let (d, e): (Vec<f64>, Vec<f64>) = ((0..90).map(|_| r.gauss()).collect(), (1..90).map(|_| r.gauss()).collect());
    type Job<'a> = Box<dyn Fn(&dyn Fn() -> bool) -> Option<SvdError> + 'a>;
    let mut jobs: Vec<Job> = vec![Box::new(|f| numpy_svd(&a, false, f).err()), Box::new(|f| numpy_svd(&c, true, f).err())];
    for me in [Method::DivideAndConquer, Method::QrIteration, Method::Jacobi] {
        let (a, d, e) = (&a, &d, &e);
        jobs.push(Box::new(move |f| svd(a, Vectors::Full, me, f).err()));
        jobs.push(Box::new(move |f| bidiagonal_svd(d, e, Side::Lower, true, me, f).err()));
    }
    for j in &jobs {
        let n = Cell::new(0usize);
        assert_eq!(j(&|| { n.set(n.get() + 1); false }), None);
        let all = n.get();
        assert!(all > 0);
        for k in (1..=all).step_by(1 + all / 60).chain([all]) {
            n.set(0);
            assert_eq!(j(&|| { n.set(n.get() + 1); n.get() == k }), Some(SvdError::Cancelled), "{k} of {all}");
            assert_eq!(n.get(), k);
        }
    }
}
