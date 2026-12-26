use nu_qp_active_set::{convexity, solve, Convexity, Error, Options, Problem, RayKind, Side, Solution, Verdict};
use std::cell::Cell;

const INF: f64 = f64::INFINITY;

#[derive(Clone, Debug, Default)]
struct Own {
    n: usize,
    m: usize,
    h: Vec<f64>,
    g: Vec<f64>,
    a: Vec<f64>,
    cl: Vec<f64>,
    cu: Vec<f64>,
    l: Vec<f64>,
    u: Vec<f64>,
}

impl Own {
    fn free(n: usize, h: &[f64], g: &[f64]) -> Own {
        Own { n, h: h.to_vec(), g: g.to_vec(), l: vec![-INF; n], u: vec![INF; n], ..Own::default() }
    }
    fn cube(n: usize, h: &[f64], g: &[f64], l: f64, u: f64) -> Own {
        Own { l: vec![l; n], u: vec![u; n], ..Own::free(n, h, g) }
    }
    fn row(mut self, a: &[f64], lo: f64, hi: f64) -> Own {
        self.a.extend_from_slice(a);
        self.cl.push(lo);
        self.cu.push(hi);
        self.m += 1;
        self
    }
    fn p(&self) -> Problem<'_> {
        Problem { n: self.n, m: self.m, h: &self.h, g: &self.g, a: &self.a, cl: &self.cl, cu: &self.cu, l: &self.l, u: &self.u, x0: None }
    }
    fn solve(&self) -> Result<Solution, Error> {
        solve(&self.p(), &Options::default(), &|| false)
    }
    fn ok(&self) -> Solution {
        self.solve().expect("valid data")
    }
}

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }
    fn below(&mut self, k: u64) -> u64 {
        self.next() % k
    }
    fn int(&mut self, r: i64) -> f64 {
        (self.below(2 * r as u64 + 1) as i64 - r) as f64
    }
}

fn eye(n: usize, v: f64) -> Vec<f64> {
    (0..n * n).map(|i| if i % (n + 1) == 0 { v } else { 0.0 }).collect()
}

#[test]
fn concave_cube_ends_at_vertices() {
    for n in [1, 2, 3, 10, 40] {
        let s = Own::cube(n, &eye(n, -2.0), &vec![0.0; n], -1.0, 1.0).ok();
        assert_eq!(s.verdict, Verdict::StrictLocal);
        assert!(s.x.iter().all(|v| v.abs() == 1.0));
        assert_eq!(s.objective, -(n as f64));
        assert_eq!(s.working_set.len(), n);
    }
}

#[test]
fn saddle_is_left() {
    let mut o = Own::cube(2, &[0.0, 1.0, 1.0, 0.0], &[0.0, 0.0], -1.0, 1.0);
    let s = o.ok();
    assert_eq!((s.verdict, s.objective), (Verdict::StrictLocal, -1.0));
    let x0 = [0.0, 0.0];
    let s = solve(&Problem { x0: Some(&x0), ..o.p() }, &Options::default(), &|| false).unwrap();
    assert_eq!(s.objective, -1.0);
    // behind an active constraint that has no part in the gradient: x1 >= 0, x2 >= 0 leave the origin a minimiser
    o.l = vec![0.0; 2];
    let s = o.ok();
    assert_eq!((s.verdict, s.objective), (Verdict::KktPoint, 0.0));
}

#[test]
fn nocedal_wright_16_4() {
    let o = Own { l: vec![0.0; 2], ..Own::free(2, &[2.0, 0.0, 0.0, 2.0], &[-2.0, -5.0]) }
        .row(&[1.0, -2.0], -2.0, INF)
        .row(&[-1.0, -2.0], -6.0, INF)
        .row(&[-1.0, 2.0], -2.0, INF);
    let x0 = [2.0, 0.0];
    let s = solve(&Problem { x0: Some(&x0), ..o.p() }, &Options::default(), &|| false).unwrap();
    assert_eq!(s.verdict, Verdict::Global);
    assert!((s.x[0] - 1.4).abs() < 1e-14 && (s.x[1] - 1.7).abs() < 1e-14);
    assert_eq!(s.working_set, vec![(2, Side::Lower)]);
    assert!((s.y[0] - 0.8).abs() < 1e-14 && s.strict);
}

#[test]
fn linear_programs() {
    let s = Own { l: vec![0.0; 2], ..Own::free(2, &[0.0; 4], &[-1.0, -2.0]) }.row(&[1.0, 1.0], -INF, 4.0).row(&[1.0, 3.0], -INF, 6.0).ok();
    assert_eq!(s.verdict, Verdict::Global);
    assert!((s.x[0] - 3.0).abs() < 1e-14 && (s.x[1] - 1.0).abs() < 1e-14);
    let s = Own { l: vec![0.0; 2], ..Own::free(2, &[0.0; 4], &[-1.0, 1.0]) }.row(&[1.0, -1.0], -INF, 4.0).ok();
    // f = x2 - x1 >= -4: bounded, though x1 is not
    assert_eq!((s.verdict, s.objective), (Verdict::Global, -4.0));
}

#[test]
fn rays_are_exact_when_integral() {
    let s = Own::free(2, &[1.0, -1.0, -1.0, 1.0], &[-1.0, -1.0]).ok();
    let Verdict::Unbounded(r) = s.verdict else { panic!("{:?}", s.verdict) };
    assert!(r.exact && r.kind == RayKind::Linear && r.d == [1.0, 1.0]);
    let s = Own { l: vec![-1.0, 0.0], u: vec![1.0, INF], ..Own::free(2, &[1.0, 0.0, 0.0, -1.0], &[0.0, 0.0]) }.ok();
    let Verdict::Unbounded(r) = s.verdict else { panic!("{:?}", s.verdict) };
    assert!(r.exact && r.kind == RayKind::NegativeCurvature && r.d == [0.0, 1.0]);
}

#[test]
fn infeasible() {
    let s = Own::cube(2, &eye(2, 1.0), &[0.0; 2], 0.0, 1.0).row(&[1.0, 1.0], 3.0, INF).ok();
    let Verdict::Infeasible(f) = s.verdict else { panic!("{:?}", s.verdict) };
    assert_eq!((f.y, f.z, f.radius), (vec![1.0], vec![-1.0, -1.0], INF));
    assert!(f.margin > 0.999 && f.margin <= 1.0);
    // contradictory equalities, no bounds
    let o = Own::free(2, &eye(2, 1.0), &[0.0; 2]).row(&[1.0, 1.0], 1.0, 1.0).row(&[2.0, 2.0], 3.0, 3.0);
    assert!(matches!(o.ok().verdict, Verdict::Infeasible(f) if f.radius == INF));
    assert!(matches!(Own::free(1, &[1.0], &[0.0]).row(&[0.0], 1.0, 2.0).ok().verdict, Verdict::Infeasible(_)));
}

#[test]
fn convexity_findings() {
    let c = |h: &[f64], n| convexity(h, n, &|| false).unwrap();
    assert_eq!(c(&[2.0, 1.0, 1.0, 2.0], 2), Convexity::Definite);
    assert_eq!(c(&[1.0, 1.0, 1.0, 1.0], 2), Convexity::Semidefinite);
    assert_eq!(c(&[0.0; 9], 3), Convexity::Semidefinite);
    // one unit in the last place decides
    let e = f64::EPSILON;
    assert_eq!(c(&[1.0, 1.0 + e, 1.0 + e, 1.0], 2), Convexity::NotConvex);
    assert_eq!(c(&[1.0 + e, 1.0, 1.0, 1.0], 2), Convexity::Definite);
    assert_eq!(c(&[1.0, 0.0, 0.0, -1e-6], 2), Convexity::NotConvex);
    assert_eq!(c(&[1e200, 0.0, 0.0, -1e-200], 2), Convexity::NotConvex);
    assert_eq!(c(&[0.0, 1e-300, 1e-300, 1.0], 2), Convexity::NotConvex);
    // singular but for an entry that scaling flushes to 0: not decided, and not called semidefinite
    let (b, t) = (2f64.powi(800), 5e-324);
    let h = [b, b, t, b, b, 0.0, t, 0.0, b];
    assert!(matches!(c(&h, 3), Convexity::WithinRounding(s) if s < 1e-13), "{:?}", c(&h, 3));
    // Gram matrices of integers are semidefinite; less a millionth on the diagonal, those of low rank are not
    let mut r = Rng(3);
    for t in 0..200 {
        let n = 2 + t % 9;
        let k = 1 + t % (n - 1);
        let v: Vec<f64> = (0..k * n).map(|_| r.int(3)).collect();
        let mut h = vec![0.0; n * n];
        for i in 0..n {
            for j in 0..n {
                h[i * n + j] = (0..k).map(|q| v[q * n + i] * v[q * n + j]).sum();
            }
        }
        assert_eq!(c(&h, n), Convexity::Semidefinite, "{h:?}");
        for i in 0..n {
            h[i * n + i] -= 1e-6;
        }
        assert_eq!(c(&h, n), Convexity::NotConvex);
    }
    // large: diagonal 1, all else -1/(n-1) (1 - 2^-20) is definite, with 1 + 2^-20 it is not
    for n in [100usize, 300] {
        for (t, want) in [(-1.0, true), (1.0, false)] {
            let off = -(1.0 + t / 1048576.0) / (n as f64 - 1.0);
            let h: Vec<f64> = (0..n * n).map(|i| if i % (n + 1) == 0 { 1.0 } else { off }).collect();
            assert_eq!(c(&h, n), if want { Convexity::Definite } else { Convexity::NotConvex });
        }
    }
}

#[test]
fn errors_are_values() {
    let o = Own::cube(2, &eye(2, 1.0), &[0.0; 2], 0.0, 1.0).row(&[1.0, 1.0], 0.0, 1.0);
    let bad = |f: &dyn Fn(&mut Own)| {
        let mut q = o.clone();
        f(&mut q);
        q.solve().unwrap_err()
    };
    assert_eq!(bad(&|q| q.h[1] = 1e-3), Error::NotSymmetric { i: 1, j: 0 });
    assert_eq!(bad(&|q| q.h[0] = f64::NAN), Error::NotFinite("H"));
    assert_eq!(bad(&|q| q.g[0] = INF), Error::NotFinite("g"));
    assert_eq!(bad(&|q| q.a[0] = f64::NAN), Error::NotFinite("A"));
    assert_eq!(bad(&|q| q.l[0] = f64::NAN), Error::NotFinite("bounds"));
    assert_eq!(bad(&|q| q.l[1] = 2.0), Error::BoundsCrossed { index: 1 });
    assert_eq!(bad(&|q| q.cl[0] = 2.0), Error::BoundsCrossed { index: 2 });
    assert_eq!(bad(&|q| q.u[1] = -INF), Error::InfiniteBound { index: 1 });
    assert_eq!(bad(&|q| q.n = 0), Error::Dimension("n = 0"));
    assert_eq!(bad(&|q| q.n = 3), Error::Dimension("H"));
    assert_eq!(bad(&|q| q.m = 2), Error::Dimension("A"));
    assert_eq!(bad(&|q| q.n = 2001), Error::Dimension("H"));
    assert_eq!(bad(&|q| q.m = usize::MAX), Error::Dimension("A"));
    let opt = Options { feas_tol: f64::NAN, ..Options::default() };
    assert_eq!(solve(&o.p(), &opt, &|| false).unwrap_err(), Error::BadOption("feas_tol"));
    let x0 = [f64::NAN, 0.0];
    assert_eq!(solve(&Problem { x0: Some(&x0), ..o.p() }, &Options::default(), &|| false).unwrap_err(), Error::NotFinite("x0"));
    // symmetric to 1e-13 is accepted
    let mut q = o.clone();
    q.h[1] = 1e-13;
    assert_eq!(q.ok().verdict, Verdict::Global);
}

fn random(r: &mut Rng, n: usize, m: usize) -> Own {
    let mut h = vec![0.0; n * n];
    for i in 0..n {
        for j in 0..=i {
            let v = r.int(3);
            (h[i * n + j], h[j * n + i]) = (v, v);
        }
    }
    let g: Vec<f64> = (0..n).map(|_| r.int(4)).collect();
    let mut o = Own::cube(n, &h, &g, -2.0, 3.0);
    for _ in 0..m {
        let a: Vec<f64> = (0..n).map(|_| r.int(2)).collect();
        let lo = r.int(4) - 4.0;
        o = o.row(&a, lo, lo + r.below(6) as f64);
    }
    o
}

#[test]
fn a_far_start_costs_no_accuracy() {
    // minimiser (1e-3, 1) of (x1 - 1e-3)^2 + (x2 - 1)^2, from 10^12 away
    let o = Own::free(2, &eye(2, 2.0), &[-2e-3, -2.0]).row(&[1.0, 1.0], 0.0, INF);
    let x0 = [-1e12, 3e12];
    let s = solve(&Problem { x0: Some(&x0), ..o.p() }, &Options::default(), &|| false).unwrap();
    assert_eq!(s.verdict, Verdict::Global);
    assert!((s.x[0] - 1e-3).abs() < 1e-9 && (s.x[1] - 1.0).abs() < 1e-9, "{:?}", s.x);
}

#[test]
fn cancel_at_every_poll() {
    let o = random(&mut Rng(5), 12, 8);
    let count = Cell::new(0u32);
    solve(&o.p(), &Options::default(), &|| {
        count.set(count.get() + 1);
        false
    })
    .unwrap();
    let total = count.get();
    assert!(total > 20);
    for k in 0..total {
        let c = Cell::new(0u32);
        let r = solve(&o.p(), &Options::default(), &|| {
            c.set(c.get() + 1);
            c.get() > k
        });
        assert_eq!(r.unwrap_err(), Error::Cancelled);
        assert_eq!(c.get(), k + 1, "asked again after saying yes");
    }
}

/// A callback that says yes once and then no again stops the run as well: the long passes leave early on a yes, and nothing made of what
/// they left may come back as an answer.  Problems of every kind of end, so that each pass is met.
#[test]
fn one_yes_is_remembered() {
    for seed in 0..60 {
        let mut o = random(&mut Rng(seed + 1), 1 + seed as usize % 9, seed as usize % 7);
        if seed % 3 == 0 {
            let ones = vec![1.0; o.n];
            o = o.row(&ones, 1e3, INF).row(&ones, -INF, -1e3);
        }
        let count = Cell::new(0u32);
        let _ = solve(&o.p(), &Options::default(), &|| {
            count.set(count.get() + 1);
            false
        });
        for k in 0..count.get() {
            let c = Cell::new(0u32);
            let r = solve(&o.p(), &Options::default(), &|| {
                c.set(c.get() + 1);
                c.get() == k + 1
            });
            assert_eq!(r.unwrap_err(), Error::Cancelled, "seed {seed}, question {k}");
        }
    }
}

#[test]
fn every_iteration_limit() {
    let mut r = Rng(6);
    for _ in 0..20 {
        let o = random(&mut r, 8, 6);
        let full = o.ok();
        let mut last = INF;
        for k in 0..=full.iterations {
            let s = solve(&o.p(), &Options { max_iter: Some(k), ..Options::default() }, &|| false).unwrap();
            match s.verdict {
                Verdict::IterationLimit { feasible } => {
                    assert!(k < full.iterations);
                    if feasible {
                        // phase 2 is a descent method on feasible points
                        assert!(s.residuals.rows <= 1e-7 && s.residuals.bounds == 0.0);
                        assert!(s.objective <= last + 1e-6);
                        last = s.objective;
                    }
                }
                _ => assert_eq!(s, full),
            }
        }
        assert_eq!(o.ok(), full, "same data, same answer");
    }
}

#[test]
fn no_panic_on_garbage() {
    // extreme, subnormal, huge and equal numbers, in every place: any answer but a panic or a hang
    let pool = [0.0, 1.0, -1.0, 3.0, -0.0, 1e-8, 1e8, -1e30, -1e-30, 1e-160, 1e150, 5e-324, 1e-320, -1e160, 1e300, f64::MAX, f64::MIN, INF, -INF, f64::NAN];
    let mut r = Rng(8);
    let mut seen = [0u32; 3];
    for t in 0..30000u32 {
        let n = 1 + r.below(5) as usize;
        let m = r.below(6) as usize;
        // most draws from the tame end, so that many problems get past the checks
        let span = [5u64, 6, 7, 11, 20][(t % 5) as usize];
        let mut v = |k: usize| -> Vec<f64> { (0..k).map(|_| pool[r.below(span) as usize]).collect() };
        let mut h = v(n * n);
        let (g, a, mut cl, mut cu, mut l, mut u, x0) = (v(n), v(m * n), v(m), v(m), v(n), v(n), v(n));
        if t % 16 != 0 {
            for i in 0..n {
                for j in 0..i {
                    h[i * n + j] = h[j * n + i];
                }
            }
            for (lo, hi) in [(&mut cl, &mut cu), (&mut l, &mut u)] {
                for (a, b) in lo.iter_mut().zip(hi.iter_mut()) {
                    if *a > *b {
                        std::mem::swap(a, b);
                    }
                }
            }
        }
        let p = Problem { n, m, h: &h, g: &g, a: &a, cl: &cl, cu: &cu, l: &l, u: &u, x0: if t % 3 == 0 { Some(&x0) } else { None } };
        match solve(&p, &Options::default(), &|| false) {
            Err(_) => seen[0] += 1,
            Ok(s) => {
                seen[if s.verdict == Verdict::Unresolved { 1 } else { 2 }] += 1;
                assert_eq!((s.x.len(), s.y.len(), s.z.len()), (n, m, n));
                assert!(s.x.iter().zip(l.iter().zip(&u)).all(|(x, (l, u))| l <= x && x <= u));
            }
        }
    }
    println!("errors {}, unresolved {}, answered {}", seen[0], seen[1], seen[2]);
    assert!(seen[2] > 10000 && seen[1] < seen[2] / 10);
}

// The tests below are the findings of review round 1; each fails on the code of that round.

const TINY: f64 = 5e-324;

/// largest residual of a KKT answer against the terms of its own component is within the promise
fn sound(s: &Solution) -> bool {
    s.residuals.stationarity_rel <= 1e-6 && s.residuals.rows_rel <= 2e-8
}

#[test]
fn a_flat_direction_is_no_tiny_curvature() {
    // d = (1, 0) falls for ever; the null-space vector (1, 1e-17) used to show a "curvature" of 1e-17, and a minimiser at x1 = 1e17
    let o = Own { l: vec![-INF, -3.0], ..Own::free(2, &[0.0, 3.0, 3.0, -4.0], &[-3.0, 3.0]) }.row(&[-3.0, 1.0], -INF, -1.0);
    let s = o.ok();
    let Verdict::Unbounded(r) = s.verdict else { panic!("{:?}", s.verdict) };
    assert!(r.exact && r.kind == RayKind::Linear && r.d == [1.0, 0.0]);
}

#[test]
fn small_integer_problems_are_answered() {
    // entries up to 3, half of the bounds missing: no Unresolved, no iteration limit, no residual as large as its terms
    let mut r = Rng(11);
    let mut kkt = 0;
    for t in 0..20000 {
        let (n, m) = (1 + r.below(5) as usize, r.below(6) as usize);
        let mut o = random(&mut r, n, m);
        for v in o.l.iter_mut().chain(o.cl.iter_mut()) {
            if r.below(2) == 0 {
                *v = -INF;
            }
        }
        for v in o.u.iter_mut().chain(o.cu.iter_mut()) {
            if r.below(2) == 0 {
                *v = INF;
            }
        }
        let s = o.ok();
        assert!(!matches!(s.verdict, Verdict::Unresolved | Verdict::IterationLimit { .. }), "{t}: {:?} {o:?}", s.verdict);
        if matches!(s.verdict, Verdict::Global | Verdict::NearGlobal | Verdict::StrictLocal | Verdict::KktPoint) {
            assert!(sound(&s), "{t}: {:?}", s.residuals);
            kkt += 1;
        }
    }
    assert!(kkt > 5000);
}

#[test]
fn zero_solutions_are_resolved() {
    let o = Own { l: vec![-4.0, -5.0], u: vec![6.0, INF], ..Own::free(2, &[2.0, 0.0, 0.0, -1.0], &[-2.0, 0.0]) }
        .row(&[-3.0, 0.0], -INF, 0.0)
        .row(&[-3.0, -2.0], -INF, -3.0)
        .row(&[1.0, 0.0], -INF, 1.0);
    assert!(matches!(o.ok().verdict, Verdict::Unbounded(_)));
    let o = Own { l: vec![0.0, -5.0], u: vec![0.0, 2.0], ..Own::free(2, &[3.0, 4.0, 4.0, -3.0], &[-2.0, 0.0]) }
        .row(&[2.0, -3.0], 0.0, 0.0)
        .row(&[2.0, -6.0], 0.0, 0.0);
    let s = solve(&Problem { x0: Some(&[-3.0, 3.0]), ..o.p() }, &Options::default(), &|| false).unwrap();
    assert_eq!((s.verdict, s.x), (Verdict::StrictLocal, vec![0.0, 0.0]));
    let o = Own { l: vec![0.0, -4.0, -INF], u: vec![0.0, INF, 6.0], ..Own::free(3, &[1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0], &[0.0; 3]) }
        .row(&[3.0, 0.0, 3.0], 3.0, 3.0)
        .row(&[0.0, 0.0, -3.0], -3.0, -3.0);
    assert_eq!(o.ok().verdict, Verdict::Global);
}

#[test]
fn no_cycling_on_a_small_convex_problem() {
    let o = Own { l: vec![-INF, 0.0, 1.0], u: vec![INF, 1.0, 4.0], ..Own::free(3, &[2.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0], &[2.0, 4.0, 0.0]) }
        .row(&[-1.0, 3.0, 0.0], 1.0, INF)
        .row(&[0.0, 2.0, 0.0], 2.0, INF)
        .row(&[1.0, -3.0, 0.0], -3.0, -1.0);
    let s = solve(&Problem { x0: Some(&[0.0, 0.0, 2.0]), ..o.p() }, &Options::default(), &|| false).unwrap();
    assert_eq!((s.verdict, s.objective), (Verdict::Global, 4.0));
}

#[test]
fn a_large_gradient_entry_hides_no_other() {
    let s = Own::cube(2, &[0.0; 4], &[-1.0, 1e9], 0.0, 1.0).ok();
    assert_eq!((s.verdict, s.x), (Verdict::Global, vec![1.0, 0.0]));
    let s = Own::cube(2, &[1.0, 0.0, 0.0, -1e20], &[1.0, 1e20], -9.0, 9.0).ok();
    assert_eq!((&s.verdict, s.x[0]), (&Verdict::StrictLocal, -1.0));
}

#[test]
fn subnormal_unsymmetric_entries_prove_nothing_false() {
    let e = TINY;
    for h in [
        [2.0 * e, e, 0.0, 2.0 * e, e, 0.0, 0.0, 0.0, 1.0],
        [e, e, 0.0, 2.0 * e, e, 0.0, 0.0, 0.0, 1.0],
        [1.0, 0.0, 0.0, 0.0, 0.0, e, 0.0, 0.0, 0.0],
        [1.0, 0.0, 0.0, 0.0, 3.0 * e, 5.0 * e, 0.0, 4.0 * e, 6.0 * e],
    ] {
        assert_eq!(convexity(&h, 3, &|| false).unwrap(), Convexity::NotConvex, "{h:?}");
        let s = Own::free(3, &h, &[0.0; 3]).ok();
        assert!(matches!(&s.verdict, Verdict::Unbounded(r) if r.exact), "{:?}", s.verdict);
    }
    // antisymmetric rounding: the symmetric part is 0 there
    assert_eq!(convexity(&[0.0, e, -e, 1.0], 2, &|| false).unwrap(), Convexity::Semidefinite);
}

#[test]
fn an_overflow_is_no_proof_of_infeasibility() {
    for (a, b) in [(1e-200, 1e10), (1e-217, 2.0), (1e-150, 1e90)] {
        // x1 = 2 b / a is feasible
        let o = Own { l: vec![-INF, -1.0], u: vec![INF, 0.0], ..Own::free(2, &[0.0; 4], &[0.0; 2]) }.row(&[a, 1.0], b, INF).row(&[1.0 / a, 0.0], -INF, INF);
        if let Verdict::Infeasible(f) = o.ok().verdict {
            assert!(f.radius.is_finite() && f.radius * f.unit[0] < 2.0 * b / a, "{f:?}");
        }
    }
}

#[test]
fn multipliers_have_their_signs_and_farkas_vectors_their_value() {
    let mut r = Rng(12);
    let (mut upper, mut farkas) = (0, 0);
    for _ in 0..3000 {
        let (n, m) = (1 + r.below(4) as usize, 1 + r.below(5) as usize);
        let o = random(&mut r, n, m);
        let s = o.ok();
        if let Verdict::Infeasible(f) = &s.verdict {
            farkas += 1;
            // the box is bounded, so y'(Ax) + z'x = rho'x with rho = 0 up to rounding, and the bounds' value must beat it
            let end = |v: f64, lo: f64, hi: f64| if v > 0.0 { v * lo } else { v * hi };
            let value: f64 = (0..m).map(|i| end(f.y[i], o.cl[i], o.cu[i])).sum::<f64>() + (0..n).map(|j| end(f.z[j], o.l[j], o.u[j])).sum::<f64>();
            let left: f64 = (0..n).map(|j| 3.0 * ((0..m).map(|i| o.a[i * n + j] * f.y[i]).sum::<f64>() + f.z[j]).abs()).sum();
            assert!(value > left && f.margin <= value * (1.0 + 1e-9), "{f:?}");
            continue;
        }
        assert!(sound(&s), "{:?}", s.residuals);
        for &(c, side) in &s.working_set {
            let v = if c < n { s.z[c] } else { s.y[c - n] };
            upper += u32::from(side == Side::Upper && v < 0.0);
            assert!(match side {
                Side::Lower => v >= 0.0,
                Side::Upper => v <= 0.0,
                Side::Equal => true,
            });
        }
    }
    assert!(upper > 500 && farkas > 100, "{upper} {farkas}");
}

#[test]
fn no_iteration_is_counted_when_none_is_allowed() {
    let o = Own::cube(2, &eye(2, 1.0), &[1.0, 1.0], -5.0, 5.0);
    let s = solve(&o.p(), &Options { max_iter: Some(0), ..Options::default() }, &|| false).unwrap();
    assert_eq!((s.verdict, s.iterations), (Verdict::IterationLimit { feasible: true }, 0));
}

// The tests below are the findings of review round 2 and their relatives; each fails on the code of that round.

const FAR: f64 = 1.7e9;

/// min x2, x2 - x1 >= d, lo <= x <= up
fn pair(d: f64, lo: f64, up: f64) -> Own {
    Own { l: vec![lo; 2], u: vec![up; 2], ..Own::free(2, &[0.0; 4], &[0.0, 1.0]) }.row(&[-1.0, 1.0], d, INF)
}

#[test]
fn a_flat_direction_is_no_tiny_curvature_for_a_long_direction() {
    // d = (28, 11, -24, -28): Hd = 0, g'd = -28; the curvature came out as 1e-14 and a "minimiser" at 1e14
    let h = [41.0, -4.0, 32.0, 12.0, -4.0, 32.0, -4.0, 12.0, 32.0, -4.0, 25.0, 9.0, 12.0, 12.0, 9.0, 9.0];
    let o = Own::free(4, &h, &[-1.0, 0.0, 0.0, 0.0]).row(&[-2.0, -2.0, -4.0, 4.0], -INF, 0.0).row(&[2.0, -4.0, 2.0, -2.0], 0.0, INF);
    let Verdict::Unbounded(r) = o.ok().verdict else { panic!("{:?}", o.ok()) };
    assert!(r.kind == RayKind::Linear && r.d[0] > 0.0, "{r:?}");
}

#[test]
fn a_far_start_does_not_move_the_minimum_of_a_singular_problem() {
    let far = |o: &Own, x0: &[f64]| solve(&Problem { x0: Some(x0), ..o.p() }, &Options::default(), &|| false).unwrap();
    let o = Own { l: vec![-2.0, -INF], ..Own::free(2, &[9.0, -15.0, -15.0, 25.0], &[5.0, 0.0]) };
    let s = far(&o, &[515260604.141643, 222265218.83384553]);
    assert_eq!((&s.verdict, s.x[0]), (&Verdict::Global, -2.0));
    assert!((s.objective + 10.0).abs() < 1e-12, "{}", s.objective);
    // H = v v', v = (2, -2, -1): d = (1, 1, 0) falls for ever
    let h = [4.0, -4.0, -2.0, -4.0, 4.0, 2.0, -2.0, 2.0, 1.0];
    let o = Own { u: vec![INF, INF, -1.0], ..Own::free(3, &h, &[0.0, -2.0, -1.0]) };
    for k in 3..=12 {
        let t = 10f64.powi(k);
        assert!(matches!(far(&o, &[t, 3.0 * t, -2.0 * t]).verdict, Verdict::Unbounded(_)), "start {t:e}");
    }
    // the iterations of both runs together stay below the limit
    for k in 0..12 {
        let s = solve(&Problem { x0: Some(&[1e9, 3e9, -2e9]), ..o.p() }, &Options { max_iter: Some(k), ..Options::default() }, &|| false).unwrap();
        assert!(s.iterations <= k);
    }
}

#[test]
fn a_small_difference_of_large_variables_is_not_missed() {
    for (d, lo) in [(1.0, FAR), (0.01, 1e7), (0.001, 1e6), (2.0, 4e12)] {
        let s = pair(d, lo, INF).ok();
        assert_eq!(s.verdict, Verdict::Global);
        assert!((s.x[1] - s.x[0] - d).abs() <= 1e-6 * d + 4.0 * f64::EPSILON * lo && s.x[0] == lo, "{d} {lo}: {:?}", s.x);
    }
    let s = Own { h: eye(2, 2.0), g: vec![-2.0 * FAR; 2], ..pair(1.0, FAR, INF) }.ok();
    assert_eq!((s.verdict, s.x[1] - s.x[0]), (Verdict::Global, 1.0));
    // six tasks, each at least 2 after the one before
    let tasks = |up: f64| {
        let mut o = Own { l: vec![FAR; 6], u: vec![up; 6], ..Own::free(6, &[0.0; 36], &[0.0, 0.0, 0.0, 0.0, 0.0, 1.0]) };
        for i in 0..5 {
            let mut a = [0.0; 6];
            (a[i], a[i + 1]) = (-1.0, 1.0);
            o = o.row(&a, 2.0, INF);
        }
        o.ok()
    };
    assert_eq!((tasks(INF).verdict, tasks(INF).objective), (Verdict::Global, FAR + 10.0));
    // no feasible point: 10 s do not fit into 5 s
    assert!(matches!(tasks(FAR + 5.0).verdict, Verdict::Infeasible(f) if f.radius == INF));
    assert!(matches!(pair(1.0, FAR, INF).row(&[-1.0, 1.0], -INF, 0.5).ok().verdict, Verdict::Infeasible(_)));
    // the bound of the row is large as well
    let sum = |up: f64| Own { l: vec![FAR; 2], u: vec![up; 2], ..Own::free(2, &[0.0; 4], &[1.0, 1.0]) }.row(&[1.0, 1.0], 2.0 * FAR + 1.0, INF).ok();
    assert_eq!((sum(INF).verdict, sum(INF).objective), (Verdict::Global, 2.0 * FAR + 1.0));
    assert!(matches!(sum(FAR + 0.2).verdict, Verdict::Infeasible(_)));
}

#[test]
fn a_small_slope_beside_large_terms_is_not_missed() {
    // f = (x1 - x2)^2/2 + 2 x1 - x2 on x >= t: x2 = x1 + 1; at x1 = x2 the slope -1 is 3e-10 of its terms
    let s = Own { l: vec![FAR; 2], ..Own::free(2, &[1.0, -1.0, -1.0, 1.0], &[2.0, -1.0]) }.ok();
    assert_eq!((s.verdict, s.x), (Verdict::Global, vec![FAR, FAR + 1.0]));
}

#[test]
fn a_bound_missed_within_the_tolerance_is_found() {
    // x2 >= 1700000001 was taken for active at 1.7e9; moving x2 back to its bound then left a slope of 9
    let o = Own { l: vec![-2.0 * FAR, FAR + 1.0], ..Own::free(2, &[4.0, -6.0, -6.0, 9.0], &[14.0 * FAR + 1.0, -21.0 * FAR]) };
    let s = o.ok();
    assert_eq!((s.verdict, s.x), (Verdict::Global, vec![1.25 - 2.0 * FAR, FAR + 1.0]));
}

#[test]
fn a_working_bound_is_met_exactly() {
    // x3 stayed 1 away from its lower bound, with a multiplier of 2 there, in a KKT verdict
    let h = [0.0, 0.0, 2.0, 2.0, 0.0, 1.0, 1.0, 1.0, 2.0, 1.0, -1.0, -1.0, 2.0, 1.0, -1.0, 1.0];
    let t = FAR;
    let o = Own { l: vec![-t - 2.0, t - 1.0, -t - 1.0, -t - 2.0], u: vec![1.0 - t, t - 1.0, 1.0 - t, -t - 2.0], ..Own::free(4, &h, &[4.0 * t, t + 2.0, -t - 2.0, t + 2.0]) }
        .row(&[-2.0, -2.0, -1.0, 2.0], -INF, -t - 1.0)
        .row(&[1.0, 0.0, -2.0, 2.0], -t - 3.0, INF);
    let s = o.ok();
    assert!(!matches!(s.verdict, Verdict::Unresolved), "{s:?}");
    for (c, side) in s.working_set.into_iter().filter(|w| w.0 < 4) {
        assert_eq!(s.x[c], if side == Side::Upper { o.u[c] } else { o.l[c] }, "variable {c}");
    }
}

#[test]
fn moving_the_origin_changes_no_answer() {
    // small integer problems, and the same with x = w + t v: all data stay exact integers
    let mut r = Rng(21);
    let mut seen = [0u32; 3];
    for i in 0..4000 {
        let (n, m) = (1 + r.below(3) as usize, r.below(4) as usize);
        let c: Vec<f64> = (0..n * n).map(|_| r.int(2)).collect();
        let mut o = random(&mut r, n, m);
        // H = C'C, often singular
        for (j, v) in o.h.iter_mut().enumerate() {
            *v = (0..n - usize::from(n > 1)).map(|k| c[k * n + j / n] * c[k * n + j % n]).sum();
        }
        for v in o.u.iter_mut().chain(o.cu.iter_mut()) {
            if r.below(2) == 0 {
                *v = INF;
            }
        }
        let s: Vec<f64> = (0..n).map(|_| FAR * r.int(2)).collect();
        let by = |row: &[f64]| row.iter().zip(&s).map(|(a, b)| a * b).sum::<f64>();
        let mut q = o.clone();
        for j in 0..n {
            q.g[j] -= by(&o.h[j * n..(j + 1) * n]);
            q.l[j] += s[j];
            q.u[j] += s[j];
        }
        for k in 0..m {
            let t = by(&o.a[k * n..(k + 1) * n]);
            q.cl[k] += t;
            q.cu[k] += t;
        }
        let (a, b) = (o.ok(), q.ok());
        match (&a.verdict, &b.verdict) {
            (_, Verdict::Unresolved) => seen[0] += 1,
            (Verdict::Infeasible(_), Verdict::Infeasible(_)) | (Verdict::Unbounded(_), Verdict::Unbounded(_)) => seen[1] += 1,
            (Verdict::Global, Verdict::Global) => {
                seen[2] += 1;
                let w: Vec<f64> = b.x.iter().zip(&s).map(|(x, s)| x - s).collect();
                let f: f64 = (0..n).map(|j| w[j] * (o.g[j] + 0.5 * (0..n).map(|k| o.h[j * n + k] * w[k]).sum::<f64>())).sum();
                assert!((f - a.objective).abs() <= 1e-4, "{i}: {f} for {}", a.objective);
            }
            v => panic!("{i}: {v:?} {o:?}"),
        }
    }
    assert!(seen[0] < 80 && seen[1] > 500 && seen[2] > 1500, "{seen:?}");
}

#[test]
fn a_slope_below_the_rounding_errors_is_no_optimum() {
    // f = (x1 - x2)^2/2 - x2/4 falls along (1, 1); at 2^60 (1, 1) the slope 1/4 is 2^-62 of its terms, below their rounding errors
    let t = 2f64.powi(60);
    for l in [vec![t, -INF], vec![t, t]] {
        let s = Own { l, ..Own::free(2, &[1.0, -1.0, -1.0, 1.0], &[0.0, -0.25]) }.ok();
        assert!(matches!(s.verdict, Verdict::Unresolved | Verdict::Unbounded(_)), "{:?}", s.verdict);
    }
}

#[test]
fn a_ray_leaves_no_row_slowly() {
    // x1 <= (1 - 1e-12) x2 + 1 and x2 <= x1 give x <= 1e12, but (1, 1) leaves the first row at the rate 1e-12 only
    let o = Own { l: vec![0.0; 2], ..Own::free(2, &[0.0; 4], &[-1.0, -1.0]) }.row(&[1.0, -(1.0 - 1e-12)], -INF, 1.0).row(&[-1.0, 1.0], -INF, 0.0);
    assert!(!matches!(o.ok().verdict, Verdict::Unbounded(_)));
}

#[test]
fn small_components_beside_large_ones_are_resolved() {
    // the last Newton steps: gradient components of size 1 beside 3e5
    let o = Own { l: vec![-4.0, 99997.0], u: vec![INF, 100006.0], ..Own::free(2, &[3.0, 0.0, 0.0, 3.0], &[-1.0, -300002.0]) }
        .row(&[0.0, -1.0], -INF, INF)
        .row(&[1.0, -2.0], -200000.0, -199999.0);
    assert_eq!(o.ok().verdict, Verdict::Global);
    // the correction of the multipliers: components of very different units
    let o = Own { l: vec![0.0, -5.960464477539063e-08, -0.0001220703125], u: vec![0.0001220703125, -5.960464477539063e-08, INF], ..Own::free(3, &[0.0, 0.0, 0.0, 0.0, 3.6893488147419103e+19, 0.0, 0.0, 0.0, 4398046511104.0], &[268435456.0, 824633720832.0, 536870912.0]) }
        .row(&[0.1875, 0.0, -0.0625], -1.1444091796875e-05, -1.1444091796875e-05);
    let s = solve(&Problem { x0: Some(&[0.000244140625, 8.940696716308594e-08, 0.000244140625]), ..o.p() }, &Options::default(), &|| false).unwrap();
    assert_eq!(s.verdict, Verdict::Global);
}

#[test]
fn an_answer_refused_far_out_is_found_from_0() {
    let o = Own { l: vec![-1.0, -INF, -INF], u: vec![-1.0, INF, INF], ..Own::free(3, &[5.0, -1.0, -1.0, -1.0, 10.0, 10.0, -1.0, 10.0, 10.0], &[3.0, 0.0, 0.0]) }.row(&[0.0; 3], -2.0, 2.0);
    let s = solve(&Problem { x0: Some(&[-40474376495.947876, -549837214500.4927, -909231048438.1405]), ..o.p() }, &Options::default(), &|| false).unwrap();
    assert_eq!(s.verdict, Verdict::Global);
    assert!((s.objective + 0.55).abs() < 1e-12);
    // an indefinite one
    let o = Own { l: vec![-1.0, -INF], u: vec![INF, 0.0], ..Own::free(2, &[-1.0, 1.0, 1.0, 0.0], &[1.0, -1.0]) }
        .row(&[0.0, 0.0], -2.0, INF)
        .row(&[1.0, 0.0], -INF, 1.0)
        .row(&[0.0, 0.0], -INF, 2.0);
    let s = solve(&Problem { x0: Some(&[-98376979747763.0, -90597213760363.0]), ..o.p() }, &Options::default(), &|| false).unwrap();
    assert_eq!(s.verdict, Verdict::StrictLocal);
    // here x stayed near 1e11 along a flat direction, where the rows hold up to 1e-5 only: f = -4.50001
    let mut h = [0.0; 36];
    for i in [0, 2, 3] {
        for j in [0, 2, 3] {
            h[6 * i + j] = 1.0;
        }
    }
    let o = Own { l: vec![-2.0, -INF, -INF, -INF, -INF, -INF], u: vec![1.0, INF, INF, INF, 1.0, INF], ..Own::free(6, &h, &[-1.0, 1.0, 0.0, 0.0, -1.0, 0.0]) }
        .row(&[-1.0, -1.0, 1.0, 1.0, -1.0, 0.0], -1.0, 0.0)
        .row(&[-1.0, -1.0, 1.0, 1.0, -1.0, 0.0], -1.0, -1.0)
        .row(&[0.0, 0.0, -1.0, 1.0, 1.0, 1.0], -2.0, -1.0);
    let x0 = [829207238765.5315, -52031198089.58508, 389526673740.3762, 962010917326.8596, 23393222694.173584, -660787617335.648];
    let s = solve(&Problem { x0: Some(&x0), ..o.p() }, &Options::default(), &|| false).unwrap();
    assert_eq!(s.verdict, Verdict::Global);
    assert!((s.objective + 4.5).abs() < 1e-12, "{}", s.objective);
}

// The tests below are the findings of review round 3 and their relatives. All fail on the code of that round but three, which guard parts
// of the repair: a_wrong_multiplier_beside_large_terms_is_not_missed, a_minimiser_that_rounding_hides_is_not_reported and
// newton_steps_end_at_the_rounding_level.

/// 1/2|x - c|^2 + rho/2 (sum x - 1)^2 and its minimiser on x >= lo (0 or -inf): max(c - t, 0), t = rho (sum x - 1)
fn penalty(n: usize, rho: f64, lo: f64) -> (Own, Vec<f64>) {
    let c: Vec<f64> = (1..=n).map(|i| ((i as f64).sin() * 64.0).round() / 64.0).collect();
    let h: Vec<f64> = (0..n * n).map(|t| rho + f64::from(u8::from(t % (n + 1) == 0))).collect();
    let g: Vec<f64> = c.iter().map(|v| -(v + rho)).collect();
    let mut sorted = c.clone();
    sorted.sort_by(|a, b| b.total_cmp(a));
    let (mut sum, mut t) = (0.0, 0.0);
    for (k, v) in sorted.iter().enumerate() {
        // t (1/rho + k) = sum of the k largest - 1
        let next = (sum + v - 1.0) / (1.0 / rho + k as f64 + 1.0);
        if lo == 0.0 && *v <= next {
            break;
        }
        (sum, t) = (sum + v, next);
    }
    let x = c.iter().map(|v| (v - t).max(lo)).collect();
    (Own { l: vec![lo; n], ..Own::free(n, &h, &g) }, x)
}

#[test]
fn a_residual_small_against_its_terms_is_no_excuse() {
    // the data are exact; errors of x were 0.05 to 1, with a residual 1e-12 of its terms
    for (n, rho) in [(5, 1e13), (30, 1e12), (100, 1e9), (120, 1e10)] {
        for lo in [-INF, 0.0] {
            let (o, x) = penalty(n, rho, lo);
            let s = o.ok();
            assert_eq!((&s.verdict, s.convexity, s.strict), (&Verdict::Global, Convexity::Definite, true));
            let e = s.x.iter().zip(&x).map(|(a, b)| (a - b).abs()).fold(0.0, f64::max);
            assert!(e < 1e-9, "n = {n}, rho = {rho:e}, l = {lo}: error {e:e}");
        }
    }
}

#[test]
fn a_wrong_multiplier_beside_large_terms_is_not_missed() {
    // x1 = x2 = 1 up to 1/rho; x3 >= 0 is not active: its multiplier there is -1/4, 1e-13 of the terms
    let rho = 1e12;
    let o = Own { l: vec![-INF, -INF, 0.0], ..Own::free(3, &[rho + 1.0, rho, 0.0, rho, rho + 1.0, 1.0, 0.0, 1.0, 4.0], &[-2.0 * rho, -2.0 * rho, -1.25]) };
    // x1 = 1 + a, x2 = 1 + b, 4 x3 = 5/4 - x2: solved by elimination, a + b = O(1/rho)
    let s = o.ok();
    assert_eq!(s.verdict, Verdict::Global);
    // sum = 2 - e, x1 = rho e, x2 + x3 = rho e: x1 = x2 + x3, 4 x3 + x2 = 5/4, x1 + x2 = 2
    let x3 = 1.0 / 14.0;
    for (a, b) in s.x.iter().zip([1.0 + x3 / 2.0, 1.0 - x3 / 2.0, x3]) {
        assert!((a - b).abs() < 1e-9, "{:?}", s.x);
    }
}

#[test]
fn a_wrong_multiplier_below_the_tolerance_leaves() {
    // H = 2^43 v v' + e1 e1', v = (1, 2): the minimiser (-2, 1) is free; the row -x1 + 2 x2 >= 2 with the multiplier -1/4 (terms of 2^44) was
    // kept, and Global given at (-1, 1/2), where f is -3/8 instead of -1/2
    let r = 2f64.powi(43);
    let o = Own { l: vec![-3.0, -1.0], ..Own::free(2, &[r + 1.0, 2.0 * r + 1.0, 2.0 * r + 1.0, 4.0 * r + 1.0], &[2.0, 3.0]) }.row(&[-1.0, 2.0], 2.0, INF);
    let s = o.ok();
    assert_eq!(s.verdict, Verdict::Global);
    assert!((s.x[0] + 2.0).abs() < 1e-9 && (s.x[1] - 1.0).abs() < 1e-9 && (s.objective + 0.5).abs() < 1e-9, "{:?} {}", s.x, s.objective);
}

#[test]
fn newton_steps_end_at_the_rounding_level() {
    // the solution is 0; steps of 1e-49 made of rounding errors ended as Unresolved
    let h = [2.0, 0.0, 0.0, -2.0, 1.0, 0.0, 2.0, 0.0, 0.0, -1.0, 0.0, 0.0, 0.0, 0.0, 0.0, -2.0, 0.0, 0.0, 2.0, -1.0, 1.0, -1.0, 0.0, -1.0, 1.0];
    let o = Own { l: vec![-INF, -1.0, 0.0, -2.0, -1.0], u: vec![2.0, 2.0, 2.0, 2.0, 2.0], ..Own::free(5, &h, &[0.0, 0.0, 1.0, 0.0, 0.0]) }
        .row(&[0.0, 1.0, -1.0, 1.0, -1.0], -INF, 2.0)
        .row(&[1.0, -1.0, -1.0, 1.0, 0.0], -1.0, INF)
        .row(&[0.0, 0.0, 1.0, 0.0, 1.0], 0.0, 0.0)
        .row(&[1.0, 1.0, 1.0, 1.0, -1.0], -INF, 2.0)
        .row(&[0.0, -1.0, 0.0, -1.0, -1.0], 0.0, INF)
        .row(&[-1.0, -1.0, -1.0, -1.0, 0.0], -1.0, 1.0);
    let s = o.ok();
    assert_eq!((s.verdict, s.objective), (Verdict::Global, 0.0));
}

#[test]
fn a_definite_problem_has_no_ray() {
    for (h, g) in [([1e13, 1e13, 1e13, 1e13 + 1.0], [0.0, -1.0]), ([1e15, 1e15, 1e15, 1e15 + 1.0], [0.0, -1.0])] {
        let s = Own::free(2, &h, &g).ok();
        assert_eq!((&s.verdict, s.convexity, s.inertia.positive, s.strict), (&Verdict::Global, Convexity::Definite, 2, true));
        assert!((s.x[0] + 1.0).abs() < 1e-14 && (s.x[1] - 1.0).abs() < 1e-14 && (s.objective + 0.5).abs() < 1e-14, "{s:?}");
    }
    let s = Own::free(2, &[1.0, 1.0, 1.0, 1.0 + 1e-13], &[1.0, 0.0]).ok();
    // d = 1e-13 as the sum has it: x2 = 1/d, x1 = -1 - 1/d
    let d = (1.0 + 1e-13) - 1.0;
    assert!(s.verdict == Verdict::Global && (s.x[1] * d - 1.0).abs() < 1e-9 && (s.objective * d * 2.0 + 1.0).abs() < 1e-9, "{s:?}");
    // the same block beside a singular one, and beside a concave one on a box: no ray either
    for (h33, lo, up) in [(0.0, -INF, INF), (-1.0, -1.0, 1.0)] {
        let h = [1e15, 1e15, 0.0, 1e15, 1e15 + 1.0, 0.0, 0.0, 0.0, h33];
        let s = Own { l: vec![-INF, -INF, lo], u: vec![INF, INF, up], ..Own::free(3, &h, &[0.0, -1.0, 0.0]) }.ok();
        assert!(!matches!(s.verdict, Verdict::Unbounded(_)), "{s:?}");
    }
    // normal equations of polynomial fits of degree 9
    let mut r = Rng(31);
    let mut global = 0;
    for _ in 0..60 {
        let t: Vec<f64> = (0..30).map(|_| r.below(1 << 30) as f64 / (1u64 << 30) as f64).collect();
        let e = |i: usize| t.iter().map(|t| t.powi(i as i32)).sum::<f64>();
        let h: Vec<f64> = (0..100).map(|k| e(k / 10 + k % 10)).collect();
        let g: Vec<f64> = (0..10).map(|i| -t.iter().map(|t| t.powi(i) * (3.0 * t).sin()).sum::<f64>()).collect();
        let s = Own::free(10, &h, &g).ok();
        if s.convexity == Convexity::Definite {
            assert!(matches!(s.verdict, Verdict::Global | Verdict::Unresolved), "{s:?}");
            global += u32::from(s.verdict == Verdict::Global);
        }
    }
    assert!(global > 40, "{global}");
}

#[test]
fn a_minimiser_that_rounding_hides_is_not_reported() {
    // definite by its last bits only; the minimiser is near 1e16, and x was wrong by more than half of it
    let h = [0.48999999999999994, -0.42, 0.35, -0.35, -0.42, 0.36, -0.3, 0.3, 0.35, -0.3, 0.25, -0.25, -0.35, 0.3, -0.25, 0.25];
    let s = Own::free(4, &h, &[0.2, 0.1, 0.5, -0.5]).ok();
    assert!(!matches!(s.verdict, Verdict::Global | Verdict::StrictLocal | Verdict::KktPoint), "{s:?}");
}

#[test]
fn a_determinant_of_one_is_enough_or_nothing_is_claimed() {
    // Fibonacci numbers: [[c, b], [b, a]] with a c - b^2 = 1 has the inverse [[a, -b], [-b, c]] and a condition up to 1e32
    let mut f = vec![0.0, 1.0];
    while f.len() < 78 {
        f.push(f[f.len() - 1] + f[f.len() - 2]);
    }
    let mut global = 0;
    for n in (4..78).step_by(2) {
        let (a, b, c) = (f[n - 1], f[n], f[n + 1]);
        for (g, want) in [([0.0, -1.0], [-b, c]), ([1.0, 0.0], [-a, b])] {
            let s = Own::free(2, &[c, b, b, a], &g).ok();
            assert_eq!(s.convexity, Convexity::Definite);
            match s.verdict {
                Verdict::Global => {
                    global += 1;
                    assert!((0..2).all(|i| (s.x[i] - want[i]).abs() <= 1e-5 * want[i].abs()), "{n}: {:?} for {want:?}", s.x);
                }
                v => assert!(v == Verdict::Unresolved && n > 50, "{n}: {v:?}"),
            }
        }
    }
    assert!(global >= 50, "{global}");
}

#[test]
fn a_flat_direction_is_released_once() {
    // H = C'C + 1e9 v v', singular: a long flat direction was released and found flat again up to the iteration limit
    let h = [
        4000000004.0, -1999999996.0, -4.0, -6.0, 1999999998.0, -1999999996.0, 1000000004.0, -4.0, -6.0, -1000000002.0, -4.0, -4.0, 4.0, 6.0, 2.0, -6.0, -6.0,
        6.0, 9.0, 3.0, 1999999998.0, -1000000002.0, 2.0, 3.0, 1000000001.0,
    ];
    let o = Own { l: vec![-2.0, -1.0, 0.0, -1.0, -1.0], ..Own::free(5, &h, &[1999999999.0, -1000000003.0, 5.0, -3.0, 1000000001.0]) }
        .row(&[3.0, -2.0, 2.0, -3.0, -1.0], -1.0, INF)
        .row(&[3.0, 3.0, -3.0, 2.0, 2.0], -3.0, INF);
    let s = o.ok();
    assert!(!matches!(s.verdict, Verdict::IterationLimit { .. }) && s.iterations < 100, "{:?} {}", s.verdict, s.iterations);
}
