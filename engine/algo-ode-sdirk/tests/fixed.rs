//! Fixed numbers for every public function, output field and option. Where they come from:
//! - tests/common/numbers.rs: tools/fixed.py, the methods and the step control written anew from SPEC.md in 40 digits;
//! - closed forms, derived in the comment beside them;
//! - `work`: the counts of RESULTS.md, "Accuracy and work". They hold the present behaviour fixed, nothing independent.
#[path = "common/numbers.rs"]
mod numbers;
use ode_sdirk::*;
use std::cell::Cell;

const PAIRS: [Pair; 3] = [Pair::TrBdf2, Pair::Esdirk43, Pair::Esdirk54];

fn pair(name: &str) -> Pair {
    PAIRS.into_iter().find(|p| format!("{p:?}") == name).unwrap()
}
fn near(a: f64, b: f64, rel: f64, abs: f64) -> bool {
    (a - b).abs() <= rel * b.abs() + abs
}
type F = dyn Fn(f64, &[f64], &mut [f64]);
/// M y' = B y + g(t) with B as Jacobian: every stage is one linear system, solved up to rounding
fn linear(b: Vec<f64>, g: fn(f64) -> Vec<f64>, mass: Option<Vec<f64>>) -> Problem<'static, ()> {
    let n = g(0.0).len();
    let c = b.clone();
    let mut p = Problem::new(move |t: f64, y: &[f64], o: &mut [f64]| {
        let g = g(t);
        o.iter_mut().enumerate().for_each(|(i, o)| *o = (0..n).map(|j| c[i * n + j] * y[j]).sum::<f64>() + g[i]);
        Ok(())
    });
    p.jacobian = Some(Box::new(move |_, _, j| {
        j.copy_from_slice(&b);
        Ok(())
    }));
    p.mass = mass;
    p
}
fn wave(t: f64) -> Vec<f64> {
    vec![t.sin(), (2.0 * t).cos()]
}
fn tolerances() -> Options {
    Options { rtol: Tol::Vector(vec![1e-3, 1e-4]), atol: Tol::Vector(vec![1e-5, 1e-6]), dense: true, ..Options::default() }
}
fn run(f: impl Fn(f64, &[f64], &mut [f64]) + 'static, y0: &[f64], out: Output, o: &Options) -> Solution<()> {
    let f: Box<F> = Box::new(f);
    let mut p = Problem::new(move |t: f64, y: &[f64], d: &mut [f64]| {
        f(t, y, d);
        Ok(())
    });
    solve(&mut p, y0, &out, o).unwrap()
}

/// Two equal steps without M, with a full regular M, with M of rank 1: y, both norms of the estimate, the interpolant.
#[test]
fn two_steps() {
    for (name, m, y, max, rms, mid) in numbers::TWO {
        for (norm, estimates) in [(Norm::Max, max), (Norm::Rms, rms)] {
            let o = Options { pair: pair(name), norm, fixed_steps: Some(2), ..tolerances() };
            let (b, mass, y0) = match m {
                0 => (vec![-20.0, 1.0, 2.0, -3.0], None, [1.0, 0.5]),
                1 => (vec![-20.0, 1.0, 2.0, -3.0], Some(vec![2.0, 1.0, 1.0, 3.0]), [1.0, 0.5]),
                _ => (vec![-3.0, 1.0, 2.0, -5.0], Some(vec![1.0, 2.0, 2.0, 4.0]), [0.75, 1.0]),
            };
            let s = solve(&mut linear(b, wave, mass), &y0, &Output::Times(vec![0.0, 0.05, 0.2, 0.25]), &o).unwrap();
            assert_eq!((&s.status, s.reached, &s.t[..]), (&Status::Done, 0.25, &[0.0, 0.05, 0.2, 0.25][..]));
            let d = s.dense.unwrap();
            assert_eq!(d.mesh(), [0.0, 0.125, 0.25]);
            for (k, right) in [y0, mid[0], mid[1], y].iter().enumerate() {
                for j in 0..2 {
                    assert!(near(s.y[2 * k + j], right[j], 1e-12, 0.0), "{name} {m} output {k}: {} for {}", s.y[2 * k + j], right[j]);
                    assert_eq!(d.eval(s.t[k]).unwrap()[j], s.y[2 * k + j]);
                }
            }
            assert_eq!(s.errors.len(), 2);
            for (a, b) in s.errors.iter().zip(estimates) {
                assert!(near(*a, b, 1e-9, 1e-9), "{name} {m} {norm:?}: estimate {a} for {b}");
            }
            // equal steps, constant exact J: everything is formed once
            assert_eq!((s.stats.steps, s.stats.jacobians, s.stats.rejected, s.stats.newton_failures), (2, 1, 0, 0));
        }
    }
}

/// Whole runs with step control: all times, all estimates, the end, rejected steps.
#[test]
fn whole_runs() {
    for (problem, name, rms, first_step, max_step, rejected, t, y, errors) in numbers::WHOLE {
        let o = Options { pair: pair(name), norm: if rms { Norm::Rms } else { Norm::Max }, first_step, max_step, ..Options::default() };
        let s = if problem == "ramp" {
            solve(&mut linear(vec![0.0], |_| vec![1.0], None), &[1.0], &Output::Steps(0.0, 1.0), &o)
        } else {
            let o = Options { rtol: tolerances().rtol, atol: tolerances().atol, ..o };
            solve(&mut linear(vec![-20.0, 1.0, 2.0, -3.0], wave, None), &[1.0, 0.5], &Output::Steps(0.0, 1.0), &o)
        };
        let s = s.unwrap();
        let name = format!("{problem} {name} {rms}");
        assert_eq!((s.status, s.reached, s.t.len(), s.stats.rejected), (Status::Done, 1.0, t.len(), rejected), "{name}");
        assert_eq!((s.stats.steps, s.errors.len(), s.y.len()), (t.len() - 1, t.len() - 1, t.len() * y.len()), "{name}");
        // the first step uses f_t by a difference, good to 1e-7
        assert!(s.t.iter().zip(t).all(|(a, b)| near(*a, *b, 1e-6, 0.0)), "{name}: {:?}", s.t);
        assert!(s.errors.iter().zip(errors).all(|(a, b)| near(*a, *b, 1e-5, 1e-9)), "{name}: {:?}", s.errors);
        assert!(s.y[s.y.len() - y.len()..].iter().zip(y).all(|(a, b)| near(*a, *b, 1e-8, 0.0)), "{name}");
    }
}

/// The three bounds of the first step (SPEC.md, "The start"), each by hand.
#[test]
fn first_steps() {
    let first = |l: f64, g: fn(f64) -> Vec<f64>, y0: f64, r: f64| {
        let o = Options { rtol: Tol::Scalar(r), ..Options::default() };
        solve(&mut linear(vec![-l], g, None), &[y0], &Output::Steps(0.0, 1.0), &o).unwrap().t[1]
    };
    // y' = 1: a thousandth of the interval
    assert_eq!(first(0.0, |_| vec![1.0], 1.0, 1e-3), 1e-3);
    // y' = 1e6: a tenth of (|y| + 1000 w) / |y'|, w = 1.001e-3
    assert!(near(first(0.0, |_| vec![1e6], 1.0, 1e-3), 2.001e-7, 1e-12, 0.0));
    // y' = -1e5 y: h L = sqrt(rtol + atol / |y|), also above 1
    for (r, y0, hl) in [(1e-3, 1.0, 0.0316385840391128), (0.1, 1.0, 0.3162293471518), (1e-3, 1e-8, 10.0000499998750)] {
        assert!(near(first(1e5, |_| vec![0.0], y0, r) * 1e5, hl, 1e-12, 0.0), "{r} {y0}");
    }
}

/// f is NaN beyond t = 0.01: from 0.05 a failed iteration divides the step by 4, twice: 0.05 / 16. The run ends within
/// 16 rounding units of the wall.
#[test]
fn quarters_and_the_smallest_step() {
    for pair in PAIRS {
        let o = Options { pair, first_step: Some(0.05), ..Options::default() };
        let s = run(|t, _, o| o[0] = if t > 0.01 { f64::NAN } else { 1.0 }, &[1.0], Output::Steps(0.0, 1.0), &o);
        assert_eq!((s.t[1], &s.status), (0.05 / 16.0, &Status::NonFinite));
        let left = 0.01 - s.reached;
        assert!((0.0..=1.05 * 16.0 * f64::EPSILON * 0.01).contains(&left), "{pair:?} {left:e}");
        assert!((s.y[s.y.len() - 1] - 1.0 - s.reached).abs() < 1e-14);
    }
}

/// y' = -y, NaN for y < 0, first step 2: the first guess of a stage, 1 - 2 c, is outside; the iteration starts again from y.
#[test]
fn guess_outside_the_domain() {
    let o = Options { rtol: Tol::Scalar(1.0), atol: Tol::Scalar(1.0), first_step: Some(2.0), max_step: Some(2.0), ..Options::default() };
    let s = run(|_, y, o| o[0] = if y[0] < 0.0 { f64::NAN } else { -y[0] }, &[1.0], Output::Steps(0.0, 4.0), &o);
    assert_eq!((s.status, s.stats.newton_failures, s.t[1]), (Status::Done, 0, 2.0));
    // R(z) = (1 + (1 - 2 g) z) / (1 - g z)^2: the only such fraction of order 2 that goes to 0; z = -2, g = 1 - 1 / sqrt 2
    // up to the iteration's part of a tolerance
    let g = 1.0 - 0.5f64.sqrt();
    assert!(near(s.y[1], (4.0 * g - 1.0) / (1.0 + 2.0 * g).powi(2), 1e-6, 0.0), "{}", s.y[1]);
}

/// Calls counted by the caller, and the counts of the output.
#[test]
fn counts() {
    for pair in PAIRS {
        let (f, j) = (Cell::new(0), Cell::new(0));
        let mut p: Problem<()> = Problem::new(|t, y, o| {
            f.set(f.get() + 1);
            o.copy_from_slice(&[y[1], 5.0 * (1.0 - y[0] * y[0]) * y[1] - y[0] + t.sin()]);
            Ok(())
        });
        assert!(p.jacobian.is_none() && p.mass.is_none());
        let a = solve(&mut p, &[2.0, 0.0], &Output::Steps(0.0, 10.0), &Options { pair, ..Options::default() }).unwrap();
        assert_eq!(a.stats.f_calls, f.replace(0));
        p.jacobian = Some(Box::new(|_, y, o| {
            j.set(j.get() + 1);
            o.copy_from_slice(&[0.0, 1.0, -10.0 * y[0] * y[1] - 1.0, 5.0 * (1.0 - y[0] * y[0])]);
            Ok(())
        }));
        let b = solve(&mut p, &[2.0, 0.0], &Output::Steps(0.0, 10.0), &Options { pair, ..Options::default() }).unwrap();
        assert_eq!((b.stats.f_calls, b.stats.jacobians), (f.get(), j.get()));
        assert!(b.stats.steps == b.errors.len() && b.errors.iter().all(|e| *e <= 1.0));
        println!("{pair:?} {:?} {:?}", a.stats, b.stats);
    }
}

/// The work of twelve runs as RESULTS.md, "Accuracy and work", has it (there steps and calls of f). It moves with every constant
/// of the iteration and of the step control.
#[test]
fn work() {
    let robertson = |_: f64, y: &[f64], o: &mut [f64]| {
        let (a, b, c) = (0.04 * y[0], 1e4 * y[1] * y[2], 3e7 * y[1] * y[1]);
        o.copy_from_slice(&[b - a, a - b - c, c]);
    };
    // steps, rejected, failed iterations, calls of f, Jacobians, factorizations, solves
    #[rustfmt::skip]
    const COUNTS: [[[usize; 7]; 4]; 3] = [
        [[44, 0, 1, 220, 6, 38, 194], [332, 0, 0, 1382, 4, 81, 1364], [356, 0, 81, 2571, 138, 371, 1815], [627, 114, 0, 4891, 77, 631, 4658]],
        [[33, 0, 2, 518, 22, 33, 418], [93, 0, 0, 1302, 16, 65, 1236], [305, 0, 74, 5181, 220, 350, 4009], [362, 74, 11, 7724, 137, 396, 7311]],
        [[39, 0, 3, 720, 24, 40, 600], [89, 0, 0, 1585, 13, 67, 1531], [233, 0, 41, 4113, 132, 259, 3463], [337, 32, 19, 8536, 115, 316, 8189]],
    ];
    for (pair, rows) in PAIRS.into_iter().zip(COUNTS) {
        for ((tf, r), want) in [(40.0, 1e-3), (40.0, 1e-6), (4e11, 1e-3), (3000.0, 1e-3)].into_iter().zip(rows) {
            let o = Options { pair, rtol: Tol::Scalar(r), atol: Tol::Scalar(r / 1000.0), ..Options::default() };
            let s = if tf == 3000.0 {
                run(|_, y, o| o.copy_from_slice(&[y[1], 1000.0 * (1.0 - y[0] * y[0]) * y[1] - y[0]]), &[2.0, 0.0], Output::Steps(0.0, tf), &o)
            } else {
                run(robertson, &[1.0, 0.0, 0.0], Output::Steps(0.0, tf), &o)
            };
            let z = s.stats;
            let got = [z.steps, z.rejected, z.newton_failures, z.f_calls, z.jacobians, z.factorizations, z.solves];
            assert_eq!(got, want, "{pair:?} {tf:e} {r:e}");
        }
    }
}

/// What the other tests leave out: the defaults, `Status::Iteration`.
#[test]
fn defaults_and_refusals() {
    let o = Options::default();
    assert_eq!((o.pair, &o.rtol, &o.atol, o.norm), (Pair::TrBdf2, &Tol::Scalar(1e-3), &Tol::Scalar(1e-6), Norm::Max));
    assert_eq!((o.first_step, o.first_limit, o.max_step, o.max_steps, o.dense, o.fixed_steps), (None, None, None, None, false, None));
    // a Jacobian with the wrong sign
    let mut p = linear(vec![-100.0], |_| vec![0.0], None);
    p.jacobian = Some(Box::new(|_, _, j| {
        j[0] = 100.0;
        Ok(())
    }));
    let s = solve(&mut p, &[1.0], &Output::Steps(0.0, 1.0), &Options { fixed_steps: Some(10), ..o }).unwrap();
    assert_eq!((s.status, s.reached, s.t), (Status::Iteration, 0.0, vec![0.0]));
}
