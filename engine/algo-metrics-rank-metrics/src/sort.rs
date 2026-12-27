//! Keys that order scores downwards, and a sort that can be cancelled.
use crate::{alloc, Error, Poll};

const PART: usize = 1 << 16;
const TOP: u64 = 1 << 63;

/// Rising keys are falling scores; equal scores (also 0 and -0) have equal keys.
#[inline]
pub(crate) fn key(s: f64) -> u64 {
    let b = (s + 0.0).to_bits();
    if b & TOP == 0 {
        !(b | TOP)
    } else {
        b
    }
}

/// The score of a key.
#[inline]
pub(crate) fn score(k: u64) -> f64 {
    f64::from_bits(if k & TOP == 0 { !k & !TOP } else { k })
}

pub(crate) trait Record: Copy + Ord + Default {
    fn key(&self) -> u64;
    fn second(&self) -> u64;
}
impl Record for u64 {
    fn key(&self) -> u64 {
        *self
    }
    fn second(&self) -> u64 {
        0
    }
}
impl Record for (u64, u64) {
    fn key(&self) -> u64 {
        self.0
    }
    fn second(&self) -> u64 {
        self.1
    }
}

/// Stable sort by one of the numbers, digit by digit.
fn radix<R: Record>(v: &mut [R], by: impl Fn(&R) -> u64, poll: &mut Poll) -> Result<(), Error> {
    let mut count = alloc([0usize; 256], 8)?;
    for part in v.chunks(PART) {
        for r in part {
            let k = by(r);
            for (d, c) in count.iter_mut().enumerate() {
                c[(k >> (8 * d)) as usize & 255] += 1;
            }
        }
        poll.tick(part.len())?;
    }
    let mut other = alloc(R::default(), v.len())?;
    let mut here = true;
    for (d, c) in count.iter_mut().enumerate() {
        if c.iter().any(|&c| c == v.len()) {
            continue;
        }
        let mut at = 0;
        for c in c.iter_mut() {
            at += std::mem::replace(c, at);
        }
        let (from, to) = if here { (&*v, &mut other[..]) } else { (&other[..], &mut *v) };
        for part in from.chunks(PART) {
            for r in part {
                let c = &mut c[(by(r) >> (8 * d)) as usize & 255];
                to[*c] = *r;
                *c += 1;
            }
            poll.tick(part.len())?;
        }
        here = !here;
    }
    if !here {
        for (a, b) in v.chunks_mut(PART).zip(other.chunks(PART)) {
            a.copy_from_slice(b);
            poll.tick(b.len())?;
        }
    }
    Ok(())
}

/// How many records at the start of `v` have the key `k`.
pub(crate) fn run<R: Record>(v: &[R], k: u64, poll: &mut Poll) -> Result<usize, Error> {
    let mut n = 0;
    for part in v.chunks(PART) {
        let same = part.iter().take_while(|r| r.key() == k).count();
        n += same;
        if same < PART {
            break;
        }
        poll.tick(same)?;
    }
    Ok(n)
}

/// Sorts by key, then by the second number.
pub(crate) fn sort<R: Record>(v: &mut [R], poll: &mut Poll) -> Result<(), Error> {
    if v.len() <= PART {
        v.sort_unstable();
        return poll.tick(v.len());
    }
    radix(v, R::key, poll)?;
    if std::mem::size_of::<R>() == 8 {
        return Ok(());
    }
    let mut at = 0;
    while at < v.len() {
        let len = run(&v[at..], v[at].key(), poll)?;
        poll.tick(len)?;
        let group = &mut v[at..at + len];
        if len > PART {
            radix(group, R::second, poll)?;
        } else {
            group.sort_unstable();
        }
        at += len;
    }
    Ok(())
}
