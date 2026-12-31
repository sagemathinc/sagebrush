//! Arguments at the edges, each of which showed a fault that was planted in `src` and that the other tests let pass.
//! Values within 0.502 units in the last place.
//! The values are mpmath's at 40 to 900 digits, or follow from the definition (at 0, infinity and NaN); none was taken from this crate.
use spf_airy::{airy, integrals, Scale, C64};

fn call(f: &str, a: &[f64]) -> (Vec<f64>, String) {
    match f {
        "integrals" => {
            let v = integrals(a[0]);
            let v = [v.ai, v.bi, v.ai_neg, v.bi_neg];
            (v.iter().map(|v| v.value).collect(), v.map(|v| format!("{:?}", v.status)).join(","))
        }
        "scaled" => {
            let v = airy(C64::new(a[0], a[1]), Scale::Exp).array();
            (v.iter().flat_map(|v| [v.value.re, v.value.im]).collect(), v.map(|v| format!("{:?}", v.status)).join(","))
        }
        _ => unreachable!("{f}"),
    }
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
