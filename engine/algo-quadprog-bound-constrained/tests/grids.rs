//! The test problems of the method's authors, against projected SOR, and larger ones against known solutions.
mod common;
use common::*;
use qp_box::*;

#[test]
fn torsion_obstacle_bearing() {
    let m = 24;
    for (name, d) in [("torsion 5", torsion(m, 5.0)), ("torsion 20", torsion(m, 20.0)), ("obstacle", obstacle(m)), ("bearing", bearing(m))] {
        let (x, change) = d.sor(1.75, 20000, 1e-15);
        assert!(change <= 1e-14, "{name} {change}");
        // the entries of the bearing are rounded, so dominance can fail by a unit in the last place: convexity is promised
        let o = Options { tol: 1e-11, curvature: Some(0.0), ..Options::default() };
        let s = solved(&d, None, &o);
        assert!(matches!(s.status, Status::Optimal | Status::Converged), "{name} {s:?}");
        let f = d.objective(&x);
        assert!((s.objective - f).abs() <= 1e-10 * f.abs(), "{name}: {} {f}", s.objective);
        for j in 0..x.len() {
            assert!((x[j] - s.x[j]).abs() < 1e-7, "{name} {j}");
            let near = |v: f64| v - d.l[j] < 1e-9 || d.u[j] - v < 1e-9;
            assert_eq!(near(x[j]), near(s.x[j]), "{name} {j}: {} {}", x[j], s.x[j]);
        }
    }
}

/// n up to 10^6: the solution is known, and the gap bounds the error of the value.
#[test]
fn large() {
    for n in [1usize, 10, 1000, 100_000, 1_000_000] {
        let mut rng = Rng(n as u64);
        // tridiagonal, dominant with margin 1/2
        let x: Vec<f64> = (0..n).map(|_| [0.0, 1.0, 0.25, 0.5][rng.below(4) as usize]).collect();
        let mut c = Csc { nrows: n, ncols: n, colptr: vec![0], ..Default::default() };
        for j in 0..n {
            if j > 0 {
                c.rowind.push(j - 1);
                c.values.push(-1.0);
            }
            c.rowind.push(j);
            c.values.push(2.5);
            c.colptr.push(c.rowind.len());
        }
        let g: Vec<f64> = (0..n).map(|j| {
            let hx = 2.5 * x[j] - if j > 0 { x[j - 1] } else { 0.0 } - if j + 1 < n { x[j + 1] } else { 0.0 };
            // a multiplier for the variables at a bound, 0 for some of them
            let y = rng.below(3) as f64;
            -hx + if x[j] == 0.0 { y } else if x[j] == 1.0 { -y } else { 0.0 }
        }).collect();
        let (l, u) = (vec![0.0; n], vec![1.0; n]);
        let s = solve(&Problem { h: Hessian::Sparse(&c), g: &g, l: &l, u: &u, x0: None }, &Options::default()).unwrap();
        assert_eq!((s.status, &s.convexity), (Status::Optimal, &Convexity::Proved), "{n}");
        let best: f64 = (0..n).map(|j| {
            let hx = 2.5 * x[j] - if j > 0 { x[j - 1] } else { 0.0 } - if j + 1 < n { x[j + 1] } else { 0.0 };
            x[j] * (0.5 * hx + g[j])
        }).sum();
        assert!(s.objective >= best - 1e-12 * n as f64 && s.objective - s.gap <= best + 1e-12 * n as f64);
        // |x - x*|^2 <= 2 gap / c
        let off: f64 = s.x.iter().zip(&x).map(|(a, b)| (a - b) * (a - b)).sum();
        assert!(off <= 4.0 * s.gap + 1e-20 * n as f64, "{n}: {off} {}", s.gap);
    }
}
