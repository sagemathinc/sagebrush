//! Hostile data: extreme numbers, contradictions, degenerate programs. Whatever comes out as `Ok` is judged by `exact_vertex`.
//! LP_ROUNDS=k in the environment multiplies the numbers of cases by k.
use lp_crossover::*;

/// Marsaglia's xorshift (13, 7, 17).
struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn below(&mut self, k: usize) -> usize {
        ((self.next() >> 11) % k as u64) as usize
    }
    fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }
    fn digit(&mut self) -> f64 {
        self.below(9) as f64 - 4.0
    }
}

fn rounds(k: usize) -> usize {
    k * std::env::var("LP_ROUNDS").ok().and_then(|s| s.parse().ok()).unwrap_or(1)
}

const INF: f64 = f64::INFINITY;

struct Data {
    m: usize,
    n: usize,
    ptr: Vec<usize>,
    row: Vec<usize>,
    val: Vec<f64>,
    v: [Vec<f64>; 5],
}

/// A random program; `num` makes its numbers.
fn program(r: &mut Rng, m: usize, n: usize, num: &mut dyn FnMut(&mut Rng) -> f64) -> Data {
    let (mut ptr, mut row, mut val) = (vec![0], vec![], vec![]);
    for _ in 0..n {
        for i in 0..m {
            if r.below(3) > 0 {
                row.push(i);
                val.push(num(r));
            }
        }
        ptr.push(row.len());
    }
    let c = (0..n).map(|_| num(r)).collect();
    let mut bounds = |r: &mut Rng, k: usize| {
        (0..k)
            .map(|_| {
                let (a, b) = (num(r), num(r));
                match r.below(6) {
                    0 => (a, a),
                    1 => (-INF, a),
                    2 => (a, INF),
                    3 if r.below(2) == 0 => (-INF, INF),
                    _ => (a.min(b), a.max(b)),
                }
            })
            .unzip::<f64, f64, Vec<_>, Vec<_>>()
    };
    let (rl, ru) = bounds(r, m);
    let (l, u) = bounds(r, n);
    Data { m, n, ptr, row, val, v: [c, rl, ru, l, u] }
}

impl Data {
    fn problem(&self) -> Problem {
        let [c, rl, ru, l, u] = &self.v;
        Problem::new(self.m, self.n, &self.ptr, &self.row, &self.val, c, rl, ru, l, u).unwrap()
    }
}

/// What the promises of SPEC.md mean for one result.
fn judge(p: &Problem, r: &Crossover, tol: f64, big: f64) -> ExactVertex {
    let basic = r.cols.iter().chain(&r.rows).filter(|s| **s == Status::Basic).count();
    assert_eq!(basic, p.rows());
    assert!(r.primal_violation <= tol + big && r.dual_violation <= tol + big, "{} {}", r.primal_violation, r.dual_violation);
    let e = ExactProblem::from_float(p, 1 << 30, &|| false).unwrap();
    exact_vertex(&e, &r.cols, &r.rows, 1 << 30, &|| false).expect("a nonsingular basis")
}

#[test]
fn any_bit_pattern_is_answered_without_a_panic() {
    let mut r = Rng(11);
    let (mut good, mut best, mut other) = (0, 0, 0);
    for _ in 0..rounds(3000) {
        let (m, n) = (r.below(5), r.below(7));
        let kind = r.below(4);
        let mut num = |r: &mut Rng| loop {
            let v = match kind {
                0 => f64::from_bits(r.next()),
                1 => (r.unit() - 0.5) * 10f64.powi(r.below(600) as i32 - 300),
                2 => [0.0, 1.0, -1.0, 1e308, -1e308, 5e-324, 1e-300, 1e15][r.below(8)],
                _ => r.digit() * 10f64.powi(r.below(17) as i32 - 8),
            };
            if v.is_finite() {
                return v;
            }
        };
        let d = program(&mut r, m, n, &mut num);
        let x: Vec<f64> = (0..n).map(|_| num(&mut r)).collect();
        let y: Vec<f64> = (0..m).map(|_| num(&mut r)).collect();
        match crossover(&d.problem(), &x, &y, &Options::default(), &|| false) {
            Ok(_) => good += 1,
            Err(Error::NotOptimal { best: b, .. }) => {
                let k = b.cols.iter().chain(&b.rows).filter(|s| **s == Status::Basic).count();
                assert_eq!(k, m);
                best += 1;
            }
            Err(Error::Overflow) => other += 1,
            Err(e) => panic!("{e}"),
        }
    }
    println!("bit patterns: {good} bases, {best} best bases, {other} overflows");
    assert!(good > 0 && best > 0 && other > 0);
}

/// Small integers and random pairs: feasible, infeasible and unbounded programs. The answer must be right each time.
#[test]
fn small_integer_programs_from_any_start() {
    let mut r = Rng(12);
    let mut count = [0usize; 4];
    for _ in 0..rounds(3000) {
        let (m, n) = (r.below(7), r.below(9));
        let d = program(&mut r, m, n, &mut |r| r.digit());
        let p = d.problem();
        let far = [0.0, 1.0, 100.0][r.below(3)];
        let x: Vec<f64> = (0..n).map(|_| far * (r.unit() - 0.5)).collect();
        let y: Vec<f64> = (0..m).map(|_| far * (r.unit() - 0.5)).collect();
        match crossover(&p, &x, &y, &Options::default(), &|| false) {
            Ok(s) => {
                let v = judge(&p, &s, 1e-7, 1e-9);
                assert!(v.primal_feasible && v.dual_feasible, "{s:?}");
                count[0] += 1;
            }
            Err(Error::NotOptimal { reason: Reason::LooksInfeasible, .. }) => {
                // no costs: still no point
                let zero = Data { v: [vec![0.0; n], d.v[1].clone(), d.v[2].clone(), d.v[3].clone(), d.v[4].clone()], ptr: d.ptr.clone(), row: d.row.clone(), val: d.val.clone(), ..d };
                assert!(matches!(
                    crossover(&zero.problem(), &x, &y, &Options::default(), &|| false),
                    Err(Error::NotOptimal { reason: Reason::LooksInfeasible, .. })
                ));
                count[1] += 1;
            }
            Err(Error::NotOptimal { reason: Reason::LooksUnbounded, best }) => {
                // without costs there is a point, and the best basis is one
                let zero = Data { v: [vec![0.0; n], d.v[1].clone(), d.v[2].clone(), d.v[3].clone(), d.v[4].clone()], ptr: d.ptr.clone(), row: d.row.clone(), val: d.val.clone(), ..d };
                assert!(crossover(&zero.problem(), &x, &y, &Options::default(), &|| false).is_ok());
                assert!(best.dual_violation > 1e-7);
                count[2] += 1;
            }
            Err(e) => panic!("{e}"),
        }
    }
    println!("small integers: {} optimal, {} infeasible, {} unbounded", count[0], count[1], count[2]);
    assert!(count[0] > 0 && count[1] > 0 && count[2] > 0);
}

/// Programs with a known optimal pair, rows and columns scaled by 10^U(-w, w).
#[test]
fn badly_scaled_programs() {
    let mut r = Rng(13);
    for w in [2.0, 5.0, 8.0] {
        let (mut good, mut failed, mut singular) = (0, 0, 0);
        for _ in 0..rounds(500) {
            let (m, n) = (1 + r.below(8), 1 + r.below(12));
            let mut d = program(&mut r, m, n, &mut |r| r.digit());
            let s: Vec<f64> = (0..n).map(|_| 10f64.powf(w * (2.0 * r.unit() - 1.0))).collect();
            let t: Vec<f64> = (0..m).map(|_| 10f64.powf(w * (2.0 * r.unit() - 1.0))).collect();
            let x0: Vec<f64> = (0..n).map(|_| r.digit()).collect();
            let y0: Vec<f64> = (0..m).map(|_| r.digit()).collect();
            let mut act = vec![0.0; m];
            for j in 0..n {
                let mut cost = r.digit() * (r.below(2) as f64);
                (d.v[3][j], d.v[4][j]) = if cost > 0.0 { (x0[j] / s[j], INF) } else if cost < 0.0 { (-INF, x0[j] / s[j]) } else { ((x0[j] - 1.0) / s[j], (x0[j] + 2.0) / s[j]) };
                for k in d.ptr[j]..d.ptr[j + 1] {
                    let i = d.row[k];
                    act[i] += d.val[k] * x0[j];
                    cost += d.val[k] * y0[i];
                    d.val[k] *= s[j] * t[i];
                }
                d.v[0][j] = cost * s[j];
            }
            for i in 0..m {
                (d.v[1][i], d.v[2][i]) = if y0[i] > 0.0 { (act[i] * t[i], INF) } else if y0[i] < 0.0 { (-INF, act[i] * t[i]) } else { ((act[i] - 1.0) * t[i], (act[i] + 1.0) * t[i]) };
            }
            let x: Vec<f64> = x0.iter().zip(&s).map(|(a, b)| a / b).collect();
            let y: Vec<f64> = y0.iter().zip(&t).map(|(a, b)| a / b).collect();
            let p = d.problem();
            match crossover(&p, &x, &y, &Options::default(), &|| false) {
                Ok(v) => {
                    let e = ExactProblem::from_float(&p, 1 << 30, &|| false).unwrap();
                    match exact_vertex(&e, &v.cols, &v.rows, 1 << 30, &|| false) {
                        Ok(_) => good += 1,
                        Err(ExactError::Singular) => singular += 1,
                        Err(e) => panic!("{e}"),
                    }
                }
                Err(Error::NotOptimal { .. }) => failed += 1,
                Err(e) => panic!("{e}"),
            }
        }
        println!("scaled by 10^+-{w}: {good} bases, {failed} without, {singular} singular");
        assert_eq!(singular, 0);
        assert!(w > 2.0 || failed == 0);
    }
}

/// Entries, costs and bounds are 10^U(-4, 4) with one digit, x lies in a box and a point x0 satisfies all rows with room: an optimum exists.
/// From 0, from x0, from the optimal pair and from that pair with noise there must be a basis, with the same optimum.
#[test]
fn feasible_programs_with_mixed_sizes_get_a_basis() {
    let mut r = Rng(1);
    for k in 0..rounds(2500) {
        let (m, n) = (1 + r.below(6), 1 + r.below(7));
        let mut size = |r: &mut Rng| {
            let v: f64 = format!("{:.0e}", 10f64.powf(8.0 * r.unit() - 4.0)).parse().unwrap();
            if r.below(2) == 0 { v } else { -v }
        };
        let mut d = program(&mut r, m, n, &mut size);
        let mut act = vec![0.0; m];
        let mut x0 = vec![0.0; n];
        for j in 0..n {
            (d.v[3][j], d.v[4][j]) = (0.0, size(&mut r).abs());
            x0[j] = d.v[4][j] * [0.0, 1.0, r.unit()][r.below(3)];
            (d.ptr[j]..d.ptr[j + 1]).for_each(|k| act[d.row[k]] += d.val[k] * x0[j]);
        }
        for i in 0..m {
            let room = (0.1 * size(&mut r).abs(), 0.1 * size(&mut r).abs());
            let side = r.below(4);
            (d.v[1][i], d.v[2][i]) = (if side == 0 { -INF } else { act[i] - room.0 }, if side == 1 { INF } else { act[i] + room.1 });
        }
        let p = d.problem();
        let run = |x: &[f64], y: &[f64]| crossover(&p, x, y, &Options::default(), &|| false).unwrap_or_else(|e| panic!("program {k}: {e}"));
        let first = run(&vec![0.0; n], &vec![0.0; m]);
        let mut noise = |v: &[f64]| v.iter().map(|v| v + 1e-2 * (r.unit() - 0.5)).collect::<Vec<_>>();
        let (nx, ny) = (noise(&first.x), noise(&first.y));
        for s in [run(&x0, &vec![0.0; m]), run(&first.x, &first.y), run(&nx, &ny)] {
            // the bound of SPEC.md for the difference: violations times distances and duals, from either side
            let sum = |v: &[f64]| v.iter().map(|v| v.abs()).sum::<f64>();
            let one = |a: &Crossover, b: &Crossover| a.dual_violation * (sum(&d.v[4]) + sum(&a.activity) + sum(&b.activity)) + (a.primal_violation + b.primal_violation) * (sum(&a.y) + sum(&a.z));
            let off = (s.objective - first.objective).abs();
            assert!(off <= one(&s, &first) + one(&first, &s) + 1e-12 * first.objective.abs(), "program {k}: {} {}", s.objective, first.objective);
        }
    }
}

/// Assignment programs with constant or few costs, started from zero and from a random point: as degenerate as can be.
#[test]
fn degenerate_programs_end() {
    let mut r = Rng(14);
    for k in [2usize, 5, 12, 25] {
        for costs in [1usize, 2, 5] {
            let n = k * k;
            let ptr: Vec<usize> = (0..=n).map(|j| 2 * j).collect();
            let row: Vec<usize> = (0..n).flat_map(|j| [j / k, k + j % k]).collect();
            let c: Vec<f64> = (0..n).map(|_| r.below(costs) as f64).collect();
            let one = vec![1.0; 2 * k];
            let p = Problem::new(2 * k, n, &ptr, &row, &vec![1.0; 2 * n], &c, &one, &one, &vec![0.0; n], &vec![INF; n]).unwrap();
            let mut values = vec![];
            for start in 0..3 {
                let x: Vec<f64> = (0..n).map(|_| [0.0, 1.0 / k as f64, r.unit()][start]).collect();
                let s = crossover(&p, &x, &vec![0.0; 2 * k], &Options::default(), &|| false).unwrap();
                assert!(s.x.iter().all(|v| v.min((v - 1.0).abs()).abs() < 1e-9), "a permutation matrix");
                values.push(s.objective);
            }
            assert!(values.iter().all(|v| (v - values[0]).abs() < 1e-9));
        }
    }
}

/// The call stops at every poll.
#[test]
fn cancel_at_any_time() {
    let mut r = Rng(15);
    let d = program(&mut r, 12, 20, &mut |r| r.digit());
    let p = d.problem();
    let polls = std::cell::Cell::new(0usize);
    let count = || { polls.set(polls.get() + 1); false };
    let full = crossover(&p, &[0.3; 20], &[0.0; 12], &Options::default(), &count);
    let total = polls.get();
    assert!(total > 20);
    for stop in 0..total {
        let left = std::cell::Cell::new(stop);
        let cancel = || { let k = left.get(); left.set(k.saturating_sub(1)); k == 0 };
        assert_eq!(crossover(&p, &[0.3; 20], &[0.0; 12], &Options::default(), &cancel), Err(Error::Cancelled), "{stop} of {total}");
    }
    assert_eq!(crossover(&p, &[0.3; 20], &[0.0; 12], &Options::default(), &|| false), full);
}
