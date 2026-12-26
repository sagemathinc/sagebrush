//! Errors that name the place, memory charged before it is taken, and questions to `cancel`.
mod common;
use common::*;
use int_barycentric::*;

fn no(x: &[f64]) -> Error {
    Nodes::new(x, ALL, &mut go()).unwrap_err()
}

#[test]
fn bad_nodes() {
    assert_eq!(no(&[]), Error::Empty);
    assert_eq!(no(&[1.0, 2.0, f64::NAN, f64::NAN]), Error::NotFinite { input: Input::Nodes, index: 2 });
    assert_eq!(no(&[1.0, f64::NEG_INFINITY]), Error::NotFinite { input: Input::Nodes, index: 1 });
    // the first node that is equal to an earlier one, and that one
    assert_eq!(no(&[5.0, 1.0, 2.0, 2.0, 1.0]), Error::EqualNodes { first: 2, second: 3 });
    assert_eq!(no(&[0.0, 3.0, -0.0]), Error::EqualNodes { first: 0, second: 2 });
    let far = 2 * 1024 + 7;
    let mut x: Vec<f64> = (0..5000).map(f64::from).collect();
    x[4000] = x[far];
    assert_eq!(no(&x), Error::EqualNodes { first: far, second: 4000 });
    x[4000] = f64::NAN;
    assert_eq!(no(&x), Error::NotFinite { input: Input::Nodes, index: 4000 });
    // no limit on their number: the next fault is found
    let mut x = vec![0.0; 1 << 22];
    x[(1 << 22) - 1] = f64::NAN;
    assert_eq!(no(&x), Error::NotFinite { input: Input::Nodes, index: (1 << 22) - 1 });
    let z = [C64::new(1.0, 0.0), C64::new(1.0, f64::NAN)];
    assert_eq!(Nodes::new(&z, ALL, &mut go()).unwrap_err(), Error::NotFinite { input: Input::Nodes, index: 1 });
}

#[test]
fn bad_values_and_points() {
    let n = nodes(&[0.0, 1.0, 2.0]);
    let new = |f: &[f64], c| Lagrange::new(n.clone(), f, c, ALL, &mut go()).unwrap_err();
    assert_eq!(new(&[], 0), Error::Empty);
    assert_eq!(new(&[1.0; 5], 2), Error::Length { input: Input::Values, expected: 6, got: 5 });
    assert_eq!(new(&[1.0, 1.0, f64::NAN], 1), Error::NotFinite { input: Input::Values, index: 2 });
    assert_eq!(new(&[1.0; 5], usize::MAX), Error::TooLarge);
    let mut p = lagrange(&[0.0, 1.0, 2.0], &[1.0, 2.0, 3.0], 1);
    let before = p.evaluate(&[0.3], Form::First, ALL, &mut go()).unwrap();
    for form in FORMS {
        assert_eq!(p.evaluate(&[0.0, f64::NAN], form, ALL, &mut go()), Err(Error::NotFinite { input: Input::Points, index: 1 }));
        assert!(p.evaluate(&[], form, ALL, &mut go()).unwrap().values.is_empty());
    }
    assert_eq!(p.derivatives(&[f64::INFINITY], 1, ALL, &mut go()), Err(Error::NotFinite { input: Input::Points, index: 0 }));
    assert_eq!(p.derivatives(&[0.0], 5000, ALL, &mut go()).unwrap().values.len(), 5001);
    assert_eq!(p.derivatives(&[0.0], usize::MAX - 1, ALL, &mut go()), Err(Error::TooLarge));
    assert_eq!(p.derivatives(&[0.0], usize::MAX, ALL, &mut go()), Err(Error::TooLarge));
    assert_eq!(p.nodes().lebesgue(&[1.0, f64::NAN], ALL, &mut go()), Err(Error::NotFinite { input: Input::Points, index: 1 }));
    // after an error everything is as it was
    assert_eq!(p.add_node(1.0, &[5.0], ALL, &mut go()), Err(Error::EqualNodes { first: 1, second: 3 }));
    assert_eq!(p.add_node(f64::NAN, &[5.0], ALL, &mut go()), Err(Error::NotFinite { input: Input::Nodes, index: 3 }));
    assert_eq!(p.add_node(9.0, &[], ALL, &mut go()), Err(Error::Length { input: Input::Values, expected: 1, got: 0 }));
    assert_eq!(p.replace_values(&[1.0], 1, ALL, &mut go()), Err(Error::Length { input: Input::Values, expected: 3, got: 1 }));
    assert_eq!((p.nodes().len(), p.values().len()), (3, 3));
    assert_eq!(p.evaluate(&[0.3], Form::First, ALL, &mut go()).unwrap(), before);
    // a value too large for plain arithmetic, added late
    p.add_node(3.0, &[1e300], ALL, &mut go()).unwrap();
    let at = [0.3, 3.0 + 1e-12];
    let after = p.evaluate(&at, Form::First, ALL, &mut go()).unwrap();
    assert_eq!(after, lagrange(&[0.0, 1.0, 2.0, 3.0], &[1.0, 2.0, 3.0, 1e300], 1).evaluate(&at, Form::First, ALL, &mut go()).unwrap());
    // in plain arithmetic 1e300 / 1e-12 would overflow on the way
    assert!((after.values[1] / 1e300 - 1.0).abs() < 1e-11);
}

#[test]
fn bad_hermite() {
    let new = |x: &[f64], s: &[usize], f: &[f64]| Hermite::new(x, s, f, 1, ALL, &mut go()).unwrap_err();
    assert_eq!(new(&[], &[], &[]), Error::Empty);
    assert_eq!(new(&[1.0], &[], &[]), Error::Length { input: Input::Multiplicities, expected: 1, got: 0 });
    assert_eq!(new(&[1.0, 2.0], &[1, 0], &[1.0]), Error::Multiplicity { node: 1 });
    assert_eq!(new(&[1.0, 1.0], &[1, 1], &[1.0, 2.0]), Error::EqualNodes { first: 0, second: 1 });
    assert_eq!(new(&[1.0, 2.0], &[2, 1], &[1.0, 2.0]), Error::Length { input: Input::Values, expected: 3, got: 2 });
    assert_eq!(new(&[1.0, 2.0], &[2, 1], &[1.0, f64::NAN, 2.0]), Error::NotFinite { input: Input::Values, index: 1 });
    // values are looked at before the O(N^2) work that finds equal nodes, and nodes before values
    assert_eq!(new(&[1.0, 1.0], &[1, 1], &[1.0, f64::NAN]), Error::NotFinite { input: Input::Values, index: 1 });
    assert_eq!(new(&[1.0, f64::NAN], &[1, 1], &[1.0, f64::NAN]), Error::NotFinite { input: Input::Nodes, index: 1 });
    assert_eq!(new(&[1.0, 2.0], &[usize::MAX, 1], &[]), Error::TooLarge);
    assert_eq!(new(&[1.0, 2.0], &[1 << 30, 1 << 30], &[]), Error::Length { input: Input::Values, expected: 1 << 31, got: 0 });
    let mut p = Hermite::new(&[0.0], &[64], &[1.0; 64], 1, ALL, &mut go()).unwrap();
    assert_eq!(p.add_node(0.0, 1, &[1.0], ALL, &mut go()), Err(Error::EqualNodes { first: 0, second: 1 }));
    assert_eq!(p.add_node(1.0, 0, &[], ALL, &mut go()), Err(Error::Multiplicity { node: 1 }));
    assert_eq!(p.add_node(1.0, usize::MAX, &[], ALL, &mut go()), Err(Error::TooLarge));
    assert_eq!(p.points().len(), 1);
}

type Call<'a> = (&'a str, Box<dyn Fn(u64, Cancel) -> Result<(), Error> + 'a>);

/// Every call that takes a limit, at a size where its work is known.
fn calls<'a>(x: &'a [f64], f: &'a [f64], at: &'a [f64], p: &'a Lagrange<f64>, h: &'a Hermite<f64>, s: &'a [usize], hf: &'a [f64]) -> Vec<Call<'a>> {
    vec![
        ("nodes", Box::new(|b, c| Nodes::new(x, b, c).map(drop))),
        ("family", Box::new(|b, c| Nodes::family(Family::Equispaced, x.len(), 0.0, 1.0, b, c).map(drop))),
        ("chebyshev", Box::new(|b, c| Nodes::family(Family::ChebyshevFirst, x.len(), 0.0, 1.0, b, c).map(drop))),
        ("add", Box::new(|b, c| p.nodes().clone().add(0.33371, b, c))),
        ("weights", Box::new(|b, c| p.nodes().weights(b, c).map(drop))),
        ("matrix", Box::new(|b, c| p.nodes().matrix(b, c).map(drop))),
        ("closed matrix", Box::new(|b, c| Nodes::family(Family::ChebyshevFirst, x.len(), 0.0, 1.0, ALL, &mut || false)?.matrix(b, c).map(drop))),
        ("lebesgue", Box::new(|b, c| p.nodes().lebesgue(at, b, c).map(drop))),
        ("values", Box::new(|b, c| p.clone().replace_values(f, 1, b, c))),
        ("add_node", Box::new(|b, c| p.clone().add_node(0.33371, &[1.0], b, c))),
        ("first", Box::new(|b, c| p.evaluate(at, Form::First, b, c).map(drop))),
        ("second", Box::new(|b, c| p.evaluate(at, Form::Second, b, c).map(drop))),
        ("derivatives", Box::new(|b, c| p.derivatives(at, 2, b, c).map(drop))),
        ("hermite", Box::new(|b, c| Hermite::new(x, s, hf, 1, b, c).map(drop))),
        ("hermite values", Box::new(|b, c| h.clone().replace_values(hf, 1, b, c))),
        ("hermite node", Box::new(|b, c| h.clone().add_node(0.33371, 2, &[1.0, 2.0], b, c))),
        ("hermite weights", Box::new(|b, c| h.weights(b, c).map(drop))),
        ("save", Box::new(|b, c| p.nodes().save(b, c).map(drop))),
        ("restore", Box::new(|b, c| Nodes::restore(x, &p.nodes().save(ALL, &mut || false)?, b, c).map(drop))),
        ("hermite save", Box::new(|b, c| h.save(b, c).map(drop))),
        ("hermite restore", Box::new(|b, c| Hermite::restore(x, s, hf, 1, &h.save(ALL, &mut || false)?, b, c).map(drop))),
        ("hermite derivatives", Box::new(|b, c| h.derivatives(at, 1, b, c).map(drop))),
    ]
}

fn with_calls(n: usize, points: usize, test: impl Fn(&str, &dyn Fn(u64, Cancel) -> Result<(), Error>)) {
    // (equispaced, the matrix of 900 nodes would overflow)
    let x = family(Family::ChebyshevSecond, n, 0.0, 1.0).points().to_vec();
    let f: Vec<f64> = (0..n).map(|j| (j % 5) as f64).collect();
    let s: Vec<usize> = (0..n).map(|j| 1 + j % 3).collect();
    let hf: Vec<f64> = (0..s.iter().sum()).map(|j: usize| (j % 7) as f64).collect();
    let at: Vec<f64> = (0..points).map(|i| i as f64 / 50.0 + 0.003).collect();
    let (p, h) = (lagrange(&x, &f, 1), Hermite::new(&x, &s, &hf, 1, ALL, &mut go()).unwrap());
    for (name, call) in calls(&x, &f, &at, &p, &h, &s, &hf) {
        test(name, &call);
    }
}

/// The least limit that is enough: one byte less is refused, and the figure is what the arrays take.
#[test]
fn memory() {
    let n = 100u64;
    let rows = 199u64;
    with_calls(n as usize, 10, |name, call| {
        let mut limit = 0;
        let mut turns = 0;
        while let Err(e) = call(limit, &mut go()) {
            let Error::MemoryLimit { needed } = e else { panic!("{name} {e}") };
            assert!(needed > limit);
            // one byte less than the next array needs
            assert!(matches!(call(needed - 1, &mut go()), Err(Error::MemoryLimit { needed: again }) if again == needed), "{name}");
            limit = needed;
            turns += 1;
        }
        // f64 8 bytes, i64 8, Big 24, Mag 16, a pair 40
        let nodes = 8 + 24 + 8 + 8 + 8;
        let arrays = match name {
            "nodes" => n * nodes,
            "family" | "chebyshev" => n * (nodes + 8),
            "add" => (n + 1) * nodes,
            "weights" | "values" => n * 8,
            "matrix" => n * n * 8,
            // and a table of n + 1 sines
            "closed matrix" => n * n * 8 + (n + 1) * 16,
            "lebesgue" => n * 16,
            "add_node" => (n + 1) * (nodes + 8),
            "first" | "second" => n * 16 + 10 * 24,
            "derivatives" => (n + 1) * 8 + n * (24 + 16 + 24) + 10 * 3 * 16 + 2 * 3 * 16 + n * 40 + 3 * 3 * 40 + 2 * n * 40 + 2 * 40 + 3 * 24,
            // and a node's rows, at most 3
            "hermite" => n * nodes + (n + 1) * 8 + rows * (8 + 24 + 24 + 16) + 3 * 40,
            "hermite values" => rows * 32,
            "save" => n * 24,
            "restore" => n * nodes,
            "hermite save" => (n + rows) * 24 + rows * 16,
            "hermite restore" => n * nodes + (n + 1) * 8 + rows * (8 + 24 + 24 + 16),
            "hermite node" => (n + 1) * nodes + (n + 2) * 8 + (rows + 2) * (8 + 24 + 24 + 16) + 3 * 40,
            "hermite weights" => rows * 24,
            "hermite derivatives" => 10 * 2 * 16 + 2 * 2 * 16 + n * 40 + 3 * 2 * 40 + 2 * rows * 40 + 2 * 3 * 40 + 2 * 24,
            _ => panic!("{name}"),
        };
        assert_eq!(limit, arrays, "{name}");
        assert!(turns > 0);
    });
}

/// The number of questions against the work, counted here by hand: at least one for each 4096 steps, and a stop at each of them.
#[test]
fn questions() {
    let n = 900usize;
    let rows = 900 * 2;
    with_calls(n, 10, |name, call| {
        let mut asked = 0usize;
        call(ALL, &mut || {
            asked += 1;
            false
        })
        .unwrap();
        // steps: node pairs, matrix entries, or nodes times points
        let steps = match name {
            "nodes" => n * n / 2,
            "family" | "chebyshev" | "add" | "add_node" | "weights" | "values" | "save" | "restore" => n,
            "matrix" | "closed matrix" => n * n,
            "lebesgue" => 10 * 3 * n,
            // the quotients, two sums, and for the first form the product
            "first" => 10 * 4 * n,
            "second" => 10 * 3 * n,
            // for each point one search, l and the sum, three coefficients each
            "derivatives" => 10 * 7 * n,
            // node pairs, and each pair of rows
            "hermite" => n * n / 2 + rows * (rows - 3),
            "hermite values" | "hermite weights" | "hermite save" | "hermite restore" => rows,
            "hermite node" => 2 * rows,
            "hermite derivatives" => 10 * (n + 2 * 2 * rows),
            _ => panic!("{name}"),
        };
        assert!(asked > steps / 4096, "{name}: {asked} questions for {steps} steps");
        assert!(asked < 40 + steps / 200, "{name}: {asked} questions for {steps} steps");
        for stop in [1, 2, asked / 2, asked] {
            let mut left = stop.clamp(1, asked);
            let r = call(ALL, &mut || {
                left -= 1;
                left == 0
            });
            assert_eq!((r, left), (Err(Error::Cancelled), 0), "{name}");
        }
    });
}

/// 64 rows at each node and 64 coefficients: 2 * 4096 steps for each node and point, in l and in the sum.
#[test]
fn questions_with_many_rows() {
    let x: Vec<f64> = (0..20).map(|j| j as f64 / 10.0).collect();
    let p = Hermite::new(&x, &[64; 20], &[1.0; 1280], 1, ALL, &mut go()).unwrap();
    let mut asked = 0;
    p.derivatives(&[0.7123; 10], 63, ALL, &mut || {
        asked += 1;
        false
    })
    .unwrap();
    assert!(asked >= 10 * 20 * 2, "{asked}");
}

/// Two nodes with 64 rows each, a point at one of them after the other, order 0: every time the other node's data are moved, 64 * 64
/// steps for each column (half of them shift the polynomial, half multiply by the weights), much more than all the rest.
#[test]
fn questions_while_data_are_moved() {
    let (columns, points) = (50, 8);
    let p = Hermite::new(&[0.0, 1.0], &[64, 64], &vec![1.0; 128 * columns], columns, ALL, &mut go()).unwrap();
    let mut asked = 0;
    p.derivatives(&(0..points).map(|i| (i % 2) as f64).collect::<Vec<_>>(), 0, ALL, &mut || {
        asked += 1;
        false
    })
    .unwrap();
    assert!(asked * 4096 >= points * columns * 64 * 64, "{asked}");
}

/// One node with 64 rows, on it: for every point and column 64 * 63 / 2 steps shift the Taylor polynomial, and as many collect the
/// coefficients.
#[test]
fn questions_at_one_node() {
    let (columns, points) = (300, 5);
    let p = Hermite::new(&[1.0], &[64], &vec![1.0; 64 * columns], columns, ALL, &mut go()).unwrap();
    let mut asked = 0;
    p.derivatives(&vec![1.0; points], 63, ALL, &mut || {
        asked += 1;
        false
    })
    .unwrap();
    assert!(asked * 4096 >= points * columns * 2 * 2016, "{asked}");
}

/// Many rows at one node: a question for every pass over them, not one for all the work at once.
#[test]
fn questions_with_thousands_of_rows() {
    let s = 3000;
    let p = Hermite::new(&[0.0, 1.0], &[s, s], &vec![0.0; 2 * s], 1, ALL, &mut go()).unwrap();
    let (mut last, mut longest) = (std::time::Instant::now(), 0.0f64);
    let start = last;
    let r = p.derivatives(&[0.25], 2 * s, ALL, &mut || {
        longest = longest.max(last.elapsed().as_secs_f64());
        last = std::time::Instant::now();
        false
    });
    assert!(r.unwrap().values.iter().all(|v| *v == 0.0));
    let all = start.elapsed().as_secs_f64();
    assert!(longest < all / 20.0, "{longest} of {all}");
}

#[test]
fn messages() {
    let all = [
        Error::Empty, Error::TooLarge, Error::Length { input: Input::Values, expected: 3, got: 4 }, Error::NotFinite { input: Input::Points, index: 5 },
        Error::EqualNodes { first: 6, second: 7 }, Error::Multiplicity { node: 8 }, Error::Interval, Error::ClosedForm,
        Error::WeightRange { smallest: -9, largest: 10 }, Error::MatrixRange { row: 11, column: 12 }, Error::MemoryLimit { needed: 13 }, Error::Allocation, Error::Cancelled,
    ];
    let said: Vec<String> = all.iter().map(|e| e.to_string()).collect();
    for (i, w) in [(2, "3"), (2, "4"), (3, "Points"), (3, "5"), (4, "6"), (4, "7"), (5, "8"), (8, "-9"), (8, "10"), (9, "11"), (9, "12"), (10, "13")] {
        assert!(said[i].contains(w));
    }
}
