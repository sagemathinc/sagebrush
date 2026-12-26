//! Fits with NumPy's conventions: columns scaled to norm 1, small singular values cut.
use crate::basis::Basis;
use crate::big::{lg, up, Lift};
use crate::cut::split;
use crate::deep::{self, affordable, finish, outer, residual, two, Mid, Raw};
use crate::dense::{back, falling, inverse, qr, svd64};
use crate::num::{ldexp, pow2, scale2, Dd, Num, RealNum, Scalar, Wide, EPS};
use crate::space::{SHADOW, apply, fsize, most, pick, used, Space};
use crate::{complex, sizes, Cancel, Error, Poll};

/// numpy.polyfit's `cov` argument.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum Cov { /// `cov=False`
    #[default]
    None, /// `cov=True`: times chi2 / (m - p)
    Scaled, /// `cov='unscaled'`
    Unscaled }
/// `rcond`: None = m 2^-52. `w`: multiplies the residuals.
#[derive(Clone, Copy, Debug, Default)]
pub struct Options<'a> { pub rcond: Option<f64>, pub w: Option<&'a [f64]>, pub cov: Cov }
/// Why there is no covariance.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CovError { /// not asked for
    NotAsked, /// `Scaled` needs m > p
    TooFewPoints, /// rank < p: the coefficients have no covariance matrix
    RankDeficient, /// the nodes are too close together for the arithmetic: `precise` is false and all errors are infinite
    Imprecise }
/// The covariance of right-hand side s is `base[i + p j] * factor[s]`; `base` is Hermitian, in the order of the coefficients.
/// `Unscaled`: base = (A*A)^-1 and factors 1. `Scaled`: the same base and the residual sum over m - p, unless the largest weight is outside 2^-250 .. 2^250: then the base is multiplied and the factors divided by the same power of 4, because one of them could leave the range of doubles.
#[derive(Clone, Debug)]
pub struct Covariance<S> { pub base: Vec<S>, pub factor: Vec<f64> }
#[derive(Clone, Debug)]
pub struct NumpyFit<S> {
    /// p x nrhs by columns; highest power first in `numpy_polyfit`, lowest first in `SeriesFit`
    pub coef: Vec<S>,
    /// estimated absolute error of each coefficient (not a bound); infinite where nothing is known
    pub coef_error: Vec<f64>,
    /// weighted sums of squares; None where NumPy returns an empty array (rank < p or m <= p)
    pub residuals: Option<Vec<f64>>,
    pub rank: usize,
    /// min(m, p) singular values of the scaled matrix, descending
    pub singular_values: Vec<f64>,
    pub rcond: f64,
    /// NumPy would raise RankWarning
    pub rank_warning: bool,
    pub cov: Result<Covariance<S>, CovError>,
    /// all estimated errors are below 2^-26 of the largest coefficient or of the norm of the data, columns scaled; no singular value is too close to the cut to decide; and no coefficient was changed by more than ordinary rounding (2^-50 in the same measure) because it is below the range of doubles.
    /// In that last case `residuals` belong to the coefficients returned
    pub precise: bool,
}
#[derive(Clone, Debug)]
pub struct SeriesFit<S> {
    pub basis: Basis,
    /// the fit; `coef` has top degree + 1 rows, 0 for degrees not in the list
    pub fit: NumpyFit<S>,
    pub domain: [S; 2],
    pub window: [S; 2],
    /// the node is offset + scale * x, in doubles
    pub offset: S,
    pub scale: S,
}

/// Scales a column to norm 1 and gives the norm (1 for a zero column).
fn unit<W: Wide>(c: &mut [W]) -> Dd {
    // (first by a power of 2, against underflow of the squares)
    let top = c.iter().fold(0.0f64, |t, v| { let (r, i) = v.hi().parts(); t.max(r.abs()).max(i.abs()) }); if top == 0.0 { return Dd::ONE; }
    let e = crate::num::expo(top); let nn = c.iter().fold(Dd::ZERO, |s, &v| s.add(scale2(v, -e).abs2())).sqrt(); let inv = Dd::ONE.div(nn);
    for v in c.iter_mut() { *v = scale2(*v, -e).scale(inv); } nn.pow2(e)
}
/// The part of a problem without its nodes of weight 0: finite x and nonzero weights.
struct Data<'a, X> { x: &'a [X], ys: &'a [Vec<X>], w: Option<&'a [f64]>, /// len(x) as the caller gave it
    m: usize, /// sums of squares and the covariance are for the weights divided by 2^unit
    unit: i64 }

/// Is the long arithmetic worth it for the last digits only (well under a second)?
pub(crate) fn small<X: Scalar>(m: usize, p: usize, nq: usize) -> bool { affordable::<X>(m.saturating_mul(32), p.saturating_mul(4), nq) }
/// `degs` strictly increasing. Coefficients in the order of `degs`.
fn solve<X: Scalar>(g: &Data<X>, b: Basis, degs: &[usize], rcond: f64, want_cov: bool, poll: &Poll) -> Result<Raw<X>, Error> {
    let (p, n) = (degs.len(), degs[degs.len() - 1]); let all = p == n + 1; let sp = Space::new(g.x, g.w, n, false, poll)?; let full = all && sp.want == p;
    let thr = if rcond <= 0.0 || rcond >= 1.0 { EPS / 2.0 } else if full { rcond } else { rcond.max(pow2(-90)) }; let (want, exact) = (sp.want.min(p), sp.simple && sp.distinct == p && all);
    let quick = if sp.short() { None } else { Some(shallow(&sp, g, b, degs, thr, want_cov, poll)) }; let least = g.m.min(p); let pad = |mut r: Raw<X>| { r.sv.resize(least, 0.0); r };
    if let Some(Ok(r)) = &quick { if r.precise && !(r.loose && small::<X>(g.x.len(), p, g.ys.len())) || r.lost { return quick.unwrap_or(Err(Error::Range)).map(pad); } } if let Some(Err(e)) = &quick { if !matches!(e, Error::NoConvergence) { return Err(*e); } }
    // nodes too close together, or a problem too ill-conditioned or too near the cut, for double-double
    if g.x.is_empty() { return shallow(&sp, g, b, degs, thr, want_cov, poll).map(pad); }
    if affordable::<X>(g.x.len(), p, g.ys.len()) { if let Some(r) = deep::numpy(g.x, g.ys, g.w, b, degs, thr, want, all, exact, want_cov, g.unit, poll)? { return Ok(pad(r)); } }
    match quick { Some(r) => r.map(pad), None => { let mut r = shallow(&sp, g, b, degs, thr, want_cov, poll)?; r.precise = false; r.cov = None; r.err.fill(f64::INFINITY); Ok(pad(r)) } }
}
/// The computation in double-double.
fn shallow<X: Scalar>(sp: &Space<X>, g: &Data<X>, b: Basis, degs: &[usize], thr: f64, want_cov: bool, poll: &Poll) -> Result<Raw<X>, Error> {
    let (p, n) = (degs.len(), degs[degs.len() - 1]); let k = sp.k; let up = sp.shift(b); let nq = g.ys.len();
    let mat = sp.from_basis(b, n, true, poll)?; let off = degs.iter().fold(0.0, |s, &d| s + mat.err[d].powi(2)).sqrt(); // (how far the matrix is off, its columns scaled to norm 1)
    let ex: Vec<i64> = degs.iter().map(|&d| mat.ex[d]).collect(); let full = k == n + 1 && p == n + 1;
    let mut a: Vec<X::W> = if full { mat.c } else { let mut a = Vec::with_capacity(k * p); for &d in degs { a.extend_from_slice(&mat.c[d * k..(d + 1) * k]); } a };
    // rows of M belong to degrees, and for the powers the last ones can be negligible: they are left out where that changes the columns by 2^-108 at most and the cut is far above
    let mut scl = vec![Dd::ONE; p]; if k > 0 { for (c, s) in a.chunks_exact_mut(k).zip(scl.iter_mut()) { *s = unit(c); } } let mut row = vec![0.0f64; k]; if k > 0 { for c in a.chunks_exact(k) { for (r, v) in row.iter_mut().zip(c) { *r += v.hi().abs2(); } } }
    let mut l = k; let mut left = 0.0; while thr > pow2(-60) && l > 1 && left + row[l - 1] <= pow2(-216) { left += row[l - 1]; l -= 1; } if l < k { a = a.chunks_exact(k).flat_map(|c| c[..l].iter().copied()).collect(); }
    // (with all degrees and nothing cut, only the singular values need Q*Q; otherwise the coefficients do, and in double-double)
    let mut wide = if full { None } else { Some(sp.lead(l)) }; let raw = if full { a.clone() } else { Vec::new() };
    match &wide { Some(g) => sp.half_wide(l, g, &mut a, poll)?, None => sp.half(l, &mut a, poll)? }
    let again = |a: &mut [X::W], scl: &mut [Dd]| if l > 0 { for (c, s) in a.chunks_exact_mut(l).zip(scl) { *s = s.mul(unit(c)); } }; let first = scl.clone(); again(&mut a, &mut scl);
    let mut prj = Vec::with_capacity(nq); for y in g.ys { prj.push(sp.project(y, k, poll)?); }
    let sy: Vec<i64> = prj.iter().map(|v| v.2).collect(); let fs: Vec<f64> = prj.iter().map(|v| fsize(&v.0, v.1)).collect(); let mut rest: Vec<f64> = prj.iter().map(|v| v.1.f()).collect();
    // rank
    let mut z = vec![X::ZERO; p * l]; for j in 0..p { for i in 0..l { z[i * p + j] = a[j * l + i].hi().conj(); } } let svd = svd64(p, l, z, p.min(l) > 12, poll)?; let mut sv = svd.2.clone(); let s1 = sv.first().copied().unwrap_or(0.0);
    let close = k < p || sv.len() < p || sv.iter().any(|&s| s <= 4.0 * thr * s1 || s <= pow2(-40) * s1); let (mut undecided, mut cut, mut rank) = (false, k == 0, if k == 0 { 0 } else { p });
    let mut mid = Mid { c: vec![(X::W::ZERO, 0); p * nq], err: vec![f64::NEG_INFINITY; p * nq], norm: (0..p).map(|j| lg(scl[j].hi, ex[j] + up * degs[j] as i64)).collect() }; // (column norms for x, where the coefficients below are for x too)
    let unit_of = |j: usize| -ex[j] - up * degs[j] as i64;
    // (Q*Q)^(1/2) times the coefficients of the best fits in the first l of the q_k
    let right = |wide: &Option<crate::space::Cols<X>>, rest: &mut [f64]| -> Result<Vec<X::W>, Error> { let mut r: Vec<X::W> = Vec::with_capacity(l * nq); for ((y, v), rest) in g.ys.iter().zip(&prj).zip(rest) { if l == k { r.extend_from_slice(&v.0); } else { let (d, s, e) = sp.project(y, l, poll)?; debug_assert!(e == v.2); r.extend(d); *rest = s.f(); } } if let Some(g) = wide { sp.half_wide(l, g, &mut r, poll)?; } Ok(r) }; let mut rhs = Vec::new();
    let tilt = sp.rho[..l].iter().fold(0.0, |s, r| s + r * r).sqrt().min(f64::MAX); // (how far the q_k are off at the nodes: it turns the space the data are projected on)
    if close && k > 0 {
        if full { // the same in double-double
            let g = sp.lead(l); a = raw; sp.half_wide(l, &g, &mut a, poll)?; scl = first; again(&mut a, &mut scl); wide = Some(g);
        }
        rhs = right(&wide, &mut rest)?;
        let parts = split(l, p, &a, &rhs, thr, svd, poll)?; let s = parts.main; let r = s.sigma.len(); let mut order: Vec<usize> = (0..r).collect(); falling(&mut order, &s.sigma.iter().map(|v| v.f()).collect::<Vec<f64>>());
        let top = s.sigma[order[0]]; let t = top.mul_f(thr); let keep: Vec<usize> = order.iter().copied().filter(|&i| { let d = s.sigma[i].sub(t).f(); undecided |= d.abs() <= pow2(-46) * t.f() || d.abs() <= 4.0 * off * top.f() || thr < pow2(-88) && s.sigma[i].f() < pow2(-88) * top.f(); d > 0.0 }).take(p).collect();
        sv = order.iter().map(|&i| s.sigma[i].f()).chain(parts.tail).collect(); sv.sort_unstable_by(|a, b| b.total_cmp(a)); rank = keep.len(); cut = rank < p;
        if cut {
            let last = keep.last().map_or(1.0, |&i| s.sigma[i].f()); let next = sv.get(rank).copied().unwrap_or(0.0); let gap = (last / (last - next).max(pow2(-60) * last)).max(1.0);
            for q in 0..nq {
                let mut c = vec![X::W::ZERO; p]; if let Some(x) = &parts.x { c.copy_from_slice(&x[q * p..(q + 1) * p]); } else { for &i in &keep { poll.spend(p)?; let f = s.rhs[q * r + i].scale(Dd::ONE.div(s.sigma[i].mul(s.sigma[i]))); for (u, &v) in c.iter_mut().zip(&s.z[i * p..(i + 1) * p]) { *u = u.add(v.mul(f)); } } }
                let size = c.iter().fold(0.0, |s, v| s + v.hi().abs2()).sqrt(); let small = left_over(l, &a, &rhs[q * l..(q + 1) * l], &c, poll)?.sqrt(); let e = (pow2(-98) * (size + fs[q]) + tilt * fs[q]) * gap / last + 2.0 * off * gap * (size + small / last) / last;
                for (j, v) in c.into_iter().enumerate() { mid.c[q * p + j] = (v.scale(Dd::ONE.div(scl[j])), unit_of(j)); mid.err[q * p + j] = lg(e / scl[j].hi, unit_of(j)); }
            }
        }
    }
    let mut loose = false; let mut cov = None; let pairs = |i: usize, j: usize| unit_of(i) + unit_of(j) - 2 * (sp.sw - g.unit);
    if !cut && full {
        let ds: Vec<&[X::W]> = prj.iter().map(|v| &v.0[..]).collect();
        // (numbers with more exponent if the coefficients of the q_k leave the range of doubles)
        let r = match exact_basis::<X, X::W>(sp, b, &ex, &ds, &fs, want_cov, pairs, poll)? { Some(r) => r, None => exact_basis::<X, X::B<3>>(sp, b, &ex, &ds, &fs, want_cov, pairs, poll)?.ok_or(Error::Range)? };
        for (i, ((v, e), er)) in r.c.into_iter().zip(r.err).enumerate() { let s = unit_of(i % p); mid.c[i] = (v, e + s); mid.err[i] = er + s as f64; } cov = r.cov; if want_cov { loose |= r.off > pow2(-54); undecided |= !(r.off <= pow2(-26)); }
    } else if !cut {
        if off * s1 > 0.25 * sv.last().copied().unwrap_or(1.0) { undecided = true; }
        if rhs.is_empty() { rhs = right(&wide, &mut rest)?; } let f = qr(l, p, a.clone(), &rhs, p, 0.0, Some(&vec![0; p]), 2 * X::W::OPS, poll)?; if f.rank < p { return Err(Error::NoConvergence); }
        let kap = s1 / sv.last().copied().unwrap_or(1.0);
        for q in 0..nq {
            poll.spend(l * p)?; let x = back(&f.r, p, p, &f.qb[q * p..(q + 1) * p]); let mut c = vec![X::W::ZERO; p]; for (i, &g) in f.perm.iter().enumerate() { c[g] = x[i]; }
            let small = left_over(l, &a, &rhs[q * l..(q + 1) * l], &c, poll)?; rest[q] += small;
            let size = x.iter().fold(0.0, |s, v| s + v.hi().abs2()).sqrt(); let e = tilt * kap * fs[q] + pow2(-98) * (kap * (size + fs[q]) + kap * kap * small.sqrt()) + 2.0 * off * kap * (size + kap * small.sqrt());
            for (j, v) in c.into_iter().enumerate() { mid.c[q * p + j] = (v.scale(Dd::ONE.div(scl[j])), unit_of(j)); mid.err[q * p + j] = lg(e / scl[j].hi, unit_of(j)); }
        }
        if want_cov { let e = kap * (off + pow2(-98)); loose |= e > pow2(-54); undecided |= e > pow2(-26); }
        if want_cov { let inv = inverse(&f.r, p, 2 * X::W::OPS, poll)?; let mut u = vec![X::W::ZERO; p * p]; for j in 0..p { for i in 0..=j { u[j * p + f.perm[i]] = inv[j * p + i].scale(Dd::ONE.div(scl[f.perm[i]])); } } cov = Some(outer::<X, X::W>(&u, p, pairs, poll)?); }
    }
    // back to the units of x, y and w
    let size: Vec<f64> = fs.iter().map(|v| lg(*v, 0)).collect(); let done = finish(p, &mid, &sy, &size)?;
    for q in 0..nq { rest[q] = if done.lost[q] { residual(g.x, &g.ys[q], g.w, b, degs, &done.coef[q * p..(q + 1) * p], poll)?.shl(-2 * g.unit).f() } else { ldexp(rest[q], 2 * (sy[q] + sp.sw - g.unit)) }; }
    Ok(Raw { coef: done.coef, err: done.err, rest, rank, sv, cov, precise: !undecided && done.precise.iter().all(|v| *v), loose: loose || !cut && done.loose, lost: done.lost.iter().any(|v| *v) })
}
/// |b - A c|^2 for a matrix with k rows.
fn left_over<W: Wide>(k: usize, a: &[W], b: &[W], c: &[W], poll: &Poll) -> Result<f64, Error> {
    let mut r = b.to_vec(); if k > 0 { for (a, &c) in a.chunks_exact(k).zip(c) { poll.spend(2 * k)?; for (r, &a) in r.iter_mut().zip(a) { *r = r.sub(a.mul(c)); } } } Ok(r.iter().fold(0.0, |s, v| s + v.hi().abs2()))
}
/// Coefficients as v 2^e and the log2 of their estimated errors, for each d; the covariance; the log2 of the row norms of C.
pub(crate) struct Applied<X: Scalar> { pub c: Vec<(X::W, i64)>, pub err: Vec<f64>, pub cov: Option<Vec<X>>, pub rows: Vec<f64>, /// the largest error of a row of C over its norm
    pub off: f64 }
/// c = C d for each d, and the covariance C (I - E) C* if asked for; C: the q_k in the polynomials B_i / 2^ex[i]. None if a number in C overflows.
#[allow(clippy::too_many_arguments)]
pub(crate) fn exact_basis<X: Scalar, T: Lift<X::W>>(sp: &Space<X>, b: Basis, ex: &[i64], ds: &[&[X::W]], fs: &[f64], want_cov: bool, pairs: impl Fn(usize, usize) -> i64, poll: &Poll) -> Result<Option<Applied<X>>, Error> {
    let k = sp.k; let (c, f): (Vec<T>, Vec<T>) = (sp.to_basis(b, ex, false, poll)?, sp.to_basis(b, ex, true, poll)?); if !c.iter().chain(&f).all(|v| v.ok()) { return Ok(None); } let (mut out, mut err) = (Vec::new(), Vec::new());
    for (d, &size) in ds.iter().zip(fs) { let (v, e) = apply(sp, &c, &f, d, size, poll)?; if v.iter().any(|v| !v.0.hi().finite()) { return Ok(None); } out.extend(v); err.extend(e); }
    let rows: Vec<f64> = (0..k).map(|i| { let v: Vec<f64> = (i..k).map(|j| { let (v, e) = c[j * k + i].head(); lg(v.hi().size(), e) }).collect(); let far = most(v.iter().copied()); far + 0.5 * v.iter().map(|v| two(2.0 * (v - far))).sum::<f64>().log2() }).collect();
    let off = (0..k).fold(0.0f64, |w, i| { let d = most((i..k).map(|j| { let (v, e) = f[j * k + i].sub(c[j * k + i]).head(); lg(v.hi().size(), e) })); w.max(if d == f64::NEG_INFINITY { 0.0 } else { two(d - rows[i]) }) }) * SHADOW * k as f64;
    let cov = if want_cov { let c = half_right(sp, c, poll)?; if !c.iter().all(|v| v.ok()) { return Ok(None); } Some(outer(&c, k, pairs, poll)?) } else { None }; Ok(Some(Applied { c: out, err, cov, rows, off }))
}
/// C (I - (Q*Q - I)/2)
fn half_right<X: Scalar, T: Lift<X::W>>(sp: &Space<X>, c: Vec<T>, poll: &Poll) -> Result<Vec<T>, Error> {
    let k = sp.k; let mut out = c.clone();
    for j in 0..k { for l in 0..k { let g = sp.gram.hi[j * k + l].scale(-0.5); if g == X::ZERO { continue; } poll.spend(2 * (l + 1) * T::OPS)?; let g: T = up(g); for i in 0..=l { out[j * k + i] = out[j * k + i].add(c[l * k + i].mul(g)); } } }
    Ok(out)
}

/// Any S: real nodes are treated as such, with the parts of y apart.
fn fit<S: Scalar>(x: &[S], y: &[S], nrhs: usize, b: Basis, degs: &[usize], o: &Options, cancel: Cancel) -> Result<NumpyFit<S>, Error> {
    let (m, p) = (x.len(), degs.len()); let n = match degs.last() { Some(&n) => n, None => return Err(Error::Degrees) }; sizes::<S>(m, y.len(), nrhs, n)?;
    if let Some(w) = o.w { if w.len() != m { return Err(Error::Dimension); } if w.iter().any(|v| !v.is_finite()) { return Err(Error::NotFinite); } }
    if x.iter().any(|v| !v.finite()) { return Err(Error::NotFinite); }
    let rcond = o.rcond.unwrap_or(m as f64 * EPS); if rcond.is_nan() { return Err(Error::Rcond); }
    let poll = Poll::new(cancel); poll.now()?; let at = used(o.w); poll.spend(m)?; let xu = pick(x, &at); poll.spend(m)?; let wu = o.w.map(|w| pick(w, &at)); let w = wu.as_deref(); // (nodes of weight 0 are left out here)
    let mut bad = Vec::with_capacity(nrhs); for c in y.chunks_exact(m) { poll.spend(m)?; bad.push(c.iter().any(|v| !v.finite())); } let want = o.cov != Cov::None; let nan = S::new(f64::NAN, if complex::<S>() { f64::NAN } else { 0.0 });
    let (mut coef, mut err, mut rest, rank, sv, base, ok);
    // squares of such weights leave the range of doubles where their quotients don't: the covariance's two factors are then given for weights divided by 2^unit, which changes nothing in their product
    let unit = match w { Some(w) if o.cov == Cov::Scaled && !w.is_empty() => { let e = crate::num::expo(w.iter().fold(0.0f64, |a, b| a.max(b.abs()))); if e.abs() > 250 { e } else { 0 } } _ => 0 };
    poll.spend(m)?; if xu.iter().all(|v| v.is_real()) {
        poll.spend(m)?; let xr: Vec<f64> = xu.iter().map(|v| v.parts().0).collect(); let two = complex::<S>() as usize + 1; let mut ys = Vec::with_capacity(nrhs * two);
        for (c, &bad) in y.chunks_exact(m).zip(&bad) { for part in 0..two { poll.spend(m)?; let f = |v: S| if bad { 0.0 } else if part == 0 { v.parts().0 } else { v.parts().1 }; ys.push(match &at { None => c.iter().map(|&v| f(v)).collect::<Vec<f64>>(), Some(i) => i.iter().map(|&i| f(c[i])).collect() }); } }
        let r = solve::<f64>(&Data { x: &xr, ys: &ys, w, m, unit }, b, degs, rcond, want, &poll)?;
        if two == 1 { coef = r.coef.iter().map(|&v| S::new(v, 0.0)).collect::<Vec<S>>(); err = r.err; rest = r.rest; }
        else { coef = Vec::with_capacity(p * nrhs); err = Vec::with_capacity(p * nrhs); rest = Vec::with_capacity(nrhs);
            for s in 0..nrhs { for i in 0..p { let (a, c) = (2 * s * p + i, (2 * s + 1) * p + i); coef.push(S::new(r.coef[a], r.coef[c])); err.push(r.err[a] + r.err[c]); } rest.push(r.rest[2 * s] + r.rest[2 * s + 1]); } }
        rank = r.rank; sv = r.sv; base = r.cov.map(|c| c.iter().map(|&v| S::new(v, 0.0)).collect::<Vec<S>>()); ok = r.precise;
    } else {
        let mut ys: Vec<Vec<S>> = Vec::with_capacity(nrhs); for (c, &bad) in y.chunks_exact(m).zip(&bad) { poll.spend(m)?; ys.push(if bad { vec![S::ZERO; xu.len()] } else { pick(c, &at) }); }
        let r = solve::<S>(&Data { x: &xu, ys: &ys, w, m, unit }, b, degs, rcond, want, &poll)?; coef = r.coef; err = r.err; rest = r.rest; rank = r.rank; sv = r.sv; base = r.cov; ok = r.precise;
    }
    for (s, &bad) in bad.iter().enumerate() { if bad { for i in 0..p { coef[s * p + i] = nan; err[s * p + i] = f64::NAN; } rest[s] = f64::NAN; } }
    let cov = match (o.cov, base) { (Cov::None, _) => Err(CovError::NotAsked), (Cov::Scaled, _) if m <= p => Err(CovError::TooFewPoints), (_, None) if rank < p => Err(CovError::RankDeficient), (_, None) => Err(CovError::Imprecise),
        (c, Some(base)) => Ok(Covariance { base, factor: rest.iter().map(|&r| if c == Cov::Scaled { r / (m - p) as f64 } else { 1.0 }).collect() }) };
    Ok(NumpyFit { coef, coef_error: err, residuals: if rank == p && m > p { Some(rest.iter().map(|v| ldexp(*v, 2 * unit)).collect()) } else { None }, rank, singular_values: sv, rcond, rank_warning: rank != p, cov, precise: ok })
}

/// numpy.polyfit(x, y, deg, rcond, full, w, cov): y has nrhs columns of x.len() values. Coefficients by columns, highest power first.
pub fn numpy_polyfit<S: Scalar>(x: &[S], y: &[S], nrhs: usize, deg: usize, opts: &Options, cancel: Cancel) -> Result<NumpyFit<S>, Error> {
    sizes::<S>(x.len(), y.len(), nrhs, deg)?; let degs: Vec<usize> = (0..=deg).collect(); let mut f = fit(x, y, nrhs, Basis::Power, &degs, opts, cancel)?; let p = deg + 1;
    for c in f.coef.chunks_exact_mut(p) { c.reverse(); } for c in f.coef_error.chunks_exact_mut(p) { c.reverse(); }
    if let Ok(c) = &mut f.cov { c.base.reverse(); }
    Ok(f)
}
/// (offset, scale) of the linear map from `domain` to `window`, as numpy.polynomial.polyutils.mapparms.
pub fn map_params<S: Scalar>(domain: [S; 2], window: [S; 2]) -> Result<(S, S), Error> {
    if domain.iter().chain(&window).any(|v| !v.finite()) { return Err(Error::Domain); }
    let len = domain[1].sub(domain[0]); if len == S::ZERO || !len.finite() { return Err(Error::Domain); }
    let div = |a: S| if len.is_real() { let (r, i) = a.parts(); let l = len.parts().0; S::new(r / l, i / l) } else {
        // (scaled, so that the square can't overflow)
        let e = { let (r, i) = len.parts(); crate::num::expo(r.abs().max(i.abs())) }; let s = |v: S, e: i64| { let (r, i) = v.parts(); S::new(ldexp(r, e), ldexp(i, e)) }; let l = s(len, -e);
        s(a, -e).mul(l.conj()).scale(1.0 / l.abs2()) };
    let (off, scl) = (div(domain[1].mul(window[0]).sub(domain[0].mul(window[1]))), div(window[1].sub(window[0])));
    if off.finite() && scl.finite() { Ok((off, scl)) } else { Err(Error::Domain) }
}
/// numpy.polynomial's `X.fit(x, y, degs, domain, rcond, w=w, window=window)`: `degs` in any order, repeated ones count once. `domain` None: the smallest interval (complex: rectangle) with the nodes, one wider on each side
/// if that is a point. `window` None: the class's. For `chebfit(x, y, deg)` and the like, which don't map, pass equal domain and window. Coefficients by columns, lowest degree first.
#[allow(clippy::too_many_arguments)]
pub fn numpy_series_fit<S: Scalar>(basis: Basis, x: &[S], y: &[S], nrhs: usize, degs: &[usize], domain: Option<[S; 2]>, window: Option<[S; 2]>, opts: &Options, cancel: Cancel) -> Result<SeriesFit<S>, Error> {
    let mut d = degs.to_vec(); d.sort_unstable(); d.dedup(); let n = match d.last() { Some(&n) => n, None => return Err(Error::Degrees) };
    sizes::<S>(x.len(), y.len(), nrhs, n)?; if x.iter().any(|v| !v.finite()) { return Err(Error::NotFinite); }
    let window = window.unwrap_or(basis.numpy_domain().map(|v| S::new(v, 0.0)));
    let domain = domain.unwrap_or_else(|| {
        let (mut lo, mut hi) = (x[0].parts(), x[0].parts()); for v in x { let (r, i) = v.parts(); lo = (lo.0.min(r), lo.1.min(i)); hi = (hi.0.max(r), hi.1.max(i)); }
        if lo == hi { lo.0 -= 1.0; hi.0 += 1.0; } [S::new(lo.0, lo.1), S::new(hi.0, hi.1)] });
    let same = domain == window; let (offset, scale) = if same { (S::ZERO, S::new(1.0, 0.0)) } else { map_params(domain, window)? };
    let t: Vec<S> = if same { x.to_vec() } else { x.iter().enumerate().map(|(i, &v)| { let t = offset.add(scale.mul(v)); if !t.finite() && opts.w.is_some_and(|w| w.get(i) == Some(&0.0)) { S::ZERO } else { t } }).collect() }; // (a node of weight 0 counts for nothing, also where the map overflows)
    let mut f = fit(&t, y, nrhs, basis, &d, opts, cancel)?;
    if d.len() < n + 1 { let (p, mut c, mut e) = (d.len(), vec![S::ZERO; (n + 1) * nrhs], vec![0.0; (n + 1) * nrhs]);
        for s in 0..nrhs { for (i, &g) in d.iter().enumerate() { c[s * (n + 1) + g] = f.coef[s * p + i]; e[s * (n + 1) + g] = f.coef_error[s * p + i]; } } f.coef = c; f.coef_error = e; }
    Ok(SeriesFit { basis, fit: f, domain, window, offset, scale })
}
