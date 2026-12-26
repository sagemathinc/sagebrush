//! Growing modes that the error estimate can't see (SPEC.md, "Growth"): a step past them ends on the
//! wrong branch with a small estimate. Right answers: closed forms, conserved sums, or SciPy's LSODA and
//! Radau (rtol 1e-9 and 1e-8, atol 1e-25, which agree to all digits given).
mod common;
use common::*;
use common::solve;
use ode_rosenbrock::*;

type Out = Result<Solution, Error<std::convert::Infallible>>;

fn go(m: Method, tf: f64, y0: &[f64], o: &Options, f: impl FnMut(f64, &[f64], &mut [f64])) -> Out {
    solve(&mut Fun(f), m, 0.0, tf, y0, o)
}

/// Acid A flows in at rate 1 and eats the base B at once; B destroys an indicator Z. A - B = t - 1.
/// The wrong branch is A = 0, B = 1 - t, with two growing real modes.
#[test]
fn titration_with_indicator() {
    for m in METHODS {
        for (k, tf) in [(1e7, 5.0), (1e7, 20.0), (1e7, 100.0), (1e3, 7.0), (1e5, 40.0), (1e9, 300.0), (1e8, 2.5)] {
            let f = |_: f64, y: &[f64], o: &mut [f64]| {
                let v = k * y[0] * y[1];
                o.copy_from_slice(&[1.0 - v, -v, -0.3 * k * y[1] * y[2]]);
            };
            let j = |_: f64, y: &[f64], o: &mut [f64]| {
                let (a, b) = (k * y[0], k * y[1]);
                o.copy_from_slice(&[-b, -a, 0.0, -b, -a, 0.0, 0.0, -0.3 * k * y[2], -0.3 * b]);
            };
            let o = Options::default();
            for s in [go(m, tf, &[0.0, 1.0, 1.0], &o, f), solve(&mut FunJac(f, j), m, 0.0, tf, &[0.0, 1.0, 1.0], &o)] {
                let y = s.unwrap().y_end;
                assert!((y[0] - (tf - 1.0)).abs() < 2e-3 * tf && y[1].abs() < 1e-3, "{m:?} {k:e} {tf} {y:?}");
            }
        }
    }
}

/// Two titrations side by side, alone (all eigenvalues) and beside a stiff heat equation (n = 60, Arnoldi).
#[test]
fn two_titrations() {
    for m in METHODS {
        for n in [4, 60] {
            for (k, tf) in [(1e7, 5.0), (1e7, 20.0), (3e6, 2.5), (1e9, 12.0), (1e9, 1.5 * 2f64.powf(5.25)), (10f64.powf(7.75), 96.0)] {
                let f = |_: f64, y: &[f64], o: &mut [f64]| {
                    for (q, k) in [k, 0.3 * k].into_iter().enumerate() {
                        let v = k * y[2 * q] * y[2 * q + 1];
                        (o[2 * q], o[2 * q + 1]) = (1.0 - v, -v);
                    }
                    for i in 4..n {
                        let at = |i: usize| if i > 3 && i < n { y[i] } else { 0.0 };
                        o[i] = 3e3 * (at(i - 1) - 2.0 * y[i] + at(i + 1)) + 1.0;
                    }
                };
                let y0: Vec<f64> = (0..n).map(|i| if i == 1 || i == 3 { 1.0 } else { 0.0 }).collect();
                let y = go(m, tf, &y0, &Options::default(), f).unwrap().y_end;
                for q in [0, 2] {
                    assert!((y[q] - (tf - 1.0)).abs() < 2e-3 * tf && y[q + 1].abs() < 1e-3, "{m:?} {n} {k:e} {tf} {:?}", &y[..4]);
                }
            }
        }
    }
}

/// Mass action: a_i + a_j -> a_k + a_l, or a_i -> a_k if j = i.
fn kinetics(r: Vec<[usize; 4]>, k: Vec<f64>) -> impl Fn(f64, &[f64], &mut [f64]) {
    move |_, y, o| {
        for ([a, b, c, d], k) in r.iter().copied().zip(&k) {
            let v = k * y[a] * if a == b { 1.0 } else { y[b] };
            o[a] -= v;
            o[c] += v;
            if a != b {
                o[b] -= v;
                o[d] += v;
            }
        }
    }
}

/// The generator of the two populations: seed, sizes, exponents of the rate constants, starts.
fn network(seed: u64, second: bool) -> (Vec<[usize; 4]>, Vec<f64>, Vec<f64>, f64) {
    let mut r = Rng(if second { seed.wrapping_mul(7919) ^ 0x5555 } else { seed });
    let n = 3 + ((if second { 6.0 } else { 4.0 }) * r.u()) as usize;
    let mut pick = || (r.u() * n as f64) as usize;
    let q = (0..2 * n).map(|_| [pick(), pick(), pick(), pick()]).collect::<Vec<_>>();
    let k = q.iter().map(|_| 10f64.powf(if second { -3.0 + 10.0 * r.u() } else { -4.0 + 12.0 * r.u() })).collect();
    let y0 = (0..n).map(|_| if second { 10f64.powf(-2.0 * r.u()) } else if r.u() < 0.4 { 0.0 } else { r.u() }).collect();
    (q, k, y0, 10f64.powf(-2.0 + 6.0 * r.u()))
}

#[test]
fn random_kinetics() {
    let cases: [(u64, bool, &[f64]); 3] = [
        (90, true, &[0.0, 8.34834e-2, 0.0, 0.0, 1.121488e-2, 0.0, 0.0, 1.50491]),
        (1214, false, &[0.5261741, 0.5611428, 0.0, 1.01027e-8, 0.9340832]),
        (3715, false, &[0.0, 0.0, 0.3686538, 0.0, 0.0, 0.4449312]),
    ];
    for (seed, second, want) in cases {
        let (q, k, y0, tf) = network(seed, second);
        let f = kinetics(q, k);
        for m in METHODS {
            for (rtol, atol) in [(1e-3, 1e-6), (1e-4, 1e-8), (1e-6, 1e-10)] {
                let o = Options { rtol, atol: Tol::Scalar(atol), ..Options::default() };
                let y = go(m, tf, &y0, &o, &f).unwrap().y_end;
                let off = y.iter().zip(want).map(|(a, b)| (a - b).abs()).fold(0.0, f64::max);
                assert!(off < 100.0 * rtol, "{seed} {m:?} {rtol:e} {y:?}");
            }
        }
    }
    // Seed 571 is not cured (SPEC.md, "Known limits"): the sign of an amount far below atol decides. The
    // wrong answers have large negative amounts.
    let (q, k, y0, tf) = network(571, true);
    let f = kinetics(q, k);
    for m in METHODS {
        for (rtol, atol) in [(1e-3, 1e-6), (1e-4, 1e-8), (1e-6, 1e-10)] {
            if let Ok(s) = go(m, tf, &y0, &Options { rtol, atol: Tol::Scalar(atol), ..Options::default() }, &f) {
                let right = (s.y_end[1] - 0.0248827).abs() < 0.01 && (s.y_end[5] - 0.96737).abs() < 0.01;
                println!("571 {m:?} {rtol:e}: {right} {:?}", s.y_end);
                assert!(right || s.y_end.iter().any(|y| *y < -1.0));
            }
        }
    }
}

/// One growing mode, h gamma lambda just below the pole of R: R(z) < 0 there, and the sign was lost.
#[test]
fn sign_of_a_small_start() {
    for m in METHODS {
        for k in [1.0, 2.0, 10.0] {
            for y0 in [1e-8, 1e-9, 1e-10] {
                for tf in [30.0, 40.0, 50.0, 100.0] {
                    let y = go(m, tf, &[y0], &Options::default(), |_, y, o| o[0] = k * (y[0] - y[0].powi(3))).unwrap().y_end;
                    assert!((y[0] - 1.0).abs() < 2e-3, "{m:?} {k} {y0:e} {tf} {y:?}");
                }
            }
        }
        // logistic growth
        let y = go(m, 60.0, &[1e-9], &Options::default(), |_, y, o| o[0] = y[0] * (1.0 - y[0])).unwrap().y_end;
        assert!((y[0] - 1.0).abs() < 2e-3);
        // the mode begins to grow in the middle of a long step
        let y = go(m, 100.0, &[1e-8], &Options::default(), |t, y, o| o[0] = if t < 41.7 { 0.0 } else { 30.0 * (y[0] - y[0].powi(3)) }).unwrap().y_end;
        assert!((y[0] - 1.0).abs() < 2e-3, "{m:?} {y:?}");
    }
}

/// ln(y / y0) = rate t to 10 % (complex pairs: 20 %) for growth far below atol, WITH the sign.
#[test]
fn rate_of_growth() {
    let near = |m: Method, y: f64, y0: f64, t: f64| {
        assert!(y / y0 > 0.0 && ((y / y0).ln() / t - 1.0).abs() < 0.1, "{m:?} {y:e} {y0:e} {t}");
    };
    let d = Options::default();
    for m in METHODS {
        for y0 in [1e-10, -1e-10, 1e-20, 1e-30, -1e-30] {
            near(m, go(m, 1.0, &[y0], &d, |_, y, o| o[0] = 100.0 * y[0]).unwrap().y_end[0], y0, 100.0);
            // integrating backwards
            near(m, solve(&mut Fun(|_, y: &[f64], o: &mut [f64]| o[0] = -100.0 * y[0]), m, 1.0, 0.0, &[y0], &d).unwrap().y_end[0], y0, 100.0);
            // two equal modes: the determinant is positive
            let y = go(m, 1.0, &[y0, -y0], &d, |_, y, o| (o[0], o[1]) = (100.0 * y[0], 100.0 * y[1])).unwrap().y_end;
            near(m, y[0], y0, 100.0);
            near(m, y[1], -y0, 100.0);
            // a pair 100 +- 100 i
            let y = go(m, 1.0, &[y0, 0.0], &d, |_, y, o| (o[0], o[1]) = (100.0 * (y[0] + y[1]), 100.0 * (y[1] - y[0]))).unwrap().y_end;
            assert!(((y[0].hypot(y[1]) / y0.abs()).ln() / 100.0 - 1.0).abs() < 0.2, "{m:?} {y:?} {y0:e}");
        }
        for y0 in [1e-10, -1e-10] {
            // M y' = f with modes 100 and -1e6, det M < 0; the grown mode stays small enough that its
            // rounding does not disturb the stiff one by more than atol
            let o = Options { mass: Some(vec![1.0, 2.0, 3.0, 4.0]), ..d.clone() };
            let y = go(m, 0.3, &[y0, 0.0], &o, |_, y, o| {
                let (a, b) = (100.0 * y[0], -1e6 * y[1]);
                (o[0], o[1]) = (a + 2.0 * b, 3.0 * a + 4.0 * b);
            }).unwrap().y_end;
            near(m, y[0], y0, 30.0);
        }
        // van der Pol's oscillator from the unstable equilibrium: the cycle is reached
        let s = go(m, 100.0, &[1e-8, 0.0], &d, |_, y, o| (o[0], o[1]) = (y[1], (1.0 - y[0] * y[0]) * y[1] - y[0])).unwrap();
        let top = s.t.iter().zip(&s.y).filter(|(t, _)| **t > 80.0).map(|(_, y)| y[0].abs()).fold(0.0, f64::max);
        assert!(top > 1.8 && top < 2.1, "{m:?} {top}");
    }
}

/// n = 60, a full matrix 1 - 2 v v^T times decays up to 1e6 and hidden growth: Arnoldi's method finds it.
#[test]
fn hidden_in_a_large_system() {
    let n = 60;
    for m in METHODS {
        for seed in 0..4 {
            for with_mass in [false, true] {
                let mut r = Rng(seed);
                let rate = 10f64.powf(4.0 * r.u());
                let d: Vec<f64> = (0..n).map(|i| if i < 2 { rate * (1.0 - 0.1 * i as f64) } else { -10f64.powf(-2.0 + 8.0 * r.u()) }).collect();
                let v: Vec<f64> = (0..n).map(|_| r.s(1.0)).collect();
                let q = v.iter().map(|x| x * x).sum::<f64>();
                let flip = |x: &[f64]| {
                    let p = 2.0 * x.iter().zip(&v).map(|(a, b)| a * b).sum::<f64>() / q;
                    x.iter().zip(&v).map(|(a, b)| a - p * b).collect::<Vec<f64>>()
                };
                // row i of M y' = f is multiplied by i + 1
                let unit = |i: usize| if with_mass { (i + 1) as f64 } else { 1.0 };
                let f = |_: f64, y: &[f64], o: &mut [f64]| {
                    let w: Vec<f64> = flip(y).iter().zip(&d).map(|(a, b)| a * b).collect();
                    o.iter_mut().zip(flip(&w)).enumerate().for_each(|(i, (o, w))| *o = unit(i) * w);
                };
                let j = |_: f64, _: &[f64], o: &mut [f64]| {
                    for c in 0..n {
                        let mut e = vec![0.0; n];
                        e[c] = 1.0;
                        let w: Vec<f64> = flip(&e).iter().zip(&d).map(|(a, b)| a * b).collect();
                        flip(&w).into_iter().enumerate().for_each(|(i, x)| o[i * n + c] = unit(i) * x);
                    }
                };
                let z: Vec<f64> = (0..n).map(|i| if i < 2 { 1e-12 } else { 0.5 }).collect();
                let mass = with_mass.then(|| (0..n * n).map(|k| if k / n == k % n { unit(k / n) } else { 0.0 }).collect());
                let o = Options { autonomous: true, mass, max_steps: Some(3000), ..Options::default() };
                let s = solve(&mut FunJac(f, j), m, 0.0, 40.0 / rate, &flip(&z), &o).unwrap();
                let y = flip(&s.y_end);
                for i in 0..2 {
                    let grown = (y[i] / 1e-12).ln() / (40.0 * d[i] / rate);
                    assert!((grown - 1.0).abs() < 0.1, "{m:?} {seed} {with_mass} {i} {grown}");
                }
            }
        }
    }
}

/// Steps are not made shorter where nothing grows, nor by the eigenvalue 0 of a conserved sum.
#[test]
fn no_false_alarm() {
    for m in METHODS {
        for given in [false, true] {
            let f = |_: f64, y: &[f64], o: &mut [f64]| {
                o[0] = -0.04 * y[0] + 1e4 * y[1] * y[2];
                o[2] = 3e7 * y[1] * y[1];
                o[1] = -o[0] - o[2];
            };
            let o = Options { rtol: 1e-4, atol: Tol::Vector(vec![1e-8, 1e-12, 1e-8]), ..Options::default() };
            let s = if given {
                let j = |_: f64, y: &[f64], j: &mut [f64]| {
                    let (a, b, c) = (1e4 * y[2], 1e4 * y[1], 6e7 * y[1]);
                    j.copy_from_slice(&[-0.04, a, b, 0.04, -a - c, -b, 0.0, c, 0.0]);
                };
                solve(&mut FunJac(f, j), m, 0.0, 4e10, &[1.0, 0.0, 0.0], &o)
            } else {
                go(m, 4e10, &[1.0, 0.0, 0.0], &o, f)
            }
            .unwrap();
            assert_eq!((s.stats.limited, s.stats.failed), (0, 0), "{m:?} {given}");
            assert!((s.y_end[0] / 5.208e-8 - 1.0).abs() < 0.05);
        }
        // a chain of diffusing cells with a conserved sum, n = 50
        let n = 50;
        let y0: Vec<f64> = (0..n).map(|i| i as f64 / n as f64).collect();
        let s = go(m, 1e6, &y0, &Options::default(), |_, y, o| {
            for i in 0..n {
                o[i] = 1e3 * (y[i.max(1) - 1] - 2.0 * y[i] + y[(i + 1).min(n - 1)]);
            }
        }).unwrap();
        assert_eq!((s.stats.limited, s.stats.failed), (0, 0), "{m:?}");
        assert!(s.y_end.iter().all(|y| (y - 0.49).abs() < 0.01));
    }
}

/// A species that is absent and made only from itself stays exactly 0, though its mode is unstable, and
/// costs no steps: 2 X + A -> 3 X, X + A -> 2 X beside stiff reactions of A, B, C, in every order of the species.
#[test]
fn absent_species() {
    for m in METHODS {
        for turn in [[0, 1, 2, 3], [3, 1, 2, 0], [1, 3, 0, 2], [2, 0, 3, 1]] {
            let f = |_: f64, y: &[f64], o: &mut [f64]| {
                let [a, b, c, x] = turn.map(|i| y[i]);
                let (u, v, w) = (3e4 * a - 1e3 * b, 7e7 * b * c, 1e5 * x * a + 2e5 * x * x * a + 3e6 * x * b);
                for (i, d) in turn.into_iter().zip([v - u - w, u - v, -0.1 * c, w]) {
                    o[i] = d;
                }
            };
            let mut y0 = [0.0; 4];
            (y0[turn[0]], y0[turn[1]], y0[turn[2]]) = (0.7, 0.1, 0.3);
            let s = go(m, 1e3, &y0, &Options::default(), f).unwrap();
            assert!(s.y.iter().all(|y| y[turn[3]] == 0.0), "{m:?} {turn:?} {:?}", s.y_end);
            assert!((s.y_end[turn[0]] + s.y_end[turn[1]] - 0.8).abs() < 1e-3 && s.stats.limited == 0, "{:?}", s.stats);
        }
    }
}

/// Growth at a rate near 1 in the slow variable of exchanges at the rate K, from 1e-10 to 1e-7. In a Jacobian by
/// differences the rate is far below the errors of the entries; pairs and equal modes too. The end is known.
#[test]
fn slow_growth_beside_fast_exchange() {
    let near = |x: f64, name: &str, m: Method, k: f64, y0: f64, s: &Solution| {
        assert!((x - 1.0).abs() < 0.02, "{name} {m:?} K {k:e} y0 {y0:e} {:?} {:?}", s.y_end, s.stats);
    };
    for m in METHODS {
        for k in [3e2, 1e4, 1e6, 3e7, 1e9, 1e10, 1e12, 1e13] {
            for y0 in [1e-7, 1e-8, 1e-10] {
                let run = |n: usize, f: &dyn Fn(&[f64], &mut [f64])| go(m, 100.0, &vec![y0; n], &Options::default(), |_, y, o| f(y, o)).unwrap();
                // r' = r - r^3, angle' = 1 on the slow manifold
                let s = run(3, &|y, o| {
                    let (q, e) = (y[0] * y[0] + y[1] * y[1], k * (y[2] - y[0]));
                    o.copy_from_slice(&[2.0 * (y[0] - y[1] - y[0] * q) + e, y[0] + y[1] - y[1] * q, -e]);
                });
                near(s.y_end[0].hypot(s.y_end[1]), "spiral", m, k, y0, &s);
                let s = run(2, &|y, o| {
                    let e = k * (y[1] - y[0]);
                    o.copy_from_slice(&[y[0] - y[0].powi(3) + e, -e]);
                });
                near(s.y_end[0], "bistable", m, k, y0, &s);
                let s = solve(&mut Fun(|_: f64, y: &[f64], o: &mut [f64]| {
                    let e = k * (y[1] - y[0]);
                    (o[0], o[1]) = (y[0].powi(3) - y[0] - e, e);
                }), m, 100.0, 0.0, &[y0, y0], &Options::default()).unwrap();
                near(s.y_end[0], "bistable, backwards", m, k, y0, &s);
                // the same with an equilibrium at x : z = 3 : 10
                let s = go(m, 200.0, &[y0, y0], &Options::default(), |_, y, o| {
                    let e = k * (y[0] - 0.3 * y[1]);
                    (o[0], o[1]) = (y[0] - y[0].powi(3) - e, e);
                }).unwrap();
                near(s.y_end[0], "bistable 3:10", m, k, y0, &s);
                let s = run(3, &|y, o| {
                    let (a, b, u) = (k * (0.5 * y[2] - y[0]), k * (0.5 * y[2] - y[1]), 1.0 - y[0] - y[1]);
                    o.copy_from_slice(&[y[0] * u + a, y[1] * u + b, k * (y[0] + y[1] - y[2])]);
                });
                near(s.y_end[0] + s.y_end[1], "two strains", m, k, y0, &s);
                // X <=> Y at K, X + A -> 2 X beside A = 1
                let s = go(m, 100.0, &[y0, y0, 1.0], &Options::default(), |_, y, o| {
                    let (e, v) = (k * (y[0] - y[1]), y[0] * y[2]);
                    o.copy_from_slice(&[v - e, e, -v]);
                }).unwrap();
                near(2.0 * s.y_end[0], "autocatalyst", m, k, y0, &s);
            }
        }
    }
}

/// Heat, advection and a bistable reaction with the mass matrix of finite elements: a proof without
/// eigenvalues suffices while nothing grows fast, and growth from 1e-9 is followed.
#[test]
fn finite_elements() {
    for m in METHODS {
        for n in [12usize, 45] {
            let mass: Vec<f64> = (0..n * n).map(|q| match (q / n).abs_diff(q % n) { 0 => 4.0 / 6.0, 1 => 1.0 / 6.0, _ => 0.0 }).collect();
            let run = |rate: f64, size: f64, tf: f64| {
                // the ends are insulated: rows of M y' = f sum up to the rows of M
                let mut mass = mass.clone();
                (mass[0], mass[n * n - 1]) = (5.0 / 6.0, 5.0 / 6.0);
                let y0: Vec<f64> = (0..n).map(|i| size * (1.0 + 0.5 * (i as f64).sin())).collect();
                let o = Options { mass: Some(mass), ..Options::default() };
                go(m, tf, &y0, &o, |_, y, o| {
                    let at = |i: usize, d: isize| y[i.saturating_add_signed(d).min(n - 1)];
                    let g = |x: f64| rate * (x - x * x * x);
                    for i in 0..n {
                        o[i] = 1e3 * (at(i, -1) - 2.0 * y[i] + at(i, 1)) + (g(at(i, -1)) + 4.0 * g(y[i]) + g(at(i, 1))) / 6.0;
                    }
                }).unwrap()
            };
            let s = run(0.0, 0.5, 5.0);
            assert_eq!((s.stats.spectra, s.stats.limited, s.stats.failed), (0, 0, 0), "{m:?} {n}");
            let s = run(1.0, 1e-9, 60.0);
            assert!(s.y_end.iter().all(|y| (y - 1.0).abs() < 0.01) && s.stats.limited + s.stats.failed > 0, "{m:?} {n} {:?}", s.y_end);
        }
    }
}

/// Where the rates K are so fast that the sign of a slow mode can't be told at all, the doubt costs 1000 steps at most; and
/// eigenvalues are not computed again while f_y stays the same.
#[test]
fn doubt_has_a_price_limit() {
    for m in METHODS {
        for given in [false, true] {
            let f = |_: f64, y: &[f64], o: &mut [f64]| {
                let (u, v) = (1e6 * y[0] - 1.3e6 * y[1], 1e2 * y[1] - 0.7e2 * y[2]);
                o.copy_from_slice(&[-u, u - v, v]);
            };
            let j = |_: f64, _: &[f64], j: &mut [f64]| j.copy_from_slice(&[-1e6, 1.3e6, 0.0, 1e6, -1.3e6 - 1e2, 0.7e2, 0.0, 1e2, -0.7e2]);
            let o = Options::default();
            let s = if given { solve(&mut FunJac(f, j), m, 0.0, 1e14, &[1.0, 0.2, 0.0], &o) } else { go(m, 1e14, &[1.0, 0.2, 0.0], &o, f) }.unwrap();
            assert!(s.stats.steps < 1100 && (s.y_end.iter().sum::<f64>() - 1.2).abs() < 1e-3, "{m:?} {:?} {:?}", s.y_end, s.stats);
        }
        let s = solve(&mut FunJac(|_: f64, y: &[f64], o: &mut [f64]| (o[0], o[1]) = (y[1], y[0]), |_: f64, _: &[f64], j: &mut [f64]| j.copy_from_slice(&[0.0, 1.0, 1.0, 0.0])), m, 0.0, 100.0, &[1e-60; 2], &Options::default()).unwrap();
        assert!(s.stats.limited > 20 && s.stats.spectra < 8, "{:?}", s.stats);
    }
}

/// p U <=> V with the rate K (g(U) - V), nonlinear, beside the autocatalyst U + A -> 2 A from below atol, in a stirred tank.
/// The end is U = 0.1, A = 0.9. Steps are not spent on doubt.
#[test]
fn growth_beside_a_nonlinear_fast_reaction() {
    type Law = fn(f64) -> f64;
    let laws: [(f64, Law); 6] = [(2.0, |u| u * u), (3.0, |u| u * u * u), (4.0, |u| u.powi(4)), (6.0, |u| u.powi(6)), (0.5, |u| u.abs().sqrt()), (1.0, |u| (3.0 * u).exp())];
    for m in METHODS {
        for (i, (p, g)) in laws.into_iter().enumerate() {
            for (k, tf) in [(1e9, 1e5), (4.5e10, 1e5), (1e10, 1e4), (1e10, 1e7), (1e11, 1e5), (1e11, 1e3), (1e14, 1e5)] {
                for x0 in [1e-8, 1.1e-9] {
                    let run = |o: Options| {
                        go(m, tf, &[1.0, g(1.0), x0], &o, |_, y, o| {
                            let (v, w) = (k * (g(y[0]) - y[1]), y[0] * y[2]);
                            o.copy_from_slice(&[-p * v - w + 0.1 * (1.0 - y[0]), v, w - 0.1 * y[2]]);
                        }).unwrap()
                    };
                    let s = run(Options::default());
                    assert!((s.y_end[2] - 0.9).abs() < 0.02, "{m:?} law {i} {k:e} {tf:e} {x0:e} {:?} {:?}", s.y_end, s.stats);
                    if k <= 1e10 {
                        assert!(s.stats.steps < 400 && s.stats.unsure == 0, "{m:?} law {i} {k:e} {tf:e} {:?}", s.stats);
                    }
                }
            }
        }
    }
}

/// 3 X <=> T with nothing growing: the check costs a few values of f and no steps. f that refuses (NaN or `Err`) what is
/// a little beyond the solution doesn't disturb the run: no measurement then.
#[test]
fn a_nonlinear_fast_reaction_costs_no_steps() {
    struct Narrow(f64);
    impl System for Narrow {
        type Error = &'static str;
        fn rhs(&mut self, _: f64, y: &[f64], o: &mut [f64]) -> Result<(), Self::Error> {
            if y[0] > 0.64 {
                return Err("outside");
            }
            let v = self.0 * (y[0].powi(3) - y[1]);
            (o[0], o[1]) = (-3.0 * v + 1.0 - y[0], v - 0.5 * y[1]);
            Ok(())
        }
    }
    for m in METHODS {
        for k in [1e8, 1e10, 1e11, 1e12] {
            let run = |growth_check| {
                go(m, 10.0, &[0.3, 0.027], &Options { growth_check, ..Options::default() }, |_, y, o| {
                    let v = k * (y[0].powi(3) - y[1]);
                    (o[0], o[1]) = (-3.0 * v + 1.0 - y[0], v - 0.5 * y[1]);
                }).unwrap()
            };
            let (with, without) = (run(true), run(false));
            assert!(with.stats.steps < without.stats.steps + 8 && with.stats.rhs < 3 * without.stats.rhs, "{m:?} {k:e} {:?} {:?}", with.stats, without.stats);
            assert!(with.y_end[0] < 0.63, "{:?}", with.y_end);
            let s = solve(&mut Narrow(k), m, 0.0, 10.0, &[0.3, 0.027], &Options::default()).unwrap();
            assert!((s.y_end[0] - with.y_end[0]).abs() < 2e-3);
        }
    }
}

/// Measuring the slow modes must not spoil f_y, on which the order of `Ros3p` rests.
#[test]
fn the_measurement_keeps_the_accuracy() {
    for k in [1e10, 1e11, 1e12] {
        let run = |m, rtol: f64, growth_check| {
            let times = (1..=40).map(|i| 0.25 * i as f64).collect();
            let o = Options { rtol, atol: Tol::Scalar(1e-3 * rtol), growth_check, output: Output::Times(times), ..Options::default() };
            go(m, 10.0, &[0.5, 0.2], &o, |_, y, o| {
                let e = k * (y[0].sqrt() - y[1].sqrt());
                (o[0], o[1]) = (1.0 - e, e - y[1].sqrt());
            }).unwrap().y
        };
        let right = run(Method::Rodas5p, 1e-10, false);
        for rtol in [1e-6, 1e-7] {
            let y = run(Method::Ros3p, rtol, true);
            let off = y.iter().flatten().zip(right.iter().flatten()).map(|(a, b)| (a - b).abs() / (rtol * b.abs())).fold(0.0, f64::max);
            assert!(off < 4.0, "{k:e} {rtol:e} {off}");
        }
    }
}

/// Where rounding in f itself hides the slow rates, the result says so.
#[test]
fn doubt_is_reported() {
    for m in METHODS {
        // (the third moves: a state in which nothing changes leaves no doubt)
        let run = |k: f64, tf: f64| go(m, tf, &[0.3, 0.3, 0.0], &Options::default(), |_, y, o| {
            let e = k * (y[1] - y[0]);
            (o[0], o[1], o[2]) = (e, -e, 1.0);
        }).unwrap().stats;
        assert_eq!(run(1e8, 10.0).unsure, 0);
        assert!(run(1e16, 1e3).unsure > 100, "{m:?}");
        // f in single precision: f_y and the measurement contradict each other. This run took 19 000 steps while that counted as certain
        if let Method::Rodas5p = m {
            let k = 1e11;
            let s = go(m, 20.0, &[1.0, 0.0, 1.0, 0.0], &Options::default(), |_, y, o| {
                let (v, w) = (k * (y[0].powi(3) - y[1]), y[1] * y[2]);
                o.copy_from_slice(&[-3.0 * v + 3.0 * w, v - w, -w, w - 0.1 * y[3]]);
                o.iter_mut().for_each(|x| *x = *x as f32 as f64);
            }).unwrap();
            assert!(s.stats.steps < 1200, "{m:?} {k:e} {:?}", s.stats);
        }
    }
}

/// M y' = M g(y) with M = tridiag(1, 4, 1)/6: two amounts grow out of 3e-10 beside an exchange at the rate K. The end is
/// (1/3, 2/3, 1, 1); `Rodas5p` with an exact J ends at (13.8, -12.8, 1, 1), `Ok`, `unsure` 0. The result must say what it can't exclude.
#[test]
fn a_full_mass_matrix_is_reported() {
    let k = 4.216965034285822e8;
    let run = |m, mass: Option<&[f64]>, given: bool, max_steps| {
        let full = mass.map_or_else(|| (0..16).map(|i| (i % 5 == 0) as u8 as f64).collect(), <[f64]>::to_vec);
        let times = |z: &[f64], o: &mut [f64], step: usize| (0..4).for_each(|a| o[a * step] = (0..4).map(|b| full[4 * a + b] * z[b]).sum());
        let f = |_: f64, y: &[f64], o: &mut [f64]| {
            let (u, e) = (1.0 - y[0] - y[1], k * (y[3] - y[2]));
            times(&[u * y[0], u * y[1], e + 1.0 - y[2], 1.0 - y[3] - e], o, 1);
        };
        let j = |_: f64, y: &[f64], o: &mut [f64]| {
            let u = 1.0 - y[0] - y[1];
            let columns = [[u - y[0], -y[1], 0.0, 0.0], [-y[0], u - y[1], 0.0, 0.0], [0.0, 0.0, -k - 1.0, k], [0.0, 0.0, k, -k - 1.0]];
            columns.iter().enumerate().for_each(|(b, c)| times(c, &mut o[b..], 4));
        };
        let o = Options { mass: mass.map(<[f64]>::to_vec), max_steps: Some(max_steps), ..Options::default() };
        let y0 = [3.1622776601683795e-10, 6.324555320336759e-10, 1.0, 0.5];
        let s = if given { solve(&mut FunJac(f, j), m, 0.0, 60.0, &y0, &o) } else { solve(&mut Fun(f), m, 0.0, 60.0, &y0, &o) };
        match s {
            Ok(s) => s,
            Err(Error::Stopped(_, s)) => *s,
            Err(e) => panic!("{e:?}"),
        }
    };
    let full: Vec<f64> = [4.0, 1.0, 0.0, 0.0, 1.0, 4.0, 1.0, 0.0, 0.0, 1.0, 4.0, 1.0, 0.0, 0.0, 1.0, 4.0].iter().map(|m| m / 6.0).collect();
    let diagonal: Vec<f64> = (0..16).map(|i| if i % 5 == 0 { 1.0 + i as f64 } else { 0.0 }).collect();
    let mut corner = diagonal.clone();
    corner[12] = 1e-3;
    for given in [true, false] {
        for m in METHODS {
            for steps in [100_000, 5] {
                assert!(run(m, Some(&full), given, steps).mass_doubt, "{m:?}");
                assert!(run(m, Some(&corner), given, steps).mass_doubt, "{m:?}");
                assert!(!run(m, Some(&diagonal), given, steps).mass_doubt && !run(m, None, given, steps).mass_doubt, "{m:?}");
            }
        }
    }
}

/// Where the advice for a full M ends (SPEC.md, "Growth"): an amount of 8e-9, only 36 times the rounding of unknowns of size 1e6.
/// M y' = M (x - x^3, -y_2, ..), a random M, n = 7, `Ode23s` with atol = x(0)/100: x ends at -1 with J by differences, `unsure` = 0;
/// right is +1, which an exact J gives, and so does M = 1. `examples/smallamounts edge 1 155`.
#[test]
fn the_advice_for_a_full_mass_matrix_has_an_edge() {
    let mut r = Rng(155);
    let n = 4 + (r.u() * 4.0) as usize;
    let m: Vec<f64> = (0..n * n).map(|i| 2.0 * r.u() - 1.0 + if i % (n + 1) == 0 { n as f64 } else { 0.0 }).collect();
    let size = [1e5, 1e6][(r.u() * 4.0) as usize % 2];
    let x0 = 10f64.powf(-9.0 + r.u());
    let mut y0: Vec<f64> = (0..n).map(|_| size * (0.2 + 0.8 * r.u())).collect();
    y0[0] = x0;
    assert!(n == 7 && size == 1e6 && (x0 / 8.085369847857553e-9 - 1.0).abs() < 1e-12);
    let run = |m: Option<&Vec<f64>>, given: bool| {
        let times = |z: &[f64], o: &mut [f64]| match m {
            Some(m) => (0..n).for_each(|i| o[i] = (0..n).map(|j| m[i * n + j] * z[j]).sum()),
            None => o.copy_from_slice(z),
        };
        let f = |_: f64, y: &[f64], o: &mut [f64]| {
            let z: Vec<f64> = (0..n).map(|i| if i == 0 { y[0] - y[0].powi(3) } else { -y[i] }).collect();
            times(&z, o);
        };
        let j = |_: f64, y: &[f64], o: &mut [f64]| {
            for c in 0..n {
                let (mut z, mut w) = (vec![0.0; n], vec![0.0; n]);
                z[c] = if c == 0 { 1.0 - 3.0 * y[0] * y[0] } else { -1.0 };
                times(&z, &mut w);
                (0..n).for_each(|i| o[i * n + c] = w[i]);
            }
        };
        let o = Options { atol: Tol::Scalar(1e-2 * x0), mass: m.cloned(), ..Options::default() };
        let s = if given { solve(&mut FunJac(f, j), Method::Ode23s, 0.0, 60.0, &y0, &o) } else { solve(&mut Fun(f), Method::Ode23s, 0.0, 60.0, &y0, &o) }.unwrap();
        assert_eq!(s.mass_doubt, m.is_some());
        s.y_end[0]
    };
    // with M and differences the sign is a matter of rounding: only the size of the end is sure
    assert!((run(Some(&m), false).abs() - 1.0).abs() < 1e-3);
    assert!((run(Some(&m), true) - 1.0).abs() < 1e-3 && (run(None, false) - 1.0).abs() < 1e-3);
}
