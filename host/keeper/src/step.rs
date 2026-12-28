// What a keeper decides: a pure function (state, event) -> actions. No clock, no files, no sockets, no memory it asks
// for. The program (main.rs) carries the actions out in the order given and hands their results back as events; the
// checker (host/test/keeper/check.ts) runs this very file, as wasm, through every order of events and deaths. Whatever
// touches the disk is done by a thread of its own, one thing after the other, and may take any time: between such an
// action and its result every other event may come.
//
// The rules it keeps:
//  - forward only: it binds its socket, claims its folder, starts the agent once, and ends when the agent has. Nothing
//    leads back, and a claim that's lost starts nothing.
//  - it holds at most `ring` bytes of output that the disk hasn't taken; when that's full the agent waits.
//  - output is counted (`size`) only once it's in the file. What the host is told is never more than what is there.
//  - messages have numbers, 1, 2, 3...: only the next one is taken, and it's taken when its file has its name. One it
//    has had is dropped, one too far ahead is a fault of the other side.
//  - one writer: the connection that said hello last with the highest host number. All others are refused.

pub const VERSION: u32 = 1;
/// No connection.
pub const NOBODY: u32 = u32::MAX;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
#[repr(u32)]
pub enum Phase { New, Binding, Claiming, Starting, Running, Draining, Ending, Gone }

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct State {
    pub phase: Phase,
    /// the highest host number that said hello, and its connection
    pub epoch: u64,
    pub writer: u32,
    /// the message being received (0: none), its length, and whether it's whole and only waits for its name
    pub part: u64,
    pub part_len: u64,
    pub naming: bool,
    /// the last message taken, the last one written whole into the agent's stdin, and the bytes between
    pub taken: u64,
    pub passed: u64,
    pub queued: u64,
    pub feeding: bool,
    /// stdin is to be closed once all is passed; it's closed
    pub closing: bool,
    pub closed: bool,
    /// the output on disk: from `first` to `size`; read from the agent but not on disk yet: `held`, in the ring; whether
    /// the disk is at it, or at deleting old output
    pub first: u64,
    pub size: u64,
    pub held: u64,
    pub saving: bool,
    pub cutting: bool,
    /// the disk takes nothing just now
    pub full: bool,
    /// messages not taken for want of room; the sender tries again
    pub refusals: u64,
    /// how the agent ended: its code, or 256 + the signal
    pub code: u32,
    /// minutes without a host and without output
    pub quiet: u32,
    /// its folder was taken away
    pub lost: bool,
    /// limits: the ring, bytes of messages waiting, bytes of output on disk, quiet minutes
    pub ring: u64,
    pub most_queued: u64,
    pub most_kept: u64,
    pub most_quiet: u32,
}

pub const START: State = State {
    phase: Phase::New, epoch: 0, writer: NOBODY, part: 0, part_len: 0, naming: false, taken: 0, passed: 0, queued: 0, feeding: false, closing: false, closed: false,
    first: 0, size: 0, held: 0, saving: false, cutting: false, full: false, refusals: 0, code: 0, quiet: 0, lost: false,
    ring: 256 << 10, most_queued: 256 << 20, most_kept: 4 << 30, most_quiet: 24 * 60,
};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Event {
    Begin,
    Bound(bool),
    Claimed(bool),
    Started(bool),
    /// from connections
    Hello { conn: u32, epoch: u64 },
    Write { conn: u32, n: u64, len: u64 },
    Close { conn: u32 },
    Signal { conn: u32, signal: u32 },
    Kept { conn: u32, to: u64 },
    Left { conn: u32 },
    /// the message being received is whole in its file (or couldn't be put there), and then has its name
    Spooled(bool),
    Accepted(bool),
    /// the message being passed is in the agent's stdin, `len` bytes; the agent takes no more input
    Fed(u64),
    StdinGone,
    /// output: read from the agent, put on disk, nothing more there after its end; old output deleted up to here
    Got(u64),
    Saved(u64),
    Drained,
    Cut(u64),
    Exited(u32),
    EndedSaved(bool),
    /// a second after something failed for want of room; a minute (is the folder still there?); told to stop (SIGTERM)
    Retry,
    Minute(bool),
    Told,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Act {
    Bind,
    Claim,
    Start,
    /// say that a higher host number was here, and hang up; say that this was no sense, and hang up; hang up
    Stale(u32),
    Senseless(u32),
    Shut(u32),
    /// take the message's bytes into a file; read them and drop them; forget what there is of it; give the file its name
    Spool,
    Skip,
    DropPart,
    Accept(u64),
    /// write message n into stdin; delete its file; close stdin
    Feed(u64),
    Forget(u64),
    CloseStdin,
    /// put what is held on disk; read what the ended agent left in the pipe; delete whole files of output up to here
    Save,
    Drain,
    CutTo(u64),
    /// tell every connection how things are (only the newest state is ever sent)
    Status,
    Kill(u32),
    SaveEnded,
    Exit,
}

#[derive(Clone, Copy)]
pub struct Acts { pub n: usize, pub a: [Act; 8] }
impl Acts {
    const fn none() -> Acts { Acts { n: 0, a: [Act::Exit; 8] } }
    fn add(&mut self, a: Act) { self.a[self.n] = a; self.n += 1; }
}

const TERM: u32 = 15;
const KILL: u32 = 9;

impl State {
    /// Whether output is to be read from the agent now. (The limit on what is kept on disk is for a host that never comes
    /// back: while there is one, it's the host's to see to. Otherwise one turn longer than the limit would stop for good)
    pub fn wants_out(&self) -> bool { self.phase == Phase::Running && self.held < self.ring && (self.writer != NOBODY || self.size - self.first < self.most_kept) }
    /// Whether a message may be handed in now (the one before is still on its way to its name).
    pub fn wants_write(&self) -> bool { self.part == 0 }
    /// Whether Retry is wanted.
    pub fn wants_retry(&self) -> bool { self.full }

    pub fn step(&mut self, e: Event) -> Acts {
        let mut o = Acts::none();
        match e {
            Event::Begin => if self.phase == Phase::New { self.phase = Phase::Binding; o.add(Act::Bind); },
            Event::Bound(ok) => if self.phase == Phase::Binding {
                if ok { self.phase = Phase::Claiming; o.add(Act::Claim); } else { self.gone(&mut o); }
            },
            Event::Claimed(ok) => if self.phase == Phase::Claiming {
                if ok { self.phase = Phase::Starting; o.add(Act::Start); } else { self.gone(&mut o); }
            },
            Event::Started(ok) => if self.phase == Phase::Starting {
                if ok { self.phase = Phase::Running; self.feed(&mut o); o.add(Act::Status); }
                else { self.code = 127; self.phase = Phase::Ending; o.add(Act::SaveEnded); }
            },

            Event::Hello { conn, epoch } => {
                // (0: somebody who only looks)
                if epoch == 0 { o.add(Act::Status); return o; }
                if epoch < self.epoch { o.add(Act::Stale(conn)); return o; }
                if self.writer != NOBODY && self.writer != conn { let old = self.writer; self.hang_up(&mut o); o.add(Act::Shut(old)); }
                self.epoch = epoch;
                self.writer = conn;
                self.quiet = 0;
                o.add(Act::Status);
            }
            Event::Write { conn, n, len } => {
                if conn != self.writer { o.add(Act::Stale(conn)); return o; }
                if n <= self.taken { o.add(Act::Skip); o.add(Act::Status); return o; }
                if n > self.taken + 1 { o.add(Act::Senseless(conn)); return o; }
                // (one alone may be longer than the limit: it would never go)
                if self.closing || self.closed || (self.queued > 0 && self.queued + len > self.most_queued) { self.refusals += 1; o.add(Act::Skip); o.add(Act::Status); return o; }
                self.part = n;
                self.part_len = len;
                o.add(Act::Spool);
            }
            Event::Spooled(ok) => if self.part != 0 {
                if ok { self.naming = true; o.add(Act::Accept(self.part)); } else { self.refuse(&mut o); }
            },
            Event::Accepted(ok) => if self.part != 0 {
                if !ok { self.refuse(&mut o); return o; }
                self.taken = self.part;
                self.queued += self.part_len;
                self.part = 0;
                self.part_len = 0;
                self.naming = false;
                o.add(Act::Status);
                self.feed(&mut o);
            },
            Event::Close { conn } => {
                if conn != self.writer { o.add(Act::Stale(conn)); return o; }
                self.closing = true;
                self.feed(&mut o);
            }
            Event::Signal { conn, signal } => {
                if conn != self.writer { o.add(Act::Stale(conn)); return o; }
                // (its own child, not waited for yet: the number can't be another process's)
                if self.phase == Phase::Running { o.add(Act::Kill(signal)); }
            }
            Event::Kept { conn, to } => {
                if conn != self.writer { o.add(Act::Stale(conn)); return o; }
                if to > self.size { o.add(Act::Senseless(conn)); } else if to > self.first && !self.cutting { self.cutting = true; o.add(Act::CutTo(to)); }
            }
            Event::Left { conn } => if conn == self.writer { self.hang_up(&mut o); self.writer = NOBODY; },

            Event::Fed(len) => if self.feeding {
                self.feeding = false;
                self.passed += 1;
                self.queued -= len;
                o.add(Act::Forget(self.passed));
                o.add(Act::Status);
                self.feed(&mut o);
            },
            Event::StdinGone => { self.feeding = false; self.closed = true; o.add(Act::Status); }

            Event::Got(k) => { self.held += k; self.quiet = 0; if !self.full { self.save(&mut o); } }
            Event::Saved(k) => {
                self.saving = false;
                self.held -= k;
                self.size += k;
                let full = k == 0 && self.held > 0;
                if k > 0 || full != self.full { o.add(Act::Status); }
                self.full = full;
                if !full { self.save(&mut o); }
                if self.held == 0 && self.phase == Phase::Draining { o.add(Act::Drain); }
            }
            Event::Cut(first) => { self.cutting = false; if first > self.first { self.first = first; o.add(Act::Status); } }

            Event::Exited(code) => if self.phase == Phase::Running {
                self.phase = Phase::Draining;
                self.code = code;
                self.feeding = false;
                self.closed = true;
                if self.held == 0 { o.add(Act::Drain); }
            },
            Event::Drained => if self.phase == Phase::Draining { self.phase = Phase::Ending; o.add(Act::SaveEnded); },
            Event::EndedSaved(ok) => if self.phase == Phase::Ending {
                if ok || self.lost { self.gone(&mut o); } else { self.full = true; }
            },

            Event::Retry => if self.full {
                self.full = false;
                if self.phase == Phase::Ending { o.add(Act::SaveEnded); } else { self.save(&mut o); }
            },
            Event::Minute(folder) => {
                if !folder {
                    // (nobody can find it any more: it ends, and the agent with it)
                    self.lost = true;
                    match self.phase { Phase::Running => o.add(Act::Kill(KILL)), _ => self.gone(&mut o) }
                } else if self.writer == NOBODY && self.phase == Phase::Running {
                    self.quiet += 1;
                    if self.quiet == self.most_quiet { o.add(Act::Kill(TERM)); } else if self.quiet > self.most_quiet { o.add(Act::Kill(KILL)); }
                }
            }
            Event::Told => if self.phase == Phase::Running { o.add(Act::Kill(TERM)); },
        }
        o
    }

    fn save(&mut self, o: &mut Acts) { if self.held > 0 && !self.saving { self.saving = true; o.add(Act::Save); } }
    fn gone(&mut self, o: &mut Acts) { self.phase = Phase::Gone; o.add(Act::Exit); }
    fn refuse(&mut self, o: &mut Acts) {
        self.part = 0;
        self.part_len = 0;
        self.naming = false;
        self.refusals += 1;
        o.add(Act::DropPart);
        o.add(Act::Status);
    }
    fn hang_up(&mut self, o: &mut Acts) {
        // (one that is whole is taken, whoever sent it is gone or not: the next writer waits for that)
        if self.part != 0 && !self.naming { self.part = 0; self.part_len = 0; o.add(Act::DropPart); }
    }
    fn feed(&mut self, o: &mut Acts) {
        if self.phase != Phase::Running || self.feeding || self.closed { return; }
        if self.passed < self.taken { self.feeding = true; o.add(Act::Feed(self.passed + 1)); }
        else if self.closing { self.closed = true; o.add(Act::CloseStdin); o.add(Act::Status); }
    }
}
