//! Derivatives along a line by extrapolated differences, with an error estimate (SPEC.md, section 2).
//!
//! `run` is the one engine: `derivative` calls it for f(x + t), `jacobian` for each column, `hessian` for each pair of variables.

use crate::float::{exponent, last_bit, ldexp, pow2, ulp};
use crate::weights::fd_weights;
use crate::Error;
use std::cell::Cell;
use std::rc::Rc;
use std::sync::OnceLock;

/// The factors of the error estimate were found by experiment for these orders, and for no others.
pub const MAX_K: usize = 8;
const U: f64 = f64::EPSILON / 2.0;
/// 2^-1074, the unit of the subnormal numbers
pub(crate) const TINY: f64 = f64::from_bits(1);
/// how many steps longer than a given `scale` are looked at for jumps; and how many at most, up to |x|, if f hardly changes over `scale`
const LONGER: i32 = 2;
const LONGEST: i32 = 12;
/// steps used at once, beyond the fewest that give the derivative
const EXTRA: usize = 6;
/// The steps are STEP 2^e. This number (tools/step_constant.py) keeps them away from the multiples of common periods: SPEC.md, section 2.
const STEP: f64 = 6918863926548139.0 / 9007199254740992.0;
/// The distances for more measurements of the noise, over the first one.
const FAR: [f64; 5] = [13.9, 23.9, 43.7, 97.3, 11027.3];
/// Where the polynomial behind a result is compared with f, in units of its smallest step; one-sided: the absolute values.
const PLACES: [f64; 6] = [0.7548776662466927, -0.5698402909980532, 0.3176721961719807, -0.1458980337503154, 0.0344418537486330, -0.0081306187557833];

/// Which side of x is used.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Direction {
    /// both sides, unless a bound or a non-finite value is in the way
    Auto,
    Central,
    Forward,
    Backward,
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Options {
    /// The first step is the largest allowed one <= this; `None`: about max(|x|, 1). Give the size over which f changes, if known.
    pub scale: Option<f64>,
    /// f is never called outside [lower, upper]
    pub lower: f64,
    pub upper: f64,
    pub direction: Direction,
    pub rtol: f64,
    pub atol: f64,
    /// a relative error of the values of f that the caller knows of; the measured noise is used where it is larger
    pub noise: f64,
    /// at most this many step sizes (4 or more) in one search
    pub max_levels: usize,
}
impl Default for Options {
    fn default() -> Self {
        Options { scale: None, lower: f64::NEG_INFINITY, upper: f64::INFINITY, direction: Direction::Auto, rtol: 1.4901161193847656e-8, atol: 0.0, noise: 0.0, max_levels: 64 }
    }
}
impl Options {
    pub(crate) fn check<E>(&self) -> Result<(), Error<E>> {
        if self.scale.is_some_and(|s| !(s > 0.0 && s.is_finite())) {
            return Err(Error::Option("scale"));
        }
        if !(self.rtol >= 0.0) {
            return Err(Error::Option("rtol"));
        }
        if !(self.atol >= 0.0) {
            return Err(Error::Option("atol"));
        }
        if !(self.noise >= 0.0 && self.noise.is_finite()) {
            return Err(Error::Option("noise"));
        }
        if self.max_levels < 4 {
            return Err(Error::Option("max_levels"));
        }
        if !(self.lower < self.upper) {
            return Err(Error::Bounds);
        }
        Ok(())
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    /// the error estimate is within the tolerance
    Converged,
    /// the estimate stands but is above the tolerance; smaller steps only add noise
    NoiseLimit,
    MaxLevels,
    /// the result contradicts the slope seen very close to x (or the two kinds of differences contradict each other)
    Inconsistent,
    /// the slopes on the two sides of x differ
    NotSmooth,
    /// no step gives a digit: values of f very close to x differ as much as those far away (noise, or an x too large for f's period), or the
    /// derivative is beyond the range. The error is infinite
    Unresolved,
    /// f(x) or every value near x isn't finite
    NonFinite,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Scheme {
    Central,
    Forward,
    Backward,
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Estimate {
    pub value: f64,
    /// estimate of |value - derivative|
    pub error: f64,
    pub status: Status,
    pub scheme: Scheme,
    /// the smallest step the value rests on (0 if none)
    pub step: f64,
    /// evaluations of f for this result (shared by the outputs of one function)
    pub nfev: usize,
}
impl Estimate {
    /// the error estimate stands (`Converged` or `NoiseLimit`) and is finite
    pub fn reliable(&self) -> bool {
        matches!(self.status, Status::Converged | Status::NoiseLimit) && self.error < f64::INFINITY
    }
    fn none(scheme: Scheme) -> Estimate {
        Estimate { value: f64::NAN, error: f64::INFINITY, status: Status::NonFinite, scheme, step: 0.0, nfev: 0 }
    }
}

/// The k-th derivative of f at x, 1 <= k <= 8.
pub fn derivative<E>(f: &mut dyn FnMut(f64) -> Result<f64, E>, x: f64, k: usize, opts: &Options, cancel: &dyn Fn() -> bool) -> Result<Estimate, Error<E>> {
    opts.check()?;
    if !(1..=MAX_K).contains(&k) {
        return Err(Error::Order);
    }
    if !x.is_finite() {
        return Err(Error::NotFinite);
    }
    if !(opts.lower <= x && x <= opts.upper) {
        return Err(Error::Bounds);
    }
    one(f, x, k, opts, cancel)
}

/// `derivative` for checked arguments. h^k mustn't leave the range, nor a multiple of f: for a large |x| (or scale) the variable is divided by a power of 2, and so is a value next to overflow.
pub(crate) fn one<E>(f: &mut dyn FnMut(f64) -> Result<f64, E>, x: f64, k: usize, o: &Options, cancel: &dyn Fn() -> bool) -> Result<Estimate, Error<E>> {
    let e = exponent(x.abs().max(o.scale.unwrap_or(1.0)));
    let s = if e as i64 * k as i64 > 400 { e } else { 0 };
    let down = |v: f64| ldexp(v, -s as i64);
    let mut c = 0i64; // (values are taken times 2^-c; known after the first one)
    let mut eval = |t: f64, v: &mut [f64], m: &mut [f64]| -> Result<bool, Error<E>> {
        let y = x + ldexp(t, s as i64);
        if !y.is_finite() || y < o.lower || y > o.upper {
            return Ok(false);
        }
        let w = f(y).map_err(Error::Callback)?;
        if t == 0.0 && w.is_finite() && w.abs() > pow2(960) {
            c = 128;
        }
        v[0] = if c == 0 { w } else { ldexp(w, -c) };
        (m[0], m[1]) = (v[0].abs(), 0.0);
        Ok(true)
    };
    if s == 0 {
        let r = Line::at(x, 1, k, o).run(&mut eval, o, cancel)?[0];
        if c == 0 {
            return Ok(r);
        }
        return Ok(rescaled(r, c, o));
    }
    // (an interval that isn't empty stays so: the bounds are at least an ulp of a large number apart, or far from it)
    let p = Options { scale: o.scale.map(|v| down(v).max(f64::MIN_POSITIVE)), lower: down(o.lower), upper: down(o.upper), atol: ldexp(o.atol, s as i64 * k as i64), ..*o };
    let r = Line::at(down(x), 1, k, &p).run(&mut eval, &p, cancel)?[0];
    Ok(rescaled(Estimate { step: ldexp(r.step, s as i64), ..r }, c - s as i64 * k as i64, o))
}
/// value and error times 2^e
fn rescaled(r: Estimate, e: i64, o: &Options) -> Estimate {
    let value = ldexp(r.value, e);
    if !value.is_finite() {
        return if r.value.is_finite() { Estimate { value, error: f64::INFINITY, status: Status::Unresolved, ..r } } else { r };
    }
    let error = ldexp(r.error, e) + lost(value);
    let status = if r.status == Status::Converged && !(error <= o.atol + o.rtol * value.abs()) { Status::NoiseLimit } else { r.status };
    Estimate { value, error, status, ..r }
}

/// The exponent of the largest step STEP 2^e <= s.
fn step_below(s: f64) -> i32 {
    if s == f64::INFINITY {
        return 1023;
    }
    let e = exponent(s) + 1;
    if step(e) <= s { e } else { e - 1 }
}
fn step(e: i32) -> f64 {
    STEP * pow2(e)
}

/// (values, magnitudes) at the offset t; false if the argument can't be used. n values; 2n magnitudes: |f|, and then a slope of f that the values don't show (0: they do), see `Row::arg`
pub(crate) type Eval<'a, E> = dyn FnMut(f64, &mut [f64], &mut [f64]) -> Result<bool, Error<E>> + 'a;

/// The room to the left and right for a search for jumps on one side. If the function has another form there, `form` says so while it is asked for that one.
pub(crate) struct Apart {
    pub room: [f64; 2],
    pub form: Option<Rc<Cell<bool>>>,
}

pub(crate) struct Line {
    pub n: usize,
    pub k: usize,
    /// room to the left and right of 0
    pub left: f64,
    pub right: f64,
    /// a mixed derivative: the room where jumps may be looked for on one side, further than the differences go
    pub apart: Option<Apart>,
    /// exponents of the first and the smallest step
    pub top: i32,
    pub bottom: i32,
    /// the exponent of the first step without a given scale
    pub usual: i32,
    /// and of the longest step at which a jump is looked for on one side: the same, but for the units of a Hessian
    pub reach: i32,
    /// distance of the values that measure the noise
    pub delta: f64,
    /// |x| in the units of t: a value may belong to an argument off by a rounding of x
    pub size: f64,
    /// where to look next when steps of size 1 lead nowhere: the exponent of |x|
    pub small: Option<i32>,
}

#[derive(Clone, Copy)]
struct Probe {
    /// all values are equal
    flat: bool,
    noise: f64,
    /// the slopes over 2 and 6 distances differ by a quarter and not by noise: a cusp or a jump, or f changes over such distances
    wild: bool,
    other: f64,
    /// largest |f| near x, and the largest |f(y) - f(x)|
    size: f64,
    spread: f64,
    slope: f64,
    slope_err: f64,
    /// |f(3d) + f(-3d) - 2 f(0)| / 3d, if there is a corner
    kink: Option<f64>,
    /// that corner is more than noise
    corner: bool,
}
#[derive(Clone, Copy)]
struct Row {
    h: f64,
    /// what is extrapolated, its noise
    g: f64,
    gn: f64,
    /// the same for the first derivative
    d: f64,
    dn: f64,
    /// the other half of the series: gives the derivative of order k + 1
    o: f64,
    /// what must be 0 at h = 0 (the mean of f(x+h) and f(x-h), or f(x+h), less f(x)) and its noise
    z: f64,
    zn: f64,
    /// 2u (|x| + h): how far the argument of a value may be off by a rounding, twice. Times the slope of f it is what the value is off by
    arg: f64,
    /// |slope| of f on this row
    slope: f64,
    /// how far f moved from f(x), and the range of f(y) - f(x)
    moved: f64,
    low: f64,
    high: f64,
}
#[derive(Clone, Copy)]
struct Best {
    value: f64,
    error: f64,
    /// more error: x off by a rounding
    shift: f64,
    /// f(x) is off the curve through the other values by much more than the noise
    apart: bool,
    /// what roundings of the arguments may add to `error`
    turned: f64,
    /// and how much an error of 1 in every value of f would
    lever: f64,
    /// the errors were falling, or at the noise: see `entry`
    sound: bool,
    misfit: f64,
    /// the part of `error` that is noise
    noise: f64,
    row: usize,
    step: f64,
    /// how many steps
    q: usize,
}
/// f(x + h), f(x - h) and their magnitudes (one-sided: the first only)
#[derive(Clone, Copy)]
struct Raw {
    h: f64,
    e: i32,
    plus: f64,
    minus: f64,
    size: (f64, f64),
    slope: f64,
}
impl Row {
    /// what `slope` makes of a rounding of the argument, in g (see `Line::row`)
    fn turned(&self, slope: f64, central: bool, k: usize) -> f64 {
        self.lever(central, k) * (self.arg * slope)
    }
    /// what an error of 1 in every value of f makes of g
    fn lever(&self, central: bool, k: usize) -> f64 {
        if !central { 2.0 } else if k % 2 == 1 { 1.0 / self.h } else { 2.0 / self.h / self.h }
    }
}
/// The largest slope of f on these rows and very close to x: a small one that is itself a product of roundings can't excuse itself.
fn steepest(rows: &[Row], pr: Option<Probe>) -> f64 {
    let near = pr.map_or(0.0, |p| p.slope.abs());
    rows.iter().fold(if near.is_finite() { near } else { 0.0 }, |a, r| a.max(r.slope))
}
struct State {
    /// every row so far, oldest first; None: a step that gave no finite value. `next`: the first one not used yet
    all: Vec<Option<Raw>>,
    next: usize,
    /// the values very close to x
    pr: Option<Probe>,
    /// the noise was measured a second time
    again: bool,
    /// and was larger, at this distance; closer to x the rounding errors don't show, but they are there
    veiled: f64,
    /// how often `verify` asked for more steps
    asked: usize,
    /// the last result that f contradicted at another point, see `verify`
    failed: Option<Estimate>,
    rows: Vec<Row>, // newest first
    previous: Vec<f64>,
    best: Option<Best>,
    /// the best among those that contradict the slope at the tiny scale
    refused: Option<Best>,
    /// the first derivative (and its error) of one that would be `refused` if another step agreed with it
    seen: Option<(f64, f64)>,
    gained: usize,
    /// the smallest difference of the last row
    last: f64,
    /// the smallest misfits of the last two rows, in units of f, and in how many rows running it has fallen
    misfit: [f64; 2],
    fell: usize,
    /// `best` isn't one of the results that mean nothing, see `entry`
    solid: bool,
    /// the furthest f was from f(x)
    span: f64,
    done: bool,
    kink: [f64; 3],
}

/// value at 0 from f at h = 1, 2, 4, ... (for 0..=k+EXTRA steps, k <= MAX_K)
fn value_table() -> &'static Table {
    static T: OnceLock<Table> = OnceLock::new();
    T.get_or_init(|| {
        (0..=MAX_K + EXTRA).map(|q| {
            let nodes: Vec<f64> = (0..q).map(|i| pow2(i as i32)).collect();
            fd_weights(0.0, &nodes, 0, &|| false).map(|w| w.row(0).to_vec()).unwrap_or_default()
        }).collect()
    })
}
/// weights of the extrapolation: table[q] for q steps, newest (smallest) first
type Table = Vec<Vec<f64>>;
/// p-th Taylor coefficient at t = 0 from t = 1, 4, 16, ..., for q = 0..=p+1+EXTRA steps (p = 0: for as many as any k uses, for the fit to f(x))
fn central_table(p: usize) -> &'static Table {
    static T: [OnceLock<Table>; 5] = [const { OnceLock::new() }; 5];
    T[p.min(4)].get_or_init(|| {
        (0..=if p == 0 { MAX_K / 2 + 1 } else { p + 1 } + EXTRA).map(|q| {
            let nodes: Vec<f64> = (0..q).map(|i| pow2(2 * i as i32)).collect();
            let f: f64 = (1..=p).map(|i| i as f64).product();
            fd_weights(0.0, &nodes, p, &|| false).map(|w| w.row(p).iter().map(|v| v / f).collect()).unwrap_or_default()
        }).collect()
    })
}
/// k-th derivative at 0 from f(h) - f(0), h = 1, 2, 4, ..., for q = 0..=k+EXTRA steps
fn side_table(k: usize) -> &'static Table {
    static T: [OnceLock<Table>; MAX_K + 2] = [const { OnceLock::new() }; MAX_K + 2];
    T[k.min(MAX_K + 1)].get_or_init(|| {
        (0..=k + EXTRA).map(|q| {
            let nodes: Vec<f64> = std::iter::once(0.0).chain((0..q).map(|i| pow2(i as i32))).collect();
            fd_weights(0.0, &nodes, k, &|| false).map(|w| w.row(k)[1..].to_vec()).unwrap_or_default()
        }).collect()
    })
}

impl Line {
    /// for f(x + t)
    pub fn at(x: f64, n: usize, k: usize, o: &Options) -> Line {
        let ex = exponent(x);
        let usual = if x.abs() < 1.0 { 0 } else { ex };
        let top = o.scale.map_or(usual, step_below);
        // (2^12 ulp; 2^8 for a large x, where a unit may be few ulp)
        let fine = if x == 0.0 { 33 } else if ex < 20 { 40 } else { 44 };
        let u = exponent(ulp(x));
        // the noise is measured at the scale of |x| (at the given scale, or 1, for x = 0), at least 4 ulp apart
        let near = if x != 0.0 { ex.min(o.scale.map_or(ex, exponent)) } else { o.scale.map_or(0, exponent) };
        Line {
            n,
            k,
            left: x - o.lower,
            right: o.upper - x,
            apart: None,
            top: top.min(1023),
            usual: usual.min(1023),
            reach: usual.min(1023),
            bottom: if x == 0.0 { (top - 1000).max(-1000) } else { (u + 10).max(-1060) },
            delta: pow2((near - fine).max(u + 2).max(-1070)),
            size: x.abs(),
            small: (x != 0.0 && ex < 0).then_some(ex),
        }
    }

    /// The step for the exponent e, on the grid of the doubles near x + h: x + h and x - h are then what they should be, up to a last bit.
    fn step(&self, e: i32) -> f64 {
        let h = step(e);
        let g = ulp(self.size + h);
        if h < self.size && g.is_finite() && h > g { (h / g).round() * g } else { h }
    }

    /// t rounded to the grid of the doubles near x + t
    fn grid(&self, t: f64) -> f64 {
        let g = ulp(self.size + t);
        if t < self.size && t > g { (t / g).round() * g } else { t }
    }

    /// STEP d, with all the digits a double near x has
    fn full(&self, d: f64) -> f64 {
        let g = ulp(self.size + d);
        if d < self.size && d > g { (d * STEP / g).round().max(1.0) * g } else { d * STEP }
    }

    pub fn run<E>(&mut self, eval: &mut Eval<'_, E>, o: &Options, cancel: &dyn Fn() -> bool) -> Result<Vec<Estimate>, Error<E>> {
        let n = self.n;
        let mut nfev = 0usize;
        let mut ev = |t: f64, v: &mut [f64], m: &mut [f64]| -> Result<bool, Error<E>> {
            if cancel() {
                return Err(Error::Cancelled);
            }
            let ok = eval(t, v, m)?;
            if ok {
                nfev += 1;
            } else {
                v.fill(f64::NAN);
            }
            Ok(ok)
        };
        let (mut f0, mut m0) = (vec![0.0; n], vec![0.0; 2 * n]);
        ev(0.0, &mut f0, &mut m0)?;
        let h0 = step(self.top);
        let least = step(self.bottom);
        // which differences: (scheme, exponent of the first step)
        let (dir, auto) = (o.direction, o.direction == Direction::Auto);
        let fits = |room: f64| self.top.min(step_below(room));
        let room = self.left.min(self.right);
        let mut plan: Vec<(Scheme, i32)> = Vec::new();
        if dir == Direction::Forward || (auto && room < h0 && self.left <= self.right) {
            plan.push((Scheme::Forward, fits(self.right)));
        }
        if dir == Direction::Backward || (auto && room < h0 && self.left > self.right) {
            plan.push((Scheme::Backward, fits(self.left)));
        }
        if dir == Direction::Central || (auto && room >= least) {
            plan.push((Scheme::Central, fits(room)));
        }
        let first = plan.first().map_or(Scheme::Central, |p| p.0);
        let mut result: Vec<Option<Found>> = f0.iter().map(|v| if v.is_finite() { None } else { Some((Estimate::none(first), f64::INFINITY)) }).collect();
        if result.iter().any(|r| r.is_none()) {
            let probes = self.probe(&mut ev, first, &f0, &m0, o)?;
            let skip: Vec<bool> = f0.iter().map(|v| !v.is_finite()).collect();
            // (values that a second search may want: the steps on the free side of a bound)
            let mut known = (plan.len() > 1).then(Vec::new);
            for (scheme, top) in plan {
                let r = self.march(&mut ev, scheme, top, &f0, &m0, &probes, o, &skip, &mut known, cancel)?;
                for (a, b) in result.iter_mut().zip(r) {
                    *a = merge(*a, b);
                }
            }
            // one side of x isn't in the domain: use the other
            if auto && result.iter().any(|r| r.is_some_and(|r| r.0.status == Status::NonFinite && r.0.scheme == Scheme::Central)) {
                let skip: Vec<bool> = result.iter().zip(&f0).map(|(r, v)| !(v.is_finite() && r.is_some_and(|r| r.0.status == Status::NonFinite))).collect();
                for (scheme, room) in [(Scheme::Forward, self.right), (Scheme::Backward, self.left)] {
                    let probes = self.probe(&mut ev, scheme, &f0, &m0, o)?;
                    let r = self.march(&mut ev, scheme, fits(room), &f0, &m0, &probes, o, &skip, &mut None, cancel)?;
                    for (a, b) in result.iter_mut().zip(r) {
                        if b.is_some_and(|b| b.0.status != Status::NonFinite) {
                            *a = if a.is_some_and(|a| a.0.status == Status::NonFinite) { b } else { merge(*a, b) };
                        }
                    }
                }
            }
        }
        Ok(result.into_iter().map(|r| Estimate { nfev, ..r.map_or(Estimate::none(first), |r| r.0) }).collect())
    }

    /// The noise of f and its slope, from 6 more values very close to x. None: some value isn't finite.
    fn probe<E>(&self, ev: &mut Eval<'_, E>, scheme: Scheme, f0: &[f64], m0: &[f64], o: &Options) -> Result<Vec<Option<Probe>>, Error<E>> {
        // (all the digits a double near x has: with few digits x^3 - 1 has no rounding error, and the noise wouldn't show)
        let mut p = self.probe_at(self.full(self.delta), ev, scheme, f0, m0, o)?;
        // 7 equal values: f may be constant, or too coarse to tell these points apart: further away
        let mut d = self.delta;
        for _ in 0..2 {
            let flat = |p: &Option<Probe>| p.is_some_and(|p| p.flat);
            if !p.iter().any(flat) {
                break;
            }
            d *= 1024.0;
            for (a, b) in p.iter_mut().zip(self.probe_at(self.full(d), ev, scheme, f0, m0, o)?) {
                if flat(a) && b.is_some() {
                    *a = b;
                }
            }
        }
        Ok(p)
    }

    fn probe_at<E>(&self, d: f64, ev: &mut Eval<'_, E>, scheme: Scheme, f0: &[f64], m0: &[f64], o: &Options) -> Result<Vec<Option<Probe>>, Error<E>> {
        let n = self.n;
        let offsets: [f64; 7] = match scheme {
            Scheme::Central => [-3.0, -2.0, -1.0, 0.0, 1.0, 2.0, 3.0],
            Scheme::Forward => [0.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0],
            Scheme::Backward => [0.0, -1.0, -2.0, -3.0, -4.0, -5.0, -6.0],
        };
        let mut all = vec![vec![0.0; n]; 7];
        let mut mag = m0.to_vec();
        let mut m = vec![0.0; 2 * n];
        for (a, j) in all.iter_mut().zip(offsets) {
            if j == 0.0 {
                a.copy_from_slice(f0);
            } else if j * d > self.right * (1.0 + 1e-9) || -j * d > self.left * (1.0 + 1e-9) {
                a.fill(f64::NAN); // (outside. For a Hessian there may be a value further out, but by another formula)
            } else {
                ev(j * d, a, &mut m)?;
                mag.iter_mut().zip(&m).for_each(|(x, y)| *x = x.max(*y));
            }
        }
        Ok((0..n).map(|i| {
            let f: [f64; 7] = std::array::from_fn(|j| all[j][i]);
            if f.iter().any(|v| !v.is_finite()) {
                return None;
            }
            // steps that shrink away from x on each side: a cusp or a jump at x, which the estimate of the noise would take for noise
            let step_at = |j: usize| f[j + 1] - f[j];
            let away = |a: f64, b: f64, c: f64| a.abs() >= b.abs() && b.abs() >= c.abs() && a * b >= 0.0 && b * c >= 0.0;
            let cusp = scheme == Scheme::Central && away(step_at(2), step_at(1), step_at(0)) && away(step_at(3), step_at(4), step_at(5)) && step_at(2).abs().max(step_at(3).abs()) > 1.2 * step_at(0).abs().max(step_at(5).abs());
            let noise = (if cusp { 0.0 } else { 4.0 * noise_level(&f) }).max(4.0 * U * mag[i]).max(o.noise * mag[i]).max(2.0 * TINY);
            let (slope, other) = match scheme {
                Scheme::Central => ((f[6] - f[0]) / (6.0 * d), (f[4] - f[2]) / (2.0 * d)),
                Scheme::Forward => ((f[6] - f[0]) / (6.0 * d), (f[3] - f[0]) / (3.0 * d)),
                Scheme::Backward => ((f[0] - f[6]) / (6.0 * d), (f[0] - f[3]) / (3.0 * d)),
            };
            // two straight pieces that meet at x: the second differences vanish but in the middle
            let bend_at = |j: usize| ((f[j + 1] - f[j]) - (f[j] - f[j - 1])).abs();
            let corner = scheme == Scheme::Central && [1, 2, 4, 5].iter().all(|j| bend_at(*j) <= bend_at(3) / 64.0);
            let kink = corner.then(|| ((f[6] - f[3]) + (f[0] - f[3])).abs() / (3.0 * d));
            // (second differences: curvature, or noise that the estimate above took for something else)
            let bend = (1..6).fold(0.0f64, |a, j| a.max(bend_at(j)));
            Some(Probe { flat: f.iter().all(|v| *v == f[0]), noise, size: mag[i], spread: f.iter().fold(0.0, |a, v| a.max((v - f0[i]).abs())), other, wild: (slope - other).abs() > 0.25 * slope.abs().max(other.abs()) && (slope - other).abs() > 16.0 * noise / d, slope, slope_err: (noise + 2.0 * bend) / (3.0 * d) + 2.0 * (slope - other).abs(), kink, corner: corner && bend_at(3) > (64.0 * U * mag[i]).max(4.0 * o.noise * mag[i]).max(4.0 * TINY) })
        }).collect())
    }

    /// The search; once more for an output that turns out to be a staircase, with the height of a stair as its noise.
    #[allow(clippy::too_many_arguments)]
    fn march<E>(&self, ev: &mut Eval<'_, E>, scheme: Scheme, top: i32, f0: &[f64], m0: &[f64], probes: &[Option<Probe>], o: &Options, skip: &[bool], known: &mut Option<Vec<Value>>, cancel: &dyn Fn() -> bool) -> Result<Vec<Option<Found>>, Error<E>> {
        let mut jumps = vec![0.0; self.n];
        let mut r = self.march_once(ev, scheme, top, f0, m0, probes, o, skip, false, &mut jumps, known, cancel)?;
        if jumps.iter().any(|j| *j > 0.0) {
            let coarse: Vec<Option<Probe>> = probes.iter().zip(&jumps).map(|(p, j)| p.map(|p| Probe { noise: p.noise.max(*j), slope_err: f64::INFINITY, wild: false, kink: None, ..p })).collect();
            let skip: Vec<bool> = jumps.iter().map(|j| *j == 0.0).collect();
            let again = self.march_once(ev, scheme, top, f0, m0, &coarse, o, &skip, true, &mut vec![0.0; self.n], known, cancel)?;
            for (a, b) in r.iter_mut().zip(again) {
                *a = b.or(*a);
            }
        }
        Ok(r)
    }

    /// Smaller and smaller steps. `skip`: outputs that have their result.
    #[allow(clippy::too_many_arguments)]
    fn march_once<E>(&self, ev: &mut Eval<'_, E>, scheme: Scheme, top: i32, f0: &[f64], m0: &[f64], probes: &[Option<Probe>], o: &Options, skip: &[bool], second: bool, jumps: &mut [f64], known: &mut Option<Vec<Value>>, cancel: &dyn Fn() -> bool) -> Result<Vec<Option<Found>>, Error<E>> {
        let n = self.n;
        let mut st: Vec<State> = (0..n).map(|i| State::new(skip[i], probes[i])).collect();
        let (mut fp, mut fm, mut mp, mut mm) = (vec![0.0; n], vec![0.0; n], vec![0.0; 2 * n], vec![0.0; 2 * n]);
        let central = scheme == Scheme::Central;
        let sign = if scheme == Scheme::Backward { -1.0 } else { 1.0 };
        // next to a bound several searches ask for the same values
        let keep = known.is_some();
        let mut seen = Shared { places: Vec::new(), far: None, beyond: known.take().unwrap_or_default(), most: KEPT.max(2048 / n.max(1)) };
        // (each row has a step of its own; in one piece, so that the outputs' lists leave no holes as they grow)
        let rows = o.max_levels.saturating_add(o.max_levels / 2).min((top - self.bottom).max(0) as usize + 1) + LONGEST as usize + 2;
        st.iter_mut().filter(|s| !s.done).for_each(|s| s.all.reserve_exact(rows));
        let at = |ev: &mut Eval<'_, E>, e: i32, fp: &mut [f64], fm: &mut [f64], mp: &mut [f64], mm: &mut [f64], st: &[State], seen: &mut Shared| -> Result<bool, Error<E>> {
            let h = self.step(e);
            seen.ask(ev, sign * h, fp, mp, keep)?;
            if central {
                seen.ask(ev, -h, fm, mm, keep)?;
            }
            // (usable if some output that is still open is finite)
            Ok(st.iter().enumerate().any(|(i, s)| !s.done && fp[i].is_finite() && (!central || fm[i].is_finite())))
        };
        let mut e = top;
        let mut row = 0usize;
        let mut lost = 0;
        let mut jumped = false;
        while row < o.max_levels && e >= self.bottom && st.iter().any(|s| !s.done) {
            let ok = at(ev, e, &mut fp, &mut fm, &mut mp, &mut mm, &st, &mut seen)?;
            row += 1;
            if central && (0..n).any(|i| fp[i].is_finite() != fm[i].is_finite()) {
                // (finite on one side only: `one_side` will ask again)
                seen.keep(self.step(e), &fp, &mp);
                seen.keep(-self.step(e), &fm, &mm);
            }
            if !ok {
                st.iter_mut().filter(|s| !s.done).for_each(|s| s.all.push(None));
                lost += 1;
                if lost < 4 {
                    e -= 1;
                    continue;
                }
                // the largest usable step lies below: bisection on its exponent, if the smallest step is usable
                lost = 0;
                let (mut bad, mut good) = (e, self.bottom);
                if !at(ev, good, &mut fp, &mut fm, &mut mp, &mut mm, &st, &mut seen)? {
                    break;
                }
                while bad - good > 1 {
                    let mid = good + (bad - good) / 2;
                    if at(ev, mid, &mut fp, &mut fm, &mut mp, &mut mm, &st, &mut seen)? { good = mid } else { bad = mid }
                }
                e = good;
                continue;
            }
            lost = 0;
            let h = self.step(e);
            for i in 0..n {
                if i % 64 == 63 && cancel() {
                    return Err(Error::Cancelled);
                }
                let s = &mut st[i];
                if s.done {
                    continue;
                }
                let finite = fp[i].is_finite() && (!central || fm[i].is_finite());
                s.all.push(finite.then(|| Raw { h, e, plus: fp[i], minus: if central { fm[i] } else { f0[i] }, size: (mp[i], if central { mm[i] } else { 0.0 }), slope: if central { mp[n + i].max(mm[n + i]) } else { mp[n + i] } }));
                self.advance(ev, s, i, scheme, f0, m0, o, &mut seen)?;
            }
            e -= 1;
            if let (Some(x), false) = (self.small, jumped) {
                if e < -50 && e > x && row >= 50 {
                    // nothing between 1 and 1e-15: go on at the size of |x|
                    e = x;
                    jumped = true;
                    row = row.min(o.max_levels / 2);
                    st.iter_mut().for_each(|s| s.all.push(None));
                }
            }
        }
        let ended = e < self.bottom;
        let mut out = Vec::with_capacity(n);
        for (i, mut s) in st.into_iter().enumerate() {
            if skip[i] {
                out.push(None);
                continue;
            }
            if i % 64 == 63 && cancel() {
                return Err(Error::Cancelled);
            }
            // (what one output looked at is seldom of use to the next)
            seen.beyond.truncate(seen.most / 2);
            // the best of a search that was cut off must pass the same test
            while !s.done && self.contradicted(ev, &mut s, i, ended, scheme, f0, m0, o, &mut seen)? {
                self.advance(ev, &mut s, i, scheme, f0, m0, o, &mut seen)?;
            }
            let mut r = self.conclude(&s, ended, scheme, s.pr, o);
            let mut was = r.error;
            // (also where a result says nothing: with the size of the jumps for the noise, the long steps may)
            let mut stair = if r.reliable() || r.status == Status::Unresolved { self.staircase(ev, &s, i, top, central, sign, f0, m0)? } else { 0.0 };
            if !second {
                jumps[i] = std::mem::take(&mut stair);
            }
            if let (true, true, Some(b)) = (r.reliable(), jumps[i] == 0.0, s.best) {
                // How large are the steps of a computed f that is a staircase? They are an error of each value, which the values used need not show: they may even cancel. This only adds to the error.
                stair = stair.max(self.grain(&s, b, i, f0, m0, &seen, o));
                if s.all[b.row.saturating_sub(b.q)..b.row].iter().flatten().all(|r| r.plus == f0[i] && r.minus == f0[i]) {
                    stair = stair.max(self.beyond(ev, &s, b, i, central || o.direction == Direction::Auto || self.apart.is_some(), sign, f0, &mut seen)?);
                }
                let useless = s.failed.is_some() || b.row > b.q + 8;
                let (near, last) = self.furthest(top, r.value, f0[i], m0[i], o);
                let long = self.longer(ev, &mut s, i, top, near, central, sign, f0, &mut seen)?;
                let b = s.best.unwrap_or(b);
                if long > 0 || useless {
                    let first = b.row.saturating_sub(b.q);
                    let jump = self.teeth(ev, !second, &s.all[..b.row], first.saturating_sub(24)..b.row.saturating_sub(1), s.pr, i, central, sign, f0, m0, &mut seen)?;
                    // (longer steps were refuted, or many of no use: the jumps are taken for the noise, and the search is repeated)
                    if useless && !second { jumps[i] = jump } else { stair = stair.max(jump) }
                }
                let known = stair;
                if jumps[i] == 0.0 {
                    // the steps that led nowhere, and longer ones: each side by itself, as far as there is room; or both together, if they were all there
                    let unused = long > 0 || b.row > b.q;
                    let mut apart = false;
                    let other = self.other_form(true).then(|| std::mem::take(&mut seen.beyond));
                    for side in if central || o.direction == Direction::Auto || self.apart.is_some() { vec![sign, -sign] } else { vec![sign] } {
                        let (rows, more) = self.one_side(ev, &s, b, i, last, central, sign, side, f0, &mut seen)?;
                        apart |= more;
                        if more || (!central && side == sign && unused) {
                            stair = stair.max(self.teeth(ev, false, &rows, 0..rows.len().saturating_sub(if central || side == sign { b.q.max(1) } else { 1 }), s.pr, i, false, side, f0, m0, &mut seen)?);
                        }
                    }
                    self.other_form(false);
                    if let Some(plain) = other {
                        seen.beyond = plain;
                    }
                    if central && unused && !apart {
                        let first = b.row.saturating_sub(b.q);
                        stair = stair.max(self.teeth(ev, false, &s.all[..b.row], first.saturating_sub(24)..first, s.pr, i, true, sign, f0, m0, &mut seen)?);
                    }
                }
                if stair > 0.0 && jumps[i] == 0.0 {
                    let error = |stair: f64| (stair * b.lever - b.turned).max(0.0);
                    was = r.error + error(known);
                    r.error += error(stair);
                    if r.status == Status::Converged && !(r.error <= o.atol + o.rtol * r.value.abs()) {
                        r.status = Status::NoiseLimit;
                    }
                }
            }
            out.push(Some((r, was)));
        }
        if keep {
            *known = Some(seen.beyond);
        }
        Ok(out)
    }

    /// Uses the rows that wait. A result that would be called reliable is compared with f at other points first; if it fails, the search starts again below its smallest step.
    #[allow(clippy::too_many_arguments)]
    fn advance<E>(&self, ev: &mut Eval<'_, E>, s: &mut State, i: usize, scheme: Scheme, f0: &[f64], m0: &[f64], o: &Options, seen: &mut Shared) -> Result<(), Error<E>> {
        let central = scheme == Scheme::Central;
        let most = if central { (self.k - 1) / 2 + 1 + EXTRA } else { self.k + EXTRA };
        loop {
            while let (false, Some(r)) = (s.done, s.all.get(s.next).copied()) {
                s.next += 1;
                let Some(r) = r else {
                    s.forget();
                    continue;
                };
                let r = self.row(r, s.rows.first(), central, f0[i], m0[i], s.pr, o);
                s.kink = [if central { 2.0 * r.z.abs() / r.h } else { 0.0 }, s.kink[0], s.kink[1]];
                s.span = s.span.max(r.moved);
                s.rows.insert(0, r);
                s.rows.truncate(most);
                self.entry(s, central, if scheme == Scheme::Backward { -1.0 } else { 1.0 }, r.h, s.next, s.pr, o);
            }
            if !s.done || !self.contradicted(ev, s, i, false, scheme, f0, m0, o, seen)? {
                return Ok(());
            }
        }
    }

    /// Whether f contradicts the result that `s` stands for (only asked if it would be called reliable). Then `s` is set back to the row after it.
    #[allow(clippy::too_many_arguments)]
    fn contradicted<E>(&self, ev: &mut Eval<'_, E>, s: &mut State, i: usize, ended: bool, scheme: Scheme, f0: &[f64], m0: &[f64], o: &Options, seen: &mut Shared) -> Result<bool, Error<E>> {
        let Some(b) = s.best.or(s.refused) else { return Ok(false) };
        let r = self.judge(s, ended, scheme, s.pr, o);
        // An inconsistent result that fits f everywhere else is one of two answers, and stays (after a second look at the noise): (1 - cos x)/x^2, whose rounding errors have a slope of their own.
        // One that doesn't fit comes from steps that were too long.
        let fits = if r.reliable() || r.status == Status::Inconsistent { self.verify(ev, s, b, i, scheme, f0, m0, o, seen)? } else { return Ok(false) };
        match fits {
            Verdict::Fits if r.reliable() || s.again => return Ok(false),
            Verdict::Fits => (),
            // (at the end of a search there are no more steps)
            Verdict::More if r.reliable() && s.done && s.asked < 4 => {
                s.asked += 1;
                s.done = false;
                return Ok(s.next < s.all.len());
            }
            Verdict::More if r.reliable() || s.again => return Ok(false),
            Verdict::More => (),
            Verdict::No => (),
        }
        // (kept in case nothing better comes: the first that contradicted itself, or else the last that f contradicted)
        let failed = match s.failed {
            Some(f) if f.error.is_finite() => f,
            _ if r.reliable() => Estimate { error: f64::INFINITY, status: Status::Inconsistent, ..r },
            _ => r,
        };
        // Is it the noise that was measured too small? Once more, at another distance: then everything again with the new level.
        if let (Some(p), false) = (s.pr, s.again) {
            // (much further away, where x^3 - 1 near 1 shows its rounding errors at last, a fast part of f may look like noise: only a level of the size of rounding errors counts)
            let far = s.all.iter().flatten().fold(m0[i], |a, r| a.max(r.size.0).max(r.size.1));
            let mut level = p.noise;
            let mut veiled = s.veiled;
            let mut blur = 0.0;
            // (At several distances d: if 6.283 d is nearly a multiple of the spacing of the doubles at 6.283 x, the roundings in sin(6.283 x) are the same at all 7 points, and don't show. That is so for one d in 3.)
            if seen.far.is_none() {
                let mut all = Vec::new();
                for z in FAR {
                    all.push(self.probe_at(self.full(self.delta * z), ev, scheme, f0, m0, o)?);
                }
                seen.far = Some(all);
            }
            for (new, z) in seen.far.iter().flatten().zip(FAR) {
                if let Some(Some(new)) = new.get(i) {
                    // (what rounding explains: of the values, or of an argument like 6.283 x inside f, multiplied by the slope. The slope close to x is then less certain too)
                    let known = 64.0 * U * far + 16.0 * U * self.size * p.slope.abs().max(new.slope.abs());
                    if (new.noise <= 64.0 * U * far || z < 1000.0) && new.noise > 2.0 * level {
                        level = new.noise;
                        veiled = self.delta * z;
                        blur = if level <= known { level / self.full(self.delta) } else { 0.0 };
                    }
                }
            }
            if level > 2.0 * p.noise {
                *s = State { all: std::mem::take(&mut s.all), again: true, veiled, ..State::new(false, Some(Probe { noise: level, slope_err: p.slope_err + blur, ..p })) };
                return Ok(true);
            }
        }
        s.again = true;
        if !matches!(fits, Verdict::No) {
            return Ok(false);
        }
        *s = State { all: std::mem::take(&mut s.all), next: b.row, failed: Some(failed), span: s.span, again: true, veiled: s.veiled, ..State::new(false, s.pr) };
        Ok(true)
    }

    #[allow(clippy::too_many_arguments)]
    fn row(&self, r: Raw, before: Option<&Row>, central: bool, f0: f64, m0: f64, pr: Option<Probe>, o: &Options) -> Row {
        let nu = |m: f64| allowance(m, m0, pr, o);
        let (h, k) = (r.h, self.k);
        // The step was moved to the grid, and isn't half the one before to the last digit. The extrapolation takes the difference quotients for those of the step n. (In the last digits they are, for they
        // hardly depend on the step; `off` is what is left)
        let n = step(r.e);
        let arg = 2.0 * U * (self.size + h);
        let steep = |v: f64| if v.is_finite() { v.abs().max(r.slope) } else { r.slope };
        let off = |new: f64, old: f64, z: f64| if h < self.size { ((h / n - 1.0).abs() + U) * 4.0 * (new - old).abs() * z } else { 0.0 };
        if central {
            let np = nu(r.size.0) / 2.0 + nu(r.size.1) / 2.0;
            let odd = (r.plus / 2.0 - r.minus / 2.0) / h;
            let even = ((r.plus / 2.0 - f0 / 2.0) + (r.minus / 2.0 - f0 / 2.0)) / h;
            let dn = np / h + lost(odd) + before.map_or(0.0, |b| off(odd, b.d, 1.0));
            // (in units of f: z / n^2 may underflow)
            let z = even * h * (n / h) * (n / h);
            let zn = np + nu(m0) + lost(even) * h + before.map_or(0.0, |b| off(z, b.z * (n / b.h) * (n / b.h), 1.0));
            let (g, gn, o) = if k % 2 == 1 { (odd, dn, even / h) } else { (even / h, zn / n / n + lost(even / h), odd) };
            let (a, b) = (r.plus - f0, r.minus - f0);
            Row { h: n, g, gn, o, d: odd, dn, z, zn, arg, slope: steep(odd), moved: a.abs().max(b.abs()), low: a.min(b), high: a.max(b) }
        } else {
            let g = (r.plus - f0) * (n / h);
            let gn = nu(r.size.0) + nu(m0) + before.map_or(0.0, |b| off(g / n, b.z / b.h, n));
            Row { h: n, g, gn, o: g, d: g, dn: gn, z: g, zn: gn, arg, slope: steep(g / n), moved: g.abs(), low: g, high: g }
        }
    }

    /// Compares f with the polynomial through the values that gave `b`, at PLACES. A part of f that is faster than the steps is the same at all of them only by chance, or if
    /// they are multiples of its period; it isn't at these points too.
    #[allow(clippy::too_many_arguments)]
    fn verify<E>(&self, ev: &mut Eval<'_, E>, s: &State, b: Best, i: usize, scheme: Scheme, f0: &[f64], m0: &[f64], o: &Options, seen: &mut Shared) -> Result<Verdict, Error<E>> {
        // By the steps behind it. If their polynomial isn't settled at the places (for k = 2 nobody looked at the odd half), with the later steps too.
        match self.compare(ev, s, b.row.saturating_sub(b.q)..b.row, i, scheme, f0, m0, o, seen)? {
            Verdict::More if s.next > b.row => self.compare(ev, s, b.row.saturating_sub(b.q)..s.next, i, scheme, f0, m0, o, seen),
            v => Ok(v),
        }
    }
    #[allow(clippy::too_many_arguments)]
    fn compare<E>(&self, ev: &mut Eval<'_, E>, s: &State, which: std::ops::Range<usize>, i: usize, scheme: Scheme, f0: &[f64], m0: &[f64], o: &Options, seen: &mut Shared) -> Result<Verdict, Error<E>> {
        let mut raw: Vec<Raw> = s.all.get(which).unwrap_or(&[]).iter().flatten().copied().collect();
        let Some(last) = raw.last().copied() else { return Ok(Verdict::No) };
        let central = scheme == Scheme::Central;
        let mut rows: Vec<Row> = Vec::with_capacity(raw.len());
        for r in &raw {
            let r = self.row(*r, rows.last(), central, f0[i], m0[i], s.pr, o);
            rows.push(r);
        }
        rows.reverse();
        raw.reverse();
        if !seen.places.iter().any(|p| p.e == last.e) {
            let mut p = Places { e: last.e, at: Vec::new() };
            for c in PLACES {
                let c = match scheme { Scheme::Central => c, Scheme::Forward => c.abs(), Scheme::Backward => -c.abs() };
                let g = ulp(self.size + last.h);
                let t = c * last.h;
                let t = if last.h < self.size && t.abs() > g { (t / g).round() * g } else { t };
                let (mut v, mut m) = (vec![0.0; self.n], vec![0.0; 2 * self.n]);
                ev(t, &mut v, &mut m)?;
                p.at.push((t, v, m));
            }
            seen.places.push(p);
        }
        let Some(p) = seen.places.iter().find(|p| p.e == last.e) else { return Ok(Verdict::No) };
        let nodes: Vec<f64> = raw.iter().map(|r| r.h / last.h).collect();
        // (p(t), its noise) from the q smallest steps
        let fit = |q: usize, u: f64| {
            let (mut a, mut e) = (0.0, 0.0);
            let sq = |v: f64| if central { v * v } else { v };
            for (j, r) in rows.iter().enumerate().take(q) {
                let w: f64 = (0..q).filter(|l| *l != j).map(|l| (sq(u) - sq(nodes[l])) / (sq(nodes[j]) - sq(nodes[l]))).product();
                let w0 = w * (sq(u) / sq(nodes[j]));
                let f = &raw[j]; // (in units of f: a slope may underflow)
                a += w0 * if central { (f.plus / 2.0 - f0[i] / 2.0) + (f.minus / 2.0 - f0[i] / 2.0) } else { f.plus - f0[i] };
                e += w0.abs() * r.zn;
                if central {
                    let w1 = w * u / nodes[j];
                    a += w1 * (f.plus / 2.0 - f.minus / 2.0);
                    e += w1.abs() * r.dn * f.h;
                }
            }
            (a, e)
        };
        let mut verdict = Verdict::Fits;
        for (t, v, m) in &p.at {
            let u = t.abs() / last.h * if central { t.signum() } else { 1.0 };
            // as many of the steps as fit best
            let (mut a, mut e, mut c) = (0.0, f64::INFINITY, f64::INFINITY);
            let mut before = fit(1, u);
            for q in 2..=rows.len() {
                let now = fit(q, u);
                let change = 4.0 * (now.0 - before.0).abs();
                if now.1 + change < e + c {
                    (a, e, c) = (now.0, now.1, change);
                }
                before = now;
            }
            let r = ((v[i] - f0[i]) - a).abs();
            let noise = e + allowance(m[i], m0[i], s.pr, o) + allowance(m0[i], m0[i], s.pr, o);
            if !(r <= noise + c) {
                return Ok(Verdict::No);
            }
            if c > 8.0 * noise {
                verdict = Verdict::More;
            }
        }
        Ok(verdict)
    }

    /// The step of a staircase, from the values that a result rests on and those it was compared with: 1 - cos x is a multiple of 2^-53 near 0, x - sin x one of ulp(x), a value rounded to 2 decimals one of 0.01.
    /// 0 if it is no more than the noise that is known. (At PLACES the arguments have all their digits, so the values of a smooth f are multiples of nothing larger than their own last bits.)
    #[allow(clippy::too_many_arguments)]
    fn grain(&self, s: &State, b: Best, i: usize, f0: &[f64], m0: &[f64], seen: &Shared, o: &Options) -> f64 {
        let used = s.all.get(b.row.saturating_sub(b.q)..b.row).unwrap_or(&[]);
        let Some(places) = used.last().copied().flatten().and_then(|l| seen.places.iter().find(|p| p.e == l.e)) else { return 0.0 };
        let values = || used.iter().flatten().flat_map(|r| [r.plus, r.minus]).chain(places.at.iter().map(|p| p.1[i])).filter(|v| v.is_finite());
        let least = values().map(|v| (v - f0[i]).abs()).filter(|d| *d > 0.0).fold(f64::INFINITY, f64::min);
        if least == f64::INFINITY {
            return 0.0;
        }
        // the last bit that is set in any of them; and the least difference, if the others are multiples of it
        let bit = values().chain([f0[i]]).filter(|v| *v != 0.0).map(last_bit).fold(f64::INFINITY, f64::min);
        let whole = values().map(|v| (v - f0[i]).abs() / least).all(|n| (n - n.round()).abs() <= 1.0 / 16.0);
        let stair = if whole { least.max(bit) } else { bit };
        if stair > allowance(m0[i], m0[i], s.pr, o) { stair } else { 0.0 }
    }

    /// f(x + t) further out than the steps, and its magnitude: asked for once for all outputs. NaN outside the bounds
    fn outside<E>(&self, ev: &mut Eval<'_, E>, seen: &mut Shared, t: f64, i: usize) -> Result<(f64, f64), Error<E>> {
        if let Some(p) = seen.beyond.iter().find(|p| p.0 == t) {
            return Ok((p.1[i], p.2[i]));
        }
        let (mut v, mut m) = (vec![0.0; self.n], vec![0.0; 2 * self.n]);
        seen.ask(ev, t, &mut v, &mut m, true)?; // (`ev` fills v with NaN outside the bounds)
        Ok((v[i], m[i]))
    }

    /// f is constant on the steps used: how large is its first change further out? sqrt(1 - cos(x)^2) is 0 up to 1e-8 and then jumps. If no step was longer, up to 12 points are looked at that a small `scale` or room left out, until
    /// this output is finite (it isn't outside the bounds; if it is finite nowhere further out the answer is 0). At least 4u times the change at that point, for one that begins smoothly.
    #[allow(clippy::too_many_arguments)]
    fn beyond<E>(&self, ev: &mut Eval<'_, E>, s: &State, b: Best, i: usize, both: bool, sign: f64, f0: &[f64], seen: &mut Shared) -> Result<f64, Error<E>> {
        let first = b.row.saturating_sub(b.q);
        let (mut v, mut m) = (vec![0.0; self.n], vec![0.0; 2 * self.n]);
        let Some((mut lo, mut near)) = s.all[first..b.row].iter().flatten().map(|r| (r.h, r.e)).next() else { return Ok(0.0) };
        let mut far = None; // (argument, change)
        for r in s.all[..first].iter().rev().flatten() {
            let (p, q) = ((r.plus - f0[i]).abs(), (r.minus - f0[i]).abs());
            if p > 0.0 || q > 0.0 {
                far = Some(if p > 0.0 { (sign * r.h, p) } else { (-r.h, q) });
                break;
            }
            (lo, near) = (r.h, r.e);
        }
        let other = (far.is_none() && self.other_form(true)).then(|| std::mem::take(&mut seen.beyond));
        if far.is_none() {
            for side in [sign, -sign].into_iter().take(if both { 2 } else { 1 }) {
                // (a jump and, where the doubles get coarser, the one back may lie between the longest step and the bound)
                let Some((room, v, _)) = self.end(ev, i, self.reach, side, seen)? else { continue };
                let mut c = (room, (v - f0[i]).abs());
                for j in [0.875, 0.75, 0.625] {
                    if far.is_none() && c.1 == 0.0 {
                        c = (self.grid(j * room), (self.outside(ev, seen, side * self.grid(j * room), i)?.0 - f0[i]).abs());
                    }
                }
                far = far.or(Some((side * c.0, c.1)).filter(|f| f.1 > 0.0));
            }
        }
        if far.is_none() {
            // from far to near; then halving the gap between the last of these and the steps
            let (mut last, mut e) = (self.reach, self.reach);
            for j in 0..12 {
                if e <= near {
                    break;
                }
                let mut found = None;
                for side in [sign, -sign].into_iter().take(if both { 2 } else { 1 }) {
                    // (the same points for all outputs)
                    let t = side * self.step(e);
                    let c = (self.outside(ev, seen, t, i)?.0 - f0[i]).abs();
                    if c.is_finite() {
                        found = Some((t, c));
                        break;
                    }
                }
                far = found.or(far);
                match found {
                    Some(_) if j < 4 => break,
                    Some(_) => near = e,
                    None => last = e,
                }
                e = if j < 3 { e - 2 } else { near + (last - near) / 2 };
            }
        }
        let (t, whole) = far.unwrap_or((0.0, 0.0));
        let (mut hi, mut size) = (t.abs(), whole);
        for _ in 0..if whole > 0.0 { 64 } else { 0 } {
            let mid = if hi > 4.0 * lo { lo.sqrt() * hi.sqrt() } else { lo + (hi - lo) / 2.0 };
            if size <= 4.0 * U * whole || mid <= lo || mid >= hi {
                break;
            }
            ev(t.signum() * mid, &mut v, &mut m)?;
            let c = (v[i] - f0[i]).abs();
            if c == 0.0 { lo = mid } else { (hi, size) = (mid, c) }
        }
        self.other_form(false);
        if let Some(plain) = other {
            seen.beyond = plain;
        }
        Ok(if size.is_finite() { size.max(4.0 * U * whole) } else { 4.0 * U * whole })
    }

    /// How far f is looked at for jumps beyond the first step: the exponents of the longest steps with values on both sides, and on each side by itself.
    /// Two more than `scale` gives, on each side by itself three; or up to |x| (at most LONGEST) and 2 to 4 |x|, if f hardly changes over `scale`. Without a `scale` up to the usual first step on each side.
    fn furthest(&self, top: i32, value: f64, f0: f64, m0: f64, o: &Options) -> (i32, i32) {
        // (value h^k/k! far below f(x): the length over which f changes is much larger than the step)
        let slow = |m: f64| (1..=self.k).fold(value.abs(), |a, j| a * self.step(top) / j as f64) < m / 4.0;
        let far = exponent(self.size) - self.top;
        let both = top + if slow(f0.abs()) { (exponent(self.size) - top).clamp(LONGER, LONGEST) } else { LONGER };
        let each = if o.scale.is_none() { self.reach } else { self.top + LONGER + if slow(m0) { far.max(1) } else { 1 } };
        (both.min(self.usual), each.min(self.reach))
    }

    /// Whether there is another form for the search on one side; it is in use from now on, or no longer.
    fn other_form(&self, on: bool) -> bool {
        self.apart.as_ref().and_then(|a| a.form.as_ref()).map(|f| f.set(on)).is_some()
    }

    /// Puts the steps up to the exponent `last` that `scale` left out before the others, as long as f is finite there; how many. Only `teeth` looks at them: where all steps lie between two jumps, (1 - cos x)/x^2 is c/x^2.
    #[allow(clippy::too_many_arguments)]
    fn longer<E>(&self, ev: &mut Eval<'_, E>, s: &mut State, i: usize, top: i32, last: i32, central: bool, sign: f64, f0: &[f64], seen: &mut Shared) -> Result<usize, Error<E>> {
        let mut count = 0;
        for e in top + 1..=last {
            let h = self.step(e);
            if h > if central { self.left.min(self.right) } else if sign > 0.0 { self.right } else { self.left } {
                break;
            }
            let (plus, a) = self.outside(ev, seen, sign * h, i)?;
            let (minus, b) = if central && plus.is_finite() { self.outside(ev, seen, -h, i)? } else { (f0[i], 0.0) };
            if !plus.is_finite() || !minus.is_finite() {
                break;
            }
            s.all.insert(0, Some(Raw { h, e, plus, minus, size: (a, b), slope: 0.0 }));
            count += 1;
        }
        if let Some(b) = s.best.as_mut() {
            b.row += count;
        }
        Ok(count)
    }

    /// The end of the room on one side if it is closer than the step `last`: (t, f(x + t), magnitude), or a little before it where f isn't finite there (0/0).
    fn end<E>(&self, ev: &mut Eval<'_, E>, i: usize, last: i32, side: f64, seen: &mut Shared) -> Result<Option<(f64, f64, f64)>, Error<E>> {
        let room = self.apart.as_ref().map_or([self.left, self.right], |a| a.room)[usize::from(side > 0.0)];
        if room > 0.0 && room < self.step(last) {
            for t in [room, room * (1.0 - 1.0 / 64.0)] {
                let (v, m) = self.outside(ev, seen, side * t, i)?;
                if v.is_finite() {
                    return Ok(Some((t, v, m)));
                }
            }
        }
        Ok(None)
    }

    /// Next to a bound, or to the end of the domain of f, the steps are short, and all of them may lie between two jumps that longer ones on the other side would show, or the rest of the room on this one: (1 - cos x)/x^2 at 1.4e-8
    /// with `lower` = 0 gave -8e7 +- 2e-5. The steps on one side: those of the result, and before them longer ones up to the exponent `last` and the end of the room. And whether there are any that the search didn't have.
    #[allow(clippy::too_many_arguments)]
    fn one_side<E>(&self, ev: &mut Eval<'_, E>, s: &State, b: Best, i: usize, last: i32, central: bool, sign: f64, side: f64, f0: &[f64], seen: &mut Shared) -> Result<(Vec<Option<Raw>>, bool), Error<E>> {
        let used = &s.all[s.all[..b.row].iter().rposition(|r| r.is_none()).map_or(0, |j| j + 1)..b.row];
        let Some(longest) = used.first().copied().flatten() else { return Ok((Vec::new(), false)) };
        let raw = |h: f64, e: i32, v: f64, m: f64| Some(Raw { h, e, plus: v, minus: f0[i], size: (m, 0.0), slope: 0.0 });
        let mut rows = Vec::new();
        // (the other side of a one-sided search)
        let (mut far, mut top) = (longest.h, longest.e);
        let mut own = Vec::new();
        if (!central && side != sign) || self.apart.as_ref().is_some_and(|a| a.form.is_some()) {
            for r in used.iter().rev().flatten() {
                let (v, m) = self.outside(ev, seen, side * r.h, i)?;
                if !v.is_finite() {
                    break;
                }
                (far, top) = (r.h, r.e);
                own.insert(0, raw(r.h, r.e, v, m));
            }
            if own.is_empty() {
                return Ok((rows, false));
            }
        } else {
            own.extend(used.iter().map(|r| r.and_then(|r| if side == sign { raw(r.h, r.e, r.plus, r.size.0) } else { raw(r.h, r.e, r.minus, r.size.1) })));
        }
        for e in top + 1..=last {
            let h = self.step(e);
            let (v, m) = self.outside(ev, seen, side * h, i)?;
            if !v.is_finite() {
                break;
            }
            rows.push(raw(h, e, v, m));
            far = h;
        }
        if let Some((t, v, m)) = self.end(ev, i, last, side, seen)?.filter(|t| t.0 > 1.01 * far) {
            rows.push(raw(t, last, v, m));
        }
        let more = !rows.is_empty() || (!central && side != sign) || self.apart.is_some();
        rows.reverse();
        rows.extend(own);
        Ok((rows, more))
    }

    /// f is constant near x, and that is what the result rests on; but further out it moves. By a jump, much larger than the rounding of f? Then f is a coarse version
    /// (single precision, rounded to some decimals) of something, or a step function with small steps. Returns the size of the jump, or 0.
    #[allow(clippy::too_many_arguments)]
    fn staircase<E>(&self, ev: &mut Eval<'_, E>, s: &State, i: usize, top: i32, central: bool, sign: f64, f0: &[f64], m0: &[f64]) -> Result<f64, Error<E>> {
        let Some(b) = s.best else { return Ok(0.0) };
        let rows = &s.all[..b.row.min(s.all.len())];
        let moved = |r: Raw| (r.plus - f0[i]).abs().max((r.minus - f0[i]).abs());
        let Some(m) = rows.iter().rposition(|r| r.is_none_or(|r| moved(r) != 0.0)) else { return Ok(0.0) };
        let (Some(Some(far)), Some(Some(near))) = (rows.get(m), rows.get(m + 1)) else { return Ok(0.0) };
        let least = (128.0 * U * m0[i]).max(2.0 * TINY);
        if near.h * 16.0 > step(top) || !(moved(*far) > least) {
            return Ok(0.0);
        }
        let (mut v, mut g) = (vec![0.0; self.n], vec![0.0; 2 * self.n]);
        let mut change = |t: f64| -> Result<f64, Error<E>> {
            ev(t, &mut v, &mut g)?;
            Ok((v[i] - f0[i]).abs())
        };
        let side = if central && !(change(far.h)? > 0.0) { -1.0 } else { sign };
        let (mut lo, mut hi) = (near.h, far.h);
        let mut size = change(side * hi)?;
        for _ in 0..40 {
            let mid = lo + (hi - lo) / 2.0;
            if !(size > least) || mid <= lo || mid >= hi {
                break;
            }
            let c = change(side * mid)?;
            if c == 0.0 { lo = mid } else { (hi, size) = (mid, c) }
        }
        Ok(if size > least && size >= moved(*far) / 16.0 && size.is_finite() { size } else { 0.0 })
    }

    /// Longer steps were refuted, or at least 8 of them were of no use. Because of a jump of f, just outside the steps that the result rests on? (1 - cos x)/x^2 near 0 is m 2^-53 / x^2 with integers m, and
    /// sin x + 0.001 g(x) with g in single precision is a smooth curve with small steps in it: smooth between the jumps, with a slope that isn't the one that is meant. Returns the size of the jump, or 0.
    #[allow(clippy::too_many_arguments)]
    fn teeth<E>(&self, ev: &mut Eval<'_, E>, decide: bool, all: &[Option<Raw>], which: std::ops::Range<usize>, pr: Option<Probe>, i: usize, central: bool, sign: f64, f0: &[f64], m0: &[f64], seen: &mut Shared) -> Result<f64, Error<E>> {
        let least = 8.0 * pr.map_or(0.0, |p| p.noise).max(4.0 * U * m0[i]);
        // the polynomial through the steps `near`, less f(x), at t; and by how much noise is multiplied there
        let curve = |near: &[Raw], t: f64| -> (f64, f64) {
            let unit = near.first().map_or(1.0, |r| r.h);
            let sq = |v: f64| if central { (v / unit) * (v / unit) } else { v / unit };
            near.iter().enumerate().fold((0.0, 1.0), |a, (j, r)| {
                let w: f64 = near.iter().enumerate().filter(|(l, _)| *l != j).map(|(_, l)| (sq(t) - sq(l.h)) / (sq(r.h) - sq(l.h))).product();
                let (p, m) = (r.plus - f0[i], r.minus - f0[i]);
                let c = w * (t / r.h);
                if central { (a.0 + c * ((t / r.h) * (p / 2.0 + m / 2.0) + (p / 2.0 - m / 2.0)), a.1 + (c * (t / r.h)).abs() + c.abs()) } else { (a.0 + c * p, a.1 + 2.0 * c.abs()) }
            })
        };
        // how far row m is off the polynomial through the n rows after it, and on which side
        let misfit = |m: usize, n: usize| -> Option<(f64, f64, Raw, Vec<Raw>)> {
            let far = all.get(m).copied()??;
            let near: Vec<Raw> = all.get(m + 1..m + 1 + n)?.iter().copied().collect::<Option<_>>()?;
            let (p, q) = ((far.plus - f0[i]) - curve(&near, far.h).0, if central { (far.minus - f0[i]) - curve(&near, -far.h).0 } else { 0.0 });
            Some(if p.abs() >= q.abs() { (1.0, p, far, near) } else { (-1.0, q, far, near) })
        };
        let mut tries = 0;
        let mut poor = 0;
        // (next to a pole at the end of a step nothing is steady but the size: a change by far more than f itself, near x, is no jump of f there)
        let close = all.iter().rev().take(4).flatten().fold(f0[i].abs().max(m0[i]), |a, r| a.max(r.plus.abs()));
        let huge = if close > 0.0 { 65536.0 * close } else { f64::INFINITY };
        for m in which.rev() {
            let mut best = f64::INFINITY;
            // With one step the noise isn't multiplied much, with three a smooth f fits better (with values on one side only: six).
            for n in 1..=if decide { 3 } else { 6usize } {
                let Some((side, wide, far, near)) = misfit(m, n) else { continue };
                best = best.min(wide.abs());
                // (values out there may be larger, and so their roundings)
                let least = least.max(32.0 * U * far.size.0.max(far.size.1));
                // That of a smooth f grows with the step like h^(2n+1), one-sided like h^(n+1), from when it leaves the noise
                let growth = if central { 8.0 * pow2(2 * n as i32 + 1) } else { 1.5 * pow2(n as i32 + 1) };
                if !(wide.abs() > least) {
                    continue;
                }
                if misfit(m + 1, n).is_some_and(|b| b.1.abs() > least && wide.abs() < growth * b.1.abs()) {
                    continue;
                }
                let whole = wide.abs();
                let small = (whole / 256.0).max(least / 16.0 * curve(&near, side * far.h).1);
                let (mut v, mut g) = (vec![0.0; self.n], vec![0.0; 2 * self.n]);
                let mut off = |mid: f64| -> Result<f64, Error<E>> {
                    let t = side * mid * if central { 1.0 } else { sign };
                    // (`decide`: the values aren't needed again. Otherwise the curves of different n ask for the same points)
                    let y = if decide {
                        ev(t, &mut v, &mut g)?;
                        v[i]
                    } else {
                        self.outside(ev, seen, t, i)?.0
                    };
                    Ok((y - f0[i]) - curve(&near, side * mid).0)
                };
                let (mut lo, mut hi, mut size) = (near[0].h, far.h, whole);
                if decide {
                    // Halving the interval, to where the misfit begins. That of a smooth f grows from nothing; that of a jump is there at once.
                    for _ in 0..40 {
                        let mid = lo + (hi - lo) / 2.0;
                        if mid <= lo || mid >= hi || size <= 2.0 * small {
                            break;
                        }
                        let r = off(mid)?.abs();
                        if r <= small { lo = mid } else { (hi, size) = (mid, r) }
                    }
                } else if whole <= 2.0 * small {
                    continue;
                } else {
                    // Always to the half over which the misfit changes more: (1 - cos x)/x^2 is c/x^2 up to the jump, and its misfit begins before that. Over an interval much shorter than the steps of the result the change of a smooth f is gone,
                    // a jump is still there, and a pole has grown. (On the doubles near x + mid: next to 0, (e^x - 1 - x)/x^2 is so steep between two jumps that a rounding of x looks like one.)
                    let fine = all.last().copied().flatten().map_or(0.0, |r| r.h / 256.0);
                    // (that of a corner is only smaller: a jump is what no longer shrinks)
                    let (mut at_lo, mut at_hi) = (0.0, wide);
                    let mut before = [f64::INFINITY; 3];
                    for _ in 0..60 {
                        let mid = self.grid(lo + (hi - lo) / 2.0);
                        if mid <= lo || mid >= hi || size <= 2.0 * small || size > 4.0 * whole || (hi - lo <= fine && steady(size, before[0])) {
                            break;
                        }
                        before = [before[1], before[2], size];
                        let r = off(mid)?;
                        let (a, b) = ((r - at_lo).abs(), (at_hi - r).abs());
                        // (NaN: no change at all, and the end)
                        size = a.max(b);
                        if a >= b { (hi, at_hi) = (mid, r) } else { (lo, at_lo) = (mid, r) }
                    }
                    if size > 4.0 * whole || size > 1.5 * before[0] || size > huge {
                        size = 0.0;
                    }
                }
                if size > 2.0 * small {
                    // (further out they may be larger)
                    return Ok(if size.is_finite() { 2.0 * size } else { 0.0 });
                }
                tries += 1;
                if tries == if decide { 8 } else { 12 } {
                    return Ok(0.0);
                }
            }
            // Further out the curves are no good, for c/x^2 at |t| = x/2, and the misfit of a smooth f is as large as a jump. Then the same with the values themselves, on the first few such steps
            if let (false, true, Some(Some(far)), Some(Some(near))) = (decide || central, poor < 3, all.get(m), all.get(m + 1)) {
                let least = least.max(32.0 * U * far.size.0.max(far.size.1));
                let (mut lo, mut hi) = ((near.h, near.plus), (far.h, far.plus));
                let mut most = (hi.1 - lo.1).abs().max((lo.1 - f0[i]).abs() / 4.0);
                let mut size = most;
                if best <= least.max(most / 64.0) {
                    continue;
                }
                poor += 1;
                let fine = all.last().copied().flatten().map_or(0.0, |r| r.h / 256.0);
                let mut before = [f64::INFINITY; 3];
                for _ in 0..60 {
                    let mid = self.grid(lo.0 + (hi.0 - lo.0) / 2.0);
                    if mid <= lo.0 || mid >= hi.0 || size <= least.max(most / 128.0) || (hi.0 - lo.0 <= fine && steady(size, before[0])) {
                        break;
                    }
                    before = [before[1], before[2], size];
                    let y = self.outside(ev, seen, sign * mid, i)?.0;
                    let (a, b) = ((y - lo.1).abs(), (hi.1 - y).abs());
                    size = a.max(b);
                    if a >= b { hi = (mid, y) } else { lo = (mid, y) }
                    most = most.max(size.min(4.0 * most));
                }
                if size > least.max(most / 128.0) && size <= 4.0 * most && size <= 1.5 * before[0] && size <= huge {
                    return Ok(2.0 * size);
                }
            }
        }
        Ok(0.0)
    }

    /// Uses the newest row: the entries with 1.. steps, their errors, and whether this output is done.
    #[allow(clippy::too_many_arguments)]
    fn entry(&self, s: &mut State, central: bool, sign: f64, h: f64, row: usize, pr: Option<Probe>, o: &Options) {
        let k = self.k;
        // table of the k-th derivative, the fewest steps, the unit of the result; the same for the first derivative
        let (table, least, unit, t1) = if central {
            let p = (k - 1) / 2;
            let f: f64 = (1..=k).map(|i| i as f64).product();
            (central_table(p), p + 1, f / (h * h).powi(p as i32), central_table(0))
        } else {
            (side_table(k), k, (sign / h).powi(k as i32), side_table(1))
        };
        let dot = |w: &[f64], g: &dyn Fn(&Row) -> (f64, f64), rows: &[Row]| {
            let (mut a, mut b) = (0.0, 0.0);
            for (w, r) in w.iter().zip(rows) {
                let (v, e) = g(r);
                a += w * v;
                b += w.abs() * (e + 8.0 * U * v.abs()) + lost(w * v);
            }
            (a, b)
        };
        let gs = |r: &Row| (r.g, r.gn);
        let ds = |r: &Row| (r.d, r.dn);
        let zs = |r: &Row| (r.z, r.zn);
        // What roundings of the arguments may do to an entry, by the largest slope on the rows used: an upper limit, which most functions stay far below. It is added to the error that is returned, and decides nothing:
        // as an excuse for a misfit it hid fast parts beside a steep f, sin x + 1e-12 sin(100 x) at 1e4 (tests, `a_ripple_on_a_steep_function`).
        let turned = |w: &[f64], q: usize, rows: &[Row]| {
            let slope = steepest(&rows[..q], pr);
            w.iter().zip(rows).map(|(w, r)| w.abs() * r.turned(slope, central, k)).sum::<f64>()
        };
        let zero = if central { central_table(0) } else { value_table() };
        let inverse = unit.abs() * if central { (1.0 / h).powi(2 - (k % 2) as i32) } else { 1.0 }; // k!/h^k (one-sided: h^-k)
        let u1 = if central { 1.0 } else { sign / h };
        let mut now: Vec<f64> = vec![f64::NAN; s.rows.len() + 1];
        let mut found: Option<(f64, f64, usize, f64, f64)> = None;
        let mut plain: Option<(f64, f64, usize)> = None; // without `miss`
        let mut noise = f64::INFINITY;
        // the smallest misfit of this row: how far the values are from one polynomial, seen from both halves of the series; and its noise
        let (mut misfit, mut floor) = (f64::INFINITY, 0.0);
        let last = std::mem::replace(&mut s.last, f64::INFINITY);
        for q in least..=s.rows.len() {
            let (Some(w), Some(slot)) = (table.get(q), now.get_mut(q)) else { break };
            let (a, b) = dot(w, &gs, &s.rows);
            let (a, b) = (a * unit, b * unit.abs() + lost(a * unit));
            *slot = a;
            noise = noise.min(if b.is_finite() { b } else { f64::INFINITY });
            if q == least {
                continue;
            }
            let less = now[q - 1];
            let mut e = (a - less).abs();
            for old in [s.previous.get(q - 1), s.previous.get(q)].into_iter().flatten() {
                if !old.is_nan() {
                    e = e.max((a - old).abs());
                }
            }
            // the same steps must give back f(x). What they miss is a part of f that lives below this step: at least a noise of that size
            let (miss, known, off) = match (zero.get(q), zero.get(q - 1)) {
                (Some(w), Some(v)) => {
                    let ((a, b), (c, _)) = (dot(w, &zs, &s.rows), dot(v, &zs, &s.rows));
                    ((a.abs() - b - (a - c).abs()).max(0.0), b, a.abs().max((a - c).abs()))
                }
                _ => (0.0, 0.0, 0.0),
            };
            // (exactly constant here though not further away: what is below rounding there may be hidden here)
            let still = s.rows.iter().take(q).all(|r| r.moved == 0.0);
            s.last = s.last.min(e);
            let m = (e / inverse).max(off);
            if m < misfit {
                (misfit, floor) = (m, (b / inverse).max(known));
            }
            // (few digits, and differences of the same size as the error; or slow convergence, as for x^(3/2) at 0, where the error is more
            // than the difference)
            let slow: f64 = if e > 0.5 * b && e > 0.4 * last { 16.0 } else if e > 0.5 * b && e > last / 3.0 { 4.0 } else { 1.0 };
            // (where the count of failures asked for it: high orders, and one-sided differences from the second on)
            let e = e * slow.max(if central { match k { 7.. => 8.0, 5.. => 4.0, _ => 1.0 } } else { match k { 8.. => 512.0, 7 => 128.0, 6 => 64.0, 5 => 32.0, 4 => 16.0, 3 => 8.0, 2 => 4.0, _ => 1.5 } });
            let total = e + b + (miss + if still { 4.0 * U * s.span } else { 0.0 }) * inverse;
            if total.is_finite() && found.is_none_or(|f| total < f.1) {
                found = Some((a, total, q, if miss > 8.0 * known { 1.0 } else { 0.0 }, b));
            }
            if (e + b).is_finite() && plain.is_none_or(|f| e + b < f.1) {
                plain = Some((a, e + b, q));
            }
        }
        s.previous = now;
        // Is it one polynomial? Then the misfit falls from row to row, fast (for an analytic f) or at least like h^(3/2), until it is the noise.
        // If f has a part that changes faster than these steps, the misfit is the size of that part and stays there, however well some
        // differences agree by chance: 1/256 in two rows for both halves, or 8 falls running, is more than chance.
        s.fell = if s.misfit[0].is_finite() && misfit <= 0.4 * s.misfit[0] { s.fell + 1 } else { 0 };
        let sound = misfit <= 8.0 * floor || (s.fell >= 2 && misfit <= s.misfit[1] / 256.0) || s.fell >= 8;
        s.misfit = [misfit, s.misfit[0]];
        // The fit must hold when a smaller step is added: in units of f only the noise is left then.
        if let Some(b) = s.best.as_mut() {
            b.sound &= !(misfit > 8.0 * floor && misfit > 16.0 * b.misfit);
        }
        if let Some((value, error, q, apart, part)) = found {
            let (tn, un) = if central {
                (central_table(k / 2), (1..=k + 1).map(|i| i as f64).product::<f64>() / (h * h).powi((k / 2) as i32))
            } else {
                (side_table(k + 1), (1.0 / h).powi(k as i32 + 1))
            };
            let next = tn.get(q.max(k + 1 - if central { k - k / 2 } else { 0 })).filter(|w| w.len() <= s.rows.len()).map_or(0.0, |w| dot(w, &|r: &Row| (r.o, 0.0), &s.rows).0 * un);
            let shift = 2.0 * U * self.size * next.abs();
            let width = |q: usize| table.get(q).map_or(0.0, |w| turned(w, q, &s.rows)) * unit.abs();
            let lever = |q: usize| table.get(q).map_or(0.0, |w| w.iter().zip(&s.rows).map(|(w, r)| w.abs() * r.lever(central, k)).sum::<f64>()) * unit.abs();
            let new = Best { value, error, shift: if shift.is_finite() { shift } else { 0.0 }, apart: apart > 0.0, sound, misfit, noise: part, turned: width(q), lever: lever(q), row, step: h, q };
            // the first derivative on the same steps, against the slope very close to x: it must differ by more than its errors, and than 1/65536
            let slope = |q: usize| {
                let q = q.min(t1.len() - 1);
                let ((a, b), (c, _)) = (dot(&t1[q], &ds, &s.rows), dot(&t1[q - 1], &ds, &s.rows));
                (a * u1, (b + (a - c).abs()) * u1.abs())
            };
            let differs = |(a, e): (f64, f64)| pr.is_some_and(|p| (a - p.slope).abs() > e + 4.0 * p.slope_err + a.abs().max(p.slope.abs()) * pow2(-16));
            let agrees = !differs(slope(q));
            // An error as large as f's own movement over the steps, divided by h^k, says nothing: a bounded f with steps far too long gives
            // about 0 with such an error. A result is solid if its error is 1000 times smaller; to stand against the slope near x, 10^6 times,
            // twice (three extrapolations agree to 1/1000 by chance now and then).
            let moved = s.rows.iter().take(q).fold(0.0f64, |a, r| a.max(r.moved));
            let solid = error < moved * inverse / 1024.0;
            if agrees {
                match s.best {
                    Some(b) if (b.sound || !sound) && (b.value - value).abs() <= b.error + error => {
                        // (the error of a result that isn't sound means little: the first sound one replaces it)
                        if error < 0.7 * b.error {
                            s.gained = row;
                        }
                        if error < b.error {
                            s.best = Some(Best { sound: b.sound, ..new });
                            s.solid = solid;
                        }
                    }
                    Some(b) if b.sound && !sound => (),
                    _ => {
                        s.best = Some(new);
                        s.solid = solid;
                        s.gained = row;
                    }
                }
            }
            // the best first derivative of this row, by itself
            let (d, e1, q1) = (2..=s.rows.len().min(t1.len() - 1)).map(|q| (slope(q), q)).fold((0.0, f64::INFINITY, 0), |a, ((d, e), q)| if e < a.1 { (d, e, q) } else { a });
            if let (true, Some((v, e, q))) = (differs((d, e1)), plain) {
                // (f(x) itself doesn't count: it may be a peak, or next to a pole)
                let moved = s.rows.iter().take(q1).fold(f64::NEG_INFINITY, |a, r| a.max(r.high)) - s.rows.iter().take(q1).fold(f64::INFINITY, |a, r| a.min(r.low));
                if e1 < moved / h * pow2(-20) {
                    let new = Best { value: v, error: e, turned: width(q), lever: lever(q), ..new };
                    if s.seen.is_some_and(|(c, f)| (c - d).abs() <= e1 + f) {
                        if s.refused.is_none_or(|b| e < 0.7 * b.error) {
                            s.gained = row;
                        }
                        s.refused = Some(s.refused.filter(|b| b.error <= e).unwrap_or(new));
                    }
                    s.seen = Some((d, e1));
                }
            }
        }
        if let Some(b) = s.best {
            let good = b.error + b.shift <= o.atol + o.rtol * b.value.abs();
            // (a constant function moves nowhere: nothing is solid, and nothing can be gained)
            // Only if the noise is what is left (or there is a corner): an error far above it says that f has a finer structure, further down.
            let stuck = row >= s.gained + 6 && (b.error <= 16.0 * b.noise || pr.is_some_and(|p| p.kink.is_some_and(|k| k > 0.0))) && (s.solid || s.rows.iter().all(|r| r.moved <= r.zn));
            s.done = b.sound && b.row < row && (good || noise > b.error || stuck);
        } else if s.refused.is_some() {
            s.done = row >= s.gained + 6;
        }
    }

    fn conclude(&self, s: &State, ended: bool, scheme: Scheme, pr: Option<Probe>, o: &Options) -> Estimate {
        let r = self.judge(s, ended, scheme, pr, o);
        // a result was refuted and no other took its place: then the slope close to x says nothing for sure either
        match s.failed {
            Some(f) if !r.reliable() && r.status != Status::NotSmooth => if f.error.is_finite() && r.status != Status::Unresolved { f } else { Estimate { error: f64::INFINITY, ..if r.value.is_finite() { r } else { f } } },
            _ => r,
        }
    }
    fn judge(&self, s: &State, ended: bool, scheme: Scheme, pr: Option<Probe>, o: &Options) -> Estimate {
        let make = |b: Best, status| Estimate { value: b.value, error: b.error + b.shift + b.turned, status, scheme, step: b.step, nfev: 0 };
        let good = |b: Best| b.error + b.shift + b.turned <= o.atol + o.rtol * b.value.abs();
        if let (Some(b), Some(p)) = (s.best.or(s.refused), pr) {
            // or the slope is beyond the range; or, for k > 2, where long steps look right most easily, a result that says nothing (see `entry`)
            let empty = self.k > 2 && s.best.is_some() && !s.solid && s.span > 1024.0 * p.noise;
            let random = 8.0 * p.noise > p.size && 1024.0 * p.noise > s.span; // (with outliers. Not divided: the quotients may be subnormal)
            let zero = p.size == 0.0 && s.span == 0.0; // (0 wherever f was looked at: a constant)
            if (random && !zero) || (!zero && 8.0 * p.noise.max(p.spread) > s.span && p.noise.max(p.spread) > p.size * pow2(-20)) || !p.slope.is_finite() || empty {
                return Estimate { error: f64::INFINITY, ..make(b, Status::Unresolved) };
            }
        }
        // two answers, one with long steps that the slope close to x contradicts, one with short ones: f has a structure (or a rounding error)
        // in between, and values can't tell which it is
        if let (Some(b), None) = (s.best, s.refused) {
            if self.k > 1 && pr.is_some_and(|p| p.corner) {
                return Estimate { error: f64::INFINITY, ..make(b, Status::NotSmooth) };
            }
            let mut r = make(b, if good(b) { Status::Converged } else if s.done || ended { Status::NoiseLimit } else { Status::MaxLevels });
            if b.apart || !b.sound {
                r.status = Status::Inconsistent;
                r.error = if let (1, Some(p)) = (self.k, pr) { r.error.max((b.value - p.slope).abs() + p.slope_err) } else { f64::INFINITY };
            }
            if b.step < 8.0 * s.veiled && s.failed.is_some() {
                (r.status, r.error) = (Status::Inconsistent, f64::INFINITY);
            }
            if let (1, Some(p)) = (self.k, pr) {
                // (the slope moves away from the result as the points come closer to x)
                if p.wild && (b.value - p.other).abs() > (b.value - p.slope).abs().max(2.0 * r.error) {
                    (r.status, r.error) = (Status::Inconsistent, f64::INFINITY);
                }
            }
            if let (1, Some(k)) = (self.k, pr.and_then(|p| p.kink)) {
                let [a, _, c] = s.kink;
                // a corner: the slopes' difference doesn't shrink with the step (a smooth f: by 4 from c to a)
                if k >= 0.5 * a && c <= 2.0 * a && k > 2.0 * b.error {
                    r.status = Status::NotSmooth;
                    r.error = b.error.max(k / 2.0);
                }
            }
            return r;
        }
        match (s.refused, pr) {
            (Some(b), Some(p)) => {
                let mut r = make(b, Status::Inconsistent);
                if self.k == 1 {
                    r.error = b.error.max((b.value - p.slope).abs() + p.slope_err);
                    if let Some(c) = s.best {
                        r.error = r.error.max((b.value - c.value).abs() + c.error);
                    }
                } else {
                    r.error = f64::INFINITY;
                }
                r
            }
            (_, Some(p)) if self.k == 1 && p.slope.is_finite() => Estimate { value: p.slope, error: 2.0 * p.slope_err, status: Status::MaxLevels, scheme, step: self.delta, nfev: 0 },
            _ => Estimate::none(scheme),
        }
    }
}
#[derive(Clone, Copy)]
enum Verdict {
    Fits,
    No,
    /// it fits, but the polynomial isn't settled there: more steps would say more
    More,
}
/// f at PLACES times the step of exponent e: (offset, values, magnitudes)
struct Places {
    e: i32,
    at: Vec<(f64, Vec<f64>, Vec<f64>)>,
}
/// (t, f(x + t), magnitudes)
type Value = (f64, Vec<f64>, Vec<f64>);
/// what all outputs of a function share in one search
struct Shared {
    places: Vec<Places>,
    /// the noise at FAR times the first distance
    far: Option<Vec<Vec<Option<Probe>>>>,
    /// further out than the steps, see `Line::outside`
    beyond: Vec<Value>,
    /// how many of these are kept; one more is asked for again when it is wanted again
    most: usize,
}
/// Values kept for a function of many outputs: each is one of all outputs, and each output may ask for hundreds.
const KEPT: usize = 256;
impl Shared {
    fn ask<E>(&mut self, ev: &mut Eval<'_, E>, t: f64, v: &mut [f64], m: &mut [f64], keep: bool) -> Result<(), Error<E>> {
        if let Some(p) = self.beyond.iter().find(|p| p.0 == t) {
            v.copy_from_slice(&p.1);
            m.copy_from_slice(&p.2);
            return Ok(());
        }
        ev(t, v, m)?;
        if keep && self.beyond.len() < self.most {
            self.beyond.push((t, v.to_vec(), m.to_vec()));
        }
        Ok(())
    }
    fn keep(&mut self, t: f64, v: &[f64], m: &[f64]) {
        if self.beyond.len() < self.most && !self.beyond.iter().any(|p| p.0 == t) {
            self.beyond.push((t, v.to_vec(), m.to_vec()));
        }
    }
}
/// how far a value of size m may be off. (Never less than two units of the subnormal numbers: one for the value, which may be 0 because it is below the range, and one for halving it)
fn allowance(m: f64, m0: f64, pr: Option<Probe>, o: &Options) -> f64 {
    (2.0 * U * (m + m0)).max(pr.map_or(0.0, |p| p.noise)).max(o.noise * m).max(2.0 * TINY)
}
/// a change that three halvings of the interval left as it was: that of a corner is an eighth, that of a pole 8 times as large
fn steady(size: f64, before: f64) -> bool {
    size >= 0.6 * before && size <= 1.5 * before
}
/// what rounding may cost a result v below the normal numbers
pub(crate) fn lost(v: f64) -> f64 {
    if v.abs() < f64::MIN_POSITIVE { TINY } else { 0.0 }
}
impl State {
    fn new(done: bool, pr: Option<Probe>) -> State {
        State { all: Vec::new(), next: 0, pr, again: false, veiled: 0.0, asked: 0, failed: None, rows: Vec::new(), previous: Vec::new(), best: None, refused: None, seen: None, gained: 0, last: f64::INFINITY, misfit: [f64::INFINITY; 2], fell: 0, solid: false, span: 0.0, done, kink: [0.0; 3] }
    }
    fn forget(&mut self) {
        self.rows.clear();
        (self.misfit, self.fell) = ([f64::INFINITY; 2], 0);
        self.previous.clear();
    }
}

/// a result, and what its error was before the search for jumps on one side (`one_side`)
type Found = (Estimate, f64);
fn merge(a: Option<Found>, b: Option<Found>) -> Option<Found> {
    let (Some((a, was_a)), Some((b, was_b))) = (a, b) else { return a.or(b) };
    if a.status == Status::NonFinite {
        return Some((b, was_b));
    }
    if b.status == Status::NonFinite || (a.reliable() && !b.reliable()) {
        return Some((a, was_a));
    }
    if b.reliable() && !a.reliable() {
        return Some((b, was_b));
    }
    let (mut r, was) = if b.error < a.error { (b, was_b) } else { (a, was_a) };
    // (two results that contradict each other still do when a jump is found)
    if a.reliable() && (a.value - b.value).abs() > was_a + was_b {
        r.status = Status::Inconsistent;
        r.error = r.error.max((a.value - b.value).abs());
    }
    Some((r, was))
}

/// The level of the noise in 7 equally spaced values, after Moré and Wild (section 3): sigma_k^2 = gamma_k mean (k-th differences)^2,
/// gamma_k = k!^2 / (2k)!; the first k with three consecutive sigma within a factor 4 and differences of both signs. 0 if there is none.
fn noise_level(f: &[f64; 7]) -> f64 {
    let mut t = *f;
    let mut sigma = [0.0f64; 7];
    let mut signs = [false; 7];
    let mut gamma = 1.0;
    for k in 1..=6usize {
        for i in 0..7 - k {
            t[i] = t[i + 1] - t[i];
        }
        gamma *= k as f64 / (2.0 * (2.0 * k as f64 - 1.0));
        let d = &t[..7 - k];
        // (scaled, for the squares may overflow)
        let m = d.iter().fold(0.0f64, |a, b| a.max(b.abs()));
        if !(m.is_finite()) {
            return 0.0;
        }
        sigma[k] = if m == 0.0 { 0.0 } else { m * (gamma * d.iter().map(|v| (v / m) * (v / m)).sum::<f64>() / d.len() as f64).sqrt() };
        signs[k] = d.iter().any(|v| *v > 0.0) && d.iter().any(|v| *v < 0.0);
    }
    for k in 1..=4 {
        let (lo, hi) = (sigma[k].min(sigma[k + 1]).min(sigma[k + 2]), sigma[k].max(sigma[k + 1]).max(sigma[k + 2]));
        if hi <= 4.0 * lo && signs[k] {
            return sigma[k];
        }
    }
    0.0
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn noise_example() {
        // Moré-Wild, Table 3.1: the printed f values are rounded to 3 decimals; sigma_2 = 8.69e-4 there
        let s = noise_level(&[1.003, 1.011, 1.021, 1.033, 1.041, 1.050, 1.059]);
        assert!(s > 4e-4 && s < 2e-3, "{s}");
        assert_eq!(noise_level(&[1.0; 7]), 0.0);
    }
    #[test]
    fn steps() {
        for s in [1.0, 0.7, 0.75, 757.0 / 1024.0, 1e-5, 3e200] {
            let e = step_below(s);
            assert!(step(e) <= s && step(e + 1) > s, "{s}");
        }
        assert!((central_table(0)[2][0] - 4.0 / 3.0).abs() < 1e-16);
    }
}
