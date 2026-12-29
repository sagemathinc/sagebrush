//! Thousands of ordinary matrices, every output by check/. ORDINARY=seed,count for more (tools: RESULTS.md).
mod common;
use common::*;
use strong_rrqr::*;

#[test]
fn ordinary_matrices() {
    let v = std::env::var("ORDINARY").unwrap_or(full("1,3000", "1,300").into());
    let (seed, count) = v.split_once(',').map(|(a, b)| (a.parse::<u64>().unwrap(), b.parse::<usize>().unwrap())).unwrap();
    let mut r = Rng(seed);
    let (mut swaps, mut with) = (0, 0);
    for t in 0..count {
        let (mm, n) = (1 + r.below(16), 1 + r.below(16));
        let kind = r.below(KINDS);
        let f = [1.0, 1.0 + 1e-6, 1.1, 2.0, 2.0, 5.0][r.below(6)];
        let pick = match r.below(4) {
            0 => Pick::Tol(10f64.powf(-8.0 * (r.f() + 1.0))),
            1 => Pick::Diagonal(10f64.powf(-8.0 * (r.f() + 1.0))),
            _ => Pick::Rank(r.below(mm.min(n) + 1)),
        };
        let o = Options::with_f(f);
        let s = if t % 4 == 0 {
            let (a, name) = family::<Z>(&mut r, kind, mm, n);
            decompositions(&a, pick, o, name);
            rrqr(&a, pick, o, true).quality().swaps
        } else {
            let (a, name) = family::<f64>(&mut r, kind, mm, n);
            decompositions(&a, pick, o, name);
            rrqr(&a, pick, o, true).quality().swaps
        };
        swaps += s;
        with += (s > 0) as usize;
    }
    println!("{count} matrices, {with} with interchanges, {swaps} of them");
}
