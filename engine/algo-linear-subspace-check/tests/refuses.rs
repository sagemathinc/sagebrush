//! Right answers pass, wrong ones are refused.
use subspace_check::*;

fn re(x: &[f64]) -> Vec<Z> {
    x.iter().map(|x| (*x, 0.0)).collect()
}
const T: f64 = 1e-14;

#[test]
fn polar_factors() {
    // [[0, -2], [3, 0]] = [[0, -1], [1, 0]] diag(3, 2) = diag(2, 3) [[0, -1], [1, 0]]
    for s in [1.0, 1e-300, 1e300] {
        let (a, u) = (re(&[0.0, 3.0 * s, -2.0 * s, 0.0]), re(&[0.0, 1.0, -1.0, 0.0]));
        let (r, l) = (re(&[3.0 * s, 0.0, 0.0, 2.0 * s]), re(&[2.0 * s, 0.0, 0.0, 3.0 * s]));
        verify_polar(2, 2, &a, &u, &r, T).unwrap();
        verify_polar_left(2, 2, &a, &u, &l, T).unwrap();
        let no = |u: &[Z], p: &[Z], why: &str| {
            let e = verify_polar(2, 2, &a, u, p, T).unwrap_err();
            assert!(e.contains(why), "{e} / {why}");
        };
        no(&u, &l, "A - U P");
        // a column of U flipped and P with it: A = U P still, P indefinite
        no(&re(&[0.0, 1.0, 1.0, 0.0]), &re(&[3.0 * s, 0.0, 0.0, -2.0 * s]), "eigenvalue");
        no(&re(&[0.0, -1.0, 1.0, 0.0]), &re(&[-3.0 * s, 0.0, 0.0, -2.0 * s]), "eigenvalue");
        // U and P scaled against each other
        no(&re(&[0.0, 2.0, -2.0, 0.0]), &re(&[1.5 * s, 0.0, 0.0, 1.0 * s]), "orthogonal");
        no(&u, &re(&[3.0 * s, 1e-12 * s, 0.0, 2.0 * s]), "Hermitian");
        no(&u, &re(&[3.0 * s, 1e-12 * s, 1e-12 * s, 2.0 * s]), "A - U P");
        no(&u, &re(&[f64::NAN, 0.0, 0.0, 2.0 * s]), "finite");
        no(&re(&[0.0, 1.0, -1.0, f64::INFINITY]), &r, "finite");
        no(&u[..2], &r, "size");
        assert!(verify_polar(2, 2, &a, &u, &r, f64::INFINITY).is_err() && verify_polar(2, 2, &a, &u, &r, f64::NAN).is_err());
    }
    // for a wide A = U P, P must live on U's rows: A = [1 0], P = diag(1, 1) gives U P = A too
    let (a, u) = (re(&[1.0, 0.0]), re(&[1.0, 0.0]));
    verify_polar(1, 2, &a, &u, &re(&[1.0, 0.0, 0.0, 0.0]), T).unwrap();
    assert!(verify_polar(1, 2, &a, &u, &re(&[1.0, 0.0, 0.0, 1.0]), T).unwrap_err().contains("U^H A"));
    // complex: i = i * 1, and not conj
    let z = [(0.0, 2.0)];
    verify_polar(1, 1, &z, &[(0.0, 1.0)], &[(2.0, 0.0)], T).unwrap();
    assert!(verify_polar(1, 1, &z, &[(0.0, -1.0)], &[(2.0, 0.0)], T).is_err());
    assert!(verify_polar(1, 1, &z, &[(1.0, 0.0)], &[(0.0, 2.0)], T).is_err());
    // zero
    let o = re(&[0.0; 4]);
    verify_polar(2, 2, &o, &re(&[1.0, 0.0, 0.0, 1.0]), &o, T).unwrap();
    assert!(verify_polar(2, 2, &o, &o, &o, T).is_err());
    assert!(verify_polar(2, 2, &o, &re(&[1.0, 0.0, 0.0, 1.0]), &re(&[1e-300, 0.0, 0.0, 0.0]), T).is_err());
}

/// span(e1, e2) against (cos a e1 + sin a e3, cos b e2 + sin b e4), the columns of both mixed and stretched.
fn pair(a: f64, b: f64) -> (Vec<Z>, Vec<Z>) {
    (re(&[1.0, 1.0, 0.0, 0.0, 1e100, -1e100, 0.0, 0.0]), re(&[a.cos(), 2.0 * b.cos(), a.sin(), 2.0 * b.sin(), a.cos(), -b.cos(), a.sin(), -b.sin()]))
}
#[test]
fn known_angles() {
    let h = std::f64::consts::FRAC_PI_2;
    for (a, b) in [(1e-10, 1.2), (1e-300, 0.8), (0.3, 1e-5), (1e-9, h - 1e-9), (0.7, 0.7)] {
        let (x, y) = pair(a, b);
        let want = [f64::max(a, b), f64::min(a, b)];
        verify_angles(4, 2, &x, 2, &y, &want, 3e-16).unwrap();
        for bad in [vec![want[1], want[0] + 1e-9], vec![want[0]], vec![want[0], want[1] + 1e-15], vec![want[0], f64::NAN], vec![want[0] - 1e-14, want[1]], vec![want[0], -want[1] - 1e-20]] {
            assert!(verify_angles(4, 2, &x, 2, &y, &bad, 3e-16).is_err(), "{bad:?}");
        }
    }
    // what scipy.linalg.subspace_angles 1.18.1 returns for 1e-10 and 1.2: the small one lost
    let (x, y) = pair(1e-10, 1.2);
    assert!(verify_angles(4, 2, &x, 2, &y, &[1.2, 0.0], 1e-14).is_err());
    // complex: the lines of (1, i) and (1, 1) are 45 degrees apart; as real vectors of 4 numbers they would be 60
    let t = angles(2, 1, &[(1.0, 0.0), (0.0, 1.0)], 1, &[(1.0, 0.0), (1.0, 0.0)]).unwrap();
    assert!(t.len() == 1 && (t[0] - h / 2.0).abs() < 1e-15);
    assert!(angles(2, 2, &re(&[1.0, 1.0, 2.0, 2.0]), 1, &re(&[1.0, 0.0])).is_err());
}

/// "No eigenvalue of P under -tol |A|_F" is asked at just that size: A = diag(1, f T) = U P with U = diag(1, -1) and P = diag(1, -f T).
#[test]
fn a_slightly_indefinite_p() {
    for (f, right) in [(0.5, true), (0.9, true), (1.1, false), (2.0, false), (1e3, false)] {
        for s in [1.0, 1e200] {
            let (a, p) = (re(&[s, 0.0, 0.0, f * T * s]), re(&[s, 0.0, 0.0, -f * T * s]));
            let r = verify_polar(2, 2, &a, &re(&[1.0, 0.0, 0.0, -1.0]), &p, T);
            assert!(if right { r.is_ok() } else { r.unwrap_err().contains("eigenvalue") }, "{f}");
        }
    }
}

/// A tolerance that would accept anything is refused.
#[test]
fn unusable_tolerances() {
    let a = re(&[1.0, 1.0]);
    for t in [f64::INFINITY, f64::NAN, 0.0, -1.0, 1.0] {
        assert!(compare(&[1.0], &[1.0], t).unwrap_err().contains("tolerance"));
        assert!(verify_angles(2, 1, &a, 1, &a, &[0.0], t).unwrap_err().contains("tolerance"));
    }
}
