//! Tests for the findings of the third reviews. Fixed numbers: by hand where a comment says so, else check/reference.py (40 digits).
use nu_opt_large_unconstrained::*;

/// f, g and H, dense.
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

/// check 1, hostile F2. By hand: |p| = D and the value -|b| D^2 / 2; |p| = |b| / sigma and -|b|^3 / (6 sigma^2).
#[test]
fn lanczos_one_variable_without_gradient() {
    let o = LanczosOptions::default();
    let s = trs_lanczos(&mut times(&[-3.0]), &[0.0], 0.5, &o).unwrap();
    assert_eq!((s.p[0].abs(), s.value, s.kind), (0.5, -0.375, SubKind::HardCase));
    near(s.mu, 3.0, 1e-15);
    let s = cubic_lanczos(&mut times(&[-3.0]), &[0.0], 0.5, &o).unwrap();
    assert_eq!(s.kind, SubKind::HardCase);
    near(s.p[0].abs(), 6.0, 1e-14);
    near(s.value, -18.0, 1e-14);
    near(s.mu, 3.0, 1e-14);
    // one product for the space of g and one for the search; with fewer the answer isn't shown to be right
    let s = trs_lanczos(&mut times(&[-3.0]), &[0.0], 0.5, &LanczosOptions { max_steps: 1, ..o }).unwrap();
    assert_eq!((s.kind, s.work), (SubKind::Limit, 1));
    for b in [0.0, 3.0] {
        let s = trs_lanczos(&mut times(&[b]), &[0.0], 0.5, &o).unwrap();
        assert_eq!((s.p[0], s.value, s.kind, s.work), (0.0, 0.0, SubKind::Interior, 2));
    }
    // with g the space is everything after one product. By hand: -3p + mu p = -1 with p = -1/2: mu = 5, value -1/2 - 3/8
    let s = trs_lanczos(&mut times(&[-3.0]), &[1.0], 0.5, &o).unwrap();
    assert_eq!((s.p[0], s.value, s.work), (-0.5, -0.875, 1));
    near(s.mu, 5.0, 1e-15);
}

/// check 2: |g|_2 above the largest double. The true points are doubles, but lie too far apart: p = 0 with a gap, never a wrong point with gap 0.
#[test]
fn cubic_with_a_huge_gradient() {
    let o = SubOptions::default();
    let b3 = [3.0985182111461616e306, 2.345965322298943e103, 2.345965322298943e103, 0.020393796067500997];
    for (b, g, sigma) in [
        ([1e307, 0.0, 0.0, 1e150], [1.5e308, 1.5e308], 1e25),
        ([1e307, 0.0, 0.0, 1.0], [1e308, 1.7e308], 1e-98),
        (b3, [1.507599401121469e308, 1.2165256921701045e308], 2.2570952814562163e-99),
    ] {
        for gap_rtol in [0.0, 0.01] {
            let s = cubic_exact(&b, &g, sigma, &SubOptions { gap_rtol, ..o }).unwrap();
            assert!(s.p == [0.0, 0.0] && s.value == 0.0 && s.certificate.unwrap().gap == f64::INFINITY, "{s:?}");
        }
    }
    // values that underflow beside |B|^3 / sigma^2 (found by our own search). By hand: p = -g / b, value -g^2 / (2 b) from the first
    // component; the cubic term is below 1e-260
    let s = cubic_exact(&[7e-64, 0.0, 0.0, 1e-14], &[8.4e-106, 0.0], 3e-143, &o).unwrap();
    near(s.p[0], -1.2e-42, 1e-15);
    near(s.value, -5.04e-148, 1e-14);
    let c = s.certificate.unwrap();
    assert!(c.residual < 1e-120, "{c:?}");
    // what the cubic term adds at p, sigma |p|^3 / 3, bounds the gap
    near(c.gap, 1.728e-269, 1e-13);
    near(c.psd_shift, 3.6e-185, 1e-13);
    // B = diag(1e150, 1e-150), g = (1e150, 1), sigma = 1e-299: at -B^-1 g = (-1, -1e150) the cubic term is 1e151 / 3 and the rest -1e150.
    // (-1, 0) shows that the least value is below -1e150 / 2
    let s = cubic_exact(&[1e150, 0.0, 0.0, 1e-150], &[1e150, 1.0], 1e-299, &o).unwrap();
    assert!(s.value <= 0.0 && s.value - s.certificate.unwrap().gap <= -5e149, "{s:?}");
    // unsolved, with values that underflow: the gap must not be 0. B = diag(1e111, 1e264), sigma = 1e161: (1e-20, 0) shows a value
    // below -0.6e101
    let s = cubic_exact(&[1e111, 0.0, 0.0, 1e264], &[-1e121, 0.0], 1e161, &o).unwrap();
    assert!(s.value <= 0.0 && s.value - s.certificate.unwrap().gap <= -6e100, "{s:?}");
    // the same without that overflow, by hand: B = I, g = (1e-290, 0): p = -g up to sigma |g|^2, and the excess is at most sigma |g|^3 / 3
    let s = cubic_exact(&[1e300, 0.0, 0.0, 1e300], &[1e10, 0.0], 1e270, &o).unwrap();
    near(s.p[0], -1e-290, 1e-15);
    near(s.mu, 1e-20, 1e-15);
    near(s.value, -5e-281, 1e-15);
}
/// The same overflow in the Lanczos solvers refused finite data. By hand: B = 0, p = -D (1, 1) / sqrt 2, value -D |g|.
#[test]
fn lanczos_with_a_huge_gradient() {
    let o = LanczosOptions::default();
    let s = trs_lanczos(&mut times(&[0.0; 4]), &[1.5e308, 1.5e308], 0.125, &o).unwrap();
    near(s.p[0], -0.125 / 2f64.sqrt(), 1e-15);
    near(s.p[1], -0.125 / 2f64.sqrt(), 1e-15);
    near(s.value, -0.125 * 1.5e308 * 2f64.sqrt(), 1e-15);
    // B = 1e308 I, g = 1.5e308 (1, 1), sigma = 1e308: r (1 + r) = 1.5 sqrt 2 for the length r, the value is
    // 1e308 (-1.5 sqrt 2 r + r^2 / 2 + r^3 / 3)
    let c = 1.5 * 2f64.sqrt();
    let r = 0.5 * ((1.0 + 4.0 * c).sqrt() - 1.0);
    let s = cubic_lanczos(&mut times(&[1e308, 0.0, 0.0, 1e308]), &[1.5e308, 1.5e308], 1e308, &o).unwrap();
    near(s.p[0], -r / 2f64.sqrt(), 1e-14);
    near(s.mu, 1e308 * r, 1e-14);
    near(s.value, 1e308 * (-c * r + r * r / 2.0 + r * r * r / 3.0), 1e-14);
}

/// hostile F1. By hand: the minimiser is (0, 0), since both slopes are positive in the box.
#[test]
fn projected_newton_near_a_bound() {
    let b = Bounds { lower: vec![0.0; 2], upper: vec![1.0; 2] };
    let o = Options { method: Method::ProjectedNewton, ..Options::default() };
    for c in [10.0, 1e3, 1e5] {
        for y0 in [5e-4, 9e-4, 0.01, 0.3] {
            for which in 0..4 {
                let mut p = Fun(2, |x, g, h| {
                    let y = x[1];
                    // exponential, square, a straight line (no curvature tells the length), a slope that is small
                    let (f, d, e) = match which {
                        0 => ((y + 0.01).exp() - y, (y + 0.01).exp() - 1.0, (y + 0.01).exp()),
                        1 => (0.5 * (y + 0.01) * (y + 0.01), y + 0.01, 1.0),
                        2 => (0.01 * y, 0.01, 0.0),
                        _ => (1e-3 * y + y * y, 1e-3 + 2.0 * y, 2.0),
                    };
                    (g[0], g[1]) = (c, d);
                    h[3] = e;
                    c * x[0] + f
                });
                let r = go(&mut p, &[0.5, y0], Some(&b), &o);
                assert!(r.status == Status::GradientSmall && r.x == [0.0, 0.0] && r.counts.f <= 70, "{c} {y0} {which} {:?} {:?} {:?}", r.status, r.x, r.counts);
                assert_eq!(r.active, [-1, -1]);
            }
        }
    }
    // the length of the second variable's step, by hand: g = (-1, 1e-4, 1e6), the third variable is held by its bound and doesn't count.
    // The first trial has the length 1, so the step is g_2 / |(g_1, g_2)|, not to the bound and not in the unit of f
    let b = Bounds { lower: vec![-9.0, 0.0, 0.0], upper: vec![9.0, 1.0, 1.0] };
    let mut p = Fun(3, |x, g, h| {
        g.copy_from_slice(&[x[0] - 1.0, 1e-4, 1e6]);
        h[0] = 1.0;
        0.5 * (x[0] - 1.0) * (x[0] - 1.0) + 1e-4 * x[1] + 1e6 * x[2]
    });
    let r = go(&mut p, &[0.0, 5e-4, 0.0], Some(&b), &Options { max_iterations: 1, keep_log: true, ..o.clone() });
    assert_eq!((r.x[0], r.x[2], r.log[0].alpha), (1.0, 0.0, 1.0));
    near(r.x[1], 5e-4 - 1e-4 / (1.0 + 1e-8f64).sqrt(), 1e-13);
    // slope of (1, -1e-4 / |g|, 0)
    near(r.log[0].slope_old, -1.0 - 1e-8 / (1.0 + 1e-8f64).sqrt(), 1e-13);
    // where no product H v is finite the first step is that of -g, and has the length 1: x = 5 / 5 along (3, 4) / 5
    struct NoH;
    impl Problem for NoH {
        fn dim(&self) -> usize {
            2
        }
        fn value(&mut self, x: &[f64]) -> f64 {
            -3.0 * x[0] - 4.0 * x[1]
        }
        fn gradient(&mut self, _: &[f64], g: &mut [f64]) {
            g.copy_from_slice(&[-3.0, -4.0]);
        }
        fn hess_vec(&mut self, _: &[f64], _: &[f64], o: &mut [f64]) -> bool {
            o.fill(f64::NAN);
            true
        }
    }
    let b = Bounds { lower: vec![-9.0; 2], upper: vec![9.0; 2] };
    let r = go(&mut NoH, &[0.0; 2], Some(&b), &Options { max_iterations: 1, ..o.clone() });
    near(r.x[0], 0.6, 1e-14);
    near(r.x[1], 0.8, 1e-14);
    // a third variable that needs many Newton steps must not hold the second one back
    let b = Bounds { lower: vec![0.0, 0.0, -9.0], upper: vec![1.0, 1.0, 9.0] };
    let mut p = Fun(3, |x, g, h| {
        g.copy_from_slice(&[1e5, 0.01, x[2].powi(3)]);
        h[8] = 3.0 * x[2] * x[2];
        1e5 * x[0] + 0.01 * x[1] + x[2].powi(4) / 4.0
    });
    let r = go(&mut p, &[0.5, 9e-4, 1.0], Some(&b), &o);
    assert!(r.status == Status::GradientSmall && r.x[..2] == [0.0, 0.0] && r.counts.f <= 70 && r.iterations <= 15, "{r:?}");
}

/// hostile F3: a singular B with g in its range. By hand: B = vv', v = (1, 3, 3), g = 1e-7 v: every p with v'p = -1e-7 is a minimiser,
/// the value is -5e-15.
#[test]
fn singular_matrix_in_a_large_ball() {
    let v = [1.0, 3.0, 3.0];
    let b: Vec<f64> = (0..9).map(|k| v[k / 3] * v[k % 3]).collect();
    let g = v.map(|t| 1e-7 * t);
    for gap_rtol in [0.0, 0.01] {
        let o = SubOptions { gap_rtol, ..SubOptions::default() };
        for radius in [100.0, 1e4, 1e6] {
            let s = trs_exact(&b, &g, radius, &o).unwrap();
            near(s.value, -5e-15, 1e-9);
            near(v.iter().zip(&s.p).map(|(a, b)| a * b).sum(), -1e-7, 1e-9);
            assert!(norm(&s.p) < 1e-6 && s.kind == SubKind::Interior && s.mu == 0.0, "{s:?}");
            // the certificate: the residual is that of mu = 0, the gap is a bound, though a coarse one
            let c = s.certificate.unwrap();
            assert!(c.residual < 1e-13 && c.complementarity == 0.0 && c.psd_shift > 0.0 && c.psd_shift < 1e-12, "{c:?}");
            assert!(c.gap > 0.0 && c.gap <= c.psd_shift * radius * radius, "{c:?}");
        }
        // the cubic term sigma |p|^3 / 3 is about 1e-31: the same value; mu = sigma |p|
        let s = cubic_exact(&b, &g, 1e-8, &o).unwrap();
        near(s.value, -5e-15, if gap_rtol > 0.0 { 0.01 } else { 1e-9 });
        near(s.mu, 1e-8 * norm(&s.p), 1e-14);
        assert!(s.certificate.unwrap().residual < 1e-13 && s.kind != SubKind::Interior, "{s:?}");
    }
    // the run of the review: |3x + y + z - 10|^2 / 200
    let mut p = Fun(3, |x, g, h| {
        let (a, r) = ([0.3, 0.1, 0.1], 0.3 * x[0] + 0.1 * x[1] + 0.1 * x[2] - 1.0);
        (0..9).for_each(|k| h[k] = a[k / 3] * a[k % 3]);
        (0..3).for_each(|k| g[k] = a[k] * r);
        0.5 * r * r
    });
    for radius in [100.0, 1e3, 1e6] {
        let o = Options { method: Method::TrustExact, initial_radius: Some(radius), gtol: 1e-9, ..Options::default() };
        let r = go(&mut p, &[0.0; 3], None, &o);
        assert!(r.status == Status::GradientSmall && r.iterations <= 4, "{radius} {r:?}");
    }
}

/// hostile F4: the direction is a unit vector for every size of B, also for B = 0.
#[test]
fn direction_of_tiny_curvature() {
    for size in [1e-320, 1e-307, 1e-300, 1e-295, 1.0, 1e300] {
        let mut op = |v: &[f64], o: &mut [f64]| {
            (o[0], o[1], o[2]) = (-size * v[0], 2.0 * size * v[1], 3.0 * size * v[2]);
            true
        };
        let s = smallest_curvature(&mut op, 3, 60, 1e-7, None).unwrap();
        // (1e-320 is 2024 times the smallest double)
        let tol = if size < 1e-310 { 1e-2 } else { 1e-6 };
        near(s.lambda, -size, tol);
        assert!(s.verdict == Verdict::Saddle && (s.direction[0].abs() - 1.0).abs() < tol && (norm(&s.direction) - 1.0).abs() < 1e-14, "{s:?}");
    }
    let s = smallest_curvature(&mut times(&[0.0; 9]), 3, 60, 1e-7, None).unwrap();
    assert!((s.verdict, s.lambda) == (Verdict::Degenerate, 0.0) && (norm(&s.direction) - 1.0).abs() < 1e-14, "{s:?}");
    // the same through `minimize`, from a stationary point
    for (size, verdict) in [(1e-300, Verdict::Saddle), (0.0, Verdict::Degenerate)] {
        let mut p = Fun(2, |x, g, h| {
            (g[0], g[1], h[0], h[3]) = (-size * x[0], 2.0 * size * x[1], -size, 2.0 * size);
            0.5 * size * (2.0 * x[1] * x[1] - x[0] * x[0])
        });
        let r = go(&mut p, &[0.0; 2], None, &Options { method: Method::TrustExact, ..Options::default() });
        assert!(r.second.verdict == verdict && (norm(&r.second.direction) - 1.0).abs() < 1e-14, "{:?}", r.second);
        near(r.second.lambda, -size, 1e-14);
    }
    // the Lanczos solvers use the same search: tiny data are solved, not refused. By hand: diag(-1, 2, 3), g = (0, 1, 0), D = 1:
    // mu = 1, p_2 = -1/3, value -1/2 - 1/6
    let b = [-1e-300, 0.0, 0.0, 0.0, 2e-300, 0.0, 0.0, 0.0, 3e-300];
    let s = trs_lanczos(&mut times(&b), &[0.0, 1e-300, 0.0], 1.0, &LanczosOptions::default()).unwrap();
    near(s.value, -2e-300 / 3.0, 1e-12);
    near(s.p[1], -1.0 / 3.0, 1e-9);
    near(s.p[0].abs(), (8f64 / 9.0).sqrt(), 1e-9);
}
