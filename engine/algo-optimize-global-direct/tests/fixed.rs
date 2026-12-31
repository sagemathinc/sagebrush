//! Whole results, every field, against fixed numbers of second programs
//! (check/replay.py and the replays of check/check.py: exact rationals or 50
//! digits; written by check/fixtures.py), and the defaults, limits and
//! messages, which SPEC.md states.  "Own" marks a count only this pack gives.
mod common;
mod fixtures;
use common::*;
use fixtures as fx;
use nu_opt_global_direct::*;

fn near(a: f64, b: f64, tol: f64) -> bool {
    a == b || (a - b).abs() <= tol * (1.0 + b.abs())
}
fn all_near(a: &[f64], b: &[f64], tol: f64) -> bool {
    a.len() == b.len() && a.iter().zip(b).all(|(p, q)| near(*p, *q, tol))
}
fn hid(x: &[f64]) -> f64 {
    if x[0] + x[1] < 0.7 { f64::NAN } else { (x[0] - 0.3).powi(2) + 2.0 * (x[1] - 0.25).powi(2) - 1.0 }
}

#[test]
fn direct_every_field() {
    let mut ps = problems();
    ps.push(Problem { name: "STRIP", f: |x| if (x[0] - 0.5).abs() > 0.2 { f64::NAN } else { 3.0 * x[1] + x[0] }, lo: vec![0.0; 2], hi: vec![1.0; 2], min: 0.0, jones: [0; 2] });
    ps.push(Problem { name: "FAR", f: |x| if (x[0] - 0.5).abs().max((x[1] - 0.5).abs()) > 0.05 { f64::NAN } else { 2e6 }, lo: vec![0.0; 2], hi: vec![1.0; 2], min: 0.0, jones: [0; 2] });
    ps.push(Problem { name: "HID", f: hid, lo: vec![0.0; 2], hi: vec![1.0; 2], min: 0.0, jones: [0; 2] });
    for &(name, form, eps, iters, x, f, lo, hi, volume, side, coverage, evals, failed) in fx::DIRECT {
        let p = ps.iter().find(|p| p.name == name).unwrap();
        let (a, b) = (DirectOptions::original(), DirectOptions::locally_biased());
        let base = match form {
            "original" => a,
            "local" => b,
            "first" => DirectOptions { ties: Ties::First, ..a },
            _ => DirectOptions { size: SizeMeasure::LongestSide, ..a },
        };
        let o = DirectOptions { eps, max_iters: iters, volume_tol: 0.0, side_tol: 0.0, ..base };
        let r = direct(&mut |x| (p.f)(x), &p.lo, &p.hi, &o, &mut never()).unwrap();
        let ctx = format!("{name} {form} {r:?}");
        assert!(all_near(&r.x, x, 1e-14) && near(r.f, f, 1e-13), "{ctx}");
        assert!(all_near(&r.lo, lo, 1e-14) && all_near(&r.hi, hi, 1e-14), "{ctx}");
        assert!(near(r.volume / volume, 1.0, 1e-14) && near(r.side / side, 1.0, 1e-14) && near(r.coverage, coverage, 1e-15), "{ctx}");
        assert_eq!((r.evals, r.failed, r.iterations, r.stop), (evals, failed, iters, DirectStop::Iterations), "{ctx}");
        assert_eq!((r.claim, r.partition), (Claim::NoCertificate, None));
    }
}

#[test]
fn piyavskii_every_field() {
    for &(name, l, tol, f_err, max_evals, evals, x, f, lower, upper, candidates) in fx::PIY {
        let (mut g, a, b): (fn(f64) -> f64, _, _) = match name {
            "p1" => (|x| x.sin() + (10.0 * x / 3.0).sin(), 2.7, 7.5),
            _ => (|x| (x - 1.0 / 3.0).abs() + (4.0 * x).sin().abs() / 2.0, -1.0, 2.0),
        };
        let r = piyavskii(&mut g, a, b, l, &PiyavskiiOptions { tol, f_err, max_evals }, &mut never()).unwrap();
        assert_eq!((r.evals, r.converged, r.claim), (evals, evals < max_evals, Claim::Enclosure), "{r:?}");
        assert!(near(r.x, x, 1e-13) && near(r.f, f, 1e-14) && near(r.lower, lower, 1e-14) && near(r.upper, upper, 1e-14), "{r:?}");
        assert_eq!(r.candidates.len(), candidates.len());
        assert!(r.candidates.iter().zip(candidates).all(|(p, q)| near(p.0, q.0, 1e-13) && near(p.1, q.1, 1e-13)), "{r:?}");
    }
}

/// x^4 - 3 x^2 + x y + y^2 + y/2, the operations as in check/replay.py.
fn poly() -> Tape {
    let mut t = Tape::new(2);
    let (x, y) = (t.var(0), t.var(1));
    let (x4, x2) = (t.powi(x, 4), t.powi(x, 2));
    let c = t.constant(3.0);
    let m = t.mul(c, x2);
    let s = t.sub(x4, m);
    let m = t.mul(x, y);
    let s = t.add(s, m);
    let y2 = t.powi(y, 2);
    let s = t.add(s, y2);
    let c = t.constant(0.5);
    let m = t.mul(c, y);
    let s = t.add(s, m);
    t.finish(s);
    t
}

/// (x - 1)^2 + 100 (y - x^2)^2, the operations as in check/replay.py.
fn rosen_tape() -> Tape {
    let mut t = Tape::new(2);
    let (x, y) = (t.var(0), t.var(1));
    let c = t.constant(1.0);
    let s = t.sub(x, c);
    let a = t.powi(s, 2);
    let q = t.powi(x, 2);
    let s = t.sub(y, q);
    let s = t.powi(s, 2);
    let c = t.constant(100.0);
    let b = t.mul(c, s);
    let r = t.add(a, b);
    t.finish(r);
    t
}

/// 16384 (x - 1/4)^2 + y^4 - y, the operations as in check/replay.py.
fn steep_tape() -> Tape {
    let mut t = Tape::new(2);
    let (x, y) = (t.var(0), t.var(1));
    let c = t.constant(0.25);
    let s = t.sub(x, c);
    let s = t.powi(s, 2);
    let c = t.constant(16384.0);
    let a = t.mul(c, s);
    let y4 = t.powi(y, 4);
    let s = t.add(a, y4);
    let r = t.sub(s, y);
    t.finish(r);
    t
}

/// Kept and thrown-away boxes cover the search box, whatever ended the search: the
/// areas (exact in doubles; a face has none) add up, and each test counts what it lists.
#[test]
fn no_box_vanishes() {
    let area = |lo: &[f64], hi: &[f64]| (hi[0] - lo[0]) * (hi[1] - lo[1]);
    let ps = problems();
    let run = |t: &Tape, lo: &[f64], hi: &[f64], start_evals, max_boxes, first_order| {
        let o = CertifiedOptions { max_boxes, start_evals, first_order, keep_discarded: usize::MAX, ..Default::default() };
        let r = certified(t, lo, hi, &o, &mut never()).unwrap();
        let kept: f64 = r.boxes.iter().map(|b| area(&b.lo, &b.hi)).sum();
        let gone: f64 = r.discarded.iter().map(|b| area(&b.lo, &b.hi)).sum();
        assert_eq!(kept + gone, area(lo, hi), "{max_boxes}");
        assert!(r.boxes.iter().all(|b| b.bound <= r.upper));
        let n = |f: fn(&Reason) -> bool| r.discarded.iter().filter(|b| f(&b.reason)).count();
        assert_eq!((r.by_bound, r.by_monotone), (n(|b| *b == Reason::Bound), n(|b| matches!(b, Reason::Monotone(_)))));
        assert_eq!(r.discarded.len(), r.by_bound + r.by_monotone + r.by_undefined + r.by_concave);
    };
    let (shu, c6) = (&ps[8], &ps[7]);
    run(&tape_of("SHU"), &shu.lo, &shu.hi, 2000, 691, true);
    run(&tape_of("C6"), &c6.lo, &c6.hi, 0, 229, true);
    run(&tape_of("C6"), &c6.lo, &c6.hi, 0, 461, false);
    for max_boxes in 1..200 {
        run(&rosen_tape(), &[-2.0; 2], &[2.0; 2], 0, max_boxes, true);
    }
}

#[test]
fn certified_every_field() {
    let t = poly();
    let (rosen, steep) = (rosen_tape(), steep_tape());
    let pick = |f| match f {
        "poly" => &t,
        "rosen" => &rosen,
        _ => &steep,
    };
    for c in fx::CERT {
        let o = CertifiedOptions {
            f_tol: c.f_tol,
            x_tol: c.x_tol,
            max_boxes: c.max_boxes,
            start_evals: 0,
            first_order: c.first,
            second_order: c.second,
            keep_discarded: if c.f != "rosen" { 6 } else { usize::MAX },
        };
        let r = certified(pick(c.f), &c.lo, &c.hi, &o, &mut never()).unwrap();
        assert_eq!((r.examined, [r.by_undefined, r.by_bound, r.by_monotone, r.by_concave]), (c.examined, c.by), "{r:?}");
        assert_eq!((format!("{:?}", r.stop).as_str(), r.claim, r.boxes.len()), (c.stop, Claim::Enclosure, c.kept));
        assert!(near(r.lower, c.lower, 1e-14) && near(r.upper, c.upper, 1e-14) && r.x == c.x, "{r:?}");
        assert!(r.lower <= c.lower && c.upper <= r.upper);
        for (b, w) in r.boxes.iter().zip(c.boxes) {
            assert!(b.lo == w.0 && b.hi == w.1 && b.bound <= w.2 && near(b.bound, w.2, 1e-14), "{b:?} {w:?}");
        }
        assert_eq!(r.discarded.len(), c.by.iter().sum::<usize>().min(o.keep_discarded));
        let skip = if c.f != "rosen" { 0 } else { r.discarded.len() - c.gone.len() };
        for (b, w) in r.discarded[skip..].iter().zip(c.gone) {
            let reason = match w.2 {
                "Bound" => Reason::Bound,
                "Monotone" => Reason::Monotone(w.3),
                _ => Reason::Concave(w.3),
            };
            assert!(b.lo == w.0 && b.hi == w.1 && b.reason == reason, "{b:?} {w:?}");
        }
    }
    // a search for a good point first: `upper` is then the minimum itself, not a value 2e-8 above it
    let o = CertifiedOptions { f_tol: fx::CERT[0].f_tol, x_tol: 0.0625, ..Default::default() };
    let r = certified(&t, &[-2.0, -1.5], &[2.0, 2.0], &o, &mut never()).unwrap();
    assert!(near(r.upper, fx::POLY_MIN, 1e-14) && r.upper >= fx::POLY_MIN && fx::CERT[0].upper > fx::POLY_MIN + 1e-8, "{r:?}");
}

#[test]
fn a_tape_and_its_derivatives() {
    let t = poly();
    for (lo, hi, range, g, d) in fx::POLY {
        let b = [Iv { lo: lo[0], hi: hi[0] }, Iv { lo: lo[1], hi: hi[1] }];
        let e = t.enclose(&b).unwrap();
        assert!(e.defined && e.lipschitz && e.smooth);
        let (tg, td) = (t.gradient(&b).unwrap(), t.curvatures(&b).unwrap());
        for (got, want) in [(e.range, *range), (tg[0], g[0]), (tg[1], g[1]), (td[0], d[0]), (td[1], d[1])] {
            assert!(got.lo <= want.lo && want.hi <= got.hi && near(got.lo, want.lo, 1e-14) && near(got.hi, want.hi, 1e-14), "{got:?} {want:?}");
        }
    }
    // f(5/4, -7/8) = 625/256 - 75/16 - 35/32 + 49/64 - 7/16 = -771/256, by hand
    assert_eq!(t.eval(&[1.25, -0.875]), -771.0 / 256.0);
    // every operation as it is recorded
    let mut t = Tape::new(2);
    assert!(t.is_empty() && t.check() == Err(Error::BadTape("no result set")));
    let (x, y) = (t.var(0), t.var(1));
    let c = t.constant(2.5);
    let e = t.enclosed(Iv::pi());
    let d = t.decimal("0.5");
    let (a, s, m) = (t.add(x, y), t.sub(x, c), t.mul(x, e));
    let sq = t.mul(y, y);
    let (q, n) = (t.div(d, y), t.neg(x));
    let _ = (t.powi(n, 3), t.powf(a, 1.5), t.sqrt(s), t.exp(m), t.log(sq), t.sin(q), t.cos(q), t.abs(q));
    t.finish(a);
    let half = Iv { lo: 0.5f64.next_down(), hi: 0.5f64.next_up() };
    use Op::*;
    let want = [
        Var(0), Var(1), Const(Iv::point(2.5)), Const(Iv::pi()), Const(half), Add(0, 1), Sub(0, 2), Mul(0, 3), Powi(1, 2), Div(4, 1), Neg(0),
        Powi(10, 3), Powf(5, 1.5), Sqrt(6), Exp(7), Log(8), Sin(9), Cos(9), Abs(9),
    ];
    assert_eq!((t.ops(), t.len(), t.nvars(), t.is_empty(), t.check()), (&want[..], 19, 2, false, Ok(())));
}

#[test]
fn multistart_every_field() {
    for &(top, samples, keep, sigma, max_rounds, skip, bayes, drawn, failed, rounds, searches, reduced, distance, expected, unseen, stop, minima) in fx::MULTI {
        let o = MultistartOptions { samples, keep, sigma, max_rounds, skip, bayes, ..Default::default() };
        let mut calls = 0;
        let mut f = |x: &[f64]| {
            calls += 1;
            if x[1] > top { f64::NAN } else { branin(x) }
        };
        let r = multistart(&mut f, &[-5.0, 0.0], &[10.0, 15.0], &o, &mut never()).unwrap();
        assert_eq!((r.samples, r.failed, r.rounds, r.searches, r.reduced), (drawn, failed, rounds, searches, reduced), "{r:?}");
        assert!(near(r.distance, distance, 1e-15) && near(r.expected, expected, 1e-15) && near(r.unseen, unseen, 1e-16));
        assert_eq!((format!("{:?}", r.stop).as_str(), r.claim, r.evals), (stop, Claim::NoCertificate, calls));
        let mut m = r.minima.clone();
        m.sort_by(|a, b| a.x[0].total_cmp(&b.x[0]));
        for (m, w) in m.iter().zip(minima) {
            assert_eq!((m.searches, m.members, m.converged), (w.1, w.2, true), "{r:?}");
            // the values: minima of Branin (the entry, 0.39788735772973816)
            assert!((m.x[0] - w.0).abs() < 1e-5 && near(m.f, 0.39788735772973816, 1e-13));
        }
        assert_eq!(m.len(), minima.len());
    }
}

#[test]
fn defaults() {
    let a = DirectOptions::original();
    let want = DirectOptions {
        eps: 1e-4,
        size: SizeMeasure::HalfDiagonal,
        ties: Ties::All,
        max_evals: 20_000,
        max_iters: 1_000,
        volume_tol: 1e-16,
        side_tol: 1e-6,
        f_star: None,
        f_rtol: 1e-4,
        keep_partition: false,
    };
    assert_eq!(a, want);
    assert_eq!(DirectOptions::locally_biased(), DirectOptions { size: SizeMeasure::LongestSide, ties: Ties::First, ..want });
    let local = LocalOptions { step: 1e-2, step_tol: 1e-7, max_evals: 20_000 };
    assert_eq!(LocalOptions::default(), local);
    let m = MultistartOptions { samples: 100, keep: 0.2, sigma: 1.0, max_rounds: 20, max_evals: 200_000, merge_tol: 1e-4, skip: 1, bayes: true, local };
    assert_eq!(MultistartOptions::default(), m);
    let c = CertifiedOptions { f_tol: 1e-8, x_tol: 1e-4, max_boxes: 1_000_000, start_evals: 2_000, first_order: true, second_order: false, keep_discarded: 0 };
    assert_eq!(CertifiedOptions::default(), c);
    assert_eq!(PiyavskiiOptions::default(), PiyavskiiOptions { tol: 1e-6, f_err: 0.0, max_evals: 100_000 });
}

/// Budgets have no upper end (the call gets as far as `cancel`); what is a true bound of the arithmetic, and the next value.
#[test]
fn limits() {
    let d = |n: usize, keep_partition| {
        let o = DirectOptions { max_evals: usize::MAX, max_iters: usize::MAX, keep_partition, ..DirectOptions::original() };
        direct(&mut |_| 0.0, &vec![0.0; n], &vec![1.0; n], &o, &mut || true).unwrap_err()
    };
    assert!([1, 64, 65, 1000].iter().all(|&n| d(n, false) == Error::Cancelled && d(n, true) == Error::Cancelled));
    let c = |n: usize, o: CertifiedOptions| {
        let mut t = Tape::new(n);
        let x = t.var(0);
        t.finish(x);
        certified(&t, &vec![0.0; n], &vec![1.0; n], &o, &mut || true).unwrap_err()
    };
    let o = CertifiedOptions::default();
    assert!([1, 65].iter().all(|&n| c(n, CertifiedOptions { max_boxes: usize::MAX, start_evals: usize::MAX, ..o }) == Error::Cancelled));
    assert!(c(1, CertifiedOptions { x_tol: 1.0, ..o }) == Error::Cancelled && c(1, CertifiedOptions { x_tol: 1.0f64.next_up(), ..o }) == Error::BadOption("x_tol"));
    let m = |o: MultistartOptions| multistart(&mut |_| 0.0, &[0.0], &[1.0], &o, &mut || true).unwrap_err();
    let o = MultistartOptions { samples: usize::MAX, max_rounds: usize::MAX, max_evals: 1000, ..MultistartOptions::default() };
    // the last index of the sample is skip + 999
    assert!(m(MultistartOptions { skip: u64::MAX - 1000, ..o }) == Error::Cancelled && m(MultistartOptions { skip: u64::MAX - 999, ..o }) == Error::TooLarge("skip"));
    let p = |max_evals| piyavskii(&mut |_| 0.0, 0.0, 1.0, 1.0, &PiyavskiiOptions { max_evals, ..Default::default() }, &mut || true).unwrap_err();
    assert!(p(2) == Error::Cancelled && p(1) == Error::BadOption("max_evals") && p(usize::MAX) == Error::Cancelled);
    // a node of a longer tape is none of this one, also where it is the next that this one will have, and in either place
    let mut other = Tape::new(1);
    let next = [other.var(0), other.var(0)][1];
    for left in [true, false] {
        let mut t = Tape::new(1);
        let x = t.var(0);
        let y = if left { t.sub(next, x) } else { t.sub(x, next) };
        t.finish(y);
        assert!(t.check().is_err());
    }
    // a tape as long as the caller makes it
    let mut t = Tape::new(1);
    let mut x = t.var(0);
    for _ in 1..70_000 {
        x = t.neg(x);
    }
    t.finish(x);
    assert_eq!((t.check(), t.eval(&[2.0])), (Ok(()), -2.0));
    let l = |step, step_tol| polish(&mut |_| 0.0, &[0.0], &[1.0], &[0.0], &LocalOptions { step, step_tol, max_evals: 9 }, &mut || true).unwrap_err();
    assert!(l(0.5, 1e-14) == Error::Cancelled && l(0.51, 1e-7) == Error::BadOption("step") && l(0.5, 0.9e-14) == Error::BadOption("step_tol"));
    assert!(l(0.5, 0.5) == Error::Cancelled && l(0.5, 0.51) == Error::BadOption("step_tol"));
}

#[test]
fn messages() {
    for (e, s) in [
        (Error::Shape, "the bounds must have the same nonzero length"),
        (Error::TooLarge("w"), "too large: w"),
        (Error::CrossedBounds(3), "lower bound above upper bound for variable 3"),
        (Error::NonFiniteBound(2), "bound of variable 2 is not finite"),
        (Error::BadOption("eps"), "option out of range: eps"),
        (Error::BadTape("w"), "bad expression: w"),
        (Error::NoFeasiblePoint(7), "none of the 7 sampled points has a finite value"),
        (Error::NonFiniteValue(0.5), "no finite value at 0.5"),
        (Error::LipschitzViolated { x1: 1.5, x2: 2.5 }, "the Lipschitz constant is too small, or f_err does not cover the rounding of f: see 1.5 and 2.5"),
        (Error::Cancelled, "cancelled"),
        (Error::OutOfMemory, "out of memory"),
    ] {
        assert_eq!(e.to_string(), s);
    }
}

/// -(x_1^2 + ... + x_n^2): concave along every variable, minima at the 2^n corners.
fn cap(n: usize) -> Tape {
    let mut t = Tape::new(n);
    let mut s = t.constant(0.0);
    for i in 0..n {
        let x = t.var(i);
        let q = t.mul(x, x);
        s = t.sub(s, q);
    }
    t.finish(s);
    t
}

#[test]
fn faces_obey_the_budget_and_cancel() {
    // [-1, 1]^n goes to 2^(n+1) - 1 boxes: the budget must hold inside that, for n = 64 too
    for (n, max_boxes) in [(3, 1), (3, 7), (10, 100), (20, 1000), (64, 1), (64, 500)] {
        let o = CertifiedOptions { max_boxes, start_evals: 0, second_order: true, ..Default::default() };
        let r = certified(&cap(n), &vec![-1.0; n], &vec![1.0; n], &o, &mut never()).unwrap();
        assert_eq!((r.examined, r.stop), (max_boxes, CertifiedStop::Budget));
        assert!(r.lower <= -(n as f64) && r.lower > -(n as f64) - 1e-9 && r.upper >= -(n as f64));
        // no corner is lost: 2^n of them, counted by the free sides of the boxes kept
        let corners: f64 = r.boxes.iter().map(|b| (0..n).map(|i| if b.lo[i] < b.hi[i] { 2.0 } else { 1.0 }).product::<f64>()).sum();
        assert_eq!(corners, 2f64.powi(n as i32));
        for stop in [1, 2, 3] {
            let mut asked = 0;
            let mut cancel = || {
                asked += 1;
                asked == stop
            };
            if stop <= max_boxes {
                assert_eq!(certified(&cap(n), &vec![-1.0; n], &vec![1.0; n], &o, &mut cancel), Err(Error::Cancelled));
                assert_eq!(asked, stop);
            }
        }
    }
    let o = CertifiedOptions { start_evals: 0, second_order: true, ..Default::default() };
    // asked once for each of the 15 boxes examined and of the 8 taken from the queue
    let mut asked = 0;
    let mut count = || {
        asked += 1;
        false
    };
    let r = certified(&cap(3), &[-1.0; 3], &[1.0; 3], &o, &mut count).unwrap();
    assert_eq!(asked, 23);
    assert_eq!((r.examined, r.by_concave, r.boxes.len(), r.stop, r.lower, r.upper), (15, 7, 8, CertifiedStop::Converged, -3.0, -3.0));
}

#[test]
fn multistart_never_loses_the_best_value() {
    let run = |max_evals, samples| {
        let mut best = (f64::INFINITY, vec![]);
        let o = MultistartOptions { max_evals, samples, ..Default::default() };
        let mut f = |x: &[f64]| {
            let v = (x[0] - 0.3).powi(2) + x[1] * x[1];
            if v < best.0 {
                best = (v, x.to_vec());
            }
            v
        };
        let r = multistart(&mut f, &[-1.0; 2], &[1.0; 2], &o, &mut never()).unwrap();
        assert_eq!((r.minima[0].f, &r.minima[0].x), (best.0, &best.1), "{max_evals}");
        r
    };
    // the budget ends before the first search: the best sampled point, and no claim that f has no value
    for max_evals in [1, 10, 50, 99, 100] {
        let r = run(max_evals, 100);
        assert_eq!((r.stop, r.evals, r.samples, r.failed, r.searches), (MultistartStop::Evaluations, max_evals, max_evals, 0, 0));
        assert_eq!((r.minima.len(), r.minima[0].searches, r.minima[0].members, r.minima[0].converged), (1, 0, 0, false));
        assert_eq!((r.expected, r.unseen), (f64::INFINITY, f64::INFINITY));
        assert_eq!(r.distance.is_nan(), max_evals < 100);
    }
    // Halton point 1 is (1/2, 1/3), so x = (0, -1/3) and f = 0.09 + 1/9
    assert!(near(run(1, 100).minima[0].f, 0.09 + 1.0 / 9.0, 1e-15));
    for max_evals in 101..300 {
        assert!(run(max_evals, 7).searches > 0);
    }
    // a function that has a value only the first time: 5 samples, then every search fails
    let mut n = 0;
    let mut f = |x: &[f64]| {
        n += 1;
        if n <= 5 { x[0] } else { f64::NAN }
    };
    let o = MultistartOptions { samples: 5, max_rounds: 1, keep: 1.0, ..Default::default() };
    let r = multistart(&mut f, &[0.0], &[1.0], &o, &mut never()).unwrap();
    // Halton points 1 to 5 in base 2: 1/2, 1/4, 3/4, 1/8, 5/8
    assert_eq!((r.minima.len(), r.minima[0].f, r.minima[0].searches, r.expected, r.unseen), (1, 0.125, 0, f64::INFINITY, f64::INFINITY));
    // only when no value at all is finite is that said
    let o = MultistartOptions { max_evals: 3, ..Default::default() };
    assert_eq!(multistart(&mut |_| f64::NAN, &[0.0], &[1.0], &o, &mut never()), Err(Error::NoFeasiblePoint(3)));
    // single linkage gives a lower point to the cluster of a higher minimum: it is still reported
    // a narrow hole at the Halton point 3/4 + 1/64 = 49/64 (index 35), found in round 2 beside the minimum at 0.78
    let hole = |x: &[f64]| if (x[0] - 49.0 / 64.0).abs() < 1e-9 { -1.0 } else { (x[0] - 0.78).abs() };
    let o = MultistartOptions { samples: 20, max_rounds: 2, bayes: false, sigma: 4.0, ..Default::default() };
    let r = multistart(&mut { hole }, &[0.0], &[1.0], &o, &mut never()).unwrap();
    assert_eq!((r.minima[0].x[0], r.minima[0].f, r.minima[0].searches, r.minima[0].converged), (49.0 / 64.0, -1.0, 0, false), "{r:?}");
    assert!(r.minima.len() == 2 && r.minima[1].f < 1e-6 && r.expected == expected_minima(1, r.reduced) && r.unseen == unseen_share(1, r.reduced));
}

#[test]
fn formulas_return_at_once_for_any_size() {
    // n = 65 and 1000: mpmath, 30 digits
    for (n, r) in [(65, 1.8826317628945848), (1000, 7.64453034851011435)] {
        assert!((critical_distance(n, 1000, 1.0) / r - 1.0).abs() < 1e-13);
    }
    assert!(critical_distance(1 << 32, 1000, 1.0).is_nan() && critical_distance(usize::MAX, 1000, 1.0).is_nan());
    assert!(critical_distance(64, usize::MAX, 1.0) > 0.0);
    // 0/0 never appears
    assert_eq!((expected_minima(0, 2), expected_minima(0, 3), unseen_share(0, 1), unseen_share(0, 2)), (f64::INFINITY, 0.0, f64::INFINITY, 0.0));
    assert!(expected_minima(usize::MAX, usize::MAX) == f64::INFINITY && unseen_share(1, usize::MAX) >= 0.0);
}

#[test]
fn the_upper_bound_is_reached_exactly() {
    // lo + (hi - lo) rounds below hi for these
    for (lo, hi) in [(-4.898619485211566, 5.275492379532281), (-6.281874682105646, 2.8458872586489115), (-3.4930869024800737, 7.432430148471102)] {
        assert!(lo + (hi - lo) < hi);
        let r = polish(&mut |x| -x[0], &[lo], &[hi], &[lo], &LocalOptions::default(), &mut never()).unwrap();
        assert_eq!((r.x[0], r.f, r.converged), (hi, -hi, true));
    }
}

/// Own counts of `polish`: any change of a formula of the descent shows here.
#[test]
fn polish_counts() {
    type F = fn(&[f64]) -> f64;
    let rosen: F = |x| 100.0 * (x[1] - x[0] * x[0]).powi(2) + (1.0 - x[0]).powi(2);
    let quart: F = |x| (x[0] - 0.3).powi(4) + (x[0] - x[1]).powi(2) + 0.5 * x[2] * x[2] + x[1];
    let kink: F = |x| (x[0] - 0.3).abs() + 2.0 * (x[1] + 0.2 * x[0]).abs();
    let o = LocalOptions::default();
    let run = |f: F, lo: &[f64], hi: &[f64], x0: &[f64], o: LocalOptions| {
        let r = polish(&mut { f }, lo, hi, x0, &o, &mut never()).unwrap();
        (r.evals, r.converged, r.step)
    };
    let got = [
        run(rosen, &[-2.0; 2], &[2.0; 2], &[-1.2, 1.0], o),
        run(rosen, &[-2.0; 2], &[0.5, 2.0], &[-1.2, 1.0], LocalOptions { step: 0.1, ..o }),
        run(quart, &[-1.0; 3], &[2.0; 3], &[1.0, -0.5, 1.5], o),
        run(kink, &[-1.0; 2], &[2.0; 2], &[1.0, 1.0], LocalOptions { step_tol: 1e-4, ..o }),
    ];
    assert_eq!(got.map(|g| g.0), [327, 231, 160, 1062], "{got:?}");
}

#[test]
fn polish_starts_with_the_side_of_the_best_rectangle() {
    let o = DirectOptions { max_iters: 3, ..DirectOptions::original() };
    let l = LocalOptions { step: 1e-3, ..Default::default() };
    let (d, p) = direct_polished(&mut branin, &[-5.0, 0.0], &[10.0, 15.0], &o, &l, &mut never()).unwrap();
    assert_eq!(d.side, 1.0 / 9.0);
    let at = |step| polish(&mut branin, &[-5.0, 0.0], &[10.0, 15.0], &d.x, &LocalOptions { step, ..l }, &mut never()).unwrap();
    assert!(p == at(d.side) && p.evals != at(1e-3).evals);
}

/// A constant: everything ties, and the points sampled first are kept and searched first.
#[test]
fn ties_go_to_the_first_sampled() {
    let o = MultistartOptions { samples: 10, max_rounds: 1, sigma: 1e-9, bayes: false, ..Default::default() };
    let r = multistart(&mut |_| 1.0, &[0.0], &[1.0], &o, &mut never()).unwrap();
    // Halton points 1 and 2 in base 2
    let x: Vec<f64> = r.minima.iter().map(|m| m.x[0]).collect();
    assert_eq!((x, r.reduced, r.searches), (vec![0.5, 0.25], 2, 2));
}

/// Every cell holds the value at its centre, computed here from its integers.
#[test]
fn cells_hold_the_values_at_their_centres() {
    let o = DirectOptions { max_iters: 6, keep_partition: true, ..DirectOptions::original() };
    let r = direct(&mut hid, &[0.0; 2], &[1.0; 2], &o, &mut never()).unwrap();
    for c in r.partition.unwrap() {
        let x: Vec<f64> = c.index.iter().zip(&c.level).map(|(&p, &k)| (p as f64 + 0.5) / 3f64.powi(k as i32)).collect();
        assert!(c.f.map_or(hid(&x).is_nan(), |f| near(f, hid(&x), 1e-14)), "{c:?}");
    }
}

/// By hand, for `direct`.
#[test]
fn direct_stops_by_hand() {
    // the points are 1/2, 5/6, 1/6 with f = 0.09, 0.40, 1/900; f* = 0 makes f_rtol absolute
    let o = DirectOptions { f_star: Some(0.0), f_rtol: 2e-3, ..DirectOptions::original() };
    let r = direct(&mut |x| (x[0] - 0.2).powi(2), &[0.0], &[1.0], &o, &mut never()).unwrap();
    assert_eq!((r.evals, r.iterations, r.stop), (3, 1, DirectStop::KnownMinimum));
    assert!(near(r.f, 1.0 / 900.0, 1e-15));
    // a constant in two variables: 1 rectangle, then 2 of 1 x 1/3 and 3 of 1/3 x 1/3; the two large ones
    // need 2 evaluations each.  Divided wholly or not at all; an iteration cut short counts if it divided one
    let run = |n: usize, max_evals| {
        let o = DirectOptions { max_evals, ..DirectOptions::original() };
        let r = direct(&mut |_| 1.0, &vec![0.0; n], &vec![1.0; n], &o, &mut never()).unwrap();
        (r.evals, r.iterations, r.stop)
    };
    let e = DirectStop::Evaluations;
    assert_eq!([4, 5, 6, 7, 8].map(|m| run(2, m)), [(1, 0, e), (5, 1, e), (5, 1, e), (7, 2, e), (7, 2, e)]);
    // up to 2 n - 1 evaluations stay unused
    assert_eq!((run(8, 16), run(8, 17)), ((1, 0, e), (17, 1, e)));
}

/// By hand, for `multistart`.
#[test]
fn multistart_by_hand() {
    let run = |f: fn(&[f64]) -> f64, o: MultistartOptions| multistart(&mut { f }, &[0.0], &[1.0], &o, &mut never()).unwrap();
    // the best 0.2 * 7 = 1.4 points, rounded up
    let d = MultistartOptions { samples: 7, max_rounds: 1, bayes: false, sigma: 1e-9, ..Default::default() };
    let r = run(|x| x[0], d);
    assert_eq!((r.reduced, r.searches), (2, 2));
    // both searches end exactly at the bound 0: one minimum, also with `merge_tol` = 0
    let r = run(|x| x[0], MultistartOptions { merge_tol: 0.0, ..d });
    assert_eq!((r.minima.len(), r.minima[0].x[0], r.minima[0].searches, r.minima[0].members), (1, 0.0, 2, 2));
    // everything is one minimum: the entry takes point, value and flag of a lower later search.  The
    // points are 1/2 (a minimum with f = 0) and 1/4 (f = 0.01, beside the lower one at 0.23)
    let f: fn(&[f64]) -> f64 = |x| (x[0] - 0.5).abs().min(3.0 * (x[0] - 0.23).abs() - 0.05);
    for (max_evals, first, second) in [(20_000, true, true), (60, false, true)] {
        let local = LocalOptions { max_evals, ..Default::default() };
        let p = [0.5, 0.25].map(|x| polish(&mut { f }, &[0.0], &[1.0], &[x], &local, &mut never()).unwrap());
        assert_eq!((p[0].f, p[0].converged, p[1].converged), (0.0, first, second));
        assert!(p[1].f < -0.049);
        let r = run(f, MultistartOptions { samples: 2, keep: 1.0, merge_tol: 1.0, local, ..d });
        assert_eq!(r.minima, [Minimum { x: p[1].x.clone(), f: p[1].f, searches: 2, members: 2, converged: second }]);
    }
}

/// A known limit (SPEC.md, section 3): an entry moves to a lower result, and the list is not compared again.
#[test]
fn minima_may_come_closer_than_merge_tol() {
    let c = 0.6888068755027356;
    let local = LocalOptions { step: 0.1, step_tol: 1e-6, max_evals: 8 };
    let o = MultistartOptions { samples: 12, keep: 1.0, sigma: 1e-3, max_rounds: 2, max_evals: 2000, merge_tol: 0.02, bayes: false, local, ..Default::default() };
    let r = multistart(&mut |x| 100.0 * (x[0] - c).powi(4) + 0.001 * (40.0 * x[0]).sin(), &[0.0], &[1.0], &o, &mut never()).unwrap();
    assert!(near(r.minima[0].x[0], 0.73125, 1e-14) && near(r.minima[1].x[0], 0.725, 1e-14));
    assert_eq!((r.minima[0].searches, r.minima[1].searches), (7, 1));
}

/// The evaluations before the search: half of `start_evals` for `direct`, half for `polish` with `step_tol`
/// = 1e-10.  Counted by the calls of `cancel`; two more are for the only box, examined and taken from the queue.
#[test]
fn certified_starts_with_direct_and_polish() {
    let (t, lo, hi) = (poly(), [-2.0, -1.5], [2.0, 2.0]);
    let count = |run: &dyn Fn(&mut dyn FnMut() -> bool)| {
        let mut n = 0;
        run(&mut || (n += 1, false).1);
        n
    };
    let o = DirectOptions { max_evals: 200, ..DirectOptions::locally_biased() };
    let d = direct(&mut |x| t.eval(x), &lo, &hi, &o, &mut never()).unwrap();
    let l = LocalOptions { step: d.side, step_tol: 1e-10, max_evals: 200 };
    let a = count(&|c| drop(direct(&mut |x| t.eval(x), &lo, &hi, &o, c)));
    let b = count(&|c| drop(polish(&mut |x| t.eval(x), &lo, &hi, &d.x, &l, c)));
    let o = CertifiedOptions { start_evals: 399, max_boxes: 1, ..Default::default() };
    assert_eq!((d.stop, count(&|c| drop(certified(&t, &lo, &hi, &o, c)))), (DirectStop::Evaluations, a + b + 2));
}

/// A constant with L = 1 on [0, 1]: both halves have the bound -1/4, and the left one is cut first.
#[test]
fn piyavskii_cuts_the_leftmost_of_equal_intervals() {
    let mut seen = vec![];
    let o = PiyavskiiOptions { tol: 0.0, f_err: 0.0, max_evals: 5 };
    let r = piyavskii(&mut |x| (seen.push(x), 0.0).1, 0.0, 1.0, 1.0, &o, &mut never()).unwrap();
    assert_eq!((seen, r.evals), (vec![0.0, 1.0, 0.5, 0.25, 0.75], 5));
}

/// The lower envelope of cones with slope exactly L: the rounding of f contradicts L by some 1e-16, so
/// `f_err` = 0 is not true of these values.  The minimum is the lowest tip, 0.29.
#[test]
fn a_tight_constant_needs_f_err() {
    let tips = [(0.88, 0.65), (1.63, 0.3), (1.27, 0.29), (0.8, 0.86), (2.99, 0.9)];
    let mut f = |x: f64| tips.iter().map(|t| 2.5 * (x - t.0).abs() + t.1).fold(f64::INFINITY, f64::min);
    let o = PiyavskiiOptions { tol: 1e-9, ..Default::default() };
    assert!(matches!(piyavskii(&mut f, 0.0, 4.0, 2.5, &o, &mut never()), Err(Error::LipschitzViolated { .. })));
    let r = piyavskii(&mut f, 0.0, 4.0, 2.5, &PiyavskiiOptions { f_err: 1e-14, ..o }, &mut never()).unwrap();
    assert!(r.converged && r.lower <= 0.29 && 0.29 <= r.upper && r.candidates.iter().any(|c| c.0 <= 1.27 && 1.27 <= c.1));
}

/// The exponent -2^31, for which n - 1 does not exist: n x^n / x and n (n - 1) x^n / x / x, bit for bit
/// from the public operations, and against mpmath (60 digits).
#[test]
fn derivatives_of_the_smallest_exponent() {
    let n = i32::MIN;
    let mut t = Tape::new(1);
    let x = t.var(0);
    let y = t.powi(x, n);
    t.finish(y);
    let x = Iv::point(1.0 + 3.0 * 2f64.powi(-30));
    let (c, v) = (Iv::point(n as f64), x.powi(n).unwrap());
    let (d1, d2) = (t.gradient(&[x]).unwrap()[0], t.curvatures(&[x]).unwrap()[0]);
    assert_eq!(d1, v.div(x).unwrap().mul(c));
    assert_eq!(d2, v.div(x).unwrap().div(x).unwrap().mul(c.mul(Iv::point(n as f64 - 1.0))));
    for (got, want) in [(v, 0.0024787521974430193), (d1, -5323079.796580438), (d2, 1.1431226793540258e+16)] {
        assert!(got.contains(want) && got.width() < 1e-5 * want.abs(), "{got:?} {want}");
    }
}
