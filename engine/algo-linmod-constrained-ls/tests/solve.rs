//! Tests through the public interface, with a KKT check written for this file (plain double precision).
use sm_constrained_ls::*;
use std::cell::Cell;

const INF: f64 = f64::INFINITY;
const NAN: f64 = f64::NAN;

fn go(q: &Problem) -> Result<Solution, Error> {
    solve(q, &Options::default(), &|| false)
}

/// Marsaglia's 64-bit xorshift (Journal of Statistical Software 8 (2003), number 14).
struct Rng(u64);
impl Rng {
    fn bits(&mut self) -> u64 {
        let mut x = self.0 ^ (self.0 << 13);
        x ^= x >> 7;
        self.0 = x ^ (x << 17);
        self.0
    }
    fn below(&mut self, n: usize) -> usize {
        (self.bits() % n as u64) as usize
    }
    fn unit(&mut self) -> f64 {
        (self.bits() >> 11) as f64 / (1u64 << 53) as f64 * 2.0 - 1.0
    }
    fn vec(&mut self, n: usize) -> Vec<f64> {
        (0..n).map(|_| self.unit()).collect()
    }
}

/// Largest failure of the optimality conditions, unscaled, for data of size about 1.
fn kkt(q: &Problem, s: &Solution) -> f64 {
    let (p, x, y) = (q.p, &s.x, &s.multipliers);
    let row = |m: &[f64], i: usize| -> f64 { (0..p).map(|j| m[i * p + j] * x[j]).sum() };
    let mut g = vec![0.0; p];
    for i in 0..q.b.len() {
        let r = (row(q.a, i) - q.b[i]) * q.w.get(i).copied().unwrap_or(1.0);
        (0..p).for_each(|j| g[j] += r * q.a[i * p + j]);
    }
    let mut worst = 0.0f64;
    for i in 0..q.f.len() {
        (0..p).for_each(|j| g[j] -= y.m[i] * q.e[i * p + j]);
        worst = worst.max((row(q.e, i) - q.f[i]).abs());
    }
    let mut ineq = |slack: f64, v: f64| {
        if slack < INF {
            worst = worst.max(-slack).max(-v).max((slack * v).abs());
        } else {
            assert_eq!(v, 0.0);
        }
    };
    for i in 0..q.h.len() {
        (0..p).for_each(|j| g[j] -= y.v[i] * q.g[i * p + j]);
        ineq(row(q.g, i) - q.h[i], y.v[i]);
    }
    for j in 0..p {
        ineq(x[j] - q.l.get(j).copied().unwrap_or(-INF), y.lower[j]);
        ineq(q.u.get(j).copied().unwrap_or(INF) - x[j], y.upper[j]);
        g[j] -= y.lower[j] - y.upper[j];
    }
    g.iter().fold(worst, |m, t| m.max(t.abs()))
}

#[test]
fn a_small_problem_by_hand() {
    // the point of x + y >= 2, x <= 1/2 nearest to 0: (1/2, 3/2); gradient (1/2, 3/2) = 3/2 (1, 1) - 1 (1, 0)
    let q = Problem { p: 2, a: &[1.0, 0.0, 0.0, 1.0], b: &[0.0, 0.0], g: &[1.0, 1.0], h: &[2.0], u: &[0.5, INF], ..Default::default() };
    let s = go(&q).unwrap();
    assert_eq!(s.status, Status::Optimal);
    assert_eq!(s.x[0], 0.5);
    assert!((s.x[1] - 1.5).abs() < 1e-15 && (s.multipliers.v[0] - 1.5).abs() < 1e-14 && (s.multipliers.upper[0] - 1.0).abs() < 1e-14);
    assert_eq!(s.active, vec![Active::Row(0), Active::Upper(0)]);
    assert!((s.objective - 1.25).abs() < 1e-14);
    assert_eq!(s.unique, Unique::Unique);
    assert_eq!(s.multipliers.lower, vec![0.0, 0.0]);
}

#[test]
fn random_problems_meet_the_conditions() {
    let mut r = Rng(0x5a11_c3d2_9b7f_4e61);
    let mut seen = [0; 2];
    for _ in 0..3000 {
        let (p, n, me, mg) = (1 + r.below(10), r.below(14), r.below(3), r.below(12));
        let (a, b, e, f, g) = (r.vec(n * p), r.vec(n), r.vec(me * p), r.vec(me), r.vec(mg * p));
        let h: Vec<f64> = r.vec(mg).iter().map(|x| x - 0.5).collect();
        let l: Vec<f64> = (0..p).map(|_| if r.below(2) == 0 { -INF } else { r.unit() - 1.0 }).collect();
        let q = Problem { p, a: &a, b: &b, e: &e, f: &f, g: &g, h: &h, l: &l, ..Default::default() };
        let s = go(&q).unwrap();
        match s.status {
            Status::Optimal => {
                // (multipliers can be large where constraints are nearly parallel)
                let size = s.multipliers.m.iter().chain(&s.multipliers.v).chain(&s.x).fold(1.0f64, |m, x| m.max(x.abs()));
                assert!(kkt(&q, &s) < 1e-11 * size * size, "{} {size}", kkt(&q, &s));
                seen[0] += 1;
            }
            Status::Infeasible => {
                let c = s.certificate.unwrap();
                assert!(c.gap > 0.0 && c.radius > 0.0 && s.x.is_empty());
                seen[1] += 1;
            }
            other => panic!("{other:?}"),
        }
    }
    assert!(seen[0] > 1000 && seen[1] > 100, "{seen:?}");
}

#[test]
fn infeasible_problems() {
    let one = [1.0];
    // l > u by one rounding step
    let q = Problem { p: 1, a: &one, b: &one, l: &[1.0 + f64::EPSILON], u: &one, ..Default::default() };
    let s = go(&q).unwrap();
    assert_eq!(s.status, Status::Infeasible);
    assert_eq!(s.certificate.unwrap().radius, INF);
    // l > u plainly
    let s = go(&Problem { l: &[2.0], u: &one, ..q }).unwrap();
    assert_eq!(s.status, Status::Infeasible);
    let c = s.certificate.unwrap();
    assert_eq!((c.multipliers.lower[0], c.multipliers.upper[0], c.radius), (c.gap, c.gap, INF));
    // a row of zeros
    let s = go(&Problem { p: 1, a: &one, b: &one, g: &[0.0], h: &[1e-300], ..Default::default() }).unwrap();
    assert_eq!(s.status, Status::Infeasible);
    let s = go(&Problem { p: 1, a: &one, b: &one, g: &[0.0], h: &[0.0], ..Default::default() }).unwrap();
    assert_eq!(s.status, Status::Optimal);
    let s = go(&Problem { p: 1, a: &one, b: &one, e: &[0.0], f: &[-1e-20], l: &one, u: &one, ..Default::default() }).unwrap();
    assert_eq!((s.status, s.certificate.unwrap().multipliers.m[0]), (Status::Infeasible, -1.0));
    // inconsistent equalities; dependent consistent ones are listed
    let e = [1.0, 1.0, 2.0, 2.0, 1.0, -1.0];
    let a = [1.0, 0.0, 0.0, 1.0];
    let s = go(&Problem { p: 2, a: &a, b: &[1.0, 5.0], e: &e, f: &[1.0, 2.0, 0.0], ..Default::default() }).unwrap();
    assert_eq!((s.status, s.dependent_equalities.len()), (Status::Optimal, 1));
    assert!((s.x[0] - 0.5).abs() < 1e-15 && (s.x[1] - 0.5).abs() < 1e-15);
    let s = go(&Problem { p: 2, a: &a, b: &[1.0, 5.0], e: &e, f: &[1.0, 2.1, 0.0], ..Default::default() }).unwrap();
    assert_eq!(s.status, Status::Infeasible);
}

#[test]
fn refusals() {
    let ok = Problem { p: 2, a: &[1.0, 2.0], b: &[1.0], e: &[1.0, 1.0], f: &[0.0], g: &[1.0, 0.0], h: &[0.0], l: &[0.0, 0.0], u: &[1.0, 1.0], w: &[1.0] };
    assert!(go(&ok).is_ok());
    let cases: Vec<(Problem, Error)> = vec![
        (Problem { p: 0, ..Default::default() }, Error::Shape("p")),
        (Problem { p: usize::MAX, ..Default::default() }, Error::TooLarge("p")),
        (Problem { p: usize::MAX, ..ok }, Error::TooLarge("p")),
        (Problem { a: &[1.0], ..ok }, Error::Shape("A")),
        (Problem { e: &[1.0], ..ok }, Error::Shape("E")),
        (Problem { g: &[1.0], ..ok }, Error::Shape("G")),
        (Problem { l: &[1.0], ..ok }, Error::Shape("l")),
        (Problem { u: &[1.0], ..ok }, Error::Shape("u")),
        (Problem { w: &[1.0, 1.0], ..ok }, Error::Shape("w")),
        (Problem { a: &[1.0, NAN], ..ok }, Error::NotFinite("A", 1)),
        (Problem { b: &[INF], ..ok }, Error::NotFinite("b", 0)),
        (Problem { w: &[NAN], ..ok }, Error::NotFinite("w", 0)),
        (Problem { w: &[0.0], ..ok }, Error::Weight(0)),
        (Problem { w: &[-1.0], ..ok }, Error::Weight(0)),
        (Problem { e: &[INF, 0.0], ..ok }, Error::NotFinite("E", 0)),
        (Problem { f: &[NAN], ..ok }, Error::NotFinite("f", 0)),
        (Problem { g: &[0.0, NAN], ..ok }, Error::NotFinite("G", 1)),
        (Problem { h: &[INF], ..ok }, Error::NotFinite("h", 0)),
        (Problem { h: &[NAN], ..ok }, Error::NotFinite("h", 0)),
        (Problem { l: &[0.0, INF], ..ok }, Error::NotFinite("l", 1)),
        (Problem { u: &[-INF, 0.0], ..ok }, Error::NotFinite("u", 0)),
        (Problem { u: &[NAN, 0.0], ..ok }, Error::NotFinite("u", 0)),
    ];
    for (q, e) in cases {
        assert_eq!(go(&q).unwrap_err(), e);
    }
    // (10 000 rows were the most once)
    let (g, h) = (vec![0.0; 30_000], vec![-INF; 30_000]);
    let s = go(&Problem { p: 1, g: &g, h: &h, ..Default::default() }).unwrap();
    assert_eq!(s.status, Status::Optimal);
}

#[test]
fn garbage_never_panics() {
    let mut r = Rng(0x5a71_c3d2_9b7f_4e61);
    let mut answers = 0;
    for round in 0..50_000 {
        let (p, n, me, mg) = (1 + r.below(5), r.below(6), r.below(4), r.below(6));
        let mut any = |k: usize| -> Vec<f64> {
            (0..k)
                .map(|_| match r.below(if round % 4 == 0 { 12 } else { 9 }) {
                    0 | 1 => 0.0,
                    2 | 3 => 1.0,
                    4 => -1.0,
                    5 => f64::from_bits(r.bits()),
                    6 => 5e-324,
                    7 => f64::MAX,
                    8 => r.unit(),
                    9 => INF,
                    10 => -INF,
                    _ => NAN,
                })
                .collect()
        };
        let (a, b, e, f, g, h, l, u) = (any(n * p), any(n), any(me * p), any(me), any(mg * p), any(mg), any(p), any(p));
        let w: Vec<f64> = any(n).iter().map(|x| x.abs()).collect();
        let q = Problem { p, a: &a, b: &b, w: if round % 3 == 0 { &w } else { &[] }, e: &e, f: &f, g: &g, h: &h, l: if round % 2 == 0 { &l } else { &[] }, u: if round % 5 == 0 { &u } else { &[] } };
        if let Ok(s) = solve(&q, &Options { stats: true, max_changes: None }, &|| false) {
            answers += 1;
            if s.status == Status::Optimal {
                assert!(s.ratios.max() <= 1e-10 && s.x.iter().all(|x| x.is_finite()));
                assert!(s.multipliers.v.iter().chain(&s.multipliers.lower).chain(&s.multipliers.upper).all(|&v| v >= 0.0));
            }
        }
    }
    // (the others are refused: NaN, infinities, and since round 4 also numbers that scaling would lose)
    assert!(answers > 5_000, "{answers}");
}

#[test]
fn cancel_at_every_check() {
    let mut r = Rng(0x5a31_c3d2_9b7f_4e61);
    let (n, p, mg) = (60, 40, 30);
    let (a, b, g, e) = (r.vec(n * p), r.vec(n), r.vec(mg * p), r.vec(2 * p));
    let h = vec![0.1; mg];
    let q = Problem { p, a: &a, b: &b, g: &g, h: &h, e: &e, f: &[0.3, 0.1], ..Default::default() };
    let count = Cell::new(0usize);
    let ask = Options { stats: true, max_changes: None };
    solve(&q, &ask, &|| {
        count.set(count.get() + 1);
        false
    })
    .unwrap();
    let total = count.get();
    assert!(total > 20);
    for k in 1..=total {
        count.set(0);
        let out = solve(&q, &ask, &|| {
            count.set(count.get() + 1);
            count.get() == k
        });
        assert_eq!(out.unwrap_err(), Error::Cancelled);
        assert_eq!(count.get(), k, "work went on after the stop");
    }
}

#[test]
fn the_cap() {
    let mut r = Rng(0x5a41_c3d2_9b7f_4e61);
    let (n, p) = (40, 30);
    let (a, b, l) = (r.vec(n * p), r.vec(n), vec![0.0; p]);
    let q = Problem { p, a: &a, b: &b, l: &l, ..Default::default() };
    let all = go(&q).unwrap();
    assert!(all.status == Status::Optimal && all.iterations > 5);
    let s = solve(&q, &Options { stats: false, max_changes: Some(3) }, &|| false).unwrap();
    assert_eq!(s.status, Status::NotConverged(Reason::Cap));
    assert!(s.iterations <= 3);
}

#[test]
fn statistics_or_the_reason_against() {
    let a = [1.0, 0.0, 1.0, 1.0, 1.0, 2.0, 1.0, 3.0];
    let b = [1.0, 2.0, 2.0, 4.0];
    let ask = |q: &Problem| solve(q, &Options { stats: true, max_changes: None }, &|| false).unwrap().stats.unwrap();
    let q = Problem { p: 2, a: &a, b: &b, ..Default::default() };
    // slope 0.9, intercept 0.9, SSR 0.7
    let s = ask(&q).unwrap();
    assert!((s.ssr - 0.7).abs() < 1e-14 && s.df == 2 && (s.std_errors[1] - (0.35f64 / 5.0).sqrt()).abs() < 1e-15 && s.f_test.is_none());
    // slope 0: SSR 4.75, F = (4.75 - 0.7) / 0.35
    let s = ask(&Problem { e: &[0.0, 1.0], f: &[0.0], ..q }).unwrap();
    let t = s.f_test.unwrap();
    assert!((s.ssr - 4.75).abs() < 1e-14 && s.df == 3 && s.std_errors[1].abs() < 1e-15 && (t.0 - 4.05 / 0.35).abs() < 1e-12 && (t.1, t.2) == (1, 2));
    assert_eq!(ask(&Problem { l: &[0.0, -INF], ..q }).unwrap_err(), NoStats::Inequalities);
    assert_eq!(ask(&Problem { u: &[INF, 9.0], ..q }).unwrap_err(), NoStats::Inequalities);
    assert!(ask(&Problem { l: &[-INF, -INF], ..q }).is_ok());
    assert_eq!(ask(&Problem { a: &a[..4], b: &b[..2], ..q }).unwrap_err(), NoStats::NoDegreesOfFreedom);
    assert_eq!(ask(&Problem { a: &[1.0, 1.0, 1.0, 1.0, 2.0, 2.0], b: &b[..3], ..q }).unwrap_err(), NoStats::NotIdentified);
    assert_eq!(ask(&Problem { e: &[0.0, 1.0, 0.0, 1.0], f: &[0.0, 1.0], ..q }).unwrap_err(), NoStats::NotSolved);
}

#[test]
fn rank_is_measured_by_a_not_by_what_is_left_of_it() {
    // On the null space of E, A vanishes: what rounding leaves there once made a "unique".
    let q = Problem { p: 4, a: &[1.0, 1.0, 0.0, 1.0], b: &[1.4], e: &[-1.0, -1.0, 0.0, -1.0, 1.0, -1.0, 1.0, 1.0, 1.0, -1.0, -1.0, 1.0], f: &[0.0; 3], ..Default::default() };
    assert_eq!(go(&q).unwrap().unique, Unique::PossiblyNotUnique);
}

#[test]
fn a_known_limit_stays_an_honest_no_answer() {
    // The last column is tiny in A only: in its units the rows of G are parallel to 7 digits, the multipliers of size
    // 1e7, and rounding them already breaks 1e-10. The point itself, (1/2, 1/2, 1/2, 1/2), is right.
    let g = [-2.0, -2.0, 2.0, 2.0, 0.0, 3.0, -3.0, 0.0, 1.0, -1.0, -2.0, -2.0, 3.0, 1.0, 0.0, -2.0, 2.0, 1.0, -3.0, 1.0];
    let q = Problem { p: 4, a: &[0.0, 3.0, 0.0, 3e-7], b: &[3.0], g: &g, h: &[0.0, 0.0, -2.0, 1.0, -2.0], l: &[0.0, -INF, -INF, -1.0], u: &[2.0, INF, INF, INF], ..Default::default() };
    let s = go(&q).unwrap();
    assert_ne!(s.status, Status::Infeasible);
    assert_eq!(s.status == Status::Optimal, s.ratios.max() <= 1e-10);
    assert!(s.x.iter().all(|x| (x - 0.5).abs() < 1e-9));
}

#[test]
fn f_tail() {
    use tails::{f_sf, ln_gamma};
    // two numerator degrees of freedom: (1 + 2 f / d)^(-d/2)
    for d in [1.0f64, 2.0, 7.0, 100.0, 1e4] {
        for f in [1e-3f64, 0.5, 1.0, 3.0, 40.0] {
            let want = (-(d / 2.0) * (2.0 * f / d).ln_1p()).exp();
            assert!((f_sf(f, 2.0, d) / want - 1.0).abs() < 1e-10, "{f} {d}");
        }
    }
    assert!((ln_gamma(0.5) - std::f64::consts::PI.sqrt().ln()).abs() < 1e-14);
    assert!((ln_gamma(11.0) - 3628800f64.ln()).abs() < 1e-13);
    assert!(f_sf(1.0, 0.0, 1.0).is_nan() && f_sf(NAN, 1.0, 1.0).is_nan());
    assert_eq!((f_sf(0.0, 1.0, 1.0), f_sf(INF, 1.0, 1.0)), (1.0, 0.0));
}
