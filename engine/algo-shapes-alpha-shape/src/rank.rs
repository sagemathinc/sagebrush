//! Sorting by exact squared radii (SPEC 4.6).
use crate::delaunay::{filled, reserve, room, sort_asking, Ticker, PIECE};
use crate::num::Frac;
use crate::Error;
use std::cmp::Ordering;
use std::collections::HashMap;
use std::hash::{BuildHasher, RandomState};

pub struct Ranks {
    /// rank of every item; equal values have equal ranks
    pub rank: Vec<u32>,
    /// one item for every rank
    pub item: Vec<u32>,
}

/// Merge sort that asks `cancel`: comparing big fractions is slow, and a comparison given to the standard sort cannot stop it.
fn merge_sort(v: &mut Vec<u32>, greater: impl Fn(u32, u32) -> bool, tick: &mut Ticker) -> Result<(), Error> {
    let n = v.len();
    let mut to: Vec<u32> = Vec::new();
    reserve(&mut to, n)?;
    let mut run = 1;
    while run < n {
        to.clear();
        for start in (0..n).step_by(2 * run) {
            let (mid, end) = ((start + run).min(n), (start + 2 * run).min(n));
            let (mut a, mut b) = (start, mid);
            while a < mid || b < end {
                tick.slow()?;
                if a < mid && (b == end || !greater(v[a], v[b])) {
                    to.push(v[a]);
                    a += 1;
                } else {
                    to.push(v[b]);
                    b += 1;
                }
            }
        }
        std::mem::swap(v, &mut to);
        run *= 2;
    }
    Ok(())
}

/// A hash table in parts: one large table would move everything at once when it grows, and nothing can be asked meanwhile.
struct Table {
    parts: Vec<HashMap<Frac, u32>>,
    by: RandomState,
    len: usize,
}
impl Table {
    fn new(parts: usize) -> Self {
        Table { parts: (0..parts).map(|_| HashMap::new()).collect(), by: RandomState::new(), len: 0 }
    }
    fn part(&self, f: &Frac) -> usize {
        if self.parts.len() == 1 { 0 } else { self.by.hash_one(f) as usize % self.parts.len() }
    }
    fn get(&self, f: &Frac) -> Option<&u32> {
        self.parts[self.part(f)].get(f)
    }
    fn insert(&mut self, f: Frac, c: u32) -> Result<(), Error> {
        let k = self.part(&f);
        self.parts[k].try_reserve(1).map_err(|_| Error::OutOfMemory)?;
        self.parts[k].insert(f, c);
        self.len += 1;
        Ok(())
    }
    fn clear(&mut self, tick: &Ticker) -> Result<(), Error> {
        while self.parts.pop().is_some() {
            tick.ask()?;
        }
        Ok(())
    }
}

/// The most bytes that a stored fraction takes `copies` times: a copy lies in a hash table (at most 7/8 full, and there with the
/// table half its size while it grows) or in a list that doubles; its big integers may have up to four times the room they need.
fn stored(f: &Frac, copies: usize) -> usize {
    let entry = std::mem::size_of::<(Frac, u32)>() + 1;
    copies * (4 * entry + 64 + ((f.num.bits() + f.den.bits()) / 2) as usize)
}

/// `interval(i)` encloses the value of item i, `exact(i)` is the value. The fractions of one chain may take `most` bytes.
pub fn rank(
    n: usize,
    interval: impl Fn(u32) -> (f64, f64),
    exact: impl Fn(u32) -> Frac,
    most: usize,
    tick: &mut Ticker,
) -> Result<Ranks, Error> {
    let mut a: Vec<(f64, f64, u32)> = Vec::new();
    reserve(&mut a, n)?;
    for i in 0..n as u32 {
        tick.tick()?;
        let (l, h) = interval(i);
        a.push((l, h, i));
    }
    sort_asking(&mut a, PIECE, tick, &|x, y| x.0.total_cmp(&y.0).then(x.2.cmp(&y.2)))?;
    let mut r = Ranks { rank: filled(0, n)?, item: Vec::new() };
    let mut i = 0;
    while i < n {
        tick.tick()?;
        reserve(&mut r.item, 1)?;
        let mut hi = a[i].1;
        let mut j = i + 1;
        while j < n && a[j].0 <= hi {
            hi = hi.max(a[j].1);
            j += 1;
        }
        if j == i + 1 {
            r.rank[a[i].2 as usize] = r.item.len() as u32;
            r.item.push(a[i].2);
        } else {
            // the same unreduced fraction comes up again and again on grids: reduce it once
            let parts = if j - i > PIECE { 64 } else { 1 };
            let (mut raw, mut unique) = (Table::new(parts), Table::new(parts));
            let mut class: Vec<(Frac, u32)> = Vec::new();
            let mut of: Vec<u32> = Vec::new();
            let mut held = 0usize;
            reserve(&mut of, j - i)?;
            for x in &a[i..j] {
                tick.slow()?;
                let f = exact(x.2).strip_twos();
                let c = match raw.get(&f) {
                    Some(&c) => c,
                    None => {
                        if raw.len >= 256 && raw.len.is_power_of_two() {
                            // as many again: three copies, each with two numbers and what the allocator adds
                            let size = 3 * ((f.num.bits() + f.den.bits()) / 8 + 64);
                            room(raw.len.saturating_mul(size as usize))?;
                        }
                        held = held.saturating_add(stored(&f, 1));
                        if held > most {
                            return Err(Error::ExactBytes);
                        }
                        let u = f.clone().reduce();
                        let c = match unique.get(&u) {
                            Some(&c) => c,
                            None => {
                                held = held.saturating_add(stored(&u, 2));
                                if held > most {
                                    return Err(Error::ExactBytes);
                                }
                                let c = class.len() as u32;
                                reserve(&mut class, 1)?;
                                class.push((u.clone(), x.2));
                                unique.insert(u, c)?;
                                c
                            }
                        };
                        raw.insert(f, c)?;
                        c
                    }
                };
                of.push(c);
            }
            // (giving many back takes time, too)
            raw.clear(tick)?;
            unique.clear(tick)?;
            let mut order: Vec<u32> = Vec::new();
            reserve(&mut order, class.len())?;
            order.extend(0..class.len() as u32);
            merge_sort(&mut order, |x, y| class[x as usize].0.compare(&class[y as usize].0) == Ordering::Greater, tick)?;
            let base = r.item.len() as u32;
            let mut place = filled(0u32, order.len())?;
            reserve(&mut r.item, order.len())?;
            for (p, &c) in order.iter().enumerate() {
                place[c as usize] = base + p as u32;
                r.item.push(class[c as usize].1);
            }
            while !class.is_empty() {
                tick.ask()?;
                class.truncate(class.len().saturating_sub(4096));
            }
            for (x, &c) in a[i..j].iter().zip(&of) {
                r.rank[x.2 as usize] = place[c as usize];
            }
        }
        i = j;
    }
    Ok(r)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    #[test]
    fn merge_sort_sorts_and_asks() {
        for n in (0..70).chain([5000]) {
            let key = |x: u32| x.wrapping_mul(7919) % 1000; // many ties
            let mut v: Vec<u32> = (0..n).collect();
            merge_sort(&mut v, |a, b| key(a) > key(b), &mut Ticker::new(&|| false)).unwrap();
            let mut w: Vec<u32> = (0..n).collect();
            w.sort_by_key(|&x| key(x));
            assert_eq!(v, w);
        }
        let calls = Cell::new(0);
        let third = || {
            calls.set(calls.get() + 1);
            calls.get() == 3
        };
        let r = merge_sort(&mut (0..5000).rev().collect(), |a, b| a > b, &mut Ticker::new(&third));
        assert_eq!((r, calls.get()), (Err(Error::Cancelled), 3));
    }

    /// Values in one chain of intervals: `cancel` is asked while the exact fractions are sorted, too.
    #[test]
    fn sorting_a_chain_asks() {
        let calls = Cell::new(0u32);
        let count = || {
            calls.set(calls.get() + 1);
            false
        };
        let n = 1u32 << 15;
        let value = |i: u32| Frac::square_of(1.0 + (i.wrapping_mul(12345) % n) as f64);
        let r = rank(n as usize, |_| (0.0, f64::MAX), value, usize::MAX, &mut Ticker::new(&count)).unwrap();
        assert!((0..n).all(|i| r.rank[i as usize] == i.wrapping_mul(12345) % n));
        // n intervals, one chain, n fractions, and 15 n / 4096 calls for the sort
        assert!(calls.get() >= 17 * (n >> 12), "{}", calls.get());
    }
}
