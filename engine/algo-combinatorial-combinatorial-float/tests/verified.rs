//! Random values judged by check/: integers must be correctly rounded, reals within 1/2 + 2^-20 ulp.
use combinatorial_check as check;
use combinatorial_check::Verdict::{self, *};
use combinatorial_float::*;

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        // a counter times 2^64 (sqrt(5) - 1)/2, the halves of a 128-bit square folded: good enough for test points
        self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
        let p = (self.0 as u128) * (self.0 as u128 | 1);
        let q = ((p >> 64) as u64 ^ p as u64).wrapping_mul(0x9e3779b97f4a7c15);
        q ^ (q >> 29)
    }
    fn u(&mut self, a: f64, b: f64) -> f64 {
        a + (b - a) * (self.next() >> 11) as f64 * 2f64.powi(-53)
    }
    fn int(&mut self, a: f64, b: f64) -> f64 {
        self.u(a, b + 1.0).floor()
    }
    fn big(&mut self, a: f64, b: f64) -> f64 {
        2f64.powf(self.u(a, b)).floor()
    }
}
#[derive(Default, Debug)]
struct Tally {
    right: usize,
    undecided: usize,
}
impl Tally {
    #[track_caller]
    fn add(&mut self, v: Verdict, what: std::fmt::Arguments) {
        match v {
            Right => self.right += 1,
            Undecided => self.undecided += 1,
            Wrong => panic!("wrong: {what}"),
        }
    }
    #[track_caller]
    fn at_least(&self, n: usize) {
        println!("{self:?}");
        assert!(self.right >= n, "{self:?}");
    }
}

#[test]
fn integers() {
    judge_integers(480);
}
#[test]
#[ignore = "long: cargo test --release -- --ignored"]
fn integers_full() {
    judge_integers(4000);
}
fn judge_integers(points: usize) {
    let (mut r, mut t) = (Rng(1), Tally::default());
    for i in 0..points {
        let n = if i % 2 == 0 { r.int(0.0, 1100.0) } else { r.big(5.0, 1023.0) };
        let k = if i % 2 == 0 { r.int(0.0, n) } else { r.int(0.0, 30.0) };
        t.add(check::comb(n, k, comb(n, k)), format_args!("comb {n} {k}"));
        t.add(check::comb(n, k, binom(n, k)), format_args!("binom {n} {k}"));
        t.add(check::perm(n, k, perm(n, k)), format_args!("perm {n} {k}"));
        let (n, k) = (n.max(1.0), if i % 3 == 0 { r.big(1.0, 1000.0) } else { k });
        t.add(check::repetition(n, k, comb_repetition(n, k)), format_args!("rep {n} {k}"));
        let k = k.max(1.0);
        t.add(check::multifactorial(n, k, factorialk(n, k).unwrap()), format_args!("factorialk {n} {k}"));
        let n = r.int(0.0, 400.0);
        t.add(check::multifactorial(n, 2.0, factorial2(n).unwrap()), format_args!("factorial2 {n}"));
        t.add(check::multifactorial(n, 1.0, factorial(n)), format_args!("factorial {n}"));
    }
    t.at_least(7 * points);
}
#[test]
fn stirling() {
    judge_stirling(120);
}
#[test]
#[ignore = "long: cargo test --release -- --ignored"]
fn stirling_full() {
    judge_stirling(1200);
}
fn judge_stirling(points: usize) {
    let (mut r, mut t) = (Rng(2), Tally::default());
    for i in 0..points {
        let (n, k) = match i % 3 {
            0 => (r.int(1.0, 230.0), 0.0),
            1 => (r.int(1.0, 1030.0), 1.0),
            _ => (r.big(5.0, 300.0), 2.0),
        };
        let k = if k == 0.0 { r.int(1.0, n) } else if k == 1.0 { r.int(1.0, 9.0).min(n) } else { n - r.int(0.0, 8.0) };
        t.add(check::stirling2(n, k, stirling2(n, k).unwrap()), format_args!("stirling2 {n} {k}"));
    }
    t.at_least(points);
}
#[test]
fn sequences() {
    assert_eq!(check::bernoulli(&bernoulli(264)), Right);
    assert_eq!(check::euler(&euler(200)), Right);
}
#[test]
fn reals() {
    judge_reals(210);
}
#[test]
#[ignore = "long: cargo test --release -- --ignored"]
fn reals_full() {
    judge_reals(700);
}
fn judge_reals(points: usize) {
    let (mut r, mut t) = (Rng(3), Tally::default());
    for i in 0..points {
        let (n, k) = match i % 7 {
            0 => (r.u(-30.0, 30.0), r.u(-30.0, 30.0)),
            1 => (r.u(-300.0, 300.0), r.u(-300.0, 300.0)),
            2 => (r.int(-9.0, 9.0) + r.u(0.5, 1.0) * 2f64.powf(r.u(-48.0, -5.0)), r.u(-9.0, 9.0)),
            3 => (r.u(-9.0, 9.0), r.int(-9.0, 9.0) + r.u(0.5, 1.0) * 2f64.powf(r.u(-48.0, -5.0))),
            4 => (r.big(20.0, 300.0), r.u(-3.0, 6.0)),
            5 => (r.u(-3.0, 3.0), 2f64.powf(r.u(10.0, 300.0))),
            _ => (r.u(-1.0, 1.0) * 2f64.powf(r.u(-300.0, 0.0)), r.u(-1.0, 1.0) * 2f64.powf(r.u(-300.0, 0.0))),
        };
        if n.fract() == 0.0 && n < 0.0 {
            continue;
        }
        t.add(check::binom_real(n, k, binom(n, k)), format_args!("binom {n} {k}: {}", binom(n, k)));
        t.add(check::repetition_real(n, k, comb_repetition(n, k)), format_args!("rep {n} {k}: {}", comb_repetition(n, k)));
        let (a, b) = (n.abs().max(k.abs()), n.abs().min(k.abs()));
        t.add(check::perm_real(a, b, perm(a, b)), format_args!("perm {a} {b}: {}", perm(a, b)));
        let m = b.max(MIN_ORDER * 16.0);
        t.add(check::multifactorial_real(n, m, factorialk_extended(n, m).unwrap()), format_args!("factorialk_extended {n} {m}"));
        t.add(check::perm_real(b, b, factorial(b)), format_args!("factorial {b}"));
    }
    t.at_least(4 * points);
}
