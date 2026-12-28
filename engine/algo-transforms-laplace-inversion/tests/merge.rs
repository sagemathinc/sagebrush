//! What 40 changes of src/ (the last ones of check/mutate.py) showed to be untested, and the last remarks of the reviews.
//! Numbers: tests/values/mod.rs (check/gen_values.py, mpmath, 50 digits), or counted by hand where that is said.
#[allow(dead_code)]
mod values;
use quad_laplace_inversion::*;
use values::*;

fn near(a: f64, b: f64, tol: f64, what: &str) {
    assert!((a - b).abs() <= tol * b.abs(), "{what}: {a:e} instead of {b:e}");
}
fn nearc(a: C64, b: (f64, f64), tol: f64, what: &str) {
    assert!((a - c64(b.0, b.1)).abs() <= tol * b.0.hypot(b.1), "{what}: {a:?} instead of {b:?}");
}
/// `a` is at least the rounding term `b` alone, and not far above it.
fn above(a: f64, b: f64, what: &str) {
    assert!(a >= 0.999 * b && a <= 2.0 * b, "{what}: {a:e}, the term alone is {b:e}");
}
fn f(s: C64) -> C64 {
    (s + C64::ONE).recip()
}
fn erfc(s: C64) -> C64 {
    (-s.sqrt()).exp() / s
}
const FAR: [C64; 1] = [c64(-1.0, 0.0)];
fn opts() -> Options<'static> {
    Options { abscissa: Some(0.25), singularities: &FAR, abs_tol: 1e-3, rel_tol: 0.0, ..Options::default() }
}
fn bare() -> Options<'static> {
    Options { abs_tol: 0.0, rel_tol: 0.0, ..Options::default() }
}

#[test]
fn vertices_of_the_contours() {
    use ContourKind::*;
    let c = |k, n, t0, t1, d| Contour::new(k, n, t0, t1, 0.25, d).unwrap();
    let all = [c(Cotangent, 8, 2.0, 2.0, 0.0), c(FixedTalbot, 6, 2.0, 2.0, 0.0), c(Parabola, 5, 1.0, 3.0, 0.0), c(Hyperbola, 5, 1.0, 3.0, 0.3)];
    for (c, x) in all.iter().zip(VERTICES) {
        assert!(c.encloses(C64::from(x - 1e-6)) && !c.encloses(C64::from(x + 1e-6)), "{x}");
    }
}

#[test]
fn all_orders_are_tried() {
    // no estimate reaches the target 0; by hand: 2 M + 1 nodes, M = 9, 11, ..., 19
    assert_eq!(euler(&mut erfc, &[1.0], &bare()).unwrap().evaluations, 19 + 23 + 27 + 31 + 35 + 39);
    // the parabola, moved right by 1 for the poles +-i, encloses them for t < (pi/12) (2 + 2 sqrt(2)) n = 45.507 at n = 36
    let pair = [C64::I, -C64::I];
    let o = Options { singularities: &pair, contour: ContourKind::Parabola, ..Options::default() };
    let outside = |t| talbot(&mut |s| (s * s + C64::ONE).recip(), &[t], &o).unwrap().status[0] == Status::SingularityOutside { index: 0 };
    assert_eq!((outside(45.4), outside(45.6)), (false, true));
}

#[test]
fn sector_of_listed_poles() {
    // s0 = 1.25 is right of Re p + |Im p| = 0.5: the contour stays there, and the half angle is atan(1/1.75)
    let pair = [c64(-0.5, 1.0), c64(-0.5, -1.0)];
    let o = Options { n: Some(12), singularities: &pair, abscissa: Some(1.25), ..opts() };
    let mut p = |s: C64| ((s + c64(0.5, 0.0)) * (s + c64(0.5, 0.0)) + C64::ONE).recip();
    let r = talbot_interval(&mut p, &[1.0, 2.0, 4.0], &o).unwrap();
    for j in 0..3 {
        nearc(r.values[j], INT_HYP_ANGLE[j], 1e-8, "angle");
    }
}

#[test]
fn rounding_and_underflow_terms() {
    // F is about 1e-320: only the underflow term is left
    let r = talbot(&mut |s| f(s).scale(1e-320), &[1.5], &Options { n: Some(12), ..opts() }).unwrap();
    near(r.errors[0] * 1e308, 4.6 * UNDERFLOW_SUM[0], 1e-9, "underflow");
    // each term of the estimate beside differences that are far smaller, or smaller
    let r = dehoog(&mut f, &[1.0], &Options { abs_tol: 1e-13, abscissa: Some(0.0), ..opts() }).unwrap();
    above(r.errors[0], DEHOOG_NOISE[0], "de Hoog");
    let r = euler(&mut |s| s.recip(), &[1.0], &Options { n: Some(30), ..bare() }).unwrap();
    above(r.errors[0], EULER_NOISE[0], "Euler");
    for (s0, e) in [0.0, 4.0].into_iter().zip(STEHFEST_NOISE) {
        let o = Options { n: Some(18), abscissa: Some(s0), ..bare() };
        let r = stehfest(&mut |s| 1.0 / (s - s0), &[1.0], Acceleration::Salzer, &o).unwrap();
        above(r.inversion.errors[0], e, "Stehfest");
    }
    // int e^(6t) e^(-7t) dt = 1: 2 eps int (4 + |s| t) e^(-t) dt = 22 eps, by hand
    let r = forward(&mut |t| C64::from((6.0 * t).exp()), &[c64(7.0, 0.0)], &Options { n: Some(5), abscissa: Some(6.0), ..bare() }).unwrap();
    near(r.values[0].re, 1.0, 1e-13, "forward");
    above(r.errors[0], 22.0 * f64::EPSILON, "forward");
    let r = forward_samples(&[99.0, 100.0], &[C64::ONE; 2], Tail::None, &[c64(0.5, 0.0)], &bare()).unwrap();
    near(r.errors[0], SAMPLES_NOISE[0], 1e-12, "samples");
}

#[test]
fn coarse_de_hoog() {
    // tolerance 0.1: the damping stays at 1e-4
    let r = dehoog(&mut erfc, &[1.0], &Options { n: Some(3), abs_tol: 0.1, ..opts() }).unwrap();
    nearc(r.values[0], DEHOOG_COARSE[0], 1e-12, "de Hoog");
    near(r.errors[0], DEHOOG_COARSE[1].0, 1e-9, "estimate");
}

#[test]
fn stehfest_nodes_are_exact() {
    // k ln2/t with ln2/t rounded to 46 bits: 7 of the 53 are 0, and each node is exactly k times the first one
    for t in [0.3, 1.0, 1.7, 23.0, 1e5] {
        let mut nodes = Vec::new();
        stehfest(&mut |s| { nodes.push(s); 1.0 / s }, &[t], Acceleration::Salzer, &Options { n: Some(30), ..bare() }).unwrap();
        near(nodes[0], std::f64::consts::LN_2 / t, 0.5f64.powi(46), "a");
        assert_eq!((nodes.len(), nodes[0].to_bits() % 128), (30, 0));
        for (k, &s) in nodes.iter().enumerate() {
            assert_eq!(s, (k + 1) as f64 * nodes[0]);
        }
    }
}

#[test]
fn weeks_late_and_early() {
    // 2 b t = 640: the Laguerre polynomials pass 1e100 and are scaled down
    let o = Options { n: Some(1024), abscissa: Some(0.0), ..Options::default() };
    let w = weeks_expand(&mut |s| (s + c64(0.01, 0.0)).recip(), 0.2, 8.0, &o).unwrap();
    near(w.eval(40.0).0.re, (-0.4f64).exp(), 1e-10, "e^(-0.4)");
    // where the tail is rounding for every sigma, the search takes the one with the least rounding of the sum
    let w = weeks_search(&mut f, 0.1, &Options { n: Some(16), abscissa: Some(0.0), ..Options::default() }).unwrap();
    let (v, e) = w.eval(0.1);
    near(v.re, (-0.1f64).exp(), 2e-15, "e^(-0.1)");
    assert!(e < 2e-15 && w.sigma * 0.1 < 0.5, "{e:e} {w:?}");
}

#[test]
fn forward_beyond_forty_time_constants() {
    let to = |end: f64| forward(&mut |t| C64::from(if t < end { (-t).exp() } else { f64::NAN }), &[c64(1.0, 0.0)], &Options::default());
    // the constant is 1/(Re s - s0) = 1
    near(to(41.0).unwrap().values[0].re, 0.5, 1e-8, "1/2");
    assert!(matches!(to(20.0), Err(Error::NonFiniteFunction { t }) if t >= 20.0));
}

#[test]
fn late_angles_of_rational() {
    // F = 1/(s - i): e^(it) at t = 9e14, where the angle has the error 8 t 2^-104, and past 1e15, where nothing is claimed
    let r = Rational::from_poles(&[C64::ONE], C64::ONE, &[(C64::I, 1)]).unwrap();
    let (v, e) = r.eval(9e14);
    nearc(v, LATE_WAVE[0], 3e-16, "e^(it)");
    near(e, f64::EPSILON + 72e14 * 0.5f64.powi(104), 1e-3, "estimate");
    assert!(r.eval(2e15).1 >= 1.0);
}

#[test]
fn small_numbers_and_parts() {
    let q = Dd::new(45.0) / Dd::new(76.0) / (Dd::new(22.0) / Dd::new(20.0));
    assert!(q.hi == DD_DIVISION[0] && (q.lo - DD_DIVISION[1]).abs() < 1e-32, "{q:?}");
    // square roots of subnormal numbers: 5e-324 gave NaN
    let tiny = 5e-324;
    for ((a, b), want) in [(1.0, 0.0), (0.0, 1.0), (0.0, -1.0), (3.0, 0.0), (-3.0, 2.0)].into_iter().zip(TINY_ROOTS) {
        nearc(c64(a * tiny, b * tiny).sqrt().scale(2f64.powi(537)), want, 1e-15, "sqrt");
    }
    nearc(c64(-tiny, 0.0).sqrt().scale(2f64.powi(537)), (0.0, 1.0), 1e-15, "sqrt");
    assert_eq!((C64::ZERO.sqrt(), c64(-4.0, -0.0).sqrt()), (C64::ZERO, c64(0.0, -2.0)));
    let z = Cdd { re: Dd { hi: 1.0, lo: 1e-20 }, im: Dd { hi: -2.0, lo: 0.0 } };
    assert_eq!((z.to_c64(), Dd { hi: 0.0, lo: -1.0 }.abs()), (c64(1.0, -2.0), Dd { hi: 0.0, lo: 1.0 }));
    assert!(z.is_finite() && !Cdd { im: Dd::new(f64::NAN), ..z }.is_finite() && !Dd::new(f64::INFINITY).is_finite() && !c64(0.0, f64::NAN).is_finite());
}

/// Listed poles of order 1 and 2 for which `talbot` with the default contour is wrong with `Converged` (SPEC.md, section 1): the
/// checks named there, a second method and a second contour, are right.
#[test]
fn a_second_method_or_contour_checks_talbot() {
    let two = [(c64(0.0, 1.4631), c64(-0.1222, 0.0539), 1), (c64(-0.007, 1.2673), c64(0.0181, -0.0252), 2), (c64(0.0, 0.0548), c64(-0.0814, 0.4856), 2)];
    let one = [(c64(-0.2840276475439521, 1.136120276441371), c64(3.7706624259980046, 1.3516096216859717), 1)];
    for (rows, t, tol, want) in [(&two[..], 8.0054, 1e-6, LOW_ORDERS[0]), (&one[..], 13.489656748357326, 2.6005824188100664e-5, LOW_ORDERS[1])] {
        let list: Vec<C64> = rows.iter().flat_map(|r| [r.0, r.0.conj()]).collect();
        let part = |s: C64, p: C64, w: C64, m: i32| if m == 1 { w / (s - p) } else { w / ((s - p) * (s - p)) };
        let mut f = |s: C64| rows.iter().fold(C64::ZERO, |v, &(p, w, m)| v + part(s, p, w, m) + part(s, p.conj(), w.conj(), m));
        let o = Options { singularities: &list, abs_tol: tol, rel_tol: tol, ..Options::default() };
        near(invert(&mut f, &[t], &o).unwrap().values[0].re, want, 1e-8, "invert");
        for contour in [ContourKind::FixedTalbot, ContourKind::Parabola] {
            let r = talbot(&mut f, &[t], &Options { contour, ..o }).unwrap();
            assert!((r.values[0].re - want).abs() <= tol && r.status[0] == Status::Converged, "{contour:?} {r:?}");
        }
    }
}
