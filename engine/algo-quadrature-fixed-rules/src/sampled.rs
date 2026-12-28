//! Rules for samples: trapezoid, Simpson, Romberg. One line at a time, in double-word arithmetic.
use crate::dd::{ldexp, Dd, Real, Wide, V4};
use crate::{ask, filled, Error};

/// Samples in C order; the rules go along `axis` (from the end if negative)
#[derive(Clone, Copy, Debug)]
pub struct Samples<'a> {
    pub y: &'a [f64],
    pub shape: &'a [usize],
    pub axis: isize,
}
impl<'a> Samples<'a> {
    /// One line of samples
    pub fn line(y: &'a [f64], shape: &'a [usize; 1]) -> Samples<'a> {
        Samples { y, shape, axis: 0 }
    }
}
/// Where the samples are
#[derive(Clone, Copy, Debug)]
pub enum Spacing<'a> {
    /// equal steps
    Step(f64),
    /// equal steps, one for each line
    Steps(&'a [f64]),
    /// the points of every line
    Points(&'a [f64]),
    /// an array of the samples' shape
    PointsEach(&'a [f64]),
}
/// What `simpson` does where a parabola needs different points and has equal ones
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Repeated {
    /// `RepeatedPoints`
    Refuse,
    /// SciPy 1.18.1's value (SPEC.md)
    LikeScipy,
}

/// Between two questions to `cancel`, in one line
const CHUNK: usize = 4096;
/// Lines gathered together where the axis isn't the last
const GATHER: usize = 16;

/// The array as before x n x after
struct Geometry {
    before: usize,
    n: usize,
    after: usize,
}
impl Geometry {
    fn new(s: &Samples) -> Result<Geometry, Error> {
        let d = s.shape.len() as isize;
        if s.axis < -d || s.axis >= d {
            return Err(Error::Shape);
        }
        let k = (if s.axis < 0 { s.axis + d } else { s.axis }) as usize;
        let n = s.shape[k];
        // (a size 0 anywhere beside the axis: no lines, however large the other sizes are)
        let none = s.shape[..k].contains(&0) || s.shape[k + 1..].contains(&0);
        let (before, after) = if none { (0, 0) } else { (size(&s.shape[..k])?, size(&s.shape[k + 1..])?) };
        let lines = before.checked_mul(after).ok_or(Error::TooLarge)?;
        if lines.checked_mul(n) != Some(s.y.len()) {
            return Err(Error::Shape);
        }
        Ok(Geometry { before, n, after })
    }
    fn lines(&self) -> usize {
        self.before * self.after
    }
}
fn size(s: &[usize]) -> Result<usize, Error> {
    s.iter().try_fold(1usize, |a, &b| a.checked_mul(b)).ok_or(Error::TooLarge)
}

#[derive(Clone, Copy)]
enum Steps<'a> {
    Equal(f64),
    Points(&'a [f64]),
}

/// Calls f(line, its samples, its points) for every line
fn each_line(s: &Samples, spacing: Spacing, cancel: &dyn Fn() -> bool, f: &mut dyn FnMut(usize, &[f64], Steps) -> Result<(), Error>) -> Result<(), Error> {
    let g = Geometry::new(s)?;
    let fits = match spacing {
        Spacing::Step(_) => true,
        Spacing::Steps(h) => h.len() == g.lines(),
        Spacing::Points(x) => x.len() == g.n,
        Spacing::PointsEach(x) => x.len() == s.y.len(),
    };
    if !fits {
        return Err(Error::Shape);
    }
    if g.lines() == 0 {
        return Ok(());
    }
    let n = g.n;
    let each = if let Spacing::PointsEach(x) = spacing { x } else { &[] };
    let run = |line: usize, y: &[f64], own: &[f64], f: &mut dyn FnMut(usize, &[f64], Steps) -> Result<(), Error>| {
        ask(cancel)?;
        let h = match spacing {
            Spacing::Step(h) => Steps::Equal(h),
            Spacing::Steps(h) => Steps::Equal(h[line]),
            Spacing::Points(x) => Steps::Points(x),
            Spacing::PointsEach(_) => Steps::Points(own),
        };
        f(line, y, h)
    };
    if g.after == 1 || n == 0 {
        for line in 0..g.lines() {
            let own = if each.is_empty() { each } else { &each[line * n..(line + 1) * n] };
            run(line, &s.y[line * n..(line + 1) * n], own, f)?;
        }
        return Ok(());
    }
    // (gathered: several lines in one walk through the memory)
    let wide = g.after.min(GATHER);
    let mut yb = filled(0.0, wide * n)?;
    let mut xb = filled(0.0, if each.is_empty() { 0 } else { wide * n })?;
    for p in 0..g.before {
        for q0 in (0..g.after).step_by(wide) {
            let w = wide.min(g.after - q0);
            let gather = |from: &[f64], to: &mut [f64]| -> Result<(), Error> {
                for i in 0..n {
                    if i % (CHUNK / GATHER) == 0 {
                        ask(cancel)?;
                    }
                    let row = &from[(p * n + i) * g.after + q0..][..w];
                    for (j, &v) in row.iter().enumerate() {
                        to[j * n + i] = v;
                    }
                }
                Ok(())
            };
            gather(s.y, &mut yb)?;
            if !each.is_empty() {
                gather(each, &mut xb)?;
            }
            for j in 0..w {
                let own = if each.is_empty() { &xb[..] } else { &xb[j * n..(j + 1) * n] };
                run(p * g.after + q0 + j, &yb[j * n..(j + 1) * n], own, f)?;
            }
        }
    }
    Ok(())
}

/// How a line is computed
enum Way {
    /// `Dd`: nothing overflows, and what underflows is far below the error bound (SPEC.md)
    Fast,
    /// `Wide`: any finite data
    Wide,
    /// plain doubles: infinite or NaN data
    Plain,
}
/// Between two questions to `cancel`, in a simple pass over one line
const PASS: usize = 1 << 20;
/// Whether every value is 0 or has low <= |value| < high
fn within(v: &[f64], low: f64, high: f64, cancel: &dyn Fn() -> bool) -> Result<bool, Error> {
    for part in v.chunks(PASS) {
        ask(cancel)?;
        let mut good = true;
        for c in part.chunks(64) {
            good &= c.iter().fold(true, |g, x| g & ((x.abs() >= low) & (x.abs() < high) | (*x == 0.0)));
        }
        if !good {
            return Ok(false);
        }
    }
    Ok(true)
}
/// Whether `bad` holds for two neighbours
fn neighbours(x: &[f64], cancel: &dyn Fn() -> bool, bad: impl Fn(f64, f64) -> bool) -> Result<bool, Error> {
    for start in (0..x.len()).step_by(PASS) {
        ask(cancel)?;
        if x[start..x.len().min(start + PASS + 1)].windows(2).any(|p| bad(p[0], p[1])) {
            return Ok(true);
        }
    }
    Ok(false)
}
const P100: f64 = f64::from_bits((1023 + 100) << 52);
const P240: f64 = f64::from_bits((1023 + 240) << 52);
const P400: f64 = f64::from_bits((1023 + 400) << 52);
const P800: f64 = f64::from_bits((1023 + 800) << 52);
fn way(y: &[f64], h: Steps, cancel: &dyn Fn() -> bool) -> Result<Way, Error> {
    let (fast, finite) = match h {
        // (only sums, which underflow never spoils; `finish` looks after the step. With points a parabola's terms can be 2^661 times
        // smaller than its samples: SPEC.md, "Accuracy")
        Steps::Equal(h) => (within(y, 0.0, P800, cancel)?, h.is_finite()),
        Steps::Points(x) => (within(y, 1.0 / P240, P400, cancel)? && within(x, 1.0 / P100, P100, cancel)?, within(x, 0.0, f64::INFINITY, cancel)?),
    };
    Ok(match finite {
        true if fast => Way::Fast,
        true if within(y, 0.0, f64::INFINITY, cancel)? => Way::Wide,
        _ => Way::Plain,
    })
}

#[inline(always)]
fn four(v: &[f64], i: usize) -> V4 {
    let s: &[f64; 4] = v[i..i + 4].try_into().unwrap_or(&[0.0; 4]);
    V4(*s)
}
/// v[i], v[i+2], v[i+4], v[i+6]
#[inline(always)]
fn alternate(v: &[f64], i: usize) -> V4 {
    let s = &v[i..i + 7];
    V4([s[0], s[2], s[4], s[6]])
}
fn join(a: Dd<V4>) -> Dd {
    let l = |j: usize| Dd { hi: a.hi.0[j], lo: a.lo.0[j] };
    (l(0) + l(1)) + (l(2) + l(3))
}
/// A `Real` of doubles, one at a time
trait Scalar: Real<In = f64> {
    /// one(0) + .. + one(count - 1); `four(i)` has one(i) .. one(i + 3)
    fn total(count: usize, cancel: &dyn Fn() -> bool, four: impl Fn(usize) -> Dd<V4>, one: impl Fn(usize) -> Self) -> Result<Self, Error>;
    /// self h/d as (v, e), the value v 2^e
    fn finish(self, h: f64, d: f64) -> (Dd, i64);
    fn zero() -> Self {
        Self::scaled(0.0, 1.0)
    }
}
impl Scalar for Dd {
    #[inline(always)]
    fn total(count: usize, cancel: &dyn Fn() -> bool, four: impl Fn(usize) -> Dd<V4>, one: impl Fn(usize) -> Dd) -> Result<Dd, Error> {
        let mut acc = Dd::of(V4([0.0; 4]));
        let whole = count / 4;
        let mut i = 0;
        while i < whole {
            let end = (i + CHUNK / 8).min(whole);
            while i < end {
                acc = acc + four(4 * i);
                i += 1;
            }
            ask(cancel)?;
        }
        let mut total = join(acc);
        for j in 4 * whole..count {
            total = total + one(j);
        }
        Ok(total)
    }
    #[inline(always)]
    fn finish(self, h: f64, d: f64) -> (Dd, i64) {
        // (`way` keeps the sum below 2^900: 2^64 terms of 2^803)
        if !(self.hi.abs() >= 1.0 / P800 && h.abs() >= 1.0 / P100 && h.abs() < P100) {
            return Wide::new(self, 0).finish(h, d);
        }
        let t = if h == 1.0 { self } else { self.times(h) };
        (if d == 2.0 { t.scale(0.5) } else { t.over(d) }, 0)
    }
}
impl Scalar for Wide {
    fn total(count: usize, cancel: &dyn Fn() -> bool, _: impl Fn(usize) -> Dd<V4>, one: impl Fn(usize) -> Wide) -> Result<Wide, Error> {
        let mut t = Wide::zero();
        for i in 0..count {
            if i % (CHUNK / 2) == 0 {
                ask(cancel)?;
            }
            t = t + one(i);
        }
        Ok(t)
    }
    fn finish(self, h: f64, d: f64) -> (Dd, i64) {
        self.by(h).per(d).parts()
    }
}

/// (x1 - x0)(y0 + y1), twice the trapezoid
#[inline(always)]
fn trapeze<R: Real>(x0: R::In, x1: R::In, y0: R::In, y1: R::In) -> R {
    R::diff(x1, x0) * R::sum(y0, y1)
}
/// Three samples and their points
#[derive(Clone, Copy)]
struct Three<T> {
    x: [T; 3],
    y: [T; 3],
}
impl<T: Copy> Three<T> {
    /// the second slope minus the first
    #[inline(always)]
    fn bend<R: Real<In = T>>(&self) -> R {
        let [x0, x1, x2] = self.x;
        let [y0, y1, y2] = self.y;
        R::diff(y2, y1) / R::diff(x2, x1) - R::diff(y1, y0) / R::diff(x1, x0)
    }
    /// 6 times the parabola's integral over both intervals
    #[inline(always)]
    fn both<R: Real<In = T>>(&self) -> R {
        let s = R::diff(self.x[2], self.x[0]);
        (s * R::sum(self.y[0], self.y[2])).by(3.0) - (s * s) * self.bend()
    }
    /// 6 times the parabola's integral over the interval i (0 or 1)
    #[inline(always)]
    fn part<R: Real<In = T>>(&self, i: usize, bend: R) -> R {
        let s = R::diff(self.x[2], self.x[0]);
        let h = R::diff(self.x[i + 1], self.x[i]);
        (h * R::sum(self.y[i], self.y[i + 1])).by(3.0) - ((h * h) * bend) * (h / s)
    }
}
#[inline(always)]
fn three(x: &[f64], y: &[f64], i: usize) -> Three<f64> {
    Three { x: [x[i], x[i + 1], x[i + 2]], y: [y[i], y[i + 1], y[i + 2]] }
}
/// 12 times the integral over one interval for step 1: a at the end next to it, b, c at the far end
#[inline(always)]
fn side<R: Real>(a: R::In, b: R::In, c: R::In) -> R {
    (R::scaled(a, 4.0) + R::scaled(a, 1.0)) + (R::scaled(b, 8.0) - R::scaled(c, 1.0))
}

/// The rule for each line, its value rounded; `fine` gets the line's number and whether it needs `Wide`
fn totals(
    s: &Samples,
    spacing: Spacing,
    cancel: &dyn Fn() -> bool,
    fine: &dyn Fn(usize, &[f64], Steps, bool) -> Result<(Dd, i64), Error>,
    plain: &dyn Fn(&[f64], Steps) -> Result<f64, Error>,
) -> Result<Vec<f64>, Error> {
    let mut out = filled(0.0, Geometry::new(s)?.lines())?;
    each_line(s, spacing, cancel, &mut |line, y, h| {
        let way = way(y, h, cancel)?;
        out[line] = if let Way::Plain = way {
            plain(y, h)?
        } else {
            let (v, e) = fine(line, y, h, matches!(way, Way::Wide))?;
            ldexp(v.hi, e)
        };
        Ok(())
    })?;
    Ok(out)
}

fn trapezoid_line<R: Scalar>(y: &[f64], h: Steps, cancel: &dyn Fn() -> bool) -> Result<(Dd, i64), Error> {
    let n = y.len().max(1) - 1;
    Ok(match h {
        Steps::Equal(h) => R::total(n, cancel, |i| Dd::sum(four(y, i), four(y, i + 1)), |i| R::sum(y[i], y[i + 1]))?.finish(h, 2.0),
        Steps::Points(x) => R::total(n, cancel, |i| trapeze(four(x, i), four(x, i + 1), four(y, i), four(y, i + 1)), |i| trapeze(x[i], x[i + 1], y[i], y[i + 1]))?.finish(1.0, 2.0),
    })
}
/// The integral of every line by the trapezoidal rule
pub fn trapezoid(s: &Samples, spacing: Spacing, cancel: &dyn Fn() -> bool) -> Result<Vec<f64>, Error> {
    let fine = |_: usize, y: &[f64], h: Steps, wide: bool| if wide { trapezoid_line::<Wide>(y, h, cancel) } else { trapezoid_line::<Dd>(y, h, cancel) };
    let plain = |y: &[f64], h: Steps| {
        let mut t = 0.0;
        for i in 1..y.len() {
            if i % PASS == 0 {
                ask(cancel)?;
            }
            t += plain_trapezoid(y, h, i - 1);
        }
        Ok(t)
    };
    totals(s, spacing, cancel, &fine, &plain)
}
fn step(h: Steps, i: usize) -> f64 {
    match h {
        Steps::Equal(h) => h,
        Steps::Points(x) => x[i + 1] - x[i],
    }
}

/// `equal`: there are equal points, to be treated as SciPy does
fn simpson_line<R: Scalar>(y: &[f64], h: Steps, equal: bool, cancel: &dyn Fn() -> bool) -> Result<(Dd, i64), Error> {
    let n = y.len();
    if n < 3 {
        return trapezoid_line::<R>(y, h, cancel);
    }
    let pairs = (n - 1) / 2;
    let even = n % 2 == 0;
    Ok(match h {
        Steps::Equal(h) => {
            let t = R::total(
                pairs,
                cancel,
                |i| Dd::sum(alternate(y, 2 * i), alternate(y, 2 * i + 2)) + Dd::scaled(alternate(y, 2 * i + 1), 4.0),
                |i| R::sum(y[2 * i], y[2 * i + 2]) + R::scaled(y[2 * i + 1], 4.0),
            )?;
            let last = if even { side(y[n - 1], y[n - 2], y[n - 3]) } else { R::zero() };
            // (doubled twice: exact also among the subnormals)
            let t = t + t;
            (t + t + last).finish(h, 12.0)
        }
        Steps::Points(x) if equal => {
            let mut t = R::zero();
            for i in 0..pairs {
                if i % (CHUNK / 2) == 0 {
                    ask(cancel)?;
                }
                t = t + scipy_both(three(x, y, 2 * i));
            }
            if even {
                t = t + scipy_last(three(x, y, n - 3));
            }
            t.finish(1.0, 6.0)
        }
        Steps::Points(x) => {
            let mut t = R::total(
                pairs,
                cancel,
                |i| Three { x: [alternate(x, 2 * i), alternate(x, 2 * i + 1), alternate(x, 2 * i + 2)], y: [alternate(y, 2 * i), alternate(y, 2 * i + 1), alternate(y, 2 * i + 2)] }.both(),
                |i| three(x, y, 2 * i).both(),
            )?;
            if even {
                let p = three(x, y, n - 3);
                t = t + p.part(1, p.bend());
            }
            t.finish(1.0, 6.0)
        }
    })
}
/// The integral of every line by Simpson's rule, with Cartwright's correction for the last interval if the number of samples is even
pub fn simpson(s: &Samples, spacing: Spacing, repeated: Repeated, cancel: &dyn Fn() -> bool) -> Result<Vec<f64>, Error> {
    if Geometry::new(s)?.n == 0 {
        return Err(Error::Empty);
    }
    let mut equal = Vec::new();
    if matches!(spacing, Spacing::Points(_) | Spacing::PointsEach(_)) {
        each_line(s, spacing, cancel, &mut |line, y, h| {
            if let Steps::Points(x) = h {
                if y.len() > 2 && has_equal(x, cancel)? {
                    if repeated == Repeated::Refuse {
                        return Err(Error::RepeatedPoints(line));
                    }
                    equal.push(line);
                }
            }
            Ok(())
        })?;
    }
    let fine = |line: usize, y: &[f64], h: Steps, wide: bool| {
        let equal = equal.binary_search(&line).is_ok();
        if wide {
            simpson_line::<Wide>(y, h, equal, cancel)
        } else {
            simpson_line::<Dd>(y, h, equal, cancel)
        }
    };
    totals(s, spacing, cancel, &fine, &|y, h| plain_simpson(y, h, cancel))
}
/// Whether a parabola of `simpson` has equal points
fn has_equal(x: &[f64], cancel: &dyn Fn() -> bool) -> Result<bool, Error> {
    let n = x.len();
    Ok(neighbours(x, cancel, |a, b| a == b)? || (n % 2 == 0 && x[n - 3] == x[n - 1]))
}
/// 6 times SciPy's value for a pair with equal points; the parabola's otherwise
fn scipy_both<R: Scalar>(p: Three<f64>) -> R {
    let [x0, x1, x2] = p.x;
    if x0 == x1 || x1 == x2 {
        (R::diff(x2, x0) * R::sum(p.y[0], p.y[2])).by(2.0)
    } else {
        p.both()
    }
}
fn scipy_last<R: Scalar>(p: Three<f64>) -> R {
    let [x0, x1, x2] = p.x;
    if x1 == x2 {
        R::zero()
    } else if x0 == x1 {
        R::diff(x2, x1).by(p.y[2]).by(2.0)
    } else if x0 == x2 {
        R::diff(x2, x1).by(p.y[1]).by(2.0)
    } else {
        p.part(1, p.bend())
    }
}
/// The rule in plain doubles with SciPy's weights, for infinite and NaN data
fn plain_simpson(y: &[f64], h: Steps, cancel: &dyn Fn() -> bool) -> Result<f64, Error> {
    let n = y.len();
    if n < 2 {
        return Ok(0.0);
    }
    if n == 2 {
        return Ok(0.5 * step(h, 0) * (y[1] + y[0]));
    }
    let div = |a: f64, b: f64| if b != 0.0 { a / b } else { 0.0 };
    let mut t = 0.0;
    for i in (0..n - 2).step_by(2) {
        if i % PASS == 0 {
            ask(cancel)?;
        }
        t += match h {
            Steps::Equal(_) => y[i] + 4.0 * y[i + 1] + y[i + 2],
            Steps::Points(_) => {
                let (h0, h1) = (step(h, i), step(h, i + 1));
                let (s, r) = (h0 + h1, div(h0, h1));
                s / 6.0 * (y[i] * (2.0 - div(1.0, r)) + y[i + 1] * (s * div(s, h0 * h1)) + y[i + 2] * (2.0 - r))
            }
        };
    }
    if let Steps::Equal(h) = h {
        t *= h / 3.0;
    }
    if n % 2 == 0 {
        let (h0, h1) = (step(h, n - 3), step(h, n - 2));
        let alpha = div(2.0 * h1 * h1 + 3.0 * h0 * h1, 6.0 * (h1 + h0));
        let beta = div(h1 * h1 + 3.0 * h0 * h1, 6.0 * h0);
        let eta = div(h1 * h1 * h1, 6.0 * h0 * (h0 + h1));
        t += alpha * y[n - 1] + beta * y[n - 2] - eta * y[n - 3];
    }
    Ok(t)
}

/// Takes the partial sum number i as (v, e), the value v 2^e
type Put<'a> = &'a mut dyn FnMut(usize, (Dd, i64));

/// A cumulative rule: `fine` hands over the partial sums one after another, `plain` has the integral over one interval
#[allow(clippy::type_complexity)]
fn cumulative(
    s: &Samples,
    spacing: Spacing,
    initial: Option<&[f64]>,
    cancel: &dyn Fn() -> bool,
    fine: &dyn Fn(&[f64], Steps, bool, Put) -> Result<(), Error>,
    plain: &dyn Fn(&[f64], Steps, usize) -> f64,
    check: &dyn Fn(usize, Steps) -> Result<(), Error>,
) -> Result<Vec<f64>, Error> {
    let g = Geometry::new(s)?;
    if g.n == 0 {
        return Err(Error::Empty);
    }
    if initial.is_some_and(|v| v.len() != 1 && v.len() != g.lines()) {
        return Err(Error::Shape);
    }
    let front = initial.is_some() as usize;
    let n = g.n - 1 + front;
    let mut out = filled(0.0, g.lines().checked_mul(n).ok_or(Error::TooLarge)?)?;
    each_line(s, spacing, cancel, &mut |line, y, h| {
        check(line, h)?;
        let (base, stride) = (line / g.after * n * g.after + line % g.after, g.after);
        let at = |i: usize| base + i * stride;
        let c = initial.map(|v| if v.len() == 1 { v[0] } else { v[line] });
        if let Some(c) = c {
            out[at(0)] = c;
        }
        let c = c.unwrap_or(0.0);
        let way = way(y, h, cancel)?;
        if let Way::Plain = way {
            let mut t = 0.0;
            for i in 0..g.n - 1 {
                if i % CHUNK == 0 {
                    ask(cancel)?;
                }
                t += plain(y, h, i);
                out[at(i + front)] = t + c;
            }
            return Ok(());
        }
        fine(y, h, matches!(way, Way::Wide), &mut |i, (v, e)| {
            // (c is added before anything is rounded or can overflow; with e = 0 the sum is far below the last place of the largest double)
            out[at(i + front)] = if c == 0.0 {
                ldexp(v.hi, e)
            } else if !c.is_finite() {
                c
            } else if e == 0 {
                (v + Dd::of(c)).hi
            } else {
                (Wide::new(v, e) + Wide::of(c)).value()
            };
        })
    })?;
    Ok(out)
}

fn trapezoids<R: Scalar>(y: &[f64], h: Steps, cancel: &dyn Fn() -> bool, put: Put) -> Result<(), Error> {
    let mut t = R::zero();
    for i in 0..y.len() - 1 {
        if i % CHUNK == 0 {
            ask(cancel)?;
        }
        match h {
            Steps::Equal(h) => {
                t = t + R::sum(y[i], y[i + 1]);
                put(i, t.finish(h, 2.0));
            }
            Steps::Points(x) => {
                t = t + trapeze(x[i], x[i + 1], y[i], y[i + 1]);
                put(i, t.finish(1.0, 2.0));
            }
        }
    }
    Ok(())
}
fn plain_trapezoid(y: &[f64], h: Steps, i: usize) -> f64 {
    step(h, i) * (y[i + 1] + y[i]) / 2.0
}

/// The partial sums of the trapezoidal rule for every line, with a 0 in front if `zero`
pub fn cumulative_trapezoid(s: &Samples, spacing: Spacing, zero: bool, cancel: &dyn Fn() -> bool) -> Result<Vec<f64>, Error> {
    let fine = |y: &[f64], h: Steps, wide: bool, put: Put| if wide { trapezoids::<Wide>(y, h, cancel, put) } else { trapezoids::<Dd>(y, h, cancel, put) };
    cumulative(s, spacing, zero.then_some(&[0.0]), cancel, &fine, &plain_trapezoid, &|_, _| Ok(()))
}

fn parabolas<R: Scalar>(y: &[f64], h: Steps, cancel: &dyn Fn() -> bool, put: Put) -> Result<(), Error> {
    let n = y.len();
    if n < 3 {
        return trapezoids::<R>(y, h, cancel, put);
    }
    let mut t = R::zero();
    for i in (0..n - 1).step_by(2) {
        if i % CHUNK == 0 {
            ask(cancel)?;
        }
        // the parabola through i, i+1, i+2 for two intervals; for a last interval alone the one through n-3, n-2, n-1
        let j = i.min(n - 3);
        let (first, second): (R, R) = match h {
            Steps::Equal(_) => (side(y[j], y[j + 1], y[j + 2]), side(y[j + 2], y[j + 1], y[j])),
            Steps::Points(x) => {
                let p = three(x, y, j);
                let b = p.bend();
                (p.part(0, b), p.part(1, b))
            }
        };
        let end = |t: R| match h {
            Steps::Equal(h) => t.finish(h, 12.0),
            Steps::Points(_) => t.finish(1.0, 6.0),
        };
        if j == i {
            t = t + first;
            put(i, end(t));
        }
        t = t + second;
        put(j + 1, end(t));
    }
    Ok(())
}
/// The partial sums of Simpson's rule for every line, each interval with a parabola (SPEC.md); `initial` (one value, or one for
/// each line) is put in front and added
pub fn cumulative_simpson(s: &Samples, spacing: Spacing, initial: Option<&[f64]>, cancel: &dyn Fn() -> bool) -> Result<Vec<f64>, Error> {
    let fine = |y: &[f64], h: Steps, wide: bool, put: Put| if wide { parabolas::<Wide>(y, h, cancel, put) } else { parabolas::<Dd>(y, h, cancel, put) };
    let plain = |y: &[f64], h: Steps, i: usize| {
        let n = y.len();
        if n < 3 {
            return plain_trapezoid(y, h, i);
        }
        // a next to the interval's outer end, h1 the interval, h2 the other one
        let (a, b, c, h1, h2) = if i % 2 == 0 && i + 2 < n {
            (y[i], y[i + 1], y[i + 2], step(h, i), step(h, i + 1))
        } else {
            (y[i + 1], y[i], y[i - 1], step(h, i), step(h, i - 1))
        };
        if let Steps::Equal(h) = h {
            return h / 3.0 * (5.0 * a / 4.0 + 2.0 * b - c / 4.0);
        }
        // (Cartwright 2017, equation (8))
        let (p, q) = (h1 / (h1 + h2), h1 / h2);
        h1 / 6.0 * ((3.0 - p) * a + (3.0 + p * q + p) * b - p * q * c)
    };
    let check = |line: usize, h: Steps| match h {
        Steps::Points(x) if x.len() > 2 && neighbours(x, cancel, |a, b| b <= a)? => Err(Error::NotIncreasing(line)),
        _ => Ok(()),
    };
    cumulative(s, spacing, initial, cancel, &fine, &plain, &check)
}

/// The rows R(i, 0..i) of Romberg's table for one line, before the factor h
///
/// inner(first, gap): the sum of y[first], y[first + gap], ..; plus: a + b; scaled: a times a double; next(p, q, f): p + (p - q)/(f - 1)
fn romberg<T: Copy>(
    y: &[f64],
    inner: &dyn Fn(usize, usize) -> Result<T, Error>,
    plus: &dyn Fn(T, T) -> T,
    scaled: &dyn Fn(T, f64) -> T,
    next: &dyn Fn(T, T, f64) -> T,
) -> Result<Vec<Vec<T>>, Error> {
    let m = y.len() - 1;
    let mut ends = inner(0, m)?;
    let mut rows: Vec<Vec<T>> = Vec::new();
    let mut gap = m;
    loop {
        // (ends: twice the trapezoid sum with step 1, for the samples 0, gap, 2 gap, ..)
        let mut row = vec![scaled(ends, 0.5 * gap as f64)];
        if let Some(before) = rows.last() {
            let mut power = 1.0;
            for (j, &b) in before.iter().enumerate() {
                power *= 4.0;
                let r = next(row[j], b, power);
                row.push(r);
            }
        }
        rows.push(row);
        if gap == 1 {
            return Ok(rows);
        }
        ends = plus(ends, scaled(inner(gap / 2, gap)?, 2.0));
        gap /= 2;
    }
}
fn romberg_fine<R: Scalar>(y: &[f64], h: f64, cancel: &dyn Fn() -> bool) -> Result<Vec<Vec<f64>>, Error> {
    let rows = romberg::<R>(
        y,
        &|first, gap| {
            let at = |i: usize| y[first + i * gap];
            let count = (y.len() - first).div_ceil(gap);
            R::total(count, cancel, |i| Dd::of(V4([at(i), at(i + 1), at(i + 2), at(i + 3)])), |i| R::scaled(at(i), 1.0))
        },
        &|a, b| a + b,
        &|a, f| a.by(f),
        // (4^j - 1 is not always a double)
        &|p, q, f| p + (p - q) / R::diff(f, 1.0),
    )?;
    let value = |v: R| {
        let (v, e) = v.finish(h, 1.0);
        ldexp(v.hi, e)
    };
    Ok(rows.into_iter().map(|r| r.into_iter().map(value).collect()).collect())
}
fn romberg_line(y: &[f64], h: f64, cancel: &dyn Fn() -> bool) -> Result<Vec<Vec<f64>>, Error> {
    if !(h.is_finite() && within(y, 0.0, f64::INFINITY, cancel)?) {
        let plain_sum = |first: usize, gap: usize| {
            let mut t = 0.0;
            for (i, v) in y[first..].iter().step_by(gap).enumerate() {
                if i % PASS == 0 {
                    ask(cancel)?;
                }
                t += v;
            }
            Ok(t)
        };
        let rows = romberg(y, &plain_sum, &|a, b| a + b, &|a, f| a * f, &|p, q, f| p + (p - q) / (f - 1.0))?;
        return Ok(rows.into_iter().map(|r| r.into_iter().map(|v| v * h).collect()).collect());
    }
    if within(y, 1.0 / P400, P400, cancel)? {
        romberg_fine::<Dd>(y, h, cancel)
    } else {
        romberg_fine::<Wide>(y, h, cancel)
    }
}
fn romberg_size(n: usize) -> Result<(), Error> {
    if n >= 2 && (n - 1).is_power_of_two() {
        Ok(())
    } else {
        Err(Error::Domain)
    }
}

/// Romberg's integral of every line, for 2^k + 1 samples; `steps`: one step, or one for each line
pub fn romb(s: &Samples, steps: &[f64], cancel: &dyn Fn() -> bool) -> Result<Vec<f64>, Error> {
    let g = Geometry::new(s)?;
    romberg_size(g.n)?;
    let spacing = if steps.len() == 1 { Spacing::Step(steps[0]) } else { Spacing::Steps(steps) };
    let mut out = filled(0.0, g.lines())?;
    each_line(s, spacing, cancel, &mut |line, y, h| {
        out[line] = romberg_line(y, step(h, 0), cancel)?.last().and_then(|r| r.last()).copied().unwrap_or(0.0);
        Ok(())
    })?;
    Ok(out)
}
/// Romberg's table for one line: rows R(i, 0..i); the last value of the last row is `romb`'s
pub fn romb_table(y: &[f64], step: f64, cancel: &dyn Fn() -> bool) -> Result<Vec<Vec<f64>>, Error> {
    romberg_size(y.len())?;
    romberg_line(y, step, cancel)
}
