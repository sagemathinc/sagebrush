// isprime: ntheory::isprime is BPSW above 3.3e24, a probable-prime test with
// no certificate (src/domains/ntheory.rs:L1344), so this problem (a proof of
// primality) is "not supported". The BPSW time is recorded in the error text.
use symplex::ntheory::isprime;
use symplex_bench::*;

fn main() {
    let a = args();
    let inp = input(&a);
    let n = big(&inp["n"]);
    let (times, r) = bench(|| n.clone(), |m| isprime(m));
    let why = format!(
        "isprime is BPSW (no proof); it said {:?} in {:.4} s",
        r,
        min(&times)
    );
    not_supported(&a, &why);
}
