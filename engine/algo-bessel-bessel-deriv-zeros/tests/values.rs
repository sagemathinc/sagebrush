//! The pack against tests/ref.txt (computed by check/gen_ref.py with mpmath, independent of src/), and published expansions.
use spf_bessel_deriv_zeros::*;
const U: f64 = 1.1102230246251565e-16;

fn kind(s: &str) -> Kind {
    match s {
        "J" => Kind::J,
        "Y" => Kind::Y,
        "I" => Kind::I,
        "K" => Kind::K,
        _ => panic!("{s}"),
    }
}
fn function(s: &str) -> Function {
    match s {
        "J" => Function::J,
        "Y" => Function::Y,
        "DJ" => Function::DJ,
        "DY" => Function::DY,
        _ => panic!("{s}"),
    }
}
/// within the stated error (and the one rounding of the reference); the stated error positive and below `most`
fn close(v: Value, t: f64, most: f64, what: &str) {
    assert!(v.value.is_finite(), "{what}: {v:?}");
    assert!((v.value - t).abs() <= v.error + U * t.abs(), "{what}: {v:?}, true {t:e}");
    assert!(v.error >= 0.4 * U * v.value.abs() && v.error <= most + 1e-323, "{what}: {v:?}, allowed {most:e}");
    assert_eq!(v.status, if t.abs() < f64::MIN_POSITIVE { Status::Underflow } else { Status::Ok }, "{what}");
}

/// The names of scipy::, results one after the other
fn named(name: &str, a: f64, b: f64, n: i64) -> Vec<f64> {
    use scipy::*;
    let no = &|| false;
    let one = |r: Result<f64, Error>| vec![r.unwrap()];
    let two = |r: Result<(f64, f64), Error>| r.map(|(a, b)| vec![a, b]).unwrap();
    let lists = |r: Result<(Vec<f64>, Vec<f64>), Error>| r.map(|(a, b)| [a, b].concat()).unwrap();
    let (i, j) = (a as i64, b as i64);
    match name {
        "jvp" => one(jvp(a, b, n)),
        "yvp" => one(yvp(a, b, n)),
        "ivp" => one(ivp(a, b, n)),
        "kvp" => one(kvp(a, b, n)),
        "h1vp" => two(h1vp(a, b, n)),
        "h2vp" => two(h2vp(a, b, n)),
        "spherical_jn" => vec![spherical_jn(i, b, n == 1)],
        "spherical_yn" => vec![spherical_yn(i, b, n == 1)],
        "spherical_in" => vec![spherical_in(i, b, n == 1)],
        "spherical_kn" => vec![spherical_kn(i, b, n == 1)],
        "riccati_jn" => lists(riccati_jn(i, b, no)),
        "riccati_yn" => lists(riccati_yn(i, b, no)),
        "jn_zeros" => jn_zeros(i, j, no).unwrap(),
        "jnp_zeros" => jnp_zeros(i, j, no).unwrap(),
        "yn_zeros" => yn_zeros(i, j, no).unwrap(),
        "ynp_zeros" => ynp_zeros(i, j, no).unwrap(),
        "jnyn_zeros" => jnyn_zeros(i, j, no).unwrap().concat(),
        _ => panic!("{name}"),
    }
}

#[test]
fn reference() {
    let mut n = [0; 7];
    for l in include_str!("ref.txt").lines().filter(|l| !l.starts_with('#')) {
        let w: Vec<&str> = l.split_whitespace().collect();
        let f = |i: usize| w[i].parse::<f64>().unwrap();
        let m = |i: usize| w[i].parse::<u64>().unwrap();
        match w[0] {
            "d" => {
                n[0] += 1;
                close(derivative(kind(w[1]), f(2), f(3), m(4) as usize), f(5), (60.0 + 3.0 * f(4)) * U * f(6), l);
            }
            "h" => {
                n[1] += 1;
                let h = hankel_derivative(w[1] == "2", f(2), f(3), m(4) as usize);
                let size = 100.0 * U * (f(5).abs() + f(6).abs());
                close(h.re, f(5), size, l);
                close(h.im, f(6), size, l);
            }
            "s" => {
                n[2] += 1;
                let near = if w[1] == "K" && f(3) < 0.0 { 60.0 } else if w[1] == "J" || w[1] == "Y" || f(3) < 0.0 || f(3) > 700.0 { 40.0 } else { 14.0 };
                // (tiny values come from a product of n quotients: 2 units for each; degree 1000 from a recurrence)
                let near = if f(5).abs() < 1e-280 { near + 2.0 * f(2) } else if f(2) > 9999.0 { 150.0 } else if f(2) > 999.0 { 20.0 } else { near };
                close(spherical(kind(w[1]), m(2), f(3), w[4] == "1"), f(5), near * U * f(5).abs(), l);
            }
            "r" => {
                n[3] += 1;
                let k = m(2) as usize;
                let (a, b) = riccati(w[1] == "Y", k, f(3), &|| false).unwrap();
                assert_eq!((a.len(), b.len()), (k + 1, k + 1));
                for (i, v) in a.iter().chain(&b).enumerate() {
                    close(*v, f(4 + i), 60.0 * U * (f(4 + i).abs() + if f(3) > 9.0 { 1.0 } else { 0.2 }), l);
                }
            }
            "z" => {
                n[4] += 1;
                let z = zero(function(w[1]), f(2), m(3)).unwrap();
                let t = f(4);
                assert!((z.x - t).abs() <= 3.0 * U * t, "{l}: {z:?}");
                assert!(z.lo < z.x && z.x < z.hi && z.lo <= t && t <= z.hi && z.hi - z.lo <= 16.0 * U * t, "{l}: {z:?}");
            }
            "p" => {
                n[5] += 1;
                let got = named(w[1], f(2), f(3), w[4].parse().unwrap_or(0));
                let at = w.iter().position(|&s| s == "=").unwrap() + 1;
                assert_eq!(got.len(), w.len() - at, "{l}");
                // (S_0' = cos x and C_0 = -cos x have an absolute error)
                let least = if w[1].starts_with("ric") { 1.0 } else { 0.0 };
                for (i, v) in got.iter().enumerate() {
                    assert!((v - f(at + i)).abs() <= 8.0 * U * f(at + i).abs().max(least), "{l}: {v:e}");
                }
            }
            "e" => {
                n[6] += 1;
                let z = zero(function(w[1]), f(2), m(3)).unwrap();
                // (the zero is f(4) + f(5); the differences of neighbouring doubles are exact)
                assert!(z.lo - f(4) < f(5) && f(5) < z.hi - f(4) && (z.x - f(4)).abs() <= 6.0 * U * f(4), "{l}: {z:?}");
            }
            _ => panic!("{l}"),
        }
    }
    assert_eq!(n, [78, 9, 95, 6, 43, 23, 9]);
}

/// Published: the first zeros at large order, DLMF 10.21.40 with its printed digits. Three terms; the next is 0.06/nu.
#[test]
fn zeros_of_large_order() {
    for (f, a, b) in [(Function::J, 1.8557571, 1.033150), (Function::Y, 0.9315768, 0.260351), (Function::DJ, 0.8086165, 0.072490), (Function::DY, 1.8210980, 0.940007)] {
        for nu in [1e6, 1e9, 1.3e12] {
            if nu > MAX_ORDER {
                assert_eq!(zero(f, nu, 1), Err(Error::TooLarge));
                continue;
            }
            let c = f64::cbrt(nu);
            let z = zero(f, nu, 1).unwrap();
            let e = (z.x - (nu + a * c + b / c)).abs();
            assert!(e <= 6e-8 * c + 4.0 * U * nu, "{f:?} {nu} {z:?} {e}");
            assert!(z.lo > nu && z.hi - z.lo <= 8.0 * U * nu);
        }
    }
}

#[test]
fn special_points() {
    use Kind::*;
    let (inf, nan) = (f64::INFINITY, f64::NAN);
    let is = |v: Value, w: f64, s: Status| {
        assert!(v.status == s && (v.value == w || w.is_nan() && v.value.is_nan()), "{v:?}, {w} {s:?}");
        assert!(match s {
            Status::Overflow => v.error == inf,
            Status::Pole => v.error == 0.0,
            Status::Ok | Status::Underflow => v.error < 1e-15,
            _ => v.error.is_nan(),
        }, "{v:?}");
    };
    // the limits from the right at 0
    is(derivative(J, 5.0, 0.0, 7), -0.0546875, Status::Ok); // -7 binom(7, 1)/2^7
    is(derivative(I, 5.0, 0.0, 7), 0.0546875, Status::Ok);
    is(derivative(J, -1.0, 0.0, 1), -0.5, Status::Ok);
    is(derivative(J, 5.0, 0.0, 6), 0.0, Status::Ok);
    is(derivative(J, 2.5, 0.0, 2), 0.0, Status::Ok);
    is(derivative(J, 2.5, 0.0, 3), inf, Status::Pole);
    is(derivative(I, 2.5, 0.0, 4), -inf, Status::Pole);
    is(derivative(J, 2.5, 0.0, 5), inf, Status::Pole);
    is(derivative(J, 1e-17, 0.0, 1), inf, Status::Pole);
    is(derivative(Y, 0.0, 0.0, 0), -inf, Status::Pole);
    is(derivative(Y, 2.0, 0.0, 1), inf, Status::Pole);
    is(derivative(Y, -3.0, 0.0, 1), -inf, Status::Pole);
    is(derivative(Y, -0.75, 0.0, 0), inf, Status::Pole); // cos(3 pi/4) < 0
    is(derivative(Y, -0.5, 0.0, 0), 0.0, Status::Ok); // J_1/2
    is(derivative(Y, -0.5, 0.0, 1), inf, Status::Pole);
    is(derivative(Y, -1.5, 0.0, 2), -inf, Status::Pole); // -J_3/2
    is(derivative(K, 1.0, 0.0, 3), -inf, Status::Pole);
    is(derivative(Y, 24.99, 5e-324, 1), inf, Status::Overflow);
    let v = derivative(I, 5e-324, 5e-324, 1); // nu/x + x/2
    assert!((v.value - 1.0).abs() <= v.error && v.error < 3e-15, "{v:?}");
    // at a zero of J_0 the error is that of the large terms, 2^-58 M, M = 0.52
    let v = derivative(J, 0.0, 2.404825557695773, 0);
    assert!(v.error > 1.5e-18 && v.error < 1e-17, "{v:?}");
    // infinity, NaN, not real, limits
    is(derivative(J, 2.0, inf, 3), 0.0, Status::Ok);
    is(derivative(I, 1.0, -inf, 2), -inf, Status::Ok);
    is(derivative(K, 1.0, inf, 2), 0.0, Status::Ok);
    is(derivative(J, nan, 1.0, 1), nan, Status::Nan);
    is(derivative(J, 0.5, -1.0, 1), nan, Status::Domain);
    is(derivative(K, 1.0, -1.0, 1), nan, Status::Domain);
    is(derivative(J, inf, 1.0, 1), nan, Status::Domain);
    is(derivative(J, 1.0, 1.0, MAX_DERIVATIVE + 1), nan, Status::TooLarge);
    is(derivative(J, 2.0 * MAX_ORDER, 1.0, 1), nan, Status::TooLarge);
    is(derivative(K, 100.0, 0.05, 40), inf, Status::Overflow);
    is(derivative(K, 100.0, 0.05, 41), -inf, Status::Overflow);
    is(derivative(Y, 100.0, 0.05, 41), inf, Status::Overflow);
    is(derivative(J, 300.0, 1.0, 1), 0.0, Status::Underflow);
    // far beyond the doubles, by a recurrence over 30000 and 10000 orders
    is(derivative(Y, 40000.3, 8334.53, 0), -inf, Status::Overflow);
    is(derivative(Y, 40000.3, 8334.53, 1), inf, Status::Overflow);
    is(derivative(Y, 20000.0, 8334.53, 1), inf, Status::Overflow);
    is(derivative(Y, 40000.3, 8334.53, 1000), -inf, Status::Overflow);
    // so far beyond them that the exponent isn't computed
    is(derivative(Y, 1e12, 5e11, 1000), -inf, Status::Overflow);
    is(derivative(Y, 1e12, 5e11, 999), inf, Status::Overflow);
    is(derivative(J, -1e12 - 0.25, 1.0, 0), inf, Status::Overflow); // -sin(pi a) Y_a
    is(derivative(Y, 1e12, 999e9, 0), -inf, Status::Overflow);
    for k in [J, I] {
        is(spherical(k, 1 << 20, 1.0, false), 0.0, Status::Underflow);
        is(spherical(k, 1 << 20, 1.0, true), 0.0, Status::Underflow);
    }
    // the end of a long list, where nothing is computed any more, against the single values
    for x in [1.5, -1.5] {
        let (a, b) = riccati(true, 5000, x, &|| false).unwrap();
        assert_eq!((a.len(), b.len()), (5001, 5001));
        for k in 400..5001 {
            let s = if x < 0.0 && k % 2 != 0 { inf } else { -inf };
            assert_eq!(s, x.signum() * spherical(Y, k as u64 % 2 + 400, x, false).value);
            is(a[k], s, Status::Overflow);
            is(b[k], -s * x.signum(), Status::Overflow);
        }
    }
    let h = hankel_derivative(true, 0.0, 0.0, 0);
    is(h.re, 1.0, Status::Ok);
    is(h.im, inf, Status::Pole);
    is(hankel_derivative(false, 0.5, -inf, 1).im, 0.0, Status::Ok);
    // spherical
    for (k, n, d, v, s) in [(J, 0, false, 1.0, Status::Ok), (J, 1, false, 0.0, Status::Ok), (I, 0, false, 1.0, Status::Ok), (J, 1, true, 1.0 / 3.0, Status::Ok), (I, 1, true, 1.0 / 3.0, Status::Ok), (J, 2, true, 0.0, Status::Ok),
        (Y, 1, false, -inf, Status::Pole), (Y, 1, true, inf, Status::Pole), (K, 1, false, inf, Status::Pole), (K, 1, true, -inf, Status::Pole)] {
        is(spherical(k, n, 0.0, d), v, s);
    }
    is(spherical(I, 1, -inf, false), -inf, Status::Ok);
    is(spherical(I, 1, -inf, true), inf, Status::Ok);
    is(spherical(K, 2, -inf, false), -inf, Status::Ok);
    is(spherical(K, 2, -inf, true), inf, Status::Ok);
    is(spherical(Y, 2, inf, false), 0.0, Status::Ok);
    is(spherical(J, 2, nan, false), nan, Status::Nan);
    is(spherical(J, MAX_DEGREE + 1, 1.0, false), nan, Status::TooLarge);
    is(spherical(Y, 400, 1.0, false), -inf, Status::Overflow);
    let z = spherical(K, 1, -1.0, false); // pi/2 e (-1 + 1): a true zero
    assert!(z.value.abs() <= z.error && z.error < 1e-14 && z.status == Status::Ok);
    let (a, b) = riccati(true, 2, 0.0, &|| false).unwrap();
    is(a[0], -1.0, Status::Ok);
    is(a[2], -inf, Status::Pole);
    is(b[0], 0.0, Status::Ok);
    is(b[1], inf, Status::Pole);
    let (a, b) = riccati(false, 1, 0.0, &|| false).unwrap();
    assert_eq!((a[0].value, a[1].value, b[0].value, b[1].value), (0.0, 0.0, 1.0, 0.0));
    is(riccati(false, 1, inf, &|| false).unwrap().0[1], nan, Status::Domain);
    is(riccati(false, 1, nan, &|| false).unwrap().1[1], nan, Status::Nan);
}

#[test]
fn errors_and_cancel() {
    assert_eq!((MAX_ORDER, MAX_DERIVATIVE, MAX_DEGREE, MAX_INDEX), (1099511627776.0, 1000, 549755813888, 1099511627776));
    // (with a usize of 32 bits this number doesn't fit)
    let big = 1i64 << 41;
    assert!(scipy::jvp(1.0, 1.0, big).unwrap().is_nan() && scipy::h1vp(1.0, 1.0, big).unwrap().0.is_nan());
    assert_eq!(scipy::jn_zeros(0, big, &|| false), Err(Error::TooLarge));
    assert_eq!(scipy::riccati_jn(big, 1.0, &|| false), Err(Error::TooLarge));
    assert_eq!(zero(Function::J, -1.0, 1), Err(Error::Argument));
    assert_eq!(zero(Function::J, f64::NAN, 1), Err(Error::Argument));
    assert_eq!(zero(Function::J, 1.0, 0), Err(Error::Argument));
    assert_eq!(zero(Function::J, f64::INFINITY, 1), Err(Error::TooLarge));
    assert_eq!(zero(Function::J, 1.0, MAX_INDEX + 1), Err(Error::TooLarge));
    assert_eq!(zeros(Function::J, 1.0, MAX_INDEX as usize + 1, &|| false), Err(Error::TooLarge));
    assert_eq!(zeros(Function::J, -1.0, 0, &|| false), Err(Error::Argument));
    assert_eq!(zeros(Function::J, 1.0, 0, &|| false), Ok(vec![]));
    assert_eq!(riccati(false, MAX_DEGREE as usize + 1, 1.0, &|| false), Err(Error::TooLarge));
    let n = std::cell::Cell::new(0i32);
    let stop = || {
        n.set(n.get() + 1);
        n.get() > 3
    };
    assert_eq!(zeros(Function::Y, 1.0, 100000, &stop), Err(Error::Cancelled));
    assert_eq!(n.replace(0), 4);
    assert_eq!(riccati(true, 100000, 1.0, &stop), Err(Error::Cancelled));
    assert_eq!(n.get(), 4);
    // once for each k, also in the filled end of the list (from k = 178 or so on), and in the lists for j
    for (second, count, last) in [(true, 1000, 700), (false, 50, 7), (true, 1000, 1001), (false, 50, 51)] {
        n.set(0);
        let stop = || {
            n.set(n.get() + 1);
            n.get() == last
        };
        assert_eq!(riccati(second, count, 1.0, &stop), Err(Error::Cancelled));
        assert_eq!(n.get(), last);
        n.set(-1 - count as i32);
        assert!(riccati(second, count, 1.0, &stop).is_ok() && n.get() == 0);
    }
    // the names in scipy:: hand `stop` on
    let yes = &|| true;
    for f in [scipy::jn_zeros, scipy::jnp_zeros, scipy::yn_zeros, scipy::ynp_zeros] {
        assert_eq!(f(1, 2, yes), Err(Error::Cancelled));
    }
    assert_eq!(scipy::jnyn_zeros(1, 2, yes), Err(Error::Cancelled));
    assert_eq!((scipy::riccati_jn(1, 1.0, yes), scipy::riccati_yn(1, 1.0, yes)), (Err(Error::Cancelled), Err(Error::Cancelled)));
    // a list has no length of ours that is too long
    let (a, b) = riccati(true, 1 << 21, 1.0, &|| false).unwrap();
    assert!(a.len() == (1 << 21) + 1 && b.len() == a.len() && a[1 << 21].value == f64::NEG_INFINITY);
    assert_eq!((zeros(Function::J, 1.0, 1 << 21, yes), riccati(false, 1 << 21, 1.0, yes)), (Err(Error::Cancelled), Err(Error::Cancelled)));
    assert_eq!(riccati(false, 1 << 17, 0.0, yes), Err(Error::Cancelled));
    // a single value asks where it takes long, and is the same with and without
    let (j, i) = (Kind::J, Kind::I);
    assert_eq!(derivative_or_stop(j, 0.3, 1.5, 1000, yes), Err(Error::Cancelled));
    assert_eq!(derivative_or_stop(j, 0.3, 1.5, 200, &|| false), Ok(derivative(j, 0.3, 1.5, 200)));
    assert_eq!(derivative_or_stop(j, 3.0, -1.5, 1000, yes), Err(Error::Cancelled));
    for x in [2.0, -2.0] {
        assert_eq!(hankel_derivative_or_stop(true, 0.3, x, 1000, yes), Err(Error::Cancelled));
        assert_eq!(hankel_derivative_or_stop(true, 0.3, x, 3, yes), Ok(hankel_derivative(true, 0.3, x, 3)));
    }
    for d in [false, true] {
        assert_eq!(spherical_or_stop(i, MAX_DEGREE, 1048576.0, d, yes), Err(Error::Cancelled));
        assert_eq!(spherical_or_stop(i, 300, 1.0, d, yes), Ok(spherical(i, 300, 1.0, d)));
    }
    let words = [Error::Argument, Error::TooLarge, Error::Cancelled, Error::NoConvergence, Error::OutOfMemory].map(|e| e.to_string());
    assert_eq!(words, ["argument out of range", "too large for this function", "cancelled", "no convergence", "no memory for the list"]);
}

/// The field `error` where SPEC.md (What to expect of it) names its size, in units of 2^-53 of the value: 4 for each step of
/// the recurrence beyond the doubles, k for the binomial weights from k = 129 on, some 1/s for odd k and x < nu, and a few otherwise
#[test]
fn stated_errors() {
    let units = |v: Value| v.error / v.value.abs() / U;
    let within = |v: Value, lo: f64, hi: f64| assert!(units(v) > lo && units(v) < hi, "{v:?} {}", units(v));
    within(spherical(Kind::Y, 20000, 17813.366883033694, false), 40.0, 80.0);
    within(spherical(Kind::K, 20000, 12862.668238481741, false), 14.0, 25.0);
    within(spherical(Kind::Y, 60000, 56785.17758355859, false), 10.0, 18.0); // Debye's expansion: 8 and the factors
    within(derivative(Kind::K, 40.0, 30.0, 128), 2.0, 9.0);
    within(derivative(Kind::K, 40.0, 30.0, 129), 129.0, 145.0);
    within(derivative(Kind::Y, 1e12, 999999125829.9023, 8), 50.0, 200.0);
    within(derivative(Kind::Y, 1e12, 999999125829.9023, 9), 3e3, 1.2e4); // 1/s = 756
    within(derivative(Kind::K, 2.5, 3.0, 0), 0.9, 1.2);
    within(derivative(Kind::K, 2.5, 3.0, 1), 1.0, 8.0);
}

/// Cases that SPEC.md names. The numbers are mpmath's, printed by check/gen_ref.py
#[test]
fn documented_cases() {
    let (inf, d58) = (f64::INFINITY, U / 32.0);
    // the value within the stated error, that between two bounds
    let is = |v: Value, t: f64, lo: f64, hi: f64| assert!((v.value - t).abs() <= v.error && v.error > lo && v.error < hi && v.status == Status::Ok, "{v:?}, {t:e}, {lo:e} {hi:e}");
    // two terms of 1.2e-11 cancel in j_n'
    let t = 4.4972058663367501865e-15;
    is(spherical(Kind::J, 161553701425, 161553690694.63528, true), t, 1e4 * U * t, 1e5 * U * t);
    // k terms of one sign, the first the largest: one unit for each
    let t = 6.3618346685141756532e-99;
    is(derivative(Kind::I, 94.0, 0.14, 59), t, 55.0 * U * t, 65.0 * U * t);
    // no digit is right, the status is Ok, and `error` is far above the value
    is(derivative(Kind::J, 200.0, 190.0, 300), 3.9750154824652845497e-22, 1e-16, 1e-14);
    // next to a zero of a negative order: 2^-58 times the size of J and Y (0.57), of the two terms (0.39 each)
    is(derivative(Kind::J, -0.3, 1.9228540150659374, 0), -2.6874670848991232689e-17, 0.57 * d58, 2.0 * d58);
    is(derivative(Kind::I, -1.3, 1.0044881025815002, 0), 1.0216775039833685774e-16, 0.75 * d58, 1.5 * d58);
    // at x = 0: binom(60, 30)/2^60 and 1/3 are no doubles
    let t = 0.10257817300856951481;
    is(derivative(Kind::J, 0.0, 0.0, 60), t, 0.5 * U * t, 4.0 * U * t);
    is(spherical(Kind::J, 1, 0.0, true), 1.0 / 3.0, U / 6.0, U);
    is(spherical(Kind::I, 1, 0.0, true), 1.0 / 3.0, U / 6.0, U);
    // the error of a result that is rounded to 0
    let v = spherical(Kind::J, 1 << 20, 1.0, false);
    assert!(v.value == 0.0 && v.error > 0.0 && v.error < 1e-320 && v.status == Status::Underflow, "{v:?}");
    // J far below Y in a Hankel function
    for second in [false, true] {
        let h = hankel_derivative(second, 17.0, 0.7, 0);
        is(h.re, 4.9560090870406930794e-23, 0.0, 8.0 * U * 5e-23);
        is(h.im, if second { 3.7812803990882057294e20 } else { -3.7812803990882057294e20 }, 0.0, 8.0 * U * 3.8e20);
    }
    assert_eq!(hankel_derivative(true, 1.0, 2.0, 1001).im.status, Status::TooLarge);
    assert_eq!(hankel_derivative(true, f64::NAN, -2.0, 1).re.status, Status::Nan);
    // Y, K have no value at -infinity, J and I of integer order do; scipy:: has NaN at both ends, but for K
    for (k, v) in [(Kind::J, 0.0), (Kind::I, inf)] {
        assert_eq!((derivative(k, 2.0, -inf, 0).value, derivative(k, 2.0, -inf, 0).status), (v, Status::Ok));
    }
    for k in [Kind::Y, Kind::K] {
        assert_eq!(derivative(k, 2.0, -inf, 0).status, Status::Domain);
    }
    for f in [scipy::jvp, scipy::yvp, scipy::ivp] {
        assert!(f(1.0, inf, 1).unwrap().is_nan());
    }
    for f in [scipy::h1vp, scipy::h2vp] {
        let (a, b) = f(1.0, inf, 1).unwrap();
        assert!(a.is_nan() && b.is_nan());
    }
    assert!(scipy::jvp(1e-17, -0.7, 1).unwrap().is_nan() && scipy::ivp(1e-17, -0.7, 1).unwrap().is_nan());
    assert_eq!(scipy::spherical_in(1, 1e4, true), inf);
}

/// All four zeros interlace (DLMF 10.21.3), over lists, and the ends of the range answer
#[test]
fn interlacing_and_extremes() {
    for nu in [0.0, 1e-9, 0.3, 0.5, 4.0, 77.7, 5e4, MAX_ORDER] {
        let go = |f| zeros(f, nu, 40, &|| false).unwrap();
        let (j, y, dj, dy) = (go(Function::J), go(Function::Y), go(Function::DJ), go(Function::DY));
        let mut last = nu;
        for i in 0..40 {
            if nu > 0.0 {
                assert!(dj[i].lo >= last && dj[i].hi <= y[i].lo, "{nu} {i}");
            } else {
                assert!(dj[i].lo > j[i].hi);
            }
            assert!(last <= y[i].lo && y[i].hi < dy[i].lo && dy[i].hi < j[i].lo, "{nu} {i}");
            last = j[i].hi;
        }
    }
    let z = zero(Function::DJ, 5e-324, 1).unwrap();
    assert!((z.x / 3.1434555694052572e-162 - 1.0).abs() < 1e-15, "{z:?}"); // sqrt(2 nu), nu = 2^-1074
    // theta(j) = (m - 1/2) pi, theta = x - pi/4 + O(1/x) for nu = 0
    let z = zero(Function::J, 0.0, MAX_INDEX).unwrap();
    assert!((z.x - (MAX_INDEX as f64 - 0.25) * std::f64::consts::PI).abs() < 2e-3);
}

/// SciPy's names: the arguments go where they belong
#[test]
fn scipy_names() {
    use spf_bessel_deriv_zeros::scipy as s;
    let no = &|| false;
    let d = |k, v, z, n| derivative(k, v, z, n).value;
    assert_eq!(s::jvp(2.5, 3.0, 2), Ok(d(Kind::J, 2.5, 3.0, 2)));
    assert_eq!(s::yvp(2.5, 3.0, 2), Ok(d(Kind::Y, 2.5, 3.0, 2)));
    assert_eq!(s::ivp(2.5, 3.0, 2), Ok(d(Kind::I, 2.5, 3.0, 2)));
    assert_eq!(s::kvp(2.5, 3.0, 2), Ok(d(Kind::K, 2.5, 3.0, 2)));
    assert_eq!(s::jvp(2.5, 3.0, -1), Err(Error::Argument));
    assert!(s::jvp(1.0, f64::INFINITY, 1).unwrap().is_nan() && s::kvp(1.0, f64::INFINITY, 1) == Ok(0.0));
    let h = hankel_derivative(false, 0.3, -2.0, 1);
    assert_eq!(s::h1vp(0.3, -2.0, 1), Ok((h.re.value, h.im.value)));
    let h = hankel_derivative(true, 0.3, -2.0, 1);
    assert_eq!(s::h2vp(0.3, -2.0, 1), Ok((h.re.value, h.im.value)));
    assert!(s::h1vp(0.0, 0.0, 1).unwrap().0.is_nan());
    let sp = |k, d| spherical(k, 3, 1.5, d).value;
    assert_eq!((s::spherical_jn(3, 1.5, false), s::spherical_jn(3, 1.5, true)), (sp(Kind::J, false), sp(Kind::J, true)));
    assert_eq!((s::spherical_yn(3, 1.5, false), s::spherical_yn(3, 1.5, true)), (sp(Kind::Y, false), sp(Kind::Y, true)));
    assert_eq!((s::spherical_in(3, 1.5, false), s::spherical_in(3, 1.5, true)), (sp(Kind::I, false), sp(Kind::I, true)));
    assert_eq!((s::spherical_kn(3, 1.5, false), s::spherical_kn(3, 1.5, true)), (sp(Kind::K, false), sp(Kind::K, true)));
    assert!(s::spherical_jn(-1, 1.0, false).is_nan());
    let z = |f, m| zero(f, 2.0, m).unwrap().x;
    let [a, b, c, e] = s::jnyn_zeros(-2, 2, no).unwrap();
    assert_eq!(a, [z(Function::J, 1), z(Function::J, 2)]);
    assert_eq!(b, [z(Function::DJ, 1), z(Function::DJ, 2)]);
    assert_eq!(c, [z(Function::Y, 1), z(Function::Y, 2)]);
    assert_eq!(e, [z(Function::DY, 1), z(Function::DY, 2)]);
    assert_eq!((s::jn_zeros(2, 2, no), s::jnp_zeros(2, 2, no), s::yn_zeros(2, 2, no), s::ynp_zeros(2, 2, no)), (Ok(a), Ok(b), Ok(c), Ok(e)));
    assert_eq!(s::jn_zeros(0, 0, no), Err(Error::Argument));
    assert_eq!(s::jn_zeros(i64::MIN, 1, no), Err(Error::TooLarge));
    let v = |r: Vec<Value>| r.iter().map(|v| v.value).collect::<Vec<_>>();
    let r = riccati(false, 3, 1.5, no).unwrap();
    assert_eq!(s::riccati_jn(3, 1.5, no), Ok((v(r.0), v(r.1))));
    let r = riccati(true, 3, 1.5, no).unwrap();
    assert_eq!(s::riccati_yn(3, 1.5, no), Ok((v(r.0), v(r.1))));
    assert_eq!(s::riccati_yn(-1, 1.5, no), Err(Error::Argument));
}

/// No panic and no silent NaN on a grid of extreme arguments; stated errors are finite where values are
#[test]
fn extremes() {
    let xs = [0.0, -0.0, 5e-324, 1e-310, 2.3e-308, 1e-154, 1e-20, 0.7, 25.0, 713.0, 1e5, 1e18, 1e200, f64::MAX, f64::INFINITY, f64::NAN, -1e-310, -3.0, -1e300, f64::NEG_INFINITY];
    let nus = [0.0, 5e-324, 1e-17, 0.5, 1.0 - U, 1.0, 1.0 + 2.0 * U, 24.99, 1023.7, 1e6 + 0.3, 1e9, MAX_ORDER, f64::MAX, f64::INFINITY, f64::NAN];
    let check = |v: Value, a: &dyn std::fmt::Debug| {
        assert!(!v.value.is_finite() || v.error.is_finite() && v.error >= 0.0, "{a:?} {v:?}");
        assert!(v.value.is_nan() == matches!(v.status, Status::Nan | Status::Domain | Status::TooLarge | Status::NoPrecision), "{a:?} {v:?}");
        assert!(v.status != Status::NoPrecision, "{a:?} {v:?}");
    };
    for &x in &xs {
        for &nu in &nus {
            for nu in [nu, -nu] {
                for k in [0, 1, 5, 20] {
                    for f in [Kind::J, Kind::Y, Kind::I, Kind::K] {
                        let v = derivative(f, nu, x, k);
                        check(v, &(f, nu, x, k));
                        // an infinity near 0 has the sign of the pole at 0
                        if v.status == Status::Overflow && x > 0.0 && x < 1e-10 {
                            assert_eq!(v.value, derivative(f, nu, 0.0, k).value, "{f:?} {nu} {x} {k}");
                        }
                    }
                }
                for second in [false, true] {
                    let h = hankel_derivative(second, nu, x, 1);
                    check(h.re, &(nu, x, second));
                    check(h.im, &(nu, x, second));
                }
            }
        }
        for v in [riccati(true, 60, x, &|| false).unwrap(), riccati(false, 60, x, &|| false).unwrap()] {
            v.0.iter().chain(&v.1).for_each(|&v| check(v, &(x, "riccati")));
        }
        for n in [0, 1, 2, 3, 40, 1000, 1 << 32, MAX_DEGREE, u64::MAX] {
            for f in [Kind::J, Kind::Y, Kind::I, Kind::K] {
                check(spherical(f, n, x, false), &(f, n, x));
                check(spherical(f, n, x, true), &(f, n, x, "'"));
            }
        }
    }
}

/// Large orders: DLMF 10.5.2 as J Y' - J' Y = 2/(pi x), and the limits at x = nu, DLMF 10.19.8
#[test]
fn large_orders() {
    for nu in [1048575.7, 8589934591.7, 549755813887.75] {
        for x in [nu * (1.0 - 1e-7), nu, nu * 1.0000001, nu * 1.01, nu * 30.0] {
            let d = |f, k| derivative(f, nu, x, k);
            let (j, y, j1, y1) = (d(Kind::J, 0), d(Kind::Y, 0), d(Kind::J, 1), d(Kind::Y, 1));
            let w = (j.value * y1.value - j1.value * y.value) * std::f64::consts::FRAC_PI_2 * x;
            let e = (j.value * y1.error).abs() + (y.value * j1.error).abs() + (j1.value * y.error).abs() + (y1.value * j.error).abs();
            assert!((w - 1.0).abs() <= e * 1.6 * x + 4.0 * U && e * x < 1e-9, "{nu} {x} {w} {e}");
            // Bessel's equation for C''
            let r = (nu - x) / x * ((nu + x) / x) * j.value - j1.value / x;
            let j2 = d(Kind::J, 2);
            assert!((j2.value - r).abs() <= 2.0 * j2.error + 1e-15 * r.abs(), "{nu} {x} {j2:?} {r}");
        }
    }
    // 2^(1/3)/(3^(2/3) Gamma(2/3)), 2^(2/3)/(3^(1/3) Gamma(1/3)); the next term for J' is -0.21775 nu^(-2/3) relative to it (mpmath at nu = 100 and 1000)
    // K' where nu + 1 is no double, by DLMF 10.29.2 from orders that are; 0.6627.. nu: there K is of moderate size
    for nu in [1048575.7f64, 8589934591.7] {
        let nu = f64::from_bits(nu.to_bits() | 1);
        assert!((nu + 1.0) - 1.0 != nu && (nu - 1.0) + 1.0 == nu);
        let x: f64 = nu * 0.662743419349181;
        let d = |v, k| derivative(Kind::K, v, x, k).value;
        let t = -(d(nu - 1.0, 0) + nu / x * d(nu, 0));
        assert!((d(nu, 1) / t - 1.0).abs() < 10.0 * U, "{nu} {} {t}", d(nu, 1));
    }
    // K_-nu = K_nu (DLMF 10.27.3), also where the shifted order is no double
    for nu in [1048575.7f64, 8589934591.7] {
        let nu = f64::from_bits(nu.to_bits() | 1);
        let d = |v| derivative(Kind::K, v, nu * 0.662743419349181, 1).value;
        assert!((d(-nu) / d(nu) - 1.0).abs() < 10.0 * U, "{nu} {} {}", d(-nu), d(nu));
    }
    // K' where the doubles are 2^-14 apart: the Taylor series in the order leaves more, and `error` says so
    let nu = f64::from_bits(549755813887.7f64.to_bits() | 1);
    assert!((nu + 1.0) - 1.0 != nu && (nu - 1.0) + 1.0 == nu);
    let x = nu * 0.662743419349181;
    let (a, b, v) = (derivative(Kind::K, nu - 1.0, x, 0).value, derivative(Kind::K, nu, x, 0).value, derivative(Kind::K, nu, x, 1));
    let t = -(a + nu / x * b);
    assert!((v.value - t).abs() <= v.error + 4.0 * U * t.abs() && v.error < 1e-12 * t.abs(), "{v:?} {t}");
    let c = f64::cbrt(1e9);
    assert!((derivative(Kind::J, 1e9, 1e9, 0).value * c / 0.447307318396472 - 1.0).abs() < 1e-11);
    assert!((derivative(Kind::J, 1e9, 1e9, 1).value * c * c / (0.410850193850484 * (1.0 - 0.21775e-6)) - 1.0).abs() < 1e-10);
}
