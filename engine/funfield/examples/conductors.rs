//! Conductors of y^2 = x^3 + a x + b over F_q(t), all a of degree <= A and b of degree <= B: curves a second.
//! cargo run --release -p sagebrush-funfield --features parallel --example conductors [p = 5] [A = 2] [B = 3] [threads = 1]

use sagebrush_funfield::{bad_reductions, Element, RationalField, ResidueField};
use std::time::Instant;

fn main() {
    let n: Vec<u64> = std::env::args().skip(1).map(|a| a.parse().expect("a number")).collect();
    let at = |i: usize, d: u64| n.get(i).copied().unwrap_or(d);
    let (p, da, db, threads) = (at(0, 5), at(1, 2) as u32, at(2, 3) as u32, at(3, 1) as usize);
    let k = RationalField::new(ResidueField::prime(p));
    let poly = |mut n: u64, d: u32| {
        k.polynomial(&(0..=d).map(|_| { let c = n % p; n /= p; c }).collect::<Vec<_>>())
    };
    let zero = k.polynomial(&[]);
    let curves: Vec<[Element; 5]> = (0..p.pow(da + 1))
        .flat_map(|a| (0..p.pow(db + 1)).map(move |b| (a, b)))
        .map(|(a, b)| [zero.clone(), zero.clone(), zero.clone(), poly(a, da), poly(b, db)])
        .collect();
    let start = Instant::now();
    let threads = if cfg!(feature = "parallel") { threads } else { 1 };
    let all = bad_reductions(&k, &curves, Some(threads));
    let s = start.elapsed().as_secs_f64();
    let mut degrees = std::collections::BTreeMap::new();
    for bad in all.iter().flatten() {
        *degrees.entry(bad.iter().map(|b| b.data.f as usize * b.place.degree()).sum::<usize>()).or_insert(0u64) += 1;
    }
    println!("{} models over F_{p}(t) in {s:.3} s on {threads} threads: {:.0} a second", curves.len(), curves.len() as f64 / s);
    println!("singular: {}; curves by the degree of the conductor: {degrees:?}", all.iter().filter(|b| b.is_none()).count());
}
