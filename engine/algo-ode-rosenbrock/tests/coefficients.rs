mod common;
use common::*;
use ode_rosenbrock::*;
use rosenbrock_check::*;

#[test]
fn order_conditions() {
    for (m, limit) in [(Method::Ode23s, 2e-15), (Method::Ros3p, 1e-14), (Method::Rodas5p, 5e-13)] {
        let q = coefficients(m);
        let all = violations(&q, 0.0);
        println!("{m:?}: largest {:e}", all.iter().fold(0.0f64, |a, b| a.max(b.1.abs())));
        assert_eq!(violations(&q, limit), vec![], "{m:?}");
        // the numbers of Rodas5P's interpolant are the least exact: without them
        let steps: Vec<_> = violations(&q, 1e-14).into_iter().filter(|v| !v.0.contains("dense")).collect();
        assert_eq!(steps, vec![], "{m:?}");
        // and not a higher order than stated
        let mut more = q.clone();
        more.order += 1;
        assert!(more.order > 5 || !violations(&more, 1e-3).is_empty());
        println!("  estimates, trees of order {}: {:?}", q.estimate_order, estimate_leading(&q, q.estimate_order));
        println!("  inexact Jacobian: {:?}", inexact_jacobian(&q));
    }
}

#[test]
fn one_wrong_digit_is_refused() {
    for m in METHODS {
        let q = coefficients(m);
        let s = q.d.len();
        for digit in [1e-1, 1e-5, 1e-10] {
            for part in 0..7 {
                for i in 0..s {
                    for j in 0..s {
                        let mut b = q.clone();
                        let x = match part {
                            0 => &mut b.a[i][j],
                            1 => &mut b.c[i][j],
                            2 if i == 0 => &mut b.d[j],
                            3 if i == 0 => &mut b.m[j],
                            4 if i < b.e.len() => &mut b.e[i][j],
                            5 if i < b.dense.len() => &mut b.dense[i][j],
                            6 if i + j == 0 => &mut b.gamma,
                            _ => continue,
                        };
                        *x += digit;
                        assert!(!violations(&b, 5e-13).is_empty(), "{m:?} part {part} ({i}, {j}) + {digit:e}");
                    }
                }
            }
        }
    }
}

#[test]
fn ros3p_is_the_published_one() {
    let (q, p) = (coefficients(Method::Ros3p), ros3p_published());
    let near = |a: f64, b: f64| assert!((a - b).abs() < 2e-15, "{a} {b}");
    near(q.gamma, p.gamma);
    for i in 0..3 {
        near(q.m[i], p.m[i]);
        near(q.d[i], p.d[i]);
        near(q.e[0][i], p.e[0][i]);
        for j in 0..3 {
            near(q.a[i][j], p.a[i][j]);
            near(q.c[i][j], p.c[i][j]);
        }
    }
}

#[test]
fn stability() {
    for m in METHODS {
        let q = coefficients(m);
        let size = |z: (f64, f64)| (z.0 * z.0 + z.1 * z.1).sqrt();
        let mut worst = 0.0f64;
        for i in 0..=60_000 {
            let y = 10f64.powf(-3.0 + i as f64 * 1e-4 * 1.5);
            worst = worst.max(size(amplification(&q, (0.0, y)).0));
        }
        // the poles are at 1/gamma > 0, so |R| <= 1 on the axis bounds it in the left half plane
        assert!(worst <= 1.0 + 1e-13, "{m:?} {worst}");
        let (r, e) = amplification(&q, (-1e10, 0.0));
        let e = e.iter().map(|e| size(*e)).fold(0.0, f64::max);
        println!("{m:?}: axis {worst}, R(-1e10) = {:e}, estimate {e:e}", r.0);
        match m {
            Method::Ros3p => assert!((r.0 - (1.0 - 3f64.sqrt())).abs() < 1e-8 && e > 0.3),
            Method::Ode23s => assert!(r.0.abs() < 1e-9 && e > 0.1),
            Method::Rodas5p => assert!(r.0.abs() < 1e-8),
        }
    }
}

/// Where the estimates look, and up to where a growing mode is followed: R(z) = exp(z) to 10 % in the exponent.
#[test]
fn probes_and_growth_limits() {
    assert_eq!(Method::Rodas5p.tableau().probes, [0.45, 0.85]);
    for m in METHODS {
        let (q, t) = (coefficients(m), m.tableau());
        let rate = |x: f64| {
            let z = x / t.gamma;
            let r = rosenbrock_check::amplification(&q, (z, 0.0)).0.0;
            if r > 0.0 { r.ln() / z } else { f64::NAN }
        };
        for i in 1..=10_000 {
            let x = t.growth_limit * i as f64 / 1e4;
            assert!((rate(x) - 1.0).abs() < 0.1, "{m:?} {x}");
        }
        assert!(!((rate(t.growth_limit + 2e-4) - 1.0).abs() < 0.1), "{m:?}");
    }
}
