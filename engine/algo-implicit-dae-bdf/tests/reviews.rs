//! What the reviews found. RESULTS.md says which test fails on which version.
mod common;
use common::Rng;
use dae_bdf_check::{ratio, Point};
use implicit_dae_bdf::*;
use std::convert::Infallible;
type R = Result<(), Infallible>;
type M = Vec<Vec<f64>>;

fn near(a: f64, b: f64, tol: f64) {
    assert!((a - b).abs() <= tol, "{a} {b}");
}
fn tight(r: f64, a: f64) -> Options {
    Options { rtol: Tol::Scalar(r), atol: Tol::Scalar(a), ..Options::default() }
}
fn steps(t0: f64, end: f64) -> Output {
    Output::Steps { t0, end, refine: 1 }
}

#[test]
fn index_one_is_solved() {
    let o = tight(1e-8, 1e-8);
    let go = |f: &dyn Fn(f64, &[f64], &[f64]) -> [f64; 2], y: [f64; 2], p: [f64; 2], end: f64, o: &Options| {
        solve(|t, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r.copy_from_slice(&f(t, y, p)); Ok(()) }, Jacobian::Differences, None, &y, &p, &steps(0.0, end), o).unwrap().y.last().unwrap().clone()
    };
    let y = go(&|_, y, p| [p[0] + y[1] - 1.0, p[0] + 2.0 * y[1] - 3.0], [0.0, 2.0], [-1.0, 0.0], 3.0, &o);
    near(y[0], -3.0, 1e-7);
    let y = go(&|t, y, p| [p[0] + y[1], p[0] + 3.0 * y[1] - 2.0 * t.sin()], [1.0, 0.0], [0.0, 1.0], 5.0, &o);
    near(y[0], 5f64.cos(), 1e-6);
    near(y[1], 5f64.sin(), 1e-6);
    let y = go(&|_, y, p| [p[0] + y[1], 2.0 * p[0] + 3.0 * y[1] + y[0]], [1.0, -1.0], [1.0, -1.0], 1.0, &o);
    near(y[0], 1f64.exp(), 1e-6);
    // units: no Jacobian, a large algebraic variable
    let o = Options { atol: Tol::Vector(vec![1e-9, 10.0]), ..tight(1e-6, 0.0) };
    let y = go(&|_, y, p| [p[0] + y[0], y[0] - 1e-10 * y[1]], [1.0, 1e10], [-1.0, -1e10], 1.0, &o);
    near(y[1] / 1e10, (-1f64).exp(), 1e-4);
    // a steel bar: eps'' = -1e-4 E eps, frequency sqrt(2e7)
    let o = Options { atol: Tol::Vector(vec![1e-9, 1e-6, 200.0]), ..tight(1e-6, 0.0) };
    let end = 1e-3;
    let s = solve(|_, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] - y[1]; r[1] = p[1] + 1e-4 * y[2]; r[2] = y[2] - 2e11 * y[0]; Ok(()) }, Jacobian::Differences, None, &[1e-3, 0.0, 2e8], &[0.0, -2e4, 0.0], &steps(0.0, end), &o).unwrap();
    assert_eq!(s.start.index, LocalIndex::One);
    near(s.y.last().unwrap()[0], 1e-3 * (2e7f64.sqrt() * end).cos(), 1e-6);
}

#[test]
fn index_two_is_refused() {
    let f = |t: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R { let e = y[0] - t.sin(); r[0] = p[0] - y[1] + e; r[1] = p[0] - y[1] + 2.0 * e; Ok(()) };
    let g = |t: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] + y[1]; r[1] = 2.0 * p[0] + 2.0 * y[1] + 5.0 * (y[0] - t.sin()); Ok(()) };
    for tol in [1e-3, 1e-6] {
        assert!(matches!(solve(f, Jacobian::Differences, None, &[0.0, 1.0], &[1.0, 0.0], &steps(0.0, 5.0), &tight(tol, tol)), Err(Error::HigherIndex(_))));
        assert!(matches!(solve(g, Jacobian::Differences, None, &[0.0, -1.0], &[1.0, 0.0], &steps(0.0, 1.0), &tight(tol, tol)), Err(Error::HigherIndex(_))));
    }
}

/// Dense mixtures P (blocks) Q of index 0 to 3, units over 10^+-4: the start's index is right in all.
#[test]
fn random_pencils() {
    let mut r = Rng(8);
    let mut wrong = [0; 4];
    for case in 0..2000 {
        let nu = case % 4;
        let nd = r.below(4) + (nu == 0) as usize;
        let n = nd + nu + if nu > 0 { r.below(3) } else { 0 };
        let (mut e, mut c): (M, M) = (vec![vec![0.0; n]; n], vec![vec![0.0; n]; n]);
        for i in 0..n {
            if i < nd {
                e[i][i] = 1.0;
                (0..nd).for_each(|j| c[i][j] = r.s(1.0));
            } else {
                c[i][i] = 1.0;
                if i + 1 < nd + nu { e[i][i + 1] = 1.0 }
            }
        }
        let mut well = || -> M { (0..n).map(|i| (0..n).map(|j| r.s(1.0) + if i == j { 0.8 * n as f64 } else { 0.0 }).collect()).collect() };
        let (mut p, mut q) = (well(), well());
        p.rotate_left(n / 2);
        let units: Vec<f64> = (0..n).map(|_| 10f64.powf(r.s(4.0))).collect();
        for i in 0..n {
            let s = 10f64.powf(r.s(4.0));
            p[i].iter_mut().for_each(|x| *x *= s);
            q[i].iter_mut().zip(&units).for_each(|(x, u)| *x /= u);
        }
        let mul = |a: &M, b: &M| -> M { a.iter().map(|x| (0..n).map(|j| (0..n).map(|k| x[k] * b[k][j]).sum()).collect()).collect() };
        let (a, b) = (mul(&mul(&p, &e), &q), mul(&mul(&p, &c), &q));
        let f = |_: f64, y: &[f64], z: &[f64], out: &mut [f64]| -> R { for i in 0..n { out[i] = (0..n).map(|k| a[i][k] * z[k] + b[i][k] * y[k]).sum(); } Ok(()) };
        let got = match solve(f, Jacobian::Differences, None, &vec![0.0; n], &vec![0.0; n], &steps(0.0, 1.0), &Options { atol: Tol::Vector(units.iter().map(|u| 1e-3 * u).collect()), ..Options::default() }) {
            Ok(s) => s.start.index,
            Err(Error::HigherIndex(s)) => s.index,
            Err(e) => panic!("{e:?}"),
        };
        wrong[nu] += (got != [LocalIndex::Zero, LocalIndex::One, LocalIndex::Higher, LocalIndex::Higher][nu]) as usize;
    }
    println!("wrong {wrong:?} of 500 each");
    assert_eq!(wrong, [0; 4]);
}

#[test]
fn times_are_distinct() {
    let f = |_: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] + y[0]; Ok(()) };
    let e = solve(f, Jacobian::Differences, None, &[1.0], &[-1.0], &Output::Steps { t0: 1e6, end: 1e6 + 1.0, refine: 0 }, &Options { max_steps: 1, ..Options::default() });
    assert_eq!(e, Err(Error::Input(BadInput::Value)));
    for refine in [100, 1_000_001] {
        let o = Options { first_step: Some(5e-15), max_steps: 3, ..Options::default() };
        let Err(Error::Stopped(Stop::MaxSteps, s)) = solve(f, Jacobian::Differences, None, &[1.0], &[-1.0], &Output::Steps { t0: 1.0, end: 2.0, refine }, &o) else { panic!() };
        assert!(s.t.windows(2).all(|w| w[0] < w[1]) && s.t.len() > 3);
    }
}

/// Jacobians that are wrong in different ways: the answer is right all the same.
#[test]
fn wrong_jacobians() {
    let lin = |_: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] + y[0]; Ok(()) };
    for c in [1e9, 1e3, 30.0, 0.1, 1e-9, 0.0, -1.0] {
        let j = Jacobian::Combined(Box::new(move |_: f64, _: &[f64], _: &[f64], a: f64, m: &mut [f64]| -> R { m[0] = c * (1.0 + a); Ok(()) }));
        let s = solve(lin, j, None, &[1.0], &[-1.0], &steps(0.0, 1.0), &tight(1e-6, 1e-6)).unwrap();
        near(s.y.last().unwrap()[0], (-1f64).exp(), 1e-5);
        assert_eq!(s.stats.jac_rejected, 1);
    }
    let rob = |_: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R {
        r[0] = p[0] + 0.04 * y[0] - 1e4 * y[1] * y[2];
        r[1] = p[1] - 0.04 * y[0] + 1e4 * y[1] * y[2] + 3e7 * y[1] * y[1];
        r[2] = y[0] + y[1] + y[2] - 1.0;
        Ok(())
    };
    // one row too large; the wrong sign; F_y' forgotten; right until y3 > 1e-3 only
    for kind in 0..5 {
        let j = Jacobian::Parts(Box::new(move |_: f64, y: &[f64], _: &[f64], a: &mut [f64], b: &mut [f64]| -> Result<Filled, Infallible> {
            a.copy_from_slice(&[0.04, -1e4 * y[2], -1e4 * y[1], -0.04, 1e4 * y[2] + 6e7 * y[1], 1e4 * y[1], 1.0, 1.0, 1.0]);
            b[0] = 1.0;
            b[4] = 1.0;
            match kind {
                0 => a[6..].iter_mut().for_each(|x| *x *= 1e9),
                1 => a[4] = -a[4],
                2 => b.fill(0.0),
                3 if y[2] > 1e-3 => { a.iter_mut().for_each(|x| *x *= 1e6); b.iter_mut().for_each(|x| *x *= 1e6) }
                _ => {}
            }
            Ok(Filled::Both)
        }));
        let s = solve(rob, j, None, &[1.0, 0.0, 0.0], &[-0.04, 0.04, 0.0], &Output::Times(vec![0.0, 40.0]), &tight(1e-6, 1e-10)).unwrap();
        println!("kind {kind}: {:?}", s.stats);
        near(s.y[1][0], 0.715827069, 1e-5);
        // (kind 1: a[4] is small beside the other terms at the start and may pass there; the last kind is right)
        assert!(s.stats.jac_rejected == (kind != 4) as usize || kind == 1);
        let p = Point { t: 40.0, y: &s.y[1], yp: &s.yp[1], h: s.steps.last().unwrap().h, order: s.steps.last().unwrap().order };
        assert!(ratio(&mut |t, y, p| { let mut r = vec![0.0; 3]; rob(t, y, p, &mut r).unwrap(); r }, &p, 1e-6, &[1e-10; 3]).unwrap() <= 1.0);
    }
}

#[test]
fn min_step_with_the_default_first_step() {
    let f = |_: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] + y[0]; Ok(()) };
    for (m, tol) in [(0.002, 1e-4), (0.01, 1e-3), (0.1, 1e-2)] {
        let s = solve(f, Jacobian::Differences, None, &[1.0], &[-1.0], &steps(0.0, 1.0), &Options { min_step: m, ..tight(tol, tol) }).unwrap();
        near(s.y.last().unwrap()[0], (-1f64).exp(), 10.0 * tol);
        assert!(s.steps.iter().all(|x| x.h >= m * (1.0 - 1e-12)), "{:?}", s.steps);
    }
    // a step of that size that fails the error test is still an error
    let e = solve(f, Jacobian::Differences, None, &[1.0], &[-1.0], &steps(0.0, 1.0), &Options { min_step: 0.1, ..tight(1e-8, 1e-8) });
    assert!(matches!(e, Err(Error::Stopped(Stop::StepTooSmall, _))));
}

/// The start takes 4n + 1 values of F without a Jacobian, bands 4 (lower + upper + 1) + 1.
#[test]
fn count_at_the_start() {
    for n in [1, 5, 9] {
        for (matrix, want) in [(Matrix::Dense, 4 * n + 1), (Matrix::Banded { lower: 0, upper: 0 }, 5)] {
            let mut calls = 0;
            let e = solve(|_, y: &[f64], p: &[f64], r: &mut [f64]| -> R { calls += 1; for i in 0..y.len() { r[i] = p[i] + y[i] + 1.0; } Ok(()) }, Jacobian::Differences, None, &vec![1.0; n], &vec![-1.0; n], &steps(0.0, 1.0), &Options { matrix, ..tight(1e-6, 1e-6) });
            assert!(matches!(e, Err(Error::Inconsistent(_))));
            assert_eq!(calls, want);
        }
        // Where the first steps for y' are too small for F there are up to 4 n more, only for a dense
        // matrix and the index test: 1e-9 y' + y - 1 = 0, once for each column (the second estimate agrees)
        for (matrix, index_test, more) in [(Matrix::Dense, true, 2 * n), (Matrix::Dense, false, 0), (Matrix::Banded { lower: 0, upper: 0 }, true, 0)] {
            let mut calls = 0;
            let e = solve(|_, y: &[f64], p: &[f64], r: &mut [f64]| { calls += 1; if calls > 4 * n + 1 + more { return Err(()) } for i in 0..y.len() { r[i] = 1e-9 * p[i] + y[i] - 1.0; } Ok(()) }, Jacobian::Differences, None, &vec![1.0; n], &vec![0.0; n], &steps(0.0, 1.0), &Options { matrix, index_test, start_limit: 0.0, max_steps: 0, ..tight(1e-6, 1e-6) });
            assert!(!matches!(e, Err(Error::User(()))), "{n} {matrix:?}");
            assert_eq!(calls, if matrix == Matrix::Dense { 4 * n + 1 + more } else { 5 }, "{n} {matrix:?} {index_test}");
        }
    }
}

/// Small y_j: the second look at F_y goes by groups of columns too, and finds the same
/// matrix as column by column (n = 200, a band of 3; F varies on the scale of y = 1e-9).
#[test]
fn small_unknowns_in_a_band() {
    let go = |matrix: Matrix| {
        let n = 200;
        let mut calls = 0;
        let e = solve(
            |_, y: &[f64], p: &[f64], r: &mut [f64]| -> R {
                calls += 1;
                for i in 0..n {
                    let next = if i + 1 < n { y[i + 1] } else { 0.0 };
                    r[i] = p[i] + y[i].abs() / (1e-9 + y[i].abs()) - 0.25 * next / (2e-9 + next.abs()) + 1.0;
                }
                Ok(())
            },
            Jacobian::Differences, None, &vec![1e-9; n], &vec![0.0; n], &steps(0.0, 1.0),
            &Options { matrix, index_test: false, start_limit: 0.0, ..tight(1e-6, 1e-15) },
        );
        let Err(Error::Inconsistent(start)) = e else { panic!("{e:?}") };
        (start.ratio, calls)
    };
    let (dense, band) = (go(Matrix::Dense), go(Matrix::Banded { lower: 1, upper: 1 }));
    println!("{dense:?} {band:?}");
    // F_i = 1.5 - 0.25/3 (the last row 1.5), F_y = 1e9/4 and -0.25 2e9/9: row n decides
    let want = 1.5 / (2.5e8 * (1e-15 + 1e-15) + 1e-15);
    near(dense.0 / want, 1.0, 1e-3);
    near(band.0 / dense.0, 1.0, 1e-9);
    assert!(band.1 <= 13 + 2 * 3 * 5, "{band:?}");
}

/// 300 stiff random problems with known solutions: the right Jacobian is never rejected,
/// and with a row, a column, an entry or all of it wrong the answer is still right.
#[test]
fn random_wrong_jacobians() {
    let mut r = Rng(515);
    let (mut rejected, mut runs, mut worst) = ([0; 6], [0; 6], 0.0f64);
    for case in 0..300 {
        let n = 2 + r.below(5);
        let na = 1 + r.below(n - 1);
        let mut mat = |d: f64| -> M { (0..n).map(|i| (0..n).map(|j| r.s(1.0) + if i == j { d } else { 0.0 }).collect()).collect() };
        let (mut a, mut b, mut g) = (mat(1.5 * n as f64), mat(1.5 * n as f64), mat(0.0));
        a[..na].iter_mut().for_each(|x| x.fill(0.0));
        for i in 0..n {
            let s = 10f64.powi(((i * 2 + case) % 5) as i32);
            b[i].iter_mut().for_each(|x| *x *= s);
            g[i].iter_mut().for_each(|x| *x *= 0.1 * s);
        }
        let w: Vec<(f64, f64, f64)> = (0..n).map(|_| (0.5 + r.u(), 0.3 + r.u() * 3.0, r.s(3.0))).collect();
        let x = |t: f64| -> Vec<f64> { w.iter().map(|c| c.0 * (c.1 * t + c.2).sin()).collect() };
        let xp = |t: f64| -> Vec<f64> { w.iter().map(|c| c.0 * c.1 * (c.1 * t + c.2).cos()).collect() };
        let f = |t: f64, y: &[f64], p: &[f64], out: &mut [f64]| -> R {
            let (u, v) = (x(t), xp(t));
            for i in 0..n { out[i] = (0..n).map(|j| a[i][j] * (p[j] - v[j]) + b[i][j] * (y[j] - u[j]) + g[i][j] * (y[j] * y[j] - u[j] * u[j])).sum(); }
            Ok(())
        };
        let at = r.below(n);
        let size = 10f64.powi(2 + r.below(8) as i32);
        for kind in 0..6 {
            for parts in [false, true] {
                let bad = |i: usize, j: usize| match kind { 0 => 1.0, 1 => size, 2 if i == at => size, 3 if j == at => size, 4 if i == at && j == at => size, 5 if i == at => 1.0 / size, _ => 1.0 };
                let (a, b, g) = (&a, &b, &g);
                let j: Jacobian<Infallible> = if parts {
                    Jacobian::Parts(Box::new(move |_, y, _, fy, fp| { for k in 0..n * n { let (i, j) = (k / n, k % n); fy[k] = bad(i, j) * (b[i][j] + 2.0 * g[i][j] * y[j]); fp[k] = bad(i, j) * a[i][j]; } Ok(Filled::Both) }))
                } else {
                    Jacobian::Combined(Box::new(move |_, y, _, c, m| { for k in 0..n * n { let (i, j) = (k / n, k % n); m[k] = bad(i, j) * (b[i][j] + 2.0 * g[i][j] * y[j] + c * a[i][j]); } Ok(()) }))
                };
                let s = solve(f, j, None, &x(0.0), &xp(0.0), &steps(0.0, 3.0), &tight(1e-6, 1e-6)).unwrap_or_else(|e| panic!("case {case} kind {kind} {parts}: {e:?}"));
                runs[kind] += 1;
                rejected[kind] += s.stats.jac_rejected;
                for (t, y) in s.t.iter().zip(&s.y) {
                    for (p, q) in y.iter().zip(x(*t)) { worst = worst.max((p - q).abs() / 1e-6); }
                }
            }
        }
    }
    println!("right, all, row, column, entry, small row: rejected {rejected:?} of {runs:?}; largest error {worst:.1} tolerances");
    assert_eq!(rejected[0], 0);
    assert!(worst < 100.0);
}

// ---- second round

/// A diode and a capacitor in seconds: the increments must know the size of the step.
#[test]
fn diode_in_seconds() {
    let f = |_: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = 1e-12 * p[0] + 1e-14 * ((y[0] / 0.025).exp() - 1.0) - 1e-3; Ok(()) };
    let g = |y: f64| 4e-13 * (y / 0.025).exp();
    for kind in 0..5 {
        let j: Jacobian<Infallible> = match kind {
            0 => Jacobian::Differences,
            1 => Jacobian::Combined(Box::new(move |_, y, _, a, m| { m[0] = g(y[0]) + a * 1e-12; Ok(()) })),
            _ => Jacobian::Parts(Box::new(move |_, y, _, fy, fp| {
                if kind != 4 { fp[0] = 1e-12 }
                if kind != 3 { fy[0] = g(y[0]) }
                Ok([Filled::Both, Filled::Fyp, Filled::Fy][kind - 2])
            })),
        };
        let s = solve(f, j, None, &[0.0], &[1e9], &steps(0.0, 1e-9), &tight(1e-6, 1e-9)).unwrap();
        near(s.y.last().unwrap()[0], 0.6332109, 2e-5);
        assert_eq!(s.stats.jac_rejected, 0, "{kind}");
    }
}

/// Right Jacobians of F whose rounding hides the increments, or that curve over them: kept, and solved.
#[test]
fn right_jacobians_are_kept() {
    for (offset, rtol, atol) in [(101325.0, 1e-3, 1e-9), (101325.0, 1e-6, 1e-12), (1.0, 1e-6, 1e-14), (1e8, 1e-3, 1e-6), (1e8, 1e-3, 1e-9)] {
        let f = |t: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] + y[0] - y[1]; r[1] = (offset + y[1]) - (offset + t); Ok(()) };
        for parts in [false, true] {
            let j: Jacobian<Infallible> = if parts {
                Jacobian::Parts(Box::new(|_, _, _, fy, fp| { fy.copy_from_slice(&[1.0, -1.0, 0.0, 1.0]); fp[0] = 1.0; Ok(Filled::Both) }))
            } else {
                Jacobian::Combined(Box::new(|_, _, _, a, m| { m.copy_from_slice(&[1.0 + a, -1.0, 0.0, 1.0]); Ok(()) }))
            };
            let s = solve(f, j, None, &[1.0, 0.0], &[-1.0, 1.0], &steps(0.0, 5.0), &Options { norm: Norm::Max, ..tight(rtol, atol) }).unwrap_or_else(|e| panic!("{offset} {rtol} {atol} {parts}: {e:?}"));
            assert_eq!(s.stats.jac_rejected, 0);
            // x = t - 1 + 2 e^-t
            near(s.y.last().unwrap()[0], 4.0 + 2.0 * (-5f64).exp(), 100.0 * rtol + 1e-6);
        }
    }
    let f = |_: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0].exp() - y[0]; Ok(()) };
    let run = |rtol, atol, j: Jacobian<Infallible>| solve(f, j, None, &[2.0], &[2f64.ln()], &steps(0.0, 2.0), &tight(rtol, atol)).unwrap();
    let y = run(1e-9, 1e-11, Jacobian::Combined(Box::new(|_, _, p, a, m| { m[0] = a * p[0].exp() - 1.0; Ok(()) }))).y.last().unwrap()[0];
    let s = run(1e-11, 1e-13, Jacobian::Combined(Box::new(|_, _, p, a, m| { m[0] = a * p[0].exp() - 1.0; Ok(()) })));
    assert_eq!(s.stats.jac_rejected, 0);
    near(s.y.last().unwrap()[0], y, 1e-6);
    for k in [1e-9, 1e-12] {
        let s = solve(|_, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = k * p[0] + y[0].powi(3); Ok(()) }, Jacobian::Combined(Box::new(move |_, y, _, a, m| { m[0] = 3.0 * y[0] * y[0] + a * k; Ok(()) })), None, &[1.0], &[-1.0 / k], &steps(0.0, 1.0), &tight(1e-6, 1e-9)).unwrap();
        assert_eq!(s.stats.jac_rejected, 0);
        near(s.y.last().unwrap()[0], (1.0 + 2.0 / k).powf(-0.5), 1e-8);
    }
}

/// Entries given for variables that a row of F doesn't contain (or hardly): F stands still, which is evidence.
#[test]
fn entries_where_f_does_not_move() {
    let o = tight(1e-6, 1e-6);
    for eps in [0.0, 1e-14, 1e-12, 1e-10, 1e-8] {
        for m in [1e2, -1e4, 1e6, 1e9, 1e12] {
            // y' = cos t, F_y = m where it is eps
            let j: Jacobian<Infallible> = Jacobian::Parts(Box::new(move |_, _, _, fy, fp| { fy[0] = m; fp[0] = 1.0; Ok(Filled::Both) }));
            let s = solve(|t: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] - t.cos() + eps * y[0]; Ok(()) }, j, None, &[0.0], &[1.0], &steps(0.0, 5.0), &o).unwrap();
            assert_eq!(s.stats.jac_rejected, 1, "{eps} {m}");
            near(s.y.last().unwrap()[0], 5f64.sin(), 3e-5);
            // 0 = y2 - sin t beside x' = y2, F_y' = m where it is eps
            let j: Jacobian<Infallible> = Jacobian::Parts(Box::new(move |_, _, _, fy, fp| { fy.copy_from_slice(&[0.0, -1.0, 0.0, 1.0]); fp.copy_from_slice(&[1.0, 0.0, 0.0, m]); Ok(Filled::Both) }));
            let s = solve(|t: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] - y[1]; r[1] = y[1] - t.sin() + eps * p[1]; Ok(()) }, j, None, &[0.0, 0.0], &[0.0, 1.0], &steps(0.0, 5.0), &Options { index_test: false, start_limit: 1e9, ..o.clone() }).unwrap();
            assert_eq!(s.stats.jac_rejected, 1, "{eps} {m}");
            near(s.y.last().unwrap()[0], 1.0 - 5f64.cos(), 3e-5);
        }
    }
    // the other side: right entries that rounding hides at small steps, or until y is as large as atol / rtol
    for c in [1e8, 1e10, 1e11] {
        for parts in [false, true] {
            let j: Jacobian<Infallible> = if parts {
                Jacobian::Parts(Box::new(|_, _, _, fy, fp| { fy[0] = 1.0; fp[0] = 0.0; Ok(Filled::Both) }))
            } else {
                Jacobian::Combined(Box::new(|_, _, _, _, m| { m[0] = 1.0; Ok(()) }))
            };
            let s = solve(|t: f64, y: &[f64], _: &[f64], r: &mut [f64]| -> R { r[0] = (c + y[0]) - (c + t); Ok(()) }, j, None, &[0.0], &[1.0], &steps(0.0, 5.0), &Options { start_limit: f64::INFINITY, ..tight(1e-3, 1e-3) }).unwrap();
            assert_eq!(s.stats.jac_rejected, 0, "{c}");
            near(s.y.last().unwrap()[0], 5.0, 1e-2);
        }
    }
    // a pressure of size 1e10 that starts at 0
    let j: Jacobian<Infallible> = Jacobian::Parts(Box::new(|_, _, _, fy, fp| { fy[0] = 1e-14; fp[0] = 0.0; Ok(Filled::Both) }));
    let s = solve(|t: f64, y: &[f64], _: &[f64], r: &mut [f64]| -> R { r[0] = (1.0 + 1e-14 * y[0]) - (1.0 + 1e-4 * t); Ok(()) }, j, None, &[0.0], &[1e10], &steps(0.0, 1.0), &tight(1e-6, 1e4)).unwrap();
    assert_eq!(s.stats.jac_rejected, 0);
    near(s.y.last().unwrap()[0] / 1e10, 1.0, 1e-5);
}

#[test]
fn unix_times() {
    let mut refused = 0;
    for t0 in [1.7e9, 1.7e12, 45000.0] {
        for span in [1.0, 10.0, 1000.0, 86400.0] {
            for tol in [1e-3, 1e-6, 1e-8] {
                // (seconds, milliseconds, days)
                let span = if t0 == 1.7e12 { 1000.0 * span } else if t0 == 45000.0 { span / 86400.0 * 100.0 } else { span };
                let k = 10.0 / span;
                let s = solve(|_, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] + k * y[0]; Ok(()) }, Jacobian::Differences, None, &[1.0], &[-k], &steps(t0, t0 + span), &tight(tol, tol));
                match s {
                    Ok(s) => near(s.y.last().unwrap()[0], (-10f64).exp(), 5.0 * tol),
                    Err(e) => { println!("{t0} {span} {tol}: {:?}", if let Error::Stopped(w, s) = e { (w, s.stats.steps) } else { panic!() }); refused += 1 }
                }
            }
        }
    }
    println!("{refused} of 36 refused");
    assert!(refused <= 1);
    let o = tight(1e-6, 1e-6);
    let s = solve(|_, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] + y[0]; Ok(()) }, Jacobian::Differences, None, &[1.0], &[-1.0], &steps(1.7e9, 1.7e9 + 10.0), &o).unwrap();
    near(s.y.last().unwrap()[0], (-10f64).exp(), 1e-6);
}

/// Problem `p` with the time constant tau from t0 over 10 tau: the result, and the largest error over all
/// steps in tolerances, against the exact solution at the rounded times.
fn far(p: usize, t0: f64, tau: f64, r: f64, o: &Options) -> (Result<Solution, Stop>, f64) {
    let f = |t: f64, y: &[f64], q: &[f64], out: &mut [f64]| -> R {
        match p {
            0 => out[0] = tau * q[0] + y[0],
            1 => { out[0] = tau * q[0] - y[1]; out[1] = tau * q[1] + y[0] }
            _ => { out[0] = tau * q[0] + y[0] - y[1]; out[1] = y[1] - ((t - t0) / tau).sin() }
        }
        Ok(())
    };
    let exact = |t: f64| { let x = (t - t0) / tau; match p { 0 => vec![(-x).exp()], 1 => vec![x.cos(), -x.sin()], _ => vec![1.5 * (-x).exp() + 0.5 * (x.sin() - x.cos()), x.sin()] } };
    let (y0, p0) = match p { 0 => (vec![1.0], vec![-1.0 / tau]), 1 => (vec![1.0, 0.0], vec![0.0, -1.0 / tau]), _ => (vec![1.0, 0.0], vec![-1.0 / tau, 1.0 / tau]) };
    let (s, end) = match solve(f, Jacobian::Differences, None, &y0, &p0, &steps(t0, t0 + 10.0 * tau), &Options { rtol: Tol::Scalar(r), atol: Tol::Scalar(r), ..o.clone() }) {
        Ok(s) => (s.clone(), Ok(s)),
        Err(Error::Stopped(w, s)) => (*s, Err(w)),
        Err(e) => panic!("{e:?}"),
    };
    let worst = s.t.iter().zip(&s.y).flat_map(|(&t, y)| y.iter().zip(exact(t)).map(|(a, b)| (a - b).abs() / r).collect::<Vec<_>>()).fold(0.0, f64::max);
    (end, worst)
}

/// Short time constants at large times: the error at every step, or an honest error.
#[test]
fn short_scales_at_large_times() {
    let day = 1.0 / 86400.0;
    let (mut good, mut stopped, mut worst) = (0, 0, [0.0f64; 3]);
    for (t0, unit) in [(1.7e9, 1.0), (1.7e12, 1e3), (20000.0, day), (45000.0, day)] {
        for tau in [1e-3, 3e-3, 1e-2, 3e-2, 0.1, 0.3, 1.0, 3.0, 10.0] {
            for r in [1e-4, 1e-5, 1e-6, 1e-7, 1e-8, 1e-9] {
                for p in 0..3 {
                    let (end, w) = far(p, t0, tau * unit, r, &Options::default());
                    match end {
                        Ok(s) => {
                            good += 1;
                            // (the undamped oscillator has such errors from t0 = 0 too: next test)
                            let limit = if p != 1 { 25.0 } else if r < 5e-9 { 500.0 } else { 150.0 };
                            assert!(w <= limit && s.steps.len() < 1000, "problem {p}, {t0} {tau} {r}: {w} tolerances, {} steps", s.steps.len());
                            worst[p] = worst[p].max(w);
                        }
                        Err(w) => { assert_eq!(w, Stop::StepTooSmall); stopped += 1 }
                    }
                }
            }
        }
    }
    println!("{good} solved, {stopped} StepTooSmall, largest errors in tolerances {worst:.1?}");
    assert!(good >= 480, "{good}");
    // the review's cases
    for (t0, tau, r) in [(1.7e9, 0.1, 1e-9), (1.7e9, 0.01, 1e-7), (1.7e12, 10.0, 1e-7)] {
        let (end, w) = far(0, t0, tau, r, &Options::default());
        assert!(end == Err(Stop::StepTooSmall) || w < 25.0, "{t0} {tau} {r}: {w}");
    }
}

/// The undamped oscillator at 1e-9 from t0 = 0: the error depends on the first step as much.
#[test]
fn oscillator_from_zero() {
    let w: Vec<f64> = (0..40).map(|i| far(1, 0.0, 1.0, 1e-9, &Options { first_step: Some(1.5e-5 * 1.05f64.powi(i - 20)), ..Options::default() }).1).collect();
    println!("oscillator from 0: {:.1} to {:.1} tolerances", w.iter().fold(f64::MAX, |a, b| a.min(*b)), w.iter().fold(0.0f64, |a, b| a.max(*b)));
    assert!(w.iter().all(|w| *w < 1000.0) && w.iter().any(|w| *w > 100.0));
}

/// A run that the step control wants at smaller steps than the smallest: an error after 20 such steps.
#[test]
fn held_at_the_smallest_step() {
    // order 1 only: the step for 1e-7 is about tau sqrt(2e-7) = 4.5e-6, the smallest 6e-6
    let one = Options { max_order: 1, ..Options::default() };
    // (without the count: thousands of steps, `Reached`, errors above 800 tolerances)
    for tau in [0.0095, 0.0103, 0.011, 0.012] {
        assert_eq!(far(0, 1.7e9, tau, 1e-7, &one).0, Err(Stop::StepTooSmall), "{tau}");
    }
    // where a smaller step isn't wanted the same size is fine
    let s = solve(|_, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] + y[0]; Ok(()) }, Jacobian::Differences, None, &[1.0], &[-1.0], &steps(0.0, 1.0), &Options { min_step: 0.01, max_step: Some(0.01), ..tight(1e-3, 1e-3) }).unwrap();
    assert!(s.steps.len() >= 100);
}

/// Held steps are forgiven while they are few among the others: a kink in each unit of time, at each
/// a few steps held at `min_step`, more than 20 in all.
#[test]
fn held_steps_are_forgiven() {
    let f = |t: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] + 100.0 * (y[0] - (t - t.floor() - 0.5).abs()); Ok(()) };
    let s = solve(f, Jacobian::Differences, None, &[0.5], &[0.0], &steps(0.0, 40.0), &Options { min_step: 0.003, ..tight(1e-3, 1e-3) }).unwrap();
    near(s.y.last().unwrap()[0], 0.49, 1e-3);
}

/// cbrt y = 1e-6 at its root 1e-18: the right F_y is 3e11 there, F moves by far less at every step tried,
/// but it moves: not evidence against the matrix.
#[test]
fn a_steep_root_is_no_zero() {
    let j: Jacobian<Infallible> = Jacobian::Combined(Box::new(|_, y, _, _, m| { m[0] = 1.0 / (3.0 * y[0].cbrt() * y[0].cbrt()); Ok(()) }));
    let s = solve(|_, y: &[f64], _: &[f64], r: &mut [f64]| -> R { r[0] = y[0].cbrt() - 1e-6; Ok(()) }, j, None, &[1e-18], &[0.0], &steps(0.0, 1.0), &tight(1e-6, 1e-6)).unwrap();
    assert_eq!(s.stats.jac_rejected, 0);
}

/// The first step is at least 32 rounding units of t0; the retry at the smallest step.
#[test]
fn first_and_smallest_steps() {
    let f = |_: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] + y[0]; Ok(()) };
    let s = solve(f, Jacobian::Differences, None, &[1.0], &[-1.0], &steps(1.7e9, 1.7e9 + 10.0), &tight(1e-6, 1e-6)).unwrap();
    let unit = f64::EPSILON * 1.7e9;
    assert!(s.steps[0].h > 31.0 * unit && s.steps[0].h < 33.0 * unit, "{:?}", s.steps[0]);
    // 0.5 fails, the control wants less than 0.2, and 0.2 passes
    let mut seen = 0;
    for i in 0..20 {
        let r = 0.002 * 1.2f64.powi(i);
        let o = Options { first_step: Some(0.5), min_step: 0.2, ..tight(r, r) };
        if let Ok(s) = solve(f, Jacobian::Differences, None, &[1.0], &[-1.0], &steps(0.0, 2.0), &o) {
            let free = solve(f, Jacobian::Differences, None, &[1.0], &[-1.0], &steps(0.0, 2.0), &Options { min_step: 0.0, ..o }).unwrap();
            seen += (free.steps[0].h < 0.2 && s.steps[0].h == 0.2) as usize;
        }
    }
    assert!(seen > 0);
}

/// Differences lost in the rounding of F: larger increments after Newton's failure.
#[test]
fn increments_grow_after_a_failure() {
    let f = |t: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] + y[0] - y[1]; r[1] = (1e9 + y[1]) - (1e9 + t); Ok(()) };
    let s = solve(f, Jacobian::Differences, None, &[1.0, 0.0], &[-1.0, 1.0], &steps(0.0, 5.0), &tight(1e-4, 1e-4)).unwrap();
    assert!(s.stats.newton_failures > 0);
    near(s.y.last().unwrap()[0], 4.0 + 2.0 * (-5f64).exp(), 1e-2);
}

/// No number of steps ends a run by itself (100000 did in an earlier version).
#[test]
fn many_steps() {
    let f = |_: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] + y[0]; Ok(()) };
    let s = solve(f, Jacobian::Differences, None, &[1.0], &[-1.0], &Output::Times(vec![0.0, 1.0]), &Options { max_step: Some(6e-6), ..Options::default() }).unwrap();
    assert!(s.stats.steps > 150_000);
    near(s.y[1][0], (-1f64).exp(), 1e-6);
}

#[test]
fn fixed_step_ends_at_its_time() {
    let one = |_: f64, _: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] - 1.0; Ok(()) };
    let (y, _) = fixed_step(one, 1.7e9, 0.1, 10000, &[vec![0.0], vec![-0.1], vec![-0.2]]).unwrap();
    near(y[0], 1000.0, 1e-5);
    let (y, _) = fixed_step(one, 0.0, 0.1, 100000, &[vec![0.0], vec![-0.1]]).unwrap();
    near(y[0], 10000.0, 1e-9);
}

#[test]
fn max_step_is_never_exceeded() {
    let f = |_: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] + y[0]; Ok(()) };
    let run = |lo: f64, hi: f64| solve(f, Jacobian::Differences, None, &[1.0], &[-1.0], &steps(0.0, 1.0), &Options { min_step: lo, max_step: Some(hi), ..tight(0.1, 0.1) });
    assert_eq!(run(0.1, 0.01), Err(Error::Input(BadInput::Value)));
    for m in [0.3, 0.15, 0.4, 0.07] {
        let s = run(m, m).unwrap();
        assert!(s.steps.iter().all(|x| x.h <= m * (1.0 + 1e-14)), "{:?}", s.steps);
    }
}

/// Index 2 hidden by rounding in the kernels (thousands of such pencils: nu.implicit-consistent-ic, tests/index.rs).
#[test]
fn kernels_with_exact_zeros() {
    let f = |a: [[f64; 3]; 3], b: [[f64; 3]; 3]| solve(move |_, y: &[f64], p: &[f64], r: &mut [f64]| -> R { for i in 0..3 { r[i] = (0..3).map(|k| a[i][k] * p[k] + b[i][k] * y[k]).sum(); } Ok(()) }, Jacobian::Differences, None, &[0.0; 3], &[0.0; 3], &steps(0.0, 1.0), &Options::default());
    let e = f([[1.0, -1.0, 1.0], [-1.0, 2.0, -2.0], [0.0; 3]], [[0.0, -2.0, 0.0], [-1.0, 2.0, 0.0], [2.0, 0.0, 0.0]]);
    assert!(matches!(e, Err(Error::HigherIndex(_))));
    let e = f([[0.0, -2.0, 2.0], [0.0, 1.0, 1.0], [0.0; 3]], [[-1.0, 0.0, -1.0], [-1.0, 2.0, 1.0], [0.0, 2.0, -1.0]]);
    assert!(matches!(e, Err(Error::HigherIndex(_))));
}

/// y' of an algebraic variable given as 0, as `decic` leaves it: the right one is found in the first step. At
/// 1.7e9 the step can't shrink until the wrong one doesn't matter. The output still shows what was given.
#[test]
fn slopes_of_algebraic_variables() {
    for t0 in [0.0, 1e9, 1.7e9, -1.7e9] {
        for (r, a) in [(1e-3, 1e-6), (1e-6, 1e-6), (1e-6, 1e-8), (1e-8, 1e-10), (1e-9, 1e-11)] {
            for (end, phase, slope) in [(1.0, 0.0, 0.0), (1.0, 1.0, 0.0), (5.0, 1.0, 0.0), (-1.0, 0.0, 0.0), (1.0, 0.5, 1e3)] {
                for kind in 0..3 {
                    // x' = z - x, z = sin(t + phase)
                    let f = |t: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] + y[0] - y[1]; r[1] = y[1] - (t - t0 + phase).sin(); Ok(()) };
                    let j: Jacobian<Infallible> = match kind {
                        0 => Jacobian::Differences,
                        1 => Jacobian::Parts(Box::new(|_, _, _, fy, fp| { fy.copy_from_slice(&[1.0, -1.0, 0.0, 1.0]); fp.copy_from_slice(&[1.0, 0.0, 0.0, 0.0]); Ok(Filled::Both) })),
                        _ => Jacobian::Combined(Box::new(|_, _, _, a, m| { m.copy_from_slice(&[1.0 + a, -1.0, 0.0, 1.0]); Ok(()) })),
                    };
                    let exact = |t: f64| { let q = |t: f64| ((t + phase).sin() - (t + phase).cos()) / 2.0; q(t) + (1.0 - q(0.0)) * (-t).exp() };
                    let s = solve(f, j, None, &[1.0, phase.sin()], &[phase.sin() - 1.0, slope], &steps(t0, t0 + end), &tight(r, a));
                    let s = s.unwrap_or_else(|e| panic!("t0 {t0} r {r} end {end} phase {phase} kind {kind}: {e}"));
                    assert_eq!(s.yp[0][1], slope);
                    for (t, y) in s.t.iter().zip(&s.y) {
                        near(y[0], exact(t - t0), 40.0 * r + 40.0 * a);
                        near(y[1], (t - t0 + phase).sin(), 2.0 * r + 2.0 * a);
                    }
                }
            }
        }
    }
}

/// An algebraic variable that starts five tolerances off is still an error: no slope explains it away.
#[test]
fn a_jump_is_no_slope() {
    for t0 in [0.0, 1.7e9] {
        let f = |t: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] + y[0] - y[1]; r[1] = y[1] - 1.0 - (t - t0).sin(); Ok(()) };
        let e = solve(f, Jacobian::Differences, None, &[1.0, 1.0 + 7e-6], &[7e-6, 0.0], &steps(t0, t0 + 1.0), &tight(1e-6, 1e-9));
        assert!(matches!(e, Err(Error::Stopped(Stop::StepTooSmall, _))), "{e:?}");
    }
}

/// The refusal names its remedies, and what they risk.
#[test]
fn the_refusal_names_the_remedies() {
    let e = solve(|_, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] + y[1]; r[1] = y[0]; Ok(()) }, Jacobian::Differences, None, &[0.0, 0.0], &[0.0, 0.0], &steps(0.0, 1.0), &tight(1e-6, 1e-6)).unwrap_err();
    assert!(matches!(e, Error::HigherIndex(_)));
    let s = e.to_string();
    assert!(["exact Jacobian", "index_test", "wrong values"].iter().all(|w| s.contains(w)), "{s}");
}

/// Coupled Jacobians, whose rows can cancel along +-1; and an unknown without a tolerance (1e200 for "infinite").
#[test]
fn coupled_jacobians_and_no_tolerance() {
    for n in [2usize, 3, 8, 40, 200] {
        for c in [1e9, -1e6, 1e3] {
            let f = |_: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R { (0..y.len()).for_each(|i| r[i] = p[i] + y[i]); Ok(()) };
            let j = Jacobian::Parts(Box::new(move |_: f64, _: &[f64], _: &[f64], a: &mut [f64], b: &mut [f64]| -> Result<Filled, Infallible> {
                a.fill(c);
                b.iter_mut().step_by(n + 1).for_each(|b| *b = 1.0);
                Ok(Filled::Both)
            }));
            let s = solve(f, j, None, &vec![1.0; n], &vec![-1.0; n], &steps(0.0, 1.0), &tight(1e-6, 1e-6)).unwrap();
            assert_eq!(s.stats.jac_rejected, 1, "{n} {c:e}");
            s.y.last().unwrap().iter().for_each(|y| near(*y, (-1f64).exp(), 1e-5));
            // the same shape, right
            let c = c.abs();
            let f = move |_: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R { let s: f64 = y.iter().sum(); (0..y.len()).for_each(|i| r[i] = p[i] + y[i] + c * s); Ok(()) };
            let j = Jacobian::Parts(Box::new(move |_: f64, _: &[f64], _: &[f64], a: &mut [f64], b: &mut [f64]| -> Result<Filled, Infallible> {
                a.fill(c);
                a.iter_mut().step_by(n + 1).for_each(|a| *a += 1.0);
                b.iter_mut().step_by(n + 1).for_each(|b| *b = 1.0);
                Ok(Filled::Both)
            }));
            let s = solve(f, j, None, &vec![0.0; n], &vec![0.0; n], &steps(0.0, 1.0), &tight(1e-6, 1e-6)).unwrap();
            assert_eq!(s.stats.jac_rejected, 0, "{n} {c:e}");
        }
    }
    // y1' = -y1^2, y2' = y1, no tolerance for y2; a start that isn't consistent is still seen
    let f = |_: f64, y: &[f64], p: &[f64], r: &mut [f64]| -> R { r[0] = p[0] + y[0] * y[0]; r[1] = p[1] - y[0] + 0.0 * y[1] * y[1]; Ok(()) };
    let o = Options { atol: Tol::Vector(vec![1e-6, 1e200]), ..Options::default() };
    let s = solve(f, Jacobian::Differences, None, &[1.0, 0.0], &[-1.0, 1.0], &steps(0.0, 1.0), &o).unwrap();
    near(s.y.last().unwrap()[0], 0.5, 1e-3);
    near(s.y.last().unwrap()[1], 2f64.ln(), 1e-2);
    assert!(matches!(solve(f, Jacobian::Differences, None, &[1.0, 0.0], &[-1.0, 7.0], &steps(0.0, 1.0), &o), Err(Error::Inconsistent(_))));
}
