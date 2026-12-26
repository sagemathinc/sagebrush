//! Every public function against numbers of an independent calculation: mpmath with 50 digits and rational
//! arithmetic (check/fixed.py writes tests/fixed/mod.rs and never runs the program).
mod fixed;
use fixed::*;
use kde_meanshift::*;
use std::cell::Cell;

const U: f64 = fmath::U;

#[track_caller]
fn near(a: f64, b: f64, eps: f64) {
    assert!(a == b || (a - b).abs() <= eps * b.abs().max(1e-300), "{a:e} is not {b:e}");
}
#[track_caller]
fn all_near(a: &[f64], b: &[f64], eps: f64) {
    assert_eq!(a.len(), b.len());
    for (x, y) in a.iter().zip(b) {
        assert!((x - y).abs() <= eps, "{a:?} is not {b:?}");
    }
}
fn kernel(name: &str) -> Kernel {
    Kernel::from_name(name).unwrap()
}
fn weights(w: &[f64]) -> Option<&[f64]> {
    if w.is_empty() { None } else { Some(w) }
}
fn seeds<'a>(how: &str, count: usize, given: &'a [f64]) -> Seeds<'a> {
    match how {
        "all" => Seeds::All,
        "bins" => Seeds::Bins(count),
        _ => Seeds::Given(given),
    }
}
/// The points of `cubic` in check/fixed.py.
fn cubic(n: u64) -> Vec<f64> {
    (0..n).map(|i| ((i * 619 % n).pow(3) / (n * n)) as f64 / 256.0).collect()
}

#[test]
fn names_and_limits() {
    let names = ["gaussian", "tophat", "epanechnikov", "exponential", "linear", "cosine"];
    assert_eq!(Kernel::ALL.map(Kernel::name), names);
    assert_eq!(Kernel::ALL.map(Kernel::bounded), [false, true, true, false, true, true]);
    assert_eq!(names.map(|s| Kernel::from_name(s).unwrap()), Kernel::ALL);
    assert_eq!(Kernel::from_name("Gaussian"), None);
    assert_eq!((MAX_DIM, MAX_POINTS), (1 << 26, (1 << 32) - 2));
    assert!(!never());
    let f = FlatOptions::default();
    assert!(matches!(f.seeds, Seeds::All) && f.max_iter == 300 && f.cluster_all);
    let g = GaussOptions::default();
    assert!(matches!(g.seeds, Seeds::All) && g.max_iter == 1000 && g.tol == 1e-6 && g.cluster_all);
    // one point more than the exact comparisons are made for; zeroed memory that is hardly touched
    let x = vec![0.0; MAX_DIM + 1];
    let e = Some(Error::Shape);
    assert_eq!(Kde::new(&x, x.len(), None, Kernel::Tophat, 1.0, &never).err(), e);
    assert_eq!(mean_shift(&x, x.len(), 1.0, &f, &never).err(), e);
    assert!(norm_const(Kernel::Tophat, x.len()).is_nan());
}

#[test]
fn error_texts() {
    use Error::*;
    let all = [
        (Empty, "no points"),
        (Shape, "lengths do not match, or the dimension is 0 or above 2^26"),
        (NotFinite, "a coordinate is not finite"),
        (Range, "a number is outside the supported range"),
        (BadBandwidth, "the bandwidth must be positive"),
        (BadWeight, "weights must be finite, nonnegative and of comparable size"),
        (ZeroWeight, "too few points of positive weight"),
        (BadTolerance, "tolerances must be nonnegative"),
        (BadParameter, "a parameter is outside its range"),
        (TooLarge, "too many points or not enough memory"),
        (NoSeedReached, "no point lies within the bandwidth of any seed"),
        (Unsupported, "not available for this kernel"),
        (Cancelled, "cancelled"),
    ];
    for (e, s) in all {
        assert_eq!(e.to_string(), s);
    }
}

#[test]
fn constants_and_rules() {
    for &(k, d, c) in CONST {
        near(norm_const(kernel(k), d), c, (4 * d + 40) as f64 * U);
    }
    for &(n, d, a, b) in RULES {
        near(scott(n, d), a, 4.0 * U);
        near(silverman(n, d), b, 4.0 * U);
    }
}

/// Every field of `Density`; the half widths of the bounds are those of the accounting in SPEC.md, to 4 percent.
#[test]
fn densities() {
    for &(k, d, h, x, w, q, n, f, lnf, width, log_width) in DENSITY {
        let m = Kde::new(x, d, weights(w), kernel(k), h, &never).unwrap();
        assert_eq!(m.dim(), d);
        let r = m.eval(q, 0.0, 0.0, &never).unwrap();
        assert_eq!(m.eval_many(&[q, q].concat(), 0.0, 0.0, &never).unwrap(), [r, r]);
        if f == 0.0 && lnf == f64::NEG_INFINITY {
            assert_eq!((r.lo, r.hi, r.log_lo, r.log_hi, r.log_density), (0.0, 0.0, lnf, lnf, lnf));
            assert!(r.tolerance_met && r.points <= n);
            continue;
        }
        assert_eq!(r.points, n, "{k} {d}");
        assert!(!r.tolerance_met);
        near(r.log_density, lnf, 40.0 * U);
        assert!(r.log_lo < lnf && lnf < r.log_hi, "{k} {d} {r:?}");
        let ok = |got: f64, want: f64, size: f64| {
            assert!((got / U - want).abs() <= 0.04 * want + 3.0 * size.max(1.0), "{k} {d}: {} {want}", got / U)
        };
        ok(lnf - r.log_lo, log_width, lnf.abs());
        ok(r.log_hi - lnf, log_width, lnf.abs());
        if f > 0.0 {
            assert!(r.lo < f && f < r.hi, "{k} {d} {r:?}");
            ok(1.0 - r.lo / f, width, 1.0);
            ok(r.hi / f - 1.0, width, 1.0);
        } else {
            assert_eq!((r.lo, r.hi), (0.0, 5e-324));
        }
    }
    let &(x, q, lnf) = &TAIL[0];
    let r = Kde::new(x, 5, None, Kernel::Gaussian, 0.3, &never).unwrap().eval(q, 0.0, 0.0, &never).unwrap();
    assert!(r.log_lo < lnf && lnf < r.log_hi);
    near(r.log_density, lnf, 4.0 * U);
}

/// The tree with tolerances: the truth is inside, the width is allowed, the flag is true, and work is saved.
#[test]
fn tolerances() {
    let x = cubic(1500);
    let mut wide = 0;
    for &(k, h, q, f) in BIG {
        let m = Kde::new(&x, 1, None, kernel(k), h, &never).unwrap();
        let direct = m.eval(&[q], 0.0, 0.0, &never).unwrap();
        assert!((direct.log_density - f.ln()).abs() < 1e-14);
        assert!(!direct.tolerance_met && direct.lo < f && f < direct.hi && direct.hi - direct.lo < 1e-12 * f);
        for (atol, rtol) in [(0.0, 0.2), (0.0, 0.03), (0.0, 1e-4), (0.05, 0.0), (0.004, 0.0), (0.01, 0.05)] {
            let r = m.eval(&[q], atol, rtol, &never).unwrap();
            assert!(r.tolerance_met && r.lo <= f && f <= r.hi, "{k} {h} {q} {atol} {rtol} {r:?}");
            assert!(r.hi - r.lo <= atol + rtol * r.lo && r.points <= direct.points);
            assert!(r.log_lo <= f.ln() && f.ln() <= r.log_hi);
            assert!((r.log_density - ((r.lo + r.hi) / 2.0).ln()).abs() < 1e-14);
            wide += usize::from(r.hi - r.lo > 0.5 * (atol + rtol * r.lo));
        }
        // everything is allowed: no kernel value is needed
        for (atol, rtol) in [(f64::INFINITY, 0.0), (1e9, 0.0)] {
            let r = m.eval(&[q], atol, rtol, &never).unwrap();
            assert!(r.points == 0 && r.tolerance_met && r.lo <= f && f <= r.hi);
        }
    }
    assert!(wide > 40, "{wide}");
}

#[test]
fn leave_one_out() {
    for &(k, d, x, w, grid, score, best) in LOO {
        let r = loo_grid(x, d, weights(w), kernel(k), grid, &never).unwrap();
        assert_eq!((r.best, r.separated), (Some(best), true));
        assert_eq!((r.score.len(), r.lo.len(), r.hi.len()), (4, 4, 4));
        for (i, &s) in score.iter().enumerate() {
            if s == f64::NEG_INFINITY {
                assert_eq!((r.score[i], r.lo[i], r.hi[i]), (s, s, s));
                continue;
            }
            near(r.score[i], s, 1e-14);
            assert!(r.lo[i] < s && s < r.hi[i] && r.hi[i] - r.lo[i] < 1e-11, "{k} {d} {r:?}");
        }
    }
    // Two points at distance 1, h = 1/100: each term is -5000 + ln(100) - ln(2 pi)/2, and its bounds are
    // (d+8)u t0 + 2u(|l|+|v|) + ... = 11u 5000 away; the sum adds 4u 5000: 150000 u in all, on both sides.
    let r = loo_grid(&[0.0, 1.0], 1, None, Kernel::Gaussian, &[0.01], &never).unwrap();
    let s = -9992.627536694433;
    near(r.score[0], s, 4.0 * U);
    for half in [s - r.lo[0], r.hi[0] - s] {
        // a double of this size is a multiple of 2^14 u
        assert!((half / U - 150000.0).abs() < 25000.0, "{}", half / U);
    }
    // equal scores: the first one, and not separated
    let r = loo_grid(&[0.0, 1.0], 1, None, Kernel::Gaussian, &[1.0, 1.0], &never).unwrap();
    assert_eq!((r.best, r.separated), (Some(0), false));
}

#[test]
fn samples() {
    for &(k, d, x, w, u, z, want) in SAMPLE {
        let m = Kde::new(x, d, weights(w), kernel(k), 0.5, &never).unwrap();
        all_near(&m.sample(u, z, &never).unwrap(), want, 4e-15);
    }
}

#[test]
fn bandwidth_and_bins() {
    for &(d, quantile, x, h) in BANDWIDTH {
        near(estimate_bandwidth(x, d, quantile, &never).unwrap(), h, 3.0 * U);
    }
    for &(d, h, c, x, want) in BINS {
        assert_eq!(bin_seeds(x, d, h, c, &never).unwrap(), want);
    }
}

/// Bit for bit: each mean is the exact mean rounded.
#[test]
fn flat_window() {
    for &(how, c, given, d, h, max_iter, cluster_all, x, modes, counts, labels, iterations, unconverged) in FLAT {
        let o = FlatOptions { seeds: seeds(how, c, given), max_iter, cluster_all };
        let r = mean_shift(x, d, h, &o, &never).unwrap();
        assert_eq!((&r.modes[..], &r.counts[..], &r.labels[..]), (modes, counts, labels));
        assert_eq!((r.iterations, r.unconverged), (iterations, unconverged));
    }
    let x = cubic(1500);
    for &(h, s, modes, counts, members, iterations) in FLAT_BIG {
        let o = FlatOptions { seeds: Seeds::Given(s), ..Default::default() };
        let r = mean_shift(&x, 1, h, &o, &never).unwrap();
        assert_eq!((&r.modes[..], &r.counts[..], r.iterations, r.unconverged), (modes, counts, iterations, 0));
        for (j, &k) in members.iter().enumerate() {
            assert_eq!(r.labels.iter().filter(|&&l| l == j as i64).count(), k);
        }
    }
}

#[test]
fn gaussian_window() {
    for &(how, c, given, d, h, max_iter, tol, cluster_all, x, modes, ln_f, shift, labels, iterations, unconverged) in GAUSS {
        let o = GaussOptions { seeds: seeds(how, c, given), max_iter, tol, cluster_all };
        let r = mean_shift_gauss(x, d, h, &o, &never).unwrap();
        all_near(&r.modes, modes, 2e-13);
        all_near(&r.log_density, ln_f, 1e-14);
        all_near(&r.shift, shift, 2e-13);
        assert_eq!((&r.labels[..], r.iterations, r.unconverged), (labels, iterations, unconverged));
    }
}

/// What SPEC.md says about empty lists and the ends of the parameter ranges.
#[test]
fn edges_of_the_parameters() {
    let x = [0.0, 1.0];
    let k = Kde::new(&x, 1, None, Kernel::Gaussian, 1.0, &never).unwrap();
    assert_eq!(k.eval_many(&[], 0.0, 0.0, &never), Ok(vec![]));
    assert_eq!(k.sample(&[], &[], &never), Ok(vec![]));
    let l = loo_grid(&x, 1, None, Kernel::Gaussian, &[], &never).unwrap();
    assert_eq!(l, Loo { score: vec![], lo: vec![], hi: vec![], best: None, separated: false });
    for v in [-0.1, 1.0, f64::NAN] {
        assert_eq!(k.sample(&[v], &[0.0], &never), Err(Error::BadParameter));
    }
    let (f, g) = (FlatOptions::default(), GaussOptions::default());
    for (s, e) in [(Seeds::Given(&[]), Error::NoSeedReached), (Seeds::Bins(0), Error::BadParameter)] {
        assert_eq!(mean_shift(&x, 1, 1.0, &FlatOptions { seeds: s, ..f }, &never), Err(e));
        assert_eq!(mean_shift_gauss(&x, 1, 1.0, &GaussOptions { seeds: s, ..g }, &never), Err(e));
    }
    // both tolerances may be infinite; the bounds still hold: f(1/2) = exp(-1/8)/sqrt(2 pi)
    let r = k.eval(&[0.5], 0.0, f64::INFINITY, &never).unwrap();
    assert!(r.tolerance_met && r.lo <= 0.3520653267642995 && 0.3520653267642995 <= r.hi);
}

/// Each function that takes a cancel function stops at the first question, and gives the same without one.
#[test]
fn cancel_at_once() {
    let x = cubic(1500);
    let asked = Cell::new(0);
    let stop = || {
        asked.set(asked.get() + 1);
        true
    };
    let k = Kde::new(&x, 1, None, Kernel::Tophat, 1.0, &never).unwrap();
    let all = [
        Kde::new(&x, 1, None, Kernel::Tophat, 1.0, &stop).err(),
        k.eval(&[1.0], 0.0, 0.0, &stop).err(),
        k.eval_many(&[1.0, 2.0], 0.0, 0.0, &stop).err(),
        k.sample(&[0.5], &[1.0], &stop).err(),
        loo_grid(&x, 1, None, Kernel::Tophat, &[1.0], &stop).err(),
        estimate_bandwidth(&x, 1, 0.3, &stop).err(),
        bin_seeds(&x, 1, 1.0, 1, &stop).err(),
        mean_shift(&x, 1, 1.0, &FlatOptions::default(), &stop).err(),
        mean_shift_gauss(&x, 1, 1.0, &GaussOptions::default(), &stop).err(),
    ];
    assert_eq!(all, [Some(Error::Cancelled); 9]);
    assert_eq!(asked.get(), 9);
}

#[test]
fn elementary_functions() {
    use fmath::*;
    assert_eq!((U, EXP_MAX), (1.1102230246251565e-16, 708.0));
    for &(x, y) in EXP {
        near(exp_neg(x), y, 8.0 * U);
        near(exp_neg_scaled(x).value(), y, 8.0 * U);
    }
    for &(x, m, e) in EXP_SCALED {
        let r = exp_neg_scaled(x);
        assert_eq!(r.e, e);
        near(r.m, m, 8.0 * U);
    }
    for &(m, e, l, err) in LN {
        let r = ln(Scaled { m, e });
        near(r.0, l, 4.0 * U);
        assert!((r.1 / U / err - 1.0).abs() < 0.01, "{m} {e} {}", r.1 / U);
    }
    for &(x, c) in COS {
        assert!((cos_half_pi(x) - c).abs() <= 8.0 * U);
    }
    for &(hi, lo, c, t) in QUOTIENT {
        assert_eq!(Dd { hi, lo }.div_count(c), t);
    }
    assert_eq!(Dd { hi: 3.0, lo: 0.0 }.div_count(1), 3.0);
    // exact values
    assert_eq!([-2000, -1022, -1, 0, 10, 1023, 5000].map(pow2), [2f64.powi(-1022), 2f64.powi(-1022), 0.5, 1.0, 1024.0, 2f64.powi(1023), 2f64.powi(1023)]);
    let parts = |s: Scaled| (s.m, s.e);
    assert_eq!(parts(Scaled::new(12.0)), (1.5, 3));
    assert_eq!(parts(Scaled::new(5e-324)), (1.0, -1074));
    assert_eq!(parts(Scaled { m: 1.5, e: 3 }.mul(Scaled { m: 1.5, e: -1 })), (1.125, 3));
    assert_eq!(parts(Scaled { m: 1.0, e: 3 }.div(Scaled { m: 1.6, e: -1 })), (1.25, 3));
    let v = |m, e| Scaled { m, e };
    assert_eq!([v(1.5, 1).value(), v(1.0, -1074).value(), v(1.0, 1024).value(), v(1.0, -1081).value()], [3.0, 5e-324, f64::INFINITY, 0.0]);
    assert_eq!([v(1.5, 1).below(), v(1.5, 1).above()], [3f64.next_down(), 3f64.next_up()]);
    assert_eq!([v(1.0, -2000).below(), v(1.0, -2000).above()], [0.0, 5e-324]);
    // 1 + 2^-60 and 2^53 + 1 + 1
    assert_eq!(two_sum(1.0, 2f64.powi(-60)), (1.0, 2f64.powi(-60)));
    let s = Dd::from(9007199254740992.0).add_f(1.0);
    assert_eq!((s.hi, s.lo), (9007199254740992.0, 1.0));
    let s = s.add(Dd { hi: 1.0, lo: 2f64.powi(-54) });
    assert_eq!((s.hi, s.lo), (9007199254740994.0, 2f64.powi(-54)));
    assert_eq!((Dd::default().hi, Dd::default().lo), (0.0, 0.0));
}
