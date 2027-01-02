//! The memory a computation asks for before it takes it: from the engine's ledger (the feature `ledger`), or, in a
//! module that has none (a pack's), from the module's host.
#[cfg(feature = "ledger")]
pub(crate) use sagebrush_ledger::Reservation;

#[cfg(feature = "ledger")]
pub(crate) fn reserve(what: &str, bytes: u64) -> Result<Reservation, String> {
    sagebrush_ledger::reserve(what, bytes).map_err(|e| e.to_string())
}

#[cfg(not(feature = "ledger"))]
pub use host::{on_reserve, NO_ROOM};
#[cfg(not(feature = "ledger"))]
pub(crate) use host::{reserve, Reservation};

#[cfg(not(feature = "ledger"))]
mod host {
    use std::cell::Cell;

    /// The error of a computation whose host had no room: the host says why.
    pub const NO_ROOM: &str = "no room for a permutation group's computation";

    thread_local! {
        static HELD: Cell<u64> = const { Cell::new(0) };
        static ROOM: Cell<fn(u64) -> bool> = const { Cell::new(|_| true) };
    }

    /// Bytes that are spoken for until this is dropped.
    pub(crate) struct Reservation(u64);

    impl Drop for Reservation {
        fn drop(&mut self) {
            HELD.with(|h| h.set(h.get().saturating_sub(self.0)));
        }
    }

    /// `room` is asked at each reservation whether there is room for these many bytes, all that are spoken for.
    pub fn on_reserve(room: fn(u64) -> bool) {
        HELD.with(|h| h.set(0));
        ROOM.with(|r| r.set(room));
    }

    pub(crate) fn reserve(_what: &str, bytes: u64) -> Result<Reservation, String> {
        let all = HELD.with(Cell::get).saturating_add(bytes);
        if !ROOM.with(Cell::get)(all) {
            return Err(NO_ROOM.into());
        }
        HELD.with(|h| h.set(all));
        Ok(Reservation(bytes))
    }
}
