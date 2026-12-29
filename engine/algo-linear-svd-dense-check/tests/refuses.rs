//! The check accepts right answers known by hand and refuses broken ones.
use svd_check::*;

fn re(x: &[f64]) -> Vec<Z> {
    x.iter().map(|x| (*x, 0.0)).collect()
}
const T: f64 = 2e-15;

/// A = [3 0; 4 5] by columns: [3, 4, 0, 5]; s = 3 sqrt 5, sqrt 5; V = [1 -1; 1 1] / sqrt 2, U = [1 -3; 3 1] / sqrt 10.
fn good() -> (Vec<Z>, Vec<Z>, Vec<f64>, Vec<Z>) {
    let (a, b) = (0.1f64.sqrt(), 0.5f64.sqrt());
    (re(&[3.0, 4.0, 0.0, 5.0]), re(&[a, 3.0 * a, -3.0 * a, a]), vec![45f64.sqrt(), 5f64.sqrt()], re(&[b, b, -b, b]))
}

#[test]
fn accepts_a_right_answer() {
    let (a, u, s, v) = good();
    let r = verify(2, 2, &a, 2, &u, &s, 2, &v, T).unwrap();
    assert!(r.value_bound < 1e-15);
    // the other sign of a pair is as good
    let f = |x: &[Z]| x.iter().enumerate().map(|(i, z)| if i < 2 { (-z.0, z.1) } else { *z }).collect::<Vec<_>>();
    verify(2, 2, &a, 2, &f(&u), &s, 2, &f(&v), T).unwrap();
    // a phase too, on both
    let g = |x: &[Z]| x.iter().enumerate().map(|(i, z)| if i < 2 { (0.0, z.0) } else { *z }).collect::<Vec<_>>();
    verify(2, 2, &a, 2, &g(&u), &s, 2, &g(&v), T).unwrap();
    verify(0, 3, &[], 0, &[], &[], 3, &re(&[1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0]), T).unwrap();
    verify(1, 1, &re(&[0.0]), 1, &re(&[1.0]), &[0.0], 1, &re(&[1.0]), T).unwrap();
}

#[test]
fn accepts_huge_and_tiny() {
    for f in [1e307, 1e-307] {
        let (a, u, s, v) = good();
        let a: Vec<Z> = a.iter().map(|z| (z.0 * f, 0.0)).collect();
        let s: Vec<f64> = s.iter().map(|s| s * f).collect();
        verify(2, 2, &a, 2, &u, &s, 2, &v, T).unwrap();
    }
}

#[test]
fn refuses_broken_ones() {
    let (a, u, s, v) = good();
    let no = |a: &[Z], cu, u: &[Z], s: &[f64], cv, v: &[Z], why: &str| {
        let e = verify(2, 2, a, cu, u, s, cv, v, T).unwrap_err();
        assert!(e.contains(why), "{e}");
    };
    // the order, the sign, NaN and infinity of the values
    let (sw, vw) = ([u[2], u[3], u[0], u[1]], [v[2], v[3], v[0], v[1]]);
    no(&a, 2, &sw, &[s[1], s[0]], 2, &vw, "descending");
    no(&a, 2, &[u[0], u[1], (-u[2].0, 0.0), (-u[3].0, 0.0)], &[s[0], -s[1]], 2, &v, "s[1]");
    no(&a, 2, &u, &[f64::NAN, s[1]], 2, &v, "s[0]");
    no(&a, 2, &u, &[f64::INFINITY, s[1]], 2, &v, "s[0]");
    // one value a little off; one sign flipped on one side only; V instead of V^T
    no(&a, 2, &u, &[s[0], s[1] * (1.0 + 1e-13)], 2, &v, "A - U S V");
    no(&a, 2, &[(-u[0].0, 0.0), (-u[1].0, 0.0), u[2], u[3]], &s, 2, &v, "A - U S V");
    no(&a, 2, &u, &s, 2, &[v[0], v[2], v[1], v[3]], "A - U S V");
    // the right product from factors that aren't orthogonal
    let half: Vec<Z> = u.iter().map(|z| (z.0 * 2.0, 0.0)).collect();
    no(&a, 2, &half, &[s[0] / 2.0, s[1] / 2.0], 2, &v, "U isn't");
    let mut w = v.clone();
    w[3].0 += 1e-13;
    no(&a, 2, &u, &s, 2, &w, "V isn't");
    let mut w = u.clone();
    w[0] = (f64::NAN, 0.0);
    no(&a, 2, &w, &s, 2, &v, "U isn't");
    // a phase on one side; the conjugate of a complex answer
    let g: Vec<Z> = u.iter().map(|z| (0.0, z.0)).collect();
    no(&a, 2, &g, &s, 2, &v, "A - U S V");
    let c = 0.5f64.sqrt();
    let (b, bu, bv) = ([(c, 0.0), (0.0, c)], [(c, 0.0), (0.0, c)], re(&[1.0]));
    verify(2, 1, &b, 1, &bu, &[1.0], 1, &bv, T).unwrap();
    assert!(verify(2, 1, &b, 1, &[(c, 0.0), (0.0, -c)], &[1.0], 1, &bv, T).is_err());
    // shapes
    no(&a, 1, &u[..2], &s, 2, &v, "shapes");
    no(&a, 2, &u, &s[..1], 2, &v, "shapes");
    no(&a, 2, &u[..3], &s, 2, &v, "size");
    no(&re(&[3.0, 4.0, 0.0, f64::NAN]), 2, &u, &s, 2, &v, "finite");
}

#[test]
fn counts_and_refuses_bidiagonal_values() {
    // [1 1; 0 1]: the golden ratio and its reciprocal
    let g = (1.0 + 5f64.sqrt()) / 2.0;
    assert_eq!([0.5, 0.7, 1.0, 1.7].map(|x| count_below(&[1.0, 1.0], &[1.0], x)), [0, 1, 1, 2]);
    verify_bidiagonal(&[1.0, 1.0], &[1.0], &[g, 1.0 / g], 1e-15).unwrap();
    assert!(verify_bidiagonal(&[1.0, 1.0], &[1.0], &[g, 1.0 / g * (1.0 + 1e-14)], 1e-15).is_err());
    assert!(verify_bidiagonal(&[1.0, 1.0], &[1.0], &[1.0 / g, g], 1e-15).is_err());
    assert!(verify_bidiagonal(&[1.0, 1.0], &[1.0], &[g, g], 1e-15).is_err());
    // graded: 1e-200 off by one part in 1e13 is refused, though it is nothing next to 1
    let (d, e) = ([1.0, 1e-100, 1e-200], [0.0, 0.0]);
    verify_bidiagonal(&d, &e, &d, 1e-15).unwrap();
    assert!(verify_bidiagonal(&d, &e, &[1.0, 1e-100, 1e-200 * (1.0 + 1e-13)], 1e-15).is_err());
}

/// The review's 2 x 1 case: the value is off by 9.4e-17 of |A|, and the bound used to say 0.
#[test]
fn the_bound_counts_its_own_rounding() {
    let (a, u, s) = ([1.0109024341307202, 1.2956510745687106], [0.6151432475999078, 0.7884153632015541], 1.6433610188763972);
    let r = verify(2, 1, &re(&a), 1, &re(&u), &[s], 1, &re(&[1.0]), T).unwrap();
    assert!(r.value_bound >= 9.4e-17 && r.value_bound < 1e-15, "{:e}", r.value_bound);
    // s^2 = a^2 + b^2 exactly: for (3, 4), s = 5 and any s next to it, the bound covers the true error
    for ulps in -3i64..=3 {
        let s = f64::from_bits((5f64.to_bits() as i64 + ulps) as u64);
        let r = verify(2, 1, &re(&[3.0, 4.0]), 1, &re(&[0.6, 0.8]), &[s], 1, &re(&[1.0]), T).unwrap();
        assert!(r.value_bound >= (s - 5.0).abs() / 5.0, "{ulps}");
    }
}

#[test]
fn a_zero_matrix_has_zero_values() {
    let i = re(&[1.0, 0.0, 0.0, 1.0]);
    let z = re(&[0.0; 4]);
    verify(2, 2, &z, 2, &i, &[0.0, 0.0], 2, &i, 1e-13).unwrap();
    for s in [[1e-14, 1e-14], [1e-14, 0.0], [5e-324, 0.0]] {
        assert!(verify(2, 2, &z, 2, &i, &s, 2, &i, 1e-13).unwrap_err().contains("zero matrix"));
    }
}

#[test]
fn bidiagonal_values_at_the_ends_of_the_range() {
    // the review's: s_2 = 1.39185e-305, and the wrong 1.38580e-305 is refused
    let (d, e) = ([8.686938329501414e-306, 1.3858023350560177e-305, 1e-135], [1.012832623849973e-306, 6.317611169140204e-304]);
    let at = |x: f64, t: f64| (count_below(&d, &e, x * (1.0 - t)), count_below(&d, &e, x * (1.0 + t)));
    assert_eq!(at(1.39185e-305, 1e-5), (1, 2));
    assert!(verify_bidiagonal(&d, &e, &[1e-135, 1.38580e-305, 8.6638e-306], 1e-3).is_err());
    // golden ratio at both ends
    let g = (1.0 + 5f64.sqrt()) / 2.0;
    for x in [1e-305, 1e-300, 1e-160, 1e160, 1e300, 1e307] {
        verify_bidiagonal(&[x, x], &[x], &[g * x, x / g], 3e-15).unwrap();
        assert!(verify_bidiagonal(&[x, x], &[x], &[g * x, x / g * (1.0 + 1e-13)], 3e-15).is_err(), "{x:e}");
    }
    assert!(verify_bidiagonal(&[f64::NAN, 1.0], &[1.0], &[g, 1.0 / g], 1.0).is_err());
    assert!(verify_bidiagonal(&[f64::INFINITY, 1.0], &[1.0], &[g, 1.0 / g], 1.0).is_err());
    assert!(verify_bidiagonal(&[1.0, 0.0], &[0.0], &[1.0, 0.0], 1.0).is_err());
}
