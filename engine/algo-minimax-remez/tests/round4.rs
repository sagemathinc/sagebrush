//! The findings of review round 3. Every test here failed before its repair.
use remez::*;
use std::cell::RefCell;

/// The largest difference of the two forms of a polynomial result, relative to its size.
fn apart(r: &Approx) -> f64 {
    let (mut d, mut size) = (0.0f64, 0.0f64);
    for i in 0..=400 {
        let x = (r.a + (r.b - r.a) * (i as f64 / 400.0)).clamp(r.a, r.b);
        let v = r.eval_dd(x);
        d = d.max((v - r.eval_barycentric(x)).abs().hi);
        size = size.max(v.hi.abs());
    }
    d / size
}

#[test]
fn both_forms_of_a_polynomial_agree_at_a_jump() {
    // the reference has points on both sides of the jump, down to neighbouring doubles
    let jump = |c: f64, m: usize, extra: f64| {
        let f = |x: f64| Dd::from(if x < c { -1.0 } else { 1.0 } + extra * x * x * x * (1.0 + x));
        let p = Problem { f: &f, w: None, a: -1.0, b: 1.0, m, k: 0, breakpoints: &[c] };
        best(&p, &Options { f_rel_err: 0.0, ..Options::default() }).unwrap()
    };
    for (c, m, extra) in [(1e-17, 5, 0.0), (1e-5, 9, 0.0), (1e-5, 9, 1.0), (-1e-3, 9, 0.0), (1e-9, 9, 0.0), (0.2, 5, 0.0), (0.0, 40, 1.0)] {
        let r = jump(c, m, extra);
        let d = apart(&r.r);
        assert!(d < 1e-28, "c={c:e} m={m}: {d:e}, {:?}", r.status);
        for x in [-1.0, 1.0] {
            let v = if x < c { -1.0 } else { 1.0 } + extra * x * x * x * (1.0 + x);
            assert!((v - r.r.eval_barycentric(x).hi).abs() <= r.upper, "c={c:e} m={m} at {x}");
        }
    }
    // r is not near 0 at the jump: a support with points on both sides of it would lose half of the digits
    for m in [6, 14] {
        let f = |x: f64| Dd::from(12.3 + 0.4 * (2.1 * x).sin() + if x < 0.37 { -1.0 } else { 1.0 });
        let p = Problem { f: &f, w: None, a: -1.0, b: 1.0, m, k: 0, breakpoints: &[0.37] };
        let r = best(&p, &Options { f_rel_err: 0.0, ..Options::default() }).unwrap();
        assert!(apart(&r.r) < 1e-28, "m={m}: {:e}", apart(&r.r));
    }
    // a steep ramp, continuous
    let (c, w) = (1e-9, 1e-22);
    let f = |x: f64| Dd::from(((x - c) / w).clamp(-1.0, 1.0));
    let p = Problem { f: &f, w: None, a: -1.0, b: 1.0, m: 5, k: 0, breakpoints: &[c - w, c, c + w] };
    let r = best(&p, &Options { f_rel_err: 0.0, ..Options::default() }).unwrap();
    assert!(apart(&r.r) < 1e-28, "ramp: {:e}", apart(&r.r));
}

#[test]
fn values_seen_after_an_accepted_iterate_count() {
    // a narrow peak that is met only while other types are tried, after the iterate that is returned was accepted
    let peak = |x: f64, x0: f64| 2.0 * (-((x - x0) / 1e-5).powi(2)).exp();
    let g = |x: f64| x.abs() + 0.3 * (9.6 * x).sin();
    let h = |x: f64| (1.1 * x * x + 2.2).cos();
    let list: [(&dyn Fn(f64) -> f64, f64, (usize, usize), f64); 3] = [
        (&g, 0.8945981958285165, (2, 3), 1e-10),
        (&g, -0.7569602792283907, (2, 3), 1e-10),
        (&h, -0.05769669566908141, (3, 1), 0.01),
    ];
    for (f, x0, (m, k), tol) in list {
        let seen = RefCell::new(Vec::new());
        let f = |x: f64| {
            let v = f(x) + peak(x, x0);
            let mut s = seen.borrow_mut();
            if s.len() < 8000 {
                s.push((x, v));
            }
            Dd::from(v)
        };
        let p = Problem { f: &f, w: None, a: -1.0, b: 1.0, m, k, breakpoints: &[] };
        let r = best(&p, &Options { tol, ..Options::default() }).unwrap();
        let seen = seen.borrow();
        assert!(seen.iter().any(|(x, _)| *x == x0), "the peak was not met: another input is needed");
        for (x, v) in seen.iter() {
            let e = (Dd::from(*v) - r.r.eval_dd(*x)).abs().hi;
            assert!(e <= r.error * (1.0 + 1e-14), "({m},{k}): error {e} at {x}, `error` = {}", r.error);
        }
    }
}
