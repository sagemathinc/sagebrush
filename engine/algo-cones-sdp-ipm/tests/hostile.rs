//! Degenerate, badly scaled and random small problems: no panic, and every claim holds by check/verify.rs.
mod common;
use common::*;
use nu_cone_sdp_ipm::*;

#[test]
fn degenerate_integer_problems() {
    // small integers, low rank, often without interior on one or both sides. b = A(X0), C = S0 + sum y0_i A_i with
    // X0, S0 psd: both sides are feasible, so infeasibility must never be claimed.
    let mut r = Rng(3);
    let mut count = [0usize; 4];
    for round in 0..1500 {
        let shape = [(1 + r.below(5), false), (1 + r.below(3), true)];
        let m = 1 + r.below(5);
        let mut items: Vec<Item> = Vec::new();
        for k in 1..=m {
            for (b, &(n, diag)) in shape.iter().enumerate() {
                for j in 0..n {
                    for i in if diag { j..=j } else { 0..=j } {
                        let v = r.below(5) as f64 - 2.0;
                        if r.below(3) == 0 && v != 0.0 {
                            items.push((k, b, i, j, v));
                        }
                    }
                }
            }
        }
        // sums of a few integer squares v v'
        let low_rank = |r: &mut Rng| -> Vec<Vec<Vec<f64>>> {
            shape.iter().map(|&(n, diag)| {
                let mut x = vec![vec![0.0; n]; n];
                for _ in 0..r.below(n + 1) {
                    let v: Vec<f64> = (0..n).map(|_| r.below(3) as f64 - 1.0).collect();
                    for i in 0..n {
                        for j in 0..n {
                            if !diag || i == j { x[i][j] += v[i] * v[j]; }
                        }
                    }
                }
                x
            }).collect()
        };
        let (x0, mut c) = (low_rank(&mut r), low_rank(&mut r));
        let mut b = vec![0.0; m];
        for &(k, bl, i, j, v) in &items {
            b[k - 1] += v * x0[bl][i][j] * if i == j { 1.0 } else { 2.0 };
        }
        let y0: Vec<f64> = (0..m).map(|_| r.below(3) as f64 - 1.0).collect();
        for &(k, bl, i, j, v) in &items {
            c[bl][i][j] += y0[k - 1] * v;
        }
        let mut value = 0.0;
        for (bl, &(n, diag)) in shape.iter().enumerate() {
            for j in 0..n {
                for i in if diag { j..=j } else { 0..=j } {
                    items.push((0, bl, i, j, c[bl][i][j]));
                    value += c[bl][i][j] * x0[bl][i][j] * if i == j { 1.0 } else { 2.0 };
                }
            }
        }
        let low: f64 = b.iter().zip(&y0).map(|(b, y)| b * y).sum();
        let d = data(&shape, &b, &items);
        let p = problem(&d);
        let s = match solve(&p, &Options::default(), &|| false) {
            Err(Error::Dependent { .. }) => { count[3] += 1; continue }
            Err(e) => panic!("{round}: {e}"),
            Ok(s) => s,
        };
        claim(&d, &s).unwrap_or_else(|e| panic!("{round}: {:?} {e}", s.status));
        match s.status {
            Status::Optimal => {
                count[0] += 1;
                // between the values of the two feasible points
                let t = 1e-6 * (1.0 + value.abs() + low.abs());
                assert!(s.primal_objective <= value + t && s.dual_objective >= low - t, "{round}");
                if let Some(y) = &s.dual_interior {
                    assert!(verify::least_eigenvalue(&d.shape, &d.slack(1.0, y)) > 0.0);
                    // the bound without assumptions, against the feasible X0
                    let (bound, _) = lower_bound_from_interior(&p, &s.y, y, &|| false).unwrap();
                    assert!(bound > f64::NEG_INFINITY && bound >= s.dual_objective - t);
                    d.check_bound(bound, value).unwrap();
                }
            }
            Status::IllPosed => count[1] += 1,
            Status::Stalled | Status::IterationLimit => count[2] += 1,
            other => panic!("{round}: {other:?} for a problem with feasible points on both sides"),
        }
        // the rigorous bound holds against the feasible X0, with its traces
        let tr: Vec<f64> = x0.iter().map(|x| (0..x.len()).map(|i| x[i][i]).sum()).collect();
        d.check_bound(lower_bound(&p, &s.y, &tr, &|| false).unwrap().bound, value).unwrap();
    }
    println!("optimal, ill-posed, stalled, dependent: {count:?}");
    // most of these have no interior point on one side or both, and so no bound for the value from there
    assert!(count[0] > 250 && count[0] + count[1] > 900);
}

#[test]
fn wild_scales_do_not_panic() {
    let mut r = Rng(9);
    let mut count = [0usize; 2];
    for round in 0..600 {
        let wide = [2, 10, 99][round % 3];
        let n = 1 + r.below(5);
        let shape = [(n, false), (2, true)];
        let m = 1 + r.below(4);
        let value = |r: &mut Rng| r.unit().max(1e-3) * 10f64.powi(r.below(2 * wide + 1) as i32 - wide as i32);
        let mut items: Vec<Item> = Vec::new();
        for k in 0..=m {
            for j in 0..n {
                for i in 0..=j {
                    if r.below(2) == 0 { let v = value(&mut r); items.push((k, 0, i, j, v)); }
                }
            }
            for i in 0..2 {
                if r.below(2) == 0 { let v = value(&mut r); items.push((k, 1, i, i, v)); }
            }
        }
        let items: Vec<Item> = items.into_iter().filter(|e| e.4.abs() >= 1e-100).collect();
        let b: Vec<f64> = (0..m).map(|_| value(&mut r).max(1e-100)).collect();
        let d = data(&shape, &b, &items);
        match solve(&problem(&d), &Options::default(), &|| false) {
            Ok(s) => {
                count[0] += 1;
                assert!(s.x.iter().chain(&s.s).flatten().chain(&s.y).all(|v| v.is_finite()), "{round}");
                if wide <= 10 && s.status == Status::Optimal {
                    claim(&d, &s).unwrap_or_else(|e| panic!("{round}: {e}"));
                }
            }
            Err(Error::Dependent { .. }) => count[1] += 1,
            Err(e) => panic!("{round}: {e}"),
        }
    }
    println!("solved, dependent: {count:?}");
}

#[test]
fn hidden_gaps_are_not_optimal() {
    // the gap example under a change of basis X -> T' X T (gap unchanged), beside a well-posed block
    let mut r = Rng(21);
    for round in 0..150 {
        let k = [0.0, 1.0, 1e4][round % 3];
        let t: Vec<Vec<f64>> = (0..3).map(|i| (0..3).map(|j| r.unit() + if i == j { 1.5 } else { 0.0 }).collect()).collect();
        let d: Vec<f64> = (0..3).map(|_| 10f64.powi(r.below(5) as i32 - 2)).collect();
        let c = 10f64.powi(-(r.below(7) as i32));
        let base = [[(2, 2, 1.0), (2, 2, 0.0)], [(0, 1, -c), (2, 2, -1.0)], [(1, 1, -1.0), (2, 2, 0.0)]];
        let mut items: Vec<Item> = Vec::new();
        for (mat, l) in base.iter().enumerate() {
            for j in 0..3 {
                for i in 0..=j {
                    // T M T' with rows scaled
                    let v: f64 = l.iter().map(|&(p, q, v)| v * if p == q { t[i][p] * t[j][q] } else { t[i][p] * t[j][q] + t[i][q] * t[j][p] }).sum();
                    items.push((mat, 0, i, j, v * d[i] * d[j]));
                }
            }
        }
        for i in 0..4 {
            items.push((3, 1, i, i, 1.0));
            items.push((0, 1, i, i, k * (i + 1) as f64));
        }
        let d = data(&[(3, false), (4, false)], &[-1.0, 0.0, 1.0], &items);
        let s = solved(&d);
        assert_ne!(s.status, Status::Optimal, "{round}: {} {}", s.primal_objective, s.dual_objective);
        assert!(s.certificate.is_none());
    }
}
