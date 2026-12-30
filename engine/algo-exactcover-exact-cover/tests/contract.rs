//! The conventions and error cases of SPEC.md, by hand.

use exact_cover::{Count, Cursor, Error, Kind, PageLimits, Problem, SolutionPage, Stop};

const ALL: PageLimits = PageLimits { solutions: u64::MAX, nodes: u64::MAX, words: u64::MAX };

fn new(primary: u32, secondary: u32, options: &[Vec<u32>]) -> Problem {
    Problem::new(primary, secondary, options, 1 << 30, &mut || false).unwrap()
}

fn page(p: &Problem, from: Option<&Cursor>, limits: PageLimits) -> SolutionPage {
    p.solutions(from, &limits, &mut || false).unwrap()
}

fn all(p: &Problem) -> Vec<Vec<u32>> {
    let got = page(p, None, ALL);
    assert_eq!((got.stop, &got.next), (Stop::Done, &None));
    let count = p.count(None, u64::MAX, &mut || false).unwrap();
    assert_eq!((count.count.to_u128(), count.next), (Some(got.solutions.len() as u128), None));
    got.solutions.iter().map(<[u32]>::to_vec).collect()
}

#[test]
fn degenerate_problems() {
    let one: Vec<Vec<u32>> = vec![vec![]];
    let none: Vec<Vec<u32>> = vec![];
    assert_eq!(all(&new(0, 0, &[])), one); // nothing to cover: the empty set
    assert_eq!(all(&new(0, 3, &[vec![0], vec![1, 2], vec![]])), one); // no primary item
    assert_eq!(all(&new(2, 0, &[])), none);
    assert_eq!(all(&new(2, 0, &[vec![0]])), none);
    assert_eq!(all(&new(1, 0, &[vec![0], vec![]])), [[0]]); // an empty option is never used
    assert_eq!(all(&new(1, 1, &[vec![], vec![1], vec![0]])), [[2]]); // nor one without a primary item
    assert_eq!(all(&new(1, 1, &[vec![1, 0], vec![0, 1], vec![0]])), [[0], [1], [2]]); // equal options are different
    assert_eq!(all(&new(2, 1, &[vec![0, 2], vec![1, 2]])), none); // a secondary item twice
}

#[test]
fn order_of_the_solutions() {
    // item 1 has two options, items 0 and 2 have three: the branch is on 1
    let p = new(3, 0, &[vec![0], vec![2], vec![1, 2], vec![0, 1], vec![0], vec![2]]);
    assert_eq!(all(&p), [vec![0, 2], vec![2, 4], vec![1, 3], vec![3, 5]]);
    // a tie goes to the smaller item: 0 before 1
    let p = new(2, 0, &[vec![1], vec![0], vec![1], vec![0]]);
    assert_eq!(all(&p), [[0, 1], [1, 2], [0, 3], [2, 3]]);
}

#[test]
fn bad_problems() {
    let new = |p, s, o: &[Vec<u32>], limit| Problem::new(p, s, o, limit, &mut || false).map(|_| ());
    assert_eq!(new(2, 1, &[vec![0], vec![1, 3, 1]], 1 << 20), Err(Error::ItemOutOfRange { option: 1, item: 3 }));
    assert_eq!(new(2, 1, &[vec![0], vec![1, 0, 1, 9]], 1 << 20), Err(Error::RepeatedItem { option: 1, item: 1 }));
    assert_eq!(new(0, 0, &[vec![0]], 1 << 20), Err(Error::ItemOutOfRange { option: 0, item: 0 }));
    assert_eq!(new(0, 0, &[vec![u32::MAX]], 1 << 20), Err(Error::ItemOutOfRange { option: 0, item: u32::MAX }));
    assert_eq!(new(u32::MAX, 0, &[], u64::MAX), Err(Error::TooLarge));
    assert_eq!(new(u32::MAX, u32::MAX, &[], u64::MAX), Err(Error::TooLarge));
    // the memory limit, exactly at the bound and one below
    let needed = Problem::memory_words(3, 2, 2, 4).unwrap();
    assert_eq!(needed, 5 * 4 + 4 * 2 + 10 * 5 + 64);
    let options = [vec![0, 1, 4], vec![2]];
    assert_eq!(new(3, 2, &options, needed), Ok(()));
    assert_eq!(new(3, 2, &options, needed - 1), Err(Error::MemoryLimit { needed, limit: needed - 1 }));
    // the last size that 32 bits can number, and the next
    let m = u64::from(u32::MAX);
    assert!(Problem::memory_words(0, 0, m - 1, m - 2).is_some());
    assert_eq!(Problem::memory_words(0, 0, 0, m - 1), None);
    assert_eq!(Problem::memory_words(0, 0, m, 0), None);
    assert_eq!(Problem::memory_words(1, 0, u64::MAX, u64::MAX), None);
}

#[test]
#[cfg(target_pointer_width = "64")]
fn too_many_options_are_refused_at_once() {
    static EMPTY: [[u32; 0]; 1 << 33] = [[]; 1 << 33]; // takes no memory
    let mut asked = 0;
    let r = Problem::new(0, 0, &EMPTY, u64::MAX, &mut || {
        asked += 1;
        false
    });
    assert_eq!((r.map(|_| ()), asked), (Err(Error::TooLarge), 1));
}

/// Three items with 2, 3 and 4 single options: 24 solutions, 1 + 2 + 6 + 24 nodes.
fn grid() -> Problem {
    new(3, 0, &[0, 0, 1, 1, 1, 2, 2, 2, 2].map(|i| vec![i]))
}

#[test]
fn page_limits() {
    let p = grid();
    let whole = page(&p, None, ALL);
    assert_eq!((whole.solutions.len(), whole.nodes), (24, 33));
    let none = page(&p, None, PageLimits { solutions: 0, ..ALL });
    assert_eq!((none.solutions.len(), none.nodes, none.stop), (0, 0, Stop::Solutions));
    assert_eq!(none.next.as_ref().unwrap().path, []);
    let none = page(&p, none.next.as_ref(), PageLimits { nodes: 0, ..ALL });
    assert_eq!((none.solutions.len(), none.nodes, none.stop), (0, 0, Stop::Nodes));
    // exactly all solutions: done, without another page
    assert_eq!(page(&p, None, PageLimits { solutions: 24, ..ALL }), whole);
    assert_eq!(page(&p, None, PageLimits { nodes: 33, ..ALL }), whole);
    assert_eq!(page(&p, None, PageLimits { words: 96, ..ALL }), whole);
    let most = page(&p, None, PageLimits { solutions: 23, ..ALL });
    assert_eq!((most.solutions.len(), most.nodes, most.stop), (23, 32, Stop::Solutions));
    assert_eq!(most.next.as_ref().unwrap().path, [1, 4, 8]);
    let most = page(&p, None, PageLimits { nodes: 32, ..ALL });
    assert_eq!((most.solutions.len(), most.nodes, most.stop), (23, 32, Stop::Nodes));
    let most = page(&p, None, PageLimits { words: 95, ..ALL });
    assert_eq!((most.solutions.len(), most.nodes, most.stop), (23, 32, Stop::Words));
    // a page too small for one solution stays before it
    let stuck = page(&p, most.next.as_ref(), PageLimits { words: 3, ..ALL });
    assert_eq!((stuck.solutions.len(), stuck.nodes, stuck.stop, &stuck.next), (0, 0, Stop::Words, &most.next));
    let last = page(&p, stuck.next.as_ref(), PageLimits { words: 4, ..ALL });
    assert_eq!((last.solutions.get(0), last.nodes, last.stop), (Some(&[1, 4, 8][..]), 1, Stop::Done));
    assert_eq!((last.solutions.get(1), last.solutions.is_empty()), (None, false));
}

#[test]
fn cursors_are_checked() {
    let p = grid();
    let good = page(&p, None, PageLimits { solutions: 5, ..ALL }).next.unwrap();
    assert_eq!((good.kind, &good.path[..]), (Kind::Solutions, &[0, 3, 6][..]));
    let solutions = |c: &Cursor| p.solutions(Some(c), &ALL, &mut || false).map(|x| x.solutions.len());
    assert_eq!(solutions(&good), Ok(19));
    let with = |path: &[u32]| Cursor { path: path.to_vec(), ..good.clone() };
    // every node of the tree is a valid place, also one no page stopped at
    assert_eq!(solutions(&with(&[])), Ok(24));
    assert_eq!(solutions(&with(&[1])), Ok(12));
    assert_eq!(solutions(&with(&[1, 4, 8])), Ok(1));
    for (path, level) in [(&[2][..], 0), (&[9], 0), (&[u32::MAX], 0), (&[0, 1], 1), (&[0, 0], 1), (&[0, 3, 4], 2), (&[0, 3, 6, 6], 3), (&[0, 3, 6, 6, 6], 3)] {
        assert_eq!(solutions(&with(path)), Err(Error::CursorStep { level }), "{path:?}");
    }
    assert_eq!(solutions(&Cursor { problem: good.problem ^ 1, ..good.clone() }), Err(Error::CursorProblem));
    assert_eq!(p.count(Some(&good), 1, &mut || false), Err(Error::CursorKind));
    let count = p.count(None, 1, &mut || false).unwrap().next.unwrap();
    assert_eq!(solutions(&count), Err(Error::CursorKind));
    // a count cursor may only name the first of equal options
    let bad = Cursor { path: vec![1], ..count };
    assert_eq!(p.count(Some(&bad), 1, &mut || false), Err(Error::CursorStep { level: 0 }));
    // another problem, and the same one with its options written differently
    let one = new(2, 0, &[vec![0, 1], vec![0], vec![1]]);
    let same = new(2, 0, &[vec![1, 0], vec![0], vec![1]]);
    let other = new(1, 1, &[vec![0, 1], vec![0], vec![1]]);
    let c = page(&one, None, PageLimits { solutions: 1, ..ALL }).next.unwrap();
    assert_eq!(page(&same, Some(&c), ALL).solutions.get(0), Some(&[1, 2][..]));
    assert_eq!(other.solutions(Some(&c), &ALL, &mut || false), Err(Error::CursorProblem));
}

#[test]
fn cancellation() {
    // 12 items, 12 options each: far too many solutions to finish
    let options: Vec<Vec<u32>> = (0..144).map(|k| vec![k / 12, 12 + k % 12, 24 + k]).collect();
    let p = new(12, 156, &options);
    for after in [0, 1, 2, 3, 10, 100] {
        for count in [false, true] {
            let mut asked = 0;
            let mut stop = || {
                asked += 1;
                asked > after
            };
            let result = if count { p.count(None, u64::MAX, &mut stop).map(|_| ()) } else { p.solutions(None, &ALL, &mut stop).map(|_| ()) };
            assert_eq!(result, Err(Error::Cancelled));
            assert_eq!(asked, after + 1); // not asked again after it said stop
        }
    }
    let many: Vec<Vec<u32>> = (0..100_000).map(|k| vec![k % 1000]).collect();
    for after in [0, 1, 5, 20] {
        let mut asked = 0;
        let r = Problem::new(1000, 0, &many, 1 << 30, &mut || {
            asked += 1;
            asked > after
        });
        assert_eq!(r.map(|_| ()), Err(Error::Cancelled));
    }
    // siblings that share all their items but one: 2 * 999 * 1002 entries are
    // gone through after the first child, and the questions must show it
    let shared: Vec<Vec<u32>> = (0..1000).map(|k| (0..=1000).chain([1001 + k]).collect()).collect();
    let shared = new(1, 2000, &shared);
    let questions = |nodes| {
        let mut asked = 0u64;
        let from = Cursor { path: vec![0], ..shared.count(None, 0, &mut || false).unwrap().next.unwrap() };
        shared.count(Some(&from), nodes, &mut || {
            asked += 1;
            false
        })
        .unwrap();
        asked
    };
    assert!(questions(999) - questions(0) >= 2 * 999 * 1002 / ((1 << 14) + 1002) - 1);
    // the problem is as good as before
    assert_eq!(page(&p, None, PageLimits { solutions: 3, ..ALL }).solutions.len(), 3);
}

#[test]
fn long_thin_problems() {
    // the depth of the tree is the number of items: no recursion
    let n = 20_000;
    let options: Vec<Vec<u32>> = (0..n).map(|i| vec![n - 1 - i]).collect();
    let p = new(n, 0, &options);
    let got = page(&p, None, ALL);
    assert_eq!((got.solutions.len(), got.nodes), (1, u64::from(n) + 1));
    assert!(got.solutions.get(0).unwrap().iter().copied().eq(0..n));
    // one long option, with and without a primary item
    let long: Vec<u32> = (0..200_000).rev().collect();
    assert_eq!(all(&new(1, 199_999, std::slice::from_ref(&long))), [[0]]);
    assert_eq!(all(&new(0, 200_000, &[long])), [[0u32; 0]]);
}

#[test]
fn count_arithmetic() {
    let count = |copies: &[u32]| {
        let options: Vec<Vec<u32>> = (0..).zip(copies).flat_map(|(i, &c)| (0..c).map(move |_| vec![i])).collect();
        new(copies.len() as u32, 0, &options).count(None, u64::MAX, &mut || false).unwrap().count
    };
    let text = |c: &Count| c.to_decimal(&mut || false).unwrap();
    assert_eq!((count(&[0]).limbs(), text(&count(&[0]))), (&[][..], "0".into()));
    assert_eq!(count(&[0]).to_u128(), Some(0));
    assert_eq!(text(&count(&[])), "1");
    assert_eq!(text(&count(&[10; 19])), format!("1{}", "0".repeat(19)));
    assert_eq!(text(&count(&[10; 18])), format!("1{}", "0".repeat(18)));
    assert_eq!(text(&count(&[10; 57])), format!("1{}", "0".repeat(57)));
    assert_eq!(count(&[2; 64]).limbs(), [0, 1]);
    assert_eq!(count(&[2; 63]).limbs(), [1 << 63]);
    assert_eq!(count(&[2; 128]).limbs(), [0, 0, 1]);
    assert_eq!(count(&[2; 128]).to_u128(), None);
    // 2^127 + ... + 2 + 1, and one more: a carry through both limbs
    let mut c = count(&[2; 127]);
    for k in (0..127).rev() {
        c.add(&count(&vec![2; k])).unwrap();
    }
    assert_eq!(c.to_u128(), Some(u128::MAX));
    c.add(&count(&[])).unwrap();
    assert_eq!(c.limbs(), [0, 0, 1]);
    c.add(&Count::default()).unwrap();
    assert_eq!(c.limbs(), [0, 0, 1]);
    assert_eq!(text(&c), "340282366920938463463374607431768211456");
    assert_eq!(c.to_decimal(&mut || true), Err(Error::Cancelled));
}
