//! Errors, limits, symmetries, special values, the SciPy names, and identities that no table is needed for
use spf_mathieu::*;
use std::cell::Cell;
use std::f64::consts::{FRAC_1_SQRT_2, FRAC_PI_2, PI};
use Parity::{Even, Odd};

#[test]
fn errors() {
    let nan = f64::NAN;
    let inf = f64::INFINITY;
    assert_eq!(characteristic_a(1, nan), Err(Error::Nan));
    assert_eq!(characteristic_b(0, 1.0), Err(Error::Order));
    assert_eq!(characteristic_a(MAX_ORDER + 1, 1.0), Err(Error::Order));
    assert_eq!(characteristic_a(u32::MAX, 1.0), Err(Error::Order));
    for q in [inf, -inf, 1.0001 * MAX_Q, f64::MAX] {
        assert_eq!(characteristic_a(1, q), Err(Error::Parameter));
        assert_eq!(characteristic_b(1, q), Err(Error::Parameter));
        assert_eq!(Mathieu::new(Even, 1, q).err(), Some(Error::Parameter));
    }
    let w = Mathieu::new(Even, 2, 3.0).unwrap();
    assert_eq!(w.angular(nan), Err(Error::Nan));
    assert_eq!(w.angular_degrees(nan), Err(Error::Nan));
    assert_eq!(w.angular(-inf), Err(Error::Argument));
    assert_eq!(w.angular_degrees(inf), Err(Error::Argument));
    assert_eq!(w.coefficients(Some(MAX_COEFFICIENTS + 1)), Err(Error::Count));
    assert_eq!(w.coefficients(Some(usize::MAX)), Err(Error::Count));
    assert_eq!(w.coefficients(Some(0)), Ok(vec![]));
    let r = w.radial().unwrap();
    assert_eq!(r.at(nan), Err(Error::Nan));
    for z in [inf, -inf, 1e300, 40.0, -40.0] {
        assert_eq!(r.at(z), Err(Error::Argument));
    }
    // sqrt q e^z just inside and outside 1e13
    let z = (1e13f64 / 3f64.sqrt()).ln();
    assert!(r.at(z - 1e-6).is_ok() && r.at(z + 1e-6) == Err(Error::Argument));
    for q in [0.0, -0.0, 1e-251, -1e-251] {
        assert_eq!(RadialMathieu::new(Even, 2, q).err(), Some(Error::Parameter));
    }
    assert!(RadialMathieu::new(Odd, 2, MIN_RADIAL_Q).is_ok());
    assert_eq!(RadialMathieu::new(Odd, 0, 1.0).err(), Some(Error::Order));
    assert!(Error::Order.to_string().contains("order"));
}
/// Every place that asks can stop the computation, and the number of questions is bounded
#[test]
fn cancel() {
    for (n, q) in [(3, 5.0), (0, 400.0), (2, -900.0)] {
        let asked = Cell::new(0);
        let run = |limit: usize| {
            asked.set(0);
            let c = || {
                asked.set(asked.get() + 1);
                asked.get() > limit
            };
            Mathieu::with_cancel(Even, n, q, &c)?;
            RadialMathieu::with_cancel(Even, n, q, &c)?.at_with_cancel(0.7, &c)
        };
        run(usize::MAX).unwrap();
        let all = asked.get();
        assert!(all > 4);
        for limit in 0..all {
            assert_eq!(run(limit), Err(Error::Cancelled), "{limit} of {all}");
        }
    }
}
/// How often each stage asks: solving for ce, se; solving for the radial functions; those at z = 0.7 and at 1.2. (The numbers are those
/// of the first version. A place that no longer asks makes one of them less.)
#[test]
fn questions_of_each_stage() {
    for (p, n, q, want) in [
        (Even, 3, 5.0, [5, 5, 8, 2]),
        (Even, 0, 400.0, [26, 5, 2, 2]),
        (Even, 2, -900.0, [33, 74, 1, 14]),
        (Odd, 2, -900.0, [34, 67, 1, 14]),
    ] {
        let asked = Cell::new(0);
        let go = || {
            asked.set(asked.get() + 1);
            false
        };
        Mathieu::with_cancel(p, n, q, &go).unwrap();
        let a = asked.replace(0);
        let r = RadialMathieu::with_cancel(p, n, q, &go).unwrap();
        let b = asked.replace(0);
        r.at_with_cancel(0.7, &go).unwrap();
        let c = asked.replace(0);
        r.at_with_cancel(1.2, &go).unwrap();
        let got = [a, b, c, asked.get()];
        assert!(got.iter().zip(&want).all(|(g, w)| g >= w), "{p:?} {n} {q}: {got:?} for {want:?}");
    }
}
/// A zero next to a value below 2^-256 or above 2^256 (NaN in an earlier version)
#[test]
fn zeros_beside_extreme_values() {
    // about -6.1e-17 w'(pi/2), and w'(pi/2) is of the size e^-2400
    let p = Mathieu::new(Odd, 3, -1427500.0).unwrap().angular(FRAC_PI_2).unwrap();
    assert!(p.value == 0.0 && p.derivative == 0.0, "{p:?}");
    // se_3(z) = z se_3'(0) for tiny z, and se_3'(0) = e^-210 or so
    let w = Mathieu::new(Odd, 3, 12000.0).unwrap();
    let (a, b) = (w.angular(0.0).unwrap(), w.angular(1e-36).unwrap());
    assert!(a.value == 0.0 && a.derivative > 0.0 && a.derivative < 1e-80 && b.derivative == a.derivative);
    assert!((b.value / (1e-36 * a.derivative) - 1.0).abs() < 4e-16);
    // Io_8(z, h) = z Io_8'(0) likewise, and Ke_6'(z) = z Ke_6''(0)
    let r = RadialMathieu::new(Odd, 8, -2.7e-110).unwrap();
    let (a, b) = (r.at(0.0).unwrap(), r.at(1e-9).unwrap());
    assert!(a.first.value == 0.0 && b.first.derivative == a.first.derivative && b.second.value == a.second.value);
    let v = RadialMathieu::new(Even, 6, -6e-30).unwrap().at(1e-9).unwrap();
    assert!(v.first.value > 0.0 && (v.first.derivative / (36.0 * 1e-9 * v.first.value) - 1.0).abs() < 1e-14, "{v:?}");
}
/// The Bessel sequences are long enough for the derivatives too (a panic in an earlier version)
#[test]
fn bessel_sequences_long_enough() {
    for (p, n, q, z) in [(Odd, 44, -3201.0, 0.27), (Even, 102, -2236.0, 1.4000000000000001), (Odd, 37, -1010.0, 0.38), (Even, 108, -3730.0, 1.54)] {
        assert!(RadialMathieu::new(p, n, q).unwrap().at(z).is_ok());
    }
}
/// The coefficients do not depend on how many are asked for, also next to the length of the stored ones (the last ones were
/// wrong by a relative 2e-5 in an earlier version)
#[test]
fn coefficient_count() {
    for (p, n, q) in [(Even, 0, 3.0), (Odd, 7, -400.0), (Even, 500, 1e5), (Odd, 1200, -3e5)] {
        let w = Mathieu::new(p, n, q).unwrap();
        let k = w.coefficients(None).unwrap().len();
        let all = w.coefficients(Some(k + 300)).unwrap();
        for c in [1, k / 2, k - 20.min(k - 1), k - 12.min(k - 1), k - 9.min(k - 1), k - 8.min(k - 1), k - 1, k, k + 1] {
            let v = w.coefficients(Some(c)).unwrap();
            assert!(v.len() == c && v[..] == all[..c], "{p:?} {n} {q} {c} of {k}");
        }
    }
}
/// q = 0: cos nz, sin nz, n^2
#[test]
fn zero_parameter() {
    for n in 0..12u32 {
        for q in [0.0, -0.0] {
            assert_eq!(characteristic_a(n, q).unwrap().to_bits(), ((n * n) as f64).to_bits()); // (+0)
            let w = Mathieu::new(Even, n, q).unwrap();
            assert_eq!(w.eigenvalue().to_bits(), ((n * n) as f64).to_bits());
            let k = if n == 0 { FRAC_1_SQRT_2 } else { 1.0 };
            for z in [0.0, 0.3, 1.2, -2.0, 3.0, 5.5, 100.0] {
                let p = w.angular(z).unwrap();
                assert!((p.value - k * (n as f64 * z).cos()).abs() < 1e-13 * (1.0 + n as f64 * z.abs()));
                assert!((p.derivative + k * n as f64 * (n as f64 * z).sin()).abs() < 1e-13 * (n as f64 * (1.0 + n as f64 * z.abs()) + 1e-9));
                if n > 0 {
                    let p = Mathieu::new(Odd, n, q).unwrap().angular(z).unwrap();
                    assert!((p.value - (n as f64 * z).sin()).abs() < 1e-13 * (1.0 + n as f64 * z.abs()));
                }
            }
            let mut c = w.coefficients(None).unwrap();
            assert_eq!(c.remove(n as usize / 2), k);
            assert!(c.iter().all(|&x| x == 0.0));
        }
    }
}
/// The leading terms for tiny q (DLMF 28.6.1-21): a_0 = -q^2/2, ce_0 = (1 - (q/2) cos 2z)/sqrt 2, A_2 = -q/(2 sqrt 2), a_1 = 1 + q
#[test]
fn tiny_parameter() {
    for q in [1e-9, 1e-15, 5.8e-13, 1e-19, 1e-21, 3e-80, 1e-150, 1e-200, 5e-324] {
        for q in [q, -q] {
            assert_eq!(characteristic_a(0, q).unwrap(), -(q * (0.5 * q)));
            let w = Mathieu::new(Even, 0, q).unwrap();
            assert_eq!(w.eigenvalue(), if q * q == 0.0 { 0.0 } else { -(q * (0.5 * q)) });
            let rel = |x: f64, y: f64| (x - y).abs() <= (1e-15 + q.abs()) * y.abs() + 5e-324;
            let c = w.coefficients(Some(3)).unwrap();
            assert!(rel(c[1], -0.5 * q * FRAC_1_SQRT_2), "{q} {c:?}");
            assert!(rel(c[2], q * q / 32.0 * FRAC_1_SQRT_2) || q.abs() < 1e-140, "{q} {c:?}");
            let p = w.angular(0.5).unwrap();
            assert!(rel(p.derivative, q * 1f64.sin() * FRAC_1_SQRT_2), "{q} {p:?}");
            assert!((characteristic_a(1, q).unwrap() - (1.0 + q)).abs() <= 2.3e-16);
            assert_eq!(characteristic_b(1, q).unwrap(), 1.0 - q);
        }
    }
    // as q -> 0-: Ie_0 -> I_0(2h cosh z) = 1, Ie_1 -> I_1(2h cosh z) = h cosh z, Io_1 -> h sinh z
    let q = 1e-200;
    let h = 1e-100;
    let e0 = Mathieu::new(Even, 0, -q).unwrap().radial().unwrap().at(0.0).unwrap();
    assert!((e0.first.value - 1.0).abs() < 1e-15 && (e0.second.derivative + 1.0).abs() < 1e-15);
    let e1 = RadialMathieu::new(Even, 1, -q).unwrap().at(0.0).unwrap();
    assert!((e1.first.value / h - 1.0).abs() < 1e-15, "{e1:?}");
    let o1 = RadialMathieu::new(Odd, 1, -q).unwrap().at(0.0).unwrap();
    assert!((o1.first.derivative / h - 1.0).abs() < 1e-15 && (o1.second.value * h - 1.0).abs() < 1e-15, "{o1:?}");
}
/// Zeros by symmetry are exact, and the values at multiples of 90 degrees repeat to the bit
#[test]
fn degrees() {
    for (p, n) in [(Even, 0), (Even, 1), (Even, 2), (Even, 5), (Odd, 1), (Odd, 2), (Odd, 3), (Odd, 6)] {
        for q in [3.7, -3.7, 900.0, -900.0] {
            let w = Mathieu::new(p, n, q).unwrap();
            let sign = if n % 2 == 1 { -1.0 } else { 1.0 };
            let v: Vec<Pair> = (0..8).map(|k| w.angular_degrees(90.0 * k as f64).unwrap()).collect();
            for k in 0..8 {
                // even about k 90 degrees: the derivative is 0; else the value
                let even = (p == Even) != (k % 2 == 1 && n % 2 == 1);
                assert_eq!(if even { v[k].derivative } else { v[k].value }.to_bits(), 0);
                if k >= 2 {
                    assert!(v[k].value == sign * v[k - 2].value && v[k].derivative == sign * v[k - 2].derivative);
                }
            }
            // ce_n(0) > 0, se_n'(0) > 0
            assert!(if p == Even { v[0].value } else { v[0].derivative } > 0.0);
            for x in [1e-300, 0.25, 30.0, 44.9, 45.0, 45.1, 89.0, 100.0, 359.0] {
                let (a, b, c) = (w.angular_degrees(x).unwrap(), w.angular_degrees(-x).unwrap(), w.angular_degrees(x + 720.0).unwrap());
                let s = if p == Even { 1.0 } else { -1.0 };
                assert!(b.value == s * a.value && b.derivative == -s * a.derivative);
                if x + 720.0 - 720.0 == x {
                    assert_eq!(a, c);
                }
                let r = w.angular(x * (PI / 180.0)).unwrap();
                let k = (w.eigenvalue().abs() + 2.0 * q.abs() + 1.0).sqrt();
                assert!((r.value - a.value).abs() < 1e-14 * k * 8.0 && (r.derivative - a.derivative).abs() < 1e-14 * k * k * 8.0);
            }
            // a huge angle: exact reduction, 1e22 degrees = 1e22 mod 360 = 280
            assert_eq!(w.angular_degrees(1e22), w.angular_degrees(280.0));
        }
    }
    // pi/2 as a double is 6.123233995736766e-17 short of pi/2
    let w = Mathieu::new(Even, 1, 1.0).unwrap();
    let (a, d) = (w.angular(FRAC_PI_2).unwrap(), w.angular_degrees(90.0).unwrap().derivative);
    assert!((a.value / (-6.123233995736766e-17 * d) - 1.0).abs() < 1e-15 && a.derivative == d);
    // 1e22 mod 2 pi: sin 1e22 = -0.8522008497671888 (a known hard case), here at q = 0
    let s = Mathieu::new(Odd, 1, 0.0).unwrap().angular(1e22).unwrap();
    assert!((s.value + 0.8522008497671888).abs() < 2e-16);
}
/// DLMF 28.2.26-28, 28.2.34-37: q -> -q
#[test]
fn change_of_sign() {
    for q in [0.3, 12.0, 700.0] {
        for m in 0..4u32 {
            assert_eq!(characteristic_a(2 * m, -q), characteristic_a(2 * m, q));
            assert_eq!(characteristic_a(2 * m + 1, -q), characteristic_b(2 * m + 1, q));
            assert_eq!(characteristic_b(2 * m + 2, -q), characteristic_b(2 * m + 2, q));
            let s = if m % 2 == 1 { -1.0 } else { 1.0 };
            for x in [10.0, 45.0, 70.0] {
                for (p, n, r) in [(Even, 2 * m, Even), (Even, 2 * m + 1, Odd), (Odd, 2 * m + 1, Even), (Odd, 2 * m + 2, Odd)] {
                    let a = Mathieu::new(p, n, -q).unwrap().angular_degrees(x).unwrap();
                    let b = Mathieu::new(r, n, q).unwrap().angular_degrees(90.0 - x).unwrap();
                    assert!(a.value == s * b.value && a.derivative == -s * b.derivative);
                }
            }
        }
    }
}
/// int_0^2pi w_m w_n = pi delta, by the trapezoidal rule (exact for trigonometric polynomials of degree < 128)
#[test]
fn orthogonality() {
    for q in [7.0, -150.0] {
        let v: Vec<Vec<f64>> = (0..12)
            .map(|k| {
                let w = Mathieu::new(if k < 6 { Even } else { Odd }, if k < 6 { k } else { k - 5 }, q).unwrap();
                (0..128).map(|j| w.angular_degrees(360.0 * j as f64 / 128.0).unwrap().value).collect()
            })
            .collect();
        for a in 0..12 {
            for b in 0..=a {
                let s: f64 = v[a].iter().zip(&v[b]).map(|(x, y)| x * y).sum::<f64>() / 64.0;
                assert!((s - (a == b) as u8 as f64).abs() < 3e-15, "{a} {b} {s}");
            }
        }
    }
}
/// The Wronskian 2/pi or -1 of the two kinds, also for negative z and where the values are extreme
#[test]
fn wronskian() {
    for (n, q) in [(0, 1e-200), (1, 0.01), (3, 5.0), (6, 100.0), (40, 100.0), (0, 1e4), (60, 1e4), (2, 1e5), (300, 3e4)] {
        for q in [q, -q] {
            for p in [Even, Odd] {
                if n == 0 && p == Odd {
                    continue;
                }
                let r = RadialMathieu::new(p, n, q).unwrap();
                for z in [0.0, 1e-9, 0.003, 0.2, 0.95, 1.0, 1.05, 2.0, 4.0, -1e-9, -0.004, -0.6, -1.7] {
                    let v = r.at(z).unwrap();
                    let (a, b) = (v.first.value * v.second.derivative, v.first.derivative * v.second.value);
                    let w = if q > 0.0 { 2.0 / PI } else { -1.0 };
                    if ![a, b].iter().all(|x| x.is_finite() && (*x == 0.0 || x.abs() > 1e-290)) || (a == 0.0 && b == 0.0) {
                        continue;
                    }
                    assert!((a - b - w).abs() <= 1e-15 * (a.abs() + b.abs() + 1.0), "{p:?} {n} {q} {z}: {a} {b}");
                }
            }
        }
    }
}
/// w1 is even or odd in z; w1, w2 at -z satisfy the same connection as at any other place: W is unchanged and w2 is smooth at 0
#[test]
fn negative_argument() {
    for q in [4.0, -4.0] {
        for (p, s) in [(Even, 1.0), (Odd, -1.0)] {
            let r = RadialMathieu::new(p, 2, q).unwrap();
            let (a, b) = (r.at(0.8).unwrap(), r.at(-0.8).unwrap());
            assert!(b.first.value == s * a.first.value && b.first.derivative == -s * a.first.derivative);
            // five-point Taylor check across 0: w2(h) - w2(-h) = 2h w2'(0) + O(h^3)
            let (c, d, e) = (r.at(1e-5).unwrap().second, r.at(-1e-5).unwrap().second, r.at(0.0).unwrap().second);
            assert!(((c.value - d.value) / 2e-5 / e.derivative - 1.0).abs() < 1e-8);
            assert!(((c.value + d.value) / 2.0 / e.value - 1.0).abs() < 1e-8);
        }
    }
}
/// Far out the radial functions are Bessel functions of 2 h cosh z (DLMF 28.20.11-12): amplitude sqrt(2/(pi x)), and the
/// largest argument allowed
#[test]
fn far_out() {
    let r = RadialMathieu::new(Even, 4, 2.0).unwrap();
    for z in [20.0, 25.0, 29.0] {
        let v = r.at(z).unwrap();
        let x = 2f64.sqrt() * f64::exp(z);
        let m = v.first.value.hypot(v.second.value);
        assert!((m / (2.0 / (PI * x)).sqrt() - 1.0).abs() < 1e-8);
        assert!((v.first.derivative / x + v.second.value).abs() < 1e-7 * m && (v.second.derivative / x - v.first.value).abs() < 1e-7 * m);
    }
    // q < 0: overflow and underflow have the right sign
    let v = RadialMathieu::new(Odd, 3, -2.0).unwrap().at(20.0).unwrap();
    assert!(v.first.value == f64::INFINITY && v.first.derivative == f64::INFINITY && v.second.value == 0.0 && v.second.derivative == 0.0);
}
#[test]
fn extremes_return() {
    for q in [1e8, -1e8] {
        for n in [if q > 0.0 { 0 } else { 17 }] {
            let w = Mathieu::new(Even, n, q).unwrap();
            assert!(w.eigenvalue() < -1.98e8 && w.angular(0.7).is_ok() && w.angular(1.5).is_ok());
        }
    }
    // underflow in the barrier, not garbage: ce_0(0, 1e6) is about e^-2000
    let w = Mathieu::new(Even, 0, 1e6).unwrap();
    assert_eq!(w.angular(0.0).unwrap(), Pair { value: 0.0, derivative: 0.0 });
    assert_eq!(characteristic_a(1 << 20, 0.0).unwrap(), 2f64.powi(40));
    assert_eq!(Mathieu::new(Even, 3, 2.0).unwrap().coefficients(Some(2000)).unwrap()[1999], 0.0);
}
#[test]
fn scipy_names() {
    use spf_mathieu::scipy::*;
    let nan2 = |p: Pair| p.value.is_nan() && p.derivative.is_nan();
    for m in [-1.0, 1.5, f64::NAN, f64::INFINITY, 1e9] {
        assert!(mathieu_a(m, 1.0).is_nan() && mathieu_b(m, 1.0).is_nan());
        assert!(nan2(mathieu_cem(m, 1.0, 1.0)) && nan2(mathieu_modcem1(m, 1.0, 1.0)));
        assert_eq!(mathieu_even_coef(m, 1.0), Err(Error::Order));
    }
    assert!(mathieu_b(0.0, 1.0).is_nan() && mathieu_a(2.0, f64::NAN).is_nan());
    assert_eq!(mathieu_sem(0.0, 1.0, 30.0), Pair { value: 0.0, derivative: 0.0 });
    assert!(nan2(mathieu_sem(0.0, f64::NAN, 30.0)) && nan2(mathieu_sem(0.0, 1.0, f64::INFINITY)));
    for f in [mathieu_modcem1, mathieu_modcem2, mathieu_modsem1, mathieu_modsem2] {
        for q in [0.0, -1.0, f64::NAN] {
            assert!(nan2(f(1.0, q, 0.5)));
        }
        assert!(nan2(f(1.0, 1.0, 1e5)));
    }
    assert_eq!(mathieu_odd_coef(2.0, -1.0), Err(Error::Parameter));
    assert_eq!(mathieu_odd_coef(0.0, 1.0), Err(Error::Order));
    // each name is the function it says
    let (e, o) = (Mathieu::new(Even, 3, 5.0).unwrap(), Mathieu::new(Odd, 3, 5.0).unwrap());
    assert_eq!((mathieu_a(3.0, 5.0), mathieu_b(3.0, 5.0)), (e.eigenvalue(), o.eigenvalue()));
    assert_eq!(mathieu_cem(3.0, 5.0, 20.0), e.angular_degrees(20.0).unwrap());
    assert_eq!(mathieu_sem(3.0, 5.0, 20.0), o.angular_degrees(20.0).unwrap());
    let (re, ro) = (e.radial().unwrap(), o.radial().unwrap());
    assert_eq!((re.eigenvalue(), ro.eigenvalue()), (e.eigenvalue(), o.eigenvalue()));
    let (a, b) = (re.at(0.4).unwrap(), ro.at(0.4).unwrap());
    assert_eq!((mathieu_modcem1(3.0, 5.0, 0.4), mathieu_modcem2(3.0, 5.0, 0.4)), (a.first, a.second));
    assert_eq!((mathieu_modsem1(3.0, 5.0, 0.4), mathieu_modsem2(3.0, 5.0, 0.4)), (b.first, b.second));
    assert_eq!(mathieu_even_coef(3.0, 5.0).unwrap(), e.coefficients(None).unwrap());
    assert_eq!(mathieu_odd_coef(3.0, 5.0).unwrap(), o.coefficients(None).unwrap());
    // SciPy 1.18.1 printed 0.5110227773974206 and 0.4659975750859233
    let p = mathieu_cem(0.0, 1.0, 30.0);
    assert!((p.value - 0.5110227773974206).abs() < 1e-15 && (p.derivative - 0.4659975750859233).abs() < 1e-14);
}
/// The functions with a cancel check are the others, and long loops ask too: at an order of 200,000 between the rows
#[test]
fn asked_between_rows() {
    let c = |p, n, q| characteristic_with_cancel(p, n, q, &|| false);
    assert_eq!((c(Even, 3, 5.0), c(Odd, 3, 5.0), c(Even, 0, 1e-30)), (characteristic_a(3, 5.0), characteristic_b(3, 5.0), characteristic_a(0, 1e-30)));
    let w = Mathieu::new(Odd, 7, -40.0).unwrap();
    for k in [None, Some(5), Some(90)] {
        assert_eq!(coefficients_with_cancel(Odd, 7, -40.0, k, &|| false), w.coefficients(k));
    }
    let asked = |n: u32| {
        let k = Cell::new(0);
        let ask = || {
            k.set(k.get() + 1);
            false
        };
        characteristic_with_cancel(Even, n, 1e3, &ask).unwrap();
        let a = k.replace(0);
        let w = Mathieu::with_cancel(Even, n, 1e3, &ask).unwrap();
        k.set(0);
        w.angular_degrees_with_cancel(20.0, &ask).unwrap();
        (a, k.get())
    };
    let (small, large) = (asked(2_000), asked(200_000));
    assert!(small.0 < 20 && small.1 == 0 && large.0 > 60 && large.1 >= 6, "{small:?} {large:?}");
}
