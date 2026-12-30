//! Input meant to break things: nothing may panic, and what is claimed must hold.
mod common;
use common::never;
use nu_opt_global_direct::*;

const ODD: [f64; 12] = [0.0, -0.0, 1.0, -1.0, 5e-324, -1e-310, 1e308, -1.7e308, f64::MAX, f64::NAN, f64::INFINITY, f64::NEG_INFINITY];

#[test]
fn odd_boxes_and_values() {
    let d = DirectOptions { max_evals: 60, ..DirectOptions::original() };
    let m = MultistartOptions { samples: 7, max_rounds: 2, max_evals: 200, ..Default::default() };
    let mut t = Tape::new(1);
    let x = t.var(0);
    let (a, b) = (t.exp(x), t.sin(x));
    let r = t.div(a, b);
    t.finish(r);
    for (k, &lo) in ODD.iter().enumerate() {
        for &hi in &ODD {
            for &v in &ODD {
                let mut n = 0;
                let mut f = |x: &[f64]| {
                    n += 1;
                    if n % 3 == 0 { v } else { x[0] * v }
                };
                let good = lo.is_finite() && hi.is_finite() && lo <= hi;
                for o in [d, DirectOptions { ..DirectOptions::locally_biased() }] {
                    let r = direct(&mut f, &[lo], &[hi], &DirectOptions { max_evals: 60, ..o }, &mut never());
                    assert!(good || r.is_err());
                    if let Ok(r) = r {
                        assert!(lo <= r.x[0] && r.x[0] <= hi && r.f.is_finite());
                    }
                }
                let _ = multistart(&mut f, &[lo], &[hi], &m, &mut never());
                let _ = polish(&mut f, &[lo], &[hi], &[lo], &LocalOptions { max_evals: 50, ..Default::default() }, &mut never());
                let _ = piyavskii(&mut |x| x * v, lo, hi, v, &PiyavskiiOptions { max_evals: 40, ..Default::default() }, &mut never());
                let _ = potentially_optimal(&[(1.0, lo), (2.0, hi), (3.0, v)], Some(v), 1e-4);
            }
            if k < 9 && hi.is_finite() {
                let o = CertifiedOptions { max_boxes: 60, start_evals: 40, second_order: true, ..Default::default() };
                if let Ok(c) = certified(&t, &[lo], &[hi], &o, &mut never()) {
                    assert!(c.lower <= c.upper);
                }
            }
        }
    }
}

#[test]
fn many_variables_flat_and_symmetric() {
    let o = DirectOptions { max_evals: 5_000, ..DirectOptions::original() };
    let r = direct(&mut |x| x.iter().map(|v| v * v).sum(), &[-1.0; 64], &[3.0; 64], &o, &mut never()).unwrap();
    assert!(r.evals <= 5_000 && r.f < 64.0);
    // a constant: everything ties
    let r = direct(&mut |_| 2.0, &[0.0; 3], &[1.0; 3], &o, &mut never()).unwrap();
    assert!(r.f == 2.0 && r.x == [0.5; 3]);
    let r = multistart(&mut |_| 2.0, &[0.0; 3], &[1.0; 3], &MultistartOptions { max_rounds: 3, ..Default::default() }, &mut never()).unwrap();
    assert!(r.minima.iter().all(|m| m.f == 2.0 && m.converged));
    let mut t = Tape::new(2);
    let c = t.constant(2.0);
    t.finish(c);
    let c = certified(&t, &[0.0; 2], &[1.0; 2], &CertifiedOptions { max_boxes: 300, ..Default::default() }, &mut never()).unwrap();
    assert!(c.lower == 2.0 && c.upper == 2.0 && c.stop == CertifiedStop::Budget);
}

/// Random expressions: the enclosure holds every sampled value, before and after the search.
#[test]
fn random_expressions_are_enclosed() {
    let mut s = 88172645463325252u64;
    let mut rnd = move |m: u64| {
        s ^= s << 13;
        s ^= s >> 7;
        s ^= s << 17;
        (s >> 11) % m
    };
    let mut decided = 0;
    for _ in 0..400 {
        let mut t = Tape::new(2);
        let mut v = vec![t.var(0), t.var(1), t.constant(1.5), t.decimal("-0.3")];
        for _ in 0..7 {
            let (a, b) = (v[rnd(v.len() as u64) as usize], v[rnd(v.len() as u64) as usize]);
            v.push(match rnd(15) {
                0 => t.neg(a),
                1 | 2 => t.add(a, b),
                3 => t.sub(a, b),
                4 | 5 => t.mul(a, b),
                6 => t.div(a, b),
                7 => t.powi(a, rnd(8) as i32 - 3),
                8 => t.powf(a, 1.7),
                9 => t.sqrt(a),
                10 => t.exp(a),
                11 => t.log(a),
                12 => t.sin(a),
                13 => t.cos(a),
                _ => t.abs(a),
            });
        }
        let root = v[v.len() - 1];
        t.finish(root);
        let (lo, hi) = ([-1.0, 0.5], [2.0, 3.0]);
        let o = CertifiedOptions { max_boxes: 400, start_evals: 60, x_tol: 0.01, f_tol: 1e-4, second_order: true, ..Default::default() };
        let c = certified(&t, &lo, &hi, &o, &mut never()).unwrap();
        assert!(c.lower <= c.upper);
        decided += (c.stop == CertifiedStop::Converged) as usize;
        for i in 0..40 {
            for j in 0..40 {
                let x = [lo[0] + 3.0 * i as f64 / 39.0, lo[1] + 2.5 * j as f64 / 39.0];
                let y = t.eval(&x);
                if y.is_nan() {
                    continue;
                }
                assert!(c.stop != CertifiedStop::Undefined);
                // the double value errs by rounding, amplified near poles: compare with the thin enclosure
                let Some(e) = t.enclose(&x.map(Iv::point)) else { continue };
                assert!(e.range.hi >= c.lower, "{t:?} {x:?} {y} {c:?}");
                if e.defined && e.range.hi < c.upper {
                    assert!(c.boxes.iter().any(|b| (0..2).all(|k| b.lo[k] <= x[k] && x[k] <= b.hi[k])) || e.range.lo > c.lower, "{t:?}");
                }
            }
        }
    }
    assert!(decided > 100, "{decided}");
}

/// Boxes of the smallest widths: half of the smallest double is 0, so widths must not be halved.
#[test]
fn boxes_a_few_doubles_wide() {
    let tiny = f64::from_bits(1);
    let mut t = Tape::new(1);
    let x = t.var(0);
    t.finish(x);
    let o = CertifiedOptions { f_tol: 1.0, start_evals: 0, first_order: false, ..Default::default() };
    // the box cannot be cut, so it does not get as narrow as `x_tol` asks
    let c = certified(&t, &[0.0], &[tiny], &o, &mut never()).unwrap();
    assert_eq!((c.stop, c.lower, c.boxes.len()), (CertifiedStop::Resolution, 0.0, 1));
    assert_eq!((c.boxes[0].lo[0], c.boxes[0].hi[0]), (0.0, tiny));
    // both ends are minima of a constant, and a whole side apart
    let o = MultistartOptions { sigma: 1e-9, max_rounds: 1, ..Default::default() };
    let r = multistart(&mut |_| 1.0, &[0.0], &[tiny], &o, &mut never()).unwrap();
    let mut x: Vec<f64> = r.minima.iter().map(|m| m.x[0]).collect();
    x.sort_by(f64::total_cmp);
    assert_eq!(x, [0.0, tiny]);
}

/// The widest box there is (its width overflows), and a fixed variable (width 0).
#[test]
fn widths_that_overflow_or_vanish() {
    let m = f64::MAX;
    // from the middle with step 1/4 the poll goes to -m/2 and m/2
    let mut seen = vec![];
    let o = LocalOptions { step: 0.25, max_evals: 3, ..Default::default() };
    polish(&mut |x| (seen.push(x[0]), 1.0).1, &[-m], &[m], &[0.0], &o, &mut never()).unwrap();
    assert!(seen.len() == 3 && seen.iter().zip([0.0, -0.5, 0.5]).all(|(x, w)| (x / m - w).abs() < 1e-15), "{seen:?}");
    // a fixed variable is as narrow as any `x_tol` asks: min of a + x^2 for a = 2
    let mut t = Tape::new(2);
    let (a, x) = (t.var(0), t.var(1));
    let q = t.powi(x, 2);
    let s = t.add(a, q);
    t.finish(s);
    let c = certified(&t, &[2.0, -1.0], &[2.0, 1.0], &CertifiedOptions::default(), &mut never()).unwrap();
    assert_eq!((c.stop, c.lower, c.upper, c.x), (CertifiedStop::Converged, 2.0, 2.0, vec![2.0, 0.0]));
    assert!(c.boxes.iter().all(|b| b.lo[0] == 2.0 && b.hi[0] == 2.0 && b.hi[1] - b.lo[1] <= 2e-4));
}
