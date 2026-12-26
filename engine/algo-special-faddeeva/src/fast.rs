//! The functions in double-double arithmetic with radii (SPEC.md, "Double path"). `x` and `y` are nonnegative here, and every
//! real or imaginary part that vanishes with x or y is formed as x or y times something of ordinary size.
use crate::db::*;
use crate::dd::Dw;
use crate::tables::*;

/// A complex number.
pub type C = (S, S);

/// What `upper` found at x + iy: w(z) and, where it was asked for, t(z) = e^(-z^2) - w(z) = -2i D(z)/sqrt(pi).
pub struct Upper {
    pub w: C,
    pub t: C,
}

const NOTHING: C = (S::NOTHING, S::NOTHING);
/// (pi/2) times a bound: the arc from an axis to z is at most pi/2 times the distance to that axis.
const ARC: f64 = 1.5708;

/// e^(y^2 - x^2) (cos 2xy, sin 2xy), the parts of e^(-z^2) up to the sign of the second; both only "at most e^(y^2 - x^2)" where
/// 2xy is too large for the reduction here.
pub fn gauss(x: S, y: S) -> (S, S, S) {
    let e = exp(y.sub(x).mul(y.add(x)));
    let p = x.mul(y).shl(1);
    let cs = if p.e < 10 { cos_sin(p) } else { cos_sin_large(x, y) };
    match cs {
        Some((c, s)) => (e, c, s),
        None => {
            let any = S { m: Db { m: Dw::ZERO, r: 1.0 }, e: 0 };
            (e, any, any)
        }
    }
}

/// An integer k with e^(-n) <= 2^k, for n = |z|^2 >= 2^10 (1.4426 < 1/log 2; the exponent of n is cut at 30).
fn far(n: S) -> i64 {
    -((1.4426 * pow2(n.e.min(30))) as i64)
}

/// w (and t) at x + iy, x, y >= 0.
pub fn upper(x: S, y: S, want_t: bool) -> Upper {
    let mut u = upper_any(x, y, want_t);
    if y.is_zero() {
        // w(x) = e^(-x^2) + 2i D(x)/sqrt(pi)
        u.w.0 = exp(x.sqr().neg());
        u.t.0 = S::ZERO;
    }
    u
}

fn upper_any(x: S, y: S, want_t: bool) -> Upper {
    let (f1, f2);
    let n = x.sqr().add(y.sqr());
    if n.sign() == 0 {
        if n.is_zero() {
            return Upper { w: (S::d(Db::ONE), S::ZERO), t: (S::ZERO, S::ZERO) };
        }
        return Upper { w: NOTHING, t: NOTHING };
    }
    if n.e < 10 {
        let yd = y.db();
        if yd.m.hi < 9.0 {
            return low(x, y, want_t);
        }
        (f1, f2) = nodes(x.db(), yd, true, EPS_HIGH);
    } else {
        // |z| >= 32: the asymptotic series
        let a = Asym::new(x, y, n);
        let (qa, qb) = a.series(|_| 1.0, 0);
        let g = a.g.mul(S::c(RSQRTPI));
        let r = a.eps1;
        let t = qb.mul(a.g).shl(1);
        f1 = g.mul(qa.add(a.xx.mul(t))).widen(r);
        f2 = g.mul(qa.sub(a.yy.mul(t))).widen(r);
    }
    let (iu, iv) = (y.mul(f1), x.mul(f2));
    // on the real axis Re w = e^(-x^2), which f1 leaves out; for |z| >= 32 it is below 2^far
    let is_far = n.e >= 10;
    let w = (if is_far { iu.widen(S::d(Db::ONE).shl(far(n))) } else { iu }, iv);
    let t = if !want_t {
        NOTHING
    } else if is_far && y.sub(S::d(Db::ONE)).sign() < 0 {
        // Re (e^(-z^2)) = 0 + y (at most 2|z| e^(1 - |z|^2 + 1) pi/2): SPEC.md
        let tiny = S::d(Db::ONE).shl(far(n) + n.e / 2 + 7);
        (iu.widen(tiny.mul(y)).neg(), iv.widen(tiny.mul(x)).neg())
    } else {
        let (e, c, s) = gauss(x, y);
        (e.mul(c).sub(w.0), e.mul(s).add(iv).neg())
    };
    Upper { w, t }
}

/// (f1, f2) with (2h/pi) sum e^(-t^2) i z/(z^2 - t^2) = y f1 + i x f2 over the nodes t = (k + 1/2) h (`mid`) or k h.
/// With S = x^2 + y^2, d = (x - t)(x + t) + y^2 = S - t^2 and |z^2 - t^2|^2 = d^2 + 4 t^2 y^2 the terms are (d + 2 t^2) and d over it.
pub fn nodes(x: Db, y: Db, mid: bool, eps: f64) -> (S, S) {
    let (table, first): (&[Dw], f64) = if mid { (&MID, 0.5) } else { (&TRAP, 1.0) };
    let (xm, y2) = (x.m, y.m.mul(y.m));
    let (mut f1, mut f2) = (Dw::ZERO, Dw::ZERO);
    if !mid {
        // the node 0: i h/(pi z)
        f1 = H_PI.div(xm.mul(xm).add(y2));
        f2 = f1;
    }
    for (k, &c) in table[..DOUBLED].iter().enumerate() {
        // t = (91/512) j with j < 50, and 4 t^2: both exact
        let t = (k as f64 + first) * H;
        let d = xm.add_f64(-t).mul(xm.add_f64(t)).add(y2);
        let q = c.div(d.mul(d).add(y2.mul_f64(4.0 * t * t)));
        f1 = f1.add(q.mul(d.add_f64(2.0 * t * t)));
        f2 = f2.add(q.mul(d));
    }
    // t > 4.9: weights below 2^-34, for which doubles are enough
    let (mut g1, mut g2) = (0.0, 0.0);
    for (k, &c) in table.iter().enumerate().skip(DOUBLED) {
        let t = (k as f64 + first) * H;
        let d = xm.add_f64(-t).hi * xm.add_f64(t).hi + y2.hi;
        let q = c.hi / (d * d + 4.0 * t * t * y2.hi);
        g1 += q * (d + 2.0 * t * t);
        g2 += q * d;
    }
    // every term of f1 is positive and bounds that of f2; SPEC.md, "Rounding", has the 160 u^2 (here 256), the 35 u (64) and the
    // factor 68 (128) for the radii of x and y
    let r = f1.hi * (3.2e-30 + 128.0 * (x.r + y.r)) * 1.001 + g1 * (7.2e-15 + 128.0 * (x.r + y.r)) + eps;
    let f = |f: Dw, g: f64| S::d(Db { m: f, r: 0.0 }.add_f(g).widen(r));
    (f(f1, g1), f(f2, g2))
}

/// Number of nodes summed in double-double.
const DOUBLED: usize = 14;

/// 0 <= y <= 9, |z| < 32: the rule with the pole term.
fn low(x: S, y: S, want_t: bool) -> Upper {
    let xd = x.db();
    let mut center = (xd.m.hi / H).round();
    let mid = xd.add_f(-center * H).m.hi.abs() <= H / 4.0;
    if !mid {
        center = (xd.m.hi / H).floor() + 0.5;
    }
    // r = x minus the point half way between two nodes, |r| <= h/4
    let r = if center == 0.0 { x } else { S::d(xd.add_f(-center * H)) };
    let (f1, f2) = nodes(xd, y.db(), mid, EPS_LOW);
    let (iu, iv) = (y.mul(f1), x.mul(f2));
    let Some((cp, sp)) = cos_sin(r.mul(S::c(TWO_PI_H))) else { return Upper { w: NOTHING, t: NOTHING } };
    let k = exp(y.mul(S::c(TWO_PI_H)).neg());
    let (e, c, s) = gauss(x, y);
    // 2 e^(-z^2)/(1 + e^(-i p)/K), p = 2 pi r/h, K = e^(-2 pi y/h): over D = K^2 + 2 K cos p + 1
    let den = k.sqr().add(k.mul(cp).shl(1)).add(S::d(Db::ONE));
    let kc = k.add(cp);
    let g = e.div(den);
    let gk = g.mul(k).shl(1);
    let w = (gk.mul(c.mul(kc).add(s.mul(sp))).add(iu), gk.mul(c.mul(sp).sub(s.mul(kc))).add(iv));
    if !want_t {
        return Upper { w, t: NOTHING };
    }
    // e^(-z^2) minus the pole term: e^(-z^2) (1 - K^2 - 2 i K sin p)/D
    let m = one_minus_exp_neg(y.mul(S::c(FOUR_PI_H)));
    let ks = k.mul(sp).shl(1);
    let t = (g.mul(c.mul(m).sub(s.mul(ks))).sub(iu), g.mul(s.mul(m).add(c.mul(ks))).add(iv).neg());
    Upper { w, t }
}

/// The asymptotic series for |z| >= 32: v = 1/z^2 = a + i b, b = -2 x y/|z|^4.
struct Asym {
    x: S,
    y: S,
    /// 1/|z|^2, x^2/|z|^2, y^2/|z|^2
    g: S,
    xx: S,
    yy: S,
    /// a and b^2
    a: S,
    b2: S,
    terms: usize,
    /// (pi/2) sup |R'| and (pi/2) sup |R''|
    eps1: S,
    eps2: S,
}

impl Asym {
    fn new(x: S, y: S, n: S) -> Asym {
        let g = S::d(Db::ONE).div(n);
        let (xx, yy) = (x.sqr().mul(g), y.sqr().mul(g));
        let a = x.sub(y).mul(x.add(y)).mul(g.sqr()); // (exactly 0 for x = y)
        let b2 = xx.mul(yy).mul(g.sqr()).shl(2);
        // |R_n| <= 7.39 sqrt(n + 1) (1/2)_n |z|^(-2n) 2 (64/63)^(2n) on the disc of radius 1/2 about z
        let (doublings, terms, k) = if n.e < 20 { (4, 18, 7.39 * 4.36 * 8.46e14 * 2.0 * 1.763) } else { (3, 8, 7.39 * 3.0 * 7918.1 * 2.0 * 1.0157) };
        let mut p = g; // (1/|z|^2)^terms
        for _ in 0..doublings {
            p = p.sqr();
        }
        if terms == 18 {
            p = p.mul(g.sqr());
        }
        let b = |j: f64| p.mul(S::d(Db::f(ARC * j * k)));
        Asym { x, y, g, xx, yy, a, b2, terms, eps1: b(2.0), eps2: b(8.0) }
    }
    /// (A, B) with A + i b B = sum over m of f(m + from) (1/2)_(m + from) v^m
    fn series(&self, f: impl Fn(usize) -> f64, from: usize) -> (S, S) {
        let c = |m: usize| Db::c(POCH[m]).mul_f(f(m));
        let (a, b2) = (self.a.db(), self.b2.db());
        let mut p = c(self.terms - 1);
        let mut q = Db::f(0.0);
        for m in (from..self.terms - 1).rev() {
            (p, q) = (p.mul(a).sub(b2.mul(q)).add(c(m)), q.mul(a).add(p));
        }
        (S::d(p), S::d(q))
    }
    /// 1/z^2 times the sum: its real part, and the imaginary part over -x y
    fn times_v(&self, (p, q): C) -> C {
        (self.a.mul(p).sub(self.b2.mul(q)), p.add(self.a.mul(q)).mul(self.g.sqr()).shl(1))
    }
}

/// (eps1, eps2) at x + iy, for the tests.
#[cfg(test)]
pub fn asymptotic_bounds(x: S, y: S) -> (S, S) {
    let a = Asym::new(x, y, x.sqr().add(y.sqr()));
    (a.eps1, a.eps2)
}

/// w'(z) for |z| >= 32, x, y >= 0.
fn deriv_far(x: S, y: S, n: S) -> C {
    let a = Asym::new(x, y, n);
    let (re, im) = a.times_v(a.series(|m| (2 * m + 1) as f64, 0));
    // w' = -(1/sqrt(pi)) i v sum: real part b(..)/sqrt(pi) = -x y im/sqrt(pi); Re w'(x) = -2 x e^(-x^2)
    let small = if a.x.sub(a.y).sign() < 0 { a.x } else { a.y };
    let k = S::c(RSQRTPI);
    let u = x.mul(y).mul(im).mul(k).neg().widen(small.mul(a.eps2));
    (if x.is_zero() { u } else { u.widen(S::d(Db::ONE).shl(far(n) + n.e / 2 + 3)) }, re.mul(k).neg().widen(a.eps1))
}

/// Re (w + z w') = -Re w''/2, x, y >= 0.
pub fn heat(x: S, y: S) -> S {
    let n = x.sqr().add(y.sqr());
    if y.is_zero() {
        return exp(n.neg()).mul(S::d(Db::ONE).sub(n.shl(1)));
    }
    if n.e < 10 || n.sign() == 0 {
        let w = upper(x, y, false).w;
        let d = deriv_near(x, y, w);
        return w.0.add(x.mul(d.0)).sub(y.mul(d.1));
    }
    let a = Asym::new(x, y, n);
    // w + z w' = -(i/(sqrt(pi) z)) sum of 2m (1/2)_m v^m
    let (re, im) = a.times_v(a.series(|m| (2 * m) as f64, 1));
    // Re = -y (re - x^2 im/... ): (y + i x)(re - i x y im)/|z|^2 has the real part y (re + x^2 im)/|z|^2
    let e = a.eps1.shl(1).add(x.add(y).mul(a.eps2)); // (|z| <= x + y)
    let v = re.add(x.sqr().mul(im)).mul(a.g).mul(S::c(RSQRTPI)).widen(e);
    y.mul(v).neg().widen(S::d(Db::ONE).shl(far(n) + n.e + 3))
}

/// w' = -2 z w + 2i/sqrt(pi)
fn deriv_near(x: S, y: S, w: C) -> C {
    (x.mul(w.0).sub(y.mul(w.1)).shl(1).neg(), S::c(TWO_RSQRTPI).sub(x.mul(w.1).add(y.mul(w.0)).shl(1)))
}

/// w'(x + iy), x >= 0, any y.
pub fn deriv(x: S, y: S, below: bool) -> C {
    let mut d = deriv_any(x, y, below);
    if y.is_zero() {
        d.0 = x.mul(exp(x.sqr().neg())).shl(1).neg();
    }
    d
}

fn deriv_any(x: S, y: S, below: bool) -> C {
    let n = x.sqr().add(y.sqr());
    if n.e < 10 || n.sign() == 0 {
        let w = w(x, y, below);
        return deriv_near(x, if below { y.neg() } else { y }, w);
    }
    let d = deriv_far(x, y, n);
    if !below {
        return d;
    }
    // w'(z) = -4 z e^(-z^2) + w'(-z), -z = -conj(x + iy), w'(-conj v) = -conj w'(v), z = x - iy, e^(-z^2) = e (c + i s)
    let (e, c, s) = gauss(x, y);
    let (p, q) = (x.mul(c).add(y.mul(s)), x.mul(s).sub(y.mul(c)));
    let f = e.shl(2).neg();
    (f.mul(p).sub(d.0), f.mul(q).add(d.1))
}

/// w(x + iy) or, `below`, w(x - iy) = 2 e^(-z^2) - conj w(x + iy); x, y >= 0.
pub fn w(x: S, y: S, below: bool) -> C {
    let (u, v) = upper(x, y, false).w;
    if !below {
        return (u, v);
    }
    let (e, c, s) = gauss(x, y);
    let e = e.shl(1);
    (e.mul(c).sub(u), e.mul(s).add(v))
}

/// erfc(x + iy), x, y >= 0: e^(-z^2) conj w(y + ix).
fn erfc_right(x: S, y: S) -> C {
    let (u, v) = upper(y, x, false).w;
    let (e, c, s) = gauss(x, y);
    (e.mul(c.mul(u).sub(s.mul(v))), e.mul(c.mul(v).add(s.mul(u))).neg())
}

/// erf(x + iy), x, y >= 0.
pub fn erf(x: S, y: S) -> C {
    let one = S::d(Db::ONE);
    if x.sub(y).mul(x.add(y)).sub(one).sign() > 0 || x.db().m.hi > 8.0 || x.e > 400 {
        // |erfc| < 1/2 or so
        let (a, b) = erfc_right(x, y);
        return (one.sub(a), b.neg());
    }
    // e^(-z^2) conj t(y + ix)
    let (a, b) = upper(y, x, true).t;
    let (e, c, s) = gauss(x, y);
    (e.mul(c.mul(a).sub(s.mul(b))), e.mul(c.mul(b).add(s.mul(a))).neg())
}

/// erfc(x + iy), or, `left`, erfc(-x + iy); x, y >= 0.
pub fn erfc(x: S, y: S, left: bool) -> C {
    let (a, b) = erfc_right(x, y);
    // erfc(-x + iy) = 2 - erfc(x - iy) = 2 - conj erfc(x + iy)
    if left { (S::d(Db::f(2.0)).sub(a), b) } else { (a, b) }
}

/// Dawson's integral, x, y >= 0: D = (i sqrt(pi)/2) t.
pub fn dawson(x: S, y: S) -> C {
    let (a, b) = upper(x, y, true).t;
    let k = S::c(SQRTPI_2);
    (b.mul(k).neg(), a.mul(k))
}

/// Fresnel's C(x) and S(x), x >= 0 a double.
pub fn fresnel(xf: f64) -> C {
    let x = S::f(xf);
    if xf <= 1.0 {
        let x4 = x.sqr().sqr().db();
        // the first terms left out are below (pi/2)^36/36! < 2^-114 and alternate
        let c = horner(&FRES_C, x4).widen(1e-34);
        let s = horner(&FRES_S, x4).widen(1e-34);
        return (x.mul(S::d(c)), x.mul(x.sqr()).mul(S::d(s)));
    }
    let half = S::d(Db::f(0.5));
    let any = S { m: Db { m: Dw::ZERO, r: 1.0 }, e: 0 };
    let (c, s) = if xf >= 1e60 {
        (any, any) // (they are multiplied by |w| < 1e-60)
    } else {
        // x^2 mod 4 exactly: each half of the exact square by itself
        let p = Dw::from_product(xf, xf);
        let t = S::d(Db::f(p.hi % 4.0)).add(S::d(Db::f(p.lo % 4.0)));
        cos_sin(t.mul(S::c(PIO2))).unwrap_or((any, any))
    };
    let v = x.mul(S::c(SQRTPI_2));
    let (a, b) = upper(v, v, false).w;
    // g = e^(i pi x^2/2) w((1 + i) sqrt(pi) x/2), C + i S = (1 + i)/2 (1 - g)
    let (g, h) = (c.mul(a).sub(s.mul(b)), c.mul(b).add(s.mul(a)));
    (half.sub(g.sub(h).shl(-1)), half.sub(g.add(h).shl(-1)))
}
