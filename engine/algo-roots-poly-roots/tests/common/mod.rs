#![allow(dead_code)]
use polyroots::*;
use polyroots_check::{check_all, Answer, Report};
pub struct Rng(pub u64);
impl Rng {
    pub fn next(&mut self) -> u64 {
        // splitmix64 (Steele, Lea, Flood 2014)
        self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
        z ^ (z >> 31)
    }
    pub fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / 9007199254740992.0
    }
    pub fn sym(&mut self) -> f64 {
        2.0 * self.unit() - 1.0
    }
    pub fn below(&mut self, n: u64) -> u64 {
        self.next() % n
    }
}
pub fn re(v: &[f64]) -> Vec<C64> {
    v.iter().map(|&x| C64::new(x, 0.0)).collect()
}
pub fn opts(method: Method, polish: bool) -> Options {
    Options { method, polish }
}
/// Hands an answer to the independent check.
pub fn verify(c: &[C64], r: &Roots) -> Result<Report, String> {
    let c: Vec<(f64, f64)> = c.iter().map(|c| (c.re, c.im)).collect();
    let z: Vec<(f64, f64)> = r.roots.iter().map(|c| (c.re, c.im)).collect();
    check_all(
        &c,
        &Answer {
            roots: &z,
            radius: &r.radius,
            multiplicity: &r.multiplicity,
            backward_error: &r.backward_error,
            condition: &r.condition,
            set_backward_error: r.set_backward_error,
        },
    )
}
/// Real coefficients: conjugates are exact, and each pair is counted.
pub fn conjugate(r: &Roots) -> bool {
    let mut up: Vec<C64> = r.roots.iter().filter(|z| z.im > 0.0).copied().collect();
    let mut dn: Vec<C64> = r.roots.iter().filter(|z| z.im < 0.0).map(|z| z.conj()).collect();
    let k = |a: &C64, b: &C64| a.re.total_cmp(&b.re).then(a.im.total_cmp(&b.im));
    up.sort_by(k);
    dn.sort_by(k);
    up == dn
}
