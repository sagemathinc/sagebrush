//! Reference values, conventions, limits and errors.
mod calls;
use calls::*;

fn un(s: &str) -> f64 {
    f64::from_bits(u64::from_str_radix(s, 16).unwrap())
}
/// Within one unit in the last place of b, or `extra`.
fn near(a: f64, b: f64, extra: f64) -> bool {
    a == b || (a.is_nan() && b.is_nan()) || (a - b).abs() <= extra || (a.is_finite() && a.signum() == b.signum() && a.to_bits().abs_diff(b.to_bits()) <= 1)
}
fn close(a: f64, b: f64) -> bool {
    a == b || (a - b).abs() <= 6e-8 * b.abs().max(1e-4)
}
const N: Norm = Norm::None;
const IN: Branch = Branch::Inside;
const OUT: Branch = Branch::Outside;
const AUTO: Branch = Branch::Auto;
const INF: f64 = f64::INFINITY;

fn eval(k: &str, n: i64, m: i64, x: f64) -> [f64; 3] {
    match k {
        "p" => p(AUTO, n, m, x, N),
        "pn" => p(AUTO, n, m, x, Norm::Full),
        "ps" => p(AUTO, n, m, x, Norm::Schmidt),
        "pm" => p(AUTO, n, m, x, Norm::FullNoPhase),
        "pg" => p(AUTO, n, m, x, Norm::Geodetic),
        "q" => q(AUTO, n, m, x),
        _ => sph_legendre_p(n, m, x),
    }
    .unwrap()
}

#[test]
fn reference_table() {
    let mut c = 0;
    for l in include_str!("reference.txt").lines() {
        let (a, b) = l.split_once(" = ").unwrap();
        let t: Vec<&str> = a.split(' ').collect();
        let r: Vec<f64> = b.split(' ').map(un).collect();
        let f = eval(t[0], t[1].parse().unwrap(), t[2].parse().unwrap(), un(t[3]));
        for i in 0..3 {
            assert!(near(f[i], r[i], r[i + 3] * 2f64.powi(-90)), "{a} ({:e}) {i}: {:e} {:e}", un(t[3]), f[i], r[i]);
        }
        c += 1;
    }
    assert!(c > 750, "{c}");
}

#[test]
fn one_column_in_each_normalization() {
    // Rodrigues' formula in exact fractions, where sqrt(1-x^2) is one: 3/5 and 4/5, -5/13 and 12/13, 7/25 and 24/25
    let same = |v: Vec<f64>, w: &[f64]| assert!(v.len() == w.len() && v.iter().zip(w).all(|(a, b)| (a - b).abs() <= 1e-14 * b.abs()), "{v:?} {w:?}");
    let over = |d: f64, w: [f64; 5]| w.map(|n| n / d);
    same(legendre(4, 0.6, N).unwrap(), &over(125.0, [-51.0, 72.0, 912.0, -4032.0, 5376.0]));
    same(legendre(4, -5.0 / 13.0, N).unwrap(), &over(28561.0, [-2399.0, -49800.0, 6480.0, 907200.0, 2177280.0]));
    same(legendre(4, 0.28, N).unwrap(), &over(78125.0, [8429.0, 128688.0, -243648.0, -2032128.0, 6967296.0]));
    // the middle and the end
    assert_eq!(legendre(4, 0.0, N).unwrap(), [0.375, 0.0, -7.5, 0.0, 105.0]);
    for (norm, first) in [(N, 1.0), (Norm::Schmidt, 1.0), (Norm::FullNoPhase, 4.5f64.sqrt())] {
        same(legendre(4, 1.0, norm).unwrap(), &[first, 0.0, 0.0, 0.0, 0.0]);
    }
    // degree 3: these times the square roots of the normalizations (mpmath)
    for (x, sch, norm) in [
        (0.6, [-0.36, 0.3919183588453085, 0.743612802471824, 0.40477154050155256], [-0.6734983296193094, 0.5184592558726289, 0.9837072735321214, 0.5354624169818083]),
        (-0.28, [0.36512, -0.35742954326692133, -0.49970780326106573, 0.6994452219866828], [0.6830769725294508, -0.4728348413558375, -0.6610512878135856, 0.9252790565445649]),
    ] {
        same(legendre(3, x, Norm::Schmidt).unwrap(), &sch);
        same(legendre(3, x, Norm::FullNoPhase).unwrap(), &norm);
        // (the addition theorem: Schmidt's squares have the sum 1)
        assert!((sch.iter().map(|a| a * a).sum::<f64>() - 1.0).abs() < 1e-15);
    }
}

#[test]
fn scipy_printed_values() {
    // from SciPy 1.18.1's documentation and output (BSD 3-Clause, NOTICE.md), eight digits as printed
    let t = |a: [f64; 3], b: [f64; 3]| assert!(a.iter().zip(b).all(|(a, b)| close(*a, b)), "{a:?} {b:?}");
    let f = |n, m, x, c, s| assoc_legendre_p(n, m, x, c, s).unwrap();
    t(f(2, 1, 0.5, false, false), [-1.29903811, -1.73205081, 5.77350269]);
    t(f(2, -1, 0.5, false, false), [0.21650635, 0.28867513, -0.96225045]);
    t(f(3, 3, 0.5, false, false), [-9.74278579, 19.48557159, 25.98076211]);
    t(f(2, 1, 1.0, false, false), [0.0, INF, INF]);
    t(f(2, -1, -1.0, false, false), [0.0, -INF, -INF]);
    t(f(3, 2, 1.0, false, false), [0.0, -30.0, -90.0]);
    t(f(2, 1, 2.0, true, false), [10.39230485, 12.12435565, 5.77350269]);
    t(f(3, -2, 2.0, true, false), [0.75, 1.375, 1.5]);
    assert!(f(2, 1, 2.0, false, false)[0].is_nan() && f(2, 1, 0.5, true, false)[0].is_nan());
    assert_eq!(f(2, 3, 0.5, false, false), [0.0; 3]);
    assert_eq!(f(2, -3, 0.5, false, false), [0.0; 3]);
    assert!(close(f(3, -2, 0.5, false, true)[0], 0.96065163));
    t(sph_legendre_p(2, 1, 0.5).unwrap(), [-0.32503853, -0.41740968, 1.30015413]);
    t(sph_legendre_p(2, 1, -0.5).unwrap(), [-0.32503853, 0.41740968, 1.30015413]);
    t(sph_legendre_p(2, -1, 4.0).unwrap(), [-0.38216357, 0.11240582, 1.52865427]);
    t(sph_legendre_p(2, 1, 0.0).unwrap(), [0.0, -0.7725484, 0.0]);
    t(sph_legendre_p(2, 2, 0.0).unwrap(), [0.0, 0.0, 0.7725484]);
    t(q(AUTO, 2, 2, 0.5).unwrap(), [4.06927216, 8.79652601, q(AUTO, 2, 2, 0.5).unwrap()[2]]);
    t(q(AUTO, 1, 2, -2.0).unwrap(), [0.66666667, 0.88888889, q(AUTO, 1, 2, -2.0).unwrap()[2]]);
    t(q(AUTO, 0, 1, -2.0).unwrap(), [-0.57735027, -0.38490018, q(AUTO, 0, 1, -2.0).unwrap()[2]]);
    let h = sph_harm_y(2, 1, 0.5, 0.7).unwrap();
    let c = |a: C, r: f64, i: f64| assert!(close(a.0, r) && close(a.1, i), "{a:?} {r} {i}");
    c(h.y, -0.24860318, -0.20939557);
    c(h.grad[0], -0.31925254, -0.2689027);
    c(h.grad[1], 0.20939557, -0.24860318);
    c(h.hess[0], 0.99441273, 0.83758229);
    c(h.hess[1], 0.2689027, -0.31925254);
    c(h.hess[2], 0.24860318, 0.20939557);
    assert_eq!(sph_harm_y(2, 3, 0.5, 0.7).unwrap().y, (0.0, 0.0));
    for (m, v, x, w) in [(1.0, 2.0, 0.5, -1.299038105676658), (-1.0, 2.0, 0.5, 0.21650635094610968), (1.0, -3.0, 0.5, -1.299038105676658), (0.0, 2.0, 1.5, 2.875), (3.0, 2.0, 0.5, 0.0), (0.0, -1.0, 0.5, 1.0)] {
        assert!(close(lpmv(m, v, x).unwrap(), w));
    }
    assert!(lpmv(1.0, 2.0, 1.5).unwrap().is_nan());
}

#[test]
fn ends_of_the_interval() {
    // closed forms: P_1^1 = -r, P_2^2 = 3 w, P_3^3 = -15 r^3, P_4^4 = 105 w^2
    assert_eq!(p(IN, 1, 1, 1.0, N).unwrap(), [0.0, INF, INF]);
    assert_eq!(p(IN, 1, 1, -1.0, N).unwrap(), [0.0, -INF, INF]);
    assert_eq!(p(OUT, 1, 1, 1.0, N).unwrap(), [0.0, INF, -INF]);
    assert_eq!(p(IN, 2, 2, 1.0, N).unwrap(), [0.0, -6.0, -6.0]);
    assert_eq!(p(OUT, 2, 2, -1.0, N).unwrap(), [0.0, -6.0, 6.0]);
    assert_eq!(p(IN, 3, 2, -1.0, N).unwrap(), [0.0, -30.0, 90.0]); // 15 (x - x^3)
    assert_eq!(p(OUT, 3, 2, 1.0, N).unwrap(), [0.0, 30.0, 90.0]);
    assert_eq!(p(IN, 3, 3, 1.0, N).unwrap(), [0.0, 0.0, -INF]);
    assert_eq!(p(IN, 4, 4, 1.0, N).unwrap(), [0.0, 0.0, 840.0]);
    assert_eq!(p(IN, 9, 6, 1.0, N).unwrap(), [0.0; 3]);
    assert_eq!(p(IN, 7, 0, -1.0, N).unwrap(), [-1.0, 28.0, -378.0]);
    assert_eq!(q(IN, 4, 0, 1.0).unwrap(), [INF; 3]);
    assert_eq!(q(IN, 4, 0, -1.0).unwrap(), [-INF, INF, -INF]);
    assert_eq!(q(OUT, 4, 1, 1.0).unwrap(), [-INF, INF, -INF]);
    // the neighbours of 1 have the limits' signs and are near them
    let (a, b) = (1.0 - f64::EPSILON / 2.0, 1.0 + f64::EPSILON);
    for m in 0..7 {
        for (br, x) in [(IN, a), (OUT, b)] {
            let (l, v) = (p(br, 9, m, 1.0, N).unwrap(), p(br, 9, m, x, N).unwrap());
            for i in 0..3 {
                assert!(if l[i].is_infinite() { v[i].abs() > 1e6 && v[i] * l[i] > 0.0 } else { (v[i] - l[i]).abs() < 1e-2 * l[i].abs().max(100.0) }, "{m} {x} {i} {l:?} {v:?}");
            }
            let (l, v) = (q(br, 9, m, 1.0).unwrap(), q(br, 9, m, x).unwrap());
            assert!((0..3).all(|i| l[i] * v[i] > 0.0), "{m} {x} {l:?} {v:?}");
        }
    }
}

#[test]
fn infinities_nan_zero() {
    assert_eq!(p(AUTO, 0, 0, INF, N).unwrap(), [1.0, 0.0, 0.0]);
    assert_eq!(p(AUTO, 1, 1, -INF, N).unwrap(), [INF, -1.0, 0.0]);
    assert_eq!(p(AUTO, 1, 0, -INF, N).unwrap(), [-INF, 1.0, 0.0]);
    assert_eq!(p(AUTO, 2, 1, INF, N).unwrap(), [INF, INF, 6.0]);
    assert_eq!(p(AUTO, 3, 0, -INF, N).unwrap(), [-INF, INF, -INF]);
    assert_eq!(q(AUTO, 3, 1, INF).unwrap(), [0.0; 3]);
    assert!(p(AUTO, 3, 5, f64::NAN, N).unwrap()[0].is_nan() && q(AUTO, 3, 1, f64::NAN).unwrap()[2].is_nan());
    assert!(sph_legendre_p(2, 1, INF).unwrap()[0].is_nan() && sph_harm_y(2, 0, 0.3, INF).unwrap().y.0.is_nan());
    for x in [0.0, -0.0] {
        assert_eq!(p(AUTO, 2, 1, x, N).unwrap().map(f64::to_bits), [0.0, -3.0, 0.0].map(f64::to_bits));
        assert_eq!(p(AUTO, 4, 0, x, N).unwrap(), [0.375, 0.0, -7.5]);
        assert_eq!(q(AUTO, 0, 0, x).unwrap(), [0.0, 1.0, 0.0]);
        assert_eq!(q(AUTO, 2, 1, x).unwrap()[0], 2.0); // from Q_2'(0) = -2
        assert_eq!(q(AUTO, 0, 3, x).unwrap(), [-2.0, 0.0, -18.0]); // -(2 + 6 x^2) (1-x^2)^(-3/2)
    }
    // small x: odd functions keep their relative accuracy
    for x in [5e-324, 1e-310, 1e-200, -1e-40, 7.8e-31, 7.9e-31] {
        assert_eq!(p(AUTO, 3, 0, x, N).unwrap()[0], -1.5 * x);
        assert_eq!(q(AUTO, 0, 0, x).unwrap()[0], x);
        let c = sph_legendre_p(2, 1, x).unwrap()[0] / x.abs();
        assert!((c + 0.7725484040463791).abs() < 1e-9 || x == 5e-324);
    }
}

#[test]
fn degrees_orders_errors() {
    for x in [0.3, 1.7] {
        assert_eq!(p(AUTO, -4, 2, x, N), p(AUTO, 3, 2, x, N));
        assert_eq!(p(AUTO, 3, 4, x, N), Ok([0.0; 3]));
        assert_eq!(p(AUTO, 3, -4, x, N), Err(Error::NotCovered));
        assert_eq!(p(AUTO, 3, -2, x, Norm::Schmidt), Err(Error::Order));
        assert_eq!(p(AUTO, N_MAX + 1, 0, x, N), Err(Error::TooLarge));
        assert_eq!(p(AUTO, i64::MIN, i64::MIN, x, N), Err(Error::TooLarge));
        assert_eq!(p(AUTO, 3, i64::MIN, x, N), Err(Error::TooLarge));
        assert_eq!(q(AUTO, -1, 0, x), Err(Error::Degree));
        assert_eq!(q(AUTO, 3, -4, x), Err(Error::Undefined));
        // DLMF 14.9.3, 14.9.4, 14.9.13, 14.9.14 with (3+1)!/(3-1)! = 12, 6!/0! = 720
        for (m, h) in [(1, 12.0), (2, 120.0), (3, 720.0)] {
            let s = if x < 1.0 && m % 2 == 1 { -1.0 } else { 1.0 };
            for (a, b) in [(p(AUTO, 3, m, x, N), p(AUTO, 3, -m, x, N)), (q(AUTO, 3, m, x), q(AUTO, 3, -m, x))] {
                assert!((a.unwrap()[0] / b.unwrap()[0] / (s * h) - 1.0).abs() < 1e-15);
            }
        }
    }
    assert_eq!(p(IN, 3, 0, 1.5, N), Err(Error::Domain));
    assert_eq!(q(OUT, 3, 0, 0.5), Err(Error::Domain));
    assert_eq!(legendre(-1, 0.5, N), Err(Error::Degree));
    assert_eq!(legendre(1, 1.5, N), Err(Error::Domain));
    assert_eq!(lpmv(0.0, 0.5, 0.5), Err(Error::NotCovered));
    assert_eq!(lpmv(0.5, 2.0, 0.5), Err(Error::Order));
    assert_eq!(lpmv(0.0, 1e300, 0.5), Err(Error::TooLarge));
    // (petabytes: no address space holds them)
    assert_eq!(p_all(AUTO, N_MAX, N_MAX, 0.5, N).err(), Some(Error::Memory));
    assert_eq!(q_all(AUTO, N_MAX, N_MAX, 0.5).err(), Some(Error::Memory));
    assert_eq!(p_all(AUTO, 1, -1, 0.5, N).err(), Some(Error::Order));
    assert_eq!(sph_harm_y_all(-1, 1, 0.5, 0.0).err(), Some(Error::Degree));
}

#[test]
fn sectoral_underflow_does_not_spread() {
    // sin(t)^m underflows long before the values of higher degree do
    let (n, m, t) = (3600i64, 330i64, 0.1f64); // sin t = 0.0998 > m/n: oscillating at n, 10^-330 at n = m
    let a = sph_legendre_p_all(n, m, t).unwrap();
    assert_eq!(a.get(m as usize, m).unwrap()[0], 0.0);
    let v = a.get(n as usize, m).unwrap()[0];
    assert!(v.abs() > 1e-3 && near(v, sph_legendre_p(n, m, t).unwrap()[0], 0.0), "{v}");
    let v = legendre(n, t.cos(), Norm::FullNoPhase).unwrap();
    assert_eq!(v[n as usize], 0.0);
    assert!(v[m as usize].abs() > 1e-3);
}

#[test]
fn arrays_equal_single_values() {
    let xs = [0.0, 1e-320, -3e-31, 1e-20, 0.4, -0.77, 0.999999, 1.0 - f64::EPSILON / 2.0, 1.0, -1.0, 1.0 + f64::EPSILON, 1.02, -2.5, 7.0, 1e9, 1.2e30, 1.3e30, -1e200, INF, -INF];
    let same = |a: &[f64; 3], b: &[f64; 3], what: String| assert!((0..3).all(|i| near(a[i], b[i], 0.0) && a[i].is_sign_negative() == b[i].is_sign_negative()), "{what}: {a:?} {b:?}");
    for x in xs {
        for b in [IN, OUT] {
            if p(b, 0, 0, x, N).is_err() {
                continue;
            }
            for nm in [N, Norm::Full, Norm::Spherical, Norm::Schmidt, Norm::FullNoPhase, Norm::Geodetic] {
                let phase = matches!(nm, N | Norm::Full | Norm::Spherical);
                let t = p_all(b, 12, 14, x, nm).unwrap();
                assert_eq!(t.as_slice().len(), 13 * 29);
                for n in 0..13 {
                    for m in -14i64..15 {
                        let v = if m.abs() > n || (m < 0 && !phase) { [0.0; 3] } else { p(b, n, m, x, nm).unwrap() };
                        same(t.get(n as usize, m).unwrap(), &v, format!("p {n} {m} {x} {b:?} {nm:?}"));
                    }
                    if b == IN {
                        for (m, v) in legendre(n, x, nm).unwrap().iter().enumerate() {
                            assert!(near(*v, t.get(n as usize, m as i64).unwrap()[0], 0.0));
                        }
                    }
                }
            }
            let t = q_all(b, 14, 12, x).unwrap();
            for n in 0..13 {
                for m in 0..15 {
                    same(&t[m * 13 + n], &q(b, n as i64, m as i64, x).unwrap(), format!("q {n} {m} {x} {b:?}"));
                }
            }
        }
        if x.is_finite() {
            let (t, y) = (sph_legendre_p_all(9, 10, x).unwrap(), sph_harm_y_all(9, 10, x, 0.7).unwrap());
            for n in 0..10 {
                for m in -10..11 {
                    same(t.get(n, m).unwrap(), &sph_legendre_p(n as i64, m, x).unwrap(), format!("l {n} {m} {x}"));
                    let (a, b) = (y.get(n, m).unwrap(), sph_harm_y(n as i64, m, x, 0.7).unwrap());
                    let flat = |h: &Harmonic| [h.y, h.grad[0], h.grad[1], h.hess[0], h.hess[1], h.hess[2]];
                    assert!(flat(a).iter().zip(flat(&b)).all(|(a, b)| near(a.0, b.0, 0.0) && near(a.1, b.1, 0.0)), "y {n} {m} {x}");
                }
            }
        }
    }
    let t = p_all(AUTO, 2, 1, 0.5, N).unwrap();
    assert!(t.get(3, 0).is_none() && t.get(0, 2).is_none() && t.get(0, i64::MIN).is_none());
    assert_eq!(t.as_slice()[3 * 2 + 2], *t.get(2, -1).unwrap());
}

#[test]
fn next_to_odd_multiples_of_half_pi() {
    // the doubles nearest to (k + 1/2) pi, and the one nearest of all to a multiple of pi/2: (3/(4 pi))^(1/2) cos, correctly rounded
    let t: [(u64, u64); 13] = [(0x3ff921fb54442d18, 0x3c813f287a192346), (0x4012d97c7f3321d2, 0xbc99debcb725b4ea), (0x401f6a7a2955385e, 0x3ca58ef2989f6c18), (0x4031475cc9eedf01, 0x3cc369d7a4662c5a), (0x40a88e53afb51c8f, 0x3d357e1d7028cae6), (0x4147f7eb8a98f9ef, 0xbdd5d06348aa2b67), (0x416df5e7ff5eedaf, 0xbdfbf4c09a1692d9), (0x417df5e7b3f8fbb3, 0x3e0602afc5912859), (0x417fc2193b2e7b62, 0xbdf5b7568331f2f8), (0x4180076617b6b238, 0x3e0bd2b3acb35ed6), (0x42018e159752b8ae, 0x3e8b1e4a8138c678), (0x43265286144ada4c, 0x3f989498e27a6aaf), (0x7506ac5b262ca1ff, 0xbc10e5fded508bfa)];
    for (t, v) in t {
        assert_eq!(sph_legendre_p(1, 0, f64::from_bits(t)).unwrap()[0].to_bits(), v, "{:e}", f64::from_bits(t));
    }
}

#[test]
fn second_derivative_of_q22_near_zero() {
    for x in [1.6e-5f64, 1.5e-5, 1e-9, -1e-20, 1e-40, 1e-100] {
        let v = q(AUTO, 2, 2, x).unwrap()[2] / (32.0 * x * x * x) - 1.0;
        assert!((v - 2.4 * x * x).abs() < 1e-15, "{x} {v:e}");
        assert!((q(AUTO, 2, -2, x).unwrap()[2] / (32.0 * x * x * x) * 24.0 - 1.0 - 2.4 * x * x).abs() < 1e-15);
    }
}

#[test]
fn thin_arrays() {
    // long at one x each, shorter in every other branch of the method
    for (x, big) in [(0.3, 40_000), (0.0, 40_000), (1.0, 40_000), (1.0000001, 1_000_000), (3.0, 40_000), (1e40, 40_000), (INF, 40_000)] {
        assert_eq!(q_all(AUTO, 1, 40_000, x).unwrap()[5], q(AUTO, 5, 0, x).unwrap());
        assert_eq!(q_all(AUTO, big, 1, x).unwrap()[5], q(AUTO, 1, 2, x).unwrap());
        assert_eq!(p_all(AUTO, 40_000, 0, x, N).unwrap().get(700, 0).unwrap()[0], p(AUTO, 700, 0, x, N).unwrap()[0]);
        assert_eq!(p_all(AUTO, 0, big, x, N).unwrap().get(0, 5), Some(&[0.0; 3]));
    }
    assert_eq!(p_all(AUTO, 1_000_000, 0, 0.3, N).unwrap().get(700, 0).unwrap()[0], p(AUTO, 700, 0, 0.3, N).unwrap()[0]);
    assert_eq!(sph_legendre_p_all(100_000, 1, 0.4).unwrap().get(9, 1).unwrap()[0], sph_legendre_p(9, 1, 0.4).unwrap()[0]);
}
