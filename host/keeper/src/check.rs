// step.rs for the checker: a state goes in and comes out as plain numbers. Not part of the keeper.
mod step;
use step::*;

const WORDS: usize = 27;
static mut MEM: [u32; WORDS + 1 + 16] = [0; WORDS + 1 + 16];

fn phase(n: u32) -> Phase {
    use Phase::*;
    [New, Binding, Claiming, Starting, Running, Draining, Ending, Gone][n as usize]
}
fn load(w: &[u32]) -> State {
    let n = |i: usize| w[i] as u64;
    let is = |i: usize| w[i] != 0;
    State {
        phase: phase(w[0]), epoch: n(1), writer: w[2], part: n(3), part_len: n(4), naming: is(5), taken: n(6), passed: n(7), queued: n(8), feeding: is(9), closing: is(10), closed: is(11),
        first: n(12), size: n(13), held: n(14), saving: is(15), cutting: is(16), full: is(17), refusals: n(18), code: w[19], quiet: w[20], lost: is(21), ring: n(22), most_queued: n(23), most_kept: n(24), most_quiet: w[25],
    }
}
/// (every field by name and no "..": one that is added and forgotten here doesn't compile)
fn save(s: &State, w: &mut [u32]) {
    let State { phase, epoch, writer, part, part_len, naming, taken, passed, queued, feeding, closing, closed, first, size, held, saving, cutting, full, refusals, code, quiet, lost, ring, most_queued, most_kept, most_quiet } = *s;
    let all = [phase as u32, epoch as u32, writer, part as u32, part_len as u32, naming as u32, taken as u32, passed as u32, queued as u32, feeding as u32, closing as u32, closed as u32,
        first as u32, size as u32, held as u32, saving as u32, cutting as u32, full as u32, refusals as u32, code, quiet, lost as u32, ring as u32, most_queued as u32, most_kept as u32, most_quiet];
    w[..all.len()].copy_from_slice(&all);
    w[26] = s.wants_out() as u32 | (s.wants_retry() as u32) << 1 | (s.wants_write() as u32) << 2;
}

#[no_mangle]
pub extern "C" fn mem() -> *mut u32 { &raw mut MEM as *mut u32 }

#[no_mangle]
pub extern "C" fn start(ring: u32, most_queued: u32, most_kept: u32) {
    let m = unsafe { &mut *(&raw mut MEM) };
    save(&State { ring: ring as u64, most_queued: most_queued as u64, most_kept: most_kept as u64, ..START }, m);
}

/// The state in MEM takes one step; then MEM has the new state, the number of actions, and each as a kind and a number.
#[no_mangle]
pub extern "C" fn step(kind: u32, a: u32, b: u32, c: u32) {
    let m = unsafe { &mut *(&raw mut MEM) };
    let mut s = load(m);
    let ok = a != 0;
    let e = match kind {
        0 => Event::Begin, 1 => Event::Bound(ok), 2 => Event::Claimed(ok), 3 => Event::Started(ok),
        4 => Event::Hello { conn: a, epoch: b as u64 }, 5 => Event::Write { conn: a, n: b as u64, len: c as u64 }, 6 => Event::Close { conn: a },
        7 => Event::Signal { conn: a, signal: b }, 8 => Event::Kept { conn: a, to: b as u64 }, 9 => Event::Left { conn: a },
        10 => Event::Spooled(ok), 11 => Event::Accepted(ok), 12 => Event::Fed(a as u64), 13 => Event::StdinGone,
        14 => Event::Got(a as u64), 15 => Event::Saved(a as u64), 16 => Event::Drained, 17 => Event::Cut(a as u64), 18 => Event::Exited(a), 19 => Event::EndedSaved(ok),
        20 => Event::Retry, 21 => Event::Minute(ok), 22 => Event::Told,
        _ => panic!(),
    };
    let o = s.step(e);
    save(&s, m);
    m[WORDS] = o.n as u32;
    for i in 0..o.n {
        let (k, v) = match o.a[i] {
            Act::Bind => (0, 0), Act::Claim => (1, 0), Act::Start => (2, 0), Act::Stale(c) => (3, c), Act::Senseless(c) => (4, c), Act::Shut(c) => (5, c),
            Act::Spool => (6, 0), Act::Skip => (7, 0), Act::DropPart => (8, 0), Act::Accept(n) => (9, n as u32), Act::Feed(n) => (10, n as u32), Act::Forget(n) => (11, n as u32),
            Act::CloseStdin => (12, 0), Act::Save => (13, 0), Act::Drain => (14, 0), Act::CutTo(n) => (15, n as u32), Act::Status => (16, 0), Act::Kill(s) => (17, s),
            Act::SaveEnded => (18, 0), Act::Exit => (19, 0),
        };
        m[WORDS + 1 + 2 * i] = k;
        m[WORDS + 2 + 2 * i] = v;
    }
}
