//! Fixed numbers, tests/fixed.txt, written by check/gen_fixed.py: none of them comes from this crate.
mod integrands;
use integrands::run;

fn d(s: &str) -> f64 {
    f64::from_bits(u64::from_str_radix(s, 16).unwrap())
}

fn ds(s: &str) -> Vec<f64> {
    s.split(',').filter(|v| !v.is_empty()).map(d).collect()
}

fn lines(kind: &str) -> Vec<(String, Vec<String>)> {
    let v: Vec<_> = include_str!("fixed.txt")
        .lines()
        .filter_map(|l| l.strip_prefix(kind))
        .map(|l| {
            let mut t = l.split('|').map(String::from);
            (t.next().unwrap(), t.collect())
        })
        .collect();
    assert!(!v.is_empty());
    v
}

fn close(x: &[f64], y: &[f64], tol: impl Fn(usize) -> f64, what: &str) {
    assert_eq!(x.len(), y.len(), "{what}");
    for (i, (u, v)) in x.iter().zip(y).enumerate() {
        assert!(u == v || (u - v).abs() <= tol(i), "{what}: number {i} is {u:e}, not {v:e}");
    }
}

/// In 60 digits, by check/rules.py.
#[test]
fn moments() {
    for (call, want) in lines("M ") {
        let p = d(call.split(' ').nth(4).unwrap());
        // near 2 the third moment cancels; for p from about 11 to 24 the recurrence runs forwards a little beyond p
        let tol = if p < 2.1 { 5e-15 } else if p > 11.0 && p <= 24.0 { 2e-14 } else { 2e-15 };
        close(&ds(&run(&call)), &ds(&want[0]), |_| tol, &format!("p = {p}"));
    }
    for (call, want) in lines("G ") {
        let r = run(&call);
        for (r, want) in r.split(' ').zip(&want) {
            let want = ds(want);
            close(&ds(r), &want, |_| 3e-15 * want[0].abs(), &call);
        }
    }
}

/// Entries of rlist and elist in 60 digits, by check/rules.py.
#[test]
fn rules() {
    for (call, want) in lines("R ") {
        let r = run(&call);
        let t: Vec<&str> = r.split(' ').collect();
        let size = ds(&want[2]);
        // the rounding errors of the nodes count relative to a weight with a large exponent
        let w: Vec<f64> = call.split(' ').skip(5).take(2).map(d).collect();
        let more = if call.starts_with('s') { (w[0].max(w[1]) / 100.0).max(1.0) } else { 1.0 };
        close(&ds(t[8]), &ds(&want[0]), |i| 2e-13 * more * size[i], &call);
        // the power 3/2 of a small difference of Kronrod's and Gauss's sum is less accurate
        let e = ds(&want[1]);
        close(&ds(t[9]), &e, |i| if call.starts_with('c') || e[i] < 1e-10 * size[i] { 1e-13 * more * size[i] + 1e-9 * e[i] } else { 1e-13 * more * size[i] + 1e-6 * e[i] }, &call);
    }
}

/// Closed forms in 60 digits, by check/known.py.
#[test]
fn known_values() {
    for (call, want) in lines("K ") {
        let t: Vec<&str> = call.split(' ').collect();
        let want = d(&want[0]);
        let r = run(&call);
        let v = ds(r.split(' ').next().unwrap());
        assert_eq!(r.split(' ').nth(2), Some("0"), "{call}");
        assert!((v[0] - want).abs() <= f64::max(d(t[9]), d(t[10]) * want.abs()) + 1e-14 * want.abs(), "{call}: {} {want}", v[0]);
    }
}

/// The cycles of `qawf` below omega = 1, whose first one is cut into pieces: length, integrals, errors, statuses and calls of
/// f, from SciPy 1.18.1's QAWO called for each piece.
#[test]
fn long_cycles() {
    for (call, want) in lines("C ") {
        let r = run(&call);
        let (r, w): (Vec<&str>, Vec<&str>) = (r.split(' ').collect(), want[0].split(' ').collect());
        let size: f64 = ds(w[1]).iter().map(|v| v.abs()).sum();
        close(&ds(r[5]), &ds(w[0]), |_| 1e-15 * d(w[0]), &call);
        close(&ds(r[6]), &ds(w[1]), |_| 1e-14 * size, &call);
        let e = ds(w[2]);
        close(&ds(r[7]), &e, |k| 1e-14 * size + 1e-9 * e[k], &call);
        assert_eq!((r[8], r[1]), (w[3], w[4]), "{call}");
    }
}

/// Every field, from SciPy 1.18.1. The weights of QAWC and QAWS use our own log and pow: there every bit must agree on
/// every platform. cos and sin are the platform's: the last digits may differ.
#[test]
fn scipy() {
    for (call, want) in lines("S ") {
        let (r, want) = (run(&call), &want[0]);
        let exact = call.starts_with(['c', 's']);
        let (r, w): (Vec<&str>, Vec<&str>) = (r.split(' ').collect(), want.split(' ').collect());
        assert_eq!(r.len(), w.len(), "{call}");
        // the fields that hold doubles, and that of the values, whose size counts
        let (doubles, values): (&[usize], usize) = if call.starts_with(['f', 'F']) { (&[0, 5, 6, 7], 6) } else { (&[0, 6, 7, 8, 9], 8) };
        let size: f64 = ds(w[values]).iter().map(|v| v.abs()).sum();
        for i in 0..w.len() {
            if doubles.contains(&i) && !exact {
                let y = ds(w[i]);
                close(&ds(r[i]), &y, |k| 1e-14 * size + 1e-9 * y[k].abs(), &call);
            } else if i == 10 {
                assert!(r[i].starts_with(w[i]), "{call}: iord {} {}", r[i], w[i]);
            } else {
                assert_eq!(r[i], w[i], "{call}: field {i}");
            }
        }
    }
}
