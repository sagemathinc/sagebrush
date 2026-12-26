//! The check on lists of steps made here by hand (Heun's method is order k = 1 of the family), and on broken ones.
use adams_check::*;

fn list() -> (Vec<f64>, Vec<Vec<f64>>, Vec<usize>) {
    // y' = -2 t y by k = 1 (Heun) then k = 2 on a mesh that isn't equal; weights for k = 2 written out:
    // int_0^1 of the line through (0, a), (-r, b): a + (a - b)/(2 r)
    let f = |t: f64, y: f64| -2.0 * t * y;
    let t: Vec<f64> = (0..=40).map(|i| 0.01 * i as f64 + 0.002 * (i % 3) as f64).collect();
    let mut y = vec![1.0];
    let mut orders = vec![];
    for i in 1..t.len() {
        let h = t[i] - t[i - 1];
        let a = f(t[i - 1], y[i - 1]);
        if i == 1 {
            let p = y[0] + h * a;
            y.push(y[0] + 0.5 * h * (a + f(t[1], p)));
            orders.push(1);
        } else {
            let r = (t[i - 1] - t[i - 2]) / h;
            let b = f(t[i - 2], y[i - 2]);
            let p = y[i - 1] + h * (a + (a - b) / (2.0 * r));
            // the parabola through (1, c), (0, a), (-r, b): the line plus e x (x + r), e = (c - line(1)) / (1 + r)
            let c = f(t[i], p);
            let e = (c - (a + (a - b) / r)) / (1.0 + r);
            y.push(p + h * e * (1.0 / 3.0 + r / 2.0));
            orders.push(2);
        }
    }
    (t, y.into_iter().map(|v| vec![v]).collect(), orders)
}

fn run(t: &[f64], y: &[Vec<f64>], orders: &[usize], rtol: f64) -> Result<Found, Refusal> {
    trajectory(&mut |t, y| vec![-2.0 * t * y[0]], &Claim { start: (0.0, &[1.0]), end: 0.4 + 0.002, t, y, orders, rtol, atol: &[1e-12], norm: Norm::Max })
}

#[test]
fn accepts_the_method() {
    let (t, y, k) = list();
    let r = run(&t, &y, &k, 1e-3).unwrap();
    assert!(r.value < 1e-9 && r.error < 1.0, "{r:?}");
}

#[test]
fn refuses_broken_lists() {
    let (t, y, k) = list();
    // one wrong value anywhere, by a hundredth of the tolerance
    for i in 1..y.len() {
        let mut z = y.clone();
        z[i][0] += 1e-5;
        assert!(matches!(run(&t, &z, &k, 1e-3), Err(Refusal::Value(j, _)) if j == i || j == i + 1), "{i}");
    }
    // a wrong back value only: y[i] and everything after it moved, so that every single step looks smooth
    let mut z = y.clone();
    for v in &mut z[20..] {
        v[0] *= 1.0 + 1e-5;
    }
    assert!(matches!(run(&t, &z, &k, 1e-3), Err(Refusal::Value(20, _))));
    let mut z = y.clone();
    z[7][0] = f64::NAN;
    assert_eq!(run(&t, &z, &k, 1e-3), Err(Refusal::NotFinite(7)));
    z = y.clone();
    z[0][0] = 1.0 + 1e-16 + 2e-16;
    assert_eq!(run(&t, &z, &k, 1e-3), Err(Refusal::Start));
    assert_eq!(run(&t[..40], &y[..40], &k[..39], 1e-3), Err(Refusal::End));
    assert_eq!(run(&t, &y[..40], &k, 1e-3), Err(Refusal::Shape));
    let mut o = k.clone();
    o[4] = 1;
    assert!(matches!(run(&t, &y, &o, 1e-6), Err(Refusal::Value(5, _)) | Err(Refusal::ErrorTest(..))));
    o[4] = 6;
    assert_eq!(run(&t, &y, &o, 1e-3), Err(Refusal::Order(5)));
    let mut s = t.clone();
    s[9] = s[8];
    assert_eq!(run(&s, &y, &k, 1e-3), Err(Refusal::Times(9)));
    // the same steps don't pass a much smaller tolerance
    assert!(matches!(run(&t, &y, &k, 1e-8), Err(Refusal::ErrorTest(..))));
    // another equation
    let r = trajectory(&mut |t, y| vec![-2.1 * t * y[0]], &Claim { start: (0.0, &[1.0]), end: 0.402, t: &t, y: &y, orders: &k, rtol: 1e-3, atol: &[1e-12], norm: Norm::Max });
    assert!(matches!(r, Err(Refusal::Value(..))));
}

#[test]
fn exact_coefficients() {
    // equal steps: Bashforth 1, 1/2, 5/12, 3/8, 251/720, 95/288; Moulton 1/2, 1/12, 1/24, 19/720, 3/160, 863/60480
    let e = [1i128; 14];
    for (i, g) in [1.0, 0.5, 5.0 / 12.0, 3.0 / 8.0, 251.0 / 720.0, 95.0 / 288.0].into_iter().enumerate() {
        let (a, gap, beta, sigma) = exact::coefficients(&e, i + 1);
        assert!((a - g).abs() < 1e-16 && beta == 1.0 && (sigma - 1.0).abs() < 1e-15 && (gap - (a - exact::coefficients(&e, i + 2).0)).abs() < 1e-15);
    }
    for (i, g) in [0.5, 1.0 / 12.0, 1.0 / 24.0, 19.0 / 720.0, 3.0 / 160.0, 863.0 / 60480.0].into_iter().enumerate() {
        assert!((exact::moulton(i + 1) - g).abs() < 1e-16);
    }
    // steps 2 after 3: int_0^1 s ds = 1/2, int s (2 s + 3)/5 ds = (2/3 + 3/2)/5 = 13/30; beta_2 = 2/3; sigma_3 = 1 * 2 * (2/2)(2/5)
    let (g, _, b, s) = exact::coefficients(&[2, 3, 1, 1], 3);
    assert!((g - 13.0 / 30.0).abs() < 1e-16 && (s - 0.8).abs() < 1e-15 && (b - (2.0 * 5.0) / (3.0 * 4.0)).abs() < 1e-15);
}
