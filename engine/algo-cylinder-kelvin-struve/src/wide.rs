//! The alternating series in ball arithmetic (`engine/ball`: rigorous rounding), for the few arguments where they lose too much for
//! pairs of doubles and the asymptotic expansions do not reach yet.
use crate::elem::D;
use sagebrush_ball::{Ball, Mag};

/// pi in units of 2^(-32 i), rounded down: 3 and 1728 bits (mpmath, as src/tables.rs)
#[rustfmt::skip]
const PI: [u32; 55] = [
    0x00000003, 0x243f6a88, 0x85a308d3, 0x13198a2e, 0x03707344, 0xa4093822, 0x299f31d0, 0x082efa98,
    0xec4e6c89, 0x452821e6, 0x38d01377, 0xbe5466cf, 0x34e90c6c, 0xc0ac29b7, 0xc97c50dd, 0x3f84d5b5,
    0xb5470917, 0x9216d5d9, 0x8979fb1b, 0xd1310ba6, 0x98dfb5ac, 0x2ffd72db, 0xd01adfb7, 0xb8e1afed,
    0x6a267e96, 0xba7c9045, 0xf12c7f99, 0x24a19947, 0xb3916cf7, 0x0801f2e2, 0x858efc16, 0x636920d8,
    0x71574e69, 0xa458fea3, 0xf4933d7e, 0x0d95748f, 0x728eb658, 0x718bcd58, 0x82154aee, 0x7b54a41d,
    0xc25a59b5, 0x9c30d539, 0x2af26013, 0xc5d1b023, 0x286085f0, 0xca417918, 0xb8db38ef, 0x8e79dcb0,
    0x603a180e, 0x6c9e0e8b, 0xb01e8a3e, 0xd71577c1, 0xbd314b27, 0x78af2fda, 0x55605c60,
];
/// pi to more than p bits, p <= 1536. (`engine/ball`'s own keeps what it computed on the heap, where it would divide the free memory that the
/// next call of the wasm module counts on.)
fn pi(p: u64) -> Ball {
    let last = (p as usize / 32 + 3).min(PI.len() - 1);
    let b = PI[..=last].iter().fold(Ball::zero(), |b, &w| b.mul_2exp(32).add(&Ball::from_i64(w as i64), 2048));
    let unit = -32 * last as i64;
    b.mul_2exp(unit).add_error(Mag::from_u128_up(1, unit))
}

/// The first double and the rest
fn pair(b: &Ball) -> Option<D> {
    let hi = b.to_f64_approx();
    let lo = b.sub(&Ball::from_f64_exact(hi)?, 256).to_f64_approx();
    Some(D::sum(hi, lo))
}
/// f(precision) at growing precisions, until the enclosure is good to 2^-70 relative (or, next to a zero, at 1536 bits as it is)
fn refine(f: impl Fn(u64) -> Option<Ball>) -> Option<D> {
    let mut p = 192;
    loop {
        let b = f(p)?;
        if b.is_nonzero() && b.rel_accuracy_bits() >= 70 || p >= 1536 {
            return pair(&b);
        }
        p *= 2;
    }
}
/// 1 + r_0 + r_0 r_1 + .., where `next(t, n, p)` is t r_n; `done(n)`: from here on |r_n| < 1/2
fn sum(p: u64, next: impl Fn(&Ball, i64, u64) -> Option<Ball>, done: impl Fn(i64) -> bool) -> Option<Ball> {
    let (mut s, mut t) = (Ball::one(), Ball::one());
    for n in 0..4000 {
        t = next(&t, n, p)?;
        s = s.add(&t, p);
        let m = t.upper_abs();
        if done(n) && m.le_pow2(-(p as i64)) {
            // (the rest is below the last term)
            return Some(s.add_error(m));
        }
    }
    None
}
/// sum_n (sign x^2/4)^n (3/2)_0 ../((3/2)_n (nu + 3/2)_n), nu + 3/2 not 0, -1, ..
pub fn struve_sum(nu: f64, x: f64, sign: f64) -> Option<D> {
    let q = Ball::from_f64_exact(x)?;
    let q = q.mul(&q, 256);
    let q = if sign < 0.0 { q.neg() } else { q };
    let two_nu = Ball::from_f64_exact(nu)?.mul_2exp(1);
    let early = crate::struve::stops_early(nu, x);
    refine(|p| {
        sum(
            p,
            |t, n, p| t.mul(&q, p).div_i64(2 * n + 3, p).div(&two_nu.add(&Ball::from_i64(2 * n + 3), p), p),
            |n| {
                let m = n as f64 + 2.5;
                (m > -nu || early) && 0.25 * x * x < 0.5 * (m * (m + nu)).abs()
            },
        )
    })
}
/// int_0^x H_0 = (x^2/pi) sum u_n, u_(n+1)/u_n = -x^2 (2n + 2)/((2n + 3)^2 (2n + 4))
pub fn int_h0(x: f64) -> Option<D> {
    let y = Ball::from_f64_exact(x)?;
    let q = y.mul(&y, 256);
    refine(|p| {
        let s = sum(p, |t, n, p| Some(t.mul(&q, p).mul_i64(-(n + 1), p).div_i64((2 * n + 3) * (2 * n + 3) * (n + 2), p)), |n| (2 * n + 5) as f64 > 1.5 * x)?;
        s.mul(&q, p).div(&pi(p), p)
    })
}
/// int_x^oo H_0(t)/t dt = pi/2 - (2x/pi) sum u_n, u_(n+1)/u_n = -x^2 (2n + 1)/(2n + 3)^3
pub fn int_h0_over_t(x: f64) -> Option<D> {
    let y = Ball::from_f64_exact(x)?;
    let q = y.mul(&y, 256);
    refine(|p| {
        let s = sum(p, |t, n, p| Some(t.mul(&q, p).mul_i64(-(2 * n + 1), p).div_i64((2 * n + 3).pow(3), p)), |n| (2 * n + 5) as f64 > 1.5 * x)?;
        let h = pi(p);
        Some(h.mul_2exp(-1).sub(&s.mul(&y, p).mul_2exp(1).div(&h, p)?, p))
    })
}

#[test]
fn pi_is_pi() {
    for p in [192, 384, 768, 1536] {
        let (a, b) = (pi(p), sagebrush_ball::pi(1700));
        // (within its own radius, and that is small enough)
        let off = a.sub(&b, 1700);
        assert!(off.contains_zero() && a.rel_accuracy_bits() >= p as i64 + 32, "{p}: {}", a.rel_accuracy_bits());
    }
}
