// SPDX-License-Identifier: MIT OR Apache-2.0
//! Every function and every output field against fixed values: the doubles nearest to the values of check/reference.py
//! (another method, 40 digits), written by check/make_table.py. The claim is the nearest double, so equality is asked.
use spf_spheroidal::*;

type F = fn(i64, i64, f64, f64) -> Result<Value, Error>;
type Cv = fn(i64, i64, f64, f64, f64) -> Result<Value, Error>;

#[test]
fn table() {
    let (mut mode, mut lines, mut seqs) = (None, 0, 0);
    for line in include_str!("reference.txt").lines().filter(|l| !l.starts_with('#')) {
        let w: Vec<&str> = line.split_whitespace().collect();
        if w[0] == "seq" {
            let (m, c) = (w[2].parse().unwrap(), w[3].parse().unwrap());
            let want: Vec<f64> = w[4..].iter().map(|s| s.parse().unwrap()).collect();
            let n = m + want.len() as i64 - 1;
            assert_eq!(if w[1] == "o" { obl_cv_seq(m, n, c) } else { pro_cv_seq(m, n, c) }, Ok(want), "{line}");
            seqs += 1;
            continue;
        }
        let v: Vec<f64> = w[if w[0] == "mode" { 4 } else { 1 }..].iter().map(|s| s.parse().unwrap()).collect();
        lines += 1;
        if w[0] == "mode" {
            let (o, m, n, c) = (w[1] == "o", w[2].parse().unwrap(), w[3].parse().unwrap(), v[0]);
            let kind = if o { Kind::Oblate } else { Kind::Prolate };
            let mut s = Spheroidal::new(kind, m, n, c).unwrap();
            assert_eq!(s.characteristic_value(), Ok(v[1]), "{line}");
            assert_eq!(if o { obl_cv(m, n, c) } else { pro_cv(m, n, c) }, Ok(v[1]), "{line}");
            if n <= 12 {
                let seq = if o { obl_cv_seq(m, n, c) } else { pro_cv_seq(m, n, c) }.unwrap();
                assert_eq!((seq.len() as i64, seq.last()), (n - m + 1, Some(&v[1])), "{line}");
            }
            mode = Some((o, m, n, c, v[1], s));
            continue;
        }
        let (o, m, n, c, cv, s) = mode.as_mut().unwrap();
        let (o, m, n, c, cv) = (*o, *m, *n, *c, *cv);
        let check = |i: usize, kept: Result<Value, Error>, f: F, g: Cv| {
            let want = Ok(Value { value: v[i], derivative: v[i + 1] });
            assert_eq!(kept, want, "{o} {m} {n} {c} {cv}: {line}");
            // single calls start afresh: every third line
            if lines % 3 == 0 {
                assert_eq!(f(m, n, c, v[0]), want, "{line}");
                assert_eq!(g(m, n, c, cv, v[0]), want, "{line}");
            }
        };
        match (w[0], o) {
            ("ang", false) => check(1, s.angular(v[0]), pro_ang1, pro_ang1_cv),
            ("ang", true) => check(1, s.angular(v[0]), obl_ang1, obl_ang1_cv),
            (_, false) => {
                check(1, s.radial1(v[0]), pro_rad1, pro_rad1_cv);
                check(3, s.radial2(v[0]), pro_rad2, pro_rad2_cv);
            }
            (_, true) => {
                check(1, s.radial1(v[0]), obl_rad1, obl_rad1_cv);
                check(3, s.radial2(v[0]), obl_rad2, obl_rad2_cv);
            }
        }
    }
    assert!(lines > 900 && seqs == 4);
}
