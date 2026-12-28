// The keeper: a small program that has one agent as its child and stays while the host is killed, updated, started
// again. It writes what the agent says to files, passes on the messages it's given, and says how the agent ended. What
// it decides is in step.rs (pure, checked through every order of events); here is only the carrying out. README.md has
// the folder and the words of the socket.
//   sb-keeper run [--segment=N] [--kept=N] <folder> <the agent's folder> -- program args...
//   sb-keeper end <mark> [cgroup]     ends every process with that mark, asks none of them; 0: none is left
//   sb-keeper version
//
// Two threads. The main one never touches the disk once the agent runs: it moves bytes between the agent, the host and
// fixed buffers, and waits in one poll. The other does what the disk is needed for, one job after the other. So a disk
// that stands still for a while stops nobody until the ring is full; then the agent waits at its next write.
mod step;
mod sys;

use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::os::fd::{AsRawFd, RawFd};
use std::os::unix::net::{UnixListener, UnixStream};
use std::os::unix::process::{CommandExt, ExitStatusExt};
use std::process::{exit, Child, Command, Stdio};
use std::sync::mpsc::{channel, Receiver, Sender};
use std::time::{Duration, Instant};
use step::{Act, Event, Phase, State, START, VERSION};
use sys::{PollFd, Shared, IN, OUT};

/// The most a pipe holds: after the agent's end, no more than this in it is the agent's own (a command it left running
/// may go on writing there for ever).
const PIPE: usize = 1 << 20;
/// Output that isn't on disk yet (step.rs: `ring`); a piece of a message on its way to the disk, and back from it.
const RING_SIZE: usize = 256 << 10;
const PIECE: usize = 32 << 10;
const ERR_PIECE: usize = 4 << 10;
/// What is kept of stderr: the last one or two of these.
const ERR: u64 = 256 << 10;
const CONNS: usize = 4;

static RING: Shared<RING_SIZE> = Shared::new();
static HAND_IN: Shared<PIECE> = Shared::new();
static FEED: Shared<PIECE> = Shared::new();
static STDERR: Shared<ERR_PIECE> = Shared::new();

/// What the disk thread is asked, with the part of a buffer that is its own until it answers.
enum Job {
    Save { at: usize, n: usize, size: u64 },
    Part { spool: u32 },
    PartBytes { spool: u32, n: usize },
    DropPart,
    Name { n: u64 },
    Open { n: u64 },
    Piece,
    Forget { n: u64 },
    Cut { first: u64, to: u64 },
    Err { n: usize },
    Ended { text: String },
    Folder,
}
enum Done { Is(Event), Part { spool: u32, ok: bool }, Piece(io::Result<usize>), Err }

enum Mode { Head, Spool(u64), Skip(u64) }
struct Conn { s: UnixStream, inb: [u8; 256], have: usize, mode: Mode, hello: bool, dirty: bool, outb: [u8; 160], outn: usize, shut: bool }

struct Keeper {
    st: State,
    args: Vec<String>,
    dir: String,
    listener: Option<UnixListener>,
    child: Option<Child>,
    /// (the agent's ends; None: closed)
    stdin: Option<RawFd>,
    out: Option<File>,
    err: Option<File>,
    err_busy: bool,
    disk: Sender<Job>,
    done: Receiver<Done>,
    /// where in the ring the bytes that aren't on disk yet begin; how full it was lately; how many of the ended agent's were read
    off: usize,
    high: u64,
    drained: usize,
    /// messages being received are numbered, so that what comes back late of one that was given up is known; how many
    /// answers of the disk about them are awaited (the piece is its own till there are none)
    spool: u32,
    part_busy: u32,
    /// the message being passed: its piece here (from, to), whether the next is being read, how much was passed
    feeding: bool,
    piece: (usize, usize),
    piece_busy: bool,
    fed: u64,
    conns: [Option<Box<Conn>>; CONNS],
    #[cfg(feature = "die")]
    acts: u32,
}

fn main() {
    let mut a = std::env::args().skip(1);
    match a.next().as_deref() {
        Some("run") => run(a.collect()),
        Some("end") => { let mark = a.next().unwrap_or_default(); exit(end(&mark, a.next())) }
        // (a process by its number, and by when it began as `began` and `agent` say it: 0, it is that one; 1, it isn't, or nobody)
        Some(what @ ("is" | "kill")) => {
            let mut n = || a.next().and_then(|s| s.parse::<u64>().ok()).filter(|n| *n > 1);
            let (Some(pid), Some(at)) = (n().and_then(|p| u32::try_from(p).ok()).filter(|p| *p <= i32::MAX as u32), n()) else { exit(2) };
            exit(if if what == "is" { sys::began(pid) == Some(at) } else { sys::end_one(pid, at) } { 0 } else { 1 })
        }
        Some("version") => println!("{VERSION}"),
        _ => { eprintln!("sb-keeper run <folder> <cwd> -- program args... | end <mark> [cgroup] | is <pid> <start> | kill <pid> <start> | version"); exit(2) }
    }
}

fn run(args: Vec<String>) {
    let (mut segment, mut st, mut args) = (8u64 << 20, START, args);
    st.ring = RING_SIZE as u64;
    while let Some((k, v)) = args.first().filter(|a| a.starts_with("--")).and_then(|a| a.split_once('=')).map(|(k, v)| (k.to_string(), v.parse::<u64>().ok())) {
        if let Some(n) = v.filter(|n| *n > 0) { match k.as_str() { "--segment" => segment = n, "--kept" => st.most_kept = n, "--ring" => st.ring = n.min(RING_SIZE as u64), _ => {} } }
        args.remove(0);
    }
    if args.len() < 4 || args[2] != "--" { exit(2); }
    // (its folder is where it is from now on: short names for the socket, and nothing if it was taken away)
    if std::env::set_current_dir(&args[0]).is_err() { exit(3); }
    let dir = args[1].clone();
    sys::own_session();
    let Ok(sig) = sys::signals() else { exit(4) };
    let ((disk, jobs), (tell, done)) = (channel(), channel());
    if std::thread::Builder::new().stack_size(64 << 10).spawn(move || Disk { segment, file: None, file_at: 0, part: None, feed: None, err: None, err_size: 0 }.serve(jobs, tell)).is_err() { exit(4); }
    let mut k = Keeper {
        st, args: args.split_off(3), dir, listener: None, child: None, stdin: None, out: None, err: None, err_busy: false, disk, done, off: 0, high: 0, drained: 0, spool: 0, part_busy: 0,
        feeding: false, piece: (0, 0), piece_busy: false, fed: 0, conns: [None, None, None, None],
        #[cfg(feature = "die")]
        acts: 0,
    };
    k.fire(Event::Begin);
    k.serve(sig);
}

/// The name of the file with the output from byte `at` on (they sort by it).
fn segment_name(at: u64) -> String { format!("out.{at:015}") }
/// Written whole or not at all.
fn put(name: &str, text: &str) -> io::Result<()> {
    let tmp = format!("{name}.tmp");
    fs::write(&tmp, text)?;
    fs::rename(&tmp, name)
}
fn again(e: &io::Error) -> bool { matches!(e.kind(), io::ErrorKind::WouldBlock | io::ErrorKind::Interrupted) }

struct Disk { segment: u64, file: Option<File>, file_at: u64, part: Option<File>, feed: Option<File>, err: Option<File>, err_size: u64 }
impl Disk {
    fn serve(mut self, jobs: Receiver<Job>, tell: Sender<Done>) {
        for j in jobs {
            #[cfg(feature = "die")]
            stall();
            // (safety: the main thread has handed over just these bytes, and takes them back with the answer)
            let d = match j {
                Job::Save { at, n, size } => Some(Done::Is(Event::Saved(self.save(unsafe { RING.part(at, n) }, size) as u64))),
                Job::Part { spool } => { self.part = File::create("in.part").ok(); Some(Done::Part { spool, ok: self.part.is_some() }) }
                Job::PartBytes { spool, n } => Some(Done::Part { spool, ok: self.part.as_mut().is_some_and(|f| f.write_all(unsafe { HAND_IN.part(0, n) }).is_ok()) }),
                Job::DropPart => { self.part = None; let _ = fs::remove_file("in.part"); None }
                Job::Name { n } => { self.part = None; Some(Done::Is(Event::Accepted(fs::rename("in.part", format!("in.{n}")).is_ok()))) }
                Job::Open { n } => match File::open(format!("in.{n}")) { Ok(f) => { self.feed = Some(f); Some(self.piece()) } Err(e) => Some(Done::Piece(Err(e))) },
                Job::Piece => Some(self.piece()),
                Job::Forget { n } => { let _ = fs::remove_file(format!("in.{n}")); None }
                Job::Cut { first, to } => Some(Done::Is(Event::Cut(cut(first, to)))),
                Job::Err { n } => { self.stderr(unsafe { STDERR.part(0, n) }); Some(Done::Err) }
                Job::Ended { text } => Some(Done::Is(Event::EndedSaved(put("ended", &text).is_ok()))),
                Job::Folder => Some(Done::Is(Event::Minute(fs::symlink_metadata("began").is_ok()))),
            };
            if let Some(d) = d { if tell.send(d).is_err() { return; } sys::wake(); }
        }
    }
    /// One write; how much of it is in the file now.
    fn save(&mut self, b: &[u8], size: u64) -> usize {
        if self.file.is_none() || size - self.file_at >= self.segment {
            let Ok(f) = OpenOptions::new().create(true).append(true).open(segment_name(size)) else { return 0 };
            self.file = Some(f);
            self.file_at = size;
        }
        self.file.as_mut().and_then(|f| f.write(b).ok()).unwrap_or(0)
    }
    fn piece(&mut self) -> Done { Done::Piece(self.feed.as_mut().map_or(Ok(0), |f| f.read(unsafe { FEED.part(0, PIECE) }))) }
    /// stderr: its last part, and nothing depends on it.
    fn stderr(&mut self, b: &[u8]) {
        if self.err.is_none() || self.err_size >= ERR { let _ = fs::rename("err", "err.1"); self.err = File::create("err").ok(); self.err_size = 0; }
        if let Some(f) = &mut self.err { let _ = f.write(b); }
        self.err_size += b.len() as u64;
    }
}
/// Delete the files whose output is all before `to`, never the newest. Where the output on disk begins now.
fn cut(mut first: u64, to: u64) -> u64 {
    let mut at: Vec<u64> = fs::read_dir(".").into_iter().flatten().flatten().filter_map(|d| d.file_name().to_str()?.strip_prefix("out.")?.parse().ok()).collect();
    at.sort_unstable();
    for w in at.windows(2) { if w[1] > to || fs::remove_file(segment_name(w[0])).is_err() { break; } first = w[1]; }
    first
}
/// Tests: while the file SB_KEEPER_STALL names is there, the disk stands still.
#[cfg(feature = "die")]
fn stall() { if let Ok(f) = std::env::var("SB_KEEPER_STALL") { while fs::metadata(&f).is_ok() { std::thread::sleep(Duration::from_millis(20)); } } }

impl Keeper {
    /// One event, its actions in their order, then what came of them.
    fn fire(&mut self, first: Event) {
        let mut q = [first; 8];
        let (mut at, mut n) = (0, 1);
        while at < n {
            let acts = self.st.step(q[at % 8]);
            at += 1;
            for a in &acts.a[..acts.n] {
                #[cfg(feature = "die")]
                { self.acts += 1; if std::env::var("SB_KEEPER_DIE").ok().and_then(|v| v.parse().ok()) == Some(self.acts) { sys::send(std::process::id(), sys::SIGKILL); } }
                if let Some(e) = self.act(*a) { q[n % 8] = e; n += 1; }
            }
        }
    }
    fn ask(&self, j: Job) { let _ = self.disk.send(j); }

    fn act(&mut self, a: Act) -> Option<Event> {
        match a {
            // (these three are before there is an agent: here and now)
            Act::Bind => Some(Event::Bound(match UnixListener::bind("s") { Ok(l) => { let _ = l.set_nonblocking(true); self.listener = Some(l); true } Err(_) => false })),
            Act::Claim => {
                let me = std::process::id();
                let text = format!("keeper {VERSION} {me} {} {}\n", sys::began(me).unwrap_or(0), sys::boot());
                // (a link: whole at once, and only if nobody was first)
                Some(Event::Claimed(fs::write("began.tmp", text).and_then(|_| fs::hard_link("began.tmp", "began")).is_ok()))
            }
            Act::Start => Some(Event::Started(match self.start() { Ok(()) => true, Err(e) => { let _ = fs::write("err", format!("{}: {e}\n", self.args[0])); false } })),

            Act::Stale(c) => { self.last_word(c, format!("stale {}\n", self.st.epoch)); None }
            Act::Senseless(c) => { self.last_word(c, "no\n".into()); None }
            Act::Shut(c) => { if let Some(c) = &mut self.conns[c as usize] { c.shut = true; } None }
            Act::Status => { for c in self.conns.iter_mut().flatten() { if c.hello { c.dirty = true; } } None }

            Act::Spool => {
                self.spool = self.spool.wrapping_add(1);
                if let Some(c) = &mut self.conns[self.st.writer as usize] { c.mode = Mode::Spool(self.st.part_len); }
                self.part_busy += 1;
                self.ask(Job::Part { spool: self.spool });
                None
            }
            // (the message's bytes are dropped unless the answer to it was Spool: see `line`)
            Act::Skip => None,
            Act::DropPart => { self.spool = self.spool.wrapping_add(1); self.ask(Job::DropPart); None }
            Act::Accept(n) => { self.ask(Job::Name { n }); None }
            Act::Feed(n) => { self.feeding = true; self.piece = (0, 0); self.piece_busy = true; self.fed = 0; self.ask(Job::Open { n }); None }
            Act::Forget(n) => { self.ask(Job::Forget { n }); None }
            Act::CloseStdin => { self.close_stdin(); None }

            Act::Save => {
                // (as much as lies in one piece)
                let (n, cap) = (self.st.held as usize, self.st.ring as usize);
                self.ask(Job::Save { at: self.off, n: n.min(cap - self.off), size: self.st.size });
                None
            }
            Act::Drain => Some(if self.drained >= PIPE { Event::Drained } else { match self.read_out() { n if n > 0 => { self.drained += n; Event::Got(n as u64) } _ => Event::Drained } }),
            Act::CutTo(to) => { self.ask(Job::Cut { first: self.st.first, to }); None }
            Act::Kill(s) => { if let Some(c) = &self.child { sys::send(c.id(), s as i32); } None }
            Act::SaveEnded => {
                let s = &self.st;
                let (code, sig) = if s.code >= 256 { (0, s.code - 256) } else { (s.code, 0) };
                self.ask(Job::Ended { text: format!("ended {code} {sig} {} {} {}\n", s.size, s.taken, s.passed) });
                None
            }
            Act::Exit => exit(0),
        }
    }

    fn start(&mut self) -> io::Result<()> {
        let me = std::process::id();
        let mut c = Command::new(&self.args[0]);
        c.args(&self.args[1..]).current_dir(&self.dir).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
        // (std's closure runs in the child, which has one thread)
        unsafe { c.pre_exec(move || sys::in_child(me)); }
        let mut child = c.spawn()?;
        // (for whoever looks; ending goes by the mark and the cgroup)
        let _ = put("agent", &format!("{} {}\n", child.id(), sys::began(child.id()).unwrap_or(0)));
        self.out = child.stdout.take().map(|f| File::from(std::os::fd::OwnedFd::from(f)));
        self.err = child.stderr.take().map(|f| File::from(std::os::fd::OwnedFd::from(f)));
        self.stdin = child.stdin.as_ref().map(|f| f.as_raw_fd());
        for fd in [self.out.as_ref().map(|f| f.as_raw_fd()), self.err.as_ref().map(|f| f.as_raw_fd()), self.stdin].into_iter().flatten() { sys::nonblocking(fd); }
        self.child = Some(child);
        Ok(())
    }
    fn close_stdin(&mut self) { self.stdin = None; self.feeding = false; if let Some(c) = &mut self.child { c.stdin = None; } }
    fn last_word(&mut self, c: u32, text: String) {
        if let Some(c) = &mut self.conns[c as usize] { let _ = c.s.write(text.as_bytes()); c.shut = true; }
    }

    fn serve(&mut self, mut sig: File) {
        let t0 = Instant::now();
        let (mut minutes, mut retry): (u64, Option<Instant>) = (0, None);
        loop {
            // what to wait for: 0 signals and the disk, 1 new connections, 2 output, 3 stderr, 4 stdin, then the connections
            let mut p = [PollFd { fd: -1, events: 0, revents: 0 }; 5 + CONNS];
            let mut on = |i: usize, fd: Option<RawFd>, events: i16| if let Some(fd) = fd { p[i] = PollFd { fd, events, revents: 0 }; };
            on(0, Some(sig.as_raw_fd()), IN);
            on(1, self.listener.as_ref().map(|l| l.as_raw_fd()), IN);
            on(2, self.out.as_ref().filter(|_| self.st.wants_out()).map(|f| f.as_raw_fd()), IN);
            on(3, self.err.as_ref().filter(|_| !self.err_busy).map(|f| f.as_raw_fd()), IN);
            on(4, self.stdin.filter(|_| self.piece.0 < self.piece.1), OUT);
            for (i, c) in self.conns.iter().enumerate() {
                let Some(c) = c else { continue };
                // (nothing is read from one that has a piece with the disk, or whose next message has to wait: `reads`. A
                // connection that ends is still heard of)
                on(5 + i, Some(c.s.as_raw_fd()), if self.reads(c) { IN } else { 0 } | if c.dirty || c.outn > 0 { OUT } else { 0 });
            }
            let minute = Duration::from_secs(60 * (minutes + 1)).saturating_sub(t0.elapsed());
            let second = if self.st.wants_retry() { retry.get_or_insert_with(|| Instant::now() + Duration::from_secs(1)).saturating_duration_since(Instant::now()) } else { retry = None; minute };
            sys::wait(&mut p, minute.min(second).as_millis() as i32 + 1);

            if t0.elapsed() >= Duration::from_secs(60 * (minutes + 1)) {
                minutes = t0.elapsed().as_secs() / 60;
                self.ask(Job::Folder);
                // (after a burst its memory goes back)
                if self.st.held == 0 { if self.high > PIPE as u64 / 16 { unsafe { RING.give_back(); } } self.high = 0; }
            }
            if retry.is_some_and(|t| Instant::now() >= t) { retry = None; self.fire(Event::Retry); }
            if p[2].revents != 0 && self.st.wants_out() { let n = self.read_out(); if n > 0 { self.fire(Event::Got(n as u64)); } }
            if p[3].revents != 0 { self.read_err(); }
            if p[4].revents != 0 { self.feed_some(); }
            for i in 0..CONNS { if p[5 + i].revents != 0 { self.talk(i, p[5 + i].revents); } }
            if p[1].revents != 0 { self.accept(); }
            if p[0].revents != 0 {
                let mut b = [0u8; 64];
                let n = sig.read(&mut b).unwrap_or(0);
                while let Ok(d) = self.done.try_recv() { self.did(d); }
                if b[..n].iter().any(|s| *s != 0 && *s as i32 != sys::SIGCHLD) { self.fire(Event::Told); }
                if let Some(Ok(Some(s))) = self.child.as_mut().map(|c| c.try_wait()) {
                    if self.st.phase == Phase::Running { self.fire(Event::Exited(s.code().map(|c| c as u32).unwrap_or(256 + s.signal().unwrap_or(0) as u32))); }
                }
            }
            for i in 0..CONNS {
                if self.conns[i].as_ref().is_some_and(|c| c.shut) { self.conns[i] = None; if self.st.writer == i as u32 { self.fire(Event::Left { conn: i as u32 }); } }
            }
        }
    }

    /// The disk has done something.
    fn did(&mut self, d: Done) {
        match d {
            Done::Is(e) => {
                if let Event::Saved(k) = e {
                    // (empty: from the beginning again, so that little output needs little of the ring)
                    self.off = if k == self.st.held { 0 } else { (self.off + k as usize) % self.st.ring as usize };
                }
                self.fire(e);
            }
            Done::Err => self.err_busy = false,
            Done::Part { spool, ok } => {
                self.part_busy -= 1;
                if spool != self.spool || self.st.part == 0 { return; }
                let w = self.st.writer as usize;
                let Some(c) = self.conns.get_mut(w).and_then(|c| c.as_mut()) else { return };
                let Mode::Spool(left) = c.mode else { return };
                if !ok { c.mode = if left > 0 { Mode::Skip(left) } else { Mode::Head }; self.fire(Event::Spooled(false)); }
                else if left == 0 { c.mode = Mode::Head; self.fire(Event::Spooled(true)); }
            }
            Done::Piece(r) => {
                self.piece_busy = false;
                if !self.feeding { return; }
                match r {
                    Ok(0) => { self.feeding = false; let n = self.fed; self.fire(Event::Fed(n)); }
                    Ok(n) => self.piece = (0, n),
                    Err(_) => { self.close_stdin(); self.fire(Event::StdinGone); }
                }
            }
        }
        // (what was read of a connection already may have waited for this)
        for i in 0..CONNS { self.parse(i); }
    }

    /// Output into the ring's next free part; how much came.
    fn read_out(&mut self) -> usize {
        let (cap, held) = (self.st.ring as usize, self.st.held as usize);
        let at = (self.off + held) % cap;
        let n = if at < self.off { self.off - at } else { cap - at }.min(cap - held);
        // (safety: bytes that aren't held are nobody's but this thread's)
        match self.out.as_mut().map(|f| f.read(unsafe { RING.part(at, n) })) {
            Some(Ok(n)) if n > 0 => { self.high = self.high.max((held + n) as u64); n }
            Some(Err(e)) if again(&e) => 0,
            _ => { self.out = None; 0 }
        }
    }
    fn read_err(&mut self) {
        match self.err.as_mut().map(|f| f.read(unsafe { STDERR.part(0, ERR_PIECE) })) {
            Some(Ok(n)) if n > 0 => { self.err_busy = true; self.ask(Job::Err { n }); }
            Some(Err(e)) if again(&e) => {}
            _ => self.err = None,
        }
    }

    /// As much of the message being passed as the agent takes now.
    fn feed_some(&mut self) {
        let (from, to) = self.piece;
        let w = self.child.as_mut().and_then(|c| c.stdin.as_mut()).map(|s| s.write(unsafe { FEED.part(from, to - from) }));
        match w {
            Some(Ok(n)) => { self.piece.0 += n; self.fed += n as u64; if self.piece.0 == to { self.piece = (0, 0); self.piece_busy = true; self.ask(Job::Piece); } }
            Some(Err(e)) if again(&e) => {}
            _ => { self.piece = (0, 0); self.close_stdin(); self.fire(Event::StdinGone); }
        }
    }

    fn accept(&mut self) {
        let Some(Ok((s, _))) = self.listener.as_ref().map(|l| l.accept()) else { return };
        let _ = s.set_nonblocking(true);
        // (no room: one that never said hello goes first, then one that only looks; the writer never)
        let w = self.st.writer;
        let Some(i) = (0..CONNS).find(|i| self.conns[*i].is_none())
            .or_else(|| (0..CONNS).find(|i| *i as u32 != w && self.conns[*i].as_ref().is_some_and(|c| !c.hello)))
            .or_else(|| (0..CONNS).find(|i| *i as u32 != w)) else { return };
        self.conns[i] = Some(Box::new(Conn { s, inb: [0; 256], have: 0, mode: Mode::Head, hello: false, dirty: false, outb: [0; 160], outn: 0, shut: false }));
    }

    /// Whether anything is to be read from this connection now.
    fn reads(&self, c: &Conn) -> bool { if let Mode::Spool(_) = c.mode { self.part_busy == 0 } else { c.have < c.inb.len() } }

    fn talk(&mut self, i: usize, ready: i16) {
        if ready & OUT != 0 { self.tell(i); }
        if ready & !OUT == 0 { return; }
        let busy = self.part_busy > 0;
        let Some(c) = self.conns[i].as_ref() else { return };
        // (its end, though nothing is read from it now: what it still had to say isn't heard, and it says it again)
        if !self.reads(c) { if ready & !(IN | OUT) != 0 { self.conns[i].as_mut().unwrap().shut = true; } return; }
        let c = self.conns[i].as_mut().unwrap();
        // a message's bytes go straight to the piece for the disk
        if let (Mode::Spool(left), 0, false) = (&c.mode, c.have, busy) {
            let n = (*left).min(PIECE as u64) as usize;
            match c.s.read(unsafe { HAND_IN.part(0, n) }) {
                Ok(n) if n > 0 => { c.mode = Mode::Spool(*left - n as u64); self.part_busy += 1; let spool = self.spool; self.ask(Job::PartBytes { spool, n }); }
                Err(e) if again(&e) => {}
                _ => c.shut = true,
            }
            return;
        }
        match c.s.read(&mut c.inb[c.have..]) {
            Ok(n) if n > 0 => c.have += n,
            Err(e) if again(&e) => return,
            _ => { c.shut = true; return; }
        }
        self.parse(i);
    }

    /// What was read of a connection: lines, and the bytes after a `write`.
    fn parse(&mut self, i: usize) {
        loop {
            let (busy, free) = (self.part_busy > 0, self.st.wants_write());
            let Some(c) = &mut self.conns[i] else { return };
            if c.shut || c.have == 0 { return; }
            let used = match c.mode {
                Mode::Head => {
                    // (the message before it is on its way to its name; everything else goes on)
                    if !free && c.inb.starts_with(b"write") { return; }
                    let Some(end) = c.inb[..c.have].iter().position(|b| *b == b'\n') else { if c.have > 100 { c.shut = true; } return };
                    let mut l = [0u8; 256];
                    l[..end].copy_from_slice(&c.inb[..end]);
                    self.eat(i, end + 1);
                    self.line(i, &l[..end]);
                    continue;
                }
                Mode::Spool(left) => {
                    if busy { return; }
                    let n = left.min(c.have as u64) as usize;
                    if n == 0 { return; }
                    unsafe { HAND_IN.part(0, n) }.copy_from_slice(&c.inb[..n]);
                    c.mode = Mode::Spool(left - n as u64);
                    self.part_busy += 1;
                    self.ask(Job::PartBytes { spool: self.spool, n });
                    n
                }
                Mode::Skip(left) => {
                    let n = left.min(c.have as u64) as usize;
                    c.mode = if left == n as u64 { Mode::Head } else { Mode::Skip(left - n as u64) };
                    n
                }
            };
            self.eat(i, used);
        }
    }
    fn eat(&mut self, i: usize, n: usize) { if let Some(c) = &mut self.conns[i] { c.inb.copy_within(n..c.have, 0); c.have -= n; } }

    fn line(&mut self, i: usize, l: &[u8]) {
        let conn = i as u32;
        let mut w = std::str::from_utf8(l).unwrap_or("").split(' ');
        let verb = w.next().unwrap_or("");
        let mut num = || w.next().and_then(|s| s.parse::<u64>().ok());
        let e = match verb {
            "hello" => num().map(|epoch| Event::Hello { conn, epoch }),
            "write" => num().and_then(|n| num().map(|len| Event::Write { conn, n, len })),
            "close" => Some(Event::Close { conn }),
            "signal" => num().filter(|s| (1..32).contains(s)).map(|s| Event::Signal { conn, signal: s as u32 }),
            "kept" => num().map(|to| Event::Kept { conn, to }),
            _ => None,
        };
        let Some(e) = e else { self.last_word(conn, "no\n".into()); return };
        if let Some(c) = &mut self.conns[i] {
            if let Event::Hello { .. } = e { c.hello = true; }
            if let Event::Write { len, .. } = e { c.mode = if len > 0 { Mode::Skip(len) } else { Mode::Head }; }
        }
        self.fire(e);
    }

    /// The newest state, when the connection takes it: a slow reader costs one line, not a queue.
    fn tell(&mut self, i: usize) {
        let s = self.st;
        let Some(c) = &mut self.conns[i] else { return };
        if c.outn == 0 && c.dirty {
            c.dirty = false;
            let mut b = &mut c.outb[..];
            let all = b.len();
            let _ = writeln!(b, "s {VERSION} {} {} {} {} {} {}{}{}.", s.taken, s.passed, s.first, s.size, s.refusals, if s.full { "f" } else { "" }, if s.closed { "c" } else { "" }, if s.size - s.first >= s.most_kept { "k" } else { "" });
            c.outn = all - b.len();
        }
        match c.s.write(&c.outb[..c.outn]) {
            Ok(n) => { c.outb.copy_within(n..c.outn, 0); c.outn -= n; }
            Err(e) if again(&e) => {}
            Err(_) => c.shut = true,
        }
    }
}

/// A cgroup of an agent's own (host/src/share.ts agentsShare), and no other: what's told here may be a copy's, or wrong.
fn is_agents(g: &str) -> bool {
    let mut end = g.rsplit('/');
    g.starts_with("/sys/fs/cgroup/") && !g.split('/').any(|p| p == "..")
        && end.next().is_some_and(|u| u.starts_with("sagebrush-agent-") && u.ends_with(".scope")) && end.next() == Some("sagebrush-agents.slice")
}

/// End everything that has the mark, without asking any of it: the cgroup at once where there is one, then whatever is
/// left by its environment, until two looks in a row find nothing.
fn end(mark: &str, cgroup: Option<String>) -> i32 {
    // (a short mark could be somebody else's)
    if !mark.starts_with("SB_KEEPER=") || mark.len() < 26 { return 2; }
    if let Some(g) = cgroup.filter(|g| is_agents(g)) { let _ = fs::write(format!("{g}/cgroup.kill"), "1"); }
    let mut clean = 0;
    for i in 0..200 {
        if sys::end_marked(mark, std::process::id()) == 0 { clean += 1; if clean == 2 { return 0; } } else { clean = 0; }
        std::thread::sleep(Duration::from_millis(if i < 20 { 5 } else { 50 }));
    }
    1
}
