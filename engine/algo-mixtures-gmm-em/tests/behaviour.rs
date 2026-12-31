mod common;
use common::*;
use gmm_em::*;
use gmm_em_check as check;

fn opts(kind: Kind) -> Options<'static> {
    Options { kind, ..Options::default() }
}

fn params(m: &Model) -> check::Params {
    check::Params {
        weights: m.weights().iter().map(|&v| check::d(v)).collect(),
        means: m.means().chunks(m.dim()).map(|m| m.iter().map(|&v| check::d(v)).collect()).collect(),
        cov: check::spread(shape(m.kind()), m.components(), m.dim(), m.covariances()).unwrap(),
    }
}

/// EM as in the papers.
fn pure(kind: Kind, max_iter: u32, tol: f64) -> Options<'static> {
    Options { kind, reg: 0.0, mass_floor: 0.0, max_iter, tol, ..Options::default() }
}

fn close(a: &[f64], b: &[f64], tol: f64) {
    assert_eq!(a.len(), b.len());
    for (i, (x, y)) in a.iter().zip(b).enumerate() {
        assert!((x - y).abs() <= tol * (1.0 + y.abs()), "{i}: {x} {y}");
    }
}

#[test]
fn second_method_agrees() {
    let mut rng = Rng(1);
    let mut converged = 0;
    for case in 0..320 {
        let kind = KINDS[case % 4];
        let (d, k) = (1 + rng.below(6), 1 + rng.below(4));
        let n = 20 * k + rng.below(200);
        let x = cloud(&mut rng, n, d, k, 3.0);
        let r = soft(&mut rng, n, k);
        let w: Vec<f64> = (0..n).map(|_| rng.below(4) as f64 * 0.75).collect();
        let mut o = Options { reg: [1e-6, 0.0, 0.3][case % 3], tol: [1e-3, 1e-1][rng.below(2)], max_iter: 1 + rng.below(25) as u32, ..opts(kind) };
        if case % 5 == 0 {
            o.sample_weight = Some(&w);
        }
        let f = run(&x, d, k, &r, &o).unwrap();
        converged += f.converged as usize;
        let q = problem(&x, d, k, &o);
        let start = check::start(&q, &r).unwrap();
        check::verify(&q, &start, &claim(&f, &x), 1e-9).unwrap_or_else(|e| panic!("case {case} {kind:?} n {n} d {d} K {k}: {e}"));
        // Scores and posteriors of new points
        let y = cloud(&mut rng, 40, d, k, 4.0);
        let y_data = Data::new(&y, 40, d).unwrap();
        let post = f.model.posterior(&y_data, &mut quiet()).unwrap();
        assert_eq!(post.log_prob, f.model.score_samples(&y_data, &mut quiet()).unwrap());
        let own = params(&f.model);
        check::verify_scores(&own, &y, d, None, &check::Scores { log_prob: &post.log_prob, posterior: Some((&post.resp, &post.labels)) }, 1e-11).unwrap();
    }
    assert!(converged > 50, "{converged}");
}

#[test]
fn start_from_parameters() {
    let mut rng = Rng(2);
    for case in 0..80 {
        let kind = KINDS[case % 4];
        let (d, k) = (1 + rng.below(4), 1 + rng.below(3));
        let x = cloud(&mut rng, 100, d, k, 2.0);
        let w: Vec<f64> = soft(&mut rng, 1, k);
        let means = cloud(&mut rng, k, d, k, 2.0);
        let blocks = match kind {
            Kind::Full => k,
            Kind::Tied => 1,
            _ => 0,
        };
        let mut prec: Vec<f64> = vec![];
        for _ in 0..blocks {
            let a: Vec<f64> = (0..d * d).map(|_| rng.normal()).collect();
            for t in 0..d * d {
                let v: f64 = (0..d).map(|m| a[t / d * d + m] * a[t % d * d + m]).sum();
                prec.push(v + if t / d == t % d { 0.5 } else { 0.0 });
            }
        }
        match kind {
            Kind::Diag => prec = (0..k * d).map(|_| 0.2 + rng.unit()).collect(),
            Kind::Spherical => prec = (0..k).map(|_| 0.2 + rng.unit()).collect(),
            _ => {}
        }
        let o = Options { max_iter: rng.below(6) as u32, ..opts(kind) };
        let init = Init { weights: Some(&w), means: Some(&means), precisions: Some(&prec), ..Init::default() };
        let f = fit(&Data::new(&x, 100, d).unwrap(), k, &init, &o, &mut quiet()).unwrap();
        let start = check::Params {
            weights: w.iter().map(|&v| check::d(v)).collect(),
            means: means.chunks(d).map(|m| m.iter().map(|&v| check::d(v)).collect()).collect(),
            cov: check::spread(shape(kind), k, d, &prec).unwrap().iter().map(|p| check::inverse(p, d)).collect(),
        };
        check::verify(&problem(&x, d, k, &o), &start, &claim(&f, &x), 1e-9).unwrap_or_else(|e| panic!("case {case}: {e}"));
        if o.max_iter == 0 {
            assert_eq!(f.model, Model::new(kind, k, d, &w, &means, &prec, &mut quiet()).unwrap());
            assert_eq!((f.n_iter, f.converged, f.lower_bound), (0, false, f64::NEG_INFINITY));
        }
    }
}

#[test]
fn explicit_parameters_replace_those_from_resp() {
    let mut rng = Rng(3);
    let x = cloud(&mut rng, 60, 2, 2, 2.0);
    let r = soft(&mut rng, 60, 2);
    let o = Options { max_iter: 0, ..opts(Kind::Diag) };
    let data = Data::new(&x, 60, 2).unwrap();
    let base = run(&x, 2, 2, &r, &o).unwrap().model;
    let f = fit(&data, 2, &Init { means: Some(&[1.0, 2.0, 3.0, 4.0]), ..from_resp(&r) }, &o, &mut quiet()).unwrap().model;
    assert_eq!((f.means(), f.weights(), f.covariances()), (&[1.0, 2.0, 3.0, 4.0][..], base.weights(), base.covariances()));
    let f = fit(&data, 2, &Init { weights: Some(&[0.25, 0.75]), precisions: Some(&[4.0; 4]), ..from_resp(&r) }, &o, &mut quiet()).unwrap().model;
    assert_eq!((f.means(), f.weights(), f.covariances(), f.precision_factors()), (base.means(), &[0.25, 0.75][..], &[0.25; 4][..], &[2.0; 4][..]));
}

#[test]
fn likelihood_never_falls_without_reg() {
    let mut rng = Rng(4);
    for case in 0..200 {
        let (d, k) = (1 + rng.below(4), 2 + rng.below(3));
        let x = cloud(&mut rng, 150, d, k, 1.5);
        let r = soft(&mut rng, 150, k);
        let f = run(&x, d, k, &r, &pure(KINDS[case % 4], 60, 0.0)).unwrap();
        let mut h = f.history.clone();
        h.push(f.final_bound);
        assert_eq!(f.n_iter, 60);
        for p in h.windows(2) {
            assert!(p[1] >= p[0] - 1e-13 * (1.0 + p[0].abs()), "{case}: {} {}", p[0], p[1]);
        }
    }
}

/// With a large reg the likelihood falls, for Tied the penalized one does not.
#[test]
fn reg_can_lower_the_likelihood() {
    let mut rng = Rng(5);
    let mut falls = 0;
    for case in 0..200 {
        let kind = KINDS[case % 4];
        let (n, d, k) = (40, 2, 2);
        let x = cloud(&mut rng, n, d, k, 1.0);
        let r = soft(&mut rng, n, k);
        let mut last = [f64::NEG_INFINITY; 2];
        for t in 0..8 {
            let o = Options { reg: 2.0, max_iter: t, tol: 0.0, ..opts(kind) };
            let f = run(&x, d, k, &r, &o).unwrap();
            falls += (f.final_bound < last[0] - 1e-9) as usize;
            last[0] = f.final_bound;
            if kind == Kind::Tied {
                let trace: f64 = f.model.precision_factors().iter().map(|v| v * v).sum();
                let penalized = f.final_bound - 0.5 * o.reg * trace;
                assert!(penalized >= last[1] - 1e-13, "{penalized} {}", last[1]);
                last[1] = penalized;
            }
        }
    }
    assert!(falls > 0);
}

#[test]
fn one_component_is_the_sample_covariance() {
    let x = [1.0, 2.0, 3.0, 6.0, 5.0, 4.0]; // points (1,2), (3,6), (5,4)
    let r = [1.0; 3];
    let f = run(&x, 2, 1, &r, &pure(Kind::Full, 10, 1e-9)).unwrap();
    close(f.model.means(), &[3.0, 4.0], 1e-15);
    close(f.model.covariances(), &[8.0 / 3.0, 4.0 / 3.0, 4.0 / 3.0, 8.0 / 3.0], 1e-15);
    assert_eq!(f.model.weights(), &[1.0]);
    assert_eq!((f.n_iter, f.converged), (2, true));
    // det = 16/3; the mean of the squared Mahalanobis distances is d
    let want = -(std::f64::consts::TAU.ln()) - 0.5 * (16f64 / 3.0).ln() - 1.0;
    close(&[f.final_bound], &[want], 1e-15);
    close(run(&x, 2, 1, &r, &pure(Kind::Diag, 3, 0.0)).unwrap().model.covariances(), &[8.0 / 3.0; 2], 1e-15);
    close(run(&x, 2, 1, &r, &pure(Kind::Spherical, 3, 0.0)).unwrap().model.covariances(), &[8.0 / 3.0], 1e-15);
}

#[test]
fn separated_labels_are_kept() {
    let mut rng = Rng(6);
    for kind in KINDS {
        let (mut x, mut r, mut want) = (vec![], vec![], vec![]);
        for i in 0..90 {
            let c = rng.below(3);
            x.extend([100.0 * c as f64 + rng.normal(), if i % 2 == 0 { 1.0 } else { -1.0 } * rng.unit()]);
            r.extend((0..3).map(|k| (k == c) as u8 as f64));
            want.push(c);
        }
        let f = run(&x, 2, 3, &r, &opts(kind)).unwrap();
        assert_eq!(f.labels, want);
        assert!(f.converged);
        for c in 0..3 {
            let share = want.iter().filter(|&&v| v == c).count() as f64 / 90.0;
            assert!((f.model.weights()[c] - share).abs() < 1e-14);
        }
    }
}

/// Each component is a box of points (+-a, +-b), so its covariance is diagonal by symmetry.
#[test]
fn constrained_kinds_equal_full() {
    let build = |boxes: [(f64, f64); 2]| {
        let (mut x, mut r) = (vec![], vec![]);
        for (c, (a, b)) in boxes.iter().enumerate() {
            for (s, t) in [(1.0, 1.0), (1.0, -1.0), (-1.0, 1.0), (-1.0, -1.0)] {
                x.extend([1000.0 * c as f64 + s * a, t * b]);
                r.extend([(c == 0) as u8 as f64, (c == 1) as u8 as f64]);
            }
        }
        (x, r)
    };
    let full_as = |boxes, kind| {
        let (x, r) = build(boxes);
        let (f, g) = (run(&x, 2, 2, &r, &pure(Kind::Full, 5, 0.0)).unwrap(), run(&x, 2, 2, &r, &pure(kind, 5, 0.0)).unwrap());
        close(f.model.means(), g.model.means(), 1e-13);
        close(&f.history, &g.history, 1e-13);
        let spread = |f: &Fit| -> Vec<f64> { check::spread(shape(f.model.kind()), 2, 2, f.model.covariances()).unwrap().concat().iter().map(|v| v.0).collect() };
        close(&spread(&f), &spread(&g), 1e-13);
    };
    full_as([(1.0, 2.0), (3.0, 0.5)], Kind::Diag);
    full_as([(1.0, 1.0), (3.0, 3.0)], Kind::Spherical);
    full_as([(1.0, 2.0), (1.0, 2.0)], Kind::Tied);
}

#[test]
fn affine_maps() {
    let mut rng = Rng(7);
    for case in 0..40 {
        let kind = KINDS[case % 2];
        let x = cloud(&mut rng, 120, 3, 2, 2.0);
        let r = soft(&mut rng, 120, 2);
        let a = [2.0, 0.3, -1.0, 0.0, 0.5, 4.0, 1.0, 1.0, 3.0]; // det: 2 (1.5 - 4) - 0.3 (0 - 4) - 1 (0 - 0.5) = -3.3
        let y: Vec<f64> = x.chunks(3).flat_map(|p| (0..3).map(|i| 7.0 + (0..3).map(|j| a[i * 3 + j] * p[j]).sum::<f64>()).collect::<Vec<_>>()).collect();
        let (f, g) = (run(&x, 3, 2, &r, &pure(kind, 15, 0.0)).unwrap(), run(&y, 3, 2, &r, &pure(kind, 15, 0.0)).unwrap());
        assert_eq!(f.labels, g.labels);
        let post = |f: &Fit, x: &[f64]| f.model.posterior(&Data::new(x, 120, 3).unwrap(), &mut quiet()).unwrap().resp;
        close(&post(&f, &x), &post(&g, &y), 1e-10);
        close(&[g.final_bound], &[f.final_bound - 3.3f64.ln()], 1e-11);
    }
}

#[test]
fn copies_and_weights() {
    let mut rng = Rng(8);
    for kind in KINDS {
        let x = cloud(&mut rng, 80, 2, 2, 2.0);
        let r = soft(&mut rng, 80, 2);
        let o = pure(kind, 12, 0.0);
        let f = run(&x, 2, 2, &r, &o).unwrap();
        let g = run(&[&x[..], &x].concat(), 2, 2, &[&r[..], &r].concat(), &o).unwrap();
        close(g.model.covariances(), f.model.covariances(), 1e-11);
        close(&g.history, &f.history, 1e-12);
        // Weights 0..3 against repeated rows
        let w: Vec<f64> = (0..80).map(|_| rng.below(4) as f64).collect();
        let (mut xx, mut rr) = (vec![], vec![]);
        for i in 0..80 {
            for _ in 0..w[i] as usize {
                xx.extend(&x[2 * i..2 * i + 2]);
                rr.extend(&r[2 * i..2 * i + 2]);
            }
        }
        let f = run(&x, 2, 2, &r, &Options { sample_weight: Some(&w), ..o.clone() }).unwrap();
        let g = run(&xx, 2, 2, &rr, &o).unwrap();
        close(g.model.covariances(), f.model.covariances(), 1e-11);
        close(g.model.weights(), f.model.weights(), 1e-11);
        close(&g.history, &f.history, 1e-12);
        assert_eq!(f.total_weight, g.total_weight);
        assert_eq!(f.total_weight, w.iter().sum::<f64>());
    }
}

/// Fourth-order differences of the likelihood (from the checker) in the means, the weights and the free covariance entries.
#[test]
fn gradient_vanishes_at_the_limit() {
    let mut rng = Rng(9);
    for kind in KINDS {
        let (n, d, k) = (200, 2, 2);
        let x = cloud(&mut rng, n, d, k, 4.0);
        let r = soft(&mut rng, n, k);
        let f = run(&x, d, k, &r, &pure(kind, 20_000, 0.0)).unwrap();
        let (w, mu, s) = (f.model.weights().to_vec(), f.model.means().to_vec(), f.model.covariances().to_vec());
        let value = |w: &[f64], mu: &[f64], s: &[f64]| {
            let p = check::Params {
                weights: w.iter().map(|&v| check::d(v)).collect(),
                means: mu.chunks(d).map(|m| m.iter().map(|&v| check::d(v)).collect()).collect(),
                cov: check::spread(shape(kind), k, d, s).unwrap(),
            };
            check::expect(&p, &x, d, None).unwrap().0
        };
        let h = 1e-4;
        let mut worst: f64 = 0.0;
        let mut slope = |f: &dyn Fn(f64) -> f64| worst = worst.max(((8.0 * (f(h) - f(-h)) - (f(2.0 * h) - f(-2.0 * h))) / (12.0 * h)).abs());
        slope(&|e| value(&[w[0] + e, w[1] - e], &mu, &s));
        for i in 0..k * d {
            slope(&|e| {
                let mut m = mu.clone();
                m[i] += e;
                value(&w, &m, &s)
            });
        }
        for i in 0..s.len() {
            slope(&|e| {
                let mut t = s.clone();
                t[i] += e;
                if matches!(kind, Kind::Full | Kind::Tied) {
                    let (b, a, c) = (i / 4 * 4, i % 4 / 2, i % 2);
                    if a != c {
                        t[b + c * 2 + a] += e;
                    }
                }
                value(&w, &mu, &t)
            });
        }
        assert!(worst < 1e-10, "{kind:?} {worst}");
        // and the M-step is at its fixed point
        let g = fit(&Data::new(&x, n, d).unwrap(), k, &from_resp(&f.model.posterior(&Data::new(&x, n, d).unwrap(), &mut quiet()).unwrap().resp), &pure(kind, 0, 0.0), &mut quiet()).unwrap();
        close(g.model.means(), &mu, 1e-11);
        close(g.model.covariances(), &s, 1e-11);
    }
}

/// Coordinates are multiples of 2^-20, so adding 2^27 is exact.
#[test]
fn far_from_the_origin() {
    let mut rng = Rng(10);
    let shift = (1u64 << 27) as f64;
    for kind in KINDS {
        let x: Vec<f64> = cloud(&mut rng, 200, 3, 2, 3.0).iter().map(|v| (v * 1048576.0).round() / 1048576.0).collect();
        let y: Vec<f64> = x.iter().map(|v| v + shift).collect();
        let r = soft(&mut rng, 200, 2);
        for o in [pure(kind, 20, 0.0), Options { tol: 0.0, max_iter: 20, ..opts(kind) }] {
            let (f, g) = (run(&x, 3, 2, &r, &o).unwrap(), run(&y, 3, 2, &r, &o).unwrap());
            // The means are rounded to 2^-26 there: about 1e-8 of a standard deviation.
            close(g.model.covariances(), f.model.covariances(), 1e-7);
            close(&g.history, &f.history, 1e-7);
            close(&[g.final_bound], &[f.final_bound], 1e-7);
            assert_eq!(f.labels, g.labels);
        }
    }
}

#[test]
fn scaling_by_powers_of_two() {
    let mut rng = Rng(11);
    for kind in KINDS {
        for e in [-300, 300] {
            let c = 2f64.powi(e);
            let x = cloud(&mut rng, 100, 2, 2, 2.0);
            let y: Vec<f64> = x.iter().map(|v| v * c).collect();
            let r = soft(&mut rng, 100, 2);
            let (f, g) = (run(&x, 2, 2, &r, &pure(kind, 10, 0.0)).unwrap(), run(&y, 2, 2, &r, &pure(kind, 10, 0.0)).unwrap());
            let back: Vec<f64> = g.model.covariances().iter().map(|v| v / c / c).collect();
            close(&back, f.model.covariances(), 1e-10);
            close(&[g.final_bound + 2.0 * c.ln()], &[f.final_bound], 1e-11);
        }
    }
}

#[test]
fn collapse_is_an_error_with_its_place() {
    // Component 1 holds one point.
    let x = [0.0, 0.3, 1.0, 1.7, 2.0, 0.1, 50.0, 50.0];
    let r = [1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 0.0, 1.0];
    let bad = |component| Err(Error::Singular { component, pivot: 0 });
    for kind in [Kind::Full, Kind::Diag, Kind::Spherical] {
        assert_eq!(run(&x, 2, 2, &r, &pure(kind, 5, 0.0)), bad(Some(1)));
        assert_eq!(run(&x, 2, 2, &r, &Options { reg: 0.0, ..opts(kind) }), bad(Some(1)));
        assert!(run(&x, 2, 2, &r, &opts(kind)).is_ok());
    }
    assert!(run(&x, 2, 2, &r, &pure(Kind::Tied, 5, 0.0)).is_ok());
    // A constant column far from the origin; three points on a line; both only singular up to rounding.
    let n = 1000;
    let mut rng = Rng(12);
    let y: Vec<f64> = (0..n).flat_map(|_| [rng.normal(), 0.1 * 12345.0]).collect();
    let one = vec![1.0; n];
    for kind in [Kind::Full, Kind::Diag] {
        assert_eq!(run(&y, 2, 1, &one, &pure(kind, 5, 0.0)), Err(Error::Singular { component: Some(0), pivot: 1 }));
    }
    assert_eq!(run(&y, 2, 1, &one, &pure(Kind::Tied, 5, 0.0)), Err(Error::Singular { component: None, pivot: 1 }));
    let line: Vec<f64> = (0..n).flat_map(|_| { let t = rng.normal(); [t, 3.0 * t + 1.0, rng.normal()] }).collect();
    assert_eq!(run(&line, 3, 1, &one, &pure(Kind::Full, 5, 0.0)), Err(Error::Singular { component: Some(0), pivot: 1 }));
    assert!(run(&line, 3, 1, &one, &opts(Kind::Full)).is_ok());
    // reg about 1e-18 of the variance: noise, refused by default only
    let huge: Vec<f64> = line.iter().map(|v| v * 1e6).collect();
    assert!(matches!(run(&huge, 3, 1, &one, &opts(Kind::Full)), Err(Error::Singular { .. })));
}

#[test]
fn strict_rule_can_be_switched_off() {
    // S = [[1, 1 - 2^-51], [1 - 2^-51, 1]] has the second pivot 2^-50: below 12 u.
    let q = 1.0 - 2f64.powi(-51);
    let x = [1.0, q, -1.0, -q, 1.0, 1.0, -1.0, -1.0];
    let o = pure(Kind::Full, 0, 0.0);
    assert!(run(&x, 2, 1, &[1.0; 4], &o).is_err());
    let e = 1e-15;
    let y = [1.0, 1.0 + 30.0 * e, -1.0, -1.0 - 30.0 * e, 1.0, 1.0 - 30.0 * e, -1.0, -1.0 + 30.0 * e];
    let loose = Options { strict_singular: false, ..o.clone() };
    assert!(matches!(run(&y, 2, 1, &[1.0; 4], &o), Err(Error::Singular { component: Some(0), pivot: 1 })));
    let _ = run(&y, 2, 1, &[1.0; 4], &loose); // whatever rounding gives, but no panic
    // A variance of 1 ulp^2: refused by the strict rule, accepted without it.
    let z = [1.0, 1.0 + f64::EPSILON];
    assert_eq!(run(&z, 1, 1, &[1.0; 2], &pure(Kind::Diag, 0, 0.0)), Err(Error::Singular { component: Some(0), pivot: 0 }));
    assert!(run(&z, 1, 1, &[1.0; 2], &Options { strict_singular: false, ..pure(Kind::Diag, 0, 0.0) }).is_ok());
}

#[test]
fn component_without_mass() {
    let x = [1.0, 2.0, 4.0, 7.0];
    let r = [1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0];
    for kind in KINDS {
        assert_eq!(run(&x, 1, 2, &r, &pure(kind, 5, 0.0)), Err(Error::Empty { component: 1 }));
        // With the floor: mean 0, covariance reg, weight 10 eps / 4, as scikit-learn.
        let f = run(&x, 1, 2, &r, &Options { max_iter: 0, ..opts(kind) }).unwrap();
        assert_eq!(f.model.means()[1], 0.0);
        assert!((f.model.weights()[1] / (2.5 * f64::EPSILON) - 1.0).abs() < 1e-14);
        if kind != Kind::Tied {
            assert_eq!(f.model.covariances()[1], 1e-6);
        }
    }
}

#[test]
fn ties_zero_weights_and_far_points() {
    let m = Model::new(Kind::Spherical, 3, 1, &[0.25, 0.25, 0.5], &[1.0, -1.0, 9.0], &[1.0; 3], &mut quiet()).unwrap();
    let p = m.posterior(&Data::new(&[0.0, 9.0], 2, 1).unwrap(), &mut quiet()).unwrap();
    assert_eq!(p.labels, [0, 2]);
    assert_eq!(p.resp[0], p.resp[1]);
    let m = Model::new(Kind::Spherical, 2, 1, &[0.0, 1.0], &[0.0, 5.0], &[1.0; 2], &mut quiet()).unwrap();
    let p = m.posterior(&Data::new(&[0.0], 1, 1).unwrap(), &mut quiet()).unwrap();
    assert_eq!((p.labels[0], &p.resp[..]), (1, &[0.0, 1.0][..]));
    assert!((p.log_prob[0] + 0.5 * std::f64::consts::TAU.ln() + 12.5).abs() < 1e-14);
    // |x - mu|^2 overflows; -1e300 does not.
    let m = Model::new(Kind::Diag, 1, 1, &[1.0], &[0.0], &[1e200], &mut quiet()).unwrap();
    let far = [1e40, 1e100];
    let far = Data::new(&far, 2, 1).unwrap();
    let s = m.score_samples(&far, &mut quiet()).unwrap();
    assert!((s[0] / -5e279 - 1.0).abs() < 1e-14 && s[1] == f64::NEG_INFINITY, "{s:?}");
    assert_eq!(m.posterior(&far, &mut quiet()), Err(Error::FarPoint { row: 1 }));
    // A point 60 standard deviations out has a posterior, though its density underflows.
    let m = Model::new(Kind::Diag, 2, 1, &[0.5, 0.5], &[0.0, 1.0], &[1.0, 1.0], &mut quiet()).unwrap();
    let p = m.posterior(&Data::new(&[60.5], 1, 1).unwrap(), &mut quiet()).unwrap();
    assert!((p.resp[0].ln() + 60.0).abs() < 1e-12 && p.labels[0] == 1);
}

#[test]
fn stop_rule() {
    let mut rng = Rng(13);
    let x = cloud(&mut rng, 100, 2, 2, 1.0);
    let r = soft(&mut rng, 100, 2);
    let all = run(&x, 2, 2, &r, &Options { max_iter: 40, tol: 0.0, ..opts(Kind::Full) }).unwrap();
    assert!(!all.converged && all.n_iter == 40);
    let step = |t: usize| (all.history[t] - all.history[t - 1]).abs();
    // The change must be below tol, not equal to it.
    let t = (1..40).find(|&t| step(t) < 1e-3 && (1..t).all(|s| step(s) > step(t))).unwrap();
    let at = |tol, max_iter| run(&x, 2, 2, &r, &Options { max_iter, tol, ..opts(Kind::Full) }).unwrap();
    assert!(at(step(t), 40).n_iter as usize > t + 1);
    let f = at(step(t) * (1.0 + 1e-15), 40);
    assert_eq!((f.n_iter as usize, f.converged, &f.history[..]), (t + 1, true, &all.history[..t + 1]));
    assert_eq!((f.lower_bound, f.final_bound), (all.history[t], all.history[t + 1]));
    // Stopping in the last allowed iteration still counts.
    assert!(at(step(t) * (1.0 + 1e-15), t as u32 + 1).converged);
    assert!(!at(step(t) * (1.0 + 1e-15), t as u32).converged);
}

#[test]
fn parameter_counts() {
    let eye = |k: usize| (0..9 * k).map(|i| (i % 9 % 4 == 0) as u8 as f64).collect::<Vec<_>>();
    let (w, m) = ([0.5, 0.5], [0.0; 6]);
    for (kind, p, want) in [(Kind::Full, eye(2), 19), (Kind::Tied, eye(1), 13), (Kind::Diag, vec![1.0; 6], 13), (Kind::Spherical, vec![1.0; 2], 9)] {
        let m = Model::new(kind, 2, 3, &w, &m, &p, &mut quiet()).unwrap();
        assert_eq!(m.n_parameters(), want);
        assert_eq!(m.aic(-10.0), 20.0 + 2.0 * want as f64);
        assert_eq!(m.bic(-10.0, 1.0), 20.0);
        assert!((m.bic(-10.0, 100.0) - 20.0 - want as f64 * 100f64.ln()).abs() < 1e-12);
    }
}

#[test]
fn bad_input() {
    let x = [0.0, 1.0, 2.0, 5.0];
    let r = [0.5; 8];
    let o = opts(Kind::Full);
    assert!(matches!(Data::new(&x, 3, 1), Err(Error::Shape(_))));
    assert!(matches!(Data::new(&[], 0, 1), Err(Error::Shape(_))));
    assert!(matches!(Data::new(&x, usize::MAX, 8), Err(Error::Shape(_))));
    assert_eq!(Data::new(&[0.0, f64::NAN], 2, 1).unwrap_err(), Error::NotFinite { what: "x", index: 1 });
    assert_eq!(Data::new(&[1e141], 1, 1).unwrap_err(), Error::OutOfRange { what: "x", index: 0 });
    assert!(matches!(run(&x, 1, 5, &r, &o), Err(Error::Shape(_))));
    assert!(matches!(run(&x, 1, 0, &[], &o), Err(Error::Shape(_))));
    assert!(matches!(run(&x, 1, 2, &r[..7], &o), Err(Error::Shape(_))));
    let mut b = r;
    b[5] = 0.6;
    assert!(matches!(run(&x, 1, 2, &b, &o), Err(Error::Sum { what: "responsibilities", row: 2, .. })));
    (b[4], b[5]) = (-0.5, 1.5);
    assert_eq!(run(&x, 1, 2, &b, &o), Err(Error::Negative { what: "responsibilities", index: 4 }));
    for bad in [Options { reg: -1.0, ..o.clone() }, Options { reg: f64::NAN, ..o.clone() }, Options { tol: f64::INFINITY, ..o.clone() }, Options { tol: -1.0, ..o.clone() }, Options { mass_floor: f64::NAN, ..o.clone() }] {
        assert!(matches!(run(&x, 1, 2, &r, &bad), Err(Error::Option(_))));
    }
    for (w, sum) in [([0.0; 4], true), ([1.0, -1.0, 1.0, 1.0], false), ([1.0, f64::NAN, 1.0, 1.0], false)] {
        let e = run(&x, 1, 2, &r, &Options { sample_weight: Some(&w), ..o.clone() }).unwrap_err();
        assert_eq!(matches!(e, Error::Sum { .. }), sum);
    }
    assert!(matches!(run(&x, 1, 2, &r, &Options { sample_weight: Some(&[1.0]), ..o.clone() }), Err(Error::Shape(_))));
    let new = |w: &[f64], p: &[f64]| Model::new(Kind::Tied, 2, 2, w, &[0.0; 4], p, &mut quiet()).unwrap_err();
    let eye = [1.0, 0.0, 0.0, 1.0];
    assert!(matches!(new(&[0.5, 0.6], &eye), Error::Sum { what: "weights", .. }));
    assert!(matches!(new(&[1.5, -0.5], &eye), Error::OutOfRange { .. }));
    assert!(matches!(new(&[0.5, 0.5], &eye[..3]), Error::Shape(_)));
    assert_eq!(new(&[0.5, 0.5], &[1.0, 0.1, 0.0, 1.0]), Error::Asymmetric { component: None, row: 1, col: 0 });
    assert_eq!(new(&[0.5, 0.5], &[1.0, 2.0, 2.0, 1.0]), Error::Singular { component: None, pivot: 0 });
    assert_eq!(Model::new(Kind::Diag, 1, 2, &[1.0], &[0.0; 2], &[1.0, 0.0], &mut quiet()).unwrap_err(), Error::Singular { component: Some(0), pivot: 1 });
    let data = Data::new(&x, 4, 1).unwrap();
    let part = Init { weights: Some(&[0.5, 0.5]), means: Some(&[0.0, 1.0]), ..Init::default() };
    assert!(matches!(fit(&data, 2, &part, &o, &mut quiet()), Err(Error::Shape(_))));
    let m = Model::new(Kind::Diag, 1, 2, &[1.0], &[0.0; 2], &[1.0, 1.0], &mut quiet()).unwrap();
    assert!(matches!(m.score_samples(&data, &mut quiet()), Err(Error::Shape(_))));
}

#[test]
fn sizes_and_cancel() {
    let mut rng = Rng(14);
    let x = cloud(&mut rng, 3000, 10, 2, 1.0);
    let r = soft(&mut rng, 3000, 2);
    // Sizes beyond any address space are refused before the slices are looked at.
    for (k, d) in [(usize::MAX, usize::MAX), (1 << 40, 1 << 40), (1, 1 << 31), (1 << 60, 1)] {
        assert!(matches!(Model::new(Kind::Full, k, d, &[], &[], &[], &mut quiet()), Err(Error::TooLarge(_))));
    }
    let data = Data::new(&x, 3000, 10).unwrap();
    let mut polls = 0;
    let o = Options { max_iter: 50, tol: 0.0, ..opts(Kind::Full) };
    fit(&data, 2, &from_resp(&r), &o, &mut || { polls += 1; false }).unwrap();
    assert!(polls > 40, "{polls}");
    for stop in [1, 2, 7, polls] {
        let mut c = 0;
        assert_eq!(fit(&data, 2, &from_resp(&r), &o, &mut || { c += 1; c >= stop }), Err(Error::Cancelled));
        assert_eq!(c, stop);
    }
}

/// A fit that is broken off and continued from its factors and its last bound is the fit in one go, to the bit; and the factors
/// give the digits of the fitted model.
#[test]
fn continued_from_factors() {
    let mut rng = Rng(77);
    for kind in KINDS {
        let (n, d, k) = (400, 3, 3);
        let x = cloud(&mut rng, n, d, k, 1.0);
        let r: Vec<f64> = x.chunks(d).flat_map(|p| [p[0] < -0.5, p[0].abs() <= 0.5, p[0] > 0.5].map(|v| v as u8 as f64)).collect();
        let data = Data::new(&x, n, d).unwrap();
        let o = Options { tol: 1e-7, max_iter: 5000, ..opts(kind) };
        let whole = fit(&data, k, &from_resp(&r), &o, &mut quiet()).unwrap();
        assert!(whole.converged && whole.n_iter > 8, "{kind:?} {}", whole.n_iter);
        // (the last part has one iteration, which is compared with the bound before the break)
        let mut part = fit(&data, k, &from_resp(&r), &Options { max_iter: 3, ..o.clone() }, &mut quiet()).unwrap();
        let mut history = part.history.clone();
        for steps in [whole.n_iter - 4, 100] {
            assert!(!part.converged);
            let m = &part.model;
            let init = Init { weights: Some(m.weights()), means: Some(m.means()), factors: Some(m.precision_factors()), last: Some(part.lower_bound), ..Init::default() };
            part = fit(&data, k, &init, &Options { max_iter: steps, ..o.clone() }, &mut quiet()).unwrap();
            history.extend(&part.history);
        }
        assert_eq!((&part.model, part.lower_bound, part.final_bound, &part.labels, part.converged, part.n_iter), (&whole.model, whole.lower_bound, whole.final_bound, &whole.labels, true, 1));
        assert_eq!(history, whole.history);

        let m = &whole.model;
        let same = Model::from_factors(kind, k, d, m.weights(), m.means(), m.precision_factors(), &mut quiet()).unwrap();
        let p = same.posterior(&data, &mut quiet()).unwrap();
        assert_eq!((&p, &p.labels), (&m.posterior(&data, &mut quiet()).unwrap(), &whole.labels));
        // Weights that don't sum to 1 only move ln p.
        let twice: Vec<f64> = m.weights().iter().map(|w| 2.0 * w).collect();
        let q = Model::from_factors(kind, k, d, &twice, m.means(), m.precision_factors(), &mut quiet()).unwrap().posterior(&data, &mut quiet()).unwrap();
        close(&q.log_prob, &p.log_prob.iter().map(|v| v + 2f64.ln()).collect::<Vec<_>>(), 1e-13);
    }
    let new = |kind, w: &[f64], p: &[f64]| Model::from_factors(kind, 1, 2, w, &[0.0; 2], p, &mut quiet()).unwrap_err();
    assert!(matches!(new(Kind::Full, &[1.0], &[1.0, 0.0, 0.5, 1.0]), Error::Shape(_)));
    assert!(matches!(new(Kind::Full, &[1.0], &[1.0; 3]), Error::Shape(_)));
    assert_eq!(new(Kind::Full, &[1.0], &[1.0, 0.5, 0.0, 0.0]), Error::Singular { component: Some(0), pivot: 1 });
    assert_eq!(new(Kind::Diag, &[1.0], &[1.0, -1.0]), Error::Singular { component: Some(0), pivot: 1 });
    assert_eq!(new(Kind::Diag, &[-1.0], &[1.0, 1.0]), Error::Negative { what: "weights", index: 0 });
    assert_eq!(new(Kind::Diag, &[1.0], &[1.0, 1e151]), Error::OutOfRange { what: "factors", index: 1 });
    let data = Data::new(&[0.0, 1.0], 2, 1).unwrap();
    let init = Init { weights: Some(&[1.0]), means: Some(&[0.0]), factors: Some(&[1.0]), ..Init::default() };
    assert!(fit(&data, 1, &init, &opts(Kind::Diag), &mut quiet()).is_ok());
    for (init, max_iter) in [(init, 0), (Init { precisions: Some(&[1.0]), ..init }, 1), (Init { resp: Some(&[1.0, 1.0]), ..init }, 1), (Init { last: Some(f64::NAN), ..init }, 1)] {
        assert!(matches!(fit(&data, 1, &init, &Options { max_iter, ..opts(Kind::Diag) }, &mut quiet()), Err(Error::Option(_))));
    }
}

/// Any input gives a value. Debug assertions and overflow checks are on.
#[test]
fn fuzz() {
    let mut rng = Rng(15);
    let mut ok = 0;
    let special = [0.0, -0.0, 1.0, 1e140, -1e140, 1e-140, 1e-300, 5e-324, 1e200, f64::NAN, f64::INFINITY, 1.0 + 1e-15, 1e8, 1e8 + 1.0];
    for case in 0..60_000 {
        let kind = KINDS[case % 4];
        let (d, k, n) = (1 + rng.below(3), 1 + rng.below(3), 1 + rng.below(8));
        let odd = rng.below(4);
        let num = |rng: &mut Rng, limit: usize| match rng.below(4) {
            _ if odd == 0 => rng.normal(),
            0 => special[rng.below(limit)],
            1 => rng.normal() * 10f64.powi(rng.below(280) as i32 - 140),
            _ => rng.normal(),
        };
        let bad = if rng.below(20) == 0 { special.len() } else { 9 };
        let x: Vec<f64> = (0..n * d).map(|_| num(&mut rng, bad)).collect();
        let r: Vec<f64> = if rng.below(2) == 0 { soft(&mut rng, n, k) } else { (0..n).flat_map(|_| { let c = rng.below(k); (0..k).map(move |i| (i == c) as u8 as f64) }).collect() };
        let w: Vec<f64> = (0..n).map(|_| num(&mut rng, bad).abs()).collect();
        let o = Options {
            kind,
            reg: [0.0, 1e-6, 1e140, 1e-300][rng.below(4)],
            mass_floor: [0.0, MASS_FLOOR][rng.below(2)],
            strict_singular: rng.below(2) == 0,
            max_iter: rng.below(6) as u32,
            sample_weight: (rng.below(3) == 0).then_some(&w[..]),
            ..Options::default()
        };
        let Ok(data) = Data::new(&x, n, d) else { continue };
        let mut init = from_resp(&r);
        let p: Vec<f64> = (0..k * d * d).map(|_| num(&mut rng, bad)).collect();
        let len = match kind { Kind::Full => k * d * d, Kind::Tied => d * d, Kind::Diag => k * d, Kind::Spherical => k };
        if rng.below(3) == 0 {
            init.precisions = Some(&p[..len]);
        }
        if let Ok(f) = fit(&data, k, &init, &o, &mut quiet()) {
            ok += 1;
            assert!(f.model.weights().iter().chain(f.model.means()).chain(f.model.covariances()).chain(f.model.precision_factors()).all(|v| v.is_finite()));
            assert!(!f.final_bound.is_nan() && f.history.iter().all(|v| !v.is_nan()), "{f:?}");
            // Rows of weight 0 may be out of reach.
            let q = match f.model.posterior(&data, &mut quiet()) {
                Err(Error::FarPoint { row }) if o.sample_weight.is_some_and(|w| w[row] == 0.0) => continue,
                q => q.unwrap(),
            };
            assert!(q.resp.chunks(k).all(|r| (r.iter().sum::<f64>() - 1.0).abs() < 1e-14));
        }
    }
    assert!(ok > 15_000, "{ok}");
}

#[test]
fn checker_refuses_broken_fits() {
    let mut rng = Rng(16);
    for kind in KINDS {
        let (n, d, k) = (120, 2, 2);
        let x = cloud(&mut rng, n, d, k, 3.0);
        let r = soft(&mut rng, n, k);
        let o = opts(kind);
        let good = claim(&run(&x, d, k, &r, &o).unwrap(), &x);
        let q = problem(&x, d, k, &o);
        let start = check::start(&q, &r).unwrap();
        check::verify(&q, &start, &good, 1e-9).unwrap();
        let refused = |name: &str, change: &dyn Fn(&mut check::Claim)| {
            let mut c = good.clone();
            change(&mut c);
            assert!(check::verify(&q, &start, &c, 1e-9).is_err(), "{kind:?}: {name} was accepted");
        };
        refused("divisor N_k - 1", &|c| {
            let s = (0.5 * n as f64 / (0.5 * n as f64 - 1.0), ());
            c.cov.iter_mut().for_each(|v| *v *= s.0);
            c.factors.iter_mut().for_each(|v| *v /= s.0.sqrt());
        });
        refused("indefinite covariance", &|c| c.cov[0] = -c.cov[0]);
        refused("mean off by 1e-7", &|c| c.means[1] += 1e-7);
        refused("weights swapped", &|c| c.weights.swap(0, 1));
        refused("bounds one step late", &|c| c.history.iter_mut().for_each(|h| *h += 1e-6));
        refused("final bound = lower bound", &|c| c.final_bound = c.lower_bound - 1e-7);
        refused("one iteration dropped", &|c| {
            c.history.pop();
            c.lower_bound = *c.history.last().unwrap();
        });
        refused("not converged", &|c| c.converged = false);
        refused("labels swapped", &|c| c.labels.iter_mut().for_each(|l| *l = 1 - *l));
        refused("factor transposed or scaled", &|c| c.factors[0] *= 1.0 + 1e-6);
        refused("parameter count", &|c| c.n_parameters += 1);
        refused("BIC with 2 ln n", &|c| c.bic *= 2.0);
        refused("NaN", &|c| c.history[0] = f64::NAN);
        refused("n_iter", &|c| c.n_iter += 7);
        refused("total weight", &|c| c.total_weight += 1.0);
        refused("ln p of one point", &|c| c.log_prob[3] += 1e-6);
        refused("one responsibility", &|c| (c.resp[6], c.resp[7]) = (c.resp[7], c.resp[6]));
        refused("responsibilities not summing to 1", &|c| c.resp.iter_mut().for_each(|v| *v *= 1.0 + 1e-10));
        refused("one label", &|c| c.labels[5] = 1 - c.labels[5]);
        refused("label out of range", &|c| c.labels[5] = 2);
        refused("posterior of another size", &|c| c.resp.truncate(n));
        // Rows of R that do not sum to 1, are negative, or belong to another problem.
        let twice: Vec<f64> = r.iter().map(|v| 2.0 * v).collect();
        assert!(check::start(&q, &twice).is_err() && check::start(&q, &r[1..]).is_err());
        let mut b = r.clone();
        (b[0], b[1]) = (-0.5, 1.5);
        assert!(check::start(&q, &b).is_err());
        (b[0], b[1]) = (r[0], r[1] + 2e-8);
        assert!(check::start(&q, &b).is_err());
        // Scores of new points
        let own = params(&run(&x, d, k, &r, &o).unwrap().model);
        let y = [0.5, 1.0, 2.0, -1.0];
        let p = run(&x, d, k, &r, &o).unwrap().model.posterior(&Data::new(&y, 2, 2).unwrap(), &mut quiet()).unwrap();
        let ask = |l: &[f64], r: &[f64], c: &[usize]| check::verify_scores(&own, &y, 2, None, &check::Scores { log_prob: l, posterior: Some((r, c)) }, 1e-11);
        ask(&p.log_prob, &p.resp, &p.labels).unwrap();
        assert!(ask(&[p.log_prob[0], p.log_prob[1] + 1e-9], &p.resp, &p.labels).is_err());
        assert!(ask(&p.log_prob, &[p.resp[1], p.resp[0], p.resp[2], p.resp[3]], &p.labels).is_err());
        assert!(ask(&p.log_prob, &p.resp, &[1 - p.labels[0], p.labels[1]]).is_err());
        assert!(check::verify_scores(&own, &y, 2, None, &check::Scores { log_prob: &p.log_prob[..1], posterior: None }, 1e-11).is_err());
    }
}

/// Points a few units in the last place apart: the covariance about the returned (rounded) mean, against exact integers.
#[test]
fn spread_of_a_few_ulps() {
    let mut rng = Rng(17);
    let (base, ulp) = ((1u64 << 27) as f64, 2f64.powi(-25)); // values in [2^27, 2^28)
    for case in 0..200 {
        let n = 3 + rng.below(300);
        let m: Vec<i64> = (0..n).map(|_| rng.below(12) as i64 + 3_000_000_000).collect();
        let x: Vec<f64> = m.iter().map(|&v| base + v as f64 * ulp).collect();
        let o = Options { strict_singular: false, ..pure([Kind::Full, Kind::Tied, Kind::Diag, Kind::Spherical][case % 4], 0, 0.0) };
        let f = run(&x, 1, 1, &vec![1.0; n], &o).unwrap();
        let mean = ((f.model.means()[0] - base) / ulp) as i64;
        let sum: i64 = m.iter().map(|v| v - mean).sum();
        assert!(2 * sum.abs() <= n as i64 + 1, "the mean is not the nearest number: {sum} {n}");
        let want = m.iter().map(|v| (v - mean) * (v - mean)).sum::<i64>() as f64 / n as f64;
        let got = f.model.covariances()[0] / ulp / ulp;
        assert!((got / want - 1.0).abs() < 1e-14, "{n}: {got} {want}");
    }
}

/// Mathematical ties: the first component wins, and the checker refuses the other answer.
#[test]
fn exact_ties() {
    let tied = |x: &[f64], r: &[f64], o: &Options, point: usize| {
        let f = run(x, 1, 2, r, o).unwrap();
        assert_eq!(f.labels[point], 0);
        let q = problem(x, 1, 2, o);
        let start = check::start(&q, r).unwrap();
        let mut c = claim(&f, x);
        check::verify(&q, &start, &c, 1e-9).unwrap();
        c.labels[point] = 1;
        assert!(check::verify(&q, &start, &c, 1e-9).is_err());
    };
    for kind in KINDS {
        let r = [0.9, 0.1, 0.8, 0.2, 0.5, 0.5, 0.2, 0.8, 0.1, 0.9];
        tied(&[-3.0, -2.0, 0.0, 2.0, 3.0], &r, &Options { max_iter: 4, tol: 0.0, ..opts(kind) }, 2);
        // Two identical components: every point is a tie.
        for point in 0..5 {
            tied(&[-3.0, -2.0, 0.5, 2.0, 7.0], &[0.5; 10], &opts(kind), point);
        }
    }
}

/// Right fits pass the checker over the admitted range: offsets, scales, tiny responsibilities, extreme sample weights.
#[test]
fn checker_accepts_the_whole_range() {
    let mut rng = Rng(18);
    for case in 0..1200 {
        let kind = KINDS[case % 4];
        let (d, k, n) = (1 + rng.below(3), 2, 60);
        let offset: f64 = [0.0, 1e6, 1e8, 1e10, 1e12][case / 4 % 5];
        let size = [1.0, 1e-100, 1e100, 1e130, 1e-30][case / 20 % 5];
        let offset = if size == 1e130 { offset.min(1e8) } else { offset };
        let x: Vec<f64> = cloud(&mut rng, n, d, k, 2.0).iter().map(|v| (v + offset) * size).collect();
        let mut r = soft(&mut rng, n, k);
        if case % 3 == 0 {
            // the second component has very little of everything
            r.chunks_mut(2).for_each(|r| (r[0], r[1]) = (1.0, r[1] * 1e-250));
        }
        let tiny = case % 3 == 0;
        let unit = [1.0, 1e100, 1e-300][case % 7 % 3];
        let w: Vec<f64> = (0..n).map(|_| rng.below(4) as f64 / 3.0 * unit).collect();
        let o = Options { max_iter: if tiny { 0 } else { rng.below(8) as u32 }, sample_weight: (case % 2 == 0).then_some(&w), ..pure(kind, 0, 1e-3) };
        if tiny && case % 2 == 0 && unit == 1e-300 {
            continue; // 1e-550 of the first component's mass is no f64 weight
        }
        let f = run(&x, d, k, &r, &o).unwrap_or_else(|e| panic!("case {case} {kind:?}: {e}"));
        let q = problem(&x, d, k, &o);
        check::verify(&q, &check::start(&q, &r).unwrap(), &claim(&f, &x), 1e-9).unwrap_or_else(|e| panic!("case {case} {kind:?} offset {offset} size {size}: {e}"));
    }
}

#[test]
fn sums_do_not_overflow() {
    // ln p up to -5e305, 2000 points: the sum is beyond f64, the mean is not.
    let x: Vec<f64> = [1e140, -1e140, 0.0, 1.0].repeat(500);
    let init = Init { weights: Some(&[1.0]), means: Some(&[0.0]), precisions: Some(&[1e26]), ..Init::default() };
    let start = |x: &[f64], init: &Init, o: &Options| fit(&Data::new(x, x.len(), 1).unwrap(), 1, init, o, &mut quiet()).unwrap();
    let o = pure(Kind::Diag, 0, 0.0);
    close(&[start(&x, &init, &o).final_bound / 2.5e305], &[-1.0], 1e-14);
    let init = Init { precisions: Some(&[1.0]), ..init };
    let f = start(&[1e105, 2e105], &init, &Options { sample_weight: Some(&[1e100; 2]), ..o.clone() });
    close(&[f.final_bound / 1.25e210, f.total_weight / 2e100], &[-1.0, 1.0], 1e-14);
    // Weighted scatter beyond f64: 28.5 / 6
    for (scale, w) in [(1e105, 1e100), (1e139, 1e30), (1e-130, 1e-300), (1e139, 5e-324), (1e139, 1e100)] {
        let x = [1.0, 2.0, 4.0, 7.0, 3.5, 6.5].map(|v| v * scale);
        for kind in KINDS {
            let f = run(&x, 1, 1, &[1.0; 6], &Options { sample_weight: Some(&[w; 6]), ..pure(kind, 3, 0.0) }).unwrap();
            assert!((f.model.covariances()[0] / scale / scale / 4.75 - 1.0).abs() < 1e-14, "{scale:e} {w:e}");
        }
    }
}

/// r (x - mu)^2 far below the normal range.
#[test]
fn tiny_responsibilities() {
    let v = [1.0, 0.7, 0.3, 0.9, 0.5, 0.2];
    let base = [1.0, 2.0, 4.0, 7.0, 3.5, 6.5];
    let at = |size: f64, small: f64, kind| {
        let x = base.map(|v| v * size);
        let r: Vec<f64> = v.iter().flat_map(|v| if small == 0.5 { [1.0 - v / 2.0, v / 2.0] } else { [1.0, v * small] }).collect();
        run(&x, 1, 2, &r, &pure(kind, 0, 0.0)).unwrap().model.covariances()[1] / size / size
    };
    for kind in [Kind::Full, Kind::Diag, Kind::Spherical] {
        let want = at(1.0, 0.5, kind);
        for (size, small) in [(1e-36, 1e-250), (1e-15, 1e-290), (1e-130, 1e-300), (1e130, 1e-300)] {
            close(&[at(size, small, kind)], &[want], 1e-14);
        }
    }
}

#[test]
fn rows_of_weight_zero_do_not_count() {
    for kind in KINDS {
        let x = [0.0, 1.0, 2.0, 1e139];
        let init = Init { weights: Some(&[1.0]), means: Some(&[0.0]), precisions: Some(&[1e100]), ..Init::default() };
        let with = fit(&Data::new(&x, 4, 1).unwrap(), 1, &init, &Options { sample_weight: Some(&[1.0, 1.0, 1.0, 0.0]), ..opts(kind) }, &mut quiet()).unwrap();
        let without = fit(&Data::new(&x[..3], 3, 1).unwrap(), 1, &init, &opts(kind), &mut quiet()).unwrap();
        assert_eq!((&with.model, &with.history, with.final_bound), (&without.model, &without.history, without.final_bound));
        let z = [0.0, 1e-20, 2e-20, 1e140];
        let f = run(&z, 1, 1, &[1.0; 4], &Options { sample_weight: Some(&[1.0, 1.0, 1.0, 0.0]), ..pure(kind, 5, 0.0) }).unwrap();
        close(&[f.model.covariances()[0] * 1e40], &[2.0 / 3.0], 1e-14);
        assert_eq!(f.labels, [0; 4]);
        assert!(f.final_bound.is_finite());
        assert_eq!(f.model.posterior(&Data::new(&z, 4, 1).unwrap(), &mut quiet()), Err(Error::FarPoint { row: 3 }));
// Any positive weight counts: 1e-300 (1e140)^2 / 3
        let f = run(&z, 1, 1, &[1.0; 4], &Options { sample_weight: Some(&[1.0, 1.0, 1.0, 1e-300]), ..pure(kind, 5, 0.0) }).unwrap();
        close(&[f.model.covariances()[0] * 3e20], &[1.0], 1e-14);
    }
}

/// Rows are numbered over all blocks.
#[test]
fn far_point_after_many_rows() {
    let m = Model::new(Kind::Diag, 1, 1, &[1.0], &[0.0], &[1e200], &mut quiet()).unwrap();
    let mut x = vec![0.0; 1000];
    x[777] = 1e100;
    assert_eq!(m.posterior(&Data::new(&x, 1000, 1).unwrap(), &mut quiet()), Err(Error::FarPoint { row: 777 }));
}

#[test]
fn tolerances_and_ranges() {
    let x = [0.0, 1.0, 2.0, 5.0];
    let data = Data::new(&x, 4, 1).unwrap();
    // K > n, with R of the right length
    let r = [0.2; 20];
    assert_eq!(fit(&data, 5, &from_resp(&r), &opts(Kind::Diag), &mut quiet()), Err(Error::Shape("K must not exceed n")));
    assert!(run(&x, 1, 4, &[0.25; 16], &opts(Kind::Diag)).is_ok());
    // Rows of R: 1e-8
    for (e, ok) in [(9e-9, true), (-9e-9, true), (1.1e-8, false), (-1.1e-8, false)] {
        assert_eq!(run(&x, 1, 2, &[0.5, 0.5, 0.5, 0.5, 0.5, 0.5 + e, 0.5, 0.5], &opts(Kind::Diag)).is_ok(), ok);
    }
    // Option ranges
    let one = [1.0; 4];
    let with = |o: Options| run(&x, 1, 1, &one, &o).map(|_| ());
    assert!(with(Options { reg: 1e140, ..opts(Kind::Diag) }).is_ok() && with(Options { mass_floor: 1.0, ..opts(Kind::Diag) }).is_ok());
    assert!(matches!(with(Options { reg: 1.1e140, ..opts(Kind::Diag) }), Err(Error::Option(_))));
    assert!(matches!(with(Options { mass_floor: 1.1, ..opts(Kind::Diag) }), Err(Error::Option(_))));
    assert!(with(Options { max_iter: u32::MAX, ..opts(Kind::Diag) }).is_ok());
    let o = opts(Kind::Diag);
    assert!(with(Options { sample_weight: Some(&[1e100; 4]), ..o.clone() }).is_ok());
    assert!(matches!(with(Options { sample_weight: Some(&[1.1e100; 4]), ..o.clone() }), Err(Error::OutOfRange { .. })));
}

#[test]
fn given_precisions() {
    let new = |kind, d: usize, p: &[f64]| Model::new(kind, 1, d, &[1.0], &vec![0.0; d], p, &mut quiet());
    // The mean of the two triangles; differences up to 1e-8 of the size
    let m = new(Kind::Full, 2, &[4.0, 1.0 + 1e-8, 1.0 - 1e-8, 4.0]).unwrap();
    close(m.covariances(), &[4.0 / 15.0, -1.0 / 15.0, -1.0 / 15.0, 4.0 / 15.0], 1e-15);
    assert!(new(Kind::Full, 2, &[4.0, 1.0 + 3.9e-8, 1.0, 4.0]).is_ok());
    assert!(matches!(new(Kind::Full, 2, &[4.0, 1.0 + 4.1e-8, 1.0, 4.0]), Err(Error::Asymmetric { component: Some(0), row: 1, col: 0 })));
    // Nearly singular ones are taken: the lax rule
    let e = 2f64.powi(-50);
    assert!(new(Kind::Full, 2, &[1.0, 1.0 - e, 1.0 - e, 1.0]).is_ok());
    // Smallest precision
    assert!(new(Kind::Diag, 1, &[1.1e-280]).is_ok() && new(Kind::Full, 1, &[1.1e-280]).is_ok());
    assert!(matches!(new(Kind::Diag, 1, &[0.9e-280]), Err(Error::OutOfRange { .. })));
    assert!(matches!(new(Kind::Full, 1, &[0.9e-280]), Err(Error::Singular { .. })));
}

/// The thresholds of SPEC.md for singular covariances, from both sides.
#[test]
fn singular_thresholds() {
    let state = |x: &[f64], d: usize, o: &Options| match run(x, d, 1, &vec![1.0; x.len() / d], o) {
        Ok(_) => true,
        Err(Error::Singular { .. }) => false,
        Err(e) => panic!("{e}"),
    };
    // Variance 1e-280
    for kind in KINDS {
        assert!(state(&[1.1e-140, -1.1e-140], 1, &pure(kind, 0, 0.0)) && !state(&[0.9e-140, -0.9e-140], 1, &pure(kind, 0, 0.0)));
    }
    // Second pivot q^2 against the diagonal 1 + q^2, exactly: points (1, 1 + q), (1, 1 - q) and their negatives. The bound is 12 u = 1.33e-15.
    for (q, ok) in [(2f64.powi(-24), true), (2f64.powi(-25), false)] {
        let x = [1.0, 1.0 + q, 1.0, 1.0 - q, -1.0, -1.0 - q, -1.0, q - 1.0];
        assert_eq!(state(&x, 2, &pure(Kind::Full, 0, 0.0)), ok, "{q:e}");
        assert_eq!(state(&x, 2, &pure(Kind::Tied, 0, 0.0)), ok);
        assert!(state(&x, 2, &Options { strict_singular: false, ..pure(Kind::Full, 0, 0.0) }));
    }
    // Noise of the mean: (4 u mean)^2 with mean 2^30 is 2^-42; the spacing there is 2^-22, the variance of +-1 step 2^-44.
    let c = 2f64.powi(30);
    let s = 2f64.powi(-22);
    for kind in KINDS {
        assert!(!state(&[c - s, c + s], 1, &pure(kind, 0, 0.0)) && state(&[c - 3.0 * s, c + 3.0 * s], 1, &pure(kind, 0, 0.0)));
        // Off once reg is added
        assert!(state(&[c - s, c + s], 1, &Options { reg: 1e-20, ..pure(kind, 0, 0.0) }));
    }
    // Spherical: the mean of the squares over the coordinates. (c, 0) with variances (2^-44, 0.9 * 2^-42): the mean is between half of 2^-42 and all of it
    let y = 2f64.powi(-21) * 0.95;
    assert!(state(&[c - s, y, c + s, -y], 2, &pure(Kind::Spherical, 0, 0.0)));
    // Tied: weighted over the components. One far component of 1 in 8 points with variance s^2, the others at 0 with spread y.
    let mut x: Vec<f64> = (0..14).map(|i| if i % 2 == 0 { y } else { -y }).collect();
    x.extend([c - s, c + s]);
    let r: Vec<f64> = (0..16).flat_map(|i| [(i > 13) as u8 as f64, (i < 14) as u8 as f64]).collect();
    assert!(run(&x, 1, 2, &r, &pure(Kind::Tied, 0, 0.0)).is_ok());
}

/// Every loop asks: long inputs in each direction, stopped at the first, a middle and the last question.
#[test]
fn cancel_everywhere() {
    let all = |name: &str, least: usize, run: &mut dyn FnMut(Cancel) -> Result<(), Error>| {
        let mut polls = 0;
        run(&mut || { polls += 1; false }).unwrap();
        assert!(polls >= least, "{name}: {polls}");
        for stop in [1, polls / 2, polls] {
            let mut c = 0;
            assert_eq!(run(&mut || { c += 1; c >= stop }), Err(Error::Cancelled), "{name}");
            assert_eq!(c, stop, "{name}");
        }
    };
    let d = 2 << 20;
    let x: Vec<f64> = (0..4 * d).map(|i| (i / d) as f64).collect();
    let wide = Data::new(&x, 4, d).unwrap();
    for kind in [Kind::Diag, Kind::Spherical] {
        // 8 passes over 4 x d numbers for the M-step, 3 x 2 for the two E-steps
        all("wide fit", 90, &mut |c| fit(&wide, 1, &from_resp(&[1.0; 4]), &Options { max_iter: 1, ..pure(kind, 1, 0.0) }, c).map(|_| ()));
        let m = run(&x, d, 1, &[1.0; 4], &pure(kind, 0, 0.0)).unwrap().model;
        all("wide scores", 24, &mut |c| m.score_samples(&wide, c).map(|_| ()));
        all("wide posterior", 24, &mut |c| m.posterior(&wide, c).map(|_| ()));
    }
    // Model::new
    let m = 200;
    let eye: Vec<f64> = (0..m * m).map(|i| (i % (m + 1) == 0) as u8 as f64).collect();
    all("from precisions", 12, &mut |c| Model::new(Kind::Tied, 1, m, &[1.0], &vec![0.0; m], &eye, c).map(|_| ()));
    all("diagonal precisions", 13, &mut |c| Model::new(Kind::Diag, 1, d, &[1.0], &x[..d], &vec![1.0; d], c).map(|_| ()));
    // Cholesky d^3 / 3 (counted as squares of row lengths) and inverse d^3 / 6: 13.5e6 operations for d = 300
    let (n, dd) = (2, 300);
    let y: Vec<f64> = (0..n * dd).map(|i| (i % 7) as f64).collect();
    all("matrices", 13, &mut |c| fit(&Data::new(&y, n, dd).unwrap(), 1, &from_resp(&[1.0; 2]), &Options { max_iter: 0, reg: 1.0, ..opts(Kind::Full) }, c).map(|_| ()));
    // Checks and copies of a large R, and many points
    let (n, k) = (4096, 1024);
    let r = vec![1.0 / k as f64; n * k];
    let z: Vec<f64> = (0..n).map(|i| i as f64).collect();
    let mut polls = 0;
    fit(&Data::new(&z, n, 1).unwrap(), k, &from_resp(&r), &Options { max_iter: 0, ..opts(Kind::Diag) }, &mut || { polls += 1; false }).unwrap();
    assert!(polls >= 60, "{polls}");
    let mut c = 0;
    // R alone: values, signs, sums and the copy are 4 passes over 2^22 numbers.
    let bad: Vec<f64> = r.iter().enumerate().map(|(i, v)| if i == n * k - 1 { 0.5 } else { *v }).collect();
    assert!(matches!(fit(&Data::new(&z, n, 1).unwrap(), k, &from_resp(&bad), &opts(Kind::Diag), &mut || { c += 1; false }), Err(Error::Sum { .. })));
    assert!(c >= 12, "{c}");
    let n = 3 << 20;
    let z: Vec<f64> = (0..n).map(|i| (i % 5) as f64).collect();
    let ones = vec![1.0; n];
    all("weights", 60, &mut |c| fit(&Data::new(&z, n, 1).unwrap(), 1, &from_resp(&ones), &Options { sample_weight: Some(&ones), max_iter: 0, ..opts(Kind::Diag) }, c).map(|_| ()));
}

/// Loops over the numbers of one long input, each counted: leaving one of them out loses at least four questions.
#[test]
fn every_pass_is_counted() {
    let n = 4 << 20;
    let count = |run: &mut dyn FnMut(Cancel) -> Result<(), Error>| {
        let mut polls = 0;
        run(&mut || { polls += 1; false }).unwrap();
        polls
    };
    let (ones, zeros, share) = (vec![1.0; n], vec![0.0; n], vec![1.0 / n as f64; n]);
    // Weights: values, signs, sum, copy. Means: values, copy. Precisions: values, 1/p (4), square roots (4). 15 passes in all.
    for kind in [Kind::Diag, Kind::Spherical] {
        let polls = count(&mut |c| Model::new(kind, n, 1, &share, &zeros, &ones, c).map(|_| ()));
        assert!((58..=60).contains(&polls), "{kind:?}: {polls}");
    }
    // Sample weights add 15 passes: values, signs, maximum, sum (2), and 4 + 8 for 1 + 1 when R is scaled.
    let z: Vec<f64> = (0..n).map(|i| (i % 5) as f64).collect();
    let data = Data::new(&z, n, 1).unwrap();
    let o = Options { max_iter: 0, ..opts(Kind::Diag) };
    let plain = count(&mut |c| fit(&data, 1, &from_resp(&ones), &o, c).map(|_| ()));
    let weighted = count(&mut |c| fit(&data, 1, &from_resp(&ones), &Options { sample_weight: Some(&ones), ..o.clone() }, c).map(|_| ()));
    assert!((59..=61).contains(&(weighted - plain)), "{weighted} {plain}");
    // One point with many coordinates. M-step: 1 + 1 + 1, 1 + 3 + 1, 4 + 1, division, reg; 1/sqrt 4; E-step 8 + 1 + 1 + 1. 30 passes in all.
    // Given means are checked and copied: 2 more.
    let one = Data::new(&z, 1, n).unwrap();
    let whole = count(&mut |c| fit(&one, 1, &from_resp(&[1.0]), &o, c).map(|_| ()));
    let given = count(&mut |c| fit(&one, 1, &Init { means: Some(&zeros), ..from_resp(&[1.0]) }, &o, c).map(|_| ()));
    assert!((7..=9).contains(&(given - whole)), "{given} {whole}");
    assert!((119..=121).contains(&whole), "{whole}");
    // Two points, Spherical. M-step: 2 + 2 + 1, 2 + 6 + 2, 4 + 1, 1 for the mean variance, 4 for the threshold;
    // E-step 2 + 2 + 2. 31 passes in all.
    let y: Vec<f64> = (0..2 * n).map(|i| (i / n) as f64).collect();
    let round = count(&mut |c| fit(&Data::new(&y, 2, n).unwrap(), 1, &from_resp(&[1.0; 2]), &pure(Kind::Spherical, 0, 0.0), c).map(|_| ()));
    assert!((123..=125).contains(&round), "{round}");
}

/// Groups far apart: every responsibility is 0 or 1, and nothing near that may pass, however large |l| of the other component is.
#[test]
fn checker_refuses_a_soft_posterior_of_far_groups() {
    let ask = |x: &[f64], kind: Kind| {
        let n = x.len();
        let r: Vec<f64> = (0..n).flat_map(|i| [(i < n / 2) as u8 as f64, (i >= n / 2) as u8 as f64]).collect();
        let o = opts(kind);
        let f = run(x, 1, 2, &r, &o).unwrap();
        let good = claim(&f, x);
        assert_eq!(good.resp, r);
        let q = problem(x, 1, 2, &o);
        let start = check::start(&q, &r).unwrap();
        check::verify(&q, &start, &good, 1e-9).unwrap();
        let own = params(&f.model);
        for off in [0.4, 0.1, 1e-3, 1e-6, 1e-8] {
            // All points, and one alone.
            for only in [None, Some(n - 1)] {
                let mut c = good.clone();
                for (i, v) in c.resp.iter_mut().enumerate().filter(|(i, _)| only.is_none_or(|p| i / 2 == p)) {
                    *v = if r[i] == 1.0 { 1.0 - off } else { off };
                }
                assert!(check::verify(&q, &start, &c, 1e-9).is_err(), "{kind:?}: {off} was accepted by verify");
                let s = check::Scores { log_prob: &c.log_prob, posterior: Some((&c.resp, &c.labels)) };
                assert!(check::verify_scores(&own, x, 1, None, &s, 1e-9).is_err(), "{kind:?}: {off} was accepted by verify_scores");
            }
        }
        // A point far from both components, where both terms are large.
        let y = [x[n - 1] * 3.0 + 1e5];
        let p = f.model.posterior(&Data::new(&y, 1, 1).unwrap(), &mut quiet()).unwrap();
        let scores = |r: &[f64]| check::verify_scores(&own, &y, 1, None, &check::Scores { log_prob: &p.log_prob, posterior: Some((r, &p.labels)) }, 1e-9);
        scores(&p.resp).unwrap();
        let soft: Vec<f64> = p.resp.iter().map(|&v| if v > 0.5 { 0.6 } else { 0.4 }).collect();
        assert!(scores(&soft).is_err(), "{kind:?}: a soft posterior far from both");
    };
    for kind in KINDS {
        for apart in [1e3, 1e4, 1e5, 1e6] {
            ask(&[0.0, 1.0, 2.0, apart, apart + 1.0, apart + 2.0], kind);
        }
        // Times in seconds, two sessions a day apart.
        let t: Vec<f64> = (0..40).map(|i| 1.7e9 + if i < 20 { 0.0 } else { 86400.0 } + (i * 7 % 20) as f64 / 6.0).collect();
        ask(&t, kind);
    }
}

/// Both terms are large (-4900 and -5000) and the smaller responsibility is about 1e-43: it cannot make room for the other.
#[test]
fn checker_weighs_terms_by_their_responsibility() {
    let one = |v: f64| vec![check::d(v)];
    let p = check::Params { weights: vec![check::d(0.5); 2], means: vec![one(0.0), one(1.0)], cov: vec![one(1.0); 2] };
    let (ln_p, r) = check::normalise(&check::log_terms(&p, &[100.0], 1).unwrap());
    assert!(r[0] > 0.0 && r[0] < 1e-40);
    let ask = |r: [f64; 2]| check::verify_scores(&p, &[100.0], 1, None, &check::Scores { log_prob: &[ln_p], posterior: Some((&r, &[1])) }, 1e-9);
    ask([r[0], r[1]]).unwrap();
    ask([1e-10, 1.0 - 1e-10]).unwrap();
    assert!(ask([1e-6, 1.0 - 1e-6]).is_err() && ask([1e-8, 1.0 - 1e-8]).is_err());
}

/// Three components with terms near -5000 and unequal shares: moving a little of one responsibility to another is accepted just inside
/// tol (1 + r_c sum r_j (|l_c| + |l_j|)) and refused just outside it, worked out here from that formula.
#[test]
fn checker_tolerance_of_responsibilities() {
    // One point at 100, unit variances, means near 0: l = ln pi - (100 - mu)^2 / 2 - ln(2 pi) / 2.
    let means = [0.0, 0.004, -0.003];
    let weights = [0.2, 0.3, 0.5];
    let one = |v: f64| vec![check::d(v)];
    let p = check::Params { weights: weights.iter().map(|&v| check::d(v)).collect(), means: means.iter().map(|&v| one(v)).collect(), cov: vec![one(1.0); 3] };
    let l: Vec<f64> = (0..3).map(|j| weights[j].ln() - 0.5 * (100.0 - means[j]).powi(2) - 0.5 * std::f64::consts::TAU.ln()).collect();
    let (ln_p, r) = check::normalise(&l);
    let label = (0..3).fold(0, |t, j| if r[j] > r[t] { j } else { t });
    let tol = 1e-9;
    let room = |c: usize| tol * (1.0 + (0..3).filter(|&j| j != c).map(|j| r[c] * r[j] * (l[c].abs() + l[j].abs())).sum::<f64>());
    for (a, b) in [(0, 1), (0, 2), (1, 0), (1, 2), (2, 0), (2, 1)] {
        for (part, good) in [(0.98, true), (1.02, false)] {
            let mut claim = r.clone();
            let by = part * room(a).min(room(b));
            (claim[a], claim[b]) = (claim[a] - by, claim[b] + by);
            let s = check::Scores { log_prob: &[ln_p], posterior: Some((&claim, &[label])) };
            assert_eq!(check::verify_scores(&p, &[100.0], 1, None, &s, tol).is_ok(), good, "{a} {b} {part}");
        }
    }
}

/// Nearly equal terms l_0 > l_1 near -5000 and the label 1: accepted while the gap is below tol (1 + |l|), refused above, although the
/// claimed responsibilities are within their own tolerance and favour the label.
#[test]
fn checker_tolerance_of_labels() {
    let one = |v: f64| vec![check::d(v)];
    let tol = 1e-9;
    for (part, good) in [(0.9, true), (1.2, false)] {
        // The gap is about 100 (mu_0 - mu_1), and |l| about 5000.
        let mu = part * tol * 5001.6 / 100.0;
        let p = check::Params { weights: vec![check::d(0.5); 2], means: vec![one(mu), one(0.0)], cov: vec![one(1.0); 2] };
        let (ln_p, r) = check::normalise(&check::log_terms(&p, &[100.0], 1).unwrap());
        assert!(r[0] > r[1]);
        let s = check::Scores { log_prob: &[ln_p], posterior: Some((&[0.5 - 1e-12, 0.5 + 1e-12], &[1])) };
        assert_eq!(check::verify_scores(&p, &[100.0], 1, None, &s, tol).is_ok(), good, "{part}");
    }
}

/// The threshold of Spherical takes all coordinates: 1e8 in the first ones makes the tiny variance of the last ones rounding noise.
#[test]
fn spherical_threshold_of_many_coordinates() {
    let d = 8192;
    for (big, good) in [(1e8, false), (0.0, true)] {
        let x: Vec<f64> = (0..2 * d).map(|i| if i % d < d / 2 { big } else if i < d { 1e-9 } else { -1e-9 }).collect();
        assert_eq!(run(&x, d, 1, &[1.0; 2], &pure(Kind::Spherical, 0, 0.0)).is_ok(), good, "{big}");
    }
}

/// 2^53 + 1000 ones: a plain sum stays at 2^53.
#[test]
fn compensated_sum() {
    let mut w = vec![1.0; 1001];
    w[0] = 2f64.powi(53);
    let x: Vec<f64> = (0..1001).map(|i| (i % 7) as f64).collect();
    let f = run(&x, 1, 1, &vec![1.0; 1001], &Options { sample_weight: Some(&w), max_iter: 0, ..opts(Kind::Full) }).unwrap();
    assert_eq!(f.total_weight, 2f64.powi(53) + 1000.0);
}

/// Every density underflows at the last row, which has weight 0: label 0, not another one.
#[test]
fn label_of_a_row_without_density() {
    let x = [0.0, 1.0, 1.0, 1e139];
    let init = Init { weights: Some(&[0.5, 0.5]), means: Some(&[0.0, 1.0]), precisions: Some(&[1e100, 1e100]), ..Init::default() };
    let o = Options { sample_weight: Some(&[1.0, 1.0, 1.0, 0.0]), max_iter: 0, ..opts(Kind::Diag) };
    let data = Data::new(&x, 4, 1).unwrap();
    assert_eq!(fit(&data, 2, &init, &o, &mut quiet()).unwrap().labels, [0, 1, 1, 0]);
    let all = Options { sample_weight: None, ..o };
    assert_eq!(fit(&data, 2, &init, &all, &mut quiet()), Err(Error::FarPoint { row: 3 }));
}

/// A given precision with a pivot of 2^-51 passes whatever `strict_singular` says; the same matrix as a covariance would not.
#[test]
fn given_precisions_follow_the_lax_rule() {
    let p = [1.0, 1.0, 1.0, 1.0 + 2f64.powi(-51)];
    let x = [0.0, 0.0, 1.0, 1.0];
    let init = Init { weights: Some(&[1.0]), means: Some(&[0.0, 0.0]), precisions: Some(&p), ..Init::default() };
    for strict_singular in [true, false] {
        let o = Options { strict_singular, max_iter: 0, ..opts(Kind::Full) };
        assert!(fit(&Data::new(&x, 2, 2).unwrap(), 1, &init, &o, &mut quiet()).is_ok(), "{strict_singular}");
    }
    assert!(Model::new(Kind::Full, 1, 2, &[1.0], &[0.0, 0.0], &p, &mut quiet()).is_ok());
}

/// 7 to 17 columns, where the densities take several blocks of four columns: the whole fit against the second method.
#[test]
fn seven_to_seventeen_columns() {
    let mut rng = Rng(50);
    for d in 7..=17 {
        for k in 1..=3 {
            for kind in KINDS {
                let x = cloud(&mut rng, 60 * k + 131, d, k, 1.0);
                let r = soft(&mut rng, 60 * k + 131, k);
                let o = Options { reg: 1e-6, ..pure(kind, 3, 0.0) };
                let f = run(&x, d, k, &r, &o).unwrap();
                let q = problem(&x, d, k, &o);
                check::verify(&q, &check::start(&q, &r).unwrap(), &claim(&f, &x), 1e-9).unwrap_or_else(|e| panic!("{kind:?} d {d} K {k}: {e}"));
            }
        }
    }
}

/// One M-step and one E-step with 9 columns and 2 components, from neither this crate nor its checker: means, covariances, determinants and quadratic
/// forms in fractions, logarithms and exponentials with 60 digits. The mean log-likelihood, and the first responsibilities of rows 0 to 7.
#[test]
fn nine_columns_in_fractions() {
    let (n, d) = (40, 9);
    let x: Vec<f64> = (0..n * d).map(|t| (t / d, t % d)).map(|(i, j)| ((i * i * (j + 3) + 7 * i * j * j + 5 * j + i * j) % 23) as f64 - 11.0).collect();
    let r: Vec<f64> = (0..n).map(|i| (1 + 3 * i % 7) as f64 / 8.0).flat_map(|v| [v, 1.0 - v]).collect();
    let full = [0.30465626009764819, 0.19831459132906374, 0.89072938054650792, 0.16371039454974838, 0.53742820959344913, 0.40652548854164989, 0.58118798276514886, 0.4374951821817023];
    let tied = [0.44112351384718668, 0.4346994717024467, 0.59287486035183609, 0.45425222177690107, 0.48369254068455871, 0.47961127506181973, 0.59505241363448612, 0.41958636064111461];
    for (kind, bound, first) in [(Kind::Full, -28.207393468413944, full), (Kind::Tied, -28.437855015651391, tied)] {
        let f = run(&x, d, 2, &r, &pure(kind, 0, 0.0)).unwrap();
        close(&[f.final_bound], &[bound], 1e-13);
        let resp = f.model.posterior(&Data::new(&x, n, d).unwrap(), &mut quiet()).unwrap().resp;
        let got: Vec<f64> = resp.chunks(2).take(8).map(|r| r[0]).collect();
        close(&got, &first, 1e-12);
    }
}

/// Weights for more or fewer components than there are, whatever they sum to, beside the right number of them.
#[test]
fn weights_of_another_length() {
    let new = |w: &[f64]| Model::new(Kind::Diag, 2, 1, w, &[0.0, 1.0], &[1.0, 1.0], &mut quiet());
    for w in [&[1.0][..], &[0.5, 0.5, 0.0], &[]] {
        let e = new(w).unwrap_err();
        assert_eq!(e, Error::Shape("weights must have K entries"), "{w:?}");
        assert_eq!(e.to_string(), "wrong size: weights must have K entries");
    }
    assert_eq!(new(&[0.25, 0.75]).unwrap().weights(), [0.25, 0.75]);
}

/// The place of a negative entry behind the first 4096, which are looked at in parts.
#[test]
fn place_of_a_negative_entry() {
    let n = 5000;
    let x: Vec<f64> = (0..n).map(|i| (i % 7) as f64).collect();
    for at in [1, 4095, 4096, 7001, 2 * n - 1] {
        let mut r = vec![0.5; 2 * n];
        (r[at], r[at ^ 1]) = (-0.5, 1.5);
        let e = run(&x, 1, 2, &r, &opts(Kind::Diag)).unwrap_err();
        assert_eq!(e, Error::Negative { what: "responsibilities", index: at });
        assert_eq!(e.to_string(), format!("responsibilities[{at}] is negative"));
    }
    assert!(run(&x, 1, 2, &vec![0.5; 2 * n], &opts(Kind::Diag)).is_ok());
}
