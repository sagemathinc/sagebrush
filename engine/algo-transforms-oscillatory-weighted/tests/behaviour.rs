//! What SPEC.md says beyond the fixed numbers. The references are those of check/closed_forms.py, 17 digits, if nothing
//! else is said.
use quad_oscillatory_weighted::*;
use std::cell::Cell;
use std::f64::consts::PI;

type R = Result<f64, ()>;
fn never() -> bool {
    false
}
fn tol(epsabs: f64, epsrel: f64, limit: usize) -> Options {
    Options { epsabs, epsrel, limit }
}
fn near(x: f64, y: f64, e: f64) {
    assert!((x - y).abs() <= e, "{x:e} is not {y:e}");
}
fn std() -> Options {
    Options::default()
}
fn fo(epsabs: f64) -> FourierOptions {
    FourierOptions { epsabs, ..Default::default() }
}

#[test]
fn defaults_and_codes() {
    assert_eq!((std().epsabs, std().epsrel, std().limit), (1.49e-8, 1.49e-8, 50));
    let f = FourierOptions::default();
    assert_eq!((f.epsabs, f.limit, f.limlst), (1.49e-8, 50, 50));
    let all = [Status::Converged, Status::Limit, Status::Roundoff, Status::BadIntegrand, Status::NoConvergence, Status::Divergent, Status::BadCycle];
    assert_eq!(all.map(|s| s.code()), [0, 1, 2, 3, 4, 5, 7]);
    assert_eq!((PHASE_MAX, FOURIER_PHASE_MAX, LIMIT_MAX), (2f64.powi(60), 2f64.powi(50), 2147483647));
}

/// SLATEC's quick checks cdqawo.f, cdqawf.f, cdqawc.f, cdqaws.f: published values (EXACT0) and the allowed codes.
#[test]
fn slatec() {
    let rel = tol(0.0, f64::EPSILON.sqrt(), 200);
    let tiny = |limit| tol(f64::MIN_POSITIVE, 0.0, limit);
    let pass = |r: &Integral, exact: f64| assert!(r.status == Status::Converged && (r.value - exact).abs() <= rel.epsrel * exact.abs(), "{} {exact}", r.value);
    let f0o = |x: f64| -> R { Ok((2.0 * x.sin()).powi(14)) };
    pass(&qawo(f0o, 0.0, PI, 1.0, Trig::Sin, &rel, &never).unwrap(), 10428.72789432789);
    assert_eq!(qawo(f0o, 0.0, PI, 1.0, Trig::Sin, &Options { limit: 1, ..rel }, &never).unwrap().status, Status::Limit);
    assert!([1, 2, 4].contains(&qawo(f0o, 0.0, PI, 1.0, Trig::Sin, &tiny(200), &never).unwrap().status.code()));
    let f1o = |x: f64| -> R { Ok(if x > PI { 0.0 } else { 1.0 }) };
    assert!([1, 2, 3, 4].contains(&qawo(f1o, 0.0, 5.0, 0.0, Trig::Cos, &tiny(200), &never).unwrap().status.code()));
    let f2o = |x: f64| -> R { Ok(if x == 0.0 { 0.0 } else { 1.0 / (x * x * x.sqrt()) }) };
    assert_eq!(qawo(f2o, 0.0, 1.0, 0.0, Trig::Cos, &rel, &never).unwrap().status, Status::Divergent);
    let f0f = |x: f64| -> R { Ok(if x == 0.0 { 0.0 } else { (50.0 * x).sin() / (x * x.sqrt()) }) };
    let o = FourierOptions { epsabs: 1e-3, limit: 200, limlst: 50 };
    let r = qawf(f0f, Ray::Above(0.0), 8.0, Trig::Sin, &o, &never).unwrap();
    assert!(r.status == Status::Converged && (r.value - 1.422552162575912).abs() <= r.abserr && r.abserr <= 1e-3);
    assert_eq!(qawf(f0f, Ray::Above(0.0), 8.0, Trig::Sin, &FourierOptions { limlst: 3, ..o }, &never).unwrap().status, Status::Limit);
    let f0c = |x: f64| -> R { Ok(1.0 / (x * x + 1e-4)) };
    pass(&qawc(f0c, -1.0, 1.0, 0.5, &rel, &never).unwrap(), -628.4617285065624);
    assert_eq!(qawc(f0c, -1.0, 1.0, 0.5, &Options { limit: 1, ..rel }, &never).unwrap().status, Status::Limit);
    assert!([1, 2].contains(&qawc(f0c, -1.0, 1.0, 0.5, &tiny(200), &never).unwrap().status.code()));
    let f1c = |x: f64| -> R { Ok(if x == 0.33 { 0.0 } else { (x - 0.5) * (x - 0.33).abs().powf(-0.9) }) };
    assert_eq!(qawc(f1c, 0.0, 1.0, 0.5, &tiny(200), &never).unwrap().status, Status::BadIntegrand);
    let f0s = |x: f64| -> R { Ok((10.0 * x).sin()) };
    pass(&qaws(f0s, 0.0, 1.0, -0.5, -0.5, Log::None, &rel, &never).unwrap(), 0.5350190569223644);
    assert_eq!(qaws(f0s, 0.0, 1.0, -0.5, -0.5, Log::None, &Options { limit: 2, ..rel }, &never).unwrap().status, Status::Limit);
    let f1s = |x: f64| -> R { Ok(if x == 0.33 { 0.0 } else { (x - 0.33).abs().powf(-0.999) }) };
    assert_eq!(qaws(f1s, 0.0, 1.0, -0.5, -0.5, Log::None, &rel, &never).unwrap().status, Status::BadIntegrand);
}

/// SPEC.md, difference 1.
#[test]
fn a_ray_with_omega_0() {
    let r = qawf(|x| R::Ok((-x).exp()), Ray::Above(1.0), 0.0, Trig::Cos, &fo(1e-10), &never).unwrap();
    near(r.value, 0.36787944117144232, 1e-10);
    assert!(r.status == Status::Converged && r.cycle == 0.0 && r.neval > 0 && r.neval % 15 == 0);
    assert_eq!((r.rslst.as_slice(), r.erlst.as_slice(), r.ierlst.as_slice()), ([r.value].as_slice(), [r.abserr].as_slice(), [Status::Converged].as_slice()));
    let r = qawf(|x| R::Ok(1.0 / (1.0 + x * x)), Ray::Below(-1.0), 0.0, Trig::Cos, &fo(1e-10), &never).unwrap();
    near(r.value, 0.78539816339744831, 1e-10);
    let r = qawf(|_| Err(()), Ray::Below(-1.0), 0.0, Trig::Sin, &fo(1e-10), &never).unwrap();
    assert!(r.value == 0.0 && r.abserr == 0.0 && r.neval == 0 && r.status == Status::Converged && r.rslst == [0.0]);
    let bad = |limit, f: fn(f64) -> R| qawf(f, Ray::Above(0.0), 0.0, Trig::Cos, &FourierOptions { limit, ..fo(1e-12) }, &never).unwrap();
    assert_eq!(bad(1, |x| Ok((-x).exp())).status, Status::Limit);
    assert_eq!(bad(50, |x| Ok(1.0 / (1.0 + x).sqrt())).status, Status::Divergent);
    let r = bad(50, |x| Ok(if x < 1.0 { f64::NAN } else { 0.0 }));
    assert!(r.nonfinite > 0);
    assert_eq!(qawf(|_| Err(7), Ray::Above(0.0), 0.0, Trig::Cos, &fo(1.0), &never), Err(Error::Integrand(7)));
    assert_eq!(qawf(|_| R::Ok(0.0), Ray::Above(0.0), 0.0, Trig::Cos, &fo(1.0), &|| true), Err(Error::Cancelled));
}

/// Differences 2 and 3: a sum of cycles near 0, and one that doesn't change any more.
#[test]
fn sums_of_cycles() {
    let far = |a: f64, w: f64, t, e| qawf(|x| R::Ok(1.0 / (1.0 + x)), Ray::Above(a), w, t, &fo(e), &never).unwrap();
    let r = far(1e8, 1.0, Trig::Sin, 1e-15);
    near(r.value, -3.6338507640544954e-9, 1e-15);
    // (six cycles are enough when the shifted table has the right terms)
    assert!(r.status == Status::Converged && r.extrapolated && r.rslst.len() == 6);
    let r = far(1e6, 37.3, Trig::Cos, 1e-14);
    near(r.value, -1.8677993820796357e-8, 1e-14);
    assert_eq!(r.status, Status::Converged);
    // the fifth sum is 1e-6, the cycles about 1e-3: the new table gets all sums before it. (Ten cycles' entry of the epsilon table
    // is -0.00032946184785951862, with an error of 1.2e-8; f faded out over 20 cycles comes nearer.) mpmath's quadosc
    let r = qawf(|x: f64| R::Ok(6.0 / (36.0 + (x - 19.65625).powi(2))), Ray::Above(0.0), 2.0, Trig::Cos, &fo(1e-5), &never).unwrap();
    assert!(r.extrapolated && r.rslst.len() == 10 && r.status == Status::Converged);
    near(r.value, -0.00032945003154892510, 1e-10);
    // a step: the cycles after the first are 0
    let r = qawf(|x| R::Ok(if x < 1.5 { 1.0 } else { 0.0 }), Ray::Above(0.5), 1.0, Trig::Cos, &FourierOptions { limit: 1, ..fo(1e-8) }, &never).unwrap();
    assert!(r.value.abs() < 10.0 && r.status == Status::BadCycle && r.ierlst[0] == Status::Limit);
    assert_eq!(r.value, r.rslst[0]);
    let r = qawf(|x| R::Ok(if x < 1.5 { 1.0 } else { 0.0 }), Ray::Above(0.5), 1.0, Trig::Cos, &fo(1e-8), &never).unwrap();
    near(r.value, 0.51806944799985143, 1e-7);
    // cycles: an odd number of half periods
    assert_eq!([far(0.0, 0.5, Trig::Cos, 1e-6).cycle, far(0.0, 3.7, Trig::Cos, 1e-6).cycle], [2.0 * PI, 7.0 * PI / 3.7]);
}

/// Difference 18: from omega = 1 on the first cycle is one piece, below it isn't.
#[test]
fn a_long_first_cycle() {
    let q = |p: f64, w| qawf(|x: f64| R::Ok((-p * x).exp()), Ray::Above(0.0), w, Trig::Cos, &FourierOptions::default(), &never).unwrap();
    // p/(p^2 + omega^2)
    for (p, w) in [(1.0, 1e-3), (1.0, 2e-4), (1.0, 1e-4), (1.0, 1e-6), (10.0, 5e-3), (1000.0, 0.7), (1.0, 1e-300)] {
        let r = q(p, w);
        near(r.value, p / (p * p + w * w), 1.49e-8);
        assert_eq!(r.status, Status::Converged);
    }
    let first = |w| {
        let calls = Cell::new(0);
        let _ = qawf(|_| { calls.set(calls.get() + 1); R::Ok(0.0) }, Ray::Above(0.0), w, Trig::Sin, &FourierOptions { limlst: 3, ..fo(1.0) }, &never);
        calls.get()
    };
    // cycles of 25 calls; [0, 1], [1, 2] and [2, pi] have 15 each, and so has [0, pi] as a whole. Then f is looked for
    assert_eq!([first(1.0), first(1f64.next_down())], [3 * 25 + 256, 15 + 3 * 15 + 2 * 15 + 256]);
    // far out a + 1 is a: six pieces from a + 256 on, and the whole cycle; the doubles are 256 apart
    let r = qawf(|_| R::Ok(1.0), Ray::Above(2f64.powi(60)), 1.0 / 2048.0, Trig::Cos, &FourierOptions { limlst: 3, ..fo(1.0) }, &never).unwrap();
    near(r.rslst[0], -1018.9861634158799, 1e-9);
    assert_eq!(r.neval, (1 + 6 + 2) * 15);
    // a warning in one piece is that of the cycle
    let r = qawf(|x: f64| R::Ok(if x > 0.0 && x < 1.0 { x.powf(-1.5) } else { 0.0 }), Ray::Above(0.0), 0.01, Trig::Cos, &fo(1e-8), &never).unwrap();
    assert!(r.status == Status::BadCycle && r.ierlst[0] != Status::Converged && r.ierlst[1] == Status::Converged);
    // each piece is finite, their sum isn't
    let r = qawf(|x: f64| R::Ok(if x < 4.0 { 8e307 } else { 0.0 }), Ray::Above(0.0), 0.1, Trig::Cos, &fo(1e-8), &never).unwrap();
    assert!(r.rslst[0] == f64::INFINITY && r.erlst[0] == f64::INFINITY && r.ierlst[0] != Status::Converged && r.abserr == f64::INFINITY);
    // NaN in one piece is counted
    let r = qawf(|x: f64| R::Ok(if x == 0.5 { f64::NAN } else { (-x).exp() }), Ray::Above(0.0), 0.01, Trig::Cos, &fo(1e-8), &never).unwrap();
    assert!(r.nonfinite == 1 && r.status == Status::Converged);
    near(r.value, 1.0 / 1.0001, 1e-8);
    // f lives between the end and the first node
    let r = q(1e5, 0.5);
    near(r.value, 1e-5, 1.49e-8);
    assert_eq!(r.status, Status::Converged);
}

/// Difference 4.
#[test]
fn poles_near_an_end() {
    let one = |_: f64| R::Ok(1.0);
    let r = qawc(one, -2.8946453256438662, -0.8473236365375612, -0.8473236365375786, &std(), &never).unwrap();
    near(r.value, -32.397087210154, 1e-12);
    near(qawc(one, 0.0, 1.0, 1f64.next_down(), &std(), &never).unwrap().value, -36.736800569677101, 1e-13);
    near(qawc(one, 1.0, 2.0, 1f64.next_up(), &std(), &never).unwrap().value, 36.043653389117156, 1e-13);
    // the interval has no other double inside: it can't be cut
    let r = qawc(|x| R::Ok(if x > 1.0 { 1.0 } else { -1.0 }), 1f64.next_down(), 1f64.next_up(), 1.0, &std(), &never).unwrap();
    assert!(r.status == Status::BadIntegrand && r.last() == 1 && r.iord == [0]);
    // b - a overflows
    let r = qawc(|_| R::Ok(1e-308), -1.7e308, 1.7e308, 1.7e307, &tol(0.0, 1e-8, 50), &never).unwrap();
    near(r.value, -2.0067069546215114e-309, 1e-322);
    // the pole is never an end
    let r = qawc(|x| R::Ok(x.abs().sqrt()), -1.0, 1.0, 0.1, &tol(0.0, 1e-10, 200), &never).unwrap();
    assert!(r.last() > 5 && !r.alist.contains(&0.1) && !r.blist.contains(&0.1));
}

/// Differences 5 and 6.
#[test]
fn large_omega() {
    let o = tol(0.0, 1e-10, 50);
    for (w, c, s) in [(1e8, 3.0977457755215854e-10, 4.490193087704099e-10), (10000000000000.3, 7.3841158890881455e-16, 5.2911385521748005e-15)] {
        let q = |a, b, w, t| qawo(|x: f64| R::Ok((-x).exp()), a, b, w, t, &o, &never).unwrap();
        near(q(3.0, 4.7, w, Trig::Cos).value, c, 1e-12 * s);
        near(q(3.0, 4.7, w, Trig::Sin).value, s, 1e-12 * s);
        near(q(4.7, 3.0, -w, Trig::Sin).value, s, 1e-12 * s);
        near(q(4.7, 3.0, -w, Trig::Cos).value, -c, 1e-12 * s);
    }
    // a phase below 2 far out; b - a not exact; halves of different length
    let r = |f: fn(f64) -> R, a, b, w| [Trig::Cos, Trig::Sin].map(|t| qawo(f, a, b, w, t, &tol(0.0, 1e-12, 200), &never).unwrap());
    let both = |r: &[Integral; 2], c: f64, s: f64, e: f64| {
        near(r[0].value, c, e * c.abs());
        near(r[1].value, s, e * s.abs());
    };
    let v = r(|x| Ok((-x).exp()), 3.0, 3.00001, 1e5);
    both(&v, -4.4103732426050494e-7, -1.8269956666481398e-7, 1e-13);
    assert_eq!(v[0].neval, 15);
    both(&r(|x| Ok((-x).exp()), 0.1, 3.7, 1e13), 5.7080878222366698e-14, 6.989785236141704e-14, 1e-12);
    let v = r(|x| Ok(1.0 / (x + 0.0625)), 0.1, 3.7, 1e11);
    both(&v, 3.0021667008326297e-11, 5.1072733222060963e-11, 1e-12);
    assert!(v[0].last() > 2);
    let r = qawo(|x: f64| R::Ok(if x == 0.0 { 0.0 } else { 1.0 / x.sqrt() }), 0.0, 1.0, 1e6, Trig::Cos, &std(), &never).unwrap();
    near(r.value, 0.0012529641433449532, 1.49e-8);
    let r = qawo(|x: f64| R::Ok(if x < 0.37 { 1.0 } else { 0.0 }), 0.0, 1.0, 1e5, Trig::Sin, &std(), &never).unwrap();
    near(r.value, 1.1072708528821178e-5, 1.49e-8);
    assert_eq!(r.status, Status::Converged);
}

/// Difference 14: phases where QUADPACK's system for the moments is singular.
#[test]
fn singular_phases() {
    let r = qawo(|x: f64| R::Ok(x.exp()), -1.0, 1.0, 20.826932956962388, Trig::Cos, &std(), &never).unwrap();
    near(r.value, 0.133650252781734, 1e-15);
    assert_eq!((r.neval, r.status), (25, Status::Converged));
    // up to 2 the Kronrod rule is used
    let count = |w| qawo(|x: f64| R::Ok(x.exp()), -1.0, 1.0, w, Trig::Cos, &tol(0.1, 0.0, 50), &never).unwrap().neval;
    assert_eq!([count(1.95), count(2.0), count(2f64.next_up())], [15, 15, 25]);
}

/// The integral of |f| in the test for rounding errors has the length of the interval; and a + b, b - a may overflow.
#[test]
fn long_intervals() {
    let r = qawo(|x: f64| R::Ok((-x / 2e6).exp()), 0.0, 2e6, 1e-5, Trig::Cos, &tol(1e-300, 0.0, 50), &never).unwrap();
    near(r.value, 37740.402854384239, 1e-10);
    assert!(r.status == Status::Roundoff && r.last() == 1 && r.abserr > 0.0 && r.abserr < 1e-10);
    let c = |a, b| qawo(|_| R::Ok(1e-308), a, b, 0.0, Trig::Cos, &std(), &never).unwrap();
    near(c(-1.7e308, 1.7e308).value, 3.4, 1e-14);
    near(c(1e308, 1.7e308).value, 0.7, 1e-14);
    assert_eq!([c(-1.7e308, 1.7e308).neval, c(1e308, 1.7e308).neval], [15, 15]);
}

/// Differences 7 and 8.
#[test]
fn exponents() {
    let r = qaws(|x| R::Ok(x), 0.0, 1.0, -0.9999966, 0.5, Log::Lower, &std(), &never).unwrap();
    near(r.value, -0.85357520415773113, r.abserr);
    assert!(r.status == Status::Roundoff && r.abserr < 1e-3 && r.last() < 10);
    let one = |_: f64| R::Ok(1.0);
    near(qaws(one, 0.0, 1.0, 2000.0, 0.0, Log::None, &std(), &never).unwrap().value, 0.00049975012493753123, 1e-16);
    near(qaws(one, 0.0, 1.0, 0.0, 2000.0, Log::Upper, &tol(0.0, 1e-9, 50), &never).unwrap().value, -2.4975018737507808e-7, 1e-18);
}

/// Differences 9 and 10: short intervals near 0, and sums that had met a huge value.
#[test]
fn short_intervals_and_lost_sums() {
    let r = qawo(|x: f64| R::Ok(if x == 0.0 { 0.0 } else { 1.0 / x.sqrt() }), 0.0, 1e-14, 1.0, Trig::Cos, &tol(0.0, 1e-8, 50), &never).unwrap();
    assert_eq!(r.status, Status::Converged);
    near(r.value, 2e-7, 2e-15);
    let huge = |at: f64, h: f64| move |x: f64| R::Ok(if x == at { h } else { x.sqrt() });
    let r = qawo(huge(0.5, 1e15), 0.0, 1.0, 0.0, Trig::Cos, &tol(1e-12, 0.0, 100), &never).unwrap();
    near(r.value, 2.0 / 3.0, 1e-12);
    let r = qaws(huge(0.5, -1e30), 0.0, 1.0, 1.0, 0.5, Log::None, &tol(1e-11, 0.0, 100), &never).unwrap();
    near(r.value, 0.19634954084936208, 1e-11);
    let r = qawc(huge(0.75, 1e30), 0.5, 1.0, 0.6, &tol(1e-9, 0.0, 100), &never).unwrap();
    let clean = qawc(huge(9.0, 0.0), 0.5, 1.0, 0.6, &tol(1e-12, 0.0, 100), &never).unwrap();
    near(r.value, clean.value, 1e-9);
    // the size of f goes with the half that stays: else the huge value seems to be still there, and the sum isn't made again
    let r = qawo(huge(1.0, 1e25), 0.25, 1.25, 0.0, Trig::Cos, &tol(0.0, 1e-12, 200), &never).unwrap();
    near(r.value, (1.25f64.powf(1.5) - 0.125) / 1.5, 1e-12);
    assert_eq!(r.status, Status::Converged);
    // NaN at a node of the first rules
    let odd = |at: f64| move |x: f64| R::Ok(if x == at { f64::NAN } else { x.sqrt() });
    let r = qawo(odd(0.5), 0.0, 1.0, 0.0, Trig::Cos, &std(), &never).unwrap();
    near(r.value, 2.0 / 3.0, 1.49e-8);
    assert!(r.nonfinite == 1 && r.status == Status::Converged);
    // the errors of the larger pieces are summed again when the NaN is gone: ten pieces are enough
    let r = qawo(odd(0.125), 0.0, 1.0, 0.0, Trig::Cos, &tol(0.0, 1e-10, 10), &never).unwrap();
    near(r.value, 2.0 / 3.0, 1e-10);
    assert_eq!(r.status, Status::Converged);
    let r = qaws(odd(0.25), 0.0, 1.0, 1.0, 0.5, Log::None, &std(), &never).unwrap();
    near(r.value, 0.19634954084936208, 1.49e-8);
    // the middle of the first half, then the end of a quarter
    assert_eq!(r.nonfinite, 2);
    let r = qawc(odd(0.75), 0.5, 1.0, 0.6, &std(), &never).unwrap();
    near(r.value, clean.value, 1.49e-8);
    assert_eq!(r.nonfinite, 1);
}

/// The paths of the loop of `qawo` that the calls in fixed.txt don't reach. Statuses and counts of calls are SciPy 1.18.1's
/// (check/paths.py), unless SciPy loses the sum.
#[test]
fn paths() {
    let run = |f: &mut dyn FnMut(f64) -> R, a, b, o: &Options| qawo(f, a, b, 0.0, Trig::Cos, o, &never).unwrap();
    // the errors grow with every rule: x at the nodes, and a disturbance at the middle that grows by 1.3
    let nodes = [0.0, 0.9491079123427585, 0.7415311855993944, 0.4058451513773972, 0.9914553711208126, 0.8648644233597691, 0.5860872354676911, 0.2077849550078985];
    for (limit, status) in [(30, Status::Limit), (40, Status::Roundoff), (100, Status::Roundoff)] {
        let mut n = 0;
        let mut f = |_: f64| {
            let (j, rule) = (n % 15, n / 15);
            n += 1;
            let d = if j == 0 { 1e-10 * 1.3f64.powi(rule) } else { 0.0 };
            R::Ok(if j % 2 == 1 { -nodes[j as usize / 2 + 1] } else { nodes[j as usize / 2] } + d)
        };
        let r = run(&mut f, 0.0, 1.0, &tol(1e-300, 0.0, limit));
        assert_eq!((r.status, r.neval, r.last()), (status, 885, 30));
    }
    // positive values, but 1/x^1.1 has no integral; the first value is far larger than the later ones
    let mut f = |x: f64| R::Ok(if x == 0.5 { 1e6 } else if x == 0.0 { 0.0 } else { x.powf(-1.1) });
    let r = run(&mut f, 0.0, 1.0, &tol(0.0, 1e-8, 50));
    assert_eq!((r.status, r.neval), (Status::Divergent, 195));
    // an odd f: only the odd coefficients say how large it is, and the error is a rounding error
    let r = qawo(|x| R::Ok(x), -1.0, 1.0, 5.0, Trig::Sin, &tol(1e-300, 0.0, 50), &never).unwrap();
    near(r.value, -0.19017881615834158, 1e-15);
    assert_eq!((r.status, r.neval, r.last()), (Status::Roundoff, 25, 1));
    // a step in an interval 450 units in the last place long
    let r = run(&mut |x| R::Ok(if x > 1000.00000000004 { 1.0 } else { 0.0 }), 1000.0, 1000.0000000001, &tol(1e-300, 0.0, 50));
    assert_eq!((r.status, r.neval), (Status::BadIntegrand, 135));
    // -4.5e17 at the middle: the updated sum of the errors is 0 afterwards
    let (a, b) = (-2.3810037946157054, -1.3810037946157054);
    let r = run(&mut |x: f64| R::Ok(if (x + 1.8810037946157054).abs() < 1e-9 { -4.475655213660343e17 } else { x.abs().sqrt() }), a, b, &tol(1e-13, 0.0, 25));
    near(r.value, (a.abs().powf(1.5) - b.abs().powf(1.5)) / 1.5, 1e-13);
    assert!(r.abserr >= 0.49 * r.elist.iter().sum::<f64>() && r.abserr > 0.0 && !r.extrapolated && r.status == Status::Converged);
    // NaN at the middle: the sum of the errors, then the extrapolation, start anew
    let r = run(&mut |x| R::Ok(if x == 0.5 { f64::NAN } else { 1.0 + x }), 0.0, 1.0, &tol(1e-10, 0.0, 50));
    assert!(r.value == 1.5 && r.neval == 45 && !r.extrapolated && r.status == Status::Converged);
    let r = run(&mut |x| R::Ok(if x == 0.5 { f64::NAN } else if x == 0.0 { 0.0 } else { x.powf(-0.9) }), 0.0, 1.0, &tol(0.0, 1e-10, 100));
    near(r.value, 10.0, 1e-9);
    assert!(r.extrapolated && r.status == Status::Converged);
}

/// The peak of a weight with a large exponent, when it can't be reached: SPEC.md, "Method".
#[test]
fn hidden_peaks() {
    let q = |alpha, beta, o: &Options| qaws(|_| R::Ok(1.0), 0.0, 1.0, alpha, beta, Log::None, o, &never).unwrap();
    // cut before the estimates are believed: pieces down to 2^-8 (7000/2^8 < 32), then the sum is good
    let r = q(7000.0, 0.0, &std());
    near(r.value, 1.0 / 7001.0, 1e-15);
    assert_eq!((r.status, r.last(), r.neval, r.ordered), (Status::Converged, 11, 300, 11));
    assert!(r.iord.windows(2).all(|w| r.elist[w[0]] >= r.elist[w[1]]));
    // how many pieces the halvings leave, by check/paths.py; the tolerance asks for nothing
    let pieces = |alpha, beta| q(alpha, beta, &tol(1.0, 0.0, 100)).last();
    assert_eq!([pieces(0.0, 5000.0), pieces(5000.0, 0.0), pieces(4000.0, 9000.0)], [9, 9, 4]);
    // too few pieces
    let r = q(1e6, 0.0, &tol(1.0, 0.0, 5));
    assert_eq!((r.status, r.last(), r.neval), (Status::Limit, 5, 8 * 15));
    // narrower than the distance of two doubles near 1; at 0 the pieces can be cut, but 1 - x is rounded
    let r = q(1e18, 0.0, &tol(0.0, 1e-8, 200));
    assert_eq!((r.status, r.last(), r.neval), (Status::BadIntegrand, 46, 90 * 15));
    // as many pieces as the peak needs, and none left for the tolerance
    let r = q(7000.0, 0.0, &tol(0.0, 1e-13, 9));
    assert_eq!((r.status, r.last(), r.neval), (Status::Limit, 9, 16 * 15));
    // rounding errors of the weight of the other end, in the Chebyshev rule
    let r = q(-0.5, 1e5, &tol(0.0, 1e-12, 100));
    assert!(r.status == Status::Roundoff && (r.value - 0.0056049701977903387).abs() <= r.abserr);
    let r = q(0.0, 1e18, &tol(0.0, 1e-3, 200));
    assert!(r.status == Status::Roundoff && (r.value - 1e-18).abs() <= r.abserr);
    // the rounding errors of the nodes, 1e9 times as large in the weight
    let r = q(1e9, 0.0, &tol(0.0, 1e-12, 100));
    assert!(r.status == Status::Roundoff && (r.value - 1.0 / (1e9 + 1.0)).abs() <= r.abserr && r.abserr < 1e-15);
    // far from 0 the nodes are rounded 1000 times as much
    let r = qaws(|_| R::Ok(1.0), 1000.0, 1001.0, 150.0, 0.0, Log::None, &tol(0.0, 1e-12, 100), &never).unwrap();
    assert!(r.status == Status::Roundoff && (r.value - 1.0 / 151.0).abs() <= r.abserr && r.abserr > 1e-13 && r.abserr < 1e-12, "{r:?}");
    // both powers are normal numbers, their product with the moments isn't
    let r = qaws(|_| R::Ok(1.0), -1.0, 1.0, 1011.0, 77.0, Log::None, &tol(0.0, 1e-6, 200), &never).unwrap();
    near(r.value, 2.1012240280926574e205, 1e-11 * 2.1e205);
    assert_eq!(r.status, Status::Converged);
    // the exponents 100 and 200 without a singular end: nothing is called at 0 and 1
    let r = qaws(|x| if x == 0.0 || x == 1.0 { Err(()) } else { Ok(1.0) }, 0.0, 1.0, 200.0, 101.0, Log::Both, &tol(0.0, 1e-8, 50), &never).unwrap();
    assert_eq!(r.status, Status::Converged);
}

/// A value that isn't finite has the error infinity and isn't `Converged`; f is finite in all these calls.
#[test]
fn overflow() {
    let o = std();
    let bad = |r: Result<Integral, Error<()>>| {
        let r = r.unwrap();
        // (Divergent, unless something else ended the run)
        assert!(!r.value.is_finite() && r.abserr == f64::INFINITY && r.status != Status::Converged && r.nonfinite == 0, "{} {} {:?}", r.value, r.abserr, r.status);
    };
    bad(qawo(|_| Ok(1e300), 0.0, 1e10, 1e-9, Trig::Cos, &o, &never));
    bad(qawo(|_| Ok(1e300), 0.0, 1e10, 1e-9, Trig::Sin, &o, &never));
    bad(qawo(|x| Ok(x), 0.0, 6.074940662866621e156, 1.5297312020598317e-156, Trig::Cos, &o, &never));
    assert_eq!(qawo(|_| R::Ok(1e300), 0.0, 1e10, 1e-9, Trig::Cos, &o, &never).unwrap().status, Status::Divergent);
    bad(qawc(|_| Ok(1e308), 0.0, 1.0, -1e-3, &o, &never));
    bad(qaws(|_| Ok(1e308), 0.0, 1.0, -0.95, 0.0, Log::None, &o, &never));
    bad(qaws(|_| Ok(1.0), 0.0, 1.2, 1e5, 0.0, Log::None, &o, &never));
    // infinite cycles of both signs; and omega = 0 with NaN
    let r = qawf(|x| R::Ok(x), Ray::Above(0.0), 7e-157, Trig::Cos, &FourierOptions { limit: 1, limlst: 3, ..fo(1.0) }, &never).unwrap();
    assert!(r.value.is_nan() && r.abserr == f64::INFINITY && r.status == Status::Limit, "{r:?}");
    let r = qawf(|_| R::Ok(f64::NAN), Ray::Above(0.0), 0.0, Trig::Cos, &fo(1.0), &never).unwrap();
    assert!(r.value.is_nan() && r.abserr == f64::INFINITY && r.erlst == [f64::INFINITY] && r.status != Status::Converged && r.nonfinite > 0);
    let far = |x: f64| R::Ok(1e308 * (-x / 100.0).exp());
    for (omega, status) in [(0.0, Status::Roundoff), (1e-3, Status::BadCycle)] {
        let r = qawf(far, Ray::Above(0.0), omega, Trig::Cos, &fo(1e-8), &never).unwrap();
        assert!(!r.value.is_finite() && r.abserr == f64::INFINITY && r.status == status && r.ierlst[0] != Status::Converged, "{r:?}");
    }
}

/// Difference 19: an f that oscillates itself. QUADPACK's estimate is below 1.49e-8 with the errors 8.3e-6, 5.9e-7 and so on. The
/// values are made from the closed form of the integral of e^(iqx)/(1+x), e^(-iq) E1(-iq), and by two calls with cos(px) in
/// the weight.
#[test]
fn an_oscillating_f() {
    let q = |p: f64, w, t| qawf(|x: f64| R::Ok((p * x).cos() / (1.0 + x)), Ray::Above(0.0), w, t, &FourierOptions::default(), &never).unwrap();
    for (p, w, t, exact) in [(6.5, 0.5, Trig::Sin, -0.010657279092691917), (1.5, 0.5, Trig::Cos, 0.24396163229687973), (7.5, 0.5, Trig::Cos, 0.016490315259689556)] {
        let r = q(p, w, t);
        near(r.value, exact, 1.49e-8);
        assert!(r.status == Status::Converged && r.abserr < 2.0 * 1.49e-8 && r.extrapolated);
        near((q(0.0, w + p, t).value + q(0.0, w - p, t).value) / 2.0, exact, 1.49e-8);
    }
    // cycles which pass through 0: QUADPACK stops there, with the errors 5.7e-7 and 2.1e-7
    let q = |p: f64, w, t| qawf(|x: f64| R::Ok((p * x).cos() / (1.0 + x * x)), Ray::Above(0.0), w, t, &FourierOptions::default(), &never).unwrap().value;
    near(q(5.278, 0.1279, Trig::Cos), 0.0080808332019519091711, 1.49e-8);
    near(q(0.5309, 16.03, Trig::Cos), 1.9629415573091445077e-7, 1.49e-8);
}

/// Differences 18 and 20: peaks that the first rules miss. The closed form has erfc, here 2, with real arguments beyond 6.
#[test]
fn peaks() {
    let peak = |c: f64, s: f64, w: f64, t| {
        let r = qawf(|x: f64| R::Ok((-((x - c) / s).powi(2)).exp()), Ray::Above(0.0), w, t, &FourierOptions::default(), &never).unwrap();
        let size = s * PI.sqrt() * (-(s * w / 2.0).powi(2)).exp();
        near(r.value, size * if t == Trig::Cos { (w * c).cos() } else { (w * c).sin() }, 1.49e-8);
        assert_eq!(r.status, Status::Converged);
    };
    // in the middle of the first cycle, where only the rule for the whole cycle has a node
    peak(10.0, 0.05, 0.157, Trig::Sin);
    // beyond the cycles that are enough for 0; between the nodes; and where the sums are 0 for a while
    peak(31.0, 1.0, 0.5, Trig::Cos);
    peak(30.31, 1.303, 0.8473, Trig::Cos);
    peak(12.0, 0.2, 3.0, Trig::Sin);
    peak(38.22, 1.117, 2.045, Trig::Cos);
    peak(29.85, 0.8044, 4.791, Trig::Cos);
    // and an f that lives near the end
    let r = qawf(|x: f64| R::Ok((-1280.0 * x).exp()), Ray::Above(0.0), 1.0, Trig::Sin, &FourierOptions::default(), &never).unwrap();
    near(r.value, 6.1035118997119753e-7, 1.49e-8);
}

#[test]
fn directions() {
    let f = |x: f64| R::Ok(1.0 / (3.0 + x));
    let o = std();
    let q = |a, b, w, t| qawo(f, a, b, w, t, &o, &never).unwrap().value;
    let v = q(0.5, 2.0, 5.0, Trig::Sin);
    assert_eq!([q(2.0, 0.5, 5.0, Trig::Sin), q(0.5, 2.0, -5.0, Trig::Sin), q(2.0, 0.5, -5.0, Trig::Sin)], [-v, -v, v]);
    let v = q(0.5, 2.0, 5.0, Trig::Cos);
    assert_eq!([q(2.0, 0.5, 5.0, Trig::Cos), q(0.5, 2.0, -5.0, Trig::Cos)], [-v, v]);
    assert_eq!(qawc(f, 2.0, 0.5, 1.0, &o, &never).unwrap().value, -qawc(f, 0.5, 2.0, 1.0, &o, &never).unwrap().value);
    // alpha stays with the smaller end
    assert_eq!(qaws(f, 2.0, 0.5, 0.3, 1.5, Log::Lower, &o, &never).unwrap().value, -qaws(f, 0.5, 2.0, 0.3, 1.5, Log::Lower, &o, &never).unwrap().value);
    let g = |x: f64| R::Ok(1.0 / (3.0 - x));
    let ray = |r, w, t| qawf(f, r, w, t, &fo(1e-9), &never).unwrap();
    let back = |r, w, t| qawf(g, r, w, t, &fo(1e-9), &never).unwrap();
    let v = ray(Ray::Above(0.5), 2.0, Trig::Sin);
    let u = ray(Ray::Above(0.5), -2.0, Trig::Sin);
    assert_eq!((u.value, u.rslst[0], u.erlst[0]), (-v.value, -v.rslst[0], v.erlst[0]));
    assert_eq!([back(Ray::Below(-0.5), 2.0, Trig::Sin).value, back(Ray::Below(-0.5), -2.0, Trig::Sin).value], [-v.value, v.value]);
    let v = ray(Ray::Above(0.5), 2.0, Trig::Cos).value;
    assert_eq!([ray(Ray::Above(0.5), -2.0, Trig::Cos).value, back(Ray::Below(-0.5), 2.0, Trig::Cos).value], [v, v]);
    for r in [qawo(f, 1.0, 1.0, 1.0, Trig::Cos, &o, &never), qawc(f, 1.0, 1.0, 2.0, &o, &never), qaws(f, 1.0, 1.0, 1.0, 1.0, Log::Both, &o, &never)] {
        let r = r.unwrap();
        assert!(r.value == 0.0 && r.abserr == 0.0 && r.neval == 0 && r.last() == 0 && r.status == Status::Converged);
    }
}

#[test]
fn stored_moments() {
    let r = qawo(|x: f64| R::Ok((x - 0.3).abs().sqrt()), 0.0, 2.0, 40.0, Trig::Cos, &std(), &never).unwrap();
    let want: Vec<[f64; 25]> = [40.0, 20.0, 10.0, 5.0, 2.5].iter().map(|p| trig_moments(*p).unwrap()).collect();
    assert_eq!(r.moments, want);
    let m = trig_moments(-7.5).unwrap();
    let p = trig_moments(7.5).unwrap();
    assert!((0..25).all(|k| m[k] == if k % 2 == 1 { -p[k] } else { p[k] }));
    assert!([2.0, -2.0, 0.0, f64::NAN, f64::INFINITY, 2.0 * PHASE_MAX].iter().all(|p| trig_moments(*p).is_none()));
    assert!(trig_moments(PHASE_MAX).is_some() && trig_moments(2f64.next_up()).is_some());
    assert!([-1.0, -2.0, f64::NAN, f64::INFINITY].iter().all(|a| algebraic_moments(*a).is_none()));
    assert!(algebraic_moments((-1f64).next_up()).is_some());
    // for a large alpha all T_k are 1 where the weight lives: 2/alpha; then 24 alpha overflows
    let (r, g) = algebraic_moments(7.49e306).unwrap();
    assert!(r.iter().all(|v| (v * 7.49e306 / 2.0 - 1.0).abs() < 1e-14) && g.iter().all(|v| v.abs() < 1e-307));
    assert!([7.5e306, f64::MAX].iter().all(|a| algebraic_moments(*a).is_none()));
}

#[test]
fn errors() {
    let f = |_: f64| R::Ok(1.0);
    let (nan, inf) = (f64::NAN, f64::INFINITY);
    let ok = std();
    let o = |a, b, w, o: &Options| qawo(f, a, b, w, Trig::Cos, o, &never).map(|_| ());
    let c = |a, b, w, o: &Options| qawc(f, a, b, w, o, &never).map(|_| ());
    let s = |a, b, u, v, o: &Options| qaws(f, a, b, u, v, Log::None, o, &never).map(|_| ());
    let r = |a, w, e, limit, limlst| qawf(f, Ray::Above(a), w, Trig::Cos, &FourierOptions { epsabs: e, limit, limlst }, &never).map(|_| ());
    for bad in [tol(0.0, 1.1e-14, 50), tol(-1.0, 0.0, 50), tol(nan, 1.0, 50), tol(1.0, nan, 50)] {
        assert_eq!([o(0.0, 1.0, 1.0, &bad), c(0.0, 1.0, 0.5, &bad), s(0.0, 1.0, 0.0, 0.0, &bad)], [Err(Error::Tolerance); 3]);
    }
    assert_eq!([o(0.0, 1.0, 1.0, &tol(0.0, 1.2e-14, 50)), c(0.0, 1.0, 0.5, &tol(0.0, 1.2e-14, 50)), s(0.0, 1.0, 0.0, 0.0, &tol(0.0, 1.2e-14, 50))], [Ok(()); 3]);
    for limit in [0, LIMIT_MAX + 1] {
        let bad = tol(1.0, 1.0, limit);
        assert_eq!([o(0.0, 1.0, 1.0, &bad), c(0.0, 1.0, 0.5, &bad), s(0.0, 1.0, 0.0, 0.0, &bad), r(0.0, 1.0, 1.0, limit, 50)], [Err(Error::BadLimit); 4]);
    }
    assert_eq!([o(0.0, 1.0, 1.0, &tol(1.0, 1.0, 1)), c(0.0, 1.0, 0.5, &tol(1.0, 1.0, LIMIT_MAX)), s(0.0, 1.0, 0.0, 0.0, &tol(1.0, 1.0, 1))], [Ok(()), Ok(()), Err(Error::BadLimit)]);
    for (a, b) in [(nan, 1.0), (0.0, nan), (0.0, inf), (-inf, 1.0)] {
        assert_eq!([o(a, b, 1.0, &ok), c(a, b, 0.5, &ok), s(a, b, 0.0, 0.0, &ok)], [Err(Error::Bound); 3]);
    }
    assert_eq!([r(nan, 1.0, 1.0, 50, 50), r(inf, 1.0, 1.0, 50, 50)], [Err(Error::Bound); 2]);
    assert_eq!([r(0.0, 1.0, 0.0, 50, 50), r(0.0, 1.0, nan, 50, 50)], [Err(Error::Tolerance); 2]);
    assert_eq!([r(0.0, 1.0, 1.0, 50, 2), r(0.0, 1.0, 1.0, 50, LIMIT_MAX + 1), r(0.0, 1.0, 1.0, 50, 3)], [Err(Error::BadLimit), Err(Error::BadLimit), Ok(())]);
    assert_eq!([o(0.0, 1.0, nan, &ok), o(0.0, 1.0, inf, &ok), o(-2.0, 1.0, PHASE_MAX, &ok), o(0.0, 0.0, inf, &ok)], [Err(Error::Omega); 4]);
    assert_eq!(o(-1.0, 1.0, PHASE_MAX, &ok), Ok(()));
    // the last: a cycle isn't finite
    assert_eq!([r(0.0, nan, 1.0, 50, 50), r(0.0, inf, 1.0, 50, 50), r(-2f64.powi(51), 1.0, 1.0, 50, 50), r(1e308, 1e-307, 1.0, 50, 50), r(0.0, 1e-308, 1.0, 50, 50)], [Err(Error::Omega); 5]);
    assert_eq!([c(0.0, 1.0, 0.0, &ok), c(0.0, 1.0, 1.0, &ok), c(0.0, 1.0, nan, &ok), c(0.0, 1.0, inf, &ok), c(1.0, 1.0, 1.0, &ok)], [Err(Error::Pole); 5]);
    for bad in [-1.0, -1.5, nan, inf] {
        assert_eq!([s(0.0, 1.0, bad, 0.0, &ok), s(0.0, 1.0, 0.0, bad, &ok)], [Err(Error::Exponent); 2]);
    }
}

/// `cancel` is asked before every rule, and an error of f comes back.
#[test]
fn stops() {
    let f = |x: f64| Ok::<f64, u8>((x - 0.3).abs().sqrt() / (1.0 + x * x));
    let o = tol(1e-9, 0.0, 30);
    let calls = Cell::new(0u32);
    let last = Cell::new(u32::MAX);
    let cancel = || {
        calls.set(calls.get() + 1);
        calls.get() > last.get()
    };
    let run = |kind: usize, f: &dyn Fn(f64) -> Result<f64, u8>| -> Result<(u64, usize), Error<u8>> {
        calls.set(0);
        match kind {
            0 => qawo(f, 0.0, 1.0, 9.0, Trig::Cos, &o, &cancel).map(|r| (r.neval, r.last())),
            1 => qawc(f, 0.0, 1.0, 0.6, &o, &cancel).map(|r| (r.neval, r.last())),
            2 => qaws(f, 0.0, 1.0, 0.5, 0.5, Log::Both, &o, &cancel).map(|r| (r.neval, r.last())),
            _ => qawf(f, Ray::Above(0.0), 2.0, Trig::Sin, &fo(1e-6), &cancel).map(|r| (r.neval, r.rslst.len())),
        }
    };
    for kind in 0..4 {
        last.set(u32::MAX);
        let count = Cell::new(0u64);
        let (neval, n) = run(kind, &|x| { count.set(count.get() + 1); f(x) }).unwrap();
        assert_eq!(neval, count.get());
        let rules = calls.get();
        // the number of rules: 2 last - 1, and 2 last - 2 for QAWS, which starts with two pieces
        match kind {
            0 | 1 => assert_eq!(rules as usize, 2 * n - 1),
            2 => assert_eq!(rules as usize, 2 * n - 2),
            _ => assert!(rules as usize >= n),
        }
        assert!(neval >= 15 * rules as u64 && neval <= 25 * rules as u64 && rules > 4);
        for k in 0..rules {
            last.set(k);
            assert_eq!(run(kind, &f), Err(Error::Cancelled));
        }
        last.set(u32::MAX);
        for k in [1, neval / 2, neval] {
            count.set(0);
            assert_eq!(run(kind, &|x| { count.set(count.get() + 1); if count.get() == k { Err(9) } else { f(x) } }), Err(Error::Integrand(9)));
        }
    }
}

/// What no rule sees can't be found: SPEC.md, "What is not proved".
#[test]
fn a_spike_is_missed() {
    let r = qawo(|x: f64| R::Ok(if (x - 0.3).abs() < 1e-4 { 1.0 } else { 0.0 }), 0.0, 1.0, 5.0, Trig::Cos, &std(), &never).unwrap();
    assert!(r.value == 0.0 && r.abserr == 0.0 && r.status == Status::Converged);
}

/// The examples of SPEC.md, "What is not proved": `Converged`, with an error above `abserr` and the tolerance.
#[test]
fn limits_of_the_rules() {
    let lost = |value: f64, abserr: f64, status, exact: f64, least: f64| {
        assert_eq!(status, Status::Converged);
        assert!((value - exact).abs() > least && (value - exact).abs() > abserr, "{value:e} {abserr:e} {exact:e}");
    };
    let integral = |r: Integral, exact, least| lost(r.value, r.abserr, r.status, exact, least);
    // rounding errors: the relative error is 4e-16, abserr 0
    let r = qawc(|x: f64| R::Ok(x.powi(8)), 4.590375086966668, 7.4688323737158795, 6.782883839118526, &tol(1e-10, 0.0, 200), &never).unwrap();
    near(r.value, 6311154.4618922809, 1e-14 * 6.3e6);
    assert!(r.status == Status::Converged && r.abserr < 1e-10);
    // a relative tolerance that comes to 1.2e-8
    integral(qawo(|x: f64| R::Ok(x.sqrt()), 0.0, 1.0, 83299.36954614599, Trig::Sin, &tol(0.0, 1e-3, 200), &never).unwrap(), 1.2021190736268628e-5, 2e-8);
    // kinks
    let kink = |q: f64| move |x: f64| R::Ok((x - q).abs());
    integral(qawc(kink(1.3639235446344053), -1.1109739239340355, 1.9244964124597248, 0.7991323058583202, &tol(1e-10, 0.0, 200), &never).unwrap(), -2.991869304310184, 7e-6);
    integral(qaws(kink(0.4995579881966261), 0.0, 1.0, 0.5, -0.0921104029682861, Log::None, &tol(1e-10, 0.0, 200), &never).unwrap(), 0.1893378217687693, 1e-7);
    integral(qawo(kink(0.37108361241525306), 0.0, 1.8065392092778607, 1610.3933655999645, Trig::Sin, &std(), &never).unwrap(), -0.00065454147200244446, 4e-7);
    // a second bump away from the end
    let ray = |f: fn(f64) -> R, w, t| qawf(f, Ray::Above(0.0), w, t, &FourierOptions::default(), &never).unwrap();
    let r = ray(|x| Ok((-x).exp() + (-(x - 38.67) * (x - 38.67)).exp()), 1.81, Trig::Cos);
    lost(r.value, r.abserr, r.status, 0.7331388114089371, 0.49);
    // no integral at all: the epsilon algorithm sums the cycles as Abel does, p/(p^2 + 1) for e^(-px) cos x also at p = -0.1
    let r = ray(|x| Ok(x * x), 1.0, Trig::Sin);
    near(r.value, -2.0, 1e-10);
    assert_eq!(r.status, Status::Converged);
}

/// Cycles that grow like e^x: f has not begun yet, or the integral doesn't exist. The epsilon algorithm gives these a limit too,
/// that of the geometric series (SciPy 1.18.1 for the four: -2.9e-18, -7.0e-20, 1.9e-46 and -0.0990099, without a warning).
#[test]
fn rising_cycles_have_no_limit() {
    let ray = |f: &dyn Fn(f64) -> f64, w| qawf(|x: f64| R::Ok(f(x)), Ray::Above(0.0), w, Trig::Cos, &FourierOptions::default(), &never).unwrap();
    for (c, s, w) in [(40.0_f64, 1.0_f64, 0.7_f64), (39.3, 0.9, 0.7), (100.0, 1.0, 1.5)] {
        let r = ray(&|x| (-(x - c).abs() / s).exp(), w);
        let exact = s * (2.0 * (w * c).cos() - (-c / s).exp()) / (1.0 + w * w * s * s);
        assert!(r.status == Status::Converged && (r.value - exact).abs() < 1.49e-8, "{c} {s} {w}: {} {exact}", r.value);
    }
    let r = ray(&|x| (x / 10.0).exp(), 1.0);
    assert!(r.status != Status::Converged, "{} {} {:?}", r.value, r.abserr, r.status);
}
