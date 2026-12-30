//! Every public function, output field and option against fixed numbers.
//!
//! The numbers in `data` are not published values: `check/reference.py`, a second implementation of SPEC.md that
//! shares no code with `src/`, computed them in 40 digits.  The volumes below are exact fractions by hand.
use sagebrush_cubature::*;
mod data;

pub struct Case {
    name: &'static str,
    n: usize,
    m: usize,
    rule: BoxRule,
    /// 0 for boxes
    s: usize,
    f: &'static str,
    c: &'static [f64],
    w: &'static [f64],
    /// limits of a box, or `a` = the vertices of the simplices
    a: &'static [f64],
    b: &'static [f64],
    points: &'static [f64],
    abs_tol: f64,
    rel_tol: f64,
    norm: Norm,
    max_evals: u64,
    max_bytes: usize,
    guard: Option<f64>,
    status: Status,
    evals: u64,
    splits: u64,
    count: usize,
    estimate: &'static [f64],
    error: &'static [f64],
    roundoff: &'static [f64],
    /// empty when there are more than 40 regions
    geometry: &'static [f64],
    rest: &'static [f64],
    rerr: &'static [f64],
}

/// Component j has the coefficients c rotated by j.
fn fun(k: &Case, x: &[f64], j: usize) -> f64 {
    let c = |i: usize| k.c[(i + j) % k.c.len()];
    let terms = x.iter().zip(k.w).enumerate().map(|(i, (x, w))| (c(i), x - w));
    match k.f {
        "peak" => terms.map(|(c, d)| 1.0 / (1.0 + c * d * d)).product::<f64>() * (-0.25f64).powi(j as i32),
        "gauss" => (-terms.map(|(c, d)| c * d * d).sum::<f64>()).exp(),
        "step" => if x[0] < k.w[0] { 1.0 } else { 0.0 },
        _ => x.iter().enumerate().map(|(i, x)| c(i) * x.powi(6)).sum::<f64>() + k.w[0] * x[0].powi(9),
    }
}

fn run(k: &Case, keep_regions: bool) -> Outcome {
    let control = Control { abs_tol: k.abs_tol, rel_tol: k.rel_tol, norm: k.norm, max_evals: k.max_evals, max_splits: u64::MAX, max_bytes: k.max_bytes, keep_regions, guard: k.guard };
    let f = pointwise::<()>(k.n, k.m, |x, y| for (j, y) in y.iter_mut().enumerate() { *y = fun(k, x, j) });
    if k.s == 0 {
        integrate_box(f, k.m, k.a, k.b, &BoxOptions { control, rule: k.rule, points: k.points.to_vec() }, &|| false).unwrap()
    } else {
        integrate_simplices(f, k.m, k.n, k.a, &SimplexOptions { control, s: k.s }, &|| false).unwrap()
    }
}

/// |got - want| <= rel |want| + abs for every entry
fn near(what: &str, got: &[f64], want: &[f64], rel: f64, abs: f64) {
    assert_eq!(got.len(), want.len(), "{what}");
    for (i, (g, w)) in got.iter().zip(want).enumerate() {
        assert!((g - w).abs() <= rel * w.abs() + abs, "{what}[{i}]: {g:e} instead of {w:e}");
    }
}

#[test]
fn fixed_numbers() {
    for k in data::CASES {
        let r = run(k, true);
        println!("{}: {:?} {} {}", k.name, r.status, r.evals, r.splits);
        assert_eq!((r.status, r.evals, r.splits), (k.status, k.evals, k.splits), "{}", k.name);
        let size = k.estimate.iter().fold(0.0, |a: f64, x| a.max(x.abs()));
        let what = |s: &str| format!("{}, {s}", k.name);
        near(&what("estimate"), &r.estimate, k.estimate, 1e-13, 1e-14 * size);
        near(&what("error"), &r.error, k.error, 1e-9, 1e-14 * size);
        near(&what("roundoff"), &r.roundoff, k.roundoff, 1e-9, 0.0);
        let g = r.regions.unwrap();
        assert_eq!(g.count, k.count, "{}", k.name);
        assert_eq!((g.estimate.len(), g.error.len()), (k.count * k.m, k.count * k.m));
        if !k.geometry.is_empty() {
            near(&what("geometry"), &g.geometry, k.geometry, 4e-16, 0.0);
            near(&what("estimate of a region"), &g.estimate, k.rest, 1e-13, 1e-14 * size);
            near(&what("error of a region"), &g.error, k.rerr, 1e-9, 1e-14 * size);
        }
        // the same numbers without the regions
        let q = run(k, false);
        assert!(q.regions.is_none() && q.estimate == r.estimate && q.error == r.error && q.roundoff == r.roundoff);
    }
}

#[test]
fn fixed_roundoff_of_underflow() {
    // N points, all values 2^-1074, side 2^1000: every other part of the bound underflows, N * 2^-74 is left
    let o = BoxOptions::default();
    let f = || pointwise::<()>(1, 1, |_, y| y[0] = 5e-324);
    let r = integrate_box(f(), 1, &[0.], &[2f64.powi(1000)], &o, &|| false).unwrap();
    assert_eq!(r.roundoff[0], 15.0 * 2f64.powi(-74));
    let r = integrate_simplices(f(), 1, 1, &[0., 2f64.powi(1000)], &SimplexOptions { s: 1, ..Default::default() }, &|| false).unwrap();
    assert_eq!(r.roundoff[0], 3.0 * 2f64.powi(-74));
}

#[test]
fn fixed_volumes() {
    // edge vectors in rows; |det| by hand: 3; 1*5-2*3 = -1; 2*(3*4-1*1) - 1*(1*4-0) = 18
    assert_eq!(simplex_volume(1, &[5., 2.]).unwrap(), 3.0);
    assert_eq!(simplex_volume(2, &[10., 20., 11., 22., 13., 25.]).unwrap(), 0.5);
    assert_eq!(simplex_volume(3, &[1., 1., 1., 3., 2., 1., 2., 4., 2., 1., 2., 5.]).unwrap(), 3.0);
    // edges (1, -2^-100) and (1, 1 + 2^-53): |det| = 1 + 2^-53 + 2^-100 is just above a tie, so it rounds up to 1 + 2^-52
    let p = |e| 2f64.powi(e);
    assert_eq!(simplex_volume(2, &[0., -p(-53), 1., -p(-53) - p(-100), 1., 1.]).unwrap(), (1.0 + p(-52)) / 2.0);
    // corner simplices with edges 2, 3, 2, 3, ..: 6^(n/2) / n!
    for (n, want) in [(4usize, 36.0 / 24.0), (6, 216.0 / 720.0), (8, 1296.0 / 40320.0)] {
        let mut v = vec![0.0; n * (n + 1)];
        for i in 0..n { v[(i + 1) * n + i] = 2.0 + (i % 2) as f64; }
        assert_eq!(simplex_volume(n, &v).unwrap(), want);
    }
}

#[test]
fn defaults_blocks_and_messages() {
    let c = Control::default();
    assert_eq!((c.abs_tol, c.rel_tol, c.norm, c.max_evals, c.max_bytes, c.keep_regions, c.guard), (0.0, 1e-8, Norm::Individual, 5_000_000, 1 << 30, false, None));
    assert_eq!((SimplexOptions::default().s, BoxOptions::default().rule, BoxOptions::default().points.len()), (3, BoxRule::Auto, 0));
    assert_eq!((MAX_COMPONENTS, MAX_BATCH), (1 << 26, 4096));
    // 21^3 = 9261 points in blocks of 4096; pointwise hands out one point after the other
    let mut sizes = vec![];
    let o = BoxOptions { control: Control { abs_tol: 1e300, ..c }, rule: BoxRule::Gk21, points: vec![] };
    integrate_box::<(), _>(|x, y| { sizes.push((x.len(), y.len())); y.fill(1.0); Ok(()) }, 2, &[0.; 3], &[1.; 3], &o, &|| false).unwrap();
    assert_eq!(sizes, [(12288, 8192), (12288, 8192), (3207, 2138)]);
    // at most 2^20 values in one call: 17 points with 65536 components go in blocks of 16
    sizes.clear();
    let o = BoxOptions { rule: BoxRule::Auto, ..o };
    integrate_box::<(), _>(|x, y| { sizes.push((x.len(), y.len())); y.fill(1.0); Ok(()) }, 65536, &[0.; 2], &[1.; 2], &o, &|| false).unwrap();
    assert_eq!(sizes, [(32, 1 << 20), (2, 1 << 16)]);
    let mut y = [0.0; 4];
    pointwise::<()>(3, 2, |x, y| { y[0] = x[0] + 10.0 * x[1]; y[1] = x[2]; })(&[1., 2., 3., 4., 5., 6.], &mut y).unwrap();
    assert_eq!(y, [21., 3., 54., 6.]);
    let text = |e: CubatureError<&str>| e.to_string();
    assert_eq!(text(CubatureError::Invalid("x")), "invalid argument: x");
    assert_eq!(text(CubatureError::BudgetTooSmall { needed: 7 }), "max_evals is too small: 7 are enough for the starting regions");
    assert_eq!(text(CubatureError::NotFinite { point: vec![0.5], component: 1 }), "the integrand is not finite at [0.5] (component 1)");
    assert_eq!([text(CubatureError::Overflow), text(CubatureError::OutOfMemory), text(CubatureError::Cancelled), text(CubatureError::Integrand("e"))], ["overflow", "out of memory", "cancelled", "integrand: e"]);
}

/// Integrate over a box with the options of `control`.
fn boxes(m: usize, a: &[f64], b: &[f64], rule: BoxRule, points: &[f64], control: Control, f: impl FnMut(&[f64], &mut [f64])) -> Outcome {
    integrate_box(pointwise::<()>(a.len(), m, f), m, a, b, &BoxOptions { control, rule, points: points.to_vec() }, &|| false).unwrap()
}

#[test]
fn fixed_numbers_at_the_ends_of_f64() {
    // a side longer than the largest number: int (1+u)^2 du over [-3/4, 1] = 511/192, x = u * MAX
    let max = f64::MAX;
    let r = boxes(1, &[-0.75 * max], &[max], BoxRule::Auto, &[], Control::default(), |x, y| y[0] = 1e-10 * (1.0 + x[0] / max).powi(2));
    assert_eq!(r.evals, 15);
    near("wide side", &[r.estimate[0] / max], &[511e-10 / 192.0], 1e-14, 0.0);
    // every part of the bound except the last underflows: 4 * 2^-1074
    let tiny = |_: &[f64], y: &mut [f64]| y[0] = 1e-310;
    let r = boxes(1, &[0.], &[1e-10], BoxRule::Auto, &[], Control::default(), tiny);
    assert_eq!(r.roundoff[0], 4.0 * 5e-324);
    let o = SimplexOptions::default();
    let r = integrate_simplices(pointwise::<()>(1, 1, tiny), 1, 1, &[0., 1e-10], &o, &|| false).unwrap();
    assert_eq!(r.roundoff[0], 4.0 * 5e-324);
    // edges (2^-60 - 1, 2^-61 - 1) and (-1, -1): |det| = 2^-61
    let p = |e| 2f64.powi(e);
    assert_eq!(simplex_volume(2, &[1., 1., p(-60), p(-61), 0., 0.]).unwrap(), p(-62));
    // a difference of two vertices above f64, though the area is not
    assert_eq!(simplex_volume(2, &[-1.7e308, 0., 1.7e308, 0., 0., 1e-300]).unwrap_err(), CubatureError::Overflow);
}

#[test]
fn fixed_regions_of_a_point_at_the_end() {
    // t = 0, 2/(1 + sqrt 5) and 1: the third point cuts only the regions at the upper end, in the second variable
    let inf = f64::INFINITY;
    let c = Control { keep_regions: true, ..Control::default() };
    let r = boxes(1, &[-inf, 0.], &[inf, 1.], BoxRule::Auto, &[0., 0., 1., 0., 1.5e308, 0.75], c, |_, y| y[0] = 0.0);
    let t = 0.618_033_988_749_894_8;
    near("regions", &r.regions.unwrap().geometry, &[-1., 0., 0., 1., 0., 0., t, 1., t, 0., 1., 0.75, t, 0.75, 1., 1.], 4e-16, 0.0);
}

#[test]
fn flat_simplices_cost_nothing() {
    let v = [0., 0., 1., 0., 0., 1., 0., 0., 1., 1., 2., 2.];
    let run = |max_evals| integrate_simplices(pointwise::<()>(2, 1, |_, y| y[0] = 1.0), 1, 2, &v, &SimplexOptions { control: Control { max_evals, ..Control::default() }, s: 3 }, &|| false);
    assert_eq!(run(19).unwrap_err(), CubatureError::BudgetTooSmall { needed: 20 });
    assert_eq!(run(20).unwrap().evals, 20);
}

#[test]
fn simplices_stop_at_the_grid() {
    // x^-0.9 on [0, 1]: the segment at 0 is halved until its vertex is 2^-52, one unit
    let c = Control { rel_tol: 0.0, keep_regions: true, ..Control::default() };
    let r = integrate_simplices(pointwise::<()>(1, 1, |x, y| y[0] = x[0].powf(-0.9)), 1, 1, &[0., 1.], &SimplexOptions { control: c, s: 3 }, &|| false).unwrap();
    assert_eq!(r.status, Status::Exhausted);
    let g = r.regions.unwrap().geometry;
    assert!(g.chunks(6).all(|g| g[0] + g[1] == 2f64.powi(52) && g[2] + g[3] == 2f64.powi(52)));
    assert_eq!(g.chunks(6).map(|g| g[5]).fold(0.0, f64::max), 52.0);
}

/// Error of the regions of a line that SPEC.md does not divide.
fn undivided(r: &Outcome) -> f64 {
    let g = r.regions.as_ref().unwrap();
    g.geometry.chunks(2).zip(&g.error).filter(|(g, _)| (g[1] - g[0]) / 2.0 <= 2f64.powi(-44) * g[1].abs()).map(|(_, e)| e).sum()
}

#[test]
fn exhausted_only_when_the_undivided_regions_miss_the_tolerance() {
    let c = |abs_tol| Control { abs_tol, rel_tol: 0.0, keep_regions: true, ..Control::default() };
    // singular at 1, and a jump at 0.3
    let f = |x: &[f64], y: &mut [f64]| y[0] = (1.0 - x[0]).powf(-0.5) + if x[0] < 0.3 { 1.0 } else { 0.0 };
    let r = boxes(1, &[0.], &[1.], BoxRule::Auto, &[], c(0.0), f);
    let z = undivided(&r);
    assert!(r.status == Status::Exhausted && z > 0.0);
    assert_eq!(boxes(1, &[0.], &[1.], BoxRule::Auto, &[], c(1.2 * z), f).status, Status::Converged);
    assert_eq!(boxes(1, &[0.], &[1.], BoxRule::Auto, &[], c(0.8 * z), f).status, Status::Exhausted);
    // a jump, and a tolerance that keeps the refinement busy: also what the guard wants to cut again is not divided
    // below the limit
    let f = |x: &[f64], y: &mut [f64]| y[0] = if x[0] < 0.3 { 1.0 } else { 0.0 };
    let r = boxes(1, &[0.], &[1.], BoxRule::Auto, &[], c(0.0), f);
    let r = boxes(1, &[0.], &[1.], BoxRule::Auto, &[], Control { max_evals: 60_000, ..c(1.0001 * (undivided(&r) + r.roundoff[0])) }, f);
    assert_eq!((r.status, r.evals), (Status::MaxEvals, 59_985));
    for g in r.regions.unwrap().geometry.chunks(2) {
        assert!(g[1] - g[0] > 2f64.powi(-44) * g[1], "{g:?} comes from a region that is not to be divided");
    }
}

#[test]
fn norms_against_one_component() {
    let c = |norm, abs_tol, rel_tol| Control { norm, abs_tol, rel_tol, max_evals: 200_000, ..Control::default() };
    let step = |k: f64| move |x: &[f64], y: &mut [f64]| y.fill(if x[0] < 0.3 { k } else { 0.0 });
    let one = boxes(1, &[0.], &[1.], BoxRule::Auto, &[], c(Norm::Individual, 0.0, 1e-17), step(1.0));
    for norm in [Norm::L1, Norm::L2, Norm::Max] {
        // equal components: the same work and the same end as for one of them
        let r = boxes(2, &[0.], &[1.], BoxRule::Auto, &[], c(norm, 0.0, 1e-17), step(1.0));
        assert_eq!((one.status, one.evals), (Status::Exhausted, r.evals));
        assert_eq!(r.status, one.status, "{norm:?}");
        // the roundoff, 24 * 2^-53, counts against the tolerance 1e-15
        let r = boxes(2, &[0.; 2], &[1.; 2], BoxRule::Auto, &[], c(norm, 0.0, 1e-15), |_, y| y.fill(1.0));
        assert_eq!((r.status, r.evals), (Status::RoundoffLimit, 17));
        // abs_tol near the largest numbers: the same work as 2^-1000 times all of it
        let p = 2f64.powi(-1000);
        let r = boxes(2, &[0.], &[1.], BoxRule::Auto, &[], c(norm, 1e294, 0.0), step(1e300));
        let q = boxes(2, &[0.], &[1.], BoxRule::Auto, &[], c(norm, 1e294 * p, 0.0), step(1e300 * p));
        assert_eq!((r.status, r.evals), (Status::Converged, q.evals));
        assert!(r.error[0] <= 1e294);
    }
}

#[test]
fn a_component_at_its_roundoff_is_ignored() {
    // the integral of x - 1/2 is 0 and never met relatively; the work is that for the other component
    let peak = |x: &[f64]| 1.0 / (1.0 + 9.0 * (x[0] - 0.21) * (x[0] - 0.21)) / (1.0 + 5.0 * (x[1] - 0.64) * (x[1] - 0.64));
    let c = Control { rel_tol: 1e-6, ..Control::default() };
    let one = boxes(1, &[0.; 2], &[1.; 2], BoxRule::Auto, &[], c.clone(), |x, y| y[0] = peak(x));
    let two = boxes(2, &[0.; 2], &[1.; 2], BoxRule::Auto, &[], c, |x, y| { y[0] = x[0] - 0.5; y[1] = peak(x); });
    assert_eq!((one.status, two.status), (Status::Converged, Status::RoundoffLimit));
    assert_eq!((two.evals, two.estimate[1]), (one.evals, one.estimate[0]));
}
