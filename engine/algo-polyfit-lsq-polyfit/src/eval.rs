//! Evaluation: Horner and the three-term recurrences in double-double.
use crate::basis::Basis;
use crate::matlab::{delta, node};
use crate::big::{down, up, Lift};
use crate::num::{expo, pow2, scale2, Dd, Num, RealNum, Scalar, Wide};
use crate::{Cancel, Error, Poll};

/// MATLAB polyval(p, x, [], mu); mu = (0, 1) for none. Horner's rule in double-double: as accurate as a computation in twice the working precision, then rounded. An empty p is the zero polynomial.
/// Where that overflows inside (numbers near the end of the range), numbers with more exponent are used; at infinities, plain Horner.
pub fn polyval<S: Scalar>(p: &[S], x: &[S], mu: (S, f64), cancel: Cancel) -> Result<Vec<S>, Error> {
    let poll = Poll::new(cancel); poll.now()?;
    x.iter().map(|&v| { poll.spend(2 * p.len())?; let t = if mu == (S::ZERO, 1.0) { v } else { node(v, mu) };
        let r = p.iter().fold(S::W::ZERO, |s, &c| s.mul_s(t).add(S::W::of_s(c))).hi(); Ok(if r.finite() { r } else if t.finite() && p.iter().all(|c| c.finite()) { let t = up::<S, S::B<3>>(t); down::<S::W, _>(p.iter().fold(S::B::<3>::ZERO, |s, &c| s.mul(t).add(up(c))), 0) } else { p.iter().enumerate().fold(S::ZERO, |s, (i, &c)| if i == 0 { c } else { s.mul(t).add(c) }) }) }).collect()
}
/// (y, delta, estimated error of delta): `[y, delta] = polyval(p, x, S, mu)` from the fields of S alone: r is n x n upper triangular by columns (n = p.len()). The entries of R are rounded to doubles, and an ill-conditioned R amplifies that, to a
/// delta without a correct digit at worst: the estimate is the most that relative changes of 2^-53 in the entries can do to delta to first order, and infinity if that is more than delta / 1000 or the condition number of R (columns scaled) is 2^46 or more. `MatlabFit::predict` doesn't have this loss. A zero on the diagonal of R gives NaN or infinity.
pub fn polyval_delta<S: Scalar>(p: &[S], x: &[S], r: &[S], df: usize, normr: f64, mu: (S, f64), cancel: Cancel) -> Result<(Vec<S>, Vec<f64>, Vec<f64>), Error> {
    let n = p.len(); if n == 0 || n.checked_mul(n) != Some(r.len()) { return Err(Error::Dimension); } let y = polyval(p, x, mu, cancel)?; let poll = Poll::new(cancel);
    // (columns of V and R are scaled together, by powers of 2: norm(v R^-1) stays, and squares can't underflow)
    let ex: Vec<i64> = r.chunks_exact(n).map(|c| { let t = c.iter().fold(0.0f64, |t, v| { let (a, b) = v.parts(); t.max(a.abs()).max(b.abs()) }); if t > 0.0 && t.is_finite() { expo(t) } else { 0 } }).collect();
    // the condition of R with scaled columns, max |row j of R^-1| |column j of R|: beyond 2^46 rounding R has used up the digits
    let scaled: Vec<S::W> = (0..n * n).map(|k| scale2(S::W::of_s(r[k]), -ex[k / n])).collect(); let mut inv = vec![0.0f64; n];
    for j in 0..n { poll.spend(j * j / 2)?; let mut u = vec![S::W::ZERO; j + 1]; u[j] = S::W::of_s(S::new(1.0, 0.0)); for i in (0..=j).rev() { let mut s = u[i]; for l in i + 1..=j { s = s.sub(scaled[l * n + i].mul(u[l])); } let d = scaled[i * n + i]; let g = d.hi().size(); let g = if g > 0.0 && g.is_finite() { expo(g) } else { 0 }; let d = scale2(d, -g); u[i] = scale2(s, -g).mul(d.conj()).scale(Dd::ONE.div(d.abs2())); inv[i] = inv[i].hypot(u[i].hi().size()); } }
    let lost = (0..n).any(|j| !(inv[j] * scaled[j * n..(j + 1) * n].iter().fold(0.0f64, |s, v| s.hypot(v.hi().size())) < pow2(46)));
    let turned = |v: S::W, d: S::W| { let g = d.hi().size(); let g = if g > 0.0 && g.is_finite() { expo(g) } else { 0 }; let d = scale2(d, -g); scale2(v, -g).mul(d.conj()).scale(Dd::ONE.div(d.abs2())) }; // v / d
    let abs = |v: S::W| v.hi().size(); let (mut ds, mut es) = (Vec::with_capacity(x.len()), Vec::with_capacity(x.len()));
    for &v in x {
        let t = if mu == (S::ZERO, 1.0) { v } else { node(v, mu) }; poll.spend(3 * n * n)?;
        // z R = (t^(n-1) .. 1), q = |z|^2
        let mut z = vec![S::W::of_s(S::new(1.0, 0.0)); n]; for i in (0..n - 1).rev() { z[i] = z[i + 1].mul_s(t); } for (v, &e) in z.iter_mut().zip(&ex) { *v = scale2(*v, -e); }
        let mut q = 0.0; for j in 0..n { let mut s = z[j]; for i in 0..j { s = s.sub(z[i].mul(scaled[j * n + i])); } z[j] = turned(s, scaled[j * n + j]); q += z[j].hi().abs2(); }
        let d = delta(normr, df, q); ds.push(d); if d.is_infinite() { es.push(0.0); continue; } if d.is_nan() { es.push(if normr.is_finite() { f64::INFINITY } else { d }); continue; }
        // R changed by D changes z by -z D R^-1, to first order, so q by -2 re z D u with R u = z*: at most 2 2^-53 sum |z_i| |r_ij| |u_j|
        let mut u: Vec<S::W> = z.iter().map(|v| v.conj()).collect(); for i in (0..n).rev() { let mut s = u[i]; for j in i + 1..n { s = s.sub(scaled[j * n + i].mul(u[j])); } u[i] = turned(s, scaled[i * n + i]); }
        let dq = (0..n).fold(0.0, |s, j| s + abs(u[j]) * (0..=j).fold(0.0, |s, i| s + abs(z[i]) * abs(scaled[j * n + i]))) * crate::EPS; let e = 1.01 * d * (dq / (2.0 * (1.0 + q))) + 8.0 * crate::EPS * d; es.push(if lost || !(e <= 1e-3 * d) { f64::INFINITY } else { e });
    }
    Ok((y, ds, es))
}
/// sum_j coef[j] B_j(offset + scale x), for `SeriesFit`: the argument is formed in doubles as in the fit, the rest in double-double (with more exponent where that overflows).
pub fn series_eval<S: Scalar>(basis: Basis, coef: &[S], x: &[S], offset: S, scale: S, cancel: Cancel) -> Result<Vec<S>, Error> {
    let same = offset == S::ZERO && scale == S::new(1.0, 0.0); let all = coef.iter().all(|c| c.finite()); let poll = Poll::new(cancel); poll.now()?; let mut out = Vec::with_capacity(x.len()); let rec: Vec<_> = (0..coef.len().saturating_sub(1)).map(|j| basis.rec(j)).collect();
    fn sum<S: Scalar, T: Lift<S::W>>(rec: &[(Dd, Dd, Dd)], coef: &[S], t: S) -> S {
        let t: T = up(t); let (mut a, mut b, mut s) = (T::ZERO, up::<S, T>(S::new(1.0, 0.0)), T::ZERO);
        for (j, &c) in coef.iter().enumerate() { s = s.add(b.mul(up(c))); if let Some(&(p, q, r)) = rec.get(j) { let u = b.mul(t).scale(T::lift_real(p)).add(b.scale(T::lift_real(q))).sub(a.scale(T::lift_real(r))); a = b; b = u; } } down::<S::W, T>(s, 0)
    }
    for &v in x { let t = if same { v } else { offset.add(scale.mul(v)) }; poll.spend(6 * coef.len())?; let r = sum::<S, S::W>(&rec, coef, t); out.push(if r.finite() || !t.finite() || !all { r } else { poll.spend(60 * coef.len())?; sum::<S, S::B<3>>(&rec, coef, t) }); }
    Ok(out)
}
