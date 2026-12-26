//! Inputs from the round-2 outside check review, against roots computed in high precision (`tools/refs_r3.py`;
//! also compared with PARI/GP's polroots, RESULTS.md): every true root lies in a returned disc, and each component of m
//! discs holds m true roots.
mod common;
use common::*;
use polyroots::*;

/// Reference roots: re_hi re_lo im_hi im_lo a line.
fn truth(text: &str) -> Vec<[f64; 4]> {
    text.lines()
        .filter(|l| !l.trim().is_empty())
        .map(|l| {
            let v: Vec<f64> = l.split_whitespace().map(|x| x.parse().unwrap()).collect();
            [v[0], v[1], v[2], v[3]]
        })
        .collect()
}
fn dist(t: &[f64; 4], z: C64) -> f64 {
    ((t[0] - z.re) + t[1]).hypot((t[2] - z.im) + t[3])
}
/// Every true root in a disc, and each component holds as many as it has discs.
fn holds(r: &Roots, t: &[[f64; 4]], what: &str) {
    assert_eq!(r.roots.len(), t.len(), "{what}");
    let n = t.len();
    let mut held = vec![0usize; n];
    for (k, w) in t.iter().enumerate() {
        let i = (0..n).find(|&i| dist(w, r.roots[i]) <= r.radius[i] * (1.0 + 1e-9));
        let i = i.unwrap_or_else(|| {
            let j = (0..n).min_by(|&a, &b| dist(w, r.roots[a]).total_cmp(&dist(w, r.roots[b]))).unwrap();
            panic!(
                "{what}: true root {k} ({:e}, {:e}) is in no disc; nearest value {:?} at {:e}, radius {:e}",
                w[0], w[2], r.roots[j], dist(w, r.roots[j]), r.radius[j]
            )
        });
        held[r.cluster[i]] += 1;
    }
    for i in 0..n {
        assert_eq!(held[r.cluster[i]], r.multiplicity[i], "{what}: component of value {i}, {:?}", r.roots[i]);
    }
}
/// Largest |value - true root| / |true root|, each value matched with the nearest true root not yet taken.
fn error(r: &Roots, t: &[[f64; 4]]) -> f64 {
    let mut left: Vec<&[f64; 4]> = t.iter().collect();
    let mut e = 0.0f64;
    for &z in &r.roots {
        let j = (0..left.len()).min_by(|&a, &b| dist(left[a], z).total_cmp(&dist(left[b], z))).unwrap();
        let w = left.swap_remove(j);
        e = e.max(dist(w, z) / w[0].hypot(w[2]));
    }
    e
}
fn rel(r: &Roots) -> f64 {
    r.roots.iter().zip(&r.radius).map(|(z, d)| if *d == 0.0 { 0.0 } else { d / z.abs() }).fold(0.0, f64::max)
}
const METHODS: [Method; 4] = [Method::Auto, Method::Dense, Method::Structured, Method::Polygon];

/// 2^774 (x-16)^2 x^228 + 2^1020 x^154 + 1: near 16 the running sum passes 2^1074 while the coefficient 2^1020 is still to
/// come, and the scaled evaluation dropped it (round 2: a disc of radius 6.6e-10 at 16, the roots at 16 +- 2.98e-8 i).
#[test]
fn scaled_evaluation_keeps_late_coefficients() {
    let mut a = vec![0.0f64; 231];
    let c = 2f64.powi(774);
    (a[0], a[1], a[2], a[76], a[230]) = (c, -32.0 * c, 256.0 * c, 2f64.powi(1020), 1.0);
    let t = truth(include_str!("data/five-roots.txt"));
    for m in METHODS {
        let r = roots_real(&a, opts(m, true), None).unwrap();
        holds(&r, &t, &format!("{m:?}"));
        assert!(r.converged, "{m:?}");
    }
}

/// The review's degree-250 product of integer linear factors, divided by a power of 2 so that the largest coefficient
/// is 4.5e305, then rounded (round 2: 42 true roots outside every disc).
#[test]
fn degree_250_near_the_top_of_the_range() {
    let a: Vec<f64> = include_str!("data/deg250-coeffs.txt").lines().map(|l| l.parse().unwrap()).collect();
    assert_eq!(a.len(), 251);
    let t = truth(include_str!("data/deg250-roots.txt"));
    for m in METHODS {
        let r = roots_real(&a, opts(m, true), None).unwrap();
        holds(&r, &t, &format!("{m:?}"));
    }
}

/// Repeated one-decimal roots, degree 12 (round 2 kept the first two starts and returned an error of 0.023 with radii
/// of 0.15 |r|; the polygon start of SPEC.md §3 step 6 gives full accuracy). Four of the roots are real.
#[test]
fn repeated_decimal_roots_get_the_polygon_start() {
    let a = [
        1.0,
        -30.0,
        410.54,
        -3388.02,
        18775.3281,
        -73590.2676,
        209141.881304,
        -434148.588816,
        653200.17576976,
        -694536.03875712,
        495310.77880704,
        -212689.17508608,
        41582.71385856,
    ];
    let t = truth(include_str!("data/deg12-roots.txt"));
    let r = roots_real(&a, Options::default(), None).unwrap();
    verify(&re(&a), &r).unwrap();
    holds(&r, &t, "degree 12");
    assert!(rel(&r) < 1e-12, "largest radius/|r| {:e}", rel(&r));
    assert!(error(&r, &t) < 1e-15, "error {:e}", error(&r, &t));
    assert_eq!(r.roots.iter().filter(|z| z.im == 0.0).count(), 4, "{:?}", r.roots);
}

/// Two real roots near -8.3e-131, 1.7e-139 apart (round 2: a complex pair, error 1.7e-8).
#[test]
fn close_real_roots_near_1e_130() {
    let a = [1.0, 1.6648501432331222e-130, 6.929314998558368e-261];
    let t = truth(include_str!("data/quad-roots.txt"));
    let r = roots_real(&a, Options::default(), None).unwrap();
    verify(&re(&a), &r).unwrap();
    holds(&r, &t, "quadratic");
    assert!(error(&r, &t) < 1e-15, "error {:e}", error(&r, &t));
    assert!(r.roots.iter().all(|z| z.im == 0.0), "{:?}", r.roots);
}
