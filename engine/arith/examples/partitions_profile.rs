//! Where the time of a ball-arithmetic p(n) goes: the primitives at a precision.
use sagebrush_ball::Ball;
use sagebrush_bigint::BigInt;
use std::time::Instant;

fn t<F: FnMut()>(name: &str, p: u64, mut f: F) {
    let s = Instant::now();
    f();
    println!("{name:>10} at {p:>7} bits: {:.4} s", s.elapsed().as_secs_f64());
}

fn main() {
    for p in [4_000u64, 12_000, 40_000, 120_000] {
        t("pi", p, || drop(sagebrush_ball::pi(p)));
        t("ln2", p, || drop(sagebrush_ball::ln2(p)));
        let x = Ball::from_rational(&BigInt::from(256_000_001i64), &BigInt::from(1000i64), p);
        t("exp", p, || drop(x.exp(p)));
        let y = Ball::from_rational(&BigInt::from(1i64), &BigInt::from(7i64), p);
        t("cos", p, || drop(y.cos(p)));
        t("sqrt", p, || drop(Ball::from_int(&BigInt::from(24_000_000_000i64)).sqrt(p)));
        let a = x.exp(p).unwrap();
        t("mul x100", p, || for _ in 0..100 { drop(a.mul(&a, p)) });
        t("recip", p, || drop(a.recip(p)));
    }
}
