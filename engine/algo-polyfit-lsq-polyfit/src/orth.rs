//! Vandermonde with Arnoldi as a fit in its own right, and R's poly().
use crate::basis::Basis;
use crate::big::{down, lg, up, Big, Lift};
use crate::deep::{affordable, horner, two, Deep, Long, L};
use crate::num::{ldexp, scale2, Dd, Num, RealNum, Scalar, Wide};
use crate::space::{fsize, pick, used, Space};
use crate::{pieces, sizes, Cancel, Error, Poll};

/// A least-squares polynomial given by its coefficients in polynomials orthonormal on the data: usable at any degree.
pub struct OrthFit<S: Scalar> {
    model: Model<S>,
    /// the least weighted sum of squares, square root (of the fit that was found, if `precise` is false)
    pub norm_residual: f64,
    /// min(degree, distinct nodes of nonzero weight - 1); less only if `precise` is false
    pub degree: usize,
    /// false: some nodes are too close together, or some weights too small, for the arithmetic: look at the estimated errors, which are infinite if the polynomial has a lower degree than it should
    pub precise: bool,
    short: bool,
}
enum Model<S: Scalar> { /// coefficients in the q_k, times 2^sy; the norm of the data
    Space(Space<S>, Vec<S::W>, i64, f64), Long(Long<S>) }
impl<S: Scalar> std::fmt::Debug for OrthFit<S> { fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result { write!(f, "OrthFit(degree {}, residual {}, precise {})", self.degree, self.norm_residual, self.precise) } }
/// `polyfitA(x, f, n)` with weights on the residuals. With fewer than n + 1 distinct nodes the degree is lowered to interpolate. At least one weight must be nonzero (`Err(Empty)`).
pub fn orth_fit<S: Scalar>(x: &[S], y: &[S], w: Option<&[f64]>, n: usize, cancel: Cancel) -> Result<OrthFit<S>, Error> {
    sizes::<S>(x.len(), y.len(), 1, n)?; if let Some(w) = w { if w.len() != x.len() { return Err(Error::Dimension); } if w.iter().any(|v| !v.is_finite()) { return Err(Error::NotFinite); } if w.iter().all(|v| *v == 0.0) { return Err(Error::Empty); } }
    if x.iter().chain(y).any(|v| !v.finite()) { return Err(Error::NotFinite); } let poll = Poll::new(cancel); poll.now()?;
    let at = used(w); let (x, y) = (pick(x, &at), pick(y, &at)); let w = w.map(|w| pick(w, &at)); let w = w.as_deref();
    let sp = Space::new(&x, w, n, false, &poll)?; let range = |v: f64| if v.is_finite() { Ok(v) } else { Err(Error::Range) };
    let vague = sp.short() || sp.rho.iter().any(|r| *r > crate::num::pow2(-40)); // (errors of the q_k that show at nodes of small weight)
    if vague && affordable::<S>(x.len(), sp.want, 1) {
        // nodes too close together for double-double
        let degs: Vec<usize> = (0..sp.want).collect(); let d = Deep::new(&x, std::slice::from_ref(&y), w, Basis::Power, &degs, None, true, sp.want, &poll)?;
        if d.f.rank == sp.want { let (c, rest, err, _) = d.basic(sp.simple && sp.distinct == sp.want, &poll)?; let small = d.mid(&c, &err); let size = |i: usize| lg(small.c[i].0.hi().size(), small.c[i].1) + small.norm[i]; let big = (0..sp.want).fold(d.size[0].log2() as f64, |a, i| a.max(size(i)));
            if (0..sp.want).all(|i| small.err[i] + small.norm[i] <= big - 60.0) { let c = c.iter().zip(&d.ex).map(|(v, e)| v.shl(-e)).collect(); return Ok(OrthFit { norm_residual: range(rest[0].sqrt().f())?, degree: sp.want - 1, precise: true, short: false, model: Model::Long(Long { c, err: small.err, d, full: true }) }); } }
    }
    let (d, rest, sy) = sp.project(&y, sp.k, &poll)?; Ok(OrthFit { norm_residual: range(ldexp(rest.sqrt().f(), sy + sp.sw))?, degree: sp.k.max(1) - 1, precise: !vague, short: sp.short(), model: Model::Space(sp, d.clone(), sy, fsize(&d, rest)) })
}
impl<S: Scalar> OrthFit<S> {
    /// `polyvalA`: values at new points and their estimated absolute errors. NaN at points that are not finite.
    pub fn eval(&self, x: &[S], cancel: Cancel) -> Result<(Vec<S>, Vec<f64>), Error> {
        let poll = Poll::new(cancel); poll.now()?; let (mut out, mut err) = (Vec::with_capacity(x.len()), Vec::with_capacity(x.len()));
        for &v in x {
            let (v, e) = if !v.finite() { (S::new(f64::NAN, f64::NAN), f64::NAN) } else { match &self.model {
                Model::Space(sp, d, sy, size) => { let (v, _, e, _) = sp.value(scale2(S::W::of_s(v), -sp.e), &[&d[..]], *size, &poll)?; (scale2(v[0], *sy).hi(), if self.short { f64::INFINITY } else { ldexp(e[0], *sy) }) }
                Model::Long(l) => { poll.spend(4 * l.c.len() * <S::B<L> as Lift<S::W>>::OPS)?; let (v, e) = horner(&l.c, &l.err, up::<S, S::B<L>>(v)); (down::<S::W, _>(v, 0), two(e)) } } };
            out.push(v); err.push(e + crate::EPS * v.size());
        }
        Ok((out, err))
    }
}
/// R's `poly(x, degree)`.
pub struct RPoly {
    sp: Space<f64>,
    /// m x degree by columns: orthonormal, orthogonal to the constants
    pub z: Vec<f64>,
    pub alpha: Vec<f64>,
    /// 1, m, and the sums of squares of the monic orthogonal polynomials (0 where they are below the range of doubles)
    pub norm2: Vec<f64>,
}
impl std::fmt::Debug for RPoly { fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result { write!(f, "RPoly(alpha {:?}, norm2 {:?})", self.alpha, self.norm2) } }
/// degree >= 1 and less than the number of distinct x, as R demands (`Err(Degrees)`). `Err(TooClose)`: enough distinct x, but some so close together that double-double can't tell the polynomials apart.
pub fn r_poly(x: &[f64], degree: usize, cancel: Cancel) -> Result<RPoly, Error> {
    sizes::<f64>(x.len(), 0, 0, degree)?; if x.iter().any(|v| !v.is_finite()) { return Err(Error::NotFinite); } if degree == 0 { return Err(Error::Degrees); }
    let poll = Poll::new(cancel); poll.now()?; let sp = Space::new(x, None, degree, true, &poll)?; if sp.want <= degree { return Err(Error::Degrees); } if sp.short() { return Err(Error::TooClose); } let m = x.len();
    let alpha = (0..degree).map(|j| ldexp(sp.h[j].iter().find(|v| v.0 == j).map_or(0.0, |v| v.1.hi), sp.e)).collect();
    let mut n = Dd::of(m as f64); let mut norm2 = vec![1.0, m as f64]; for j in 1..=degree { let g = Dd::ONE.div(Dd::of(sp.gamma[j])); n = n.mul(g).mul(g); let v = ldexp(n.hi, 2 * sp.e * j as i64); if !v.is_finite() { return Err(Error::Range); } norm2.push(v); }
    let mut z = Vec::with_capacity(m * degree); for r in pieces(m * degree, &poll) { z.extend_from_slice(&sp.q.hi[m..][r?]); }
    Ok(RPoly { z, alpha, norm2, sp })
}
impl RPoly {
    /// `predict(z, x)`: x.len() x degree by columns, and the estimated absolute errors in the same order. Far from the data, or for a degree close to the number of nodes, the errors can be as large as the values. NaN rows at points that are not finite.
    pub fn predict(&self, x: &[f64], cancel: Cancel) -> Result<(Vec<f64>, Vec<f64>), Error> {
        let (m, k) = (x.len(), self.sp.k); let mut out = vec![f64::NAN; m * (k - 1)]; let mut err = out.clone();
        let poll = Poll::new(cancel); poll.now()?;
        for (i, &v) in x.iter().enumerate() { if !v.is_finite() { continue; } poll.spend(8 * self.sp.terms())?; let t = scale2(Dd::of_s(v), -self.sp.e); let mut put = |j: usize, v: f64, e: f64| { out[(j - 1) * m + i] = v; err[(j - 1) * m + i] = e; v.is_finite() && e.is_finite() }; let mut good = true;
            for (j, (q, e)) in self.sp.at_with_errors::<Dd>(t).into_iter().enumerate().skip(1) { good &= put(j, q.hi, e); } if !good { for (j, (q, e)) in self.sp.at_with_errors::<Big<3>>(t).into_iter().enumerate().skip(1) { put(j, q.f(), e); } } }
        Ok((out, err))
    }
    /// coef(lm(y ~ poly(x, degree))): the intercept, then one coefficient for each column of z.
    pub fn lm(&self, y: &[f64], cancel: Cancel) -> Result<Vec<f64>, Error> {
        if y.len() != self.sp.m { return Err(Error::Dimension); } if y.iter().any(|v| !v.is_finite()) { return Err(Error::NotFinite); }
        let poll = Poll::new(cancel); poll.now()?; let (mut d, _, sy) = self.sp.project(y, self.sp.k, &poll)?; d[0] = d[0].mul_f(self.sp.gamma[0]); let c: Vec<f64> = d.iter().map(|v| ldexp(v.hi, sy)).collect(); if c.iter().all(|v| v.is_finite()) { Ok(c) } else { Err(Error::Range) }
    }
}
