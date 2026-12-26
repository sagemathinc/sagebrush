use check_pade_fh::*;
use pade_fh::*;
const U: f64 = f64::EPSILON / 2.0;
struct R(u64);
impl R {
    fn n(&mut self, k: u64) -> u64 {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (self.0 >> 33) % k
    }
    fn f(&mut self) -> f64 {
        self.n(1 << 30) as f64 / (1u64 << 29) as f64 - 1.0
    }
}
fn no() -> bool {
    false
}

#[test]
fn pade_on_exact_data() {
    let mut r = R(1);
    let (mut defects, mut alarms) = (0, 0);
    for t in 0..60 {
        let c: Vec<f64> = match t % 3 {
            0 => (0..15).map(|_| [0.0, 0.0, 0.0, 1.0, -1.0, 2.0][r.n(6) as usize]).collect(),
            1 => {
                // (p0 + p1 z + p2 z^2)/(1 + q1 z + q2 z^2)
                let p = [r.n(7) as f64 - 3.0, r.n(7) as f64 - 3.0, r.n(3) as f64];
                let q = [r.n(3) as f64 - 1.0, r.n(3) as f64 - 1.0];
                let mut c: Vec<f64> = Vec::new();
                for k in 0..15 {
                    let g = |i: usize| if k >= i { c[k - i] } else { 0.0 };
                    let v = p.get(k).copied().unwrap_or(0.0) - q[0] * g(1) - q[1] * g(2);
                    c.push(v);
                }
                c
            }
            _ => (0..15).map(|k| if k < 1 + t / 20 { 0.0 } else { r.n(5) as f64 - 2.0 }).collect(),
        };
        for m in 0..8 {
            for n in 0..8 {
                let p = pade(&c, m, n, &PadeOptions::default(), &no).unwrap();
                check_exact(&c, m, n, &p.a, &p.b, 1e-11).unwrap_or_else(|e| panic!("{e}: {c:?} ({m}, {n}) {p:?}"));
                check_order(&c, m, n, &p.a, &p.b, 1e-13).unwrap_or_else(|e| panic!("{e}: {c:?} ({m}, {n}) {p:?}"));
                // (r is right, see above; its residual may still be a rounding error over the tolerance)
                alarms += (p.matched < m + n + 1 - p.defect) as usize;
                assert!(p.residual < 1e-13);
                defects += (p.defect > 0) as usize;
            }
        }
    }
    assert!(defects > 500 && alarms < 5, "{defects} {alarms}");
}

#[test]
fn pade_order_of_real_data() {
    // coefficients that are not exact rationals of a small rational function: the order condition only
    let mut r = R(2);
    let c: Vec<f64> = (0..41).map(|_| r.f()).collect();
    let e: Vec<f64> = (0..41).scan(1.0, |s, k| { let v = *s; *s /= (k + 1) as f64; Some(v) }).collect();
    for c in [&c, &e] {
        for (m, n) in [(3, 3), (10, 10), (20, 20), (5, 30), (30, 5), (0, 20), (20, 0)] {
            let p = pade(c, m, n, &PadeOptions::default(), &no).unwrap();
            check_order(c, m, n, &p.a, &p.b, 1e-13).unwrap_or_else(|e| panic!("{e} ({m}, {n}) {p:?}"));
        }
    }
}

#[test]
fn broken_pade_is_refused() {
    let e: Vec<f64> = (0..7).scan(1.0, |s, k| { let v = *s; *s /= (k + 1) as f64; Some(v) }).collect();
    let (a, b) = (vec![1.0, 0.5, 1.0 / 12.0], vec![1.0, -0.5, 1.0 / 12.0]);
    assert!(check_exact(&e, 2, 2, &a, &b, 1e-15).is_ok() && check_order(&e, 2, 2, &a, &b, 1e-15).is_ok());
    let mut w = a.clone();
    w[1] += 1e-9;
    assert!(check_exact(&e, 2, 2, &w, &b, 1e-12).is_err() && check_order(&e, 2, 2, &w, &b, 1e-12).is_err());
    let two = |v: &[f64]| v.iter().map(|x| 2.0 * x).collect::<Vec<_>>();
    assert!(check_order(&e, 2, 2, &two(&a), &two(&b), 1e-12).is_err()); // not normalised
    assert!(check_exact(&e, 3, 3, &a, &b, 1e-12).is_err() && check_order(&e, 3, 3, &a, &b, 1e-12).is_err()); // the wrong type
    assert!(check_order(&e, 2, 2, &e[..3], &[1.0], 1e-12).is_err()); // the Taylor polynomial
    // a pole-zero pair on 1/(1-z): the order is right, the type is not
    let g = [1.0; 7];
    assert!(check_exact(&g, 2, 2, &[1.0], &[1.0, -1.0], 1e-15).is_ok());
    assert!(check_order(&g, 2, 2, &[1.0, -0.5], &[1.0, -1.5, 0.5], 1e-15).is_ok());
    assert!(check_exact(&g, 2, 2, &[1.0, -0.5], &[1.0, -1.5, 0.5], 1e-15).is_err());
    // 1 + z^2, type (1, 1): 1, and nothing of higher degree
    let h = [1.0, 0.0, 1.0];
    assert!(check_exact(&h, 1, 1, &[1.0], &[1.0], 0.0).is_ok());
    assert!(check_exact(&h, 1, 1, &[1.0, -1e8], &[1.0, -1e8], 1e-3).is_err());
    assert!(check_order(&[0.0, 0.0, 1.0], 1, 1, &[0.0], &[1.0], 0.0).is_ok());
    assert!(check_order(&[0.0, 1.0, 1.0], 1, 1, &[0.0], &[1.0], 1e-3).is_err());
}

#[test]
fn floater_hormann() {
    let mut r = R(3);
    for t in 0..150 {
        let n = 1 + r.n(9) as usize;
        let d = (r.n(n as u64)) as usize;
        let mut x: Vec<f64> = (0..n).map(|k| match t % 3 { 0 => k as f64, 1 => r.f() * 3.0, _ => 0.25f64.powi(k as i32) }).collect();
        let y: Vec<f64> = (0..n).map(|_| r.f()).collect();
        let o = FhOptions { d, ..Default::default() };
        let f = FloaterHormann::<f64>::new(&x, &y, 1, &o, &no).unwrap();
        let mut idx: Vec<usize> = (0..n).collect();
        idx.sort_by(|a, b| x[*a].total_cmp(&x[*b]));
        let y: Vec<f64> = idx.iter().map(|i| y[*i]).collect();
        x.sort_by(f64::total_cmp);
        assert_eq!(f.nodes(), x);
        check_weights(&x, d, f.weights(), f.weights_exponent(), 3.01 * d as f64 * U).unwrap();
        let len = x[n - 1] - x[0] + 1.0;
        let mut z: Vec<f64> = (0..5).map(|_| x[0] + len * r.f() * 2.0).collect();
        z.extend([x[0], x[n / 2], f64::from_bits(x[n / 2].to_bits() + 1), x[n - 1] + 1e-9, x[n - 1] + 1e6]);
        let (v, e) = f.eval_with_bound(&z, &no).unwrap();
        let plain = f.eval(&z, &no).unwrap();
        for i in 0..z.len() {
            check_fh(&x, &y, d, z[i], 0, v[i], e[i]).unwrap_or_else(|m| panic!("{m} {x:?} {y:?} {d} {}", z[i]));
            check_fh(&x, &y, d, z[i], 0, plain[i], 1e-9 * (1.0 + plain[i].abs())).unwrap_or_else(|m| panic!("{m} {x:?} {y:?} {d} {}", z[i]));
        }
        assert_eq!(v[5], y[0]);
        for k in 1..4 {
            for ((z, v), r0) in z.iter().zip(f.derivative(&z, k, &no).unwrap()).zip(&plain) {
                let mut near: Vec<f64> = x.iter().map(|x| (x - z).abs()).collect();
                near.sort_by(f64::total_cmp);
                let size = if n > 1 { (1.0 + r0.abs()) * near[1].powi(-(k as i32)) } else { 1.0 };
                check_fh(&x, &y, d, *z, k, v, 1e-9 * (size + v.abs())).unwrap_or_else(|m| panic!("{m} {x:?} {y:?} {d} {z} {k} {v}"));
            }
        }
    }
}

#[test]
fn broken_interpolants_are_refused() {
    let (x, y) = ([0.0, 1.0, 2.0, 4.0], [1.0, -1.0, 0.5, 2.0]);
    let f = FloaterHormann::<f64>::new(&x, &y, 1, &FhOptions { d: 1, ..Default::default() }, &no).unwrap();
    let v = f.eval(&[0.5], &no).unwrap()[0];
    assert!(check_fh(&x, &y, 1, 0.5, 0, v, 1e-14).is_ok());
    assert!(check_fh(&x, &y, 1, 0.5, 0, v + 1e-12, 1e-14).is_err());
    assert!(check_fh(&x, &y, 2, 0.5, 0, v, 1e-14).is_err()); // another d
    assert!(check_fh(&x, &y, 1, 0.5, 1, v, 1e-14).is_err()); // not the derivative
    assert!(check_fh(&x, &y, 1, 0.5, 0, f64::NAN, 1.0).is_err());
    let (w, e) = (f.weights().to_vec(), f.weights_exponent());
    assert!(check_weights(&x, 1, &w, e, 4.0 * U).is_ok());
    assert!(check_weights(&x, 1, &w, e + 1, 4.0 * U).is_err());
    let abs: Vec<f64> = w.iter().map(|w| w.abs()).collect();
    assert!(check_weights(&x, 1, &abs, e, 4.0 * U).is_err());
    let mut off = w.clone();
    off[2] *= 1.0 + 1e-13;
    assert!(check_weights(&x, 1, &off, e, 4.0 * U).is_err());
}

/// Nodes closer together than an ulp of z - x, and points of every kind around them: the bound holds, or is infinite.
#[test]
fn bounds_with_ties() {
    let mut r = R(11);
    let (mut finite, mut ties) = (0, 0);
    for t in 0..600 {
        let n = 2 + r.n(8) as usize;
        let mut x: Vec<f64> = (0..n)
            .map(|k| match t % 4 {
                0 => r.n(2) as f64 + 10f64.powi(-(r.n(21) as i32)) * r.f(),
                1 => 2f64.powi(-60 * k as i32),
                2 => 1.0 + k as f64 * f64::EPSILON,
                _ => (r.n(3) as f64 - 1.0) * 2f64.powi(r.n(900) as i32 - 450) * (1.0 + r.f().abs()),
            })
            .collect();
        x.sort_by(f64::total_cmp);
        x.dedup();
        let n = x.len();
        let d = r.n(n.min(5) as u64) as usize;
        let big = [1.0, 1.0, 1e300, 1e-300][r.n(4) as usize];
        let y: Vec<f64> = (0..n).map(|k| if t % 8 < 4 { (3.0 * x[k]).cos() } else { r.f() } * big).collect();
        let f = FloaterHormann::<f64>::new(&x, &y, 1, &FhOptions { d, ..Default::default() }, &no).unwrap();
        let mut z: Vec<f64> = (0..6).map(|_| x[0] + (x[n - 1] - x[0]) * (r.f().abs() * 1.2 - 0.1)).collect();
        z.extend((0..6).map(|_| (r.f() * 2.0) * 10f64.powi(r.n(22) as i32)));
        z.extend(x.windows(2).map(|w| w[0] / 2.0 + w[1] / 2.0));
        z.extend(x.iter().flat_map(|x| [*x, x * (1.0 + f64::EPSILON), x * (1.0 - f64::EPSILON)]));
        let (v, e) = f.eval_with_bound(&z, &no).unwrap();
        for i in 0..z.len() {
            ties += x.windows(2).any(|w| z[i] - w[0] == z[i] - w[1]) as usize;
            if e[i].is_finite() {
                finite += 1;
                check_fh(&x, &y, d, z[i], 0, v[i], e[i]).unwrap_or_else(|m| panic!("{m} {x:?} {y:?} {d} {:?} {} {}", z[i], v[i], e[i]));
            }
        }
    }
    assert!(finite > 5000 && ties > 1000, "{finite} {ties}");
}

/// Coefficients that grow by more than 1/tol: the default must not answer 0.
#[test]
fn growing_coefficients() {
    let mut r = R(17);
    for t in 0..120 {
        let (m, n) = (r.n(6) as usize, r.n(6) as usize);
        let big = [10.0, 100.0, 1000.0][t % 3];
        let c: Vec<f64> = (0..=m + n).map(|k| (0.5 + r.f().abs()) * f64::powi(big, k as i32) * if r.n(2) == 0 { 1.0 } else { -1.0 }).collect();
        let p = pade(&c, m, n, &PadeOptions::default(), &no).unwrap();
        assert!(p.status == Status::Fits);
        check_exact(&c, m, n, &p.a, &p.b, 1e-9).unwrap_or_else(|e| panic!("{e} ({m}, {n}) {c:?} {p:?}"));
        assert!(check_exact(&c, m, n, &[0.0], &[1.0], 1e-9).is_err());
    }
}
