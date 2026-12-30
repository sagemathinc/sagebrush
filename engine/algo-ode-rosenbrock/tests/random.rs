//! Random stiff systems with a known solution.
mod common;
use common::*;
use common::solve;
use ode_rosenbrock::*;

/// y = g(t) + S e, where e_i' = -l_i e_i + c (nonlinear in e): with e(0) = 0 the solution is g; l_i from 0.1 to 1e8,
/// S a random matrix, M random. Jacobian by differences.
#[test]
fn known_solution() {
    systems(40);
}

/// cargo test --test random -- --ignored: about 8 s
#[test]
#[ignore]
fn known_solution_in_full() {
    systems(150);
}

fn systems(last: u64) {
    let mut worst = [0.0f64; 3];
    let mut count = 0;
    for seed in 1..=last {
        let mut r = Rng(seed);
        let n = 1 + (r.u() * 6.0) as usize;
        let l: Vec<f64> = (0..n).map(|_| 10f64.powf(-1.0 + 9.0 * r.u())).collect();
        let (w, p): (Vec<f64>, Vec<f64>) = (0..n).map(|_| (0.5 + 3.0 * r.u(), 6.0 * r.u())).unzip();
        let mut a = vec![0.0; n * n]; // S^-1
        for (i, x) in a.iter_mut().enumerate() {
            *x = r.s(0.6 / n as f64) + if i % (n + 1) == 0 { 1.0 } else { 0.0 };
        }
        let rows = |a: &[f64]| -> Vec<Vec<f64>> { a.chunks(n).map(|c| c.to_vec()).collect() };
        let mass: Vec<f64> = (0..n * n).map(|i| r.s(0.5 / n as f64) + if i % (n + 1) == 0 { 2.0 } else { 0.0 }).collect();
        let g = |t: f64| -> Vec<f64> { (0..n).map(|i| (w[i] * t + p[i]).sin()).collect() };
        let dg = |t: f64| -> Vec<f64> { (0..n).map(|i| w[i] * (w[i] * t + p[i]).cos()).collect() };
        let times = |m: &[f64], v: &[f64]| -> Vec<f64> { m.chunks(n).map(|r| r.iter().zip(v).map(|(a, b)| a * b).sum()).collect() };
        // S for exact use: solve once per unit vector
        let mut s = vec![0.0; n * n];
        for j in 0..n {
            let e = (0..n).map(|i| if i == j { 1.0 } else { 0.0 }).collect();
            for (i, x) in rosenbrock_check::linear_solve(rows(&a), e).unwrap().into_iter().enumerate() {
                s[i * n + j] = x;
            }
        }
        let f = |t: f64, y: &[f64], o: &mut [f64]| {
            let d: Vec<f64> = y.iter().zip(g(t)).map(|(y, g)| y - g).collect();
            let e = times(&a, &d);
            let de: Vec<f64> = (0..n).map(|i| -l[i] * (e[i] + 0.3 * e[i] * e[(i + 1) % n])).collect();
            let v: Vec<f64> = times(&s, &de).iter().zip(dg(t)).map(|(a, b)| a + b).collect();
            o.copy_from_slice(&times(&mass, &v));
        };
        for (k, m) in METHODS.into_iter().enumerate() {
            let tol = [1e-3, 1e-4, 1e-6][(seed % 3) as usize];
            let o = Options { rtol: tol, atol: Tol::Scalar(tol), mass: Some(mass.clone()), output: Output::Times((0..=50).map(|i| i as f64 * 0.1).collect()), max_steps: Some(1_000_000), ..Options::default() };
            let q = solve(&mut Fun(f), m, 0.0, 5.0, &g(0.0), &o).unwrap();
            let e = q.t.iter().zip(&q.y).flat_map(|(t, y)| y.iter().zip(g(*t)).map(|(a, b)| (a - b).abs()).collect::<Vec<_>>()).fold(0.0, f64::max);
            worst[k] = worst[k].max(if m == Method::Ode23s { e / tol.powf(2.0 / 3.0) } else { e / tol });
            count += 1;
        }
    }
    println!("{count} runs; largest error: ode23s {:.2} tol^(2/3), ROS3P {:.1} tol, Rodas5P {:.1} tol", worst[0], worst[1], worst[2]);
    assert!(worst[0] < 4.0 && worst[1] < 30.0 && worst[2] < 30.0);
}
