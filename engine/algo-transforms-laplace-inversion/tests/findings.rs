//! Inputs that once gave a wrong value with a status that claims success, and other faults found in review.
//! Truths: tests/values/mod.rs (closed forms in 50 digits, check/gen_values.py).
#[allow(dead_code)]
mod values;
use quad_laplace_inversion::*;
use std::cell::Cell;
use values::*;

const ORIGIN: [C64; 1] = [C64::ZERO];
fn r(x: f64) -> C64 {
    C64::from(x)
}
fn listed(singularities: &[C64], tol: f64) -> Options<'_> {
    Options { singularities, abs_tol: tol, rel_tol: tol, ..Options::default() }
}
fn claims(s: Status) -> bool {
    matches!(s, Status::Converged | Status::SingleMethod | Status::Unverified)
}
/// Right, or no claim. Gives the claim.
fn honest(v: &Inversion, want: f64, tol: f64, what: &str) -> bool {
    let d = (v.values[0].re - want).abs();
    let c = claims(v.status[0]);
    assert!(!c || d <= 5.0 * v.errors[0].max(tol * want.abs().max(1.0)), "{what}: {v:?}, want {want:e}");
    c
}
/// exp(-c/s)/s
fn essential(c: f64) -> impl Fn(C64) -> C64 {
    move |s| (r(-c) / s).exp() / s
}
/// residue/(s-p) + conjugate
fn pair(s: C64, p: C64, a: f64) -> C64 {
    ((s - p).recip() + (s - p.conj()).recip()).scale(a)
}

#[test]
fn essential_singularities() {
    // f = J0(2 sqrt(ct)): it oscillates, and nothing off the real axis is there to be listed
    for tol in [1e-2, 1e-4, 1e-8] {
        let o = listed(&ORIGIN, tol);
        for (c, t, want) in [(1.0, 100.0, J0_100), (1.0, 200.0, J0_200), (20.0, 500.0, J0_10000), (1.0, 1e4, J0_10000)] {
            let f = essential(c);
            assert!(!honest(&dehoog(&mut |s| f(s), &[t], &o).unwrap(), want, tol, "dehoog"));
            assert!(!honest(&dehoog(&mut |s| f(s), &[t, 7.0 * t], &o).unwrap(), want, tol, "dehoog, two times"));
            honest(&euler(&mut |s| f(s), &[t], &o).unwrap(), want, tol, "euler");
            honest(&weeks_search(&mut |s| f(s), t, &o).unwrap().inversion(&[t], &o).unwrap(), want, tol, "weeks");
            let mut real = |s: f64| (-c / s).exp() / s;
            assert!(!honest(&invert_real_axis(&mut real, &[t], &o).unwrap(), want, tol, "real axis"));
            honest(&invert(&mut |s| f(s), &[t], &o).unwrap(), want, tol, "invert");
        }
        let f = essential(20.0);
        let v = euler(&mut |s| f(s), &[500.0], &o).unwrap();
        assert_eq!((v.errors[0], v.status[0]), (f64::INFINITY, Status::ToleranceNotMet)); // |F| rises by far more than 100
        // an infinite target does not make that a success
        let v = euler(&mut |s| f(s).scale(1e20), &[500.0], &Options { rel_tol: 1e300, ..o }).unwrap();
        assert!(v.values[0].abs() > 1e10 && v.status[0] == Status::ToleranceNotMet, "{v:?}");
        // F underflows at every node: 0 is not an answer
        let f = essential(1e6);
        for v in [euler(&mut |s| f(s), &[1.0], &o), dehoog(&mut |s| f(s), &[1.0], &o), weeks_search(&mut |s| f(s), 1.0, &o).and_then(|w| w.inversion(&[1.0], &o))] {
            assert!(!claims(v.unwrap().status[0]));
        }
    }
    // |F| still rises at the end of the long series of `invert`: that is in the estimate
    let f = essential(1.0);
    let v = invert(&mut |s| f(s), &[2e4], &listed(&ORIGIN, 1e-8)).unwrap();
    assert!(v.status[0] == Status::ToleranceNotMet && v.errors[0] > 1e3, "{v:?}");
    // and an easy one still converges
    let (f, o) = (essential(1.0), listed(&ORIGIN, 1e-8));
    for v in [dehoog(&mut |s| f(s), &[1.0], &o), euler(&mut |s| f(s), &[1.0], &o)] {
        let v = v.unwrap();
        assert!((v.values[0].re - 0.22389077914123566).abs() < 1e-8 && v.status[0] == Status::Unverified); // J0(2), DLMF 10
    }
}

#[test]
fn growing_f() {
    // f = I0(2 sqrt t): the aliases f(3t), f(t + 2T) are far larger than f(t)
    let o = listed(&ORIGIN, 1e-8);
    let mut f = |s: C64| s.recip().exp() / s;
    let d = dehoog(&mut f, &[100.0], &o).unwrap();
    assert!(d.status[0] == Status::ToleranceNotMet && d.errors[0] > 0.5 * (d.values[0].re - I0_100).abs());
    let v = invert(&mut f, &[100.0], &o).unwrap();
    assert!((v.values[0].re - I0_100).abs() < 1e-8 * I0_100 && v.status[0] == Status::SingleMethod, "{v:?}");
}

#[test]
fn poles_left_of_the_contour() {
    use ContourKind::*;
    let double = c64(-1.0, 5.0);
    let three = [C64::ZERO, double, double.conj()];
    let mut f = |s: C64| {
        let (a, b) = ((s - double).recip(), (s - double.conj()).recip());
        s.recip() + a * a + b * b
    };
    for contour in [Cotangent, FixedTalbot] {
        for n in [None, Some(16)] {
            let v = talbot(&mut f, &[16.5], &Options { contour, n, ..listed(&three, 1e-8) }).unwrap();
            assert_eq!(v.status[0], Status::SingularityOutside { index: 1 }, "{v:?}");
        }
    }
    assert!(honest(&invert(&mut f, &[16.5], &listed(&three, 1e-8)).unwrap(), POLES_16, 1e-8, "invert"));
    // e^(-t/10) + 100 e^(-17t) cos(60t)
    let burst = c64(-17.0, 60.0);
    let list = [r(-0.1), burst, burst.conj()];
    let o = Options { abscissa: Some(0.0), ..listed(&list, 1e-8) };
    let mut f = |s: C64| (s - list[0]).recip() + pair(s, burst, 50.0);
    for contour in [Cotangent, FixedTalbot] {
        assert_eq!(talbot(&mut f, &[1.0], &Options { contour, ..o }).unwrap().status[0], Status::SingularityOutside { index: 1 });
    }
    let v = invert(&mut f, &[1.0], &o).unwrap();
    assert!((v.values[0].re - BURST_1).abs() < 1e-9, "{v:?}");
    // at t = 3 the pole is damped by e^-51, but its order and residue are not known: ignored, so not `Converged`
    for n in [None, Some(32)] {
        let v = talbot(&mut f, &[3.0], &Options { n, ..o }).unwrap();
        assert!(v.status[0] == Status::Unverified && (v.values[0].re - (-0.3f64).exp()).abs() < 1e-8, "{v:?}");
    }
    // enclosed by N = 64 only: 68 and 72 are used too, for the estimate
    let far = [c64(0.0, 20.0), c64(0.0, -20.0)];
    let v = talbot(&mut |s| pair(s, far[0], 0.5), &[1.0], &listed(&far, 1e-8)).unwrap();
    assert!((v.values[0].re - 20f64.cos()).abs() < v.errors[0] && v.status[0] == Status::ToleranceNotMet, "{v:?}");
    assert_eq!(v.evaluations, 32 + 34 + 36);
}

#[test]
fn weeks_and_listed_poles() {
    // a 50 Hz cosine
    let w = 100.0 * std::f64::consts::PI;
    let list = [c64(0.0, w), c64(0.0, -w)];
    let o = listed(&list, 1e-3);
    let mut f = |s: C64| s / (s * s + r(w * w));
    let v = weeks_search(&mut f, 1.001, &o).unwrap().inversion(&[1.001], &o).unwrap();
    assert_eq!(v.status[0], Status::SingularityOutside { index: 0 });
    assert!(v.errors[0] > 0.5 * HZ50);
    // listed for `inversion` only
    let none = Options { singularities: &[], ..o };
    let e = weeks_expand(&mut f, 1.0, 100.0, &none).unwrap();
    assert_eq!(e.inversion(&[1.001], &o).unwrap().status[0], Status::SingularityOutside { index: 0 });
    // seen: N ln|w| = 32 ln|(i - 3/2)/(i + 1/2)|
    let one = [C64::I, -C64::I];
    let v = weeks_expand(&mut |s| (s * s + C64::ONE).recip(), 0.5, 1.0, &listed(&one, 1e-5)).unwrap();
    assert_eq!(v.inversion(&[1.0], &listed(&one, 1e-5)).unwrap().status[0], Status::Unverified);
    assert!((v.eval(1.0).0.re - 1f64.sin()).abs() < 1e-6);
}

#[test]
fn callbacks_are_only_sampled() {
    let o = Options::default();
    // a pulse on (2, 2.1): hit or not, no rule may claim it
    let v = forward(&mut |t| r(if t > 2.0 && t < 2.1 { 1.0 } else { 0.0 }), &[C64::ONE], &o).unwrap();
    assert!(v.status[0] == Status::ToleranceNotMet && (v.values[0].re - PULSE).abs() < 0.002, "{v:?}");
    let v = forward(&mut |t| r((-((t - 5.0) / 0.01) * ((t - 5.0) / 0.01)).exp()), &[C64::ONE], &o).unwrap();
    assert_ne!(v.status[0], Status::Converged);
    let v = forward(&mut |t| r((147.0 * t).cos()), &[C64::ONE], &listed(&[], 1e-3)).unwrap();
    assert!((v.values[0].re - COS147).abs() < 1e-3, "{v:?}");
}

#[test]
fn gaver_false_agreement() {
    let v = invert_real_axis(&mut |s| (-(2.0 * s).sqrt()).exp(), &[0.165], &listed(&ORIGIN, 1e-3)).unwrap();
    assert!((v.values[0].re - HEAT).abs() < 1e-3 && v.status[0] == Status::Unverified, "{v:?}");
    let pole = [r(-1.0)];
    let o = Options { abscissa: Some(0.0), ..listed(&pole, 1e-4) };
    let v = invert_real_axis(&mut |s| 1.0 / ((s + 1.0) * (s + 1.0)), &[6.409], &o).unwrap();
    assert!((v.values[0].re - DAMPED).abs() < v.errors[0] && v.errors[0] < 2e-4, "{v:?}");
    // the estimate and the digits tell the same
    for acc in [Acceleration::Salzer, Acceleration::WynnRho] {
        let v = stehfest(&mut |s| (-(2.0 * s).sqrt()).exp(), &[0.165], acc, &listed(&ORIGIN, 1e-3)).unwrap();
        let digits = -(v.inversion.errors[0] / v.inversion.values[0].abs()).log10();
        assert!((digits - 0.5 - v.digits[0] as f64).abs() <= 0.51 && v.terms[0] > 4, "{v:?}");
    }
}

#[test]
fn unlisted_jumps() {
    let mut f = |s: C64| (-s).exp() / s;
    for (tol, times) in [(1e-3, [0.9425, 1.0425, 1.4625]), (1e-6, [1.065, 1.4625, 3.1825]), (1e-8, [1.15, 4.2075, 4.96])] {
        for t in times {
            let want = if t > 1.0 { 1.0 } else { 0.0 };
            for contour in [ContourKind::Cotangent, ContourKind::Hyperbola] {
                honest(&talbot(&mut f, &[t], &Options { contour, ..listed(&ORIGIN, tol) }).unwrap(), want, tol, "talbot");
            }
            honest(&euler(&mut f, &[t], &listed(&ORIGIN, tol)).unwrap(), want, tol, "euler");
            honest(&invert(&mut f, &[t], &listed(&ORIGIN, tol)).unwrap(), want, tol, "invert");
        }
    }
    // t before the jump: F grows along the contour, and its last terms are the error
    let v = talbot(&mut f, &[0.9425], &listed(&ORIGIN, 1e-3)).unwrap();
    assert!(v.status[0] == Status::ToleranceNotMet && v.errors[0] > v.values[0].abs());
}

#[test]
fn cancel_is_polled_without_evaluations() {
    let far = [c64(0.0, 1000.0), c64(0.0, -1000.0)];
    let polls = Cell::new(0);
    let later = || {
        polls.set(polls.get() + 1);
        polls.get() > 5
    };
    let o = Options { cancel: Some(&later), ..listed(&far, 1e-8) };
    for contour in [ContourKind::Cotangent, ContourKind::FixedTalbot] {
        polls.set(0);
        assert_eq!(talbot(&mut |s| s.recip(), &[1.0; 1000], &Options { contour, ..o }), Err(Error::Cancelled));
        assert_eq!(polls.get(), 6);
    }
    // one sample, many s
    polls.set(0);
    assert_eq!(forward_samples(&[1.0], &[C64::ONE], Tail::Constant, &[C64::ONE; 100], &o), Err(Error::Cancelled));
}

#[test]
fn rational_underflow() {
    // (1 + s + ... + s^256)/(s + 1)^20 from expanded coefficients
    let mut den = [0.0f64; 21];
    den[0] = 1.0;
    for _ in 0..20 {
        for k in (1..21).rev() {
            den[k] += den[k - 1];
        }
    }
    let (num, den): (Vec<C64>, Vec<C64>) = (vec![C64::ONE; 257], den.into_iter().map(r).collect());
    for a in [Rational::from_coefficients(&num, &den).unwrap(), Rational::from_poles(&num, C64::ONE, &[(r(-1.0), 20)]).unwrap()] {
        let (v, e) = a.eval(1.0);
        assert!((v.re / BIG_NUM - 1.0).abs() < 1e-14 && e < 1e-14 * BIG_NUM.abs(), "{v:?} {e:e}");
    }
    // e^-744 is subnormal: few digits are left, and the estimate says so
    let a = Rational::from_poles(&[r(1e300)], C64::ONE, &[(r(-1.0), 1)]).unwrap();
    let (v, e) = a.eval(744.0);
    assert!((v.re - E_744).abs() <= e && e < 100.0 * E_744, "{v:?} {e:e}");
    // t e^-t: the subnormal e^-t is multiplied by t, or is 0
    let a = Rational::from_poles(&[r(1e300)], C64::ONE, &[(r(-1.0), 2)]).unwrap();
    for (t, want) in [(744.0, TE_744), (746.0, TE_746)] {
        let (v, e) = a.eval(t);
        assert!((v.re - want).abs() <= e && e < 1000.0 * want, "{t} {v:?} {e:e} {want:e}");
    }
    // (1e-300 + 1e300 s)/s: the residue underflows beside the other coefficient; f = 1e-300
    let a = Rational::from_poles(&[r(1e-300), r(1e300)], C64::ONE, &[(C64::ZERO, 1)]).unwrap();
    let (v, e) = a.eval(1.0);
    assert!((v.re - 1e-300).abs() <= e, "{v:?} {e:e}");
    // 1e300 s^256/((s + 1)(s + 1/32)): p^256 underflows at the second pole, whose part is all that is left at t = 1200
    let mut num = vec![C64::ZERO; 257];
    num[256] = r(1e300);
    let a = Rational::from_poles(&num, C64::ONE, &[(r(-1.0), 1), (r(-1.0 / 32.0), 1)]).unwrap();
    let (v, e) = a.eval(1200.0);
    assert!((v.re - SMALL_POLE).abs() <= e, "{v:?} {e:e} {SMALL_POLE:e}");
}

#[test]
fn a_zero_of_f_at_the_first_node() {
    // de Hoog's fraction starts from F at the first node
    let node = Cell::new(None);
    let zeros = [r(-1.0), r(-2.0)];
    let o = listed(&zeros, 1e-8);
    let mut probe = |s: C64| {
        if node.get().is_none() {
            node.set(Some(s));
        }
        s.recip()
    };
    dehoog(&mut probe, &[1.0], &o).unwrap();
    let z = node.get().unwrap();
    let v = dehoog(&mut |s| (s - z) / ((s + C64::ONE) * (s + r(2.0))), &[1.0], &o).unwrap();
    assert!(v.values[0] == C64::ZERO && v.status[0] == Status::ToleranceNotMet && v.errors[0] > 1.0, "{v:?}");
}

#[test]
fn slow_and_fast_constants_in_limits() {
    for a in [1e-9, 1e12] {
        let list = [C64::ZERO, r(-a)];
        let mut f = |s: C64| r(a) / (s * (s + r(a)));
        let l = final_value(&mut f, 1.0, &listed(&list, 1e-8)).unwrap(); // f = 1 - e^(-at)
        assert!((l.value.re - 1.0).abs() < 1e-7 && l.status == Status::Unverified, "{l:?}");
        let mut f = |s: C64| (s + r(a)).recip();
        let l = initial_value(&mut f, 1.0, &listed(&list, 1e-8)).unwrap(); // f = e^(-at)
        assert!((l.value.re - 1.0).abs() < 1e-7 && l.status == Status::Unverified, "{l:?}");
    }
    // nothing listed: not verified
    assert_eq!(final_value(&mut |s| s.recip(), 1.0, &Options::default()).unwrap().status, Status::Unverified);
    let tiny = [r(-1e-300)];
    assert!(final_value(&mut |s| s.recip(), 1.0, &listed(&tiny, 1e-8)).is_err());
}

#[test]
fn no_success_beside_an_infinite_estimate() {
    let o = Options { rel_tol: 1e300, ..Options::default() };
    let v = talbot(&mut |s| s.recip().scale(1e290), &[1.0], &o).unwrap();
    assert!(v.status[0] != Status::Unverified || v.errors[0].is_finite());
    let v = euler(&mut |_| C64::ZERO, &[1.0], &Options { abs_tol: 1e300, singularities: &ORIGIN, ..o }).unwrap();
    assert_eq!((v.errors[0], v.status[0]), (f64::INFINITY, Status::ToleranceNotMet));
    let w = weeks_expand(&mut |_| C64::ZERO, 1.0, 1.0, &o).unwrap();
    assert_eq!(w.inversion(&[1.0], &o).unwrap().status[0], Status::ToleranceNotMet);
}

// Round 2 ------------------------------------------------------------------------------------------------------------

/// floor(t), t - floor(t), and +1, -1, +1, ... with jumps at the integers.
fn stair(s: C64) -> C64 {
    let e = (-s).exp();
    e / (s * (C64::ONE - e))
}
fn saw(s: C64) -> C64 {
    (s * s).recip() - stair(s)
}
fn square(s: C64) -> C64 {
    let e = (-s).exp();
    (C64::ONE - e) / (s * (C64::ONE + e))
}

#[test]
fn periodic_functions_with_jumps() {
    let truth: [fn(f64) -> f64; 3] = [f64::floor, |t| t - t.floor(), |t| if t % 2.0 < 1.0 { 1.0 } else { -1.0 }];
    // nothing listed, or the first pairs of poles only
    let some: Vec<C64> = std::iter::once(C64::ZERO)
        .chain((1..=3).flat_map(|k| [1.0, -1.0].map(|x| c64(0.0, x * k as f64 * std::f64::consts::PI))))
        .collect();
    // late: the harmonics that are missed lie above all nodes of the long series
    let (early, late) = ([3.3, 3.4, 3.65, 4.4, 2.7], [45.37, 55.4, 75.2, 100.37, 150.4, 220.7, 500.3]);
    let mut right = 0;
    for tol in [1e-5, 1e-8] {
        for list in [&[][..], &some] {
            for (f, want) in [stair, saw, square].into_iter().zip(truth) {
                // 3.3, 3.4, 3.65, 4.4 of the review, and a grid
                let grid = (0..100).map(|k| 1.13 + 0.197 * k as f64).filter(|t| (t - t.round()).abs() > 0.05);
                for t in early.into_iter().chain(if list.is_empty() { &late[..] } else { &[] }.iter().copied()).chain(grid) {
                    let v = invert(&mut |s| f(s), &[t], &listed(list, tol)).unwrap();
                    let claim = claims(v.status[0]) || v.status[0] == Status::Unverified;
                    let d = (v.values[0].re - want(t)).abs();
                    assert!(!claim || d <= 10.0 * v.errors[0].max(tol * want(t).max(1.0)), "t = {t}, {tol:e}: {v:?}");
                    right += claim as usize;
                }
            }
        }
        // the estimate shows the error, too
        let v = invert(&mut |s| stair(s), &[3.3], &listed(&[], tol)).unwrap();
        assert!(v.status[0] == Status::ToleranceNotMet && v.errors[0] > 0.01 * (v.values[0].re - 3.0).abs(), "{v:?}");
    }
    assert!(right < 60, "{right}");
    // as a complex f, whose poles all lie on one side
    let up = |s: C64| (C64::ONE - (c64(0.0, 0.5) - s).exp()).recip() / (s + C64::ONE);
    for t in [45.37, 150.4] {
        for f in [&up as &dyn Fn(C64) -> C64, &|s: C64| up(s.conj()).conj()] {
            let v = invert(&mut |s| f(s), &[t], &Options { real: false, ..listed(&[], 1e-5) }).unwrap();
            assert!(matches!(v.status[0], Status::ToleranceNotMet | Status::MethodsDisagree), "{v:?}");
        }
    }
    // seen only above all nodes of the sums (|Im s| t > 268 pi), and only on one side
    for side in [0.0, 1.0, -1.0] {
        let mut f = |s: C64| (s + C64::ONE).recip().scale(if s.im * side > 900.0 { 2.0 + s.im.sin() } else { 1.0 });
        let v = invert(&mut f, &[1.0], &Options { real: false, ..listed(&[], 1e-8) }).unwrap();
        assert_eq!(v.status[0], if side == 0.0 { Status::Unverified } else { Status::ToleranceNotMet }, "{v:?}");
        assert_eq!(v.errors[0].is_infinite(), side != 0.0);
    }
    // F that cannot be computed far up is no evidence: cosh(sqrt(s)/2)/(s cosh(sqrt s)), a plate heated from both sides
    let mut plate = |s: C64| {
        let (a, b) = (s.sqrt(), s.sqrt().scale(0.5));
        (b.exp() + (-b).exp()) / (s * (a.exp() + (-a).exp()))
    };
    let v = invert(&mut plate, &[0.001], &listed(&[], 1e-6)).unwrap();
    assert!(v.status[0] == Status::Unverified && v.values[0].re.abs() < 1e-6, "{v:?}");
    // at t < 1 all three are smooth up to t: f = 1 for the square wave. Talbot fails there: only the Fourier sums agree
    let v = invert(&mut |s| square(s), &[0.3], &listed(&[], 1e-5)).unwrap();
    assert!((v.values[0].re - 1.0).abs() < 1e-5 && v.status[0] == Status::SingleMethod, "{v:?}");
}

#[test]
fn interval_rules_that_agree_by_accident() {
    use ContourKind::*;
    let right = |v: &Inversion, k: usize, want: f64, tol: f64| {
        let d = (v.values[k].re - want).abs();
        assert!(!claims(v.status[k]) || d <= 10.0 * v.errors[k].max(tol), "{v:?}, want {want:e}");
    };
    // e^(-t/10) cos(wt), w = 7 and 2
    for (w, contour, times, k, want) in
        [(7.0, Hyperbola, &[1.0, 5.0, 10.0][..], 2, COS_7), (2.0, Parabola, &[2.0, 4.0], 0, COS_2)]
    {
        let list = [c64(-0.1, w), c64(-0.1, -w)];
        let mut f = |s: C64| pair(s, list[0], 0.5);
        let v = talbot_interval(&mut f, times, &Options { contour, ..listed(&list, 1e-2) }).unwrap();
        right(&v, k, want, 1e-2);
        assert_ne!(v.status[k], Status::Converged);
        // more nodes where the contour had to move right: a short window converges
        let v = talbot_interval(&mut f, &times[k..k + 1], &Options { contour, ..listed(&list, 1e-2) }).unwrap();
        right(&v, 0, want, 1e-2);
        assert!(w > 2.0 || v.status[0] == Status::Converged, "{v:?}");
    }
    // the contour moved right by 2, t = 4, tolerance 1e-8: n = ceil(1.4 (18.42 + 8)/(2 pi/3)) + 4 = 22, and 16 and 19
    let list = [c64(-0.1, 2.0), c64(-0.1, -2.0)];
    let v = talbot_interval(&mut |s| pair(s, list[0], 0.5), &[4.0], &Options { contour: Parabola, ..listed(&list, 1e-8) }).unwrap();
    assert_eq!(v.evaluations, 23 + 17 + 20);
    assert!((v.values[0].re - (-0.4f64).exp() * 8f64.cos()).abs() <= v.errors[0] && v.errors[0] < 1e-5, "{v:?}");
    // 1/(s+1)^12
    let mut f = |s: C64| (0..12).fold(C64::ONE, |x, _| x / (s + C64::ONE));
    let list = [r(-1.0)];
    for (tol, contour, times, want) in [(1e-3, Parabola, [4.1, 82.0], TWELVE), (1e-2, Hyperbola, [0.6, 30.0], 0.0)] {
        let v = talbot_interval(&mut f, &times, &Options { abscissa: Some(0.0), contour, ..listed(&list, tol) }).unwrap();
        right(&v, 0, want, tol);
        assert!(v.errors[0] > 0.1 * v.values[0].abs());
    }
    // n = 4: the second rule once was the same rule, and the estimate rounding only
    for contour in [Parabola, Hyperbola] {
        let v = talbot_interval(&mut f, &[4.1, 82.0], &Options { n: Some(4), contour, ..listed(&list, 1e-3) }).unwrap();
        right(&v, 0, TWELVE, 1e-3);
    }
}

#[test]
fn products_of_huge_numbers_keep_their_digits() {
    // (1 + 2^-60) 2^970 times 1 + 2^-60: the last term 2^-120 is out of reach, 2^-59 is not
    let (big, e) = (2f64.powi(970), 2f64.powi(-60));
    let x = Dd { hi: big, lo: big * e } * Dd { hi: 1.0, lo: e };
    assert_eq!((x.hi, x.lo), (big, big * 2.0 * e));
    // a product of doubles is exact: (1 + 2^-52)^2 = 1 + 2^-51 + 2^-104, in both orders
    let u = 1.0 + f64::EPSILON;
    for x in [Dd::new(big * u) * Dd::new(u), Dd::new(u) * Dd::new(big * u)] {
        assert_eq!((x.hi, x.lo), (big * (1.0 + 2.0 * f64::EPSILON), big * 2f64.powi(-104)));
    }
    // 1/((s + 1) (s - a)^8 (s - b)^8) with a near b: coefficients up to 1e300 cancel to noise far above f
    for (a, b, t, want) in [(-1e-13, -1.000001e-13, 1e13, RATIONAL_1E13), (-1e-8, -1.00000000001e-8, 1e8, RATIONAL_1E8)] {
        let q = Rational::from_poles(&[C64::ONE], C64::ONE, &[(r(-1.0), 1), (r(a), 8), (r(b), 8)]).unwrap();
        let v = q.inversion(&[t], &Options::default()).unwrap();
        assert!(v.status[0] == Status::ToleranceNotMet && (v.values[0].re - want).abs() <= v.errors[0], "{v:?}");
    }
}

#[test]
fn powers_near_minus_one() {
    for (a, tol, want) in [(0.999, 1e-3, GAMMA_001), (0.99, 1e-4, GAMMA_01), (0.98, 1e-4, GAMMA_02), (0.98, 1e-6, GAMMA_02)] {
        let v = forward(&mut |t| r(t.powf(-a)), &[C64::ONE], &Options { abs_tol: 0.0, rel_tol: tol, ..Options::default() }).unwrap();
        assert!((v.values[0].re - want).abs() <= v.errors[0], "{a}: {v:?} {want}");
        assert_eq!(v.status[0], if a == 0.98 && tol == 1e-4 { Status::Unverified } else { Status::ToleranceNotMet });
    }
    // 1/t has no transform; e^(-t) sin(1/t) and a function that is 0 near 0 have one
    let o = listed(&[], 1e-2);
    let v = forward(&mut |t| r(1.0 / t), &[C64::ONE], &o).unwrap();
    assert!(v.status[0] == Status::ToleranceNotMet && v.errors[0] > 1e10, "{v:?}");
    let v = forward(&mut |t| r(if t < 1e-3 { 0.0 } else { t }), &[C64::ONE], &o).unwrap();
    assert!((v.values[0].re - 1.0).abs() < 1e-2 && v.status[0] == Status::Unverified, "{v:?}");
    // t/c is cut at e^(-633), but doubles end at 5e-324: 1/s = 1e-250 loses more, and says so
    let o = Options { abs_tol: 0.0, rel_tol: 1e-9, ..Options::default() };
    let v = forward(&mut |t| r(t.powf(-0.9)), &[r(1e250)], &o).unwrap();
    assert!((v.values[0].re - GAMMA_1E250).abs() <= v.errors[0] && v.status[0] == Status::ToleranceNotMet, "{v:?}");
}

/// K_1(x)/K_0(x), x > 0: both are int_0^inf e^(-x cosh u) cosh(nu u) du; trapezoidal rule.
fn k1_over_k0(x: f64) -> f64 {
    let (mut k0, mut k1) = (0.5 * (-x).exp(), 0.5 * (-x).exp());
    for j in 1.. {
        let c = (0.05 * j as f64).cosh();
        if x * c > 700.0 {
            break;
        }
        k0 += (-x * c).exp();
        k1 += (-x * c).exp() * c;
    }
    k1 / k0
}

#[test]
fn limits_reached_like_a_logarithm() {
    assert!((k1_over_k0(1.0) - K1_OVER_K0_1).abs() < 1e-14);
    let list = [C64::ZERO, r(-1.0)];
    // s F(s) as a function of x = s for s -> 0, or of x = 1/s for s -> infinity; the limit is 0
    let log = |x: f64| 1.0 / (1.0 + (1.0 + 1.0 / x).ln());
    let ys: [&dyn Fn(f64) -> f64; 8] = [
        &|x| x.sqrt() * k1_over_k0(x.sqrt()), // flow to a well with constant drawdown
        &log,
        // the logarithm hides below a part that falls faster, and s F(s) turns round
        &|x| log(x) - 30.0 * x / (1.0 + x),
        &|x| log(x) - 0.7 * x.sqrt() / (1.0 + x),
        &|x| 1.0 / (10.0 + (1.0 + 1.0 / x).ln()) - 0.7 * x.sqrt() / (1.0 + x),
        &|x| 1.0 / (10.0 + (1.0 + 1.0 / x).ln()) - 1.5 * x / (1.0 + x),
        &|x| log(x).sqrt(),
        &|x| x.powf(0.1) / (1.0 + x.powf(0.1)),
    ];
    for (k, y) in ys.iter().enumerate() {
        for tol in [3e-2, 1e-2, 5e-3, 3e-3, 2e-3, 1e-4, 1e-8] {
            for start in [1.0, 0.5, 0.01, 1e-10, 1e-190] {
                let o = listed(if k == 0 { &ORIGIN } else { &list }, tol);
                let a = final_value(&mut |s| r(y(s.re) / s.re), start, &o).unwrap();
                let b = initial_value(&mut |s| r(y(1.0 / s.re) / s.re), 1.0 / start, &o).unwrap();
                for l in [a, b] {
                    let right = l.value.abs() <= 3.0 * l.error.max(tol);
                    assert!(l.status == Status::ToleranceNotMet || (l.status == Status::Unverified && right), "{k} {tol} {start}: {l:?}");
                    assert!(k > 5 || start < 0.5 || l.status == Status::ToleranceNotMet, "{k} {tol} {start}: {l:?}");
                    assert!(l.value.is_finite());
                }
            }
        }
    }
}

#[test]
fn limits_that_turn_round_at_the_last_s() {
    // f + 0.604/sqrt(3.46 + ln) - 1.75 s^0.167 has its extremum near start * 2^-39
    let y = |x: f64| -0.6043967496995674 / (3.4594957525268772 + (1.0 + 1.0 / x).ln()).sqrt() + 1.751222227781696 * x.powf(0.16728580332594944) / (1.0 + x);
    let list = [C64::ZERO, r(-1.0)];
    for start in [0.0218, 0.01, 0.005, 0.04, 0.08] {
        for tol in [1e-3, 2e-4, 1e-4] {
            let l = final_value(&mut |s| r(y(s.re) / s.re), start, &listed(&list, tol)).unwrap();
            assert!(l.status == Status::ToleranceNotMet && l.evaluations == 40 && l.error > tol, "{l:?}"); // the limit is 0
        }
    }
}

#[test]
fn weeks_coefficients_that_fall_like_a_logarithm() {
    // F = 1/(s (1 + ln(1 + s))): f(1e-14) = 0.03, and the sum of |a_n| from N on is far more than that from N to 2N
    let list = [C64::ZERO, r(-1.0)];
    let mut f = |s: C64| (s * (C64::ONE + (s + C64::ONE).ln())).recip();
    for n in [32, 4096] {
        let o = Options { n: Some(n), ..listed(&list, 1e-2) };
        let v = weeks_expand(&mut f, 1.0, 1.0, &o).unwrap().inversion(&[1e-14], &o).unwrap();
        assert!(v.status[0] == Status::ToleranceNotMet && (v.values[0].re - SLOW_WEEKS).abs() < 2.0 * v.errors[0], "{v:?}");
    }
}

#[test]
fn weeks_far_too_late() {
    // e^(-t) at t = 1e120: the Laguerre functions overflow on the way; no estimate 0 beside NaN
    let o = Options { abscissa: Some(-1.0), ..Options::default() };
    let w = weeks_expand(&mut |s| (s + C64::ONE).recip(), -0.5, 1.0, &o).unwrap();
    let (v, e) = w.eval(1e120);
    assert!(v.is_finite() || e == f64::INFINITY, "{v:?} {e}");
    assert_eq!(w.inversion(&[1e120], &o).unwrap().status[0], Status::OutOfRange);
    let (v, e) = w.eval(1.0);
    assert!((v.re - (-1.0f64).exp()).abs() <= e && e < 1e-8);
}

// Round 4 ------------------------------------------------------------------------------------------------------------

type Inverter<'a> = &'a dyn Fn(&dyn Fn(C64) -> C64, f64, &Options) -> Inversion;

#[test]
fn a_list_does_not_show_hidden_oscillation() {
    // (1 + w e^(-c/s))/s, f = 1 + w J0(2 sqrt(ct)): 0 is the only singularity and it is listed, but the 1 hides that |F| rises
    let line: [Inverter; 6] = [
        &|f, t, o| euler(&mut |s| f(s), &[t], o).unwrap(),
        &|f, t, o| euler(&mut |s| f(s), &[t], &Options { n: Some(15), ..*o }).unwrap(),
        &|f, t, o| dehoog(&mut |s| f(s), &[t], o).unwrap(),
        &|f, t, o| weeks_search(&mut |s| f(s), t, o).unwrap().inversion(&[t], o).unwrap(),
        &|f, t, o| invert_real_axis(&mut |s| f(r(s)).re, &[t], o).unwrap(),
        &|f, t, o| stehfest(&mut |s| f(r(s)).re, &[t], Acceleration::WynnRho, o).unwrap().inversion,
    ];
    for x in HIDDEN.chunks(3) {
        let [c, t, truth] = [x[0], x[1], x[2]];
        for w in [1.0, 1e-2] {
            let f = |s: C64| (C64::ONE + (r(-c) / s).exp().scale(w)) / s;
            let want = 1.0 + w * (truth - 1.0);
            for tol in [1e-4, 1e-8] {
                let o = listed(&ORIGIN, tol);
                for (k, m) in line.iter().enumerate() {
                    assert_ne!(m(&f, t, &o).status[0], Status::Converged, "{k}: {c} {t} {w} {tol}");
                }
                let v = invert(&mut |s| f(s), &[t], &o).unwrap();
                assert!(v.status[0] != Status::Converged || (v.values[0].re - want).abs() <= 5.0 * v.errors[0].max(tol), "{v:?}");
                if c < 1e6 {
                    honest(&v, want, tol, "invert");
                }
            }
        }
    }
    // Talbot's terms overflow and the two Fourier sums agree on 1; |F| goes up and down far above their nodes
    let far = invert(&mut |s| (C64::ONE + (r(-2e6) / s).exp()) / s, &[1.0], &listed(&ORIGIN, 1e-8)).unwrap();
    assert_eq!((far.errors[0], far.status[0]), (f64::INFINITY, Status::ToleranceNotMet));
    // the same with a small part that oscillates: never more than `SingleMethod`
    let far = invert(&mut |s| (C64::ONE + (r(-2e6) / s).exp().scale(1e-2)) / s, &[1.0], &listed(&ORIGIN, 1e-8)).unwrap();
    assert_eq!(far.status[0], Status::SingleMethod);
}

#[test]
fn gaver_agrees_by_accident_for_smooth_f() {
    let power = |x: f64, k: f64| (0..=k as i32).fold(1.0, |p, _| p / x);
    let mut right = 0;
    let mut all = |f: &dyn Fn(f64) -> f64, t: f64, tol: f64, want: f64, o: &Options| {
        for acc in [Acceleration::Salzer, Acceleration::WynnRho] {
            right += honest(&stehfest(&mut |s| f(s), &[t], acc, o).unwrap().inversion, want, tol, "Gaver") as usize;
        }
        right += honest(&invert_real_axis(&mut |s| f(s), &[t], o).unwrap(), want, tol, "real axis") as usize;
    };
    let chain = [C64::ZERO, r(-1.0)];
    for x in CHAINS.chunks(4) {
        all(&|s| power(s + 1.0, x[0]) / s, x[1], x[2], x[3], &listed(&chain, x[2]));
    }
    for x in HUMPS.chunks(4) {
        let o = Options { abscissa: Some(0.0), ..listed(&chain[1..], x[2]) };
        all(&|s| power(s + 1.0, x[0]), x[1], x[2], x[3], &o);
    }
    // t e^(-t) is still claimed
    let o = listed(&chain[1..], 1e-2);
    all(&|s| power(s + 1.0, 1.0), 1.0, 1e-2, (-1f64).exp(), &o);
    assert!(right >= 3, "{right}");
}

#[test]
fn limits_are_never_confirmed() {
    // 1 + erfc(a/(2 sqrt t)), a near and a distant source: s F(s) is 1 to rounding for the first s; the limit is 2
    for list in [&[C64::ZERO][..], &[C64::ZERO, r(-1.0)]] {
        let l = final_value(&mut |s| (C64::ONE + s.sqrt().scale(-100.0).exp()) / s, 1.0, &listed(list, 1e-8)).unwrap();
        assert_eq!(l.status, Status::Unverified);
        let l = initial_value(&mut |s| (C64::ONE + s.recip().sqrt().scale(-100.0).exp()) / s, 1.0, &listed(list, 1e-8)).unwrap();
        assert_eq!(l.status, Status::Unverified);
        // started far enough it is right
        let l = final_value(&mut |s| (C64::ONE + s.sqrt().scale(-100.0).exp()) / s, 1e-24, &listed(list, 1e-8)).unwrap();
        assert!((l.value.re - 2.0).abs() < 1e-8 && l.status == Status::Unverified, "{l:?}");
    }
}

#[test]
fn cancel_is_polled_before_the_delay() {
    let polls = Cell::new(0);
    let later = || {
        polls.set(polls.get() + 1);
        polls.get() > 5
    };
    let o = Options { delay: 2.0, cancel: Some(&later), ..Options::default() };
    assert_eq!(invert_real_axis(&mut |s| 1.0 / s, &[1.0; 100], &o), Err(Error::Cancelled));
    assert_eq!(polls.get(), 6);
    polls.set(0);
    assert_eq!(invert(&mut |s| s.recip(), &[1.0; 100], &o), Err(Error::Cancelled));
    assert_eq!(polls.get(), 6);
}

#[test]
fn every_contour_must_enclose_the_poles() {
    // the finest contour just encloses -0.07 +- 12.45i, the two coarser ones do not, and agree on the value without that pair
    let (a, b) = (c64(-0.3, 0.93), c64(-0.07, 12.45));
    let list = [a, a.conj(), b, b.conj(), r(-0.13)];
    let mut f = |s: C64| pair(s, a, 0.19) + pair(s, b, 0.6) + (s - list[4]).recip().scale(0.24);
    let o = Options { contour: ContourKind::Parabola, abscissa: Some(0.0), n: Some(51), ..listed(&list, 1e-2) };
    let v = talbot_interval(&mut f, &[1.695, 3.615], &o).unwrap();
    assert_eq!(v.status[0], Status::SingularityOutside { index: 2 }, "{v:?}");
    assert!((v.values[0].re - BARELY).abs() > 0.5 && v.errors[0] < 1e-2); // the estimate does not see it
    let v = talbot_interval(&mut f, &[1.695, 3.615], &Options { n: Some(90), ..o }).unwrap();
    assert!((v.values[0].re - BARELY).abs() < 1e-3 && v.status[0] == Status::Unverified, "{v:?}");
    // one contour per time, n given: +-i at t = 20 needs N >= 62. 72, 68 and 64 enclose the pair; of 64, 60 and 56 only the first
    let two = [C64::I, -C64::I];
    for (n, status) in [(64, Status::SingularityOutside { index: 0 }), (72, Status::Converged)] {
        let v = talbot(&mut |s| (s * s + C64::ONE).recip(), &[20.0], &Options { n: Some(n), ..listed(&two, 10.0) }).unwrap();
        assert_eq!(v.status[0], status, "{n}: {v:?}");
    }
}

#[test]
fn a_pole_left_outside_is_not_confirmed() {
    use ContourKind::*;
    for x in LEFT_PAIRS.chunks(9) {
        let (p, m, t, tol, want) = (c64(x[2], x[3]), x[4] as usize, x[6], x[7], x[8]);
        let list = [C64::ZERO, p, p.conj()];
        let o = Options { abscissa: Some(x[5]), ..listed(&list[(1.0 - x[0]) as usize..], tol) };
        let power = |z: C64| (0..m).fold(C64::ONE, |w, _| w / z);
        let mut f = |s: C64| r(x[0]) / s + (power(s - p) + power(s - p.conj())).scale(x[1]);
        let mut all = vec![invert(&mut f, &[t], &o).unwrap(), talbot_interval(&mut f, &[t], &o).unwrap()];
        for contour in [Cotangent, FixedTalbot, Parabola, Hyperbola] {
            for n in [None, Some(12), Some(32)] {
                all.push(talbot(&mut f, &[t], &Options { contour, n, ..o }).unwrap());
            }
        }
        for v in &all {
            let right = (v.values[0].re - want).abs() <= 5.0 * v.errors[0].max(tol * want.abs().max(1.0));
            assert!(right || v.status[0] != Status::Converged, "{x:?}: {v:?}");
        }
        if x[3].abs() * t < 40.0 {
            // an N <= 64 encloses the pair, and with the pair inside the value is right
            assert!(all[0].status[0] == Status::Converged && all[2].status[0] == Status::Converged, "{x:?}: {all:?}");
        } else {
            assert!(all[0].status[0] != Status::Converged && all[2].status[0] != Status::Converged, "{x:?}: {all:?}");
        }
    }
    // order 13: the long series of `invert` reaches |Im p| t = 376 and finds what the short sums miss; a delay changes nothing
    let x = &LEFT_PAIRS[45..54];
    let p = c64(x[2], x[3]);
    let list = [C64::ZERO, p, p.conj()];
    let mut f = |s: C64| s.recip() + (0..13).fold(C64::ONE, |w, _| w / (s - p)) + (0..13).fold(C64::ONE, |w, _| w / (s - p.conj()));
    for delay in [0.0, 1.0, 1000.0] {
        let v = invert(&mut f, &[x[6] + delay], &Options { delay, ..listed(&list, 1e-8) }).unwrap();
        assert!((v.values[0].re - x[8]).abs() < 2e-8 && v.status[0] != Status::Converged, "{v:?}");
    }
    // here the contour encloses the pair at the shifted time
    let x = &LEFT_PAIRS[135..];
    let p = c64(x[2], x[3]);
    let list = [C64::ZERO, p, p.conj()];
    let mut f = |s: C64| s.recip() + (0..20).fold(C64::ONE, |w, _| w / (s - p)) + (0..20).fold(C64::ONE, |w, _| w / (s - p.conj()));
    let v = invert(&mut f, &[x[6] + 1000.0], &Options { delay: 1000.0, ..listed(&list, 1e-6) }).unwrap();
    assert!((v.values[0].re - x[8]).abs() < 1e-6 && v.status[0] == Status::Converged, "{v:?}");
}

#[test]
fn cuts_belong_inside_the_contour() {
    // J0: 1/(sqrt(s - i) sqrt(s + i)) has its cuts to the left, those of 1/sqrt(s^2 + 1) go up and down across every contour
    let list = [C64::I, -C64::I];
    let mut inside = |s: C64| ((s - C64::I).sqrt() * (s + C64::I).sqrt()).recip();
    for contour in [ContourKind::Cotangent, ContourKind::Parabola] {
        let v = talbot(&mut inside, &[10.0], &Options { contour, ..listed(&list, 1e-3) }).unwrap();
        assert!((v.values[0].re - J0_10).abs() < 1e-3 && v.status[0] == Status::Converged, "{v:?}");
    }
    // the methods with nodes right of the abscissa only take both
    let v = euler(&mut |s| (s * s + C64::ONE).sqrt().recip(), &[10.0], &listed(&list, 1e-3)).unwrap();
    assert!((v.values[0].re - J0_10).abs() < 1e-3 && v.status[0] == Status::Unverified, "{v:?}");
}

#[test]
fn samples_do_not_underflow_silently() {
    let o = Options { abs_tol: 0.0, ..Options::default() };
    let run = |t: &[f64], v: [f64; 2], tail, s: f64| forward_samples(t, &v.map(r)[..t.len()], tail, &[r(s)], &o).unwrap();
    for (t, v, tail, s, want) in [
        (&[0.0, 1e200][..], [1e-130; 2], Tail::None, 1.0, 1e-130),
        (&[0.0, 1e200], [1e-130; 2], Tail::Constant, 1.0, 1e-130),
        (&[0.0, 1e300], [1e-20; 2], Tail::None, 1e5, 1e-25),
        (&[0.0, 1e300], [1e-20; 2], Tail::Constant, 1e5, 1e-25),
        // 1/(l s^2), and e^(-690)
        (&[0.0, 1e200], [0.0, 1.0], Tail::None, 1.0, 1e-200),
        (&[6.9e202], [1e-200, 0.0], Tail::Constant, 1e-200, E_690),
    ] {
        let x = run(t, v, tail, s);
        assert!((x.values[0].re / want - 1.0).abs() < 1e-12 && x.errors[0] > 0.0, "{x:?}, want {want:e}");
    }
    // e^-1000 is no double: 0, but not `Converged`; the zero function is
    for (tail, v) in [(Tail::None, [1.0, 1.0]), (Tail::Constant, [0.0, 1.0])] {
        let x = run(&[1000.0, 1001.0], v, tail, 1.0);
        assert!(x.values[0] == C64::ZERO && x.errors[0] > 0.0 && x.status[0] == Status::ToleranceNotMet, "{x:?}");
    }
    let x = run(&[0.0, 1.0], [0.0; 2], Tail::Constant, 1.0);
    assert_eq!((x.values[0], x.errors[0], x.status[0]), (C64::ZERO, 0.0, Status::Converged));
}

/// t^(m-1) cos t
fn hump(m: usize) -> impl Fn(C64) -> C64 {
    let half = (1..m).map(|k| k as f64).product::<f64>() / 2.0;
    move |s| (power(s - C64::I, m) + power(s + C64::I, m)).scale(half)
}
/// z^-m
fn power(z: C64, m: usize) -> C64 {
    (0..m).fold(C64::ONE, |x, _| x / z)
}

#[test]
fn two_rules_that_agree_beside_a_pole_near_the_contour() {
    use ContourKind::*;
    let list = [C64::I, -C64::I];
    for x in NEAR_CONTOUR.chunks(4) {
        let (m, t, tol, want) = (x[0] as usize, x[1], x[2], x[3]);
        // the same with `n` given, and with f and the tolerance scaled down
        for (contour, n) in [Cotangent, FixedTalbot, Parabola, Hyperbola].into_iter().flat_map(|c| [None, Some(20), Some(32)].map(|n| (c, n))) {
            for scale in [1.0, 1e-9] {
                let o = Options { contour, n, abs_tol: tol * scale, ..listed(&list, tol) };
                let v = talbot(&mut |s| hump(m)(s).scale(scale), &[t], &o).unwrap();
                let right = (v.values[0].re / scale - want).abs() <= tol * want.abs();
                assert!(right || v.status[0] != Status::Converged, "{contour:?} {n:?} {v:?}, want {want}");
                assert!(n.is_some() || contour == Cotangent && t > 20.0 || v.status[0] == Status::Converged, "{contour:?} {v:?}");
            }
        }
    }
}

#[test]
fn interval_rules_too_coarse_for_the_poles() {
    use ContourKind::*;
    let (two, pair) = ([C64::ZERO, r(-1.0)], [c64(-1.0, 1.0), c64(-1.0, -1.0)]);
    for (k, x) in COARSE_INTERVALS.chunks(6).enumerate() {
        let (m, tol, want) = (x[0] as usize, x[4], x[5]);
        let mut f = |s: C64| if k < 4 { s.recip() - power(s - two[1], m) } else { power(s - pair[0], m) + power(s - pair[1], m) };
        for (contour, n) in [Hyperbola, Parabola].into_iter().flat_map(|c| [None, Some(8), Some(9), Some(10), Some(11), Some(12)].map(|n| (c, n))) {
            let o = Options { contour, n, ..listed(if k < 4 { &two } else { &pair }, tol) };
            let v = talbot_interval(&mut f, &x[1..4], &o).unwrap();
            let right = (v.values[1].re - want).abs() <= tol;
            assert!(right || v.status[1] != Status::Converged, "{k} {contour:?} {n:?} {v:?}, want {want}");
            // B, C and the parabola: right, but not close enough together to say so
            let sure = contour == Hyperbola && (k < 2 || k == 4);
            assert!(n.is_some() || !sure || v.status[1] == Status::Converged, "{k} {contour:?} {v:?}");
        }
    }
    // three rules that agree within a coarse tolerance on a value far from the true one
    for x in HIGH_ORDER.chunks(8) {
        let (m, p, tol, want) = (x[0] as usize, c64(x[1], x[2]), x[6], x[7]);
        let top = (m - 1) as f64 / -p.re;
        // w/(the largest value of t^(m-1) e^(Re p t)/(m-1)!)
        let factor = x[3] * (-(1..m).fold(p.re * top, |s, k| s + (top / k as f64).ln())).exp();
        let root = r(factor.powf(-1.0 / m as f64));
        let list = [C64::ZERO, p, p.conj()];
        let mut f = |s: C64| s.recip() + power((s - p) * root, m) + power((s - p.conj()) * root, m);
        let v = talbot_interval(&mut f, &x[4..6], &Options { contour: Hyperbola, ..listed(&list, tol) }).unwrap();
        let right = (v.values[0].re - want).abs() <= tol * want.abs().max(1.0);
        assert!(right || v.status[0] != Status::Converged, "{v:?}, want {want}");
    }
}

#[test]
fn samples_near_a_zero_of_the_transform() {
    // f = t on [0, 1]: e^w = 1 + w makes its transform small, and what cancels must be in the estimate
    let s = [c64(2.0888430156130444, 7.461489285654255), c64(2.0888, 7.4615)];
    let o = Options { abs_tol: 0.0, rel_tol: 1e-12, ..Options::default() };
    let v = forward_samples(&[0.0, 1.0], &[C64::ZERO, C64::ONE], Tail::None, &s, &o).unwrap();
    // the same backwards: 1 - t with -s, times e^s
    let w = forward_samples(&[0.0, 1.0], &[C64::ONE, C64::ZERO], Tail::None, &s.map(|z| -z), &o).unwrap();
    for (k, want) in RAMP_NEAR_ZERO.into_iter().enumerate() {
        let want = c64(want.0, want.1);
        let d = (v.values[k] - want).abs();
        assert!(d <= v.errors[k] && v.errors[k] < 1e-14, "{v:?}");
        let (d, e) = ((w.values[k] * (-s[k]).exp() - want).abs(), w.errors[k] * (-s[k].re).exp());
        assert!(d <= e && e < 1e-14, "{w:?}");
    }
    assert_eq!(v.status, vec![Status::ToleranceNotMet; 2]);
}
