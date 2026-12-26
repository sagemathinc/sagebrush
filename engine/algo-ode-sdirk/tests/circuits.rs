//! Diode circuits and a titration: f grows by many orders of magnitude within one tolerance of y.
//! An earlier version returned `Done` with wrong values on them (a residual was taken for rounding by means of a
//! Jacobian far too large). Right: |y| <= amplitude, since the circuits are passive; and the values given.
use ode_sdirk::*;
use std::f64::consts::TAU;

const PAIRS: [Pair; 3] = [Pair::TrBdf2, Pair::Esdirk43, Pair::Esdirk54];

fn options(pair: Pair, r: f64, a: f64) -> Options {
    Options { pair, rtol: Tol::Scalar(r), atol: Tol::Scalar(a), ..Options::default() }
}

/// Source amp sin(2 pi fr t), resistance rs, diode (is, vt), load r with capacitance c. Unknowns: the
/// voltage at the load and before the diode, there with capacitance cj; cj = 0: an equation of index 1.
#[derive(Clone, Copy, Debug)]
struct Rectifier {
    is: f64,
    vt: f64,
    rs: f64,
    r: f64,
    c: f64,
    cj: f64,
    amp: f64,
    fr: f64,
    end: f64,
}

impl Rectifier {
    fn solve(self, exact: bool, o: &Options) -> Solution<()> {
        let Rectifier { is, vt, rs, r, c, cj, amp, fr, end } = self;
        let (a, b) = if cj == 0.0 { (1.0, 1.0) } else { (c, cj) };
        let mut p = Problem::new(move |t: f64, u: &[f64], o: &mut [f64]| {
            let i = is * ((u[1] - u[0]) / vt).exp_m1();
            o[0] = (i - u[0] / r) / a;
            o[1] = ((amp * (TAU * fr * t).sin() - u[1]) / rs - i) / b;
            Ok(())
        });
        if cj == 0.0 {
            p.mass = Some(vec![c, 0.0, 0.0, 0.0]);
        }
        if exact {
            p.jacobian = Some(Box::new(move |_, u, j| {
                let g = is / vt * ((u[1] - u[0]) / vt).exp();
                j.copy_from_slice(&[(-g - 1.0 / r) / a, g / a, g / b, (-1.0 / rs - g) / b]);
                Ok(())
            }));
        }
        solve(&mut p, &[0.0, 0.0], &Output::Steps(0.0, end), o).unwrap()
    }
}

/// Runs and `Done`s over the grid, for one pair; panics at a wrong `Done`.
fn grid(pair: Pair, r: f64, a: f64, exact: bool) -> (usize, usize) {
    let (mut runs, mut done, mut wrong) = (0, 0, vec![]);
    for (vt, is) in [(0.025, 1e-14), (0.025, 1e-12), (0.026, 1e-9)] {
        for rs in [1.0, 10.0, 100.0] {
            for (load, c) in [(1e3, 1e-4), (1e4, 1e-6), (1e4, 1e-5)] {
                for cj in [0.0, 1e-11, 1e-9] {
                    for (amp, fr, end) in [(10.0, 50.0, 0.04), (20.0, 50.0, 0.1), (20.0, 1000.0, 0.005)] {
                        let x = Rectifier { is, vt, rs, r: load, c, cj, amp, fr, end };
                        let s = x.solve(exact, &options(pair, r, a));
                        runs += 1;
                        assert!(s.stats.steps < 5000, "{pair:?} {x:?} {:?}", s.stats);
                        if s.status == Status::Done {
                            done += 1;
                            let big = s.y.iter().fold(0.0f64, |m, y| m.max(y.abs()));
                            if big > 1.2 * amp {
                                wrong.push((x, big));
                            }
                        }
                    }
                }
            }
        }
    }
    assert!(wrong.is_empty(), "{pair:?} {r:e} {a:e} exact {exact}: {} of {runs} wrong, first {:?}", wrong.len(), wrong[0]);
    (runs, done)
}

#[test]
fn rectifiers_loose() {
    for pair in PAIRS {
        for exact in [false, true] {
            let (runs, done) = grid(pair, 1e-2, 1e-4, exact);
            println!("{pair:?} loose exact {exact}: {done} of {runs}");
            assert!(done == runs, "{pair:?} exact {exact}: only {done} of {runs} Done");
        }
    }
}

#[test]
fn rectifiers_default() {
    for pair in PAIRS {
        for exact in [false, true] {
            let (runs, done) = grid(pair, 1e-3, 1e-6, exact);
            println!("{pair:?} default exact {exact}: {done} of {runs}");
            assert!(done == runs, "{pair:?} exact {exact}: only {done} of {runs} Done");
        }
    }
}

/// The reviewer's two examples and the one with the exact Jacobian; right ends from SciPy's Radau at 1e-10.
#[test]
fn rectifier_examples() {
    let ode = Rectifier { is: 1e-14, vt: 0.025, rs: 1.0, r: 1e4, c: 1e-6, cj: 1e-9, amp: 20.0, fr: 50.0, end: 0.1 };
    let dae = Rectifier { is: 1e-9, vt: 0.026, rs: 10.0, r: 1e3, c: 1e-4, cj: 0.0, amp: 10.0, fr: 50.0, end: 0.1 };
    let exact = Rectifier { is: 1e-12, vt: 0.025, rs: 1.0, r: 1e4, c: 1e-6, cj: 1e-11, amp: 20.0, fr: 1000.0, end: 0.005 };
    for (x, right) in [(ode, ODE_END), (dae, DAE_END), (exact, EXACT_END)] {
        for pair in PAIRS {
            for (r, a) in [(1e-2, 1e-4), (1e-3, 1e-6), (1e-5, 1e-8)] {
                for j in [false, true] {
                    let s = x.solve(j, &options(pair, r, a));
                    assert_eq!(s.status, Status::Done, "{pair:?} {r:e} {j} {x:?} at {}", s.reached);
                    let y = s.y[s.y.len() - 2];
                    assert!((y - right).abs() <= 30.0 * r * x.amp, "{pair:?} {r:e} {j} {x:?}: {y}, right {right}");
                }
            }
        }
    }
}
const ODE_END: f64 = 4.54976605;
const DAE_END: f64 = 7.93873729;
const EXACT_END: f64 = 18.0592672;

/// Transistor amplifier (Hairer & Wanner, "Solving ODEs II", IV.10 and VI.1: M of rank 5, n = 8).
#[test]
fn amplifier() {
    let run = |pair, r: f64, a: f64| {
        let g = |x: f64| 1e-6 * (x / 0.026).exp_m1();
        let mut p: Problem<()> = Problem::new(move |t: f64, y: &[f64], o: &mut [f64]| {
            let ue = 0.1 * (200.0 * std::f64::consts::PI * t).sin();
            let (a, b) = (g(y[1] - y[2]), g(y[4] - y[5]));
            o[0] = (y[0] - ue) / 1000.0;
            o[1] = y[1] * (2.0 / 9000.0) - 6.0 / 9000.0 + 0.01 * a;
            o[2] = y[2] / 9000.0 - a;
            o[3] = (y[3] - 6.0) / 9000.0 + 0.99 * a;
            o[4] = y[4] * (2.0 / 9000.0) - 6.0 / 9000.0 + 0.01 * b;
            o[5] = y[5] / 9000.0 - b;
            o[6] = (y[6] - 6.0) / 9000.0 + 0.99 * b;
            o[7] = y[7] / 9000.0;
            Ok(())
        });
        let mut m = vec![0.0; 64];
        for (i, j, c) in [(0, 1, 1e-6), (3, 4, 3e-6), (6, 7, 5e-6)] {
            m[i * 8 + i] = -c;
            m[i * 8 + j] = c;
            m[j * 8 + i] = c;
            m[j * 8 + j] = -c;
        }
        m[2 * 8 + 2] = -2e-6;
        m[5 * 8 + 5] = -4e-6;
        p.mass = Some(m);
        let y0 = [0.0, 3.0, 3.0, 6.0, 3.0, 3.0, 6.0, 0.0];
        solve(&mut p, &y0, &Output::Times((0..=40).map(|k| 0.005 * k as f64).collect()), &options(pair, r, a)).unwrap()
    };
    let good = run(Pair::Esdirk54, 1e-8, 1e-9);
    let other = run(Pair::TrBdf2, 1e-7, 1e-8);
    assert!(good.status == Status::Done && other.status == Status::Done, "{:?} {} {:?} {}", good.status, good.reached, other.status, other.reached);
    let off = |s: &Solution<()>| s.y.iter().zip(&good.y).fold(0.0f64, |m, (a, b)| m.max((a - b).abs()));
    assert!(off(&other) < 1e-4, "{}", off(&other));
    for pair in PAIRS {
        for (r, a) in [(1e-3, 1e-3), (1e-3, 1e-6), (1e-5, 1e-8)] {
            let s = run(pair, r, a);
            assert_eq!(s.status, Status::Done, "{pair:?} {r:e} {a:e} at {}", s.reached);
            assert!(off(&s) < 300.0 * r, "{pair:?} {r:e} {a:e}: off by {}", off(&s));
        }
    }
}

/// A' = 1 - kAB, B' = -kAB, Z' = -0.3 kBZ: B is used up at t = 1, then A = t - 1, B = 0.
#[test]
fn titration() {
    for pair in PAIRS {
        for exact in [false, true] {
            for (r, a) in [(1e-2, 1e-4), (1e-3, 1e-6)] {
                for e in 4..=16 {
                    for tf in [2.5, 20.0, 768.0] {
                        let k = 10f64.powf(0.5 * e as f64);
                        let mut p: Problem<()> = Problem::new(move |_: f64, y: &[f64], o: &mut [f64]| {
                            let v = k * y[0] * y[1];
                            o.copy_from_slice(&[1.0 - v, -v, -0.3 * k * y[1] * y[2]]);
                            Ok(())
                        });
                        if exact {
                            p.jacobian = Some(Box::new(move |_, y, j| {
                                let (a, b, c, d) = (-k * y[1], -k * y[0], -0.3 * k * y[2], -0.3 * k * y[1]);
                                j.copy_from_slice(&[a, b, 0.0, a, b, 0.0, 0.0, c, d]);
                                Ok(())
                            }));
                        }
                        let s = solve(&mut p, &[0.0, 1.0, 1.0], &Output::Steps(0.0, tf), &options(pair, r, a)).unwrap();
                        let y = s.y[s.y.len() - 3];
                        assert_eq!(s.status, Status::Done, "{pair:?} {r:e} k {k:e} to {tf}");
                        assert!((y - (tf - 1.0)).abs() < 0.1, "{pair:?} {r:e} k {k:e} to {tf}: {y}");
                    }
                }
            }
        }
    }
}
