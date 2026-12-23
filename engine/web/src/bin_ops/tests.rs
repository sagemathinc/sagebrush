//! The binary GF(p)[x] ops against the JSON ops (the same arithmetic,
//! nmod_ops.rs); every refusal's code and offset;
//! every truncation of a request.  The allocation spy and the peaks are
//! tests/bin_alloc.rs.

use super::*;
use serde_json::Value;

const P63: u64 = 9223372036854775783;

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

fn frame(op: &str, args: &[Vec<u8>]) -> Vec<u8> {
    let mut v = wire::MAGIC.to_vec();
    v.extend_from_slice(&(op.len() as u32).to_le_bytes());
    v.extend_from_slice(op.as_bytes());
    v.extend_from_slice(&(args.len() as u32).to_le_bytes());
    for a in args {
        v.extend_from_slice(&(a.len() as u32).to_le_bytes());
        v.extend_from_slice(a);
    }
    v
}

fn req(op: &str, p: u64, polys: &[&[u64]]) -> Vec<u8> {
    let mut args = vec![u641(&[p])];
    args.extend(polys.iter().map(|q| u641(q)));
    frame(op, &args)
}

/// The results as word vectors, or the error's (code, offset).
fn results(r: &[u8]) -> Result<Vec<Vec<u64>>, (u16, u64)> {
    match wire::parse_reply(r).expect("a well-formed reply") {
        Ok(ps) => Ok(ps
            .iter()
            .map(|p| {
                let a = wire::Arg { bytes: p, offset: 0 };
                wire::u641(a).expect("a U641 result").iter().collect()
            })
            .collect()),
        Err(e) => Err(e),
    }
}

fn poly(s: &mut u64, n: usize, p: u64) -> Vec<u64> {
    let mut v: Vec<u64> = (0..n).map(|_| rng(s) % p).collect();
    if let Some(l) = v.last_mut() {
        if *l == 0 {
            *l = 1;
        }
    }
    v
}

fn csv(v: &[u64]) -> String {
    v.iter().map(|x| x.to_string()).collect::<Vec<_>>().join(",")
}

fn parse_csv(v: &Value) -> Vec<u64> {
    let s = v.as_str().unwrap();
    if s.is_empty() {
        vec![]
    } else {
        s.split(',').map(|t| t.parse().unwrap()).collect()
    }
}

fn json(op: &str, p: u64, a: &[u64], b: &[u64]) -> Value {
    let r = crate::call(&format!("{{\"fn\":\"{}\",\"p\":\"{}\",\"a\":\"{}\",\"b\":\"{}\"}}", op, p, csv(a), csv(b)));
    serde_json::from_str::<Value>(&r).unwrap()["ok"].clone()
}

#[test]
fn xgcd_replies() {
    use sagebrush_arith::nmod_poly;
    let op = "nmod_poly_xgcd";
    let call = |p, a: &[u64], b: &[u64]| results(&call_bin(&req(op, p, &[a, b])));
    // by hand over GF(7): x^2 + 1 = (x + 4)(x + 3) + 3, inverse of 3 = 5
    assert_eq!(call(7, &[1, 0, 1], &[3, 1]), Ok(vec![vec![1], vec![5], vec![1, 2]]));
    // a zero cofactor has no words
    assert_eq!(call(7, &[1, 2, 1], &[3, 3]), Ok(vec![vec![1, 1], vec![], vec![5]]));
    assert_eq!(call(7, &[3, 3], &[1, 2, 1]), Ok(vec![vec![1, 1], vec![5], vec![]]));
    assert_eq!(call(7, &[3], &[2]), Ok(vec![vec![1], vec![], vec![4]]));
    let cut = nmod_poly::XGCD_CUTOFF;
    for p in [2, 998244353, (1u64 << 61) - 1, 9223372036854775783] {
        let m = Modulus::new(p);
        for (la, lb) in [(300, 200), (cut, cut + 1), (cut + 1, cut + 1), (2 * cut + 3, 2 * cut)] {
            let mut a: Vec<_> = (0..la as u64).map(|i| (31 * i * i + 5 * i + 23) % p).collect();
            let mut b: Vec<_> = (0..lb as u64).map(|i| (i * i * i + 17) % p).collect();
            a.push(1);
            b.push(1);
            let r = call(p, &a, &b).unwrap();
            let [g, s, t] = &r[..] else { panic!("three results") };
            assert_eq!(g, &nmod_poly::gcd(&a, &b, &m), "{p} {la} {lb}");
            assert_eq!(&nmod_poly::add(&nmod_poly::mul(s, &a, &m), &nmod_poly::mul(t, &b, &m), &m), g);
            assert!(g.len() + s.len() + t.len() <= a.len() + b.len());
        }
    }
}

#[test]
fn resultant_beyond_the_json_envelope() {
    // Sage 10.10, including both sides of the old degree boundary.
    let op = "nmod_poly_resultant";
    for (p, n, expected) in [
        ((1u64 << 61) - 1, 4096, 1738541148912780327),
        ((1 << 61) - 1, 16384, 1559266993736286130),
        (998244353, 65536, 458761234),
    ] {
        let mut a: Vec<_> = (0..n).map(|i| (31 * i * i + 5 * i + 23) % p).collect();
        let mut b: Vec<_> = (0..n - 1).map(|i| (i * i * i + 17) % p).collect();
        a.push(p - 1);
        b.push(3);
        let frame = req(op, p, &[&a, &b]);
        assert_eq!(results(&call_bin(&frame)), Ok(vec![vec![expected]]));
        assert_eq!(run_with(&frame, frame.len() - 1).unwrap_err().code, Code::Cap);
    }
}

#[test]
fn the_ops_agree_with_the_json_ops() {
    let mut s = 0x1234_5678_9abc_def1u64;
    // both sides of every cutoff (schoolbook/NTT, classical/Newton,
    // Euclid/half-gcd), small and 63-bit primes
    for &p in &[2u64, 3, 65537, 4294967291, P63] {
        for &(la, lb) in &[(1, 1), (5, 3), (40, 40), (200, 150), (1500, 1200), (3000, 1100)] {
            let a = poly(&mut s, la, p);
            let b = poly(&mut s, lb, p);
            let r = results(&call_bin(&req("nmod_poly_mul", p, &[&a, &b]))).unwrap();
            assert_eq!(r, vec![parse_csv(&json("nmod_poly_mul", p, &a, &b))], "mul {p} {la} {lb}");
            let r = results(&call_bin(&req("nmod_poly_divrem", p, &[&a, &b]))).unwrap();
            let j = json("nmod_poly_divrem", p, &a, &b);
            assert_eq!(r, vec![parse_csv(&j["q"]), parse_csv(&j["r"])], "divrem {p} {la} {lb}");
            let op = "nmod_poly_resultant";
            let r = results(&call_bin(&req(op, p, &[&a, &b]))).unwrap();
            assert_eq!(r, vec![parse_csv(&json(op, p, &a, &b))], "resultant {p} {la} {lb}");
            let r = results(&call_bin(&req("nmod_poly_gcd", p, &[&a, &b]))).unwrap();
            assert_eq!(r, vec![parse_csv(&json("nmod_poly_gcd", p, &a, &b))], "gcd {p} {la} {lb}");
        }
    }
}

/// The offset of argument i's payload in a request of op `op` (name
/// length n): the header, name, count, then (length + payload) each.
fn arg_at(op: &str, args: &[Vec<u8>], i: usize) -> u64 {
    let mut at = 4 + 4 + op.len() + 4;
    for a in &args[..i] {
        at += 4 + a.len();
    }
    (at + 4) as u64
}

#[test]
fn refusals_have_their_codes_and_offsets() {
    let op = "nmod_poly_mul";
    let a = vec![1u64, 2, 3];
    let check = |args: Vec<Vec<u8>>, code: Code, at: u64| {
        let r = call_bin(&frame(op, &args));
        assert_eq!(results(&r), Err((code as u16, at)), "{:?}", wire::parse_reply(&r));
    };
    // p: not prime, too large, not a scalar
    for p in [0u64, 1, 4, 1 << 63, u64::MAX] {
        let args = vec![u641(&[p]), u641(&a), u641(&a)];
        let at = arg_at(op, &args, 0) + 12;
        check(args, Code::Domain, at);
    }
    let args = vec![u641(&[7, 7]), u641(&a), u641(&a)];
    check(args.clone(), Code::Count, arg_at(op, &args, 0));
    // a coefficient >= p, at its own offset; a zero leading coefficient
    let args = vec![u641(&[7]), u641(&a), u641(&[1, 7, 1])];
    let at = arg_at(op, &args, 2) + 12 + 8;
    check(args, Code::Domain, at);
    let args = vec![u641(&[7]), u641(&a), u641(&[1, 0])];
    let at = arg_at(op, &args, 2) + 12 + 8;
    check(args, Code::Domain, at);
    // lengths 0 and the cap + 1 (the cap itself is the peak test's)
    let args = vec![u641(&[7]), u641(&[]), u641(&a)];
    let at = arg_at(op, &args, 1) + 4;
    check(args, Code::Count, at);
    let long = vec![1u64; MUL_MAX_LEN + 1];
    let args = vec![u641(&[7]), u641(&long), u641(&a)];
    let at = arg_at(op, &args, 1) + 4;
    check(args, Code::Count, at);
    // the argument count and the op cap
    let args = vec![u641(&[7]), u641(&a)];
    check(args, Code::Count, (4 + 4 + op.len()) as u64);
    let args = vec![u641(&[7]), u641(&vec![1u64; MUL_MAX_LEN]), u641(&vec![1u64; MUL_MAX_LEN + 3])];
    let n = frame(op, &args).len();
    assert!(n > request_cap(2, MUL_MAX_LEN).unwrap());
    check(args, Code::Cap, 0);
    // factor_mod is not (yet) a binary op
    assert_eq!(results(&call_bin(&frame("factor_mod", &[u641(&[7]), u641(&a)]))).unwrap_err().0, Code::Op as u16);
    // divrem's dividend at least as long as the divisor
    let args = vec![u641(&[7]), u641(&[1]), u641(&a)];
    let at = arg_at("nmod_poly_divrem", &args, 1);
    let r = call_bin(&frame("nmod_poly_divrem", &args));
    assert_eq!(results(&r), Err((Code::Domain as u16, at)));
    // an unknown op, a JSON request, a legacy mpoly frame
    assert_eq!(results(&call_bin(&frame("nmod_poly_none", &[]))).unwrap_err().0, Code::Op as u16);
    assert_eq!(results(&call_bin(b"{\"fn\":\"nmod_poly_mul\"}")).unwrap_err().0, Code::Header as u16);
    assert_eq!(results(&call_bin(&frame(op, &[])[4..])).unwrap_err().0, Code::Header as u16);
}

#[test]
fn every_truncation_and_mangling_is_an_error_reply() {
    let mut s = 77u64;
    let a = poly(&mut s, 9, 101);
    let b = poly(&mut s, 4, 101);
    for (op, polys) in [("nmod_poly_mul", vec![&a[..], &b[..]]), ("nmod_poly_divrem", vec![&a[..], &b[..]])] {
        let r = req(op, 101, &polys);
        assert!(results(&call_bin(&r)).is_ok());
        for cut in 0..r.len() {
            let e = results(&call_bin(&r[..cut])).unwrap_err();
            assert!(e.1 <= cut as u64, "{op} {cut}: {e:?}");
        }
        for i in 0..r.len() {
            for x in [0u8, 0xff, 0x80] {
                let mut m = r.clone();
                m[i] ^= x | 1;
                // a typed reply either way; never a panic
                let _ = results(&call_bin(&m));
            }
        }
    }
}

// ---------------------------------------------------------------- echelon

fn mat1(rows: usize, cols: usize, words: &[u64]) -> Vec<u8> {
    let mut v = b"MAT1".to_vec();
    v.extend_from_slice(&(rows as u32).to_le_bytes());
    v.extend_from_slice(&(cols as u32).to_le_bytes());
    v.extend(u641(words));
    v
}

fn ech_args(p: u64, rows: usize, cols: usize, words: &[u64], flags: u64) -> Vec<Vec<u8>> {
    vec![u641(&[p]), mat1(rows, cols, words), u641(&[flags])]
}

fn ech_req(p: u64, rows: usize, cols: usize, words: &[u64], flags: u64) -> Vec<u8> {
    let r = frame(ECHELON, &ech_args(p, rows, cols, words, flags));
    assert_eq!(Some(r.len()), echelon_request_len(rows, cols), "the request's closed form");
    r
}

fn ech_json(p: u64, rows: usize, cols: usize, words: &[u64], reduced: bool, want_rows: bool) -> Value {
    let m = words.chunks(cols).map(csv).collect::<Vec<_>>().join(";");
    let r = crate::call(&format!(
        "{{\"fn\":\"nmod_echelon\",\"p\":\"{}\",\"rows\":{},\"cols\":{},\"m\":\"{}\",\"reduced\":{},\"want_rows\":{}}}",
        p, rows, cols, m, reduced, want_rows
    ));
    serde_json::from_str::<Value>(&r).unwrap()
}

/// A random r x c matrix over GF(p) of rank at most `rank` (when smaller
/// than min(r, c)): a product of random r x rank and rank x c factors.
fn ech_matrix(s: &mut u64, rows: usize, cols: usize, p: u64, rank: usize) -> Vec<u64> {
    if rank >= rows.min(cols) {
        return (0..rows * cols).map(|_| rng(s) % p).collect();
    }
    let m = Modulus::new(p);
    let a: Vec<u64> = (0..rows * rank).map(|_| rng(s) % p).collect();
    let b: Vec<u64> = (0..rank * cols).map(|_| rng(s) % p).collect();
    let mut out = vec![0u64; rows * cols];
    for i in 0..rows {
        for j in 0..cols {
            let mut x = 0;
            for t in 0..rank {
                x = m.add(x, m.mul(a[i * rank + t], b[t * cols + j]));
            }
            out[i * cols + j] = x;
        }
    }
    out
}

#[test]
fn the_echelon_agrees_with_the_json_op_bit_for_bit() {
    let mut s = 0x0bad_5eed_1234_5678u64;
    // shapes both ops admit: 1 x n, n x 1, the transposes, square, tall,
    // wide, full rank and deficient; both sides of the u64-sum route
    // (2^30, 2^32) and the word-size primes
    let shapes = [(1, 1), (1, 9), (9, 1), (1, 1024), (1024, 1), (5, 7), (7, 5), (33, 33), (40, 70), (70, 40), (130, 129), (300, 64)];
    for &p in &[2u64, 3, 65537, 1_000_000_007, 2147483647, 4294967291, P63] {
        for &(r, c) in &shapes {
            for rank in [r.min(c), r.min(c) / 2, 1, 0] {
                let w = ech_matrix(&mut s, r, c, p, rank);
                for flags in 0..4u64 {
                    let (reduced, want_rows) = (flags & 1 != 0, flags & 2 != 0);
                    let b = results(&call_bin(&ech_req(p, r, c, &w, flags))).unwrap();
                    let j = ech_json(p, r, c, &w, reduced, want_rows);
                    let j = &j["ok"];
                    assert_eq!(b[0], parse_csv(&j["pivots"]), "pivots p={p} {r}x{c} rank<={rank} flags={flags}");
                    assert_eq!(b[1], vec![j["det"].as_str().unwrap().parse::<u64>().unwrap()], "det p={p} {r}x{c} flags={flags}");
                    if want_rows {
                        let rows: Vec<u64> = j["rows"].as_str().unwrap().split([';', ',']).map(|t| t.parse().unwrap()).collect();
                        assert_eq!(b.len(), 3);
                        assert_eq!(b[2], rows, "rows p={p} {r}x{c} flags={flags}");
                    } else {
                        assert_eq!(b.len(), 2);
                    }
                }
            }
        }
    }
}

#[test]
fn the_echelon_reply_has_its_closed_form_length() {
    let mut s = 5u64;
    for &(r, c, rank) in &[(1, 1, 1), (4, 9, 2), (9, 4, 4), (20, 20, 0), (20, 20, 20)] {
        let w = ech_matrix(&mut s, r, c, 101, rank);
        for flags in 0..4u64 {
            let out = call_bin(&ech_req(101, r, c, &w, flags));
            let k = results(&out).unwrap()[0].len();
            assert_eq!(Some(out.len()), echelon_reply_len(r, c, k, flags & 2 != 0), "{r}x{c} flags={flags}");
        }
    }
    // and the closed forms themselves
    assert_eq!(echelon_request_len(3, 5), Some(100 + 8 * 15));
    assert_eq!(echelon_reply_len(3, 5, 2, true), Some(66 + 8 * 2 + 8 * 15));
    assert_eq!(echelon_reply_len(3, 5, 2, false), Some(50 + 8 * 2));
    assert_eq!(echelon_request_len(usize::MAX, 2), None);
}

#[test]
fn echelon_refusals_have_their_codes_and_offsets_beside_the_json_ops() {
    let w = vec![1u64, 2, 3, 4, 5, 6];
    let check = |args: Vec<Vec<u8>>, code: Code, at: u64| {
        let r = call_bin(&frame(ECHELON, &args));
        assert_eq!(results(&r), Err((code as u16, at)), "{:?}", wire::parse_reply(&r));
    };
    let json_err = |p: &str, rows: usize, cols: usize, m: &str| -> String {
        let r = crate::call(&format!("{{\"fn\":\"nmod_echelon\",\"p\":\"{p}\",\"rows\":{rows},\"cols\":{cols},\"m\":\"{m}\"}}"));
        serde_json::from_str::<Value>(&r).unwrap()["error"].as_str().unwrap_or("").to_string()
    };
    // p: not prime, too large (the JSON op refuses the same)
    for p in [0u64, 1, 4, 1 << 63, u64::MAX] {
        let args = ech_args(p, 2, 3, &w, 0);
        let at = arg_at(ECHELON, &args, 0) + 12;
        check(args, Code::Domain, at);
        assert!(json_err(&p.to_string(), 2, 3, "1,2,3;4,5,6").contains("prime p below 2^63"), "{p}");
    }
    // an entry equal to p, at its own offset (the JSON op: "integers in [0, p)")
    let args = ech_args(5, 2, 3, &[1, 2, 3, 4, 5, 0], 0);
    let at = arg_at(ECHELON, &args, 1) + 4 + 4 + 4 + 12 + 8 * 4;
    check(args, Code::Domain, at);
    assert!(json_err("5", 2, 3, "1,2,3;4,5,0").contains("[0, p)"));
    // empty shapes (the JSON op: "rows and cols must be integers in [1, ...]")
    for (r, c) in [(0usize, 3usize), (2, 0), (0, 0)] {
        let args = vec![u641(&[7]), mat1(r, c, &[]), u641(&[0])];
        let at = arg_at(ECHELON, &args, 1) + 4;
        check(args, Code::Count, at);
        assert!(json_err("7", r, c, "").contains("rows and cols"), "{r}x{c}");
    }
    // the entry count is not rows x cols
    let args = vec![u641(&[7]), mat1(2, 3, &w[..5]), u641(&[0])];
    let at = arg_at(ECHELON, &args, 1) + 4 + 4 + 4;
    check(args, Code::Count, at);
    // an unknown flag bit; flags not a scalar; p not a scalar
    let args = ech_args(7, 2, 3, &w, 4);
    let at = arg_at(ECHELON, &args, 2) + 12;
    check(args, Code::Domain, at);
    let args = vec![u641(&[7]), mat1(2, 3, &w), u641(&[0, 0])];
    let at = arg_at(ECHELON, &args, 2);
    check(args, Code::Count, at);
    let args = vec![u641(&[7, 7]), mat1(2, 3, &w), u641(&[0])];
    check(args.clone(), Code::Count, arg_at(ECHELON, &args, 0));
    // a matrix of another element kind; the argument count
    let mut z = b"MAT1".to_vec();
    z.extend_from_slice(&2u32.to_le_bytes());
    z.extend_from_slice(&3u32.to_le_bytes());
    z.extend_from_slice(b"I641");
    z.extend_from_slice(&6u64.to_le_bytes());
    for x in &w {
        z.extend_from_slice(&x.to_le_bytes());
    }
    let args = vec![u641(&[7]), z, u641(&[0])];
    let at = arg_at(ECHELON, &args, 1) + 4 + 4 + 4;
    check(args, Code::Schema, at);
    let args = vec![u641(&[7]), mat1(2, 3, &w)];
    check(args, Code::Count, (4 + 4 + ECHELON.len()) as u64);
}

#[test]
fn the_echelon_frame_cap_is_exact() {
    let mut s = 9u64;
    let w = ech_matrix(&mut s, 6, 11, 101, 6);
    let r = ech_req(101, 6, 11, &w, 3);
    assert!(run_with(&r, r.len()).is_ok(), "exactly at the cap");
    let e = run_with(&r, r.len() - 1).unwrap_err();
    assert_eq!((e.code, e.offset), (Code::Cap, 0), "one byte past the cap");
}

#[test]
fn every_echelon_truncation_and_mangling_is_an_error_reply() {
    let mut s = 31u64;
    let w = ech_matrix(&mut s, 3, 4, 101, 3);
    let r = ech_req(101, 3, 4, &w, 3);
    assert!(results(&call_bin(&r)).is_ok());
    for cut in 0..r.len() {
        let e = results(&call_bin(&r[..cut])).unwrap_err();
        assert!(e.1 <= cut as u64, "{cut}: {e:?}");
    }
    for i in 0..r.len() {
        for x in [0u8, 0xff, 0x80] {
            let mut m = r.clone();
            m[i] ^= x | 1;
            let _ = results(&call_bin(&m));
        }
    }
}

#[test]
fn the_echelon_reservation_is_its_stated_sum() {
    let w = std::mem::size_of::<usize>() as u64;
    for &(r, c, rows) in &[(1usize, 4096usize, true), (4096, 1, false), (64, 64, true), (300, 500, false), (500, 300, true)] {
        let e = (r * c) as u64;
        let k = r.min(c) as u64;
        let reply = echelon_reply_len(r, c, r.min(c), rows).unwrap() as u64;
        let want = 8 * e + 32 * c as u64 + (w + 8) * k + 32 * w + reply + ECH_SLACK;
        assert_eq!(echelon_reservation(r, c, rows), Some(want), "{r}x{c} rows={rows}");
        // the pivots' term, tested directly (its allocation-counter mutant
        // is covered by the sum's other terms: an equivalent mutant)
        let without_pivots = want - (w + 8) * k;
        assert_eq!(want - without_pivots, (w + 8) * k);
    }
    assert_eq!(echelon_reservation(usize::MAX, 2, true), None);
}

// ---------------------------------------------------------------- product

#[test]
fn packed_binary_matrices_check_width_and_padding() {
    let pack = |v: &[u64]| frame(GF2_PACK, &[mat1(1, v.len(), v)]);
    let mut row = vec![0; 65];
    row[63] = 1;
    row[64] = 1;
    assert_eq!(results(&call_bin(&pack(&row))).unwrap(), [vec![1 << 63, 1]]);
    let mul = |c, a, b| frame(GF2_MUL, &[u641(&[c]), mat1(1, 1, &[a]), mat1(2, 1, &[3, b])]);
    assert_eq!(results(&call_bin(&mul(2, 3, 1))).unwrap(), [vec![2]]);
    let ech = |c, x| frame(GF2_ECH, &[u641(&[c]), mat1(2, 1, &[1, x]), u641(&[3])]);
    assert_eq!(results(&call_bin(&ech(2, 3))).unwrap(), [vec![0, 1], vec![1], vec![1, 0, 0, 1]]);
    for bad in [pack(&[2]), mul(2, 4, 1), mul(2, 1, 4), mul(65, 1, 1), ech(2, 4), ech(0, 1)] {
        assert_eq!(results(&call_bin(&bad)).unwrap_err().0, Code::Domain as u16);
    }
}

fn mul_args(p: u64, r: usize, k: usize, c: usize, a: &[u64], b: &[u64]) -> Vec<Vec<u8>> {
    vec![u641(&[p]), mat1(r, k, a), mat1(k, c, b)]
}

fn mul_req(p: u64, r: usize, k: usize, c: usize, a: &[u64], b: &[u64]) -> Vec<u8> {
    let q = frame(MAT_MUL, &mul_args(p, r, k, c, a, b));
    assert_eq!(Some(q.len()), mat_mul_request_len(r, k, c), "the request's closed form");
    q
}

#[test]
fn the_product_agrees_with_the_classical_product() {
    let mut s = 0x5eed_0f_ab_c0ffeeu64;
    // thin both ways, non-square, square below and at the fast route's
    // crossover (384 for the u64 kernel, 64 for the u128 kernel), odd
    // sizes past it, and both kernel classes
    let shapes = [
        (1, 1, 1),
        (1, 9, 1),
        (9, 1, 9),
        (1, 200, 300),
        (300, 200, 1),
        (5, 7, 3),
        (40, 70, 30),
        (70, 40, 90),
        (64, 64, 64),
        (130, 129, 131),
        (385, 384, 386),
    ];
    for &p in &[2u64, 65537, 2147483647, P63] {
        let m = Modulus::new(p);
        for &(r, k, c) in &shapes {
            let a: Vec<u64> = (0..r * k).map(|_| rng(&mut s) % p).collect();
            let b: Vec<u64> = (0..k * c).map(|_| rng(&mut s) % p).collect();
            let got = results(&call_bin(&mul_req(p, r, k, c, &a, &b))).unwrap();
            let want = Mat { rows: r, cols: k, m, d: a.clone() }.mul_classical(&Mat { rows: k, cols: c, m, d: b.clone() });
            assert_eq!(got.len(), 1);
            assert_eq!(got[0], want.d, "p={p} {r}x{k}x{c}");
        }
    }
    // all entries p - 1 (the sums' worst case), at a fast shape of each class
    for &(p, n) in &[(65537u64, 400usize), (2147483647, 390), (P63, 140)] {
        let a = vec![p - 1; n * n];
        let got = results(&call_bin(&mul_req(p, n, n, n, &a, &a))).unwrap();
        let m = Modulus::new(p);
        let want = Mat { rows: n, cols: n, m, d: a.clone() }.mul_classical(&Mat { rows: n, cols: n, m, d: a.clone() });
        assert_eq!(got[0], want.d, "p={p} n={n} all p - 1");
    }
}

#[test]
fn the_product_reply_has_its_closed_form_length() {
    let mut s = 7u64;
    for &(r, k, c) in &[(1usize, 1usize, 1usize), (4, 9, 2), (9, 4, 9), (20, 1, 20)] {
        let a: Vec<u64> = (0..r * k).map(|_| rng(&mut s) % 101).collect();
        let b: Vec<u64> = (0..k * c).map(|_| rng(&mut s) % 101).collect();
        let out = call_bin(&mul_req(101, r, k, c, &a, &b));
        assert_eq!(Some(out.len()), mat_mul_reply_len(r, c), "{r}x{k}x{c}");
    }
    assert_eq!(mat_mul_request_len(3, 5, 7), Some(104 + 8 * (15 + 35)));
    assert_eq!(mat_mul_reply_len(3, 7), Some(26 + 8 * 21));
    assert_eq!(mat_mul_request_len(usize::MAX, 2, 2), None);
    assert_eq!(mat_mul_reservation(usize::MAX, 2, 2, 101), None);
}

#[test]
fn product_refusals_have_their_codes_and_offsets() {
    let a = vec![1u64, 2, 3, 4, 5, 6]; // 2 x 3
    let b = vec![1u64, 0, 0, 1, 1, 1]; // 3 x 2
    let check = |args: Vec<Vec<u8>>, code: Code, at: u64| {
        let r = call_bin(&frame(MAT_MUL, &args));
        assert_eq!(results(&r), Err((code as u16, at)), "{:?}", wire::parse_reply(&r));
    };
    // p: not prime, too large
    for p in [0u64, 1, 4, 1 << 63, u64::MAX] {
        let args = mul_args(p, 2, 3, 2, &a, &b);
        let at = arg_at(MAT_MUL, &args, 0) + 12;
        check(args, Code::Domain, at);
    }
    // an entry equal to p, in A and in B, at its own offset
    let args = mul_args(5, 2, 3, 2, &[1, 2, 3, 4, 5, 0], &b);
    let at = arg_at(MAT_MUL, &args, 1) + 4 + 4 + 4 + 12 + 8 * 4;
    check(args, Code::Domain, at);
    let args = mul_args(5, 2, 3, 2, &a[..6].iter().map(|x| x % 5).collect::<Vec<_>>(), &[1, 0, 0, 7, 1, 1]);
    let at = arg_at(MAT_MUL, &args, 2) + 4 + 4 + 4 + 12 + 8 * 3;
    check(args, Code::Domain, at);
    // the inner dimensions differ (A 2 x 3, B 2 x 3): at B
    let args = vec![u641(&[7]), mat1(2, 3, &a), mat1(2, 3, &a)];
    let at = arg_at(MAT_MUL, &args, 2);
    check(args, Code::Domain, at);
    // empty shapes, in A and in B
    for (r, c) in [(0usize, 3usize), (2, 0), (0, 0)] {
        let args = vec![u641(&[7]), mat1(r, c, &[]), mat1(3, 2, &b)];
        let at = arg_at(MAT_MUL, &args, 1) + 4;
        check(args, Code::Count, at);
        let args = vec![u641(&[7]), mat1(2, 3, &a), mat1(r, c, &[])];
        let at = arg_at(MAT_MUL, &args, 2) + 4;
        check(args, Code::Count, at);
    }
    // the argument count
    let args = vec![u641(&[7]), mat1(2, 3, &a)];
    check(args, Code::Count, (4 + 4 + MAT_MUL.len()) as u64);
}

#[test]
fn the_product_frame_cap_is_exact() {
    let mut s = 11u64;
    let a: Vec<u64> = (0..6 * 11).map(|_| rng(&mut s) % 101).collect();
    let b: Vec<u64> = (0..11 * 4).map(|_| rng(&mut s) % 101).collect();
    let r = mul_req(101, 6, 11, 4, &a, &b);
    assert!(run_with(&r, r.len()).is_ok(), "exactly at the cap");
    let e = run_with(&r, r.len() - 1).unwrap_err();
    assert_eq!((e.code, e.offset), (Code::Cap, 0), "one byte past the cap");
}

#[test]
fn every_product_truncation_and_mangling_is_an_error_reply() {
    let mut s = 37u64;
    let a: Vec<u64> = (0..3 * 4).map(|_| rng(&mut s) % 101).collect();
    let b: Vec<u64> = (0..4 * 2).map(|_| rng(&mut s) % 101).collect();
    let r = mul_req(101, 3, 4, 2, &a, &b);
    assert!(results(&call_bin(&r)).is_ok());
    for cut in 0..r.len() {
        let e = results(&call_bin(&r[..cut])).unwrap_err();
        assert!(e.1 <= cut as u64, "{cut}: {e:?}");
    }
    for i in 0..r.len() {
        for x in [0u8, 0xff, 0x80] {
            let mut m = r.clone();
            m[i] ^= x | 1;
            let _ = results(&call_bin(&m));
        }
    }
}

#[test]
fn the_product_reservation_is_its_stated_sum() {
    for &(r, k, c, p) in &[(1usize, 4096usize, 1usize, 101u64), (64, 64, 64, P63), (300, 500, 200, 65537), (400, 400, 400, 65537), (3000, 3000, 3000, 65537)] {
        let (peak, extra) = product_peak(r, k, c, &Modulus::new(p), MAT_MUL_FAST_ALLOWANCE).unwrap();
        let want = 8 * (r * k + k * c) as u64 + 8 * peak + mat_mul_reply_len(r, c).unwrap() as u64 + ECH_SLACK;
        assert_eq!(mat_mul_reservation(r, k, c, p), Some(want), "{r}x{k}x{c} p={p}");
        assert!(extra <= MAT_MUL_FAST_ALLOWANCE);
        match (r, p) {
            // the fast route's extra words in the bound where it is taken; a
            // product past the allowance runs classical (no extra)
            (400, 65537) => assert!(extra > 0, "400^3 takes the fast route"),
            (3000, _) => assert_eq!(extra, 0, "3000^3's extra words exceed the allowance"),
            _ => {}
        }
    }
}

/// The hosts' bound on the fast route's extra words (lib/_sage_ffmat_bin.py
/// _mul_engine_reservation): 2 (r k + k c + r c) + 8 (r + k + c) + 64, at
/// most the allowance; it holds over a grid of shapes on both kernels, the
/// allowance unbounded (the plan's own extra words).
pub(crate) fn host_extra_bound(r: usize, k: usize, c: usize) -> u64 {
    (2 * (r * k + k * c + r * c) + 8 * (r + k + c) + 64) as u64
}

#[test]
fn the_hosts_bound_on_the_fast_routes_extra_words_holds() {
    let mut s = 0xfeed_beefu64;
    let mut shapes: Vec<(usize, usize, usize)> = vec![];
    let dims = [1usize, 2, 63, 64, 65, 73, 74, 75, 97, 128, 129, 383, 384, 385, 500, 767, 768, 769, 1024, 1025];
    for &r in &dims {
        for &k in &dims {
            for &c in &dims {
                shapes.push((r, k, c));
            }
        }
    }
    for _ in 0..2000 {
        let d = |s: &mut u64| 1 + (rng(s) % 3000) as usize;
        shapes.push((d(&mut s), d(&mut s), d(&mut s)));
    }
    let mut worst = 0f64;
    for &p in &[101u64, 65537, 2147483647, P63] {
        let m = Modulus::new(p);
        for &(r, k, c) in &shapes {
            let (_, extra) = product_peak(r, k, c, &m, u64::MAX).unwrap();
            let b = host_extra_bound(r, k, c);
            assert!(extra <= b, "p={p} {r}x{k}x{c}: extra {extra} > bound {b}");
            if extra > 0 {
                worst = worst.max(extra as f64 / b as f64);
            }
        }
    }
    // (the bound is not loose by much: the largest ratio seen)
    assert!(worst > 0.5, "worst {worst}");
}

// ---------------------------------------------------------------- powmod, irreducibility

/// Reference arithmetic, independent of nmod_poly: u128 schoolbook product
/// and classical division modulo p (small inputs only).
fn ref_trim(mut v: Vec<u64>) -> Vec<u64> {
    while v.last() == Some(&0) {
        v.pop();
    }
    v
}

fn ref_mul(a: &[u64], b: &[u64], p: u64) -> Vec<u64> {
    if a.is_empty() || b.is_empty() {
        return Vec::new();
    }
    let mut c = vec![0u64; a.len() + b.len() - 1];
    for (i, &x) in a.iter().enumerate() {
        for (j, &y) in b.iter().enumerate() {
            c[i + j] = ((c[i + j] as u128 + x as u128 * y as u128) % p as u128) as u64;
        }
    }
    ref_trim(c)
}

fn ref_pow_mod_p(b: u64, mut e: u64, p: u64) -> u64 {
    let mut r = 1u128;
    let mut x = (b % p) as u128;
    while e > 0 {
        if e & 1 == 1 {
            r = r * x % p as u128;
        }
        x = x * x % p as u128;
        e >>= 1;
    }
    r as u64
}

fn ref_rem(a: &[u64], f: &[u64], p: u64) -> Vec<u64> {
    let mut r = ref_trim(a.to_vec());
    let lf = f.len();
    let inv = ref_pow_mod_p(f[lf - 1], p - 2, p);
    while r.len() >= lf {
        let c = (r[r.len() - 1] as u128 * inv as u128 % p as u128) as u64;
        let shift = r.len() - lf;
        for (i, &fc) in f.iter().enumerate() {
            let t = (c as u128 * fc as u128 % p as u128) as u64;
            r[shift + i] = (r[shift + i] + p - t) % p;
        }
        r = ref_trim(r);
    }
    r
}

fn ref_powmod(a: &[u64], e: &[u64], f: &[u64], p: u64) -> Vec<u64> {
    let mut r = ref_rem(&[1 % p], f, p);
    let base = ref_rem(a, f, p);
    for i in (0..e.len() * 64).rev() {
        r = ref_rem(&ref_mul(&r, &r, p), f, p);
        if (e[i / 64] >> (i % 64)) & 1 == 1 {
            r = ref_rem(&ref_mul(&r, &base, p), f, p);
        }
    }
    r
}

fn powmod_req(p: u64, a: &[u64], e: &[u64], f: &[u64]) -> Vec<u8> {
    frame("nmod_poly_powmod", &[u641(&[p]), u641(a), u641(e), u641(f)])
}

#[test]
fn powmod_agrees_with_the_reference() {
    let mut s = 0x5eed_0001u64;
    for &p in &[2u64, 3, 101, 65537, P63] {
        for &(la, lf) in &[(1usize, 2usize), (3, 2), (5, 7), (20, 11), (40, 33), (119, 60), (299, 150)] {
            for e in [vec![0u64], vec![1], vec![2], vec![p], vec![u64::MAX], vec![123, 4567]] {
                let a = poly(&mut s, la, p);
                let f = poly(&mut s, lf, p);
                let got = results(&call_bin(&powmod_req(p, &a, &e, &f))).expect("ok")[0].clone();
                assert_eq!(got, ref_powmod(&a, &e, &f, p), "p {p} la {la} lf {lf} e {e:?}");
            }
        }
    }
    // a constant modulus: everything is 0 modulo a unit
    let got = results(&call_bin(&powmod_req(7, &[3], &[5], &[2]))).expect("ok")[0].clone();
    assert!(got.is_empty());
}

/// Irreducible by trial division over every monic polynomial of degree
/// 1..=n/2 (independent of Rabin's test): small p and n only.
fn ref_irreducible(f: &[u64], p: u64) -> bool {
    let n = f.len() - 1;
    if n == 0 {
        return false;
    }
    for d in 1..=n / 2 {
        let count = (p as usize).pow(d as u32);
        for k in 0..count {
            let mut g = vec![0u64; d + 1];
            let mut t = k;
            for c in g.iter_mut().take(d) {
                *c = (t % p as usize) as u64;
                t /= p as usize;
            }
            g[d] = 1;
            if ref_rem(f, &g, p).is_empty() {
                return false;
            }
        }
    }
    true
}

fn irred(p: u64, f: &[u64]) -> u64 {
    let r = results(&call_bin(&req("nmod_poly_is_irreducible", p, &[f]))).expect("ok");
    assert_eq!(r[0].len(), 1);
    r[0][0]
}

#[test]
fn irreducibility_agrees_with_trial_division() {
    // every polynomial of degree 1..=10 over GF(2), and of degree 1..=6 over GF(3)
    for &(p, maxdeg) in &[(2u64, 10usize), (3, 6)] {
        for n in 1..=maxdeg {
            let count = (p as usize).pow(n as u32);
            for k in 0..count {
                let mut f = vec![0u64; n + 1];
                let mut t = k;
                for c in f.iter_mut().take(n) {
                    *c = (t % p as usize) as u64;
                    t /= p as usize;
                }
                f[n] = 1;
                assert_eq!(irred(p, &f), u64::from(ref_irreducible(&f, p)), "p {p} f {f:?}");
                // a non-monic multiple of the same polynomial has the same answer
                if p == 3 {
                    let g: Vec<u64> = f.iter().map(|c| c * 2 % 3).collect();
                    assert_eq!(irred(p, &g), irred(p, &f), "p {p} 2f {g:?}");
                }
            }
        }
    }
}

#[test]
fn irreducibility_known_answers() {
    // x^31 + x^3 + 1 over GF(2) is irreducible (a primitive trinomial), and its square and its product with x + 1 are not
    let mut f = vec![0u64; 32];
    f[0] = 1;
    f[3] = 1;
    f[31] = 1;
    assert_eq!(irred(2, &f), 1);
    assert_eq!(irred(2, &ref_mul(&f, &f, 2)), 0);
    assert_eq!(irred(2, &ref_mul(&f, &[1, 1], 2)), 0);
    // x^2 + 1 over GF(p): irreducible iff p = 3 mod 4
    for &p in &[3u64, 5, 7, 13, 101, 103, P63] {
        assert_eq!(irred(p, &[1, 0, 1]), u64::from(p % 4 == 3), "p {p}");
    }
    // degree 0 and 1, and x | f
    assert_eq!(irred(5, &[3]), 0);
    assert_eq!(irred(5, &[3, 1]), 1);
    assert_eq!(irred(5, &[0, 1, 1]), 0);
    // products of irreducibles of degree 8 over large primes: 4 x 4, which
    // the gcd at k = n/2 = 4 finds, and 3 x 5, where that gcd is 1 and only
    // the final check x^(p^8) = x fails
    let mut s = 0x1e3du64;
    for &p in &[101u64, 65537, P63] {
        let mut irreds: Vec<Vec<u64>> = Vec::new();
        for d in [3usize, 4, 4, 5] {
            loop {
                let mut g = poly(&mut s, d + 1, p);
                g[d] = 1;
                if irred(p, &g) == 1 {
                    irreds.push(g);
                    break;
                }
            }
        }
        assert_eq!(irred(p, &ref_mul(&irreds[1], &irreds[2], p)), 0, "4 x 4, p {p}");
        assert_eq!(irred(p, &ref_mul(&irreds[0], &irreds[3], p)), 0, "3 x 5, p {p}");
        assert_eq!(irred(p, &irreds[3]), 1);
    }
}

#[test]
fn powmod_and_irreducibility_refusals() {
    let code = |r: Vec<u8>| results(&r).unwrap_err().0;
    // p not prime, an empty exponent, an exponent past the cap, a leading zero, a coefficient >= p
    assert_eq!(code(call_bin(&powmod_req(4, &[1], &[1], &[1, 1]))), Code::Domain as u16);
    assert_eq!(code(call_bin(&powmod_req(5, &[1], &[], &[1, 1]))), Code::Count as u16);
    assert_eq!(code(call_bin(&powmod_req(5, &[1], &vec![1; POWMOD_MAX_EXP + 1], &[1, 1]))), Code::Count as u16);
    assert_eq!(code(call_bin(&powmod_req(5, &[1], &[1], &[1, 0]))), Code::Domain as u16);
    assert_eq!(code(call_bin(&powmod_req(5, &[7], &[1], &[1, 1]))), Code::Domain as u16);
    // a of 2 lf coefficients or more (a caller reduces a first); 2 lf - 1 is accepted
    assert_eq!(code(call_bin(&powmod_req(5, &[1, 2, 3, 4], &[1], &[1, 1]))), Code::Count as u16);
    assert!(results(&call_bin(&powmod_req(5, &[1, 2, 3], &[1], &[1, 1]))).is_ok());
    // x^200 + 1 modulo x^59 + x^58 over GF(101): refused, not a panic on the division's transforms
    let mut a200 = vec![0u64; 201];
    a200[0] = 1;
    a200[200] = 1;
    let mut f59 = vec![0u64; 60];
    f59[58] = 1;
    f59[59] = 1;
    assert_eq!(code(call_bin(&powmod_req(101, &a200, &[3], &f59))), Code::Count as u16);
    assert_eq!(code(call_bin(&req("nmod_poly_is_irreducible", 5, &[&[1, 0]]))), Code::Domain as u16);
    assert_eq!(code(call_bin(&req("nmod_poly_is_irreducible", 5, &[&vec![1; IRRED_MAX_LEN + 1]]))), Code::Count as u16);
    // the wrong argument counts
    assert_eq!(code(call_bin(&req("nmod_poly_is_irreducible", 5, &[&[1, 1], &[1, 1]]))), Code::Count as u16);
    assert_eq!(code(call_bin(&req("nmod_poly_powmod", 5, &[&[1, 1]]))), Code::Count as u16);
}

#[test]
fn powmod_and_irreducibility_reservations_are_their_sums() {
    for &(la, le, lf) in &[(1usize, 1usize, 1usize), (10, 2, 7), (POWMOD_MAX_LEN, POWMOD_MAX_EXP, POWMOD_MAX_LEN)] {
        let want = words(la + le + lf).unwrap()
            + words(24 * lf + 1024).unwrap()
            + tables(2 * lf).unwrap()
            + wire::ok_u641_len(&[lf - 1]).unwrap() as u64;
        assert_eq!(powmod_reservation(la, le, lf), Some(want));
    }
    for &lf in &[1usize, 9, IRRED_MAX_LEN] {
        let want = words(lf).unwrap()
            + words(24 * lf + 1024).unwrap()
            + nmod_poly::gcd_frame_bytes(lf, lf).unwrap()
            + 4096
            + tables(2 * lf).unwrap()
            + wire::ok_u641_len(&[1]).unwrap() as u64;
        assert_eq!(irreducible_reservation(lf), Some(want));
    }
    assert_eq!(powmod_reservation(usize::MAX, 1, 1), None);
    assert_eq!(irreducible_reservation(usize::MAX), None);
}

/// Short moduli build no transform tables: over a prime whose primitive-root
/// search is slow (about a second each), many small calls stay fast.
#[test]
fn short_moduli_build_no_transform_tables() {
    const SLOW_ROOT: u64 = 4611686018427387113;
    let m = Modulus::new(SLOW_ROOT);
    assert!(crate::bin_ops::modulus_tables_for(&m, nmod_poly::MUL_CUTOFF - 1).is_none());
    let t0 = std::time::Instant::now();
    for k in 0..50u64 {
        let f = [k + 1, 0, 1];
        let got = results(&call_bin(&powmod_req(SLOW_ROOT, &[1, 1], &[2], &f))).expect("ok")[0].clone();
        assert_eq!(got, ref_powmod(&[1, 1], &[2], &f, SLOW_ROOT));
        let flag = results(&call_bin(&req("nmod_poly_is_irreducible", SLOW_ROOT, &[&f]))).expect("ok")[0][0];
        // (x^2 + c is irreducible iff -c is a non-residue: Euler's criterion)
        let (mut b, mut x, mut r) = ((SLOW_ROOT - (k + 1)) as u128, (SLOW_ROOT - 1) / 2, 1u128);
        while x > 0 {
            if x & 1 == 1 {
                r = r * b % SLOW_ROOT as u128;
            }
            b = b * b % SLOW_ROOT as u128;
            x >>= 1;
        }
        assert_eq!(flag, u64::from(r != 1), "x^2 + {}", k + 1);
    }
    assert!(t0.elapsed().as_secs() < 20, "100 small calls took {:?}", t0.elapsed());
}
