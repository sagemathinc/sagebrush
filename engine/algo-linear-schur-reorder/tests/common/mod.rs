//! Random Schur forms of many kinds, for the tests and examples.
#![allow(dead_code)]
use schur_reorder::{Field, Scalar, C64};

/// A linear congruential generator modulo 2^64 (SPEC.md, "The checker"), output mixed by a shift.
pub struct Rng(pub u64);
impl Rng {
    pub fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (self.0 ^ (self.0 >> 32)).wrapping_mul(0x9E3779B97F4A7C15) >> 11
    }
    /// in [0, 1)
    pub fn unit(&mut self) -> f64 {
        self.next() as f64 / 9007199254740992.0
    }
    /// about normal: a sum of 12 uniform numbers
    pub fn normal(&mut self) -> f64 {
        (0..12).map(|_| self.unit()).sum::<f64>() - 6.0
    }
    pub fn below(&mut self, n: usize) -> usize {
        (self.next() % n.max(1) as u64) as usize
    }
    /// 10^x for x between a and b, with a sign
    pub fn power(&mut self, a: f64, b: f64) -> f64 {
        let x = 10f64.powf(a + (b - a) * self.unit());
        if self.below(2) == 0 { x } else { -x }
    }
    pub fn scalar<T: Scalar>(&mut self) -> T {
        let x = self.normal();
        T::new(x, if T::COMPLEX { self.normal() } else { 0.0 })
    }
}

pub const KINDS: usize = 12;
/// What kinds are: see `form`.
pub const NAMES: [&str; KINDS] = ["normal", "close", "equal", "graded down", "graded up", "large coupling", "wild coupling", "nearly real pairs", "wild pairs", "integers", "close wild", "repeated pairs"];

/// A random n x n Schur form of kind 0..KINDS: real ones have about as many pairs as single eigenvalues.
pub fn form<T: Field>(r: &mut Rng, n: usize, kind: usize) -> Vec<T> {
    let mut t = vec![T::default(); n * n];
    let sep = 10f64.powi(-(r.below(17) as i32));
    let (centre, size) = (r.normal(), 10f64.powi(r.below(9) as i32 - 2));
    let pair0 = (r.normal(), r.normal().abs() + 0.1, r.power(-3.0, 3.0));
    let int = |r: &mut Rng| r.below(5) as f64 - 2.0;
    let mut j = 0;
    while j < n {
        // an eigenvalue x + i y, and the balance of its block: b = y f, c = -y / f
        let two = !T::COMPLEX && j + 1 < n && r.below(2) == 0;
        let (x, y, f) = match kind {
            1 | 10 => (centre + sep * r.normal(), 1.0 + sep * r.normal(), if kind == 1 { 1.0 + r.unit() } else { r.power(-4.0, 4.0) }),
            2 => (centre, 1.0, r.power(-1.0, 1.0)),
            7 => (r.normal(), r.power(-9.0, -1.0), r.power(-9.0, 0.0)),
            8 => (r.power(-6.0, 3.0), r.power(-9.0, 3.0), r.power(-8.0, 8.0)),
            9 => (int(r), 1.0 + r.below(2) as f64, [1.0, -2.0, 0.5][r.below(3)]),
            11 => pair0,
            _ => (r.normal(), r.normal(), r.power(-1.0, 1.0)),
        };
        let y = if y == 0.0 { 1.0 } else { y };
        if two {
            t[j + j * n] = T::new(x, 0.0);
            t[j + 1 + (j + 1) * n] = T::new(x, 0.0);
            t[j + (j + 1) * n] = T::new(y * f, 0.0);
            t[j + 1 + j * n] = T::new(-y / f, 0.0);
        } else {
            t[j + j * n] = T::new(x, if T::COMPLEX { y } else { 0.0 });
        }
        j += 1 + two as usize;
    }
    for c in 0..n {
        for i in 0..c {
            if i + 1 == c && t[c + i * n] != T::default() {
                continue;
            }
            let v: T = r.scalar();
            let f = match kind {
                5 => size * 100.0,
                6 | 10 => r.power(-8.0, 6.0),
                9 => {
                    t[i + c * n] = T::new(int(r), if T::COMPLEX { int(r) } else { 0.0 });
                    continue;
                }
                _ => 1.0,
            };
            t[i + c * n] = T::new(v.parts().0 * f, v.parts().1 * f);
        }
    }
    if kind == 3 || kind == 4 {
        // rows and columns scaled by powers of two that fall or grow; the entries of a pair keep their relation
        let step = r.below(12) as i32;
        for c in 0..n {
            for i in 0..(c + 2).min(n) {
                let k = |i: usize| if kind == 3 { -step * i as i32 } else { step * i as i32 };
                let g = |i: usize| if i > 0 && t[i + (i - 1) * n] != T::default() { i - 1 } else { i };
                let f = 2f64.powi((k(g(i)) + k(g(c))) / 2);
                let v = t[i + c * n].parts();
                if v != (0.0, 0.0) {
                    t[i + c * n] = T::new(v.0 * f, v.1 * f);
                }
            }
        }
    }
    t
}

/// The old positions in their new order, and the size of the first cluster, by the definition: blocks by decreasing key,
/// equal ones as they were, a pair by its larger key. `w` are the eigenvalues in their old order.
pub fn expected(w: &[C64], keys: &[f64]) -> (Vec<usize>, usize) {
    let mut blocks = Vec::new();
    let mut j = 0;
    while j < w.len() {
        let two = w[j].im != 0.0 && j + 1 < w.len() && w[j + 1] == w[j].conj();
        blocks.push(if two { (keys[j].max(keys[j + 1]), j, 2) } else { (keys[j], j, 1) });
        j += 1 + two as usize;
    }
    blocks.sort_by(|a, b| b.0.partial_cmp(&a.0).expect("numbers"));
    let m = blocks.iter().filter(|b| b.0 == blocks[0].0).map(|b| b.2).sum();
    (blocks.iter().flat_map(|b| b.1..b.1 + b.2).collect(), m)
}

/// A unitary matrix: the vectors of the Schur form of a random matrix.
pub fn unitary<T: Field>(r: &mut Rng, n: usize) -> Vec<T> {
    let a: Vec<T> = (0..n * n).map(|_| r.scalar()).collect();
    schur_reorder::schur_sorted(&a, n, &|_| true, &schur_reorder::never).expect("a Schur form").q
}
pub fn complex(a: &[C64]) -> Vec<(f64, f64)> {
    a.iter().map(|z| (z.re, z.im)).collect()
}

/// Two neighbours of order 1 and 2, 2 and 1, or 2 and 2 with equal or nearly equal eigenvalues, blocks out of balance by up
/// to 10^14 and couplings from 10^-14 to 10^14; with the two orders.
pub fn hard_swap(r: &mut Rng, i: usize) -> (Vec<f64>, (usize, usize)) {
    let shape = [(1, 2), (2, 1), (2, 2)][i % 3];
    let n = shape.0 + shape.1;
    let mut t = vec![0.0f64; n * n];
    let d = [0.0, 1e-16, 1e-12, 1e-8, 1e-4, 1.0][r.below(6)];
    let (x, y) = (r.normal(), 10f64.powf(-8.0 * r.unit()));
    let span = [1.0, 4.0, 14.0][r.below(3)];
    for (at, k) in [(0, shape.0), (shape.0, shape.1)] {
        let (x, y) = (x + d * r.normal(), y * (1.0 + d * r.normal()).abs().max(0.1));
        t[at * (n + 1)] = x;
        if k == 2 {
            let f = r.power(-span, span);
            t[(at + 1) * (n + 1)] = x;
            t[at + (at + 1) * n] = y * f;
            t[at + 1 + at * n] = -y / f;
        }
    }
    for c in shape.0..n {
        for k in 0..shape.0 {
            t[k + c * n] = r.power(-span, span);
        }
    }
    (t, shape)
}
