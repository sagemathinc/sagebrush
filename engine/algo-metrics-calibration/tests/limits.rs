//! Refusals, and cancellation at every poll. Memory that is refused: src/refusals.rs.
mod util;
use calibration::*;
use util::*;

const OK: [f64; 3] = [1.0, 2.0, 3.0];
const YES: [bool; 3] = [true, false, true];

#[test]
fn bad_data_are_refused() {
    let bad = [f64::NAN, f64::INFINITY, f64::NEG_INFINITY];
    let p = IsotonicParams::default();
    let e = Error::NotFinite;
    let r = default_range();
    let model = isotonic(&OK, &OK, None, &p);
    let s = sigmoid(&OK, &YES, None);
    let o = OneVsRest::fit(&OK, 1, &[0, 1, 1], None, Method::Sigmoid, &mut no()).unwrap();
    for b in bad {
        let v = [1.0, b, 3.0];
        assert_eq!(Sigmoid::fit(&v, &YES, None, &mut no()).unwrap_err(), e);
        assert_eq!(s.predict(&v, &mut no()).unwrap_err(), e);
        assert_eq!(Isotonic::fit(&v, &OK, None, &p, &mut no()).unwrap_err(), e);
        assert_eq!(Isotonic::fit(&OK, &v, None, &p, &mut no()).unwrap_err(), e);
        assert_eq!(model.predict(&v, &mut no()).unwrap_err(), e);
        assert_eq!(increases(&v, &OK, &mut no()).unwrap_err(), e);
        assert_eq!(increases(&OK, &v, &mut no()).unwrap_err(), e);
        assert_eq!(isotonic_regression(&v, None, true, &mut no()).unwrap_err(), e);
        assert_eq!(Temperature::fit(&v, 1, &[0, 1, 1], None, Kind::Scores, r, &mut no()).unwrap_err(), e);
        assert_eq!(OneVsRest::fit(&v, 1, &[0, 1, 1], None, Method::Isotonic, &mut no()).unwrap_err(), e);
        assert_eq!(o.predict(&v, &mut no()).unwrap_err(), e);
        assert_eq!(calibration_curve(&[b, 0.5], &[true, true], Bins::Uniform(3), Convention::Exact, &mut no()).unwrap_err(), e);
        for w in [b, -1.0, 1e-101, 1e101, 5e-324] {
            let w = [1.0, w, 1.0];
            let e = Error::BadWeight;
            assert_eq!(Sigmoid::fit(&OK, &YES, Some(&w), &mut no()).unwrap_err(), e);
            assert_eq!(Isotonic::fit(&OK, &OK, Some(&w), &p, &mut no()).unwrap_err(), e);
            assert_eq!(isotonic_regression(&OK, Some(&w), true, &mut no()).unwrap_err(), e);
            assert_eq!(Temperature::fit(&OK, 1, &[0, 1, 1], Some(&w), Kind::Scores, r, &mut no()).unwrap_err(), e);
            assert_eq!(OneVsRest::fit(&OK, 1, &[0, 1, 1], Some(&w), Method::Isotonic, &mut no()).unwrap_err(), e);
        }
        for (low, high) in [(Some(b), None), (None, Some(b)), (Some(2.0), Some(1.0))] {
            let q = IsotonicParams { low, high, ..p };
            assert!(matches!(Isotonic::fit(&OK, &OK, None, &q, &mut no()), Err(Error::BadParameter(_))));
        }
        for r in [(b, 1.0), (1.0, b), (2.0, 1.0), (0.0, 1.0), (1e-101, 1.0), (1.0, 1e101)] {
            assert!(matches!(Temperature::fit(&OK, 1, &[0, 1, 1], None, Kind::Scores, r, &mut no()), Err(Error::BadParameter(_))));
        }
        assert!(model.value(b).is_none());
    }
    // All weights 0, and a weight 0 in a regression that has no x to drop.
    assert_eq!(Sigmoid::fit(&OK, &YES, Some(&[0.0; 3]), &mut no()).unwrap_err(), Error::BadWeight);
    assert_eq!(isotonic_regression(&OK, Some(&[1.0, 0.0, 1.0]), true, &mut no()).unwrap_err(), Error::BadWeight);
}

#[test]
fn bad_shapes_and_ranges_are_refused() {
    let p = IsotonicParams::default();
    let r = default_range();
    let e = Error::BadShape;
    assert_eq!(Sigmoid::fit(&[], &[], None, &mut no()).unwrap_err(), e);
    assert_eq!(Sigmoid::fit(&OK, &YES[1..], None, &mut no()).unwrap_err(), e);
    assert_eq!(Sigmoid::fit(&OK, &YES, Some(&[1.0]), &mut no()).unwrap_err(), e);
    assert_eq!(Isotonic::fit(&[], &[], None, &p, &mut no()).unwrap_err(), e);
    assert_eq!(Isotonic::fit(&OK, &OK[1..], None, &p, &mut no()).unwrap_err(), e);
    assert_eq!(Isotonic::fit(&OK, &OK, Some(&OK[1..]), &p, &mut no()).unwrap_err(), e);
    assert_eq!(isotonic_regression(&[], None, true, &mut no()).unwrap_err(), e);
    assert_eq!(isotonic_regression(&OK, Some(&OK[1..]), true, &mut no()).unwrap_err(), e);
    assert_eq!(increases(&OK, &OK[1..], &mut no()).unwrap_err(), e);
    assert_eq!(increases(&[], &[], &mut no()).unwrap_err(), e);
    let t = |z: &[f64], k, y: &[usize], w: Option<&[f64]>, kind| Temperature::fit(z, k, y, w, kind, r, &mut no()).unwrap_err();
    assert_eq!(t(&[], 2, &[], None, Kind::Logits), e);
    assert_eq!(t(&OK, 0, &[], None, Kind::Logits), e);
    assert_eq!(t(&OK, 2, &[0], None, Kind::Logits), e);
    assert_eq!(t(&OK, usize::MAX, &[0, 1, 0], None, Kind::Logits), e);
    assert_eq!(t(&OK, 3, &[0], Some(&OK), Kind::Logits), e);
    assert_eq!(t(&OK, 3, &[3], None, Kind::Logits), Error::BadLabel { row: 0 });
    assert_eq!(t(&OK, 1, &[0, 1, 2], None, Kind::Scores), Error::BadLabel { row: 2 });
    assert!(matches!(t(&OK, 1, &[0, 1, 1], None, Kind::Logits), Error::BadParameter(_)));
    assert!(matches!(t(&OK, 3, &[0], None, Kind::Scores), Error::BadParameter(_)));
    assert_eq!(t(&[0.5, 1.5], 2, &[0], None, Kind::Probabilities), Error::OutOfRange);
    assert_eq!(t(&[0.5, -0.5], 2, &[0], None, Kind::Probabilities), Error::OutOfRange);
    assert_eq!(t(&[0.5, 1.1e200], 2, &[0], None, Kind::Logits), Error::OutOfRange);
    for y in 0..2 {
        assert_eq!(t(&[0.0, 0.9e-200], 2, &[y], None, Kind::Logits), Error::OutOfRange);
        assert_eq!(t(&[0.0, 1e-300], 2, &[y], None, Kind::Probabilities), Error::OutOfRange);
    }
    let good = Temperature { beta: 1.0, minimum: Minimum::Inside, bracket: (1.0, 1.0) };
    assert_eq!(good.predict(&OK, 2, Kind::Logits, &mut no()).unwrap_err(), e);
    assert_eq!(good.predict(&OK, 0, Kind::Logits, &mut no()).unwrap_err(), e);
    for beta in [f64::NAN, 0.0, -1.0, f64::INFINITY] {
        assert!(Temperature { beta, ..good }.predict(&OK, 3, Kind::Logits, &mut no()).is_err());
    }
    let o = |x: &[f64], k, y: &[usize]| OneVsRest::fit(x, k, y, None, Method::Sigmoid, &mut no());
    assert_eq!(o(&[], 1, &[]).unwrap_err(), e);
    assert_eq!(o(&OK, 0, &[0]).unwrap_err(), e);
    assert_eq!(o(&OK, 2, &[0]).unwrap_err(), e);
    assert_eq!(o(&OK, 1, &[0, 2, 1]).unwrap_err(), Error::BadLabel { row: 1 });
    let m = o(&[0.0, 1.0, 1.0, 0.0], 2, &[0, 1]).unwrap();
    assert_eq!(m.predict(&OK, &mut no()).unwrap_err(), e);
    let c = |p: &[f64], y: &[bool], b| calibration_curve(p, y, b, Convention::Exact, &mut no()).unwrap_err();
    assert_eq!(c(&[], &[], Bins::Uniform(3)), e);
    assert_eq!(c(&[0.5], &[], Bins::Uniform(3)), e);
    assert_eq!(c(&[1.0 + f64::EPSILON], &[true], Bins::Uniform(3)), Error::OutOfRange);
    assert_eq!(c(&[-1e-300], &[true], Bins::Uniform(3)), Error::OutOfRange);
    assert!(matches!(c(&[0.5], &[true], Bins::Quantile(0)), Error::BadParameter(_)));
    assert_eq!(c(&[0.5], &[true], Bins::Quantile((1 << 53) + 1)), Error::TooLarge);
}

type Call = (&'static str, Box<dyn Fn(Cancel) -> Result<(), Error>>);

/// Every public function that takes a callback, for `n` rows.
fn calls(n: usize) -> Vec<Call> {
    let mut rng = Rng(20);
    let x = rng.vec(n, |r| r.normal());
    let y: Vec<f64> = x.iter().map(|x| x + rng.normal()).collect();
    let yes: Vec<bool> = y.iter().map(|&y| y > 0.3).collect();
    let two: Vec<usize> = yes.iter().map(|&y| y as usize).collect();
    let k = 4;
    let label: Vec<usize> = (0..n / k).map(|i| (y[i].abs() * 3.0) as usize % k).collect();
    let p = rng.vec(n, |r| r.unit());
    let w = rng.vec(n, |r| r.unit() + 0.5);
    let auto = IsotonicParams { direction: Direction::Auto, outside: Outside::Clip, ..Default::default() };
    let s = sigmoid_unchecked(&x, &yes);
    let i = Isotonic::fit(&x, &y, None, &auto, &mut no()).unwrap();
    let t = Temperature { beta: 1.0, minimum: Minimum::Inside, bracket: (1.0, 1.0) };
    let o = OneVsRest::fit(&x, k, &label, None, Method::Isotonic, &mut no()).unwrap();
    let r = default_range();
    macro_rules! call {
        ($name:expr, |$c:ident| $e:expr; $($v:ident)*) => {{
            $(let $v = $v.clone();)*
            ($name, Box::new(move |$c: Cancel| $e.map(|_| ())) as Box<dyn Fn(Cancel) -> Result<(), Error>>)
        }};
    }
    vec![
        call!("Sigmoid::fit", |c| Sigmoid::fit(&x, &yes, Some(&w), c); x yes w),
        call!("Sigmoid::predict", |c| s.predict(&x, c); s x),
        call!("Isotonic::fit", |c| Isotonic::fit(&x, &y, Some(&w), &auto, c); x y w auto),
        call!("Isotonic::predict", |c| i.predict(&x, c); i x),
        call!("isotonic_regression", |c| isotonic_regression(&y, Some(&w), true, c); y w),
        call!("increases", |c| increases(&x, &y, c); x y),
        call!("Temperature::fit", |c| Temperature::fit(&x, k, &label, None, Kind::Logits, r, c); x label r),
        call!("Temperature::fit, probabilities", |c| Temperature::fit(&p, 1, &two, None, Kind::Probabilities, r, c); p two r),
        call!("Temperature::predict", |c| t.predict(&x, k, Kind::Logits, c); t x),
        call!("OneVsRest::fit, sigmoid", |c| OneVsRest::fit(&x, k, &label, None, Method::Sigmoid, c); x label),
        call!("OneVsRest::fit, isotonic", |c| OneVsRest::fit(&x, k, &label, None, Method::Isotonic, c); x label),
        call!("OneVsRest::predict", |c| o.predict(&x, c); o x),
        call!("calibration_curve, uniform", |c| calibration_curve(&p, &yes, Bins::Uniform(1 << 18), Convention::Exact, c); p yes),
        call!("calibration_curve, quantile", |c| calibration_curve(&p, &yes, Bins::Quantile(1 << 18), Convention::ScikitLearn, c); p yes),
    ]
}

/// Loops that the calls above do not reach: long rows, one long tie, one long block, bins without rows.
fn other_calls() -> Vec<Call> {
    let n = 1 << 21;
    let x: Vec<f64> = (0..n).map(|i| (i % 7) as f64).collect();
    let same = vec![1.0; n];
    let down: Vec<f64> = (0..n).map(|i| -(i as f64)).collect();
    let up: Vec<f64> = (0..n).map(|i| i as f64).collect();
    let yes = vec![true; n];
    let share: Vec<f64> = up.iter().map(|v| v / n as f64).collect();
    let r = default_range();
    let t = Temperature { beta: 1.0, minimum: Minimum::Inside, bracket: (1.0, 1.0) };
    let p = IsotonicParams::default();
    let wide = OneVsRest::fit(&x, n / 2, &[0, 1], None, Method::Isotonic, &mut no()).unwrap();
    macro_rules! call {
        ($name:expr, |$c:ident| $e:expr; $($v:ident)*) => {{
            $(let $v = $v.clone();)*
            ($name, Box::new(move |$c: Cancel| $e.map(|_| ())) as Box<dyn Fn(Cancel) -> Result<(), Error>>)
        }};
    }
    vec![
        call!("one long row, fit", |c| Temperature::fit(&x, n, &[5], None, Kind::Logits, r, c); x),
        call!("one long row, right", |c| Temperature::fit(&x, n, &[6], None, Kind::Logits, r, c); x),
        call!("one long row of probabilities", |c| t.predict(&share, n, Kind::Probabilities, c); share),
        call!("one long row, softmax", |c| t.predict(&x, n, Kind::Logits, c); x),
        call!("many columns", |c| wide.predict(&x, c); wide x),
        call!("one long tie", |c| increases(&same, &x, c); same x),
        call!("one x", |c| Isotonic::fit(&same, &down, None, &p, c); same down),
        call!("a block for each row", |c| Isotonic::fit(&up, &up, None, &p, c); up),
        call!("one class", |c| Sigmoid::fit(&up, &yes, Some(&same), c); up yes same),
        call!("one block", |c| isotonic_regression(&down, None, true, c); down),
        call!("empty bins", |c| calibration_curve(&[0.5], &[true], Bins::Uniform(1 << 24), Convention::Exact, c); ),
        call!("empty bins, computed edges", |c| calibration_curve(&[0.5], &[true], Bins::Uniform(1 << 24), Convention::ScikitLearn, c); ),
    ]
}

fn sigmoid_unchecked(x: &[f64], y: &[bool]) -> Sigmoid {
    Sigmoid::fit(x, y, None, &mut no()).unwrap()
}

/// Polls for 2^20 rows. They follow from the work counted by the ticks, one for 2^20 steps; those of iterations depend on their number too.
const POLLS: [(&str, usize); 14] = [
    ("Sigmoid::fit", 271),
    ("Sigmoid::predict", 9),
    ("Isotonic::fit", 295),
    ("Isotonic::predict", 33),
    ("isotonic_regression", 21),
    ("increases", 192),
    ("Temperature::fit", 71),
    ("Temperature::fit, probabilities", 155),
    ("Temperature::predict", 12),
    ("OneVsRest::fit, sigmoid", 178),
    ("OneVsRest::fit, isotonic", 90),
    ("OneVsRest::predict", 35),
    ("calibration_curve, uniform", 20),
    ("calibration_curve, quantile", 151),
];

const OTHER_POLLS: [(&str, usize); 12] = [
    ("one long row, fit", 179),
    ("one long row, right", 9),
    ("one long row of probabilities", 42),
    ("one long row, softmax", 24),
    ("many columns", 70),
    ("one long tie", 369),
    ("one x", 163),
    ("a block for each row", 183),
    ("one class", 22),
    ("one block", 38),
    ("empty bins", 193),
    ("empty bins, computed edges", 209),
];

/// Counts the polls, and cancels at a few of them.
fn cancel(calls: Vec<Call>, table: &[(&str, usize)]) {
    assert_eq!(calls.len(), table.len());
    let mut wrong = vec![];
    for (name, call) in calls {
        let mut polls = 0usize;
        call(&mut || {
            polls += 1;
            false
        })
        .unwrap();
        let want = table.iter().find(|p| p.0 == name).expect(name).1;
        let iterated = name.contains("igmoid::fit") || name.contains("Temperature::fit") || name.contains("fit, sigmoid") || name.contains("row, fit");
        if if iterated { polls * 10 < want * 8 } else { polls != want } {
            wrong.push((name, polls, want));
        }
        for stop in (1..=polls).step_by(polls.div_ceil(3)).chain([polls]) {
            let mut left = stop;
            let r = call(&mut || {
                left -= 1;
                left == 0
            });
            assert_eq!(r, Err(Error::Cancelled), "{name}: poll {stop} of {polls}");
        }
    }
    assert!(wrong.is_empty(), "polls and what was expected: {wrong:?}");
}

#[test]
fn cancelling_at_every_poll() {
    cancel(calls(1 << 20), &POLLS);
}

#[test]
fn cancelling_in_other_loops() {
    cancel(other_calls(), &OTHER_POLLS);
}

/// Curves of anything: no panic, and what is accepted passes check/.
#[test]
fn curves_of_anything() {
    let mut rng = Rng(21);
    let odd = [f64::NAN, f64::INFINITY, -0.0, 5e-324, 1.0, 1.0 - 1e-16, 1.0 + 1e-15, -1e-300, 0.5];
    let mut accepted = 0;
    for _ in 0..100_000 {
        let n = rng.below(6);
        let p = rng.vec(n, |r| if r.below(3) == 0 { odd[r.below(odd.len())] } else { r.unit() });
        let y: Vec<bool> = (0..if rng.below(20) == 0 { 3 } else { n }).map(|_| rng.below(2) == 0).collect();
        let m = [0, 1, 2, 7, 1000, usize::MAX][rng.below(6)];
        let bins = if rng.below(2) == 0 { Bins::Uniform(m) } else { Bins::Quantile(m) };
        for convention in [Convention::Exact, Convention::ScikitLearn] {
            let good = n > 0 && y.len() == n && m > 0 && m < usize::MAX && p.iter().all(|p| (0.0..=1.0).contains(p));
            assert_eq!(calibration_curve(&p, &y, bins, convention, &mut no()).is_ok(), good, "{p:?} {m}");
            if good && accepted < 4000 {
                curve_as(&p, &y, bins, convention);
                accepted += 1;
            }
        }
    }
    assert_eq!(accepted, 4000);
}

#[test]
fn small_products_beside_large_values() {
    // y w = 2e-90 beside 1e250: the mean of 2 and 0 is 1 all the same
    let y = [2.0, 0.0, 1e250];
    assert_eq!(isotonic_regression(&y, Some(&[1e-90; 3]), true, &mut no()).unwrap(), [1.0, 1.0, 1e250]);
    assert_eq!(isotonic(&OK, &y, Some(&[1e-90; 3]), &IsotonicParams::default()).predict(&[1.5], &mut no()).unwrap(), [1.0]);
    // and the largest and smallest numbers there are
    assert_eq!(isotonic_regression(&[f64::MAX, f64::MAX], Some(&[1e100, 1e-100]), true, &mut no()).unwrap(), [f64::MAX; 2]);
    assert_eq!(isotonic_regression(&[3.0 * 5e-324, 5e-324], None, true, &mut no()).unwrap(), [1e-323; 2]);
}
