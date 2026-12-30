#![allow(dead_code)]
use polytope_dd::*;

pub fn q(n: i64, d: i64) -> Q {
    Q::new(BigInt::from(n), BigInt::from(d))
}
pub fn qs(r: &[i64]) -> Vec<Q> {
    r.iter().map(|&x| q(x, 1)).collect()
}
pub fn hin(dim: usize, i: &[Vec<i64>], e: &[Vec<i64>]) -> HInput {
    HInput { dim, inequalities: i.iter().map(|r| qs(r)).collect(), equations: e.iter().map(|r| qs(r)).collect() }
}
pub fn vin(dim: usize, p: &[Vec<i64>], r: &[Vec<i64>], l: &[Vec<i64>]) -> VInput {
    let f = |x: &[Vec<i64>]| x.iter().map(|r| qs(r)).collect();
    VInput { dim, points: f(p), rays: f(r), lines: f(l) }
}
pub fn go() -> bool {
    false
}
pub fn h(i: &HInput) -> Polyhedron {
    from_h(i, &Limits::default(), &go).unwrap().0
}
pub fn v(i: &VInput) -> Polyhedron {
    from_v(i, &Limits::default(), &go).unwrap().0
}
pub fn fv(p: &Polyhedron) -> Vec<u64> {
    p.f_vector(&Limits::default(), &go).unwrap()
}
pub fn vol(p: &Polyhedron) -> Volume {
    p.volume(&Limits::default(), &go).unwrap()
}
pub fn cube(d: usize) -> HInput {
    let mut r = vec![];
    for i in 0..d {
        for s in [1, -1] {
            let mut x = vec![0; d + 1];
            x[0] = 1;
            x[i + 1] = s;
            r.push(x);
        }
    }
    hin(d, &r, &[])
}
/// The outputs of p as inputs again.
pub fn back(p: &Polyhedron) -> (HInput, VInput) {
    let z = |r: &[Vec<BigInt>]| r.iter().map(|r| r.iter().cloned().map(Q::from_integer).collect()).collect();
    let dim = p.ambient_dim();
    (
        HInput { dim, inequalities: z(p.inequalities()), equations: p.equations().to_vec() },
        VInput { dim, points: p.points().to_vec(), rays: z(p.rays()), lines: p.lines().to_vec() },
    )
}
pub struct Rng(pub u64);
impl Rng {
    /// std's hash of a counter, reduced to 0..n.
    pub fn below(&mut self, n: u64) -> u64 {
        self.0 += 1;
        let mut h = std::collections::hash_map::DefaultHasher::new();
        std::hash::Hasher::write_u64(&mut h, self.0);
        std::hash::Hasher::finish(&h) % n
    }
    pub fn int(&mut self, m: i64) -> i64 {
        self.below(2 * m as u64 + 1) as i64 - m
    }
    pub fn row(&mut self, d: usize, m: i64) -> Vec<i64> {
        (0..d).map(|_| self.int(m)).collect()
    }
}
pub fn binom(n: u64, k: u64) -> u64 {
    if k > n {
        return 0;
    }
    (0..k).fold(1, |b, i| b * (n - i) / (i + 1))
}
pub fn fact(n: u64) -> u64 {
    (1..=n).product()
}
