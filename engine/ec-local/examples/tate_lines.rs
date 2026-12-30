//! Reads lines `p a1 a2 a3 a4 a6` and prints `kodaira f c rounds`, by the
//! long way (and by the quick way too where it decides: they must agree).

use sagebrush_bigint::BigInt;
use sagebrush_ec_local::{local_data, tate, zp::Zp, Model};
use std::io::{BufRead, Write};

fn main() {
    let mut out = std::io::BufWriter::new(std::io::stdout().lock());
    for line in std::io::stdin().lock().lines() {
        let line = line.expect("a line");
        let mut words = line.split_whitespace();
        let p: u64 = words.next().and_then(|w| w.parse().ok()).expect("p");
        let a: Vec<BigInt> = words.map(|w| w.parse().expect("an integer")).collect();
        let l = Zp::new(p);
        let a = Model(a.try_into().expect("five coefficients"));
        match tate(&l, &a) {
            None => writeln!(out, "singular"),
            Some((d, _)) => {
                assert_eq!(local_data(&l, &a).as_ref(), Some(&d), "{line}");
                writeln!(out, "{} {} {} {}", d.kodaira, d.f, d.c, d.rounds)
            }
        }
        .expect("written");
    }
}
