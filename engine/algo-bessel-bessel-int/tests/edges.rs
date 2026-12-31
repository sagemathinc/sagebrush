//! Arguments at the edges, each of which showed a fault that was planted in `src` and that the other tests let pass.
//! Values with |error| <= the bound of SPEC.md.
//! The values are mpmath's at 40 to 900 digits, or follow from the definition (at 0, infinity and NaN); none was taken from this crate.
use spf_bessel_int::{i, j, matlab, scipy, y};

fn call(f: &str, a: &[f64]) -> (Vec<f64>, String) {
    if let Some(f) = f.strip_prefix("scipy.") {
        let one = |g: fn(f64) -> f64| (vec![g(a[0])], String::new());
        let two = |g: fn(f64, f64) -> f64| (vec![g(a[0], a[1])], String::new());
        return match f {
            "j1" => one(scipy::j1),
            "y0" => one(scipy::y0),
            "y1" => one(scipy::y1),
            "i1" => one(scipy::i1),
            "k1" => one(scipy::k1),
            "k0e" => one(scipy::k0e),
            "k1e" => one(scipy::k1e),
            "jn" => two(scipy::jn),
            _ => unreachable!("{f}"),
        };
    }
    if let Some(f) = f.strip_prefix("matlab.") {
        let g = match f {
            "j" => matlab::besselj,
            "y" => matlab::bessely,
            "i" => matlab::besseli,
            "k" => matlab::besselk,
            _ => unreachable!("{f}"),
        };
        let v = g(a[0], a[1], false);
        return (vec![v.re, v.im], String::new());
    }
    let g = match f {
        "j" => j,
        "y" => y,
        "i" => i,
        _ => unreachable!("{f}"),
    };
    let v = g(a[0], a[1]);
    (vec![v.value], format!("{:?}", v.status))
}

/// `name arguments = value value ... ; status`, a value being one double or the least and the largest allowed, `a..b`;
/// +0.0 and -0.0 are zeros with that sign, 0.0 is either
fn wrong(l: &str) -> Option<String> {
    let (call_, want) = l.split_once(" = ").unwrap();
    let (want, status) = want.split_once(" ;").unwrap();
    let mut q = call_.split(' ');
    let f = q.next().unwrap();
    let a: Vec<f64> = q.map(|s| s.parse().unwrap()).collect();
    let (v, s) = call(f, &a);
    let want: Vec<&str> = want.split(' ').filter(|s| !s.is_empty()).collect();
    let within = |v: f64, w: &str| {
        if v == 0.0 && (w == "-0.0" || w == "+0.0") {
            return v.is_sign_negative() == (w == "-0.0");
        }
        let (lo, hi) = w.split_once("..").unwrap_or((w, w));
        let (lo, hi): (f64, f64) = (lo.parse().unwrap(), hi.parse().unwrap());
        lo <= v && v <= hi || lo.is_nan() && v.is_nan()
    };
    let good = s == status.trim() && v.len() == want.len() && v.iter().zip(&want).all(|(&v, w)| within(v, w));
    (!good).then(|| format!("{l}\n  gives {v:?} ; {s}"))
}

#[test]
fn edges() {
    let bad: Vec<String> = include_str!("edges.txt").lines().filter_map(wrong).collect();
    assert!(bad.is_empty(), "{}", bad.join("\n"));
}
