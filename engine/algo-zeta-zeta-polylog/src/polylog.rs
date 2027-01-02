//! Li_s(z) for real s and complex z, Im z >= 0 (on the cut: the limit from above). See SPEC.md, Method.

use crate::dd::{ilogb, ldexp, Cd, Dd, Num, Scaled};
use crate::elem::{atan2, cexp, cln, cln1p, exp, expm1, ln, ln1p, sincos, sincospi};
use crate::gam::{gamma_pos, lgamma_pos};
use crate::hurwitz::{exp_times, is_even, pow, regular_at_one, sincos_half, Far, NEGLIGIBLE};
use crate::lerch::{eta, scaled};
use crate::tables::*;

pub(crate) type C = Scaled<Cd>;
/// The real and the imaginary part, each with an exponent of its own.
pub(crate) type Parts = (Scaled<Dd>, Scaled<Dd>);
fn part(c: C) -> Parts {
    (Scaled { v: c.v.re, e: c.e }, Scaled { v: c.v.im, e: c.e })
}
const CZERO: C = Scaled { v: Cd { re: Dd::ZERO, im: Dd::ZERO }, e: 0 };

fn cd(re: Dd, im: Dd) -> Cd {
    Cd { re, im }
}
fn csub(a: C, b: C) -> C {
    a.add(b.neg())
}
/// |a| relative to |b|, roughly.
fn below(a: C, b: C, eps: f64) -> bool {
    let (x, y) = (a.v.abs(), b.v.abs());
    ldexp(x, a.e.saturating_sub(b.e)) <= eps * y
}
/// |a| relative to the larger of the parts.
fn below_parts(a: C, p: Parts, eps: f64) -> bool {
    let x = a.v.abs();
    [p.0, p.1].iter().any(|b| b.v.hi != 0.0 && ldexp(x / b.v.hi.abs(), a.e.saturating_sub(b.e)) <= eps)
}
fn add_to(p: &mut Parts, a: C) {
    let (re, im) = part(a);
    *p = (p.0.add(re), p.1.add(im));
}
/// c^x for c given by its logarithm, |x| <= 2^40: exp(x l).
fn cpow(l: Cd, x: Dd) -> C {
    cexp(l.mul_r(x))
}
fn conj(a: C) -> C {
    Scaled { v: a.v.conj(), e: a.e }
}

/// log z for z = (x + iy) 2^e, y >= 0, 1 <= max(|x|, y) < 2; relatively accurate next to z = 1.
fn log_of(x: f64, y: f64, e: i64) -> Cd {
    if e.abs() < 2 {
        let (x, y) = (ldexp(x, e), ldexp(y, e));
        if (x - 1.0).abs() < 0.125 && y < 0.125 {
            return cln1p(cd(Dd::new(x - 1.0), Dd::new(y)));
        }
    }
    cln(cd(Dd::new(x), Dd::new(y))).add_r(LN2.mul_d(e as f64))
}

/// Li_s(z) for z = (xs + i ys) 2^e, 1 <= max(|xs|, ys) < 2, ys >= 0, z != 1, and s >= -2^40 finite. None: a loop reached its
/// limit, or the remainder could not be made small.
fn general(s: f64, xs: f64, ys: f64, e: i64) -> Option<Parts> {
    let z = Scaled { v: cd(Dd::new(xs), Dd::new(ys)), e };
    // (these can underflow; they are used only where that does no harm)
    let (x, y) = (ldexp(xs, e), ldexp(ys, e));
    if s == 1.0 {
        return Some(part(minus_log1m(xs, ys, e)));
    }
    if s == 0.0 || s == -1.0 {
        if x == 1.0 && y < 0.5 {
            // z = 1 + iy: -1 + i/y and -1/y^2 - i/y, where y may be subnormal
            let r = Scaled::new(Dd::new(y)).inv();
            return Some(if s == 0.0 { (Scaled::new(Dd::ONE.neg()), r) } else { (r.mul(r).neg(), r.neg()) });
        }
        // z/(1-z), as -1/(1-1/z) for large z, where the imaginary part is small; z/(1-z)^2
        if s == 0.0 && e > 0 {
            let w = z.inv();
            let w = w.v.scale(w.e);
            return Some(part(Scaled::new(cd(Dd::ONE.sub(w.re), w.im.neg()).inv().neg())));
        }
        let w = Scaled::new(one_minus(x, y)).inv();
        if s == 0.0 {
            return Some(part(z.mul(w)));
        }
        return Some(part(z.mul(w).mul(w)));
    }
    // log2 |z| < e + 1.5
    let l2 = e as f64 + 1.5;
    if s >= 110.0 + 3.0 * l2.max(0.0) {
        // z + z^2 2^-s, and the rest is below 2^-110 |z|
        let t = z.mul(z);
        let f = exp_times(LN2, -s.min(1e10));
        return Some(part(z.add(t.mul(Scaled { v: Cd::real(f.v), e: f.e }))));
    }
    let r = if e.abs() > 4 { ldexp(1.0, e.clamp(-1000, 1000)) } else { (x * x + y * y).sqrt() };
    let p = 1.0 - s;
    let mu = log_of(xs, ys, e);
    let m = mu.re.hi.abs();
    // the direct series and inversion lose (|mu|/m)^p to cancellation, nothing for 0 < z < 1, where the imaginary part of
    // a z beside the axis is relatively accurate only without the images; next to the cut the real part is so only with
    // them, so there the rule is that for |arg z| = pi. Where the images at distance 2 pi are
    // below e^-120 = 2^-173 of the first they do no harm to a small part either (an angle that is not 0 is at least
    // 2^-121 here, see `polylog`), and for large p the series would need too many terms
    let a = mu.abs();
    let lost = |a: f64| ln(Dd::new(a.max(m))).hi - ln(Dd::new(m)).hi;
    let inside = mu.re.hi < 0.0;
    let use_images = m == 0.0
        || p * lost(if inside { a } else { (m * m + 9.869604401089358).sqrt() }) > 3.0
        || p * lost((m * m + 39.47841760435743).sqrt()) > 120.0;
    if p >= 16.0 && use_images {
        // (at z = i + x with a tiny x, log|z| is x^2/2, which can underflow)
        let tiny = (ys == 1.0 && e == 0 && xs != 0.0 && xs.abs() < 1e-120).then(|| scaled(xs).mul(scaled(xs)).times(Dd::new(0.5)));
        return images(s, mu, tiny);
    }
    // the series about 1 loses (|mu|/(2 pi - |mu|))^p, which is less here
    if p > 2.0 && m > 0.0 && a + m < 6.283185307179586 && p * lost(a) > 4.0 {
        return about_one(s, mu);
    }
    if r <= 0.25 {
        return Some(part(z.mul(series(s, z)?)));
    }
    let far = mu.abs() >= 6.0;
    if (s < 16.0 && r >= 4.0) || far {
        return inversion(s, z, mu).map(part);
    }
    about_one(s, mu)
}

/// 1 - conj(z): the imaginary part is y >= 0.
fn one_minus(x: f64, y: f64) -> Cd {
    cd(Dd::sum(1.0, -x), Dd::new(-y))
}
/// Li_1 = -log(1-z).
fn minus_log1m(xs: f64, ys: f64, e: i64) -> C {
    if e < -110 {
        return Scaled { v: cd(Dd::new(xs), Dd::new(ys)), e };
    }
    let (x, y) = (ldexp(xs, e), ldexp(ys, e));
    let w = if e < -2 { cln1p(cd(Dd::new(-x), Dd::new(y))) } else { cln(cd(Dd::sum(1.0, -x), Dd::new(y))) };
    Scaled::new(cd(w.re.neg(), w.im))
}

/// sum over k >= 0 of z^k (k+1)^-s, |z| <= 1/4.
fn series(s: f64, z: C) -> Option<C> {
    let mut sum = Scaled::new(Cd::real(Dd::ONE));
    let mut zk = z;
    let mut k = 2.0;
    let r = ldexp(z.v.abs(), z.e);
    loop {
        let c = pow(Dd::new(k), -s);
        let t = zk.mul(Scaled { v: Cd::real(c.v), e: c.e });
        sum = sum.add(t);
        // the ratio of the next two terms is r (1 + 1/k)^-s, and it falls from there on for s < 0
        let q = if s < 0.0 { r * exp(ln1p(Dd::ONE.div(Dd::new(k))).mul_d(-s.max(-1e9))).value() } else { r };
        if q < 0.75 && below(t, sum, NEGLIGIBLE * 0.25)  {
            return Some(sum);
        }
        if k > 1e5 {
            return None;
        }
        if q < 1e-40 && s >= 0.0 {
            return Some(sum);
        }
        zk = zk.mul(z);
        k += 1.0;
        if k % 64.0 == 0.0 {
            sagebrush_interrupt::check();
        }
    }
}
impl Scaled<Dd> {
    fn value(self) -> f64 {
        ldexp(self.v.hi, self.e)
    }
}

/// (-mu)^(s-1), Im mu >= 0. The argument of -mu is -c pi/2 - d with c = 2, 1 or 0, the nearest, and d is relatively
/// accurate; the angle c pi (s-1)/2 is reduced exactly. So a part that is 0 on the cut (c = 2) or straight above
/// z = 1 (c = 1) is 0, and next to these lines, where it is about (s-1) d times the other, it is relatively accurate.
/// The parts have exponents of their own: straight above z = 1 one can be 2^-1074 of the other, and overflow with it.
/// `tiny`: Re mu where it is below 2^-797 and not 0, so that it may be no double.
fn minus_mu_power(s: f64, mu: Cd, tiny: Option<Scaled<Dd>>) -> Parts {
    let p1 = Dd::sum(s, -1.0);
    let (x, y) = (mu.re.hi, mu.im.hi);
    let (d, turned) = if x > 0.0 && x >= y {
        // cos(pi (s-1)) - i sin(pi (s-1)) = -cos(pi s) + i sin(pi s), s = k + r
        let r = s % 2.0;
        let k = r.round();
        let (sn, cs) = sincospi(Dd::new(r - k));
        (Scaled::new(atan2(mu.im, mu.re).neg()), if k % 2.0 == 0.0 { cd(cs.neg(), sn) } else { cd(cs, sn.neg()) })
    } else if y > x.abs() {
        // cos(pi (s-1)/2) - i sin(pi (s-1)/2) = sin(pi s/2) + i cos(pi s/2)
        let (sn, cs) = sincos_half(s);
        // (Re mu this small is y^2/2 at z = 1 + iy, and has underflowed)
        let d = if let Some(re) = tiny {
            // (atan t = t for so small a t)
            re.mul(Scaled::new(mu.im).inv())
        } else if y < 1e-120 && x < 1e-200 {
            Scaled::new(mu.im).mul(Scaled { v: Dd::ONE, e: -1 })
        } else {
            Scaled::new(atan2(mu.re, mu.im))
        };
        (d, cd(sn, cs))
    } else {
        (Scaled::new(atan2(mu.im, mu.re.neg())), Cd::real(Dd::ONE))
    };
    let a = exp(cln(mu).re.mul(p1));
    let one = |v: Dd| Scaled { v, e: 0 };
    let t = d.mul(Scaled::new(p1));
    // (sin t = t and cos t = 1 for a tiny t, which may be below the doubles)
    let (st, ct) = if t.v.hi == 0.0 || t.e + ilogb(t.v.hi) < -200 {
        (t, Dd::ONE)
    } else {
        let (st, ct) = sincos(t.v.scale(t.e));
        (one(st), ct)
    };
    let re = one(turned.re.mul(ct)).add(one(turned.im).mul(st));
    let im = one(turned.re).mul(st.neg()).add(one(turned.im.mul(ct)));
    (re.mul(a), im.mul(a))
}
/// Both parts with the larger exponent.
fn joint(p: Parts) -> C {
    let e = p.0.e.max(p.1.e);
    Scaled { v: cd(p.0.v.scale(p.0.e - e), p.1.v.scale(p.1.e - e)), e }
}
/// Gamma(1-s) sum over all integers k of (2 pi i k - mu)^(s-1), s <= -15.
fn images(s: f64, mu: Cd, tiny: Option<Scaled<Dd>>) -> Option<Parts> {
    let p = Dd::sum(1.0, -s);
    // for |z| = 1 and an integer s the same part of every term vanishes, and next to that circle it is about (s-1) log|z| times
    // the other: there every angle is reduced exactly, as that of the first term always is (2^-20 is far from where it matters)
    let exact = s == s.floor() && mu.re.hi.abs() < 9.5367431640625e-7;
    let term = |k: f64| {
        let y = mu.im.sub(TWO_PI.mul_d(k));
        if !exact {
            // (from the conjugate, -Re mu + i (Im mu - 2 pi k))
            let (a, b) = part(cpow(cln(cd(mu.re.neg(), y)), p.neg()));
            (a, b.neg())
        } else if y.hi < 0.0 {
            // (`minus_mu_power` wants Im >= 0: the conjugate)
            let (a, b) = minus_mu_power(s, cd(mu.re, y.neg()), tiny);
            (a, b.neg())
        } else {
            minus_mu_power(s, cd(mu.re, y), tiny)
        }
    };
    let mut sum = minus_mu_power(s, mu, tiny);
    let first = joint(sum);
    let next = joint(term(1.0));
    let mut k = 1.0;
    loop {
        let (a, b) = (term(k), term(-k));
        sum = (sum.0.add(a.0).add(b.0), sum.1.add(a.1).add(b.1));
        let a = joint(a);
        // (one part of the first term can vanish, on the cut for half-integer s; then these terms are that part)
        if below(a, first, NEGLIGIBLE) && below(a, next, NEGLIGIBLE) {
            break;
        }
        if k > 1e4 {
            return None;
        }
        k += 1.0;
        if k % 64.0 == 0.0 {
            sagebrush_interrupt::check();
        }
    }
    let g = gamma_pos(p);
    Some((sum.0.mul(g), sum.1.mul(g)))
}

/// How many integers zeta(s-n) is summed over before Euler and Maclaurin's formula.
const N: usize = 14;

/// The series about mu = 0 (DLMF 25.12.12), |mu| <= 6, with the two terms that have a pole at a
/// positive integer s put together.
fn about_one(s: f64, mu: Cd) -> Option<Parts> {
    let lns: [Dd; N + 1] = std::array::from_fn(|j| if j < 2 { Dd::ZERO } else { ln(Dd::new(j as f64)) });
    // log(-mu), arg in [-pi, 0]
    let l = cln(cd(mu.re.neg(), mu.im)).conj();
    let near = s.round();
    let has_pole = near >= 1.0;
    // (next to z = 1 straight above it, the imaginary part can be 2^-1000 of the real one)
    let mut sum = part(CZERO);
    // mu with its exponent apart (it can be subnormal), and mu^n/n!
    let e = mu.exponent();
    let small = Scaled { v: mu.scale(-e), e };
    let mut pw = Scaled::new(Cd::real(Dd::ONE));
    // j^-(s-n)
    let mut js: [Scaled<Dd>; N + 1] = std::array::from_fn(|j| exp_times(lns[j], -s));
    let mut n = 0.0;
    // zeta(s-n) for s - n > -1: directly (further left the powers up to 14^(n-s) cancel to little)
    while s - n > -1.0 {
        if has_pole && n == near - 1.0 {
            add_to(&mut sum, pw.mul(pole_pair(s, near, l, &lns)));
        } else {
            let z = zeta_shared(Dd::sum(s, -n), &js);
            add_to(&mut sum, pw.mul(Scaled { v: Cd::real(z.v), e: z.e }));
        }
        n += 1.0;
        pw = pw.mul(small).times(Cd::real(Dd::ONE.div(Dd::new(n))));
        for (j, t) in js.iter_mut().enumerate().skip(2) {
            t.v = t.v.mul_d(j as f64);
        }
    }
    // then (DLMF 25.4.1) zeta(1-m) = 2 (2 pi)^-m cos(pi m/2) Gamma(m) zeta(m), m = 1 - s + n >= 2
    let m0 = Dd::sum(1.0, -s).add_d(n);
    let g = gamma_pos(m0).mul(exp(m0.mul(LN_2PI).neg())).times(Dd::new(2.0));
    let mut t = pw.mul(Scaled { v: Cd::real(g.v), e: g.e });
    // cos(pi (1-s+n)/2) = sin(pi (s-n)/2)
    let (sn, cs) = sincos_half(s);
    let q = (n as i64).rem_euclid(4) as usize;
    let phase = [sn, cs.neg(), sn.neg(), cs];
    let inv: [Dd; N + 1] = std::array::from_fn(|j| Dd::ONE.div(Dd::new(j.max(1) as f64)));
    let mut ks: [Dd; N + 1] = std::array::from_fn(|j| if j < 2 { Dd::ONE } else { flat(exp(m0.mul(lns[j]).neg())) });
    let step = small.v.mul_r(Dd::ONE.div(TWO_PI));
    let ratio = ldexp(step.abs(), e);
    let mut m = m0;
    let mut i = q;
    let mut top = N;
    let mut done = false;
    for _ in 0..2000 {
        // zeta(m)
        let mut z = Dd::ONE;
        while top > 2 && ks[top].hi < 1e-34 {
            top -= 1;
        }
        if top == N {
            z = z.add(ks[N].mul(Dd::new(N as f64).div(m.add_d(-1.0)).add(em_far(m))));
        }
        for v in ks.iter().take(if top == N { N } else { top + 1 }).skip(2).rev() {
            z = z.add(*v);
        }
        add_to(&mut sum, t.times(Cd::real(z.mul(phase[i & 3]))));
        // the next ratios are step (m+j)/(n+1+j), which for m <= n+1 is at most `ratio`
        let q = ratio * (m.hi / (n + 1.0)).max(1.0);
        if q < 0.97 && below_parts(t, sum, NEGLIGIBLE * (1.0 - q)) {
            done = true;
            break;
        }
        n += 1.0;
        t = t.mul(Scaled { v: step.mul_r(m.div(Dd::new(n))), e });
        m = m.add_d(1.0);
        i += 1;
        for j in 2..=top {
            ks[j] = ks[j].mul(inv[j]);
        }
    }
    if !has_pole {
        // Gamma(1-s) (-mu)^(s-1)
        let g = gamma_pos(Dd::sum(1.0, -s));
        let (re, im) = minus_mu_power(s, mu, None);
        sum = (sum.0.add(re.mul(g)), sum.1.add(im.mul(g)));
    }
    done.then_some(sum)
}
fn flat(x: Scaled<Dd>) -> Dd {
    x.v.scale(x.e)
}
/// w^m times the regular part of zeta(m, w) at w = 14; what 24 terms leave is in SPEC.md, Remainders.
fn em_far(m: Dd) -> Dd {
    crate::hurwitz::em_sum(m, Dd::new(N as f64))
}
/// Is a power above 2^-130? (Its size is in v as well as in e.)
fn counts(v: &Scaled<Dd>) -> bool {
    v.e + ilogb(v.v.hi) > -130
}
/// zeta(x), x > -1, from the powers j^-x.
fn zeta_shared(x: Dd, js: &[Scaled<Dd>; N + 1]) -> Scaled<Dd> {
    let mut a = Dd::ZERO;
    for v in js.iter().take(N).skip(2).rev() {
        if counts(v) {
            a = a.add(flat(*v));
        }
    }
    if counts(&js[N]) {
        let w = Dd::new(N as f64);
        a = a.add(flat(js[N]).mul(w.div(x.add_d(-1.0)).add(em_far(x))));
    }
    Scaled::new(a.add_d(1.0))
}

/// zeta(1+e) + (k-1)! Gamma(1-s) (-1)^(k-1) exp(e l), s = k + e: the coefficient of mu^(k-1)/(k-1)!.
fn pole_pair(s: f64, k: f64, l: Cd, lns: &[Dd]) -> C {
    let e = s - k;
    let reg = regular_at_one(e, N, lns);
    // Gamma(1-s) = (-1)^k Gamma(1-e) / (e prod (j+e)), j = 1..k-1, so the second part is -exp(e h)/e with
    // h = l + log Gamma(1-e)/e - sum log(1+e/j)/e
    let mut h = Dd::ZERO;
    if e == 0.0 {
        h = EULER;
        let mut j = 1.0;
        while j < k {
            h = h.sub(Dd::ONE.div(Dd::new(j)));
            j += 1.0;
        }
    } else {
        let d = Dd::new(e);
        let mut j = 1.0;
        while j < k {
            h = h.sub(ln1p(d.div(Dd::new(j))));
            j += 1.0;
        }
        h = h.add(lgamma_pos(Dd::sum(1.0, -e))).div(d);
    }
    let h = l.add_r(h);
    let x = h.mul_r(Dd::new(e));
    if x.abs() > 1.0 {
        let a = cexp(x).times(Cd::real(Dd::ONE.div(Dd::new(-e))));
        return a.add(Scaled::new(Cd::real(reg.add(Dd::ONE.div(Dd::new(e))))));
    }
    // (exp(x) - 1)/e = h (exp(x) - 1)/x
    let f = if e == 0.0 { h } else { cexpm1(x).mul_r(Dd::ONE.div(Dd::new(e))) };
    Scaled::new(f.neg().add_r(reg))
}
/// exp(x) - 1 for |x| <= 1.
fn cexpm1(x: Cd) -> Cd {
    // (e^a - 1) cos b - 2 sin^2(b/2) + i e^a sin b
    let a = expm1(x.re);
    let (s, c) = sincos(x.im);
    let h = sincos(x.im.mul_pow2(0.5)).0;
    cd(a.mul(c).sub(h.sqr().mul_pow2(2.0)), a.add_d(1.0).mul(s))
}

/// |z| >= 4 or |mu| >= 6: Li_s(z) from Li_s(1/z) (DLMF 25.12.13).
fn inversion(s: f64, z: C, mu: Cd) -> Option<C> {
    let w = z.inv();
    let back = w.mul(series(s, w)?);
    let integer = s == s.floor();
    if integer && s <= 0.0 {
        return Some(if is_even(s) { back.neg() } else { back });
    }
    if integer {
        // log(-z), conjugated: arg in [0, pi]
        let l = cln(cd(z.v.re.neg(), z.v.im)).add_r(LN2.mul_d(z.e as f64));
        let r = conj(polynomial(s, l));
        return Some(if is_even(s) { csub(r, back) } else { r.add(back) });
    }
    // e^(i pi s) = (cos + i sin)(pi s/2)^2
    let (sn, cs) = sincos_half(s);
    let rot = cd(cs, sn);
    let a = hurwitz_side(s, mu)?.times(rot);
    let rot2 = cd(cs.sqr().sub(sn.sqr()), cs.mul(sn).mul_pow2(2.0));
    let g = reciprocal_gamma(s);
    Some(csub(a.mul(Scaled { v: Cd::real(g.v), e: g.e }), back.times(rot2)))
}
/// 1/Gamma(s+1), s no negative integer.
fn reciprocal_gamma(s: f64) -> Scaled<Dd> {
    if s > -1.0 {
        return gamma_pos(Dd::sum(s, 1.0)).inv();
    }
    // -Gamma(-s) sin(pi s)/pi
    let (sn, cs) = sincos_half(s);
    gamma_pos(Dd::new(-s)).times(sn.mul(cs).mul_pow2(-2.0)).times(Dd::ONE.div(PI))
}

/// -sum over 0 <= 2k <= n of 2 eta(2k) l^(n-2k)/(n-2k)!, n >= 1.
fn polynomial(s: f64, l: Cd) -> C {
    let n = s as usize;
    let mut j = n & 1;
    let mut t = Scaled::new(if j == 1 { l } else { Cd::real(Dd::ONE) });
    let l2 = l.mul(l);
    let mut sum = CZERO;
    while j <= n {
        let c = ETA_EVEN.get((n - j) / 2).copied().unwrap_or(Dd::new(2.0));
        sum = sum.add(t.times(Cd::real(c)));
        t = t.times(l2.mul_r(Dd::ONE.div(Dd::new(((j + 1) * (j + 2)) as f64))));
        j += 2;
    }
    sum.neg()
}

/// s (2 pi)^s zeta(1-s, mu/(2 pi i)) for Re mu > 0 and s no integer, s < 24 + 3 Re mu/log 2 + 110: with v = -i mu + 2 pi n,
/// -v^s + s (2 pi (sum of (v - 2 pi j)^(s-1) + v^(s-1)/2) + sum of 2 (-1)^(k+1) zeta(2k) (1-s)_(2k-1) v^(s-2k)).
fn hurwitz_side(s: f64, mu: Cd) -> Option<C> {
    let v0 = cd(mu.im, mu.re.neg());
    let sm1 = Dd::sum(s, -1.0);
    let at = |j: f64| v0.add_r(TWO_PI.mul_d(j));
    let mut sum = CZERO;
    let mut n = 0.0;
    let mut terms = 24;
    if s < 0.0 {
        let far = Far::new(1.0 - s);
        let mut first: Option<C> = None;
        loop {
            let v = at(n);
            if far.reached(v.abs() * 0.15915494309189535) {
                break;
            }
            let t = cpow(cln(v), sm1);
            sum = sum.add(t);
            let f = *first.get_or_insert(t);
            if n > 0.0 && below(t.times(Cd::real(Dd::new(1.0 + v.abs()))), f, NEGLIGIBLE) {
                return Some(sum.times(Cd::real(TWO_PI.mul_d(s))));
            }
            n += 1.0;
            if n % 64.0 == 0.0 {
                sagebrush_interrupt::check();
            }
        }
    } else {
        let (a, b) = plan(s, mu)?;
        terms = b;
        while n < a {
            sum = sum.add(cpow(cln(at(n)), sm1));
            n += 1.0;
        }
    }
    let v = at(n);
    let u = v.inv();
    let u2 = u.mul(u);
    // relative to v^s
    let mut a = u.mul_r(PI);
    let mut t = u2.mul_r(Dd::sum(1.0, -s));
    let mut big = Scaled::new(t);
    let mut acc = Scaled::new(a);
    for k in 1..=terms {
        let c = ZETA_EVEN.get(k).copied().unwrap_or(Dd::new(2.0));
        acc = acc.add(big.times(Cd::real(if k & 1 == 1 { c } else { c.neg() })));
        let j = 2.0 * k as f64;
        // (1-s)_(2k+1) = (1-s)_(2k-1) (2k-s) (2k+1-s)
        big = big.times(u2.mul_r(Dd::sum(j, -s).mul(Dd::sum(j + 1.0, -s))));
    }
    a = Cd::real(Dd::new(s));
    t = Cd::real(Dd::new(-1.0));
    let tail = acc.times(a).add(Scaled::new(t)).mul(cpow(cln(v), Dd::new(s)));
    Some(sum.times(Cd::real(TWO_PI.mul_d(s))).add(tail))
}

/// What double-double leaves of v^s: 2^-98, as a power of e.
const ROUNDING: f64 = -67.9;
/// For s > 0: the shift n <= 12 and the number of Euler-Maclaurin terms with the least error, which is
/// the larger of the remainder's bound and the rounding of the largest term, both relative to
/// the value (SPEC.md, Inversion). None if that is above 2^-51.
fn plan(s: f64, mu: Cd) -> Option<(f64, usize)> {
    let (m, th) = (mu.re.hi, mu.im.hi);
    let r = mu.abs();
    let lnf = |x: f64| ln(Dd::new(x)).hi;
    // log of the value times Gamma(s+1), about
    let g = lgamma_pos(Dd::sum(1.0, s)).hi;
    let size = if s < r { s * lnf(r) } else { m + g };
    let most = (s * 0.5) as usize + 60;
    let mut best = (0.0, 1, f64::MAX);
    for n in 0..13 {
        let b = th + 6.283185307179586 * n as f64;
        let v2 = m * m + b * b;
        let v = v2.sqrt();
        // (the largest term is the first one, or for s > |v| the one with s - 2k near |v|)
        let round = if s < v { s * lnf(v) } else { g + v } - size + ROUNDING;
        if round >= best.2 {
            // (it grows with n)
            break;
        }
        // log of |(1-s)_(2k-1)| |v|^(s-2k), by blocks
        let mut l = (0.5 * s - 1.0) * lnf(v2);
        let mut f = (1.0 - s).abs() * s;
        let mut last = f64::MAX;
        for k in 1..=most {
            let j = 2.0 * k as f64;
            // |R| <= 3.2 sqrt(2k - s) times this term's size, for 2k >= s + 1; 2 zeta(2k) < 2.2
            if j >= s + 1.0 {
                let e = l + lnf((f * 7.1 * (j - s).sqrt()).max(1e-300)) - size;
                if e.max(round) < best.2 {
                    best = (n as f64, k, e.max(round));
                }
                if e < -73.0 || e > last {
                    break;
                }
                last = e;
            }
            f *= (j - s).abs() * (j + 1.0 - s).abs() / v2;
            if !(1e-200..1e200).contains(&f) {
                l += lnf(f.max(1e-300));
                f = 1.0;
            }
        }
        // (no shift can do better than the rounding at none)
        if best.2 < -60.0 {
            break;
        }
    }
    (best.2 < -35.4).then_some((best.0, best.1))
}

/// pi (log x)^(s-1)/Gamma(s) for x > 1: the imaginary part on the upper side of the cut (DLMF 25.12.12:
/// of its terms only Gamma(1-s) (-log z)^(s-1) is not real).
fn on_cut(s: f64, x: f64) -> Scaled<Dd> {
    // (from s = 1e5 on it is below (710 e/s)^s: 0)
    if s <= 0.0 && s == s.floor() || s > 1e5 {
        return Scaled { v: Dd::ZERO, e: 0 };
    }
    let p = exp(ln({
        let e = ilogb(x);
        log_of(ldexp(x, -e), 0.0, e).re
    }).mul(Dd::sum(s, -1.0)));
    // (s can be subnormal)
    let e = ilogb(s);
    p.mul(reciprocal_gamma(s)).mul(Scaled { v: PI.mul_d(ldexp(s, -e)), e })
}

/// Li_s(z) as `general` has it, with each part computed apart on the real axis and very close to it.
pub(crate) fn polylog(s: f64, x: f64, y: f64) -> Option<(Scaled<Dd>, Scaled<Dd>)> {
    let zero = Scaled { v: Dd::ZERO, e: 0 };
    let e = ilogb(x.abs().max(y));
    let (xs, ys) = (ldexp(x, -e), ldexp(y, -e));
    if x < 0.0 && ys * (1.0 + s.abs()) < 1.4551915228366852e-11 {
        // y < 2^-36 2^e/(1+|s|): the arguments of z and -z add up to pi, where double-double loses a small y;
        // f(x + iy) = f(x) + i y f'(x), and what is left out is bounded in SPEC.md, Beside the negative axis
        // (the real part from the point itself, unless y^2 is far below double-double)
        let re = if ys * (1.0 + s.abs()) < 8.673617379884035e-19 { negative(s, xs, e)? } else { general(s, xs, ys, e)?.0 };
        if y == 0.0 {
            return Some((re, zero));
        }
        if x == -1.0 && s < 0.0 && s == s.floor() {
            // at -1 Li_s is 0 for even s < 0, so one part of f(-1 + iy) begins with a later term of Taylor's series (SPEC.md,
            // Beside -1): the real one with y^2/2 Li_(s-1)(-1) for even s, the imaginary one with -y^3/2 Li_(s-2)(-1) for odd s
            let t = scaled(y);
            if is_even(s) {
                let l = negative(s - 1.0, xs, e)?.mul(t);
                return Some((l.mul(t).times(Dd::new(0.5)), l.neg()));
            }
            let l = negative(s - 2.0, xs, e)?.mul(t).mul(t).mul(t);
            return Some((re, l.times(Dd::new(-0.5))));
        }
        let d = slope(s, xs, e)?.mul(Scaled::new(Dd::new(y))).mul(Scaled::new(Dd::new(x)).inv());
        return Some((re, d));
    }
    // (2^-120)
    if ys >= xs.abs() * 7.52316384526264e-37 || x == 1.0 {
        // (f is not linear in y at x = 1, where it has its branch point)
        return general(s, xs, ys, e);
    }
    // y < 2^-120 |x|: f(x + iy) = f(x) + i y f'(x)
    if x > 1.0 {
        let mut re = general(s, xs, 0.0, e)?.0;
        let mut im = on_cut(s, x);
        if y > 0.0 {
            // Im f'(x) = Im f(x) (s-1)/(x log x), which is all of the real part where cos(pi s) = 0 and x is next to 1
            let d = im.times(Dd::sum(s, -1.0)).times(log_of(xs, 0.0, e).re.inv()).mul(Scaled::new(Dd::new(x)).inv());
            re = re.add(d.mul(Scaled { v: Dd::new(-ldexp(y, -ilogb(y))), e: ilogb(y) }));
            // (s - 1 is exact for s >= 1; below that this term is far below the other)
            let d = general(s - 1.0, xs, 0.0, e)?.0;
            im = im.add(d.mul(Scaled::new(Dd::new(x)).inv()).mul(Scaled { v: Dd::new(ldexp(y, -ilogb(y))), e: ilogb(y) }));
        }
        return Some((re, im));
    }
    if y == 0.0 {
        return general(s, xs, 0.0, e).map(|c| (c.0, zero));
    }
    // the imaginary part is proportional to y: taken at y 2^k near 2^-120 |x|
    let k = -120 - ilogb(y) + e;
    let (re, im) = general(s, xs, ldexp(y, k - e), e)?;
    Some((re, Scaled { v: im.v, e: im.e - k }))
}

/// Li_s(x), x = xs 2^e < 0. At x = -1 it is -eta(s), which has its zeros at even s < 0 exactly; `general` leaves 2^-100 of
/// Gamma(1-s) pi^(s-1) there, which overflows from about s = -220 on.
fn negative(s: f64, xs: f64, e: i64) -> Option<Scaled<Dd>> {
    if xs == -1.0 && e == 0 && s <= 0.5 {
        let v = eta(s);
        return Some(if v.v.hi == 0.0 { v } else { v.neg() });
    }
    general(s, xs, 0.0, e).map(|c| c.0)
}

/// Li_(s-1)(x), x = xs 2^e < 0, with s - 1 exact: where it is no double, corrected by the derivative in s.
fn slope(s: f64, xs: f64, e: i64) -> Option<Scaled<Dd>> {
    let at = |t: f64| negative(t, xs, e);
    let t = Dd::sum(s, -1.0);
    let v = at(t.hi)?;
    if t.lo == 0.0 {
        return Some(v);
    }
    // (|s| <= 2^40: a central difference, off by about (h log |s|)^2/6 of itself, where t.lo is at most 2^-53 |s|)
    let h = 9.5367431640625e-7f64.max(t.hi.abs() * 2.842170943040401e-14);
    let (a, b) = (t.hi + h, t.hi - h);
    let d = at(a)?.add(at(b)?.neg()).times(Dd::new(t.lo / (a - b)));
    Some(v.add(d))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// z + z^2 2^-s is used only where 3^-s is below double-double: the defining series against four terms of it.
    #[test]
    fn few_terms_for_large_s() {
        for s in [60.0f64, 75.0, 109.5, 110.0, 130.0] {
            let v = general(s, 1.0, 0.0, -2).unwrap().0;
            let mut w = Dd::new(0.25);
            for (k, z) in [(2.0, 0.0625), (3.0, 0.015625), (4.0, 0.00390625)] {
                w = w.add(flat(pow(Dd::new(k), -s)).mul_d(z));
            }
            assert!((flat(v).sub(w)).hi.abs() <= 1e-32 * 0.25, "{s}");
        }
    }
}
