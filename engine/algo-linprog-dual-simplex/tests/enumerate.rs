//! Small integral problems against the enumeration of all bases in rational arithmetic (i128 determinants).
mod common;
use common::*;
use lp_dual::*;

/// Solves the k x k system with integral entries by Cramer's rule with fraction-free elimination: x = num / den.
fn rational(mut a: Vec<Vec<i128>>) -> Option<(Vec<i128>, i128)> {
    let k = a.len();
    let mut prev = 1i128;
    for i in 0..k {
        let p = (i..k).find(|&r| a[r][i] != 0)?;
        a.swap(i, p);
        for r in 0..k {
            if r != i {
                for t in 0..=k {
                    if t != i {
                        a[r][t] = (a[r][t] * a[i][i] - a[r][i] * a[i][t]) / prev;
                    }
                }
                a[r][i] = 0;
            }
        }
        prev = a[i][i];
    }
    Some((a.iter().map(|r| r[k]).collect(), prev))
}

/// The best vertex: every choice of n active constraints among bounds and rows. None if there is no vertex.
fn best_vertex(a: &[Vec<f64>], p: &Problem) -> Option<f64> {
    let n = p.n;
    let mut planes: Vec<(Vec<i128>, i128)> = Vec::new();
    let mut add = |r: Vec<i128>, l: f64, u: f64| {
        if l.is_finite() {
            planes.push((r.clone(), l as i128));
        }
        if u.is_finite() && u != l {
            planes.push((r, u as i128));
        }
    };
    for j in 0..n {
        add((0..n).map(|k| (k == j) as i128).collect(), p.l[j], p.u[j]);
    }
    for (i, r) in a.iter().enumerate() {
        add(r.iter().map(|v| *v as i128).collect(), p.rl[i], p.ru[i]);
    }
    let mut best: Option<(i128, i128)> = None;
    let mut pick: Vec<usize> = (0..n).collect();
    if planes.len() < n {
        return None;
    }
    loop {
        let sys = pick.iter().map(|&k| planes[k].0.iter().copied().chain([planes[k].1]).collect()).collect();
        if let Some((mut x, mut den)) = rational(sys) {
            if den < 0 {
                den = -den;
                x.iter_mut().for_each(|v| *v = -*v);
            }
            let ok = |v: i128, l: f64, u: f64| {
                (l.is_infinite() || v >= l as i128 * den) && (u.is_infinite() || v <= u as i128 * den)
            };
            let dot = |r: &[f64]| r.iter().zip(&x).map(|(c, x)| *c as i128 * x).sum::<i128>();
            if (0..n).all(|j| ok(x[j], p.l[j], p.u[j])) && a.iter().enumerate().all(|(i, r)| ok(dot(r), p.rl[i], p.ru[i])) {
                let v = dot(&p.c);
                if best.is_none_or(|(b, d)| v * d < b * den) {
                    best = Some((v, den));
                }
            }
        }
        let mut i = n;
        loop {
            if i == 0 {
                return best.map(|(b, d)| b as f64 / d as f64);
            }
            i -= 1;
            if pick[i] < planes.len() - n + i {
                pick[i] += 1;
                for k in i + 1..n {
                    pick[k] = pick[k - 1] + 1;
                }
                break;
            }
        }
    }
}

#[test]
fn all_vertices() {
    let mut g = Rng(2024);
    let mut count = [0; 3];
    for round in 0..2000 {
        let n = if round % 50 == 0 { g.int(6, 8) } else { g.int(1, 5) } as usize;
        let m = g.int(1, if n > 5 { 3 } else { 5 }) as usize;
        let a: Vec<Vec<f64>> = (0..m).map(|_| (0..n).map(|_| g.int(-3, 3)).collect()).collect();
        let bounds = |g: &mut Rng, k: usize, kinds: i64| -> (Vec<f64>, Vec<f64>) {
            (0..k)
                .map(|_| {
                    let l = g.int(-3, 2);
                    match g.below(kinds) {
                        0 => (l, l + g.int(0, 3)),
                        1 => (l, INF),
                        2 => (-INF, l),
                        _ => (-INF, INF),
                    }
                })
                .unzip()
        };
        // every variable has a bound, so that a feasible problem has a vertex
        let (l, u) = bounds(&mut g, n, 3);
        let (rl, ru) = bounds(&mut g, m, 4);
        let c: Vec<f64> = (0..n).map(|_| g.int(-4, 4)).collect();
        let p = dense(&a, &c, &rl, &ru, &l, &u);
        let s = run(&p);
        let v = best_vertex(&a, &p);
        match s.status {
            Status::Optimal => {
                count[0] += 1;
                let v = v.expect("a vertex");
                assert!((s.objective - v).abs() < 1e-8 * (1.0 + v.abs()), "{} {v}", s.objective);
            }
            Status::Infeasible => {
                count[1] += 1;
                assert!(v.is_none());
                assert!(matches!(s.proof, Proof::Farkas { radius, .. } if radius == INF), "{:?}", s.proof);
            }
            _ => {
                count[2] += 1;
                assert!(v.is_some());
                assert!(matches!(s.proof, Proof::Ray { defect, .. } if defect == 0.0), "{:?}", s.proof);
            }
        }
    }
    assert!(count.iter().all(|c| *c > 200), "{count:?}");
}
