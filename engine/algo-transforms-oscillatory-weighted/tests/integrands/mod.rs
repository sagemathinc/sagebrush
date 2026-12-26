//! The integrands of the tests, of examples/ and of check/functions.py. 16 to 24 are SLATEC's (PROVENANCE.md).
use quad_oscillatory_weighted::*;

/// check/functions.py has the same ones.
pub fn value(k: usize, p: f64, q: f64, x: f64) -> f64 {
    let at0 = |x: f64, v: f64| if x == 0.0 { 0.0 } else { v };
    match k {
        0 => (-p * x).exp(),
        1 => 1.0 / (1.0 + x * x),
        2 => at0(x - p, (x - p).abs().powf(q)),
        3 => x,
        4 => 1.0,
        5 => f64::from(u8::from(x < p)),
        6 => (p * x).sin(),
        7 => at0(x, 1.0 / x.abs().sqrt()),
        8 => at0(x, x.abs().ln()),
        9 => p / (p * p + (x - q) * (x - q)),
        10 => { let y = x * 12345.678; y - y.floor() - 0.5 }
        11 => if x < p { f64::NAN } else { 1.0 / (1.0 + x.abs()) },
        12 => if (x - q).abs() < 1e-9 { p } else { x.abs().sqrt() },
        13 => (p * x).sin().abs(),
        14 => 0.0,
        15 => 1.0 / (1.0 + x.abs()),
        16 => (2.0 * x.sin()).powf(14.0),
        17 => if x > std::f64::consts::PI { 0.0 } else { 1.0 },
        18 => at0(x, 1.0 / (x * x * x.abs().sqrt())),
        19 => at0(x, (50.0 * x).sin() / (x * x.abs().sqrt())),
        20 => { let y = 5.0 / (x + 1.0); if y > std::f64::consts::PI { 0.0 } else { 5.0 / (x + 1.0) / (x + 1.0) } }
        21 => 1.0 / (x * x + 1e-4),
        22 => at0(x - 0.33, (x - 0.5) * (x - 0.33).abs().powf(-0.9)),
        23 => (10.0 * x).sin(),
        24 => at0(x - 0.33, (x - 0.33).abs().powf(-0.999)),
        _ => (p * x).cos() / (1.0 + x.abs()),
    }
}

fn list(v: &[f64]) -> String {
    v.iter().map(|x| format!("{:x}", x.to_bits())).collect::<Vec<_>>().join(",")
}

/// Makes the call that a line describes; doubles are given by their bits in hex, also in the answer.
/// kind function p q a b w1 w2 mode epsabs epsrel limit limlst      (kinds: o, f, F, c, s, m, g)
pub fn run(line: &str) -> String {
    let t: Vec<&str> = line.split_whitespace().collect();
    let x = |i: usize| f64::from_bits(u64::from_str_radix(t[i], 16).unwrap());
    let n = |i: usize| t[i].parse::<usize>().unwrap();
    let (k, p, q, a, b, w1, w2, mode) = (n(1), x(2), x(3), x(4), x(5), x(6), x(7), n(8));
    let o = Options { epsabs: x(9), epsrel: x(10), limit: n(11) };
    let f = |x: f64| -> Result<f64, ()> { Ok(value(k, p, q, x)) };
    let trig = if mode == 0 { Trig::Cos } else { Trig::Sin };
    let r = match t[0] {
        "o" => qawo(f, a, b, w1, trig, &o, &|| false),
        "c" => qawc(f, a, b, w1, &o, &|| false),
        "s" => qaws(f, a, b, w1, w2, [Log::None, Log::Lower, Log::Upper, Log::Both][mode], &o, &|| false),
        "m" => { return trig_moments(a).map_or("none".into(), |m| list(&m)) }
        "g" => { return algebraic_moments(a).map_or("none".into(), |(r, g)| list(&r) + " " + &list(&g)) }
        _ => {
            let range = if t[0] == "f" { Ray::Above(a) } else { Ray::Below(b) };
            let o = FourierOptions { epsabs: o.epsabs, limit: o.limit, limlst: n(12) };
            return match qawf(f, range, w1, trig, &o, &|| false) {
                Ok(r) => {
                    let s: Vec<String> = r.ierlst.iter().map(|s| s.code().to_string()).collect();
                    format!("{} {} {} {} {} {} {} {} {}", list(&[r.value, r.abserr]), r.neval, r.status.code(), r.extrapolated as u8, r.nonfinite, list(&[r.cycle]), list(&r.rslst), list(&r.erlst), s.join(","))
                }
                Err(e) => format!("error {e:?}"),
            };
        }
    };
    match r {
        Ok(r) => {
            let i: Vec<String> = r.iord.iter().map(|s| s.to_string()).collect();
            let l: Vec<String> = r.level.iter().map(|s| s.to_string()).collect();
            format!("{} {} {} {} {} {} {} {} {} {} {} l{} {}", list(&[r.value, r.abserr]), r.neval, r.status.code(), r.extrapolated as u8, r.nonfinite, r.ordered, list(&r.alist), list(&r.blist), list(&r.rlist), list(&r.elist), i.join(","), l.join(","), r.moments.len())
        }
        Err(e) => format!("error {e:?}"),
    }
}
