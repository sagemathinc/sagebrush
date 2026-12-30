//! Local data of elliptic curves: Tate's algorithm over any discrete
//! valuation with a perfect residue field (SPEC.md has the steps and their
//! proofs).  The algorithm sees the field through the trait `Local` only, so
//! number fields and function fields, of characteristic 2 and 3 too, share it.

pub mod residue;
pub mod tate;
pub mod weierstrass;
pub mod zp;

pub use residue::{finite, Cubic, Finite, Quad, Residue};
pub use tate::{local_data, quick, tate, Kodaira, LocalData};
pub use weierstrass::{Invariants, Model};

/// A discrete valuation v on a field K, with one fixed uniformizer w.
pub trait Local {
    /// Elements of K that are integral at v.
    type R: Clone;
    type K: Residue;

    /// The residue field, which is perfect.
    fn field(&self) -> &Self::K;

    fn int(&self, n: i64) -> Self::R;
    fn add(&self, x: &Self::R, y: &Self::R) -> Self::R;
    fn sub(&self, x: &Self::R, y: &Self::R) -> Self::R;
    fn mul(&self, x: &Self::R, y: &Self::R) -> Self::R;
    /// n x.
    fn scale(&self, n: i64, x: &Self::R) -> Self::R {
        self.mul(&self.int(n), x)
    }

    /// v(x), None for x = 0.
    fn val(&self, x: &Self::R) -> Option<u32>;
    /// Whether v(x) >= k.
    fn divides(&self, k: u32, x: &Self::R) -> bool {
        self.val(x).is_none_or(|v| v >= k)
    }
    /// The residue of x / w^k; v(x) >= k.
    fn residue(&self, x: &Self::R, k: u32) -> <Self::K as Residue>::F;
    /// Some y with v(y) >= k and residue(y, k) = c.
    fn lift(&self, c: &<Self::K as Residue>::F, k: u32) -> Self::R;
    /// x / w^k exactly; v(x) >= k.
    fn shift(&self, x: &Self::R, k: u32) -> Self::R;
}
