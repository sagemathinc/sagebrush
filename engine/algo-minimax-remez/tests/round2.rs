//! The findings of the first review round. Every test here failed before its repair, except that
//! `damaged_public_fields_do_not_panic` failed only with overflow checks (`cargo test` without --release), and
//! `a_nearly_level_lower_type_keeps_its_bound` guards against a loss that the repairs could have caused.
use remez::*;
use std::cell::Cell;
use std::f64::consts::PI;

fn run(f: &dyn Fn(f64) -> f64, a: f64, b: f64, m: usize, k: usize, cuts: &[f64], opt: &Options) -> Result<Best, Error> {
    let g = |x: f64| Dd::from(f(x));
    best(&Problem { f: &g, w: None, a, b, m, k, breakpoints: cuts }, opt)
}

fn plain(f: &dyn Fn(f64) -> f64, a: f64, b: f64, m: usize, k: usize) -> Result<Best, Error> {
    run(f, a, b, m, k, &[], &Options::default())
}

/// What SPEC.md says of every result. `eta` is the option `f_rel_err`.
fn holds(f: &dyn Fn(f64) -> f64, r: &Best, eta: f64, what: &str) {
    let (a, b) = (r.r.a, r.r.b);
    assert!(r.reference.windows(2).all(|p| p[0] < p[1]), "order: {what} {:?}", r.reference);
    assert!(r.errors.iter().all(|e| e.is_finite() && e.abs() <= r.upper), "errors: {what} {:?} {:e}", r.errors, r.upper);
    assert!(r.lower >= 0.0 && r.lower <= r.upper && r.error <= r.upper, "bounds: {what}");
    let mut size = r.f_values.iter().map(|v| v.hi.abs()).fold(0.0, f64::max);
    for i in 0..=2000 {
        let x = (a + (b - a) * (i as f64 / 2000.0)).clamp(a, b);
        let v = r.r.eval(x);
        assert!(v.is_finite(), "{what}: r({x}) = {v}");
        size = size.max(f(x).abs());
    }
    if r.status == Status::NoiseLimit {
        let gap = r.upper - r.lower;
        assert!(gap <= 41.0 * eta.max(1e-31) * size, "{what}: NoiseLimit with U-L = {gap:e}, U = {:e}", r.upper);
    }
}

#[test]
fn extrema_stay_in_order() {
    // these panicked in `clamp`
    let list: [(&dyn Fn(f64) -> f64, f64, f64, usize, usize); 7] = [
        (&|x| x.abs().exp(), -2.4244764633686886, -2.2908656873545876, 10, 6),
        (&|x| x.sin(), 0.6596681598885521, 1.0055187814922844, 11, 5),
        (&|x| x.cbrt(), -2.2158406700466498, -1.2082573327698678, 7, 7),
        (&|x| x.cos(), 0.27581019151263586, 0.2891070218389185, 12, 7),
        // these gave a reference that was not increasing
        (&|x| (5.0 * x).atan(), 0.5595868889097702, 0.7561358721773932, 11, 7),
        (&|x| x.abs(), -2.599416957754742, -2.569917797792891, 10, 7),
        (&|x| (3.0 * x).tanh(), -1.8146635722814684, -1.3453100340838131, 12, 7),
    ];
    let bad: Vec<usize> = (0..list.len())
        .filter(|i| {
            let (f, a, b, m, k) = list[*i];
            std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                holds(f, &plain(f, a, b, m, k).unwrap(), f64::EPSILON, &format!("case {i}"))
            }))
            .is_err()
        })
        .collect();
    assert!(bad.is_empty(), "cases {bad:?}");
}

#[test]
fn many_short_intervals() {
    // where most of the panics came from: rational types at the noise level
    let mut s = 77u64;
    let mut u = || {
        s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (s >> 11) as f64 / (1u64 << 53) as f64
    };
    let list: [fn(f64) -> f64; 8] =
        [f64::exp, f64::sin, f64::cos, f64::cbrt, |x| x.abs(), |x| (5.0 * x).atan(), |x| (3.0 * x).tanh(), |x| x.abs().exp()];
    for i in 0..25 {
        let f = list[i % list.len()];
        let a = 6.0 * u() - 3.0;
        let b = a + 0.01 * 100f64.powf(u());
        let (m, k) = ((13.0 * u()) as usize, 1 + (7.0 * u()) as usize);
        let r = plain(&f, a, b, m, k).unwrap();
        holds(&f, &r, f64::EPSILON, &format!("{i}: [{a},{b}] ({m},{k})"));
    }
}

#[test]
fn levelled_iterate_wins_a_tie() {
    // r = 0 from the first step on; only the reference improves. E* = 1.
    for (c, tol) in [(7.0, 1e-10), (9.0, 1e-10), (20.0, 1e-6), (7.0, 0.1), (5.7391, 1e-10)] {
        let f = |x: f64| (c * x).sin();
        let r = run(&f, -1.0, 1.0, 0, 0, &[], &Options { tol, ..Options::default() }).unwrap();
        assert_eq!(r.status, Status::Converged, "{c} {tol} L={}", r.lower);
        assert!(r.lower <= 1.0 && r.upper >= 1.0 - 1e-15 && r.lower >= 1.0 - tol);
    }
    let r = plain(&|x| x.sin(), -7.0, 7.0, 0, 0).unwrap();
    assert_eq!(r.status, Status::Converged);
}

#[test]
fn exchange_goes_on_from_a_peak_found_late() {
    // linear programming on 6001 points: 1.02352
    let f = |x: f64| x.exp() + (16.158507504276724 * x).cos();
    let r = plain(&f, -1.0, 1.0, 2, 0).unwrap();
    assert_eq!(r.status, Status::Converged, "{} {}", r.lower, r.upper);
    assert!((r.error - 1.02352).abs() < 2e-5, "{}", r.error);
}

#[test]
fn oscillating_functions_and_polynomials() {
    let mut s = 5u64;
    let mut u = || {
        s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (s >> 11) as f64 / (1u64 << 53) as f64
    };
    let mut left = Vec::new();
    for i in 0..150 {
        let (om, c, m) = (20.0 * u(), 6.0 * u(), (21.0 * u()) as usize);
        let list: [&dyn Fn(f64) -> f64; 3] =
            [&|x| (om * x).sin(), &|x| x.exp() + (om * x).cos(), &|x| (om * x + c).sin()];
        let r = plain(list[i % 3], -1.0, 1.0, m, 0).unwrap();
        holds(list[i % 3], &r, f64::EPSILON, &format!("{i}"));
        if r.status == Status::NotConverged {
            left.push((i % 3, om, c, m, r.lower, r.upper));
        }
    }
    assert!(left.is_empty(), "{} {left:?}", left.len());
}

#[test]
fn huge_values() {
    // Dekker's splitting overflowed: r was NaN, the status `Converged`
    for (m, k) in [(2, 2), (3, 1), (3, 0), (0, 2), (30, 0)] {
        let base = plain(&|x| x.exp(), -1.0, 1.0, m, k).unwrap();
        for s in [1e299, 1e300, 1e301, 1e305, 1e307, 5e307] {
            let f = |x: f64| s * x.exp();
            let r = plain(&f, -1.0, 1.0, m, k).unwrap();
            holds(&f, &r, f64::EPSILON, &format!("{s:e} ({m},{k})"));
            assert_eq!(r.status == Status::Converged, base.status == Status::Converged, "{s:e} ({m},{k})");
            if base.error > 1e-10 {
                assert!((r.error / s / base.error - 1.0).abs() < 1e-5, "{s:e} ({m},{k})");
            }
        }
    }
}

#[test]
fn double_doubles_near_the_top_of_the_range() {
    for x in [1.2345678e300, -1.1e305, 1.7e308] {
        let y = Dd::from(x);
        assert_eq!(y.scale(1.0), y);
        assert_eq!(y * Dd::ONE, y);
        assert_eq!(y / y, Dd::ONE);
        assert_eq!(Dd::from(0.1) * Dd::from(x), Dd::from(x).scale(0.1));
        let third = y / Dd::from(3.0);
        let back = (y - third - third - third).hi.abs();
        assert!(back <= 1e-30 * x.abs(), "{x:e} {back:e}");
    }
}

#[test]
fn long_intervals() {
    let two = |e: i32| 2f64.powi(e);
    for (a, b) in [(0.0, two(996)), (0.0, two(997)), (0.0, two(1000)), (-two(996), two(996)), (-two(1000), two(1000))] {
        for (m, k) in [(3, 0), (20, 0), (2, 2), (3, 1)] {
            let f = |x: f64| (x / b).exp();
            let r = plain(&f, a, b, m, k).unwrap();
            holds(&f, &r, f64::EPSILON, &format!("[{a:e},{b:e}] ({m},{k})"));
            assert!(matches!(r.status, Status::Converged | Status::NoiseLimit), "[{a:e},{b:e}] ({m},{k})");
        }
    }
}

#[test]
fn bounds_hold_for_the_rounded_coefficients() {
    // the coefficients are subnormal, or have subnormal low parts
    let opt = Options { f_rel_err: 0.0, tol: 1e-6, ..Options::default() };
    for s in [1e-300, 1e-305, 1e-307, 1e-310, 1e-315, 1e-320] {
        for (m, k) in [(0, 0), (3, 0), (6, 0), (10, 0), (2, 2), (1, 3)] {
            let f = |x: f64| s * x.exp();
            let r = match run(&f, -1.0, 1.0, m, k, &[], &opt) {
                Ok(r) => r,
                Err(e) => panic!("{s:e} ({m},{k}) {e}"),
            };
            holds(&f, &r, 0.0, &format!("{s:e} ({m},{k})"));
            for i in 0..=2000 {
                let x = -1.0 + i as f64 / 1000.0;
                let e = (f(x) - r.r.eval(x)).abs();
                assert!(e <= r.upper, "{s:e} ({m},{k}) at {x}: {e:e} {:e}", r.upper);
            }
        }
    }
}

#[test]
fn functions_of_lower_type() {
    // an error of exactly zero has no alternation; it used to end as `Failed`
    for (m, k) in [(1, 1), (0, 1), (2, 2), (5, 3), (0, 4)] {
        for (i, f) in [|_| 0.0, |_| 1.0, |_| 5.0, |_| 0.1].iter().enumerate() {
            let r = plain(f, -1.0, 1.0, m, k).unwrap();
            holds(f, &r, f64::EPSILON, &format!("constant {i} ({m},{k})"));
            assert!(matches!(r.status, Status::Converged | Status::NoiseLimit), "constant {i} ({m},{k}) {:?}", r.status);
            assert_eq!(r.reference.len(), m + k + 2 - r.defect);
            assert_eq!((r.r.m, r.r.k), (m - r.defect, k - r.defect));
        }
    }
    for f in [|x: f64| x, |x: f64| 1.0 - 0.5 * x] {
        for (m, k) in [(1, 0), (2, 1), (3, 3), (4, 2)] {
            let r = plain(&f, -1.0, 1.0, m, k).unwrap();
            assert!(matches!(r.status, Status::Converged | Status::NoiseLimit), "linear ({m},{k}) {:?}", r.status);
        }
    }
}

#[test]
fn noise_limit_means_noise() {
    let list: [(&dyn Fn(f64) -> f64, &[f64], usize, usize); 5] = [
        (&|x| (2.0 * x).cos() + 1e-5 * x.exp(), &[], 5, 5),
        (&|x| x.abs() + 1e-5 * x * x * x, &[0.0], 5, 5),
        (&|x| x.abs() + 1e-3 * (3.0 * x).sin(), &[0.0], 1, 1),
        (&|x| (19.272854778505415 * x * x).sin(), &[], 7, 1),
        (&|x| (2.0 * x).cos() + 1e-7 * x.exp(), &[], 3, 3),
    ];
    for (i, (f, cuts, m, k)) in list.iter().enumerate() {
        for eta in [0.0, f64::EPSILON] {
            let r = run(f, -1.0, 1.0, *m, *k, cuts, &Options { f_rel_err: eta, ..Options::default() }).unwrap();
            println!("{i} {eta:e} {:?} d={} L={:e} U={:e}", r.status, r.defect, r.lower, r.upper);
            holds(f, &r, eta, &format!("case {i}, eta {eta:e}"));
        }
    }
}

#[test]
fn prove_upper_uses_at_most_the_cells_allowed() {
    let list: [(&dyn Fn(f64) -> f64, f64, usize, usize); 3] =
        [(&|x| x, 1.0, 0, 0), (&|x| x.exp(), 2.7183, 0, 0), (&|x| (1.1647 * x).sin(), 4.0, 0, 1)];
    for (i, (f, slope, m, k)) in list.iter().enumerate() {
        let calls = Cell::new(0u64);
        let g = |x: f64| {
            calls.set(calls.get() + 1);
            assert!(calls.get() < 1_000_000, "case {i}: too many cells");
            Dd::from(f(x))
        };
        let p = Problem { f: &g, w: None, a: -1.0, b: 1.0, m: *m, k: *k, breakpoints: &[] };
        let r = best(&p, &Options::default()).unwrap();
        for target in [r.error * (1.0 - 1e-9), 0.0] {
            for cells in [1, 10, 1000, 20_000] {
                calls.set(0);
                let u = prove_upper(&p, &r, 0.0, &|_, _| *slope, target, cells, &|| false).unwrap();
                assert!(calls.get() <= cells as u64 + 1, "case {i}: {} calls for {cells} cells", calls.get());
                assert!(u >= r.error * (1.0 - 1e-12), "case {i} {u} {}", r.error);
                assert!(cells < 1000 || u <= 1.02 * r.error, "case {i} {u} {}", r.error);
            }
        }
    }
}

#[test]
fn damaged_public_fields_do_not_panic() {
    let f = |x: f64| Dd::from((PI * x).sin());
    let p = Problem { f: &f, w: None, a: -1.0, b: 1.0, m: 3, k: 1, breakpoints: &[] };
    let good = best(&p, &Options::default()).unwrap();
    for e in [i64::MIN, i64::MAX, 0] {
        for size in [0, 1 << 62, 1 << 63, usize::MAX] {
            let mut r = good.clone();
            r.r.scale_exp = e;
            r.r.m = size;
            r.r.eval(0.3);
            let _ = prove_upper(&p, &r, 0.0, &|_, _| 100.0, 0.0, 10, &|| false);
            r.r.k = 1 << 63;
            r.r.eval(0.3);
            let _ = prove_upper(&p, &r, 0.0, &|_, _| 100.0, 0.0, 10, &|| false);
        }
    }
}

#[test]
fn smallest_tolerance_can_be_met() {
    // U was padded by 2^-40, more than the smaller tolerances allow
    let power = |x: f64| (0..6).fold(Dd::ONE, |p, _| p * Dd::from(x));
    for tol in [1e-12, 1e-13, 1e-14] {
        let p = Problem { f: &power, w: None, a: -1.0, b: 1.0, m: 5, k: 0, breakpoints: &[] };
        let r = best(&p, &Options { f_rel_err: 0.0, tol, ..Options::default() }).unwrap();
        assert_eq!(r.status, Status::Converged, "{tol:e} {:e}", (r.upper - r.lower) / r.upper);
        assert!(r.lower <= 0.03125 && 0.03125 <= r.upper);
    }
}

#[test]
fn a_nearly_level_lower_type_keeps_its_bound() {
    // the best approximations of the type asked for are hardly better than those of type (m-1,k-1)
    let list: [(&dyn Fn(f64) -> f64, usize, usize); 3] = [
        (&|x| x.abs() + 1e-8 * x * x * x, 3, 1),
        (&|x| x.abs() + 1e-5 * x * x * x, 5, 5),
        (&|x| (2.0 * x).cos() + 1e-5 * x.exp(), 5, 5),
    ];
    for (i, (f, m, k)) in list.iter().enumerate() {
        let r = run(f, -1.0, 1.0, *m, *k, &[0.0], &Options::default()).unwrap();
        assert!(r.lower >= 0.998 * r.upper, "case {i}: {:?} {:e} {:e}", r.status, r.lower, r.upper);
    }
}
