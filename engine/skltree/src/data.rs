//! Datasets: X, y and the missing-value mask, handed over once and kept by
//! handle (the decision-tree design note r3 §3).
//!
//! The host makes a dataset in three steps: [`Table::create`] makes room for
//! its three buffers in the region ([`crate::region`]; a refused one is
//! [`Error::Memory`], never a trap, and touches no other dataset) and returns
//! a handle; the host copies the arrays straight into them (no staging copy);
//! [`Table::seal`] then checks what was copied before any tree may use it.  A
//! dataset no tree may use yet is "open": its buffers hold whatever the memory
//! held.  A later `create` may move a dataset's buffers.
//!
//! Handles are never reused within an instance: a handle the host kept after
//! [`Table::release`] names nothing, and every use of it is
//! [`Error::Handle`].  (Across instances, the host's generations tell a stale
//! dataset apart: src/runtime/skltree.ts.)

use crate::region::{Block, Region};
use crate::work::chunks;

/// A call's failure, as the export returns it (negative).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Error {
    /// A dimension is 0, or a size overflows usize.
    Shape = -1,
    /// The region may not grow by the pages it lacks ([`Table::refused`]).
    Memory = -2,
    /// X holds a NaN in a column the mask says has none (detail: row, column).
    NanInX = -3,
    /// X holds an infinity (detail: row, column).
    InfInX = -4,
    /// y holds a NaN or an infinity (detail: row, output).
    NonFiniteY = -5,
    /// No such dataset (never made, released, or the handles ran out).
    Handle = -6,
    /// The dataset is sealed already, or not yet sealed where it must be.
    State = -7,
    /// A mask entry is neither 0 nor 1 (detail: 0, column).
    Mask = -8,
}

/// One dataset: n samples of f features (X, row-major float32), their
/// outputs (y, row-major float64), and the missing-value mask (one byte a
/// feature, 1 where the column may hold NaN), or none when no column may.
#[derive(Debug)]
pub struct Dataset<'a> {
    pub n: usize,
    pub f: usize,
    pub outputs: usize,
    pub x: &'a mut [f32],
    pub y: &'a mut [f64],
    pub mask: Option<&'a mut [u8]>,
}

/// The instance's datasets, by handle.
pub struct Table {
    sets: Region,
    next: u32,
    /// A failure's detail: (row, column or output).
    pub detail: (u64, u64),
    /// The pages the last refused dataset lacked.
    pub refused: usize,
}

impl Default for Table {
    fn default() -> Table {
        Table::new()
    }
}

impl Table {
    pub const fn new() -> Table {
        Table { sets: Region::new(), next: 0, detail: (0, 0), refused: 0 }
    }

    /// From now on the memory may grow by at most `pages`.
    pub fn begin(&mut self, pages: usize) {
        self.sets.begin(pages);
    }

    /// Make an open dataset of n samples, f features and `outputs` outputs
    /// (with a mask when `masked`): its handle (at least 1).
    pub fn create(&mut self, n: usize, f: usize, outputs: usize, masked: bool) -> Result<u32, Error> {
        if n == 0 || f == 0 || outputs == 0 {
            return Err(Error::Shape);
        }
        let [n, f, outputs] = [n, f, outputs].map(u32::try_from);
        let (Ok(n), Ok(f), Ok(outputs)) = (n, f, outputs) else { return Err(Error::Shape) };
        // (a handle is returned as a positive i32)
        let handle = self.next.checked_add(1).filter(|&h| h <= i32::MAX as u32).ok_or(Error::Handle)?;
        // (one buffer of more than isize::MAX bytes can't exist)
        let whole = |a: u32, b: u32, size: u64| (a as u64 * b as u64).checked_mul(size).is_some_and(|x| x <= isize::MAX as u64);
        if !whole(n, f, 4) || !whole(n, outputs, 8) {
            return Err(Error::Shape);
        }
        // (no block: together the buffers are more than the address space)
        let placed = Block::new(handle, n, f, outputs, masked).ok_or(65536).and_then(|b| self.sets.add(b));
        placed.map_err(|pages| {
            self.refused = pages;
            Error::Memory
        })?;
        self.next = handle;
        Ok(handle)
    }

    fn at(&mut self, h: u32, sealed: bool) -> Result<Dataset<'_>, Error> {
        let b = self.sets.get(h).ok_or(Error::Handle)?;
        if b.sealed() != sealed {
            return Err(Error::State);
        }
        let v = self.sets.buffers(h).ok_or(Error::Handle)?;
        Ok(Dataset { n: b.n as usize, f: b.f as usize, outputs: b.outputs as usize, x: v.x, y: v.y, mask: v.mask })
    }

    /// An open dataset, for the host's copy into its buffers.
    pub fn open(&mut self, h: u32) -> Result<Dataset<'_>, Error> {
        self.at(h, false)
    }

    /// A sealed dataset, for the trees.
    pub fn get(&mut self, h: u32) -> Result<Dataset<'_>, Error> {
        self.at(h, true)
    }

    /// Check an open dataset and seal it, as scikit-learn's fit checks its
    /// input before any tree is grown: the mask's entries are 0 or 1; X has no
    /// infinity, and a NaN only in a column the mask marks; y is finite.  The
    /// host's Python checks these first, with scikit-learn's messages; these
    /// are the kernel's own, so nothing reaches a tree unchecked.
    pub fn seal(&mut self, h: u32) -> Result<(), Error> {
        let mut detail = (0u64, 0u64);
        let r = self.check(h, &mut detail);
        self.detail = detail;
        r?;
        self.sets.seal(h);
        Ok(())
    }

    fn check(&mut self, h: u32, detail: &mut (u64, u64)) -> Result<(), Error> {
        let d = self.open(h)?;
        let f = d.f;
        if let Some(m) = &d.mask {
            chunks(m.len(), |lo, hi| match m[lo..hi].iter().position(|&b| b > 1) {
                Some(j) => {
                    *detail = (0, (lo + j) as u64);
                    Err(Error::Mask)
                }
                None => Ok(()),
            })?;
        }
        let mask = d.mask.as_deref();
        chunks(d.x.len(), |lo, hi| {
            for (k, v) in d.x[lo..hi].iter().enumerate() {
                if v.is_finite() {
                    continue;
                }
                let at = lo + k;
                *detail = ((at / f) as u64, (at % f) as u64);
                if v.is_infinite() {
                    return Err(Error::InfInX);
                }
                if !mask.is_some_and(|m| m[at % f] == 1) {
                    return Err(Error::NanInX);
                }
            }
            Ok(())
        })?;
        let outputs = d.outputs;
        chunks(d.y.len(), |lo, hi| match d.y[lo..hi].iter().position(|v| !v.is_finite()) {
            Some(k) => {
                *detail = (((lo + k) / outputs) as u64, ((lo + k) % outputs) as u64);
                Err(Error::NonFiniteY)
            }
            None => Ok(()),
        })
    }

    /// Release a dataset: its memory is free for others.  Whether it existed.
    pub fn release(&mut self, h: u32) -> bool {
        self.sets.release(h)
    }

    /// The bytes every live dataset's buffers take (for the host's tests).
    pub fn live_bytes(&self) -> usize {
        self.sets.live_words() * 8
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn filled(t: &mut Table, x: &[f32], y: &[f64], n: usize, f: usize, mask: Option<&[u8]>) -> u32 {
        let h = t.create(n, f, y.len() / n, mask.is_some()).unwrap();
        let d = t.open(h).unwrap();
        d.x.copy_from_slice(x);
        d.y.copy_from_slice(y);
        if let Some(m) = mask {
            d.mask.unwrap().copy_from_slice(m);
        }
        h
    }

    #[test]
    fn shapes_are_checked_before_anything_is_allocated() {
        let _g = crate::work::tests_serial();
        let mut t = Table::default();
        assert_eq!(t.create(0, 3, 1, false), Err(Error::Shape));
        assert_eq!(t.create(3, 0, 1, false), Err(Error::Shape));
        assert_eq!(t.create(3, 3, 0, false), Err(Error::Shape));
        assert_eq!(t.create(usize::MAX / 2, 3, 1, false), Err(Error::Shape));
        // (the byte counts overflow, not the element counts)
        assert_eq!(t.create(usize::MAX / 4 + 1, 1, 1, false), Err(Error::Shape));
        assert_eq!(t.create(u32::MAX as usize, u32::MAX as usize, 1, false), Err(Error::Shape));
        assert_eq!(t.create(1, 1, usize::MAX / 8 + 1, false), Err(Error::Shape));
        assert_eq!(t.live_bytes(), 0);
    }

    #[test]
    fn a_dataset_is_sealed_once_and_used_only_sealed() {
        let _g = crate::work::tests_serial();
        let mut t = Table::default();
        let h = filled(&mut t, &[1.0, 2.0, 3.0, 4.0], &[0.0, 1.0], 2, 2, None);
        assert_eq!(t.get(h).unwrap_err(), Error::State);
        t.seal(h).unwrap();
        assert_eq!(t.get(h).unwrap().x, [1.0, 2.0, 3.0, 4.0]);
        assert_eq!(t.open(h).unwrap_err(), Error::State);
        assert_eq!(t.seal(h), Err(Error::State));
        assert_eq!(t.live_bytes(), 4 * 4 + 2 * 8);
        assert!(t.release(h));
        assert!(!t.release(h));
        assert_eq!(t.get(h).unwrap_err(), Error::Handle);
        assert_eq!(t.live_bytes(), 0);
        // (handles are never reused)
        let h2 = t.create(1, 1, 1, false).unwrap();
        assert!(h2 > h);
    }

    #[test]
    fn nan_only_where_the_mask_allows_and_never_an_infinity() {
        let _g = crate::work::tests_serial();
        let mut t = Table::default();
        let x = [1.0, f32::NAN, 3.0, 4.0, 5.0, 6.0];
        let h = filled(&mut t, &x, &[0.0, 1.0], 2, 3, None);
        assert_eq!(t.seal(h), Err(Error::NanInX));
        assert_eq!(t.detail, (0, 1));
        let h = filled(&mut t, &x, &[0.0, 1.0], 2, 3, Some(&[0, 0, 1]));
        assert_eq!(t.seal(h), Err(Error::NanInX));
        let h = filled(&mut t, &x, &[0.0, 1.0], 2, 3, Some(&[0, 1, 0]));
        assert_eq!(t.seal(h), Ok(()));
        let h = filled(&mut t, &[1.0, 2.0, 3.0, 4.0, f32::NEG_INFINITY, 6.0], &[0.0, 1.0], 2, 3, Some(&[1, 1, 1]));
        assert_eq!(t.seal(h), Err(Error::InfInX));
        assert_eq!(t.detail, (1, 1));
        let h = filled(&mut t, &[1.0, 2.0], &[0.0, 1.0], 2, 1, Some(&[2]));
        assert_eq!(t.seal(h), Err(Error::Mask));
        let h = filled(&mut t, &[1.0, 2.0], &[0.0, 1.0, 2.0, f64::NAN], 2, 1, None);
        assert_eq!(t.seal(h), Err(Error::NonFiniteY));
        assert_eq!(t.detail, (1, 1));
    }

    #[test]
    fn a_large_dataset_is_checked_with_polls() {
        let _g = crate::work::tests_serial();
        sagebrush_interrupt::hooks::reset();
        let mut t = Table::default();
        let (n, f) = (10_000, 7);
        let h = t.create(n, f, 1, false).unwrap();
        t.open(h).unwrap().x.fill(1.0);
        let before = sagebrush_interrupt::hooks::total();
        t.seal(h).unwrap();
        assert!(sagebrush_interrupt::hooks::total() - before >= ((n * f + n) / 4096) as u64);
    }
}
