//! Adaptive Gauss-Kronrod quadrature with extrapolation: QUADPACK's QAGS, QAGI and QAGP. See SPEC.md.
mod adapt;
mod epsilon;
mod rule;
mod table;

pub use epsilon::Epsilon;
pub use rule::Local;

/// The largest `limit`: SciPy's is a C int.
pub const LIMIT_MAX: usize = (1 << 31) - 1;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Options {
    pub epsabs: f64,
    pub epsrel: f64,
    /// the largest number of subintervals
    pub limit: usize,
}

impl Default for Options {
    fn default() -> Self {
        Options { epsabs: 1.49e-8, epsrel: 1.49e-8, limit: 50 }
    }
}

/// An infinite range.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Range {
    /// from c to infinity
    Above(f64),
    /// from minus infinity to c
    Below(f64),
    Line,
}

/// QUADPACK's `ier` without 6 (bad input, which is an `Error` here).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    Converged,
    Limit,
    Roundoff,
    BadIntegrand,
    NoConvergence,
    Divergent,
}

impl Status {
    pub fn code(self) -> i32 {
        self as i32
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error<E> {
    /// epsabs <= 0 with epsrel < 50 * 2^-52, or a NaN
    Tolerance,
    /// 0 or above LIMIT_MAX
    BadLimit,
    /// an end is NaN, or infinite where it must not be
    Bound,
    /// a point is NaN or outside the interval
    Point,
    PointsWithInfinity,
    /// as many different points strictly inside as `limit`, or more
    TooManyPoints,
    Memory,
    Cancelled,
    /// f's own error
    Integrand(E),
}

#[derive(Clone, Debug, PartialEq)]
pub struct Integral {
    pub value: f64,
    /// the estimate of the absolute error
    pub abserr: f64,
    /// points at which the rules were applied
    pub neval: u64,
    pub status: Status,
    /// value is from the epsilon table, not the sum of rlist
    pub extrapolated: bool,
    /// values of f that were infinite or NaN
    pub nonfinite: u64,
    pub alist: Vec<f64>,
    pub blist: Vec<f64>,
    pub rlist: Vec<f64>,
    pub elist: Vec<f64>,
    /// indices from 0; elist[iord[i]] descends for i < ordered, unless a rule met a NaN
    pub iord: Vec<usize>,
    pub ordered: usize,
    /// qagp: how often each subinterval was halved
    pub level: Vec<u32>,
    /// qagp: the ends and the points, ascending
    pub pts: Vec<f64>,
    /// qagp: the first error of this piece was replaced by the sum of all
    pub ndin: Vec<bool>,
}

impl Integral {
    /// The number of subintervals.
    pub fn last(&self) -> usize {
        self.alist.len()
    }

    fn zero() -> Self {
        Integral {
            value: 0.0,
            abserr: 0.0,
            neval: 0,
            status: Status::Converged,
            extrapolated: false,
            nonfinite: 0,
            alist: vec![],
            blist: vec![],
            rlist: vec![],
            elist: vec![],
            iord: vec![],
            ordered: 0,
            level: vec![],
            pts: vec![],
            ndin: vec![],
        }
    }
}

fn check<E>(o: &Options) -> Result<(), Error<E>> {
    if o.epsabs.is_nan() || o.epsrel.is_nan() || (o.epsabs <= 0.0 && o.epsrel < 50.0 * f64::EPSILON) {
        return Err(Error::Tolerance);
    }
    if o.limit == 0 || o.limit > LIMIT_MAX {
        return Err(Error::BadLimit);
    }
    Ok(())
}

fn finite<E>(x: &[f64]) -> Result<(), Error<E>> {
    if x.iter().all(|v| v.is_finite()) {
        Ok(())
    } else {
        Err(Error::Bound)
    }
}

/// f as the rules call it: at all nodes of a rule, one after the other.
fn each<E>(mut f: impl FnMut(f64) -> Result<f64, E>) -> impl FnMut(&[f64], &mut [f64]) -> Result<(), E> {
    move |x, y| {
        for (x, y) in x.iter().zip(y) {
            *y = f(*x)?;
        }
        Ok(())
    }
}

/// The integral of f from a to b, both finite.
pub fn qags<E>(f: impl FnMut(f64) -> Result<f64, E>, a: f64, b: f64, o: &Options, cancel: &dyn Fn() -> bool) -> Result<Integral, Error<E>> {
    qags_rows(each(f), a, b, o, cancel)
}

fn qags_rows<E>(mut f: impl FnMut(&[f64], &mut [f64]) -> Result<(), E>, a: f64, b: f64, o: &Options, cancel: &dyn Fn() -> bool) -> Result<Integral, Error<E>> {
    check(o)?;
    finite(&[a, b])?;
    if a == b {
        return Ok(Integral::zero());
    }
    adapt::run(&mut f, None, &[a, b], false, o, cancel)
}

/// The integral of f over an infinite range.
pub fn qagi<E>(f: impl FnMut(f64) -> Result<f64, E>, range: Range, o: &Options, cancel: &dyn Fn() -> bool) -> Result<Integral, Error<E>> {
    qagi_rows(each(f), range, o, cancel)
}

fn qagi_rows<E>(mut f: impl FnMut(&[f64], &mut [f64]) -> Result<(), E>, range: Range, o: &Options, cancel: &dyn Fn() -> bool) -> Result<Integral, Error<E>> {
    check(o)?;
    if let Range::Above(c) | Range::Below(c) = range {
        finite(&[c])?;
    }
    adapt::run(&mut f, Some(range), &[0.0, 1.0], false, o, cancel)
}

/// The integral of f from a to b, both finite, cut first at the given points of the interval; repeated ones and the ends don't count.
pub fn qagp<E>(f: impl FnMut(f64) -> Result<f64, E>, a: f64, b: f64, points: &[f64], o: &Options, cancel: &dyn Fn() -> bool) -> Result<Integral, Error<E>> {
    qagp_rows(each(f), a, b, points, o, cancel)
}

fn qagp_rows<E>(mut f: impl FnMut(&[f64], &mut [f64]) -> Result<(), E>, a: f64, b: f64, points: &[f64], o: &Options, cancel: &dyn Fn() -> bool) -> Result<Integral, Error<E>> {
    check(o)?;
    finite(&[a, b])?;
    let (lo, hi) = (a.min(b), a.max(b));
    if !points.iter().all(|p| lo <= *p && *p <= hi) {
        return Err(Error::Point);
    }
    if a == b {
        return Ok(Integral::zero());
    }
    let mut pts = Vec::new();
    pts.try_reserve_exact(points.len() + 2).map_err(|_| Error::Memory)?;
    pts.push(lo);
    pts.extend_from_slice(points);
    pts.push(hi);
    pts.sort_unstable_by(f64::total_cmp);
    // no empty pieces: all nodes of such a rule are the point itself, where f can be singular
    pts.dedup();
    if pts.len() - 2 >= o.limit {
        return Err(Error::TooManyPoints);
    }
    let mut r = adapt::run(&mut f, None, &pts, true, o, cancel)?;
    r.pts = pts;
    if a > b {
        r.value = -r.value;
    }
    Ok(r)
}

/// The integral of f from a to b, finite or not, as SciPy's `quad` without a weight.
pub fn quad<E>(f: impl FnMut(f64) -> Result<f64, E>, a: f64, b: f64, points: Option<&[f64]>, o: &Options, cancel: &dyn Fn() -> bool) -> Result<Integral, Error<E>> {
    quad_rows(each(f), a, b, points, o, cancel)
}

/// `quad` for an f that takes all nodes of a rule at once, `f(nodes, values)`: 21, 15, or 30 on the whole line, in the order
/// in which `quad` calls its f. The results are the same.
pub fn quad_rows<E>(f: impl FnMut(&[f64], &mut [f64]) -> Result<(), E>, a: f64, b: f64, points: Option<&[f64]>, o: &Options, cancel: &dyn Fn() -> bool) -> Result<Integral, Error<E>> {
    check(o)?;
    if a.is_nan() || b.is_nan() {
        return Err(Error::Bound);
    }
    if a == b {
        return Ok(Integral::zero());
    }
    let (lo, hi) = (a.min(b), a.max(b));
    let range = match (lo.is_finite(), hi.is_finite()) {
        (true, true) => None,
        (true, false) => Some(Range::Above(lo)),
        (false, true) => Some(Range::Below(hi)),
        (false, false) => Some(Range::Line),
    };
    let mut r = match (range, points) {
        (Some(_), Some(_)) => return Err(Error::PointsWithInfinity),
        (Some(range), None) => qagi_rows(f, range, o, cancel)?,
        (None, None) => qags_rows(f, lo, hi, o, cancel)?,
        (None, Some(p)) => {
            if p.iter().any(|v| v.is_nan()) {
                return Err(Error::Point);
            }
            let mut inside = Vec::new();
            inside.try_reserve_exact(p.len()).map_err(|_| Error::Memory)?;
            inside.extend(p.iter().copied().filter(|v| lo < *v && *v < hi));
            qagp_rows(f, lo, hi, &inside, o, cancel)?
        }
    };
    if a > b {
        r.value = -r.value;
    }
    Ok(r)
}

/// One 21-point rule on [a, b], both finite.
pub fn gk21<E>(f: impl FnMut(f64) -> Result<f64, E>, a: f64, b: f64) -> Result<Local, Error<E>> {
    finite(&[a, b])?;
    rule::gk21(&mut each(f), a, b).map_err(Error::Integrand)
}

/// One 15-point rule for the part s < t of the range mapped to [0, 1] by x = c + (1 - t)/t (`Above`),
/// c - (1 - t)/t (`Below`), or both with c = 0 (`Line`).
pub fn gk15_infinite<E>(f: impl FnMut(f64) -> Result<f64, E>, range: Range, s: f64, t: f64) -> Result<Local, Error<E>> {
    if let Range::Above(c) | Range::Below(c) = range {
        finite(&[c])?;
    }
    if !(0.0 <= s && s < t && t <= 1.0) {
        return Err(Error::Bound);
    }
    rule::gk15i(&mut each(f), range, s, t).map_err(Error::Integrand)
}
