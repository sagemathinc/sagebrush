//! The worked numbers of the entry, and orders of convergence.
mod common;
use bvp_collocation::*;
use common::{certified, linspace};

type P<'a> = FnProblem<'a, ()>;
fn both(n: usize, rtol: f64) -> [Options; 2] {
    let max_nodes = 100_000;
    [Options { rtol, atol: vec![rtol], max_nodes, ..Options::bvp4c(n) }, Options { rtol, max_nodes, ..Options::solve_bvp() }]
}

/// Bratu's equation, as on the page of scipy.integrate.solve_bvp, SciPy 1.18.1 (BSD-3-Clause, LICENSE-SCIPY.txt).
fn bratu<'a>() -> P<'a> {
    FnProblem::new(
        |_, y, _, _, f| {
            f[0] = y[1];
            f[1] = -y[0].exp();
            Ok(())
        },
        |a, b, _, g| {
            g[0] = a[0];
            g[1] = b[0];
            Ok(())
        },
    )
}

#[test]
fn bratu_both_solutions() {
    // tools/reference.py
    for (start, t, mid) in [(0.0, 1.5171645990507544, 0.1405392144004718), (3.0, 10.938702772122107, 4.0914672461892603)] {
        for o in both(2, 1e-9) {
            let mut c = bratu();
            let s = solve(&mut c, &Guess::constant(linspace(0.0, 1.0, 5), &[start, 0.0], vec![]).unwrap(), &o).unwrap();
            certified(&s, &o, &[s.y()[0], s.y()[s.y().len() - 2]], 1.1, |_, y, _, f| {
                f[0] = y[1];
                f[1] = -y[0].exp();
            });
            assert!((s.eval(0.5, Outside::Refuse).unwrap().0[0] - mid).abs() < 1e-7);
            for i in 0..=100 {
                let x = i as f64 / 100.0;
                let want = -2.0 * (((x - 0.5) * t / 2.0).cosh() / (t / 4.0).cosh()).ln();
                assert!((s.eval(x, Outside::Refuse).unwrap().0[0] - want).abs() < 1e-7, "{x}");
            }
        }
    }
}

#[test]
fn eigenvalues_known_exactly() {
    // y'' + p y/(1 + x)^2 = 0, y(0) = y(1) = 0, y'(0) = 1: y = sqrt(1 + x) sin(w ln(1 + x))/w, w = k pi/ln 2, p = 1/4 + w^2
    let w = |k: usize| k as f64 * std::f64::consts::PI / std::f64::consts::LN_2;
    let known: Vec<f64> = (1..=5).map(|k| 0.25 + w(k) * w(k)).collect();
    for (r, want) in known.iter().enumerate() {
        for o in both(2, 1e-8) {
            let mut c: P = FnProblem::new(
                |x, y, p, _, f| {
                    f[0] = y[1];
                    f[1] = -p[0] * y[0] / ((1.0 + x) * (1.0 + x));
                    Ok(())
                },
                |a, b, _, g| {
                    g.copy_from_slice(&[a[0], b[0], a[1] - 1.0]);
                    Ok(())
                },
            );
            let guess = Guess::from_fn(linspace(0.0, 1.0, 20), 2, |x, _, y| {
                let c = (r + 1) as f64 * std::f64::consts::PI;
                y[0] = (c * x).sin() / c;
                y[1] = (c * x).cos();
            }, vec![want + 0.2]).unwrap();
            let s = solve(&mut c, &guess, &o).unwrap();
            let p = s.p()[0];
            let (m, y) = (s.y().len(), s.y());
            certified(&s, &o, &[y[0], y[m - 2], y[1] - 1.0], 1.1, |x, y, _, f| {
                f[0] = y[1];
                f[1] = -p * y[0] / ((1.0 + x) * (1.0 + x));
            });
            assert!(known.iter().any(|v| (p - v).abs() < 1e-6), "guess {r}: {p}");
            assert!((p - want).abs() < 1e-6, "guess {r}: {p}");
        }
    }
}

#[test]
fn with_the_singular_term() {
    // y = 1/(1 + x^2) solves y'' + 2 y'/x = 2 y^2 - 8 y^3, on [0, 1/2]
    let end = 0.8;
    for jac in [false, true] {
        for mut o in both(2, 1e-8) {
            o.singular_term = Some(vec![0.0, 0.0, 0.0, -2.0]);
            let mut c: P = FnProblem::new(
                |_, y, _, _, f| {
                    f[0] = y[1];
                    f[1] = 2.0 * y[0].powi(2) - 8.0 * y[0].powi(3);
                    Ok(())
                },
                |a, b, _, g| {
                    g[0] = a[1];
                    g[1] = b[0] - 0.8;
                    Ok(())
                },
            );
            if jac {
                c = c.with_rhs_jac(|_, y, _, _, d, _| {
                    d.copy_from_slice(&[0.0, 4.0 * y[0] - 24.0 * y[0].powi(2), 1.0, 0.0]);
                    Ok(())
                });
            }
            // the guess does not satisfy S y(0) = 0
            let s = solve(&mut c, &Guess::constant(linspace(0.0, 0.5, 12), &[0.9, 0.05], vec![]).unwrap(), &o).unwrap();
            certified(&s, &o, &[s.y()[1], s.y()[s.y().len() - 2] - end], 1.1, |x, y, _, f| {
                f[0] = y[1];
                // the limit at 0: a third of the right side
                let g = 2.0 * y[0].powi(2) - 8.0 * y[0].powi(3);
                f[1] = if x == 0.0 { g / 3.0 } else { g - 2.0 * y[1] / x };
            });
            for i in 0..=50 {
                let x = i as f64 / 100.0;
                assert!((s.eval(x, Outside::Refuse).unwrap().0[0] - 1.0 / (1.0 + x * x)).abs() < 1e-7);
            }
            assert_eq!(s.counters.jac_points > 0, jac);
        }
    }
}

/// The discrete solution of y'' = y, y(0) = 1, y(1) = e on m intervals.
fn uniform(m: usize, o: &Options) -> Solution {
    let mut c: P = FnProblem::new(
        |_, y, _, _, f| {
            f[0] = y[1];
            f[1] = y[0];
            Ok(())
        },
        |a, b, _, g| {
            g[0] = a[0] - 1.0;
            g[1] = b[0] - 1f64.exp();
            Ok(())
        },
    );
    solve(&mut c, &Guess::constant(linspace(0.0, 1.0, m + 1), &[1.0, 1.0], vec![]).unwrap(), o).unwrap()
}

#[test]
fn orders_on_uniform_meshes() {
    // max_nodes = 0 forbids any refinement; the tiny tolerance makes Newton go to rounding level
    let o = Options { rtol: 1e-13, max_nodes: 0, ..Options::solve_bvp() };
    let l2 = Options { atol: vec![1e-13], norm: IntervalNorm::L2, ..o.clone() };
    let error = |s: &Solution| (0..=1000).map(|i| i as f64 / 1000.0).fold(0.0f64, |e, x| e.max((s.eval(x, Outside::Refuse).unwrap().0[0] - x.exp()).abs()));
    let (mut e, mut r, mut l) = (Vec::new(), Vec::new(), Vec::new());
    for m in [8, 16, 32, 64] {
        let s = uniform(m, &o);
        assert_eq!((s.status, s.x().len()), (Status::MeshLimit, m + 1));
        e.push(error(&s));
        r.push(s.max_residual());
        l.push(uniform(m, &l2).max_residual());
    }
    for (v, order) in [(&e, 4.0), (&r, 3.0), (&l, 3.5)] {
        for w in v.windows(2) {
            assert!(((w[0] / w[1]).log2() - order).abs() < 0.12, "{v:?}: wanted order {order}");
        }
    }
}

#[test]
fn boundary_layers() {
    // eps y'' = y, y(0) = 1, y(1) = 1
    for e in [1e-2f64, 1e-3, 1e-4, 1e-5, 1e-6] {
        for o in both(2, 1e-6) {
            let mut c: P = FnProblem::new(
                move |_, y, _, _, f| {
                    f[0] = y[1];
                    f[1] = y[0] / e;
                    Ok(())
                },
                |a, b, _, g| {
                    g[0] = a[0] - 1.0;
                    g[1] = b[0] - 1.0;
                    Ok(())
                },
            );
            let s = solve(&mut c, &Guess::constant(linspace(0.0, 1.0, 10), &[0.0, 0.0], vec![]).unwrap(), &o).unwrap();
            certified(&s, &o, &[s.y()[0] - 1.0, s.y()[s.y().len() - 2] - 1.0], 1.2, |_, y, _, f| {
                f[0] = y[1];
                f[1] = y[0] / e;
            });
            let d = e.sqrt();
            let mut worst = 0.0f64;
            for i in 0..=2000 {
                let x = (i as f64 / 2000.0).powi(4) * 0.5;
                let want = ((-x / d).exp() + ((x - 1.0) / d).exp()) / (1.0 + (-1.0 / d).exp());
                worst = worst.max((s.eval(x, Outside::Refuse).unwrap().0[0] - want).abs());
            }
            println!("eps {e:e} {:?}: {} nodes, {} meshes, {} points, error {worst:.1e}", o.weight, s.x().len(), s.counters.meshes, s.counters.rhs_points);
            assert!(worst < 1e-4);
        }
    }
}

#[test]
fn a_moved_node_is_refused() {
    // the entry's broken output: one node of a converged solution moved by 1e-3, with the slope as it was and recomputed
    use bvp_check::{certify, Claim, Refused};
    for o in both(2, 1e-6) {
        let s = solve(&mut bratu(), &Guess::constant(linspace(0.0, 1.0, 5), &[0.0, 0.0], vec![]).unwrap(), &o).unwrap();
        let floor = [1.0, 1.0];
        let run = |y: &[f64], yp: &[f64]| {
            let c = Claim { x: s.x(), y, yp, n: 2, g: &[y[0], y[y.len() - 2]], k: 0, rtol: 1e-6, bc_tol: 1e-6, floor: (o.weight == Weight::Max).then_some(&floor[..]) };
            certify(&c, 1.1, |_, y, _, f| {
                f[0] = y[1];
                f[1] = -y[0].exp();
            })
        };
        assert!(run(s.y(), s.yp()).is_ok());
        for node in 0..s.x().len() {
            for c in 0..2 {
                let (mut y, mut yp) = (s.y().to_vec(), s.yp().to_vec());
                y[2 * node + c] += 1e-3;
                assert!(matches!(run(&y, &yp), Err(Refused::Slope(_) | Refused::Boundary(_))));
                yp[2 * node] = y[2 * node + 1];
                yp[2 * node + 1] = -y[2 * node].exp();
                assert!(matches!(run(&y, &yp), Err(Refused::Residual(..) | Refused::Boundary(_))));
            }
        }
    }
}

#[test]
fn the_reported_residual_is_the_one_that_was_asked_for() {
    // y'' = -y'/2 - 17/16 y, y = exp(-x/4) cos x on [0, 3]. The residual of the returned cubics is integrated here again, by the midpoint
    // rule with 2000 points for each interval, with each of the two weights and norms: the reported one is near its own only.
    let f = |y: [f64; 2]| [y[1], -17.0 / 16.0 * y[0] - 0.5 * y[1]];
    let integral = |s: &Solution, weight: Weight, norm: IntervalNorm| {
        (1..s.x().len())
            .map(|i| {
                let h = s.x()[i] - s.x()[i - 1];
                let at = |v: &[f64], j: usize| (v[2 * i - 2 + j], v[2 * i + j]);
                let sum: f64 = (0..2000)
                    .map(|k| {
                        let t = (k as f64 + 0.5) / 2000.0;
                        let (mut y, mut slope) = ([0.0; 2], [0.0; 2]);
                        for j in 0..2 {
                            let ((a, b), (c, d)) = (at(s.y(), j), at(s.yp(), j));
                            y[j] = a + t * (h * c + t * (3.0 * (b - a) - h * (2.0 * c + d) + t * (2.0 * (a - b) + h * (c + d))));
                            slope[j] = c + t * (2.0 * (3.0 * (b - a) / h - 2.0 * c - d) + 3.0 * t * (2.0 * (a - b) / h + c + d));
                        }
                        let f = f(y);
                        (0..2).map(|j| ((slope[j] - f[j]) / if weight == Weight::Max { f[j].abs().max(1.0) } else { 1.0 + f[j].abs() }).powi(2)).sum::<f64>()
                    })
                    .sum();
                (sum / 2000.0 * if norm == IntervalNorm::L2 { h } else { 1.0 }).sqrt()
            })
            .fold(0.0, f64::max)
    };
    let kinds = [(Weight::Max, IntervalNorm::L2), (Weight::Max, IntervalNorm::Rms), (Weight::OnePlus, IntervalNorm::L2), (Weight::OnePlus, IntervalNorm::Rms)];
    for (weight, norm) in kinds {
        let mut c: P = FnProblem::new(
            |_, y, _, _, out| {
                out.copy_from_slice(&f([y[0], y[1]]));
                Ok(())
            },
            |a, b, _, g| {
                g[0] = a[0] - 1.0;
                g[1] = b[0] - (-0.75f64).exp() * 3f64.cos();
                Ok(())
            },
        );
        let o = Options { weight, norm, rtol: 1e-3, atol: vec![1e-3], ..Options::bvp4c(2) };
        let s = solve(&mut c, &Guess::constant(linspace(0.0, 3.0, 12), &[0.0, 1.0], vec![]).unwrap(), &o).unwrap();
        assert!(s.converged());
        for (w, n) in kinds {
            let ratio = s.max_residual() / integral(&s, w, n);
            println!("{weight:?} {norm:?}, integrated as {w:?} {n:?}: {ratio:.3}");
            assert_eq!((ratio - 1.0).abs() < 0.1, (w, n) == (weight, norm));
        }
    }
}
