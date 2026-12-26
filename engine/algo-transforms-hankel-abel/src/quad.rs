//! Transforms of functions given by a callback (SPEC.md section 3).

use crate::error::{finite, poll, Cancel, Error};
use crate::special::{extend_zeros, jv};
use crate::transform::{Form, Transform};
use std::f64::consts::{FRAC_PI_2, PI};

/// Most half waves of the kernel in a finite range: at 2^44 a phase keeps 8 bits after the point.
const WAVES_MAX: f64 = 17_592_186_044_416.0;

/// Accuracy and limits.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Options {
    /// Wanted accuracy relative to the integral of the absolute value of the integrand, in [1e-15, 0.1].
    pub rtol: f64,
    /// Neither stopping nor extrapolation before this radius (structure of f far out).
    pub tail_from: f64,
    /// Pieces longer than this are always cut (up to `tail_from`, or everywhere in a finite range). About ten times the width
    /// of the narrowest structure of f; infinite: no such structure is known.
    pub max_piece: f64,
    /// Calls of the function after which no new piece is begun; at most 100 more calls follow. An integral that is not finished
    /// by then has `converged = false`.
    pub max_evals: usize,
    /// Most half waves of the kernel on `[0, inf)`, at least 8.
    pub max_panels: usize,
}

impl Default for Options {
    fn default() -> Self {
        Options { rtol: 1e-13, tail_from: 0.0, max_piece: f64::INFINITY, max_evals: 4_000_000, max_panels: 10_000 }
    }
}

impl Options {
    fn check(&self) -> Result<(), Error> {
        if !(1e-15..=0.1).contains(&self.rtol) {
            return Err(Error::Domain("rtol must lie in [1e-15, 0.1]"));
        }
        if !(self.tail_from.is_finite() && self.tail_from >= 0.0) {
            return Err(Error::Domain("tail_from must be finite and >= 0"));
        }
        if !(self.max_piece > 0.0) {
            return Err(Error::Domain("max_piece must be > 0"));
        }
        if self.max_panels < 8 {
            return Err(Error::Domain("max_panels must be at least 8"));
        }
        Ok(())
    }
}

/// A value with an error estimate (not a bound).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Estimate {
    pub value: f64,
    /// Estimated absolute error; infinite if a limit was hit, or the integral did not end, before the whole range was integrated
    /// (at `max_panels`: the size of the last half wave).
    /// `eval_ogata` at a loose `rtol` can give an estimate more than 100 times too small (SPEC.md section 3).
    pub error: f64,
    /// Calls of the function.
    pub evals: usize,
    /// Half waves integrated (0 for a plain integral), or nodes of the last level of Ogata's rule.
    pub panels: usize,
    /// The wanted accuracy was reached within the limits. For `eval` also: `f(r) r^(p-1/2)` was still falling at the last half waves
    /// and at the end of the look ahead (`max_panels` half waves; a slower part that takes over only further out is not seen).
    /// Not a proof: with a corner or a square-root edge of f inside the range the two rules can agree by accident. Then this is true and the value
    /// wrong, by up to about 1.5e-3 at `rtol` 1e-6 and about 1e-9 at the default, about once in a thousand places; `error` does not show it.
    /// Split the integral at the corner (example at `plain_integral`). Without a kernel a second look with other pieces found all such cases in
    /// our scans; `eval` and `eval_finite` with k > 0 have none for the pieces they integrate.
    /// Also false when the kernel (or its product with f) was rounded to 0 or to a subnormal number, below 2.2e-308, where that can matter at the
    /// wanted accuracy: tiny k or a high order. `error` then holds a bound for the lost part, often far above the value.
    /// `eval_ogata` has no test for divergence: for `f = 1` or `f = r` it gives the Abel sum of a divergent integral.
    pub converged: bool,
}

/// Nodes and weights of Gauss-Legendre quadrature on [-1, 1], by Newton's method on P_n.
pub(crate) fn gauss_legendre(n: usize) -> Vec<(f64, f64)> {
    let nf = n as f64;
    (0..n)
        .map(|i| {
            let mut x = (PI * (i as f64 + 0.75) / (nf + 0.5)).cos();
            let mut d = 1.0;
            for _ in 0..10 {
                let (mut p0, mut p1) = (1.0, x);
                for j in 2..=n {
                    let j = j as f64;
                    (p0, p1) = (p1, ((2.0 * j - 1.0) * x * p1 - (j - 1.0) * p0) / j);
                }
                d = nf * (x * p1 - p0) / (x * x - 1.0);
                x -= p1 / d;
            }
            (x, 2.0 / ((1.0 - x * x) * d * d))
        })
        .collect()
}

/// Gauss-Lobatto on [-1, 1]: the ends and the zeros of P'_(n-1). (1-x^2) P'' = 2x P' - m(m+1) P gives Newton's step.
fn gauss_lobatto(n: usize) -> Vec<(f64, f64)> {
    let m = n - 1;
    let mf = m as f64;
    (0..n)
        .map(|i| {
            let mut x = (PI * i as f64 / mf).cos();
            let mut p = 1.0;
            for _ in 0..12 {
                let (mut p0, mut p1) = (1.0, x);
                for j in 2..=m {
                    let j = j as f64;
                    (p0, p1) = (p1, ((2.0 * j - 1.0) * x * p1 - (j - 1.0) * p0) / j);
                }
                p = p1;
                if i == 0 || i == m {
                    break;
                }
                let d = mf * (p0 - x * p1); // (1-x^2) P'
                x -= d / (2.0 * x * d / (1.0 - x * x) - mf * (mf + 1.0) * p1);
            }
            (x, 2.0 / (mf * n as f64 * p * p))
        })
        .collect()
}

#[derive(Clone, Copy, Default)]
struct Part {
    value: f64,
    abs: f64,
    err: f64,
    /// Integral of the absolute value without the kernel.
    bare: f64,
}

impl Part {
    fn add(&mut self, o: Part) {
        self.value += o.value;
        self.abs += o.abs;
        self.err += o.err;
        self.bare += o.bare;
    }
}

/// 20 Gauss points against 13 Lobatto points. The second rule has the ends and the middle as nodes: a jump of g anywhere in
/// the piece changes the two sums by different amounts (check/rules_check.py), so it cannot hide between the nodes of both.
struct Rules {
    fine: Vec<(f64, f64)>,
    coarse: Vec<(f64, f64)>,
    near: Vec<(f64, f64)>,
}

impl Rules {
    fn new() -> Self {
        Rules { fine: gauss_legendre(20), coarse: gauss_lobatto(13), near: gauss_legendre(8) }
    }
}

/// A piece with the values of both rules, not accepted yet.
struct Open {
    a: f64,
    b: f64,
    depth: u32,
    fine: [f64; 4],
    coarse: [f64; 4],
    /// Two wider neighbourhoods as (width, `int abs(f r^p)`): they show how fast the integral shrinks towards a singularity.
    wide: [(f64, f64); 2],
    /// The same for the last two ancestors whose depth is a multiple of 8.
    past: [(f64, f64); 2],
}

/// Pieces shorter than this many steps of the radius are not cut: their nodes fall on too few different numbers.
const GRAINS: f64 = 8.0;
/// The widths, in steps of the radius, from which on a piece is remembered in `Open::wide`.
const WIDE: [f64; 2] = [1048576.0, 64.0];

/// `int` over a piece that cannot be cut any more, as a multiple of its computed value, for an integrand like a power at a
/// singularity: `int_0^h t^(e-1) dt = h^e/e`, e from two wider pieces. Infinite when the integral does not shrink.
fn unresolved(wide: [(f64, f64); 2]) -> f64 {
    let [(w0, i0), (w1, i1)] = wide;
    let e = (i0 / i1).ln() / (w0 / w1).ln();
    if e.is_nan() || e >= 1.0 {
        1.0
    } else if e > 0.01 {
        1.0 / e
    } else {
        f64::INFINITY
    }
}

/// Pieces on which f counts as smooth have at least this many half waves of the kernel. The rules
/// agree to 1e-14 when the nearest singularity is about 0.9 lengths away; at a distance d it adds about `e^(-k d)` to the transform.
const SMOOTH: f64 = 14.0;

/// The look ahead is done twice, the first piece of the second time shorter by this factor, so that all later seams lie elsewhere.
/// Where f ends exactly between two pieces, one sees only the smooth part and the other only 0; and a corner at certain places inside a piece
/// makes no difference between the two rules. No place was found that both looks miss (check/rules_check.py).
const SHIFT: f64 = 0.65;

/// So many doublings of r without an end, then exactly 0: taken for an overflow in the callback.
const VANISH: usize = 100;

/// One integration: counts calls, keeps the first error.
struct Engine<'a> {
    rules: &'a Rules,
    /// The function with its power of r, and the kernel.
    g: &'a mut dyn FnMut(f64) -> (f64, f64),
    /// Integral of the absolute value of the first factor over the finished pieces.
    bare: f64,
    evals: usize,
    max_evals: usize,
    tol: f64,
    /// Pieces longer than `max_piece` that begin before `cut_until` are bisected.
    max_piece: f64,
    cut_until: f64,
    /// f is called at `sqrt(y^2 + x^2)`, x the variable of integration (0: at x).
    y: f64,
    /// A limit was hit; the values are the best available.
    short: bool,
    /// Part of the range was not integrated: nothing is known about the error.
    cut: bool,
    /// Bound for what is lost where the kernel or the product with it is rounded to a subnormal number or to 0,
    /// in units of `f64::MIN_POSITIVE`: the bound itself must not underflow. A piece that is cut counts again with its parts.
    lost: f64,
    cancel: Cancel<'a>,
}

impl Engine<'_> {
    /// Integral of g, of `abs g`, and the same two without the kernel.
    fn rule(&mut self, fine: bool, a: f64, b: f64) -> Result<[f64; 4], Error> {
        let rules = self.rules;
        let r = if fine { &rules.fine } else { &rules.coarse };
        let (c, h) = (0.5 * a + 0.5 * b, 0.5 * (b - a));
        let mut s = [0.0; 4];
        let mut lost = 0.0;
        for &(x, w) in r {
            // rounding must not carry a node over the end of the piece: f may be undefined there. A Gauss node must not even
            // reach it: f may be infinite there
            let at = c + h * x;
            let at = if fine { at.max(a.next_up()).min(b.next_down()) } else { at };
            let (f, kernel) = (self.g)(at.clamp(a, b));
            let v = f * kernel;
            // the ends of the coarse rule may meet an integrable singularity: the caller then bisects. NaN is never allowed
            if fine || f.is_nan() {
                finite(v)?;
            }
            for (s, y) in s.iter_mut().zip([v, v.abs(), f, f.abs()]) {
                *s += w * y;
            }
            // both rules see the same damaged kernel, so their difference does not show it
            if fine && kernel.abs() < f64::MIN_POSITIVE {
                lost += w * f.abs();
            } else if fine && v.abs() < f64::MIN_POSITIVE && v != f {
                lost += w * f64::EPSILON; // the distance of subnormal numbers
            }
        }
        self.lost += lost * h;
        self.evals += r.len();
        if fine {
            finite(s[3] * h)?;
            // the integral over the piece is rounded in the same way
            if s[1] != s[3] && s[1] * h < f64::MIN_POSITIVE {
                self.lost += f64::EPSILON;
            }
        }
        Ok(s.map(|v| v * h))
    }

    /// Both rules on one piece.
    fn open(&mut self, a: f64, b: f64, depth: u32) -> Result<Open, Error> {
        poll(self.cancel)?;
        let fine = self.rule(true, a, b)?;
        let coarse = self.rule(false, a, b)?;
        let size = (b - a, fine[3]);
        Ok(Open { a, b, depth, fine, coarse, wide: [size; 2], past: [size; 2] })
    }

    /// The distance of two neighbouring radii at x, in the variable of integration.
    fn grain(&self, x: f64) -> f64 {
        f64::EPSILON * (x + self.y * (self.y / x))
    }

    /// Half of a piece.
    fn half(&mut self, a: f64, b: f64, depth: u32, wide: [(f64, f64); 2], past: [(f64, f64); 2]) -> Result<Open, Error> {
        let mut p = self.open(a, b, depth)?;
        p.past = if depth % 8 == 0 { [past[1], p.past[1]] } else { past };
        let steps = (b - a) / self.grain(b);
        for i in 0..2 {
            if steps < WIDE[i] {
                p.wide[i] = wide[i];
            }
        }
        Ok(p)
    }

    /// `int_a^b g`, bisecting until both rules agree relative to `scale` (or the piece's own size).
    fn piece(&mut self, a: f64, b: f64, scale: f64) -> Result<Part, Error> {
        let whole = self.open(a, b, 0)?;
        self.refine(vec![whole], scale)
    }

    /// The sum over the pieces, each bisected until both rules agree relative to `scale` or to the largest piece.
    fn refine(&mut self, mut stack: Vec<Open>, scale: f64) -> Result<Part, Error> {
        let mut out = Part::default();
        let mut own = stack.iter().fold(scale, |m, p| m.max(p.fine[1]));
        let mut own_bare = stack.iter().fold(self.bare, |m, p| m.max(p.fine[3]));
        while let Some(Open { a, b, depth, fine: [v, abs, f, f_abs], coarse: [w, _, e, _], wide, past }) = stack.pop() {
            own = own.max(abs);
            own_bare = own_bare.max(f_abs);
            let mut err = (v - w).abs();
            // where f is not smooth on the piece (rounded radii make a small difference, too), both rules may miss the same part
            // of a singularity
            let steps = (b - a) / self.grain(b);
            let smooth = if steps > WIDE[1] { (0.03 / steps).max(1e-8) } else { 1e-8 };
            if depth > 0 && (f - e).abs() > smooth * f_abs {
                let missing = abs * (unresolved([past[0], (b - a, f_abs)]) - 1.0);
                if missing > err {
                    err = missing;
                }
            }
            let mid = 0.5 * a + 0.5 * b;
            // false for NaN. The second test is there because the kernel is 0 at the ends of a half wave: a jump of f next to
            // such an end is invisible in g, but not in f r^p
            let good = err <= 0.1 * self.tol * own && (f - e).abs() <= 0.1 * self.tol * own_bare.max(self.bare)
                && (b - a <= self.max_piece || a >= self.cut_until);
            if !good && self.evals >= self.max_evals {
                self.short = true;
            }
            // the end of the resolution: next to a singularity the two rules see the same few numbers, and their difference
            // says nothing about what is missing
            let end = depth >= 60 || !(steps > GRAINS);
            if good || self.short || end {
                self.bare += f_abs;
                let err = if good || !end { if err.is_finite() { err } else { abs } } else if abs > 0.0 { abs * unresolved(wide) } else { 0.0 };
                self.cut |= err == f64::INFINITY;
                out.add(Part { value: v, abs, err, bare: f_abs });
            } else {
                let left = self.half(a, mid, depth + 1, wide, past)?;
                let right = self.half(mid, b, depth + 1, wide, past)?;
                stack.push(right);
                stack.push(left);
            }
        }
        finite(out.value)?;
        // an infinite scale would make every difference acceptable
        finite(self.bare)?;
        Ok(out)
    }

    /// Dyadic pieces from `b` towards 0 or towards infinity, not yet refined. The size of the whole integral must be known
    /// before any piece is refined: where f is only rounding noise, a piece never settles relative to itself.
    fn scan(&mut self, b: f64, outward: bool, tail_from: f64, pieces: &mut Vec<Open>) -> Result<(), Error> {
        let mut at = b;
        let mut whole: f64 = pieces.iter().map(|p| p.fine[1]).sum();
        let (mut small, mut run, mut before) = (0, 0, 0.0);
        for i in 0.. {
            let next = if outward { 2.0 * at } else { 0.5 * at };
            if !(1e-300..=1e300).contains(&next) {
                // the whole range of numbers was seen without an end of the integral
                self.cut |= small == 0 && whole > 0.0;
                break;
            }
            if self.evals >= self.max_evals && i > 0 {
                self.short = true;
                self.cut = true;
                break;
            }
            let mut p = if outward { self.open(at, next, 0)? } else { self.open(next, at, 0)? };
            if !outward {
                // the pieces towards 0 are no parts of each other, but shrink in the same way
                for (w, back) in p.wide.iter_mut().zip([16, 1]) {
                    if let Some(q) = pieces.len().checked_sub(back).and_then(|i| pieces.get(i)) {
                        *w = q.wide[1];
                    }
                }
            }
            let abs = p.fine[1];
            whole += abs;
            pieces.push(p);
            // f fell from a size that matters to exactly 0 after a hundred pieces: r^2 overflowed in the callback, the
            // integral did not end there
            self.cut |= outward && abs == 0.0 && run >= VANISH && before > 1e-15 * whole;
            before = abs;
            if abs <= 1e-17 * whole {
                small += 1;
                run = 0;
            } else {
                small = 0;
                run += 1;
            }
            if i >= 40 && small >= 3 && whole > 0.0 && (!outward || next >= tail_from) {
                break;
            }
            at = next;
        }
        Ok(())
    }

    /// `int_0^b g`.
    fn from_zero(&mut self, b: f64) -> Result<Part, Error> {
        let mut pieces = Vec::new();
        self.scan(b, false, 0.0, &mut pieces)?;
        let whole = pieces.iter().map(|p| p.fine[1]).sum();
        self.refine(pieces, whole)
    }

    /// `first`: 1, or `SHIFT` for other seams between the pieces.
    fn plain(&mut self, upper: f64, tail_from: f64, first: f64) -> Result<Part, Error> {
        let mut pieces = Vec::new();
        if upper.is_finite() {
            let seam = upper * (1.0 - 0.5 * first);
            pieces.push(self.open(seam, upper, 0)?);
            self.scan(seam, false, 0.0, &mut pieces)?;
        } else {
            self.scan(first, false, 0.0, &mut pieces)?;
            self.scan(first, true, tail_from, &mut pieces)?;
        }
        let whole = pieces.iter().map(|p| p.fine[1]).sum();
        self.refine(pieces, whole)
    }

    /// Looks at `f r^p` alone on `[from, until]`. Extrapolation gives the integral up to infinity only if f is smooth on the
    /// scale of many half waves of the kernel from `from` on; an edge or a ring ahead is not in the partial integrals yet,
    /// one just passed spoils them. Two looks with different seams must agree. Returns the end of the first piece shorter than `SMOOTH` half waves on which the two
    /// rules still differ, and the size of the integrand up to there. `size` is the size of the whole integral.
    /// `h`: step of Ogata's rule, whose nodes are closer than half waves for small r; infinite for the half waves themselves.
    fn structure(&mut self, from: f64, until: f64, k: f64, size: f64, h: f64) -> Result<Option<(f64, f64)>, Error> {
        // x = pi/h psi(t) is about pi^2 t^2/(2h) for small t, so a step h of t is pi sqrt(2hx) there, and pi for large t
        let shortest = |r: f64| SMOOTH * PI / k * (2.0 * h * k * r).sqrt().min(1.0);
        let size = finite(size)?;
        for first in [1.0, SHIFT] {
            let mut seen = 0.0;
            let mut lo = from;
            let mut before: Option<(f64, f64)> = None;
            let mut rising = false;
            while lo < until {
                let hi = lo + lo.max(shortest(lo)) * if lo == from { first } else { 1.0 };
                let mut level = 0.0;
                let mut stack = vec![(lo, hi)];
                while let Some((a, b)) = stack.pop() {
                    poll(self.cancel)?;
                    if self.evals >= self.max_evals {
                        self.short = true;
                        return Ok(Some((b, seen)));
                    }
                    let (c, h) = (0.5 * a + 0.5 * b, 0.5 * (b - a));
                    // means over the piece, not integrals: these could overflow, and an infinite `abs` would hide any difference
                    let (mut fine, mut abs, mut coarse) = (0.0, 0.0, 0.0);
                    for &(x, w) in &self.rules.fine {
                        let v = finite((self.g)(c + h * x).0)?;
                        fine += 0.5 * w * v;
                        abs += 0.5 * w * v.abs();
                    }
                    for &(x, w) in &self.rules.coarse {
                        let v = (self.g)(c + h * x).0;
                        if v.is_nan() {
                            return Err(Error::NonFinite);
                        }
                        coarse += 0.5 * w * v;
                    }
                    self.evals += self.rules.fine.len() + self.rules.coarse.len();
                    // the size of the kernel at c
                    let kernel = (2.0 / (PI * k * c)).sqrt();
                    let weight = kernel * (b - a);
                    let part = abs * weight;
                    let d = (fine - coarse).abs();
                    if d <= 0.1 * self.tol * abs || d * weight <= 0.1 * self.tol * size {
                        seen += part;
                        level += abs * ((b - a) / (hi - lo));
                    } else if h < shortest(a) {
                        return Ok(Some((b, seen + part)));
                    } else {
                        // not in the middle: on pieces of equal length both rules can be wrong by the same amount for an f that
                        // oscillates, on all of them at once
                        let cut = a + 0.45 * (b - a);
                        stack.push((cut, b));
                        stack.push((a, cut));
                    }
                }
                // `f r^p` against sqrt(r), the size of the integrand without the zeros of J: it must fall in the end as well
                let mid = 0.5 * lo + 0.5 * hi;
                let height = level / mid.sqrt();
                // a half wave of this size does not matter
                let matters = height * (8.0 / (PI * k)).sqrt() / k > self.tol * size;
                rising = matters && before.is_some_and(|b| !falls(b, (mid, height)));
                before = Some((mid, height));
                lo = hi;
            }
            // Ogata's rule gives Abel sums and says so
            if rising && h == f64::INFINITY {
                return Ok(Some((lo, seen)));
            }
        }
        Ok(None)
    }

    /// How far `f r^p` is from one polynomial on `[lo, hi]`: `int abs(f r^p - P) abs(J) dr`, P through 20 Gauss points, summed over
    /// pieces that halve towards `lo`. A core of f that is small against `hi` cannot hide.
    fn unlike_polynomial(&mut self, lo: f64, hi: f64, size: f64) -> Result<f64, Error> {
        let (c, half) = (0.5 * lo + 0.5 * hi, 0.5 * (hi - lo));
        let mut p = Vec::with_capacity(20);
        for &(x, w) in &self.rules.fine {
            // barycentric weights of the Gauss points: (-1)^j sqrt((1-x^2) w)
            let sign = if p.len() % 2 == 0 { 1.0 } else { -1.0 };
            p.push((x, sign * ((1.0 - x * x) * w).sqrt(), finite((self.g)(c + half * x).0)?));
        }
        self.evals += p.len();
        let (mut far, mut small, mut b) = (0.0, 0, hi - lo);
        while b > 1e-300 && small < 3 && self.evals < self.max_evals {
            poll(self.cancel)?;
            let (mut d, mut all) = (0.0, 0.0);
            for &(x, w) in &self.rules.near {
                let r = lo + b * (0.75 + 0.25 * x);
                let (f, kernel) = (self.g)(r);
                let z = (r - c) / half;
                let (mut top, mut low, mut hit) = (0.0, 0.0, None);
                for &(x, w, f) in &p {
                    if z == x {
                        hit = Some(f);
                    }
                    top += w / (z - x) * f;
                    low += w / (z - x);
                }
                let poly = hit.unwrap_or(top / low);
                d += 0.25 * b * w * (finite(f)? - poly).abs() * kernel.abs();
                all += 0.25 * b * w * (f.abs() + poly.abs()) * kernel.abs();
            }
            self.evals += self.rules.near.len();
            far += d;
            small = if all <= 0.1 * self.tol * size { small + 1 } else { 0 };
            b *= 0.5;
        }
        Ok(far)
    }

    fn finish(&self, p: Part, factor: f64, panels: usize, converged: bool) -> Result<Estimate, Error> {
        let error = if self.cut { f64::INFINITY } else { p.err + 32.0 * f64::EPSILON * p.abs };
        // in two steps, the root of the unit each: neither overflows nor vanishes
        let root = f64::MIN_POSITIVE.sqrt();
        let lost = self.lost * root * factor.abs() * root;
        Ok(Estimate {
            value: finite(p.value * factor)?,
            error: if self.cut { error } else { finite(error * factor.abs() + lost)? },
            evals: self.evals,
            panels,
            // nothing but zeros proves nothing
            converged: converged && !self.short && !self.cut && p.abs > 0.0 && self.lost <= 10.0 * self.tol.max(1e-14) * (p.abs / f64::MIN_POSITIVE) && error <= 10.0 * self.tol.max(1e-14) * p.abs.max(f64::MIN_POSITIVE),
        })
    }
}

/// Whether `f r^(p-1/2)` falls faster than `r^-0.02` between two (radius, height). The half waves of J_v shrink just above the
/// turning point `k r = v` whatever f does, so their own sizes do not show it.
fn falls(a: (f64, f64), b: (f64, f64)) -> bool {
    (b.1 / a.1).ln() / (b.0 / a.0).ln() < -0.02
}

/// Largest distance of the last value from the four before it.
fn spread(a: &[f64]) -> f64 {
    let mut last = a.iter().rev();
    let Some(v) = last.next() else { return f64::INFINITY };
    last.take(4).fold(0.0, |m, x| m.max((x - v).abs()))
}

/// Wynn's epsilon algorithm on the second components: the last entry of the highest even column.
fn wynn(s: &[(f64, f64)]) -> f64 {
    let Some(&(_, last)) = s.last() else { return 0.0 };
    let mut prev = vec![0.0; s.len() + 1];
    let mut cur: Vec<f64> = s.iter().map(|v| v.1).collect();
    let mut best = last;
    let mut even = true;
    while cur.len() > 1 {
        let mut next = Vec::with_capacity(cur.len() - 1);
        for i in 0..cur.len() - 1 {
            let d = cur[i + 1] - cur[i];
            if d == 0.0 || !d.is_finite() {
                return best;
            }
            next.push(prev[i + 1] + 1.0 / d);
        }
        prev = cur;
        cur = next;
        even = !even;
        if even {
            match cur.last() {
                Some(&v) if v.is_finite() => best = v,
                _ => return best,
            }
        }
    }
    best
}

/// A transform with its zeros of the Bessel function, for any number of functions and arguments.
#[derive(Debug, Clone)]
pub struct Quadrature {
    form: Form,
    opt: Options,
    zeros: Vec<f64>,
}

impl Quadrature {
    pub fn new(transform: Transform, options: Options) -> Result<Self, Error> {
        options.check()?;
        Ok(Quadrature { form: transform.form()?, opt: options, zeros: Vec::new() })
    }

    fn zero(&mut self, i: usize, cancel: Cancel<'_>) -> Result<f64, Error> {
        if i >= self.zeros.len() {
            extend_zeros(self.form.nu, &mut self.zeros, i + 1, cancel)?;
        }
        Ok(self.zeros[i])
    }

    fn wavenumber(&self, k: f64) -> Result<f64, Error> {
        if !k.is_finite() {
            return Err(Error::NonFinite);
        }
        if k < 0.0 {
            return Err(Error::Domain("k must be >= 0"));
        }
        let k = k * self.form.kscale;
        if k != 0.0 && !(1e-150..=1e150).contains(&k) {
            return Err(Error::Domain("k must be 0 or lie in [1e-150, 1e150]"));
        }
        Ok(k)
    }

    fn at_zero(&self, f: &mut dyn FnMut(f64) -> f64, upper: f64, cancel: Cancel<'_>) -> Result<Estimate, Error> {
        let Some((c, p)) = self.form.at_zero()? else {
            return Ok(Estimate { value: 0.0, error: 0.0, evals: 0, panels: 0, converged: true });
        };
        let mut g = |r: f64| (weighted(f(r), r, p), 1.0);
        plain(&mut g, 0.0, upper, &self.opt, c, cancel)
    }

    /// The transform on `[0, inf)` at `k >= 0`. Edges, rings and gaps of f further out are looked for before the partial
    /// integrals are extrapolated, twice, at 33 points per piece of doubling length; set `Options::tail_from` beyond anything narrower.
    pub fn eval(&mut self, f: &mut dyn FnMut(f64) -> f64, k: f64, cancel: Cancel<'_>) -> Result<Estimate, Error> {
        let k = self.wavenumber(k)?;
        if k == 0.0 {
            return self.at_zero(f, f64::INFINITY, cancel);
        }
        let Form { nu, p, a, c, .. } = self.form;
        let factor = finite(c * k.powf(a))?;
        let rules = Rules::new();
        let opt = self.opt;
        let mut g = |r: f64| (weighted(f(r), r, p), jv(nu, k * r));
        let mut e = Engine { rules: &rules, g: &mut g, bare: 0.0, evals: 0, max_evals: opt.max_evals, tol: opt.rtol, max_piece: opt.max_piece, cut_until: opt.tail_from, y: 0.0, short: false, cut: false, lost: 0.0, cancel };
        let mut hi = self.zero(0, cancel)? / k;
        let mut total = e.from_zero(hi)?;
        let until = PI / k * opt.max_panels as f64;
        // the last partial integrals and their radii; the last `age` of them (24 at most) are extrapolated
        let mut sums: Vec<(f64, f64)> = Vec::new();
        let mut age = 0;
        let mut sizes: Vec<f64> = Vec::new();
        // mean of `abs(f r^p)` over each half wave, divided by sqrt(r)
        let mut heights: Vec<(f64, f64)> = Vec::new();
        let mut accel: Vec<f64> = Vec::new();
        let mut agree = 0;
        let mut small = 0;
        // neither stopping nor extrapolation before `tail_from`, nor before the end of any structure found ahead
        let mut from = 0.0;
        if e.cut {
            return e.finish(total, factor, 1, false);
        }
        if hi >= opt.tail_from {
            sums.push((hi, total.value));
            age = 1;
        }
        for m in 1..opt.max_panels {
            // pieces that pass at once count against the limit as well
            if e.evals >= e.max_evals {
                e.cut = true;
                return e.finish(total, factor, m, false);
            }
            let lo = hi;
            hi = self.zero(m, cancel)? / k;
            let q = e.piece(lo, hi, total.abs)?;
            let mid = 0.5 * lo + 0.5 * hi;
            heights.push((mid, q.bare / (hi - lo) / mid.sqrt()));
            total.add(q);
            if e.short {
                e.cut = true;
                return e.finish(total, factor, m + 1, false);
            }
            if hi < opt.tail_from {
                continue;
            }
            sums.push((hi, total.value));
            if sums.len() > 24 {
                sums.remove(0);
            }
            sizes.push(q.abs);
            small = if q.abs <= 1e-17 * total.abs { small + 1 } else { 0 };
            if hi < from {
                continue;
            }
            // decayed: the plain sum is the answer, unless this is only a gap
            if small >= 3 && total.abs > 0.0 {
                match e.structure(hi, until, k, total.abs, f64::INFINITY)? {
                    None => return e.finish(total, factor, m + 1, true),
                    Some((end, _)) => {
                        from = end;
                        age = 0;
                        agree = 0;
                        accel.clear();
                        continue;
                    }
                }
            }
            age = (age + 1).min(sums.len());
            let tail = &sums[sums.len() - age..];
            accel.push(wynn(tail));
            let n = accel.len();
            if n < 8 || total.abs == 0.0 {
                continue;
            }
            let v = accel[n - 1];
            let spread = spread(&accel);
            // the integral converges only if `f r^(p-1/2)` falls; otherwise go on, f may still fall further out
            let i = heights.len() - 1;
            if spread > (0.1 * opt.rtol).max(4.0 * f64::EPSILON) * total.abs || !falls(heights[i - 6], heights[i]) {
                agree = 0;
                continue;
            }
            // three times in a row: a single short half wave (the edge of a disc) must not look like decay
            agree += 1;
            if agree < 3 {
                continue;
            }
            match e.structure(tail[0].0, until, k, total.abs, f64::INFINITY)? {
                None => return e.finish(Part { value: v, abs: total.abs, err: total.err + 4.0 * spread, ..total }, factor, m + 1, true),
                Some((end, _)) => {
                    from = end;
                    age = 0;
                    agree = 0;
                    accel.clear();
                }
            }
        }
        if sums.len() < 7 || total.abs == 0.0 {
            // nothing is known about the rest
            e.cut = true;
            return e.finish(total, factor, opt.max_panels, false);
        }
        // not converged: the last half wave is the honest size of the doubt
        let last: Vec<f64> = (sums.len() - 4..=sums.len()).map(|n| wynn(&sums[..n])).collect();
        let part = Part { value: last[4], abs: total.abs, err: total.err + spread(&last).max(sizes[sizes.len() - 1]), ..total };
        e.finish(part, factor, opt.max_panels, false)
    }

    /// The same kernel on `[0, upper]`. Best with `upper` at the edge or corner of f: one inside the range can deceive both rules (`Estimate::converged`).
    pub fn eval_finite(&mut self, f: &mut dyn FnMut(f64) -> f64, k: f64, upper: f64, cancel: Cancel<'_>) -> Result<Estimate, Error> {
        let k = self.wavenumber(k)?;
        check_upper(upper)?;
        if k == 0.0 {
            return self.at_zero(f, upper, cancel);
        }
        let Form { nu, p, a, c, .. } = self.form;
        // beyond, the zeros of the kernel are too close together for `f64`
        if k * upper / PI > WAVES_MAX {
            return Err(Error::TooLarge);
        }
        let factor = finite(c * k.powf(a))?;
        let rules = Rules::new();
        let opt = self.opt;
        let mut g = |r: f64| (weighted(f(r), r, p), jv(nu, k * r));
        let mut e = Engine { rules: &rules, g: &mut g, bare: 0.0, evals: 0, max_evals: opt.max_evals, tol: opt.rtol, max_piece: opt.max_piece, cut_until: upper, y: 0.0, short: false, cut: false, lost: 0.0, cancel };
        let mut hi = (self.zero(0, cancel)? / k).min(upper);
        let mut total = e.from_zero(hi)?;
        let mut carry = 0.0; // Neumaier's compensation
        let mut m = 1;
        while hi < upper && !e.short && e.evals < e.max_evals {
            let lo = hi;
            hi = (self.zero(m, cancel)? / k).min(upper);
            let q = e.piece(lo, hi, total.abs)?;
            let before = total.value;
            total.add(q);
            carry += if before.abs() >= q.value.abs() { (before - total.value) + q.value } else { (q.value - total.value) + before };
            m += 1;
        }
        total.value += carry;
        e.cut |= hi < upper;
        e.finish(total, factor, m, true)
    }

    /// Ogata's double exponential formula with nodes at the zeros of the Bessel function, on `[0, inf)`, `k > 0`.
    pub fn eval_ogata(&mut self, f: &mut dyn FnMut(f64) -> f64, k: f64, cancel: Cancel<'_>) -> Result<Estimate, Error> {
        let k = self.wavenumber(k)?;
        if k == 0.0 {
            return Err(Error::Domain("Ogata's formula needs k > 0"));
        }
        let Form { nu, p, a, c, .. } = self.form;
        let factor = finite(c * k.powf(a) / k)?;
        let mut evals = 0;
        let mut last: Option<f64> = None;
        let mut out = Estimate { value: 0.0, error: 0.0, evals: 0, panels: 0, converged: false };
        let mut weights: Vec<f64> = Vec::new();
        let mut old_diff = f64::INFINITY;
        let rules = Rules::new();
        for level in 1..=10 {
            let h = 0.5_f64.powi(level);
            // the nodes with t above 1 run into the zeros of J: a level without a node below sees nothing of f (high orders)
            if h * self.zero(0, cancel)? > PI {
                continue;
            }
            // `size` is the sum of the absolute values over the first 20 half waves: over all nodes it grows from level to level
            // when the integral does not converge absolutely
            let (mut sum, mut abs, mut size, mut small, mut n) = (0.0, 0.0, 0.0, 0, 0);
            let wave = self.zero(19, cancel)?;
            loop {
                if n % 64 == 0 {
                    poll(cancel)?;
                }
                let j = self.zero(n, cancel)?;
                if n >= weights.len() {
                    // pi w = 2 / (j J_(nu+1)(j)^2): (1.2) with pi xi = j
                    let d = jv(nu + 1.0, j);
                    weights.push(2.0 / (j * d * d));
                }
                let t = h * j / PI;
                let s = FRAC_PI_2 * t.sinh();
                let x = PI / h * t * s.tanh();
                let sech = 1.0 / s.cosh();
                let dpsi = s.tanh() + t * FRAC_PI_2 * t.cosh() * sech * sech;
                let r = x / k;
                let term = if r > 0.0 { finite(weights[n] * weighted(finite(f(r))?, r, p) * jv(nu, x) * dpsi)? } else { 0.0 };
                evals += 1;
                sum += term;
                abs += term.abs();
                if x <= wave {
                    size += term.abs();
                }
                n += 1;
                small = if term.abs() <= 1e-17 * abs { small + 1 } else { 0 };
                // all nodes with t > 3.6 sit on zeros of J to rounding
                if (small >= 4 && t > 1.0 && r >= self.opt.tail_from) || t > 6.0 || evals >= self.opt.max_evals {
                    break;
                }
            }
            let value = finite(sum * factor)?;
            let rounding = 32.0 * f64::EPSILON * abs * factor.abs();
            let diff = last.map_or(f64::INFINITY, |l| (value - l).abs());
            // slow convergence: the differences shrink by the factor rho only, so what is left is their geometric series
            let rho = if diff > rounding && old_diff.is_finite() { (diff / old_diff).min(0.9) } else { 0.0 };
            // the differences of a function with an edge jump up and down: a single small one says little
            let shown = if old_diff.is_finite() { diff.max(0.5 * old_diff) } else { diff };
            old_diff = diff;
            // an infinite sum of absolute values makes `rounding` infinite, and every difference would be acceptable
            let error = finite(if diff.is_finite() { shown * (rho / (1.0 - rho)).max(1.0) + rounding } else { value.abs() + rounding })?;
            out = Estimate { value, error, evals, panels: n, converged: false };
            // h = 1/2 and 1/4 have too few nodes with t < 1: they can agree on a wrong value
            if last.is_some() && h < 0.2 && abs > 0.0 && diff <= self.opt.rtol * abs * factor.abs() + rounding {
                // agreement alone says little: both levels may miss the core of f below their first nodes, or an edge beyond
                // t = 1/2, where the nodes run into the zeros of J. So f r^p must be smooth on the scale of the nodes, up to
                // `first`, the seventh node, and beyond
                let t = h * self.zero(6, cancel)? / PI;
                let first = PI / h * t * (FRAC_PI_2 * t.sinh()).tanh() / k;
                let mut g = |r: f64| (weighted(f(r), r, p), if r <= first { jv(nu, k * r) } else { 1.0 });
                let mut e = Engine { rules: &rules, g: &mut g, bare: 0.0, evals, max_evals: self.opt.max_evals, tol: self.opt.rtol, max_piece: f64::INFINITY, cut_until: 0.0, y: 0.0, short: false, cut: false, lost: 0.0, cancel };
                let enough = diff <= self.opt.rtol * size * factor.abs() + rounding;
                let size = size / k;
                let far = e.unlike_polynomial(0.0, first, size)?;
                // NaN (an overflow in the polynomial) counts as unlike
                let found = if !(far <= self.opt.rtol * size) {
                    Some((first, far))
                } else {
                    // from below `first`: f may end exactly there
                    e.structure(0.8 * first, PI / k * self.opt.max_panels as f64, k, size, h)?
                };
                evals = e.evals;
                out.evals = evals;
                match found {
                    None if enough => return Ok(Estimate { value, error: diff + rounding, evals, panels: n, converged: true }),
                    None => {}
                    Some((_, size)) => out.error = finite(out.error + size * k * factor.abs())?,
                }
            }
            last = Some(value);
            if evals >= self.opt.max_evals {
                break;
            }
        }
        Ok(out)
    }
}

/// `f r^p`; 0 stays 0 even when the power overflows.
fn weighted(f: f64, r: f64, p: f64) -> f64 {
    if f == 0.0 {
        0.0
    } else if p == 0.0 {
        f
    } else if p == 1.0 {
        f * r
    } else {
        f * r.powf(p)
    }
}

fn check_upper(upper: f64) -> Result<(), Error> {
    if upper.is_nan() {
        return Err(Error::NonFinite);
    }
    if !(1e-150..=1e150).contains(&upper) {
        return Err(Error::Domain("the upper limit must lie in [1e-150, 1e150]"));
    }
    Ok(())
}

fn plain(g: &mut dyn FnMut(f64) -> (f64, f64), y: f64, upper: f64, opt: &Options, factor: f64, cancel: Cancel<'_>) -> Result<Estimate, Error> {
    let rules = Rules::new();
    let mut e = Engine { rules: &rules, g, bare: 0.0, evals: 0, max_evals: opt.max_evals, tol: opt.rtol, max_piece: opt.max_piece, cut_until: if upper.is_finite() { upper } else { opt.tail_from }, y, short: false, cut: false, lost: 0.0, cancel };
    let mut p = e.plain(upper, opt.tail_from, 1.0)?;
    let once = e.finish(p, factor, 0, true)?;
    if !once.converged {
        return Ok(once);
    }
    // the two rules can agree by accident on the piece with a corner: look twice, as `structure` does
    e.bare = 0.0;
    if e.evals >= e.max_evals {
        e.short = true; // no second look: nothing is confirmed
    } else {
        let q = e.plain(upper, opt.tail_from, SHIFT)?;
        if e.short {
            e.cut = false; // the first look saw the whole range
        } else {
            p.err = p.err.max((p.value - q.value).abs());
        }
    }
    e.finish(p, factor, 0, true)
}

/// `int_0^upper f(r) dr` without a kernel; `upper` may be infinite.
///
/// **A corner or a square-root edge of f inside the range:** the two rules can agree by accident on the piece that holds it. Then `converged`
/// is true and the value wrong, by up to about 1.5e-3 at `rtol` 1e-6 and about 1e-9 at the default, about once in a thousand places for one look;
/// `error` does not show it. The range is integrated twice with other pieces, and no such value was left in 3720000 trials, but that is no proof.
/// So split the integral at the corner:
/// ```
/// use quad_hankel_abel::{plain_integral, never, Options};
/// // int_0^2 abs(r - a) dr, corner at a: from 0 to a, and from a to 2 with r = a + t
/// let (a, o) = (1.7555582411506436, Options { rtol: 1e-6, ..Options::default() });
/// let f = |r: f64| (r - a).abs();
/// let left = plain_integral(&mut |r| f(r), a, &o, &never)?;
/// let right = plain_integral(&mut |t| f(a + t), 2.0 - a, &o, &never)?;
/// assert!(left.converged && right.converged);
/// assert!((left.value + right.value - 1.570868255770654).abs() < 1e-14);
/// # Ok::<(), quad_hankel_abel::Error>(())
/// ```
pub fn plain_integral(f: &mut dyn FnMut(f64) -> f64, upper: f64, options: &Options, cancel: Cancel<'_>) -> Result<Estimate, Error> {
    options.check()?;
    if upper != f64::INFINITY {
        check_upper(upper)?;
    }
    plain(&mut |r| (f(r), 1.0), 0.0, upper, options, 1.0, cancel)
}

/// Abel transform `2 int_y^R f(r) r / sqrt(r^2 - y^2) dr` of a function; `upper` = R may be infinite.
///
/// **A corner or a square-root edge of f inside the range:** the two rules can agree by accident on the piece that holds it. Then `converged`
/// is true and the value wrong, by up to about 1.5e-3 at `rtol` 1e-6 and about 1e-9 at the default, about once in a thousand places for one look;
/// `error` does not show it. The range is integrated twice with other pieces, and no such value was left in 3720000 trials, but that is no proof.
/// So let R be the edge where f ends there, or split the integral at the corner:
/// ```
/// use quad_hankel_abel::{abel_transform_fn, plain_integral, never, Options};
/// // f = 1 - r/2 up to the corner r = 1, then 1/2 up to R = 2; from the corner on r = 1 + t
/// let (y, o) = (0.5_f64, Options::default());
/// let inner = abel_transform_fn(&mut |r| 1.0 - r / 2.0, y, 1.0, &o, &never)?;
/// let outer = plain_integral(&mut |t| { let r = 1.0 + t; 2.0 * 0.5 * r / ((r - y) * (r + y)).sqrt() }, 1.0, &o, &never)?;
/// assert!(inner.converged && outer.converged);
/// assert!((inner.value + outer.value - 2.2048846378803257).abs() < 1e-14);
/// # Ok::<(), quad_hankel_abel::Error>(())
/// ```
pub fn abel_transform_fn(f: &mut dyn FnMut(f64) -> f64, y: f64, upper: f64, options: &Options, cancel: Cancel<'_>) -> Result<Estimate, Error> {
    options.check()?;
    if !y.is_finite() {
        return Err(Error::NonFinite);
    }
    if y < 0.0 {
        return Err(Error::Domain("y must be >= 0"));
    }
    let top = if upper == f64::INFINITY {
        upper
    } else {
        check_upper(upper)?;
        if y >= upper {
            return Ok(Estimate { value: 0.0, error: 0.0, evals: 0, panels: 0, converged: true });
        }
        ((upper - y) * (upper + y)).sqrt()
    };
    // r = sqrt(y^2 + s^2) removes the singularity. Rounding must not carry r out of [y, R], nor onto an end from inside: f may be
    // undefined beyond and infinite at the ends
    let radius = |s: f64| if s >= top { upper } else { y.hypot(s).max(y.next_up()).min(upper.next_down()) };
    plain(&mut |s| (f(radius(s)), 1.0), y, top, options, 2.0, cancel)
}

/// `S(k) = 1 + density int (g(r) - 1) e^(-ik.x) d^dim x` from the pair correlation function g.
/// As `Quadrature::eval`, also about `Options::tail_from`.
pub fn structure_factor(
    g: &mut dyn FnMut(f64) -> f64,
    density: f64,
    dim: u32,
    k: f64,
    options: &Options,
    cancel: Cancel<'_>,
) -> Result<Estimate, Error> {
    check_density(density)?;
    let mut q = Quadrature::new(Transform::Radial { dim, norm: crate::Norm::Angular, inverse: false }, *options)?;
    let e = q.eval(&mut |r| g(r) - 1.0, k, cancel)?;
    Ok(Estimate { value: finite(1.0 + density * e.value)?, error: scaled(density * e.error, e)?, ..e })
}

/// `g(r) = 1 + (1/density) (2 pi)^(-dim) int (S(k) - 1) e^(ik.x) d^dim k`, the inverse of `structure_factor`.
pub fn pair_correlation(
    s: &mut dyn FnMut(f64) -> f64,
    density: f64,
    dim: u32,
    r: f64,
    options: &Options,
    cancel: Cancel<'_>,
) -> Result<Estimate, Error> {
    check_density(density)?;
    let mut q = Quadrature::new(Transform::Radial { dim, norm: crate::Norm::Angular, inverse: true }, *options)?;
    let e = q.eval(&mut |k| s(k) - 1.0, r, cancel)?;
    Ok(Estimate { value: finite(1.0 + e.value / density)?, error: scaled(e.error / density, e)?, ..e })
}

/// An infinite error estimate stays; one that overflows is an error.
fn scaled(error: f64, e: Estimate) -> Result<f64, Error> {
    if e.error.is_finite() { finite(error) } else { Ok(error) }
}

fn check_density(d: f64) -> Result<(), Error> {
    if !d.is_finite() {
        return Err(Error::NonFinite);
    }
    if d <= 0.0 {
        return Err(Error::Domain("density must be > 0"));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn distance_from_a_polynomial() {
        // int_0^1 abs(sqrt(r) - P(r)) dr, P through the 20 Gauss points: mpmath, 30 digits. The kernel is a factor. The integrand has
        // corners at the 20 points, so 8 points per piece give it only roughly
        let rules = Rules::new();
        for (kernel, want) in [(1.0, 7.96524299188745e-5), (-0.5, 3.98262149594373e-5)] {
            let mut g = |r: f64| (r.sqrt(), kernel);
            let mut e = Engine { rules: &rules, g: &mut g, bare: 0.0, evals: 0, max_evals: 100_000, tol: 1e-9, max_piece: 1.0, cut_until: 0.0, y: 0.0, short: false, cut: false, lost: 0.0, cancel: &crate::never };
            let d = e.unlike_polynomial(0.0, 1.0, 1.0).unwrap();
            assert!((d / want - 1.0).abs() < 0.2, "{d}");
        }
        // a polynomial of degree 19, on a range that does not begin at 0
        let mut g = |r: f64| ((r - 1.5).powi(19), 1.0);
        let mut e = Engine { rules: &rules, g: &mut g, bare: 0.0, evals: 0, max_evals: 100_000, tol: 1e-9, max_piece: 1.0, cut_until: 0.0, y: 0.0, short: false, cut: false, lost: 0.0, cancel: &crate::never };
        assert!(e.unlike_polynomial(1.0, 3.0, 1.0).unwrap() < 1e-11);
    }

    #[test]
    fn rules_are_exact_for_polynomials() {
        // degree 39 for 20 Gauss points, 23 for 13 Lobatto points: int_(-1)^1 x^m = 2/(m+1)
        for (rule, degree) in [(gauss_legendre(20), 38), (gauss_lobatto(13), 22)] {
            for m in (0..=degree).step_by(2) {
                let s: f64 = rule.iter().map(|&(x, w)| w * x.powi(m)).sum();
                assert!((s - 2.0 / f64::from(m + 1)).abs() < 1e-14, "{m}");
            }
        }
    }
}
