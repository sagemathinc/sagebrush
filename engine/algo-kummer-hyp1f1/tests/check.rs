//! The pack's values against check/ (integers only, no code shared), and broken values, which it must refuse.
use hyp1f1_check::*;
use spf_hyp1f1::*;

/// Steele, Lea and Flood 2014, figure 16: nextSeed with GOLDEN_GAMMA, then mix64variant13
struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
        z ^ (z >> 31)
    }
    /// uniform in [lo, hi), a multiple of 2^-32
    fn u(&mut self, lo: f64, hi: f64) -> f64 {
        ((lo + (hi - lo) * (self.next() >> 11) as f64 / 9007199254740992.0) * 4294967296.0).floor() / 4294967296.0
    }
}
/// v moved by n units in the last place
fn off(v: f64, n: i64) -> f64 {
    f64::from_bits((v.to_bits() as i64 + n) as u64)
}

#[test]
fn m_by_its_series() {
    let mut r = Rng(1);
    let mut n = 0;
    for i in 0..400 {
        let s = if i % 2 == 0 { 10.0 } else { 80.0 };
        let (a, b, x) = (r.u(-s, s), r.u(-s, s), r.u(-s, s));
        let e = hyp1f1(a, b, x);
        assert_eq!(e.status, Status::Ok, "{a} {b} {x}");
        check_m(a, b, (x, 0.0), (e.value, 0.0), 1).unwrap_or_else(|m| panic!("M({a}, {b}, {x}): {m}"));
        n += 1;
        if i % 8 > 1 {
            continue; // (broken values at a quarter of the points: each costs a whole check)
        }
        assert!(check_m(a, b, (x, 0.0), (off(e.value, 300), 0.0), 100).is_err());
        assert!(check_m(a, b, (x, 0.0), (-e.value, 0.0), 100).is_err());
    }
    assert_eq!(n, 400);
}

#[test]
fn m_complex_by_its_series() {
    let mut r = Rng(2);
    for i in 0..200 {
        let s = if i % 2 == 0 { 8.0 } else { 60.0 };
        let (a, b, x, y) = (r.u(-s, s), r.u(-s, s), r.u(-s, s), r.u(-s, s));
        let e = hyp1f1_c(a, b, x, y);
        assert_eq!(e.status, Status::Ok);
        check_m(a, b, (x, y), (e.re, e.im), 2).unwrap_or_else(|m| panic!("M({a}, {b}, {x} + {y}i): {m}"));
        if i % 8 > 1 {
            continue;
        }
        let k = if e.re.abs() > e.im.abs() { (off(e.re, 400), e.im) } else { (e.re, off(e.im, 400)) };
        assert!(check_m(a, b, (x, y), k, 100).is_err());
        assert!(check_m(a, b, (x, y), (e.re, -e.im), 100).is_err());
    }
}

#[test]
fn f01_by_its_series() {
    let mut r = Rng(3);
    for i in 0..300 {
        let (b, x, y) = (r.u(-30.0, 30.0), r.u(-390.0, 390.0), r.u(-390.0, 390.0));
        let e = hyp0f1(b, x);
        check_0f1(b, (x, 0.0), (e.value, 0.0), 1).unwrap_or_else(|m| panic!("0F1({b}, {x}): {m}"));
        if i % 4 == 0 {
            assert!(check_0f1(b, (x, 0.0), (off(e.value, -300), 0.0), 100).is_err());
        }
        let e = hyp0f1_c(b, x, y);
        check_0f1(b, (x, y), (e.re, e.im), 2).unwrap_or_else(|m| panic!("0F1({b}, {x} + {y}i): {m}"));
    }
}

#[test]
fn u_by_wronskian_and_recurrence() {
    let mut r = Rng(4);
    let mut n = 0;
    for i in 0..300 {
        let s = if i % 2 == 0 { 8.0 } else { 40.0 };
        let (a, b, x) = (r.u(if i % 3 == 0 { -s } else { 0.0 }, s), r.u(if i % 5 == 0 { -s } else { 0.1 }, s), r.u(0.01, 2.0 * s));
        // (integer b too: the logarithmic case)
        let b = if i % 4 == 0 { b.floor().max(1.0) } else { b };
        let u = [hyperu(a, b, x), hyperu(a + 1.0, b + 1.0, x), hyperu(a + 2.0, b + 2.0, x)];
        if u.iter().any(|e| e.status != Status::Ok) {
            continue;
        }
        let v = [u[0].value, u[1].value, u[2].value];
        check_u(a, b, x, v, 8).unwrap_or_else(|m| panic!("U({a}, {b}, {x}): {m}"));
        n += 1;
        if i % 8 > 1 && i % 5 > 0 {
            continue;
        }
        // all three wrong by the same factor: only the Wronskian sees it; one of them wrong: one of the two does
        assert!(check_u(a, b, x, v.map(|v| v * (1.0 + 1e-13)), 100).is_err());
        if a > 0.0 && b > 0.0 && x > b {
            assert!(check_u(a, b, x, [off(v[0], 800), v[1], v[2]], 100).is_err());
            assert!(check_u(a, b, x, [off(v[0], -800), v[1], v[2]], 100).is_err());
        }
    }
    assert!(n > 280, "{n}");
}

#[test]
fn the_check_refuses_what_it_should() {
    assert!(check_m(1.0, 2.0, (1.0, 0.0), (f64::NAN, 0.0), 100).is_err());
    assert!(check_m(1.0, 2.0, (1.0, 0.0), (f64::INFINITY, 0.0), 100).is_err());
    assert!(check_m(1.0, -2.0, (1.0, 0.0), (1.0, 0.0), 100).is_err());
    assert!(check_0f1(1.0, (1.0, 0.0), (0.0, 0.0), 100).is_err());
    assert!(check_u(1.0, 1.0, 1.0, [0.0; 3], 100).is_err());
}
