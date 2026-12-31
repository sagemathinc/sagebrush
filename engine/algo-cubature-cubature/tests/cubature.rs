use sagebrush_cubature::*;

type R = Result<Outcome, CubatureError<()>>;
const NO: &dyn Fn() -> bool = &|| false;

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }
}

fn ctl(rel: f64, max_evals: u64) -> Control {
    Control { rel_tol: rel, max_evals, ..Control::default() }
}
fn boxed(f: impl FnMut(&[f64]) -> f64, a: &[f64], b: &[f64], opts: &BoxOptions) -> R {
    let mut f = f;
    integrate_box(pointwise(a.len(), 1, |x, y| y[0] = f(x)), 1, a, b, opts, NO)
}
fn opts(rel: f64, rule: BoxRule) -> BoxOptions {
    BoxOptions { control: ctl(rel, 20_000_000), rule, points: vec![] }
}
fn close(r: &Outcome, truth: f64, tol: f64) {
    assert_eq!(r.status, Status::Converged, "{r:?}");
    assert!((r.estimate[0] - truth).abs() <= tol, "{} {truth} {:?}", r.estimate[0], r);
}

/// exponents of all monomials of degree <= d, sorted decreasing
fn partitions(parts: usize, d: u32, max: u32) -> Vec<Vec<u32>> {
    if parts == 0 {
        return vec![vec![]];
    }
    (0..=d.min(max)).flat_map(|k| partitions(parts - 1, d - k, k).into_iter().map(move |mut v| { v.insert(0, k); v })).collect()
}

#[test]
fn boxes_are_exact_on_polynomials() {
    let mut rng = Rng(7);
    let mut cases = 0;
    for (n, rule, deg, low) in [
        (2, BoxRule::GenzMalik, 7, 5), (3, BoxRule::GenzMalik, 7, 5), (4, BoxRule::GenzMalik, 7, 5), (7, BoxRule::GenzMalik, 7, 5),
        (11, BoxRule::GenzMalik, 7, 5), (1, BoxRule::Gk15, 23, 13), (2, BoxRule::Gk15, 23, 13), (1, BoxRule::Gk21, 31, 19), (2, BoxRule::Gk21, 31, 19),
    ] {
        for e in partitions(n, deg, deg) {
            let perm: Vec<u32> = { let mut p = e.clone(); for i in (1..n).rev() { p.swap(i, (rng.next() % (i as u64 + 1)) as usize); } p };
            let a: Vec<f64> = (0..n).map(|_| rng.unit() * 2.0 - 1.5).collect();
            let b: Vec<f64> = a.iter().map(|a| a + 0.25 + rng.unit()).collect();
            let mut o = opts(1e300, rule);
            o.control.abs_tol = 1e300;
            let r = boxed(|x| x.iter().zip(&perm).map(|(x, &k)| x.powi(k as i32)).product(), &a, &b, &o).unwrap();
            assert_eq!(r.splits, 0);
            let truth: f64 = (0..n).map(|i| { let k = perm[i] as i32 + 1; (b[i].powi(k) - a[i].powi(k)) / k as f64 }).product();
            // 1e-13 is for the monomials and the rounding of the nodes
            let size: f64 = (0..n).map(|i| (b[i] - a[i]) * a[i].abs().max(b[i].abs()).powi(perm[i] as i32)).product();
            assert!((r.estimate[0] - truth).abs() <= 1e-13 * size, "{n} {rule:?} {perm:?}");
            let total: u32 = perm.iter().sum();
            if total <= low {
                assert!(r.error[0] <= 1e-12 * size, "{n} {rule:?} {perm:?} {}", r.error[0] / size);
            }
            cases += 1;
        }
    }
    println!("polynomial cases on boxes: {cases}");
}

#[test]
fn the_rule_degree_is_not_higher() {
    let mut o = opts(0.0, BoxRule::GenzMalik);
    o.control.abs_tol = 1e300;
    let r = boxed(|x| x[0].powi(8), &[-1., -1.], &[1., 1.], &o).unwrap();
    assert!((r.estimate[0] - 4.0 / 9.0).abs() > 1e-3);
}

fn dirichlet(e: &[u32]) -> f64 {
    // integral over the standard simplex of prod x_i^e_i = prod e_i! / (n + sum e)!
    let mut v = 1.0;
    let mut k = 0;
    for &p in e { for j in 1..=p { k += 1; v *= j as f64 / k as f64; } }
    for _ in 0..e.len() { k += 1; v /= k as f64; }
    v
}

#[test]
fn simplices_are_exact_on_polynomials() {
    let mut cases = 0;
    for n in 1..=8usize {
        let mut verts = vec![0.0; n * (n + 1)];
        for i in 0..n { verts[(i + 1) * n + i] = 1.0; }
        for s in 1..=(if n <= 3 { 8 } else { 4 }) {
            let control = Control { abs_tol: 1e300, ..Control::default() };
            for e in partitions(n, 2 * s as u32 + 1, 99) {
                let f = pointwise::<()>(n, 1, |x, y| y[0] = x.iter().zip(&e).map(|(x, &k)| x.powi(k as i32)).product());
                let r = integrate_simplices(f, 1, n, &verts, &SimplexOptions { control: control.clone(), s }, NO).unwrap();
                let truth = dirichlet(&e);
                assert!((r.estimate[0] - truth).abs() <= r.roundoff[0] + 1e-14 * truth, "{n} {s} {e:?} {} {truth}", r.estimate[0]);
                if e.iter().sum::<u32>() < 2 * s as u32 { assert!(r.error[0] <= 2.0 * r.roundoff[0] + 1e-14 * truth); }
                cases += 1;
            }
        }
    }
    println!("polynomial cases on simplices: {cases}");
}

#[test]
fn separable_integrals_are_products() {
    let f1 = |x: f64| (3.0 * x).sin() + 1.5;
    let f2 = |x: f64| 1.0 / (1.0 + 4.0 * x * x);
    let f3 = |x: f64| (-x).exp() * x.sqrt();
    let o = opts(1e-12, BoxRule::Auto);
    let one = |f: &dyn Fn(f64) -> f64, a: f64, b: f64| boxed(|x| f(x[0]), &[a], &[b], &o).unwrap().estimate[0];
    let p = one(&f1, 0., 2.) * one(&f2, -1., 1.) * one(&f3, 0.5, 2.);
    for (rule, tol) in [(BoxRule::GenzMalik, 1e-9), (BoxRule::Gk15, 1e-11), (BoxRule::Gk21, 1e-11)] {
        let r = boxed(|x| f1(x[0]) * f2(x[1]) * f3(x[2]), &[0., -1., 0.5], &[2., 1., 2.], &opts(tol, rule)).unwrap();
        close(&r, p, tol * p);
    }
}

#[test]
fn infinite_sides() {
    let inf = f64::INFINITY;
    let pi = std::f64::consts::PI;
    let g = |x: &[f64]| (-x.iter().map(|x| x * x).sum::<f64>()).exp();
    close(&boxed(g, &[-inf], &[inf], &opts(1e-12, BoxRule::Auto)).unwrap(), pi.sqrt(), 2e-12);
    close(&boxed(g, &[-inf, -inf], &[inf, inf], &opts(1e-9, BoxRule::Auto)).unwrap(), pi, 4e-9);
    close(&boxed(g, &[0., -inf], &[inf, 0.], &opts(1e-9, BoxRule::Auto)).unwrap(), pi / 4., 1e-9);
    // reversed limits change the sign, once each
    close(&boxed(g, &[inf, -inf], &[-inf, inf], &opts(1e-8, BoxRule::Gk15)).unwrap(), -pi, 4e-8);
    close(&boxed(g, &[inf, 0.], &[0., -inf], &opts(1e-8, BoxRule::Gk15)).unwrap(), pi / 4., 1e-8);
    close(&boxed(|x| (-x[0]).exp() * x[1], &[2., 0.], &[inf, 3.], &opts(1e-9, BoxRule::Auto)).unwrap(), (-2f64).exp() * 4.5, 1e-9);
    close(&boxed(|x| x[0].exp(), &[-inf], &[1.], &opts(1e-11, BoxRule::Auto)).unwrap(), 1f64.exp(), 1e-10);
    close(&boxed(|x| 1.0 / (1.0 + x[0] * x[0]), &[-inf], &[inf], &opts(1e-11, BoxRule::Auto)).unwrap(), pi, 1e-10);
    // a slow tail: int_1^inf x^-1.5 = 2
    close(&boxed(|x| x[0].powf(-1.5), &[1.], &[inf], &opts(1e-9, BoxRule::Auto)).unwrap(), 2.0, 1e-8);
    // divergent: not Converged at this tolerance (at 1e-2 it is, SPEC.md "Not proved")
    let r = boxed(|x| 1.0 / x[0], &[1.], &[inf], &BoxOptions { control: ctl(1e-6, 100_000), ..Default::default() }).unwrap();
    assert_ne!(r.status, Status::Converged);
}

#[test]
fn scales() {
    // sides and values far apart
    let r = boxed(|x| (x[0] * 1e-200).cos() * (x[1] * 1e200).cos() * 1e-3, &[0., 0.], &[1e200, 1e-200], &opts(1e-10, BoxRule::Auto)).unwrap();
    let s = 1f64.sin();
    close(&r, 1e-3 * s * s, 1e-12);
    // volume beyond f64, integral not
    let r = boxed(|x| 1e-300 * (x[0] / 1e200).cos() * (x[1] / 1e200).cos(), &[0., 0.], &[1e200, 1e200], &opts(1e-10, BoxRule::Auto)).unwrap();
    assert!((r.estimate[0] / 1e100 - s * s).abs() < 1e-9);
    // the widest possible side
    let r = boxed(|_| 1e-10, &[f64::MIN], &[f64::MAX], &opts(1e-10, BoxRule::Auto)).unwrap();
    assert!((r.estimate[0] / (2e-10 * f64::MAX) - 1.0).abs() < 1e-14, "{r:?}");
    assert_eq!(boxed(|_| 1.0, &[f64::MIN], &[f64::MAX], &opts(1e-10, BoxRule::Auto)).unwrap_err(), CubatureError::Overflow);
    // tiny values
    let r = boxed(|_| 1e-320, &[0., 0.], &[1., 1.], &opts(0.1, BoxRule::Auto)).unwrap();
    assert!((r.estimate[0] - 1e-320).abs() < 1e-321 || r.status != Status::Converged, "{r:?}");
}

#[test]
fn a_small_component_is_not_neglected() {
    let f = |k: f64| pointwise::<()>(2, 2, move |x, y| {
        y[0] = (-20.0 * (x[0] - 0.3).powi(2)).exp();
        y[1] = k * (-20.0 * (x[1] - 0.6).powi(2)).exp();
    });
    let o = opts(1e-9, BoxRule::Auto);
    let big = integrate_box(f(1.0), 2, &[0., 0.], &[1., 1.], &o, NO).unwrap();
    let small = integrate_box(f(1e-30), 2, &[0., 0.], &[1., 1.], &o, NO).unwrap();
    assert_eq!((big.status, small.status), (Status::Converged, Status::Converged));
    assert!((small.estimate[1] * 1e30 / big.estimate[1] - 1.0).abs() < 1e-9);
    assert!(small.evals < 2 * big.evals, "{} {}", small.evals, big.evals);
}

#[test]
fn norms() {
    let f = || pointwise::<()>(2, 3, |x, y| { y[0] = x[0].sqrt(); y[1] = 0.0; y[2] = -(x[0] * x[1]).exp(); });
    for norm in [Norm::Individual, Norm::L1, Norm::L2, Norm::Max] {
        let mut o = opts(1e-7, BoxRule::Auto);
        o.control.norm = norm;
        let r = integrate_box(f(), 3, &[0., 0.], &[1., 1.], &o, NO).unwrap();
        assert_eq!(r.status, Status::Converged);
        assert!((r.estimate[0] - 2.0 / 3.0).abs() < 1e-6 && r.estimate[1] == 0.0);
        assert!((r.estimate[2] + 1.317_902_151_454_404).abs() < 1e-6, "{r:?}");
    }
}

#[test]
fn statuses() {
    // the value 0 cannot be met relatively
    let r = boxed(|x| (x[0] - 0.5) * x[1], &[0., 0.], &[1., 1.], &opts(1e-9, BoxRule::Auto)).unwrap();
    assert!(r.status == Status::RoundoffLimit && r.estimate[0].abs() < 1e-16, "{r:?}");
    let r = boxed(|_| 0.0, &[0., 0.], &[1., 1.], &opts(0.0, BoxRule::Auto)).unwrap();
    assert!(r.status == Status::Converged && r.evals == 17);
    // 0 is met in every norm: the error is not above the tolerance, also where both are 0
    for norm in [Norm::Individual, Norm::L1, Norm::L2, Norm::Max] {
        for rel in [0.0, 1e-8] {
            let mut o = opts(rel, BoxRule::Auto);
            o.control.norm = norm;
            let r = integrate_box(pointwise::<()>(2, 2, |_, y| y.fill(0.0)), 2, &[0., 0.], &[1., 1.], &o, NO).unwrap();
            assert_eq!((r.status, r.evals), (Status::Converged, 17), "{norm:?} {rel}");
        }
    }
    let step = |x: &[f64]| if x[0] < 0.3 { 1.0 } else { 0.0 };
    let r = boxed(step, &[0., 0.], &[1., 1.], &BoxOptions { control: ctl(1e-12, 1000), ..Default::default() }).unwrap();
    assert!(r.status == Status::MaxEvals && r.evals <= 1000 && r.evals > 1000 - 34);
    let mut o = opts(1e-12, BoxRule::Auto);
    o.control.max_bytes = 1000;
    assert_eq!(boxed(step, &[0., 0.], &[1., 1.], &o).unwrap().status, Status::MaxRegions);
    let r = boxed(step, &[0.], &[1.], &opts(0.0, BoxRule::Auto)).unwrap();
    assert!(r.status == Status::Exhausted || r.status == Status::RoundoffLimit, "{r:?}");
    assert!((r.estimate[0] - 0.3).abs() < 1e-12);
}

#[test]
fn points_cut_the_box() {
    let step = |x: &[f64]| if x[0] < 0.3 && x[1] < 0.7 { 1.0 } else { 0.0 };
    let mut o = opts(1e-12, BoxRule::Auto);
    o.points = vec![0.3, 0.7];
    let r = boxed(step, &[0., 0.], &[1., 1.], &o).unwrap();
    close(&r, 0.21, 1e-15);
    assert_eq!(r.evals, 4 * 17);
    // on a face, outside, twice, at a corner
    o.points = vec![0.3, 0.0, 5.0, 5.0, 0.3, 0.0, 0.0, 0.0];
    o.control.keep_regions = true;
    assert_eq!(boxed(|_| 1.0, &[0., 0.], &[1., 1.], &o).unwrap().regions.unwrap().count, 2);
    // on an infinite side: |x| exp(-|x|), 1/sqrt|x - 2| near 2
    let mut o = opts(1e-7, BoxRule::Auto);
    o.points = vec![2.0];
    let r = boxed(|x| (-(x[0] - 2.0).abs()).exp(), &[f64::NEG_INFINITY], &[f64::INFINITY], &o).unwrap();
    close(&r, 2.0, 1e-7);
    assert!(r.evals < 3000, "{}", r.evals);
}

#[test]
fn errors_are_values() {
    let o = BoxOptions::default();
    let inv = |r: R| assert!(matches!(r, Err(CubatureError::Invalid(_))), "{r:?}");
    let f = |_: &[f64]| 1.0;
    inv(boxed(f, &[], &[], &o));
    inv(boxed(f, &[0.; 32], &[1.; 32], &o));
    inv(boxed(f, &[0.; 2], &[1.; 3], &o));
    inv(boxed(f, &[f64::NAN], &[1.], &o));
    inv(boxed(f, &[f64::INFINITY], &[f64::INFINITY], &o));
    inv(boxed(f, &[0.], &[1.], &opts(-1.0, BoxRule::Auto)));
    inv(boxed(f, &[0.], &[1.], &opts(f64::NAN, BoxRule::Auto)));
    inv(boxed(f, &[0.], &[1.], &opts(1.0, BoxRule::GenzMalik)));
    inv(boxed(f, &[0.; 9], &[1.; 9], &opts(1.0, BoxRule::Gk15)));
    inv(boxed(f, &[0.; 8], &[1.; 8], &opts(1.0, BoxRule::Gk21)));
    inv(boxed(f, &[0.; 2], &[1.; 2], &BoxOptions { points: vec![0.5], ..Default::default() }));
    inv(boxed(f, &[0.], &[1.], &BoxOptions { points: vec![f64::INFINITY], ..Default::default() }));
    let bad = |_: &[f64], _: &mut [f64]| Ok::<(), ()>(());
    inv(integrate_box(bad, 0, &[0.], &[1.], &o, NO));
    inv(integrate_box(bad, (1 << 26) + 1, &[0.], &[1.], &o, NO));
    let odd = BoxOptions { control: Control { norm: Norm::Complex, ..Control::default() }, ..Default::default() };
    inv(integrate_box(bad, 3, &[0.], &[1.], &odd, NO));
    let mut g = o.clone();
    g.control.guard = Some(1.0);
    inv(boxed(f, &[0.], &[1.], &g));
    g.control.guard = Some(f64::NAN);
    inv(boxed(f, &[0.], &[1.], &g));
    // values left unset, NaN, infinite
    assert!(matches!(integrate_box(bad, 1, &[0.], &[1.], &o, NO), Err(CubatureError::NotFinite { component: 0, .. })));
    let r = boxed(|x| 1.0 / x[0], &[-1.], &[1.], &o);
    assert_eq!(r.unwrap_err(), CubatureError::NotFinite { point: vec![0.0], component: 0 });
    assert_eq!(integrate_box(|_, _| Err("no"), 1, &[0.], &[1.], &o, NO).unwrap_err(), CubatureError::Integrand("no"));
    assert_eq!(boxed(f, &[0.; 3], &[1.; 3], &BoxOptions { control: ctl(1.0, 32), ..Default::default() }).unwrap_err(), CubatureError::BudgetTooSmall { needed: 33 });
    let calls = std::cell::Cell::new(0);
    let stop = || { calls.set(calls.get() + 1); calls.get() > 50 };
    let r = integrate_box(pointwise::<()>(2, 1, |x, y| y[0] = (x[0] / x[1]).sin()), 1, &[0., 0.], &[1., 1.], &opts(0.0, BoxRule::Auto), &stop);
    assert_eq!(r.unwrap_err(), CubatureError::Cancelled);
    // no volume: nothing is evaluated
    let r = integrate_box(|_, _| Err("never"), 2, &[0., 1.], &[f64::INFINITY, 1.], &o, NO).unwrap();
    assert_eq!((r.estimate, r.evals), (vec![0.0, 0.0], 0));
    // many points
    let pts: Vec<f64> = (0..200_000).map(|i| i as f64 / 200_001.0).collect();
    let r = boxed(f, &[0.; 2], &[1.; 2], &BoxOptions { control: ctl(1e-3, 100_000), points: pts, ..Default::default() });
    assert!(matches!(r, Err(CubatureError::BudgetTooSmall { .. })));
    let so = SimplexOptions::default();
    let ok = |_: &[f64], y: &mut [f64]| { y.fill(1.0); Ok::<(), ()>(()) };
    inv(integrate_simplices(ok, 1, 0, &[], &so, NO));
    inv(integrate_simplices(ok, 1, 23, &[0.0; 23 * 24], &so, NO));
    inv(integrate_simplices(ok, 1, 2, &[], &so, NO));
    inv(integrate_simplices(ok, 1, 2, &[0.0; 5], &so, NO));
    inv(integrate_simplices(ok, 1, 2, &[f64::NAN; 6], &so, NO));
    inv(integrate_simplices(ok, 1, 2, &[0., 0., 1., 0., 0., 1.], &SimplexOptions { s: 0, ..Default::default() }, NO));
    inv(integrate_simplices(ok, 1, 2, &[0., 0., 1., 0., 0., 1.], &SimplexOptions { s: 13, ..Default::default() }, NO));
    assert_eq!(integrate_simplices(ok, 1, 1, &[-1.7e308, 1.7e308], &so, NO).unwrap_err(), CubatureError::Overflow);
    assert_eq!(simplex_volume(2, &[0., 0., 1e200, 0., 0., 1e200]).unwrap_err(), CubatureError::Overflow);
}

#[test]
fn simplices() {
    let run = |f: &dyn Fn(&[f64]) -> f64, n: usize, v: &[f64], s: usize, rel: f64| {
        integrate_simplices(pointwise::<()>(n, 1, |x, y| y[0] = f(x)), 1, n, v, &SimplexOptions { control: ctl(rel, 20_000_000), s }, NO).unwrap()
    };
    let tri = [0., 0., 1., 0., 0., 1.];
    // int over the triangle of exp(x+y) = 1
    for s in 1..=8 {
        // the error estimate of s = 1 is that of a rule of degree 1
        let tol = [1e-5, 1e-8, 1e-10][s.min(3) - 1];
        close(&run(&|x| (x[0] + x[1]).exp(), 2, &tri, s, tol), 1.0, tol);
    }
    // a vertex singularity and an edge singularity: int (x+y)^(-1/2) = 2/3;  int x^(-1/2) = 4/3
    close(&run(&|x| 1.0 / (x[0] + x[1]).sqrt(), 2, &tri, 3, 1e-9), 2.0 / 3.0, 1e-8);
    close(&run(&|x| 1.0 / x[0].sqrt(), 2, &tri, 3, 1e-6), 4.0 / 3.0, 1e-5);
    // tetrahedron: int exp(x+y+z) = e/2 - 1
    let tet = [0., 0., 0., 1., 0., 0., 0., 1., 0., 0., 0., 1.];
    close(&run(&|x| (x[0] + x[1] + x[2]).exp(), 3, &tet, 3, 1e-10), 0.5 * 1f64.exp() - 1.0, 1e-9);
    // orientation, a mesh, a degenerate member
    let mesh = [0., 0., 0., 1., 1., 0., 1., 1., 0., 1., 1., 0., 0.1, 0.1, 0.2, 0.2, 0.4, 0.4];
    let r = run(&|x| (x[0] * x[1]).cos(), 2, &mesh, 4, 1e-11);
    close(&r, 0.946_083_070_367_183_f64 , 1e-10);
    // singular on the edge x + y = 1: nodes round onto it (SPEC.md, "Not proved")
    let f = pointwise::<()>(2, 1, |x, y| y[0] = 1.0 / (1.0 - x[0] - x[1]).sqrt());
    let r = integrate_simplices(f, 1, 2, &tri, &SimplexOptions { control: ctl(1e-9, 20_000_000), s: 3 }, NO);
    assert!(matches!(r, Err(CubatureError::NotFinite { .. })), "{r:?}");
    // needle: 1e-12 wide
    let r = run(&|x| x[0] * x[0], 2, &[0., 0., 1., 0., 1., 1e-12], 2, 1e-12);
    close(&r, 1e-12 / 4.0, 1e-24);
    let r = integrate_simplices(|_, _| Err("never"), 1, 2, &[0., 0., 1., 1., 2., 2.], &SimplexOptions::default(), NO).unwrap();
    assert_eq!((r.estimate[0], r.evals), (0.0, 0));
}

#[test]
fn an_error_estimate_can_be_wrong() {
    // SPEC.md, "Not proved": the peak lies between the 33 points
    let peak = |x: &[f64]| 1.0 + 1e6 * (-1e6 * x.iter().map(|x| (x - 0.21) * (x - 0.21)).sum::<f64>()).exp();
    let r = boxed(peak, &[0.; 3], &[1.; 3], &opts(1e-6, BoxRule::Auto)).unwrap();
    assert!(r.status == Status::Converged && (r.estimate[0] - 1.0).abs() < 1e-12);
    // a normal density with mean (5, 5) and deviation 0.1 on the whole plane: no node is near it
    let inf = f64::INFINITY;
    let bell = |x: &[f64]| (-50.0 * x.iter().map(|x| (x - 5.0) * (x - 5.0)).sum::<f64>()).exp() * 50.0 / std::f64::consts::PI;
    let o = opts(1e-4, BoxRule::Auto);
    let r = boxed(bell, &[-inf; 2], &[inf; 2], &o).unwrap();
    assert!(r.status == Status::Converged && r.evals == 17 && r.estimate[0] < 1e-100 && r.error[0] < 1e-100, "{r:?}");
    // divergent, and yet Converged at a loose tolerance
    assert_eq!(boxed(|x| 1.0 / x[0], &[1.], &[inf], &opts(1e-2, BoxRule::Auto)).unwrap().status, Status::Converged);
}

#[test]
fn the_guard_finds_a_hidden_jump() {
    // after two cuts the jump is 0.4% of a width from the edge of [1/4, 1/2]
    let step = |x: &[f64]| if x[0] < 0.251 { 1.0 } else { 0.0 };
    let mut o = opts(1e-6, BoxRule::Auto);
    let r = boxed(step, &[0., 0.], &[1., 1.], &o).unwrap();
    close(&r, 0.251, 1e-6 * 0.251);
    o.control.guard = Some(f64::INFINITY);
    let r = boxed(step, &[0., 0.], &[1., 1.], &o).unwrap();
    assert!(r.status == Status::Converged && (r.estimate[0] - 0.251).abs() > 9e-4);
}

#[test]
fn random_calls_do_not_panic() {
    let mut rng = Rng(99);
    let odd = [0.0, -0.0, 1.0, -1.0, f64::INFINITY, f64::NEG_INFINITY, f64::NAN, 5e-324, 1e-300, 1e300, f64::MAX, f64::MIN, 0.1, 1.0 + f64::EPSILON];
    let pick = |r: &mut Rng| if r.next() % 3 == 0 { odd[(r.next() % 14) as usize] } else { r.unit() * 4.0 - 2.0 };
    let (mut fine, mut bad) = (0, 0);
    for round in 0..60_000u32 {
        let n = (rng.next() % 5) as usize;
        let m = (rng.next() % 4) as usize;
        let a: Vec<f64> = (0..n).map(|_| pick(&mut rng)).collect();
        let b: Vec<f64> = (0..n).map(|_| pick(&mut rng)).collect();
        let k = rng.next() % 6;
        let z = pick(&mut rng);
        let f = pointwise::<()>(n, m, |x, y| {
            for (j, y) in y.iter_mut().enumerate() {
                let t = x[j % x.len()];
                *y = match k { 0 => t * z, 1 => (t * 40.0).sin() * z, 2 => 1.0 / (t - z), 3 => (-t * t).exp(), 4 => if t > z { 1e308 } else { -1e308 }, _ => 0.0 };
            }
        });
        let control = Control {
            rel_tol: [0.0, 1e-3, 1e-12, 1e300][(rng.next() % 4) as usize],
            abs_tol: [0.0, 1e-9, 1e308][(rng.next() % 3) as usize],
            norm: [Norm::Individual, Norm::L1, Norm::L2, Norm::Max, Norm::Complex][(rng.next() % if m % 2 == 0 { 5 } else { 4 }) as usize],
            max_evals: rng.next() % 4000,
            max_splits: [u64::MAX, rng.next() % 50][(rng.next() % 2) as usize],
            max_bytes: (rng.next() % 100_000) as usize,
            keep_regions: rng.next() % 2 == 0,
            guard: [None, Some(4.0), Some(f64::INFINITY)][(rng.next() % 3) as usize],
        };
        let r = if round % 2 == 0 {
            let points = (0..n * (rng.next() % 3) as usize).map(|_| pick(&mut rng)).collect();
            let rule = [BoxRule::Auto, BoxRule::GenzMalik, BoxRule::Gk15, BoxRule::Gk21][(rng.next() % 4) as usize];
            integrate_box(f, m, &a, &b, &BoxOptions { control, rule, points }, NO)
        } else {
            let v: Vec<f64> = (0..n * (n + 1) * (rng.next() % 3) as usize).map(|_| pick(&mut rng)).collect();
            integrate_simplices(f, m, n, &v, &SimplexOptions { control, s: (rng.next() % 10) as usize }, NO)
        };
        match r {
            Ok(r) => {
                fine += 1;
                assert!(r.estimate.iter().chain(&r.error).chain(&r.roundoff).all(|x| x.is_finite()));
                assert!(r.error.iter().chain(&r.roundoff).all(|x| *x >= 0.0));
            }
            Err(_) => bad += 1,
        }
    }
    println!("random calls: {fine} results, {bad} errors");
    assert!(fine > 5000 && bad > 5000);
}

#[test]
fn the_largest_sizes() {
    // n = 20, one region: 1_049_417 points
    let mut o = opts(1e300, BoxRule::Auto);
    let r = boxed(|x| x[0].powi(6) + x[1].powi(4) * x[19] * x[19], &[0.; 20], &[1.; 20], &o).unwrap();
    assert_eq!(r.evals, 1 + 840 + (1 << 20));
    assert!((r.estimate[0] - 1.0 / 7.0 - 1.0 / 15.0).abs() < r.roundoff[0] + 1e-14, "{r:?}");
    // 65536 components
    o.control.rel_tol = 1e-6;
    let r = integrate_box(pointwise::<()>(2, 1 << 16, |x, y| for (j, y) in y.iter_mut().enumerate() { *y = (x[0] * x[1] * (j % 5) as f64).exp() }), 1 << 16, &[0.; 2], &[1.; 2], &o, NO).unwrap();
    assert!(r.status == Status::Converged && r.estimate[0] == 1.0 && r.estimate[6] == r.estimate[1]);
    assert!((r.estimate[1] - 1.317_902_151_454_404).abs() < 1e-6);
    // a rule of 24310 points on an 8-simplex
    let mut v = vec![0.0; 72];
    for i in 0..8 { v[(i + 1) * 8 + i] = 1.0; }
    let r = integrate_simplices(pointwise::<()>(8, 1, |x, y| y[0] = x[0].powi(17)), 1, 8, &v, &SimplexOptions { control: ctl(1e300, 1 << 20), s: 8 }, NO).unwrap();
    assert!(r.evals == 24310 && (r.estimate[0] - dirichlet(&[17, 0, 0, 0, 0, 0, 0, 0])).abs() <= r.roundoff[0]);
}

// ---- limits and scales ----

#[test]
fn norms_near_the_largest_number() {
    // the norm of the estimates is above f64, every component is not
    let step = |x: &[f64]| if x[0] < 13.3 { 1e306 } else { 3e306 };
    for (norm, m) in [(Norm::L1, 2), (Norm::L2, 4), (Norm::L1, 8), (Norm::L2, 8), (Norm::Max, 2)] {
        let mut o = opts(1e-6, BoxRule::Auto);
        o.control.norm = norm;
        let r = integrate_box(pointwise::<()>(2, m, |x, y| y.fill(step(x))), m, &[0., 0.], &[40., 1.], &o, NO).unwrap();
        assert_eq!(r.status, Status::Converged, "{norm:?}");
        assert!(r.estimate.iter().all(|e| (e / 9.34e307 - 1.0).abs() < 1e-6), "{norm:?} {m} {:?}", r.estimate);
        // the scaled run does the same work as one with ordinary values
        let q = integrate_box(pointwise::<()>(2, m, |x, y| y.fill(step(x) * 2f64.powi(-1000))), m, &[0., 0.], &[40., 1.], &o, NO).unwrap();
        assert_eq!(q.evals, r.evals);
    }
}

#[test]
fn values_that_underflow_have_a_roundoff() {
    // S = side * value (n = 1) lies outside estimate +- 0
    for rule in [BoxRule::Gk15, BoxRule::Gk21] {
        for v in [5e-324, 1e-323, 2e-323] {
            for side in [1.0, 1e300] {
                let r = boxed(|_| v, &[0.], &[side], &opts(1e-8, rule)).unwrap();
                assert!((r.estimate[0] - v * side).abs() <= r.roundoff[0] && r.status == Status::RoundoffLimit, "{rule:?} {v} {side} {r:?}");
            }
        }
        let r = boxed(|_| 1e-323, &[0.; 2], &[1e300; 2], &opts(1e-8, rule)).unwrap();
        assert!((r.estimate[0] / 1e300 - 1e-323 * 1e300).abs() <= r.roundoff[0] / 1e300 && r.roundoff[0] > 0.0);
    }
    let r = boxed(|x| if x[0].min(x[1]) > 0.9e150 { 5e-324 } else { 0.0 }, &[0.; 2], &[1e150; 2], &opts(1e-8, BoxRule::Auto)).unwrap();
    assert!(r.roundoff[0] > 0.0, "{r:?}");
    // simplices: one value 2^-1074 whose weight is below 1/2
    let mut v = vec![0.0; 12];
    for i in 0..3 { v[(i + 1) * 3 + i] = 1e100; }
    let f = pointwise::<()>(3, 1, |x, y| y[0] = if x[0] > 0.4e100 { 5e-324 } else { 0.0 });
    let r = integrate_simplices(f, 1, 3, &v, &SimplexOptions { s: 1, ..Default::default() }, NO).unwrap();
    assert!(r.roundoff[0] > 0.0, "{r:?}");
    // all values 0: exact
    assert_eq!(boxed(|_| 0.0, &[0.], &[1e300], &opts(1e-8, BoxRule::Auto)).unwrap().roundoff[0], 0.0);
}

#[test]
fn the_budget_asked_for_is_enough() {
    let tri: Vec<f64> = (0..100).flat_map(|k| { let k = k as f64; [k, 0., k + 1., 0., k, 1.] }).collect();
    let run = |max| integrate_simplices(pointwise::<()>(2, 1, |_, y| y[0] = 1.0), 1, 2, &tri, &SimplexOptions { control: ctl(1e-6, max), s: 3 }, NO);
    assert_eq!(run(100).unwrap_err(), CubatureError::BudgetTooSmall { needed: 2000 });
    assert_eq!(run(2000).unwrap().evals, 2000);
    let mut rng = Rng(3);
    for n in 1..=4usize {
        for shared in [false, true] {
            let mut pts: Vec<f64> = (0..49 * n).map(|_| if shared { (rng.next() % 7) as f64 / 6.0 } else { rng.unit() }).collect();
            pts.extend_from_within(0..5 * n); // repeated points
            let go = |max| boxed(|_| 1.0, &vec![0.; n], &vec![1.; n], &BoxOptions { control: Control { keep_regions: true, ..ctl(1e-6, max) }, points: pts.clone(), rule: BoxRule::Auto });
            let one = if n == 1 { 15 } else { 1 + 2 * n as u64 * (n as u64 + 1) + (1 << n) };
            let Err(CubatureError::BudgetTooSmall { needed }) = go(one) else { panic!() };
            let r = go(needed).unwrap();
            if n == 1 || !shared {
                // exact when no two points share a coordinate
                assert_eq!(r.evals, needed);
            }
            if n == 1 && !shared { assert_eq!(needed, 750); }
            // every point is a corner of every region that contains it
            let g = r.regions.unwrap().geometry;
            for b in g.chunks(2 * n) {
                for p in pts.chunks(n) {
                    let touches = (0..n).all(|i| b[i] <= p[i] && p[i] <= b[n + i]);
                    assert!(!touches || (0..n).all(|i| b[i] == p[i] || p[i] == b[n + i]));
                }
            }
            assert!((r.estimate[0] - 1.0).abs() < 1e-12);
        }
    }
}

#[test]
fn many_points_are_cut_fast() {
    // 400000 points: quadratic work would take minutes
    let k = 400_000;
    let pts: Vec<f64> = (1..=k).map(|i| i as f64 / (k + 1) as f64).collect();
    let t = std::time::Instant::now();
    let r = boxed(|_| 1.0, &[0.], &[1.], &BoxOptions { control: ctl(1e-6, 10_000_000), points: pts, rule: BoxRule::Auto }).unwrap();
    assert_eq!(r.evals, 15 * (k + 1));
    assert!(t.elapsed().as_secs() < 20, "{:?}", t.elapsed());
}

#[test]
fn simplex_volumes_at_all_scales() {
    let area = |v: &[f64]| simplex_volume(2, v).unwrap();
    for e in [0, 155, 160, 162, 200, 300] {
        let (a, b) = (2f64.powi(3 * e), 2f64.powi(-3 * e));
        // columns, then rows, then both far apart
        assert_eq!(area(&[0., 0., a, b, a, 2.0 * b]), 0.5, "{e}");
        assert_eq!(area(&[0., 0., a, a, b, 2.0 * b]), 0.5, "{e}");
        assert_eq!(area(&[0., 0., 2.0 * b, b, a, a]), 0.5, "{e}");
    }
    assert!((area(&[0., 0., 1e300, 1e-20, 1e300, 3e-20]) / 1e280 - 1.0).abs() < 1e-15);
    let v = [0., 0., 1e200, 1e-200, 1e200, 2e-200];
    let r = integrate_simplices(pointwise::<()>(2, 1, |_, y| y[0] = 1.0), 1, 2, &v, &SimplexOptions::default(), NO).unwrap();
    assert!((r.estimate[0] - 0.5).abs() < 1e-14 && r.evals > 0, "{r:?}");
    // flat up to the last bit: twice the area is 2^-104
    let e = f64::EPSILON;
    assert_eq!(area(&[0., 0., 1.0 + e, 1.0, 1.0, 1.0 - e]), e * e / 2.0);
    // n = 8 with the widest spread of exponents
    let mut v = vec![0.0; 72];
    for i in 0..8 { v[(i + 1) * 8 + i] = if i % 2 == 0 { 2f64.powi(1000) } else { 2f64.powi(-1000) }; }
    for i in 0..4 { v[(2 * i + 1) * 8 + (2 * i + 3) % 8] = 5e-324; }
    assert_eq!(simplex_volume(8, &v).unwrap(), 1.0 / 40320.0);
}

#[test]
fn the_guard_fits_the_rule() {
    // points used with the default guard against no guard, on smooth functions: at most twice as many
    let mut pairs = vec![];
    let off = |mut o: BoxOptions| { o.control.guard = Some(f64::INFINITY); o };
    for rule in [BoxRule::Gk15, BoxRule::Gk21] {
        for f in [&(|x: &[f64]| (100.0 * x[0]).cos()) as &dyn Fn(&[f64]) -> f64, &|x| (-100.0 * (x[0] - 0.4) * (x[0] - 0.4)).exp(), &|x| 1.0 / (0.0025 + (x[0] - 0.4) * (x[0] - 0.4))] {
            let o = opts(1e-8, rule);
            pairs.push((boxed(f, &[0.], &[1.], &o).unwrap().evals, boxed(f, &[0.], &[1.], &off(o)).unwrap().evals));
        }
    }
    for s in [5, 8] {
        let mut e = [0; 2];
        for (e, guard) in e.iter_mut().zip([None, Some(f64::INFINITY)]) {
            let control = Control { guard, ..ctl(1e-10, 5_000_000) };
            *e = integrate_simplices(pointwise::<()>(2, 1, |x, y| y[0] = (-25.0 * (x[0] - 0.3).powi(2) - 16.0 * (x[1] - 0.3).powi(2)).exp()), 1, 2, &[0., 0., 1., 0., 0., 1.], &SimplexOptions { control, s }, NO).unwrap().evals;
        }
        pairs.push((e[0], e[1]));
    }
    println!("points with the default guard and without: {pairs:?}");
    assert!(pairs.iter().all(|(a, b)| a <= &(2 * b)), "{pairs:?}");
}

// ---- `points` and infinite sides ----

#[test]
fn a_narrow_peak_needs_a_box_around_it() {
    // SPEC.md, "Not proved": normal density, mean (5, .., 5), deviation 0.1
    let inf = f64::INFINITY;
    for (n, lo, hi) in [(2usize, -11.0, 21.0), (2, -inf, inf), (3, 1.0, 9.0), (3, -11.0, 21.0), (3, -inf, inf), (3, 0.0, inf)] {
        let bell = |x: &[f64]| (-50.0 * x.iter().map(|x| (x - 5.0) * (x - 5.0)).sum::<f64>()).exp() * (50.0 / std::f64::consts::PI).powf(n as f64 / 2.0);
        let mut o = opts(1e-3, BoxRule::Auto);
        // two opposite corners of a small box around the mass: right
        o.points = [vec![4.4; n], vec![5.6; n]].concat();
        close(&boxed(bell, &vec![lo; n], &vec![hi; n], &o).unwrap(), 1.0, 1e-3);
        // a point at the peak hides it: 2^-n of the integral or less, and Converged
        o.points = vec![5.0; n];
        let r = boxed(bell, &vec![lo; n], &vec![hi; n], &o).unwrap();
        assert!(r.status == Status::Converged && r.estimate[0] < 1.01 * 0.5f64.powi(n as i32), "{n} {lo} {r:?}");
    }
}

#[test]
fn a_singular_finite_limit_of_a_half_infinite_side() {
    // Gamma(1/4), computed with mpmath in 40 digits
    let (inf, g) = (f64::INFINITY, 3.625_609_908_221_908);
    let f = |x: &[f64]| x[0].abs().powf(-0.75) * (-x[0].abs()).exp();
    let o = opts(1e-8, BoxRule::Auto);
    // the finite limit is t = 1 wherever it is, so 0 is no better than any other place
    for (a, b) in [(0.0, inf), (-inf, 0.0)] {
        let r = boxed(f, &[a], &[b], &o).unwrap();
        assert!(r.status == Status::Exhausted && (r.estimate[0] - g).abs() > 1e-4, "{r:?}");
    }
    // cut into a finite box and the rest: right
    let (p, q) = (boxed(f, &[0.0], &[1.0], &o).unwrap(), boxed(f, &[1.0], &[inf], &o).unwrap());
    assert_eq!((p.status, q.status), (Status::Converged, Status::Converged));
    assert!((p.estimate[0] + q.estimate[0] - g).abs() < 1e-8 * g);
    // on (-inf, inf), 0 is t = 0
    let r = boxed(f, &[-inf], &[inf], &BoxOptions { points: vec![0.0], ..o }).unwrap();
    close(&r, 2.0 * g, 2e-8 * g);
}

#[test]
fn points_outside_a_half_infinite_side_do_not_cut() {
    // the t of these points rounds to a limit of the side
    let inf = f64::INFINITY;
    let regions = |a: [f64; 2], b: [f64; 2], x: f64| {
        let mut o = opts(1e-6, BoxRule::Auto);
        o.points = vec![x, 0.5];
        o.control.keep_regions = true;
        boxed(|_| 0.0, &a, &b, &o).unwrap().regions.unwrap().count
    };
    assert_eq!(regions([0., 0.], [inf, 1.], -1e-20), 1);
    assert_eq!(regions([1e308, 0.], [inf, 1.], -1.7e308), 1);
    assert_eq!(regions([-inf, 0.], [0., 1.], 1e-20), 1);
    assert_eq!(regions([-inf, 0.], [-1e308, 1.], 1.7e308), 1);
    // on the face they do
    assert_eq!(regions([0., 0.], [inf, 1.], 0.0), 2);
}

// ---- statements of SPEC.md about errors, estimates and statuses ----

#[test]
fn a_far_point_can_overflow() {
    // the last region is so narrow in t that a node rounds to t = 1
    let inf = f64::INFINITY;
    let run = |a: f64, x: f64| boxed(|x| (-x[0] * x[0]).exp(), &[a], &[inf], &BoxOptions { points: vec![x], ..opts(1e-6, BoxRule::Auto) });
    let root = std::f64::consts::PI.sqrt();
    for x in [1e12, 2e16, 1e300] { close(&run(-inf, x).unwrap(), root, 1e-14); }
    for x in [4e13, 1e14, 3.3e15] {
        assert_eq!(run(-inf, x).unwrap_err(), CubatureError::Overflow);
        // not on a half-infinite side
        close(&run(0.0, x).unwrap(), root / 2.0, 1e-6);
    }
}

#[test]
fn a_smooth_function_can_miss_the_tolerance() {
    let pi = std::f64::consts::PI;
    let wrong = |r: Outcome, truth: f64, rel: f64, evals: u64| {
        let off = (r.estimate[0] - truth).abs();
        assert!(r.status == Status::Converged && r.evals == evals && off > r.error[0] && off > rel * truth.abs(), "{r:?}");
    };
    // int sin(x+y+z) over [0, pi]^3 = -8
    let sin = |x: &[f64]| (x[0] + x[1] + x[2]).sin();
    wrong(boxed(sin, &[0.; 3], &[pi; 3], &opts(1e-2, BoxRule::Auto)).unwrap(), -8.0, 1e-2, 33);
    close(&boxed(sin, &[0.; 3], &[pi; 3], &opts(1e-4, BoxRule::Auto)).unwrap(), -8.0, 8e-4);
    // the truth is an alternating sum of (1 + c.x)^-1 / (4! c1 c2 c3 c4) over the 16 corners
    let (c, a, b) = ([1.24, 1.221, 2.317, 0.512], [0.013, 0.185, -0.073, 0.237], [0.99, 1.053, 0.67, 0.697]);
    let truth = (0..16).map(|k| {
        let t: f64 = (0..4).map(|i| c[i] * if k >> i & 1 == 1 { b[i] } else { a[i] }).sum();
        if (k as u32).count_ones() % 2 == 0 { 1.0 / (1.0 + t) } else { -1.0 / (1.0 + t) }
    }).sum::<f64>() / (24.0 * c.iter().product::<f64>());
    let f = |x: &[f64]| (1.0 + x.iter().zip(&c).map(|(x, c)| x * c).sum::<f64>()).powi(-5);
    wrong(boxed(f, &a, &b, &opts(1e-4, BoxRule::Auto)).unwrap(), truth, 1e-4, 57);
    close(&boxed(f, &a, &b, &opts(1e-7, BoxRule::Auto)).unwrap(), truth, 1e-7 * truth);
    // singular at an end: x^-0.9 and x^-0.75 on [0, 1], x^-1.1 on [1, inf)
    for (e, a, b, rel, truth, evals) in [(-0.9, 0.0, 1.0, 1e-3, 10.0, 2205), (-0.75, 0.0, 1.0, 1e-2, 4.0, 435), (-1.1, 1.0, f64::INFINITY, 1e-2, 10.0, 1065)] {
        wrong(boxed(|x| x[0].powf(e), &[a], &[b], &opts(rel, BoxRule::Auto)).unwrap(), truth, rel, evals);
    }
}

#[test]
fn numbers_and_status_agree_after_huge_values() {
    // 1/(1e-4 + (x - 0.3)^2) on [0, 1], but the first evaluations give random values up to 5e59; no guard.  The status can be late
    // (MaxEvals although the goal is met, SPEC.md "Results"), never early, and the numbers are right.
    let truth = 100.0 * (70f64.atan() + 30f64.atan());
    let (mut late, mut done) = (0, 0);
    for seed in 1..=200 {
        let mut rng = Rng(0x9E37_79B9_7F4A_7C15u64.wrapping_mul(seed) | 1);
        let (mut left, mut o) = (15 * (1 + rng.next() % 40), opts(1e-6, BoxRule::Gk15));
        o.control.guard = Some(f64::INFINITY);
        o.control.max_evals = 3000;
        let r = boxed(|x| if left > 0 { left -= 1; (rng.unit() - 0.5) * 10f64.powf(60.0 * rng.unit()) } else { 1.0 / (1e-4 + (x[0] - 0.3) * (x[0] - 0.3)) }, &[0.], &[1.], &o).unwrap();
        let met = r.error[0] + r.roundoff[0] <= 1e-6 * r.estimate[0].abs();
        assert!(met || r.status != Status::Converged, "{seed} {r:?}");
        if met && r.status == Status::Converged { done += 1; }
        if met && r.status != Status::Converged { late += 1; }
        if met { assert!((r.estimate[0] - truth).abs() < 1e-6 * truth, "{seed} {r:?}"); }
    }
    println!("after huge values: {done} converged, {late} met the goal without noticing it");
    assert!(done > 100);
}

#[test]
fn needed_can_be_too_large_when_two_points_share_a_t() {
    let run = |u: f64, v: f64, max: u64| {
        let o = BoxOptions { control: Control { abs_tol: 1e300, max_evals: max, ..Control::default() }, points: vec![u, 0.1, v, 0.2], ..Default::default() };
        boxed(|_| 0.0, &[f64::NEG_INFINITY, 0.], &[f64::INFINITY, 1.], &o).map(|r| r.evals)
    };
    for (u, v, used) in [(1.0, 2.0, 119), (1e13, 1.000000000001e13, 102)] {
        assert_eq!(run(u, v, 17), Err(CubatureError::BudgetTooSmall { needed: 119 }));
        assert_eq!(run(u, v, 119), Ok(used));
    }
}
