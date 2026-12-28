//! One axis: which points a query reads, with which weights, and the 1-D step itself.
use crate::{Error, Outside};

pub(crate) const W: usize = 6;

/// How the read numbers y_0.. become one.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Kind {
    /// y_0 (the only one read).
    One,
    /// 0, nothing is read.
    Zero,
    /// NaN, nothing is read.
    Void,
    /// The straight line, y_b + w_0 (y_other - y_b), b = 0 or 1 the nearer point. `true`: inside, the result is clamped.
    Line(usize, bool),
    /// y_b + sum over j != b of w_j (y_j - y_b); `true`: without the first y_b (derivatives).
    Sum(usize, bool),
    /// sum of w_j y_j, the term b last.
    Plain(usize),
    /// Value, slope, value, slope: y_b + w_o (y_o - y_b) + w_1 y_1 + w_3 y_3, b = 0 or 2, o the other one; `true` as above.
    Hermite(usize, bool),
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct Stencil {
    pub at: usize,
    pub width: usize,
    pub kind: Kind,
    pub w: [f64; W],
}

impl Stencil {
    pub fn one(at: usize) -> Stencil {
        Stencil { at, width: 1, kind: Kind::One, w: [0.0; W] }
    }
    pub const ZERO: Stencil = Stencil { at: 0, width: 0, kind: Kind::Zero, w: [0.0; W] };
    pub const VOID: Stencil = Stencil { at: 0, width: 0, kind: Kind::Void, w: [0.0; W] };

    /// The 1-D step on L data sets at once. This is the only place where results are computed.
    #[inline(always)]
    pub fn mix<const L: usize>(&self, y: &[[f64; L]; W]) -> [f64; L] {
        let w = &self.w;
        let mut o = [0.0; L];
        match self.kind {
            Kind::One => o = y[0],
            Kind::Zero => {}
            Kind::Void => o = [f64::NAN; L],
            Kind::Line(b, inside) => {
                let (p, q) = if b == 0 { (&y[0], &y[1]) } else { (&y[1], &y[0]) };
                for l in 0..L {
                    o[l] = line(p[l], q[l], w[0], inside);
                }
            }
            Kind::Sum(b, bare) => {
                for j in 0..self.width {
                    if j != b {
                        for l in 0..L {
                            o[l] += w[j] * (y[j][l] - y[b][l]);
                        }
                    }
                }
                if !bare {
                    for l in 0..L {
                        o[l] += y[b][l];
                    }
                }
            }
            Kind::Plain(b) => {
                for j in (0..self.width).filter(|&j| j != b).chain([b]) {
                    for l in 0..L {
                        o[l] += w[j] * y[j][l];
                    }
                }
            }
            Kind::Hermite(b, bare) => {
                let (p, q, v) = if b == 0 { (&y[0], &y[2], w[2]) } else { (&y[2], &y[0], w[0]) };
                for l in 0..L {
                    o[l] = v * (q[l] - p[l]) + (w[1] * y[1][l] + w[3] * y[3][l]);
                    if !bare {
                        o[l] += p[l];
                    }
                }
            }
        }
        o
    }
}

/// a + t (b - a). `inside`: 0 < t < 1.
#[inline(always)]
fn line(a: f64, b: f64, t: f64, inside: bool) -> f64 {
    let d = b - a;
    if !inside {
        // (t can be infinite)
        return if d == 0.0 { a } else { a + d * t };
    }
    let v = a + d * t;
    if !d.is_finite() {
        return far(a, b, t);
    }
    let (lo, hi) = if a <= b { (a, b) } else { (b, a) };
    // (comparisons, so that a NaN stays)
    if v < lo { lo } else if v > hi { hi } else { v }
}

/// The same when b - a isn't finite.
#[cold]
fn far(a: f64, b: f64, t: f64) -> f64 {
    // (the weight isn't 0, though it can underflow: 0 inf would be NaN)
    let t = t.max(f64::from_bits(1));
    if a == b { a } else { a * (1.0 - t) + b * t }
}

/// The piece of q in x (n >= 2): x[i] <= q < x[i+1], or the first or last one. q isn't NaN.
#[inline]
pub(crate) fn locate(x: &[f64], q: f64, hint: usize, per: f64) -> usize {
    let last = x.len() - 2;
    if hint <= last && x[hint] <= q && q < x[hint + 1] {
        return hint;
    }
    // Where it would be with equal steps (a cast from a float saturates, NaN gives 0)
    let g = (((q - x[0]) * per) as usize).min(last);
    if x[g] <= q {
        if q < x[g + 1] || g == last {
            return g;
        }
        if g + 1 == last || q < x[g + 2] {
            return g + 1;
        }
    }
    let mut lo = 0;
    let mut size = last + 1;
    while size > 1 {
        let half = size / 2;
        lo += half * (x[lo + half] <= q) as usize;
        size -= half;
    }
    lo
}

/// (q - a) / h, also when q - a overflows.
#[inline]
pub(crate) fn fraction(q: f64, a: f64, h: f64) -> f64 {
    let d = q - a;
    if d.is_finite() { d / h } else { (0.5 * q - 0.5 * a) / (0.5 * h) }
}

/// What becomes of one coordinate.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Place {
    /// Use this coordinate; `true`: it was moved to the end.
    At(f64, bool),
    Nan,
    Fill(f64),
    Refused,
}

/// q against [lo, hi]. `limits`: an infinite coordinate can be extrapolated.
#[inline]
pub(crate) fn place(q: f64, lo: f64, hi: f64, o: Outside, limits: bool) -> Place {
    if q >= lo && q <= hi {
        return Place::At(q, false);
    }
    match o {
        Outside::Error => Place::Refused,
        _ if q.is_nan() => Place::Nan,
        Outside::Nan => Place::Fill(f64::NAN),
        Outside::Constant(v) => Place::Fill(v),
        Outside::Clamp => Place::At(if q < lo { lo } else { hi }, true),
        Outside::Extrapolate => if q.is_infinite() && !limits { Place::Nan } else { Place::At(q, false) },
    }
}

/// One mode for each axis.
pub(crate) fn modes(outside: &[Outside], d: usize) -> Result<Vec<Outside>, Error> {
    match outside {
        [o] => Ok(vec![*o; d]),
        _ if outside.len() == d => Ok(outside.to_vec()),
        _ => Err(Error::Length),
    }
}

/// The cubic Hermite weights for (value, slope, value, slope) on a piece of width h at t = 1 - u: the nu-th derivative.
pub(crate) fn hermite(t: f64, u: f64, h: f64, nu: usize) -> [f64; W] {
    let (y, a, b) = match nu {
        0 => (t * t * (1.0 + 2.0 * u), h * (t * u * u), -h * (t * t * u)),
        1 => (6.0 * t * u / h, u * (u - 2.0 * t), t * (t - 2.0 * u)),
        2 => (6.0 * (u - t) / h / h, 2.0 * (t - 2.0 * u) / h, 2.0 * (2.0 * t - u) / h),
        3 => (-12.0 / h / h / h, 6.0 / h / h, 6.0 / h / h),
        _ => (0.0, 0.0, 0.0),
    };
    let x = if nu == 0 { u * u * (1.0 + 2.0 * t) } else { -y };
    [x, a, y, b, 0.0, 0.0]
}
