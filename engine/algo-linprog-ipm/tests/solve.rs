//! The programs named in entry.json, the statuses, the errors, and input meant to break the solver.
//! Answers are judged by `judge` below, written here from the definitions and not from src/.
use sagebrush_lp_ipm::*;
use std::cell::Cell;

const INF: f64 = f64::INFINITY;

fn lp(a: &[&[f64]], n: usize, c: &[f64], rows: &[(f64, f64)], cols: &[(f64, f64)]) -> Lp {
    let (mut ptr, mut row, mut val) = (vec![0], vec![], vec![]);
    for j in 0..n {
        for (i, r) in a.iter().enumerate() {
            if r[j] != 0.0 {
                row.push(i);
                val.push(r[j]);
            }
        }
        ptr.push(row.len());
    }
    let (rl, ru) = rows.iter().copied().unzip();
    let (l, u) = cols.iter().copied().unzip();
    Lp { m: a.len(), n, ptr, row, val, c: c.to_vec(), rl, ru, l, u }
}

fn run(p: &Lp) -> Solution {
    solve(p, &Options::default(), &|| false).expect("an answer")
}

fn norm(v: impl Iterator<Item = f64>) -> f64 {
    v.map(|t| t * t).sum::<f64>().sqrt()
}

/// Check what the status claims, from the program alone.
fn judge(p: &Lp, s: &Solution) {
    assert_eq!((s.x.len(), s.y.len(), s.z.len()), (p.n, p.m, p.n));
    assert!((0..p.n).all(|j| p.l[j] <= s.x[j] && s.x[j] <= p.u[j]), "x in its bounds");
    let part = |v: f64, lo: f64, hi: f64| if v == 0.0 { 0.0 } else if v > 0.0 { v * lo } else { v * hi };
    let ay = |y: &[f64], j: usize| (p.ptr[j]..p.ptr[j + 1]).map(|t| p.val[t] * y[p.row[t]]).sum::<f64>();
    let ax = |x: &[f64]| {
        let mut r = vec![0.0; p.m];
        (0..p.n).for_each(|j| (p.ptr[j]..p.ptr[j + 1]).for_each(|t| r[p.row[t]] += p.val[t] * x[j]));
        r
    };
    match s.status {
        Status::Optimal => {
            let r = ax(&s.x);
            let nb = norm((0..p.m).map(|i| p.rl[i].abs().min(p.ru[i].abs())).filter(|v| v.is_finite()));
            let viol = norm((0..p.m).map(|i| (p.rl[i] - r[i]).max(r[i] - p.ru[i]).max(0.0)));
            assert!(viol <= 1.1e-8 * (1.0 + nb), "primal residual {viol:e}");
            let mut wrong = vec![];
            let mut dual = 0.0;
            let mut add = |v: f64, lo: f64, hi: f64| {
                let t = part(v, lo, hi);
                if t.is_finite() { dual += t } else { wrong.push(v) }
            };
            (0..p.m).for_each(|i| add(s.y[i], p.rl[i], p.ru[i]));
            for j in 0..p.n {
                let z = p.c[j] - ay(&s.y, j);
                assert!((z - s.z[j]).abs() <= 1e-9 * (1.0 + z.abs()), "z = c - A'y");
                add(s.z[j], p.l[j], p.u[j]);
            }
            assert!(norm(wrong.into_iter()) <= 1.1e-8 * (1.0 + norm(p.c.iter().copied())), "signs of y and z");
            let primal: f64 = (0..p.n).map(|j| p.c[j] * s.x[j]).sum();
            assert!((primal - dual).abs() <= 1.1e-8 * (1.0 + primal.abs()), "gap {primal:e} {dual:e}");
            assert!((primal - s.measures.primal).abs() <= 1e-9 * (1.0 + primal.abs()));
        }
        Status::PrimalInfeasible => {
            let y = &s.certificate;
            let (mut value, mut wrong) = (0.0, 0.0);
            (0..p.m).for_each(|i| value += part(y[i], p.rl[i], p.ru[i]));
            for j in 0..p.n {
                let z = -ay(y, j);
                let t = part(z, p.l[j], p.u[j]);
                if t.is_finite() { value += t } else { wrong += z.abs() }
            }
            assert!(value.is_finite() && value > 0.0 && wrong <= 1.1e-8 * value, "Farkas {value:e} {wrong:e}");
        }
        Status::DualInfeasible => {
            let d = &s.certificate;
            let bad = |v: f64, lo: f64, hi: f64| if (v < 0.0 && lo > -INF) || (v > 0.0 && hi < INF) { v.abs() } else { 0.0 };
            let value: f64 = -(0..p.n).map(|j| p.c[j] * d[j]).sum::<f64>();
            assert!((0..p.n).all(|j| bad(d[j], p.l[j], p.u[j]) == 0.0));
            let wrong: f64 = ax(d).iter().enumerate().map(|(i, &v)| bad(v, p.rl[i], p.ru[i])).sum();
            assert!(value > 0.0 && wrong <= 1.1e-8 * value, "ray {value:e} {wrong:e}");
        }
        Status::Numerical => {}
    }
}

fn optimum(p: &Lp, want: f64) -> Solution {
    let s = run(p);
    assert_eq!(s.status, Status::Optimal, "{:?}", s.measures);
    judge(p, &s);
    assert!((s.measures.primal - want).abs() <= 1e-7 * (1.0 + want.abs()), "{} for {want}", s.measures.primal);
    s
}

fn status(p: &Lp, want: Status) -> Solution {
    let s = run(p);
    assert_eq!(s.status, want, "{:?}", s.measures);
    judge(p, &s);
    s
}

const POS: (f64, f64) = (0.0, INF);
const FREE: (f64, f64) = (-INF, INF);

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }
    fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }
}

#[test]
fn whole_face_optimal_gives_its_centre() {
    let s = optimum(&lp(&[&[1.0, 1.0]], 2, &[1.0, 1.0], &[(1.0, 1.0)], &[POS, POS]), 1.0);
    assert!((s.x[0] - 0.5).abs() < 1e-6 && (s.x[1] - 0.5).abs() < 1e-6, "{:?}", s.x);
}

#[test]
fn signs_of_the_multipliers() {
    // min x + 2y, x + y >= 3, x <= 1: y presses on rl (> 0), z_x on u (< 0)
    let s = optimum(&lp(&[&[1.0, 1.0]], 2, &[1.0, 2.0], &[(3.0, INF)], &[(0.0, 1.0), POS]), 5.0);
    assert!((s.y[0] - 2.0).abs() < 1e-6 && (s.z[0] + 1.0).abs() < 1e-6 && s.z[1].abs() < 1e-6);
    // max x + y, x + y <= 3
    let s = optimum(&lp(&[&[1.0, 1.0]], 2, &[-1.0, -1.0], &[(-INF, 3.0)], &[POS, POS]), -3.0);
    assert!((s.y[0] + 1.0).abs() < 1e-6);
}

#[test]
fn free_variables_ranges_and_boxes() {
    optimum(&lp(&[&[1.0, 1.0], &[1.0, -1.0]], 2, &[1.0, 0.0], &[(2.0, 2.0), (-4.0, 6.0)], &[FREE, FREE]), -1.0);
    // only equations and free variables: no complementarity at all
    optimum(&lp(&[&[2.0, 1.0], &[1.0, 3.0]], 2, &[3.0, 4.0], &[(3.0, 3.0), (4.0, 4.0)], &[FREE, FREE]), 7.0);
    optimum(&lp(&[&[1.0, 2.0, 3.0]], 3, &[1.0, -1.0, 0.0], &[(-1.0, 4.0)], &[(-2.0, 5.0), (-1.0, 1.0), (-7.0, 7.0)]), -3.0);
}

#[test]
fn transportation_problems() {
    // supplies 1..a, cost |i - j|: checked by the dual side of `judge`
    for (a, b) in [(1, 1), (3, 4), (7, 5), (12, 12)] {
        let (m, n) = (a + b, a * b);
        let mut p = Lp { m, n, ptr: vec![0], ..Lp::default() };
        let mut g = Rng(7 + a as u64);
        p.rl = vec![0.0; m];
        for i in 0..a {
            for j in 0..b {
                p.row.extend([i, a + j]);
                p.val.extend([1.0, 1.0]);
                p.ptr.push(p.row.len());
                p.c.push(1.0 + (i as f64 - j as f64).abs());
                let t = g.below(9) as f64;
                p.rl[i] += t;
                p.rl[a + j] += t;
            }
        }
        p.ru = p.rl.clone();
        p.l = vec![0.0; n];
        p.u = vec![INF; n];
        status(&p, Status::Optimal);
    }
}

/// A program made from a chosen strictly complementary pair; returns it with its optimum.
fn planted(g: &mut Rng, m: usize, n: usize, per_col: usize, dense: usize) -> (Lp, f64) {
    let mut p = Lp { m, n, ptr: vec![0], ..Lp::default() };
    for j in 0..n {
        let mut rows: Vec<usize> = if j < dense { (0..m).collect() } else { (0..per_col).map(|_| g.below(m)).collect() };
        rows.sort_unstable();
        rows.dedup();
        for i in rows {
            p.row.push(i);
            p.val.push((1.0 + g.below(9) as f64) * if g.below(2) == 0 { -1.0 } else { 1.0 });
        }
        p.ptr.push(p.row.len());
    }
    let x: Vec<f64> = (0..n).map(|_| g.below(21) as f64 - 10.0).collect();
    let mut ax = vec![0.0; m];
    (0..n).for_each(|j| (p.ptr[j]..p.ptr[j + 1]).for_each(|t| ax[p.row[t]] += p.val[t] * x[j]));
    let mut side = |v: f64| {
        let t = 1.0 + g.below(5) as f64;
        match g.below(4) {
            0 => (t, v, if g.below(2) == 0 { INF } else { v + t }),
            1 => (-t, if g.below(2) == 0 { -INF } else { v - t }, v),
            2 => (0.0, v - t, v + t),
            _ => (0.0, -INF, INF),
        }
    };
    let (mut y, mut value) = (vec![], 0.0);
    for v in ax {
        let (d, lo, hi) = side(v);
        y.push(d);
        p.rl.push(lo);
        p.ru.push(hi);
    }
    for j in 0..n {
        let (d, lo, hi) = side(x[j]);
        p.l.push(lo);
        p.u.push(hi);
        p.c.push(d + (p.ptr[j]..p.ptr[j + 1]).map(|t| p.val[t] * y[p.row[t]]).sum::<f64>());
        value += p.c[j] * x[j];
    }
    (p, value)
}

#[test]
fn planted_optima() {
    let mut g = Rng(1);
    for k in 0..60 {
        let (m, n) = (1 + g.below(30), 1 + g.below(60));
        let (p, v) = planted(&mut g, m, n, 1 + k % 4, 0);
        optimum(&p, v);
    }
    let (p, v) = planted(&mut g, 600, 1500, 3, 0);
    optimum(&p, v);
}

#[test]
fn dense_columns_are_handled_apart() {
    // 400 rows: columns above 10 sqrt(400) = 200 entries are dense
    let mut g = Rng(2);
    for dense in [1, 5] {
        let (p, v) = planted(&mut g, 400, 900, 2, dense);
        let s = optimum(&p, v);
        assert!(s.factor_entries < 400 * 401 / 4, "the factor stayed sparse: {}", s.factor_entries);
    }
}

#[test]
fn redundant_equations_and_empty_interior() {
    let r: &[f64] = &[1.0, 2.0, 1.0];
    optimum(&lp(&[r, r, &[2.0, 4.0, 2.0]], 3, &[1.0, 1.0, 3.0], &[(4.0, 4.0), (4.0, 4.0), (8.0, 8.0)], &[POS; 3]), 2.0);
    // x + y <= 0, x, y >= 0: one feasible point
    optimum(&lp(&[&[1.0, 1.0]], 2, &[-1.0, -2.0], &[(-INF, 0.0)], &[POS, POS]), 0.0);
    // x + y = 0
    optimum(&lp(&[&[1.0, 1.0]], 2, &[1.0, 1.0], &[(0.0, 0.0)], &[POS, POS]), 0.0);
}

#[test]
fn infeasible_and_unbounded() {
    status(&lp(&[&[1.0, 1.0], &[1.0, 1.0]], 2, &[1.0, 1.0], &[(-INF, 1.0), (2.0, INF)], &[POS, POS]), Status::PrimalInfeasible);
    status(&lp(&[&[1.0, -1.0], &[-1.0, 1.0]], 2, &[0.0, 0.0], &[(1.0, INF), (1.0, INF)], &[FREE, FREE]), Status::PrimalInfeasible);
    status(&lp(&[&[1.0]], 1, &[0.0], &[(5.0, INF)], &[(0.0, 1.0)]), Status::PrimalInfeasible);
    status(&lp(&[&[1.0, -1.0]], 2, &[-1.0, 0.0], &[(0.0, 0.0)], &[POS, POS]), Status::DualInfeasible);
    status(&lp(&[&[1.0, 1.0, 1.0]], 3, &[1.0, -1.0, 0.0], &[(2.0, 2.0)], &[POS, POS, FREE]), Status::DualInfeasible);
    // both infeasible: either certificate is right
    let s = run(&lp(&[&[1.0, -1.0], &[-1.0, 1.0]], 2, &[-1.0, -1.0], &[(1.0, INF), (1.0, INF)], &[POS, POS]));
    assert!(matches!(s.status, Status::PrimalInfeasible | Status::DualInfeasible));
}

#[test]
fn feasible_programs_that_look_infeasible() {
    // solutions of size 1e10, and a cost along a ray that is only nearly in the cone
    optimum(&lp(&[&[1e-10]], 1, &[1e-10], &[(1.0, 1.0)], &[FREE]), 1.0);
    let s = run(&lp(&[&[1.0, 1.0 - 1e-7]], 2, &[-1.0, 1.0], &[(-INF, 1.0)], &[POS, POS]));
    judge(&lp(&[&[1.0, 1.0 - 1e-7]], 2, &[-1.0, 1.0], &[(-INF, 1.0)], &[POS, POS]), &s);
    assert_eq!(s.status, Status::Optimal);
}

#[test]
fn nothing_to_solve() {
    let s = optimum(&Lp { ptr: vec![0], ..Lp::default() }, 0.0);
    assert!(s.x.is_empty());
    // no rows: every variable at the bound its cost asks for
    let s = optimum(&lp(&[], 3, &[1.0, -2.0, 0.0], &[], &[(-1.0, 5.0), (0.0, 4.0), FREE]), -9.0);
    assert!((s.x[0] + 1.0).abs() < 1e-6 && (s.x[1] - 4.0).abs() < 1e-6);
    status(&lp(&[], 1, &[1.0], &[], &[FREE]), Status::DualInfeasible);
    // no columns: rows of zeros
    optimum(&lp(&[&[], &[]], 0, &[], &[(0.0, 0.0), (-1.0, INF)], &[]), 0.0);
    status(&lp(&[&[]], 0, &[], &[(1.0, INF)], &[]), Status::PrimalInfeasible);
    // everything fixed: right, and wrong
    optimum(&lp(&[&[1.0, 1.0]], 2, &[1.0, 1.0], &[(3.0, 3.0)], &[(1.0, 1.0), (2.0, 2.0)]), 3.0);
    status(&lp(&[&[1.0, 1.0]], 2, &[1.0, 1.0], &[(4.0, 4.0)], &[(1.0, 1.0), (2.0, 2.0)]), Status::PrimalInfeasible);
    // free rows only
    optimum(&lp(&[&[1.0, 1.0]], 2, &[1.0, 1.0], &[FREE], &[POS, POS]), 0.0);
}

#[test]
fn errors() {
    let good = lp(&[&[1.0, 1.0]], 2, &[1.0, 1.0], &[(1.0, 1.0)], &[POS, POS]);
    let bad = |f: &dyn Fn(&mut Lp)| {
        let mut p = good.clone();
        f(&mut p);
        solve(&p, &Options::default(), &|| false).expect_err("an error")
    };
    let shape = |e: Error| assert!(matches!(e, Error::Shape(_)), "{e}");
    shape(bad(&|p| p.ptr = vec![]));
    shape(bad(&|p| p.ptr = vec![0, 2, 1]));
    shape(bad(&|p| p.ptr = vec![0, 9, 2]));
    shape(bad(&|p| p.ptr[0] = 1));
    shape(bad(&|p| p.row[1] = 1));
    shape(bad(&|p| p.row = vec![0]));
    shape(bad(&|p| p.val.push(1.0)));
    shape(bad(&|p| p.n = usize::MAX));
    shape(bad(&|p| p.m = 2));
    shape(bad(&|p| p.c.push(0.0)));
    shape(bad(&|p| p.u.clear()));
    shape(bad(&|p| p.ptr = vec![0, 2, 2])); // the row twice in column 0
    let number = |e: Error| assert!(matches!(e, Error::NotFinite(_)), "{e}");
    number(bad(&|p| p.val[0] = f64::NAN));
    number(bad(&|p| p.val[0] = INF));
    number(bad(&|p| p.c[1] = -INF));
    number(bad(&|p| p.rl[0] = f64::NAN));
    number(bad(&|p| p.u[1] = f64::NAN));
    assert_eq!(bad(&|p| p.l[1] = 5.0 + { p.u[1] = 4.0; 0.0 }), Error::Bounds("column", 1));
    assert_eq!(bad(&|p| p.rl[0] = 2.0), Error::Bounds("row", 0));
    assert_eq!(bad(&|p| p.l[0] = INF), Error::Bounds("column", 0));
    assert_eq!(bad(&|p| (p.rl[0], p.ru[0]) = (-INF, -INF)), Error::Bounds("row", 0));
    for eps in [0.0, -1.0, f64::NAN, 1.0, 1e-13] {
        assert_eq!(solve(&good, &Options { eps, ..Options::default() }, &|| false).err(), Some(Error::Option("eps")));
    }
    // (no limit of the pack's own on the iterations)
    assert!(solve(&good, &Options { max_iter: usize::MAX, ..Options::default() }, &|| false).is_ok());
    let good = lp(&[&[1.0, 2.0]], 2, &[1.0, 5.0], &[(1.0, 1.0)], &[POS, POS]);
    let s = solve(&good, &Options { max_iter: 0, ..Options::default() }, &|| false).expect("an answer");
    assert_eq!((s.status, s.x.len()), (Status::Numerical, 2));
}

#[test]
fn the_memory_cap_is_seen_before_allocation() {
    let mut g = Rng(3);
    let (p, _) = planted(&mut g, 600, 1500, 3, 0);
    let o = Options { memory: 1 << 20, ..Options::default() };
    assert_eq!(solve(&p, &o, &|| false).err(), Some(Error::TooLarge));
    // 60000 rows whose factor would fill: refused within the default cap, quickly
    let (m, n) = (60_000, 180_000);
    let (p, _) = planted(&mut g, m, n, 4, 0);
    let t = std::time::Instant::now();
    assert_eq!(solve(&p, &Options::default(), &|| false).err(), Some(Error::TooLarge));
    println!("refused after {:?}", t.elapsed());
}

#[test]
fn cancelling_at_every_point() {
    let mut g = Rng(4);
    let (p, _) = planted(&mut g, 60, 120, 3, 0);
    let asked = Cell::new(0usize);
    let full = solve(&p, &Options::default(), &|| { asked.set(asked.get() + 1); false }).expect("an answer");
    assert_eq!(full.status, Status::Optimal);
    let total = asked.get();
    assert!(total > 20);
    for stop in 0..total {
        let k = Cell::new(0);
        let r = solve(&p, &Options::default(), &|| { k.set(k.get() + 1); k.get() > stop });
        assert_eq!(r.err(), Some(Error::Cancelled), "stop {stop} of {total}");
    }
}

#[test]
fn the_same_answer_every_time() {
    let mut g = Rng(5);
    let (p, _) = planted(&mut g, 80, 200, 3, 1);
    let (a, b) = (run(&p), run(&p));
    assert_eq!(a.x.iter().map(|v| v.to_bits()).collect::<Vec<_>>(), b.x.iter().map(|v| v.to_bits()).collect::<Vec<_>>());
}

/// Numbers over the whole range of f64: any status, but no panic, and what is claimed holds.
#[test]
fn wild_numbers() {
    let mut g = Rng(6);
    let wild = |g: &mut Rng| {
        let v = match g.below(8) {
            0 => 0.0,
            1 => f64::MAX,
            2 => f64::MIN_POSITIVE,
            3 => 5e-324,
            4 => 1e300 * g.unit(),
            5 => 1e-300 * g.unit(),
            6 => 10f64.powi(g.below(41) as i32 - 20) * g.unit(),
            _ => g.below(5) as f64,
        };
        if g.below(2) == 0 { -v } else { v }
    };
    let mut count = [0; 4];
    for _ in 0..4000 {
        let (m, n) = (g.below(5), g.below(6));
        let mut p = Lp { m, n, ptr: vec![0], ..Lp::default() };
        for _ in 0..n {
            for i in 0..m {
                if g.below(2) == 0 {
                    p.row.push(i);
                    p.val.push(wild(&mut g));
                }
            }
            p.ptr.push(p.row.len());
            p.c.push(wild(&mut g));
        }
        for k in 0..m + n {
            let (a, b) = (wild(&mut g), wild(&mut g));
            let (mut lo, mut hi) = (a.min(b), a.max(b));
            match g.below(5) {
                0 => lo = -INF,
                1 => hi = INF,
                2 => (lo, hi) = (-INF, INF),
                3 => hi = lo,
                _ => {}
            }
            let (l, u) = if k < m { (&mut p.rl, &mut p.ru) } else { (&mut p.l, &mut p.u) };
            l.push(lo);
            u.push(hi);
        }
        let s = run(&p);
        assert!((0..n).all(|j| p.l[j] <= s.x[j] && s.x[j] <= p.u[j]));
        match s.status {
            Status::Optimal => assert!(measure(&p, &s.x, &s.y).0.worst() <= 1e-8),
            Status::PrimalInfeasible => assert!(farkas(&p, &s.certificate).passes),
            Status::DualInfeasible => assert!(ray(&p, &s.certificate).passes),
            Status::Numerical => {}
        }
        count[s.status as usize] += 1;
    }
    println!("optimal, primal infeasible, dual infeasible, numerical: {count:?}");
}

#[test]
fn the_measures_refuse_broken_answers() {
    let p = lp(&[&[1.0, 1.0]], 2, &[1.0, 2.0], &[(3.0, INF)], &[(0.0, 1.0), POS]);
    let (x, y) = ([1.0, 2.0], [2.0]);
    assert!(measure(&p, &x, &y).0.worst() <= 1e-15);
    assert!(measure(&p, &[1.0, 1.9], &y).0.primal_residual > 0.09); // the row's slack negative
    assert!(measure(&p, &[1.5, 1.5], &y).0.primal_residual > 0.4); // over a column's bound
    assert!(measure(&p, &x, &[-2.0]).0.dual_residual >= 2.0); // the wrong sign
    assert!(measure(&p, &x, &[1.0]).0.gap > 0.5);
    assert!(measure(&p, &[1.0], &y).0.worst().is_infinite());
    assert!(measure(&p, &[f64::NAN, 1.0], &y).0.worst().is_infinite());
    assert!(!farkas(&p, &[1.0]).passes && !farkas(&p, &[0.0]).passes && !farkas(&p, &[f64::NAN]).passes && !farkas(&p, &[]).passes);
    assert!(!ray(&p, &[0.0, 1.0]).passes && !ray(&p, &[0.0, 0.0]).passes && !ray(&p, &[0.0, f64::NAN]).passes && !ray(&p, &[]).passes);
}

#[test]
fn certificates_that_rounding_would_let_pass() {
    // 0.1 x >= 1 is feasible; 0.1 * 5e-324 underflows to 0
    let p = lp(&[&[0.1]], 1, &[0.0], &[(1.0, INF)], &[(-INF, INF)]);
    for y in [5e-324, 1e-310, 1.0, 1e300] {
        assert!(!farkas(&p, &[y]).passes, "{y}");
    }
    // min -x, 0.1 x <= 1 is bounded
    let p = lp(&[&[0.1]], 1, &[-1.0], &[(-INF, 1.0)], &[(0.0, INF)]);
    for d in [5e-324, 1e-310, 1.0, 1e300] {
        assert!(!ray(&p, &[d]).passes, "{d}");
    }
    // a x >= 1, b x <= 0 with b = 3 a as rounded: for y = (3, -1) the plain sum of A'y is 0, the true one isn't
    let a = 1e20 / 3.0;
    let b = 3.0 * a;
    assert_ne!(3f64.mul_add(a, -b), 0.0);
    let p = lp(&[&[a], &[b]], 1, &[0.0], &[(1.0, INF), (-INF, 0.0)], &[(-INF, INF)]);
    assert!(!farkas(&p, &[3.0, -1.0]).passes);
    // scale doesn't matter to a good one: x <= -1, x >= 0
    let p = lp(&[&[1.0]], 1, &[0.0], &[(-INF, -1.0)], &[(0.0, INF)]);
    for y in [5e-324, 1e-200, 1.0, 1e300, f64::MAX] {
        assert!(farkas(&p, &[-y]).passes, "{y}");
    }
    assert!(!farkas(&p, &[f64::NAN]).passes && !farkas(&p, &[f64::NEG_INFINITY]).passes && !farkas(&p, &[0.0]).passes);
}

/// Five rows a_i x + w_i - w_(i+1 mod 5) >= rl_i whose sum is an exact zero only as rounded: the entries of the first column
/// cancel to 2^-110 of their size.
fn ring(scale: f64, first: f64, cols: &[(f64, f64)], cost: f64) -> Lp {
    let t = 2f64.powi(-54);
    let a: Vec<f64> = [1.0, t, -1.0, -t, t * t / 4.0].iter().map(|v| v * scale).collect();
    let rows: Vec<Vec<f64>> = (0..5)
        .map(|i| {
            let mut r = vec![0.0; 6];
            r[0] = a[i];
            r[1 + i] = 1.0;
            r[1 + (i + 1) % 5] = -1.0;
            r
        })
        .collect();
    let rows: Vec<&[f64]> = rows.iter().map(|r| &r[..]).collect();
    let mut bounds = [(0.0, INF); 5];
    bounds[0].0 = first;
    lp(&rows, 6, &[cost, 0.0, 0.0, 0.0, 0.0, 0.0], &bounds, cols)
}

#[test]
fn a_cancelled_multiplier_on_a_finite_bound_proves_nothing() {
    // feasible: x = 1, w = (0, 1, 1, 2^-54, -2^-110). The exact value of y = 1 is -3 * 2^-110
    let p = ring(1.0, 2f64.powi(-110), &[(-4.0, 4.0); 6], 0.0);
    let c = farkas(&p, &[1.0; 5]);
    assert!(!c.passes && !(c.value > 0.0), "{c:?}");
    // feasible: x = 1024, w = (0, 2^50, 2^50, 2^-4, -2^-60)
    let mut cols = [FREE; 6];
    cols[0] = (-4096.0, 4096.0);
    let p = ring(2f64.powi(40), 2f64.powi(-60), &cols, 1.0);
    assert!(!farkas(&p, &[3.3565227403158535; 5]).passes);
    assert_ne!(run(&p).status, Status::PrimalInfeasible);
    // the same row values with a bound that does cut the program off still pass
    let p = ring(1.0, 1e-20, &[(-4.0, 4.0); 6], 0.0);
    assert!(farkas(&p, &[1.0; 5]).passes);
}

#[test]
fn a_subnormal_entry_proves_nothing_by_its_rounding() {
    // x = -1e300 is feasible; 1.5 * 5e-324 rounds to 1e-323, times 1e300
    let p = lp(&[&[5e-324]], 1, &[0.0], &[(-6e-24, INF)], &[(-INF, -1e300)]);
    assert!(!farkas(&p, &[1.5]).passes);
    assert_ne!(run(&p).status, Status::PrimalInfeasible);
    // test 1 as it is written: the one entry of A'y is on an infinite bound, so w = a, whatever its size
    let p = lp(&[&[5e-324, 0.0], &[0.0, 1.0]], 2, &[0.0, 0.0], &[(0.0, INF), (1.0, INF)], &[FREE, (-INF, 0.0)]);
    assert!(!farkas(&p, &[1.0, 1.0]).passes && farkas(&p, &[0.0, 1.0]).passes);
    let p = lp(&[&[5e-324, 0.0]], 2, &[0.0, -1.0], &[(0.0, 0.0)], &[FREE, FREE]);
    assert!(!ray(&p, &[1.0, 1.0]).passes && ray(&p, &[0.0, 1.0]).passes);
}

/// `DualInfeasible` with a residual: the program is feasible and bounded, but its dual multipliers are of size 1e9.
#[test]
fn a_ray_with_a_residual_does_not_prove_unboundedness() {
    let p = lp(&[&[1.0, -(1.0 - 1e-9)], &[-1.0, 1.0]], 2, &[-1.0, 0.0], &[(-INF, 1.0), (-INF, 0.0)], &[POS, POS]);
    let s = status(&p, Status::DualInfeasible);
    let c = ray(&p, &s.certificate);
    assert!(c.passes && c.residual > 0.0 && c.residual <= 1e-8 * c.value, "{c:?}");
    // the optimum -1e9 with its multipliers
    let m = measure(&p, &[1e9, 1e9], &[-1e9, -(1e9 - 1.0)]).0;
    assert!(m.primal_residual < 1e-6 && m.dual_residual < 1e-6 && m.gap < 1e-6 * 1e9, "{m:?}");
}

/// The certificate returned is the vector that was tested: its largest entry is in [1, 2).
#[test]
fn the_certificate_is_the_tested_vector() {
    let p = lp(&[&[1e-9, 1.0], &[1e-9, 1.0]], 2, &[1.0, 1.0], &[(-INF, 1.0), (2.0, INF)], &[POS, POS]);
    let q = lp(&[&[1.0, -3.0]], 2, &[-1e-5, 0.0], &[(0.0, 0.0)], &[POS, POS]);
    for (p, want) in [(p, Status::PrimalInfeasible), (q, Status::DualInfeasible)] {
        let top = status(&p, want).certificate.iter().fold(0.0f64, |t, v| t.max(v.abs()));
        assert!((1.0..2.0).contains(&top), "{top}");
    }
}

/// Terms next to the largest number: the rounding allowances don't overflow.
#[test]
fn a_huge_value_is_still_a_value() {
    let p = lp(&[], 1, &[f64::MAX], &[], &[FREE]);
    assert!(ray(&p, &[-1.0]).passes);
    status(&p, Status::DualInfeasible);
}

/// Vectors with entries that aren't finite, where no number of the program would show it.
#[test]
fn infinite_and_nan_entries_never_pass() {
    // x2 is free, costs nothing and is in no row; the row 0 <= 0 has no entries
    let p = lp(&[&[1.0, 0.0], &[0.0, 0.0]], 2, &[1.0, 0.0], &[(1.0, INF), (0.0, 0.0)], &[POS, FREE]);
    assert!(measure(&p, &[1.0, 7.0], &[1.0, 7.0]).0.worst() == 0.0);
    let q = lp(&[&[1.0, 0.0], &[0.0, 0.0]], 2, &[-1.0, 0.0], &[(1.0, INF), (0.0, 0.0)], &[POS, FREE]);
    let r = lp(&[&[1.0, 0.0], &[0.0, 0.0]], 2, &[1.0, 0.0], &[(1.0, INF), (0.0, 0.0)], &[(-INF, 0.0), FREE]);
    assert!(ray(&q, &[1.0, 7.0]).passes && farkas(&r, &[1.0, 7.0]).passes);
    for bad in [f64::NAN, INF, -INF] {
        assert!(measure(&p, &[1.0, bad], &[1.0, 0.0]).0.worst().is_infinite());
        assert!(measure(&p, &[1.0, 0.0], &[1.0, bad]).0.worst().is_infinite());
        assert!(!ray(&q, &[1.0, bad]).passes && !farkas(&r, &[1.0, bad]).passes);
    }
    // A'y overflows: z is unknown, whatever its bounds
    let p = lp(&[&[f64::MAX], &[f64::MAX], &[-f64::MAX], &[-f64::MAX], &[1.0]], 1, &[0.0], &[(0.0, INF), (0.0, INF), (0.0, INF), (0.0, INF), (1.0, INF)], &[(0.0, INF)]);
    assert!(!farkas(&p, &[1.0; 5]).passes);
    assert!(measure(&p, &[1.0], &[1.0; 5]).0.worst().is_infinite());
}

/// The activity 2.2e8 is lost beside terms of 8e127 that cancel: the measures must not call the row (<= 0) satisfied.
#[test]
fn a_cancelled_activity_is_not_a_small_residual() {
    let big = 2f64.powi(425);
    let p = lp(&[&[-2.0, big, big]], 3, &[0.0; 3], &[(-4.0, 0.0)], &[FREE; 3]);
    // (3 * 2^-54 + 1 has no exact product with big's neighbour)
    let t = 1.0 / 3.0;
    let mut q = p.clone();
    q.val[1] = big * (1.0 + t);
    q.val[2] = q.val[1];
    let m = measure(&q, &[-1e8, t, -t], &[0.0]).0;
    assert!(m.primal_residual >= 2e8, "{m:?}");
    // the same in z = c - A'y, on an infinite bound and in the dual objective
    let v = big * (1.0 + t);
    let rows: [&[f64]; 3] = [&[-2.0], &[v], &[v]];
    for col in [FREE, (0.0, 1e30)] {
        let m = measure(&lp(&rows, 1, &[0.0], &[(0.0, 0.0); 3], &[col]), &[0.0], &[1e8, t, -t]).0;
        assert!(m.dual_residual.max(m.gap) >= 2e8, "{m:?}");
    }
    // what is exact stays exact
    let m = measure(&lp(&[&[1.0, 1.0]], 2, &[1.0, 2.0], &[(3.0, INF)], &[(0.0, 1.0), POS]), &[1.0, 2.0], &[2.0]).0;
    assert_eq!((m.primal_residual, m.dual_residual, m.gap), (0.0, 0.0, 0.0));
}
