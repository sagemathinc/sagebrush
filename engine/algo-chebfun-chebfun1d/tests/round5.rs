//! Findings of the fourth round of reviews: roots of even order that `roots` lost. All fail on the version that was reviewed.
//! The expected roots are exact, by construction.
use sagebrush_chebfun1d::*;

const GO: Cancel = &|| false;

/// The number of random cases: a tenth in `cargo test`, all of them if CHEBFUN1D_FULL is set (the numbers in RESULTS.md).
fn cases(n: usize) -> usize {
    if std::env::var_os("CHEBFUN1D_FULL").is_some() { n } else { n / 10 }
}

fn real(f: impl Fn(f64) -> f64, a: f64, b: f64, o: &Options) -> Cheb<f64> {
    build(&mut |x: &[f64], y: &mut [f64]| x.iter().zip(y).for_each(|(&x, y)| *y = f(x)), a, b, o, GO).unwrap().resolved().unwrap()
}
fn series(c: Vec<f64>) -> Cheb<f64> {
    Cheb::from_coeffs(-1.0, 1.0, c).unwrap()
}
struct Rng(u64);
impl Rng {
    fn next(&mut self, a: f64, b: f64) -> f64 {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        a + (b - a) * ((self.0 >> 11) as f64 / (1u64 << 53) as f64)
    }
}

/// The two series of the review: exact coefficients, p(1/8) = p'(1/8) = 0, no other root in [-1, 1].
#[test]
fn an_exact_double_root() {
    let short = vec![29.4375, -15.15625, 26.640625, 1.28125, -1.484375, 0.375, 0.25];
    let long = vec![
        20.5, -7.2578125, 20.05078125, 1.162109375, 0.1181640625, 0.189453125, -0.037353515625, -0.0125732421875,
        0.00555419921875, 0.0062255859375, 0.0073394775390625, -0.0001220703125, 0.000244140625,
    ];
    for c in [short, long] {
        let r = series(c).roots(GO).unwrap();
        assert!(r.len() == 1 && (r[0].x - 0.125).abs() < 1e-14 && r[0].lo <= r[0].x && r[0].x <= r[0].hi, "{r:?}");
        assert_eq!((r[0].count, r[0].certified, r[0].flat), (2, false, false));
    }
}

/// (t-z)^2 q(t), z = k/64 and the coefficients of q dyadic: the double root is exact up to the rounding of the product.
#[test]
fn stored_double_roots() {
    let mut g = Rng(51);
    for (s, degree) in [(3, 14), (4, 11), (1, 40), (0, 80), (0, 200)] {
        for _ in 0..cases(150) {
            let z = g.next(-52.0, 52.0).round() / 64.0;
            let q = (0..degree - 1).map(|k| (g.next(-1.0, 1.0) * 65536.0).round() / 65536.0 * 2f64.powi(-s * k)).collect();
            let r = series(vec![z * z + 0.5, -2.0 * z, 0.5]).mul(&series(q), GO).unwrap().roots(GO).unwrap();
            assert!(r.iter().any(|r| r.count >= 2 && (r.x - z).abs() < 1e-5), "{s} {degree} {z} {r:?}");
        }
    }
}

#[test]
fn double_zeros_of_functions() {
    let mut g = Rng(52);
    for (a, b) in [(-1.0, 1.0), (0.0, 1.0), (2.0, 5.0)] {
        for i in 0..cases(250) {
            let w = b - a;
            let (z, k) = (a + w * g.next(0.1, 0.9), g.next(-1.0, 1.0));
            let f = |x: f64| match i % 5 {
                0 => (x - z).powi(2) * (k * x).exp(),
                1 => (x - z).powi(2) * (2.0 + (9.0 * x).sin()),
                2 => 1.0 - (2.0 * (x - z)).cos(),
                3 => (x - z).powi(4) * (k * x).exp(),
                _ => (x - z).powi(8) * (k * x).exp(),
            };
            // without a breakpoint, with one beside the zero, and with one at it
            for o in [vec![], vec![z + 1e-6 * w], vec![z]] {
                let r = real(f, a, b, &Options { breakpoints: o, ..Options::default() }).roots(GO).unwrap();
                let far = if i % 5 < 3 { 1e-6 } else { 0.05 };
                assert!(!r.is_empty() && r.iter().all(|r| (r.x - z).abs() < far * w), "{i} [{a},{b}] {z} {k} {r:?}");
                assert!(i % 5 > 2 || r.len() == 1 && r[0].count == 2, "{i} [{a},{b}] {z} {k} {r:?}");
            }
        }
    }
}

/// Far from 0 the square of a stored p with a simple root still has a double one; also for a complex function near 0.
#[test]
fn squares_and_complex_functions() {
    let mut g = Rng(53);
    for _ in 0..cases(200) {
        let (z, k) = (g.next(100.1, 100.9), g.next(-1.0, 1.0));
        let p = real(|x| (x - z) * (k * (x - 100.0)).exp(), 100.0, 101.0, &Options::default());
        let r = p.mul(&p, GO).unwrap().roots(GO).unwrap();
        assert!(r.len() == 1 && r[0].count == 2 && (r[0].x - z).abs() < 1e-10, "{z} {k} {r:?}");
        let (z, k) = (g.next(-0.8, 0.8), g.next(-5.0, 5.0));
        let mut f = |x: &[f64], y: &mut [C64]| {
            x.iter().zip(y).for_each(|(&x, y)| *y = C64::new((x - z).powi(2) * (k * x).cos(), (x - z).powi(2) * (k * x).sin()))
        };
        let r = build(&mut f, -1.0, 1.0, &Options::default(), GO).unwrap().resolved().unwrap().roots(GO).unwrap();
        assert!(r.len() == 1 && r[0].count == 2 && (r[0].x - z).abs() < 1e-6, "{z} {k} {r:?}");
    }
}

/// p(t) = (t-z)^2 -+ h times a positive factor: two roots, or none.
#[test]
fn a_pair_or_nothing() {
    let mut g = Rng(54);
    for i in 0..cases(400) {
        let (z, e) = (g.next(-0.8, 0.8), 10f64.powf(g.next(-6.5, -2.0)));
        let q = series(vec![2.0, g.next(-1.0, 1.0), 0.0, 0.0, g.next(-0.1, 0.1), g.next(-1e-4, 1e-4), 1e-6]);
        let h = if i % 2 == 0 { -e * e } else { e * e };
        let r = series(vec![z * z + h + 0.5, -2.0 * z, 0.5]).mul(&q, GO).unwrap().roots(GO).unwrap();
        if h > 0.0 {
            assert!(r.is_empty(), "{z} {e} {r:?}");
        } else {
            assert!(r.len() == 2 && r.iter().all(|r| r.count == 1 && r.certified), "{z} {e} {r:?}");
            assert!((r[0].x - z + e).abs() < 0.01 * e && (r[1].x - z - e).abs() < 0.01 * e, "{z} {e} {r:?}");
        }
    }
}

/// A piece that ends at a simple root, with the next root 3e-5 outside it. The first repair counted that one here too.
#[test]
fn a_neighbour_outside_the_piece() {
    let f = |x: f64| (20.0 * (x + 1.0)).sin() - (1.0 - 1e-7);
    let whole = real(f, -1.0, 1.0, &Options::default()).roots(GO).unwrap();
    assert!(whole.len() == 14 && whole.iter().all(|r| r.count == 1), "{whole:?}");
    for i in 0..14 {
        let r = real(f, -1.0, 1.0, &Options { breakpoints: vec![whole[i].x], ..Options::default() }).roots(GO).unwrap();
        assert!(r.len() == 14 && r.iter().all(|r| r.count == 1), "{i} {r:?}");
    }
}

/// 1 + T_n has only double roots, cos((2k-1) pi/n); zeros of order 4 are counted 4 times.
#[test]
fn counts_of_even_order() {
    for n in [4usize, 40, 300] {
        let r = series([vec![1.0], vec![0.0; n - 1], vec![1.0]].concat()).roots(GO).unwrap();
        assert!(r.len() == n / 2 && r.iter().all(|r| r.count == 2 && !r.certified), "{n} {r:?}");
        for (r, k) in r.iter().rev().zip(0..) {
            assert!((r.x - (std::f64::consts::PI * (2 * k + 1) as f64 / n as f64).cos()).abs() < 1e-6 / n as f64, "{n} {k} {r:?}");
        }
    }
    let mut g = Rng(55);
    for _ in 0..100 {
        let z = g.next(-0.8, 0.8);
        let r = real(|x| (x - z).powi(4) * x.exp(), -1.0, 1.0, &Options::default()).roots(GO).unwrap();
        assert!(r.len() == 1 && r[0].count == 4 && (r[0].x - z).abs() < 1e-3, "{z} {r:?}");
    }
}

/// Two roots so close that Newton's method reaches neither, with p clearly of the other sign between them: found by the sign
/// at the turning point. The roots of the stored coefficients are from mpmath (`polyroots`, 40 digits).
#[test]
fn a_very_close_pair() {
    let first = vec![-0.48262775364731386, -0.4506483710940124, -0.45488920879403927, -0.031227272109894365, -0.009065685573925288, 0.002644364452956428];
    let second = vec![
        1.2526757314125496, -1.765524192765774, 0.5373618912240019, 0.021360166490695595, -0.03190065759004447,
        0.012235810043429189, -0.0038064777180030224, 0.0004200357634615041, -1.9109049160431728e-8,
    ];
    for (c, z) in [(first, [-0.21838070333355599, -0.21838060705075328]), (second, [0.82832954016365515, 0.82832974336644320])] {
        let r = series(c).roots(GO).unwrap();
        assert!(r.len() == 2 && r.iter().zip(z).all(|(r, z)| r.lo < z && z < r.hi && (r.x - z).abs() < 2e-8), "{r:?}");
        assert!(r.iter().all(|r| r.count == 1 && r.certified && !r.flat), "{r:?}");
    }
}
