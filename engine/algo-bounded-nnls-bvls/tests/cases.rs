mod common;
use common::*;
use nnls_bvls::*;
use std::cell::Cell;

fn optimal(s: &Solution) -> bool {
    matches!(s.status, Status::Optimal | Status::OptimalBackward)
}

#[test]
fn identity_clips() {
    let n = 5;
    let mut a = vec![0.0; 25];
    (0..n).for_each(|i| a[i * 6] = 1.0);
    let p = P { m: n, n, a, b: vec![-1.0, 0.5, 3.0, 0.0, 7.0], l: vec![0.0, 0.0, 0.0, 0.0, -INF], u: vec![1.0, 1.0, 1.0, 1.0, INF] };
    let s = p.solve();
    assert_eq!(s.x, [0.0, 0.5, 1.0, 0.0, 7.0]);
    assert_eq!(s.status, Status::Optimal);
    assert_eq!(s.state, [State::AtLower, State::Free, State::AtUpper, State::AtLower, State::Free]);
    assert_eq!(s.gradient, [1.0, 0.0, -2.0, 0.0, 0.0]);
    assert!(s.unique_shown);
    assert_eq!(s.bound_scope, Scope::Global);
    assert!((s.lower_bound - 2.5).abs() < 1e-14 && s.gap < 1e-14);
}

#[test]
fn orthogonal_clips() {
    // Hadamard 4 x 4: A'A = 4 I, so x = clip(A'b / 4)
    let a: Vec<f64> = (0..16u32).map(|k| if ((k / 4) & (k % 4)).count_ones() % 2 == 0 { 1.0 } else { -1.0 }).collect();
    let b = [3.0, -1.0, 4.0, 1.0];
    let z: Vec<f64> = (0..4).map(|j| (0..4).map(|i| a[i + 4 * j] * b[i]).sum::<f64>() / 4.0).collect();
    let s = P::nn(4, 4, a, b.to_vec()).solve();
    for j in 0..4 {
        assert!((s.x[j] - z[j].max(0.0)).abs() < 1e-15);
    }
}

#[test]
fn consistent_and_polar() {
    let mut r = Rng(1);
    for _ in 0..50 {
        let (m, n) = (12, 7);
        let a: Vec<f64> = (0..m * n).map(|_| r.normal()).collect();
        let x: Vec<f64> = (0..n).map(|_| if r.below(2) == 0 { 0.0 } else { r.unit() }).collect();
        let b: Vec<f64> = (0..m).map(|i| (0..n).map(|j| a[i + j * m] * x[j]).sum()).collect();
        let s = P::nn(m, n, a.clone(), b.clone()).solve();
        assert!(optimal(&s) && s.residual_norm < 1e-14 && s.x.iter().zip(&x).all(|(a, b)| (a - b).abs() < 1e-13));
        // |a|, -|b|: b in the polar cone, x = 0 without an iteration
        let q = P::nn(m, n, a.iter().map(|v| v.abs()).collect(), b.iter().map(|v| -v.abs()).collect());
        let s = q.solve();
        assert!(s.x.iter().all(|&v| v == 0.0) && s.iterations == 0 && s.status == Status::Optimal);
    }
}

#[test]
fn hilbert() {
    for n in 2..=20 {
        let a: Vec<f64> = (0..n * n).map(|k| 1.0 / (k / n + k % n + 1) as f64).collect();
        for sign in [1.0, -1.0] {
            let b: Vec<f64> = (0..n).map(|i| if i % 2 == 0 { 1.0 } else { sign }).collect();
            let mut p = P::nn(n, n, a.clone(), b);
            let s = p.solve();
            assert!(optimal(&s), "{n} {:?} {}", s.status, s.kkt_ratio);
            assert!(optimal(&p.solve_gram()));
            p.l = vec![-INF; n];
            let s = p.solve();
            assert!(optimal(&s), "free {n} {s:?}");
            p.l = vec![-1.0; n];
            p.u = vec![1.0; n];
            assert!(optimal(&p.solve()));
            p.solve_gram();
        }
    }
}

#[test]
fn degenerate_input() {
    // duplicated and zero columns
    let a = vec![1.0, 2.0, 1.0, 2.0, 0.0, 0.0, 2.0, 4.0];
    let s = P::nn(2, 4, a, vec![1.0, 3.0]).solve();
    assert!(optimal(&s) && !s.unique_shown);
    assert!((s.residual_norm - (1.0f64 / 5.0).sqrt()).abs() < 1e-15);
    // equal bounds everywhere: a forced point is optimal whatever the gradient
    let p = P { m: 2, n: 2, a: vec![1.0, 2.0, 3.0, 4.0], b: vec![9.0, -9.0], l: vec![2.0, -1.5], u: vec![2.0, -1.5] };
    let s = p.solve();
    assert_eq!((s.x.as_slice(), s.status, s.iterations), (&[2.0, -1.5][..], Status::Optimal, 0));
    assert_eq!(s.state, [State::Fixed; 2]);
    assert!(s.unique_shown);
    // b = 0, zero not in the box: the first tolerance is 0
    let mut r = Rng(9);
    for _ in 0..200 {
        let (m, n) = (1 + r.below(8), 1 + r.below(8));
        let p = P { m, n, a: (0..m * n).map(|_| r.normal()).collect(), b: vec![0.0; m], l: vec![1.0; n], u: vec![3.0; n] };
        assert!(optimal(&p.solve()));
    }
    // x_3 = 0 exactly, computed as something tiny: its row has nothing else to measure the residual by
    for f in [1.0, 3.0, 7.0, 11.0, 13.0] {
        let a = vec![1.0, 2.0, 0.0, 1.0, -2.0, 0.0, 3.0, 2.0, 1.0];
        let p = P { m: 3, n: 3, a, b: vec![-4.0 / f, -3.0 / f, 0.0], l: vec![-INF; 3], u: vec![INF; 3] };
        assert!(optimal(&p.solve()));
    }
    // zero matrix, empty sizes
    assert_eq!(P::nn(3, 2, vec![0.0; 6], vec![1.0; 3]).solve().x, [0.0, 0.0]);
    let s = P::nn(3, 0, vec![], vec![1.0, 2.0, 2.0]).solve();
    assert_eq!((s.residual_norm, s.residual.as_slice()), (3.0, &[1.0, 2.0, 2.0][..]));
    assert_eq!(P { m: 0, n: 2, a: vec![], b: vec![], l: vec![-1.0, 2.0], u: vec![INF, 3.0] }.solve().x, [0.0, 2.0]);
    assert!(P::nn(0, 0, vec![], vec![]).solve().x.is_empty());
}

/// Random rank, duplicated, near-duplicated and zero columns, equal bounds, columns and b scaled by up to 1e+-120, bounds up to 1e20.
#[test]
fn nasty_random() {
    let mut r = Rng(77);
    let (mut worst, mut stalled, mut backward, mut limit) = (0.0f64, 0, 0, 0);
    let runs = 6000;
    for t in 0..runs {
        let (m, n) = (1 + r.below(12), 1 + r.below(14));
        let rank = 1 + r.below(m.min(n));
        let f: Vec<f64> = (0..m * rank).map(|_| r.normal()).collect();
        let g: Vec<f64> = (0..n * rank).map(|_| r.normal()).collect();
        let mut a: Vec<f64> = (0..m * n).map(|k| (0..rank).map(|c| f[k % m + c * m] * g[k / m + c * n]).sum()).collect();
        let wild = if t % 3 == 0 { 120.0 } else { 4.0 };
        let mut scale = vec![1.0; n];
        for j in 0..n {
            match r.below(8) {
                0 => a[j * m..(j + 1) * m].fill(0.0),
                1 => {
                    let k = r.below(n);
                    let e = [0.0, 1e-15, 1e-12, 1e-8][r.below(4)];
                    for i in 0..m {
                        a[i + j * m] = a[i + k * m] * (1.0 + e * r.normal());
                    }
                }
                _ => (),
            }
        }
        for j in 0..n {
            if r.below(3) == 0 {
                scale[j] = 10f64.powf(wild * (2.0 * r.unit() - 1.0));
                a[j * m..(j + 1) * m].iter_mut().for_each(|v| *v *= scale[j]);
            }
        }
        let bs = if r.below(4) == 0 { 10f64.powf(wild * (2.0 * r.unit() - 1.0)) } else { 1.0 };
        let b: Vec<f64> = (0..m).map(|_| bs * r.normal()).collect();
        let (mut l, mut u) = (vec![0.0; n], vec![INF; n]);
        for j in 0..n {
            let s = bs / scale[j];
            let (p, q) = (s * r.normal(), s * r.normal());
            (l[j], u[j]) = match r.below(9) {
                0 => (p.min(q), p.max(q)),
                1 => (-INF, p),
                2 => (-INF, INF),
                3 => (p, p),
                4 => (-1e20 * s, 1e20 * s),
                5 => (p, INF),
                6 => (0.0, s),
                _ => (0.0, INF),
            };
        }
        let p = P { m, n, a, b, l, u };
        let s = p.solve();
        match s.status {
            Status::Stalled => {
                stalled += 1;
                println!("stalled {t} {m}x{n} rank {rank}: {:.3e} {:.3e} dual {:.3e} |r| {:.2e} it {} diag {:.1e}", s.kkt_ratio, s.kkt_ratio_backward, s.dual_ratio, s.residual_norm, s.iterations, s.diagonal_ratio)
            }
            Status::Limit => {
                limit += 1;
                println!("limit {t} {m}x{n} rank {rank}: {:.3e} {:.3e}", s.kkt_ratio, s.kkt_ratio_backward)
            }
            Status::OptimalBackward => backward += 1,
            _ => (),
        }
        worst = worst.max(s.kkt_ratio_backward);
        p.solve_gram();
    }
    println!("nasty: {runs} runs, {backward} backward, {stalled} stalled, {limit} limit, worst backward ratio {worst:.2e}");
    assert!(stalled + limit == 0);
}

/// Against the exact optimum by enumeration of all active sets in rational arithmetic.
#[test]
fn exact_optimum() {
    let mut r = Rng(5);
    let mut solved = 0;
    for t in 0..1200 {
        let n = 1 + r.below(if t % 12 == 0 { 8 } else { 5 });
        let m = 1 + r.below(8);
        let mut a: Vec<i64> = (0..m * n).map(|_| r.below(7) as i64 - 3).collect();
        if n > 1 && r.below(3) == 0 {
            let (j, k) = (r.below(n), r.below(n));
            (0..m).for_each(|i| a[i + j * m] = a[i + k * m]);
        }
        let b: Vec<i64> = (0..m).map(|_| r.below(19) as i64 - 9).collect();
        let (mut l, mut u) = (vec![Some(0); n], vec![None; n]);
        if t % 2 == 0 {
            for j in 0..n {
                let (p, q) = (r.below(7) as i64 - 3, r.below(5) as i64);
                (l[j], u[j]) = match r.below(5) {
                    0 => (None, Some(p)),
                    1 => (Some(p), Some(p)),
                    2 => (Some(p), None),
                    _ => (Some(p), Some(p + q)),
                };
            }
        }
        let (num, den) = nnls_check::enumerate(m, n, &a, &b, &l, &u).expect("a KKT point");
        let f = |v: &[i64]| v.iter().map(|&x| x as f64).collect::<Vec<f64>>();
        let g = |v: &[Option<i64>], e: f64| v.iter().map(|x| x.map_or(e, |x| x as f64)).collect::<Vec<f64>>();
        let p = P { m, n, a: f(&a), b: f(&b), l: g(&l, -INF), u: g(&u, INF) };
        let exact: Vec<f64> = num.iter().map(|&x| x as f64 / den as f64).collect();
        let value = nnls_check::examine(&p.data(), &exact.iter().zip(p.l.iter().zip(&p.u)).map(|(x, (l, u))| x.max(*l).min(*u)).collect::<Vec<_>>()).ok().unwrap();
        for s in [p.solve(), p.solve_gram()] {
            assert!(optimal(&s), "{t}: {:?} {} {} {} {p:?}", s.status, s.kkt_ratio, s.kkt_ratio_backward, s.dual_ratio);
            for (x, y) in s.residual.iter().zip(&value.residual) {
                assert!((x - y).abs() < 1e-11, "{t}: fitted values differ: {x} {y}");
            }
            assert!(s.lower_bound <= value.half * (1.0 + 1e-14) + 1e-28);
            if s.unique_shown {
                assert!((0..n).all(|j| (s.x[j] - exact[j]).abs() <= s.uncertainty[j] && s.uncertainty[j] < 1e-9 * (1.0 + exact[j].abs())), "{t}: {exact:?} {s:?}");
            }
        }
        solved += 1;
    }
    assert_eq!(solved, 1200);
}

#[test]
fn sparse_is_dense() {
    let mut r = Rng(31);
    for _ in 0..300 {
        let (m, n) = (1 + r.below(20), 1 + r.below(20));
        let mut a = vec![0.0; m * n];
        let (mut ptr, mut row, mut val) = (vec![0], vec![], vec![]);
        for j in 0..n {
            for i in (0..m).rev() {
                if r.below(4) == 0 {
                    a[i + j * m] = r.normal();
                    row.push(i);
                    val.push(a[i + j * m]);
                }
            }
            ptr.push(row.len());
        }
        let p = P::nn(m, n, a, (0..m).map(|_| r.normal()).collect());
        let c = Matrix::Csc { rows: m, cols: n, colptr: &ptr, rowind: &row, values: &val };
        let s = nnls(&c, &p.b, &Options::default()).unwrap();
        p.verify(&s);
        assert!(optimal(&s));
        assert!((s.residual_norm - p.solve().residual_norm).abs() < 1e-13);
    }
}

#[test]
fn errors() {
    let o = Options::default();
    let d = |v: &'static [f64]| Matrix::Dense { rows: 2, cols: 1, values: v };
    let e = |a: &Matrix, b: &[f64], l: &[f64], u: &[f64]| bvls(a, b, l, u, &o).err();
    let ok = d(&[1.0, 2.0]);
    assert_eq!(e(&d(&[1.0]), &[1.0; 2], &[0.0], &[1.0]), Some(Error::Dimension));
    assert_eq!(e(&ok, &[1.0], &[0.0], &[1.0]), Some(Error::Dimension));
    assert_eq!(e(&ok, &[1.0; 2], &[], &[1.0]), Some(Error::Dimension));
    assert_eq!(e(&d(&[1.0, f64::NAN]), &[1.0; 2], &[0.0], &[1.0]), Some(Error::NotFinite));
    assert_eq!(e(&ok, &[1.0, INF], &[0.0], &[1.0]), Some(Error::NotFinite));
    assert_eq!(e(&ok, &[1.0; 2], &[f64::NAN], &[1.0]), Some(Error::NotFinite));
    for (l, u) in [(1.0, 0.0), (INF, INF), (-INF, -INF)] {
        assert_eq!(e(&ok, &[1.0; 2], &[l], &[u]), Some(Error::Bounds(0)));
    }
    assert_eq!(e(&d(&[1e200, 0.0]), &[1.0; 2], &[0.0], &[1.0]), Some(Error::Range));
    assert_eq!(e(&ok, &[1.0; 2], &[1e200], &[INF]), Some(Error::Range));
    let huge = Matrix::Dense { rows: usize::MAX, cols: 2, values: &[] };
    assert_eq!(e(&huge, &[], &[], &[]), Some(Error::TooLarge));
    let sp = |ptr: &[usize], row: &[usize]| {
        let v = vec![1.0; row.len()];
        nnls(&Matrix::Csc { rows: 2, cols: 1, colptr: ptr, rowind: row, values: &v }, &[1.0; 2], &o).err()
    };
    assert_eq!(sp(&[0, 2], &[1, 0]), None);
    assert_eq!(sp(&[0, 2], &[1, 1]), Some(Error::Sparse));
    assert_eq!(sp(&[0, 1], &[2]), Some(Error::Sparse));
    assert_eq!(sp(&[1, 1], &[0]), Some(Error::Sparse));
    assert_eq!(sp(&[0, 9], &[0]), Some(Error::Sparse));
    assert_eq!(sp(&[0], &[]), Some(Error::Dimension));
    // solution 1e400
    assert_eq!(e(&d(&[1e-300, 0.0]), &[1e100, 0.0], &[0.0], &[INF]), Some(Error::Range));
}

#[test]
fn limit_and_cancel() {
    let mut r = Rng(3);
    let (m, n) = (40, 30);
    let p = P::nn(m, n, (0..m * n).map(|_| r.unit()).collect(), (0..m).map(|_| 1.0 + r.unit()).collect());
    let full = p.solve();
    assert!(full.iterations > 3);
    for k in 0..full.iterations {
        let s = bvls(&p.matrix(), &p.b, &p.l, &p.u, &Options { max_changes: Some(k), ..Default::default() }).unwrap();
        p.verify(&s);
        assert_eq!((s.status, s.iterations), (Status::Limit, k));
        assert!(s.residual_norm >= full.residual_norm);
    }
    for stop in 0..5 {
        let count = Cell::new(0);
        let f = || {
            count.set(count.get() + 1);
            count.get() > stop
        };
        assert_eq!(bvls(&p.matrix(), &p.b, &p.l, &p.u, &Options { cancel: Some(&f), ..Default::default() }).err(), Some(Error::Cancelled));
    }
}

/// Consistent data, more columns than needed: rounding must not bring in further variables.
#[test]
fn rounding_frees_nothing() {
    let mut r = Rng(12);
    let (mut freed, mut dropped, mut wanted) = (0, 0, 0);
    for _ in 0..400 {
        let (m, n) = (10, 30);
        let a: Vec<f64> = (0..m * n).map(|_| r.unit()).collect();
        let x: Vec<f64> = (0..n).map(|j| if j % 10 == 0 { 1.0 + r.unit() } else { 0.0 }).collect();
        let b = (0..m).map(|i| (0..n).map(|j| a[i + j * m] * x[j]).sum()).collect();
        let s = P::nn(m, n, a, b).solve();
        assert!(optimal(&s));
        (freed, dropped, wanted) = (freed + s.iterations, dropped + s.dropped, wanted + s.state.iter().filter(|v| **v == State::Free).count());
    }
    println!("consistent: freed {freed} dropped {dropped} free at the end {wanted}");
    assert!(wanted < 2500);
}

/// Columns in a space of dimension 2 but for rounding: the last digits promise a tiny gain for a huge x, which isn't taken.
#[test]
fn rounding_moves_nothing_far() {
    let mut r = Rng(22);
    let mut top = 0.0f64;
    for _ in 0..500 {
        let (m, n) = (8, 6);
        let f: Vec<f64> = (0..2 * (m + n)).map(|_| r.normal()).collect();
        let a = (0..m * n).map(|k| f[k % m] * f[2 * m + k / m] + f[m + k % m] * f[2 * m + n + k / m]).collect();
        let b = (0..m).map(|_| r.normal()).collect();
        let s = P { m, n, a, b, l: vec![-1e12; n], u: vec![INF; n] }.solve();
        assert!(optimal(&s));
        top = s.x.iter().fold(top, |t, v| t.max(v.abs()));
    }
    assert!(top < 1e3, "{top}");
}

/// Any bit patterns: a value or an error, never a panic, and whatever is returned is feasible.
#[test]
fn garbage() {
    let mut r = Rng(1234);
    let (mut good, mut bad) = (0, 0);
    for t in 0..60000 {
        let (m, n) = (r.below(5), r.below(5));
        let pick = [0.0, -0.0, 1.0, -1.0, 1e-300, 5e-324, 1e140, -1e140, 1e300, f64::MAX, INF, -INF, f64::NAN, 1e-160, 3.0];
        let mut any = |k: usize| -> Vec<f64> {
            (0..k).map(|_| match r.below(3) { 0 => f64::from_bits(r.next()), 1 => pick[r.below(if t % 2 == 0 { 10 } else { 15 })], _ => r.normal() }).collect()
        };
        let (a, b, mut l, mut u) = (any(m * n), any(m), any(n), any(n));
        if t % 4 != 0 {
            for (l, u) in l.iter_mut().zip(&mut u) {
                if *l > *u {
                    std::mem::swap(l, u);
                }
            }
        }
        let a = if t % 3 == 0 { a } else { a.iter().map(|v| if v.abs() < 1e140 { *v } else { 1.0 }).collect() };
        let b = if t % 3 == 0 { b } else { b.iter().map(|v| if v.abs() < 1e140 { *v } else { 1.0 }).collect() };
        let q = P { m, n, a: a.clone(), b: b.clone(), l: l.clone(), u: u.clone() };
        let p = Prepared::new(&Matrix::Dense { rows: m, cols: n, values: &a });
        let Ok(p) = p else { bad += 1; continue };
        for s in [p.solve(&b, &l, &u, &Options::default()), p.gram(None).unwrap().solve(&b, &l, &u, &Options::default())] {
            match s {
                Ok(s) => {
                    if let Err(e) = q.claims(&s) {
                        panic!("{t} {e} {q:?} {s:?}");
                    }
                    assert!(s.x.iter().zip(l.iter().zip(&u)).all(|(x, (l, u))| l <= x && x <= u && x.is_finite()));
                    assert!(!s.kkt_ratio.is_nan() && !s.kkt_ratio_backward.is_nan() && !s.gap.is_nan() && !s.lower_bound.is_nan(), "{a:?} {b:?} {l:?} {u:?} {s:?}");
                    good += 1;
                }
                Err(_) => bad += 1,
            }
        }
    }
    println!("garbage: {good} solved, {bad} errors");
    assert!(good > 5000 && bad > 5000);
}

/// Larger ill-conditioned problems: Gaussian kernels, monomials, low rank plus tiny noise.
#[test]
fn ill_conditioned() {
    let mut r = Rng(404);
    let (mut count, mut backward, mut gram_bad) = (0, 0, 0);
    for t in 0..240 {
        let (m, n) = (5 + r.below(70), 5 + r.below(70));
        let at = |i: usize, k: usize| i as f64 / (k - 1) as f64;
        let mut a = vec![0.0; m * n];
        let f: Vec<f64> = (0..4 * (m + n)).map(|_| r.normal()).collect();
        for k in 0..m * n {
            let (i, j) = (k % m, k / m);
            a[k] = match t % 4 {
                0 => (-(at(i, m) - at(j, n)).powi(2) * 30.0).exp(),
                1 => at(i, m).powi(j as i32),
                2 => (0..4).map(|c| f[4 * i + c] * f[4 * (m + j) + c]).sum::<f64>() + 1e-11 * r.normal(),
                _ => (-at(i, m) * 10.0 * j as f64).exp(),
            };
        }
        let b: Vec<f64> = (0..m).map(|i| (3.0 * at(i, m)).sin() + if t % 3 == 0 { 0.0 } else { 0.01 * r.normal() }).collect();
        let (l, u) = match (t / 4) % 3 {
            0 => (vec![0.0; n], vec![INF; n]),
            1 => (vec![-1.0; n], vec![1.0; n]),
            _ => (vec![-INF; n], vec![0.5; n]),
        };
        let p = P { m, n, a, b, l, u };
        let s = p.solve();
        assert!(optimal(&s), "{t} {m}x{n}: {:?} {:.2e} {:.2e} {} dual {:.2e} |r| {:.2e} diag {:.1e}", s.status, s.kkt_ratio, s.kkt_ratio_backward, s.iterations, s.dual_ratio, s.residual_norm, s.diagonal_ratio);
        backward += (s.status == Status::OptimalBackward) as u32;
        gram_bad += !optimal(&p.solve_gram()) as u32;
        count += 1;
    }
    println!("ill-conditioned: {count} runs, {backward} backward; with the normal equations {gram_bad} not optimal (and said so)");
}

/// Rows of very different size (a heavy row stands for an equation). x = (1, 0) passes the test relative to ||b|| alone.
#[test]
fn heavy_rows() {
    for e in 0..=14 {
        let w = 10f64.powi(e);
        let p = P::nn(2, 2, vec![w, 0.0, w, 1.0], vec![w, 1.0]);
        let s = p.solve();
        assert_eq!((s.x.as_slice(), s.residual_norm, s.status, s.unique_shown), (&[0.0, 1.0][..], 0.0, Status::Optimal, e < 14), "1e{e}");
        // The normal equations lose the light row from about 1e8 on. They must say so.
        let s = p.solve_gram();
        assert!(!optimal(&s) && !s.unique_shown || s.x[0].abs() < 1e-7, "1e{e} {:?} {:?}", s.status, s.x);
    }
    // From 1e15 on the light row is below the rounding of the heavy one: not solved, and said so.
    for e in 15..=60 {
        let w = 10f64.powi(e);
        let p = P::nn(2, 2, vec![w, 0.0, w, 1.0], vec![w, 1.0]);
        for s in [p.solve(), p.solve_gram()] {
            assert!((!optimal(&s) && !s.unique_shown) || s.x == [0.0, 1.0], "1e{e} {s:?}");
        }
    }
    // Light rows with a residual, against the same problem with the equation x1 + x2 = 1 substituted.
    // min (x2 - 3/4)^2 + (x2 - 1/4)^2: x2 = 1/2, the residuals of the light rows are 1/4 and -1/4
    let w = 2f64.powi(30);
    let s = P::nn(3, 2, vec![w, 0.0, 0.0, w, 1.0, 1.0], vec![w, 0.75, 0.25]).solve();
    assert!(optimal(&s) && (s.x[1] - 0.5).abs() < 1e-9 && (s.residual_norm - 0.125f64.sqrt()).abs() < 1e-9, "{s:?}");
}

/// Row scales to 2^16 with integers, against the exact optimum; then to 1e+-10 with real numbers, where `solve` runs check/ on
/// each answer: the dual vector then proves that x is optimal in the light rows too.
#[test]
fn scaled_rows_exact() {
    let mut r = Rng(2024);
    for t in 0..600 {
        let (n, m) = (1 + r.below(2), 1 + r.below(5));
        let scale: Vec<i64> = (0..m).map(|_| 1 << (4 * r.below(5))).collect();
        let a: Vec<i64> = (0..m * n).map(|k| (r.below(7) as i64 - 3) * scale[k % m]).collect();
        let b: Vec<i64> = scale.iter().map(|s| (r.below(9) as i64 - 4) * s).collect();
        let f = |v: &[i64]| v.iter().map(|&x| x as f64).collect::<Vec<f64>>();
        let (num, den) = nnls_check::enumerate(m, n, &a, &b, &vec![Some(0); n], &vec![None; n]).expect("a KKT point");
        let exact: Vec<f64> = num.iter().map(|&x| x as f64 / den as f64).collect();
        let p = P::nn(m, n, f(&a), f(&b));
        let s = p.solve();
        assert!(optimal(&s), "{t} {:?}", s.status);
        let best = nnls_check::examine(&p.data(), &exact).ok().unwrap().half.sqrt();
        let size = p.b.iter().fold(1.0f64, |t, v| t.max(v.abs()));
        assert!(s.residual_norm / 2f64.sqrt() <= best * (1.0 + 1e-9) + 1e-14 * size, "{t}: {} {best}", s.residual_norm);
        if s.unique_shown {
            assert!((0..n).all(|j| (s.x[j] - exact[j]).abs() <= s.uncertainty[j] && s.uncertainty[j] < 1e-6 * (1.0 + exact[j].abs())), "{t}: {exact:?} {s:?}");
        }
    }
}

#[test]
fn scaled_rows_real() {
    let mut r = Rng(99);
    let mut stalled = 0;
    for t in 0..1500 {
        let (m, n) = (1 + r.below(30), 1 + r.below(30));
        let scale: Vec<f64> = (0..m).map(|_| 10f64.powf(if t % 2 == 0 { 6.0 } else { 10.0 } * (2.0 * r.unit() - 1.0))).collect();
        let a = (0..m * n).map(|k| r.normal() * scale[k % m]).collect();
        let b = scale.iter().map(|s| r.normal() * s).collect();
        let s = P { m, n, a, b, l: vec![if t % 3 == 0 { -0.3 } else { 0.0 }; n], u: vec![if t % 3 == 0 { 0.4 } else { INF }; n] }.solve();
        assert!(optimal(&s) || t % 2 == 1, "{t} {:?} {} {}", s.status, s.dual_ratio, s.kkt_ratio);
        stalled += !optimal(&s) as u32;
    }
    println!("rows scaled by 1e+-10: {stalled} of 750 stalled");
    assert!(stalled < 250); // a residual below about 1e-14 of the heavy terms can't be told from rounding (SPEC.md)
}

/// Columns scaled by 1e+-130 with boxes of ordinary size: some variables can cross their box without any visible effect.
#[test]
fn wide_columns() {
    let mut r = Rng(130);
    for t in 0..4000 {
        let (m, n) = (1 + r.below(8), 1 + r.below(8));
        let scale: Vec<f64> = (0..n).map(|_| 10f64.powi(r.below(261) as i32 - 130)).collect();
        let a: Vec<f64> = (0..m * n).map(|k| r.normal() * scale[k / m]).collect();
        let b: Vec<f64> = (0..m).map(|_| r.normal()).collect();
        let (mut l, mut u) = (vec![0.0; n], vec![INF; n]);
        for j in 0..n {
            let (p, q) = (r.normal(), r.normal());
            (l[j], u[j]) = [(p.min(q), p.max(q)), (0.0, 1e-3), (0.0, INF), (-1.0, 0.0)][r.below(4)];
        }
        let p = P { m, n, a, b, l, u };
        let s = bvls(&p.matrix(), &p.b, &p.l, &p.u, &Options::default()).unwrap();
        assert!(optimal(&s), "{t} {:?} {:e}", s.status, s.dual_ratio);
        assert_eq!(p.claims(&s), Ok(()), "{t}");
    }
}

/// b = 0: the first tolerance is 0, so `Optimal` needs an exact zero. (`solve` runs check/ on every answer.)
#[test]
fn zero_b_integers() {
    let mut backward = 0;
    for c in 0..7usize.pow(4) {
        let a: Vec<f64> = (0..4u32).map(|i| (c / 7usize.pow(i) % 7) as f64 - 3.0).collect();
        for f in [1.0, 2.0, 5.0] {
            let s = P { m: 2, n: 2, a: a.clone(), b: vec![0.0; 2], l: vec![0.0, f], u: vec![INF, f] }.solve();
            assert!(optimal(&s));
            backward += (s.status == Status::OptimalBackward) as u32;
        }
    }
    assert!(backward > 400);
    let s = P { m: 2, n: 2, a: vec![-3.0, 3.0, 3.0, 1.0], b: vec![0.0; 2], l: vec![-INF, -2.0], u: vec![INF, -2.0] }.solve();
    assert_eq!(s.status, Status::OptimalBackward);
    assert!(s.gradient[0] != 0.0);
    assert_eq!(P::nn(2, 2, vec![1.0, 0.0, 0.0, 1.0], vec![0.0; 2]).solve().status, Status::Optimal);
}

/// Small numbers: norms without underflow, bounds rounded down, boxes narrower than rounding.
#[test]
fn tiny_numbers() {
    let fixed = |b: f64| P { m: 1, n: 2, a: vec![1.0, 1.0], b: vec![b], l: vec![1.0, -1.0], u: vec![1.0, -1.0] };
    let o = Options::default();
    for b in [1e-170, 3e-162, 5e-324] {
        let p = fixed(b);
        let s = bvls(&p.matrix(), &p.b, &p.l, &p.u, &o).unwrap();
        assert_eq!((s.residual[0], s.residual_norm), (b, b));
        assert_eq!(p.claims(&s), Ok(()));
        assert_eq!(s.lower_bound, 0.0); // products of this size underflow: nothing is claimed
    }
    // The same far from 1: in the scaled units the square is 9 units of 2^-1074, but not in the caller's.
    for k in 10..90 {
        let (p, q) = (k as f64 * 1e-63, 1e100);
        let s = bvls(&fixed(p).matrix(), &[p], &[q, -q], &[q, -q], &o).unwrap();
        assert!((s.gap / (0.5 * p * p) - 1.0).abs() < 1e-14 && s.lower_bound <= 0.5 * p * p, "{:e} {:e}", s.gap, s.lower_bound);
    }
    for k in 10..200 {
        let (p, q) = (k as f64 * 1e-63, 1e100);
        let s = bvls(&Matrix::Dense { rows: 2, cols: 1, values: &[1.0, 0.0] }, &[q, p], &[q], &[q], &o).unwrap();
        assert!(s.residual == [0.0, p] && s.lower_bound <= 0.5 * p * p, "{:e} {:e}", s.lower_bound, 0.5 * p * p);
    }
    // A gradient that is 0 as computed, but known only to 1e-30, against b = 1e-30.
    let s = P { m: 2, n: 2, a: vec![1.0, 0.0, 1.0, 0.0], b: vec![0.0, 1e-30], l: vec![-INF, -1.0], u: vec![INF, -1.0] }.solve();
    assert_eq!((s.gradient[0], s.status), (0.0, Status::OptimalBackward));
    // Crossing the box of x_2 changes nothing that double-double sees.
    for (sign, x) in [(1.0, 1e-3), (-1.0, 0.0)] {
        let s = P { m: 2, n: 2, a: vec![1.0, 0.3, 0.0, 1e-94], b: vec![0.5, sign], l: vec![0.0; 2], u: vec![1.0, 1e-3] }.solve();
        assert_eq!((s.x[1], s.status), (x, Status::Optimal));
    }
    // 1.9^2 / 2 = 1.805 units of 2^-1074, so the bound may be one unit, not two. In the scaled units x = 1 dominates, or b.
    let b = 1.9 * 2f64.powi(-537);
    let unit = f64::from_bits(1);
    for p in [fixed(b), P { m: 1, n: 1, a: vec![0.0], b: vec![b], l: vec![0.0], u: vec![0.0] }] {
        let s = bvls(&p.matrix(), &p.b, &p.l, &p.u, &o).unwrap();
        assert!(s.lower_bound <= unit, "{:e}", s.lower_bound);
    }
    for (l, u) in [(-unit, unit), (-1e-20, 1e-20), (0.0, 1e-310), (-1e-200, 1e-9)] {
        for scale in [1.0, 1e-38, 1e90] {
            for (b, x) in [(1.0, u), (-1.0, l)] {
                let s = P { m: 1, n: 1, a: vec![scale], b: vec![b * scale.max(1.0)], l: vec![l], u: vec![u] }.solve();
                assert_eq!((s.x[0], s.status), (x, Status::Optimal), "{l:e} {u:e} {scale:e} {b}");
            }
        }
    }
    // The path decides: the subnormal column goes first, and its value overflows.
    let e = nnls(&Matrix::Dense { rows: 1, cols: 3, values: &[3.5e-323, 0.0, -3.0] }, &[2.0], &o);
    assert_eq!(e.err(), Some(Error::Range));
}

/// The bound is a proved one: compared without rounding, on data where the residual is far below b.
#[test]
fn bound_is_below_exact_value() {
    let mut r = Rng(8);
    let mut positive = 0;
    for t in 0..4000 {
        let (m, n) = (1 + r.below(5), 1 + r.below(4));
        let a: Vec<f64> = (0..m * n).map(|_| r.normal()).collect();
        let x: Vec<f64> = (0..n).map(|_| 0.1 + r.unit()).collect();
        // b = A x rounded, or with a perturbation of 1e-20 to 1: every x_j is fixed, so the bound is the value up to rounding
        let mut b: Vec<f64> = (0..m).map(|i| (0..n).map(|j| a[i + j * m] * x[j]).sum()).collect();
        if t % 3 == 0 {
            b.iter_mut().for_each(|v| *v += 10f64.powf(-20.0 * r.unit()) * r.normal());
        }
        let s = P { m, n, a, b, l: x.clone(), u: x }.solve();
        assert_eq!(s.bound_scope, Scope::Global);
        positive += (s.lower_bound > 0.0) as u32;
        assert!(s.gap <= 1e-9 * s.residual_norm.powi(2) + 1e-40, "{:e} {:e}", s.gap, s.residual_norm);
    }
    assert!(positive > 3000, "{positive}");
    // The radius of a restricted bound: 8 max(|x_j|, max_i t_i / |a_ij|), here from the second row, x = 0.34.
    let s = P { m: 2, n: 1, a: vec![1.0, 2.0], b: vec![0.3, 0.7], l: vec![-INF], u: vec![INF] }.solve();
    if let Scope::Within(v) = &s.bound_scope {
        assert!((v[0].1 / (8.0 * (0.7 + 2.0 * 0.34) / 2.0) - 1.0).abs() < 1e-14);
    } else {
        panic!("{:?}", s.bound_scope);
    }
}

/// Data with subnormal numbers: what is returned must pass by itself, also where scaling back lost digits.
#[test]
fn subnormal_data() {
    let mut r = Rng(1074);
    let mut solved = 0;
    for t in 0..20000 {
        let (m, n) = (1 + r.below(4), 1 + r.below(4));
        let small = |r: &mut Rng, k: usize, e: f64| -> Vec<f64> { (0..k).map(|_| (r.below(19) as f64 - 9.0) * [1.0, e][r.below(2)]).collect() };
        let e = [5e-324, 3e-320, 1e-310, 1e-300][t % 4];
        let (a, b) = (small(&mut r, m * n, if t % 3 == 0 { e } else { 1.0 }), small(&mut r, m, 1.0));
        let b: Vec<f64> = b.iter().map(|v| if t % 5 == 0 { *v } else { v * e }).collect();
        let p = if t % 2 == 0 { P::nn(m, n, a, b) } else { P { m, n, a, b, l: vec![-e; n], u: vec![7.0 * e; n] } };
        for s in [bvls(&p.matrix(), &p.b, &p.l, &p.u, &Options::default()), Prepared::new(&p.matrix()).unwrap().gram(None).unwrap().solve(&p.b, &p.l, &p.u, &Options::default())] {
            let Ok(s) = s else { continue };
            assert_eq!(p.claims(&s), Ok(()), "{t} {p:?} {s:?}");
            solved += optimal(&s) as u32;
        }
    }
    println!("subnormal data: {solved} of 40000 optimal");
    assert!(solved > 20000);
}

fn columns(c: &[Vec<f64>]) -> Vec<f64> {
    c.concat()
}

/// b = t + 0.5 d with time stamps t: a small effect in every second row, 3e-10 of the terms there, but the only thing left.
#[test]
fn clocks() {
    for (m, from, offset) in [(100, 1.7e9, 0.5), (10_000, 1.7e9, 1e-3), (120_000, 1.7e9, 0.5), (120_000, 1.7e12, 0.25)] {
        let t: Vec<f64> = (0..m).map(|i| from + i as f64).collect();
        let d: Vec<f64> = (0..m).map(|i| (i % 2) as f64).collect();
        for noise in [0.0, 1e-3] {
            let b = (0..m).map(|i| t[i] + offset * d[i] + noise * ((i / 2 % 3) as f64 - 1.0)).collect();
            let s = P::nn(m, 2, columns(&[t.clone(), d.clone()]), b).solve();
            assert_eq!((s.status, s.unique_shown), (Status::Optimal, true), "{m} {from:e} {noise}");
            assert!((s.x[1] - offset).abs() < 1e-3 * offset, "{m} {from:e} {noise} {:?}", s.x);
        }
    }
    // t alone explains almost everything, and x_1 = 1 is just out of reach
    let m = 1000;
    let t: Vec<f64> = (0..m).map(|i| 1.7e12 + i as f64).collect();
    let d: Vec<f64> = (0..m).map(|i| (i % 2) as f64).collect();
    for back in [1.0, 2.0, 5.0] {
        let b = (0..m).map(|i| t[i] - back + 0.5 * d[i] + ((i / 2 % 3) as f64 - 1.0)).collect();
        let s = P { m, n: 2, a: columns(&[t.clone(), d.clone()]), b, l: vec![0.0; 2], u: vec![1.0; 2] }.solve();
        assert!(s.status == Status::Optimal && s.x[0] < 1.0);
    }
    // an offset of the size of the rounding: optimal, but nobody can tell x_2
    let t = [1.7e12, 1.7e12 + 1.0, 1.7e12 + 2.0, 1.7e12 + 3.0];
    let s = P::nn(4, 2, columns(&[t.to_vec(), vec![0.0, 1.0, 0.0, 1.0]]), vec![t[0], t[1] + 1e-3, t[2], t[3] + 1e-3]).solve();
    assert!(optimal(&s) && (s.x[1] - 1e-3).abs() < 3e-4 && (!s.unique_shown || s.uncertainty[1] > 1e-3), "{s:?}");
    // a million rows (without check/, which would take seconds)
    let m = 1_000_000;
    let t: Vec<f64> = (0..m).map(|i| 1.7e9 + i as f64).collect();
    let d: Vec<f64> = (0..m).map(|i| (i % 2) as f64).collect();
    let b: Vec<f64> = (0..m).map(|i| t[i] + 0.5 * d[i]).collect();
    let s = nnls(&Matrix::Dense { rows: m, cols: 2, values: &columns(&[t, d]) }, &b, &Options::default()).unwrap();
    assert_eq!((s.status, s.unique_shown), (Status::Optimal, true));
    assert!((s.x[1] - 0.5).abs() < 1e-6);
}

/// Equations x_1 + x_2 (+ x_3) = 1 as a heavy row among light ones, up to 1e14: against the problem with x_1 eliminated.
#[test]
fn heavy_equations() {
    for (e, m) in [(13, 100), (14, 100), (14, 120_000), (8, 120_000)] {
        let w = 10f64.powi(e);
        let mut a = vec![0.0; 2 * m];
        (a[0], a[m], a[m + 1]) = (w, w, 1.0);
        let mut b = vec![0.0; m];
        (b[0], b[1]) = (w, 8.0);
        let s = P::nn(m, 2, a, b).solve();
        // 8 - x_2 pulls at the equation: x = (0, 1 + 7 / (1 + w^2))
        assert_eq!((s.x[0], s.status, s.unique_shown), (0.0, Status::Optimal, e < 14), "1e{e} {m}");
        assert!((s.x[1] - 1.0).abs() < 1e-15 && (s.residual[1] - 7.0).abs() < 1e-14);
    }
    let mut r = Rng(17);
    for t in 0..300 {
        let (w, m) = (10f64.powi(3 + t % 12), 2 + r.below(9));
        let mut a: Vec<f64> = (0..3 * m).map(|_| r.unit()).collect();
        let mut b: Vec<f64> = (0..m).map(|_| 3.0 + r.normal()).collect();
        (0..3).for_each(|j| a[j * m] = w);
        b[0] = w;
        let p = P::nn(m, 3, a, b);
        let s = p.solve();
        assert!(optimal(&s), "{t} {:?}", s.status);
        // x_3 = 1 - x_1 - x_2 exactly: rows a_i - a_i3, right side b_i - a_i3, on a grid of the triangle
        let value = |x: f64, y: f64| (1..m).map(|i| (p.a[i] * x + p.a[i + m] * y + p.a[i + 2 * m] * (1.0 - x - y) - p.b[i]).powi(2)).sum::<f64>();
        let least = (0..=40).flat_map(|i| (0..=40 - i).map(move |j| (i, j))).map(|(i, j)| value(i as f64 / 40.0, j as f64 / 40.0)).fold(INF, f64::min);
        // rounding x may cost the equation 4 eps (w + w |x|)
        assert!(s.residual_norm.powi(2) <= least * (1.0 + 1e-9) + (1.8e-15 * w).powi(2), "{t}: {} {least}", s.residual_norm.powi(2));
    }
}

/// Columns that differ by 2^-48: x follows the last digits of the data, and nothing may be said about it.
#[test]
fn nearly_equal_columns() {
    let e = 2f64.powi(-48);
    let p = |a: f64, l: f64| P { m: 2, n: 2, a: vec![a, 0.0, 2.0 - e, -e], b: vec![2.0, -3.0], l: vec![l; 2], u: vec![INF; 2] }.solve();
    for a in [2.0, 2.0 - 2.0 * e, 2.0 + 4.0 * e] {
        assert!(!p(a, -INF).unique_shown);
        assert!(!p(a, -1e18).unique_shown);
    }
    let s = p(2.0, 0.0); // x_1 >= 0 holds x_2 = 1
    assert!(s.x[0] == 0.0 && (s.x[1] - 1.0).abs() < 1e-14 && s.status == Status::Optimal);
    // independent by the pivots, but x known to no digit
    let e = 2f64.powi(-42);
    let s = P { m: 2, n: 2, a: vec![1.0, 1.0, 1.0 + e, 1.0 - e], b: vec![2.0, 2.0], l: vec![-INF; 2], u: vec![INF; 2] }.solve();
    assert!(optimal(&s) && !s.unique_shown);
    // Three columns in a space of dimension 2, two of them close: with the normal equations the third seems to have a part of its own.
    let a = vec![-0.0001, 2e-9, 0.0, 3000.0, -0.02, 0.0, 0.0, -1e-9, 0.0];
    let s = P::nn(3, 3, a, vec![300000.0, 5.0, -2.0]).solve_gram();
    assert!(!s.unique_shown);
    // An exact residual of 0 among many solutions: a dual vector of rounding errors holds nothing.
    let a = vec![-1.0, 0.0, 1.0, -1.0, -1.0, 3.0, -1.0, 2.0];
    let p = P { m: 2, n: 4, a, b: vec![2f64.powi(-22), -1.0], l: vec![0.0; 4], u: vec![1.0; 4] };
    assert!(!p.solve().unique_shown && !p.solve_gram().unique_shown);
    let c = [-0.000571556940947751, -961.1551558382937];
    let a = vec![c[0], 0.0, 2.0 * c[0], c[1], 2.0 * c[0], 0.0];
    let p = P { m: 2, n: 3, a, b: vec![c[0], -2.0 * c[1]], l: vec![-2.0, -2.0, -1.0], u: vec![3.0, 3.0, 1.0] };
    assert!(!p.solve().unique_shown && !p.solve_gram().unique_shown);
    // the other way round: far enough apart to be told from each other
    let e = 2f64.powi(-20);
    let s = P { m: 2, n: 2, a: vec![2.0, 0.0, 2.0 - e, -e], b: vec![2.0, -3.0], l: vec![-INF; 2], u: vec![INF; 2] }.solve();
    assert!(s.unique_shown && s.residual_norm < 1e-9 && s.status == Status::Optimal);
}

/// x = 2^45 (-1, 1) meets every row exactly, among terms 2^45 times larger than b.
#[test]
fn exact_after_cancellation() {
    let e = 2f64.powi(-45);
    for c in [[1.0, 2.0, 3.0], [-3.0, 0.0, 2.0], [2.0, 2.0, 1.0]] {
        for k in [[1.0, -1.0, 2.0], [2.0, 1.0, 0.0], [0.0, 1.0, 1.0]] {
            let a = columns(&[c.to_vec(), (0..3).map(|i| c[i] + e * k[i]).collect()]);
            let s = P { m: 3, n: 2, a, b: k.to_vec(), l: vec![-INF; 2], u: vec![INF; 2] }.solve();
            assert!(optimal(&s), "{c:?} {k:?} {s:?}"); // (some of them with x near 0: x beyond R_j, see SPEC.md)
        }
    }
}

/// A residual far below b in a row of its own.
#[test]
fn small_light_row() {
    let a = vec![-2.705744171143634e-13, -77495948.69927013];
    let s = P { m: 2, n: 1, a, b: vec![1.657568644326206e-13, -984287250.0011843], l: vec![-1e30], u: vec![1e30] }.solve();
    assert_eq!((s.x[0], s.status, s.unique_shown), (12.70114459558135, Status::Optimal, true));
}

/// Every long loop asks: no variable is freed for b = 0, but all columns are tested for independence.
#[test]
fn uniqueness_can_be_cancelled() {
    let mut r = Rng(4);
    let n = 40;
    let p = P::nn(n, n, (0..n * n).map(|_| r.normal()).collect(), vec![0.0; n]);
    let count = Cell::new(0);
    let ask = |stop: usize| {
        count.set(0);
        let f = || {
            count.set(count.get() + 1);
            count.get() > stop
        };
        bvls(&p.matrix(), &p.b, &p.l, &p.u, &Options { cancel: Some(&f), ..Default::default() })
    };
    let asked = Cell::new(0);
    let f = || asked.replace(asked.get() + 1) == usize::MAX;
    Prepared::new(&p.matrix()).unwrap().gram(Some(&f)).unwrap();
    assert_eq!(asked.get(), n);
    let s = ask(usize::MAX).unwrap();
    assert!(s.unique_shown && s.iterations == 0);
    let all = count.get();
    assert!(all >= 3 * n + 6, "{all}"); // the certificate, and two loops of the uniqueness test
    for stop in 0..all {
        assert_eq!(ask(stop).err(), Some(Error::Cancelled));
    }
}

/// Weighted equations whose right side is 0 or moved into a fixed variable: ||b|| says nothing about x there. (Reviews of round 3.)
#[test]
fn heavy_equation_of_zero() {
    for h in [1.0, 1e4, 1e8, 1e10, 1e12, 1e13, 1e14, 1e15, 1e16, 1e18, 1e20] {
        let free = P::nn(3, 3, vec![h, -3.0, 2.0, h, 0.0, 3.0, -h, 2.0, -3.0], vec![0.0, 6.0, -4.0]);
        let fixed = P { m: 3, n: 3, a: vec![h, -1.0, -3.0, h, 0.0, -3.0, -h, 3.0, -2.0], b: vec![0.0, 7.0, -5.0], l: vec![0.0, 0.0, 1.0], u: vec![INF, INF, 1.0] };
        let moved = P { m: 2, n: 3, a: vec![h, 0.0, h, 1.0, -h, -1.0], b: vec![0.0; 2], l: vec![0.0, 0.0, 1.0], u: vec![INF, INF, 1.0] };
        for (p, want) in [(free, [4.0, 5.0, 9.0]), (fixed, [0.0, 1.0, 1.0]), (moved, [0.0, 1.0, 1.0])] {
            for (s, limit) in [(p.solve(), 2e14), (p.solve_gram(), 2e7)] {
                let right = s.x.iter().zip(&want).all(|(x, w)| (x - w).abs() < 1e-12);
                assert!(right || !optimal(&s), "{h} {s:?}");
                assert!(h > limit || (right && optimal(&s)), "{h} {s:?}");
            }
        }
    }
}

/// Two heavy totals that contradict each other, and light rows that decide the split.
#[test]
fn heavy_rows_that_disagree() {
    // (from about 1.1e12 on the wrong sign is below 2^-80 of its terms: `Optimal`, and only `unique_shown` tells)
    for (h, right) in [(1e3, true), (1e7, true), (1e8, false), (1e10, false), (1e13, false), (1e15, false), (1e20, false)] {
        let p = P::nn(4, 2, vec![h, h, 1.0, 0.0, h, h, 0.0, 1.0], vec![h, 2.0 * h, 1.0, 0.5]);
        let s = p.solve();
        println!("{h:e}: {:?} {:?} change {:e} unique {}", s.status, s.x, s.change, s.unique_shown);
        let near = (s.x[0] - 1.0).abs() + (s.x[1] - 0.5).abs() < 1e-6;
        assert!(optimal(&s) && (near || !s.unique_shown));
        assert_eq!(near, right);
        assert_eq!(s.status, if right || h > 1.2e12 { Status::Optimal } else { Status::OptimalBackward });
    }
    // a value that no column explains, in a row of its own: rows 2 to 4 decide all the same
    for h in [1e11, 1e12, 1e13] {
        let y = 5e-5;
        let p = P::nn(4, 3, vec![0.0, 1.0, 0.0, 0.0, 0.0, -1.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0], vec![h, y, y / 2.0, 1.0]);
        for s in [p.solve(), p.solve_gram()] {
            assert_eq!((s.status, s.x[2]), (Status::Optimal, 1.0));
            assert!((s.x[0] - 1.5 * y).abs() < 1e-18 && (s.x[1] - 0.5 * y).abs() < 1e-18 && s.unique_shown, "{s:?}");
        }
    }
}

/// A small residual beside heavy rows, b = (W, 0.5 + d, 0.5 - 2 d, 3 d).
#[test]
fn small_residual_beside_heavy_rows() {
    for h in [1e5, 1e8, 1e10, 1e12, 1e14] {
        for d in [1e-9, 1e-11, 1e-12, 1e-14] {
            let p = P::nn(4, 2, vec![h, 1.0, 0.0, 1.0, h, 0.0, 1.0, -1.0], vec![h, 0.5 + d, 0.5 - 2.0 * d, 3.0 * d]);
            let s = p.solve();
            assert!(optimal(&s) && s.unique_shown && s.uncertainty.iter().all(|v| v.is_finite()), "{h} {d} {s:?}");
        }
    }
}

/// Room for k free columns: the status says so, x is the optimum over those that were freed, and its bound holds.
#[test]
fn storage() {
    let (m, n) = (30, 6);
    let mut r = Rng(11);
    let p = P::nn(m, n, (0..m * n).map(|_| r.unit()).collect(), (0..m).map(|_| 3.0 + r.unit()).collect());
    let start = (0..=n).map(|j| j * m).collect::<Vec<_>>();
    let rows = (0..m * n).map(|k| k % m).collect::<Vec<_>>();
    let sparse = Matrix::Csc { rows: m, cols: n, colptr: &start, rowind: &rows, values: &p.a };
    let whole = p.solve();
    let need = whole.state.iter().filter(|s| **s == State::Free).count();
    assert!(need > 2 && whole.dropped == 0);
    for matrix in [p.matrix(), sparse] {
        for k in 0..=need {
            for spare in [0, m - 1] {
                let s = bvls(&matrix, &p.b, &p.l, &p.u, &Options { max_storage: Some(k * m + spare), ..Default::default() }).unwrap();
                p.verify(&s);
                assert_eq!((s.status, s.iterations), (if k < need { Status::Storage } else { Status::Optimal }, k));
            }
        }
    }
}

/// Counts and the ratio of the diagonal, where they are known: R = (1, 1; 0, 1/8) and a first variable that leaves again.
#[test]
fn counts() {
    let s = P::nn(2, 2, vec![1.0, 0.0, 1.0, 0.125], vec![2.0, 0.125]).solve();
    assert_eq!((s.x.as_slice(), s.iterations, s.dropped), (&[1.0, 1.0][..], 2, 0));
    assert!((s.diagonal_ratio - 8.0).abs() < 0.2, "{}", s.diagonal_ratio); // (the second column goes first)
    // gains 5.5 / sqrt(3), 3, 3: the first column is freed first, and the others make it negative
    let s = P::nn(3, 3, vec![1.0, 1.0, 1.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0], vec![3.0, 3.0, -0.5]).solve();
    assert_eq!((s.x.as_slice(), s.iterations, s.dropped, s.diagonal_ratio), (&[0.0, 3.0, 3.0][..], 3, 1, 1.0));
}

/// Microseconds since 1970: doubles are 0.25 apart there.
#[test]
fn microseconds() {
    let m = 1000;
    let t: Vec<f64> = (0..m).map(|i| 1.7e15 + i as f64).collect();
    let d: Vec<f64> = (0..m).map(|i| (i % 2) as f64).collect();
    for offset in [0.5, 1.0, 5.0, 100.0] {
        let b = (0..m).map(|i| t[i] + offset * d[i]).collect();
        let s = P::nn(m, 2, columns(&[t.clone(), d.clone()]), b).solve();
        // 0.5 is less than eps/2 of a stamp in every row: x = (1 + eps, 0) explains it, and `uncertainty` says so
        assert!(optimal(&s) && s.x[1] == if offset < 1.0 { 0.0 } else { offset }, "{s:?}");
        assert!(!s.unique_shown || ((s.x[1] - offset).abs() <= s.uncertainty[1] && s.uncertainty[1] > 1.0));
    }
}

/// A subnormal column whose variable is known to no finite accuracy, though its bounds hold it: then nothing is shown. (Review of round 3.)
#[test]
fn uncertainty_is_finite() {
    let p = P { m: 2, n: 2, a: vec![1e-323, -3e-323, -3.0, 3.0], b: vec![-2.0, 2.0], l: vec![-3.0, 0.0], u: vec![-1.0, INF] };
    for s in [p.solve(), p.solve_gram()] {
        assert!(s.uncertainty.iter().all(|v| v.is_finite() == s.unique_shown), "{s:?}");
        assert!((s.x[1] - 2.0 / 3.0).abs() < 1e-15);
    }
}

/// Values that no column explains, beside rows that decide x: their size must not matter.
#[test]
fn unexplained_values() {
    for big in [1e10, 1e23, 1e30, 1e40, 1e100] {
        // x from 1 and 0 or 1 and 2, y from 1, 0 and 0
        for (second, x) in [(0.0, 0.5), (2.0, 1.5)] {
            let p = P::nn(6, 2, vec![0.0, 1.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 1.0, 1.0], vec![big, 1.0, second, 1.0, 0.0, 0.0]);
            for s in [p.solve(), p.solve_gram()] {
                assert!(optimal(&s) && s.x[0] == x && (s.x[1] - 1.0 / 3.0).abs() < 1e-16, "{big} {s:?}");
                assert!(s.unique_shown || big > 1e20); // (a row with right side 0 is known to 2^-90 of `big`)
            }
        }
    }
}

/// A row of zeros with a large value, beside light rows with right side 0: the solution is the one without that row, whatever the value.
/// (The review of round 6 found x_j of size 1 set to 0 from 1e28 on, as if they were the rounding of the large value.)
#[test]
fn unexplained_value_beside_rows_of_zero() {
    let mut r = Rng(19);
    for big in [1e15, 1e24, 1e28, 1e30, 1e40, 1e60, 1e100] {
        let s = P::nn(4, 2, vec![0.0, 1.0, -1.0, 0.0, 0.0, 0.0, -1.0, 1.0], vec![big, 2.0, 0.0, 1.0]).solve();
        assert!(optimal(&s) && (s.x[0] - 1.0).abs() < 1e-15 && s.x[1] < 1e-15, "{big} {s:?}");
        for t in 0..220 {
            let (m, n) = if t < 200 { (3 + r.below(10), 2 + r.below(5)) } else { (40, 20) };
            let mut a: Vec<f64> = (0..n * (m + 1)).map(|_| r.below(7) as f64 - 3.0).collect();
            (0..n).for_each(|j| a[j * (m + 1)] = 0.0);
            let mut b: Vec<f64> = (0..=m).map(|_| if r.below(5) < 2 { 0.0 } else { r.below(13) as f64 - 3.0 }).collect();
            let fit = |p: &P| {
                let s = p.solve();
                assert!(optimal(&s), "{m} x {n}, {big} {:?} {:?}", s.status, s.x);
                s.residual[1..].iter().map(|v| v * v).sum::<f64>()
            };
            b[0] = 0.0;
            let best = fit(&P::nn(m + 1, n, a.clone(), b.clone()));
            b[0] = big;
            let found = fit(&P::nn(m + 1, n, a, b));
            assert!((found - best).abs() <= 1e-12 * (1.0 + best), "{m} x {n}, {big}: {found} {best}");
        }
    }
}

/// Heavy rows that ask for x_1 = 0.7, and x_1 = x_2 in a light row with right side 0 (found by the review of round 4: from W = 5e27 on
/// x_2 = 0 was called optimal, because a row with right side 0 was allowed a part of the size of the heavy ones).
#[test]
fn light_row_beside_very_heavy_ones() {
    let mut stalled = 0;
    for k in 0..138 {
        for (heavy, light) in [(10f64.powi(k), 1.0), (1.0, 10f64.powi(-k)), (10f64.powi(k / 2), 10f64.powi(-(k - k / 2)))] {
            let a = vec![heavy, heavy / 3.0, light, 0.0, 0.0, -light];
            let p = P::nn(3, 2, a, vec![0.7 * heavy, 0.7 * heavy / 3.0, 0.0]);
            // (the normal equations may stall, but not claim another point: `solve_gram` checks)
            p.solve_gram();
            let s = p.solve();
            if !optimal(&s) {
                stalled += 1; // what x_2 gains is far below the last digits of the objective
                continue;
            }
            assert!(s.unique_shown && (s.x[1] - 0.7).abs() < 1e-15, "1e{k}: {:?} {:?} {}", s.x, s.status, s.unique_shown);
            assert!(s.uncertainty[1] < 1e-12, "1e{k}: {:?}", s.uncertainty);
        }
    }
    println!("beside two very heavy rows: {stalled} of 414 stalled");
    assert!(stalled < 20);
    // the same at random; the value of the light rows is judged by the exact minimiser in check/
    let mut r = Rng(18);
    let (mut unique, mut other) = (0, 0);
    for t in 0..6000 {
        let (n, k, m) = (2 + r.below(3), 1 + r.below(3), 1 + r.below(3));
        let w = 10f64.powi(12 + (t % 33));
        let mut a: Vec<f64> = (0..k).map(|_| w * r.unit()).collect();
        let mut b: Vec<f64> = a.iter().map(|h| 0.7 * h).collect();
        for j in 0..n {
            a.extend(vec![0.0; if j == 0 { 0 } else { k }]);
            a.extend((0..m).map(|_| r.below(5) as f64 - 2.0));
        }
        b.extend((0..m).map(|_| if r.below(3) == 0 { r.below(7) as f64 - 3.0 } else { 0.0 }));
        let p = P::nn(k + m, n, a, b);
        for s in [p.solve(), p.solve_gram()] {
            unique += s.unique_shown as usize;
            other += !optimal(&s) as usize;
        }
    }
    println!("beside very heavy rows: {unique} unique, {other} not optimal");
    assert!(unique > 7000 && other < 1200);
}

/// x_2 and x_3 share light rows and are nearly dependent there: known to 10% at best. The heavy row of x_1 says nothing about them.
#[test]
fn a_heavy_row_elsewhere_shows_nothing() {
    for h in [1.0, 1e10, 1e30] {
        let d = 2f64.powi(-40);
        let a = vec![h, 0.0, 0.0, 0.0, 1.0, 1.0, 0.0, 1.0, 1.0 + d];
        let s = P { m: 3, n: 3, a, b: vec![h, 3.0, 3.0 + d], l: vec![-INF; 3], u: vec![INF; 3] }.solve();
        assert!(optimal(&s) && !s.unique_shown, "{s:?}");
    }
}

/// Found by `garbage` with other seeds, small entries left out: `uncertainty` was too small, because heavy rows hid what the light ones
/// say (the first two, normal equations), or because the gradient that holds a variable at its bound depends on a free one (the others).
#[test]
fn uncertainty_beside_extreme_rows() {
    let list = [
        P { m: 4, n: 2, a: vec![0.0, -0.8150130253571078, 2.9071876673654315e35, 1.0, 0.0, 1.0, -1.1384254175814892, 0.0], b: vec![0.025187426420155912, 0.0, -1.4763766414386106, 1.0], l: vec![-1.0, -1e140], u: vec![0.0, 0.0] },
        P { m: 4, n: 2, a: vec![1.0, 1.0, -1.1261574323052697e61, 0.535819364858522, 0.0, 0.0, 1.0, 1.0], b: vec![0.0, -0.48798222321938445, 1.0, 0.0], l: vec![-1e114, 0.0], u: vec![1e300, 0.7846687576158474] },
        P { m: 4, n: 3, a: vec![0.0, 0.0, -1.6133032786328632e-90, -0.07464589314606183, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0813800637703959], b: vec![0.0, 1.0, 0.5908665774811465, 0.0], l: vec![-1e140, -1e117, -1e205], u: vec![1.8423138021880043e-239, 2.003993685380442, 1.0] },
        P { m: 3, n: 4, a: vec![0.0, 1.0, -1.4067637749245117, 1.0, 0.0, 1.0, 0.0, 0.6585216044966047, 0.0, 1.0, 1.11062338271278, 1.0], b: vec![0.0, 1.0, 4.604774852757037e81], l: vec![5e-324, 0.0, -0.8629490102301047, -1.2098063182513763], u: vec![1e-144, INF, 0.0, 2.4275434768313475e27] },
    ];
    for p in list {
        p.claims(&p.solve()).unwrap();
        p.solve_gram();
    }
    // a term that is subnormal once its column is scaled: what it loses must count
    let a = vec![0.0, 0.7, -8.77e123, 0.4, -2.643386674991568e-302, 0.0, -206034656032.84967, 0.35];
    let p = P { m: 4, n: 2, a, b: vec![0.0, 0.0, 0.0, 1.0570270554549104], l: vec![-1e185, -0.7], u: vec![1.2, 1.6532697238631813] };
    let s = Prepared::new(&p.matrix()).unwrap().solve(&p.b, &p.l, &p.u, &Options::default()).unwrap();
    p.claims(&s).unwrap();
}

/// x >= 0 or one variable fixed, one or two integer equations with right side 0 and weight 10^3 to 10^12, light rows of integers.
#[test]
fn random_equations_of_zero() {
    let mut r = Rng(17);
    let (mut backward, mut stalled) = (0, 0);
    for t in 0..4000 {
        let (n, k, m) = (2 + r.below(3), 1 + r.below(2), 2 + r.below(3));
        let mut a = vec![];
        let h: Vec<f64> = (0..k).map(|_| 10f64.powi(3 + r.below(10) as i32)).collect();
        for _ in 0..n {
            a.extend(h.iter().map(|h| h * [1.0, 1.0, -1.0, 2.0, 0.0][r.below(5)]));
            a.extend((0..m).map(|_| r.below(7) as f64 - 3.0));
        }
        let mut b = vec![0.0; k];
        b.extend((0..m).map(|_| r.below(19) as f64 - 9.0));
        let mut p = P::nn(k + m, n, a, b);
        if t % 3 == 0 {
            (p.l[n - 1], p.u[n - 1]) = (1.0, 1.0);
        }
        let s = p.solve();
        stalled += !optimal(&s) as usize;
        backward += (s.status == Status::OptimalBackward) as usize;
        p.solve_gram();
    }
    println!("equations of zero: {backward} backward, {stalled} stalled");
    assert!(stalled <= 5); // a real change of the objective may be below 2^-104 of it
}
