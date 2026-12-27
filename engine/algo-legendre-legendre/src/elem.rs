// SPDX-License-Identifier: MIT OR Apache-2.0
//! atanh, sine and cosine to double-word accuracy. Own derivations (SPEC.md, Method, "Elementary functions").
use crate::dd::{two_product, two_sum, Dw};
use crate::ext::{pow2, Ext};
use crate::tables::{COS, HALF_PI, LN2, SIN};
use sagebrush_ball::Ball;
use sagebrush_bigint::{from_limbs, BigInt};

/// sum_{j < 23} t^(2j+1)/(2j+1), |t| <= 0.1716: the tail is below 2^-117 |t|.
fn atanh_series(t: Dw) -> Dw {
    let y = t.sqr();
    let mut s = Dw::ONE.div_f64(45.0);
    for j in (0..22).rev() {
        s = s.mul(y).add(Dw::ONE.div_f64((2 * j + 1) as f64));
    }
    s.mul(t)
}

/// ln h for h >= 1.2, h finite: h = m 2^e with 2^(-1/2) <= m <= 2^(1/2) (nearly), ln h = e ln 2 + 2 atanh((m-1)/(m+1)).
fn ln(h: Dw) -> Dw {
    let h = Ext::from_dw(h);
    let (mut m, mut e) = (h.m, h.e);
    if m.hi > core::f64::consts::SQRT_2 {
        m = m.mul_pow2(-1);
        e += 1;
    }
    let l = atanh_series(m.sub_f64(1.0).div(m.add_f64(1.0))).mul_pow2(1);
    LN2.mul_f64(e as f64).add(l)
}

/// atanh x for 2^-100 <= x < 1, and atanh(1/x) = arcoth x for 1 < x <= 2^100.
pub fn q0(x: f64) -> Dw {
    if x <= 0.17 {
        atanh_series(Dw::from_f64(x))
    } else if x >= 6.0 {
        atanh_series(Dw::ONE.div_f64(x))
    } else {
        let (a, b) = (Dw::from_sum(x, 1.0), Dw::from_sum(x, -1.0).abs());
        ln(a.div(b)).mul_pow2(-1)
    }
}

/// VecSum (Ogita, Rump, Oishi 2005, Algorithm 4.3): the same sum, the rounded sum in the last place.
fn vec_sum(p: &mut [f64]) {
    for i in 1..p.len() {
        let (x, y) = two_sum(p[i], p[i - 1]);
        p[i] = x;
        p[i - 1] = y;
    }
}

/// z = r + k pi/2 with |r| <= pi/4 (nearly): (r, k mod 4), for |z| < 2^25.
fn reduce(z: Dw) -> (Dw, u32) {
    let k = (z.hi * core::f64::consts::FRAC_2_PI + 0.5).floor();
    if k == 0.0 {
        return (z, 0);
    }
    let mut p = [0.0; 10];
    for (i, c) in HALF_PI.iter().enumerate() {
        let (h, l) = two_product(-k, *c);
        p[7 - 2 * i] = h;
        p[6 - 2 * i] = l;
    }
    p[8] = z.lo;
    p[9] = z.hi;
    for _ in 0..4 {
        vec_sum(&mut p);
    }
    let mut r = Dw::ZERO;
    for v in p {
        r = r.add_f64(v);
    }
    (r, (k as i64).rem_euclid(4) as u32)
}

/// floor(2^1534 pi), the lowest 64 bits first: pi/2 with an error below 2^-1535. A constant, not the ball crate's pi, which stays in
/// memory once computed: in the middle of a WebAssembly module's memory it leaves no room in one piece for the next call's arrays.
const PI_LIMBS: [u64; 24] = [
    0xe39e772c180e8603, 0x32905e462e36ce3b, 0xf1746c08ca18217c, 0x670c354e4abc9804,
    0x9ed529077096966d, 0x1c62f356208552bb, 0x83655d23dca3ad96, 0x69163fa8fd24cf5f,
    0x98da48361c55d39a, 0xc2007cb8a163bf05, 0x49286651ece45b3d, 0xae9f24117c4b1fe6,
    0xee386bfb5a899fa5, 0x0bff5cb6f406b7ed, 0xf44c42e9a637ed6b, 0xe485b576625e7ec6,
    0x4fe1356d6d51c245, 0x302b0a6df25f1437, 0xef9519b3cd3a431b, 0x514a08798e3404dd,
    0x020bbea63b139b22, 0x29024e088a67cc74, 0xc4c6628b80dc1cd1, 0xc90fdaa22168c234,
];
fn half_pi() -> Ball {
    Ball::from_int(&from_limbs(false, &PI_LIMBS)).mul_2exp(-1535)
}

/// The same for z = j x of any size, in ball arithmetic. None: not reached for finite x and |j| <= 2^24.
fn reduce_big(j: i64, x: f64) -> Option<(Dw, u32)> {
    // |z| < 2^1048; 1400 bits leave more than 300 behind the binary point
    const P: u64 = 1400;
    let z = Ball::from_f64_exact(x)?.mul_i64(j, P);
    let h = half_pi();
    let (k, _) = z.div(&h, P)?.to_fixed(0)?;
    let r = z.sub(&Ball::from_int(&k).mul(&h, P + 64), P);
    let hi = r.to_f64_approx();
    let lo = r.sub(&Ball::from_f64_exact(hi)?, P).to_f64_approx();
    let neg = k < BigInt::from(0);
    let a = if neg { -k } else { k };
    let q = a.bit(0) as u32 + 2 * a.bit(1) as u32;
    Some((Dw::from_sum(hi, lo), if neg { (4 - q) % 4 } else { q }))
}

/// Taylor's series on |r| <= pi/4 (a little more is harmless): (sin r, cos r).
fn kernel(r: Dw) -> (Dw, Dw) {
    let y = r.sqr();
    let horner = |c: &[Dw]| c.iter().rev().fold(Dw::ZERO, |s, a| s.mul(y).add(*a));
    let s = horner(&SIN).mul(y).mul(r).add(r);
    let c = horner(&COS).mul(y).add_f64(1.0);
    (s, c)
}

/// (sin(j x), cos(j x)) for the exact product j x, |j| <= 2^24; None if x isn't finite.
pub fn sin_cos(j: i64, x: f64) -> Option<(Ext, Ext)> {
    if !x.is_finite() {
        return None;
    }
    if x == 0.0 || j == 0 {
        return Some((Ext::ZERO, Ext::ONE));
    }
    let v = Ext::from_f64(x);
    let z = Ext::new(Dw::from_product(v.m.hi, j as f64), v.e);
    if z.e < -60 {
        return Some((z, Ext::ONE)); // relative errors z^2/6, z^2/2 < 2^-119
    }
    let (r, k) = if z.e < 25 { reduce(z.m.mul_pow2(z.e as i32)) } else { reduce_big(j, x)? };
    let (s, c) = kernel(r);
    let (s, c) = match k {
        0 => (s, c),
        1 => (c, s.neg()),
        2 => (s.neg(), c.neg()),
        _ => (c.neg(), s),
    };
    Some((Ext::from_dw(s), Ext::from_dw(c)))
}

/// 2^-100 and 2^100: where the recurrences change to their limits for small and large x.
pub fn small() -> f64 {
    pow2(-100)
}
pub fn large() -> f64 {
    pow2(100)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn the_constant_is_half_pi() {
        // 2^1540 (pi/2 - it), from the ball crate's pi: between 0 and 2^5
        let d = sagebrush_ball::pi(1700).mul_2exp(-1).sub(&half_pi(), 1700).mul_2exp(1540).to_f64_approx();
        assert!((0.0..32.0).contains(&d) && d != 0.0, "{d}");
    }
    #[test]
    fn largest_angles() {
        // mpmath with 2300 bits
        for (j, x, s, c) in [
            (999983, f64::MAX, -0.9677139433483006, 0.25205103421585484),
            (-1000000, 1.6e308, -0.9791624609504201, 0.20307849483762908),
            (1, f64::MAX, 0.004961954789184062, -0.9999876894265599),
        ] {
            let v = sin_cos(j, x).map(|(s, c)| (s.to_f64(), c.to_f64()));
            assert_eq!(v, Some((s, c)));
        }
    }
}
