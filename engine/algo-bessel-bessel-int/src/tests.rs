//! Tests of the private parts: the elementary functions and the tables against identities.
use crate::elem::*;
use crate::tables::*;
fn small(v: D, bits: i32) {
    assert!(v.0.abs() <= 2f64.powi(-bits), "{v:?} is not below 2^-{bits}");
}
/// awkward doubles in (a, b)
fn pts(a: f64, b: f64) -> impl Iterator<Item = f64> {
    (0..2000).map(move |i| a + (b - a) * ((i as f64 * 0.618_033_988_749_894_9) % 1.0))
}
#[test]
fn arithmetic() {
    for x in pts(0.1, 9.0) {
        let v = D(x, x * 1e-17).div(D(3.7, 1e-17));
        small((v * D(3.7, 1e-17) - D(x, x * 1e-17)).scale(1.0 / x), 100);
        small((v.sqrt().sqr() - v).scale(1.0 / v.0), 100);
        let c = v.cbrt();
        small((c.sqr() * c - v).scale(1.0 / v.0), 98);
        small((v.mulf(7.0).divf(7.0) - v).scale(1.0 / v.0), 100);
    }
}
/// The exact sum and product against integers of 128 bits; the first part is the nearest double (the conversion rounds to it)
#[test]
fn sums_and_products_are_exact() {
    let mut s = 0x9E37_79B9_7F4A_7C15u64;
    let mut next = || {
        s ^= s << 13;
        s ^= s >> 7;
        s ^= s << 17;
        s
    };
    for i in 0..100_000 {
        let (r, t) = (next(), next());
        // (53 bits, or few, so that ties come up)
        let bits = if i % 3 == 0 { 60 } else { 11 + i % 7 };
        let (a, b) = ((r >> bits) as i128, (t >> 11) as i128 * if r & 1 == 0 { 1 } else { -1 });
        let p = D::prod(a as f64, b as f64);
        assert_eq!(p.0 as i128 + p.1 as i128, a * b);
        assert_eq!(p.0, (a * b) as f64);
        let a = a << (next() % 64);
        for (a, b) in [(a, b), (b, a), (a + 1, -a)].into_iter().filter(|v| v.0 as f64 as i128 == v.0) {
            let p = D::sum(a as f64, b as f64);
            assert_eq!(p.0 as i128 + p.1 as i128, a + b);
            assert_eq!(p.0, (a + b) as f64);
        }
    }
}
/// exp for every size of argument: the first part positive and in its range (the sign of a result must not depend on it), the
/// exponent the true one, monotone, and out of the range of doubles where it is cut off
#[test]
fn exp_at_every_size() {
    let mut last = (0i64, 0.0);
    for i in 0..200_000 {
        let x = 2f64.powf(-3.0 + 73.0 * i as f64 / 200_000.0);
        let (m, k) = exp(D(x, 0.0));
        let (n, l) = exp(D(-x, 0.0));
        assert!((0.99..2.01).contains(&m.0) && (0.99..2.01).contains(&n.0), "{x:e}: {m:?} 2^{k}, {n:?} 2^{l}");
        assert!((k, m.0) >= last && k < 1 << 62 && l > -(1 << 62), "{x:e}");
        last = (k, m.0);
        if x < 2f64.powi(60) {
            // e^x e^-x = 1, and k is x/ln 2 to a double's precision
            small((m * n).scale(pow2(k + l)).addf(-1.0), if x < 2f64.powi(20) { 73 } else { 44 });
            assert!((k as f64 - x / std::f64::consts::LN_2).abs() <= 1.1 + x * 1e-15, "{x:e}: {k}");
        } else {
            assert!(k == 1 << 61 && l == -k);
        }
    }
    // the arguments of review 4: x = 1.5e17 gave e^x < 0
    for x in [1.5040860561874848e17, 5.03712e16, 1.3548355202381478e17] {
        assert!(exp(D(x, 0.0)).0.0 > 0.0 && exp(D(-x, 0.0)).0.0 > 0.0);
    }
    // e^(n ln 2) = 2^n, n of 60 bits
    for i in 1..60 {
        for n in [2f64.powi(i), 2f64.powi(i) - 1.0, -2f64.powi(i) * 1.625] {
            if n == n.trunc() {
                let (m, k) = exp(d(LN2).mulf(n));
                // (m may come out next to 1 or next to 2)
                let v = m.scale(pow2(k - n as i64));
                small(v.addf(-1.0), if i < 20 { 73 } else { 44 });
            }
        }
    }
    assert!(exp(D(f64::NAN, 0.0)).0.0.is_nan());
    assert!(exp(D(f64::INFINITY, 0.0)).1 == 1 << 61 && exp(D(f64::NEG_INFINITY, 0.0)).1 == -(1 << 61));
}
#[test]
fn t_minus_atan_keeps_its_digits() {
    // against the difference, which is good to 2^-100 absolutely, and next to 1/4 against the series, relatively
    for x in pts(0.25, 3.8729).chain((8..124).map(|j| j as f64 / 32.0)) {
        for lo in [0.0, x * 1e-17, -x * 1e-17] {
            let t = D(x, lo);
            if x + lo >= 0.25 {
                small(t_minus_atan(t) - (t - atan(t)), 99);
            }
            if x < 0.31 {
                let s = t.sqr() * t * horner(&INV_ODD[1..32], -t.sqr());
                small((t_minus_atan(t) - s).div(s), 101);
            }
        }
    }
}
#[test]
fn elementary() {
    for x in pts(1e-3, 40.0) {
        // ln exp x = x; exp's own error is 2^-75 with 3 terms in D, 2^-100 with 7
        small(ln(expd_full(D(x, 0.0))) - D(x, 0.0), 95);
        small(ln(expd(D(x, 0.0))) - D(x, 0.0), 73);
        let t = D(x / 52.0, 0.0);
        let (s, c) = sincos_small(t);
        small((s.sqr() + c.sqr()).addf(-1.0), 75);
        small(atan(s.div(c)) - t, 74);
        small((atan(D(x, 0.0)) + atan(D(x, 0.0).recip())) - d(PI_2), 98);
        let q = x * 1e-4;
        small((ln1p(D(q, 0.0)) - ln(D::sum(1.0, q))).scale(1.0 / q), 85);
    }
    small(ln(D(2.0, 0.0)) - d(LN2), 104);
    small(atan(D::ONE).scale(4.0) - d(PI), 102);
}
#[test]
fn reduction() {
    // x 2/pi mod 4 of a k-fold: k (f, q) by exact arithmetic for x and 3x with 3x exact
    for i in 0..1000 {
        let x = (1u64 << 50 | (i as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15) >> 16) as f64 * 2f64.powi(i % 970 - 60);
        let ((q, f), (r, g)) = (quarter_turns(x), quarter_turns(3.0 * x));
        if 3.0 * x - x - x != x {
            continue;
        }
        let v = f.mulf(3.0).addf((3 * q - r) as f64) - g;
        small(v.addf(-4.0 * (v.0 / 4.0).round()), 100);
    }
    let (q, f) = quarter_turns(1.0);
    assert_eq!(q, 1);
    small(f.addf(1.0) - d(TWO_PI_INV), 104);
}
#[test]
fn rounding_to_f64() {
    let m = D(1.0, 0.0);
    assert_eq!(X::new(m, 1023).to_f64(), 2f64.powi(1023));
    assert_eq!(X::new(m, 1024).to_f64(), f64::INFINITY);
    assert_eq!(X::new(m, -1074).to_f64(), 5e-324);
    assert_eq!(X::new(m, -1075).to_f64(), 0.0); // (a tie)
    assert_eq!(X::new(D(1.0, 1e-20), -1075).to_f64(), 5e-324);
    assert_eq!(X::new(D(1.5, -1e-20), -1074).to_f64(), 5e-324);
    assert_eq!(X::new(D(1.5, 0.0), -1074).to_f64(), 1e-323);
    assert_eq!(X::new(-m, -1022).to_f64(), -f64::MIN_POSITIVE);
    assert_eq!(X::new(D(f64::MAX, 0.0), 0).to_f64(), f64::MAX);
    // (what rounds to 0 keeps its sign, just below half the least double and far below)
    for e in [-1075, -1076, -1077, -1078, -5000, -(1 << 61)] {
        assert_eq!(X::new(-m, e).to_f64().to_bits(), (-0.0f64).to_bits());
        assert_eq!(X::new(m, e).to_f64().to_bits(), 0);
    }
    assert_eq!(X::new(m, i64::MAX / 4).to_f64(), f64::INFINITY);
    for x in pts(1.0, 2.0) {
        // (against the hardware's own single rounding)
        assert_eq!(X::new(D(x, 0.0), -1040).to_f64(), x * 2f64.powi(-1022) * 2f64.powi(-18));
    }
}
#[test]
fn tables() {
    // Ai Bi' - Ai' Bi = 1/pi at every node; y'' = z y ties neighbours together through kernel::airy, tested by ref.txt
    for t in AIRY_T.iter() {
        small((d(t[0]) * d(t[3]) - d(t[1]) * d(t[2])).mulf(2.0) - d(TWO_PI_INV), 100);
    }
    // U_1 = (3 p - 5 p^3)/24, U_2 = (81 p^2 - 462 p^4 + 385 p^6)/1152 (DLMF 10.41.10)
    assert_eq!(&DEBYE[..6], &[1.0, 3.0 / 24.0, -5.0 / 24.0, 81.0 / 1152.0, -462.0 / 1152.0, 385.0 / 1152.0]);
    // A_1(0) = -1/225, B_0(0) = 2^(1/3)/70 (DLMF 10.20.14)
    assert!((OLVER_A[0][0] + 1.0 / 225.0).abs() < 1e-16 && (OLVER_B[0][0] - 2f64.cbrt() / 70.0).abs() < 1e-17);
    // Gamma_1(0) = -gamma, Gamma_2(0) = 1
    assert!(RGAMMA_ODD[0].0 == -0.5772156649015329 && RGAMMA_EVEN[0] == (1.0, 0.0));
}
/// Taylor's series of Ai and Bi from two neighbouring nodes, on both sides of the middle between them, agree to 2^-63 of the function (of
/// the envelope (Ai^2 + Bi^2)^(1/2) for z < 0)
#[test]
fn airy_from_two_nodes() {
    let h = 2f64.powi(-40);
    for j in -64..64 {
        let c = 0.25 * j as f64 + 0.125;
        let ((a, ap, b, bp), (u, up, v, vp)) = (crate::kernel::airy(D::sum(c, -h)), crate::kernel::airy(D::sum(c, h)));
        // (the step 2 h by the mean of the slopes: the rest is z y' h^3/3 ..., below 2^-110)
        let (da, db) = (u - a - D::sum(ap, up).mulf(h), v - b - D::sum(bp, vp).mulf(h));
        let (ma, mb) = if c > 0.0 { (a.0, b.0) } else { (a.0.hypot(b.0), a.0.hypot(b.0)) };
        small(da.scale(1.0 / ma), 63);
        small(db.scale(1.0 / mb), 63);
    }
}
/// A NaN never becomes a number or an infinity
#[test]
fn nan_is_not_rounded() {
    let v = crate::finish(X { m: D(f64::NAN, 0.0), e: 0 }, true);
    assert!(v.value.is_nan() && v.status == crate::Status::NoPrecision);
}
