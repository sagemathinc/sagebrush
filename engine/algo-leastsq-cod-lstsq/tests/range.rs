//! Right-hand sides, columns and singular values of very different sizes in one problem: none may disturb another.
mod common;
use common::*;
use cod_lstsq::front::*;
use cod_lstsq::*;
use lstsq_check as ck;

type Answer = (Vec<f64>, usize);
/// Every least-squares path for A = P [D; 0], D = diag(d) with d descending, at tolerance 0 (R: its default): x, and the residual norms where given.
fn paths(d: &[f64], rows: &[usize], m: usize, b: &Mat<f64>) -> Vec<(&'static str, Answer, Option<Vec<f64>>)> {
    let n = d.len();
    let a = real(m, n, |i, j| if rows[j] == i { d[j] } else { 0.0 });
    let (u, v) = (real(m, n, |i, j| if rows[j] == i { 1.0 } else { 0.0 }), real(n, n, |i, j| if i == j { 1.0 } else { 0.0 }));
    let svd = SvdInput { u: &u, s: d, v: &v };
    let (s, r) = lstsq_min_norm(&a, b, RankRule::Condition(0.0), &never).unwrap();
    let mut o = vec![("min norm", (s.x.into_data(), r.rank), Some(s.residual_norms))];
    // (the transpose's adjoint is A)
    let at = real(n, m, |i, j| a.get(j, i).unwrap());
    let c = cod(&at, RankRule::Condition(0.0), &never).unwrap();
    let s = c.solve_adjoint(b, &never).unwrap();
    o.push(("adjoint", (s.x.into_data(), c.rank().rank), Some(s.residual_norms)));
    let s = qr_pivoted(&a, &never).unwrap().solve_basic(n, b, &never).unwrap();
    o.push(("basic", (s.x.into_data(), n), Some(s.residual_norms)));
    let s = scipy_lstsq_gelsy(&a, b, Some(0.0), &never).unwrap();
    o.push(("gelsy", (s.x.into_data(), s.rank), None));
    let s = scipy_lstsq_svd(&svd, b, Some(0.0), SvdDriver::Gelss, &never).unwrap();
    o.push(("gelss", (s.x.into_data(), s.rank), None));
    let s = lstsq_from_svd(&svd, b, SvdRule::Gelss(0.0), &never).unwrap();
    o.push(("from an SVD", (s.x.into_data(), s.rank), Some(s.residual_norms)));
    let (x, w) = matlab_lsqminnorm(&a, b, Some(0.0), &never).unwrap();
    o.push(("lsqminnorm", (x.into_data(), w.map_or(n, |w| w.rank)), None));
    let l = r_lm_fit(&a, b, 1e-7, true, &never).unwrap();
    let r = (0..b.cols()).map(|j| l.residuals.data()[j * m..(j + 1) * m].iter().fold(0.0, |s: f64, x| s.hypot(*x))).collect();
    o.push(("lm.fit", (l.coefficients.coef.into_data(), l.rank), Some(r)));
    o
}
/// x and the residual norms are known; every column by its own size.
/// (With A diagonal every entry by its own: Q = I. Else the reflectors mix b's entries, and x_i has an error of u ||b|| / d_i.)
fn judge(d: &[f64], rows: &[usize], m: usize, b: &Mat<f64>) -> usize {
    let n = d.len();
    let diagonal = rows.iter().enumerate().all(|(i, r)| i == *r);
    let mut crossed = 0;
    for (name, (x, rank), res) in paths(d, rows, m, b) {
        assert_eq!(rank, n, "{name}: {d:?}");
        for j in 0..b.cols() {
            let want: Vec<f64> = (0..n).map(|i| b.get(rows[i], j).unwrap() / d[i]).collect();
            let big = want.iter().fold(0.0f64, |a, x| a.max(x.abs()));
            let bb = (0..m).fold(0.0f64, |s, i| s.max(b.get(i, j).unwrap().abs()));
            for i in 0..n {
                let (x, w) = (x[j * n + i], want[i]);
                let mixed = if diagonal { 0.0 } else { 1e-14 * bb / d[i] };
                assert!((x - w).abs() <= 1e-14 * w.abs() + mixed + 1e-20 * big + 1e-323, "{name}, column {j}: x_{i} = {x:e}, right {w:e}; d = {d:?}, b = {b:?}");
            }
            if let Some(r) = &res {
                let w = (0..m).filter(|i| !rows[..n].contains(i)).fold(0.0f64, |s, i| s.hypot(b.get(i, j).unwrap()));
                let mixed = if diagonal { 0.0 } else { 1e-14 * bb };
                assert!((r[j] - w).abs() <= 1e-14 * w + mixed + 1e-323, "{name}, column {j}: residual {:e}, right {w:e}", r[j]);
            }
        }
        crossed += 1;
    }
    crossed
}
#[test]
fn right_hand_sides_are_independent() {
    // the three of the review
    judge(&[1.0, two(1.0, -1030)], &[0, 1], 2, &real(2, 2, |i, j| if i == j { [two(1.0, -200), two(1.0, -701)][i] } else { 0.0 }));
    judge(&[two(1.0, 1001), two(1.0, -1000)], &[0, 1], 2, &real(2, 2, |i, j| if i == 1 { [1.0, two(1.0, -200)][j] } else { 0.0 }));
    judge(&[1.0, two(1.0, -1030)], &[0, 1], 3, &real(3, 2, |i, j| if (i, j) == (2, 0) { two(1.0, -200) } else if (i, j) == (1, 1) { two(1.0, -701) } else { 0.0 }));
    // random ones: D over the whole range, b's columns of any size for which x is in range
    let mut g = Rng(77);
    for t in 0..1500 {
        let n = 1 + g.below(5);
        let m = n + g.below(3);
        let mut e: Vec<i32> = (0..n).map(|_| g.below(2030) as i32 - 1020).collect();
        e.sort_unstable_by(|a, b| b.cmp(a));
        let d: Vec<f64> = e.iter().map(|e| two(1.0 + 0.5 * g.f().abs(), *e)).collect();
        if d.windows(2).any(|w| w[1] > w[0]) {
            continue;
        }
        let mut rows: Vec<usize> = (0..m).collect();
        for i in (1..m).rev().filter(|_| t % 3 == 0) {
            rows.swap(i, g.below(i + 1));
        }
        rows.truncate(n);
        let s = 1 + g.below(5);
        let b = mat(m, s, |i, _| {
            if g.below(3) == 0 {
                return 0.0;
            }
            // (x at most 2^1010, b between 2^-1000 and 2^1010)
            // (off the diagonal case b's largest entry reaches every x_i, times u)
            let all = 1010 + e[n - 1];
            let top = if t % 3 == 0 { all } else { rows.iter().position(|r| *r == i).map_or(1010, |k| 1010 + e[k]) }.min(1010);
            if top < -1000 { 0.0 } else { two(g.f(), -1000 + g.below((top + 1001) as usize) as i32) }
        });
        assert_eq!(judge(&d, &rows, m, &b), 8, "{t}");
    }
}
#[test]
fn a_column_is_solved_as_it_is_alone() {
    // dense matrices, one singular value near the bottom of the range: some right-hand sides overflow on the way, the others don't
    let mut g = Rng(5);
    let mut retried = 0;
    for t in 0..200 {
        let (m, n) = (3 + g.below(6), 2 + g.below(5));
        let k = m.min(n);
        // (the last pivot column's own part is tiny: it is a multiple of 2^-1040 in the last row)
        let c = random::<Z>(&mut g, m, n);
        let a = mat(m, n, |i, j| if i + 1 == k { if j + 1 == k { Z::ONE.scale(two(1.0, -1040)) } else { Z::default() } } else if j + 1 == k { Z::default() } else { c.get(i, j).unwrap() });
        let cd = cod(&a, RankRule::Condition(0.0), &never).unwrap();
        let s = 4;
        let e: Vec<i32> = (0..s).map(|_| [-250, -10, -720, -690][g.below(4)]).collect();
        let last: Vec<bool> = (0..s).map(|_| g.below(2) == 0).collect();
        let b = mat(m, s, |i, j| Z::new(g.f(), g.f()).scale(if (i + 1 == k) == last[j] || (i + 1 != k && !last[j]) { two(1.0, e[j].min(if i + 1 == k { -60 } else { 0 })) } else { 0.0 }));
        let all = cd.solve(&b, &never).unwrap();
        for j in 0..s {
            let bj = Mat::new(m, 1, b.data()[j * m..(j + 1) * m].to_vec()).unwrap();
            let one = cd.solve(&bj, &never).unwrap();
            let big = one.x.data().iter().fold(0.0f64, |a, x| a.max(x.re.abs()).max(x.im.abs()));
            retried += usize::from(big > two(1.0, 330));
            for i in 0..n {
                let z = one.x.get(i, 0).unwrap() - all.x.get(i, j).unwrap();
                assert!(z.re.abs().max(z.im.abs()) <= 1e-13 * big, "{t}: column {j}, {big:e}");
            }
            let bb = ck::Ext::new(one.residual_norms[0], 0);
            assert!((all.residual_norms[j] - one.residual_norms[0]).abs() <= 1e-13 * m_norm(&bj) || bb == ck::Ext::ZERO);
        }
    }
    assert!(retried > 100, "{retried}");
}
fn m_norm(b: &Mat<Z>) -> f64 {
    m(b).norm().over(ck::Ext::new(1.0, 0))
}

/// 2^k x 2^k, entries +-1, orthogonal columns
fn hadamard(k: u32, i: usize, j: usize) -> f64 {
    if (i & j & ((1 << k) - 1)).count_ones() % 2 == 0 { 1.0 } else { -1.0 }
}
#[test]
fn small_columns_beside_huge_ones() {
    // diagonal: |R_kk| are the entries themselves
    let mut g = Rng(9);
    let tiny = [1.2345e-307, 2.5e-305, 3e-308, 1e-300, 1e-310, 1e-320, 5e-324, two(1.0, -1030)];
    let huge = [two(1.0, 1001), two(1.0, 1010), 1.7e308, 1e308, 1e300, 1.0];
    for x in tiny {
        for big in huge {
            for flip in [false, true] {
                let d = if flip { [x, big] } else { [big, x] };
                let a = real(2, 2, |i, j| if i == j { d[i] } else { 0.0 });
                let f = scipy_qr(&a, true, &never).unwrap();
                assert_eq!((f.r.get(0, 0).unwrap().abs(), f.r.get(1, 1).unwrap().abs()), (big, x));
                let f = qr_pivoted(&a, &never).unwrap();
                for rule in [RankRule::Condition(0.0), RankRule::Diagonal(0.0), RankRule::Absolute(0.0), RankRule::Absolute(x / 2.0), RankRule::Fixed(2)] {
                    let want = if rule == RankRule::Absolute(x / 2.0) && x / 2.0 >= x { 1 } else { 2 };
                    assert_eq!(f.rank(rule).unwrap().rank, want, "{big:e} {x:e} {rule:?}");
                }
                assert_eq!(f.rank(RankRule::Absolute(x)).unwrap().rank, 1);
                assert_eq!(f.rank(RankRule::Condition(1e-15)).unwrap().rank, 1);
                assert_eq!(r_qr(&a, 1e-7, &never).unwrap().rank(), 2);
                // and T, and what a rank of 1 drops
                assert_eq!(cod(&a, RankRule::Fixed(2), &never).unwrap().t().unwrap().get(1, 1).unwrap().abs(), x);
                assert_eq!(cod(&a, RankRule::Fixed(1), &never).unwrap().dropped(), x);
            }
        }
    }
    // orthogonal columns: |R_kk| = 2^(k/2) times the factor, in descending order, whatever the size and the shape
    for t in 0..300 {
        let k = 1 + g.below(6) as u32;
        let m = 1usize << k;
        let n = 1 + g.below(m);
        let e: Vec<i32> = (0..n).map(|_| if g.below(2) == 0 { 990 + g.below(30) as i32 } else { g.below(1980) as i32 - 1000 }).collect();
        let a = real(m, n, |i, j| two(hadamard(k, i, j), e[j]));
        let f = qr_pivoted(&a, &never).unwrap();
        let r = f.r(n).unwrap();
        let mut s = e.clone();
        s.sort_unstable_by(|a, b| b.cmp(a));
        for i in 0..n {
            let want = two(2f64.powf(k as f64 / 2.0 - 1.0), s[i] + 1);
            let x = r.get(i, i).unwrap().abs();
            assert!((x / want - 1.0).abs() < 1e-14, "{t}: {x:e} {want:e}");
        }
        assert_eq!((f.rank(RankRule::Condition(0.0)).unwrap().rank, r_qr(&a, 1e-7, &never).unwrap().rank()), (n, n));
    }
    // random dense ones by the checker, each column by its own norm
    for t in 0..if full() { 150 } else { 40 } {
        let (mm, n) = (1 + g.below(40), 1 + g.below(40));
        let c = random::<Z>(&mut g, mm, n);
        let e: Vec<i32> = (0..n).map(|_| if g.below(2) == 0 { 990 + g.below(29) as i32 } else { g.below(1950) as i32 - 950 }).collect();
        let a = scale_cols(&c, |j| two(1.0, e[j]));
        let f = qr_pivoted(&a, &never).unwrap();
        let (q, r) = (m(&f.q(mm, &never).unwrap()), m(&f.r(mm).unwrap()));
        ck::qr(&m(&a), &q, &r, f.perm(), tol(mm, n)).unwrap_or_else(|e| panic!("{t}: {e}"));
        ck::pivots(&r, 1e-6, 0.0).unwrap_or_else(|e| panic!("{t}: {e}"));
        let k = mm.min(n);
        assert_eq!(f.rank(RankRule::Condition(0.0)).unwrap().rank, k);
        for tau in [1e-3, 1e-100, 1e-300] {
            ck::rank(&r, f.rank(RankRule::Condition(tau)).unwrap().rank, tau, 100.0).unwrap_or_else(|e| panic!("{t}: {e}"));
        }
        // the decomposition at the default rank and at the full one
        for rule in [RankRule::default_for(mm, n), RankRule::Fixed(k)] {
            let c = cod(&a, rule, &never).unwrap();
            let (q, tt, z) = (m(&c.qr().q(mm, &never).unwrap()), m(&c.t().unwrap()), m(&c.z(&never).unwrap()));
            ck::cod(&m(&a), &ck::CodParts { q: &q, t: &tt, z: &z, p: c.qr().perm() }, ck::Ext::new(c.dropped(), 0), tol(mm, n)).unwrap_or_else(|e| panic!("{t}: {e}"));
        }
    }
}
#[test]
fn answers_in_range_are_given() {
    // Q^H c, fitted values and residuals, a pseudoinverse, whose way leads over the largest double
    let one = |n: usize| real(n, 1, |_, _| 1.0);
    for n in [2, 3, 4, 7, 40, 200] {
        for top in [1.7e308, -1.79e308, 1e308] {
            let f = qr_pivoted(&one(n), &never).unwrap();
            let e = real(n, 1, |i, _| if i == 0 { top } else { 0.0 });
            let y = f.apply(true, &e, &never).unwrap();
            assert!((y.data()[0] / (-top / (n as f64).sqrt()) - 1.0).abs() < 1e-13);
            let z = f.apply(false, &y, &never).unwrap();
            assert!((z.data()[0] / top - 1.0).abs() < 1e-13 && z.data()[1..].iter().all(|x| (x / top).abs() < 1e-13));
            // y constant: Q' y = -sqrt(n) y is out of range, the fitted values are not
            let (q, y) = (r_qr(&one(n), 1e-7, &never).unwrap(), real(n, 1, |_, _| top));
            assert!(q.fitted(&y, &never).unwrap().data().iter().all(|x| (x / top - 1.0).abs() < 1e-13));
            assert!(q.resid(&y, &never).unwrap().data().iter().all(|x| (x / top).abs() < 1e-13));
            if top.abs() / 2.0 * (n as f64).sqrt() > 0.95e308 {
                assert_eq!(q.factorization().apply(true, &y, &never).unwrap_err(), LsError::Overflow);
            }
        }
    }
    for (p, q) in [(1001, -1000), (1010, -1005), (1020, 0), (-1015, -1020), (1023, 1000), (5, -1010)] {
        let a = real(3, 2, |i, j| if i == j { two(1.0, [p, q][i]) } else { 0.0 });
        for rule in [RankRule::Fixed(2), RankRule::Condition(0.0)] {
            let x = cod(&a, rule, &never).unwrap().pinv(&never).unwrap();
            assert_eq!((x.get(0, 0).unwrap(), x.get(1, 1).unwrap()), (two(1.0, -p), two(1.0, -q)));
            assert_eq!(x.data().iter().filter(|x| **x != 0.0).count(), 2);
        }
    }
    assert_eq!(cod(&real(1, 1, |_, _| 5e-324), RankRule::Fixed(1), &never).unwrap().pinv(&never), Err(LsError::Overflow));
}
#[test]
fn constant_matrices() {
    // the remaining columns are rounding errors that all look alike: Q must stay orthogonal
    for (mm, n) in [(33, 17), (17, 33), (65, 65), (129, 65), (65, 129), (300, 150)] {
        if mm.max(n) > 33 && !full() {
            continue;
        }
        for z in [Z::ONE, Z::new(1.0, 1.0), Z::new(0.3, -0.7), Z::new(0.0, 1.0)] {
            assert_eq!(everything(&mat(mm, n, |_, _| z), RankRule::default_for(mm, n), 3).rank().rank, 1);
        }
        everything(&real(mm, n, |_, _| 0.1), RankRule::default_for(mm, n), 3);
    }
}
#[test]
fn solutions_that_overflow_on_the_way() {
    // R's last pivots are small and the entries above them are not: x is in range, but R x's terms are not, at the scale of b. Brought down too far, x's
    // largest parts would underflow.
    let mut g = Rng(31);
    let mut over = 0;
    for t in 0..600 {
        let n = 2 + g.below(12);
        let m = n + g.below(4);
        let small = 1 + g.below(n - 1);
        let (ea, s) = (200 + g.below(815) as i32, 20 + g.below(500) as i32);
        // x is about 2^(eb - ea + s)
        let ex = g.below(1900) as i32 - 900;
        let eb = ex + ea - s;
        if !(-900..1000).contains(&eb) {
            continue;
        }
        let c = random::<Z>(&mut g, m, n);
        let a = mat(m, n, |i, j| if i > j { Z::default() } else { c.get(i, j).unwrap().scale(two(1.0, if i >= n - small && i > 0 { ea - s } else { ea })) });
        let b = map(&random::<Z>(&mut g, m, 2), |x| x.scale(two(1.0, eb)));
        let cd = cod(&a, RankRule::Fixed(n), &never).unwrap();
        let x = match cd.solve(&b, &never) {
            Err(LsError::Overflow) if ex > 990 - 12 => continue,
            x => x.unwrap().x,
        };
        over += usize::from(ex + ea > 1024);
        ck::solution(&m_(&a), &m_(&b), &m_(&x), tol(m, n)).unwrap_or_else(|e| panic!("{t}: {e}"));
        let y = cd.qr().solve_basic(n, &b, &never).unwrap().x;
        ck::solution(&m_(&a), &m_(&b), &m_(&y), tol(m, n)).unwrap_or_else(|e| panic!("{t}, basic: {e}"));
    }
    assert!(over > 50, "{over}");
}
fn m_(a: &Mat<Z>) -> ck::M {
    m(a)
}

/// A x = b with A's columns of any size, by every path that gives the solution of least norm: x, and the residual norms where given
fn least_norm(a: &Mat<f64>, b: &Mat<f64>, r: usize) -> Option<Vec<(&'static str, Mat<f64>, Option<Vec<f64>>)>> {
    let c = cod(a, RankRule::Fixed(r), &never).unwrap();
    assert_eq!(c.rank().rank, r);
    let s = match c.solve(b, &never) {
        Err(LsError::Overflow) => return None,
        s => s.unwrap(),
    };
    let mut o = vec![("cod", s.x, Some(s.residual_norms))];
    if r == a.rows().min(a.cols()) {
        let (s, k) = lstsq_min_norm(a, b, RankRule::Condition(0.0), &never).unwrap();
        assert_eq!(k.rank, r);
        o.push(("lstsq_min_norm", s.x, Some(s.residual_norms)));
        o.push(("gelsy", scipy_lstsq_gelsy(a, b, Some(0.0), &never).unwrap().x, None));
        o.push(("lsqminnorm", matlab_lsqminnorm(a, b, Some(0.0), &never).unwrap().0, None));
        o.push(("decomposition", matlab_decomposition(a, MatlabKind::Cod, Some(0.0), &never).unwrap().solve(b, &never).unwrap(), None));
    }
    Some(o)
}
#[test]
fn small_columns_in_solutions() {
    // the reviewer's, exactly: A = [p q; 0 q], b = (1, 1), x = (0, 1 / q)
    for (p, q) in [(1e200, 1e-200), (1e200, 1e-220), (1e150, 1e-220), (1e100, 1e-250), (1.0, 1e-250), (1e160, 1e-160), (1e302, 1e-30), (1e308, 1e-300)] {
        let a = Mat::from_row_major(2, 2, &[p, q, 0.0, q]).unwrap();
        for (name, x, res) in least_norm(&a, &real(2, 1, |_, _| 1.0), 2).unwrap() {
            assert!(x.data()[0].abs() <= 1e-15 / p && (x.data()[1] * q - 1.0).abs() < 1e-15, "{name}, {p:e} {q:e}: {:?}", x.data());
            assert!(res.is_none_or(|r| r[0] < 1e-15));
        }
    }
    // full column rank: every column counts at its own size
    let mut g = Rng(303);
    let mut judged = 0;
    for t in 0..1500 {
        let n = 1 + g.below(7);
        let mm = n + g.below(4);
        let c = random::<f64>(&mut g, mm, n);
        let e: Vec<i32> = (0..n).map(|_| g.below(2030) as i32 - 1020).collect();
        // (some rows without the large columns, so that the small ones decide something)
        let hide = g.below(2) == 0;
        let a = mat(mm, n, |i, j| if hide && i > 0 && e[j] > 0 && g.below(2) == 0 { 0.0 } else { two(c.get(i, j).unwrap(), e[j]) });
        // (x's entries are about 2^(eb - e_j): in the middle)
        let eb = (e.iter().min().unwrap() + e.iter().max().unwrap()) / 2;
        let b = mat(mm, 2, |_, _| two(g.f(), eb));
        if qr_pivoted(&a, &never).unwrap().rank(RankRule::Diagonal(0.0)).unwrap().rank < n {
            continue;
        }
        let Some(all) = least_norm(&a, &b, n) else { continue };
        for (name, x, res) in all {
            judged += 1;
            ck::solution_by_columns(&m(&a), &m(&b), &m(&x), tol(mm, n)).unwrap_or_else(|e| panic!("{t}, {name}: {e}"));
            if let Some(r) = res {
                ck::true_residuals(&m(&a), &m(&b), &m(&x), &r, tol(mm, n)).unwrap_or_else(|e| panic!("{t}, {name}: {e}"));
            }
        }
    }
    assert!(judged > 5000, "{judged}");
}
#[test]
fn small_columns_in_solutions_of_least_norm() {
    // Below full column rank, consistent: large columns with one entry each, and small dense ones, some of them twice. Then b - A x = 0 for the right x; and if
    // the sizes are too far apart for T, the residual norms must be those of the x returned.
    let mut g = Rng(404);
    let (mut right, mut lost) = (0, 0);
    for t in 0..3000 {
        let (big, small) = (1 + g.below(3), 1 + g.below(3));
        let mm = big + small;
        let twice = 1 + g.below(small);
        let n = mm + twice;
        let far = t % 4 == 0;
        let e: Vec<i32> = (0..mm).map(|j| if j < big { if far { 985 + g.below(35) as i32 } else { g.below(1000) as i32 } } else if far { -1010 - g.below(12) as i32 } else { -20 - g.below(1000) as i32 }).collect();
        let c = random::<f64>(&mut g, mm, mm);
        let from = |j: usize| if j < mm { j } else { big + j - mm };
        let place: Vec<usize> = (0..n).map(|j| (j * 5 + t) % n).collect();
        let place = if n % 5 == 0 { (0..n).collect() } else { place };
        let a = real(mm, n, |i, j| {
            let k = from(place[j]);
            if k < big { if i == k { two(1.0, e[k]) } else { 0.0 } } else { two(c.get(i, k).unwrap(), e[k]) }
        });
        let b = mat(mm, 1, |_, _| two(g.f(), if far { -60 } else { -30 }));
        let f = cod(&a, RankRule::Fixed(mm), &never).unwrap();
        let s = match f.solve(&b, &never) {
            Err(LsError::Overflow) => continue,
            s => s.unwrap(),
        };
        let (a_, b_, x_) = (m(&a), m(&b), m(&s.x));
        ck::true_residuals(&a_, &b_, &x_, &s.residual_norms, tol(mm, n)).unwrap_or_else(|e| panic!("{t}: {e}"));
        if ck::true_residuals(&a_, &b_, &x_, &[0.0], tol(mm, n)).is_ok() {
            right += 1;
        } else {
            assert!(far, "{t}: ||b - A x|| = {:e}, e = {e:?}", s.residual_norms[0]);
            lost += 1;
        }
        // the transpose: the same matrix, scaled for the other solver
        let d = mat(n, 1, |_, _| g.f());
        if let Ok(y) = f.solve_adjoint(&d, &never) {
            let at = real(n, mm, |i, j| a.get(j, i).unwrap());
            ck::min_norm(&m(&at), &m(&d), &m(&y.x), &m(&f.row_space(&never).unwrap()), &m(&real(mm, 0, |_, _| 0.0)), tol(mm, n)).unwrap_or_else(|e| panic!("{t}, adjoint: {e}"));
        }
    }
    assert!(right > 1500, "{right} right, {lost} lost");
}
#[test]
fn estimates_for_columns_of_extreme_size() {
    // each column has a power of two of its own here: smax and smin must be |R_kk| in A's units all the same
    for (p, q) in [(1.7e308, 5e-324), (5e-324, 1.7e308), (1e305, 1e-300), (1e-250, 1e-310), (3e302, 1.0)] {
        let f = qr_pivoted(&real(2, 2, |i, j| if i == j { [p, q][i] } else { 0.0 }), &never).unwrap();
        for rule in [RankRule::Diagonal(0.0), RankRule::Absolute(0.0), RankRule::Fixed(2)] {
            let r = f.rank(rule).unwrap();
            assert_eq!((r.rank, r.smax, r.smin), (2, f64::max(p, q), f64::min(p, q)), "{rule:?}");
        }
    }
}
/// A solution under 2^-1022 has errors of many units of 2^-1074, since the way to it underflows too (SPEC.md, "Solutions under 2^-1022"). The way round it given there, to solve for 2^600 b
/// and divide by 2^600: against exact solutions x0, integers times 2^-1074, for 2^500 K with a small integer matrix K. (How wrong the direct call is isn't tested.)
#[test]
fn underflowing_solutions_from_2_600_higher() {
    let k3 = [1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 10.0];
    let mut g = Rng(12);
    for (n, k) in [(2, &[30.0, 29.0, 29.0, 28.0][..]), (2, &[1000.0, 999.0, 999.0, 998.0]), (3, &k3)] {
        let c = cod(&real(n, n, |i, j| two(k[i * n + j], 500)), RankRule::default_for(n, n), &never).unwrap();
        assert_eq!(c.rank().rank, n);
        for t in 0..200 {
            let x0: Vec<f64> = (0..n).map(|i| if t == 0 { [152.0, 157.0, 1.0][i] } else { g.int(500) }).collect();
            // K x0 and K^T x0 times 2^(500 - 1074), exact and normal numbers
            let b = real(n, 1, |i, _| two((0..n).map(|j| k[i * n + j] * x0[j]).sum(), -574));
            let d = real(n, 1, |i, _| two((0..n).map(|j| k[j * n + i] * x0[j]).sum(), -574));
            let up = |b: &Mat<f64>| map(b, |x| x * two(1.0, 600));
            for x in [c.solve(&up(&b), &never), c.qr().solve_basic(n, &up(&b), &never), c.solve_adjoint(&up(&d), &never)] {
                let x: Vec<f64> = x.unwrap().x.data().iter().map(|x| x / two(1.0, 600) / 5e-324).collect();
                assert_eq!(x, x0, "{k:?}");
            }
        }
    }
}
/// A column of C goes down from 2^1001 on, not from just over 2^1000 (SPEC.md, "Scale"). Seen from outside: to about 2^960, and then what is under 2^-1033 beside it is lost.
#[test]
fn where_scaling_begins() {
    // (no columns, so Q = I, and C is only scaled and brought back)
    let f = qr_pivoted(&Mat::<f64>::new(2, 0, vec![]).unwrap(), &never).unwrap();
    let under = f64::from_bits(two(1.0, 1001).to_bits() - 1);
    for (big, small) in [(two(1.0, 1000), 5e-324), (two(1.5, 1000), 5e-324), (under, 5e-324), (two(1.0, 1001), 0.0)] {
        let c = f.apply(false, &Mat::new(2, 1, vec![big, 5e-324]).unwrap(), &never).unwrap();
        assert_eq!(c.data(), [big, small]);
    }
}
