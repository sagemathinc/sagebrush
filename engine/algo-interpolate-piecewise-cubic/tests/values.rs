//! Every public function and every option against fixed numbers. `numbers` is written by check/fixed_numbers.py: exact rational arithmetic with the
//! definitions, each number rounded once. The published numbers (MathWorks' pages) are in tests/edge.rs.
mod numbers;
use numbers::*;
use pwcubic::*;
use Outside::*;

fn no() -> bool { false }
const SHARP: f64 = 2e-14;
/// Within tol of the wanted numbers, relative above 1; NaN where NaN is wanted.
fn near(got: &[f64], want: &[f64], tol: f64, what: &str) {
    assert_eq!(got.len(), want.len(), "{what}");
    for (i, (g, w)) in got.iter().zip(want).enumerate() {
        assert!((g - w).abs() <= tol * w.abs().max(1.0) || (g.is_nan() && w.is_nan()), "{what}, number {i}: {g:e} for {w:e}");
    }
}
fn samples(x: &[f64], y: &[f64]) -> Samples { Samples::new(x, y, y.len() / x.len(), XOrder::Strict, &no).unwrap() }
fn rule(name: &str, tie: f64) -> Slopes {
    match name {
        "pchip" => Slopes::Pchip,
        "akima" => Slopes::Akima { tie },
        "makima" => Slopes::Makima,
        "spline" => Slopes::Spline,
        "convolution" => Slopes::Convolution,
        _ => panic!("{name}"),
    }
}
fn outside(mode: &str) -> Option<Outside> {
    Some(match mode { "default" => return None, "extrap" => Extrapolate, "nan" => Nan, "constant" => Constant(7.0), "clamp" => Clamp, "periodic" => Periodic, _ => panic!("{mode}") })
}
fn step(name: &str) -> Option<Step> {
    Some(match name { "nearest" => Step::Nearest, "nearestdown" => Step::NearestDown, "next" => Step::Next, "previous" => Step::Previous, _ => return None })
}

/// slopes, interpolate, hermite, eval (orders 0 to 3), derivative, antiderivative, integrate, coefs, from_coefs, roots.
#[test]
fn curves() {
    for (i, c) in CURVES.iter().enumerate() {
        let name = |s: &str| format!("curve {i}, {}, {s}", c.rule);
        let s = samples(c.x, c.y);
        let p = if c.rule == "hermite" {
            Pp::hermite(&s, c.slopes, &no).unwrap()
        } else {
            let r = rule(c.rule, c.tie);
            near(&slopes(&s, &r, &no).unwrap(), c.slopes, SHARP, &name("slopes"));
            Pp::interpolate(&s, &r, NanY::Error, &no).unwrap()
        };
        assert_eq!((p.breaks(), p.degree(), p.columns()), (c.x, 3, 1));
        // (the terms outside are far larger than 1 in places: relative to the largest of the row)
        let far = |w: &[f64]| SHARP * w.iter().fold(1.0, |m: f64, v| m.max(v.abs()));
        for (nu, w) in c.v.iter().enumerate() {
            for (j, (g, w1)) in p.eval(c.q, nu, Extrapolate, &no).unwrap().iter().zip(*w).enumerate() {
                let tol = if j < 6 { 1e-13 * w1.abs().max(1.0) } else { far(&w[6..]) };
                assert!((g - w1).abs() <= tol, "{}: {g:e} for {w1:e}", name(&format!("derivative {nu} at {}", c.q[j])));
            }
            assert_eq!(p.derivative(nu, &no).unwrap().eval(c.q, 0, Extrapolate, &no).unwrap(), p.eval(c.q, nu, Extrapolate, &no).unwrap());
        }
        for &(a, b, w) in c.integrals {
            near(&p.integrate(a, b, Extrapolate, &no).unwrap(), &[w], 1e-13, &name("integral"));
        }
        let a = p.antiderivative(&no).unwrap();
        assert_eq!(a.degree(), 4);
        near(&a.eval(c.q, 0, Extrapolate, &no).unwrap(), c.primitive, 1e-13, &name("antiderivative"));
        near(&p.coefs(), c.coefs, SHARP * c.coefs.iter().fold(1.0, |m: f64, v| m.max(v.abs())), &name("coefs"));
        let back = Pp::from_coefs(c.x, c.coefs, 3, 1, &no).unwrap();
        near(&back.eval(&c.q[6..], 0, Nan, &no).unwrap(), &c.v[0][6..], 1e-12, &name("from_coefs"));
        for (v, w) in c.roots {
            let r = p.roots(0, v, true, true, &no).unwrap();
            let at: Vec<f64> = r.iter().map(|r| if let Root::Point(x) = r { *x } else { panic!("{r:?}") }).collect();
            assert_eq!(at.len(), w.len(), "{}: {at:?}", name("roots"));
            assert!(at.iter().zip(w).all(|(x, (z, tol))| (x - z).abs() <= *tol), "{}: {at:?} for {w:?}", name("roots"));
            let inside: Vec<f64> = w.iter().map(|w| w.0).filter(|x| (c.x[0]..=c.x[c.x.len() - 1]).contains(x)).collect();
            assert_eq!(p.roots(0, v, false, true, &no).unwrap().len(), inside.len(), "{}", name("roots inside"));
        }
    }
}

/// interp1 with every method and every mode outside, and step_index: points in any order, two columns.
#[test]
fn interp1_tables() {
    for (i, t) in TABLES.iter().enumerate() {
        let n = t.x.len();
        assert_eq!(t.rows.len(), 60);
        for &(m, mode, want) in t.rows {
            let method = match m {
                "linear" => Method::Linear,
                "pchip" => Method::Pchip,
                "cubic" => Method::Cubic,
                "makima" => Method::Makima,
                "akima" => Method::Akima,
                "spline" => Method::Spline,
                s => Method::Step(step(s).unwrap()),
            };
            for nan in [NanY::Error, NanY::Omit, NanY::Propagate] {
                near(&interp1(t.x, t.y, 2, t.q, method, outside(mode), nan, &no).unwrap(), want, 1e-12, &format!("table {i}, {m}, {mode}"));
            }
            if let (Some(how), Some(o)) = (step(m), outside(mode)) {
                let at = step_index(t.x, t.q, how, o, &no).unwrap();
                for (j, k) in at.iter().enumerate() {
                    let out = !(-1.0..=1.5).contains(&t.q[j]) && i == 1 || !(0.0..=6.0).contains(&t.q[j]) && i == 0;
                    match k {
                        Some(k) => assert_eq!([t.y[*k], t.y[n + k]], [want[j], want[t.q.len() + j]], "{m} {mode} {j}"),
                        None => assert!(out && (want[j].is_nan() || o == Constant(7.0)), "{m} {mode} {j}"),
                    }
                }
            }
        }
    }
}

/// A missing value: dropped, or spread to the pieces that depend on it.
#[test]
fn missing_values() {
    let (x, y, q) = HOLE;
    let s = samples(x, y);
    for &(m, how, want) in HOLES {
        let nan = if how == "omit" { NanY::Omit } else { NanY::Propagate };
        let p = Pp::interpolate(&s, &rule(m, AKIMA_TIE), nan, &no).unwrap();
        near(&p.eval(q, 0, Extrapolate, &no).unwrap(), want, SHARP * 10.0, &format!("{m} {how}"));
        assert_eq!(p.breaks().len(), if how == "omit" { 9 } else { 10 });
        assert_eq!(Pp::interpolate(&s, &rule(m, AKIMA_TIE), NanY::Error, &no).unwrap_err(), Error::BadY(0, 4));
    }
}

/// Integrals and derivatives by the mode outside.
#[test]
fn modes_outside() {
    let c = &CURVES[0];
    let p = Pp::interpolate(&samples(c.x, c.y), &Slopes::Pchip, NanY::Error, &no).unwrap();
    for &(m, a, b, w) in MODES {
        near(&p.integrate(a, b, outside(m).unwrap(), &no).unwrap(), &[w], 1e-13, &format!("integral {m} {a} {b}"));
    }
    for &(m, nu, w) in SLOPES_OUTSIDE {
        near(&p.eval(&[-2.0, 7.5, 3.125, 20.0], nu, outside(m).unwrap(), &no).unwrap(), w, 1e-12, &format!("derivative {nu} {m}"));
    }
}

/// Samples: sorted, column after column; and a curve of two columns and another degree from its coefficients, by hand.
#[test]
fn samples_and_given_coefficients() {
    let s = Samples::new(&[3., 1., 2.], &[30., 10., 20., 6., 4., 5.], 2, XOrder::Sort, &no).unwrap();
    assert_eq!((s.x(), s.y(), s.columns()), (&[1., 2., 3.][..], &[10., 20., 30., 4., 5., 6.][..], 2));
    // s^2 + 2 s + 3, then 2 s^2 - 1; and 4 s, then 8 - s
    let c = [1., 2., 3., 2., 0., -1., 0., 4., 0., 0., -1., 8.];
    let p = Pp::from_coefs(&[0., 2., 3.], &c, 2, 2, &no).unwrap();
    assert_eq!((p.breaks(), p.degree(), p.columns(), p.coefs()), (&[0., 2., 3.][..], 2, 2, c.to_vec()));
    assert_eq!(p.eval(&[-1., 1., 2., 2.5, 3., 5.], 0, Extrapolate, &no).unwrap(), [2., 6., -1., -0.5, 1., 17., -4., 4., 8., 7.5, 7., 5.]);
    assert_eq!(p.eval(&[1., 2.5], 1, Nan, &no).unwrap(), [4., 2., 4., -1.]);
    near(&p.integrate(0., 3., Nan, &no).unwrap(), &[8. / 3. + 10. - 1. / 3., 15.5], SHARP, "integral");
    near(&p.antiderivative(&no).unwrap().eval(&[3.], 0, Nan, &no).unwrap(), &[8. / 3. + 10. - 1. / 3., 15.5], SHARP, "antiderivative");
    assert_eq!(p.roots(1, 7.5, false, true, &no).unwrap(), [Root::Point(1.875), Root::Point(2.5)]);
    assert_eq!(p.roots(0, 1., false, true, &no).unwrap(), [Root::Jump(2.), Root::Point(3.)]);
    assert_eq!(p.roots(0, 1., false, false, &no).unwrap(), [Root::Point(3.)]);
    // a double root at 1/2, a piece that is the level
    let p = Pp::from_coefs(&[0., 1., 2.], &[1., -1., 0.25, 0., 0., 0.], 2, 1, &no).unwrap();
    assert_eq!(p.roots(0, 0., false, false, &no).unwrap(), [Root::Touch(0.5), Root::Interval(1., 2.)]);
}

#[test]
fn constants_and_messages() {
    assert_eq!((MAX_LEN, AKIMA_TIE), (isize::MAX as usize / 8, 1e-9));
    for (e, s) in [
        (Error::TooFew, "at least two points are needed"), (Error::Length, "lengths don't agree"), (Error::NotFiniteX(3), "x[3] isn't finite"),
        (Error::DuplicateX(3), "x[3] repeats another sample point"), (Error::Unsorted(3), "x[3] is smaller than the point before it"),
        (Error::BadY(1, 2), "value 2 of column 1 isn't allowed"), (Error::Overflow(1, 2), "overflow at index 2 of column 1"), (Error::TooLarge, "too many numbers"),
        (Error::Spacing, "the first or last step is too large beside its neighbour for a not-a-knot spline"), (Error::Degree, "polynomial degree not supported"),
        (Error::Param, "parameter out of range"), (Error::Cancelled, "cancelled"),
    ] {
        assert_eq!(e.to_string(), s);
    }
}

/// SPEC.md, proof 3: steps of 0.1 in Unix seconds are too coarse for `AKIMA_TIE`; a larger tie finds the corner again. (Numbers from exact arithmetic on these doubles.)
#[test]
fn akima_and_unix_seconds() {
    let y = [0., 1., 2., 5., 8.];
    for (first, q, want) in [(0, 1766400000.15, 1.4375011175844182), (2, 1766400000.35, 1.2499988079112965), (4, 1766400000.55, 1.5)] {
        let x: Vec<f64> = (first..first + 5).map(|i| 1.7664e9 + 0.1 * i as f64).collect();
        let at = |r: Slopes| Pp::interpolate(&samples(&x, &y), &r, NanY::Error, &no).unwrap().eval(&[q], 0, Nan, &no).unwrap();
        near(&at(Slopes::Akima { tie: AKIMA_TIE }), &[want], 1e-13, "the tie of 1e-9");
        near(&at(Slopes::Akima { tie: 1e-5 }), &[1.375], 2e-6, "a tie of 1e-5");
    }
}

/// SPEC.md, "Method", roots: a second root a few units in the last place from a knot at the level is one with it; ten times farther off it is given.
#[test]
fn a_second_root_very_near_a_knot() {
    let r = |x: [f64; 2], y: [f64; 2], d: f64| Pp::hermite(&samples(&x, &y), &[d, 0.], &no).unwrap().roots(0, y[0], false, false, &no).unwrap();
    assert_eq!(r([10., 11.], [5., 6.], -1e-14), [Root::Point(10.)]);
    assert_eq!(r([0., 1.], [0., 1.], -1e-14), [Root::Point(0.)]);
    assert!(matches!(r([0., 1.], [0., 1.], -1e-13)[..], [Root::Point(0.), Root::Point(z)] if (z / 3.33333333333326e-14 - 1.).abs() < 1e-12));
    assert_eq!(r([10., 11.], [5., 6.], -1e-13).len(), 2);
}

/// SPEC.md, "Accuracy outside": a derivative whose coefficient nearly cancels keeps few digits, but is right to 2^-94 of the terms that form it.
#[test]
fn a_third_derivative_that_nearly_cancels() {
    let x: Vec<f64> = (0..4).map(|i| 1000. + 0.1 * i as f64).collect();
    let v = Pp::interpolate(&samples(&x, &[-8., -1., 0., 1.]), &Slopes::Pchip, NanY::Error, &no).unwrap().eval(&[1001.], 3, Extrapolate, &no).unwrap()[0];
    // exact: -3.231174267794448e-21; the terms: slopes of 10 over 0.1^2, times 6
    assert!((v + 3.231174267794448e-21).abs() <= 2f64.powi(-94) * 6e3, "{v:e}");
}

/// `from_coefs` asks while it scales the pieces.
#[test]
fn from_coefs_can_be_cancelled() {
    let n = 1 << 20;
    let x: Vec<f64> = (0..=n).map(f64::from).collect();
    let c = vec![1.0; n as usize];
    let asked = std::cell::Cell::new(0);
    let count = || { asked.set(asked.get() + 1); false };
    Pp::from_coefs(&x, &c, 0, 1, &count).unwrap();
    // (16 chunks in each of the two passes over the pieces, and before the single ones)
    assert_eq!(asked.get(), 16 + 16 + 3);
    for after in [0, 2, 10, 34] {
        asked.set(0);
        assert_eq!(Pp::from_coefs(&x, &c, 0, 1, &|| { asked.set(asked.get() + 1); asked.get() > after }).unwrap_err(), Error::Cancelled);
    }
}

/// The spline where plain doubles, or the wrong one of the two end pieces, lose digits: each number to a few units of its own last place.
#[test]
fn splines_with_hard_ends() {
    let close = |g: Vec<f64>, w: &[f64], tol: f64| assert!(g.len() == w.len() && g.iter().zip(w).all(|(g, w)| (g / w - 1.).abs() <= tol), "{g:?} for {w:?}");
    let (x, y, d) = LONG_END;
    close(slopes(&samples(x, y), &Slopes::Spline, &no).unwrap(), d, 1e-15);
    let (x, y, q, v) = SHORT_END;
    close(Pp::interpolate(&samples(x, y), &Slopes::Spline, NanY::Error, &no).unwrap().eval(q, 0, Extrapolate, &no).unwrap(), v, 2e-14);
}

/// Pchip never leaves the data, not even by rounding: the cubic in doubles gives more than the last value at each of these places.
#[test]
fn pchip_stays_between_the_data() {
    for (x, y, q) in [
        ([14., 21., 26., 37.], [-0.9, -0.4, -0.1, 0.1], 36.99999999906868), ([0., 20., 26., 37.], [-0.9, -0.5, 0.3, 0.9], 36.999999999999986),
        ([3., 21., 22., 29.], [-0.9, -0.1, 0.2, 0.6], 28.99999998509884),
    ] {
        let at = |y: &[f64]| Pp::interpolate(&samples(&x, y), &Slopes::Pchip, NanY::Error, &no).unwrap().eval(&[q], 0, Nan, &no).unwrap();
        assert_eq!(at(&y), [y[3]]);
        assert_eq!(at(&y.map(|v| -v)), [-y[3]]);
    }
}

/// The pieces are added with a compensated sum: 1e16 + 1 + 1 + 1 - 1e16 is 3.
#[test]
fn integrals_are_summed_with_care() {
    let p = Pp::from_coefs(&[0., 1., 2., 3., 4., 5.], &[1e16, 1., 1., 1., -1e16], 0, 1, &no).unwrap();
    assert_eq!(p.integrate(0., 5., Nan, &no).unwrap(), [3.]);
    assert_eq!(p.antiderivative(&no).unwrap().eval(&[5.], 0, Nan, &no).unwrap(), [3.]);
}
