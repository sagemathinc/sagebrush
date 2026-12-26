//! Fixed numbers for every public function and every field of its result, without check/. tests/fixed.txt holds the nearest doubles and their
//! errors, calculated by mpmath 1.3.0 with 80 and 130 digits (scripts/fixed.py); `published` has the digits printed in DLMF.
use spf_airy::users::{matlab, scipy};
use spf_airy::*;

const KINDS: [ZeroOf; 4] = [ZeroOf::Ai, ZeroOf::AiPrime, ZeroOf::Bi, ZeroOf::BiPrime];
const GO: fn() -> bool = || false;

struct Line {
    kind: &'static str,
    args: Vec<&'static str>,
    /// value and error of each part; None where the function is not real
    want: Vec<Option<(f64, f64)>>,
}
fn double(h: &str) -> f64 {
    f64::from_bits(u64::from_str_radix(h, 16).unwrap())
}
/// The lines of the kinds that are asked for.
fn lines(kinds: &[&str]) -> Vec<Line> {
    let mut v = vec![];
    for l in include_str!("fixed.txt").lines() {
        let mut w = l.split_whitespace();
        let kind = w.next().unwrap();
        if kinds.contains(&kind) {
            let args: Vec<_> = w.by_ref().take(if kind.starts_with('c') || kind == "z" { 2 } else { 1 }).collect();
            let rest: Vec<_> = w.collect();
            v.push(Line { kind, args, want: rest.chunks(2).map(|p| if p[0] == "nan" { None } else { Some((double(p[0]), double(p[1]))) }).collect() });
        }
    }
    v
}
fn same(a: f64, b: f64) -> bool {
    a.to_bits() == b.to_bits()
}
/// The value to the bit, the sign of a zero too; the bound at least the true error and at most 2^-61 of the value larger; the status.
fn part(value: f64, err: f64, want: Option<(f64, f64)>, what: &str) {
    let Some((v, e)) = want else {
        assert!(value.is_nan() && err == f64::INFINITY, "{what}: {value} {err}");
        return;
    };
    assert!(same(value, v), "{what}: {value:e}, not {v:e}");
    let most = if e == 0.0 || e == f64::INFINITY { e } else { (e + v.abs() * 2f64.powi(-61)) * (1.0 + 1e-12) + 5e-324 };
    assert!(err >= e * (1.0 - 1e-15) && err <= most, "{what}: bound {err:e}, error {e:e}");
}
fn status(v: &[Option<(f64, f64)>]) -> Status {
    if v.iter().any(|v| v.is_none()) {
        Status::Undefined
    } else if v.iter().any(|v| v.unwrap().0.is_infinite()) {
        Status::Overflow
    } else {
        Status::Ok
    }
}
fn real(r: Real, want: Option<(f64, f64)>, what: &str) {
    part(r.value, r.err, want, what);
    assert_eq!(r.status, status(&[want]), "{what}");
}

#[test]
fn real_arguments() {
    let l = lines(&["r", "re"]);
    assert!(l.len() >= 60);
    for l in l {
        let x = double(l.args[0]);
        let (scale, user) = if l.kind == "r" { (Scale::None, scipy::airy(x)) } else { (Scale::Exp, scipy::airye(x)) };
        let v = airy_real(x, scale);
        for (j, (r, name)) in [(v.ai, "Ai"), (v.ai_prime, "Ai'"), (v.bi, "Bi"), (v.bi_prime, "Bi'")].into_iter().enumerate() {
            real(r, l.want[j], &format!("{} {name}({x:e})", l.kind));
            assert!(same(r.value, user[j]) || r.value.is_nan() && user[j].is_nan(), "SciPy's order: {name}({x:e})");
            assert_eq!(v.array()[j].value.to_bits(), r.value.to_bits());
        }
    }
}

#[test]
fn complex_arguments() {
    let l = lines(&["c", "ce"]);
    assert!(l.len() >= 80);
    for l in l {
        let z = C64::new(double(l.args[0]), double(l.args[1]));
        let scaled = l.kind == "ce";
        let (scale, user) = if scaled { (Scale::Exp, scipy::airye_c(z)) } else { (Scale::None, scipy::airy_c(z)) };
        let v = airy(z, scale);
        for (j, (c, name)) in [(v.ai, "Ai"), (v.ai_prime, "Ai'"), (v.bi, "Bi"), (v.bi_prime, "Bi'")].into_iter().enumerate() {
            let what = format!("{} {name}({z:?})", l.kind);
            let want = &l.want[2 * j..2 * j + 2];
            part(c.value.re, c.err.re, want[0], &format!("Re {what}"));
            part(c.value.im, c.err.im, want[1], &format!("Im {what}"));
            assert_eq!(c.status, status(want), "{what}");
            for u in [user[j], matlab::airy(j as u32, z, scaled).unwrap()] {
                assert!(same(u.re, c.value.re) && same(u.im, c.value.im), "{what}: {u:?}");
            }
            // the mirror image
            let d = airy(z.conj(), scale).array()[j].value;
            assert!(same(d.re, c.value.re) && same(d.im, -c.value.im), "{what}: {d:?}");
        }
        assert!(matlab::airy(4, z, scaled).is_none());
    }
}

#[test]
fn integrals_from_0() {
    let l = lines(&["it"]);
    assert!(l.len() >= 14);
    for l in l {
        let x = double(l.args[0]);
        let (v, user) = (integrals(x), scipy::itairy(x));
        for (j, (r, name)) in [(v.ai, "ai"), (v.bi, "bi"), (v.ai_neg, "ai_neg"), (v.bi_neg, "bi_neg")].into_iter().enumerate() {
            real(r, l.want[j], &format!("{name} to {x:e}"));
            assert!(same(r.value, user[j]));
        }
    }
}

/// `zero`, `zeros` and SciPy's two lists: the zero and the other function there, index 1 to 2^39.
#[test]
fn zeros_and_values() {
    let l = lines(&["z"]);
    assert!(l.len() >= 42);
    let list = KINDS.map(|of| zeros(of, 90, &GO).unwrap());
    let (ai, bi) = (scipy::ai_zeros(90, &GO).unwrap(), scipy::bi_zeros(90, &GO).unwrap());
    assert!(ai.iter().chain(&bi).all(|v| v.len() == 90) && list.iter().all(|v| v.len() == 90));
    for l in l {
        let (of, k): (usize, u64) = (l.args[0].parse().unwrap(), l.args[1].parse().unwrap());
        let z = zero(KINDS[of], k).unwrap();
        real(z.x, l.want[0], &format!("{:?} zero {k}", KINDS[of]));
        real(z.value, l.want[1], &format!("{:?} value {k}", KINDS[of]));
        if k <= 90 {
            let i = k as usize - 1;
            assert_eq!(list[of][i], z);
            // (a, a', Ai(a'), Ai'(a)) and the same for Bi
            let v = if of < 2 { &ai } else { &bi };
            let (x, value) = if of % 2 == 0 { (v[0][i], v[3][i]) } else { (v[1][i], v[2][i]) };
            assert!(same(x, z.x.value) && same(value, z.value.value), "{:?} {k}", KINDS[of]);
        }
    }
    assert!(MAX_INDEX == 1 << 39);
}

/// DLMF 9.2.3-9.2.6 and the first lines of Tables 9.9.1 and 9.9.2, to the digits printed there.
#[test]
fn published() {
    let v = airy_real(0.0, Scale::None).array().map(|r| r.value);
    for (a, b) in v.iter().zip([0.355028053887817, -0.258819403792807, 0.614926627446001, 0.448288357353826]) {
        assert!((a - b).abs() < 6e-16, "{a} {b}");
    }
    for (of, k, x, value) in [
        (ZeroOf::Ai, 1, -2.3381074105, 0.7012108227),
        (ZeroOf::Ai, 2, -4.0879494441, -0.8031113697),
        (ZeroOf::AiPrime, 1, -1.0187929716, 0.5356566560),
        (ZeroOf::Bi, 1, -1.1737132227, 0.6019578880),
        (ZeroOf::Bi, 5, -7.3767620794, 0.9299836386),
        (ZeroOf::BiPrime, 1, -2.2944396826, -0.4549443836),
    ] {
        let z = zero(of, k).unwrap();
        assert!((z.x.value - x).abs() < 6e-11 && (z.value.value - value).abs() < 6e-11, "{of:?} {k}: {z:?}");
    }
}
