//! Timings of lfun::l_values (single runs; for development only).
use sagebrush_ap::lfun::{l_values, l_values_checked, Check};
use sagebrush_ball::{Ball, CBall};

fn anlist(a: [i64; 5], n: usize, bad: &[(usize, i64)]) -> Vec<i64> {
    let e = sagebrush_ap::EllipticCurve::new(a).unwrap();
    let mut an = vec![0i64; n + 1];
    an[1] = 1;
    for (p, v) in sagebrush_ap::aplist(&e, n as u64) {
        let p = p as usize;
        let (good, a_p) = match v { Some(x) => (true, x), None => (false, bad.iter().find(|b| b.0 == p).unwrap().1) };
        let (mut pk, mut prev, mut cur) = (p, 1i64, a_p);
        while pk <= n {
            an[pk] = cur;
            let next = if good { a_p * cur - p as i64 * prev } else { a_p * cur };
            prev = cur;
            cur = next;
            pk *= p;
        }
    }
    for k in 2..=n {
        let mut m = k;
        let mut p = 2;
        while p * p <= m && m % p != 0 { p += 1; }
        if p * p > m { continue; }
        let mut pk = 1;
        while m % p == 0 { m /= p; pk *= p; }
        if m > 1 { an[k] = an[pk] * an[m]; }
    }
    an
}

fn main() {
    let curves: [(&str, [i64; 5], u64, i64); 4] = [
        ("11a1", [0, -1, 1, -10, -20], 11, 1),
        ("37a1", [0, 0, 1, -1, 0], 37, -1),
        ("389a1", [0, 1, 1, -2, 0], 389, 1),
        ("5077a1", [0, 0, 1, -7, 6], 5077, -1),
    ];
    for (name, a, n, an_n) in curves {
        let an = anlist(a, 20000, &[(n as usize, an_n)]);
        for &(re, im, k, prec) in &[(1.0, 0.0, 0usize, 53u64), (1.0, 0.0, 3, 53), (1.0, 5.0, 0, 53), (1.0, 0.0, 0, 128)] {
            let s = CBall::new(Ball::from_f64_exact(re).unwrap(), Ball::from_f64_exact(im).unwrap());
            let t = std::time::Instant::now();
            let v = l_values(&an, n, None, &s, k, prec);
            let ms = t.elapsed().as_secs_f64() * 1e3;
            // checked again (the tables warm), then with the root number known
            // and the check skipped
            let t = std::time::Instant::now();
            let _ = l_values(&an, n, None, &s, k, prec);
            let ms_w = t.elapsed().as_secs_f64() * 1e3;
            let t = std::time::Instant::now();
            let u = l_values_checked(&an, n, Some(if an_n == 1 && n != 5077 && n != 37 { 1 } else { -1 }), &s, k, prec, Check::Skip);
            let ms2 = t.elapsed().as_secs_f64() * 1e3;
            match (v, u) {
                (Ok(v), Ok(_)) => println!("{:7} s={}+{}i k={} prec={}: {:7.1} ms checked cold, {:7.1} warm, {:7.1} unchecked  wp {}  L^(k) {}", name, re, im, k, prec, ms, ms_w, ms2, v.wp, v.derivs[k]),
                (v, u) => println!("{:7} s={}+{}i k={} prec={}: {:?} {:?}", name, re, im, k, prec, v.err(), u.err()),
            }
        }
    }
}
