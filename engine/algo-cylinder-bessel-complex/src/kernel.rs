//! J_nu(Z) and H1_nu(Z) for nu >= 0 and Z = X + iY in the closed first quadrant, not 0, times exp(i al X - be Y).
//! The regions and what bounds the error in each are in SPEC.md, "Method". u = -iZ = Y - iX, so that
//! J_nu(Z) = i^nu I_nu(u) and H1_nu(Z) = (2/(pi i)) i^-nu K_nu(u) (DLMF 10.27.6, 10.27.8), Re u >= 0.
use crate::complex::*;
use crate::elem::*;
use crate::tables::*;

/// Orders from here on go by Debye's and Olver's expansions
pub const NU0: f64 = 25.0;
/// Debye's expansion is used where 2 |nu theta|, the distance to the turning point's saddle, is at least this
const SING: f64 = 78.0;
/// K by the ascending series below this value of |u| + Re u (it loses the exponential of it), by the backward recurrence from there on
const K_SERIES: f64 = 14.0;
/// Hankel's expansion for |Z| from here on (nu < NU0)
fn hankel_from(nu: f64) -> f64 {
    25.0 + nu * nu / 125.0
}

/// m i^(tag nu): the values keep the power of i that is known exactly
#[derive(Clone, Copy, Debug)]
pub struct Tagged {
    pub v: Xy,
    pub tag: i32,
}
impl Tagged {
    pub const ZERO: Tagged = Tagged { v: Xy::ZERO, tag: 0 };
    /// The same number with another tag
    fn to(self, nu: f64, tag: i32) -> Tagged {
        if tag == self.tag { self } else { Tagged { v: self.v.mul(power_of_i(nu, self.tag - tag, 0)), tag } }
    }
}
/// i^(a nu + b), exact where it is a power of i; nu >= 0
pub fn power_of_i(nu: f64, a: i32, b: i32) -> C {
    turn(D::prod(nu % 4.0, a as f64).addf(b as f64))
}

/// The argument and the factor exp(i al X - be Y)
#[derive(Clone, Copy)]
pub struct At {
    pub x: f64,
    pub y: f64,
    pub al: i32,
    pub be: i32,
}
impl At {
    /// The exponent of e^(i p Z) and the factor together: the real part, and the imaginary one in quarter turns
    fn wave(&self, p: i32) -> (D, D) {
        let k = (p + self.be) as f64;
        // (an infinity here is one of the exponents that exp() takes as too large)
        let re = D(-k * self.y, 0.0);
        let k = p + self.al;
        if k == 0 {
            return (re, D::ZERO);
        }
        let (q, f) = quarter_turns(self.x);
        (re, f.mulf(k as f64).addf((q * k as i64) as f64))
    }
}

/// The pair (J, H1), what is not asked for being 0; nu <= 2^44
pub fn pair(nu: f64, at: &At, want_j: bool, want_h: bool) -> (Tagged, Tagged) {
    // (on the imaginary axis I and K come out real: every number there has an imaginary part that is exactly 0)
    let real = at.y == 0.0;
    // (on the real axis H1 = J + iY with J, Y real: J is the real part, also where it is far below Y)
    let want_j = want_j || want_h && real && at.al == 0;
    let (mut j, mut h) = if nu >= NU0 { large(nu, at, want_j, want_h) } else { small(nu, at, want_j, want_h) };
    if real && at.al == 0 {
        j = j.to(nu, 0);
        j.v.im = X::ZERO;
        if want_h {
            h = h.to(nu, 0);
            h.v.re = j.v.re;
        }
    }
    (j, h)
}

fn small(nu: f64, at: &At, want_j: bool, want_h: bool) -> (Tagged, Tagged) {
    let z = Cx::of(at.x, at.y);
    // (|Z| as a double, infinite or 0 where it is out of range)
    let r = if z.e > 1000 { f64::INFINITY } else { z.m.norm().sqrt().0 * pow2(z.e) };
    if r >= hankel_from(nu) {
        return hankel(nu, z, at, want_j, want_h);
    }
    let j = if want_j { series(nu, at) } else { Tagged::ZERO };
    if !want_h {
        return (j, Tagged::ZERO);
    }
    let n = nearest(nu);
    let mu = nu - n;
    // K_mu, K_(mu+1) times e^(done u), or H1's tagged mantissas
    let u = Cx { m: c(z.m.im, -z.m.re), e: z.e };
    let (a, b, done) = if r >= 25.0 {
        let k = |m: f64| {
            let (e, o) = hankel_sums(m, u);
            u.rsqrt().mul((e + o).by(d(SQRT_PI_2)))
        };
        (k(mu), k(mu + 1.0), 1)
    } else if r + at.y < K_SERIES {
        let (a, b) = series_pair(mu, at, u);
        (a, b, 0)
    } else {
        let (a, b) = middle(mu, u.get(), r + at.y);
        (a, b, 1)
    };
    let k = upward(a, b, mu, n as i64, u);
    // H1 = -i (2/pi) i^-nu K, and K = (its mantissa) e^(-done u) = .. e^(i done Z)
    let (re, q) = at.wave(done);
    (j, Tagged { v: k.mul(c(D::ZERO, -d(TWO_PI_INV))).wave(re, q).xy(), tag: -1 })
}

/// 1/Gamma(1 + mu), 1/Gamma(1 - mu), and G1, G2 with 1/Gamma(1 -+ mu) = G2 +- mu G1, |mu| <= 1/2
fn gammas(mu: f64) -> (D, D, D, D) {
    let m2 = D::prod(mu, mu);
    let (g1, g2) = (horner(&RGAMMA_ODD, m2), horner(&RGAMMA_EVEN, m2));
    let o = g1.mulf(mu);
    (g2 - o, g2 + o, g1, g2)
}

/// -Z^2/4 = u^2/4, |Z| < 60 (0 where it is below 1e-200)
fn minus_quarter_square(at: &At) -> C {
    if at.x.max(at.y) < 1e-100 {
        return C::ZERO;
    }
    // (Y - X)(Y + X), -2XY
    c((D::sum(at.y, -at.x) * D::sum(at.y, at.x)).scale(0.25), D::prod(at.x, at.y).scale(-0.5))
}

/// J by the ascending series, DLMF 10.2.2
fn series(nu: f64, at: &At) -> Tagged {
    let q = minus_quarter_square(at);
    let (mut s, mut t, mut k) = (C::ONE, C::ONE, 1.0);
    // In D until a term is below 2^-10 of the sum and the terms fall by 1/2 or more, then in f64: at most 120 terms, as |q| < 230
    while k < 120.0 {
        t = (t * q).by(D::sum(nu, k).mulf(k).recip());
        s = s + t;
        k += 1.0;
        if t.top() < 1e-3 * s.top() && k * (k + nu) > 2.9 * q.top() {
            break;
        }
    }
    let (mut u, mut r, w) = (t.lead(), F(0.0, 0.0), q.lead());
    let end = 1e-21 * s.top();
    while u.top() > end && k < 120.0 {
        u = u.mul(w).by(1.0 / (k * (k + nu)));
        r = r.add(u);
        k += 1.0;
    }
    s = s + r.dd();
    // (Z/2)^nu/Gamma(nu + 1)
    let n = nearest(nu);
    let mu = nu - n;
    let mut g = D::ONE;
    for i in 1..=n as i64 {
        g = g * D::sum(mu, i as f64);
    }
    let (l, a, turned) = polar(at.x, at.y);
    let (re, ph) = at.wave(0);
    let a = quarters(a.mulf(nu));
    let v = Cx::new(s.by(gammas(mu).0.div(g)), 0).wave(l.mulf(nu) + re, ph + if turned { -a } else { a });
    Tagged { v: v.xy(), tag: turned as i32 }
}

/// (K_mu, K_(mu+1))(u), |mu| <= 1/2, by the ascending series of the orders +-mu combined term by term: SPEC.md, "Derivations" 1
fn series_pair(mu: f64, at: &At, u: Cx) -> (Cx, Cx) {
    let (rp, rm, g1, g2) = gammas(mu);
    // L = ln(2/u) = -ln|Z/2| + i (pi/2 - the angle of Z)
    let (l, a, turned) = polar(at.x, at.y);
    let l = c(-l, if turned { a } else { d(PI_2) - a });
    let s = l.byf(mu);
    // cosh s, sinh(s)/s and e^s
    let (ch, shs, up) = if s.top() < 0.3 {
        let (mut a, mut b, q) = (C::ZERO, C::ZERO, s * s);
        for k in (0..13).rev() {
            a = a * q;
            a.re = a.re + d(INV_FACT[2 * k]);
            b = b * q;
            b.re = b.re + d(INV_FACT[2 * k + 1]);
        }
        (a, b, a + s * b)
    } else {
        // (|Re s| < 375, |Im s| < 0.79)
        let (sn, cs) = sincos_full(s.im);
        let g = expd_full(s.re);
        let up = c(cs, sn).by(g);
        let down = c(cs, -sn).by(g.recip());
        ((up + down).scale(0.5), (up - down).scale(0.5) * s.recip(), up)
    };
    let mut diff = (l * shs.by(g2) + ch.by(g1)).by((rp * rm).recip());
    let mut lead = up.by(rp.recip()).scale(0.5);
    let q = minus_quarter_square(at);
    let (mut s0, mut s1, mut k) = (diff, lead, 1.0);
    // (|q| <= 49: the terms fall by 1/2 or more from k = 12 on; at most 100)
    while k < 100.0 {
        let (km, kp) = (D::sum(k, -mu), D::sum(k, mu));
        let r = q.by((km * kp).mulf(k).recip());
        diff = (diff.by(km) + lead.scale(2.0)) * r;
        lead = lead * r.by(kp);
        s0 = s0 + diff;
        s1 = s1 + (lead - diff.byf(k));
        k += 1.0;
        if k * diff.top() + lead.top() <= 1e-3 * s0.top().min(s1.top()) && k * k > 2.9 * q.top() + 1.0 {
            break;
        }
    }
    let end = 1e-21 * s0.top().min(s1.top());
    let (mut df, mut le, w) = (diff.lead(), lead.lead(), q.lead());
    let (mut t0, mut t1) = (F(0.0, 0.0), F(0.0, 0.0));
    while k < 100.0 && k * df.top() + le.top() > end {
        let r = w.by(1.0 / (k * (k - mu) * (k + mu)));
        df = df.by(k - mu).add(le.by(2.0)).mul(r);
        le = le.mul(r).by(k + mu);
        t0 = t0.add(df);
        t1 = t1.add(le.add(df.by(-k)));
        k += 1.0;
    }
    let two = Cx { m: C::ONE, e: 1 };
    (Cx::new(s0 + t0.dd(), 0), Cx::new(s1 + t1.dd(), 0).mulx(u.recip()).mulx(two))
}

/// (K_mu, K_(mu+1))(u) e^u for |mu| <= 1/2, by backward recurrence for Tricomi's U and its normalising sum: SPEC.md, "Derivations" 2.
/// w = |u| + Re u >= K_SERIES, |u| < 25
fn middle(mu: f64, u: C, w: f64) -> (Cx, Cx) {
    let m2 = D::prod(mu, mu);
    // the n-th term is about exp(Re u - 2 Re sqrt(2 u n)) of the sum, and (Re sqrt(2 u))^2 = |u| + Re u: e^-52 at `far`, e^-22 at `near`
    let x = u.re.0;
    let at = |b: f64| ((x + b) * (x + b) / (4.0 * w)) as i32 + 2; // (at most 64)
    let (far, near) = (at(52.0), at(22.0));
    let uf = u.lead();
    let (mut r, mut s) = (F(0.0, 0.0), F(1.0, 0.0));
    for n in (near + 1..=far).rev() {
        let (f, g) = (n as f64 + 0.5, n as f64 - 0.5);
        r = F(uf.0 + n as f64, uf.1).by(2.0).add(r.by(m2.0 - f * f)).recip();
        s = r.mul(s).by((g * g - m2.0) / n as f64).add(F(1.0, 0.0));
    }
    let (mut r, mut s) = (r.dd(), s.dd());
    for n in (1..=near).rev() {
        let (f, g) = (n as f64 + 0.5, n as f64 - 0.5);
        r = (u.plus(n as f64).scale(2.0) - r.by((-m2).addf(f * f))).recip();
        s = (r * s).by((-m2).addf(g * g).divf(n as f64)).plus(1.0);
    }
    let k0 = Cx::new(u, 0).rsqrt().mul(s.recip().by(d(SQRT_PI_2)));
    let mut step = -r.by((-m2).addf(0.25));
    step.re = step.re + D::sum(mu, 0.5);
    (k0, k0.mul((step * u.recip()).plus(1.0)))
}

/// From the orders mu, mu + 1 to mu + n: K_(k+1) = (2k/u) K_k + K_(k-1) (DLMF 10.29.1), n <= 25
fn upward(a: Cx, b: Cx, mu: f64, n: i64, u: Cx) -> Cx {
    let (mut p, mut q) = (a, b);
    if n == 0 {
        return a;
    }
    let two = u.recip().mulx(Cx { m: C::ONE, e: 1 });
    for k in 1..n {
        let next = two.mulx(q).mul(c(D::sum(mu, k as f64), D::ZERO)).add(p);
        p = q;
        q = next;
    }
    q
}

/// Hankel's sums (DLMF 10.40.1-2) over the even and the odd k of a_k(nu)/u^k, |u| >= 25
fn hankel_sums(nu: f64, u: Cx) -> (C, C) {
    let (mut s, mut t) = ([C::ONE, C::ZERO], C::ONE);
    let xi = u.recip().get().scale(0.125);
    let mut k = 1usize;
    // (in D down to this size of a term. The difference of the two sums is about e^(-nu^2/2|u|), at least e^-10, and for nu <= 8 e^-1.3)
    let floor = if nu > 8.0 { 1e-8 } else { 1e-4 };
    while k <= 70 {
        let o = (2 * k - 1) as f64;
        let old = t.top();
        t = (t * xi).by((D::sum(2.0 * nu, -o) * D::sum(2.0 * nu, o)).divf(k as f64));
        if o > 2.0 * nu && t.top() >= old {
            return (s[0], s[1]);
        }
        s[k & 1] = s[k & 1] + t;
        k += 1;
        if t.top() < floor {
            break;
        }
    }
    let (mut u, mut r, w) = (t.lead(), [F(0.0, 0.0); 2], xi.lead());
    while k <= 70 && u.top() > 1e-26 {
        let o = (2 * k - 1) as f64;
        let old = u.top();
        u = u.mul(w).by((2.0 * nu - o) * (2.0 * nu + o) / k as f64);
        if o > 2.0 * nu && u.top() >= old {
            break;
        }
        r[k & 1] = r[k & 1].add(u);
        k += 1;
    }
    (s[0] + r[0].dd(), s[1] + r[1].dd())
}
/// (a, t) with sqrt(2/(pi Z)) e^(-pi i/4) = a i^-t: from Z, t = 1/2, or, nearer to the imaginary axis, from u = -iZ, t = 1. So a value
/// that is real on an axis has an imaginary part next to it that vanishes there, without the rounding of a turn by pi/4
fn amplitude(z: Cx, at: &At) -> (Cx, f64) {
    let (v, t) = if at.y > at.x { (Cx { m: c(z.m.im, -z.m.re), e: z.e }, 1.0) } else { (z, 0.5) };
    (v.rsqrt().mul(c(d(SQRT_2_PI), D::ZERO)), t)
}
/// DLMF 10.17.5-6
fn hankel(nu: f64, z: Cx, at: &At, want_j: bool, want_h: bool) -> (Tagged, Tagged) {
    let u = Cx { m: c(z.m.im, -z.m.re), e: z.e };
    let (e, o) = hankel_sums(nu, u);
    let (amp, turn) = amplitude(z, at);
    let (w1, q1) = at.wave(1);
    let h = Tagged { v: amp.mul(e + o).wave(w1, q1.addf(-turn)).xy(), tag: -1 };
    if !want_j {
        return (Tagged::ZERO, h);
    }
    let (w2, q2) = at.wave(-1);
    let g = Tagged { v: amp.mul((e - o).scale(0.5)).wave(w2, q2.addf(1.0 - turn)).xy(), tag: 1 };
    (half_sum(nu, g, h, at), if want_h { h } else { Tagged::ZERO })
}
/// J = H1/2 + (H2/2), the second given. On the imaginary axis, the Stokes line, H1 is left out (J is real or imaginary there but for the
/// tag). Next to it H1/2 is there at once: a jump by |K_nu(R)|/(pi I_nu(R)) of J, at most 2^-57.9 (nu -> 25, R = 30), 2^-72 for nu = 0
fn half_sum(nu: f64, g: Tagged, h: Tagged, at: &At) -> Tagged {
    if at.x == 0.0 {
        return g;
    }
    let h = h.to(nu, 0);
    Tagged { v: g.to(nu, 0).v.add(h.v.mul(c(D(0.5, 0.0), D::ZERO))), tag: 0 }
}

/// sum over the even and the odd k of U_k(p)/nu^k = t^k u_k(w), t = p/nu, w = p^2 (DLMF 10.41.10-11), without the 1 of k = 0
fn debye(t: C, w: C) -> (C, C) {
    // (the first term in D; the others are below 2^-9)
    let mut first = w.by(d(DEBYE1.1));
    first.re = first.re + d(DEBYE1.0);
    let first = first * t;
    let (tf, wf) = (t.lead(), w.lead());
    let (mut s, mut tk, mut i, mut last) = ([F(0.0, 0.0); 2], tf, 3, 1.0);
    for k in 2..=20usize {
        tk = tk.mul(tf);
        let a = &DEBYE[i..i + k + 1];
        i += k + 1;
        let mut u = F(0.0, 0.0);
        for &q in a.iter().rev() {
            u = u.mul(wf);
            u.0 += q;
        }
        let v = u.mul(tk);
        s[k & 1] = s[k & 1].add(v);
        // (two in a row: one alone can be next to a zero of u_k)
        let m = v.top();
        if m < 1e-21 && last < 1e-21 {
            break;
        }
        last = m;
    }
    (s[0].dd(), first + s[1].dd())
}

/// nu >= NU0
fn large(nu: f64, at: &At, want_j: bool, want_h: bool) -> (Tagged, Tagged) {
    let z = Cx::of(at.x, at.y);
    if at.x.max(at.y) >= 4.0 * nu {
        // Debye's expansion with Z apart: H1 ~ sqrt(2/(pi Z r)) exp(i (Z - nu pi/2 - pi/4 + nu a)), a = asin s - s/(1 + r),
        // s = nu/Z, r = sqrt(1 - s^2) (DLMF 10.17.5 at its leading terms, 10.41.4 for all: SPEC.md, "Derivations" 3)
        let s = z.recip().mulx(Cx::new(c(D(nu, 0.0), D::ZERO), 0)).get();
        let r = (c(D::ONE, D::ZERO) - s.sqr()).sqrt(false);
        let l = (r + s.times_i()).ln();
        let v = s * r.plus(1.0).recip();
        let a = c(l.im - v.re, -l.re - v.im).byf(nu);
        let zr = z.mul(r);
        // p/nu = i/(Z r), p^2 = -(s/r)^2
        let t = zr.recip().get().times_i();
        let w = -(s * r.recip()).sqr();
        let (ev, od) = debye(t, w);
        let (amp, turn) = amplitude(z, at);
        let amp = amp.mulx(Cx::new(r, 0).rsqrt());
        let (re, ph) = (-a.im, quarters(a.re));
        let (w1, q1) = at.wave(1);
        let h = if want_h || want_j { Tagged { v: amp.mul((ev - od).plus(1.0)).wave(re + w1, (ph + q1).addf(-turn)).xy(), tag: -1 } } else { Tagged::ZERO };
        if !want_j {
            return (Tagged::ZERO, h);
        }
        let (w2, q2) = at.wave(-1);
        let g = Tagged { v: amp.mul((ev + od).plus(1.0).scale(0.5)).wave(w2 - re, (q2 - ph).addf(1.0 - turn)).xy(), tag: 1 };
        return (half_sum(nu, g, h, at), h);
    }
    // w = 1 - (Z/nu)^2, tau = sqrt(w), theta = tau - atanh(tau): J ~ e^(nu theta), H1 ~ e^(-nu theta)
    let w = c(D::sum(nu, -at.x), D(-at.y, 0.0)) * c(D::sum(nu, at.x), D(at.y, 0.0));
    let w = c(w.re.divf(nu).divf(nu), w.im.divf(nu).divf(nu));
    let tau = w.sqrt(true);
    // atanh(tau) = ln((1 + tau)/(Z/nu))
    let l = tau.plus(1.0).ln();
    let (lz, angle, turned) = polar(at.x, at.y);
    let lz = lz + d(LN2) - ln(D(nu, 0.0));
    let re = tau.re - (l.re - lz);
    let im = tau.im - l.im;
    // (the angle of Z is `angle`, or pi/2 - `angle`; nu pi/2 goes into the tag)
    let part = if turned { im - angle } else { im + angle };
    let full = c(re, if turned { part + d(PI_2) } else { part });
    let nt = 2.0 * nu * full.norm().sqrt().0;
    let (w0, q0) = at.wave(0);
    if nt >= SING {
        let ti = tau.recip();
        let (ev, od) = debye(c(ti.re.divf(nu), ti.im.divf(nu)), w.recip());
        let amp = Cx::new(tau.byf(nu), 0).rsqrt().mul(c(d(SQRT_2_PI), D::ZERO));
        let tag = turned as i32;
        let (re, ph) = (re.mulf(nu), quarters(part.mulf(nu)));
        // beyond the line where nu theta is real J has half of H1 as well (SPEC.md, "Derivations" 4). There |Z| > nu
        let both = full.im.0 < 0.0;
        let h = if want_h || want_j && both { Tagged { v: amp.mul((ev - od).plus(1.0)).wave(w0 - re, (q0 - ph).addf(-1.0)).xy(), tag: -tag } } else { Tagged::ZERO };
        if !want_j {
            return (Tagged::ZERO, h);
        }
        let g = Tagged { v: amp.mul((ev + od).plus(1.0).scale(0.5)).wave(w0 + re, q0 + ph).xy(), tag };
        return (if both { half_sum(nu, g, h, at) } else { g }, h);
    }
    // Olver's expansion, DLMF 10.20.4, 10.20.6. g = (atanh(tau) - tau)/tau^3 = sum tau^(2k)/(2k + 3)
    let g = if w.top() < 0.0625 {
        let mut s = C::ZERO;
        for k in (1..32).rev() {
            s = s * w;
            s.re = s.re + d(INV_ODD[k]);
        }
        s
    } else {
        -(full * (tau * w).recip())
    };
    let cr = g.byf(1.5).cbrt();
    let zeta = w * cr.sqr();
    let (m, e) = frexp1(nu);
    let (q, r) = (e.div_euclid(3), e.rem_euclid(3));
    let n3 = D(m * pow2(r), 0.0).cbrt(); // (nu^(1/3) = n3 2^q)
    let arg = zeta.by(n3.sqr()).scale(pow2(2 * q));
    // the sums over k, first by powers of s = zeta/1.8: their coefficients are real
    let v2 = 1.0 / nu / nu;
    let (mut ak, mut bk, mut p) = ([0.0; 100], [0.0; 100], 1.0);
    for (k, b) in OLVER_B.iter().enumerate() {
        for (o, &x) in bk.iter_mut().zip(b.iter()) {
            *o += x * p;
        }
        p *= v2;
        if let Some(a) = OLVER_A.get(k) {
            for (o, &x) in ak.iter_mut().zip(a.iter()) {
                *o += x * p;
            }
        }
        // (|A_k|, |B_k| < 1e5 for k <= 9 and |zeta| <= 1.8)
        if p < 1e-27 {
            break;
        }
    }
    let s = zeta.lead().by(1.0 / 1.8);
    let sa = s.top() * 1.4142135623730951;
    // (the powers beyond which a term is below 1e-22)
    let (mut n, mut pw) = (1, sa);
    while n < 97 && pw > 1e-21 {
        n += 1;
        pw *= sa;
    }
    let poly = |t: &[f64; 100]| {
        let mut o = F(0.0, 0.0);
        for &x in t[..n].iter().rev() {
            o = o.mul(s);
            o.0 += x;
        }
        o
    };
    let sum_a = poly(&ak);
    let sum_b = poly(&bk).by(1.0 / (nu * n3.0 * pow2(q)));
    let pre = Cx::new(cr.scale(2.0).sqrt(false).by(n3.recip()), -q);
    let value = |z: C, turn: C| {
        let (a, ap) = airy(z);
        a + (a.lead().mul(sum_a)).add(ap.lead().mul(turn.lead()).mul(sum_b)).dd()
    };
    let j = if want_j { Tagged { v: pre.mul(value(arg, C::ONE)).wave(w0, q0).xy(), tag: 0 } } else { Tagged::ZERO };
    let h = if want_h {
        let half = D(0.5, 0.0);
        let om = c(-half, d(SQRT_3_4)); // e^(2 pi i/3); 2 e^(-pi i/3) = 1 - i sqrt 3
        Tagged { v: pre.mul(value(arg * om, om) * c(half, -d(SQRT_3_4)).scale(2.0)).wave(w0, q0).xy(), tag: 0 }
    } else {
        Tagged::ZERO
    };
    (j, h)
}

/// (Ai, Ai')(z), |z| <= 15.6: Taylor's series at the nearest Gaussian integer, from y'' = z y
pub fn airy(z: C) -> (C, C) {
    let low = z.im.0 < 0.0;
    let z = if low { z.conj() } else { z };
    let (a, b) = (nearest(z.re.0).clamp(-16.0, 16.0), nearest(z.im.0).clamp(0.0, 16.0));
    let r = c(z.re.addf(-a), z.im.addf(-b));
    let t = &AIRY_T[(33.0 * b + a + 16.0) as usize];
    let (y0, y1) = (c(d(t[0]), d(t[1])), c(d(t[2]), d(t[3])));
    // (n + 1)(n + 2) y_(n+2) = z0 y_n + y_(n-1), the first 12 in D; |r| <= 0.71, and y_n r^n/y_0 is at most about (|z0|^(1/2) |r|)^n/n!
    const ND: usize = 12;
    let mut y = [C::ZERO; ND];
    (y[0], y[1]) = (y0, y1);
    let by_node = |v: C| c(v.re.mulf(a) - v.im.mulf(b), v.re.mulf(b) + v.im.mulf(a));
    for n in 2..ND {
        let mut v = by_node(y[n - 2]);
        if n > 2 {
            v = v + y[n - 3];
        }
        let k = (n * (n - 1)) as f64;
        y[n] = c(v.re.divf(k), v.im.divf(k));
    }
    const N: usize = 38;
    let mut f = [F(0.0, 0.0); N];
    for n in 0..ND {
        f[n] = y[n].lead();
    }
    for n in ND..N {
        f[n] = f[n - 2].mul(F(a, b)).add(f[n - 3]).by(1.0 / (n * (n - 1)) as f64);
    }
    let rf = r.lead();
    let (mut s, mut p) = (F(0.0, 0.0), F(0.0, 0.0));
    for n in (ND..N).rev() {
        s = s.mul(rf).add(f[n]);
        p = p.mul(rf).add(f[n].by(n as f64));
    }
    let mut v = s.dd();
    for n in (0..ND).rev() {
        v = v * r + y[n];
    }
    // (Ai' is wanted to 2^-50 only)
    let mut p = p.dd();
    for n in (1..ND).rev() {
        p = p * r + y[n].byf(n as f64);
    }
    if low { (v.conj(), p.conj()) } else { (v, p) }
}
