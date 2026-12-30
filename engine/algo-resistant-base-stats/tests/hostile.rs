//! Every function on degenerate, huge, tiny and non-finite input: errors are values, nothing panics, sizes agree;
//! and a cancelled call stops.

use sagebrush_stats_small::*;

const NAN: f64 = f64::NAN;
const INF: f64 = f64::INFINITY;

/// A small generator (xorshift), so that the cases are the same everywhere.
struct Gen(u64);

impl Gen {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }
    fn value(&mut self) -> f64 {
        const ODD: [f64; 18] = [
            0.0, -0.0, 1.0, -1.0, 0.5, 2.0, 3.0, 5e-324, -5e-324, 2.2250738585072014e-308, f64::MAX, f64::MIN, INF, -INF, NAN,
            1e300, -1e-300, 9007199254740993.0,
        ];
        match self.below(4) {
            0 => ODD[self.below(18)],
            1 => f64::from_bits(self.next()),
            2 => self.below(7) as f64 - 3.0,
            _ => (self.next() >> 11) as f64 / 9007199254740992.0,
        }
    }
    fn vec(&mut self, n: usize) -> Vec<f64> {
        let tame = self.below(3) == 0;
        (0..n).map(|_| if tame { self.below(9) as f64 / 2.0 } else { self.value() }).collect()
    }
}

#[test]
fn nothing_panics() {
    // (HOSTILE_ROUNDS and HOSTILE_SEED ask for more, or other, cases)
    let ask = |name: &str, usual: u64| std::env::var(name).ok().and_then(|v| v.parse().ok()).unwrap_or(usual);
    let mut g = Gen(ask("HOSTILE_SEED", 0x9e3779b97f4a7c15).max(1));
    for round in 0..ask("HOSTILE_ROUNDS", 1500) {
        let n = [0, 1, 2, 3, 4, 7, 12][g.below(7)];
        let (x, y) = (g.vec(n), g.vec(n));
        let c = Cancel::NEVER;
        let nan = [NanFlag::Include, NanFlag::Omit][g.below(2)];
        let (p, q) = (g.value(), g.value());
        let mut t: Vec<f64> = (0..n).map(|i| i as f64 * 0.5).collect();
        if round % 5 == 0 {
            t = g.vec(n);
            t.sort_by(f64::total_cmp);
        }
        let t = [None, Some(&t[..])][g.below(2)];
        let whole = [1.0, 2.0, 5.0, 1e9, 9007199254740992.0][g.below(5)];
        for k in [Window::Length(p), Window::Around(p, q), Window::Length(whole), Window::Around(whole, 1.0)] {
            for e in [Endpoints::Shrink, Endpoints::Discard, Endpoints::Fill, Endpoints::Value(p)] {
                let _ = (movmad(&x, k, nan, e, t, c), movmedian(&x, k, nan, e, t, c));
            }
            let _ = movmean_std(&x, k, nan, t, c);
            for h in [Method::MovMedian(k), Method::MovMean(k)] {
                let _ = is_outlier(&x, h, Some(q), t, c);
            }
        }
        for h in [
            Method::Median, Method::Mean, Method::Quartiles, Method::Percentiles(p, q), Method::Percentiles(10.0, 90.0),
            Method::Grubbs, Method::Gesd(None), Method::Gesd(Some(n)),
        ] {
            for f in [None, Some(p), Some(0.3), Some(0.0)] {
                if let Ok(r) = is_outlier(&x, h, f, t, c) {
                    assert_eq!(r.flags.len(), n);
                    assert!(x.iter().zip(&r.flags).all(|(v, f)| !(v.is_nan() && *f)));
                    let th = Thresholds { lower: &r.lower, upper: &r.upper, center: r.center.as_deref() };
                    for f in [
                        Fill::Value(p), Fill::Center, Fill::Clip, Fill::Previous, Fill::Next, Fill::Nearest, Fill::Linear,
                        Fill::Spline, Fill::Pchip, Fill::Makima,
                    ] {
                        let _ = fill_outliers(&x, &r.flags, Some(th), f, t);
                    }
                }
            }
        }
        let _ = (gesd_table(&x, n, p, c), t_two_sided(p, q), t_upper_quantile(p, q), grubbs_critical(n, p));
        let m = [1, 2, 3][g.below(3)];
        let (b, cm) = (g.vec(m), g.vec(m * m));
        for h in [Weighting::None, Weighting::Weights(&b), Weighting::Covariance { c: &cm, orthogonal: round % 2 == 0 }] {
            let _ = lscov(&x, m, n / m, &b, 1, h, c);
        }
        for continuous in [false, true] {
            let _ = detrend(&x, Trend { degree: g.below(5), breaks: &y, continuous }, t, nan, c);
            let _ = detrend(&x, Trend { degree: 40, breaks: &[p.clamp(-9.0, 9.0), 1.5, 2.5], continuous }, t, nan, c);
        }
    }
}

#[test]
fn more_than_the_memory_is_an_error() {
    let c = Cancel::NEVER;
    let big = usize::MAX;
    // (a matrix without elements, whose other size can be anything)
    for m in [big, 1 << (usize::BITS - 2)] {
        assert!(matches!(lscov(&[], m, 0, &[], 0, Weighting::None, c), Err(Error::TooLarge(_))));
    }
    let s = lscov(&[], 3, 0, &[], 0, Weighting::None, c).unwrap();
    assert_eq!((s.x, s.std_err, s.mse, s.covariance, s.rank, s.used), (vec![], vec![], vec![], None, 0, vec![]));
    assert!(matches!(lscov(&[], 1, 0, &[1.0], 1, Weighting::Covariance { c: &[], orthogonal: false }, c), Err(Error::Shape(_))));
}

#[test]
fn work_is_interruptible() {
    use std::cell::Cell;
    // (how often a call asks; then it must stop at the first and at the last of these questions)
    fn asks(f: &dyn Fn(Cancel) -> Option<Error>) -> usize {
        let count = Cell::new(0);
        assert_eq!(f(Cancel::new(&|| {
            count.set(count.get() + 1);
            false
        })), None);
        let n = count.get();
        for stop in [1, n] {
            let left = Cell::new(stop);
            let r = f(Cancel::new(&|| {
                left.set(left.get() - 1);
                left.get() == 0
            }));
            assert_eq!(r, Some(Error::Cancelled), "question {stop} of {n}");
        }
        n
    }
    let mut g = Gen(5);
    let x: Vec<f64> = (0..200_000).map(|_| (g.next() >> 11) as f64 / 9007199254740992.0).collect();
    // (sorting: 4 runs, then 2 pairs of runs, then all)
    assert!(asks(&|c| is_outlier(&x, Method::Quartiles, None, None, c).err()) >= 7);
    // (the tree of moments, before the first step of the test)
    assert!(asks(&|c| gesd_table(&x, 1, 0.05, c).err()) > 200);
    // (sorting the rows)
    assert!(asks(&|c| lscov(&x, 200_000, 1, &x, 1, Weighting::None, c).err()) >= 9);
    // (sorting the breakpoints; the one piece asks once)
    let t = Trend { degree: 0, breaks: &x, continuous: false };
    assert!(asks(&|c| detrend(&[1.0, 2.0], Trend { breaks: &[], ..t }, Some(&[0.0, 1.0]), NanFlag::Include, c).err()) < 9);
    assert!(asks(&|c| detrend(&[1.0, 2.0], t, Some(&[0.0, 1.0]), NanFlag::Include, c).err()) >= 7);
    // (300 columns are 600 steps of two factorizations; the inverse, the covariance and the sums beside them)
    let (a, b) = (&x[..90_000], &x[90_000..90_300]);
    assert!(asks(&|c| lscov(a, 300, 300, b, 1, Weighting::None, c).err()) > 650);
}

/// The merging sort against the library's, on lengths about its runs of 2^16.
#[test]
fn long_sorts() {
    let mut g = Gen(9);
    for n in [65535, 65536, 65537, 200_001] {
        let x: Vec<f64> = (0..n).map(|_| (g.next() % 5000) as f64).collect();
        let mut s = x.clone();
        s.sort_by(f64::total_cmp);
        // (the k-th value is the (k - 1/2)/n quantile, and between two of them the line)
        let at = |p: f64| {
            let h = (n as f64 * p / 100.0 - 0.5).clamp(0.0, (n - 1) as f64);
            let (a, b) = (s[h.floor() as usize], s[h.ceil() as usize]);
            a + h.fract() * (b - a)
        };
        for k in 0..8 {
            let (p, q) = (f64::from(k) * 6.25, 100.0 - f64::from(k) * 6.25);
            let o = is_outlier(&x, Method::Percentiles(p, q), None, None, Cancel::NEVER).unwrap();
            assert!((o.lower[0] - at(p)).abs() < 1e-9 && (o.upper[0] - at(q)).abs() < 1e-9);
        }
    }
}

#[test]
fn cancel_stops() {
    let ask = || true;
    let c = Cancel::new(&ask);
    let x: Vec<f64> = (0..50).map(f64::from).collect();
    let stop = Err(Error::Cancelled);
    assert_eq!(movmad(&x, Window::Length(3.0), NanFlag::Omit, Endpoints::Shrink, None, c), stop);
    assert_eq!(movmean_std(&x, Window::Length(3.0), NanFlag::Omit, None, c).map(|_| ()), Err(Error::Cancelled));
    assert_eq!(gesd_table(&x, 3, 0.05, c).map(|_| ()), Err(Error::Cancelled));
    assert_eq!(is_outlier(&x, Method::Grubbs, None, None, c).map(|_| ()), Err(Error::Cancelled));
    assert_eq!(lscov(&x, 25, 2, &x[..25], 1, Weighting::None, c).map(|_| ()), Err(Error::Cancelled));
    let t = Trend { degree: 1, breaks: &[], continuous: true };
    assert_eq!(detrend(&x, t, None, NanFlag::Include, c), stop);
    // (asked, and not told to stop)
    let go = || false;
    assert!(detrend(&x, t, None, NanFlag::Include, Cancel::new(&go)).is_ok());
}
