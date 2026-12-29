//! The whole computation: SPEC.md, "Method".
use crate::complete::Determinants;
use crate::pencil::{complex, Factors, Pencil};
use crate::refine::{doubt, improve, room, sound, Pair};
use crate::scalar::{exponent, finite, frobenius, largest, shift, shifted};
use crate::values::{normalize, Point, Poly};
use crate::Field;
use qz::{Cancel, Eig, EigOpts, Normalize, QzError, C64};
use svd_dense::{Mat, Method, SvdError, Vectors};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// fewer than two coefficients
    Degree,
    /// the pencil, (d n)^2 numbers, can't be indexed
    TooLarge,
    /// a coefficient hasn't n^2 entries
    BadLength,
    /// a NaN or an infinity in the input
    NonFinite,
    /// all coefficients are 0: every number is an eigenvalue
    Zero,
    /// a rank tolerance that is NaN, negative or not below 1
    BadTolerance,
    /// an eigenvalue isn't 0 or infinite and too far beyond the range to be written as a pair
    Overflow,
    Cancelled,
    /// the QZ algorithm failed
    Qz(QzError),
    /// a singular value decomposition failed
    Svd(SvdError),
}
impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        match self {
            Error::Degree => write!(f, "at least two coefficient matrices are needed"),
            Error::TooLarge => write!(f, "the problem has more numbers than can be indexed"),
            Error::BadLength => write!(f, "the coefficient matrices must be square and of the same size"),
            Error::NonFinite => write!(f, "the input must not contain infs or NaNs"),
            Error::Zero => write!(f, "all coefficient matrices are zero"),
            Error::BadTolerance => write!(f, "the rank tolerance must be at least 0 and below 1"),
            Error::Overflow => write!(f, "an eigenvalue is too far beyond the floating-point range"),
            Error::Cancelled => write!(f, "cancelled"),
            Error::Qz(e) => write!(f, "{e}"),
            Error::Svd(e) => write!(f, "{e}"),
        }
    }
}
impl std::error::Error for Error {}
impl From<QzError> for Error {
    fn from(e: QzError) -> Error {
        if e == QzError::Cancelled { Error::Cancelled } else { Error::Qz(e) }
    }
}
impl From<SvdError> for Error {
    fn from(e: SvdError) -> Error {
        if e == SvdError::Cancelled { Error::Cancelled } else { Error::Svd(e) }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Options {
    /// left eigenvectors, their backward errors and the condition numbers too
    pub left: bool,
    /// improve pairs whose backward error is large
    pub refine: bool,
    /// singular values of A_0 and A_d up to this times the largest count as 0; None: n 2^-52
    pub rank_tol: Option<f64>,
    /// the scaling z = 2^e w; None: e is chosen from the norms of A_0 and A_d
    pub scale: Option<i32>,
}
impl Default for Options {
    fn default() -> Options {
        Options { left: false, refine: true, rank_tol: None, scale: None }
    }
}

/// How far the polynomial is from a singular one, det P(z) = 0 for all z. SPEC.md, "Singular polynomials".
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Regularity {
    /// no singular polynomial has all its coefficients A_i + E_i with ||E_i|| < distance ||A_i||
    pub distance: f64,
    /// 10 n 2^-52
    pub tol: f64,
    /// distance <= tol, or QZ gave a pair (0, 0): as far as the test can see P may be singular, and the eigenvalues of a singular P are
    /// arbitrary. A regular P can be marked too, and then its eigenvalues can be right
    pub singular: bool,
}

/// d n eigenvalues z = alpha / beta in ascending order of |z|, then of the argument in (-pi, pi]; infinite ones last.
#[derive(Clone, Debug, PartialEq)]
pub struct Polyeig {
    pub n: usize,
    pub degree: usize,
    pub alpha: Vec<C64>,
    /// >= 0; 0 for an infinite eigenvalue
    pub beta: Vec<f64>,
    /// alpha / beta; infinity + 0i for an infinite one, and also for one beyond the range (beta isn't 0 then)
    pub z: Vec<C64>,
    /// right eigenvectors, n x dn: P(z) x = 0, ||x|| = 1, the first of the largest entries real and positive
    pub x: Vec<C64>,
    /// left eigenvectors, y^H P(z) = 0, or empty
    pub y: Vec<C64>,
    /// ||P(alpha, beta) x|| / (sum |alpha|^i beta^(d-i) ||A_i|| ||x||), 2-norms, from the vectors returned
    pub eta: Vec<f64>,
    /// the same for y, or empty
    pub eta_left: Vec<f64>,
    /// the largest of `eta` and `eta_left` (infinite if one is NaN). Far above n 2^-52 some eigenvalues aren't right; a small
    /// one doesn't say that none is missing: see `complete`
    pub worst: f64,
    /// condition numbers of z in the relative sense, NaN for z = 0 and infinity; empty without left vectors
    pub kappa: Vec<f64>,
    /// condition numbers of (alpha : beta), also for 0 and infinity; empty without left vectors
    pub chordal: Vec<f64>,
    pub regularity: Regularity,
    /// how badly the eigenvalues, as a set, fit det P: the largest discrepancy as a part of what is allowed. SPEC.md, "The determinant test"
    pub misfit: f64,
    /// misfit <= 1. If false, eigenvalues may be missing (others are there too often) or wrong, **however small `worst` is**;
    /// or all are right and the test fails them (usual if 0 or infinity has Jordan chains)
    pub complete: bool,
    /// at some of the sizes |z| where the test looks, P(z) is singular up to rounding: there an eigenvalue can be missing though `complete` is
    /// true, also a simple one. Usual if 0 or infinity is an eigenvalue with Jordan chains
    pub blind: bool,
    /// how many zero and infinite eigenvalues were split off before QZ (the same as the ranks of A_0 and A_d say, or more where
    /// whole coefficients are 0)
    pub zeros: usize,
    pub infinite: usize,
    /// the scaling z = 2^scale w from the norms of A_0 and A_d, or the one asked for. The eigenvalues can be from others
    /// if the norms call for several, or if the first sets of eigenvalues tried didn't fit
    pub scale: i32,
    /// how many scalings the eigenvalues are from
    pub scalings: usize,
    /// how many pairs the refinement improved
    pub refined: usize,
}

/// The parts that la.qz and la.svd-dense have in two versions.
pub trait Lower: Sized {
    #[doc(hidden)]
    fn eig(a: &[Self], b: &[Self], n: usize, o: EigOpts, cancel: Cancel) -> Result<Eig, QzError>;
    #[doc(hidden)]
    #[allow(private_interfaces)]
    fn svd(m: usize, n: usize, a: Vec<Self>, vectors: bool, cancel: Cancel) -> Result<Factors<Self>, SvdError>;
}
fn factors<S: svd_dense::Scalar>(m: usize, n: usize, a: Vec<S>, vectors: bool, cancel: Cancel) -> Result<Factors<S>, SvdError> {
    let f = svd_dense::svd(&Mat::new(m, n, a)?, if vectors { Vectors::Full } else { Vectors::None }, Method::DivideAndConquer, cancel)?;
    let open = |m: Option<Mat<S>>| m.map(Mat::into_data).unwrap_or_default();
    Ok(Factors { u: open(f.u), s: f.s, v: open(f.v) })
}
impl Lower for f64 {
    fn eig(a: &[f64], b: &[f64], n: usize, o: EigOpts, cancel: Cancel) -> Result<Eig, QzError> {
        qz::eig(a, b, n, o, cancel)
    }
    #[allow(private_interfaces)]
    fn svd(m: usize, n: usize, a: Vec<f64>, vectors: bool, cancel: Cancel) -> Result<Factors<f64>, SvdError> {
        factors(m, n, a, vectors, cancel)
    }
}
impl Lower for C64 {
    fn eig(a: &[C64], b: &[C64], n: usize, o: EigOpts, cancel: Cancel) -> Result<Eig, QzError> {
        qz::zeig(a, b, n, o, cancel)
    }
    #[allow(private_interfaces)]
    fn svd(m: usize, n: usize, a: Vec<C64>, vectors: bool, cancel: Cancel) -> Result<Factors<C64>, SvdError> {
        let f = factors(m, n, a.iter().map(|z| svd_dense::C64::new(z.re, z.im)).collect(), vectors, cancel)?;
        let back = |a: Vec<svd_dense::C64>| a.iter().map(|z| C64::new(z.re, z.im)).collect();
        Ok(Factors { u: back(f.u), s: f.s, v: back(f.v) })
    }
}

/// Points of the unit circle where the scaled polynomial is tested for singularity.
const POINTS: [f64; 4] = [1.0, 2.2, 0.4, 2.9];

/// The eigenvalues and eigenvectors of A_0 + z A_1 + ... + z^d A_d; `a[i]` is A_i, n x n, column by column.
pub fn polyeig<T: Field>(a: &[&[T]], n: usize, o: Options, cancel: Cancel) -> Result<Polyeig, Error> {
    let degree = a.len().saturating_sub(1);
    if degree == 0 {
        return Err(Error::Degree);
    }
    // (32 bytes for each number: a pair of doubles, and arrays of two such matrices)
    if degree.checked_mul(n).and_then(|k| k.checked_mul(k)?.checked_mul(32)).is_none_or(|k| k > isize::MAX as usize) {
        return Err(Error::TooLarge);
    }
    if a.iter().any(|a| a.len() != n * n) {
        return Err(Error::BadLength);
    }
    if !a.iter().all(|a| finite(a)) {
        return Err(Error::NonFinite);
    }
    let rank_tol = o.rank_tol.unwrap_or(n as f64 * f64::EPSILON);
    if !(0.0..1.0).contains(&rank_tol) {
        return Err(Error::BadTolerance);
    }
    let tol = 10.0 * n as f64 * f64::EPSILON;
    let mut out = Polyeig {
        n,
        degree,
        alpha: Vec::new(),
        beta: Vec::new(),
        z: Vec::new(),
        x: Vec::new(),
        y: Vec::new(),
        eta: Vec::new(),
        eta_left: Vec::new(),
        worst: 0.0,
        kappa: Vec::new(),
        chordal: Vec::new(),
        regularity: Regularity { distance: f64::INFINITY, tol, singular: false },
        misfit: 0.0,
        complete: true,
        blind: false,
        zeros: 0,
        infinite: 0,
        scale: 0,
        scalings: 1,
        refined: 0,
    };
    if n == 0 {
        return Ok(out);
    }
    // coefficients that are 0 at both ends: z = 0 and infinity, n times each, with any vectors
    let lead = |i: &&[T]| largest(i) > 0.0;
    let (Some(lo), Some(hi)) = (a.iter().position(lead), a.iter().rposition(lead)) else {
        return Err(Error::Zero);
    };
    let a = &a[lo..=hi];
    let d = hi - lo;
    // A_i = 2^e_i N_i, the largest entry of N_i in [1, 2)
    let e: Vec<i32> = a.iter().map(|a| exponent(largest(a))).collect();
    let mut f = Vec::with_capacity(d + 1);
    for (i, a) in a.iter().enumerate() {
        f.push(if e[i] == 0 && largest(a) == 0.0 {
            Factors { u: Vec::new(), s: vec![0.0], v: Vec::new() }
        } else {
            T::svd(n, n, shifted(a, -e[i]), d > 1 && (i == 0 || i == d), cancel)?
        });
    }
    let log: Vec<f64> = (0..=d).map(|i| if f[i].s[0] > 0.0 { e[i] as f64 + f[i].s[0].log2() } else { f64::NEG_INFINITY }).collect();
    let input = Input { n, a, e: &e, f: &f, log: &log, left: o.left, cancel };
    let g = if d == 0 { 0 } else { o.scale.map_or_else(|| ((log[0] - log[d]) / d as f64).round() as i32, |g| g.clamp(-4000, 4000)) };
    let base = input.scaled(g);
    if base.poly.norm[0].min(base.poly.norm[d]) < shift(1.0, -1010) {
        // the norms differ by a factor beyond 2^1010 (the last bits of A_0 and A_d would be lost next to the largest), or the scaling asked for leaves nothing of A_0 or A_d
        return Err(Error::Overflow);
    }
    let frob: Vec<f64> = base.by.iter().zip(a).zip(&e).map(|((b, a), e)| shift(frobenius(&shifted(a, -e)), *b)).collect();
    out.scale = g;
    out.regularity = regularity(&base.poly, tol, cancel)?;
    // the pairs that are known without QZ
    let rank = |f: &Factors<T>| f.s.iter().filter(|s| **s > rank_tol * f.s[0]).count();
    let ranks = if d > 1 { (rank(&f[0]), rank(&f[d])) } else { (n, n) };
    let mut pairs: Vec<Pair> = Vec::with_capacity(degree * n);
    let mut known = |rev: bool, v: Vec<C64>, u: Vec<C64>| {
        for (x, y) in v.chunks(n).zip(u.chunks(n)) {
            let (mut x, mut y) = (x.to_vec(), y.to_vec());
            normalize(&mut x);
            normalize(&mut y);
            pairs.push(Pair { p: Point { rev, t: C64::ZERO }, x, y: o.left.then_some(y), right: 0.0, left: 0.0, twin: false, fixed: true });
        }
    };
    let unit: Vec<C64> = (0..n * n).map(|i| if i % (n + 1) == 0 { C64::ONE } else { C64::ZERO }).collect();
    (0..lo).for_each(|_| known(false, unit.clone(), unit.clone()));
    (0..degree - hi).for_each(|_| known(true, unit.clone(), unit.clone()));
    if d > 1 {
        known(false, complex(&f[0].v[ranks.0 * n..]), complex(&f[0].u[ranks.0 * n..]));
        known(true, complex(&f[d].v[ranks.1 * n..]), complex(&f[d].u[ranks.1 * n..]));
    }
    (out.zeros, out.infinite) = (lo * n + n - ranks.0, (degree - hi) * n + n - ranks.1);
    let ends = (lo > 0, hi < degree);
    if d == 0 {
        finish(&base.poly, &mut pairs, ends, &o, cancel)?;
    } else {
        let small: Vec<f64> = log.iter().zip(&e).zip(&base.by).map(|((l, e), b)| l - *e as f64 + *b as f64).collect();
        let judge = Judge { known: &pairs, outside: lo * n, det: Determinants::new(n, a, &e, &base.by, &small, cancel)?, ends, o: &o, cancel, sets: Vec::new() };
        out.blind = judge.det.blind();
        let best = input.solve(judge, if o.scale.is_none() { groups(&log) } else { Vec::new() }, ranks, &base, g, o.scale.is_none() && !out.regularity.singular)?;
        (pairs, out.scalings, out.refined, out.misfit) = (best.pairs, best.scalings, best.refined, best.misfit);
        out.complete = best.misfit <= FITS;
        out.regularity.singular |= best.lost;
    }
    pairs.sort_by(|a, b| a.p.order(&b.p));
    report(&base.poly, &frob, &pairs, ends, &mut out, cancel)?;
    Ok(out)
}

/// The polynomial without its zero ends: A_i = 2^e_i N_i, factors of the N_i, log2 ||A_i||.
struct Input<'a, T> {
    n: usize,
    a: &'a [&'a [T]],
    e: &'a [i32],
    f: &'a [Factors<T>],
    log: &'a [f64],
    left: bool,
    cancel: Cancel<'a>,
}
/// The coefficients 2^(i g - top) A_i, the largest norm about 1.
struct Scaled<T> {
    p: Vec<Vec<T>>,
    poly: Poly,
    by: Vec<i32>,
}
type Found = (Vec<Pair>, bool);

impl<T: Field> Input<'_, T> {
    fn scaled(&self, g: i32) -> Scaled<T> {
        let top = self.log.iter().enumerate().map(|(i, l)| l + i as f64 * g as f64).fold(f64::NEG_INFINITY, f64::max).round() as i32;
        let by: Vec<i32> = self.e.iter().enumerate().map(|(i, e)| e + i as i32 * g - top).collect();
        let p: Vec<Vec<T>> = self.a.iter().enumerate().map(|(i, a)| shifted(&shifted(a, -self.e[i]), by[i])).collect();
        let poly = Poly { n: self.n, a: p.iter().map(|a| complex(a)).collect(), norm: self.f.iter().zip(&by).map(|(f, b)| shift(f.s[0], *b)).collect() };
        Scaled { p, poly, by }
    }

    /// The pairs from QZ with the scaling g, as numbers of the scaling `base`; true if a pair was (0, 0).
    fn run(&self, s: &Scaled<T>, (low, high): (usize, usize), g: i32, base: i32) -> Result<Found, Error> {
        let (n, d) = (self.n, self.a.len() - 1);
        let ends = [0, d].map(|i| Factors { u: self.f[i].u.clone(), s: self.f[i].s.iter().map(|x| shift(*x, s.by[i])).collect(), v: self.f[i].v.clone() });
        let pencil = Pencil::new(n, &s.p, &ends[0], &ends[1], low, high, self.left, self.cancel)?;
        let (mut pairs, mut lost) = (Vec::<Pair>::with_capacity(pencil.order), false);
        if pencil.order == 0 {
            return Ok((pairs, lost));
        }
        let eig = T::eig(&pencil.a, &pencil.b, pencil.order, EigOpts { left: self.left, right: true, normalize: Normalize::Two }, self.cancel)?;
        let x = pencil.right(&eig);
        let y = if self.left { pencil.left(&eig, &ends[0], &ends[1], self.cancel)? } else { Vec::new() };
        for j in 0..pencil.order {
            // la.qz has the member of a real polynomial's pair with the positive imaginary part first; the other one is made from it
            if let (false, Some(q)) = (T::COMPLEX, pairs.last()) {
                if eig.alpha[j].im < 0.0 && !q.twin && q.p.t.im != 0.0 {
                    let q = q.conj();
                    pairs.push(q);
                    continue;
                }
            }
            let (al, be) = (eig.alpha[j], eig.beta[j]);
            let zero = al == C64::ZERO && be == 0.0;
            // (0, 0): only for a singular polynomial; any number will do
            let p = if zero { Point { rev: false, t: C64::ZERO } } else { Point::new(al, be).rescaled(g - base) };
            lost |= zero;
            let col = |v: &[C64]| {
                let mut v = v[j * n..(j + 1) * n].to_vec();
                // (one that is 0 or infinite: any other one, whose backward error will say how good it is)
                if !normalize(&mut v) {
                    v.fill(C64::ZERO);
                    v[0] = C64::ONE;
                }
                v
            };
            pairs.push(Pair { p, x: col(&x), y: self.left.then(|| col(&y)), right: f64::NAN, left: 0.0, twin: false, fixed: false });
        }
        Ok((pairs, lost))
    }

    /// Sets of eigenvalues are made and judged until one is good, first those that cost least. SPEC.md, "Several scalings".
    /// `more`: try further scalings if nothing else fits.
    fn solve(&self, mut judge: Judge, groups: Vec<Group>, ranks: (usize, usize), base: &Scaled<T>, g: i32, more: bool) -> Result<Best, Error> {
        let mut failed = None;
        // where the test can't decide and the norms are far apart, all scalings are tried, and their pairs are compared
        let sure = !more || !doubtful(judge.det.blind(), &base.poly.norm);
        let mut run = |s: &Scaled<T>, at: i32| given_up(self.run(s, ranks, at, g), &mut failed);
        let mut runs: Vec<(Group, Found)> = Vec::new();
        if groups.len() > 1 {
            let count = groups.len();
            for group in groups {
                // (A_0 or A_d may vanish here if it belongs to eigenvalues of another group: they become 0 or infinite in this run)
                if let Some(found) = run(&self.scaled(group.g), group.g)? {
                    runs.push((group, found));
                }
            }
            if runs.len() == count && judge.joined(&base.poly, &runs, g)? && sure {
                return judge.done(&base.poly, failed);
            }
        }
        let own = run(base, g)?;
        for r in own.iter().chain(runs.iter().map(|r| &r.1)) {
            if judge.good(&base.poly, r.clone(), 1)? && sure {
                return judge.done(&base.poly, failed);
            }
        }
        if more {
            // among the sizes that well-conditioned eigenvalues can have
            let single = |g: i32| Group { from: g as f64, to: g as f64, g };
            runs.extend(own.map(|r| (single(g), r)));
            for k in judge.det.others(MORE).into_iter().map(|k| g + k) {
                if runs.iter().any(|(r, _)| (r.g - k).abs() <= 4) {
                    continue;
                }
                if let Some(found) = run(&self.scaled(k), k)? {
                    if judge.good(&base.poly, found.clone(), 1)? && sure {
                        return judge.done(&base.poly, failed);
                    }
                    runs.push((single(k), found));
                }
            }
            runs.sort_by_key(|r| r.0.g);
            judge.joined(&base.poly, &runs, g)?;
        }
        judge.done(&base.poly, failed)
    }
}

/// A run that QZ gives up only counts if no other one succeeds: None, and the error is kept. Other errors end the call.
fn given_up(run: Result<Found, Error>, failed: &mut Option<Error>) -> Result<Option<Found>, Error> {
    match run {
        Err(Error::Qz(e)) => {
            *failed = Some(Error::Qz(e));
            Ok(None)
        }
        x => x.map(Some),
    }
}

/// (largest norm) / (smaller one of the two at the ends): the factor r of SPEC.md, "Scaling".
fn spread(norm: &[f64]) -> f64 {
    norm.iter().fold(0.0f64, |m, x| m.max(*x)) / norm[0].min(norm[norm.len() - 1])
}
const WIDE: f64 = 1024.0;
fn doubtful(blind: bool, norm: &[f64]) -> bool {
    blind && spread(norm) >= WIDE
}

/// A set of eigenvalues, refined and judged.
struct Best {
    pairs: Vec<Pair>,
    lost: bool,
    scalings: usize,
    refined: usize,
    misfit: f64,
    worst: f64,
}
struct Judge<'a> {
    /// the pairs that were split off
    known: &'a [Pair],
    /// the first so many of them are zeros because whole coefficients are 0; `det` is of the polynomial without these
    outside: usize,
    det: Determinants,
    ends: (bool, bool),
    o: &'a Options,
    cancel: Cancel<'a>,
    /// all sets judged so far
    sets: Vec<Best>,
}
/// Nothing better is looked for if a set fits and its largest backward error is below this.
const SMALL: f64 = 1e-13;
/// If the largest error of the set chosen is above SMALL, one with an error smaller by this factor is taken, unless it lacks an
/// eigenvalue; and so on.
const CLEARLY: f64 = 100.0;
/// See `Judge::misses`.
const VAGUE: f64 = 1.0 / 16.0;
/// How many more scalings are tried if no set fits.
const MORE: usize = 6;
/// A set of eigenvalues with a larger misfit isn't called complete.
const FITS: f64 = 1.0;

impl Judge<'_> {
    /// Refines a set and compares it with det P. True if nothing better need be looked for.
    fn good(&mut self, poly: &Poly, (more, lost): Found, scalings: usize) -> Result<bool, Error> {
        let mut pairs = self.known.to_vec();
        pairs.extend(more);
        let refined = finish(poly, &mut pairs, self.ends, self.o, self.cancel)?;
        let worst = pairs.iter().fold(0.0, |m, q| q.worst().max(m));
        let misfit = self.det.misfit(&pairs[self.outside..].iter().map(|q| q.p).collect::<Vec<_>>(), worst);
        self.sets.push(Best { pairs, lost, scalings, refined, misfit, worst });
        Ok(misfit <= FITS && worst <= SMALL)
    }
    /// The same for several runs put together, if neighbours agree.
    fn joined(&mut self, poly: &Poly, runs: &[(Group, Found)], g: i32) -> Result<bool, Error> {
        // (QZ may have failed in all runs, or in all but one, which has been judged by itself)
        if runs.len() < 2 {
            return Ok(false);
        }
        let sizes: Vec<Vec<f64>> = runs.iter().map(|(_, (pairs, _))| pairs.iter().map(|q| q.p.log2() + g as f64).collect()).collect();
        let lost = runs.iter().any(|r| r.1.1);
        // the cuts may differ between two runs: (the lower one is used up to here, the upper one from there on)
        let between: Vec<(f64, f64)> = runs.windows(2).map(|r| 0.5 * (r[0].0.to + r[1].0.from)).map(|c| (c, c)).collect();
        for cuts in parts(runs, &sizes).into_iter().chain([between]) {
            let mut out = Vec::new();
            for (j, ((_, (pairs, _)), size)) in runs.iter().zip(&sizes).enumerate() {
                let from = if j == 0 { f64::NEG_INFINITY } else { cuts[j - 1].1 };
                let to = cuts.get(j).map(|c| c.0);
                out.extend(pairs.iter().zip(size).filter(|(_, l)| from <= **l && to.is_none_or(|to| **l < to)).map(|(q, _)| q.clone()));
            }
            if out.len() == sizes[0].len() && self.good(poly, (out, lost), runs.len())? {
                return Ok(true);
            }
        }
        Ok(false)
    }
    /// The best set: complete ones first, of these the first with small backward errors, then those with the smallest misfit. A set
    /// that lacks an eigenvalue which a pair of another set shows is passed over, or has the misfit infinity if all are like that.
    fn done(mut self, poly: &Poly, failed: Option<Error>) -> Result<Best, Error> {
        let key = |b: &Best| if b.misfit <= FITS { (false, b.worst.max(SMALL)) } else { (true, b.misfit) };
        // (stable: of those with errors up to SMALL the first)
        self.sets.sort_by(|a, b| key(a).0.cmp(&key(b).0).then(key(a).1.total_cmp(&key(b).1)));
        let mut whole = 0;
        for i in 0..self.sets.len() {
            if !self.lacks(poly, i)? {
                break;
            }
            whole = i + 1;
        }
        if whole == self.sets.len() {
            whole = 0;
            self.sets.iter_mut().take(1).for_each(|b| b.misfit = f64::INFINITY);
        } else {
            // (an accurate set can fail the test, and one with large errors pass it)
            while self.sets[whole].worst > SMALL {
                let mut better = None;
                for i in 0..self.sets.len() {
                    if CLEARLY * self.sets[i].worst < self.sets[whole].worst && !self.lacks(poly, i)? && !self.misses(poly, i, whole)? {
                        better = Some(i);
                        break;
                    }
                }
                match better {
                    Some(i) => whole = i,
                    None => break,
                }
            }
        }
        // (without a set some run has failed)
        self.sets.into_iter().nth(whole).ok_or(failed.unwrap_or(Error::Qz(QzError::Inaccurate)))
    }
    /// Is there a well-conditioned pair in another set that has no eigenvalue of set i beside it?
    fn lacks(&self, poly: &Poly, i: usize) -> Result<bool, Error> {
        let mut seen: Vec<Point> = self.sets[i].pairs.iter().map(|q| q.p).collect();
        for (k, set) in self.sets.iter().enumerate() {
            for q in set.pairs.iter().filter(|q| k != i && !q.twin && !q.fixed && q.p.t != C64::ZERO && q.worst() <= SMALL) {
                if !seen.iter().any(|p| beside(p, &q.p)) {
                    if sound(poly, q, self.cancel)? {
                        return Ok(true);
                    }
                    seen.push(q.p);
                }
            }
        }
        Ok(false)
    }
    /// Has set j, whose errors are larger, an eigenvalue that set i lacks? Its number is known up to the pair's `doubt`: within four times
    /// that set i must have as many. Pairs with more doubt than VAGUE say nothing.
    fn misses(&self, poly: &Poly, i: usize, j: usize) -> Result<bool, Error> {
        let count = |k: usize, q: &Point, r: f64| self.sets[k].pairs.iter().filter(|p| within(&p.p, q, r)).count();
        for q in self.sets[j].pairs.iter().filter(|q| !q.twin && !q.fixed && q.p.t != C64::ZERO) {
            if count(i, &q.p, BESIDE) < count(j, &q.p, BESIDE) {
                let e = doubt(poly, q, self.cancel)?;
                let r = (4.0 * e).max(BESIDE);
                if e <= VAGUE && count(i, &q.p, r) < count(j, &q.p, r) {
                    return Ok(true);
                }
            }
        }
        Ok(false)
    }
}

/// Relative distance at most 2^-18, four times SOUND.
fn beside(p: &Point, q: &Point) -> bool {
    within(p, q, BESIDE)
}
const BESIDE: f64 = 1.0 / 262144.0;
/// |p - q| <= r |q| (|1 - s t| if they are in different charts, where the product is about 1).
fn within(p: &Point, q: &Point, r: f64) -> bool {
    let d = if p.rev == q.rev { (p.t - q.t).abs() } else { (C64::ONE - p.t * q.t).abs() * q.t.abs() };
    d <= q.t.abs() * r
}

/// Where neighbouring runs can be put together, log2 |z| in each of the two, or None if some two have no common gap.
fn parts(runs: &[(Group, Found)], sizes: &[Vec<f64>]) -> Option<Vec<(f64, f64)>> {
    let mut out = Vec::with_capacity(runs.len());
    let mut from = f64::NEG_INFINITY;
    for (g, s) in runs.windows(2).zip(sizes.windows(2)) {
        // each run is trusted near its own group: further off its small and large eigenvalues are only noise
        let (lo, hi) = (g[0].0.to, g[1].0.from);
        let cut = common_gap(&gaps(&s[0], lo.max(from), hi.min(lo + REACH)), &gaps(&s[1], lo.max(hi - REACH), hi))?;
        from = cut.1;
        out.push(cut);
    }
    Some(out)
}

/// Eigenvalues with log2 |z| from about `from` to about `to`, for which z = 2^g w is the scaling.
struct Group {
    from: f64,
    to: f64,
    g: i32,
}
/// Two sizes belong to different groups if they differ by at least this factor's log2.
const APART: f64 = 24.0;

/// The edges of the upper hull of the points (i, log2 ||A_i||): their slopes, with the sign changed, are the sizes the eigenvalues
/// have if the coefficients at the corners are well-conditioned.
fn groups(log: &[f64]) -> Vec<Group> {
    let mut hull: Vec<usize> = Vec::new();
    let slope = |a: usize, b: usize| (log[a] - log[b]) / (b - a) as f64;
    for i in (0..log.len()).filter(|i| log[*i] > f64::NEG_INFINITY) {
        while hull.len() > 1 && slope(hull[hull.len() - 2], hull[hull.len() - 1]) >= slope(hull[hull.len() - 1], i) {
            hull.pop();
        }
        hull.push(i);
    }
    let mut out = Vec::new();
    let mut start = 0;
    for k in 1..hull.len() {
        if k + 1 == hull.len() || slope(hull[k], hull[k + 1]) - slope(hull[k - 1], hull[k]) >= APART {
            out.push(Group { from: slope(hull[start], hull[start + 1]), to: slope(hull[k - 1], hull[k]), g: slope(hull[start], hull[k]).round() as i32 });
            start = k;
        }
    }
    out
}

/// How far (log2) from its group a run is looked at.
const REACH: f64 = 30.0;

/// The stretches between lo and hi without a number of `size` that are wider than 3: (how many numbers are below, from, to).
fn gaps(size: &[f64], lo: f64, hi: f64) -> Vec<(usize, f64, f64)> {
    let mut v: Vec<f64> = size.iter().copied().filter(|x| (lo..hi).contains(x)).chain([lo, hi]).collect();
    v.sort_by(f64::total_cmp);
    v.windows(2).filter(|x| x[1] - x[0] > 3.0).map(|x| (size.iter().filter(|s| **s < 0.5 * (x[0] + x[1])).count(), x[0], x[1])).collect()
}
/// The middles of two stretches, one of each run, with the same number of eigenvalues below; of several such pairs the one
/// whose narrower member is widest.
fn common_gap(a: &[(usize, f64, f64)], b: &[(usize, f64, f64)]) -> Option<(f64, f64)> {
    let mut best = (0.0, None);
    for x in a {
        for y in b.iter().filter(|y| y.0 == x.0 && x.1 < y.2) {
            let w = (x.2 - x.1).min(y.2 - y.1);
            if w > best.0 {
                best = (w, Some((0.5 * (x.1 + x.2), 0.5 * (y.1 + y.2))));
            }
        }
    }
    best.1
}

/// Backward errors, and refinement of the large ones.
fn finish(poly: &Poly, pairs: &mut [Pair], ends: (bool, bool), o: &Options, cancel: Cancel) -> Result<usize, Error> {
    let mut refined = 0;
    let points: Vec<Point> = pairs.iter().map(|q| q.p).collect();
    let all: Vec<C64> = pairs.iter().flat_map(|q| q.x.iter().copied()).collect();
    let right = poly.errors(&points, &all, false, cancel)?;
    let left = if o.left {
        let all: Vec<C64> = pairs.iter().flat_map(|q| q.y.iter().flatten().copied()).collect();
        poly.errors(&points, &all, true, cancel)?
    } else {
        vec![0.0; points.len()]
    };
    let good = (GOOD + (pairs.len() as f64).sqrt()) * f64::EPSILON;
    for j in 0..pairs.len() {
        if exact(pairs[j].p, ends) {
            (pairs[j].right, pairs[j].left) = (0.0, 0.0);
            continue;
        }
        (pairs[j].right, pairs[j].left) = (right[j], left[j]);
        if pairs[j].twin {
            pairs[j] = pairs[j - 1].conj();
        } else if o.refine && !pairs[j].fixed && !(right[j].max(left[j]) <= good && !right[j].is_nan() && !left[j].is_nan()) {
            refined += improve(poly, &mut pairs[j], room(&points, j), good, cancel)? as usize * if pairs.get(j + 1).is_some_and(|q| q.twin) { 2 } else { 1 };
        }
    }
    Ok(refined)
}
/// z = 0 with A_0 = 0, or infinity with A_d = 0: every vector is an eigenvector, and there is no residual to measure.
/// `ends`: which of the two coefficients are 0.
fn exact(p: Point, ends: (bool, bool)) -> bool {
    p.t == C64::ZERO && if p.rev { ends.1 } else { ends.0 }
}
/// Pairs with a backward error up to (this + sqrt(d n)) 2^-52 aren't refined.
const GOOD: f64 = 10.0;

fn regularity(poly: &Poly, tol: f64, cancel: Cancel) -> Result<Regularity, Error> {
    let mut distance = 0.0f64;
    for angle in POINTS {
        let p = Point { rev: false, t: C64::new(angle.cos(), angle.sin()) };
        let s = <C64 as Lower>::svd(poly.n, poly.n, poly.matrix(p), false, cancel)?.s;
        distance = distance.max(s[poly.n - 1] / poly.norm.iter().sum::<f64>());
        if distance > tol {
            break;
        }
    }
    Ok(Regularity { distance, tol, singular: !(distance > tol) })
}

/// The numbers in the caller's scale, and the condition numbers.
fn report(poly: &Poly, frob: &[f64], pairs: &[Pair], ends: (bool, bool), out: &mut Polyeig, cancel: Cancel) -> Result<(), Error> {
    let points: Vec<Point> = pairs.iter().map(|q| q.p).collect();
    out.x = pairs.iter().flat_map(|q| q.x.iter().copied()).collect();
    out.eta = pairs.iter().map(|q| q.right).collect();
    out.worst = pairs.iter().fold(0.0, |m, q| q.worst().max(m));
    out.z = points.iter().map(|p| p.value(out.scale)).collect();
    for p in &points {
        let (alpha, beta) = p.pair(out.scale).ok_or(Error::Overflow)?;
        out.alpha.push(alpha);
        out.beta.push(beta);
    }
    if pairs.iter().any(|q| q.y.is_none()) {
        return Ok(());
    }
    out.y = pairs.iter().flat_map(|q| q.y.iter().flatten().copied()).collect();
    out.eta_left = pairs.iter().map(|q| q.left).collect();
    let slopes = poly.slopes(&points, &out.x, &out.y, cancel)?;
    for (p, slope) in points.iter().zip(slopes) {
        let (t, slope) = (p.t.abs(), slope.abs());
        out.kappa.push(if t == 0.0 { f64::NAN } else { poly.weight(*p) / slope / t });
        if exact(*p, ends) {
            out.chordal.push(0.0);
            continue;
        }
        // sqrt(sum |t|^2i ||A_i||_F^2)
        let r = (0..frob.len()).rev().fold(0.0, |s: f64, i| (s * t).hypot(frob[poly.at(p.rev, i)])) / slope;
        // times 2^g / (1 + q^2), q = 2^g |t|: SPEC.md, "Condition numbers"
        let g = if p.rev { -out.scale } else { out.scale };
        let q = shift(t, g);
        out.chordal.push(if q <= 1.0 {
            shift(r / (1.0 + q * q), g)
        } else {
            // (t^2 can be far below the range)
            let (l, k) = (exponent(t), exponent(r));
            let m = shift(t, -l);
            shift(shift(r, -k) / m / m / (1.0 + 1.0 / q / q), k - 2 * l - g)
        });
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    const NONE: f64 = f64::NEG_INFINITY;

    /// By hand: slopes of the upper hull of (i, log2 ||A_i||), sign changed.
    #[test]
    fn groups_of_sizes() {
        let show = |log: &[f64]| groups(log).iter().map(|g| (g.from, g.to, g.g)).collect::<Vec<_>>();
        assert_eq!(show(&[0.0, 0.0, 0.0]), [(0.0, 0.0, 0)]);
        // edges -30 and 10, 40 apart; then 23.5 and 24 apart; a point below the hull
        assert_eq!(show(&[0.0, 30.0, 20.0]), [(-30.0, -30.0, -30), (10.0, 10.0, 10)]);
        assert_eq!(show(&[0.0, 10.0, -3.5]), [(-10.0, 13.5, 2)]);
        assert_eq!(show(&[0.0, 10.0, -4.0]), [(-10.0, -10.0, -10), (14.0, 14.0, 14)]);
        assert_eq!(show(&[0.0, -5.0, 6.0, NONE, -60.0]), [(-3.0, -3.0, -3), (33.0, 33.0, 33)]);
    }

    /// By hand. The runs' sizes are given; their pairs aren't looked at.
    #[test]
    fn cuts_between_runs() {
        assert_eq!(gaps(&[-9.0, 0.0, 5.0, 8.0], -2.0, 12.0), [(2, 0.0, 5.0), (4, 8.0, 12.0)]);
        // equal counts, and of these the pair whose narrower stretch is widest, wherever it stands
        assert_eq!(common_gap(&[(1, 0.0, 4.0), (2, 5.0, 15.0)], &[(1, 0.0, 9.0), (2, 6.0, 14.0)]), Some((10.0, 10.0)));
        assert_eq!(common_gap(&[(1, 0.0, 9.0), (2, 10.0, 15.0)], &[(1, 1.0, 9.0), (2, 11.0, 15.0)]), Some((4.5, 5.0)));
        assert_eq!(common_gap(&[(1, 0.0, 9.0)], &[(2, 0.0, 9.0)]), None);
        // the upper run's stretch lies below the lower one's
        assert_eq!(common_gap(&[(1, 5.0, 9.0)], &[(1, 0.0, 4.0)]), None);
        let run = |from: f64, to: f64| (Group { from, to, g: 0 }, (Vec::new(), false));
        // the lower run is looked at from 0 to 30, the upper one from 70 to 100
        assert_eq!(parts(&[run(-5.0, 0.0), run(100.0, 101.0)], &[vec![-1.0, 10.0], vec![-1.0, 60.0]]), Some(vec![(20.0, 85.0)]));
        assert_eq!(parts(&[run(-5.0, 0.0), run(100.0, 101.0)], &[vec![-1.0, 90.0], vec![-1.0, 110.0]]), Some(vec![(15.0, 85.0)]));
        assert_eq!(parts(&[run(-5.0, 0.0), run(100.0, 101.0)], &[vec![-1.0, 110.0], vec![-1.0, 60.0]]), None);
        assert_eq!(parts(&[run(-5.0, 0.0), run(20.0, 21.0)], &[vec![-1.0, 40.0], vec![-1.0, 40.0]]), Some(vec![(10.0, 10.0)]));
        // with three runs the second cut isn't below the first one
        let three = [run(-1.0, 0.0), run(20.0, 20.0), run(40.0, 41.0)];
        assert_eq!(parts(&three, &[vec![-1.0, 50.0], vec![-1.0, 22.0], vec![-1.0, 22.0]]), Some(vec![(10.0, 10.0), (31.0, 31.0)]));
    }

    /// z^12 - 2^-36, a set with 1/2 instead of 1/8, and one with all roots off by 1e-9. At 1/2 Newton's step is 1/12 of |z|, and no root is within four times
    /// that: such a pair says nothing, and the second set is taken.
    #[test]
    fn vague_pairs() {
        let c = |x: f64| vec![C64::new(x, 0.0)];
        let mut a = vec![vec![0.0f64]; 13];
        (a[0], a[12]) = (vec![-2f64.powi(-36)], vec![1.0]);
        let mut e = [0; 13];
        e[0] = -36;
        let norm: Vec<f64> = a.iter().map(|a| a[0].abs()).collect();
        let log: Vec<f64> = norm.iter().map(|x| x.log2()).collect();
        let poly = Poly { n: 1, a: a.iter().map(|x| c(x[0])).collect(), norm };
        let rows: Vec<&[f64]> = a.iter().map(|a| a.as_slice()).collect();
        let det = Determinants::new(1, &rows, &e, &e, &log, &|| false).unwrap();
        let o = Options { refine: false, ..Options::default() };
        let mut j = Judge { known: &[], outside: 0, det, ends: (false, false), o: &o, cancel: &|| false, sets: Vec::new() };
        let root = |i: usize, r: f64| C64::new((i as f64 * std::f64::consts::FRAC_PI_6).cos() * r, (i as f64 * std::f64::consts::FRAC_PI_6).sin() * r);
        for (first, size, scalings) in [(0.5, 0.125, 1), (0.125 + 1e-10, 0.125 + 1e-10, 2)] {
            let pairs = (0..12).map(|i| Pair { p: Point::new(root(i, if i == 0 { first } else { size }), 1.0), x: c(1.0), y: None, right: f64::NAN, left: 0.0, twin: false, fixed: false });
            assert_eq!(j.good(&poly, (pairs.collect(), false), scalings), Ok(false));
        }
        (j.sets[0].misfit, j.sets[1].misfit) = (0.5, 1.5);
        assert!(j.done(&poly, None).is_ok_and(|b| b.scalings == 2));
    }

    /// (z - 1/2)(z - 1/4), judged with given sets.
    #[test]
    fn the_best_set() {
        let c = |x: f64| C64::new(x, 0.0);
        let (a, norm) = ([0.125, -0.75, 1.0], vec![0.125, 0.75, 1.0]);
        let poly = Poly { n: 1, a: a.iter().map(|x| vec![c(*x)]).collect(), norm: norm.clone() };
        let log: Vec<f64> = norm.iter().map(|x| x.log2()).collect();
        let o = Options { refine: false, ..Options::default() };
        let judge = || {
            let det = Determinants::new(1, &[&a[..1], &a[1..2], &a[2..]], &[-3, -1, 0], &[-3, -1, 0], &log, &|| false).unwrap();
            Judge { known: &[], outside: 0, det, ends: (false, false), o: &o, cancel: &|| false, sets: Vec::new() }
        };
        let set = |z: [f64; 2]| -> Found {
            (z.iter().map(|z| Pair { p: Point { rev: false, t: c(*z) }, x: vec![C64::ONE], y: None, right: f64::NAN, left: 0.0, twin: false, fixed: false }).collect(), false)
        };
        let (right, near, twice) = (set([0.25, 0.5]), set([0.25, 0.5 + 1e-11]), set([0.5, 0.5]));
        let mut j = judge();
        // backward errors 0, but not all eigenvalues: something better is looked for, and taken
        assert_eq!(j.good(&poly, twice.clone(), 3), Ok(false));
        assert!(j.sets[0].worst == 0.0 && j.sets[0].misfit > FITS && j.sets[0].scalings == 3);
        // complete, but |p(z)| / sum |z|^i |a_i| = (1/4) 1e-11 / (3/4)
        assert_eq!(j.good(&poly, near.clone(), 2), Ok(false));
        assert!((j.sets[1].worst / (1e-11 / 3.0) - 1.0).abs() < 1e-4 && j.sets[1].misfit <= FITS);
        assert!(j.done(&poly, None).is_ok_and(|b| b.scalings == 2));
        let mut j = judge();
        for (s, scalings, good) in [(&twice, 3, false), (&near, 2, false), (&right, 1, true), (&right, 4, true), (&near, 5, false)] {
            assert_eq!(j.good(&poly, s.clone(), scalings), Ok(good));
        }
        assert!(j.done(&poly, Some(Error::Zero)).is_ok_and(|b| b.scalings == 1 && b.worst == 0.0));
        assert_eq!(judge().done(&poly, Some(Error::Zero)).err(), Some(Error::Zero));
        // the determinant test can be wrong: a set that it lets pass lacks 1/2, which the other set's pair shows
        let mut j = judge();
        for (s, scalings) in [(&twice, 1), (&right, 2), (&right, 3)] {
            assert!(j.good(&poly, s.clone(), scalings).is_ok());
        }
        j.sets[0].misfit = 0.0;
        (j.sets[1].misfit, j.sets[2].misfit) = (5.0, 4.0);
        assert!(j.done(&poly, None).is_ok_and(|b| b.scalings == 3 && b.misfit == 4.0));
        // each lacks one that the other has
        let mut j = judge();
        for (s, scalings) in [(&twice, 1), (&set([0.25, 0.25]), 2)] {
            assert!(j.good(&poly, s.clone(), scalings).is_ok());
        }
        j.sets.iter_mut().for_each(|s| s.misfit = 0.0);
        assert!(j.done(&poly, None).is_ok_and(|b| b.scalings == 1 && b.misfit == f64::INFINITY));
        // neighbours: 1/2 and what is within 2^-19 of it, and 1 seen from both charts
        let at = |rev, t| Point { rev, t: c(t) };
        assert!(beside(&at(false, 0.5 + 1.8e-6), &at(false, 0.5)) && !beside(&at(false, 0.5 + 2e-6), &at(false, 0.5)));
        assert!(beside(&at(false, 1.0 - 1.8e-6), &at(true, 1.0 - 1.8e-6)) && !beside(&at(false, 1.0 - 2e-6), &at(true, 1.0 - 2e-6)) && !beside(&at(true, 0.5), &at(false, 0.5)));
        assert_eq!((spread(&[0.25, 1.0, 0.5]), spread(&[0.5, 1.0, 0.25])), (4.0, 4.0));
        let wide = [1.0, 1.0, 1.0 / 1024.0];
        assert!(doubtful(true, &wide) && !doubtful(false, &wide) && !doubtful(true, &[1.0, 1.0, 1.0 / 1023.0]));
        // of two that are good enough the first, though the second one's error is smaller
        let mut j = judge();
        for (s, scalings) in [(&set([0.25, 0.5 + 1e-13]), 1), (&right, 2)] {
            assert_eq!(j.good(&poly, s.clone(), scalings), Ok(true));
        }
        assert!(j.sets[0].worst > 1e-14 && j.sets[1].worst == 0.0 && j.done(&poly, None).is_ok_and(|b| b.scalings == 1));
        // an accurate set that fails the test is better than one that passes with large errors, unless it lacks one of its eigenvalues
        let choose = |sets: &[(&Found, usize, f64)]| {
            let mut j = judge();
            for (k, (s, scalings, misfit)) in sets.iter().enumerate() {
                j.good(&poly, (*s).clone(), *scalings).unwrap();
                j.sets[k].misfit = *misfit;
            }
            j.done(&poly, None).map(|b| (b.scalings, b.misfit))
        };
        // backward errors 3.3e-12, 3.3e-6 and 2.7e-14 or so
        let (off, less) = (set([0.25, 0.5 + 1e-5]), set([0.25, 0.5 + 8e-14]));
        assert_eq!(choose(&[(&near, 1, 0.5), (&right, 2, 1.5)]), Ok((2, 1.5)));
        assert_eq!(choose(&[(&near, 1, 0.5), (&twice, 2, 1.5)]), Ok((1, 0.5)));
        // also when no set passes; and when the errors differ by more than 100 twice
        assert_eq!(choose(&[(&near, 1, 2.0), (&right, 2, 3.0)]), Ok((2, 3.0)));
        assert_eq!(choose(&[(&set([0.25, 0.5 + 1e-6]), 1, 0.5), (&near, 2, 1.5), (&right, 3, 1.6)]), Ok((3, 1.6)));
        // 1/2 + 1e-5 has the doubt 4e-5, too much for `sound`, but it says that there is an eigenvalue next to 1/2
        assert_eq!(choose(&[(&off, 1, 0.5), (&set([0.25, 0.25]), 2, 1.5)]), Ok((1, 0.5)));
        // 1/2 + 1e-4, doubt 2e-4, against a set with errors of 3e-8: its 1/2 + 1e-7 is within 4 times that, and 1/4 isn't
        let far = set([0.25, 0.5 + 1e-4]);
        assert_eq!(choose(&[(&far, 1, 0.5), (&set([0.25, 0.5 + 1e-7]), 2, 1.5)]), Ok((2, 1.5)));
        assert_eq!(choose(&[(&far, 1, 0.5), (&set([0.25, 0.25]), 2, 1.5)]), Ok((1, 0.5)));
        // a factor of about 40 isn't enough
        let some = set([0.25, 0.5 + 3.3e-12]);
        assert!(choose(&[(&some, 1, 0.5), (&less, 2, 1.5)]) == Ok((1, 0.5)));
        let mut failed = None;
        assert!(given_up(Ok(set([0.25, 0.5])), &mut failed).is_ok_and(|r| r.is_some()) && failed.is_none());
        assert!(given_up(Err(Error::Cancelled), &mut failed).is_err_and(|e| e == Error::Cancelled) && failed.is_none());
        assert!(given_up(Err(Error::Qz(QzError::Inaccurate)), &mut failed).is_ok_and(|r| r.is_none()) && failed == Some(Error::Qz(QzError::Inaccurate)));
        // no run at all, because QZ failed in each: nothing to join, and its error is what is returned
        let mut j = judge();
        assert_eq!(j.joined(&poly, &[], 0), Ok(false));
        assert_eq!(j.done(&poly, Some(Error::Qz(QzError::Inaccurate))).err(), Some(Error::Qz(QzError::Inaccurate)));
    }
}
