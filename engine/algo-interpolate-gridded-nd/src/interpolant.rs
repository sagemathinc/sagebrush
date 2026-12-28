//! What is computed once for each data set: slopes or B-spline coefficients along the axes.
use crate::axis::{fraction, hermite, locate, Kind, Stencil, W};
use crate::{poll, Cancel, Error, Grid, NanV, Order, CHUNK, MAX_LEN};
use crate::beyond::{slow, Beyond};
use crate::dd::Dw;
use pwcubic::{NanY, Pp, Samples, Slopes, Step, XOrder};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Method {
    Linear,
    Step(Step),
    /// Keys' cubic convolution; equally spaced axes only.
    Convolution,
    /// C2 cubic, not-a-knot.
    Spline,
    /// C4 degree 5, not-a-knot.
    Quintic,
    Pchip,
    Makima,
}

/// What an axis with at least two points needs, by method.
#[derive(Clone, Debug)]
pub(crate) enum Rule {
    Line,
    /// (`steps.rs` does these)
    Step,
    /// Slope coefficients for steps of 1: d[c*n+i] is that of the point j = c mod 3 near i. And the scaled step.
    Convolution(Vec<f64>, f64),
    Hermite,
    Quintic(bspline::Knots),
    /// Slopes that depend on the data: the window reaches `.1` points beyond the piece.
    Free(Slopes, usize),
}

#[derive(Clone, Debug)]
pub(crate) struct Axis {
    /// As given, increasing.
    pub x: Vec<f64>,
    /// x times 2^unit; empty for the step methods.
    pub scaled: Vec<f64>,
    pub unit: i32,
    /// 1 / mean step.
    pub per: f64,
    /// None: one point.
    pub rule: Option<Rule>,
    /// Entries of the coefficient array along this axis, and the number of the first one held (0 but after `resume`).
    pub len: usize,
    pub from: usize,
    /// Step in the coefficient array (in units of `r`).
    pub stride: usize,
}

/// An interpolant ready for queries.
#[derive(Clone, Debug)]
pub struct Interpolant {
    pub(crate) grid: Grid,
    pub(crate) method: Method,
    pub(crate) ax: Vec<Axis>,
    /// Row-major, the trailing values last. Empty when the data themselves serve.
    pub(crate) coef: Vec<f64>,
    /// The data and `coef` are the caller's times 2^-gain.
    pub(crate) gain: i32,
    /// Pchip, Makima: no slope or coefficient can overflow (SPEC.md, proof 7).
    pub(crate) tame: bool,
}

pub(crate) fn from_cubic(e: pwcubic::Error, a: usize) -> Error {
    match e {
        pwcubic::Error::Cancelled => Error::Cancelled,
        pwcubic::Error::TooLarge => Error::TooLarge,
        pwcubic::Error::Spacing => Error::Spacing(a),
        pwcubic::Error::TooFew => Error::TooFew(a),
        pwcubic::Error::Length => Error::Length,
        _ => Error::Overflow,
    }
}
fn from_bspline(e: bspline::Error) -> Error {
    match e {
        bspline::Error::Cancelled => Error::Cancelled,
        bspline::Error::TooLarge => Error::TooLarge,
        _ => Error::Overflow,
    }
}

/// 2^e, |e| <= 1022.
pub(crate) fn pow2(e: i32) -> f64 {
    f64::from_bits(((1023 + e.clamp(-1022, 1022)) as u64) << 52)
}

fn extent(x: &[f64]) -> f64 {
    x[x.len() - 1] - x[0]
}

/// v 2^e.
pub(crate) fn ldexp(mut v: f64, mut e: i32) -> f64 {
    while e != 0 && v != 0.0 && v.is_finite() {
        let k = e.clamp(-1000, 1000);
        v *= pow2(k);
        e -= k;
    }
    v
}

/// x times the power of two (its exponent is returned) that brings its extent into [1, 2). All steps must stay above 2^-900 and exact.
fn rescale(x: &[f64], a: usize) -> Result<(Vec<f64>, i32), Error> {
    let span = x[x.len() - 1] - x[0];
    let e = ((span.to_bits() >> 52) as i32 & 0x7ff) - 1023;
    if e < -1022 {
        return Err(Error::Span(a));
    }
    let u = -e.clamp(-1000, 1000);
    let s: Vec<f64> = x.iter().map(|v| v * pow2(u)).collect();
    let ok = s.iter().zip(x).all(|(s, v)| s * pow2(-u) == *v) && s.windows(2).all(|w| w[1] - w[0] >= pow2(-900));
    if ok && s[s.len() - 1].is_finite() && s[0].is_finite() { Ok((s, u)) } else { Err(Error::Span(a)) }
}

/// Multiplies v by 2^-g (g is returned) if its largest number is outside 2^-400..2^400 and nothing is lost by it. Several g are tried.
fn moderate(v: &mut [f64], cancel: Cancel) -> Result<i32, Error> {
    let mut big = 0.0f64;
    for v in v.chunks(CHUNK) {
        poll(cancel)?;
        big = v.iter().fold(big, |a, b| a.max(b.abs()));
    }
    let tries: &[i32] = if big > pow2(400) { &[624, 300, 100] } else if big < pow2(-400) && big > 0.0 { &[-624] } else { &[] };
    for &g in tries {
        if v.iter().all(|&v| v.is_nan() || v * pow2(-g) * pow2(g) == v) {
            for v in v {
                *v *= pow2(-g);
            }
            return Ok(g);
        }
    }
    Ok(0)
}

fn never() -> bool {
    false
}

/// The cancel function for a call on so many numbers: the callers here ask between calls, and the 1-D packs ask for every column.
fn during(numbers: usize, cancel: Cancel) -> Cancel {
    if numbers <= 2 * CHUNK { &never } else { cancel }
}

/// What `Interpolant::new` computes from the data for Spline and Quintic, to be kept for `Interpolant::resume`.
#[derive(Clone, Debug)]
pub struct Coefficients {
    /// Row-major, the trailing values last. An axis of n points has `Interpolant::entries` of them.
    pub values: Vec<f64>,
    /// `values` are those of the caller's data times 2^-gain.
    pub gain: i32,
}

impl Interpolant {
    /// How many coefficients an axis of n points has.
    pub fn entries(method: Method, n: usize) -> usize {
        if method == Method::Spline && n > 2 { 2 * n + 6 } else { n }
    }

    /// Those that queries read whose pieces are lo to hi (piece i goes from point i to point i+1; a query outside belongs
    /// to the first or last one): from, and up to but without. n >= 2.
    pub fn reads(method: Method, n: usize, lo: usize, hi: usize) -> (usize, usize) {
        match method {
            // (the three at each end are the curve beyond it, which derivatives in the end pieces read too)
            Method::Spline if n > 2 => (if lo == 0 { 0 } else { 2 * lo + 3 }, if hi + 2 >= n { 2 * n + 6 } else { 2 * hi + 7 }),
            // (the knots inside are the points 3 to n-4)
            Method::Quintic => (lo.saturating_sub(2).min(n - 6), hi.saturating_sub(2).min(n - 6) + 6),
            _ => (0, n),
        }
    }

    /// The coefficients, and the rest given up.
    pub fn into_coefficients(self) -> Coefficients {
        Coefficients { values: if self.coef.is_empty() { self.grid.v } else { self.coef }, gain: self.gain }
    }

    /// An interpolant from the coefficients that `new` made for the same axes (increasing), or from a part of them: on
    /// axis a the entries from held[a].0 up to but without held[a].1. `eval` gives the same bits; a query that reads
    /// another entry is an error (`Length`).
    pub fn resume(axes: &[&[f64]], trailing: usize, method: Method, coef: Coefficients, held: &[(usize, usize)], cancel: Cancel) -> Result<Interpolant, Error> {
        if !matches!(method, Method::Spline | Method::Quintic) {
            return Err(Error::Method);
        }
        let grid = Grid::frame(axes, trailing, Order::C, MAX_LEN, cancel)?;
        if held.len() != axes.len() || grid.flip.contains(&true) {
            return Err(Error::Length);
        }
        let mut ax = Interpolant::axes(&grid, method, cancel)?;
        for (x, &(from, to)) in ax.iter_mut().zip(held) {
            if from >= to || to > x.len {
                return Err(Error::Length);
            }
            (x.from, x.len) = (from, to - from);
        }
        if Interpolant::strides(&mut ax, trailing)? != coef.values.len() {
            return Err(Error::Length);
        }
        Ok(Interpolant { grid, method, ax, coef: coef.values, gain: coef.gain, tame: false })
    }

    /// Sets the strides; the size of the whole array.
    fn strides(ax: &mut [Axis], r: usize) -> Result<usize, Error> {
        let total = ax.iter().map(|x| x.len).chain([r]).try_fold(1usize, |p, n| p.checked_mul(n).filter(|&p| p <= MAX_LEN)).ok_or(Error::TooLarge)?;
        for a in (1..ax.len()).rev() {
            ax[a - 1].stride = ax[a].stride * ax[a].len;
        }
        Ok(total)
    }

    /// What depends on the axes alone.
    fn axes(grid: &Grid, method: Method, cancel: Cancel) -> Result<Vec<Axis>, Error> {
        let mut ax = Vec::with_capacity(grid.x.len());
        for (a, x) in grid.x.iter().enumerate() {
            poll(cancel)?;
            let n = x.len();
            if method == Method::Quintic && n < 6 {
                return Err(Error::TooFew(a));
            }
            let (mut scaled, mut unit) = (Vec::new(), 0);
            if n > 1 && matches!(method, Method::Spline | Method::Convolution | Method::Quintic) {
                if method == Method::Convolution && !pwcubic::equally_spaced(x) {
                    return Err(Error::Unequal(a));
                }
                (scaled, unit) = rescale(x, a)?;
            }
            if n > 1 && matches!(method, Method::Pchip | Method::Makima | Method::Linear) {
                // (these can do with the steps as they are)
                (scaled, unit) = rescale(x, a).unwrap_or_else(|_| (x.clone(), 0));
            }
            poll(cancel)?;
            let rule = if n == 1 {
                None
            } else {
                Some(match method {
                    Method::Linear => Rule::Line,
                    Method::Spline | Method::Convolution if n == 2 => Rule::Line,
                    Method::Step(_) => Rule::Step,
                    Method::Spline => Rule::Hermite,
                    Method::Pchip => Rule::Free(Slopes::Pchip, 1),
                    Method::Makima => Rule::Free(Slopes::Makima, 2),
                    Method::Convolution => {
                        let y: Vec<f64> = (0..3 * n).map(|i| if (i % n) % 3 == i / n { 1.0 } else { 0.0 }).collect();
                        let unit: Vec<f64> = (0..n).map(|i| i as f64).collect();
                        let s = Samples::new(&unit, &y, 3, XOrder::Strict, cancel).map_err(|e| from_cubic(e, a))?;
                        Rule::Convolution(pwcubic::slopes(&s, &Slopes::Convolution, cancel).map_err(|e| from_cubic(e, a))?, extent(&scaled) / (n - 1) as f64)
                    }
                    Method::Quintic => {
                        let mut t = vec![scaled[0]; 6];
                        t.extend_from_slice(&scaled[3..n - 3]);
                        t.extend([scaled[n - 1]; 6]);
                        poll(cancel)?;
                        Rule::Quintic(bspline::Knots::new(&t, 5).map_err(from_bspline)?)
                    }
                })
            };
            let len = Interpolant::entries(method, n);
            poll(cancel)?;
            let per = if n > 1 { (n - 1) as f64 / (x[n - 1] - x[0]) } else { 0.0 };
            ax.push(Axis { x: x.clone(), scaled, unit, per, rule, len, from: 0, stride: 1 });
        }
        Ok(ax)
    }

    pub fn new(grid: Grid, method: Method, nan: NanV, cancel: Cancel) -> Result<Interpolant, Error> {
        poll(cancel)?;
        let mut ax = Interpolant::axes(&grid, method, cancel)?;
        Interpolant::strides(&mut ax, grid.r)?;
        let takes_inf = matches!(method, Method::Linear | Method::Step(_));
        // (which of the trailing columns hold a NaN)
        let mut spoiled = vec![false; if method == Method::Quintic { grid.r } else { 1 }];
        for (b, c) in grid.v.chunks(CHUNK).enumerate() {
            poll(cancel)?;
            if c.iter().all(|v| v.is_finite()) {
                continue;
            }
            for (i, v) in c.iter().enumerate() {
                if v.is_nan() {
                    let k = (b * CHUNK + i) % spoiled.len();
                    spoiled[k] = true;
                }
                if (v.is_nan() && nan == NanV::Error) || (v.is_infinite() && !takes_inf) {
                    return Err(Error::BadValue(grid.callers(b * CHUNK + i)));
                }
            }
        }
        let mut grid = grid;
        let gain = if takes_inf { 0 } else { moderate(&mut grid.v, cancel)? };
        let coef = match method {
            Method::Spline => pairs(&grid, &ax, cancel)?,
            Method::Quintic => quintic(&grid, &ax, &spoiled, cancel)?,
            _ => Vec::new(),
        };
        let mut small = true;
        for v in grid.v.chunks(CHUNK) {
            poll(cancel)?;
            small = small && v.iter().all(|v| v.is_nan() || v.abs() <= pow2(400));
        }
        let tame = small
            && ax.iter().all(|x| x.scaled.len() < 2 || (extent(&x.scaled) < 2.0 && x.scaled.windows(2).all(|w| w[1] - w[0] >= pow2(-500))));
        Ok(Interpolant { grid, method, ax, coef, gain, tame })
    }

    pub fn method(&self) -> Method {
        self.method
    }
    pub fn grid(&self) -> &Grid {
        &self.grid
    }
    pub(crate) fn coefs(&self) -> &[f64] {
        if self.coef.is_empty() { &self.grid.v } else { &self.coef }
    }
}

/// Runs `f` on batches of columns along the middle index of v = [outer][n][inner]: f(columns of n values, their number) gives
/// as many columns of `m` values, written to [outer][m][inner] by `put(array, index, value)`.
pub(crate) fn along(
    v: &[f64], n: usize, inner: usize, cancel: Cancel, f: &mut dyn FnMut(&[f64], usize) -> Result<Vec<f64>, Error>,
    put: &mut dyn FnMut(usize, usize, usize, f64),
) -> Result<(), Error> {
    let batch = (CHUNK / n).clamp(1, inner);
    let mut y = Vec::with_capacity(batch * n);
    for (o, block) in v.chunks_exact(n * inner).enumerate() {
        for from in (0..inner).step_by(batch) {
            poll(cancel)?;
            let k = batch.min(inner - from);
            y.clear();
            for i in from..from + k {
                y.extend(block[i..].iter().step_by(inner));
            }
            let r = f(&y, k)?;
            let m = r.len() / k;
            for (c, col) in r.chunks_exact(m.max(1)).enumerate() {
                for (j, &z) in col.iter().enumerate() {
                    put(o, j, from + c, z);
                }
            }
        }
    }
    Ok(())
}

fn zeros(n: usize) -> Result<Vec<f64>, Error> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| Error::TooLarge)?;
    v.resize(n, 0.0);
    Ok(v)
}

/// On every axis with 3 points or more: [c1, c2, c3] beyond the left end, (value, slope) for each point, [c1, c2, c3] beyond the right end.
fn pairs(g: &Grid, ax: &[Axis], cancel: Cancel) -> Result<Vec<f64>, Error> {
    let mut v = zeros(g.v.len())?;
    v.copy_from_slice(&g.v);
    let mut inner = g.r;
    for (a, x) in ax.iter().enumerate().rev() {
        let n = x.x.len();
        if !matches!(x.rule, Some(Rule::Hermite)) {
            inner *= n;
            continue;
        }
        let mut out = zeros(v.len() / n * x.len)?;
        for (o, w) in out.chunks_exact_mut(x.len * inner).zip(v.chunks_exact(n * inner)) {
            for (o, w) in o[3 * inner..].chunks_exact_mut(2 * inner).zip(w.chunks_exact(inner)) {
                o[..inner].copy_from_slice(w);
            }
        }
        let ends = [Beyond::new(x, false), Beyond::new(x, true)];
        along(&v, n, inner, cancel, &mut |y, k| {
            let cancel = during(y.len(), cancel);
            let s = Samples::new(&x.scaled, y, k, XOrder::Strict, cancel).map_err(|e| from_cubic(e, a))?;
            let d = pwcubic::slopes(&s, &Slopes::Spline, cancel).map_err(|e| from_cubic(e, a))?;
            // (for each column n slopes, then the ends)
            let mut r = Vec::with_capacity((n + 6) * k);
            for (c, (y, d)) in y.chunks_exact(n).zip(d.chunks_exact(n)).enumerate() {
                if c % 256 == 255 {
                    poll(cancel)?;
                }
                r.extend(d);
                for (e, right) in ends.iter().zip([false, true]) {
                    r.extend(if d[0].is_nan() {
                        [f64::NAN; 3]
                    } else if let Some(e) = e {
                        e.at(x, y, d, a, cancel)?
                    } else {
                        slow(x, y, right, a, cancel)?
                    });
                }
            }
            Ok(r)
        }, &mut |o, j, i, z| {
            let to = if j < n { 2 * j + 4 } else if j < n + 3 { j - n } else { n + j };
            out[(o * x.len + to) * inner + i] = z;
        })?;
        v = out;
        inner *= x.len;
    }
    Ok(v)
}

/// Weights as `hermite`'s for the parabola through both values and the slope at the end that q is beyond.
fn parabola(left: bool, t: f64, u: f64, h: f64, nu: usize) -> [f64; W] {
    let (s, r) = if left { (t, u) } else { (u, t) };
    // (value at the near end 1 - s^2, at the far end s^2, slope s r, by the distance s in the direction of the piece)
    let (far, slope) = match nu {
        0 => (s * s, h * (s * r)),
        1 => (2.0 * s / h, r - s),
        2 => (2.0 / h / h, -2.0 / h),
        _ => (0.0, 0.0),
    };
    let near = if nu == 0 { r * (1.0 + s) } else { -far };
    if left {
        [near, slope, far, 0.0, 0.0, 0.0]
    } else if nu == 1 {
        [-far, 0.0, -near, slope, 0.0, 0.0]
    } else {
        [far, 0.0, near, -slope, 0.0, 0.0]
    }
}

/// Largest miss at a grid point, relative to the largest number of its data set, that Quintic accepts from its solver.
const MISS: f64 = 1e-6;
/// Largest norm of an axis's inverse collocation matrix: times 2^-53 it is about 1e-6.
const NORM: f64 = (1u64 << 33) as f64;

/// Tensor B-spline coefficients. `Spacing` if the equations of an axis are too ill-conditioned, or if the result misses the data.
fn quintic(g: &Grid, ax: &[Axis], spoiled: &[bool], cancel: Cancel) -> Result<Vec<f64>, Error> {
    let mut v = g.v.clone();
    // (a column with a NaN: solved as 0, then all NaN; the others don't notice)
    let blot = |v: &mut [f64], with: f64| {
        for (k, _) in spoiled.iter().enumerate().filter(|(_, &s)| s) {
            v.iter_mut().skip(k).step_by(g.r).for_each(|v| *v = with);
        }
    };
    blot(&mut v, 0.0);
    let mut solvers = Vec::with_capacity(ax.len());
    let mut worst = (0.0, 0);
    for (a, x) in ax.iter().enumerate() {
        poll(cancel)?;
        solvers.push(if let Some(Rule::Quintic(knots)) = &x.rule {
            let mut c = || cancel();
            let lu = knots.collocation(&x.scaled, &[], &[], &mut c).and_then(|m| m.factor(&mut c)).map_err(from_bspline)?;
            let rows = knots.design(&x.scaled, 0, bspline::Outside::Error, &mut c).map_err(from_bspline)?;
            // The inverse has alternating signs (the matrix is totally positive), so this one solution shows its norm. SPEC.md, "Quintic".
            let signs: Vec<f64> = (0..x.x.len()).map(|i| if i % 2 == 0 { 1.0 } else { -1.0 }).collect();
            let k = lu.solve(&signs, 1, &mut c).map_err(from_bspline)?.iter().fold(0.0f64, |a, b| if b.is_nan() { f64::INFINITY } else { a.max(b.abs()) });
            if k > worst.0 {
                worst = (k, a);
            }
            Some((lu, rows))
        } else {
            None
        });
    }
    if worst.0 > NORM {
        return Err(Error::Spacing(worst.1));
    }
    let mut inner = g.r;
    for (a, x) in ax.iter().enumerate().rev() {
        let n = x.x.len();
        if let Some((lu, _)) = &solvers[a] {
            let mut out = vec![0.0; v.len()];
            along(&v, n, inner, cancel, &mut |y, k| {
                let cancel = during(y.len(), cancel);
                lu.solve(y, k, &mut || cancel()).map_err(from_bspline)
            }, &mut |o, j, i, z| out[(o * n + j) * inner + i] = z)?;
            v = out;
        }
        inner *= n;
    }
    // The values at the grid points, from the coefficients, beside the data
    let mut p = v.clone();
    let mut inner = g.r;
    for (a, x) in ax.iter().enumerate().rev() {
        let n = x.x.len();
        if let Some((_, rows)) = &solvers[a] {
            let mut out = vec![0.0; v.len()];
            along(&p, n, inner, cancel, &mut |c, _| {
                Ok(c.chunks_exact(n).flat_map(|c| {
                    rows.data.chunks_exact(W).zip(&rows.offset).map(|(w, &o)| w.iter().zip(&c[o..]).map(|(w, c)| w * c).sum())
                }).collect())
            }, &mut |o, j, i, z| out[(o * n + j) * inner + i] = z)?;
            p = out;
        }
        inner *= n;
    }
    let mut big = vec![0.0f64; g.r];
    let mut miss = vec![0.0f64; g.r];
    for (p, y) in p.chunks_exact(g.r).zip(g.v.chunks_exact(g.r)) {
        for (k, (p, y)) in p.iter().zip(y).enumerate() {
            if !spoiled[k] {
                big[k] = big[k].max(y.abs());
                let m = (p - y).abs();
                miss[k] = if m.is_nan() { f64::INFINITY } else { miss[k].max(m) };
            }
        }
    }
    // (the data are of moderate size: 1e-290 is nothing)
    if miss.iter().zip(&big).any(|(m, b)| *m > MISS * b + 1e-290) {
        return Err(Error::Spacing(worst.1));
    }
    blot(&mut v, f64::NAN);
    Ok(v)
}

impl Axis {
    /// q in the scaled coordinate. If it underflows it still isn't a grid point: it moves away from 0 (no step is below 2^-900).
    pub(crate) fn scale(&self, q: f64) -> f64 {
        let s = ldexp(q, self.unit);
        if s.abs() >= f64::MIN_POSITIVE || ldexp(s, -self.unit) == q {
            s
        } else if q > 0.0 {
            s.next_up()
        } else {
            s.next_down()
        }
    }

    /// The exponent of the longest step that decides the spline beyond an end: of the two last ones, or of all with 4 points.
    pub(crate) fn reach(&self, right: bool) -> i32 {
        let x = &self.scaled[..];
        let w = if x.len() == 4 { 4 } else { 3 };
        let x = if right { &x[x.len() - w..] } else { &x[..w] };
        let h = x.windows(2).fold(0.0f64, |h, w| h.max(w[1] - w[0]));
        ((h.to_bits() >> 52) as i32 & 0x7ff) - 1023
    }

    /// Spline: whether q, in piece i or outside, is answered by the polynomial that continues the curve beyond an end; `true`: the right one.
    fn end(&self, i: usize, q: f64, nu: usize) -> Option<bool> {
        let x = &self.x[..];
        let l = x.len() - 1;
        let h = |i: usize| x[i + 1] - x[i];
        if q < x[0] {
            return Some(false);
        }
        if q > x[l] {
            return Some(true);
        }
        if nu == 0 {
            return None;
        }
        // A derivative in an end piece: if another piece of the same cubic is longer, the piece's own coefficients are rougher
        let longer = |i: usize| (0..=l - 1).filter(|j| j.abs_diff(i) == 1 || l == 3).any(|j| h(j) > h(i));
        if i == 0 && longer(0) {
            Some(false)
        } else if i + 1 == l && longer(i) {
            Some(true)
        } else {
            None
        }
    }

    /// The nu-th derivative of y + c1 s + c2 s^2 + c3 s^3 about an end.
    fn about(&self, right: bool, q: f64, nu: usize) -> Stencil {
        let n = self.x.len();
        let e = -self.reach(right);
        // (the powers of the distance with one rounding each)
        let s = Dw::from_sum(q, -self.x[if right { n - 1 } else { 0 }]);
        let s = Dw::new(ldexp(s.hi, self.unit + e), ldexp(s.lo, self.unit + e));
        let (s, s2, s3) = if s.hi.abs() < pow2(300) && s.hi.abs() > pow2(-300) { (s.hi, (s * s).hi, (s * s * s).hi) } else { (s.hi, s.hi * s.hi, s.hi * s.hi * s.hi) };
        let c = match nu {
            0 => [1.0, s, s2, s3],
            1 => [0.0, 1.0, 2.0 * s, 3.0 * s2],
            2 => [0.0, 0.0, 2.0, 6.0 * s],
            3 => [0.0, 0.0, 0.0, 6.0],
            _ => [0.0; 4],
        };
        let [y, a, b, c] = c.map(|c| ldexp(c, e * nu.min(3) as i32));
        // (the slope of the end point lies between; its weight is 0)
        if right {
            Stencil { at: 2 * n + 1, width: 5, kind: Kind::Plain(0), w: [y, 0.0, a, b, c, 0.0] }
        } else {
            Stencil { at: 0, width: 4, kind: Kind::Plain(3), w: [a, b, c, y, 0.0, 0.0] }
        }
    }

    /// The stencils of the coordinates in q (finite; `true`: moved to the end), nu-th derivative with respect to the scaled coordinate, for the methods linear in the data but the step methods.
    pub(crate) fn stencils(&self, q: &[(f64, bool)], nu: usize, out: &mut Vec<Stencil>) {
        let x = &self.x[..];
        let n = x.len();
        let Some(rule) = &self.rule else {
            out.extend(q.iter().map(|_| if nu == 0 { Stencil::one(0) } else { Stencil::ZERO }));
            return;
        };
        if let Rule::Quintic(k) = rule {
            return self.quintic(k, q, nu, out);
        }
        let mut hint = 0;
        for &(q, moved) in q {
            if moved && nu > 0 {
                out.push(Stencil::ZERO);
                continue;
            }
            let i = locate(x, q, hint, self.per);
            hint = i;
            if nu == 0 {
                if q == x[i] || q == x[i + 1] {
                    let i = i + (q != x[i]) as usize;
                    // (a pair on this axis is two entries, after the three of the left end)
                    out.push(Stencil::one(if matches!(rule, Rule::Hermite) { 2 * i + 3 } else { i }));
                    continue;
                }
            }
            let mut w = [0.0; W];
            out.push(match rule {
                Rule::Line => {
                    let h = x[i + 1] - x[i];
                    if nu == 0 {
                        // (the weight of the farther point)
                        let b = (q - x[i] > x[i + 1] - q) as usize;
                        w[0] = if b == 0 { fraction(q, x[i], h) } else { fraction(x[i + 1], q, h) };
                        Stencil { at: i, width: 2, kind: Kind::Line(b, q > x[i] && q < x[i + 1]), w }
                    } else {
                        w[1] = if nu == 1 { 1.0 / (self.scaled[i + 1] - self.scaled[i]) } else { 0.0 };
                        Stencil { at: i, width: 2, kind: Kind::Sum(0, true), w }
                    }
                }
                Rule::Hermite => {
                    if let Some(right) = self.end(i, q, nu) {
                        out.push(self.about(right, q, nu));
                        continue;
                    }
                    let w = self.cubic(i, q, nu);
                    Stencil { at: 2 * i + 3, width: 4, kind: Kind::Hermite(if w[2] > w[0] { 2 } else { 0 }, nu > 0), w }
                }
                Rule::Convolution(d, _) => {
                    let c = self.cubic(i, q, nu);
                    let from = i.saturating_sub(1).min(n.saturating_sub(3));
                    let to = (i + 2).max(from + 2).min(n - 1);
                    let b = i - from + (c[2] > c[0]) as usize;
                    for j in from..=to {
                        // (the slopes at i and i+1; a coefficient that isn't in reach of a slope isn't read)
                        let near = |k: usize| {
                            let lo = k.saturating_sub(1).min(n.saturating_sub(3));
                            if j >= lo && j <= lo + 2 { d[(j % 3) * n + k] } else { 0.0 }
                        };
                        w[j - from] = c[1] * near(i) + c[3] * near(i + 1);
                    }
                    w[i - from] += c[0];
                    w[i - from + 1] += c[2];
                    Stencil { at: from, width: to - from + 1, kind: Kind::Sum(b, nu > 0), w }
                }
                // (not reached: handled above, or never asked for)
                Rule::Step | Rule::Quintic(_) | Rule::Free(..) => Stencil::ZERO,
            });
        }
    }

    /// Hermite weights on piece i (any q).
    fn cubic(&self, i: usize, q: f64, nu: usize) -> [f64; W] {
        // (convolution: slopes for steps of 1, the mean step is the unit)
        let even = if let Some(Rule::Convolution(_, h)) = &self.rule { Some(*h) } else { None };
        let mut h = self.scaled[i + 1] - self.scaled[i];
        if let Some(mean) = even {
            h /= mean;
        }
        // (t and 1-t each from a difference; from the unscaled numbers, as the ratio is the same)
        let g = self.x[i + 1] - self.x[i];
        // (parabolas: all of 3 points, and convolution's end pieces, whose end slope is chosen so. The third derivative is 0, not a rounding error)
        let l = self.x.len() - 1;
        let flat = (l == 2 && even.is_none()) || (even.is_some() && (i == 0 || i + 1 == l) && h == 1.0);
        let nu = if flat && nu == 3 { 4 } else { nu };
        let (t, u) = (fraction(q, self.x[i], g), fraction(self.x[i + 1], q, g));
        let mut w = if even.is_some() && (q < self.x[0] || q > self.x[l]) { parabola(q < self.x[0], t, u, h, nu) } else { hermite(t, u, h, nu) };
        if let Some(h) = even {
            for _ in 0..nu.min(3) {
                w.iter_mut().for_each(|w| *w /= h);
            }
        }
        w
    }

    fn quintic(&self, k: &bspline::Knots, q: &[(f64, bool)], nu: usize, out: &mut Vec<Stencil>) {
        let (lo, hi) = (self.x[0], self.x[self.x.len() - 1]);
        let s: Vec<f64> = q.iter().map(|q| self.scale(q.0)).collect();
        let bad = [f64::NAN; W];
        // (outside: point by point, as one far point must not refuse the others)
        let rows = k.design(&s, nu, bspline::Outside::Nan, &mut never);
        for (i, &(q, moved)) in q.iter().enumerate() {
            if moved && nu > 0 {
                out.push(Stencil::ZERO);
                continue;
            }
            let mut w = bad;
            let mut at = 0;
            match &rows {
                Ok(r) if q >= lo && q <= hi => {
                    at = r.offset[i];
                    w.copy_from_slice(&r.data[i * W..(i + 1) * W]);
                }
                _ => if let Ok((o, r)) = k.basis(s[i], nu, true) {
                    at = o;
                    w.copy_from_slice(&r);
                },
            }
            let b = (1..W).fold(0, |b, j| if w[j] > w[b] { j } else { b });
            out.push(Stencil { at, width: W, kind: Kind::Sum(b, nu > 0), w });
        }
    }

    /// The window [from, to] of points that a method with free slopes reads at q; one point at a grid coordinate.
    pub(crate) fn window(&self, q: f64, hint: &mut usize) -> (usize, usize) {
        let n = self.x.len();
        let Some(Rule::Free(_, reach)) = self.rule else { return (0, 0) };
        let i = locate(&self.x, q, *hint, self.per);
        *hint = i;
        if q == self.x[i] {
            (i, i)
        } else if q == self.x[i + 1] {
            (i + 1, i + 1)
        } else {
            (i.saturating_sub(reach), (i + 1 + reach).min(n - 1))
        }
    }
}

/// The values at q of the interpolants through the columns y over x (free slopes), column after column, in blocks: the results of
/// `Pp` and its coefficients have the same limit of 2^27 as the arguments. If a column overflows it is done by `piece`;
/// `strict`: an error.
/// Asks `cancel` between blocks; the caller asks before.
pub(crate) fn free(x: &[f64], y: &[f64], q: &[f64], rule: &Slopes, strict: bool, cancel: Cancel) -> Result<Vec<f64>, Error> {
    let n = x.len();
    let block = (CHUNK / n.max(q.len())).max(1);
    // Inside: the slopes, and the cubic of the piece. Outside: the curve that `Pp` continues with, which is dearer
    let mut hint = 0;
    let inside: Vec<Option<(usize, f64, f64)>> = q.iter().map(|&q| (q >= x[0] && q <= x[n - 1]).then(|| {
        hint = locate(x, q, hint, 0.0);
        let (a, b) = (x[hint], x[hint + 1]);
        (hint, fraction(q, a, b - a), fraction(b, q, b - a))
    })).collect();
    let beyond: Vec<f64> = q.iter().zip(&inside).filter(|(_, i)| i.is_none()).map(|(&q, _)| q).collect();
    let mut out = Vec::with_capacity(y.len() / n * q.len());
    for (b, y) in y.chunks(block * n).enumerate() {
        if b > 0 {
            poll(cancel)?;
        }
        // `whole`: all by `Pp`, whose slopes needn't be doubles
        let part = |y: &[f64], whole: bool| {
            let cancel = during(y.len(), cancel);
            let s = Samples::new(x, y, y.len() / n, XOrder::Strict, cancel)?;
            if whole {
                return Pp::interpolate(&s, rule, NanY::Propagate, cancel)?.eval(q, 0, pwcubic::Outside::Extrapolate, cancel);
            }
            let far = if beyond.is_empty() { Vec::new() } else {
                Pp::interpolate(&s, rule, NanY::Propagate, cancel)?.eval(&beyond, 0, pwcubic::Outside::Extrapolate, cancel)?
            };
            if beyond.len() == q.len() {
                return Ok(far);
            }
            let mut far = far.into_iter();
            let d = pwcubic::slopes(&s, rule, cancel)?;
            let mut v = Vec::with_capacity(y.len() / n * q.len());
            for (y, d) in y.chunks_exact(n).zip(d.chunks_exact(n)) {
                v.extend(inside.iter().map(|i| match *i {
                    None => far.next().unwrap_or(f64::NAN),
                    Some((i, t, u)) => curve(x[i + 1] - x[i], [y[i], y[i + 1]], [d[i], d[i + 1]], t, u, *rule == Slopes::Pchip),
                }));
            }
            Ok(v)
        };
        match part(y, false) {
            Ok(v) => out.extend(v),
            Err(pwcubic::Error::Overflow(..)) if !strict => {
                for y in y.chunks(n) {
                    match part(y, false).or_else(|e| if matches!(e, pwcubic::Error::Overflow(..)) { part(y, true) } else { Err(e) }) {
                        Ok(v) => out.extend(v),
                        Err(pwcubic::Error::Overflow(..)) => for &q in q {
                            out.push(piece(x, y, q, rule)?);
                        },
                        Err(e) => return Err(from_cubic(e, 0)),
                    }
                }
            }
            Err(e) => return Err(from_cubic(e, 0)),
        }
    }
    for v in &mut out {
        if v.is_infinite() {
            *v = f64::NAN;
        }
    }
    Ok(out)
}

/// The cubic with these values and slopes at t = 1 - u, inside; `within`: rounding must not take it beyond the values.
#[inline]
fn curve(h: f64, y: [f64; 2], d: [f64; 2], t: f64, u: f64, within: bool) -> f64 {
    if t == 0.0 {
        return y[0];
    }
    if u == 0.0 {
        return y[1];
    }
    // (h d is of the size of the values, whatever h is)
    let slopes = (h * d[0]) * (t * u * u) - (h * d[1]) * (t * t * u);
    let v = if t <= u { y[0] + ((y[1] - y[0]) * (t * t * (1.0 + 2.0 * u)) + slopes) } else { y[1] + ((y[0] - y[1]) * (u * u * (1.0 + 2.0 * t)) + slopes) };
    let (a, b) = if y[0] <= y[1] { (y[0], y[1]) } else { (y[1], y[0]) };
    // (comparisons, so that a NaN stays)
    if within && v < a { a } else if within && v > b { b } else { v }
}

/// One value of one column whose window has an overflow somewhere: only the piece of q is built. NaN if that isn't possible either.
#[cold]
fn piece(x: &[f64], y: &[f64], q: f64, rule: &Slopes) -> Result<f64, Error> {
    if y.iter().any(|y| y.is_nan()) {
        return Ok(f64::NAN);
    }
    let i = locate(x, q, 0, 0.0);
    let e = ((x[i + 1] - x[i]).to_bits() >> 52) as i32 - 1023;
    // `slopes` wants all slopes of the window to be doubles: in the unit of x, or in that of this step
    for e in [0, -e] {
        let s: Vec<f64> = x.iter().map(|&x| ldexp(x, e)).collect();
        if s.iter().zip(x).any(|(s, &x)| !s.is_finite() || ldexp(*s, -e) != x) {
            continue;
        }
        let one = |x: &[f64], y: &[f64]| Samples::new(x, y, 1, XOrder::Strict, &never);
        let v = one(&s, y).and_then(|w| pwcubic::slopes(&w, rule, &never)).and_then(|d| {
            Pp::hermite(&one(&s[i..i + 2], &y[i..i + 2])?, &d[i..i + 2], &never)?.eval(&[ldexp(q, e)], 0, pwcubic::Outside::Extrapolate, &never)
        });
        match v.as_deref() {
            Ok([v]) if v.is_finite() => {
                let (a, b) = if y[i] <= y[i + 1] { (y[i], y[i + 1]) } else { (y[i + 1], y[i]) };
                return Ok(if *rule == Slopes::Pchip && q > x[i] && q < x[i + 1] { v.clamp(a, b) } else { *v });
            }
            Err(pwcubic::Error::Cancelled) => return Err(Error::Cancelled),
            _ => {}
        }
    }
    Ok(f64::NAN)
}
