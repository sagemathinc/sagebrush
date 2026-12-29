//! Cancelling: at every call of the check, and often enough.
mod common;
use common::*;
use la_subspace::{polar, principal_angles, How, PolarSide, Span, SvdError, C64};
use std::cell::Cell;

/// Cancelled at the k-th call, for k up to the last one: always `Cancelled`, at once.
#[test]
fn cancelled_anywhere() {
    let mut r = Rng(2);
    let (a, b, w) = (random::<f64>(&mut r, 130, 60), random::<f64>(&mut r, 130, 40), random::<C64>(&mut r, 90, 90));
    let d = map(&a, |i, j, x| if j > 50 { a.get(i, 0).unwrap() } else { x });
    type Job<'a> = Box<dyn Fn(&dyn Fn() -> bool) -> Option<SvdError> + 'a>;
    let jobs: Vec<Job> = vec![
        Box::new(|f| principal_angles(&a, &b, Span::Scipy, f).err()),
        Box::new(|f| principal_angles(&d, &b, Span::Columns, f).err()),
        Box::new(|f| polar(&w, PolarSide::Right, How::Svd, f).err()),
        Box::new(|f| polar(&w, PolarSide::Right, How::Newton, f).err()),
        Box::new(|f| polar(&a, PolarSide::Left, How::Newton, f).err()),
        Box::new(|f| polar(&d, PolarSide::Left, How::Newton, f).err()),
    ];
    for j in &jobs {
        let n = Cell::new(0usize);
        assert_eq!(j(&|| { n.set(n.get() + 1); false }), None);
        let all = n.get();
        assert!(all > 5);
        for k in (1..=all).step_by(1 + all / 80).chain([all]) {
            n.set(0);
            assert_eq!(j(&|| { n.set(n.get() + 1); n.get() == k }), Some(SvdError::Cancelled), "{k} of {all}");
            assert_eq!(n.get(), k);
        }
    }
}
/// The longest time between two calls of the check is a small part of the whole.
#[test]
fn checked_to_the_end() {
    let mut r = Rng(3);
    let a = random::<f64>(&mut r, 700, 500);
    let b = random::<f64>(&mut r, 700, 450);
    for i in 0..3 {
        let when = std::cell::RefCell::new(vec![std::time::Instant::now()]);
        let tick = || { when.borrow_mut().push(std::time::Instant::now()); false };
        match i {
            0 => drop(principal_angles(&a, &b, Span::Scipy, &tick).unwrap()),
            1 => drop(polar(&a, PolarSide::Left, How::Svd, &tick).unwrap()),
            _ => drop(polar(&a, PolarSide::Left, How::Newton, &tick).unwrap()),
        }
        when.borrow_mut().push(std::time::Instant::now());
        let w = when.borrow();
        let all = w[w.len() - 1] - w[0];
        let gap = w.windows(2).map(|w| w[1] - w[0]).max().unwrap();
        println!("{i}: {} calls, longest gap {gap:?} of {all:?}", w.len());
        assert!(w.len() > 30 && gap < all / 3, "{i}: {gap:?} of {all:?}");
    }
}
