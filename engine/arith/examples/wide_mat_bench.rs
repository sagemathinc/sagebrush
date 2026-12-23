// Products over Z/n, n of several words: the multimodular mul_wide against
// a direct product on 32-bit halves with one reduction an entry (the
// alternative it was chosen over), at n x n x n.  Built for wasm32-wasip1
// too (node's WASI), where the 64 x 64 -> 128-bit products are emulated.
use sagebrush_arith::nmod_mat::{mul_wide, wide_primes, with_fast_product};
use std::time::Instant;

fn t<F: FnMut()>(mut f: F) -> f64 {
    let mut best = f64::MAX;
    let start = Instant::now();
    for i in 0.. {
        let s = Instant::now();
        f();
        best = best.min(s.elapsed().as_secs_f64());
        if i >= 2 && start.elapsed().as_secs_f64() > 0.3 {
            break;
        }
    }
    best * 1e3
}

/// The direct product's inner loops (delayed carries: per output half a sum
/// of the low and of the high halves of the partial products), without its
/// final reduction: a lower bound for its time.
fn direct(a: &[u64], b: &[u64], l: usize, r: usize, k: usize, c: usize) -> u64 {
    let h = |v: &[u64]| -> Vec<u32> { v.iter().flat_map(|&x| [x as u32, (x >> 32) as u32]).collect() };
    let (a, m) = (h(a), 2 * l);
    let mut bt = vec![0u64; k * c * l];
    for i in 0..k {
        for j in 0..c {
            bt[(j * k + i) * l..(j * k + i + 1) * l].copy_from_slice(&b[(i * c + j) * l..(i * c + j + 1) * l]);
        }
    }
    let b = h(&bt);
    let (mut lo, mut hi, mut x) = (vec![0u64; 2 * m], vec![0u64; 2 * m], 0);
    for i in 0..r {
        for j in 0..c {
            lo.fill(0);
            hi.fill(0);
            for (p, q) in a[i * k * m..(i + 1) * k * m].chunks_exact(m).zip(b[j * k * m..(j + 1) * k * m].chunks_exact(m)) {
                for (s, &u) in p.iter().enumerate() {
                    for ((lo, hi), &v) in lo[s..s + m].iter_mut().zip(&mut hi[s..s + m]).zip(q) {
                        let y = u64::from(u) * u64::from(v);
                        *lo += y & 0xffff_ffff;
                        *hi += y >> 32;
                    }
                }
            }
            x ^= lo.iter().zip(&hi).fold(0, |s, (&u, &v)| s ^ u ^ v.rotate_left(7));
        }
    }
    x
}

fn main() {
    let mut s = 7u64;
    for l in [2usize, 4, 9, 16, 32, 64, 128, 256] {
        for n in [1usize, 4, 8, 32, 160, 400] {
            if n * n * n * l * l > 400_000_000 {
                continue;
            }
            let mut md = vec![u64::MAX; l];
            md[l - 1] = (1 << 25) - 1; // (89 bits for two words)
            let mut m = || -> Vec<u64> {
                (0..n * n * l).map(|i| { s ^= s << 13; s ^= s >> 7; s ^= s << 17; if i % l == l - 1 { s >> 40 } else { s } }).collect()
            };
            let (a, b) = (m(), m());
            let multi = t(|| {
                std::hint::black_box(with_fast_product(1 << 24, || mul_wide(&md, a.clone(), b.clone(), n, n, n)));
            });
            let dir = t(|| {
                std::hint::black_box(direct(&a, &b, l, n, n, n));
            });
            println!("{} bits n={n}: {} primes, multimodular {multi:.4} ms, direct (no reduction) {dir:.4} ms", 64 * l - 39, wide_primes(n, &md).unwrap());
        }
    }
}
