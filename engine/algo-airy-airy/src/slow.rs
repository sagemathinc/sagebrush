//! The same functions in ball arithmetic (`sagebrush-ball`) at any precision: SPEC.md, "Ball path".
use crate::db::{Cx, Db, C, S};
use crate::dd::Dw;
use crate::fast::{Four, Scale};
use num_traits::{Signed, ToPrimitive};
use sagebrush_ball::{pi, Ball, CBall, Mag};
use std::cell::{Cell, RefCell};

/// beyond e^(+-2^30) the exponent is held (`cexp`)
const HOLD: i64 = 30;
/// Largest target precision, and the most bits any step may use.
pub const MAX_PREC: u64 = 6000;
const MAX_WORK: u64 = 40000;

thread_local! {
    static STOP: Cell<Option<fn() -> bool>> = const { Cell::new(None) };
}
/// From now on the loops of the ball path on this thread also ask `stop` (None: nobody). Once it says true they give up, and the values
/// they were wanted for are `Uncertain`: a caller that sets it asks `stop` itself after each call and drops the result.
pub fn set_stop(stop: Option<fn() -> bool>) {
    STOP.with(|s| s.set(stop));
}
/// None: give up.
fn poll() -> Option<()> {
    sagebrush_interrupt::check();
    match STOP.with(Cell::get) {
        Some(stop) if stop() => None,
        _ => Some(()),
    }
}

fn one() -> Ball {
    Ball::one()
}
/// 2^k as a bound, from a real exponent rounded up
fn bound(log2: f64) -> Mag {
    if !log2.is_finite() {
        return Mag::INF;
    }
    Mag::pow2(log2.ceil().clamp(-1e15, 1e15) as i64)
}
/// an upper estimate of log2 of the size; None for 0
fn log2_up(b: &Ball) -> Option<f64> {
    let (m, e) = b.upper_abs().to_dyadic()?;
    if m.is_positive() { Some(m.to_f64()?.log2() + e as f64 + 1e-9) } else { None }
}

/// Gamma(1/3) = N^(1/3) e^(-N) sum_k N^k/((1/3)(4/3)...(1/3 + k)) + Gamma(1/3, N), where 0 < Gamma(1/3, N) < N^(-2/3) e^(-N)
/// (DLMF 8.7.1; the last because t^(-2/3) decreases).
pub fn gamma_third(p: u64) -> Option<Ball> {
    let wp = p + 40;
    let n = (wp as f64 * 0.6932).ceil() as i64 + 2;
    let mut t = Ball::from_i64(3);
    let mut s = t.clone();
    let mut k = 1i64;
    loop {
        if k % 64 == 0 {
            poll()?;
        }
        // the quotient of two terms: 3 N/(3k + 1)
        t = t.mul_i64(3 * n, wp).div_i64(3 * k + 1, wp);
        s = s.add(&t, wp);
        // from k > 2N on the terms fall by a half at least; the sum is above e^N/N or so
        if k > 2 * n && t.upper_abs().le_pow2(-20) {
            break;
        }
        k += 1;
        if k > 40 * n {
            return None;
        }
    }
    s = s.add_error(t.upper_abs());
    let third = Ball::from_i64(n).log(wp + 8)?.div_i64(3, wp + 8);
    let e = third.sub(&Ball::from_i64(n), wp + 8).exp(wp)?;
    Some(s.mul(&e, wp).add_error(e.upper_abs()).rounded(p))
}

thread_local! {
    static START: RefCell<Option<(u64, Ball, Ball)>> = const { RefCell::new(None) };
}
/// Ai(0) = 3^(-2/3)/Gamma(2/3) and -Ai'(0) = 3^(-1/3)/Gamma(1/3) (DLMF 9.2.3, 9.2.4), with Gamma(1/3) Gamma(2/3) = 2 pi/sqrt 3
pub fn start(p: u64) -> Option<(Ball, Ball)> {
    if let Some(v) = START.with(|s| s.borrow().as_ref().filter(|v| v.0 >= p).map(|v| (v.1.clone(), v.2.clone()))) {
        return Some(v);
    }
    let q = p + p / 4 + 16; // (a little more, so that growing precisions don't compute it each time)
    let g = gamma_third(q)?;
    let l = Ball::from_i64(3).log(q)?.div_i64(3, q);
    let c = l.neg().exp(q)?; // 3^(-1/3)
    let c2 = c.div(&g, q)?;
    // 3^(-2/3) Gamma(1/3) sqrt 3/(2 pi)
    let c1 = c.sqr(q).mul(&g, q).mul(&Ball::from_i64(3).sqrt(q)?, q).div(&pi(q), q)?.mul_2exp(-1);
    START.with(|s| *s.borrow_mut() = Some((p, c1.clone(), c2.clone())));
    Some((c1, c2))
}

/// The sums of c_k w^k, w = z^3, for f, g/z, f'/z^2, g', and int f/z, int g/z^2 (SPEC.md, "Maclaurin series").
fn sums(z: &CBall, wp: u64) -> Option<[CBall; 6]> {
    let w = z.sqr(wp).mul(z, wp);
    let one = CBall::real(one());
    let (mut a, mut b) = (one.clone(), one);
    let mut s: [CBall; 6] = std::array::from_fn(|_| CBall::zero());
    let size = log2_up(&w.re).into_iter().chain(log2_up(&w.im)).fold(f64::NEG_INFINITY, f64::max) + 0.5;
    let mut k = 0i64;
    loop {
        poll()?;
        let terms = [
            a.clone(),
            b.clone(),
            a.div_i64(3 * k + 2, wp),
            b.scale(&Ball::from_i64(3 * k + 1), wp),
            a.div_i64(3 * k + 1, wp),
            b.div_i64(3 * k + 2, wp),
        ];
        for (s, t) in s.iter_mut().zip(&terms) {
            *s = s.add(t, wp);
        }
        k += 1;
        a = a.mul(&w, wp).div_i64((3 * k - 1) * (3 * k), wp);
        b = b.mul(&w, wp).div_i64((3 * k) * (3 * k + 1), wp);
        // the quotient of terms is at most |w|/(3k (3k - 2)) for every one of the six
        if size + 1.0 < (3.0 * k as f64 * (3.0 * k as f64 - 2.0)).log2() {
            let t = a.upper_abs().add(b.upper_abs()).mul_u64(3 * k as u64 + 1);
            if t.le_pow2(-(wp as i64)) {
                let e = t.mul_2exp(1);
                return Some(s.map(|s| s.add_error(e)));
            }
        }
        if k > 200_000 {
            return None;
        }
    }
}

fn i_times(z: &CBall) -> CBall {
    CBall::new(z.im.neg(), z.re.clone())
}

/// e^z. `hold`: where |Re z| >= 2^30 the modulus is e^(+-2^30): the right signs, infinities and zeros in doubles.
fn cexp(z: &CBall, p: u64) -> Option<CBall> {
    let m = if z.re.upper_abs().le_pow2(HOLD) {
        z.re.exp(p)?
    } else {
        Ball::from_i64(if z.re.is_positive() { 1 << HOLD } else if z.re.is_negative() { -(1 << HOLD) } else { return None }).exp(p)?
    };
    Some(CBall::new(z.im.cos(p)?, z.im.sin(p)?).scale(&m, p))
}

/// cos(k pi/6) + i sin(k pi/6)
fn unit(k: i32, p: u64) -> Option<CBall> {
    let c = |k: i32| -> Option<Ball> {
        let v = match k.rem_euclid(12) {
            0 | 6 => one(),
            1 | 5 | 7 | 11 => Ball::from_i64(3).sqrt(p)?.mul_2exp(-1),
            2 | 4 | 8 | 10 => one().mul_2exp(-1),
            _ => return Some(Ball::zero()),
        };
        Some(if (4..=8).contains(&k.rem_euclid(12)) { v.neg() } else { v })
    };
    Some(CBall::new(c(k)?, c(k - 3)?))
}

/// sum of (-1)^k u_k r^k and of (-1)^k v_k r^k, k < n
fn series(r: &CBall, n: i64, p: u64) -> Option<[CBall; 2]> {
    let mut s = [CBall::real(one()), CBall::real(one())];
    for k in (1..n).rev() {
        poll()?;
        // u_k/u_(k-1) = (6k - 5)(6k - 1)/(72k), v_k/v_(k-1) = (6k + 1)(6k - 7)/(72k)
        for (s, c) in s.iter_mut().zip([(6 * k - 5) * (6 * k - 1), (6 * k + 1) * (6 * k - 7)]) {
            let t = s.mul(r, p).scale(&Ball::from_i64(-c), p).div_i64(72 * k, p);
            *s = CBall::new(t.re.add(&one(), p), t.im);
        }
    }
    Some(s)
}

/// The number of terms after which the expansion is good to 2^-p, and log2 of its error; `lz` <= log2 |zeta|.
fn count(lz: f64, p: u64) -> Option<(i64, f64)> {
    let (mut n, mut l) = (0i64, 0.0f64);
    while n < 40_000 {
        n += 1;
        let q = (((6 * n - 5) * (6 * n - 1)) as f64 / (72.0 * n as f64)).log2() - lz;
        if q > 0.0 {
            return None;
        }
        l += q;
        // the factor of DLMF 9.7.17 as in fast.rs, below 8 sqrt(n + 1)
        let e = l + 3.0 + 0.5 * ((n + 1) as f64).log2() + 1e-3;
        if e < -(p as f64) {
            return Some((n, e));
        }
    }
    None
}

fn sqrt_up(z: &CBall, p: u64) -> Option<CBall> {
    if z.im.is_exact() && z.im.upper_abs().is_zero() {
        return Some(if z.re.is_negative() { CBall::new(Ball::zero(), z.re.neg().sqrt(p)?) } else { CBall::real(z.re.sqrt(p)?) });
    }
    z.sqrt(p)
}

/// Ai, Ai', Bi, Bi' at an exact z in the closed upper half plane, with an error of about 2^-p of the modulus.
pub fn all(z: &CBall, p: u64, scale: Scale) -> Option<Four<CBall>> {
    let lz = log2_up(&z.re).into_iter().chain(log2_up(&z.im)).fold(f64::NEG_INFINITY, f64::max);
    if lz == f64::NEG_INFINITY {
        let (a, b) = start(p + 8)?;
        let r = Ball::from_i64(3).sqrt(p + 8)?;
        return Some([a.clone(), b.neg(), a.mul(&r, p + 8), b.mul(&r, p + 8)].map(CBall::real));
    }
    let big = (1.5 * lz + 1.0).max(0.0); // 2^big > |zeta|: |z| <= sqrt 2 max
    let wp = p + 40 + big as u64;
    let s = sqrt_up(z, wp)?;
    let zeta = z.mul(&s, wp).div_i64(3, wp).mul_2exp(1);
    // log2 |zeta| from below
    let low = 0.5 * log2_down(&zeta)?;
    let v = match if low > 3.0 { count(low, p + 6) } else { None } {
        Some((n, e)) => return outer(z, &s, &zeta, n, e, wp, scale),
        None => {
            let t = 2f64.powf(big);
            // the sums lose up to e^(2 |zeta|)
            let wq = p + 60 + (2.9 * t) as u64;
            if !(t < 1e5) || wq > MAX_WORK {
                return None;
            }
            maclaurin(z, wq)?
        }
    };
    if scale == Scale::None {
        return Some(v);
    }
    let a = cexp(&zeta, wp)?;
    let m = zeta.re.abs().neg().exp(wp)?;
    Some([v[0].mul(&a, wp), v[1].mul(&a, wp), v[2].scale(&m, wp), v[3].scale(&m, wp)])
}

/// log2 (|z|^2), rounded down
fn log2_down(z: &CBall) -> Option<f64> {
    let m = z.re.sqr(80).add(&z.im.sqr(80), 80).lower_abs();
    let (a, e) = m.to_dyadic()?;
    if a.is_positive() { Some(a.to_f64()?.log2() + e as f64 - 1e-6) } else { None }
}

fn maclaurin(z: &CBall, wp: u64) -> Option<Four<CBall>> {
    let s = sums(z, wp)?;
    let (c1, c2) = start(wp)?;
    let r3 = Ball::from_i64(3).sqrt(wp)?;
    let mix = |f: CBall, g: CBall| {
        let (a, b) = (f.scale(&c1, wp), g.scale(&c2, wp));
        (a.sub(&b, wp), a.add(&b, wp).scale(&r3, wp))
    };
    let (ai, bi) = mix(s[0].clone(), s[1].mul(z, wp));
    let (aip, bip) = mix(s[2].mul(&z.sqr(wp), wp), s[3].clone());
    Some([ai, aip, bi, bip])
}

/// The asymptotic expansions, n terms with an error of 2^e, and the connection formulas as in fast.rs.
fn outer(z: &CBall, s: &CBall, zeta: &CBall, n: i64, e: f64, wp: u64, scale: Scale) -> Option<Four<CBall>> {
    let q = sqrt_up(s, wp)?;
    let r = zeta.recip(wp)?;
    let k = pi(wp).sqrt(wp)?.recip(wp)?.mul_2exp(-1);
    let eps = bound(e);
    // e^zeta(w) Ai(w) and e^zeta(w) Ai'(w)
    let g = |q: &CBall, r: &CBall| -> Option<(CBall, CBall)> {
        let [u, v] = series(r, n, wp)?.map(|s| s.add_error(eps));
        Some((u.div(q, wp)?.scale(&k, wp), v.mul(q, wp).scale(&k, wp).neg()))
    };
    // |arg z| <= 2 pi/3 (3 x^2 <= y^2 or x >= 0), else beyond
    let first = !z.re.is_negative() || !z.im.sqr(u64::MAX).sub(&z.re.sqr(u64::MAX).mul_i64(3, u64::MAX), u64::MAX).is_negative();
    let u = |k: i32| unit(k, wp);
    let m = g(&q.mul(&u(-1)?, wp), &r.neg())?;
    let abs = zeta.re.abs();
    // e^(+-zeta) for Ai and Bi with their scale
    let factor = |plus: bool, ai: bool| -> Option<CBall> {
        let mut e = if plus { zeta.clone() } else { zeta.neg() };
        if scale == Scale::Exp {
            e = if ai { e.add(zeta, wp) } else { CBall::new(e.re.sub(&abs, wp), e.im) };
        }
        cexp(&e, wp)
    };
    let mul = |a: &CBall, b: &CBall| a.mul(b, wp);
    let (mb, two) = (factor(true, false)?, |c: CBall| c.mul_2exp(1));
    if first {
        let p = g(&q, &r)?;
        let (pa, pb) = (if scale == Scale::Exp { CBall::real(one()) } else { factor(false, true)? }, factor(false, false)?);
        return Some([
            mul(&p.0, &pa),
            mul(&p.1, &pa),
            i_times(&mul(&p.0, &pb)).add(&two(mul(&mul(&m.0, &u(-1)?), &mb)), wp),
            i_times(&mul(&p.1, &pb)).add(&two(mul(&mul(&m.1, &u(-5)?), &mb)), wp),
        ]);
    }
    let p = g(&q.mul(&u(-2)?, wp), &r)?;
    let (pa, ma, pb) = (factor(false, true)?, factor(true, true)?, factor(false, false)?);
    let sum = |a: (&CBall, i32, &CBall), b: (&CBall, i32, &CBall)| -> Option<CBall> {
        Some(mul(&mul(a.0, &u(a.1)?), a.2).add(&mul(&mul(b.0, &u(b.1)?), b.2), wp))
    };
    Some([
        sum((&p.0, -2, &pa), (&m.0, 2, &ma))?,
        sum((&p.1, 2, &pa), (&m.1, -2, &ma))?,
        sum((&p.0, 1, &pb), (&m.0, -1, &mb))?,
        sum((&p.1, 5, &pb), (&m.1, -5, &mb))?,
    ])
}

/// int_0^x Ai and int_0^x Bi for an exact real x, with an error of about 2^-p.
pub fn integrals(x: &Ball, p: u64) -> Option<[Ball; 2]> {
    let t = log2_up(x)?;
    let big = (1.5 * t - 0.5).max(0.0); // 2^big >= |zeta|
    if big > 5.6 {
        if let Some(v) = integrals_far(x, p) {
            return Some(v);
        }
    }
    let size = 2f64.powf(big);
    let wp = p + 40 + (1.45 * size) as u64;
    if !(size < 1e5) || wp > MAX_WORK {
        return None;
    }
    let s = sums(&CBall::real(x.clone()), wp)?;
    let (c1, c2) = start(wp)?;
    let a = s[4].re.mul(x, wp).mul(&c1, wp);
    let b = s[5].re.mul(&x.sqr(wp), wp).mul(&c2, wp);
    Some([a.sub(&b, wp), a.add(&b, wp).mul(&Ball::from_i64(3).sqrt(wp)?, wp)])
}

/// The same through DLMF 9.10.1-9.10.3 with the expansions of Hi(-x) and Gi(x) (SPEC.md, "Integrals").
fn integrals_far(x: &Ball, p: u64) -> Option<[Ball; 2]> {
    let neg = x.is_negative();
    let a = x.abs();
    let l = log2_up(&a)?;
    let wp = p + 40 + (l.max(0.0) * 2.0) as u64;
    let v = all(&CBall::real(x.clone()), wp, Scale::None)?;
    // terms (3k)!/(k! 3^k x^(3k)); from the k-th to the next: (3k + 1)(3k + 2)/x^3. h and its derivative -(3k + 1)(...)/x
    let c = a.sqr(wp).mul(&a, wp);
    let goal = -(p as i64) - 8;
    let mut t = one();
    let (mut h, mut d) = (Ball::zero(), Ball::zero());
    let mut k = 0i64;
    loop {
        poll()?;
        h = h.add(&t, wp);
        d = d.add(&t.mul_i64(3 * k + 1, wp), wp);
        t = t.mul_i64((3 * k + 1) * (3 * k + 2), wp).div(&c, wp)?;
        if neg {
            t = t.neg();
        }
        k += 1;
        // the error: the first term left out times (2/sqrt 3)^(3k + 1) for Gi and 1 for Hi, and (2/sqrt 3)^(3k + 2) (3k + 1) for the derivative
        let grow = if neg { 0.0 } else { 0.20752 * (3 * k + 2) as f64 };
        let e = t.upper_abs().mul_u64(3 * k as u64 + 1).mul(bound(grow));
        if e.le_pow2(goal) {
            h = h.add_error(e);
            d = d.add_error(e);
            break;
        }
        if ((3 * k + 1) * (3 * k + 2)) as f64 > 2f64.powf(3.0 * l) || k > 20_000 {
            return None;
        }
    }
    let px = a.recip(wp)?; // pi Hi(-a) or pi Gi(a) = h/a; the derivative with respect to a is -d/a^2
    let h = h.mul(&px, wp);
    let d = d.mul(&px.sqr(wp), wp);
    let [ai, aip, bi, bip] = v.map(|c| c.re);
    Some(if neg {
        // int_-inf^x Ai = pi (Ai Hi' - Ai' Hi), pi Hi'(x) = d; int_-inf^0 Ai = 2/3; the same with Bi, int_-inf^0 Bi = 0
        let q = |f: &Ball, fp: &Ball| f.mul(&d, wp).sub(&fp.mul(&h, wp), wp);
        [q(&ai, &aip).sub(&Ball::from_i64(2).div_i64(3, wp), wp), q(&bi, &bip)]
    } else {
        // int_x^inf Ai = pi (Ai Gi' - Ai' Gi), pi Gi'(x) = -d; int_0^x Bi = pi (Bi' Gi - Bi Gi')
        let q = |f: &Ball, fp: &Ball| f.mul(&d, wp).add(&fp.mul(&h, wp), wp);
        [one().div_i64(3, wp).add(&q(&ai, &aip), wp), q(&bi, &bip)]
    })
}
/// A ball as `S`.
pub fn to_s(b: &Ball) -> S {
    if !b.is_finite() {
        return S::NOTHING;
    }
    let (m, e) = b.mid();
    let n = m.bits() as i64;
    let s = (n - 110).max(0);
    let a = (m.abs() >> s as u64).to_u128().unwrap_or(0);
    // a = high 53 bits and the rest, both exact doubles but for the last bits of the rest
    let k = (n - s - 53).max(0);
    let (hi, lo) = ((a >> k) as f64 * 2f64.powi(k as i32), (a & ((1u128 << k) - 1)) as f64);
    let mut d = Dw::from_sum(hi, lo);
    if m.is_negative() {
        d = d.neg();
    }
    let v = S::d(Db { m: d, r: if k > 53 { a as f64 * 1.5e-32 } else { 0.0 } }).shl(e + s);
    match b.rad().to_dyadic() {
        Some((m, e)) if m.is_positive() => v.widen(S::f(m.to_f64().unwrap_or(f64::INFINITY)).shl(e)),
        Some(_) => v,
        None => S::NOTHING,
    }
}
pub fn to_c(z: &CBall) -> C {
    Cx::new(to_s(&z.re), to_s(&z.im))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// What the sums leave out is in their radii: with w = 2^-90 at 88 bits the first term is all of f, exactly 1, and the rest is w/6.
    #[test]
    fn rest_is_counted() {
        let z = CBall::real(one().mul_2exp(-30));
        let (a, b) = (sums(&z, 88).unwrap(), sums(&z, 400).unwrap());
        assert!(a.iter().zip(&b).all(|(a, b)| a.overlaps(b)));
        let gap = b[0].re.sub(&one(), 400).to_f64_approx();
        assert!((gap * 2f64.powi(90) * 6.0 - 1.0).abs() < 1e-9 && a[0].re.rad() >= Mag::pow2(-93));
    }
}
