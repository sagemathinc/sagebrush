//! What is proved: exact integer arithmetic on the returned data.
//!
//! * [`lower_bound`]: de la Vallee Poussin's bound from r and the reference;
//! * [`pole_free`]: the denominator has no zero in [a,b] (coefficient signs on subintervals).

use crate::approx::Approx;
use crate::dd::{ldexp, Dd};
use crate::int::{Dyadic, Int};
use crate::{Error, Ticker};
use std::borrow::Cow;

type Cancel<'a> = &'a dyn Fn() -> bool;

/// sum c_i prod_{j != i} (x - s_j)
fn partial_poly(c: &[Dyadic], s: &[Dyadic], x: &Dyadic, t: &Ticker) -> Result<Dyadic, Error> {
    // P_i = prod_{j<i}(x-s_j), S_i = the sum so far over the first i nodes
    let mut prod = Dyadic::from_f64(1.0);
    let mut sum = Dyadic::zero();
    for (ci, si) in c.iter().zip(s) {
        let d = x.sub(si);
        t.tick(prod.n.limbs() * (d.n.limbs() + ci.n.limbs()) + sum.n.limbs() * d.n.limbs())?;
        sum = sum.mul(&d).add(&ci.mul(&prod));
        prod = prod.mul(&d);
    }
    Ok(sum)
}

/// p and q of r = p/q, exactly, at given points.
pub(crate) struct Exact {
    m: usize,
    k: usize,
    he: i64,
    alpha: Vec<Dyadic>,
    s: Vec<Dyadic>,
    beta: Vec<Dyadic>,
    t: Vec<Dyadic>,
    cheb: Option<Vec<Dyadic>>,
    a: Dyadic,
    b: Dyadic,
}

impl Exact {
    pub(crate) fn new(r: &Approx) -> Exact {
        let dds = |v: &[Dd]| v.iter().map(|c| Dyadic::from_dd(*c)).collect::<Vec<_>>();
        let fs = |v: &[f64]| v.iter().map(|c| Dyadic::from_f64(*c)).collect::<Vec<_>>();
        Exact {
            // the fields are public: keep damaged ones from overflowing
            m: r.m.min(crate::MAX_DEGREE),
            k: r.k.min(crate::MAX_DEGREE),
            he: r.scale_exp.clamp(-2000, 2000),
            alpha: dds(&r.alpha),
            s: fs(&r.num_support),
            beta: dds(&r.beta),
            t: fs(&r.den_support),
            cheb: r.cheb.as_ref().map(|c| dds(c)),
            a: Dyadic::from_f64(r.a),
            b: Dyadic::from_f64(r.b),
        }
    }

    /// (p, q) with r(x) = p/q, up to a common factor.
    fn at(&self, x: &Dyadic, t: &Ticker) -> Result<(Dyadic, Dyadic), Error> {
        if let Some(c) = &self.cheb {
            return cheb_exact(c, &x.sub(&self.a).add(&x.sub(&self.b)), &self.b.sub(&self.a), t);
        }
        // H^(m-k) from the scaled factors goes to the denominator
        let p = partial_poly(&self.alpha, &self.s, x, t)?;
        let q = partial_poly(&self.beta, &self.t, x, t)?.shift(self.he * (self.m as i64 - self.k as i64));
        Ok((p, q))
    }

    /// The same at a double.
    pub(crate) fn at_f64(&self, x: f64, cancel: Cancel) -> Result<(Dyadic, Dyadic), Error> {
        if cancel() {
            return Err(Error::Cancelled);
        }
        self.at(&Dyadic::from_f64(x), &Ticker::new(cancel))
    }
}

/// sum c_j T_j(y/d) = p/q with q a power of d's odd part.
fn cheb_exact(c: &[Dyadic], y: &Dyadic, d: &Dyadic, t: &Ticker) -> Result<(Dyadic, Dyadic), Error> {
    let d = d.reduced();
    let y = Dyadic { n: y.n.clone(), e: y.e - d.e }.reduced();
    let odd = Dyadic { n: d.n, e: 0 };
    let unit = odd.n == Int::from_u64(1);
    let odd2 = odd.mul(&odd);
    let mut pow = Dyadic::from_f64(1.0); // odd^(n-1-j) at step j
    let (mut b1, mut b2) = (Dyadic::zero(), Dyadic::zero());
    let y2 = y.clone().shift(1);
    for (j, cj) in c.iter().enumerate().rev() {
        t.tick(b1.n.limbs() * y2.n.limbs() + b2.n.limbs() * odd2.n.limbs() + pow.n.limbs() * (cj.n.limbs() + odd.n.limbs()))?;
        let (head, tail) = if unit { (cj.clone(), b2) } else { (cj.mul(&pow), b2.mul(&odd2)) };
        let t = head.sub(&tail).add(&(if j == 0 { &y } else { &y2 }).mul(&b1));
        b2 = b1;
        b1 = t;
        if !unit && j > 0 {
            pow = pow.mul(&odd);
        }
    }
    Ok((b1, pow))
}

/// p and q (up to a common factor) at the points x, which are asked for twice, in order. The first ones are
/// kept, the others computed again: for a high degree all of them together would be large.
pub(crate) struct Values<'a> {
    ex: Exact,
    x: &'a [f64],
    kept: Vec<(Dyadic, Dyadic)>,
    limbs: usize,
}

/// About so many limbs (64 bits) of [`Values`] are kept, and one point's more.
const KEPT: usize = 1 << 20;

impl<'a> Values<'a> {
    pub(crate) fn new(r: &Approx, x: &'a [f64]) -> Values<'a> {
        Values { ex: Exact::new(r), x, kept: Vec::new(), limbs: 0 }
    }

    pub(crate) fn at(&mut self, i: usize, cancel: Cancel) -> Result<Cow<'_, (Dyadic, Dyadic)>, Error> {
        if i == self.kept.len() && self.limbs < KEPT {
            let v = self.ex.at_f64(self.x[i], cancel)?;
            self.limbs += v.0.n.room() + v.1.n.room();
            self.kept.push(v);
        }
        match self.kept.get(i) {
            Some(v) => Ok(Cow::Borrowed(v)),
            None => Ok(Cow::Owned(self.ex.at_f64(self.x[i], cancel)?)),
        }
    }
}

/// w (f - p/q) 2^shift, correct to a few units in the last place; NaN if q = 0.
pub(crate) fn error_at((p, q): &(Dyadic, Dyadic), f: Dd, w: f64, shift: i64) -> f64 {
    if q.signum() == 0 {
        return f64::NAN;
    }
    let (n, ne) = Dyadic::from_dd(f).mul(q).sub(p).mul(&Dyadic::from_f64(w)).rounded();
    let (d, de) = q.rounded();
    ldexp(n / d, ne - de + shift)
}

/// The largest double found that is proved to be <= min_i w_i (|f_i - r(x_i)| - eta |f_i|), if the
/// errors alternate in sign and q has one sign on the reference; 0 otherwise.
/// By de la Vallee Poussin's theorem it is then a lower bound for the best error of type (m,k)
/// when the reference has m+k+2-d points and r is of type (m-d,k-d).
/// `pq` gives the exact values of p and q at x.
pub(crate) fn lower_bound(
    pq: &mut Values,
    x: &[f64],
    f: &[Dd],
    w: &[f64],
    eta: f64,
    guess: f64,
    cancel: Cancel,
) -> Result<f64, Error> {
    let eta = Dyadic::from_f64(eta);
    let mut low = if guess.is_finite() { guess.max(0.0) } else { 0.0 };
    let (mut qsign, mut esign) = (0, 0);
    for (i, xi) in x.iter().enumerate() {
        if i % 8 == 0 && cancel() {
            return Err(Error::Cancelled);
        }
        if i > 0 && !(x[i - 1] < *xi) {
            return Ok(0.0);
        }
        let pq = pq.at(i, cancel)?;
        let (p, q) = &*pq;
        let fi = Dyadic::from_dd(f[i]);
        let e = fi.mul(q).sub(p); // (f - r) q
        let s = e.signum() * q.signum();
        if s == 0 || (i > 0 && (s != -esign || q.signum() != qsign)) {
            return Ok(0.0);
        }
        esign = s;
        qsign = q.signum();
        let q = q.clone().abs();
        let wi = Dyadic::from_f64(w[i]);
        let slack = fi.abs().mul(&eta).mul(&q);
        let have = e.abs().sub(&slack).mul(&wi);
        let mut tries = 0;
        while low > 0.0 && have.sub(&Dyadic::from_f64(low).mul(&q)).signum() < 0 {
            // guess again from the exact value, a little lower each time
            tries += 1;
            low = if have.signum() <= 0 || tries > 60 {
                0.0
            } else {
                (low * (1.0 - ldexp(1.0, tries - 53))).min(low - f64::from_bits(1))
            };
        }
        if low <= 0.0 {
            return Ok(0.0);
        }
    }
    Ok(low)
}

/// A double proved to be >= w (|f - r(x)| + eta |f|); infinity if none is found near `guess`.
pub(crate) fn error_above(ex: &Exact, x: f64, f: Dd, w: f64, eta: f64, guess: f64, cancel: Cancel) -> Result<f64, Error> {
    let (p, q) = ex.at(&Dyadic::from_f64(x), &Ticker::new(cancel))?;
    if q.signum() == 0 {
        return Ok(f64::INFINITY);
    }
    let f = Dyadic::from_dd(f);
    let e = f.mul(&q).sub(&p).abs();
    let q = q.abs();
    let have = e.add(&f.abs().mul(&Dyadic::from_f64(eta)).mul(&q)).mul(&Dyadic::from_f64(w));
    let mut high = if guess.is_finite() { guess.abs() } else { 0.0 };
    for i in 0..1100 {
        if have.sub(&Dyadic::from_f64(high).mul(&q)).signum() <= 0 {
            return Ok(high);
        }
        // 1 + 2^(i-52), later doubling
        high = high * (1.0 + ldexp(1.0, (i - 52).min(0))) + f64::from_bits(1);
        if !high.is_finite() {
            break;
        }
    }
    Ok(f64::INFINITY)
}

/// Sign changes of the coefficients of (1+u)^n P(1/(1+u)), P given by its coefficients.
/// If there are none, that polynomial has no zero u > 0, so P has none in (0,1).
fn variations(c: &[Int], t: &Ticker) -> Result<usize, Error> {
    let mut v: Vec<Int> = c.iter().rev().cloned().collect();
    shift_by_one(&mut v, t)?;
    let mut last = 0;
    let mut count = 0;
    for x in &v {
        let s = x.signum();
        if s != 0 {
            if last != 0 && s != last {
                count += 1;
            }
            last = s;
        }
    }
    Ok(count)
}

/// P(z) -> P(z+1)
fn shift_by_one(v: &mut [Int], t: &Ticker) -> Result<(), Error> {
    let n = v.len();
    for i in 0..n {
        for j in (i..n.saturating_sub(1)).rev() {
            t.tick(8 + v[j].limbs())?;
            v[j] = v[j].add(&v[j + 1]);
        }
    }
    Ok(())
}

/// The undecided parts of [`pole_free`] may hold as many digits as this many, each halved 600 times.
const UNDECIDED: usize = 16;

/// `Some(true)`: proved that q has no zero in [a,b]. `Some(false)`: proved that it has one.
/// `None`: undecided. For a zero of even order the halving never ends, so it is given up after a number of parts, or
/// when the parts not yet decided hold more digits, than a denominator needs whose zeros aren't that close to [a,b].
pub(crate) fn pole_free(r: &Approx, cancel: Cancel) -> Result<Option<bool>, Error> {
    if r.k == 0 {
        return Ok(Some(true));
    }
    let ex = Exact::new(r);
    let ticks = Ticker::new(cancel);
    let width = ex.b.sub(&ex.a);
    // q(a + width z) = sum beta_j prod_{l != j} (a - t_l + width z)
    let mut prod = vec![Dyadic::from_f64(1.0)];
    let mut sum = vec![Dyadic::zero()];
    for (bj, tj) in ex.beta.iter().zip(&ex.t) {
        let d = ex.a.sub(tj);
        ticks.tick(sum.iter().chain(&prod).map(|c| 8 + c.n.limbs() * (d.n.limbs() + width.n.limbs() + bj.n.limbs())).sum())?;
        let times = |v: &[Dyadic]| -> Vec<Dyadic> {
            let mut o = vec![Dyadic::zero(); v.len() + 1];
            for (i, c) in v.iter().enumerate() {
                o[i] = o[i].add(&c.mul(&d));
                o[i + 1] = o[i + 1].add(&c.mul(&width));
            }
            o
        };
        sum = times(&sum);
        for (o, c) in sum.iter_mut().zip(&prod) {
            *o = o.add(&c.mul(bj));
        }
        prod = times(&prod);
    }
    sum.truncate(ex.beta.len());
    let Some(e) = sum.iter().filter(|c| c.signum() != 0).map(|c| c.e).min() else {
        return Ok(Some(false)); // q = 0
    };
    let c: Vec<Int> = sum.iter().map(|c| c.n_at(e)).collect();
    let at0 = c[0].signum();
    let at1 = c.iter().fold(Int::zero(), |s, x| s.add(x)).signum();
    if at0 == 0 || at1 != at0 {
        return Ok(Some(false));
    }
    let n = c.len() as u64 - 1;
    let most_nodes = (75 * n).max(3000);
    let room = UNDECIDED * c.len() * (c.iter().map(Int::limbs).max().unwrap_or(0) + (600 * n as usize) / 64 + 2);
    let size = |c: &[Int]| c.iter().map(Int::limbs).sum::<usize>();
    // the parts whose signs don't decide yet; the sum of their variations is at most n, so they are few
    let mut todo = Vec::new();
    let mut nodes = 1;
    let mut held = 0;
    if variations(&c, &ticks)? > 0 {
        held = size(&c);
        todo.push(c);
    }
    while let Some(c) = todo.pop() {
        if cancel() {
            return Err(Error::Cancelled);
        }
        held -= size(&c);
        // halves: 2^n P(z/2) and the same shifted by one
        let left: Vec<Int> = c.iter().enumerate().map(|(i, x)| x.shl(n - i as u64)).collect();
        let mut right = left.clone();
        shift_by_one(&mut right, &ticks)?;
        if right[0].signum() != at0 {
            return Ok(Some(false)); // zero at the midpoint, or a sign change
        }
        for half in [right, left] {
            nodes += 1;
            if variations(&half, &ticks)? > 0 {
                held += size(&half);
                if nodes > most_nodes || held > room {
                    return Ok(None);
                }
                todo.push(half);
            }
        }
    }
    Ok(Some(true))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{best, Options, Problem, Status};

    /// Functions whose r can have a pole and a zero almost together near an end of the interval.
    /// Double-double values of r may then be wrong: such a result must not be called solved, and
    /// `errors` must be right even so.
    #[test]
    fn reported_errors_are_those_of_r() {
        let mut solved = 0;
        for i in 0..60 {
            let c = if i == 0 { 19.272854778505415 } else { 0.35 * i as f64 };
            let f = |x: f64| Dd::from((c * x * x).sin());
            let (m, k) = if i % 2 == 0 { (7, 1) } else { (5, 3) };
            let p = Problem { f: &f, w: None, a: -1.0, b: 1.0, m, k, breakpoints: &[] };
            let r = best(&p, &Options::default()).unwrap();
            let mut pq = Values::new(&r.r, &r.reference);
            let ok = matches!(r.status, Status::Converged | Status::NoiseLimit);
            solved += ok as usize;
            for (i, (x, e)) in r.reference.iter().zip(&r.errors).enumerate() {
                let exact = error_at(&*pq.at(i, &|| false).unwrap(), f(*x), 1.0, 0);
                assert!((e - exact).abs() <= 1e-14 * exact.abs(), "c={c} x={x} {e:e} {exact:e}");
                let seen = (f(*x) - r.r.eval_dd(*x)).hi;
                assert!(!ok || (seen - exact).abs() <= 1e-10 * r.upper + 1e-14, "c={c} x={x} {seen:e} {exact:e}");
            }
        }
        assert!(solved >= 40, "{solved}");
    }

    /// The bound comes from a guess in doubles; a guess that is too high must be brought down by the exact test.
    #[test]
    fn lower_bound_does_not_trust_the_guess() {
        // x^4, degree 3, on [-1,1]: errors 1/8 at -1, -sqrt(1/2), 0, ...; f = 1 at the ends, so with eta = 1/16
        // the bound is w (1/8 - 1/16) = w/16; the same for -x^4
        for sign in [1.0, -1.0] {
            let f = |x: f64| Dd::from(sign * x * x * x * x);
            let p = Problem { f: &f, w: None, a: -1.0, b: 1.0, m: 3, k: 0, breakpoints: &[] };
            let r = best(&p, &Options { f_rel_err: 0.0, ..Options::default() }).unwrap();
            for w in [1.0, 4.0] {
                let bound = |x: &[f64], f: &[Dd], guess: f64| {
                    lower_bound(&mut Values::new(&r.r, &r.reference), x, f, &[w; 5], 0.0625, guess, &|| false).unwrap()
                };
                let (x, v) = (&r.reference[..], &r.f_values[..]);
                let exact = 0.0625 * w * (1.0 + 1e-14);
                for guess in [0.0626 * w, 0.07 * w, 0.125 * w] {
                    let l = bound(x, v, guess);
                    assert!(l <= exact && l >= 0.3 * exact, "{sign} {w} {guess}: {l}");
                }
                // from above: w (1/8 + 1/16) at x = 1
                for guess in [0.1 * w, 0.18 * w, 0.1875 * w] {
                    let u = error_above(&Exact::new(&r.r), 1.0, Dd::from(sign), w, 0.0625, guess, &|| false).unwrap();
                    assert!(u >= 0.1875 * w * (1.0 - 1e-14) && u <= 0.6 * w, "{sign} {w} {guess}: {u}");
                }
                assert_eq!(bound(x, v, 0.05 * w), 0.05 * w);
                // no alternation, no order: no bound
                let mut bad = v.to_vec();
                bad[2] = Dd::from(-sign);
                assert_eq!(bound(x, &bad, 0.05 * w), 0.0);
                let mut turned = x.to_vec();
                turned.swap(1, 2);
                assert_eq!(bound(&turned, v, 0.05 * w), 0.0);
            }
        }
    }

    /// Denominators with known zeros: q(x) = c0 (x-1) + c1 (x+1) on the support -1, 1.
    #[test]
    fn zeros_of_the_denominator() {
        let pole = |c0: f64, c1: f64| {
            let r = Approx {
                a: -1.0,
                b: 1.0,
                m: 1,
                k: 1,
                scale_exp: 0,
                num_support: vec![-1.0, 1.0],
                alpha: vec![Dd::ONE; 2],
                den_support: vec![-1.0, 1.0],
                beta: vec![Dd::from(c0), Dd::from(c1)],
                cheb: None,
            };
            pole_free(&r, &|| false).unwrap()
        };
        assert_eq!(pole(1.0, -0.5), Some(true)); // zero at 3
        assert_eq!(pole(1.0, 1.0), Some(false)); // zero at 0
        assert_eq!(pole(0.0, 1.0), Some(false)); // zero at -1
        assert_eq!(pole(1.0, 0.0), Some(false)); // zero at 1
        assert_eq!(pole(0.5, -1.0), Some(true)); // zero at -3
        assert_eq!(pole(0.0, 0.0), Some(false));
        // two zeros close together inside: q = x^2 - 2 c x + c^2 - d on the support -1, 0, 1
        let two = |c: f64, d: f64| {
            let q = |x: f64| x * x - 2.0 * c * x + c * c - d;
            let r = Approx {
                a: -1.0,
                b: 1.0,
                m: 2,
                k: 2,
                scale_exp: 0,
                num_support: vec![-1.0, 0.0, 1.0],
                alpha: vec![Dd::ONE; 3],
                den_support: vec![-1.0, 0.0, 1.0],
                beta: vec![Dd::from(q(-1.0) / 2.0), Dd::from(-q(0.0)), Dd::from(q(1.0) / 2.0)],
                cheb: None,
            };
            pole_free(&r, &|| false).unwrap()
        };
        assert_eq!(two(0.375, 2f64.powi(-20)), Some(false));
        assert_eq!(two(0.375, -2f64.powi(-20)), Some(true));
    }

    #[test]
    fn rounded_values() {
        for x in [1.0, -3.5, 1e300, -5e-324, 1.7e308, 0.1] {
            let d = Dyadic::from_f64(x);
            for y in [1.0, 3.0, 1e-300, 7e200] {
                let (m, e) = d.mul(&Dyadic::from_f64(y)).rounded();
                let (n, g) = Dyadic::from_f64(y).rounded();
                assert!((ldexp(m / n, e - g) / x - 1.0).abs() < 1e-15, "{x} {y}");
            }
        }
        assert_eq!(Dyadic::zero().rounded().0, 0.0);
    }
}
