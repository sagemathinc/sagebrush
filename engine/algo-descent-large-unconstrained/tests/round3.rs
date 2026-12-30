//! Tests for the findings of the second reviews. Fixed numbers: by hand where a comment says so, else check/reference.py (40 digits).
mod common;
use common::*;
use nu_opt_large_unconstrained::*;

/// Only f, g and H.
struct Fun<F: Fn(&[f64], &mut [f64], &mut [f64]) -> f64>(usize, F);
impl<F: Fn(&[f64], &mut [f64], &mut [f64]) -> f64> Problem for Fun<F> {
    fn dim(&self) -> usize {
        self.0
    }
    fn value(&mut self, x: &[f64]) -> f64 {
        (self.1)(x, &mut vec![0.0; self.0], &mut vec![0.0; self.0 * self.0])
    }
    fn gradient(&mut self, x: &[f64], g: &mut [f64]) {
        (self.1)(x, g, &mut vec![0.0; self.0 * self.0]);
    }
    fn hessian(&mut self, x: &[f64]) -> Option<Hessian> {
        let mut h = vec![0.0; self.0 * self.0];
        (self.1)(x, &mut vec![0.0; self.0], &mut h);
        Some(Hessian::Dense(h))
    }
}
fn go(p: &mut dyn Problem, x0: &[f64], b: Option<&Bounds>, o: &Options) -> Report {
    minimize(p, x0, b, o, Hooks::default()).unwrap()
}
fn times(b: &[f64]) -> impl FnMut(&[f64], &mut [f64]) -> bool + '_ {
    move |v, o| {
        o.iter_mut().zip(b.chunks_exact(v.len())).for_each(|(o, r)| *o = r.iter().zip(v).map(|(a, b)| a * b).sum());
        true
    }
}
fn norm(v: &[f64]) -> f64 {
    v.iter().map(|x| x * x).sum::<f64>().sqrt()
}
fn near(a: f64, b: f64, tol: f64) {
    assert!((a - b).abs() <= tol * b.abs(), "{a:e} is not {b:e}");
}

/// Eigenvalues -1.2 and j/8 - 1, reflected by I - vv'/8, v = (1, ..., 1); g has the coefficients c0 and 1 + (j mod 3).
fn reflected(c0: f64) -> (Vec<f64>, Vec<f64>) {
    let n = 16;
    let h = |i: usize, j: usize| f64::from(u8::from(i == j)) - 0.125;
    let l = |k: usize| if k == 0 { -1.2 } else { k as f64 / 8.0 - 1.0 };
    let c = |k: usize| if k == 0 { c0 } else { (1 + k % 3) as f64 };
    let b = (0..n * n).map(|t| (0..n).map(|k| h(t / n, k) * l(k) * h(k, t % n)).sum()).collect();
    (b, (0..n).map(|i| (0..n).map(|k| h(i, k) * c(k)).sum()).collect())
}

/// check remark 1 and hostile F1: the lowest eigenvector is missing in g, and the Krylov space of g converges before it is exhausted.
#[test]
fn lanczos_finds_the_hard_case() {
    let o = LanczosOptions::default();
    // c0, cubic, radius or sigma, mu, value, |p|, the part of p along the lowest eigenvector
    for (c0, cubic, rad, mu, value, len, along) in [
        (0.0, false, 400.0, 1.2, -96040.024356502346727, 400.0, 399.84022941853738804),
        (0.0, true, 0.01, 1.2, -2920.024356502346727, 120.0, 119.46635116830433828),
        (1e-9, false, 400.0, 1.2000000000025010, -96040.024356902186956, 400.0, 399.84022941853903977),
        (1e-9, true, 0.01, 1.2000000000083706, -2920.0243566218130782, 120.00000000083705578, 119.46635116916363521),
    ] {
        let (b, g) = reflected(c0);
        let run = |o: &LanczosOptions| {
            if cubic { cubic_lanczos(&mut times(&b), &g, rad, o) } else { trs_lanczos(&mut times(&b), &g, rad, o) }.unwrap()
        };
        let s = run(&o);
        near(s.mu, mu, 1e-13);
        near(s.value, value, 1e-13);
        near(norm(&s.p), len, 1e-13);
        // the eigenvector is the first column of the reflection
        near((s.p[0] - s.p.iter().sum::<f64>() / 8.0).abs(), along, 1e-9);
        assert!(s.kind == SubKind::HardCase || c0 > 0.0 && s.kind == SubKind::Boundary, "{:?}", s.kind);
        // 16 for the Krylov space at most (with c0 > 0 it is everything), 16 for the eigenvector, 15 for the rest of g
        assert!(s.work <= 47 && (s.work > 16) == (c0 == 0.0), "{}", s.work);
        // the space of g alone doesn't show it; that this isn't the last word is said if the steps end during the search
        if c0 == 0.0 {
            let t = run(&LanczosOptions { restart: false, ..o });
            assert!(t.kind == SubKind::Boundary && t.value > value + 0.1 * value.abs() && t.work <= 16);
            for extra in [0, 3] {
                let u = run(&LanczosOptions { max_steps: t.work + extra, ..o });
                assert!((u.kind, u.work) == (SubKind::Limit, t.work + extra) && u.p == t.p, "{u:?}");
            }
            let u = run(&LanczosOptions { max_steps: s.work - 1, ..o });
            assert!((u.kind, u.work) == (SubKind::Limit, s.work - 1) && u.value <= t.value, "{u:?}");
        }
    }
    // -4 times the matrix of ones, g in its null space. By hand: the lowest eigenvalue is -24, p = -g/24 + t (1, ..., 1),
    // so the value is -|g|^2/48 - 12 * 100 = -1200.375
    let g = [2.0, 1.0, -1.0, -2.0, 2.0, -2.0];
    let s = trs_lanczos(&mut times(&[-4.0; 36]), &g, 10.0, &o).unwrap();
    assert_eq!(s.kind, SubKind::HardCase);
    near(s.value, -1200.375, 1e-14);
    near(s.mu, 24.0, 1e-14);
    // cubic with sigma = 2.4: |p| = 24 / 2.4 = 10 again, and the value has 2.4 / 3 * 1000 more
    let s = cubic_lanczos(&mut times(&[-4.0; 36]), &g, 2.4, &o).unwrap();
    near(s.value, -400.375, 1e-14);
    near(s.mu, 24.0, 1e-14);
    // nothing is changed where the first answer is right: B = diag(1, 2, 3), g = (1, 0, 0), p = (-1, 0, 0)
    let s = trs_lanczos(&mut times(&[1.0, 0.0, 0.0, 0.0, 2.0, 0.0, 0.0, 0.0, 3.0]), &[1.0, 0.0, 0.0], 2.0, &o).unwrap();
    assert_eq!((s.kind, s.p, s.value, s.work), (SubKind::Interior, vec![-1.0, 0.0, 0.0], -0.5, 4));
}

/// The same with a diagonal matrix, where p is known by hand: 60 numbers, -1.2 once and j/8 for j = -7 ... -2; g_i = 1 but for g_0 = c0.
/// The Krylov space of g is found in 6 steps. p_i = -1 / (l_i + 1.2) and p_0 fills up the ball, against the sign of c0.
#[test]
fn split_off_eigenvector() {
    let l = |i: usize| if i == 0 { -1.2 } else { (i % 6) as f64 / 8.0 - 0.875 };
    let mut op = |v: &[f64], o: &mut [f64]| {
        (0..60).for_each(|i| o[i] = l(i) * v[i]);
        true
    };
    let rest: f64 = (1..60).map(|i| (l(i) + 1.2).powi(-2)).sum();
    let o = LanczosOptions::default();
    for c0 in [0.0, 1e-13, -1e-13] {
        let mut g = vec![1.0; 60];
        g[0] = c0;
        let s = trs_lanczos(&mut op, &g, 400.0, &o).unwrap();
        near(s.mu, 1.2, 1e-13);
        assert!((1..60).all(|i| (s.p[i] + 1.0 / (l(i) + 1.2)).abs() < 1e-10), "{c0} {s:?}");
        near(s.p[0].abs(), (160000.0 - rest).sqrt(), 1e-13);
        assert!(c0 == 0.0 || s.p[0] * c0 < 0.0, "{c0} {}", s.p[0]);
        // 6 for the Krylov space, 6 for the rest of g, and in between the search, which looks at every fifth step
        assert_eq!(s.work, 22);
    }
    // all eigenvalues different, (i - 30) / 33 beside -1.2: the eigenvector must be accurate before it is split off
    let far = |i: usize| if i == 0 { -1.2 } else { (i as f64 - 30.0) / 33.0 };
    let mut wide = |v: &[f64], o: &mut [f64]| {
        (0..60).for_each(|i| o[i] = far(i) * v[i]);
        true
    };
    let g: Vec<f64> = (0..60).map(|i| if i == 0 { 0.0 } else { 1.0 }).collect();
    let s = trs_lanczos(&mut wide, &g, 400.0, &LanczosOptions { tol: 1e-13, ..o }).unwrap();
    let off = (1..60).map(|i| (s.p[i] + 1.0 / (far(i) + 1.2)).abs()).fold(0.0, f64::max);
    assert!(s.kind == SubKind::HardCase && off < 1e-9, "{off:e} {}", s.work);
    // a ball hardly larger than the part of p that isn't along the eigenvector: whenever the steps end, the answer is no worse than that
    // of the Krylov space, and it says so
    let mut g = vec![1.0; 60];
    g[0] = 0.0;
    let r = 1.01 * rest.sqrt();
    let t = trs_lanczos(&mut op, &g, r, &LanczosOptions { restart: false, ..o }).unwrap();
    let s = trs_lanczos(&mut op, &g, r, &o).unwrap();
    assert!((t.work, t.kind) == (6, SubKind::Boundary) && s.value < t.value && s.kind == SubKind::HardCase, "{s:?} {t:?}");
    for max_steps in 6..s.work {
        let u = trs_lanczos(&mut op, &g, r, &LanczosOptions { max_steps, ..o }).unwrap();
        assert!((u.kind, u.work) == (SubKind::Limit, max_steps) && u.value <= t.value, "{max_steps} {u:?}");
    }
    // tol = 0: an exhausted space ends the iteration too
    let u = trs_lanczos(&mut op, &g, r, &LanczosOptions { restart: false, tol: 0.0, ..o }).unwrap();
    assert_eq!((u.kind, u.work), (SubKind::Boundary, 6));
}

/// hostile F2: |Ax - b|^2 / 2 over [0, 1]^3 with numbers of size 1e5. By hand: x = (0, 0, 5/9), f = 4.25e12 / 9; the gradient at the
/// bounds stays at 1e11 and the free component ends at its rounding, 1e-5.
#[test]
fn end_at_active_bounds() {
    let a = [[-4e5, 1e5, 2e5], [4e5, 0.0, 3e5], [-3e5, 0.0, 1e5], [3e5, 2e5, 2e5]];
    let y = [1e5, 7e5, 1e5, -7e5];
    let ls = |x: &[f64], g: &mut [f64], h: &mut [f64]| {
        let r: Vec<f64> = (0..4).map(|i| (0..3).map(|j| a[i][j] * x[j]).sum::<f64>() - y[i]).collect();
        for j in 0..3 {
            g[j] = (0..4).map(|i| a[i][j] * r[i]).sum();
            (0..3).for_each(|k| h[3 * j + k] = (0..4).map(|i| a[i][j] * a[i][k]).sum());
        }
        0.5 * r.iter().map(|v| v * v).sum::<f64>()
    };
    let b = Bounds { lower: vec![0.0; 3], upper: vec![1.0; 3] };
    // (at the solution itself the first gradient is as large as the last one)
    for start in [[0.5; 3], [0.0, 0.0, 5.0 / 9.0], [1.0, 1.0, 0.0]] {
        for method in [Method::LbfgsB, Method::ProjectedNewton] {
            let o = Options { method, gtol: 0.0, ..Options::default() };
            let r = go(&mut Fun(3, ls), &start, Some(&b), &o);
            assert!(matches!(r.status, Status::NoProgress | Status::GradientSmall), "{method:?} {start:?} {:?} {}", r.status, r.pg_norm);
            assert_eq!((&r.active[..], r.x[0], r.x[1]), (&[-1i8, -1, 0][..], 0.0, 0.0));
            near(r.x[2], 5.0 / 9.0, 1e-14);
            near(r.f, 4.25e12 / 9.0, 1e-14);
        }
    }
    // least value 0, so that no change of f counts as rounding: the free component of the gradient has fallen, the other one never does.
    // (1e-18 keeps it from being 0; the gradient check would rightly find that)
    for method in [Method::LbfgsB, Method::ProjectedNewton] {
        let mut p = Fun(2, |x, g, h| {
            let t = x[1] - 1.0 / 3.0;
            (g[0], g[1]) = (1e6, t.sinh() + 1e-18);
            h[3] = t.cosh();
            1e6 * x[0] + 2.0 * (0.5 * t).sinh().powi(2)
        });
        let b = Bounds { lower: vec![0.0, -5.0], upper: vec![1.0, 5.0] };
        let r = go(&mut p, &[0.0, 1.0], Some(&b), &Options { method, gtol: 0.0, check_components: 0, ..Options::default() });
        assert!(r.status == Status::NoProgress && r.x[0] == 0.0 && (r.x[1] - 1.0 / 3.0).abs() < 1e-8, "{method:?} {r:?}");
    }
    // from the minimiser itself, whose free slope 1e-18 moves nothing: only the extra point shows that f is flat. At a lower and an upper bound
    for method in [Method::LbfgsB, Method::ProjectedNewton] {
        for (side, at) in [(1.0, 0.0), (-1.0, 1.0)] {
            let mut p = Fun(2, |x, g, h| {
                let t = x[1] - 1.0 / 3.0;
                (g[0], g[1]) = (side * 1e12, t.sinh() + 1e-18);
                h[3] = t.cosh();
                side * 1e12 * (x[0] - at) + t.cosh() + 1.0
            });
            let b = Bounds { lower: vec![0.0, -5.0], upper: vec![1.0, 5.0] };
            let r = go(&mut p, &[at, 1.0 / 3.0], Some(&b), &Options { method, gtol: 0.0, check_components: 0, ..Options::default() });
            // (ProjectedNewton has trials of its own: its first one has the length 1)
            let calls = if method == Method::LbfgsB { 2 } else { 9 };
            assert_eq!((r.status, r.counts.f, &r.x[..]), (Status::NoProgress, calls, &[at, 1.0 / 3.0][..]), "{method:?} {side}");
        }
    }
    // the other way round: a failure in a box that isn't rounding is still called one
    for method in [Method::LbfgsB, Method::ProjectedNewton] {
        let mut p = Fun(2, |x, g, h| {
            // (the first variable stays at its bound with the slope 1e12)
            (g[0], g[1]) = (1e12, 2.0 * x[1]);
            h[3] = 2.0;
            1e12 * x[0] + x[1] * x[1]
        });
        let b = Bounds { lower: vec![0.0, -5.0], upper: vec![1.0, 5.0] };
        let r = go(&mut p, &[0.0, 1.0], Some(&b), &Options { method, max_step: 1e-20, ..Options::default() });
        assert_eq!((r.status, &r.x[..]), (Status::LineSearchFailed, &[0.0, 1.0][..]), "{method:?}");
    }
}

/// check 1 and hostile F3: `max_evaluations` is never exceeded, whatever the end.
#[test]
fn limit_of_evaluations() {
    let mut ended = 0;
    for method in ALL {
        for cap in 1..=40 {
            for mut p in [brown_dennis(), rosenbrock(4), hs(5)] {
                let boxed = matches!(method, Method::LbfgsB | Method::ProjectedNewton);
                let (x0, b) = (p.x0.clone(), p.bounds.clone().filter(|_| boxed));
                let o = Options { method, gtol: 0.0, max_evaluations: cap, second_check: SecondCheck::Never, ..Options::default() };
                let r = go(&mut p, &x0, b.as_ref(), &o);
                assert!(r.counts.f <= cap, "{method:?} {cap} {:?}", r.counts);
                ended += usize::from(r.status == Status::NoProgress);
            }
        }
        // -2x as the gradient of x^2: no step goes down. The calls of the gradient check are counted apart
        for cap in 1..=30 {
            let mut p = Fun(1, |x, g, h| {
                (g[0], h[0]) = (-2.0 * x[0], 2.0);
                x[0] * x[0]
            });
            let r = go(&mut p, &[1.0], None, &Options { method, max_evaluations: cap, ..Options::default() });
            assert!(r.counts.f <= cap && matches!(r.status, Status::LineSearchFailed | Status::EvaluationLimit), "{method:?} {cap} {r:?}");
            assert_eq!(r.counts.check_f > 0, r.status == Status::LineSearchFailed);
        }
    }
    assert!(ended > 100, "{ended}");
}
