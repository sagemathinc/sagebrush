//! The order of the search inside a solution: the same pages as `solutions`, unsorted, and each step branches as SPEC.md section 3
//! says (worked out here from the definition, with plain lists).
use exact_cover::{PageLimits, Problem};

/// The primary item with the fewest options left after `chosen`, the smallest in a tie; None if all are covered.
fn branch(primary: u32, options: &[Vec<u32>], chosen: &[u32]) -> Option<u32> {
    let used: Vec<u32> = chosen.iter().flat_map(|&o| options[o as usize].clone()).collect();
    let left: Vec<&Vec<u32>> = options.iter().filter(|o| o.iter().any(|&i| i < primary) && !o.iter().any(|i| used.contains(i))).collect();
    (0..primary).filter(|i| !used.contains(i)).min_by_key(|i| (left.iter().filter(|o| o.contains(i)).count(), *i))
}

#[test]
fn a_known_order() {
    // (worked out by `branch`'s rule: first item 0, in two options; after option 1 item 1 is alone in option 2, and so on)
    let options = [vec![2, 4], vec![0, 3], vec![1], vec![0, 1, 3], vec![2], vec![4], vec![1, 2]];
    let mut go = || false;
    let p = Problem::new(5, 0, &options, 1 << 20, &mut go).unwrap();
    let page = p.solutions_as_found(None, &PageLimits::default(), &mut go).unwrap();
    assert_eq!(page.solutions.iter().collect::<Vec<_>>(), [&[1, 2, 0][..], &[1, 2, 4, 5][..], &[1, 6, 5][..], &[3, 0][..], &[3, 4, 5][..]]);
}

#[test]
fn every_step_is_the_searchs() {
    let (mut seed, mut long) = (7u64, 0);
    let mut below = |n: u64| {
        seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (seed >> 33) % n
    };
    for _ in 0..3000 {
        let (primary, secondary) = (1 + below(6) as u32, below(3) as u32);
        let options: Vec<Vec<u32>> = (0..below(14)).map(|_| (0..primary + secondary).filter(|_| below(3) == 0).collect()).collect();
        let mut go = || false;
        let p = Problem::new(primary, secondary, &options, 1 << 20, &mut go).unwrap();
        let limits = PageLimits { solutions: 1 + below(4), ..PageLimits::default() };
        let mut from = None;
        loop {
            let a = p.solutions(from.as_ref(), &limits, &mut go).unwrap();
            let b = p.solutions_as_found(from.as_ref(), &limits, &mut go).unwrap();
            assert_eq!((a.nodes, a.stop, &a.next, a.solutions.len()), (b.nodes, b.stop, &b.next, b.solutions.len()));
            for (x, y) in a.solutions.iter().zip(b.solutions.iter()) {
                let mut sorted = y.to_vec();
                sorted.sort_unstable();
                assert_eq!(x, sorted);
                for k in 0..y.len() {
                    let item = branch(primary, &options, &y[..k]).expect("a solution ends where all is covered");
                    assert!(options[y[k] as usize].contains(&item));
                }
                assert_eq!(branch(primary, &options, y), None);
                long += usize::from(x != y);
            }
            from = b.next;
            if from.is_none() {
                break;
            }
        }
    }
    assert!(long > 100, "only {long} solutions weren't ascending");
}
