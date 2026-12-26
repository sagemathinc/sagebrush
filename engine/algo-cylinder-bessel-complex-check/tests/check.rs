//! The check accepts the pack's values and refuses broken ones; and it agrees with values it did not compute.
use bessel_complex_check::{check, compare, enclose, errors, status, truth, wronskian, ALL, F, Z};
use spf_bessel_complex as b;
fn value(f: F, nu: f64, z: Z, scaled: bool) -> Z {
    let v = full(f, nu, z, scaled).value;
    (v.re, v.im)
}
fn full(f: F, nu: f64, z: Z, scaled: bool) -> b::Value {
    let c = b::Complex::new(z.0, z.1);
    match (f, scaled) {
        (F::J, false) => b::j(nu, c),
        (F::Y, false) => b::y(nu, c),
        (F::I, false) => b::i(nu, c),
        (F::K, false) => b::k(nu, c),
        (F::H1, false) => b::h1(nu, c),
        (F::H2, false) => b::h2(nu, c),
        (F::J, true) => b::j_scaled(nu, c),
        (F::Y, true) => b::y_scaled(nu, c),
        (F::I, true) => b::i_scaled(nu, c),
        (F::K, true) => b::k_scaled(nu, c),
        (F::H1, true) => b::h1_scaled(nu, c),
        (F::H2, true) => b::h2_scaled(nu, c),
    }
}
/// Next to zeros: at -(n + 1/2) J_|nu| vanishes with Y_nu, next to -n with J_nu and I_nu
const ZEROS: [(F, f64, Z); 12] = [
    (F::Y, -0.5, (std::f64::consts::PI, 0.0)),
    (F::Y, -2.5, (12.32294097056658, 0.0)),
    (F::Y, -25.5, (48.04094246923271, 0.0)),
    (F::Y, -25.5, (-48.04094246923271, 0.0)),
    (F::Y, -30.5, (53.962092690756805, 0.0)),
    (F::Y, -60.5, (100.56445829029138, 0.0)),
    (F::J, -30.0000000000001, (41.09277866315354, 0.0)),
    (F::J, -40.00000000000004, (56.65831345543006, 0.0)),
    (F::I, -30.0000000000001, (0.0, 41.09277866315354)),
    (F::I, -40.00000000000004, (0.0, -56.65831345543006)),
    (F::J, 0.0, (2.404825557695773, 0.0)),
    (F::I, 3.0, (0.0, 6.380161895923984)),
];
const POINTS: [(f64, Z); 16] = [
    (0.0, (1.0, 1.0)),
    (0.5, (-3.0, 0.0)),
    (2.0, (-9.0, 4.0)),
    (3.0, (0.0, -7.0)),
    (-1.3, (5.0, -8.0)),
    (-4.0, (-2.0, -2.0)),
    (24.2, (20.0, 22.0)),
    (7.1, (40.0, -1.0)),
    (0.25, (-300.0, 200.0)),
    (11.0, (900.0, -0.5)),
    (25.0, (24.0, 3.0)),
    (-33.3, (-30.0, 12.0)),
    (60.0, (0.0, 90.0)),
    (80.5, (20.0, -20.0)),
    (30.0, (500.0, 1.0)),
    (-2.5, (-70.0, 0.0)),
];
#[test]
fn accepts_the_pack() {
    for (nu, z) in POINTS {
        for f in ALL {
            for s in [false, true] {
                let v = value(f, nu, z, s);
                check(f, nu, z, s, v, 0.5, 57).unwrap_or_else(|e| panic!("{f:?} {nu} {z:?} {s}: {e}"));
            }
        }
    }
}
/// Next to zeros the pack's values are within the claim, and a value off by 2^-45 S is not
#[test]
fn next_to_zeros() {
    for (f, nu, z) in ZEROS {
        for s in [false, true] {
            let v = value(f, nu, z, s);
            check(f, nu, z, s, v, 0.5, 57).unwrap_or_else(|e| panic!("{f:?} {nu} {z:?} {s}: {e}"));
            let k = ALL.iter().position(|g| *g == f).unwrap();
            let e = truth(nu, z, s).unwrap().s[k].to_f64_approx() * 2f64.powi(-45);
            assert!(check(f, nu, z, s, (v.0 + e, v.1), 0.5, 57).is_err() && check(f, nu, z, s, (v.0, v.1 - e), 0.5, 57).is_err(), "{f:?} {nu} {z:?}");
        }
    }
}
/// The statuses, by the enclosures: ordinary points, lost parts, both ends of the range
#[test]
fn statuses() {
    let more = [(0.0, (1e-101, 1e-101)), (0.0, (1e-101, -3e-150)), (0.0, (5e-324, 5e-324)), (3.0, (1.1e-107, 1.3e-107)), (0.0, (1e-200, 0.0)), (-2.0, (3e-160, 1e-160)), (0.3, (3.0, 745.0)), (2.0, (-740.0, 3.0)), (1.0, (0.0, 800.0)), (1.5, (3.0, 1e-300))];
    let mut seen = std::collections::BTreeMap::new();
    for (nu, z) in POINTS.into_iter().chain(more) {
        for s in [false, true] {
            let t = truth(nu, z, s).unwrap();
            for (k, f) in ALL.into_iter().enumerate() {
                let v = full(f, nu, z, s);
                let Some(want) = status(&t, k, (v.value.re, v.value.im)) else { continue };
                assert_eq!(format!("{:?}", v.status), want, "{f:?} {nu} {z:?} {s}: {v:?}");
                *seen.entry(format!("{:?}", v.status)).or_insert(0) += 1;
            }
        }
    }
    assert!(seen["Underflow"] > 20 && seen["Overflow"] > 20 && seen["Ok"] > 150, "{seen:?}");
}
/// Broken values: a part off by 2^-45 of the size, a wrong sign, parts exchanged, the conjugate, another function, order, scale, 0, NaN, infinity
#[test]
fn refuses_broken_values() {
    let (mut n, mut kept) = (0, 0);
    for (nu, z) in POINTS {
        let t = truth(nu, z, false).unwrap();
        for (k, f) in ALL.into_iter().enumerate() {
            let v = value(f, nu, z, false);
            let size = t.s[k].to_f64_approx();
            if v.0.abs() < 1e-290 && v.1.abs() < 1e-290 || !size.is_finite() {
                continue;
            }
            let e = size * 2f64.powi(-45);
            let mut bad = vec![(v.0 + e, v.1), (v.0 - e, v.1), (v.0, v.1 + e), (v.0, v.1 - e), (-v.0, -v.1), (0.0, 0.0), (f64::NAN, v.1), (v.0, f64::INFINITY), (f64::NEG_INFINITY, v.1), (v.1, v.0), (2.0 * v.0, 2.0 * v.1)];
            for (nu2, z2, s2) in [(nu + 1e-9, z, false), (nu, (z.0, z.1 + 1e-9), false), (nu + 1.0, z, false), (nu, z, true)] {
                bad.push(value(f, nu2, z2, s2));
            }
            bad.push((v.0, -v.1));
            for w in bad {
                if (w.0 - v.0).abs().max((w.1 - v.1).abs()) < 0.5 * e {
                    kept += 1; // (the change does nothing here: a real value's conjugate, ..)
                    continue;
                }
                assert!(check(f, nu, z, false, w, 0.5, 57).is_err(), "{f:?} {nu} {z:?}: {w:?} passed for {v:?}");
                n += 1;
            }
        }
    }
    assert!(n > 1200 && 10 * kept < n, "{n} {kept}");
}
/// Beside a part that overflows: the other is judged by the whole enclosure, not by the noise in its middle. J_-24.5(x e^(i pi)) =
/// e^(-24.5 i pi) J_-24.5(x) has the real part 0 (true value (0, -9.515e372)); so have I and K, and Y where cos(pi nu) = 0
#[test]
fn beside_an_overflow() {
    let inf = f64::INFINITY;
    for (f, nu, x) in [(F::J, -24.5, -1e-14), (F::I, -24.5, -1e-14), (F::K, -24.5, -1e-14), (F::J, -12.5, -1e-30), (F::I, -12.5, -1e-30), (F::K, 12.5, -1e-30), (F::Y, 24.5, -1e-14)] {
        let z = (x, 0.0);
        let v = value(f, nu, z, false);
        assert!(v.0 == 0.0 && v.1.is_infinite(), "{f:?} {nu} {x}: {v:?}");
        check(f, nu, z, false, v, 0.5, 57).unwrap_or_else(|e| panic!("{f:?} {nu} {x}: {e}"));
        for w in [(inf, v.1), (-inf, v.1), (1.0, v.1), (f64::NAN, v.1), (0.0, -v.1), (0.0, 0.0), (0.0, f64::MAX.copysign(v.1)), (0.0, f64::NAN)] {
            assert!(check(f, nu, z, false, w, 0.5, 57).is_err(), "{f:?} {nu} {x}: {w:?} passed");
        }
    }
    // not 0 by a formula, but far below 2^-57 S (S is 1e373 and more): the enclosure holds only noise there, of any sign
    for (f, nu, x) in [(F::H1, -24.5, -1e-14), (F::H2, -24.5, -1e-14), (F::H1, -24.3, -1e-14), (F::H1, -12.5, -1e-30), (F::H1, -24.67, -9e-319), (F::H2, 3.5, -9.15257e-319)] {
        for s in [false, true] {
            let v = value(f, nu, (x, 0.0), s);
            check(f, nu, (x, 0.0), s, v, 0.5, 57).unwrap_or_else(|e| panic!("{f:?} {nu} {x} {s}: {e}"));
        }
    }
    // both parts overflow, one overflows and the other is an ordinary number
    for (f, nu, z) in [(F::Y, 100.0, (0.05, 0.01)), (F::J, 0.0, (3.0, 800.0)), (F::H1, 0.5, (3.0, -712.0)), (F::H1, 2.0, (1e-200, 0.0))] {
        let v = value(f, nu, z, false);
        check(f, nu, z, false, v, 0.5, 57).unwrap_or_else(|e| panic!("{f:?} {nu} {z:?}: {e}"));
        let w = if v.0.is_infinite() { (-v.0, v.1) } else { (v.0, -v.1) };
        assert!(check(f, nu, z, false, w, 0.5, 57).is_err(), "{f:?} {nu} {z:?}: {w:?} passed");
    }
    // the edge itself: an infinity is right from 2^1024 - 2^970 on, the largest double below it. I_(1/2)(z) next to z = 713
    let (nu, mut lo, mut hi) = (0.5, 713.0f64, 715.0f64);
    while hi - lo > 1e-12 {
        let m = (lo + hi) / 2.0;
        if value(F::I, nu, (m, 0.0), false).0.is_infinite() { hi = m } else { lo = m }
    }
    let t = [truth(nu, (lo - 1e-9, 0.0), false).unwrap(), truth(nu, (hi + 1e-9, 0.0), false).unwrap()];
    assert!(compare(&t[0], 2, (value(F::I, nu, (lo - 1e-9, 0.0), false).0, 0.0), 0.5, 57).is_ok() && compare(&t[0], 2, (inf, 0.0), 0.5, 57).is_err());
    assert!(compare(&t[1], 2, (inf, 0.0), 0.5, 57).is_ok() && compare(&t[1], 2, (f64::MAX, 0.0), 0.5, 57).is_err());
}
/// The range of the enclosures: large |z| that is not above 60 + nu^2/20, where they had no answer
#[test]
fn range() {
    for (nu, z) in [(300.0, (4000.0, 10.0)), (-300.0, (10.0, 2000.0)), (1000.0, (3000.0, 5.0)), (1300.0, (-1500.0, 0.1))] {
        let t = truth(nu, z, true).unwrap_or_else(|| panic!("{nu} {z:?}"));
        for (k, f) in ALL.into_iter().enumerate() {
            compare(&t, k, value(f, nu, z, true), 0.5, 57).unwrap_or_else(|e| panic!("{f:?} {nu} {z:?}: {e}"));
        }
    }
    assert!(enclose(4001.0, (1.0, 1.0)).is_none() && enclose(1.0, (2e6, 0.0)).is_none() && enclose(1.0, (0.0, 0.0)).is_none());
}
/// errors() sees what check() sees
#[test]
fn measures_errors() {
    let (nu, z) = (1.5, (4.0, 3.0));
    let t = truth(nu, z, false).unwrap();
    let v = value(F::J, nu, z, false);
    let (s, own, d) = errors(&t, 0, v).unwrap();
    assert!(s <= 0.71 && own <= 0.71 && d < 1e-17);
    let (s, own, d) = errors(&t, 0, (v.0 * (1.0 + 1e-10), v.1)).unwrap();
    assert!(s > 1e4 && own > 1e4 && d > 1e-12);
    assert!(errors(&t, 0, (f64::NAN, 0.0)).unwrap().0.is_infinite());
}
/// The enclosures against mpmath 1.3.0 at 40 digits (besselj, bessely, besseli, besselk, hankel1, hankel2 at order 1.25, 3 - 2i), and
/// series against Hankel's expansion where both are good
#[test]
fn enclosures() {
    let v = enclose(1.25, (3.0, -2.0)).unwrap().0;
    let w = [(1.104016039861065, 0.9364132522502416), (0.9419075805860367, -1.0410026834975041), (-0.9579062237994809, -3.4767488860440317), (-0.0272922709015687, 0.026229866267829163), (2.145018723358569, 1.8783208328362784), (0.06301335636356092, -0.005494328335795092)];
    for (a, b) in v.iter().zip(w) {
        assert!((a.re.to_f64_approx() - b.0).abs() < 1e-15 * b.0.abs().max(1.0) && (a.im.to_f64_approx() - b.1).abs() < 1e-15 * b.1.abs().max(1.0));
    }
    for (nu, z) in POINTS {
        let r = z.0.hypot(z.1);
        if r < 60.0 {
            continue;
        }
        let (a, b) = bessel_complex_check::both_ways(nu, z).unwrap();
        for (x, y) in a.iter().zip(&b) {
            assert!(x.overlaps(y), "{nu} {z:?}");
        }
    }
}
/// The Wronskian of J and Y (DLMF 10.5.2) at any size, and with a wrong factor
#[test]
fn wronskians() {
    for (nu, z) in [(0.3, (4.0, 1.0)), (1e6, (1.1e6, 30.0)), (1e10, (1e10, 5000.0)), (12.0, (1e200, 2.0)), (70.0, (3.0, -4.0))] {
        let c = |f, n| value(f, n, z, false);
        let (j, y) = ([c(F::J, nu), c(F::J, nu + 1.0)], [c(F::Y, nu), c(F::Y, nu + 1.0)]);
        let right = (2.0 / std::f64::consts::PI, 0.0);
        assert!(wronskian(z, j, y, right) < 1e-15, "{nu} {z:?} {}", wronskian(z, j, y, right));
        assert!(wronskian(z, j, [y[0], (y[1].0 * 1.001, y[1].1 * 1.001)], right) > 1e-5);
        assert!(wronskian(z, [j[1], j[0]], y, right) > 1e-5);
    }
    assert!(wronskian((1.0, 1.0), [(f64::NAN, 0.0); 2], [(1.0, 0.0); 2], (1.0, 0.0)).is_infinite());
}
