//! Against enumeration of all integer points, in integer arithmetic.
mod common;
use common::*;
use mip_bb::*;

/// The least c'x over the integer points of the box that satisfy the rows. All data are small integers.
fn enumerate(a: &[Vec<f64>], p: &Problem) -> Option<i64> {
    let mut x: Vec<i64> = p.l.iter().map(|v| *v as i64).collect();
    let mut best = None;
    loop {
        let good = a.iter().enumerate().all(|(i, r)| {
            let v: i64 = r.iter().zip(&x).map(|(a, x)| *a as i64 * x).sum();
            v as f64 >= p.rl[i] && v as f64 <= p.ru[i]
        });
        if good {
            let v: i64 = p.c.iter().zip(&x).map(|(c, x)| *c as i64 * x).sum();
            best = Some(best.map_or(v, |b: i64| b.min(v)));
        }
        let Some(j) = (0..p.n).find(|&j| (x[j] as f64) < p.u[j]) else { return best };
        x[j] += 1;
        (0..j).for_each(|k| x[k] = p.l[k] as i64);
    }
}

fn random(r: &mut Rng, nmax: i64, width: i64) -> (Vec<Vec<f64>>, Problem) {
    let (m, n) = (r.int(1, 5) as usize, r.int(1, nmax) as usize);
    let top = [1, 3, 9, 50][r.below(4) as usize];
    let a: Vec<Vec<f64>> = (0..m).map(|_| (0..n).map(|_| if r.below(3) == 0 { 0.0 } else { r.int(-top, top) }).collect()).collect();
    let c: Vec<f64> = (0..n).map(|_| r.int(-9, 9)).collect();
    let l: Vec<f64> = (0..n).map(|_| if width == 1 { 0.0 } else { r.int(-3, 2) }).collect();
    let u: Vec<f64> = l.iter().map(|l| l + r.int(if width == 1 { 1 } else { 0 }, width)).collect();
    let (mut rl, mut ru) = (vec![-INF; m], vec![INF; m]);
    for i in 0..m {
        let b = r.int(-2 * top, 2 * top);
        match r.below(4) {
            0 => rl[i] = b,
            1 => ru[i] = b,
            2 => (rl[i], ru[i]) = (b, b),
            _ => (rl[i], ru[i]) = (b, b + r.int(0, top)),
        }
    }
    let p = dense(&a, &c, &rl, &ru, &l, &u);
    (a, p)
}

fn compare(seed: u64, count: usize, nmax: i64, width: i64) {
    let mut r = Rng(seed);
    let (mut feasible, mut empty) = (0, 0);
    for _ in 0..count {
        let (a, p) = random(&mut r, nmax, width);
        let integer = vec![true; p.n];
        let right = enumerate(&a, &p);
        for safe in [false, true] {
            let s = run_with(&p, &integer, &Options { safe, ..exact() });
            assert!(s.proved, "{p:?}");
            match right {
                Some(v) => {
                    assert_eq!((s.status, s.objective, s.bound, s.violation), (Status::Optimal, v as f64, v as f64, 0.0), "{p:?}");
                }
                None => assert_eq!(s.status, Status::Infeasible, "{p:?}"),
            }
        }
        if right.is_some() { feasible += 1 } else { empty += 1 }
    }
    println!("{feasible} feasible, {empty} infeasible");
    assert!(feasible > count / 5 && empty > count / 20);
}

#[test]
fn up_to_15_binaries() {
    compare(11, 1200, 15, 1);
}

#[test]
fn up_to_5_general_integers() {
    compare(12, 2500, 5, 6);
}

/// Mixed problems: for each integer part the best continuous part is found on the vertices of an interval: one continuous
/// variable t in [0, 20] with rows a x + b t >= r, all in integers, compared as fractions.
#[test]
fn one_continuous_variable() {
    let mut r = Rng(13);
    let (mut solved, mut zero) = (0, 0);
    for _ in 0..1500 {
        let (m, n) = (r.int(1, 4) as usize, r.int(1, 7) as usize);
        let a: Vec<Vec<f64>> = (0..m).map(|_| (0..=n).map(|_| r.int(-6, 6)).collect()).collect();
        let c: Vec<f64> = (0..=n).map(|_| r.int(-7, 7)).collect();
        let rl: Vec<f64> = (0..m).map(|_| r.int(-9, 6)).collect();
        let mut u = vec![1.0; n];
        u.push(20.0);
        let p = dense(&a, &c, &rl, &vec![INF; m], &vec![0.0; n + 1], &u);
        let mut integer = vec![true; n];
        integer.push(false);
        let mut best = f64::INFINITY;
        for bits in 0..1u32 << n {
            let x = |j: usize| (bits >> j & 1) as f64;
            let (mut lo, mut hi) = ((0.0, 1.0), (20.0, 1.0)); // fractions with positive denominators
            let mut good = true;
            for i in 0..m {
                let rest = rl[i] - (0..n).map(|j| a[i][j] * x(j)).sum::<f64>();
                let b = a[i][n];
                if b == 0.0 {
                    good &= rest <= 0.0;
                } else if b > 0.0 && rest * lo.1 > lo.0 * b {
                    lo = (rest, b);
                } else if b < 0.0 && -rest * hi.1 < hi.0 * -b {
                    hi = (-rest, -b);
                }
            }
            if good && lo.0 * hi.1 <= hi.0 * lo.1 {
                let t = if c[n] >= 0.0 { lo } else { hi };
                best = best.min((0..n).map(|j| c[j] * x(j)).sum::<f64>() + c[n] * t.0 / t.1);
            }
        }
        for safe in [false, true] {
            let s = run_with(&p, &integer, &Options { safe, ..exact() });
            // SPEC.md, "Statuses": with the optimum 0 and costs off the grid rounding keeps a relative gap open
            let s = if best.abs() < 1e-12 && s.status == Status::Unproved {
                assert!(s.x.is_some() && s.objective - s.bound < 1e-13, "{} {}", s.objective, s.bound);
                zero += 1;
                run_with(&p, &integer, &Options { safe, gap_abs: 1e-9, ..exact() })
            } else {
                s
            };
            if best < INF {
                assert_eq!(s.status, Status::Optimal, "{p:?}");
                assert!((s.objective - best).abs() < 1e-6 && s.bound <= best + 1e-12 && s.proved, "{} {best} {p:?}", s.objective);
            } else {
                assert_eq!(s.status, Status::Infeasible, "{p:?}");
            }
        }
        solved += (best < INF) as usize;
    }
    println!("{solved} feasible of 1500; {zero} of {} answers UNPROVED at gap 0 as the optimum is 0", 2 * solved);
    assert!(zero < 60);
}
