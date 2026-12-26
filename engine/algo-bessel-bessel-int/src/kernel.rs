//! J, Y, I, K for order nu >= 0 and argument 0 < x < infinity, as double-doubles with a separate exponent.
//! The regions and what bounds the error in each are in SPEC.md, "Method".
use crate::elem::*;
use crate::tables::*;

/// Orders from here on go by Debye's and Olver's expansions
pub const NU0: f64 = 25.0;
/// Debye's expansion is used where the distance between the saddles, 2 nu eta, is at least this
const SING: f64 = 85.0;
/// The largest phase that double-double arithmetic still reduces to 2^-55 (measured: 2^-56.28)
const PHASE_MAX: f64 = 70368744177664.0; // (2^46)
/// K by the backward recurrence from here on: K by the ascending series loses e^(2x)
const K_MIDDLE: f64 = 6.0;
/// From here on Hankel's expansion (nu < NU0)
fn hankel_from(nu: f64) -> f64 {
    25.0 + nu * nu / 125.0
}

/// From here on Hankel's expansion for I, whose error is e^(-2x + nu^2/x), relative
fn hankel_i_from(nu: f64) -> f64 {
    30.0 + nu * nu / 125.0
}

/// b nu for any finite nu; infinite where that overflows
fn times(b: D, nu: f64) -> D {
    let (m, e) = frexp1(nu);
    let v = b.mulf(m);
    let (p, q) = (pow2(e / 2), pow2(e - e / 2));
    D(v.0 * p * q, v.1 * p * q)
}
/// a/b as a double-double times 2^e, for doubles a, b > 0
fn ratio(a: f64, b: f64) -> (D, i64) {
    let ((am, ae), (bm, be)) = (frexp1(a), frexp1(b));
    (D(am, 0.0).div(D(bm, 0.0)), ae - be)
}
/// The two doubles times one power of two that brings the larger into [1, 2)
fn together(a: f64, b: f64) -> (f64, f64) {
    let k = -frexp1(a.max(b)).1;
    let (p, q) = (pow2(k / 2), pow2(k - k / 2));
    (a * p * q, b * p * q)
}

/// Debye's sums T_k = U_k(p)/nu^k = h^-k u_k(p^2) (DLMF 10.41.10-11, 10.19.3, 10.19.6), h = nu/p, w = p^2, over the even
/// k >= 2 and over the odd k; with p imaginary (w < 0) h is its modulus and the k-th term has the sign (-1)^floor(k/2).
/// T_1 = (3 - 5 w)/(24 h) is in D: the rounding of the others is below 2^-62.
fn debye(h: X, w: D) -> (f64, D) {
    let osc = w.0 < 0.0;
    let hinv = h.inv();
    let first = X { m: (d(DEBYE1.0) + w * d(DEBYE1.1)).div(h.m), e: 0 };
    let first = first.m.scale(pow2(-h.e / 2)).scale(pow2(-h.e - -h.e / 2));
    let (mut s, mut hk, mut i, mut last) = ([0.0, 0.0], hinv, 3, 1.0);
    for k in 2..=18usize {
        hk *= hinv;
        let c = &DEBYE[i..i + k + 1];
        i += k + 1;
        let mut u = 0.0;
        for &q in c.iter().rev() {
            u = u * w.0 + q;
        }
        let t = u * hk;
        s[k & 1] += if osc && k & 2 != 0 { -t } else { t };
        // (two in a row: a single term can be small because u_k has a zero there)
        if t.abs() < 1e-19 && last < 1e-19 {
            break;
        }
        last = t.abs();
    }
    (s[0], first.addf(s[1]))
}

/// I e^(t x), or K e^(t x) if `k`, t = -1, 0 or 1, by Debye's expansion: nu >= NU0. The flag: false where the exponent has no
/// correct digits
fn ik_debye(nu: f64, x: f64, t: f64, k: bool) -> (X, bool) {
    // h = sqrt(nu^2 + x^2); exponent of I e^(-x): h - x - nu ln((nu + h)/x) = nu b, b < 0
    let (b, h, w) = if nu < x {
        let (s, e) = ratio(nu, x);
        let s = s.scale(pow2(e));
        let rt = s.sqr().addf(1.0).sqrt();
        let half = s.div(rt.addf(1.0));
        (half - ln1p(s + s * half), X::of(x, rt), s.div(rt).sqr())
    } else {
        let (r, e) = ratio(x, nu);
        let rr = r.scale(pow2(e));
        let rt = rr.sqr().addf(1.0).sqrt();
        let l = ln(rt.addf(1.0)) - (d(LN2).mulf(e as f64) + ln(r));
        (rt - rr - l, X::of(nu, rt), rt.sqr().recip())
    };
    // The exponent of I e^(t x) is nu b + (1 + t) x, that of K e^(t x) is -(nu b + (1 - t) x). For huge
    // nu it stays in units of 2^60, as nu b could overflow (|b| < 1500): it is beyond 1e200 also in these, so only its sign matters
    let q = if nu > 1e270 { 1.0 / 1152921504606846976.0 } else { 1.0 };
    let e = times(b, nu * q);
    let c = if k { 1.0 - t } else { 1.0 + t };
    let arg = if c == 0.0 { e } else { e.addf(c * (x * q)) };
    // The error of arg is below 2^-90 |e|. Where that isn't small, arg has no digits, but beyond 2000 its sign alone decides
    // between overflow and underflow (SPEC.md, "Derivations" 5)
    let fine = c == 0.0 || e.0.abs() < PHASE_MAX * q || arg.0.abs() > 2000.0 * q + pow2(-90) * e.0.abs();
    let (ev, od) = debye(h, w);
    if k {
        (h.rsqrt(d(SQRT_PI_2)).mul((-od).addf(ev).addf(1.0)).mul_exp(-arg), fine)
    } else {
        (h.rsqrt(d(SQRT_1_2PI)).mul(od.addf(ev).addf(1.0)).mul_exp(arg), fine)
    }
}

/// (Ai, Ai', Bi, Bi')(z), |z| <= 16.3: Taylor's series at the nearest multiple of 1/4, from y'' = z y
pub fn airy(z: D) -> (D, f64, D, f64) {
    let j = nearest(z.0 * 4.0).clamp(-65.0, 65.0);
    let c = j * 0.25;
    let r = z.addf(-c);
    let t = &AIRY_T[(j + 65.0) as usize];
    let go = |y: D, y1: D| {
        // (a_2 .. a_5 in D: in f64 a_4 r^4 alone, up to z^2 r^4/24 = 2^-8.6 of the value, would leave an error of 2^-60)
        let (y2, y3) = (y.mulf(c * 0.5), (y1.mulf(c) + y).divf(6.0));
        let (y4, y5) = ((y2.mulf(c) + y1).divf(12.0), (y3.mulf(c) + y2).divf(20.0));
        let mut a = [y.0, y1.0, y2.0, y3.0, y4.0, y5.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0];
        for n in 6..18 {
            a[n] = (c * a[n - 2] + a[n - 3]) / (n * (n - 1)) as f64;
        }
        let (mut s, mut p) = (0.0, 0.0);
        for n in (6..18).rev() {
            s = s * r.0 + a[n];
            p = p * r.0 + n as f64 * a[n];
        }
        let v = ((((D(s, 0.0) * r + y5) * r + y4) * r + y3) * r + y2) * r + y1;
        (v * r + y, ((((p * r.0 + 5.0 * a[5]) * r.0 + 4.0 * a[4]) * r.0 + 3.0 * a[3]) * r.0 + 2.0 * a[2]) * r.0 + a[1])
    };
    let ((a, ap), (b, bp)) = (go(d(t[0]), d(t[1])), go(d(t[2]), d(t[3])));
    (a, ap, b, bp)
}

/// J and Y for nu >= NU0; false: the phase is beyond PHASE_MAX, no digits
fn jy_large(nu: f64, x: f64) -> (X, X, bool) {
    if x >= 4.0 * nu {
        // Debye's expansion, the phase from x reduced exactly:
        // xi = sqrt(x^2 - nu^2) - nu acos(nu/x) - pi/4 = x - (nu + 1/2) pi/2 + nu (asin s - s/(1 + sqrt(1 - s^2))), s = nu/x
        let (s, e) = ratio(nu, x);
        let s = s.scale(pow2(e));
        let c = (D::ONE - s.sqr()).sqrt();
        let b = times(atan(s.div(c)) - s.div(c.addf(1.0)), nu);
        if !(b.0 < PHASE_MAX) {
            return (X::ZERO, X::ZERO, false);
        }
        let (q, f) = quarter_turns(x);
        let v = (b * d(TWO_PI_INV) + f).addf(q as f64 - 0.5) + D(-(nu % 4.0), 0.0);
        let (j, y) = wave(X::of(x, c), v, -s.div(c).sqr());
        return (j, y, true);
    }
    let (n, y) = together(nu, x);
    let dn = D(n, 0.0);
    let ratio2 = |a: D, b: D| a.div(dn) * b.div(dn);
    // t2 = |1 - (x/nu)^2|, t^3 s = eta = atanh t - t or t - atan t: 2/3 |zeta|^(3/2)
    let (up, t2) = if x <= nu { (true, ratio2(D::sum(n, -y), D::sum(n, y))) } else { (false, ratio2(D::sum(y, -n), D::sum(y, n))) };
    let t = t2.sqrt();
    let s = if t2.0 < 0.0625 {
        horner(&INV_ODD[1..28], if up { t2 } else { -t2 })
    } else {
        let eta = if up {
            let (r, e) = ratio(x, nu);
            ln(t.addf(1.0)) - (d(LN2).mulf(e as f64) + ln(r)) - t
        } else {
            t_minus_atan(t) // (t < sqrt(15), as x < 4 nu)
        };
        eta.div(t2 * t)
    };
    let phase = times(t2 * t * s, nu);
    if 2.0 * phase.0 >= SING || !phase.0.is_finite() {
        let h = X::of(nu, t);
        let w = t2.recip();
        if !up {
            if !(phase.0 < PHASE_MAX) {
                return (X::ZERO, X::ZERO, false);
            }
            let (j, y) = wave(h, (phase * d(TWO_PI_INV)).addf(-0.5), -w);
            return (j, y, true);
        }
        let (ev, od) = debye(h, w);
        let a = h.rsqrt(d(SQRT_2_PI));
        return (a.mul(od.addf(ev).addf(1.0).scale(0.5)).mul_exp(-phase), a.mul(-(-od).addf(ev).addf(1.0)).mul_exp(phase), true);
    }
    // Olver's expansion, DLMF 10.20.4-5
    let c = s.mulf(1.5).cbrt();
    let ze = t2 * c.sqr();
    let (m, e) = frexp1(nu);
    let (q, r) = (e.div_euclid(3), e.rem_euclid(3));
    let n3 = D(m * pow2(r), 0.0).cbrt(); // (nu^(1/3) = n3 2^q)
    let z = (n3.sqr() * ze).scale(pow2(2 * q));
    let (z, zeta) = if up { (z, ze.0) } else { (-z, -ze.0) };
    let (ai, aip, bi, bip) = airy(z);
    let poly = |c: &[f64]| c.iter().rev().fold(0.0, |a, &b| a * (zeta / 1.9) + b);
    let v = 1.0 / nu;
    let v2 = v * v;
    // (terms below 1e-19 for this nu are left out)
    let mut n = 1;
    let mut w = v2;
    while n < OLVER_B.len() && w > 1e-19 {
        n += 1;
        w *= v2;
    }
    let (mut a, mut b) = (0.0, 0.0);
    for k in (0..n).rev() {
        a = (a + poly(OLVER_A[k])) * v2;
        b = b * v2 + poly(OLVER_B[k]);
    }
    let b = b * v / (n3.0 * pow2(q));
    let pre = c.scale(2.0).sqrt().div(n3);
    let j = ai + D(ai.0 * a + aip * b, 0.0);
    let y = bi + D(bi.0 * a + bip * b, 0.0);
    (X::new(pre * j, -q), X::new(pre * -y, -q), true)
}
/// sqrt(2/(pi h)) (cos xi E + sin xi O, sin xi E - cos xi O), xi = v pi/2, E and O Debye's sums at p^2 = w < 0
fn wave(h: X, v: D, w: D) -> (X, X) {
    let (q, f) = split_quarters(v);
    let (s, c) = sincos_quarter(q, f);
    let (ev, od) = debye(h, w);
    let a = h.rsqrt(d(SQRT_2_PI));
    let e = D::sum(1.0, ev);
    (a.mul(c * e + s * od), a.mul(s * e - c * od))
}

/// Hankel's expansions (DLMF 10.17.1, 10.17.3-4, 10.40.1-2): the sums over the even and the odd k of a_k(nu)/x^k, with
/// the sign (-1)^floor(k/2) if `osc`. nu < NU0 + 1, x >= 25.
fn hankel(nu: f64, x: f64, osc: bool) -> (D, D) {
    let (mut s, mut t) = ([D::ONE, D::ZERO], D::ONE);
    if x > 1e30 {
        return (s[0], s[1].addf((4.0 * nu * nu - 1.0) / 8.0 / x));
    }
    let xi = D(8.0 * x, 0.0).recip();
    for k in 1..=70 {
        let o = (2 * k - 1) as f64;
        let f = D::sum(2.0 * nu, -o) * D::sum(2.0 * nu, o) * xi;
        let old = t.0.abs();
        t = (t * f).divf(k as f64);
        if t.0.abs() < 1e-21 || (o > 2.0 * nu && t.0.abs() >= old) {
            break;
        }
        let i = k & 1;
        s[i] = s[i] + if osc && k & 2 != 0 { -t } else { t };
        if t.0.abs() < if osc { 1e-5 } else { 1e-3 * (s[0].0 - s[1].0).abs() } {
            // (the rest in f64: its error is below 2^-53 times this term. The smallest thing the sums are used for is 1
            // for J and Y and s0 - s1, about e^(-nu^2/2x), for I)
            let (mut u, mut r) = (t.0, [0.0, 0.0]);
            // (I is s0 - s1, about e^(-nu^2/2x) = e^-9 at the least)
            let end = if osc { 1e-21 } else { 1e-21 * (s[0].0 - s[1].0).abs() };
            for k in k + 1..=70 {
                let o = (2 * k - 1) as f64;
                let old = u.abs();
                u *= (2.0 * nu - o) * (2.0 * nu + o) * xi.0 / k as f64;
                if u.abs() < end || (o > 2.0 * nu && u.abs() >= old) {
                    break;
                }
                r[k & 1] += if osc && k & 2 != 0 { -u } else { u };
            }
            return (s[0].addf(r[0]), s[1].addf(r[1]));
        }
    }
    (s[0], s[1])
}
fn jy_hankel(nu: f64, x: f64) -> (X, X) {
    let (p, q) = hankel(nu, x, true);
    let (n, f) = quarter_turns(x);
    let (n, f) = split_quarters(f.addf(n as f64 - 0.5) + D(-nu, 0.0));
    let (s, c) = sincos_quarter(n, f);
    let a = X::of(x, D::ONE).rsqrt(d(SQRT_2_PI));
    (a.mul(p * c - q * s), a.mul(p * s + q * c))
}

/// 1/Gamma(1 + mu), 1/Gamma(1 - mu), and G1, G2 with 1/Gamma(1 -+ mu) = G2 +- mu G1, for |mu| <= 1/2: to 2^-66, or to 2^-102 if `full`
fn gammas(mu: f64, full: bool) -> (D, D, D, D) {
    let m2 = D::prod(mu, mu);
    let (g1, g2) = if full { (horner(&RGAMMA_ODD, m2), horner(&RGAMMA_EVEN, m2)) } else { (horner_split(&RGAMMA_ODD[..13], 5, m2), horner_split(&RGAMMA_EVEN[..13], 5, m2)) };
    let o = g1.mulf(mu);
    (g2 - o, g2 + o, g1, g2)
}
/// (n, mu): nu = n + mu, |mu| <= 1/2, both exact for 0 <= nu < 2^51
fn split(nu: f64) -> (i64, f64) {
    let n = nearest(nu);
    (n as i64, nu - n)
}

/// J (`alt`) or I by the ascending series (DLMF 10.2.2, 10.25.2) for nu < NU0, x <= 35; times e^(-x) if `scaled`
fn series(nu: f64, x: f64, alt: bool, scaled: bool) -> X {
    let hx = x * 0.5;
    let q = if x < 1e-100 { D::ZERO } else { D::prod(hx, if alt { -hx } else { hx }) };
    let (mut s, mut t) = (D::ONE, D::ONE);
    let mut k = 1.0;
    // (terms in D until they are below 2^-10 of the sum and falling by 1/2 or more, then in f64; at most 110 in all: for
    // x <= 35 a term is less than half the one before from k = 25 on)
    while k < 110.0 {
        t = (t * q).div(D::sum(nu, k).mulf(k));
        s = s + t;
        k += 1.0;
        if t.0.abs() < 1e-3 * s.0.abs() && k * (k + nu) > 2.0 * q.0.abs() {
            break;
        }
    }
    let mut u = t.0;
    let mut r = 0.0;
    let small = 1e-20 * s.0.abs();
    while u.abs() > small && k < 110.0 {
        u *= q.0 / (k * (k + nu));
        r += u;
        k += 1.0;
    }
    s = s.addf(r);
    // (x/2)^nu / Gamma(nu + 1)
    let (n, mu) = split(nu);
    let (m, e) = frexp1(x);
    let mut v = X::new(s, 0);
    if mu == 0.0 {
        let mut p = D::ONE;
        for _ in 0..n {
            p = p.mulf(m);
        }
        v = X::new(v.m * p * d(INV_FACT[(n as usize).min(27)]), v.e + n * (e - 1));
    } else {
        let mut g = D::ONE;
        for i in 1..=n {
            g = g * D::sum(mu, i as f64);
        }
        let l = ln(D(m, 0.0)) + d(LN2).mulf((e - 1) as f64);
        v = X::new((v.m * gammas(mu, false).0).div(g), v.e).mul_exp(l.mulf(nu));
    }
    if scaled { v.mul_exp(D(-x, 0.0)) } else { v }
}

/// (Y_mu, Y_(mu+1)) if `y`, else (K_mu, K_(mu+1)), |mu| <= 1/2, from the ascending series of the orders +-mu combined term by
/// term so that nothing is divided by sin pi mu. SPEC.md, "Derivations" 1, defines diff_k and lead_k and proves their
/// recurrences.
fn small_x_pair(mu: f64, x: f64, y: bool) -> (X, X) {
    let (m, e) = frexp1(x);
    let l = -(ln(D(m, 0.0)) + d(LN2).mulf((e - 1) as f64)); // ln(2/x)
    let (rp, rm, g1, g2) = gammas(mu, x > 1.0);
    // cosh s, sinh(s)/s and e^s, s = mu ln(2/x); e^s not as their sum, which cancels for s < 0
    let s = l.mulf(mu);
    let (ch, shs, up) = if s.0.abs() < 0.3 {
        let (mut a, mut b, q) = (D::ZERO, D::ZERO, s.sqr());
        for k in (0..12).rev() {
            a = a * q + d(INV_FACT[2 * k]);
            b = b * q + d(INV_FACT[2 * k + 1]);
        }
        (a, b, a + s * b)
    } else {
        // (to 2^-100: near x = 25 the series loses 2^36 of it)
        let up = expd_full(s);
        let down = up.recip();
        ((up + down).scale(0.5), (up - down).scale(0.5).div(s), up)
    };
    let mut diff = (l * shs * g2 + ch * g1).div(rp * rm); // (1/(rp rm) = Gamma(1 + mu) Gamma(1 - mu))
    let mut lead = up.div(rp).scale(0.5);
    // tan(pi mu/2) sin(pi mu)/(pi mu/2)
    let h = if y && mu != 0.0 { (sincos_small(d(PI_2).mulf(mu)).0.sqr() * d(TWO_PI_INV)).divf(mu).scale(2.0) } else { D::ZERO };
    let hx = 0.5 * x;
    let q = if x < 1e-100 { D::ZERO } else { D::prod(hx, if y { -hx } else { hx }) };
    // the k-th terms of the two sums
    let terms = |k: f64, diff: D, lead: D| {
        if y {
            let g = diff * d(TWO_PI_INV) + h * (lead - diff.mulf(mu));
            (g, lead * d(TWO_PI_INV) - g.mulf(k))
        } else {
            (diff, lead - diff.mulf(k))
        }
    };
    let (mut s0, mut s1) = terms(0.0, diff, lead);
    let mut k = 1.0;
    // In D until what follows is below 2^-10 of the sums and falls by 1/2 or more, then in f64. At most 100 steps in all: for
    // x <= 25 the terms fall by 1/2 or more from k = 19 on. (diff_k changes sign: only with lead_k does it bound the rest)
    while k < 100.0 {
        let (km, kp) = (D::sum(k, -mu), D::sum(k, mu));
        let r = q.div((km * kp).mulf(k));
        diff = (km * diff + lead.scale(2.0)) * r;
        lead = lead * (kp * r);
        let (a, b) = terms(k, diff, lead);
        s0 = s0 + a;
        s1 = s1 + b;
        k += 1.0;
        if k * diff.0.abs() + lead.0.abs() <= 1e-3 * s0.0.abs().min(s1.0.abs()) && k * k > 2.0 * q.0.abs() + 1.0 {
            break;
        }
    }
    let end = 1e-20 * s0.0.abs().min(s1.0.abs());
    let (mut df, mut le, mut t0, mut t1) = (diff.0, lead.0, 0.0, 0.0);
    while k < 100.0 && k * df.abs() + le.abs() > end {
        let r = q.0 / (k * (k - mu) * (k + mu));
        df = ((k - mu) * df + 2.0 * le) * r;
        le *= (k + mu) * r;
        if y {
            let g = TWO_PI_INV.0 * df + h.0 * (le - mu * df);
            t0 += g;
            t1 += TWO_PI_INV.0 * le - k * g;
        } else {
            t0 += df;
            t1 += le - k * df;
        }
        k += 1.0;
    }
    let (s0, s1) = (s0.addf(t0), s1.addf(t1));
    let next = X::new(s1.div(D(m, 0.0)), 1 - e); // times 2/x
    if y { (X::new(-s0, 0), next.neg()) } else { (X::new(s0, 0), next) }
}

/// (K_mu, K_(mu+1)) e^x for |mu| <= 1/2, 6 <= x <= 32: backward recurrence for Tricomi's U with a sum of positive terms.
/// SPEC.md, "Derivations" 2.
fn k_middle(mu: f64, x: f64) -> (X, X) {
    let m2 = D::prod(mu, mu);
    // the sum's n-th term is about e^(x - 2 sqrt(2 x n)): e^-52 at `far`, and e^-20 at `near`, up to where f64 is enough
    let far = ((x + 52.0) * (x + 52.0) / (8.0 * x)) as i32 + 1; // (at most 71)
    let near = ((x + 20.0) * (x + 20.0) / (8.0 * x)) as i32 + 1;
    // c_n = (n + 1/2)^2 - mu^2
    let (mut ratio, mut sum) = (0.0, 1.0);
    for n in (near + 1..=far).rev() {
        let (f, g) = (n as f64 + 0.5, n as f64 - 0.5);
        ratio = 1.0 / (2.0 * (x + n as f64) - (f * f - m2.0) * ratio);
        sum = 1.0 + (g * g - m2.0) / n as f64 * ratio * sum;
    }
    let (mut ratio, mut sum) = (D(ratio, 0.0), D(sum, 0.0));
    for n in (1..=near).rev() {
        let (f, g) = (n as f64 + 0.5, n as f64 - 0.5);
        ratio = (D::sum(x, n as f64).scale(2.0) - (-m2).addf(f * f) * ratio).recip();
        sum = ((-m2).addf(g * g) * ratio * sum).divf(n as f64).addf(1.0);
    }
    let k0 = X::of(x, D::ONE).rsqrt(d(SQRT_PI_2) * sum.recip());
    let step = (D::sum(mu, 0.5) - (-m2).addf(0.25) * ratio).divf(x).addf(1.0);
    (k0, k0.mul(step))
}

/// From the orders mu, mu + 1 to mu + n: c_(k+1) = 2 k/x c_k -+ c_(k-1) (DLMF 10.6.1, 10.29.1), stable upward for Y and K
fn upward(pair: (X, X), mu: f64, n: i64, x: f64, y: bool) -> X {
    let (a, b) = pair;
    if n == 0 {
        return a;
    }
    if n == 1 {
        return b;
    }
    let (m, ex) = frexp1(x);
    let two = D(m, 0.0).recip().scale(2.0);
    let mut e = a.e.max(b.e);
    if a.m.0 == 0.0 {
        e = b.e;
    }
    let (mut p, mut c) = (a.m.scale(pow2(a.e - e)), b.m.scale(pow2(b.e - e)));
    // (each step multiplies by less than 2^7, apart from the power of two kept in e: n <= 25 stays below 2^200)
    for k in 1..n {
        let f = two * D::sum(mu, k as f64) * c;
        let next;
        if ex < 0 {
            let s = pow2(ex);
            next = if y { f - p.scale(s) } else { f + p.scale(s) };
            p = c.scale(s);
            e -= ex;
        } else {
            let f = f.scale(pow2(-ex));
            next = if y { f - p } else { f + p };
            p = c;
        }
        c = next;
    }
    X::new(c, e)
}

/// (J, Y), each only if asked for; the flag: false where no digit could be given
pub fn jy(nu: f64, x: f64, want_j: bool, want_y: bool) -> (X, X, bool) {
    if nu >= NU0 {
        return jy_large(nu, x);
    }
    if x >= hankel_from(nu) {
        let (j, y) = jy_hankel(nu, x);
        return (j, y, true);
    }
    let j = if want_j { series(nu, x, true, false) } else { X::ZERO };
    let y = if want_y {
        let (n, mu) = split(nu);
        let pair = if x >= 25.0 { (jy_hankel(mu, x).1, jy_hankel(mu + 1.0, x).1) } else { small_x_pair(mu, x, true) };
        upward(pair, mu, n, x, true)
    } else {
        X::ZERO
    };
    (j, y, true)
}
/// I, times e^(-x) if `scaled`
pub fn i(nu: f64, x: f64, scaled: bool) -> (X, bool) {
    if nu >= NU0 {
        return ik_debye(nu, x, if scaled { -1.0 } else { 0.0 }, false);
    }
    if x < hankel_i_from(nu) {
        return (series(nu, x, false, scaled), true);
    }
    let (e, o) = hankel(nu, x, false);
    let v = X::of(x, D::ONE).rsqrt(d(SQRT_1_2PI)).mul(e - o);
    (if scaled { v } else { v.mul_exp(D(x, 0.0)) }, true)
}
/// K e^(t x), t = -1, 0 or 1
pub fn k(nu: f64, x: f64, t: f64) -> (X, bool) {
    if nu >= NU0 {
        return ik_debye(nu, x, t, true);
    }
    let (n, mu) = split(nu);
    let (v, done) = if x >= hankel_from(nu) {
        let (e, o) = hankel(nu, x, false);
        (X::of(x, D::ONE).rsqrt(d(SQRT_PI_2)).mul(e + o), 1.0)
    } else if x >= K_MIDDLE {
        (upward(k_middle(mu, x), mu, n, x, false), 1.0)
    } else {
        (upward(small_x_pair(mu, x, false), mu, n, x, false), 0.0)
    };
    // (v has the factor e^(done x). One exponential for all factors: two could each be out of the exponent's range)
    (if t == done { v } else { v.mul_exp(D((t - done) * x, 0.0)) }, true)
}
