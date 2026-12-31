//! Fixed numbers for every public function and every field of its result, without check/. They come from an independent calculation with
//! 80 digits (tools/fixed.py): values, weights, matrices and Lebesgue functions from their definitions, error bounds from the formulas
//! of SPEC.md. The one published example is named at its test; what is an integer or a short fraction is known by hand.
#[path = "fixed/data.rs"]
mod data;
use data::*;
use int_barycentric::*;

type Z = [f64; 2];

pub struct Case {
    /// Number of the family, a, b.
    kind: Option<(u8, f64, f64)>,
    x: &'static [Z],
    s: &'static [usize],
    f: &'static [Z],
    at: &'static [Z],
    columns: usize,
    order: usize,
    /// Mantissa, exponent, error of the Hermite weight.
    weights: &'static [(Z, i64, f64)],
    matrix: &'static [Z],
    /// Value and bound.
    first: &'static [(Z, f64)],
    second: &'static [(Z, f64)],
    /// The lower bounds of the first and of the second form.
    lebesgue: &'static [[f64; 2]],
    suspect: usize,
    derivatives: &'static [(Z, f64)],
}

const U: f64 = 1.0 / 9007199254740992.0;
const ALL: u64 = u64::MAX;

trait Number: Scalar {
    fn of(z: Z) -> Self;
    fn z(self) -> Z;
}
impl Number for f64 {
    fn of(z: Z) -> f64 {
        assert_eq!(z[1], 0.0);
        z[0]
    }
    fn z(self) -> Z {
        [self, 0.0]
    }
}
impl Number for C64 {
    fn of(z: Z) -> C64 {
        C64::new(z[0], z[1])
    }
    fn z(self) -> Z {
        [self.re, self.im]
    }
}

fn all<T: Number>(z: &[Z]) -> Vec<T> {
    z.iter().map(|z| T::of(*z)).collect()
}
fn far(a: Z, b: Z) -> f64 {
    (a[0] - b[0]).hypot(a[1] - b[1])
}
fn size(a: Z) -> f64 {
    a[0].hypot(a[1])
}
fn stop() -> impl FnMut() -> bool {
    || false
}

/// Values within their bounds (the fixed numbers are rounded: one unit more), and the bounds as SPEC.md gives them.
fn compare<T: Number>(values: &[T], bounds: &[f64], want: &[(Z, f64)]) {
    assert_eq!((values.len(), bounds.len()), (want.len(), want.len()));
    for (i, ((v, b), (w, wb))) in values.iter().zip(bounds).zip(want).enumerate() {
        assert!(far(v.z(), *w) <= b + 2.0 * U * size(*w), "{i}: {v:?} {w:?} {b}");
        assert!((b - wb).abs() <= 1e-7 * wb, "bound {i}: {b:e} {wb:e}");
    }
}

fn nodes_of<T: Number>(c: &Case) -> Nodes<T> {
    Nodes::new(&all::<T>(c.x), ALL, &mut stop()).unwrap()
}

fn closed(c: &Case) -> Nodes<f64> {
    let (kind, a, b) = c.kind.unwrap();
    let family = [Family::ChebyshevFirst, Family::ChebyshevSecond, Family::Equispaced][kind as usize];
    Nodes::family(family, c.x.len(), a, b, ALL, &mut stop()).unwrap()
}

/// Everything there is for plain values.
fn lagrange<T: Number>(c: &Case, nodes: Nodes<T>) {
    let n = c.x.len();
    assert_eq!((nodes.len(), nodes.is_empty()), (n, false));
    for (x, want) in nodes.points().iter().zip(c.x) {
        assert!(far(x.z(), *want) <= 1e-30, "{x:?} {want:?}");
    }
    let (m, e) = nodes.scaled_weights();
    let w = nodes.weights(ALL, &mut stop()).unwrap();
    let top = c.weights.iter().map(|w| w.1).max().unwrap();
    assert_eq!((m.len(), e.len(), w.mantissas.len(), w.exponent), (n, n, n, top));
    for (j, (want, exponent, _)) in c.weights.iter().enumerate() {
        assert!(e[j] == *exponent && far(m[j].z(), *want) <= 2.1 * U * size(*want), "{:?} {want:?}", m[j]);
        let scale = 2f64.powi((exponent - top) as i32);
        assert_eq!(w.mantissas[j].z(), m[j].z().map(|v| v * scale));
    }
    let d = nodes.matrix(ALL, &mut stop()).unwrap();
    assert_eq!((d.n, d.entries.len()), (n, n * n));
    for (i, (row, want)) in d.entries.chunks(n).zip(c.matrix.chunks(n)).enumerate() {
        let sum: f64 = want.iter().map(|v| size(*v)).sum();
        for (j, (v, w)) in row.iter().zip(want).enumerate() {
            assert!(far(v.z(), *w) <= 2.1 * U * if i == j { sum } else { size(*w) }, "({i}, {j}): {v:?} {w:?}");
        }
    }
    let at = all::<T>(c.at);
    let best = nodes.lebesgue(&at, ALL, &mut stop()).unwrap();
    let most = c.lebesgue.iter().map(|l| l[0]).fold(0.0, f64::max);
    assert_eq!(best.point, c.lebesgue.iter().position(|l| l[0] == most).unwrap());
    assert!((best.at_least - most).abs() <= 5.0 * U * most, "{best:?} {most}");
    let f = all::<T>(c.f);
    let p = Lagrange::new(nodes, &f, c.columns, ALL, &mut stop()).unwrap();
    assert_eq!((p.columns(), p.nodes().len(), p.values() == &f[..]), (c.columns, n, true));
    for (k, (form, want)) in [(Form::First, c.first), (Form::Second, c.second)].into_iter().enumerate() {
        let e = p.evaluate(&at, form, ALL, &mut stop()).unwrap();
        assert_eq!((e.columns, e.suspect, e.lebesgue.len()), (c.columns, k * c.suspect, at.len()));
        compare(&e.values, &e.bounds, want);
        for (v, want) in e.lebesgue.iter().zip(c.lebesgue) {
            // the second form divides by a denominator that cancels as much as the function is large
            let units = if form == Form::First { 5.0 } else { 5.0 + 5.0 * want[1] };
            assert!((v - want[k]).abs() <= units * U * want[k], "{form:?} {v:?} {want:?}");
        }
    }
    let d = p.derivatives(&at, c.order, ALL, &mut stop()).unwrap();
    assert_eq!((d.order, d.columns), (c.order, c.columns));
    compare(&d.values, &d.bounds, c.derivatives);
}

#[test]
fn any_nodes() {
    for c in [REAL, EVEN, EVEN_AT_A_NODE, LOSS] {
        lagrange(&c, nodes_of::<f64>(&c));
    }
    for c in [PLANE, PLANE_EVEN] {
        lagrange(&c, nodes_of::<C64>(&c));
    }
}

/// The narrow intervals are 2^-44 wide: there the uncertainty of the nodes is a part of every bound that shows.
#[test]
fn closed_forms() {
    for c in [FIRST_KIND, SECOND_KIND, EVENLY, FIRST_KIND_NARROW, SECOND_KIND_NARROW, EVENLY_NARROW] {
        lagrange(&c, closed(&c));
    }
}

/// Built node by node, and with other values before.
#[test]
fn grown() {
    let grow = |c: &Case| {
        let (x, f, k) = (all::<f64>(c.x), all::<f64>(c.f), c.columns);
        let mut nodes = Nodes::new(&x[..1], ALL, &mut stop()).unwrap();
        x[1..].iter().for_each(|x| nodes.add(*x, ALL, &mut stop()).unwrap());
        lagrange(c, nodes);
        let mut p = Lagrange::new(Nodes::new(&x[..1], ALL, &mut stop()).unwrap(), &f[..k], k, ALL, &mut stop()).unwrap();
        x.iter().zip(f.chunks(k)).skip(1).for_each(|(x, row)| p.add_node(*x, row, ALL, &mut stop()).unwrap());
        let e = p.evaluate(&all::<f64>(c.at), Form::First, ALL, &mut stop()).unwrap();
        compare(&e.values, &e.bounds, c.first);
        // three columns of ones, then the values again
        p.replace_values(&vec![1.0; 3 * x.len()], 3, ALL, &mut stop()).unwrap();
        assert_eq!((p.columns(), p.values().len()), (3, 3 * x.len()));
        p.replace_values(&f, k, ALL, &mut stop()).unwrap();
        let e = p.evaluate(&all::<f64>(c.at), Form::Second, ALL, &mut stop()).unwrap();
        compare(&e.values, &e.bounds, c.second);
    };
    [REAL, EVEN, EVEN_AT_A_NODE, LOSS].iter().for_each(grow);
}

/// Where the second form's denominator is nearly lost, its own error raises the bound to about twice the size and lowers the Lebesgue
/// function's by a third. The denominator is found only to a part of that error, so the comparison is a rough one.
#[test]
fn nearly_lost() {
    let [at, value, bound, lebesgue] = NEARLY_LOST;
    let x = [0.0, 1.0, 2.0, 3.0, 4.0, 5.0];
    let p = Lagrange::new(Nodes::new(&x, ALL, &mut stop()).unwrap(), &[1.0, 0.0, 1.0, 0.0, 1.0, 1.0], 1, ALL, &mut stop()).unwrap();
    let e = p.evaluate(&[at], Form::Second, ALL, &mut stop()).unwrap();
    assert!((e.values[0] - value).abs() <= e.bounds[0] && e.suspect == 1, "{e:?}");
    assert!((e.bounds[0] / bound - 1.0).abs() < 0.2, "{e:?} {bound}");
    assert!((e.lebesgue[0] / lebesgue - 1.0).abs() < 0.1, "{e:?} {lebesgue}");
}

fn hermite<T: Number>(c: &Case) {
    let (x, f, at, k) = (all::<T>(c.x), all::<T>(c.f), all::<T>(c.at), c.columns);
    let whole = Hermite::new(&x, c.s, &f, k, ALL, &mut stop()).unwrap();
    let mut grown = Hermite::new(&x[..1], &c.s[..1], &f[..c.s[0] * k], k, ALL, &mut stop()).unwrap();
    let mut from = c.s[0] * k;
    for (x, s) in x.iter().zip(c.s).skip(1) {
        grown.add_node(*x, *s, &f[from..from + s * k], ALL, &mut stop()).unwrap();
        from += s * k;
    }
    let mut replaced = Hermite::new(&x, c.s, &vec![T::of([7.0, 0.0]); 3 * f.len()], 3 * k, ALL, &mut stop()).unwrap();
    replaced.replace_values(&f, k, ALL, &mut stop()).unwrap();
    for p in [whole, grown, replaced] {
        assert!(p.points() == &x[..] && p.values() == &f[..] && p.columns() == k);
        assert!((0..x.len()).all(|j| p.multiplicity(j) == Some(c.s[j])) && p.multiplicity(x.len()).is_none());
        let w = p.weights(ALL, &mut stop()).unwrap();
        assert_eq!((w.mantissas.len(), w.exponents.len(), w.errors.len()), (c.weights.len(), c.weights.len(), c.weights.len()));
        for (i, (m, e, error)) in c.weights.iter().enumerate() {
            assert!(w.exponents[i] == *e && far(w.mantissas[i].z(), *m) <= w.errors[i] + 2.0 * U * size(*m), "{i}: {w:?}");
            assert!((w.errors[i] - error).abs() <= 1e-7 * error, "{i}: {} {error}", w.errors[i]);
        }
        let d = p.derivatives(&at, c.order, ALL, &mut stop()).unwrap();
        assert_eq!((d.order, d.columns), (c.order, k));
        compare(&d.values, &d.bounds, c.derivatives);
    }
}

#[test]
fn confluent() {
    hermite::<f64>(&CONFLUENT);
    hermite::<f64>(&CONFLUENT_EVEN);
    hermite::<C64>(&CONFLUENT_PLANE);
    hermite::<C64>(&CONFLUENT_PLANE_EVEN);
}

/// The example in SciPy 1.18.1's documentation (BSD-3-Clause) of `KroghInterpolator.derivatives`: value 1, p' = 2 and p'' = 3 at 0. By hand:
/// p(2) = 1 + 2 * 2 + 3 / 2 * 4 = 11, p'(2) = 2 + 3 * 2 = 8.
#[test]
fn published() {
    let p = Hermite::new(&[0.0], &[3], &[1.0, 2.0, 3.0], 1, ALL, &mut stop()).unwrap();
    assert_eq!(p.derivatives(&[0.0, 2.0], 2, ALL, &mut stop()).unwrap().values, [1.0, 2.0, 3.0, 11.0, 8.0, 3.0]);
}

/// More than 1022 between the exponents: the common one is 1022 below the largest. More than 2044: refused, with both ends.
#[test]
fn far_apart() {
    let nodes = |n| Nodes::family(Family::Equispaced, n, 0.0, 1.0, ALL, &mut stop()).unwrap();
    let w = nodes(1500).weights(ALL, &mut stop()).unwrap();
    assert_eq!(w.exponent, EVENLY_1500.1 - 1022);
    assert!((2f64.powi(1022)..2f64.powi(1023)).contains(&w.mantissas[749].abs()));
    assert_eq!(nodes(2100).weights(ALL, &mut stop()), Err(Error::WeightRange { smallest: EVENLY_2100.0, largest: EVENLY_2100.1 }));
}

/// The limits, one step on either side of each, and complex arithmetic by hand.
#[test]
fn limits_and_numbers() {
    assert_eq!(MAX_FAMILY, 1048576);
    let p = Hermite::new(&[0.0], &[64], &[1.0; 64], 1, ALL, &mut stop()).unwrap();
    assert_eq!(p.derivatives(&[0.0], 64, ALL, &mut stop()).unwrap().values[63..], [1.0, 0.0]);
    assert_eq!(p.derivatives(&[0.0], 1000, ALL, &mut stop()).unwrap().values[63..], [&[1.0][..], &[0.0; 937]].concat());
    let family = |n| Nodes::family(Family::Equispaced, n, 0.0, 1.0, 100, &mut stop()).unwrap_err();
    // 8 bytes for each node are the first array
    assert_eq!((family(1048576), family(1048577)), (Error::MemoryLimit { needed: 8388608 }, Error::TooLarge));
    let (a, b) = (C64::new(1.0, 2.0), C64::new(3.0, -5.0));
    assert_eq!((a + b, a - b, a * b, -a), (C64::new(4.0, -3.0), C64::new(-2.0, 7.0), C64::new(13.0, 1.0), C64::new(-1.0, -2.0)));
    assert_eq!(Error::EqualNodes { first: 6, second: 7 }.to_string(), "nodes 6 and 7 are equal");
}
