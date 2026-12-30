//! Thousands of small problems against exact enumeration.
mod common;
use box_check::{exact, Data};
use common::*;
use qp_box::*;

/// kind 0: positive semidefinite B'B, 1: diagonally dominant, 2: any symmetric matrix.
fn problem(rng: &mut Rng, n: usize, kind: u64) -> (Vec<Vec<i64>>, Vec<i64>, Vec<Option<i64>>, Vec<Option<i64>>) {
    let mut h = vec![vec![0i64; n]; n];
    if kind == 0 {
        let rank = 1 + rng.below(n as u64 + 1) as usize;
        for _ in 0..rank {
            let b: Vec<i64> = (0..n).map(|_| rng.int(3)).collect();
            for i in 0..n { for j in 0..n { h[i][j] += b[i] * b[j]; } }
        }
    } else {
        for i in 0..n {
            for j in 0..i {
                let v = if rng.below(3) == 0 { 0 } else { rng.int(4) };
                (h[i][j], h[j][i]) = (v, v);
            }
        }
        for i in 0..n {
            h[i][i] = if kind == 1 { h[i].iter().map(|v| v.abs()).sum::<i64>() + rng.below(3) as i64 } else { rng.int(6) };
        }
    }
    let g = (0..n).map(|_| rng.int(8)).collect();
    let l: Vec<Option<i64>> = (0..n).map(|_| Some(rng.int(3))).collect();
    let u = l.iter().map(|l| l.map(|v| v + rng.below(5) as i64)).collect();
    (h, g, l, u)
}

fn data(h: &[Vec<i64>], g: &[i64], l: &[Option<i64>], u: &[Option<i64>]) -> Data {
    let f = |v: &[Option<i64>], none: f64| v.iter().map(|b| b.map_or(none, |b| b as f64)).collect();
    Data {
        h: h.iter().map(|r| r.iter().enumerate().filter(|e| *e.1 != 0).map(|(i, v)| (i, *v as f64)).collect()).collect(),
        g: g.iter().map(|v| *v as f64).collect(),
        l: f(l, -INF),
        u: f(u, INF),
    }
}

#[test]
fn convex_in_a_finite_box() {
    let mut rng = Rng(11);
    let mut degenerate = 0;
    for t in 0..6000 {
        let n = 1 + rng.below(6) as usize;
        let kind = rng.below(2);
        let (h, g, l, u) = problem(&mut rng, n, kind);
        let (f, all) = exact::least(&h, &g, &l, &u).unwrap();
        let d = data(&h, &g, &l, &u);
        let o = Options { curvature: Some(0.0), ..Options::default() };
        let start: Vec<f64> = (0..n).map(|_| rng.int(5) as f64).collect();
        let x0 = (t % 3 > 0).then_some(&start[..]);
        let s = solved(&d, x0, &o);
        assert_eq!(s.status, Status::Optimal, "{t}: {s:?} {d:?}");
        let f = exact::float(f);
        assert!((s.objective - f).abs() <= 1e-7 * (1.0 + f.abs()), "{t}: {} {f}", s.objective);
        assert!(s.objective - s.gap <= f + 1e-13 * (1.0 + f.abs()), "{t}: the gap isn't a bound: {} {} {f}", s.objective, s.gap);
        degenerate += (all.len() > 1) as usize;
        // the gap at points that aren't the best ones
        let s = solved(&d, x0, &Options { max_products: 1 + rng.below(4) as usize, ..o });
        assert!(s.objective - s.gap <= f + 1e-13 * (1.0 + f.abs()));
        // nothing promised: the same value, and no claim about it unless H is dominant
        let s = solved(&d, x0, &Options::default());
        assert!((s.objective - f).abs() <= 1e-7 * (1.0 + f.abs()), "{t}: {} {f}", s.objective);
        assert_eq!(s.status, if s.convexity == Convexity::Proved { Status::Optimal } else { Status::Converged });
    }
    assert!(degenerate > 20, "{degenerate}");
}

#[test]
fn indefinite_in_a_finite_box() {
    let mut rng = Rng(12);
    let (mut global, mut kkt) = (0, 0);
    for t in 0..6000 {
        let n = 1 + rng.below(5) as usize;
        let (h, g, l, u) = problem(&mut rng, n, 2);
        let Some((f, _)) = exact::least(&h, &g, &l, &u) else { continue };
        let d = data(&h, &g, &l, &u);
        let s = solved(&d, None, &Options::default());
        assert!(matches!(s.status, Status::KktPoint | Status::Converged | Status::Optimal), "{t}: {s:?} {d:?}");
        let f = exact::float(f);
        assert!(s.objective >= f - 1e-12 * (1.0 + f.abs()));
        let best = s.objective <= f + 1e-7 * (1.0 + f.abs());
        if s.status == Status::Optimal {
            assert!(best, "{t}: a wrong claim: {s:?} {d:?}");
        }
        kkt += (s.status == Status::KktPoint) as usize;
        global += best as usize;
    }
    assert!(kkt > 2000 && global > 3000, "{kkt} {global}");
}

/// Infinite bounds. Whether a least value exists is decided by the ray, which `solved` has checked, or by the gap or the exact answer.
#[test]
fn infinite_bounds() {
    let mut rng = Rng(13);
    let (mut rays, mut found, mut nearly) = (0, 0, 0);
    for t in 0..6000 {
        let n = 1 + rng.below(5) as usize;
        let kind = rng.below(3);
        let (h, g, mut l, mut u) = problem(&mut rng, n, kind);
        for j in 0..n {
            if rng.below(2) == 0 { l[j] = None }
            if rng.below(2) == 0 { u[j] = None }
        }
        let d = data(&h, &g, &l, &u);
        let s = solved(&d, None, &Options { curvature: (kind < 2).then_some(0.0), ..Options::default() });
        match s.status {
            Status::Unbounded => rays += 1,
            Status::NearlyUnbounded => nearly += 1,
            Status::Optimal | Status::Converged | Status::KktPoint => {
                found += 1;
                if kind < 2 {
                    // convex, with a point where r is 0 to rounding: the enumeration has the same value
                    if let Some((f, _)) = exact::least(&h, &g, &l, &u) {
                        let f = exact::float(f);
                        assert!((s.objective - f).abs() <= 1e-6 * (1.0 + f.abs()), "{t}: {} {f} {s:?} {d:?}", s.objective);
                    }
                }
            }
            _ => panic!("{t}: {s:?} {d:?}"),
        }
    }
    assert!(rays > 1000 && found > 1000 && nearly < 200, "{rays} {found} {nearly}");
}
