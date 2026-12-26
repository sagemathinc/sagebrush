use spf_parabolic_cylinder::*;

fn un(s: &str) -> f64 {
    f64::from_bits(u64::from_str_radix(s, 16).unwrap())
}
fn call(f: &str, a: f64, x: f64, o: &Options) -> Pair {
    match f {
        "u" => pcfu_with(a, x, o),
        "v" => pcfv_with(a, x, o),
        "w" => pcfw_with(a, x, o),
        "d" => pcfd_with(a, x, o),
        _ => pcfvv_with(a, x, o),
    }
}
const FULL: Options = Options { max_steps: 1_000_000, max_bits: 4000, scaled: true };

/// mant 2^exp against the reference's nearest mantissa: at most 1.02 units (half from each rounding)
fn close(e: &Eval, m: f64, k: i64) -> bool {
    if m == 0.0 {
        return e.value == 0.0 && e.mant == 0.0;
    }
    let d = e.exp - k;
    d.abs() <= 1 && (e.mant * 2f64.powi(d as i32) - m).abs() <= 1.02 * 2f64.powi(-53) && e.mant_err <= 0.51 * 2f64.powi(-53)
}

#[test]
fn reference_values() {
    let mut n = 0;
    for l in include_str!("fixture.txt").lines().filter(|l| !l.starts_with('c')) {
        let t: Vec<&str> = l.split_whitespace().collect();
        let (a, x) = (un(t[1]), un(t[2]));
        let r = call(t[0], a, x, &FULL);
        for (e, i) in [(&r.f, 3), (&r.d, 5)] {
            let m = if t[i] == "0" { 0.0 } else { un(t[i]) };
            assert!(close(e, m, t[i + 1].parse().unwrap()), "{} {a:?} {x:?}: {e:?}, not {m} 2^{}", t[0], t[i + 1]);
        }
        // without `scaled` the doubles are the same
        let q = call(t[0], a, x, &Options::default());
        assert!(q.f.value == r.f.value && q.d.value == r.d.value, "{l}");
        n += 1;
    }
    assert!(n >= 250, "{n}");
}

#[test]
fn complex_reference_values() {
    let mut n = 0;
    for l in include_str!("fixture.txt").lines().filter(|l| l.starts_with('c')) {
        let t: Vec<&str> = l.split_whitespace().collect();
        let (x, y, k) = (un(t[1]), un(t[2]), t[3].parse::<usize>().unwrap());
        let r = pcfd_int_c(k, x, y).unwrap();
        assert_eq!(r.len(), k + 1);
        for (e, i) in [(&r[k].f, 4), (&r[k].d, 6)] {
            let (p, q) = (un(t[i]), un(t[i + 1]));
            let s = p.hypot(q) * 3e-16;
            assert_eq!(e.status, Status::Ok);
            assert!((e.re - p).abs() <= s && (e.im - q).abs() <= s, "{l}: {e:?}");
        }
        n += 1;
    }
    assert_eq!(n, 60);
}

#[test]
fn exact_and_special_values() {
    let e = |p: Eval| (p.value, p.err, p.status);
    let zero = (0.0, 0.0, Status::Ok);
    // zeros at doubles: D_2(+-1) = 0, D_n'(0) or D_n(0) by parity, V and U at 0, D_0'(0)
    assert_eq!(e(pcfd(2.0, 1.0).f), zero);
    assert_eq!(e(pcfd(2.0, -1.0).f), zero);
    assert_eq!(e(pcfu(-2.5, 1.0).f), zero);
    assert_eq!(pcfd(2.0, 1.0).d.status, Status::Ok);
    assert!((pcfd(2.0, 1.0).d.value - 2.0 * (-0.25f64).exp()).abs() < 1e-15);
    assert_eq!(e(pcfd(3.0, 0.0).f), zero);
    assert_eq!(e(pcfd(4.0, 0.0).d), zero);
    assert_eq!(e(pcfd(0.0, 0.0).d), zero);
    assert_eq!(e(pcfv(1.5, 0.0).f), zero);
    assert_eq!(e(pcfv(-0.5, 0.0).f), zero);
    assert_eq!(e(pcfv(0.5, 0.0).d), zero);
    assert_eq!((pcfd(0.0, 0.0).f.value, pcfd(1.0, 0.0).d.value), (1.0, 1.0));
    // -v - 1/2 is not rounded: D_v(-30) is about e^-225 - v sqrt(2 pi) e^225 / 30, whose first term wins for v = 1e-250,
    // and whose second one for v = 1e-17
    let d = pcfd(1e-250, -30.0).f;
    assert!((d.value.ln() + 225.0).abs() < 1e-10, "{d:?}");
    let d = pcfd(1e-17, -30.0).f;
    assert!((d.value / (-1e-17 * (2.0 * std::f64::consts::PI).sqrt() * 225f64.exp() / 30.0) - 1.0).abs() < 0.01 && d.status == Status::Ok);
    // a subnormal x
    let d = pcfd(1.0, 5e-324);
    assert_eq!((d.f.value, d.f.status, d.d.value), (5e-324, Status::Underflow, 1.0));
    // far out and infinite
    for x in [2e9, 1e300, f64::INFINITY] {
        assert_eq!((pcfu(3.0, x).f.value, pcfu(3.0, x).d.value, pcfu(3.0, x).f.status), (0.0, 0.0, Status::Underflow));
        assert_eq!((pcfv(3.0, x).f.value, pcfv(3.0, x).d.value), (f64::INFINITY, f64::INFINITY));
        // 1/Gamma(1/2 + a) > 0; D_3(-x) = -D_3(x) -> 0; sin(pi a) < 0 for a = 1.5
        assert_eq!((pcfu(3.0, -x).f.value, pcfu(3.0, -x).d.value), (f64::INFINITY, f64::NEG_INFINITY));
        assert_eq!(pcfd(3.0, -x).f.value, 0.0);
        assert_eq!(pcfu(-1.0, -x).f.value, f64::NEG_INFINITY);
        assert_eq!((pcfv(1.5, -x).f.value, pcfv(1.5, -x).d.value), (f64::NEG_INFINITY, f64::INFINITY));
        assert_eq!(pcfv(2.0, -x).f.value, 0.0);
    }
    // the same signs just inside
    assert_eq!((pcfu(3.0, -9e8).f.value, pcfu(3.0, -9e8).d.value), (f64::INFINITY, f64::NEG_INFINITY));
    assert_eq!((pcfv(1.5, -9e8).f.value, pcfv(1.5, -9e8).d.value), (f64::NEG_INFINITY, f64::INFINITY));
    assert_eq!((pcfv(2.0, -9e8).f.value, pcfu(-1.0, -9e8).f.value), (0.0, f64::NEG_INFINITY));
    assert_eq!((pcfw(1.0, f64::INFINITY).f.value, pcfw(1.0, f64::INFINITY).d.status), (0.0, Status::Domain));
    for (a, x) in [(f64::NAN, 1.0), (1.0, f64::NAN), (f64::INFINITY, 1.0), (2e15, 1.0), (f64::NEG_INFINITY, 0.0)] {
        for f in ["u", "v", "w", "d", "vv"] {
            let r = call(f, a, x, &FULL);
            assert!(r.f.value.is_nan() && r.d.value.is_nan() && r.f.status == Status::Domain);
        }
    }
    assert_eq!(pcfw(1.0, 1e200).f.status, Status::Domain);
}

/// m 2^e (e large), as a pair for sums of a few such numbers
fn sum(v: &[(f64, i64)]) -> f64 {
    // relative to the largest term
    let top = v.iter().filter(|t| t.0 != 0.0).map(|t| t.1).max().unwrap();
    v.iter().map(|t| if top - t.1 > 1000 { 0.0 } else { t.0 * 2f64.powi((t.1 - top) as i32) }).sum::<f64>()
}
fn split(v: f64) -> (f64, i64) {
    let e = if v == 0.0 { 0 } else { v.abs().log2() as i64 };
    (v / 2f64.powi(e as i32), e)
}
fn times(a: (f64, i64), b: (f64, i64)) -> (f64, i64) {
    (a.0 * b.0, a.1 + b.1)
}

/// 12.8.2, 12.8.3, 12.8.6, 12.8.7 and both Wronskians, for orders to 3 10^10 and arguments to 8.7 10^5.
#[test]
fn relations_at_extreme_arguments() {
    let mut n = 0;
    for a in [30.0, 1234.5, 98765.25, 1e8, 3e10] {
        for x in [1e-3, 0.7, 11.0, 300.0, 2.0 * f64::sqrt(a) - 0.3, 2.0 * f64::sqrt(a) + 0.4, 5.0 * f64::sqrt(a), 3e5] {
            for (a, x) in [(a, x), (-a, x), (a, -x), (-a, -x)] {
                let g = |f: &str, a: f64| {
                    let r = call(f, a, x, &FULL);
                    assert!(r.f.mant_err <= 6e-17 && r.d.mant_err <= 6e-17, "{f} {a} {x} {r:?}");
                    ((r.f.mant, r.f.exp), (r.d.mant, r.d.exp))
                };
                let h = split(0.5 * x);
                let (u, u1) = (g("u", a), g("u", a + 1.0));
                let t = [u.1, times(h, u.0), times(split(a + 0.5), u1.0)];
                assert!(sum(&t).abs() < 1e-15, "12.8.2 {a} {x} {}", sum(&t));
                let t = [u1.1, times(h, (-u1.0 .0, u1.0 .1)), u.0];
                assert!(sum(&t).abs() < 1e-15, "12.8.3 {a} {x} {}", sum(&t));
                let (v, v1) = (g("v", a), g("v", a + 1.0));
                let t = [v1.1, times(h, (-v1.0 .0, v1.0 .1)), times(split(-(a + 0.5)), v.0)];
                assert!(sum(&t).abs() < 1e-15, "12.8.6 {a} {x} {}", sum(&t));
                let t = [v.1, times(h, v.0), (-v1.0 .0, v1.0 .1)];
                assert!(sum(&t).abs() < 1e-15, "12.8.7 {a} {x} {}", sum(&t));
                let m = |p: (f64, i64)| (-p.0, p.1);
                let t = [times(u.0, v.1), m(times(u.1, v.0)), m(split((2.0 / std::f64::consts::PI).sqrt()))];
                assert!(sum(&t).abs() < 1e-15, "12.2.10 {a} {x} {}", sum(&t));
                if x > 0.0 {
                    let (w, z) = (g("w", a), { let r = call("w", a, -x, &FULL); ((r.f.mant, r.f.exp), (r.d.mant, r.d.exp)) });
                    // W W(-)' - W' W(-) = 1, W(-)' = -W'(a, -x)
                    let t = [m(times(w.0, z.1)), m(times(w.1, z.0)), (-1.0, 0)];
                    assert!(sum(&t).abs() < 1e-15, "12.14.3 {a} {x} {}", sum(&t));
                }
                n += 1;
            }
        }
    }
    assert_eq!(n, 160);
}

#[test]
fn sequences_are_the_single_values() {
    for v in [0.0, 0.3, 7.9, 40.5, -0.7, -12.25, -40.0, 25.0] {
        for x in [0.0, 0.4, -2.0, 6.0, -9.5, 30.0] {
            for (s, f) in [(pcfd_seq(v, x), "d"), (pcfvv_seq(v, x), "vv")] {
                let s = s.unwrap();
                assert_eq!(s.len(), v.abs() as usize + 1);
                for (i, p) in s.iter().enumerate() {
                    let i = if v < 0.0 { -(i as f64) } else { i as f64 };
                    let order = v - v.trunc() + i;
                    // (the sequence's orders are exact; the double beside them can be an ulp off)
                    let exact = order - i == v - v.trunc();
                    let q = call(f, order, x, &Options::default());
                    for (a, b) in [(p.f, q.f), (p.d, q.d)] {
                        assert!(matches!(a.status, Status::Ok | Status::Overflow | Status::Underflow), "{f} {order} {x} {a:?}");
                        if exact {
                            assert!(a.value == b.value || (a.value - b.value).abs() <= 2.3e-16 * b.value.abs(), "{f} {order} {x}: {a:?} {b:?}");
                        }
                    }
                }
            }
        }
    }
    assert!(pcfd_seq(1e16, 1.0).is_none() && pcfd_seq(f64::NAN, 1.0).is_none() && pcfd_seq(f64::INFINITY, 1.0).is_none());
    assert!(pcfd_int_c(2, f64::NAN, 0.0).is_none());
    // exact zeros and z = 0
    let s = pcfd_int_c(3, 0.0, 0.0).unwrap();
    assert_eq!((s[0].f.re, s[1].f.re, s[1].d.re, s[2].f.re, s[3].f.re), (1.0, 0.0, 1.0, -1.0, 0.0));
    assert_eq!(pcfd_int_c(2, 1.0, 0.0).unwrap()[2].f.re, 0.0);
    // on the real axis the complex sequence is the real one
    for (p, q) in pcfd_int_c(60, -3.7, 0.0).unwrap().iter().zip(pcfd_seq(60.0, -3.7).unwrap()) {
        assert!((p.f.re - q.f.value).abs() <= 2.3e-16 * q.f.value.abs() && p.f.im == 0.0);
        assert!((p.d.re - q.d.value).abs() <= 2.3e-16 * q.d.value.abs());
    }
}

/// Long sequences through the turning point, on the side where the direct way needs the reflection formula:
/// every 7th entry against the single value, as mant 2^exp, so also where the double is 0 or infinite.
#[test]
fn long_sequences_beyond_the_turning_point() {
    let o = Options { scaled: true, ..Default::default() };
    for (v, x) in [(1000.5, -60.0), (900.0, -60.0), (300.25, -31.0), (-400.5, -20.0), (500.75, 44.0)] {
        for (s, f) in [(pcfd_seq_with(v, x, &o), "d"), (pcfvv_seq_with(v, x, &o), "vv")] {
            for (i, p) in s.unwrap().iter().enumerate().step_by(7) {
                let order = v - v.trunc() + if v < 0.0 { -(i as f64) } else { i as f64 };
                let q = call(f, order, x, &o);
                for (a, b) in [(p.f, q.f), (p.d, q.d)] {
                    let y = b.mant * 2f64.powi((b.exp - a.exp).clamp(-1000, 1000) as i32);
                    let r = a.mant_err + b.mant_err * 2f64.powi((b.exp - a.exp).clamp(-1000, 1000) as i32);
                    assert!((a.mant - y).abs() <= r && r <= 2.3e-16 * a.mant.abs(), "{f} {order} {x}: {a:?} {b:?}");
                }
            }
        }
    }
}

/// Steele, Lea and Flood 2014, figure 16
fn next(s: &mut u64) -> u64 {
    *s = s.wrapping_add(0x9e3779b97f4a7c15);
    let mut z = *s;
    z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
    z ^ (z >> 31)
}

/// Any bit patterns, and any options: a value or a status, never a panic; what is claimed is consistent.
#[test]
fn any_doubles_at_all() {
    let mut s = 3u64;
    let mut seen = 0;
    for i in 0..3000 {
        let mut any = |wide: bool| {
            let b = next(&mut s);
            if wide { f64::from_bits(b) } else { f64::from_bits((b & 0x800f_ffff_ffff_ffff) | ((960 + (next(&mut s) % 115)) << 52)) }
        };
        let (a, x) = (any(i % 5 == 0), any(i % 7 == 0));
        let o = match i % 3 {
            0 => Options::default(),
            1 => FULL,
            _ => Options { max_steps: next(&mut s) % 300, max_bits: next(&mut s) % 300, scaled: i % 2 == 0 },
        };
        for f in ["u", "v", "w", "d", "vv"] {
            let r = call(f, a, x, &o);
            for e in [r.f, r.d] {
                match e.status {
                    Status::Ok => {
                        assert!(e.value.is_finite() && e.mant_err <= 0.52 * 2f64.powi(-53), "{f} {a:?} {x:?} {e:?}");
                        seen += 1;
                    }
                    Status::Overflow => assert!(e.value.is_infinite() && e.err.is_infinite()),
                    Status::Underflow => assert!(e.value.abs() <= f64::MIN_POSITIVE && e.err < 1e-300),
                    Status::Domain | Status::Failed => assert!(e.value.is_nan()),
                    Status::Inaccurate => assert!(!e.value.is_nan() && e.err >= 0.0),
                }
                if i % 3 < 2 && a.abs() <= 1e15 && x.abs() <= 1e9 {
                    assert!(!matches!(e.status, Status::Failed | Status::Inaccurate | Status::Domain), "{f} {a:?} {x:?} {e:?}");
                }
            }
        }
    }
    assert!(seen > 9000, "{seen}");
}
