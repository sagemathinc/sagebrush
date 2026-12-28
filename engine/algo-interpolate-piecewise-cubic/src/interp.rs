//! MATLAB's interp1: the choice of a method, the step methods and the straight-line one.
use crate::dd::two_sum;
use crate::num::{ldexp, Num, Wide};
use crate::pp::{wrap, NEAR};
use crate::slopes::equally_spaced;
use crate::{locate, order, poll, size, Cancel, Error, NanY, Outside, Pp, Samples, Slopes, XOrder, AKIMA_TIE, CHUNK};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Step {
    /// Half way goes to the larger x.
    Nearest,
    /// Half way goes to the smaller x.
    NearestDown,
    Next,
    Previous,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Method {
    Linear,
    Step(Step),
    Pchip,
    /// Cubic convolution if the knots are equally spaced, else `Spline`.
    Cubic,
    Makima,
    /// With the tolerance `AKIMA_TIE`.
    Akima,
    Spline,
}

/// Where in a sorted x the step method looks; NONE for no point, OUT for `Constant`.
const NONE: usize = usize::MAX;

/// 2q >= a+b exactly (or >, if `down`).
fn upper(q: f64, a: f64, b: f64, down: bool) -> bool {
    let (q, a, b) = if (a + b).is_finite() && (2.0 * q).is_finite() { (q, a, b) } else { (0.5 * q, 0.5 * a, 0.5 * b) };
    let (s, e) = two_sum(a, b);
    let t = 2.0 * q;
    if t != s {
        return t > s;
    }
    if down { e < 0.0 } else { e <= 0.0 }
}

/// The index into x of the point that a query takes, or NONE. `hint` as in `locate`. q isn't NaN and has been wrapped.
fn step_at(x: &[f64], q: f64, how: Step, o: Outside, hint: &mut usize) -> usize {
    let n = x.len();
    let low = q < x[0];
    if low || q > x[n - 1] {
        return match (o, how) {
            (Outside::Nan | Outside::Constant(_) | Outside::Periodic, _) => NONE,
            (Outside::Extrapolate, Step::Previous) if low => NONE,
            (Outside::Extrapolate, Step::Next) if !low => NONE,
            _ => if low { 0 } else { n - 1 },
        };
    }
    let i = locate(x, q, *hint);
    *hint = i;
    match how {
        _ if q == x[i] => i,
        _ if q == x[i + 1] => i + 1,
        Step::Next => i + 1,
        Step::Previous => i,
        Step::Nearest => i + upper(q, x[i], x[i + 1], false) as usize,
        Step::NearestDown => i + upper(q, x[i], x[i + 1], true) as usize,
    }
}

fn wrapped(q: f64, x: &[f64], o: Outside) -> f64 {
    let (lo, hi) = (x[0], x[x.len() - 1]);
    if o == Outside::Periodic && !(q >= lo && q < hi) { wrap(q, lo, hi) } else { q }
}

fn span(x: &[f64], o: Outside) -> Result<(), Error> {
    if o == Outside::Periodic && !(x[x.len() - 1] - x[0]).is_finite() { Err(Error::Overflow(0, x.len() - 1)) } else { Ok(()) }
}

/// For each query the index into x (as given; it is sorted inside) of the point whose value a step method takes, or None
/// where there is none (NaN; outside, by the mode; `Constant` too).
pub fn step_index(x: &[f64], xq: &[f64], how: Step, outside: Outside, cancel: Cancel) -> Result<Vec<Option<usize>>, Error> {
    size(xq.len(), 1)?;
    let p = order(x, XOrder::Sort, cancel)?;
    let sorted: Vec<f64>;
    let x = match &p {
        None => x,
        Some(p) => {
            sorted = p.iter().map(|&i| x[i]).collect();
            &sorted
        }
    };
    span(x, outside)?;
    let mut hint = 0;
    let mut out = Vec::with_capacity(xq.len());
    for c in xq.chunks(CHUNK) {
        poll(cancel)?;
        for &q in c {
            let q = wrapped(q, x, outside);
            let i = if q.is_nan() { NONE } else { step_at(x, q, how, outside, &mut hint) };
            out.push(if i == NONE { None } else { Some(p.as_ref().map_or(i, |p| p[i])) });
        }
    }
    Ok(out)
}

/// On the line through (x0, y0) and (x1, y1), q not a knot.
#[inline]
fn line(q: f64, x0: f64, x1: f64, y0: f64, y1: f64) -> f64 {
    // (halved, if a difference overflows)
    let f = if (x1 - x0).is_finite() && (q - x0).is_finite() { 1.0 } else { 0.5 };
    let h = f * x1 - f * x0;
    let t = (f * q - f * x0) / h;
    // (with a tiny step t can overflow where the value doesn't, with a long one it can underflow)
    let exact = || {
        let n = Wide::<f64>::from;
        let (m, e) = (n(y0) + (n(y1) - n(y0)) * ((n(q) - n(x0)) / (n(x1) - n(x0)))).parts();
        ldexp(m, e)
    };
    let finite = y0.is_finite() && y1.is_finite() && q.is_finite();
    if t.abs() < NEAR && finite {
        return exact();
    }
    if q < x0 || q > x1 {
        // (the second form for an infinite value or difference)
        let dy = y1 - y0;
        let v = if y0 == y1 { y0 } else if dy.is_finite() { y0 + dy * t } else { y0 * (1.0 - t) + y1 * t };
        return if v.is_finite() || !finite { v } else { exact() };
    }
    let dy = y1 - y0;
    let v = if dy.is_finite() {
        // (each rounded step is monotone in q, so the line is too)
        y0 + dy * t
    } else if y0 == y1 {
        y0
    } else {
        y0 * (1.0 - t) + y1 * t
    };
    let (a, b) = if y0 <= y1 { (y0, y1) } else { (y1, y0) };
    if v < a { a } else if v > b { b } else { v }
}

fn linear(s: &Samples, xq: &[f64], o: Outside, cancel: Cancel) -> Result<Vec<f64>, Error> {
    let n = s.x.len();
    let x = &s.x[..];
    span(x, o)?;
    let mut out = Vec::with_capacity(size(xq.len(), s.k)?);
    for y in s.y.chunks_exact(n) {
        let mut hint = 0;
        for c in xq.chunks(CHUNK) {
            poll(cancel)?;
            for &q in c {
                let q = wrapped(q, x, o);
                out.push(if q.is_nan() {
                    f64::NAN
                } else if q < x[0] || q > x[n - 1] {
                    let low = q < x[0];
                    let i = if low { 0 } else { n - 2 };
                    match o {
                        Outside::Nan | Outside::Periodic => f64::NAN,
                        Outside::Constant(v) => v,
                        Outside::Clamp => if low { y[0] } else { y[n - 1] },
                        Outside::Extrapolate => line(q, x[i], x[i + 1], y[i], y[i + 1]),
                    }
                } else {
                    hint = locate(x, q, hint);
                    let i = hint;
                    if q == x[i] { y[i] } else if q == x[i + 1] { y[i + 1] } else { line(q, x[i], x[i + 1], y[i], y[i + 1]) }
                });
            }
        }
    }
    Ok(out)
}

/// MATLAB's vq = interp1(x, v, xq, method, extrapolation) for k columns of values. x is sorted if it has to be.
#[allow(clippy::too_many_arguments)]
pub fn interp1(x: &[f64], y: &[f64], k: usize, xq: &[f64], method: Method, outside: Option<Outside>, nan: NanY, cancel: Cancel) -> Result<Vec<f64>, Error> {
    let total = size(xq.len(), k)?;
    if !matches!(method, Method::Linear | Method::Step(_)) {
        size(size(x.len(), k)?, 4)?;
    }
    let s = Samples::new(x, y, k, XOrder::Sort, cancel)?;
    let smooth = !matches!(method, Method::Linear | Method::Step(_) | Method::Cubic);
    let o = outside.unwrap_or(if smooth { Outside::Extrapolate } else { Outside::Nan });
    let n = s.x.len();
    if smooth || method == Method::Cubic {
        // (here, where columns and indices are the caller's)
        for (c, y) in y.chunks_exact(n).enumerate() {
            poll(cancel)?;
            if let Some(i) = y.iter().position(|v| v.is_infinite() || (v.is_nan() && nan == NanY::Error)) {
                return Err(Error::BadY(c, i));
            }
        }
    }
    let rule = match method {
        Method::Linear => return linear(&s, xq, o, cancel),
        Method::Step(how) => {
            span(&s.x, o)?;
            let mut hint = 0;
            let mut at = Vec::with_capacity(xq.len());
            for c in xq.chunks(CHUNK) {
                poll(cancel)?;
                at.extend(c.iter().map(|&q| {
                    let q = wrapped(q, &s.x, o);
                    // (NaN: past the end by one, to tell it from "outside")
                    if q.is_nan() { NONE - 1 } else { step_at(&s.x, q, how, o, &mut hint) }
                }));
            }
            let fill = if let Outside::Constant(v) = o { v } else { f64::NAN };
            let mut out = Vec::with_capacity(total);
            for y in s.y.chunks_exact(n) {
                poll(cancel)?;
                out.extend(at.iter().map(|&i| if i < n { y[i] } else if i == NONE { fill } else { f64::NAN }));
            }
            return Ok(out);
        }
        Method::Pchip => Slopes::Pchip,
        Method::Makima => Slopes::Makima,
        Method::Akima => Slopes::Akima { tie: AKIMA_TIE },
        Method::Spline => Slopes::Spline,
        Method::Cubic => if equally_spaced(&s.x) { Slopes::Convolution } else { Slopes::Spline },
    };
    if nan != NanY::Omit || !s.y.iter().any(|v| v.is_nan()) {
        return Pp::interpolate(&s, &rule, nan, cancel)?.eval(xq, 0, o, cancel);
    }
    // (each column loses its own points only)
    let mut out = Vec::with_capacity(total);
    for (c, y) in s.y.chunks_exact(n).enumerate() {
        poll(cancel)?;
        let one = Samples { x: s.x.clone(), y: y.to_vec(), k: 1 }.omit_nan()?;
        let rule = match method {
            Method::Cubic if equally_spaced(&one.x) => Slopes::Convolution,
            Method::Cubic => Slopes::Spline,
            _ => rule,
        };
        let v = Pp::interpolate(&one, &rule, nan, cancel).and_then(|p| p.eval(xq, 0, o, cancel));
        out.extend(v.map_err(|e| if let Error::Overflow(_, i) = e { Error::Overflow(c, i) } else { e })?);
    }
    Ok(out)
}
