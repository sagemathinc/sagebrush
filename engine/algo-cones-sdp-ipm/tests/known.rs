//! Problems whose optimal value is known in closed form, every answer checked by check/verify.rs.
mod common;
use common::*;
use nu_cone_sdp_ipm::{lower_bound, solve, Options, Status};
use verify::jacobi;

fn random_symmetric(r: &mut Rng, n: usize) -> Vec<Vec<f64>> {
    let mut a = vec![vec![0.0; n]; n];
    for i in 0..n {
        for j in 0..=i {
            a[i][j] = r.unit();
            a[j][i] = a[i][j];
        }
    }
    a
}

fn upper(mat: usize, block: usize, a: &[Vec<f64>]) -> Vec<Item> {
    (0..a.len()).flat_map(|j| (0..=j).map(move |i| (i, j))).map(|(i, j)| (mat, block, i, j, a[i][j])).collect()
}

#[test]
fn least_eigenvalue_of_a_matrix() {
    let mut r = Rng(1);
    for n in [1, 2, 3, 5, 10, 30, 60] {
        let c = random_symmetric(&mut r, n);
        let mut it = upper(0, 0, &c);
        it.extend((0..n).map(|i| (1, 0, i, i, 1.0)));
        let d = data(&[(n, false)], &[1.0], &it);
        let low = jacobi(&c).into_iter().fold(f64::INFINITY, f64::min);
        let s = optimal(&d, low);
        // trace X = 1 is a proved trace bound here
        let b = lower_bound(&problem(&d), &s.y, &[1.0], &|| false).unwrap();
        d.check_bound(b.bound, low + 1e-14 * (n as f64)).unwrap();
        assert!(low - b.bound < 1e-7 * (1.0 + low.abs()), "{n}: {low} {}", b.bound);
    }
}

fn theta(n: usize, edges: &[(usize, usize)]) -> common::Data {
    let mut it: Vec<Item> = (0..n).flat_map(|j| (0..=j).map(move |i| (0, 0, i, j, -1.0))).collect();
    it.extend((0..n).map(|i| (1, 0, i, i, 1.0)));
    it.extend(edges.iter().enumerate().map(|(k, &(i, j))| (k + 2, 0, i, j, 1.0)));
    let mut b = vec![0.0; edges.len() + 1];
    b[0] = 1.0;
    data(&[(n, false)], &b, &it)
}

#[test]
fn lovasz_theta() {
    let cycle = |n: usize| (0..n).map(|i| (i, (i + 1) % n)).collect::<Vec<_>>();
    optimal(&theta(5, &cycle(5)), -5f64.sqrt());
    // odd cycles: n cos(pi/n) / (1 + cos(pi/n)) (Lovasz 1979, Corollary 5)
    for n in [7, 9, 21] {
        let c = (std::f64::consts::PI / n as f64).cos();
        optimal(&theta(n, &cycle(n)), -(n as f64) * c / (1.0 + c));
    }
    // perfect graphs: theta = independence number
    optimal(&theta(8, &cycle(8)), -4.0);
    let complete: Vec<_> = (0..6).flat_map(|i| (0..i).map(move |j| (i, j))).collect();
    optimal(&theta(6, &complete), -1.0);
    let bipartite: Vec<_> = (0..3).flat_map(|i| (3..8).map(move |j| (i, j))).collect();
    optimal(&theta(8, &bipartite), -5.0);
    // the Petersen graph: 4
    let mut p = Vec::new();
    for i in 0..5 {
        p.extend([(i, (i + 1) % 5), (i, i + 5), (i + 5, (i + 2) % 5 + 5)]);
    }
    optimal(&theta(10, &p), -4.0);
}

#[test]
fn max_cut_relaxation_of_c5() {
    // max sum over edges (1 - x_ij) / 2, x_ii = 1
    let mut it: Vec<Item> = (0..5).map(|i| (0, 0, i, (i + 1) % 5, 0.25)).collect();
    it.extend((0..5).map(|i| (i + 1, 0, i, i, 1.0)));
    let value = (25.0 + 5.0 * 5f64.sqrt()) / 8.0;
    let s = optimal(&data(&[(5, false)], &[1.0; 5], &it), 2.5 - value);
    assert!((2.5 - s.primal_objective - value).abs() < 1e-7);
}

#[test]
fn nearest_correlation_matrix() {
    // min t with X_ii = 1 and ||X - G||_F <= t, as the psd block [[t I, vec], [vec', t]]. For G with unit diagonal and
    // all off-diagonal elements g < -1/(n-1) the solution has all off-diagonal elements -1/(n-1), by symmetry.
    let (n, g) = (4usize, -0.6);
    let pairs: Vec<(usize, usize)> = (0..n).flat_map(|j| (0..j).map(move |i| (i, j))).collect();
    let k = pairs.len();
    let mut it: Vec<Item> = vec![(0, 1, k, k, 1.0)];
    let mut b = Vec::new();
    for i in 0..n {
        b.push(1.0);
        it.push((b.len(), 0, i, i, 1.0));
    }
    for (l, &(i, j)) in pairs.iter().enumerate() {
        // Z_(l,k) = sqrt 2 (X_ij - g)
        b.push(-g * 2f64.sqrt());
        it.push((b.len(), 1, l, k, 0.5));
        it.push((b.len(), 0, i, j, -0.5 * 2f64.sqrt()));
        // Z_ll = Z_kk
        b.push(0.0);
        it.push((b.len(), 1, l, l, 1.0));
        it.push((b.len(), 1, k, k, -1.0));
        for h in 0..l {
            b.push(0.0);
            it.push((b.len(), 1, h, l, 1.0));
        }
    }
    let value = ((n * (n - 1)) as f64).sqrt() * (-1.0 / 3.0 - g);
    let s = optimal(&data(&[(n, false), (k + 1, false)], &b, &it), value);
    assert!((s.x[0][1] + 1.0 / 3.0).abs() < 1e-6);
}

#[test]
fn diagonal_data_are_a_linear_program() {
    // max 3x + 5y, x <= 4, 2y <= 12, 3x + 2y <= 18: 36 at (2, 6); as diagonal blocks and as a dense block
    for dense in [false, true] {
        let it: Vec<Item> = [(0, 0, -3.0), (0, 1, -5.0), (1, 0, 1.0), (1, 2, 1.0), (2, 1, 2.0), (2, 3, 1.0), (3, 0, 3.0), (3, 1, 2.0), (3, 4, 1.0)].iter().map(|&(k, i, v)| (k, 0, i, i, v)).collect();
        let s = optimal(&data(&[(5, !dense)], &[4.0, 12.0, 18.0], &it), -36.0);
        let x = |i: usize| if dense { s.x[0][i * 6] } else { s.x[0][i] };
        assert!((x(0) - 2.0).abs() < 1e-6 && (x(1) - 6.0).abs() < 1e-6);
    }
}

#[test]
fn random_problems_with_built_in_optimum() {
    // X* and S* psd with X* S* = 0 (diagonal with complementary supports, turned by reflections); then
    // b = A(X*), C = S* + sum y_i A_i and the optimal value is b'y
    let mut r = Rng(7);
    let mut done = [0; 2];
    for round in 0..60 {
        let shape = [(1 + r.below(9), false), (1 + r.below(5), true), (1 + r.below(6), false)];
        let free: usize = shape.iter().map(|&(n, d)| if d { n } else { n * (n + 1) / 2 }).sum();
        let m = 1 + r.below(free.min(14));
        let mut items: Vec<Item> = Vec::new();
        for k in 1..=m {
            for (b, &(n, diag)) in shape.iter().enumerate() {
                for j in 0..n {
                    for i in if diag { j..=j } else { 0..=j } {
                        if round % 3 == 0 || r.below(3) == 0 {
                            items.push((k, b, i, j, r.unit() * 10f64.powi(r.below(3) as i32 - 1)));
                        }
                    }
                }
            }
        }
        if (1..=m).any(|k| !items.iter().any(|e| e.0 == k)) {
            continue;
        }
        let (mut xs, mut ss) = (Vec::new(), Vec::new());
        for &(n, diag) in &shape {
            let split = r.below(n + 1);
            let (mut x, mut s) = (vec![vec![0.0; n]; n], vec![vec![0.0; n]; n]);
            for i in 0..n {
                let v = 0.2 + r.unit().abs();
                if i < split { x[i][i] = v } else { s[i][i] = v }
            }
            if !diag {
                let v: Vec<f64> = (0..n).map(|_| r.unit()).collect();
                let vv: f64 = v.iter().map(|t| t * t).sum();
                for a in [&mut x, &mut s] {
                    let av: Vec<f64> = (0..n).map(|i| (0..n).map(|j| a[i][j] * v[j]).sum()).collect();
                    let vav: f64 = av.iter().zip(&v).map(|(p, q)| p * q).sum();
                    let old = a.clone();
                    for i in 0..n {
                        for j in 0..n {
                            let (i, j) = (i.min(j), i.max(j));
                            a[i][j] = old[i][j] - 2.0 / vv * (v[i] * av[j] + av[i] * v[j]) + 4.0 * vav / vv / vv * v[i] * v[j];
                            a[j][i] = a[i][j];
                        }
                    }
                }
            }
            xs.push(x);
            ss.push(s);
        }
        let y: Vec<f64> = (0..m).map(|_| r.unit()).collect();
        let mut b = vec![0.0; m];
        let mut c = ss.clone();
        for &(k, bl, i, j, v) in &items {
            b[k - 1] += if i == j { v * xs[bl][i][i] } else { 2.0 * v * xs[bl][i][j] };
            c[bl][i][j] += y[k - 1] * v;
        }
        for (bl, &(n, diag)) in shape.iter().enumerate() {
            for j in 0..n {
                for i in if diag { j..=j } else { 0..=j } {
                    items.push((0, bl, i, j, c[bl][i][j]));
                }
            }
        }
        let value: f64 = b.iter().zip(&y).map(|(b, y)| b * y).sum();
        let d = data(&shape, &b, &items);
        let s = match solve(&problem(&d), &Options::default(), &|| false) {
            Ok(s) => s,
            Err(e) => panic!("round {round}: {e}"),
        };
        claim(&d, &s).unwrap();
        // without an interior point on one side the solver may stop early, but it must not claim anything false
        assert!(!matches!(s.status, Status::PrimalInfeasible | Status::DualInfeasible), "round {round}");
        // about half of these have no interior point on one side and end as `IllPosed`; their values are right all the same
        if matches!(s.status, Status::Optimal | Status::IllPosed) {
            done[usize::from(s.status == Status::IllPosed)] += 1;
            assert!((s.primal_objective - value).abs() < 2e-6 * (1.0 + value.abs()), "round {round}: {} {value}", s.primal_objective);
        }
    }
    println!("optimal, ill-posed: {done:?}");
    assert!(done[0] >= 25 && done[0] + done[1] >= 55, "{done:?}");
}
