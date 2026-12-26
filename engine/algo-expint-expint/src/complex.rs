//! The complex functions, and E_p for real p, all in double-double: a power series where e^(|z| + Re z) is small enough
//! for it to lose at most C digits, the continued fraction elsewhere, and the asymptotic series next to the negative axis.
use crate::dd::*;
use crate::real as R;
use crate::tables as T;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct C64 {
    pub re: f64,
    pub im: f64,
}
impl C64 {
    pub const NAN: C64 = C64 { re: f64::NAN, im: f64::NAN };
    pub const fn new(re: f64, im: f64) -> C64 {
        C64 { re, im }
    }
    pub fn conj(self) -> C64 {
        C64 { re: self.re, im: -self.im }
    }
    fn neg(self) -> C64 {
        C64 { re: -self.re, im: -self.im }
    }
    pub fn is_nan(self) -> bool {
        self.re.is_nan() || self.im.is_nan()
    }
}
const INF: f64 = f64::INFINITY;
const GAMMA: Dd = dd(T::GAMMA);
const PI: Dd = dd(T::PI);
const PI_2: Dd = dd(T::PI_2);
/// The series is used for |z| + Re z <= CUT: it loses a factor e^CUT = 400 at most (of the 2^-104 there is).
const CUT: f64 = 6.0;
/// From this |z| on, next to the negative axis, the asymptotic series is accurate to about 3 |z| e^-|z| < 1e-20.
const FAR: f64 = 52.0;
/// Below this ratio of the parts, a function is the real one on the axis and two Taylor terms (the next is < 1e-20 of the last).
/// The second matters next to a real zero only, where the value is as small as the first.
const NEAR: f64 = 1e-10;
/// From here on e^z E1(z) is 1/z to more than any use of it needs
const HUGE: f64 = 1e60;

/// v 2^k
type Sc = (Cd, i32);
fn out((v, k): Sc) -> C64 {
    C64 { re: round_scaled(v.re, k), im: round_scaled(v.im, k) }
}
fn to_scale((v, k): Sc, j: i32) -> Cd {
    // (v at the scale j >= k: a loss of the low part below 2^-900 of the other term doesn't matter)
    if k - j < -900 { Cd::ZERO } else { v.scale((k - j).min(1000)) }
}
fn add((a, j): Sc, (b, k): Sc) -> Sc {
    let m = j.max(k);
    (to_scale((a, j), m) + to_scale((b, k), m), m)
}
/// One real part of a value, v 2^k, and both parts, each with its own exponent: next to an axis one part can be 2^-1000 of the
/// other, and still a double, or an overflow of its own.
type Part = (Dd, i32);
type Parts = (Part, Part);
fn parts((v, k): Sc) -> Parts {
    ((v.re, k), (v.im, k))
}
fn out_parts((a, b): Parts) -> C64 {
    C64 { re: round_scaled(a.0, a.1), im: round_scaled(b.0, b.1) }
}
fn neg((v, k): Part) -> Part {
    (-v, k)
}
/// The same with 1 <= |v| < 2 (or 0)
fn unit((v, k): Part) -> Part {
    let (_, e) = frexp(v.h);
    (v.scale(-(e / 2)).scale(e / 2 - e), k + e)
}
fn plus(a: Part, b: Part) -> Part {
    if a.0.h == 0.0 {
        return b;
    }
    if b.0.h == 0.0 {
        return a;
    }
    let ((a, j), (b, k)) = (unit(a), unit(b));
    let m = j.max(k);
    let at = |v: Dd, i: i32| if i - m < -300 { ZERO } else { v.scale(i - m) };
    (at(a, j) + at(b, k), m)
}
fn times((a, j): Part, (b, k): Part) -> Part {
    let ((a, j), (b, k)) = (unit((a, j)), unit((b, k)));
    (a * b, j + k)
}
/// a / b for doubles, b != 0
fn ratio(a: f64, b: f64) -> Part {
    let ((m, j), (n, k)) = (frexp(a), frexp(b));
    (Dd::new(m) / Dd::new(n), j - k)
}
/// |z| + Re z without cancellation (to a few digits), z finite.
fn parabola(x: f64, y: f64) -> f64 {
    let r = x.hypot_det(y);
    if x >= 0.0 || r > 1e150 && y.abs() > 1e-3 * r { r + x } else { y / (r - x) * y }
}
trait Hyp {
    fn hypot_det(self, y: f64) -> f64;
}
impl Hyp for f64 {
    /// |x + iy| to a few ulps from sqrt alone, as libm's hypot may differ between machines
    fn hypot_det(self, y: f64) -> f64 {
        let (a, b) = (self.abs().max(y.abs()), self.abs().min(y.abs()));
        if a == 0.0 {
            return 0.0;
        }
        let q = b / a;
        a * (1.0 + q * q).sqrt()
    }
}
/// e^z = v 2^k, im exact; for |re z| > 20000 k is only a bound that overflows or underflows whatever it meets (see exp)
fn cexp(x: Dd, y: f64) -> Sc {
    let (e, k) = exp(x);
    let (s, c) = sincos(y);
    (Cd { re: e * c, im: e * s }, k)
}

/// sum_(k>=1) w^k/(k k!), so that Ei(w) = gamma + log w + this. |w| <= FAR.
fn ein(w: Cd) -> Cd {
    let (mut t, mut s) = (w, w);
    let m = w.size();
    for k in 2..400usize {
        // (the bound is never met: |t| < (e m sqrt2 / k)^k)
        t = (t * w).mul_d(inv(k));
        let u = t.mul_d(inv(k));
        s = s + u;
        if k as f64 > m && small(u, s) {
            break;
        }
    }
    s
}
/// Is u negligible in s, in both parts?
fn small(u: Cd, s: Cd) -> bool {
    u.size() < 1e-28 * s.size() && u.re.h.abs() <= 1e-21 * s.re.h.abs() && u.im.h.abs() <= 1e-21 * s.im.h.abs() || u.size() == 0.0
}
/// The number of levels of the continued fraction for a relative error below 5e-20, for E1 below 1e-22 (measured, not proved: at
/// most 3.23e-20 and 1.0e-24 were found; the grid of scripts/cf_levels.py misses the worst places), and how many of them, the last
/// ones, need pairs. A relative change d of the part below level k moves the value by d times what cutting the
/// fraction off at k does; the error of the cut falls as exp(-c sqrt k), so the rounding errors of f64 below k = 3 + 45/par,
/// where that is under 1e-5, come to less than that too.
fn levels(par: f64) -> (usize, usize) {
    let par = par.max(CUT);
    (8 + (420.0 / par) as usize, 3 + (45.0 / par) as usize)
}
/// e^z E_p(z) by the contracted form of DLMF 8.19.17, 1/(z+p - p/(z+p+2 - 2(p+1)/(z+p+4 - ...))), p > 0,
/// for par = |z| + Re z >= CUT, |z| <= HUGE, p <= 2^61.
fn fraction(p: Dd, z: Cd, par: f64) -> Cd {
    fraction_by(levels(par), p, z)
}
fn fraction_by((m, near): (usize, usize), p: Dd, z: Cd) -> Cd {
    let zp = Cd { re: z.re + p, im: z.im };
    let (x, y) = (zp.re.h, zp.im.h);
    let (mut a, mut b) = (x + 2.0 * m as f64, y);
    for k in ((near + 1)..=m).rev() {
        let k = k as f64;
        let c = k * (p.h + (k - 1.0)) / (a * a + b * b);
        (a, b) = (x + 2.0 * (k - 1.0) - c * a, y + c * b);
    }
    let mut t = Cd::new(a, b);
    for k in (1..=near.min(m)).rev() {
        let c = p.add_f(k as f64 - 1.0).mul_f(k as f64);
        t = Cd { re: zp.re.add_f(2.0 * (k as f64 - 1.0)), im: zp.im } - t.recip().mul_d(c);
    }
    t.recip()
}
/// The same for real z > 0.
fn fraction_real(p: Dd, x: f64) -> Dd {
    let xp = p.add_f(x);
    let (m, near) = levels(2.0 * x);
    let mut a = xp.h + 2.0 * m as f64;
    for k in ((near + 1)..=m).rev() {
        let k = k as f64;
        a = xp.h + 2.0 * (k - 1.0) - k * (p.h + (k - 1.0)) / a;
    }
    let mut t = Dd::new(a);
    for k in (1..=near.min(m)).rev() {
        t = xp.add_f(2.0 * (k as f64 - 1.0)) - p.add_f(k as f64 - 1.0).mul_f(k as f64) / t;
    }
    ONE / t
}
/// 1/(z + p), z + p != 0: e^z E_p(z) to a relative p/|z + p|^2.
fn far(p: f64, x: f64, y: f64) -> Sc {
    let (a, y) = (Dd::new(x * 0.25).add_f(p * 0.25), y * 0.25);
    let (_, e) = frexp(a.h.abs().max(y.abs()));
    let sc = |d: Dd| d.scale(-(e / 2)).scale(e / 2 - e);
    (Cd { re: sc(a), im: sc(Dd::new(y)) }.recip(), -e - 2)
}
/// e^z E1(z), the asymptotic series DLMF 6.12.1 to its least term, |z| >= FAR
fn asym(z: Cd) -> Cd {
    let u = -z.recip();
    let (mut t, mut s) = (Cd::ONE, Cd::ONE);
    let m = z.size();
    for k in 1..(m as usize).min(200) {
        t = (t * u).mul_f(k as f64);
        s = s + t;
        if t.size() < 1e-24 && (t.im.h.abs() < 1e-24 * s.im.h.abs() || t.im.h == 0.0) {
            break;
        }
    }
    -(s * u)
}

enum E1 {
    /// E1(z)
    Full(Cd),
    /// e^z E1(z), and the multiple of -i pi to add to E1(z): next to the cut the series gives the principal value only
    Scaled(Cd, f64),
}
/// E1(z) off the axes and with 2^-500 < |z| <= HUGE.
fn e1_core(z: Cd) -> E1 {
    let (x, y) = (z.re.h, z.im.h);
    let par = parabola(x, y);
    if par > CUT {
        return E1::Scaled(fraction(ONE, z, par), 0.0);
    }
    if x < 0.0 && x.hypot_det(y) >= FAR {
        return E1::Scaled(asym(z), if y.abs() < 1.0 { 1f64.copysign(y) } else { 0.0 });
    }
    E1::Full(-(ein(-z) + clog(z) + Cd::real(GAMMA)))
}
fn stokes(s: f64) -> Cd {
    Cd { re: ZERO, im: PI.mul_f(-s) }
}
/// Is y so small that a function that is real on the real axis is done by its Taylor polynomial there?
fn near(x: f64, y: f64) -> bool {
    y.abs() <= NEAR * x.abs().min(1.0)
}
/// The parts of F(x + iy) for near(x, y), F(x) = E1(x), or -Ei(-x) for x < 0 (that is E1 without the -+ i pi of its cut).
fn e1_near(x: f64, y: f64) -> Parts {
    // F(x) + i y F'(x) - y^2/2 F''(x), F' = -e^-x/x
    let (e, j) = exp(Dd::new(-x));
    let t = y / x;
    let (v, k) = if x > 0.0 { R::e1_pair(x) } else { neg(R::ei_pair(-x)) };
    let re = plus((v, k), (Dd::new(-0.5 * e.h * (t * t) * (x + 1.0)), j));
    (re, times((-e, j), ratio(y, x)))
}
/// E1(x + iy) for y != 0, not near(x, y), z finite.
fn e1_sc(x: f64, y: f64) -> Sc {
    let r = x.hypot_det(y);
    if r < 1e-150 {
        return (-(clog_any(x, y) + Cd::real(GAMMA)), 0);
    }
    let (g, j, s) = if r > HUGE {
        let (g, j) = far(0.0, x, y);
        (g, j, 0.0)
    } else {
        match e1_core(Cd::new(x, y)) {
            E1::Full(v) => return (v, 0),
            E1::Scaled(g, s) => (g, 0, s),
        }
    };
    let (e, k) = cexp(Dd::new(-x), -y);
    let v = (g * e, k + j);
    if s == 0.0 { v } else { add(v, (stokes(s), 0)) }
}
/// log(x + iy) for any finite nonzero point
fn clog_any(x: f64, y: f64) -> Cd {
    let (_, e) = frexp(x.abs().max(y.abs()));
    if e.abs() < 400 {
        return clog(Cd::new(x, y));
    }
    let l = clog(Cd::new(ldexp(x, -e), ldexp(y, -e)));
    Cd { re: l.re + dd(T::LN2).mul_f(e as f64), im: l.im }
}
/// The zero imaginary part of a function that falls on the axis: E(conj z) = conj E(z)
fn falling_zero(y: f64) -> f64 {
    if y.is_sign_negative() { 0.0 } else { -0.0 }
}

/// E1(z), cut (-inf, 0]: the sign of a zero imaginary part chooses the side; inf at 0.
pub fn e1_c(z: C64) -> C64 {
    let (x, y) = (z.re, z.im);
    if z.is_nan() {
        return C64::NAN;
    }
    if y == 0.0 {
        return if x > 0.0 || x == 0.0 { C64::new(R::e1(x), falling_zero(y)) } else { C64::new(-R::ei(-x), -T::PI.0.copysign(y)) };
    }
    if x.is_infinite() || y.is_infinite() {
        // (at -inf + iy the direction is that of -e^-iy)
        return if x == INF || x.is_finite() {
            C64::new(0.0, falling_zero(y))
        } else if y.is_finite() {
            let (s, c) = sincos(y);
            C64::new(INF.copysign(-c.h), INF.copysign(s.h))
        } else {
            C64::NAN
        };
    }
    if near(x, y) {
        let (re, im) = e1_near(x, y);
        return out_parts((re, if x < 0.0 { plus(im, (PI.mul_f(-(1f64.copysign(y))), 0)) } else { im }));
    }
    out(e1_sc(x, y))
}
/// Ei(z), cut (-inf, 0), real on the cut; -inf at 0.
pub fn ei_c(z: C64) -> C64 {
    let (x, y) = (z.re, z.im);
    if z.is_nan() {
        return C64::NAN;
    }
    if y == 0.0 {
        return C64::new(R::ei(x), y);
    }
    let sg = 1f64.copysign(y);
    if x.is_infinite() || y.is_infinite() {
        return if x == -INF || x.is_finite() { C64::new(0.0, T::PI.0 * sg) } else { e1_c(z.neg()).neg() };
    }
    // Ei(z) = -E1(-z) + i pi sign(y)
    if near(x, y) {
        let (re, im) = e1_near(-x, -y);
        return out_parts((neg(re), if x < 0.0 { plus(neg(im), (PI.mul_f(sg), 0)) } else { neg(im) }));
    }
    // (i pi goes to the imaginary part only: the real one may be any number of powers of 2 smaller)
    let (v, k) = e1_sc(-x, -y);
    let (re, im) = parts((-v, k));
    out_parts((re, plus(im, (PI.mul_f(sg), 0))))
}

/// li(z) = Ei(log z), cuts (-inf, 0] and (as Ei is real on its cut) a jump across (0, 1), where the value is li(x).
pub fn li_c(z: C64) -> C64 {
    let (x, y) = (z.re, z.im);
    if z.is_nan() {
        return C64::NAN;
    }
    if y == 0.0 && (x >= 0.0) {
        return C64::new(R::li(x), y);
    }
    if x.is_infinite() || y.is_infinite() {
        return C64::NAN;
    }
    let l = clog_any(x, y);
    let sg = 1f64.copysign(l.im.h);
    let ipi = (stokes(-sg), 0);
    // (first order next to (0, inf): li' = 1/log)
    if x > 0.0 && y.abs() <= NEAR * x && y.abs() <= NEAR * (x - 1.0).abs() {
        let im = y / l.re.h;
        // li'' = -1/(x log^2 x)
        let re = R::li(x) + 0.5 * (im / x) * im;
        return C64::new(re, if x < 1.0 { (Dd::new(im) + PI.mul_f(sg)).f64() } else { im });
    }
    out(match e1_core(-l) {
        // (-E1(-L) + i pi sign: exact cancellation of the pi's in pairs)
        E1::Full(v) => add((-v, 0), ipi),
        E1::Scaled(g, s) => {
            let (_, e) = frexp(x.abs().max(y.abs()));
            let w = Cd::new(ldexp(x, -e), ldexp(y, -e));
            // (s is for E1(-L): Ei gets -(-i pi s) + i pi sg, s = -sg or 0)
            let v = (-(g * w), e);
            if s == 0.0 {
                // (as in ei_c)
                let (re, im) = parts(v);
                return out_parts((re, plus(im, (PI.mul_f(sg), 0))));
            }
            v
        }
    })
}

/// Si and Ci at one point of the first quadrant: Si(z) is si, or si + pi/2 if half is set; Ci(z) is ci, or ci + i pi/2 if up is set.
struct SiCi {
    si: Parts,
    half: bool,
    ci: Parts,
    up: bool,
}
impl SiCi {
    fn ci(&self) -> Parts {
        (self.ci.0, if self.up { plus(self.ci.1, (PI_2, 0)) } else { self.ci.1 })
    }
    /// Chi(y + ix) = conj Ci(x + iy) + i pi/2: the constants cancel exactly next to the real axis
    fn chi(&self) -> Parts {
        let c = neg(self.ci.1);
        (self.ci.0, if self.up { c } else { plus(c, (PI_2, 0)) })
    }
    fn si(&self) -> Parts {
        (if self.half { plus(self.si.0, (PI_2, 0)) } else { self.si.0 }, self.si.1)
    }
    fn ssi(&self) -> Parts {
        (if self.half { self.si.0 } else { plus(self.si.0, (-PI_2, 0)) }, self.si.1)
    }
}
/// z = x + iy, x, y >= 0, not 0, finite.
fn sici_q1(x: f64, y: f64) -> SiCi {
    let r = x.hypot_det(y);
    // f = a + i b of real functions, with the exponents of a and b
    if y <= NEAR * x.min(1.0) {
        let (a, b) = R::sici_pair(x);
        let (s, c) = if y == 0.0 { (0.0, 0.0) } else { let v = sincos(x); (v.0.h, v.1.h) };
        let t = y / x;
        let (h, u) = (0.5 * y * t, 0.5 * t * t);
        // Si'' = cos/x - sin/x^2, Ci'' = -sin/x - cos/x^2
        let si = Cd { re: a - Dd::new(h * c - u * s), im: Dd::new(s * t) };
        let ci = Cd { re: b + Dd::new(h * s + u * c), im: Dd::new(c * t) };
        return SiCi { si: parts((si, 0)), half: false, ci: parts((ci, 0)), up: false };
    }
    if x <= NEAR * y.min(1.0) {
        // Si(z) = i Shi(y - ix), Ci(z) = Chi(y - ix) + i pi/2; Shi'' = cosh/y - sinh/y^2, Chi'' = sinh/y - cosh/y^2
        let (a, b, k) = R::shichi_pair(y);
        let (sh, ch, j) = sinhcosh(y);
        let (t, sh, ch) = (x / y, sh.h, ch.h);
        let (h, u) = (0.5 * x * t, 0.5 * t * t);
        let (m, i) = ratio(x, y);
        let si = ((m.mul_f(sh), i + j), plus((a, k), (Dd::new(u * sh - h * ch), j)));
        let ci = (plus((b, k), (Dd::new(u * ch - h * sh), j)), (m.mul_f(-ch), i + j));
        return SiCi { si, half: false, ci, up: true };
    }
    let z = Cd::new(x, y);
    if r < 1e-150 {
        return SiCi { si: parts((z, 0)), half: false, ci: parts((clog_any(x, y) + Cd::real(GAMMA), 0)), up: false };
    }
    let low = parabola(-y, x); // |z| - y
    if low <= CUT && r < FAR {
        let (a, b) = sici_series(z);
        return SiCi { si: parts((a, 0)), half: false, ci: parts((clog(z) + Cd::real(GAMMA) + b, 0)), up: false };
    }
    sici_e1(x, y, r, low)
}
/// Si = pi/2 + (E1(iz) - E1(-iz))/2i, Ci = -(E1(iz) + E1(-iz))/2; E1(iz) = e^y e^-ix ga + stokes, E1(-iz) = e^-y e^ix gb.
fn sici_e1(x: f64, y: f64, r: f64, low: f64) -> SiCi {
    let z = Cd::new(x, y);
    let (a, b, st, j) = if r > HUGE {
        // 1/(iz)
        let (g, j) = far(0.0, -y, x);
        (g, -g, false, j)
    } else {
        let w = z.i();
        // next to the real axis the two cancel at the zeros of Ci and Si - pi/2: 12 + 700/par levels, all in pairs, leave 1e-28
        let by = |par: f64| if y < 1e-4 { let m = 12 + (700.0 / par.max(CUT)) as usize; (m, m) } else { levels(par) };
        let (a, st) = if low <= CUT { (asym(w), x < 1.0) } else { (fraction_by(by(low), ONE, w), false) };
        (a, fraction_by(by(r + y), ONE, -w), st, 0)
    };
    let (s, c) = sincos(x);
    let (ep, k) = exp(Dd::new(y));
    let (em, l) = exp(Dd::new(-y));
    let a = ((a * Cd { re: c, im: -s }).mul_d(ep), k + j - 1);
    let b = ((b * Cd { re: c, im: s }).mul_d(em), l + j - 1);
    let d = add(a, (-b.0, b.1));
    let u = add(a, b);
    let ci = (-u.0, u.1);
    // (with the Stokes term -i pi in E1(iz): Si loses its pi/2, Ci gains i pi/2)
    SiCi { si: parts((-d.0.i(), d.1)), half: !st, ci: parts(ci), up: st }
}
/// (Si(x) - pi/2, Ci(x)) for real x >= 32 to about 1e-28/x, for the points next to their zeros; the values times 2^k.
pub(crate) fn sici_axis(x: f64) -> (Dd, Dd, i32) {
    let v = sici_e1(x, 0.0, x, x);
    // (one exponent for both: y = 0)
    (v.si.0.0, v.ci.0.0, v.si.0.1)
}
fn sinhcosh(y: f64) -> (Dd, Dd, i32) {
    if y < 0.3 {
        let v = Dd::new(y).sqr();
        let mut s = ONE;
        for k in (1..10).rev() {
            s = ONE + s * v * dd(T::INV[2 * k]) * dd(T::INV[2 * k + 1]);
        }
        let s = s.mul_f(y);
        return (s, sqrt(ONE + s.sqr()), 0);
    }
    let ((a, k), (b, j)) = (exp(Dd::new(y)), exp(Dd::new(-y)));
    let b = if j - k < -900 { ZERO } else { b.scale(j - k) };
    (a - b, a + b, k - 1)
}
/// Si(z) and Ci(z) - gamma - log z by their power series, |z| < FAR
fn sici_series(z: Cd) -> (Cd, Cd) {
    let m = z.size();
    let mut t = z;
    let (mut s, mut c) = (z, Cd::ZERO);
    // (t = z^k/k! with its sign in the series; the bound is never met)
    for j in 1..200usize {
        t = -(t * z).mul_d(inv(2 * j));
        let u = t.mul_d(inv(2 * j));
        c = c + u;
        t = (t * z).mul_d(inv(2 * j + 1));
        let v = t.mul_d(inv(2 * j + 1));
        s = s + v;
        if 2.0 * j as f64 > m && small(u, c) && small(v, s) {
            break;
        }
    }
    (s, c)
}
/// The value in the quadrant of (x, y) from the one at (|x|, |y|): Si and Shi are odd, all are real on conjugates, and
/// C(-z) = C(z) -+ i pi for C = Ci, Chi. On the axes the parts that are exactly 0, pi/2 or pi are set.
fn quadrant(x: f64, y: f64, s: Parts, c: Parts) -> (C64, C64) {
    let left = x.is_sign_negative() && x != 0.0;
    let c = if left { (c.0, plus(neg(c.1), (PI, 0))) } else { c };
    let (mut s, mut c) = (out_parts(s), out_parts(c));
    if y == 0.0 {
        (s.im, c.im) = (0.0, if left { T::PI.0 } else { 0.0 });
    } else if x == 0.0 {
        (s.re, c.im) = (0.0, T::PI_2.0);
    }
    if x.is_sign_negative() {
        s.re = -s.re;
    }
    if y.is_sign_negative() {
        (s.im, c.im) = (-s.im, -c.im);
    }
    (s, c)
}
/// Si(z) (odd, entire) and Ci(z) (cut (-inf, 0]; the sign of a zero imaginary part chooses the side; -inf at 0).
pub fn sici_c(z: C64) -> (C64, C64) {
    let (x, y) = (z.re, z.im);
    if z.is_nan() {
        return (C64::NAN, C64::NAN);
    }
    let (ax, ay) = (x.abs(), y.abs());
    if ax == 0.0 && ay == 0.0 {
        return (z, C64::new(-INF, if x.is_sign_negative() { T::PI.0.copysign(y) } else { y }));
    }
    let side = |v: f64| if x < 0.0 { T::PI.0.copysign(y) } else { v };
    if ax.is_infinite() && ay == 0.0 {
        return (C64::new(T::PI_2.0.copysign(x), y), C64::new(0.0, side(y)));
    }
    if ay.is_infinite() && ax == 0.0 {
        return (C64::new(x, y.signum() * INF), C64::new(INF, T::PI_2.0.copysign(y)));
    }
    if ax.is_infinite() || ay.is_infinite() {
        return (C64::NAN, C64::NAN);
    }
    let v = sici_q1(ax, ay);
    quadrant(x, y, v.si(), v.ci())
}
pub fn si_c(z: C64) -> C64 {
    sici_c(z).0
}
/// Si(z) - pi/2, without the cancellation for large |z| in the right half plane.
pub fn ssi_c(z: C64) -> C64 {
    let (x, y) = (z.re, z.im);
    if z.is_nan() {
        return C64::NAN;
    }
    if y == 0.0 {
        return C64::new(R::ssi(x), y);
    }
    if x > 0.0 && x.is_finite() && y.abs() <= NEAR * x.min(1.0) {
        let ((s, c), t) = (sincos(x), y / x);
        return C64::new(R::ssi(x) - 0.5 * y * t * (c.h - s.h / x), s.h * t);
    }
    if x.is_finite() && y.is_finite() {
        let v = sici_q1(x.abs(), y.abs());
        let (re, im) = if x > 0.0 { v.ssi() } else { let (a, b) = v.si(); (plus(neg(a), (-PI_2, 0)), b) };
        return out_parts((re, if y < 0.0 { neg(im) } else { im }));
    }
    let v = si_c(z);
    C64::new((Dd::new(v.re) - PI_2).f64(), v.im)
}
pub fn ci_c(z: C64) -> C64 {
    sici_c(z).1
}
/// Shi(z) (odd, entire) and Chi(z), cut (-inf, 0] as Ci.
pub fn shichi_c(z: C64) -> (C64, C64) {
    let (x, y) = (z.re, z.im);
    if z.is_nan() {
        return (C64::NAN, C64::NAN);
    }
    let (ax, ay) = (x.abs(), y.abs());
    // in the first quadrant: Shi(x+iy) = i conj Si(y+ix), Chi(x+iy) = conj Ci(y+ix) + i pi/2
    if ax.max(ay) < INF && ax.max(ay) > 0.0 {
        let v = sici_q1(ay, ax);
        let (a, b) = v.si();
        return quadrant(x, y, (b, a), v.chi());
    }
    // 0 and the infinities
    let (s, c) = sici_c(C64::new(ay, ax));
    let left = x < 0.0;
    let im = if ay == 0.0 { if left || x.is_sign_negative() && x == 0.0 { T::PI.0 } else { 0.0 } } else if ax == 0.0 { T::PI_2.0 } else if left { c.im } else { -c.im };
    let im = if ay.is_infinite() && ax == 0.0 { T::PI_2.0 } else { im };
    let (sr, si) = (if ay == 0.0 { ax } else { s.im }, if ay == 0.0 { 0.0 } else { s.re });
    (C64::new(sr * 1f64.copysign(x), si * 1f64.copysign(y)), C64::new(c.re, im * 1f64.copysign(y)))
}
pub fn shi_c(z: C64) -> C64 {
    shichi_c(z).0
}
pub fn chi_c(z: C64) -> C64 {
    shichi_c(z).1
}

// ---------------------------------------------------------------- E_p

/// The least p: E_p for p < 1/2 takes about |p| steps of the recurrence.
pub const P_MIN: f64 = -10000.0;

/// e^z - 1 over z, any z with |re| <= 400
fn expm1_over(z: Cd) -> Cd {
    if z.size() < 0.5 {
        let mut s = dd(T::INV_FACT[27]);
        let mut v = Cd::real(s);
        for k in (0..26).rev() {
            s = dd(T::INV_FACT[k + 1]);
            v = v * z + Cd::real(s);
        }
        return v;
    }
    // (sin and cos of a pair: im = h + l)
    let (e, k) = exp(z.re);
    let (s, c) = sincos(z.im.h);
    let (s, c) = (s + c * Dd::new(z.im.l), c - s * Dd::new(z.im.l));
    let v = Cd { re: e * c, im: e * s }.scale(k) - Cd::ONE;
    v * z.recip()
}
/// (z^e - 1)/e from l = log z, |e| < 1/4, relatively accurate in each part
fn power_part(l: Cd, e: Dd) -> Cd {
    let u = l.mul_d(e);
    if u.size() < 0.5 {
        return l * expm1_over(u);
    }
    let (v, k) = cexp_pair(u);
    let v = v.scale(k);
    let i = ONE / e;
    Cd { re: v.re.add_f(-1.0) * i, im: v.im * i }
}
/// E_p(z), p = n + e with an integer n >= 0, |e| <= 1/2, p > 0, for |z| + Re z <= CUT, |z| <= 810: DLMF 8.19.10. For |e| < 1/4 the
/// term k = n - 1 and the one with Gamma(1 - p) are taken together, so that nothing is lost for p next to an integer; else the
/// latter is added at the end, part by part.
/// For large |z| the terms are kept 2^-400 times smaller, as the exact product overflows above 2^995; for tiny |z| 2^400 times
/// larger, so that a subnormal part of z isn't divided as such.
fn ep_series(n: f64, e: f64, z: Cd, r: f64) -> Parts {
    let w = -z;
    let down = if r > 100.0 { 400 } else if r < 1e-200 { -400 } else { 0 };
    let split = n == 0.0 || e.abs() >= 0.25;
    let ed = Dd::new(e);
    let (mut t, mut s) = (Cd::ONE.scale(-down), Cd::ZERO);
    // q: prod_(j<=k) (1 + e/j) = 1 + e q
    let mut q = ZERO;
    for k in 0..(4.0 * r) as usize + 120 {
        let kf = k as f64;
        if k > 0 {
            let i = inv(k);
            t = (t * w).mul_d(i);
            q = q + (ONE + q * ed) * i;
        }
        let u = if kf == n - 1.0 && !split {
            // -(-z)^m/m! (Q - G - Z - e G Z)/(1 + e Q) with Gamma(1-e) = 1 + e G, z^e = 1 + e Z. The sign: at e = 0,
            // (-z)^m/m! (psi(n) - log z), psi(n) = Q - gamma.
            let g = gamma_part(ed);
            let zz = power_part(clog_any(z.re.h, z.im.h), ed);
            let v = Cd::real(q - g) - zz - zz.mul_d(g * ed);
            (t * v).mul_d(ONE / (ONE + q * ed))
        } else {
            // (n may be above 2^53)
            let d = Dd::new(kf + 1.0).add_f(-n) - ed;
            Cd { re: -(t.re / d), im: -(t.im / d) }
        };
        s = s + u;
        // (the joined term has the jump at the cut in it, at most pi |t|: next to the cut it may be all of the imaginary part)
        let done = split || kf >= n - 1.0 || n - 1.0 - kf >= 4.0 && (z.re.h > 0.0 || t.size() <= 1e-21 * s.im.h.abs());
        if kf > r && (small(u, s) || t.size() < 1e-40 * s.size()) && done {
            break;
        }
    }
    let s = parts((s, down));
    if !split {
        return s;
    }
    let h = gamma_power(n, e, z.re.h, z.im.h);
    (plus(h.0, s.0), plus(h.1, s.1))
}
/// ep_series for real z > 0, not tiny.
fn ep_series_real(n: f64, e: Dd, x: f64) -> Dd {
    let (mut t, mut s, mut q) = (ONE, ZERO, ZERO);
    for k in 0..(4.0 * x) as usize + 120 {
        let kf = k as f64;
        if k > 0 {
            t = t.mul_f(-x) * inv(k);
            if kf < n {
                q = q + (ONE + q * e) * inv(k);
            }
        }
        let u = if kf == n - 1.0 {
            if t.h.abs() < 1e-40 * s.h.abs() {
                // (the terms before are above t/n: with log x > -700 this one is nothing)
                break;
            }
            if e.h == 0.0 {
                t * (q - GAMMA - log(x))
            } else {
                let g = gamma_part(e);
                let lz = log(x);
                let zz = lz * expm1_over(Cd::real(lz * e)).re;
                t * (q - g - zz - zz * g * e) / (ONE + q * e)
            }
        } else if e.h == 0.0 && (kf + 1.0 - n).abs() <= 128.0 {
            let d = kf + 1.0 - n;
            let v = t * inv(d.abs() as usize);
            if d > 0.0 { -v } else { v }
        } else {
            -(t / (Dd::new(kf + 1.0).add_f(-n) - e))
        };
        s = s + u;
        if kf > x && u.h.abs() < 1e-28 * s.h.abs() && !(kf < n - 1.0 && n - 1.0 - kf < 4.0) {
            break;
        }
    }
    s
}
/// Both parts at one exponent: a part more than 2^900 times smaller than the other is lost.
fn join((a, b): Parts) -> Sc {
    let (a, b) = (unit(a), unit(b));
    let k = if a.0.h == 0.0 { b.1 } else if b.0.h == 0.0 { a.1 } else { a.1.max(b.1) };
    let at = |v: Part| if v.0.h == 0.0 || v.1 - k < -900 { ZERO } else { v.0.scale(v.1 - k) };
    (Cd { re: at(a), im: at(b) }, k)
}
/// (Gamma(1-e) - 1)/e for -1 < e <= 1/2
fn gamma_part(e: Dd) -> Dd {
    let rg = T::RGAMMA.iter().rev().fold(ZERO, |a, &c| a * e + dd(c));
    -(rg / (ONE + rg * e))
}
/// E_p(z) (or e^z E_p(z)) for finite z != 0, re z >= -800 where |z| + re z <= CUT; for p < -4 where the recurrence is stable:
/// |z| >= 1 - p, or z > 0. (There e^z z E_p = 1 + a/z (1 + (a-1)/z (...)), a = -p, whose terms are below 1, or positive.)
fn ep_sc(p: f64, x: f64, y: f64, scaled: bool) -> Sc {
    // p = n + e exactly; q, where the work starts, is p itself for p > 0, else the one of p + 1, p + 2, ... in (0, 1]
    // (starting above 1 would cancel: 1 - (q-1) E_q -> 0 for z -> 0)
    let n = p.round_ties_even();
    let e = p - n;
    let first = if p > 0.0 { n } else if e > 0.0 { 0.0 } else { 1.0 };
    let q = Dd::new(first).add_f(e);
    let z = Cd::new(x, y);
    let r = x.hypot_det(y);
    let par = parabola(x, y);
    let ex = |sign: f64| if y == 0.0 { let (e, k) = exp(Dd::new(sign * x)); (Cd { re: e, im: Dd::new(sign * y) }, k) } else { cexp(Dd::new(sign * x), sign * y) };
    // v 2^k = E_q or e^z E_q
    let (mut v, mut k, is_scaled);
    if p <= 0.0 && e == 0.0 {
        // (E_1 only enters times 0)
        (v, k, is_scaled) = (Cd::ZERO, 0, true);
    } else if (r > HUGE || p > 1.1e18) && { let d = (x + p).hypot_det(y); q.h / d / d < 2e-18 } {
        let g = far(q.h, x, y);
        (v, k, is_scaled) = (g.0, g.1, true);
    } else if r > HUGE || p > HUGE {
        // (z next to -p, both above 1e60: 1/(z + p) isn't the leading term, and the fraction would overflow)
        return (Cd { re: Dd::new(f64::NAN), im: Dd::new(f64::NAN) }, 0);
    } else if par > CUT {
        (v, k, is_scaled) = (if y == 0.0 { Cd { re: fraction_real(q, x), im: z.im } } else { fraction(q, z, par) }, 0, true);
    } else {
        (v, k) = if y == 0.0 && x > 0.0 {
            let m = first.max(1.0);
            let e = q.add_f(-m);
            if r < 1e-290 { ep_tiny(m, e, x) } else { (Cd { re: ep_series_real(m, e, x), im: z.im }, 0) }
        } else {
            join(ep_series(first, e, z, r))
        };
        is_scaled = false;
    }
    if p <= 0.0 {
        // E_p = (e^-z - p E_(p+1))/z downwards; both terms kept at one scale 2^k
        let one: Sc = if is_scaled { (Cd::ONE, 0) } else { ex(-1.0) };
        let (_, sz) = frexp(x.abs().max(y.abs()));
        let iz = Cd::new(ldexp(x, -sz), ldexp(y, -sz)).recip();
        let mut m = first - 1.0;
        while m >= n {
            let u = add(one, (-(v.mul_d(Dd::new(m).add_f(e))), k));
            v = u.0 * iz;
            let (_, j) = frexp(v.size());
            v = v.scale(-j.clamp(-900, 900));
            k = u.1 - sz + j.clamp(-900, 900);
            m -= 1.0;
        }
    }
    if scaled == is_scaled {
        return (v, k);
    }
    let (f, j) = ex(if scaled { 1.0 } else { -1.0 });
    (v * f, k + j)
}
/// E_(n+e)(x) for 0 < x < 2^-960
fn ep_tiny(n: f64, e: Dd, x: f64) -> Sc {
    if n > 1.0 {
        // (the other term is below x^(1/2))
        return (Cd::real(ONE / (Dd::new(n - 1.0) + e)), 0);
    }
    // n = 1: -(G + Z + e G Z), and nothing else counts
    let g = gamma_part(e);
    let l = log(x);
    let u = l * e;
    if u.h > 100.0 {
        // the same as (1 - (1 + e G) x^e)/e, whose size may be beyond 2^995
        let (v, k) = exp(u);
        return add((Cd::real(-(v * (ONE + g * e) / e)), k), (Cd::real(ONE / e), 0));
    }
    let zz = l * expm1_over(Cd::real(u)).re;
    (Cd::real(-(g + zz + zz * g * e)), 0)
}
/// e^u for a pair u, |im u| < 1e15
fn cexp_pair(u: Cd) -> Sc {
    let (e, k) = exp_wide(u.re);
    let (s, c) = sincos(u.im.h);
    // (the low part l of im u turns it by l, l^2 < 2^-104 |im u|^2)
    let l = u.im.l;
    let (s, c) = (s + c.mul_f(l) - s.mul_f(0.5 * l * l), c - s.mul_f(l) - c.mul_f(0.5 * l * l));
    (Cd { re: e * c, im: e * s }, k)
}
/// (sin(pi e), cos(pi e)) for a double |e| <= 1/2, both relatively accurate and exactly 0 at e = 0 and e = +-1/2.
fn sincos_pi(e: f64) -> (Dd, Dd) {
    let turn = |t: f64| {
        let u = PI.mul_f(t);
        let (s, c) = sincos(u.h);
        (s + c.mul_f(u.l), c - s.mul_f(u.l))
    };
    if e.abs() <= 0.25 {
        return turn(e);
    }
    // (1/2 - |e| is exact)
    let (c, s) = turn(0.5 - e.abs());
    (if e < 0.0 { -s } else { s }, c)
}
/// c z^(p-1) for p = n + e (n an integer, |e| <= 1/2, both doubles), z = x + iy != 0 and c = e^log_c > 0, |n| <= 1e6: each part
/// relatively accurate where it is small because z is next to an axis or p to a multiple of 1/2, and exactly 0 where the power is
/// real or imaginary. arg z = j pi/2 + d, |d| <= pi/4, and e j = m + f, |f| <= 1/2, exactly; then the angle (p-1) arg z is
/// j (n-1) + m quarter turns, exactly, and f pi/2 + (p-1) d.
fn power(n: f64, e: f64, x: f64, y: f64, log_c: Dd) -> Parts {
    let (ax, ay) = (x.abs(), y.abs());
    let sg = 1f64.copysign(y);
    let (j, t) = if ax < ay { (sg, neg(ratio(x, y))) } else if x > 0.0 { (0.0, ratio(y, x)) } else { (2.0 * sg, ratio(y, x)) };
    // atan t = t (1 - t^2/3 ...)
    let t = unit(t);
    let d = if t.1 < -60 { t } else { let v = t.0.scale(t.1); (atan2(v, ONE), 0) };
    let m = (e * j).round_ties_even();
    let p1 = Dd::new(n - 1.0).add_f(e);
    // (a subnormal product would have few digits)
    let f = e * j - m;
    let f = if f.abs() < 1e-250 { (PI_2.mul_f(f * pow2(200)), -200) } else { (PI_2.mul_f(f), 0) };
    let a = unit(plus(f, times((p1, 0), d)));
    let (r, k) = exp_wide(clog_any(x, y).re * p1 + log_c);
    let (c, s) = if a.1 < -60 {
        ((r, k), times((r, k), a))
    } else {
        let a = a.0.scale(a.1);
        let (s, c) = sincos(a.h);
        (((c - s.mul_f(a.l)) * r, k), ((s + c.mul_f(a.l)) * r, k))
    };
    match (j as i64 * (n as i64 - 1) + m as i64).rem_euclid(4) {
        0 => (c, s),
        1 => (neg(s), c),
        2 => (neg(c), neg(s)),
        _ => (s, neg(c)),
    }
}
/// Gamma(1-p) z^(p-1), p = n + e not an integer; for p > 1/2 only with |e| >= 1/4 (else use ep_series's joined term).
fn gamma_power(n: f64, e: f64, x: f64, y: f64) -> Parts {
    let p = Dd::new(n).add_f(e);
    if p.h <= 0.5 {
        return power(n, e, x, y, log_gamma(ONE - p));
    }
    if n > 1000.0 * x.hypot_det(y).max(0.2) {
        // (below (e |z|/p)^(p-1) < 2^-1100)
        return ((ZERO, 0), (ZERO, 0));
    }
    // pi/(sin(pi p) Gamma(p)), sin(pi p) = (-1)^n sin(pi e)
    let c = PI / sincos_pi(e).0;
    let c = (if n % 2.0 == 0.0 { c } else { -c }, 0);
    let (a, b) = power(n, e, x, y, -log_gamma(p));
    (times(a, c), times(b, c))
}
/// E_p(z) for P_MIN <= p < 0, 0 < |z| < 1 - p = a: Gamma(a) z^-a - e^-z/a sum z^k/(a+1)_k (DLMF 8.19.1 with the series 8.7.1 of
/// the incomplete gamma function). The terms of the sum fall from the first one on, so nothing cancels in it, and the difference
/// cancels only next to zeros of E_p.
fn ep_low(p: f64, x: f64, y: f64) -> Parts {
    let n = p.round_ties_even();
    let e = p - n;
    let a = Dd::new(1.0 - n).add_f(-e);
    let z = Cd::new(x, y);
    let (mut t, mut s) = (Cd::ONE, Cd::ONE);
    // (the k-th term is below prod a/(a+j) < e^(-k^2/(2(a+k))): the bound is never met)
    for k in 1..(200.0 + 14.0 * a.h.sqrt()) as usize {
        t = (t * z).mul_d(ONE / a.add_f(k as f64));
        s = s + t;
        if small(t, s) {
            break;
        }
    }
    let (f, k) = if y == 0.0 { let (f, k) = exp(Dd::new(-x)); (Cd::real(f), k) } else { cexp(Dd::new(-x), -y) };
    let s = parts(((s * f).mul_d(-(ONE / a)), k));
    let h = gamma_power(n, e, x, y);
    (plus(h.0, s.0), if y == 0.0 && e == 0.0 { (Dd::new(falling_zero(y)), 0) } else { plus(h.1, s.1) })
}
/// log Gamma(a), a > 0, to about 1e-31 (1 + its size) absolutely: Stirling's series (DLMF 5.11.1) from 40 on.
fn log_gamma(a: Dd) -> Dd {
    let (mut a, mut f) = (a, ONE);
    while a.h < 40.0 {
        f = f * a;
        a = a.add_f(1.0);
    }
    const B: [(f64, f64); 11] = [(1.0, 12.0), (-1.0, 360.0), (1.0, 1260.0), (-1.0, 1680.0), (1.0, 1188.0), (-691.0, 360360.0), (1.0, 156.0), (-3617.0, 122400.0), (43867.0, 244188.0), (-174611.0, 125400.0), (77683.0, 5796.0)];
    let u = ONE / a;
    let v = u.sqr();
    let s = B.iter().rev().fold(ZERO, |s, &(p, q)| s * v + Dd::new(p) / Dd::new(q));
    let half_log_2pi = log_dd(PI.mul_f(2.0)).mul_f(0.5);
    a.add_f(-0.5) * log_dd(a) - a + half_log_2pi + s * u - log_dd(f)
}
/// T(p, w) with E_p(z) = (the mean of E_p on the two sides of the cut, continued) -+ i T for Im z >= 0, < 0, w = -z:
/// T = pi w^(p-1)/Gamma(p) = Gamma(1-p) sin(pi p) w^(p-1). Re w > 0, |w| >= 1e-200; p <= 1e12.
fn cut_term(p: f64, w: Cd) -> Sc {
    let n = p.round_ties_even();
    let l = clog(w);
    if p > 0.0 {
        let v = l.mul_d(Dd::new(p).add_f(-1.0)) - Cd::real(log_gamma(Dd::new(p)));
        let (v, k) = cexp_pair(v);
        return (v.mul_d(PI), k);
    }
    let a = Dd::new(1.0).add_f(-p);
    let (v, k) = cexp_pair(Cd::real(log_gamma(a)) - l.mul_d(a));
    let (s, k) = if p.abs() < 1e-250 { (PI.mul_f(p * pow2(200)), k - 200) } else { (sincos_pi(p - n).0, k) };
    (v.mul_d(if n % 2.0 == 0.0 { s } else { -s }), k)
}
/// e^z times the mean of E_p's continuations from both sides of the cut, as sum_k t_k/(p-1-k) / sum_k t_k with t_k = w^k/k!,
/// w = -z (DLMF 8.19.10, divided by e^w = sum t_k), for 800 <= Re w <= 20000, |w| - Re w <= CUT, over the k within 13.5 sqrt|w|
/// of |w|: the others are below e^-76 of the sum. p - 1 is well inside; the term with k + 1 = n = round(p) is joined with
/// Gamma(1-p) cos(pi (p-1)) w^(p-1) as in ep_series, cos(pi e) = 1 + e C.
fn window(p: f64, w: Cd) -> Cd {
    let r = w.re.h;
    let n = p.round_ties_even();
    let e = Dd::new(p - n);
    let half = 13.5 * r.sqrt();
    let k0 = (r - half).max(1.0) as usize;
    let k1 = (r + half) as usize + 60;
    let mut q = ZERO;
    for j in 1..k0 {
        if j as f64 > n - 1.0 {
            break;
        }
        q = q + (ONE + q * e) * inv(j);
    }
    let (mut t, mut a, mut s) = (Cd::ONE, Cd::ZERO, Cd::ZERO);
    for k in k0..=k1 {
        let i = inv(k);
        if k > k0 {
            t = (t * w).mul_d(i);
        }
        let d = n - 1.0 - k as f64;
        if d >= 0.0 {
            q = q + (ONE + q * e) * i;
        }
        s = s + t;
        a = a + if d == 0.0 {
            // 1 - Gamma(1-e) cos(pi e) w^e/(1 + eQ) over e
            let (lw, i, c) = (clog(w), ONE / (ONE + q * e), sincos_pi(e.h));
            if e.h.abs() >= 0.25 {
                let v = cexp_pair(lw.mul_d(e));
                (t - (t * v.0.scale(v.1)).mul_d((ONE + gamma_part(e) * e) * c.1 * i)).mul_d(ONE / e)
            } else {
                // cos(pi e) = 1 + e C, C = -sin(pi e)^2/(1 + cos(pi e))/e
                let c = if e.h == 0.0 { ZERO } else { -(c.0.sqr() / (ONE + c.1) / e) };
                let g = gamma_part(e);
                let zz = power_part(lw, e);
                let gc = g + c + g * c * e;
                (t * (Cd::real(q - gc) - zz - zz.mul_d(gc * e))).mul_d(i)
            }
        } else {
            t.mul_d(ONE / e.add_f(d))
        };
    }
    a * s.recip()
}
/// The same for |p - 1 - w| >= 12 sqrt|w|, as v 2^k: 1/d sum_j m_j/d^j, d = p - 1 - w, with m_j the central moments of Poisson's
/// distribution, m_(j+1) = w sum_(i<j) binomial(j, i) m_i, that 1/(p-1-k) is averaged over. The terms fall like (j-1)!!/12^j.
fn moments(d: Cd, w: Cd) -> Sc {
    let (_, e) = frexp(d.size());
    let shift = |v: Cd, e: i32| Cd { re: v.re.scale(-(e / 2)).scale(e / 2 - e), im: v.im.scale(-(e / 2)).scale(e / 2 - e) };
    let u = shift(d, e).recip();
    let (_, f) = frexp(w.size());
    let down = |v: Cd, k: i32| if k < -900 { Cd::ZERO } else { v.scale(k) };
    // b_j = m_j/d^j; b_(j+1) = w/d^2 sum_(i<j) binomial(j, i) b_i d^-(j-1-i)
    let rho = down(shift(w, f) * u * u, f - 2 * e);
    let inv_d = down(u, -e);
    let mut b = [Cd::ZERO; 62];
    b[0] = Cd::ONE;
    let mut s = Cd::ONE;
    for j in 1..61usize {
        let (mut v, mut g, mut c) = (Cd::ZERO, Cd::ONE, 1.0);
        for i in (0..j).rev() {
            c = c * (i + 1) as f64 / (j - i) as f64;
            v = v + (b[i] * g).mul_f(c);
            g = g * inv_d;
            if g.size() * 1e4 < 1e-26 {
                break;
            }
        }
        b[j + 1] = v * rho;
        s = s + b[j + 1];
        if j > 3 && b[j + 1].size() + b[j].size() < 1e-26 {
            break;
        }
    }
    (s * u, -e)
}
/// E_p(z) next to the cut, far out: x < -800, |z| + x <= CUT, p >= P_MIN, and |z| >= 1 - p (else Gamma(1-p) z^(p-1), left out
/// here but for T, counts). Its real part always overflows; NaN in both
/// parts for x < -20000 and |x + p - 1| < 12 sqrt|x|, and in a part that stays undecided.
fn ep_left(p: f64, x: f64, y: f64) -> Parts {
    const LOST: Part = (Dd { h: f64::NAN, l: 0.0 }, 0);
    let r = -x;
    // below 2^-64 the imaginary part is linear in y, but for T
    let small = pow2(-64).copysign(y);
    let yt = if y == 0.0 { 0.0 } else if y.abs() < pow2(-64) { small } else { y };
    let w = Cd::new(r, -yt);
    let d = Cd { re: Dd::new(p).add_f(x).add_f(-1.0), im: Dd::new(yt) };
    let close = d.re.h.abs() < 12.0 * r.sqrt();
    if close && r > 20000.0 {
        return (LOST, LOST);
    }
    let (v, k) = if close { (window(p, w), 0) } else { moments(d, w) };
    let (ex, j) = if y == 0.0 { let (e, j) = exp(Dd::new(r)); (Cd::real(e), j) } else { cexp(Dd::new(r), -yt) };
    let (re, mut im) = parts((v * ex, k + j));
    if y != 0.0 && yt != y {
        im = times(im, ratio(y, yt));
    }
    if p <= 0.0 && p == p.round_ties_even() {
        return (re, if y == 0.0 { (Dd::new(falling_zero(y)), 0) } else { im });
    }
    let sg = 1f64.copysign(y);
    if y != 0.0 && r > 20000.0 {
        // all overflows; T e^-r = pi e^(-r phi(u))/sqrt(2 pi (p - 1)), u = (p - 1 - r)/r, phi(u) = (1+u) log(1+u) - u, to 1e-10 or so
        // (it only counts for |y| < 1e-20 and p next to |x|)
        let u = d.re.h / r;
        let phi = if u.abs() < 0.02 { (1..9).rev().fold(0.0, |s, j| (if j % 2 == 1 { 1.0 } else { -1.0 }) / (j * (j + 1)) as f64 + s * u) * u * u } else if u > -0.99 { (1.0 + u) * log(1.0 + u).h - u } else { 1.0 };
        let a = r * phi;
        if !(a < 2000.0) || y.abs() > 1e-10 {
            return (re, im);
        }
        let (e, i) = exp(Dd::new(-a));
        let t = (Dd::new(e.h * (0.5 * T::PI.0 / (r * (1.0 + u))).sqrt() * -sg), i + j);
        let v = plus(im, t);
        let sure = unit(v).1 > unit(t).1 - 25;
        return (re, if sure { v } else { LOST });
    }
    if r <= 20000.0 {
        if (y.abs() >= 1.0 && !close) || p > 1e3 * r {
            return (re, im);
        }
        let (t, k) = cut_term(p, Cd::new(r, -y));
        return (plus(re, (t.im.mul_f(sg), k)), plus(im, (t.re.mul_f(-sg), k)));
    }
    // on the cut the imaginary part is -+T alone
    if p <= 1e12 {
        let (t, k) = cut_term(p, Cd::new(r, 0.0));
        return (re, (t.re.mul_f(-sg), k));
    }
    // log T = p (1 + log(r/p)) + O(log p)
    let a = 1.0 + log(r / p).h;
    let t = if !(a.abs() > 1e-13 && a.abs() * p > 1e4) { return (re, LOST) } else if a > 0.0 { 60000 } else { -60000 };
    (re, (Dd::new(-sg), t))
}
fn ep_real(p: f64, x: f64, scaled: bool) -> f64 {
    if p.is_nan() || x.is_nan() || x < 0.0 || p < P_MIN || p == INF {
        return f64::NAN;
    }
    if x == 0.0 {
        return if p > 1.0 { (ONE / Dd::new(p).add_f(-1.0)).f64() } else { INF };
    }
    if x == INF || x > 20000.0 && !scaled {
        return 0.0;
    }
    if p == 1.0 {
        return if scaled { R::e1_scaled(x) } else { R::e1(x) };
    }
    if p >= 0.5 && 2.0 * x > CUT && x < 1e18 && p < 1e18 {
        // (ep_sc's case, with the shorter exponential)
        let n = p.round_ties_even();
        let v = fraction_real(Dd::new(n).add_f(p - n), x);
        if scaled {
            return v.f64();
        }
        let (f, k) = exp_fast(-x, 0.0);
        return round_scaled(v * f, k);
    }
    let (v, k) = ep_sc(p, x, 0.0, scaled);
    round_scaled(v.re, k)
}
/// E_p(x) for real p >= P_MIN and x >= 0; NaN elsewhere; at 0: 1/(p-1) for p > 1, else inf.
pub fn ep(p: f64, x: f64) -> f64 {
    ep_real(p, x, false)
}
/// e^x E_p(x).
pub fn ep_scaled(p: f64, x: f64) -> f64 {
    ep_real(p, x, true)
}
/// E_n(x) for an integer n.
pub fn en(n: i64, x: f64) -> f64 {
    ep_real(n as f64, x, false)
}
pub fn en_scaled(n: i64, x: f64) -> f64 {
    ep_real(n as f64, x, true)
}
/// E_p(z) for real p >= P_MIN, principal branch; NaN also where SPEC.md says the value was given up; the sign of a zero imaginary part chooses the side of the cut (-inf, 0].
pub fn ep_c(p: f64, z: C64) -> C64 {
    let (x, y) = (z.re, z.im);
    if z.is_nan() || p.is_nan() || p < P_MIN || p == INF {
        return C64::NAN;
    }
    if p == 1.0 {
        return e1_c(z);
    }
    if y == 0.0 && x >= 0.0 {
        return C64::new(ep(p, x), falling_zero(y));
    }
    if x.is_infinite() || y.is_infinite() {
        return if x == INF || x.is_finite() { C64::new(0.0, falling_zero(y)) } else { C64::NAN };
    }
    if x.abs() > 1e-200 && y.abs() < pow2(-200) * x.abs() && (x >= -800.0 || p < x) {
        // next to the real axis the imaginary part is linear in y, but for the jump at the cut: from the one at a larger y, so
        // that it isn't lost below the real part, which may be 2^1000 times larger or more
        let re = ep_parts(p, x, y).0;
        let (yt, sg) = ((pow2(-200) * x.abs()).copysign(y), 1f64.copysign(y));
        let entire = p <= 0.0 && p == p.round_ties_even();
        if x > 0.0 || entire && y != 0.0 {
            return out_parts((re, times(ep_parts(p, x, yt).1, ratio(y, yt))));
        }
        if entire {
            return out_parts((re, (Dd::new(falling_zero(y)), 0)));
        }
        // (T < (e |x|/p)^(p-1) is 0 for the larger p)
        let t = if p > (-1e3 * x).max(200.0) { (ZERO, 0) } else { let (t, k) = cut_term(p, Cd::new(-x, -0.0)); (t.re.mul_f(-sg), k) };
        if y == 0.0 {
            return out_parts((re, if t.0.h == 0.0 { (Dd::new(falling_zero(y)), 0) } else { t }));
        }
        let im = ep_parts(p, x, yt).1;
        return out_parts((re, plus(times(plus(im, neg(t)), ratio(y, yt)), t)));
    }
    out_parts(ep_parts(p, x, y))
}
/// E_p(z), y != 0 or x < 0, z finite.
fn ep_parts(p: f64, x: f64, y: f64) -> Parts {
    // (down to p = -4 the recurrence loses at most e^10, and keeps the zero of E_-1 at -1; for small |z| the parts may differ
    // by more than its one exponent holds)
    let r = x.hypot_det(y);
    if p < 0.0 && r < 1.0 - p && (p < -4.0 || r < 0.5) {
        return ep_low(p, x, y);
    }
    let low = parabola(x, y) <= CUT;
    if x < -800.0 && low {
        return ep_left(p, x, y);
    }
    if low && p > 0.0 && p <= 1.1e18 {
        let n = p.round_ties_even();
        return ep_series(n, p - n, Cd::new(x, y), r);
    }
    parts(ep_sc(p, x, y, false))
}
/// e^x E_2(x) for x < 0: the real part of the continuation (R's expint has it).
pub(crate) fn e2_neg_scaled(x: f64) -> f64 {
    if x <= -64.0 {
        return R::e2_scaled_far(-x);
    }
    let (v, k) = ep_sc(2.0, x, 0.0, true);
    round_scaled(v.re, k)
}
