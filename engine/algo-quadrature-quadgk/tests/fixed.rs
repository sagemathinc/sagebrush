//! Fixed numbers. [doc]: a default named in MathWorks' documentation; [2nd]: our own integrand, the numbers by a second program written from
//! SPEC.md's rules alone (Python, nodes by mpmath); [1D], [2D]: printed in Shampine's papers (values, errors and
//! counts of calls); [ref]: computed by check/check.py --refs with 30 digits; [closed]: elementary closed form;
//! [own]: this pack's own output, which check/check.py compares with a second implementation, or which pins our own choices
use quad_quadgk::*;
use std::f64::consts::PI;

const GO: &dyn Fn() -> bool = &|| false;
const INF: f64 = f64::INFINITY;
type R = Result<Integral<f64>, Error>;

fn line(f: impl Fn(f64) -> f64, a: f64, b: f64, o: &Options<f64>) -> R {
    let mut g = |x: &[f64], y: &mut [f64]| {
        y.iter_mut().zip(x).for_each(|(y, x)| *y = f(*x));
        Ok(())
    };
    integral(&mut g, a, b, o, GO)
}
fn tols(abs_tol: f64, rel_tol: f64) -> Options<f64> {
    Options { abs_tol, rel_tol, ..Options::quadgk() }
}
#[track_caller]
fn near(x: f64, y: f64, tol: f64) {
    assert!((x - y).abs() <= tol, "{x:?} {y:?} {:e}", (x - y).abs());
}
fn each(v: &mut [f64], x: &[f64], f: impl Fn(f64) -> f64) -> Result<(), Stop> {
    v.iter_mut().zip(x).for_each(|(v, x)| *v = f(*x));
    Ok(())
}
type Lim<'a> = &'a mut dyn FnMut(&[&[f64]], &mut [f64]) -> Result<(), Stop>;
fn plane(f: impl Fn(f64, f64) -> f64) -> impl FnMut(&[&[f64]], &mut [f64]) -> Result<(), Stop> {
    move |p, z| {
        (0..z.len()).for_each(|i| z[i] = f(p[0][i], p[1][i]));
        Ok(())
    }
}
fn space(f: impl Fn(f64, f64, f64) -> f64) -> impl FnMut(&[&[f64]], &mut [f64]) -> Result<(), Stop> {
    move |p, z| {
        (0..z.len()).for_each(|i| z[i] = f(p[0][i], p[1][i], p[2][i]));
        Ok(())
    }
}

#[test]
fn defaults() {
    let q = Options::<f64>::quadgk();
    assert_eq!((q.abs_tol, q.rel_tol, q.max_intervals, q.dim, q.single), (1e-10, 1e-6, 650, 1, false)); // [doc]
    assert_eq!(q, Options::integral());
    let s = Options::<f64>::quadgk_single();
    assert_eq!((s.abs_tol, s.rel_tol, s.max_intervals, s.single), (1e-5, 1e-4, 650, true)); // [doc]
    let t = Options2::quad2d();
    assert_eq!((t.abs_tol, t.rel_tol, t.max_evals, t.singular, t.sector, t.single), (1e-5, 100.0 * f64::EPSILON, 2000, true, false, false)); // [doc]
    let t = Options2::integral2();
    assert_eq!((t.abs_tol, t.rel_tol, t.max_evals, t.singular), (1e-10, 1e-6, 10_000, true)); // [doc], 10,000 [own]
}

#[test]
fn oscillating() {
    // [2nd] Q, its estimate, and how many subintervals the next step needs
    let f = |x: f64| (31000.0 * x).cos();
    let r = line(f, 0.0, 2.0, &Options::quadgk()).unwrap();
    near(r.q[0], 0.0072225188246, 1e-10);
    near(r.err, 0.2240971312619, 1e-9);
    assert_eq!(r.status, Status::IntervalLimit { needed: 1248 });
    assert_eq!((r.calls, r.evals), (7, 15 * r.intervals));
    // 7 steps: 1248 allows one more, 1247 doesn't
    let more = |n| line(f, 0.0, 2.0, &Options { max_intervals: n, ..Options::quadgk() }).unwrap();
    assert_eq!(more(1247).calls, 7);
    assert_eq!(more(1248).calls, 8);
    // sin(62000)/31000 [closed], with room for 1e5 subintervals
    near(more(100_000).q[0], -2.0006040920482632e-5, 1e-12);
}

#[test]
fn singular_end() {
    // x^(-1/4): 4/3 [closed]; what the rule gives for it, its estimate and the counts [2nd]
    let f = |x: f64| x.powf(-0.25);
    let r = line(f, 0.0, 1.0, &Options::integral()).unwrap();
    near(r.q[0], 1.333333363651492, 1e-15);
    near(r.err, 5.24815081e-7, 1e-13);
    assert_eq!((r.calls, r.intervals, r.evals, r.status), (5, 18, 270, Status::Converged));
    assert_eq!(r.errs, [r.err]);
    let r = line(f, 0.0, 1.0, &tols(1e-12, 0.0)).unwrap();
    near(r.q[0], 1.3333333333333741, 1.5e-15);
    assert_eq!(r.calls, 18);
    assert!(r.err < 1e-12);
}

#[test]
fn shampine_1d() {
    // [1D] section 7: e^(-x^2) ln^2 x, defaults there 1e-5: 3 calls, relative error 1.5e-7 ([ref] value)
    let f = |x: f64| (-x * x).exp() * x.ln().powi(2);
    let r = line(f, 0.0, INF, &tols(1e-10, 1e-5)).unwrap();
    assert_eq!(r.calls, 3);
    near(r.q[0], 1.9475221803007815976, 1.5e-7 * 1.95);
    near(line(f, 0.0, INF, &tols(1e-13, 0.0)).unwrap().q[0], 1.9475221803007815976, 1e-13);
    // Gladwell's second problem: 15 calls without, 1 call with breakpoints
    let (p, q) = (1.0 / 3f64.sqrt(), 1.0 / 2f64.sqrt());
    let f = |x: f64| (x - p).abs() + (x - q).abs();
    let exact = 4.548876282957160; // [closed]
    let r = line(f, -1.0, 2.0, &tols(1e-12, 0.0)).unwrap();
    assert_eq!(r.calls, 15);
    near(r.q[0], exact, 1e-12);
    let r = line(f, -1.0, 2.0, &Options { waypoints: vec![q, p], ..tols(1e-12, 0.0) }).unwrap();
    // (4 each in 3 segments, and a cut because the middle one is over 10 times shorter than its right neighbour)
    assert_eq!((r.calls, r.intervals), (1, 13));
    near(r.q[0], exact, 1e-14);
    // Espelid's problem 21: 7 calls, misses the sharp peak by 4e-4; found with breakpoints .59 and .61
    let f = |x: f64| (1..4).map(|i| 1.0 / (20f64.powi(i) * (x - 0.2 * i as f64)).cosh()).sum::<f64>();
    let exact = 0.163494943018637; // [closed]
    let r = line(f, 0.0, 1.0, &tols(1e-12, 0.0)).unwrap();
    assert_eq!(r.calls, 7);
    near((r.q[0] - exact).abs(), 4e-4, 5e-5);
    let r = line(f, 0.0, 1.0, &Options { waypoints: vec![0.59, 0.61], ..tols(1e-12, 0.0) }).unwrap();
    assert_eq!(r.calls, 7);
    near(r.q[0], exact, 1e-15);
}

#[test]
fn maps() {
    // [ref]
    near(line(|x| x.powi(3) * (-2.0 * x).exp() * x.cos(), 0.0, INF, &tols(1e-13, 1e-8)).unwrap().q[0], -0.0672, 1e-15); // Re 6/(2 - i)^4 [closed]
    near(line(|x| x.exp() * x.cos(), -INF, 0.5, &tols(0.0, 1e-10)).unwrap().q[0], 1.1186640598988920349, 1e-14);
    let r = line(|x| 1.0 / (x - 0.25).cosh(), -INF, INF, &tols(0.0, 1e-9)).unwrap();
    near(r.q[0], PI, 1e-14);
    assert_eq!((r.calls, r.intervals), (4, 22)); // [own]
    near(line(|x| x.exp() * x.ln(), 1.0, 0.0, &tols(1e-13, 0.0)).unwrap().q[0], 1.3179021514544038949, 2e-13);
    near(line(|x| 1.0 / (x * x + 2.0 * x + 5.0), 0.0, 3.0, &Options::quadgk()).unwrap().q[0], (2f64.atan() - 0.5f64.atan()) / 2.0, 1e-15); // [closed]
    // singular at both ends: [closed] pi, pi
    near(line(|x| 1.0 / (x.sqrt() * (1.0 + x)), 0.0, INF, &Options::quadgk()).unwrap().q[0], PI, 1e-15);
    near(line(|x| 1.0 / (1.0 + x * x), INF, -INF, &Options::quadgk()).unwrap().q[0], -PI, 1e-14);
    // near the largest double, and values that cancel it
    near(line(|_| 1e-308, -f64::MAX, f64::MAX, &Options::quadgk()).unwrap().q[0], 3.5953862697246314, 4e-15);
    // a = b
    let r = line(|_| 1.0, 2.0, 2.0, &Options::quadgk()).unwrap();
    assert_eq!((r.q, r.err, r.calls, r.status), (vec![0.0], 0.0, 0, Status::Converged));
}

#[test]
fn waypoints() {
    let w = |w: &[f64]| Options { waypoints: w.to_vec(), ..tols(0.0, 1e-10) };
    let bell = |c: f64| move |x: f64| (-(x - c) * (x - c)).exp();
    let root = 1.7724538509055160273; // sqrt pi [closed]
    // singular in the middle; steps; both without a second step
    let r = line(|x| x.abs().powf(-0.5), -1.0, 1.0, &w(&[0.0])).unwrap();
    near(r.q[0], 4.0, 1e-14);
    assert_eq!((r.calls, r.intervals), (1, 12)); // 2 segments with 6 each [own]
    let r = line(|x| if x > 0.3 { 1.0 } else { 0.0 }, 0.0, 1.0, &w(&[0.3])).unwrap();
    near(r.q[0], 0.7, 1e-15);
    // order, repeats and the ends don't matter
    let a = line(|x| (x - 0.3).abs(), 1.0, 0.0, &w(&[0.7, 0.3])).unwrap();
    assert_eq!(a, line(|x| (x - 0.3).abs(), 1.0, 0.0, &w(&[1.0, 0.3, 0.7, 0.3, 0.0])).unwrap());
    near(a.q[0], -0.29, 1e-15);
    // peaks and far waypoints on infinite intervals: every one of these is missed without the cuts of SPEC.md
    for (c, a, b, p) in [(1000.0, -INF, INF, 1000.0), (1000.0, 0.0, INF, 1000.0), (-1000.0, -INF, 0.0, -1000.0), (0.0, -INF, INF, 1e6), (0.0, -INF, INF, -1e6)] {
        near(line(bell(c), a, b, &w(&[p])).unwrap().q[0], root, 1e-12);
    }
    near(line(bell(0.0), -1e100, 1e100, &w(&[-1.0, 1.0])).unwrap().q[0], root, 1e-12);
    for p in [1e-30, 1e-300, 1e9, 1e200] {
        near(line(|x| (-x).exp(), 0.0, INF, &w(&[p])).unwrap().q[0], 1.0, 1e-13);
    }
    // the half line beyond the waypoint: a scale of 1e-20 beside it, and a peak far out
    let r = line(|x| (-x / 1e-20).exp(), 0.0, INF, &w(&[1e-20])).unwrap();
    near(r.q[0] / 1e-20, 1.0, 1e-13);
    let far = |x: f64| (-((x - 1.06e6) / 6e3).powi(2)).exp();
    let r = line(far, 0.0, INF, &Options { waypoints: vec![1e6], ..Options::quadgk() }).unwrap();
    near(r.q[0] / 6e3, root, 1e-7);
    let r = line(|x| (-x / 1e-300).exp(), 0.0, 1.0, &w(&[1e-300])).unwrap();
    near(r.q[0] / 1e-300, 1.0, 1e-13);
}

#[test]
fn tolerances() {
    // the documented floor: 100 eps of the class; 1/(x^2 + 1e-4) needs several steps
    let f = |x: f64| 1.0 / (x * x + 1e-4);
    let o = |rel_tol, single| Options { abs_tol: 0.0, rel_tol, single, ..Options::quadgk() };
    let calls = |rel_tol, single| line(f, -1.0, 1.0, &o(rel_tol, single)).unwrap().calls;
    assert_eq!(calls(1e-30, false), calls(100.0 * f64::EPSILON, false));
    assert_eq!(calls(1e-30, true), calls(100.0 * f32::EPSILON as f64, false));
    assert!(calls(1e-30, true) < calls(1e-30, false));
    // 0 stays 0
    assert!(matches!(line(f64::exp, 0.0, 1.0, &tols(0.0, 0.0)).unwrap().status, Status::IntervalLimit { .. }));
}

#[test]
fn arrays() {
    // e^(-k x/2), k = 1 .. 5: (1 - e^(-k/2)) 2/k [closed], by mpmath; a sixth component with a kink
    let kink = 0.29; // integral of |x - 0.3| [closed]
    let run = |dim: usize| {
        let mut g = |x: &[f64], y: &mut [f64]| {
            for (y, x) in y.chunks_mut(dim).zip(x) {
                (0..dim).for_each(|k| y[k] = if k < 5 { ((k + 1) as f64 * x / -2.0).exp() } else { (x - 0.3).abs() });
            }
            Ok(())
        };
        integral(&mut g, 0.0, 1.0, &Options { dim, ..Options::integral() }, GO).unwrap()
    };
    let exact = [0.78693868057473315279, 0.6321205588285576784, 0.51791322656771344738, 0.43233235838169365405, 0.36716600055044048193];
    let r = run(5);
    assert_eq!((r.q.len(), r.errs.len(), r.calls), (5, 5, 1));
    (0..5).for_each(|k| near(r.q[k], exact[k], 1e-15));
    let r = run(6);
    (0..5).for_each(|k| near(r.q[k], exact[k], 1e-15));
    near(r.q[5], kink, 3e-7);
    assert!(r.calls > 3 && r.err == r.errs[5] && r.errs[0] < 1e-15 && r.err <= 0.29e-6);
}

#[test]
fn contours() {
    let z = C64::new;
    let inverse = |p: &[C64], y: &mut [C64]| {
        for (y, p) in y.iter_mut().zip(p) {
            let (a, b) = (3.0 * p.re, 3.0 * p.im - 1.0);
            *y = C64::new(a / (a * a + b * b), -b / (a * a + b * b));
        }
        Ok(())
    };
    let go = |a: C64, w: &[C64]| integral(&mut { inverse }, a, a, &Options { waypoints: w.to_vec(), abs_tol: 1e-12, rel_tol: 0.0, ..Options::quadgk() }, GO).unwrap();
    // 2 pi i/3 around the pole i/3 of 1/(3z - i), and -2 pi i/3 the other way round [closed]
    let r = go(z(1.0, 0.0), &[z(1.0, 2.0), z(-1.0, 1.0), z(-1.0, -1.0), z(1.0, -1.0)]);
    near(r.q[0].re, 0.0, 1e-14);
    near(r.q[0].im, 2.0 * PI / 3.0, 1e-13);
    near(go(z(-1.0, -1.0), &[z(-1.0, 2.0), z(1.5, 1.0), z(1.0, -1.0)]).q[0].im, -2.0 * PI / 3.0, 1e-13);
    // z^2 along 0, 1 + 2i, 3 - i: (3 - i)^3/3 = 6 - 26i/3 [closed]
    let mut square = |p: &[C64], y: &mut [C64]| {
        y.iter_mut().zip(p).for_each(|(y, p)| *y = C64::new(p.re * p.re - p.im * p.im, 2.0 * p.re * p.im));
        Ok(())
    };
    let r = integral(&mut square, z(0.0, 0.0), z(3.0, -1.0), &Options { waypoints: vec![z(1.0, 2.0)], ..Options::quadgk() }, GO).unwrap();
    near(r.q[0].re, 6.0, 1e-14);
    near(r.q[0].im, -26.0 / 3.0, 1e-14);
    assert_eq!((r.calls, r.intervals), (1, 12));
    assert_eq!(integral(&mut square, z(1.0, 1.0), z(1.0, 1.0), &Options::quadgk(), GO).unwrap().calls, 0);
    assert_eq!(integral(&mut square, z(0.0, 0.0), z(INF, 1.0), &Options::quadgk(), GO), Err(Error::Domain));
    // complex values on the half line [ref]
    let mut f = |x: &[f64], y: &mut [C64]| {
        let d = |x: f64| (1.0 + x * x).powi(3);
        y.iter_mut().zip(x).for_each(|(y, x)| *y = C64::new((2.0 * x).cos() / d(*x), (2.0 * x).sin() / d(*x)));
        Ok(())
    };
    let r = integral(&mut f, 0.0, INF, &Options { rel_tol: 1e-12, ..Options::quadgk() }, GO).unwrap();
    near(r.q[0].re, 0.3454492694148121473, 1e-10);
    near(r.q[0].im, 0.31735024026003297344, 1e-10);
}

#[test]
fn complex_values() {
    // e^(i x) over [0, 5]: sin 5 + i (1 - cos 5) [closed]
    let e = |x: f64| C64::new(x.cos(), x.sin());
    let mut f = |x: &[f64], y: &mut [C64]| {
        y.iter_mut().zip(x).for_each(|(y, x)| *y = e(*x));
        Ok(())
    };
    let r = integral(&mut f, 0.0, 5.0, &Options::quadgk(), GO).unwrap();
    near(r.q[0].re, 5f64.sin(), 1e-14);
    near(r.q[0].im, 1.0 - 5f64.cos(), 1e-14);
    // y e^(i x) over [0, 5] x [0, 3]: 9/2 times the same
    for m in [Method::Tiled, Method::Iterated] {
        let mut f = |p: &[&[f64]], z: &mut [C64]| {
            (0..z.len()).for_each(|i| z[i] = C64::new(p[1][i] * p[0][i].cos(), p[1][i] * p[0][i].sin()));
            Ok(())
        };
        let r = integral2(&mut f, 0.0, 5.0, (Limit::Const(0.0), Limit::Const(3.0)), m, &Options2 { rel_tol: 1e-9, ..Options2::integral2() }, GO).unwrap();
        near(r.q.re, 4.5 * 5f64.sin(), 1e-9);
        near(r.q.im, 4.5 * (1.0 - 5f64.cos()), 1e-9);
    }
}

#[test]
fn singular_ends_that_are_not_0() {
    // points round to the end 1, where the integrand is infinite, but are never the end. Exact: 2 sqrt(b - a); the rounding of
    // x leaves some digits
    let h = 2f64.powi(-36);
    for (a, b) in [(1.0, 1.0 + h), (1.0 - h, 1.0)] {
        let r = line(|x| 1.0 / (x - 1.0).abs().sqrt(), a, b, &tols(1e-3, 0.0)).unwrap();
        near(r.q[0] / (2.0 * h.sqrt()), 1.0, 2e-3);
    }
}

#[test]
fn endings() {
    let q = Options::<f64>::quadgk;
    // too short for the arithmetic: a peak of width 1e-3 at 1e10, where doubles are 1.9e-6 apart
    let w = vec![1e10 - 5e-3, 1e10, 1e10 + 5e-3];
    let r = line(|x| (-((x - 1e10) * 1e3).powi(2)).exp(), -INF, INF, &Options { waypoints: w, ..q() }).unwrap();
    assert_eq!(r.status, Status::Short);
    assert!(r.err > 1e-6 * r.q[0]);
    near(r.q[0], 1.7724538509055160273e-3, 1e-6);
    let few = 1.0 + 3.0 * f64::EPSILON;
    let r = line(|_| 1.0, 1.0, few, &tols(0.0, 1e-6)).unwrap();
    assert_eq!(r.status, Status::Short);
    near(r.q[0], 3.0 * f64::EPSILON, 1e-30);
    assert_eq!(line(|_| 1.0, 1.0, few, &q()).unwrap().status, Status::Converged);
    // infinite later on: the result of the step before is kept
    let f = |x: f64| if (x - 0.123456).abs() < 1e-5 { f64::NAN } else { (x - 0.123).abs().sqrt() };
    let r = line(f, 0.0, 1.0, &tols(0.0, 1e-10)).unwrap();
    assert_eq!(r.status, Status::NonFinite);
    near(r.q[0], (0.123f64.powf(1.5) + 0.877f64.powf(1.5)) * 2.0 / 3.0, 1e-4);
    assert!(r.err > 0.0 && r.err < 1e-3);
    // errors
    assert!(matches!(line(|_| f64::NAN, 0.0, 1.0, &q()), Err(Error::NonFinite { at }) if at[0] > 0.0 && at[0] < 1e-5));
    assert!(matches!(line(|_| INF, 0.0, 1.0, &q()), Err(Error::NonFinite { .. })));
    assert!(matches!(line(|_| 1e300, 0.0, 1e10, &q()), Err(Error::NonFinite { .. })));
    // finite parts, but the absolute value, and with it the tolerance, overflows
    let mut big = |_: &[f64], y: &mut [C64]| {
        y.fill(C64::new(1.5e308, 1.5e308));
        Ok(())
    };
    assert!(matches!(integral(&mut big, 0.0, 1.0, &q(), GO), Err(Error::NonFinite { .. })));
    // the four quarters are finite, their sum isn't
    let r = quad2d(&mut plane(|_, _| 1.7e308), 0.0, 2.0, Limit::Const(0.0), Limit::Const(1.0), &Options2::quad2d(), GO);
    assert!(matches!(r, Err(Error::NonFinite { .. })));
    let bad = |a: f64, b: f64, o: Options<f64>| line(|_| 1.0, a, b, &o).unwrap_err();
    assert_eq!(bad(f64::NAN, 1.0, q()), Error::Domain);
    assert_eq!(bad(0.0, 1.0, tols(-1.0, 0.0)), Error::Domain);
    assert_eq!(bad(0.0, 1.0, tols(0.0, f64::NAN)), Error::Domain);
    for w in [2.0, -0.5, INF, f64::NAN] {
        assert_eq!(bad(0.0, 1.0, Options { waypoints: vec![w], ..q() }), Error::Domain);
    }
    assert_eq!(bad(1.0, 1.0, Options { waypoints: vec![2.0], ..q() }), Error::Domain);
    assert_eq!(bad(0.0, 1.0, Options { dim: 0, ..q() }), Error::Domain);
    assert_eq!(bad(0.0, 1.0, Options { dim: DIM_MAX + 1, ..q() }), Error::TooLarge);
    // more than VALUES_MAX values at the start: refused before anything is computed
    let many = Options { dim: DIM_MAX, ..q() };
    assert_eq!(bad(0.0, 1.0, many), Error::TooLarge);
    assert_eq!(integral(&mut |_: &[f64], _: &mut [f64]| Err(Stop), 0.0, 1.0, &q(), GO), Err(Error::Stopped));
    assert_eq!(integral(&mut |x: &[f64], y: &mut [f64]| each(y, x, f64::sqrt), 0.0, 1.0, &q(), &|| true), Err(Error::Cancelled));
    assert_eq!(format!("{}", Error::Domain), "Domain");
}

/// quad2d with limits that are functions
fn tile(f: impl Fn(f64, f64) -> f64, a: f64, b: f64, c: impl Fn(f64) -> f64, d: impl Fn(f64) -> f64, o: &Options2) -> Nested<f64> {
    let mut lo = |x: &[&[f64]], y: &mut [f64]| each(y, x[0], &c);
    let mut hi = |x: &[&[f64]], y: &mut [f64]| each(y, x[0], &d);
    quad2d(&mut plane(f), a, b, Limit::Fn(&mut lo), Limit::Fn(&mut hi), o, GO).unwrap()
}

#[test]
fn shampine_2d() {
    // [2D] sections 2 and 4: calls and true errors as printed, tolerance 1e-5
    let o = |singular| Options2 { singular, rel_tol: 0.0, ..Options2::quad2d() };
    let circle = |x: f64| (1.0 - x * x).sqrt();
    #[track_caller]
    fn same(r: Nested<f64>, exact: f64, calls: u64, error: f64, digit: f64) {
        assert_eq!((r.calls, r.evals, r.status), (calls, 196 * calls, Status::Converged));
        near((r.q - exact).abs(), error, digit / 2.0);
    }
    let r = tile(|x, y| 2.0 * x * y.cos(), 1.0, 3.0, |_| PI / 6.0, |x| x * x, &o(false));
    same(r, 1f64.cos() - 9f64.cos() - 4.0, 5, 1.6e-10, 1e-11);
    let r = tile(|x, y| x + y, 0.0, 1.0, |_| 0.0, circle, &o(false));
    same(r, 2.0 / 3.0, 27, 1.9e-6, 1e-7);
    near(r.err, 1.2e-6, 5e-8); // [own]
    same(tile(|x, y| x + y, 0.0, 1.0, |_| 0.0, circle, &o(true)), 2.0 / 3.0, 5, 9.7e-14, 3e-15);
    let r = tile(|x, y| x + y, 0.0, PI / 2.0, |_| 0.0, |_| 1.0, &Options2 { sector: true, ..o(false) });
    same(r, 2.0 / 3.0, 2, 1.1e-16, 5e-16);
    let i9 = tile(|x, y| y * y * (y + x).sin().powi(2) * x.cos(), -PI / 2.0, PI / 2.0, |_| -PI, |_| PI, &o(false));
    same(i9, 2.0 * PI.powi(3) / 3.0 - PI / 3.0, 5, 1.3e-9, 1e-10);
    let f = |x: f64, y: f64| 1.0 / (1.0 - x * y);
    same(tile(f, 0.0, 1.0, |_| 0.0, |_| 1.0, &o(false)), PI * PI / 6.0, 16, 6.1e-7, 1e-8);
    same(tile(f, 0.0, 1.0, |_| 0.0, |_| 1.0, &o(true)), PI * PI / 6.0, 10, 1.5e-7, 1e-8);
    // (the paper prints the errors of twice these)
    let f = |x: f64, y: f64| (x - y).abs().sqrt();
    same(tile(f, 0.0, 1.0, |_| 0.0, |x| x, &o(false)), 4.0 / 15.0, 10, 1.5e-6, 5e-8);
    same(tile(f, 0.0, 1.0, |_| 0.0, |x| x, &o(true)), 4.0 / 15.0, 5, 4.65e-15, 5e-16);
    // stopped after 749 calls with an estimate within the tolerance, error 2.0e-6
    let r = tile(f, 0.0, 1.0, |_| 0.0, |_| 1.0, &Options2 { max_evals: 749, ..o(false) });
    assert_eq!((r.calls, r.status), (749, Status::EvalLimit { passes: true }));
    near((r.q - 8.0 / 15.0).abs(), 2.0e-6, 5e-8);
    let r = tile(f, 0.0, 1.0, |_| 0.0, |_| 1.0, &Options2 { max_evals: 20, ..o(false) });
    assert_eq!((r.calls, r.status), (20, Status::EvalLimit { passes: false }));
}

#[test]
fn quad2d_values() {
    // x^2 cos y + y e^-x over [0, 1] x [0, 2]; log(x^2 + y^2) over 0 < y < x < 2: 6 log 2 + pi - 6 [closed]
    let r = tile(|x, y| x * x * y.cos() + y * (-x).exp(), 0.0, 1.0, |_| 0.0, |_| 2.0, &Options2::quad2d());
    near(r.q, 2f64.sin() / 3.0 + 2.0 - 2.0 * (-1f64).exp(), 1e-9);
    let exact = 6.0 * 2f64.ln() + PI - 6.0;
    let f = |x: f64, y: f64| (x * x + y * y).ln();
    near(tile(f, 0.0, 2.0, |_| 0.0, |x| x, &Options2::quad2d()).q, exact, 1e-6);
    // reversed limits, a = b, relative tolerance only
    near(tile(f, 2.0, 0.0, |_| 0.0, |x| x, &Options2::quad2d()).q, -exact, 1e-6);
    near(tile(f, 2.0, 0.0, |x| x, |_| 0.0, &Options2::quad2d()).q, exact, 1e-6);
    let r = tile(f, 1.0, 1.0, |_| 0.0, |_| 1.0, &Options2::quad2d());
    assert_eq!((r.q, r.calls), (0.0, 0));
    let tight = tile(f, 0.0, 2.0, |_| 0.0, |x| x, &Options2 { abs_tol: 0.0, rel_tol: 1e-10, ..Options2::quad2d() });
    near(tight.q, exact, 1e-10);
    assert!(tight.calls > r.calls && tight.err <= 1.3005e-10);
    // the floor of the class single
    let single = tile(f, 0.0, 2.0, |_| 0.0, |x| x, &Options2 { abs_tol: 0.0, rel_tol: 1e-10, single: true, ..Options2::quad2d() });
    assert!(single.calls < tight.calls && single.err > 1e-10);
}

#[test]
fn integral2_and_3() {
    let o = Options2::integral2();
    let f = |x: f64, y: f64| (x * x + y * y).ln();
    let tri = |m, o: &Options2| {
        let mut top = |x: &[&[f64]], y: &mut [f64]| each(y, x[0], |x| x);
        integral2(&mut plane(f), 0.0, 2.0, (Limit::Const(0.0), Limit::Fn(&mut top)), m, o, GO).unwrap()
    };
    // 6 log 2 + pi - 6 [closed]; the counts and the estimate [2nd]
    let exact = 6.0 * 2f64.ln() + PI - 6.0;
    let (t, i) = (tri(Method::Tiled, &o), tri(Method::Iterated, &o));
    assert_eq!((t.calls, t.evals, t.inner_failures, t.status), (5, 980, 0, Status::Converged));
    near(t.q, exact, 3e-8);
    assert_eq!(tri(Method::Auto, &o), t);
    near(i.q, exact, 1e-11);
    assert_eq!((i.calls, i.evals, i.inner_failures, i.status), (150, 22500, 0, Status::Converged));
    near(i.err, 2.99313617e-9, 1e-14); // outer estimate plus integrated inner ones
    assert!(tri(Method::Iterated, &Options2 { abs_tol: 0.0, rel_tol: 1e-12, ..o.clone() }).err < 1.3005e-12);
    // 2 x + 6 x y^2 over [1, 3] x [-2, 1], iterated: 24 + 72 [closed]
    let go = |a, b, c, d, f: fn(f64, f64) -> f64, m, o: &Options2| integral2(&mut plane(f), a, b, (Limit::Const(c), Limit::Const(d)), m, o, GO);
    let r = go(1.0, 3.0, -2.0, 1.0, |x, y| 2.0 * x + 6.0 * x * y * y, Method::Iterated, &Options2 { abs_tol: 0.0, rel_tol: 1e-10, ..o.clone() }).unwrap();
    near(r.q, 96.0, 1e-13);
    assert_eq!((r.calls, r.evals), (150, 22500));
    // the plane, by auto: pi [closed]
    let r = go(-INF, INF, -INF, INF, |x, y| (1.0 + x * x + y * y).powi(-2), Method::Auto, &o).unwrap();
    near(r.q, PI, 1e-13);
    assert!(r.status == Status::Converged && r.err <= PI * 1e-6);
    // absolute tolerance only: it is shared out over the inner integrals by their weight in the outer one.
    // |y - x/4| over [0, 4] x [0, 1]: 4/3 [closed]
    let r = go(0.0, 4.0, 0.0, 1.0, |x, y| (y - x / 4.0).abs(), Method::Iterated, &Options2 { abs_tol: 1e-5, rel_tol: 0.0, ..o.clone() }).unwrap();
    near(r.q, 4.0 / 3.0, 1e-5);
    assert_eq!((r.status, r.inner_failures), (Status::Converged, 0));
    assert!(r.err <= 1e-5 && r.err > 1e-8, "{}", r.err);
    assert_eq!((r.calls, r.evals), (428, 30840)); // [own]
    // inner integrals that fail are counted, and their errors reported
    let wild = go(0.0, 1.0, 0.0, 1.0, |_, y| y.powf(-0.97), Method::Iterated, &Options2 { rel_tol: 1e-3, ..o.clone() }).unwrap();
    assert_eq!((wild.inner_failures, wild.status), (150, Status::Inner));
    assert!(wild.err > 0.1);
    // errors
    assert_eq!(go(0.0, INF, 0.0, 1.0, |_, _| 1.0, Method::Tiled, &o), Err(Error::Domain));
    assert_eq!(go(0.0, 1.0, 0.0, f64::NAN, |_, _| 1.0, Method::Iterated, &o), Err(Error::Domain));
    assert_eq!(go(0.0, 1.0, 0.0, 1.0, |_, _| 1.0, Method::Auto, &Options2 { sector: true, ..o.clone() }), Err(Error::Domain));
    assert_eq!(go(0.0, 1.0, 0.0, 1.0, |_, _| 1.0, Method::Auto, &Options2 { abs_tol: -1.0, ..o.clone() }), Err(Error::Domain));
    assert_eq!(go(0.0, 1.0, 0.0, 1.0, |_, _| 1.0, Method::Auto, &Options2 { max_evals: 0, ..o.clone() }), Err(Error::Domain));
    for m in [Method::Tiled, Method::Iterated] {
        let e = go(3.0, 4.0, 0.0, 1.0, |_, _| f64::NAN, m, &o).unwrap_err();
        assert!(matches!(e, Error::NonFinite { at } if at[0] > 3.0 && at[0] < 3.001 && at[1] > 0.0 && at[1] < 0.001), "{e:?}");
        let mut stop = |_: &[&[f64]], _: &mut [f64]| Err(Stop);
        assert_eq!(integral2(&mut stop, 0.0, 1.0, (Limit::Const(0.0), Limit::Const(1.0)), m, &o, GO), Err(Error::Stopped));
        assert_eq!(integral2(&mut plane(f), 0.0, 1.0, (Limit::Const(0.0), Limit::Const(1.0)), m, &o, &|| true), Err(Error::Cancelled));
        let l: Lim = &mut |_, _| Err(Stop);
        assert_eq!(integral2(&mut plane(f), 0.0, 1.0, (Limit::Const(0.0), Limit::Fn(l)), m, &o, GO), Err(Error::Stopped));
    }
    // (x + y)^2 e^z over the unit ball: pi (4 e - 28/e) [closed], by mpmath; asked to 1e-6 of it
    let s = |x: f64| x.max(0.0).sqrt();
    let mut y0 = |x: &[&[f64]], y: &mut [f64]| each(y, x[0], |x| -s(1.0 - x * x));
    let mut y1 = |x: &[&[f64]], y: &mut [f64]| each(y, x[0], |x| s(1.0 - x * x));
    let mut z0 = plane(|x, y| -s(1.0 - x * x - y * y));
    let mut z1 = plane(|x, y| s(1.0 - x * x - y * y));
    let (y, z) = ((Limit::Fn(&mut y0), Limit::Fn(&mut y1)), (Limit::Fn(&mut z0), Limit::Fn(&mut z1)));
    let r = integral3(&mut space(|x, y, z| (x + y) * (x + y) * z.exp()), -1.0, 1.0, y, z, Method::Tiled, &o, GO).unwrap();
    near(r.q, 1.7985710965484601604, 1e-9);
    assert_eq!((r.evals, r.inner_failures, r.status), (196 * r.calls, 0, Status::Converged));
    // iterated, coarse: x over a half line, different limits everywhere: integral of e^-x y^2 z = 7/3 * 3/2 = 3.5 [closed]
    let f = |x: f64, y: f64, z: f64| (-x).exp() * y * y * z;
    let l = |a, b| (Limit::Const(a), Limit::Const(b));
    let r = integral3(&mut space(f), 0.0, INF, l(1.0, 2.0), l(1.0, 2.0), Method::Auto, &Options2 { rel_tol: 1e-3, ..o }, GO).unwrap();
    near(r.q, 3.5, 1e-3);
    assert!(r.status == Status::Converged && r.err <= 3.5e-3 && r.evals == 150 * r.calls);
}

#[test]
fn peaks_in_the_middle() {
    // de Boor's p/(p^2 + x^2) on [-b, b], Shampine's paper section 4.1: 2 atan(b/p) [closed]. Points near the middle need full
    // relative accuracy
    for (p, b, t) in [(5e-9, 1.0, 1e-8), (3.981071705534969e-9, 1.0, 3.1622776601683795e-9), (1e-9, 1.0, 1e-8), (1e-7, 1.0, 1e-10), (1e-8, 5.0, 1e-10)] {
        let exact = 2.0 * f64::atan(b / p);
        let r = line(|x| p / (p * p + x * x), -b, b, &tols(t, 0.0)).unwrap();
        near(r.q[0], exact, 1e-13);
        assert!(r.status == Status::Converged && r.err <= t && r.intervals < 400, "{r:?}");
        // the same between waypoints: 2 atan(3 b/p)
        let r = line(|x| p / (p * p + x * x), -3.0 * b, 3.0 * b, &Options { waypoints: vec![-b, b], ..tols(t, 0.0) }).unwrap();
        near(r.q[0], 2.0 * f64::atan(3.0 * b / p), 1e-13);
        // five segments: one subinterval for each half, which reaches the middle only after a halving
        let w = vec![-2.0 * b, -b, b, 2.0 * b];
        let r = line(|x| p / (p * p + x * x), -3.0 * b, 3.0 * b, &Options { waypoints: w, ..tols(t, 0.0) }).unwrap();
        near(r.q[0], 2.0 * f64::atan(3.0 * b / p), 1e-13);
        assert_eq!(r.status, Status::Converged);
        // along the imaginary axis: p/(p^2 - z^2), 2 i atan(b/p)
        let mut f = |z: &[C64], y: &mut [C64]| {
            y.iter_mut().zip(z).for_each(|(y, z)| *y = C64::new(p / (p * p + z.im * z.im), 0.0));
            Ok(())
        };
        let r = integral(&mut f, C64::new(0.0, -b), C64::new(0.0, b), &Options { abs_tol: t, rel_tol: 0.0, ..Options::quadgk() }, GO).unwrap();
        near(r.q[0].im, exact, 1e-13);
        assert_eq!((r.q[0].re, r.status), (0.0, Status::Converged));
    }
    // p (p^2 + x^2 + y^2)^(-3/2) on [-1, 1]^2: 4 atan(1/(p sqrt(p^2 + 2))) [closed]
    let p = 1e-8f64;
    let f = |x: f64, y: f64| p * (p * p + x * x + y * y).powf(-1.5);
    let exact = 4.0 * (1.0 / (p * (p * p + 2.0).sqrt())).atan();
    for singular in [false, true] {
        let o = Options2 { abs_tol: 1e-8, rel_tol: 0.0, singular, ..Options2::integral2() };
        let r = tile(f, -1.0, 1.0, |_| -1.0, |_| 1.0, &o);
        assert_eq!(r.status, Status::Converged);
        near(r.q, exact, 1e-9);
        assert!(r.err <= 1e-8 && r.calls < 1000, "{r:?}");
    }
}

#[test]
fn products_that_leave_the_doubles() {
    // constants times areas [closed], tiled: no intermediate product may be lost
    let o = |singular| Options2 { abs_tol: 0.0, singular, ..Options2::integral2() };
    for (f, dx, dy, exact) in [
        (1e-200, 1e-200, 1e200, 1e-200),
        (1e-200, 1e200, 1e-200, 1e-200),
        (1e-300, 1e-100, 1e300, 1e-100),
        (1e-300, 1e300, 1e-100, 1e-100),
        (1e-160, 1e160, 1e-160, 1e-160),
        (1e300, 1e-200, 1e-200, 1e-100),
        (1e-300, 1e200, 1e200, 1e100),
        (1e300, 1e200, 1e-300, 1e200),
    ] {
        for singular in [false, true] {
            let r = tile(|_, _| f, 0.0, dx, |_| 0.0, |_| dy, &o(singular));
            near(r.q / exact, 1.0, 1e-6);
            assert_eq!(r.status, Status::Converged);
        }
        let mut g = |_: &[&[f64]], z: &mut [C64]| {
            z.fill(C64::new(0.0, -f));
            Ok(())
        };
        let r = quad2d(&mut g, 0.0, dx, Limit::Const(0.0), Limit::Const(dy), &o(false), GO).unwrap();
        near(r.q.im / exact, -1.0, 1e-13);
    }
    // sector: 1e300 over a disc of radius 1e-200: pi 1e-100
    let r = tile(|_, _| 1e300, 0.0, 2.0 * PI, |_| 0.0, |_| 1e-200, &Options2 { sector: true, ..o(false) });
    near(r.q / 1e-100, PI, 1e-13);
}

#[test]
fn infinite_values_and_tolerances_inside() {
    // ln x, but NaN below 1e-9: the step before it is kept, whether NaN is met on a line, in a tile or in an inner integral
    let f = |x: f64| if x < 1e-9 { f64::NAN } else { x.ln() };
    let r = line(f, 0.0, 1.0, &tols(1e-11, 0.0)).unwrap();
    assert_eq!(r.status, Status::NonFinite);
    near(r.q[0], -1.0, 1e-8);
    for m in [Method::Tiled, Method::Iterated] {
        let o = Options2 { abs_tol: 1e-11, rel_tol: 0.0, singular: true, ..Options2::integral2() };
        let r = integral2(&mut plane(|x, _| f(x)), 0.0, 1.0, (Limit::Const(0.0), Limit::Const(1.0)), m, &o, GO).unwrap();
        assert_eq!(r.status, Status::NonFinite);
        near(r.q, -1.0, 1e-7);
        assert!(r.err > 1e-11 && r.err < 1e-5 && r.calls > 1, "{r:?}");
    }
    // everything within an infinite tolerance: one step for every integral, not the tolerance 0 that inf - inf would give
    let g = plane(|x: f64, y: f64| (x - 0.3).abs() + (y - 0.3).abs());
    let r = integral2(&mut { g }, 0.0, 1.0, (Limit::Const(0.0), Limit::Const(1.0)), Method::Iterated, &Options2 { abs_tol: INF, rel_tol: 0.0, ..Options2::integral2() }, GO).unwrap();
    assert_eq!((r.calls, r.evals, r.inner_failures, r.status), (150, 22500, 0, Status::Converged));
    near(r.q, 0.58, 1e-2);
}

#[test]
fn cancel_while_the_waypoints_are_prepared() {
    // 8193 segments: a question after 4096 and 8192 of them, and one before the only call of f
    let asked = std::cell::Cell::new(0);
    let count = || {
        asked.set(asked.get() + 1);
        false
    };
    let ways = |n: usize| (1..=n).map(move |i| i as f64 / (n + 1) as f64);
    let r = integral(&mut |x: &[f64], y: &mut [f64]| each(y, x, |x| x), 0.0, 1.0, &Options { waypoints: ways(8192).collect(), ..Options::quadgk() }, &count).unwrap();
    near(r.q[0], 0.5, 1e-15);
    assert_eq!((r.calls, r.intervals, asked.replace(0)), (1, 2 * 8193, 3));
    let mut one = |_: &[C64], y: &mut [C64]| {
        y.fill(C64::new(1.0, 0.0));
        Ok(())
    };
    let o = Options { waypoints: ways(8192).map(|x| C64::new(x, 0.0)).collect(), ..Options::quadgk() };
    let r = integral(&mut one, C64::new(0.0, 0.0), C64::new(1.0, 0.0), &o, &count).unwrap();
    near(r.q[0].re, 1.0, 1e-15);
    assert_eq!((r.calls, asked.get()), (1, 3));
}

#[test]
fn starts_and_kinks() {
    // [100, inf) starts with 12 subintervals: cuts at the distances 1, 8, 64 beside the end, two of them new [own]
    let r = line(|x| (100.0 - x).exp(), 100.0, INF, &Options::quadgk()).unwrap();
    near(r.q[0], 1.0, 1e-6);
    assert_eq!(line(|_| 0.0, 100.0, INF, &Options::quadgk()).unwrap().intervals, 12);
    assert_eq!(line(|_| 0.0, 0.0, INF, &Options::quadgk()).unwrap().intervals, 10);
    // a kink or a jump is exact with a waypoint there [closed]
    for p in [0.2718281828, 0.5123, 0.7654321] {
        let w = || Options { waypoints: vec![p], ..Options::quadgk() };
        near(line(|x| (x - p).abs().sqrt(), 0.0, 1.0, &w()).unwrap().q[0], (p.powf(1.5) + (1.0 - p).powf(1.5)) / 1.5, 1e-15);
        near(line(|x| f64::from(x > p), 0.0, 1.0, &w()).unwrap().q[0], 1.0 - p, 1e-15);
    }
}

#[test]
fn limits_of_the_methods() {
    // both ends so large that their sum overflows: x on [1e308, 1.7e308], times 1e-608: (1.7^2 - 1)/2 1e8 [closed]
    let r = line(|x| x / 1e308 / 1e300, 1e308, 1.7e308, &tols(0.0, 1e-9)).unwrap();
    near(r.q[0] / 0.945e8, 1.0, 1e-14);
    // cuts at the distances 0.01 and 0.08 beside the waypoint 0.01: kinks there cost nothing. (0.98^2 + 0.02^2 + 0.91^2 + 0.09^2)/2 [closed]
    let r = line(|x| (x - 0.02).abs() + (x - 0.09).abs(), 0.0, 1.0, &Options { waypoints: vec![0.01], ..tols(1e-13, 0.0) }).unwrap();
    near(r.q[0], 0.8985, 1e-15);
    assert_eq!(r.calls, 1);
    // [2nd] 1248 subintervals again, now as the outer integral of a double one: the limit there is the documented 650
    let r = integral2(&mut plane(|x, _| (31000.0 * x).cos()), 0.0, 2.0, (Limit::Const(0.0), Limit::Const(1.0)), Method::Iterated, &Options2::integral2(), GO).unwrap();
    assert_eq!((r.status, r.inner_failures), (Status::IntervalLimit { needed: 1248 }, 0));
    near(r.q, 0.0072225188246, 1e-10);
    // triple, tiled: |x - 0.3| y z over [0, 1] x [0, 2] x [0, 1]: 0.29 [closed]; half of the tolerance for the outer integral
    let l = |a, b| (Limit::Const(a), Limit::Const(b));
    let o = Options2 { abs_tol: 6e-6, rel_tol: 0.0, singular: false, ..Options2::integral2() };
    let r = integral3(&mut space(|x, y, z| (x - 0.3).abs() * y * z), 0.0, 1.0, l(0.0, 2.0), l(0.0, 1.0), Method::Tiled, &o, GO).unwrap();
    near(r.q, 0.29, 6e-6);
    near(r.err, 2.8431e-6, 1e-10); // [own]
    assert_eq!((r.calls, r.evals, r.inner_failures, r.status), (210, 196 * 210, 0, Status::Converged)); // [own]
}

/// one component along a complex path
fn path(f: impl Fn(C64) -> C64, a: C64, b: C64, o: &Options<C64>) -> Result<Integral<C64>, Error> {
    let mut g = |z: &[C64], y: &mut [C64]| {
        y.iter_mut().zip(z).for_each(|(y, z)| *y = f(*z));
        Ok(())
    };
    integral(&mut g, a, b, o, GO)
}

#[test]
fn hopeless() {
    // x y over y from -inf to 0 diverges for every x: given up after the first step's 150 inner integrals
    let calls = std::cell::Cell::new(0);
    let mut f = |x: &[&[f64]], v: &mut [f64]| {
        calls.set(calls.get() + 1);
        for (i, v) in v.iter_mut().enumerate() {
            *v = x[0][i] * x[1][i];
        }
        Ok(())
    };
    let lims = || (Limit::Const(f64::NEG_INFINITY), Limit::Const(0.0));
    let r = integral2(&mut f, 0.0, 1.0, lims(), Method::Iterated, &Options2::integral2(), &|| false);
    assert_eq!(r, Err(Error::Hopeless));
    assert!(calls.get() < 40_000);
    // on a half of the region only: the integral ends with a status
    let mut f = |x: &[&[f64]], v: &mut [f64]| {
        for (i, v) in v.iter_mut().enumerate() {
            *v = if x[0][i] < 0.5 { x[1][i].exp() } else { 1.0 / (1.0 + x[1][i] * x[1][i]) };
        }
        Ok(())
    };
    let r = integral2(&mut f, 0.0, 1.0, lims(), Method::Iterated, &Options2::integral2(), &|| false).unwrap();
    near(r.q, 0.5 + PI / 4.0, 1e-5);
}

#[test]
fn sizes() {
    // the bounds of SPEC.md: no list is longer than the address space, and four legs a segment are numbered in 32 bits
    assert!(DIM_MAX.checked_mul(15 * 16).unwrap() <= isize::MAX as usize && VALUES_MAX.checked_mul(48).unwrap() <= isize::MAX as usize);
    assert!(u32::try_from(4 * (WAYPOINTS_MAX as u64 + 2) - 1).is_ok());
    // more components, waypoints and calls than were once allowed
    let mut ones = |_: &[f64], y: &mut [f64]| {
        y.fill(1.0);
        Ok(())
    };
    let r = integral(&mut ones, 0.0, 1.0, &Options { dim: (1 << 20) + 1, waypoints: vec![0.5; 3], ..Options::quadgk() }, &|| false).unwrap();
    near(r.q[1 << 20], 1.0, 1e-15);
    let ways = (1..1 << 21).map(|i| i as f64 / (1u64 << 21) as f64).collect();
    let r = integral(&mut ones, 0.0, 1.0, &Options { waypoints: ways, ..Options::quadgk() }, &|| false).unwrap();
    assert_eq!((r.status, r.intervals), (Status::Converged, 1 << 22));
    near(r.q[0], 1.0, 1e-14);
    let r = tile(|x, y| x + y, 0.0, 1.0, |_| 0.0, |_| 1.0, &Options2 { max_evals: usize::MAX, ..Options2::quad2d() });
    assert_eq!(r.status, Status::Converged);
    // 10 subintervals with 15 points and 2^12 components are more than 2^18 values: calls with 4, 4 and 2 of them, and
    // `cancel` is asked before each
    let asked = std::cell::Cell::new(0);
    let dim = 1 << 12;
    let mut lens = Vec::new();
    let mut f = |x: &[f64], y: &mut [f64]| {
        lens.push(x.len());
        y.fill(1.0);
        Ok(())
    };
    let count = || {
        asked.set(asked.get() + 1);
        false
    };
    let r = integral(&mut f, 0.0, 1.0, &Options { dim, ..Options::quadgk() }, &count).unwrap();
    assert_eq!((r.calls, r.intervals, r.evals, asked.get(), r.q.len()), (3, 10, 150, 3, dim));
    assert_eq!(lens, [60, 60, 30]);
    near(r.q[dim - 1], 1.0, 1e-15);
}

#[test]
fn cuts_beside_waypoints() {
    // SPEC.md "Start", counted by hand: subintervals of the first and only step
    let n = |a: f64, b: f64, w: &[f64]| line(|_| 0.0, a, b, &Options { waypoints: w.to_vec(), ..Options::quadgk() }).unwrap().intervals;
    // two segments with 6 each. 0.905 is less than 10 times 0.095: no cut
    assert_eq!(n(0.0, 1.0, &[0.095]), 12);
    // at the distances 0.05 and 0.4 from 0.05, below the middle 0.475
    assert_eq!(n(0.0, 1.0, &[0.05]), 14);
    // half line from 0.3: a cut at the distance 0.3; the next, 2.4, is the bound itself and is not made
    assert_eq!(n(0.0, INF, &[0.3]), 13);
}

#[test]
fn all_opened_again() {
    // w/(w^2 + (x - 0.8)^2): the first steps see too large a Q and close subintervals with too large a tolerance; all 29 are
    // then opened again [own]. Exact: atan(0.2/w) + atan(0.8/w) [closed]
    let w = 1e-4;
    let f = |x: f64| w / (w * w + (x - 0.8) * (x - 0.8));
    let run = |max_intervals| line(f, 0.0, 1.0, &Options { max_intervals, ..tols(0.0, 1e-6) }).unwrap();
    let r = run(28);
    assert_eq!((r.status, r.calls, r.intervals), (Status::IntervalLimit { needed: 29 }, 12, 48));
    let r = run(29);
    assert_eq!(r.status, Status::Converged);
    near(r.q[0], 3.1409676536321109404, 3.2e-6);
    assert!(r.calls > 13 && r.err <= 3.15e-6);
    // the same for tiles: a peak on a node of the second call, and sqrt|x - y|: the square of a sum of two atan, and 8/15
    // [closed]. It starts again twice, with the tolerance fixed [own]
    let (w, c) = (1e-3, (1.0 + X7[1]) / 8.0);
    let l = |x: f64| w / (w * w + (x - c) * (x - c));
    let r = tile(|x, y| l(x) * l(y) + (x - y).abs().sqrt(), 0.0, 1.0, |_| 0.0, |_| 1.0, &Options2 { abs_tol: 0.0, rel_tol: 1e-2, singular: false, ..Options2::quad2d() });
    assert_eq!((r.calls, r.status), (1139, Status::Converged));
    near(r.q, (((1.0 - c) / w).atan() + (c / w).atan()).powi(2) + 8.0 / 15.0, 5e-3);
    near(r.err, 6.950977892e-4, 1e-10); // [own]
}

#[test]
fn too_short() {
    // segments of 80 and 120 eps (of size 1 + 80 eps): only the first is shorter than 100 eps relatively
    let e = f64::EPSILON;
    let go = |n: f64| line(|_| 1.0, 1.0, 1.0 + n * e, &tols(0.0, 1e-6)).unwrap();
    assert_eq!((go(80.0).status, go(120.0).status), (Status::Short, Status::Converged));
    near(go(80.0).q[0] / (80.0 * e), 1.0, 1e-14);
    // a jump inside 400 eps: every starting subinterval is under 100 eps, so none is halved
    let r = line(|x| f64::from(x > 1.0 + 230.0 * e), 1.0, 1.0 + 400.0 * e, &tols(0.0, 1e-6)).unwrap();
    assert_eq!((r.status, r.calls), (Status::Short, 1));
    near(r.q[0] / e, 170.0, 15.0);
    // tiles: squares of side 2^-44 are cut, those of side 2^-45 are not. The integral diverges at (0, 0)
    let least = std::cell::Cell::new(INF);
    let f = |x: f64, y: f64| {
        least.set(least.get().min(x));
        (x * x + y * y).powf(-1.5)
    };
    let r = tile(f, 0.0, 1.0, |_| 0.0, |_| 1.0, &Options2 { singular: false, max_evals: 100, ..Options2::quad2d() });
    near(least.get() * 2f64.powi(45), (1.0 + X7[0]) / 2.0, 1e-12);
    assert!(r.status != Status::Converged);
}

#[test]
fn sums_keep_what_cancels() {
    // 2^60, 1, -2^60 on three segments: 1 [closed]; the plain sum of doubles loses it. The imaginary part has the constant 3
    let big = 2f64.powi(60);
    let f = |x: f64| if x < 1.0 { big } else if x < 2.0 { 1.0 } else { -big };
    let o = Options { waypoints: vec![1.0, 2.0], ..tols(INF, 0.0) };
    let r = line(f, 0.0, 3.0, &o).unwrap();
    near(r.q[0], 1.0, 1e-13);
    let mut g = |x: &[f64], y: &mut [C64]| {
        y.iter_mut().zip(x).for_each(|(y, x)| *y = C64::new(f(*x), 3.0));
        Ok(())
    };
    let r = integral(&mut g, 0.0, 3.0, &o, GO).unwrap();
    near(r.q[0].re, 1.0, 1e-13);
    near(r.q[0].im, 9.0, 1e-13);
}

#[test]
fn points_stay_inside() {
    // beside the end i of a vertical path, where 1/sqrt|z - i| is infinite: 2 i sqrt h [closed]; the same along the real axis
    let h = 2f64.powi(-36);
    let o = Options { abs_tol: 1e-3, rel_tol: 0.0, ..Options::quadgk() };
    let r = path(|z| C64::new(1.0 / (z.im - 1.0).abs().sqrt(), 0.0), C64::new(0.0, 1.0), C64::new(0.0, 1.0 + h), &o).unwrap();
    near(r.q[0].im / (2.0 * h.sqrt()), 1.0, 2e-3);
    let r = path(|z| C64::new(1.0 / (z.re - 1.0).abs().sqrt(), 0.0), C64::new(1.0, 0.0), C64::new(1.0 + h, 0.0), &o).unwrap();
    near(r.q[0].re / (2.0 * h.sqrt()), 1.0, 2e-3);
    // and for tiles
    let r = tile(|x, _| 1.0 / (x - 1.0).sqrt(), 1.0, 1.0 + h, |_| 0.0, |_| 1.0, &Options2 { rel_tol: 1e-3, abs_tol: 0.0, ..Options2::quad2d() });
    near(r.q / (2.0 * h.sqrt()), 1.0, 2e-3);
    assert_eq!(r.status, Status::Converged);
    // so short that points round to the ends 1 and b unless they are moved, in x and in y: area h^2 [closed]
    let (h, b) = (2f64.powi(-46), 1.0 + 2f64.powi(-46));
    let inside = |x: f64| x > 1.0 && x < b;
    let r = tile(|x, y| if inside(x) && inside(y) { 1.0 } else { f64::NAN }, 1.0, b, |_| 1.0, |_| b, &Options2::quad2d());
    near(r.q / (h * h), 1.0, 1e-5);
    // from 4 units in the last place on no point is an end; for 2 and 3 one may be (SPEC.md)
    for k in 4..12 {
        let b = 1.0 + k as f64 * f64::EPSILON;
        assert!(line(|x| if x > 1.0 && x < b { 1.0 } else { f64::NAN }, 1.0, b, &Options::quadgk()).is_ok());
    }
    // on a half line with a waypoint near the largest double the points end there and not at infinity
    let most = std::cell::Cell::new(0.0f64);
    let f = |x: f64| {
        most.set(most.get().max(x));
        (-x).exp()
    };
    let r = line(f, 0.0, INF, &Options { waypoints: vec![1.7e308], ..Options::quadgk() }).unwrap();
    assert_eq!(most.get(), f64::MAX);
    near(r.q[0], 1.0, 1e-6);
}

#[test]
fn complex_is_measured_whole() {
    let turned = |f: fn(f64) -> f64, o: &Options<f64>| {
        let mut g = |x: &[f64], y: &mut [C64]| {
            y.iter_mut().zip(x).for_each(|(y, x)| *y = C64::new(0.0, f(*x)));
            Ok(())
        };
        integral(&mut g, 0.0, 1.0, o, GO)
    };
    // i x^(-1/4): the numbers of x^(-1/4), as in singular_end
    let f = |x: f64| x.powf(-0.25);
    let (a, b) = (line(f, 0.0, 1.0, &Options::integral()).unwrap(), turned(f, &Options::integral()).unwrap());
    near(b.q[0].im, 1.333333363651492, 1e-15);
    assert_eq!((b.q[0], b.err, b.calls, b.evals), (C64::new(0.0, a.q[0]), a.err, a.calls, a.evals));
    // one part NaN is enough, and `at` is the first such point
    let r = turned(|x| if x > 0.5 { f64::NAN } else { 1.0 }, &Options::integral());
    assert!(matches!(r, Err(Error::NonFinite { at }) if at[0] > 0.5 && at[0] < 1.0 && at[1] == 0.0), "{r:?}");
    let r = path(|_| C64::new(1.0, f64::NAN), C64::new(0.0, 0.0), C64::new(1.0, 2.0), &Options::quadgk());
    assert!(matches!(r, Err(Error::NonFinite { at }) if at[0] > 0.0 && at[0] < 1e-3 && (at[1] / at[0] - 2.0).abs() < 1e-12), "{r:?}");
    // iterated: the inner errors of complex values count as those of real ones
    let l = || (Limit::Const(0.0), Limit::Const(1.0));
    let f = |x: f64, y: f64| (x * y).sqrt();
    let o = Options2::integral2();
    let a = integral2(&mut plane(f), 0.0, 1.0, l(), Method::Iterated, &o, GO).unwrap();
    let mut g = |p: &[&[f64]], z: &mut [C64]| {
        (0..z.len()).for_each(|i| z[i] = C64::new(f(p[0][i], p[1][i]), 0.0));
        Ok(())
    };
    let b = integral2(&mut g, 0.0, 1.0, l(), Method::Iterated, &o, GO).unwrap();
    near(a.q, 4.0 / 9.0, 1e-7); // [closed]
    assert!(a.err > 0.0);
    assert_eq!((b.q, b.err, b.status, b.calls, b.evals), (C64::new(a.q, 0.0), a.err, a.status, a.calls, a.evals));
}

#[test]
fn iterated_in_single() {
    // the floor of class single is that of each level: a tiny RelTol does what 2 levels times 100 * 2^-23 do in double
    let go = |rel_tol, single| {
        let o = Options2 { abs_tol: 0.0, rel_tol, single, ..Options2::integral2() };
        integral2(&mut plane(|x, y| 1.0 / (0.01 + (x - y) * (x - y))), 0.0, 1.0, (Limit::Const(0.0), Limit::Const(1.0)), Method::Iterated, &o, GO).unwrap()
    };
    let floor = 100.0 * 2f64.powi(-23);
    let (a, b) = (go(1e-30, true), go(2.0 * floor, false));
    assert_eq!((a.q, a.err, a.calls, a.evals), (b.q, b.err, b.calls, b.evals));
    // 20 atan 10 - ln 101 [closed]
    near(a.q, 20.0 * 10f64.atan() - 101f64.ln(), 2.0 * floor * 25.0);
    // and the total is held to 100 * 2^-23, not to 1e-30
    assert!(a.status == Status::Converged && a.err > 1e-12 && a.err <= floor * a.q, "{a:?}");
}

#[test]
fn loud_at_absurd_sizes() {
    // all refused as SPEC.md says, though some of the integrals are ordinary numbers
    let q = Options::<f64>::quadgk;
    assert!(matches!(line(|x| 1e205 / x / x, 1e205, INF, &q()), Err(Error::NonFinite { .. })));
    near(line(|x| 1e200 / x / x, 1e200, INF, &q()).unwrap().q[0], 1.0, 1e-12);
    assert!(matches!(line(|_| 1e308, 0.0, 1.0, &q()), Err(Error::NonFinite { .. })));
    let far = C64::new(1.5e308, 1.5e308);
    let one = |_: C64| C64::new(1e-308, 0.0);
    assert!(matches!(path(one, C64::new(-1.5e308, -1.5e308), far, &Options::quadgk()), Err(Error::NonFinite { .. })));
    // along the real axis the length is a double: 3 [closed]
    near(path(one, C64::new(-1.5e308, 0.0), C64::new(1.5e308, 0.0), &Options::quadgk()).unwrap().q[0].re, 3.0, 1e-14);
    // tiles: the same; ranges that are not doubles are `Domain`
    let tiles = |v: f64, a: f64, b: f64, c: f64, d: f64| quad2d(&mut plane(|_, _| v), a, b, Limit::Const(c), Limit::Const(d), &Options2::quad2d(), GO);
    assert!(matches!(tiles(5e307, 0.0, 1.0, 0.0, 1.0), Err(Error::NonFinite { .. })));
    for (a, b, c, d) in [(-f64::MAX, f64::MAX, 0.0, 1.0), (0.0, 1.0, -f64::MAX, f64::MAX), (0.0, INF, 0.0, 1.0), (0.0, 1.0, 0.0, INF)] {
        assert_eq!(tiles(0.0, a, b, c, d), Err(Error::Domain));
    }
}

#[test]
fn nothing_to_integrate() {
    // a path of length 0, and a = b = inf: 0, without a call
    let z = C64::new(1.0, 2.0);
    let r = path(|_| C64::new(1.0, 0.0), z, z, &Options { waypoints: vec![z, z], ..Options::quadgk() }).unwrap();
    assert_eq!((r.q[0], r.err, r.calls, r.status), (C64::default(), 0.0, 0, Status::Converged));
    for a in [INF, -INF] {
        let r = line(|_| 1.0, a, a, &Options::quadgk()).unwrap();
        assert_eq!((r.q[0], r.err, r.calls, r.status), (0.0, 0.0, 0, Status::Converged));
    }
}

#[test]
fn wide_bells() {
    // e^(-(x/s)^2) over an infinite interval is wrong by up to 3,000 tolerances for these s without waypoints (SPEC.md); right
    // with one at s, on the line at -s and s. Exact: s sqrt(pi), half of it on the half line [closed]
    let root = PI.sqrt();
    for (s, a, share) in [(12488.517286636366, 0.0, 0.5), (12871.837017647482, -INF, 1.0), (4.644651983175514, -INF, 1.0)] {
        let w = if a == 0.0 { vec![s] } else { vec![-s, s] };
        let r = line(|x| (-(x / s) * (x / s)).exp(), a, INF, &Options { waypoints: w, ..Options::quadgk() }).unwrap();
        near(r.q[0] / (share * s * root), 1.0, 1e-9);
        assert_eq!(r.status, Status::Converged);
    }
}
