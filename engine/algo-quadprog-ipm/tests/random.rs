//! Random problems with a known answer, and random garbage.
mod common;
use common::*;
use qp_ipm::{solve, Csc, Options, Problem, Status};

/// Work for the first quarter of `count` seeds on five threads, for all of them if the environment variable QP_IPM_FULL is set (the
/// counts of RESULTS.md); adds up the numbers returned.
fn side_by_side<const K: usize>(count: u64, f: impl Fn(u64) -> [usize; K] + Sync) -> [usize; K] {
    let count = if std::env::var_os("QP_IPM_FULL").is_some() { count } else { count.div_ceil(4) };
    let mut total = [0; K];
    std::thread::scope(|sc| {
        let f = &f;
        let hs: Vec<_> = (0..5).map(|t| sc.spawn(move || (t..count).step_by(5).map(f).fold([0; K], |mut a, b| { a.iter_mut().zip(b).for_each(|(x, y)| *x += y); a }))).collect();
        for h in hs {
            total.iter_mut().zip(h.join().unwrap()).for_each(|(x, y)| *x += y);
        }
    });
    total
}

struct Built {
    pr: Problem,
    f: f64,
}

/// P = B'B with B of rank k, integers; x, y, z chosen first, then q, the sides and the bounds so that they satisfy the conditions.
fn built(r: &mut Rng, big: usize) -> Built {
    let n = 1 + r.below(big);
    let m = r.below(big);
    let k = [0, 1 + n / 3, n, n + 2][r.below(4)];
    let dens = [0.1, 0.3, 1.0][r.below(3)];
    let b: Vec<f64> = (0..k * n).map(|_| if r.unit() < dens { r.int(3) } else { 0.0 }).collect();
    let av: Vec<f64> = (0..m * n).map(|_| if r.unit() < dens { r.int(4) } else { 0.0 }).collect();
    let p = |i: usize, j: usize| (0..k).map(|t| b[t * n + i] * b[t * n + j]).sum::<f64>();
    let x: Vec<f64> = (0..n).map(|_| r.int(5)).collect();
    let mut side = |v: f64, free: bool| -> (f64, f64, f64) {
        // (low, high, multiplier)
        let far = 1.0 + r.int(4).abs();
        match r.below(if free { 7 } else { 6 }) {
            0 => (v, INF, 1.0 + r.int(3).abs()),
            1 => (-INF, v, -1.0 - r.int(3).abs()),
            2 => (v, v + far, 0.0), // degenerate: active, multiplier 0
            3 => (v - far, v + far, 0.0),
            4 => (v, v, r.int(3)),
            5 => (v - far, INF, 0.0),
            _ => (-INF, INF, 0.0),
        }
    };
    let rows: Vec<_> = (0..m).map(|i| side((0..n).map(|j| av[i * n + j] * x[j]).sum(), false)).collect();
    let cols: Vec<_> = x.iter().map(|&v| side(v, true)).collect();
    let q: Vec<f64> = (0..n)
        .map(|j| cols[j].2 + (0..m).map(|i| av[i * n + j] * rows[i].2).sum::<f64>() - (0..n).map(|i| p(i, j) * x[i]).sum::<f64>())
        .collect();
    let f = (0..n).map(|i| x[i] * (q[i] + 0.5 * (0..n).map(|j| p(i, j) * x[j]).sum::<f64>())).sum();
    let part = |v: &[(f64, f64, f64)], k: usize| v.iter().map(|t| if k == 0 { t.0 } else { t.1 }).collect::<Vec<f64>>();
    let pr = Problem { p: csc(n, n, |i, j| if i <= j { p(i, j) } else { 0.0 }), q, a: csc(m, n, |i, j| av[i * n + j]), rl: part(&rows, 0), ru: part(&rows, 1), l: part(&cols, 0), u: part(&cols, 1) };
    Built { pr, f }
}

#[test]
fn from_a_chosen_solution() {
    let [ok, no] = side_by_side(6000, |seed| {
        let b = built(&mut Rng(seed), if seed % 10 == 0 { 80 } else { 14 });
        let s = solve(&b.pr, &Options::default()).unwrap();
        judge(&b.pr, &s, 1e-8).unwrap_or_else(|e| panic!("seed {seed}: {e:?}"));
        if s.status == Status::Optimal {
            assert!((s.objective - b.f).abs() <= 1e-5 * (1.0 + b.f.abs()), "seed {seed}: {} {}", s.objective, b.f);
            [1, 0]
        } else {
            assert_eq!(s.status, Status::Numerical, "seed {seed}");
            println!("seed {seed} {:?} n {} m {}", s.status, b.pr.q.len(), b.pr.rl.len());
            [0, 1]
        }
    });
    println!("chosen solution: {ok} optimal, {no} without an answer");
    assert!(no <= 3);
}

#[test]
fn equations_only() {
    // P = I + B'B, rows of full rank: one linear system, solved here by elimination with row exchanges
    side_by_side(200, |seed| {
        let mut r = Rng(seed + 77);
        let n = 2 + r.below(20);
        let m = r.below(n);
        let k = n + m;
        let b: Vec<f64> = (0..n * n).map(|_| r.unit() - 0.5).collect();
        let a: Vec<f64> = (0..m * n).map(|_| r.unit() - 0.5).collect();
        let p = |i: usize, j: usize| (i == j) as u8 as f64 + (0..n).map(|t| b[t * n + i] * b[t * n + j]).sum::<f64>();
        let q: Vec<f64> = (0..n).map(|_| r.unit() - 0.5).collect();
        let c: Vec<f64> = (0..m).map(|_| r.unit() - 0.5).collect();
        let mut g: Vec<Vec<f64>> = (0..k)
            .map(|i| (0..=k).map(|j| match (i < n, j < n) {
                _ if j == k => if i < n { -q[i] } else { c[i - n] },
                (true, true) => p(i, j),
                (true, false) => a[(j - n) * n + i],
                (false, true) => a[(i - n) * n + j],
                _ => 0.0,
            }).collect())
            .collect();
        for t in 0..k {
            let best = (t..k).max_by(|&x, &y| g[x][t].abs().total_cmp(&g[y][t].abs())).unwrap();
            g.swap(t, best);
            for i in 0..k {
                if i != t {
                    let f = g[i][t] / g[t][t];
                    for j in t..=k {
                        g[i][j] -= f * g[t][j];
                    }
                }
            }
        }
        let pr = Problem { p: csc(n, n, p), q, a: csc(m, n, |i, j| a[i * n + j]), rl: c.clone(), ru: c, l: vec![-INF; n], u: vec![INF; n] };
        let s = solve(&pr, &Options::default()).unwrap();
        judge(&pr, &s, 1e-8).unwrap();
        assert_eq!(s.status, Status::Optimal);
        for i in 0..n {
            assert!((s.x[i] - g[i][k] / g[i][i]).abs() < 1e-6, "seed {seed}");
        }
        [1]
    });
}

#[test]
fn infeasible_and_unbounded() {
    let [inf, unb, weak_inf, weak_unb, no] = side_by_side(2000, |seed| {
        let mut r = Rng(seed + 1_000_003);
        let mut pr = built(&mut r, 20).pr;
        let (n, m) = (pr.q.len(), pr.rl.len());
        let want = if seed % 2 == 0 && m > 0 {
            // one more row, against the sum of rows 1.. with positive weights
            let w: Vec<f64> = (0..m).map(|i| if pr.rl[i].is_finite() { r.int(2).abs() } else { -r.int(2).abs() }).collect();
            let mut top = 0.0;
            for i in 0..m {
                top += if w[i] != 0.0 { w[i] * if w[i] > 0.0 { pr.rl[i] } else { pr.ru[i] } } else { 0.0 };
            }
            // sum w a x >= top holds; ask for <= top - 1
            let old = pr.a.clone();
            let mut a = Csc { nrows: m + 1, ncols: n, colptr: vec![0], rowind: vec![], values: vec![] };
            for j in 0..n {
                let mut s = 0.0;
                for k in old.colptr[j]..old.colptr[j + 1] {
                    a.rowind.push(old.rowind[k]);
                    a.values.push(old.values[k]);
                    s += w[old.rowind[k]] * old.values[k];
                }
                a.rowind.push(m);
                a.values.push(s);
                a.colptr.push(a.rowind.len());
            }
            pr.a = a;
            pr.rl.push(-INF);
            pr.ru.push(top - 1.0);
            Status::PrimalInfeasible
        } else {
            // one more variable that P doesn't see and that only loosens the rows
            pr.p.nrows += 1;
            pr.p.ncols += 1;
            pr.p.colptr.push(pr.p.rowind.len());
            pr.a.ncols += 1;
            for i in 0..m {
                let v = match (pr.rl[i].is_finite(), pr.ru[i].is_finite()) {
                    (true, false) => r.int(2).abs(),
                    (false, true) => -r.int(2).abs(),
                    _ => 0.0,
                };
                if v != 0.0 {
                    pr.a.rowind.push(i);
                    pr.a.values.push(v);
                }
            }
            pr.a.colptr.push(pr.a.rowind.len());
            pr.q.push(-1.0 - r.unit());
            pr.l.push(0.0);
            pr.u.push(INF);
            Status::DualInfeasible
        };
        let s = solve(&pr, &Options::default()).unwrap();
        judge(&pr, &s, 1e-8).unwrap_or_else(|e| panic!("seed {seed}: {e:?}"));
        let weak = if want == Status::PrimalInfeasible { Status::InfeasibleWithin } else { Status::NearUnbounded };
        if s.status == want {
            return if want == Status::PrimalInfeasible { [1, 0, 0, 0, 0] } else { [0, 1, 0, 0, 0] };
        }
        if s.status == weak {
            return if want == Status::PrimalInfeasible { [0, 0, 1, 0, 0] } else { [0, 0, 0, 1, 0] };
        }
        assert!(matches!(s.status, Status::Numerical | Status::IterationLimit), "seed {seed}: {:?}, expected {want:?}", s.status);
        println!("seed {seed} {want:?}: {:?}", s.status);
        [0, 0, 0, 0, 1]
    });
    println!("{inf} infeasible, {unb} unbounded; weaker {weak_inf}, {weak_unb}; {no} without an answer");
    assert!(no <= 3);
}

/// P = B'B, rounded, with P d = 0 only before the rounding: what stops the fall is far out and made of rounding errors, no optimum.
#[test]
fn unbounded_but_for_the_rounding() {
    let [exact, near] = side_by_side(300, |seed| {
        let mut r = Rng(seed + 31337);
        let (n, k) = (4 + r.below(30), 2 + r.below(8));
        let d: Vec<f64> = (0..n).map(|j| if j == 0 { 1.0 } else if r.unit() < 0.5 { r.unit() } else { 0.0 }).collect();
        let mut b: Vec<Vec<f64>> = (0..k).map(|_| (0..n).map(|_| r.unit() - 0.5).collect()).collect();
        let dot = |v: &[f64]| v.iter().zip(&d).map(|(a, b)| a * b).sum::<f64>();
        for v in &mut b {
            v[0] -= dot(v);
        }
        let mut q: Vec<f64> = (0..n).map(|_| r.unit() - 0.5).collect();
        q[0] -= dot(&q) + 1.0;
        let p = |i: usize, j: usize| b.iter().map(|v| v[i.min(j)] * v[i.max(j)]).sum::<f64>();
        let pr = Problem { p: csc(n, n, p), q, a: zeros(0, n), rl: vec![], ru: vec![], l: vec![0.0; n], u: vec![INF; n] };
        let s = solve(&pr, &Options::default()).unwrap();
        judge(&pr, &s, 1e-8).unwrap_or_else(|e| panic!("seed {seed}: {e:?}"));
        match s.status {
            Status::DualInfeasible => [1, 0],
            Status::NearUnbounded => [0, 1],
            t => panic!("seed {seed}: {t:?}"),
        }
    });
    println!("unbounded but for the rounding: {exact} exact, {near} near");
}

#[test]
fn indefinite() {
    // P = Q diag(d) Q' with Q a product of reflections and one eigenvalue -e
    side_by_side(600, |seed| {
        let mut r = Rng(seed + 9);
        let n = 2 + r.below(12);
        let e = [1.0, 1e-3, 1e-6][seed as usize % 3];
        let mut p: Vec<Vec<f64>> = (0..n).map(|i| (0..n).map(|j| if i != j { 0.0 } else if i == 0 { -e } else { r.unit() }).collect()).collect();
        for _ in 0..3 {
            let v: Vec<f64> = (0..n).map(|_| r.unit() - 0.5).collect();
            let s: f64 = v.iter().map(|t| t * t).sum();
            for _ in 0..2 {
                p = (0..n).map(|j| { let c: f64 = (0..n).map(|i| v[i] * p[i][j]).sum(); (0..n).map(|i| p[i][j] - 2.0 * c / s * v[i]).collect() }).collect();
            }
        }
        let sym = |i: usize, j: usize| 0.5 * (p[i][j] + p[j][i]);
        let pr = Problem { p: csc(n, n, sym), q: vec![0.0; n], a: zeros(0, n), rl: vec![], ru: vec![], l: vec![-1.0; n], u: vec![1.0; n] };
        let s = solve(&pr, &Options::default()).unwrap();
        judge(&pr, &s, 1e-8).unwrap();
        assert_eq!(s.status, Status::NotConvex, "seed {seed}");
        [1]
    });
}

/// Entries 10^-r to 10^r: no wrong answer, no panic, no endless run.
#[test]
fn magnitudes() {
    for range in [3.0, 8.0, 40.0, 140.0] {
        let [answers, none] = side_by_side(1500, |seed| {
            let mut r = Rng(seed + 31);
            let mut pr = built(&mut r, 8).pr;
            let mut blow = |v: &mut f64| *v *= 10f64.powf(range * (2.0 * r.unit() - 1.0));
            // the units of the variables and the rows, so that P stays semidefinite, and single entries of A and q
            let d: Vec<f64> = (0..pr.q.len()).map(|_| { let mut t = 1.0; blow(&mut t); t.sqrt() }).collect();
            for j in 0..d.len() {
                for k in pr.p.colptr[j]..pr.p.colptr[j + 1] {
                    pr.p.values[k] *= d[j] * d[pr.p.rowind[k]];
                }
            }
            pr.a.values.iter_mut().chain(&mut pr.q).for_each(&mut blow);
            if pr.p.values.iter().chain(&pr.a.values).chain(&pr.q).any(|v| !v.is_finite()) {
                return [0, 0];
            }
            let s = solve(&pr, &Options::default()).unwrap();
            // the scaling of P is not exact, so a true "not convex" is possible
            judge(&pr, &s, 1e-8).unwrap_or_else(|e| panic!("range {range} seed {seed}: {:?} {e:?}", s.status));
            if matches!(s.status, Status::Numerical | Status::IterationLimit) { [0, 1] } else { [1, 0] }
        });
        println!("10^{range}: {answers} answers, {none} without");
    }
}

/// Any bit pattern, broken structure: an error or an answer that passes, never a panic.
#[test]
fn garbage() {
    let [errors, runs] = side_by_side(20000, |seed| {
        let mut r = Rng(seed + 123);
        let mut pr = built(&mut r, 6).pr;
        let wild = |r: &mut Rng| match r.below(6) {
            0 => f64::from_bits(r.next() << 31 ^ r.next()),
            1 => [0.0, -0.0, f64::NAN, INF, -INF, f64::MAX, f64::MIN_POSITIVE, 5e-324, 1e308, -1e308, 1e150, -1e-150][r.below(12)],
            _ => r.int(3),
        };
        for _ in 0..1 + r.below(4) {
            let (which, v) = (r.below(9), wild(&mut r));
            let at = r.next() as usize;
            let spots: &mut Vec<f64> = match which {
                0 => &mut pr.p.values,
                1 => &mut pr.a.values,
                2 => &mut pr.q,
                3 => &mut pr.rl,
                4 => &mut pr.ru,
                5 => &mut pr.l,
                6 => &mut pr.u,
                _ => {
                    let c = if which == 7 { &mut pr.p } else { &mut pr.a };
                    if r.below(4) == 0 {
                        let ix = if r.below(2) == 0 { &mut c.colptr } else { &mut c.rowind };
                        if !ix.is_empty() {
                            let k = at % ix.len();
                            ix[k] = [0, 1, 2, usize::MAX, 1 << 40][r.below(5)];
                        }
                    }
                    continue;
                }
            };
            if !spots.is_empty() {
                let k = at % spots.len();
                spots[k] = v;
            }
        }
        let tol = [1e-8, 1e-12, 1e-2][r.below(3)];
        match solve(&pr, &Options { tol, ..Options::default() }) {
            Err(_) => [1, 0],
            Ok(s) => {
                judge(&pr, &s, tol).unwrap_or_else(|e| panic!("seed {seed} tol {tol:e}: {:?} {e:?}", s.status));
                [0, 1]
            }
        }
    });
    println!("garbage: {errors} errors, {runs} runs");
}

/// A larger sparse problem: the solution is known, the factor is not trivial.
#[test]
fn sparse_grid() {
    // obstacle problem on a k x k grid: min x'Lx/2 - h sum x, x <= 1
    let k = 60;
    let n = k * k;
    let mut p = Csc { nrows: n, ncols: n, colptr: vec![0], rowind: vec![], values: vec![] };
    for j in 0..n {
        for (i, v) in [(j.wrapping_sub(k), -1.0), (if j % k > 0 { j - 1 } else { usize::MAX }, -1.0), (j, 4.0)] {
            if i < n {
                p.rowind.push(i);
                p.values.push(v);
            }
        }
        p.colptr.push(p.rowind.len());
    }
    let pr = Problem { p, q: vec![-0.02; n], a: zeros(0, n), rl: vec![], ru: vec![], l: vec![-INF; n], u: vec![1.0; n] };
    let s = solve(&pr, &Options::default()).unwrap();
    judge(&pr, &s, 1e-8).unwrap();
    assert_eq!(s.status, Status::Optimal);
    // the grid's symmetry must survive
    for i in 0..k {
        for j in 0..k {
            assert!((s.x[i * k + j] - s.x[j * k + i]).abs() < 1e-5);
        }
    }
}

/// Every answer against the tolerance that was asked for.
#[test]
fn tolerances() {
    let [no, a, b, c, d] = side_by_side(800, |seed| {
        let pr = built(&mut Rng(seed + 555), 25).pr;
        let mut out = [0; 5];
        for (k, tol) in [1e-2, 1e-5, 1e-8, 1e-12].into_iter().enumerate() {
            let s = solve(&pr, &Options { tol, ..Options::default() }).unwrap();
            judge(&pr, &s, tol).unwrap_or_else(|e| panic!("seed {seed} tol {tol:e}: {e:?}"));
            if s.status == Status::Optimal { out[k + 1] = s.iterations } else { out[0] += 1 }
        }
        out
    });
    println!("iterations for 1e-2, 1e-5, 1e-8, 1e-12: {a} {b} {c} {d}, without an answer {no}");
    // not c < d: the coarser answer leaves more dual residuals that point to an infinite bound, and then a ray is looked for
    assert!(a < b && b < c && b < d && no <= 3);
}

/// The objective and each row in other units. Powers of two change nothing at all in rows; for the objective the 1 in
/// tol (1 + |objective|) stays, so the iteration may stop at another point, but not at another value.
#[test]
fn units() {
    let [ok, no] = side_by_side(1500, |seed| {
        let mut r = Rng(seed + 999);
        let b = built(&mut r, 14);
        let s = solve(&b.pr, &Options::default()).unwrap();
        let mut two = b.pr.clone();
        let row: Vec<f64> = (0..two.rl.len()).map(|_| r.int(60).exp2()).collect();
        for (i, v) in two.a.rowind.iter().zip(&mut two.a.values) {
            *v *= row[*i];
        }
        two.rl.iter_mut().zip(&row).for_each(|(v, t)| *v *= t);
        two.ru.iter_mut().zip(&row).for_each(|(v, t)| *v *= t);
        let t = solve(&two, &Options::default()).unwrap();
        judge(&two, &t, 1e-8).unwrap_or_else(|e| panic!("seed {seed}: {e:?}"));
        assert_eq!((s.status, &s.x), (t.status, &t.x), "seed {seed}");
        let mut out = [0, 0];
        for c in [1e-12, 1e12, r.int(100).exp2()] {
            let mut ten = b.pr.clone();
            ten.p.values.iter_mut().chain(&mut ten.q).for_each(|v| *v *= c);
            let t = solve(&ten, &Options::default()).unwrap();
            judge(&ten, &t, 1e-8).unwrap_or_else(|e| panic!("seed {seed}: {e:?}"));
            if t.status != Status::Optimal {
                out[1] += 1;
                continue;
            }
            assert!((t.objective / c - b.f).abs() <= 1e-6 * (1.0 + b.f.abs()), "seed {seed}: {} {}", t.objective / c, b.f);
            out[0] += 1;
        }
        out
    });
    println!("other units: {ok} optimal, {no} without an answer");
    assert!(no <= 3);
}

/// Each variable in its own unit, 10^-4 to 10^4: SPEC.md gives variables that are tiny a coarse tolerance, but the value found is the same.
#[test]
fn units_of_the_variables() {
    let [ok, no] = side_by_side(3000, |seed| {
        let mut r = Rng(seed + 2024);
        let b = built(&mut r, 9);
        let mut pr = b.pr.clone();
        let c: Vec<f64> = (0..pr.q.len()).map(|_| 10f64.powi(r.int(4) as i32)).collect();
        for j in 0..c.len() {
            for k in pr.p.colptr[j]..pr.p.colptr[j + 1] {
                pr.p.values[k] *= c[j] * c[pr.p.rowind[k]];
            }
            for k in pr.a.colptr[j]..pr.a.colptr[j + 1] {
                pr.a.values[k] *= c[j];
            }
            pr.q[j] *= c[j];
            pr.l[j] /= c[j];
            pr.u[j] /= c[j];
        }
        let s = solve(&pr, &Options::default()).unwrap();
        judge(&pr, &s, 1e-8).unwrap_or_else(|e| panic!("seed {seed}: {e:?}"));
        if s.status != Status::Optimal {
            return [0, 1];
        }
        assert!((s.objective - b.f).abs() <= 1e-5 * (1.0 + b.f.abs()), "seed {seed}: {} {}", s.objective, b.f);
        [1, 0]
    });
    println!("variables in other units: {ok} optimal, {no} without an answer");
    assert!(no <= 12);
}

/// The variables start at time stamps, one row has large numbers, the columns have mixed units: the same optimum as at 0.
#[test]
fn offsets_and_heavy_rows() {
    for (t, most) in [(1e6, 3), (1e8, 3), (1.7e9, 20), (1.7e12, 80)] {
        let [ok, no] = side_by_side(1500, |seed| {
            let mut r = Rng(seed + 4242);
            let b = built(&mut r, 9);
            let (n, m) = (b.pr.q.len(), b.pr.rl.len());
            let mut pr = b.pr.clone();
            // x = x' + t or x' - t for the variables with a bound, away from 0; integers throughout
            let c: Vec<f64> = (0..n).map(|j| if pr.l[j] > -INF { t } else if pr.u[j] < INF { -t } else { 0.0 }).collect();
            for j in 0..n {
                for k in b.pr.p.colptr[j]..b.pr.p.colptr[j + 1] {
                    let (i, v) = (b.pr.p.rowind[k], b.pr.p.values[k]);
                    pr.q[j] -= v * c[i];
                    if i != j {
                        pr.q[i] -= v * c[j];
                    }
                }
                for k in b.pr.a.colptr[j]..b.pr.a.colptr[j + 1] {
                    let (i, v) = (b.pr.a.rowind[k], b.pr.a.values[k]);
                    pr.rl[i] += v * c[j];
                    pr.ru[i] += v * c[j];
                }
                pr.l[j] += c[j];
                pr.u[j] += c[j];
            }
            // one more variable, in a block of its own, fixed at 1000 t by a row with large numbers
            pr.p.nrows += 1;
            pr.p.ncols += 1;
            pr.p.colptr.push(pr.p.rowind.len());
            pr.q.push(0.0);
            pr.l.push(-INF);
            pr.u.push(INF);
            pr.a.nrows += 1;
            pr.a.ncols += 1;
            pr.a.rowind.push(m);
            pr.a.values.push(1e6);
            pr.a.colptr.push(pr.a.rowind.len());
            pr.rl.push(1e9 * t);
            pr.ru.push(1e9 * t);
            let s = solve(&pr, &Options::default()).unwrap();
            judge(&pr, &s, 1e-8).unwrap_or_else(|e| panic!("t {t} seed {seed}: {:?} {e:?}", s.status));
            if s.status != Status::Optimal {
                assert!(matches!(s.status, Status::Numerical | Status::IterationLimit), "t {t} seed {seed}: {:?}", s.status);
                return [0, 1];
            }
            // the original problem at x - c, exactly
            let x: Vec<f64> = (0..n).map(|j| s.x[j] - c[j]).collect();
            let at = data(&b.pr).numbers(&x, &vec![0.0; m], &vec![0.0; n]).unwrap();
            // what the spacing of f64 near t costs
            let ulp = 2e-16 * t;
            assert!(at.primal <= 1e-6 + 300.0 * ulp, "t {t} seed {seed}: {}", at.primal);
            assert!((at.objective - b.f).abs() <= (1e-6 + 1000.0 * ulp) * (1.0 + b.f.abs()), "t {t} seed {seed}: {} {}", at.objective, b.f);
            [1, 0]
        });
        println!("offset {t:e}: {ok} optimal, {no} without an answer");
        assert!(no <= most, "{no}");
    }
}

/// P = B'B of low rank, a cost of 2^-1 to 2^-14 along the directions that P does not see, some variables without bounds, the others
/// at offsets up to 10^9: the exact optimum is known.
#[test]
fn weak_costs() {
    for (t, most) in [(1e2, 0), (1e4, 0), (1e6, 3), (1e9, 5)] {
        let [ok, no] = side_by_side(1500, |seed| {
            let mut r = Rng(seed + 90210);
            let (n, e) = (2 + r.below(5), 1 + r.below(14) as i32);
            let k = 1 + r.below(n - 1);
            let b: Vec<f64> = (0..k * n).map(|_| r.int(4)).collect();
            let p = |i: usize, j: usize| (0..k).map(|h| b[h * n + i] * b[h * n + j]).sum::<f64>();
            let c = (r.unit() * t).round();
            let x: Vec<f64> = (0..n).map(|_| c + r.int(5)).collect();
            // (bounds, multiplier in units of 2^-e)
            let cols: Vec<(f64, f64, f64)> = x.iter().map(|&v| match r.below(4) {
                0 => (v, INF, 1.0 + r.int(3).abs()),
                1 => (-INF, v, -1.0 - r.int(3).abs()),
                2 => (v - 1.0 - r.int(4).abs(), INF, 0.0),
                _ => (-INF, INF, 0.0),
            }).collect();
            let weak = 0.5f64.powi(e);
            let px: Vec<f64> = (0..n).map(|i| (0..n).map(|j| p(i, j) * x[j]).sum()).collect();
            let q: Vec<f64> = (0..n).map(|j| cols[j].2 * weak - px[j]).collect();
            // f = z'x - x'Px / 2, in integers
            let twice: i128 = (0..n).map(|j| x[j] as i128 * ((cols[j].2 as i128) * 2 - ((px[j] as i128) << e))).sum();
            let f = twice as f64 * 0.5 * weak;
            let pr = Problem { p: csc(n, n, |i, j| if i <= j { p(i, j) } else { 0.0 }), q, a: zeros(0, n), rl: vec![], ru: vec![], l: cols.iter().map(|c| c.0).collect(), u: cols.iter().map(|c| c.1).collect() };
            let s = solve(&pr, &Options::default()).unwrap();
            judge(&pr, &s, 1e-8).unwrap_or_else(|e| panic!("{t:e} seed {seed}: {e:?}"));
            if s.status != Status::Optimal {
                assert!(matches!(s.status, Status::Numerical | Status::IterationLimit), "{t:e} seed {seed}: {:?}", s.status);
                return [0, 1];
            }
            assert!((s.objective - f).abs() <= 1e-6 * (1.0 + f.abs()), "{t:e} seed {seed}: {} {f}", s.objective);
            [1, 0]
        });
        println!("weak costs, offset {t:e}: {ok} optimal, {no} without an answer");
        assert!(no <= most, "{no}");
    }
}
