use super::super::{call_bin, run_with};
use super::*;
use sagebrush_bigint::{BigInt, BigUint};

fn rng(s: &mut u64) -> u64 {
    *s ^= *s << 13;
    *s ^= *s >> 7;
    *s ^= *s << 17;
    *s
}

fn u641(w: &[u64]) -> Vec<u8> {
    let mut v = Vec::new();
    wire::put_u641(&mut v, w);
    v
}

/// A `MAT1` of rows x cols words.
fn mat1(rows: usize, cols: usize, w: &[u64]) -> Vec<u8> {
    let mut m = b"MAT1".to_vec();
    m.extend_from_slice(&(rows as u32).to_le_bytes());
    m.extend_from_slice(&(cols as u32).to_le_bytes());
    m.extend(u641(w));
    m
}

fn frame(args: &[Vec<u8>]) -> Vec<u8> {
    let mut v = wire::MAGIC.to_vec();
    v.extend_from_slice(&(MAT_MUL_WIDE.len() as u32).to_le_bytes());
    v.extend_from_slice(MAT_MUL_WIDE.as_bytes());
    v.extend_from_slice(&(args.len() as u32).to_le_bytes());
    for a in args {
        v.extend_from_slice(&(a.len() as u32).to_le_bytes());
        v.extend_from_slice(a);
    }
    v
}

/// The offset of argument i's payload.
fn arg_at(args: &[Vec<u8>], i: usize) -> u64 {
    (4 + 4 + MAT_MUL_WIDE.len() + 4 + args[..i].iter().map(|a| 4 + a.len()).sum::<usize>() + 4) as u64
}

fn request(n: &[u64], r: usize, k: usize, c: usize, a: &[u64], b: &[u64]) -> Vec<u8> {
    let l = n.len();
    let q = frame(&[u641(n), mat1(r, k * l, a), mat1(k, c * l, b)]);
    assert_eq!(Some(q.len()), mat_mul_wide_request_len(r, k, c, l), "the request's closed form");
    q
}

fn result(r: &[u8]) -> Result<Vec<u64>, (u16, u64)> {
    let ps = wire::parse_reply(r).expect("a well-formed reply")?;
    assert_eq!(ps.len(), 1);
    Ok(wire::u641(wire::Arg { bytes: ps[0], offset: 0 }).expect("a U641 result").iter().collect())
}

fn big(w: &[u64]) -> BigInt {
    BigInt::from(BigUint::from_slice_u64(w))
}

/// l words below n, for n's top word at least 2^32 or l > 1.
fn entries(s: &mut u64, n: &[u64], count: usize) -> Vec<u64> {
    let top = n[n.len() - 1];
    let mut v = Vec::with_capacity(count * n.len());
    for _ in 0..count {
        v.extend(n[1..].iter().map(|_| rng(s)));
        v.push(rng(s) % top);
    }
    v
}

const M89: [u64; 2] = [u64::MAX, (1 << 25) - 1];

#[test]
fn the_product_equals_the_integers() {
    let mut s = 0x5eedu64;
    let mut p521 = [u64::MAX; 9];
    p521[8] = 0x1ff;
    let moduli: [&[u64]; 6] = [&[(1 << 63) + 29], &[u64::MAX - 58], &[13, 1], &M89, &[0, 0, 2], &p521];
    for n in moduli {
        let (l, m) = (n.len(), big(n));
        for (r, k, c) in [(1usize, 1usize, 1usize), (5, 7, 3), (1, 90, 2), (6, 1, 6), (17, 16, 15)] {
            let (a, b) = (entries(&mut s, n, r * k), entries(&mut s, n, k * c));
            let out = call_bin(&request(n, r, k, c, &a, &b));
            assert_eq!(Some(out.len()), mat_mul_wide_reply_len(r, c, l));
            let got = result(&out).unwrap();
            for i in 0..r {
                for j in 0..c {
                    let mut t = BigInt::from(0);
                    for x in 0..k {
                        t += big(&a[(i * k + x) * l..][..l]) * big(&b[(x * c + j) * l..][..l]);
                    }
                    assert_eq!(big(&got[(i * c + j) * l..][..l]), t % &m, "{n:?} {r}x{k}x{c} ({i}, {j})");
                }
            }
        }
    }
}

#[test]
fn refusals_have_their_codes_and_offsets() {
    let (a, b) = (vec![1u64; 2 * 3 * 2], vec![1u64; 3 * 2 * 2]);
    let good = [u641(&M89), mat1(2, 6, &a), mat1(3, 4, &b)];
    let check = |args: &[Vec<u8>], code: Code, at: u64| {
        assert_eq!(result(&call_bin(&frame(args))), Err((code as u16, at)));
    };
    let with = |i: usize, x: Vec<u8>| {
        let mut v = good.to_vec();
        v[i] = x;
        v
    };
    assert!(result(&call_bin(&frame(&good))).is_ok());
    // n: no words, too many, a zero top word, a word-size modulus
    check(&with(0, u641(&[])), Code::Count, arg_at(&good, 0) + 4);
    check(&with(0, u641(&[1; WIDE_MAX_WORDS + 1])), Code::Count, arg_at(&good, 0) + 4);
    check(&with(0, u641(&[5, 0])), Code::Domain, arg_at(&good, 0) + 12 + 8);
    check(&with(0, u641(&[(1 << 63) - 25])), Code::Domain, arg_at(&good, 0) + 12);
    // an entry equal to n, and one above it only in its low word: at the
    // entry's first word, in A and in B
    let mut x = a.clone();
    x[8..10].copy_from_slice(&M89);
    check(&with(1, mat1(2, 6, &x)), Code::Domain, arg_at(&good, 1) + 24 + 64);
    let mut n = M89;
    n[0] = 7;
    let mut x = b.clone();
    x[2..4].copy_from_slice(&[8, n[1]]);
    check(&[u641(&n), good[1].clone(), mat1(3, 4, &x)], Code::Domain, arg_at(&good, 2) + 24 + 16);
    x[2] = 6;
    assert!(result(&call_bin(&frame(&[u641(&n), good[1].clone(), mat1(3, 4, &x)]))).is_ok());
    // a row of half entries; inner dimensions that differ; an empty matrix
    check(&with(1, mat1(4, 3, &a)), Code::Count, arg_at(&good, 1));
    check(&with(2, mat1(2, 6, &b)), Code::Domain, arg_at(&good, 2));
    check(&with(1, mat1(0, 6, &[])), Code::Count, arg_at(&good, 1) + 4);
    // closed forms on an overflow
    assert_eq!(mat_mul_wide_request_len(usize::MAX, 2, 2, 2), None);
    assert_eq!(mat_mul_wide_request_len(1, 1, 1, usize::MAX), None);
    assert_eq!(mat_mul_wide_reservation(usize::MAX, 2, 2, &M89), None);
}

#[test]
fn truncations_and_manglings_are_error_replies() {
    let mut s = 37u64;
    let (a, b) = (entries(&mut s, &M89, 6), entries(&mut s, &M89, 6));
    let q = request(&M89, 2, 3, 2, &a, &b);
    let e = run_with(&q, q.len() - 1).unwrap_err();
    assert_eq!((e.code, e.offset), (Code::Cap, 0), "one byte past the frame cap");
    assert!(run_with(&q, q.len()).is_ok());
    for cut in 0..q.len() {
        assert!(result(&call_bin(&q[..cut])).unwrap_err().1 <= cut as u64, "{cut}");
    }
    for i in 0..q.len() {
        for x in [1u8, 0x80, 0xff] {
            let mut m = q.clone();
            m[i] ^= x;
            let _ = result(&call_bin(&m));
        }
    }
}

/// The hosts' bound on the reservation (lib/_sage_ffmat_bin.py
/// _wide_engine_reservation), from the shape and n's bits alone.
fn host_bound(r: usize, k: usize, c: usize, bits: u64) -> u64 {
    let (r, k, c, l) = (r as u64, k as u64, c as u64, bits.div_ceil(64));
    let start = (1 << 29).min((u64::MAX / k).isqrt() + 1);
    let need = 2 * bits + u64::from(64 - k.leading_zeros()) + 1;
    let primes = need / u64::from(62 - start.leading_zeros()) + 1;
    let extra = (2 * (r * k + k * c + r * c) + 8 * (r + k + c) + 64).min(1 << 24);
    let extra = if r.min(k).min(c) >= 384 { extra } else { 0 };
    let consts = primes * (96 + 8 * l) + 64 * l + 256;
    let product = 8 * ((l + 1) * (r * k + k * c) + r * c + c + extra);
    let result = 8 * l * r * c;
    (consts + 4 * primes * r * c + product.max(result)).max(2 * result + 26) + ECH_SLACK
}

#[test]
fn the_hosts_bound_on_the_reservation_holds() {
    let dims = [1usize, 2, 5, 31, 160, 383, 384, 385, 1000, 1537, 4096];
    let mut worst = 0f64;
    for bits in [64usize, 65, 89, 128, 521, 2048, 4096] {
        // (the least n of so many bits and the greatest: n's bits decide)
        let mut lo = vec![0; bits.div_ceil(64)];
        lo[(bits - 1) / 64] = 1 << ((bits - 1) % 64);
        for &r in &dims {
            for &k in dims.iter().chain(&[1 << 16, 1 << 20]) {
                for &c in &dims {
                    let Some(need) = mat_mul_wide_reservation(r, k, c, &lo) else {
                        // (a reply past a frame's u32 lengths, only)
                        assert!(8 * lo.len() * r * c + 26 > u32::MAX as usize);
                        continue;
                    };
                    let bound = host_bound(r, k, c, bits as u64);
                    assert!(need <= bound, "{bits} bits {r}x{k}x{c}: {need} > {bound}");
                    worst = worst.max(bound as f64 / need as f64);
                }
            }
        }
    }
    assert!(worst < 1.5, "the bound is loose: {worst}");
}
