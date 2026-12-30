//! Errors, limits, cancelling, odd input.
mod util;
use kmedoids::*;
use util::*;

fn new(d: &[f64], n: usize, w: Option<&[f64]>) -> Result<(), Error> {
    Problem::new(Values::Float(d), n, w.map(Values::Float), &mut never()).map(|_| ())
}

#[test]
fn matrix_errors() {
    let d = [0.0, 1.0, 2.0, 0.0];
    assert_eq!(new(&d, 2, None), Ok(()));
    assert_eq!(new(&[-0.0, 1.0, -0.0, 0.0], 2, None), Ok(()));
    for (n, e) in [(0, Error::BadShape), (1, Error::BadShape), (3, Error::BadShape), (usize::MAX, Error::BadShape), (1 << (usize::BITS / 2), Error::BadShape)] {
        assert_eq!(new(&d, n, None), Err(e));
    }
    assert_eq!(new(&[], 0, None), Err(Error::BadShape));
    assert_eq!(new(&d, 2, Some(&[1.0])), Err(Error::BadShape));
    for (v, e) in [(f64::NAN, Error::NotFinite), (f64::INFINITY, Error::NotFinite), (-1.0, Error::Negative), (-5e-324, Error::Negative)] {
        assert_eq!(new(&[0.0, v, 2.0, 0.0], 2, None), Err(e));
        assert_eq!(new(&d, 2, Some(&[1.0, v])), Err(e));
    }
    assert_eq!(new(&[0.0, 1.0, 2.0, 5e-324], 2, None), Err(Error::Diagonal));
    assert_eq!(Problem::new(Values::Int(&[0, -1, 1, 0]), 2, None, &mut never()).err(), Some(Error::Negative));
    assert_eq!(Problem::new(Values::Int(&[0, i64::MIN, 1, 0]), 2, None, &mut never()).err(), Some(Error::Negative));
}

#[test]
fn medoid_errors() {
    let d = [0, 1, 2, 1, 0, 1, 2, 1, 0];
    let p = Problem::new(Values::Int(&d), 3, None, &mut never()).unwrap();
    for (s, e) in [(Start::Build(0), Error::BadK), (Start::Build(4), Error::BadK), (Start::Given(&[]), Error::BadK), (Start::Given(&[0, 1, 2, 0]), Error::BadK), (Start::Given(&[0, 3]), Error::BadIndex), (Start::Given(&[1, 1]), Error::Repeated)] {
        assert_eq!(p.pam(s, 9, &mut never()), Err(e));
        assert_eq!(p.fast_pam1(s, 9, &mut never()), Err(e));
        assert_eq!(p.faster_pam(s, 9, &mut never()), Err(e));
        assert_eq!(p.alternate(s, 9, &mut never()), Err(e));
        match s {
            Start::Build(k) => {
                assert_eq!(p.build(k, &mut never()), Err(e));
                assert_eq!(p.exact(k, 9, &mut never()), Err(e));
                assert_eq!(p.clara(k, &[vec![0, 1, 2]], 9, &mut never()).err(), Some(e));
            }
            Start::Given(m) => {
                assert_eq!(p.evaluate(m, &mut never()), Err(e));
                assert_eq!(p.gap(m, &mut never()), Err(e));
            }
        }
    }
    for (s, e) in [(vec![], Error::BadSample), (vec![vec![0, 1, 2], vec![0]], Error::BadSample), (vec![vec![0, 1, 2], vec![0, 3]], Error::BadIndex), (vec![vec![2, 2, 1]], Error::Repeated)] {
        assert_eq!(p.clara(2, &s, 9, &mut never()).err(), Some(e));
    }
}

#[test]
fn line_and_distance_errors() {
    let l = |x: &[f64], w: Option<&[f64]>, k| line(Values::Float(x), w.map(Values::Float), k, &mut never()).err();
    assert_eq!(l(&[], None, 1), Some(Error::BadShape));
    assert_eq!(l(&[1.0], Some(&[]), 1), Some(Error::BadShape));
    assert_eq!((l(&[1.0], None, 0), l(&[1.0], None, 2)), (Some(Error::BadK), Some(Error::BadK)));
    assert_eq!((l(&[f64::NAN], None, 1), l(&[1.0], Some(&[-1.0]), 1)), (Some(Error::NotFinite), Some(Error::Negative)));
    let d = |x: &[f64], d, m| distances(x, d, m, &mut never()).err();
    let e = Metric::Euclidean;
    assert_eq!((d(&[], 1, e), d(&[1.0], 0, e), d(&[1.0; 3], 2, e)), (Some(Error::BadShape), Some(Error::BadShape), Some(Error::BadShape)));
    assert_eq!(d(&[1.0, f64::INFINITY], 1, e), Some(Error::NotFinite));
    for m in [e, Metric::Manhattan, Metric::Chebyshev, Metric::SquaredEuclidean] {
        assert_eq!(d(&[1e308, -1e308], 1, m), Some(Error::Overflow));
    }
    assert_eq!(d(&[0.0, 1e200], 1, Metric::SquaredEuclidean), Some(Error::Overflow));
    assert_eq!(distances(&[0.0, 1e200], 1, e, &mut never()).unwrap()[1], 1e200);
}

/// Stopped at every poll in turn, every function returns `Cancelled`; with one poll more it returns its result.
#[test]
fn cancel_at_every_poll() {
    let n = 600;
    let mut r = Rng(5);
    let x: Vec<f64> = (0..n).map(|_| r.unit()).collect();
    let mut d = distances(&x, 1, Metric::Euclidean, &mut never()).unwrap();
    fn all<T>(name: &str, at_least: usize, f: impl Fn(&mut dyn FnMut() -> bool) -> Result<T, Error>) {
        let mut polls = 0;
        assert!(f(&mut || { polls += 1; false }).is_ok());
        assert!(polls >= at_least, "{name}: {polls} polls");
        for stop in (1..=polls).step_by(1 + polls / 60) {
            let mut seen = 0;
            let e = f(&mut || { seen += 1; seen == stop });
            assert!(matches!(e, Err(Error::Cancelled)) && seen == stop, "{name}");
        }
    }
    for symmetric in [true, false] {
        if !symmetric {
            d[1] += 1.0;
        }
        let p = Problem::new(Values::Float(&d), n, None, &mut never()).unwrap();
        let s = Start::Given(&[0, 1, 2, 3]);
        all("new", 2, |c| Problem::new(Values::Float(&d), n, None, c));
        all("build", 6, |c| p.build(4, c));
        all("pam", 30, |c| p.pam(s, 5, c));
        all("fast_pam1", 6, |c| p.fast_pam1(s, 5, c));
        all("faster_pam", 3, |c| p.faster_pam(s, 99, c));
        all("alternate", 3, |c| p.alternate(s, 99, c));
        all("exact", 15, |c| p.exact(1, u64::MAX, c));
        all("clara", 6, |c| p.clara(4, &[(0..n).collect(), (0..n / 2).collect()], 9, c));
        all("evaluate", 1, |c| p.evaluate(&[1, 2], c));
        all("gap", 1, |c| p.gap(&[1, 2], c));
    }
    all("line", 9, |c| line(Values::Float(&x), None, 40, c));
    all("distances", 5, |c| distances(&x, 1, Metric::Euclidean, c));
}

/// Random calls with random bit patterns: no panic, and no result without its checks.
#[test]
fn fuzz() {
    let mut r = Rng(99);
    let mut good = 0;
    for _ in 0..60_000 {
        let n = r.below(6);
        let odd = |r: &mut Rng| match r.below(12) {
            0 => f64::from_bits(r.next() ^ r.next() << 11),
            1 => [f64::MAX, 5e-324, -0.0, f64::INFINITY, f64::NAN][r.below(5)],
            _ => r.below(5) as f64,
        };
        let len = if r.below(9) == 0 { r.below(30) } else { n * n };
        let mut d: Vec<f64> = (0..len).map(|_| odd(&mut r)).collect();
        if r.below(9) > 0 && len == n * n {
            (0..n).for_each(|i| d[i * n + i] = 0.0);
        }
        let w: Vec<f64> = (0..n).map(|_| odd(&mut r)).collect();
        let w = (r.below(2) == 0).then_some(Values::Float(&w));
        let (k, m) = (r.below(7), (0..r.below(5)).map(|_| r.below(6)).collect::<Vec<_>>());
        let _ = distances(&d, k, Metric::Euclidean, &mut never());
        good += line(Values::Float(&d), w, k, &mut never()).is_ok() as usize;
        let Ok(p) = Problem::new(Values::Float(&d), n, w, &mut never()) else { continue };
        for s in [Start::Build(k), Start::Given(&m)] {
            good += p.pam(s, 9, &mut never()).is_ok() as usize;
            good += p.faster_pam(s, 9, &mut never()).is_ok() as usize;
            good += p.alternate(s, 9, &mut never()).is_ok() as usize;
        }
        good += p.exact(k, 50, &mut never()).is_ok() as usize;
        good += p.clara(k, std::slice::from_ref(&m), 9, &mut never()).is_ok() as usize;
        good += p.gap(&m, &mut never()).is_ok() as usize;
    }
    assert!(good > 40_000, "{good}");
}
