//! The formulas: coefficients against exact arithmetic, exactness for polynomials, orders 1 to 12.
mod common;
use adams_check::exact;
use common::*;
use ode_adams_pece::*;

#[test]
fn coefficients_against_exact_arithmetic() {
    let mut r = Random(1);
    let mut worst = [0.0f64; 4];
    for trial in 0..20000 {
        // whole steps from 1 to `top`; some meshes equal, some with one very unequal neighbour
        let top = [1, 2, 3, 8, 30][trial % 5];
        let steps: Vec<i128> = (0..15).map(|_| 1 + r.below(top) as i128).collect();
        let k = 1 + r.below(12);
        // any unit of time, either direction
        let unit = 2f64.powi(r.below(200) as i32 - 100) * if r.below(2) == 0 { 1.0 } else { -1.0 } / 3.0;
        let mut back = vec![0.0];
        let mut sum = 0;
        for s in &steps[1..=k] {
            sum += s;
            back.push(sum as f64 * unit);
        }
        let c = coefficients(steps[0] as f64 * unit, &back, k).unwrap();
        for i in 1..=k + 1 {
            let (g, gap, beta, sigma) = exact::coefficients(&steps, i);
            for (w, (a, b)) in worst.iter_mut().zip([(c.g[i - 1], g), (c.beta[i - 1], beta), (c.sigma[i - 1], sigma), if i == k { (c.gap, gap) } else { (1.0, 1.0) }]) {
                *w = w.max((a / b - 1.0).abs());
            }
        }
    }
    println!("largest relative errors of g, beta, sigma, gap: {worst:?}");
    assert!(worst.iter().all(|w| *w < 1e-14));
    // refused
    let b = [0.0, 1.0, 2.0];
    assert!(coefficients(1.0, &b, 3).is_some());
    for (h, b, k) in [(1.0, &b[..], 4), (1.0, &b[..], 0), (0.0, &b[..], 2), (-1.0, &b[..], 2), (f64::NAN, &b[..], 2), (1.0, &[0.0, 1.0, 1.0][..], 2), (1.0, &[1.0, 2.0][..], 2), (1.0, &[][..], 1), (f64::INFINITY, &b[..], 1)] {
        assert_eq!(coefficients(h, b, k), None);
    }
}

#[test]
fn classical_weights_on_equal_steps() {
    // f = 1 at one point and 0 at the others gives h times the weight there (as a function of t alone); the predictor of
    // order k is what fixed_order gives if f is P at the new point, so weights come from g and backward differences
    let back: Vec<f64> = (0..13).map(f64::from).collect();
    let weights = |k: usize| -> Vec<f64> {
        let c = coefficients(1.0, &back, k).unwrap();
        // nabla^(i) f = sum_m (-1)^m C(i, m) f_(n-m)
        (0..k).map(|m| (m..k).map(|i| { let b = (0..m).fold(1.0, |b, q| b * (i - q) as f64 / (q + 1) as f64); c.g[i] * b }).sum::<f64>() * if m % 2 == 0 { 1.0 } else { -1.0 }).collect()
    };
    for (k, want) in [(1, vec![1.0]), (2, vec![1.5, -0.5]), (3, vec![23.0 / 12.0, -16.0 / 12.0, 5.0 / 12.0]), (4, vec![55.0 / 24.0, -59.0 / 24.0, 37.0 / 24.0, -9.0 / 24.0])] {
        for (a, b) in weights(k).iter().zip(&want) {
            assert!((a - b).abs() < 1e-14, "{k}: {a} {b}");
        }
    }
}

fn mesh(r: &mut Random, m: usize, length: f64, uneven: bool) -> Vec<f64> {
    let steps: Vec<f64> = (0..m).map(|_| if uneven { 0.4 + r.unit() } else { 1.0 }).collect();
    let all: f64 = steps.iter().sum();
    let mut t = vec![0.0];
    let mut s = 0.0;
    for h in steps {
        s += h;
        t.push(s / all * length);
    }
    t
}

#[test]
fn polynomials_of_degree_k_are_integrated_exactly() {
    // y' = q(t), degree k: the corrector interpolates k + 1 values, so y_(n+1) is exact
    let mut r = Random(7);
    for k in 1..=12 {
        for _ in 0..50 {
            let t: Vec<f64> = mesh(&mut r, k + 20, 2.0, true).iter().map(|t| t - 1.0).collect();
            let q: Vec<f64> = (0..=k).map(|_| 2.0 * r.unit() - 1.0).collect();
            let y = |t: f64| q.iter().enumerate().rev().fold(0.0, |a, (i, c)| a * t + c / (i + 1) as f64) * t;
            let start: Vec<Vec<f64>> = t[..k].iter().map(|&t| vec![y(t)]).collect();
            let s = fixed_order(|t, _, d| { d[0] = q.iter().rev().fold(0.0, |a, c| a * t + c); Ok::<(), ()>(()) }, k, &t, &start).unwrap();
            for (a, &t) in s.iter().zip(&t) {
                assert!((a[0] - y(t)).abs() < 3e-13, "{k}: {} {}", a[0], y(t));
            }
        }
    }
}

#[test]
fn orders_1_to_12() {
    // y' = y cos t, y = exp(sin t): the error at t = 6 falls with h^(k + 1), on equal steps and on uneven ones cut in halves
    for uneven in [false, true] {
        for k in 1..=12usize {
            // so many steps that the error is well above rounding
            let m = [400, 160, 100, 80, 70, 70, 70, 64, 62, 62, 62, 62][k - 1];
            let coarse = mesh(&mut Random(3), m, 6.0, uneven);
            let fine: Vec<f64> = (0..2 * m + 1).map(|i| if i % 2 == 0 { coarse[i / 2] } else { 0.5 * (coarse[i / 2] + coarse[i / 2 + 1]) }).collect();
            let e: Vec<f64> = [&coarse, &fine].iter().map(|t| {
                let start: Vec<Vec<f64>> = t[..k].iter().map(|t| vec![t.sin().exp()]).collect();
                let y = fixed_order(|t, y, d| { d[0] = y[0] * t.cos(); Ok::<(), ()>(()) }, k, t, &start).unwrap();
                y.iter().zip(t.iter()).map(|(y, t)| (y[0] - t.sin().exp()).abs()).fold(0.0, f64::max)
            }).collect();
            let slope = (e[0] / e[1]).log2();
            println!("uneven {uneven} k {k}: errors {:.1e} {:.1e}, slope {slope:.2}", e[0], e[1]);
            assert!((slope - (k + 1) as f64).abs() < 0.75, "{k}");
        }
    }
}

#[test]
fn fixed_order_refuses() {
    let f = |_: f64, y: &[f64], d: &mut [f64]| { d.copy_from_slice(y); Ok::<(), ()>(()) };
    let s = vec![vec![1.0], vec![1.1]];
    assert!(fixed_order(f, 2, &[0.0, 0.1], &s).is_ok());
    for (k, t, s) in [(1, &[0.0, 0.1][..], &s[..]), (2, &[0.0], &s), (2, &[0.0, 0.0, 0.1], &s), (2, &[0.0, 0.1, 0.05], &s), (0, &[0.0], &[]), (13, &[0.0; 13], &vec![vec![1.0]; 13]), (2, &[0.0, f64::NAN], &s), (2, &[0.0, 1.0], &[vec![1.0], vec![1.0, 2.0]])] {
        assert!(matches!(fixed_order(f, k, t, s), Err(Error::Input(_))));
    }
    let t: Vec<f64> = (0..3000).map(|i| 1.0 * i as f64).collect();
    assert!(matches!(fixed_order(f, 2, &t, &s), Err(Error::Stopped(Stop::NotFinite, _))));
}
