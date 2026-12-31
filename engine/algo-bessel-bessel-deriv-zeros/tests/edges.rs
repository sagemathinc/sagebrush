//! Arguments at the edges, each of which showed a fault that was planted in `src` and that the other tests let pass.
//! Each value within its stated `error`, and that `error` itself between a quarter and 1.25 times what it was
//! when these rows were made: it is an estimate, and should neither vanish nor grow.
//! The values are mpmath's at 40 to 900 digits, or follow from the definition (at 0, infinity and NaN); none was taken from this crate.
use spf_bessel_deriv_zeros::{derivative, hankel_derivative, riccati, scipy, spherical, zero, Function, Kind};

/// The values, each with its `error`; for a zero x, lo and hi
fn call(f: &str, a: &[f64]) -> (Vec<f64>, String) {
    let v = match f {
        "J" | "Y" => vec![derivative(if f == "J" { Kind::J } else { Kind::Y }, a[0], a[1], a[2] as usize)],
        "sphJ" => vec![spherical(Kind::J, a[0] as u64, a[1], a[2] == 1.0)],
        "h2" => {
            let v = hankel_derivative(true, a[0], a[1], a[2] as usize);
            vec![v.re, v.im]
        }
        "riccatiS" | "riccatiC" => {
            let (v, d) = riccati(f == "riccatiC", a[0] as usize, a[1], &|| false).unwrap();
            vec![v[v.len() - 1], d[d.len() - 1]]
        }
        "scipy.riccati_jn" => {
            let (v, d) = scipy::riccati_jn(a[0] as i64, a[1], &|| false).unwrap();
            return ([v, d].concat(), String::new());
        }
        "zY" | "zDJ" => {
            let z = zero(if f == "zY" { Function::Y } else { Function::DJ }, a[0], a[1] as u64).unwrap();
            return (vec![z.x, z.lo, z.hi], "Ok".into());
        }
        _ => unreachable!("{f}"),
    };
    (v.iter().flat_map(|v| [v.value, v.error]).collect(), v.iter().map(|v| format!("{:?}", v.status)).collect::<Vec<_>>().join(","))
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
