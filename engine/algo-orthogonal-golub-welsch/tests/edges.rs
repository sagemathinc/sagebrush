//! Arguments at the edges, each of which showed a fault that was planted in `src` and that the other tests let pass.
//! Nodes within 0.51 units in the last place, weights within 5.6.
//! The values are mpmath's at 40 to 900 digits, or follow from the definition (at 0, infinity and NaN); none was taken from this crate.
use quad_golub_welsch::{rule, rule_from_recurrence, Ends, Mass, Weight};

/// The nodes, what rounding took from them, the weights, their logarithms, the total mass and its logarithm
fn call(f: &str, a: &[f64]) -> (Vec<f64>, String) {
    let n = a[0] as usize;
    let ends = match a[1] as i32 {
        0 => Ends::Free,
        1 => Ends::One(a[2]),
        _ => Ends::Two(a[2], a[3]),
    };
    let (s, t) = (a[4], a[5]);
    let w = match f {
        "jacobi" => Weight::Jacobi { s, t },
        _ => Weight::MeixnerPollaczek { lambda: s, phi: t },
    };
    let r = if f == "recurrence" {
        rule_from_recurrence(&a[6..6 + n], &a[6 + n..], ends, Mass::Own, &mut || false)
    } else {
        rule(&w, n, ends, Mass::Own, &mut || false)
    };
    match r {
        Ok(r) => ([r.nodes, r.node_tails, r.weights, r.log_weights, vec![r.mass, r.log_mass]].concat(), "Ok".into()),
        Err(e) => (vec![], format!("{e:?}")),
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
