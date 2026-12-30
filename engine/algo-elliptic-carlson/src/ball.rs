//! The integrals over balls. Results contain the exact value for all arguments in the balls.

use crate::core;
use crate::num::{ball_is_zero, good_bits, half_cos2, Num};
use crate::Error;
pub use crate::legendre::{ellip_e, ellip_f, ellip_pi};
use sagebrush_ball::{cmp_dyadic, Ball, CBall, Mag};
use std::cmp::Ordering;

/// The range of the arithmetic's exponents and counts, no judgement of what is enough.
pub const PREC_MAX: u64 = (1 << 31) - 2;
/// Exponents of ball arguments.
/// (SPEC.md, "Loops", counts the steps with it)
const EXP_LIMIT: i64 = 1 << 30;

type R<T> = Result<T, Error>;

// ------------------------------------------------------------------ precision

pub(crate) trait Accuracy {
    fn bits(&self) -> i64;
}
impl Accuracy for Ball {
    fn bits(&self) -> i64 {
        good_bits(self)
    }
}
impl Accuracy for CBall {
    fn bits(&self) -> i64 {
        good_bits(&self.re).min(good_bits(&self.im))
    }
}

/// `f` at rising precision until the result has `want` good bits; when `cap` is reached, the best enclosure so
/// far. (No earlier stop: while terms cancel deeply every enclosure is noise around 0, then it is good at once.)
pub(crate) fn adapt<T: Accuracy>(want: u64, start: u64, cap: u64, f: &dyn Fn(u64) -> R<T>) -> R<T> {
    let mut p = start.min(cap);
    let mut best: Option<T> = None;
    loop {
        match f(p) {
            Ok(v) => {
                let old = best.as_ref().map_or(i64::MIN, |b| b.bits());
                if v.bits() >= want as i64 {
                    return Ok(v);
                }
                if best.is_none() || v.bits() > old {
                    best = Some(v);
                }
            }
            Err(Error::Undetermined) => {}
            Err(e) => return Err(e),
        }
        if p >= cap {
            break;
        }
        p = (2 * p).min(cap);
    }
    best.ok_or(Error::Undetermined)
}

/// `adapt` for complex results. If the imaginary part alone lacks bits, `small` bounds it: when the precision that
/// such a size needs at least is beyond the cap, the answer is given at once, with that bound as its enclosure.
fn adapt_c(want: u64, start: u64, cap: u64, small: &dyn Fn() -> Mag, f: &dyn Fn(u64) -> R<CBall>) -> R<CBall> {
    let mut size: Option<Mag> = None;
    let mut next = start.min(cap);
    let mut best: Option<CBall> = None;
    loop {
        let p = next;
        next = 2 * p;
        match f(p) {
            Ok(v) if v.bits() >= want as i64 => return Ok(v),
            Ok(mut v) => {
                if good_bits(&v.re) >= want as i64 && !v.im.rad().is_inf() {
                    let s = *size.get_or_insert_with(small);
                    // (the radius falls by a bit for each bit of precision: an estimate, only of the work)
                    let more = if s.is_inf() { 0 } else { v.im.rad().top().saturating_sub(s.top()).saturating_add(want as i64).max(0) as u64 };
                    if s < v.im.upper_abs() {
                        v.im = Ball::zero().add_error(s);
                    }
                    if s.is_zero() || p.saturating_add(more) > cap + 64 {
                        return Ok(v);
                    }
                    next = next.max(p + more);
                }
                if best.as_ref().is_none_or(|b| v.bits() > b.bits() || (v.bits() == b.bits() && v.im.rad() < b.im.rad())) {
                    best = Some(v);
                }
            }
            Err(Error::Undetermined) => {}
            Err(e) => return Err(e),
        }
        if p >= cap {
            return best.ok_or(Error::Undetermined);
        }
        next = next.min(cap);
    }
}

/// Inexact arguments: the precision rises from 64 bits only while the result gains by it, since the radii soon
/// decide; what is returned is an enclosure in any case.
pub(crate) fn ladder<T: Accuracy>(prec: u64, exact: bool, f: &dyn Fn(u64) -> R<T>) -> R<T> {
    let mut p = prec.min(64);
    if exact || p == prec {
        return f(prec);
    }
    let mut last: Option<(T, u64)> = None;
    loop {
        match f(p) {
            Ok(v) => {
                if let Some((old, q)) = last {
                    if v.bits() < old.bits().saturating_add((p - q) as i64 / 4) {
                        return Ok(if v.bits() >= old.bits() { v } else { old });
                    }
                }
                if p == prec {
                    return Ok(v);
                }
                last = Some((v, p));
            }
            Err(Error::Undetermined) if p < prec && p < 1024 => {}
            Err(e) => return last.map(|l| l.0).ok_or(e),
        }
        p = (4 * p).min(prec);
    }
}

pub(crate) fn check_prec(prec: u64) -> R<()> {
    if (2..=PREC_MAX).contains(&prec) { Ok(()) } else { Err(Error::Range) }
}

/// A finite ball with moderate exponents.
pub(crate) fn check_ball(b: &Ball) -> R<()> {
    if !b.is_finite() {
        return Err(Error::NotFinite);
    }
    let (m, e) = b.mid();
    let top = e.saturating_add(m.bits() as i64);
    let far = |t: i64| t.unsigned_abs() > EXP_LIMIT as u64;
    if (m.bits() > 0 && far(top)) || (!b.rad().is_zero() && far(b.rad().top())) {
        return Err(Error::Range);
    }
    Ok(())
}

// ------------------------------------------------------------------ real arguments

/// Where a real ball lies. A ball [0, r] is `Touches`: 0 is its lower end.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Place {
    Zero,
    Touches,
    Positive,
    Negative,
    Across,
}

pub(crate) fn place(b: &Ball) -> Place {
    if !b.is_finite() {
        Place::Across
    } else if ball_is_zero(b) {
        Place::Zero
    } else if b.is_positive() {
        Place::Positive
    } else if b.is_negative() {
        Place::Negative
    } else {
        let (m, e) = b.lower();
        if cmp_dyadic(&m, e, &Ball::zero().mid().0, 0) == Ordering::Equal { Place::Touches } else { Place::Across }
    }
}

/// All x >= 0, at most one 0.
fn check_real(v: &[&Ball]) -> R<()> {
    let mut zeros = 0;
    let mut across = false;
    for x in v {
        match place(x) {
            Place::Zero | Place::Touches => zeros += 1,
            Place::Positive => {}
            Place::Negative => return Err(Error::OnCut),
            Place::Across => across = true,
        }
    }
    if across {
        Err(Error::ReachesCut)
    } else if zeros > 1 {
        Err(Error::TwoZeros)
    } else {
        Ok(())
    }
}

/// The last argument: positive (false), negative (true).
fn sign_of_last(y: &Ball) -> R<bool> {
    match place(y) {
        Place::Zero => Err(Error::Pole),
        Place::Positive => Ok(false),
        Place::Negative => Ok(true),
        _ => Err(Error::ReachesCut),
    }
}

fn lo(b: &Ball) -> Ball {
    let (m, e) = b.lower();
    Ball::exact(m, e)
}
fn hi(b: &Ball) -> Ball {
    let (m, e) = b.upper();
    Ball::exact(m, e)
}

/// A function monotone in each argument in the same direction: the hull of the values at the ends.
fn at_ends(v: &[&Ball], f: &dyn Fn(&[Ball]) -> R<Ball>) -> R<Ball> {
    let low: Vec<Ball> = v.iter().map(|b| lo(b)).collect();
    if v.iter().all(|b| b.is_exact()) {
        return f(&low);
    }
    let high: Vec<Ball> = v.iter().map(|b| hi(b)).collect();
    Ok(Ball::hull(&f(&low)?, &f(&high)?))
}

/// Inputs are first cut to the working precision, outward.
fn root<T: Num>(x: &T, p: u64) -> R<T> {
    x.sqrt(p).ok_or(Error::Undetermined)
}
fn roots<T: Num>(v: [&T; 3], p: u64) -> R<[T; 3]> {
    Ok([root(v[0], p)?, root(v[1], p)?, root(v[2], p)?])
}
fn or_undetermined<T>(x: Option<T>) -> R<T> {
    x.ok_or(Error::Undetermined)
}

fn start(prec: u64) -> u64 {
    prec + 24 + prec / 16
}
/// Terms may cancel by about prec + 8000 bits.
pub(crate) fn cap(prec: u64) -> u64 {
    2 * prec + 8192
}
/// The limit for these arguments: their radii set the accuracy, not the precision, unless they are exact.
fn cap_c(prec: u64, v: &[&CBall]) -> u64 {
    if v.iter().all(|z| exact(z)) { cap(prec) } else { 2 * start(prec) }
}

/// RF of balls, once, at working precision p; the arguments' places have been checked.
pub(crate) fn rf_at<T: Num>(v: [&T; 3], p: u64) -> R<T> {
    rf_pair(v, false, p)
}
/// `pair`: v[0], v[1] exactly conjugate, v[2] real.
fn rf_pair<T: Num>(v: [&T; 3], pair: bool, p: u64) -> R<T> {
    or_undetermined(core::rf_rd(roots(v, p)?, pair, true, false, p).and_then(|r| r.0))
}
pub(crate) fn rd_at<T: Num>(v: [&T; 3], p: u64) -> R<T> {
    rd_pair(v, false, p)
}
fn rd_pair<T: Num>(v: [&T; 3], pair: bool, p: u64) -> R<T> {
    or_undetermined(core::rf_rd(roots(v, p)?, pair, false, true, p).and_then(|r| r.1))
}
pub(crate) fn rj_at<T: Num>(v: [&T; 3], q: &T, p: u64) -> R<T> {
    rj_pair(v, false, q, p)
}
fn rj_pair<T: Num>(v: [&T; 3], pair: bool, q: &T, p: u64) -> R<T> {
    or_undetermined(core::rj(roots(v, p)?, pair, q.add(&T::from_ball(Ball::zero()), p), p))
}
pub(crate) fn rc_at<T: Num>(x: &T, y: &T, p: u64) -> R<T> {
    or_undetermined(core::rc(root(x, p)?, root(y, p)?, p))
}
/// RC(x, -q) = sqrt(x)/sqrt(x+q) RC(x+q, q) (Carlson 1995, eq. 21).
pub(crate) fn rc_pv_at<T: Num>(x: &T, q: &T, p: u64) -> R<T> {
    let s = x.add(q, p);
    let r = or_undetermined(root(x, p)?.div(&root(&s, p)?, p))?;
    Ok(r.mul(&rc_at(&s, q, p)?, p))
}

/// 2 RG = z RF - (x-z)(y-z) RD/3 + sqrt(x)sqrt(y)/sqrt(z) (DLMF 19.21.10), z not 0, one zero at most.
fn rg_at<T: Num>(x: &T, y: &T, z: &T, p: u64) -> R<T> {
    let r = roots([x, y, z], p)?;
    let last = or_undetermined(r[0].mul(&r[1], p).div(&r[2], p))?;
    let (f, d) = or_undetermined(core::rf_rd(r, false, true, true, p))?;
    let (f, d) = (or_undetermined(f)?, or_undetermined(d)?);
    let k = x.sub(z, p).mul(&z.sub(y, p), p);
    Ok(z.mul(&f, p).add(&k.mul(&d, p).div_small(3, p), p).add(&last, p).shift(-1))
}

pub fn rf(x: &Ball, y: &Ball, z: &Ball, prec: u64) -> R<Ball> {
    check_prec(prec)?;
    ladder(prec, x.is_exact() && y.is_exact() && z.is_exact(), &|w| rf_once(x, y, z, w))
}
fn rf_once(x: &Ball, y: &Ball, z: &Ball, prec: u64) -> R<Ball> {
    for b in [x, y, z] {
        check_ball(b)?;
    }
    check_real(&[x, y, z])?;
    at_ends(&[x, y, z], &|v| adapt(prec, start(prec), cap(prec), &|p| rf_at([&v[0], &v[1], &v[2]], p)))
}

pub fn rc(x: &Ball, y: &Ball, prec: u64) -> R<Ball> {
    check_prec(prec)?;
    ladder(prec, x.is_exact() && y.is_exact(), &|w| rc_once(x, y, w))
}
fn rc_once(x: &Ball, y: &Ball, prec: u64) -> R<Ball> {
    check_ball(x)?;
    check_ball(y)?;
    let pv = sign_of_last(y)?;
    check_real(&[x])?;
    if pv {
        if place(x) == Place::Zero {
            return Ok(Ball::zero());
        }
        if place(x) == Place::Touches {
            return Err(Error::ReachesCut);
        }
        let q = y.neg();
        return adapt(prec, start(prec), cap(prec), &|p| rc_pv_at(x, &q, p));
    }
    at_ends(&[x, y], &|v| adapt(prec, start(prec), cap(prec), &|p| rc_at(&v[0], &v[1], p)))
}

/// RD(x, y, z) = RJ(x, y, z, z).
pub fn rd(x: &Ball, y: &Ball, z: &Ball, prec: u64) -> R<Ball> {
    check_prec(prec)?;
    ladder(prec, x.is_exact() && y.is_exact() && z.is_exact(), &|w| rd_once(x, y, z, w))
}
fn rd_once(x: &Ball, y: &Ball, z: &Ball, prec: u64) -> R<Ball> {
    for b in [x, y, z] {
        check_ball(b)?;
    }
    check_real(&[x, y, z])?;
    if sign_of_last(z)? {
        return Err(Error::OnCut);
    }
    at_ends(&[x, y, z], &|v| adapt(prec, start(prec), cap(prec), &|p| rd_at([&v[0], &v[1], &v[2]], p)))
}

/// Whether a <= b by the midpoints.
fn mid_le(a: &Ball, b: &Ball) -> bool {
    let ((am, ae), (bm, be)) = (a.mid(), b.mid());
    cmp_dyadic(&am, ae, &bm, be) != Ordering::Greater
}

fn sorted<'a>(x: &'a Ball, y: &'a Ball, z: &'a Ball) -> [&'a Ball; 3] {
    let mut v = [x, y, z];
    if !mid_le(v[0], v[1]) {
        v.swap(0, 1);
    }
    if !mid_le(v[1], v[2]) {
        v.swap(1, 2);
    }
    if !mid_le(v[0], v[1]) {
        v.swap(0, 1);
    }
    v
}

/// The principal value RJ(x, y, z, -q) by Carlson 1995, eq. 33; y is the middle one.
pub(crate) fn rj_pv_at(x: &Ball, y: &Ball, z: &Ball, q: &Ball, p: u64) -> R<Ball> {
    let [x, y, z] = sorted(x, y, z);
    let yq = y.add(q, p);
    let py = or_undetermined(z.sub(y, p).mul(&y.sub(x, p), p).div(&yq, p))?;
    let pp = y.add(&py, p);
    if !pp.is_positive() {
        return Err(Error::Undetermined);
    }
    let mut s = rf_at([x, y, z], p)?.mul_i64(-3, p);
    if !ball_is_zero(&py) {
        s = s.add(&py.mul(&rj_at([x, y, z], &pp, p)?, p), p);
    }
    if place(x) != Place::Zero {
        let pq = pp.mul(q, p);
        let t = x.mul(z, p).add(&pq, p);
        let f = or_undetermined(x.mul(y, p).mul(z, p).div(&t, p))?;
        s = s.add(&root(&f, p)?.mul(&rc_at(&t, &pq, p)?, p).mul_i64(3, p), p);
    }
    or_undetermined(s.div(&yq, p))
}

pub fn rj(x: &Ball, y: &Ball, z: &Ball, p: &Ball, prec: u64) -> R<Ball> {
    check_prec(prec)?;
    ladder(prec, x.is_exact() && y.is_exact() && z.is_exact() && p.is_exact(), &|w| rj_once(x, y, z, p, w))
}
fn rj_once(x: &Ball, y: &Ball, z: &Ball, p: &Ball, prec: u64) -> R<Ball> {
    for b in [x, y, z, p] {
        check_ball(b)?;
    }
    check_real(&[x, y, z])?;
    if sign_of_last(p)? {
        if [x, y, z].iter().any(|b| place(b) == Place::Touches) {
            return Err(Error::ReachesCut);
        }
        let q = p.neg();
        let c = if [x, y, z, p].iter().all(|b| b.is_exact()) { cap(prec) } else { 2 * start(prec) };
        return adapt(prec, start(prec), c, &|w| rj_pv_at(x, y, z, &q, w));
    }
    at_ends(&[x, y, z, p], &|v| adapt(prec, start(prec), cap(prec), &|w| rj_at([&v[0], &v[1], &v[2]], &v[3], w)))
}

pub fn rg(x: &Ball, y: &Ball, z: &Ball, prec: u64) -> R<Ball> {
    check_prec(prec)?;
    ladder(prec, x.is_exact() && y.is_exact() && z.is_exact(), &|w| rg_once(x, y, z, w))
}
fn rg_once(x: &Ball, y: &Ball, z: &Ball, prec: u64) -> R<Ball> {
    for b in [x, y, z] {
        check_ball(b)?;
    }
    match check_real(&[x, y, z]) {
        Ok(()) | Err(Error::TwoZeros) => {}
        Err(e) => return Err(e),
    }
    at_ends(&[x, y, z], &|v| {
        let [a, b, c] = sorted(&v[0], &v[1], &v[2]);
        if ball_is_zero(b) {
            return Ok(root(c, prec + 8)?.shift(-1));
        }
        adapt(prec, start(prec), cap(prec), &|p| rg_at(a, c, b, p))
    })
}

// ------------------------------------------------------------------ complex arguments

fn is_real(z: &CBall) -> bool {
    ball_is_zero(&z.im)
}
fn exact(z: &CBall) -> bool {
    z.re.is_exact() && z.im.is_exact()
}
fn same(a: &Ball, b: &Ball) -> bool {
    let ((am, ae), (bm, be)) = (a.mid(), b.mid());
    a.is_exact() && b.is_exact() && cmp_dyadic(&am, ae, &bm, be) == Ordering::Equal
}
/// Exactly conjugate (both exact).
fn conjugate(a: &CBall, b: &CBall) -> bool {
    same(&a.re, &b.re) && same(&a.im, &b.im.neg())
}
/// The arguments with an exactly conjugate pair first and an exact real number last, if they are so.
fn paired<'a>(x: &'a CBall, y: &'a CBall, z: &'a CBall) -> Option<[&'a CBall; 3]> {
    [[x, y, z], [x, z, y], [y, z, x]].into_iter().find(|[a, b, c]| is_real(c) && exact(c) && conjugate(a, b))
}

/// Finite, moderate exponents, and off the cut or 0. Counts the zeros.
fn check_complex(v: &[&CBall]) -> R<usize> {
    let mut zeros = 0;
    for z in v {
        check_ball(&z.re)?;
        check_ball(&z.im)?;
    }
    for z in v {
        if z.is_zero() {
            zeros += 1;
        } else if !z.re.is_positive() && !z.im.is_nonzero() {
            return Err(if is_real(z) && z.re.is_negative() { Error::OnCut } else { Error::ReachesCut });
        }
    }
    Ok(zeros)
}

/// Bound of |f(z) - f(z')| for z in the balls v, z' their midpoints (SPEC.md, "Wide complex balls"); infinite if a ball
/// comes too near 0 or the cut. `half[i]` is twice the exponent of argument i in the integrand; `moduli` is the
/// function itself for real arguments. `rg`: SPEC.md, "RG".
fn variation(v: &[CBall], half: &[u64], rg: bool, moduli: &dyn Fn(&[Ball]) -> R<Ball>) -> Mag {
    let of = |m: Mag| m.to_dyadic().map_or_else(Ball::indeterminate, |(m, e)| Ball::exact(m, e));
    let mut low = Vec::new();
    // C = prod cos^(-half/2): C^4 = prod (cos^2)^(-half)
    let mut c4 = Mag::pow2(0);
    let mut slope = Mag::ZERO;
    for (z, h) in v.iter().zip(half) {
        if z.is_zero() {
            low.push(Ball::zero());
            continue;
        }
        let l = z.re.lower_abs().max(z.im.lower_abs());
        let c2 = half_cos2(z);
        if l.is_zero() || c2.is_zero() {
            return Mag::INF;
        }
        for _ in 0..*h {
            c4 = c4.mul(Mag::pow2(0).div(c2));
        }
        let rho = z.re.rad().add(z.im.rad()).mul(Mag::pow2(0).div(c2).sqrt());
        // rho/(4 cos), or half rho/(2 l cos)
        slope = slope.add(if rg { rho.mul_2exp(-2) } else { rho.mul_u64(*h).div(l).mul_2exp(-1) });
        low.push(of(l));
    }
    moduli(&low).map_or(Mag::INF, |f| f.upper_abs().mul(c4.sqrt().sqrt()).mul(slope))
}

/// For arguments with radii: f(midpoints) and the bound of the change.
fn mean_value(v: &[&CBall], half: &[u64], at_mid: &dyn Fn(&[CBall]) -> R<CBall>, moduli: &dyn Fn(&[Ball]) -> R<Ball>) -> R<CBall> {
    let mid = |b: &Ball| {
        let (m, e) = b.mid();
        Ball::exact(m, e)
    };
    let v: Vec<CBall> = v.iter().map(|z| (*z).clone()).collect();
    let change = variation(&v, half, false, moduli);
    if change.is_inf() {
        return Err(Error::Undetermined);
    }
    Ok(at_mid(&v.iter().map(|z| CBall::new(mid(&z.re), mid(&z.im))).collect::<Vec<_>>())?.add_error(change))
}

/// Bound of |Im f| at exact arguments near a point where f is real: all arguments replaced by their real parts, or one
/// of `pairs` by conjugates and the others by their real parts (SPEC.md, "Small parts"). Infinite if there is none.
fn near_real(v: &[&CBall], pairs: &[(usize, usize)], half: &[u64], rg: bool, moduli: &dyn Fn(&[Ball]) -> R<Ball>) -> Mag {
    // the ball about c that contains z
    let about = |c: CBall, z: &CBall| {
        let (x, y) = (c.re.sub(&z.re, 64).upper_abs(), c.im.sub(&z.im, 64).upper_abs());
        CBall::new(c.re.add_error(x), c.im.add_error(y))
    };
    let bound = |pair: Option<(usize, usize)>| {
        let mut w = Vec::new();
        for (i, z) in v.iter().enumerate() {
            w.push(match pair {
                Some((j, _)) if i == j => (*z).clone(),
                Some((j, k)) if i == k => about(CBall::new(v[j].re.clone(), v[j].im.neg()), z),
                _ if z.re.is_positive() || z.is_zero() => about(CBall::real(z.re.clone()), z),
                _ => return Mag::INF,
            });
        }
        variation(&w, half, rg, moduli)
    };
    if !v.iter().all(|z| exact(z)) {
        return Mag::INF;
    }
    pairs.iter().fold(bound(None), |m, p| Ord::min(m, bound(Some(*p))))
}

/// All arguments (but zeros) strictly in the left half plane on one side of the axis: their negatives, and whether that
/// is the upper side. f(z) = e^(-+i pi d) f(-z) for f of degree -d there (SPEC.md, "Small parts").
fn turned(v: &[&CBall]) -> Option<(Vec<CBall>, bool)> {
    let all = |f: &dyn Fn(&CBall) -> bool| v.iter().all(|z| z.is_zero() || (z.re.is_negative() && f(z)));
    let up = all(&|z| z.im.is_positive());
    if up || all(&|z| z.im.is_negative()) { Some((v.iter().map(|z| z.neg()).collect(), up)) } else { None }
}
/// i z or -i z
fn times_i(z: CBall, plus: bool) -> CBall {
    z.quarters(if plus { 1 } else { -1 })
}

/// The better of the direct enclosure and, for arguments with radii, the mean value form.
fn tighter(v: &[&CBall], direct: R<CBall>, other: &dyn Fn() -> R<CBall>) -> R<CBall> {
    if v.iter().all(|z| exact(z)) {
        return direct;
    }
    match (direct, other()) {
        (Ok(a), Ok(b)) => Ok(if a.bits() >= b.bits() { a } else { b }),
        (Err(Error::Undetermined), Ok(b)) => Ok(b),
        (a, _) => a,
    }
}

fn force_real(v: CBall, real: bool) -> CBall {
    if real { CBall::real(v.re) } else { v }
}

/// Twice the exponents of the arguments in each integrand.
const RF_HALF: [u64; 3] = [1, 1, 1];
const RC_HALF: [u64; 2] = [1, 2];
const RD_HALF: [u64; 3] = [1, 1, 3];
const RJ_HALF: [u64; 4] = [1, 1, 1, 2];
const PAIRS: [(usize, usize); 3] = [(0, 1), (0, 2), (1, 2)];

pub fn rf_c(x: &CBall, y: &CBall, z: &CBall, prec: u64) -> R<CBall> {
    check_prec(prec)?;
    ladder(prec, exact(x) && exact(y) && exact(z), &|w| rf_c_once(x, y, z, w))
}
fn rf_c_once(x: &CBall, y: &CBall, z: &CBall, prec: u64) -> R<CBall> {
    if is_real(x) && is_real(y) && is_real(z) {
        return Ok(CBall::real(rf(&x.re, &y.re, &z.re, prec)?));
    }
    if check_complex(&[x, y, z])? > 1 {
        return Err(Error::TwoZeros);
    }
    let pair = paired(x, y, z);
    let v = pair.unwrap_or([x, y, z]);
    if let Some((w, up)) = turned(&[x, y, z]) {
        return Ok(times_i(rf_c_once(&w[0], &w[1], &w[2], prec)?, !up));
    }
    let moduli = |m: &[Ball]| rf(&m[0], &m[1], &m[2], 40);
    let small = || near_real(&[x, y, z], &PAIRS, &RF_HALF, false, &moduli);
    let direct = adapt_c(prec, start(prec), cap_c(prec, &[x, y, z]), &small, &|p| Ok(force_real(rf_pair(v, pair.is_some(), p)?, pair.is_some())));
    tighter(&[x, y, z], direct, &|| mean_value(&[x, y, z], &RF_HALF, &|m| rf_c(&m[0], &m[1], &m[2], prec), &moduli))
}

/// y real and negative: the principal value, x >= 0 or complex off the cut.
pub fn rc_c(x: &CBall, y: &CBall, prec: u64) -> R<CBall> {
    check_prec(prec)?;
    ladder(prec, exact(x) && exact(y), &|w| rc_c_once(x, y, w))
}
fn rc_c_once(x: &CBall, y: &CBall, prec: u64) -> R<CBall> {
    if is_real(x) && is_real(y) {
        return Ok(CBall::real(rc(&x.re, &y.re, prec)?));
    }
    if y.is_zero() {
        return Err(Error::Pole);
    }
    check_complex(&[x])?;
    if is_real(y) {
        check_ball(&y.re)?;
        if sign_of_last(&y.re)? {
            let q = CBall::real(y.re.neg());
            return adapt_c(prec, start(prec), cap_c(prec, &[x, y]), &|| Mag::INF, &|p| rc_pv_at(x, &q, p));
        }
    }
    check_complex(&[y])?;
    if let Some((w, up)) = turned(&[x, y]) {
        return Ok(times_i(rc_c_once(&w[0], &w[1], prec)?, !up));
    }
    let moduli = |m: &[Ball]| rc(&m[0], &m[1], 40);
    let small = || near_real(&[x, y], &[], &RC_HALF, false, &moduli);
    let direct = adapt_c(prec, start(prec), cap_c(prec, &[x, y]), &small, &|p| rc_at(x, y, p));
    tighter(&[x, y], direct, &|| mean_value(&[x, y], &RC_HALF, &|m| rc_c(&m[0], &m[1], prec), &moduli))
}

pub fn rd_c(x: &CBall, y: &CBall, z: &CBall, prec: u64) -> R<CBall> {
    check_prec(prec)?;
    ladder(prec, exact(x) && exact(y) && exact(z), &|w| rd_c_once(x, y, z, w))
}
fn rd_c_once(x: &CBall, y: &CBall, z: &CBall, prec: u64) -> R<CBall> {
    if is_real(x) && is_real(y) && is_real(z) {
        return Ok(CBall::real(rd(&x.re, &y.re, &z.re, prec)?));
    }
    let zeros = check_complex(&[x, y, z])?;
    if zeros > 1 {
        return Err(Error::TwoZeros);
    }
    if z.is_zero() {
        return Err(Error::Pole);
    }
    let real = is_real(z) && exact(z) && conjugate(x, y);
    if let Some((w, up)) = turned(&[x, y, z]) {
        return Ok(times_i(rd_c_once(&w[0], &w[1], &w[2], prec)?, up));
    }
    let moduli = |m: &[Ball]| rd(&m[0], &m[1], &m[2], 40);
    let small = || near_real(&[x, y, z], &PAIRS[..1], &RD_HALF, false, &moduli);
    let direct = adapt_c(prec, start(prec), cap_c(prec, &[x, y, z]), &small, &|p| Ok(force_real(rd_pair([x, y, z], real, p)?, real)));
    tighter(&[x, y, z], direct, &|| mean_value(&[x, y, z], &RD_HALF, &|m| rd_c(&m[0], &m[1], &m[2], prec), &moduli))
}

pub fn rg_c(x: &CBall, y: &CBall, z: &CBall, prec: u64) -> R<CBall> {
    check_prec(prec)?;
    ladder(prec, exact(x) && exact(y) && exact(z), &|w| rg_c_once(x, y, z, w))
}
fn rg_c_once(x: &CBall, y: &CBall, z: &CBall, prec: u64) -> R<CBall> {
    if is_real(x) && is_real(y) && is_real(z) {
        return Ok(CBall::real(rg(&x.re, &y.re, &z.re, prec)?));
    }
    let zeros = check_complex(&[x, y, z])?;
    if let Some((w, up)) = turned(&[x, y, z]) {
        return Ok(times_i(rg_c_once(&w[0], &w[1], &w[2], prec)?, up));
    }
    let mut v = [x, y, z];
    v.sort_by(|a, b| a.upper().cmp(&b.upper()));
    if zeros == 2 {
        return adapt(prec, start(prec), cap_c(prec, &v), &|p| Ok(root(v[2], p)?.shift(-1)));
    }
    let real = paired(x, y, z).is_some();
    let small = || near_real(&v, &PAIRS, &RF_HALF, true, &|m| rf(&m[0], &m[1], &m[2], 40));
    adapt_c(prec, start(prec), cap_c(prec, &v), &small, &|p| Ok(force_real(rg_at(v[0], v[2], v[1], p)?, real)))
}

/// Whether the box contains a point of the classes A, B, C of SPEC.md, "Domain of RJ".
fn has_carlson_point(v: [&CBall; 3], p: &CBall) -> bool {
    let right = |b: &Ball| ball_is_zero(b) || b.is_positive() || !b.is_negative();
    // A: Re p > 0 somewhere, strictly
    let nowhere = matches!(place(&p.re.neg()), Place::Zero | Place::Touches | Place::Positive);
    if v.iter().all(|z| right(&z.re)) && !nowhere {
        return true;
    }
    // (a point that is real and >= 0)
    let nonneg = |z: &CBall| z.im.contains_zero() && right(&z.re);
    if v.iter().all(|z| nonneg(z)) {
        return true;
    }
    let conj = |a: &CBall, b: &CBall| !a.is_zero() && !b.is_zero() && a.re.overlaps(&b.re) && a.im.overlaps(&b.im.neg());
    [(0, 1, 2), (0, 2, 1), (1, 2, 0)].iter().any(|&(i, j, k)| nonneg(v[k]) && conj(v[i], v[j]))
}

/// RJ; `Undetermined` outside Carlson's conditions (SPEC.md, "Domain of RJ").
pub fn rj_c(x: &CBall, y: &CBall, z: &CBall, p: &CBall, prec: u64) -> R<CBall> {
    check_prec(prec)?;
    ladder(prec, exact(x) && exact(y) && exact(z) && exact(p), &|w| rj_c_once(x, y, z, p, w))
}
fn rj_c_once(x: &CBall, y: &CBall, z: &CBall, p: &CBall, prec: u64) -> R<CBall> {
    let xyz_real = is_real(x) && is_real(y) && is_real(z);
    if xyz_real && is_real(p) {
        return Ok(CBall::real(rj(&x.re, &y.re, &z.re, &p.re, prec)?));
    }
    if check_complex(&[x, y, z])? > 1 {
        return Err(Error::TwoZeros);
    }
    if p.is_zero() {
        return Err(Error::Pole);
    }
    if is_real(p) && p.re.is_negative() {
        // (no principal value for complex x, y, z)
        check_ball(&p.re)?;
        return Err(if exact(p) { Error::OnCut } else { Error::ReachesCut });
    }
    check_complex(&[p])?;
    let equal = |a: &CBall| same(&a.re, &p.re) && same(&a.im, &p.im);
    for (a, b, c) in [(x, y, z), (x, z, y), (y, z, x)] {
        if equal(c) {
            return rd_c(a, b, c, prec);
        }
    }
    if !has_carlson_point([x, y, z], p) {
        return Err(Error::Undetermined);
    }
    let pair = paired(x, y, z);
    let v = pair.unwrap_or([x, y, z]);
    let real = is_real(p) && exact(p) && pair.is_some();
    let moduli = |m: &[Ball]| rj(&m[0], &m[1], &m[2], &m[3], 40);
    let small = || near_real(&[x, y, z, p], &PAIRS, &RJ_HALF, false, &moduli);
    let direct = adapt_c(prec, start(prec), cap_c(prec, &[x, y, z, p]), &small, &|w| Ok(force_real(rj_pair(v, pair.is_some(), p, w)?, real)));
    let f = |m: &[CBall]| rj_c(&m[0], &m[1], &m[2], &m[3], prec);
    tighter(&[x, y, z, p], direct, &|| mean_value(&[x, y, z, p], &RJ_HALF, &f, &moduli))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn b(x: f64) -> Ball {
        Ball::from_f64_exact(x).unwrap()
    }

    /// `variation` against its formula worked out in doubles: not below it, and not far above.
    #[test]
    fn variation_is_its_formula() {
        let rel = 1e-6;
        for (args, half) in [
            (vec![(1.0, 2.0), (-3.0, 1.0), (0.5, 0.0)], vec![1, 1, 1]),
            (vec![(1.0, 2.0), (0.1, 0.1), (-0.5, -0.4)], vec![1, 1, 3]),
            (vec![(0.0, 2.0), (-3.0, 1.0)], vec![1, 2]),
            (vec![(1.0, 2.0), (3.0, 1.0), (0.5, 0.0), (-1.0, 6.0)], vec![1, 1, 1, 2]),
        ] {
            let box_of = |&(x, y): &(f64, f64)| {
                let r = b(rel * f64::hypot(x, y)).upper_abs();
                CBall::new(b(x).add_error(r), b(y).add_error(r))
            };
            let v: Vec<CBall> = args.iter().map(box_of).collect();
            for rg in [false, true] {
                let got = variation(&v, &half, rg, &|_| Ok(b(7.0)));
                let cos = |&(x, y): &(f64, f64)| (f64::atan2(y, x) / 2.0).cos();
                let c: f64 = args.iter().zip(&half).map(|(z, h)| cos(z).powf(-(*h as f64) / 2.0)).product();
                // (2 rho: both radii)
                let slope: f64 = args.iter().zip(&half).map(|(z, h)| 2.0 * rel / cos(z) * if rg { z.0.hypot(z.1) / 4.0 } else { *h as f64 / 2.0 }).sum();
                let (got, want) = (Ball::zero().add_error(got).rad_f64_approx(), 7.0 * c * slope);
                assert!(got >= want * 0.99999 && got < 12.0 * want, "{args:?} {rg}: {got} {want}");
            }
        }
    }

    /// The bound of a small imaginary part holds, and is of its size.
    #[test]
    fn bounds_of_small_parts() {
        let c = |x: f64, y: f64| CBall::new(b(x), b(y));
        let t = 1e-12;
        let f3 = |f: fn(&Ball, &Ball, &Ball, u64) -> R<Ball>| move |m: &[Ball]| f(&m[0], &m[1], &m[2], 40);
        for v in [[c(1.0, t), c(2.0, t), c(3.0, 0.0)], [c(1.0, 1.0), c(1.0, t - 1.0), c(2.0, t)], [c(-1.0, 1.0), c(-1.0, -1.0), c(2.0, -t)]] {
            let r = [&v[0], &v[1], &v[2]];
            for (name, bound, w) in [
                ("rf", near_real(&r, &PAIRS, &[1, 1, 1], false, &f3(rf)), rf_c(r[0], r[1], r[2], 60)),
                ("rd", near_real(&r, &PAIRS[..1], &[1, 1, 3], false, &f3(rd)), rd_c(r[0], r[1], r[2], 60)),
                ("rg", near_real(&r, &PAIRS, &[1, 1, 1], true, &f3(rf)), rg_c(r[0], r[1], r[2], 60)),
            ] {
                let im = w.unwrap().im.upper_abs();
                assert!(im <= bound && bound < Mag::pow2(-30), "{name}: {im:?} {bound:?}");
            }
        }
        // no such point near by
        let far = [c(-1.0, 2.0), c(-1.0, 1.0), c(3.0, 0.0)];
        assert!(near_real(&[&far[2], &far[0], &c(-1.0, 0.5)], &PAIRS[..1], &[1, 1, 3], false, &f3(rd)).is_inf());
    }

    /// RD falls like z^(-3/2) log z for large z: the bound with a smaller weight would be too small.
    #[test]
    fn weights_of_the_arguments() {
        let z = Ball::one().mul_2exp(20_000);
        let r = Ball::one().mul_2exp(19_970);
        let v = [CBall::real(b(1.0)), CBall::real(b(2.0)), CBall::real(z.add_error(r.upper_abs()))];
        let change = rd(&b(1.0), &b(2.0), &z.sub(&r, 200), 100).unwrap().sub(&rd(&b(1.0), &b(2.0), &z, 100).unwrap(), 100);
        assert!(variation(&v, &RD_HALF, false, &|m| rd(&m[0], &m[1], &m[2], 40)) > change.upper_abs());
    }
}
