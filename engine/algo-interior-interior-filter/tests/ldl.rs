//! The factorisation: inertia against eigenvalues, residuals, singular and structured matrices.
mod common;
use common::Rng;
use nlp_interior_filter::ldl::*;

fn dense(n: usize, r: &[usize], c: &[usize], v: &[f64]) -> Vec<Vec<f64>> {
    let mut a = vec![vec![0.0; n]; n];
    for ((&i, &j), v) in r.iter().zip(c).zip(v) {
        a[i][j] += v;
        if i != j {
            a[j][i] += v;
        }
    }
    a
}
fn residual(a: &[Vec<f64>], x: &[f64], b: &[f64]) -> f64 {
    let mut w = 0.0f64;
    for (row, b) in a.iter().zip(b) {
        let (mut r, mut s) = (*b, b.abs());
        for (a, x) in row.iter().zip(x) {
            r -= a * x;
            s += (a * x).abs();
        }
        w = w.max(r.abs() / s.max(1e-300));
    }
    w
}

#[test]
fn inertia_is_right() {
    let mut rng = Rng(7);
    let (mut delayed, mut worst, mut skipped, mut singular) = (0, 0.0f64, 0, 0);
    for t in 0..600 {
        // [H J'; J 0] with sparse random parts, H often zero or indefinite; full-rank or not
        let (n, m) = (1 + rng.below(25), rng.below(12));
        let border = rng.below(3);
        let nn = n + m + border;
        let (mut r, mut c, mut v) = ((0..nn).collect::<Vec<_>>(), (0..nn).collect::<Vec<_>>(), vec![0.0; nn]);
        for x in v.iter_mut().take(n) {
            *x = if rng.below(3) == 0 { 0.0 } else { rng.sym() * 10f64.powi(rng.below(9) as i32 - 4) };
        }
        for i in 0..nn {
            for j in 0..i {
                if (i < n && rng.unit() < 0.1) || (i >= n && i < n + m && j < n && rng.unit() < 0.3) || (i >= n + m && rng.unit() < 0.5) {
                    r.push(i);
                    c.push(j);
                    v.push(if t % 2 == 0 { rng.sym() } else { (rng.below(7) as f64) - 3.0 });
                }
            }
        }
        let zd: Vec<bool> = (0..nn).map(|i| i >= n && i < n + m).collect();
        let s = Symbolic::new(nn, &r, &c, &zd, border, 1 << 22).unwrap();
        let f = s.factor(&v, 0.01, &mut || false).unwrap();
        delayed += f.delayed();
        // eigenvalues of the equilibrated matrix (a congruence: the same inertia, better separated)
        let a = dense(nn, &r, &c, &v);
        let mut sc = vec![1.0; nn];
        for _ in 0..30 {
            for i in 0..nn {
                let m = (0..nn).map(|j| (a[i][j] * sc[i] * sc[j]).abs()).fold(0.0, f64::max);
                if m > 0.0 {
                    sc[i] /= m.sqrt();
                }
            }
        }
        let e = nlp_check::eigenvalues((0..nn).map(|i| (0..nn).map(|j| a[i][j] * sc[i] * sc[j]).collect()).collect());
        if e.iter().any(|e| e.abs() > 1e-13 && e.abs() < 1e-9) {
            skipped += 1; // (too close to tell)
            continue;
        }
        let want = Inertia { pos: e.iter().filter(|e| **e > 1e-9).count(), neg: e.iter().filter(|e| **e < -1e-9).count(), zero: e.iter().filter(|e| e.abs() <= 1e-13).count() };
        assert_eq!(f.inertia(), want, "case {t}, n {n} m {m} border {border}");
        singular += usize::from(want.zero > 0);
        if want.zero == 0 {
            let b: Vec<f64> = (0..nn).map(|_| rng.sym()).collect();
            let mut x = b.clone();
            assert!(f.solve(&mut x));
            worst = worst.max(residual(&a, &x, &b));
        }
    }
    println!("skipped {skipped}, singular {singular}, delayed pivots {delayed}, largest backward error {worst:.1e}");
    assert!(skipped < 60 && delayed > 100 && worst < 1e-10);
}

#[test]
fn grid_and_dense() {
    // a KKT matrix on a 60 x 60 grid with one equation for each 3 variables
    let k = 60;
    let n = k * k;
    let m = n / 3;
    let (mut r, mut c, mut v) = (vec![], vec![], vec![]);
    let mut add = |i, j, x| {
        r.push(i);
        c.push(j);
        v.push(x);
    };
    for i in 0..n {
        add(i, i, 4.0);
        if i % k > 0 {
            add(i, i - 1, -1.0);
        }
        if i >= k {
            add(i, i - k, -1.0);
        }
    }
    for i in 0..m {
        for t in 0..3 {
            add(n + i, 3 * i + t, 1.0 + t as f64);
        }
    }
    let zd: Vec<bool> = (0..n + m).map(|i| i >= n).collect();
    let s = Symbolic::new(n + m, &r, &c, &zd, 0, 1 << 26).unwrap();
    let f = s.factor(&v, 0.01, &mut || false).unwrap();
    assert_eq!(f.inertia(), Inertia { pos: n, neg: m, zero: 0 });
    println!("grid: {} rows, {} entries (predicted {}), {} delayed", n + m, f.entries(), s.predicted_entries(), f.delayed());
    let mut x: Vec<f64> = (0..n + m).map(|i| (i % 7) as f64 - 3.0).collect();
    let b = x.clone();
    f.solve(&mut x);
    let mut res = b;
    for ((&i, &j), v) in r.iter().zip(&c).zip(&v) {
        res[i] -= v * x[j];
        if i != j {
            res[j] -= v * x[i];
        }
    }
    assert!(res.iter().all(|r| r.abs() < 1e-11));
    // dense, indefinite, zero diagonal
    let mut rng = Rng(3);
    let n = 300;
    let (mut r, mut c, mut v) = (vec![], vec![], vec![]);
    for i in 0..n {
        for j in 0..i {
            r.push(i);
            c.push(j);
            v.push(rng.sym());
        }
    }
    let s = Symbolic::new(n, &r, &c, &vec![false; n], 0, 1 << 22).unwrap();
    let f = s.factor(&v, 0.1, &mut || false).unwrap();
    assert_eq!(f.inertia().zero, 0);
    let b: Vec<f64> = (0..n).map(|_| rng.sym()).collect();
    let mut x = b.clone();
    f.solve(&mut x);
    assert!(residual(&dense(n, &r, &c, &v), &x, &b) < 1e-12);
}

#[test]
fn refusals() {
    assert!(matches!(Symbolic::new(2, &[0, 2], &[0, 0], &[false; 2], 0, 100), Err(LdlError::BadInput)));
    assert!(matches!(Symbolic::new(2, &[0], &[0], &[false; 2], 3, 100), Err(LdlError::BadInput)));
    let s = Symbolic::new(2, &[0, 1], &[0, 1], &[false; 2], 0, 100).unwrap();
    assert!(matches!(s.factor(&[1.0, f64::NAN], 0.1, &mut || false), Err(LdlError::NonFinite)));
    assert!(matches!(s.factor(&[1.0], 0.1, &mut || false), Err(LdlError::BadInput)));
    assert_eq!(s.factor(&[0.0, 0.0], 0.1, &mut || false).unwrap().inertia(), Inertia { pos: 0, neg: 0, zero: 2 });
    assert_eq!(s.factor(&[1e300, -1e-300], 0.1, &mut || false).unwrap().inertia(), Inertia { pos: 1, neg: 1, zero: 0 });
    let e = Symbolic::new(0, &[], &[], &[], 0, 10).unwrap();
    assert_eq!(e.factor(&[], 0.1, &mut || false).unwrap().inertia(), Inertia::default());
    let n = 400;
    let (r, c): (Vec<usize>, Vec<usize>) = (0..n).flat_map(|i| (0..=i).map(move |j| (i, j))).unzip();
    assert!(matches!(Symbolic::new(n, &r, &c, &vec![false; n], 0, 1000), Err(LdlError::TooLarge)));
    let s = Symbolic::new(n, &r, &c, &vec![false; n], 0, 1 << 20).unwrap();
    assert!(matches!(s.factor(&vec![1.0; r.len()], 0.1, &mut || true), Err(LdlError::Cancelled)));
}
