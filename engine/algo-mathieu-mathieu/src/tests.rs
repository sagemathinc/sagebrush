//! Tests of the inside: how many digits the product series lose
use super::*;
use crate::radial::LOSS_MAX;

/// For orders, parameters and arguments from the environment: loss of the two kinds, and whether the Wronskian check passes
#[test]
#[ignore]
fn scan_loss() {
    let list = |n: &str, d: &str| -> Vec<f64> { std::env::var(n).unwrap_or(d.into()).split(',').map(|x| x.parse().unwrap()).collect() };
    let (ns, qs, zs) = (list("NS", "0,20,200"), list("QS", "1e4,-1e4"), list("ZS", "0,0.02,0.3,1,3"));
    for &q in &qs {
        for &n in &ns {
            for p in [Parity::Even, Parity::Odd] {
                let n = n as u32;
                if n == 0 && p == Parity::Odd { continue; }
                let t = std::time::Instant::now();
                let (c, m) = class(p, n, q);
                let sol = solve(c, m, q.abs(), 0, &never).unwrap();
                let (k, top, a) = (sol.c.len(), sol.top, sol.lambda.hi);
                let r = Radial::new(sol, q < 0.0, p == Parity::Even, &never);
                print!("q {q} n {n} {p:?} a/2q {:.3} K {k} m {m} top {top} {:?}:", a / 2.0 / q.abs(), t.elapsed());
                match r {
                    Err(e) => println!("{e:?}"),
                    Ok(r) => {
                        for &z in &zs {
                            let l = r.losses(z);
                            print!(" [{:.1} {:.1}]{}", l[0], l[1], match r.at(z, &never) { Ok(_) => "", Err(_) => "BAD" });
                        }
                        println!();
                    }
                }
            }
        }
    }
}

/// The search for the divisor row finds one that loses few digits, for both kinds, wherever the products are used
#[test]
#[ignore]
fn worst_loss() {
    let mut worst = (0.0, String::new());
    let seed: u64 = std::env::var("SEED").ok().and_then(|s| s.parse().ok()).unwrap_or(1);
    let mut x = seed.wrapping_mul(0x9e3779b97f4a7c15) | 1;
    let mut rnd = || {
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        (x >> 11) as f64 / (1u64 << 53) as f64
    };
    let start = std::time::Instant::now();
    let (mut count, mut bad) = (0, 0);
    while start.elapsed().as_secs() < 45 {
        let n = 10f64.powf(rnd() * 4.0) as u32;
        let q = 10f64.powf(rnd() * 11.0 - 3.0);
        let p = if rnd() < 0.5 { Parity::Even } else { Parity::Odd };
        let (c, m) = class(p, n, q);
        let r = Radial::new(solve(c, m, q, 0, &never).unwrap(), false, p == Parity::Even, &never).unwrap();
        for _ in 0..4 {
            let z = rnd() * (if rnd() < 0.5 { 2.0 } else { 6.0 });
            let l = r.losses(z);
            count += 1;
            let w = l[0].max(l[1]);
            bad += (w > LOSS_MAX || w.is_nan()) as u32;
            if w > worst.0 || w.is_nan() {
                worst = (w, format!("{p:?} {n} {q} {z} {l:?}"));
            }
        }
    }
    println!("seed {seed}: {count} arguments, {bad} refused, most bits lost {worst:?}");
}
/// Orders where the good divisor rows are few (each was refused, or its Wronskian check failed, in an earlier version)
#[test]
fn hard_rows() {
    for (p, n, q, z) in [
        (Parity::Even, 10_000, 587608.4644127113, 1.0478345309305446),
        (Parity::Odd, 9124, 14996271.795697307, 0.7771392785332618),
    ] {
        let (c, m) = class(p, n, q);
        let r = Radial::new(solve(c, m, q, 0, &never).unwrap(), false, p == Parity::Even, &never).unwrap();
        assert!(r.losses(z).iter().all(|&l| l <= 30.0));
        assert!(r.at(z, &never).is_ok());
    }
}
/// sin and cos of a double-double just beyond an odd multiple of pi/4, where the low part moves it into the next quarter
#[test]
fn quarter_boundary() {
    use crate::elem::sincos_any;
    let mut moved = 0;
    for j in 1..400i64 {
        let x = ((2 * j - 1) * 1_000_001) as f64 * std::f64::consts::FRAC_PI_4;
        for lo in [0.49, -0.49] {
            let lo = lo * (f64::from_bits(x.to_bits() + 1) - x);
            let (s, c) = sincos_any(Dw::from_f64(x));
            let (s, c) = (s.hi, c.hi);
            // (lo is below 1e-7: two terms of its sine and cosine)
            let (sl, cl) = (lo, -0.5 * lo * lo);
            let (u, v) = sincos_any(Dw::new(x, lo));
            assert!((u.hi - s - (s * cl + c * sl)).abs() < 3e-16 && (v.hi - c - (c * cl - s * sl)).abs() < 3e-16, "{x} {lo}");
            moved += (reduce(Dw::new(x, lo)).0 != reduce(Dw::from_f64(x)).0) as u32;
        }
    }
    assert!(moved > 0);
}
