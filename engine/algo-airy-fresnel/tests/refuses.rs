//! check/ refuses broken results.
use fresnel_check as fc;
use spf_fresnel::*;

fn two(v: C64) -> [f64; 2] {
    [v.re, v.im]
}
fn next(x: f64, k: i64) -> f64 {
    f64::from_bits((x.to_bits() as i64 + k) as u64)
}

#[test]
fn complex_values() {
    for (x, y) in [(1.3, 0.4), (-0.7, 2.1), (9.0, 1e-30), (3.0, -5.0), (0.01, 0.02), (1200.0, 0.01), (1.0, 1e-150), (40.0, 7.0), (0.8, 0.0), (1e-200, 1e-100), (1e200, 1e-200), (1e20, 3.0)] {
        let (c, s) = fresnel(C64::new(x, y));
        let (cv, ce, sv, se) = (two(c.value), two(c.err), two(s.value), two(s.err));
        let ok = |cv, ce, sv, se| fc::fresnel(x, y, cv, ce, sv, se);
        assert!(ok(cv, ce, sv, se));
        assert!(!ok(sv, se, cv, ce), "C and S exchanged");
        assert!(!ok([cv[1], cv[0]], [ce[1], ce[0]], sv, se), "parts exchanged");
        for i in 0..2 {
            for (w, e) in [(cv, ce), (sv, se)] {
                let is_c = w == cv;
                let with = |v: f64, r: f64| {
                    let (mut w, mut e) = (w, e);
                    w[i] = v;
                    e[i] = r;
                    if is_c { ok(w, e, sv, se) } else { ok(cv, ce, w, e) }
                };
                assert!(with(w[i], e[i]));
                for (v, r) in [(f64::NAN, e[i]), (w[i], f64::NAN), (w[i], -1.0), (f64::NAN, f64::INFINITY), (w[i], 1.0)] {
                    assert!(!with(v, r), "{x} {y} {i} {v:e} {r:e}");
                }
                if w[i] == 0.0 && e[i] == 0.0 {
                    assert!(!with(1e-300, 1e-300));
                    continue;
                }
                assert!(!with(-w[i], e[i]), "sign");
                assert!(!with(w[i], 0.0), "bound 0");
                if w[i].is_finite() {
                    assert!(!with(f64::INFINITY.copysign(w[i]), f64::INFINITY));
                    assert!(!with(w[i], f64::INFINITY));
                }
                if w[i].is_infinite() {
                    assert!(!with(f64::MAX.copysign(w[i]), f64::MAX));
                } else if w[i].abs() > 1e-300 {
                    for k in [-3, -1, 1, 3] {
                        assert!(!with(next(w[i], k), e[i]), "{k} units");
                    }
                    let ulp = next(w[i].abs(), 1) - w[i].abs();
                    assert!(!with(w[i], 3.0 * ulp), "too large a bound");
                }
            }
        }
    }
    let n = [f64::NAN; 2];
    assert!(!fc::fresnel(f64::NAN, 1.0, n, n, n, n) && !fc::fresnel(f64::INFINITY, 0.0, [0.5, 0.0], [0.0; 2], [0.5, 0.0], [0.0; 2]));
}

#[test]
fn real_functions() {
    for x in [0.3, -0.3, 5.0, -5.0, 9.0, -60.0, 1e10, -1e10] {
        let (f, g) = auxiliary(x);
        let ok = fc::auxiliary;
        assert!(ok(x, f.value, f.err, g.value, g.err));
        assert!(!ok(x, g.value, g.err, f.value, f.err) && !ok(-x, f.value, f.err, g.value, g.err));
        assert!(!ok(x, next(f.value, 1), f.err, g.value, g.err) && !ok(x, f.value, f.err, next(g.value, -1), g.err));
        assert!(!ok(x, f.value, f.err, f64::NAN, g.err) && !ok(x, -f.value, f.err, g.value, g.err));
        let (p, m) = (modified_plus(x), modified_minus(x));
        let (a, b, c, d) = (two(p.f.value), two(p.f.err), two(p.k.value), two(p.k.err));
        assert!(fc::modified_plus(x, a, b, c, d));
        assert!(!fc::modified_plus(x, two(m.f.value), b, two(m.k.value), d), "the conjugate");
        assert!(!fc::modified_plus(-x, a, b, c, d) && !fc::modified_plus(x, c, d, a, b));
        assert!(!fc::modified_plus(x, a, b, [next(c[0], 1), c[1]], d) && !fc::modified_plus(x, [a[0], next(a[1], 2)], b, c, d));
    }
    assert!(!fc::auxiliary(0.0, 0.5, 0.0, 0.25, 0.0) && !fc::auxiliary(f64::NAN, 0.5, 0.0, 0.5, 0.0));
}

#[test]
fn zeros() {
    for (kind, other, theirs) in [(Kind::C, Kind::S, fc::Kind::C), (Kind::S, Kind::Sum, fc::Kind::S), (Kind::Sum, Kind::C, fc::Kind::Difference)] {
        // `FULL=1 cargo test`: more numbers
        for n in if std::env::var_os("FULL").is_some() { vec![1, 2, 40, 1 << 30] } else { vec![40] } {
            let get = |k| { let z = zero(k, n).unwrap(); ([z.value.re, z.value.im.abs()], two(z.err)) };
            let ((z, e), (z1, e1)) = (get(kind), get(other));
            let ok = |z, e| fc::zero(theirs, z, e);
            assert!(ok(z, e) && !ok(z1, e1));
            for k in [-1, 1] {
                assert!(!ok([next(z[0], k), z[1]], e) && !ok([z[0], next(z[1], k)], e));
            }
            assert!(!ok(z, [0.0, e[1]]) && !ok(z, [0.1, e[1]]) && !ok([z[0], f64::NAN], e) && !ok(z, [f64::NAN; 2]));
            // (the conjugate is a zero of C and of S too)
            assert_eq!(ok([z[0], -z[1]], e), kind != Kind::Sum);
        }
    }
}

/// No square, no count (also in check/tests, which plain `cargo test` does not run).
#[test]
fn no_square() {
    for r in [0.0, -0.0, -1.0, f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        assert_eq!(fc::count_square(fc::Kind::C, r), None, "{r}");
    }
}
