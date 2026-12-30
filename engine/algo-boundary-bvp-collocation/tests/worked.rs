//! The worked numbers of the entry, and orders of convergence.
mod common;
use bvp_collocation::*;
use common::{certified, linspace};

type P<'a> = FnProblem<'a, ()>;
fn both(n: usize, rtol: f64) -> [Options; 2] {
    let max_nodes = 100_000;
    [Options { rtol, atol: vec![rtol], max_nodes, ..Options::bvp4c(n) }, Options { rtol, max_nodes, ..Options::solve_bvp() }]
}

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
fn mathieu_eigenvalues() {
    // y'' + (p - 10 cos 2x) y = 0, y'(0) = y'(pi) = 0, y(0) = 1; values from tools/reference.py
    let known = [-5.8000460208515084, 1.8581875415477509, 7.4491097395291778, 11.548832036343401, 17.096581684366048];
    let pi = std::f64::consts::PI;
    for (r, want) in known.iter().enumerate() {
        for o in both(2, 1e-8) {
            let mut c: P = FnProblem::new(
                |x, y, p, _, f| {
                    f[0] = y[1];
                    f[1] = -(p[0] - 10.0 * (2.0 * x).cos()) * y[0];
                    Ok(())
                },
                |a, b, _, g| {
                    g.copy_from_slice(&[a[1], b[1], a[0] - 1.0]);
                    Ok(())
                },
            );
            let guess = Guess::from_fn(linspace(0.0, pi, 20), 2, |x, _, y| {
                let r = r as f64;
                y[0] = (r * x).cos();
                y[1] = -r * (r * x).sin();
            }, vec![want + 0.2]).unwrap();
            let s = solve(&mut c, &guess, &o).unwrap();
            let p = s.p()[0];
            let (m, y) = (s.y().len(), s.y());
            certified(&s, &o, &[y[1], y[m - 1], y[0] - 1.0], 1.1, |x, y, _, f| {
                f[0] = y[1];
                f[1] = -(p - 10.0 * (2.0 * x).cos()) * y[0];
            });
            assert!(known.iter().any(|v| (p - v).abs() < 1e-6), "guess {r}: {p}");
            assert!((p - want).abs() < 1e-6, "guess {r}: {p}");
        }
    }
}

#[test]
fn emden_with_the_singular_term() {
    let end = 0.75f64.sqrt();
    for jac in [false, true] {
        for mut o in both(2, 1e-8) {
            o.singular_term = Some(vec![0.0, 0.0, 0.0, -2.0]);
            let mut c: P = FnProblem::new(
                |_, y, _, _, f| {
                    f[0] = y[1];
                    f[1] = -y[0].powi(5);
                    Ok(())
                },
                |a, b, _, g| {
                    g[0] = a[1];
                    g[1] = b[0] - 0.75f64.sqrt();
                    Ok(())
                },
            );
            if jac {
                c = c.with_rhs_jac(|_, y, _, _, d, _| {
                    d.copy_from_slice(&[0.0, -5.0 * y[0].powi(4), 1.0, 0.0]);
                    Ok(())
                });
            }
            // the documented guess of BVP_SOLVER's example does not satisfy S y(0) = 0
            let s = solve(&mut c, &Guess::constant(linspace(0.0, 1.0, 10), &[end, 1e-4], vec![]).unwrap(), &o).unwrap();
            certified(&s, &o, &[s.y()[1], s.y()[s.y().len() - 2] - end], 1.1, |x, y, _, f| {
                f[0] = y[1];
                // the limit at 0: y'' = -y^5/3
                f[1] = if x == 0.0 { -y[0].powi(5) / 3.0 } else { -y[0].powi(5) - 2.0 * y[1] / x };
            });
            for i in 0..=50 {
                let x = i as f64 / 50.0;
                assert!((s.eval(x, Outside::Refuse).unwrap().0[0] - (1.0 + x * x / 3.0).powf(-0.5)).abs() < 1e-7);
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
fn residual_printed_on_the_bvp4c_page() {
    // y'' + 2/x y' + y/x^4 = 0, y = sin(1/x), RelTol = AbsTol = 0.1, 10 points, guess [1; 1]: "9.794e-02"
    let a = 1.0 / (3.0 * std::f64::consts::PI);
    let run = |weight, norm| {
        let mut c: P = FnProblem::new(
            |x, y, _, _, f| {
                f[0] = y[1];
                f[1] = -2.0 / x * y[1] - y[0] / x.powi(4);
                Ok(())
            },
            |a, b, _, g| {
                g[0] = a[0];
                g[1] = b[0] - 1f64.sin();
                Ok(())
            },
        );
        let o = Options { weight, norm, rtol: 0.1, atol: vec![0.1], ..Options::bvp4c(2) };
        let s = solve(&mut c, &Guess::constant(linspace(a, 1.0, 10), &[1.0, 1.0], vec![]).unwrap(), &o).unwrap();
        assert!(s.converged());
        s.max_residual()
    };
    for (w, n, same) in [(Weight::Max, IntervalNorm::L2, true), (Weight::Max, IntervalNorm::Rms, false), (Weight::OnePlus, IntervalNorm::L2, false), (Weight::OnePlus, IntervalNorm::Rms, false)] {
        let r = run(w, n);
        println!("{w:?} {n:?} {r:.4e}");
        assert_eq!((r - 9.794e-2).abs() < 0.5e-5, same);
    }
}
