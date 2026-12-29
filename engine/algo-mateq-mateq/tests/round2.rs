//! The faults found by the reviews of the first version (hash 094ebfefd70f7e70). Every test here fails on that version.
mod common;
use common::*;
use mateq::*;

fn inp<'a>(n: usize, m: usize, a: &'a [f64], b: &'a [f64], q: &'a [f64], r: &'a [f64], balance: bool) -> RiccatiInput<'a, f64> {
    RiccatiInput { n, m, a, b, q, r, e: None, s: None, balance }
}

/// the spectral norm of a symmetric 2 x 2 matrix [a, b; b, c]
fn norm2(a: f64, b: f64, c: f64) -> f64 {
    let (h, d) = (0.5 * (a + c), (0.5 * (a - c)).hypot(b));
    h.abs() + d
}

/// The relative error of X (2 x 2, or 1 x 1) in the 2-norm.
fn error(x: &[f64], want: &[f64]) -> f64 {
    if x.len() == 1 {
        return ((x[0] - want[0]) / want[0]).abs();
    }
    norm2(x[0] - want[0], x[1] - want[1], x[3] - want[3]) / norm2(want[0], want[1], want[3])
}

/// One state, one input, A stable: x = q / (-a + sqrt(a^2 + b^2 q / r)), and the DARE's positive root.
fn scalar(discrete: bool, a: f64, b: f64, q: f64, r: f64) -> f64 {
    let root = b.abs() * (q.sqrt() / r.sqrt());
    if !discrete {
        return q / (-a + a.hypot(root));
    }
    // with y = x / q and g = b^2 q / r: g y^2 + (1 - a^2 - g) y - 1 = 0, divided by g if that is large
    let g = root * root;
    if g <= 1.0 {
        let p = 1.0 - a * a - g;
        q * (2.0 / (p + (p * p + 4.0 * g).sqrt()))
    } else {
        let t = 1.0 / root / root;
        let p = (1.0 - a * a) * t - 1.0;
        q * (0.5 * (-p + (p * p + 4.0 * t).sqrt()))
    }
}

/// Hostile review, fault 1, and check review, fault 1: Q far below R. `true` where a refusal is not accepted.
#[test]
fn cost_and_weight_of_very_different_size() {
    for (a, q, r, must) in [
        (-0.5, 1e-30, 1e300, true),
        (-0.5, 1e-20, 1e300, true),
        (-0.5, 1e-20, 1e305, true),
        (0.5, 1e-20, 1e305, false),
        (-0.5, 1e-160, 1e160, true),
        (-0.5, 1e-300, 1e20, true),
        (-0.5, 1e300, 1e-12, true),
        (-0.5, 3e-310, 1.0, true),
        (-0.5, 1e-320, 1e-320, false),
        (-0.5, 3e-323, 3e-323, false),
        (-0.3, 3e-320, 3e-320, false),
        (-0.5, 5e-324, 5e-324, false),
    ] {
        for discrete in [false, true] {
            for balance in [true, false] {
                if a > 0.0 && !discrete {
                    continue; // (x near 2 a r / b^2 overflows)
                }
                let what = format!("discrete {discrete} a {a} q {q:e} r {r:e} balance {balance}");
                match f64::ric(discrete, &inp(1, 1, &[a], &[1.0], &[q], &[r], balance), &never) {
                    Ok(s) => {
                        let e = error(&s.x, &[scalar(discrete, a, 1.0, q, r)]);
                        // (the reference itself is rounded: to the last subnormal digit where q is small)
                        assert!(e <= s.error_bound * 1.001 + 1e-15 + if q < 1e-300 { 1e-323 / q } else { 0.0 }, "{what}: {} error {e:e} bound {:e}", s.x[0], s.error_bound);
                        assert!(s.error_bound <= 1e-3 && e < 2e-3, "{what}: {:e}", s.x[0]);
                    }
                    Err(e) => assert!(!must, "{what}: {e:?}"),
                }
            }
        }
    }
}

/// Hostile review, fault 1: R is not singular because Q is large.
#[test]
fn a_scalar_r_is_not_singular() {
    let s = care(&inp(1, 1, &[-1.0], &[1.0], &[1e300], &[1e-12], false), &never).unwrap();
    assert!((s.x[0] / 1e144 - 1.0).abs() < 1e-15 && (s.k[0] / 1e156 - 1.0).abs() < 1e-15);
    for a in [-1.0, 1.0, -1e80, 1e80] {
        let r = care(&inp(1, 1, &[a], &[1.0], &[1.07e239], &[-1.48e-86], true), &never);
        assert_ne!(r, Err(Error::SingularCoefficient(Which::R)));
    }
}

/// Hostile review, fault 1: `error_bound` was NaN.
#[test]
fn the_bound_is_a_number() {
    for discrete in [false, true] {
        for v in [5e-324, 1e-323, 1e-322] {
            for balance in [false, true] {
                let vv = [v];
                let mut p = inp(1, 1, &[-1.0], &[0.0], &vv, &vv, balance);
                p.e = Some(&[1.0]);
                let a = [-0.5];
                if discrete {
                    p.a = &a;
                }
                if let Ok(s) = f64::ric(discrete, &p, &never) {
                    let x = if discrete { v / 0.75 } else { v / 2.0 };
                    assert!(s.error_bound <= 1e-3 && s.x[0] == x, "{discrete} {v:e}: {s:?}");
                }
            }
        }
    }
}

/// Hostile review, fault 1, linear equations: X that underflows, with the residual of another X.
#[test]
fn linear_solutions_that_underflow() {
    let r = lyap(&[1e200], 1, &[1e-200], &never);
    assert!(r.is_err(), "{r:?}");
    let r = stein(&[1e200], 1, &[1e200], 1, &[1.0], &never);
    assert!(r.is_err(), "{r:?}");
    let r = sylvester(&[1.0, 0.0, 0.0, 2.0], 2, &[1.0], 1, &[3e-323, 1e-323], &never).map(|s| s.residual);
    assert!(r.is_err() || r.as_ref().is_ok_and(|&r| r > 1e-3), "{r:?}");
    // representable though small: still answered
    assert_eq!(sylvester(&[1.0], 1, &[1.0], 1, &[1e-322], &never).unwrap().x, [5e-323]);
}

/// Hostile review, fault 2: Q off symmetric by one unit, and S R^-1 S^T cancels all but the last digits of it.
#[test]
fn the_hermitian_part_is_not_rounded() {
    let b = [1e-3, 0.0];
    let e = 2f64.powi(-53);
    for (k, balance) in [(46, true), (46, false), (48, true), (48, false)] {
        let d = 2f64.powi(-k);
        let q = [1.0 + d, 1.0 + 2.0 * e, 1.0, 1.0 + d];
        for discrete in [false, true] {
            let h = if discrete { 0.5 } else { -1.0 };
            let a = [h, 0.0, 0.0, h];
            let mut p = inp(2, 1, &a, &b, &q, &[1.0], balance);
            p.s = Some(&[1.0, 1.0]);
            let s = f64::ric(discrete, &p, &never).unwrap();
            // with u = -S^T x + v: A' = [h - c, -c; 0, h], c = 1e-3, Q' = [d, e; e, d], and the quadratic term is below 1e-20 X
            let c = 1e-3;
            let g = h - c;
            let want = if discrete {
                let x11 = d / (1.0 - g * g);
                let x12 = (e - g * c * x11) / (1.0 - g * h);
                [x11, x12, x12, (d + c * c * x11 - 2.0 * c * h * x12) / (1.0 - h * h)]
            } else {
                let x11 = -d / (2.0 * g);
                let x12 = (c * x11 - e) / (g + h);
                [x11, x12, x12, (2.0 * c * x12 - d) / (2.0 * h)]
            };
            let err = error(&s.x, &want);
            assert!(err < 1e-14 && s.error_bound < 1e-11, "{k} {discrete} {balance}: {err:e} {:?} {want:?}", s.x);
        }
    }
}

/// Hostile review, fault 3, and check review, fault 2: large errors in the given coordinates.
#[test]
fn small_bounds_in_the_given_coordinates() {
    // without the quadratic term: 2 a x11 = -q1, (a + c) x12 = -b x11, 2 c x22 = -q2 - 2 b x12 for A = [a, b; 0, c]
    for (a, b, c, input, q1, q2, r) in [
        (-2.0, 6.0, -0.7, [6e-8, -2e-8], 1e-16, 1e-16, 1e8),
        (-1.0, 1.0, -2.0, [1.0, 1e-12], 1.0, 1e4, 1e24),
        (-1.0, 1.0, -2.0, [1.0, 1e-8], 1.0, 1e4, 1e16),
    ] {
        let x11: f64 = -q1 / (2.0 * a);
        let x12 = -b * x11 / (a + c);
        let want = [x11, x12, x12, (-q2 - 2.0 * b * x12) / (2.0 * c)];
        for balance in [true, false] {
            let s = care(&inp(2, 1, &[a, 0.0, b, c], &input, &[q1, 0.0, 0.0, q2], &[r], balance), &never).unwrap();
            let e = error(&s.x, &want);
            assert!(e < 1e-9 && s.error_bound < 1e-9, "{e:e} {:e} {:?} {want:?}", s.error_bound, s.x);
        }
    }
    // the largest bound the reviewer saw (3.22)
    if let Ok(s) = dare(&inp(2, 1, &[1.0, 0.0, -1.0, -0.02], &[2e-4, -9e-5], &[1e-16, 0.0, 0.0, 1e-16], &[1e6], true), &never) {
        assert!(s.error_bound <= 1e-3);
    }
}

/// The same on random two-state problems: no bound above 1e-3 is returned.
#[test]
fn no_large_bound_is_returned() {
    let mut g = Rng(19);
    let mut answered = 0;
    for _ in 0..4000 {
        let p10 = |g: &mut Rng, lo: i32, hi: i32| 10f64.powi(lo + g.below((hi - lo) as usize + 1) as i32);
        let discrete = g.below(2) == 1;
        let mut a: Vec<f64> = random(&mut g, 2, 2);
        a[1] = 0.0;
        a[2] *= p10(&mut g, 0, 8);
        let b: Vec<f64> = (0..2).map(|_| g.sym() * p10(&mut g, -12, 1)).collect();
        let q = [p10(&mut g, -16, 4), 0.0, 0.0, p10(&mut g, -16, 4)];
        let r = [p10(&mut g, -6, 24)];
        if let Ok(s) = f64::ric(discrete, &inp(2, 1, &a, &b, &q, &r, true), &never) {
            answered += 1;
            assert!(s.error_bound <= 1e-3, "{discrete} {a:?} {b:?} {q:?} {r:?}: {:e}", s.error_bound);
        }
    }
    assert!(answered > 1500, "{answered}");
}

/// Check review, fault 3: x+ = a x + b u with R = I and a large Q; K = a x b^T / (1 + x |b|^2) (Sherman and Morrison).
#[test]
fn the_gain_with_a_nearly_singular_r_hat() {
    let mut g = Rng(23);
    let mut cases = vec![(1.0, vec![1.0, 3.0], 1e30), (2.0, vec![-4.0, 5.0], 1e27)];
    for k in 0..3000 {
        let b: Vec<f64> = (0..2 + g.below(2)).map(|_| (5.0 * g.sym()).round()).collect();
        if b.iter().any(|&x| x != 0.0) {
            cases.push(([0.5, 1.0, 2.0, 1.5][g.below(4)], b, 10f64.powi(k % 26 + 7)));
        }
    }
    let mut answered = 0;
    for (a, b, q) in cases {
        let m = b.len();
        if let Ok(s) = dare(&inp(1, m, &[a], &b, &[q], &eye(m, 1.0), true), &never) {
            answered += 1;
            let bb: f64 = b.iter().map(|x| x * x).sum();
            // (x > 1e6: x / (1 + x bb) = 1 / (1/x + bb))
            let k = |b: f64| a * b / (1.0 / s.x[0] + bb);
            let e = b.iter().zip(&s.k).map(|(&b, &g)| (g - k(b)).powi(2)).sum::<f64>().sqrt();
            assert!(e < 1e-3 * a / bb.sqrt(), "{a} {b:?} {q:e}: {:?}", s.k);
        }
    }
    assert!(answered > 800, "{answered}");
}

/// Hostile review, fault 6: a cancel in the second attempt of the certificate, with E given, was lost.
#[test]
fn a_cancel_is_never_swallowed() {
    let e = [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0];
    let mut p = inp(3, 1, &[-1e-9, 0.0, 0.0, 50.0, -1e-7, 0.0, 3.0, 40.0, -1.0], &[1e-6, 0.0, 0.0], &e, &[1e-12], true);
    p.e = Some(&e);
    for discrete in [false, true] {
        let run = |after: usize| {
            let count = std::cell::Cell::new(0usize);
            let stop = || {
                count.set(count.get() + 1);
                count.get() > after
            };
            (f64::ric(discrete, &p, &stop), count.get())
        };
        let (_, polls) = run(usize::MAX);
        for after in 0..polls {
            assert_eq!(run(after).0, Err(Error::Cancelled), "{discrete}: poll {after} of {polls}");
        }
    }
}

/// Hostile review, note: a nonzero 1 x 1 matrix E is not singular, however small.
#[test]
fn a_tiny_e() {
    for e in [1e-310, 1e-200, 1e200] {
        let (ae, ee) = ([-e], [e]);
        let mut p = inp(1, 1, &ae, &[1.0], &[1.0], &[1.0], true);
        p.e = Some(&ee);
        let r = care(&p, &never);
        assert_ne!(r, Err(Error::SingularCoefficient(Which::E)), "{e:e}");
    }
}

/// Hostile review, fault 5: the accurate products of the refinement ran without a poll for 0.3 of the whole time. Times
/// depend on the load, so the best of three runs counts.
#[test]
fn polls_come_often() {
    let mut g = Rng(41);
    let n = 400;
    let mut a: Vec<C64> = random::<C64>(&mut g, n, n).iter().map(|z| z.scale(0.05)).collect();
    for i in 0..n {
        a[i + i * n].re -= 1.0;
        a[i] = C64::default();
        a[i * n] = C64::default();
    }
    a[0].re = 1e-7; // (rcond below 1e-4: refined)
    let q = psd::<C64>(&mut g, n, n);
    let share = || {
        let start = std::time::Instant::now();
        let (last, gap) = (std::cell::Cell::new(0.0f64), std::cell::Cell::new(0.0f64));
        let tick = || {
            let t = start.elapsed().as_secs_f64();
            gap.set(gap.get().max(t - last.get()));
            last.set(t);
            false
        };
        assert!(zlyap(&a, n, &q, &tick).unwrap().rcond < 1e-4);
        gap.get() / start.elapsed().as_secs_f64()
    };
    let best = (0..3).map(|_| share()).fold(1.0, f64::min);
    assert!(best < 0.1, "{best}");
}

/// Hostile review, first note: the balanced equation looks harmless (`rcond` 1), and its solution, seen in the given
/// coordinates, is wrong by many orders of magnitude.
#[test]
fn sensitive_equations_are_not_hidden_by_balancing() {
    // a x + x B = c, 1 x 2: x1 = c1 / a, x2 = (c2 - x1 b12) / a, as b21 b12 and the diagonal of B are nothing against a^2
    let mut answered = 0;
    for (a, b12, b21) in [(1e12, 1e44, 1e-154), (1e12, -3e44, 5e-154), (-7e11, 1.5e44, 7e-154), (1e12, 1e44, 0.0), (3.0, 1e20, 1e-30)] {
        match sylvester(&[a], 1, &[-2e-253, b21, b12, -1.5e-122], 2, &[1.0, 1.5], &never) {
            Ok(s) => {
                answered += 1;
                let x1 = 1.0 / a;
                let x2 = (1.5 - x1 * b12) / a;
                assert!(((s.x[0] - x1) / x2).abs() < 1e-3 && (s.x[1] / x2 - 1.0).abs() < 1e-3, "{a:e} {b12:e} {b21:e}: {s:?}, not {x1:e} {x2:e}");
            }
            Err(e) => assert!(matches!(e, Error::Singular | Error::Inaccurate { .. }), "{e:?}"),
        }
    }
    assert!(answered > 0);
}
