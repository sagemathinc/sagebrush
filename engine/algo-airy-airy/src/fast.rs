//! The double path: Ai, Ai', Bi, Bi' as double-double midpoints with proved radii (SPEC.md, "Double path"). z is always in the
//! upper half plane here; the lower one is its mirror image (lib.rs).
use crate::db::{cos_sin, exp, poly, pow2, Cx, Db, Num, C, S};
use crate::dd::Dw;
use crate::tables::*;

/// Ai, Ai', Bi, Bi' at one point.
pub type Four<T> = [T; 4];

/// From here on (|z|) the asymptotic expansions are used.
pub const FAR: f64 = 12.0;
/// Below, the Maclaurin series alone is enough.
pub const NEAR: f64 = 5.5;
/// `near_axis` is for |y| max(1, sqrt|x|) up to this.
pub const THIN: f64 = 0.00390625; // 2^-8
/// The largest discretisation error of the trapezoidal rule, absolute, for G and G1 (scripts/trap_bound.py), and the terms left out.
const TRAP: f64 = 7e-26;
/// Terms of the Maclaurin series below this are left out.
const SMALL: f64 = 1e-37;
/// x sqrt(3) and the like are only used where either choice is right.
const TAN75: f64 = 3.73;
const TAN15: f64 = 0.268;

/// An upper and a lower estimate for |z| in f64 (within 2^-40), for finite values.
pub fn size(x: f64, y: f64) -> f64 {
    x.hypot(y)
}

/// cos(k pi/6) + i sin(k pi/6)
fn unit(k: i32) -> C {
    let c = |k: i32| {
        let (k, s) = match k.rem_euclid(12) {
            k @ 0..=3 => (k, false),
            k @ 4..=6 => (6 - k, true),
            k @ 7..=9 => (k - 6, true),
            k => (12 - k, false),
        };
        let v = match k {
            0 => S::d(Db::ONE),
            1 => S::c(SQRT3_2),
            2 => S::d(Db::ONE).shl(-1),
            _ => return S::ZERO,
        };
        if s { v.neg() } else { v }
    };
    Cx::new(c(k), c(k - 3))
}

/// e^z; nothing known where Im z is 2^42 or more.
fn cexp(z: C) -> C {
    let m = exp(z.re);
    if z.im.is_zero() {
        return Cx::real(m);
    }
    match cos_sin(z.im) {
        Some((c, s)) => Cx::new(c, s).scale(m),
        None => Cx::new(S::NOTHING, S::NOTHING),
    }
}

/// sqrt(z) for z in the closed upper half plane, each part with a small relative error.
fn csqrt(z: C) -> C {
    if z.im.is_zero() {
        // (a real number of unknown sign: either part may be anything)
        if z.re.sign() == 0 && !z.re.is_zero() {
            return Cx::new(S::NOTHING, S::NOTHING);
        }
        return if z.re.sign() < 0 { Cx::new(S::ZERO, z.re.neg().sqrt()) } else { Cx::real(z.re.sqrt()) };
    }
    let r = z.re.sqr().add(z.im.sqr()).sqrt();
    let neg = z.re.m.m.hi < 0.0;
    let a = r.add(if neg { z.re.neg() } else { z.re }).shl(-1).sqrt();
    let b = z.im.div(a).shl(-1);
    if neg { Cx::new(b, a) } else { Cx::new(a, b) }
}

/// 1/z
fn recip(z: C) -> C {
    if z.im.is_zero() {
        return Cx::real(S::d(Db::ONE).div(z.re));
    }
    let n = z.re.sqr().add(z.im.sqr());
    Cx::new(z.re.div(n), z.im.div(n).neg())
}

/// How many terms of the Maclaurin series are taken for |z|^3 <= r3, and a bound for what each of the six series (in w = z^3/1024)
/// leaves out, once the terms are below `small`. The coefficients of g' are the largest of all.
fn terms(r3: f64, small: f64) -> (usize, f64) {
    let (rho, mut t) = (r3 * (1.0 + 1e-12), 1.0f64);
    for k in 1..MF.len() - 1 {
        let q = rho / ((3 * k) * (3 * k - 2)) as f64;
        t *= q;
        // the next quotients are smaller: the terms from k on add up to at most 2 t. (f_k <= g'_k as well, SPEC.md)
        if q < 0.5 && t < small {
            return (k, 2.5 * t);
        }
    }
    (MF.len(), f64::INFINITY)
}

/// The two solutions with f(0) = 1, f'(0) = 0 and g(0) = 0, g'(0) = 1, combined to Ai, Ai', Bi, Bi'.
fn maclaurin(z: Cx<Db>, r: f64) -> Four<C> {
    let z2 = z.mul(z);
    let w = z2.mul(z);
    let w = Cx::new(w.re.shl(-10), w.im.shl(-10));
    let (n, tail) = terms(r * r * r, SMALL);
    let real = w.im.is_zero();
    let sum = |a: &[Dw]| {
        let s = poly(a, n, w);
        Cx::new(s.re.widen(tail), if real { s.im } else { s.im.widen(tail) })
    };
    let (f, g) = (sum(&MF), sum(&MG).mul(z));
    let (fp, gp) = (sum(&MFP).mul(z2), sum(&MGP));
    let mix = |f: Cx<Db>, g: Cx<Db>| {
        let (a, b) = (f.scale(Db::c(C1)), g.scale(Db::c(C2)));
        (a.add(b.neg()).c(), a.add(b).scale(Db::c(SQRT3)).c())
    };
    let ((ai, bi), (aip, bip)) = (mix(f, g), mix(fp, gp));
    [ai, aip, bi, bip]
}

/// G(sigma) = 1/(2 pi) int exp(-sigma t^2 + i t^3/3) dt = e^zeta Ai(sigma^2) and G1 = e^zeta Ai'(sigma^2) by the trapezoidal rule;
/// for sigma^2 in the sector |arg| <= 75.1 degrees, NEAR <= |sigma^2| <= FAR.
fn trapezoid(sigma: C) -> (C, C) {
    let s = Cx::<Db>::from_c(sigma);
    // (a lock: outside the region of the proof there is no answer; tan(75.1/2 degrees) = 0.7687)
    let (p, q) = (s.re.m.hi, s.im.m.hi);
    if !(q.abs() <= 0.7687 * p && (5.49..=12.01).contains(&(p * p + q * q))) {
        return (Cx::new(S::NOTHING, S::NOTHING), Cx::new(S::NOTHING, S::NOTHING));
    }
    let real = s.im.is_zero();
    // e^(-sigma t^2) at t = k/8 by two recurrences, from (k+1)^2 - k^2 = 2k + 1
    let q = Cx::<Db>::from_c(cexp(Cx::new(sigma.re.neg().shl(-6), sigma.im.neg().shl(-6))));
    let q2 = q.mul(q);
    let (mut e, mut step) = (q, q.mul(q2));
    let mut a = Cx::real(Db::ONE.shl(-1));
    let mut b = Cx::<Db>::ZERO;
    let mut left = 0.0;
    for k in 1..NC.len() {
        a = a.add(e.scale(Db::c(NC[k])));
        b = b.add(e.scale(Db::c(NS[k])));
        let t = k as f64 / 8.0;
        let size = (-s.re.m.hi * t * t).exp();
        // what follows is below 2 (1 + t) e^(-Re sigma t^2) (h/pi)/(1 - q^(2k+1)); it is counted as if h/pi were 1
        left = 4.0 * (1.0 + t) * size;
        if left < 1e-25 {
            break;
        }
        e = e.mul(step);
        step = step.mul(q2);
    }
    let h = Db::c(H_PI);
    let bound = left + TRAP;
    let end = |v: Cx<Db>| Cx::new(v.re.widen(bound), if real { v.im } else { v.im.widen(bound) }).c();
    (end(a.scale(h)), end(s.mul(a).add(b).scale(h).neg()))
}

/// The same by the asymptotic expansions (DLMF 9.7.5, 9.7.6): `q` = sqrt(sigma), `r` = 1/zeta, `big` <= |zeta| (at least 27.7); |arg sigma^2| <= 2 pi/3.
/// `thin`: y/x where the argument is x + iy with 0 < y < x, else None.
fn asymptotic<T: Num>(q: C, r: C, big: f64, thin: Option<S>) -> (C, C) {
    // (a lock: |arg q| <= pi/6 + 1e-7, a quarter of the sector 2 pi/3 of the proof)
    let size = |s: S| if s.is_zero() { 0.0 } else { s.m.m.hi.abs() * pow2((s.e - q.re.e).clamp(-1000, 1000)) };
    if !(size(q.im) <= 0.5773504 * size(q.re)) {
        return (Cx::new(S::NOTHING, S::NOTHING), Cx::new(S::NOTHING, S::NOTHING));
    }
    // the first term left out, times the factor of DLMF 9.7.17
    let (mut n, mut t) = (0usize, 1.0f64);
    let bound = loop {
        n += 1;
        t *= ((6 * n - 5) * (6 * n - 1)) as f64 / (72.0 * n as f64) / big;
        // (factor: chi(x) < sqrt(pi (x/2 + 1)); and a term for |arg| beyond 2 pi/3 by a rounding error; |v_n| <= 1.4 u_n)
        let m = n as f64;
        let factor = 1.4 * (1.02 * (6.2832 * (m + 1.0)).sqrt() + (3.1416 * (m / 2.0 + 1.1)).sqrt() + 1.0);
        let next = ((6 * n + 1) * (6 * n + 5)) as f64 / (72.0 * (m + 1.0)) / big;
        if t * factor < 1e-30 || next > 0.95 || n + 1 == U.len() {
            break t * factor * 1.0001;
        }
    };
    let x = Cx::<T>::from_c(r);
    // next to the positive axis the error of the imaginary part is smaller (SPEC.md, "Small imaginary parts")
    let b = S::f(bound);
    let k = S::f(10.0 * n as f64);
    let m = match thin {
        Some(t) if t.mul(k).sub(S::d(Db::ONE)).sign() < 0 => b.mul(t.mul(k)),
        _ => b,
    };
    let end = |s: Cx<T>| Cx::new(s.re.widen(b), if s.im.is_zero() { s.im } else { s.im.widen(m) }).c();
    let (u, v) = (end(poly(&U, n, x)), end(poly(&V, n, x)));
    let k = S::c(RSQRTPI_2);
    (u.mul(recip(q)).scale(k), v.mul(q).scale(k.neg()))
}

/// sqrt z, its square root, zeta = (2/3) z^(3/2)
struct Point {
    z: C,
    s: C,
    zeta: C,
}
impl Point {
    fn new(z: C) -> Point {
        let s = csqrt(z);
        Point { z, s, zeta: z.mul(s).scale(S::c(TWO_THIRDS)) }
    }
}
/// a lower bound for |zeta| in f64, held at 1e300
fn below(zeta: C) -> f64 {
    let f = |s: S| if s.is_zero() { 0.0 } else if s.e > 996 { 1e300 } else { s.m.m.hi.abs() * pow2(s.e) };
    f(zeta.re).hypot(f(zeta.im)).min(1e300) * (1.0 - 1e-9)
}

fn far(q: C, r: C, big: f64, thin: Option<S>) -> (C, C) {
    // (Db holds parts from 2^-400 on; S any)
    let small = |s: S| !s.is_zero() && s.e < -300;
    if small(r.re) || small(r.im) { asymptotic::<S>(q, r, big, thin) } else { asymptotic::<Db>(q, r, big, thin) }
}

/// p e^(-zeta) + m e^(zeta), times e^k: the form in which every value outside the Maclaurin range comes.
#[derive(Clone, Copy)]
struct Two {
    p: C,
    m: C,
}
/// What the values are multiplied by.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Scale {
    None,
    /// e^zeta for Ai, Ai' and e^(-|Re zeta|) for Bi, Bi'
    Exp,
}

fn is_zero(c: C) -> bool {
    c.re.is_zero() && c.im.is_zero()
}

impl Two {
    fn ai(self, zeta: C, scale: Scale) -> C {
        let mut v = Cx::ZERO;
        if !is_zero(self.p) {
            v = if scale == Scale::Exp { self.p } else { self.p.mul(cexp(zeta.neg())) };
        }
        if !is_zero(self.m) {
            let e = if scale == Scale::Exp { zeta.scale(S::f(2.0)) } else { zeta };
            v = v.add(self.m.mul(cexp(e)));
        }
        v
    }
    fn bi(self, zeta: C, scale: Scale) -> C {
        let part = |c: C, z: C| {
            if is_zero(c) {
                return Cx::ZERO;
            }
            let mut e = z;
            if scale == Scale::Exp {
                // Re z - |Re z|; the last line encloses it where the sign isn't certain
                e.re = match z.re.sign() {
                    -1 => z.re.shl(1),
                    1 => S::ZERO,
                    _ => z.re.add(if z.re.m.m.hi > 0.0 { z.re.neg() } else { z.re }),
                };
            }
            c.mul(cexp(e))
        };
        part(self.p, zeta.neg()).add(part(self.m, zeta))
    }
}

/// Values without a scale, multiplied by it.
fn scaled(v: Four<C>, zeta: C, scale: Scale) -> Four<C> {
    if scale == Scale::None {
        return v;
    }
    let a = cexp(zeta);
    let m = zeta.re;
    let b = exp(if m.m.m.hi > 0.0 { m.neg() } else { m });
    [v[0].mul(a), v[1].mul(a), v[2].scale(b), v[3].scale(b)]
}

/// Which of A0 = Ai(z), A- = Ai(z e^(-2 pi i/3)), A+ = Ai(z e^(2 pi i/3)) give Ai and Bi.
fn connect(a0: Option<(C, C)>, minus: Option<(C, C)>, plus: Option<(C, C)>) -> Four<Two> {
    let z = (Cx::ZERO, Cx::ZERO);
    let m = minus.unwrap_or(z);
    match (a0, plus) {
        // Ai = e^(-zeta) G0; Bi = i Ai + 2 e^(-pi i/6) A-, Bi' = i Ai' + 2 e^(-5 pi i/6) A-'
        (Some(a), _) => [
            Two { p: a.0, m: Cx::ZERO },
            Two { p: a.1, m: Cx::ZERO },
            Two { p: a.0.i(), m: m.0.mul(unit(-1)).scale(S::f(2.0)) },
            Two { p: a.1.i(), m: m.1.mul(unit(-5)).scale(S::f(2.0)) },
        ],
        // Ai = e^(pi i/3) A- + e^(-pi i/3) A+ and Bi = e^(-pi i/6) A- + e^(pi i/6) A+ (DLMF 9.2.10, 9.2.14), differentiated
        (None, p) => {
            let p = p.unwrap_or(z);
            [
                Two { p: p.0.mul(unit(-2)), m: m.0.mul(unit(2)) },
                Two { p: p.1.mul(unit(2)), m: m.1.mul(unit(-2)) },
                Two { p: p.0.mul(unit(1)), m: m.0.mul(unit(-1)) },
                Two { p: p.1.mul(unit(5)), m: m.1.mul(unit(-5)) },
            ]
        }
    }
}

/// e^(-pi i k/12), k = 1, 2, 4: for the square root of sigma
fn twelfth(k: i32) -> C {
    if k == 1 { Cx::new(S::c(COS_12), S::c(SIN_12).neg()) } else { unit(-k / 2) }
}

/// Everything at z = x + iy, y > 0, |z| >= FAR.
fn outer(p: &Point, scale: Scale, x: f64, y: f64) -> Four<C> {
    let q = csqrt(p.s);
    let r = recip(p.zeta);
    let big = below(p.zeta);
    // |arg z| <= 2 pi/3 up to rounding, else beyond it up to rounding
    let first = x >= 0.0 || y >= -x * 1.7320508075688772;
    let thin = if x > 0.0 && y < x { Some(p.z.im.div(p.z.re)) } else { None };
    let minus = Some(far(q.mul(twelfth(2)), r.neg(), big, None));
    let t = if first {
        connect(Some(far(q, r, big, thin)), minus, None)
    } else {
        connect(None, minus, Some(far(q.mul(twelfth(4)), r, big, None)))
    };
    [t[0].ai(p.zeta, scale), t[1].ai(p.zeta, scale), t[2].bi(p.zeta, scale), t[3].bi(p.zeta, scale)]
}

/// Everything at z = x + iy, y >= 2^-9 or so, for |z| < FAR.
fn inner(p: &Point, scale: Scale, x: f64, y: f64) -> Four<C> {
    let r = size(x, y);
    let z = Cx::<Db>::from_c(p.z);
    if r < NEAR {
        return scaled(maclaurin(z, r * (1.0 + 1e-12)), p.zeta, scale);
    }
    // arg z <= 75 degrees: Ai(z); arg z in [45, 75] or >= 165 degrees: A- (and A+) as well
    let a0 = x > 0.0 && y <= x * TAN75;
    let minus = a0 && y >= x || x < 0.0 && y <= -x * TAN15;
    let s = p.s;
    if !a0 && !minus {
        return scaled(maclaurin(z, r * (1.0 + 1e-12)), p.zeta, scale);
    }
    let t = if a0 {
        connect(Some(trapezoid(s)), if minus { Some(trapezoid(s.mul(unit(-2)))) } else { None }, None)
    } else {
        connect(None, Some(trapezoid(s.mul(unit(-2)))), Some(trapezoid(s.mul(unit(-4)))))
    };
    let (ai, aip) = (t[0].ai(p.zeta, scale), t[1].ai(p.zeta, scale));
    if minus {
        return [ai, aip, t[2].bi(p.zeta, scale), t[3].bi(p.zeta, scale)];
    }
    let v = scaled(maclaurin(z, r * (1.0 + 1e-12)), p.zeta, scale);
    [ai, aip, v[2], v[3]]
}

/// Ai, Ai', Bi, Bi' at a real x, which may have a radius (for the zeros) below 2^-40 of itself. `Exp`: only for x >= 0.
pub fn real(x: S, scale: Scale) -> Four<S> {
    let f = |s: S| if s.is_zero() { 0.0 } else if s.e > 996 { 1e300 } else { s.m.m.hi.abs() * pow2(s.e) };
    let a = f(x);
    let neg = x.m.m.hi < 0.0;
    let re = |v: Four<C>| v.map(|c| c.re);
    if a < NEAR {
        let v = maclaurin(Cx::real(x.db()), a * (1.0 + 1e-9));
        return re(if scale == Scale::None { v } else { scaled(v, Point::new(Cx::real(x)).zeta, scale) });
    }
    if !neg {
        let p = Point::new(Cx::real(x));
        let (g, b, bp);
        if a < FAR {
            g = trapezoid(p.s);
            let v = scaled(maclaurin(Cx::real(x.db()), a * (1.0 + 1e-9)), p.zeta, scale);
            (b, bp) = (v[2], v[3]);
        } else {
            let (q, r, big) = (csqrt(p.s), recip(p.zeta), below(p.zeta));
            g = far(q, r, big, None);
            // Bi = Re (2 e^(-pi i/6) A-), where sqrt(sigma) = q e^(-pi i/6): the two units cancel (and make -1 for Bi')
            let m = far(q, r.neg(), big, None);
            let e = |c: C| if scale == Scale::Exp { c } else { c.scale(exp(p.zeta.re)) };
            (b, bp) = (e(m.0).scale(S::f(2.0)), e(m.1).scale(S::f(-2.0)));
        }
        let e = |c: C| if scale == Scale::Exp { c } else { c.scale(exp(p.zeta.re.neg())) };
        return re([e(g.0), e(g.1), b, bp]);
    }
    // x < 0: A- = Ai(|x| e^(pi i/3)) and A+ is its conjugate; zeta = -i t
    let x = x.neg();
    let s = x.sqrt();
    let t = x.mul(s).mul(S::c(TWO_THIRDS));
    let g = if a < FAR {
        trapezoid(Cx::new(s.mul(S::c(SQRT3_2)), s.shl(-1)))
    } else {
        let q = twelfth(1).conj().scale(s.sqrt());
        // -1/zeta = 1/(i t) = -i/t
        let r = Cx::new(S::ZERO, S::d(Db::ONE).div(t).neg());
        far(q, r, below(Cx::real(t)), None)
    };
    let e = cexp(Cx::new(S::ZERO, t.neg()));
    let two = |g: C, k: i32| { let u = g.mul(unit(k)); u.re.mul(e.re).sub(u.im.mul(e.im)).shl(1) };
    [two(g.0, 2), two(g.1, -2), two(g.0, -1), two(g.1, -5)]
}

/// f(x + iy) and f'(x + iy) from f(x) and f'(x), for a solution of f'' = x f and |y| max(1, sqrt|x|) <= THIN (SPEC.md, "Next to the axis").
fn off_axis(f: S, fp: S, x: S, y: S, mu: S) -> (C, C) {
    // f(x + d) = sum a_n d^n, (n + 2)(n + 1) a_(n+2) = x a_n + a_(n-1)
    let mut a = [f, fp, x.mul(f).shl(-1), S::ZERO, S::ZERO, S::ZERO, S::ZERO, S::ZERO, S::ZERO, S::ZERO, S::ZERO, S::ZERO];
    let inv = |n: usize| S::d(Db::ONE).div(S::f(((n + 1) * (n + 2)) as f64));
    for n in 1..10 {
        a[n + 2] = x.mul(a[n]).add(a[n - 1]).mul(inv(n));
    }
    let y2 = y.sqr().neg();
    // sum over n = i, i + 2, ... of c_n (-y^2)^((n - i)/2)
    let sum = |c: &[S], i: usize| {
        let mut s = S::ZERO;
        let mut n = i + 2 * ((c.len() - 1 - i) / 2);
        loop {
            s = s.mul(y2).add(c[n]);
            if n == i {
                return s;
            }
            n -= 2;
        }
    };
    let mut d = [S::ZERO; 11];
    for n in 0..11 {
        d[n] = a[n + 1].mul(S::f((n + 1) as f64));
    }
    // |a_n| <= 1.3e-5 mu^n b for n >= 11, b = max(|f|, |f'|/mu); the powers of t = |y| mu from 12 (f, real part), 13 (imaginary part)
    // and for f' from 11 on
    let t = y.mul(mu);
    let size = |s: S| S { m: Db { m: Dw::from_f64(s.m.m.hi.abs() + s.m.r), r: 0.0 }, e: s.e };
    let b = size(f).add(size(fp).div(mu));
    let t2 = t.sqr();
    let t4 = t2.sqr();
    let t8 = t4.sqr();
    let w = b.mul(S::f(1.4e-5));
    let (r12, r10) = (w.mul(t8.mul(t4)), w.mul(S::f(13.0)).mul(mu).mul(t8.mul(t2)));
    let v = Cx::new(sum(&a, 0).widen(r12), y.mul(sum(&a, 1)).widen(r12.mul(t)));
    let dv = Cx::new(sum(&d, 0).widen(r10.mul(t2)), y.mul(sum(&d, 1)).widen(r10.mul(t)));
    (v, dv)
}

/// Everything at z = x + iy with 0 < y max(1, sqrt|x|) <= THIN.
fn near_axis(p: &Point, scale: Scale, x: f64) -> Four<C> {
    let (xs, y) = (p.z.re, p.z.im);
    let mu = if x.abs() > 1.0 { S::f(x.abs()).sqrt() } else { S::d(Db::ONE) };
    if x < FAR {
        let v = real(xs, Scale::None);
        let (a, ap) = off_axis(v[0], v[1], xs, y, mu);
        let (b, bp) = off_axis(v[2], v[3], xs, y, mu);
        return scaled([a, ap, b, bp], p.zeta, scale);
    }
    // Ai from the expansion itself, whose parts keep their relative accuracy
    let (q, r, big) = (csqrt(p.s), recip(p.zeta), below(p.zeta));
    let g = far(q, r, big, Some(y.div(xs)));
    let e = |g: C| if scale == Scale::Exp { g } else { g.mul(cexp(p.zeta.neg())) };
    let v = real(xs, scale);
    let (mut b, mut bp) = off_axis(v[2], v[3], xs, y, mu);
    if scale == Scale::Exp {
        // zeta(x) - Re zeta(z) = (y^2/(4 sqrt x)) (1 - h^2/16 + ...), h = y/x: the binomial series of (1 + i h)^(3/2)
        let h2 = y.div(xs).sqr();
        let d = y.sqr().div(mu).shl(-2);
        let c = S::d(Db::ONE).sub(h2.shl(-4)).widen(h2.sqr());
        let k = exp(d.mul(c));
        (b, bp) = (b.scale(k), bp.scale(k));
    }
    [e(g.0), e(g.1), b, bp]
}

/// Ai, Ai', Bi, Bi' at x + iy, y > 0, both finite.
pub fn all(x: f64, y: f64, scale: Scale) -> Four<C> {
    let p = Point::new(Cx::new(S::f(x), S::f(y)));
    if y * x.abs().sqrt().max(1.0) <= THIN {
        near_axis(&p, scale, x)
    } else if size(x, y) >= FAR {
        outer(&p, scale, x, y)
    } else {
        inner(&p, scale, x, y)
    }
}

/// e^(-i t) (a, b), t = (2/3) |x|^(3/2), x < 0: the four parts
pub fn turn(x: S, v: [S; 2]) -> [S; 4] {
    let x = x.neg();
    let e = cexp(Cx::new(S::ZERO, x.mul(x.sqrt()).mul(S::c(TWO_THIRDS)).neg()));
    [v[0].mul(e.re), v[0].mul(e.im), v[1].mul(e.re), v[1].mul(e.im)]
}

/// How many terms of the expansions of Hi(-x) (`neg`) and Gi(x) are taken for 1/x^3 <= c, and the bound for what they and their
/// derivatives leave out.
fn scorer_terms(neg: bool, c: f64) -> (usize, f64) {
    let (mut n, mut t) = (0usize, 1.0f64);
    loop {
        t *= ((3 * n + 1) * (3 * n + 2)) as f64 * c;
        n += 1;
        let grow = if neg { 1.0 } else { 1.1548f64.powi(3 * n as i32 + 2) };
        let e = t * (3 * n + 1) as f64 * grow * 1.0001;
        if e < 1e-32 || n + 1 == SC.len() || ((3 * n + 1) * (3 * n + 2)) as f64 * c > 0.6 {
            return (n, e);
        }
    }
}

/// int_0^x Ai and int_0^x Bi for x != 0
pub fn integrals(x: S) -> [S; 2] {
    let f = |s: S| if s.e > 996 { 1e300 } else { s.m.m.hi.abs() * pow2(s.e) };
    let a = f(x);
    let neg = x.m.m.hi < 0.0;
    let near = |a: f64| {
        let d = x.db();
        let z2 = d.mul(d);
        // (from 12 on only int Bi is wanted, which is above 9e10)
        let (n, tail) = terms(a * a * a * (1.0 + 1e-9), if a < FAR { SMALL } else { 1e-26 });
        let w = Cx::real(z2.mul(d).shl(-10));
        // (x and x^2 as S, so that small x keep their accuracy)
        let sum = |c: &[Dw]| S::d(poly(c, n, w).re.widen(tail));
        let (p, q) = (x.mul(sum(&MFI)).mul(S::c(C1)), x.sqr().mul(sum(&MGI)).mul(S::c(C2)));
        [p.sub(q), p.add(q).mul(S::c(SQRT3))]
    };
    if a < FAR {
        return near(a);
    }
    // the expansions of pi |x| Hi(x), x < 0, or pi x Gi(x), and of the derivatives (SPEC.md, "Integrals")
    let y = if neg { x.neg() } else { x };
    let c = S::d(Db::ONE).div(y.sqr().mul(y));
    let cu = if c.e < -900 { 1e-270 } else { c.m.m.hi * pow2(c.e) * (1.0 + 1e-9) };
    let (n, e) = scorer_terms(neg, cu);
    let (mut h, mut d) = (S::ZERO, S::ZERO);
    let w = if neg { c.neg() } else { c };
    for k in (0..n).rev() {
        h = h.mul(w).add(S::c(SC[k]));
        d = d.mul(w).add(S::c(SC[k]).mul(S::f((3 * k + 1) as f64)));
    }
    let r = S::d(Db::ONE).div(y);
    let h = h.widen(S::f(e)).mul(r);
    let d = d.widen(S::f(e)).mul(r).mul(r);
    let v = real(x, Scale::None);
    if neg {
        let q = |f: S, fp: S| f.mul(d).sub(fp.mul(h));
        return [q(v[0], v[1]).sub(S::c(TWO_THIRDS)), q(v[2], v[3])];
    }
    let q = |f: S, fp: S| f.mul(d).add(fp.mul(h));
    [S::c(THIRD).add(q(v[0], v[1])), if a < 19.0 { near(a)[1] } else { q(v[2], v[3]) }]
}

#[cfg(test)]
mod tests {
    use super::*;

    fn radius(c: C) -> f64 {
        c.re.m.r * pow2(c.re.e)
    }
    fn at(r: f64, degrees: f64) -> C {
        let t = degrees.to_radians();
        Cx::new(S::f(r * t.cos()), S::f(r * t.sin()))
    }

    /// The truncation bounds are in the radii: elsewhere the tests only see that an error, mostly far below its bound, is covered.
    #[test]
    fn truncation_is_counted() {
        // the trapezoidal rule: 6.2e-26 everywhere (SPEC.md), and up to 1e-25 more, depending on where the sum stops
        let mut most = 0.0f64;
        for i in 0..200 {
            let (g, d) = trapezoid(at(2.35 + i as f64 * 0.0055, 0.0));
            assert!(radius(g) >= 6.2e-26 && radius(d) >= 6.2e-26);
            most = most.max(radius(g));
        }
        assert!(most > 1.4e-25 && most < 2e-25, "{most}");
        // the expansion at zeta = 27.7, 40, 1000: at least the first term left out, u_n/zeta^n times the factor, relative to the value
        for (big, low, high) in [(27.7, 1.9e-24, 2.2e-24), (40.0, 1e-31, 2e-30), (1000.0, 1e-33, 2e-30)] {
            let (g, _) = asymptotic::<Db>(Cx::real(S::f(1.5)), Cx::real(S::f(-1.0 / big)), big, None);
            let v = radius(g) / (g.re.m.m.hi * pow2(g.re.e));
            assert!(v > low && v < high, "{big}: {v}");
        }
        // the Maclaurin series: the term left out is below the bound and the bound small, for every size up to 19^3
        for i in 1..=190 {
            let r3 = (i as f64 * 0.1).powi(3);
            let small = if i <= 120 { SMALL } else { 1e-26 };
            let (n, bound) = terms(r3, small);
            let term = |k: usize| MGP[k].hi * (r3 / 1024.0).powi(k as i32);
            assert!(n < MGP.len() && bound < 2.6 * small && (n..MGP.len()).map(term).sum::<f64>() <= bound, "{r3}: {n} {bound}");
        }
    }

    /// The same for the expansions of Hi and Gi: (3n + 1) T_n, times (2/sqrt 3)^(3n + 2) for Gi (SPEC.md, "Integrals").
    #[test]
    fn scorer_remainders() {
        for x in [12.0f64, 15.0, 19.0, 30.0, 300.0] {
            for neg in [true, false] {
                let (n, e) = scorer_terms(neg, x.powi(-3));
                let t = SC[n].hi * x.powi(-3 * n as i32) * (3 * n + 1) as f64;
                let want = if neg { t } else { t * (4.0f64 / 3.0).powf((3 * n + 2) as f64 / 2.0) };
                assert!(e >= want && e < 1.02 * want, "{x} {neg}: {n} {e} {want}");
            }
        }
    }

    /// Where the sign of Re zeta isn't known, its size stays in the radius of the scaled Bi.
    #[test]
    fn unknown_sign() {
        let one = Cx::real(S::d(Db::ONE));
        for (p, m) in [(one, Cx::ZERO), (Cx::ZERO, one)] {
            let v = Two { p, m }.bi(Cx::new(S { m: Db { m: Dw::ZERO, r: 1.0 }, e: -40 }, S::f(1.0)), Scale::Exp);
            // e^(d - |d|) for |d| <= 2^-40 lies between 1 - 2^-39 and 1
            assert!(radius(v) >= 0.54 * 2f64.powi(-39) && radius(v) < 2f64.powi(-36), "{v:?}");
        }
    }

    /// Outside the region of its proof no method answers.
    #[test]
    fn locks() {
        let none = |v: (C, C)| [v.0.re, v.0.im, v.1.re, v.1.im].iter().all(|s| !(s.m.r <= 1e300));
        for (r, d, out) in [(2.35, 37.5, false), (3.46, 37.5, false), (2.34, 0.0, true), (3.47, 0.0, true), (3.0, 37.7, true), (3.0, -37.7, true)] {
            assert_eq!(none(trapezoid(at(r, d))), out, "{r} {d}");
        }
        for (d, out) in [(30.0, false), (-30.0, false), (30.01, true), (-30.01, true), (90.0, true)] {
            assert_eq!(none(asymptotic::<Db>(at(2.0, d), at(0.02, 4.0 * d), 50.0, None)), out, "{d}");
        }
    }
}
