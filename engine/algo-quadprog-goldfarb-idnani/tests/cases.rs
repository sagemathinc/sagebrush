mod common;
use common::*;
use goldfarb_idnani::*;
use std::cell::Cell;

const TIGHT: f64 = 4.0 * f64::EPSILON * (1.0 + 1e-9);

fn close(a: &[f64], b: &[f64], tol: f64) {
    assert_eq!(a.len(), b.len());
    for (x, y) in a.iter().zip(b) {
        assert!((x - y).abs() <= tol, "{a:?} {b:?}");
    }
}

/// The point nearest to (1, 2, -1) with x + y + z >= -4, y + 2z >= 1 and 2x - y + z >= 3, worked out by hand: the last two hold with equality,
/// and their multipliers solve 6v + u = 4, v + 5u = 1.
fn small() -> Qp {
    let c = vec![1., 1., 1., 0., 1., 2., 2., -1., 1.];
    Qp { n: 3, g: identity(3), a: vec![1., 2., -1.], c, b: vec![-4., 1., 3.], me: 0 }
}

#[test]
fn example_by_hand() {
    let s = checked(&small(), 1e-15);
    close(&s.x, &[67.0 / 29.0, 41.0 / 29.0, -6.0 / 29.0], 1e-15);
    close(&s.u, &[0.0, 2.0 / 29.0, 19.0 / 29.0], 1e-15);
    assert!((s.objective + 48.0 / 29.0).abs() < 1e-15);
    // (in the order in which they entered: the last one is violated most)
    assert_eq!((&s.active[..], s.added, s.dropped, s.status), (&[2, 1][..], 2, 0, Status::Optimal));
    close(&s.unconstrained, &[1.0, 2.0, -1.0], 0.0);
}

/// Integer problems with at most 12 constraints against the enumeration of all working sets in integers.
fn brute(seed: u64, count: usize) -> [usize; 2] {
    let mut rng = Rng(seed);
    let mut seen = [0, 0];
    for round in 0..count {
        let n = 1 + rng.below(5);
        let m = rng.below(13);
        let me = if round % 3 == 0 { rng.below(6).min(m) } else { 0 }; // also more equations than unknowns
        // G = L L' with an integer L, so that the factor is exact too
        let mut l = vec![0.0; n * n];
        for j in 0..n {
            l[j * n + j] = 1.0 + rng.below(2) as f64;
            (j + 1..n).for_each(|i| l[j * n + i] = rng.int(1));
        }
        let mut g = vec![0.0; n * n];
        for i in 0..n {
            for j in 0..n {
                g[i * n + j] = (0..n).map(|k| l[k * n + i] * l[k * n + j]).sum();
            }
        }
        let mut c: Vec<f64> = (0..n * m).map(|_| rng.int(3)).collect();
        let mut b: Vec<f64> = (0..m).map(|_| rng.int(6)).collect();
        if round % 2 == 0 {
            // all constraints pass near or through one integer point: degenerate and often feasible
            let x: Vec<f64> = (0..n).map(|_| rng.int(2)).collect();
            for i in 0..m {
                b[i] = (0..n).map(|j| c[i * n + j] * x[j]).sum::<f64>() - if i < me || round % 4 == 0 { 0.0 } else { rng.below(3) as f64 };
            }
        }
        if m > me + 2 && round % 5 == 0 {
            // a repeated constraint and an opposite one
            for (to, sign) in [(me, 2.0), (me + 1, -1.0)] {
                (0..n).for_each(|j| c[to * n + j] = sign * c[(m - 1) * n + j]);
                b[to] = sign * b[m - 1];
            }
        }
        if me > 1 && round % 2 == 0 {
            // an equation stated again, half of them with right side 0
            if round % 4 == 0 {
                b[0] = 0.0;
            }
            (0..n).for_each(|j| c[(me - 1) * n + j] = 2.0 * c[j]);
            b[me - 1] = 2.0 * b[0];
        }
        let q = Qp { n, g, a: (0..n).map(|_| rng.int(20)).collect(), c, b, me };
        let exact = q.brute();
        let (ptr, row, val) = sparse(&q);
        let thin = Problem { c: Columns::Csc { colptr: &ptr, rowind: &row, values: &val }, ..problem(&q) };
        let o = Options::default();
        for s in [run(&q), solve(n, Hessian::Factor(&l), &problem(&q), &o), solve(n, Hessian::Matrix(&q.g), &thin, &o)] {
            let s = s.unwrap();
            verify(&q, &s, TIGHT);
            match &exact {
                Some(x) => {
                    assert_eq!(s.status, Status::Optimal, "{q:?}");
                    let x: Vec<f64> = x.iter().map(|&(p, d)| p as f64 / d as f64).collect();
                    for (a, b) in s.x.iter().zip(&x) {
                        assert!((a - b).abs() <= 4e-15 * (1.0 + b.abs()), "{:?} {x:?} {q:?}", s.x);
                    }
                    assert!(q.objective(&x) >= s.objective - s.gap - 1e-13 * (1.0 + s.objective.abs()));
                }
                None => assert_eq!(s.status, Status::Infeasible, "{q:?}"),
            }
        }
        seen[exact.is_none() as usize] += 1;
    }
    seen
}

macro_rules! brute_parts { ($($name:ident $seed:expr),*) => { $(#[test] fn $name() {
    let seen = brute($seed, 2500);
    assert!(seen[0] > 600 && seen[1] > 300, "{seen:?}");
})* } }
brute_parts!(brute_force_a 1, brute_force_b 2, brute_force_c 3, brute_force_d 4);

#[test]
fn entering_rule() {
    // min |x|^2/2 with x_j >= b_j: every constraint enters, in the order of violation / norm, ties by index
    let c = vec![1., 0., 0., 0., 0., 10., 0., 0., 0., 0., 3., 0., 0., 0., 0., 1.];
    let q = Qp { n: 4, g: identity(4), a: vec![0.0; 4], c, b: vec![1., 20., 9., 2.], me: 0 };
    assert_eq!(checked(&q, 1e-15).active, [2, 1, 3, 0]);
    // of two equal constraints the first enters, and nothing else is needed
    let q = Qp { n: 1, g: vec![1.0], a: vec![0.0], c: vec![1.0; 5], b: vec![0.0, 1.0, 1.0, 1.0, 0.5], me: 0 };
    let s = checked(&q, 0.0);
    assert_eq!((&s.active[..], &s.x[..]), (&[1][..], &[1.0][..]));
    // The largest violation, of constraint 2, is small beside its terms and waits for doubled precision. Of the others the larger one enters
    // first, so that constraint 1 never does.
    let (t, w) = (2f64.powi(28), 2f64.powi(40));
    let mut g = identity(4);
    g[15] = w;
    let c = vec![0., 0., 0., 1., 0., 0., 0., 1., 1., 1., -1., 0.];
    let q = Qp { n: 4, g, a: vec![t, 2.0 * t, 3.0 * t, w], c, b: vec![1.0 + 2e-6, 1.0 + 1e-6, 5e-6], me: 0 };
    let s = checked(&q, TIGHT);
    assert_eq!((&s.active[..], s.dropped), (&[0, 2][..], 0));
}

#[test]
fn a_constraint_is_dropped() {
    // The point (0, 0) sees constraint 0 first; the second one makes it superfluous.
    let c = vec![1., 0., 1., 3.];
    let q = Qp { n: 2, g: identity(2), a: vec![0.0; 2], c, b: vec![1.0, 10.0], me: 0 };
    let s = checked(&q, TIGHT);
    close(&s.x, &[1.0, 3.0], 1e-15);
    let q = Qp { b: vec![4.0, 12.0], c: vec![1., 0., 3., 1.], ..q };
    let s = checked(&q, TIGHT);
    close(&s.x, &[4.0, 0.0], 1e-15);
    assert_eq!(s.added - s.dropped, 1);
}

#[test]
fn drops_happen_and_the_objective_rises() {
    let mut rng = Rng(77);
    let (mut dropped, mut cut) = (0, 0);
    for _ in 0..40 {
        let q = random(&mut rng, 12, 60, 0, 1.0);
        let full = checked(&q, TIGHT);
        assert_eq!(full.status, Status::Optimal);
        dropped += full.dropped;
        // stopped after k changes: a dual feasible point, whose bound grows with k and stays below the optimum
        let mut last = f64::NEG_INFINITY;
        for k in 0..full.added + full.dropped {
            let s = solve(q.n, Hessian::Matrix(&q.g), &problem(&q), &Options { max_changes: Some(k), cancel: None }).unwrap();
            if s.status == Status::Limit {
                let bound = s.objective - s.gap;
                assert!(s.u.iter().all(|&u| u >= 0.0) && s.stationarity < 1e-13);
                assert!(bound >= last - 1e-11 * bound.abs() && bound <= full.objective + 1e-11 * full.objective.abs(), "{bound} {last}");
                last = bound;
                cut += 1;
            }
        }
    }
    assert!(dropped > 40 && cut > 400, "{dropped} {cut}");
}

#[test]
fn equations() {
    // x + y + z = 3, x - y = 1 from above and from below; third equation the sum of the first two, fourth a zero one
    let c = vec![1., 1., 1., 1., -1., 0., 2., 0., 1., 0., 0., 0.];
    for sign in [1.0, -1.0] {
        let a: Vec<f64> = [10.0, 20.0, -30.0].iter().map(|v| v * sign).collect();
        let q = Qp { n: 3, g: identity(3), a, c: c.clone(), b: vec![3., 1., 4., 0.], me: 4 };
        let s = checked(&q, TIGHT);
        assert_eq!((s.status, &s.dependent[..], &s.active[..]), (Status::Optimal, &[2, 3][..], &[0, 1][..]));
        // inconsistent by a little: a proof, not a judgement
        for d in [1.0, 1e-9, 1e-12] {
            let q = Qp { b: vec![3., 1., 4. + sign * d, 0.], ..q.clone() };
            let s = checked(&q, TIGHT);
            assert_eq!(s.status, Status::Infeasible);
            assert_eq!(s.certificate.unwrap().radius, f64::INFINITY);
        }
        let q = Qp { b: vec![3., 1., 4., sign * 1e-100], ..q };
        assert_eq!(checked(&q, TIGHT).status, Status::Infeasible);
    }
    // a dependent equation with rounded data counts as consistent
    let mut rng = Rng(5);
    for n in [2, 5, 30] {
        for _ in 0..50 {
            let mut q = random(&mut rng, n, n / 2 + 3, n / 2 + 1, 1.0);
            let t: Vec<f64> = (0..n / 2).map(|_| rng.normal()).collect();
            for v in 0..n {
                q.c[n / 2 * n + v] = (0..n / 2).map(|k| t[k] * q.c[k * n + v]).sum();
            }
            q.b[n / 2] = (0..n / 2).map(|k| t[k] * q.b[k]).sum();
            if n / 2 < 1 || t.iter().all(|t| t.abs() < 0.1) {
                continue;
            }
            let s = checked(&q, 1e-13);
            assert_eq!((s.status, &s.dependent[..]), (Status::Optimal, &[n / 2][..]));
        }
    }
}

/// Orthogonal projection of a on s'x = p, r'x = 0 (closed form); None when the two contradict each other.
fn projection(a: &[f64], s: &[f64], p: f64, r: &[f64]) -> Option<(Vec<f64>, f64)> {
    let dot = |x: &[f64], y: &[f64]| x.iter().zip(y).map(|(x, y)| x * y).sum::<f64>();
    let off = |x: &[f64]| -> Vec<f64> {
        let t = if dot(r, r) > 0.0 { dot(r, x) / dot(r, r) } else { 0.0 };
        x.iter().zip(r).map(|(x, r)| x - t * r).collect()
    };
    let parallel = (0..s.len()).all(|i| (0..i).all(|j| s[i] * r[j] == s[j] * r[i])) && dot(r, r) > 0.0;
    if parallel || dot(s, s) == 0.0 {
        return None;
    }
    let (s1, a1) = (off(s), off(a));
    let t = (p - dot(&s1, &a1)) / dot(&s1, &s1);
    Some((a1.iter().zip(&s1).map(|(a, s)| a + t * s).collect(), dot(s, s) / dot(&s1, &s1)))
}

/// An equation r'x = 0 stated twice, or as a multiple, beside one with another right side; `gaussian` or integer rows.
/// `copies` more statements; as inequalities r'x >= 0 and -r'x >= 0 when `split`; a copy with another side when `clash`.
fn repeated(seed: u64, gaussian: bool, copies: usize, split: bool, clash: bool) {
    let mut rng = Rng(seed);
    for round in 0..3000 {
        let n = 3 + rng.below(6);
        let mut row = || (0..n).map(|_| if gaussian { rng.normal() } else { rng.int(9) }).collect::<Vec<f64>>();
        let (a, s, r) = (row(), row(), row());
        let p = if gaussian { rng.normal() } else { 1.0 + rng.below(9) as f64 };
        let (mut c, mut b) = ([&s[..], &r[..]].concat(), vec![p, 0.0]);
        for k in 0..copies {
            let t = if split && k == 0 { -1.0 } else { [1.0, -1.0, 2.0, if gaussian { 0.5 } else { 3.0 }][rng.below(4)] };
            c.extend(r.iter().map(|v| t * v));
            b.push(0.0);
        }
        if clash {
            b[1 + copies] = [1.0, -1.0, 1e-9][rng.below(3)];
        }
        let q = Qp { n, g: identity(n), a: a.clone(), c, b, me: if split { 1 } else { 2 + copies } };
        let got = checked(&q, TIGHT);
        match projection(&a, &s, p, &r) {
            Some((x, spread)) if !clash => {
                assert_eq!(got.status, Status::Optimal, "{round} {q:?}");
                close(&got.x, &x, 1e-13 * spread * a.iter().fold(p.abs() + 1.0, |t, v| t.max(v.abs())));
                if !split && r.iter().any(|v| *v != 0.0) {
                    assert_eq!(got.dependent, (2..2 + copies).collect::<Vec<_>>());
                }
            }
            _ => assert_eq!(got.status, Status::Infeasible, "{round} {q:?}"),
        }
    }
}
#[test]
fn an_equation_stated_twice() {
    repeated(1001, true, 1, false, false);
    repeated(1002, false, 1, false, false);
}
#[test]
fn an_equation_stated_often() {
    repeated(1003, true, 4, false, false);
    repeated(1004, false, 3, false, false);
    // more than the 20 that may stay undecided: each copy is known to be one
    repeated(1009, true, 24, false, false);
}
#[test]
fn an_equation_as_inequalities() {
    repeated(1005, true, 3, true, false);
    repeated(1006, false, 1, true, false);
}
#[test]
fn copies_that_contradict() {
    repeated(1007, true, 2, false, true);
    repeated(1008, false, 1, false, true);
}

/// B'B + I with integer B up to `size`
fn curved(rng: &mut Rng, n: usize, size: i64) -> Vec<f64> {
    let b: Vec<f64> = (0..n * n).map(|_| rng.int(size)).collect();
    let mut g = identity(n);
    for i in 0..n {
        for j in 0..n {
            g[i * n + j] += (0..n).map(|k| b[i * n + k] * b[j * n + k]).sum::<f64>();
        }
    }
    g
}

/// Integer equations, the first c'x = 0 and stated again at the end, against the exact solution (a reviewer's family).
#[test]
fn the_first_equation_again() {
    let (mut rng, mut feasible) = (Rng(1101), 0);
    for round in 0..20000 {
        let n = 3 + rng.below(6);
        let me = 2 + rng.below(n - 2);
        let g = if round % 2 == 0 { identity(n) } else { curved(&mut rng, n, 2) };
        let mut c: Vec<f64> = (0..n * me).map(|_| rng.int(2)).collect();
        let mut b: Vec<f64> = (0..me).map(|i| if i == 0 { 0.0 } else { rng.int(5) }).collect();
        c.extend_from_within(..n);
        b.push(0.0);
        let q = Qp { n, g, a: (0..n).map(|_| rng.int(5)).collect(), c, b, me: me + 1 };
        let s = checked(&q, TIGHT);
        let Some(x) = q.brute() else {
            assert_eq!(s.status, Status::Infeasible, "{q:?}");
            continue;
        };
        assert_eq!(s.status, Status::Optimal, "{q:?}");
        close(&s.x, &x.iter().map(|&(p, d)| p as f64 / d as f64).collect::<Vec<_>>(), 1e-14);
        assert!(s.dependent.contains(&me));
        feasible += 1;
    }
    assert!(feasible > 19000, "{feasible}");
}

/// Two parallel rows, or a sum of rows, that contradict each other by at least 1, in integers (a reviewer's family).
#[test]
fn contradictions_in_integers() {
    let mut rng = Rng(1102);
    for round in 0..48000 {
        let (kind, size) = (round % 5, [1, 3, 9][round / 5 % 3]);
        let scale = [1.0, 1048576.0, 1.0 / 1048576.0, 1000.0][round / 15 % 4];
        let n = 2 + rng.below(5);
        let k = 1 + rng.below(n);
        let g = curved(&mut rng, n, size);
        let mut c = Vec::new();
        for _ in 0..k {
            let from = c.len();
            while c[from..].iter().all(|v| *v == 0.0) {
                c.truncate(from);
                c.extend((0..n).map(|_| rng.int(size)));
            }
        }
        let mut b: Vec<f64> = (0..k).map(|_| rng.int(size)).collect();
        let gap = 1.0 + rng.below(3) as f64;
        let one = if kind == 3 { rng.below(k) } else { 0 };
        let row = c[one * n..(one + 1) * n].to_vec();
        let (me, new, side) = match kind {
            0 => (k, row, b[0] + gap),                                       // equations, and an inequality beyond the first
            1 | 3 => (one, row.iter().map(|v| -v).collect(), gap - b[one]), // c'x >= b and -c'x >= gap - b
            2 => (0, (0..n).map(|j| -(0..k).map(|i| c[i * n + j]).sum::<f64>()).collect(), gap - b.iter().sum::<f64>()),
            _ => (k + 1, row.iter().map(|v| 2.0 * v).collect(), 2.0 * b[0] + gap),
        };
        c.extend(new);
        b.push(side);
        let up = |v: Vec<f64>| v.iter().map(|v| v * scale).collect::<Vec<f64>>();
        let q = Qp { n, g, a: up((0..n).map(|_| rng.int(3 * size)).collect()), c, b: up(b), me };
        assert_eq!(checked(&q, TIGHT).status, Status::Infeasible, "{round} {q:?}");
    }
}

/// Found by reviewers: wrong points called `Optimal`, and no answer, where equations with right side 0 are dependent.
#[test]
fn small_dependent_systems() {
    let run = |g: &[f64], a: &[f64], c: &[f64], b: &[f64], x: &[f64]| {
        let me = if b.len() == 6 { 0 } else { b.len() };
        let s = checked(&Qp { n: a.len(), g: g.to_vec(), a: a.to_vec(), c: c.to_vec(), b: b.to_vec(), me }, TIGHT);
        assert_eq!(s.status, Status::Optimal, "{s:?}");
        close(&s.x, x, 1e-14);
        s.dependent
    };
    // x_2 >= 1 and -2 x_2 >= 3 beside an unknown of size 1e40 that has nothing to do with them
    let q = Qp { n: 2, g: vec![1., 0., 0., 2.], a: vec![1., -1.], c: vec![7.2e11, 0., 0., 1., 0., -2.], b: vec![7.2e51, 1., 3.], me: 0 };
    let s = checked(&q, TIGHT);
    assert_eq!((s.status, s.certificate.map(|c| c.radius)), (Status::Infeasible, Some(f64::INFINITY)));
    // a contradiction of 1e-9 that no vector of doubles proves (3/2 of the second row is rounded): no step along rounding, x stays right
    let c = vec![-9., 12., 12., 6., -9., -6., 8., 8., 4., -6., 5., 5., 7., 0., -5.];
    let s = checked(&Qp { n: 5, g: identity(5), a: vec![9., -2., -7., 8., -3.], c, b: vec![1e-9, 0., 7.], me: 3 }, TIGHT);
    assert!(s.status == Status::Tolerable && s.x.iter().all(|v| v.abs() < 20.0), "{s:?}");
    let i3 = &identity(3)[..];
    assert_eq!(run(i3, &[2., 1., 0.], &[0., 1., 1., 1., 0., 0., 0., 1., 1.], &[0., 2., 0.], &[2., 0.5, -0.5]), [2]);
    // the wrong x had ordinary size here
    let g = [11., 4., 1., 6., 4., 7., 1., 2., 1., 1., 8., 1., 6., 2., 1., 5.];
    let c = [-2., -1., 0., 1., -2., -1., 1., 1., -2., 1., -1., -2., -2., -1., 0., 1.];
    let q = Qp { n: 4, g: g.to_vec(), a: vec![5., -4., 1., 3.], c: c.to_vec(), b: vec![0., -3., 1., 0.], me: 4 };
    let x: Vec<f64> = q.brute().unwrap().iter().map(|&(p, d)| p as f64 / d as f64).collect();
    assert!((x[0] - 0.39067).abs() < 1e-5);
    assert_eq!(run(&g, &q.a, &c, &q.b, &x), [3]);
    for (a, c, b, me) in [([1., 0., 1.], [0., -1., -1., -1., 0., 0., 0., -1., -1.], [1., 0., 2.], 2), ([0., 1., 1.], [0., -1., -1., 1., 0., 0., 0., 1., 1.], [1., 1., 0.], 0)] {
        assert_eq!(checked(&Qp { n: 3, g: i3.to_vec(), a: a.to_vec(), c: c.to_vec(), b: b.to_vec(), me }, TIGHT).status, Status::Infeasible);
    }
    assert_eq!(run(i3, &[-6., -8., 9.], &[-1., -1., -1., -1., 1., 1., -1., 1., 1.], &[2., 0., 0.], &[-1., -9., 8.]), [2]);
    let x = [469. / 293., -470. / 293., 472. / 293.];
    assert_eq!(run(i3, &[1., 2., 3.], &[6., 1., 0., 6., 9., 3., 18., 27., 9.], &[8., 0., 0.], &x), [2]);
    let g = [11., 6., 4., 6., 14., -1., 4., -1., 4.];
    assert_eq!(run(&g, &[6., 3., -1.], &[2., 0., 1., -2., -1., -1., 2., 0., 1.], &[0., 1., 0.], &[16. / 11., -1., -32. / 11.]), [2]);
    assert_eq!(run(i3, &[5., 6., 4.], &[0., -1., 1., 0., -1., 0., 0., -3., 0.], &[3., 0., 0.], &[5., 0., 3.]), [2]);
    run(i3, &[3., 4., -1.], &[1., 0., 1., 1., -1., 1., -1., 0., 3.], &[0.; 3], &[0.; 3]);
    let c = [2., -2., -1., -2., 0., 2., -1., -2., 1., 2., -2., -2., -2., 2., 0., 2., 0., -1.];
    run(i3, &[7., 2., 7.], &c, &[0.; 6], &[0.; 3]);
    run(&[6., 1., 1., 11.], &[-6., 3.], &[-1., 0., 2., -1.], &[0., 0.], &[0., 0.]);
}

/// An equation that depends on the first one up to rounding, and is missed by 3.7 eps of its terms: it isn't in `active`, so it is in `dependent`.
#[test]
fn every_equation_left_out_is_listed() {
    let c = vec![-0.4, -0.1, -1.2000000000000002, -0.30000000000000004];
    let s = checked(&Qp { n: 2, g: identity(2), a: vec![0.0; 2], c, b: vec![0.8292074678423291, 2.487622403526992], me: 2 }, TIGHT);
    assert_eq!((s.status, &s.active[..], &s.dependent[..]), (Status::Optimal, &[0][..], &[1][..]));
}

/// A bound that isn't active changes neither the status nor `gap_ratio`, however far it is. Three inputs of a reviewer whose x is far from the
/// solution (nearly dependent rows), and random problems.
#[test]
fn far_bounds_excuse_nothing() {
    let with = |q: &Qp, far: f64| {
        let mut t = q.clone();
        t.c.extend((0..q.n).map(|j| (j == 0) as u8 as f64));
        t.b.push(-far);
        t
    };
    let same = |q: &Qp| {
        let s = run(q).unwrap();
        for k in 5..=20 {
            let t = run(&with(q, 10f64.powi(k))).unwrap();
            assert_eq!((t.status, t.gap_ratio.to_bits(), &t.x, &t.dependent), (s.status, s.gap_ratio.to_bits(), &s.x, &s.dependent), "1e{k} {q:?}");
            verify(&with(q, 10f64.powi(k)), &t, TIGHT);
        }
        s
    };
    let c = vec![-2., -2., -2.0000000000000004, -2., 2., 2.000000000029104, 2., 2.];
    let s = same(&Qp { n: 2, g: identity(2), a: vec![6., -4.], c, b: vec![-3., -2.999999999999999, 2.9999999999563443, 3.], me: 0 });
    assert!(s.status == Status::Inaccurate && s.gap_ratio > 1e-6, "{s:?}");
    let c = vec![-0.89, 1.48, -0.57, -0.89, 1.48, -0.5700000000331783, 0.89, -1.4800000000000013, 0.57];
    let s = same(&Qp { n: 3, g: identity(3), a: vec![-1.21, 0.17, 1.22], c, b: vec![-0.06, -0.06, 0.06], me: 3 });
    assert!(s.status == Status::Inaccurate && s.gap_ratio > 1e-6, "{s:?}");
    let s = same(&decimals());
    assert!(s.status == Status::Inaccurate && s.gap_ratio > 1.0, "{s:?}");
    let mut rng = Rng(1103);
    for round in 0..300 {
        let (n, m) = (2 + rng.below(6), 1 + rng.below(20));
        let q = random(&mut rng, n, m, (round % 3).min(n - 1).min(m), 1.0);
        assert_eq!(same(&q).status, Status::Optimal);
    }
}

/// 3x = b with the cost x^2/2 - (b/6)x: the objective is 0 at the solution b/3, and `gap_ratio` is the gap over b^2/9, the size of the
/// active constraint, four times that of the cost.
#[test]
fn an_active_side_counts() {
    let mut seen = 0;
    for b in (1..=200).map(f64::from) {
        for me in [0, 1] {
            let s = checked(&Qp { n: 1, g: vec![1.0], a: vec![b / 6.0], c: vec![3.0], b: vec![b], me }, TIGHT);
            assert_eq!(s.status, Status::Optimal);
            let want = s.gap.abs() / (b * b / 9.0);
            assert!((s.gap_ratio - want).abs() <= 1e-9 * want + 1e-30, "{b} {s:?}");
            seen += (want > 1e-20) as usize;
        }
    }
    assert!(seen > 100, "{seen}");
}

/// Redundant equations with two decimals, as a program makes them; the sums are rounded, so that they contradict each other by rounding.
fn decimals() -> Qp {
    let c = vec![0.76, -1.49, -0.61, 0.6209999999999999, -1.073, -0.445, 1.856, -0.749, -0.421, 0.89, -0.3, -0.18];
    Qp { n: 3, g: identity(3), a: vec![-0.96, 0.38, -0.63], c, b: vec![0.03, -0.012000000000000004, -0.657, -0.33], me: 4 }
}

/// Nearly dependent constraints found by check/exact.py, on which leaving out one condition of `stuck` changes the status:
/// the sign of the margin, the slack at x, and what a vector must prove when n constraints are active.
#[test]
#[rustfmt::skip]
fn conditions_that_are_needed() {
    for (q, status) in [
        (Qp { n: 3, g: vec![3.0676961490404815, 0.9681154633825579, 1.3484922901730017, 0.9681154633825579, 2.5930603758125503, 1.0755687584750968, 1.3484922901730017, 1.0755687584750968, 1.6437243520173455], a: vec![-3.3932666523814503, 1.2763104575688216, 10.685945108561395], c: vec![0.8235302258620748, -1.6439233603840044, -1.0221909629128896, -0.4117651129310375, 0.8219616801920011, 0.5110954814564451, 1.2560392348755405, -1.3198900907894686, -0.1917532174823796, 0.41176511293103635, -0.8219616801920007, -0.5110954814564447, -0.8435588521319036, -0.09048392161047242, 0.4024519590022198, 0.8235302258620727, -1.6439233603839993, -1.0221909629128842, 2.4346256397543993, -0.41367144632587954, 1.2883655382505208], b: vec![-0.9724487596253923, 0.4862243798126962, -0.7830444964305121, -0.486224379812697, -1.4552838151840959, -0.9724487596253932, 1.3833841196917342], me: 1 }, Status::Optimal),
        (Qp { n: 4, g: vec![1.6816276641715093, 1.2459857559674183, -1.9422350711912866, -1.7801216508233524, 1.2459857559674183, 2.494774790578619, -0.0966558156860587, -0.0860288679594841, -1.9422350711912866, -0.0966558156860587, 6.038335738742778, 3.515737509669475, -1.7801216508233524, -0.0860288679594841, 3.515737509669475, 2.9164699101657128], a: vec![-6.389393315525683, 2.9429600829495706, -4.8699182714722875, -22.019459154479698], c: vec![0.6225051819954244, 1.88805415161809, 0.8785811718117792, 0.6446751526885459, -0.047670553996365835, -0.14458447895046506, -0.067280486014254, -0.049368298554309235, 0.9612632130798703, 0.45122346320752255, -0.9711182804965457, -1.001303983868456, -0.610343400070462, 0.6065210692318451, -1.0884568774797183, 1.1994375792167271], b: vec![0.022879141780194876, -0.0017520518626482793, 0.5635644024831888, -0.9333287789726372], me: 4 }, Status::Optimal),
        (Qp { n: 3, g: vec![6.42527374823418, 2.068816912084625, 5.5914941850802915, 2.068816912084625, 2.313216117383935, 3.044164069009107, 5.5914941850802915, 3.044164069009107, 6.209072612478776], a: vec![23.279530083241188, -1.0365609910324318, -9.885031170910565], c: vec![1.1761348432819023, -0.5971687368548975, -0.11584969704853383, -1.1761348432819025, 0.597168736854897, 0.11584969704853376, 1.7642023298156526, -0.8957529832280672, -0.17377456875189307, 0.588069317694581, -0.29859073854918516, -0.05791852672102716, -0.037838207229852476, 0.11838651103073468, 1.2701450422516198, 1.474408203967173, 2.1534015041513173, -0.41347966557040866], b: vec![0.12290986740826436, -0.12290986740826368, 0.1843649095597743, -0.9385450662958674, -0.7568889939635747, 1.1360184669360338], me: 2 }, Status::Optimal),
        (Qp { n: 5, g: vec![2e-09, 0., 0., 0., 0., 0., 1e-09, 0., 0., 0., 0., 0., 2., 0., 0., 0., 0., 0., 1., 0., 0., 0., 0., 0., 2.], a: vec![-3., 1., 1., 3., 1.], c: vec![8.907230100050127e+38, 0., 0., 0., 0., 0., 5.011704557935646e+38, 0., 0., 0., 0., 0., 2., -1., 1., 0., 0., -2., -2., 1., 0., 0., -1., 2., -1., 0., 0., 0., 1., 1., 0., 0., -1., -2., -2.], b: vec![8.907230100050126e+67, 5.011704557935645e+67, 0., 0., 3., 0., 0.], me: 0 }, Status::Inaccurate),
        (Qp { n: 4, g: vec![5.62841158608344, 0.4831957964708566, 0.6393468071196001, -1.6498245781492513, 0.4831957964708566, 9.226375956983228, -2.2366385264328246, 0.7474639144395919, 0.6393468071196001, -2.2366385264328246, 2.081808189994978, 0.2574245643193015, -1.6498245781492513, 0.7474639144395919, 0.2574245643193015, 1.0438458915508355], a: vec![-15.683906533893069, -8.130828023873859, 0.6014178646043637, -11.416883626202381], c: vec![1.1878456340408483, -0.8299356788417197, 0.07151843999145556, -0.5901301807528132, 0.3668105864079274, 1.0207655531685726, -0.8701709059853509, -0.43642229349706757, 1.7817684510612692, -1.244903518262577, 0.10727765998717981, -0.8851952711292166, 2.6726526773076626, -1.867355279987914, 0.1609164887297141, -1.3277929071598118, -0.3668105864079233, -1.0207655531685735, 0.8701709059853516, 0.4364222934970704, -0.29696140851021186, 0.20748391971043278, -0.017879609997866037, 0.1475325451882046, -0.5571203654884831, 0.734189575582867, 1.1677102800187147, -0.9735961884301252, 0.26527913757878624, 2.682368338620817, -0.49040201108466147, -0.7647894086189522, -1.0959720853402446, 0.2629333838397583, 0.721103707219142, -0.5323890113619282, -1.5983631578573054, 1.7552862948468633, -0.5423631129798553, 0.6669841243806827, 0.6937499000064841, -0.06805840756445439, 2.5403258865222877, 0.9825618609771902, 0.5571203654924987, -0.7341895756082979, -1.1677102800383117, 0.9735961884295343], b: vec![0.4618286301642056, 0.756474891982382, 0.692742945246305, 1.0391144178694574, -0.756474891982382, -0.11545715754105312, -2.3256991057411898, 0.3830601481975051, -2.73282931335206, -0.31450549925511395, -0.0939401560831748, 2.3256991057493486], me: 0 }, Status::Optimal),
    ] {
        assert_eq!(checked(&q, TIGHT).status, status, "{q:?}");
    }
}

#[test]
fn zero_columns_and_empty_problems() {
    let q = |b: Vec<f64>, me| Qp { n: 2, g: identity(2), a: vec![1., 2.], c: vec![0., 0., 1., 0.], b, me };
    let s = checked(&q(vec![-1.0, 3.0], 0), TIGHT);
    assert_eq!((s.status, &s.active[..]), (Status::Optimal, &[1][..]));
    for (b, me) in [(1.0, 0), (1e-100, 0), (1.0, 1), (-1.0, 1)] {
        let s = checked(&q(vec![b, 3.0], me), TIGHT);
        assert_eq!(s.status, Status::Infeasible);
        assert_eq!(s.certificate.unwrap().w, [b.signum(), 0.0]);
    }
    assert_eq!(checked(&q(vec![0.0, 3.0], 1), TIGHT).dependent, [0]);
    let s = checked(&Qp { n: 2, g: identity(2), a: vec![1., 2.], ..Qp::default() }, 0.0);
    assert_eq!((&s.x[..], s.objective), (&[1.0, 2.0][..], -2.5));
    let none = Qp::default();
    assert_eq!(checked(&none, 0.0).status, Status::Optimal);
    assert_eq!(checked(&Qp { b: vec![1.0], ..none.clone() }, 0.0).status, Status::Infeasible);
    assert_eq!(checked(&Qp { b: vec![-1.0], ..none }, 0.0).status, Status::Optimal);
}

#[test]
fn projections() {
    let mut rng = Rng(11);
    for n in [1, 2, 10, 100] {
        for scale in [0.01, 1.0, 100.0] {
            // the simplex: x = max(a - t, 0) with sum 1, t from the sorted entries
            let a: Vec<f64> = (0..n).map(|_| scale * rng.normal()).collect();
            let mut c = vec![1.0; n];
            c.extend(identity(n));
            let mut b = vec![0.0; n + 1];
            b[0] = 1.0;
            let s = checked(&Qp { n, g: identity(n), a: a.clone(), c, b, me: 1 }, TIGHT);
            let mut order = a.clone();
            order.sort_by(|x, y| y.total_cmp(x));
            let (mut sum, mut t) = (0.0, 0.0);
            for (k, v) in order.iter().enumerate() {
                sum += v;
                if v - (sum - 1.0) / (k + 1) as f64 > 0.0 {
                    t = (sum - 1.0) / (k + 1) as f64;
                }
            }
            close(&s.x, &a.iter().map(|v| (v - t).max(0.0)).collect::<Vec<_>>(), 1e-12 * scale.max(1.0));
            // a box
            let mut c = identity(n);
            c.extend(identity(n).iter().map(|v| -v));
            let b: Vec<f64> = (0..2 * n).map(|_| -rng.unit()).collect();
            let s = checked(&Qp { n, g: identity(n), a: a.clone(), c, b: b.clone(), me: 0 }, 1e-15);
            close(&s.x, &(0..n).map(|j| a[j].clamp(b[j], -b[n + j])).collect::<Vec<_>>(), 0.0);
        }
    }
}

#[test]
fn hilbert() {
    for n in 2..=13usize {
        let g: Vec<f64> = (0..n * n).map(|k| 1.0 / (k / n + k % n + 1) as f64).collect();
        let mut c = identity(n);
        c.extend(vec![1.0; n]);
        for me in [0, 1] {
            // x_j >= 1/10 and sum x >= 2; a = G (1, -1, 1, ...)
            let a = (0..n).map(|i| (0..n).map(|j| g[i * n + j] * [1.0, -1.0][j % 2]).sum()).collect();
            let mut b = vec![0.1; n + 1];
            b[n] = 2.0;
            let s = checked(&Qp { n, g: g.clone(), a, c: c.clone(), b, me }, TIGHT);
            assert_eq!(s.status, Status::Optimal, "{n}");
            assert!(s.gap.abs() < 1e-14, "{n} {}", s.gap);
        }
    }
    // numerically semidefinite: refused
    let n = 16;
    let g: Vec<f64> = (0..n * n).map(|k| 1.0 / (k / n + k % n + 1) as f64).collect();
    assert!(matches!(Factored::new(n, Hessian::Matrix(&g), None), Err(Error::NotPositiveDefinite { pivot }) if pivot > 10));
}

#[test]
fn degenerate_vertices() {
    let (mut rng, mut rounded) = (Rng(8), 0);
    for round in 0..300 {
        // many more constraints than needed pass through one vertex, which is often the solution
        let n = 2 + rng.below(12);
        let m = n + rng.below(100);
        let mut q = random(&mut rng, n, m, 0, 0.0);
        if round % 2 == 0 {
            // few directions, repeated with different lengths
            for i in 0..m {
                let (k, t) = (rng.below(n + 2), 0.1 + rng.unit());
                if k < i {
                    (0..n).for_each(|j| q.c[i * n + j] = t * q.c[k * n + j]);
                    q.b[i] = t * q.b[k];
                }
            }
        }
        // b is rounded: a few of these vertices exist only to more than 4 eps
        let s = checked(&q, TIGHT);
        assert!(s.violation < 1e-13 && matches!(s.status, Status::Optimal | Status::Tolerable));
        rounded += (s.status == Status::Tolerable) as usize;
    }
    assert!(rounded < 10, "{rounded}");
}

fn shapes(seed: u64) {
    let mut rng = Rng(seed);
    for (n, m, me) in [(3, 5, 0), (5, 40, 2), (20, 10, 5), (20, 60, 0), (40, 200, 10), (60, 60, 20), (30, 1000, 0), (100, 150, 30)] {
        for _ in 0..if n * m > 5000 { 2 } else { 20 } {
            let q = random(&mut rng, n, m, me, 2.0);
            assert_eq!(checked(&q, TIGHT).status, Status::Optimal);
            // the opposite of a combination of three constraints, not compatible with them
            let mut t = q.clone();
            let (i, j, k) = (rng.below(m), rng.below(m), m - 1);
            if i == k || j == k {
                continue;
            }
            (0..n).for_each(|v| t.c[k * n + v] = -(q.c[i * n + v] + q.c[j * n + v]));
            t.b[k] = -(q.b[i] + q.b[j]) + 0.5;
            assert_eq!(checked(&t, TIGHT).status, Status::Infeasible);
        }
    }
}
#[test]
fn random_shapes_a() {
    shapes(21);
}
#[test]
fn random_shapes_b() {
    shapes(22);
}

#[test]
fn units_do_not_matter() {
    let mut rng = Rng(31);
    for round in 0..200 {
        let q = random(&mut rng, 8, 30, 2, 1.0);
        let s = checked(&q, TIGHT);
        // x = D y, constraints times r, everything times t; powers of two: the same arithmetic
        let two = |k: f64| 2f64.powi(k as i32);
        let d: Vec<f64> = (0..8).map(|_| two(rng.int(60))).collect();
        let r: Vec<f64> = (0..30).map(|_| two(rng.int(60))).collect();
        let t = two(rng.int(80));
        let mut p = q.clone();
        for i in 0..8 {
            (0..8).for_each(|j| p.g[j * 8 + i] *= d[i] * d[j]);
            (0..30).for_each(|k| p.c[k * 8 + i] *= d[i] * r[k]);
            p.a[i] *= d[i] * t;
        }
        (0..30).for_each(|k| p.b[k] *= r[k] * t);
        let z = checked(&p, TIGHT);
        assert_eq!(z.status, Status::Optimal);
        let x: Vec<f64> = z.x.iter().zip(&d).map(|(x, d)| x * d / t).collect();
        close(&x, &s.x, 1e-13 * s.x.iter().fold(1.0, |t, v| v.abs().max(t)));
        if round % 2 == 0 {
            // only the constraints and the common factor: bit for bit the same path and answer
            let mut p = q.clone();
            (0..30).for_each(|k| (0..8).for_each(|i| p.c[k * 8 + i] *= r[k]));
            (0..30).for_each(|k| p.b[k] *= r[k] * t);
            p.a.iter_mut().for_each(|a| *a *= t);
            let z = checked(&p, TIGHT);
            assert_eq!((&z.active, z.added, z.dropped), (&s.active, s.added, s.dropped));
            assert!(z.x.iter().zip(&s.x).all(|(a, b)| a / t == *b));
        }
    }
}

#[test]
fn one_factorisation_many_problems() {
    let mut rng = Rng(41);
    let q = random(&mut rng, 30, 80, 3, 1.0);
    // slightly unsymmetric: only the symmetric part counts
    let mut g = q.g.clone();
    let e = 1e-13 * (g[0] * g[31]).sqrt();
    g[1] += e;
    g[30] -= e;
    let (f, h) = (Factored::new(30, Hessian::Matrix(&q.g), None).unwrap(), Factored::new(30, Hessian::Matrix(&g), None).unwrap());
    for _ in 0..20 {
        let p = Qp { a: (0..30).map(|_| rng.normal()).collect(), ..q.clone() };
        let s = f.solve(&problem(&p), &Options::default()).unwrap();
        verify(&p, &s, TIGHT);
        assert_eq!(s.x, run(&p).unwrap().x);
        let s = h.solve(&problem(&p), &Options::default()).unwrap();
        verify(&Qp { g: g.clone(), ..p }, &s, 1e-13);
    }
}

#[test]
fn errors() {
    let q = small();
    let with = |f: &dyn Fn(&mut Qp)| {
        let mut t = q.clone();
        f(&mut t);
        run(&t).unwrap_err()
    };
    assert_eq!(with(&|q| q.g[4] = -1.0), Error::NotPositiveDefinite { pivot: 1 });
    assert_eq!(with(&|q| q.g[8] = 0.0), Error::NotPositiveDefinite { pivot: 2 });
    assert_eq!(with(&|q| (q.g[1], q.g[3]) = (1.0, 1.0)), Error::NotPositiveDefinite { pivot: 1 });
    assert_eq!(with(&|q| q.g[1] = 0.5), Error::NotSymmetric { row: 0, col: 1 });
    assert_eq!(with(&|q| q.g[1] = 1e-10), Error::NotSymmetric { row: 0, col: 1 });
    assert_eq!(with(&|q| q.me = 4), Error::Dimension);
    assert_eq!(with(&|q| q.n = 2), Error::Dimension);
    assert_eq!(with(&|q| q.b.truncate(2)), Error::Dimension);
    for v in [f64::NAN, f64::INFINITY] {
        assert_eq!(with(&|q| q.g[1] = v), Error::NotFinite);
        assert_eq!(with(&|q| q.a[1] = v), Error::NotFinite);
        assert_eq!(with(&|q| q.b[1] = v), Error::NotFinite);
        assert_eq!(with(&|q| q.c[1] = v), Error::NotFinite);
    }
    for v in [1e101, 1e300] {
        assert_eq!(with(&|q| q.g[0] = v), Error::Range);
        assert_eq!(with(&|q| q.a[0] = v), Error::Range);
        assert_eq!(with(&|q| q.b[0] = v), Error::Range);
        assert_eq!(with(&|q| q.c[0] = v), Error::Range);
    }
    let p = problem(&q);
    let o = Options::default();
    let l = |v: [f64; 9]| solve(3, Hessian::Factor(&v), &p, &o).unwrap_err();
    assert_eq!(l([1., 0., 0., 0., -1., 0., 0., 0., 1.]), Error::NotPositiveDefinite { pivot: 1 });
    assert_eq!(l([1., f64::NAN, 0., 0., 1., 0., 0., 0., 1.]), Error::NotFinite);
    assert_eq!(l([1., 1e60, 0., 0., 1., 0., 0., 0., 1.]), Error::Range);
    let s = |ptr: &[usize], row: &[usize]| {
        let c = Columns::Csc { colptr: ptr, rowind: row, values: &[1.0; 3] };
        solve(3, Hessian::Matrix(&q.g), &Problem { c, ..p }, &o).map(|s| s.status)
    };
    assert_eq!(s(&[0, 1, 2, 3], &[0, 1, 2]), Ok(Status::Optimal));
    assert_eq!(s(&[0, 1, 2, 2], &[0, 1, 2]), Err(Error::Sparse));
    assert_eq!(s(&[1, 1, 2, 3], &[0, 1, 2]), Err(Error::Sparse));
    assert_eq!(s(&[0, 2, 1, 3], &[0, 1, 2]), Err(Error::Sparse));
    assert_eq!(s(&[0, 2, 2, 3], &[1, 1, 2]), Err(Error::Sparse));
    assert_eq!(s(&[0, 1, 2, 3], &[0, 1, 3]), Err(Error::Sparse));
    assert_eq!(s(&[0, 1, 3], &[0, 1, 2]), Err(Error::Dimension));
    let huge = Factored::new(usize::MAX, Hessian::Matrix(&[]), None);
    assert_eq!(huge.unwrap_err(), Error::TooLarge);
    // as many constraints as anybody likes
    let b = vec![0.0; 10_000_001];
    let p = Problem { a: &[], c: Columns::Dense(&[]), b: &b, me: 0 };
    assert_eq!(solve(0, Hessian::Matrix(&[]), &p, &o).map(|s| s.status), Ok(Status::Optimal));
}

#[test]
fn cancel_at_every_poll() {
    let mut rng = Rng(3);
    let q = random(&mut rng, 70, 300, 5, 1.0);
    let count = Cell::new(0usize);
    let all = || {
        count.set(count.get() + 1);
        false
    };
    let o = Options { cancel: Some(&all), max_changes: None };
    let s = solve(q.n, Hessian::Matrix(&q.g), &problem(&q), &o).unwrap();
    let total = count.get();
    assert!(total > s.added + s.dropped + 70, "{total}");
    count.set(0);
    Factored::new(q.n, Hessian::Matrix(&q.g), Some(&all)).unwrap();
    assert!(count.get() > 70, "{}", count.get());
    for stop in 0..total {
        let left = Cell::new(stop as i64);
        let f = || {
            left.set(left.get() - 1);
            left.get() < 0
        };
        let e = solve(q.n, Hessian::Matrix(&q.g), &problem(&q), &Options { cancel: Some(&f), max_changes: None }).unwrap_err();
        assert_eq!((e, left.get()), (Error::Cancelled, -1));
    }
}

/// Constraints of very different weight, and light entries beside heavy ones in the same constraint: each constraint is
/// held to its own terms, so a light one can't hide behind the norm of x or of the matrix.
#[test]
fn light_beside_heavy() {
    let (mut rng, mut other) = (Rng(91), [0; 5]);
    for round in 0..600 {
        let n = 2 + rng.below(10);
        let m = n + rng.below(60);
        let mut q = random(&mut rng, n, m, round % 3, 1.0);
        let weight: Vec<f64> = (0..n).map(|_| 10f64.powf(3.0 * rng.int(3))).collect();
        for i in 0..m {
            let row = if round % 2 == 0 { 1.0 } else { 10f64.powf(rng.int(9)) };
            for j in 0..n {
                let keep = (rng.below(3) > 0) as u8 as f64; // some constraints see only light unknowns
                q.c[i * n + j] *= row * weight[j] * keep;
            }
        }
        // through a known point whose entries are as different as the weights
        let x: Vec<f64> = (0..n).map(|j| rng.normal() / weight[j].powf(rng.unit())).collect();
        for i in 0..m {
            let terms = || (0..n).map(|j| q.c[i * n + j] * x[j]);
            q.b[i] = terms().sum::<f64>() - if i < q.me { 0.0 } else { terms().map(f64::abs).sum::<f64>() * rng.unit() };
        }
        let s = checked(&q, TIGHT);
        assert!(s.violation.max(s.stationarity) < 1e-14, "{:?} {:e} {:e}", s.status, s.violation, s.stationarity);
        other[s.status as usize] += 1;
    }
    // rounding, seen from G^-1 a, moves the objective or a light unknown by more than `Optimal` allows
    assert!(other[1] < 60 && other[2] + other[4] == 0 && other[3] < 15, "{other:?}");
}

/// Clocks: x_i a time (seconds since 1970, about 1.8e9), differences at least some microseconds, all offsets kept.
#[test]
fn time_stamps() {
    let mut rng = Rng(92);
    for n in [3, 20, 120] {
        for base in [0.0, 1.8e9, 1.8e15] {
            let a: Vec<f64> = (0..n).map(|k| base + 1e-3 * k as f64 + 2e-3 * rng.normal()).collect();
            let mut c = vec![0.0; n * (n - 1)];
            for i in 0..n - 1 {
                (c[i * n + i], c[i * n + i + 1]) = (-1.0, 1.0);
            }
            let b: Vec<f64> = (0..n - 1).map(|_| 1e-4 * rng.unit()).collect();
            let q = Qp { n, g: identity(n), a: a.clone(), c, b: b.clone(), me: 0 };
            let s = checked(&q, TIGHT);
            assert_eq!(s.status, Status::Optimal);
            // the exact answer: isotonic regression of a_k - (b_1 + ... + b_k), by the min-max formula
            let mut off = vec![0.0; n];
            (1..n).for_each(|k| off[k] = off[k - 1] + b[k - 1]);
            let z: Vec<f64> = (0..n).map(|k| a[k] - base - off[k]).collect();
            for k in 0..n {
                let low = (0..=k).map(|i| (k..n).map(|j| z[i..=j].iter().sum::<f64>() / (j - i + 1) as f64).fold(f64::INFINITY, f64::min));
                let x = low.fold(f64::NEG_INFINITY, f64::max) + off[k];
                assert!((s.x[k] - base - x).abs() <= 1e-14 + 2.0 * f64::EPSILON * base, "{n} {base} {k} {} {x}", s.x[k] - base);
            }
        }
    }
}

/// min x_n with x_{k+1} - x_k >= 3, 4, x >= T: the differences count, however large T is.
#[test]
fn differences_beside_offsets() {
    for t in [0.0, 1.7e9, 1.7e12, -1.7e12] {
        for e in [1.0, 1e-3, 1e-9] {
            let g: Vec<f64> = identity(3).iter().map(|v| v * e).collect();
            let c = vec![-1., 1., 0., 0., -1., 1., 1., 0., 0., 0., 1., 0., 0., 0., 1.];
            let q = Qp { n: 3, g, a: vec![0.0, 0.0, -1.0], c, b: vec![3.0, 4.0, t, t, t], me: 0 };
            let s = checked(&q, TIGHT);
            assert_eq!(s.status, Status::Optimal);
            if t >= 0.0 {
                assert_eq!(s.x, [t, t + 3.0, t + 7.0]);
            } else {
                assert!(s.x[1] - s.x[0] >= 3.0 && s.x[2] - s.x[1] >= 4.0);
            }
        }
    }
    // equations that differ only by a coefficient of 5e-9 beside 1 are not contradictory: x_2 = 2e8 (or x_1 = 2)
    for sign in [1.0, -1.0] {
        let q = Qp { n: 2, g: identity(2), a: vec![0.0; 2], c: vec![1.0, 0.0, sign, 5e-9], b: vec![1.0, sign + 1.0], me: 2 };
        for me in [0, 2] {
            let q = Qp { me, ..q.clone() };
            let s = checked(&q, TIGHT);
            let x = if me == 0 && sign == 1.0 { 1e-8 } else { 2e8 };
            assert_eq!((s.status, s.x[1]), (Status::Optimal, x), "{sign} {me}");
        }
    }
    // the same coefficient in a unit in which it is lost beside the 1: still no contradiction
    let q = Qp { n: 2, g: vec![1.0, 0.0, 0.0, 1e14], a: vec![0.0; 2], c: vec![1.0, 0.0, 1.0, 5e-9], b: vec![1.0, 2.0], me: 2 };
    let s = checked(&q, TIGHT);
    assert_eq!((s.status, s.x[1]), (Status::Optimal, 2e8));
    // normals that differ in the last digit, and sides by 2^-44: x_1 = -1024 is found, but the rounding of the sides moves
    // the objective by a tenth
    let c = vec![1.0 / 3.0, 1.0, -1.0 / 3.0 - 2f64.powi(-54), -1.0];
    let s = checked(&Qp { n: 2, g: identity(2), a: vec![0.0; 2], c, b: vec![1.0, 2f64.powi(-44) - 1.0], me: 0 }, TIGHT);
    assert!(s.status == Status::Inaccurate && s.gap_ratio > 0.01 && (s.x[0] + 1024.0).abs() < 1e-9, "{s:?}");
    // a heavy cost on one unknown does not excuse another
    for w in [1e10, 1e20, 1e30] {
        let q = Qp { n: 2, g: identity(2), a: vec![w, 0.0], c: vec![0.0, 1.0, -1.0, 0.0], b: vec![1e-3, -2.0], me: 0 };
        let s = checked(&q, TIGHT);
        assert!(s.status != Status::Optimal || s.x == [2.0, 1e-3], "{s:?}");
        assert!(w > 1e20 || s.status == Status::Optimal);
    }
}

/// The sum in doubles is 1 or 1 + 2^-52 >= 1, the true one is less by 49 2^-54.
#[test]
fn violation_hidden_by_rounding() {
    let n = 400;
    for more in [0.0, 0.9 * f64::EPSILON] {
        let mut a = vec![0.0; n];
        (a[0], a[1]) = (1.0, more);
        (8..n).step_by(8).for_each(|j| a[j] = -(2f64.powi(-54)));
        let q = Qp { n, g: identity(n), a, c: vec![1.0; n], b: vec![1.0], me: 0 };
        let s = checked(&q, TIGHT);
        assert_eq!((s.status, s.added), (Status::Optimal, 1));
    }
}

/// One violated light constraint among many satisfied ones is found.
#[test]
fn many_constraints() {
    let mut rng = Rng(93);
    let (n, m) = (8, 100_000);
    let mut q = random(&mut rng, n, m, 0, 1.0);
    let s = checked(&q, TIGHT);
    assert_eq!(s.status, Status::Optimal);
    // through x, but 3e-14 of its terms beyond it
    let i = 77_777;
    let size: f64 = (0..n).map(|j| (q.c[i * n + j] * s.x[j]).abs()).sum();
    q.b[i] = (0..n).map(|j| q.c[i * n + j] * s.x[j]).sum::<f64>() + 3e-14 * size;
    let t = checked(&q, TIGHT);
    assert!(t.active.contains(&i) && t.status == Status::Optimal, "{:?}", t.active);
}

/// Far more random half-spaces than can have a common point. The method then goes through vertices with entries of 1e10 and
/// more, from which a vector rounded to doubles proves little; it must still say `Infeasible`, and soon.
#[test]
fn infeasible_among_many() {
    let mut rng = Rng(94);
    let mut far = 0.0f64;
    for round in 0..240 {
        let n = if round < 230 { 2 + round / 4 } else { 60 + 10 * (round - 230) };
        let m = 25 * n;
        let mut q = random(&mut rng, n, m, 0, 0.0);
        q.b.iter_mut().for_each(|b| *b = 0.5 * rng.unit() - 0.25);
        let s = checked(&q, TIGHT);
        assert_eq!(s.status, Status::Infeasible, "n = {n}, round {round}");
        assert!(s.added + s.dropped < 10 * n + 50, "n = {n}: {} {}", s.added, s.dropped);
        far = far.max(s.x.iter().fold(0.0, |t, x| t.max(x.abs())));
    }
    println!("infeasible among many: largest x {far:.1e}");
}

/// n half-spaces that meet only 1/e away, and a last one that contradicts them. There n normals are nearly dependent, x is of
/// size 1/e, and the vector, rounded to doubles, excludes hardly more than x itself.
#[test]
fn infeasible_far_out() {
    let mut rng = Rng(95);
    let mut seen = [0; 5];
    for round in 0..640 {
        let (n, e) = if round < 600 { (2 + round % 60, 10f64.powf(-9.0 - 5.0 * rng.unit())) } else { (160, 10f64.powf(-11.0 - 2.0 * rng.unit())) };
        let m = 2 * n + 1;
        let mut q = random(&mut rng, n, m, 0, 0.0);
        q.b = (0..m).map(|i| if i < n { rng.unit() } else { -10.0 / e }).collect();
        for (to, start) in [(n - 1, 1.0), (m - 1, 0.0)] {
            let mut v: Vec<f64> = (0..n).map(|_| start * e * rng.normal()).collect();
            for i in (0..n).filter(|&i| i < to) {
                let t = 0.5 + rng.unit();
                (0..n).for_each(|j| v[j] -= t * q.c[i * n + j]);
            }
            q.c[to * n..(to + 1) * n].copy_from_slice(&v);
        }
        q.b[m - 1] = 1.0;
        let s = checked(&q, TIGHT);
        assert!(s.added + s.dropped < 10 * n + 50, "n = {n}: {} {}", s.added, s.dropped);
        seen[s.status as usize] += 1;
    }
    println!("infeasible far out: {seen:?}");
    assert!(seen[2] == 640);
}

/// The same with the last vertex at 1e15 to 1e19: the vector rounded to doubles excludes less than the point the method has reached, and only
/// in two words shows that nothing is feasible.
#[test]
fn infeasible_beyond_the_doubles() {
    let mut rng = Rng(96);
    let mut seen = [0; 5];
    for round in 0..400 {
        let (n, e) = (2 + round % 20, 10f64.powf(-15.0 - 4.0 * rng.unit()));
        let mut q = random(&mut rng, n, n + 1, 0, 0.0);
        q.b = (0..=n).map(|i| if i < n { rng.unit() } else { 1.0 }).collect();
        // c_(n-1) = -(combination of the others) + e: the vertex is at 1 / e; the last constraint is the opposite of a combination of all
        for (to, start) in [(n - 1, 1.0), (n, 0.0)] {
            let mut v: Vec<f64> = (0..n).map(|_| start * e * rng.normal()).collect();
            for i in 0..to {
                let t = 0.5 + rng.unit();
                (0..n).for_each(|j| v[j] -= t * q.c[i * n + j]);
            }
            q.c[to * n..(to + 1) * n].copy_from_slice(&v);
        }
        let s = checked(&q, TIGHT);
        seen[s.status as usize] += 1;
    }
    println!("infeasible beyond the doubles: {seen:?}");
    assert!(seen[2] == 400);
}

/// Two opposite half-planes that miss each other by the rounding of their coefficients (check/exact.py, `slightly`): neither a common point nor
/// a proof. With 30 copies of the one the method gives up after 20 of them, long before `max_changes`.
#[test]
fn many_that_cannot_be_settled() {
    let mut c = vec![0.20366131502203114, -3.2382029676559867];
    let mut b = vec![4.093234398868622];
    for _ in 0..30 {
        c.extend([-0.06788710500734371, 1.0794009892186622]);
        b.push(-1.364411466256929);
    }
    let g = vec![3.4074580210235244, -2.4651977530052247, -2.4651977530052247, 1.8213451373260283];
    let q = Qp { n: 2, g, a: vec![-8.139410156294769, 8.049346682463618], c, b, me: 0 };
    let s = solve(2, Hessian::Matrix(&q.g), &problem(&q), &Options { max_changes: Some(25), cancel: None }).unwrap();
    assert_eq!((s.status, s.added), (Status::Inaccurate, 1), "{s:?}");
    // the same rows as equations: those after the 20th are in neither list (SPEC.md, `dependent`)
    let s = run(&Qp { me: 31, ..q }).unwrap();
    assert_eq!((s.status, &s.active[..], s.dependent), (Status::Inaccurate, &[0][..], (1..=20).collect::<Vec<_>>()));
}

/// tridiag(-1, 4, -1)
fn chain(n: usize) -> Vec<f64> {
    (0..n * n).map(|k| [4.0, -1.0, 0.0][(k / n).abs_diff(k % n).min(2)]).collect()
}

/// A reviewer's problems: a load at k and k + 1 in the middle, both held at 1 by a bound (`two`), or only x_k. x falls by 3.7 from one unknown to the next;
/// beyond about 1e-32 the refinement can't make rows right against their own terms alone. Closed form: with p_0 = 0, p_1 = 1, p_(j+1) = 4 p_j - p_(j-1), the row
/// x_1, x_2, .. to a bound is p_j / p_k. Every entry of x to 1e-32 or 1e-14 of itself.
#[test]
fn local_loads() {
    for n in (20..=400).step_by(20).chain([150]) {
        let (g, k) = (chain(n), n / 2);
        let mut l = vec![0.0; n * n];
        let mut below = 0.0f64;
        for j in 0..n {
            let t = (4.0 - below * below).sqrt();
            (l[j * n + j], below) = (t, -1.0 / t);
            if j + 1 < n {
                l[j * n + j + 1] = below;
            }
        }
        let mut p = vec![0.0, 1.0];
        (1..n + 1).for_each(|j| p.push(4.0 * p[j] - p[j - 1]));
        for two in [true, false] {
            let mut a = vec![0.0; n];
            (a[k], a[k + 1]) = (10.0, 7.0);
            let mut c = vec![0.0; n * if two { 2 } else { 1 }];
            c[k] = -1.0;
            if two {
                c[n + k + 1] = -1.0;
            }
            // the right part, n - k - 1 unknowns beside x_k: free, or held too
            let right = n - k - 1;
            let edge = if two { 1.0 } else { (7.0 + 1.0) * p[right] / p[right + 1] };
            let x: Vec<f64> = (0..n).map(|j| if j <= k { p[j + 1] / p[k + 1] } else { edge * p[n - j] / p[right] }).collect();
            let q = Qp { n, g: g.clone(), a, b: vec![-1.0; c.len() / n], c, me: 0 };
            let s = checked(&q, TIGHT);
            let t = solve(n, Hessian::Factor(&l), &problem(&q), &Options::default()).unwrap();
            for s in [&s, &t] {
                assert_eq!((s.status, s.active.len()), (Status::Optimal, q.m()), "{n} {two} {:e}", s.stationarity);
                s.x.iter().zip(&x).for_each(|(s, x)| assert!((s - x).abs() <= 1e-14 * x + 1e-32, "{n} {two}: {s:e} {x:e}"));
            }
            // the allowance for the whole excuses no error in the largest entries, nor one far smaller
            for d in [1e-10, 1e-14] {
                let mut bad = s.x.clone();
                bad[k - 1] *= 1.0 + d;
                assert!(q.check_optimal(&bad, &s.u, TIGHT, 1.0).unwrap_err().contains("stationarity"));
                assert!(q.worst_stationarity(&bad, &s.u) > d / 100.0);
            }
        }
    }
}

/// Four kinds of G whose inverse decays, a load in one place, and bounds or equations there, elsewhere or everywhere.
#[test]
fn banded() {
    for (n, kind) in [30, 60, 100, 200].into_iter().flat_map(|n| (0..4).map(move |k| (n, k))) {
        let mut g = chain(n);
        for (at, v) in g.iter_mut().enumerate().filter(|_| kind > 0) {
            let (i, j) = (at / n, at % n);
            let d = i.abs_diff(j);
            // second differences: row t of D has 1, -2, 1 at t, t + 1, t + 2
            let bend = |t: usize, i: usize| if t + 2 < n && (t..t + 3).contains(&i) { [1.0, -2.0, 1.0][i - t] } else { 0.0 };
            let tiny = |v: f64| if v < 1e-100 { 0.0 } else { v };
            *v = match kind {
                1 => (i.saturating_sub(2)..=i).map(|t| 2.0 * bend(t, i) * bend(t, j)).sum::<f64>() + if d == 0 { 1.0 } else { 0.0 },
                2 => tiny((-0.25 * (d * d) as f64).exp()) + if d == 0 { 0.5 } else { 0.0 },
                _ => 0.5f64.powi(d as i32),
            };
        }
        for at in [2, n / 2, n - 5] {
            let far = (at + n / 3) % (n - 4);
            let three = |at: usize, f: fn(f64) -> f64| (0..3).map(|i| vec![(at + i, 1.0), (at + i + 1, f(i as f64))]).collect::<Vec<_>>();
            let bounds = |s: f64| (0..n).map(|j| vec![(j, s)]).collect::<Vec<_>>();
            for (rows, b, me) in [
                (vec![], vec![], 0),
                (vec![vec![(at, -1.0)]], vec![-1.0], 0),
                (bounds(1.0), vec![0.0; n], 0),
                (bounds(-1.0), vec![-0.5; n], 0),
                (three(at, |i| 1.0 + i), vec![1.0, 2.0, -1.0], 3),
                (three(far, |i| 1.0 + i), vec![1.0, 2.0, -1.0], 3),
                (three(far, |i| -2.0 - i), vec![0.0; 3], 3),
            ] {
                let mut c = vec![0.0; n * rows.len()];
                rows.iter().enumerate().for_each(|(i, r)| r.iter().for_each(|&(j, v)| c[i * n + j] = v));
                let mut a = vec![0.0; n];
                (a[at], a[at + 1]) = (10.0, 7.0);
                let q = Qp { n, g: g.clone(), a, c, b, me };
                let s = run(&q).unwrap();
                assert_eq!(s.status, Status::Optimal, "n {n} kind {kind} load {at} {} rows: {:e} {:e}", q.m(), s.violation, s.stationarity);
                q.check_optimal(&s.x, &s.u, TIGHT, 1.000001e-10).unwrap();
            }
        }
    }
}

/// x = G^-1 e_1 falls by 3.7 or 30 a step, for n = 600 far below the range of f64: what can't be seen in a product with the data is 0.
#[test]
fn decay_to_nothing() {
    let n = 600;
    for (d, fall) in [(4.0, 2.0 + 3f64.sqrt()), (30.0, 15.0 + 224f64.sqrt())] {
        let mut g = chain(n);
        (0..n).for_each(|j| g[j * n + j] = d);
        let mut a = vec![0.0; n];
        a[0] = 1.0;
        for c in [vec![], identity(n)] {
            let q = Qp { n, g: g.clone(), a: a.clone(), b: vec![0.0; c.len() / n], c, me: 0 };
            let s = run(&q).unwrap();
            assert_eq!((s.status, s.active.len(), s.x[n - 1]), (Status::Optimal, 0, 0.0));
            for (j, x) in s.x.iter().enumerate() {
                let want = fall.powi(-1 - j as i32);
                assert!((x - want).abs() <= 1e-15 * want + 1e-32 && (*x != 0.0 || want < 1e-280), "{d} {j}: {x:e} {want:e}");
            }
            // three equations with right sides 0 at the far end: for d = 4 their multipliers vanish too
            let mut c = vec![0.0; 3 * n];
            (0..3).for_each(|i| (c[i * n + 580 + i], c[i * n + 581 + i]) = (1.0, -2.0 - i as f64));
            let far = run(&Qp { c, b: vec![0.0; 3], me: 3, ..q.clone() }).unwrap();
            assert_eq!((far.status, far.x[0]), (Status::Optimal, s.x[0]));
            assert!(far.u.iter().all(|u| u.abs() < 1e-40 && (*u == 0.0 || d > 4.0)), "{:?}", far.u);
            // stopped at once: the same x
            let s = solve(n, Hessian::Matrix(&q.g), &problem(&q), &Options { max_changes: Some(0), cancel: None }).unwrap();
            assert_eq!(s.x[n - 1], 0.0);
        }
    }
}

/// An equation violated from above needs a step of negative length (check/exact.py, `ints`): with steps cut at 0 the method went round until
/// `max_changes`, 650 constraints.
#[test]
fn equation_met_from_above() {
    let c = [-3, 2, 1, 0, -3, -2, 3, -2, 3, 0, -3, 0, 3, -3, 3, -1, -1, -3, 2, 0, 3, -2, 2, 1, -3, 1, -2, 0, 1, -2, 0, 2, 0, 0, 1, -3];
    let b = [-2, -1, -4, 2, 1, -3, 1, -3, 0, -2, 4, 0];
    let g = vec![4., 2., 0., 2., 5., -2., 0., -2., 2.];
    let s = checked(&Qp { n: 3, g, a: vec![5., 4., 1.], c: c.map(f64::from).to_vec(), b: b.map(f64::from).to_vec(), me: 1 }, TIGHT);
    assert!(s.status == Status::Infeasible && s.added + s.dropped < 20, "{s:?}");
}

/// The numerical examples of SPEC.md, "Status".
#[test]
fn examples_of_the_specification() {
    // `Optimal`, and x far from the exact solution (-1, 2)
    let q = Qp { n: 2, g: identity(2), a: vec![0.0; 2], c: vec![1.0, 1.0, -1.0, -1.0 + 2f64.powi(-51)], b: vec![1.0, -1.0 + 2f64.powi(-50)], me: 0 };
    let s = checked(&q, TIGHT);
    assert!(s.status == Status::Optimal && s.violation < 4e-16 && s.gap == 0.0, "{s:?}");
    close(&s.x, &[0.5, 0.5], 1e-15);
    // a large unknown that has nothing to do with the others makes D large, but doesn't make the wrong point `Optimal`
    let (q, meant) = (decimals(), [-0.517, 0.040, -0.790]);
    let c = q.c.chunks(3).flat_map(|r| [r[0], r[1], r[2], 0.0]).collect();
    let s = checked(&Qp { n: 4, g: identity(4), a: [&q.a[..], &[1e6]].concat(), c, ..q }, TIGHT);
    assert!(s.status == Status::Inaccurate && s.gap_ratio < 1e-10 && s.sensitivity > 0.1 && s.x[3] == 1e6 && (s.x[2] - meant[2]).abs() > 1.9, "{s:?}");
    close(&s.x[..3], &[-0.364, -0.690, 1.181], 1e-3);
    // `Infeasible`, though (1 - 2^30, 2^30) satisfies both constraints exactly: it isn't within the radius
    let (d, e) = (2f64.powi(-50), 2f64.powi(-20));
    let q = Qp { n: 2, g: identity(2), a: vec![0.0; 2], c: vec![1.0, 1.0, -1.0, -1.0 + d], b: vec![1.0, -1.0 + e], me: 0 };
    let (s, z) = (checked(&q, TIGHT), [1.0 - 2f64.powi(30), 2f64.powi(30)]);
    let radius = s.certificate.as_ref().map_or(0.0, |c| c.radius);
    assert!(s.status == Status::Infeasible && radius <= z[1] && radius > 0.999 * z[1], "{s:?}");
    assert!(z[0] + z[1] == 1.0 && -z[0] - z[1] + d * z[1] == q.b[1]);
}

/// The same: a pair at d = 2^-38, against the exact solution (check/exact.py, `optimum`), and what is lost below the range of f64.
#[test]
fn more_examples_of_the_specification() {
    let c = vec![9.9, 5.29, 6.81, -9.9, -5.29, -6.809999999996362];
    let q = Qp { n: 3, g: vec![4., 4., -2., 4., 5., -2., -2., -2., 10.], a: vec![-11., 12., -12.], c, b: vec![28.13, -28.129999999992723], me: 0 };
    let s = checked(&q, TIGHT);
    assert!(s.status == Status::Optimal && s.active.len() == 1, "{s:?}");
    close(&s.x, &[-3.39471, 9.10297, 1.99455], 1e-5);
    let off = s.x.iter().zip([-3.40190549146971, 9.109426156058625, 2.0]).fold(0.0f64, |t, (x, e)| t.max((x - e).abs()));
    assert!(off > 0.007 && off < 0.0073 && s.sensitivity < 1e-14, "{off}");
    // 1e50 x >= 1e-100 with G = 1e-50: the objective is 5e-351; with G = 1e-100 and 1e100 x >= 1e-100 x is so small that its products vanish
    let small = |g: f64, c: f64| run(&Qp { n: 1, g: vec![g], a: vec![0.0], c: vec![c], b: vec![1e-100], me: 0 });
    let s = small(1e-50, 1e50).unwrap();
    assert!(s.status == Status::Optimal && (s.x[0] / 1e-150 - 1.0).abs() < 1e-15 && s.objective == 0.0, "{s:?}");
    assert_eq!(small(1e-100, 1e100).unwrap_err(), Error::Range);
    let s = run(&Qp { n: 1, g: vec![1e100], a: vec![1e-100], c: vec![], b: vec![], me: 0 }).unwrap();
    assert!((s.objective / -5e-301 - 1.0).abs() < 1e-15);
}

/// Found by check/exact.py (`huge`): x = b_6 / c_6 = -8.5, and G^-1 a = -1e58. Two words refined only as far as G^-1 a asks for are off by 3e-7 there.
#[test]
#[rustfmt::skip]
fn a_solution_far_smaller_than_the_start() {
    let c = vec![3.7570152826226835e+17, 7.335657980453968e+16, 7.219501726990499e+17, -1.3165070418748986e+17, 4.784222917067623e+17, -6.986473295249352e+17, 6.12975352128772e+16, 1.192121857120527e+18, 3.660086217559829e+17];
    let b = vec![-5.512748840651575e+74, -7.330120896445236e+74, -1.9347031562528336e+75, -2.1726870130325398e+17, -1.785946515312402e+75, 3.2326349267939744e+17, -5.2099967967538406e+17, -2.3937849440064747e+75, -1.6073579797775108e+75];
    let q = Qp { n: 1, g: vec![1.1015436672393632e-20], a: vec![-1.411056839944067e+38], c, b, me: 0 };
    let s = checked(&q, TIGHT);
    assert_eq!((s.status, &s.active[..], s.x[0]), (Status::Optimal, &[6][..], q.b[6] / q.c[6]));
}

/// Unknowns of size 1 beside one of 1e33 and 1e38 (check/exact.py, `apart`): neither the allowance for the whole nor setting small entries to 0 may touch
/// them. Solutions from exact.py, in fractions.
#[test]
#[rustfmt::skip]
fn small_unknowns_beside_huge_ones() {
    for (q, x) in [
        (Qp { n: 4, g: vec![2.0, 0., 0., 0., 0., 1.0, 0., 0., 0., 0., 1.0, 0., 0., 0., 0., 2.0], a: vec![-2.0, -2.0, -3.0, 0.], c: vec![6.708574275942476e+25, 0., 0., 0., 0., 2.0, 1.0, -1.0, 0., 2.0, 2.0, 0., 0., -2.0, 0., -2.0, 0., -2.0, -1.0, -2.0, 0., -2.0, -2.0, -2.0], b: vec![6.708574275942475e+58, -1.0, 0., 0., 0., 0.], me: 0 }, vec![1e+33, 0.25, -0.25, -0.25]),
        (Qp { n: 5, g: vec![2.0, 0., 0., 0., 0., 0., 2.0, 0., 0., 0., 0., 0., 2.0, 0., 0., 0., 0., 0., 2.0, 0., 0., 0., 0., 0., 2.0], a: vec![-1.0, 0., 3.0, 3.0, 3.0], c: vec![56955616.80427552, 0., 0., 0., 0., 0., 94178719.3500176, 0., 0., 0., 0., 0., -2.0, -1.0, 0.], b: vec![5.6955616804275516e+45, 9.417871935001761e+45, 0.], me: 0 }, vec![1e+38, 1e+38, -0.3, 0.6, 1.5]),
    ] {
        let s = checked(&q, TIGHT);
        assert_eq!(s.status, Status::Optimal);
        s.x.iter().zip(&x).for_each(|(s, x)| assert!((s - x).abs() <= 1e-15 * x.abs(), "{s:e} {x:e}"));
        // off in the small ones: seen, whatever the size of the others
        for j in (0..q.n).filter(|&j| x[j].abs() < 1e3) {
            let mut bad = s.x.clone();
            bad[j] *= 1.0 + 1e-9;
            assert!(q.check_optimal(&bad, &s.u, TIGHT, 1.0).is_err());
        }
    }
}

/// Rows that are nearly combinations of others, G = I: about 1 problem in 5000 had a constraint in the working set twice, and a vector, `margin`, u or
/// `stationarity` that didn't belong together. `verify` compares them, whatever the status.
#[test]
fn nearly_combinations_of_others() {
    let mut rng = Rng(1);
    let mut seen = [0usize; 6];
    for _ in 0..40000 {
        let (n, m, cents) = (2 + rng.below(5), 3 + rng.below(10), rng.below(2) == 1);
        let val = |rng: &mut Rng| if cents { rng.int(300) / 100.0 } else { rng.int(3) };
        let (mut c, mut b) = (Vec::new(), Vec::new());
        for i in 0..m {
            if i == 0 || rng.below(2) == 1 {
                (0..n).for_each(|_| c.push(val(&mut rng)));
                b.push(rng.int(8));
                continue;
            }
            let (k, l, at) = (rng.below(i), rng.below(i), rng.below(n));
            let (s, t) = ([1.0, -1.0, -1.0, -1.4, 0.5, -2.0][rng.below(6)], [0.0, 0.0, 0.0, 1.0, -1.0, 0.5][rng.below(6)]);
            let e = 10f64.powi(-9 - rng.below(5) as i32);
            for j in 0..n {
                let off = if j == at { e * rng.int(1) } else { 0.0 };
                c.push(s * c[k * n + j] + t * c[l * n + j] + off);
            }
            b.push(s * b[k] + t * b[l] + e * rng.int(3));
        }
        let me = if rng.below(4) == 0 { rng.below(3).min(n) } else { 0 };
        let q = Qp { n, g: identity(n), a: (0..n).map(|_| if rng.below(2) == 0 { 0.0 } else { val(&mut rng) }).collect(), c, b, me };
        match run(&q) {
            Err(e) => {
                assert_eq!(e, Error::Range); // SPEC.md, "Errors"
                seen[5] += 1
            }
            Ok(s) => {
                seen[s.status as usize] += 1;
                verify(&q, &s, TIGHT);
                same_stationarity(&q, &s);
            }
        }
    }
    println!("optimal, tolerable, infeasible, inaccurate, limit, error: {seen:?}");
    assert!(seen[0] > 5000 && seen[2] > 10000 && seen[4] < 400 && seen[5] < 200);
}

/// Found by check/exact.py (`zeros`): on the way there is a vector with b'w > 0 that excludes no more than |x_j| < 1e-32. It proves nothing
/// and mustn't be taken for a proof; a better one follows.
#[test]
fn infeasibility_vectors_must_say_something() {
    let c = vec![0., 1., 1e13, 1e13, 2e10, 2e10, 0., -3., 3., 1., 2., 3., 1., 0., -1., 3., 1., 0., 0., 1.];
    let g = vec![1.386615452015403e-06, 3.886328491755734e-07, 3.886328491755734e-07, 5.166637558154075e-06];
    let s = checked(&Qp { n: 2, g, a: vec![0.0, 9e-6], c, b: vec![1., 0., 0., 3., -9., 3., 1., -1., 0., 0.], me: 3 }, TIGHT);
    assert!(s.status == Status::Infeasible && s.certificate.as_ref().unwrap().radius > 1e10, "{s:?}");
}

/// Far more half-spaces than can meet, n = 500 (`examples/pauses.rs`, "many"): the method passes through vertices with entries of 1e14, where
/// the infeasibility vector shows enough only in two words. Judged as doubles it is never believed, and the method went on for half an hour.
#[test]
fn infeasible_through_far_vertices() {
    let (n, m) = (500, 25000);
    let mut z = 88_172_645_463_325_252u64;
    let mut unit = || {
        z ^= z << 13;
        z ^= z >> 7;
        z ^= z << 17;
        (z >> 11) as f64 / (1u64 << 53) as f64 - 0.5
    };
    let mut l = vec![0.0; n * n];
    for j in 0..n {
        (j + 1..n).for_each(|i| l[j * n + i] = unit() / (n as f64).sqrt());
    }
    let g: Vec<f64> = (0..n * n).map(|k| if k % n == k / n { 4.0 } else { l[(k % n).min(k / n) * n + (k % n).max(k / n)] }).collect();
    let a: Vec<f64> = (0..n).map(|_| 10.0 * unit()).collect();
    let c: Vec<f64> = (0..n * m).map(|_| unit()).collect();
    let b: Vec<f64> = (0..m).map(|_| 0.5 * unit()).collect();
    let q = Qp { n, g, a, c, b, me: 0 };
    let s = solve(n, Hessian::Matrix(&q.g), &problem(&q), &Options { max_changes: Some(1500), cancel: None }).unwrap();
    assert_eq!(s.status, Status::Infeasible);
    let w = s.certificate.as_ref().unwrap();
    assert!(q.check_infeasible(&w.w, w.radius).is_ok());
}

/// The guard at the start: nonzero numbers from 1e-100 to 1e100, on the diagonal of a factor 1e-50 to 1e50; one step outside is `Range`.
#[test]
fn the_range_of_the_data() {
    let q = Qp { n: 2, g: identity(2), a: vec![1.0, -2.0], c: vec![1.0, 1.0, 0.0, 1.0], b: vec![1.0, 0.5], me: 1 };
    let (up, down) = (|v: f64| f64::from_bits(v.to_bits() + 1), |v: f64| f64::from_bits(v.to_bits() - 1));
    let (large, small) = (1e100, 1e-100);
    for sign in [1.0, -1.0] {
        for (v, inside) in [(large, true), (up(large), false), (small, true), (down(small), false), (1e300, false), (5e-324, false), (0.0, true)] {
            let v = sign * v;
            let sparse = |q: &Qp| {
                let (ptr, row, val) = sparse(q);
                solve(2, Hessian::Matrix(&q.g), &Problem { c: Columns::Csc { colptr: &ptr, rowind: &row, values: &val }, ..problem(q) }, &Options::default())
            };
            let cases = [
                Qp { a: vec![1.0, v], ..q.clone() },
                Qp { b: vec![1.0, v], ..q.clone() },
                Qp { b: vec![v, 0.5], ..q.clone() },
                Qp { c: vec![1.0, 1.0, v, 1.0], ..q.clone() },
                Qp { c: vec![1.0, 1.0, 0.0, v], ..q.clone() },
            ];
            for (k, t) in cases.iter().enumerate() {
                let (s, p) = (run(t), sparse(t));
                assert_eq!((s.is_ok(), p.is_ok()), (inside, inside), "{k} {v:e} {s:?} {p:?}");
                match s {
                    Ok(s) => verify(t, &s, TIGHT),
                    Err(e) => assert_eq!((e, p.unwrap_err()), (Error::Range, Error::Range)),
                }
            }
            if v.abs() < 1.0 {
                let t = Qp { g: vec![1.0, v, v, 1.0], ..q.clone() };
                assert_eq!(run(&t).map(|s| s.status), if inside { Ok(Status::Optimal) } else { Err(Error::Range) }, "{v:e}");
                let l = [1.0, v, 0.0, 1.0];
                assert_eq!(solve(2, Hessian::Factor(&l), &problem(&q), &Options::default()).map(|s| s.status), if inside { Ok(Status::Optimal) } else { Err(Error::Range) }, "{v:e}");
            }
            if v > 0.0 {
                let t = Qp { g: vec![1.0, 0.0, 0.0, v], ..q.clone() };
                assert_eq!(run(&t).is_ok(), inside, "{v:e}");
            }
        }
    }
    for (v, inside) in [(1e50, true), (up(1e50), false), (1e-50, true), (down(1e-50), false)] {
        let s = solve(2, Hessian::Factor(&[1.0, 0.0, 0.0, v]), &problem(&q), &Options::default());
        assert_eq!(s.is_ok(), inside, "{v:e} {s:?}");
    }
    assert!(Error::Range.to_string().contains("outside 1e-100 to 1e100"));
    // a and b together: 2^200 beside 2^200 / 1e140
    let (top, v) = (2f64.powi(200), 2f64.powi(200) / 1e140);
    for (v, inside) in [(v, true), (down(v), false)] {
        for (a, b) in [(vec![top, v], vec![0.0, 0.0]), (vec![top, 0.0], vec![0.0, v]), (vec![0.0, v], vec![-top, 0.0])] {
            let t = Qp { a, b, c: identity(2), me: 0, ..q.clone() };
            assert_eq!(run(&t).map(|s| s.status), if inside { Ok(Status::Optimal) } else { Err(Error::Range) }, "{t:?}");
        }
    }
}

/// Cases of a reviewer: small sides that vanished beside large ones and were called `Optimal`, a vector C w that vanished, a radius that overflowed.
#[test]
fn nothing_vanishes_unnoticed() {
    let q = |n: usize, a: &[f64], c: &[f64], b: &[f64], me: usize| Qp { n, g: identity(n), a: a.to_vec(), c: c.to_vec(), b: b.to_vec(), me };
    let p = |k: i32| 2f64.powi(k);
    for t in [
        q(2, &[1e100, 1e-290], &[], &[], 0),
        q(2, &[1e100, 0.], &[0., 1.], &[1e-290], 0),
        q(2, &[0., 0.], &[0., 1., 1., 0.], &[1e-290, -1e100], 0),
        q(2, &[1e100, 0.], &[0., 1.], &[1e-290], 1),
        q(2, &[1e100, 0.], &[0., 1.], &[1.1e-215], 0),
        q(2, &[1e100, 0.], &[0., 1., 0., -1.], &[1e-290, 0.], 0),
        q(2, &[0., 0.], &[p(-332), 0., -1., p(-800)], &[p(-332), 0.], 0),
        q(2, &[0., 0.], &[p(-332), 0., -p(332), p(-420)], &[p(-332), 0.], 0),
        // here the data are inside, but x comes out as noise whose product with the second row vanishes
        q(1, &[4.591774807899561e-41], &[-3.392346364374498e74, -3.982729777831131e-59, -5.934729841099874e-67], &[-7.346839692639297e-40, 0., -5.521397077432451e70], 0),
    ] {
        assert_eq!(run(&t).unwrap_err(), Error::Range, "{t:?}");
    }
    // x_1 >= 1, x_2 >= 2^664 x_1, x_3 >= 2^664 x_2: feasible, at 2^1328; the last entry of C w is 2^-1328
    let t = q(3, &[0.; 3], &[p(-332), 0., 0., -p(332), p(-332), 0., 0., -p(332), p(-332)], &[p(-332), 0., 0.], 0);
    if let Ok(s) = run(&t) {
        verify(&t, &s, TIGHT);
        assert_ne!(s.status, Status::Optimal);
    }
    // x_1 >= 1, x_2 <= 0, x_2 >= 2^664 x_1: infeasible, but w = (1, 2^-996, 2^-664) is too near the end of the range to be believed
    let t = q(2, &[0., 1.], &[p(-332), 0., 0., -1., -p(332), p(-332)], &[p(-332), 0., 0.], 0);
    assert_eq!(run(&t).unwrap().status, Status::Inaccurate);
    // the data are inside, and x or u are so small that a product in the final check would vanish: they count as 0. x = (1e-90, 1e-280, 1) breaks the last row,
    // and x = (1e-90, 0, 1) the second
    let c = [1., 0., 0., 1e-100, -1e90, 0., 0., -1e-100, 0.];
    let s = run(&q(3, &[0., 0., 1.], &c, &[1e-90, 0., 0.], 2)).unwrap();
    assert_eq!((s.status, s.x, s.violation), (Status::Inaccurate, vec![1e-90, 0., 1.], 1.0));
    // x = (1e-130, 1e-200, 1) and a factor with 1e-50 in it, whose square an entry of x may meet
    let t = q(3, &[0., 0., 1e-50], &[1e40, 0., 0., 1., -1e70, 0.], &[1e-90, 0.], 2);
    let l = [1., 0., 0., 0., 1., 0., 0., 0., 1e-50];
    let s = solve(3, Hessian::Factor(&l), &problem(&t), &Options::default()).unwrap();
    assert_eq!((s.status, s.x[1], s.violation), (Status::Inaccurate, 0.0, 1.0));
    // u = 1e-284 becomes 0, and that is seen
    let mut t = q(3, &[0., 0., 1.], &[1e100, 1e-100, 0.], &[1e6], 1);
    t.g[0] = 1e-90;
    let s = run(&t).unwrap();
    assert_eq!((s.status, s.u[0]), (Status::Inaccurate, 0.0));
    // x = (1e-200, 1e-310): enough digits in the units of the method, not in those of the caller
    let mut t = q(2, &[1e-100, 0.], &[1e-10, -1e100], &[0.], 1);
    t.g[0] = 1e100;
    assert_eq!(run(&t).unwrap_err(), Error::Range);
    // entries too small for a product with the data, but no less than 1e-20 of the largest: they don't count as 0. The bound x_1 >= -1e-41 sets the units.
    // x = (1e-178, 1e-198) with 1e-100 in C, the same with it in G, and u = 1e-198
    let wide = |off: f64| vec![1e80, off, off, 1e80];
    let c = [1e90, 0., -1e-20, 1., 1., 0., 0., 1e-100];
    let in_c = Qp { g: wide(0.), ..q(2, &[0.; 2], &c, &[1e-88, 0., -1e-41, 0.], 2) };
    let in_g = Qp { g: wide(1e-100), ..q(2, &[0.; 2], &c[..6], &[1e-88, 0., -1e-41], 2) };
    let in_u = Qp { g: vec![1e80], ..q(1, &[0.], &[1e100, 1., 1e-100], &[1e-78, -1e-41, 0.], 0) };
    for t in [&in_c, &in_g, &in_u] {
        assert_eq!(run(t).unwrap_err(), Error::Range, "{t:?}");
    }
    // without the entry of 1e-100 each is an ordinary problem
    let near = |q: &Qp, x: &[f64]| {
        let s = checked(q, TIGHT);
        assert!(s.status == Status::Optimal && s.x.iter().zip(x).all(|(s, x)| (s / x - 1.0).abs() < 1e-15), "{s:?}");
    };
    near(&Qp { g: wide(0.), ..in_g }, &[1e-178, 1e-198]);
    near(&Qp { c: vec![1e100, 1.], b: vec![1e-78, -1e-41], ..in_u }, &[1e-178]);
    // infeasible, with a radius above the range of f64, though C w isn't 0
    let c = [1.3670317029893825e98, -2.384185791015625e-7, -7.275957614183426e-12, 6.518515124270356e91, -5.082197683525802e-21, 0.];
    let t = q(2, &[0.; 2], &c, &[0., -1.6069380442589903e70, 3.911109074562213e92], 2);
    let s = checked(&t, TIGHT);
    assert_eq!((s.status, s.certificate.unwrap().radius), (Status::Infeasible, f64::MAX));
    // x = (1, 1e200) violates the last row by 1e300, near the end of the range
    let c = [1., 0., -1e100, 1e-100, 0., -1e100];
    let t = Qp { g: vec![1., 0., 0., 1e-100], ..q(2, &[0.; 2], &c, &[1., 0., 0.], 2) };
    if let Ok(s) = run(&t) {
        verify(&t, &s, TIGHT);
        assert_ne!(s.status, Status::Optimal);
    }
}

/// Factors L so badly conditioned that a step wasn't a number (found by a reviewer: the pack then removed a member of an empty working set):
/// refused. Then random data of all sizes, with L and with G = L L': an answer in finite numbers or an error.
#[test]
fn a_step_that_is_no_number() {
    let solved = |n: usize, h: Hessian, a: &[f64], c: &[f64], b: &[f64], me: usize| solve(n, h, &Problem { a, c: Columns::Dense(c), b, me }, &Options::default());
    let s = solved(2, Hessian::Factor(&[1.0, 1e49, 0.0, 1e-49]), &[1.0, 1.0], &[0.0, 1.0], &[0.0], 1);
    assert_eq!(s.unwrap_err(), Error::NotPositiveDefinite { pivot: 1 });
    let l = [
        4863.5483425152, 7474605892506.162, 1.3538463321410648e-14, -0.2837310980140856, 0.0, 2.733272690198448e-14, -747979054336.1016, 0.0,
        0.0, 0.0, 4.3985080562093947e-10, 296131486764.29083, 0.0, 0.0, 0.0, 1.3286816078956014e-5,
    ];
    let a = [-928571.12563683, 0.0, -18654600.245352112, 2779.709214135336];
    let c = [
        -1217887246131.4182, 226169990.89884344, -51484968932.52472, -1084192829740.2671, 2193924879292.0305, -14.67428253544665, 0.0,
        -8.879739127851448e-5, 0.0, 0.0, 305650980.915641, 0.0,
    ];
    assert_eq!(solved(4, Hessian::Factor(&l), &a, &c, &[0.0; 3], 1).unwrap_err(), Error::NotPositiveDefinite { pivot: 1 });
    let mut rng = Rng(5);
    let mut seen = [[0usize; 2]; 2];
    for _ in 0..20000 {
        let (n, m, wide) = (1 + rng.below(4), rng.below(5), 48.0 * rng.unit());
        let val = |rng: &mut Rng| if rng.below(4) == 0 { 0.0 } else { 10f64.powf(wide * (2.0 * rng.unit() - 1.0)) * (1.0 - 2.0 * rng.below(2) as f64) };
        let mut l = vec![0.0; n * n];
        for j in 0..n {
            (j..n).for_each(|i| l[j * n + i] = val(&mut rng));
            l[j * n + j] = 10f64.powf(wide * (2.0 * rng.unit() - 1.0));
        }
        let mut g = vec![0.0; n * n];
        for (k, v) in g.iter_mut().enumerate() {
            *v = (0..n).map(|t| l[t * n + k / n] * l[t * n + k % n]).sum();
        }
        let [a, c, b] = [n, n * m, m].map(|k| (0..k).map(|_| val(&mut rng)).collect::<Vec<f64>>());
        let me = rng.below(m + 1);
        for (kind, h) in [Hessian::Factor(&l), Hessian::Matrix(&g)].into_iter().enumerate() {
            let s = solved(n, h, &a, &c, &b, me);
            seen[kind][s.is_ok() as usize] += 1;
            if let Ok(s) = s {
                assert!(s.x.iter().chain(&s.u).chain([&s.objective, &s.gap, &s.violation, &s.stationarity]).all(|v| v.is_finite()), "{s:?}");
                assert!(s.u[me..].iter().all(|u| *u >= 0.0), "{s:?}");
            }
        }
    }
    println!("errors, answers, with L and with G: {seen:?}");
    assert!(seen.iter().flatten().all(|k| *k > 2000), "{seen:?}");
}

/// The method gives up after 20 constraints it couldn't settle, and the last of them had left a negative multiplier of an inequality.
/// `objective - gap` is a bound only without such.
#[test]
fn no_negative_multiplier_when_the_method_gives_up() {
    let g = [26009.89793058702, -1.1289309095771822e+19, -1.1289309095771822e+19, 4.9000012352924353e+33];
    let c = [-1e+16, -2e+17, -2.0, 0.0, 900000.0, -5.0000000000000005e-17];
    let p = Problem { a: &[-7e-17, 0.0], c: Columns::Dense(&c), b: &[0.07, 9e-19, 6e-11], me: 0 };
    let s = solve(2, Hessian::Matrix(&g), &p, &Options::default()).unwrap();
    assert_eq!(s.status, Status::Inaccurate);
    assert!(s.u.iter().all(|u| *u >= 0.0), "{s:?}");
    // the same for the constraint that was entering when `max_changes` was reached
    let l = [
        8007.0039520081145, -0.00030000000000000003, 0.0, 0.0, 0.0, 2.3079916318481074e-06, -5.0, 60.0, 0.0, 0.0, 1.5941102910703443e-06, -0.0008, 0.0, 0.0, 0.0, 9.61703325491081,
    ];
    let c = [
        8.0, -0.008, 2000000.0, -0.002, -0.09, 0.0, 0.0, -4000000.0, 0.04, -0.0009000000000000001, 400.0, 20.0, 0.0, 9.0, 30000.0, 0.0, 0.0, -700000.0, 3000000.0, -7.0, 0.0, 0.0, 50000.0, -7e-06,
    ];
    let p = Problem { a: &[2e-06, -2.0, -100000.0, -1000.0], c: Columns::Dense(&c), b: &[0.009000000000000001, 0.01, 0.0, 0.0, -4.9999999999999996e-06, 0.008], me: 1 };
    let s = solve(4, Hessian::Factor(&l), &p, &Options::default()).unwrap();
    assert_eq!(s.status, Status::Limit);
    assert!(s.u[1..].iter().all(|u| *u >= 0.0), "{s:?}");
}

/// A reviewer's family: every inequality is a combination of two equations that nearly agree, and is put aside as rounding, one after the
/// other. That costs a pass over C each, so m^2, but no more (about 70 times as long for 8 times the constraints; 330 when it was m^3).
#[test]
fn many_constraints_put_aside() {
    let time = |m: usize| {
        let mut rng = Rng(7);
        let (mut c, mut b) = (vec![1.0, 1.0, 0.0, 1.0, 1.0 + 1e-6, 0.0], vec![1.0, 1.0 + 0.5e-6]);
        for _ in 0..m {
            let (sin, cos) = (std::f64::consts::TAU * rng.unit()).sin_cos();
            c.extend([cos, sin, 0.0]);
            b.push((cos + sin) / 2.0 + 1e-10 * rng.unit());
        }
        let g = [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0];
        let p = Problem { a: &[0.0, 0.0, 1.0], c: Columns::Dense(&c), b: &b, me: 2 };
        let start = std::time::Instant::now();
        let s = solve(3, Hessian::Matrix(&g), &p, &Options::default()).unwrap();
        assert_eq!((s.status, s.added, s.dropped), (Status::Inaccurate, 2, 0));
        start.elapsed().as_secs_f64()
    };
    let small = (0..10).map(|_| time(1000)).fold(f64::INFINITY, f64::min);
    let large = (0..2).map(|_| time(8000)).fold(f64::INFINITY, f64::min);
    println!("{small:.4} s, {large:.3} s, ratio {:.0}", large / small);
    assert!(large < 160.0 * small, "{small} {large}");
}

/// Entries of any size and kind: no panic, no endless loop, and every claimed status passes check/.
fn garbage(seed: u64) {
    let mut rng = Rng(seed);
    let mut seen = [0usize; 6];
    for round in 0..15000 {
        let (n, m) = (1 + rng.below(5), rng.below(9));
        let val = |rng: &mut Rng| match (round % 3, rng.below(12)) {
            (0, _) => f64::from_bits(rng.next()),
            (_, 0) => 0.0,
            (1, _) => rng.int(4) * 10f64.powf(rng.int(40)),
            _ => rng.int(2) * (1.0 + 1e-15 * rng.int(3)),
        };
        let b: Vec<f64> = (0..n * n).map(|_| val(&mut rng)).collect();
        let mut g = gram(&b, n, n, if round % 2 == 0 { 0.0 } else { 1e-9 });
        if round % 7 == 0 {
            g = b;
        }
        let c = (0..n * m).map(|_| val(&mut rng)).collect();
        let q = Qp { n, g, a: (0..n).map(|_| val(&mut rng)).collect(), c, b: (0..m).map(|_| val(&mut rng)).collect(), me: rng.below(m + 1) };
        match run(&q) {
            Err(_) => seen[5] += 1,
            Ok(s) => {
                seen[s.status as usize] += 1;
                verify(&q, &s, TIGHT);
            }
        }
    }
    println!("optimal, tolerable, infeasible, inaccurate, limit, error: {seen:?}");
    assert!(seen[0] > 1500 && seen[2] > 1500 && seen[1] + seen[3] + seen[4] < 600);
}
#[test]
fn garbage_a() {
    garbage(100);
}
#[test]
fn garbage_b() {
    garbage(200);
}
