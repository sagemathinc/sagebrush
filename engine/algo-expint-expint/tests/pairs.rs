//! The steps on pairs of doubles (src/dd.rs) against the papers' algorithms run in Python (scripts/pair_steps.py), bit by bit.
#[allow(dead_code)]
#[path = "../src/dd.rs"]
mod dd;
#[allow(dead_code)]
#[rustfmt::skip]
#[path = "../src/tables.rs"]
mod tables;
use dd::{sqrt, Dd};

#[test]
fn steps_are_the_papers() {
    let mut rows = 0;
    for line in include_str!("pairs.txt").lines() {
        let v: Vec<u64> = line.split(' ').map(|w| u64::from_str_radix(w, 16).unwrap()).collect();
        assert_eq!(v.len(), 18);
        let d = |i: usize| Dd { h: f64::from_bits(v[i]), l: f64::from_bits(v[i + 1]) };
        let (a, b) = (d(0), d(2));
        let abs = if a.h < 0.0 { -a } else { a };
        let r = [
            ("sum, Algorithm 6", a + b),
            ("product, Algorithm 10", a * b),
            ("quotient, Algorithm 17", a / b),
            ("mul_f, Algorithm 8", a.mul_f(b.h)),
            ("add_f, Algorithm 4", a.add_f(b.h)),
            ("div_f, Algorithm 15", a.div_f(b.h)),
            ("sqrt, Algorithm 8 of [LLMPR]", sqrt(abs)),
        ];
        for (i, (name, x)) in r.iter().enumerate() {
            let w = d(4 + 2 * i);
            assert!(x.h == w.h && x.l == w.l, "{name}: {a:?}, {b:?}: {x:?}, not {w:?}");
        }
        rows += 1;
    }
    assert_eq!(rows, 81);
}
