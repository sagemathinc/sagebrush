//! The driver: equalities by QR, the dual method on the triangular factor, then the primal active-set method, which
//! finishes from the dual method's point and working set in the scaled variables themselves.

use crate::exact::Span;
use crate::dual::{self, End, Row};
use crate::la::{axpy, dot, fro_upper, norm, product, qr_pivoted, uinverse, usolve, utsolve, Qr, M};
use crate::certify::{activity, along, certificate, combination, faint, gap_share, image_of, left_over, pair, ratios, Ground};
use crate::prep::{by, shift, times as by_rows, Scaled};
use crate::{every, poll, Active, Cancel, Error, Ratios, Reason, Unique, TOL};
use std::cell::RefCell;

/// Rank tolerance of the uniqueness statement and of the dependence of equalities.
pub const RANK_TOL: f64 = 1e-10;
/// What a row may be broken by inside the methods, relative to the sum of the sizes of its terms and its side.
const OWN_TOL: f64 = 2e-15;
/// Rank tolerance of the least squares steps.
const STEP_TOL: f64 = 1e-15;
/// Pivots of the factor of A below this share of its size are too near its rounding to judge the excess by.
const GAUGE_TOL: f64 = 1e-12;

/// Multipliers of the scaled problem.
#[derive(Clone)]
pub struct Mult {
    pub m: Vec<f64>,
    pub v: Vec<f64>,
    pub lower: Vec<f64>,
    pub upper: Vec<f64>,
}

impl Mult {
    pub fn zeros(s: &Scaled) -> Mult {
        Mult { m: vec![0.0; s.f.len()], v: vec![0.0; s.h.len()], lower: vec![0.0; s.p], upper: vec![0.0; s.p] }
    }
    pub fn slot(&mut self, a: Active) -> &mut f64 {
        match a {
            Active::Row(i) => &mut self.v[i],
            Active::Lower(j) => &mut self.lower[j],
            Active::Upper(j) => &mut self.upper[j],
        }
    }
}

pub enum Found {
    Point { z: Vec<f64>, y: Mult, active: Vec<Active>, capped: bool, ratios: Ratios, excess: f64, work: Option<Box<Work>> },
    /// The multipliers, and what makes them a proof.
    Infeasible(Mult, Ground),
    Nothing(Reason),
}

pub struct Outcome {
    pub found: Found,
    pub changes: usize,
    pub unique: Unique,
    pub dependent: Vec<usize>,
    /// Rank of E.
    pub erank: usize,
    /// The independent rows of E on the variables that aren't fixed.
    pub indep: Vec<usize>,
    /// A contradiction so small that a point is looked for first: the answer if none passes as optimal.
    pub small: Option<Found>,
}

/// Directions d with N d = 0, N the working rows, that A shortens to rounding or below but not to 0, as sums hi + lo
/// computed in doubled precision, with a pivoted QR of what A makes of them; and the factor of A on the other
/// directions. The factor made by the method knows nothing about them: a pivot of 1e-17 there is noise.
struct Thin {
    main: Qr,
    perm: Vec<usize>,
    rank: usize,
    hi: M,
    lo: M,
    f: Qr,
    order: Vec<usize>,
    thin: usize,
}

enum Look {
    Nothing,
    Thin(Box<Thin>),
    /// |t| is at least this, which is too much.
    Far(f64),
}

/// How many of the first `rank` pivots are above [`GAUGE_TOL`].
fn sound(f: &Qr, rank: usize, size: f64) -> usize {
    (0..rank).find(|&j| f.a.at(j, j).abs() <= GAUGE_TOL * size).unwrap_or(rank)
}

/// y := (R11^-T y1, y2 - R12' R11^-T y1), R11 the leading triangle of size `rank`; returns the norm of the first part.
fn lead(f: &Qr, rank: usize, y: &mut [f64]) -> f64 {
    utsolve(&f.a, rank, y);
    let (y1, rest) = y.split_at_mut(rank);
    rest.iter_mut().enumerate().for_each(|(k, r)| *r -= dot(&f.a.col(rank + k)[..rank], y1));
    norm(y1)
}

/// Where a variable stands.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum At {
    Free,
    Lower,
    Upper,
    Fixed,
}

/// The equalities, solved: z = z0 + T y with y free.
pub struct Null {
    /// the variables not fixed by l = u
    pub free: Vec<usize>,
    pub indep: Vec<usize>,
    pub dependent: Vec<usize>,
    pub z0: Vec<f64>,
    /// p x q with orthonormal columns
    pub t: M,
    qr: Qr,
}

impl Null {
    /// Multipliers m on the independent rows with (E'm)_free nearest to g_free.
    fn fit(&self, g: &[f64], cancel: Cancel) -> Result<Vec<f64>, Error> {
        let mut v: Vec<f64> = self.free.iter().map(|&j| g[j]).collect();
        self.qr.tvec(&mut v, cancel)?;
        v.truncate(self.indep.len());
        usolve(&self.qr.a, self.indep.len(), &mut v);
        Ok(v)
    }
}

/// Columns `idx` of m, rows `rows`.
fn pick(m: &M, rows: &[usize], idx: &[usize]) -> M {
    let mut o = M::zeros(rows.len(), idx.len());
    for (k, &j) in idx.iter().enumerate() {
        let src = m.col(j);
        for (o, &i) in o.col_mut(k).iter_mut().zip(rows) {
            *o = src[i];
        }
    }
    o
}

/// The equalities restricted to `free`, the other variables at the values in `z0`.
pub fn equalities(s: &Scaled, free: Vec<usize>, mut z0: Vec<f64>, cancel: Cancel) -> Result<Null, Error> {
    let me = s.f.len();
    let (nf, all) = (free.len(), (0..me).collect::<Vec<_>>());
    let mut ef = pick(&s.et, &free, &all);
    // Rows that lose nearly all of their length with the fixed variables count as zero there.
    for i in 0..me {
        if norm(ef.col(i)) <= RANK_TOL * norm(s.et.col(i)) {
            ef.col_mut(i).fill(0.0);
        }
    }
    let (qr, perm, rank) = qr_pivoted(ef, RANK_TOL, cancel)?;
    let qr = qr.blocked(cancel)?;
    let indep = perm[..rank].to_vec();
    let mut dependent = perm[rank..].to_vec();
    dependent.sort_unstable();
    let mut rhs: Vec<f64> = indep.iter().map(|&i| s.f[i] - dot(s.et.col(i), &z0)).collect();
    utsolve(&qr.a, rank, &mut rhs);
    rhs.resize(nf, 0.0);
    qr.vec(&mut rhs, cancel)?;
    for (&j, v) in free.iter().zip(&rhs) {
        z0[j] = *v;
    }
    let mut tf = M::zeros(nf, nf - rank);
    for k in 0..nf - rank {
        tf.col_mut(k)[rank + k] = 1.0;
    }
    qr.apply(&mut tf, cancel)?;
    let mut t = M::zeros(s.p, nf - rank);
    for k in 0..nf - rank {
        for (i, &j) in free.iter().enumerate() {
            t.d[k * s.p + j] = tf.at(i, k);
        }
    }
    Ok(Null { free, indep, dependent, z0, t, qr })
}

/// The largest column norm of the scaled A: what the ranks of A T are measured by. (A T itself can be all rounding.)
pub fn size(s: &Scaled) -> f64 {
    (0..s.p).map(|j| norm(s.r.col(j))).fold(0.0, f64::max)
}

/// The factor of A T: R0 (q x q, invertible) with a permutation, and whether A T has full column rank.
struct Tri {
    /// R0^-1
    inv: M,
    c1: Vec<f64>,
    full: bool,
}

fn triangle(at: M, rhs: &[f64], size: f64, cancel: Cancel) -> Result<Tri, Error> {
    let q = at.c;
    let f = Qr::new(at, cancel)?;
    let mut c = rhs.to_vec();
    f.tvec(&mut c, cancel)?;
    c.truncate(f.k());
    let r = f.r();
    drop(f);
    // |R^-1|_F <= 1e7 / size bounds the least singular value, so every pivot of a pivoted QR, by 1e-7 size: full rank.
    if r.r >= q && (0..q).all(|j| r.at(j, j) != 0.0) {
        let inv = uinverse(&r, q, cancel)?;
        if size * fro_upper(&inv, q) <= 1e7 {
            return Ok(Tri { inv, c1: c, full: true });
        }
    }
    let piv = qr_pivoted(r.clone(), STEP_TOL * size, cancel)?;
    let full = piv.2 == q && (0..q).all(|j| piv.0.a.at(j, j).abs() > RANK_TOL * size);
    drop(piv);
    // Too ill-conditioned for the dual method: a ridge of 1e-6 of the size of A T is added to its problem only; the
    // primal method then works on the problem as given.
    let ridge = if size > 0.0 { 1e-6 * size } else { 1.0 };
    let k = r.r;
    let mut st = M::zeros(k + q, q);
    for j in 0..q {
        st.col_mut(j)[..k].copy_from_slice(r.col(j));
        st.col_mut(j)[k + j] = ridge;
    }
    c.resize(k + q, 0.0);
    let f = Qr::new(st, cancel)?;
    f.tvec(&mut c, cancel)?;
    c.truncate(q);
    Ok(Tri { inv: uinverse(&f.r(), q, cancel)?, c1: c, full })
}

/// A working set with its factors.
pub struct Work {
    at: Vec<At>,
    rows: Vec<usize>,
    free: Vec<usize>,
    /// QR of the working rows (independent rows of E, then `rows`) on the free variables.
    n: Qr,
    /// The free columns of R times the null-space basis, factored: Q2 [R11 R12] P', and the QR of [R11 R12]' when
    /// the rank is less than the number of columns.
    az: Option<(Qr, Vec<usize>, usize, Option<Qr>)>,
    /// Made when first asked for (inside: None if A has no hidden directions here). It can hold twice the memory of A, so it
    /// goes as soon as a smaller working set takes over.
    thin: RefCell<Option<Option<Thin>>>,
}

impl Work {
    /// A dual point near the multipliers y at a point with the gradient `grad` (hi + lo): vectors t and v, v >= 0 for
    /// inequalities, with grad = A't + E'm + G'v + lower - upper. Then the excess of the objective is at most |t|^2 / 2 plus
    /// the products multiplier x slack (SPEC.md, "The excess"). Returned: |t|, the multipliers, and the smaller working
    /// set they belong to if constraints had to go because their multiplier wasn't positive. |t| is infinite if none was found.
    /// Where |t| turns out to be above `enough`, what is returned may be any lower bound of it that is above too.
    pub fn dual_point(&self, s: &Scaled, indep: &[usize], y: &Mult, grad: &[(f64, f64)], enough: f64, cancel: Cancel) -> Result<(f64, Mult, Option<Work>), Error> {
        let mut y = y.clone();
        let mut smaller: Option<Work> = None;
        for _ in 0..30 {
            let w = smaller.as_ref().unwrap_or(self);
            // nothing may rest on a constraint outside the set
            let mut kept = Mult::zeros(s);
            indep.iter().for_each(|&i| kept.m[i] = y.m[i]);
            w.rows.iter().for_each(|&i| kept.v[i] = y.v[i]);
            for j in 0..s.p {
                match w.at[j] {
                    At::Free => {}
                    At::Lower => kept.lower[j] = y.lower[j],
                    At::Upper => kept.upper[j] = y.upper[j],
                    At::Fixed => (kept.lower[j], kept.upper[j]) = (y.lower[j], y.upper[j]),
                }
            }
            y = kept;
            let (mut t, mut noise) = (0.0, 0.0);
            // W^(1/2) t, kept only where thin directions make it matter to the last digit
            let mut tau: Vec<f64> = Vec::new();
            // the later passes see what rounding left of the first
            for pass in 0..3 {
                if pass == 2 && tau.is_empty() {
                    break;
                }
                let (len, more, d) = w.split(s, indep, left_over(s, grad, &tau, &y, cancel)?, (grad, enough), cancel)?;
                let Some(d) = d.filter(|_| len.is_finite()) else {
                    y.v.iter_mut().chain(&mut y.lower).chain(&mut y.upper).for_each(|v| *v = v.max(0.0));
                    return Ok((len, y, smaller));
                };
                t = len;
                if !more.is_empty() {
                    tau.resize(more.len(), 0.0);
                    tau.iter_mut().zip(&more).for_each(|(t, m)| *t += m);
                    let mut over = tau.clone();
                    over.iter_mut().zip(&s.mant).for_each(|(t, m)| *t /= m);
                    t = norm(&over);
                }
                let most = d.m.iter().chain(&d.v).chain(&d.lower).chain(&d.upper).fold(0.0f64, |m, x| m.max(x.abs()));
                noise = 1e-14 * most + 4.0 * f64::EPSILON * t;
                for (y, d) in [(&mut y.m, &d.m), (&mut y.v, &d.v), (&mut y.lower, &d.lower), (&mut y.upper, &d.upper)] {
                    y.iter_mut().zip(d).for_each(|(y, d)| *y += d);
                }
            }
            for j in (0..s.p).filter(|&j| w.at[j] == At::Fixed) {
                let v = y.lower[j] - y.upper[j];
                (y.lower[j], y.upper[j]) = (v.max(0.0), (-v).max(0.0));
            }
            // A multiplier that isn't clearly positive says that the constraint may be left: then the bound must do without.
            let gone = |v: f64| v < 0.0 || (v <= noise && noise > 0.0);
            let (mut at, mut rows) = (w.at.clone(), w.rows.clone());
            rows.retain(|&i| !gone(y.v[i]));
            let mut same = rows.len() == w.rows.len();
            w.rows.iter().for_each(|&i| if gone(y.v[i]) { y.v[i] = 0.0 });
            for j in 0..s.p {
                let v = match at[j] {
                    At::Lower => &mut y.lower[j],
                    At::Upper => &mut y.upper[j],
                    _ => continue,
                };
                if gone(*v) {
                    (*v, at[j], same) = (0.0, At::Free, false);
                }
            }
            if same {
                return Ok((t, y, smaller));
            }
            match factor(s, s, indep, at, rows, cancel)? {
                Made::Ok(next) => {
                    w.thin.replace(None);
                    smaller = Some(next);
                }
                Made::Dependent(_) => break,
            }
        }
        y.v.iter_mut().chain(&mut y.lower).chain(&mut y.upper).for_each(|v| *v = v.max(0.0));
        Ok((f64::INFINITY, y, smaller))
    }

    /// g = A't + (a combination of the working rows and bounds): |t|, the shortest there is, and the combination. As g is
    /// such a sum in exact arithmetic, nothing is left over when every direction that A doesn't map to 0 is seen; if
    /// some are too thin even for doubled precision, |t| is infinite. No combination where only a bound of |t| was found. Second, where there are thin directions: W^(1/2) t.
    fn split(&self, s: &Scaled, indep: &[usize], mut g: Vec<f64>, (grad, enough): (&[(f64, f64)], f64), cancel: Cancel) -> Result<(f64, Vec<f64>, Option<Mult>), Error> {
        let ke = indep.len();
        let k = ke + self.rows.len();
        let normal = |i: usize| if i < ke { s.et.col(indep[i]) } else { s.gt.col(self.rows[i - ke]) };
        let (mut len, mut tau) = (0.0, Vec::new());
        if let Some((f, perm, rank, _)) = &self.az {
            let mut l: Vec<f64> = self.free.iter().map(|&j| g[j]).collect();
            self.n.tvec(&mut l, cancel)?;
            let q = perm.len();
            let rank = sound(f, *rank, size(s));
            if rank < q.min(s.b.len()) && self.thin.borrow().is_none() {
                let mut a: Vec<f64> = perm.iter().map(|&j| l[k + j]).collect();
                if lead(f, rank, &mut a) <= enough {
                    match self.look(s, indep, rank, (grad, enough), cancel)? {
                        Look::Far(t) => return Ok((t, tau, None)),
                        Look::Thin(t) => drop(self.thin.replace(Some(Some(*t)))),
                        Look::Nothing => drop(self.thin.replace(Some(None))),
                    }
                }
            }
            match &*self.thin.borrow() {
                None | Some(None) => {
                    let mut a: Vec<f64> = perm.iter().map(|&j| l[k + j]).collect();
                    len = lead(f, rank, &mut a);
                    // A't itself, not by way of a step d with A d = t: that can be large, and A'A d would be lost in rounding
                    a.truncate(rank);
                    a.resize(f.a.r, 0.0);
                    f.vec(&mut a, cancel)?;
                    g.iter_mut().zip(s.r.tmul(&a, cancel)?).for_each(|(g, x)| *g -= x);
                }
                Some(Some(h)) => {
                    let mut a: Vec<f64> = h.perm.iter().map(|&j| l[k + j]).collect();
                    let first = lead(&h.main, h.rank, &mut a);
                    a.truncate(h.rank);
                    a.resize(s.b.len(), 0.0);
                    h.main.vec(&mut a, cancel)?;
                    let mut b: Vec<f64> = h.order.iter().map(|&k| dot(h.hi.col(k), &g) + dot(h.lo.col(k), &g)).collect();
                    len = first.hypot(lead(&h.f, h.thin, &mut b));
                    b.truncate(h.thin);
                    b.resize(s.b.len(), 0.0);
                    h.f.vec(&mut b, cancel)?;
                    a.iter_mut().zip(&b).for_each(|(a, b)| *a += b);
                    tau = by(a, &s.mant);
                    g.iter_mut().zip(s.a.tmul(&tau, cancel)?).for_each(|(g, x)| *g -= x);
                    if h.rank + h.thin < q.min(s.b.len()) && self.hidden(s, indep, h.rank + h.thin, cancel)? {
                        len = f64::INFINITY;
                    }
                }
            }
        }
        let mut d = Mult::zeros(s);
        for _ in 0..2 {
            let mut l: Vec<f64> = self.free.iter().map(|&j| g[j]).collect();
            self.n.tvec(&mut l, cancel)?;
            l.truncate(k);
            usolve(&self.n.a, k, &mut l);
            for (i, &t) in l.iter().enumerate() {
                axpy(-t, normal(i), &mut g);
                if i < ke {
                    d.m[indep[i]] += t;
                } else {
                    d.v[self.rows[i - ke]] += t;
                }
            }
        }
        for j in 0..s.p {
            match self.at[j] {
                At::Free => {}
                At::Lower | At::Fixed => d.lower[j] = g[j],
                At::Upper => d.upper[j] = -g[j],
            }
        }
        Ok((len, tau, Some(d)))
    }

    fn hidden(&self, s: &Scaled, indep: &[usize], rank: usize, cancel: Cancel) -> Result<bool, Error> {
        above(s, indep, &self.rows, &self.free, rank, cancel)
    }

    /// The directions that a factor with `rank` sound pivots doesn't see. For each one, d, |t| >= |grad'd| / |A d|.
    fn look(&self, s: &Scaled, indep: &[usize], rank: usize, (grad, enough): (&[(f64, f64)], f64), cancel: Cancel) -> Result<Look, Error> {
        if !self.hidden(s, indep, rank, cancel)? {
            return Ok(Look::Nothing);
        }
        let ke = indep.len();
        let (n, k, nf) = (s.b.len(), ke + self.rows.len(), self.free.len());
        let q = nf - k;
        let embed = |v: &[f64]| {
            let mut d = vec![0.0; s.p];
            self.free.iter().zip(v).for_each(|(&j, v)| d[j] = *v);
            d
        };
        let mut tf = M::zeros(nf, q);
        (0..q).for_each(|j| tf.col_mut(j)[k + j] = 1.0);
        self.n.apply(&mut tf, cancel)?;
        let mut t = M::zeros(s.p, q);
        (0..q).for_each(|j| t.col_mut(j).copy_from_slice(&embed(tf.col(j))));
        // the factor again, from A itself: its Q is needed
        let at = by_rows(product(&s.a, &t, cancel)?, &s.mant);
        let (f, perm, rank) = qr_pivoted(at, GAUGE_TOL * size(s), cancel)?;
        let m = q - rank;
        let (mut hi, mut lo, mut im) = (M::zeros(s.p, m), M::zeros(s.p, m), M::zeros(n, m));
        for c in 0..m {
            poll(cancel)?;
            let mut a = f.a.col(rank + c)[..rank].to_vec();
            usolve(&f.a, rank, &mut a);
            let mut y = vec![0.0; q];
            perm.iter().zip(&a).for_each(|(&j, a)| y[j] = -a);
            y[perm[rank + c]] = 1.0;
            let mut d = t.mul(&y);
            let len = norm(&d);
            d.iter_mut().for_each(|x| *x /= len);
            let mut e = vec![0.0; s.p];
            let (mut best, mut image) = (f64::INFINITY, Vec::new());
            // iterative refinement of "least |A d| with N d = 0"
            for _ in 0..8 {
                let r = by(image_of(s, &d, &e, cancel)?, &s.mant);
                let mut side: Vec<f64> = (0..k).map(|i| -pair(if i < ke { s.et.col(indep[i]) } else { s.gt.col(self.rows[i - ke]) }, &d, &e)).collect();
                let now = norm(&r).max(norm(&side));
                if now >= 0.5 * best {
                    if now < best {
                        image = r;
                    }
                    break;
                }
                best = now;
                // the shortest solution of N step = side
                utsolve(&self.n.a, k, &mut side);
                side.resize(nf, 0.0);
                self.n.vec(&mut side, cancel)?;
                let mut step = embed(&side);
                let mut v = r.clone();
                image = r;
                v.iter_mut().zip(by(s.a.image(&step, cancel)?, &s.mant)).for_each(|(v, x)| *v = -(*v + x));
                f.tvec(&mut v, cancel)?;
                v.truncate(rank);
                usolve(&f.a, rank, &mut v);
                perm.iter().zip(&v).for_each(|(&j, v)| axpy(*v, t.col(j), &mut step));
                for ((d, e), x) in d.iter_mut().zip(&mut e).zip(&step) {
                    let y = *e + x;
                    let t = *d + y;
                    (*d, *e) = (t, y - (t - *d));
                }
            }
            // columns of length 1, so that the pivoting compares directions, not sizes
            let len = norm(&image);
            let unit = if len > NOTHING { 1.0 / len } else { 0.0 };
            let least = along(grad, &d, &e).abs() * unit;
            if least > enough {
                return Ok(Look::Far(least));
            }
            im.col_mut(c).iter_mut().zip(&image).for_each(|(o, x)| *o = x * unit);
            hi.col_mut(c).iter_mut().zip(&d).for_each(|(o, x)| *o = x * unit);
            lo.col_mut(c).iter_mut().zip(&e).for_each(|(o, x)| *o = x * unit);
        }
        let (g, order, thin) = qr_pivoted(im, 1e-10, cancel)?;
        Ok(Look::Thin(Box::new(Thin { main: f, perm, rank, hi, lo, f: g, order, thin })))
    }
}

/// Does A, on the directions that the rows `indep` of E and `rows` of G map to 0 (the variables that aren't free at 0), have
/// a rank above `rank`? Without rounding, from the data `s`.
fn above(s: &Scaled, indep: &[usize], rows: &[usize], free: &[usize], rank: usize, cancel: Cancel) -> Result<bool, Error> {
    const ROWS: usize = 256;
    let nf = free.len();
    let mut span = Span::new(nf);
    for (m, idx) in [(&s.et, indep), (&s.gt, rows)] {
        for &i in idx {
            span.add(&free.iter().map(|&j| m.at(j, i)).collect::<Vec<_>>(), cancel)?;
        }
    }
    // (the working rows are independent: that was judged at 1e-11 already)
    let most = span.rank() + rank;
    let n = s.b.len();
    let mut block = vec![0.0; ROWS * nf];
    for i0 in (0..n).step_by(ROWS) {
        poll(cancel)?;
        let i1 = (i0 + ROWS).min(n);
        for (c, &j) in free.iter().enumerate() {
            s.a.col(j)[i0..i1].iter().enumerate().for_each(|(i, x)| block[i * nf + c] = *x);
        }
        for row in block.chunks_exact(nf).take(i1 - i0) {
            span.add(row, cancel)?;
            if span.rank() > most {
                return Ok(true);
            }
        }
    }
    Ok(false)
}

/// Below this |A d| / |d| (scaled) the image of d is lost even in doubled precision.
const NOTHING: f64 = 1e-24;

pub enum Made {
    Ok(Work),
    /// The k-th working row depends on the others.
    Dependent(usize),
}

struct Step {
    dz: Vec<f64>,
    y: Mult,
}

struct Primal<'a> {
    s: &'a Scaled,
    given: &'a Scaled,
    null: &'a Null,
    /// Allow every row an error in proportion to the whole solution, not only to the row's own terms.
    coarse: bool,
    cancel: Cancel<'a>,
}

/// The factors of a working set. `given`: the problem with the data A themselves, which `s` may lack.
pub fn factor(s: &Scaled, given: &Scaled, indep: &[usize], at: Vec<At>, rows: Vec<usize>, cancel: Cancel) -> Result<Made, Error> {
    let free: Vec<usize> = (0..s.p).filter(|&j| at[j] == At::Free).collect();
    let ke = indep.len();
    let k = ke + rows.len();
    let nf = free.len();
    let mut nt = M::zeros(nf, k);
    let (e, g) = (pick(&s.et, &free, indep), pick(&s.gt, &free, &rows));
    nt.d[..ke * nf].copy_from_slice(&e.d);
    nt.d[ke * nf..].copy_from_slice(&g.d);
    drop((e, g));
    if k > nf {
        return Ok(Made::Dependent(k - 1));
    }
    let n = Qr::with_blocks(nt, cancel)?;
    if let Some(i) = (0..k).find(|&i| n.a.at(i, i).abs() <= 1e-11) {
        return Ok(Made::Dependent(i));
    }
    let az = if nf > k && s.r.r > 0 {
        let mut af = s.r.cols(&free).t();
        n.apply_t(&mut af, cancel)?;
        let mut low = M::zeros(nf - k, af.c);
        for j in 0..af.c {
            low.col_mut(j).copy_from_slice(&af.col(j)[k..]);
        }
        let more = |rank: usize| above(given, indep, &rows, &free, rank, cancel);
        Some(factor_az(s, low.t(), &more, cancel)?)
    } else {
        None
    };
    Ok(Made::Ok(Work { at, rows, free, n, az, thin: RefCell::new(None) }))
}

/// `more(k)`: is the rank above k, without rounding?
#[allow(clippy::type_complexity)]
fn factor_az(s: &Scaled, az: M, more: &dyn Fn(usize) -> Result<bool, Error>, cancel: Cancel) -> Result<(Qr, Vec<usize>, usize, Option<Qr>), Error> {
    let q = az.c;
    if az.r >= q {
        let f = Qr::new(az.clone(), cancel)?;
        if (0..q).all(|j| f.a.at(j, j) != 0.0) {
            if size(s) * fro_upper(&uinverse(&f.a, q, cancel)?, q) <= 1e7 {
                return Ok((f, (0..q).collect(), q, None));
            }
        }
    }
    let (f, perm, mut rank) = qr_pivoted(az, STEP_TOL * size(s), cancel)?;
    // Small pivots are the rounding of the factor where the exact rank is that of the others (dummies with a constant): a
    // step along them would go to a point of size 1e15.
    let clear = sound(&f, rank, size(s));
    if clear < rank && !more(clear)? {
        rank = clear;
    }
    let cod = if rank < q {
        let mut rt = M::zeros(q, rank);
        for i in 0..rank {
            for j in i..q {
                rt.d[i * q + j] = f.a.at(i, j);
            }
        }
        Some(Qr::new(rt, cancel)?)
    } else {
        None
    };
    Ok((f, perm, rank, cod))
}

impl Primal<'_> {
    /// From z (whose non-free variables sit at their bounds): the step to the minimiser on the working set, of least
    /// length along the null space of A, and the multipliers there.
    fn step(&self, wk: &Work, z: &[f64]) -> Result<Step, Error> {
        let (s, cancel) = (self.s, self.cancel);
        let ke = self.null.indep.len();
        let k = ke + wk.rows.len();
        let (nf, q) = (wk.free.len(), wk.free.len() - k);
        let normal = |i: usize| if i < ke { (s.et.col(self.null.indep[i]), s.f[self.null.indep[i]]) } else { (s.gt.col(wk.rows[i - ke]), s.h[wk.rows[i - ke]]) };
        let mut d: Vec<f64> = (0..k).map(|i| normal(i)).map(|(c, h)| h - dot(c, z)).collect();
        utsolve(&wk.n.a, k, &mut d);
        d.resize(nf, 0.0);
        wk.n.vec(&mut d, cancel)?;
        let mut dz = vec![0.0; s.p];
        for (&j, d) in wk.free.iter().zip(&d) {
            dz[j] = *d;
        }
        let resid = |z: &[f64], dz: &[f64]| {
            let at: Vec<f64> = z.iter().zip(dz).map(|(a, b)| a + b).collect();
            let mut r = s.r.mul(&at);
            r.iter_mut().zip(&s.c).for_each(|(r, c)| *r = c - *r);
            r
        };
        let mut r = resid(z, &dz);
        if let Some((f, perm, rank, cod)) = &wk.az {
            // twice: the second pass is a step of iterative refinement
            for _ in 0..2 {
                f.tvec(&mut r, cancel)?;
                r.truncate(*rank);
                r.resize((*rank).max(q), 0.0);
                match cod {
                    None => usolve(&f.a, *rank, &mut r),
                    Some(c) => {
                        utsolve(&c.a, *rank, &mut r);
                        c.vec(&mut r, cancel)?;
                    }
                }
                let mut y = vec![0.0; nf];
                for (i, &j) in perm.iter().enumerate() {
                    y[k + j] = r[i];
                }
                wk.n.vec(&mut y, cancel)?;
                for (&j, y) in wk.free.iter().zip(&y) {
                    dz[j] += y;
                }
                r = resid(z, &dz);
            }
        }
        // gradient R'(R z - c) and its multipliers
        let mut g = s.r.tmul(&r, cancel)?;
        g.iter_mut().for_each(|x| *x = -*x);
        let mut y = Mult::zeros(s);
        for _ in 0..2 {
            let mut l: Vec<f64> = wk.free.iter().map(|&j| g[j]).collect();
            wk.n.tvec(&mut l, cancel)?;
            l.truncate(k);
            usolve(&wk.n.a, k, &mut l);
            for (i, &t) in l.iter().enumerate() {
                axpy(-t, normal(i).0, &mut g);
                if i < ke {
                    y.m[self.null.indep[i]] += t;
                } else {
                    y.v[wk.rows[i - ke]] += t;
                }
            }
        }
        for j in 0..s.p {
            match wk.at[j] {
                At::Free => {}
                At::Lower => y.lower[j] = g[j],
                At::Upper => y.upper[j] = -g[j],
                At::Fixed => {
                    y.lower[j] = g[j].max(0.0);
                    y.upper[j] = (-g[j]).max(0.0);
                }
            }
        }
        Ok(Step { dz, y })
    }

    /// The primal active-set method from `z` and a working set.
    fn run(&self, mut z: Vec<f64>, at: Vec<At>, rows: Vec<usize>, cap: usize, changes: &mut usize) -> Result<Found, Error> {
        let s = self.s;
        let (mut at, mut rows) = (at, rows);
        let mut wk: Option<Work> = None;
        let mut degenerate = false;
        let mut settled = false;
        let mut dependent = 0;
        let (mut lowest, mut idle) = (f64::INFINITY, 0usize);
        // rows that turned out to depend on the working set
        let mut barred = vec![false; rows.len().max(s.h.len())];
        loop {
            poll(self.cancel)?;
            for j in 0..s.p {
                match at[j] {
                    At::Free => z[j] = z[j].clamp(s.lo[j], s.hi[j]),
                    At::Lower | At::Fixed => z[j] = s.lo[j],
                    At::Upper => z[j] = s.hi[j],
                }
            }
            let work = match wk.take() {
                Some(w) => w,
                None => match factor(s, self.given, &self.null.indep, at.clone(), rows.clone(), self.cancel)? {
                    Made::Ok(w) => w,
                    Made::Dependent(i) => {
                        // Exact arithmetic never adds a dependent row; when rounding does so again and again, stop.
                        dependent += 1;
                        if dependent > 20 + s.p {
                            return Ok(Found::Nothing(Reason::Tolerance));
                        }
                        if *changes >= cap {
                            return Ok(Found::Nothing(Reason::Cap));
                        }
                        let ke = self.null.indep.len();
                        *changes += 1;
                        if i >= ke {
                            barred[rows[i - ke]] = true;
                            rows.remove(i - ke);
                        } else if let Some(j) = (0..s.p).rev().find(|&j| at[j] == At::Lower || at[j] == At::Upper) {
                            at[j] = At::Free;
                        } else {
                            return Err(Error::Internal);
                        }
                        continue;
                    }
                },
            };
            let st = self.step(&work, &z)?;
            if st.dz.iter().any(|x| !x.is_finite()) {
                return Err(Error::Range);
            }
            // All but degenerate steps lower the objective. Where that has stopped for so long, rounding goes round in circles.
            let level = {
                let mut r = s.r.mul(&z);
                r.iter_mut().zip(&s.c).for_each(|(r, c)| *r -= c);
                norm(&r)
            };
            idle = if level < lowest * (1.0 - 1e-15) { 0 } else { idle + 1 };
            lowest = lowest.min(level);
            let circling = idle > 100 + s.p;
            // the longest feasible step
            let to: Vec<f64> = z.iter().zip(&st.dz).map(|(a, b)| a + b).collect();
            let size = norm(&to);
            // the rounding level of the step: at a point near 0, smaller distances to a constraint mean nothing
            let floor = 4.0 * f64::EPSILON * (norm(&z) + norm(&st.dz) + s.bnorm);
            let mut hit: Option<(f64, Active)> = None;
            let mut consider = |sl: f64, slope: f64, act: f64, hs: f64, id: Active| {
                let tol = if self.coarse { 1e-12 * (size + hs) + floor } else { OWN_TOL * (act + hs) };
                if slope < 0.0 && sl + slope < -tol {
                    let t = (sl.max(0.0) / -slope).min(1.0);
                    if hit.is_none_or(|(b, _)| t < b) {
                        hit = Some((t, id));
                    }
                }
            };
            for &j in &work.free {
                if s.lo[j].is_finite() {
                    consider(z[j] - s.lo[j], st.dz[j], to[j].abs(), s.lo[j].abs(), Active::Lower(j));
                }
                if s.hi[j].is_finite() {
                    consider(s.hi[j] - z[j], -st.dz[j], to[j].abs(), s.hi[j].abs(), Active::Upper(j));
                }
            }
            let mut inw = vec![false; s.h.len()];
            rows.iter().for_each(|&i| inw[i] = true);
            let mut ops = 0;
            for i in 0..s.h.len() {
                every(&mut ops, 4 * s.p, self.cancel)?;
                if !inw[i] && !barred[i] && s.h[i].is_finite() {
                    let c = s.gt.col(i);
                    consider(dot(c, &z) - s.h[i], dot(c, &st.dz), if self.coarse { 0.0 } else { activity(c, &z) + activity(c, &to) }, s.h[i].abs(), Active::Row(i));
                }
            }
            let point = |z: Vec<f64>, y: Mult, work: Work, capped: bool| {
                let mut active: Vec<Active> = rows.iter().map(|&i| Active::Row(i)).collect();
                active.extend((0..s.p).filter_map(|j| match at[j] {
                    At::Lower => Some(Active::Lower(j)),
                    At::Upper => Some(Active::Upper(j)),
                    _ => None,
                }));
                Ok(Found::Point { z, y, active, capped, ratios: Ratios::NONE, excess: f64::INFINITY, work: Some(Box::new(work)) })
            };
            if let Some((t, id)) = hit {
                if *changes >= cap || circling {
                    return point(z, st.y, work, !circling);
                }
                *changes += 1;
                axpy(t, &st.dz, &mut z);
                degenerate = t <= 0.0;
                settled = false;
                match id {
                    Active::Row(i) => rows.push(i),
                    Active::Lower(j) => at[j] = At::Lower,
                    Active::Upper(j) => at[j] = At::Upper,
                }
                continue;
            }
            z = to;
            // the multiplier to drop: the most negative, or after a degenerate step the first negative one
            // (measured by the residual there is, not by |b|: with a large level in b, an ordinary multiplier is small)
            let left = {
                let mut r = s.r.mul(&z);
                r.iter_mut().zip(&s.c).for_each(|(r, c)| *r -= c);
                norm(&r)
            };
            let bar = -(1e-12 * left + 1e-14 * s.bnorm + 1e-16 * norm(&z));
            let mut worst = (bar, None);
            let ids = rows.iter().enumerate().map(|(k, &i)| (y_of(&st.y, Active::Row(i)), Drop::Row(k), i)).chain((0..s.p).filter_map(|j| match at[j] {
                At::Lower => Some((st.y.lower[j], Drop::Var(j), s.h.len() + j)),
                At::Upper => Some((st.y.upper[j], Drop::Var(j), s.h.len() + j)),
                _ => None,
            }));
            let mut low = usize::MAX;
            for (v, d, ix) in ids {
                if degenerate {
                    if v < bar && ix < low {
                        low = ix;
                        worst = (v, Some(d));
                    }
                } else if v < worst.0 {
                    worst = (v, Some(d));
                }
            }
            match worst.1 {
                None if settled => {
                    let y = st.y.clone();
                    return point(z, y, work, false);
                }
                // once more from the new point: the second step only refines it
                None => {
                    settled = true;
                    wk = Some(work);
                }
                Some(d) => {
                    if *changes >= cap || circling {
                        return point(z, st.y, work, !circling);
                    }
                    *changes += 1;
                    settled = false;
                    barred.iter_mut().for_each(|b| *b = false);
                    match d {
                        Drop::Row(k) => {
                            rows.remove(k);
                        }
                        Drop::Var(j) => at[j] = At::Free,
                    }
                }
            }
        }
    }
}

enum Drop {
    Row(usize),
    Var(usize),
}

fn y_of(y: &Mult, a: Active) -> f64 {
    match a {
        Active::Row(i) => y.v[i],
        Active::Lower(j) => y.lower[j],
        Active::Upper(j) => y.upper[j],
    }
}

/// Complete coefficients on inequalities to a combination of all rows that vanishes: E'm + G'v + lower - upper = 0.
fn close(s: &Scaled, null: &Null, coef: &[(Active, f64)], extra: Option<(usize, f64)>, cancel: Cancel) -> Result<Mult, Error> {
    let mut y = Mult::zeros(s);
    let mut g = vec![0.0; s.p];
    for &(a, c) in coef {
        *y.slot(a) += c;
        match a {
            Active::Row(i) => axpy(c, s.gt.col(i), &mut g),
            Active::Lower(j) => g[j] += c,
            Active::Upper(j) => g[j] -= c,
        }
    }
    if let Some((i, c)) = extra {
        y.m[i] += c;
        axpy(c, s.et.col(i), &mut g);
    }
    for _ in 0..2 {
        for (&i, t) in null.indep.iter().zip(null.fit(&g, cancel)?) {
            y.m[i] -= t;
            axpy(-t, s.et.col(i), &mut g);
        }
    }
    // What is left goes to finite bounds where the sign allows it: exactly right for variables with l = u.
    for (j, &g) in g.iter().enumerate() {
        if g < 0.0 && s.lo[j].is_finite() {
            y.lower[j] -= g;
        } else if g > 0.0 && s.hi[j].is_finite() {
            y.upper[j] += g;
        }
    }
    Ok(y)
}

/// Change the multipliers in use, each by a relative amount, so that the combination of the rows changes by `want`;
/// component j is measured by `unit[j]`. Returned: the rank of the rows in use, and the largest relative change; None if
/// they can't be changed so.
fn mend(s: &Scaled, y: &mut Mult, want: &[f64], unit: &[f64], cancel: Cancel) -> Result<Option<(usize, f64)>, Error> {
    let rows: Vec<(bool, usize)> = (0..y.m.len()).filter(|&i| y.m[i] != 0.0).map(|i| (true, i)).chain((0..y.v.len()).filter(|&i| y.v[i] != 0.0).map(|i| (false, i))).collect();
    let bounds: Vec<Active> = (0..s.p).flat_map(|j| [Active::Lower(j), Active::Upper(j)]).filter(|&a| y_of(y, a) != 0.0).collect();
    let k = rows.len();
    if k + bounds.len() > 2 * s.p + 2 {
        return Ok(None);
    }
    let over = |x: f64, u: f64| if u > 0.0 { x / u } else { 0.0 };
    let mut b = M::zeros(s.p, k + bounds.len());
    for (c, &(e, i)) in rows.iter().enumerate() {
        let (m, row) = if e { (y.m[i], s.et.col(i)) } else { (y.v[i], s.gt.col(i)) };
        for ((o, &x), &u) in b.col_mut(c).iter_mut().zip(row).zip(unit) {
            *o = over(m * x, u);
        }
    }
    for (c, &a) in bounds.iter().enumerate() {
        let (j, sign) = match a {
            Active::Lower(j) => (j, 1.0),
            Active::Upper(j) => (j, -1.0),
            Active::Row(_) => continue,
        };
        b.col_mut(k + c)[j] = over(sign * y_of(y, a), unit[j]);
    }
    let mut r: Vec<f64> = want.iter().zip(unit).map(|(&x, &u)| over(x, u)).collect();
    if b.d.iter().chain(&r).any(|x| !x.is_finite()) {
        return Ok(None);
    }
    let least = 1e-13 * (0..b.c).map(|c| norm(b.col(c))).fold(0.0, f64::max);
    let (f, perm, rank) = qr_pivoted(b, least, cancel)?;
    f.tvec(&mut r, cancel)?;
    r.truncate(rank);
    usolve(&f.a, rank, &mut r);
    for (&c, d) in perm.iter().zip(&r) {
        if c < k {
            match rows[c] {
                (true, i) => y.m[i] *= 1.0 + d,
                (false, i) => y.v[i] *= (1.0 + d).max(0.0),
            }
        } else {
            *y.slot(bounds[c - k]) *= (1.0 + d).max(0.0);
        }
    }
    let most = r.iter().fold(0.0f64, |m, d| m.max(d.abs()));
    Ok(y.m.iter().chain(&y.v).chain(&y.lower).chain(&y.upper).all(|t| t.is_finite()).then_some((rank, most)))
}

/// Do multipliers close to y make the combination vanish exactly? Yes if the rank of the rows in use is, without rounding, the
/// one that the factor works with, and the change they need is small (SPEC.md, "Infeasible"): `most`, relative to each.
pub fn exact(s: &Scaled, y: &Mult, most: f64, cancel: Cancel) -> Result<bool, Error> {
    let (want, unit): (Vec<f64>, Vec<f64>) = combination(s, y).iter().map(|c| (-c.value(), c.abs)).unzip();
    let Some((rank, change)) = mend(s, &mut y.clone(), &want, &unit, cancel)? else { return Ok(false) };
    if change > most {
        return Ok(false);
    }
    // a bound in use takes its variable out
    let free: Vec<usize> = (0..s.p).filter(|&j| y.lower[j] == 0.0 && y.upper[j] == 0.0).collect();
    let mut span = Span::new(free.len());
    for (t, ys) in [(&s.et, &y.m), (&s.gt, &y.v)] {
        for i in (0..ys.len()).filter(|&i| ys[i] != 0.0) {
            span.add(&free.iter().map(|&j| t.at(j, i)).collect::<Vec<_>>(), cancel)?;
        }
    }
    Ok(span.rank() + s.p - free.len() == rank)
}

/// Bring the combination of a contradiction down to rounding in every variable: SPEC.md, "Infeasible". Every variable
/// is measured by its own terms, so the units of the variables don't matter. `at`: the point where the contradiction was
/// met, in the variables of `given`. None if the test isn't passed in the end.
fn settle(s: &Scaled, given: &Scaled, mut y: Mult, at: Vec<f64>, cancel: Cancel) -> Result<Option<Found>, Error> {
    let mut ground = Ground::Far(at);
    for _ in 0..5 {
        poll(cancel)?;
        if certificate(given, &y, &ground).is_some() {
            return Ok(Some(Found::Infeasible(y, ground)));
        }
        if let Ground::Far(at) = ground {
            ground = Ground::Exact(at);
        }
        if certificate(given, &y, &ground).is_some() && exact(given, &y, 0.5 * gap_share(given, &y), cancel)? {
            return Ok(Some(Found::Infeasible(y, ground)));
        }
        if let Ground::Exact(at) = ground {
            ground = Ground::Far(at);
        }
        // a variable touched by one row only: that row can't take part
        let mut touched: Vec<(usize, Active)> = vec![(0, Active::Row(0)); s.p];
        let mut lone_m: Vec<Option<usize>> = vec![None; s.p];
        for (t, ys, eq) in [(&s.et, &y.m, true), (&s.gt, &y.v, false)] {
            for i in (0..ys.len()).filter(|&i| ys[i] != 0.0) {
                for (j, _) in t.col(i).iter().enumerate().filter(|(_, x)| **x != 0.0) {
                    touched[j] = (touched[j].0 + 1, Active::Row(i));
                    lone_m[j] = eq.then_some(i);
                }
            }
        }
        for j in 0..s.p {
            for a in [Active::Lower(j), Active::Upper(j)] {
                if y_of(&y, a) != 0.0 {
                    touched[j] = (touched[j].0 + 1, a);
                    lone_m[j] = None;
                }
            }
        }
        let mut out = false;
        for (t, m) in touched.iter().zip(&lone_m).filter(|(t, _)| t.0 == 1) {
            out = true;
            match m {
                Some(i) => y.m[*i] = 0.0,
                None => *y.slot(t.1) = 0.0,
            }
        }
        if !out {
            let comb = combination(s, &y);
            let (want, unit): (Vec<f64>, Vec<f64>) = comb.iter().map(|c| (-c.value(), c.abs)).unzip();
            if mend(s, &mut y, &want, &unit, cancel)?.is_none() {
                break;
            }
        }
    }
    Ok(None)
}

fn lost(s: &Scaled, z: &[f64]) -> bool {
    let len = norm(z);
    len > 0.0 && len < 1e-280 * s.bnorm
}

/// At most 1 for an optimal answer. A point that misses a ratio is worse than any that has only too large an excess: a
/// lower objective is never bought by breaking a constraint.
fn score(t: &(Ratios, f64)) -> f64 {
    let r = t.0.max() / TOL;
    if r > 1.0 { 1e200 * r } else { t.1.min(1e199) }
}

/// The ratios of a point. One that is 0 up to rounding: relative to it no error is small, so 0 itself is tried.
fn judge(s: &Scaled, z: &mut Vec<f64>, y: &mut Mult, set: Option<(&Work, &[usize])>, cancel: Cancel) -> Result<(Ratios, f64), Error> {
    let first = ratios(s, z, y, set, cancel)?;
    let mut r = (first.ratios, first.excess);
    let smaller = first.set;
    let set = set.map(|(w, i)| (smaller.as_ref().unwrap_or(w), i));
    if let Some(b) = first.better {
        let t = ratios(s, z, &b, set, cancel)?;
        let t = (t.ratios, t.excess);
        if score(&t) <= score(&r).max(1.0) {
            (r, *y) = (t, b);
        }
    }
    let len = norm(z);
    // (corrections to a solution that is exactly 0 can go on down to where products underflow and the ratios mean nothing)
    let lost = lost(s, z);
    if (score(&r) > 1.0 || lost) && len <= 1e-12 * s.bnorm {
        let o: Vec<f64> = s.lo.iter().zip(&s.hi).map(|(l, h)| 0f64.clamp(*l, *h)).collect();
        let t = ratios(s, &o, y, set, cancel)?;
        let t = (t.ratios, t.excess);
        if score(&t) < score(&r) || (lost && score(&t) <= 1.0) {
            *z = o;
            return Ok(t);
        }
        if lost {
            return Ok((Ratios::NONE, f64::INFINITY));
        }
    }
    Ok(r)
}

/// Solve, and where the point found misses the tests, solve again for the correction to it.
pub fn run(s: &Scaled, cap: usize, cancel: Cancel) -> Result<Outcome, Error> {
    let mut out = attempt(s, s, None, cap, cancel)?;
    let mut qr = None;
    for _ in 0..6 {
        let Found::Point { z, ratios, excess, capped: false, .. } = &out.found else { break };
        let old = score(&(*ratios, *excess));
        if old <= 1.0 {
            break;
        }
        let near = shift(s, z, &mut qr, cancel)?;
        let mut next = attempt(&near, s, Some(z), cap.saturating_sub(out.changes), cancel)?;
        out.changes += next.changes;
        out.small = out.small.or(next.small.take());
        let better = match &mut next.found {
            Found::Infeasible(..) => true,
            Found::Nothing(_) => false,
            Found::Point { z: d, y, active, ratios, excess, work, .. } => {
                for ((d, z), (l, h)) in d.iter_mut().zip(z).zip(s.lo.iter().zip(&s.hi)) {
                    *d = (*d + z).clamp(*l, *h);
                }
                for a in active {
                    match *a {
                        Active::Lower(j) => d[j] = s.lo[j],
                        Active::Upper(j) => d[j] = s.hi[j],
                        Active::Row(_) => {}
                    }
                }
                let set = work.as_deref().map(|w| (w, &next.indep[..]));
                let new = judge(s, d, y, set, cancel)?;
                (*ratios, *excess) = new;
                // (vectors of length n, no longer needed)
                *work = None;
                score(&new) < 0.5 * old
            }
        };
        if !better {
            break;
        }
        out.found = next.found;
    }
    let optimal = matches!(&out.found, Found::Point { ratios, excess, .. } if score(&(*ratios, *excess)) <= 1.0);
    if let (false, Some(f)) = (optimal || matches!(out.found, Found::Infeasible(..)), out.small.take()) {
        out.found = f;
    }
    // no other point to offer than one whose products with the data underflow
    if matches!(&out.found, Found::Point { z, ratios, .. } if ratios.max() > TOL && lost(s, z)) {
        return Err(Error::Range);
    }
    Ok(out)
}

/// One pass over the problem `s`: `given` itself, or `given` in the variables z - `from`.
pub fn attempt(s: &Scaled, given: &Scaled, from: Option<&[f64]>, cap: usize, cancel: Cancel) -> Result<Outcome, Error> {
    let p = s.p;
    let again = from.is_some();
    let whole_point = |z: &[f64]| from.map_or_else(|| z.to_vec(), |o| z.iter().zip(o).map(|(z, o)| z + o).collect::<Vec<f64>>());
    let mut out = Outcome { found: Found::Nothing(Reason::Tolerance), changes: 0, unique: Unique::PossiblyNotUnique, dependent: Vec::new(), erank: 0, indep: Vec::new(), small: None };
    if let Some(j) = (0..p).find(|&j| s.lo[j] > s.hi[j]) {
        let mut y = Mult::zeros(s);
        y.lower[j] = 1.0;
        y.upper[j] = 1.0;
        out.found = Found::Infeasible(y, Ground::Alone);
        return Ok(out);
    }
    if let Some(i) = (0..s.h.len()).find(|&i| s.h[i] > 0.0 && s.gt.col(i).iter().all(|&x| x == 0.0)) {
        let mut y = Mult::zeros(s);
        y.v[i] = 1.0;
        out.found = Found::Infeasible(y, Ground::Alone);
        return Ok(out);
    }
    if let Some(i) = (0..s.f.len()).find(|&i| s.f[i] != 0.0 && s.et.col(i).iter().all(|&x| x == 0.0)) {
        let mut y = Mult::zeros(s);
        y.m[i] = s.f[i].signum();
        out.found = Found::Infeasible(y, Ground::Alone);
        return Ok(out);
    }
    // Variables with l = u are constants.
    let fixed: Vec<bool> = (0..p).map(|j| s.lo[j] == s.hi[j]).collect();
    let z0: Vec<f64> = (0..p).map(|j| if fixed[j] { s.lo[j] } else { 0.0 }).collect();
    let null = equalities(s, (0..p).filter(|&j| !fixed[j]).collect(), z0, cancel)?;
    out.dependent = null.dependent.clone();
    out.indep = null.indep.clone();
    out.erank = null.indep.len();
    // Uniqueness is stated on the null space of E alone, whether or not variables are fixed.
    let whole = if fixed.contains(&true) { Some(equalities(s, (0..p).collect(), vec![0.0; p], cancel)?) } else { None };
    if let Some(wn) = &whole {
        out.erank = wn.indep.len();
        if triangle(product(&s.r, &wn.t, cancel)?, &s.c, size(s), cancel)?.full {
            out.unique = Unique::Unique;
        }
    }
    let zn = norm(&null.z0);
    for &i in &null.dependent {
        let gap = s.f[i] - dot(s.et.col(i), &null.z0);
        if gap.abs() > 1e-11 * (zn + s.f[i].abs()) {
            let y = close(s, &null, &[], Some((i, gap.signum())), cancel)?;
            let met = whole_point(&null.z0);
            if let Some(found) = settle(s, given, y, met, cancel)? {
                if whole.is_none() {
                    let at = product(&s.r, &null.t, cancel)?;
                    if triangle(at, &s.c, size(s), cancel)?.full {
                        out.unique = Unique::Unique;
                    }
                }
                if matches!(&found, Found::Infeasible(y, _) if faint(given, y)) {
                    out.small = Some(found);
                    continue;
                }
                out.found = found;
                return Ok(out);
            }
        }
    }
    let q = null.t.c;
    let at = product(&s.r, &null.t, cancel)?;
    let mut rhs = s.r.mul(&null.z0);
    rhs.iter_mut().zip(&s.c).for_each(|(r, c)| *r = c - *r);
    let tri = triangle(at, &rhs, size(s), cancel)?;
    if whole.is_none() && tri.full {
        out.unique = Unique::Unique;
    }
    // Rows that are constant on the solutions of the equalities: what rounding leaves of them there is no direction.
    let (flat_g, flat_x) = if null.indep.is_empty() && null.free.len() == p {
        (vec![false; s.h.len()], vec![false; p])
    } else {
        let tt = null.t.t();
        let tg = product(&tt, &s.gt, cancel)?;
        ((0..s.h.len()).map(|i| norm(tg.col(i)) <= 1e-12 * norm(s.gt.col(i))).collect::<Vec<_>>(), (0..p).map(|j| norm(tt.col(j)) <= 1e-12).collect::<Vec<_>>())
    };
    // First on the factor of A; if its answer doesn't stand up, from the feasible point nearest to z0 (phase one).
    let mut best: Option<(f64, Found)> = None;
    for (phase_one, coarse) in [(false, false), (false, true), (true, false), (true, true)] {
        let (k, c1) = if phase_one {
            (null.t.clone(), vec![0.0; q])
        } else {
            (product(&null.t, &tri.inv, cancel)?, tri.c1.clone())
        };
        let mut start = null.z0.clone();
        for (z, d) in start.iter_mut().zip(k.mul(&c1)) {
            *z += d;
        }
        if start.iter().any(|z| !z.is_finite()) {
            return Err(Error::Range);
        }
        let kt = k.t();
        let mut gk = product(&kt, &s.gt, cancel)?;
        let mut kt = kt;
        for (i, &z) in flat_g.iter().enumerate() {
            if z {
                gk.col_mut(i).fill(0.0);
            }
        }
        for (j, &z) in flat_x.iter().enumerate() {
            if z {
                kt.col_mut(j).fill(0.0);
            }
        }
        let floor = 4.0 * f64::EPSILON * norm(&start);
        let own = |act: f64, h: f64| if coarse { floor + 1e-12 * h.abs() } else { OWN_TOL * (act + h.abs()) };
        let (mut rows, mut work) = (Vec::with_capacity(s.h.len() + 2 * null.free.len()), 0);
        for i in 0..s.h.len() {
            every(&mut work, 3 * p, cancel)?;
            if s.h[i].is_finite() {
                rows.push(Row { id: Active::Row(i), from_g: true, col: i, sign: 1.0, d: s.h[i] - dot(s.gt.col(i), &start), tol: own(activity(s.gt.col(i), &start), s.h[i]) });
            }
        }
        for &j in &null.free {
            if s.lo[j].is_finite() {
                rows.push(Row { id: Active::Lower(j), from_g: false, col: j, sign: 1.0, d: s.lo[j] - start[j], tol: own(start[j].abs(), s.lo[j]) });
            }
            if s.hi[j].is_finite() {
                rows.push(Row { id: Active::Upper(j), from_g: false, col: j, sign: -1.0, d: start[j] - s.hi[j], tol: own(start[j].abs(), s.hi[j]) });
            }
        }
        let place = |w: &[f64]| {
            let mut z = start.clone();
            for (j, &t) in w.iter().enumerate() {
                axpy(t, k.col(j), &mut z);
            }
            z
        };
        let d = dual::run(q, &gk, &kt, &rows, &|w| if coarse { norm(&place(w)) } else { 0.0 }, cap.saturating_sub(out.changes), cancel)?;
        out.changes += d.changes;
        match d.end {
            End::Infeasible(coef) => {
                let y = close(s, &null, &coef, None, cancel)?;
                let met = whole_point(&place(&d.w));
                if let Some(found) = settle(s, given, y, met, cancel)? {
                    if !matches!(&found, Found::Infeasible(y, _) if faint(given, y)) {
                        out.found = found;
                        return Ok(out);
                    }
                    out.small = out.small.or(Some(found));
                }
                if phase_one {
                    break;
                }
                continue;
            }
            End::Cap => {
                if best.is_none() {
                    best = Some((f64::INFINITY, Found::Nothing(Reason::Cap)));
                }
                break;
            }
            End::Stalled => continue,
            End::Solved => {}
        }
        let mut stand: Vec<At> = fixed.iter().map(|&f| if f { At::Fixed } else { At::Free }).collect();
        let mut wr = Vec::new();
        for a in d.active {
            match a {
                Active::Row(i) => wr.push(i),
                Active::Lower(j) => stand[j] = At::Lower,
                Active::Upper(j) => stand[j] = At::Upper,
            }
        }
        let pr = Primal { s, given, null: &null, coarse, cancel };
        let mut found = pr.run(place(&d.w), stand, wr, cap, &mut out.changes)?;
        let mut sc = f64::INFINITY;
        if let Found::Point { z, y, ratios, excess, work, .. } = &mut found {
            if z.iter().any(|z| !z.is_finite()) {
                return Err(Error::Range);
            }
            z.iter_mut().zip(s.lo.iter().zip(&s.hi)).for_each(|(z, (l, h))| *z = z.clamp(*l, *h));
            y.v.iter_mut().chain(&mut y.lower).chain(&mut y.upper).for_each(|v| *v = v.max(0.0));
            if again {
                // (judged by the caller, at the point it is a correction to)
                out.found = found;
                return Ok(out);
            }
            let set = work.as_deref().map(|w| (w, &null.indep[..]));
            let new = judge(s, z, y, set, cancel)?;
            (*ratios, *excess) = new;
            *work = None;
            sc = score(&new);
        }
        if best.as_ref().is_none_or(|(b, _)| sc < *b) {
            best = Some((sc, found));
        }
        if sc <= 1.0 {
            break;
        }
    }
    if let Some((_, f)) = best {
        out.found = f;
    }
    Ok(out)
}
