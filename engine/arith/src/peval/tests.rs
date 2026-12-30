use super::*;
use crate::qpoly::{scan, CAPS};
use dashu_int::{IBig, UBig};

fn ugcd(a: &UBig, b: &UBig) -> UBig {
    let (mut p, mut q) = (a.clone(), b.clone());
    while q != UBig::ZERO {
        let r = &p % &q;
        (p, q) = (q, r);
    }
    p
}

fn mag(n: &IBig) -> UBig {
    UBig::try_from(if *n < IBig::ZERO { -n.clone() } else { n.clone() }).unwrap()
}

/// A rational n/d (d > 0) in lowest terms.
#[derive(Clone, Debug, PartialEq)]
struct Q(IBig, UBig);

impl Q {
    fn new(n: IBig, d: UBig) -> Q {
        if n == IBig::ZERO {
            return Q(IBig::ZERO, UBig::ONE);
        }
        let g = ugcd(&mag(&n), &d);
        Q(n / IBig::from(g.clone()), d / g)
    }
    fn parse(tok: &str) -> Q {
        let (neg, n, d) = parts(tok);
        let n = IBig::from(UBig::from_str_radix(n, 16).unwrap());
        Q::new(if neg { -n } else { n }, UBig::from_str_radix(d, 16).unwrap())
    }
    fn add(&self, o: &Q) -> Q {
        Q::new(&self.0 * IBig::from(o.1.clone()) + &o.0 * IBig::from(self.1.clone()), &self.1 * &o.1)
    }
    fn mul(&self, o: &Q) -> Q {
        Q::new(&self.0 * &o.0, &self.1 * &o.1)
    }
    fn token(&self) -> String {
        let n = if self.0 < IBig::ZERO { format!("-{:x}", mag(&self.0)) } else { format!("{:x}", self.0) };
        if self.1 == UBig::ONE || self.0 == IBig::ZERO {
            n
        } else {
            format!("{}/{:x}", n, self.1)
        }
    }
}

/// a(v) by the test's own rational Horner.
fn want(a: &str, v: &str) -> String {
    let v = Q::parse(v);
    let mut r = Q::new(IBig::ZERO, UBig::ONE);
    if !a.is_empty() {
        for tok in a.split(',').rev() {
            r = r.mul(&v).add(&Q::parse(tok));
        }
    }
    format!("{{\"ok\":\"{}\"}}", r.token())
}

fn r_of(a: &str, b: &str) -> u64 {
    (a.len() + b.len() + 40) as u64
}

fn call(a: &str, v: &str) -> Result<String, String> {
    reply(&scan(a)?, &scan(v)?, r_of(a, v), &CAPS)
}

fn check(a: &str, v: &str) {
    assert_eq!(call(a, v).unwrap(), want(a, v), "a={} v={}", a, v);
}

struct Rng(u64);

impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn below(&mut self, n: u64) -> u64 {
        self.next() % n.max(1)
    }
    fn ubig(&mut self, bits: u64) -> UBig {
        let mut v = UBig::ZERO;
        for _ in 0..bits.div_ceil(64) {
            v = (v << 64) + UBig::from(self.next());
        }
        v >> (bits.div_ceil(64) * 64 - bits) as usize
    }
    fn token(&mut self, nb: u64, db: u64, zeros: bool) -> String {
        if zeros && self.below(4) == 0 {
            return "0".to_string();
        }
        let bits = 1 + self.below(nb.max(1));
        let n = self.ubig(bits) + UBig::ONE;
        let d = if db == 0 {
            UBig::ONE
        } else {
            let bits = 1 + self.below(db);
            self.ubig(bits) + UBig::ONE
        };
        let neg = self.below(2) == 0;
        Q::new(if neg { -IBig::from(n) } else { IBig::from(n) }, d).token()
    }
}

/// a(v) against the reference: random polynomials (integer and rational,
/// zeros, trailing zeros) at random points (integer and rational, one and
/// several limbs, negative).
#[test]
fn eval_matches_the_reference() {
    let mut g = Rng(0x2026_1120_0e7a);
    for case in 0..400 {
        let len = g.below(24);
        let (nb, db) = (1 + g.below(200), if case % 3 == 0 { 0 } else { g.below(120) });
        let mut a = (0..len).map(|_| g.token(nb, db, true)).collect::<Vec<_>>();
        if case % 7 == 0 {
            a.push("0".to_string());
        }
        let a = a.join(",");
        let (vn, vd) = (1 + g.below(150), if case % 2 == 0 { 0 } else { g.below(130) });
        let v = g.token(vn, vd, false);
        check(&a, &v);
    }
}

/// The hand rows: the zero polynomial, constants, v = 0 (a_0's token, in
/// lowest terms), v = 1 and -1, an integer v, denominators sharing v's primes, and
/// both branches of the final reduction: c = gcd(A_n, q) = 1 (x^2 + 1 at
/// 1/3) and c > 1 (3x^2 + 2x + 1 at 1/3: A_n = 3 shares q's 3).
#[test]
fn hand_rows() {
    for (a, v) in [("", "5"), ("0,0", "1/2"), ("7", "1/3"), ("-1/2", "9"), ("1/2,3,5", "0"), ("1,2,3", "1"), ("1,2,3", "-1"), ("1,0,1", "2"), ("1/3,1/9,1/27", "1/3"), ("1/6,0,5/4", "-2/3"), ("1,0,1", "1/3"), ("1,2,3", "1/3"), ("1,2,3,0,0", "1/3")] {
        check(a, v);
    }
    // (c = 1: x^2 + 1 at 1/3 reduces by gcd(S, D) only; c = 3: 3x^2 + 2x + 1
    // at 1/3 = 2 needs the general gcd(S, D q^n))
    assert_eq!(call("1,0,1", "1/3").unwrap(), "{\"ok\":\"a/9\"}");
    assert_eq!(BY_D.with(|b| b.get()), Some(true));
    assert_eq!(call("1,2,3", "1/3").unwrap(), "{\"ok\":\"2\"}");
    assert_eq!(BY_D.with(|b| b.get()), Some(false));
    // (D and q sharing a prime with c = 1: (1/3)x^2 + 1 at 1/3, D = 3)
    assert_eq!(call("1,0,1/3", "1/3").unwrap(), want("1,0,1/3", "1/3"));
    assert_eq!(BY_D.with(|b| b.get()), Some(true));
    assert_eq!(call("1/2,3,5", "0").unwrap(), "{\"ok\":\"1/2\"}");
    // (v = 0 reduces a_0: every reply is in lowest terms)
    assert_eq!(call("2/4,1", "0").unwrap(), "{\"ok\":\"1/2\"}");
    assert_eq!(call("0/2,1", "0").unwrap(), "{\"ok\":\"0\"}");
    assert_eq!(call("-6/4", "0").unwrap(), "{\"ok\":\"-3/2\"}");
    assert_eq!(call("c/4,1", "0").unwrap(), "{\"ok\":\"3\"}");
    assert_eq!(call("", "5").unwrap(), "{\"ok\":\"0\"}");
    assert!(call("1,2", "1,2").unwrap_err().contains("one token"));
    // a point not in lowest terms is refused (the output stays canonical),
    // the zero polynomial and v = 0 included; 1/3 is admitted
    let refused = "b is not a canonical token in lowest terms (zero as 0, an integer without /1)";
    for v in ["2/6", "-2/6", "0/5", "a/f", "0/1", "3/1", "-3/1", "11/1"] {
        for a in ["1,0,1", "", "1/2,3"] {
            assert_eq!(call(a, v).unwrap_err(), refused, "a={} v={}", a, v);
        }
    }
    // (the canonical forms: zero as 0, an integer bare; a denominator ending
    // in 1 that isn't 1 is no explicit /1)
    assert_eq!(call("1,0,1", "0").unwrap(), "{\"ok\":\"1\"}");
    assert_eq!(call("1,0,1", "3").unwrap(), "{\"ok\":\"a\"}");
    assert_eq!(call("1,0,1", "1/11").unwrap(), want("1,0,1", "1/11"));
    assert_eq!(call("1,0,1", "1/3").unwrap(), "{\"ok\":\"a/9\"}");
    // unreduced coefficients are admitted: the value is exact and the reply
    // in lowest terms (2/4 + (3/6) t at 1/3, as 1/2 + (1/2) t)
    assert_eq!(call("2/4,3/6", "1/3").unwrap(), call("1/2,1/2", "1/3").unwrap());
    assert_eq!(call("2/4,3/6", "1/3").unwrap(), "{\"ok\":\"2/3\"}");
}

/// Unreduced coefficients (each token's numerator and denominator times a
/// common factor) give the reduced coefficients' reply, in lowest terms, on
/// both branches of the final reduction.
#[test]
fn unreduced_coefficients_reduce() {
    let mut g = Rng(0x2026_1120_00a1);
    for case in 0..200 {
        let len = 1 + g.below(12);
        let a = (0..len).map(|_| g.token(80, if case % 2 == 0 { 40 } else { 0 }, true)).collect::<Vec<_>>();
        let k = 2 + g.below(1000);
        let scaled = a
            .iter()
            .map(|t| {
                let (neg, n, d) = parts(t);
                let (n, d) = (UBig::from_str_radix(n, 16).unwrap() * k, UBig::from_str_radix(d, 16).unwrap() * k);
                format!("{}{:x}/{:x}", if neg { "-" } else { "" }, n, d)
            })
            .collect::<Vec<_>>()
            .join(",");
        let v = g.token(60, if case % 3 == 0 { 0 } else { 50 }, false);
        let a = a.join(",");
        // (v = 0 copies a_0 as supplied: not this test's case)
        assert_eq!(call(&scaled, &v).unwrap(), want(&a, &v), "a={} k={} v={}", a, k, v);
    }
}

/// The reply bound: integer arithmetic, None at the limits, and the reply
/// within it (checked in reply_on as an invariant too).
#[test]
fn reply_bounds() {
    // (D = 1, numerators of 4 bits, n = 2, p and q of 4 bits: S below
    // 2^(0 + 4 + 2 * 4 + 2), the denominator below 2^(0 + 2 * 4))
    assert_eq!(reply_bound(0, 4, 2, 4, 4), Some(9 + 2 + 14u64.div_ceil(4) + 8u64.div_ceil(4)));
    assert_eq!(reply_bound(u64::MAX, 1, 1, 1, 1), None);
    assert_eq!(reply_bound(0, 0, u64::MAX, 2, 2), None);
    assert_eq!(reply_bound(0, 0, u64::MAX, 0, 0), None);
}

/// One call after the lcm on a ledger of `limit` words and a meter of
/// `work` units: the reply's bytes or the fault, the requirement, the units
/// used.
fn run(a: &str, v: &str, limit: Option<u64>, work: Option<u64>) -> (Result<u64, DivFault>, u64, u64) {
    let (fa, fb) = (scan(a).unwrap(), scan(v).unwrap());
    let r = r_of(a, v);
    let Ok(Ok(plan)) = admit(&fa, &fb, r, &CAPS) else { panic!("short") };
    let mut m = Meter::new(work.unwrap_or(plan.work));
    let d = clear(&fa, &plan, &mut m).unwrap();
    let (bound, _fixed, lim) = admit_b(&fa, &fb, &d, &plan, r, &CAPS).unwrap();
    let led = Words::new(limit.unwrap_or(lim));
    let out = reply_on(&fa, &fb, &d, &plan, bound, &led, &mut m).map(|s| s.len() as u64);
    assert_eq!(led.live(), 0, "the ledger holds words after the call");
    (out, led.required(), m.used())
}

/// The least limit within which the call answers, the plain rules'
/// requirement and that of a call with room.  (Between the first and the last
/// it answers the same at every limit tried.)
fn needs(a: &str, v: &str) -> (u64, u64, u64) {
    const ANY: Option<u64> = Some(u64::MAX);
    let (out, req, _) = run(a, v, None, ANY);
    assert!(out.is_ok(), "{:.60}", v);
    let (plain_out, plain, _) = forced(None, || run(a, v, None, ANY));
    assert_eq!(plain_out, out);
    let (mut no, mut least) = (0, req.min(plain));
    while least - no > 1 {
        let mid = no + (least - no) / 2;
        match run(a, v, Some(mid), ANY).0 {
            Err(DivFault::Memory) => no = mid,
            r => {
                assert_eq!(r, out);
                least = mid;
            }
        }
    }
    for limit in (least..=req).step_by(((req - least) / 40).max(1) as usize) {
        let (o, r, _) = run(a, v, Some(limit), ANY);
        assert_eq!(o, out, "within {limit} words of {least} to {req}");
        assert!(r <= limit);
    }
    (least, plain, req)
}

/// The meter is exact: at its units the call succeeds, one below refuses.
/// The plain rules' requirement is exact too, and always enough.
#[test]
fn ledger_and_meter_are_exact() {
    let mut g = Rng(31);
    let a = (0..300).map(|_| g.token(200, 120, true)).collect::<Vec<_>>().join(",");
    for v in ["-7/3", "1/1000000000000000000000000000001", "e7e7e7e7e7e7e7e7e7e7e7e7e7e7e7e7/5"] {
        let (out, _, used) = run(&a, v, None, None);
        assert_eq!(run(&a, v, None, Some(used)).0, out);
        assert_eq!(run(&a, v, None, Some(used - 1)).0, Err(DivFault::Work));
        let (least, plain, _) = needs(&a, v);
        assert!(least <= plain, "{v}: {least} {plain}");
        assert_eq!(forced(None, || run(&a, v, Some(plain - 1), None).0), Err(DivFault::Memory));
    }
}

/// peval.rs allocates only through the ledger (the lcm's row is
/// qpoly_clear's, admitted in closed form): no `to_vec`, `vec!`, `clone()`,
/// `with_capacity` or `Vec::new()`.
#[test]
fn eval_paths_allocate_only_through_the_ledger() {
    let split = include_str!("split.rs");
    let src = include_str!("../peval.rs");
    // (all of the production code: up to the final test module, not the
    // first cfg(test) item, the BY_D pin's thread-local)
    let end = src.rfind("#[cfg(test)]\nmod tests;").expect("the test module's declaration");
    let code: Vec<&str> = src[..end].lines().chain(split.lines()).filter(|l| !l.trim_start().starts_with("//")).collect();
    for f in ["fn horner", "fn write_token", "fn a0_reply", "fn point_reduced", "pub fn reply("] {
        assert!(code.iter().any(|l| l.contains(f)), "the check misses {}", f);
    }
    for bad in [".to_vec()", "vec![", ".clone()", "Vec::with_capacity", "String::with_capacity", "Vec::new()", "Vec::<", "String::new", "String::from", "Box::new"] {
        let hits: Vec<&&str> = code.iter().filter(|l| l.contains(bad)).collect();
        assert!(hits.is_empty(), "{}: {:?}", bad, hits);
    }
}

/// `f` with the plain blocks' log forced (None: the plain rule alone).
fn forced<T>(l: Option<u32>, f: impl FnOnce() -> T) -> T {
    split::FORCE.with(|c| c.set(Some(l)));
    let r = f();
    split::FORCE.with(|c| c.set(None));
    r
}

/// By halves, every length 1 to 70 and every plain block's length give the
/// reference's reply (sparse and unreduced shapes, p and q of either size,
/// negative, 1).
#[test]
fn halves_match_the_reference() {
    let mut g = Rng(0x2026_1227_0001);
    for len in 1..=70u64 {
        for l in 0..4 {
            let (nb, db) = (1 + g.below(200), if g.below(2) == 0 { 0 } else { 1 + g.below(60) });
            let a = (0..len).map(|_| if g.below(4) == 0 { "0".to_string() } else { g.token(nb, db, true) }).collect::<Vec<_>>().join(",");
            let (vb, wb) = (1 + g.below(300), if g.below(3) == 0 { 0 } else { 1 + g.below(300) });
            for v in [g.token(vb, wb, false), "-1".to_string(), "1/3".to_string(), "-5".to_string()] {
                assert_eq!(forced(Some(l), || call(&a, &v)).unwrap(), want(&a, &v), "l={} a={} v={}", l, a, v);
            }
        }
    }
}

/// [`call`] without caps, as the op's.
fn uncapped(a: &str, v: &str) -> Result<String, String> {
    reply(&scan(a).unwrap(), &scan(v).unwrap(), r_of(a, v), &crate::qpoly::NO_CAPS)
}

/// Long points take the transform, and the replies are the plain rule's; a
/// long common factor of S_0 and q^n is found by the repeated gcd.
#[test]
fn long_values_match_the_plain_rule() {
    let mut g = Rng(0x2026_1227_0002);
    let ones = vec!["1"; 40].join(",");
    let rat = (0..60).map(|_| g.token(300, 100, true)).collect::<Vec<_>>().join(",");
    let long_an = format!("{},{:x}", (0..9).map(|_| g.token(500, 0, true)).collect::<Vec<_>>().join(","), UBig::from(6u8).pow(4000));
    let (p, r) = (format!("{:x}", g.ubig(20_000) | UBig::ONE), format!("-{:x}", g.ubig(30_000)));
    // (6^k x^k: every power of 6 in q^n cancels)
    let sixes = (0..30).map(|k| format!("{:x}", UBig::from(6u8).pow(k))).collect::<Vec<_>>().join(",");
    let six = format!("{:x}/{:x}", UBig::from(5u8).pow(4000), UBig::from(6u8).pow(40));
    let points = [p.clone(), r, format!("1/{p}"), format!("-7/{p}"), format!("{:x}/{:x}", UBig::from(7u8).pow(5000), UBig::from(10u8).pow(3000)), six];
    for a in [&ones, &rat, &long_an, &sixes] {
        for v in &points {
            assert!(split::block_log(9, &coef(v, 0), &coef(v, 1)).is_some(), "the split is chosen");
            let plain = forced(None, || uncapped(a, v)).unwrap();
            assert!(uncapped(a, v).unwrap() == plain, "a={:.60} v={:.60}", a, v);
        }
    }
    let v = &points[5];
    assert!(uncapped(&sixes, v).unwrap() == want(&sixes, v));
    assert_eq!(BY_D.with(|b| b.get()), Some(false));
}

/// A point's numerator (0) or denominator (1), on a ledger of its own.
fn coef(v: &str, which: usize) -> Coef<'static> {
    let led: &'static Words = Box::leak(Box::new(Words::new(u64::MAX)));
    let mut m = Meter::new(u64::MAX);
    let t = |m: &mut Meter| Coef::tagged(led, 0, "scratch", m).unwrap();
    let (mut p, mut q) = (t(&mut m), t(&mut m));
    load(v, &mut p, &mut q, &mut m).unwrap();
    [p, q].into_iter().nth(which).unwrap()
}

/// A long value's units are exact too; with less memory than its transforms
/// ask for the call goes on by smaller ones, and at last by the plain rule,
/// in the memory that needs.
#[test]
fn long_values_ledger_and_meter_are_exact() {
    let mut g = Rng(33);
    let a = (0..37).map(|_| g.token(200, 120, true)).collect::<Vec<_>>().join(",");
    for v in [format!("-{:x}/3", g.ubig(30_000) * 3u8 + 1u8), format!("1/{:x}", g.ubig(30_000))] {
        let (out, _, used) = run(&a, &v, None, None);
        assert_eq!(run(&a, &v, None, Some(used)).0, out);
        assert_eq!(run(&a, &v, None, Some(used - 1)).0, Err(DivFault::Work));
        let (least, plain, req) = needs(&a, &v);
        assert!(least <= plain && plain < req, "{least} {plain} {req}");
        // (and the reply itself, by the cut transforms and by the plain rule)
        let (fa, fv) = (scan(&a).unwrap(), scan(&v).unwrap());
        let Ok(Ok(plan)) = admit(&fa, &fv, r_of(&a, &v), &crate::qpoly::NO_CAPS) else { panic!("short") };
        for limit in [least, plain, (least + req) / 2] {
            let mut m = Meter::new(plan.work);
            let d = clear(&fa, &plan, &mut m).unwrap();
            assert_eq!(reply_on(&fa, &fv, &d, &plan, u64::MAX, &Words::new(limit), &mut m).unwrap(), uncapped(&a, &v).unwrap());
        }
    }
}

/// Timings of the plain rule and of the halves for each plain block's
/// length: `cargo test --release -p sagebrush-arith --lib eval_times -- --ignored --nocapture`.
#[test]
#[ignore = "a measurement"]
fn eval_times() {
    let mut g = Rng(34);
    for frac in [false, true] {
        for bits in [2u64, 16, 64, 256, 1024, 4096, 16384] {
            for total in [1u64 << 14, 1 << 16, 1 << 18, 1 << 20] {
                let n = total / bits;
                if n < 1 {
                    continue;
                }
                let a = (0..=n).map(|_| format!("{:x}", 1 + g.below(1000))).collect::<Vec<_>>().join(",");
                let p = (g.ubig(bits) | UBig::ONE) | (UBig::ONE << (bits as usize - 1));
                let v = if frac { format!("{:x}/{:x}", &p, &p + 2u8) } else { format!("{:x}", p) };
                let time = |l: Option<u32>| {
                    let go = || {
                        let t = std::time::Instant::now();
                        forced(l, || reply(&scan(&a).unwrap(), &scan(&v).unwrap(), r_of(&a, &v), &crate::qpoly::NO_CAPS)).unwrap();
                        t.elapsed().as_secs_f64() * 1e3
                    };
                    let first = go();
                    if first > 100.0 { first } else { (0..4).map(|_| go()).fold(first, f64::min) }
                };
                let row = (0..=n.ilog2()).filter(|l| (bits << l) <= 1 << 15).map(|l| format!("{}:{:.3}", bits << l, time(Some(l)))).collect::<Vec<_>>().join("  ");
                eprintln!("q={} bits={bits} value 2^{}: plain {:.3} | {row}", if frac { "long" } else { "1" }, total.ilog2(), time(None));
            }
        }
    }
}

/// The words a call needs by the plain rule and by halves (as [`eval_times`]).
#[test]
#[ignore = "a measurement"]
fn eval_needs() {
    let mut g = Rng(35);
    let need = |a: &str, v: &str| {
        let (fa, fb) = (scan(a).unwrap(), scan(v).unwrap());
        let r = r_of(a, v);
        let caps = &crate::qpoly::NO_CAPS;
        let Ok(Ok(plan)) = admit(&fa, &fb, r, caps) else { panic!("short") };
        let mut m = Meter::new(plan.work);
        let d = clear(&fa, &plan, &mut m).unwrap();
        let (bound, _, lim) = admit_b(&fa, &fb, &d, &plan, r, caps).unwrap();
        let led = Words::new(lim);
        reply_on(&fa, &fb, &d, &plan, bound, &led, &mut m).unwrap();
        led.required()
    };
    for bits in [2u64, 64, 1024, 16384, 1 << 18] {
        for total in [1u64 << 16, 1 << 18, 1 << 20, 1 << 22] {
            let n = total / bits;
            if n < 1 {
                continue;
            }
            for frac in [false, true] {
                for an in [1u64, 6] {
                    let a = (0..=n).map(|i| format!("{:x}", if i == n { an } else { 1 + g.below(1000) })).collect::<Vec<_>>().join(",");
                    let p = (g.ubig(bits) | UBig::ONE) | (UBig::ONE << (bits as usize - 1));
                    let v = if frac { format!("{:x}/{:x}", &p, &p + 2u8) } else { format!("{:x}", p) };
                    let w = total / 64;
                    let (x, y) = (forced(None, || need(&a, &v)), need(&a, &v));
                    eprintln!("n={n} bits={bits} frac={frac} an={an} value words {w}: plain {:.2} halves {:.2}", x as f64 / w as f64, y as f64 / w as f64);
                }
            }
        }
    }
}
