//! Fixed numbers for every public function and every field of its result.  fixed.txt: 106 bits from
//! scripts/make_fixed.py (mpmath); fixture_turn.txt: 53 bits from scripts/turnref.py (contour integrals), orders from
//! 10^3 to 10^15 on both sides of the turning points.  Neither shares code with src/.
use spf_parabolic_cylinder::*;

type With = fn(f64, f64, &Options) -> Pair;
type Plain = fn(f64, f64) -> Pair;
const FUNS: [(&str, With, Plain); 5] =
    [("u", pcfu_with, pcfu), ("v", pcfv_with, pcfv), ("w", pcfw_with, pcfw), ("d", pcfd_with, pcfd), ("vv", pcfvv_with, pcfvv)];
fn fun(f: &str) -> (With, Plain) {
    let t = FUNS.iter().find(|t| t.0 == f).unwrap();
    (t.1, t.2)
}
const FULL: Options = Options { max_steps: 1_000_000, max_bits: 4000, scaled: true };
/// 0.51 units in the last place of a mantissa in [1/2, 1)
const ULP: f64 = 0.51 / 9007199254740992.0;

fn un(s: &str) -> f64 {
    if s == "0" { 0.0 } else { f64::from_bits(u64::from_str_radix(s, 16).unwrap()) }
}
/// (h + l) 2^k
#[derive(Clone, Copy, Debug)]
struct Ref(f64, f64, i64);
fn refs(t: &[&str]) -> Vec<Ref> {
    t.chunks(3).map(|c| Ref(un(c[0]), un(c[1]), c[2].parse().unwrap())).collect()
}
/// |m 2^e - r| in units of 2^k
fn off(m: f64, e: i64, r: Ref) -> f64 {
    let j = (e - r.2) as i32;
    if j.abs() > 60 { f64::INFINITY } else { (m * 2f64.powi(j) - r.0 - r.1).abs() }
}
fn pow2(k: i64) -> f64 {
    // (2^k may be subnormal: in two steps)
    2f64.powi((k / 2) as i32) * 2f64.powi((k - k / 2) as i32)
}

/// Every field of a result with `scaled` against the reference, and the double, its bound and its status.
fn full(e: &Eval, r: Ref, what: &str) {
    if r.0 == 0.0 {
        assert_eq!((e.value, e.err, e.status, e.mant, e.mant_err), (0.0, 0.0, Status::Ok, 0.0, 0.0), "{what}");
        return;
    }
    assert!(e.mant.abs() >= 0.5 && e.mant.abs() <= 1.0, "{what} {e:?}");
    let u = 2f64.powi((e.exp - r.2).clamp(-60, 60) as i32);
    assert!(off(e.mant, e.exp, r) <= e.mant_err * u && e.mant_err <= ULP, "{what}: {e:?}, not {r:?}");
    double(e, r, what);
}
fn double(e: &Eval, r: Ref, what: &str) {
    let status = if r.2 > 1024 { Status::Overflow } else if r.2 < -1021 { Status::Underflow } else { Status::Ok };
    assert_eq!(e.status, status, "{what}");
    match status {
        Status::Overflow => assert!(e.value == r.0.signum() * f64::INFINITY && e.err == f64::INFINITY, "{what} {e:?}"),
        Status::Underflow => {
            // (to the grid of the subnormal numbers)
            let t = r.0 * pow2(r.2 + 200) * pow2(-200);
            assert!((e.value - t).abs() <= 5e-324 && e.err > 0.0 && e.err <= 1e-323, "{what} {e:?} {t:e}");
        }
        _ => {
            // 2^k only where it is no subnormal number: scaled by 2^100 there
            let s = if r.2 < -900 { 2f64.powi(100) } else { 1.0 };
            let k = if r.2 < -900 { r.2 + 100 } else { r.2 };
            let d = (e.value * s / pow2(k) - r.0 - r.1).abs();
            let err = e.err * s / pow2(k);
            assert!(d <= err && err <= ULP * 1.0001, "{what}: {e:?} not {r:?}");
        }
    }
}

fn lines(kind: &str) -> impl Iterator<Item = Vec<&'static str>> + '_ {
    include_str!("fixed.txt").lines().map(|l| l.split_whitespace().collect::<Vec<_>>()).filter(move |t| t[0] == kind)
}

#[test]
fn single_values_and_all_fields() {
    let mut n = 0;
    for t in lines("p") {
        let (a, x, r) = (un(t[2]), un(t[3]), refs(&t[4..]));
        let (with, plain) = fun(t[1]);
        let what = format!("{}({a:?}, {x:?})", t[1]);
        let p = with(a, x, &FULL);
        full(&p.f, r[0], &what);
        full(&p.d, r[1], &what);
        // (100: double-double; 0 if nothing was computed)
        assert!((100..=400).contains(&p.bits) && p.steps < 5000, "{what} {p:?}");
        let q = plain(a, x);
        assert_eq!(q, with(a, x, &Options::default()));
        double(&q.f, r[0], &what);
        double(&q.d, r[1], &what);
        n += 1;
    }
    assert_eq!(n, 85);
    // the work of two calls: by the expansion at once, and by Taylor steps
    let (p, q) = (pcfu(1.3, 30.0), pcfu(-12.25, 4.5));
    assert_eq!((p.bits, p.steps, q.bits), (100, 100, 100));
    assert!(q.steps > 20 && q.steps < 1000, "{q:?}");
}

/// The first round of reviews: here some of these calls took seconds and gave no value, or, with `scaled`, a bound
/// that said nothing.  The number of terms stands for the time.
#[test]
fn large_orders_on_both_sides_of_the_turning_points() {
    let mut n = 0;
    for l in include_str!("fixture_turn.txt").lines() {
        let t: Vec<&str> = l.split_whitespace().collect();
        let (a, x) = (un(t[1]), un(t[2]));
        let (with, plain) = fun(t[0]);
        let p = with(a, x, &FULL);
        let q = plain(a, x);
        for (e, z, i) in [(p.f, q.f, 3), (p.d, q.d, 5)] {
            let r = Ref(un(t[i]), 0.0, t[i + 1].parse().unwrap());
            // (the reference is rounded to 53 bits itself)
            assert!(off(e.mant, e.exp, r) <= ULP + 0.5 / 9007199254740992.0 && e.mant_err <= ULP, "{} {a:?} {x:?} {e:?}", t[0]);
            assert!(e.mant_err > 0.0);
            assert_eq!((e.value, e.status), (z.value, z.status));
            assert!(e.status != Status::Ok || (e.value - r.0 * pow2(r.2)).abs() <= 1.2e-16 * e.value.abs());
        }
        assert!(p.steps < 6000 && p.bits <= 400 && q.steps < 6000, "{} {a:?} {x:?} {} {}", t[0], p.steps, p.bits);
        n += 1;
    }
    assert_eq!(n, 129);
}

/// What each option changes.  The two references: V(-3 10^8, x) from turnref.py (`solve_wide`), V(3 10^10, x) from ref.py.
#[test]
fn options() {
    let o = Options::default();
    assert_eq!((o.max_steps, o.max_bits, o.scaled), (1_000_000, 4000, false));
    let (a, x, r) = (-3e8, 34658.336659453234, [Ref(un("3fed56d831f01d6d"), 0.0, -4007644713), Ref(un("3fef63ac5c57b0e7"), 0.0, -4007644704)]);
    let near = |e: &Eval, r: Ref| off(e.mant, e.exp, r) <= 2.0 * ULP && e.mant_err <= ULP;
    let p = pcfv_with(a, x, &FULL);
    assert!(near(&p.f, r[0]) && near(&p.d, r[1]) && p.bits == 128 && p.f.status == Status::Underflow, "{p:?}");
    // without `scaled` the work stops when the double is certain
    let q = pcfv(a, x);
    assert!(q.bits == 100 && q.steps < p.steps && q.f.status == Status::Underflow && q.f.value == 0.0 && q.f.err == 5e-324, "{q:?}");
    // with it and too few terms for the balls: the same number is not called `Underflow` any more
    let s = pcfv_with(a, x, &Options { max_steps: 1000, ..FULL });
    assert!(s.bits == 100 && s.f.status == Status::Inaccurate && s.d.status == Status::Inaccurate && s.f.mant_err > ULP, "{s:?}");
    assert!(s.f.value == 0.0 && s.f.err == 5e-324, "{s:?}");
    // the same above: the infinity is certain, the mantissa is not
    let (b, y, m) = (3e10, -1e-4, Ref(un("3fe0d245a6c1237b"), 0.0, 500423226097));
    let s = pcfv_with(b, y, &Options { max_steps: 100, max_bits: 128, scaled: true });
    assert!(s.f.status == Status::Inaccurate && s.f.value == f64::INFINITY && s.f.err == f64::INFINITY, "{s:?}");
    assert!(off(s.f.mant, s.f.exp, m) <= s.f.mant_err && s.f.mant_err > ULP && s.f.mant_err < 1e-9, "{s:?}");
    let s = pcfv_with(b, y, &FULL);
    assert!(s.f.status == Status::Overflow && near(&s.f, m), "{s:?}");
    // no value at all
    for o in [Options { max_steps: 20, ..FULL }, Options { max_steps: 0, max_bits: 0, scaled: false }] {
        let s = pcfv_with(a, x, &o);
        assert!(s.f.value.is_nan() && s.f.err.is_infinite() && s.f.mant.is_nan() && s.f.mant_err.is_infinite(), "{s:?}");
        assert_eq!((s.f.status, s.d.status), (Status::Failed, Status::Failed));
    }
}

#[test]
fn sequences_with_all_fields() {
    let mut n = 0;
    for t in lines("s") {
        let (v, x, i, r) = (un(t[2]), un(t[3]), t[4].parse::<usize>().unwrap(), refs(&t[5..]));
        let (with, plain): (fn(f64, f64, &Options) -> Option<Vec<Pair>>, fn(f64, f64) -> Option<Vec<Pair>>) =
            if t[1] == "d" { (pcfd_seq_with, pcfd_seq) } else { (pcfvv_seq_with, pcfvv_seq) };
        let (s, q) = (with(v, x, &FULL).unwrap(), plain(v, x).unwrap());
        assert_eq!((s.len(), q.len()), (v.abs() as usize + 1, v.abs() as usize + 1));
        let what = format!("{} {v} {x} {i}", t[1]);
        full(&s[i].f, r[0], &what);
        full(&s[i].d, r[1], &what);
        double(&q[i].f, r[0], &what);
        double(&q[i].d, r[1], &what);
        assert!(s[i].bits >= 100 && s[i].steps >= 1, "{what}");
        n += 1;
    }
    assert_eq!(n, 72);
    // the only bound is that of the orders themselves (nothing is computed at |x| > 10^9)
    let mut seen = 0;
    let mut count = |_: usize, p: &Pair| seen += (p.f.value == 0.0) as usize;
    assert_eq!(pcfd_seq_into(1_200_000.5, 1_200_000, 2e9, &Options::default(), &mut count, &mut || false), Ok(()));
    assert_eq!(seen, 1_200_001);
    assert!(pcfd_seq(2e15, 1.0).is_none() && pcfvv_seq(-2e15, 1.0).is_none());
    assert_eq!(pcfvv_seq_into(f64::NAN, 3, 1.0, &Options::default(), &mut |_, _| (), &mut || false), Err(Halt::Range));
    // more orders than |trunc v|, each exact: beside D_v for v = 1e-17 the order v + 1, which no double is
    let mut two = [0.0; 2];
    pcfd_seq_into(1e-17, 1, -30.0, &Options::default(), &mut |i, p| two[i] = p.f.value, &mut || false).unwrap();
    assert_eq!(two[0], pcfd(1e-17, -30.0).f.value);
    // (D_(1+e)(x) = x D_e(x)/2 - D_e'(x), 12.8.3)
    let p = pcfd(1e-17, -30.0);
    assert!((two[1] / (-15.0 * p.f.value - p.d.value) - 1.0).abs() < 1e-12, "{two:?}");
    // where the recurrence serves, each pair says 100 bits and one term; a pair computed directly says what it took
    for s in [pcfd_seq(20.25, 2.5), pcfvv_seq(20.25, 2.5)] {
        assert!(s.unwrap().iter().all(|p| (p.bits, p.steps) == (100, 1)));
    }
    assert_eq!(pcfd_seq(2.5, 2e4).map(|s| (s[2].bits, s[2].steps)), Some((pcfd(2.5, 2e4).bits, pcfd(2.5, 2e4).steps)));
    // a far argument, order by order: D_v(2 10^4) underflows, V overflows
    assert!(pcfd_seq(2.5, 2e4).unwrap().iter().all(|p| p.f.value == 0.0 && p.d.status == Status::Underflow));
    assert!(pcfvv_seq(2.5, 2e4).unwrap().iter().all(|p| p.f.value == f64::INFINITY && p.d.status == Status::Overflow));
}

#[test]
fn complex_sequences_with_all_fields() {
    let mut n = 0;
    for t in lines("c") {
        let (len, x, y, k, r) = (t[1].parse::<usize>().unwrap(), un(t[2]), un(t[3]), t[4].parse::<usize>().unwrap(), refs(&t[5..]));
        let s = pcfd_int_c(len, x, y).unwrap();
        assert_eq!(s.len(), len + 1);
        for (e, r) in [(&s[k].f, &r[..2]), (&s[k].d, &r[2..])] {
            let top = r[0].2.max(r[1].2);
            if top > 1025 {
                assert_eq!(e.status, Status::Overflow);
                // (each part has its own size and sign)
                for (v, r) in [(e.re, r[0]), (e.im, r[1])] {
                    assert!(if r.0 == 0.0 { v == 0.0 } else { r.2 < 1025 || v == r.0.signum() * f64::INFINITY }, "{t:?} {e:?}");
                }
            } else if top < -1080 {
                assert_eq!((e.re, e.im, e.status), (0.0, 0.0, Status::Underflow));
                assert!(e.err.0 <= 1e-323 && e.err.1 <= 1e-323 && e.err.0 > 0.0);
            } else {
                assert_eq!(e.status, Status::Ok);
                let u = pow2(top);
                for (v, err, r) in [(e.re, e.err.0, r[0]), (e.im, e.err.1, r[1])] {
                    let w = pow2(r.2);
                    assert!((v / w - r.0 - r.1).abs() <= err / w && err <= 0.51 * f64::EPSILON * u, "{t:?} {e:?}");
                    // `Ok`: the error is below 2^-59 |f| but for the rounding of the part itself
                    assert!(err <= 0.5 * f64::EPSILON * v.abs() + 2f64.powi(-58) * u, "{t:?} {e:?}");
                }
            }
        }
        n += 1;
    }
    assert_eq!(n, 21);
    assert!(pcfd_int_c(1, 2147483649.0, 0.0).is_none() && pcfd_int_c(1, 0.0, -2147483649.0).is_none());
    assert_eq!(pcfd_int_c(10_000, 0.5, 0.0).map(|s| s.len()), Some(10_001));
    // |D_0(z)| = 1 for z = x + ix, whatever its size: only the phase x^2/2 is left
    for x in [1e4, 123456.75, 2147483648.0] {
        let f = pcfd_int_c(1, x, x).unwrap()[0].f;
        assert!(f.status == Status::Ok && (f.re.hypot(f.im) - 1.0).abs() < 4e-16, "{x} {f:?}");
    }
}

/// Every field where nothing is computed, on both sides of each limit of SPEC.md, "Range".
#[test]
fn limits_and_special_values_with_all_fields() {
    let all = |e: &Eval| (e.value, e.err, e.status, e.mant, e.exp, e.mant_err);
    let inf = f64::INFINITY;
    let up = f64::next_up;
    let refused = |p: Pair, what: &str| {
        for e in [p.f, p.d] {
            assert!(e.value.is_nan() && e.mant.is_nan() && e.err == inf && e.mant_err == inf && e.status == Status::Domain, "{what} {p:?}");
        }
        assert_eq!((p.bits, p.steps), (0, 0), "{what}");
    };
    // the order: 10^15 is the last one, -v - 1/2 for D and V_v
    for (name, with, f) in FUNS {
        let last = if name.len() == 2 || name == "d" { [-1e15, 1e15 - 1.0] } else { [-1e15, 1e15] };
        for a in last {
            let p = with(a, 1e-8, &FULL);
            assert!(p.f.status != Status::Domain && p.f.mant.abs() >= 0.5 && p.f.mant_err <= ULP && p.steps > 0, "{name} {a} {p:?}");
        }
        refused(f(up(1e15), 1e-8), name);
        refused(f(if last[1] == 1e15 { -up(1e15) } else { -1e15 - 2.0 }, 1e-8), name);
        refused(f(f64::NAN, 1.0), name);
        refused(f(1.0, f64::NAN), name);
    }
    // the argument of W: 10^150 (its values are in fixed.txt); at infinity W = 0
    refused(pcfw(1.0, up(1e150)), "w");
    refused(pcfw(1.0, -up(1e150)), "w");
    let p = pcfw(-3.0, -inf);
    assert_eq!(all(&p.f), (0.0, 0.0, Status::Ok, 0.0, 0, 0.0));
    assert!(p.d.value.is_nan() && p.d.err == inf && p.d.status == Status::Domain && (p.bits, p.steps) == (0, 0));
    // U and V beyond 10^9: size and sign only; at 10^9 still a mantissa
    let tiny = (0.0, 5e-324, Status::Underflow, 0.0, -100_000_000_000_000_000, 1.0);
    let big = |s: f64| (s * inf, inf, Status::Overflow, s * inf, 0, inf);
    for x in [up(1e9), 1e300, inf] {
        for (p, f, d) in [
            (pcfu(3.0, x), tiny, tiny),
            (pcfv(3.0, x), big(1.0), big(1.0)),
            (pcfu(3.0, -x), big(1.0), big(-1.0)),
            (pcfv(1.5, -x), big(-1.0), big(1.0)),
            (pcfd(3.0, -x), tiny, tiny),
            (pcfd(2.5, -x), big(-1.0), big(1.0)),
        ] {
            assert_eq!((all(&p.f), all(&p.d), p.bits, p.steps), (f, d, 0, 0), "{x}");
        }
    }
    assert!(pcfu_with(3.0, 1e9, &FULL).f.mant >= 0.5 && pcfv_with(3.0, 1e9, &FULL).f.mant >= 0.5);
    // V_v(-x) has the sign of sin(pi a), a = -v - 1/2 beside -1 by less than a double can tell; and just inside
    for (v, s) in [(up(0.5), 1.0), (-up(-0.5), -1.0)] {
        assert_eq!((all(&pcfvv(v, -2e9).f), pcfvv(v, -9e8).f.value), (big(s), s * inf), "{v}");
    }
    let top = 2147483648.0;
    assert!(pcfd_int_c(1, up(top), 0.0).is_none() && pcfd_int_c(1, 0.0, up(top)).is_none() && pcfd_int_c(1, top, -top).is_some());
    // there e^(-z^2/4) is 0 or infinite, and its size certain
    assert_eq!((pcfd_int_c(0, top, 0.0).unwrap()[0].f.status, pcfd_int_c(0, 0.0, top).unwrap()[0].f.status), (Status::Underflow, Status::Overflow));
}
