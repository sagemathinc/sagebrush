//! Error-free steps, the doubled-precision dot product and the update of a two-word vector. Not the shared `dd.rs`: each function
//! names its algorithm here, and PROVENANCE.md has the derivations.
//!
//! [ORO] T. Ogita, S. M. Rump, S. Oishi, "Accurate sum and dot product", SIAM J. Sci. Comput. 26(6), 2005, 1955-1988.
//! [JMP] M. Joldes, J.-M. Muller, V. Popescu, "Tight and rigorous error bounds for basic building blocks of double-word arithmetic",
//! ACM Trans. Math. Softw. 44(2), 2017 (HAL hal-01351529v3).

/// `(x, y)` with `x = RN(a + b)` and `x + y = a + b` exactly. [ORO] Algorithm 3.1 (TwoSum), Theorem 3.4.
#[inline(always)]
pub fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let x = a + b;
    let z = x - a;
    let y = (a - (x - z)) + (b - z);
    (x, y)
}

/// `(x, y)` with `x + y = a` exactly, at most 26 bits each, for `|a| <= 2^996`. [ORO] Algorithm 3.2 (Split).
#[inline(always)]
fn split(a: f64) -> (f64, f64) {
    const FACTOR: f64 = 134_217_729.0; // 2^27 + 1
    let c = FACTOR * a;
    let x = c - (c - a);
    let y = a - x;
    (x, y)
}

/// `(x, y)` with `x = RN(a b)` and `x + y = a b` exactly. [ORO] Algorithm 3.3 (TwoProduct), Theorem 3.4: with underflow
/// the error is at most 5 * 2^-1074.
#[inline(always)]
pub fn two_prod(a: f64, b: f64) -> (f64, f64) {
    let x = a * b;
    let (a1, a2) = split(a);
    let (b1, b2) = split(b);
    let y = a2 * b2 - (((x - a1 * b1) - a2 * b1) - a1 * b2);
    (x, y)
}

/// A running sum of products: the loop body of [ORO] Algorithm 5.3 (Dot2), whose result is `head + tail`.
/// Proposition 5.5: after n products the error is at most `u |sum| + (n u)^2 / (1 - n u)^2 * size` (plus underflow).
#[derive(Clone, Copy, Debug, Default)]
pub struct Acc {
    pub head: f64,
    pub tail: f64,
    /// Sum of the absolute values of the terms.
    pub size: f64,
    /// Not 0 if any step was rounded: when it is 0, `head` is the exact sum.
    pub lost: f64,
}

impl Acc {
    /// Adds `a (b + low)`; the product with `low` is added in working precision. For `|low| <= u |b|` the error is below [`doubt`],
    /// derived in PROVENANCE.md ("The part `low`").
    #[inline(always)]
    pub fn add_product(&mut self, a: f64, b: f64, low: f64) {
        let (h, r) = two_prod(a, b);
        let (t, q) = two_sum(self.head, h);
        let l = (q + r) + a * low;
        self.head = t;
        self.tail += l;
        self.size += h.abs();
        self.lost += q.abs() + r.abs() + (a * low).abs();
    }
    #[inline(always)]
    pub fn value(&self) -> f64 {
        self.head + self.tail
    }
    /// The value as an unevaluated sum of two numbers.
    #[inline(always)]
    pub fn pair(&self) -> (f64, f64) {
        two_sum(self.head, self.tail)
    }
}

/// Bound of the error of `head + tail` after `terms` products, relative to `size`: 2 (terms + 2)^2 u^2, u = 2^-53.
pub fn doubt(terms: usize) -> f64 {
    let t = (terms + 2) as f64 * 2f64.powi(-53);
    2.0 * t * t
}

/// (x + low) += t dx, entry by entry: [JMP] Algorithm 4 (DWPlusFP) with y = RN(t dx) and TwoSum in the place of its last Fast2Sum
/// (the same values, without a condition on the sizes); |low| <= u |x| afterwards. Error bound in PROVENANCE.md ("`shift`").
pub fn shift(x: &mut [f64], low: &mut [f64], t: f64, dx: &[f64]) {
    for ((x, low), &v) in x.iter_mut().zip(low).zip(dx) {
        let (h, l) = two_sum(*x, t * v);
        (*x, *low) = two_sum(h, *low + l);
    }
}

/// One accumulator per entry of a vector.
pub struct Accs(pub Vec<Acc>);

impl Accs {
    pub fn new(n: usize) -> Accs {
        Accs(vec![Acc::default(); n])
    }
    /// Adds `col[i] (b + low)` to entry i.
    pub fn add_column(&mut self, col: &[f64], b: f64, low: f64) {
        for (s, &a) in self.0.iter_mut().zip(col) {
            s.add_product(a, b, low);
        }
    }
}
