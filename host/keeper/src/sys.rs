// The system calls std has no word for. All of the keeper's `unsafe` is here.
use std::fs::File;
use std::io;
#[cfg(target_os = "linux")]
use std::os::fd::AsRawFd;
use std::os::fd::{FromRawFd, RawFd};
use std::sync::atomic::{AtomicI32, Ordering};

#[repr(C)]
#[derive(Clone, Copy)]
pub struct PollFd { pub fd: i32, pub events: i16, pub revents: i16 }
pub const IN: i16 = 1;
pub const OUT: i16 = 4;

#[cfg(target_os = "linux")]
type Nfds = u64;
#[cfg(not(target_os = "linux"))]
type Nfds = u32;

extern "C" {
    fn poll(fds: *mut PollFd, n: Nfds, ms: i32) -> i32;
    fn pipe(fds: *mut i32) -> i32;
    fn fcntl(fd: i32, cmd: i32, ...) -> i32;
    fn signal(sig: i32, handler: usize) -> usize;
    fn kill(pid: i32, sig: i32) -> i32;
    fn setsid() -> i32;
    fn getppid() -> i32;
    fn getuid() -> u32;
    fn umask(m: u32) -> u32;
    fn write(fd: i32, p: *const std::ffi::c_void, n: usize) -> isize;
}
pub const SIGHUP: i32 = 1;
pub const SIGINT: i32 = 2;
pub const SIGKILL: i32 = 9;
pub const SIGPIPE: i32 = 13;
pub const SIGTERM: i32 = 15;
#[cfg(target_os = "linux")]
pub const SIGCHLD: i32 = 17;
#[cfg(not(target_os = "linux"))]
pub const SIGCHLD: i32 = 20;
#[cfg(target_os = "linux")]
const O_NONBLOCK: i32 = 0o4000;
#[cfg(not(target_os = "linux"))]
const O_NONBLOCK: i32 = 4;

/// A buffer both threads use: which part is whose is said by what they send each other. Its pages are the program's only
/// from the moment they're written to.
pub struct Shared<const N: usize>(std::cell::UnsafeCell<[u8; N]>);
unsafe impl<const N: usize> Sync for Shared<N> {}
impl<const N: usize> Shared<N> {
    pub const fn new() -> Self { Shared(std::cell::UnsafeCell::new([0; N])) }
    /// Safety: whoever calls has been handed bytes `at..at + n`, and nobody else has them now.
    #[allow(clippy::mut_from_ref)]
    pub unsafe fn part(&self, at: usize, n: usize) -> &mut [u8] { assert!(at + n <= N); std::slice::from_raw_parts_mut((self.0.get() as *mut u8).add(at), n) }
    /// Its pages back to the system (nobody may have any part of it).
    pub unsafe fn give_back(&self) {
        extern "C" { fn madvise(p: *mut std::ffi::c_void, n: usize, how: i32) -> i32; }
        let (p, page) = (self.0.get() as usize, 16384);
        let from = p.next_multiple_of(page);
        if p + N > from + page { madvise(from as *mut _, (p + N - from) / page * page, if cfg!(target_os = "linux") { 4 } else { 5 }); }
    }
}

/// Wait for any of them, at most `ms`.
pub fn wait(fds: &mut [PollFd], ms: i32) { if unsafe { poll(fds.as_mut_ptr(), fds.len() as Nfds, ms) } < 0 { for f in fds { f.revents = 0; } } }
pub fn nonblocking(fd: RawFd) { unsafe { let f = fcntl(fd, 3); fcntl(fd, 4, f | O_NONBLOCK); } }

static WAKE: AtomicI32 = AtomicI32::new(-1);
extern "C" fn on_signal(sig: i32) { let b = [sig as u8]; unsafe { write(WAKE.load(Ordering::Relaxed), b.as_ptr() as *const _, 1); } }

/// Wakes the main thread (0 isn't a signal).
pub fn wake() { on_signal(0); }

/// The signals this program hears, as bytes to read. A terminal's or a session's end isn't its end.
pub fn signals() -> io::Result<File> {
    let mut p = [0i32; 2];
    if unsafe { pipe(p.as_mut_ptr()) } != 0 { return Err(io::Error::last_os_error()); }
    for fd in p { nonblocking(fd); unsafe { fcntl(fd, 2, 1); } }
    WAKE.store(p[1], Ordering::Relaxed);
    let h = on_signal as extern "C" fn(i32) as usize;
    unsafe { signal(SIGCHLD, h); signal(SIGTERM, h); signal(SIGINT, h); signal(SIGHUP, 1); signal(SIGPIPE, 1); Ok(File::from_raw_fd(p[0])) }
}
pub fn own_session() { unsafe { setsid(); umask(0o077); } }
pub fn send(pid: u32, sig: i32) -> bool { pid > 1 && unsafe { kill(pid as i32, sig) } == 0 }

/// In the child, before it becomes the agent: it ends when the keeper does (Linux), signals are as usual, and a keeper
/// that is gone already starts nothing.
pub fn in_child(keeper: u32) -> io::Result<()> {
    unsafe {
        for s in [SIGHUP, SIGPIPE, SIGCHLD, SIGTERM, SIGINT] { signal(s, 0); }
        #[cfg(target_os = "linux")]
        {
            extern "C" { fn prctl(op: i32, ...) -> i32; }
            prctl(1, SIGKILL as u64, 0u64, 0u64, 0u64);
        }
        if getppid() != keeper as i32 { return Err(io::Error::from_raw_os_error(3)); }
    }
    Ok(())
}

/// A process as this computer knows it: its number and when it began (a number comes back, both together don't).
#[cfg(target_os = "linux")]
pub fn began(pid: u32) -> Option<u64> {
    let s = std::fs::read_to_string(format!("/proc/{pid}/stat")).ok()?;
    let rest = &s[s.rfind(')')? + 2..];
    if rest.starts_with(['Z', 'X']) { return None; }
    rest.split(' ').nth(19)?.parse().ok()
}
#[cfg(target_os = "linux")]
pub fn boot() -> String { std::fs::read_to_string("/proc/sys/kernel/random/boot_id").map(|s| s.trim().to_string()).unwrap_or_else(|_| "-".into()) }

/// End this one process, if it began then: never another that has its number since. Whether it was that one.
#[cfg(target_os = "linux")]
pub fn end_one(pid: u32, at: u64) -> bool {
    extern "C" { fn syscall(n: i64, ...) -> i64; }
    // (held before it's looked at, as below)
    let fd = unsafe { syscall(434, pid as i64, 0i64) } as i32;
    let held = if fd >= 0 { Some(unsafe { File::from_raw_fd(fd) }) } else { None };
    if began(pid) != Some(at) { return false; }
    match held {
        Some(f) => unsafe { syscall(424, f.as_raw_fd() as i64, SIGKILL as i64, 0i64, 0i64) == 0 },
        None => send(pid, SIGKILL),
    }
}
#[cfg(target_os = "macos")]
pub fn end_one(pid: u32, at: u64) -> bool { began(pid) == Some(at) && send(pid, SIGKILL) }

/// End every process of this user that has `mark` in its environment. How many there were that live.
/// (Linux: held by a pidfd before it's looked at, so it can't be another process that is ended.)
#[cfg(target_os = "linux")]
pub fn end_marked(mark: &str, own: u32) -> usize {
    use std::os::unix::fs::MetadataExt;
    extern "C" { fn syscall(n: i64, ...) -> i64; }
    let me = unsafe { getuid() };
    let mut n = 0;
    let Ok(all) = std::fs::read_dir("/proc") else { return usize::MAX };
    for d in all.flatten() {
        let Some(pid) = d.file_name().to_str().and_then(|s| s.parse::<u32>().ok()) else { continue };
        if pid == own || d.metadata().map(|m| m.uid() != me).unwrap_or(true) { continue; }
        let fd = unsafe { syscall(434, pid as i64, 0i64) } as i32;
        let held = if fd >= 0 { Some(unsafe { File::from_raw_fd(fd) }) } else { None };
        if !has_mark(pid, mark) || began(pid).is_none() { continue; }
        n += 1;
        match held {
            Some(f) => { unsafe { syscall(424, f.as_raw_fd() as i64, SIGKILL as i64, 0i64, 0i64); } }
            // (a kernel without pidfd)
            None => { send(pid, SIGKILL); }
        }
    }
    n
}
#[cfg(target_os = "linux")]
fn has_mark(pid: u32, mark: &str) -> bool {
    std::fs::read(format!("/proc/{pid}/environ")).map(|e| e.split(|b| *b == 0).any(|v| v == mark.as_bytes())).unwrap_or(false)
}

#[cfg(target_os = "macos")]
mod mac {
    use std::ffi::c_void;
    #[repr(C)]
    pub struct BsdInfo { pub head: [u32; 12], pub comm: [u8; 48], pub rest: [u32; 6], pub start_s: u64, pub start_us: u64 }
    extern "C" {
        pub fn proc_pidinfo(pid: i32, flavor: i32, arg: u64, buf: *mut c_void, n: i32) -> i32;
        pub fn proc_listallpids(buf: *mut c_void, n: i32) -> i32;
        pub fn sysctl(name: *mut i32, n: u32, old: *mut c_void, oldn: *mut usize, new: *mut c_void, newn: usize) -> i32;
    }
    pub fn info(pid: u32) -> Option<BsdInfo> {
        let mut i: BsdInfo = unsafe { std::mem::zeroed() };
        let n = std::mem::size_of::<BsdInfo>() as i32;
        if unsafe { proc_pidinfo(pid as i32, 3, 0, &mut i as *mut _ as *mut c_void, n) } != n { None } else { Some(i) }
    }
}
#[cfg(target_os = "macos")]
pub fn began(pid: u32) -> Option<u64> {
    // (5: a zombie)
    mac::info(pid).filter(|i| i.head[1] != 5).map(|i| i.start_s * 1_000_000 + i.start_us)
}
#[cfg(target_os = "macos")]
pub fn boot() -> String {
    let (mut name, mut t, mut n) = ([1i32, 21], [0u64; 2], 16usize);
    unsafe { mac::sysctl(name.as_mut_ptr(), 2, t.as_mut_ptr() as *mut _, &mut n, std::ptr::null_mut(), 0); }
    t[0].to_string()
}
#[cfg(target_os = "macos")]
pub fn end_marked(mark: &str, own: u32) -> usize {
    let me = unsafe { getuid() };
    let mut pids = vec![0i32; 1 << 16];
    let n = unsafe { mac::proc_listallpids(pids.as_mut_ptr() as *mut _, (pids.len() * 4) as i32) };
    if n <= 0 { return usize::MAX; }
    let mut found = 0;
    for pid in pids[..n as usize].iter().map(|p| *p as u32) {
        if pid == own || pid < 2 { continue; }
        let Some(i) = mac::info(pid) else { continue };
        if i.head[5] != me { continue; }
        let Some(t) = began(pid) else { continue };
        if !has_mark(pid, mark) { continue; }
        found += 1;
        if began(pid) == Some(t) { send(pid, SIGKILL); }
    }
    found
}
#[cfg(target_os = "macos")]
fn has_mark(pid: u32, mark: &str) -> bool {
    // KERN_PROCARGS2: the arguments and the environment as the process began with them
    let mut name = [1i32, 49, pid as i32];
    let mut b = vec![0u8; 1 << 20];
    let mut n = b.len();
    if unsafe { mac::sysctl(name.as_mut_ptr(), 3, b.as_mut_ptr() as *mut _, &mut n, std::ptr::null_mut(), 0) } != 0 { return false; }
    b[..n].split(|c| *c == 0).any(|v| v == mark.as_bytes())
}
