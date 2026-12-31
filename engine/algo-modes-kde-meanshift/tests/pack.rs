use kde_meanshift::*;
use std::cell::Cell;

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn f(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }
    /// Roughly normal.
    fn g(&mut self) -> f64 {
        (0..12).map(|_| self.f()).sum::<f64>() - 6.0
    }
    fn points(&mut self, n: usize, d: usize) -> Vec<f64> {
        (0..n * d).map(|_| self.g()).collect()
    }
}

fn overlap(a: &Density, b: &Density) -> bool {
    a.log_lo <= b.log_hi && b.log_lo <= a.log_hi
}

#[test]
fn errors_are_values() {
    let k = |x: &[f64], d, w: Option<&[f64]>, h| Kde::new(x, d, w, Kernel::Gaussian, h, &never).err();
    assert_eq!(k(&[], 1, None, 1.0), Some(Error::Empty));
    assert_eq!(k(&[1.0], 0, None, 1.0), Some(Error::Shape));
    assert_eq!(k(&[1.0; 3], 2, None, 1.0), Some(Error::Shape));
    assert_eq!(k(&[f64::NAN], 1, None, 1.0), Some(Error::NotFinite));
    assert_eq!(k(&[f64::INFINITY], 1, None, 1.0), Some(Error::NotFinite));
    assert_eq!(k(&[1e300], 1, None, 1.0), Some(Error::Range));
    for h in [0.0, -1.0, f64::NAN] {
        assert_eq!(k(&[1.0], 1, None, h), Some(Error::BadBandwidth));
        assert_eq!(mean_shift(&[1.0], 1, h, &FlatOptions::default(), &never).err(), Some(Error::BadBandwidth));
    }
    for h in [f64::INFINITY, 1e-300, 1e300, 5e-324] {
        assert_eq!(k(&[1.0], 1, None, h), Some(Error::Range));
    }
    assert_eq!(k(&[1.0], 1, Some(&[-1.0]), 1.0), Some(Error::BadWeight));
    assert_eq!(k(&[1.0], 1, Some(&[f64::NAN]), 1.0), Some(Error::BadWeight));
    assert_eq!(k(&[1.0], 1, Some(&[0.0]), 1.0), Some(Error::ZeroWeight));
    assert_eq!(k(&[1.0], 1, Some(&[1.0, 1.0]), 1.0), Some(Error::Shape));
    assert_eq!(k(&[1.0, 2.0], 1, Some(&[1e-300, 1e300]), 1.0), Some(Error::BadWeight));
    let m = Kde::new(&[1.0], 1, None, Kernel::Linear, 1.0, &never).unwrap();
    assert_eq!(m.eval(&[1.0, 2.0], 0.0, 0.0, &never).err(), Some(Error::Shape));
    assert_eq!(m.eval(&[f64::NAN], 0.0, 0.0, &never).err(), Some(Error::NotFinite));
    assert_eq!(m.eval(&[1.0], -1.0, 0.0, &never).err(), Some(Error::BadTolerance));
    assert_eq!(m.eval(&[1.0], 0.0, f64::NAN, &never).err(), Some(Error::BadTolerance));
    assert_eq!(m.sample(&[0.5], &[0.0], &never).err(), Some(Error::Unsupported));
    let m = Kde::new(&[1.0], 1, None, Kernel::Tophat, 1.0, &never).unwrap();
    assert_eq!(m.sample(&[1.0], &[0.0], &never).err(), Some(Error::BadParameter));
    assert_eq!(m.sample(&[0.5], &[], &never).err(), Some(Error::Shape));
    assert_eq!(m.sample(&[0.5], &[0.0], &never).unwrap(), [1.0]);
    let o = FlatOptions { seeds: Seeds::Given(&[10.0]), ..Default::default() };
    assert_eq!(mean_shift(&[1.0], 1, 1.0, &o, &never).err(), Some(Error::NoSeedReached));
    let o = FlatOptions { seeds: Seeds::Bins(3), ..Default::default() };
    assert_eq!(mean_shift(&[1.0, 9.0], 1, 1.0, &o, &never).err(), Some(Error::NoSeedReached));
    assert_eq!(bin_seeds(&[1.0], 1, 1.0, 0, &never).err(), Some(Error::BadParameter));
    assert_eq!(estimate_bandwidth(&[1.0], 1, 1.5, &never).err(), Some(Error::BadParameter));
    assert_eq!(loo_grid(&[1.0], 1, None, Kernel::Linear, &[1.0], &never).err(), Some(Error::ZeroWeight));
    assert!(scott(0, 1).is_nan() && silverman(1, 0).is_nan() && norm_const(Kernel::Cosine, 0).is_nan());
}

/// No panic, and ordered bounds, for wild but formally valid or invalid input.
#[test]
fn wild_input() {
    let mut r = Rng(77);
    let vals = [
        0.0, -0.0, 1.0, -1.0, 5e-324, 1e-310, 1e-150, 1e150, -1e290, 1e298, 1e308, f64::NAN,
        f64::INFINITY, 0.1, 0.30000000000000004, 1.0 + f64::EPSILON,
    ];
    let mut fine = 0;
    for round in 0..30000 {
        let good = if round % 4 == 0 { vals.len() } else { 10 };
        let d = 1 + r.below(3);
        let n = r.below(if round % 50 == 0 { 100 } else { 6 });
        let mut pick = |k: usize| -> Vec<f64> {
            (0..k).map(|_| if good == 10 && r.f() < 0.5 { r.g() } else { vals[r.below(good)] }).collect()
        };
        let (x, q, w, p) = (pick(n * d), pick(d), pick(n), pick(4));
        let w: Vec<f64> = if good == 10 { w.iter().map(|w| w.abs()).collect() } else { w };
        let w = if round % 3 == 0 { Some(&w[..]) } else { None };
        let h = p[0].abs();
        let kernel = Kernel::ALL[round % 6];
        if let Ok(m) = Kde::new(&x, d, w, kernel, h, &never) {
            if let Ok(f) = m.eval(&q, p[1], p[2], &never) {
                fine += 1;
                assert!(f.log_lo <= f.log_density && f.log_density <= f.log_hi, "{f:?}");
                assert!(0.0 <= f.lo && f.lo <= f.hi, "{f:?}");
            }
            let _ = m.sample(&[0.0, 0.5], &[q.clone(), q.clone()].concat(), &never);
        }
        if let Ok(l) = loo_grid(&x, d, w, kernel, &[h, p[1].abs()], &never) {
            for i in 0..2 {
                assert!(l.lo[i] <= l.score[i] && l.score[i] <= l.hi[i], "{l:?}");
            }
        }
        let _ = estimate_bandwidth(&x, d, r.f(), &never);
        let seeds = [Seeds::All, Seeds::Given(&q), Seeds::Bins(1)][round % 3];
        let o = FlatOptions { seeds, cluster_all: round % 2 == 0, max_iter: 50 };
        if let Ok(m) = mean_shift(&x, d, h, &o, &never) {
            assert!(m.labels.iter().all(|&l| l >= -1 && l < m.counts.len() as i64));
            assert!(m.modes.iter().all(|x| x.is_finite()));
        }
        let o = GaussOptions { seeds, max_iter: 50, ..Default::default() };
        if let Ok(m) = mean_shift_gauss(&x, d, h, &o, &never) {
            assert!(m.modes.iter().all(|x| x.is_finite()));
        }
    }
    assert!(fine > 5000, "{fine}");
}

#[test]
fn scaling_repetition_translation() {
    let mut r = Rng(5);
    for round in 0..120 {
        let d = 1 + round % 4;
        let kernel = Kernel::ALL[round % 6];
        let x = r.points(200, d);
        let q = r.points(1, d);
        let h = 0.5 + r.f();
        let a = Kde::new(&x, d, None, kernel, h, &never).unwrap().eval(&q, 0.0, 0.0, &never).unwrap();
        // f_(ch)(cq; cX) = c^-d f_h(q; X), exactly for a power of two
        let c = 2f64.powi(37);
        let by = |v: &[f64]| v.iter().map(|x| x * c).collect::<Vec<_>>();
        let b = Kde::new(&by(&x), d, None, kernel, h * c, &never).unwrap().eval(&by(&q), 0.0, 0.0, &never).unwrap();
        assert!(b.lo * c.powi(d as i32) <= a.hi && a.lo <= b.hi * c.powi(d as i32));
        // integer weights are repetitions
        let w: Vec<f64> = (0..200).map(|_| r.below(4) as f64).collect();
        let mut y = Vec::new();
        for (row, &k) in x.chunks(d).zip(&w) {
            for _ in 0..k as usize {
                y.extend_from_slice(row);
            }
        }
        for rtol in [0.0, 1e-3] {
            let a = Kde::new(&x, d, Some(&w), kernel, h, &never).unwrap().eval(&q, 0.0, rtol, &never).unwrap();
            let b = Kde::new(&y, d, None, kernel, h, &never).unwrap().eval(&q, 0.0, 0.0, &never).unwrap();
            assert!(overlap(&a, &b), "{a:?} {b:?}");
        }
    }
    // points on a grid of 2^-10 moved by an integer: every step is the same up to rounding of the means
    let x: Vec<f64> = (0..600).map(|i| ((r.g() + 8.0 * (i % 4 / 2) as f64) * 1024.0).round() / 1024.0).collect();
    let y: Vec<f64> = x.iter().map(|x| x + 64.0).collect();
    let a = mean_shift(&x, 2, 1.5, &FlatOptions::default(), &never).unwrap();
    let b = mean_shift(&y, 2, 1.5, &FlatOptions::default(), &never).unwrap();
    assert_eq!(a.labels, b.labels);
    assert_eq!(a.counts, b.counts);
    assert!(a.modes.iter().zip(&b.modes).all(|(p, q)| (p + 64.0 - q).abs() < 1e-12));
}

#[test]
fn order_does_not_matter_and_blobs() {
    let mut r = Rng(9);
    let n = 3000;
    let mut rows: Vec<[f64; 2]> =
        (0..n).map(|i| [r.g() * 0.3 + 50.0 * (i % 2) as f64, r.g() * 0.3]).collect();
    let run = |rows: &[[f64; 2]]| {
        mean_shift(&rows.concat(), 2, 2.0, &FlatOptions::default(), &never).unwrap()
    };
    let a = run(&rows);
    assert_eq!(a.counts.len(), 2);
    assert_eq!(a.unconverged, 0);
    for (i, &l) in a.labels.iter().enumerate() {
        assert_eq!(l, a.labels[i % 2]);
    }
    rows.reverse();
    let b = run(&rows);
    assert_eq!(a.counts, b.counts);
    assert!(a.modes.iter().zip(&b.modes).all(|(p, q)| (p - q).abs() < 1e-13));
    let g = mean_shift_gauss(&rows.concat()[..600], 2, 0.8, &GaussOptions::default(), &never).unwrap();
    assert_eq!(g.log_density.len(), 2);
}

/// Every point its own mode, all equal points, long thin data: no quadratic blow-up.
#[test]
fn degenerate_shapes() {
    let n = 20000;
    let line: Vec<f64> = (0..n).map(|i| i as f64).collect();
    let m = mean_shift(&line, 1, 0.25, &FlatOptions::default(), &never).unwrap();
    assert_eq!(m.counts.len(), n);
    // equal counts: larger coordinates first
    assert_eq!(m.modes[0], (n - 1) as f64);
    let same = vec![0.1; n * 3];
    let m = mean_shift(&same, 3, 0.25, &FlatOptions::default(), &never).unwrap();
    assert_eq!((m.modes, m.counts, m.iterations), (vec![0.1; 3], vec![n], 0));
    assert_eq!(estimate_bandwidth(&same, 3, 0.3, &never), Ok(0.0));
    // a point exactly at distance h: inside the flat window, outside the kernels
    let m = mean_shift(&[0.0, 2.0], 1, 2.0, &FlatOptions::default(), &never).unwrap();
    assert_eq!((m.modes, m.counts, m.labels), (vec![1.0], vec![2], vec![0, 0]));
    let k = Kde::new(&[0.0], 1, None, Kernel::Tophat, 2.0, &never).unwrap();
    assert_eq!(k.eval(&[2.0], 0.0, 0.0, &never).unwrap().hi, 0.0);
    assert!(k.eval(&[2f64.next_down()], 0.0, 0.0, &never).unwrap().lo > 0.2499);
}

/// Bandwidth estimate against sorting all distances.
#[test]
fn bandwidth_by_sorting() {
    let mut r = Rng(31);
    for round in 0..40 {
        let d = 1 + round % 4;
        let n = [1, 2, 33, 300][round % 4 ^ (round / 4 % 4)];
        let x: Vec<f64> = r.points(n, d).iter().map(|x| if round % 3 == 0 { x.round() } else { *x }).collect();
        let quantile = r.f();
        let k = ((n as f64 * quantile) as usize).max(1);
        let mut sum = 0.0;
        for p in x.chunks(d) {
            let mut v: Vec<f64> = x
                .chunks(d)
                .map(|q| p.iter().zip(q).map(|(a, b)| (a - b) * (a - b)).sum::<f64>().sqrt())
                .collect();
            v.sort_by(f64::total_cmp);
            sum += v[k - 1];
        }
        let h = estimate_bandwidth(&x, d, quantile, &never).unwrap();
        assert!((h - sum / n as f64).abs() <= 1e-13 * h, "{h} {}", sum / n as f64);
    }
}

#[test]
fn cancel_everywhere() {
    let mut r = Rng(3);
    let x = r.points(20000, 2);
    let stop_after = |k: u32| {
        let c = Cell::new(0);
        move || {
            c.set(c.get() + 1);
            c.get() > k
        }
    };
    for k in [0, 3, 40] {
        let c = Some(Error::Cancelled);
        assert_eq!(mean_shift(&x, 2, 1.0, &FlatOptions::default(), &stop_after(k)).err(), c);
        assert_eq!(mean_shift_gauss(&x, 2, 1.0, &GaussOptions::default(), &stop_after(k)).err(), c);
        assert_eq!(estimate_bandwidth(&x, 2, 0.3, &stop_after(k)).err(), c);
        assert_eq!(loo_grid(&x, 2, None, Kernel::Gaussian, &[1.0], &stop_after(k)).err(), c);
    }
    let m = Kde::new(&x, 2, None, Kernel::Gaussian, 1.0, &never).unwrap();
    assert_eq!(m.eval(&[0.0, 0.0], 0.0, 0.0, &stop_after(1)).err(), Some(Error::Cancelled));
    assert_eq!(bin_seeds(&x, 2, 1.0, 1, &stop_after(0)).err(), Some(Error::Cancelled));
    let m = Kde::new(&x, 2, None, Kernel::Tophat, 1.0, &never).unwrap();
    let z = vec![1.0; 40000];
    assert_eq!(m.sample(&z[..20000].iter().map(|_| 0.5).collect::<Vec<_>>(), &z, &stop_after(5)).err(), Some(Error::Cancelled));
}

/// Work that never opens a leaf asks too: the count of questions grows with the queries or seeds.
#[test]
fn cheap_work_asks() {
    let x: Vec<f64> = (0..1000).map(|i| i as f64 / 1000.0).collect();
    let asked = Cell::new(0);
    let count = || {
        asked.set(asked.get() + 1);
        false
    };
    let n = 40_000;
    let least = n / 4096;
    // far outside; inside a window that holds everything; a loose tolerance
    for (q, h, atol) in [(100.0, 0.1, 0.0), (0.5, 9.0, 0.0), (0.5, 0.1, 1e9)] {
        for kernel in Kernel::ALL {
            let m = Kde::new(&x, 1, None, kernel, h, &never).unwrap();
            asked.set(0);
            m.eval_many(&vec![q; n], atol, 0.0, &count).unwrap();
            assert!(asked.get() >= least, "{kernel:?} {q} {h}: {}", asked.get());
            let stop = || true;
            assert_eq!(m.eval_many(&[q], atol, 0.0, &stop).err(), Some(Error::Cancelled));
        }
    }
    // seeds that reach nothing, and seeds whose window is the whole tree
    for far in [100.0, 0.5] {
        let mut s = vec![far; n];
        s[0] = 0.5;
        let ask = |s: &[f64]| {
            asked.set(0);
            mean_shift(&x, 1, 9.0, &FlatOptions { seeds: Seeds::Given(s), ..Default::default() }, &count).unwrap();
            asked.get()
        };
        // beyond what one seed, the tree and the labels need
        let (one, all) = (ask(&s[..1]), ask(&s));
        assert!(all >= one + least, "{far}: {one} {all}");
    }
}

/// The flag speaks of the returned lo and hi.
#[test]
fn tolerance_flag() {
    let eval = |k, d: usize, h, q: f64, atol, rtol| {
        let mut p = vec![0.0; d];
        p[0] = q;
        Kde::new(&vec![0.0; d], d, None, k, h, &never).unwrap().eval(&p, atol, rtol, &never).unwrap()
    };
    let g = Kernel::Gaussian;
    assert!(!eval(g, 1, 1.0, 1.0, 0.0, 5.890000000000001e-14).tolerance_met);
    assert!(eval(g, 1, 1.0, 1.0, 0.0, 1e-13).tolerance_met);
    assert!(eval(g, 1, 1.0, 38.0, 0.0, 1e-3).tolerance_met);
    assert!(!eval(g, 1, 1.0, 40.0, 0.0, 1e-3).tolerance_met);
    assert!(!eval(g, 1, 1.0, 100.0, 0.0, 1e-3).tolerance_met);
    assert!(!eval(Kernel::Tophat, 2, 1e-200, 0.0, 0.0, 1e-3).tolerance_met);
    assert!(!eval(Kernel::Tophat, 2, 1e-200, 0.0, 0.0, 5.0).tolerance_met);
    for q in [100.0, 2000.0, 1e200] {
        let f = eval(g, 1, 1.0, q, 1e-320, 0.0);
        assert!(f.tolerance_met && f.hi - f.lo <= 1e-320, "{f:?}");
    }
    let mut met = 0;
    for kernel in Kernel::ALL {
        for d in [1, 2, 5] {
            for i in 0..2000 {
                let tol = 1e-14 + 1e-16 * i as f64;
                for (atol, rtol) in [(0.0, tol), (tol, 0.0)] {
                    let f = eval(kernel, d, 1.0, 0.5, atol, rtol);
                    if f.tolerance_met {
                        met += 1;
                        assert!(f.hi - f.lo <= (atol + rtol * f.hi) * (1.0 + 1e-15), "{kernel:?} {d} {tol} {f:?}");
                    }
                }
            }
        }
    }
    assert!(met > 20000, "{met}");
}

#[test]
fn bandwidth_of_tiny_data() {
    for x in [1e-300, 2f64.powi(-1022), 2f64.powi(-1023), 1e-309, 1e-310, 1e-312, 5e-324] {
        let h = estimate_bandwidth(&[0.0, x], 1, 1.0, &never).unwrap();
        assert!((h - x).abs() <= 1e-15 * x, "{x:e} {h:e}");
        let h = estimate_bandwidth(&[0.0, 0.0, x, 0.0], 2, 1.0, &never).unwrap();
        assert!((h - x).abs() <= 1e-15 * x, "{x:e} {h:e}");
    }
}

/// Bandwidths so small that the logarithms themselves leave the range of a double.
#[test]
fn loo_far_below_every_double() {
    let x = [0.0, 1.0, 3.0, 7.0];
    for kernel in [Kernel::Gaussian, Kernel::Exponential] {
        let grid = [1e-280, 1e-200, 1e-154, 1e-100, 1e-60, 0.5];
        for h in grid {
            let l = loo_grid(&x, 1, None, kernel, &[h], &never).unwrap();
            assert!(l.lo[0] <= l.score[0] && l.score[0] <= l.hi[0], "{h} {l:?}");
            // 4 points, each at a distance of at least 1: the exponents are at least 1/(2h)
            assert!(l.hi[0] <= 0.0 && (h > 1e-155 || l.hi[0] < -1e149), "{h} {l:?}");
            assert_eq!(l.best.is_none(), l.score[0] == f64::NEG_INFINITY);
        }
        assert_eq!(loo_grid(&x, 1, None, kernel, &grid, &never).unwrap().best, Some(5));
    }
    let l = loo_grid(&x, 1, None, Kernel::Gaussian, &[1e-200], &never).unwrap();
    assert_eq!((l.score[0], l.best), (f64::NEG_INFINITY, None));
}

/// A seed far from all points still goes to the right blob.
#[test]
fn gauss_far_seeds() {
    let x = [-10.0, 0.0, 10.0, 0.0];
    for y in [30.0, 44.0, 45.0, 1e4, 1e8, 1e9, 1e10, 1e20, 1e70] {
        for (sx, sy) in [(1.0, y), (1.0, -y), (-1.0, y)] {
            let o = GaussOptions { seeds: Seeds::Given(&[sx, sy]), ..Default::default() };
            let g = mean_shift_gauss(&x, 2, 1.0, &o, &never).unwrap();
            assert!((g.modes[0] - 10.0 * sx).abs() < 1e-6 && g.modes[1].abs() < 1e-6, "{y} {g:?}");
            assert!((g.log_density[0] + 2.531024246969).abs() < 1e-9, "{g:?}");
            // one move only: the mean itself, 10 tanh(10)
            let g = mean_shift_gauss(&x, 2, 1.0, &GaussOptions { max_iter: 1, ..o }, &never).unwrap();
            assert!((g.modes[0].abs() - 10.0 * 10f64.tanh()).abs() < 1e-9, "{y} {g:?}");
        }
    }
    // the same in other units
    for e in [-900, 900] {
        let s = 2f64.powi(e);
        let by: Vec<f64> = x.iter().map(|x| x * s).collect();
        let o = GaussOptions { seeds: Seeds::Given(&[s, 1e9 * s]), ..Default::default() };
        let g = mean_shift_gauss(&by, 2, s, &o, &never).unwrap();
        assert!((g.modes[0] / s - 10.0).abs() < 1e-6, "{g:?}");
    }
}

/// Points of weight 0 at a distance that overflows in units of h do not disturb a seed.
#[test]
fn gauss_far_points() {
    let g = mean_shift_gauss(&[0.0, 1e298], 1, 1e-20, &GaussOptions::default(), &never).unwrap();
    assert_eq!((g.modes, g.labels), (vec![1e298, 0.0], vec![1, 0]));
}

#[test]
fn samples_of_huge_normals() {
    let t = Kde::new(&[1.0, 2.0], 2, None, Kernel::Tophat, 1.0, &never).unwrap();
    let s = t.sample(&[0.5], &[1.7e308, 1.7e308], &never).unwrap();
    assert!((s[0] - 1.0 - 0.5f64.sqrt()).abs() < 1e-15 && (s[1] - 2.0 - 0.5f64.sqrt()).abs() < 1e-15, "{s:?}");
    let g = Kde::new(&[1.0], 1, None, Kernel::Gaussian, 1e290, &never).unwrap();
    assert_eq!(g.sample(&[0.5], &[1e300], &never).err(), Some(Error::Range));
}

#[test]
fn fmath_never_panics() {
    use fmath::*;
    let wild = [0.0, -1.0, 1e300, -1e300, 5e-324, f64::NAN, f64::INFINITY, f64::NEG_INFINITY];
    let mut all: Vec<Scaled> = wild.iter().map(|&x| Scaled::new(x)).collect();
    all.extend(wild.iter().map(|&x| exp_neg_scaled(x)));
    all.extend([i64::MIN, i64::MAX].map(|e| Scaled { m: 1.0, e }));
    for &a in &all {
        for &b in &all {
            for c in [a.mul(b), a.div(b)] {
                let _ = (c.value(), c.below(), c.above(), ln(c));
            }
        }
        let _ = pow2(a.e);
    }
    for x in wild {
        let _ = (exp_neg(x), cos_half_pi(x), Dd::from(x).add(Dd::from(1.0)).div_count(0), Dd::from(x).div_count(usize::MAX));
    }
    assert_eq!(exp_neg_scaled(-1e300).value(), f64::INFINITY);
}

/// Distances whose squares overflow in units of h, and many of them: right labels, and quickly.
#[test]
fn labels_far_beyond_h() {
    let o = FlatOptions { seeds: Seeds::Given(&[0.0, 1e280]), ..Default::default() };
    let x = [0.0, 1e280, -3e280, 0.4e280, 0.6e280];
    let m = mean_shift(&x, 1, 1e-250, &o, &never).unwrap();
    assert_eq!(m.modes, [1e280, 0.0]);
    assert_eq!(m.labels, [1, 0, 1, 1, 0]);
    let o = FlatOptions { cluster_all: false, ..o };
    assert_eq!(mean_shift(&x, 1, 1e-250, &o, &never).unwrap().labels, [1, 0, -1, -1, -1]);
    let mut x: Vec<f64> = (0..4000).map(|i| i as f64).collect();
    let seeds = x.clone();
    x.extend((0..20000).map(|i| 1e6 + i as f64));
    let o = FlatOptions { seeds: Seeds::Given(&seeds), ..Default::default() };
    let m = mean_shift(&x, 1, 1e-200, &o, &never).unwrap();
    assert!(m.labels[4000..].iter().all(|&l| m.modes[l as usize] == 3999.0));
}

/// 16 x 16 points, row by row, at the doubles nearest to whole tenths.
fn tenths() -> Vec<f64> {
    (0..256).flat_map(|i| [(i / 16) as f64 / 10.0, (i % 16) as f64 / 10.0]).collect()
}

/// |p - q| against h in whole numbers: a double from 2^-4 to 8, or 0, is a whole multiple of 2^-57.
fn against(p: &[f64], q: &[f64], h: f64) -> std::cmp::Ordering {
    let whole = |x: f64| {
        let y = x * 2f64.powi(57);
        assert!(y.fract() == 0.0 && x < 8.0);
        y as i128
    };
    let square: i128 = p.iter().zip(q).map(|(&a, &b)| (whole(a) - whole(b)).pow(2)).sum();
    square.cmp(&whole(h).pow(2))
}

const WIDTHS: [f64; 6] = [0.1, 0.2, 0.3, 0.5, 0.7, 1.0];

/// Points at the edge of the kernel, up to the rounding of the tenths: tophat counts those with |x - q| < h.
#[test]
fn tophat_edge_on_a_lattice() {
    let x = tenths();
    let mut edge = 0;
    for h in WIDTHS {
        let k = Kde::new(&x, 2, None, Kernel::Tophat, h, &never).unwrap();
        for q in x.chunks(2) {
            let right = x.chunks(2).filter(|p| against(p, q, h).is_lt()).count();
            edge += x.chunks(2).filter(|p| (((p[0] - q[0]).powi(2) + (p[1] - q[1]).powi(2)) / (h * h) - 1.0).abs() < 1e-14).count();
            let got = k.eval(q, 0.0, 0.0, &never).unwrap().log_density.exp() * 256.0 * std::f64::consts::PI * h * h;
            assert!((got - right as f64).abs() < 1e-6, "h {h} q {q:?}: {got}, right: {right}");
        }
    }
    assert!(edge > 1000, "{edge}");
}

/// The flat window has |x - m| <= h, also for points in other boxes of the tree than m: tenths, and whole numbers, where the edge is met exactly.
#[test]
fn window_edge_on_a_lattice() {
    let x = tenths();
    let y: Vec<f64> = (0..256).flat_map(|i| [(i / 16) as f64, (i % 16) as f64]).collect();
    let count = |x: &[f64], q: &[f64], h: f64| {
        let o = FlatOptions { seeds: Seeds::Given(q), max_iter: 0, cluster_all: true };
        mean_shift(x, 2, h, &o, &never).unwrap().counts
    };
    for h in WIDTHS {
        for q in x.chunks(2) {
            let right = x.chunks(2).filter(|p| against(p, q, h).is_le()).count();
            assert_eq!(count(&x, q, h), [right], "h {h} q {q:?}");
        }
    }
    for h in [1, 2, 5] {
        for q in 0..256i32 {
            let right = (0..256).filter(|p| (p / 16 - q / 16).pow(2) + (p % 16 - q % 16).pow(2) <= h * h).count();
            assert_eq!(count(&y, &y[2 * q as usize..][..2], h as f64), [right], "whole numbers, h {h} point {q}");
        }
    }
}

/// 201 modes at the even numbers, so in many boxes of the tree, and a point at the exact middle of each two neighbours: its label is the smaller
/// index. Modes of more points come first, and the second pass turns the sizes round: each middle has the winner once below and once above it.
#[test]
fn middle_of_two_modes() {
    let mut winners = [0; 2];
    for turned in [false, true] {
        let mut x: Vec<f64> = (0..200).map(|i| (2 * i + 1) as f64).collect();
        for i in 0..201 {
            x.extend(vec![(2 * i) as f64; if turned { 3 - i % 3 } else { 1 + i % 3 }]);
        }
        let seeds: Vec<f64> = (0..201).map(|i| (2 * i) as f64).collect();
        let r = mean_shift(&x, 1, 0.25, &FlatOptions { seeds: Seeds::Given(&seeds), ..Default::default() }, &never).unwrap();
        let mut sorted = r.modes.clone();
        sorted.sort_by(f64::total_cmp);
        assert_eq!(sorted, seeds);
        for (p, &label) in x.iter().zip(&r.labels) {
            let right = (0..201).min_by(|&a, &b| (r.modes[a] - p).abs().total_cmp(&(r.modes[b] - p).abs()).then(a.cmp(&b))).unwrap();
            assert_eq!(label, right as i64, "point {p}");
            if p % 2.0 == 1.0 {
                winners[usize::from(r.modes[right] > *p)] += 1;
            }
        }
    }
    assert_eq!(winners, [200, 200]);
}
