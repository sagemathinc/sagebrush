//! Sequences over orders.
use crate::num::*;
use crate::*;

/// Why a sequence has no values, or not all.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Halt {
    /// `stop` said so
    Stopped,
    /// the order or the argument is outside the range of SPEC.md, or more orders than an address can count
    Range,
}

/// D_w(x) for w = v - trunc(v), one step at a time towards v, and v itself last (|trunc v| + 1 pairs): SciPy's
/// pbdv_seq.  None if v is not finite or outside the range of orders.
pub fn pcfd_seq(v: f64, x: f64) -> Option<Vec<Pair>> {
    pcfd_seq_with(v, x, &Options::default())
}
pub fn pcfd_seq_with(v: f64, x: f64, o: &Options) -> Option<Vec<Pair>> {
    all(Fun::U, v, x, o)
}
/// The same for V_w(x): SciPy's pbvv_seq
pub fn pcfvv_seq(v: f64, x: f64) -> Option<Vec<Pair>> {
    pcfvv_seq_with(v, x, &Options::default())
}
pub fn pcfvv_seq_with(v: f64, x: f64, o: &Options) -> Option<Vec<Pair>> {
    all(Fun::V, v, x, o)
}
/// D at the n + 1 orders v - trunc(v) + i, or - i for v < 0 (`pcfd_seq`: n = |trunc v|), handed over one pair at a time:
/// `put(i, pair)` once for each i from 0 to n, from either end.
/// `stop` is asked before every direct value and at least at every 256th order.
pub fn pcfd_seq_into(v: f64, n: usize, x: f64, o: &Options, put: &mut dyn FnMut(usize, &Pair), stop: &mut dyn FnMut() -> bool) -> Result<(), Halt> {
    seq(Fun::U, v, n, x, o, put, stop)
}
/// The same for V_v.
pub fn pcfvv_seq_into(v: f64, n: usize, x: f64, o: &Options, put: &mut dyn FnMut(usize, &Pair), stop: &mut dyn FnMut() -> bool) -> Result<(), Halt> {
    seq(Fun::V, v, n, x, o, put, stop)
}

/// |trunc v|, if a sequence to v has a length
fn last(v: f64) -> Option<usize> {
    (v.abs() <= MAX_ORDER && v.abs() < (usize::MAX / 2) as f64).then_some(v.abs() as usize)
}

fn all(f: Fun, v: f64, x: f64, o: &Options) -> Option<Vec<Pair>> {
    let n = last(v)?;
    let mut out = Vec::new();
    out.try_reserve_exact(n + 1).ok()?;
    // (a million entries take tens of milliseconds to fill: a stop request is looked at on the way)
    for i in 0..=n {
        if i % 4096 == 0 {
            sagebrush_interrupt::check();
        }
        out.push(nan(Status::Failed));
    }
    seq(f, v, n, x, o, &mut |i, p| out[i] = *p, &mut || false).ok()?;
    Some(out)
}

fn seq(f: Fun, v: f64, n: usize, x: f64, o: &Options, put: &mut dyn FnMut(usize, &Pair), stop: &mut dyn FnMut() -> bool) -> Result<(), Halt> {
    if !(v.is_finite() && n as f64 <= MAX_ORDER) {
        return Err(Halt::Range);
    }
    let dir = if v < 0.0 { -1.0 } else { 1.0 };
    let v0 = v - v.trunc();
    // entry i has order v0 + dir i, that is a = -v0 - (dir i + 1/2)
    let par = |i: usize| Par { u: -v0, h: -dir * i as f64 - 0.5 };
    let single = |i: usize| run(f, par(i), x, o);
    // the direction in which the recurrence is kind: SPEC.md, "Sequences"
    let up_in_a = (f == Fun::V) == (x >= 0.0);
    let forward = up_in_a == (dir < 0.0);
    let at = |k: usize| if forward { k } else { n - k };
    let fast = |i: usize| -> Option<Pt<E>> {
        if x.is_nan() || x.abs() > 1e4 {
            return None;
        }
        // (the routes and their order as in `drive`)
        let a = par(i).about();
        let routes: &[bool] = match x < 0.0 && x * x + 4.0 * a > 0.0 {
            true if a < 0.0 && f == Fun::U => &[true, false],
            true => &[false, true],
            false => &[false],
        };
        routes.iter().find_map(|&s| {
            let mut w = Work { max: o.max_steps.min(100_000_000), used: 0 };
            let r = attempt::<E>(f, par(i), x, s, 100, &mut w)?;
            (r.0.v.bits().min(r.1.v.bits()) >= WANT).then(|| Pt::new(r.0, r.1))
        })
    };
    let xe = E::f(x);
    let half = E::f(0.5);
    let mut k = 0;
    while k <= n {
        // y_k and y_(k+1) from one value and its derivative, then the three-term recurrence, as long as the bits last
        let start = k;
        if stop() {
            return Err(Halt::Stopped);
        }
        if let Some(p) = fast(at(k)) {
            // S_a = the function of order a.  U: U' = -x U/2 - (a + 1/2) U_(a+1) = x U/2 - U_(a-1);
            // V: V' = x V/2 + (a - 1/2) V_(a-1) = -x V/2 + V_(a+1)
            let hx = xe.mul(&half, 0);
            let (mut e, mut y, mut d) = (p.e, p.y, p.d);
            loop {
                let s = Sc { v: y, e }.trim();
                let t = Sc { v: d, e }.trim();
                if s.v.bits() < WANT || t.v.bits() < WANT {
                    break;
                }
                put(at(k), &Pair { f: eval(&s, o.scaled), d: eval(&t, o.scaled), bits: 100, steps: 1 });
                k += 1;
                if (k - start) % 256 == 0 && stop() {
                    return Err(Halt::Stopped);
                }
                if k > n {
                    break;
                }
                let b = par(at(k - 1));
                let q = hx.mul(&y, 0);
                // the neighbour, and its derivative by the relation that leads back
                let (z, c) = match (f, up_in_a) {
                    (Fun::U, false) => (q.sub(&d, 0), E::f(0.0)),
                    (Fun::U, true) => (q.add(&d, 0).neg(), E::sum2(b.u, b.h + 0.5)),
                    (_, true) => (q.add(&d, 0), E::f(0.0)),
                    (_, false) => (d.sub(&q, 0), E::sum2(b.u, b.h - 0.5)),
                };
                if (f, up_in_a) == (Fun::U, true) || (f, up_in_a) == (Fun::V, false) {
                    // (z is the neighbour times c)
                    if c.mid() == 0.0 {
                        break;
                    }
                    let z = z.div(&c, 0);
                    // U_(a+1)' = x U_(a+1)/2 - U_a;  V_(a-1)' = -x V_(a-1)/2 + V_a
                    d = if f == Fun::U { hx.mul(&z, 0).sub(&y, 0) } else { y.sub(&hx.mul(&z, 0), 0) };
                    y = z;
                } else {
                    // U_(a-1)' = -x U_(a-1)/2 - (a - 1/2) U_a;  V_(a+1)' = x V_(a+1)/2 + (a + 1/2) V_a
                    let g = if f == Fun::U { E::sum2(b.u, b.h - 0.5) } else { E::sum2(b.u, b.h + 0.5) };
                    let m = hx.mul(&z, 0);
                    d = if f == Fun::U { m.add(&g.mul(&y, 0), 0).neg() } else { m.add(&g.mul(&y, 0), 0) };
                    y = z;
                }
                let l = y.size().lg().max(d.size().lg());
                if l.is_finite() && l.abs() > 40.0 {
                    let j = l as i64;
                    y = y.shift(-j);
                    d = d.shift(-j);
                    e = e.saturating_add(j);
                }
                sagebrush_interrupt::check();
            }
        }
        if k == start {
            put(at(k), &single(at(k)));
            k += 1;
        }
    }
    Ok(())
}

/// A complex value: |re - Re f|, |im - Im f| <= err
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CEval {
    pub re: f64,
    pub im: f64,
    pub err: (f64, f64),
    pub status: Status,
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CPair {
    pub f: CEval,
    pub d: CEval,
}

/// The largest |x|, |y| of `pcfd_int_c`: |z^2 / 4| stays below 2^60, and so within the exponents of the arithmetic.
const MAX_Z: f64 = 2147483648.0;

/// D_0(z), ..., D_n(z) and their derivatives for complex z = x + iy, by the finite recurrence in balls: SciPy's
/// pbdn_seq.  None if |x| or |y| is above 2^31 or not a number.
pub fn pcfd_int_c(n: usize, x: f64, y: f64) -> Option<Vec<CPair>> {
    let none = CEval { re: f64::NAN, im: f64::NAN, err: (f64::INFINITY, f64::INFINITY), status: Status::Failed };
    let mut out = Vec::new();
    out.try_reserve_exact(n.checked_add(1)?).ok()?;
    out.resize(n + 1, CPair { f: none, d: none });
    pcfd_int_c_into(n, x, y, &mut |i, p| out[i] = *p, &mut || false).ok()?;
    Some(out)
}

/// `pcfd_int_c` handed over one pair at a time: `put(k, pair)`, again from k = 0 for each precision tried, the last one
/// valid.  `stop` is asked before every order.
pub fn pcfd_int_c_into(n: usize, x: f64, y: f64, put: &mut dyn FnMut(usize, &CPair), stop: &mut dyn FnMut() -> bool) -> Result<(), Halt> {
    if !(x.abs() <= MAX_Z && y.abs() <= MAX_Z) {
        return Err(Halt::Range);
    }
    // the recurrence loses at most about 2.9 n bits (SPEC.md, "Sequences"); far beyond that, what is still missing is
    // a value that is 0 in all but name
    let most = (n as u64).saturating_mul(16).max(60_000);
    let mut p = 128u64;
    while !int_c(n, x, y, p, p > most, put, stop)? {
        p *= 2;
    }
    Ok(())
}

/// Whether all are accurate (or `last`: then all are handed over anyway).
fn int_c(n: usize, x: f64, y: f64, p: u64, last: bool, put: &mut dyn FnMut(usize, &CPair), stop: &mut dyn FnMut() -> bool) -> Result<bool, Halt> {
    let f = |v: f64| <Ball as Re>::f(v);
    let z = C { re: f(x), im: f(y) };
    let hz = z.shift(-1);
    let g = z.mul(&z, p + 16).shift(-2).neg().exp(p + 16);
    let (mut a, mut b): (C<Ball>, C<Ball>) = (C::from_re(f(0.0)), C::from_re(f(1.0)));
    for k in 0..=n {
        sagebrush_interrupt::check();
        if stop() {
            return Err(Halt::Stopped);
        }
        // a = He_(k-1), b = He_k;  D_k' = e^(-z^2/4) (k He_(k-1) - z He_k / 2)
        let d = a.scale(&f(k as f64), p).sub(&hz.mul(&b, p), p);
        let (r, u) = cval(&b, &g, p);
        let (s, v) = cval(&d, &g, p);
        if !(u && v || last) {
            return Ok(false);
        }
        put(k, &CPair { f: r, d: s });
        let c = z.mul(&b, p).sub(&a.scale(&f(k as f64), p), p);
        a = b;
        b = c;
    }
    Ok(true)
}

/// v g as doubles, and whether it is accurate: together the two errors are below 0.51 ulp of |v g|, or both parts are far below every double
fn cval(v: &C<Ball>, g: &Sc<C<Ball>>, p: u64) -> (CEval, bool) {
    let q = v.mul(&g.v, p);
    let part = |r: &Ball| {
        let (m, k, r) = r.out();
        finish(m, k.saturating_add(g.e), r)
    };
    let ((a, ea, ..), (b, eb, ..)) = (part(&q.re), part(&q.im));
    let exact0 = |r: &Ball| r.is_exact() && r.contains_zero();
    let top = q.size().lg() + g.e as f64;
    let ok = q.bits() >= WANT || exact0(&q.re) && exact0(&q.im) || q.ok() && top < -1110.0;
    let status = if !ok {
        Status::Inaccurate
    } else if a.is_infinite() || b.is_infinite() {
        Status::Overflow
    } else if a.abs().max(b.abs()) < f64::MIN_POSITIVE && !(exact0(&q.re) && exact0(&q.im)) {
        Status::Underflow
    } else {
        Status::Ok
    };
    (CEval { re: a, im: b, err: (ea, eb), status }, ok)
}
