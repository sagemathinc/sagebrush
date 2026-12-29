#![allow(dead_code)]
use ldl_bk::*;
use ldl_check::Claim;

pub fn go() -> bool {
    false
}
/// How many cases: `cargo test` runs a sample, about 10 seconds in all; with LDL_BK_FULL=1 in the environment it runs the numbers of RESULTS.md (minutes).
pub fn some(full: usize, sample: usize) -> usize {
    if wide() { full } else { sample }
}
pub fn wide() -> bool {
    std::env::var_os("LDL_BK_FULL").is_some()
}
/// xorshift64*
pub struct Rng(pub u64);
impl Rng {
    pub fn next(&mut self) -> u64 {
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        self.0.wrapping_mul(0x2545F4914F6CDD1D)
    }
    pub fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64 * 2.0 - 1.0
    }
    pub fn below(&mut self, n: usize) -> usize {
        (self.next() >> 20) as usize % n
    }
}
pub fn random<T: Scalar>(r: &mut Rng, n: usize, s: Symmetry) -> Mat<T> {
    build(n, s, |_, _| T::from_parts(r.unit(), r.unit()))
}
/// from its lower triangle
pub fn build<T: Scalar>(n: usize, s: Symmetry, mut f: impl FnMut(usize, usize) -> T) -> Mat<T> {
    let mut v = vec![T::default(); n * n];
    for j in 0..n {
        for i in j..n {
            let x = f(i, j);
            let herm = s == Symmetry::Hermitian;
            v[i + j * n] = if i == j && herm { T::from_re(x.re()) } else { x };
            v[j + i * n] = if i == j { v[i + j * n] } else if herm { x.conj() } else { x };
        }
    }
    Mat::new(n, n, v).unwrap()
}
pub fn pairs<T: Scalar>(m: &Mat<T>) -> Vec<(f64, f64)> {
    m.data().iter().map(|x| (x.re(), x.im())).collect()
}
pub fn claim<T: Scalar>(a: &Mat<T>, f: &Ldl<T>) -> Claim {
    Claim { d: pairs(&f.d().unwrap()), ..claim_without_d(a, f) }
}
pub fn claim_without_d<T: Scalar>(a: &Mat<T>, f: &Ldl<T>) -> Claim {
    let o = f.options();
    Claim {
        n: f.n(),
        a: pairs(a),
        f: pairs(&f.factor().unwrap()),
        d: vec![],
        p: f.perm().unwrap(),
        blocks: f.block_sizes().unwrap(),
        hermitian: o.symmetry == Symmetry::Hermitian,
        upper: o.order == Order::Backward,
        rook: o.pivoting == Pivoting::Rook,
    }
}
pub fn every(symmetry: Symmetry) -> Vec<Options> {
    let mut v = vec![];
    for triangle in [Triangle::Lower, Triangle::Upper] {
        for order in [Order::Forward, Order::Backward] {
            for pivoting in [Pivoting::BunchKaufman, Pivoting::Rook] {
                for block in [0, 1, 2, 7, 48] {
                    v.push(Options { triangle, symmetry, pivoting, order, block, ignore_imaginary_diagonal: false });
                }
            }
        }
    }
    v
}
/// The tolerance on the relative Frobenius residual.
pub fn tol(n: usize) -> f64 {
    (4.0 + n as f64) * 2f64.powi(-52)
}
