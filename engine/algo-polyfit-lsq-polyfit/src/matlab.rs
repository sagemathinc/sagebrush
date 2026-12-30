//! MATLAB polyfit: no singular value is cut; S.R, S.df, S.normr, S.rsquared, mu.
use crate::basis::Basis;
use crate::big::{down, lg, up, Big, Lift};
use crate::deep::{affordable, finish, horner, residual, two, Deep, Long, Mid, L};
use crate::dense::{back, inverse, qr};
use crate::eval::polyval;
use crate::num::{expo, ldexp, pow2, scale2, Dd, Num, RealNum, Scalar, Wide, EPS};
use crate::numpy::{exact_basis, small};
use crate::space::{fsize, most, top, Space};
use crate::{complex, pieces, sizes, Cancel, Error, Poll};

/// Which minimiser, when there are fewer distinct nodes than coefficients.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum RankDeficient { /// the basic solution of a column-pivoted QR
    #[default]
    Basic, /// the one of degree less than the number of distinct nodes
    LowestDegree }
/// MATLAB's S.
#[derive(Clone, Debug)]
pub struct Stats<S> {
    /// upper triangular, `rows` x (n+1) by columns, for the powers from the highest down
    pub r: Vec<S>,
    pub rows: usize,
    /// V(:, perm) = Q R; the identity unless the fit is rank deficient
    pub perm: Vec<usize>,
    pub df: usize,
    pub normr: f64,
    pub rsquared: f64,
}
enum Model<S: Scalar> { /// only p itself
    None, /// the coefficients in the q_k, for each part of y, and their power of 2
    Real(Space<f64>, Vec<Vec<Dd>>, i64), Own(Space<S>, Vec<S::W>, i64), LongReal(Long<f64>), LongOwn(Long<S>) }
pub struct MatlabFit<S: Scalar> {
    /// highest power first
    pub p: Vec<S>,
    pub s: Stats<S>,
    /// (mean, standard deviation), or (0, 1)
    pub mu: (S, f64),
    /// estimated absolute errors of p (not a bound); infinite where nothing is known
    pub coef_error: Vec<f64>,
    /// distinct nodes < n + 1: p is not unique
    pub rank_deficient: bool,
    /// not `rank_deficient`, but the powers are dependent to about working precision (`collinearity` >= 1/(max(m, n+1) 2^-52)): p is badly determined by y, not badly computed
    pub ill_conditioned: bool,
    /// max over j of norm(V_j) sqrt(((V*V)^-1)_jj): a lower bound for the condition number of V with columns scaled to norm 1; infinite if rank deficient or beyond the range of doubles
    pub collinearity: f64,
    /// normalization was asked for and all nodes are equal
    pub degenerate_scale: bool,
    /// as in `NumpyFit`
    pub precise: bool,
    model: Model<S>,
    /// norm of y / 2^e, for the error estimates
    size: f64,
}
impl<S: Scalar> std::fmt::Debug for MatlabFit<S> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result { f.debug_struct("MatlabFit").field("p", &self.p).field("s", &self.s).field("mu", &self.mu).field("precise", &self.precise).finish() }
}

/// (mean, standard deviation with N - 1) of finite numbers, sums in double-double.
fn mean_std<S: Scalar>(x: &[S], poll: &Poll) -> Result<(S, f64), Error> {
    let far = top(x); poll.spend(x.len())?; if far == 0.0 { return Ok((S::ZERO, 0.0)); }
    let e = expo(far) + 1; let m = Dd::of(x.len() as f64); let (mean, sum) = centred(x, e, poll)?;
    let sd = if x.len() < 2 { 0.0 } else { ldexp(sum.div(m.sub(Dd::ONE)).sqrt().f(), e) }; let c = mean.hi(); let (r, i) = c.parts(); Ok((S::new(ldexp(r, e), ldexp(i, e)), sd))
}
/// (mean, sum |x - mean|^2) of x / 2^e. Exactly 0 if all are equal.
fn centred<S: Scalar>(x: &[S], e: i64, poll: &Poll) -> Result<(S::W, Dd), Error> {
    let t = |v: S| { let (r, i) = v.parts(); S::new(ldexp(r, -e), ldexp(i, -e)) }; let n = Dd::of(x.len() as f64); if x.iter().all(|v| *v == x[0]) { return Ok((S::W::of_s(t(x[0])), Dd::ZERO)); }
    let mut s = S::W::ZERO; for r in pieces(x.len(), poll) { s = x[r?].iter().fold(s, |s, &v| s.add(S::W::of_s(t(v)))); } let mean = s.scale(Dd::ONE.div(n));
    let mut s = Dd::ZERO; for r in pieces(x.len(), poll) { s = x[r?].iter().fold(s, |s, &v| s.add(S::W::of_s(t(v)).sub(mean).abs2())); } Ok((mean, s))
}

struct Raw<X: Scalar> { p: Vec<X>, err: Vec<f64>, r: Vec<X>, rows: usize, perm: Vec<usize>, rest: Big<3>, coll: f64, precise: bool, loose: bool, model: Option<Part<X>>, size: f64 }
/// `Model` before the parts of a complex y are put together.
enum Part<X: Scalar> { Space(Vec<Vec<X::W>>, i64), Long(Long<X>) }

/// `ys`: y, or its real and imaginary parts.
fn solve<X: Scalar>(x: &[X], sp: &Space<X>, ys: &[Vec<X>], n: usize, rule: RankDeficient, poll: &Poll) -> Result<Raw<X>, Error> {
    let quick = if sp.short() { None } else { Some(shallow(x, sp, ys, n, rule, poll)) };
    if let Some(Ok((r, lost))) = &quick { if r.precise && !(r.loose && small::<X>(x.len(), n + 1, ys.len())) || *lost { return quick.unwrap_or(Err(Error::Range)).map(|r| r.0); } } if let Some(Err(e)) = &quick { if !matches!(e, Error::NoConvergence) { return Err(*e); } }
    if affordable::<X>(x.len(), n + 1, ys.len()) { if let Some(r) = long(x, sp, ys, n, rule, poll)? { return Ok(r); } }
    match quick { Some(r) => r.map(|r| r.0), None => { let (mut r, _) = shallow(x, sp, ys, n, rule, poll)?; r.precise = false; r.err.fill(f64::INFINITY); r.model = None; r.coll = f64::INFINITY; Ok(r) } }
}
/// In double-double. Also: has rounding at the end of the range changed p?
fn shallow<X: Scalar>(x: &[X], sp: &Space<X>, ys: &[Vec<X>], n: usize, rule: RankDeficient, poll: &Poll) -> Result<(Raw<X>, bool), Error> {
    let (k, p, nq) = (sp.k, n + 1, ys.len()); let full = k == p; let b = Basis::Power;
    let mut mat = sp.from_basis(b, n, !full, poll)?; sp.half(k, &mut mat.c, poll)?;
    // the highest power first
    let mut a = Vec::with_capacity(k * p); for j in (0..p).rev() { a.extend_from_slice(&mat.c[j * k..(j + 1) * k]); } let ex: Vec<i64> = (0..p).map(|j| mat.ex[n - j] + sp.e * (n - j) as i64).collect();
    let mut prj = Vec::new(); for y in ys { prj.push(sp.project(y, k, poll)?); } let mut rhs = Vec::new(); for v in &prj { rhs.extend_from_slice(&v.0); } sp.half(k, &mut rhs, poll)?;
    let norms: Vec<f64> = a.chunks_exact(k.max(1)).map(|c| c.iter().fold(0.0, |s, v| s + v.hi().abs2()).sqrt()).collect();
    let f = qr(k, p, a, &rhs, k, if full { 0.0 } else { pow2(-88) }, if full { None } else { Some(&ex) }, 2 * X::W::OPS, poll)?; if full && f.rank < k { return Err(Error::NoConvergence); }
    let mut r = Vec::with_capacity(f.r.len()); for (j, &c) in f.perm.iter().enumerate() { for i in 0..f.rank { let v = scale2(f.r[j * f.rank + i], ex[c]).hi(); if !v.finite() { return Err(Error::Range); } r.push(v); } }
    let fs: Vec<f64> = prj.iter().map(|v| fsize(&v.0, v.1)).collect(); let sy: Vec<i64> = prj.iter().map(|v| v.2).collect(); let mut coll = f64::INFINITY;
    let mut mid = Mid { c: vec![(X::W::ZERO, 0); p * nq], err: vec![f64::NEG_INFINITY; p * nq], norm: (0..p).map(|j| lg(norms.get(j).copied().unwrap_or(0.0), ex[j])).collect() };
    if full || rule == RankDeficient::LowestDegree {
        let ds: Vec<&[X::W]> = prj.iter().map(|v| &v.0[..]).collect(); let none = |_, _| 0; let ez = &mat.ex[..k];
        let r = match exact_basis::<X, X::W>(sp, b, ez, &ds, &fs, false, none, poll)? { Some(r) => r, None => exact_basis::<X, X::B<3>>(sp, b, ez, &ds, &fs, false, none, poll)?.ok_or(Error::Range)? };
        for (i, ((v, e), er)) in r.c.into_iter().zip(r.err).enumerate() { let (q, j) = (i / k, i % k); let s = -ez[j] - sp.e * j as i64; mid.c[q * p + n - j] = (v, e + s); mid.err[q * p + n - j] = er + s as f64; }
        if full { coll = two(most((0..p).map(|i| r.rows[i] + lg(norms[n - i], 0)))); }
    } else {
        // |R^-1| in the scaled columns times one double-double error
        let r = f.rank; let inv = inverse(&f.r, r, 2 * X::W::OPS, poll)?; let worst = sp.rho.iter().chain(&mat.err).fold(pow2(-98), |a, b| a.max(*b)); let row: Vec<f64> = (0..r).map(|i| (i..r).fold(0.0, |s, j| s + inv[j * r + i].hi().size())).collect();
        for q in 0..nq { let x = back(&f.r, r, r, &f.qb[q * r..(q + 1) * r]); let all = fs[q] + x.iter().enumerate().fold(0.0, |s, (i, v)| s + v.hi().size() * norms[f.perm[i]]); for (i, v) in x.into_iter().enumerate() { let g = f.perm[i]; mid.c[q * p + g] = (v, -ex[g]); mid.err[q * p + g] = lg(16.0 * p as f64 * row[i] * worst * all, -ex[g]); } }
    }
    let size: Vec<f64> = fs.iter().map(|v| lg(*v, 0)).collect(); let done = finish(p, &mid, &sy, &size)?; let lost = done.lost.iter().any(|v| *v); let degs: Vec<usize> = (0..p).collect(); let mut rest = Big::<3>::ZERO;
    for q in 0..nq { rest = rest.add(if done.lost[q] { let c: Vec<X> = done.coef[q * p..(q + 1) * p].iter().rev().copied().collect(); residual(x, &ys[q], None, b, &degs, &c, poll)? } else { Big::lift(prj[q].1).shl(2 * sy[q]) }); }
    let e = sy.iter().copied().max().unwrap_or(0); let ds = prj.iter().map(|(d, _, q)| d.iter().map(|v| scale2(*v, q - e)).collect()).collect();
    let model = if full || rule == RankDeficient::LowestDegree { Some(Part::Space(ds, e)) } else { None }; let total = prj.iter().zip(&fs).map(|(v, f)| ldexp(*f, v.2 - e)).sum();
    Ok((Raw { p: done.coef, err: done.err, r, rows: f.rank, perm: f.perm.clone(), rest, coll, precise: f.rank == k && done.precise.iter().all(|v| *v), loose: full && done.loose, model, size: total }, lost))
}
/// In long arithmetic; None if that isn't enough either.
fn long<X: Scalar>(x: &[X], sp: &Space<X>, ys: &[Vec<X>], n: usize, rule: RankDeficient, poll: &Poll) -> Result<Option<Raw<X>>, Error> {
    let (p, want, nq) = (n + 1, sp.want, ys.len()); let full = want == p; let b = Basis::Power; let degs: Vec<usize> = (0..p).collect(); let exact = sp.simple && sp.distinct == want;
    let d = Deep::new(x, ys, None, b, &degs, if full { None } else { Some(true) }, true, want, poll)?; if d.f.rank < want { return Ok(None); }
    let mut r = Vec::with_capacity(d.f.r.len()); for (j, &c) in d.f.perm.iter().enumerate() { for i in 0..want { let v = down::<X::W, _>(d.f.r[j * want + i], d.ex[c]); if !v.finite() { return Err(Error::Range); } r.push(v); } } let perm = d.f.perm.clone();
    let (d, low) = if full || rule == RankDeficient::Basic { (d, p) } else { (Deep::new(x, ys, None, b, &degs[..want], None, true, want, poll)?, want) }; if d.f.rank < want { return Ok(None); }
    let (c, rest, err, inv) = d.basic(exact, poll)?; let small = d.mid(&c, &err); let head = p - low;
    // (columns of degree >= want are 0 for the solution of lowest degree)
    let mut mid = Mid::<X> { c: vec![(X::W::ZERO, 0); p * nq], err: vec![f64::NEG_INFINITY; p * nq], norm: vec![0.0; p] }; for q in 0..nq { for j in 0..low { mid.c[q * p + head + j] = small.c[q * low + j]; mid.err[q * p + head + j] = small.err[q * low + j]; } } mid.norm[head..].copy_from_slice(&small.norm);
    let size: Vec<f64> = d.size.iter().map(|v| v.log2() as f64 + 1.0).collect(); let done = finish(p, &mid, &vec![0; nq], &size)?;
    for q in 0..nq { let of = |j: usize| lg(mid.c[q * p + j].0.hi().size(), mid.c[q * p + j].1) + mid.norm[j]; let big = (0..p).fold(size[q], |a, j| a.max(of(j))); if (0..p).any(|j| mid.err[q * p + j] + mid.norm[j] > big - 60.0) { return Ok(None); } }
    // the squares of norm(V_j) = norm(R_j) and of row j of R^-1, both in the scaled columns
    let coll = if full { (0..p).fold(0.0, |a: f64, i| { let v = (0..=i).fold(Big::ZERO, |s: Big<L>, j| s.add(d.f.r[i * p + j].abs2())); a.max((i..p).fold(Big::ZERO, |s: Big<L>, j| s.add(inv[j * p + i].abs2())).mul(v).sqrt().f()) }) } else { f64::INFINITY };
    let mut sum = Big::<3>::ZERO; for q in 0..nq { sum = sum.add(if done.lost[q] { let c: Vec<X> = done.coef[q * p..(q + 1) * p].iter().rev().copied().collect(); residual(x, &ys[q], None, b, &degs, &c, poll)? } else { let (v, e) = rest[q].head(); Big::lift(v).shl(e) }); }
    let c: Vec<_> = c.iter().enumerate().map(|(i, v)| v.shl(-d.ex[i % low])).collect(); let err = small.err; let precise = done.precise.iter().all(|v| *v);
    Ok(Some(Raw { p: done.coef, err: done.err, r, rows: want, perm, rest: sum, coll, precise, loose: false, model: Some(Part::Long(Long { c, err, d, full })), size: 0.0 }))
}

/// `[p, S, mu] = polyfit(x, y, n)`; `normalize`: MATLAB does it when mu is asked for.
pub fn matlab_polyfit<S: Scalar>(x: &[S], y: &[S], n: usize, normalize: bool, rule: RankDeficient, cancel: Cancel) -> Result<MatlabFit<S>, Error> {
    let m = x.len(); sizes::<S>(m, y.len(), 1, n)?; let poll = Poll::new(cancel); poll.now()?; let p = n + 1; let nan = S::new(f64::NAN, if complex::<S>() { f64::NAN } else { 0.0 }); let df = m.saturating_sub(p);
    let blank = |mu: (S, f64), degenerate: bool| MatlabFit { p: vec![nan; p], s: Stats { r: vec![nan; if p <= 1024 { p * p } else { 0 }], rows: if p <= 1024 { p } else { 0 }, perm: (0..p).collect(), df, normr: f64::NAN, rsquared: f64::NAN }, mu, coef_error: vec![f64::NAN; p],
        rank_deficient: false, ill_conditioned: false, collinearity: f64::NAN, degenerate_scale: degenerate, precise: false, model: Model::None, size: 0.0 };
    if x.iter().any(|v| !v.finite()) { return Ok(blank(if normalize { (nan, f64::NAN) } else { (S::ZERO, 1.0) }, false)); }
    let mu = if normalize { mean_std(x, &poll)? } else { (S::ZERO, 1.0) };
    if normalize && !(mu.1 > 0.0) { return Ok(blank(mu, true)); }
    if !mu.1.is_finite() || !mu.0.finite() { return Err(Error::Range); }
    poll.spend(m)?; let t: Vec<S> = if normalize { x.iter().map(|&v| node(v, mu)).collect() } else { x.to_vec() }; poll.spend(m)?; if t.iter().any(|v| !v.finite()) { return Err(Error::Range); }
    poll.spend(m)?; let bad = y.iter().any(|v| !v.finite()); let y0 = |v: &S| if bad { S::ZERO } else { *v };
    let mut f = blank(mu, false); f.rank_deficient = true; let rest; let distinct;
    fn put<X: Scalar, S: Scalar>(f: &mut MatlabFit<S>, o: &Raw<X>, up: impl Fn(X) -> S) -> Big<3> { f.s.r = o.r.iter().map(|&v| up(v)).collect(); f.s.rows = o.rows; f.s.perm = o.perm.clone(); f.collinearity = o.coll; f.precise = o.precise; f.size = o.size; o.rest }
    poll.spend(m)?; if t.iter().all(|v| v.is_real()) {
        poll.spend(m)?; let tr: Vec<f64> = t.iter().map(|v| v.parts().0).collect(); let sp = Space::new(&tr, None, n, false, &poll)?; poll.spend(m)?; let mut ys = vec![y.iter().map(|v| y0(v).parts().0).collect::<Vec<f64>>()]; if complex::<S>() { ys.push(y.iter().map(|v| y0(v).parts().1).collect()); }
        let o = solve(&tr, &sp, &ys, n, rule, &poll)?; let two = ys.len() == 2; rest = put(&mut f, &o, |v| S::new(v, 0.0)); distinct = sp.distinct;
        f.p = (0..p).map(|i| S::new(o.p[i], if two { o.p[p + i] } else { 0.0 })).collect(); f.coef_error = (0..p).map(|i| o.err[i] + if two { o.err[p + i] } else { 0.0 }).collect();
        f.model = match o.model { Some(Part::Space(d, e)) => Model::Real(sp, d, e), Some(Part::Long(l)) => Model::LongReal(l), None => Model::None };
    } else {
        let sp = Space::new(&t, None, n, false, &poll)?; let ys = vec![y.iter().map(y0).collect::<Vec<S>>()]; let o = solve(&t, &sp, &ys, n, rule, &poll)?; rest = put(&mut f, &o, |v| v); distinct = sp.distinct; f.p = o.p; f.coef_error = o.err;
        f.model = match o.model { Some(Part::Space(mut d, e)) => Model::Own(sp, d.pop().unwrap_or_default(), e), Some(Part::Long(l)) => Model::LongOwn(l), None => Model::None };
    }
    f.rank_deficient = distinct < p; f.ill_conditioned = distinct >= p && !(f.collinearity < 1.0 / (m.max(p) as f64 * EPS));
    if bad { f.p = vec![nan; p]; f.coef_error = vec![f64::NAN; p]; f.precise = false; f.model = Model::None; return Ok(f); }
    f.s.normr = rest.sqrt().f(); if !f.s.normr.is_finite() { return Err(Error::Range); }
    let far = top(y); let e = if far > 0.0 { expo(far) + 1 } else { 0 }; let tot = Big::<3>::lift(centred(y, e, &poll)?.1).shl(2 * e); if !tot.is_zero() { f.s.rsquared = Big::of(1.0).sub(rest.div(tot)).f(); }
    Ok(f)
}
/// (x - mu1) / mu2 in doubles.
pub(crate) fn node<S: Scalar>(x: S, mu: (S, f64)) -> S { let (r, i) = x.sub(mu.0).parts(); S::new(r / mu.1, i / mu.1) }

/// The recurrence of a real space at a point of a bigger field.
fn run_real<S: Scalar, T: Lift<S::W>>(sp: &Space<f64>, t: T) -> Vec<T> {
    let r = |x: Dd| T::real(T::lift_real(x)); let mut v: Vec<T> = Vec::with_capacity(sp.k); if sp.k == 0 { return v; } v.push(r(Dd::of(sp.gamma[0])));
    for q in 0..sp.k - 1 { let mut s = T::ZERO; let mut own = T::ZERO; for &(j, h) in &sp.h[q] { if j == q { own = r(h); } else { s = s.sub(v[j].mul(r(h))); } } let u = t.sub(own).mul(v[q]).add(s).mul(r(Dd::of(sp.gamma[q + 1]))); v.push(u); } v
}
/// The value of a real fit with a complex y at t, |q(t)|^2 and the estimated error.
fn real_at<S: Scalar, T: Lift<S::W>>(sp: &Space<f64>, ds: &[Vec<Dd>], e: i64, t: S::W, size: f64) -> (S, f64, f64, f64) {
    let v = run_real::<S, T>(sp, T::lift(t)); let mut s = T::ZERO; for (i, d) in ds.iter().enumerate() { let unit: T = up(S::new((i == 0) as u8 as f64, (i == 1) as u8 as f64)); for (&a, &b) in d.iter().zip(&v) { s = s.add(b.mul(T::real(T::lift_real(a))).mul(unit)); } }
    let h: Vec<S> = v.iter().map(|&v| down::<S::W, T>(v, 0)).collect(); let mut q = h.iter().fold(0.0, |s, v| s + v.abs2()); for j in 0..sp.k { for i in 0..sp.k { q -= h[i].mul(h[j].conj()).parts().0 * sp.gram.hi[j * sp.k + i]; } }
    (down::<S::W, T>(s, e), q, ldexp(h.iter().zip(&sp.rho).fold(0.0, |s, (v, r)| s + 16.0 * v.size() * (r + sp.k as f64 * pow2(-101)) * size), e), 32.0 * h.iter().zip(&sp.rho).fold(0.0, |s, (v, r)| s + v.size() * (r + sp.k as f64 * pow2(-101))) / q.max(1.0).sqrt() * (sp.k as f64).sqrt())
}
fn finite(v: f64) -> bool { v.is_finite() }

impl<S: Scalar> MatlabFit<S> {
    /// (y, delta, estimated error of y, estimated error of delta): the fit and delta at new points, `[y, delta] = polyval(p, x, S, mu)`, from the orthonormal polynomials or unrounded coefficients instead of p and R: no accuracy is lost to an ill-conditioned p or R, and y can differ from p at x by what rounding p does.
    /// delta is NaN for a rank-deficient fit; its error is NaN where it isn't a finite number. The value of a rank-deficient `Basic` fit computed in double-double comes from p itself, with the error p's own errors allow.
    #[allow(clippy::type_complexity)]
    pub fn predict(&self, x: &[S], cancel: Cancel) -> Result<(Vec<S>, Vec<f64>, Vec<f64>, Vec<f64>), Error> {
        let mut dr = Vec::with_capacity(x.len()); let (mut y, mut de, mut er) = (Vec::with_capacity(x.len()), Vec::with_capacity(x.len()), Vec::with_capacity(x.len())); let poll = Poll::new(cancel); poll.now()?;
        fn one<X: Scalar>(sp: &Space<X>, ds: &[&[X::W]], e: i64, t: X, size: f64, poll: &Poll) -> Result<(Vec<X>, f64, f64, f64), Error> { let (v, q, r, l) = sp.value(scale2(X::W::of_s(t), -sp.e), ds, size, poll)?; Ok((v.iter().map(|v| scale2(*v, e).hi()).collect(), q, r.iter().map(|r| ldexp(*r, e)).sum(), l)) }
        // how far the residual is off: it is that for a space tilted by the errors of the q_k
        let tilt = |rho: &[f64], e: i64| if self.s.normr > 0.0 { 2.0 * rho.iter().fold(0.0, |s, r| s + r * r).sqrt() * self.size / ldexp(self.s.normr, -e) } else { 0.0 };
        let tilt = match &self.model { Model::Real(sp, _, e) => tilt(&sp.rho, *e), Model::Own(sp, _, e) => tilt(&sp.rho, *e), _ => 0.0 };
        let floor = match &self.model { Model::LongReal(l) => l.residual_error(), Model::LongOwn(l) => l.residual_error(), _ => f64::NEG_INFINITY } - 0.5 * (self.s.df.max(1) as f64).log2();
        for &v in x {
            let t = if self.mu == (S::ZERO, 1.0) { v } else { node(v, self.mu) }; let full = !self.rank_deficient;
            let (value, q, e, l) = if !t.finite() { (S::new(f64::NAN, f64::NAN), f64::NAN, f64::NAN, f64::NAN) } else { match &self.model {
                Model::Real(sp, d, e) if t.is_real() => { let ds: Vec<&[Dd]> = d.iter().map(|d| &d[..]).collect(); let (v, q, r, l) = one(sp, &ds, *e, t.parts().0, self.size, &poll)?; (S::new(v[0], v.get(1).copied().unwrap_or(0.0)), q, r, l) }
                Model::Own(sp, d, e) => { let (v, q, r, l) = one(sp, &[&d[..]], *e, t, self.size, &poll)?; (v[0], q, r, l) }
                Model::Real(sp, d, e) => { poll.spend(16 * sp.terms() + sp.k * sp.k)?; let t = scale2(S::W::of_s(t), -sp.e); let r = real_at::<S, S::W>(sp, d, *e, t, self.size); if r.0.finite() && finite(r.1) && finite(r.2) { r } else { real_at::<S, S::B<3>>(sp, d, *e, t, self.size) } }
                Model::LongOwn(l) => { poll.spend(l.c.len() * (l.c.len() + 8) * <S::B<L> as Lift<S::W>>::OPS)?; let t = up::<S, S::B<L>>(t); let (v, e) = horner(&l.c, &l.err, t); (down::<S::W, _>(v, 0), if l.full { l.d.leverage(t, |v, e| v.shl(e), |v| v) } else { f64::NAN }, two(e), 0.0) }
                Model::LongReal(l) => { poll.spend(l.c.len() * (l.c.len() + 8) * <S::B<L> as Lift<S::W>>::OPS)?; let t = up::<S, S::B<L>>(t); let k = l.d.ex.len(); let mut s = S::B::<L>::ZERO; let mut er = 0.0;
                    for (i, (c, e)) in l.c.chunks_exact(k).zip(l.err.chunks_exact(k)).enumerate() { let c: Vec<S::B<L>> = c.iter().map(|&v| S::B::<L>::real(v)).collect(); let (v, e) = horner(&c, e, t); s = s.add(v.mul(up(S::new((i == 0) as u8 as f64, (i == 1) as u8 as f64)))); er += two(e); }
                    (down::<S::W, _>(s, 0), if l.full { l.d.leverage(t, |v, e| v.shl(e), S::B::<L>::real) } else { f64::NAN }, er, 0.0) }
                Model::None => { let v = polyval(&self.p, &[t], (S::ZERO, 1.0), cancel)?.pop().unwrap_or(S::ZERO); let r = Big::<3>::of(t.size()); (v, f64::NAN, if self.coef_error.iter().all(|e| e.is_finite()) { self.coef_error.iter().fold(Big::<3>::ZERO, |s, &e| s.mul(r).add(Big::of(e))).f() } else { self.coef_error.iter().fold(0.0, |s, e| s + e) }, f64::NAN) } } };
            y.push(value); let d = delta(self.s.normr, self.s.df, if full { q } else { f64::NAN }); de.push(d); dr.push(if d.is_finite() { d * (0.5 * l + tilt + (8 + self.p.len()) as f64 * EPS) + two(floor + 0.5 * (1.0 + q.max(0.0)).log2()) } else { f64::NAN }); er.push(e + EPS * value.size());
        }
        Ok((y, de, er, dr))
    }
}
/// normr / sqrt(df) * sqrt(1 + q); infinite for df = 0.
pub(crate) fn delta(normr: f64, df: usize, q: f64) -> f64 { if q.is_nan() || normr.is_nan() { f64::NAN } else if df == 0 { f64::INFINITY } else if normr == 0.0 { 0.0 } else { normr / (df as f64).sqrt() * (1.0 + q.max(0.0)).sqrt() } }
