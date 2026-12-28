//! Least squares with bounds: minimise ||A x - b||_2 subject to l <= x <= u, with a KKT and duality certificate.
//! Lawson-Hanson / Stark-Parker active set method; see SPEC.md for the exact statement.

mod active;
mod certificate;
mod factor;
mod matrix;
mod dw;
mod num;

pub use matrix::Matrix;

use active::{End, Place, Run};
use dw::Dw;
use factor::{Core, Direct, Normal};
use matrix::{Scaled, MAX_ABS};
use num::{exponent, ldexp, length, EPS};

/// Called now and then; `true` stops the computation with `Error::Cancelled`.
pub type Cancel<'a> = Option<&'a dyn Fn() -> bool>;

fn poll(cancel: Cancel) -> Result<(), Error> {
    if cancel.is_some_and(|f| f()) {
        Err(Error::Cancelled)
    } else {
        Ok(())
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// Lengths that disagree.
    Dimension,
    /// NaN or infinity in A or b, or a NaN bound.
    NotFinite,
    /// l_j > u_j, l_j = +inf or u_j = -inf.
    Bounds(usize),
    /// Bad column pointers, a row index out of range or a duplicate entry.
    Sparse,
    /// More entries than a `usize` counts.
    TooLarge,
    /// Magnitudes outside the supported range, or a solution that overflows.
    Range,
    Cancelled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Dimension => write!(f, "the sizes of A, b, l and u disagree"),
            Error::NotFinite => write!(f, "A and b must be finite and the bounds not NaN"),
            Error::Bounds(j) => write!(f, "the bounds of variable {j} (counted from 0) admit no value"),
            Error::Sparse => write!(f, "invalid sparse matrix: column pointers, row index or duplicate entry"),
            Error::TooLarge => write!(f, "the problem is too large"),
            Error::Range => write!(f, "magnitudes outside the supported range"),
            Error::Cancelled => write!(f, "cancelled"),
        }
    }
}
impl std::error::Error for Error {}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    /// The KKT conditions hold at x to 10 max(m,n) eps ||a_j|| ||b||; the certificate (x, dual) passes, dual_ratio <= 1; and no sign is
    /// wrong beyond the rounding of `dual`, change <= 2^-80. This speaks of the value: beside heavy rows that contradict each other, or
    /// with columns dependent up to rounding, the minimiser may be far from x. Only `unique_shown` with `uncertainty` says that it isn't.
    Optimal,
    /// The first with ||b|| + sum_k ||a_k|| |x_k| in place of ||b||, and the certificate passes: x is the exact minimiser after a change
    /// of the data in their last digits, which SPEC.md states entry by entry. The minimiser of the data as given may be far from x.
    OptimalBackward,
    /// Neither, and no further progress is possible in floating point.
    Stalled,
    /// The caller's limit on changes was reached; x is feasible.
    Limit,
    /// The factorisation would be too large (`Options::max_storage`); x is feasible.
    Storage,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum State {
    Free,
    AtLower,
    AtUpper,
    /// l_j = u_j
    Fixed,
}

/// For which feasible points `Solution::lower_bound` is proved.
#[derive(Clone, Debug, PartialEq)]
pub enum Scope {
    Global,
    /// Those with |x_j| <= R for each listed (j, R).
    Within(Vec<(usize, f64)>),
}

#[derive(Clone, Debug)]
pub struct Solution {
    pub x: Vec<f64>,
    pub residual: Vec<f64>,
    pub residual_norm: f64,
    pub gradient: Vec<f64>,
    pub state: Vec<State>,
    pub status: Status,
    pub kkt_ratio: f64,
    pub kkt_ratio_backward: f64,
    /// The residual before x was rounded to doubles; 0 when the residual is only rounding in every row.
    pub dual: Vec<f64>,
    /// The dual vector is dual + dual_low: a second word, below the rounding of the first.
    pub dual_low: Vec<f64>,
    /// <= 1: residual and dual agree to rounding in every row, and change <= 2^-48. See SPEC.md.
    pub dual_ratio: f64,
    /// max_j (KKT violation of dual at j) / sum_i |a_ij dual_i|: relative changes of the entries of A of this size remove it.
    pub change: f64,
    /// Lower bound on the optimal value of ||Ax - b||^2 / 2.
    pub lower_bound: f64,
    pub bound_scope: Scope,
    /// ||residual||^2 / 2 - lower_bound
    pub gap: f64,
    /// The columns that decide are independent by a margin: there is one minimiser x*.
    pub unique_shown: bool,
    /// If `unique_shown`: |x_j - x*_j| is at most about this; else infinite. An estimate, 64 times the response to a rounding of the rows.
    pub uncertainty: Vec<f64>,
    pub iterations: usize,
    pub dropped: usize,
    pub diagonal_ratio: f64,
    pub normal_equations: bool,
}

#[derive(Clone, Copy, Default)]
pub struct Options<'a> {
    /// Largest number of variables freed; None: no limit.
    pub max_changes: Option<usize>,
    pub cancel: Cancel<'a>,
    /// Largest number of entries of the orthogonal factor, m times the number of free variables; None: no limit.
    pub max_storage: Option<usize>,
}

/// minimise ||A x - b|| subject to l <= x <= u
pub fn bvls(a: &Matrix, b: &[f64], l: &[f64], u: &[f64], opt: &Options) -> Result<Solution, Error> {
    Prepared::with(a, opt.cancel)?.solve(b, l, u, opt)
}

/// minimise ||A x - b|| subject to x >= 0
pub fn nnls(a: &Matrix, b: &[f64], opt: &Options) -> Result<Solution, Error> {
    let p = Prepared::with(a, opt.cancel)?;
    let n = p.a.n;
    p.solve(b, &vec![0.0; n], &vec![f64::INFINITY; n], opt)
}

/// A validated, scaled matrix, for several right-hand sides.
pub struct Prepared {
    a: Scaled,
}

/// The normal matrix A'A, for many right-hand sides with m much larger than n.
pub struct Gram<'a> {
    a: &'a Scaled,
    h: Vec<f64>,
}

impl Prepared {
    pub fn new(a: &Matrix) -> Result<Prepared, Error> {
        Prepared::with(a, None)
    }

    /// `new`, which asks `cancel` as it goes.
    pub fn with(a: &Matrix, cancel: Cancel) -> Result<Prepared, Error> {
        Ok(Prepared { a: Scaled::new(a, cancel)? })
    }

    pub fn solve(&self, b: &[f64], l: &[f64], u: &[f64], opt: &Options) -> Result<Solution, Error> {
        run(&self.a, None, b, l, u, opt)
    }

    /// Forms A'A: n^2 numbers, O(m n^2) operations.
    pub fn gram(&self, cancel: Cancel) -> Result<Gram<'_>, Error> {
        let (a, n) = (&self.a, self.a.n);
        let mut h = vec![0.0; n.checked_mul(n).ok_or(Error::TooLarge)?];
        let mut col = vec![0.0; a.m];
        for j in 0..n {
            poll(cancel)?;
            col.iter_mut().for_each(|v| *v = 0.0);
            a.col_axpy(j, 1.0, &mut col);
            for (i, t) in a.first_dots(j + 1, &col).into_iter().enumerate() {
                h[i + j * n] = t;
                h[j + i * n] = t;
            }
        }
        Ok(Gram { a, h })
    }
}

impl Gram<'_> {
    pub fn solve(&self, b: &[f64], l: &[f64], u: &[f64], opt: &Options) -> Result<Solution, Error> {
        run(self.a, Some(&self.h), b, l, u, opt)
    }
}

fn run(a: &Scaled, gram: Option<&[f64]>, b: &[f64], l: &[f64], u: &[f64], opt: &Options) -> Result<Solution, Error> {
    let (m, n) = (a.m, a.n);
    if b.len() != m || l.len() != n || u.len() != n {
        return Err(Error::Dimension);
    }
    if b.iter().any(|v| !v.is_finite()) || l.iter().chain(u).any(|v| v.is_nan()) {
        return Err(Error::NotFinite);
    }
    if let Some(j) = (0..n).find(|&j| l[j] > u[j] || l[j] == f64::INFINITY || u[j] == f64::NEG_INFINITY) {
        return Err(Error::Bounds(j));
    }
    // Start at the point of the box nearest 0, and scale so that b and its terms A x are at most of order 1.
    let start: Vec<f64> = l.iter().zip(u).map(|(&l, &u)| 0f64.max(l).min(u)).collect();
    let top = b.iter().fold(0.0f64, |t, v| t.max(v.abs()));
    if top > MAX_ABS {
        return Err(Error::Range);
    }
    let mut eb = if top > 0.0 { exponent(top) } else { i32::MIN };
    for j in 0..n {
        // (the product itself may underflow)
        if start[j] != 0.0 && a.norm[j] > 0.0 {
            eb = eb.max(exponent(start[j].abs()) + exponent(a.norm[j]) + a.exp[j]);
        }
    }
    if eb > 498 {
        return Err(Error::Range); // about 1e150
    }
    if eb == i32::MIN {
        eb = 0;
    }
    // (what underflows stays different from 0: the certificate treats a right side of 0 in its own way)
    let sb: Vec<f64> = b.iter().map(|&v| if v == 0.0 { v } else { v.signum() * ldexp(v, -eb).abs().max(5e-324) }).collect();
    let scale = |v: &[f64]| -> Vec<f64> { (0..n).map(|j| if a.norm[j] > 0.0 { ldexp(v[j], a.exp[j] - eb) } else { 0.0 }).collect() };
    let (lo, hi) = (scale(l), scale(u));
    let mut r = Run {
        a,
        b: &sb,
        lo: &lo,
        hi: &hi,
        bnorm: length(&sb),
        limit: opt.max_changes,
        x: scale(&start),
        low: vec![0.0; n],
        place: start.iter().zip(l.iter().zip(u)).map(|(x, (l, u))| if x == l { Place::Lower } else if x == u { Place::Upper } else { Place::Inside }).collect(),
        free: Vec::new(),
        freed: 0,
        dropped: 0,
        dual: None,
        kept: false,
    };
    let (mut direct, mut normal);
    let core: &mut dyn Core = match gram {
        None => {
            direct = Direct::new(a, &sb);
            direct.reserve(opt.max_storage);
            &mut direct
        }
        Some(h) => {
            normal = Normal::new(a, h, &sb);
            &mut normal
        }
    };
    let end = r.solve(core, opt.cancel)?;
    poll(opt.cancel)?;
    // Back to the caller's units; the bounds hold exactly there.
    let mut x = vec![0.0; n];
    for j in 0..n {
        x[j] = match r.place[j] {
            // The box is a point in the scaled units, though not in the caller's: the better end.
            _ if a.norm[j] > 0.0 && lo[j] == hi[j] && l[j] < u[j] => {
                let c = r.dual.as_ref().map_or(0.0, |w| a.col_dot_dd(j, w).0.to_f64());
                if c > 0.0 {
                    u[j]
                } else if c < 0.0 {
                    l[j]
                } else {
                    start[j]
                }
            }
            Place::Lower => l[j],
            Place::Upper => u[j],
            _ => ldexp(r.x[j], eb - a.exp[j]).max(l[j]).min(u[j]),
        };
        if !x[j].is_finite() {
            return Err(Error::Range);
        }
    }
    poll(opt.cancel)?;
    let mut s = certificate::certify(a, &sb, eb, x.clone(), l, u, r.bnorm, r.dual.clone(), opt.cancel)?;
    if s.dual_ratio > 1.0 && r.dual.is_some() {
        // Rounded to doubles, x may leave nothing but rounding in every row, which no digit of w could tell: then w = 0.
        let zero = vec![Dw::default(); m];
        let t = certificate::certify(a, &sb, eb, x, l, u, r.bnorm, Some(zero.clone()), opt.cancel)?;
        if t.dual_ratio <= 1.0 {
            (s, r.dual) = (t, Some(zero));
        }
    }
    if !(s.gap.is_finite() && s.residual_norm.is_finite() && s.gradient.iter().all(|g| g.is_finite())) {
        return Err(Error::Range);
    }
    s.iterations = r.freed;
    s.dropped = r.dropped;
    s.normal_equations = gram.is_some();
    s.diagonal_ratio = core.diagonal_ratio();
    s.status = match end {
        _ if s.dual_ratio <= 1.0 && s.change <= certificate::SIGNS && s.kkt_ratio <= 1.0 => Status::Optimal,
        _ if s.dual_ratio <= 1.0 && s.kkt_ratio_backward <= 1.0 => Status::OptimalBackward,
        End::Limit => Status::Limit,
        End::Storage => Status::Storage,
        End::Finished => Status::Stalled,
    };
    if matches!(s.status, Status::Optimal | Status::OptimalBackward) && s.change <= certificate::SIGNS {
        if let Some(near) = unique(a, &r, l, u, core, gram.is_some(), opt.cancel)? {
            let near: Vec<f64> = (0..n)
                .map(|j| {
                    // (x_j itself was rounded, below the normal range to a multiple of 5e-324)
                    let last = if near[j] > 0.0 { 5e-324 } else { 0.0 };
                    ldexp(near[j], eb - a.exp[j]) + EPS * s.x[j].abs() + last
                })
                .collect();
            if near.iter().all(|v| v.is_finite()) {
                (s.unique_shown, s.uncertainty) = (true, near);
            }
        }
    }
    Ok(s)
}

/// Signs that follow no pattern of the data: bits of multiples of an odd constant.
fn minus(i: usize, k: usize) -> bool {
    (i as u64 + 1).wrapping_mul(0x9E37_79B9_7F4A_7C15) >> (40 + 3 * k) & 1 == 1
}

/// Whether the data determine x, and to what accuracy (in scaled variables): see `Solution::unique_shown` and `uncertainty`.
fn unique(a: &Scaled, r: &Run, l: &[f64], u: &[f64], core: &mut dyn Core, normal: bool, cancel: Cancel) -> Result<Option<Vec<f64>>, Error> {
    let at = a.point(r.b, &r.x, &r.low, cancel)?;
    let w = r.dual.as_ref().unwrap_or(&at.r);
    let rows: Vec<f64> = at.t.iter().map(|t| certificate::ROW * t).collect(); // what the certificate leaves open
    let mut set = r.free.clone();
    let mut held = Vec::new(); // the other variables, and how far their gradient is from 0
    // The KKT violations of w, with their signs: the gradient that x would still follow.
    let (mut left, mut sizes) = (Vec::new(), Vec::new());
    for j in r.free.iter().copied().chain((0..a.n).filter(|&j| r.place[j] != Place::Free && l[j] < u[j])) {
        poll(cancel)?;
        let (c, own, terms) = a.col_dot_dd(j, w);
        let c = c.to_f64();
        if r.place[j] == Place::Free {
            left.push(c);
            sizes.push(terms);
            continue;
        }
        let wrong = match r.place[j] {
            Place::Lower => c,
            Place::Upper => -c,
            _ => c.abs(),
        };
        // Held at its bound by a gradient far from 0, also with w* in place of w, and whatever the rounding of the rows may do to w.
        let clear = -wrong - 1e-6 * terms - own - a.col_small(j, &rows, &rows).1;
        if clear > 0.0 {
            held.push((j, clear));
            continue;
        }
        if core.insert(j, &set) != factor::Insert::Done {
            return Ok(None);
        }
        set.push(j);
        left.push(if wrong > 0.0 { c } else { 0.0 });
        sizes.push(terms);
    }
    if w.iter().all(|w| w.hi == 0.0) {
        // (the residual is only rounding, and every column is in the set: what it would still move counts too)
        (left, sizes) = set.iter().map(|&j| a.col_dot_dd(j, &at.r)).map(|(c, _, terms)| (c.to_f64(), terms)).unzip();
    }
    let tri = core.triangle().clone();
    let k = set.len();
    // Independent by a margin: the last digits of R are rounding.
    if (0..k).any(|p| tri.col[p][p].abs() <= core.margin(p + 1) * a.norm[set[p]]) {
        return Ok(None);
    }
    // How far this would still move x, (R'R)^-1 v, and how far the rounding of v and of the rows could.
    // (And each alone, in case that a bound stops the others.)
    let quotient = |mut v: Vec<f64>| -> Vec<f64> {
        tri.solve_transposed(&mut v);
        tri.solve(&mut v);
        v
    };
    let mut step = quotient(left.clone());
    for (s, (c, &j)) in step.iter_mut().zip(left.iter().zip(&set)) {
        *s = s.abs().max(c.abs() / a.norm[j] / a.norm[j]);
    }
    let (mut blur, mut hazy) = (vec![0.0f64; k], vec![0.0f64; k]);
    // The rounding of p below, which heavy rows may bring into what light rows decide: A'e is known to eps |A|'|e|, and Q'e = R^-T A'e
    // to that, and without the normal equations also to eps ||e||.
    let grain: Vec<f64> = set.iter().map(|&j| EPS * a.col_small(j, &rows, &rows).1).collect();
    let direct = if normal { f64::INFINITY } else { EPS * length(&rows) };
    let (mut p, zero) = (Vec::new(), vec![0.0; a.m]);
    let spread = |v: &[f64]| {
        let mut x = vec![0.0; a.n];
        set.iter().zip(v).for_each(|(&j, v)| x[j] = *v);
        x
    };
    for turn in 0..6 {
        poll(cancel)?;
        let v: Vec<f64> = sizes.iter().enumerate().map(|(i, t)| if minus(i, turn) { -t } else { *t } * certificate::SIGNS).collect();
        let v = quotient(v);
        let mut g: Vec<f64> = grain.iter().enumerate().map(|(i, t)| if minus(i, turn) { -t } else { *t }).collect();
        tri.solve_transposed(&mut g);
        g.iter_mut().for_each(|g| *g = g.clamp(-direct, direct));
        tri.solve(&mut g);
        hazy.iter_mut().zip(&v).for_each(|(h, v)| *h = h.max(v.abs()));
        let e: Vec<f64> = rows.iter().enumerate().map(|(i, t)| if minus(i, turn) { -t } else { *t }).collect();
        core.note(&e, &a.transposed(&e));
        core.step(&set, &mut p);
        if !held.is_empty() {
            // The gradients of the variables at their bounds move with x and w: they must stay clear of 0.
            let (mut rest, mut moved) = (Vec::new(), Vec::new());
            a.residual(&e, &spread(&p), &mut rest);
            a.residual(&zero, &spread(&v), &mut moved);
            let (rest, moved) = (a.transposed(&rest), a.transposed(&moved));
            if held.iter().any(|&(j, clear)| !(64.0 * (rest[j].abs() + moved[j].abs()) < clear)) {
                return Ok(None);
            }
        }
        blur.iter_mut().zip(p.iter().zip(&g)).for_each(|(b, (p, g))| *b = b.max(p.abs() + g.abs()));
    }
    let top = set.iter().fold(0.0f64, |t, &j| t.max(r.x[j].abs() * a.norm[j]));
    let mut near = vec![0.0; a.n];
    for (i, &j) in set.iter().enumerate() {
        near[j] = 16.0 * step[i] + 64.0 * (blur[i] + hazy[i]);
        // (what the rows of column j ask for: a heavy row elsewhere says nothing about x_j)
        if !(near[j] <= 1e-3 * (r.x[j].abs() + a.asked(j, &at.t).min(top / a.norm[j]))) {
            return Ok(None);
        }
        near[j] = near[j].max(f64::MIN_POSITIVE);
    }
    Ok(Some(near))
}
