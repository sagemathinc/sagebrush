//! Planted errors: each altered result must be refused by check/, and for the reason that was planted.
mod util;
use calibration::*;
use calibration_check::{self as check, Edges, Place, Verdict};
use util::*;

const EXACT: Edges = Edges { quantile: false, numpy: false };

fn logits_of(z: &[f64], k: usize) -> check::Table<'_> {
    table(z, k, Kind::Logits)
}
fn two(z: &[f64]) -> check::Table<'_> {
    logits_of(z, 2)
}

fn refused(name: &str, v: Verdict, reason: &str) {
    let e = v.expect_err(name);
    assert!(e.contains(reason), "{name}: {e}");
}

#[test]
fn sigmoid_errors() {
    let mut rng = Rng(30);
    let f = rng.vec(80, |r| r.normal());
    let y: Vec<bool> = f.iter().map(|f| rng.normal() < f + 0.5).collect();
    let w = rng.vec(80, |r| r.unit() + 0.5);
    let s = sigmoid(&f, &y, None);
    let (a, b, e) = (s.a(), s.b(), s.error().unwrap());
    let with = |a: f64, b: f64| f.iter().map(|f| a * f + b).collect::<Vec<_>>();
    let moved = "Newton's method moves";
    let test = |name: &str, m: &[f64]| refused(name, check::check_sigmoid(&f, &y, None, m, e), moved);
    check::check_sigmoid(&f, &y, None, &with(a, b), 1e-14).unwrap();
    test("slope off by 1e-10", &with(a + 1e-10, b));
    test("offset off by 1e-10", &with(a, b + 1e-10));
    test("sign of the margins", &with(-a, -b));
    // Without Platt's targets: the zero of the gradient for 0 and 1, by plain Newton steps.
    let raw = |target: &dyn Fn(bool) -> f64| {
        let (mut a, mut b) = (0.0, 0.0);
        for _ in 0..50 {
            let (mut g, mut h) = ([0.0; 2], [0.0; 3]);
            for (f, y) in f.iter().zip(&y) {
                let p = 1.0 / (1.0 + (a * f + b).exp());
                g = [g[0] + (target(*y) - p) * f, g[1] + target(*y) - p];
                h = [h[0] + p * (1.0 - p) * f * f, h[1] + p * (1.0 - p) * f, h[2] + p * (1.0 - p)];
            }
            let d = h[0] * h[2] - h[1] * h[1];
            (a, b) = (a - (g[0] * h[2] - g[1] * h[1]) / d, b - (g[1] * h[0] - g[0] * h[1]) / d);
        }
        with(a, b)
    };
    test("targets 0 and 1", &raw(&|y| y as u8 as f64));
    let (n1, n0) = (y.iter().filter(|&&y| y).count() as f64, y.iter().filter(|&&y| !y).count() as f64);
    let exchanged = |y: bool| if y { (n0 + 1.0) / (n0 + 2.0) } else { 1.0 / (n1 + 2.0) };
    test("targets of the classes exchanged", &raw(&exchanged));
    check::check_sigmoid(&f, &y, None, &raw(&|y| if y { (n1 + 1.0) / (n1 + 2.0) } else { 1.0 / (n0 + 2.0) }), 1e-13).unwrap();
    test("weights ignored or invented", &margins(&sigmoid(&f, &y, Some(&w)), &f));
    let mut m = with(a, b);
    m[7] += 1e-9;
    refused("one margin off the line", check::check_sigmoid(&f, &y, None, &m, e), "not on the line");
    m[7] = f64::NAN;
    refused("NaN margin", check::check_sigmoid(&f, &y, None, &m, e), "not finite");
    for e in [f64::NAN, -1.0, 0.5, f64::INFINITY] {
        refused("useless bound", check::check_sigmoid(&f, &y, None, &with(a, b), e), "error bound");
    }
}

#[test]
fn isotonic_errors() {
    let x = [3.0, 1.0, 2.0, 2.0, 5.0, 4.0, 6.0];
    let y = [2.0, 1.0, 5.0, 2.0, 9.0, 4.0, 9.5];
    // Merged at 2: 3.5; pooled with 2 at 3: (5 + 2 + 2)/3 = 3.
    let all = (f64::MIN, f64::MAX);
    let ok = ([1.0, 2.0, 3.0, 4.0, 5.0, 6.0], [1.0, 3.0, 3.0, 4.0, 9.0, 9.5]);
    let test = |name: &str, tx: &[f64], ty: &[f64], reason: &str| refused(name, check::check_isotonic(&x, &y, None, true, all, tx, ty), reason);
    check::check_isotonic(&x, &y, None, true, all, &ok.0, &ok.1).unwrap();
    let change = |i: usize, v: f64| {
        let mut t = ok.1;
        t[i] = v;
        t
    };
    test("a mean off by 3 ulp", &ok.0, &change(3, 4.0 + 3.0 * 4.0 * f64::EPSILON), "below the value");
    test("a mean off by -3 ulp", &ok.0, &change(3, 4.0 - 3.0 * 4.0 * f64::EPSILON), "above the value");
    test("equal x not merged: the first counts", &ok.0, &[1.0, 3.5, 3.5, 4.0, 9.0, 9.5], "mean");
    test("a block split", &ok.0, &[1.0, 3.5, 2.0, 4.0, 9.0, 9.5], "not monotone");
    test("a block too large", &[1.0, 2.0, 4.0, 5.0, 6.0], &[1.0, 3.25, 3.25, 9.0, 9.5], "mean");
    test("data copied", &ok.0, &[1.0, 3.5, 3.5, 4.0, 9.0, 9.5], "mean");
    test("a threshold missing", &[1.0, 2.0, 3.0, 4.0, 6.0], &[1.0, 3.0, 3.0, 4.0, 9.5], "left out");
    test("last point missing", &ok.0[..5], &ok.1[..5], "ends");
    test("a threshold that is no point", &[1.0, 2.0, 3.0, 3.5, 4.0, 5.0, 6.0], &[1.0, 3.0, 3.0, 3.5, 4.0, 9.0, 9.5], "no point");
    test("thresholds in disorder", &[1.0, 3.0, 2.0, 4.0, 5.0, 6.0], &ok.1, "do not increase");
    test("NaN value", &ok.0, &change(5, f64::NAN), "");
    test("infinite value", &ok.0, &change(5, f64::INFINITY), "not between the bounds");
    test("no thresholds", &[], &[], "no thresholds");
    refused("wrong direction", check::check_isotonic(&x, &y, None, false, all, &ok.0, &ok.1), "not monotone");
    refused("rows of weight 0 used", check::check_isotonic(&x, &y, Some(&[1.0, 1.0, 0.0, 1.0, 1.0, 1.0, 1.0]), true, all, &ok.0, &ok.1), "mean");
    refused("weights ignored", check::check_isotonic(&x, &y, Some(&[1.0, 1.0, 3.0, 1.0, 1.0, 1.0, 1.0]), true, all, &ok.0, &ok.1), "mean");
    refused("bounds ignored", check::check_isotonic(&x, &y, None, true, (0.0, 9.0), &ok.0, &ok.1), "not between the bounds");
    refused("bounds without need", check::check_isotonic(&x, &y, None, true, (0.0, 9.0), &[1.0, 2.0, 3.0, 4.0, 6.0], &[1.0, 3.0, 3.0, 9.0, 9.0]), "mean");
    refused("points not needed", check::check_isotonic(&[1.0, 2.0, 3.0], &[1.0; 3], None, true, all, &[1.0, 2.0, 3.0], &[1.0; 3]), "not needed");
    refused("plain: too short", check::check_regression(&y, None, true, &y[1..]), "length");
    refused("plain: NaN", check::check_regression(&[1.0], None, true, &[f64::NAN]), "");
    refused("direction", check::check_direction(&x, &y, false), "rank correlation");
    let (a, b) = ((1.0, 2.0), (3.0, 7.0));
    check::check_line(1.5, 3.25, a, b).unwrap();
    for v in [3.25 + 2e-14, 3.25 - 2e-14, f64::NAN, 2.0, 7.0] {
        assert!(check::check_line(1.5, v, a, b).is_err());
    }
}

#[test]
fn temperature_errors() {
    let z = [0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0];
    let y = [1, 1, 1, 0];
    let b = 3f64.ln();
    let r = default_range();
    let test = |name: &str, place, beta: f64, bracket, reason: &str| refused(name, check::check_temperature(&two(&z), &y, None, r, place, beta, bracket, 1e-12), reason);
    let near = |b: f64| (b * (1.0 - 1e-14), b * (1.0 + 1e-14));
    check::check_temperature(&two(&z), &y, None, r, Place::Inside, b, near(b), 1e-12).unwrap();
    test("beta off by 1e-12", Place::Inside, b * (1.0 + 1e-12), near(b * (1.0 + 1e-12)), "derivatives");
    test("beta off by -1e-12", Place::Inside, b * (1.0 - 1e-12), near(b * (1.0 - 1e-12)), "derivatives");
    test("temperature for its inverse", Place::Inside, 1.0 / b, near(1.0 / b), "derivatives");
    test("wide bracket", Place::Inside, b, (b - 0.1, b + 0.1), "wide");
    test("beta outside its bracket", Place::Inside, b * 2.0, near(b), "");
    test("NaN", Place::Inside, f64::NAN, near(b), "");
    test("NaN bracket", Place::Inside, b, (f64::NAN, f64::NAN), "");
    test("inside called upper", Place::Upper, r.1, (r.1, r.1), "upper end");
    test("inside called lower", Place::Lower, r.0, (r.0, r.0), "lower end");
    refused("wide bracket at an end", check::check_temperature(&two(&z), &[1; 4], None, r, Place::Upper, r.1, r, 1e-12), "bracket");
    refused("flat, bracket of one point", check::check_temperature(&logits_of(&[1.0, 1.0], 2), &[0], None, r, Place::Flat, 1.0, (1.0, 1.0), 1e-12), "flat");
    test("called flat", Place::Flat, 1.0, r, "largest gap");
    refused("weights ignored", check::check_temperature(&two(&z), &y, Some(&[1.0, 2.0, 1.0, 1.0]), r, Place::Inside, b, near(b), 1e-12), "derivatives");
    refused("all right, but a finite minimum", check::check_temperature(&two(&z), &[1; 4], None, r, Place::Inside, 5.0, near(5.0), 1e-12), "upper end");
    refused("flat, wrong factor", check::check_temperature(&logits_of(&[1.0, 1.0], 2), &[0], None, r, Place::Flat, 2.0, r, 1e-12), "flat");
}

#[test]
fn curve_errors() {
    let p = [0.25, 0.75, 1.0, 1.0, 0.5];
    let y = [true, false, true, false, false];
    // Bins of two: 0.25 and 0.5; 0.75, 1 and 1.
    let ok = [(0usize, 2u64, 1u64, 0.375, 0.5), (1, 3, 1, 2.75 / 3.0, 1.0 / 3.0)];
    let (e, m) = ((0.25 + 1.75) / 5.0, 1.75 / 3.0);
    let test = |name: &str, i: usize, b: (usize, u64, u64, f64, f64), reason: &str| {
        let mut bins = ok;
        bins[i] = b;
        refused(name, check::check_curve(&p, &y, 2, EXACT, &bins, e, m), reason);
    };
    check::check_curve(&p, &y, 2, EXACT, &ok, e, m).unwrap();
    test("a score on an edge in the upper bin", 0, (0, 1, 1, 0.25, 1.0), "has 2 rows");
    test("mean off", 0, (0, 2, 1, 0.375 + 2e-16, 0.5), "mean");
    test("mean NaN", 0, (0, 2, 1, f64::NAN, 0.5), "mean");
    test("share off", 1, (1, 3, 1, 2.75 / 3.0, 0.3334), "share");
    test("middle of the bin for the mean", 0, (0, 2, 1, 0.25, 0.5), "mean");
    test("index off", 1, (2, 3, 1, 2.75 / 3.0, 1.0 / 3.0), "bin 1");
    let test = |name: &str, bins: &[_], e: f64, m: f64, reason: &str| refused(name, check::check_curve(&p, &y, 2, EXACT, bins, e, m), reason);
    test("a bin missing", &ok[..1], e, m, "missing");
    test("a bin too many", &[ok[0], ok[1], ok[1]], e, m, "too many");
    test("unweighted mean of the errors", &ok, (0.125 + m) / 2.0, m, "expected error");
    test("expected error NaN", &ok, f64::NAN, m, "expected error");
    test("maximum error of another bin", &ok, e, 0.125, "larger error");
    test("maximum error too large", &ok, e, 0.6, "maximum error");
    test("maximum error NaN", &ok, e, f64::NAN, "maximum error");
    refused("shares not normalised", check::check_shares(&[0.5, 0.25], 2, &[0.5, 0.25]), "row 0");
    refused("zeros not uniform", check::check_shares(&[0.0, 0.0], 2, &[0.0, 0.0]), "row 0");
    refused("shares NaN", check::check_shares(&[0.5, 0.25], 2, &[f64::NAN, 0.25]), "row 0");
}

/// A result of round 1 for probabilities near each other: its bracket was true for the rounded logits only. (Smaller errors of this kind are below the
/// tolerance of check/ and are looked for with long arithmetic in tools/compare.py.)
#[test]
fn brackets_for_rounded_logits() {
    let r = default_range();
    let (p, y) = ([0.50001, 0.50002, 0.50003], [1, 0, 1]);
    let t = table(&p, 1, Kind::Probabilities);
    refused("minimum outside", check::check_temperature(&t, &y, None, r, Place::Inside, 7511.60377651469, (7511.6037765145875, 7511.6037765148), 1e-9), "derivatives");
    let t = temperature(&p, 1, &y, None, Kind::Probabilities, r, 1e-9);
    // The minimum by 60 digits.
    assert!(t.bracket.0 <= 7511.603776511277 && 7511.603776511277 <= t.bracket.1, "{t:?}");
    let t = temperature(&[0.50016, 0.49616, 0.50123, 0.50277], 1, &[0, 0, 1, 0], None, Kind::Probabilities, r, 1e-9);
    assert!(t.bracket.1 > 46.119108820966815, "{t:?}");
    // One unit in the last place is a difference.
    let a = 1.0 / 3.0;
    let p = [a, a + f64::EPSILON / 4.0, a];
    refused("called flat", check::check_temperature(&table(&p, 3, Kind::Probabilities), &[0], None, r, Place::Flat, 1.0, r, 1e-9), "largest gap");
    assert_eq!(temperature(&p, 3, &[0], None, Kind::Probabilities, r, 0.0).minimum, Minimum::Lower);
    assert_eq!(temperature(&p, 3, &[1], None, Kind::Probabilities, r, 0.0).minimum, Minimum::Upper);
    let p = [0.32, 0.32000000000000006];
    assert_eq!(temperature(&p, 2, &[0], None, Kind::Probabilities, r, 0.0).minimum, Minimum::Lower);
}

/// Outputs that are computed from a fit: coefficients, probabilities, predictions.
#[test]
fn output_errors() {
    let f = [-1.0, 0.0, 2.0];
    let (a, b) = (-1.5, 0.25);
    let m: Vec<f64> = f.iter().map(|f| a * f + b).collect();
    let p: Vec<[f64; 2]> = m.iter().map(|m| [1.0 / (1.0 + (-m).exp()), 1.0 / (1.0 + m.exp())]).collect();
    check::check_probabilities(&f, &m, a, b, &p).unwrap();
    let test = |name: &str, a: f64, b: f64, p: &[[f64; 2]], reason: &str| refused(name, check::check_probabilities(&f, &m, a, b, p), reason);
    test("slope off by 1e-14", a * (1.0 + 1e-14), b, &p, "not the margin");
    test("sign of the slope", -a, b, &p, "not the margin");
    test("offset off by 1e-14", a, b + 1e-14, &p, "not the margin");
    test("offset at another centre", a, b + a, &p, "not the margin");
    test("slope 0", 0.0, b, &p, "not the margin");
    test("slope infinite", f64::INFINITY, b, &p, "coefficient");
    test("slope subnormal", 5e-324, b, &p, "coefficient");
    test("slope NaN", f64::NAN, b, &p, "coefficients");
    test("offset NaN", a, f64::NAN, &p, "coefficients");
    test("classes exchanged", a, b, &p.iter().map(|p| [p[1], p[0]]).collect::<Vec<_>>(), "probability");
    test("a probability off by 1e-14", a, b, &[p[0], p[1], [p[2][0], p[2][1] * (1.0 + 1e-14)]], "probability");
    test("a probability NaN", a, b, &[p[0], p[1], [f64::NAN, p[2][1]]], "probability");
    test("a probability missing", a, b, &p[..2], "length");

    let (tx, ty) = ([1.0, 3.0, 4.0], [2.0, 7.0, 8.0]);
    let test = |name: &str, clip: bool, x: f64, v: f64| assert!(check::check_value(&tx, &ty, clip, x, v).is_err(), "{name}");
    for (clip, x, v) in [(true, 0.0, 2.0), (true, 9.0, 8.0), (false, 0.0, f64::NAN), (false, 1.0, 2.0), (false, 2.0, 4.5), (false, 3.0, 7.0), (true, 4.0, 8.0)] {
        check::check_value(&tx, &ty, clip, x, v).unwrap();
    }
    test("not clipped below", true, 0.0, f64::NAN);
    test("clipped to the other end", true, 0.0, 8.0);
    test("extrapolated", true, 5.0, 9.0);
    test("clipped without the rule", false, 0.0, 2.0);
    test("the last point outside", false, 4.0, f64::NAN);
    test("a step instead of a line", false, 2.0, 2.0);
    test("a threshold off by an ulp", false, 3.0, 7.0 + 8.0 * f64::EPSILON);
    assert!(check::check_value(&[2.0], &[1.5], false, 9.0, f64::NAN).is_err(), "a single threshold is a constant");
    check::check_refused(&tx, &[2.0, 5.0, 0.0], Some(1)).unwrap();
    for wrong in [None, Some(0), Some(2)] {
        refused("another row refused", check::check_refused(&tx, &[2.0, 5.0, 0.0], wrong), "refused");
    }
    refused("refused without reason", check::check_refused(&tx, &[1.0, 4.0], Some(0)), "refused");

    let z = [0.0, 3f64.ln()];
    check::check_softmax(&two(&z), 1.0, &[0.25, 0.75]).unwrap();
    for (name, p) in [("temperature ignored", [0.1, 0.9]), ("exchanged", [0.75, 0.25]), ("not normalised", [1.0 / 3.0, 1.0]), ("off by 1e-13", [0.25, 0.75 - 1e-13]), ("NaN", [f64::NAN, 0.75])] {
        refused(name, check::check_softmax(&two(&z), 1.0, &p), "row 0");
    }
    // Within the tolerance, but the class with the largest logit has not the largest probability.
    refused("class changed", check::check_softmax(&logits_of(&[1.0, 1.0 + 1e-15], 2), 1.0, &[0.5, 0.5 - 1e-16]), "largest");
    check::check_pair(0.25, &[0.75, 0.25]).unwrap();
    for bad in [[0.25, 0.75], [0.75, 0.75], [0.7, 0.25], [f64::NAN, 0.25]] {
        assert!(check::check_pair(0.25, &bad).is_err());
    }
    // The computed edges are not the exact ones: 0.3 as a double is in the third of ten bins for both, 0.6 only for the computed ones.
    let numpy = Edges { quantile: false, numpy: true };
    let one = |index: usize| [(index, 1u64, 0u64, 0.8, 0.0)];
    for (edges, right, wrong) in [(EXACT, 8, 7), (numpy, 7, 8)] {
        check::check_curve(&[0.8], &[false], 10, edges, &one(right), 0.8, 0.8).unwrap();
        refused("the other convention", check::check_curve(&[0.8], &[false], 10, edges, &one(wrong), 0.8, 0.8), "bin");
    }
}

/// Input that no function accepts is refused, without a panic.
#[test]
fn no_input() {
    let n = f64::NAN;
    let r = default_range();
    let all = [
        check::check_regression(&[n], None, true, &[1.0]),
        check::check_regression(&[], None, true, &[]),
        check::check_regression(&[1.0], Some(&[]), true, &[1.0]),
        check::check_isotonic(&[n], &[1.0], None, true, (0.0, 1.0), &[1.0], &[1.0]),
        check::check_isotonic(&[1.0], &[1.0], Some(&[0.0]), true, (0.0, 1.0), &[1.0], &[1.0]),
        check::check_isotonic(&[1.0, 2.0], &[1.0], None, true, (0.0, 1.0), &[1.0], &[1.0]),
        check::check_value(&[], &[], true, 1.0, 1.0),
        check::check_value(&[1.0], &[1.0], true, n, 1.0),
        check::check_direction(&[n], &[1.0], true),
        check::check_curve(&[n], &[true], 1, EXACT, &[], 0.0, 0.0),
        check::check_curve(&[0.5], &[], 1, EXACT, &[], 0.0, 0.0),
        check::check_curve(&[0.5], &[true], 0, EXACT, &[], 0.0, 0.0),
        check::check_curve(&[0.5], &[true], 1, EXACT, &[(0, 1, 1, 0.5, 1.0)], 0.5, f64::MAX),
        check::check_curve(&[0.5], &[true], 1, EXACT, &[(0, 1, 1, 0.5, 1.0)], f64::MAX, 0.5),
        check::check_line(0.5, 0.5, (0.0, n), (1.0, 1.0)),
        check::check_line(0.5, 0.5, (0.0, 0.0), (1.0, n)),
        check::check_line(0.5, 0.5, (f64::NEG_INFINITY, 0.0), (1.0, 1.0)),
        check::check_line(0.5, 0.5, (0.0, 0.0), (f64::INFINITY, 1.0)),
        check::check_line(0.5, 0.5, (0.0, f64::INFINITY), (1.0, 1.0)),
        check::check_line(n, 0.5, (0.0, 0.0), (1.0, 1.0)),
        check::check_line(0.5, f64::INFINITY, (0.0, 0.0), (1.0, 1.0)),
        check::check_shares(&[1.0], 0, &[1.0]),
        check::check_shares(&[n], 1, &[1.0]),
        check::check_sigmoid(&[n], &[true], None, &[0.0], 0.0),
        check::check_sigmoid(&[1.0], &[], None, &[0.0], 0.0),
        check::check_sigmoid(&[], &[], None, &[], 0.0),
        check::check_probabilities(&[], &[], 0.0, 0.0, &[]),
        check::check_softmax(&logits_of(&[1.0], 0), 1.0, &[1.0]),
        check::check_temperature(&logits_of(&[1.0, 2.0], 2), &[2], None, r, Place::Upper, 1.0, r, 1.0),
        check::check_temperature(&logits_of(&[], 0), &[], None, r, Place::Flat, 1.0, r, 1.0),
        check::check_temperature(&logits_of(&[n, 1.0], 2), &[0], None, r, Place::Upper, 1.0, r, 1.0),
    ];
    for (i, v) in all.iter().enumerate() {
        assert!(v.is_err(), "{i}");
    }
}
