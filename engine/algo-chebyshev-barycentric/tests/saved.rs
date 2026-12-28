//! Objects made again from what `save` gave: the same bits everywhere, and arrays that don't fit are refused.
mod common;
use common::*;
use int_barycentric::*;

fn saved_of<T: Number>(x: &[T]) -> Vec<f64> {
    if x.is_empty() { Vec::new() } else { Nodes::new(x, ALL, &mut go()).unwrap().save(ALL, &mut go()).unwrap() }
}

fn same<T: Number>(seed: u64) {
    let r = &mut Rng(seed);
    for n in [1, 2, 7, 40, 1100] {
        let x: Vec<T> = (0..n).map(|_| T::random(r).scaled(if n == 7 { 1e-200 } else { 1.0 })).collect();
        let at: Vec<T> = (0..5).map(|_| T::random(r)).chain([x[0]]).collect();
        let f: Vec<T> = (0..2 * n).map(|_| T::random(r)).collect();
        let nodes = Nodes::new(&x, ALL, &mut go()).unwrap();
        let saved = nodes.save(ALL, &mut go()).unwrap();
        let mut again = Nodes::restore(&x, &saved, ALL, &mut go()).unwrap();
        assert_eq!(again.scaled_weights(), nodes.scaled_weights());
        let (p, q) = (Lagrange::new(nodes.clone(), &f, 2, ALL, &mut go()).unwrap(), Lagrange::new(again.clone(), &f, 2, ALL, &mut go()).unwrap());
        for form in [Form::First, Form::Second] {
            assert_eq!(p.evaluate(&at, form, ALL, &mut go()).unwrap(), q.evaluate(&at, form, ALL, &mut go()).unwrap());
        }
        assert_eq!(p.derivatives(&at, 3, ALL, &mut go()).unwrap(), q.derivatives(&at, 3, ALL, &mut go()).unwrap());
        // it grows as the first one does
        let (mut nodes, new) = (nodes, T::from_real(3.0));
        nodes.add(new, ALL, &mut go()).unwrap();
        again.add(new, ALL, &mut go()).unwrap();
        assert_eq!(again.save(ALL, &mut go()).unwrap(), nodes.save(ALL, &mut go()).unwrap());
        // the first nodes' numbers and more nodes
        for part in [0, 1, n / 2] {
            let first = saved_of(&x[..part]);
            assert_eq!(Nodes::restore(&x, &first, ALL, &mut go()).unwrap().save(ALL, &mut go()).unwrap(), saved);
        }
        if n > 100 {
            continue;
        }
        let s: Vec<usize> = (0..n).map(|j| 1 + j % 4).collect();
        let f: Vec<T> = (0..s.iter().sum()).map(|_| T::random(r)).collect();
        let p = Hermite::new(&x, &s, &f, 1, ALL, &mut go()).unwrap();
        let saved = p.save(ALL, &mut go()).unwrap();
        let q = Hermite::restore(&x, &s, &f, 1, &saved, ALL, &mut go()).unwrap();
        assert_eq!(p.derivatives(&at, 4, ALL, &mut go()).unwrap(), q.derivatives(&at, 4, ALL, &mut go()).unwrap());
        assert_eq!(p.weights(ALL, &mut go()).unwrap(), q.weights(ALL, &mut go()).unwrap());
    }
}

#[test]
fn bit_for_bit() {
    same::<f64>(1);
    same::<C64>(2);
}

#[test]
fn what_does_not_fit() {
    let saved = Nodes::new(&[0.0, 1.0], ALL, &mut go()).unwrap().save(ALL, &mut go()).unwrap();
    let bad = |x: &[f64], saved: &[f64]| Nodes::restore(x, saved, ALL, &mut go()).unwrap_err();
    assert_eq!(bad(&[], &[]), Error::Empty);
    assert_eq!(bad(&[0.0], &saved), Error::Length { input: Input::Saved, expected: 3, got: 6 });
    assert_eq!(bad(&[0.0, 1.0], &saved[..4]), Error::Length { input: Input::Saved, expected: 6, got: 4 });
    assert_eq!(bad(&[0.0, 1.0, 1.0], &saved), Error::EqualNodes { first: 1, second: 2 });
    assert_eq!(bad(&[0.0, 1.0], &[0.0; 6]), Error::NotFinite { input: Input::Saved, index: 0 });
    assert_eq!(bad(&[0.0, 1.0], &[1.0, 0.0, f64::NAN, 1.0, 0.0, 0.0]), Error::NotFinite { input: Input::Saved, index: 2 });
    let h = Hermite::restore(&[0.0, 1.0], &[1, 1], &[1.0, 2.0], 1, &saved, ALL, &mut go());
    assert_eq!(h.unwrap_err(), Error::Length { input: Input::Saved, expected: 16, got: 6 });
    let closed = Nodes::family(Family::Equispaced, 3, 0.0, 1.0, ALL, &mut go()).unwrap();
    assert_eq!(closed.save(ALL, &mut go()), Err(Error::ClosedForm));
}

/// More rows at a node, and higher derivatives, than a table of fixed size held once: x^99 / 99! at 0, its Taylor polynomial at 2.
#[test]
fn a_hundred_rows_at_a_node() {
    let mut f = vec![0.0; 100];
    f[99] = 1.0;
    let p = Hermite::new(&[0.0], &[100], &f, 1, ALL, &mut go()).unwrap();
    let d = p.derivatives(&[2.0], 120, ALL, &mut go()).unwrap();
    let mut exact = 1.0f64;
    for k in 0..=120usize {
        // the k-th derivative is x^(99 - k) / (99 - k)!
        let k = 120 - k;
        if k > 99 {
            assert_eq!(d.values[k], 0.0);
            continue;
        }
        if k < 99 {
            exact *= 2.0 / (99 - k) as f64;
        }
        assert!((d.values[k] / exact - 1.0).abs() < 1e-13, "{k}");
    }
}
