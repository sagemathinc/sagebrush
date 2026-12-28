//! The line protocol of the tests: one call per line, one line of results. The same protocol is in tests/drive.py.
//! A number is `x` and the 16 hex digits of the double, or a decimal. Lists are preceded by their length.

use bspline::{Band, Error, Knots, Outside, SymBand};
use std::str::SplitWhitespace;

pub fn number(s: &str) -> f64 {
    match s.strip_prefix('x') {
        Some(h) => f64::from_bits(u64::from_str_radix(h, 16).expect("hex")),
        None => s.parse().expect("number"),
    }
}

fn int(it: &mut SplitWhitespace) -> usize {
    it.next().expect("token").parse().expect("integer")
}

fn list(it: &mut SplitWhitespace) -> Vec<f64> {
    (0..int(it)).map(|_| number(it.next().expect("token"))).collect()
}

fn ints(it: &mut SplitWhitespace) -> Vec<usize> {
    (0..int(it)).map(|_| int(it)).collect()
}

fn call(line: &str) -> Result<(Vec<usize>, Vec<f64>), Error> {
    let it = &mut line.split_whitespace();
    let go = &mut || false;
    let op = it.next().expect("op");
    match op {
        "B" | "A" => {
            let (k, m, ex, t) = (int(it), int(it), int(it) != 0, list(it));
            let x = number(it.next().expect("x"));
            let kn = Knots::new(&t, k)?;
            let (o, v) = if op == "B" { kn.basis(x, m, ex)? } else { kn.basis_all(x, m, ex)? };
            Ok((vec![o], v))
        }
        "D" => {
            let (k, m) = (int(it), int(it));
            let outside = match it.next() {
                Some("Error") => Outside::Error,
                Some("Extrapolate") => Outside::Extrapolate,
                Some("Nan") => Outside::Nan,
                _ => Outside::Zero,
            };
            let (t, x) = (list(it), list(it));
            let d = Knots::new(&t, k)?.design(&x, m, outside, go)?;
            Ok((d.offset, d.data))
        }
        "C" => {
            let (k, t, x) = (int(it), list(it), list(it));
            let (l, r) = (ints(it), ints(it));
            Ok((vec![], Knots::new(&t, k)?.collocation(&x, &l, &r, go)?.storage().to_vec()))
        }
        "I" => {
            let (k, t, x) = (int(it), list(it), list(it));
            let (l, r, nrhs, b) = (ints(it), ints(it), int(it), list(it));
            Ok((vec![], Knots::new(&t, k)?.collocation(&x, &l, &r, go)?.factor(go)?.solve(&b, nrhs, go)?))
        }
        "G" => {
            let (k, m, t) = (int(it), int(it), list(it));
            Ok((vec![], Knots::new(&t, k)?.gram(m, go)?.storage().to_vec()))
        }
        "N" => {
            let (k, t, x, w) = (int(it), list(it), list(it), list(it));
            let d = Knots::new(&t, k)?.design(&x, 0, Outside::Error, go)?;
            Ok((vec![], d.normal(Some(&w), go)?.storage().to_vec()))
        }
        "L" => {
            let (n, kl, ku, ab, nrhs, b) = (int(it), int(it), int(it), list(it), int(it), list(it));
            Ok((vec![], Band::new(n, kl, ku, ab)?.factor(go)?.solve(&b, nrhs, go)?))
        }
        "S" => {
            let (n, kd, ab, nrhs, b) = (int(it), int(it), list(it), int(it), list(it));
            Ok((vec![], SymBand::new(n, kd, ab)?.cholesky(go)?.solve(&b, nrhs, go)?))
        }
        _ => panic!("unknown op {op}"),
    }
}

pub fn answer(line: &str) -> String {
    match call(line) {
        Err(e) => {
            let (name, i) = e.parts();
            format!("ERR {name} {i}")
        }
        Ok((o, v)) => {
            let mut out: Vec<String> = o.iter().map(|o| o.to_string()).collect();
            out.extend(v.iter().map(|v| format!("x{:016x}", v.to_bits())));
            out.join(" ")
        }
    }
}
