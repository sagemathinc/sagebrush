//! Tracks memory for a gsieve run against the engine's ledger. Every
//! allocation that grows with the input is charged before it is made and
//! released when it is freed; the reservation grows in 1 MiB chunks when
//! charges pass it. Dropping Held (including on unwind) releases the
//! reservation.

use sagebrush_ledger::{EngineError, Reservation};
use std::collections::{HashMap, HashSet, VecDeque};
use std::hash::Hash;

/// Label stored in `Refusal.what` when a ledger reservation fails.
pub const WHAT: &str = "the index calculus for a discrete logarithm";
/// The reservation grows in chunks of this many bytes: the same input on
/// the same allowance is refused at the same place.
const CHUNK: u64 = 1 << 20;
/// Charged from the start, for the allocations that are not charged one by
/// one: vectors of a bounded number of small items (a candidate's factors,
/// a line's few progressions).
pub const SCRATCH: u64 = 64 << 10;

pub struct Held {
    r: Reservation,
    used: u64,
    peak: u64,
}

/// The bytes of n items of T.
pub fn bytes<T>(n: usize) -> u64 {
    (n as u64).saturating_mul(std::mem::size_of::<T>() as u64)
}

/// The bytes of a hashbrown table for `cap` items of `item` bytes each.
pub fn table_bytes(cap: usize, item: usize) -> u64 {
    if cap == 0 {
        return 0;
    }
    let buckets = if cap < 4 { 4 } else if cap < 8 { 8 } else { (cap * 8 / 7).next_power_of_two() };
    (buckets * (item + 1) + 16 + 64) as u64
}

impl Held {
    pub fn new() -> Result<Held, EngineError> {
        Ok(Held { r: sagebrush_ledger::reserve(WHAT, CHUNK)?, used: SCRATCH, peak: SCRATCH })
    }

    /// Charged bytes currently in use.
    pub fn used(&self) -> u64 {
        self.used
    }

    /// Peak charged bytes so far.
    pub fn peak(&self) -> u64 {
        self.peak
    }

    /// Bytes reserved from the ledger (in whole `CHUNK`s).
    pub fn reserved(&self) -> u64 {
        self.r.amount()
    }

    /// Charges `bytes`, before they are allocated.
    pub fn take(&mut self, bytes: u64) -> Result<(), EngineError> {
        let need = self.used.saturating_add(bytes);
        if need > self.r.amount() {
            self.r.grow(WHAT, (need - self.r.amount()).next_multiple_of(CHUNK))?;
        }
        self.used = need;
        self.peak = self.peak.max(need);
        Ok(())
    }

    /// Releases `bytes` previously charged with `take`.
    pub fn give(&mut self, bytes: u64) {
        self.used = self.used.saturating_sub(bytes);
    }

    /// Resets current charges back to `used` after a phase frees its temporary
    /// allocations.
    pub fn settle(&mut self, used: u64) {
        debug_assert!(used <= self.used);
        self.used = used.min(self.used);
    }

    /// An empty vector with room for n items.
    pub fn vec<T>(&mut self, n: usize) -> Result<Vec<T>, EngineError> {
        self.take(bytes::<T>(n))?;
        Ok(Vec::with_capacity(n))
    }

    /// A vector of n copies of x.
    pub fn filled<T: Clone>(&mut self, x: T, n: usize) -> Result<Vec<T>, EngineError> {
        self.take(bytes::<T>(n))?;
        Ok(vec![x; n])
    }

    /// A copy of `items` with no room to spare.
    pub fn copy<T: Clone>(&mut self, items: &[T]) -> Result<Vec<T>, EngineError> {
        let mut v = self.vec(items.len())?;
        v.extend_from_slice(items);
        Ok(v)
    }

    /// Room in v for one more item: a full vector moves to a block of twice
    /// its capacity, charged before it is made, and the old block is given
    /// back.
    #[inline]
    pub fn room<T>(&mut self, v: &mut Vec<T>) -> Result<(), EngineError> {
        if v.len() == v.capacity() {
            self.grow(v)?;
        }
        Ok(())
    }

    #[cold]
    fn grow<T>(&mut self, v: &mut Vec<T>) -> Result<(), EngineError> {
        let old = v.capacity();
        let new = old.saturating_mul(2).max(4);
        self.take(bytes::<T>(new))?;
        v.reserve_exact(new - v.len());
        // (an allocator may hand back more than was asked for)
        self.take(bytes::<T>(v.capacity() - new))?;
        self.give(bytes::<T>(old));
        Ok(())
    }

    /// v.push(x), with room made first.
    #[inline]
    pub fn push<T>(&mut self, v: &mut Vec<T>, x: T) -> Result<(), EngineError> {
        self.room(v)?;
        v.push(x);
        Ok(())
    }

    /// As room, for a queue.
    pub fn queue_room<T>(&mut self, q: &mut VecDeque<T>) -> Result<(), EngineError> {
        if q.len() == q.capacity() {
            let old = q.capacity();
            let new = old.saturating_mul(2).max(4);
            self.take(bytes::<T>(new))?;
            q.reserve_exact(new - q.len());
            self.take(bytes::<T>(q.capacity() - new))?;
            self.give(bytes::<T>(old));
        }
        Ok(())
    }

    /// As room, for a map: a full table moves to one of twice the buckets.
    pub fn map_room<K: Eq + Hash, V>(&mut self, m: &mut HashMap<K, V>) -> Result<(), EngineError> {
        if m.len() == m.capacity() {
            let item = std::mem::size_of::<(K, V)>();
            let old = table_bytes(m.capacity(), item);
            self.take(table_bytes(m.capacity() + 1, item))?;
            m.reserve(1);
            self.take(table_bytes(m.capacity(), item).saturating_sub(table_bytes(m.len() + 1, item)))?;
            self.give(old);
        }
        Ok(())
    }

    /// As map_room, for a set.
    pub fn set_room<K: Eq + Hash>(&mut self, m: &mut HashSet<K>) -> Result<(), EngineError> {
        if m.len() == m.capacity() {
            let item = std::mem::size_of::<K>();
            let old = table_bytes(m.capacity(), item);
            self.take(table_bytes(m.capacity() + 1, item))?;
            m.reserve(1);
            self.take(table_bytes(m.capacity(), item).saturating_sub(table_bytes(m.len() + 1, item)))?;
            self.give(old);
        }
        Ok(())
    }

    /// A map with room for n items.
    pub fn map<K: Eq + Hash, V>(&mut self, n: usize) -> Result<HashMap<K, V>, EngineError> {
        self.take(table_bytes(n, std::mem::size_of::<(K, V)>()))?;
        Ok(HashMap::with_capacity(n))
    }

    /// v is dropped: its block is free again.
    pub fn drop_vec<T>(&mut self, v: Vec<T>) {
        self.give(bytes::<T>(v.capacity()));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // What is charged for a vector, a queue and a map that grow one item at
    // a time is their block's bytes, at every size.
    #[test]
    fn growth_is_charged_as_the_block() {
        crate::nf::siqs::tests::ledger_total();
        let mut held = Held::new().unwrap();
        let (mut v, mut q, mut m, mut s) = (Vec::<[u64; 3]>::new(), VecDeque::<u32>::new(), HashMap::<u64, [u64; 2]>::new(), HashSet::<(u64, u64)>::new());
        for i in 0..5000u64 {
            held.push(&mut v, [i; 3]).unwrap();
            held.queue_room(&mut q).unwrap();
            q.push_back(i as u32);
            held.map_room(&mut m).unwrap();
            m.insert(i, [i; 2]);
            held.set_room(&mut s).unwrap();
            s.insert((i, i));
            let want = SCRATCH + bytes::<[u64; 3]>(v.capacity()) + bytes::<u32>(q.capacity()) + table_bytes(m.capacity(), 24) + table_bytes(s.capacity(), 16);
            assert_eq!(held.used(), want, "{}", i);
        }
        assert!(held.peak() >= held.used() && held.reserved() >= held.peak());
        held.drop_vec(v);
        held.settle(SCRATCH);
        assert_eq!(held.used(), SCRATCH);
    }
}
