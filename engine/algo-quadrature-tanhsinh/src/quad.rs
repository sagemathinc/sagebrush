//! Integrals: splitting, the pieces (dequad), one more look at the far end, and putting the pieces together.

use crate::{dequad, At, Error, Options, Outcome, Status, Stop};
use dequad::{End, Reach, Sample};

/// Points further out than this are where only an overflow inside f makes f suddenly 0 (SPEC.md, "Far out").
const FAR: f64 = (1u128 << 100) as f64;
/// 2^-900: dequad's limit for intervals where every f64 between the limits is a point; and split points are no nearer to each other.
const SHORT: f64 = f64::from_bits((1023 - 900) << 52);

/// dequad's tables of nodes, kept between integrals.
#[derive(Default)]
pub(crate) struct Tables(dequad::Integrator);

thread_local! {
    static KEPT: std::cell::RefCell<Tables> = std::cell::RefCell::new(Tables::default());
}

/// Runs `go` with the tables of earlier calls of this thread. They change the time, not the result. At level 10 they are about 5 MB; where that could
/// matter for `max_bytes`, and inside another integral, new ones are made.
pub(crate) fn kept<R>(max_level: u32, max_bytes: usize, go: impl FnOnce(&mut Tables) -> R) -> R {
    if max_level > 10 || max_bytes < 32 << 20 {
        return go(&mut Tables::default());
    }
    let mut t = KEPT.with(|k| k.try_borrow_mut().map(|mut k| std::mem::take(&mut *k)).unwrap_or_default());
    let r = go(&mut t);
    KEPT.with(|k| {
        if let Ok(mut k) = k.try_borrow_mut() {
            *k = t;
        }
    });
    r
}

/// Bytes that are enough for the tables of all maps, and the points, values and terms of one integral, up to this level.
///
/// On level n a list has at most 14 2^n + 4 points, one for each gap between t = -7 and 7. A map's tables have at most as many nodes on levels 0 to n
/// together, and twice as many again for the gaps of all levels; half of that if it is even: 21 + 42 + 21 times 2^n for the three maps used, 48 bytes each. A list has
/// an entry (24), a point (32) and a value (24 at most) for each. While one list or table grows its old part, half as long, is counted beside it.
pub fn room(level: u32) -> usize {
    const { assert!(std::mem::size_of::<dequad::Point>() <= 32 && std::mem::size_of::<dequad::Scaled>() <= 24) };
    usize::try_from((1 << 16) + (6144u64 << level.min(dequad::MAX_LEVEL))).unwrap_or(usize::MAX)
}

/// re + i im times e^ln as dequad takes it: logarithms up to 2^40, and 0 for what is below -2^40.
pub(crate) fn scaled(ln: f64, re: f64, im: f64) -> dequad::Scaled {
    const MOST: f64 = (1u64 << 40) as f64;
    let by = if ln < -MOST { 0.0 } else if ln <= MOST { 1.0 } else { f64::NAN };
    dequad::Scaled { re: by * re, im: by * im, ln_scale: if ln.abs() <= MOST { ln } else { 0.0 } }
}

/// An integral in several forms.
pub(crate) struct Whole {
    pub value: dequad::Complex,
    pub error: f64,
    pub ln_abs: f64,
    pub ln_error: f64,
    /// of a real integral
    pub sign: f64,
    pub status: Status,
    pub evaluations: u64,
    /// the finest level that a piece needed
    pub level: u32,
    /// value / |value|, as re and im
    pub unit: (f64, f64),
}

impl Whole {
    /// The status for value and error given as f64.
    pub fn plain(&self, o: &Options) -> Status {
        if self.value.re.is_infinite() || self.value.im.is_infinite() { Status::Overflow } else { self.status.told(self.error, o.atol.max(o.rtol * f64::hypot(self.value.re, self.value.im))) }
    }

    pub fn failed(status: Status, evaluations: u64) -> Whole {
        let n = f64::NAN;
        Whole { value: dequad::Complex { re: n, im: n }, error: n, ln_abs: n, ln_error: n, sign: n, status, evaluations, level: 0, unit: (n, n) }
    }
}

/// One piece: dequad's result, with what is added to its estimate.
pub(crate) struct Piece {
    pub r: dequad::Integral,
    /// ln of the estimate
    pub ln_error: f64,
    /// f breaks off far out
    pub broken: bool,
}

pub(crate) enum Failure {
    /// belongs to this integral
    Status(Status, u64),
    /// ends the call
    Error(Error),
}

impl From<Error> for Failure {
    fn from(e: Error) -> Failure {
        Failure::Error(e)
    }
}

/// ln(e^x + e^y)
pub(crate) fn ln_add(x: f64, y: f64) -> f64 {
    let (x, y) = if x >= y { (x, y) } else { (y, x) };
    if y == f64::NEG_INFINITY { x } else { x + (y - x).exp().ln_1p() }
}

fn ln_size<S: Sample>(v: S) -> f64 {
    let v = v.scaled();
    let m = v.re.abs().max(v.im.abs());
    if m == 0.0 { f64::NEG_INFINITY } else { m.ln() + v.ln_scale }
}

/// What is known about f far out, on one side.
#[derive(Clone, Copy)]
struct Tail {
    /// the outermost |x| with f(x) not 0, and ln |f| there
    last: (f64, f64),
    /// the outermost |x|
    zero: f64,
}

impl Tail {
    /// ln of what may be missing if f breaks off: |x f(x)| ln |x| at the last point where f isn't 0.
    fn missing(&self) -> f64 {
        let (x, ln) = self.last;
        if x > FAR && self.zero > x { x.ln() + ln + x.ln().ln() } else { f64::NEG_INFINITY }
    }
}

/// The integral over lo < x < hi without a split.
pub(crate) fn piece<S: Sample>(f: &mut dyn FnMut(&[At], &mut [S]) -> Result<(), Stop>, lo: f64, hi: f64, o: &dequad::Options, tables: &mut Tables, cancel: &mut dyn FnMut() -> bool) -> Result<Piece, Failure> {
    let mut at: Vec<At> = Vec::new();
    let mut tails = [Tail { last: (0.0, f64::NEG_INFINITY), zero: 0.0 }; 2];
    let mut seen = 0u64;
    let mut g = |points: &[dequad::Point], values: &mut [S]| {
        at.clear();
        at.try_reserve(points.len()).map_err(|_| dequad::Stop)?;
        at.extend(points.iter().map(|p| match p.end {
            End::Lower => At { x: p.x, end: lo, offset: p.dist },
            End::Upper => At { x: p.x, end: hi, offset: -p.dist },
            End::Neither => At { x: p.x, end: 0.0, offset: p.x },
        }));
        seen += at.len() as u64;
        f(&at, values).map_err(|Stop| dequad::Stop)?;
        for (p, v) in at.iter().zip(values.iter()) {
            let (x, t) = (p.x.abs(), &mut tails[usize::from(p.x > 0.0)]);
            if x > FAR {
                let ln = ln_size(*v);
                t.zero = t.zero.max(x);
                if ln > f64::NEG_INFINITY && x > t.last.0 {
                    t.last = (x, ln);
                }
            }
        }
        Ok(())
    };
    // (no offset of 2^-1022 or more may be left in an interval as short as this; its f64 are as near to each other as those next to 0 are, and x says all)
    let o = if hi - lo < SHORT { &dequad::Options { reach: Reach::X, ..*o } } else { o };
    let r = tables.0.integrate_blocks(&mut g, lo, hi, o, cancel);
    let r = match r {
        Ok(r) => r,
        Err(dequad::Error::NotFinite(p)) => return Err(Failure::Status(Status::NotFinite(p.x), seen)),
        Err(dequad::Error::NoPoint) => return Err(Failure::Status(Status::Spacing, seen)),
        Err(dequad::Error::Limit) => return Err(Failure::Status(Status::Invalid, seen)),
        Err(dequad::Error::Option(name)) => return Err(Error::Option(name).into()),
        Err(dequad::Error::Stopped) => return Err(Error::Stopped.into()),
        Err(dequad::Error::Cancelled) => return Err(Error::Cancelled.into()),
        Err(dequad::Error::Memory { .. }) => return Err(Error::Memory.into()),
    };
    let missing = ln_add(tails[0].missing(), tails[1].missing());
    let broken = missing > r.ln_estimate;
    Ok(Piece { ln_error: if missing == f64::NEG_INFINITY { r.ln_estimate } else { ln_add(r.ln_estimate, missing) }, r, broken })
}

pub(crate) fn status(p: &Piece) -> Status {
    match p.r.status {
        _ if p.broken => Status::Ends,
        dequad::Status::Converged => Status::Converged,
        dequad::Status::AllZero => Status::AllZero,
        dequad::Status::LevelLimit => Status::Limit,
        dequad::Status::Slow => Status::Slow,
        dequad::Status::Roundoff => Status::Roundoff,
        dequad::Status::Ends => Status::Ends,
    }
}

fn check(o: &Options) -> Result<(), Error> {
    for (x, name) in [(o.atol, "atol"), (o.rtol, "rtol")] {
        if !(x >= 0.0 && x.is_finite()) {
            return Err(Error::Option(name));
        }
    }
    if !(3..=dequad::MAX_LEVEL).contains(&o.max_level) {
        return Err(Error::Option("max_level"));
    }
    if !(3..=o.max_level).contains(&o.min_level) {
        return Err(Error::Option("min_level"));
    }
    if o.split.iter().any(|x| x.is_nan()) {
        return Err(Error::Option("split"));
    }
    Ok(())
}

/// Options with atol and rtol given by logarithms: rtol itself, atol 0 or 1, and the logarithm that f is to be divided by.
pub(crate) fn from_logs(o: &Options) -> Result<(Options, f64), Error> {
    if o.atol.is_nan() || o.atol > 1e9 {
        return Err(Error::Option("atol"));
    }
    let rtol = o.rtol.exp();
    if !rtol.is_finite() {
        return Err(Error::Option("rtol"));
    }
    let some = o.atol >= -1e9;
    Ok((Options { atol: if some { 1.0 } else { 0.0 }, rtol, ..o.clone() }, if some { o.atol } else { 0.0 }))
}

/// lo, the split points inside, hi. A split point too near to its neighbour to leave points between them is left out.
fn cuts(lo: f64, hi: f64, split: &[f64]) -> Vec<f64> {
    let mut s: Vec<f64> = split.iter().copied().filter(|x| lo < *x && *x < hi).collect();
    s.sort_by(f64::total_cmp);
    let mut v = vec![lo];
    let apart = |x: f64, y: f64| {
        let least = (x.abs().max(y.abs()) * 2f64.powi(-40)).max(SHORT);
        !x.is_finite() || !y.is_finite() || y / 2.0 - x / 2.0 > least / 2.0
    };
    for x in s {
        if apart(v[v.len() - 1], x) && apart(x, hi) {
            v.push(x);
        }
    }
    v.push(hi);
    v
}

/// The pieces put together, everything divided by exp(top). (Each estimate has the rounding of its piece in it, 2^-52 of the integral of |f|.)
struct Total {
    top: f64,
    error: f64,
    goal: f64,
}

fn total(pieces: &[Piece], o: &Options) -> Total {
    let most = |of: fn(&Piece) -> f64| pieces.iter().map(of).fold(f64::NEG_INFINITY, f64::max);
    // (where every sum cancels exactly the largest estimate is the unit, and 1 where all values are 0)
    let top = [most(|p| p.r.ln_abs), most(|p| p.ln_error), 0.0].into_iter().find(|x| *x > f64::NEG_INFINITY).unwrap_or(0.0);
    let (mut re, mut im, mut error) = (0.0, 0.0, 0.0);
    for p in pieces {
        let m = (p.r.ln_abs - top).exp();
        re += p.r.unit.re * m;
        im += p.r.unit.im * m;
        error += (p.ln_error - top).exp();
    }
    let abs = f64::hypot(re, im);
    Total { top, error, goal: (o.rtol * abs).max(o.atol * (-top).exp()) }
}

/// The integral from a to b.
pub(crate) fn integral<S: Sample>(f: &mut dyn FnMut(&[At], &mut [S]) -> Result<(), Stop>, a: f64, b: f64, o: &Options, reach: Reach, tables: &mut Tables, cancel: &mut dyn FnMut() -> bool) -> Result<Whole, Error> {
    check(o)?;
    if a.is_nan() || b.is_nan() {
        return Ok(Whole::failed(Status::Invalid, 0));
    }
    if cancel() {
        return Err(Error::Cancelled);
    }
    if a == b {
        let none = f64::NEG_INFINITY;
        return Ok(Whole { value: dequad::Complex::default(), error: 0.0, ln_abs: none, ln_error: none, sign: 0.0, status: Status::Converged, evaluations: 0, level: 0, unit: (0.0, 0.0) });
    }
    let cuts = cuts(a.min(b), a.max(b), &o.split);
    let count = (cuts.len() - 1) as f64;
    let mut inner = dequad::Options { atol: o.atol / count, rtol: o.rtol, min_level: o.min_level, max_level: o.max_level, reach, max_bytes: o.max_bytes, ..Default::default() };
    let mut pieces = Vec::with_capacity(cuts.len() - 1);
    let mut evaluations = 0;
    let caught = |e: Failure, n: u64| match e {
        Failure::Status(s, m) => Ok(Whole::failed(s, n + m)),
        Failure::Error(e) => Err(e),
    };
    for c in cuts.windows(2) {
        match piece(f, c[0], c[1], &inner, tables, cancel) {
            Ok(p) => {
                evaluations += p.r.evaluations as u64;
                pieces.push(p);
            }
            Err(e) => return caught(e, evaluations),
        }
    }
    let mut t = total(&pieces, o);
    if t.error > t.goal && t.goal > 0.0 && pieces.len() > 1 {
        // pieces that cancel: each converged for its own size, but not for that of the total
        let ln_goal = (t.goal / count).ln() + t.top;
        for (i, c) in cuts.windows(2).enumerate() {
            if pieces[i].r.status == dequad::Status::Converged && !pieces[i].broken && pieces[i].ln_error > ln_goal {
                // (relative, as the goal itself may be outside the range of f64; to the largest that the piece can be, so that it is below 1 also for a piece that is 0)
                inner.atol = 0.0;
                inner.rtol = (ln_goal - ln_add(pieces[i].r.ln_abs, pieces[i].ln_error)).exp();
                match piece(f, c[0], c[1], &inner, tables, cancel) {
                    Ok(p) => {
                        evaluations += p.r.evaluations as u64;
                        pieces[i] = p;
                    }
                    Err(e) => return caught(e, evaluations),
                }
            }
        }
        t = total(&pieces, o);
    }
    let of = |s: Status| pieces.iter().any(|p| status(p) == s);
    let status = if pieces.iter().all(|p| status(p) == Status::AllZero) {
        Status::AllZero
    } else if t.error <= t.goal {
        Status::Converged
    } else {
        // (the first that holds; Roundoff also where every piece converged and the total is small by cancellation)
        [Status::Ends, Status::Slow, Status::Limit].into_iter().find(|s| of(*s)).unwrap_or(Status::Roundoff)
    };
    let back = if a > b { -1.0 } else { 1.0 };
    let (mut re, mut im) = (crate::sum::Sum::default(), crate::sum::Sum::default());
    let (mut u, mut v, mut error) = (0.0, 0.0, 0.0);
    for p in &pieces {
        re.add(p.r.value.re);
        im.add(p.r.value.im);
        error += p.ln_error.exp();
        u += p.r.unit.re * (p.r.ln_abs - t.top).exp();
        v += p.r.unit.im * (p.r.ln_abs - t.top).exp();
    }
    // (one piece: its own numbers, without the way through logarithms)
    let (ln_abs, ln_error) = if let [p] = &pieces[..] { (p.r.ln_abs, p.ln_error) } else { (f64::hypot(u, v).ln() + t.top, t.error.ln() + t.top) };
    if error == 0.0 && ln_error > f64::NEG_INFINITY {
        // (not 0, but below the least f64)
        error = f64::from_bits(1);
    }
    let sum = |s: &crate::sum::Sum, part: f64| {
        let v = s.value();
        // (a piece beyond the range of f64: then the way through the logarithms)
        let v = if v.is_finite() || pieces.len() == 1 && !v.is_nan() { v } else { part.signum() * (part.abs().ln() + t.top).exp() };
        back * v + 0.0
    };
    let sign = if u == 0.0 { 0.0 } else { back * u.signum() };
    let size = f64::hypot(u, v);
    let unit = if size == 0.0 { (0.0, 0.0) } else { (back * u / size + 0.0, back * v / size + 0.0) };
    let level = pieces.iter().map(|p| p.r.level).max().unwrap_or(0);
    Ok(Whole { value: dequad::Complex { re: sum(&re, u), im: sum(&im, v) }, error, ln_abs, ln_error, sign, status, evaluations, level, unit })
}

/// A real integrand of x alone.
pub(crate) fn real(f: &mut dyn FnMut(&[f64], &mut [f64]) -> Result<(), Stop>, a: f64, b: f64, o: &Options, tables: &mut Tables, cancel: &mut dyn FnMut() -> bool) -> Result<Outcome<f64>, Error> {
    let mut x = Vec::new();
    let mut g = |at: &[At], y: &mut [f64]| {
        x.clear();
        x.extend(at.iter().map(|p| p.x));
        f(&x, y)
    };
    let r = integral(&mut g, a, b, o, Reach::X, tables, cancel)?;
    Ok(Outcome { value: r.value.re, error: r.error, status: r.plain(o), evaluations: r.evaluations, level: r.level })
}
