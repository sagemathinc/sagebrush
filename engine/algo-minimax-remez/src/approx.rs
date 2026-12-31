//! The approximation r, as data: exactly of type (m,k) whatever its coefficients are.

use crate::dd::{ilogb, pow2, Dd, Xd};

/// A rational function of type (m,k) on [a,b], r = p/q with
///
/// ```text
/// p(x) = prod_i (x-s_i)/H * sum_i alpha_i H/(x-s_i)      (i = 0..m)
/// q(x) = prod_j (x-t_j)/H * sum_j beta_j  H/(x-t_j)      (j = 0..k)
/// ```
///
/// where H = 2^`scale_exp`, 2 <= (b-a)/H < 4 up to the rounding of b-a. Multiplied out,
/// deg p <= m and deg q <= k for any coefficients. For m = k the supports are the same and
/// the products cancel: r is the usual barycentric quotient.
///
/// When `cheb` is present (k = 0), r is *defined* as the Chebyshev series
/// sum c_j T_j((2x-a-b)/(b-a)), and the barycentric data, computed
/// from it, agree with it up to the rounding of double-double arithmetic.
#[derive(Clone, Debug)]
#[non_exhaustive]
pub struct Approx {
    pub a: f64,
    pub b: f64,
    pub m: usize,
    pub k: usize,
    pub scale_exp: i64,
    pub num_support: Vec<f64>,
    pub alpha: Vec<Dd>,
    pub den_support: Vec<f64>,
    pub beta: Vec<Dd>,
    pub cheb: Option<Vec<Dd>>,
}

/// H's exponent for the interval.
pub(crate) fn scale_exp(a: f64, b: f64) -> i64 {
    ilogb(b - a) - 1
}

/// (x-z)/H, times 2^300 if `up` (exact barring underflow).
#[inline(always)]
fn dist(x: f64, z: f64, hinv: f64, up: bool) -> Dd {
    let d = Dd::diff(x, z).mul_pow2(hinv);
    if up {
        d.mul_pow2(UP)
    } else {
        d
    }
}

/// 2^300
const UP: f64 = 2.037035976334486e90;

/// The point of `s` nearest to x: its index and (x-s)/H as a double.
fn nearest(s: &[f64], x: f64, hinv: f64) -> (usize, f64) {
    let mut best = (0, f64::INFINITY);
    for (i, si) in s.iter().enumerate() {
        let d = (x - si) * hinv;
        if d.abs() < best.1.abs() {
            best = (i, d);
        }
    }
    best
}

/// sum c_i d_j/d_i with d_i = (x-s_i)/H and j the nearest point; c_j if d_j = 0.
fn partial(c: &[Dd], s: &[f64], x: f64, hinv: f64, (j, dj): (usize, f64)) -> Dd {
    let mut sum = c.get(j).copied().unwrap_or(Dd::ZERO);
    if dj == 0.0 {
        return sum;
    }
    // very close: scale, so that nothing is subnormal or infinite
    let up = dj.abs() < 1e-200;
    let Some(sj) = s.get(j) else { return sum };
    let top = dist(x, *sj, hinv, up);
    for (i, (ci, si)) in c.iter().zip(s).enumerate() {
        if i != j {
            sum = sum + *ci * (top / dist(x, *si, hinv, up));
        }
    }
    sum
}

impl Approx {
    /// r from its numbers, as the fields of another `Approx` gave them; None if they don't belong together.
    pub fn from_parts(
        (a, b): (f64, f64),
        scale_exp: i64,
        (num_support, alpha): (Vec<f64>, Vec<Dd>),
        (den_support, beta): (Vec<f64>, Vec<Dd>),
        cheb: Option<Vec<Dd>>,
    ) -> Option<Approx> {
        let (m, k) = (num_support.len().checked_sub(1)?, den_support.len().checked_sub(1)?);
        let r = Approx { a, b, m, k, scale_exp, num_support, alpha, den_support, beta, cheb };
        (a < b && a.is_finite() && b.is_finite() && r.is_whole()).then_some(r)
    }

    /// r(x) in double-double arithmetic.
    pub fn eval_dd(&self, x: f64) -> Dd {
        match &self.cheb {
            Some(c) => {
                let y = (Dd::diff(x, self.a) + Dd::diff(x, self.b)) / Dd::diff(self.b, self.a);
                at_scale(c, |c| clenshaw(c, y))
            }
            None => self.eval_barycentric(x),
        }
    }

    /// r(x) from the barycentric data, also when Chebyshev coefficients are present.
    pub fn eval_barycentric(&self, x: f64) -> Dd {
        at_scale(&self.alpha, |alpha| self.barycentric(alpha, x))
    }

    /// r(x) with `alpha` in place of the numerator's coefficients.
    fn barycentric(&self, alpha: &[Dd], x: f64) -> Dd {
        let hinv = pow2(self.scale_exp.saturating_neg());
        let (s, t) = (&self.num_support, &self.den_support);
        let (ns, nt) = (nearest(s, x, hinv), nearest(t, x, hinv));
        let n = partial(alpha, s, x, hinv, ns);
        let d = partial(&self.beta, t, x, hinv, nt);
        if self.m == self.k && s == t {
            return n / d;
        }
        // n and d are the sums times the distance to the nearest support point, so the
        // products run over the other ones; interleaved, to stay near 1
        let mut w = Xd::new(n / d);
        let others = |v: &[f64], j: usize| -> Vec<f64> {
            v.iter().enumerate().filter(|(i, _)| *i != j).map(|(_, z)| *z).collect()
        };
        let (s, t) = (others(s, ns.0), others(t, nt.0));
        let mut den = Dd::ONE;
        for i in 0..s.len().max(t.len()) {
            if let Some(z) = s.get(i) {
                w = w.mul(dist(x, *z, hinv, false));
            }
            if let Some(z) = t.get(i) {
                let c = den * dist(x, *z, hinv, false);
                if c.hi.abs() > 1e-100 {
                    den = c;
                } else {
                    w = w.divx(Xd::new(den)).divx(Xd::new(dist(x, *z, hinv, false)));
                    den = Dd::ONE;
                }
            }
        }
        let w = w.divx(Xd::new(den));
        w.v.ldexp(w.e)
    }

    /// Whether all numbers are finite and all arrays have the length that belongs to the type. The fields
    /// are public, and the exact arithmetic has no NaN or infinity.
    pub(crate) fn is_whole(&self) -> bool {
        let numbers = |v: &[Dd], degree: usize| v.len().checked_sub(1) == Some(degree) && v.iter().all(|c| c.is_finite());
        let points = |v: &[f64], degree: usize| v.len().checked_sub(1) == Some(degree) && v.iter().all(|x| x.is_finite());
        numbers(&self.alpha, self.m)
            && numbers(&self.beta, self.k)
            && points(&self.num_support, self.m)
            && points(&self.den_support, self.k)
            && self.cheb.as_ref().map_or(true, |c| self.k == 0 && numbers(c, self.m))
    }

    /// r(x) rounded to a double, for x in [a,b]; infinite where r itself is above the largest double, which can
    /// happen inside [a,b] if f comes close to it. Far outside, intermediate results can overflow to NaN.
    pub fn eval(&self, x: f64) -> f64 {
        let v = self.eval_dd(x);
        v.hi + v.lo
    }
}

/// g(c) for a g that is linear in c. Coefficients that are very large or very small are scaled
/// by a power of two (exactly) before, and the result is scaled back: no intermediate result
/// overflows, and only the final one can be subnormal.
fn at_scale(c: &[Dd], g: impl Fn(&[Dd]) -> Dd) -> Dd {
    let top = c.iter().map(|c| c.hi.abs()).fold(0.0, f64::max);
    if top == 0.0 || (1e-200..1e200).contains(&top) {
        return g(c);
    }
    let e = ilogb(top);
    let scaled: Vec<Dd> = c.iter().map(|c| c.ldexp(-e)).collect();
    g(&scaled).ldexp(e)
}

/// sum c_j T_j(y) by Clenshaw's recurrence.
pub(crate) fn clenshaw(c: &[Dd], y: Dd) -> Dd {
    let y2 = y.mul_pow2(2.0);
    let (mut b1, mut b2) = (Dd::ZERO, Dd::ZERO);
    for cj in c.iter().skip(1).rev() {
        let t = *cj - b2 + y2 * b1;
        b2 = b1;
        b1 = t;
    }
    match c.first() {
        Some(c0) => *c0 - b2 + y * b1,
        None => Dd::ZERO,
    }
}
