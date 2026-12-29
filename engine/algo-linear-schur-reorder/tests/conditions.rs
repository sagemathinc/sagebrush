//! Condition numbers of the leading cluster beside their exact values from check/.
mod common;
use common::*;
use schur_reorder::*;

#[test]
fn by_hand() {
    // T = [1 x; 0 1 + d]: X = -x / d, K = -d
    for (x, d) in [(1.0, 1.0), (3.0, 0.25), (-1e8, 1.0), (1.0, 1e-9)] {
        let c = cluster_condition(&[1.0, 0.0, x, 1.0 + d], 2, 1, &never).unwrap();
        let d = (1.0 + d) - 1.0;
        assert!((c.s * (x / d).hypot(1.0) - 1.0).abs() < 1e-15);
        assert!((c.sep / d - 1.0).abs() < 1e-15);
        assert_eq!((c.mean, c.norm), (C64::ONE, (1.0f64).max(x.abs() + 1.0 + d)));
    }
    // no coupling, two pairs at distance 3 on the real line: s = 1, K = 3 I + rotation parts
    let mut t = vec![0.0; 16];
    for (j, x) in [(0, 0.0), (2, 3.0)] {
        (t[j * 5], t[j * 5 + 5], t[j * 5 + 1], t[j * 5 + 4]) = (x, x, -1.0, 1.0);
    }
    let c = cluster_condition(&t, 4, 2, &never).unwrap();
    assert_eq!((c.s, c.mean), (1.0, C64::ZERO));
    for m in [0, 4] {
        let c = cluster_condition(&t, 4, m, &never).unwrap();
        assert_eq!((c.s, c.sep, c.norm), (1.0, 4.0, 4.0));
        assert_eq!(c.mean.re, if m == 0 { 0.0 } else { 1.5 });
    }
    for m in [1, 3, 5, usize::MAX] {
        assert_eq!(cluster_condition(&t, 4, m, &never), Err(Error::CutsBlock));
    }
}

/// One run of random forms in four parts, which run side by side: each makes all forms and judges every fourth one.
fn exact_values(part: usize) {
    let mut r = Rng(21);
    let (mut below, mut most, mut seen) = (0, 1.0f64, 0);
    for i in 0..4000 {
        let n = 2 + r.below(9);
        let kind = [0, 0, 1, 3, 4, 7, 9, 5][i % 8];
        macro_rules! go {
            ($t:ty, $plain:expr) => {{
                let t = form::<$t>(&mut r, n, kind);
                let m = (1..n).find(|m| *m >= i % n && t[m + (m - 1) * n] == <$t>::default()).unwrap_or(0);
                if m == 0 || i % 4 != part {
                    continue;
                }
                let c = cluster_condition(&t, n, m, &never).unwrap();
                let sum = (0..m).fold(C64::ZERO, |s, j| s + C64::new(t[j * (n + 1)].parts().0, t[j * (n + 1)].parts().1));
                assert!((c.mean - sum.scale(1.0 / m as f64)).abs() <= 1e-14 * c.norm, "{c:?} {sum:?}");
                let Ok(x) = reorder_check::exact(n, &$plain(&t), m) else {
                    // a common eigenvalue: nothing but rounding keeps K from being singular
                    assert!(c.sep < 1e-12 * c.norm, "{c:?}");
                    continue;
                };
                // relative error of a solve: about eps norm / sep
                let tol = 1e-14 + 1e-13 * c.norm / x.sep1;
                if tol > 1e-3 {
                    continue;
                }
                assert!((c.s / x.s - 1.0).abs() <= tol, "{} {c:?} {x:?}", NAMES[kind]);
                assert!(c.sep >= x.sep1 * (1.0 - tol), "{} {c:?} {x:?}", NAMES[kind]);
                assert!(x.s <= x.projector * (1.0 + 1e-12) && x.projector <= x.s * (m.min(n - m) as f64).sqrt() * (1.0 + 1e-6));
                seen += 1;
                below += (c.sep > x.sep1 * (1.0 + 1e-6)) as usize;
                most = most.max(c.sep / x.sep1);
            }};
        }
        if i % 3 == 0 { go!(C64, complex) } else { go!(f64, |t: &[f64]| t.to_vec()) }
    }
    println!("{seen} estimates, {below} not exact, at most {most} times too large");
    assert!(seen > 400 && below > 0 && below < seen / 2 && most < 4.0, "{seen} {below} {most}");
}

#[test]
fn exact_values_0() {
    exact_values(0);
}
#[test]
fn exact_values_1() {
    exact_values(1);
}
#[test]
fn exact_values_2() {
    exact_values(2);
}
#[test]
fn exact_values_3() {
    exact_values(3);
}

/// Beyond the size of a small solve: the recursion against the equation's definition, by the cluster's transposed problem.
/// s and sep of diag blocks are unchanged by a unitary similarity inside T11, which reordering inside the cluster is.
#[test]
fn larger_forms() {
    let mut r = Rng(23);
    for n in [20, 45, 80] {
        let t = form::<f64>(&mut r, n, 0);
        let half: Vec<bool> = (0..n).map(|_| r.below(2) == 0).collect();
        let x = ordschur(&t, None, n, &half, &never).unwrap();
        let c = cluster_condition(&x.t, n, x.m, &never).unwrap();
        let keys: Vec<f64> = (0..n).map(|i| if i < x.m { 10.0 + (i / 3) as f64 } else { (i / 5) as f64 / n as f64 }).collect();
        let y = ordschur_clusters(&x.t, None, n, &keys, &never).unwrap();
        // (a pair at the border keeps the larger key, so the cluster has the same order)
        let d = cluster_condition(&y.t, n, x.m, &never).unwrap();
        assert!((c.s / d.s - 1.0).abs() < 1e-12 * c.norm / c.sep, "{c:?} {d:?}");
        assert!(c.sep / d.sep < 5.0 && d.sep / c.sep < 5.0);
        assert!((c.mean - d.mean).abs() < 1e-13);
    }
}

/// The two promises that the condition numbers are for, on forms with an eigenvalue known to be sensitive.
#[test]
fn first_order_bounds() {
    let mut r = Rng(29);
    for _ in 0..300 {
        let n = 6;
        let t = form::<C64>(&mut r, n, 1);
        let c = cluster_condition(&t, n, 3, &never).unwrap();
        let d = 1e-3 * c.sep.min(c.s) / (1.0 + c.norm);
        if d < 1e-11 {
            continue;
        }
        // a perturbed upper triangle keeps the form; the mean moves by the diagonal's mean only
        let e: Vec<C64> = (0..n * n).map(|i| if i % n <= i / n { C64::new(r.normal(), r.normal()).scale(d) } else { C64::ZERO }).collect();
        let size = e.iter().map(|x| x.norm_sqr()).sum::<f64>().sqrt();
        let p: Vec<C64> = t.iter().zip(&e).map(|(a, b)| *a + *b).collect();
        let m = cluster_condition(&p, n, 3, &never).unwrap();
        assert!((m.mean - c.mean).abs() <= 1.01 * size / c.s);
    }
}

/// Eigenvalues shared by both parts, far couplings, both ends of the range: finite numbers, never NaN.
#[test]
fn degenerate() {
    let mut r = Rng(31);
    for i in 0..600 {
        let n = 2 + r.below(30);
        let mut t = form::<f64>(&mut r, n, [2, 6, 8, 10, 11][i % 5]);
        if i % 7 == 0 {
            t.iter_mut().for_each(|x| *x *= 1e-300);
        }
        for m in 0..=n {
            match cluster_condition(&t, n, m, &never) {
                Ok(c) => assert!(c.s >= 0.0 && c.s <= 1.0 && c.sep >= 0.0 && c.sep.is_finite() && c.mean.is_finite(), "{c:?}"),
                Err(e) => assert_eq!(e, Error::CutsBlock),
            }
        }
    }
    let c = cluster_condition(&[1.0, 0.0, 1.0, 1.0], 2, 1, &never).unwrap();
    assert!(c.s <= f64::EPSILON && c.sep <= f64::EPSILON);
    let c = cluster_condition(&[0.0; 4], 2, 1, &never).unwrap();
    assert_eq!((c.s, c.norm), (1.0, 0.0));
    assert!(c.sep <= f64::MIN_POSITIVE);
}

/// The mean has an imaginary part if the form is complex.
#[test]
fn mean_of_a_complex_cluster() {
    let z = |a, b| C64::new(a, b);
    let o = C64::ZERO;
    for s in [1.0, 2f64.powi(-1000), 2f64.powi(1000)] {
        let t = [z(1.0, 2.0), o, o, z(1.0, 0.0), z(3.0, -8.0), o, o, z(0.0, 1.0), z(-1.0, 5.0)].map(|x| x.scale(s));
        for (m, mean) in [(0, o), (1, z(1.0, 2.0)), (2, z(2.0, -3.0)), (3, z(1.0, -1.0 / 3.0))] {
            let c = cluster_condition(&t, 3, m, &never).unwrap();
            assert!((c.mean - mean.scale(s)).abs() <= 1e-15 * s, "{m} {c:?}");
        }
    }
}

/// Numbers beyond the range are an error, not infinities.
#[test]
fn beyond_the_range() {
    let m = 1.7e308;
    // sep = 2 m; norm = 2 m, with s and sep in range; both, for a trivial cluster
    for (t, k) in [([m, 0.0, 0.0, -m], 1), ([1.0, 0.0, m, m], 1), ([1.0, 0.0, m, m], 0), ([1.0, 0.0, m, m], 2)] {
        assert_eq!(cluster_condition(&t, 2, k, &never), Err(Error::Overflow));
        let half = t.map(|x| 0.25 * x);
        let c = cluster_condition(&half, 2, k, &never).unwrap();
        assert!(c.sep.is_finite() && c.norm.is_finite());
    }
}

/// The exception to "s is a lower bound" (SPEC.md, "Condition numbers"): eigenvalues 1e-20 and 2e-20 beside 1, not to be
/// told apart by rounding. The pivot is replaced; sep, not s, shows it.
#[test]
fn replaced_pivots_show_in_sep() {
    let c = cluster_condition(&[1.0, 0.0, 0.0, 0.0, 1e-20, 0.0, 0.0, 5e-20, 2e-20], 3, 2, &never).unwrap();
    assert!(c.s > 0.99 && c.sep <= f64::EPSILON * c.norm, "{c:?}");
}

/// Both parts have the eigenvalue 0, so sep = 0, but the estimate of ||K^-1|| misses the huge entries that the replaced
/// pivot makes: round 2 answered s = 0.5 with sep = 0.577.
#[test]
fn a_common_eigenvalue_is_never_well_separated() {
    #[rustfmt::skip]
    let rows = [1, 1, 1, 0, 0, 0,  0, 0, -1, 0, -1, -1,  0, 0, 1, -1, 0, 0,  0, 0, 0, -1, 0, -1,  0, 0, 0, 0, -1, 0,  0, 0, 0, 0, 0, 0];
    for f in [1.0, 2f64.powi(-1000), 2f64.powi(1000), 3.0] {
        let t: Vec<f64> = (0..36).map(|i| rows[i % 6 * 6 + i / 6] as f64 * f).collect();
        let z: Vec<C64> = t.iter().map(|x| C64::new(*x, 0.0)).collect();
        for c in [cluster_condition(&t, 6, 5, &never).unwrap(), cluster_condition(&z, 6, 5, &never).unwrap()] {
            assert!(c.sep <= f64::EPSILON * f, "{f} {c:?}");
        }
    }
}

/// The same for random triangular forms with entries -1, 0 and 1, exactly or nearly: sep is never above the smallest distance of two eigenvalues, one of each part.
#[test]
fn sep_is_at_most_the_gap() {
    let mut r = Rng(37);
    let mut common = 0;
    for i in 0..200000 {
        let (n, wide) = (2 + r.below(6), i % 4 == 0);
        let m = 1 + r.below(n - 1);
        let t: Vec<f64> = (0..n * n).map(|i| if i % n > i / n { 0.0 } else { r.below(3) as f64 - 1.0 + if wide { 1e-3 * r.normal() } else { 0.0 } }).collect();
        let gap = (0..m).flat_map(|a| (m..n).map(move |b| (a, b))).fold(f64::INFINITY, |g, (a, b)| g.min((t[a * (n + 1)] - t[b * (n + 1)]).abs()));
        let most = gap.max(f64::EPSILON * t.iter().fold(0.0, |m: f64, x| m.max(x.abs())));
        let sep = if i % 2 == 0 { cluster_condition(&t, n, m, &never) } else { cluster_condition(&t.iter().map(|x| C64::new(0.0, *x)).collect::<Vec<_>>(), n, m, &never) }.unwrap().sep;
        assert!(sep <= most.max(f64::MIN_POSITIVE), "{sep} {most} {n} {m} {t:?}");
        common += (gap == 0.0) as usize;
    }
    assert!(common > 50000, "{common}");
}
