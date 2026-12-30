//! Weights and values of very different size: every pole and zero counted and right, or an error; and flags that are
//! exactly what their definitions say.
mod common;
use aaa::{aaa, never, AaaError, CleanUp, Options, Rational, C64};
use common::*;

fn close(a: f64, b: f64) -> bool {
    (a - b).abs() <= 1e-14 * b.abs()
}

/// Weights 1 and e at the points 0 and 1, values 1 and 2: d = 1 / x + e / (x - 1), so the pole is 1 / (1 + e), the
/// residue e / (1 + e)^2, and |residue| / distance from the samples 0 and 1 is 1 / (1 + e) for e <= 1.
#[test]
fn a_small_weight_has_its_pole() {
    let (mut found, mut refused) = (0, 0);
    for k in 0..2098 {
        // the ratio 2^-k in different places of the range
        for top in [1023, 0, k - 1074] {
            if !(-1074..=1023).contains(&top) || !(-1074..=1023).contains(&(top - k)) {
                continue;
            }
            let two = |e: i32| 2f64.powi(e / 2) * 2f64.powi(e - e / 2);
            let r = Rational::new(&[0.0, 1.0], &[1.0, 2.0], &[two(top), two(top - k)]).unwrap();
            match r.poles(&never) {
                Ok(p) => {
                    let e = two(-k);
                    assert_eq!((p.list.len(), p.at_infinity), (1, 0), "{k}");
                    let q = p.list[0];
                    let off = if q.support == 1 { -e / (1.0 + e) } else { 1.0 / (1.0 + e) };
                    assert!(close(q.offset.re, off) && q.isolated && q.radius < 1e-14 * off.abs(), "{k} {q:?}");
                    assert!(close(q.residue.re, e / (1.0 + e) / (1.0 + e)), "{k} {q:?}");
                    assert!(close(r.influence(&q, &[0.0, 1.0]), 1.0 / (1.0 + e)), "{k} {q:?}");
                    checked_roots(&r, "two weights");
                    found += 1;
                }
                Err(e) => {
                    assert!(e == AaaError::Range && k > 900, "{k} {e}");
                    refused += 1;
                }
            }
        }
    }
    assert!(found >= 2000 && refused > 1000, "{found} {refused}");
}

#[test]
fn weights_from_1e_minus_307_to_1e307() {
    // no pole or zero is lost: a full and checked list or an error
    let mut g = Rng(17);
    let (mut listed, mut refused) = (0, 0);
    for it in 0..750 {
        let m = 2 + g.below(8);
        let half = [20.0, 100.0, 307.0][it % 3];
        let (mut c, mut w) = (|| C64::new(g.sym(), g.sym()), Vec::new());
        let (z, f): (Vec<C64>, Vec<C64>) = ((0..m).map(|_| c()).collect(), (0..m).map(|_| c()).collect());
        for _ in 0..m {
            let s = 10f64.powf(half * g.sym());
            w.push(C64::new(g.sym() * s, g.sym() * s));
        }
        let re = |v: &[C64]| v.iter().map(|x| x.re).collect::<Vec<f64>>();
        let mut see = |e: Option<AaaError>| match e {
            None => listed += 1,
            Some(e) => {
                assert!(e == AaaError::Range && it % 3 == 2, "{it} {e}");
                refused += 1;
            }
        };
        let r = Rational::new(&z, &f, &w).unwrap();
        let q = Rational::new(&re(&z), &re(&f), &re(&w)).unwrap();
        match (r.poles(&never).err().or(r.zeros(&never).err()), q.poles(&never).err().or(q.zeros(&never).err())) {
            (None, None) => {
                checked_roots(&r, &format!("complex {it}"));
                checked_roots(&q, &format!("real {it}"));
                see(None);
            }
            (a, b) => see(a.or(b)),
        }
    }
    assert!(listed > 500 && refused > 90, "{listed} {refused}");
}

#[test]
fn values_of_very_different_size() {
    // zeros of (1 / x) f_0 + f_1 / (x - 1): 1 / (1 + e) with e = f_1 w_1 / (f_0 w_0)
    let one = |f: [f64; 2], w: [f64; 2]| Rational::new(&[0.0, 1.0], &f, &w).unwrap().zeros(&never);
    let q = one([1e200, 1e-60], [1.0, 1.0]).unwrap().list[0];
    assert!(close(q.offset.re, -1e-260) && q.support == 1 && q.radius > 0.0 && q.radius < 1e-273, "{q:?}");
    assert_eq!(one([1e300, 1e-30], [1.0, 1.0]).unwrap_err(), AaaError::Range);
    // the products are below the range of f64, their quotient isn't
    let q = one([1e-200, 1e-160], [1e-160, 1e-200]).unwrap().list[0];
    assert!(close(q.value.re, 0.5) && q.isolated, "{q:?}");
    let q = one([1e-320, 2.0], [1.0, 1e-320]).unwrap().list[0];
    assert!((q.value.re - 1.0 / 3.0).abs() < 1e-14, "{q:?}");
    // residues in the range though points, values and weights are far from 1: e / (1 + e)^2 times the two scales
    for (z, f, e) in [(1e200, 1e-250, 1e-100), (1e-90, 1e150, 1e-200), (1e300, 1e-300, 1e-250), (1e150, 1e150, 1e-270)] {
        let r = Rational::new(&[0.0, z], &[f, 2.0 * f], &[1.0, e]).unwrap();
        let q = r.poles(&never).unwrap().list[0];
        assert!((q.residue.re / (z * f * e) - 1.0).abs() < 1e-13, "{q:?}");
        assert!((r.influence(&q, &[0.0, z]) / f - 1.0).abs() < 1e-13, "{q:?}");
        checked_roots(&r, "scaled");
    }
}

#[test]
fn points_at_many_scales() {
    // points down to 1e-100 or beside each other at several scales: the poles are found
    let mut g = Rng(23);
    for it in 0..120 {
        let m = 3 + g.below(20);
        let low = [8.0, 14.0, 50.0, 100.0][it % 4];
        let z: Vec<f64> = (0..m).map(|_| 10f64.powf(-low * g.unit()) * if g.unit() < 0.5 { -1.0 } else { 1.0 }).collect();
        let (f, w): (Vec<f64>, Vec<f64>) = (0..m).map(|_| (g.sym(), g.sym())).unzip();
        checked_roots(&Rational::new(&z, &f, &w).unwrap(), &format!("scales {it}"));
        everything(&z, &f, Options::default(), &format!("fit {it}"));
    }
    let (fit, ..) = everything(&[1.0, 1e-6, 1e-12, 1e-19, 1e-25], &[-2.0, -2.0, -1.0, 0.0, 0.0], Options::default(), "graded");
    assert_ne!(fit.clean_up, CleanUp::Failed);
    // seen from a far point several others look equally near: the search for the nearest has to go on from the one found
    let z = [-8.3e-41, 2.6e-49, 3.51e-17, 1.2e-7, -4e-16, 3.1166017416172926e-7, -2.26e-42, 3.804930687911417e-39, 1.0453e-14,
        -1.71e-27, 1.2330350484874117e-24, 3.0023e-7, 2.0226946968067823e-45, -2e-44, 9.2e-9, -1.84569902e-9, 3.82e-21];
    let f = [1.0, 0.0, 1.0, 0.0, 1.0, 2.0, 2.0, 2.0, 0.0, 2.0, 1.0, 3.0, 2.0, 3.0, 1.0, 3.0, 0.0];
    everything(&z, &f, Options { tol: 0.0, ..Options::default() }, "nearest point");
}

#[test]
fn a_failed_clean_up_leaves_the_fit() {
    // weights 1e200 and more apart: no poles, but the approximation is there, and says so
    let (z, f) = ([0.0, -6e-117, -2.0, 3e-30], [0.04, 5e-269, 5e-265, 2e-204]);
    let fit = checked(&z, &f, Options { tol: 0.0, ..Options::default() }, "failed");
    assert_eq!(fit.clean_up, CleanUp::Failed);
    assert!(fit.r.poles(&never).is_err());
    let plain = checked(&z, &f, Options { tol: 0.0, clean_up: None, ..Options::default() }, "plain");
    assert_eq!((fit.r, fit.max_error, plain.clean_up), (plain.r, plain.max_error, CleanUp::NotRun));
}

#[test]
fn converged_is_relative_error_against_tol() {
    let z = [8.0, 0.0, 11.0, 12.0];
    let f = [0.18388170202221524, 1.7493122799604024, 0.1994423424319746, -0.8766212587420871];
    let o = Options { tol: 0.5157552227712278, mmax: 2, clean_up: None };
    let fit = checked(&z, &f, o, "tol = error");
    assert!(fit.converged && fit.relative_error == o.tol);
    let mut g = Rng(29);
    for it in 0..600 {
        let m = 4 + g.below(6);
        let (z, f): (Vec<f64>, Vec<f64>) = (0..m).map(|i| (i as f64 + 0.5 * g.unit(), g.sym())).unzip();
        let o = Options { tol: 0.0, mmax: 2, clean_up: None };
        let e = aaa(&z, &f, o, &never).unwrap().relative_error;
        for (tol, yes) in [(e, true), (e * (1.0 - 1e-15), false), (e / 1.0005, false)] {
            let fit = checked(&z, &f, Options { tol, ..o }, &format!("{it}"));
            assert_eq!(fit.converged, yes || fit.relative_error <= tol, "{it} {tol:e}");
        }
        // reaching the tolerance exactly is enough: no third point, though there is room for one
        let fit = checked(&z, &f, Options { tol: e, mmax: 3, clean_up: None }, &format!("{it}"));
        assert!(fit.converged && fit.support.len() <= 2, "{it}");
    }
}

#[test]
fn an_error_beyond_the_range_is_infinite() {
    let (z, f) = ([0.0, 1.0, 2.0, 3.0], [1.7e308, -1.7e308, 1.7e308, -1.7e308]);
    let fit = checked(&z, &f, Options { mmax: 1, ..Options::default() }, "largest");
    assert_eq!((fit.max_error, fit.relative_error, fit.converged), (f64::INFINITY, 2.0, false));
    let fit = checked(&z, &f, Options { tol: 1.7e308, ..Options::default() }, "any error will do");
    assert!(fit.converged && fit.support.len() == 1);
}

#[test]
fn complex_values_at_real_points_have_complex_residues() {
    // r = (1 / x + 2 i e / (x - 1)) / (1 / x + e / (x - 1)): the pole 1 / (1 + e) is real, its residue isn't
    let e = 0.5;
    let c = |re, im| C64::new(re, im);
    let r = Rational::new(&[c(0.0, 0.0), c(1.0, 0.0)], &[c(1.0, 0.0), c(0.0, 2.0)], &[c(1.0, 0.0), c(e, 0.0)]).unwrap();
    let q = checked_roots(&r, "complex values").0.list[0];
    // n / d' = ((1 + e) - 2 i (1 + e)) / (-(1 + e)^3 / e)
    let s = -e / (1.0 + e) / (1.0 + e);
    assert!(q.offset.im == 0.0 && close(q.residue.re, s) && close(q.residue.im, -2.0 * s), "{q:?}");
}

#[test]
fn a_zero_at_a_support_point_inside_another_disc() {
    // 1 / (x + 1) + 1 / (x - 1) has the zero 0, and 0 is a support point with value 0 as well: a double zero of n
    let r = Rational::new(&[-1.0, 0.0, 1.0], &[1.0, 0.0, 1.0], &[1.0, 3.0, 1.0]).unwrap();
    let z = checked_roots(&r, "double zero").1;
    assert_eq!(z.list.len(), 2);
    assert!(z.list.iter().all(|z| !z.isolated), "{z:?}");
}

#[test]
fn the_radius_has_the_error_of_the_leading_coefficient() {
    // weights 1 + k U and -1 at 1 and -1: the sum is k U exactly, not far from its rounding error, and the pole
    // is -(2 + k U) / (k U), 1 away from it at the node 1: radius = (|d| + error) prod / (k U - error)
    for k in [44.0, 64.0, 1024.0] {
        let u = f64::EPSILON / 2.0;
        let r = Rational::new(&[1.0, -1.0], &[1.0, 2.0], &[1.0 + k * u, -1.0]).unwrap();
        let (p, _) = checked_roots(&r, "leading");
        let q = p.list[0];
        let lead = k * u - (2.0 + 8.0) * u * (2.0 + k * u);
        // the least it can be: error (m + 24) U (|w_k| + |off w_j / (p - z_j)|) times |p - z_j|
        let (near, far) = (q.offset.re.abs(), q.offset.re.abs() + 2.0);
        let least = 26.0 * u * (1.0 + near / far) * far / lead;
        assert!(q.radius >= least * (1.0 - 1e-9), "{k} {q:?} {least:e}");
        assert!(q.radius <= 2.1 * least, "{k} {q:?} {least:e}");
    }
}

#[test]
fn polynomials_of_many_degrees() {
    // several poles at infinity and others far away in no determined place: always a list
    let mut g = Rng(31);
    for it in 0..500 {
        let (m, degree) = (2 + g.below(158), g.below(7));
        let mut x: Vec<f64> = (0..m).map(|_| g.sym()).collect();
        x.sort_by(f64::total_cmp);
        let c: Vec<f64> = (0..=degree).map(|_| g.below(7) as f64 - 3.0).collect();
        let f: Vec<f64> = x.iter().map(|x| c.iter().fold(0.0, |s, c| s * x + c)).collect();
        let clean_up = if g.below(3) == 0 { None } else { Some(1e-13) };
        let (fit, ..) = everything(&x, &f, Options { clean_up, ..Options::default() }, &format!("polynomial {it} {c:?}"));
        assert_ne!(fit.clean_up, CleanUp::Failed);
    }
}

/// Values over more than 250 decades at ordinary points: columns of the triangle near the lower end of f64.
#[test]
fn small_values_at_ordinary_points() {
    let z = [0.0, 1.0, 2.0, 3.0, 4.0];
    for s in [1e-200, 1e-260, 1e-280, 1e-300, 1e-310] {
        let v = [0.0, 1.0, -1.0, s, 2.0 * s];
        // (4 and 5 have no common divisor: all values come in all places)
        for i in (0..3125).step_by(4) {
            let f: Vec<f64> = (0..5).map(|k| v[i / 5usize.pow(k) % 5]).collect();
            for tol in [1e-13, 0.0] {
                checked(&z, &f, Options { tol, ..Options::default() }, &format!("{f:?}"));
            }
        }
    }
    let half = [-1.0, -0.5, 0.0, 0.5, 1.0];
    let fit = checked(&half, &[0.0, 0.0, 1.0, 1e-150, 1e-300], Options { tol: 0.0, ..Options::default() }, "decay");
    assert!(fit.errors.len() == 3 && fit.max_error <= 1.0001e-150, "{fit:?}");
    // 10^(-d x) for x >= 0, 0 before
    for n in 4..=60 {
        for d in (256..=308).step_by(13) {
            let x = line(-1.0, 1.0, n);
            let f: Vec<f64> = x.iter().map(|x| if *x < 0.0 { 0.0 } else { 10f64.powf(-(d as f64) * x) }).collect();
            checked(&x, &f, Options { tol: 0.0, ..Options::default() }, &format!("{n} {d}"));
        }
    }
}

#[test]
fn a_root_from_whose_place_newton_goes_elsewhere() {
    // one of the isolated zeros lies 1e-32 from a support point but is known only to 1e-31, so that Newton's method from
    // the place listed leaves its disc; the disc holds a zero all the same (seen with 700 digits)
    let c = |re, im| C64::new(re, im);
    let z = [c(1e0, 1.3878277987202032e-84), c(1.1835556146955713e-53, -4.378103521064609e-53), c(1e0, 4.572451084550592e-20), c(1e0, 1.0649957462219947e-26), c(-1.0076738285982835e-30, 8.190109514753515e-32), c(1.0000000000000018e0, 9.804102862329981e-16), c(1e0, -6.020344220687204e-48)];
    let f = [c(4.353076452495557e-1, 1.6103027562977057e-1), c(-9.940270931864574e-1, -8.162032260602594e-1), c(-8.132563676646161e-1, 1.9497575369320574e-1), c(4.0566190617316633e-1, -5.521775451335671e-1), c(2.0443678953781808e-1, -9.428905564506631e-1), c(-3.869822748068996e-2, -8.8459507770079e-1), c(-6.610747654584952e-1, 5.548134100571067e-2)];
    let w = [c(8.186112451875365e-59, -1.4177815034472219e-58), c(-2.1564712767677448e-67, 4.170465304383593e-67), c(-1.0109273425560973e-1, -2.541159591735863e-1), c(-6.034874803172817e-1, 2.5411595917358826e-1), c(3.7045196525368485e-46, -5.679404379230357e-46), c(7.045802145729034e-1, 0e0), c(1.3270563997520071e-22, 2.8982456512156783e-22)];
    checked_roots(&Rational::new(&z, &f, &w).unwrap(), "near a support point");
}
