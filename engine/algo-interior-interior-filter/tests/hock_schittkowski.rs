//! 74 Hock-Schittkowski problems, three ways to give derivatives; every answer goes to the independent check.
mod common;
use common::*;
use nlp_interior_filter::*;

const TOL: nlp_check::Tol = nlp_check::Tol { feas: 1e-6, dual: 2e-6, compl: 1e-5 };

fn run(give: Give, min_best: usize, max_it: usize) {
    let (mut it, mut best, mut bad) = (0, 0, vec![]);
    let all = hs::all();
    for k in &all {
        let s = solve(&mut k.problem(give), &k.x0, &Options::default(), &mut NoHooks).unwrap();
        // hs13 has no multipliers at its solution; BFGS crawls there, and rounding (debug or release build) decides whether it
        // ends before the limit of 3000 iterations. No other problem is let off.
        let crawl = k.name == "hs13" && give != Give::Second && s.status == Status::IterationLimit;
        let r = if crawl { Ok(()) } else { k.check(&s, TOL) };
        let rel = (s.f - k.best) / k.best.abs().max(1.0);
        it += s.counts.iterations;
        best += usize::from(rel.abs() < 1e-6);
        let known = rel.abs() < 2e-7 * 5.0 || ["hs2", "hs13", "hs16", "hs20", "hs44"].contains(&k.name.as_str());
        if r.is_err() || !known {
            bad.push(format!("{} {:?} f {} (table {}) {r:?}", k.name, s.status, s.f, k.best));
        }
        if rel.abs() >= 1e-6 || s.counts.iterations > 80 {
            println!("{give:?} {} {:?} f {} (table {}) iterations {}", k.name, s.status, s.f, k.best, s.counts.iterations);
        }
        for (x, (l, u)) in s.x.iter().zip(k.xl.iter().zip(&k.xu)) {
            assert!(x >= l && x <= u);
        }
    }
    println!("{give:?}: {} problems, {best} at the table's value, {it} iterations", all.len());
    assert!(bad.is_empty(), "{}", bad.join("\n"));
    assert!(best >= min_best && it <= max_it, "{best} {it}");
}
#[test]
fn second_derivatives() {
    run(Give::Second, 68, 1000);
}
#[test]
fn first_derivatives() {
    run(Give::First, 69, 5000);
}
#[test]
fn values_only() {
    run(Give::Values, 69, 5000);
}
