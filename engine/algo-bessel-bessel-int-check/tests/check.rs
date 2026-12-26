use bessel_check::*;
use spf_bessel_int as p;

/// xorshift64*
struct R(u64);
impl R {
    fn u(&mut self) -> f64 {
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        (self.0.wrapping_mul(0x2545F4914F6CDD1D) >> 11) as f64 / 9007199254740992.0
    }
    fn log(&mut self, a: f64, b: f64) -> f64 {
        (a.ln() + (b / a).ln() * self.u()).exp()
    }
    fn nu(&mut self) -> f64 {
        match (self.u() * 6.0) as i32 {
            0 => (self.u() * 30.0).floor(),
            1 => (self.u() * 60.0).floor() / 2.0,
            2 => (self.u() * 30.0).floor() + self.log(1e-15, 1e-3),
            3 => self.log(25.0, 150.0),
            4 => -self.u() * 30.0,
            _ => self.u() * 26.0,
        }
    }
}
fn call(f: F, nu: f64, x: f64, s: bool) -> f64 {
    match (f, s) {
        (F::J, _) => p::j(nu, x),
        (F::Y, _) => p::y(nu, x),
        (F::I, false) => p::i(nu, x),
        (F::I, true) => p::i_scaled(nu, x),
        (F::K, false) => p::k(nu, x),
        (F::K, true) => p::k_scaled(nu, x),
    }
    .value
}
#[test]
fn the_packs_values_are_enclosed() {
    let mut r = R(0x9E3779B97F4A7C15);
    for f in [F::J, F::Y, F::I, F::K] {
        for n in 0..150 {
            let (nu, s) = (r.nu(), n % 2 == 0);
            let x = if n % 3 == 0 { r.log(1e-6, 1.0) } else { r.log(0.1, 120.0) };
            if let Err(e) = check(f, nu, x, s, call(f, nu, x, s), 2.0) {
                panic!("{f:?} nu={nu:e} x={x:e} scaled {s}: {e}");
            }
        }
    }
}
fn bump(v: f64, n: i64) -> f64 {
    f64::from_bits((v.to_bits() as i64 + n) as u64)
}
#[test]
fn values_wrong_by_300_ulps_are_refused() {
    let mut r = R(77);
    let mut refused = 0;
    for n in 0..400 {
        let f = [F::J, F::Y, F::I, F::K][n % 4];
        let (nu, x) = (r.nu(), r.log(0.05, 60.0));
        let v = call(f, nu, x, false);
        if !v.is_finite() || v.abs() < 1e-290 {
            continue;
        }
        let w = bump(v, if n % 8 < 4 { 300 } else { -300 });
        // (next to a zero 300 ulps are less than 2^-52 M: those the check allows)
        let zeros = nu < 0.0 && nu != nu.trunc();
        let m = if matches!(f, F::J | F::Y) && (zeros || x > nu.abs()) {
            v.hypot(call(if f == F::J { F::Y } else { F::J }, nu, x, false))
        } else if f == F::I && zeros {
            let u = call(f, -nu, x, false);
            u + (v - u).abs()
        } else {
            0.0
        };
        // (an infinite m, where the partner overflows, leaves the point out: the_partner_overflows has such points)
        if (w - v).abs() > 4.0 * f64::EPSILON * m {
            assert!(check(f, nu, x, false, w, 2.0).is_err(), "{f:?} {nu} {x}");
            refused += 1;
        }
    }
    assert!(refused > 300, "{refused}");
}
#[test]
fn broken_outputs_are_refused() {
    // the wrong function, sign, scale, order; the reflection forgotten; an overflow reported as finite and the reverse
    assert!(check(F::J, 2.5, 7.0, false, p::y(2.5, 7.0).value, 2.0).is_err());
    assert!(check(F::Y, 2.5, 7.0, false, -p::y(2.5, 7.0).value, 2.0).is_err());
    assert!(check(F::I, 1.0, 3.0, true, p::i(1.0, 3.0).value, 2.0).is_err());
    assert!(check(F::K, 1.0, 3.0, false, p::k_scaled(1.0, 3.0).value, 2.0).is_err());
    assert!(check(F::J, -3.0, 2.0, false, p::j(3.0, 2.0).value, 2.0).is_err());
    assert!(check(F::I, -2.5, 2.0, false, p::i(2.5, 2.0).value, 2.0).is_err());
    assert!(check(F::K, 400.0, 0.001, false, f64::MAX, 2.0).is_err());
    assert!(check(F::K, 400.0, 0.001, false, f64::INFINITY, 2.0).is_ok());
    assert!(check(F::K, 1.0, 1.0, false, f64::INFINITY, 2.0).is_err());
    assert!(check(F::J, 1.0, 1.0, false, f64::NAN, 2.0).is_err());
    assert!(check(F::J, 0.0, 1.0, false, 0.0, 2.0).is_err());
    // no tolerance at all
    for ulps in [f64::INFINITY, f64::NAN, -1.0] {
        assert!(check(F::J, 1.0, 1.0, false, p::j(1.0, 1.0).value, ulps).is_err());
    }
}
/// Values within the doubles whose partner in sqrt(J^2 + Y^2) is not (negative orders next to an integer for J, to half an odd one for
/// Y): the size of the terms is a finite number, and 2^-52 of it less than 1e-6 of the value. The true values: mpmath, 60 digits
#[test]
fn the_partner_overflows() {
    for (f, nu, x, v) in [
        (F::J, -100.0000000001, 0.055, 1.0882917578265373e302),
        (F::J, -30.00000001, 1e-09, 9.493772790586309e301),
        (F::Y, -100.5000000001, 0.055, 6.554447823593893e303),
        (F::Y, -20.5000001, 1e-14, 8.017002840338804e303),
    ] {
        let o = call(if f == F::J { F::Y } else { F::J }, nu, x, false);
        assert!(o.is_infinite(), "{f:?} {nu} {x}: {o:e}");
        for s in [false, true] {
            for w in [v, call(f, nu, x, s)] {
                check(f, nu, x, s, w, 2.0).unwrap_or_else(|e| panic!("{f:?} {nu} {x}: {e}"));
            }
            for w in [-v, 0.0, v * (1.0 + 1e-6), v * (1.0 - 1e-6), 1.0, 2.0 * v, v * 1e-200, f64::MAX, -f64::MAX, f64::INFINITY] {
                assert!(check(f, nu, x, s, w, 2.0).is_err(), "{f:?} {nu} {x}: {w:e} accepted");
            }
        }
    }
}
/// True values that round to the largest double, which has no next one to measure an ulp by (mpmath: within 0.11 ulp of it)
#[test]
fn an_ulp_at_the_largest_double() {
    for (nu, x) in [(2.25, 1.546129233652398e-137), (5.125, 2.4012600379890018e-60), (11.625, 2.390415806964607e-26)] {
        assert_eq!(call(F::K, nu, x, false), f64::MAX);
        assert!(check(F::K, nu, x, false, f64::MAX, 2.0).is_ok());
        for w in [-f64::MAX, 0.0, 1.0, f64::MAX / 2.0, bump(f64::MAX, -300), f64::INFINITY] {
            assert!(check(F::K, nu, x, false, w, 2.0).is_err(), "{nu} {x}: {w:e} accepted");
        }
    }
}
/// The relations between neighbours with numbers whose sums or products overflow a double: a wrong one has its error, a right one none.
/// Expected values: exact rational arithmetic, pi to 60 digits (tools/relations.py)
#[test]
fn relations_next_to_the_largest_double() {
    let near = |e: f64, w: f64| assert!((e - w).abs() <= 1e-13 * w, "{e:e}, not {w:e}");
    // c_0 + c_2 = m with m = 1e308: 1.7e308 is wrong by 0.7 of 2.7, and 0.9 + 0.1 is right
    near(recurrence(F::J, 1.0, 1.0, [1.7e308, 5e307, 0.0]), 0.7 / 2.7);
    assert!(recurrence(F::Y, 1.0, 1.0, [9e307, 5e307, 1e307]) < 1e-15);
    near(recurrence(F::K, 1.0, 1.0, [-1.7e308, 5e307, 1.7e308]), 2.4 / 4.4);
    // the term with 2 nu/x up to 8 times the largest double: K_19, K_20, K_21 with the middle one 7.5 times too large, and others
    let m = f64::MAX;
    let c = [1.095796651853413e278, 1.3679951799366426e293, 1.797693134862311e308];
    assert!(recurrence(F::K, 20.0, 3.043890313440887e-14, c) < 1e-15);
    near(recurrence(F::K, 20.0, 3.043890313440887e-14, [c[0], 7.5 * c[1], c[2]]), RELATIONS[0]);
    near(recurrence(F::K, 45.54222106933594, 7.881272144106375e-6, [1.2459084112459429e294, 8.0 * 1.4082885826335022e301, 1.6275694783025261e308]), RELATIONS[1]);
    near(recurrence(F::J, 3.8, 1.0, [1.7e308; 3]), RELATIONS[2]);
    near(recurrence(F::J, 4.0, 1.0, [m; 3]), 0.6);
    near(recurrence(F::K, 4.0, 1.0, [m / 2.0, m, m]), 7.5 / 9.5);
    near(recurrence(F::I, 4.0, 1.0, [m, m, 0.0]), 7.0 / 9.0);
    // products J Y beyond it
    near(wronskian_jy(1.0, [3.0, 7.9], [1.7e308, 1.7e308]), RELATIONS[3]);
    near(wronskian_jy(1.0, [8.0, 8.0], [1.7e308, 0.5e308]), RELATIONS[4]);
    let (j, y) = ([-5.486136921065025e155, 2.673368250515123e153], [3.7997017701157826e155, -1.851576477183816e153]);
    assert!(wronskian_jy(0.8021386716165266, j, y) < 1e-15);
    near(wronskian_jy(0.8021386716165266, [j[0], j[1] / 2.0], y), RELATIONS[5]);
    let g = |f, nu: f64, x: f64| [call(f, nu, x, false), call(f, nu + 1.0, x, false)];
    assert!(wronskian_jy(0.055, g(F::J, -60.3, 0.055), g(F::Y, -60.3, 0.055)) < 1e-15);
    // w = 2/(pi 1e-308) = 6.37e307
    let w = 2.0 / (std::f64::consts::PI * 1e-308);
    near(wronskian_jy(1e-308, [0.0, 1.0], [1.7e308, 0.0]), RELATIONS[6]);
    assert!(wronskian_jy(1e-308, [0.0, 1.0], [w, 0.0]) < 1e-15);
    // x so large that pi x overflows
    for (x, w) in [(1e308, RELATIONS[7]), (1.7e308, RELATIONS[8])] {
        assert!(wronskian_jy(x, g(F::J, 1.5, x), g(F::Y, 1.5, x)) < 1e-15);
        near(wronskian_jy(x, [1.5e-154; 2], [1.5e-154; 2]), w);
    }
    // I K' + I' K: relative to the largest of 1/x and the products, also where these overflow
    assert!(wronskian_ik(1e-308, [1.0, 0.0], [1.0, 1e308]) < 1e-15);
    near(wronskian_ik(1.0, [1e200, 1.0], [0.0, 1e200]), 1.0);
    near(wronskian_ik(2.0, [0.25, 0.25], [0.5, 0.5]), 0.5);
}
const RELATIONS: [f64; 9] = [0.7647058823529411, 0.7777777777777765, 0.5833333333333334, 0.44954128440366975, 0.5454545454545454, 0.33333333333333337, 0.45509339611337274, 0.12393749208229776, 0.07682502514359867];
/// What can't be told is no agreement: infinite and NaN numbers, x that is not > 0, and nothing but zeros
#[test]
fn relations_that_say_nothing() {
    let inf = f64::INFINITY;
    for v in [inf, -inf, f64::NAN] {
        assert!(recurrence(F::K, 1.0, 1.0, [v; 3]) == inf && recurrence(F::K, v, 1.0, [1.0; 3]) == inf && recurrence(F::I, 1.0, v, [1.0; 3]) == inf);
        assert!(wronskian_jy(1.0, [0.0; 2], [v; 2]) == inf && wronskian_jy(v, [1.0; 2], [1.0; 2]) == inf);
        assert!(wronskian_ik(1.0, [0.0; 2], [v; 2]) == inf && wronskian_ik(v, [1.0; 2], [1.0; 2]) == inf);
    }
    for x in [0.0, -1.0] {
        assert!(recurrence(F::J, 1.0, x, [1.0; 3]) == inf && wronskian_jy(x, [1.0; 2], [1.0; 2]) == inf && wronskian_ik(x, [1.0; 2], [1.0; 2]) == inf);
    }
    assert!(recurrence(F::J, 1.0, 1.0, [0.0; 3]) == inf);
    // (here 2/(pi x) and 1/x are left: all of it is missing)
    assert!((wronskian_jy(1.0, [0.0; 2], [0.0; 2]) - 1.0).abs() < 1e-15 && (wronskian_ik(1.0, [0.0; 2], [0.0; 2]) - 1.0).abs() < 1e-15);
}
/// Where `check` can't tell, it says so and accepts nothing: Y at a negative order that is half an odd number, with a value below the normal doubles
#[test]
fn where_check_can_not_tell() {
    for (nu, x) in [(-170.5, 1.0), (-170.5, 1.9131931577048407), (-45.5, 1.68e-299), (-142.5, 0.00287), (-399.5, 1.0)] {
        for v in [call(F::Y, nu, x, false), 1.0] {
            assert_eq!(check(F::Y, nu, x, false, v, 2.0), Err("outside this check's range".to_string()));
        }
    }
    // (and where the value is a normal double it can)
    for (nu, x) in [(-30.5, 1.0), (-170.5, 3.0), (-399.5, 60.0)] {
        assert_eq!(check(F::Y, nu, x, false, call(F::Y, nu, x, false), 2.0), Ok(()));
    }
}
/// Orders from -250 to 150, x to 400, more than half of the points for J and Y next to where the partner overflows: no right value refused,
/// no broken one accepted
#[test]
fn broken_values_at_random_points() {
    let mut r = R(20261226);
    let (mut broken, mut partner) = (0, 0);
    for n in 0..240 {
        let f = [F::J, F::Y, F::I, F::K][n % 4];
        let (nu, x) = if matches!(f, F::J | F::Y) && r.u() < 0.6 {
            let c = -(5.0 + r.u() * 95.0).floor() - if f == F::Y { 0.5 } else { 0.0 };
            // x where the partner is about 2^1024 and more: (2 |nu|/(e x))^|nu| (Stirling)
            (c - r.log(1e-9, 1e-2), 2.0 * c.abs() / std::f64::consts::E * (-(700.0 + 25.0 * r.u()) / c.abs()).exp())
        } else {
            (r.u() * 400.0 - 250.0, r.log(1e-3, 400.0))
        };
        let v = call(f, nu, x, false);
        if !(v.is_finite() && v.abs() > 1e-290) {
            continue;
        }
        check(f, nu, x, false, v, 2.0).unwrap_or_else(|e| panic!("{f:?} {nu:e} {x:e}: {e}"));
        partner += (matches!(f, F::J | F::Y) && call(if f == F::J { F::Y } else { F::J }, nu, x, false).is_infinite()) as i32;
        for w in [-v, 0.0, 2.0 * v, 0.5 * v, 1e-100 * v] {
            assert!(check(f, nu, x, false, w, 2.0).is_err(), "{f:?} {nu:e} {x:e}: {w:e} accepted, for {v:e}");
            broken += 1;
        }
    }
    assert!(broken > 800 && partner > 20, "{broken} {partner}");
}
#[test]
fn wronskians_and_recurrences_at_all_sizes() {
    let mut r = R(5);
    let off = 1.0 + 300.0 * f64::EPSILON;
    let mut n = 0;
    while n < 20000 {
        let nu = if n % 2 == 0 { r.log(1e-3, 1e4) } else { r.u() * 40.0 };
        // (nu + 1 and nu - 1 exact)
        let nu = (nu * 1024.0).round() / 1024.0 + 1.0;
        let x = match n % 3 {
            0 => nu * r.log(0.5, 2.0),
            1 => r.log(1e-3, 1e5),
            _ => nu + (r.u() * 30.0 - 10.0) * nu.cbrt(),
        };
        n += 1;
        if x <= 0.0 {
            continue;
        }
        let g = |f, s| [call(f, nu - 1.0, x, s), call(f, nu, x, s), call(f, nu + 1.0, x, s)];
        let (j, y, i, k) = (g(F::J, false), g(F::Y, false), g(F::I, true), g(F::K, true));
        let fine = |v: &[f64]| v.iter().all(|t| t.is_finite() && t.abs() > 1e-290);
        for (f, c) in [(F::J, j), (F::Y, y), (F::I, i), (F::K, k)] {
            if fine(&c) {
                assert!(recurrence(f, nu, x, c) < 1.5e-15, "{f:?} {nu} {x} {c:?}");
            }
        }
        if fine(&j) && fine(&y) {
            assert!(wronskian_jy(x, [j[1], j[2]], [y[1], y[2]]) < 1.5e-15, "{nu} {x}");
            // (where the two products cancel, near x = nu, 300 ulps drown in their rounding)
            if (j[2] * y[1]).abs() * x < 2.0 {
                assert!(wronskian_jy(x, [j[1] * off, j[2] * off], [y[1], y[2]]) > 5e-15, "{nu} {x}");
            }
        }
        if fine(&i) && fine(&k) {
            assert!(wronskian_ik(x, [i[1], i[2]], [k[1], k[2]]) < 1.5e-15, "{nu} {x}");
            assert!(wronskian_ik(x, [i[1] * off, i[2] * off], [k[1], k[2]]) > 1e-14, "{nu} {x}");
        }
    }
}
/// Next to a zero of J, Y or I of a negative order at x < |nu|: the pack's value passes, and one off by 0.9 times 2^-52 of the terms; one off by 4 times that does not
#[test]
fn zeros_of_negative_orders() {
    // (nu = -3.4999, a zero of Y: the point of review 4; the others by bisection on the pack's values)
    let zero = |f: F, nu: f64, mut a: f64, mut b: f64| {
        let neg = call(f, nu, a, false) < 0.0;
        assert!(neg != (call(f, nu, b, false) < 0.0), "{f:?} {nu}");
        for _ in 0..60 {
            let m = (a + b) / 2.0;
            if (call(f, nu, m, false) < 0.0) == neg { a = m } else { b = m }
        }
        a
    };
    let pts = [(F::Y, -3.4999, 0.9219624962922044), (F::J, -3.9, zero(F::J, -3.9, 0.1, 3.9)), (F::J, -7.99, zero(F::J, -7.99, 0.1, 7.9)), (F::I, -1.5, zero(F::I, -1.5, 0.1, 9.0)), (F::I, -1.999, zero(F::I, -1.999, 0.001, 9.0))];
    for (f, nu, x) in pts {
        for s in [false, true] {
            let v = call(f, nu, x, s);
            check(f, nu, x, s, v, 2.0).unwrap_or_else(|e| panic!("{f:?} {nu} {x}: {e}"));
            let m = if f == F::I { 2.0 * call(f, -nu, x, s) } else { call(F::J, nu, x, s).hypot(call(F::Y, nu, x, s)) };
            // (the tolerance is 2^-52 m, not less)
            for t in [v + 0.9 * f64::EPSILON * m, v - 0.9 * f64::EPSILON * m] {
                check(f, nu, x, s, t, 2.0).unwrap_or_else(|e| panic!("{f:?} {nu} {x}: {e}"));
            }
            for t in [v + 4.0 * f64::EPSILON * m, v - 4.0 * f64::EPSILON * m] {
                assert!(check(f, nu, x, s, t, 2.0).is_err(), "{f:?} {nu} {x} {t:e}");
            }
        }
    }
}
