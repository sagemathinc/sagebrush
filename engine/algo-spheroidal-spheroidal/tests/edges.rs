// SPDX-License-Identifier: MIT OR Apache-2.0
//! Domains, errors, limits, exact cases, identities.
use spf_spheroidal::*;

const INF: f64 = f64::INFINITY;
fn v(value: f64, derivative: f64) -> Result<Value, Error> {
    Ok(Value { value, derivative })
}
fn nan(r: Result<Value, Error>) -> bool {
    matches!(r, Ok(v) if v.value.is_nan() && v.derivative.is_nan())
}
type F = fn(i64, i64, f64, f64) -> Result<Value, Error>;
type G = fn(i64, i64, f64, f64, f64) -> Result<Value, Error>;
const ALL: [F; 6] = [pro_ang1, obl_ang1, pro_rad1, obl_rad1, pro_rad2, obl_rad2];
const ALL_CV: [G; 6] = [pro_ang1_cv, obl_ang1_cv, pro_rad1_cv, obl_rad1_cv, pro_rad2_cv, obl_rad2_cv];

#[test]
fn errors() {
    for (i, (f, g)) in ALL.iter().zip(ALL_CV).enumerate() {
        let cv = if i % 2 == 0 { pro_cv(1, 2, 1.0) } else { obl_cv(1, 2, 1.0) }.unwrap();
        for (m, n) in [(-1, 1), (2, 1), (i64::MIN, i64::MAX), (0, -1)] {
            assert_eq!(f(m, n, 1.0, 1.0), Err(Error::Modes));
            assert_eq!(f(m, n, f64::NAN, 1.0), Err(Error::Modes));
            assert_eq!(g(m, n, 1.0, 1.0, 1.0), Err(Error::Modes));
        }
        for (n, c) in [(N_MAX + 1, 1.0), (i64::MAX, 1.0), (3, C_MAX + 1.0), (3, 1e300), (3, INF), (3, -INF)] {
            assert_eq!(f(0, n, c, 1.0), Err(Error::TooLarge));
            assert_eq!(g(0, n, c, 1.0, 1.0), Err(Error::TooLarge));
        }
        assert!(nan(f(0, 1, f64::NAN, 1.0)) && nan(f(0, 1, 1.0, f64::NAN)) && nan(f(0, 1, 0.0, f64::NAN)));
        assert!(nan(g(0, 1, f64::NAN, 1.0, 1.0)) && nan(g(0, 1, 1.0, f64::NAN, 1.0)));
        // the order: modes and sizes, then NaN, then a wrong cv, then the domain
        assert_eq!(f(0, N_MAX + 1, f64::NAN, 1.0), Err(Error::TooLarge));
        assert_eq!(f(0, 1, INF, f64::NAN), Err(Error::TooLarge));
        assert!(nan(f(0, 1, -1.0, f64::NAN)) && nan(f(0, 1, f64::NAN, -5.0)));
        assert!(nan(g(0, 1, 1.0, 77.0, f64::NAN)) && nan(g(0, 1, 1.0, f64::NAN, -5.0)) && nan(g(0, 1, -1.0, f64::NAN, 1.0)));
        assert_eq!(g(0, 1, 1.0, 77.0, -5.0), Err(Error::NotCharacteristic));
        let bad: &[f64] = match i {
            0 | 1 => &[1.0000000000000002, -1.5, INF, -INF],
            3 | 5 => &[-5e-324, -1.0, -INF],
            _ => &[0.9999999999999999, 0.0, -2.0, -INF],
        };
        for &x in bad {
            assert_eq!(f(1, 2, 1.0, x), Err(Error::Domain), "{i} {x}");
            assert_eq!(f(1, 2, 0.0, x), Err(Error::Domain), "{i} {x}");
            assert_eq!(g(1, 2, 1.0, cv, x), Err(Error::Domain), "{i} {x}");
        }
        if i > 1 {
            assert_eq!(f(1, 2, -1.0, 1.5), Err(Error::Domain));
        }
        // the tolerance for cv: 10^-6 (1 + 6 + 1)
        assert_eq!(g(1, 2, 1.0, cv + 7.9e-6, 1.0), f(1, 2, 1.0, 1.0));
        assert_eq!(g(1, 2, 1.0, cv - 8.1e-6, 1.0), Err(Error::NotCharacteristic));
        assert_eq!(g(1, 2, 1.0, cv + 8.1e-6, 1.0), Err(Error::NotCharacteristic));
        // ... + c^2 and n (n + 1) in it
        let cv = if i % 2 == 0 { pro_cv(0, 9, 30.0) } else { obl_cv(0, 9, 30.0) }.unwrap();
        assert_eq!(g(0, 9, 30.0, cv + 9.9e-4, 1.0), f(0, 9, 30.0, 1.0));
        assert_eq!(g(0, 9, 30.0, cv + 9.92e-4, 1.0), Err(Error::NotCharacteristic));
        assert_eq!(g(1, 2, 1.0, INF, 1.0), Err(Error::NotCharacteristic));
    }
    for (cv, seq) in [(pro_cv as fn(i64, i64, f64) -> Result<f64, Error>, pro_cv_seq as fn(i64, i64, f64) -> Result<Vec<f64>, Error>), (obl_cv, obl_cv_seq)] {
        assert_eq!((cv(2, 1, 1.0), seq(2, 1, 1.0)), (Err(Error::Modes), Err(Error::Modes)));
        assert_eq!((cv(0, N_MAX + 1, 1.0), seq(0, N_MAX + 1, 1.0)), (Err(Error::TooLarge), Err(Error::TooLarge)));
        assert!(cv(0, 1, f64::NAN).unwrap().is_nan() && seq(0, 1, f64::NAN).unwrap().iter().all(|x| x.is_nan()));
        assert_eq!(cv(3, 7, -2.5), cv(3, 7, 2.5));
        assert_eq!(cv(3, 7, 0.0), Ok(56.0));
        assert_eq!(cv(3, 7, 5e-324), Ok(56.0));
    }
    // the bounds are those of 63-bit products, no choice of ours: (2l-1)(2l+3) for the largest degree l of a sum
    let l = 2.0 * (N_MAX as f64).hypot(2.0 * C_MAX);
    assert!(4.0 * l * l < 9.2e18 && N_MAX as f64 == C_MAX);
    // the type has no NaN to give before it is asked for a value, so a NaN c is an error there
    for kind in [Kind::Prolate, Kind::Oblate] {
        assert!(matches!(Spheroidal::new(kind, 0, 1, f64::NAN), Err(Error::Domain)));
        assert!(matches!(Spheroidal::new(kind, 2, 1, f64::NAN), Err(Error::Modes)));
        assert!(matches!(Spheroidal::new(kind, 0, N_MAX + 1, f64::NAN), Err(Error::TooLarge)));
        let mut s = Spheroidal::new(kind, 0, 1, -1.0).unwrap();
        assert!(nan(s.radial1(f64::NAN)) && nan(s.radial2(f64::NAN)) && nan(s.angular(f64::NAN)));
    }
    for (e, text) in [
        (Error::Modes, "modes must satisfy 0 <= m <= n"), (Error::TooLarge, "n or c is too large"), (Error::Domain, "argument outside the domain"),
        (Error::NotCharacteristic, "not the characteristic value of this mode"), (Error::NoConvergence, "precision limit reached"),
        (Error::Cancelled, "stopped"),
    ] {
        assert_eq!(e.to_string(), text);
    }
}

#[test]
fn limits() {
    // x = +-1
    for f in [pro_ang1, obl_ang1] {
        assert_eq!(f(1, 1, 2.0, 1.0), v(0.0, -INF));
        assert_eq!(f(1, 1, 2.0, -1.0), v(0.0, INF));
        assert_eq!(f(1, 2, 2.0, -1.0), v(0.0, -INF));
        assert_eq!(f(3, 5, 2.0, 1.0), v(0.0, 0.0));
        // m = 2, c = 0: P_2^2 = 3 (1-x^2), P_3^2 = 15 x (1-x^2)
        assert_eq!(f(2, 2, 0.0, 1.0), v(0.0, -6.0));
        assert_eq!(f(2, 2, 0.0, -1.0), v(0.0, 6.0));
        assert_eq!(f(2, 3, 0.0, -1.0), v(0.0, -30.0));
    }
    assert_eq!(pro_rad1(1, 1, 2.0, 1.0), v(0.0, INF));
    assert_eq!(pro_rad1(3, 4, 2.0, 1.0), v(0.0, 0.0));
    // m = 2: the slope at 1 is the limit of R1/(x - 1)
    let d = pro_rad1(2, 3, 2.0, 1.0).unwrap();
    let h = 1e-9;
    let near = pro_rad1(2, 3, 2.0, 1.0 + h).unwrap();
    assert!(d.value == 0.0 && (near.derivative / d.derivative - 1.0).abs() < 1e-7 && (near.value / h / d.derivative - 1.0).abs() < 1e-6);
    for (m, n) in [(0, 0), (2, 3)] {
        assert_eq!(pro_rad2(m, n, 2.0, 1.0), v(-INF, INF));
        // continuous with the values next to 1
        let w = pro_rad2(m, n, 2.0, 1.0000000000000002).unwrap();
        assert!(w.value < -1.0 && w.derivative > 1e10);
    }
    // x = infinity, c = 0
    for f in [pro_rad1, obl_rad1, pro_rad2, obl_rad2] {
        assert_eq!(f(1, 3, 2.0, INF), v(0.0, 0.0));
        assert!(nan(f(1, 3, 0.0, INF)));
    }
    for f in [pro_rad1, obl_rad1] {
        assert_eq!(f(0, 0, 0.0, 1.5), v(1.0, 0.0));
        assert_eq!(f(0, 1, 0.0, 1.5), v(0.0, 0.0));
        assert_eq!(f(0, 0, 0.0, 1.0), v(1.0, 0.0));
    }
    // c = 0 at x = 1: the slope of (x^2-1)^(1/2) is infinite for every c > 0, so its limit is too
    for n in [1, 2, 3, 9] {
        let kept = Spheroidal::new(Kind::Prolate, 1, n, 0.0).unwrap().radial1(1.0);
        assert_eq!((kept, pro_rad1(1, n, 5e-324, 1.0)), (v(0.0, INF), v(0.0, INF)));
        assert_eq!(pro_rad1(1, n, 0.0, 1.0), v(0.0, INF));
        assert_eq!(pro_rad1_cv(1, n, 0.0, (n * (n + 1)) as f64, 1.0), v(0.0, INF));
        assert_eq!(pro_rad1(1, n, 0.0, 1.0000000000000002), v(0.0, 0.0));
        assert_eq!(obl_rad1(1, n, 0.0, 1.0), v(0.0, 0.0));
    }
    assert_eq!((pro_rad1(0, 1, 0.0, 1.0), pro_rad1(2, 2, 0.0, 1.0)), (v(0.0, 0.0), v(0.0, 0.0)));
    assert_eq!((pro_rad2(1, 1, 0.0, 1.0), obl_rad2(1, 1, 0.0, 0.0)), (v(-INF, INF), v(-INF, INF)));
    for f in [pro_rad2, obl_rad2] {
        assert_eq!(f(0, 0, 0.0, 1.5), v(-INF, INF));
        assert_eq!(f(2, 3, 1e-300, 1.5), v(-INF, INF));
    }
    // overflow and underflow with their signs; Flammer's scaling grows like e^c (oblate)
    assert_eq!(obl_ang1(0, 0, 1000.0, 0.99), v(INF, INF));
    assert_eq!(obl_ang1(0, 1, 1000.0, -0.99), v(-INF, INF));
    assert_eq!(pro_ang1(0, 0, 1000.0, 0.99999), v(0.0, 0.0));
    // (a zero from underflow: with its sign for the radial functions, +0 for the angular ones)
    let small = pro_rad1(1, 60, 1e-9, 2.0).unwrap();
    assert_eq!((small.value.to_bits(), small.derivative.to_bits()), (0, 0));
    assert_eq!(pro_ang1(0, 0, 1000.0, 0.99999).unwrap().derivative.to_bits(), 0);
    // R1' = -c^2 x/3 (1 + ...) for n = 0
    assert_eq!(pro_rad1(0, 0, 1e-200, 1.5).unwrap().derivative.to_bits(), (-0.0f64).to_bits());
    // huge arguments, also with results below the normal numbers
    assert_eq!(pro_rad1(0, 0, 1000.0, 1e300).unwrap().value, 4.4894999528155e-304);
    let r = pro_rad1(0, 0, 1000.0, f64::MAX).unwrap();
    assert_eq!((r.value, r.derivative), (5.390323315094e-312, 1.3739996479594e-309));
}

/// m = 2: slopes at x = +-1 below the normal numbers are rounded once, not doubled afterwards. Radial, for c -> 0:
/// R1'(1) = c^n (n-2)!/((2n-1)!! (2n+1)!!) (n+2)!/(4 (n-2)!) (1 + O(c^2)), evaluated with fractions by tools/slopes.py;
/// angular: check/reference.py.
#[test]
fn subnormal_slopes() {
    for (n, c, want) in [
        (2, 6e-162, 5e-324), (2, 6.1e-162, 5e-324), (2, 3.3e-161, 1.43e-322), (2, 1.1e-160, 1.616e-321), (9, 1.833676851035058e-35, 1.04e-322),
    ] {
        assert_eq!(pro_rad1(2, n, c, 1.0), v(0.0, want), "{n} {c}");
        assert_eq!(Spheroidal::new(Kind::Prolate, 2, n, c).unwrap().radial1(1.0), v(0.0, want), "{n} {c}");
    }
    assert_eq!(pro_ang1(2, 2, 730.0, 1.0), v(0.0, -3.53548194571065e-310));
    assert_eq!(pro_ang1(2, 2, 730.0, -1.0), v(0.0, 3.53548194571065e-310));
}

/// Zeros have the sign + where SPEC.md says so (== does not see the sign): limits, x = infinity, parity.
#[test]
fn signs_of_zeros() {
    let plus = |r: Result<Value, Error>, value: bool, derivative: bool| {
        let v = r.unwrap();
        assert!((!value || v.value.to_bits() == 0) && (!derivative || v.derivative.to_bits() == 0), "{v:?}");
    };
    for f in [pro_ang1, obl_ang1] {
        for x in [1.0, -1.0] {
            // n - m odd turns the sign of S at x < 0, n - m even that of S'
            plus(f(1, 2, 2.0, x), true, false);
            plus(f(2, 3, 2.0, x), true, false);
            plus(f(3, 4, 2.0, x), true, true);
            plus(f(3, 5, 2.0, x), true, true);
        }
        for x in [0.0, -0.0] {
            plus(f(0, 1, 2.0, x), true, false);
            plus(f(0, 2, 2.0, x), false, true);
        }
    }
    for f in [pro_rad1, obl_rad1, pro_rad2, obl_rad2] {
        plus(f(1, 3, 2.0, INF), true, true);
    }
    plus(pro_rad1(2, 3, 2.0, 1.0), true, false);
    plus(pro_rad1(3, 4, 2.0, 1.0), true, true);
    plus(obl_rad1(0, 2, 2.0, 0.0), false, true);
    plus(obl_rad1(0, 1, 2.0, 0.0), true, false);
}

/// S'(0) = P_4^1'(0) = -7.5 by the definition of the scaling, so S(5e-324) is -7.5 units of 5e-324 times 1 + O(x^2): a tie
/// to within 2^-2000, for which SPEC.md allows both neighbours, -7 and -8 units.
#[test]
fn tie_has_two_answers() {
    let c = 7.129657522392628;
    let kept = Spheroidal::new(Kind::Oblate, 1, 4, c).unwrap().angular(5e-324);
    for r in [obl_ang1(1, 4, c, 5e-324), obl_ang1_cv(1, 4, c, obl_cv(1, 4, c).unwrap(), 5e-324), kept] {
        let r = r.unwrap();
        assert!(r.value == -3.5e-323 || r.value == -4e-323, "{r:?}");
        assert_eq!(r.derivative, -7.5);
    }
}

/// c = 0: Legendre functions without the factor (-1)^m, in closed form.
#[test]
fn legendre_at_c_zero() {
    for f in [pro_ang1, obl_ang1] {
        assert_eq!(f(0, 2, 0.0, 0.5), v(-0.125, 1.5));
        assert_eq!(f(0, 3, 0.0, 0.5), v(-0.4375, 0.375));
        assert_eq!(f(0, 3, 0.0, 0.0), v(0.0, -1.5));
        assert_eq!(f(2, 3, 0.0, 0.25), v(3.515625, 12.1875));
        // sqrt(1 - x^2) and its slope
        assert_eq!(f(1, 1, 0.0, 0.6), v(0.8, -0.75));
        // c so small that c^2 is below every double
        assert_eq!(f(0, 2, 1e-200, 0.5), v(-0.125, 1.5));
        assert_eq!(f(0, 2, -3.0, 0.5), f(0, 2, 3.0, 0.5));
    }
}

/// S' vanishes at a rational point for c = 0 (P_3^2' at x^2 = 1/3 does not; P_4^4' at 0 does), value 0 stays 0.
#[test]
fn exact_zeros() {
    assert_eq!(pro_ang1(4, 4, 0.0, 0.0), v(105.0, 0.0));
    assert_eq!(obl_ang1(4, 5, 7.0, 0.0).unwrap().value, 0.0);
    assert_eq!(obl_ang1(4, 4, 7.0, -0.0), v(105.0, 0.0));
    assert_eq!(obl_rad1(1, 2, 7.0, 0.0).unwrap().value.to_bits(), 0);
    assert_eq!(obl_rad1(1, 1, 7.0, -0.0).unwrap().derivative.to_bits(), 0);
    // P_5^3 = (105/2)(9x^2-1)(1-x^2)^(3/2) has its zero at 1/3, no double; next to it the value keeps all its digits
    let x = 1.0 / 3.0f64;
    let p = pro_ang1(3, 5, 0.0, x).unwrap().value;
    // 9 x^2 - 1 = -2^-54 6 + ... for x = 1/3 - 2^-54/3
    let want = -52.5 * 6.0 * 2f64.powi(-54) / 3.0 * (8.0f64 / 9.0).powf(1.5);
    assert!((p / want - 1.0).abs() < 1e-14, "{p} {want}");
}

/// R1 R2' - R1' R2 = 1/(c (x^2 -+ 1)): the doubles nearest to the four numbers give it to a few units.
#[test]
fn wronskian() {
    for (o, m, n, c, x) in [
        (false, 0, 3, 2.5, 1.0009765625), (false, 5, 60, 9.0, 1.0625), (false, 2, 35, 40.0, 1.25), (false, 0, 1, 300.0, 1.03125), (false, 100, 120, 3.0, 1.125),
        (true, 0, 3, 2.5, 0.0009765625), (true, 5, 60, 9.0, 0.5), (true, 2, 35, 40.0, 1.375), (true, 0, 1, 90.0, 0.25), (true, 60, 60, 3.0, 0.75),
    ] {
        let mut s = Spheroidal::new(if o { Kind::Oblate } else { Kind::Prolate }, m, n, c).unwrap();
        let (a, b) = (s.radial1(x).unwrap(), s.radial2(x).unwrap());
        let w = c * (x * x + if o { 1.0 } else { -1.0 });
        let (p, q) = (a.value * b.derivative * w, a.derivative * b.value * w);
        assert!((p - q - 1.0).abs() <= 4.0 * f64::EPSILON * (p.abs() + q.abs() + 1.0), "{o} {m} {n} {c} {x}: {p} {q}");
    }
}

/// The angular functions of one m and c are orthogonal, and their norm follows from the radial function: R1 at a large
/// argument isn't needed, only S; Gauss-Legendre quadrature with 60 nodes (Newton's method on P_60).
#[test]
fn orthogonal() {
    const N: usize = 60;
    let mut nodes = vec![];
    for i in 0..N {
        let mut x = (std::f64::consts::PI * (i as f64 + 0.75) / (N as f64 + 0.5)).cos();
        let mut d = 0.0;
        for _ in 0..8 {
            let (mut a, mut b) = (1.0, x);
            for k in 2..=N {
                (a, b) = (b, ((2 * k - 1) as f64 * x * b - (k - 1) as f64 * a) / k as f64);
            }
            d = N as f64 * (x * b - a) / (x * x - 1.0);
            x -= b / d;
        }
        nodes.push((x, 2.0 / ((1.0 - x * x) * d * d)));
    }
    for (kind, m, c) in [(Kind::Prolate, 0, 6.0), (Kind::Prolate, 3, 11.0), (Kind::Oblate, 1, 5.0)] {
        let rows: Vec<Vec<f64>> = (m..m + 7)
            .map(|n| {
                let mut s = Spheroidal::new(kind, m, n, c).unwrap();
                nodes.iter().map(|&(x, _)| s.angular(x).unwrap().value).collect()
            })
            .collect();
        let dot = |a: &[f64], b: &[f64]| (0..N).map(|i| nodes[i].1 * a[i] * b[i]).sum::<f64>();
        for i in 0..7 {
            for j in 0..i {
                let size = (dot(&rows[i], &rows[i]) * dot(&rows[j], &rows[j])).sqrt();
                assert!(dot(&rows[i], &rows[j]).abs() < 1e-13 * size, "{kind:?} {m} {i} {j}");
            }
        }
    }
}

/// One `Spheroidal` used in any order gives what fresh calls give.
#[test]
fn any_order() {
    for kind in [Kind::Prolate, Kind::Oblate] {
        let mut s = Spheroidal::new(kind, 1, 4, 33.0).unwrap();
        for x in [1.0625, 9.0, 1.4375, 1.0, 1.0000001, 50.0, 1.25] {
            let (r2, a, r1) = (s.radial2(x), s.angular(1.0 / x), s.radial1(x));
            let fresh = || Spheroidal::new(kind, 1, 4, 33.0).unwrap();
            assert_eq!((r2, a, r1), (fresh().radial2(x), fresh().angular(1.0 / x), fresh().radial1(x)));
        }
    }
}

/// Above n = 1000 and c = 1000, where nothing was tried before: closed forms for c = 0, the Wronskian, the sizes of
/// lambda for large c (DLMF 30.9.1, 30.9.4), and levels of precision that aren't enough.
#[test]
fn large() {
    // S_n(0) = P_n(0) = (-1)^(n/2) (n-1)!!/n!!, lambda = n (n+1)
    let p = (1..=2500).fold(1.0f64, |p, k| p * (2 * k - 1) as f64 / (2 * k) as f64);
    let got = pro_ang1(0, 5000, 0.0, 0.0).unwrap();
    assert!((got.value / p - 1.0).abs() < 1e-12 && got.derivative == 0.0);
    assert_eq!(obl_cv(3, 5000, 0.0), Ok(5000.0 * 5001.0));
    // prolate: lambda = q c + m^2 - (q^2 + 5)/8 + O(1/c), q = 2 (n-m) + 1; oblate: -c^2 + 2 c (nu + 1) + O(1), nu = n for m = 0, n even
    let c = 20000.0;
    assert!((pro_cv(1, 3, c).unwrap() - (5.0 * c + 1.0 - 30.0 / 8.0)).abs() < 1e-2);
    assert!((obl_cv(0, 2, c).unwrap() + c * c - 6.0 * c).abs() < 20.0);
    // by shooting (PROVENANCE.md)
    for (o, m, n, c, want) in [
        (true, 0, 1500, 700.0, 2009835.5675734645),
        (true, 1, 4, 1100.0, -1201208.0072901389),
        (true, 3, 5, 1500.0, -2232014.014034558),
        (true, 40, 1250, 3.0, 1563745.504605208),
        (false, 0, 0, 1700.0, 1699.2498896246937),
        (false, 0, 3, 1200.0, 8393.244518676998),
        (false, 2, 1300, 50.0, 1692550.1127076764),
        (false, 5, 1050, 1050.0, 1689912.152106558),
    ] {
        assert_eq!(if o { obl_cv(m, n, c) } else { pro_cv(m, n, c) }, Ok(want), "{m} {n} {c}");
    }
    for (o, m, n, c, x) in [(false, 2, 1500, 1500.0, 1.3), (false, 1, 4, 3000.0, 1.02), (true, 3, 1200, 1500.0, 1.7), (true, 0, 2, 2500.0, 2.0)] {
        let mut s = Spheroidal::new(if o { Kind::Oblate } else { Kind::Prolate }, m, n, c).unwrap();
        let (a, b) = (s.radial1(x).unwrap(), s.radial2(x).unwrap());
        let w = 1.0 / (c * (x * x + if o { 1.0 } else { -1.0 }));
        let (u, v) = (a.value * b.derivative, a.derivative * b.value);
        assert!((u - v - w).abs() <= 1e-15 * (u.abs() + v.abs() + w), "{m} {n} {c} {x}: {}", (u - v) / w);
    }
    let mut s = Spheroidal::new(Kind::Oblate, 0, 0, 300.0).unwrap();
    s.set_levels(1);
    assert_eq!(s.radial2(0.0), Err(Error::NoConvergence));
    s.set_levels(9);
    assert_eq!(s.radial2(0.0), obl_rad2(0, 0, 300.0, 0.0));
}

/// A kept mode goes back to few bits after an x that needed many, so what it does next
/// takes about as long as before (its lists may be a little longer), not many times as long.
#[test]
fn precision_goes_down_again() {
    let asked = |s: &mut Spheroidal| {
        let mut n = 0;
        s.value(What::Radial2, 5.0, &mut || { n += 1; false }).unwrap();
        n
    };
    let mut s = Spheroidal::new(Kind::Oblate, 0, 0, 400.0).unwrap();
    asked(&mut s);
    let before = asked(&mut s);
    s.radial2(0.0).unwrap();
    asked(&mut s);
    let after = asked(&mut s);
    assert!(after <= 2 * before, "{after} questions, {before} before");
}
