//! Polar factors through the check's certificate, exact cases, the SVD against Newton, and the edges.
mod common;
use common::*;
use la_subspace::more::scipy_polar;
use la_subspace::{conj_transpose, polar, How, Mat, Polar, Scalar, PolarSide, SvdError, C64};
use subspace_check::{verify_polar, verify_polar_left, PolarReport};

const HOWS: [How; 2] = [How::Svd, How::Newton];

fn good<T: Scalar>(name: &str, a: &Mat<T>, side: PolarSide, how: How) -> (Polar<T>, PolarReport) {
    let (m, n) = (a.rows(), a.cols());
    let r = polar(a, side, how, &never).unwrap();
    let np = if side == PolarSide::Right { n } else { m };
    assert_eq!((r.u.rows(), r.u.cols(), r.p.rows(), r.p.cols()), (m, n, np, np), "{name}");
    let t = tol(m, n);
    let f = if side == PolarSide::Right { verify_polar } else { verify_polar_left };
    let c = f(m, n, &z(a), &z(&r.u), &z(&r.p), t).unwrap_or_else(|e| panic!("{name} {m} x {n} {side:?} {how:?}: {e}"));
    (r, c)
}
/// Both sides and methods; U is the same on both sides, bit for bit.
fn all<T: Scalar>(name: &str, a: &Mat<T>) -> [Polar<T>; 2] {
    HOWS.map(|h| {
        let (r, l) = (good(name, a, PolarSide::Right, h).0, good(name, a, PolarSide::Left, h).0);
        assert!(r.u == l.u && r.rcond == l.rcond && r.fallback == l.fallback && r.steps == l.steps, "{name}");
        assert!((r.steps == 0) == (h == How::Svd || r.fallback || a.data().iter().all(|x| *x == T::default())), "{name}");
        r
    })
}

/// (`more`: the sizes beside the small ones; two and three blocks of `inverse.rs` begin at 49 and 97)
fn sizes<T: Scalar>(seed: u64, more: &[(usize, usize)]) {
    let mut r = Rng(seed);
    let mut dims: Vec<(usize, usize)> = (1..8).flat_map(|m| (1..8).map(move |n| (m, n))).collect();
    dims.extend(more);
    for (m, n) in dims {
        let a = random::<T>(&mut r, m, n);
        let [s, w] = all("random", &a);
        assert!(!w.fallback && w.rcond <= s.rcond * 1.0001 && w.rcond * 2.0 * m.min(n) as f64 >= s.rcond * 0.9999, "{} {}", s.rcond, w.rcond);
        // (random: condition numbers up to about 1e4)
        assert!(close(&s.u, &w.u) < 1e-10 && close(&s.p, &w.p) < 1e-11, "{m} {n}");
        // low rank: Newton must hand over
        let k = m.min(n);
        if k > 1 {
            let b = mul(&random::<T>(&mut r, m, k / 2), &random::<T>(&mut r, k / 2, n));
            for x in all("low rank", &b) {
                assert!(x.rcond < tol(m, n), "{}", x.rcond);
            }
        }
    }
}
#[test]
fn random_matrices() {
    sizes::<f64>(1, &[(17, 17), (48, 48), (49, 49), (50, 31)]);
    sizes::<C64>(2, &[(17, 17), (31, 50)]);
}
#[test]
fn three_blocks() {
    let a = random::<f64>(&mut Rng(12), 97, 97);
    for how in HOWS {
        good("three blocks", &a, PolarSide::Right, how);
    }
}
/// The sweep of the reviewed rounds: half a minute.
#[test]
#[ignore = "long: cargo test -- --ignored"]
fn random_matrices_all_sizes() {
    let more = [(17, 17), (47, 47), (48, 48), (49, 49), (50, 31), (31, 50), (95, 96), (96, 96), (97, 97), (110, 60), (20, 101)];
    sizes::<f64>(1, &more);
    sizes::<C64>(2, &more);
}

/// Singular values spread evenly, one small, one large, over condition numbers to 1e17, square and not.
#[test]
fn every_condition_number() {
    conditions(&[(5, 5), (30, 30), (12, 26)], 1);
}
/// The sweep of the reviewed rounds: half a minute.
#[test]
#[ignore = "long: cargo test -- --ignored"]
fn every_condition_number_all_sizes() {
    conditions(&[(5, 5), (30, 30), (60, 60), (40, 20), (12, 33)], 1);
}
fn conditions(dims: &[(usize, usize)], step: usize) {
    let mut r = Rng(3);
    let mut worst = [PolarReport::default(); 2];
    let mut newton = 0.0f64;
    for k in (0..=17).step_by(step) {
        let c = 10f64.powi(k);
        for &(m, n) in dims {
            let l = m.min(n);
            for kind in 0..3 {
                let s: Vec<f64> = (0..l).map(|i| match kind { 0 => c.powf(-(i as f64) / (l - 1) as f64), 1 => if i + 1 == l { 1.0 / c } else { 1.0 }, _ => if i == 0 { 1.0 } else { 1.0 / c } }).collect();
                let a = with_values::<C64>(&mut r, m, n, &s);
                let b = with_values::<f64>(&mut r, m, n, &s);
                for (h, w) in HOWS.into_iter().zip(&mut worst) {
                    for side in [PolarSide::Right, PolarSide::Left] {
                        let (x, p) = good("complex", &a, side, h);
                        let (y, q) = good("real", &b, side, h);
                        for (p, back) in [(p, x.fallback), (q, y.fallback)] {
                            if h == How::Newton && !back {
                                newton = newton.max(c);
                            }
                            let t = tol(m, n);
                            *w = PolarReport { residual: w.residual.max(p.residual / t), orth: w.orth.max(p.orth / t), back: w.back.max(p.back / t) };
                        }
                    }
                }
            }
        }
    }
    println!("svd {:.3?}\nnewton {:.3?}, itself up to {newton:e}", worst[0], worst[1]);
    assert!(newton >= 1e9);
}
#[test]
fn scales() {
    let mut r = Rng(4);
    let a = random::<C64>(&mut r, 9, 9);
    let b = random::<f64>(&mut r, 11, 4);
    for h in HOWS {
        for e in [-1000, -700, -500, 0, 300, 500, 1000, 1018] {
            let f = 2f64.powi(e);
            let (u, p) = { let x = polar(&a, PolarSide::Right, h, &never).unwrap(); (x.u, x.p) };
            let x = good("scaled", &map(&a, |_, _, x| x.scale(f)), PolarSide::Right, h).0;
            assert!(x.u == u && x.p == map(&p, |_, _, x| x.scale(f)), "{e}");
            for side in [PolarSide::Right, PolarSide::Left] {
                good("scaled", &map(&b, |_, _, x| x * f), side, h);
            }
        }
        // rows or columns of very different size
        for _ in 0..60 {
            let f: Vec<f64> = (0..9).map(|_| 10f64.powf(300.0 * r.f() - 150.0)).collect();
            good("graded", &map(&a, |_, j, x| x.scale(f[j])), PolarSide::Right, h);
            good("graded", &map(&a, |i, _, x| x.scale(f[i])), PolarSide::Left, h);
            good("wild", &build(6, 7, |_, _| C64::new(r.gauss() * 10f64.powf(600.0 * r.f() - 300.0), r.gauss() * 10f64.powf(600.0 * r.f() - 300.0))), PolarSide::Right, h);
        }
        // subnormal: P is rounded to multiples of 2^-1074, so relative to A it is right to about 1e-310 / 5e-324 only
        let t = real(2, 2, &[3e-310, 1e-310, 1e-310, -3e-310]);
        let x = polar(&t, PolarSide::Right, h, &never).unwrap();
        let q = 10f64.sqrt();
        assert!(close(&x.u, &real(2, 2, &[3.0 / q, 1.0 / q, 1.0 / q, -3.0 / q])) < 1e-12);
        assert!((x.p.get(0, 0).unwrap() / (q * 1e-310) - 1.0).abs() < 1e-12 && x.p.get(0, 1) == Some(0.0));
        // P over the largest double is infinite, U right (SciPy gives NaN)
        let m = 1.5e308;
        let x = polar(&real(2, 2, &[m, m, m, -m]), PolarSide::Right, h, &never).unwrap();
        let q = 0.5f64.sqrt();
        assert!(close(&x.u, &real(2, 2, &[q, q, q, -q])) < 1e-15 && (h == How::Newton || (x.rcond - 1.0).abs() < 1e-14));
        assert!(x.p.get(0, 0) == Some(f64::INFINITY) && x.p.get(0, 1).unwrap().abs() < 1e-15 * m);
        let x = polar(&build(3, 3, |_, _| 1.7e308), PolarSide::Left, h, &never).unwrap();
        assert!(x.p.data().iter().all(|v| (v / 1.7e308 - 1.0).abs() < 1e-14 || *v == f64::INFINITY) && x.rcond < 1e-14);
    }
}
#[test]
fn exact_cases() {
    let mut r = Rng(5);
    for h in HOWS {
        let a = real(2, 2, &[0.0, -2.0, 3.0, 0.0]);
        let (u, p) = (real(2, 2, &[0.0, -1.0, 1.0, 0.0]), real(2, 2, &[3.0, 0.0, 0.0, 2.0]));
        let (x, y) = (good("page", &a, PolarSide::Right, h).0, good("page", &a, PolarSide::Left, h).0);
        assert!(close(&x.u, &u) < 1e-15 && close(&x.p, &p) < 2e-15 && close(&y.p, &real(2, 2, &[2.0, 0.0, 0.0, 3.0])) < 2e-15);
        // a number z: z / |z| and |z|, at both ends of the range
        for (a, b) in [(3.0, -4.0), (1e-300, 1e-300), (1.2e308, 1.2e308), (0.0, -2.0), (5e-324, 0.0)] {
            let x = polar(&Mat::new(1, 1, vec![C64::new(a, b)]).unwrap(), PolarSide::Left, h, &never).unwrap();
            let l = f64::hypot(a / 8.0, b / 8.0);
            let (u, p) = (x.u.data()[0], x.p.data()[0]);
            assert!((u.re - a / 8.0 / l).abs() < 1e-15 || l == 0.0, "{a} {b} {u:?}");
            assert!(p.im == 0.0 && (p.re / 8.0 - l).abs() <= 1e-15 * l + 5e-324, "{a} {b} {p:?}");
        }
        // a positive definite A: U = I. An orthogonal one: P = I
        let q = ortho::<C64>(&mut r, 12, 12);
        let id = |n: usize| build(n, n, |i, j| C64::new(if i == j { 1.0 } else { 0.0 }, 0.0));
        let b = random::<C64>(&mut r, 20, 12);
        let g = mul(&conj_transpose(&b).unwrap(), &b);
        assert!(close(&good("definite", &g, PolarSide::Right, h).0.u, &id(12)) < 1e-13);
        let x = good("unitary", &q, PolarSide::Left, h).0;
        assert!(close(&x.p, &id(12)) < 1e-14 && close(&x.u, &q) < 1e-14);
        let hilbert = build(12, 12, |i, j| 1.0 / (i + j + 1) as f64);
        good("Hilbert", &hilbert, PolarSide::Right, h);
    }
    // the U from the documentation of scipy.linalg.polar
    let (u, p) = scipy_polar(&real(2, 2, &[1.0, -1.0, 2.0, 4.0]), PolarSide::Right, &never).unwrap();
    assert!(close(&u, &real(2, 2, &[0.85749293, -0.51449576, 0.51449576, 0.85749293])) < 1e-8);
    assert!(close(&p, &real(2, 2, &[1.88648444, 1.2004901, 1.2004901, 3.94446746])) < 1e-8);
    let (u, p) = scipy_polar(&real(2, 3, &[0.5, 1.0, 2.0, 1.5, 3.0, 4.0]), PolarSide::Right, &never).unwrap();
    assert!(close(&u, &real(2, 3, &[-0.21196618, -0.42393237, 0.88054056, 0.39378971, 0.78757942, 0.4739708])) < 1e-8);
    assert!(close(&p, &real(3, 3, &[0.48470147, 0.96940295, 1.15122648, 0.96940295, 1.9388059, 2.30245295, 1.15122648, 2.30245295, 3.65696431])) < 1e-8);
}
/// Of all matrices with orthonormal columns U is the nearest to A in the Frobenius norm (Higham 1986, section 2).
#[test]
fn nearest() {
    let mut r = Rng(6);
    for (m, n) in [(6, 6), (9, 4)] {
        let a = random::<C64>(&mut r, m, n);
        let d = |q: &Mat<C64>| a.data().iter().zip(q.data()).map(|(x, y)| (x.re - y.re).powi(2) + (x.im - y.im).powi(2)).sum::<f64>().sqrt();
        let u = good("nearest", &a, PolarSide::Right, How::Svd).0.u;
        assert!((0..1000).all(|_| d(&u) <= d(&ortho(&mut r, m, n))));
        // and near U itself
        for _ in 0..200 {
            let v = map(&u, |_, _, x| x + C64::new(1e-3 * r.f(), 1e-3 * r.f()));
            assert!(d(&u) <= d(&polar(&v, PolarSide::Right, How::Newton, &never).unwrap().u) + 1e-14);
        }
    }
}
#[test]
fn singular() {
    for h in HOWS {
        // [[1, 1], [1, 1]]: P is A, U has only its part on (1, 1) fixed
        let a = real(2, 2, &[1.0; 4]);
        let x = good("ones", &a, PolarSide::Right, h).0;
        assert!(close(&x.p, &a) < 1e-15 && x.rcond < 1e-15 && x.fallback == (h == How::Newton));
        assert!((x.u.get(0, 0).unwrap() + x.u.get(0, 1).unwrap() - 1.0).abs() < 1e-15);
        for (m, n) in [(1, 1), (3, 3), (4, 2), (2, 5)] {
            let o = build::<C64>(m, n, |_, _| C64::default());
            for s in [PolarSide::Right, PolarSide::Left] {
                let x = good("zero", &o, s, h).0;
                assert!(x.rcond == 0.0 && !x.fallback);
                assert!(x.u == build(m, n, |i, j| C64::new(if i == j { 1.0 } else { 0.0 }, 0.0)));
            }
        }
        for (m, n) in [(0, 3), (3, 0), (0, 0)] {
            for (s, k) in [(PolarSide::Right, n), (PolarSide::Left, m)] {
                let x = polar(&Mat::<f64>::new(m, n, vec![]).unwrap(), s, h, &never).unwrap();
                assert!((x.u.rows(), x.u.cols(), x.p.rows(), x.p.cols()) == (m, n, k, k) && x.rcond == 1.0 && x.p.data().iter().all(|v| *v == 0.0));
            }
        }
        for v in [f64::NAN, f64::INFINITY] {
            assert_eq!(polar(&real(2, 2, &[1.0, v, 0.0, 1.0]), PolarSide::Left, h, &never), Err(SvdError::NotFinite));
            assert_eq!(polar(&Mat::new(1, 1, vec![C64::new(0.0, v)]).unwrap(), PolarSide::Left, h, &never), Err(SvdError::NotFinite));
        }
        assert!(polar(&build(1, 5000, |_, _| 1.0), PolarSide::Left, h, &never).is_ok());
    }
}
/// Thousands of small ordinary matrices, singular ones among them: every answer certified.
#[test]
fn small_integers() {
    let mut r = Rng(7);
    let mut back = 0;
    for i in 0..6000 {
        let (m, n) = (r.int(1, 6) as usize, r.int(1, 6) as usize);
        let a = build(m, n, |_, _| C64::new(r.int(-2, 2) as f64, if i % 2 == 0 { 0.0 } else { r.int(-1, 1) as f64 }));
        let side = if i % 3 == 0 { PolarSide::Left } else { PolarSide::Right };
        let (s, w) = (good("integers", &a, side, How::Svd).0, good("integers", &a, side, How::Newton).0);
        assert!(close(&s.p, &w.p) < 1e-13);
        if s.rcond > 1e-10 {
            assert!(close(&s.u, &w.u) < 1e-12 && !w.fallback && w.rcond > 1e-12);
        } else {
            assert!(s.rcond < 1e-15 && w.fallback == (w.p.data().iter().any(|x| *x != C64::default())));
            back += 1;
        }
    }
    assert!(back > 90, "{back}");
}
/// `rcond` is the least singular value over the largest; Newton gives a lower bound, and hands over near singular matrices,
/// long ones (whose rounding errors are larger) sooner.
#[test]
fn rcond_and_the_limit_of_newton() {
    let two = |m: usize, s: f64| build(m, 2, |i, j| if i != j { 0.0 } else if i == 0 { 1.0 } else { s });
    for (m, s, back) in [(2, 0.5, false), (2, 1.1e-12, false), (2, 0.9e-12, true), (2000, 1.1e-12, false), (5000, 1.05e-12, true), (5000, 2.1 * 5000.0 * EPS, false), (5000, 1.9 * 5000.0 * EPS, true), (20000, 0.9 * 20000.0 * EPS, true), (2, 0.0, true)] {
        let a = two(m, s);
        for (a, side) in [(&a, PolarSide::Right), (&conj_transpose(&a).unwrap(), PolarSide::Left)] {
            let [x, y] = HOWS.map(|h| polar(a, side, h, &never).unwrap());
            assert!((x.rcond - s).abs() <= 1e-15 * s && (y.rcond - s).abs() <= 1e-15 * s && y.fallback == back, "{m} {s} {} {} {}", x.rcond, y.rcond, y.fallback);
        }
    }
}
/// Long columns of equal and of grouped numbers, whose sums all round the same way.
#[test]
fn long_constant_columns() {
    let m = 100000;
    for v in [0.1, 1.0, 255.0] {
        for h in HOWS {
            // (v, .., v) = u p: p = v sqrt m
            let x = polar(&build(m, 1, |_, _| v), PolarSide::Right, h, &never).unwrap();
            let p = v * (m as f64).sqrt();
            let one = 1.0 / (m as f64).sqrt();
            assert!((x.p.data()[0] / p - 1.0).abs() < 1e-14 && x.u.data().iter().map(|u| (u - one) * (u - one)).sum::<f64>().sqrt() < 1e-14);
            // three groups: A = U diag, with orthogonal columns
            let a = build(m, 3, |i, j| if i % 3 == j { v * (j + 1) as f64 } else { 0.0 });
            let x = polar(&a, PolarSide::Right, h, &never).unwrap();
            for j in 0..3 {
                let p = v * (j + 1) as f64 * ((m + 2 - j) as f64 / 3.0).floor().sqrt();
                assert!((0..3).all(|i| (x.p.get(i, j).unwrap() - if i == j { p } else { 0.0 }).abs() < 1e-14 * p), "{v} {h:?}");
            }
        }
    }
}

/// I + x G of an order that divide and conquer takes. Its merges need their deflated values in order: without the sort in `bddc.rs` U is wrong by 4
/// and more here, with no error (the hostile review of round 4; its generator and its two smallest cases).
#[test]
fn near_the_identity() {
    fn one<T: Scalar>(n: usize, x: f64, mut z: u64) {
        let mut g = || {
            (0..12).map(|_| {
                // (xorshift64*)
                z ^= z >> 12;
                z ^= z << 25;
                z ^= z >> 27;
                (z.wrapping_mul(0x2545F4914F6CDD1D) >> 11) as f64 / (1u64 << 53) as f64
            })
            .sum::<f64>() - 6.0
        };
        let a = build(n, n, |i, j| {
            let (p, q) = (g(), g());
            T::from_re((i == j) as u8 as f64) + T::from_parts(p, q).scale(x)
        });
        // (ordinary arithmetic is enough: the fault is far over rounding)
        for how in HOWS {
            for side in [PolarSide::Right, PolarSide::Left] {
                let x = polar(&a, side, how, &never).unwrap();
                let g = mul(&conj_transpose(&x.u).unwrap(), &x.u);
                let off = g.data().iter().enumerate().map(|(k, z)| (z.re() - f64::from(k % (n + 1) == 0)).powi(2) + z.im().powi(2)).sum::<f64>().sqrt();
                let up = if side == PolarSide::Right { mul(&x.u, &x.p) } else { mul(&x.p, &x.u) };
                assert!(off < 1e-11 && close(&up, &a) < 1e-12, "{n} {side:?} {how:?}: {off:e}");
            }
        }
    }
    one::<C64>(196, 1.0553697666466318e-15, 15525682814987279062);
    one::<f64>(213, 4.840627358083862e-15, 469938230573502415);
}
