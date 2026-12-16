//! High-precision pi, exp and cos/sin as balls by binary splitting (the
//! textbook method: Brent; the bit-burst splitting of the argument), with
//! every truncation bounded and added to the radius.

use num_traits::{One, Signed, ToPrimitive, Zero};
use sagebrush_ball::{Ball, Mag};
use sagebrush_bigint::BigInt;

/// P, Q, T of a hypergeometric series over terms [l, r):
/// sum_{j=l}^{r-1} a(j) prod_{i=l}^{j} p(i)/q(i) = T/Q,
/// computing P only when `need_p` (T = T1 Q2 + P1 T2 needs the left
/// half's P always and the right half's only for its parent's P; the root's
/// P is never used, so the right spine's products are skipped).
fn split_p(l: u64, r: u64, f: &dyn Fn(u64) -> (BigInt, BigInt, BigInt), need_p: bool) -> (Option<BigInt>, BigInt, BigInt) {
    if r - l == 1 {
        let (p, q, a) = f(l);
        let t = &a * &p;
        return (Some(p), q, t);
    }
    if r - l > 64 {
        sagebrush_interrupt::check_coarse();
    }
    let m = l + (r - l) / 2;
    let (p1, q1, t1) = split_p(l, m, f, true);
    let (p2, q2, t2) = split_p(m, r, f, need_p);
    let p1 = p1.expect("asked for");
    let t = &t1 * &q2 + &p1 * &t2;
    let p = if need_p { Some(&p1 * &p2.expect("asked for")) } else { None };
    (p, &q1 * &q2, t)
}

/// The same for terms p(i) / (q(i) 2^sh) with the powers of two kept as a
/// shift (they are most of the size of q when the argument has many bits):
/// sum_{j=l}^{r-1} prod_{i=l}^{j} p(i) / (q(i) 2^sh) = T / (Q 2^S), S = sh (r - l).
fn split2(l: u64, r: u64, sh: u64, f: &dyn Fn(u64) -> (BigInt, BigInt)) -> (BigInt, BigInt, BigInt) {
    let (_, q, t) = split2_p(l, r, sh, f, false);
    (BigInt::zero(), q, t)
}

/// split2, computing P only when `need_p` (as split_p; the callers use only Q and T).
fn split2_p(l: u64, r: u64, sh: u64, f: &dyn Fn(u64) -> (BigInt, BigInt), need_p: bool) -> (Option<BigInt>, BigInt, BigInt) {
    if r - l == 1 {
        let (p, q) = f(l);
        return (Some(p.clone()), q, p);
    }
    if r - l > 64 {
        sagebrush_interrupt::check_coarse();
    }
    let m = l + (r - l) / 2;
    let (p1, q1, t1) = split2_p(l, m, sh, f, true);
    let (p2, q2, t2) = split2_p(m, r, sh, f, need_p);
    let p1 = p1.expect("asked for");
    // T = T1 Q2 2^(sh (r - m)) + P1 T2
    let t = ((&t1 * &q2) << (sh * (r - m))) + &p1 * &t2;
    let p = if need_p { Some(&p1 * &p2.expect("asked for")) } else { None };
    (p, &q1 * &q2, t)
}

/// T / Q as a ball at wp bits (the division's rounding in the radius).
fn quotient(t: &BigInt, q: &BigInt, wp: u64) -> Ball {
    Ball::from_int(t).div(&Ball::from_int(q), wp).expect("Q != 0")
}

/// pi by the Chudnovsky series: 1/pi = 12 sum_j (-1)^j (6j)! (13591409 +
/// 545140134 j) / ((3j)! (j!)^3 640320^(3j + 3/2)).
///
/// Tail: for j >= 1 the ratio of consecutive terms is at most
/// (6j+6)^6 / ((3j+1)^3 (j+1)^3 640320^3) * a(j+1)/a(j) <= 5832 * 2 /
/// 640320^3 = 11664 / 2.6254e17 = 4.4428e-14 < 2^-44 = 5.68e-14 (for j >= 1, (j+1)/(3j+1) <= 1/2 and
/// a(j+1)/a(j) = 1 + 545140134/a(j) < 2), and |t_1| < |t_0|, so after N >= 1 terms the rest
/// is below 2 |t_0| 2^(-44 (N - 1)) <= 4 S 2^(-44 (N-1)).
pub fn pi(prec: u64) -> Ball {
    // 44 bits a term: the ratio bound above, 4.4428e-14, is below 2^-44 = 5.68e-14 for j >= 1
    pi_terms(prec, (prec + 32 + 8) / 44 + 2)
}

/// pi from the series' first nterms >= 2 terms (j < nterms), its tail
/// bounded for that count, whatever prec asks: too few terms give a wide
/// ball, never a wrong one (the tests force that).
fn pi_terms(prec: u64, nterms: u64) -> Ball {
    assert!(nterms >= 2);
    let wp = prec + 32;
    let c3_24 = BigInt::from(10_939_058_860_032_000u64); // 640320^3 / 24
    let (_, q, t) = super::timed("pi split", || {
        split_p(1, nterms, &|j| {
            let jb = BigInt::from(j);
            let p = -(BigInt::from(6 * j - 5) * BigInt::from(2 * j - 1) * BigInt::from(6 * j - 1));
            let q = &jb * &jb * &jb * &c3_24;
            let a = BigInt::from(13_591_409u64) + BigInt::from(545_140_134u64) * &jb;
            (p, q, a)
        }, false)
    });
    super::timed("pi finish", || {
        // S Q = 13591409 Q + T (the series' sum times Q), within its tail;
        // pi = 426880 sqrt(10005) Q / (S Q): one division
        let w2 = wp + 64;
        let sq = Ball::from_int(&(BigInt::from(13_591_409u64) * &q + &t)).rounded(w2);
        let sq = sq.add_error(sq.upper_abs().mul_2exp(2 - 44 * (nterms as i64 - 1)));
        let num = Ball::from_i64(10005).sqrt(w2).expect("positive").mul_i64(426_880, w2).mul(&Ball::from_int(&q).rounded(w2), w2);
        num.div(&sq, prec).expect("S > 0")
    })
}

/// log 2 = 2 atanh(1/3) = (2/3) sum_j 1/((2j+1) 9^j); the rest after J
/// terms is below (9/8) / ((2J+1) 9^J) < 2^(-3.17 J).
pub fn ln2(prec: u64) -> Ball {
    let wp = prec + 32;
    let nterms = wp * 100 / 317 + 4;
    // (the root's P is not needed: no root product computed)
    let (_, q, t) = split_p(1, nterms, &|j| (BigInt::from(2 * j - 1), BigInt::from(9 * (2 * j + 1)), BigInt::one()), false);
    let s = quotient(&(&q + &t), &q, wp).add_error(Mag::pow2(-(wp as i64)));
    s.mul_2exp(1).div_i64(3, prec)
}

/// e^x of a chunk as a fraction (numerator, denominator), each rounded to
/// wp bits: (Q + T +- tail Q) / Q.
fn exp_chunk_frac(u: &BigInt, v: u64, s: u64, wp: u64) -> (Ball, Ball) {
    if u.is_zero() {
        return (Ball::one(), Ball::one());
    }
    let s = s.max(v.saturating_sub(u.bits()));
    let xmax = Mag::pow2(-(s as i64));
    let goal = Mag::pow2(-(wp as i64) - 2);
    let mut tb = Mag::from_u64(1);
    let mut j = 0u64;
    let tail = loop {
        j += 1;
        tb = tb.mul(xmax).div_u64(j);
        let rest = tb.mul_2exp(1);
        if j >= 2 && rest <= goal {
            break rest;
        }
    };
    let (_, q, t) = super::timed("exp split", || split2(1, j, v, &|i| (u.clone(), BigInt::from(i))));
    let q = q << (v * (j - 1));
    // the value is (Q + T)/Q within tail: the numerator within tail Q
    let num = Ball::from_int(&(&q + &t)).add_error(tail.mul(Mag::from_bigint_up(&q, 0))).rounded(wp);
    (num, Ball::from_int(&q).rounded(wp))
}

/// The bit-burst chunks of an exact 0 <= f < 1 given as F / 2^w: the
/// integers u_i with f = sum u_i 2^-L_i, L_i = 16 2^i (last one w), and the
/// lower bound s_i on -log2 of each chunk.
fn chunks(f: &BigInt, w: u64) -> Vec<(BigInt, u64, u64)> {
    let mut out = Vec::new();
    let (mut lo, mut hi) = (0u64, 16u64.min(w));
    loop {
        // bits lo..hi of the fraction: floor(f 2^hi / 2^w) mod 2^(hi - lo)
        let top = f >> (w - hi);
        let mask = (BigInt::one() << (hi - lo)) - BigInt::one();
        let u = top & mask;
        out.push((u, hi, lo));
        if hi == w {
            return out;
        }
        lo = hi;
        hi = (hi * 2).min(w);
    }
}

/// e^x for a ball 0 <= x < 2^40 at prec bits: e^(x / 2^s) by bit-burst
/// binary splitting on the fraction (x / 2^s < 2^-8), then s squarings (the
/// balls carry their doubling relative error), plus the radius term.
pub fn exp(x: &Ball, prec: u64) -> Ball {
    let (m, e) = x.mid();
    let rad = x.rad();
    assert!(!m.is_negative(), "exp: x >= 0");
    if m.is_zero() {
        return Ball::one().add_error(rad.mul_2exp(1)).rounded(prec);
    }
    // x < 2^top; reduce to below 2^-8
    let top = e + m.bits() as i64;
    let s = (top + 8).max(0) as u64;
    let wp = prec + 48 + s;
    let w = wp + 8;
    // x / 2^s as a fixed-point fraction with w bits: m 2^(e - s) 2^w
    let sh = e - s as i64 + w as i64;
    let fx = if sh >= 0 { &m << sh as u64 } else { &m >> (-sh) as u64 };
    let exact_cut = sh >= 0 || m.trailing_zeros().unwrap_or(0) >= (-sh) as u64;
    // the chunks' numerators and denominators multiplied apart, one division
    let (mut num, mut den) = (Ball::one(), Ball::one());
    for (u, l, lo) in chunks(&fx, w) {
        let (a, b) = super::timed(if l <= 64 { "exp chunk <=64" } else if l <= 4096 { "exp chunk <=4096" } else { "exp chunk big" }, || exp_chunk_frac(&u, l, lo, wp));
        super::timed("exp chunk mul", || {
            num = num.mul(&a, wp);
            den = den.mul(&b, wp);
        });
    }
    let mut r = super::timed("exp quotient", || num.div(&den, wp).expect("denominators > 0"));
    if !exact_cut {
        // the dropped bits below 2^-w: e^(y + d) within e^y 2^(1-w) of e^y
        r = r.add_error(r.upper_abs().mul_2exp(1 - w as i64));
    }
    super::timed("exp squarings", || {
        for _ in 0..s {
            r = r.sqr(wp);
        }
    });
    if !rad.is_zero() {
        // |e^x - e^mid| <= rad e^(mid + rad) <= 2 rad e^mid (rad <= log 2)
        r = r.add_error(rad.mul(r.upper_abs()).mul_2exp(1));
    }
    r.rounded(prec)
}

/// a^(1/k) for a ball a > 0 and k >= 2 at prec bits, from y0 (a few dozen
/// correct bits): Newton on midpoints (y <- y + y (a y^-k - 1) / k, the
/// precision doubling), then a certificate: with D >= |a - y^k| and
/// m <= (y (1 - eps))^(k-1), the root is within D / (k m) of y whenever
/// that is at most eps y (y^k is increasing: a root farther than eps y would
/// put |a - y^k| above k m eps y >= D).
pub fn root(a: &Ball, k: u64, y0: &Ball, prec: u64) -> Option<Ball> {
    let wp = prec + 32;
    let mut precs = vec![wp];
    while *precs.last().unwrap() > 96 {
        let p = precs.last().unwrap() / 2 + 16;
        precs.push(p);
    }
    let (m0, e0) = y0.mid();
    let mut y = Ball::exact(m0, e0);
    for &p in precs.iter().rev() {
        let yk = y.pow_i64(k as i64, p)?;
        let t = a.rounded(p).div(&yk, p)?.sub(&Ball::one(), p);
        let ny = y.add(&y.mul(&t, p).div_i64(k as i64, p), p);
        let (m, e) = ny.mid();
        y = Ball::exact(m, e).rounded(p);
    }
    // the certificate
    let yk = y.pow_i64(k as i64, wp + 64)?;
    let d = a.sub(&yk, wp + 64).upper_abs();
    let eps = 20i64;
    let lo = y.mul(&Ball::one().sub(&Ball::exact(BigInt::one(), -eps), 64), 64);
    let m = lo.pow_i64(k as i64 - 1, 64)?.lower_abs();
    // (k m rounded down: a lower bound of the derivative k y^(k-1) on the
    // interval, so that r = d / (k m) rounds up)
    let r = d.div(m.mul_down(Mag::from_u64(k)));
    if !(r <= y.lower_abs().mul_2exp(-eps)) {
        return None;
    }
    Some(y.add_error(r).rounded(prec))
}

/// (cos x, sin x) of an exact dyadic 0 <= x = u / 2^v < 2^-s, s >= 0.
fn sincos_chunk(u: &BigInt, v: u64, s: u64, wp: u64) -> (Ball, Ball) {
    if u.is_zero() {
        return (Ball::one(), Ball::zero());
    }
    let s = s.max(v.saturating_sub(u.bits()));
    let xmax = Mag::pow2(-(s as i64));
    let goal = Mag::pow2(-(wp as i64) - 2);
    // alternating series with decreasing terms (x <= 1): the rest is below
    // the first omitted term, x^(2J)/(2J)! for cos, x^(2J+1)/(2J+1)! for sin
    let mut tb = Mag::from_u64(1);
    let mut j = 0u64;
    let jn = loop {
        j += 1;
        tb = tb.mul(xmax).div_u64(j);
        if j >= 4 && tb <= goal {
            break j;
        }
    };
    let jc = jn / 2 + 1; // cos terms 0..jc-1 cover powers < 2 jc >= jn
    let u2 = u * u;
    let (_, qc, tc) = split2(1, jc, 2 * v, &|i| (-u2.clone(), BigInt::from((2 * i - 1) * (2 * i))));
    let qc = qc << (2 * v * (jc - 1));
    let cosb = quotient(&(&qc + &tc), &qc, wp).add_error(goal);
    let (_, qs, ts) = split2(1, jc, 2 * v, &|i| (-u2.clone(), BigInt::from((2 * i) * (2 * i + 1))));
    let qs = qs << (2 * v * (jc - 1));
    let xs = Ball::exact(u.clone(), -(v as i64));
    let sinb = quotient(&(&qs + &ts), &qs, wp).mul(&xs, wp).add_error(goal);
    (cosb, sinb)
}

/// cos x for a ball 0 <= x < 2 at prec bits (bit-burst with the addition
/// formulas), plus the radius (|cos'| <= 1).
pub fn cos(x: &Ball, prec: u64) -> Ball {
    let wp = prec + 48;
    let (m, e) = x.mid();
    let rad = x.rad();
    assert!(!m.is_negative(), "cos: x >= 0");
    let w = wp + 8;
    let fx = if e >= 0 { &m << (e as u64 + w) } else { let s = (-e) as u64; if s <= w { &m << (w - s) } else { &m >> (s - w) } };
    let exact_cut = e >= 0 || (-e) as u64 <= w;
    let ip = (&fx >> w).to_u64().expect("x < 2");
    let frac = &fx - (BigInt::from(ip) << w);
    // the integer part (0 or 1) as one more chunk
    let mut parts = vec![(BigInt::from(ip), 0u64, 0u64)];
    parts.extend(chunks(&frac, w));
    let (mut c, mut s) = (Ball::one(), Ball::zero());
    for (u, l, sb) in parts {
        let (c2, s2) = sincos_chunk(&u, l, sb, wp);
        let nc = c.mul(&c2, wp).sub(&s.mul(&s2, wp), wp);
        let ns = s.mul(&c2, wp).add(&c.mul(&s2, wp), wp);
        c = nc;
        s = ns;
    }
    let mut err = rad;
    if !exact_cut {
        err = err.add(Mag::pow2(-(w as i64)));
    }
    c.add_error(err).rounded(prec)
}

/// (T_q(x), U_(q-1)(x)) at wp bits, by the doubling formulas
/// T_2m = 2 T_m^2 - 1, U_(2m-1) = 2 T_m U_(m-1) and the steps
/// T_(m+1) = x T_m - (1 - x^2) U_(m-1), U_m = x U_(m-1) + T_m.
fn cheb(x: &Ball, q: u64, wp: u64) -> (Ball, Ball) {
    let omx2 = Ball::one().sub(&x.sqr(wp), wp);
    let (mut t, mut v) = (x.clone(), Ball::one());
    for i in (0..63 - q.leading_zeros()).rev() {
        let t2 = t.sqr(wp).mul_2exp(1).sub(&Ball::one(), wp);
        v = t.mul(&v, wp).mul_2exp(1);
        t = t2;
        if (q >> i) & 1 == 1 {
            let nt = x.mul(&t, wp).sub(&omx2.mul(&v, wp), wp);
            v = x.mul(&v, wp).add(&t, wp);
            t = nt;
        }
    }
    (t, v)
}

/// cos(pi p / q) for 0 < p/q < 1/2 at prec bits: a simple root of
/// U_(q-1) (sin(q theta) = 0, sin theta != 0), by Newton from a 64-bit
/// enclosure, certified by a sign change of U_(q-1) across [x - r, x + r]
/// inside that enclosure (whose width is far below the roots' spacing, so
/// the root found is this one).  None if the certificate fails.
pub fn cos_pi(p: u64, q: u64, pi: &Ball, prec: u64) -> Option<Ball> {
    let lb = cos(&pi.rounded(128).mul_i64(p as i64, 128).div_i64(q as i64, 128), 64);
    let guard = 2 * (64 - q.leading_zeros() as u64) + 32;
    let wp = prec + guard;
    let mut precs = vec![wp];
    while *precs.last().unwrap() > 120 {
        let p2 = precs.last().unwrap() / 2 + 16;
        precs.push(p2);
    }
    let (m0, e0) = lb.mid();
    let mut x = Ball::exact(m0, e0);
    for &w in precs.iter().rev() {
        let (t, v) = cheb(&x, q, w);
        // f = U_(q-1)(x), f' = (q T_q - x U_(q-1)) / (x^2 - 1)
        let fp = t.mul_i64(q as i64, w).sub(&x.mul(&v, w), w).div(&x.sqr(w).sub(&Ball::one(), w), w)?;
        let nx = x.sub(&v.div(&fp, w)?, w);
        let (m, e) = nx.mid();
        x = Ball::exact(m, e).rounded(w);
    }
    // the certificate, from one evaluation at the full precision: with
    // F >= |f(x)| and D <= |f'(x)|, rho = 2F/D; if rho M2 <= D/2, where
    // M2 >= max |f''| on [-1, 1] (U_n''(1) = (n-1)n(n+1)(n+2)(n+3)/15 <=
    // (q+2)^5/15, n = q - 1, the maximum at the ends), then |f'| >= D/2 on
    // [x - rho, x + rho], so f changes sign there: a root, and the one inside
    // the 64-bit enclosure
    let (m, e) = x.mid();
    let xb = Ball::exact(m, e);
    let (_, f) = cheb(&xb, q, wp + 64);
    let fu = f.upper_abs();
    let (t1, v1) = cheb(&xb, q, 160);
    let fp = t1.mul_i64(q as i64, 160).sub(&xb.mul(&v1, 160), 160).div(&xb.sqr(160).sub(&Ball::one(), 160), 160)?;
    let d = fp.lower_abs();
    let q2 = Mag::from_u64(q + 2);
    let m2 = q2.mul(q2).mul(q2).mul(q2).mul(q2).div_u64(15).mul_2exp(1);
    let rho = fu.mul_2exp(1).div(d);
    if !(rho.mul(m2) <= d.mul_down(Mag::pow2(-1))) {
        return None;
    }
    let out = xb.add_error(rho);
    if !lb.contains(&out) {
        return None;
    }
    Some(out.rounded(prec))
}

/// cos(pi p / q) for any 0 <= p/q <= 1 (any p, q >= 1) at prec bits by the
/// multiple-angle chain, or None when q has a prime factor other than 2 and
/// 3 (beyond a closing 5): cos(pi - x) = -cos x folds p/q into [0, 1/2].
fn cos_chain_any(p: u64, q: u64, pi: &Ball, prec: u64) -> Option<Ball> {
    let p = p % (2 * q);
    let p = if p > q { 2 * q - p } else { p }; // cos is even and 2pi-periodic
    let g = gcd_u64(p, q);
    let (p, q) = (p / g, q / g);
    if p == 0 {
        return Some(Ball::one());
    }
    if 2 * p > q {
        return Some(cos_chain_any(q - p, q, pi, prec)?.neg());
    }
    if 2 * p == q {
        return Some(Ball::zero());
    }
    cos_chain(p, q, pi, prec)
}

fn gcd_u64(mut a: u64, mut b: u64) -> u64 {
    while b != 0 {
        (a, b) = (b, a % b);
    }
    a
}

/// cos(pi p / q), 0 < p/q < 1/2 in lowest terms (see cos_chain_any):
/// - q = 3, 4, 6, 5: 1/2, sqrt(2)/2, sqrt(3)/2, (1 + sqrt 5)/4 or (sqrt 5 - 1)/4;
/// - q even: theta = pi p/q is in (0, pi/2), so cos theta = sqrt((1 + cos 2theta)/2)
///   exactly (the positive root);
/// - 3 | q: x = cos theta is a root of f(x) = 4x^3 - 3x - cos 3theta.  Newton
///   from a 64-bit enclosure lb of cos theta, then two checks: (1) f' = 12x^2 - 3
///   evaluated on all of lb excludes 0, so f has at most one root in lb, and
///   cos theta (in lb) is it; (2) with F >= |f(x)|, D <= |f'(x)|, rho = 2F/D,
///   rho <= 1/4 and rho * 32 <= D/2 (|f''| = 24|x| <= 24 (1 + rho) <= 32 on the
///   interval, x in [0, 1]), |f'| >= D/2 on
///   [x - rho, x + rho], so f changes sign there: a root in that interval, inside
///   lb, so the one root, cos theta (cubic_root).
/// A result is returned only with more than prec bits of relative accuracy
/// (None otherwise, and the caller takes the general path).
fn cos_chain(p: u64, q: u64, pi: &Ball, prec: u64) -> Option<Ball> {
    let wp = prec + 2 * (64 - q.leading_zeros() as u64) + 24;
    match (p, q) {
        (1, 3) => return Some(Ball::exact(BigInt::one(), -1)),
        (1, 4) => return Some(Ball::from_i64(2).sqrt(wp)?.mul_2exp(-1).rounded(prec)),
        (1, 6) => return Some(Ball::from_i64(3).sqrt(wp)?.mul_2exp(-1).rounded(prec)),
        (1, 5) => return Some(Ball::from_i64(5).sqrt(wp)?.add(&Ball::one(), wp).mul_2exp(-2).rounded(prec)),
        (2, 5) => return Some(Ball::from_i64(5).sqrt(wp)?.sub(&Ball::one(), wp).mul_2exp(-2).rounded(prec)),
        _ => {}
    }
    if q % 2 == 0 {
        let c2 = cos_chain_any(2 * p, q, pi, wp)?;
        let out = Ball::one().add(&c2, wp).mul_2exp(-1).sqrt(wp)?;
        // (1 + cos 2theta) loses bits when theta is near pi/2: the guard is
        // 2 log2 q, enough for every q; a shortfall is refused, never returned)
        return (out.rel_accuracy_bits() > prec as i64).then(|| out.rounded(prec));
    }
    if q % 3 == 0 {
        let lb = cos(&pi.rounded(128).mul_i64(p as i64, 128).div_i64(q as i64, 128), 64);
        // (1) f' excludes 0 on lb
        let fp_lb = lb.sqr(128).mul_i64(12, 128).sub(&Ball::from_i64(3), 128);
        if fp_lb.contains_zero() {
            return None;
        }
        // the root's radius is about 2 |c3's radius| / |f'|: |f'| small (theta
        // near pi/3 or 2pi/3: cos theta near 1/2) costs log2(2/|f'|) bits, so
        // c3 and the Newton steps carry them too (from lb: fixed by p and q)
        let lost = match fp_lb.lower_abs().to_dyadic() {
            Some((m, e)) => (1 - (m.bits() as i64 + e)).max(0) as u64 + 2,
            None => return None,
        };
        let wp = wp + lost;
        let c3 = cos_chain_any(3 * p, q, pi, wp)?;
        // each Newton step also loses those bits: it starts from lost more
        // than half its precision, so that the doubling keeps up
        let mut precs = vec![wp];
        while *precs.last().unwrap() > 120 + 2 * lost {
            let p2 = precs.last().unwrap() / 2 + 16 + lost;
            precs.push(p2);
        }
        let (m0, e0) = lb.mid();
        let mut x = Ball::exact(m0, e0);
        for &w in precs.iter().rev() {
            let f = x.sqr(w).mul_i64(4, w).sub(&Ball::from_i64(3), w).mul(&x, w).sub(&c3.rounded(w), w);
            let fp = x.sqr(w).mul_i64(12, w).sub(&Ball::from_i64(3), w);
            let nx = x.sub(&f.div(&fp, w)?, w);
            let (m, e) = nx.mid();
            x = Ball::exact(m, e).rounded(w);
        }
        let out = cubic_root(&x, &c3, &lb, wp)?;
        return (out.rel_accuracy_bits() > prec as i64).then(|| out.rounded(prec));
    }
    None
}

/// (2) of cos_chain: the root of f(x) = 4x^3 - 3x - c3 near x (its midpoint),
/// from one evaluation: with F >= |f(x)| and D <= |f'(x)|, rho = 2F/D; when
/// rho <= 1/4 and 32 rho <= D/2 (|f''| = 24|x| <= 24 (1 + rho) <= 32 on
/// [x - rho, x + rho], |x| <= 1), |f'| >= D/2 there, so f changes sign: a root
/// in x +- rho, returned when that ball lies in lb (then it is lb's one root).
/// None when the checks fail.
fn cubic_root(x: &Ball, c3: &Ball, lb: &Ball, wp: u64) -> Option<Ball> {
    let (m, e) = x.mid();
    let xb = Ball::exact(m, e);
    let f = xb.sqr(wp + 64).mul_i64(4, wp + 64).sub(&Ball::from_i64(3), wp + 64).mul(&xb, wp + 64).sub(c3, wp + 64);
    let fu = f.upper_abs();
    let d = xb.sqr(160).mul_i64(12, 160).sub(&Ball::from_i64(3), 160).lower_abs();
    let rho = fu.mul_2exp(1).div(d);
    if !(rho <= Mag::pow2(-2) && rho.mul_u64(32) <= d.mul_down(Mag::pow2(-1))) {
        return None;
    }
    let out = xb.add_error(rho);
    lb.contains(&out).then_some(out)
}

/// cos(pi p / q), 0 < p/q < 1/2: the multiple-angle chain when q's prime
/// factors are 2 and 3 (and a closing 5), else Newton on U_(q-1).
pub fn cos_pi_fast(p: u64, q: u64, pi: &Ball, prec: u64) -> Option<Ball> {
    let mut r = q;
    while r % 2 == 0 {
        r /= 2;
    }
    while r % 3 == 0 {
        r /= 3;
    }
    if r == 1 || r == 5 {
        if let Some(c) = cos_chain(p, q, pi, prec) {
            return Some(c);
        }
    }
    cos_pi(p, q, pi, prec)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn agree(a: &Ball, b: &Ball, bits: i64) {
        // both enclose the same number: they overlap, and both are tight
        assert!(a.overlaps(b), "disjoint: {a:?} {b:?}");
        assert!(a.rel_accuracy_bits() >= bits, "loose: {}", a.rel_accuracy_bits());
    }

    #[test]
    fn pi_against_machin() {
        for p in [64u64, 200, 1000, 5000] {
            agree(&pi(p), &sagebrush_ball::pi(p), p as i64 - 8);
        }
    }

    /// Too few terms for the precision asked: the ball is wide (its tail
    /// bound), and still contains pi; enough terms, a tight one.
    #[test]
    fn pi_tail_bound_encloses() {
        let truth = sagebrush_ball::pi(3000);
        for prec in [200u64, 1000, 2000] {
            let enough = (prec + 32 + 8) / 44 + 2;
            for nterms in (2..=6).chain([enough - 1, enough]) {
                let b = pi_terms(prec, nterms);
                assert!(b.contains(&truth), "prec={prec} nterms={nterms}: pi is outside {b:?}");
            }
            assert!(pi_terms(prec, enough).rel_accuracy_bits() >= prec as i64 - 2, "prec={prec}");
        }
    }

    #[test]
    fn ln2_against_atanh() {
        for p in [64u64, 300, 3000] {
            agree(&ln2(p), &sagebrush_ball::ln2(p), p as i64 - 8);
        }
    }

    #[test]
    fn exp_against_taylor() {
        for p in [64u64, 300, 2000] {
            for (a, b) in [(1i64, 3i64), (25, 7), (256_000, 3), (1, 1), (0, 1), (100_003, 1000)] {
                let x = Ball::from_rational(&BigInt::from(a), &BigInt::from(b), p + 64);
                agree(&exp(&x, p), &x.exp(p).unwrap(), p as i64 - 8);
            }
        }
    }

    #[test]
    fn roots_enclose() {
        for p in [100u64, 1000, 5000] {
            let x = Ball::from_rational(&BigInt::from(2_563_217i64), &BigInt::from(10i64), p + 64);
            let a = exp(&x, p + 64);
            for k in [2u64, 3, 7, 30] {
                let want = exp(&x.div_i64(k as i64, p + 64), p);
                let y0 = want.rounded(60);
                let got = root(&a, k, &y0, p).expect("certified");
                agree(&got, &want, p as i64 - 12);
            }
        }
    }

    #[test]
    fn cos_pi_against_series() {
        let pp = pi(6000);
        for prec in [100u64, 1000, 5000] {
            for (p, q) in [(1u64, 3u64), (1, 18), (5, 18), (7, 64), (31, 64), (2, 5), (3, 7), (13, 61), (100, 1024), (1, 9), (4, 9)] {
                let want = cos(&pp.rounded(prec + 64).mul_i64(p as i64, prec + 64).div_i64(q as i64, prec + 64), prec);
                let got = cos_pi(p, q, &pp, prec).expect("certified");
                agree(&got, &want, prec as i64 - 8);
            }
        }
    }

    #[test]
    fn cos_chain_against_series() {
        let pp = pi(6000);
        for prec in [100u64, 1000, 5000] {
            for &(p, q) in CHAIN_CASES {
                let want = cos(&pp.rounded(prec + 64).mul_i64(p as i64, prec + 64).div_i64(q as i64, prec + 64), prec);
                let got = cos_pi_fast(p, q, &pp, prec).expect("certified");
                agree(&got, &want, prec as i64 - 8);
            }
        }
    }

    /// q's with 2, 3 (and a closing 5) only, including angles next to pi/3
    /// (cos near 1/2, where the cubic's f' is small) and pi/2.
    const CHAIN_CASES: &[(u64, u64)] = &[
        (1, 3), (1, 4), (1, 5), (2, 5), (1, 6), (1, 8), (3, 8), (1, 9), (2, 9), (4, 9), (1, 18), (5, 18), (7, 18),
        (1, 64), (31, 64), (5, 48), (7, 54), (1, 10), (3, 10), (7, 40), (11, 160), (13, 30),
        (6562, 19683), (59048, 177147), (531442, 1594323), (1048575, 2097152), (1062881, 3188646),
    ];

    /// The chain's ball contains cos(pi p/q) (the series' far tighter one) and
    /// has the precision asked; and cos_pi_fast returns the chain's ball
    /// itself for these q (the chain is the path taken, not the fallback).
    #[test]
    fn cos_chain_encloses_and_is_taken() {
        let pp = pi(6200);
        for prec in [100u64, 1000, 5000] {
            for &(p, q) in CHAIN_CASES {
                let w = prec + 160;
                let truth = cos(&pp.rounded(w + 64).mul_i64(p as i64, w + 64).div_i64(q as i64, w + 64), w);
                let got = cos_chain(p, q, &pp, prec).unwrap_or_else(|| panic!("p/q={p}/{q} prec={prec}: no chain result"));
                // (an exact closed form, 1/2 or 0, contains no ball: it lies in the truth's)
                let inside = got.contains(&truth) || (got.rad() == Mag::ZERO && truth.contains(&got));
                assert!(inside, "p/q={p}/{q} prec={prec}: cos is outside the chain's ball");
                assert!(got.rel_accuracy_bits() >= prec as i64 - 2, "p/q={p}/{q} prec={prec}: {} bits", got.rel_accuracy_bits());
                let fast = cos_pi_fast(p, q, &pp, prec).unwrap();
                assert!(fast.mid() == got.mid() && fast.rad() == got.rad(), "p/q={p}/{q} prec={prec}: cos_pi_fast did not take the chain");
            }
        }
    }

    /// The cubic's certificate on its own (cubic_root), for x* = cos(pi/9),
    /// a root of 4x^3 - 3x - 1/2, from points off x* by delta: accepted, its
    /// ball contains x* (delta > 0 makes F/D < delta, so a radius of F/D or
    /// less would miss it); far off (rho = 2F/D near 0.24, 32 rho > D/2) refused.
    #[test]
    fn cubic_root_certificate() {
        let pp = pi(400);
        let truth = cos(&pp.div_i64(9, 400), 300);
        let c3 = Ball::exact(BigInt::one(), -1);
        // a wide lb (the test's own): only the rho checks decide
        let lb = Ball::zero().add_error(Mag::pow2(1));
        let (m, e) = truth.mid();
        for (num, sh) in [(1i64, 6i64), (1, 10), (1, 20), (-1, 6), (-1, 20)] {
            let x = Ball::exact(m.clone(), e).add(&Ball::exact(BigInt::from(num), -sh), 300);
            let out = cubic_root(&x, &c3, &lb, 260).unwrap_or_else(|| panic!("delta = {num}/2^{sh}: refused"));
            assert!(out.contains(&truth), "delta = {num}/2^{sh}: x* is outside");
        }
        // delta = -1/10: rho about 0.238 <= 1/4, but 32 rho > D/2 (about 2.7)
        let x = Ball::exact(m, e).sub(&Ball::from_rational(&BigInt::from(1), &BigInt::from(10), 300), 300);
        assert!(cubic_root(&x, &c3, &lb, 260).is_none(), "delta = -1/10 accepted");
        // and the real lb (64 bits) refuses a ball it doesn't contain
        let lb64 = truth.rounded(64);
        let x = Ball::exact(truth.mid().0, truth.mid().1).add(&Ball::exact(BigInt::one(), -20), 300);
        assert!(cubic_root(&x, &c3, &lb64, 260).is_none(), "a ball outside lb accepted");
    }

    #[test]
    fn cos_against_taylor() {
        for p in [64u64, 300, 2000] {
            for (a, b) in [(1i64, 3i64), (1, 7), (11, 7), (1, 1000), (3, 2)] {
                let x = Ball::from_rational(&BigInt::from(a), &BigInt::from(b), p + 64);
                agree(&cos(&x, p), &x.cos(p).unwrap(), p as i64 - 8);
            }
        }
    }
}
