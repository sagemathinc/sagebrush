//! Stop during a Groebner basis on several threads: wherever it comes, also
//! in a worker, the call ends with the Stop itself and not with an error (a
//! worker's panic turned into "a scoped thread panicked"), and the next call
//! is right.  One test: the request flag is process-wide.

use num_traits::One;
use sagebrush_bigint::BigInt;
use sagebrush_interrupt::{catch, clear, request, Interrupted};
use sagebrush_mpoly::{call, QPoly};
use std::time::Instant;

/// n quadrics in n variables, all monomials with small coefficients from a
/// fixed generator, over Q (p = 0) or modulo p.
fn system(n: usize, p: u64) -> Vec<Vec<u8>> {
    let mut s = 20261230u64;
    let mut coefficient = || {
        s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (s >> 33) % 97 + 1
    };
    (0..n)
        .map(|_| {
            let mut terms = vec![];
            for i in 0..=n {
                for j in i..=n {
                    let mut e = [0; 9];
                    e[i] += 1;
                    e[j] += 1;
                    terms.push(format!("{}:{}", e[..n].iter().map(|k| k.to_string()).collect::<Vec<_>>().join(","), coefficient()));
                }
            }
            let f = QPoly::from_text(n, &terms.join(";")).unwrap();
            if p == 0 { f.to_bytes() } else { QPoly { num: f.num.reduce_mod(p), den: BigInt::one(), p }.to_bytes() }
        })
        .collect()
}

fn basis(fs: &[Vec<u8>]) -> Result<Result<Vec<Vec<u8>>, String>, Interrupted> {
    let mut args: Vec<&[u8]> = vec![b"degrevlex"];
    args.extend(fs.iter().map(|f| f.as_slice()));
    catch(|| call("groebner", &args))
}

#[test]
fn a_stop_in_a_worker_is_a_stop() {
    std::env::set_var("SAGEBRUSH_THREADS", "8");
    let small: Vec<Vec<u8>> = ["2,0:1;0,1:-1", "0,2:1;0,0:-2"].iter().map(|t| QPoly::from_text(2, t).unwrap().to_bytes()).collect();
    let right = basis(&small).unwrap().unwrap();
    // over Q the images modulo several primes, and modulo p the rows of one
    // large matrix, are what the threads share
    let mut stopped = 0;
    for (n, p) in [(4, 0), (5, 0), (8, 32003)] {
        let fs = system(n, p);
        let t = Instant::now();
        basis(&fs).unwrap().unwrap();
        let whole = t.elapsed();
        for k in 1..=25 {
            let r = std::thread::scope(|s| {
                s.spawn(move || {
                    std::thread::sleep(whole * k / 26);
                    request();
                });
                // (any other panic goes through `catch` and fails the test)
                basis(&fs)
            });
            clear();
            stopped += u32::from(r.is_err());
            assert_eq!(basis(&small).unwrap().unwrap(), right, "the next call");
        }
    }
    assert!(stopped >= 15, "only {stopped} of 75 were stopped");
}
