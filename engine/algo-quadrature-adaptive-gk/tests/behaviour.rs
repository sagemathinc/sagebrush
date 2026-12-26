//! Closed forms, the differences from QUADPACK, errors, cancelling, extreme data, the limits of the method.
use quad_adaptive_gk::*;
use std::cell::Cell;

fn go() -> bool {
    false
}
type R = Result<Integral, Error<()>>;
fn opt(epsabs: f64, epsrel: f64, limit: usize) -> Options {
    Options { epsabs, epsrel, limit }
}
fn s(f: impl Fn(f64) -> f64, a: f64, b: f64, o: &Options) -> R {
    qags(|x| Ok(f(x)), a, b, o, &go)
}
fn i(f: impl Fn(f64) -> f64, r: Range, o: &Options) -> R {
    qagi(|x| Ok(f(x)), r, o, &go)
}
fn p(f: impl Fn(f64) -> f64, a: f64, b: f64, pts: &[f64], o: &Options) -> R {
    qagp(|x| Ok(f(x)), a, b, pts, o, &go)
}
fn close(r: R, value: f64, eps: f64) {
    let r = r.unwrap();
    assert!((r.value - value).abs() <= eps * value.abs() && (r.value - value).abs() <= r.abserr, "{} {value} {}", r.value, r.abserr);
    assert_eq!(r.status, Status::Converged);
}

/// Values from the closed forms, 17 digits by mpmath (check/closed_forms.py).
#[test]
fn closed_forms() {
    let o = opt(0.0, 1e-11, 100);
    close(s(|x| x.ln() / x.sqrt(), 0.0, 1.0, &o), -4.0, 1e-11);
    close(s(|x| x.powf(-0.9) * -x.ln(), 0.0, 1.0, &opt(0.0, 1e-9, 100)), 100.0, 1e-9);
    close(s(f64::sin, 0.0, 10.0, &o), 1.8390715290764525, 1e-11);
    close(s(f64::sin, 10.0, 0.0, &o), -1.8390715290764525, 1e-11);
    close(i(|x| (-x * x).exp(), Range::Line, &o), 1.7724538509055160, 1e-11);
    close(i(|x| (-x).exp() / x.sqrt(), Range::Above(0.0), &o), 1.7724538509055160, 1e-11);
    close(i(|x| x.exp(), Range::Below(-1.0), &o), 0.36787944117144232, 1e-11);
    close(i(|x| x.powi(-2), Range::Above(2.0), &o), 0.5, 1e-11);
    let third = |x: f64| (x - 1.0 / 3.0).abs().powf(-0.75);
    close(p(third, 0.0, 1.0, &[1.0 / 3.0], &o), 6.6537507570457495, 1e-11);
    close(p(third, 1.0, 0.0, &[1.0 / 3.0], &o), -6.6537507570457495, 1e-11);
}

#[test]
fn directions() {
    let f = |x: f64| 1.0 / (x + 2.0).sqrt();
    let o = opt(0.0, 1e-13, 40);
    let (r, l) = (s(f, -2.0, 1.0, &o).unwrap(), s(f, 1.0, -2.0, &o).unwrap());
    assert!((r.value + l.value).abs() < 1e-12 && r.last() > 5);
    // qags from b to a has its pieces from b to a, quad has them from a to b
    let q = quad(|x| Ok::<_, ()>(f(x)), 1.0, -2.0, None, &o, &go).unwrap();
    assert_eq!((q.value, &q.rlist, &q.alist), (-r.value, &r.rlist, &r.alist));
    assert!(l.alist[0] > l.blist[0]);
    // points in any order, at the ends and twice (the last two kinds are dropped); quad also drops those outside
    let o = Options::default();
    let g = |x: f64| x.abs();
    let r = p(g, 1.0, -1.0, &[0.5, 0.0, 0.5, 1.0], &o).unwrap();
    assert_eq!(r.pts, [-1.0, 0.0, 0.5, 1.0]);
    assert!((r.value + 1.0).abs() < 1e-15 && r.neval == 63 && r.ndin == [false; 3] && r.level == [0; 3]);
    let q = quad(|x| Ok::<_, ()>(g(x)), -1.0, 1.0, Some(&[0.5, 0.0, 0.5, 1.0, 7.0]), &o, &go).unwrap();
    assert!(q.pts == [-1.0, 0.0, 0.5, 1.0] && (q.value - 1.0).abs() < 1e-15);
}

/// One value 1e30 at one point: the integral is 2. The running sums of QUADPACK lose the 2 when it is taken back; SciPy
/// 1.18.1 returns 1.9770372127771565 with the error 0 and no warning.
#[test]
fn a_huge_value_taken_back() {
    let r = s(|x| if x == 0.5 { 1e30 } else { 1.0 / x.sqrt() }, 0.0, 1.0, &Options::default()).unwrap();
    assert!((r.value - 2.0).abs() <= r.abserr && r.last() > 2, "{r:?}");
    let r = s(|x| if x == 0.5 { 1e30 } else { x }, 0.0, 1.0, &Options::default()).unwrap();
    assert!((r.value - 0.5).abs() <= 1e-15 && !r.extrapolated && r.last() == 2, "{r:?}");
    assert_eq!(r.abserr, r.elist[0] + r.elist[1]);
    // limit reached with the sums lost
    let r = s(|x| if x == 0.5 { 1e30 } else { 1.0 / x.sqrt() }, 0.0, 1.0, &opt(0.0, 1e-9, 2)).unwrap();
    assert!(r.status == Status::Limit && r.abserr == r.elist[0] + r.elist[1] && r.abserr > 0.5, "{r:?}");
    // the sum of values can come out as a multiple of the truth, and the tolerance with it
    for k in 0..400 {
        let p = f64::from(1000 + 173 * k);
        let r = s(|x| if x == 0.5 { p * 1e12 } else { x * p - (x * p).floor() - 0.5 }, 0.0, 1.0, &opt(0.0, 0.9, 50)).unwrap();
        if !r.extrapolated {
            assert!(r.abserr >= 0.5 * r.elist.iter().sum::<f64>(), "{r:?}");
            assert!(r.status != Status::Converged || r.abserr <= 0.9001 * r.value.abs(), "{r:?}");
        }
    }
    // several such values, limit reached: the running sum of the errors is 0.0586 (SciPy's abserr), the errors add up to 0.125
    let r = s(|x| if x * 16.0 == (x * 16.0).floor() { 7e15 } else { x * 25895.0 - (x * 25895.0).floor() - 0.5 }, 0.0, 1.0, &opt(0.0, 1e-13, 30)).unwrap();
    let e = r.elist.iter().sum::<f64>();
    assert!(r.status == Status::Limit && !r.extrapolated && (r.abserr - e).abs() < 1e-14 * e && e > 0.12, "{r:?}");
    // only the running sum of the values is lost here, not that of the errors: the tolerance comes from the values
    let r = p(|x| if x == 0.5 { 1e30 } else { 1.0 / x.sqrt() }, 0.0, 1.0, &[], &opt(0.0, 1e-9, 60)).unwrap();
    assert!((r.value - 2.0).abs() <= r.abserr, "{r:?}");
}

/// A narrow peak at a node of an early rule looks at first like a value that is taken back. Closed forms: the background's
/// integral + h (atan((1 - c)/w) + atan(c/w)). Round 2's version gave the background alone, with the status 0 (rows 1 to 6),
/// or about 0 with the status 5 (row 7). SciPy 1.18.1 finds all of them.
#[test]
fn a_narrow_peak_is_not_a_lost_sum() {
    let peak = |x: f64, c: f64, w: f64| w / (w * w + (x - c) * (x - c));
    let whole = |c: f64, w: f64| ((1.0 - c) / w).atan() + (c / w).atan();
    let near = |r: R, v: f64, eps: f64| {
        let r = r.unwrap();
        assert!((r.value - v).abs() <= eps * v && r.status == Status::Converged, "{v} {r:?}");
    };
    for (c, w, eps, limit) in [(0.25, 7.943282347242822e-7, 1e-6, 100), (0.25, 8e-7, 1e-6, 100), (0.75, 2e-6, 1e-3, 50), (0.5, 5.011872336272715e-9, 1e-10, 200)] {
        near(s(|x| 1.0 + peak(x, c, w), 0.0, 1.0, &opt(0.0, eps, limit)), 1.0 + whole(c, w), eps);
    }
    let (h, w) = (6.399367985206851, 4.5765009460081476e-8);
    near(s(|x| x * x + h * peak(x, 0.75, w), 0.0, 1.0, &Options::default()), 1.0 / 3.0 + h * whole(0.75, w), 1.49e-8);
    near(p(|x| x * x + h * peak(x, 0.375, 2.06e-8), 0.0, 1.0, &[0.5], &opt(0.0, 1e-10, 100)), 1.0 / 3.0 + h * whole(0.375, 2.06e-8), 1e-10);
    near(s(|x| peak(x, 0.5, 1e-7), 0.0, 1.0, &opt(0.0, 1e-6, 100)), whole(0.5, 1e-7), 1e-6);
    // x = 1/3 is the node t = 3/4
    let v = std::f64::consts::FRAC_PI_2 * (1.0 + h) + h * (1.0 / 3.0 / 2e-6f64).atan();
    near(i(|x| 1.0 / (1.0 + x * x) + h * peak(x, 1.0 / 3.0, 2e-6), Range::Above(0.0), &opt(0.0, 1e-6, 200)), v, 1e-6);
}

/// The same with peaks that have no tails: e^(-((x - c)/w)^2). Only the rounding errors that the peak leaves in the sum of the
/// errors keep the run going until the halving meets it again; round 3's version made that sum again, and gave the background
/// (0.99995, 1.5708, 1.5708) with the status 0. Closed forms: 1 - e^-10 + h w sqrt(pi)/2 (erf(1930) + erf(70)), and
/// pi/2 + h w sqrt(pi) (for x > 0 the rest is below 1e-300), 17 digits by mpmath (check/closed_forms.py).
#[test]
fn a_smooth_peak_without_tails() {
    let bell = |x: f64, c: f64, w: f64| (-((x - c) / w) * ((x - c) / w)).exp();
    let r = s(|x| 1e9 * bell(x, 0.35, 0.005) + (-x).exp(), 0.0, 10.0, &Options::default());
    assert_eq!(r.as_ref().unwrap().last(), 12);
    close(r, 8862270.2544821802, 1e-13);
    for (h, c, w, v) in [(1e6, 0.95, 0.002, 3546.4784981378268), (1e6, 3.0, 0.002, 3546.4784981378268)] {
        let r = i(|x| h * bell(x, c, w) + 1.0 / (1.0 + x * x), Range::Above(0.0), &opt(0.0, 1e-12, 200));
        close(r, v, 1e-12);
    }
}

/// The lost sums must not go into the epsilon table either: singularities that only the first rules see, and huge values.
/// Exact values: 2, or ((c - a)^(1 - p) + (b - c)^(1 - p))/(1 - p). Without fresh sums the errors were up to 7e-2, with
/// abserr near 1e-13 and the status 0 (as in SciPy).
#[test]
fn no_lost_sum_in_the_table() {
    let o = Options::default();
    let fine = |r: R, v: f64| {
        let r = r.unwrap();
        assert!((r.value - v).abs() <= f64::max(r.abserr, 1e-14 * v) && (r.value - v).abs() < 1e-9 * v, "{v} {r:?}");
        // (after a huge value QUADPACK's tests can still speak of roundoff, though value and error are right)
        assert!(r.status == Status::Converged && r.abserr < 1e-7 * v || r.status == Status::Roundoff, "{v} {r:?}");
        r.status
    };
    let c = 0.5 - 2f64.powi(-54);
    for (c, e, a, b, v) in [(c, 0.75, 0.0, 1.0, 6.7271713220297161), (c, 0.7, 0.0, 1.0, 5.4150159757082349), (1e-20, 0.8, -1.0, 1.0, 10.0), (1.0 - 0.9 - 0.1, 0.9, -1.0, 1.0, 20.0)] {
        let f = |x: f64| (x - c).abs().powf(-e);
        assert_eq!(fine(s(f, a, b, &o), v), Status::Converged);
        fine(p(f, a, b, &[], &o), v);
        fine(p(f, a, b, &[a + 0.9 * (b - a)], &o), v);
    }
    for k in 0..31 {
        for at in [0.5, 0.25] {
            let f = |x: f64| if x == at { 10f64.powi(k) } else { 1.0 / x.sqrt() };
            fine(s(f, 0.0, 1.0, &o), 2.0);
            fine(p(f, 0.0, 1.0, &[], &o), 2.0);
            let f = |x: f64| if x == 1.0 / at - 1.0 { 10f64.powi(k) } else { 1.0 / (x.sqrt() * (1.0 + x)) };
            fine(i(f, Range::Above(0.0), &o), std::f64::consts::PI);
        }
    }
}

/// `Converged` implies abserr <= max(epsabs, epsrel |value|), also where the integral is 0 and the sum of the values, as it was
/// updated, consists of rounding errors: the tolerance has to come from the sum that is returned.
#[test]
fn the_tolerance_belongs_to_the_value() {
    for (p, z, epsrel) in [(1.0, 0.6359595646950598, 134.24202460786998), (3.0, 0.26331030753014595, 201.06065673062074), (1.0, 0.1554721384317041, 58.17244324293494)] {
        let r = s(|x| x * p - (x * p).floor() - 0.5, -z, z, &opt(0.0, epsrel, 20)).unwrap();
        assert!(r.last() > 1 && r.value.abs() < 1e-15 && r.abserr < 1e-14);
        assert!(r.status != Status::Converged || r.abserr <= (1.0 + 1e-9) * epsrel * r.value.abs(), "{r:?}");
    }
}

/// NaN, or an overflow, in an early rule that the later ones don't meet: the sums are finite again.
#[test]
fn sums_after_nan() {
    let sinc = |x: f64| if x == 0.0 { f64::NAN } else { x.sin() / x };
    // 2 Si(1), by mpmath
    for limit in [2, 50] {
        let r = s(sinc, -1.0, 1.0, &opt(1.49e-8, 1.49e-8, limit)).unwrap();
        assert!((r.value - 1.8921661407343660).abs() < 1e-15 && r.abserr == r.elist[0] + r.elist[1] && r.abserr < 3e-14, "{r:?}");
        assert_eq!((r.status, r.last(), r.nonfinite), (if limit == 2 { Status::Limit } else { Status::Converged }, 2, 1));
    }
    let r = s(|x| if x == 0.5 { f64::NAN } else { 1.0 / x.sqrt() }, 0.0, 1.0, &Options::default()).unwrap();
    assert!((r.value - 2.0).abs() <= r.abserr && r.abserr < 1e-7 && r.nonfinite == 1 && r.status == Status::Converged, "{r:?}");
    // several such values: none of them may stay in the epsilon table, where a NaN error once became the smallest one
    for odd in [f64::NAN, f64::INFINITY] {
        for m in 1..12 {
            let f = |x: f64| if (1..=m).any(|k| x == 0.5f64.powi(k)) { odd } else { 1.0 / x.sqrt() };
            for r in [s(f, 0.0, 1.0, &Options::default()), p(f, 0.0, 1.0, &[], &Options::default())] {
                let r = r.unwrap();
                if r.rlist.iter().all(|v| v.is_finite()) {
                    assert!((r.value - 2.0).abs() <= r.abserr && r.abserr < 1e-7 && r.status == Status::Converged, "{m} {r:?}");
                } else {
                    // a NaN has no place in the order of the errors: its subinterval may never be cut
                    assert!(!r.value.is_finite() && !(r.abserr < 1e300), "{m} {r:?}");
                }
            }
        }
    }
    // a NaN that comes after some estimates: without a new start there is no extrapolation any more, and 50 subintervals aren't enough
    let r = s(|x| if x == 0.125 { f64::NAN } else { 1.0 / x.sqrt() }, 0.0, 1.0, &Options::default()).unwrap();
    assert!((r.value - 2.0).abs() < 1e-14 && r.status == Status::Converged && r.extrapolated && r.last() == 10, "{r:?}");
    let mut e = Epsilon::new();
    for x in [f64::NAN, f64::NAN, f64::NAN, f64::NAN, f64::NAN, 1e-9, 2e-9] {
        assert!(!(e.push(x).1 < 0.1));
    }
    let mut e = Epsilon::new();
    for x in [f64::NAN, 1.0] {
        e.push(x);
    }
    assert_eq!(e.push(1.0), (1.0, f64::MAX));
    let big = f64::MAX;
    let r = s(|x| if x == big / 2.0 { 1e30 } else { 1.0 / x.sqrt() }, 0.0, big, &opt(0.0, 1e-10, 3)).unwrap();
    assert!(r.abserr >= 0.5 * r.elist.iter().sum::<f64>() && r.abserr < big && r.nonfinite == 0 && r.status == Status::Limit, "{r:?}");
}

/// f isn't called at a point, also where it is given twice or is an end.
#[test]
fn no_empty_pieces() {
    let f = |x: f64| if x == 0.0 { panic!("called at 0") } else { 1.0 / x.abs().sqrt() };
    for (a, points, v) in [(-1.0, vec![0.0, 0.0], 4.0), (0.0, vec![0.0], 2.0), (-1.0, vec![0.0, -0.0, 1.0, -1.0], 4.0)] {
        let r = p(f, a, 1.0, &points, &Options::default()).unwrap();
        assert!((r.value - v).abs() < 1e-13 && r.status == Status::Converged && r.nonfinite == 0, "{r:?}");
    }
    // only different points inside count for the limit
    assert!(p(|x| x, 0.0, 1.0, &[0.5, 0.5, 0.0, 1.0], &opt(1.0, 1.0, 2)).is_ok());
}

/// The integral of x to infinity, with one value 1e30: all values seen first have one sign, so a small result says "divergent".
/// (SciPy: 594873.6, error 0, no warning.)
#[test]
fn divergent_after_a_huge_value() {
    let r = i(|x| if x == 0.0 { 1e30 } else { x }, Range::Above(-1.0), &opt(1e-300, 1.49e-8, 20)).unwrap();
    assert_eq!((r.status, r.last()), (Status::Divergent, 20), "{r:?}");
}

/// QUADPACK (and SciPy: -4.8e-9) gives a negative error here.
#[test]
fn no_negative_error() {
    let r = i(|x| f64::max(0.0, x + 0.5), Range::Above(0.5), &opt(1.9027736634211314e-11, 1e-10, 100)).unwrap();
    assert!(r.abserr >= 0.0 && r.status == Status::Divergent && r.last() > 20, "{r:?}");
}

/// Here the sum of the errors of the larger subintervals has become -4.3e-6 by rounding: it must not make the error smaller.
/// (The error with sums without rounding is 1403.1957785553666, by check/replay.py; with the negative part it is 2.8e-5 less.)
#[test]
fn no_negative_part_of_an_error() {
    let r = i(|x| { let t = x * 0.0023276651906402684; x + 2.0 * (t - t.floor()) }, Range::Above(0.38971297198698296), &opt(1e-12, 0.47504299402112665, 100)).unwrap();
    assert!((r.abserr - 1403.1957785553666).abs() < 2.6e-5 && r.status == Status::Divergent && r.last() == 52, "{r:?}");
}

/// limit = 1 and no points: QUADPACK adds up a second subinterval that doesn't exist, and SciPy reports success.
#[test]
fn limit_one() {
    let f = |x: f64| 1.0 / x.sqrt();
    let r = p(f, 0.0, 1.0, &[], &opt(1e-8, 1e-8, 1)).unwrap();
    assert_eq!((r.status, r.last(), r.value), (Status::Limit, 1, r.rlist[0]));
    assert_eq!(p(|x| x, 0.0, 1.0, &[], &opt(1e-8, 1e-8, 1)).unwrap().status, Status::Converged);
    assert_eq!(s(|x| x, 0.0, 1.0, &opt(1e-8, 1e-8, 1)).unwrap().status, Status::Limit);
}

/// NaN on half of the interval fills QUADPACK's table beyond its end (SciPy crashed).
#[test]
fn nan_values() {
    let r = s(|x| 1.0 / x.sqrt(), -0.5, 0.5, &opt(1e-8, 1e-10, 200)).unwrap();
    assert!(r.value.is_nan() && r.nonfinite > 300 && r.status == Status::Roundoff, "{r:?}");
    let mut e = Epsilon::new();
    for k in 0..500 {
        let (v, _) = e.push(if k % 7 == 3 { 1.0 } else { f64::NAN });
        assert!(e.len() <= 50 && (v.is_nan() || v == 1.0));
    }
    // a full table drops its oldest term
    let mut e = Epsilon::new();
    let mut x = 0.3f64;
    for k in 1..700 {
        x = 3.9 * x * (1.0 - x);
        e.push(x);
        assert_eq!(e.len(), k.min(49));
    }
    for x in [0.0, 1.0, f64::MAX, f64::INFINITY, 5e-324] {
        let mut e = Epsilon::new();
        for _ in 0..300 {
            e.push(x);
        }
        assert!(e.len() <= 50);
    }
}

#[test]
fn extremes() {
    let (o, big) = (Options::default(), f64::MAX);
    // SciPy: infinite, since b - a or a + b overflows
    close(s(|_| 1e-308, -1.7e308, 1.7e308, &o), 3.4, 1e-14);
    close(s(|_| 1e-308, 1e308, 1.7e308, &o), 0.7, 1e-14);
    close(s(|x| if x.is_finite() { 1e-308 } else { f64::NAN }, 1e308, 1.7e308, &o), 0.7, 1e-14);
    for (a, b) in [(0.0, 5e-324), (1.0, 1.0 + f64::EPSILON), (-big, big), (big, -big), (0.0, 1e-300)] {
        for f in [|x: f64| x, |x: f64| 1.0 / x, |x: f64| 1.0 / x.sqrt(), |_| f64::MAX, |x: f64| (1e9 * x).sin(), |_| f64::INFINITY] {
            for limit in [1, 2, 3, 77, 300] {
                let r = s(f, a, b, &opt(0.0, 1e-13, limit)).unwrap();
                assert!(r.last() <= limit && !(r.abserr < 0.0) && r.neval == 42 * r.last() as u64 - 21);
                let r = p(f, a, b, &[a, b, a], &opt(0.0, 1e-13, limit + 3)).unwrap();
                assert!(r.last() <= limit + 3 && !(r.abserr < 0.0) && r.neval == 42 * r.last() as u64 - 21);
                for g in [Range::Above(a), Range::Below(b), Range::Line] {
                    let r = i(f, g, &opt(0.0, 1e-13, limit)).unwrap();
                    assert!(r.last() <= limit && !(r.abserr < 0.0));
                }
            }
        }
    }
    let r = s(|x| x, 0.0, 1.0, &opt(1.0, 0.0, LIMIT_MAX)).unwrap();
    assert_eq!(r.status, Status::Converged);
}

/// What no rule can see: SPEC.md, What is not proved.
#[test]
fn a_spike_between_the_nodes() {
    let r = s(|x| if (x - 0.3).abs() < 1e-3 { 1.0 } else { 0.0 }, 0.0, 1.0, &Options::default()).unwrap();
    assert_eq!((r.value, r.abserr, r.status, r.neval), (0.0, 0.0, Status::Converged, 21));
}

#[test]
fn errors() {
    let (o, nan, inf) = (Options::default(), f64::NAN, f64::INFINITY);
    assert_eq!(o, opt(1.49e-8, 1.49e-8, 50));
    assert_eq!(LIMIT_MAX, 2147483647);
    let never = |_: f64| -> Result<f64, ()> { panic!("called") };
    let all = |a: f64, b: f64, o: &Options| [qags(never, a, b, o, &go), quad(never, a, b, None, o, &go), qagp(never, a, b, &[], o, &go), qagi(never, Range::Above(a), o, &go)];
    for bad in [opt(0.0, 1e-14, 50), opt(-1.0, 0.0, 50), opt(nan, 1.0, 50), opt(1.0, nan, 50)] {
        assert!(all(0.0, 1.0, &bad).iter().all(|r| *r == Err(Error::Tolerance)));
    }
    assert!(s(|x| x, 0.0, 1.0, &opt(0.0, 50.0 * f64::EPSILON, 50)).is_ok());
    assert!(s(|x| x, 0.0, 1.0, &opt(1e-300, -1.0, 50)).is_ok());
    for limit in [0, LIMIT_MAX + 1, usize::MAX] {
        assert!(all(0.0, 1.0, &opt(1.0, 1.0, limit)).iter().all(|r| *r == Err(Error::BadLimit)));
    }
    assert!(all(nan, 1.0, &o).iter().all(|r| *r == Err(Error::Bound)));
    assert_eq!(quad(never, 0.0, nan, None, &o, &go), Err(Error::Bound));
    assert_eq!(qags(never, 0.0, inf, &o, &go), Err(Error::Bound));
    assert_eq!(qagp(never, -inf, 0.0, &[], &o, &go), Err(Error::Bound));
    assert_eq!(qagi(never, Range::Below(-inf), &o, &go), Err(Error::Bound));
    assert_eq!(gk21(never, 0.0, inf), Err(Error::Bound));
    for (s, t) in [(0.5, 0.5), (0.5, 0.2), (-0.1, 1.0), (0.0, 1.1), (nan, 1.0)] {
        assert_eq!(gk15_infinite(never, Range::Line, s, t), Err(Error::Bound));
    }
    assert_eq!(gk15_infinite(never, Range::Above(inf), 0.0, 1.0), Err(Error::Bound));
    assert_eq!(qagp(never, 0.0, 1.0, &[0.5, 1.5], &o, &go), Err(Error::Point));
    assert_eq!(qagp(never, 0.0, 1.0, &[nan], &o, &go), Err(Error::Point));
    assert_eq!(quad(never, 0.0, 1.0, Some(&[nan]), &o, &go), Err(Error::Point));
    assert_eq!(quad(never, 0.0, inf, Some(&[1.0]), &o, &go), Err(Error::PointsWithInfinity));
    assert_eq!(qagp(never, 0.0, 1.0, &[0.2, 0.5], &opt(1.0, 1.0, 2), &go), Err(Error::TooManyPoints));
    // no interval
    for r in [qags(never, 2.0, 2.0, &o, &go), quad(never, inf, inf, None, &o, &go), qagp(never, 2.0, 2.0, &[2.0], &o, &go)] {
        let r = r.unwrap();
        assert_eq!((r.value, r.abserr, r.neval, r.last(), r.status, r.ordered), (0.0, 0.0, 0, 0, Status::Converged, 0));
    }
    // f's own error comes back, from any call
    for n in [1, 21, 22, 100] {
        let count = Cell::new(0);
        let r = qags(|x| { count.set(count.get() + 1); if count.get() == n { Err(n) } else { Ok(1.0 / x.sqrt()) } }, 0.0, 1.0, &o, &go);
        assert_eq!((r, count.get()), (Err(Error::Integrand(n)), n));
    }
    assert_eq!(gk21(|_| Err("no"), 0.0, 1.0), Err(Error::Integrand("no")));
}

/// Asked before each rule, and f is called neval times.
#[test]
fn cancelling() {
    for n in [0, 1, 2, 7] {
        let (asked, called) = (Cell::new(0), Cell::new(0));
        let stop = || { asked.set(asked.get() + 1); asked.get() > n };
        let r = qags(|x: f64| { called.set(called.get() + 1); Ok::<_, ()>(1.0 / x.sqrt()) }, 0.0, 1.0, &Options::default(), &stop);
        assert_eq!((r, called.get()), (Err(Error::Cancelled), 21 * n));
    }
    let many: Vec<f64> = (0..50).map(|k| k as f64 / 50.0).collect();
    let asked = Cell::new(0);
    let stop = || { asked.set(asked.get() + 1); asked.get() > 60 };     // in the ordering of the pieces
    assert_eq!(qagp(|x| Ok::<_, ()>(x), 0.0, 1.0, &many, &opt(1.0, 1.0, 100), &stop), Err(Error::Cancelled));
    let called = Cell::new(0);
    let r = qagi(|x| { called.set(called.get() + 1); Ok::<_, ()>(1.0 / (1.0 + x * x)) }, Range::Line, &opt(0.0, 1e-12, 50), &go).unwrap();
    assert_eq!(r.neval, called.get());
}

/// A double integral: the inner errors go through the outer call.
#[test]
fn nested() {
    let o = opt(1e-12, 1e-12, 50);
    let r = qags(|x| qags(|y| Ok::<_, ()>(x * y * y), 0.0, x, &o, &go).map(|r| r.value), 0.0, 1.0, &o, &go).unwrap();
    assert!((r.value - 1.0 / 15.0).abs() < 1e-15);
    let r = qags(|_| qags(|_| Err::<f64, _>(5), 0.0, 1.0, &o, &go).map(|r| r.value), 0.0, 1.0, &o, &go);
    assert_eq!(r, Err(Error::Integrand(Error::Integrand(5))));
}

/// QUADPACK's table after it has converged (SPEC.md, Epsilon): three equal neighbours end a step early and leave the table
/// unshifted, so the next estimate can be worse, with an error that says so; and such an estimate isn't kept for later errors.
#[test]
fn epsilon_after_convergence() {
    let mut e = Epsilon::new();
    let got: Vec<_> = (0..6).map(|n| e.push(-1.5 + 2.0 * 0.5f64.powi(n))).collect();
    assert!((got[4].0 + 1.5).abs() < 1e-14 && got[4].1 < 1e-14, "{got:?}");
    assert!((got[5].0 + 1.45).abs() < 0.006 && (got[5].1 - 1.55).abs() < 0.006, "{got:?}");
    let mut e = Epsilon::new();
    for _ in 0..6 {
        assert_eq!(e.push(5.0).0, 5.0);
    }
    assert_eq!(e.push(0.0), (0.0, 5.0));
}

/// The first two terms come back as they are, terms 3 to 5 give estimates, all five with the error f64::MAX; unless three
/// neighbours agree. The sums of 1 - 1/2 + 1/3 - ..: 7/10, 29/42 and 52/75 are the entries of the epsilon table
/// (DLMF 3.9.11) in exact fractions.
#[test]
fn epsilon_before_three_estimates() {
    let mut e = Epsilon::new();
    let mut sum = 0.0;
    let want = [1.0, 0.5, 0.7, 29.0 / 42.0, 52.0 / 75.0];
    for (n, w) in want.into_iter().enumerate() {
        sum += (if n % 2 == 0 { 1.0 } else { -1.0 }) / (n + 1) as f64;
        let (value, error) = e.push(sum);
        assert!((value - w).abs() < 1e-14 && error == f64::MAX, "{n} {value} {error}");
    }
    sum -= 1.0 / 6.0;
    assert!(e.push(sum).1 < 0.1);
    // equal neighbours: an error of 5 * 2^-52 of the value at the third term
    let mut e = Epsilon::new();
    assert_eq!([e.push(3.0), e.push(3.0), e.push(3.0)], [(3.0, f64::MAX), (3.0, f64::MAX), (3.0, 15.0 * f64::EPSILON)]);
}

/// `points` of `quad` is an `Option`: `None` is QAGS, `Some(&[])` is QAGP without points. The integral of x^2 is 1/3.
#[test]
fn no_points_or_an_empty_list() {
    let g = |x: f64| Ok::<_, ()>(x * x);
    let o = opt(1e-8, 1e-8, 1);
    let (n, e) = (quad(g, 0.0, 1.0, None, &o, &go).unwrap(), quad(g, 0.0, 1.0, Some(&[]), &o, &go).unwrap());
    assert!((n.value - 1.0 / 3.0).abs() < 1e-15 && n.value == e.value && n.abserr == e.abserr);
    assert!(n.pts.is_empty() && n.level.is_empty() && n.ndin.is_empty());
    assert_eq!((e.pts, e.level, e.ndin), (vec![0.0, 1.0], vec![0], vec![false]));
    assert_eq!((n.status, e.status), (Status::Limit, Status::Converged));
    // an infinite range takes no list, not even an empty one
    assert_eq!(quad(g, 0.0, f64::INFINITY, Some(&[]), &o, &go), Err(Error::PointsWithInfinity));
}

/// epsrel may be infinite. For a value of 0 the relative tolerance is then no number, and epsabs alone counts.
#[test]
fn infinite_epsrel() {
    let inf = f64::INFINITY;
    for (epsabs, status) in [(-1.0, Status::Roundoff), (0.0, Status::Converged), (1.0, Status::Converged)] {
        let r = s(|_| 0.0, 0.0, 1.0, &opt(epsabs, inf, 50)).unwrap();
        assert_eq!((r.value, r.abserr, r.neval, r.status), (0.0, 0.0, 21, status));
    }
    let r = s(|x| x, 0.0, 1.0, &opt(-1.0, inf, 50)).unwrap();
    assert_eq!((r.value, r.neval, r.status), (0.5, 21, Status::Converged));
}

/// `quad_rows` gives what `quad` gives and asks for the same places in the same order, a rule at a time.
#[test]
fn a_rule_at_once() {
    let inf = f64::INFINITY;
    let f = |x: f64| (x - 0.3).abs().sqrt() / (1.0 + x * x) + if x > 0.7 { 0.1 } else { 0.0 };
    for (a, b, points, size) in [(0.0, 1.0, None, 21), (2.0, -1.0, Some(&[0.3, 0.7][..]), 21), (0.5, inf, None, 15), (-inf, 1.0, None, 15), (-inf, inf, None, 30)] {
        let o = opt(0.0, 1e-9, 40);
        let (mut one, mut all) = (Vec::new(), Vec::new());
        let r = quad(|x| Ok::<_, ()>((one.push(x), f(x)).1), a, b, points, &o, &go).unwrap();
        let q = quad_rows(
            |x, y| {
                assert_eq!((x.len(), y.len()), (size, size));
                all.extend_from_slice(x);
                y.iter_mut().zip(x).for_each(|(y, x)| *y = f(*x));
                Ok::<_, ()>(())
            },
            a,
            b,
            points,
            &o,
            &go,
        );
        assert_eq!((q.unwrap(), all), (r, one));
    }
    // the order on the whole line is QUADPACK's: the centre, its image, then two nodes and both images
    let mut x = Vec::new();
    quad(|v| Ok::<_, ()>((x.push(v), 0.0).1), -inf, inf, None, &Options::default(), &go).unwrap();
    assert!(x[1] == -x[0] && x[2..].chunks(4).all(|c| c[2] == -c[0] && c[3] == -c[1] && c[0] > c[1]));
    assert_eq!(quad_rows(|_, _| Err("no"), 0.0, 1.0, None, &Options::default(), &go), Err(Error::Integrand("no")));
}
