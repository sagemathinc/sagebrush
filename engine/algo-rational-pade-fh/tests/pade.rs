use pade_fh::*;
fn no() -> bool {
    false
}
fn p(c: &[f64], m: usize, n: usize) -> Pade<f64> {
    pade(c, m, n, &PadeOptions::default(), &no).unwrap()
}
fn exp(n: usize) -> Vec<f64> {
    (0..n).scan(1.0, |s, k| { let v = *s; *s /= (k + 1) as f64; Some(v) }).collect()
}
fn close(a: &[f64], b: &[f64], tol: f64) {
    assert!(a.len() == b.len() && a.iter().zip(b).all(|(x, y)| (x - y).abs() <= tol), "{a:?} {b:?}");
}
const F: [f64; 9] = [1.0, 1.0, 2.0, 6.0, 24.0, 120.0, 720.0, 5040.0, 40320.0];

#[test]
fn exponential() {
    // p_j = (m+n-j)! m! / ((m+n)! j! (m-j)!), q_j = (-1)^j times the same with m and n exchanged
    let side = |m: usize, n: usize, s: f64| -> Vec<f64> { (0..=m).map(|j| s.powi(j as i32) * F[m + n - j] * F[m] / F[m + n] / F[j] / F[m - j]).collect() };
    for m in 0..=4 {
        for n in 0..=4 {
            let r = p(&exp(9), m, n);
            assert_eq!((r.mu, r.nu, r.defect, r.hops, r.matched), (Some(m), n, 0, 0, m + n + 1));
            close(&r.a, &side(m, n, 1.0), 1e-12);
            close(&r.b, &side(n, m, -1.0), 1e-12);
            assert_eq!(r.b[0], 1.0);
        }
    }
    assert!((p(&exp(9), 4, 4).eval(1.0) - 1f64.exp()).abs() < 2e-7);
}
#[test]
fn logarithm() {
    // log(1+z): type (1, 1) is z/(1 + z/2), (2, 2) is (z + z^2/2)/(1 + z + z^2/6)
    let c: Vec<f64> = (0..9).map(|k| if k == 0 { 0.0 } else { (if k % 2 == 1 { 1.0 } else { -1.0 }) / k as f64 }).collect();
    let r = p(&c, 1, 1);
    close(&r.a, &[0.0, 1.0], 1e-15);
    close(&r.b, &[1.0, 0.5], 1e-15);
    let r = p(&c, 2, 2);
    close(&r.a, &[0.0, 1.0, 0.5], 1e-14);
    close(&r.b, &[1.0, 1.0, 1.0 / 6.0], 1e-14);
}
#[test]
fn zero_and_leading_zeros() {
    for (m, n) in [(0, 0), (0, 3), (3, 0), (2, 2)] {
        let r = p(&[0.0; 8], m, n);
        assert_eq!((&r.a[..], &r.b[..], r.mu, r.nu, r.defect, r.matched), (&[0.0][..], &[1.0][..], None, 0, n, m + n + 1));
        assert_eq!(r.eval(3.0), 0.0);
        assert!(r.eval(f64::NAN).is_nan());
    }
    // z^3/(1-z): too low a numerator degree gives 0, else the function
    let c = [0.0, 0.0, 0.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0];
    for m in 0..6 {
        for n in 0..6 {
            let r = p(&c, m, n);
            assert!(r.fits(m + n + 1));
            match (m, n) {
                (0..=2, _) => assert_eq!((r.mu, r.matched), (None, 3.min(m + n + 1))),
                (_, 0) => assert_eq!((r.mu, r.nu), (Some(m), 0)),
                _ => {
                    close(&r.a, &[0.0, 0.0, 0.0, 1.0], 1e-14);
                    close(&r.b, &[1.0, -1.0], 1e-14);
                }
            }
        }
    }
}
#[test]
fn defective_blocks() {
    // GGT section 7
    let r = p(&[1.0, 0.0, 1.0], 1, 1);
    assert_eq!((&r.a[..], &r.b[..], r.defect, r.matched), (&[1.0][..], &[1.0][..], 1, 2));
    // the perturbed function has the pole-zero pair, unless tol covers the perturbation
    let e = 1e-6;
    let r = p(&[1.0, e, 1.0], 1, 1);
    assert_eq!((r.mu, r.nu), (Some(1), 1));
    close(&r.b, &[1.0, -1e6], 1e-3);
    let r = pade(&[1.0, e, 1.0], 1, 1, &PadeOptions { tol: 1e-5, ..Default::default() }, &no).unwrap();
    assert_eq!((r.mu, r.nu), (Some(0), 0));
    // 1/(1-z): every type with n >= 1 is the function
    let t = pade_table(&[1.0; 25], 12, 12, &PadeOptions::default(), &no).unwrap();
    for m in 0..=12 {
        for n in 0..=12 {
            let r = t.get(m, n).unwrap();
            if n > 0 {
                close(&r.a, &[1.0], 1e-14);
                close(&r.b, &[1.0, -1.0], 1e-14);
            } else {
                assert_eq!((r.mu, r.nu), (Some(m), 0));
            }
        }
    }
    assert_eq!(t.dims(), (12, 12));
    assert_eq!(t.types()[1], (Some(0), 1));
    assert!(t.get(13, 0).is_none() && t.get(0, 13).is_none());
    // the paper's Fig. 3
    let mut c = [0.0; 31];
    for k in [0, 1, 8, 20, 30] {
        c[k] = 1.0;
    }
    let r = p(&c, 14, 9);
    assert_eq!((r.mu, r.nu), (Some(8), 0));
    close(&r.a, &c[..9], 1e-14);
}
#[test]
fn degrees_come_down_when_the_null_vector_is_uncertain() {
    // (-3 - z - 2 z^2 ... )/(1 + z ...) of exact type (1, 3): the fixed threshold of the paper keeps rounding errors of 1e-13 as b_4..b_6
    let c = [-3.0, 2.0, -5.0, 10.0, -17.0, 32.0, -59.0, 108.0, -199.0, 366.0, -673.0];
    for n in 3..=9 {
        let r = p(&c, 1, n);
        assert_eq!((r.mu, r.nu), (Some(1), 3), "{n}: {r:?}");
        assert!(r.fits(n + 2));
    }
}
#[test]
fn noise() {
    // GGT Fig. 4: 1/(1-z) with noise 1e-6
    let mut x = 9u64;
    let c: Vec<f64> = (0..41).map(|_| { x = x.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407); 1.0 + 1e-6 * ((x >> 12) as f64 / (1u64 << 51) as f64 - 1.0) }).collect();
    for n in 1..=20 {
        let r = pade(&c, n, n, &PadeOptions { tol: 1e-5, ..Default::default() }, &no).unwrap();
        assert_eq!((r.mu, r.nu), (Some(0), 1), "{n}");
        assert!((r.b[1] + 1.0).abs() < 1e-5);
        assert_eq!(p(&c, n, n).nu, n);
    }
}
#[test]
fn never_zero_for_data_that_are_not() {
    // Algorithm 2 as published answers r = 0 here: 1/f has large coefficients, so b_0 = c_0 a_0 is below tol |b| and is "cancelled"
    let mut c = vec![1.0; 14];
    c[0] = 1e-6;
    let r = p(&c, 0, 13);
    assert!(r.fits(14) && r.mu == Some(0) && r.nu > 0, "{r:?}");
    // 1/f by recurrence
    let mut q = vec![1.0f64];
    for k in 1..=3 {
        q.push(-(1..=k).map(|j| c[j] * q[k - j]).sum::<f64>() / c[0]);
    }
    for k in 0..=3 {
        assert!((r.b[k] / q[k] - 1.0).abs() < 1e-9, "{k} {r:?}");
    }
    assert!((r.a[0] - 1e-6).abs() < 1e-18);
}
#[test]
fn scaling() {
    let c: Vec<f64> = (0..11).map(|k| 1024f64.powi(k)).collect(); // 1/(1 - 1024 z)
    // c_0 is noise against |c|: 0 by the published algorithm, and that is said; the default changes the variable
    let r = pade(&c, 0, 10, &PadeOptions { steps: Steps::Paper, ..Default::default() }, &no).unwrap();
    assert_eq!((r.mu, r.status, r.fits(11), r.scale), (None, Status::Negligible, false, 0));
    let r = p(&c, 0, 10);
    assert_eq!((r.mu, r.nu, r.status, r.scale), (Some(0), 1, Status::Fits, -10));
    let auto = PadeOptions { scale: Scale::Auto, ..Default::default() };
    let r = pade(&c, 0, 10, &auto, &no).unwrap();
    assert_eq!((&r.a[..], r.nu, r.scale), (&[1.0][..], 1, -10));
    close(&r.b, &[1.0, -1024.0], 1e-10);
    assert_eq!(pade(&c, 0, 10, &PadeOptions { scale: Scale::Pow2(-10), ..Default::default() }, &no).unwrap(), r);
    // f(z) -> 2^i f(2^j z) changes only what it must
    let e = exp(9);
    let r = pade(&e, 4, 4, &auto, &no).unwrap();
    for (i, j) in [(0, 7), (500, -30), (-900, 3), (3, 0)] {
        let two = |k: i32| 2f64.powi(k);
        let c: Vec<f64> = e.iter().enumerate().map(|(k, x)| x * two(j * k as i32) * two(i)).collect();
        let s = pade(&c, 4, 4, &auto, &no).unwrap();
        for k in 0..5 {
            assert_eq!(s.a[k], r.a[k] * two(j * k as i32) * two(i));
            assert_eq!(s.b[k], r.b[k] * two(j * k as i32));
        }
    }
    // a tie in the rounding of the slope: s and s - j, the same type
    let c = [1e-7, 24.0, 2e-15, 512.0, 2e-15];
    let r = pade(&c, 2, 2, &auto, &no).unwrap();
    let d: Vec<f64> = c.iter().enumerate().map(|(k, x)| x * 2f64.powi(17 * k as i32 - 4)).collect();
    let s = pade(&d, 2, 2, &auto, &no).unwrap();
    assert_eq!((s.scale, s.mu, s.nu, s.status), (r.scale - 17, r.mu, r.nu, r.status));
    // the same with random series of all shapes, bit by bit
    let mut x = 5u64;
    let mut next = |k: i64| { x = x.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407); (x >> 33) as i64 % (2 * k + 1) - k };
    for _ in 0..3000 {
        let (m, n) = (next(4).unsigned_abs() as usize, next(4).unsigned_abs() as usize);
        let (i, j, spread) = (next(40) as i32, next(20) as i32, 1 + next(30).abs());
        let c: Vec<f64> = (0..=m + n).map(|_| next(1000) as f64 * 2f64.powi(next(spread) as i32)).collect();
        let d: Vec<f64> = c.iter().enumerate().map(|(k, x)| x * 2f64.powi(j * k as i32 + i)).collect();
        let (r, s) = (pade(&c, m, n, &auto, &no).unwrap(), pade(&d, m, n, &auto, &no).unwrap());
        let a: Vec<f64> = r.a.iter().enumerate().map(|(k, x)| x * 2f64.powi(j * k as i32 + i)).collect();
        let b: Vec<f64> = r.b.iter().enumerate().map(|(k, x)| x * 2f64.powi(j * k as i32)).collect();
        assert_eq!((&a, &b, r.mu, r.residual, r.status), (&s.a, &s.b, s.mu, s.residual, s.status), "{c:?} {m} {n} {i} {j}");
    }
    // huge and tiny data
    for f in [1e-320, 1e-300, 1e300] {
        let c: Vec<f64> = [1.0, 1.0, 1.0, 1.0].iter().map(|x| x * f).collect();
        let r = p(&c, 1, 1);
        assert!(r.a.len() == 1 && (r.a[0] / f - 1.0).abs() < 1e-15 && r.nu == 1, "{r:?}");
        assert!((r.b[1] + 1.0).abs() < 1e-14);
    }
}
#[test]
fn complex_data() {
    // f(iz) for exp, and a complex pole: 1/(1 - w z)
    let i = C64::new(0.0, 1.0);
    let mut u = C64::new(1.0, 0.0);
    let e: Vec<C64> = exp(9).iter().map(|x| { let v = C64::new(u.re * x, u.im * x); u = u * i; v }).collect();
    let (r, s) = (pade_complex(&e, 3, 4, &PadeOptions::default(), &no).unwrap(), p(&exp(9), 3, 4));
    let v = r.eval(C64::new(0.3, 0.2)) - s.eval_complex(C64::new(-0.2, 0.3));
    assert!(v.re.abs() + v.im.abs() < 1e-13);
    let w = C64::new(0.6, 0.8);
    let mut u = C64::new(1.0, 0.0);
    let c: Vec<C64> = (0..13).map(|_| { let v = u; u = u * w; v }).collect();
    let r = pade_complex(&c, 6, 6, &PadeOptions::default(), &no).unwrap();
    assert_eq!((r.mu, r.nu), (Some(0), 1));
    let d = r.b[1] + w;
    assert!(d.re.abs() + d.im.abs() < 1e-14);
    assert!(pade_table_complex(&c, 3, 3, &PadeOptions::default(), &no).unwrap().get(3, 3).unwrap().nu == 1);
}
#[test]
fn evaluation() {
    let r = Pade { a: vec![1.0, 2.0], b: vec![1.0, -1.0], mu: Some(1), nu: 1, defect: 0, matched: 3, residual: 0.0, sigma_kept: 1.0, sigma_dropped: 0.0, b0: 1.0, hops: 0, scale: 0, status: Status::Fits };
    assert_eq!((r.eval(0.0), r.eval(2.0), r.eval(f64::INFINITY), r.eval(f64::NEG_INFINITY)), (1.0, -5.0, -2.0, -2.0));
    assert!(r.eval(1.0).is_infinite() && r.eval(f64::NAN).is_nan());
    assert_eq!(r.eval(1e300), -2.0);
    let r = Pade { a: vec![1.0], b: vec![1.0, 0.0, 1.0], nu: 2, ..r };
    assert_eq!((r.eval(f64::INFINITY), r.eval(1e200), r.eval(2.0)), (0.0, 0.0, 0.2));
}
#[test]
fn plain() {
    // SciPy's documentation: pade(e_exp, 2) has p(1)/q(1) = 2.7179487179487181
    let r = pade_plain(&exp(6), 2, None, &no).unwrap();
    assert_eq!((r.p.len(), r.q.len()), (4, 3));
    assert!((r.eval(1.0) - 2.7179487179487181).abs() < 1e-15 && !r.ill_conditioned && r.rcond > 1e-4);
    // singular although 1/(1-z) is the approximant; and for the zero series
    assert_eq!(pade_plain(&[1.0; 5], 2, None, &no), Err(Error::Singular(1)));
    assert_eq!(pade_plain(&[0.0; 3], 1, None, &no), Err(Error::Singular(0)));
    assert_eq!(pade_plain(&[1.0, 0.0, 1.0], 1, None, &no), Err(Error::Singular(0)));
    // nearly: an answer with a warning
    let c: Vec<f64> = (0..5).map(|k| 3f64.powi(-k)).collect();
    if let Ok(r) = pade_plain(&c, 2, None, &no) {
        assert!(r.ill_conditioned);
    }
    assert_eq!(pade_plain(&[1.0, 2.0], 0, None, &no).unwrap().p, [1.0, 2.0]);
    assert_eq!(pade_plain(&[1.0, 2.0], 2, None, &no), Err(Error::TooFewCoefficients { needed: 3, given: 2 }));
    assert_eq!(pade_plain(&[1.0, 2.0], 1, Some(1), &no), Err(Error::TooFewCoefficients { needed: 3, given: 2 }));
    assert_eq!(pade_plain(&[1.0, f64::NAN], 1, None, &no), Err(Error::NonFinite(1)));
    let c = [C64::new(1.0, 0.0), C64::new(0.0, 1.0), C64::new(-0.5, 0.0)]; // exp(iz)
    let r = pade_plain_complex(&c, 1, None, &no).unwrap();
    assert!((r.q[1].im + 0.5).abs() < 1e-15 && (r.p[1].im - 0.5).abs() < 1e-15);
}
#[test]
fn errors() {
    let o = PadeOptions::default();
    assert_eq!(pade(&[], 0, 0, &o, &no), Err(Error::TooFewCoefficients { needed: 1, given: 0 }));
    assert_eq!(pade(&[1.0, 1.0], 1, 1, &o, &no), Err(Error::TooFewCoefficients { needed: 3, given: 2 }));
    assert_eq!(pade(&[1.0, f64::INFINITY, 1.0], 1, 1, &o, &no), Err(Error::NonFinite(1)));
    assert!(pade(&[1.0, 1.0, f64::NAN], 1, 0, &o, &no).is_ok()); // not used
    for tol in [-1.0, 1.0, f64::NAN, f64::INFINITY] {
        assert_eq!(pade(&[1.0], 0, 0, &PadeOptions { tol, ..o }, &no), Err(Error::BadTolerance));
    }
    assert_eq!(pade(&[1.0], usize::MAX, 1, &o, &no), Err(Error::TooLarge));
    assert_eq!(pade(&[1.0; 9], 4, 4, &o, &|| true), Err(Error::Cancelled));
    // a tolerance that would drop everything keeps the largest entry of b
    assert!(pade(&exp(9), 4, 4, &PadeOptions { tol: 0.9, ..o }, &no).is_ok());
    // tol = 0: nothing is dropped but zeros
    assert_eq!(pade(&[1.0, 0.0, 1.0], 1, 1, &PadeOptions { tol: 0.0, ..o }, &no).unwrap().nu, 0);
}
#[test]
fn slowly_decaying_series_are_reduced_not_rescaled() {
    // GGT Fig. 8: log(1.2 - z), type (10, 10) whatever larger type is asked; the residual of the reduction is reported
    let c: Vec<f64> = (0..101).map(|k| if k == 0 { 1.2f64.ln() } else { -(1.2f64).powi(-k) / k as f64 }).collect();
    for n in [10, 20, 50] {
        let r = p(&c, n, n);
        assert_eq!((r.mu, r.nu, r.scale), (Some(10), 10, 0));
        for z in [-0.5, 0.25, 0.5] {
            assert!((r.eval(z) - (1.2 - z as f64).ln()).abs() < 1e-14);
        }
        // (measured in Auto's variable, where the last coefficients weigh as much as the first)
        assert!(r.residual < 1e-8 && (r.fits(2 * n + 1) || n > 10), "{n} {r:?}");
    }
}
#[test]
fn growing_coefficients() {
    // f(Kz) where c_0..c_m are far below 1e-14 of the last coefficients: right values, or a status that says no
    let log = |k: usize| if k == 0 { 0.0 } else { (if k % 2 == 1 { 1.0 } else { -1.0 }) / k as f64 };
    let geo = |_: usize| 1.0;
    let (mut s, mut t) = (vec![1.0f64], vec![1.0f64]); // (1+z)^(1/2), (1+z)^(1/3)
    for k in 1..=40 {
        let j = k as f64;
        s.push(s[k - 1] * (1.5 - j) / j);
        t.push(t[k - 1] * (4.0 / 3.0 - j) / j);
    }
    let atan = |k: usize| if k % 2 == 0 { 0.0 } else { (if k % 4 == 1 { 1.0 } else { -1.0 }) / k as f64 };
    let e: Vec<f64> = exp(41).iter().scan(0.0, |s, x| { *s += x; Some(*s) }).collect(); // exp(z)/(1-z)
    type Case<'a> = (&'a dyn Fn(usize) -> f64, &'a dyn Fn(f64) -> f64);
    let half = |k: usize| s[k];
    let third = |k: usize| t[k];
    let quot = |k: usize| e[k];
    let cases: [Case; 6] = [(&log, &|z| z.ln_1p()), (&geo, &|z| 1.0 / (1.0 - z)), (&half, &|z| (1.0 + z).sqrt()), (&third, &|z| (1.0 + z).cbrt()), (&atan, &|z| z.atan()), (&quot, &|z| z.exp() / (1.0 - z))];
    for (i, (c, f)) in cases.iter().enumerate() {
        for big in [5.0f64, 10.0, 20.0, 50.0, 100.0, 1000.0] {
            for n in [8, 10, 15, 20] {
                let c: Vec<f64> = (0..=2 * n).map(|k| c(k) * big.powi(k as i32)).collect();
                for scale in [Scale::None, Scale::Auto] {
                    let r = pade(&c, n, n, &PadeOptions { scale, ..Default::default() }, &no).unwrap();
                    let bad = [-0.5, -0.25, 0.25, 0.5].iter().map(|z| (r.eval(z / big) / f(*z) - 1.0).abs()).fold(0.0, f64::max);
                    // (type (8, 8) is good to 2e-12 for the logarithm and 1e-9 for the arctangent)
                    assert!(r.mu.is_some() && bad < if n == 8 { 2e-9 } else { 2e-11 }, "{i} {big} {n} {scale:?} {bad} {r:?}");
                }
                let r = pade(&c, n, n, &PadeOptions { steps: Steps::Paper, ..Default::default() }, &no).unwrap();
                assert!(r.mu.is_some() || (r.status == Status::Negligible && !r.fits(2 * n + 1)));
            }
        }
    }
}
#[test]
fn auto_is_not_misled_by_noise() {
    // atan with its zeros replaced by noise, of 1e-17 and of 1e-60 of their neighbours; z^4 too: three of four are noise
    for noise in [1e-17, 1e-60] {
        for (gap, big) in [(2, 1.0), (2, 30.0), (2, 0.01), (4, 7.0)] {
            for n in [5usize, 7, 8, 10] {
                let c: Vec<f64> = (0..=2 * n).map(|k| f64::powi(big, k as i32) * if k % gap == 1 % gap { (if (k / gap) % 2 == 0 { 1.0 } else { -1.0 }) / k as f64 } else { noise * (1.0 + k as f64 / 9.0) }).collect();
                let r = pade(&c, n, n, &PadeOptions { scale: Scale::Auto, ..Default::default() }, &no).unwrap();
                let (z, mut t, mut s) = (0.4f64, 0.4f64, 0.0);
                for j in 0..200 {
                    s += (if j % 2 == 0 { 1.0 } else { -1.0 }) * t / (1 + gap * j) as f64;
                    t *= z.powi(gap as i32);
                }
                assert!((r.eval(z / big) - s).abs() < 2e-6, "{noise} {gap} {big} {n} {} {s} {r:?}", r.eval(z / big));
            }
        }
    }
}
#[test]
fn an_absurd_variable_is_left() {
    for s in [300, 60, 4000] {
        let r = pade(&exp(9), 4, 4, &PadeOptions { scale: Scale::Pow2(s), ..Default::default() }, &no).unwrap();
        assert!(r.mu.is_some() && (r.eval(0.5) - 0.5f64.exp()).abs() < 1e-9, "{r:?}");
        let r = pade(&exp(9), 4, 4, &PadeOptions { scale: Scale::Pow2(s), steps: Steps::Paper, ..Default::default() }, &no).unwrap();
        assert!(r.mu.is_none() && !r.fits(9));
    }
}
#[test]
fn no_largest_degree() {
    // (stopped after a few looks at `cancel`)
    let looks = std::cell::Cell::new(0);
    let stop = || { looks.set(looks.get() + 1); looks.get() > 3 };
    assert_eq!(pade(&[1.0; 2202], 0, 2201, &PadeOptions::default(), &stop).unwrap_err(), Error::Cancelled);
    assert!((singular_values(&[1.0; 2500], 1, 2500, &no).unwrap()[0] - 50.0).abs() < 1e-13);
}
#[test]
fn nonzero_results_are_judged_too() {
    // the first coefficients are lost, but not all: once wrong by up to 40 %, with status Fits
    let f = |k: usize| (1..=k).map(|j| j as f64).product::<f64>();
    let log = |k: usize| if k == 0 { 0.0 } else { (if k % 2 == 1 { 1.0 } else { -1.0 }) / k as f64 };
    let power = |k: usize| (1..=k).map(|j| (0.5 + j as f64) / j as f64).product::<f64>(); // (1-z)^(-3/2)
    let quot = |k: usize| (0..=k).map(|j| 1.0 / f(j)).sum::<f64>(); // exp(z)/(1-z)
    let ten = |k: usize| 10.0 + 1.0 / f(k);
    let one = |k: usize| 1.0 + 1.0 / f(k);
    let cos = |k: usize| 1.0 + if k % 2 == 0 { (if k % 4 == 0 { 1.0 } else { -1.0 }) / f(k) } else { 0.0 };
    type Case<'a> = (&'a dyn Fn(usize) -> f64, &'a dyn Fn(f64) -> f64, f64, usize, usize);
    let cases: [Case; 6] = [
        (&log, &|z| z.ln_1p(), 4.0, 20, 5),
        (&power, &|z| (1.0 - z).powf(-1.5), 3.0, 20, 5),
        (&quot, &|z| z.exp() / (1.0 - z), 2.5, 30, 3),
        (&ten, &|z| z.exp() + 10.0 / (1.0 - z), 2.0, 10, 32),
        (&one, &|z| z.exp() + 1.0 / (1.0 - z), 2.0, 26, 20),
        (&cos, &|z| z.cos() + 1.0 / (1.0 - z), 1.5, 46, 33),
    ];
    for (i, (c, g, big, m, n)) in cases.iter().enumerate() {
        let c: Vec<f64> = (0..=m + n).map(|k| c(k) * big.powi(k as i32)).collect();
        let r = p(&c, *m, *n);
        for z in [-0.5, -0.2, 0.1, 0.5] {
            assert!((r.eval(z / big) / g(z) - 1.0).abs() < 1e-11, "{i} {z} {} {} {r:?}", r.eval(z / big), g(z));
        }
    }
    // small in the unit disc, but good in all of its own: log(1 + z/100)
    let c: Vec<f64> = (0..41).map(|k| log(k) * 0.01f64.powi(k as i32)).collect();
    let r = p(&c, 20, 20);
    assert!((r.eval(-50.0) + 2f64.ln()).abs() < 1e-13 && (r.eval(50.0) - 1.5f64.ln()).abs() < 1e-13, "{r:?}");
    // a very small variable leaves c_0 alone: that doesn't fit either
    let r = pade(&exp(9), 4, 4, &PadeOptions { scale: Scale::Pow2(-300), ..Default::default() }, &no).unwrap();
    assert!((r.eval(0.5) - 0.5f64.exp()).abs() < 1e-9, "{r:?}");
}
#[test]
fn noise_is_not_fitted() {
    // decreasing coefficients with noise of one absolute size: as good in the unit disc as the published algorithm
    let mut x = 77u64;
    let mut noise = || { x = x.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407); (x >> 12) as f64 / (1u64 << 51) as f64 - 1.0 };
    for big in [0.1f64, 0.3, 0.5, 0.7] {
        for (m, n) in [(5, 5), (12, 12), (20, 20), (20, 5), (30, 3), (5, 20)] {
            for (eps, tol) in [(1e-16, 1e-14), (1e-10, 1e-8), (1e-6, 1e-4)] {
                let c: Vec<f64> = (0..=m + n).map(|k| big.powi(k as i32) / (1.0 + k as f64) + eps * noise()).collect(); // -log(1-z)/z
                let g = |z: f64| -(-z * big).ln_1p() / (z * big);
                let bad = |steps| {
                    let r = pade(&c, m, n, &PadeOptions { tol, steps, ..Default::default() }, &no).unwrap();
                    [-0.5 / big, 0.5 / big, 0.2, -0.3].iter().filter(|z: &&f64| z.abs() <= 1.0).map(|z| (r.eval(*z) / g(*z) - 1.0).abs()).fold(0.0, f64::max)
                };
                let (a, b) = (bad(Steps::Guarded), bad(Steps::Paper));
                assert!(a < 100.0 * f64::max(b, tol), "{big} {m} {n} {eps} {a} {b}");
            }
        }
    }
}
/// Gaussian enough: the sum of 12 uniform numbers.
fn normal(x: &mut u64) -> f64 {
    (0..12).map(|_| { *x = x.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407); (*x >> 12) as f64 / (1u64 << 52) as f64 }).sum::<f64>() - 6.0
}
/// Has q a zero in |z| < 1? The Schur-Cohn recursion on z^n q(1/z), whose zeros must all lie inside.
fn pole_inside(b: &[f64]) -> bool {
    let mut b = b.to_vec();
    while b.len() > 1 {
        let n = b.len() - 1;
        if b[0].abs() <= b[n].abs() {
            return true;
        }
        let c = b[n] / b[0];
        b = (0..n).map(|j| b[j] - c * b[n - j]).collect();
    }
    false
}
#[test]
fn noise_is_not_kept_as_poles() {
    let c = [1.0, 3e-17, -7e-17, 5e-17, 9e-17, -4e-17, 6e-17];
    let r = p(&c, 4, 2);
    assert!(r.a == [1.0] && r.b == [1.0] && r.status == Status::Fits, "{r:?}");
    let c: Vec<f64> = c.iter().enumerate().map(|(k, x)| if k == 0 { 1.0 } else { x * 1e6 }).collect();
    let r = pade(&c, 4, 2, &PadeOptions { tol: 1e-8, ..Default::default() }, &no).unwrap();
    assert!(r.a == [1.0] && r.b == [1.0] && r.status == Status::Fits, "{r:?}");
    assert!(pole_inside(&[1.0, 0.0, -1.21]) && !pole_inside(&[1.0, -1.0, 0.5]) && pole_inside(&[1.0, -1.7, 0.6999]) && !pole_inside(&[1.0]));
    let mut x = 5u64;
    let mut wrong = 0;
    for t in 0..2000usize {
        let (m, n) = (1 + t % 10, 1 + t / 10 % 10);
        let mu = (t / 100 % 4).min(m - 1);
        let (eps, tol) = [(1e-16, 1e-14), (1e-12, 1e-10), (1e-6, 1e-4)][t % 3];
        let c: Vec<f64> = (0..=m + n).map(|k| if k <= mu { (1.0 + 0.2 * normal(&mut x).clamp(-3.0, 3.0)) * if k % 2 == 0 { 1.0 } else { -1.0 } } else { 0.0 } + eps * normal(&mut x)).collect();
        let r = pade(&c, m, n, &PadeOptions { tol, ..Default::default() }, &no).unwrap();
        assert!(r.status != Status::Fits || !pole_inside(&r.b), "{c:?} ({m}, {n}) {r:?}");
        wrong += (r.mu != Some(mu) || r.nu != 0) as usize;
    }
    // (far poles, harmless in |z| <= 1; the published algorithm: about 40)
    assert!(wrong < 120, "{wrong}");
}
#[test]
fn a_noisy_rational_function_gets_no_extra_pole_near_the_disc() {
    // one pole at 0.6 and noise of one absolute size, far below tol: the first result is right, a candidate that fits the noise isn't
    let mut x = 9u64;
    let (mut extra, mut all) = (0, 0);
    for t in 0..300usize {
        let (m, n) = (1 + t % 12, 1 + t / 12 % 12);
        let top = 0.6f64.powi(-((m + n) as i32));
        let c: Vec<f64> = (0..=m + n).map(|k| 0.6f64.powi(-(k as i32)) + 1e-12 * top * normal(&mut x)).collect();
        let r = pade(&c, m, n, &PadeOptions { tol: 1e-10, ..Default::default() }, &no).unwrap();
        // (without the factor 1 - z/0.6)
        let mut q = vec![0.0; r.b.len().max(2) - 1];
        for j in 0..q.len() {
            q[j] = r.b[j] + if j > 0 { q[j - 1] / 0.6 } else { 0.0 };
        }
        all += 1;
        extra += (r.nu > 1 && pole_inside(&q)) as usize;
    }
    assert!(extra * 100 <= all, "{extra} of {all}");
}
#[test]
fn a_cancelled_pole_is_taken_out_and_the_rest_kept() {
    // exp(z/100) at (25, 10): round 3's result had a pole and a zero at 4e-8; without them all digits stay, at |z| = 50 too
    let c: Vec<f64> = exp(36).iter().enumerate().map(|(k, x)| x * 0.01f64.powi(k as i32)).collect();
    let r = p(&c, 25, 10);
    assert!((r.eval(50.0) / 0.5f64.exp() - 1.0).abs() < 1e-13 && (r.eval(-50.0) * 0.5f64.exp() - 1.0).abs() < 1e-13, "{r:?}");
    assert!(r.nu > 0 && !pole_inside(&r.b), "{r:?}");
}
#[test]
fn complex_noise_is_not_kept_either() {
    let mut x = 3u64;
    for t in 0..300usize {
        let (m, n) = (1 + t % 8, 1 + t / 8 % 8);
        let c: Vec<C64> = (0..=m + n).map(|k| C64::new(if k == 0 { 1.0 } else { 0.0 } + 1e-16 * normal(&mut x), 1e-16 * normal(&mut x))).collect();
        let r = pade_complex(&c, m, n, &PadeOptions::default(), &no).unwrap();
        // |b_1| + |b_2| + ... < 1: no zero of q in |z| <= 1
        assert!(r.status == Status::Fits && r.b[1..].iter().map(|b| b.re.abs() + b.im.abs()).sum::<f64>() < 1.0, "{t} {r:?}");
    }
}
#[test]
fn wild_coefficients_never_panic() {
    // sizes over the whole range of a double, zeros and subnormal numbers, all options (once: an index beyond the roots, when q's last
    // coefficient had underflowed)
    let mut x = 88172645463325252u64;
    let mut next = move || {
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        x
    };
    for t in 0..60_000usize {
        let (m, n) = ((next() % 9) as usize, (next() % 9) as usize);
        let mut wild = || match next() % 8 {
            0 => 0.0,
            1..=3 => f64::from_bits(next()),
            4 => f64::from_bits(next() >> 13),
            _ => (next() >> 11) as f64 / (1u64 << 52) as f64 - 1.0,
        };
        let c: Vec<f64> = (0..=m + n).map(|_| Some(wild()).filter(|x| x.is_finite()).unwrap_or(1.0)).collect();
        let d: Vec<C64> = c.iter().map(|x| C64::new(*x, Some(wild()).filter(|x| x.is_finite()).unwrap_or(1.0))).collect();
        let scale = [Scale::None, Scale::Auto, Scale::Pow2((next() % 3000) as i32 - 1500)][t % 3];
        let o = PadeOptions { tol: [1e-14, 0.0, 1e-8, 0.5, 0.99][t / 3 % 5], scale, ..Default::default() };
        if let Ok(r) = pade(&c, m, n, &o, &no) {
            assert!(r.b[0] == 1.0 && r.a.len() <= m + 1 && r.b.len() <= n + 1 && r.a.iter().chain(&r.b).all(|x| x.is_finite()), "{c:?} {o:?} {r:?}");
        }
        if let Ok(r) = pade_complex(&d, m, n, &o, &no) {
            assert!(r.b[0] == C64::new(1.0, 0.0) && r.a.len() <= m + 1 && r.b.len() <= n + 1, "{d:?} {o:?} {r:?}");
        }
    }
}
#[test]
fn a_gross_misfit_is_not_taken_for_noise() {
    // exp(.696z) + 1e-9 exp(-(7.61z)^2): the small part takes over in the high coefficients. The first result misses it by 1e-3 or so,
    // and the good candidate's poles have small shares: they were taken for noise, and 7e-10 was lost.
    let (m, n) = (23, 23);
    let (mut e, mut g) = (1.0f64, 1e-9f64);
    let mut c = Vec::new();
    for k in 0..=m + n {
        c.push(e + if k % 2 == 0 { g } else { 0.0 });
        e *= 0.696 / (k + 1) as f64;
        if k % 2 == 1 {
            g *= -7.61 * 7.61 / (k / 2 + 1) as f64;
        }
    }
    let r = pade(&c, m, n, &PadeOptions::default(), &no).unwrap();
    for z in [-0.5f64, -0.275, 0.065, 0.2, 0.45] {
        let f = (0.696 * z).exp() + 1e-9 * (-(7.61 * z).powi(2)).exp();
        assert!((r.eval(z) - f).abs() < 1e-14, "{z} {} {f} {:?} {:?}", r.eval(z), (r.mu, r.nu), r.status);
    }
}
#[test]
fn a_kept_promise_is_not_given_up() {
    // exp(-(.0141z)^2) + (.0434z)^11 at (8, 8): the first result (4, 4) is good to the last digit in |z| <= 1. A candidate that is better
    // in Auto's variable but breaks the promise replaced it: `Misses`, and 1e-9 off at 1/2.
    let mut c = vec![0.0f64; 17];
    let mut g = 1.0f64;
    for k in 0..=8 {
        c[2 * k] = g;
        g *= -0.0141 * 0.0141 / (k + 1) as f64;
    }
    c[11] = 0.0434f64.powi(11);
    let r = pade(&c, 8, 8, &PadeOptions::default(), &no).unwrap();
    assert_eq!(r.status, Status::Fits);
    for z in [-0.5f64, -0.275, 0.065, 0.2, 0.45, 1.0] {
        let f = (-(0.0141 * z).powi(2)).exp() + (0.0434 * z).powi(11);
        assert!((r.eval(z) - f).abs() < 1e-14, "{z} {} {f} {:?}", r.eval(z), (r.mu, r.nu));
    }
    // 1/(1-z/100)^3: a candidate that all but keeps it is taken, for it is good far outside |z| <= 1 too
    let c: Vec<f64> = (0..=25i32).map(|k| ((k + 1) * (k + 2) / 2) as f64 * 0.01f64.powi(k)).collect();
    let r = pade(&c, 20, 5, &PadeOptions::default(), &no).unwrap();
    for z in [-50.0f64, -1.0, 0.5, 1.0, 50.0] {
        assert!((r.eval(z) * (1.0 - z / 100.0).powi(3) - 1.0).abs() < 1e-9, "{z} {} {:?} {:?}", r.eval(z), (r.mu, r.nu), r.status);
    }
}
