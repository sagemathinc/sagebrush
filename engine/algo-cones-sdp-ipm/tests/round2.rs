//! The findings of the first round of reviews, and searches for more of the same kind.
mod common;
use common::*;
use nu_cone_sdp_ipm::*;

fn lp(a: &[&[f64]], b: &[f64], c: &[f64]) -> Data {
    let row = |k: usize, r: &[f64]| r.iter().enumerate().filter(|(_, v)| **v != 0.0).map(|(j, &v)| (k, 0, j, j, v)).collect::<Vec<Item>>();
    let mut items = row(0, c);
    a.iter().enumerate().for_each(|(k, r)| items.extend(row(k + 1, r)));
    data(&[(c.len(), true)], b, &items)
}

/// `Optimal` promises both objectives within 10 tolerance (min(1, |b| |C|) + |<C,X>| + |b'y|) of the optimal value
fn near(s: &Solution, value: f64) -> bool {
    let e = (s.primal_objective - value).abs().max((s.dual_objective - value).abs());
    e <= 1.001e-7 * (1.0 + s.primal_objective.abs() + s.dual_objective.abs())
}

#[test]
fn residuals_show_the_rounding_in_s() {
    // X11 = 1, X22 = d^2 with a tiny d: S22 is about 1/d, and its last digit is above the tolerance
    for (k, tolerance) in [(27, 1e-10), (25, 1e-10), (26, 1e-9), (24, 1e-12), (27, 1e-8), (10, 1e-8)] {
        let d = 0.5f64.powi(k);
        let p = data(&[(2, false)], &[1.0, d * d], &[(0, 0, 0, 0, 0.7), (0, 0, 0, 1, 1.0), (0, 0, 1, 1, 0.3), (1, 0, 0, 0, 1.0), (2, 0, 1, 1, 1.0)]);
        let s = solve(&problem(&p), &Options { tolerance, ..Options::default() }, &|| false).unwrap();
        claim_at(&p, &s, tolerance).unwrap_or_else(|e| panic!("{k} {tolerance:e} {:?}: {e}", s.status));
    }
}

#[test]
fn optimal_values_of_small_linear_programs() {
    // a point with a small dual residual, but a wrong value, was called optimal
    let l1 = lp(&[&[-1.0, 5e5, -5e4]], &[-7e4], &[1.0, -499992.0, 50006.0]);
    let l2 = lp(&[&[-2.0, 5e3, -3e4, 3e6]], &[-8e3], &[-6.0, 15006.0, -89994.0, 9000006.0]);
    let l3 = lp(&[&[-1.0, -4e4]], &[-1e3], &[-3.0, -119999.0]);
    for (d, value) in [(&l1, 7e4), (&l2, -24e3), (&l3, -3e3)] {
        let s = solved(d);
        assert_eq!(s.status, Status::Optimal);
        assert!(near(&s, value), "{value} {} {}", s.primal_objective, s.dual_objective);
    }
    // these need not end as `Optimal`, but then not with a wrong value
    let l4 = lp(&[&[-3e-8, -4.0, -6.0], &[1e-8, 6.0, -8.0]], &[-21.0, 21.0], &[8e-8, 20.0, -3.0]);
    let l5 = lp(&[&[-0.01171875, -2048e6]], &[-18.0], &[-0.03515625, -6143983616.0]);
    for (d, value) in [(&l4, 84.0), (&l5, -54.0)] {
        let s = solved(d);
        assert!(s.status != Status::Optimal || near(&s, value), "{value} {} {}", s.primal_objective, s.dual_objective);
    }
}

#[test]
fn a_feasible_x_is_not_called_infeasible() {
    let d = lp(&[&[3.4e-11, 0.0874, 0.00289], &[6.64e-11, 0.115, 0.00449]], &[0.1538489963243004, 0.3004580398803985], &[-3.804184096053897e-12, 0.30598272467610693, 0.007702126629387403]);
    let s = solved(&d);
    assert!(matches!(s.status, Status::Optimal | Status::IllPosed), "{:?}", s.status);
}

/// Integer data with a built-in optimal value: x, s >= 0 complementary, b = A x, c = s + A'y. With `scaled` the
/// columns are multiplied by powers of 2 up to 2^14, with `turned` a dense block is changed by an integer basis change.
fn sweep(seed: u64, rounds: usize, scaled: bool, turned: bool) {
    let mut r = Rng(seed);
    let mut count = [0usize; 5];
    for round in 0..rounds {
        let n = 2 + r.below(4);
        let m = 1 + r.below(n - 1);
        let wide = [3, 30, 1000, 5_000_000][r.below(4)];
        let small = |r: &mut Rng, k: usize| r.below(2 * k + 1) as i64 - k as i64;
        let a: Vec<Vec<i64>> = (0..m).map(|_| (0..n).map(|_| (small(&mut r, 9) * 10i64.pow(r.below(7) as u32)).clamp(-wide, wide)).collect()).collect();
        if a.iter().any(|r| r.iter().all(|v| *v == 0)) {
            continue;
        }
        let (mut x, mut s) = (vec![0i64; n], vec![0i64; n]);
        for j in 0..n {
            let top = [5, 100, 90_000][r.below(3)];
            if r.below(2) == 0 { x[j] = 1 + r.below(top) as i64 } else { s[j] = 1 + r.below(9) as i64 }
        }
        let y: Vec<i64> = (0..m).map(|_| small(&mut r, 5)).collect();
        let b: Vec<f64> = a.iter().map(|r| r.iter().zip(&x).map(|(p, q)| p * q).sum::<i64>() as f64).collect();
        let c: Vec<i64> = (0..n).map(|j| s[j] + (0..m).map(|i| a[i][j] * y[i]).sum::<i64>()).collect();
        let value = c.iter().zip(&x).map(|(p, q)| p * q).sum::<i64>() as f64;
        let k: Vec<f64> = (0..n).map(|_| if scaled { 2f64.powi(small(&mut r, 14) as i32) } else { 1.0 }).collect();
        let g: Vec<f64> = (0..n).map(|_| if turned { small(&mut r, 3) as f64 } else { 0.0 }).collect();
        let mut items: Vec<Item> = Vec::new();
        for (mat, row) in std::iter::once(&c).chain(&a).enumerate() {
            let d: Vec<f64> = row.iter().zip(&k).map(|(v, k)| *v as f64 * k).collect();
            for i in 0..n {
                // T D T' with T = I + sum g_i e_(i+1) e_i'
                items.push((mat, 0, i, i, d[i] + if i > 0 { g[i - 1] * g[i - 1] * d[i - 1] } else { 0.0 }));
                if turned && i + 1 < n {
                    items.push((mat, 0, i, i + 1, d[i] * g[i]));
                }
            }
        }
        let d = data(&[(n, !turned)], &b, &items);
        let q = match solve(&problem(&d), &Options::default(), &|| false) {
            Ok(q) => q,
            Err(Error::Dependent { .. }) => { count[4] += 1; continue }
            Err(e) => panic!("{round}: {e}"),
        };
        claim(&d, &q).unwrap_or_else(|e| panic!("{seed} {round} {:?}: {e}", q.status));
        match q.status {
            Status::Optimal => {
                count[0] += 1;
                assert!(near(&q, value), "{seed} {round}: {value} {} {}", q.primal_objective, q.dual_objective);
            }
            Status::IllPosed => count[1] += 1,
            Status::Stalled | Status::IterationLimit => count[2] += 1,
            _ => {
                count[3] += 1;
                assert!(scaled || turned, "{seed} {round}: feasible, but {:?}", q.status);
                assert!(!matches!(q.certificate, Some(Certificate::Primal { proved: true, .. })), "{seed} {round}: a false proof");
            }
        }
    }
    println!("optimal, ill-posed, stalled, called infeasible, dependent: {count:?}");
    assert!(2 * count[0] > rounds - rounds / 5);
}

#[test]
fn integer_programs() {
    sweep(77, 8000, false, false);
}
#[test]
fn scaled_programs() {
    sweep(5, 8000, true, false);
}
#[test]
fn turned_programs() {
    sweep(6, 4000, false, true);
}
#[test]
fn turned_and_scaled_programs() {
    sweep(8, 4000, true, true);
}

#[test]
fn cancel_is_asked_at_every_lanczos_step() {
    let n = 48;
    let a: Vec<f64> = (0..n * n).map(|k| ((k / n) * (k % n)) as f64 % 7.0 + if k % (n + 1) == 0 { k as f64 } else { 0.0 }).collect();
    let calls = std::cell::Cell::new(0);
    least_eigenvalue_bound(&a, n, &|| { calls.set(calls.get() + 1); false }).unwrap();
    assert!(calls.get() > 20, "{}", calls.get());
}

#[test]
fn many_small_blocks_count_in_the_memory_estimate() {
    // measured peak without the repair: 191 MB for this problem
    let n = 200_000;
    let e: Vec<Entry> = (0..n).map(|block| Entry { mat: 1, block, row: 0, col: 0, value: 1.0 }).collect();
    let p = Problem::new(&vec![Block::Diag(1); n], &[1.0], &e).unwrap();
    let r = solve(&p, &Options { memory_cap: 1, ..Options::default() }, &|| false);
    assert!(matches!(r, Err(Error::Memory { needed, .. }) if needed > 280_000_000), "{r:?}");
}

#[test]
fn the_checker_refuses_what_the_specification_refuses() {
    // minimise 1e-9 x1 + 2e-9 x2, x1 + x2 = 1: twice the optimal value, hidden behind the 1 of 1 + |p| + |d|
    let d = lp(&[&[1.0, 1.0]], &[1.0], &[1e-9, 2e-9]);
    assert!(d.check_optimal(&[vec![0.0, 1.0]], &[1e-9], &[vec![0.0, 1e-9]], 1e-8).unwrap_err().contains("gap"));
    assert!(d.check_optimal(&[vec![1.0, 0.0]], &[1e-9], &[vec![0.0, 1e-9]], 1e-8).is_ok());
    // the wrong answer that was given for l1 above: the tolerances hold, the value is wrong
    let d = lp(&[&[-1.0, 5e5, -5e4]], &[-7e4], &[1.0, -499992.0, 50006.0]);
    let y = -1.00012;
    assert!(d.check_value(-7e4 * y, &[y], &[-0.99999], 1e-8).unwrap_err().contains("bound"));
    assert!(d.check_value(7e4, &[-1.0], &[-0.99999], 1e-8).is_ok());
    assert!(d.check_value(7e4, &[y], &[y], 1e-8).is_err());
    // measures that hide a rounding error
    let d = data(&[(1, true)], &[1.0], &[(0, 0, 0, 0, 0.3), (1, 0, 0, 0, 1.0)]);
    let y = -134217728.60302922;
    assert!(d.measures(&vec![vec![vec![1.0]]], &[y], &vec![vec![vec![0.3 - y]]])[5] > 1e-9);
}
