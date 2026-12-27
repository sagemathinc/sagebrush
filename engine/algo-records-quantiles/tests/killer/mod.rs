//! Data on which every pivot taken from a sample is bad, so that the selection
//! uses up its 40 rounds and goes on with medians of medians.  Used by
//! tests/borders.rs and examples/stress.rs.

/// A permutation of 0..n for the search of rank `want` (0-based, near the
/// middle).  It replays the partitions of src/select.rs with places instead of
/// values, and gives the greatest values not yet used to the places the next
/// sample looks at.  So each round cuts off only about half a sample.  It goes on
/// for 80 rounds, so that a selection that does not stop after 40 pays for it.
pub fn killer(n: usize, want: usize) -> Vec<f64> {
    const OPEN: i64 = -1; // no value yet: less than all given so far
    let mut value = vec![OPEN; n];
    let mut place: Vec<usize> = (0..n).collect();
    let mut next = n as i64;
    let mut len = n;
    for _ in 0..80 {
        if len <= 1 << 20 {
            break;
        }
        let mut sample: Vec<i64> = Vec::new();
        for &at in place[..len].iter().step_by(len / 1023) {
            if value[at] == OPEN {
                next -= 1;
                value[at] = next;
            }
            sample.push(value[at]);
        }
        sample.sort_unstable();
        let pivot = sample[want * sample.len() / len];
        let mut j = 0;
        for i in 0..len {
            place.swap(i, j);
            j += (value[place[j]] < pivot) as usize;
        }
        len = j;
    }
    // the rest, 0..next, scrambled: the factor is a prime above n
    for (i, v) in value.iter_mut().filter(|v| **v == OPEN).enumerate() {
        *v = (i as i64 * 2_654_435_761) % next;
    }
    value.into_iter().map(|v| v as f64).collect()
}
