//! Local descent, multistart, the certified search and Piyavskii-Shubert.
mod common;
mod fixtures;
use common::*;
use fixtures::*;
use nu_opt_global_direct::*;

#[test]
fn local_descent() {
    let mut n = 0;
    let mut rosen = |x: &[f64]| {
        n += 1;
        100.0 * (x[1] - x[0] * x[0]).powi(2) + (1.0 - x[0]).powi(2)
    };
    let o = LocalOptions::default();
    let r = polish(&mut rosen, &[-2.0; 2], &[2.0; 2], &[-1.2, 1.0], &o, &mut never()).unwrap();
    assert!(r.converged && r.f < 1e-10 && (r.x[0] - 1.0).abs() < 1e-4 && r.step <= 1e-7 && r.evals < 2000, "{r:?}");
    assert_eq!(r.evals, n);
    // a minimum on the boundary: x = 1/2, f = 1/4 + 100 (y - 1/4)^2 with y at 1/4
    let mut g = |x: &[f64]| 100.0 * (x[1] - x[0] * x[0]).powi(2) + (1.0 - x[0]).powi(2);
    let r = polish(&mut g, &[-2.0; 2], &[0.5, 2.0], &[-1.2, 1.0], &o, &mut never()).unwrap();
    assert!(r.x[0] == 0.5 && (r.x[1] - 0.25).abs() < 1e-6 && (r.f - 0.25).abs() < 1e-10, "{r:?}");
    // not smooth, and badly scaled
    let r = polish(&mut |x| (x[0] - 1.0).abs() + 1e-6 * (x[1] - 3e5).abs(), &[-5.0, 0.0], &[5.0, 1e6], &[0.0, 0.0], &o, &mut never()).unwrap();
    assert!(r.f < 1e-5, "{r:?}");
    let r = polish(&mut g, &[-2.0; 2], &[2.0; 2], &[-1.2, 1.0], &LocalOptions { max_evals: 30, ..o }, &mut never()).unwrap();
    assert!(r.evals == 30 && !r.converged);
    // the start is moved into the box; the coarser tolerance stops earlier
    let r = polish(&mut |x| x[0] * x[0], &[1.0], &[2.0], &[9.0], &LocalOptions { step_tol: 1e-2, step: 0.5, ..o }, &mut never()).unwrap();
    assert_eq!((r.x[0], r.f, r.step, r.converged), (1.0, 1.0, 1e-2, true));
    let r = polish(&mut |x| x[0], &[1.0], &[1.0], &[1.0], &o, &mut never()).unwrap();
    assert_eq!((r.f, r.evals, r.converged, r.step), (1.0, 1, true, 0.0)); // no poll: the step is not above step_tol
    let bad = |x0: &[f64], o: LocalOptions| polish(&mut |x| x[0].ln(), &[-1.0], &[2.0], x0, &o, &mut never()).unwrap_err();
    assert_eq!(bad(&[-1.0], o), Error::NoFeasiblePoint(1));
    assert_eq!(bad(&[1.0, 1.0], o), Error::Shape);
    assert_eq!(bad(&[f64::NAN], o), Error::NonFiniteBound(0));
    assert_eq!(bad(&[1.0], LocalOptions { step: 0.0, ..o }), Error::BadOption("step"));
    assert_eq!(bad(&[1.0], LocalOptions { max_evals: 0, ..o }), Error::BadOption("max_evals"));
    assert_eq!(polish(&mut |x| x[0], &[0.0], &[1.0], &[1.0], &o, &mut || true), Err(Error::Cancelled));
}

/// The differences at and near the bounds steer the descent: number of evaluations.
#[test]
fn local_descent_from_the_edges() {
    let count = |x0: [f64; 2], c: [f64; 2]| {
        let mut f = |x: &[f64]| (x[0] - c[0]).powi(2) + 3.0 * (x[1] - c[1]).powi(2) + (x[0] - c[0]) * (x[1] - c[1]);
        let r = polish(&mut f, &[0.0; 2], &[1.0; 2], &x0, &LocalOptions::default(), &mut never()).unwrap();
        assert!(r.converged && r.f < 1e-12, "{r:?}");
        r.evals
    };
    // from the lower corner, the upper corner, and closer to a bound than the first step
    let got = [count([0.0, 0.0], [0.6, 0.3]), count([1.0, 1.0], [0.6, 0.3]), count([0.003, 0.998], [0.4, 0.5])];
    assert_eq!(got, [57, 57, 55]); // this pack's own counts
}

#[test]
fn sampling_formulas() {
    for &(n, m, s, want) in DISTANCE {
        assert!((critical_distance(n, m, s) - want).abs() < 1e-13 * want, "{n} {m} {s}");
    }
    assert!(critical_distance(0, 5, 1.0).is_nan() && critical_distance(2, 0, 1.0).is_nan() && critical_distance(2, 5, -1.0).is_nan());
    // by hand: 11 = 1011b = 102t = 21 in base 5
    assert_eq!(halton(11, 3), [13.0 / 16.0, 19.0 / 27.0, 7.0 / 25.0]);
    assert_eq!((halton(0, 2), halton(1, 65)[64]), (vec![0.0, 0.0], 1.0 / 313.0));
    assert_eq!(halton(1, 64)[63], 1.0 / 311.0);
    // indices whose digits need more than 53 bits; the exact fractions are below 1
    for &(i, j, want) in RADICAL {
        let v = halton(i, 64)[j];
        assert!((v - want).abs() <= f64::EPSILON * want && v < 1.0, "{i} {j}: {v} {want}");
    }
    assert_eq!(halton(u64::MAX, 1), [1.0f64.next_down()]); // 1 - 2^-64, kept below 1
    assert!(halton(u64::MAX, 65).iter().all(|v| (0.0..1.0).contains(v)));
    assert_eq!((expected_minima(3, 40), expected_minima(3, 5)), (3.0 * 39.0 / 35.0, f64::INFINITY));
    assert_eq!((unseen_share(3, 40), unseen_share(3, 1)), (12.0 / 1560.0, f64::INFINITY));
}

#[test]
fn multistart_finds_the_minima() {
    // number of local minima: table 1 of Jones et al. for the Shekel functions and Branin
    for (k, w) in [(0, 5), (1, 7), (2, 10), (6, 3)] {
        let p = &problems()[k];
        let r = multistart(&mut |x| (p.f)(x), &p.lo, &p.hi, &Default::default(), &mut never()).unwrap();
        assert_eq!((r.minima.len(), r.stop, r.claim), (w, MultistartStop::Bayes, Claim::NoCertificate), "{}", p.name);
        assert!((r.minima[0].f - p.min).abs() < 1e-12 * p.min.abs().max(1.0));
        assert!(r.minima[0].converged && r.minima.windows(2).all(|m| m[0].f <= m[1].f));
        assert_eq!(r.minima.iter().map(|m| m.searches).sum::<usize>(), r.searches);
        assert_eq!(r.samples, 100 * r.rounds);
        assert_eq!(r.reduced, 20 * r.rounds);
        assert_eq!(r.minima.iter().map(|m| m.members).sum::<usize>(), r.reduced);
        assert_eq!(r.distance, critical_distance(p.lo.len(), r.samples, 1.0));
        assert_eq!((r.expected, r.unseen), (expected_minima(w, r.reduced), unseen_share(w, r.reduced)));
        // the rule holds now and did not hold a round earlier with as many minima
        assert!(r.expected < w as f64 + 0.5);
        if k < 3 {
            let x = MINIMA[k].1;
            assert!(r.minima[0].x.iter().zip(x).all(|(a, b)| (a - b).abs() < 1e-5));
        }
    }
    let p = &problems()[6];
    let run = |o: MultistartOptions| multistart(&mut |x| (p.f)(x), &p.lo, &p.hi, &o, &mut never()).unwrap();
    let d = MultistartOptions::default();
    let r = run(MultistartOptions { bayes: false, max_rounds: 4, samples: 50, keep: 0.3, sigma: 2.0, skip: 7, ..d });
    assert_eq!((r.stop, r.rounds, r.samples, r.reduced), (MultistartStop::Rounds, 4, 200, 60));
    assert_eq!(r.distance, critical_distance(2, 200, 2.0));
    let r = run(MultistartOptions { max_evals: 333, ..d });
    assert!(r.stop == MultistartStop::Evaluations && r.evals <= 333);
    // everything within the whole box is one minimum
    assert_eq!(run(MultistartOptions { merge_tol: 1.0, ..d }).minima.len(), 1);
    // skip moves the sample, local options reach the searches
    let mut first = Vec::new();
    let o = MultistartOptions { skip: 11, samples: 1, max_rounds: 1, bayes: false, keep: 1.0, local: LocalOptions { max_evals: 3, ..Default::default() }, ..d };
    let r = multistart(
        &mut |x| {
            first.push(x.to_vec());
            x[0]
        },
        &[0.0; 2],
        &[1.0; 2],
        &o,
        &mut never(),
    )
    .unwrap();
    assert_eq!((first[0].clone(), r.evals, r.minima[0].converged, r.unseen, r.expected), (vec![13.0 / 16.0, 19.0 / 27.0], 4, false, f64::INFINITY, f64::INFINITY));
    // failed points are counted and left out
    let r = multistart(&mut |x| if x[0] < 0.5 { f64::NAN } else { x[0] }, &[0.0], &[1.0], &d, &mut never()).unwrap();
    assert!(r.failed * 2 >= r.samples - 2 && r.failed * 2 <= r.samples + 2 && r.minima[0].f < 0.5 + 1e-6);
    let e = |o: MultistartOptions| multistart(&mut |_| f64::NAN, &[0.0], &[1.0], &o, &mut never()).unwrap_err();
    assert_eq!(e(d), Error::NoFeasiblePoint(2000));
    assert_eq!(e(MultistartOptions { samples: 0, ..d }), Error::BadOption("samples"));
    assert_eq!(e(MultistartOptions { keep: 0.0, ..d }), Error::BadOption("keep"));
    assert_eq!(e(MultistartOptions { sigma: 0.0, ..d }), Error::BadOption("sigma"));
    assert_eq!(e(MultistartOptions { max_rounds: 0, ..d }), Error::BadOption("max_rounds"));
    assert_eq!(e(MultistartOptions { merge_tol: -1.0, ..d }), Error::BadOption("merge_tol"));
    assert_eq!(e(MultistartOptions { max_evals: 0, ..d }), Error::BadOption("max_evals"));
    assert_eq!(e(MultistartOptions { skip: u64::MAX, ..d }), Error::TooLarge("skip"));
    assert_eq!(multistart(&mut |_| 0.0, &[0.0], &[1.0], &d, &mut || true), Err(Error::Cancelled));
    let r = multistart(&mut |x| x[0], &[3.0], &[3.0], &d, &mut never()).unwrap();
    assert_eq!((r.minima.len(), r.minima[0].f), (1, 3.0));
}

/// The minimum is enclosed, and the minimiser is in a kept box.
fn sound(c: &Certified, x: &[f64], f: f64, ulps: f64) {
    let pad = ulps * f64::EPSILON * f.abs();
    assert!(c.lower - pad <= f && f <= c.upper + pad, "{} {} {f}", c.lower, c.upper);
    assert!(c.boxes.iter().any(|b| x.iter().enumerate().all(|(i, &t)| b.lo[i] - 1e-15 * t.abs() <= t && t <= b.hi[i] + 1e-15 * t.abs())));
    assert_eq!(c.lower, c.boxes[0].bound);
    assert!(c.boxes.windows(2).all(|w| w[0].bound <= w[1].bound));
}

#[test]
fn certified_minima_of_the_nine_functions() {
    for (k, p) in problems().iter().enumerate() {
        let t = tape_of(p.name);
        let c = certified(&t, &p.lo, &p.hi, &Default::default(), &mut never()).unwrap();
        assert_eq!((c.stop, c.claim), (CertifiedStop::Converged, Claim::Enclosure));
        sound(&c, MINIMA[k].1, MINIMA[k].2, 1.0);
        assert!(c.upper - c.lower <= 1.0000001e-8 && c.upper - MINIMA[k].2 < 1e-12 * p.min.abs().max(1.0), "{}", p.name);
        assert!(t.eval(&c.x) <= c.upper + 1e-13 * p.min.abs());
        for b in &c.boxes {
            assert!((0..p.lo.len()).all(|i| b.hi[i] - b.lo[i] <= 1.0000001e-4 * (p.hi[i] - p.lo[i])));
        }
        assert!(c.discarded.is_empty() && c.by_bound > 0 && c.examined < 20_000);
    }
}

fn tape1(f: impl Fn(&mut Tape, Node) -> Node) -> Tape {
    let mut t = Tape::new(1);
    let x = t.var(0);
    let r = f(&mut t, x);
    t.finish(r);
    t
}

#[test]
fn certified_tests_and_options() {
    let run = |t: &Tape, lo: f64, hi: f64, o: CertifiedOptions| certified(t, &[lo], &[hi], &o, &mut never()).unwrap();
    let d = CertifiedOptions { keep_discarded: 1000, start_evals: 0, ..Default::default() };
    // monotone: one box, cut to the face x = 1 and x = 3
    let e = tape1(|t, x| t.exp(x));
    let c = run(&e, 1.0, 3.0, d);
    sound(&c, &[1.0], 1f64.exp(), 1.0);
    assert_eq!((c.by_monotone, c.examined, c.boxes.len()), (1, 2, 1));
    assert_eq!(c.discarded, [Discarded { lo: vec![1.0], hi: vec![3.0], reason: Reason::Monotone(0) }]);
    assert_eq!((c.boxes[0].lo[0], c.boxes[0].hi[0]), (1.0, 1.0));
    let m = tape1(|t, x| {
        let y = t.neg(x);
        t.exp(y)
    });
    let c = run(&m, 1.0, 3.0, d);
    sound(&c, &[3.0], (-3f64).exp(), 1.0);
    // concave: x - x^2 on [-1, 3/2] goes to its two ends
    let q = tape1(|t, x| {
        let y = t.powi(x, 2);
        t.sub(x, y)
    });
    let c = run(&q, -1.0, 1.5, CertifiedOptions { second_order: true, ..d });
    sound(&c, &[-1.0], -2.0, 0.0);
    assert_eq!((c.by_concave, c.examined, c.discarded[0].reason), (1, 3, Reason::Concave(0)));
    let c = run(&q, -1.0, 1.5, d);
    assert!(c.by_concave == 0 && c.by_monotone > 0);
    sound(&c, &[-1.0], -2.0, 0.0);
    // a kink at the minimiser: |x - 1/3| + x^2, minimum 1/9
    let k = tape1(|t, x| {
        let (a, b) = (t.constant(1.0), t.constant(3.0));
        let a = t.div(a, b);
        let a = t.sub(x, a);
        let a = t.abs(a);
        let b = t.powi(x, 2);
        t.add(a, b)
    });
    for first_order in [true, false] {
        let c = run(&k, -1.0, 2.0, CertifiedOptions { first_order, ..d });
        sound(&c, &[1.0 / 3.0], 1.0 / 9.0, 1.0);
        assert!(c.upper - c.lower <= 1.0000001e-8 && c.stop == CertifiedStop::Converged);
        assert_eq!(c.by_monotone > 0, first_order);
    }
    // a partial domain: x - log x on [-1, 3], minimum 1 at 1, undefined for x <= 0
    let l = tape1(|t, x| {
        let y = t.log(x);
        t.sub(x, y)
    });
    let c = run(&l, -1.0, 3.0, d);
    sound(&c, &[1.0], 1.0, 0.0);
    assert!(c.by_undefined > 0 && c.stop == CertifiedStop::Converged && c.upper - c.lower < 1.1e-8);
    // x log x next to 0 has no finite interval bound (0 times infinity): valid, but wide
    let w = tape1(|t, x| {
        let y = t.log(x);
        t.mul(x, y)
    });
    let c = run(&w, 0.0, 2.0, CertifiedOptions { max_boxes: 500, ..d });
    assert!(c.lower == f64::NEG_INFINITY && c.upper >= -(-1f64).exp() && c.stop != CertifiedStop::Converged);
    let c = run(&w, 1e-3, 2.0, d);
    sound(&c, &[(-1f64).exp()], -(-1f64).exp(), 1.0);
    assert!(c.stop == CertifiedStop::Converged);
    // undefined everywhere
    let c = run(&l, -2.0, -1.0, d);
    assert_eq!((c.stop, c.lower, c.upper, c.boxes.len(), c.x.len()), (CertifiedStop::Undefined, f64::INFINITY, f64::INFINITY, 0, 0));
    // unbounded below: log on [0, 1]
    let g = tape1(|t, x| t.log(x));
    let c = run(&g, 0.0, 1.0, CertifiedOptions { max_boxes: 200, ..d });
    assert_eq!(c.lower, f64::NEG_INFINITY);
    // budgets and tolerances
    let p = &problems()[5];
    let t = tape_of("GP");
    let b = |max_boxes, f_tol, x_tol| certified(&t, &p.lo, &p.hi, &CertifiedOptions { max_boxes, f_tol, x_tol, ..Default::default() }, &mut never()).unwrap();
    let c = b(500, 1e-8, 1e-4);
    assert_eq!(c.stop, CertifiedStop::Budget);
    assert!((500..=502).contains(&c.examined));
    sound(&c, &[0.0, -1.0], 3.0, 0.0);
    let (w, n) = (b(100_000, 1.0, 1.0), b(100_000, 1.0, 1e-3));
    assert!(w.upper - w.lower <= 1.0 && w.upper - w.lower > 1e-6 && w.examined < n.examined && w.boxes[0].hi[0] - w.boxes[0].lo[0] > 4e-3);
    // tolerances no double can meet
    let c = run(&k, -1.0, 2.0, CertifiedOptions { f_tol: 0.0, x_tol: 1e-300, ..d });
    assert_eq!(c.stop, CertifiedStop::Resolution);
    sound(&c, &[1.0 / 3.0], 1.0 / 9.0, 1.0);
    // a fixed variable
    let mut t = Tape::new(2);
    let (x, y) = (t.var(0), t.var(1));
    let r = t.sub(x, y);
    let r = t.powi(r, 2);
    t.finish(r);
    let c = certified(&t, &[0.25, -1.0], &[0.25, 1.0], &d, &mut never()).unwrap();
    sound(&c, &[0.25, 0.25], 0.0, 0.0);
}

#[test]
fn certified_errors() {
    let t = tape1(|t, x| t.sin(x));
    let d = CertifiedOptions::default();
    let run = |t: &Tape, o: CertifiedOptions| certified(t, &[0.0], &[1.0], &o, &mut never()).unwrap_err();
    assert_eq!(run(&Tape::new(1), d), Error::BadTape("no result set"));
    assert_eq!(run(&t, CertifiedOptions { f_tol: f64::NAN, ..d }), Error::BadOption("f_tol"));
    assert_eq!(run(&t, CertifiedOptions { x_tol: 0.0, ..d }), Error::BadOption("x_tol"));
    assert_eq!(run(&t, CertifiedOptions { max_boxes: 0, ..d }), Error::BadOption("max_boxes"));
    assert_eq!(certified(&t, &[0.0; 2], &[1.0; 2], &d, &mut never()), Err(Error::Shape));
    assert_eq!(certified(&t, &[2.0], &[1.0], &d, &mut never()), Err(Error::CrossedBounds(0)));
    assert_eq!(certified(&t, &[0.0], &[1.0], &d, &mut || true), Err(Error::Cancelled));
}

#[test]
fn piyavskii_shubert() {
    let l = 13.0 / 3.0 + 1e-15;
    let mut f = |x: f64| x.sin() + (10.0 * x / 3.0).sin();
    let d = PiyavskiiOptions { tol: 1e-4, f_err: 4e-15, max_evals: 100_000 };
    let r = piyavskii(&mut f, 2.7, 7.5, l, &d, &mut never()).unwrap();
    assert!(r.converged && r.claim == Claim::Enclosure && r.upper - r.lower <= 1e-4);
    assert!(r.lower <= P1.1 && P1.1 <= r.upper && (r.x - P1.0).abs() < 1e-2 && r.f == f(r.x) && r.evals == 417);
    assert!(r.candidates.iter().any(|c| c.0 <= P1.0 && P1.0 <= c.1));
    assert!(r.candidates.windows(2).all(|w| w[0].1 < w[1].0) && r.candidates.iter().all(|c| (c.0 - P1.0).abs() < 0.05));
    // by hand: |x| on [-1, 2] with L = 1 and values at the ends has the exact peak at 0
    let r = piyavskii(&mut |x| x.abs(), -1.0, 2.0, 1.0, &PiyavskiiOptions { tol: 0.0, f_err: 0.0, max_evals: 3 }, &mut never()).unwrap();
    assert_eq!((r.x, r.f, r.evals), (0.0, 0.0, 3));
    assert!(r.lower <= 0.0 && r.lower >= -1e-15 && r.upper == 0.0);
    assert!(r.candidates.len() == 1 && r.candidates[0].0 <= 0.0 && r.candidates[0].1 >= 0.0 && r.candidates[0].1 - r.candidates[0].0 < 1e-14);
    // after the two ends only: the peak (1 + 2)/2 - L 3/2 at x = (2 - 1)/(2 L) + 1/2
    let r = piyavskii(&mut |x| x.abs(), -1.0, 2.0, 2.0, &PiyavskiiOptions { tol: 0.0, f_err: 0.25, max_evals: 2 }, &mut never()).unwrap();
    assert!((r.lower + 1.75).abs() < 1e-14 && r.lower <= -1.75 && r.upper == 1.25 && !r.converged);
    // the cones pass 1.25 at x = -1 (value 1) and at 2 - (2 - 0.25 - 1.25)/2
    assert!(r.candidates[0].0 == -1.0 && (r.candidates[0].1 - 1.75).abs() < 1e-14 && r.candidates[0].1 >= 1.75);
    // a constant that is too small is found out, one that is just right is not
    // (also at the two ends alone, where f rises and where it falls)
    for slope in [3.0, -3.0] {
        let r = piyavskii(&mut |x| slope * x, 0.0, 1.0, 2.9, &d, &mut never());
        assert_eq!(r, Err(Error::LipschitzViolated { x1: 0.0, x2: 1.0 }));
    }
    assert!(matches!(piyavskii(&mut f, 2.7, 7.5, 1.0, &d, &mut never()), Err(Error::LipschitzViolated { .. })));
    assert!(piyavskii(&mut |x| 3.0 * x, 0.1, 0.7, 3.0, &PiyavskiiOptions { f_err: 1e-15, ..d }, &mut never()).unwrap().converged);
    let r = piyavskii(&mut |_| 5.0, 0.0, 1.0, 0.0, &d, &mut never()).unwrap();
    assert!(r.converged && r.f == 5.0 && r.candidates == [(0.0, 1.0)]);
    let r = piyavskii(&mut |x| x, 2.0, 2.0, 1.0, &d, &mut never()).unwrap();
    assert_eq!((r.x, r.f, r.evals, r.candidates.clone()), (2.0, 2.0, 1, vec![(2.0, 2.0)]));
    assert!(r.converged && r.lower <= 2.0 - 4e-15 && r.upper >= 2.0 + 4e-15);
    // no double between neighbours
    let r = piyavskii(&mut |x| x, 1.0, 1.0f64.next_up(), 1.0, &PiyavskiiOptions { tol: 0.0, ..d }, &mut never()).unwrap();
    assert!(r.evals == 2 && !r.converged);
    let e = |a, b, l, o| piyavskii(&mut |x: f64| x.ln(), a, b, l, &o, &mut never()).unwrap_err();
    assert_eq!(e(-1.0, 1.0, 1.0, d), Error::NonFiniteValue(-1.0));
    assert_eq!(e(1.0, 0.0, 1.0, d), Error::CrossedBounds(0));
    assert_eq!(e(f64::NAN, 0.0, 1.0, d), Error::NonFiniteBound(0));
    assert_eq!(e(1.0, 2.0, -1.0, d), Error::BadOption("Lipschitz constant"));
    assert_eq!(e(1.0, 2.0, 1.0, PiyavskiiOptions { tol: -1.0, ..d }), Error::BadOption("tol"));
    assert_eq!(e(1.0, 2.0, 1.0, PiyavskiiOptions { f_err: -1.0, ..d }), Error::BadOption("f_err"));
    assert_eq!(e(1.0, 2.0, 1.0, PiyavskiiOptions { max_evals: 1, ..d }), Error::BadOption("max_evals"));
    assert_eq!(piyavskii(&mut |x| x, 0.0, 1.0, 1.0, &d, &mut || true), Err(Error::Cancelled));
}
