//! Stop.  The loops ask `stopping` at least every few milliseconds.  Native code is stopped by the engine's own check, which
//! unwinds.  WebAssembly can't unwind: there the caller gives a function to ask (`with_stop`), and once it says yes every
//! loop ends at its next question with a value that means nothing, which `with_stop` throws away.
use std::cell::Cell;

thread_local! {
    static ASK: Cell<Option<fn() -> bool>> = const { Cell::new(None) };
    static STOPPED: Cell<bool> = const { Cell::new(false) };
}

/// Ask whether to stop.
pub fn stopping() -> bool {
    sagebrush_interrupt::check();
    if !stopped() && ASK.get().is_some_and(|ask| ask()) {
        STOPPED.set(true);
    }
    stopped()
}
/// Whether the running call was told to stop, without asking again.
pub fn stopped() -> bool {
    STOPPED.get()
}

/// Runs f, whose loops ask `ask` whether to stop.  None: one was told to, and what f returned is lost.
pub fn with_stop<T>(ask: fn() -> bool, f: impl FnOnce() -> T) -> Option<T> {
    struct Reset(Option<fn() -> bool>);
    impl Drop for Reset {
        fn drop(&mut self) {
            ASK.set(self.0);
            STOPPED.set(false);
        }
    }
    let _reset = Reset(ASK.replace(Some(ask)));
    STOPPED.set(false);
    let r = f();
    (!stopped()).then_some(r)
}

/// How many steps of a loop over numbers of p bits go between two questions, at most `most`.
pub fn stride(p: u64, most: u64) -> u64 {
    ((1 << 24) / p.max(1)).clamp(1, most)
}
